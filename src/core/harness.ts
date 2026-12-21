/**
 * Agent Harness 委派:门面。
 *
 * 职责被拆成两层,这里只做编排:
 * - HarnessLedger(harness-ledger.ts):状态机、审批栅栏、持久化、租约;
 * - HarnessChannel(harness-channel.ts):cli 与 cognition 两条执行通道,同一接口。
 *
 * 运行记录持久化到 runs.json;宿主重启时 in-flight 记录标为 interrupted,不留下假运行。
 */
import { promises as fs } from 'node:fs';
import path from 'node:path';
import type { CognitionHost } from 'cortico/core/types.ts';
import type { HarnessEntryConfig } from '../config.ts';
import { newId } from './model.ts';
import { humanOnly } from './errors.ts';
import { HarnessLedger, type HarnessChannelKind, type HarnessEnvironment, type HarnessRun } from './harness-ledger.ts';
import {
  CliChannel,
  CognitionChannel,
  HARNESS_ENVIRONMENT_NOTE,
  effectiveMaxOutputBytes,
  effectiveTimeoutMs,
  resolveHarnessArgs,
  validateEntryTemplate,
  type HarnessChannel,
} from './harness-channel.ts';

export type { HarnessRun } from './harness-ledger.ts';

/** 清单条目的形状由配置层拥有(config.ts);这里用同义名,避免两份声明漂移。 */
export type HarnessEntry = HarnessEntryConfig;

export interface HarnessRequestInput {
  harnessId: string;
  prompt: string;
  projectId?: string;
  projectRoot?: string;
  todoId?: string;
  /** 关联的项目提案;会记进运行记录并出现在执行回执里。 */
  proposalId?: string;
  /** self-review 档位:跳过人类审批门,运行记录标 selfReviewed。 */
  selfReview?: boolean;
  requestedBy: 'ai' | 'human';
}

export interface HarnessDeps {
  runsFile: string;
  logDir: string;
  entries: () => HarnessEntry[];
  requireApproval: () => boolean;
  timeoutMs: () => number;
  maxOutputBytes: () => number;
  /** 解析工作目录:给了项目根就用它,否则用第一个纳管根。 */
  resolveCwd: (projectRoot: string | undefined) => Promise<string>;
  cognition: () => CognitionHost | undefined;
  secret: (name: string) => string;
  emit: (run: HarnessRun) => void;
  /** 启动子进程之前 await(自我审核先写 started 回执);抛错即拒绝执行。 */
  beforeStart?: (run: HarnessRun) => Promise<void>;
  now: () => string;
}

const MAX_PROMPT = 20000;
/** 租约清理间隔:到期后最多这么久就会被强制终止。 */
const LEASE_SWEEP_MS = 30_000;

/**
 * 解析命令:绝对路径必须存在且是文件;裸命令名按 PATH 与(Windows 的)PATHEXT 查找。
 * 只做静态探测,不执行任何东西。
 */
export async function resolveCommand(command: string): Promise<string | undefined> {
  if (!command) return undefined;
  if (path.isAbsolute(command)) {
    try {
      return (await fs.stat(command)).isFile() ? command : undefined;
    } catch {
      return undefined;
    }
  }
  const exts = process.platform === 'win32' ? (process.env.PATHEXT || '.EXE;.CMD;.BAT;.COM').split(';').filter(Boolean) : [''];
  for (const dir of (process.env.PATH || '').split(path.delimiter).filter(Boolean)) {
    for (const ext of exts) {
      const candidate = path.join(dir, command + ext);
      try {
        if ((await fs.stat(candidate)).isFile()) return candidate;
      } catch {
        // 不在这个目录
      }
    }
  }
  return undefined;
}

export class HarnessRunner {
  private readonly deps: HarnessDeps;
  private readonly ledger: HarnessLedger;
  private readonly cli: CliChannel;
  private readonly cognition: CognitionChannel;
  private leaseSweeper?: ReturnType<typeof setInterval>;

  constructor(deps: HarnessDeps) {
    this.deps = deps;
    this.ledger = new HarnessLedger({ runsFile: deps.runsFile, now: deps.now, emit: deps.emit });
    this.cli = new CliChannel({
      ledger: this.ledger,
      logDir: deps.logDir,
      timeoutMs: deps.timeoutMs,
      maxOutputBytes: deps.maxOutputBytes,
      secret: deps.secret,
    });
    this.cognition = new CognitionChannel({ ledger: this.ledger, host: deps.cognition });
  }

  private channel(kind: HarnessChannelKind): HarnessChannel {
    return kind === 'cli' ? this.cli : this.cognition;
  }

  async load(): Promise<void> {
    await this.ledger.load();
  }

  /**
   * 启动租约清理定时器(宿主 mount 时调用)。
   * 查询不再顺手做清理,所以需要有人按时间驱动它;unref 不拖住宿主退出。
   */
  startLeaseSweep(intervalMs = LEASE_SWEEP_MS): void {
    if (this.leaseSweeper) return;
    this.leaseSweeper = setInterval(() => {
      void this.sweep();
    }, intervalMs);
    this.leaseSweeper.unref?.();
  }

