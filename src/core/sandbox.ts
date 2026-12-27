/**
 * 路径围栏:项目空间的每一次文件读写都必须经过这里。
 *
 * 规则(全部 fail-closed):
 * - 目标 realpath 后必须落在项目根内,项目根又必须落在某个纳管目录内;
 * - 相对路径里不许出现 ..、盘符相对路径、UNC;绝对路径一律不受理;
 * - Windows 上路径段里不许有冒号(那是 NTFS 备用数据流 `file::$DATA` 或盘符写法);
 * - 命中拒止模式(密钥、VCS、依赖目录…)的路径不许读写:调用方给的写法查一遍,
 *   解析出的规范路径(8.3 短名、大小写变体都归一成磁盘上的长名)再查一遍;
 * - 超过字节上限、含 NUL 的二进制、非 UTF-8 文本一律拒绝;
 * - 写目标不许是符号链接,父目录 realpath 后必须仍在项目根内。
 */
import { createHash, randomUUID } from 'node:crypto';
import { promises as fs, realpath as realpathCallback } from 'node:fs';
import path from 'node:path';
import { PROJECT_HUB_DEFAULTS } from './config.ts';

export class SandboxError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'SandboxError';
  }
}

export class UnsupportedHardLinkError extends SandboxError {}
export class DocumentConflictError extends Error {}
export class MissingPathError extends SandboxError {}

function errorCode(error: unknown): string | undefined {
  return (error as NodeJS.ErrnoException | null)?.code;
}

/** 默认拒止表:凭据、版本库元数据、依赖目录。按路径段匹配,`*` 不跨段。 */
export const DEFAULT_DENY_PATTERNS: readonly string[] = [
  '.git',
  '.hg',
  '.svn',
  'node_modules',
  '.env',
  '.env.*',
  '*.pem',
  '*.key',
  '*.pfx',
  '*.p12',
  '*.jks',
  'id_rsa*',
  'id_ed25519*',
  'id_ecdsa*',
  'credentials*',
  'secrets*',
  '.npmrc',
  '.netrc',
  '.git-credentials',
  '*.kdbx',
  '*.keystore',
];

export interface SandboxOptions {
  /** 人类纳管的根目录。 */
  roots: readonly string[];
  denyPatterns?: readonly string[];
  /** 单文件字节上限。 */
  maxFileBytes?: number;
}

export interface ResolvedFile {
  absolute: string;
  /** 相对项目根的 POSIX 风格路径。 */
  relative: string;
  /** 项目根的真实路径。 */
  root: string;
}

export interface TextFile {
  text: string;
  bytes: number;
  sha256: string;
  /** 按 maxChars 截断过。 */
  truncated: boolean;
}

export interface WriteResult {
  existed: boolean;
  bytes: number;
  sha256: string;
}

const isWin = process.platform === 'win32';

export function normalizePath(p: string): string {
  return path.resolve(p);
}

function comparable(p: string): string {
  return isWin ? p.toLowerCase() : p;
}

/** target 是否等于 root 或在其子树内(大小写按平台处理)。 */
export function isPathInside(root: string, target: string): boolean {
  const rel = path.relative(comparable(normalizePath(root)), comparable(normalizePath(target)));
  return rel === '' || (rel !== '..' && !rel.startsWith('..' + path.sep) && !path.isAbsolute(rel));
}

/** 两个路径是否指向同一位置(规范化后比较,大小写按平台处理)。 */
export function samePath(a: string, b: string): boolean {
  return comparable(normalizePath(a)) === comparable(normalizePath(b));
}

/** 原生 realpath 的 Promise 包装:fs.promises.realpath 没有 .native 变体,只能走回调 API。 */
function nativeRealpath(p: string): Promise<string> {
  return new Promise((resolve, reject) => {
    realpathCallback.native(p, (error, resolved) => (error ? reject(error) : resolve(resolved)));
  });
}

