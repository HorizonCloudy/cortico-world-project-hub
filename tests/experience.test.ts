import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { mkdtemp, realpath, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fakeWorldContext } from 'cortico/extensions/dry-mount.ts';
import { PROJECT_HUB } from '../src/definition.ts';
import { ProjectHubService } from '../src/core/service.ts';
import { EvalStore, type EvalReport } from '../src/core/evaluator.ts';
import {
  EXPERIENCE_LIMITS,
  ExperienceError,
  ExperienceStore,
  estimateTokens,
  parseCard,
  selectCards,
  suggestRetire,
} from '../src/core/experience.ts';

let dataDir: string;
let store: ExperienceStore;

beforeEach(async () => {
  dataDir = await realpath(await mkdtemp(join(tmpdir(), 'hub-exp-')));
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

  it('有向量时按余弦相似度排序', async () => {
    await store.propose({ title: '卡 A', whenToUse: '甲场景', exitRule: '甲' }, 'ai');
    await store.propose({ title: '卡 B', whenToUse: '乙场景', exitRule: '乙' }, 'ai');
    const cards = await store.list();
    for (const card of cards) await store.setEnabled(card.id, true);
    const a = cards.find((card) => card.title === '卡 A')!;
    const b = cards.find((card) => card.title === '卡 B')!;
    const vectors = { query: [1, 0], cards: new Map([[a.id, [0, 1]], [b.id, [1, 0]]]) };
    expect(selectCards(await store.list(), { vectors }).ids[0]).toBe(b.id);
  });

  it('长句只碰到适用条件里的孤立双字片段不足以选卡，完整短词与多处命中仍有效', async () => {
    await store.propose({ title: '校准传感器', whenToUse: '仓库温度异常时', exitRule: '读数稳定' }, 'ai');
    const cards = (await store.list()).map((c) => ({ ...c, enabled: true }));
    expect(selectCards(cards, { text: '如何为仓库设计新标志' }).ids).toEqual([]);
    expect(selectCards(cards, { text: '温度' }).ids).toHaveLength(1);
    expect(selectCards(cards, { text: '发现温度异常怎么办' }).ids).toHaveLength(1);
  });

  it('有查询文本时，不相关的卡一张都不注入', async () => {
    await store.propose({ title: '先备份再覆盖', whenToUse: '覆盖文档前', exitRule: '回执含 backupId' }, 'ai');
    await store.propose({ title: '小步提交', whenToUse: '改代码时', exitRule: '测试通过' }, 'ai');
    for (const card of await store.list()) await store.setEnabled(card.id, true);
    expect(selectCards(await store.list(), { text: '要覆盖文档了' }).ids).toHaveLength(1);
    expect(selectCards(await store.list(), { text: '今天天气不错' }).ids).toEqual([]);
  });

  it('有查询文本时,词面相关的卡排前面', async () => {
    await store.propose({ title: '先备份再覆盖', whenToUse: '覆盖文档前', exitRule: '回执含 backupId' }, 'ai');
    await store.propose({ title: '小步提交', whenToUse: '改代码时', exitRule: '测试通过' }, 'ai');
    const cards = await store.list();
    for (const card of cards) await store.setEnabled(card.id, true);
    const backup = cards.find((card) => card.title === '先备份再覆盖')!;
    const commit = cards.find((card) => card.title === '小步提交')!;
    expect(selectCards(await store.list(), { text: '要覆盖文档了' }).ids[0]).toBe(backup.id);
    expect(selectCards(await store.list(), { text: '提交代码' }).ids[0]).toBe(commit.id);
  });

  it('项目专属卡替代通用卡只影响该项目', async () => {
    const generic = await store.propose({ ...base(1), title: '通用经验', whenToUse: '任何场景', exitRule: '看结果', scope: 'global' }, 'ai');
    const local = await store.propose({ ...base(2), title: '项目 A 的经验', whenToUse: 'A 的场景', exitRule: '看结果', scope: 'pa', supersedes: generic.id }, 'ai');
    await store.setEnabled(generic.id, true);
    await store.setEnabled(local.id, true);
    const all = await store.list();
    expect(selectCards(all, { projectId: 'pa' }).ids).toContain(local.id);
    expect(selectCards(all, { projectId: 'pa' }).ids).not.toContain(generic.id);
    expect(selectCards(all, { projectId: 'pb' }).ids).toContain(generic.id);
    expect(selectCards(all, { projectId: 'pb' }).ids).not.toContain(local.id);
    await store.setEnabled(local.id, false);
    expect(selectCards(await store.list(), { projectId: 'pa' }).ids).toContain(generic.id);
  });

  it('被可用新卡替代的旧卡不再注入,历史仍保留', async () => {
    const old = await store.propose(base(1), 'ai');
    await store.setEnabled(old.id, true);
    const next = await store.propose({ ...base(2), supersedes: old.id }, 'ai');
    await store.setEnabled(next.id, true);
    const ids = selectCards(await store.list()).ids;
    expect(ids).toContain(next.id);
    expect(ids).not.toContain(old.id);
    expect((await store.list()).some((card) => card.id === old.id)).toBe(true);
    // 后继卡停用后，旧卡恢复可用。
    await store.setEnabled(next.id, false);
    expect(selectCards(await store.list()).ids).toContain(old.id);
  });

  it('内容相同的卡换个标题也不重复收', async () => {
    await store.propose(base(1), 'ai');
    await expect(store.propose({ ...base(1), title: '换个标题' }, 'ai')).rejects.toThrow(/内容相同/);
    await expect(store.propose({ ...base(1), title: '另一条经验', whenToUse: '另一个场景' }, 'ai')).resolves.toBeTruthy();
  });

  it('反馈明确有害的卡不再注入,并建议退役', async () => {
    const card = await store.propose(base(1), 'ai');
    await store.setEnabled(card.id, true);
    expect(selectCards(await store.list()).ids).toContain(card.id);
    for (let i = 0; i < 3; i += 1) await store.recordFeedback(card.id, false);
    const harmful = (await store.list())[0]!;
    expect(suggestRetire(harmful)).toBe(true);
    expect(selectCards(await store.list()).ids).not.toContain(card.id);
  });

  it('token 估算随文本增长', () => {
    expect(estimateTokens('abcd')).toBe(2);
    expect(estimateTokens('a'.repeat(100))).toBeGreaterThan(estimateTokens('a'.repeat(10)));
  });
});

