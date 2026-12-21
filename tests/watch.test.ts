import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { mkdtemp, realpath, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { DocMonitor, type DocChange, type TrackedDoc } from '../src/core/docs.ts';

let root: string;
beforeEach(async () => {
  root = await realpath(await mkdtemp(join(tmpdir(), 'hub-watch-')));
});
afterEach(async () => {
  await rm(root, { recursive: true, force: true });
});

interface Fixture {
  monitor: DocMonitor;
  changes: DocChange[];
  hashes: Map<string, string | null>;
  lastHashes: Map<string, string | undefined>;
}

function fixture(opts?: { enabled?: () => boolean }): Fixture {
  const changes: DocChange[] = [];
  const hashes = new Map<string, string | null>([['a.md', null]]);
  const lastHashes = new Map<string, string | undefined>();
  const docs: TrackedDoc[] = [{ projectId: 'p_1', projectName: 'Demo', rootDir: root, path: 'a.md' }];
  const monitor = new DocMonitor({
    enabled: opts?.enabled ?? (() => true),
    intervalSec: () => 30,
    roots: () => [root],
    listTracked: async () => docs.map((d) => ({ ...d, lastHash: lastHashes.get(d.path) })),
    hashDoc: async (d) => {
      const h = hashes.get(d.path) ?? null;
      return h ? { hash: h, size: 1 } : null;
    },
    onHash: async (d, h) => {
      lastHashes.set(d.path, h ?? undefined);
    },
    onChanged: (c) => {
      changes.push(...c);
    },
    now: () => '2026-01-01T00:00:00Z',
    log: { warn: () => {} },
  });
  return { monitor, changes, hashes, lastHashes };
}

describe('DocMonitor', () => {
  it('首次见到只记哈希,不报变化', async () => {
    const f = fixture();
    f.hashes.set('a.md', 'h1');
    expect(await f.monitor.scan('test')).toEqual([]);
    expect(f.lastHashes.get('a.md')).toBe('h1');
    expect(f.changes).toEqual([]);
  });

  it('内容变化报 modified', async () => {
    const f = fixture();
    f.hashes.set('a.md', 'h1');
    await f.monitor.scan('test');
    f.hashes.set('a.md', 'h2');
    await f.monitor.scan('test');
    expect(f.changes.map((c) => c.kind)).toEqual(['modified']);
  });

  it('删除只报一次,重建报 created', async () => {
    const f = fixture();
    f.hashes.set('a.md', 'h1');
    await f.monitor.scan('test');
    f.hashes.set('a.md', null);
    await f.monitor.scan('test');
    await f.monitor.scan('test');
    expect(f.changes.map((c) => c.kind)).toEqual(['deleted']);
    f.hashes.set('a.md', 'h3');
    await f.monitor.scan('test');
    expect(f.changes.map((c) => c.kind)).toEqual(['deleted', 'created']);
  });

  it('关闭监控时不扫描', async () => {
    const f = fixture({ enabled: () => false });
    f.hashes.set('a.md', 'h1');
    expect(await f.monitor.scan('test')).toEqual([]);
  });

  it('start/stop 幂等且不抛错', () => {
    const f = fixture();
    f.monitor.start();
    f.monitor.start();
    f.monitor.stop();
    f.monitor.stop();
  });
});
