/**
 * 经验卡:从真实失败与审计里蒸馏出的「工具使用属性」,按需注入回执,不常驻提示词。
 *
 * - 存储:`<dataDir>/project-hub/experience/<id>.json`,一卡一文件,原子写。
 * - 权限:AI 只能**提议**(enabled 恒为 false);启用、停用、删除只有人类能在面板做。
 * - 有界:卡片总数、启用数、注入 token 预算都有上限(池子无界会从「越用越强」变成「越用越差」)。
 * - 计数:helpful / harmful 由使用反馈原位累加,不重写正文(避免 context collapse)。
 */
import { promises as fs } from 'node:fs';
import path from 'node:path';
import { cleanText, newId } from './model.ts';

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

/** 按错误码挑最相关的卡,再按 token 预算截断;返回可注入的文本与用掉的卡 id。 */
export function selectCards(cards: readonly ExperienceCard[], opts?: { code?: string; budget?: number }): { text: string; ids: string[] } {
  const budget = opts?.budget ?? EXPERIENCE_LIMITS.injectTokenBudget;
  const enabled = cards.filter((c) => c.enabled);
  const ranked = [...enabled].sort((a, b) => {
    const hitA = opts?.code && a.errorHints.some((h) => opts.code!.includes(h.code)) ? 1 : 0;
    const hitB = opts?.code && b.errorHints.some((h) => opts.code!.includes(h.code)) ? 1 : 0;
    if (hitA !== hitB) return hitB - hitA;
    return b.helpful - b.harmful - (a.helpful - a.harmful);
  });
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
    const file = this.file(card.id);
    const tmp = `${file}.tmp-${process.pid}-${Date.now().toString(36)}`;
    await fs.writeFile(tmp, JSON.stringify(card, null, 2), 'utf8');
    await fs.rename(tmp, file);
  }

  /** AI 提议一张卡:enabled 恒为 false,等人类在面板启用。 */
  async propose(input: Record<string, unknown>, actor: 'ai' | 'human'): Promise<ExperienceCard> {
    const cards = await this.list();
    if (cards.length >= EXPERIENCE_LIMITS.maxCards) {
      throw new ExperienceError(`经验卡已达上限 ${EXPERIENCE_LIMITS.maxCards};请人类先清理或退役旧卡`);
    }
    const now = this.now();
    const card: ExperienceCard = {
      id: newId('x'),
      title: str(input.title, 'title', EXPERIENCE_LIMITS.maxTitle),
      whenToUse: str(input.whenToUse, 'whenToUse', EXPERIENCE_LIMITS.maxText),
      antiPatterns: strList(input.antiPatterns, 'antiPatterns', EXPERIENCE_LIMITS.maxList),
      preFlight: strList(input.preFlight, 'preFlight', EXPERIENCE_LIMITS.maxList),
      exitRule: str(input.exitRule, 'exitRule', EXPERIENCE_LIMITS.maxText),
      errorHints: parseHints(input.errorHints),
      evidence: strList(input.evidence, 'evidence', EXPERIENCE_LIMITS.maxList),
      enabled: false,
      uses: 0,
      helpful: 0,
      harmful: 0,
      createdAt: now,
      updatedAt: now,
    };
    if (input.goldenRecipe !== undefined && input.goldenRecipe !== null && input.goldenRecipe !== '') {
      card.goldenRecipe = str(input.goldenRecipe, 'goldenRecipe', EXPERIENCE_LIMITS.maxText);
    }
    // 与已有卡标题重复时不拒绝,但要求证据里能看出区别:这里只做精确标题去重。
    if (cards.some((c) => c.title === card.title)) throw new ExperienceError(`已有同名经验卡:${card.title}`);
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
