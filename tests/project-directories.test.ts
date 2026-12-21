import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { mkdir, mkdtemp, readdir, readFile, realpath, rm, stat, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fakeWorldContext } from 'cortico/extensions/dry-mount.ts';
import { PROJECT_HUB } from '../src/definition.ts';
import type { ProjectHubConfigSection } from '../src/core/config.ts';
import { ProjectHubService } from '../src/core/service.ts';
import { classifyError } from '../src/core/errors.ts';
import type { Project } from '../src/core/model.ts';
import { LIMITS } from '../src/core/model.ts';
import { ProjectStore } from '../src/core/store.ts';
import { PROJ_TOOL_DECLS } from '../src/tools/decls.ts';

let scratch: string;
let managed: string;
let managed2: string;
let ctx: ReturnType<typeof fakeWorldContext<ProjectHubConfigSection>>;
let svc: ProjectHubService;
let project: Project;

beforeEach(async () => {
  scratch = await realpath(await mkdtemp(join(tmpdir(), 'hub-dirs-')));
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

  it('文档按 @<dirId>/ 寻址;移除纳管根后访问被拒', async () => {
    ctx.cfg.managedDirs = [managed, managed2];
    const extra = join(managed2, 'extra');
    await mkdir(extra);
    const added = await svc.addProjectDirectory(project.id, extra, 'human');
    const dirId = added.directories[1]!.id;

    await svc.writeDoc(project.id, `@${dirId}/a.md`, 'hello', { mode: 'create' }, 'ai');
    expect(await readFile(join(extra, 'a.md'), 'utf8')).toBe('hello');
    expect((await svc.readDoc(project.id, `@${dirId}/a.md`)).text).toBe('hello');
    // 登记的就是带前缀的写法,监控按同一套语法寻址。
    expect((await svc.getProject(project.id)).docs.map((d) => d.path)).toEqual([`@${dirId}/a.md`]);

    const result = await svc.removeManagedDir(managed2, 'human');
    expect(result.affectedProjects.map((p) => p.id)).toContain(project.id);
    await expect(svc.readDoc(project.id, `@${dirId}/a.md`)).rejects.toThrow(/不在任何纳管目录内/);
  });

  it('移除目录后:@<id>/ 路径被拒,文档登记一并清掉,主目录不出现孤儿目录', async () => {
    const extra = join(managed, 'extra');
    await mkdir(extra);
    const added = await svc.addProjectDirectory(project.id, extra, 'human');
    const dirId = added.directories[1]!.id;
    await svc.writeDoc(project.id, `@${dirId}/notes/a.md`, 'in extra', { mode: 'create' }, 'ai');
    await svc.writeDoc(project.id, 'docs/keep.md', 'in main', { mode: 'create' }, 'ai');
    expect((await svc.getProject(project.id)).docs.map((d) => d.path).sort()).toEqual([`@${dirId}/notes/a.md`, 'docs/keep.md']);

    const removed = await svc.removeProjectDirectory(project.id, dirId, 'human');
    expect(removed.directories.map((d) => d.id)).toEqual(['main']);
    // 以 `@<id>/` 登记的文档属于被移除的目录,路径再也无法寻址,不能留成悬空登记。
    expect(removed.docs.map((d) => d.path)).toEqual(['docs/keep.md']);

    const before = (await readdir(project.rootDir)).sort();
    await expect(svc.readDoc(project.id, `@${dirId}/notes/a.md`)).rejects.toThrow(/目录不存在或已移除/);
    await expect(svc.writeDoc(project.id, `@${dirId}/notes/b.md`, 'x', { mode: 'create' }, 'ai')).rejects.toThrow(/目录不存在或已移除/);
    expect((await readdir(project.rootDir)).sort()).toEqual(before);
    // 移除目录只是不再纳管,不删数据。
    expect(await readFile(join(extra, 'notes', 'a.md'), 'utf8')).toBe('in extra');

    const events = (await svc.activity(project.id, 20)) as Array<{ action?: string; detail?: string }>;
    const audit = events.find((e) => e.action === 'project.directory.remove');
    expect(audit?.detail ?? '').toMatch(/docs=1/);
  });

  it('AI 工具面没有目录管理工具', () => {
    const names = PROJ_TOOL_DECLS.map((d) => d.name);
    expect(names.filter((n) => /director/i.test(n))).toEqual([]);
  });
});

