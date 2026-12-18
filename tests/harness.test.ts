import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { mkdtemp, readdir, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { HarnessRunner, type HarnessDeps, type HarnessEntry, type HarnessRun } from '../src/core/harness.ts';

let scratch: string;

beforeEach(async () => {
  scratch = await mkdtemp(join(tmpdir(), 'hub-harness-'));
});
afterEach(async () => {
  // 后台落盘可能还排在队列里;Windows 上删目录会撞 ENOTEMPTY,重试几次即可。
  await rm(scratch, { recursive: true, force: true, maxRetries: 5, retryDelay: 50 });
});

const ENTRIES: HarnessEntry[] = [
  {
    id: 'echo',
    label: 'Echo',
    command: process.execPath,
    args: ['-e', 'process.stdin.pipe(process.stdout)'],
    cwd: 'project',
    timeoutMs: 0,
    maxOutputBytes: 0,
    envAllow: [],
    stdinPrompt: true,
  },
  {
    id: 'sleep',
    label: 'Sleep',
    command: process.execPath,
    args: ['-e', 'setTimeout(() => {}, 10000)'],
    cwd: 'project',
    timeoutMs: 0,
    maxOutputBytes: 0,
    envAllow: [],
    stdinPrompt: false,
  },
  {
    id: 'slow',
    label: 'Slow',
    command: process.execPath,
    args: ['-e', 'setTimeout(() => {}, 5000)'],
    cwd: 'project',
    timeoutMs: 300,
    maxOutputBytes: 0,
    envAllow: [],
    stdinPrompt: false,
  },
];

function makeDeps(overrides: Partial<HarnessDeps> = {}): HarnessDeps {
  return {
    runsFile: join(scratch, 'runs.json'),
    logDir: join(scratch, 'logs'),
    entries: () => ENTRIES,
    requireApproval: () => true,
    timeoutMs: () => 5000,
    maxOutputBytes: () => 65536,
    resolveCwd: async () => scratch,
    cognition: () => undefined,
    secret: () => '',
    emit: () => {},
    now: () => new Date().toISOString(),
    ...overrides,
  };
}

async function waitFor<T>(fn: () => T | Promise<T>, predicate: (value: T) => boolean, timeoutMs = 15000): Promise<T> {
  const started = Date.now();
  for (;;) {
    const value = await fn();
    if (predicate(value)) return value;
    if (Date.now() - started > timeoutMs) throw new Error('waitFor 超时');
    await new Promise((r) => setTimeout(r, 50));
  }
}

const isTerminal = (r: HarnessRun) => ['succeeded', 'failed', 'cancelled', 'interrupted'].includes(r.status);

describe('HarnessRunner', () => {
  it('默认先排队等人类批准,批准后执行成功', async () => {
    const runner = new HarnessRunner(makeDeps());
    const run = await runner.request({ harnessId: 'echo', prompt: 'hello harness', requestedBy: 'ai' });
    expect(run.status).toBe('pending-approval');
    const approved = await runner.approve(run.id, 'human');
    expect(approved.status).toBe('running');
    const done = await waitFor(() => runner.status(run.id) as HarnessRun, isTerminal);
    expect(done.status).toBe('succeeded');
    expect(done.outputTail).toContain('hello harness');
  });

  it('待审运行在派发前披露环境:解析后的参数、cwd、环境变量白名单、超时与输出上限', async () => {
    const entry: HarnessEntry = {
      ...ENTRIES[0]!,
      id: 'env',
      args: ['--root', '{projectRoot}', '--run', '{runId}'],
      envAllow: ['HUB_TOKEN'],
      timeoutMs: 1234,
      maxOutputBytes: 2048,
    };
    const runner = new HarnessRunner(makeDeps({ entries: () => [entry] }));
    const run = await runner.request({ harnessId: 'env', prompt: 'x', requestedBy: 'ai' });
    expect(run.status).toBe('pending-approval');
    expect(run.environment).toMatchObject({
      command: process.execPath,
      args: ['--root', scratch, '--run', run.id],
      cwd: scratch,
      envAllow: ['HUB_TOKEN'],
      timeoutMs: 1234,
      maxOutputBytes: 2048,
    });
    expect(run.environment!.note).toContain('权限取决于被委派 harness 自身的运行环境');
    expect(run.environment!.note).toContain('cwd 只是起点');

    // 随运行记录持久化:重启后与面板读到的都是同一份披露。
    const onDisk = JSON.parse(await readFile(join(scratch, 'runs.json'), 'utf8')) as HarnessRun[];
    const saved = onDisk.find((r) => r.id === run.id);
    expect(saved?.environment?.args).toEqual(['--root', scratch, '--run', run.id]);
    expect(saved?.environment?.envAllow).toEqual(['HUB_TOKEN']);
    expect(saved?.environment?.cwd).toBe(scratch);
  });

  it('未单独配置超时与上限时,披露的是实际生效的全局默认值', async () => {
    const runner = new HarnessRunner(makeDeps({ requireApproval: () => false }));
    const run = await runner.request({ harnessId: 'echo', prompt: 'x', requestedBy: 'ai' });
    expect(run.environment?.timeoutMs).toBe(5000);
    expect(run.environment?.maxOutputBytes).toBe(65536);
    await waitFor(() => runner.status(run.id) as HarnessRun, isTerminal);
  });

  it('AI 不能自己批准', async () => {
    const runner = new HarnessRunner(makeDeps());
    const run = await runner.request({ harnessId: 'echo', prompt: 'x', requestedBy: 'ai' });
    await expect(runner.approve(run.id, 'ai' as unknown as 'human')).rejects.toThrow(/只有人类/);
  });

  it('人类可以拒绝:运行变成 cancelled', async () => {
    const runner = new HarnessRunner(makeDeps());
    const run = await runner.request({ harnessId: 'echo', prompt: 'x', requestedBy: 'ai' });
    const denied = await runner.deny(run.id, 'human');
    expect(denied.status).toBe('cancelled');
    expect(denied.error).toContain('拒绝');
  });

  it('关闭审批后直接运行', async () => {
    const runner = new HarnessRunner(makeDeps({ requireApproval: () => false }));
    const run = await runner.request({ harnessId: 'echo', prompt: 'direct', requestedBy: 'ai' });
    expect(run.status).toBe('running');
    const done = await waitFor(() => runner.status(run.id) as HarnessRun, isTerminal);
    expect(done.status).toBe('succeeded');
    expect(done.outputTail).toContain('direct');
  });

  it('白名单外的 Harness 一律拒绝', async () => {
    const runner = new HarnessRunner(makeDeps());
    await expect(runner.request({ harnessId: 'not-allowed', prompt: 'x', requestedBy: 'ai' })).rejects.toThrow(/白名单/);
  });

  it('参数里的未知占位符在排队前就拒绝', async () => {
    const bad: HarnessEntry = { ...ENTRIES[0]!, id: 'bad', args: ['{evil}'] };
    const runner = new HarnessRunner(makeDeps({ entries: () => [bad] }));
    await expect(runner.request({ harnessId: 'bad', prompt: 'x', requestedBy: 'ai' })).rejects.toThrow(/未知占位符/);
  });

  it('取消运行中的子进程', async () => {
    const runner = new HarnessRunner(makeDeps({ requireApproval: () => false }));
    const run = await runner.request({ harnessId: 'sleep', prompt: 'x', requestedBy: 'ai' });
    expect(run.status).toBe('running');
    await runner.cancel(run.id);
    const done = await waitFor(() => runner.status(run.id) as HarnessRun, isTerminal);
    expect(done.status).toBe('cancelled');
  });

  it('超时被强制结束并标 failed', async () => {
    const runner = new HarnessRunner(makeDeps({ requireApproval: () => false }));
    const run = await runner.request({ harnessId: 'slow', prompt: 'x', requestedBy: 'ai' });
    const done = await waitFor(() => runner.status(run.id) as HarnessRun, isTerminal);
    expect(done.status).toBe('failed');
    expect(done.timedOut).toBe(true);
    expect(done.error).toContain('超时');
  });

  it('过期审批被拒(栅栏)', async () => {
    const runner = new HarnessRunner(makeDeps());
    const run = await runner.request({ harnessId: 'echo', prompt: 'x', requestedBy: 'ai' });
    await expect(runner.approve(run.id, 'human', run.rev + 1)).rejects.toThrow(/STALE_APPROVAL/);
    const approved = await runner.approve(run.id, 'human', run.rev);
    expect(approved.status).toBe('running');
    await waitFor(() => runner.status(run.id) as HarnessRun, isTerminal);
  });

  it('重启后把 in-flight 记录标成 interrupted', async () => {
    const runsFile = join(scratch, 'runs.json');
    await writeFile(
      runsFile,
      JSON.stringify([{ id: 'h_dead', harnessId: 'echo', channel: 'cli', status: 'running', prompt: 'x', createdAt: '2026-01-01T00:00:00Z', requestedBy: 'ai' }]),
    );
    const runner = new HarnessRunner(makeDeps({ runsFile }));
    await runner.load();
    expect(await runner.resumeInterrupted()).toBe(1);
    expect((runner.status('h_dead') as HarnessRun).status).toBe('interrupted');
  });
});

/** 落盘一条「租约已过期、仍在 running」的运行,返回账本文件路径。 */
async function seedExpiredLeaseRun(): Promise<string> {
  const runsFile = join(scratch, 'runs.json');
  await writeFile(
    runsFile,
    JSON.stringify([
      {
        id: 'h_lease',
        harnessId: 'sleep',
        channel: 'cli',
        status: 'running',
        prompt: 'x',
        createdAt: '2026-01-01T00:00:00Z',
        startedAt: '2026-01-01T00:00:00Z',
        requestedBy: 'ai',
        rev: 3,
        leaseUntil: '2026-01-01T00:00:01Z',
      },
    ]),
  );
  return runsFile;
}

describe('HarnessRunner · 账本与通道', () => {
  it('status() 是纯查询:不清理过期租约,也不改写运行记录', async () => {
    const runsFile = await seedExpiredLeaseRun();
    const runner = new HarnessRunner(makeDeps({ runsFile }));
    await runner.load();

    const seen = runner.status('h_lease') as HarnessRun;
    expect(seen.status).toBe('running');
    expect(seen.rev).toBe(3);

    // 查询不得落盘:文件里的记录保持原样。
    const onDisk = JSON.parse(await readFile(runsFile, 'utf8')) as HarnessRun[];
    expect(onDisk[0]!.status).toBe('running');
    expect(onDisk[0]!.rev).toBe(3);
  });

  it('sweep() 显式清理过期租约:标 failed,给出原因并推进修订号', async () => {
    const runsFile = await seedExpiredLeaseRun();
    const runner = new HarnessRunner(makeDeps({ runsFile }));
    await runner.load();

    await runner.sweep();

    const after = runner.status('h_lease') as HarnessRun;
    expect(after.status).toBe('failed');
    expect(after.error).toContain('租约到期');
    expect(after.rev).toBe(4);
    expect(after.endedAt).toBeTruthy();
    const onDisk = JSON.parse(await readFile(runsFile, 'utf8')) as HarnessRun[];
    expect(onDisk[0]!.status).toBe('failed');
  });

  it('两个通道走同一套状态迁移(修订号记账一致)', async () => {
    const cli = new HarnessRunner(makeDeps({ requireApproval: () => false }));
    const cliRun = await cli.request({ harnessId: 'echo', prompt: 'x', requestedBy: 'ai' });
    expect(cliRun.status).toBe('running');
    expect(cliRun.rev).toBe(2); // create=1, begin=2
    const cliDone = await waitFor(() => cli.status(cliRun.id) as HarnessRun, isTerminal);
    expect(cliDone.rev).toBe(3); // finish=3

    const host = { request: async () => ({ text: 'ok' }) };
    const cognition = new HarnessRunner(makeDeps({ cognition: () => host as never }));
    const cogRun = await cognition.request({ harnessId: 'cognition', prompt: 'x', requestedBy: 'ai' });
    expect(cogRun.status).toBe('succeeded');
    expect(cogRun.rev).toBe(3); // create=1, begin=2, finish=3
    expect(cogRun.outputTail).toBe('ok');
  });

  it('认知通道的晚到结果不能改写已取消的终态', async () => {
    let release!: (value: { text: string }) => void;
    let markStarted!: () => void;
    const started = new Promise<void>((resolve) => {
      markStarted = resolve;
    });
    const host = {
      request: () =>
        new Promise<{ text: string }>((resolve) => {
          release = resolve;
          markStarted();
        }),
    };
    const runner = new HarnessRunner(makeDeps({ cognition: () => host as never }));
    await runner.load();

    const inflight = runner.request({ harnessId: 'cognition', prompt: 'x', requestedBy: 'ai' });
    await started; // 等通道真的发起了请求
    const run = (runner.status() as HarnessRun[])[0]!;
    expect(run.status).toBe('running');

    await runner.cancel(run.id);
    release({ text: 'late result' });
    const returned = await inflight;

    expect(returned.status).toBe('cancelled');
    const final = runner.status(run.id) as HarnessRun;
    expect(final.status).toBe('cancelled');
    expect(final.outputTail).toBeUndefined();
    expect(final.rev).toBe(3); // 终态只迁移一次,晚到的结果不再 bump
  });
});

describe('HarnessRunner · 失败路径', () => {
  it('runs.json 读坏时先留现场再置空,不覆盖历史', async () => {
    const runsFile = join(scratch, 'runs.json');
    await writeFile(runsFile, '{ not json');
    const runner = new HarnessRunner(makeDeps({ runsFile }));
    await runner.load();

    expect(runner.recent()).toEqual([]);
    const corrupt = (await readdir(scratch)).filter((f) => f.startsWith('runs.json.corrupt-'));
    expect(corrupt).toHaveLength(1);
    expect(await readFile(join(scratch, corrupt[0]!), 'utf8')).toBe('{ not json');
  });

  it('宿主停止后,晚到的子进程 close 不改写 interrupted 终态', async () => {
    const runner = new HarnessRunner(makeDeps({ requireApproval: () => false }));
    const run = await runner.request({ harnessId: 'sleep', prompt: 'x', requestedBy: 'ai' });
    expect(run.status).toBe('running');

    await runner.shutdown();
    expect((runner.status(run.id) as HarnessRun).status).toBe('interrupted');
    await new Promise((r) => setTimeout(r, 800)); // 等进程树被收掉、close 回调跑完
    const after = runner.status(run.id) as HarnessRun;
    expect(after.status).toBe('interrupted');
    expect(after.rev).toBe(3); // create=1, begin=2, interrupt=3;close 晚到不再 bump
    expect(after.error).toContain('宿主停止');
  });

  it('命令起不来时运行落到 failed,不留 running', async () => {
    const ghost: HarnessEntry = { ...ENTRIES[0]!, id: 'ghost', command: 'definitely-not-a-real-binary-xyz' };
    const runner = new HarnessRunner(makeDeps({ entries: () => [ghost], requireApproval: () => false }));
    const run = await runner.request({ harnessId: 'ghost', prompt: 'x', requestedBy: 'ai' });
    const done = await waitFor(() => runner.status(run.id) as HarnessRun, isTerminal);
    expect(done.status).toBe('failed');
    expect(done.error).toBeTruthy();
  });

  it('recent(0) 返回空数组,而不是全部记录', async () => {
    const runner = new HarnessRunner(makeDeps({ requireApproval: () => false }));
    await runner.request({ harnessId: 'echo', prompt: 'x', requestedBy: 'ai' });
    expect(runner.recent(0)).toEqual([]);
  });

  it('终态运行不能再被审批', async () => {
    const runner = new HarnessRunner(makeDeps());
    const run = await runner.request({ harnessId: 'echo', prompt: 'x', requestedBy: 'ai' });
    await runner.deny(run.id, 'human');
    await expect(runner.approve(run.id, 'human')).rejects.toThrow(/待审批/);
  });
});
