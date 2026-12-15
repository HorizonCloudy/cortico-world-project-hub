/**
 * 项目与提案面板(预构建 ESM,单文件)。
 *
 * 默认导出 `{ panels: { overview, project, delegate, settings } }`,与 Cortico 的
 * `src/web/shared/client-panel.ts` 契约一致。这里不 import 任何模块:浏览器侧对
 * `cortico/*` 只能 import type,所以全部用 ctx 提供的原语。
 *
 * 数据面走 ctx.invoke(由 World 的 invoke(panel, method, args) 分派);
 * 配置写回走 ctx.setConfig。面板不碰 document.body,不用裸定时器。
 */

const STR = {
  zh: {
    failed: '操作失败',
    refresh: '刷新',
    save: '保存',
    add: '添加',
    remove: '移除',
    confirm: '确认',
    name: '名称',
    summary: '摘要',
    parentDir: '父目录(纳管根)',
    folder: '文件夹名',
    create: '新建项目',
    join: '加入项目',
    overview: '项目总览',
    overviewHint: '项目、提案、想法、步骤与任务都在这里;文档读写只在你纳管的目录内进行。',
    projects: '项目',
    noProjects: '还没有项目。先在「设置与安全」添加纳管目录,再新建或加入项目。',
    statProjects: '项目',
    statOpenTodos: '未完成任务',
    statPending: '待审委派',
    statDirs: '纳管目录',
    colName: '名称',
    colStatus: '状态',
    colProgress: '进度',
    colUpdated: '更新于',
    onboardingTitle: '第一次使用?按这四步来',
    onboardingDesc: '危险操作默认都要你确认;AI 只能在你纳管的目录内读写。',
    onboardingSteps: [
      '在「设置与安全」里添加一个或多个纳管目录。',
      '在「总览」里新建项目,或加入一个已有目录。',
      '写第一条提案或想法,再把它拆成任务。',
      '需要外部 Agent 时,在「委派」里配置 Harness 并审批运行。',
    ],
    onboardingGoSettings: '去左栏的「设置与安全」面板添加目录。',
    newProject: '新建项目',
    newProjectDesc: '在纳管目录下建一个新文件夹并登记。',
    joinProject: '加入已有项目',
    joinProjectDesc: '把一个已经存在的目录登记为项目。',
    rootDir: '目录路径',
    created: '已创建',
    joined: '已加入',
    project: '项目',
    pickProject: '先选择一个项目。',
    noProjectsOption: '(没有项目)',
    revision: '版本',
    status: '状态',
    root: '项目根',
    summaryPh: '一句话说明这个项目',
    namePh: '项目名',
    folderPh: '留空则用项目名',
    rootPh: '绝对路径,必须在纳管目录内',
    steps: '执行步骤',
    addStep: '新增步骤',
    stepTitle: '步骤标题',
    tasks: '任务',
    addTodo: '新增任务',
    todoTitle: '任务标题',
    priority: '优先级',
    step: '所属步骤',
    none: '(无)',
    filterAll: '全部',
    markDoing: '开始',
    prompt: '任务说明',
    proposals: '提案与想法',
    addProposal: '新增提案',
    proposalTitle: '提案标题',
    proposalBody: '正文',
    submitReview: '提交评审',
    approve: '通过',
    reject: '驳回',
    decisionReason: '审批理由',
    docs: '项目文档',
    noDocs: '还没有纳管文档。读取或写入一次文档后会自动加入监控。',
    read: '读取',
    untrack: '取消监控',
    tracked: '监控中',
    untracked: '未监控',
    activity: '活动与审计',
    exportProject: '导出项目',
    importProject: '导入(会替换项目内容)',
    importPath: '导入文件(相对项目根)',
    exportDone: '已导出',
    importDone: '已导入',
    delegate: '委派',
    harnesses: 'Harness 白名单',
    pending: '待审批',
    runs: '最近运行',
    approveRun: '批准',
    denyRun: '拒绝',
    cancelRun: '取消',
    output: '输出',
    noPending: '没有待审批的委派。',
    noHarnesses: '还没有配置 Harness。到「设置与安全」添加。',
    settings: '设置与安全',
    managedDirs: '纳管目录',
    addDir: '添加目录',
    pickDir: '选择目录…',
    dirPh: '绝对路径',
    removeDirWarn: '移除后,位于其中的项目将暂时无法读写。',
    harnessEditor: 'Harness 白名单',
    harnessId: 'id',
    harnessLabel: '显示名',
    command: '命令',
    args: '参数(每行一个)',
    cwdMode: '工作目录',
    cwdProject: '项目根',
    cwdManaged: '第一个纳管目录',
    timeout: '超时(毫秒)',
    maxOutput: '输出上限(字节)',
    envAllow: '允许的环境变量(逗号分隔)',
    stdinPrompt: '把 prompt 写进 stdin',
    safety: '安全参数',
    safetyHint: '这些是 worlds.project-hub 段的标量配置;标「重启生效」的要重启 World。',
    warning: '降低安全性的开关,改动前请想清楚。',
    hotRestart: '重启 World 生效',
    backups: '备份',
    trash: '回收站',
    restore: '恢复',
    purge: '清空回收站',
    purgeConfirm: '这会永久删除回收站里的全部文件,不可撤销。',
    noBackups: '没有备份。',
    noTrash: '回收站是空的。',
    audit: '审计日志',
    viewAudit: '查看最近审计',
    confirmRemoveDir: (d) => `确定移除纳管目录 ${d} 吗?`,
    affectedProjects: (n) => `有 ${n} 个项目位于其中,移除后它们会暂时不可读写。`,
    confirmApprove: (id) => `批准并启动委派 ${id}?命令以配置的工作目录和受限环境变量运行。`,
    confirmDeny: (id) => `拒绝委派 ${id}?`,
    confirmRestore: '恢复会覆盖当前位置的同名文件(旧文件先进回收站)。继续?',
    saved: '已保存',
    added: '已添加',
    removed: '已移除',
    enabled: '启用',
    disabled: '停用',
    configLabels: {
      docWatchEnabled: '监控文档变化',
      docWatchIntervalSec: '文档扫描间隔(秒)',
      maxFileBytes: '单文件字节上限',
      maxWritesPerMinute: '每分钟写操作上限',
      allowOverwrite: '允许覆盖已有文档',
      allowSoftDelete: '允许软删除文档',
      harnessRequireApproval: 'Harness 委派需要人类批准',
      harnessTimeoutMs: 'Harness 默认超时(毫秒)',
      harnessMaxOutputBytes: 'Harness 输出上限(字节)',
      auditRetentionDays: '审计保留天数',
    },
    yes: '是',
    no: '否',
  },
  en: {
    failed: 'Failed',
    refresh: 'Refresh',
    save: 'Save',
    add: 'Add',
    remove: 'Remove',
    confirm: 'Confirm',
    name: 'Name',
    summary: 'Summary',
    parentDir: 'Parent (managed root)',
    folder: 'Folder name',
    create: 'Create project',
    join: 'Join project',
    overview: 'Overview',
    overviewHint: 'Projects, proposals, ideas, steps and tasks live here; document access stays inside your managed directories.',
    projects: 'Projects',
    noProjects: 'No projects yet. Add a managed directory in Settings & Safety, then create or join a project.',
    statProjects: 'Projects',
    statOpenTodos: 'Open tasks',
    statPending: 'Pending runs',
    statDirs: 'Managed dirs',
    colName: 'Name',
    colStatus: 'Status',
    colProgress: 'Progress',
    colUpdated: 'Updated',
    onboardingTitle: 'First time? Follow these four steps',
    onboardingDesc: 'Risky actions ask for your confirmation; the AI can only read and write inside managed directories.',
    onboardingSteps: [
      'Add one or more managed directories in Settings & Safety.',
      'Create a project here, or join an existing directory.',
      'Write your first proposal or idea, then split it into tasks.',
      'To use an external agent, add a harness in Delegation and approve its runs.',
    ],
    onboardingGoSettings: 'Open the Settings & Safety panel in the sidebar to add a directory.',
    newProject: 'New project',
    newProjectDesc: 'Create a folder under a managed root and register it.',
    joinProject: 'Join existing project',
    joinProjectDesc: 'Register an existing directory as a project.',
    rootDir: 'Directory path',
    created: 'Created',
    joined: 'Joined',
    project: 'Project',
    pickProject: 'Select a project first.',
    noProjectsOption: '(no projects)',
    revision: 'Revision',
    status: 'Status',
    root: 'Project root',
    summaryPh: 'One line about this project',
    namePh: 'Project name',
    folderPh: 'Defaults to the project name',
    rootPh: 'Absolute path inside a managed directory',
    steps: 'Execution steps',
    addStep: 'Add step',
    stepTitle: 'Step title',
    tasks: 'Tasks',
    addTodo: 'Add task',
    todoTitle: 'Task title',
    priority: 'Priority',
    step: 'Step',
    none: '(none)',
    filterAll: 'All',
    markDoing: 'Start',
    prompt: 'Prompt',
    proposals: 'Proposals & ideas',
    addProposal: 'Add proposal',
    proposalTitle: 'Proposal title',
    proposalBody: 'Body',
    submitReview: 'Submit for review',
    approve: 'Approve',
    reject: 'Reject',
    decisionReason: 'Reason',
    docs: 'Project documents',
    noDocs: 'No tracked documents yet. Reading or writing a document starts monitoring it.',
    read: 'Read',
    untrack: 'Stop monitoring',
    tracked: 'Tracked',
    untracked: 'Not tracked',
    activity: 'Activity & audit',
    exportProject: 'Export project',
    importProject: 'Import (replaces project content)',
    importPath: 'Import file (relative to project root)',
    exportDone: 'Exported',
    importDone: 'Imported',
    delegate: 'Delegation',
    harnesses: 'Harness allowlist',
    pending: 'Pending approval',
    runs: 'Recent runs',
    approveRun: 'Approve',
    denyRun: 'Deny',
    cancelRun: 'Cancel',
    output: 'Output',
    noPending: 'No delegations waiting for approval.',
    noHarnesses: 'No harness configured. Add one in Settings & Safety.',
    settings: 'Settings & Safety',
    managedDirs: 'Managed directories',
    addDir: 'Add directory',
    pickDir: 'Pick directory…',
    dirPh: 'Absolute path',
    removeDirWarn: 'Projects inside it will lose access until it is added back.',
    harnessEditor: 'Harness allowlist',
    harnessId: 'id',
    harnessLabel: 'Label',
    command: 'Command',
    args: 'Arguments (one per line)',
    cwdMode: 'Working directory',
    cwdProject: 'Project root',
    cwdManaged: 'First managed directory',
    timeout: 'Timeout (ms)',
    maxOutput: 'Output cap (bytes)',
    envAllow: 'Allowed env vars (comma separated)',
    stdinPrompt: 'Write the prompt to stdin',
    safety: 'Safety knobs',
    safetyHint: 'Scalar settings of the worlds.project-hub section; "restart" items need a World restart.',
    warning: 'These lower security. Think before changing them.',
    hotRestart: 'Restart the World to apply',
    backups: 'Backups',
    trash: 'Trash',
    restore: 'Restore',
    purge: 'Empty trash',
    purgeConfirm: 'This permanently deletes every file in the trash. It cannot be undone.',
    noBackups: 'No backups.',
    noTrash: 'The trash is empty.',
    audit: 'Audit log',
    viewAudit: 'View recent audit',
    confirmRemoveDir: (d) => `Remove managed directory ${d}?`,
    affectedProjects: (n) => `${n} project(s) live inside it and will lose access temporarily.`,
    confirmApprove: (id) => `Approve and start delegation ${id}? It runs with the configured cwd and filtered environment.`,
    confirmDeny: (id) => `Deny delegation ${id}?`,
    confirmRestore: 'Restoring overwrites the current file (the old one goes to trash). Continue?',
    saved: 'Saved',
    added: 'Added',
    removed: 'Removed',
    enabled: 'Enabled',
    disabled: 'Disabled',
    configLabels: {
      docWatchEnabled: 'Monitor document changes',
      docWatchIntervalSec: 'Scan interval (s)',
      maxFileBytes: 'Max file size',
      maxWritesPerMinute: 'Writes per minute',
      allowOverwrite: 'Allow overwriting documents',
      allowSoftDelete: 'Allow soft deleting documents',
      harnessRequireApproval: 'Harness runs need human approval',
      harnessTimeoutMs: 'Harness timeout (ms)',
      harnessMaxOutputBytes: 'Harness output cap (bytes)',
      auditRetentionDays: 'Audit retention (days)',
    },
    yes: 'Yes',
    no: 'No',
  },
};

