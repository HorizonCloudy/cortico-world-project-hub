/**
 * 经验卡的向量检索:本地(Ollama)或云(OpenAI 兼容)嵌入,带磁盘缓存。
 *
 * - 只有配置打开时才发请求;失败就冷却 60 秒并退回词法排序，绝不让提示注入因此失败。
 * - 向量按「模型 + 内容摘要」缓存:换模型不会串味,同内容的卡只算一次。
 * - 不做任何静默下载:模型由使用者在 Ollama 或服务商那边准备好。
 */
import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { writeJsonAtomic } from './persist.ts';

export type EmbeddingBackend = 'off' | 'ollama' | 'api';

export interface EmbeddingConfig {
  backend: EmbeddingBackend;
  model: string;
  /** ollama:服务根地址;api:到 /v1 为止。 */
  endpoint: string;
  /** api 后端用的密钥名(值从部署环境读)。 */
  secretName: string;
  timeoutMs: number;
}

export interface EmbeddingDeps {
  config(): EmbeddingConfig;
  dataDir: string;
  secret(name: string): string;
  warn(message: string): void;
  fetchImpl?: typeof fetch;
  now?: () => number;
}

const CACHE_FILE = 'embeddings.json';
const CACHE_MAX = 2000;
const COOLDOWN_MS = 60_000;

export class EmbeddingClient {
  private failedUntil = 0;

  constructor(private readonly deps: EmbeddingDeps) {}

  available(): boolean {
    return this.deps.config().backend !== 'off';
  }

  /** 文本 → 向量。失败返回 undefined(调用方退回词法排序),并在冷却期内不再尝试。 */
  async embed(texts: string[]): Promise<number[][] | undefined> {
    const cfg = this.deps.config();
    if (cfg.backend === 'off' || !texts.length) return undefined;
    const now = (this.deps.now ?? Date.now)();
    if (now < this.failedUntil) return undefined;
    const fetchImpl = this.deps.fetchImpl ?? fetch;
    try {
      const base = cfg.endpoint.replace(/\/+$/, '');
      const url = cfg.backend === 'ollama' ? `${base}/api/embed` : `${base}/embeddings`;
      const headers: Record<string, string> = { 'content-type': 'application/json' };
      if (cfg.backend === 'api') {
        const key = this.deps.secret(cfg.secretName);
        if (!key) throw new Error(`缺少密钥:${cfg.secretName}`);
        headers.authorization = `Bearer ${key}`;
      }
      const response = await fetchImpl(url, {
        method: 'POST',
        headers,
        body: JSON.stringify({ model: cfg.model, input: texts }),
        signal: AbortSignal.timeout(cfg.timeoutMs),
      });
      if (!response.ok) {
        const detail = await response.text().catch(() => '');
        throw new Error(`${response.status} ${detail}`.trim().slice(0, 200));
      }
      const data = (await response.json()) as { embeddings?: unknown; data?: Array<{ embedding?: unknown }> };
      const vectors = cfg.backend === 'ollama' ? data.embeddings : data.data?.map((item) => item.embedding);
      if (!Array.isArray(vectors) || vectors.length !== texts.length || vectors.some((v) => !Array.isArray(v) || !v.every((x) => typeof x === 'number'))) {
        throw new Error('嵌入服务返回的向量格式不对');
      }
      return vectors as number[][];
    } catch (error) {
      this.failedUntil = (this.deps.now ?? Date.now)() + COOLDOWN_MS;
      this.deps.warn(`向量检索失败,暂时退回词法排序:${error instanceof Error ? error.message : String(error)}`);
      return undefined;
    }
  }

  /** 卡的向量:按「模型 + 内容摘要」缓存;返回 摘要 → 向量(缺的尽力补上)。 */
  async cardVectors(items: Array<[digest: string, text: string]>): Promise<Map<string, number[]>> {
    const out = new Map<string, number[]>();
    const cfg = this.deps.config();
    if (!items.length || cfg.backend === 'off') return out;
    const cache = await this.readCache();
    const missing: Array<[string, string]> = [];
    for (const [digest, text] of items) {
      const hit = cache[`${cfg.model}:${digest}`];
      if (Array.isArray(hit)) out.set(digest, hit);
      else missing.push([digest, text]);
    }
    if (!missing.length) return out;
    const vectors = await this.embed(missing.map(([, text]) => text));
    if (!vectors) return out;
    missing.forEach(([digest], index) => {
      const vector = vectors[index];
      if (!vector) return;
      out.set(digest, vector);
      cache[`${cfg.model}:${digest}`] = vector;
    });
    await this.writeCache(cache);
    return out;
  }

  private get cacheFile(): string {
    return join(this.deps.dataDir, 'project-hub', CACHE_FILE);
  }

  private async readCache(): Promise<Record<string, number[]>> {
    try {
      const data: unknown = JSON.parse(await readFile(this.cacheFile, 'utf8'));
      return data && typeof data === 'object' && !Array.isArray(data) ? (data as Record<string, number[]>) : {};
    } catch {
      return {};
    }
  }

  private async writeCache(cache: Record<string, number[]>): Promise<void> {
    const keys = Object.keys(cache);
    for (const key of keys.slice(0, Math.max(0, keys.length - CACHE_MAX))) delete cache[key];
    await writeJsonAtomic(this.cacheFile, cache);
  }
}
