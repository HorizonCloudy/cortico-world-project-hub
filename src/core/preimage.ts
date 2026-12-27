/**
 * 前像账本（WAL）：写文件之前先保存原内容，写成功才标 committed。
 *
 * - 日志只追加：`preimage/journal.jsonl`，每个 id 折叠最后一条状态为准。
 * - 内容寻址：`preimage/blobs/<sha256>`，同一内容只存一份。
 * - 崩溃对账：pending 条目按目标当前哈希判断「写没写进去」。
 * - 撤销可再撤销：撤销前先把当前内容记成一条新前像，再覆盖。
 */
import { createHash } from 'node:crypto';
import { promises as fs } from 'node:fs';
import path from 'node:path';
import { writeFileAtomic } from './persist.ts';

export type PreimageStatus = 'pending' | 'committed' | 'aborted' | 'undone';

export interface PreimageRecord {
  id: string;
  ts: string;
  projectId: string;
  targetPath: string;
  blobSha?: string;
  action: string;
  status: PreimageStatus;
  note?: string;
}

interface JournalLine {
  id: string;
  ts: string;
  status: PreimageStatus;
  note?: string;
}

export class PreimageLog {
  private readonly root: string;
  private readonly journal: string;
  private readonly blobs: string;
  private readonly clock: () => Date;

  constructor(opts: { dataDir: string; clock?: () => Date }) {
    this.root = path.join(opts.dataDir, 'project-hub', 'preimage');
    this.journal = path.join(this.root, 'journal.jsonl');
    this.blobs = path.join(this.root, 'blobs');
    this.clock = opts.clock ?? (() => new Date());
  }

  private now(): string {
    return this.clock().toISOString();
  }

  private sha(buf: Uint8Array | string): string {
    return createHash('sha256').update(buf).digest('hex');
  }

  private async appendLine(value: unknown): Promise<void> {
    await fs.mkdir(this.root, { recursive: true });
    await fs.appendFile(this.journal, `${JSON.stringify(value)}\n`, 'utf8');
  }

  private async readLines(): Promise<JournalLine[]> {
    let raw = '';
    try {
      raw = await fs.readFile(this.journal, 'utf8');
    } catch {
      return [];
    }
    const out: JournalLine[] = [];
    for (const line of raw.split('\n')) {
      if (!line.trim()) continue;
      try {
        const parsed = JSON.parse(line) as JournalLine;
        if (typeof parsed.id === 'string' && typeof parsed.status === 'string') out.push(parsed);
      } catch {
        // 坏行跳过。
      }
    }
    return out;
  }

  /** 有备份时复用同一份快照，不在备份后重新打开可能已被编辑或移走的目标。 */
  async begin(projectId: string, absPath: string, action: string, backupPath?: string): Promise<PreimageRecord | null> {
    let buf: Buffer;
    try {
      buf = await fs.readFile(backupPath ?? absPath);
    } catch (error) {
      if (backupPath !== undefined) throw error;
      return null;
    }
    const blobSha = this.sha(buf);
    await fs.mkdir(this.blobs, { recursive: true });
    const blobPath = path.join(this.blobs, blobSha);
    try {
      await fs.stat(blobPath);
    } catch {
      await fs.writeFile(blobPath, buf, { mode: 0o600 });
    }
    const record: PreimageRecord = {
      id: `u_${this.sha(`${this.now()}:${blobSha}:${Math.random()}`).slice(0, 12)}`,
      ts: this.now(),
      projectId,
      targetPath: absPath,
      blobSha,
      action,
      status: 'pending',
    };
    await this.appendLine(record);
    return record;
  }

  async mark(id: string, status: PreimageStatus, note?: string): Promise<void> {
    await this.appendLine({ id, ts: this.now(), status, note });
  }

  /** 折叠后的当前状态，新的在前。 */
  async list(): Promise<PreimageRecord[]> {
    const lines = await this.readLines();
    const byId = new Map<string, PreimageRecord>();
    for (const line of lines) {
      const prev = byId.get(line.id);
      if (!prev) {
        // 第一条必须带 base 字段;没有就跳过(坏数据)。
        const raw = line as unknown as PreimageRecord;
        if (!raw.targetPath || !raw.projectId) continue;
        byId.set(line.id, { ...raw, status: line.status });
      } else {
        prev.status = line.status;
        prev.ts = line.ts;
        if (line.note) prev.note = line.note;
      }
    }
    return [...byId.values()].sort((a, b) => (a.ts < b.ts ? 1 : -1));
  }

  /**
   * 撤销一次已提交的写入：当前内容先记成新前像，再用旧前像覆盖。
   * 返回被恢复的路径与新前像 id（可再撤销）。
   */
  async undo(id: string): Promise<{ restoredTo: string; redoId?: string }> {
    const record = (await this.list()).find((r) => r.id === id);
    if (!record) throw new Error(`前像不存在:${id}`);
    if (record.status !== 'committed' && record.status !== 'undone') {
      throw new Error(`只有已提交的写入可以撤销(当前 ${record.status})`);
    }
    if (!record.blobSha) throw new Error('前像缺少内容');
    const blobPath = path.join(this.blobs, record.blobSha);
    const content = await fs.readFile(blobPath);
    const redo = await this.begin(record.projectId, record.targetPath, `undo:${id}`);
    try {
      await writeFileAtomic(record.targetPath, content);
    } catch (error) {
      // 失败时保留原撤销项。即使日志也不可写，仍向用户报告最初的写入错误。
      if (redo) await this.mark(redo.id, 'aborted', 'undo failed').catch(() => {});
      throw error;
    }
    if (redo) await this.mark(redo.id, 'committed', 'undo 前的现场');
    await this.mark(id, 'undone', 'restored');
    return { restoredTo: record.targetPath, redoId: redo?.id };
  }

  /**
   * 启动对账：pending 条目看目标当前哈希。
   * - 目标哈希 != 前像哈希 → 写入已发生 → committed
   * - 目标哈希 == 前像哈希 或 目标不存在 → 未写入(或写了同样内容) → aborted
   */
  async reconcile(): Promise<{ committed: number; aborted: number }> {
    let committed = 0;
    let aborted = 0;
    for (const record of (await this.list()).filter((r) => r.status === 'pending')) {
      let current: string | undefined;
      try {
        current = this.sha(await fs.readFile(record.targetPath));
      } catch {
        current = undefined;
      }
      if (current && record.blobSha && current !== record.blobSha) {
        await this.mark(record.id, 'committed', 'reconciled');
        committed += 1;
      } else {
        await this.mark(record.id, 'aborted', 'reconciled');
        aborted += 1;
      }
    }
    return { committed, aborted };
  }

  /** 按保留天数清理已结束的条目；被引用的 blob 保留。返回清理条数。 */
  async prune(days: number): Promise<number> {
    if (!Number.isFinite(days) || days <= 0) return 0;
    const cutoff = this.clock().getTime() - days * 86400000;
    const all = await this.list();
    const keep = all.filter((r) => r.status === 'pending' || Date.parse(r.ts) >= cutoff);
    const removed = all.filter((r) => !keep.includes(r));
    if (!removed.length) return 0;
    const used = new Set(keep.map((r) => r.blobSha).filter(Boolean));
    for (const record of removed) {
      if (record.blobSha && !used.has(record.blobSha)) {
        await fs.rm(path.join(this.blobs, record.blobSha), { force: true }).catch(() => {});
      }
    }
    const lines = keep.map((r) => JSON.stringify(r)).join('\n');
    await fs.writeFile(this.journal, lines ? `${lines}\n` : '', 'utf8');
    return removed.length;
  }
}
