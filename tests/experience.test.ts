import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import {
  EXPERIENCE_LIMITS,
  ExperienceError,
  ExperienceStore,
  estimateTokens,
  parseCard,
  selectCards,
} from '../src/core/experience.ts';

let dataDir: string;
let store: ExperienceStore;

beforeEach(async () => {
  dataDir = await mkdtemp(join(tmpdir(), 'hub-exp-'));
  store = new ExperienceStore({ dataDir });
});

afterEach(async () => {
  await rm(dataDir, { recursive: true, force: true });
});

const base = (n: number) => ({
  title: `经验 ${n}`,
  whenToUse: `场景 ${n}`,
  exitRule: '回执里能看到结果',
});

describe('经验卡', () => {
  it('AI 提议的卡默认未启用', async () => {
    const card = await store.propose(base(1), 'ai');
    expect(card.enabled).toBe(false);
    expect((await store.list()).map((c) => c.id)).toEqual([card.id]);
  });

  it('同名卡拒绝', async () => {
    await store.propose(base(1), 'ai');
    await expect(store.propose(base(1), 'ai')).rejects.toBeInstanceOf(ExperienceError);
  });

  it('启用数量有上限', async () => {
    const cards = [];
    for (let i = 0; i < EXPERIENCE_LIMITS.maxEnabled + 1; i += 1) cards.push(await store.propose(base(i), 'ai'));
    for (const card of cards.slice(0, EXPERIENCE_LIMITS.maxEnabled)) await store.setEnabled(card.id, true);
    await expect(store.setEnabled(cards[EXPERIENCE_LIMITS.maxEnabled]!.id, true)).rejects.toThrow(/上限/);
  });

  it('反馈计数原位累加,不改正文', async () => {
    const card = await store.propose(base(1), 'ai');
    const after = await store.recordFeedback(card.id, true);
    expect(after.uses).toBe(1);
    expect(after.helpful).toBe(1);
    expect(after.title).toBe(card.title);
    await store.recordFeedback(card.id, false);
    expect((await store.list())[0]!.harmful).toBe(1);
  });

  it('注入只取启用的卡,按错误码排序并守住预算', async () => {
    const a = await store.propose({ ...base(1), errorHints: [{ code: 'E_LOCK', nextAction: '重试' }] }, 'ai');
    const b = await store.propose(base(2), 'ai');
    await store.setEnabled(a.id, true);
    await store.setEnabled(b.id, true);
    const all = await store.list();
    const hit = selectCards(all, { code: 'E_LOCKED' });
    expect(hit.ids[0]).toBe(a.id);
    const tiny = selectCards(all, { budget: 1 });
    expect(tiny.ids.length).toBe(0);
    await store.setEnabled(a.id, false);
    expect(selectCards(await store.list(), { code: 'E_LOCKED' }).ids).not.toContain(a.id);
  });

  it('作用域与过期:别的项目的卡不注入,过期卡不注入', async () => {
    const a = await store.propose({ ...base(1), scope: 'p_A' }, 'ai');
    const b = await store.propose({ ...base(2), scope: 'p_B' }, 'ai');
    const c = await store.propose({ ...base(3), expiresAt: '2020-01-01T00:00:00Z' }, 'ai');
    for (const card of [a, b, c]) await store.setEnabled(card.id, true);
    const cards = await store.list();
    const inA = selectCards(cards, { projectId: 'p_A' }).ids;
    expect(inA).toContain(a.id);
    expect(inA).not.toContain(b.id);
    expect(inA).not.toContain(c.id);
    expect(selectCards(cards, { projectId: 'p_B' }).ids).toContain(b.id);
    // 不传项目时是面板的全局视图。
    expect(selectCards(cards).ids).toContain(b.id);
  });

  it('坏卡 fail-closed', () => {
    expect(() => parseCard({ id: 'x', title: '' })).toThrow();
    expect(() => parseCard({ id: 'x', title: 't', whenToUse: 'w', exitRule: 'e' })).toThrow();
  });

  it('token 估算随文本增长', () => {
    expect(estimateTokens('abcd')).toBe(2);
    expect(estimateTokens('a'.repeat(100))).toBeGreaterThan(estimateTokens('a'.repeat(10)));
  });
});