/**
 * 规范绝对路径。优先用原生 realpath:它把 8.3 短名(`ENV~1`)、大小写变体、备用数据流写法
 * 都归一成磁盘上的长名。原生解析不了时(部分网络盘、虚拟盘)退回 JS 实现——那是改造前的行为,
 * 不会更松。两者都失败就抛出,由调用方区分路径缺失和其他错误。
 */
export async function canonicalPath(p: string): Promise<string> {
  try {
    return normalizePath(await nativeRealpath(p));
  } catch {
    return normalizePath(await fs.realpath(p));
  }
}

/** 单文件上限:只有有限正数才算数。0、负数、NaN、非数字都是坏配置,一律回落到默认值——
 *  否则 NaN 与字符串的比较恒为 false,等于没有上限。 */
function effectiveMaxFileBytes(value: number | undefined): number {
  return typeof value === 'number' && Number.isFinite(value) && value > 0 ? value : PROJECT_HUB_DEFAULTS.maxFileBytes;
}

/** 相对某个根的 POSIX 风格相对路径。 */
function relativePosix(root: string, target: string): string {
  return path.relative(root, target).split(path.sep).join('/');
}

function globToRegExp(pattern: string): RegExp {
  const body = pattern
    .split('*')
    .map((part) => part.replace(/[.+?^${}()|[\]\\]/g, '\\$&'))
    .join('[^/\\\\]*');
  return new RegExp(`^${body}$`, isWin ? 'i' : '');
}

function sha256(buf: Uint8Array | string): string {
  return createHash('sha256').update(buf).digest('hex');
}

export class Sandbox {
  private readonly roots: string[];
  private readonly deny: RegExp[];
  readonly maxFileBytes: number;

  constructor(opts: SandboxOptions) {
    this.roots = (opts.roots ?? []).filter((r) => typeof r === 'string' && r.trim()).map(normalizePath);
    this.deny = (opts.denyPatterns ?? DEFAULT_DENY_PATTERNS).map(globToRegExp);
    this.maxFileBytes = effectiveMaxFileBytes(opts.maxFileBytes);
  }

  get rootCount(): number {
    return this.roots.length;
  }

  /** 现存的纳管根(规范路径)。缺失的根被忽略,不会回退到别处。 */
  async existingRoots(): Promise<string[]> {
    const out: string[] = [];
    for (const root of this.roots) {
      try {
        const real = await canonicalPath(root);
        const st = await fs.stat(real);
        if (st.isDirectory()) out.push(real);
      } catch {
        // 不存在的根忽略;调用方在需要时给出「没有可用纳管目录」。
      }
    }
    return out;
  }

  async firstRoot(): Promise<string> {
    const roots = await this.existingRoots();
    if (!roots.length) throw new SandboxError('没有可用的纳管目录:请人类先在「设置与安全」面板添加目录');
    return roots[0]!;
  }

  /** 项目根必须存在、是目录、规范路径落在某个纳管根内。 */
  async resolveProjectRoot(projectRoot: string): Promise<string> {
    if (typeof projectRoot !== 'string' || !projectRoot.trim()) throw new SandboxError('项目根目录为空');
    let real: string;
    try {
      real = await canonicalPath(projectRoot);
    } catch {
      throw new MissingPathError(`项目根目录不存在或不可读:${projectRoot}`);
    }
    const st = await fs.stat(real);
    if (!st.isDirectory()) throw new SandboxError(`项目根不是目录:${projectRoot}`);
    const roots = await this.existingRoots();
    if (!roots.some((root) => isPathInside(root, real))) {
      throw new SandboxError('项目根不在任何纳管目录内(可能已被移除),已拒绝');
    }
    return real;
  }

