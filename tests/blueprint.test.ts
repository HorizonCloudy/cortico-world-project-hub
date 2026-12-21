import { afterEach, beforeEach, expect, it } from 'vitest';
import { mkdir, mkdtemp, realpath, rm, writeFile } from 'node:fs/promises';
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
  dir = await realpath(await mkdtemp(join(tmpdir(), 'hub-blueprint-')));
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
  await expect.poll(() => invoke('status'), { timeout: 10000 }).toMatchObject({ status: 'succeeded', output: 'Hello\nWorld' });
  // 终态是先改内存、随后才落盘:新实例读的是磁盘,所以这里要再等一次。
  svc = reopen();
  await expect.poll(() => invoke('status'), { timeout: 10000 }).toMatchObject({ status: 'succeeded' });
});

it('画布运行不继承面板人类审批权限', async () => {
  const g = graph();
  g.nodes[1] = node('b', 'analysis', '检查');
  await invoke('save', g);
  await invoke('run', 1);
  await expect.poll(() => invoke('status'), { timeout: 10000 }).toMatchObject({ status: 'failed', error: expect.stringMatching(/提案/) });
  expect(svc.harnessStatus()).toEqual([]);
});

it('静音节点被跳过,旁路节点把输入直通下游', async () => {
  await writeFile(join(dir, 'demo', 'note.md'), 'World');
  const g = graph();
  g.nodes[1] = node('b', 'document', 'note.md');
  g.nodes.push(node('d', 'text', 'Hi'));
  g.edges = [{ from: 'a', to: 'b' }, { from: 'b', to: 'd' }, { from: 'd', to: 'c' }];
  Object.assign(g.nodes[3]!, { mode: 'bypass' });
  await invoke('save', g);
  await invoke('run', 1);
  // 旁路:文本节点不执行,文档输出直接到输出节点。
  await expect.poll(() => invoke('status'), { timeout: 10000 }).toMatchObject({ status: 'succeeded', output: 'World' });

  const saved = (await invoke('get')) as { revision: number; nodes: Record<string, unknown>[]; edges: unknown[] };
  saved.nodes[3]!.mode = 'muted';
  await invoke('save', { revision: saved.revision, nodes: saved.nodes, edges: saved.edges });
  await invoke('run', saved.revision + 1);
  await expect.poll(() => invoke('status'), { timeout: 10000 }).toMatchObject({ status: 'succeeded', output: '' });
  const run = (await invoke('status')) as { completed: string[] };
  expect(run.completed).not.toContain('d');
  expect(run.completed).toContain('c');
});

it('模块库:V1/V2 校验、技能节点取值、自构建模块展开', async () => {
  const g = graph();
  g.nodes.push(node('s', 'skill'), node('m', 'module'), node('p', 'assemble'));
  Object.assign(g.nodes[3]!, { category: '测试', picks: ['m1'] });
  Object.assign(g.nodes[4]!, { moduleId: 'm2' });
  g.edges.push({ from: 'a', to: 's' }, { from: 's', to: 'p' }, { from: 'a', to: 'm' }, { from: 'm', to: 'p' }, { from: 'p', to: 'c' });
  const modules = [
    { id: 'm1', name: '检查', version: 'v1', category: '测试', text: '先跑测试', params: [] },
    { id: 'm2', name: '内层', version: 'v1', category: '实现', text: '外层文本', params: [], builtFrom: { nodes: [node('i1', 'text', '内层'), node('i2', 'output')], edges: [{ from: 'i1', to: 'i2' }] } },
  ];
  await invoke('save', { ...g, modules });
  await invoke('run', 1);
  await expect.poll(() => invoke('status'), { timeout: 10000 }).toMatchObject({ status: 'succeeded' });
  const run = (await invoke('status')) as { output: string };
  expect(run.output).toContain('## 测试');
  expect(run.output).toContain('[检查] 先跑测试');
  expect(run.output).toContain('内层');

  // V2 必须声明参数,且正文要用到每个占位符。
  await expect(invoke('save', { ...g, revision: 1, modules: [{ id: 'bad', name: 'X', version: 'v2', category: 'c', text: '没有占位', params: ['阈值'] }] })).rejects.toThrow(/占位|参数/);
  // 技能节点引用了不存在的模块。
  await expect(invoke('save', { ...g, revision: 1, modules: [], nodes: g.nodes.map((n) => (n.id === 's' ? { ...n, picks: ['missing'] } : n)) })).rejects.toThrow(/模块不存在/);
  // 模块互相引用成环。
  const cyc = [
    { id: 'x', name: 'X', version: 'v1', category: 'c', text: 'x', params: [], builtFrom: { nodes: [{ ...node('n', 'module'), moduleId: 'y' }], edges: [] } },
    { id: 'y', name: 'Y', version: 'v1', category: 'c', text: 'y', params: [], builtFrom: { nodes: [{ ...node('n', 'module'), moduleId: 'x' }], edges: [] } },
  ];
  await expect(invoke('save', { ...g, revision: 1, modules: cyc })).rejects.toThrow(/成环/);
});

