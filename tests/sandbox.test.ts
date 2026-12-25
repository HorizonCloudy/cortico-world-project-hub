import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { promises as fs } from 'node:fs';
import { mkdir, mkdtemp, realpath, rm, symlink, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { DocumentConflictError, Sandbox, SandboxError } from '../src/core/sandbox.ts';

let root: string;
let outside: string;

beforeEach(async () => {
  root = await realpath(await mkdtemp(join(tmpdir(), 'sb-root-')));
  outside = await realpath(await mkdtemp(join(tmpdir(), 'sb-out-')));
  await mkdir(join(root, 'docs'), { recursive: true });
  await writeFile(join(root, 'README.md'), 'hello world\n');
  await writeFile(join(root, 'docs', 'notes.md'), 'line one\nfind me\n');
  await writeFile(join(root, '.env'), 'SECRET=1\n');
  await writeFile(join(root, 'docs', 'key.pem'), 'x\n');
  await writeFile(join(outside, 'secret.txt'), 'outside\n');
});

afterEach(async () => {
  await rm(root, { recursive: true, force: true });
  await rm(outside, { recursive: true, force: true });
});

const sb = () => new Sandbox({ roots: [root], maxFileBytes: 64 });
const linkType = process.platform === 'win32' ? ('junction' as const) : undefined;

describe('Sandbox 路径围栏', () => {
  it('读项目内文件并给出 sha256', async () => {
    const file = await sb().readText(root, 'README.md');
    expect(file.text).toContain('hello');
    expect(file.sha256).toMatch(/^[0-9a-f]{64}$/);
  });

  it('拒绝 .. 路径', async () => {
    await expect(sb().readText(root, '../x.txt')).rejects.toThrow(SandboxError);
    await expect(sb().readText(root, 'docs/../../x.txt')).rejects.toThrow(/\.\./);
  });

  it('拒绝绝对路径', async () => {
    await expect(sb().readText(root, join(root, 'README.md'))).rejects.toThrow(/绝对路径/);
  });

  it('拒绝 UNC 路径', async () => {
    await expect(sb().readText(root, '//server/share/x.txt')).rejects.toThrow(/UNC/);
  });

  it('拒绝拒止模式(密钥与 .env)', async () => {
    await expect(sb().readText(root, '.env')).rejects.toThrow(/拒止/);
    await expect(sb().readText(root, 'docs/key.pem')).rejects.toThrow(/拒止/);
  });

  it('拒绝符号链接逃逸', async () => {
    await symlink(outside, join(root, 'link'), linkType);
    await expect(sb().readText(root, 'link/secret.txt')).rejects.toThrow(/逃出项目根/);
  });

  it('拒绝超限文件', async () => {
    await writeFile(join(root, 'big.txt'), 'x'.repeat(100));
    await expect(sb().readText(root, 'big.txt')).rejects.toThrow(/超过单文件上限/);
  });

  it('拒绝二进制与非 UTF-8 文本', async () => {
    await writeFile(join(root, 'bin.dat'), Buffer.from([1, 0, 2]));
    await expect(sb().readText(root, 'bin.dat')).rejects.toThrow(/二进制/);
    await writeFile(join(root, 'bad.txt'), Buffer.from([0xff, 0xfe, 0xfd]));
    await expect(sb().readText(root, 'bad.txt')).rejects.toThrow(/UTF-8/);
  });

  it('写新文件(自动建父目录)后能读回', async () => {
    const result = await sb().writeText(root, 'a/b/c.md', 'content', { overwrite: false, createParents: true });
    expect(result.existed).toBe(false);
    expect((await sb().readText(root, 'a/b/c.md')).text).toBe('content');
  });

  it('不允许覆盖时拒绝写已有文件', async () => {
    await expect(sb().writeText(root, 'README.md', 'x', { overwrite: false })).rejects.toThrow(/不允许覆盖/);
  });

  it('拒绝经目录链接写到根外', async () => {
    await symlink(outside, join(root, 'outlink'), linkType);
    await expect(
      sb().writeText(root, 'outlink/new.txt', 'x', { overwrite: true, createParents: true }),
    ).rejects.toThrow(/逃出项目根/);
  });

  it('搜索命中正常文件,跳过拒止文件', async () => {
    const found = await sb().searchText(root, 'find me');
    expect(found.matches.map((m) => m.path)).toContain('docs/notes.md');
    await writeFile(join(root, '.env'), 'find me\n');
    const again = await sb().searchText(root, 'find me');
    expect(again.matches.every((m) => m.path !== '.env')).toBe(true);
  });

  it('空纳管清单时 fail-closed', async () => {
    const empty = new Sandbox({ roots: [] });
    await expect(empty.readText(root, 'README.md')).rejects.toThrow(/不在任何纳管目录内/);
  });
});

describe('独占新建', () => {
  it('并发写同名新文件只有一个成功，失败方不覆盖结果', async () => {
    const values = ['草稿甲', '草稿乙'];
    const results = await Promise.allSettled(values.map(value => sb().writeText(root, 'draft.md', value, { overwrite: false })));
    const winner = results.findIndex(r => r.status === 'fulfilled');
    expect(winner).toBeGreaterThanOrEqual(0);
    expect(results[1 - winner]).toMatchObject({ status: 'rejected', reason: expect.any(DocumentConflictError) });
    expect((await sb().readText(root, 'draft.md')).text).toBe(values[winner]);
  });

  it.each(['ENOTSUP', 'EOPNOTSUPP', 'ENOSYS'])('不支持硬链接时拒绝发布半成品，可在恢复后重试: %s', async code => {
    const before = await fs.readdir(root);
    const link = vi.spyOn(fs, 'link').mockRejectedValueOnce(Object.assign(new Error(), { code }));
    try {
      await expect(sb().writeText(root, 'new.md', '完整文档', { overwrite: false })).rejects.toThrow(/硬链接/);
      expect(await fs.readdir(root)).toEqual(before);
    } finally {
      link.mockRestore();
    }
    await sb().writeText(root, 'new.md', '重新写入', { overwrite: false });
    expect(await fs.readFile(join(root, 'new.md'), 'utf8')).toBe('重新写入');
  });

  it('硬链接失败不动抢先保存的文件，权限错误原样返回', async () => {
    const link = vi.spyOn(fs, 'link');
    try {
      link.mockImplementationOnce(async (_, target) => {
        await writeFile(target, '先保存');
        throw Object.assign(new Error(), { code: 'ENOTSUP' });
      });
      await expect(sb().writeText(root, 'race.md', '后写', { overwrite: false })).rejects.toThrow(/硬链接/);
      expect((await sb().readText(root, 'race.md')).text).toBe('先保存');
      link.mockRejectedValueOnce(Object.assign(new Error(), { code: 'EACCES' }));
      await expect(sb().writeText(root, 'blocked.md', '拒绝', { overwrite: false })).rejects.toMatchObject({ code: 'EACCES' });
      await expect(fs.stat(join(root, 'blocked.md'))).rejects.toMatchObject({ code: 'ENOENT' });
    } finally {
      link.mockRestore();
    }
  });
});

describe('同目录临时文件', () => {
  it.each([['n', 227], ['文', 78]] as const)('合法长文件名可以新建并覆盖: %s × %d', async (char, count) => {
    const name = char.repeat(count) + '.md';
    const box = sb();
    await box.writeText(root, name, '旧文', { overwrite: false });
    const prior = await box.readText(root, name);
    await box.writeText(root, name, '新文', { overwrite: true, expectedSha256: prior.sha256 });
    expect(await fs.readFile(join(root, name), 'utf8')).toBe('新文');
  });

  it('临时文件只写了一部分就失败时，关闭并清理，保留原文', async () => {
    const before = await fs.readdir(root);
    const open = fs.open;
    let partial = false;
    const spy = vi.spyOn(fs, 'open').mockImplementationOnce(async (...args) => {
      const handle = await open(...args);
      vi.spyOn(handle, 'writeFile').mockImplementationOnce(async () => {
        await handle.write('片段');
        partial = true;
        throw Object.assign(new Error(), { code: 'ENOSPC' });
      });
      return handle;
    });
    try {
      await expect(sb().writeText(root, 'README.md', '新文', { overwrite: true })).rejects.toMatchObject({ code: 'ENOSPC' });
      expect(partial).toBe(true);
      expect(await fs.readdir(root)).toEqual(before);
      expect(await fs.readFile(join(root, 'README.md'), 'utf8')).toBe('hello world\n');
    } finally {
      spy.mockRestore();
    }
  });

  it('临时名被占用时不删除其他写入者的文件', async () => {
    const open = fs.open;
    let other = '';
    const spy = vi.spyOn(fs, 'open').mockImplementationOnce(async (...args) => {
      other = String(args[0]);
      await writeFile(other, '他人文件', { flag: 'wx' });
      return open(...args);
    });
    try {
      await expect(sb().writeText(root, 'new.md', '正文', { overwrite: false })).rejects.toMatchObject({ code: 'EEXIST' });
      expect(await fs.readFile(other, 'utf8')).toBe('他人文件');
      await expect(fs.stat(join(root, 'new.md'))).rejects.toMatchObject({ code: 'ENOENT' });
    } finally {
      spy.mockRestore();
    }
  });

  it('最终校验前已保存的外部内容触发冲突并保留', async () => {
    const box = sb();
    const prior = await box.readText(root, 'README.md');
    await writeFile(join(root, 'README.md'), '外部内容');
    await expect(box.writeText(root, 'README.md', '旧内容', {
      overwrite: true, expectedSha256: prior.sha256,
    })).rejects.toThrow(DocumentConflictError);
    expect(await fs.readFile(join(root, 'README.md'), 'utf8')).toBe('外部内容');
  });
});
