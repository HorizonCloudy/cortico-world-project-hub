/**
 * 崩溃安全的持久化原语:同目录临时文件 + rename。
 *
 * 全仓的原子写只有这一个实现:同一个语义(写一半崩溃不留半文件)、同一套失败清理。
 * 领域存储只保留自己的 schema 与业务规则。
 */
import { promises as fs } from 'node:fs';
import path from 'node:path';

export interface AtomicWriteOptions {
  /** 新建文件的权限(如密钥文件 0o600)。 */
  mode?: number;
}

/** 原子写文本或字节。 */
export async function writeFileAtomic(file: string, data: string | Uint8Array, opts?: AtomicWriteOptions): Promise<void> {
  await fs.mkdir(path.dirname(file), { recursive: true });
  const tmp = `${file}.tmp-${process.pid}-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`;
  try {
    await fs.writeFile(tmp, data, opts?.mode === undefined ? undefined : { mode: opts.mode });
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
