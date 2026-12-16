/**
 * Agent Harness 委派。
 *
 * 两条通道:
 * - cli:人类白名单里的外部命令。spawn 不套 shell、cwd 钉在纳管目录内、环境变量按白名单过滤、
 *   有超时与输出上限、可取消;默认还要人类在面板里批准。
 * - cognition:宿主提供的 host.cognition(可选),不启动子进程。
 *
 * 运行记录持久化到 runs.json;宿主重启时 in-flight 记录标为 interrupted,不留下假运行。
 */
import { spawn, type ChildProcess } from 'node:child_process';
import { promises as fs } from 'node:fs';
import path from 'node:path';
import type { CognitionHost } from 'cortico/core/types.ts';
import { newId } from './model.ts';

export interface HarnessEntry {
  id: string;
  label: string;
  command: string;
  args: string[];
  cwd: 'project' | 'managed';
  timeoutMs: number;
  maxOutputBytes: number;
  envAllow: string[];
  stdinPrompt: boolean;
}

export type HarnessStatus =
  | 'pending-approval'
  | 'running'
  | 'succeeded'
  | 'failed'
  | 'cancelled'
  | 'interrupted';

export interface HarnessRun {
  id: string;
  harnessId: string;
  channel: 'cli' | 'cognition';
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

export interface HarnessRequestInput {
  harnessId: string;
  prompt: string;
  projectId?: string;
  projectRoot?: string;
  todoId?: string;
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
  now: () => string;
}

const MAX_RUNS = 200;
const MAX_PROMPT = 20000;
const TAIL = 4000;
const PLACEHOLDER = /\{(promptFile|projectRoot|runId)\}/g;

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

export class HarnessRunner {
  private readonly deps: HarnessDeps;
  private runs: HarnessRun[] = [];
  private readonly children = new Map<string, ChildProcess>();
  private readonly closing = new Map<string, Promise<void>>();
  private loaded = false;

  constructor(deps: HarnessDeps) {
    this.deps = deps;
  }

  async load(): Promise<void> {
    try {
      const raw: unknown = JSON.parse(await fs.readFile(this.deps.runsFile, 'utf8'));
      this.runs = Array.isArray(raw)
        ? raw.filter(isRun).map((run) => ({ ...run, rev: Number.isFinite(run.rev) ? run.rev : 0 }))
        : [];
    } catch {
      this.runs = [];
    }
    this.loaded = true;
  }

  /** 状态修订号 +1;审批栅栏靠它判断「这条审批是不是已经过期」。 */
  private bump(run: HarnessRun): void {
    run.rev = (Number.isFinite(run.rev) ? run.rev : 0) + 1;
  }

  private async save(): Promise<void> {
    const file = this.deps.runsFile;
    await fs.mkdir(path.dirname(file), { recursive: true });
    const tmp = `${file}.tmp-${process.pid}-${Date.now().toString(36)}`;
    await fs.writeFile(tmp, JSON.stringify(this.runs.slice(-MAX_RUNS), null, 2), 'utf8');
    await fs.rename(tmp, file);
  }

