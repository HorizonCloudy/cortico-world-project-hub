import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { HarnessRunner, type HarnessDeps, type HarnessEntry, type HarnessRun } from '../src/core/harness.ts';

let scratch: string;

beforeEach(async () => {
  scratch = await mkdtemp(join(tmpdir(), 'hub-harness-'));
});
afterEach(async () => {
  await rm(scratch, { recursive: true, force: true });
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
