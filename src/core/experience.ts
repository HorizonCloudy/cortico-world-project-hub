/**
 * 经验卡:从真实失败与审计里蒸馏出的「工具使用属性」,按需注入回执,不常驻提示词。
 *
 * - 存储:`<dataDir>/project-hub/experience/<id>.json`,一卡一文件,原子写。
 * - 权限:AI 只能**提议**(enabled 恒为 false);启用、停用、删除只有人类能在面板做。
 * - 有界:卡片总数、启用数、注入 token 预算都有上限(池子无界会从「越用越强」变成「越用越差」)。
 * - 计数:helpful / harmful 由使用反馈原位累加,不重写正文(避免 context collapse)。
 */
import { createHash } from 'node:crypto';
import { promises as fs } from 'node:fs';
import path from 'node:path';
import { cleanText, newId } from './model.ts';
import { writeJsonAtomic } from './persist.ts';

export interface ExperienceHint {
  /** 错误码或工具名片段。 */
  code: string;
  /** 遇到它时下一步做什么。 */
  nextAction: string;
}

export interface ExperienceCard {
  id: string;
  title: string;
  whenToUse: string;
  antiPatterns: string[];
  preFlight: string[];
  goldenRecipe?: string;
  exitRule: string;
  errorHints: ExperienceHint[];
  evidence: string[];
  /** 作用域:`global` 或某个项目 id;跨项目不许串味。 */
  scope: string;
  /** 被这张卡取代的旧卡 id(替代链,不删除历史)。 */
  supersedes?: string;
  /** 过期时间(ISO);过期后不再注入。 */
  expiresAt?: string;
  /** 来源(证据出处,如审计条目或 Harness 运行 id)。 */
  source?: string;
  /** 只有人类能改。 */
  enabled: boolean;
  uses: number;
  helpful: number;
  harmful: number;
  createdAt: string;
  updatedAt: string;
}

export const EXPERIENCE_LIMITS = {
  maxCards: 40,
  maxEnabled: 12,
  maxTitle: 120,
  maxText: 600,
  maxList: 6,
  maxHints: 8,
  /** 注入回执的 token 预算(估算值)。 */
  injectTokenBudget: 700,
} as const;

export class ExperienceError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'ExperienceError';
  }
}

/** 保守的 token 估算:中文约 1 字 1 token,英文约 4 字符 1 token,统一按 2 字符 1 token 估。 */
export function estimateTokens(text: string): number {
  return Math.ceil([...String(text)].length / 2);
}

function str(value: unknown, field: string, max: number, opts?: { allowEmpty?: boolean }): string {
  try {
    return cleanText(value, max, field, opts);
  } catch (error) {
    throw new ExperienceError((error as Error).message);
  }
}

function strList(value: unknown, field: string, maxItems: number): string[] {
  if (value === undefined || value === null) return [];
  if (!Array.isArray(value)) throw new ExperienceError(`${field} 必须是字符串数组`);
  if (value.length > maxItems) throw new ExperienceError(`${field} 最多 ${maxItems} 条`);
  return value.map((item, i) => str(item, `${field}[${i}]`, EXPERIENCE_LIMITS.maxText));
}

function parseHints(value: unknown): ExperienceHint[] {
  if (value === undefined || value === null) return [];
  if (!Array.isArray(value)) throw new ExperienceError('errorHints 必须是数组');
  if (value.length > EXPERIENCE_LIMITS.maxHints) throw new ExperienceError(`errorHints 最多 ${EXPERIENCE_LIMITS.maxHints} 条`);
  return value.map((raw, i) => {
    const o = (raw ?? {}) as Record<string, unknown>;
    return {
      code: str(o.code, `errorHints[${i}].code`, 80),
      nextAction: str(o.nextAction, `errorHints[${i}].nextAction`, EXPERIENCE_LIMITS.maxText),
    };
  });
}

