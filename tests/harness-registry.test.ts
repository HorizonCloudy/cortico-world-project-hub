import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { mkdir, mkdtemp, realpath, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { delimiter, join } from 'node:path';
import { HarnessRegistry } from '../src/core/harness-registry.ts';
import type { HarnessEntryConfig } from '../src/core/config.ts';

let dir = '';
let registry: HarnessRegistry;
let config: { harnesses: HarnessEntryConfig[]; harnessMaxActive?: number; harnessHealthIntervalSec?: number };
let notified: string[] = [];

beforeEach(async () => {
  dir = await realpath(await mkdtemp(join(tmpdir(), 'hub-reg-')));
  config = { harnesses: [], harnessMaxActive: 2, harnessHealthIntervalSec: 0 };
  notified = [];
  registry = new HarnessRegistry({
    config: () => config,
    log: () => {},
    notify: (text) => notified.push(text),
    cognitionAvailable: () => false,
  });
});

afterEach(async () => {
  registry.stop();
  await rm(dir, { recursive: true, force: true });
});

const entry = (over: Partial<HarnessEntryConfig> = {}): HarnessEntryConfig => ({
  id: 'echo', label: 'Echo', command: process.execPath, args: [], cwd: 'project', timeoutMs: 0, maxOutputBytes: 0, envAllow: [], stdinPrompt: true, ...over,
});

describe('Harness 注册表', () => {
  it('归一化白名单:坏条目被剔除,禁用条目被拒', () => {
    config.harnesses = [entry(), { id: 'bad id', command: 'x' } as HarnessEntryConfig];
    expect(registry.entries().map((item) => item.id)).toEqual(['echo']);
    expect(() => registry.normalize(entry({ id: 'evo', command: 'node', args: ['C:/x/cortico-world-self-evolution/i.js'] }))).toThrow(/自我进化/);
  });

  it('健康扫描只在状态变化时通知', async () => {
    config.harnesses = [entry()];
    await registry.sweep(); // 第一次只建立基线
    expect(notified).toEqual([]);
    config.harnesses = [entry({ command: 'no-such-command-xyz' })];
    await registry.sweep();
    expect(notified).toHaveLength(1);
    expect(notified[0]).toMatch(/不可用/);
    await registry.sweep(); // 没变化就不通知
    expect(notified).toHaveLength(1);
    config.harnesses = [entry()];
    await registry.sweep();
    expect(notified[1]).toMatch(/恢复可用/);
  });

  it('熔断:连续三次失败后拒绝,成功清零', () => {
    const run = (status: string) => ({ id: 'h1', harnessId: 'echo', status }) as never;
    for (let i = 0; i < 3; i += 1) registry.noteOutcome(run('failed'));
    expect(() => registry.checkBreaker('echo')).toThrow(/冷却中/);
    registry.noteOutcome(run('succeeded'));
    expect(() => registry.checkBreaker('echo')).not.toThrow();
  });

  it('自动搜索带各自的无头参数', async () => {
    const bin = join(dir, 'bin');
    await mkdir(bin, { recursive: true });
    await writeFile(join(bin, process.platform === 'win32' ? 'gemini.cmd' : 'gemini'), '');
    const original = process.env.PATH;
    process.env.PATH = `${bin}${delimiter}${original ?? ''}`;
    try {
      const found = await registry.discover();
      expect(found.find((item) => item.command === 'gemini')).toMatchObject({ args: ['-p', '{prompt}'], stdinPrompt: false });
    } finally {
      process.env.PATH = original;
    }
  });
});
