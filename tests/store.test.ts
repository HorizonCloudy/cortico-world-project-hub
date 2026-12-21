import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { access, mkdtemp, readFile, realpath, rm, writeFile } from 'node:fs/promises';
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
