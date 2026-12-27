/**
 * 项目数据的持久化层。
 *
 * - 每个项目一个 JSON:`<dataDir>/project-hub/projects/<id>.json`;
 * - 每个项目一把 promise 锁,并发写串行化;临时文件 + rename 原子替换;
 * - 每次写入 bump revision,支持 expectedRevision 乐观并发;
 * - 追加式审计 `audit.jsonl`,启动时按保留天数清理;
 * - 覆盖前备份、删除只进回收站,两者都有 manifest 可恢复。
 */
import { createHash, randomUUID } from 'node:crypto';
import { constants, promises as fs } from 'node:fs';
import path from 'node:path';
import { newId, parseProject, summarize, type Project, type ProjectSummary } from './model.ts';
import { writeFileAtomic, writeJsonAtomic } from './persist.ts';
import { samePath } from './sandbox.ts';

export type AuditActor = 'ai' | 'human' | 'harness' | 'system';

/** 一次 Harness 执行的审计回执:时间、运行、Harness、提案、动作与结果,事后可查。 */
export interface HarnessReceipt {
  at: string;
  runId: string;
  harnessId?: string;
  proposalId?: string;
  action: string;
  result: string;
}

export interface AuditEvent {
  ts: string;
  actor: AuditActor;
  action: string;
  projectId?: string;
  /** 同一次写操作的关联 id;审计补记时据此对账。 */
  opId?: string;
  detail?: string;
  /** Harness 执行回执(action=harness.receipt 时带)。 */
  receipt?: HarnessReceipt;
  beforeHash?: string;
  afterHash?: string;
  result: 'ok' | 'denied' | 'error';
}

export interface TrashEntry {
  id: string;
  projectId: string;
  originalPath: string;
  trashedPath: string;
  ts: string;
  reason: string;
  /** 已恢复到原位置，后续只需清理回收站副本。 */
  cleanupPending?: true;
}

export interface BackupEntry {
  id: string;
  projectId: string;
  originalPath: string;
  backupPath: string;
  ts: string;
}

export class StoreError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'StoreError';
  }
}

export class RevisionConflictError extends Error {
  constructor(readonly current: number, readonly expected: number) {
    super(`版本冲突:期望 revision ${expected},当前是 ${current}。请重新读取项目后再改。`);
    this.name = 'RevisionConflictError';
  }
}

const ID = /^[A-Za-z0-9_-]{1,64}$/;

function safeId(id: string): string {
  if (typeof id !== 'string' || !ID.test(id)) throw new StoreError(`非法 id:${String(id).slice(0, 40)}`);
  return id;
}

function shortHash(text: string): string {
  return createHash('sha256').update(text).digest('hex').slice(0, 16);
}

/** 审计链摘要:上一行摘要 + 本行正文。 */
function auditHash(prev: string, event: unknown): string {
  return createHash('sha256').update(`${prev}:${JSON.stringify(event)}`).digest('hex').slice(0, 16);
}

// 先在目标卷上准备独立副本，避免读到半份文件或与回收站内容共享修改。
// 链接成功才发布；硬链接不可用时不能退回到直接写目标。
async function publishCopy(source: string, target: string, beforePublish?: () => Promise<void>): Promise<void> {
  const dir = await fs.mkdtemp(path.join(path.dirname(target), '.project-hub-'));
  const temp = path.join(dir, 'copy');
  try {
    await fs.copyFile(source, temp, constants.COPYFILE_EXCL);
    if (beforePublish) {
      // 先确认该卷支持硬链接，避免移动当前文档后才发现无法恢复。
      await fs.link(temp, path.join(dir, 'probe'));
      await beforePublish();
    }
    await fs.link(temp, target);
  } catch (error) {
    if (['ENOTSUP', 'EOPNOTSUPP', 'ENOSYS'].includes((error as NodeJS.ErrnoException).code ?? '')) {
      throw new StoreError('无法安全恢复完整文件，请检查目标目录是否支持硬链接。');
    }
    throw error;
  } finally {
    // 清理仅限本次独占创建的暂存目录。发布后的清理错误不能触发再次覆盖。
    await fs.rm(dir, { recursive: true, force: true }).catch(() => {});
  }
}

