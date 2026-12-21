import type { ConfigGroup } from 'cortico/core/types.ts';

/**
 * 执行档位:
 * - require-approval(默认):提案未获人类批准时,关联的执行请求由代码硬拒绝;
 *   其余委派沿用人类审批门。
 * - self-review:Agent 可自行审核后执行(跳过人类审批门),但每一笔都写审计回执。
 * 只能由人类经面板/部署配置修改,AI 没有写入口。
 */
export type ExecutionMode = 'require-approval' | 'self-review';

/** 人类在「设置与安全」面板里配置的一个外部 Harness。 */
export interface HarnessEntryConfig {
  /** 工具里引用的稳定 id,如 codex。 */
  id: string;
  /** 面板显示名。 */
  label: string;
  /** 可执行文件或命令名;不经过 shell。 */
  command: string;
  /** 参数数组;支持 {promptFile}、{projectRoot}、{runId} 三个占位符。 */
  args: string[];
  /** 工作目录:project = 项目根;managed = 第一个纳管目录。 */
  cwd: 'project' | 'managed';
  /** 本次运行超时(毫秒);0 用全局默认。 */
  timeoutMs: number;
  /** 输出上限(字节);0 用全局默认。 */
  maxOutputBytes: number;
  /** 允许传给子进程的环境变量名;其余一律过滤。 */
  envAllow: string[];
  /** 把 prompt 写进标准输入(默认 true);false 时用 {promptFile} 传文件。 */
  stdinPrompt: boolean;
}

/**
 * config.json 的 worlds.project-hub 段,默认禁用;bot 或部署可启用。
 *
 * managedDirs 与 harnesses 是自由形状数组,通用配置表单只支持二元数组,所以它们不在
 * ConfigGroup 里声明,只由本 World 的 WebUI 面板经 WorldContext.persist 写入。
 * 其余标量项都有默认值,可在设置页热改。
 */
export interface ProjectHubConfigSection {
  enabled: boolean;
  /** 新建项目时在主文件夹生成脚手架文档(AGENTS/CLAUDE/TODO/HANDOFF/THINKING/COOPANION/EVOLUTION)。 */
  scaffoldOnCreate: boolean;
  /** 任务/步骤/项目变更后自动刷新 TODO.md、HANDOFF.md 的自动区块。 */
  autoSyncDocs: boolean;
  /** 每轮对话结束后,由 host.cognition 以人设回看,有想写的才追加到部署级 THINKING.md。 */
  autoThink: boolean;
  /** 两次自动反思尝试的最小间隔(秒),防刷屏。 */
  autoThinkMinIntervalSec: number;
  /** 人类纳管的根目录;AI 只能在这些目录之内读写。 */
  managedDirs: string[];
  /** 在默认拒止表之外追加的路径模式(按路径段匹配,支持 *)。人类专属。 */
  extraDenyPatterns: string[];
  /** 人类批准的外部 Harness 白名单。 */
  harnesses: HarnessEntryConfig[];
  /** 是否监控已登记文档的变化。 */
  docWatchEnabled: boolean;
  /** 文档监控的定时扫描间隔(秒);改动需重启 World 生效。 */
  docWatchIntervalSec: number;
  /** 单个文档/导出文件的字节上限。 */
  maxFileBytes: number;
  /** 每分钟最多几次写操作。 */
  maxWritesPerMinute: number;
  /** 允许覆盖已有文档(覆盖前总是备份)。关掉后只能新建或追加。 */
  allowOverwrite: boolean;
  /** 允许把文档软删到回收站。关掉后 proj_doc_delete 一律拒绝。 */
  allowSoftDelete: boolean;
  /** Harness 委派是否必须由人类批准。 */
  harnessRequireApproval: boolean;
  /** 执行档位;默认 require-approval,self-review 会跳过人类审批门但必须写回执。 */
  executionMode: ExecutionMode;
  /** Harness 默认超时(毫秒)。 */
  harnessTimeoutMs: number;
  /** Harness 输出默认上限(字节)。 */
  harnessMaxOutputBytes: number;
  /** AI 同时占用的「待审 + 运行中」委派数上限;人类不受限。 */
  harnessMaxActive: number;
  /** Harness 可用性自动扫描间隔(秒);0 关闭。 */
  harnessHealthIntervalSec: number;
  /** 向量检索后端:off 关闭;ollama 用本机 Ollama;api 用 OpenAI 兼容的嵌入接口。 */
  embeddingBackend: 'off' | 'ollama' | 'api';
  /** 嵌入模型名(如 nomic-embed-text、text-embedding-3-small)。 */
  embeddingModel: string;
  /** 后端地址:Ollama 例如 http://127.0.0.1:11434;api 后端填到 /v1 为止。 */
  embeddingEndpoint: string;
  /** api 后端用的密钥名:值只从部署环境读,不入库。 */
  embeddingSecret: string;
  /** 审计日志保留天数。 */
  auditRetentionDays: number;
}

