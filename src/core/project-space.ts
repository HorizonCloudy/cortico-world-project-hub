/**
 * 项目空间 I/O 的唯一归属。
 *
 * 项目空间 = 纳管目录内的项目根及其附加目录。所有对它的读写删都必须经过这里,
 * 这样下列策略只有一处实现、一处测试:
 * - 路径围栏(Sandbox:realpath 必须在项目根内、拒 .. / UNC / 绝对路径 / 符号链接逃逸)
 * - 内部路径保护(中枢自己的数据目录、部署 config.json 不许经项目空间读写,搜索也不返回)
 * - 写限速、覆盖前备份、前像(WAL)、软删除进回收站
 *
 * 文档寻址只有两种写法:裸相对路径 = 主目录;`@<dirId>/<相对路径>` = 该目录(语法见 model.ts)。
 *
 * 领域方法(项目/任务/文档)只表达「要改什么」,不直接碰 fs。
 */
import path from 'node:path';
import { MAIN_DIR_ID, parseDirectoryAddress, type Project, type ProjectDirectory } from './model.ts';
import { PreimageLog } from './preimage.ts';
import { DocumentConflictError, Sandbox, SandboxError, canonicalPath, isPathInside, normalizePath, samePath } from './sandbox.ts';
import type { ProjectStore } from './store.ts';

/**
 * 项目空间寻址需要的最小项目投影:主目录 + 目录表。
 * directories 可省略,旧调用方(只有 rootDir)仍然按主目录寻址裸路径。
 */
export type ProjectSpaceRef = Pick<Project, 'rootDir'> & { directories?: readonly ProjectDirectory[] };

/** 一次寻址的结果:已校验的真实目录根 + 剥掉 `@<dirId>/` 前缀后的相对路径。 */
interface LocatedPath {
  root: string;
  rel: string;
}

export interface ProjectSpaceDeps {
  sandbox: () => Sandbox;
  store: ProjectStore;
  preimages: PreimageLog;
  /** 人类配置的 config.json 绝对路径;它不能被项目空间改写。 */
  configFile: () => string;
  /** 写操作限速(每分钟上限),由调用方按配置实现。 */
  rateLimit: () => void;
}

export interface SpaceWriteResult {
  path: string;
  mode: 'create' | 'replace' | 'append';
  bytes: number;
  sha256: string;
  existed: boolean;
  /** 覆盖写入时的前像 id;人类可在面板撤销。 */
  undoId?: string;
  /** 覆盖写入时的备份 id。 */
  backupId?: string;
}

export interface SpaceWriteOptions {
  mode: 'create' | 'replace' | 'append';
  expectedSha256?: string;
  /** 当前配置是否允许覆盖已有文件。 */
  overwriteOk: boolean;
  signal?: AbortSignal;
}

export interface SpaceSearchOptions {
  /** 以 `@<id>/` 开头只搜该目录;否则对输出路径做前缀过滤。 */
  pathPrefix?: string;
  signal?: AbortSignal;
}

export interface SpaceSearchResult {
  matches: Array<{ path: string; line: number; text: string }>;
  scanned: number;
  truncated: boolean;
}

/** 单次搜索跨全部目录合计的命中上限。 */
const SEARCH_MAX_MATCHES = 50;

/** 内部受保护路径的各种写法:规范形式与原始写法都比。 */
interface InternalPaths {
  store: string[];
  config: string[];
}

export class ProjectSpace {
  private readonly deps: ProjectSpaceDeps;
  /** 取到规范形式后缓存;数据目录还没建时不缓存,下次再取。 */
  private internal: InternalPaths | null = null;

  constructor(deps: ProjectSpaceDeps) {
    this.deps = deps;
  }

  /**
   * 内部路径的比对基准。项目空间给出的都是规范路径(经 realpath,8.3 短名、大小写已归一),
   * 数据目录若配置成别的写法(短名、符号链接、大小写不同),不取规范形式就比不上。
   */
  private async internalPaths(): Promise<InternalPaths> {
    if (this.internal) return this.internal;
    const forms = async (p: string): Promise<{ paths: string[]; canonical: boolean }> => {
      const raw = normalizePath(p);
      try {
        return { paths: [await canonicalPath(p), raw], canonical: true };
      } catch {
        // 还不存在或不可解析:这次先按原始写法比。
        return { paths: [raw], canonical: false };
      }
    };
    const store = await forms(this.deps.store.root);
    const configFile = this.deps.configFile();
    const config = configFile ? await forms(configFile) : { paths: [], canonical: true };
    const next = { store: store.paths, config: config.paths };
    // 数据目录必须取到规范形式才缓存:它在挂载后才建,建好之前按原始写法比只是权宜。
    if (store.canonical) this.internal = next;
    return next;
  }

