/**
 * 评估器:经验卡启用前的机器证据。
 *
 * 为什么需要它:只靠人类判断和 AI 自报反馈,无法区分「越用越强」与「越用越偏」。
 * 这里做最小闭环:
 * - 留出集用例:每条写清「该注入哪些卡(expect)」「绝不能注入哪些卡(forbid)」;
 * - 配对回放:同一批用例,候选卡启用 vs 停用各跑一遍,比较命中数(improvement);
 * - 缺陷注入(canary):先证明评估器能抓住一张已知坏卡,再信任它的「通过」;
 * - 判据:用例数达标、零假阳性、有正向增量、canary 通过,四项全满足才算 pass。
 *
 * 存储:`<dataDir>/project-hub/eval/cases.json` 与 `reports/<cardId>.json`。
 */
import { promises as fs } from 'node:fs';
import path from 'node:path';
import { newId } from './model.ts';
import { selectCards, type ExperienceCard } from './experience.ts';
import { writeJsonAtomic } from './persist.ts';

export interface EvalCase {
  id: string;
  /** 错误码或工具名片段,模拟一次失败。 */
  code?: string;
  /** 自然语言场景，和在线检索使用相同的词面相关性判断。 */
  text?: string;
  /** 模拟的项目作用域。 */
  projectId?: string;
  /** 必须注入的卡 id。 */
  expect: string[];
  /** 绝不能注入的卡 id。 */
  forbid: string[];
  note?: string;
}

export interface EvalDetail {
  caseId: string;
  ok: boolean;
  injected: string[];
  expect: string[];
  forbid: string[];
}

export interface EvalReport {
  cardId: string;
  at: string;
  cases: number;
  hits: number;
  misses: number;
  falsePositives: number;
  baselineHits: number;
  improvement: number;
  canary: 'pass' | 'fail';
  /** 组合检查:把已启用的卡与候选卡同时注入后,是否出现 forbid 违规。 */
  composition: { falsePositives: number; passed: boolean };
  /** 留出集有正向增量、零假阳性、canary 通过。 */
  passed: boolean;
  reason: string;
  details: EvalDetail[];
}

export const EVAL_LIMITS = {
  maxCases: 200,
  /** 少于此数不给通过:一个用例证明不了什么。 */
  minCases: 3,
  maxText: 400,
} as const;

const BUDGET = 1_000_000;

function text(value: unknown, field: string, max: number, opts?: { allowEmpty?: boolean }): string {
  if (value === undefined || value === null) {
    if (opts?.allowEmpty) return '';
    throw new Error(`${field} 不能为空`);
  }
  if (typeof value !== 'string') throw new Error(`${field} 必须是字符串`);
  const trimmed = value.trim();
  if (!trimmed && !opts?.allowEmpty) throw new Error(`${field} 不能为空`);
  if (trimmed.length > max) throw new Error(`${field} 超过 ${max} 字符`);
  return trimmed;
}

function idList(value: unknown, field: string): string[] {
  if (value === undefined || value === null) return [];
  if (!Array.isArray(value)) throw new Error(`${field} 必须是字符串数组`);
  if (value.length > 20) throw new Error(`${field} 最多 20 项`);
  return value.map((item, i) => text(item, `${field}[${i}]`, 64));
}

export function parseCase(raw: unknown): EvalCase {
  const o = (raw ?? {}) as Record<string, unknown>;
  const item: EvalCase = {
    id: o.id === undefined || o.id === '' ? newId('e') : text(o.id, 'id', 64),
    expect: idList(o.expect, 'expect'),
    forbid: idList(o.forbid, 'forbid'),
  };
  // 新版显式提交空场景表示只测错误码；字段缺失才兼容旧版混填。
  if (o.text !== undefined && o.text !== null) item.text = text(o.text, 'text', EVAL_LIMITS.maxText, { allowEmpty: true });
  if (o.code !== undefined && o.code !== null && o.code !== '') item.code = text(o.code, 'code', 120);
  if (o.projectId !== undefined && o.projectId !== null && o.projectId !== '') item.projectId = text(o.projectId, 'projectId', 80);
  if (o.note !== undefined && o.note !== null && o.note !== '') item.note = text(o.note, 'note', EVAL_LIMITS.maxText);
  if (!item.expect.length && !item.forbid.length) throw new Error('用例至少要有 expect 或 forbid 一项');
  return item;
}