export class ProjectStore {
  readonly root: string;
  readonly projectsDir: string;
  readonly backupsDir: string;
  readonly trashDir: string;
  readonly auditFile: string;
  private readonly backupManifest: string;
  private readonly trashManifest: string;
  private readonly clock: () => Date;
  // 一个进程内的多个实例可能使用同一份清单。项目文件与两种清单按绝对路径分别排队。
  private static readonly locks = new Map<string, Promise<unknown>>();
  /** 审计追加串行化:并行追加会各自读到同一个 prev,把哈希链写断。 */
  private auditQueue: Promise<void> = Promise.resolve();

  constructor(opts: { dataDir: string; clock?: () => Date }) {
    this.root = path.join(opts.dataDir, 'project-hub');
    this.projectsDir = path.join(this.root, 'projects');
    this.backupsDir = path.join(this.root, 'backups');
    this.trashDir = path.join(this.root, 'trash');
    this.auditFile = path.join(this.root, 'audit.jsonl');
    this.backupManifest = path.join(this.backupsDir, 'manifest.json');
    this.trashManifest = path.join(this.trashDir, 'manifest.json');
    this.clock = opts.clock ?? (() => new Date());
  }

  now(): string {
    return this.clock().toISOString();
  }

  async ensure(): Promise<void> {
    await fs.mkdir(this.projectsDir, { recursive: true });
    await fs.mkdir(this.backupsDir, { recursive: true });
    await fs.mkdir(this.trashDir, { recursive: true });
  }

  private file(id: string): string {
    return path.join(this.projectsDir, `${safeId(id)}.json`);
  }

  private async withLock<T>(file: string, fn: () => Promise<T>): Promise<T> {
    const key = path.resolve(file);
    const locks = ProjectStore.locks;
    const prev = locks.get(key) ?? Promise.resolve();
    const run = prev.catch(() => {}).then(fn);
    const tail = run.catch(() => {});
    locks.set(key, tail);
    try {
      return await run;
    } finally {
      if (locks.get(key) === tail) locks.delete(key);
    }
  }

  async list(): Promise<ProjectSummary[]> {
    let names: string[];
    try {
      names = await fs.readdir(this.projectsDir);
    } catch {
      return [];
    }
    const out: ProjectSummary[] = [];
    for (const name of names) {
      if (!name.endsWith('.json')) continue;
      const project = await this.readFile(path.join(this.projectsDir, name));
      out.push(summarize(project));
    }
    return out.sort((a, b) => (a.updatedAt < b.updatedAt ? 1 : -1));
  }

  private async readFile(file: string): Promise<Project> {
    let raw: string;
    try {
      raw = await fs.readFile(file, 'utf8');
    } catch {
      throw new StoreError(`项目文件不存在:${path.basename(file)}`);
    }
    let data: unknown;
    try {
      data = JSON.parse(raw);
    } catch {
      throw new StoreError(`项目文件不是合法 JSON:${path.basename(file)}`);
    }
    return parseProject(data);
  }

  async get(id: string): Promise<Project> {
    return this.readFile(this.file(id));
  }

  async exists(id: string): Promise<boolean> {
    try {
      await fs.stat(this.file(id));
      return true;
    } catch {
      return false;
    }
  }

  async create(project: Project): Promise<Project> {
    await this.ensure();
    const parsed = parseProject(project);
    return this.withLock(this.file(parsed.id), async () => {
      if (await this.exists(parsed.id)) throw new StoreError(`项目已存在:${parsed.id}`);
      await writeJsonAtomic(this.file(parsed.id), parsed);
      return parsed;
    });
  }