const pick = (lang) => (lang && String(lang).toLowerCase().startsWith('zh') ? STR.zh : STR.en);

const BOOL_KEYS = ['docWatchEnabled', 'allowOverwrite', 'allowSoftDelete', 'harnessRequireApproval'];
const NUMBER_KEYS = [
  'docWatchIntervalSec',
  'maxFileBytes',
  'maxWritesPerMinute',
  'harnessTimeoutMs',
  'harnessMaxOutputBytes',
  'auditRetentionDays',
];
const WARN_KEYS = new Set(['allowOverwrite', 'allowSoftDelete', 'harnessRequireApproval']);
const RESTART_KEYS = new Set(['docWatchIntervalSec']);

function tone(status) {
  if (['done', 'approved', 'succeeded', 'active'].includes(status)) return 'on';
  if (['blocked', 'rejected', 'failed', 'cancelled', 'interrupted', 'archived'].includes(status)) return 'off';
  return 'plain';
}

function h(ui, tag, cls, text) {
  return ui.h(tag, cls, text);
}

function div(ui, cls) {
  return h(ui, 'div', cls || null);
}

function pill(ui, status) {
  return ui.pill(String(status), tone(status));
}

async function call(ctx, t, method, args) {
  try {
    return await ctx.invoke(method, args);
  } catch (error) {
    ctx.ui.toast(`${t.failed}: ${error && error.message ? error.message : String(error)}`, 'bad');
    return undefined;
  }
}