it('没有开始节点也能运行;环仍被拒', async () => {
  const g = graph();
  g.nodes = [node('a', 'text', 'Hello'), node('b', 'output')];
  g.edges = [{ from: 'a', to: 'b' }];
  await invoke('save', g);
  await invoke('run', 1);
  await expect.poll(() => invoke('status'), { timeout: 10000 }).toMatchObject({ status: 'succeeded', output: 'Hello' });

  const cyc = { revision: 1, nodes: [node('a', 'text', 'x'), node('b', 'text', 'y'), node('c', 'output')], edges: [{ from: 'a', to: 'b' }, { from: 'b', to: 'a' }, { from: 'b', to: 'c' }] };
  await expect(invoke('validate', cyc)).rejects.toThrow(/循环/);
});

it('审批节点暂停运行,批准后继续;等待中可取消', async () => {
  const g = graph();
  g.nodes = [node('a', 'start'), node('g', 'gate', '请批准'), node('c', 'output')];
  g.edges = [{ from: 'a', to: 'g' }, { from: 'g', to: 'c' }];
  await invoke('save', g);
  const run = (await invoke('run', 1)) as { id: string };
  await expect.poll(() => invoke('status'), { timeout: 10000 }).toMatchObject({ status: 'waiting', current: 'g' });
  await invoke('approve', run.id);
  await expect.poll(() => invoke('status'), { timeout: 10000 }).toMatchObject({ status: 'succeeded' });
  expect(((await invoke('status')) as { output: string }).output).toContain('已批准');

  const run2 = (await invoke('run', 1)) as { id: string };
  await expect.poll(() => invoke('status'), { timeout: 10000 }).toMatchObject({ status: 'waiting' });
  await invoke('cancel', run2.id);
  await expect.poll(() => invoke('status'), { timeout: 10000 }).toMatchObject({ status: 'cancelled' });
});

it('从执行路线生成蓝图预览,不保存不运行', async () => {
  await svc.addStep(id, { title: '第一步' }, 'human');
  await svc.addStep(id, { title: '第二步' }, 'human');
  const steps = (await svc.getProject(id)).steps;
  await svc.updateStep(id, steps[0]!.id, { status: 'done' }, 'human');
  const preview = (await invoke('fromRoute')) as { revision: number; nodes: Array<{ type: string; value: string }>; edges: unknown[] };
  expect(preview.revision).toBe(0);
  expect(preview.nodes.map((n) => n.type)).toEqual(['text', 'text', 'gate', 'output']);
  expect(preview.nodes[0]!.value).toContain('第一步');
  expect(preview.nodes[1]!.value).toContain('第二步');
  expect(preview.edges).toHaveLength(3);
  // 预览不落盘:已保存的蓝图仍是空图。
  expect(((await invoke('get')) as { revision: number; nodes: unknown[] }).revision).toBe(0);
  expect(((await invoke('get')) as { nodes: unknown[] }).nodes).toEqual([]);
});
