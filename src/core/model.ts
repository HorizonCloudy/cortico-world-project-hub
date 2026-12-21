/**
 * 项目中枢的纯数据模型:实体类型、上限、校验与摘要。不碰文件系统。
 *
 * 所有从磁盘读回的 JSON 都经 parseProject 逐字段重建,不把原始对象直接交给调用方:
 * 这样坏数据 fail-closed,也不会把 __proto__ 之类的键带进运行时对象。
 */
import { randomBytes } from 'node:crypto';

/** 主目录的固定 id;`@main/…` 是显式寻址主目录的写法(裸路径本来就相对主目录)。 */
export const MAIN_DIR_ID = 'main';

/**
 * 目录寻址:`@<dirId>/<相对路径>`。`@` 不是常见的文件名首字符,所以裸路径的首段永远只是目录名,
 * 存量项目里真实的 `main/x.md` 不会再被当成目录前缀。
 */
const DIRECTORY_ADDRESS = /^@([^/\\]+)[\\/]/;

/** 目录 id 只许字母、数字、下划线与连字符:它要当 `@<id>/` 前缀用,不能带分隔符或空白。 */
const DIRECTORY_ID = /^[A-Za-z0-9_-]{1,64}$/;

/** 解析目录寻址前缀;不是 `@<id>/` 形式时返回 null。 */
export function parseDirectoryAddress(rel: string): { id: string; rest: string } | null {
  if (typeof rel !== 'string') return null;
  const match = DIRECTORY_ADDRESS.exec(rel);
  return match ? { id: match[1]!, rest: rel.slice(match[0].length) } : null;
}

/** 路径是否以 `@<id>/` 的目录寻址形式书写。 */
export function isDirectoryAddressed(rel: string): boolean {
  return parseDirectoryAddress(rel) !== null;
}

export const PROJECT_STATUSES = ['idea', 'proposal', 'active', 'paused', 'done', 'archived'] as const;
export type ProjectStatus = (typeof PROJECT_STATUSES)[number];

export const STEP_STATUSES = ['todo', 'doing', 'blocked', 'done'] as const;
export type StepStatus = (typeof STEP_STATUSES)[number];

export const TODO_STATUSES = ['todo', 'doing', 'blocked', 'review', 'done'] as const;
export type TodoStatus = (typeof TODO_STATUSES)[number];

export const PROPOSAL_STATUSES = ['draft', 'review', 'approved', 'rejected'] as const;
export type ProposalStatus = (typeof PROPOSAL_STATUSES)[number];

/** 提案通过后的裁决结果;只有人类能写。 */
export const VERDICTS = ['pass', 'partial', 'fail', 'rolled_back'] as const;
export type Verdict = (typeof VERDICTS)[number];

export function isVerdict(value: unknown): value is Verdict {
  return typeof value === 'string' && (VERDICTS as readonly string[]).includes(value);
}

export const PRIORITIES = ['low', 'normal', 'high', 'urgent'] as const;
export type Priority = (typeof PRIORITIES)[number];

export const ACTORS = ['ai', 'human', 'harness'] as const;
export type Actor = (typeof ACTORS)[number];

/** 一份项目文件里各类条目的上限;超过就拒绝,不静默截断。 */
export const LIMITS = {
  name: 120,
  summary: 2000,
  title: 200,
  body: 40000,
  detail: 8000,
  tag: 40,
  tags: 20,
  path: 400,
  directories: 20,
  steps: 200,
  todos: 2000,
  proposals: 500,
  docs: 500,
  decisions: 100,
} as const;

export interface Step {
  id: string;
  title: string;
  status: StepStatus;
  order: number;
  createdAt: string;
  updatedAt: string;
}

export interface Todo {
  id: string;
  title: string;
  detail?: string;
  status: TodoStatus;
  priority: Priority;
  stepId?: string;
  /** 这条任务是 AI 拆的、人类建的,还是 Harness 回报的。 */
  source: Actor;
  createdAt: string;
  updatedAt: string;
  doneAt?: string;
}

export interface Decision {
  id: string;
  at: string;
  actor: 'human' | 'ai';
  summary: string;
  outcome: 'approved' | 'rejected' | 'noted';
}

