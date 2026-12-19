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

/**
 * 派发前披露的运行环境:实际命令、解析占位符后的参数、起始目录、
 * 允许的环境变量名、超时与输出上限。
 *
 * cwd 只是起点,不是权限边界:真正的权限取决于被委派 harness 自身的运行环境,
 * 它完全可能读写该目录之外的东西。note 把这一点固定写进记录。
 */
export interface HarnessEnvironment {
  command: string;
  args: string[];
  cwd?: string;
  envAllow: string[];
  timeoutMs: number;
  maxOutputBytes: number;
  note: string;
}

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
  /** 派发前披露的运行环境(仅外部 CLI 通道);随记录持久化。 */
  environment?: HarnessEnvironment;
  createdAt: string;
  startedAt?: string;
  endedAt?: string;
  exitCode?: number | null;
  outputTail?: string;
  outputFile?: string;
  error?: string;
  requestedBy: 'ai' | 'human';
  /** 关联的项目提案;有值时执行受提案批准状态约束,并写执行回执。 */
  proposalId?: string;
  /** self-review 档位下由 Agent 自行审核后执行(跳过人类审批门),记下来供事后核对。 */
  selfReviewed?: boolean;
  approvedBy?: 'human';
  approvedAt?: string;
  cancelRequested?: boolean;
  timedOut?: boolean;
  /** 状态修订号:每次状态变化 +1;审批必须带期望值,过期即拒(STALE_APPROVAL)。 */
  rev: number;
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
  timedOut?: boolean;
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
  /** 落盘队列:全量快照 + 并发写会让旧快照覆盖新快照,所以写必须串行。 */
  private saving: Promise<void> = Promise.resolve();

  constructor(opts: HarnessLedgerOptions) {
    this.opts = opts;
  }

  async load(): Promise<void> {
    try {
      const raw: unknown = JSON.parse(await fs.readFile(this.opts.runsFile, 'utf8'));
      this.runs = Array.isArray(raw)
        ? raw.filter(isRun).map((run) => ({ ...run, rev: Number.isFinite(run.rev) ? run.rev : 0 }))
        : [];
    } catch (error) {
      // 首次运行(ENOENT)直接空账本;读坏或读不了时先留现场,免得下一次 save 把历史覆盖掉。
      if ((error as NodeJS.ErrnoException | undefined)?.code !== 'ENOENT') {
        await fs.rename(this.opts.runsFile, `${this.opts.runsFile}.corrupt-${Date.now()}`).catch(() => {});
      }
      this.runs = [];
    }
    this.loaded = true;
  }

  async ensureLoaded(): Promise<void> {
    if (!this.loaded) await this.load();
  }

  private save(): Promise<void> {
    const snapshot = this.runs.slice(-MAX_RUNS);
    this.saving = this.saving.catch(() => {}).then(() => writeJsonAtomic(this.opts.runsFile, snapshot));
    return this.saving;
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
    if (limit <= 0) return [];
    return this.runs.slice(-limit).reverse().map((r) => ({ ...r }));
  }

  /** 待审与运行中的数量(并发上限用)。 */
  activeCount(): number {
    return this.runs.filter((r) => r.status === 'pending-approval' || r.status === 'running').length;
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

  /** 进入 running:记开始时间,推进修订号。落盘失败时把运行判成 failed,不留僵尸 running。 */
  async begin(run: HarnessRun): Promise<void> {
    if (isTerminalStatus(run.status)) throw new Error(`终态运行不能重新开始:${run.id}`);
    run.status = 'running';
    run.startedAt = this.opts.now();
    this.bump(run);
    try {
      await this.save();
    } catch (error) {
      await this.finish(run, { status: 'failed', error: `启动失败:${error instanceof Error ? error.message : String(error)}` });
      throw error;
    }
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
    // 终态一律不再改写;不依赖 endedAt 是否存在(旧记录、手改的文件可能没有它)。
    if (isTerminalStatus(run.status)) return false;
    run.status = outcome.status;
    run.endedAt = this.opts.now();
    this.bump(run);
    if (outcome.exitCode !== undefined) run.exitCode = outcome.exitCode;
    if (outcome.error) run.error = outcome.error;
    if (outcome.outputTail !== undefined) run.outputTail = outcome.outputTail;
    if (outcome.outputFile !== undefined) run.outputFile = outcome.outputFile;
    if (outcome.timedOut !== undefined) run.timedOut = outcome.timedOut;
    await this.save().catch(() => {});
    this.emit(run);
    return true;
  }

  /** 宿主重启/停止:把所有 running 记录标成 interrupted(不改写已终结的)。 */
  async interruptRunning(reason: string): Promise<number> {
    const interrupted: HarnessRun[] = [];
    for (const run of this.runs) {
      if (run.status !== 'running') continue;
      run.status = 'interrupted';
      run.endedAt = this.opts.now();
      run.error = reason;
      this.bump(run);
      interrupted.push(run);
    }
    if (interrupted.length) {
      await this.save().catch(() => {});
      // 终态也要对外可见:执行回执靠这个通知落审计,不能只改文件。
      for (const run of interrupted) this.emit(run);
    }
    return interrupted.length;
  }
}
