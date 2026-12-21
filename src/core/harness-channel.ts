/**
 * Harness 执行通道:只负责「怎么跑」,不持有状态机。
 *
 * 两条通道实现同一接口:
 * - cli:人类白名单里的外部命令。spawn 不套 shell、cwd 钉在纳管目录内、环境变量按白名单过滤、
 *   有超时与输出上限、可取消;租约到期由 sweep 兜底。
 * - cognition:宿主提供的 host.cognition(可选),不启动子进程。
 *
 * 通道把结局交给 HarnessLedger.finish();终态守卫保证晚到的结果不能改写已判定的状态。
 */
import { spawn, type ChildProcess } from 'node:child_process';
import { promises as fs } from 'node:fs';
import path from 'node:path';
import type { CognitionHost } from 'cortico/core/types.ts';
import type { HarnessEntryConfig } from './config.ts';
import type { HarnessLedger, HarnessRun } from './harness-ledger.ts';

const TAIL = 4000;
const PLACEHOLDER = /\{(promptFile|projectRoot|runId|prompt)\}/g;

/**
 * 派发前披露里的固定说明:cwd 只是进程起点,不是权限边界。
 * 写进运行记录,提醒读者别把「cwd 在纳管目录内」误读成「只能在那里活动」。
 */
export const HARNESS_ENVIRONMENT_NOTE = '权限取决于被委派 harness 自身的运行环境;cwd 只是起点,不代表它只能在该目录活动';

/** 参数模板里四个占位符的解析结果。 */
export interface HarnessArgVars {
  runId: string;
  projectRoot: string;
  promptFile: string;
  /** 提示词正文:给「把提示词当参数」的 CLI 用(如 gemini -p <提示词>)。 */
  prompt: string;
}

/** 把白名单条目的参数模板解析成实际参数;执行与派发前披露共用这一份实现。 */
export function resolveHarnessArgs(args: readonly string[], vars: HarnessArgVars): string[] {
  return args.map((arg) =>
    arg
      .replace(/\{runId\}/g, vars.runId)
      .replace(/\{projectRoot\}/g, vars.projectRoot)
      .replace(/\{promptFile\}/g, vars.promptFile)
      .replace(/\{prompt\}/g, vars.prompt),
  );
}

/** 生效超时:条目单独配置优先,否则用全局默认。披露与执行共用。 */
export function effectiveTimeoutMs(entry: HarnessEntryConfig, fallback: number): number {
  return entry.timeoutMs > 0 ? entry.timeoutMs : fallback;
}

/** 生效输出上限:条目上限不能超过全局上限。披露与执行共用。 */
export function effectiveMaxOutputBytes(entry: HarnessEntryConfig, fallback: number): number {
  return Math.min(entry.maxOutputBytes > 0 ? entry.maxOutputBytes : fallback, fallback);
}

/** 一条执行通道:两条通道真正共享的只有这两个接缝。 */
export interface HarnessChannel {
  /** 执行一条已进入 running 的运行;entry 只有 cli 通道需要。 */
  execute(run: HarnessRun, entry?: HarnessEntryConfig): Promise<void>;
  /** 请求取消;返回 true 表示有执行者会在收尾时写终态,false 表示需要调用方直接判终态。 */
  cancel(run: HarnessRun): Promise<boolean>;
}

/** 校验白名单条目的参数模板,在排队之前就失败。 */
export function validateEntryTemplate(entry: HarnessEntryConfig): void {
  if (!entry.command || /[\r\n\u0000]/.test(entry.command)) throw new Error(`Harness ${entry.id} 的 command 非法`);
  for (const arg of entry.args) {
    const stripped = arg.replace(PLACEHOLDER, '');
    // 只拦「像占位符」的命名花括号;`{}` 或代码里的对象字面量是合法参数内容。
    if (/\{[A-Za-z][A-Za-z0-9_-]*\}/.test(stripped)) throw new Error(`Harness ${entry.id} 的参数含未知占位符:${arg}`);
  }
}

// ---------------------------------------------------------------------------
// CLI 通道
// ---------------------------------------------------------------------------

export interface CliChannelDeps {
  ledger: HarnessLedger;
  logDir: string;
  timeoutMs: () => number;
  maxOutputBytes: () => number;
  secret: (name: string) => string;
}

interface OutputBuffer {
  append(chunk: Buffer, which: 'out' | 'err'): void;
  combined(): string;
}

/** 按字节上限攒 stdout / stderr;超出部分标为截断。 */
function createOutputBuffer(cap: number): OutputBuffer {
  let stdout = '';
  let stderr = '';
  let size = 0;
  let truncated = false;
  return {
    append(chunk, which) {
      if (size >= cap) {
        truncated = true;
        return;
      }
      const slice = chunk.subarray(0, cap - size);
      size += slice.length;
      if (slice.length < chunk.length) truncated = true;
      if (which === 'out') stdout += slice.toString('utf8');
      else stderr += slice.toString('utf8');
    },
    combined() {
      return [
        stdout ? `--- stdout ---\n${stdout}` : '',
        stderr ? `--- stderr ---\n${stderr}` : '',
        truncated ? `--- 输出已截断(上限 ${cap} 字节) ---` : '',
      ]
        .filter(Boolean)
        .join('\n');
    },
  };
}

