/**
 * 审批与执行档位 + 执行回执。
 *
 * 重点不是模型「愿不愿意」等批准,而是代码在未批准时直接拒绝;
 * self-review 档位可以跳过人类审批门,但每一笔都要留下可查的 harness.receipt。
 */
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { mkdir, mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { ToolCallContext, ToolDef } from 'cortico/core/types.ts';
import type { WorldContext } from 'cortico/world.ts';
import { fakeWorldContext } from 'cortico/extensions/dry-mount.ts';
import { PROJECT_HUB } from '../src/definition.ts';
import type { HarnessEntryConfig, ProjectHubConfigSection } from '../src/config.ts';
import { ProjectHubService } from '../src/core/service.ts';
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
  scratch = await mkdtemp(join(tmpdir(), 'hub-exec-mode-'));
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
  // 子进程与后台落盘可能还没收尾;Windows 上删目录会撞 ENOTEMPTY,重试即可。
  await rm(scratch, { recursive: true, force: true, maxRetries: 5, retryDelay: 50 });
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
    const activity = (await svc.activity(project.id, 50)) as Array<{ action: string }>;
    expect(activity.some((e) => e.action === 'harness.request')).toBe(false);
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
    const run = await svc.requestHarness({ harnessId: 'echo', prompt: 'x' }, 'ai');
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
});
