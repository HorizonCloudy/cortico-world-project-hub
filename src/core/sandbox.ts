/**
 * 路径围栏:项目空间的每一次文件读写都必须经过这里。
 *
 * 规则(全部 fail-closed):
 * - 目标 realpath 后必须落在项目根内,项目根又必须落在某个纳管目录内;
 * - 相对路径里不许出现 ..、盘符相对路径、UNC;绝对路径一律不受理;
 * - 命中拒止模式(密钥、VCS、依赖目录…)的路径不许读写;
 * - 超过字节上限、含 NUL 的二进制、非 UTF-8 文本一律拒绝;
 * - 写目标不许是符号链接,父目录 realpath 后必须仍在项目根内。
 */
import { createHash } from 'node:crypto';
import { promises as fs } from 'node:fs';
import path from 'node:path';

export class SandboxError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'SandboxError';
  }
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
    this.maxFileBytes = opts.maxFileBytes ?? 262144;
  }

  get rootCount(): number {
    return this.roots.length;
  }

  /** 现存的纳管根(realpath 后)。缺失的根被忽略,不会回退到别处。 */
  async existingRoots(): Promise<string[]> {
    const out: string[] = [];
    for (const root of this.roots) {
      try {
        const real = normalizePath(await fs.realpath(root));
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

  /** 项目根必须存在、是目录、realpath 后落在某个纳管根内。 */
  async resolveProjectRoot(projectRoot: string): Promise<string> {
    if (typeof projectRoot !== 'string' || !projectRoot.trim()) throw new SandboxError('项目根目录为空');
    let real: string;
    try {
      real = normalizePath(await fs.realpath(projectRoot));
    } catch {
      throw new SandboxError(`项目根目录不存在或不可读:${projectRoot}`);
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
  }

  private denyReason(rel: string): string | null {
    const segments = rel.split(/[\\/]+/).filter(Boolean);
    for (const pattern of this.deny) {
      for (const seg of segments) if (pattern.test(seg)) return pattern.source;
      if (pattern.test(segments.join('/'))) return pattern.source;
    }
    return null;
  }

  private assertAllowed(rel: string): void {
    const denied = this.denyReason(rel);
    if (denied) throw new SandboxError(`路径命中拒止规则(${denied}),不允许访问:${rel}`);
  }

  /** 已存在路径的公共校验:realpath 后仍在项目根内。 */
  private async resolveExisting(projectRoot: string, rel: string): Promise<ResolvedFile & { isFile: boolean; isDirectory: boolean }> {
    const root = await this.resolveProjectRoot(projectRoot);
    this.assertRelative(rel);
    this.assertAllowed(rel);
    const candidate = path.resolve(root, rel);
    if (!isPathInside(root, candidate)) throw new SandboxError('路径解析后越出项目根,已拒绝');
    let real: string;
    try {
      real = normalizePath(await fs.realpath(candidate));
    } catch {
      throw new SandboxError(`路径不存在:${rel}`);
    }
    if (!isPathInside(root, real)) throw new SandboxError('路径经符号链接解析后逃出项目根,已拒绝');
    const st = await fs.stat(real);
    return {
      absolute: real,
      relative: path.relative(root, real).split(path.sep).join('/'),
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

  /** 写路径:父目录必须存在(或按需创建)且解析后仍在项目根内;目标不许是符号链接。 */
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
      realDir = normalizePath(await fs.realpath(dir));
    } catch {
      throw new SandboxError(`父目录不存在:${path.dirname(rel)}`);
    }
    if (!isPathInside(root, realDir)) throw new SandboxError('父目录经符号链接解析后逃出项目根,已拒绝');
    const target = path.join(realDir, path.basename(candidate));
    try {
      const lst = await fs.lstat(target);
      if (lst.isSymbolicLink()) throw new SandboxError('目标是符号链接,拒绝写入');
      if (lst.isDirectory()) throw new SandboxError('目标是目录,不能当文件写');
      const real = normalizePath(await fs.realpath(target));
      if (!isPathInside(root, real)) throw new SandboxError('目标经符号链接解析后逃出项目根,已拒绝');
    } catch (error) {
      if (error instanceof SandboxError) throw error;
      // ENOENT:新文件,父目录已核过。
    }
    return { absolute: target, relative: path.relative(root, target).split(path.sep).join('/'), root };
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

  /** 原子写 UTF-8 文本(临时文件 + rename)。覆盖前由调用方负责备份。 */
  async writeText(
    projectRoot: string,
    rel: string,
    content: string,
    opts: { overwrite: boolean; createParents?: boolean },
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
    } catch {
      // 新文件。
    }
    if (existed && !opts.overwrite) throw new SandboxError('文件已存在,当前配置不允许覆盖');
    const tmp = `${resolved.absolute}.tmp-${process.pid}-${Date.now().toString(36)}`;
    await fs.writeFile(tmp, data);
    try {
      // TOCTOU 复检:realpath 检查之后、rename 之前,父目录或目标可能被换成链接。
      const realParent = normalizePath(await fs.realpath(path.dirname(resolved.absolute)));
      if (!isPathInside(resolved.root, realParent)) {
        throw new SandboxError('写入前复检失败:父目录已逃出项目根,已中止');
      }
      try {
        const lst = await fs.lstat(resolved.absolute);
        if (lst.isSymbolicLink()) throw new SandboxError('写入前复检失败:目标变成了符号链接,已中止');
      } catch (error) {
        if (error instanceof SandboxError) throw error;
        // ENOENT:目标仍是新文件。
      }
      await fs.rename(tmp, resolved.absolute);
    } catch (error) {
      await fs.rm(tmp, { force: true }).catch(() => {});
      throw error;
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

  /** 在项目根内按行搜索文本;跳过拒止路径、二进制与非 UTF-8 文件。 */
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
        const rel = path.relative(root, abs).split(path.sep).join('/');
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
        let text: string;
        try {
          const st = await fs.stat(abs);
          if (st.size > this.maxFileBytes) continue;
          const buf = await fs.readFile(abs);
          if (buf.includes(0)) continue;
          text = new TextDecoder('utf-8', { fatal: true }).decode(buf);
        } catch {
          continue;
        }
        const lines = text.split(/\r?\n/);
        for (let i = 0; i < lines.length; i += 1) {
          if (lines[i]!.includes(needle)) {
            matches.push({ path: rel, line: i + 1, text: lines[i]!.slice(0, 400) });
            if (matches.length >= maxMatches) {
              truncated = true;
              break;
            }
          }
        }
        if (truncated) break;
      }
      if (truncated) break;
    }
    return { matches, scanned, truncated };
  }
}
