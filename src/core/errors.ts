/**
 * 统一错误形状:工具失败回执都带 code 与 nextAction,模型知道下一步做什么。
 *
 * Core 只把 handler 抛错转成失败回执,所以在工具绑定层(bindTools)统一归类包装,
 * 不用逐个 throw 点改。分类只做「已知类别 → 固定建议」的映射,不隐藏原始错误文本。
 */
import { ExperienceError } from './experience.ts';
import { DocumentConflictError, SandboxError, UnsupportedHardLinkError } from './sandbox.ts';
import { RevisionConflictError } from './store.ts';

export interface ForgeErrorPayload {
  code: string;
  message: string;
  nextAction: string;
}

export class ForgeError extends Error {
  readonly code: string;
  readonly nextAction: string;

  constructor(code: string, message: string, nextAction: string) {
    super(message);
    this.name = 'ForgeError';
    this.code = code;
    this.nextAction = nextAction;
  }
}

/** 人类专属操作的统一拒绝:code 在抛出点就定下来,不靠文案被正则猜中。 */
export function humanOnly(message: string): ForgeError {
  return new ForgeError('PROJECT_HUMAN_ONLY', message, '请人类在「项目与提案」面板里完成这一步');
}

/** 把错误映射成稳定的 code + 可执行的下一步;未知错误给通用兜底。 */
export function classifyError(error: unknown): ForgeErrorPayload {
  if (error instanceof ForgeError) return { code: error.code, message: error.message, nextAction: error.nextAction };
  const message = error instanceof Error ? error.message : String(error);
  if (error instanceof RevisionConflictError) {
    return { code: 'PROJECT_REVISION_CONFLICT', message, nextAction: '重新读取项目(revision 已变化)后再改' };
  }
  if (error instanceof DocumentConflictError) {
    return { code: 'PROJECT_DOC_CONFLICT', message, nextAction: '重新读取文档或项目后再写;同步冲突请等编辑结束后重试同步' };
  }
  if (error instanceof UnsupportedHardLinkError) {
    return { code: 'PROJECT_HARDLINK_UNSUPPORTED', message, nextAction: '请改用支持硬链接的目录,再重试新建或补建文档' };
  }
  if (error instanceof SandboxError) {
    return { code: 'PROJECT_PATH_DENIED', message, nextAction: '确认路径在纳管目录内、是相对路径,且未命中拒止表' };
  }
  if (error instanceof ExperienceError) {
    return { code: 'PROJECT_EXPERIENCE_INVALID', message, nextAction: '按经验卡的字段与上限要求修正后重试' };
  }
  // 人类专属操作的拒绝用 humanOnly() 在抛出点直接给 ForgeError,不再按文案猜。
  if (/已登记/.test(message)) {
    return { code: 'PROJECT_ALREADY_REGISTERED', message, nextAction: '用 proj_list 找到已有项目,或换一个目录' };
  }
  if (/白名单/.test(message)) {
    return { code: 'PROJECT_HARNESS_NOT_ALLOWED', message, nextAction: '用 proj_harness_list 查看可用项,或请人类在面板配置白名单' };
  }
  if (/host\.cognition|cognition 通道/.test(message)) {
    return { code: 'PROJECT_HARNESS_UNAVAILABLE', message, nextAction: '改用外部 CLI Harness,或请人类在宿主里提供认知通道' };
  }
  if (/冷却中/.test(message)) {
    return { code: 'PROJECT_HARNESS_COOLING', message, nextAction: '等冷却结束再试,或请人类检查该 Harness 的命令与依赖' };
  }
  if (/频繁/.test(message)) {
    return { code: 'PROJECT_RATE_LIMITED', message, nextAction: '等一分钟再试,或减少写操作' };
  }
  if (/不存在/.test(message)) {
    return { code: 'PROJECT_NOT_FOUND', message, nextAction: '用 proj_list / proj_show 确认 id 是否正确' };
  }
  return { code: 'PROJECT_TOOL_FAILED', message, nextAction: '看错误原文;可以重试,或把问题交给人类' };
}

/** 失败回执用的统一文本:原始信息一字不删,前面加 code,后面加下一步。 */
export function formatError(error: unknown): string {
  const payload = classifyError(error);
  return `[${payload.code}] ${payload.message}\n下一步:${payload.nextAction}`;
}