function button(ui, label, onClick, variant) {
  return ui.button(label, { variant: variant || 'plain', size: 'sm', onClick });
}

function section(ui, root, title, desc) {
  const node = ui.section(title, desc);
  root.append(node);
  return node;
}

function fold(ui, root, title, desc) {
  const s = ui.foldSheet(title, { title, desc, defaultOpen: false });
  root.append(s.el);
  return s;
}

function table(ui, head) {
  return ui.table({ head });
}

// ---------------------------------------------------------------------------
// 总览
// ---------------------------------------------------------------------------

function mountOverview(ctx) {
  const t = pick(ctx.language);
  const ui = ctx.ui;
  const root = ctx.root;
  root.append(h(ui, 'h2', null, t.overview));
  root.append(h(ui, 'p', 'muted', t.overviewHint));
  const stats = div(ui);
  const guide = div(ui);
  const forms = div(ui);
  const tableBox = div(ui);
  root.append(stats, guide, forms, tableBox, h(ui, 'h3', null, t.projects));

  const projectDetail = async (id) => {
    const project = await call(ctx, t, 'get', [id]);
    if (!project) return;
    const body = div(ui);
    body.append(
      ui.kv([
        { k: t.status, v: pill(ui, project.status) },
        { k: t.revision, v: String(project.revision) },
        { k: t.root, v: project.rootDir },
        { k: t.summary, v: project.summary || '—' },
      ]),
    );
    const log = ui.log({ empty: '—', max: 40 });
    for (const todo of project.todos.slice(0, 40)) log.append(`[${todo.status}] ${todo.title}`);
    body.append(h(ui, 'h4', null, t.tasks), log.el);
    ui.drawer(project.name, body);
  };

  const renderList = (state) => {
    if (!state.projects.length) return ui.placeholder(t.noProjects);
    const tbl = table(ui, [t.colName, t.colStatus, t.colProgress, t.colUpdated]);
    for (const p of state.projects) {
      const row = tbl.addRow([
        p.name,
        pill(ui, p.status),
        `${p.counts.todosDone}/${p.counts.todos} · ${p.counts.proposals}`,
        ui.fmt.clock(p.updatedAt),
      ]);
      row.style.cursor = 'pointer';
      row.addEventListener('click', () => void projectDetail(p.id));
    }
    return tbl.el;
  };

  const renderGuide = (state) => {
    const box = div(ui);
    if (state.managedDirs.length) return box;
    const card = ui.sheet({ title: t.onboardingTitle, desc: t.onboardingDesc });
    const list = h(ui, 'ol');
    for (const step of t.onboardingSteps) list.append(h(ui, 'li', null, step));
    card.body.append(list, ui.msgline(t.onboardingGoSettings));
    box.append(card.el);
    return box;
  };

  const renderForms = (state) => {
    const box = div(ui);

    const createSheet = ui.foldSheet('new-project', { title: t.newProject, desc: t.newProjectDesc, defaultOpen: false });
    const name = ui.input({ placeholder: t.namePh });
    const summary = ui.input({ placeholder: t.summaryPh });
    const parent = ui.select({ options: state.managedDirs.length ? state.managedDirs : [t.noProjectsOption] });
    const folder = ui.input({ placeholder: t.folderPh });
    const createMsg = ui.msgline();
    createSheet.body.append(
      ui.field(t.name, name),
      ui.field(t.summary, summary),
      ui.field(t.parentDir, parent),
      ui.field(t.folder, folder),
      ui.actions(),
    );
    createSheet.body.lastChild.append(
      button(
        ui,
        t.create,
        async () => {
          const created = await call(ctx, t, 'create', [
            { name: name.value, summary: summary.value, parentDir: parent.value, folder: folder.value },
          ]);
          if (created) {
            createMsg.textContent = t.created;
            await refresh();
          }
        },
        'primary',
      ),
    );
    createSheet.body.append(createMsg);
    box.append(createSheet.el);

    const joinSheet = ui.foldSheet('join-project', { title: t.joinProject, desc: t.joinProjectDesc, defaultOpen: false });
    const joinName = ui.input({ placeholder: t.namePh });
    const joinRoot = ui.input({ placeholder: t.rootPh });
    const joinSummary = ui.input({ placeholder: t.summaryPh });
    const joinMsg = ui.msgline();
    joinSheet.body.append(
      ui.field(t.name, joinName),
      ui.field(t.rootDir, joinRoot),
      ui.field(t.summary, joinSummary),
      ui.actions(),
    );
    joinSheet.body.lastChild.append(
      button(
        ui,
        t.join,
        async () => {
          const joined = await call(ctx, t, 'join', [
            { name: joinName.value, rootDir: joinRoot.value, summary: joinSummary.value },
          ]);
          if (joined) {
            joinMsg.textContent = t.joined;
            await refresh();
          }
        },
        'primary',
      ),
    );
    joinSheet.body.append(joinMsg);
    box.append(joinSheet.el);
    return box;
  };

  const refresh = async () => {
    const state = await call(ctx, t, 'state');
    if (!state) return;
    stats.replaceChildren(
      ui.statgrid([
        { k: t.statProjects, v: state.projects.length },
        { k: t.statOpenTodos, v: state.projects.reduce((n, p) => n + p.counts.todosOpen, 0) },
        { k: t.statPending, v: state.pending.length, accent: state.pending.length > 0 },
        { k: t.statDirs, v: state.managedDirs.length },
      ]),
    );
    guide.replaceChildren(renderGuide(state));
    forms.replaceChildren(renderForms(state));
    tableBox.replaceChildren(renderList(state));
  };

  root.append(ui.actions());
  root.lastChild.append(button(ui, t.refresh, () => void refresh()));
  void refresh();
}

