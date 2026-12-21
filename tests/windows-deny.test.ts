/**
 * 拒止表在名字别名下的绕过面,走真实服务路径(svc.readDoc / writeDoc / deleteDoc / searchDocs):
 * - NTFS 备用数据流:`.env::$DATA`、`server.pem:hidden`;
 * - 8.3 短名:`.env` → `ENV~1`、`credentials_prod.json` → `CREDEN~1.JSO`,拒止目录的短名同理。
 *
 * 冒号在非 Windows 平台是合法文件名字符,冒号用例只在 win32 上跑;
 * 短名用例在该卷未启用 8.3 时(短名等于长名)跳过并打印说明。
 * 「带 ~ 的普通文件」「搜索不漏拒止文件」「maxFileBytes 回落」与平台无关,全平台都跑。
 */
import { execFileSync } from 'node:child_process';
import { mkdir, mkdtemp, readFile, realpath, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { basename, dirname, join, relative, sep } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { fakeWorldContext } from 'cortico/extensions/dry-mount.ts';
import { PROJECT_HUB_DEFAULTS, type ProjectHubConfigSection } from '../src/core/config.ts';
import type { Project } from '../src/core/model.ts';
import { Sandbox, SandboxError, samePath } from '../src/core/sandbox.ts';
import { ProjectHubService } from '../src/core/service.ts';
import { PROJECT_HUB } from '../src/definition.ts';

let scratch: string;
let managed: string;
let ctx: ReturnType<typeof fakeWorldContext<ProjectHubConfigSection>>;
let svc: ProjectHubService;
let root: string;
let project: Project;

beforeEach(async () => {
  scratch = await realpath(await mkdtemp(join(tmpdir(), 'hub-win-deny-')));
  managed = join(scratch, 'managed');
  await mkdir(managed, { recursive: true });
  ctx = fakeWorldContext(PROJECT_HUB, { scratchDir: scratch });
  ctx.cfg.managedDirs = [managed];
  svc = new ProjectHubService(ctx);
  root = join(managed, 'demo');
  await mkdir(root);
  project = await svc.joinProject({ name: '演示', rootDir: root }, 'human');
});

afterEach(async () => {
  await rm(scratch, { recursive: true, force: true });
});

const psQuote = (s: string): string => s.replace(/'/g, "''");

function runPs(script: string): string {
  return execFileSync('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', script], { encoding: 'utf8' }).trim();
}

/**
 * 一批路径里每一个相对父目录的 8.3 短名,顺序与入参一致。
 * 取不到短名(没有 PowerShell、路径不存在)时原样返回长名:随后的 assumeShortNames 会按
 * 「环境不具备」跳过并说明,而不是把环境问题报成断言失败。
 */
function shortLeaves(paths: string[]): string[] {
  const longNames = paths.map((p) => relative(dirname(p), p).split(sep).join('/'));
  try {
    const script = [
      '$fso = New-Object -ComObject Scripting.FileSystemObject',
      ...paths.map(
        (p) => `$(if (Test-Path -LiteralPath '${psQuote(p)}' -PathType Leaf) { $fso.GetFile('${psQuote(p)}').ShortPath } else { $fso.GetFolder('${psQuote(p)}').ShortPath })`,
      ),
    ].join(';');
    // PowerShell 冷启动要好几秒:一批路径只拉起一次进程。
    const lines = runPs(script).split(/\r?\n/).map((line) => line.trim());
    if (lines.length !== paths.length || lines.some((line) => !line)) throw new Error(`短名输出与入参数量不符:${lines.join(' | ')}`);
    return lines.map((short) => relative(dirname(short), short).split(sep).join('/'));
  } catch (error) {
    console.warn(`[windows-deny] 取 8.3 短名失败(${error instanceof Error ? error.message : String(error)}),按「未启用短名」处理`);
    return longNames;
  }
}

/** 该卷未启用 8.3 短名时短名等于长名,短名断言无从验证:跳过并说明。 */
function assumeShortNames(ctx: { skip: () => void }, short: string, long: string): void {
  if (samePath(short, long)) {
    console.warn(`[windows-deny] 该卷未启用 8.3 短名(${long} 的短名等于长名),跳过短名断言`);
    ctx.skip();
  }
}

const winOnly = process.platform !== 'win32';

describe.skipIf(winOnly)('Windows:备用数据流与含冒号的路径段', () => {
  it('.env::$DATA、server.pem::$DATA 读不到拒止文件', async () => {
    await writeFile(join(root, '.env'), 'STREAM_LEAK env\n');
    await writeFile(join(root, 'server.pem'), 'STREAM_LEAK pem\n');
    await mkdir(join(root, 'sub'));
    await writeFile(join(root, 'sub', 'id_rsa_github'), 'STREAM_LEAK key\n');

    for (const rel of ['.env::$DATA', '.ENV::$DATA', '.Env:::$DATA', 'server.pem::$DATA', 'server.pem:hidden', 'sub/id_rsa_github:$DATA']) {
      await expect(svc.readDoc(project.id, rel), rel).rejects.toThrow(SandboxError);
    }
  });

  it('含冒号的路径段一律拒绝:写入、删除都不受理', async () => {
    await writeFile(join(root, '.env'), 'KEEP\n');
    await expect(svc.writeDoc(project.id, '.env::$DATA', 'pwn', { mode: 'replace' }, 'ai')).rejects.toThrow(/冒号/);
    await expect(svc.writeDoc(project.id, 'fresh.md:ads', 'x', { mode: 'create' }, 'ai')).rejects.toThrow(/冒号/);
    await expect(svc.writeDoc(project.id, 'dir:x/y.md', 'x', { mode: 'create' }, 'ai')).rejects.toThrow(/冒号/);
    await expect(svc.deleteDoc(project.id, '.env::$DATA', undefined, 'ai')).rejects.toThrow(/冒号/);
    // 拒止文件内容原样,也没有借写入之机在它上面挂出别的数据流。
    expect(await readFile(join(root, '.env'), 'utf8')).toBe('KEEP\n');
    await expect(readFile(`${join(root, '.env')}:ads`)).rejects.toMatchObject({ code: 'ENOENT' });
  });

  it('搜索的 pathPrefix 含冒号同样拒绝', async () => {
    await writeFile(join(root, '.env'), 'STREAM_LEAK\n');
    await expect(svc.searchDocs(project.id, 'STREAM_LEAK', { pathPrefix: '.env::$DATA' })).rejects.toThrow(/冒号/);
  });

  it('大小写变体解析到拒止文件时同样拦住', async () => {
    await writeFile(join(root, '.env'), 'CASE_LEAK\n');
    await writeFile(join(root, 'server.pem'), 'CASE_LEAK\n');
    await mkdir(join(root, 'Node_Modules'));
    await writeFile(join(root, 'Node_Modules', 'x.js'), 'CASE_LEAK\n');

    await expect(svc.readDoc(project.id, '.ENV')).rejects.toThrow(/拒止/);
    await expect(svc.readDoc(project.id, 'SERVER.PEM')).rejects.toThrow(/拒止/);
    await expect(svc.readDoc(project.id, 'node_modules/x.js')).rejects.toThrow(/拒止/);
  });
});

describe.skipIf(winOnly)('Windows:8.3 短名', () => {
  // 取短名要拉起 PowerShell,冷启动可能很慢;显式放宽超时,避免在负载高的机器上被误判为失败。
  const slow = { timeout: 60_000 };

  it('拒止文件的短名读不到', slow, async (ctx) => {
    const credLong = join(root, 'credentials_prod.json');
    const envLong = join(root, '.env');
    await writeFile(credLong, 'SHORT_LEAK cred\n');
    await writeFile(envLong, 'SHORT_LEAK env\n');
    const [credRel, envRel] = shortLeaves([credLong, envLong]) as [string, string];
    assumeShortNames(ctx, credRel, basename(credLong));
    console.info(`[windows-deny] 短名:credentials_prod.json → ${credRel};.env → ${envRel}`);

    await expect(svc.readDoc(project.id, credRel), credRel).rejects.toThrow(/拒止/);
    await expect(svc.readDoc(project.id, envRel), envRel).rejects.toThrow(/拒止/);
  });

  it('拒止文件的短名不能写、不能删,原文件不受影响', slow, async (ctx) => {
    const long = join(root, 'secrets_prod.json');
    await writeFile(long, 'KEEP\n');
    const rel = shortLeaves([long])[0]!;
    assumeShortNames(ctx, rel, basename(long));

    await expect(svc.writeDoc(project.id, rel, 'pwn', { mode: 'replace' }, 'ai'), rel).rejects.toThrow(/拒止/);
    await expect(svc.deleteDoc(project.id, rel, undefined, 'ai'), rel).rejects.toThrow(/拒止/);
    expect(await readFile(long, 'utf8')).toBe('KEEP\n');
  });

  it('拒止目录的短名进不去', slow, async (ctx) => {
    const dir = join(root, 'credentials_archive');
    await mkdir(dir);
    await writeFile(join(dir, 'a.md'), 'SHORT_DIR_LEAK\n');
    const dirRel = shortLeaves([dir])[0]!;
    assumeShortNames(ctx, dirRel, basename(dir));

    await expect(svc.readDoc(project.id, `${dirRel}/a.md`), dirRel).rejects.toThrow(/拒止/);
    // 搜索按同一套规范名规则:从拒止目录的短名进入同样被拒,而不是返回空结果蒙混过去。
    await expect(svc.searchDocs(project.id, 'SHORT_DIR_LEAK', { pathPrefix: dirRel })).rejects.toThrow(/拒止/);
  });

  it('短名只挡拒止文件:普通长文件的短名照常可读', slow, async (ctx) => {
    const long = join(root, 'release_notes_2026.md');
    await writeFile(long, 'ordinary\n');
    const rel = shortLeaves([long])[0]!;
    assumeShortNames(ctx, rel, basename(long));

    expect((await svc.readDoc(project.id, rel)).text).toBe('ordinary\n');
  });
});

describe('拒止表回归(全平台)', () => {
  it('名字里带 ~ 的普通文件、子目录里的文件照常读写,不被误伤', async () => {
    await mkdir(join(root, 'tilde~dir'), { recursive: true });
    await writeFile(join(root, 'tilde~dir', 'note~draft.md'), 'ok\n');
    await writeFile(join(root, 'backup~2024.md'), 'long name\n');

    expect((await svc.readDoc(project.id, 'tilde~dir/note~draft.md')).text).toBe('ok\n');
    expect((await svc.readDoc(project.id, 'backup~2024.md')).text).toBe('long name\n');
    await svc.writeDoc(project.id, 'tilde~dir/new~file.md', 'written\n', { mode: 'create' }, 'ai');
    expect(await readFile(join(root, 'tilde~dir', 'new~file.md'), 'utf8')).toBe('written\n');
  });

  it('搜索结果不含拒止文件里的命中', async () => {
    await mkdir(join(root, 'docs'), { recursive: true });
    await mkdir(join(root, 'secrets_archive'), { recursive: true });
    await writeFile(join(root, 'docs', 'a.md'), 'NEEDLE ok\n');
    await writeFile(join(root, '.env'), 'NEEDLE env\n');
    await writeFile(join(root, 'secrets_archive', 'db.txt'), 'NEEDLE secrets\n');
    await writeFile(join(root, 'server.pem'), 'NEEDLE pem\n');

    const found = await svc.searchDocs(project.id, 'NEEDLE');
    expect(found.matches.map((m) => m.path)).toEqual(['docs/a.md']);
  });

  it('maxFileBytes 为 0、负数、NaN、Infinity 或非数字时回落到默认上限(fail closed)', async () => {
    const big = 'x'.repeat(PROJECT_HUB_DEFAULTS.maxFileBytes + 1);
    await writeFile(join(root, 'big.txt'), big);
    await writeFile(join(root, 'small.txt'), 'ok\n');
    expect(PROJECT_HUB_DEFAULTS.maxFileBytes).toBeGreaterThan(1024);

    for (const bad of [0, -1, Number.NaN, Number.POSITIVE_INFINITY, 'abc']) {
      const label = `maxFileBytes=${String(bad)}`;
      const sb = new Sandbox({ roots: [managed], maxFileBytes: bad as number });
      expect(sb.maxFileBytes, label).toBe(PROJECT_HUB_DEFAULTS.maxFileBytes);
      await expect(sb.readText(root, 'big.txt'), label).rejects.toThrow(/超过单文件上限/);
      expect((await sb.readText(root, 'small.txt')).text, label).toBe('ok\n');
      await expect(sb.writeText(root, 'out.txt', big, { overwrite: true, createParents: true }), label).rejects.toThrow(/超过单文件上限/);
      // 搜索同样跳过超限文件,不把超限内容读进内存。
      const found = await sb.searchText(root, 'x');
      expect(found.matches.some((m) => m.path === 'big.txt'), label).toBe(false);
    }
  });

  it('合法的 maxFileBytes 仍然生效,配置里的坏值经服务层也回落到默认上限', async () => {
    const tight = new Sandbox({ roots: [managed], maxFileBytes: 64 });
    await writeFile(join(root, 'mid.txt'), 'y'.repeat(100));
    await expect(tight.readText(root, 'mid.txt')).rejects.toThrow(/超过单文件上限 64/);

    const big = 'x'.repeat(PROJECT_HUB_DEFAULTS.maxFileBytes + 1);
    await writeFile(join(root, 'big.txt'), big);
    await writeFile(join(root, 'small.txt'), 'ok\n');
    ctx.cfg.maxFileBytes = 0;
    await expect(svc.readDoc(project.id, 'big.txt')).rejects.toThrow(/超过单文件上限/);
    expect((await svc.readDoc(project.id, 'small.txt')).text).toBe('ok\n');
    ctx.cfg.maxFileBytes = 'abc' as unknown as number;
    await expect(svc.readDoc(project.id, 'big.txt')).rejects.toThrow(/超过单文件上限/);
  });
});
