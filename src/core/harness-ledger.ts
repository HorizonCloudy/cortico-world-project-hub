/**
 * Harness 运行账本:唯一持有运行记录、唯一改写状态的地方。
 *
 * 账本负责状态迁移、审批栅栏(rev)、持久化与租约;执行通道只负责「跑」,
 * 把结局交给 finish(),不能自己改状态。
 *
 * 查询方法(pending/recent/expiredLeases)是纯只读:不改记录、不落盘、不杀进程。
 * 租约清理是显式命令(sweep),由 HarnessRunner 的定时器或调用方驱动。
 */
import { promises as fs } from 'node:fs';
import { writeJsonAtomic } from './persist.ts';

export type HarnessStatus =
  | 'pending-approval'
  | 'running'
  | 'succeeded'
  | 'failed'
  | 'cancelled'
  | 'interrupted';

export type HarnessChannelKind = 'cli' | 'cognition';

/** 终态:一旦进入,任何晚到的结果都不能再改写。 */
export type TerminalStatus = Extract<HarnessStatus, 'succeeded' | 'failed' | 'cancelled' | 'interrupted'>;

export interface HarnessRun {
  id: string;
  harnessId: string;
  channel: HarnessChannelKind;
  status: HarnessStatus;
  projectId?: string;
  todoId?: string;
  /** 委派的任务说明;会写进子进程 stdin 或 prompt 文件。 */
  prompt: string;
  /** 已解析的工作目录。 */
  cwd?: string;
  createdAt: string;
  startedAt?: string;
  endedAt?: string;
  exitCode?: number | null;
  outputTail?: string;
  outputFile?: string;
  error?: string;
  requestedBy: 'ai' | 'human';
  approvedBy?: 'human';
  approvedAt?: string;
  cancelRequested?: boolean;
  timedOut?: boolean;
  /** 状态修订号:每次状态变化 +1;审批必须带期望值,过期即拒(STALE_APPROVAL)。 */
  rev: number;
  /** 第几次执行尝试。 */
  attempt?: number;
  /** 租约到期时间;过期由 sweep 强制终止,防止「忘了取消」的长跑。 */
  leaseUntil?: string;
}

/** 一次执行的结局。通道只产出它;写哪些字段、能不能写,由账本决定。 */
export interface HarnessOutcome {
  status: TerminalStatus;
  exitCode?: number;
  error?: string;
  outputTail?: string;
  outputFile?: string;
}

export interface HarnessLedgerOptions {
  runsFile: string;
  now: () => string;
  emit?: (run: HarnessRun) => void;
}

const MAX_RUNS = 200;

export function isTerminalStatus(status: HarnessStatus): status is TerminalStatus {
  return status === 'succeeded' || status === 'failed' || status === 'cancelled' || status === 'interrupted';
}

function isRun(value: unknown): value is HarnessRun {
  if (!value || typeof value !== 'object') return false;
  const o = value as Record<string, unknown>;
  return (
    typeof o.id === 'string' &&
    typeof o.harnessId === 'string' &&
    typeof o.status === 'string' &&
    typeof o.prompt === 'string' &&
    typeof o.createdAt === 'string'
  );
}

export class HarnessLedger {
  private readonly opts: HarnessLedgerOptions;
  private runs: HarnessRun[] = [];
  private loaded = false;

  constructor(opts: HarnessLedgerOptions) {
    this.opts = opts;
  }

  async load(): Promise<void> {
    try {
      const raw: unknown = JSON.parse(await fs.readFile(this.opts.runsFile, 'utf8'));
      this.runs = Array.isArray(raw)
        ? raw.filter(isRun).map((run) => ({ ...run, rev: Number.isFinite(run.rev) ? run.rev : 0 }))
        : [];
    } catch {
      this.runs = [];
    }
    this.loaded = true;
  }

  async ensureLoaded(): Promise<void> {
    if (!this.loaded) await this.load();
  }

  private async save(): Promise<void> {
    await writeJsonAtomic(this.opts.runsFile, this.runs.slice(-MAX_RUNS));
  }

  /** 状态修订号 +1;审批栅栏靠它判断「这条审批是不是已经过期」。 */
  private bump(run: HarnessRun): void {
    run.rev = (Number.isFinite(run.rev) ? run.rev : 0) + 1;
  }

