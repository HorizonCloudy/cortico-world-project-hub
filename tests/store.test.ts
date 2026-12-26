import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { promises as fs } from 'node:fs';
import { access, mkdir, mkdtemp, readFile, realpath, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { Project } from '../src/core/model.ts';
import { ProjectStore, RevisionConflictError } from '../src/core/store.ts';

let dataDir: string;
let store: ProjectStore;

beforeEach(async () => {
  dataDir = await realpath(await mkdtemp(join(tmpdir(), 'hub-store-')));
  store = new ProjectStore({ dataDir });
  await store.ensure();
});

afterEach(async () => {
  await rm(dataDir, { recursive: true, force: true });
});

function sample(overrides: Partial<Project> = {}): Project {
  const now = '2026-01-01T00:00:00.000Z';
  return {
    id: 'p_1234abcd',
    name: 'Demo',
    summary: '',
    status: 'idea',
    rootDir: 'C:/tmp/demo',
    directories: [{ id: 'main', path: 'C:/tmp/demo' }],
    tags: [],
    revision: 1,
    createdAt: now,
    updatedAt: now,
    steps: [],
    todos: [],
    proposals: [],
    docs: [],
    ...overrides,
  };
}

describe('ProjectStore', () => {
  it('创建、读取、列出', async () => {
    await store.create(sample());
    expect((await store.get('p_1234abcd')).name).toBe('Demo');
    expect((await store.list()).map((p) => p.id)).toEqual(['p_1234abcd']);
  });

  it('更新 bump revision 并持久化', async () => {
    await store.create(sample());
    const next = await store.update('p_1234abcd', 1, (p) => {
      p.name = 'Renamed';
    }, { actor: 'ai', action: 'project.update' });
    expect(next.revision).toBe(2);
    expect((await store.get('p_1234abcd')).name).toBe('Renamed');
  });

  it('revision 冲突时拒绝', async () => {
    await store.create(sample());
    await expect(store.update('p_1234abcd', 9, () => {}, { actor: 'ai', action: 'x' })).rejects.toBeInstanceOf(
      RevisionConflictError,
    );
  });

  it('并发更新被串行化,不丢写', async () => {
    await store.create(sample());
    await Promise.all(
      Array.from({ length: 10 }, (_, i) =>
        store.update(
          'p_1234abcd',
          undefined,
          (p) => {
            p.todos.push({
              id: `t_${i}`,
              title: `T${i}`,
              status: 'todo',
              priority: 'normal',
              source: 'ai',
              createdAt: '2026-01-01T00:00:00.000Z',
              updatedAt: '2026-01-01T00:00:00.000Z',
            });
          },
          { actor: 'ai', action: 'todo.add' },
        ),
      ),
    );
    const project = await store.get('p_1234abcd');
    expect(project.revision).toBe(11);
    expect(project.todos).toHaveLength(10);
  });

  it('审计追加并可读,新的在前', async () => {
    await store.appendAudit({ ts: '2026-01-01T00:00:00Z', actor: 'human', action: 'a', result: 'ok' });
    await store.appendAudit({ ts: '2026-01-02T00:00:00Z', actor: 'ai', action: 'b', result: 'ok' });
    expect((await store.readAudit(10)).map((e) => e.action)).toEqual(['b', 'a']);
  });

  it.each(['backup', 'trash'] as const)('跨项目并发 %s 后每份文档都能从清单恢复', async (kind) => {
    const peer = new ProjectStore({ dataDir });
    const docs = Array.from({ length: 6 }, (_, i) => join(dataDir, `note-${i}.md`));
    await Promise.all(docs.map((file, i) => writeFile(file, String(i))));
    const saved = await Promise.all(docs.map((file, i) => {
      const writer = i % 2 ? peer : store;
      return kind === 'backup' ? writer.backup(`p_${i}`, file) : writer.trash(`p_${i}`, file, 'test');
    }));
    const reader = new ProjectStore({ dataDir });
    const listed = kind === 'backup' ? await reader.listBackups() : await reader.listTrash();
    expect(listed.map((e) => e.id).sort()).toEqual(saved.map((e) => e.id).sort());
    await Promise.all(saved.map(async (entry) => {
      if (kind === 'backup') {
        await rm(entry.originalPath);
        await reader.restoreBackup(entry.id);
      } else {
        await reader.restoreTrash(entry.id);
      }
    }));
    expect(await reader.listTrash()).toEqual([]);
    expect(await Promise.all(docs.map((file) => readFile(file, 'utf8')))).toEqual(docs.map((_, i) => String(i)));
  });

  it('回收站按请求顺序执行恢复、清空和新移入，失败的恢复不阻断后续操作', async () => {
    const [a, b, c] = ['a', 'b', 'c'].map((name) => join(dataDir, name));
    for (const file of [a, b, c]) await writeFile(file, file);
    const first = await store.trash('p_1', a, 'test');
    await store.trash('p_2', b, 'test');
    const [restored, duplicate, purged, added] = await Promise.all([
      store.restoreTrash(first.id),
      store.restoreTrash(first.id).catch((error: Error) => error.message),
      store.purgeTrash(),
      store.trash('p_3', c, 'test'),
    ]);
    expect(restored.restoredTo).toBe(a);
    expect(duplicate).toContain('不存在');
    expect(purged).toBe(1);
    expect(await store.listTrash()).toEqual([added]);
    expect(await readFile(a, 'utf8')).toBe(a);
    expect(await readFile(added.trashedPath, 'utf8')).toBe(c);
  });

  it.each(['trash', 'backup'])('%s 恢复复制未完成时，目标不可见', async (kind) => {
    const target = join(dataDir, 'partial.md');
    await writeFile(target, 'complete');
    const entry = kind === 'trash' ? await store.trash('p1', target, 'test') : await store.backup('p1', target);
    if (kind === 'backup') await rm(target);
    const copy = vi.spyOn(fs, 'copyFile').mockImplementationOnce(async (_src, dest) => {
      await writeFile(dest, 'part', { flag: 'wx' });
      await expect(access(target)).rejects.toMatchObject({ code: 'ENOENT' });
      await writeFile(dest, 'complete');
    });
    try {
      if (kind === 'trash') await store.restoreTrash(entry.id);
      else await store.restoreBackup(entry.id);
      expect(copy).toHaveBeenCalledOnce();
      expect(await readFile(target, 'utf8')).toBe('complete');
    } finally {
      copy.mockRestore();
    }
  });

  it('恢复已发布但源文件暂时不可删除，重启后只重试清理且不改动新编辑', async () => {
    const target = join(dataDir, 'retry.md');
    await writeFile(target, 'old');
    const item = await store.trash('p1', target, 'test');
    const unlink = fs.unlink;
    const fault = vi.spyOn(fs, 'unlink').mockImplementation(async (file) => {
      if (file === item.trashedPath) throw Object.assign(new Error('busy'), { code: 'EACCES' });
      return unlink(file);
    });
    try {
      await expect(store.restoreTrash(item.id)).rejects.toThrow(/已恢复.*清理/);
    } finally {
      fault.mockRestore();
    }
    expect(await readFile(target, 'utf8')).toBe('old');
    await writeFile(target, 'new edits');
    expect(await readFile(item.trashedPath, 'utf8')).toBe('old');
    const restarted = new ProjectStore({ dataDir });
    expect(await restarted.listTrash()).toMatchObject([{ id: item.id, cleanupPending: true }]);
    await restarted.restoreTrash(item.id);
    expect(await readFile(target, 'utf8')).toBe('new edits');
    expect(await restarted.listTrash()).toEqual([]);
    await expect(access(item.trashedPath)).rejects.toThrow();
  });

  it('清单有缺字段、错类型或越界条目时不能部分清空', async () => {
    const target = join(dataDir, 'valid.md');
    await writeFile(target, 'keep');
    const item = await store.trash('p1', target, 'test');
    const manifest = join(store.trashDir, 'manifest.json');
    const other = { ...item, id: 't_2', trashedPath: join(store.trashDir, 't_2-old.md') };
    for (const invalid of [{}, { ...other, projectId: 7 }, { ...other, trashedPath: target },
      { ...other, cleanupPending: 'yes' }, { ...other, ts: null }, item]) {
      await writeFile(manifest, JSON.stringify([item, invalid]));
      await expect(store.purgeTrash()).rejects.toThrow(/清单/);
      expect(await readFile(item.trashedPath, 'utf8')).toBe('keep');
    }
  });

  it('恢复卷不支持硬链接时不移走当前文件，也不删除回收站条目', async () => {
    const target = join(dataDir, 'original.md');
    await writeFile(target, 'old');
    const backup = await store.backup('p1', target);
    const trash = await store.trash('p1', target, 'test');
    const fault = vi.spyOn(fs, 'link').mockRejectedValue(Object.assign(new Error('no links'), { code: 'ENOTSUP' }));
    try {
      await expect(store.restoreTrash(trash.id)).rejects.toThrow();
      await expect(access(target)).rejects.toThrow();
      await writeFile(target, 'current');
      await expect(store.restoreBackup(backup.id)).rejects.toThrow();
      expect(await readFile(target, 'utf8')).toBe('current');
      expect(await store.listTrash()).toEqual([trash]);
      expect(await fs.readdir(dataDir)).toEqual(expect.arrayContaining(['original.md', 'project-hub']));
      expect((await fs.readdir(dataDir)).some((name) => name.startsWith('.project-hub-'))).toBe(false);
    } finally {
      fault.mockRestore();
    }
  });

  it('清理重试前原位置已消失，保留唯一副本并允许再次恢复', async () => {
    const target = join(dataDir, 'lost.md');
    await writeFile(target, 'keep');
    const entry = await store.trash('p1', target, 'test');
    await writeFile(join(store.trashDir, 'manifest.json'), JSON.stringify([{ ...entry, cleanupPending: true }]));
    await expect(store.restoreTrash(entry.id)).rejects.toThrow(/重新恢复/);
    expect(await store.listTrash()).toEqual([entry]);
    await store.restoreTrash(entry.id);
    expect(await readFile(target, 'utf8')).toBe('keep');
  });

  it('回收站恢复时有其他程序抢先保存，保留两份内容和原清单', async () => {
    const file = join(dataDir, 'conflict.md');
    await writeFile(file, 'trashed');
    const entry = await store.trash('p_1', file, 'test');
    // 在创建父目录与最终恢复之间，外部编辑器抢先保存同名文件。
    const makeDir = vi.spyOn(fs, 'mkdir').mockImplementationOnce(async () => {
      await writeFile(file, 'external', { flag: 'wx' });
      return undefined;
    });
    try {
      await expect(store.restoreTrash(entry.id)).rejects.toThrow('原位置已有文件');
    } finally {
      makeDir.mockRestore();
    }
    expect(await readFile(file, 'utf8')).toBe('external');
    expect(await readFile(entry.trashedPath, 'utf8')).toBe('trashed');
    expect(await store.listTrash()).toEqual([entry]);
  });

  it('清空中途失败时保留未删除的条目，后续仍能移入和恢复', async () => {
    const file = join(dataDir, 'doc.md');
    await writeFile(file, 'first');
    await store.trash('p_1', file, 'test');
    await writeFile(file, 'second');
    const blocked = await store.trash('p_2', file, 'test');
    // 普通文件变成了目录，不能递归删除。
    await rm(blocked.trashedPath);
    await mkdir(blocked.trashedPath);
    await expect(store.purgeTrash()).rejects.toThrow();
    expect(await store.listTrash()).toEqual([blocked]);
    await writeFile(file, 'third');
    const next = await store.trash('p_3', file, 'test');
    await store.restoreTrash(next.id);
    expect(await readFile(file, 'utf8')).toBe('third');
    expect(await store.listTrash()).toEqual([blocked]);
  });

  it('清单损坏不能当空清单覆盖，也不能先移走原文件', async () => {
    const file = join(dataDir, 'notes.md');
    const manifest = join(store.trashDir, 'manifest.json');
    await writeFile(file, 'original');
    await writeFile(manifest, '{broken');
    await expect(store.trash('p_1', file, 'test')).rejects.toThrow();
    expect(await readFile(manifest, 'utf8')).toBe('{broken');
    expect(await readFile(file, 'utf8')).toBe('original');
  });

  it('长文件名能备份、恢复，并能从回收站取回被替换版', async () => {
    const file = join(dataDir, 'x'.repeat(252) + '.md');
    await writeFile(file, 'old');
    const backup = await store.backup('p_1234abcd', file);
    await writeFile(file, 'new');
    const { replacedTo } = await store.restoreBackup(backup.id);
    expect(await readFile(file, 'utf8')).toBe('old');
    expect(await readFile(replacedTo!, 'utf8')).toBe('new');
    const [trashed] = await store.listTrash();
    expect(trashed.originalPath).toBe(file);
    await rm(file);
    await store.restoreTrash(trashed.id);
    expect(await readFile(file, 'utf8')).toBe('new');
  });

  it('移入回收站失败时停止恢复，不能覆盖当前内容', async () => {
    const file = join(dataDir, 'notes.md');
    await writeFile(file, 'old');
    const backup = await store.backup('p_1234abcd', file);
    await writeFile(file, 'new');
    vi.spyOn(store, 'trash').mockRejectedValueOnce(new Error('trash unavailable'));
    await expect(store.restoreBackup(backup.id)).rejects.toThrow('trash unavailable');
    expect(await readFile(file, 'utf8')).toBe('new');
  });

  it('恢复时备份文件已经缺失，当前文档应留在原位', async () => {
    const file = join(dataDir, 'doc.md');
    await writeFile(file, 'old');
    const backup = await store.backup('p_1234abcd', file);
    await rm(backup.backupPath);
    await writeFile(file, 'new');
    await expect(store.restoreBackup(backup.id)).rejects.toMatchObject({ code: 'ENOENT' });
    expect(await readFile(file, 'utf8')).toBe('new');
    expect(await store.listTrash()).toHaveLength(0);
  });

  it('备份或目标被替换成目录时拒绝恢复，不移走任何文件', async () => {
    const file = join(dataDir, 'doc.md');
    await writeFile(file, 'old');
    const backup = await store.backup('p_1234abcd', file);
    await rm(file);
    await mkdir(file);
    await expect(store.restoreBackup(backup.id)).rejects.toThrow('普通文件');
    await rm(file, { recursive: true });
    await writeFile(file, 'current');
    await rm(backup.backupPath);
    await mkdir(backup.backupPath);
    await expect(store.restoreBackup(backup.id)).rejects.toThrow('普通文件');
    expect(await readFile(file, 'utf8')).toBe('current');
    expect(await store.listTrash()).toHaveLength(0);
  });

  it('恢复过程中其他程序补建目标时不覆盖，保留备份与移入回收站的版本', async () => {
    const file = join(dataDir, 'doc.md');
    await writeFile(file, 'old');
    const backup = await store.backup('p_1234abcd', file);
    await writeFile(file, 'new');
    const move = store.trash.bind(store);
    vi.spyOn(store, 'trash').mockImplementationOnce(async (...args) => {
      const entry = await move(...args);
      await writeFile(file, 'external', { flag: 'wx' });
      return entry;
    });
    await expect(store.restoreBackup(backup.id)).rejects.toMatchObject({ code: 'EEXIST' });
    expect(await readFile(file, 'utf8')).toBe('external');
    expect(await readFile(backup.backupPath, 'utf8')).toBe('old');
    expect(await readFile((await store.listTrash())[0].trashedPath, 'utf8')).toBe('new');
  });

  it('按旧清单的文件路径恢复旧版备份和回收站条目', async () => {
    const id = 'p_1234abcd';
    const dest = join(dataDir, 'restored.md');
    const backupPath = join(store.backupsDir, 'b_12345678-restored.md');
    const trashedPath = join(store.trashDir, 't_12345678-other.md');
    const other = join(dataDir, 'other.md');
    const base = { projectId: id, ts: store.now() };
    await writeFile(backupPath, 'legacy backup');
    await writeFile(trashedPath, 'legacy trash');
    await writeFile(join(store.backupsDir, 'manifest.json'), JSON.stringify([{ ...base, id: 'b_12345678', originalPath: dest, backupPath }]));
    await writeFile(join(store.trashDir, 'manifest.json'), JSON.stringify([{ ...base, id: 't_12345678', originalPath: other, trashedPath, reason: 'test' }]));
    await store.restoreBackup('b_12345678');
    await store.restoreTrash('t_12345678');
    expect(await readFile(dest, 'utf8')).toBe('legacy backup');
    expect(await readFile(other, 'utf8')).toBe('legacy trash');
  });

  it('备份→修改→恢复:原文件回到备份内容,当前版本进回收站', async () => {
    const file = join(dataDir, 'doc.md');
    await writeFile(file, 'v1');
    const backup = await store.backup('p_1234abcd', file);
    await writeFile(file, 'v2');
    const result = await store.restoreBackup(backup.id);
    expect(await readFile(file, 'utf8')).toBe('v1');
    expect(result.replacedTo).toBeTruthy();
    expect(await store.listTrash()).toHaveLength(1);
  });

  it('回收站:删除→恢复→清空', async () => {
    const file = join(dataDir, 'x.md');
    await writeFile(file, 'x');
    const entry = await store.trash('p_1234abcd', file, 'test');
    expect((await store.listTrash()).map((e) => e.id)).toContain(entry.id);
    await store.restoreTrash(entry.id);
    expect(await readFile(file, 'utf8')).toBe('x');
    await writeFile(file, 'again');
    await store.trash('p_1234abcd', file, 'test2');
    expect(await store.purgeTrash()).toBe(1);
    expect(await store.listTrash()).toEqual([]);
  });

  it('坏 JSON fail-closed', async () => {
    await writeFile(join(dataDir, 'project-hub', 'projects', 'p_badbad00.json'), '{oops');
    await expect(store.get('p_badbad00')).rejects.toThrow(/不是合法 JSON/);
  });

  it('审计追加失败进待提交清单,重启后按文件哈希补记', async () => {
    await store.create(sample());
    const original = store.appendAudit.bind(store);
    let failures = 2;
    store.appendAudit = async (event) => {
      if (failures > 0) {
        failures -= 1;
        throw new Error('disk full');
      }
      return original(event);
    };
    await store.update('p_1234abcd', 1, (p) => {
      p.name = 'Changed';
    }, { actor: 'ai', action: 'project.update' });
    await expect(access(join(dataDir, 'project-hub', 'audit.pending.jsonl'))).resolves.toBeUndefined();
    const fresh = new ProjectStore({ dataDir });
    expect(await fresh.reconcileAudit()).toEqual({ recovered: 1, conflicts: 0 });
    expect((await fresh.readAudit(10)).some((e) => e.action === 'audit.recovered')).toBe(true);
  });

  it('审计链可校验,篡改任意一行会被发现', async () => {
    await store.appendAudit({ ts: '2026-01-01T00:00:00Z', actor: 'ai', action: 'a', result: 'ok' });
    await store.appendAudit({ ts: '2026-01-02T00:00:00Z', actor: 'ai', action: 'b', result: 'ok' });
    expect(await store.verifyAuditChain()).toEqual({ ok: true });
    const file = join(dataDir, 'project-hub', 'audit.jsonl');
    const text = await readFile(file, 'utf8');
    await writeFile(file, text.replace('"action":"b"', '"action":"c"'));
    const broken = await store.verifyAuditChain();
    expect(broken.ok).toBe(false);
    expect(broken.brokenAt).toBe(2);
  });

  it('审计按保留天数清理', async () => {
    const clocked = new ProjectStore({ dataDir, clock: () => new Date('2026-06-01T00:00:00Z') });
    await clocked.appendAudit({ ts: '2026-01-01T00:00:00Z', actor: 'ai', action: 'old', result: 'ok' });
    await clocked.appendAudit({ ts: '2026-05-31T00:00:00Z', actor: 'ai', action: 'new', result: 'ok' });
    await clocked.pruneAudit(30);
    expect((await clocked.readAudit(10)).map((e) => e.action)).toEqual(['new']);
  });

  it('并发追加不会断链', async () => {
    await Promise.all(
      Array.from({ length: 40 }, (_, i) => store.appendAudit({ ts: '2026-01-01T00:00:00Z', actor: 'ai', action: `burst-${i}`, result: 'ok' })),
    );
    expect(await store.verifyAuditChain()).toEqual({ ok: true });
  });

  it('尾部截断或回滚会被检查点发现', async () => {
    for (const action of ['a', 'b', 'c']) await store.appendAudit({ ts: '2026-01-01T00:00:00Z', actor: 'ai', action, result: 'ok' });
    expect((await store.checkAuditHead()).ok).toBe(true);
    const file = join(dataDir, 'project-hub', 'audit.jsonl');
    const lines = (await readFile(file, 'utf8')).split('\n').filter(Boolean);
    await writeFile(file, `${lines.slice(0, 2).join('\n')}\n`);
    const truncated = await store.checkAuditHead();
    expect(truncated.ok).toBe(false);
    expect(truncated.reason).toMatch(/截断|回滚/);
  });

  it('末行残片会被截断修复,之后的链仍可校验', async () => {
    await store.appendAudit({ ts: '2026-01-01T00:00:00Z', actor: 'ai', action: 'a', result: 'ok' });
    const file = join(dataDir, 'project-hub', 'audit.jsonl');
    await writeFile(file, `${await readFile(file, 'utf8')}{"ts":"torn`);
    await store.appendAudit({ ts: '2026-01-01T00:00:01Z', actor: 'ai', action: 'b', result: 'ok' });
    expect(await store.verifyAuditChain()).toEqual({ ok: true });
    expect((await store.readAudit(10)).map((e) => e.action)).toEqual(['b', 'audit.torn-tail', 'a']);
  });
});