  private stopLeaseSweep(): void {
    if (this.leaseSweeper) clearInterval(this.leaseSweeper);
    this.leaseSweeper = undefined;
  }

  /** 租约到期的运行强制终止。显式命令,不是查询的副作用。 */
  async sweep(): Promise<void> {
    for (const run of this.ledger.expiredLeases()) {
      run.cancelRequested = true;
      // 先同步进入终态,再杀进程:close 回调晚到时会被终态守卫拒绝。
      const finishing = this.ledger.finish(run, { status: 'failed', error: '租约到期,已强制终止' });
      try {
        await this.channel(run.channel).cancel(run);
      } catch {
        // 取消失败也要把终态落完。
      }
      await finishing;
    }
  }

  /** 纯查询:不改状态、不落盘、不杀进程。 */
  pending(): HarnessRun[] {
    return this.ledger.pending();
  }

  /** 纯查询:最近运行(新的在前)。 */
  recent(limit = 20): HarnessRun[] {
    return this.ledger.recent(limit);
  }

  /** 纯查询:待审与运行中的数量。 */
  activeCount(): number {
    return this.ledger.activeCount();
  }

  /** 纯查询:单条或最近运行。 */
  status(id?: string): HarnessRun | HarnessRun[] {
    if (id) return { ...this.ledger.get(id) };
    return this.recent();
  }

  async request(input: HarnessRequestInput): Promise<HarnessRun> {
    await this.ledger.ensureLoaded();
    const prompt = typeof input.prompt === 'string' ? input.prompt.trim() : '';
    if (!prompt) throw new Error('prompt 不能为空');
    if (prompt.length > MAX_PROMPT) throw new Error(`prompt 超过 ${MAX_PROMPT} 字符上限`);
    if (input.harnessId === 'cognition') {
      if (!this.cognition.available()) throw new Error('当前部署没有 host.cognition 通道;请改用外部 CLI Harness');
      return this.requestCognition(prompt, input);
    }
    const entries = this.deps.entries();
    const entry = entries.find((e) => e.id === input.harnessId);
    if (!entry) {
      const ids = entries.map((e) => e.id);
      throw new Error(`Harness 不在白名单:${input.harnessId}。可用:${ids.length ? ids.join(', ') : '(空,需人类在面板配置)'}`);
    }
    validateEntryTemplate(entry);
    // 预检:命令都找不到就别 spawn,直接给人话。
    if (entry.id !== 'cognition') {
      const resolved = await resolveCommand(entry.command);
      if (!resolved) throw new Error(`Harness 命令找不到:${entry.command}。请检查 command 是否正确,或它是否在 PATH 上`);
    }
    const cwd = await this.deps.resolveCwd(entry.cwd === 'project' ? input.projectRoot : undefined);
    const selfReview = input.selfReview === true;
    const id = newId('h');
    const run: HarnessRun = {
      id,
      harnessId: entry.id,
      channel: 'cli',
      // 自我审核档位显式跳过人类审批门;其余沿用配置的审批门。
      status: selfReview || !this.deps.requireApproval() ? 'running' : 'pending-approval',
      projectId: input.projectId,
      todoId: input.todoId,
      proposalId: input.proposalId,
      prompt,
      cwd,
      // 排队待审或直接执行都在这里披露:实际命令、解析后的参数、cwd、环境变量白名单、超时与上限。
      environment: this.describeEnvironment(entry, id, cwd, prompt),
      createdAt: this.deps.now(),
      requestedBy: input.requestedBy,
      rev: 1,
    };
    if (selfReview) run.selfReviewed = true;
    await this.ledger.create(run);
    if (run.status === 'running') {
      await this.guardStart(run);
      await this.ledger.begin(run);
      this.dispatch(run, entry);
    }
    return { ...run };
  }

  /** 启动前的回执闸:写不出来就不执行(自我审核的回执是唯一的补偿控制)。 */
  private async guardStart(run: HarnessRun): Promise<void> {
    try {
      await this.deps.beforeStart?.(run);
    } catch (error) {
      const message = `回执写入失败,未执行:${error instanceof Error ? error.message : String(error)}`;
      await this.ledger.finish(run, { status: 'failed', error: message });
      throw new Error(message);
    }
  }

  /**
   * 派发前披露:用与执行相同的口径算出生效超时、输出上限和解析后的参数。
   * 这里只算不跑:{promptFile} 只给出将来会用的路径,不提前写文件。
   */
  private describeEnvironment(entry: HarnessEntry, runId: string, cwd: string, prompt = ''): HarnessEnvironment {
    const timeoutMs = effectiveTimeoutMs(entry, this.deps.timeoutMs());
    const maxOutputBytes = effectiveMaxOutputBytes(entry, this.deps.maxOutputBytes());
    const promptFile = entry.args.some((a) => a.includes('{promptFile}')) ? path.join(this.deps.logDir, `${runId}-prompt.txt`) : '';
    return {
      command: entry.command,
      args: resolveHarnessArgs(entry.args, { runId, projectRoot: cwd, promptFile, prompt }),
      cwd,
      envAllow: [...entry.envAllow],
      timeoutMs,
      maxOutputBytes,
      note: HARNESS_ENVIRONMENT_NOTE,
    };
  }

