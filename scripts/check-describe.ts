/**
 * 核对包里的 describe.json 与代码一致;带 `--write` 时改为把它重新生成。
 *
 * 算法与宿主的 scripts/extension-describe.ts、`check:extension` 的自描述检查相同,只是在本包内跑,
 * 不需要宿主检出:解析 manifest → 解析入口 → registerFrameworkResolver() → 动态 import 入口 →
 * 校验导出形状 → exportDescribe(kind, exported, { scratchDir, packageDir, repoRoot, language: 'en' }),
 * 再把结果与 cortico.describe 指向的文件各经一次 JSON 往返后做 isDeepStrictEqual。
 * 不一致的退出码为 1,并指出差在哪一项(工具名、字段、提示词第几行)和怎么修;
 * 提示词正文另按 UTF-8 字节逐个比较,用来定位第一处不同的行,并认出「只是换行符不同」的检出漂移。
 *
 * 用法:pnpm check:describe [--write]
 * 退出码:0 一致(或已写入并复核一致);1 不一致或其他失败;2 参数不对。
 */
import { existsSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import { dirname, join, relative, resolve, sep } from 'node:path';
import { pathToFileURL } from 'node:url';
import { isDeepStrictEqual } from 'node:util';
import type { ExtensionDescribeFile } from 'cortico/extensions/describe.ts';
import { DEFAULT_DESCRIBE_FILE, MISSING_DESCRIBE, exportDescribe } from 'cortico/extensions/describe-export.ts';
import { fakeWorldContext, type BotDryMountOptions } from 'cortico/extensions/dry-mount.ts';
import { parseExtensionManifest, type ExtensionKind, type ExtensionPackageJson } from 'cortico/extensions/manifest.ts';
import { registerFrameworkResolver } from 'cortico/extensions/runtime.ts';
import type { PromptDocDecl } from 'cortico/core/types.ts';
import { readTextFile } from 'cortico/core/util.ts';
import type { WorldDefinition, WorldSection } from 'cortico/world.ts';
import {
  extensionShapeMismatch,
  isBotDefinition,
  isProviderModule,
  isWorldDefinition,
  resolveExtensionEntry,
} from 'cortico/extensions.ts';

const WRITE_FLAG = '--write';
const USAGE = '用法:pnpm check:describe [--write]';
/** 展示一行差异时最多保留的字符数。 */
const SHOW = 110;

const fail = (message: string): void => {
  console.error(message);
  process.exitCode = 1;
};

/** 路径按包内相对路径、正斜杠显示。 */
const display = (pkgDir: string, file: string): string => relative(pkgDir, file).split(sep).join('/');

/** 压成一行并截断,给差异展示用。 */
function show(value: unknown): string {
  const text = typeof value === 'string' ? value : JSON.stringify(value) ?? String(value);
  const line = text.replace(/\s+/g, ' ').trim();
  return line.length > SHOW ? `${line.slice(0, SHOW - 1)}…` : line;
}

/**
 * 宿主脚本把自己的仓库根传作 repoRoot;干装载把它原样交给 create(ctx).repoRoot,本扩展不读它。
 * 包内最接近的是已安装的 cortico 包目录(框架的 src/ 就在它下面)。
 */
function frameworkRoot(): string | undefined {
  try {
    return dirname(createRequire(import.meta.url).resolve('cortico/package.json'));
  } catch {
    return undefined; // 解析不到就不传,干装载退回假部署目录
  }
}

/**
 * 提示词 key → 源文件。与 describe-export 取提示词的途径相同(World 的 webUi('zh') 里 role=envPrompt 的
 * promptDoc),只为报差异时指出文件名,所以只在出了差异后才调用。
 */
function promptSources(kind: ExtensionKind, exported: unknown, opts: BotDryMountOptions): Map<string, string> {
  const sources = new Map<string, string>();
  if (kind !== 'world') return sources;
  const def = exported as WorldDefinition<WorldSection>;
  const docs: readonly PromptDocDecl[] = def.create(fakeWorldContext(def, opts)).webUi?.('zh')?.promptDocs ?? [];
  for (const doc of docs) {
    if (doc.role === 'envPrompt') sources.set(doc.key, doc.path);
  }
  return sources;
}

type Leaf =
  | { kind: 'missing-in-file'; path: string; code: unknown }
  | { kind: 'extra-in-file'; path: string; file: unknown }
  | { kind: 'order'; path: string; code: unknown; file: unknown }
  | { kind: 'value'; path: string; code: unknown; file: unknown };

const isObject = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v);
const field = (path: string, key: string): string => (path ? `${path}.${key}` : key);
const item = (path: string, id: string | number): string => `${path}[${id}]`;