/** 从磁盘 JSON 重建并校验一张卡;坏数据 fail-closed。 */
export function parseCard(raw: unknown): ExperienceCard {
  const o = (raw ?? {}) as Record<string, unknown>;
  const card: ExperienceCard = {
    id: str(o.id, 'id', 64),
    title: str(o.title, 'title', EXPERIENCE_LIMITS.maxTitle),
    whenToUse: str(o.whenToUse, 'whenToUse', EXPERIENCE_LIMITS.maxText),
    antiPatterns: strList(o.antiPatterns, 'antiPatterns', EXPERIENCE_LIMITS.maxList),
    preFlight: strList(o.preFlight, 'preFlight', EXPERIENCE_LIMITS.maxList),
    exitRule: str(o.exitRule, 'exitRule', EXPERIENCE_LIMITS.maxText),
    errorHints: parseHints(o.errorHints),
    evidence: strList(o.evidence, 'evidence', EXPERIENCE_LIMITS.maxList),
    scope: typeof o.scope === 'string' && o.scope.trim() ? str(o.scope, 'scope', 80) : 'global',
    enabled: o.enabled === true,
    uses: Number.isFinite(o.uses) ? Math.max(0, Math.floor(Number(o.uses))) : 0,
    helpful: Number.isFinite(o.helpful) ? Math.max(0, Math.floor(Number(o.helpful))) : 0,
    harmful: Number.isFinite(o.harmful) ? Math.max(0, Math.floor(Number(o.harmful))) : 0,
    createdAt: str(o.createdAt, 'createdAt', 64),
    updatedAt: str(o.updatedAt, 'updatedAt', 64),
  };
  if (o.goldenRecipe !== undefined && o.goldenRecipe !== null && o.goldenRecipe !== '') {
    card.goldenRecipe = str(o.goldenRecipe, 'goldenRecipe', EXPERIENCE_LIMITS.maxText);
  }
  const supersedes = o.supersedes === undefined || o.supersedes === null || o.supersedes === '' ? undefined : str(o.supersedes, 'supersedes', 64);
  if (supersedes) card.supersedes = supersedes;
  const source = o.source === undefined || o.source === null || o.source === '' ? undefined : str(o.source, 'source', 200);
  if (source) card.source = source;
  if (o.expiresAt !== undefined && o.expiresAt !== null && o.expiresAt !== '') {
    const expiresAt = str(o.expiresAt, 'expiresAt', 64);
    if (Number.isNaN(Date.parse(expiresAt))) throw new ExperienceError('expiresAt 不是合法时间');
    card.expiresAt = expiresAt;
  }
  return card;
}

/** 一张卡的紧凑注入文本(带预算裁剪)。 */
export function formatCard(card: ExperienceCard): string {
  const lines = [`[经验卡 ${card.id}] ${card.title}`, `何时用:${card.whenToUse}`];
  if (card.preFlight.length) lines.push(`先检查:${card.preFlight.join(';')}`);
  if (card.antiPatterns.length) lines.push(`别这样做:${card.antiPatterns.join(';')}`);
  if (card.goldenRecipe) lines.push(`推荐做法:${card.goldenRecipe}`);
  lines.push(`收尾:${card.exitRule}`);
  if (card.errorHints.length) lines.push(`出错时:${card.errorHints.map((h) => `${h.code}→${h.nextAction}`).join(';')}`);
  return lines.join('\n');
}

/**
 * 内容摘要:只算「经验本身」(适用时机、反模式、前置检查、配方、退出规则、错误提示),
 * 不算标题、作用域、计数与启用状态。同内容 = 同一条经验,换个标题也一样。
 */
export function cardDigest(card: Pick<ExperienceCard, 'whenToUse' | 'antiPatterns' | 'preFlight' | 'goldenRecipe' | 'exitRule' | 'errorHints'>): string {
  const canonical = JSON.stringify([
    card.whenToUse.trim(),
    card.antiPatterns,
    card.preFlight,
    card.goldenRecipe ?? '',
    card.exitRule.trim(),
    card.errorHints.map((hint) => [hint.code, hint.nextAction]),
  ]);
  return createHash('sha256').update(canonical).digest('hex').slice(0, 16);
}

/**
 * 建议退役:反馈明确说它有害(至少 3 次有害,且有害明显多于有用)。
 * 只是建议:注入会跳过它,是否停用或删除仍由人类决定。
 */
export function suggestRetire(card: Pick<ExperienceCard, 'helpful' | 'harmful'>): boolean {
  return card.harmful >= 3 && card.harmful > card.helpful + 1;
}