  /** 受保护路径:中枢自己的数据目录与部署配置。 */
  private internalReason(absPath: string, internal: InternalPaths): string | null {
    const target = normalizePath(absPath);
    if (internal.store.some((p) => isPathInside(p, target))) {
      return '该路径属于项目中枢自身的数据(项目文件 / 审计 / 备份 / 回收站 / 经验卡),不能通过项目空间读写';
    }
    if (internal.config.some((p) => isPathInside(p, target))) {
      return '部署配置 config.json 不能通过项目空间修改;请在设置面板里改';
    }
    return null;
  }

  private async assertNotInternal(absPath: string): Promise<void> {
    const reason = this.internalReason(absPath, await this.internalPaths());
    if (reason) throw new Error(reason);
  }

  /**
   * 文档寻址,所有读写入口(读、写、追加、删除、路径解析、搜索)共用:
   * - 裸相对路径 = 主目录;首段恰好等于某个目录 id 也不算寻址,`main/x.md` 指主目录下真实的 main/ 子目录。
   * - `@<dirId>/<相对路径>` = 该目录,前缀剥掉后再交给 Sandbox。
   *
   * 目录表来自项目文件,但这里不信任它:命中哪个目录都要重新经
   * Sandbox.resolveProjectRoot 校验(存在、是目录、realpath 在某个纳管根内)。
   * `@` 之后的 id 不在目录表里直接拒绝,绝不回落到主目录——否则目录移除后继续写旧路径,
   * 会在主目录里造出孤儿目录;id 命中但目录已不再纳管时同样拒绝。
   */
  private async locate(project: ProjectSpaceRef, rel: string): Promise<LocatedPath> {
    if (typeof rel !== 'string' || !rel.trim()) throw new SandboxError('路径不能为空');
    const address = parseDirectoryAddress(rel);
    if (!address) return { root: project.rootDir, rel };
    const dir = (project.directories ?? []).find((d) => d.id === address.id);
    if (!dir) throw new SandboxError(`目录不存在或已移除:${address.id}`);
    if (!address.rest.trim()) throw new SandboxError(`路径缺少 @${address.id}/ 之后的文件部分`);
    const root = await this.deps.sandbox().resolveProjectRoot(dir.path);
    return { root, rel: address.rest };
  }

  /** 读文本:围栏 + 内部路径保护 + 大小/编码限制。 */
  async read(project: ProjectSpaceRef, rel: string, opts?: { maxChars?: number; signal?: AbortSignal }): Promise<{ text: string; bytes: number; sha256: string; truncated: boolean }> {
    if (opts?.signal?.aborted) throw new Error('操作已取消');
    const at = await this.locate(project, rel);
    const sandbox = this.deps.sandbox();
    const resolved = await sandbox.resolveForRead(at.root, at.rel);
    await this.assertNotInternal(resolved.absolute);
    return sandbox.readText(at.root, at.rel, { maxChars: opts?.maxChars });
  }

  /** 路径解析(只读),给需要自己遍历的调用方用。 */
  async resolveRead(project: ProjectSpaceRef, rel: string): Promise<{ absolute: string; relative: string; root: string }> {
    const at = await this.locate(project, rel);
    const resolved = await this.deps.sandbox().resolveForRead(at.root, at.rel);
    await this.assertNotInternal(resolved.absolute);
    return resolved;
  }