export interface Proposal {
  id: string;
  title: string;
  body: string;
  status: ProposalStatus;
  decisions: Decision[];
  /** 通过前必须写的预测:预期发生什么、用什么指标判断。 */
  prediction?: string;
  /** 观察窗(小时),从通过时起算。 */
  windowHours?: number;
  /** 裁决所需的最小证据说明。 */
  minEvidence?: string;
  /** 指标快照,可由 AI 起草。 */
  metrics?: string;
  /** 人类裁决结果(pass / partial / fail / rolled_back)。 */
  verdict?: Verdict;
  verdictNote?: string;
  approvedAt?: string;
  verdictAt?: string;
  /** 到期提醒去重(80% / 100% 两档)。 */
  reminderAt?: string;
  /** 这是对哪条提案的修订(旧稿 id);旧稿保留，供回看驳回理由。 */
  revisionOf?: string;
  /** 可选的独立评审(AI 起草，只列优点 / 遗漏 / 未知，最终由人决定)。 */
  review?: string;
  createdAt: string;
  updatedAt: string;
}

/**
 * 被纳管的项目空间文档。path 是寻址写法:主目录里的文档是相对项目根的裸路径,
 * 附加目录里的写成 `@<dirId>/<相对路径>`。
 */
export interface DocRef {
  path: string;
  tracked: boolean;
  lastHash?: string;
  lastSeenAt?: string;
  size?: number;
}

/** 项目下的一个目录;一个项目可以包含多个目录。 */
export interface ProjectDirectory {
  /** 稳定 id,文档路径用 `@<id>/相对路径` 寻址。 */
  id: string;
  /** 绝对真实路径,必须落在某个纳管目录内。 */
  path: string;
  label?: string;
}

export interface Project {
  id: string;
  name: string;
  summary: string;
  status: ProjectStatus;
  /** 主文件夹的绝对真实路径 = directories[0].path,必须落在某个纳管目录内。 */
  rootDir: string;
  /** 项目包含的目录,主文件夹恒在第一位。 */
  directories: ProjectDirectory[];
  tags: string[];
  /** 乐观并发版本号:每次成功写入 +1。 */
  revision: number;
  createdAt: string;
  updatedAt: string;
  steps: Step[];
  todos: Todo[];
  proposals: Proposal[];
  docs: DocRef[];
}

export interface ProjectSummary {
  id: string;
  name: string;
  summary: string;
  status: ProjectStatus;
  rootDir: string;
  tags: string[];
  revision: number;
  updatedAt: string;
  counts: {
    steps: number;
    todos: number;
    todosOpen: number;
    todosDone: number;
    proposals: number;
    docs: number;
    /** 项目包含的目录数(旧面板不渲染这个键也没关系)。 */
    directories?: number;
  };
}

export class ModelError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'ModelError';
  }
}

/** 短随机 id,前缀区分实体。 */
export function newId(prefix: string): string {
  return `${prefix}_${randomBytes(4).toString('hex')}`;
}

export function isProjectStatus(v: unknown): v is ProjectStatus {
  return typeof v === 'string' && (PROJECT_STATUSES as readonly string[]).includes(v);
}
export function isStepStatus(v: unknown): v is StepStatus {
  return typeof v === 'string' && (STEP_STATUSES as readonly string[]).includes(v);
}
export function isTodoStatus(v: unknown): v is TodoStatus {
  return typeof v === 'string' && (TODO_STATUSES as readonly string[]).includes(v);
}
export function isProposalStatus(v: unknown): v is ProposalStatus {
  return typeof v === 'string' && (PROPOSAL_STATUSES as readonly string[]).includes(v);
}
export function isPriority(v: unknown): v is Priority {
  return typeof v === 'string' && (PRIORITIES as readonly string[]).includes(v);
}

/** 单行或多行文本校验:必须是字符串、去掉首尾空白后非空、不超过上限。 */
export function cleanText(value: unknown, max: number, field: string, opts?: { allowEmpty?: boolean }): string {
  if (typeof value !== 'string') throw new ModelError(`${field} 必须是字符串`);
  const text = value.trim();
  if (!text && !opts?.allowEmpty) throw new ModelError(`${field} 不能为空`);
  if ([...text].length > max) throw new ModelError(`${field} 超过 ${max} 字符上限`);
  if (text.includes('\u0000')) throw new ModelError(`${field} 含 NUL 字符`);
  return text;
}