export const PROJECT_HUB_DEFAULTS: ProjectHubConfigSection = {
  enabled: false,
  scaffoldOnCreate: true,
  autoSyncDocs: true,
  autoThink: true,
  autoThinkMinIntervalSec: 300,
  managedDirs: [],
  extraDenyPatterns: [],
  harnesses: [],
  docWatchEnabled: true,
  docWatchIntervalSec: 30,
  maxFileBytes: 262144,
  maxWritesPerMinute: 20,
  allowOverwrite: true,
  allowSoftDelete: true,
  harnessRequireApproval: true,
  executionMode: 'require-approval',
  harnessTimeoutMs: 120000,
  harnessMaxOutputBytes: 262144,
  harnessMaxActive: 8,
  harnessHealthIntervalSec: 60,
  embeddingBackend: 'ollama',
  embeddingModel: 'nomic-embed-text',
  embeddingEndpoint: 'http://127.0.0.1:11434',
  embeddingSecret: 'PROJECT_HUB_EMBEDDING_KEY',
  auditRetentionDays: 30,
};

/** 默认值要深拷贝:数组和对象不能在多个实例之间共享。 */
export function projectHubDefaults(): ProjectHubConfigSection {
  return {
    ...PROJECT_HUB_DEFAULTS,
    managedDirs: [],
    extraDenyPatterns: [],
    harnesses: [],
  };
}