  /**
   * 原子写文本。覆盖已有文件时先记前像与备份;失败则中止前像,不留半提交状态。
   */
  async write(project: Pick<Project, 'id'> & ProjectSpaceRef, rel: string, content: string, opts: SpaceWriteOptions): Promise<SpaceWriteResult> {
    if (opts.signal?.aborted) throw new Error('操作已取消');
    if (typeof content !== 'string') throw new Error('content 必须是字符串');
    if (content.includes('\u0000')) throw new Error('content 含 NUL 字符');
    this.deps.rateLimit();
    const at = await this.locate(project, rel);
    const sandbox = this.deps.sandbox();
    const target = await sandbox.resolveForWrite(at.root, at.rel, { createParents: true });
    await this.assertNotInternal(target.absolute);

    let existing: { sha256: string; text: string } | undefined;
    try {
      const file = await sandbox.readText(at.root, at.rel, { maxChars: 10_000_000 });
      existing = { sha256: file.sha256, text: file.text };
    } catch (error) {
      if (!(error instanceof SandboxError && /不存在/.test(error.message))) throw error;
    }
    if (!existing && opts.expectedSha256) throw new DocumentConflictError('文档已被移除，请重新读取后再写。');
    if (existing && opts.expectedSha256 && existing.sha256 !== opts.expectedSha256) {
      throw new DocumentConflictError(`文档已被外部修改(当前 ${existing.sha256.slice(0, 12)}…,期望 ${opts.expectedSha256.slice(0, 12)}…)。请重新读取后再写。`);
    }
    if (opts.mode === 'create' && existing) throw new DocumentConflictError('文档已存在;要覆盖请用 replace,要追加请用 append');
    if (existing && !opts.overwriteOk) throw new Error('当前配置不允许覆盖已有文档(只能新建或追加)');
    const appended = existing ? (existing.text.endsWith('\n') ? existing.text + content : `${existing.text}\n${content}`) : content;
    const next = opts.mode === 'append' ? appended : content;

    let undoId: string | undefined;
    let backupId: string | undefined;
    let preimage: { id: string } | null = null;
    if (existing) {
      const resolved = await sandbox.resolveForRead(at.root, at.rel);
      // 备份失败时目标尚未写入，不能留下重启时可能误判的 pending 记录。
      const backup = await this.deps.store.backup(project.id, resolved.absolute);
      backupId = backup.id;
      preimage = await this.deps.preimages.begin(project.id, resolved.absolute, 'doc.write', backup.backupPath);
    }
    let result: { existed: boolean; bytes: number; sha256: string };
    try {
      result = await sandbox.writeText(at.root, at.rel, next, { overwrite: !!existing, createParents: true, expectedSha256: opts.expectedSha256 });
    } catch (error) {
      if (preimage) await this.deps.preimages.mark(preimage.id, 'aborted', 'write failed');
      throw error;
    }
    if (preimage) {
      await this.deps.preimages.mark(preimage.id, 'committed');
      undoId = preimage.id;
    }
    return { path: rel, mode: opts.mode, bytes: result.bytes, sha256: result.sha256, existed: result.existed, undoId, backupId };
  }

  /** 软删除:进回收站,返回条目 id。 */
  async delete(project: Pick<Project, 'id'> & ProjectSpaceRef, rel: string, expectedSha256: string | undefined, opts: { softDeleteOk: boolean }): Promise<{ trashId: string; trashedPath: string }> {
    if (!opts.softDeleteOk) throw new Error('当前配置不允许删除文档');
    this.deps.rateLimit();
    const at = await this.locate(project, rel);
    const sandbox = this.deps.sandbox();
    const file = await sandbox.readText(at.root, at.rel, { maxChars: 1 });
    if (expectedSha256 && file.sha256 !== expectedSha256) {
      throw new Error(`文档已被外部修改(当前 ${file.sha256.slice(0, 12)}…,期望 ${expectedSha256.slice(0, 12)}…)。请重新读取。`);
    }
    const resolved = await sandbox.resolveForRead(at.root, at.rel);
    await this.assertNotInternal(resolved.absolute);
    const entry = await this.deps.store.trash(project.id, resolved.absolute, `doc-delete:${rel}`);
    return { trashId: entry.id, trashedPath: entry.trashedPath };
  }

  /**
   * 读-改-写:文件不存在就用初始文本。用于日记、记录、经验这类只追加的文档。
   * 同样受限速与内部路径保护,但不产生前像/备份(它们是追加,不覆盖语义)。
   */
  async append(project: ProjectSpaceRef, file: string, initial: string, next: (current: string) => string): Promise<{ path: string; bytes: number }> {
    this.deps.rateLimit();
    const at = await this.locate(project, file);
    const sandbox = this.deps.sandbox();
    const resolved = await sandbox.resolveForWrite(at.root, at.rel, { createParents: true });
    await this.assertNotInternal(resolved.absolute);
    let current: { text: string; sha256: string } | undefined;
    try {
      current = await sandbox.readText(at.root, at.rel, { maxChars: 10_000_000 });
    } catch (error) {
      if (!(error instanceof SandboxError && /不存在/.test(error.message))) throw error;
    }
    // 初次追加也要独占新建。已有文件只允许写回读取时的版本。
    const result = await sandbox.writeText(at.root, at.rel, next(current?.text ?? initial), {
      overwrite: !!current,
      createParents: true,
      expectedSha256: current?.sha256,
    });
    return { path: file, bytes: result.bytes };
  }