// ---------------------------------------------------------------------------
// 项目
// ---------------------------------------------------------------------------

function mountProject(ctx) {
  const t = pick(ctx.language);
  const ui = ctx.ui;
  const root = ctx.root;
  root.append(h(ui, 'h2', null, t.project));
  const toolbar = div(ui);
  const content = div(ui);
  root.append(toolbar, content);

  let currentId = '';
  let filter = 'all';

  const refreshOptions = async () => {
    const list = await call(ctx, t, 'list');
    if (!list) return;
    if (!list.length) {
      toolbar.replaceChildren(ui.placeholder(t.noProjects));
      content.replaceChildren();
      currentId = '';
      return;
    }
    if (!list.some((p) => p.id === currentId)) currentId = list[0].id;
    const select = ui.select({
      options: list.map((p) => ({ value: p.id, label: `${p.name} (${p.status})` })),
      value: currentId,
      onInput: (value) => {
        currentId = value;
        void render();
      },
    });
    toolbar.replaceChildren(select);
  };

  const renderHeader = (project) => {
    const s = ui.sheet({ title: project.name, desc: project.rootDir });
    s.body.append(
      ui.kv([
        { k: t.revision, v: String(project.revision) },
        { k: t.colUpdated, v: ui.fmt.clock(project.updatedAt) },
      ]),
    );
    const summary = ui.textarea({ value: project.summary, rows: 2, placeholder: t.summaryPh });
    const status = ui.segmented(
      ['idea', 'proposal', 'active', 'paused', 'done', 'archived'].map((v) => ({ value: v, label: v })),
      { value: project.status, size: 'sm' },
    );
    const msg = ui.msgline();
    s.body.append(ui.field(t.summary, summary), ui.field(t.status, status.el), ui.actions());
    s.body.lastChild.append(
      button(
        ui,
        t.save,
        async () => {
          const next = await call(ctx, t, 'update', [
            project.id,
            { summary: summary.value, status: status.value },
            project.revision,
          ]);
          if (next) {
            msg.textContent = t.saved;
            await render();
          }
        },
        'primary',
      ),
      button(ui, t.exportProject, async () => {
        const res = await call(ctx, t, 'export', [project.id]);
        if (res) ui.toast(t.exportDone);
      }),
    );
    s.body.append(msg);

    const importPath = ui.input({ placeholder: t.importPath });
    s.body.append(ui.field(t.importPath, importPath), ui.actions());
    s.body.lastChild.append(
      button(
        ui,
        t.importProject,
        async () => {
          const ok = await ui.confirm({ title: t.importProject, body: t.importProject, danger: true });
          if (!ok) return;
          const res = await call(ctx, t, 'import', [project.id, importPath.value]);
          if (res) {
            ui.toast(t.importDone);
            await render();
          }
        },
        'danger',
      ),
    );
    return s.el;
  };

  const renderSteps = (project) => {
    const s = fold(ui, content, t.steps);
    const tbl = table(ui, ['#', t.stepTitle, t.status]);
    for (const step of [...project.steps].sort((a, b) => a.order - b.order)) {
      const statusSelect = ui.select({
        options: ['todo', 'doing', 'blocked', 'done'],
        value: step.status,
        onInput: async (value) => {
          await call(ctx, t, 'updateStep', [project.id, step.id, { status: value }]);
          await render();
        },
      });
      tbl.addRow([String(step.order), step.title, statusSelect]);
    }
    const title = ui.input({ placeholder: t.stepTitle });
    const addRow = div(ui);
    addRow.append(title, button(ui, t.addStep, async () => {
      if (!title.value.trim()) return;
      await call(ctx, t, 'addStep', [project.id, title.value]);
      await render();
    }));
    s.body.append(tbl.el, addRow);
    return s.el;
  };

  const renderTodos = (project) => {
    const s = fold(ui, content, `${t.tasks} (${project.todos.filter((x) => x.status !== 'done').length}/${project.todos.length})`);
    const seg = ui.segmented(
      ['all', 'todo', 'doing', 'blocked', 'review', 'done'].map((v) => ({ value: v, label: v === 'all' ? t.filterAll : v })),
      {
        value: filter,
        size: 'sm',
        onSelect: (value) => {
          filter = value;
          void render();
        },
      },
    );
    const tbl = table(ui, [t.todoTitle, t.status, t.priority, t.step]);
    const list = project.todos.filter((x) => filter === 'all' || x.status === filter).slice(0, 100);
    for (const todo of list) {
      const done = ui.checkbox('', {
        checked: todo.status === 'done',
        onChange: async (checked) => {
          if (checked) await call(ctx, t, 'completeTodo', [project.id, todo.id]);
          await render();
        },
      });
      const step = project.steps.find((x) => x.id === todo.stepId);
      tbl.addRow([done.el, `${todo.title}`, pill(ui, todo.status), todo.priority, step ? step.title : t.none]);
      if (todo.status !== 'done' && todo.status !== 'doing') {
        const row = tbl.body.lastChild;
        row.lastChild.append(
          button(ui, t.markDoing, async () => {
            await call(ctx, t, 'updateTodo', [project.id, todo.id, { status: 'doing' }]);
            await render();
          }),
        );
      }
    }
    const title = ui.input({ placeholder: t.todoTitle });
    const priority = ui.select({ options: ['low', 'normal', 'high', 'urgent'], value: 'normal' });
    const step = ui.select({
      options: [{ value: '', label: t.none }, ...project.steps.map((x) => ({ value: x.id, label: x.title }))],
    });
    const addRow = div(ui);
    addRow.append(title, priority, step, button(ui, t.addTodo, async () => {
      if (!title.value.trim()) return;
      await call(ctx, t, 'addTodo', [project.id, title.value, step.value, priority.value]);
      await render();
    }));
    s.body.append(seg.el, tbl.el, addRow);
    return s.el;
  };

  const renderProposals = (project) => {
    const s = fold(ui, content, `${t.proposals} (${project.proposals.length})`);
    for (const proposal of project.proposals) {
      const card = ui.foldSheet(`proposal-${proposal.id}`, { title: `${proposal.title} · ${proposal.status}`, defaultOpen: false });
      const body = ui.textarea({ value: proposal.body, rows: 4, placeholder: t.proposalBody });
      const reason = ui.input({ placeholder: t.decisionReason });
      card.body.append(ui.field(t.proposalBody, body), ui.actions());
      card.body.lastChild.append(
        button(ui, t.save, async () => {
          await call(ctx, t, 'updateProposal', [project.id, proposal.id, { body: body.value }]);
          await render();
        }),
        button(ui, t.submitReview, async () => {
          await call(ctx, t, 'updateProposal', [project.id, proposal.id, { status: 'review' }]);
          await render();
        }),
        button(ui, t.approve, async () => {
          const ok = await ui.confirm({ title: t.approve, body: proposal.title });
          if (!ok) return;
          await call(ctx, t, 'decideProposal', [project.id, proposal.id, 'approved', reason.value || '面板通过']);
          await render();
        }, 'primary'),
        button(ui, t.reject, async () => {
          const ok = await ui.confirm({ title: t.reject, body: proposal.title, danger: true });
          if (!ok) return;
          await call(ctx, t, 'decideProposal', [project.id, proposal.id, 'rejected', reason.value || '面板驳回']);
          await render();
        }, 'danger'),
      );
      card.body.append(ui.field(t.decisionReason, reason));
      if (proposal.decisions.length) {
        const log = ui.log({ max: 20 });
        for (const d of proposal.decisions) log.append(`${d.at} [${d.actor}] ${d.outcome}: ${d.summary}`);
        card.body.append(log.el);
      }
      s.body.append(card.el);
    }
    const title = ui.input({ placeholder: t.proposalTitle });
    const body = ui.textarea({ rows: 2, placeholder: t.proposalBody });
    const addRow = div(ui);
    addRow.append(title, body, button(ui, t.addProposal, async () => {
      if (!title.value.trim()) return;
      await call(ctx, t, 'addProposal', [project.id, title.value, body.value]);
      await render();
    }));
    s.body.append(addRow);
    return s.el;
  };

  const renderDocs = (project) => {
    const s = fold(ui, content, `${t.docs} (${project.docs.length})`);
    if (!project.docs.length) {
      s.body.append(ui.placeholder(t.noDocs));
      return s.el;
    }
    const tbl = table(ui, [t.colName, t.status, '']);
    for (const doc of project.docs) {
      const actions = div(ui);
      actions.append(
        button(ui, t.read, async () => {
          const res = await call(ctx, t, 'readDoc', [project.id, doc.path]);
          if (res) ui.drawer(doc.path, res.text);
        }),
        button(ui, t.untrack, async () => {
          await call(ctx, t, 'untrackDoc', [project.id, doc.path]);
          await render();
        }),
      );
      tbl.addRow([doc.path, pill(ui, doc.tracked ? t.tracked : t.untracked), actions]);
    }
    s.body.append(tbl.el);
    return s.el;
  };

  const renderActivity = (project) => {
    const s = fold(ui, content, t.activity);
    const log = ui.log({ max: 200, empty: '—' });
    s.body.append(log.el, ui.actions());
    s.body.lastChild.append(
      button(ui, t.refresh, async () => {
        const events = await call(ctx, t, 'activity', [project.id, 100]);
        if (!events) return;
        log.clear();
        for (const e of events) log.append(`${e.ts} [${e.actor}] ${e.action} ${e.detail || ''} (${e.result})`);
      }),
    );
    return s.el;
  };

  const render = async () => {
    await refreshOptions();
    if (!currentId) return;
    const project = await call(ctx, t, 'get', [currentId]);
    if (!project) return;
    content.replaceChildren();
    content.append(renderHeader(project));
    content.append(renderSteps(project));
    content.append(renderTodos(project));
    content.append(renderProposals(project));
    content.append(renderDocs(project));
    content.append(renderActivity(project));
  };

  void render();
}

