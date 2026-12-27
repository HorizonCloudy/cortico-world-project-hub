/**
 * 审批与执行档位 + 执行回执。
 *
 * 重点不是模型「愿不愿意」等批准,而是代码在未批准时直接拒绝;
 * self-review 档位可以跳过人类审批门,但每一笔都要留下可查的 harness.receipt。
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { promises as fs } from 'node:fs';
import { appendFile, readFile, mkdir, mkdtemp, realpath, rm, writeFile } from 'node:fs/promises';
import { createServer } from 'node:http';
import { tmpdir } from 'node:os';
import { delimiter, join } from 'node:path';
import type { ToolCallContext, ToolDef } from 'cortico/core/types.ts';
import type { WorldContext } from 'cortico/world.ts';
import { fakeWorldContext } from 'cortico/extensions/dry-mount.ts';
import { PROJECT_HUB } from '../src/definition.ts';
import type { HarnessEntryConfig, ProjectHubConfigSection } from '../src/core/config.ts';
import { ProjectHubService } from '../src/core/service.ts';
import { resolveHarnessArgs } from '../src/core/harness-channel.ts';
import { EvalStore } from '../src/core/evaluator.ts';
import type { HarnessRun } from '../src/core/harness.ts';
import type { Project } from '../src/core/model.ts';
import type { HarnessReceipt } from '../src/core/store.ts';
import { FakeHost } from './helpers/fake-host.ts';

let scratch: string;
let managed: string;
let ctx: WorldContext<ProjectHubConfigSection>;
let svc: ProjectHubService;
let tools: Map<string, ToolDef>;

const echoHarness = (): HarnessEntryConfig => ({
  id: 'echo',
  label: 'Echo',
  command: process.execPath,
  args: ['-e', 'process.stdin.pipe(process.stdout)'],
  cwd: 'project',
  timeoutMs: 0,
  maxOutputBytes: 0,
  envAllow: [],
  stdinPrompt: true,
});

beforeEach(async () => {
  scratch = await realpath(await mkdtemp(join(tmpdir(), 'hub-exec-mode-')));
  managed = join(scratch, 'managed');
  await mkdir(managed, { recursive: true });
  ctx = fakeWorldContext(PROJECT_HUB, { scratchDir: scratch });
  ctx.cfg.managedDirs = [managed];
  ctx.cfg.harnesses = [echoHarness()];
  svc = new ProjectHubService(ctx);
  tools = new Map(PROJECT_HUB.create(ctx).tools().map((t) => [t.name, t]));
});

afterEach(async () => {
  await svc.unmount();
  // 被杀掉的子进程可能还短暂持有 cwd;Windows 上删目录会撞 EBUSY / ENOTEMPTY,多试几次。
  await rm(scratch, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 });
});

const isTerminal = (r: HarnessRun): boolean => ['succeeded', 'failed', 'cancelled', 'interrupted'].includes(r.status);

async function waitFor<T>(fn: () => T | Promise<T>, predicate: (value: T) => boolean, timeoutMs = 15000): Promise<T> {
  const started = Date.now();
  for (;;) {
    const value = await fn();
    if (predicate(value)) return value;
    if (Date.now() - started > timeoutMs) throw new Error('waitFor 超时');
    await new Promise((r) => setTimeout(r, 50));
  }
}

/** 建一个项目,并在里面放一个指定状态的提案。 */
async function makeProjectWithProposal(status: 'draft' | 'review' | 'approved' | 'rejected'): Promise<{ project: Project; proposalId: string }> {
  const dir = join(managed, `proj-${status}-${Math.random().toString(16).slice(2, 8)}`);
  await mkdir(dir, { recursive: true });
  const project = await svc.joinProject({ name: `项目-${status}`, rootDir: dir }, 'human');
  await svc.addProposal(project.id, { title: '提案', body: '正文' }, 'ai');
  const proposal = (await svc.getProject(project.id)).proposals[0]!;
  if (status !== 'draft') {
    await svc.updateProposal(project.id, proposal.id, { status: 'review', prediction: '执行后错误数下降' }, 'ai');
  }
  if (status === 'approved' || status === 'rejected') {
    await svc.decideProposal(project.id, proposal.id, status, status === 'approved' ? '同意' : '不同意', 'human');
  }
  return { project: await svc.getProject(project.id), proposalId: proposal.id };
}

async function receiptsOf(runId: string): Promise<HarnessReceipt[]> {
  const events = (await svc.activity(undefined, 200)) as Array<{ action: string; receipt?: HarnessReceipt }>;
  return events.filter((e) => e.action === 'harness.receipt' && e.receipt?.runId === runId).map((e) => e.receipt!);
}