  /**
   * 原子更新:锁内读取 → 校验 revision → 改动 → 重新校验 → 落盘 → 审计。
   * meta.audit=false 只用于系统维护性写入(如文档哈希),不进审计。
   */
  async update(
    id: string,
    expectedRevision: number | undefined,
    mutate: (project: Project) => void,
    meta: { actor: AuditActor; action: string; detail?: string; audit?: boolean },
  ): Promise<Project> {
    return this.withLock(this.file(id), async () => {
      const project = await this.get(id);
      if (expectedRevision !== undefined && expectedRevision !== project.revision) {
        throw new RevisionConflictError(project.revision, expectedRevision);
      }
      const before = JSON.stringify(project);
      const opId = newId('o');
      try {
        mutate(project);
        project.revision += 1;
        project.updatedAt = this.now();
        const next = parseProject(project);
        await writeJsonAtomic(this.file(id), next);
        if (meta.audit !== false) {
          // 审计不是数据的一部分:追加失败时进待提交清单,重启后按文件哈希补记或标冲突。
          await this.appendAuditSafe({
            ts: next.updatedAt,
            actor: meta.actor,
            action: meta.action,
            projectId: id,
            opId,
            detail: meta.detail,
            beforeHash: shortHash(before),
            afterHash: shortHash(JSON.stringify(next)),
            result: 'ok',
          });
        }
        return next;
      } catch (error) {
        if (meta.audit !== false) {
          await this.appendAudit({
            ts: this.now(),
            actor: meta.actor,
            action: meta.action,
            projectId: id,
            detail: error instanceof Error ? error.message : String(error),
            result: 'error',
          }).catch(() => {});
        }
        throw error;
      }
    });
  }

  /**
   * 追加审计。每条带 `prev`(上一行的 h)与 `h`(本行摘要):删改任意一行都能被发现。
   * 这是防篡改可检测,不是防篡改:有全权限的一方仍能重写整条链。
   */
  async appendAudit(event: AuditEvent): Promise<void> {
    const write = this.auditQueue.catch(() => {}).then(async () => {
      await fs.mkdir(this.root, { recursive: true });
      // 崩溃可能留下没有换行的半截行:先截掉,否则之后每条都接在空 prev 上,链永远报断。
      const healed = await this.healAuditTail();
      let tail = await this.auditTail();
      if (healed) {
        tail = await this.appendChained(
          { ts: this.now(), actor: 'system', action: 'audit.torn-tail', detail: '审计文件末行不完整(崩溃残留),已截断', result: 'error' },
          tail,
        );
      }
      await this.appendChained(event, tail);
    });
    this.auditQueue = write.catch(() => {});
    return write;
  }

  /** 末行的「行数 + 哈希」:追加链与检查点共用,一次读盘。 */
  private async auditTail(): Promise<{ lines: number; h: string }> {
    try {
      const raw = await fs.readFile(this.auditFile, 'utf8');
      const lines = raw.split('\n').filter((line) => line.trim());
      const last = lines[lines.length - 1];
      let h = '';
      if (last) {
        try {
          const parsed = JSON.parse(last) as { h?: unknown };
          if (typeof parsed.h === 'string') h = parsed.h;
        } catch {
          h = '';
        }
      }
      return { lines: lines.length, h };
    } catch {
      return { lines: 0, h: '' };
    }
  }

  /** 有半截末行就截到最后一个完整行;返回是否截过。 */
  private async healAuditTail(): Promise<boolean> {
    let raw: string;
    try {
      raw = await fs.readFile(this.auditFile, 'utf8');
    } catch {
      return false;
    }
    if (!raw || raw.endsWith('\n')) return false;
    const cut = raw.lastIndexOf('\n');
    await writeFileAtomic(this.auditFile, cut < 0 ? '' : raw.slice(0, cut + 1));
    return true;
  }

  private async appendChained(event: AuditEvent, tail: { lines: number; h: string }): Promise<{ lines: number; h: string }> {
    const h = auditHash(tail.h, event);
    await fs.appendFile(this.auditFile, `${JSON.stringify({ ...event, prev: tail.h, h })}\n`, 'utf8');
    const next = { lines: tail.lines + 1, h };
    await this.writeAuditHead(next).catch(() => {});
    return next;
  }

