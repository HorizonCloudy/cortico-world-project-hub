/**
 * 文档监控:跟踪已登记文档的哈希,发现外部改动后回调。
 *
 * fs.watch 只作为「有东西变了」的触发器(递归监听纳管根),真正的判断靠去抖后的哈希扫描;
 * 定时扫描是 fs.watch 不可用或漏事件时的兜底。只读业务不在这里做:哈希读取与持久化由调用方注入,
 * 这样监控本身不绕过路径围栏。
 */
import { watch, type FSWatcher } from 'node:fs';

export interface TrackedDoc {
  projectId: string;
  projectName?: string;
  rootDir: string;
  /** 项目目录表;路径以 `@<dirId>/` 开头时按它寻址。旧调用方可省略。 */
  directories?: Array<{ id: string; path: string }>;
  path: string;
  lastHash?: string;
}

export type DocChangeKind = 'created' | 'modified' | 'deleted';

export interface DocChange {
  projectId: string;
  projectName?: string;
  path: string;
  kind: DocChangeKind;
  at: string;
}

export interface DocMonitorOptions {
  enabled: () => boolean;
  intervalSec: () => number;
  roots: () => string[];
  listTracked: () => Promise<TrackedDoc[]>;
  /** 读当前哈希;文件不存在返回 null;被拒止或不可读时抛错。 */
  hashDoc: (doc: TrackedDoc) => Promise<{ hash: string; size: number } | null>;
  /** 持久化新的哈希;hash 为 null 表示文件已不存在。 */
  onHash: (doc: TrackedDoc, hash: string | null) => Promise<void>;
  onChanged: (changes: DocChange[]) => void | Promise<void>;
  now: () => string;
  log: { warn: (message: string) => void };
}

const DEBOUNCE_MS = 800;

export class DocMonitor {
  private readonly opts: DocMonitorOptions;
  private watchers: FSWatcher[] = [];
  private timer?: ReturnType<typeof setInterval>;
  private debounce?: ReturnType<typeof setTimeout>;
  private scanning = false;
  private wanted = false;
  private started = false;
  private stopped = false;
  private readonly hashes = new Map<string, string>();
  private readonly deleted = new Set<string>();

  constructor(opts: DocMonitorOptions) {
    this.opts = opts;
  }

  private key(doc: TrackedDoc): string {
    return `${doc.projectId}\u0000${doc.path}`;
  }

  start(): void {
    if (this.started || this.stopped) return;
    this.started = true;
    for (const root of this.opts.roots()) {
      try {
        const watcher = watch(root, { recursive: true }, () => this.schedule());
        watcher.on('error', (error) => this.opts.log.warn(`文档监控出错(将依赖定时扫描):${String(error)}`));
        this.watchers.push(watcher);
      } catch (error) {
        this.opts.log.warn(`无法监听目录 ${root}(将依赖定时扫描):${String(error)}`);
      }
    }
    const sec = Math.max(5, Number(this.opts.intervalSec()) || 30);
    this.timer = setInterval(() => {
      void this.scan('interval');
    }, sec * 1000);
    this.timer.unref?.();
    void this.scan('start');
  }

  stop(): void {
    this.stopped = true;
    if (this.debounce) clearTimeout(this.debounce);
    this.debounce = undefined;
    if (this.timer) clearInterval(this.timer);
    this.timer = undefined;
    for (const watcher of this.watchers) {
      try {
        watcher.close();
      } catch {
        // 已关闭。
      }
    }
    this.watchers = [];
  }

  private schedule(): void {
    if (!this.started || this.stopped || this.debounce) return;
    this.debounce = setTimeout(() => {
      this.debounce = undefined;
      void this.scan('watch');
    }, DEBOUNCE_MS);
    this.debounce.unref?.();
  }

  /** 立即扫一次;重入时排队再扫一次。 */
  async scan(_reason: string): Promise<DocChange[]> {
    if (this.stopped) return [];
    if (this.scanning) {
      this.wanted = true;
      return [];
    }
    if (!this.opts.enabled()) return [];
    this.scanning = true;
    const changes: DocChange[] = [];
    try {
      const docs = await this.opts.listTracked();
      for (const doc of docs) {
        if (this.stopped) break;
        const key = this.key(doc);
        let current: { hash: string; size: number } | null;
        try {
          current = await this.opts.hashDoc(doc);
        } catch (error) {
          this.opts.log.warn(`无法检查文档 ${doc.path}:${error instanceof Error ? error.message : String(error)}`);
          continue;
        }
        if (current === null) {
          this.hashes.delete(key);
          if (doc.lastHash && !this.deleted.has(key)) {
            this.deleted.add(key);
            changes.push({ projectId: doc.projectId, projectName: doc.projectName, path: doc.path, kind: 'deleted', at: this.opts.now() });
            await this.opts.onHash(doc, null).catch(() => {});
          }
          continue;
        }
        const known = this.hashes.get(key) ?? doc.lastHash;
        const wasDeleted = this.deleted.delete(key);
        if (known !== current.hash || wasDeleted) {
          this.hashes.set(key, current.hash);
          if (known || wasDeleted) {
            changes.push({
              projectId: doc.projectId,
              projectName: doc.projectName,
              path: doc.path,
              kind: wasDeleted ? 'created' : 'modified',
              at: this.opts.now(),
            });
          }
          await this.opts.onHash(doc, current.hash).catch(() => {});
        }
      }
      if (changes.length) await this.opts.onChanged(changes);
    } catch (error) {
      this.opts.log.warn(`文档扫描失败:${error instanceof Error ? error.message : String(error)}`);
    } finally {
      this.scanning = false;
      if (this.wanted) {
        this.wanted = false;
        queueMicrotask(() => void this.scan('followup'));
      }
    }
    return changes;
  }
}