/** 选择时的上下文:错误码、项目、查询文本(任务标题、项目摘要…)与预算。 */
export interface SelectOptions {
  code?: string;
  projectId?: string;
  budget?: number;
  /** 查询文本:做词法相关性排序用(没有嵌入模型也能多一个信号)。 */
  text?: string;
  /** 向量信号:查询向量与每张卡的向量(按卡 id)。缺卡 = 没有信号。 */
  vectors?: { query: readonly number[]; cards: Map<string, readonly number[]> };
}

/** 余弦相似度;维度不一致或零向量时返回 -1(当作没有信号)。 */
export function cosine(a: readonly number[], b: readonly number[]): number {
  if (!a.length || a.length !== b.length) return -1;
  let dot = 0;
  let na = 0;
  let nb = 0;
  for (let i = 0; i < a.length; i += 1) {
    dot += a[i]! * b[i]!;
    na += a[i]! * a[i]!;
    nb += b[i]! * b[i]!;
  }
  return na && nb ? dot / Math.sqrt(na * nb) : -1;
}

/** 切成小写词与记号(含中文连续段、错误码里的下划线与点);中文另补二元组,免得长句整段匹配不上。 */
function terms(text: string): Map<string, boolean> {
  // true 表示独立词；自动补的双字片段不能覆盖同名的独立词。
  const out = new Map<string, boolean>();
  for (const raw of String(text || '')
    .toLowerCase()
    .split(/[^a-z0-9\u4e00-\u9fff_.-]+/)) {
    if (raw.length < 2) continue;
    out.set(raw, true);
    if (/[\u4e00-\u9fff]/.test(raw) && raw.length > 2) {
      for (let i = 0; i + 2 <= raw.length; i += 1) {
        const pair = raw.slice(i, i + 2);
        if (!out.has(pair)) out.set(pair, false);
      }
    }
  }
  return out;
}

/**
 * 词法相关性:查询词命中卡的哪些字段,取该字段的最高权重累加。
 * 这是「多信号检索」里不需要模型的那一路:关键词 + 实体(错误码、工具名)+ 标题/适用时机的加权。
 */
export function lexicalScore(card: ExperienceCard, query: string): number {
  const queryTerms = terms(query);
  if (!queryTerms.size) return 0;
  const fields: Array<[string, number]> = [
    [card.title, 3],
    [card.whenToUse, 2],
    [card.errorHints.map((hint) => `${hint.code} ${hint.nextAction}`).join(' '), 2],
    [card.goldenRecipe ?? '', 1.5],
    [card.antiPatterns.join(' '), 1.5],
    [card.preFlight.join(' '), 1.5],
    [card.exitRule, 1],
  ].map(([text, weight]) => [String(text).toLowerCase(), weight as number]);
  let score = 0;
  let matches = 0;
  let fullMatch = false;
  for (const [term, whole] of queryTerms) {
    let weight = 0;
    for (const [text, fieldWeight] of fields) if (text.includes(term)) weight = Math.max(weight, fieldWeight);
    if (weight > 0) {
      matches++;
      fullMatch ||= whole;
      score += weight;
    }
  }
  // 单个双字片段可能只是偶合；完整词、标题命中和多片段匹配保留原权重。
  return matches === 1 && !fullMatch && score < 3 ? score / 2 : score;
}

/** 按错误码挑最相关的卡,再按词法相关、净分、新旧排序,最后按 token 预算截断。 */
/**
 * 相关性的最低门槛:有查询文本或向量信号时，完全不相关的卡宁可一张都不选。
 * 只是起步阈值，可在调用处覆盖。
 */
export const RELEVANCE_MIN = { lexical: 2, cosine: 0.35 };

/** 一张卡和这次查询是否相关:错误码命中、词面过阈、或向量余弦过阈。没有查询信号时一律放行。 */
export function isRelevant(card: ExperienceCard, opts?: SelectOptions): boolean {
  if (!opts) return true;
  if (!opts.text && !opts.vectors) return true;
  if (opts.code && card.errorHints.some((hint) => opts.code!.includes(hint.code))) return true;
  if (opts.text && lexicalScore(card, opts.text) >= RELEVANCE_MIN.lexical) return true;
  if (opts.vectors) {
    const vector = opts.vectors.cards.get(card.id);
    if (vector && cosine(opts.vectors.query, vector) >= RELEVANCE_MIN.cosine) return true;
  }
  return false;
}

