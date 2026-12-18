import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { mkdir, mkdtemp, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fakeWorldContext } from 'cortico/extensions/dry-mount.ts';
import { PROJECT_HUB } from '../src/definition.ts';
import type { ProjectHubConfigSection } from '../src/config.ts';
import { ProjectHubService } from '../src/core/service.ts';
import type { Project } from '../src/core/model.ts';
import { PROJ_TOOL_DECLS } from '../src/tools/decls.ts';

let scratch: string;
let managed: string;
let managed2: string;
let ctx: ReturnType<typeof fakeWorldContext<ProjectHubConfigSection>>;
let svc: ProjectHubService;
let project: Project;

beforeEach(async () => {
  scratch = await mkdtemp(join(tmpdir(), 'hub-dirs-'));
  managed = join(scratch, 'managed');
  managed2 = join(scratch, 'managed2');
  await mkdir(managed, { recursive: true });
  await mkdir(managed2, { recursive: true });
  ctx = fakeWorldContext(PROJECT_HUB, { scratchDir: scratch });
  ctx.cfg.managedDirs = [managed];
  svc = new ProjectHubService(ctx);
  const root = join(managed, 'demo');
  await mkdir(root, { recursive: true });
  project = await svc.joinProject({ name: '演示', rootDir: root }, 'human');
});

afterEach(async () => {
  await rm(scratch, { recursive: true, force: true });
});

describe('项目多目录', () => {
  it('新建项目自带主目录', () => {
    expect(project.directories).toHaveLength(1);
    expect(project.directories[0]).toEqual({ id: 'main', path: project.rootDir });
  });

  it('AI 不能加或删目录', async () => {
    const extra = join(managed, 'extra');
    await mkdir(extra);
    await expect(svc.addProjectDirectory(project.id, extra, 'ai')).rejects.toThrow(/人类/);
    await expect(svc.removeProjectDirectory(project.id, 'main', 'ai')).rejects.toThrow(/人类/);
    expect((await svc.getProject(project.id)).directories).toHaveLength(1);
  });

  it('人类通过面板加/删目录', async () => {
    const extra = join(managed, 'extra');
    await mkdir(extra);
    const added = (await svc.panelInvoke('project', 'addDirectory', [project.id, extra, '资料'])) as Project;
    expect(added.directories).toHaveLength(2);
    expect(added.directories[0]!.path).toBe(project.rootDir);
    const dir = added.directories[1]!;
    expect(dir.id).toMatch(/^d_/);
    expect(dir.label).toBe('资料');

    const removed = (await svc.panelInvoke('project', 'removeDirectory', [project.id, dir.id])) as Project;
    expect(removed.directories.map((d) => d.id)).toEqual(['main']);
  });

  it('不能移除主目录', async () => {
    await expect(svc.removeProjectDirectory(project.id, project.directories[0]!.id, 'human')).rejects.toThrow(/主目录/);
    expect((await svc.getProject(project.id)).directories).toHaveLength(1);
  });

  it('重复路径拒绝', async () => {
    const extra = join(managed, 'extra');
    await mkdir(extra);
    await svc.addProjectDirectory(project.id, extra, 'human');
    await expect(svc.addProjectDirectory(project.id, extra, 'human')).rejects.toThrow(/已属于/);
  });

  it('目录必须存在且在纳管根内', async () => {
    const outside = join(scratch, 'outside');
    await mkdir(outside);
    await expect(svc.addProjectDirectory(project.id, outside, 'human')).rejects.toThrow(/不在任何纳管目录内/);
    await expect(svc.addProjectDirectory(project.id, join(managed, 'missing'), 'human')).rejects.toThrow(/不存在/);
  });

  it('文档按 <dirId>/ 寻址;移除纳管根后访问被拒', async () => {
    ctx.cfg.managedDirs = [managed, managed2];
    const extra = join(managed2, 'extra');
    await mkdir(extra);
    const added = await svc.addProjectDirectory(project.id, extra, 'human');
    const dirId = added.directories[1]!.id;

    await svc.writeDoc(project.id, `${dirId}/a.md`, 'hello', { mode: 'create' }, 'ai');
    expect(await readFile(join(extra, 'a.md'), 'utf8')).toBe('hello');
    expect((await svc.readDoc(project.id, `${dirId}/a.md`)).text).toBe('hello');

    const result = await svc.removeManagedDir(managed2, 'human');
    expect(result.affectedProjects.map((p) => p.id)).toContain(project.id);
    await expect(svc.readDoc(project.id, `${dirId}/a.md`)).rejects.toThrow(/不在任何纳管目录内/);
  });

  it('AI 工具面没有目录管理工具', () => {
    const names = PROJ_TOOL_DECLS.map((d) => d.name);
    expect(names.filter((n) => /director/i.test(n))).toEqual([]);
  });
});
