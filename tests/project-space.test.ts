import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { mkdir, mkdtemp, readdir, readFile, realpath, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { ProjectSpace } from '../src/core/project-space.ts';
import { PreimageLog } from '../src/core/preimage.ts';
import { Sandbox } from '../src/core/sandbox.ts';
import { ProjectStore } from '../src/core/store.ts';

let base: string;
let root: string;
let store: ProjectStore;
let space: ProjectSpace;
let writes: number;

beforeEach(async () => {
  base = await realpath(await mkdtemp(join(tmpdir(), 'hub-space-')));
  root = join(base, 'managed', 'proj');
  await mkdir(root, { recursive: true });
  store = new ProjectStore({ dataDir: join(base, 'data') });
  await store.ensure();
  writes = 0;
  space = new ProjectSpace({
    sandbox: () => new Sandbox({ roots: [join(base, 'managed')] }),
    store,
    preimages: new PreimageLog({ dataDir: join(base, 'data') }),
    configFile: () => join(base, 'deployment', 'config.json'),
    rateLimit: () => {
      writes += 1;
    },
  });
});

afterEach(async () => {
  await rm(base, { recursive: true, force: true });
});

const project = () => ({ id: 'p_1234abcd', rootDir: root });

describe('ProjectSpace', () => {
  it('备份失败后再手动编辑，重启对账不能把失败的操作算成已提交', async () => {
    const file = join(root, 'notes.md');
    await writeFile(file, 'old');
    const failure = Object.assign(new Error('backup failed'), { code: 'ENOSPC' });
    vi.spyOn(store, 'backup').mockRejectedValueOnce(failure);
    await expect(space.write(project(), 'notes.md', 'unwritten', { mode: 'replace', overwriteOk: true })).rejects.toBe(failure);
    expect(await readFile(file, 'utf8')).toBe('old');
    await writeFile(file, 'external edit');
    const log = new PreimageLog({ dataDir: join(base, 'data') });
    expect((await log.reconcile()).committed).toBe(0);
    expect((await log.list()).some((r) => r.status === 'pending' || r.status === 'committed')).toBe(false);
    expect(await readFile(file, 'utf8')).toBe('external edit');
  });

  it('备份快照无法读取时停止覆盖，不创建撤销记录', async () => {
    const file = join(root, 'notes.md');
    await writeFile(file, 'original');
    const backup = store.backup.bind(store);
    vi.spyOn(store, 'backup').mockImplementationOnce(async (...args) => {
      const entry = await backup(...args);
      await rm(entry.backupPath);
      return entry;
    });
    await expect(space.write(project(), 'notes.md', 'next', { mode: 'replace', overwriteOk: true })).rejects.toMatchObject({ code: 'ENOENT' });
    expect(await readFile(file, 'utf8')).toBe('original');
    expect(await new PreimageLog({ dataDir: join(base, 'data') }).list()).toEqual([]);
  });

  it('写读往返;覆盖时有前像与备份,并且限速只在这里发生', async () => {
    await space.write(project(), 'a.md', 'v1', { mode: 'create', overwriteOk: true });
    const second = await space.write(project(), 'a.md', 'v2', { mode: 'replace', overwriteOk: true });
    expect(second.undoId).toBeTruthy();
    expect(second.backupId).toBeTruthy();
    expect((await space.read(project(), 'a.md')).text).toBe('v2');
    expect(writes).toBe(2);
  });

  it('拒绝越界路径', async () => {
    await expect(space.write(project(), '../x.md', 'x', { mode: 'create', overwriteOk: true })).rejects.toThrow(/\.\./);
    await expect(space.read(project(), '../x.md')).rejects.toThrow();
  });

  it('中枢自身的数据与部署配置受保护', async () => {
    const wide = new ProjectSpace({
      sandbox: () => new Sandbox({ roots: [base] }),
      store,
      preimages: new PreimageLog({ dataDir: join(base, 'data') }),
      configFile: () => join(base, 'deployment', 'config.json'),
      rateLimit: () => {},
    });
    const wideProject = { id: 'p_1234abcd', rootDir: base };
    const internal = join(base, 'data', 'project-hub', 'audit.jsonl');
    await mkdir(join(base, 'data', 'project-hub'), { recursive: true });
    await writeFile(internal, 'x');
    await expect(wide.read(wideProject, 'data/project-hub/audit.jsonl')).rejects.toThrow(/自身的数据/);
    await expect(wide.write(wideProject, 'data/project-hub/audit.jsonl', 'y', { mode: 'replace', overwriteOk: true })).rejects.toThrow(/自身的数据/);
    await mkdir(join(base, 'deployment'), { recursive: true });
    await writeFile(join(base, 'deployment', 'config.json'), '{}');
    await expect(wide.write(wideProject, 'deployment/config.json', '{}', { mode: 'replace', overwriteOk: true })).rejects.toThrow(/config\.json/);
  });

  it('软删进回收站,可恢复', async () => {
    await space.write(project(), 'b.md', 'x', { mode: 'create', overwriteOk: true });
    const deleted = await space.delete(project(), 'b.md', undefined, { softDeleteOk: true });
    expect(deleted.trashId).toBeTruthy();
    await store.restoreTrash(deleted.trashId);
    expect(await readFile(join(root, 'b.md'), 'utf8')).toBe('x');
  });

  it.each([false, true])('追加过程中不覆盖外部保存（已有文档 %s）', async (existing) => {
    const target = join(root, 'notes.md');
    if (existing) await writeFile(target, 'old');
    // 读完到写回之间有其他程序保存，首次追加和后续追加都要保留该版本。
    const sandbox = new Sandbox({ roots: [root] });
    const instance = new ProjectSpace({
      sandbox: () => sandbox,
      store,
      preimages: new PreimageLog({ dataDir: join(base, 'data') }),
      configFile: () => join(base, 'config.json'),
      rateLimit: () => {},
    });
    const write = sandbox.writeText.bind(sandbox);
    vi.spyOn(sandbox, 'writeText').mockImplementationOnce(async (...args) => {
      await writeFile(target, 'editor');
      return write(...args);
    });
    await expect(instance.append(project(), 'notes.md', '', (s) => s + 'A')).rejects.toThrow(/已存在|外部修改/);
    expect(await readFile(target, 'utf8')).toBe('editor');
    await instance.append(project(), 'notes.md', '', (s) => s + 'B');
    expect(await readFile(target, 'utf8')).toBe('editorB');
  });

  it('append 在初始文本上追加', async () => {
    await space.append(project(), 'THINKING.md', '# T\n', (current) => `${current}entry\n`);
    expect(await readFile(join(root, 'THINKING.md'), 'utf8')).toBe('# T\nentry\n');
  });

  it('多目录:@<dirId>/rel 寻址到对应目录,裸 rel 仍相对主目录', async () => {
    const other = join(base, 'managed', 'other');
    await mkdir(other, { recursive: true });
    await writeFile(join(root, 'note.md'), 'main');
    await writeFile(join(other, 'note.md'), 'other');
    const multi = {
      id: 'p_1234abcd',
      rootDir: root,
      directories: [
        { id: 'main', path: root },
        { id: 'd_other', path: other },
      ],
    };

    expect((await space.read(multi, 'note.md')).text).toBe('main');
    expect((await space.read(multi, '@d_other/note.md')).text).toBe('other');
    const resolved = await space.resolveRead(multi, '@d_other/note.md');
    expect(resolved.root).toBe(await realpath(other));
    expect(resolved.relative).toBe('note.md');

    const written = await space.write(multi, '@d_other/sub/new.md', 'x', { mode: 'create', overwriteOk: true });
    expect(written.path).toBe('@d_other/sub/new.md');
    expect(await readFile(join(other, 'sub', 'new.md'), 'utf8')).toBe('x');
    const appended = await space.append(multi, '@d_other/log.md', '# L\n', (current) => `${current}e\n`);
    expect(appended.path).toBe('@d_other/log.md');
    expect(await readFile(join(other, 'log.md'), 'utf8')).toBe('# L\ne\n');

    const deleted = await space.delete(multi, '@d_other/note.md', undefined, { softDeleteOk: true });
    expect(deleted.trashId).toBeTruthy();
    await expect(space.read(multi, '@d_other/note.md')).rejects.toThrow(/不存在/);
    // 附加目录里的写入没有落到主目录。
    expect((await readdir(root)).sort()).toEqual(['note.md']);
  });

  it('main/x.md 永远指主目录下真实的 main/ 子目录,不再被当作目录前缀', async () => {
    await mkdir(join(root, 'main'), { recursive: true });
    await writeFile(join(root, 'x.md'), 'root file');
    await writeFile(join(root, 'main', 'x.md'), 'real main subdir');
    await writeFile(join(root, '@literal.md'), 'at file');
    const single = { id: 'p_1234abcd', rootDir: root, directories: [{ id: 'main', path: root }] };

    expect((await space.read(single, 'main/x.md')).text).toBe('real main subdir');
    expect((await space.read(single, 'x.md')).text).toBe('root file');
    // `@main/…` 是显式寻址主目录的写法;只有 `@` 开头却没有分隔符的仍是普通文件名。
    expect((await space.read(single, '@main/x.md')).text).toBe('root file');
    expect((await space.read(single, '@literal.md')).text).toBe('at file');

    await space.write(single, 'main/y.md', 'here', { mode: 'create', overwriteOk: true });
    expect(await readFile(join(root, 'main', 'y.md'), 'utf8')).toBe('here');
    await expect(readFile(join(root, 'y.md'), 'utf8')).rejects.toMatchObject({ code: 'ENOENT' });
  });

  it('@未知id/x.md 直接拒绝,绝不回落到主目录', async () => {
    await writeFile(join(root, 'x.md'), 'root file');
    await writeFile(join(root, 'y.md'), 'root file');
    const single = { id: 'p_1234abcd', rootDir: root, directories: [{ id: 'main', path: root }] };

    await expect(space.read(single, '@d_gone/x.md')).rejects.toThrow(/目录不存在或已移除/);
    await expect(space.resolveRead(single, '@d_gone/x.md')).rejects.toThrow(/目录不存在或已移除/);
    await expect(space.write(single, '@d_gone/z.md', 'x', { mode: 'create', overwriteOk: true })).rejects.toThrow(/目录不存在或已移除/);
    await expect(space.append(single, '@d_gone/log.md', '# L\n', (current) => current)).rejects.toThrow(/目录不存在或已移除/);
    await expect(space.delete(single, '@d_gone/y.md', undefined, { softDeleteOk: true })).rejects.toThrow(/目录不存在或已移除/);
    // 读、写、追加、删都被挡下,主目录没有被顺手造出 `@d_gone/`。
    expect((await readdir(root)).sort()).toEqual(['x.md', 'y.md']);
  });

  it('目录被移出纳管清单后访问被拒,不回退到主目录', async () => {
    const outside = join(base, 'outside');
    await mkdir(outside, { recursive: true });
    await writeFile(join(outside, 'a.md'), 'outside');
    // 主目录里同名文件存在,也不能因为附加目录失效就悄悄读它。
    await writeFile(join(root, 'a.md'), 'main');
    const multi = {
      id: 'p_1234abcd',
      rootDir: root,
      directories: [
        { id: 'main', path: root },
        { id: 'd_out', path: outside },
      ],
    };
    await expect(space.read(multi, '@d_out/a.md')).rejects.toThrow(/不在任何纳管目录内/);
    await expect(space.write(multi, '@d_out/b.md', 'x', { mode: 'create', overwriteOk: true })).rejects.toThrow(/不在任何纳管目录内/);
    expect((await readdir(root)).sort()).toEqual(['a.md']);
  });

  const twoDirs = (second: string) => ({
    id: 'p_1234abcd',
    rootDir: root,
    directories: [
      { id: 'main', path: root },
      { id: 'd_other', path: second },
    ],
  });

  describe('search', () => {
    it('遍历项目全部目录:主目录是裸相对路径,附加目录带 @<id>/ 前缀', async () => {
      const other = join(base, 'managed', 'other');
      await mkdir(join(other, 'notes'), { recursive: true });
      await writeFile(join(root, 'a.md'), 'NEEDLE main\n');
      await writeFile(join(other, 'b.md'), 'NEEDLE other\n');
      await writeFile(join(other, 'notes', 'c.md'), 'NEEDLE nested\n');
      await writeFile(join(other, 'quiet.md'), 'nothing here\n');

      const found = await space.search(twoDirs(other), 'NEEDLE');
      expect(found.matches.map((m) => m.path).sort()).toEqual(['@d_other/b.md', '@d_other/notes/c.md', 'a.md']);
      expect(found.matches[0]).toEqual(expect.objectContaining({ line: 1, text: expect.stringContaining('NEEDLE') }));
      // 扫描数把没有命中的文件也算进去。
      expect(found.scanned).toBe(4);
      expect(found.truncated).toBe(false);
    });

    it('失效(不再纳管)的目录跳过,不拖垮整次搜索', async () => {
      const outside = join(base, 'outside');
      await mkdir(outside, { recursive: true });
      await writeFile(join(outside, 'a.md'), 'NEEDLE outside\n');
      await writeFile(join(root, 'b.md'), 'NEEDLE main\n');

      const found = await space.search(twoDirs(outside), 'NEEDLE');
      expect(found.matches.map((m) => m.path)).toEqual(['b.md']);
    });

    it('一个能搜的目录都没有时报错,不静默返回空结果', async () => {
      const outside = join(base, 'outside');
      await mkdir(outside, { recursive: true });
      await writeFile(join(outside, 'a.md'), 'NEEDLE outside\n');

      await expect(space.search({ rootDir: outside }, 'NEEDLE')).rejects.toThrow(/不在任何纳管目录内/);
    });

    it('pathPrefix 以 @<id>/ 开头只搜该目录;裸前缀过滤主目录的输出路径', async () => {
      const other = join(base, 'managed', 'other');
      await mkdir(join(other, 'notes'), { recursive: true });
      await mkdir(join(root, 'sub'), { recursive: true });
      await writeFile(join(root, 'a.md'), 'NEEDLE main\n');
      await writeFile(join(root, 'sub', 'a.md'), 'NEEDLE sub\n');
      await writeFile(join(other, 'b.md'), 'NEEDLE other\n');
      await writeFile(join(other, 'notes', 'c.md'), 'NEEDLE nested\n');
      const multi = twoDirs(other);

      expect((await space.search(multi, 'NEEDLE', { pathPrefix: '@d_other/' })).matches.map((m) => m.path).sort()).toEqual([
        '@d_other/b.md',
        '@d_other/notes/c.md',
      ]);
      expect((await space.search(multi, 'NEEDLE', { pathPrefix: '@d_other/notes' })).matches.map((m) => m.path)).toEqual(['@d_other/notes/c.md']);
      expect((await space.search(multi, 'NEEDLE', { pathPrefix: 'sub' })).matches.map((m) => m.path)).toEqual(['sub/a.md']);
      // 前缀写法沿用寻址规则:未知目录直接拒绝;拒止目录同样拒绝。
      await expect(space.search(multi, 'NEEDLE', { pathPrefix: '@d_gone/' })).rejects.toThrow(/目录不存在或已移除/);
      await mkdir(join(root, 'secrets_archive'), { recursive: true });
      await expect(space.search(multi, 'NEEDLE', { pathPrefix: 'secrets_archive' })).rejects.toThrow(/拒止/);
    });

    it('不返回中枢自身数据目录与部署配置里的命中', async () => {
      // 纳管目录把部署目录也包进来时,中枢数据就在项目根之内;读得到不等于搜得到。
      const wide = new ProjectSpace({
        sandbox: () => new Sandbox({ roots: [base] }),
        store,
        preimages: new PreimageLog({ dataDir: join(base, 'data') }),
        configFile: () => join(base, 'deployment', 'config.json'),
        rateLimit: () => {},
      });
      await writeFile(join(store.root, 'audit.jsonl'), 'NEEDLE audit\n');
      await mkdir(join(base, 'deployment'), { recursive: true });
      await writeFile(join(base, 'deployment', 'config.json'), 'NEEDLE config\n');
      await writeFile(join(base, 'readable.md'), 'NEEDLE public\n');

      const found = await wide.search({ rootDir: base, directories: [{ id: 'main', path: base }] }, 'NEEDLE');
      expect(found.matches.map((m) => m.path)).toEqual(['readable.md']);
    });
  });
});