/** 这张卡现在能被注入吗:启用、未被可用后继替代、未退休、未过期、作用域匹配。 */
function injectable(card: ExperienceCard, now: number, superseded: Set<string>, projectId?: string): boolean {
  return (
    card.enabled &&
    !superseded.has(card.id) &&
    !suggestRetire(card) &&
    (!card.expiresAt || Date.parse(card.expiresAt) > now) &&
    (!projectId || card.scope === 'global' || card.scope === projectId)
  );
}

/** 排序:错误码命中 → 向量相似度 → 词面相关 → 净分 → 新旧。 */
function compareCards(
  a: ExperienceCard,
  b: ExperienceCard,
  rank: { code?: string; scores: Map<string, number>; vectors?: SelectOptions['vectors'] },
): number {
  const hitA = rank.code && a.errorHints.some((h) => rank.code!.includes(h.code)) ? 1 : 0;
  const hitB = rank.code && b.errorHints.some((h) => rank.code!.includes(h.code)) ? 1 : 0;
  if (hitA !== hitB) return hitB - hitA;
  if (rank.vectors) {
    const simA = rank.vectors.cards.has(a.id) ? cosine(rank.vectors.query, rank.vectors.cards.get(a.id)!) : -1;
    const simB = rank.vectors.cards.has(b.id) ? cosine(rank.vectors.query, rank.vectors.cards.get(b.id)!) : -1;
    if (simA !== simB) return simB - simA;
  }
  const lexA = rank.scores.get(a.id) ?? 0;
  const lexB = rank.scores.get(b.id) ?? 0;
  if (lexA !== lexB) return lexB - lexA;
  const net = b.helpful - b.harmful - (a.helpful - a.harmful);
  // 净分相同时新的优先:旧结论随时间更容易过时。
  return net !== 0 ? net : Date.parse(b.updatedAt) - Date.parse(a.updatedAt);
}

export function selectCards(cards: readonly ExperienceCard[], opts?: SelectOptions): { text: string; ids: string[] } {
  const budget = opts?.budget ?? EXPERIENCE_LIMITS.injectTokenBudget;
  const now = Date.now();
  // 替代链:后继卡对当前项目可用时，被它取代的旧卡不再注入(旧卡仍是历史，不删除)。
  // 只看对当前项目可用的后继卡:项目专属卡只替代该项目里的旧卡，不波及其他项目。
  const superseded = new Set(
    cards
      .filter(
        (c) =>
          c.supersedes &&
          c.enabled &&
          !suggestRetire(c) &&
          (!c.expiresAt || Date.parse(c.expiresAt) > now) &&
          (!opts?.projectId || c.scope === 'global' || c.scope === opts.projectId),
      )
      .map((c) => c.supersedes!),
  );
  const enabled = cards.filter((c) => injectable(c, now, superseded, opts?.projectId)).filter((c) => isRelevant(c, opts));
  // 词面分预先算好,排序里不重复计算。
  const scores = new Map(enabled.map((c) => [c.id, opts?.text ? lexicalScore(c, opts.text) : 0]));
  const ranked = [...enabled].sort((a, b) => compareCards(a, b, { code: opts?.code, scores, vectors: opts?.vectors }));
  const parts: string[] = [];
  const ids: string[] = [];
  let used = 0;
  for (const card of ranked) {
    const text = formatCard(card);
    const cost = estimateTokens(text);
    if (used + cost > budget) continue;
    used += cost;
    parts.push(text);
    ids.push(card.id);
  }
  return { text: parts.join('\n\n'), ids };
}

export class ExperienceStore {
  private readonly dir: string;
  private readonly clock: () => Date;

  constructor(opts: { dataDir: string; clock?: () => Date }) {
    this.dir = path.join(opts.dataDir, 'project-hub', 'experience');
    this.clock = opts.clock ?? (() => new Date());
  }

  private now(): string {
    return this.clock().toISOString();
  }

