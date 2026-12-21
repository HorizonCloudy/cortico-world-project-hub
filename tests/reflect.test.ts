/**
 * 自动反思的新语义:反思属于 Agent 自己,有想写的才写。
 *
 * - 不再按活动挑选项目,也不动任何项目的 THINKING.md;
 * - 有内容时只追加到部署级 `<dataDir>/project-hub/THINKING.md`;
 * - 回复 SKIP(去空白、大小写不敏感)不写任何文件;
 * - autoThink 开关与最小间隔仍然生效(防刷屏)。
 */
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { mkdir, mkdtemp, readFile, realpath, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fakeWorldContext } from 'cortico/extensions/dry-mount.ts';
import { PROJECT_HUB } from '../src/definition.ts';
import { ProjectHubService } from '../src/core/service.ts';
import { FakeHost } from './helpers/fake-host.ts';

let scratch: string;
let managed: string;

beforeEach(async () => {
  scratch = await realpath(await mkdtemp(join(tmpdir(), 'hub-reflect-')));
  managed = join(scratch, 'managed');
  await mkdir(managed, { recursive: true });
});

afterEach(async () => {
  await rm(scratch, { recursive: true, force: true });
});

async function setup(opts: { cognition?: boolean; reply?: string } = {}) {
  const ctx = fakeWorldContext(PROJECT_HUB, { scratchDir: scratch });
  ctx.cfg.managedDirs = [managed];
  const svc = new ProjectHubService(ctx);
  const host = new FakeHost();
  const briefs: string[] = [];
  if (opts.cognition !== false) {
    host.cognition = {
      request: async (req) => {
        briefs.push(req.brief);
        return { text: opts.reply ?? '我有点担心验收标准还不够清楚。' };
      },
    };
  }
  await svc.mount(host);
  // 新建项目是人类专属动作(面板);这里只是搭夹具,所以以 human 调用。
  const project = await svc.createProject({ name: '反思项目', parentDir: managed, folder: 'reflect' }, 'human');
  return { ctx, svc, host, briefs, project };
}

const projectThinking = () => readFile(join(managed, 'reflect', 'THINKING.md'), 'utf8');
const globalThinking = (dataDir: string) => readFile(join(dataDir, 'project-hub', 'THINKING.md'), 'utf8');
const globalThinkingMissing = async (dataDir: string) => {
  await expect(readFile(join(dataDir, 'project-hub', 'THINKING.md'), 'utf8')).rejects.toMatchObject({ code: 'ENOENT' });
};

describe('按人设自动反思', () => {
  it('有想法时写进部署级 THINKING.md,项目 THINKING.md 不再变化', async () => {
    const { svc, ctx, briefs } = await setup();
    const before = await projectThinking();
    await svc.reflectOnTurn();
    // 项目文档不再被反思触碰。
    expect(await projectThinking()).toBe(before);
    const text = await globalThinking(ctx.dataDir);
    expect(text).toContain('我有点担心验收标准还不够清楚。');
    expect(text).toMatch(/## .+ · 反思\n\n我有点担心验收标准还不够清楚。\n\n/);
    // brief 是「以人格回看」,不再带项目上下文。
    expect(briefs[0]).toContain('刚结束一轮对话');
    expect(briefs[0]).toContain('SKIP');
    expect(briefs[0]).toContain('不要写项目状态盘点或定期感想');
    expect(briefs[0]).not.toContain('反思项目');
    await svc.unmount();
  });

  it('SKIP(去空白、大小写不敏感)不写任何文件', async () => {
    const { svc, ctx, briefs } = await setup({ reply: '  SkIp \n' });
    await svc.reflectOnTurn();
    expect(briefs).toHaveLength(1);
    await globalThinkingMissing(ctx.dataDir);
    await svc.unmount();
  });

  it('没有 cognition 通道时不写', async () => {
    const { svc, ctx } = await setup({ cognition: false });
    await svc.reflectOnTurn();
    await globalThinkingMissing(ctx.dataDir);
    await svc.unmount();
  });

  it('间隔内不重复写', async () => {
    const { svc, ctx } = await setup();
    await svc.reflectOnTurn();
    await svc.reflectOnTurn();
    const text = await globalThinking(ctx.dataDir);
    expect(text.split(' · 反思').length - 1).toBe(1);
    await svc.unmount();
  });

  it('autoThink 关闭时不写', async () => {
    const { svc, ctx } = await setup();
    ctx.cfg.autoThink = false;
    await svc.reflectOnTurn();
    await globalThinkingMissing(ctx.dataDir);
    await svc.unmount();
  });
});
