import { describe, expect, it } from 'vitest';
import { classifyError } from '../src/core/errors.ts';
import { DocumentConflictError, SandboxError, UnsupportedHardLinkError } from '../src/core/sandbox.ts';

describe('错误归类', () => {
  it('硬链接不可用、文档冲突与路径拒绝各自给出错误码和下一步', () => {
    expect(classifyError(new UnsupportedHardLinkError('当前文件系统不支持硬链接'))).toMatchObject({
      code: 'PROJECT_HARDLINK_UNSUPPORTED',
      nextAction: expect.stringContaining('硬链接'),
    });
    expect(classifyError(new DocumentConflictError('文档已被外部修改，请重新读取后再写。'))).toMatchObject({
      code: 'PROJECT_DOC_CONFLICT',
      nextAction: expect.stringContaining('重新读取'),
    });
    expect(classifyError(new SandboxError('路径命中拒止规则')).code).toBe('PROJECT_PATH_DENIED');
  });
});