// ---------------------------------------------------------------------------
// 委派
// ---------------------------------------------------------------------------

function mountDelegate(ctx) {
  const t = pick(ctx.language);
  const ui = ctx.ui;
  const root = ctx.root;
  root.append(h(ui, 'h2', null, t.delegate));
  const body = div(ui);
  root.append(body);

  const render = async () => {
    const state = await call(ctx, t, 'state');
    if (!state) return;
    body.replaceChildren();

    const pendingSection = section(ui, body, `${t.pending} (${state.pending.length})`);
    if (!state.pending.length) pendingSection.append(ui.placeholder(t.noPending));
    else {
      const tbl = table(ui, [t.harnessId, t.prompt, '']);
      for (const run of state.pending) {
        const actions = div(ui);
        actions.append(
          button(ui, t.approveRun, async () => {
            const ok = await ui.confirm({ title: t.approveRun, body: t.confirmApprove(run.id) });
            if (!ok) return;
            await call(ctx, t, 'approve', [run.id]);
            await render();
          }, 'primary'),
          button(ui, t.denyRun, async () => {
            const ok = await ui.confirm({ title: t.denyRun, body: t.confirmDeny(run.id), danger: true });
            if (!ok) return;
            await call(ctx, t, 'deny', [run.id]);
            await render();
          }, 'danger'),
        );
        tbl.addRow([run.harnessId, run.prompt.slice(0, 160), actions]);
      }
      pendingSection.append(tbl.el);
    }

    const harnessSection = section(ui, body, t.harnesses);
    if (!state.harnesses.length) harnessSection.append(ui.placeholder(t.noHarnesses));
    else {
      const tbl = table(ui, [t.harnessId, t.harnessLabel, t.command, t.cwdMode]);
      for (const h of state.harnesses) tbl.addRow([h.id, h.label, h.command, h.cwd === 'managed' ? t.cwdManaged : t.cwdProject]);
      harnessSection.append(tbl.el);
    }

    const runsSection = section(ui, body, t.runs);
    const tbl = table(ui, [t.harnessId, t.colStatus, t.colUpdated, '']);
    for (const run of state.runs) {
      const actions = div(ui);
      if (['pending-approval', 'running'].includes(run.status)) {
        actions.append(
          button(ui, t.cancelRun, async () => {
            await call(ctx, t, 'cancel', [run.id]);
            await render();
          }, 'danger'),
        );
      }
      actions.append(
        button(ui, t.output, async () => {
          const text = await call(ctx, t, 'output', [run.id]);
          if (text !== undefined) ui.drawer(`${run.harnessId} · ${run.id}`, String(text));
        }),
      );
      tbl.addRow([run.harnessId, pill(ui, run.status), ui.fmt.clock(run.createdAt), actions]);
    }
    runsSection.append(tbl.el);
  };

  void render();
}