  private file(id: string): string {
    if (!/^[A-Za-z0-9_-]{1,64}$/.test(id)) throw new ExperienceError(`非法经验卡 id:${id}`);
    return path.join(this.dir, `${id}.json`);
  }

  async ensure(): Promise<void> {
    await fs.mkdir(this.dir, { recursive: true });
  }

  async list(): Promise<ExperienceCard[]> {
    let names: string[];
    try {
      names = await fs.readdir(this.dir);
    } catch {
      return [];
    }
    const out: ExperienceCard[] = [];
    for (const name of names) {
      if (!name.endsWith('.json')) continue;
      const raw = await fs.readFile(path.join(this.dir, name), 'utf8').catch(() => '');
      if (!raw) continue;
      try {
        out.push(parseCard(JSON.parse(raw)));
      } catch {
        // 坏卡跳过,不影响其余。
      }
    }
    return out.sort((a, b) => (a.createdAt < b.createdAt ? 1 : -1));
  }

  private async write(card: ExperienceCard): Promise<void> {
    await this.ensure();
    await writeJsonAtomic(this.file(card.id), card);
  }

  /** AI 提议一张卡:enabled 恒为 false,等人类在面板启用。 */
  async propose(input: Record<string, unknown>, actor: 'ai' | 'human'): Promise<ExperienceCard> {
    const cards = await this.list();
    if (cards.length >= EXPERIENCE_LIMITS.maxCards) {
      throw new ExperienceError(`经验卡已达上限 ${EXPERIENCE_LIMITS.maxCards};请人类先清理或退役旧卡`);
    }
    const now = this.now();
    const card = parseCard({
      id: newId('x'),
      title: input.title,
      whenToUse: input.whenToUse,
      antiPatterns: input.antiPatterns,
      preFlight: input.preFlight,
      goldenRecipe: input.goldenRecipe,
      exitRule: input.exitRule,
      errorHints: input.errorHints,
      evidence: input.evidence,
      scope: input.scope,
      supersedes: input.supersedes,
      expiresAt: input.expiresAt,
      source: input.source,
      enabled: false,
      uses: 0,
      helpful: 0,
      harmful: 0,
      createdAt: now,
      updatedAt: now,
    });
    // 与已有卡标题重复时不拒绝,但要求证据里能看出区别:这里只做精确标题去重。
    if (cards.some((c) => c.title === card.title)) throw new ExperienceError(`已有同名经验卡:${card.title}`);
    // 内容寻址:同样的经验换个标题也不重复收(也为以后跨部署继承留一个稳定标识)。
    const digest = cardDigest(card);
    if (cards.some((c) => cardDigest(c) === digest)) {
      throw new ExperienceError('已存在内容相同的经验卡:请引用或替代旧卡,不要重复提议');
    }
    await this.write(card);
    void actor;
    return card;
  }

  /** 人类专属:启用/停用。启用数有上限。 */
  async setEnabled(id: string, enabled: boolean): Promise<ExperienceCard> {
    const cards = await this.list();
    const card = cards.find((c) => c.id === id);
    if (!card) throw new ExperienceError(`经验卡不存在:${id}`);
    if (enabled && cards.filter((c) => c.enabled && c.id !== id).length >= EXPERIENCE_LIMITS.maxEnabled) {
      throw new ExperienceError(`已启用的经验卡已达上限 ${EXPERIENCE_LIMITS.maxEnabled};先停用一些`);
    }
    card.enabled = enabled;
    card.updatedAt = this.now();
    await this.write(card);
    return card;
  }

  /** 人类专属:删除。 */
  async remove(id: string): Promise<void> {
    await fs.rm(this.file(id), { force: true });
  }

  /** AI 可做:原位累加使用计数与有用/有害反馈,不改正文。 */
  async recordFeedback(id: string, helpful: boolean): Promise<ExperienceCard> {
    const cards = await this.list();
    const card = cards.find((c) => c.id === id);
    if (!card) throw new ExperienceError(`经验卡不存在:${id}`);
    card.uses += 1;
    if (helpful) card.helpful += 1;
    else card.harmful += 1;
    card.updatedAt = this.now();
    await this.write(card);
    return card;
  }
}