export class CliChannel implements HarnessChannel {
  private readonly deps: CliChannelDeps;
  private readonly children = new Map<string, ChildProcess>();
  private readonly closing = new Map<string, Promise<void>>();

  constructor(deps: CliChannelDeps) {
    this.deps = deps;
  }

  async execute(run: HarnessRun, entry?: HarnessEntryConfig): Promise<void> {
    const ledger = this.deps.ledger;
    if (!entry) {
      await ledger.finish(run, { status: 'failed', error: '该 Harness 已从白名单移除,无法执行' });
      return;
    }
    const cwd = run.cwd;
    if (!cwd) {
      await ledger.finish(run, { status: 'failed', error: '没有可用的工作目录' });
      return;
    }
    // 已被取消/判终的运行不再占租约、不写 prompt 文件。
    if (run.status !== 'running' || run.cancelRequested) return;
    const timeout = effectiveTimeoutMs(entry, this.deps.timeoutMs());
    // 租约 = 超时 + 宽限;即使取消逻辑失灵,到期也会被 sweep 强制终止。
    await ledger.lease(run, new Date(Date.now() + timeout + 60000).toISOString());
    const cap = effectiveMaxOutputBytes(entry, this.deps.maxOutputBytes());
    const buffer = createOutputBuffer(cap);

    const args = await this.buildArgs(run, entry);
    // 启动前的 await 期间可能已被取消/拒绝;这时不许再 spawn。
    if (run.status !== 'running' || run.cancelRequested) return;
    const env = this.buildEnv(entry, run);
    let child: ChildProcess;
    try {
      child = spawn(entry.command, args, {
        shell: false,
        cwd,
        env,
        windowsHide: true,
        stdio: ['pipe', 'pipe', 'pipe'],
      });
    } catch (error) {
      await ledger.finish(run, { status: 'failed', error: `无法启动:${error instanceof Error ? error.message : String(error)}` });
      return;
    }
    this.children.set(run.id, child);
    // 结果先在局部变量里攒齐,到 finish() 一次性写入;终态判定之后不再改共享记录。
    let exitCode: number | null = null;
    let timedOut = false;
    let spawnError: string | undefined;
    child.stdout?.on('data', (chunk: Buffer) => buffer.append(chunk, 'out'));
    child.stderr?.on('data', (chunk: Buffer) => buffer.append(chunk, 'err'));
    child.on('error', (error) => {
      spawnError = `子进程错误:${error.message}`;
    });
    const timer = setTimeout(() => {
      timedOut = true;
      this.kill(child);
    }, timeout);
    const closed = new Promise<void>((resolve) => {
      child.on('close', (code) => {
        clearTimeout(timer);
        this.children.delete(run.id);
        this.closing.delete(run.id);
        exitCode = code;
        resolve();
      });
    });
    this.closing.set(run.id, closed);
    child.stdin?.on('error', () => {});
    if (entry.stdinPrompt) child.stdin?.end(run.prompt);
    else child.stdin?.end();
    await closed;

    const combined = buffer.combined();
    const outputTail = combined.slice(-TAIL);
    const outputFile = await this.writeLog(run, entry, cwd, exitCode, timedOut, combined);
    const outcome = this.outcomeOf(run, exitCode, timedOut, spawnError, timeout);
    await ledger.finish(run, { ...outcome, outputTail, outputFile, timedOut });
  }

  /** 完整输出写进日志文件,失败不影响运行结果。 */
  private async writeLog(run: HarnessRun, entry: HarnessEntryConfig, cwd: string, exitCode: number | null, timedOut: boolean, combined: string): Promise<string | undefined> {
    try {
      await fs.mkdir(this.deps.logDir, { recursive: true });
      const file = path.join(this.deps.logDir, `${run.id}.log`);
      const header = [
        `# harness ${entry.id} (${entry.command})`,
        `# cwd ${cwd}`,
        `# started ${run.startedAt}`,
        `# exit ${exitCode ?? 'null'}${timedOut ? ' (timeout)' : ''}${run.cancelRequested ? ' (cancelled)' : ''}`,
        '',
      ].join('\n');
      await fs.writeFile(file, `${header}${combined}\n`, 'utf8');
      return file;
    } catch {
      return undefined;
    }
  }

  /** 终态与原因:状态先看取消,原因先看超时(与原来的判定顺序一致)。 */
  private outcomeOf(run: HarnessRun, exitCode: number | null, timedOut: boolean, spawnError: string | undefined, timeout: number): { status: 'succeeded' | 'failed' | 'cancelled'; exitCode?: number; error?: string } {
    const status = run.cancelRequested ? 'cancelled' : timedOut ? 'failed' : exitCode === 0 ? 'succeeded' : 'failed';
    const error = timedOut
      ? `超时(${timeout}ms)已终止`
      : run.cancelRequested
        ? '已取消'
        : exitCode === 0
          ? undefined
          : `退出码 ${exitCode ?? 'null'}${spawnError ? `:${spawnError}` : ''}`;
    return { status, exitCode: exitCode ?? undefined, error };
  }