  private assertRelative(rel: string): void {
    if (typeof rel !== 'string' || !rel.trim()) throw new SandboxError('路径不能为空');
    if (rel.includes('\u0000')) throw new SandboxError('路径含 NUL 字符');
    if (isWin && /^[a-zA-Z]:/.test(rel) && !path.isAbsolute(rel)) {
      throw new SandboxError('拒绝盘符相对路径(如 C:foo)');
    }
    if (rel.startsWith('\\\\') || rel.startsWith('//')) throw new SandboxError('拒绝 UNC 路径');
    if (path.isAbsolute(rel)) throw new SandboxError('请使用相对项目根的路径,不要用绝对路径');
    const segments = rel.split(/[\\/]+/).filter((s) => s && s !== '.');
    if (segments.includes('..')) throw new SandboxError('拒绝包含 .. 的路径');
    // Windows 的文件名里不许有冒号:冒号只可能是 NTFS 备用数据流(`.env::$DATA`、`file:stream`,
    // 读到的就是拒止文件本身)或盘符写法。非 Windows 平台冒号是合法文件名字符,所以只在 win32 上拒绝。
    if (isWin && segments.some((s) => s.includes(':'))) {
      throw new SandboxError('拒绝含冒号的路径段(Windows 上是备用数据流或盘符写法)');
    }
  }

  private denyReason(rel: string): string | null {
    const segments = rel.split(/[\\/]+/).filter(Boolean);
    for (const pattern of this.deny) {
      for (const seg of segments) if (pattern.test(seg)) return pattern.source;
      if (pattern.test(segments.join('/'))) return pattern.source;
    }
    return null;
  }

  /** shown 是回给调用方看的写法;默认就是 rel 本身。 */
  private assertAllowed(rel: string, shown: string = rel): void {
    const denied = this.denyReason(rel);
    if (denied) throw new SandboxError(`路径命中拒止规则(${denied}),不允许访问:${shown}`);
  }

  /** 已存在路径的公共校验:规范路径仍在项目根内,且按规范路径复查不命中拒止表。 */
  private async resolveExisting(projectRoot: string, rel: string): Promise<ResolvedFile & { isFile: boolean; isDirectory: boolean }> {
    const root = await this.resolveProjectRoot(projectRoot);
    this.assertRelative(rel);
    this.assertAllowed(rel);
    const candidate = path.resolve(root, rel);
    if (!isPathInside(root, candidate)) throw new SandboxError('路径解析后越出项目根,已拒绝');
    let real: string;
    try {
      real = await canonicalPath(candidate);
    } catch (error) {
      if (errorCode(error) === 'ENOENT') throw new MissingPathError(`路径不存在:${rel}`);
      throw new SandboxError(`无法确认路径:${rel}`);
    }
    if (!isPathInside(root, real)) throw new SandboxError('路径经符号链接解析后逃出项目根,已拒绝');
    // 第二道拒止检查针对规范路径:调用方给的写法(`ENV~1`、`.ENV`、拒止目录的短名)解析后才是磁盘上的真名,
    // 只查原始写法会放过拒止文件的别名。
    const canonicalRel = relativePosix(root, real);
    this.assertAllowed(canonicalRel, rel);
    const st = await fs.stat(real);
    return {
      absolute: real,
      relative: canonicalRel,
      root,
      isFile: st.isFile(),
      isDirectory: st.isDirectory(),
    };
  }

  /** 读文件路径:必须已存在且解析后仍在项目根内。 */
  async resolveForRead(projectRoot: string, rel: string): Promise<ResolvedFile> {
    const resolved = await this.resolveExisting(projectRoot, rel);
    if (!resolved.isFile) throw new SandboxError(`不是普通文件:${rel}`);
    return { absolute: resolved.absolute, relative: resolved.relative, root: resolved.root };
  }

  /** 读目录路径:必须已存在、是目录、解析后仍在项目根内。 */
  async resolveDir(projectRoot: string, rel: string): Promise<ResolvedFile> {
    const resolved = await this.resolveExisting(projectRoot, rel || '.');
    if (!resolved.isDirectory) throw new SandboxError(`不是目录:${rel}`);
    return { absolute: resolved.absolute, relative: resolved.relative, root: resolved.root };
  }