/** 两个数组都由同一个字符串字段标识元素(工具的 name、事件的 type、提示词的 key)时返回它。 */
function idKeyOf(a: readonly unknown[], b: readonly unknown[]): string | null {
  if (!a.length || !b.length) return null;
  const identified = (list: readonly unknown[], key: string): boolean => {
    const ids = list.map((el) => (isObject(el) && typeof el[key] === 'string' ? (el[key] as string) : null));
    return ids.every((id) => id !== null) && new Set(ids).size === ids.length;
  };
  return ['name', 'key', 'type', 'id'].find((key) => identified(a, key) && identified(b, key)) ?? null;
}

/** 递归收集 code(代码算出的)与 file(describe.json 里的)之间的叶子差异。 */
function collect(a: unknown, b: unknown, path: string, out: Leaf[]): void {
  if (isDeepStrictEqual(a, b)) return;
  if (isObject(a) && isObject(b)) {
    for (const key of Object.keys(a)) {
      if (!(key in b)) out.push({ kind: 'missing-in-file', path: field(path, key), code: a[key] });
      else collect(a[key], b[key], field(path, key), out);
    }
    for (const key of Object.keys(b)) {
      if (!(key in a)) out.push({ kind: 'extra-in-file', path: field(path, key), file: b[key] });
    }
    return;
  }
  if (Array.isArray(a) && Array.isArray(b)) {
    const idKey = idKeyOf(a, b);
    if (idKey) {
      const inB = new Map(b.map((el) => [(el as Record<string, unknown>)[idKey], el]));
      const ids = (list: readonly unknown[]): string[] => list.map((el) => (el as Record<string, unknown>)[idKey] as string);
      for (const el of a) {
        const id = (el as Record<string, unknown>)[idKey] as string;
        if (inB.has(id)) collect(el, inB.get(id), item(path, id), out);
        else out.push({ kind: 'missing-in-file', path: item(path, id), code: el });
      }
      for (const el of b) {
        if (!ids(a).includes((el as Record<string, unknown>)[idKey] as string)) {
          out.push({ kind: 'extra-in-file', path: item(path, (el as Record<string, unknown>)[idKey] as string), file: el });
        }
      }
      const [left, right] = [ids(a), ids(b)];
      const sameSet = left.length === right.length && left.every((id) => right.includes(id));
      if (out.length === 0 && sameSet && left.join('\0') !== right.join('\0')) {
        out.push({ kind: 'order', path, code: left.join(', '), file: right.join(', ') });
      }
      return;
    }
    const shared = Math.min(a.length, b.length);
    for (let i = 0; i < shared; i += 1) collect(a[i], b[i], item(path, i), out);
    for (let i = shared; i < a.length; i += 1) out.push({ kind: 'missing-in-file', path: item(path, i), code: a[i] });
    for (let i = shared; i < b.length; i += 1) out.push({ kind: 'extra-in-file', path: item(path, i), file: b[i] });
    return;
  }
  out.push({ kind: 'value', path: path || '(根)', code: a, file: b });
}

/** 两段文本按 UTF-8 字节逐个比较,返回第一处不同所在的行号(从 1 起);一段是另一段的前缀时指到截断处。 */
function firstDiffLine(code: string, file: string): number {
  const a = Buffer.from(code, 'utf8');
  const b = Buffer.from(file, 'utf8');
  const shared = Math.min(a.length, b.length);
  let at = shared;
  for (let i = 0; i < shared; i += 1) {
    if (a[i] !== b[i]) {
      at = i;
      break;
    }
  }
  let line = 1;
  for (let i = 0; i < at; i += 1) if (a[i] === 0x0a) line += 1;
  return line;
}