export function cleanTags(value: unknown): string[] {
  if (value === undefined) return [];
  if (!Array.isArray(value)) throw new ModelError('tags 必须是字符串数组');
  if (value.length > LIMITS.tags) throw new ModelError(`tags 最多 ${LIMITS.tags} 个`);
  return value.map((t) => cleanText(t, LIMITS.tag, 'tag'));
}

function obj(value: unknown, what: string): Record<string, unknown> {
  if (!value || typeof value !== 'object' || Array.isArray(value)) {
    throw new ModelError(`项目文件损坏:${what} 不是对象`);
  }
  return value as Record<string, unknown>;
}

function arr(value: unknown, what: string, max: number): unknown[] {
  if (!Array.isArray(value)) throw new ModelError(`项目文件损坏:${what} 不是数组`);
  if (value.length > max) throw new ModelError(`项目文件损坏:${what} 超过 ${max} 条`);
  return value;
}

function text(value: unknown, what: string, max: number, opts?: { allowEmpty?: boolean }): string {
  try {
    return cleanText(value, max, what, opts);
  } catch (error) {
    throw new ModelError(`项目文件损坏:${(error as Error).message}`);
  }
}

function optionalText(value: unknown, what: string, max: number): string | undefined {
  if (value === undefined || value === null || value === '') return undefined;
  return text(value, what, max);
}

function oneOf<T extends string>(value: unknown, allowed: readonly T[], what: string): T {
  if (typeof value !== 'string' || !(allowed as readonly string[]).includes(value)) {
    throw new ModelError(`项目文件损坏:${what} 取值非法(${String(value)})`);
  }
  return value as T;
}

function stamp(value: unknown, what: string): string {
  if (typeof value !== 'string' || !value.trim() || Number.isNaN(Date.parse(value))) {
    throw new ModelError(`项目文件损坏:${what} 不是合法时间戳`);
  }
  return value;
}

function parseStep(raw: unknown): Step {
  const o = obj(raw, 'step');
  return {
    id: text(o.id, 'step.id', 64),
    title: text(o.title, 'step.title', LIMITS.title),
    status: oneOf(o.status, STEP_STATUSES, 'step.status'),
    order: Number.isFinite(o.order) ? Number(o.order) : 0,
    createdAt: stamp(o.createdAt, 'step.createdAt'),
    updatedAt: stamp(o.updatedAt, 'step.updatedAt'),
  };
}

function parseTodo(raw: unknown): Todo {
  const o = obj(raw, 'todo');
  const todo: Todo = {
    id: text(o.id, 'todo.id', 64),
    title: text(o.title, 'todo.title', LIMITS.title),
    status: oneOf(o.status, TODO_STATUSES, 'todo.status'),
    priority: oneOf(o.priority, PRIORITIES, 'todo.priority'),
    source: oneOf(o.source, ACTORS, 'todo.source'),
    createdAt: stamp(o.createdAt, 'todo.createdAt'),
    updatedAt: stamp(o.updatedAt, 'todo.updatedAt'),
  };
  const detail = optionalText(o.detail, 'todo.detail', LIMITS.detail);
  if (detail) todo.detail = detail;
  const stepId = optionalText(o.stepId, 'todo.stepId', 64);
  if (stepId) todo.stepId = stepId;
  const doneAt = optionalText(o.doneAt, 'todo.doneAt', 64);
  if (doneAt) todo.doneAt = doneAt;
  return todo;
}

function parseDecision(raw: unknown): Decision {
  const o = obj(raw, 'decision');
  return {
    id: text(o.id, 'decision.id', 64),
    at: stamp(o.at, 'decision.at'),
    actor: oneOf(o.actor, ['human', 'ai'] as const, 'decision.actor'),
    summary: text(o.summary, 'decision.summary', LIMITS.detail),
    outcome: oneOf(o.outcome, ['approved', 'rejected', 'noted'] as const, 'decision.outcome'),
  };
}