  /**
   * 写路径:父目录必须存在(或按需创建)且解析后仍在项目根内;目标不许是符号链接。
   * 拒止表查两遍:目标还不存在时父目录已是规范的,连同调用方给的文件名一起查;
   * 目标已存在时再按它的规范路径查(`SECRET~1.JSO` 写的其实是 secrets_prod.json)。
   */
  async resolveForWrite(projectRoot: string, rel: string, opts?: { createParents?: boolean }): Promise<ResolvedFile> {
    const root = await this.resolveProjectRoot(projectRoot);
    this.assertRelative(rel);
    this.assertAllowed(rel);
    const candidate = path.resolve(root, rel);
    if (!isPathInside(root, candidate)) throw new SandboxError('路径解析后越出项目根,已拒绝');
    const dir = path.dirname(candidate);
    if (opts?.createParents) await fs.mkdir(dir, { recursive: true });
    let realDir: string;
    try {
      realDir = await canonicalPath(dir);
    } catch {
      throw new SandboxError(`父目录不存在:${path.dirname(rel)}`);
    }
    if (!isPathInside(root, realDir)) throw new SandboxError('父目录经符号链接解析后逃出项目根,已拒绝');
    const target = path.join(realDir, path.basename(candidate));
    this.assertAllowed(relativePosix(root, target), rel);
    let absolute = target;
    try {
      const lst = await fs.lstat(target);
      if (lst.isSymbolicLink()) throw new SandboxError('目标是符号链接,拒绝写入');
      if (lst.isDirectory()) throw new SandboxError('目标是目录,不能当文件写');
      let real: string;
      try {
        real = await canonicalPath(target);
      } catch {
        // lstat 刚确认它存在却取不到规范路径:无法确认写的是哪个文件,不放行。
        throw new SandboxError(`无法确认目标路径的真实位置,拒绝写入:${rel}`);
      }
      if (!isPathInside(root, real)) throw new SandboxError('目标经符号链接解析后逃出项目根,已拒绝');
      this.assertAllowed(relativePosix(root, real), rel);
      absolute = real;
    } catch (error) {
      if (error instanceof SandboxError) throw error;
      // ENOENT:新文件,父目录与文件名已核过。
    }
    return { absolute, relative: relativePosix(root, absolute), root };
  }

  /** 读 UTF-8 文本;二进制、非 UTF-8、超限都拒绝。 */
  async readText(projectRoot: string, rel: string, opts?: { maxChars?: number }): Promise<TextFile> {
    const resolved = await this.resolveForRead(projectRoot, rel);
    const st = await fs.stat(resolved.absolute);
    if (st.size > this.maxFileBytes) {
      throw new SandboxError(`文件 ${st.size} 字节,超过单文件上限 ${this.maxFileBytes};请人类调高上限或换小文件`);
    }
    const buf = await fs.readFile(resolved.absolute);
    if (buf.includes(0)) throw new SandboxError('二进制文件(含 NUL 字节),已拒绝');
    let text: string;
    try {
      text = new TextDecoder('utf-8', { fatal: true }).decode(buf);
    } catch {
      throw new SandboxError('不是合法的 UTF-8 文本,已拒绝');
    }
    const maxChars = opts?.maxChars ?? 20000;
    const truncated = text.length > maxChars;
    return { text: truncated ? text.slice(0, maxChars) : text, bytes: buf.length, sha256: sha256(buf), truncated };
  }