  async cancel(run: HarnessRun): Promise<boolean> {
    const child = this.children.get(run.id);
    if (!child) return false;
    this.kill(child);
    const closed = this.closing.get(run.id);
    if (closed) await Promise.race([closed, new Promise((r) => setTimeout(r, 5000))]);
    return true;
  }

  dispose(): void {
    for (const child of this.children.values()) this.kill(child);
    this.children.clear();
  }

  private async buildArgs(run: HarnessRun, entry: HarnessEntryConfig): Promise<string[]> {
    let promptFile = '';
    if (entry.args.some((a) => a.includes('{promptFile}'))) {
      await fs.mkdir(this.deps.logDir, { recursive: true });
      promptFile = path.join(this.deps.logDir, `${run.id}-prompt.txt`);
      await fs.writeFile(promptFile, run.prompt, 'utf8');
    }
    return resolveHarnessArgs(entry.args, { runId: run.id, projectRoot: run.cwd ?? '', promptFile, prompt: run.prompt });
  }

  private buildEnv(entry: HarnessEntryConfig, run: HarnessRun): NodeJS.ProcessEnv {
    const base = ['PATH', 'Path', 'PATHEXT', 'SystemRoot', 'SYSTEMROOT', 'WINDIR', 'TEMP', 'TMP', 'HOME', 'USERPROFILE', 'LANG', 'LC_ALL'];
    const env: NodeJS.ProcessEnv = {};
    for (const name of base) {
      const value = process.env[name];
      if (value !== undefined) env[name] = value;
    }
    for (const name of entry.envAllow) {
      if (!/^[A-Za-z_][A-Za-z0-9_]*$/.test(name)) continue;
      const fromProcess = process.env[name];
      if (fromProcess !== undefined) env[name] = fromProcess;
      else {
        try {
          const value = this.deps.secret(name);
          if (value) env[name] = value;
        } catch {
          // 部署里没有这个密钥,不传。
        }
      }
    }
    env.PROJECT_HUB_RUN_ID = run.id;
    if (run.cwd) env.PROJECT_HUB_PROJECT_ROOT = run.cwd;
    return env;
  }

  private kill(child: ChildProcess): void {
    const pid = child.pid;
    if (!pid) return;
    if (process.platform === 'win32') {
      // Windows 上 child.kill() 只结束直接子进程;固定参数的 taskkill 连进程树一起收。
      try {
        const killer = spawn('taskkill', ['/pid', String(pid), '/T', '/F'], { windowsHide: true, stdio: 'ignore' });
        killer.on('error', () => {
          // taskkill 不可用时退回直接结束子进程;进程树兜底交给租约 sweep。
          try {
            child.kill();
          } catch {
            // 已经退出。
          }
        });
      } catch {
        try {
          child.kill();
        } catch {
          // 已经退出。
        }
      }
    } else {
      try {
        child.kill('SIGKILL');
      } catch {
        // 已经退出。
      }
    }
  }
}

// ---------------------------------------------------------------------------
// 认知通道
// ---------------------------------------------------------------------------

export interface CognitionChannelDeps {
  ledger: HarnessLedger;
  host: () => CognitionHost | undefined;
}

/**
 * 认知通道:进程内的 host.cognition 调用。
 * 没有子进程可回收,所以不设租约(租约是给可能脱离逻辑继续跑的进程树的兜底);
 * 挂起的调用在宿主停止时由账本统一标 interrupted。
 */
export class CognitionChannel implements HarnessChannel {
  private readonly deps: CognitionChannelDeps;

  constructor(deps: CognitionChannelDeps) {
    this.deps = deps;
  }

  available(): boolean {
    return !!this.deps.host();
  }

  async execute(run: HarnessRun): Promise<void> {
    const host = this.deps.host();
    if (!host) {
      await this.deps.ledger.finish(run, { status: 'failed', error: '当前部署没有 host.cognition 通道;请改用外部 CLI Harness' });
      return;
    }
    try {
      const result = await host.request({ brief: run.prompt });
      if ('text' in result) {
        await this.deps.ledger.finish(run, { status: 'succeeded', outputTail: result.text.slice(-TAIL) });
      } else {
        await this.deps.ledger.finish(run, { status: 'failed', error: result.error });
      }
    } catch (error) {
      await this.deps.ledger.finish(run, { status: 'failed', error: error instanceof Error ? error.message : String(error) });
    }
  }

  /** host.request 没有中止接口:取消由账本直接判终态,晚到的结果被守卫拒绝。 */
  async cancel(): Promise<boolean> {
    return false;
  }
}