  private get(id: string): HarnessRun {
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

  status(id?: string): HarnessRun | HarnessRun[] {
    this.sweep();
    if (id) return { ...this.get(id) };
    return this.recent();
  }

  /** 租约过期的运行强制终止;每次查询状态时顺手做,不需要额外定时器。 */
  private sweep(): void {
    const now = Date.now();
    for (const run of this.runs) {
      if (run.status !== 'running' || !run.leaseUntil) continue;
      if (Date.parse(run.leaseUntil) > now) continue;
      const child = this.children.get(run.id);
      if (child) this.kill(child);
      run.cancelRequested = true;
      void this.finish(run, 'failed', undefined, '租约到期,已强制终止');
    }
  }

  /** 校验白名单条目的参数模板,在排队之前就失败。 */
  private validateTemplate(entry: HarnessEntry): void {
    if (!entry.command || /[\r\n\u0000]/.test(entry.command)) throw new Error(`Harness ${entry.id} 的 command 非法`);
    for (const arg of entry.args) {
      const stripped = arg.replace(PLACEHOLDER, '');
      // 只拦「像占位符」的命名花括号;`{}` 或代码里的对象字面量是合法参数内容。
      if (/\{[A-Za-z][A-Za-z0-9_-]*\}/.test(stripped)) throw new Error(`Harness ${entry.id} 的参数含未知占位符:${arg}`);
    }
  }

  async request(input: HarnessRequestInput): Promise<HarnessRun> {
    if (!this.loaded) await this.load();
    const prompt = typeof input.prompt === 'string' ? input.prompt.trim() : '';
    if (!prompt) throw new Error('prompt 不能为空');
    if (prompt.length > MAX_PROMPT) throw new Error(`prompt 超过 ${MAX_PROMPT} 字符上限`);
    if (input.harnessId === 'cognition') return this.requestCognition(prompt, input);
    const entry = this.deps.entries().find((e) => e.id === input.harnessId);
    if (!entry) {
      const ids = this.deps.entries().map((e) => e.id);
      throw new Error(`Harness 不在白名单:${input.harnessId}。可用:${ids.length ? ids.join(', ') : '(空,需人类在面板配置)'}`);
    }
    this.validateTemplate(entry);
    const cwd = await this.deps.resolveCwd(entry.cwd === 'project' ? input.projectRoot : undefined);
    const run: HarnessRun = {
      id: newId('h'),
      harnessId: entry.id,
      channel: 'cli',
      status: this.deps.requireApproval() ? 'pending-approval' : 'running',
      projectId: input.projectId,
      todoId: input.todoId,
      prompt,
      cwd,
      createdAt: this.deps.now(),
      requestedBy: input.requestedBy,
      rev: 1,
    };
    this.runs.push(run);
    await this.save();
    this.deps.emit(run);
    if (run.status === 'running') {
      void this.execute(run, entry).catch(async (error) => {
        await this.finish(run, 'failed', undefined, error instanceof Error ? error.message : String(error));
      });
    }
    return { ...run };
  }

  private async requestCognition(prompt: string, input: HarnessRequestInput): Promise<HarnessRun> {
    const host = this.deps.cognition();
    if (!host) throw new Error('当前部署没有 host.cognition 通道;请改用外部 CLI Harness');
    const run: HarnessRun = {
      id: newId('h'),
      harnessId: 'cognition',
      channel: 'cognition',
      status: 'running',
      projectId: input.projectId,
      todoId: input.todoId,
      prompt,
      createdAt: this.deps.now(),
      startedAt: this.deps.now(),
      requestedBy: input.requestedBy,
      rev: 1,
    };
    this.runs.push(run);
    await this.save();
    this.deps.emit(run);
    try {
      const result = await host.request({ brief: prompt });
      if ('text' in result) {
        run.status = 'succeeded';
        run.outputTail = result.text.slice(-TAIL);
      } else {
        run.status = 'failed';
        run.error = result.error;
      }
    } catch (error) {
      run.status = 'failed';
      run.error = error instanceof Error ? error.message : String(error);
    }
    run.endedAt = this.deps.now();
    await this.save().catch(() => {});
    this.deps.emit(run);
    return { ...run };
  }

  /** 人类批准一条待审运行并启动它。expectedRev 是面板渲染时看到的修订号,过期即拒。 */
  async approve(id: string, actor: 'human', expectedRev?: number): Promise<HarnessRun> {
    if (actor !== 'human') throw new Error('只有人类可以批准 Harness 运行');
    const run = this.get(id);
    if (expectedRev !== undefined && expectedRev !== run.rev) {
      throw new Error(`[STALE_APPROVAL] 这条审批已过期(期望 rev ${expectedRev},当前 ${run.rev});请刷新面板后再试`);
    }
    if (run.status !== 'pending-approval') throw new Error(`运行不在待审批状态:${run.status}`);
    const entry = this.deps.entries().find((e) => e.id === run.harnessId);
    if (!entry) throw new Error('该 Harness 已从白名单移除,无法执行');
    run.approvedBy = 'human';
    run.approvedAt = this.deps.now();
    void this.execute(run, entry).catch(async (error) => {
      await this.finish(run, 'failed', undefined, error instanceof Error ? error.message : String(error));
    });
    return { ...run };
  }

  async deny(id: string, actor: 'human'): Promise<HarnessRun> {
    if (actor !== 'human') throw new Error('只有人类可以拒绝 Harness 运行');
    const run = this.get(id);
    if (run.status !== 'pending-approval') throw new Error(`运行不在待审批状态:${run.status}`);
    await this.finish(run, 'cancelled', undefined, '被人类拒绝');
    return { ...run };
  }

  async cancel(id: string): Promise<HarnessRun> {
    const run = this.get(id);
    if (run.status === 'pending-approval') {
      await this.finish(run, 'cancelled', undefined, '已取消(未执行)');
      return { ...run };
    }
    if (run.status === 'running') {
      run.cancelRequested = true;
      const child = this.children.get(id);
      if (child) {
        this.kill(child);
        const closed = this.closing.get(id);
        if (closed) await Promise.race([closed, new Promise((r) => setTimeout(r, 5000))]);
      } else await this.finish(run, 'cancelled', undefined, '已取消');
      return { ...run };
    }
    throw new Error(`只有待审批或运行中的委派可以取消(当前 ${run.status})`);
  }

  /** 宿主重启后调用:把上次 in-flight 的记录标成 interrupted。 */
  async resumeInterrupted(): Promise<number> {
    if (!this.loaded) await this.load();
    let count = 0;
    for (const run of this.runs) {
      if (run.status === 'running') {
        run.status = 'interrupted';
        run.endedAt = this.deps.now();
        run.error = '宿主重启,运行中断';
        count += 1;
      }
    }
    if (count) await this.save().catch(() => {});
    return count;
  }

  /** World 停止时:杀掉子进程,把运行中的记录标成 interrupted。 */
  async shutdown(): Promise<void> {
    for (const [id, child] of this.children) {
      const run = this.runs.find((r) => r.id === id);
      if (run && run.status === 'running') {
        run.cancelRequested = true;
        run.status = 'interrupted';
        run.endedAt = this.deps.now();
        run.error = '宿主停止,运行中断';
      }
      this.kill(child);
    }
    this.children.clear();
    await this.save().catch(() => {});
  }

  private async execute(run: HarnessRun, entry: HarnessEntry): Promise<void> {
    run.status = 'running';
    run.startedAt = this.deps.now();
    run.attempt = (run.attempt ?? 0) + 1;
    this.bump(run);
    await this.save().catch(() => {});
    this.deps.emit(run);

    const cwd = run.cwd;
    if (!cwd) {
      await this.finish(run, 'failed', undefined, '没有可用的工作目录');
      return;
    }
    const timeout = entry.timeoutMs > 0 ? entry.timeoutMs : this.deps.timeoutMs();
    // 租约 = 超时 + 宽限;即使取消逻辑失灵,到期也会被 sweep 强制终止。
    run.leaseUntil = new Date(Date.now() + timeout + 60000).toISOString();
    const cap = Math.min(entry.maxOutputBytes > 0 ? entry.maxOutputBytes : this.deps.maxOutputBytes(), this.deps.maxOutputBytes());
    let stdout = '';
    let stderr = '';
    let size = 0;
    let truncated = false;
    const append = (chunk: Buffer, which: 'out' | 'err'): void => {
      if (size >= cap) {
        truncated = true;
        return;
      }
      const room = cap - size;
      const slice = chunk.subarray(0, room);
      size += slice.length;
      if (slice.length < chunk.length) truncated = true;
      if (which === 'out') stdout += slice.toString('utf8');
      else stderr += slice.toString('utf8');
    };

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
      await this.finish(run, 'failed', undefined, `无法启动:${error instanceof Error ? error.message : String(error)}`);
      return;
    }
    this.children.set(run.id, child);
    child.stdout?.on('data', (chunk: Buffer) => append(chunk, 'out'));
    child.stderr?.on('data', (chunk: Buffer) => append(chunk, 'err'));
    child.on('error', (error) => {
      run.error = `子进程错误:${error.message}`;
    });
    const timer = setTimeout(() => {
      run.timedOut = true;
      this.kill(child);
    }, timeout);
    const closed = new Promise<void>((resolve) => {
      child.on('close', (code) => {
        clearTimeout(timer);
        this.children.delete(run.id);
        this.closing.delete(run.id);
        run.exitCode = code;
        resolve();
      });
    });
    this.closing.set(run.id, closed);
    child.stdin?.on('error', () => {});
    if (entry.stdinPrompt) child.stdin?.end(run.prompt);
    else child.stdin?.end();
    await closed;

    const combined = [
      stdout ? `--- stdout ---\n${stdout}` : '',
      stderr ? `--- stderr ---\n${stderr}` : '',
      truncated ? `--- 输出已截断(上限 ${cap} 字节) ---` : '',
    ]
      .filter(Boolean)
      .join('\n');
    run.outputTail = combined.slice(-TAIL);
    try {
      await fs.mkdir(this.deps.logDir, { recursive: true });
      const file = path.join(this.deps.logDir, `${run.id}.log`);
      const header = [
        `# harness ${entry.id} (${entry.command})`,
        `# cwd ${cwd}`,
        `# started ${run.startedAt}`,
        `# exit ${run.exitCode ?? 'null'}${run.timedOut ? ' (timeout)' : ''}${run.cancelRequested ? ' (cancelled)' : ''}`,
        '',
      ].join('\n');
      await fs.writeFile(file, `${header}${combined}\n`, 'utf8');
      run.outputFile = file;
    } catch {
      run.outputFile = undefined;
    }
    const status: HarnessStatus = run.cancelRequested
      ? 'cancelled'
      : run.timedOut
        ? 'failed'
        : run.exitCode === 0
          ? 'succeeded'
          : 'failed';
    const reason = run.timedOut
      ? `超时(${timeout}ms)已终止`
      : run.cancelRequested
        ? '已取消'
        : run.exitCode === 0
          ? undefined
          : `退出码 ${run.exitCode ?? 'null'}${run.error ? `:${run.error}` : ''}`;
    await this.finish(run, status, run.exitCode ?? undefined, reason);
  }