  /**
   * 写 UTF-8 文本。覆盖前由调用方负责备份。新建要求文件系统能独占发布完整文件。
   * expectedSha256 只检测截至最后一次读取时的冲突。校验和 rename 是两次操作，
   * 两者之间外部程序的保存仍可能被覆盖，之前的备份也不包含这次保存。
   */
  async writeText(
    projectRoot: string,
    rel: string,
    content: string,
    opts: { overwrite: boolean; createParents?: boolean; expectedSha256?: string },
  ): Promise<WriteResult> {
    const data = Buffer.from(content, 'utf8');
    if (data.length > this.maxFileBytes) {
      throw new SandboxError(`内容 ${data.length} 字节,超过单文件上限 ${this.maxFileBytes}`);
    }
    const resolved = await this.resolveForWrite(projectRoot, rel, { createParents: opts.createParents });
    let existed = false;
    try {
      await fs.stat(resolved.absolute);
      existed = true;
    } catch (error) {
      if (errorCode(error) !== 'ENOENT') throw error;
    }
    if (existed && !opts.overwrite) throw new DocumentConflictError('文件已存在,当前配置不允许覆盖');
    const tmp = path.join(path.dirname(resolved.absolute), `.project-hub-${randomUUID()}.tmp`);
    // 先独占创建，只有成功拿到句柄才负责清理，不能删除碰巧同名的文件。
    const handle = await fs.open(tmp, 'wx');
    let moved = false;
    try {
      try {
        await handle.writeFile(data);
      } finally {
        await handle.close();
      }
      // TOCTOU 复检:realpath 检查之后、rename 之前,父目录或目标可能被换成链接。
      const realParent = await canonicalPath(path.dirname(resolved.absolute));
      if (!isPathInside(resolved.root, realParent)) {
        throw new SandboxError('写入前复检失败:父目录已逃出项目根,已中止');
      }
      try {
        const lst = await fs.lstat(resolved.absolute);
        if (lst.isSymbolicLink()) throw new SandboxError('写入前复检失败:目标变成了符号链接,已中止');
      } catch (error) {
        if (errorCode(error) !== 'ENOENT') throw error;
      }
      // 备份和临时文件写入期间也可能有外部保存，替换前再核对一次。
      if (opts.expectedSha256) {
        let current;
        try {
          current = await this.readText(projectRoot, rel, { maxChars: 0 });
        } catch (error) {
          if (error instanceof MissingPathError || errorCode(error) === 'ENOENT') {
            throw new DocumentConflictError('文档已被移除，请重新读取后再写。');
          }
          throw error;
        }
        if (current.sha256 !== opts.expectedSha256) {
          throw new DocumentConflictError('文档已被外部修改，请重新读取后再写。');
        }
      }
      if (opts.overwrite) {
        await fs.rename(tmp, resolved.absolute);
        moved = true;
      } else {
        // 直接向目标写入即使使用 wx，也会让读者看到半份文件。
        try {
          await fs.link(tmp, resolved.absolute);
        } catch (error) {
          const code = errorCode(error);
          if (code === 'EEXIST') throw new DocumentConflictError('文件已存在,当前配置不允许覆盖');
          if (code === 'ENOTSUP' || code === 'EOPNOTSUPP' || code === 'ENOSYS') {
            throw new UnsupportedHardLinkError('当前文件系统不支持硬链接，无法安全新建完整文档。请改用支持硬链接的目录。');
          }
          throw error;
        }
      }
    } finally {
      if (!moved) await fs.rm(tmp, { force: true }).catch(() => {});
    }
    return { existed, bytes: data.length, sha256: sha256(data) };
  }

  async listDir(projectRoot: string, rel: string, opts?: { maxEntries?: number }): Promise<Array<{ name: string; type: 'file' | 'dir' | 'other'; size?: number }>> {
    const resolved = await this.resolveDir(projectRoot, rel || '.');
    const cap = opts?.maxEntries ?? 200;
    const entries = await fs.readdir(resolved.absolute, { withFileTypes: true });
    const out: Array<{ name: string; type: 'file' | 'dir' | 'other'; size?: number }> = [];
    for (const entry of entries.slice(0, cap)) {
      const childRel = resolved.relative ? `${resolved.relative}/${entry.name}` : entry.name;
      if (this.denyReason(childRel)) continue;
      if (entry.isDirectory()) out.push({ name: entry.name, type: 'dir' });
      else if (entry.isFile()) {
        const size = await fs.stat(path.join(resolved.absolute, entry.name)).then((s) => s.size).catch(() => undefined);
        out.push({ name: entry.name, type: 'file', size });
      } else out.push({ name: entry.name, type: 'other' });
    }
    return out;
  }