  private emit(run: HarnessRun): void {
    this.opts.emit?.(run);
  }

  // -------------------------------------------------------------------------
  // 查询(纯只读)
  // -------------------------------------------------------------------------

  /** 内部记录(活的引用);对外的只读面请走 pending/recent 拿副本。 */
  get(id: string): HarnessRun {
    const run = this.runs.find((r) => r.id === id);
    if (!run) throw new Error(`委派运行不存在:${id}`);
    return run;
  }

  pending(): HarnessRun[] {
    return this.runs.filter((r) => r.status === 'pending-approval').map((r) => ({ ...r }));
  }

  recent(limit = 20): HarnessRun[] {
    return this.runs.slice(-limit).reverse().map((r) => ({ ...r }));
  }

  /** 租约已过期的运行(活引用,供 sweep 使用)。只读:不终止、不改写。 */
  expiredLeases(nowMs = Date.now()): HarnessRun[] {
    return this.runs.filter((run) => {
      if (run.status !== 'running' || !run.leaseUntil) return false;
      return Date.parse(run.leaseUntil) <= nowMs;
    });
  }

  // -------------------------------------------------------------------------
  // 命令(状态迁移)
  // -------------------------------------------------------------------------

  /** 记一条新运行并落盘,按初始状态对外通知。 */
  async create(run: HarnessRun): Promise<void> {
    this.runs.push(run);
    await this.save();
    this.emit(run);
  }

  /** 进入 running:记开始时间与尝试次数,推进修订号。 */
  async begin(run: HarnessRun): Promise<void> {
    run.status = 'running';
    run.startedAt = this.opts.now();
    run.attempt = (run.attempt ?? 0) + 1;
    this.bump(run);
    await this.save();
    this.emit(run);
  }

  /**
   * 人类批准并启动。expectedRev 是面板渲染时看到的修订号,过期即拒。
   * 栅栏与状态迁移在同一个同步段里完成,中间没有 await。
   */
  async approve(id: string, expectedRev?: number): Promise<HarnessRun> {
    const run = this.get(id);
    if (expectedRev !== undefined && expectedRev !== run.rev) {
      throw new Error(`[STALE_APPROVAL] 这条审批已过期(期望 rev ${expectedRev},当前 ${run.rev});请刷新面板后再试`);
    }
    if (run.status !== 'pending-approval') throw new Error(`运行不在待审批状态:${run.status}`);
    run.approvedBy = 'human';
    run.approvedAt = this.opts.now();
    await this.begin(run);
    return run;
  }

  /** 记租约。租约是运行中的元数据,不算状态迁移,不推进修订号。 */
  async lease(run: HarnessRun, until: string): Promise<void> {
    run.leaseUntil = until;
    await this.save().catch(() => {});
  }

  /**
   * 终态迁移。已是终态(例如租约 sweep 先判了 failed)就不再被晚到的结果改写。
   * 迁移与字段写入是同步完成的,返回 promise 只等落盘。
   */
  async finish(run: HarnessRun, outcome: HarnessOutcome): Promise<boolean> {
    if (isTerminalStatus(run.status) && run.endedAt) return false;
    run.status = outcome.status;
    run.endedAt = this.opts.now();
    this.bump(run);
    if (outcome.exitCode !== undefined) run.exitCode = outcome.exitCode;
    if (outcome.error) run.error = outcome.error;
    if (outcome.outputTail !== undefined) run.outputTail = outcome.outputTail;
    if (outcome.outputFile !== undefined) run.outputFile = outcome.outputFile;
    await this.save().catch(() => {});
    this.emit(run);
    return true;
  }

  /** 宿主重启/停止:把所有 running 记录标成 interrupted(不改写已终结的)。 */
  async interruptRunning(reason: string): Promise<number> {
    let count = 0;
    for (const run of this.runs) {
      if (run.status !== 'running') continue;
      run.status = 'interrupted';
      run.endedAt = this.opts.now();
      run.error = reason;
      this.bump(run);
      count += 1;
    }
    if (count) await this.save().catch(() => {});
    return count;
  }
}