function textLines(code: string, file: string): string[] {
  const line = firstDiffLine(code, file);
  return [
    `第 ${line} 行起不同`,
    `    代码:"${show(code.split('\n')[line - 1] ?? '')}"`,
    `    文件:"${show(file.split('\n')[line - 1] ?? '')}"`,
  ];
}

/** 提示词正文的差异:列出不同的行号与第一处的两边;只有换行符不同时单独说明。 */
function promptLines(key: string, code: string, file: string, source: string | undefined): { lines: string[]; crlfOnly: boolean } {
  const label = `prompts[${key}].content(提示词正文${source ? `,源文件 ${source}` : ''})`;
  const count = (text: string, needle: string): number => text.split(needle).length - 1;
  const first = firstDiffLine(code, file);
  if (code.replace(/\r\n/g, '\n') === file.replace(/\r\n/g, '\n')) {
    return {
      crlfOnly: true,
      lines: [
        `${label}:只有换行符不同,第一处在第 ${first} 行`,
        `    代码一侧 CRLF ${count(code, '\r\n')} 处;describe.json 一侧 CRLF ${count(file, '\r\n')} 处`,
      ],
    };
  }
  const a = code.split('\n');
  const b = file.split('\n');
  const rows: number[] = [];
  for (let i = 0; i < Math.max(a.length, b.length); i += 1) {
    if (a[i] !== b[i]) rows.push(i + 1);
  }
  const [first1] = rows;
  const listed = rows.slice(0, 8).join('、') + (rows.length > 8 ? ` 等 ${rows.length} 行` : '');
  return {
    crlfOnly: false,
    lines: [
      `${label}:第 ${listed} 行不同(逐字节比较,第一处在第 ${first} 行)`,
      `    第 ${first1} 行 代码:"${show(a[first1 - 1] ?? '')}"`,
      `    第 ${first1} 行 文件:"${show(b[first1 - 1] ?? '')}"`,
    ],
  };
}

interface Differences {
  /** 给人看的差异说明;缩进的四格行是上一行的细节。 */
  lines: string[];
  /** 每处差异都只是提示词的换行符,且 CRLF 在代码一侧:工作区的提示词文件被按 CRLF 检出了。 */
  checkoutCrlfOnly: boolean;
  /** 工作区里带 CRLF 的提示词源文件(包内相对路径)。 */
  crlfSources: string[];
}

function differences(code: ExtensionDescribeFile, file: unknown, sourceOf: (key: string) => string | undefined): Differences {
  const leaves: Leaf[] = [];
  collect(code, file, '', leaves);
  const lines: string[] = [];
  let crlfOnly = leaves.length > 0;
  for (const leaf of leaves) {
    const prompt = leaf.kind === 'value' ? /^prompts\[(.+)\]\.content$/.exec(leaf.path) : null;
    if (prompt && typeof leaf.code === 'string' && typeof leaf.file === 'string') {
      const found = promptLines(prompt[1], leaf.code, leaf.file, sourceOf(prompt[1]));
      lines.push(...found.lines);
      crlfOnly = crlfOnly && found.crlfOnly;
      continue;
    }
    crlfOnly = false;
    switch (leaf.kind) {
      case 'missing-in-file':
        lines.push(`describe.json 缺少 ${leaf.path},代码里有`, `    ${show(leaf.code)}`);
        break;
      case 'extra-in-file':
        lines.push(`describe.json 多出 ${leaf.path},代码里已经没有`, `    ${show(leaf.file)}`);
        break;
      case 'order':
        lines.push(`${leaf.path || '(根)'} 的顺序不同`, `    代码:${show(leaf.code)}`, `    文件:${show(leaf.file)}`);
        break;
      case 'value':
        if (typeof leaf.code === 'string' && typeof leaf.file === 'string') {
          lines.push(`${leaf.path} 不同`, ...textLines(leaf.code, leaf.file));
        } else {
          lines.push(`${leaf.path} 不同`, `    代码:${show(leaf.code)}`, `    文件:${show(leaf.file)}`);
        }
    }
  }
  const crlfSources = (code.prompts ?? [])
    .filter((prompt) => prompt.content.includes('\r\n'))
    .map((prompt) => sourceOf(prompt.key) ?? prompt.key);
  return { lines, checkoutCrlfOnly: crlfOnly && crlfSources.length > 0, crlfSources };
}

