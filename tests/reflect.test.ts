import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { mkdir, mkdtemp, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fakeWorldContext } from 'cortico/extensions/dry-mount.ts';
import { PROJECT_HUB } from '../src/definition.ts';
import { ProjectHubService } from '../src/core/service.ts';
import { FakeHost } from './helpers/fake-host.ts';

let scratch: string;
let managed: string;

beforeEach(async () => {
  scratch = await mkdtemp(join(tmpdir(), 'hub-reflect-'));
  managed = join(scratch, 'managed');
  await mkdir(managed, { recursive: true });
});

afterEach(async () => {
  await rm(scratch, { recursive: true, force: true });
});

async function setup(withCognition = true) {
  const ctx = fakeWorldContext(PROJECT_HUB, { scratchDir: scratch });
  ctx.cfg.managedDirs = [managed];
  const svc = new ProjectHubService(ctx);
  const host = new FakeHost();
  const briefs: string[] = [];
  if (withCognition) {
    host.cognition = {
      request: async (req) => {
        briefs.push(req.brief);
        return { text: '我有点担心验收标准还不够清楚。' };
      },
    };
  }
  await svc.mount(host);
  const project = await svc.createProject({ name: '反思项目', parentDir: managed, folder: 'reflect' }, 'ai');
  return { ctx, svc, host, briefs, project };
}

const thinking = () => readFile(join(managed, 'reflect', 'THINKING.md'), 'utf8');

describe('按人设自动反思', () => {
  it('有 cognition 时写入人设反思,并给项目上下文', async () => {
    const { svc, briefs } = await setup();
    await svc.reflectOnTurn();
    const text = await thinking();
    expect(text).toContain('我有点担心验收标准还不够清楚。');
    expect(text).toContain('自动反思');
    expect(briefs[0]).toContain('第一人称');
    expect(briefs[0]).toContain('反思项目');
    await svc.unmount();
  });

  it('没有 cognition 通道时不写', async () => {
    const { svc } = await setup(false);
    await svc.reflectOnTurn();
    expect(await thinking()).not.toContain('自动反思');
    await svc.unmount();
  });

  it('间隔内不重复写', async () => {
    const { svc } = await setup();
    await svc.reflectOnTurn();
    await svc.reflectOnTurn();
    expect((await thinking()).split('自动反思').length - 1).toBe(1);
    await svc.unmount();
  });

  it('autoThink 关闭时不写', async () => {
    const { svc, ctx } = await setup();
    ctx.cfg.autoThink = false;
    await svc.reflectOnTurn();
    expect(await thinking()).not.toContain('自动反思');
    await svc.unmount();
  });
});
