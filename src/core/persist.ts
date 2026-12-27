/**
 * 崩溃安全的持久化原语:同目录临时文件 + rename。
 *
 * 领域数据(项目 JSON、清单等)的原子写统一走这里:同一个语义(写一半崩溃不留半文件)、同一套失败清理。
 * 项目空间文档写入与备份/回收站暂存另有目录级策略(见 sandbox.ts 的 writeText、store.ts 的 publishCopy)。
 */
import { randomUUID } from 'node:crypto';
import { promises as fs } from 'node:fs';
import path from 'node:path';

export interface AtomicWriteOptions {
  /** 新建文件的权限(如密钥文件 0o600)。 */
  mode?: number;
}

/** 原子写文本或字节。 */
export async function writeFileAtomic(file: string, data: string | Uint8Array, opts?: AtomicWriteOptions): Promise<void> {
  await fs.mkdir(path.dirname(file), { recursive: true });
  // 目标名可能已经达到文件系统上限。独占创建成功后才负责清理。
  const tmp = path.join(path.dirname(file), `.project-hub-${randomUUID()}.tmp`);
  const handle = await fs.open(tmp, 'wx', opts?.mode);
  try {
    try {
      await handle.writeFile(data);
    } finally {
      await handle.close();
    }
    await fs.rename(tmp, file);
  } catch (error) {
    await fs.rm(tmp, { force: true }).catch(() => {});
    throw error;
  }
}

/** 原子写 JSON(两空格缩进,便于人读与 diff)。 */
export async function writeJsonAtomic(file: string, value: unknown): Promise<void> {
  await writeFileAtomic(file, JSON.stringify(value, null, 2));
}
