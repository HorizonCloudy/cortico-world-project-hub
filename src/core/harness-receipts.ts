/**
 * Harness 执行回执:入队、串行落盘、可等待。
 *
 * 规则:
 * - 自我审核运行在启动子进程之前先写 started 回执,写不出来就不执行;
 * - 真正执行过(到达过 running)的运行在终态写一条回执;待审期间被取消、从未执行的不写;
 * - 停机(unmount)前必须 flush,否则排队的 interrupted 回执会随进程退出丢掉。
 */
import type { HarnessRun } from './harness.ts';
import { isTerminalStatus, type HarnessStatus } from './harness-ledger.ts';
import type { AuditActor, HarnessReceipt } from './store.ts';

/** 落盘一条审计事件(与 ProjectStore.appendAuditSafe 同形状)。 */
export interface ReceiptAuditEvent {
  ts: string;
  actor: AuditActor;
  action: string;
  projectId?: string;
  receipt?: HarnessReceipt;
  result: 'ok' | 'denied' | 'error';
}

export interface ReceiptSinkDeps {
  appendAudit(event: ReceiptAuditEvent): Promise<void>;
  now(): string;
  warn(message: string): void;
}

export class HarnessReceiptSink {
  /** 串行队列:保证 started 一定排在终态之前,也不和别的审计追加抢哈希链。 */
  private queue: Promise<void> = Promise.resolve();
  private readonly keys = new Set<string>();
  private readonly executed = new Set<string>();

  constructor(private readonly deps: ReceiptSinkDeps) {}

  /** 记账本的状态变化;非 started / 终态一律忽略。 */
  handle(run: HarnessRun): void {
    if (run.status === 'running') {
      this.executed.add(run.id);
      if (run.selfReviewed) void this.enqueue(run, 'started');
      return;
    }
    if (!isTerminalStatus(run.status)) return;
    if (this.executed.has(run.id) || run.selfReviewed || run.proposalId) void this.enqueue(run, run.status);
    this.executed.delete(run.id);
  }

  /** 启动前写 started(自我审核):入队并等待;失败抛出,调用方据此拒绝执行。 */
  async beforeStart(run: HarnessRun): Promise<void> {
    const job = this.enqueue(run, 'started', false);
    if (job) await job;
  }

  /** 等待已入队的回执全部落盘。 */
  async flush(): Promise<void> {
    await this.queue;
  }

  private enqueue(run: HarnessRun, result: HarnessStatus | 'started', tolerateFailure = true): Promise<void> | undefined {
    const key = `${run.id}:${result}`;
    if (this.keys.has(key)) return undefined;
    this.keys.add(key);
    const job = this.queue.catch(() => {}).then(async () => {
      try {
        await this.write(run, result);
      } catch (error) {
        this.deps.warn(`写 Harness 回执失败:${error instanceof Error ? error.message : String(error)}`);
        if (!tolerateFailure) throw error;
      } finally {
        // 终态之后这次运行的键全部回收:集合不会随运行数无限增长。
        if (result !== 'started') {
          this.keys.delete(`${run.id}:started`);
          this.keys.delete(key);
        }
      }
    });
    this.queue = job.catch(() => {});
    return job;
  }

  private async write(run: HarnessRun, result: string): Promise<void> {
    const receipt: HarnessReceipt = {
      at: this.deps.now(),
      runId: run.id,
      harnessId: run.harnessId,
      proposalId: run.proposalId,
      action: run.selfReviewed ? 'self-review-run' : 'harness-run',
      result,
    };
    await this.deps.appendAudit({
      ts: receipt.at,
      actor: 'harness',
      action: 'harness.receipt',
      projectId: run.projectId,
      receipt,
      result: result === 'failed' || result === 'interrupted' ? 'error' : 'ok',
    });
  }
}