function parseProposal(raw: unknown): Proposal {
  const o = obj(raw, 'proposal');
  const proposal: Proposal = {
    id: text(o.id, 'proposal.id', 64),
    title: text(o.title, 'proposal.title', LIMITS.title),
    body: text(o.body, 'proposal.body', LIMITS.body, { allowEmpty: true }),
    status: oneOf(o.status, PROPOSAL_STATUSES, 'proposal.status'),
    decisions: arr(o.decisions ?? [], 'proposal.decisions', LIMITS.decisions).map(parseDecision),
    createdAt: stamp(o.createdAt, 'proposal.createdAt'),
    updatedAt: stamp(o.updatedAt, 'proposal.updatedAt'),
  };
  const prediction = optionalText(o.prediction, 'proposal.prediction', LIMITS.body);
  if (prediction) proposal.prediction = prediction;
  const minEvidence = optionalText(o.minEvidence, 'proposal.minEvidence', LIMITS.detail);
  if (minEvidence) proposal.minEvidence = minEvidence;
  const metrics = optionalText(o.metrics, 'proposal.metrics', LIMITS.body);
  if (metrics) proposal.metrics = metrics;
  const verdictNote = optionalText(o.verdictNote, 'proposal.verdictNote', LIMITS.detail);
  if (verdictNote) proposal.verdictNote = verdictNote;
  if (o.windowHours !== undefined && o.windowHours !== null && o.windowHours !== '') {
    if (!Number.isFinite(Number(o.windowHours)) || Number(o.windowHours) <= 0) {
      throw new ModelError('项目文件损坏:proposal.windowHours 必须是正数');
    }
    proposal.windowHours = Number(o.windowHours);
  }
  if (o.verdict !== undefined && o.verdict !== null && o.verdict !== '') {
    proposal.verdict = oneOf(o.verdict, VERDICTS, 'proposal.verdict');
  }
  for (const key of ['approvedAt', 'verdictAt', 'reminderAt'] as const) {
    const value = optionalText(o[key], `proposal.${key}`, 64);
    if (value) proposal[key] = value;
  }
  const revisionOf = optionalText(o.revisionOf, 'proposal.revisionOf', 64);
  if (revisionOf) proposal.revisionOf = revisionOf;
  const review = optionalText(o.review, 'proposal.review', LIMITS.body);
  if (review) proposal.review = review;
  return proposal;
}

function parseDoc(raw: unknown): DocRef {
  const o = obj(raw, 'doc');
  const doc: DocRef = {
    path: text(o.path, 'doc.path', LIMITS.path),
    tracked: o.tracked !== false,
  };
  const hash = optionalText(o.lastHash, 'doc.lastHash', 128);
  if (hash) doc.lastHash = hash;
  const seen = optionalText(o.lastSeenAt, 'doc.lastSeenAt', 64);
  if (seen) doc.lastSeenAt = seen;
  if (Number.isFinite(o.size)) doc.size = Number(o.size);
  return doc;
}

/** 目录 id 是文档寻址前缀(`@<id>/`):不能含路径分隔符或空白,也不能是 . / .. */
function directoryId(value: unknown, what: string): string {
  const id = text(value, what, 64);
  if (!DIRECTORY_ID.test(id)) {
    throw new ModelError(`项目文件损坏:${what} 不能作为路径前缀(${id})`);
  }
  return id;
}

/** 同一路径的键:Windows 上大小写不敏感,忽略末尾分隔符。 */
function pathKey(p: string): string {
  const trimmed = p.replace(/[\\/]+$/, '');
  return process.platform === 'win32' ? trimmed.toLowerCase() : trimmed;
}

/** 目录表:主文件夹恒在第一位;旧项目文件(无目录表)自动补一个主目录。 */
function parseDirectories(raw: unknown, rootDir: string): ProjectDirectory[] {
  const list = raw === undefined || raw === null ? [] : arr(raw, 'project.directories', LIMITS.directories);
  const out: ProjectDirectory[] = [];
  for (const [i, item] of list.entries()) {
    const d = obj(item, `directory[${i}]`);
    const dir: ProjectDirectory = {
      id: directoryId(d.id, `directory[${i}].id`),
      path: text(d.path, `directory[${i}].path`, 2048),
    };
    const label = optionalText(d.label, `directory[${i}].label`, LIMITS.name);
    if (label) dir.label = label;
    out.push(dir);
  }
  if (!out.length) return [{ id: MAIN_DIR_ID, path: rootDir }];
  // 大小写按平台处理:Windows 上目录表里的路径与 rootDir 只是大小写不同时,它就是主目录,
  // 不能再补一个 `main-2` 进去(那会撞上后面的「目录路径重复」,把整份数据判坏)。
  const mainKey = pathKey(rootDir);
  const mainIndex = out.findIndex((d) => pathKey(d.path) === mainKey);
  if (mainIndex < 0) {
    const taken = new Set(out.map((d) => d.id));
    let id = MAIN_DIR_ID;
    for (let n = 2; taken.has(id); n += 1) id = `${MAIN_DIR_ID}-${n}`;
    out.unshift({ id, path: rootDir });
  } else if (mainIndex > 0) {
    out.unshift(out.splice(mainIndex, 1)[0]!);
  }
  const ids = new Set<string>();
  const paths = new Set<string>();
  for (const d of out) {
    if (ids.has(d.id)) throw new ModelError(`项目文件损坏:目录 id 重复(${d.id})`);
    const key = pathKey(d.path);
    if (paths.has(key)) throw new ModelError(`项目文件损坏:目录路径重复(${d.path})`);
    ids.add(d.id);
    paths.add(key);
  }
  return out;
}

