/**
 * 项目空间 I/O 的唯一归属。
 *
 * 项目空间 = 纳管目录内的项目根及其子目录。所有对它的读写删都必须经过这里,
 * 这样下列策略只有一处实现、一处测试:
 * - 路径围栏(Sandbox:realpath 必须在项目根内、拒 .. / UNC / 绝对路径 / 符号链接逃逸)
 * - 内部路径保护(中枢自己的数据目录、部署 config.json 不许经项目空间读写)
 * - 写限速、覆盖前备份、前像(WAL)、软删除进回收站
 *
 * 领域方法(项目/任务/文档)只表达「要改什么」,不直接碰 fs。
 */
import path from 'node:path';
import type { Project, ProjectDirectory } from './model.ts';
import { PreimageLog } from './preimage.ts';
import { Sandbox, SandboxError, isPathInside, normalizePath } from './sandbox.ts';
import type { ProjectStore } from './store.ts';

/**
 * 项目空间寻址需要的最小项目投影:主目录 + 目录表。
 * directories 可省略,旧调用方(只有 rootDir)仍然按主目录寻址。
 */
export type ProjectSpaceRef = Pick<Project, 'rootDir'> & { directories?: readonly ProjectDirectory[] };

/** 一次寻址的结果:已校验的真实目录根 + 剥掉 `<dirId>/` 前缀后的相对路径。 */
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

export class ProjectSpace {
  private readonly deps: ProjectSpaceDeps;

  constructor(deps: ProjectSpaceDeps) {
    this.deps = deps;
  }

  /** 受保护路径:中枢自己的数据目录与部署配置。 */
  private assertNotInternal(absPath: string): void {
    const normalized = normalizePath(absPath);
    if (isPathInside(this.deps.store.root, normalized)) {
      throw new Error('该路径属于项目中枢自身的数据(项目文件 / 审计 / 备份 / 回收站 / 经验卡),不能通过项目空间读写');
    }
    const configFile = this.deps.configFile();
    if (configFile && normalized === normalizePath(configFile)) {
      throw new Error('部署配置 config.json 不能通过项目空间修改;请在设置面板里改');
    }
  }

  /**
   * 文档寻址:默认相对主目录;以 `<dirId>/` 开头时相对该目录并剥掉前缀。
   *
   * 目录表来自项目文件,但这里不信任它:命中哪个目录都要重新经
   * Sandbox.resolveProjectRoot 校验(存在、是目录、realpath 在某个纳管根内)。
   * id 命中但目录已不再纳管时直接拒绝,不回退到主目录。
   */
  private async locate(project: ProjectSpaceRef, rel: string): Promise<LocatedPath> {
    if (typeof rel !== 'string' || !rel.trim()) throw new SandboxError('路径不能为空');
    const dirs = project.directories ?? [];
    const sep = rel.search(/[\\/]/);
    if (sep > 0) {
      const id = rel.slice(0, sep);
      const rest = rel.slice(sep + 1);
      const dir = dirs.find((d) => d.id === id);
      if (dir) {
        if (!rest.trim()) throw new SandboxError(`路径缺少 ${id}/ 之后的文件部分`);
        const root = await this.deps.sandbox().resolveProjectRoot(dir.path);
        return { root, rel: rest };
      }
    }
    return { root: project.rootDir, rel };
  }

  /** 读文本:围栏 + 内部路径保护 + 大小/编码限制。 */
  async read(project: ProjectSpaceRef, rel: string, opts?: { maxChars?: number; signal?: AbortSignal }): Promise<{ text: string; bytes: number; sha256: string; truncated: boolean }> {
    if (opts?.signal?.aborted) throw new Error('操作已取消');
    const at = await this.locate(project, rel);
    const sandbox = this.deps.sandbox();
    const resolved = await sandbox.resolveForRead(at.root, at.rel);
    this.assertNotInternal(resolved.absolute);
    return sandbox.readText(at.root, at.rel, { maxChars: opts?.maxChars });
  }

  /** 路径解析(只读),给需要自己遍历的调用方用。 */
  async resolveRead(project: ProjectSpaceRef, rel: string): Promise<{ absolute: string; relative: string; root: string }> {
    const at = await this.locate(project, rel);
    const resolved = await this.deps.sandbox().resolveForRead(at.root, at.rel);
    this.assertNotInternal(resolved.absolute);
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
    this.assertNotInternal(target.absolute);

    let existing: { sha256: string; text: string } | undefined;
    try {
      const file = await sandbox.readText(at.root, at.rel, { maxChars: 10_000_000 });
      existing = { sha256: file.sha256, text: file.text };
    } catch (error) {
      if (!(error instanceof SandboxError && /不存在/.test(error.message))) throw error;
    }
    if (existing && opts.expectedSha256 && existing.sha256 !== opts.expectedSha256) {
      throw new Error(`文档已被外部修改(当前 ${existing.sha256.slice(0, 12)}…,期望 ${opts.expectedSha256.slice(0, 12)}…)。请重新读取后再写。`);
    }
    if (opts.mode === 'create' && existing) throw new Error('文档已存在;要覆盖请用 replace,要追加请用 append');
    if (existing && !opts.overwriteOk) throw new Error('当前配置不允许覆盖已有文档(只能新建或追加)');
    const appended = existing ? (existing.text.endsWith('\n') ? existing.text + content : `${existing.text}\n${content}`) : content;
    const next = opts.mode === 'append' ? appended : content;

    let undoId: string | undefined;
    let backupId: string | undefined;
    let preimage: { id: string } | null = null;
    if (existing) {
      const resolved = await sandbox.resolveForRead(at.root, at.rel);
      // 前像 WAL:先记原内容,写成功才提交;失败则中止,崩溃时按哈希对账。
      preimage = await this.deps.preimages.begin(project.id, resolved.absolute, 'doc.write');
      // 备份清单继续保留,面板的备份恢复流程仍可用。
      backupId = (await this.deps.store.backup(project.id, resolved.absolute)).id;
    }
    let result: { existed: boolean; bytes: number; sha256: string };
    try {
      result = await sandbox.writeText(at.root, at.rel, next, { overwrite: !!existing, createParents: true });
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
    this.assertNotInternal(resolved.absolute);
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
    this.assertNotInternal(resolved.absolute);
    let current = initial;
    try {
      current = (await sandbox.readText(at.root, at.rel, { maxChars: 10_000_000 })).text;
    } catch (error) {
      if (!(error instanceof SandboxError && /不存在/.test(error.message))) throw error;
    }
    const result = await sandbox.writeText(at.root, at.rel, next(current), { overwrite: true, createParents: true });
    return { path: file, bytes: result.bytes };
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
