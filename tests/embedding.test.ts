import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { createServer, type Server } from 'node:http';
import { mkdtemp, realpath, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { EmbeddingClient, type EmbeddingConfig } from '../src/core/embedding.ts';

let server: Server;
let base = '';
let hits = 0;
let lastBody: { model?: string; input?: string[] } | null = null;
let lastHeaders: Record<string, string | string[] | undefined> = {};
let mode: 'ok' | 'fail' = 'ok';
let dataDir = '';

beforeEach(async () => {
  dataDir = await realpath(await mkdtemp(join(tmpdir(), 'hub-embed-')));
  hits = 0;
  lastBody = null;
  lastHeaders = {};
  mode = 'ok';
  server = createServer((request, response) => {
    hits += 1;
    lastHeaders = request.headers;
    let body = '';
    request.on('data', (chunk) => { body += chunk; });
    request.on('end', () => {
      if (mode === 'fail') { response.statusCode = 500; response.end('boom'); return; }
      lastBody = JSON.parse(body) as { model?: string; input?: string[] };
      const input = lastBody.input ?? [];
      response.setHeader('content-type', 'application/json');
      if (request.url === '/api/embed') response.end(JSON.stringify({ embeddings: input.map((text) => [text.length, 1, 0]) }));
      else response.end(JSON.stringify({ data: input.map((text) => ({ embedding: [text.length, 1, 0] })) }));
    });
  });
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  const address = server.address();
  base = `http://127.0.0.1:${typeof address === 'object' && address ? address.port : 0}`;
});

afterEach(async () => {
  await new Promise<void>((resolve) => server.close(() => resolve()));
  await rm(dataDir, { recursive: true, force: true });
});

const client = (over: Partial<EmbeddingConfig> = {}) => new EmbeddingClient({
  config: () => ({ backend: 'ollama', model: 'test-embed', endpoint: base, secretName: 'KEY', timeoutMs: 3000, ...over }),
  dataDir,
  secret: (name) => (name === 'KEY' ? 'sekret' : ''),
  warn: () => {},
});

describe('向量检索客户端', () => {
  it('ollama 后端:POST /api/embed,按返回顺序给向量', async () => {
    const vectors = await client().embed(['ab', 'cde']);
    expect(vectors).toEqual([[2, 1, 0], [3, 1, 0]]);
    expect(lastBody).toEqual({ model: 'test-embed', input: ['ab', 'cde'] });
  });

  it('api 后端:带 Bearer 密钥,解析 OpenAI 兼容的 data[].embedding', async () => {
    const vectors = await client({ backend: 'api' }).embed(['ab']);
    expect(vectors).toEqual([[2, 1, 0]]);
    expect(lastHeaders.authorization).toBe('Bearer sekret');
  });

  it('关闭时不发请求', async () => {
    expect(await client({ backend: 'off' }).embed(['x'])).toBeUndefined();
    expect(hits).toBe(0);
  });

  it('失败后冷却:返回 undefined,冷却期内不再请求', async () => {
    mode = 'fail';
    const c = client();
    expect(await c.embed(['x'])).toBeUndefined();
    const afterFirst = hits;
    expect(await c.embed(['x'])).toBeUndefined();
    expect(hits).toBe(afterFirst);
  });

  it('卡的向量按内容摘要缓存:第二次不请求服务', async () => {
    const c = client();
    const items: Array<[string, string]> = [['d1', 'ab']];
    expect((await c.cardVectors(items)).get('d1')).toEqual([2, 1, 0]);
    const afterFirst = hits;
    expect((await c.cardVectors(items)).get('d1')).toEqual([2, 1, 0]);
    expect(hits).toBe(afterFirst);
  });
});
