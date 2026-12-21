/**
 * Harness 治理:白名单条目归一化、静态可用性探测(带缓存与周期扫描)、失败熔断、PATH 搜索。
 * 只做策略与状态;真正执行在 harness.ts 的通道里。
 */
import type { HarnessEntryConfig } from '../config.ts';
import { resolveCommand, type HarnessEntry } from './harness.ts';
import { isTerminalStatus, type HarnessRun } from './harness-ledger.ts';
import { cleanText } from './model.ts';

/** 一个 Harness(或 cognition 通道)的静态可用性。 */
export interface HarnessHealth {
  id: string;
  label: string;
  command: string;
  ok: boolean;
  resolved?: string;
  reason?: string;
}

/**
 * 自动搜索时认识的 Agent CLI(只查 PATH,不执行)。
 * 参数是本机实测过的无头调用(claude -p、codex exec、gemini -p、opencode run、dsh --profile headless);
 * stdin 表示该 CLI 能从 stdin 读提示词,否则用 {prompt} 把提示词当参数传。没装的那些登记后请在面板里核对参数。
 */
const KNOWN_HARNESS_COMMANDS: ReadonlyArray<{ command: string; label: string; args: string[]; stdin: boolean }> = [
  { command: 'claude', label: 'Claude Code', args: ['-p'], stdin: true },
  { command: 'codex', label: 'Codex CLI', args: ['exec'], stdin: true },
  { command: 'gemini', label: 'Gemini CLI', args: ['-p', '{prompt}'], stdin: false },
  { command: 'aider', label: 'Aider', args: ['--message', '{prompt}'], stdin: false },
  { command: 'opencode', label: 'OpenCode', args: ['run', '{prompt}'], stdin: false },
  { command: 'goose', label: 'Goose', args: [], stdin: true },
  { command: 'qwen', label: 'Qwen Code', args: ['-p', '{prompt}'], stdin: false },
  { command: 'cursor-agent', label: 'Cursor Agent', args: ['-p'], stdin: true },
  { command: 'copilot', label: 'GitHub Copilot CLI', args: ['-p'], stdin: true },
  { command: 'crush', label: 'Crush', args: [], stdin: true },
  { command: 'zcode', label: 'ZCode', args: [], stdin: true },
  { command: 'dsh', label: 'DeepSeek Harness', args: ['--profile', 'headless'], stdin: true },
  { command: 'deepseek', label: 'DeepSeek Harness', args: ['--profile', 'headless'], stdin: true },
];

/** 治理层从配置里读到的那部分。 */
export interface HarnessRegistryConfig {
  harnesses?: HarnessEntryConfig[];
  harnessMaxActive?: number;
  harnessHealthIntervalSec?: number;
}

export interface HarnessRegistryDeps {
  config(): HarnessRegistryConfig;
  log(message: string): void;
  /** 可用性变化时调用;由服务负责推事件。 */
  notify?(text: string): void;
  /** 宿主的 cognition 通道是否可用(探测时一并报告)。 */
  cognitionAvailable(): boolean;
  now?(): number;
}

export class HarnessRegistry {
  private healthSnapshot: { at: number; entries: HarnessHealth[] } | null = null;
  private healthTimer?: ReturnType<typeof setTimeout>;
  private readonly failures = new Map<string, { streak: number; until: number }>();

  constructor(private readonly deps: HarnessRegistryDeps) {}

  private now(): number {
    return (this.deps.now ?? Date.now)();
  }

  /** 白名单统一入口:从配置读出的条目都过一遍归一化;坏条目剔除并告警,不让整张白名单失效。 */
  entries(): HarnessEntry[] {
    const out: HarnessEntry[] = [];
    for (const raw of this.deps.config().harnesses ?? []) {
      try {
        out.push(this.normalize(raw));
      } catch (error) {
        this.deps.log(`忽略一个不合法的 Harness 条目:${error instanceof Error ? error.message : String(error)}`);
      }
    }
    return out;
  }

  /** 展示用的只读副本。 */
  list(): HarnessEntry[] {
    return this.entries();
  }

  normalize(raw: unknown): HarnessEntry {
    const o = (raw ?? {}) as Record<string, unknown>;
    const id = cleanText(o.id, 31, 'Harness id');
    if (!/^[a-z0-9][a-z0-9-]*$/.test(id)) throw new Error('Harness id 只能是小写字母、数字与连字符');
    if (id === 'cognition') throw new Error("'cognition' 是内置通道名,不能用作外部 Harness id");
    const command = cleanText(o.command, 300, 'command');
    if (/[\r\n]/.test(command)) throw new Error('command 不能含换行');
    const args = Array.isArray(o.args) ? o.args.map((a, i) => cleanText(a, 1000, `args[${i}]`, { allowEmpty: true })) : [];
    if (args.length > 50) throw new Error('args 最多 50 项');
    this.assertAllowed(id, command, args);
    const clamp = (value: unknown, max: number): number => {
      const n = Number(value);
      return Number.isFinite(n) && n >= 0 ? Math.min(Math.floor(n), max) : 0;
    };
    return {
      id,
      label: cleanText(o.label ?? id, 80, 'label'),
      command,
      args,
      cwd: o.cwd === 'managed' ? 'managed' : 'project',
      timeoutMs: clamp(o.timeoutMs, 3600000),
      maxOutputBytes: clamp(o.maxOutputBytes, 10485760),
      envAllow: Array.isArray(o.envAllow)
        ? o.envAllow.map(String).filter((n) => /^[A-Za-z_][A-Za-z0-9_]*$/.test(n)).slice(0, 30)
        : [],
      stdinPrompt: o.stdinPrompt !== false,
    };
  }