  /** 审计检查点:行数与末行哈希。事后比对可以发现截断与回滚。 */
  private get auditHeadFile(): string {
    return path.join(this.root, 'audit.head.json');
  }

  async writeAuditHead(tail?: { lines: number; h: string }): Promise<void> {
    const head = tail ?? (await this.auditTail());
    await writeJsonAtomic(this.auditHeadFile, { lines: head.lines, h: head.h, ts: this.now() });
  }

  /** 与检查点比对(必须在保留期清理之前调用)。没有检查点时视为正常。 */
  async checkAuditHead(): Promise<{ ok: boolean; reason?: string }> {
    let saved: { lines?: unknown; h?: unknown };
    try {
      saved = JSON.parse(await fs.readFile(this.auditHeadFile, 'utf8')) as { lines?: unknown; h?: unknown };
    } catch {
      return { ok: true };
    }
    if (typeof saved.lines !== 'number') return { ok: true };
    const tail = await this.auditTail();
    if (tail.lines < saved.lines) return { ok: false, reason: `审计行数从 ${saved.lines} 减少到 ${tail.lines}(被截断或回滚)` };
    if (tail.lines === saved.lines && typeof saved.h === 'string' && saved.h && tail.h !== saved.h) {
      return { ok: false, reason: '审计末行与检查点不一致(被回滚或改写)' };
    }
    return { ok: true };
  }

  /** 校验审计链;返回第一处断点(1 起的行号)。旧的无链记录按前缀跳过。 */
  async verifyAuditChain(): Promise<{ ok: boolean; brokenAt?: number }> {
    let raw = '';
    try {
      raw = await fs.readFile(this.auditFile, 'utf8');
    } catch {
      return { ok: true };
    }
    let prev = '';
    const lines = raw.split('\n').filter((line) => line.trim());
    for (let i = 0; i < lines.length; i += 1) {
      let parsed: AuditEvent & { prev?: string; h?: string };
      try {
        parsed = JSON.parse(lines[i]!);
      } catch {
        return { ok: false, brokenAt: i + 1 };
      }
      if (typeof parsed.h !== 'string') continue; // 升级前的旧记录,无链可比
      const { prev: gotPrev, h: gotH, ...rest } = parsed;
      // 第一行的 prev 可能是已被保留期清掉的历史,拿它当链起点。
      if (i === 0) prev = gotPrev ?? '';
      if ((gotPrev ?? '') !== prev || gotH !== auditHash(prev, rest)) return { ok: false, brokenAt: i + 1 };
      prev = gotH;
    }
    return { ok: true };
  }

  private get pendingAuditFile(): string {
    return path.join(this.root, 'audit.pending.jsonl');
  }

  /** 审计追加:失败重试一次,仍失败就进待提交清单,不拖垮主操作。 */
  async appendAuditSafe(event: AuditEvent): Promise<void> {
    for (let attempt = 0; attempt < 2; attempt += 1) {
      try {
        await this.appendAudit(event);
        return;
      } catch {
        // 重试或降级到待提交清单。
      }
    }
    await fs.mkdir(this.root, { recursive: true });
    await fs.appendFile(this.pendingAuditFile, `${JSON.stringify(event)}\n`, 'utf8');
  }