  private async buildArgs(run: HarnessRun, entry: HarnessEntry): Promise<string[]> {
    let promptFile = '';
    if (entry.args.some((a) => a.includes('{promptFile}'))) {
      await fs.mkdir(this.deps.logDir, { recursive: true });
      promptFile = path.join(this.deps.logDir, `${run.id}-prompt.txt`);
      await fs.writeFile(promptFile, run.prompt, 'utf8');
    }
    return entry.args.map((arg) =>
      arg
        .replace(/\{runId\}/g, run.id)
        .replace(/\{projectRoot\}/g, run.cwd ?? '')
        .replace(/\{promptFile\}/g, promptFile),
    );
  }

  private buildEnv(entry: HarnessEntry, run: HarnessRun): NodeJS.ProcessEnv {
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
        killer.on('error', () => {});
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

  private async finish(run: HarnessRun, status: HarnessStatus, exitCode?: number, error?: string): Promise<void> {
    // 已是终态(例如租约 sweep 先判了 failed)就不再被 close 回调改写。
    if (['succeeded', 'failed', 'cancelled', 'interrupted'].includes(run.status) && run.endedAt) return;
    run.status = status;
    run.endedAt = this.deps.now();
    this.bump(run);
    if (exitCode !== undefined) run.exitCode = exitCode;
    if (error) run.error = error;
    await this.save().catch(() => {});
    this.deps.emit(run);
  }
}
