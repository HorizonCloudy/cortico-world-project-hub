import { afterEach, beforeEach, expect, it } from 'vitest';
import { mkdtemp, mkdir, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fakeWorldContext } from 'cortico/extensions/dry-mount.ts';
import { PROJECT_HUB } from '../src/definition.ts';
import { ProjectHubService } from '../src/core/service.ts';

let dir: string, id: string, svc: ProjectHubService;
let reopen: () => ProjectHubService;
const invoke = (method: string, ...args: unknown[]) => svc.panelInvoke('blueprint', method, [id, ...args]);
const node = (id: string, type: string, value = '') => ({ id, type, value, x: 10, y: 20 });
const graph = () => ({ revision: 0, nodes: [node('a', 'start'), node('b', 'text', 'Hello'), node('c', 'output')], edges: [{ from: 'a', to: 'b' }, { from: 'b', to: 'c' }] });

beforeEach(async () => {
  dir = await mkdtemp(join(tmpdir(), 'hub-blueprint-'));
  const ctx = fakeWorldContext(PROJECT_HUB, { scratchDir: dir });
  ctx.cfg.managedDirs = [dir];
  reopen = () => new ProjectHubService(ctx);
  svc = reopen();
  await mkdir(join(dir, 'demo'));
  id = (await svc.joinProject({ name: 'demo', rootDir: join(dir, 'demo') }, 'human')).id;
});
afterEach(async () => {
  await svc.unmount();
  await rm(dir, { recursive: true, force: true, maxRetries: 5 });
});

it('蓝图重开保留布局,并发保存只有一个成功', async () => {
  const saves = await Promise.allSettled([invoke('save', graph()), invoke('save', graph())]);
  expect(saves.filter((r) => r.status === 'fulfilled')).toHaveLength(1);
  svc = reopen();
  expect(await invoke('get')).toMatchObject({ ...graph(), revision: 1 });
  await expect(invoke('run', 0)).rejects.toThrow(/版本/);
});

it('拒绝环、悬空边和未授权节点', async () => {
  for (const to of ['b', 'missing']) {
    const g = graph();
    g.edges.push({ from: 'b', to });
    await expect(invoke('validate', g)).rejects.toThrow();
  }
  const g = graph();
  g.nodes[1]!.type = 'approve';
  await expect(invoke('save', g)).rejects.toThrow();
});

it('汇合节点等两个输入到达,输出可回看', async () => {
  await writeFile(join(dir, 'demo', 'note.md'), 'World');
  const g = graph();
  g.nodes.push(node('d', 'document', 'note.md'));
  g.edges.push({ from: 'a', to: 'd' }, { from: 'd', to: 'c' });
  await invoke('save', g);
  await invoke('run', 1);
  await expect.poll(() => invoke('status')).toMatchObject({ status: 'succeeded', output: 'Hello\nWorld' });
  svc = reopen();
  expect(await invoke('status')).toMatchObject({ status: 'succeeded' });
});

it('画布运行不继承面板人类审批权限', async () => {
  const g = graph();
  g.nodes[1] = node('b', 'analysis', '检查');
  await invoke('save', g);
  await invoke('run', 1);
  await expect.poll(() => invoke('status')).toMatchObject({ status: 'failed', error: expect.stringMatching(/提案/) });
  expect(svc.harnessStatus()).toEqual([]);
});