// ---------------------------------------------------------------------------
// 设置与安全
// ---------------------------------------------------------------------------

function mountSettings(ctx) {
  const t = pick(ctx.language);
  const ui = ctx.ui;
  const root = ctx.root;
  root.append(h(ui, 'h2', null, t.settings));
  const body = div(ui);
  root.append(body);

  const render = async () => {
    const state = await call(ctx, t, 'state');
    if (!state) return;
    body.replaceChildren();

    // 纳管目录
    const dirSection = section(ui, body, t.managedDirs, t.removeDirWarn);
    const dirTable = table(ui, [t.colName, '']);
    for (const dir of state.managedDirs) {
      const affected = state.projects.filter((p) => p.rootDir.toLowerCase().startsWith(dir.toLowerCase())).length;
      dirTable.addRow([
        dir,
        button(ui, t.remove, async () => {
          const ok = await ui.confirm({
            title: t.remove,
            body: `${t.confirmRemoveDir(dir)}${affected ? `\n${t.affectedProjects(affected)}` : ''}`,
            danger: true,
          });
          if (!ok) return;
          await call(ctx, t, 'removeManagedDir', [dir]);
          await render();
        }, 'danger'),
      ]);
    }
    const manual = ui.input({ placeholder: t.dirPh });
    const addRow = div(ui);
    addRow.append(
      manual,
      button(ui, t.addDir, async () => {
        if (!manual.value.trim()) return;
        await call(ctx, t, 'addManagedDir', [manual.value.trim()]);
        await render();
      }, 'primary'),
      button(ui, t.pickDir, async () => {
        try {
          const picked = await ctx.pickPath({ kind: 'directory' });
          if (picked) {
            await call(ctx, t, 'addManagedDir', [picked]);
            await render();
          }
        } catch (error) {
          ui.toast(`${t.failed}: ${error && error.message ? error.message : String(error)}`, 'bad');
        }
      }),
    );
    dirSection.append(dirTable.el, addRow);

    // Harness 白名单
    const hSection = section(ui, body, t.harnessEditor);
    const hTable = table(ui, [t.harnessId, t.harnessLabel, t.command, t.cwdMode, '']);
    for (const harness of state.harnesses) {
      hTable.addRow([
        harness.id,
        harness.label,
        harness.command,
        harness.cwd === 'managed' ? t.cwdManaged : t.cwdProject,
        button(ui, t.remove, async () => {
          const ok = await ui.confirm({ title: t.remove, body: `${t.remove} ${harness.id}?`, danger: true });
          if (!ok) return;
          await call(ctx, t, 'removeHarness', [harness.id]);
          await render();
        }, 'danger'),
      ]);
    }
    hSection.append(hTable.el);

    const form = ui.foldSheet('harness-form', { title: t.add, defaultOpen: false });
    const fields = {
      id: ui.input({ placeholder: 'codex' }),
      label: ui.input({ placeholder: 'Codex' }),
      command: ui.input({ placeholder: 'codex' }),
      args: ui.textarea({ rows: 3, placeholder: 'exec\n--full-auto\n{promptFile}' }),
      cwd: ui.select({ options: [{ value: 'project', label: t.cwdProject }, { value: 'managed', label: t.cwdManaged }] }),
      timeoutMs: ui.input({ type: 'number', value: '0' }),
      maxOutputBytes: ui.input({ type: 'number', value: '0' }),
      envAllow: ui.input({ placeholder: 'OPENAI_API_KEY, HTTPS_PROXY' }),
      stdinPrompt: ui.checkbox(t.stdinPrompt, { checked: true }),
    };
    form.body.append(
      ui.field(t.harnessId, fields.id),
      ui.field(t.harnessLabel, fields.label),
      ui.field(t.command, fields.command),
      ui.field(t.args, fields.args),
      ui.field(t.cwdMode, fields.cwd),
      ui.field(t.timeout, fields.timeoutMs),
      ui.field(t.maxOutput, fields.maxOutputBytes),
      ui.field(t.envAllow, fields.envAllow),
      fields.stdinPrompt.el,
      ui.actions(),
    );
    form.body.lastChild.append(
      button(ui, t.add, async () => {
        const entry = {
          id: fields.id.value.trim(),
          label: fields.label.value.trim() || fields.id.value.trim(),
          command: fields.command.value.trim(),
          args: fields.args.value.split('\n').map((x) => x.trim()).filter(Boolean),
          cwd: fields.cwd.value,
          timeoutMs: Number(fields.timeoutMs.value) || 0,
          maxOutputBytes: Number(fields.maxOutputBytes.value) || 0,
          envAllow: fields.envAllow.value.split(',').map((x) => x.trim()).filter(Boolean),
          stdinPrompt: fields.stdinPrompt.checked,
        };
        const res = await call(ctx, t, 'addHarness', [entry]);
        if (res) {
          ui.toast(t.added);
          await render();
        }
      }, 'primary'),
    );
    hSection.append(form.el);

    // 安全参数
    const safety = section(ui, body, t.safety, t.safetyHint);
    const warn = ui.sheet({ title: t.warning });
    const controls = {};
    for (const key of BOOL_KEYS) {
      const c = ui.checkbox(t.configLabels[key], { checked: !!state.config[key] });
      controls[key] = c;
      (WARN_KEYS.has(key) ? warn.body : safety).append(c.el);
    }
    for (const key of NUMBER_KEYS) {
      const input = ui.input({ type: 'number', value: String(state.config[key] ?? 0) });
      controls[key] = input;
      safety.append(ui.field(t.configLabels[key] + (RESTART_KEYS.has(key) ? ` · ${t.hotRestart}` : ''), input));
    }
    safety.append(warn.el, ui.actions());
    safety.lastChild.append(
      button(ui, t.save, async () => {
        const values = {};
        for (const key of BOOL_KEYS) values[`worlds.project-hub.${key}`] = !!controls[key].checked;
        for (const key of NUMBER_KEYS) values[`worlds.project-hub.${key}`] = Number(controls[key].value) || 0;
        try {
          await ctx.setConfig('world:project-hub', values);
          ui.toast(t.saved);
          await render();
        } catch (error) {
          ui.toast(`${t.failed}: ${error && error.message ? error.message : String(error)}`, 'bad');
        }
      }, 'primary'),
    );

    // 备份 / 回收站 / 审计
    const dataSection = section(ui, body, `${t.backups} / ${t.trash} / ${t.audit}`);
    const bTable = table(ui, [t.backups, '']);
    if (!state.backups.length) bTable.addRow([ui.placeholder(t.noBackups), '']);
    for (const backup of state.backups.slice(-20).reverse()) {
      bTable.addRow([
        `${backup.originalPath} (${ui.fmt.clock(backup.ts)})`,
        button(ui, t.restore, async () => {
          const ok = await ui.confirm({ title: t.restore, body: t.confirmRestore, danger: true });
          if (!ok) return;
          await call(ctx, t, 'restoreBackup', [backup.id]);
          await render();
        }),
      ]);
    }
    const tTable = table(ui, [t.trash, '']);
    if (!state.trash.length) tTable.addRow([ui.placeholder(t.noTrash), '']);
    for (const entry of state.trash.slice(-20).reverse()) {
      tTable.addRow([
        `${entry.originalPath} (${ui.fmt.clock(entry.ts)})`,
        button(ui, t.restore, async () => {
          await call(ctx, t, 'restoreTrash', [entry.id]);
          await render();
        }),
      ]);
    }
    dataSection.append(
      bTable.el,
      tTable.el,
      ui.actions(),
    );
    dataSection.lastChild.append(
      button(ui, t.purge, async () => {
        const ok = await ui.confirm({ title: t.purge, body: t.purgeConfirm, danger: true });
        if (!ok) return;
        await call(ctx, t, 'purgeTrash');
        await render();
      }, 'danger'),
      button(ui, t.viewAudit, async () => {
        const events = await call(ctx, t, 'audit', [100]);
        if (!events) return;
        const text = events.map((e) => `${e.ts} [${e.actor}] ${e.action}${e.projectId ? ` ${e.projectId}` : ''}${e.detail ? ` - ${e.detail}` : ''} (${e.result})`).join('\n');
        ui.drawer(t.audit, text || '—');
      }),
    );
  };

  void render();
}

export default {
  panels: {
    overview: { mount: mountOverview },
    project: { mount: mountProject },
    delegate: { mount: mountDelegate },
    settings: { mount: mountSettings },
  },
};