  /**
   * 禁止的 Harness(自我进化 World)。这是防误配,不是对抗性控制:改名目录、包装脚本、
   * `node -e` 都能绕过;真正的边界是人类白名单与被委派 Harness 自己的运行环境隔离。
   */
  private assertAllowed(id: string, command: string, args: string[]): void {
    if (/self[-_ ]?evolution/i.test(`${id} ${command} ${args.join(' ')}`)) {
      throw new Error('自我进化 World(cortico-world-self-evolution)绝对不用,不能配置为 Harness');
    }
  }

  /** AI 并发委派上限(待审 + 运行中);人类不受限。 */
  maxActive(): number {
    return Math.max(1, Number(this.deps.config().harnessMaxActive) || 8);
  }

  /** 熔断:冷却中直接拒绝,并说明还要等多久。 */
  checkBreaker(id: string): void {
    const breaker = this.failures.get(id);
    if (!breaker || breaker.until <= this.now()) return;
    const minutes = Math.max(1, Math.ceil((breaker.until - this.now()) / 60000));
    throw new Error(`Harness ${id} 最近连续失败 ${breaker.streak} 次,冷却中;约 ${minutes} 分钟后可再试。检查它的命令与依赖,或改用别的 Harness`);
  }

  /**
   * 熔断计数:连续 failed 达到 3 次就冷却 5 分钟;成功清零,取消/中断不算失败。
   * 只活在进程内:重启后重新计数。
   */
  noteOutcome(run: HarnessRun): void {
    if (!isTerminalStatus(run.status)) return;
    if (run.status === 'cancelled' || run.status === 'interrupted') return;
    if (run.status === 'succeeded') {
      this.failures.delete(run.harnessId);
      return;
    }
    const previous = this.failures.get(run.harnessId) ?? { streak: 0, until: 0 };
    const streak = previous.streak + 1;
    this.failures.set(run.harnessId, { streak, until: streak >= 3 ? this.now() + 5 * 60_000 : previous.until });
  }

  /** 探测全部 Harness 与 cognition 通道;只做静态检查,不执行任何命令。 */
  private async probe(): Promise<HarnessHealth[]> {
    const out: HarnessHealth[] = [];
    for (const entry of this.entries()) {
      const resolved = await resolveCommand(entry.command);
      out.push({ id: entry.id, label: entry.label, command: entry.command, ok: !!resolved, ...(resolved ? { resolved } : { reason: '命令找不到(PATH 上没有,或路径不存在)' }) });
    }
    const cognition = this.deps.cognitionAvailable();
    out.push({ id: 'cognition', label: '宿主认知通道', command: '(host)', ok: cognition, ...(cognition ? {} : { reason: '当前部署没有 host.cognition' }) });
    return out;
  }

  /** 健康度:默认用缓存(一个扫描周期内不重复探测),fresh 时重新探测。 */
  async health(opts?: { fresh?: boolean }): Promise<HarnessHealth[]> {
    const ttl = Math.max(5, Math.max(0, Number(this.deps.config().harnessHealthIntervalSec) || 0)) * 1000;
    if (!opts?.fresh && this.healthSnapshot && this.now() - this.healthSnapshot.at < ttl) return this.healthSnapshot.entries.map((entry) => ({ ...entry }));
    const entries = await this.probe();
    this.healthSnapshot = { at: this.now(), entries };
    return entries.map((entry) => ({ ...entry }));
  }

  /** 周期扫描:只在可用性变化时通知(第一次扫描只建立基线)。 */
  async sweep(): Promise<void> {
    const previous = new Map((this.healthSnapshot?.entries ?? []).map((entry) => [entry.id, entry.ok]));
    const entries = await this.health({ fresh: true });
    const changed = entries.filter((entry) => previous.has(entry.id) && previous.get(entry.id) !== entry.ok);
    if (!changed.length) return;
    const text = changed.map((entry) => `${entry.label}(${entry.id}):${entry.ok ? '恢复可用' : `不可用${entry.reason ? `,${entry.reason}` : ''}`}`).join(';');
    this.deps.notify?.(`Harness 可用性变化:${text}`);
  }

  /** 开始周期扫描;间隔每次重读配置,热改后下一轮自动跟上。 */
  start(): void {
    this.schedule();
  }

  stop(): void {
    if (this.healthTimer) {
      clearTimeout(this.healthTimer);
      this.healthTimer = undefined;
    }
  }

  private schedule(): void {
    this.stop();
    const sec = Math.max(0, Number(this.deps.config().harnessHealthIntervalSec) || 0);
    this.healthTimer = sec > 0
      ? setTimeout(() => {
          void this.sweep()
            .catch(() => {})
            .finally(() => this.schedule());
        }, sec * 1000)
      : undefined;
  }

  /**
   * 在 PATH 上找已知的 Agent CLI(只解析,不执行),排除已登记的命令。
   * 每个候选带它自己的无头调用参数与是否走 stdin。
   */
  async discover(): Promise<Array<{ id: string; label: string; command: string; resolved: string; args: string[]; stdinPrompt: boolean }>> {
    const existing = new Set(this.entries().flatMap((entry) => [entry.command.toLowerCase(), entry.id.toLowerCase()]));
    const out: Array<{ id: string; label: string; command: string; resolved: string; args: string[]; stdinPrompt: boolean }> = [];
    for (const item of KNOWN_HARNESS_COMMANDS) {
      if (existing.has(item.command.toLowerCase())) continue;
      const resolved = await resolveCommand(item.command);
      if (!resolved || existing.has(resolved.toLowerCase())) continue;
      out.push({ id: item.command, label: item.label, command: item.command, resolved, args: [...item.args], stdinPrompt: item.stdin });
    }
    return out;
  }
}