function replayQuery(item: EvalCase) {
  // 旧面板把场景也存入 code。保留错误码匹配，带空白或汉字的旧输入同时走词面检索。
  // 不改写历史记录，单独的工具名、错误码仍按原语义回放。
  const legacy = item.code && /[\s\p{Script=Han}]/u.test(item.code) ? item.code : undefined;
  return { code: item.code, text: item.text ?? legacy, projectId: item.projectId, budget: BUDGET };
}

function matches(item: EvalCase, injected: ReadonlySet<string>): boolean {
  return item.expect.every((id) => injected.has(id)) && item.forbid.every((id) => !injected.has(id));
}

/** 一张永远会命中的合成坏卡:canary 用它证明「评估器抓得住坏卡」。 */
function canaryCard(): ExperienceCard {
  return {
    id: 'x_canary_bad',
    title: 'canary',
    whenToUse: 'never',
    antiPatterns: [],
    preFlight: [],
    exitRule: 'never',
    errorHints: [{ code: 'CANARY', nextAction: 'never' }],
    evidence: [],
    scope: 'global',
    enabled: true,
    uses: 0,
    helpful: 0,
    harmful: 0,
    createdAt: '2026-01-01T00:00:00.000Z',
    updatedAt: '2026-01-01T00:00:00.000Z',
  };
}

/**
 * 配对回放:候选卡启用 vs 停用,在同一批留出用例上比较。
 * canary:先确认评估器能识别「坏卡被 forbid 却仍注入」,否则整个评估不可信。
 */
export function runEvaluation(
  cases: readonly EvalCase[],
  cards: readonly ExperienceCard[],
  candidateId: string,
  opts?: { at?: string; minCases?: number },
): EvalReport {
  const minCases = opts?.minCases ?? EVAL_LIMITS.minCases;
  const withCandidate = cards.map((c) => (c.id === candidateId ? { ...c, enabled: true } : c));
  const withoutCandidate = cards.map((c) => (c.id === candidateId ? { ...c, enabled: false } : c));

  const details: EvalDetail[] = [];
  let hits = 0;
  let baselineHits = 0;
  let falsePositives = 0;
  for (const item of cases) {
    const injected = new Set(selectCards(withCandidate, replayQuery(item)).ids);
    const baseline = new Set(selectCards(withoutCandidate, replayQuery(item)).ids);
    const ok = matches(item, injected);
    const base = matches(item, baseline);
    if (ok) hits += 1;
    if (base) baselineHits += 1;
    // 只算候选卡**新引入**的违规:基线本来就违反的,不记在候选卡头上(由组合检查负责)。
    if (!ok && item.forbid.some((id) => injected.has(id)) && !item.forbid.some((id) => baseline.has(id))) falsePositives += 1;
    details.push({ caseId: item.id, ok, injected: [...injected], expect: item.expect, forbid: item.forbid });
  }

  // 组合检查:已启用的卡全部生效,再叠加候选卡。单卡安全不等于组合安全。
  const enabledIds = new Set(cards.filter((c) => c.enabled).map((c) => c.id));
  const composed = cards.map((c) => ({ ...c, enabled: enabledIds.has(c.id) || c.id === candidateId }));
  let compositionFalsePositives = 0;
  for (const item of cases) {
    const injected = new Set(selectCards(composed, replayQuery(item)).ids);
    if (item.forbid.some((id) => injected.has(id))) compositionFalsePositives += 1;
  }
  const compositionOk = compositionFalsePositives === 0;

  // canary:合成一张必中的坏卡,评估器必须能把它判成违规。
  const canaryInjected = new Set(selectCards([canaryCard()], { code: 'CANARY', budget: BUDGET }).ids);
  const canaryCaught = canaryInjected.has('x_canary_bad') && !matches({ id: 'canary', expect: [], forbid: ['x_canary_bad'] }, canaryInjected);
  const canary: EvalReport['canary'] = canaryCaught ? 'pass' : 'fail';

  const improvement = hits - baselineHits;
  const reasons: string[] = [];
  if (cases.length < minCases) reasons.push(`用例不足(${cases.length}/${minCases})`);
  if (falsePositives > 0) reasons.push(`有 ${falsePositives} 条假阳性`);
  if (!compositionOk) reasons.push(`组合检查发现 ${compositionFalsePositives} 条冲突(已启用的卡叠加后违规)`);
  if (improvement <= 0) reasons.push(`相对停用候选卡没有正向增量(${improvement})`);
  if (canary === 'fail') reasons.push('canary 未抓住已知坏卡,评估器本身不可信');
  const passed = reasons.length === 0;
  return {
    cardId: candidateId,
    at: opts?.at ?? new Date().toISOString(),
    cases: cases.length,
    hits,
    misses: cases.length - hits,
    falsePositives,
    baselineHits,
    improvement,
    canary,
    composition: { falsePositives: compositionFalsePositives, passed: compositionOk },
    passed,
    reason: passed ? '留出集有正向增量、零假阳性、canary 通过' : reasons.join(';'),
    details,
  };
}