describe('经验提示的证据闸', () => {
  it('已启用但没有通过评估报告的卡不注入;有通过报告才注入', async () => {
    const scratch = await realpath(await mkdtemp(join(tmpdir(), 'hub-exp-hint-')));
    try {
      const ctx = fakeWorldContext(PROJECT_HUB, { scratchDir: scratch });
      const svc = new ProjectHubService(ctx);
      const card = await svc.proposeExperience({ title: '提示闸卡', whenToUse: '任何场景', exitRule: '回执里能看到结果' }, 'ai');
      // 模拟不受信任的写入方:直接改卡片文件把 enabled 置真(服务层的强制启用也不允许「没有报告」)。
      await new ExperienceStore({ dataDir: ctx.dataDir }).setEnabled(card.id, true);
      expect(await svc.experienceHint()).toBeUndefined();

      const report: EvalReport = {
        cardId: card.id,
        at: new Date().toISOString(),
        cases: 2,
        hits: 2,
        misses: 0,
        falsePositives: 0,
        baselineHits: 0,
        improvement: 2,
        canary: 'pass',
        composition: { falsePositives: 0, passed: true },
        passed: true,
        reason: 'ok',
        details: [],
      };
      await new EvalStore({ dataDir: ctx.dataDir }).saveReport(report);
      expect(await svc.experienceHint()).toContain('提示闸卡');
    } finally {
      await rm(scratch, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 });
    }
  });
});