describe('文档搜索', () => {
  it('覆盖附加目录并带 @<id>/ 前缀;pathPrefix 可以限定到某个目录', async () => {
    ctx.cfg.managedDirs = [managed, managed2];
    const extra = join(managed2, 'extra');
    await mkdir(join(extra, 'notes'), { recursive: true });
    const dirId = (await svc.addProjectDirectory(project.id, extra, 'human')).directories[1]!.id;
    await writeFile(join(project.rootDir, 'a.md'), 'HUBNEEDLE main\n');
    await writeFile(join(extra, 'b.md'), 'HUBNEEDLE extra\n');
    await writeFile(join(extra, 'notes', 'c.md'), 'HUBNEEDLE nested\n');

    const found = await svc.searchDocs(project.id, 'HUBNEEDLE');
    expect(found.matches.map((m) => m.path).sort()).toEqual([`@${dirId}/b.md`, `@${dirId}/notes/c.md`, 'a.md']);
    expect(Object.keys(found).sort()).toEqual(['matches', 'scanned', 'truncated']);
    const only = await svc.searchDocs(project.id, 'HUBNEEDLE', { pathPrefix: `@${dirId}/notes` });
    expect(only.matches.map((m) => m.path)).toEqual([`@${dirId}/notes/c.md`]);
  });

  it('放在项目根之内的中枢数据目录搜不到', async () => {
    // 项目名会落到中枢自己的项目文件与审计里:这是能被外部文本左右的内部内容。
    const markerDir = join(managed, 'marker');
    await mkdir(markerDir);
    const marker = await svc.joinProject({ name: 'INTERNALNEEDLE-7f3a', rootDir: markerDir }, 'human');
    ctx.cfg.managedDirs = [scratch];
    const wide = await svc.joinProject({ name: '整个部署目录', rootDir: scratch }, 'human');
    await writeFile(join(scratch, 'public.md'), 'INTERNALNEEDLE-7f3a public\n');

    const found = await svc.searchDocs(wide.id, 'INTERNALNEEDLE-7f3a');
    // 中枢的项目文件 / 审计 / 备份 / 回收站都不出现在结果里;根下普通文件照常搜得到。
    expect(found.matches.map((m) => m.path)).toEqual(['public.md']);
    expect(found.matches.some((m) => m.path.includes(marker.id))).toBe(false);
    // 单个读写的内部路径保护不受影响。
    await expect(svc.readDoc(wide.id, `deployment/data/project-hub/projects/${marker.id}.json`)).rejects.toThrow(/自身的数据/);
  });
});