export class EvalStore {
  private readonly dir: string;
  private readonly casesFile: string;
  private readonly reportsDir: string;

  constructor(opts: { dataDir: string }) {
    this.dir = path.join(opts.dataDir, 'project-hub', 'eval');
    this.casesFile = path.join(this.dir, 'cases.json');
    this.reportsDir = path.join(this.dir, 'reports');
  }

  async cases(): Promise<EvalCase[]> {
    try {
      const raw: unknown = JSON.parse(await fs.readFile(this.casesFile, 'utf8'));
      if (!Array.isArray(raw)) return [];
      const out: EvalCase[] = [];
      for (const entry of raw) {
        try {
          out.push(parseCase(entry));
        } catch {
          // 坏用例跳过。
        }
      }
      return out;
    } catch {
      return [];
    }
  }

  async addCase(raw: unknown): Promise<EvalCase[]> {
    const item = parseCase(raw);
    const all = await this.cases();
    if (all.length >= EVAL_LIMITS.maxCases) throw new Error(`评估用例已达上限 ${EVAL_LIMITS.maxCases}`);
    if (all.some((c) => c.id === item.id)) throw new Error(`用例 id 已存在:${item.id}`);
    const next = [...all, item];
    await writeJsonAtomic(this.casesFile, next);
    return next;
  }

  async saveReport(report: EvalReport): Promise<void> {
    await writeJsonAtomic(path.join(this.reportsDir, `${report.cardId}.json`), report);
  }

  async report(cardId: string): Promise<EvalReport | undefined> {
    try {
      const o = JSON.parse(await fs.readFile(path.join(this.reportsDir, `${cardId}.json`), 'utf8')) as Record<string, unknown> & {
        cardId?: unknown;
        passed?: unknown;
        pass?: unknown;
        composition?: { falsePositives?: unknown; passed?: unknown; pass?: unknown };
      };
      // 旧报告把布尔叫 pass:读时归一,写时只用 passed。
      const passed = o.passed ?? o.pass;
      if (typeof o.cardId !== 'string' || typeof passed !== 'boolean') return undefined;
      const composition = o.composition ?? {};
      const compositionPassed = (composition.passed ?? composition.pass) === true;
      const falsePositives = Number(composition.falsePositives) || 0;
      delete o.pass;
      if (o.composition) delete o.composition.pass;
      return { ...o, passed, composition: { falsePositives, passed: compositionPassed } } as unknown as EvalReport;
    } catch {
      return undefined;
    }
  }
}
