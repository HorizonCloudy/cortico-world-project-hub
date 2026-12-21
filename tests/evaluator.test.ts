import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { mkdtemp, realpath, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { EvalStore, runEvaluation, type EvalCase } from '../src/core/evaluator.ts';
import type { ExperienceCard } from '../src/core/experience.ts';

const NOW = '2026-01-01T00:00:00.000Z';

const card = (id: string, over: Partial<ExperienceCard> = {}): ExperienceCard => ({
  id,
  title: id,
  whenToUse: 'w',
  antiPatterns: [],
  preFlight: [],
  exitRule: 'e',
  errorHints: [],
  evidence: [],
  scope: 'global',
  enabled: false,
  uses: 0,
  helpful: 0,
  harmful: 0,
  createdAt: NOW,
  updatedAt: NOW,
  ...over,
});

const expectOnly = (n: number): EvalCase[] =>
  Array.from({ length: n }, (_, i) => ({ id: `e${i}`, code: `CODE_${i}`, expect: ['x_1'], forbid: [] }));

describe('评估器', () => {
  it('留出集有正向增量、零假阳性、canary 通过 → pass', () => {
    const report = runEvaluation(expectOnly(3), [card('x_1')], 'x_1');
    expect(report.passed).toBe(true);
    expect(report.improvement).toBe(3);
    expect(report.canary).toBe('pass');
  });

  it('用例不足 → 不给通过', () => {
    const report = runEvaluation(expectOnly(2), [card('x_1')], 'x_1');
    expect(report.passed).toBe(false);
    expect(report.reason).toContain('用例不足');
  });

  it('出现假阳性 → 不给通过', () => {
    const cases: EvalCase[] = [...expectOnly(3), { id: 'neg', code: 'X', expect: [], forbid: ['x_1'] }];
    const report = runEvaluation(cases, [card('x_1')], 'x_1');
    expect(report.passed).toBe(false);
    expect(report.falsePositives).toBe(1);
  });

  it('基线始终是停用候选卡(配对反事实),与它当前是否启用无关', () => {
    const report = runEvaluation(expectOnly(3), [card('x_1', { enabled: true })], 'x_1');
    expect(report.baselineHits).toBe(0);
    expect(report.improvement).toBe(3);
  });

  it('组合检查:已启用的卡叠加后违规 → 不给通过', () => {
    const cases: EvalCase[] = [...expectOnly(3), { id: 'combo', code: 'C', expect: [], forbid: ['x_2'] }];
    const cards = [card('x_1'), card('x_2', { enabled: true })];
    const report = runEvaluation(cases, cards, 'x_1');
    expect(report.composition.passed).toBe(false);
    expect(report.passed).toBe(false);
    expect(report.reason).toContain('组合');
  });

  it('作用域不匹配的卡不会注入', () => {
    const cases: EvalCase[] = expectOnly(3).map((c) => ({ ...c, projectId: 'p_other' }));
    const report = runEvaluation(cases, [card('x_1', { scope: 'p_mine' })], 'x_1');
    expect(report.hits).toBe(0);
    expect(report.passed).toBe(false);
  });
});

describe('EvalStore', () => {
  let dataDir: string;
  beforeEach(async () => {
    dataDir = await realpath(await mkdtemp(join(tmpdir(), 'hub-eval-')));
  });
  afterEach(async () => {
    await rm(dataDir, { recursive: true, force: true });
  });

  it('用例与报告可存可取', async () => {
    const store = new EvalStore({ dataDir });
    await store.addCase({ code: 'A', expect: ['x_1'] });
    expect((await store.cases()).length).toBe(1);
    await expect(store.addCase({ note: '空用例' })).rejects.toThrow();
    const report = runEvaluation(expectOnly(3), [card('x_1')], 'x_1');
    await store.saveReport(report);
    expect((await store.report('x_1'))?.passed).toBe(true);
  });
});