const print = (lines: readonly string[]): void => {
  for (const line of lines) console.error(line.startsWith('    ') ? line : `  - ${line}`);
};

/** 读参数:只认 --write,其他一律退出码 2。 */
function parseArgs(): boolean | undefined {
  const args = process.argv.slice(2);
  const unknown = args.filter((arg) => arg !== WRITE_FLAG);
  if (unknown.length) {
    console.error(`${USAGE};不认识的参数:${unknown.join(' ')}`);
    process.exitCode = 2;
    return undefined;
  }
  return args.includes(WRITE_FLAG);
}

/** 目标文件名以 cortico.describe 为准;本脚本不改 package.json,所以没有它时不替作者补缺省值。 */
function resolveTarget(pkg: ExtensionPackageJson & { cortico?: Record<string, unknown> }, manifest: { describe?: string }): string | undefined {
  if (manifest.describe !== undefined) return manifest.describe;
  const declared = pkg.cortico?.describe;
  fail(declared === undefined
    ? `package.json 的 cortico 块没有 describe。加上 "describe": "${DEFAULT_DESCRIBE_FILE}"(与 files 里的那一项一致)后再跑。`
    : `cortico.describe(${JSON.stringify(declared)})不是包内的相对 .json 路径,见上面的警告。`);
  return undefined;
}

async function loadExported(entry: string): Promise<unknown> {
  return import(pathToFileURL(entry).href).then(
    (mod: { default?: unknown }) => mod.default,
    (error: unknown) => fail(`import 入口 ${entry} 时抛错:${error instanceof Error ? error.stack ?? error.message : String(error)}`),
  );
}

/** 在临时部署里构造一次,不调用 start();失败返回 undefined。 */
async function buildDescribe(kind: ExtensionKind, exported: unknown, opts: BotDryMountOptions): Promise<ExtensionDescribeFile | undefined> {
  try {
    const describe = await exportDescribe(kind, exported, opts);
    if (!describe) {
      fail(MISSING_DESCRIBE[kind]);
      return undefined;
    }
    return describe;
  } catch (error) {
    fail(`在临时部署里构造扩展时抛错:${error instanceof Error ? error.stack ?? error.message : String(error)}`);
    return undefined;
  }
}

/** 读已提交的 describe.json;读不出来且不是 --write 时直接失败。 */
function readWritten(targetFile: string, write: boolean, name: string): { ok: boolean; value?: unknown } {
  try {
    return { ok: true, value: JSON.parse(readTextFile(targetFile)) };
  } catch (error) {
    const reason = existsSync(targetFile) ? `不是合法的 JSON(${error instanceof Error ? error.message : String(error)})` : '不存在';
    if (!write) {
      fail(`${name} ${reason}。`, `修法:在包根运行 pnpm check:describe --write(包内等价于宿主的 pnpm describe:extension <包目录>),把生成的 ${name} 与代码一起提交。`);
      return { ok: false };
    }
    console.log(`${name} ${reason},重新生成。`);
    return { ok: true, value: undefined };
  }
}