/**
 * 旧的寻址写法 `<dirId>/rest` → `@<dirId>/rest`。多目录功能昨天才上线、尚未发布,
 * 存量登记只可能是这个形状。只迁移非主目录的 id:首段是 `main` 的原样保留,
 * 因为 `main/x.md` 现在指的就是主目录下真实的 main/ 子目录。
 */
function migrateDocAddresses(project: Project): void {
  const ids = new Set(project.directories.slice(1).map((d) => d.id));
  if (!ids.size) return;
  for (const doc of project.docs) {
    if (isDirectoryAddressed(doc.path)) continue;
    const sep = doc.path.search(/[\\/]/);
    if (sep <= 0) continue;
    const first = doc.path.slice(0, sep);
    if (!ids.has(first)) continue;
    doc.path = `@${first}/${doc.path.slice(sep + 1)}`;
  }
}

/** 从磁盘 JSON 重建一个 Project;任何字段不合规都抛 ModelError。 */
export function parseProject(raw: unknown): Project {
  const o = obj(raw, 'project');
  const rootDir = text(o.rootDir, 'project.rootDir', 2048);
  const project: Project = {
    id: text(o.id, 'project.id', 64),
    name: text(o.name, 'project.name', LIMITS.name),
    summary: text(o.summary ?? '', 'project.summary', LIMITS.summary, { allowEmpty: true }),
    status: oneOf(o.status, PROJECT_STATUSES, 'project.status'),
    rootDir,
    directories: parseDirectories(o.directories, rootDir),
    tags: cleanTags(o.tags ?? []),
    revision: Number.isInteger(o.revision) && Number(o.revision) >= 1 ? Number(o.revision) : 1,
    createdAt: stamp(o.createdAt, 'project.createdAt'),
    updatedAt: stamp(o.updatedAt, 'project.updatedAt'),
    steps: arr(o.steps ?? [], 'project.steps', LIMITS.steps).map(parseStep),
    todos: arr(o.todos ?? [], 'project.todos', LIMITS.todos).map(parseTodo),
    proposals: arr(o.proposals ?? [], 'project.proposals', LIMITS.proposals).map(parseProposal),
    docs: arr(o.docs ?? [], 'project.docs', LIMITS.docs).map(parseDoc),
  };
  migrateDocAddresses(project);
  const ids = new Set<string>();
  for (const item of [...project.steps, ...project.todos, ...project.proposals]) {
    if (ids.has(item.id)) throw new ModelError(`项目文件损坏:实体 id 重复(${item.id})`);
    ids.add(item.id);
  }
  for (const todo of project.todos) {
    if (todo.stepId && !project.steps.some((s) => s.id === todo.stepId)) {
      throw new ModelError(`项目文件损坏:任务 ${todo.id} 指向不存在的步骤 ${todo.stepId}`);
    }
  }
  return project;
}

export function summarize(p: Project): ProjectSummary {
  const todosDone = p.todos.filter((t) => t.status === 'done').length;
  return {
    id: p.id,
    name: p.name,
    summary: p.summary,
    status: p.status,
    rootDir: p.rootDir,
    tags: p.tags,
    revision: p.revision,
    updatedAt: p.updatedAt,
    counts: {
      steps: p.steps.length,
      todos: p.todos.length,
      todosOpen: p.todos.length - todosDone,
      todosDone,
      proposals: p.proposals.length,
      docs: p.docs.length,
      directories: p.directories.length,
    },
  };
}

/** 容量检查:满了就抛,不静默丢条目。 */
export function assertCapacity(list: readonly unknown[], max: number, what: string): void {
  if (list.length >= max) throw new ModelError(`${what}已达上限 ${max} 条,请先清理`);
}