  /**
   * 在项目的全部目录里按行搜索;失效(不再纳管)的目录跳过。
   * - 结果路径:主目录是裸相对路径,其他目录带 `@<id>/` 前缀,可以直接拿去 read / write;
   * - 每条命中的绝对路径过内部路径保护:中枢数据目录(哪怕就在项目根之内)不出现在结果里;
   * - pathPrefix 以 `@<id>/` 开头只搜该目录;否则对输出路径做前缀过滤——附加目录的结果都以 `@`
   *   开头,裸前缀只可能命中主目录,所以直接只搜主目录。
   * 一个能搜的目录都没有时抛出它的错误,不静默返回空结果。
   */
  async search(project: ProjectSpaceRef, query: string, opts?: SpaceSearchOptions): Promise<SpaceSearchResult> {
    const sandbox = this.deps.sandbox();
    const dirs = project.directories?.length ? project.directories : [{ id: MAIN_DIR_ID, path: project.rootDir }];
    const isMain = (dir: ProjectDirectory): boolean => samePath(dir.path, project.rootDir);
    const main = dirs.find(isMain) ?? dirs[0]!;
    const rawPrefix = opts?.pathPrefix ? opts.pathPrefix.replace(/\\/g, '/') : '';
    // 先按带尾斜杠的原样解析寻址:`@d_x/` 表示整个目录;去掉尾斜杠再解析就不成形了。
    const address = parseDirectoryAddress(rawPrefix);
    const prefix = rawPrefix.replace(/\/+$/, '');

    let targets: readonly ProjectDirectory[];
    let inner: string | undefined;
    if (address) {
      const dir = dirs.find((d) => d.id === address.id);
      if (!dir) throw new SandboxError(`目录不存在或已移除:${address.id}`);
      targets = [dir];
      inner = address.rest || undefined;
    } else if (prefix) {
      targets = [main];
      inner = prefix;
    } else {
      targets = dirs;
    }

    const result: SpaceSearchResult = { matches: [], scanned: 0, truncated: false };
    let firstError: unknown;
    let searched = 0;
    for (const dir of targets) {
      if (opts?.signal?.aborted) throw new SandboxError('操作已取消');
      let realRoot: string;
      try {
        realRoot = await sandbox.resolveProjectRoot(dir.path);
      } catch (error) {
        // 失效目录(被移出纳管清单、已删除)跳过,不拖垮整次搜索。
        if (!(error instanceof SandboxError)) throw error;
        firstError ??= error;
        continue;
      }
      searched += 1;
      const found = await sandbox.searchText(dir.path, query, { pathPrefix: inner, maxMatches: SEARCH_MAX_MATCHES, signal: opts?.signal });
      result.scanned += found.scanned;
      result.truncated ||= found.truncated;
      const qualify = (rel: string): string => (isMain(dir) ? rel : `@${dir.id}/${rel}`);
      const internal = await this.internalPaths();
      for (const match of found.matches) {
        if (this.internalReason(path.resolve(realRoot, match.path), internal)) continue;
        result.matches.push({ ...match, path: qualify(match.path) });
        if (result.matches.length >= SEARCH_MAX_MATCHES) {
          result.truncated = true;
          break;
        }
      }
      if (result.truncated) break;
    }
    if (!searched) throw firstError ?? new SandboxError('没有可搜索的目录');
    return result;
  }

  /** 撤销一次写入(人类专属在调用方把关)。 */
  async undo(id: string): Promise<{ restoredTo: string; redoId?: string }> {
    return this.deps.preimages.undo(id);
  }

  /** 最近可撤销的写入。 */
  async listUndo(): Promise<Array<{ id: string; ts: string; targetPath: string; status: string }>> {
    return (await this.deps.preimages.list()).filter((r) => r.status === 'committed' || r.status === 'undone');
  }

  /** 项目根必须落在纳管目录内(给需要真实根的调用方)。 */
  async projectRoot(project: Pick<Project, 'rootDir'>): Promise<string> {
    return this.deps.sandbox().resolveProjectRoot(project.rootDir);
  }

  /** 纳管根内的路径解析(用于创建项目文件夹这类不针对某个项目的操作)。 */
  async resolveManaged(parentDir: string): Promise<string> {
    return this.deps.sandbox().resolveProjectRoot(parentDir);
  }

  /** 给导出/导入用的 JSON 序列化小工具无关;保留 path 语义统一。 */
  joinRoot(rootDir: string, ...parts: string[]): string {
    return path.join(rootDir, ...parts);
  }
}
