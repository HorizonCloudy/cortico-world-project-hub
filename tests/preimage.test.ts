import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { mkdtemp, readFile, realpath, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { PreimageLog } from '../src/core/preimage.ts';

let dataDir: string;
let log: PreimageLog;

beforeEach(async () => {
  dataDir = await realpath(await mkdtemp(join(tmpdir(), 'hub-preimage-')));
  log = new PreimageLog({ dataDir });
});

afterEach(async () => {
  await rm(dataDir, { recursive: true, force: true });
});

describe('前像账本(WAL)', () => {
  it('写前登记、写后提交;撤销可再撤销', async () => {
    const file = join(dataDir, 'doc.md');
    await writeFile(file, 'v1');
    const record = await log.begin('p_1', file, 'doc.write');
    expect(record?.status).toBe('pending');
    await writeFile(file, 'v2');
    await log.mark(record!.id, 'committed');
    const undo = await log.undo(record!.id);
    expect(undo.restoredTo).toBe(file);
    expect(await readFile(file, 'utf8')).toBe('v1');
    expect(undo.redoId).toBeTruthy();
    await log.undo(undo.redoId!);
    expect(await readFile(file, 'utf8')).toBe('v2');
  });

  it('对账:pending 按目标哈希判提交或中止', async () => {
    const a = join(dataDir, 'a.md');
    const b = join(dataDir, 'b.md');
    await writeFile(a, 'old');
    await writeFile(b, 'old');
    const ra = await log.begin('p_1', a, 'doc.write');
    const rb = await log.begin('p_1', b, 'doc.write');
    await writeFile(a, 'new');
    expect(await log.reconcile()).toEqual({ committed: 1, aborted: 1 });
    const list = await log.list();
    expect(list.find((r) => r.id === ra!.id)?.status).toBe('committed');
    expect(list.find((r) => r.id === rb!.id)?.status).toBe('aborted');
  });

  it('目标不存在时没有前像', async () => {
    expect(await log.begin('p_1', join(dataDir, 'missing.md'), 'doc.write')).toBeNull();
  });

  it('按保留天数清理', async () => {
    const early = new PreimageLog({ dataDir, clock: () => new Date('2026-01-01T00:00:00Z') });
    const file = join(dataDir, 'x.md');
    await writeFile(file, 'x');
    const record = await early.begin('p_1', file, 'doc.write');
    await early.mark(record!.id, 'committed');
    const later = new PreimageLog({ dataDir, clock: () => new Date('2026-03-01T00:00:00Z') });
    expect(await later.prune(30)).toBe(1);
    expect(await later.list()).toEqual([]);
  });
});