  /**
   * 启动时核对上次没写成功的审计:按项目文件当前哈希判断改动是否已落盘。
   * 对得上补记 `audit.recovered`;对不上记 `audit.conflict`。主审计仍写不了的条目保留待下次。
   */
  async reconcileAudit(): Promise<{ recovered: number; conflicts: number }> {
    let raw = '';
    try {
      raw = await fs.readFile(this.pendingAuditFile, 'utf8');
    } catch {
      return { recovered: 0, conflicts: 0 };
    }
    const lines = raw.split('\n').filter((line) => line.trim());
    if (!lines.length) return { recovered: 0, conflicts: 0 };
    let recovered = 0;
    let conflicts = 0;
    const keep: string[] = [];
    for (const line of lines) {
      let entry: AuditEvent;
      try {
        entry = JSON.parse(line) as AuditEvent;
      } catch {
        continue;
      }
      let current: string | undefined;
      try {
        current = entry.projectId ? shortHash(JSON.stringify(await this.get(entry.projectId))) : undefined;
      } catch {
        current = undefined;
      }
      const match = !!current && !!entry.afterHash && current === entry.afterHash;
      if (match) recovered += 1;
      else conflicts += 1;
      try {
        await this.appendAudit({
          ts: this.now(),
          actor: 'harness',
          action: match ? 'audit.recovered' : 'audit.conflict',
          projectId: entry.projectId,
          opId: entry.opId,
          detail: `${entry.action}#${entry.opId ?? '?'}`,
          afterHash: entry.afterHash,
          result: match ? 'ok' : 'error',
        });
      } catch {
        keep.push(line);
      }
    }
    await fs.writeFile(this.pendingAuditFile, keep.length ? `${keep.join('\n')}\n` : '', 'utf8');
    return { recovered, conflicts };
  }

  /** 最近 limit 条,新的在前;坏行跳过。 */
  async readAudit(limit = 50, projectId?: string): Promise<AuditEvent[]> {
    let raw: string;
    try {
      raw = await fs.readFile(this.auditFile, 'utf8');
    } catch {
      return [];
    }
    const out: AuditEvent[] = [];
    const lines = raw.split('\n');
    for (let i = lines.length - 1; i >= 0 && out.length < limit; i -= 1) {
      const line = lines[i]!.trim();
      if (!line) continue;
      try {
        const event = JSON.parse(line) as AuditEvent;
        if (typeof event.ts !== 'string' || typeof event.action !== 'string') continue;
        if (projectId && event.projectId !== projectId) continue;
        out.push(event);
      } catch {
        // 坏行跳过。
      }
    }
    return out;
  }

  /** 按保留天数重写审计文件;失败不影响使用。 */
  async pruneAudit(days: number): Promise<void> {
    if (!Number.isFinite(days) || days <= 0) return;
    try {
      const raw = await fs.readFile(this.auditFile, 'utf8');
      const cutoff = this.clock().getTime() - days * 86400000;
      const kept: string[] = [];
      let dropped = 0;
      for (const line of raw.split('\n')) {
        if (!line.trim()) continue;
        try {
          const event = JSON.parse(line) as AuditEvent;
          const ts = Date.parse(String(event.ts));
          if (Number.isNaN(ts) || ts >= cutoff) kept.push(line);
          else dropped += 1;
        } catch {
          kept.push(line);
        }
      }
      if (dropped > 0) {
        const pruned = `${this.auditFile}.pruned`;
        await fs.writeFile(pruned, kept.length ? `${kept.join('\n')}\n` : '', 'utf8');
        await fs.rename(pruned, this.auditFile);
        // 清理是合法缩短,检查点必须跟着走,否则下次挂载会误报截断。
        await this.writeAuditHead().catch(() => {});
      }
    } catch {
      // 审计清理是尽力而为。
    }
  }

  private validEntry(item: unknown, file: string): boolean {
    if (!item || typeof item !== 'object' || Array.isArray(item)) return false;
    const e = item as Record<string, unknown>;
    if (typeof e.id !== 'string' || !ID.test(e.id) || typeof e.projectId !== 'string' || !ID.test(e.projectId)) return false;
    if (typeof e.ts !== 'string' || !Number.isFinite(Date.parse(e.ts))) return false;
    const absolute = (v: unknown): v is string => typeof v === 'string' && !v.includes('\0') && path.isAbsolute(v);
    if (!absolute(e.originalPath)) return false;
    const trash = file === this.trashManifest;
    if (trash && (typeof e.reason !== 'string' || (e.cleanupPending !== undefined && e.cleanupPending !== true))) return false;
    const stored = trash ? e.trashedPath : e.backupPath;
    if (!absolute(stored) || path.normalize(stored) !== stored || samePath(stored, e.originalPath)) return false;
    // 旧版可以直接存放在清单旁边，新版按项目分目录。路径比较按平台处理大小写。
    const root = path.dirname(file);
    return path.basename(stored).startsWith(e.id + '-') &&
      (samePath(path.dirname(stored), root) || samePath(path.dirname(stored), path.join(root, e.projectId)));
  }