describe('审批与执行档位', () => {
  it('未批准提案 + require-approval:代码直接拒绝,不创建运行', async () => {
    const { project, proposalId } = await makeProjectWithProposal('review');
    // 默认档位就是 require-approval;不靠模型自觉。
    expect(ctx.cfg.executionMode).toBe('require-approval');
    await expect(
      svc.requestHarness({ harnessId: 'echo', prompt: '不该跑', projectId: project.id, proposalId }, 'ai'),
    ).rejects.toThrow(/提案未获批准,执行被拒绝/);
    await expect(
      svc.requestHarness({ harnessId: 'echo', prompt: '不该跑', projectId: project.id, proposalId }, 'ai'),
    ).rejects.toThrow(/人类在「项目」面板批准/);
    expect(svc.harnessStatus()).toEqual([]);
    // 拒绝本身要留痕:审计里只有 result=denied 的 harness.request,没有创建任何运行。
    const activity = (await svc.activity(project.id, 50)) as Array<{ action: string; result: string }>;
    const requests = activity.filter((e) => e.action === 'harness.request');
    expect(requests.length).toBeGreaterThan(0);
    expect(requests.every((e) => e.result === 'denied')).toBe(true);
  });

  it('已批准提案 + require-approval:仍进人类审批门,结束后写回执', async () => {
    const { project, proposalId } = await makeProjectWithProposal('approved');
    const run = await svc.requestHarness({ harnessId: 'echo', prompt: '批准后执行', projectId: project.id, proposalId }, 'ai');
    expect(run.status).toBe('pending-approval');
    expect(run.selfReviewed).toBeUndefined();

    await svc.approveHarness(run.id, 'human');
    const done = await waitFor(() => svc.harnessStatus(run.id) as HarnessRun, isTerminal);
    expect(done.status).toBe('succeeded');

    const receipts = await waitFor(() => receiptsOf(run.id), (rs) => rs.some((r) => r.result === done.status));
    const terminal = receipts.find((r) => r.result === done.status)!;
    expect(terminal.action).toBe('harness-run');
    expect(terminal.proposalId).toBe(proposalId);
    expect(terminal.at).toBeTruthy();
  });

  it('self-review:不再需要人类批准,run 标 selfReviewed,审计可查 harness.receipt', async () => {
    ctx.cfg.executionMode = 'self-review';
    // 即使 harnessRequireApproval 仍为 true,self-review 档位也跳过审批门。
    expect(ctx.cfg.harnessRequireApproval).toBe(true);
    const { project, proposalId } = await makeProjectWithProposal('review');

    const run = await svc.requestHarness({ harnessId: 'echo', prompt: '自我审核后执行', projectId: project.id, proposalId }, 'ai');
    expect(run.status).toBe('running');
    expect(run.selfReviewed).toBe(true);
    expect(svc.pendingRuns()).toEqual([]);

    const done = await waitFor(() => svc.harnessStatus(run.id) as HarnessRun, isTerminal);
    const receipts = await waitFor(
      () => receiptsOf(run.id),
      (rs) => rs.some((r) => r.result === 'started') && rs.some((r) => r.result === done.status),
    );
    expect(receipts.find((r) => r.result === 'started')?.action).toBe('self-review-run');
    expect(receipts.every((r) => r.proposalId === proposalId)).toBe(true);
  });

  it('待审运行的事件文本与 delegate.state 都披露命令与 cwd', async () => {
    const host = new FakeHost();
    await svc.mount(host);
    const run = await svc.requestHarness({ harnessId: 'echo', prompt: 'x' }, 'human');
    expect(run.status).toBe('pending-approval');
    expect(run.environment?.command).toBe(process.execPath);
    expect(run.environment?.cwd?.toLowerCase()).toBe(managed.toLowerCase());

    const approval = host.events.find((e) => e.type === 'project-hub.approval-needed');
    expect(approval).toBeTruthy();
    expect(approval!.text).toContain(process.execPath);
    expect(approval!.text.toLowerCase()).toContain(managed.toLowerCase());
    expect(approval!.text).toContain('超时');
    expect(approval!.text).toContain('输出上限');

    // 面板读到的运行条目带着同一份结构化披露。
    const state = await svc.delegateState();
    expect(state.pending[0]?.environment).toMatchObject({
      command: process.execPath,
      cwd: run.environment?.cwd,
      envAllow: [],
      timeoutMs: ctx.cfg.harnessTimeoutMs,
      maxOutputBytes: ctx.cfg.harnessMaxOutputBytes,
    });
    await svc.denyHarness(run.id, 'human');
  });

  it('AI 不能把 executionMode 改成 self-review', async () => {
    // 工具面没有配置写入入口:档位只能由人类经面板/部署配置修改。
    expect([...tools.keys()].some((n) => /config|setting|execution.?mode/i.test(n))).toBe(false);

    const { project, proposalId } = await makeProjectWithProposal('review');
    const tool = tools.get('proj_harness_run')!;
    const result = (await tool.handler({ harnessId: 'echo', prompt: 'x', projectId: project.id, proposalId }, {} as ToolCallContext)) as {
      text: string;
      failed?: boolean;
    };
    expect(result.failed).toBe(true);
    expect(result.text).toMatch(/未获批准/);
    expect(ctx.cfg.executionMode).toBe('require-approval');

    // 唯一的写入通道是人类侧(面板/配置表单);这里用 fake ctx 的 persist 模拟它。
    ctx.persist({ executionMode: 'self-review' });
    expect((await svc.delegateState()).executionMode).toBe('self-review');
  });

  it('自我进化 World 不能配置为 Harness', async () => {
    await expect(
      svc.addHarness(
        {
          id: 'evo',
          label: 'Evo',
          command: 'node',
          args: ['C:/x/cortico-world-self-evolution/index.js'],
          cwd: 'project',
          timeoutMs: 0,
          maxOutputBytes: 0,
          envAllow: [],
          stdinPrompt: true,
        },
        'human',
      ),
    ).rejects.toThrow(/自我进化/);
  });

  it('AI 不带提案:require-approval 下被拒并留痕,即使关闭逐次审批也不放行', async () => {
    const { project } = await makeProjectWithProposal('approved');
    await expect(svc.requestHarness({ harnessId: 'echo', prompt: 'x', projectId: project.id }, 'ai')).rejects.toMatchObject({
      code: 'PROJECT_PROPOSAL_REQUIRED',
    });
    ctx.cfg.harnessRequireApproval = false;
    await expect(svc.requestHarness({ harnessId: 'echo', prompt: 'x', projectId: project.id }, 'ai')).rejects.toMatchObject({
      code: 'PROJECT_PROPOSAL_REQUIRED',
    });
    const events = (await svc.activity(project.id, 50)) as Array<{ action: string; result: string }>;
    expect(events.some((e) => e.action === 'harness.request' && e.result === 'denied')).toBe(true);
    // 人类不受提案闸门约束;审批关掉后直接运行。
    const human = await svc.requestHarness({ harnessId: 'echo', prompt: 'x', projectId: project.id }, 'human');
    expect(human.status).toBe('running');
    await waitFor(() => svc.harnessStatus(human.id) as HarnessRun, isTerminal);
  });

  it('cognition 通道同样受提案闸门约束', async () => {
    const { project } = await makeProjectWithProposal('review');
    await expect(svc.requestHarness({ harnessId: 'cognition', prompt: 'x', projectId: project.id }, 'ai')).rejects.toMatchObject({
      code: 'PROJECT_PROPOSAL_REQUIRED',
    });
  });

  it('未知 executionMode 按 require-approval 处理(fail closed)', async () => {
    ctx.cfg.executionMode = 'yolo' as never;
    await expect(svc.requestHarness({ harnessId: 'echo', prompt: 'x' }, 'ai')).rejects.toMatchObject({ code: 'PROJECT_PROPOSAL_REQUIRED' });
  });

  it('self-review:AI 不带提案也能执行,恰好一条 started,回执带 harnessId', async () => {
    ctx.cfg.executionMode = 'self-review';
    const run = await svc.requestHarness({ harnessId: 'echo', prompt: 'x' }, 'ai');
    expect(run.status).toBe('running');
    const done = await waitFor(() => svc.harnessStatus(run.id) as HarnessRun, isTerminal);
    expect(done.status).toBe('succeeded');
    const receipts = await waitFor(() => receiptsOf(run.id), (rs) => rs.some((r) => r.result === done.status));
    expect(receipts.filter((r) => r.result === 'started')).toHaveLength(1);
    expect(receipts.every((r) => r.harnessId === 'echo')).toBe(true);
  });

  it('失败的运行也写终态回执,审计 result 为 error', async () => {
    ctx.cfg.harnesses = [{ ...echoHarness(), id: 'boom', args: ['-e', 'process.exit(3)'] }];
    ctx.cfg.executionMode = 'self-review';
    const run = await svc.requestHarness({ harnessId: 'boom', prompt: 'x' }, 'ai');
    const done = await waitFor(() => svc.harnessStatus(run.id) as HarnessRun, isTerminal);
    expect(done.status).toBe('failed');
    // 回执是异步落盘的:等到它出现再断言,不赌时序。
    const events = await waitFor(
      async () => (await svc.activity(undefined, 200)) as Array<{ action: string; receipt?: HarnessReceipt; result: string }>,
      (list) => list.some((e) => e.action === 'harness.receipt' && e.receipt?.runId === run.id && e.receipt.result === 'failed'),
    );
    const terminal = events.find((e) => e.action === 'harness.receipt' && e.receipt?.runId === run.id && e.receipt.result === 'failed');
    expect(terminal).toBeTruthy();
    expect(terminal!.result).toBe('error');
  });

  it('停机时的 interrupted 回执在 unmount 返回前已落盘', async () => {
    ctx.cfg.harnesses = [{ ...echoHarness(), id: 'slow', args: ['-e', 'setTimeout(() => {}, 10000)'] }];
    ctx.cfg.executionMode = 'self-review';
    await svc.mount(new FakeHost());
    const run = await svc.requestHarness({ harnessId: 'slow', prompt: 'x' }, 'ai');
    await svc.unmount();
    const events = (await svc.activity(undefined, 200)) as Array<{ action: string; receipt?: HarnessReceipt }>;
    expect(events.some((e) => e.action === 'harness.receipt' && e.receipt?.runId === run.id && e.receipt.result === 'interrupted')).toBe(true);
  });

  it('配置里直接写入的自我进化条目不会被列出或运行', async () => {
    ctx.cfg.harnesses = [{ ...echoHarness(), id: 'evo', command: 'node', args: ['C:/x/cortico-world-self-evolution/index.js'] }];
    expect(svc.listHarnesses().some((h) => h.id === 'evo')).toBe(false);
    await expect(svc.requestHarness({ harnessId: 'evo', prompt: 'x' }, 'human')).rejects.toThrow(/白名单/);
  });

  it('待审期间条目被改:批准被拒,运行标 failed', async () => {
    const { project, proposalId } = await makeProjectWithProposal('approved');
    const run = await svc.requestHarness({ harnessId: 'echo', prompt: 'x', projectId: project.id, proposalId }, 'ai');
    ctx.cfg.harnesses = [{ ...echoHarness(), args: ['-e', 'process.exit(0)'] }];
    await expect(svc.approveHarness(run.id, 'human')).rejects.toThrow(/披露不一致|被修改/);
    expect((svc.harnessStatus(run.id) as HarnessRun).status).toBe('failed');
  });

  it('已批准提案对 AI 冻结:正文与状态被拒,只能改 metrics', async () => {
    const { project, proposalId } = await makeProjectWithProposal('approved');
    await expect(svc.updateProposal(project.id, proposalId, { body: '改写' }, 'ai')).rejects.toThrow(/只能由人类修改/);
    await expect(svc.updateProposal(project.id, proposalId, { status: 'review' }, 'ai')).rejects.toThrow(/只能由人类修改/);
    const updated = await svc.updateProposal(project.id, proposalId, { metrics: '错误数 3 → 1' }, 'ai');
    expect(updated.proposals.find((p) => p.id === proposalId)?.metrics).toBe('错误数 3 → 1');
  });

  it('提案决定后可交给 AI 继续,同一决定只触发一次', async () => {
    const host = new FakeHost();
    await svc.mount(host);
    const { project, proposalId } = await makeProjectWithProposal('approved');
    await expect(svc.continueProposal(project.id, proposalId, 'ai')).rejects.toThrow(/人类/);
    expect(await svc.continueProposal(project.id, proposalId, 'human')).toEqual({ started: true });
    expect(await svc.continueProposal(project.id, proposalId, 'human')).toEqual({ started: false });
    expect(host.events.filter((event) => event.type === 'project-hub.proposal-next')).toHaveLength(1);
  });

  it('独立评审只写 proposal.review,不改状态,且人类专属', async () => {
    const host = new FakeHost();
    host.cognition = { request: async () => ({ text: '优点:清楚\n遗漏:没写回滚\n未知:真实耗时' }) } as never;
    await svc.mount(host);
    const { project, proposalId } = await makeProjectWithProposal('review');
    await expect(svc.reviewProposal(project.id, proposalId, 'ai')).rejects.toThrow(/人类/);
    const updated = await svc.reviewProposal(project.id, proposalId, 'human');
    const proposal = updated.proposals.find((item) => item.id === proposalId)!;
    expect(proposal.review).toContain('遗漏');
    expect(proposal.status).toBe('review');
  });

  it('修订稿用 revisionOf 关联旧稿,旧稿保留', async () => {
    const { project, proposalId } = await makeProjectWithProposal('rejected');
    const updated = await svc.addProposal(project.id, { title: '提案(修订)', body: '修订正文', revisionOf: proposalId }, 'ai');
    const revision = updated.proposals[updated.proposals.length - 1]!;
    expect(revision.revisionOf).toBe(proposalId);
    expect(updated.proposals.some((item) => item.id === proposalId && item.status === 'rejected')).toBe(true);
    await expect(svc.addProposal(project.id, { title: 'x', body: 'y', revisionOf: 'missing' }, 'ai')).rejects.toThrow(/不存在/);
  });

  it('导入不带入人类的审批:approved 提案回到 review 且没有决策记录', async () => {
    const { project, proposalId } = await makeProjectWithProposal('approved');
    await svc.exportProject(project.id, undefined, 'human');
    const imported = await svc.importProject(project.id, '.project-hub/export.json', 'human');
    const proposal = imported.proposals.find((p) => p.id === proposalId)!;
    expect(proposal.status).toBe('review');
    expect(proposal.decisions).toEqual([]);
  });

  it('健康探测:命令解析不到就不 spawn,探测本身不执行命令', async () => {
    ctx.cfg.harnesses = [echoHarness(), { ...echoHarness(), id: 'ghost', label: 'Ghost', command: 'definitely-not-a-command-xyz' }];
    const health = await svc.harnessHealth();
    expect(health.find((entry) => entry.id === 'echo')).toMatchObject({ ok: true });
    expect(health.find((entry) => entry.id === 'ghost')).toMatchObject({ ok: false });
    expect(health.some((entry) => entry.id === 'cognition')).toBe(true);
    await expect(svc.requestHarness({ harnessId: 'ghost', prompt: 'x' }, 'human')).rejects.toThrow(/命令找不到/);
    expect(svc.harnessStatus()).toEqual([]);
  });

  it('参数模板支持 {prompt} 占位符', () => {
    expect(resolveHarnessArgs(['--msg', '{prompt}', '{runId}'], { runId: 'r1', projectRoot: 'C:/p', promptFile: 'C:/f', prompt: '你好' })).toEqual(['--msg', '你好', 'r1']);
  });

  it('自动搜索已知 Agent CLI,排除已登记的命令', async () => {
    const bin = join(scratch, 'bin');
    await mkdir(bin, { recursive: true });
    await writeFile(join(bin, process.platform === 'win32' ? 'claude.cmd' : 'claude'), '');
    const original = process.env.PATH;
    process.env.PATH = `${bin}${delimiter}${original ?? ''}`;
    try {
      ctx.cfg.harnesses = [];
      const found = await svc.discoverHarnesses();
      expect(found.find((item) => item.command === 'claude')).toMatchObject({ args: ['-p'], stdinPrompt: true });
      await svc.addHarness({ ...echoHarness(), id: 'claude', label: 'Claude', command: 'claude' }, 'human');
      const again = await svc.discoverHarnesses();
      expect(again.some((item) => item.command === 'claude')).toBe(false);
    } finally {
      process.env.PATH = original;
    }
  });

  it('经验提示:向量按卡片 id 传给排序,首卡跟随模拟向量变化', async () => {
    const cardA = await svc.proposeExperience({ title: '校对字幕', whenToUse: '校对字幕时', exitRule: '看完' }, 'ai');
    const cardB = await svc.proposeExperience({ title: '果园灌溉', whenToUse: '浇树时', exitRule: '浇完' }, 'ai');
    const evals = new EvalStore({ dataDir: ctx.dataDir });
    for (const card of [cardA, cardB]) {
      await evals.saveReport({
        cardId: card.id, at: new Date().toISOString(), cases: 1, hits: 1, misses: 0, falsePositives: 0, baselineHits: 0, improvement: 1,
        canary: 'pass', composition: { falsePositives: 0, passed: true }, passed: true, reason: 'ok', details: [],
      });
      await svc.setExperienceEnabled(card.id, true, 'human');
    }
    let bias: 'A' | 'B' = 'B';
    const server = createServer((request, response) => {
      let body = '';
      request.on('data', (chunk) => { body += chunk; });
      request.on('end', () => {
        const { input } = JSON.parse(body) as { input: string[] };
        const embeddings = input.map((text) => {
          if (text.includes('校对字幕的字数')) return [1, 0];
          if (text.includes('校对字幕')) return bias === 'A' ? [1, 0] : [0.2, 0.9];
          return bias === 'B' ? [1, 0] : [0.2, 0.9];
        });
        response.setHeader('content-type', 'application/json');
        response.end(JSON.stringify({ embeddings }));
      });
    });
    await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
    const address = server.address();
    const port = typeof address === 'object' && address ? address.port : 0;
    ctx.cfg.embeddingBackend = 'ollama';
    ctx.cfg.embeddingModel = 'm-test';
    ctx.cfg.embeddingEndpoint = `http://127.0.0.1:${port}`;
    try {
      const head = async () => ((await svc.experienceHint(undefined, undefined, '校对字幕的字数')) || '').split('\n')[0] || '';
      bias = 'B';
      expect(await head()).toContain(`[经验卡 ${cardB.id}]`);
      // 换模型名让卡向量缓存失效:这次模拟向量偏向 A,首卡应变成 A。
      bias = 'A';
      ctx.cfg.embeddingModel = 'm-test-2';
      expect(await head()).toContain(`[经验卡 ${cardA.id}]`);
    } finally {
      await new Promise<void>((resolve) => server.close(() => resolve()));
    }
  });

  it.each(['retry', 'disabled', 'unmount'])('顺序更新触发限流后停止操作: %s', async (mode) => {
    const project = await svc.createProject({ name: '顺序写入', parentDir: managed, folder: 'burst' }, 'human');
    vi.useFakeTimers({ toFake: ['Date', 'setTimeout', 'clearTimeout'] });
    try {
      let latest = project;
      for (let i = 0; i < 12; i++) latest = await svc.addStep(project.id, { title: '步骤' + i }, 'ai');
      for (const step of latest.steps) await svc.updateStep(project.id, step.id, { status: 'done' }, 'ai');
      const progress = async () => (await svc.readDoc(project.id, 'HANDOFF.md')).text;
      expect(svc.autoSyncError(project.id)).toContain('每分钟上限');
      expect(await progress()).not.toContain('步骤 12/12 完成');
      expect(vi.getTimerCount()).toBe(1);
      if (mode === 'disabled') ctx.cfg.autoSyncDocs = false;
      if (mode === 'unmount') {
        await svc.unmount();
        expect(vi.getTimerCount()).toBe(0);
      }
      await vi.advanceTimersByTimeAsync(60001);
      if (mode === 'retry') {
        await vi.waitFor(() => expect(svc.autoSyncError(project.id)).toBeNull());
        expect(await progress()).toContain('步骤 12/12 完成');
      } else {
        expect(await progress()).not.toContain('步骤 12/12 完成');
      }
      expect(vi.getTimerCount()).toBe(0);
    } finally {
      vi.useRealTimers();
    }
  });

  it('延迟重试写入中导入新进度:手动同步排队，轮到时才读项目', async () => {
    const p = await svc.createProject({ name: '交接', parentDir: managed, folder: 'queued' }, 'human');
    vi.useFakeTimers({ toFake: ['Date', 'setTimeout', 'clearTimeout'] });
    let release!: () => void;
    const gate = new Promise<void>((resolve) => { release = resolve; });
    try {
      let latest = p;
      for (let i = 0; i < 12; i++) latest = await svc.addStep(p.id, { title: '步骤' + i }, 'ai');
      for (const step of latest.steps.slice(0, 10)) latest = await svc.updateStep(p.id, step.id, { status: 'done' }, 'ai');
      expect(svc.autoSyncError(p.id)).toContain('每分钟上限');
      const steps = latest.steps.map((step) => ({ ...step, status: 'done' }));
      await writeFile(join(managed, 'queued', 'import.json'), JSON.stringify({
        schema: 'project-hub/export@1', project: { ...latest, steps },
      }));
      const space = svc['space'];
      const write = space.write.bind(space);
      let paused = false;
      vi.spyOn(space, 'write').mockImplementation(async (...args) => {
        if (args[1] === 'HANDOFF.md' && !paused) {
          paused = true;
          await gate;
        }
        return write(...args);
      });
      await vi.advanceTimersByTimeAsync(60001);
      await vi.waitFor(() => expect(paused).toBe(true));
      await svc.importProject(p.id, 'import.json', 'human');
      const get = vi.spyOn(svc['store'], 'get');
      const manual = svc.panelInvoke('project', 'syncDocs', [p.id]);
      await Promise.resolve();
      const earlyReads = get.mock.calls.length;
      release();
      await Promise.all([manual, svc['autoSyncLoops'].get(p.id)]);
      expect(earlyReads).toBe(0);
      expect((await svc.readDoc(p.id, 'HANDOFF.md')).text).toContain('步骤 12/12 完成');
      expect(svc.autoSyncError(p.id)).toBeNull();
    } finally {
      release();
      vi.useRealTimers();
    }
  });

  it.each(['TODO.md', 'HANDOFF.md'])('同步读写之间保存的备注不丢失: %s', async (file) => {
    const p = await svc.createProject({ name: '合并', parentDir: managed, folder: 'merge' }, 'human');
    const space = svc['space'];
    const write = space.write.bind(space);
    let edited = false;
    vi.spyOn(space, 'write').mockImplementation(async (...args) => {
      if (args[1] === file && !edited) {
        edited = true;
        await appendFile(join(managed, 'merge', file), '手写备注');
      }
      return write(...args);
    });
    await svc.addTodo(p.id, { title: '新任务' }, 'ai');
    const { text } = await svc.readDoc(p.id, file);
    expect(text).toContain('手写备注');
    expect(text).toContain(file === 'TODO.md' ? '新任务' : '任务 0/1 完成');
    expect(svc.autoSyncError(p.id)).toBeNull();
  });

  it('手动同步备份期间外部保存，替换前再次核对版本', async () => {
    const p = await svc.createProject({ name: '晚保存', parentDir: managed, folder: 'late' }, 'human');
    ctx.cfg.autoSyncDocs = false;
    await svc.addTodo(p.id, { title: '待同步' }, 'ai');
    const store = svc['store'];
    const backup = store.backup.bind(store);
    let saved = false;
    vi.spyOn(store, 'backup').mockImplementation(async (...args) => {
      const result = await backup(...args);
      if (!saved && args[1].endsWith('HANDOFF.md')) {
        saved = true;
        await appendFile(args[1], '备份期间保存');
      }
      return result;
    });
    await svc.panelInvoke('project', 'syncDocs', [p.id]);
    const { text } = await svc.readDoc(p.id, 'HANDOFF.md');
    expect(text).toContain('备份期间保存');
    expect(text).toContain('任务 0/1 完成');
  });

  it('持续编辑时停止覆盖，手动重试恢复；自动跳过缺失文件，手动可补建', async () => {
    const p = await svc.createProject({ name: '冲突', parentDir: managed, folder: 'busy' }, 'human');
    const space = svc['space'];
    const write = space.write.bind(space);
    const path = join(managed, 'busy', 'HANDOFF.md');
    let edits = 0;
    const spy = vi.spyOn(space, 'write').mockImplementation(async (...args) => {
      if (args[1] === 'HANDOFF.md') await appendFile(path, '备注' + ++edits);
      return write(...args);
    });
    await svc.addTodo(p.id, { title: '另一个文件仍更新' }, 'ai');
    expect(edits).toBe(2);
    expect(svc.autoSyncError(p.id)).toContain('HANDOFF.md: 文档仍在变化');
    expect((await svc.readDoc(p.id, 'TODO.md')).text).toContain('另一个文件仍更新');
    spy.mockRestore();
    await svc.syncProjectDocs(p.id, 'human');
    expect((await svc.readDoc(p.id, 'HANDOFF.md')).text).toContain('备注1备注2');
    expect(svc.autoSyncError(p.id)).toBeNull();
    await rm(path);
    await svc.addTodo(p.id, { title: '再次更新' }, 'ai');
    await expect(readFile(path)).rejects.toMatchObject({ code: 'ENOENT' });
    expect((await svc.syncProjectDocs(p.id, 'human')).updated).toContain('HANDOFF.md');
    expect(await readFile(path, 'utf8')).toContain('任务 0/2 完成');
  });

  it('手动补建时其他编辑器先保存，重新合并并备份手写内容', async () => {
    const p = await svc.createProject({ name: '并发补建', parentDir: managed, folder: 'race' }, 'human');
    const path = join(managed, 'race', 'HANDOFF.md');
    await rm(path);
    const link = fs.link;
    const temps: string[] = [];
    const backup = vi.spyOn(svc['store'], 'backup');
    let saved = false;
    const spy = vi.spyOn(fs, 'link').mockImplementation(async (source, target) => {
      temps.push(String(source));
      if (!saved && target === path) {
        saved = true;
        await writeFile(path, '编辑器先保存', { flag: 'wx' });
      }
      return link(source, target);
    });
    try {
      await svc.panelInvoke('project', 'syncDocs', [p.id]);
    } finally {
      spy.mockRestore();
    }
    expect(saved).toBe(true);
    const text = await readFile(path, 'utf8');
    expect(text).toContain('编辑器先保存');
    expect(text).toContain('任务 0/0 完成');
    expect(backup.mock.calls.some(([, file]) => file === path)).toBe(true);
    for (const source of temps) await expect(fs.stat(source)).rejects.toMatchObject({ code: 'ENOENT' });
  });

  it.each(['manual', 'auto'])('备份后文件消失，手动补建、自动跳过: %s', async (mode) => {
    const p = await svc.createProject({ name: '移除', parentDir: managed, folder: 'gone' }, 'human');
    const path = join(managed, 'gone', 'TODO.md');
    const store = svc['store'];
    const backup = store.backup.bind(store);
    let removed = false;
    vi.spyOn(store, 'backup').mockImplementation(async (...args) => {
      const result = await backup(...args);
      if (!removed && args[1] === path) {
        removed = true;
        await rm(path);
      }
      return result;
    });
    ctx.cfg.autoSyncDocs = mode === 'auto';
    await svc.addTodo(p.id, { title: '更新清单' }, 'ai');
    if (mode === 'manual') await svc.panelInvoke('project', 'syncDocs', [p.id]);
    expect(removed).toBe(true);
    expect(svc.autoSyncError(p.id)).toBeNull();
    if (mode === 'manual') expect(await readFile(path, 'utf8')).toContain('更新清单');
    else await expect(readFile(path)).rejects.toMatchObject({ code: 'ENOENT' });
  });

  it('连续操作合并同步:自动文档追上最新进度', async () => {
    // 本例验证合并和无变化时跳过写入。调度会影响合并轮数，默认限额由上面的顺序写入用例覆盖。
    ctx.cfg.maxWritesPerMinute = 100;
    const project = await svc.createProject({ name: '同步', parentDir: managed, folder: 'sync-demo' }, 'human');
    await Promise.all(Array.from({ length: 12 }, (_, i) => svc.addTodo(project.id, { title: `任务 ${i + 1}` }, 'ai')));
    const todoMd = (await svc.readDoc(project.id, 'TODO.md')).text;
    const handoff = (await svc.readDoc(project.id, 'HANDOFF.md')).text;
    expect(todoMd).toContain('## 未完成 (12)');
    expect(todoMd).toContain('任务 12');
    expect(handoff).toContain('任务 0/12 完成');
    expect(svc.autoSyncError(project.id)).toBeNull();
    const first = (await svc.getProject(project.id)).todos[0]!;
    await svc.completeTodo(project.id, first.id, undefined, 'ai');
    expect((await svc.readDoc(project.id, 'HANDOFF.md')).text).toContain('任务 1/12 完成');
    // 手动重试走同一份同步逻辑,内容(忽略更新时间)已是最新时不写文件。
    expect(((await svc.panelInvoke('project', 'syncDocs', [project.id])) as { updated: string[] }).updated).toEqual([]);
  });

  it('健康扫描只在可用性变化时推事件', async () => {
    const host = new FakeHost();
    await svc.mount(host);
    ctx.cfg.harnesses = [echoHarness()];
    await svc.sweepHarnessHealth(); // 第一次只建立基线
    expect(host.events.some((event) => event.type === 'project-hub.harness-health')).toBe(false);
    ctx.cfg.harnesses = [{ ...echoHarness(), command: 'definitely-not-a-command-xyz' }];
    await svc.sweepHarnessHealth();
    expect(host.events.some((event) => event.type === 'project-hub.harness-health' && /不可用/.test(event.text))).toBe(true);
    ctx.cfg.harnesses = [echoHarness()];
    await svc.sweepHarnessHealth();
    expect(host.events.some((event) => event.type === 'project-hub.harness-health' && /恢复可用/.test(event.text))).toBe(true);
  });

  it('连续失败三次后熔断冷却,不波及其他 Harness', async () => {
    ctx.cfg.harnesses = [{ ...echoHarness(), id: 'boom', args: ['-e', 'process.exit(3)'] }];
    ctx.cfg.executionMode = 'self-review';
    // 失败计数在终态落盘之后才更新,所以这里循环到闸门真的关上为止。
    let cooled = false;
    for (let i = 0; i < 6 && !cooled; i += 1) {
      try {
        const run = await svc.requestHarness({ harnessId: 'boom', prompt: 'x' }, 'ai');
        await waitFor(() => svc.harnessStatus(run.id) as HarnessRun, isTerminal);
      } catch (error) {
        expect(String(error)).toMatch(/冷却中/);
        cooled = true;
      }
    }
    expect(cooled).toBe(true);
    ctx.cfg.harnesses.push(echoHarness());
    const ok = await svc.requestHarness({ harnessId: 'echo', prompt: 'x' }, 'ai');
    await waitFor(() => svc.harnessStatus(ok.id) as HarnessRun, isTerminal);
  });
});