/** World 配置的 JSON Schema 声明;路径都落在 worlds.project-hub 段内。 */
export const PROJECT_HUB_CONFIG_GROUP: ConfigGroup = {
  id: 'world:project-hub',
  owner: 'world:project-hub',
  schema: {
    type: 'object',
    title: '项目与提案',
    description: '纳管目录与 Harness 白名单在「设置与安全」面板里管理;这里是可以直接调的标量项。',
    properties: {
      'worlds.project-hub.scaffoldOnCreate': {
        type: 'boolean',
        title: '新建项目时生成文档脚手架',
        description: '在主文件夹初始化 AGENTS.md、CLAUDE.md、TODO.md、HANDOFF.md、THINKING.md、COOPANION.md、EVOLUTION.md;已存在的文件不覆盖。',
        'x-hot': true,
      },
      'worlds.project-hub.autoSyncDocs': {
        type: 'boolean',
        title: '变更后自动同步文档',
        description: '任务、步骤或项目属性变化后,自动刷新 TODO.md、HANDOFF.md 的自动区块(手写区不动)。',
        'x-hot': true,
      },
      'worlds.project-hub.autoThink': {
        type: 'boolean',
        title: '每轮结束自动反思',
        description: '借助 host.cognition 以人设回看这一轮:有想写的才追加到部署级 THINKING.md,回复 SKIP 则不写;宿主没有该通道时不写。',
        'x-hot': true,
      },
      'worlds.project-hub.autoThinkMinIntervalSec': {
        type: 'integer',
        title: '自动反思最小间隔',
        description: '两次自动反思尝试之间至少间隔多少秒,避免每轮都追问。',
        minimum: 30,
        maximum: 86400,
        'x-suffix': '秒',
        'x-hot': true,
      },
      'worlds.project-hub.docWatchEnabled': {
        type: 'boolean',
        title: '监控文档变化',
        description: '开启后,已登记文档被外部改动会作为事件通知对话。',
        'x-hot': true,
      },
      'worlds.project-hub.docWatchIntervalSec': {
        type: 'integer',
        title: '文档扫描间隔',
        description: '定时哈希扫描的间隔(秒),作为 fs.watch 的兜底。改动需重启 World 生效。',
        minimum: 5,
        maximum: 3600,
        'x-suffix': '秒',
        'x-hot': false,
      },
      'worlds.project-hub.maxFileBytes': {
        type: 'integer',
        title: '单文件字节上限',
        description: '读写文档、导出数据的硬上限;超过一律拒绝。',
        minimum: 1024,
        maximum: 10485760,
        'x-suffix': '字节',
        'x-hot': true,
      },
      'worlds.project-hub.maxWritesPerMinute': {
        type: 'integer',
        title: '每分钟写操作上限',
        description: 'AI 与人类的文档写操作共用的限速。',
        minimum: 1,
        maximum: 600,
        'x-hot': true,
      },
      'worlds.project-hub.allowOverwrite': {
        type: 'boolean',
        title: '允许覆盖已有文档',
        description: '覆盖前总会先备份。关掉后只能新建或追加。',
        'x-warning': true,
        'x-hot': true,
      },
      'worlds.project-hub.allowSoftDelete': {
        type: 'boolean',
        title: '允许软删除文档',
        description: '删除只会移进回收站,可在面板恢复。关掉后禁止删除。',
        'x-warning': true,
        'x-hot': true,
      },
      'worlds.project-hub.harnessRequireApproval': {
        type: 'boolean',
        title: 'Harness 委派需要人类批准',
        description: '关掉后 AI 可以直接启动白名单里的外部命令,风险显著提高。',
        'x-warning': true,
        'x-hot': true,
      },
      'worlds.project-hub.executionMode': {
        type: 'string',
        title: '执行档位',
        description:
          'require-approval:提案未获批准时拒绝关联执行,其余委派等人类批准;self-review:Agent 自行审核后执行,跳过人类审批门,但每一笔都写审计回执,事后可查。',
        enum: ['require-approval', 'self-review'],
        'x-hot': true,
      },
      'worlds.project-hub.harnessTimeoutMs': {
        type: 'integer',
        title: 'Harness 默认超时',
        description: '超时后强制结束子进程。',
        minimum: 1000,
        maximum: 3600000,
        'x-suffix': '毫秒',
        'x-hot': true,
      },
      'worlds.project-hub.harnessMaxOutputBytes': {
        type: 'integer',
        title: 'Harness 输出上限',
        description: '超过上限的输出被截断,完整部分写进运行日志文件。',
        minimum: 4096,
        maximum: 10485760,
        'x-suffix': '字节',
        'x-hot': true,
      },
      'worlds.project-hub.harnessMaxActive': {
        type: 'integer',
        title: 'AI 并发委派上限',
        description: 'AI 同时占用的待审 + 运行中委派数上限;人类操作不受限。',
        minimum: 1,
        maximum: 64,
        'x-hot': true,
      },
      'worlds.project-hub.harnessHealthIntervalSec': {
        type: 'integer',
        title: 'Harness 可用性扫描间隔',
        description: '每隔多久静态探测一次白名单命令是否可用;只在状态变化时通知。0 关闭。',
        minimum: 0,
        maximum: 3600,
        'x-suffix': '秒',
      },
      'worlds.project-hub.embeddingBackend': {
        type: 'string',
        title: '向量检索后端',
        description: 'off 关闭;ollama 用本机 Ollama(本地、免费、推荐默认);api 用 OpenAI 兼容的嵌入接口(语义最好,需要密钥,卡的内容会发给对方)。',
        enum: ['off', 'ollama', 'api'],
        'x-hot': true,
      },
      'worlds.project-hub.embeddingModel': {
        type: 'string',
        title: '嵌入模型',
        description: '如 nomic-embed-text(Ollama)或 text-embedding-3-small(api)。',
        'x-hot': true,
      },
      'worlds.project-hub.embeddingEndpoint': {
        type: 'string',
        title: '嵌入服务地址',
        description: 'Ollama 例如 http://127.0.0.1:11434;api 后端填到 /v1 为止。',
        'x-hot': true,
      },
      'worlds.project-hub.embeddingSecret': {
        type: 'string',
        title: 'api 后端的密钥名',
        description: '只写变量名;密钥值由部署环境提供,不入库。',
        'x-hot': true,
      },
      'worlds.project-hub.auditRetentionDays': {
        type: 'integer',
        title: '审计保留天数',
        description: '启动时清理更早的审计记录。',
        minimum: 1,
        maximum: 3650,
        'x-suffix': '天',
        'x-hot': true,
      },
    },
  },
};