  private async readManifest<T>(file: string): Promise<T[]> {
    let raw: string;
    try {
      raw = await fs.readFile(file, 'utf8');
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code === 'ENOENT') return [];
      throw error;
    }
    let data: unknown;
    try {
      data = JSON.parse(raw);
    } catch {
      throw new StoreError('清单格式错误，已停止操作');
    }
    if (!Array.isArray(data) || !data.every((x) => this.validEntry(x, file)) ||
        new Set(data.map((x) => x.id)).size !== data.length) {
      throw new StoreError('清单格式错误，已停止操作');
    }
    return data;
  }

  // 只排队最后的写入仍会用旧清单覆盖新记录。读、修改、写回必须在同一把锁内。
  private updateManifest<T, R>(file: string, change: (entries: T[]) => Promise<R>): Promise<R> {
    return this.withLock(file, async () => {
      const entries = await this.readManifest<T>(file);
      const result = await change(entries);
      await writeJsonAtomic(file, entries);
      return result;
    });
  }

  // 原文件名可能已达上限。备份、回收站只在清单保留原路径，旧清单仍按记录的路径读取。
  async backup(projectId: string, absPath: string): Promise<BackupEntry> {
    return this.updateManifest<BackupEntry, BackupEntry>(this.backupManifest, async (manifest) => {
      const st = await fs.stat(absPath);
      if (!st.isFile()) throw new StoreError('只能备份普通文件');
      const id = newId('b');
      if (manifest.some((item) => item.id === id)) throw new StoreError('清单条目编号重复，请重试');
      const ts = this.now();
      const destDir = path.join(this.backupsDir, safeId(projectId));
      await fs.mkdir(destDir, { recursive: true });
      const dest = path.join(destDir, `${id}-${randomUUID()}`);
      await fs.copyFile(absPath, dest, constants.COPYFILE_EXCL);
      const entry: BackupEntry = { id, projectId, originalPath: absPath, backupPath: dest, ts };
      manifest.push(entry);
      return entry;
    });
  }

  async listBackups(): Promise<BackupEntry[]> {
    return this.readManifest<BackupEntry>(this.backupManifest);
  }

  /** 恢复备份:原位置若已有文件,先把它移进回收站,再把备份复制回去。 */
  async restoreBackup(id: string): Promise<{ restoredTo: string; replacedTo?: string }> {
    const manifest = await this.readManifest<BackupEntry>(this.backupManifest);
    const entry = manifest.find((e) => e.id === id);
    if (!entry) throw new StoreError(`备份不存在:${id}`);
    // 先确认备份可读。只有原位置确实不存在时才能跳过回收站。
    if (!(await fs.lstat(entry.backupPath)).isFile()) throw new StoreError('备份不是普通文件，已停止恢复');
    await fs.access(entry.backupPath, constants.R_OK);
    await fs.mkdir(path.dirname(entry.originalPath), { recursive: true });
    const current = await fs.lstat(entry.originalPath).catch((error: NodeJS.ErrnoException) => {
      if (error.code !== 'ENOENT') throw error;
      return undefined;
    });
    if (current && !current.isFile()) throw new StoreError('原位置不是普通文件，已停止恢复');
    let replacedTo: string | undefined;
    try {
      await publishCopy(entry.backupPath, entry.originalPath, current ? async () => {
        const trashed = await this.trash(entry.projectId, entry.originalPath, `restore-backup:${id}`);
        replacedTo = trashed.trashedPath;
      } : undefined);
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code === 'EEXIST') {
        throw new StoreError(replacedTo
          ? `恢复时原位置被其他程序抢先创建，已保留该文件；被移走的版本可在回收站找回:${entry.originalPath}`
          : `原位置已有文件或恢复时被抢先创建，已停止恢复并保留该文件:${entry.originalPath}`);
      }
      throw error;
    }
    return { restoredTo: entry.originalPath, replacedTo };
  }

  async trash(projectId: string, absPath: string, reason: string): Promise<TrashEntry> {
    return this.updateManifest<TrashEntry, TrashEntry>(this.trashManifest, async (manifest) => {
      const id = newId('t');
      if (manifest.some((item) => item.id === id)) throw new StoreError('清单条目编号重复，请重试');
      const ts = this.now();
      const destDir = path.join(this.trashDir, safeId(projectId));
      await fs.mkdir(destDir, { recursive: true });
      const dest = path.join(destDir, `${id}-${randomUUID()}`);
      await fs.rename(absPath, dest);
      const entry: TrashEntry = { id, projectId, originalPath: absPath, trashedPath: dest, ts, reason };
      manifest.push(entry);
      return entry;
    });
  }

  async listTrash(): Promise<TrashEntry[]> {
    return this.readManifest<TrashEntry>(this.trashManifest);
  }

  async restoreTrash(id: string): Promise<{ restoredTo: string }> {
    return this.updateManifest<TrashEntry, { restoredTo: string }>(this.trashManifest, async (manifest) => {
      const index = manifest.findIndex((e) => e.id === id);
      if (index < 0) throw new StoreError(`回收站条目不存在:${id}`);
      const entry = manifest[index]!;
      if (!entry.cleanupPending) {
        if (!(await fs.lstat(entry.trashedPath)).isFile()) throw new StoreError('回收站条目不是普通文件，已停止恢复');
        await fs.mkdir(path.dirname(entry.originalPath), { recursive: true });
        try {
          await publishCopy(entry.trashedPath, entry.originalPath);
        } catch (error) {
          if ((error as NodeJS.ErrnoException).code === 'EEXIST') {
            throw new StoreError(`原位置已有文件,先移开再恢复:${entry.originalPath}`);
          }
          throw error;
        }
        // 删除前先持久化进度。即使清理后最终清单写回失败，重启也只重试清理。
        entry.cleanupPending = true;
        try {
          await writeJsonAtomic(this.trashManifest, manifest);
        } catch (error) {
          throw new StoreError(`已恢复，但清理进度未保存。保留回收站副本，请先核对原文件。${String(error)}`);
        }
      } else {
        const target = await fs.lstat(entry.originalPath).catch((error: NodeJS.ErrnoException) => {
          if (error.code !== 'ENOENT') throw error;
          return undefined;
        });
        if (!target?.isFile()) {
          // 原位置被再次移走时，不要把最后一份文件当成残留副本删除。
          delete entry.cleanupPending;
          await writeJsonAtomic(this.trashManifest, manifest);
          throw new StoreError('原文件已不在原位置，保留回收站副本，请核对后重新恢复。');
        }
      }
      try {
        await fs.unlink(entry.trashedPath);
      } catch (error) {
        if ((error as NodeJS.ErrnoException).code !== 'ENOENT') {
          throw new StoreError('文件已恢复，回收站副本清理失败。请检查权限后重试清理。');
        }
      }
      manifest.splice(index, 1);
      return { restoredTo: entry.originalPath };
    });
  }

  /** 永久清空回收站;返回清掉的条目数。 */
  async purgeTrash(): Promise<number> {
    const { removed, failed } = await this.updateManifest<TrashEntry, { removed: number; failed: number }>(this.trashManifest, async (manifest) => {
      const count = manifest.length;
      let kept = 0;
      for (const entry of manifest) {
        try {
          await fs.rm(entry.trashedPath, { force: true });
        } catch {
          manifest[kept++] = entry;
        }
      }
      manifest.length = kept;
      return { removed: count - kept, failed: kept };
    });
    // 先写回未删除的条目，再报告部分失败，避免找不到仍在磁盘上的文件。
    if (failed) throw new StoreError(`已清除 ${removed} 项，另有 ${failed} 项未删除，仍保留在回收站`);
    return removed;
  }
}