async function syncDescribe(input: {
  write: boolean;
  pkgDir: string;
  targetFile: string;
  name: string;
  manifest: { kind: ExtensionKind };
  exported: unknown;
  opts: BotDryMountOptions;
  describe: ExtensionDescribeFile;
}): Promise<void> {
  const { write, pkgDir, targetFile, name, manifest, exported, opts, describe } = input;
  const tally = `tools ${describe.tools?.length ?? 0}, events ${describe.events?.length ?? 0}, prompts ${describe.prompts?.length ?? 0}`;
  const loaded = readWritten(targetFile, write, name);
  if (!loaded.ok) return;
  const written = loaded.value;

  // 只有出了差异才再构造一次,用来把提示词 key 对到源文件。
  let sources: Map<string, string> | undefined;
  const sourceOf = (key: string): string | undefined => {
    sources ??= promptSources(manifest.kind, exported, opts);
    const path = sources.get(key);
    return path === undefined ? undefined : display(pkgDir, path);
  };

  if (written !== undefined && isDeepStrictEqual(written, describe)) {
    if (!write) {
      console.log(`${name} 与代码一致`);
      console.log(`  ${tally};由 cortico.describe 指向,算法同宿主的 describe:extension。`);
    } else {
      console.log(`${name} 与代码一致,无需写入。`);
    }
    return;
  }

  const diff = written === undefined
    ? { lines: [], checkoutCrlfOnly: false, crlfSources: [] as string[] }
    : differences(describe, written, sourceOf);
  const restore = diff.crlfSources.map((file) => `rm "${file}" && git checkout -- "${file}"`).join('; ');
  const crlfNote = diff.crlfSources.length
    ? `提示词源文件 ${diff.crlfSources.join('、')} 在工作区里是 CRLF。不要用 --write:它会把 CRLF 写进 ${name},到 LF 的检出上又不一致。先确认 .gitattributes 把该文件钉成 text eol=lf,再重新检出它(${restore})。`
    : '';

  if (!write) {
    console.error(`${name} 与代码不一致,宿主的 check:extension 会因此失败。差在:`);
    print(diff.lines);
    return fail(diff.checkoutCrlfOnly
      ? `修法:这不是内容改动,是检出造成的换行漂移。${crlfNote}`
      : `修法:在包根运行 pnpm check:describe --write(包内等价于宿主的 pnpm describe:extension <包目录>),看一眼 diff,把 ${name} 与代码一起提交。${crlfNote}`);
  }
  if (diff.crlfSources.length) return fail(`没有写入。${crlfNote}`);

  if (diff.lines.length) {
    console.log('重新生成前的差异:');
    for (const line of diff.lines) console.log(line.startsWith('    ') ? line : `  - ${line}`);
  }
  // JSON.stringify 不会输出裸换行(字符串里的换行都转义),文件按 LF 写出,尾随一个换行,同宿主脚本。
  writeFileSync(targetFile, `${JSON.stringify(describe, null, 2)}\n`, 'utf8');
  console.log(`已写入 ${name}(cortico.describe 指向它):${tally}。`);
  if (!isDeepStrictEqual(JSON.parse(readTextFile(targetFile)), describe)) return fail(`写入后复核:${name} 仍与代码不一致。`);
  console.log(`${name} 与代码一致`);
}

async function main(): Promise<void> {
  const write = parseArgs();
  if (write === undefined) return;

  const pkgDir = resolve(import.meta.dirname, '..');
  const pkg = JSON.parse(readTextFile(join(pkgDir, 'package.json'))) as ExtensionPackageJson & { cortico?: Record<string, unknown> };

  const parsed = parseExtensionManifest(pkg, 'en');
  for (const warning of parsed.warnings) console.log(`⚠ ${warning}`);
  if (!parsed.ok) return fail(parsed.reasons.map((reason) => `✗ ${reason}`).join('\n'));
  const { manifest } = parsed;

  const target = resolveTarget(pkg, manifest);
  if (target === undefined) return;
  const targetFile = join(pkgDir, target);
  const name = display(pkgDir, targetFile);

  const entry = resolveExtensionEntry(pkgDir, pkg);
  if (!existsSync(entry)) return fail(`入口 ${display(pkgDir, entry)} 不存在。`);
  registerFrameworkResolver();
  const exported = await loadExported(entry);
  if (exported === undefined) return;
  const shaped = manifest.kind === 'world' ? isWorldDefinition(exported)
    : manifest.kind === 'provider' ? isProviderModule(exported)
    : isBotDefinition(exported);
  if (!shaped) return fail(extensionShapeMismatch(manifest.kind, 'en'));

  // 在临时部署里构造一次,不调用 start();目录用完即删。
  const scratchDir = mkdtempSync(join(tmpdir(), 'project-hub-describe-'));
  const opts: BotDryMountOptions = { scratchDir, packageDir: pkgDir, repoRoot: frameworkRoot(), language: 'en' };
  try {
    const describe = await buildDescribe(manifest.kind, exported, opts);
    if (!describe) return;
    await syncDescribe({ write, pkgDir, targetFile, name, manifest, exported, opts, describe });
  } finally {
    rmSync(scratchDir, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 });
  }
}

await main();