describe('项目目录唯一性与人类专属守卫', () => {
  it('新建/加入项目只能由人类:以 ai 或 harness 调用被拒,且不产生项目、不建目录', async () => {
    const denied = async (run: () => Promise<unknown>): Promise<unknown> => run().then(() => undefined, (error: unknown) => error);

    const createError = await denied(() => svc.createProject({ name: 'AI 建的', parentDir: managed, folder: 'ai-proj' }, 'ai'));
    expect(createError).toBeInstanceOf(Error);
    expect((createError as Error).message).toMatch(/只能由人类/);
    expect(classifyError(createError).code).toBe('PROJECT_HUMAN_ONLY');
    await expect(svc.joinProject({ name: 'AI 加的', rootDir: join(managed, 'fresh') }, 'ai')).rejects.toThrow(/只能由人类/);
    await expect(svc.createProject({ name: 'Harness 建的', parentDir: managed, folder: 'h-proj' }, 'harness')).rejects.toThrow(/只能由人类/);

    expect((await svc.listProjects()).map((p) => p.id)).toEqual([project.id]);
    await expect(stat(join(managed, 'ai-proj'))).rejects.toMatchObject({ code: 'ENOENT' });
    await expect(stat(join(managed, 'h-proj'))).rejects.toMatchObject({ code: 'ENOENT' });
    // 人类照常可以新建。
    const created = await svc.createProject({ name: '人类建的', parentDir: managed, folder: 'human-proj' }, 'human');
    expect(created.rootDir).toBe(join(managed, 'human-proj'));
  });

  it('一个目录只能属于一个项目:项目 A 的目录不能挂到项目 B,也不能再登记成新项目', async () => {
    const extra = join(managed, 'extra');
    await mkdir(extra);
    await svc.addProjectDirectory(project.id, extra, 'human');
    const otherRoot = join(managed, 'other');
    await mkdir(otherRoot);
    const other = await svc.joinProject({ name: '另一个项目', rootDir: otherRoot }, 'human');

    await expect(svc.addProjectDirectory(other.id, extra, 'human')).rejects.toThrow(/已登记/);
    // 主目录同理:项目 A 的主目录不能当成项目 B 的附加目录。
    await expect(svc.addProjectDirectory(other.id, project.rootDir, 'human')).rejects.toThrow(/已登记/);
    await expect(svc.joinProject({ name: '重复登记', rootDir: extra }, 'human')).rejects.toThrow(/已登记/);
    await expect(svc.createProject({ name: '撞目录', parentDir: managed, folder: 'extra' }, 'human')).rejects.toThrow(/已登记/);
    expect((await svc.getProject(other.id)).directories).toHaveLength(1);
    expect((await svc.listProjects()).map((p) => p.id).sort()).toEqual([other.id, project.id].sort());
    // 本项目自己再加同一个目录,提示的仍是「已属于本项目」。
    await expect(svc.addProjectDirectory(project.id, extra, 'human')).rejects.toThrow(/已属于本项目/);
    // 自己的目录在例外之内,不影响给同一个项目继续加别的目录。
    const third = join(managed, 'third');
    await mkdir(third);
    expect((await svc.addProjectDirectory(project.id, third, 'human')).directories).toHaveLength(3);
  });

  it.skipIf(process.platform !== 'win32')('大小写不同的同一路径也算已登记', async () => {
    const extra = join(managed, 'extra');
    await mkdir(extra);
    // 存量数据里的写法可能与磁盘上的大小写不同(手改过的项目文件、从别的系统迁来)。
    const store = new ProjectStore({ dataDir: ctx.dataDir });
    await store.update(
      project.id,
      undefined,
      (p) => {
        p.directories.push({ id: 'd_upper', path: extra.toUpperCase() });
      },
      { actor: 'human', action: 'test.seed' },
    );
    const otherRoot = join(managed, 'other');
    await mkdir(otherRoot);
    const other = await svc.joinProject({ name: '另一个项目', rootDir: otherRoot }, 'human');

    await expect(svc.addProjectDirectory(other.id, extra, 'human')).rejects.toThrow(/已登记/);
    await expect(svc.joinProject({ name: '重复登记', rootDir: extra }, 'human')).rejects.toThrow(/已登记/);
    expect((await svc.getProject(other.id)).directories).toHaveLength(1);
  });

  it('目录数达到上限后拒绝新增', async () => {
    // 主目录算第一个。
    for (let i = 1; i < LIMITS.directories; i += 1) {
      const dir = join(managed, `extra-${i}`);
      await mkdir(dir);
      await svc.addProjectDirectory(project.id, dir, 'human');
    }
    expect((await svc.getProject(project.id)).directories).toHaveLength(LIMITS.directories);
    const over = join(managed, 'extra-over');
    await mkdir(over);
    await expect(svc.addProjectDirectory(project.id, over, 'human')).rejects.toThrow(/最多/);
  });
});