  /**
   * 认知通道是同步结果:调用方直接拿到最终状态。
   * (CLI 通道是长跑,靠事件与状态查询收尾。)
   */
  private async requestCognition(prompt: string, input: HarnessRequestInput): Promise<HarnessRun> {
    const run: HarnessRun = {
      id: newId('h'),
      harnessId: 'cognition',
      channel: 'cognition',
      status: 'running',
      projectId: input.projectId,
      todoId: input.todoId,
      proposalId: input.proposalId,
      prompt,
      createdAt: this.deps.now(),
      requestedBy: input.requestedBy,
      rev: 1,
    };
    if (input.selfReview === true) run.selfReviewed = true;
    await this.ledger.create(run);
    await this.guardStart(run);
    await this.ledger.begin(run);
    await this.cognition.execute(run);
    return { ...run };
  }

  /** 后台执行;通道内部的失败也要落到账本,不能只留一个未处理的 rejection。 */
  private dispatch(run: HarnessRun, entry?: HarnessEntry): void {
    void this.channel(run.channel)
      .execute(run, entry)
      .catch(async (error) => {
        await this.ledger.finish(run, { status: 'failed', error: error instanceof Error ? error.message : String(error) });
      });
  }

  /** 人类批准一条待审运行并启动它。expectedRev 是面板渲染时看到的修订号,过期即拒。 */
  async approve(id: string, actor: 'human', expectedRev?: number): Promise<HarnessRun> {
    if (actor !== 'human') throw humanOnly('只有人类可以批准 Harness 运行');
    const pending = this.ledger.get(id);
    const entry = this.deps.entries().find((e) => e.id === pending.harnessId);
    if (!entry) throw new Error('该 Harness 已从白名单移除,无法执行');
    if (entry.id !== 'cognition' && !(await resolveCommand(entry.command))) {
      throw new Error(`Harness 命令找不到:${entry.command}。请检查 command 是否正确,或它是否在 PATH 上`);
    }
    // 披露与执行必须一致:待审期间条目或全局参数被改过,就不能拿旧披露去批准。
    if (pending.environment) {
      const now = this.describeEnvironment(entry, pending.id, pending.environment.cwd ?? '', pending.prompt);
      const changed: string[] = [];
      if (now.command !== pending.environment.command) changed.push('command');
      if (JSON.stringify(now.args) !== JSON.stringify(pending.environment.args)) changed.push('args');
      if (JSON.stringify(now.envAllow) !== JSON.stringify(pending.environment.envAllow)) changed.push('envAllow');
      if (now.timeoutMs !== pending.environment.timeoutMs) changed.push('timeoutMs');
      if (now.maxOutputBytes !== pending.environment.maxOutputBytes) changed.push('maxOutputBytes');
      if (changed.length) {
        const message = `Harness 配置或全局参数在待审期间被修改(${changed.join('、')}),与批准时的披露不一致;请重新发起`;
        await this.ledger.finish(pending, { status: 'failed', error: message });
        throw new Error(message);
      }
    }
    const run = await this.ledger.approve(id, expectedRev);
    this.dispatch(run, entry);
    return { ...run };
  }

  async deny(id: string, actor: 'human'): Promise<HarnessRun> {
    if (actor !== 'human') throw humanOnly('只有人类可以拒绝 Harness 运行');
    const run = this.ledger.get(id);
    if (run.status !== 'pending-approval') throw new Error(`运行不在待审批状态:${run.status}`);
    await this.ledger.finish(run, { status: 'cancelled', error: '被人类拒绝' });
    return { ...run };
  }

  async cancel(id: string): Promise<HarnessRun> {
    const run = this.ledger.get(id);
    if (run.status === 'pending-approval') {
      await this.ledger.finish(run, { status: 'cancelled', error: '已取消(未执行)' });
      return { ...run };
    }
    if (run.status === 'running') {
      run.cancelRequested = true;
      const willFinish = await this.channel(run.channel).cancel(run);
      if (!willFinish) await this.ledger.finish(run, { status: 'cancelled', error: '已取消' });
      return { ...run };
    }
    throw new Error(`只有待审批或运行中的委派可以取消(当前 ${run.status})`);
  }

  /** 宿主重启后调用:把上次 in-flight 的记录标成 interrupted。 */
  async resumeInterrupted(): Promise<number> {
    await this.ledger.ensureLoaded();
    return this.ledger.interruptRunning('宿主重启,运行中断');
  }

  /** World 停止时:先把运行中的记录标成 interrupted,再杀掉子进程(晚到的 close 不改写终态)。 */
  async shutdown(): Promise<void> {
    this.stopLeaseSweep();
    await this.ledger.interruptRunning('宿主停止,运行中断');
    this.cli.dispose();
  }
}