  /** 读一个可搜索的文件;超限、二进制、非 UTF-8 或读失败返回 null。 */
  private async readSearchable(abs: string): Promise<string | null> {
    try {
      const st = await fs.stat(abs);
      if (st.size > this.maxFileBytes) return null;
      const buf = await fs.readFile(abs);
      if (buf.includes(0)) return null;
      return new TextDecoder('utf-8', { fatal: true }).decode(buf);
    } catch {
      return null;
    }
  }

  /** 在文本里逐行找 needle;打满 maxMatches 时返回 true(表示已截断)。 */
  private collectMatches(
    rel: string,
    text: string,
    needle: string,
    matches: Array<{ path: string; line: number; text: string }>,
    maxMatches: number,
  ): boolean {
    const lines = text.split(/\r?\n/);
    for (let i = 0; i < lines.length; i += 1) {
      if (!lines[i]!.includes(needle)) continue;
      matches.push({ path: rel, line: i + 1, text: lines[i]!.slice(0, 400) });
      if (matches.length >= maxMatches) return true;
    }
    return false;
  }

  /**
   * 在项目根内按行搜索文本;跳过拒止路径、二进制与非 UTF-8 文件。
   * 拒止判断用的是规范名:根与起始目录都经 canonicalPath 取过,目录链上每一步的 readdir 给的
   * 也是磁盘上的长名,所以这里的 rel 与 resolveExisting 复查用的是同一套名字。
   */
  async searchText(
    projectRoot: string,
    query: string,
    opts?: { pathPrefix?: string; maxFiles?: number; maxMatches?: number; signal?: AbortSignal },
  ): Promise<{ matches: Array<{ path: string; line: number; text: string }>; scanned: number; truncated: boolean }> {
    const root = await this.resolveProjectRoot(projectRoot);
    const needle = query.trim();
    if (!needle) throw new SandboxError('搜索词不能为空');
    if (needle.length > 200) throw new SandboxError('搜索词过长');
    const prefix = opts?.pathPrefix ? opts.pathPrefix.replace(/\\/g, '/').replace(/\/+$/, '') : '';
    if (prefix) this.assertRelative(prefix);
    const maxFiles = opts?.maxFiles ?? 500;
    const maxMatches = opts?.maxMatches ?? 50;
    const matches: Array<{ path: string; line: number; text: string }> = [];
    let scanned = 0;
    let truncated = false;
    const start = prefix ? (await this.resolveDir(projectRoot, prefix)).absolute : root;
    const stack: string[] = [start];
    while (stack.length) {
      if (opts?.signal?.aborted) throw new SandboxError('操作已取消');
      const dir = stack.pop()!;
      let entries;
      try {
        entries = await fs.readdir(dir, { withFileTypes: true });
      } catch {
        continue;
      }
      for (const entry of entries) {
        if (opts?.signal?.aborted) throw new SandboxError('操作已取消');
        const abs = path.join(dir, entry.name);
        const rel = relativePosix(root, abs);
        if (this.denyReason(rel)) continue;
        if (entry.isDirectory()) {
          if (entry.name === 'node_modules' || entry.name.startsWith('.')) continue;
          stack.push(abs);
          continue;
        }
        if (!entry.isFile()) continue;
        if (scanned >= maxFiles) {
          truncated = true;
          break;
        }
        scanned += 1;
        const text = await this.readSearchable(abs);
        if (text === null) continue;
        if (this.collectMatches(rel, text, needle, matches, maxMatches)) {
          truncated = true;
          break;
        }
      }
      if (truncated) break;
    }
    return { matches, scanned, truncated };
  }
}
