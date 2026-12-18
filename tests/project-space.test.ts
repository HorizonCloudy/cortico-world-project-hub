import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { mkdir, mkdtemp, readFile, realpath, rm, writeFile } from 'node:fs/promises';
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
  base = await mkdtemp(join(tmpdir(), 'hub-space-'));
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

  it('append 在初始文本上追加', async () => {
    await space.append(project(), 'THINKING.md', '# T\n', (current) => `${current}entry\n`);
    expect(await readFile(join(root, 'THINKING.md'), 'utf8')).toBe('# T\nentry\n');
  });

  it('多目录:<dirId>/rel 寻址到对应目录,裸 rel 仍相对主目录', async () => {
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
    expect((await space.read(multi, 'd_other/note.md')).text).toBe('other');
    const resolved = await space.resolveRead(multi, 'd_other/note.md');
    expect(resolved.root).toBe(await realpath(other));
    expect(resolved.relative).toBe('note.md');

    await space.write(multi, 'd_other/sub/new.md', 'x', { mode: 'create', overwriteOk: true });
    expect(await readFile(join(other, 'sub', 'new.md'), 'utf8')).toBe('x');
    await space.append(multi, 'd_other/log.md', '# L\n', (current) => `${current}e\n`);
    expect(await readFile(join(other, 'log.md'), 'utf8')).toBe('# L\ne\n');

    const deleted = await space.delete(multi, 'd_other/note.md', undefined, { softDeleteOk: true });
    expect(deleted.trashId).toBeTruthy();
    await expect(space.read(multi, 'd_other/note.md')).rejects.toThrow(/不存在/);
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
    await expect(space.read(multi, 'd_out/a.md')).rejects.toThrow(/不在任何纳管目录内/);
    await expect(space.write(multi, 'd_out/b.md', 'x', { mode: 'create', overwriteOk: true })).rejects.toThrow(/不在任何纳管目录内/);
  });
});
