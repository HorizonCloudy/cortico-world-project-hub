/**
 * 项目与提案面板（预构建 ESM，单文件）。
 *
 * 默认导出 `{ panels: { overview, project, delegate, settings } }`，与 Cortico 的
 * `src/web/shared/client-panel.ts` 契约一致。浏览器侧只用 ctx 提供的原语和 DOM，
 * 不 import 任何模块，不碰 document.body，也不用裸定时器。
 *
 * 视觉为「原版」：Coopanion 的纸灰/墨色/薄荷绿，深色下一步卡与线路图；
 * 样式在 webui/client.css，按宿主面板槽宽度用媒体查询收拢。
 */

function makeText(zh) {
  const num = (n) => new Intl.NumberFormat(zh ? 'zh-CN' : 'en-US').format(Number(n) || 0);
  const pickOne = (a, b) => (zh ? a : b);
  const plural = (n, one, many) => (Number(n) === 1 ? one : many);
  const t = {
    failed: pickOne('操作失败', 'Failed'),
    refresh: pickOne('刷新', 'Refresh'),
    close: pickOne('关闭', 'Close'),
    cancel: pickOne('取消', 'Cancel'),
    save: pickOne('保存', 'Save'),
    add: pickOne('添加', 'Add'),
    remove: pickOne('移除', 'Remove'),
    edit: pickOne('编辑', 'Edit'),
    open: pickOne('打开', 'Open'),
    back: pickOne('返回', 'Back'),
    confirm: pickOne('确认', 'Confirm'),
    yes: pickOne('是', 'Yes'),
    no: pickOne('否', 'No'),
    saved: pickOne('已保存', 'Saved'),
    added: pickOne('已添加', 'Added'),
    removed: pickOne('已移除', 'Removed'),
    created: pickOne('已创建', 'Created'),
    joined: pickOne('已加入', 'Joined'),
    exported: pickOne('已导出', 'Exported'),
    imported: pickOne('已导入', 'Imported'),
    none: pickOne('（无）', '(none)'),
    noOutput: pickOne('没有输出。', 'No output.'),
    empty: pickOne('暂无内容', 'Nothing here yet'),
    num,
    st: {
      project: { idea: pickOne('想法', 'Idea'), proposal: pickOne('提案中', 'Proposal'), active: pickOne('进行中', 'Active'), paused: pickOne('已暂停', 'Paused'), done: pickOne('已完成', 'Done'), archived: pickOne('已归档', 'Archived') },
      step: { todo: pickOne('待开始', 'To do'), doing: pickOne('进行中', 'In progress'), blocked: pickOne('已阻塞', 'Blocked'), done: pickOne('已完成', 'Done') },
      todo: { todo: pickOne('待开始', 'To do'), doing: pickOne('进行中', 'In progress'), blocked: pickOne('已阻塞', 'Blocked'), review: pickOne('待评审', 'In review'), done: pickOne('已完成', 'Done') },
      proposal: { draft: pickOne('草稿', 'Draft'), review: pickOne('待审', 'In review'), approved: pickOne('已通过', 'Approved'), rejected: pickOne('已驳回', 'Rejected') },
      run: { 'pending-approval': pickOne('等待批准', 'Pending approval'), approved: pickOne('已批准', 'Approved'), running: pickOne('运行中', 'Running'), succeeded: pickOne('成功', 'Succeeded'), failed: pickOne('失败', 'Failed'), cancelled: pickOne('已取消', 'Cancelled'), denied: pickOne('已拒绝', 'Denied'), interrupted: pickOne('已中断', 'Interrupted') },
      priority: { low: pickOne('低', 'Low'), normal: pickOne('普通', 'Normal'), high: pickOne('高', 'High'), urgent: pickOne('紧急', 'Urgent') },
      actor: { ai: 'Coo', human: pickOne('你', 'You'), harness: 'Harness', system: pickOne('系统', 'System') },
    },

    workbench: pickOne('工作台', 'Workbench'),
    localData: pickOne('本机数据', 'Local data'),
    workbenchSummary: (projects, decisions) => zh ? `${projects} 个项目 · ${decisions} 项待决定` : `${projects} ${plural(projects, 'project', 'projects')} · ${decisions} pending`,
    dirsOnly: (dirs) => zh ? `${dirs} 个纳管目录 · 还没有项目` : `${dirs} managed ${plural(dirs, 'folder', 'folders')} · no projects yet`,
    noDirsSummary: pickOne('还没有纳管目录', 'No managed folder yet'),
    newProject: pickOne('新建项目', 'New project'),
    nextStep: pickOne('下一步', 'Next'),
    stages: { proposal: pickOne('提案评审', 'Proposal review'), run: pickOne('委派审批', 'Run approval'), task: pickOne('当前任务', 'Current task'), project: pickOne('项目状态', 'Project status') },
    reviewKicker: pickOne('请审阅提案', 'Review this proposal'),
    reviewBody: pickOne('提案已写好。通过或驳回都会写入项目记录。', 'The proposal is ready. Approving or rejecting it is recorded on the project.'),
    startReview: pickOne('开始审阅', 'Start review'),
    reviewShort: pickOne('审阅提案', 'Review proposal'),
    reviewProposal: pickOne('审阅提案', 'Review proposal'),
    runKicker: (harness, project) => zh ? `${harness} 请求在「${project}」里运行` : `${harness} requests to run in “${project}”`,
    runBody: pickOne('批准前不会启动外部命令；批准后开始计时，运行中可以取消。', 'Nothing runs until you approve. The timer starts on approval and the run can be cancelled.'),
    reviewRun: pickOne('审阅委派', 'Review run'),
    runShort: pickOne('处理委派', 'Review run'),
    taskKickerDoing: pickOne('当前任务', 'Current task'),
    taskKickerNext: pickOne('下一步任务', 'Next task'),
    taskBody: (priority) => zh ? `${priority}优先级 · 完成后会写入项目记录。` : `${priority} priority · Completion is recorded on the project.`,
    openTask: pickOne('处理任务', 'Open task'),
    taskShort: pickOne('继续任务', 'Continue task'),
    draftKicker: pickOne('提案还是草稿', 'Proposal is still a draft'),
    draftBody: pickOne('提交评审后，由你决定通过或驳回。', 'Submit it for review and you decide whether it passes.'),
    editProposal: pickOne('编辑并提交', 'Edit & submit'),
    draftShort: pickOne('继续写提案', 'Continue proposal'),
    continueKicker: pickOne('继续推进项目', 'Keep the project moving'),
    continueBody: pickOne('当前没有待决定的事项。可以到「项目」页签补充任务或提案。', 'Nothing is waiting for a decision. Use the Project tab to add tasks or proposals.'),
    openSummary: pickOne('查看项目摘要', 'View project summary'),
    summaryShort: pickOne('查看摘要', 'Open summary'),
    approx2min: pickOne('约 2 分钟 · 只需 1 个决定', 'About 2 min · one decision'),
    chainProposalTitle: pickOne('通过后会怎样', 'After approval'),
    chainProposal: [
      [pickOne('记为已通过', 'Recorded as approved'), pickOne('写入决定记录', 'Decision is saved')],
      [pickOne('可以继续拆任务', 'Tasks can be split'), pickOne('把提案落到步骤', 'Tie work to a step')],
      [pickOne('Coo 按任务推进', 'Coo moves the work on'), pickOne('只动项目目录', 'Stays inside the project')],
    ],
    chainRunTitle: pickOne('批准后会怎样', 'After approval'),
    chainRun: [
      [pickOne('记入批准', 'Approval is recorded'), pickOne('写入审计', 'Written to the audit log')],
      [pickOne('启动白名单命令', 'Runs the allowlisted command'), pickOne('不经过 shell', 'No shell involved')],
      [pickOne('开始计时', 'Timer starts'), pickOne('随时可以取消', 'Can be cancelled')],
    ],
    chainTaskTitle: pickOne('完成后会怎样', 'After completion'),
    chainTask: [
      [pickOne('记为完成', 'Marked as done'), pickOne('写入时间与活动', 'Time and activity are saved')],
      [pickOne('更新步骤进度', 'Step progress updates'), pickOne('下一步会亮起来', 'The next step lights up')],
      [pickOne('项目继续推进', 'Project moves on'), pickOne('记录留在项目里', 'Record stays in the project')],
    ],
    chainProjectTitle: pickOne('项目当前状态', 'Project at a glance'),
    chainProject: [
      [pickOne('提案由你决定', 'You decide proposals'), pickOne('AI 只写草稿或提审', 'AI only drafts or submits')],
      [pickOne('任务可以随时加减', 'Tasks stay flexible'), pickOne('不用一次列全', 'No need to plan it all')],
      [pickOne('文档只读纳管目录', 'Docs stay in managed folders'), pickOne('覆盖前自动备份', 'Backed up before overwrite')],
    ],
    sectionProjects: pickOne('项目线路', 'Project routes'),
    filterOpen: pickOne('进行中', 'Open'),
    filterAll: pickOne('全部', 'All'),
    noOpenProjects: pickOne('没有进行中的项目，切换到「全部」查看。', 'No open projects. Switch to All to see the rest.'),
    tasksMeta: (done, total) => zh ? `${done}/${total} 任务` : `${done}/${total} tasks`,
    updatedAt: (clock) => zh ? `更新于 ${clock}` : `Updated ${clock}`,
    nextLabel: pickOne('下一步', 'Next'),
    activityTitle: pickOne('最近活动', 'Recent activity'),
    allActivity: pickOne('全部', 'All'),
    noActivity: pickOne('还没有活动记录。', 'No activity yet.'),
    activityCount: (n) => zh ? `${n} 条` : `${n}`,

    firstUse: pickOne('第一次使用', 'First run'),
    onboardTitle: pickOne('先选一个工作文件夹', 'Choose a working folder first'),
    onboardDesc: pickOne('项目、提案和文档都放在里面。AI 只能读写你选中的目录，其他位置不会碰。', 'Projects, proposals and documents live inside it. The AI can only read and write the folder you choose.'),
    stepOf: (n, total) => zh ? `第 ${n} 步 / 共 ${total} 步` : `Step ${n} of ${total}`,
    step1: pickOne('添加纳管目录', 'Add a managed folder'),
    step1Desc: pickOne('这是 AI 可以工作的边界。可以稍后再加第二个。', 'This is the boundary the AI works inside. You can add another later.'),
    onlyThisDir: pickOne('仅此目录', 'This folder only'),
    otherPlaces: pickOne('其他位置', 'Everything else'),
    readWrite: pickOne('可读写', 'Read / write'),
    noReadWrite: pickOne('不可读写', 'No access'),
    dirPlaceholder: 'E:\\Projects',
    chooseDir: pickOne('选择目录…', 'Choose folder…'),
    addDir: pickOne('添加目录', 'Add folder'),
    dirInputHint: pickOne('支持手动粘贴绝对路径；只选你信任的工作文件夹。', 'You can paste an absolute path; only choose a folder you trust.'),
    afterAdd: pickOne('添加后', 'After adding'),
    afterAddPreview: pickOne('这个目录会出现在「新建项目」的父目录里', 'It will appear as a parent folder when creating a project'),
    afterTitle: pickOne('添加目录之后', 'After adding a folder'),
    moreSteps: pickOne('还有 3 步', '3 steps left'),
    nextSteps: [
      [pickOne('新建或加入项目', 'Create or join a project'), pickOne('在刚选的目录里新建或登记项目。', 'Create a folder there or register an existing project.')],
      [pickOne('写下第一条提案', 'Write the first proposal'), pickOne('AI 只写草稿，通过与否由你决定。', 'AI only drafts; you decide whether it passes.')],
      [pickOne('需要时再委派', 'Delegate when needed'), pickOne('先登记 Harness；每次外部运行都会先问你。', 'Add a harness first; every external run asks you first.')],
    ],
    trust: [
      [pickOne('路径围栏', 'Path fence'), pickOne('只能读写纳管目录', 'Reads and writes stay in managed folders')],
      [pickOne('覆盖前备份', 'Backup first'), pickOne('旧版本自动留在备份里', 'Old versions stay in backups')],
      [pickOne('删除只进回收站', 'Delete goes to trash'), pickOne('不会直接永久删除', 'Nothing is permanently deleted at once')],
    ],

    emptyTitle: pickOne('把第一个项目放进来', 'Bring in your first project'),
    emptyDesc: pickOne('可以从空文件夹开始，也可以登记已有项目。之后每一步都会出现在这里。', 'Start with an empty folder or register an existing project. Every step shows up here.'),
    formNewLabel: pickOne('新建项目', 'New project'),
    formNewTitle: pickOne('先建一个空项目', 'Start with an empty project'),
    formNewDesc: (parent) => zh ? `会在 ${parent} 里新建一个文件夹，并登记为项目。` : `A new folder is created in ${parent} and registered as a project.`,
    projectNameLabel: pickOne('项目名称', 'Project name'),
    projectNamePh: pickOne('例如：文档桥接入 Coopanion', 'For example: Docs bridge for Coopanion'),
    parentLabel: pickOne('父目录（纳管根）', 'Parent (managed root)'),
    folderLabel: pickOne('文件夹名（可选）', 'Folder name (optional)'),
    folderPh: pickOne('留空则使用项目名', 'Defaults to the project name'),
    summaryLabel: pickOne('一句话说明（可选）', 'One-line summary (optional)'),
    summaryPh: pickOne('这个项目要做什么', 'What is this project about?'),
    createBtn: pickOne('创建项目', 'Create project'),
    createHint: pickOne('创建后可以直接开始写提案', 'You can write a proposal right after'),
    joinLabel: pickOne('加入已有项目', 'Join an existing project'),
    joinTitle: pickOne('登记一个已有文件夹', 'Register an existing folder'),
    joinDesc: pickOne('把一个已经存在的目录登记为项目。', 'Register a folder that already exists as a project.'),
    rootLabel: pickOne('目录路径', 'Folder path'),
    rootPh: pickOne('绝对路径，必须在纳管目录内', 'Absolute path inside a managed folder'),
    joinBtn: pickOne('加入项目', 'Join project'),
    joinHint: pickOne('登记后不会移动或修改原文件夹。', 'The original folder is not moved or changed.'),
    hasFolder: pickOne('已经有一个项目文件夹？', 'Already have a project folder?'),
    joinLink: pickOne('加入已有项目', 'Join an existing project'),
    hasFolderNew: pickOne('想新建一个空项目？', 'Want a new empty project?'),
    newLink: pickOne('改为新建', 'Create a new one'),
    manageDirs: pickOne('管理纳管目录', 'Manage folders'),
    previewTitle: pickOne('一个项目的路线', 'A project route'),
    previewDesc: pickOne('每完成一步，下一步就会亮起来', 'Finish one step and the next lights up'),
    previewSteps: [pickOne('建好项目', 'Project'), pickOne('写提案', 'Proposal'), pickOne('拆任务', 'Tasks'), pickOne('读文档', 'Docs')],
    previewNotes: [
      pickOne('AI 只写草稿，通过与否由你决定', 'AI drafts; you decide whether it passes'),
      pickOne('任务可随时增加、开始或完成', 'Tasks can be added, started or completed anytime'),
      pickOne('文档只读纳管目录，覆盖前自动备份', 'Docs stay in managed folders and are backed up before overwrite'),
    ],

    pickProject: pickOne('先选择一个项目。', 'Select a project first.'),
    switchProject: pickOne('切换项目', 'Switch project'),
    settingsBtn: pickOne('项目设置', 'Settings'),
    projectName: pickOne('项目名称', 'Project name'),
    summary: pickOne('摘要', 'Summary'),
    status: pickOne('状态', 'Status'),
    revised: (n) => zh ? `修订 ${n}` : `rev ${n}`,
    exportProject: pickOne('导出', 'Export'),
    importProject: pickOne('导入（会替换项目内容）', 'Import (replaces project content)'),
    importPath: pickOne('导入文件（相对项目根）', 'Import file (relative to project root)'),
    exportDone: pickOne('已导出', 'Exported'),
    importDone: pickOne('已导入', 'Imported'),
    saveProject: pickOne('保存项目信息', 'Save project'),
    projectDirs: pickOne('目录', 'Folders'),
    projectDirsDesc: pickOne('添加与移除立即生效。主目录不可移除;附加目录须位于某个纳管目录内,其中的文档以「@<目录 id>/」开头寻址。', 'Adding and removing apply at once. The main folder cannot be removed; extra folders must sit inside a managed folder, and their documents are addressed as "@<folder id>/…".'),
    mainDirBadge: pickOne('主目录 · 不可移除', 'Main folder · cannot be removed'),
    dirPathLabel: pickOne('目录路径', 'Folder path'),
    dirPathPh: pickOne('目录的绝对路径', 'Absolute folder path'),
    pickFolder: pickOne('选择目录', 'Choose folder'),
    dirLabelOptional: pickOne('标签(可选)', 'Label (optional)'),
    dirLabelPh: pickOne('例如:资料、设计稿', 'For example: Research'),
    dirAddHint: pickOne('目录必须已存在,且位于某个纳管目录内;登记不会移动或修改原文件夹。', 'The folder must already exist inside a managed folder; registering it does not move or change it.'),
    dirNeedPath: pickOne('请先填写或选择目录路径。', 'Enter or choose a folder path first.'),
    dirAdded: pickOne('已添加目录', 'Folder added'),
    dirRemoved: pickOne('已移除目录', 'Folder removed'),
    confirmRemoveProjectDir: (label, path) => zh ? `移除目录「${label}」(${path})?该目录下已登记的文档会一并取消跟踪。文件夹本身不会被删除。` : `Remove the folder “${label}” (${path})? Documents registered under it stop being tracked. The folder itself is not deleted.`,
    routeTitle: pickOne('执行路线', 'Execution route'),
    routeHint: pickOne('点一步，看它下面的任务', 'Pick a step to see its tasks'),
    routeProgress: (done, total, pct) => zh ? `${done}/${total} 已完成 · ${pct}%` : `${done}/${total} done · ${pct}%`,
    now: pickOne('现在', 'Now'),
    addStep: pickOne('新增步骤', 'Add step'),
    addStepTitle: pickOne('添加步骤', 'Add a step'),
    stepTitlePh: pickOne('步骤标题', 'Step title'),
    noSteps: pickOne('还没有步骤。先新增一个步骤，再把任务挂到它下面。', 'No steps yet. Add a step first, then attach tasks to it.'),
    stepTasksMeta: (done, total) => zh ? `${done}/${total} 任务` : `${done}/${total} tasks`,
    tasksTitle: pickOne('这一步的任务', 'Tasks in this step'),
    taskStats: (doing, todo) => zh ? `${doing} 进行中 · ${todo} 待开始` : `${doing} in progress · ${todo} to do`,
    addTodoPh: pickOne('添加任务，回车保存', 'Add a task, press Enter to save'),
    doneCollapsed: (n) => zh ? `已完成 ${n} 项` : `${n} done`,
    doneExpanded: pickOne('收起已完成', 'Hide done'),
    emptyStepTasks: pickOne('这一步还没有任务。', 'No tasks in this step yet.'),
    emptyFilterTasks: pickOne('这个筛选下没有任务。', 'No tasks match this filter.'),
    allDoneTasks: (n) => zh ? `这一步的任务都完成了(共 ${n} 项),展开可查看全部。` : `All tasks in this step are done (${n}); expand to see them.`,
    reopenTask: pickOne('重新打开', 'Reopen'),
    taskMeta: (actor, priority) => zh ? `${actor} · ${priority}优先级` : `${actor} · ${priority} priority`,
    proposalKickerReview: pickOne('待你决定', 'Needs your decision'),
    proposalKickerDraft: pickOne('提案草稿', 'Proposal draft'),
    proposalKickerDecided: (label) => label,
    proposalStage: pickOne('提案评审', 'Proposal review'),
    noProposalTitle: pickOne('还没有提案', 'No proposals yet'),
    noProposalBody: pickOne('先写清要做什么，再由你决定是否通过。', 'Describe what to do, then you decide whether it passes.'),
    writeProposal: pickOne('写第一条提案', 'Write the first proposal'),
    allProposals: pickOne('全部提案', 'All proposals'),
    proposalNoteReview: pickOne('通过或驳回都会写入决定记录，之后可以继续拆任务。', 'Approving or rejecting is recorded; you can split tasks afterwards.'),
    proposalNoteDraft: pickOne('提交评审后，由你决定通过或驳回。', 'Submit it for review and you decide whether it passes.'),
    proposalNoteDecided: pickOne('已写入决定记录，可以继续修改或重新提交评审。', 'The decision is recorded; you can edit or resubmit for review.'),
    docsTitle: pickOne('项目文档', 'Project documents'),
    docsDesc: pickOne('只监控项目目录内的文本文件，改动会通知对话。', 'Only text files inside the project are watched; changes notify the chat.'),
    docsEmpty: pickOne('还没有纳管文档。读取或写入一次文档后会自动加入监控。', 'No tracked documents yet. Reading or writing one starts monitoring it.'),
    docsMore: (n) => zh ? `还有 ${n} 个文档` : `${n} more document${n === 1 ? '' : 's'}`,
    backupsLabel: (n) => zh ? `备份 ${n}` : `Backups ${n}`,
    trashLabel: (n) => zh ? `回收站 ${n}` : `Trash ${n}`,
    activityLabel: (n) => zh ? `活动 ${n} 条` : `Activity ${n}`,
    proposalTitleLabel: pickOne('提案标题', 'Proposal title'),
    proposalBodyLabel: pickOne('正文', 'Body'),
    decisionReason: pickOne('审批理由', 'Reason'),
    submitReview: pickOne('提交评审', 'Submit for review'),
    approve: pickOne('通过', 'Approve'),
    reject: pickOne('驳回', 'Reject'),
    saveDraft: pickOne('保存草稿', 'Save draft'),
    saveChanges: pickOne('保存修改', 'Save changes'),
    approveDefault: pickOne('面板通过', 'Approved in panel'),
    rejectDefault: pickOne('面板驳回', 'Rejected in panel'),
    confirmApproveProposal: (title) => zh ? `通过提案「${title}」？通过后会写入决定记录。` : `Approve “${title}”? The decision will be recorded.`,
    confirmRejectProposal: (title) => zh ? `驳回提案「${title}」？驳回后会写入决定记录。` : `Reject “${title}”? The decision will be recorded.`,
    docUntrack: pickOne('取消监控', 'Stop monitoring'),
    docReadTitle: pickOne('读取文档', 'Read document'),
    backupModalTitle: pickOne('备份与恢复', 'Backups'),
    trashModalTitle: pickOne('回收站', 'Trash'),
    activityModalTitle: pickOne('活动与审计', 'Activity & audit'),
    restore: pickOne('恢复', 'Restore'),
    retryCleanup: pickOne('已恢复，重试清理', 'Restored · retry cleanup'),
    purge: pickOne('清空回收站', 'Empty trash'),
    purgeConfirm: pickOne('这会永久删除回收站里的全部文件，不可撤销。', 'This permanently deletes every file in the trash. It cannot be undone.'),
    confirmRestore: pickOne('恢复会覆盖当前位置的同名文件（旧文件先进回收站）。继续？', 'Restoring overwrites the current file (the old one goes to the trash first). Continue?'),
    noBackups: pickOne('没有备份。', 'No backups.'),
    noTrash: pickOne('回收站是空的。', 'Trash is empty.'),
    viewAudit: pickOne('查看最近审计', 'View recent audit'),
    projectSummaryTitle: pickOne('项目摘要', 'Project summary'),
    projectSummaryEmpty: pickOne('还没有摘要。', 'No summary yet.'),
    taskModalTitle: pickOne('任务', 'Task'),
    taskStatus: pickOne('状态', 'Status'),
    taskPriority: pickOne('优先级', 'Priority'),
    startTask: pickOne('开始', 'Start'),
    markDoing: pickOne('开始', 'Start'),
    completeTask: pickOne('标记完成', 'Mark done'),
    taskCompletedToast: pickOne('任务已完成', 'Task completed'),
    importTitle: pickOne('导入与覆盖', 'Import & replace'),

    delegateSubtitle: pickOne('委派与审批', 'Delegation and approval'),
    pendingCount: (n) => zh ? `${n} 项委派在等你批准` : `${n} delegated ${plural(n, 'run', 'runs')} waiting for approval`,
    noPendingTitle: pickOne('没有待审批的委派', 'No runs waiting for approval'),
    firstPendingDesc: (harness) => zh ? `Coo 请求运行 ${harness}` : `Coo requests to run ${harness}`,
    approvalRequired: pickOne('每次运行都需要你确认', 'Every run needs your approval'),
    approvalOff: pickOne('当前不要求运行前确认', 'Runs do not require approval'),
    pendingSection: pickOne('待审批', 'Pending approval'),
    waitApproval: pickOne('等待批准', 'Waiting for approval'),
    requestMeta: (actor, time) => zh ? `${actor} 在 ${time} 请求` : `Requested by ${actor} at ${time}`,
    runMetaItem: (label, value) => `${label} ${value}`,
    workdir: pickOne('工作目录', 'Working directory'),
    timeoutItem: pickOne('超时', 'Timeout'),
    defaultTimeout: pickOne('默认 120 秒', 'Default 120 s'),
    noProjectLabel: pickOne('未绑定项目', 'No project'),
    noHarnessLabel: pickOne('未知 Harness', 'Unknown harness'),
    noShell: pickOne('不经过 shell', 'No shell'),
    gateTitle: pickOne('批准后会', 'After approval'),
    gateFacts: [
      pickOne('在项目根目录运行，不经过 shell', 'Runs in the project folder without a shell'),
      pickOne('只传入白名单里的环境变量', 'Only allowlisted environment variables are passed'),
      pickOne('最多 10 分钟，运行中可以取消', 'Up to 10 minutes; can be cancelled while running'),
    ],
    approveRun: pickOne('批准并运行', 'Approve & run'),
    denyRun: pickOne('拒绝', 'Deny'),
    cancelRun: pickOne('取消', 'Cancel'),
    // 如实表述:本 World 只决定启动什么、从哪里启动;被委派 Harness 自身的权限管不住。
    confirmApprove: (id) => zh ? `批准并启动委派 ${id}？命令会从配置的工作目录启动,只传入允许的环境变量;但被委派 Harness 能做什么取决于它自己的运行环境,本 World 管不住,工作目录只是起点。` : `Approve and start ${id}? The command starts in the configured working directory with only the allowed environment variables; but what the delegated harness can do depends on its own runtime, which this World cannot confine. The working directory is only a starting point.`,
    confirmDeny: (id) => zh ? `拒绝委派 ${id}？` : `Deny delegation ${id}?`,
    noPending: pickOne('没有待审批的委派。', 'No delegations waiting for approval.'),
    approveGateHint: pickOne('批准后开始计时；输出上限 256 KB。', 'The timer starts on approval; output is capped at 256 KB.'),
    envTitle: pickOne('运行环境', 'Run environment'),
    envVarsLabel: pickOne('允许传入的环境变量', 'Environment variables passed in'),
    envNone: pickOne('无额外变量', 'No extra variables'),
    outputCap: pickOne('输出上限', 'Output cap'),
    envUnresolved: pickOne('(未解析)', '(unresolved)'),
    envCopy: pickOne('复制', 'Copy'),
    envCopied: pickOne('已复制命令', 'Command copied'),
    envCopyFail: pickOne('复制失败,请手动选中命令后复制。', 'Could not copy. Select the command and copy it manually.'),
    envFactShell: pickOne('不经过 shell,直接启动上面的命令', 'Starts the command above without a shell'),
    envFactCwd: pickOne('工作目录只是起点:权限取决于被委派 Harness 自身的运行环境', 'The working directory is only a starting point; permissions depend on the delegated harness and its own runtime'),
    envFactLimits: (timeout) => zh ? `超时 ${timeout},运行中可以取消` : `Times out after ${timeout}; can be cancelled while running`,
    approveGateHintFor: (cap) => zh ? `批准后开始计时;输出上限 ${cap}。` : `The timer starts on approval; output is capped at ${cap}.`,
    selfReviewBanner: pickOne('自我审核档位:Agent 自行审核后执行,不经过这里批准;每一笔都写审计回执', 'Self-review mode: the agent reviews and runs on its own without approval here; every run writes an audit receipt'),
    selfReviewTag: pickOne('自我审核', 'Self-reviewed'),
    harnesses: pickOne('Harness 白名单', 'Harness allowlist'),
    harnessDesc: pickOne('只有登记过的命令可以接收委派。', 'Only registered commands can receive delegations.'),
    harnessEmpty: pickOne('还没有配置 Harness。到「设置与安全」添加。', 'No harness configured yet. Add one in Settings & Safety.'),
    harnessManageHint: pickOne('在「设置与安全」页签添加或移除 Harness。', 'Add or remove harnesses in the Settings & Safety tab.'),
    harnessDetails: pickOne('Harness 详情', 'Harness details'),
    lastRun: pickOne('上次运行', 'Last run'),
    noRuns: pickOne('还没有运行', 'No runs yet'),
    recentRuns: pickOne('最近运行', 'Recent runs'),
    allRuns: pickOne('全部', 'All'),
    runOutputTitle: pickOne('运行输出', 'Run output'),
    runRetain: pickOne('保留最近 20 次运行', 'Keeps the last 20 runs'),
    runLogRetain: pickOne('日志保留 30 天', 'Logs kept for 30 days'),
    footerAudit: pickOne('批准与拒绝都会写入审计记录。', 'Approvals and denials are written to the audit log.'),
    defaultLimits: pickOne('输出上限 256 KB · 默认超时 120 秒', 'Output cap 256 KB · default timeout 120 s'),
    viewOutput: pickOne('查看', 'View'),
    harnessNotSet: pickOne('未设置', 'Not set'),

    securityOn: pickOne('安全边界生效中', 'Safety boundary is active'),
    securityDesc: pickOne('AI 只能读写纳管目录内的文本文件', 'The AI can only read and write text files inside managed folders'),
    settingsSummary: (dirs, harnesses) => zh ? `${dirs} 个目录 · ${harnesses} 个 Harness · 覆盖前自动备份` : `${dirs} folders · ${harnesses} harnesses · backup before overwrite`,
    managedDirs: pickOne('纳管目录', 'Managed folders'),
    dirsDesc: pickOne('AI 只能读写这些目录里的项目文件。', 'The AI can only read and write project files inside these folders.'),
    pathFence: pickOne('路径围栏', 'Path fence'),
    dirMeta: (projects) => zh ? `${projects} 个项目 · 可读写` : `${projects} ${plural(projects, 'project', 'projects')} · read/write`,
    dirNewPh: 'D:\\Work\\new-project',
    dirInputHint: pickOne('支持绝对路径；保存前会校验目录是否存在。', 'Absolute paths only; the folder is checked before saving.'),
    pickDir: pickOne('选择…', 'Choose…'),
    addDirShort: pickOne('添加', 'Add'),
    confirmRemoveDir: (d) => zh ? `移除纳管目录 ${d} 吗？` : `Remove managed folder ${d}?`,
    affectedProjects: (n) => zh ? `有 ${n} 个项目位于其中，移除后它们会暂时不可读写。` : `${n} project(s) live inside it and will lose access temporarily.`,
    confirmRemoveHarness: (id) => zh ? `移除 Harness ${id}？` : `Remove harness ${id}?`,
    harnessEditor: pickOne('Harness 白名单', 'Harness allowlist'),
    addHarnessTitle: pickOne('添加 Harness', 'Add harness'),
    harnessId: 'id',
    harnessLabel: pickOne('显示名', 'Label'),
    command: pickOne('命令', 'Command'),
    args: pickOne('参数（每行一个）', 'Arguments (one per line)'),
    harnessArgsPh: pickOne('每行一个参数', 'One argument per line'),
    harnessIdPh: 'codex',
    harnessLabelPh: 'Codex',
    commandPh: 'codex',
    cwdMode: pickOne('工作目录', 'Working directory'),
    cwdProject: pickOne('项目根', 'Project root'),
    cwdManaged: pickOne('第一个纳管目录', 'First managed folder'),
    timeout: pickOne('超时（毫秒）', 'Timeout (ms)'),
    maxOutput: pickOne('输出上限（字节）', 'Output cap (bytes)'),
    envAllow: pickOne('允许的环境变量（逗号分隔）', 'Allowed env vars (comma separated)'),
    envAllowPh: 'OPENAI_API_KEY, HTTPS_PROXY',
    stdinPrompt: pickOne('把 prompt 写进 stdin', 'Write prompt to stdin'),
    harnessListTitle: pickOne('Harness 白名单', 'Harness allowlist'),
    harnessDesc2: pickOne('只有在这里登记过的命令才能接收委派。', 'Only commands registered here can receive delegations.'),
    harnessViewRuns: pickOne('查看运行', 'View runs'),
    harnessEdit: pickOne('编辑', 'Edit'),
    harnessRemove: pickOne('移除', 'Remove'),
    safety: pickOne('安全参数', 'Safety settings'),
    safetyDesc: pickOne('修改后立即生效；带琥珀点的开关会降低安全性。', 'Changes apply immediately; amber-marked switches lower safety.'),
    riskLegend: pickOne('降低安全性', 'Lowers safety'),
    saveSafety: pickOne('保存安全参数', 'Save safety settings'),
    rebuildNote: pickOne('改动后需重启 World', 'Needs a World restart'),
    configLabels: {
      docWatchEnabled: pickOne('监控文档变化', 'Watch document changes'),
      docWatchIntervalSec: pickOne('文档扫描间隔', 'Scan interval'),
      maxFileBytes: pickOne('单文件上限', 'Max file size'),
      maxWritesPerMinute: pickOne('每分钟写操作', 'Writes per minute'),
      allowOverwrite: pickOne('允许覆盖已有文档', 'Allow overwriting documents'),
      allowSoftDelete: pickOne('允许软删除文档', 'Allow soft deleting documents'),
      harnessRequireApproval: pickOne('Harness 需要批准', 'Harness needs approval'),
      executionMode: pickOne('执行档位', 'Execution mode'),
      harnessTimeoutMs: pickOne('Harness 默认超时', 'Harness default timeout'),
      harnessMaxOutputBytes: pickOne('Harness 输出上限', 'Harness output cap'),
      auditRetentionDays: pickOne('审计保留', 'Audit retention'),
    },
    configHints: {
      docWatchEnabled: pickOne('外部改动会通知对话', 'External changes notify the chat'),
      docWatchIntervalSec: pickOne('改动后需重启 World', 'Needs a World restart'),
      maxFileBytes: pickOne('超过就拒绝读写', 'Larger files are rejected'),
      maxWritesPerMinute: pickOne('AI 与人类共用', 'Shared by AI and people'),
      allowOverwrite: pickOne('覆盖前自动备份', 'Backs up before overwriting'),
      allowSoftDelete: pickOne('删除只进回收站', 'Deletes go to the trash'),
      harnessRequireApproval: pickOne('关掉后 AI 可直接运行', 'Off means AI can run directly'),
      executionMode: pickOne('自我审核档位下,Agent 会在没有人类批准的情况下启动白名单里的外部命令。', 'In self-review mode the agent starts allowlisted external commands without human approval.'),
      harnessTimeoutMs: pickOne('超时后强制结束', 'Terminates on timeout'),
      harnessMaxOutputBytes: pickOne('超出部分写入日志', 'Extra output goes to the log'),
      auditRetentionDays: pickOne('超期记录自动清理', 'Older entries are cleaned up'),
    },
    /** 枚举型配置项的选项:顺序与 ENUM_VALUES 一致,第一项即默认档。 */
    configOptions: {
      executionMode: zh
        ? [{ value: 'require-approval', label: '需要批准(默认)' }, { value: 'self-review', label: '自我审核' }]
        : [{ value: 'require-approval', label: 'Require approval (default)' }, { value: 'self-review', label: 'Self-review' }],
    },
    configUnits: {
      docWatchIntervalSec: pickOne('秒', 's'),
      maxFileBytes: pickOne('字节', 'bytes'),
      maxWritesPerMinute: pickOne('次', 'writes'),
      harnessTimeoutMs: pickOne('毫秒', 'ms'),
      harnessMaxOutputBytes: pickOne('字节', 'bytes'),
      auditRetentionDays: pickOne('天', 'days'),
    },
    dataTitle: pickOne('数据与恢复', 'Data & recovery'),
    backups: pickOne('备份', 'Backups'),
    trash: pickOne('回收站', 'Trash'),
    audit: pickOne('审计', 'Audit'),
    latestBackup: pickOne('最近', 'Latest'),
    latestAudit: pickOne('最新', 'Latest'),
    viewBackup: pickOne('查看备份', 'View backups'),
    openTrash: pickOne('打开回收站', 'Open trash'),
    auditRetain: (days) => zh ? `保留 ${days} 天` : `Kept ${days} days`,
    auditEmpty: pickOne('还没有审计记录。', 'No audit entries yet.'),
    auditDenied: pickOne('已拒绝', 'denied'),
    auditError: pickOne('出错', 'error'),
    receiptRun: pickOne('运行', 'run'),
    receiptProposal: pickOne('提案', 'proposal'),
    receiptStarted: (self) => (self ? pickOne('开始(自我审核)', 'started (self-reviewed)') : pickOne('开始', 'started')),
    receiptEnded: (status, self) => (zh ? `结束(${status}${self ? ',自我审核' : ''})` : `ended (${status.charAt(0).toLowerCase()}${status.slice(1)}${self ? ', self-reviewed' : ''})`),
    selfReviewOn: pickOne('自我审核档位已开启', 'Self-review mode is on'),
    selfReviewBannerDesc: pickOne('Agent 可在没有人类批准的情况下启动白名单里的外部命令;它们不受纳管目录限制,事后凭审计回执追查。', 'The agent can start allowlisted external commands without human approval; they are not confined to managed folders and are traced afterwards by audit receipts.'),
    modeWarning: pickOne('自我审核档位下,Agent 会在没有人类批准的情况下启动白名单里的外部命令,只能事后凭审计回执追查。', 'In self-review mode the agent starts allowlisted external commands without human approval; they can only be traced afterwards through audit receipts.'),
    harnessHintSelfReview: pickOne('自我审核档位已开启:外部运行不需要你批准,每一笔都写审计回执。', 'Self-review mode is on: external runs do not need your approval, and every run writes an audit receipt.'),
    footerLock: pickOne('Harness 白名单与纳管目录只由你在面板中修改。', 'Only you can change harness allowlists and managed folders from the panel.'),
    configPath: 'worlds.project-hub',
    auditVerbs: {
      'project.create': pickOne('创建了项目', 'created project'),
      'project.join': pickOne('加入了项目', 'joined project'),
      'project.update': pickOne('更新了项目', 'updated project'),
      'project.import': pickOne('导入了项目', 'imported project'),
      'step.add': pickOne('新增了步骤', 'added step'),
      'step.update': pickOne('更新了步骤', 'updated step'),
      'todo.add': pickOne('新增了任务', 'added task'),
      'todo.update': pickOne('更新了任务', 'updated task'),
      'todo.done': pickOne('完成了任务', 'completed task'),
      'proposal.add': pickOne('新增了提案', 'added proposal'),
      'proposal.update': pickOne('更新了提案', 'updated proposal'),
      'proposal.decide': pickOne('决定了提案', 'decided proposal'),
      'doc.delete': pickOne('删除了文档', 'deleted document'),
      'doc.track': pickOne('开始监控文档', 'started watching document'),
      'doc.untrack': pickOne('取消监控文档', 'stopped watching document'),
      'doc.hash': pickOne('检测到文档改动', 'detected document change'),
      'harness.add': pickOne('新增了 Harness', 'added harness'),
      'harness.remove': pickOne('移除了 Harness', 'removed harness'),
      'harness.request': pickOne('请求运行 Harness', 'requested harness run'),
      'harness.approve': pickOne('批准了 Harness', 'approved harness run'),
      'harness.deny': pickOne('拒绝了 Harness', 'denied harness run'),
      'harness.receipt': pickOne('记下 Harness 执行回执', 'recorded a harness execution receipt'),
      'managedDir.add': pickOne('添加了纳管目录', 'added managed folder'),
      'managedDir.remove': pickOne('移除了纳管目录', 'removed managed folder'),
      'project.directory.add': pickOne('添加了项目目录', 'added project folder'),
      'project.directory.remove': pickOne('移除了项目目录', 'removed project folder'),
      'audit.broken': pickOne('检测到审计链断点', 'detected a broken audit chain'),
    },
  };
  return t;
}

/** 键清单不手写:按配置值的类型现推(新增旋钮只改 config.ts)。 */
const boolKeys = (config) => Object.keys(config || {}).filter((key) => typeof config[key] === 'boolean');
const numberKeys = (config) => Object.keys(config || {}).filter((key) => typeof config[key] === 'number');
const WARN_KEYS = new Set(['allowOverwrite', 'allowSoftDelete', 'harnessRequireApproval']);
const RESTART_KEYS = new Set(['docWatchIntervalSec']);

/**
 * 枚举型配置项:类型推不出来的字符串键在这里登记,取值顺序即选项顺序,第一项是默认档。
 * 缺失或未知的取值回落到默认档,与服务端 fail-closed 的回落一致。
 */
const ENUM_VALUES = { executionMode: ['require-approval', 'self-review'] };
const ENUM_KEYS = new Set(Object.keys(ENUM_VALUES));
/** 选了这些取值会降低安全性:行首亮琥珀点,并在该行下方展开一行警示。 */
const RISKY_VALUES = { executionMode: new Set(['self-review']) };

function enumValue(config, key) {
  const allowed = ENUM_VALUES[key] || [];
  const raw = config ? config[key] : undefined;
  return typeof raw === 'string' && allowed.includes(raw) ? raw : allowed[0];
}

/** 项目占用的全部目录:新形状是 directories 数组,旧形状只有 rootDir。 */
function dirPathsOf(project) {
  const raw = Array.isArray(project && project.directories) ? project.directories : [];
  const out = raw
    .map((d) => (typeof d === 'string' ? d : d && typeof d.path === 'string' ? d.path : ''))
    .filter(Boolean);
  if (!out.length && project && typeof project.rootDir === 'string' && project.rootDir) out.push(project.rootDir);
  return out;
}

/**
 * 服务端固定写进运行记录的说明原文。英文界面给对照译文;原文一旦变了就原样显示新文案,
 * 不拿旧译文去盖它。
 */
const HARNESS_ENVIRONMENT_NOTE_ZH = '权限取决于被委派 harness 自身的运行环境;cwd 只是起点,不代表它只能在该目录活动';
const HARNESS_ENVIRONMENT_NOTE_EN = 'Permissions depend on the delegated harness and its own runtime; the working directory is only a starting point, not a limit on where it can act';

function noteText(note, zh) {
  const s = String(note ?? '');
  return !zh && s === HARNESS_ENVIRONMENT_NOTE_ZH ? HARNESS_ENVIRONMENT_NOTE_EN : s;
}

/** 参数逐个按边界引用:含空白的参数不会被看成好几段,空参数也占一位。 */
function quoteArg(arg) {
  const s = String(arg ?? '');
  return s === '' || /[\s"]/.test(s) ? `"${s.replace(/"/g, '\\"')}"` : s;
}

/** 完整命令行:可执行文件加解析后的参数,不截断。 */
function commandLine(env) {
  const args = Array.isArray(env && env.args) ? env.args : [];
  return [String((env && env.command) ?? ''), ...args.map(quoteArg)].join(' ').trim();
}

/** 毫秒写成「120 秒」这样的时长;不是正数就返回空串,由调用方回落到默认值。 */
function formatMs(ms, zh) {
  const n = Number(ms);
  if (!Number.isFinite(n) || n <= 0) return '';
  if (n < 1000) return zh ? `${Math.round(n)} 毫秒` : `${Math.round(n)} ms`;
  const s = n / 1000;
  const shown = Number.isInteger(s) ? String(s) : s.toFixed(1);
  return zh ? `${shown} 秒` : `${shown} s`;
}

function runEnvironment(run) {
  return run && run.environment && typeof run.environment === 'object' ? run.environment : null;
}

/** 超时文案:有披露的真实环境就用生效值;旧运行退回条目超时或全局默认。 */
function runTimeout(t, zh, env, harness) {
  if (env) return formatMs(env.timeoutMs, zh) || t.defaultTimeout;
  return harness && harness.timeoutMs > 0
    ? `${Math.max(1, Math.round(harness.timeoutMs / 1000))}${zh ? ' 秒' : ' s'}`
    : t.defaultTimeout;
}

/** 「批准后会」的几条事实:有真实环境就按它写,没有才用固定说法。 */
function runFacts(t, env, timeout) {
  return env ? [t.envFactShell, t.envFactCwd, t.envFactLimits(timeout)] : t.gateFacts;
}

function runGateHint(ctx, t, env) {
  return env ? t.approveGateHintFor(fmtBytes(ctx, env.maxOutputBytes)) : t.approveGateHint;
}

async function copyText(ctx, t, text) {
  try {
    if (typeof navigator === 'undefined' || !navigator.clipboard || typeof navigator.clipboard.writeText !== 'function') {
      throw new Error('clipboard unavailable');
    }
    await navigator.clipboard.writeText(text);
    toast(ctx, t.envCopied, 'plain');
  } catch {
    // 剪贴板不可用(权限或非安全上下文):命令仍可选中,提示用户手动复制。
    toast(ctx, t.envCopyFail, 'bad');
  }
}

/**
 * 按运行记录里披露的真实环境渲染:完整命令、工作目录、允许传入的环境变量名、超时、输出上限,
 * 以及「工作目录只是起点」那段说明。委派面板的待批准卡片与总览的审阅弹窗共用。
 */
function environmentBlock(ctx, t, env) {
  const ui = ctx.ui;
  const zh = /^zh/i.test(String(ctx.language || ''));
  const box = h(ui, 'div', 'ph-env');
  const head = h(ui, 'div', 'ph-env__head');
  head.append(h(ui, 'span', 'ph-micro', t.envTitle), h(ui, 'span', 'ph-env__tag', t.noShell));
  box.append(head);
  const line = commandLine(env);
  const cmd = h(ui, 'div', 'ph-env__cmd');
  const code = h(ui, 'span', 'ph-mono ph-env__code', line || '—');
  code.title = line;
  cmd.append(code, button(ctx, t.envCopy, 'ph-btn ph-btn--ghost ph-btn--sm', () => copyText(ctx, t, line)));
  box.append(cmd);
  const vars = Array.isArray(env.envAllow) ? env.envAllow.filter((x) => typeof x === 'string' && x) : [];
  const rows = [
    [t.workdir, env.cwd || t.envUnresolved, true],
    [t.envVarsLabel, vars.length ? vars.join(', ') : t.envNone, true],
    [t.timeoutItem, formatMs(env.timeoutMs, zh) || t.harnessNotSet, false],
    [t.outputCap, Number(env.maxOutputBytes) > 0 ? fmtBytes(ctx, env.maxOutputBytes) : t.harnessNotSet, false],
  ];
  const list = h(ui, 'div', 'ph-kvlist');
  for (const [key, value, mono] of rows) {
    const row = h(ui, 'div', 'ph-kvrow');
    row.append(h(ui, 'span', 'ph-kvrow__k', key), h(ui, 'span', `ph-kvrow__v ${mono ? 'ph-mono' : ''}`.trim(), value));
    list.append(row);
  }
  box.append(list);
  if (env.note) {
    const foot = h(ui, 'div', 'ph-env__foot');
    foot.append(icon(ui, 'info'), h(ui, 'span', null, noteText(env.note, zh)));
    box.append(foot);
  }
  return box;
}

function message(error) {
  return error && error.message ? error.message : String(error);
}

function h(ui, tag, className, text) {
  const node = ui.h(tag);
  if (className) node.className = className;
  if (text !== undefined && text !== null) node.textContent = String(text);
  return node;
}

function icon(ui, name, cls) {
  return h(ui, 'span', `ph-ico ph-ico--${name} ${cls || ''}`.trim());
}

function iconWithText(ui, name, text) {
  const wrap = h(ui, 'span', 'ph-inline-icon');
  wrap.append(icon(ui, name), h(ui, 'span', null, text));
  return wrap;
}

function iconButton(ctx, name, label, cls, onClick, opts) {
  const b = button(ctx, '', cls, onClick, opts);
  b.append(icon(ctx.ui, name), h(ctx.ui, 'span', null, label));
  return b;
}

function linkIconButton(ui, name, label, onClick, cls) {
  const b = linkButton(ui, '', onClick, cls);
  b.append(icon(ui, name), h(ui, 'span', null, label));
  return b;
}

function folderIcon(ui, soft, iconName) {
  const wrap = h(ui, 'span', `ph-foldericon ${soft ? 'ph-foldericon--soft' : ''}`.trim());
  wrap.append(icon(ui, iconName || 'folder'));
  return wrap;
}

function append(parent, ...items) {
  for (const item of items) {
    if (item === undefined || item === null || item === false) continue;
    parent.append(item);
  }
  return parent;
}

function toast(ctx, text, tone) {
  try {
    ctx.ui.toast(String(text), tone || 'plain');
  } catch {
    /* 宿主不支持 toast 时不影响面板 */
  }
}

/** 每个面板一根行内错误条:失败停在原地,直到被下一条错误替换或手动关闭。 */
const panelErrors = new WeakMap();

function showPanelError(ctx, text) {
  let line = panelErrors.get(ctx);
  if (!line) {
    line = ctx.ui.h('div', 'ph-inline-error');
    line.title = '点击关闭';
    line.addEventListener('click', () => {
      line.remove();
      panelErrors.delete(ctx);
    });
    if (ctx.root.prepend) ctx.root.prepend(line);
    else ctx.root.insertBefore(line, ctx.root.firstChild);
    panelErrors.set(ctx, line);
  }
  line.textContent = String(text || '');
}

async function call(ctx, t, method, args) {
  try {
    return await ctx.invoke(method, args || []);
  } catch (error) {
    const text = `${t.failed}: ${message(error)}`;
    toast(ctx, text, 'bad');
    showPanelError(ctx, text);
    return undefined;
  }
}

async function quiet(ctx, method, args, fallback) {
  try {
    return await ctx.invoke(method, args || []);
  } catch {
    return fallback;
  }
}

async function confirmAction(ctx, options) {
  try {
    return !!(await ctx.ui.confirm(options));
  } catch {
    return false;
  }
}

function fmtClock(ctx, value) {
  try {
    if (ctx.ui.fmt && typeof ctx.ui.fmt.clock === 'function') return String(ctx.ui.fmt.clock(value));
  } catch {
    /* fall through */
  }
  const d = new Date(value);
  if (Number.isNaN(d.getTime())) return String(value || '—');
  return d.toLocaleString();
}

function fmtBytes(ctx, value) {
  try {
    if (ctx.ui.fmt && typeof ctx.ui.fmt.bytes === 'function') return String(ctx.ui.fmt.bytes(value));
  } catch {
    /* fall through */
  }
  return `${Number(value) || 0} B`;
}

function clip(text, max) {
  const s = String(text ?? '').replace(/\s+/g, ' ').trim();
  return s.length > max ? `${s.slice(0, Math.max(0, max - 1))}…` : s;
}

function firstLine(text, max) {
  const s = String(text ?? '').trim().split(/\r?\n/)[0] || '';
  return clip(s, max);
}

function statusLabel(t, kind, value) {
  const group = t.st[kind];
  return (group && group[value]) || String(value ?? '');
}

/** 状态 → 徽章色调;没列出的状态一律 neutral。 */
const TONE_BY_KIND = {
  project: { active: 'accent', paused: 'warn', done: 'accent' },
  step: { done: 'accent', doing: 'accent', blocked: 'warn' },
  todo: { done: 'accent', doing: 'accent', blocked: 'warn', review: 'warn' },
  proposal: { approved: 'accent', rejected: 'danger', review: 'warn' },
  run: { succeeded: 'accent', approved: 'accent', failed: 'danger', denied: 'danger', 'pending-approval': 'warn', running: 'warn' },
};

function toneFor(kind, value) {
  return (TONE_BY_KIND[kind] && TONE_BY_KIND[kind][value]) || 'neutral';
}

function badge(ui, text, tone) {
  const b = h(ui, 'span', `ph-badge ph-badge--${tone || 'neutral'}`, text);
  const dot = h(ui, 'span', 'ph-badge__dot', '');
  b.replaceChildren(dot, h(ui, 'span', 'ph-badge__text', text));
  return b;
}

function statusBadge(ui, t, kind, value) {
  return badge(ui, statusLabel(t, kind, value), toneFor(kind, value));
}

function meter(ui, percent, cls) {
  const track = h(ui, 'div', `ph-meter ${cls || ''}`.trim());
  const fill = h(ui, 'div', 'ph-meter__fill');
  fill.style.width = `${Math.max(0, Math.min(100, Math.round(percent)))}%`;
  track.append(fill);
  return track;
}

function field(ui, label, control, hint) {
  const wrap = h(ui, 'div', 'ph-field');
  wrap.append(h(ui, 'div', 'ph-field__label', label), control);
  if (hint) wrap.append(h(ui, 'div', 'ph-field__hint', hint));
  return wrap;
}

function textInput(ui, value, placeholder, cls, type) {
  const el = h(ui, 'input', `ph-input ${cls || ''}`.trim());
  el.type = type || 'text';
  el.value = value === undefined || value === null ? '' : String(value);
  if (placeholder) el.placeholder = placeholder;
  return el;
}

function textArea(ui, value, placeholder, cls, rows) {
  const el = h(ui, 'textarea', `ph-input ph-textarea ${cls || ''}`.trim());
  el.value = value === undefined || value === null ? '' : String(value);
  if (placeholder) el.placeholder = placeholder;
  el.rows = rows || 4;
  return el;
}

function selectInput(ui, options, value, cls, onChange) {
  const el = h(ui, 'select', `ph-select ${cls || ''}`.trim());
  for (const option of options) {
    const opt = h(ui, 'option', null, option.label);
    opt.value = String(option.value);
    el.append(opt);
  }
  el.value = value === undefined || value === null ? '' : String(value);
  if (typeof onChange === 'function') el.addEventListener('change', () => onChange(el.value));
  return el;
}

function button(ctx, label, cls, onClick, options) {
  const opts = options || {};
  const b = h(ctx.ui, 'button', cls, label);
  b.type = 'button';
  if (opts.title) b.title = opts.title;
  b.addEventListener('click', async (ev) => {
    if (opts.stop && ev && typeof ev.stopPropagation === 'function') ev.stopPropagation();
    if (b.disabled) return;
    b.disabled = true;
    try {
      await onClick(ev);
    } finally {
      b.disabled = false;
    }
  });
  return b;
}

function linkButton(ui, label, onClick, cls) {
  const b = h(ui, 'button', `ph-link ${cls || ''}`.trim(), label);
  b.type = 'button';
  b.addEventListener('click', onClick);
  return b;
}

function openModal(ctx, title, opts) {
  const options = opts || {};
  const ui = ctx.ui;
  const wrapper = h(ui, 'div', 'ph-drawer');
  const body = h(ui, 'div', 'ph-modal__body');
  const foot = h(ui, 'div', 'ph-modal__foot');
  append(wrapper, body, foot);
  let closed = false;
  let disposable = null;
  let titleEl = null;
  const close = () => {
    if (closed) return;
    closed = true;
    if (disposable && typeof disposable.dispose === 'function') disposable.dispose();
    else if (disposable && typeof disposable.close === 'function') disposable.close();
    else if (disposable && disposable.backdrop && typeof disposable.backdrop.remove === 'function') disposable.backdrop.remove();
    if (options.onClose) options.onClose();
  };
  if (typeof ui.drawer === 'function') {
    disposable = ui.drawer(title, wrapper);
    if (!disposable) disposable = { dispose() { if (typeof wrapper.remove === 'function') wrapper.remove(); } };
    return { body, foot, titleEl, close, backdrop: null, modal: null };
  }
  const backdrop = h(ui, 'div', 'ph-modal-backdrop');
  const modal = h(ui, 'div', 'ph-modal');
  const head = h(ui, 'div', 'ph-modal__head');
  titleEl = h(ui, 'div', 'ph-modal__title', title);
  const closeBtn = h(ui, 'button', 'ph-modal__close', '');
  closeBtn.type = 'button';
  closeBtn.append(icon(ui, 'x'));
  closeBtn.title = pickCloseTitle(ctx);
  append(head, titleEl, closeBtn);
  append(modal, head, wrapper);
  backdrop.append(modal);
  ctx.root.append(backdrop);
  closeBtn.addEventListener('click', close);
  backdrop.addEventListener('click', (ev) => { if (ev && ev.target === backdrop) close(); });
  disposable = { dispose() { if (typeof backdrop.remove === 'function') backdrop.remove(); }, backdrop, modal };
  return { body, foot, titleEl, close, backdrop, modal };
}

function pickCloseTitle(ctx) {
  return /^zh/i.test(String(ctx.language || '')) ? '关闭' : 'Close';
}

function modalActions(ui, ...items) {
  const row = h(ui, 'div', 'ph-modal__actions');
  append(row, ...items);
  return row;
}

function cancelButton(ctx, modal, t) {
  return button(ctx, t.cancel, 'ph-btn ph-btn--ghost', () => modal.close());
}

function actorLabel(t, actor) {
  return t.st.actor[actor] || String(actor || 'system');
}

/** 把一次 Harness 执行回执写成一行人话;缺哪一段就省略哪一段。 */
function receiptText(t, event, receipt) {
  const parts = [(t.auditVerbs && t.auditVerbs['harness.receipt']) || 'harness.receipt'];
  if (receipt.runId) parts.push(`${t.receiptRun} ${receipt.runId}`);
  if (receipt.proposalId) parts.push(`${t.receiptProposal} ${receipt.proposalId}`);
  const self = receipt.action === 'self-review-run';
  if (receipt.result === 'started') parts.push(t.receiptStarted(self));
  else if (receipt.result) parts.push(t.receiptEnded(statusLabel(t, 'run', receipt.result), self));
  // 回执里没有 harnessId 时(服务端稍后才补)只留运行 id,不猜是哪个 Harness。
  const harnessId = receipt.harnessId || (event && event.harnessId);
  if (harnessId) parts.push(`Harness ${harnessId}`);
  return parts.join(' · ');
}

function prettyAudit(t, event) {
  const receipt = event && event.receipt && typeof event.receipt === 'object' ? event.receipt : null;
  if (receipt) return clip(receiptText(t, event, receipt), 200);
  const verb = (t.auditVerbs && t.auditVerbs[event.action]) || event.action || '';
  let text = verb;
  if (event.detail) text += ` ${event.detail}`;
  if (event.result && event.result !== 'ok') text += ` · ${event.result === 'denied' ? t.auditDenied : t.auditError}`;
  return clip(text, 140);
}

function auditRow(ctx, t, event, withTime) {
  const ui = ctx.ui;
  const row = h(ui, 'div', event && event.receipt ? 'ph-auditrow ph-auditrow--receipt' : 'ph-auditrow');
  row.append(h(ui, 'span', 'ph-auditrow__time', fmtClock(ctx, event.ts)));
  row.append(h(ui, 'span', `ph-dot ph-dot--${event.actor === 'ai' ? 'accent' : event.actor === 'human' ? 'ink' : 'dim'}`, ''));
  row.append(h(ui, 'span', 'ph-auditrow__who', actorLabel(t, event.actor)));
  row.append(h(ui, 'span', 'ph-auditrow__text', prettyAudit(t, event)));
  return row;
}

function emptyBox(ui, title, body) {
  const box = h(ui, 'div', 'ph-emptybox');
  box.append(h(ui, 'div', 'ph-emptybox__title', title));
  if (body) box.append(h(ui, 'div', 'ph-emptybox__body', body));
  return box;
}

// ---------------------------------------------------------------------------
// 总览
// ---------------------------------------------------------------------------

function priorityRank(p) {
  return { urgent: 0, high: 1, normal: 2, low: 3 }[p] ?? 4;
}

function pickOpenTodo(detail) {
  const todos = (detail && Array.isArray(detail.todos) ? detail.todos : []).filter((x) => x.status !== 'done');
  if (!todos.length) return null;
  return [...todos].sort((a, b) => {
    const da = a.status === 'doing' ? 0 : 1;
    const db = b.status === 'doing' ? 0 : 1;
    if (da !== db) return da - db;
    const pa = priorityRank(a.priority);
    const pb = priorityRank(b.priority);
    if (pa !== pb) return pa - pb;
    return String(a.createdAt || '').localeCompare(String(b.createdAt || ''));
  })[0];
}

function stepTaskCounts(project, step) {
  const items = (project?.todos || []).filter((x) => x.stepId === step.id);
  return { done: items.filter((x) => x.status === 'done').length, total: items.length };
}

function sortedSteps(project) {
  return [...((project && Array.isArray(project.steps) ? project.steps : []))].sort((a, b) => (a.order || 0) - (b.order || 0));
}

function buildMiniRail(ui, t, project, summary) {
  const steps = sortedSteps(project);
  if (!steps.length) {
    const total = summary?.counts?.todos || 0;
    const done = summary?.counts?.todosDone || 0;
    const wrap = h(ui, 'div', 'ph-mini-fallback');
    wrap.append(meter(ui, total ? (done / total) * 100 : 0));
    wrap.append(h(ui, 'div', 'ph-mini-fallback__label', t.tasksMeta(done, total)));
    return wrap;
  }
  const shown = steps.length > 5 ? steps.slice(0, 4) : steps;
  let active = shown.findIndex((s) => s.status === 'doing');
  if (active < 0) active = shown.findIndex((s) => s.status !== 'done');
  let lastDone = -1;
  for (let i = 0; i < shown.length; i += 1) if (shown[i].status === 'done') lastDone = i;
  const n = shown.length;
  const rail = h(ui, 'div', 'ph-mini-rail');
  const inner = h(ui, 'div', 'ph-mini-rail__inner');
  const leftPct = 100 / (2 * n);
  const track = h(ui, 'div', 'ph-mini-rail__track');
  track.style.left = `${leftPct}%`;
  track.style.right = `${leftPct}%`;
  inner.append(track);
  const progress = h(ui, 'div', 'ph-mini-rail__progress');
  const spanTo = active >= 0 ? active : Math.max(0, lastDone);
  progress.style.left = `${leftPct}%`;
  progress.style.width = `${(spanTo * 100) / n}%`;
  inner.append(progress);
  const stations = h(ui, 'div', 'ph-mini-rail__stations');
  for (const step of shown) {
    const st = h(ui, 'div', 'ph-ministation');
    const dot = h(ui, 'div', `ph-minidot ph-minidot--${step.status === 'done' ? 'done' : step.status === 'doing' ? 'doing' : step.status === 'blocked' ? 'blocked' : 'todo'}`);
    if (step.status === 'done') dot.append(icon(ui, 'check'));
    const label = h(ui, 'div', `ph-ministation__label ${step.status === 'doing' ? 'is-active' : ''}`, step.title);
    st.append(dot, label);
    stations.append(st);
  }
  inner.append(stations);
  rail.append(inner);
  if (steps.length > shown.length) rail.append(h(ui, 'div', 'ph-mini-rail__more', `+${steps.length - shown.length}`));
  return rail;
}

function buildStaticRail(ui, labels, activeIndex) {
  const n = labels.length;
  const rail = h(ui, 'div', 'ph-previewrail');
  const inner = h(ui, 'div', 'ph-previewrail__inner');
  const leftPct = 100 / (2 * n);
  const track = h(ui, 'div', 'ph-previewrail__track');
  track.style.left = `${leftPct}%`;
  track.style.right = `${leftPct}%`;
  inner.append(track);
  const progress = h(ui, 'div', 'ph-previewrail__progress');
  progress.style.left = `${leftPct}%`;
  progress.style.width = `${(activeIndex * 100) / n}%`;
  inner.append(progress);
  const stations = h(ui, 'div', 'ph-previewrail__stations');
  labels.forEach((label, i) => {
    const st = h(ui, 'div', 'ph-previewstation');
    const dot = h(ui, 'div', `ph-minidot ph-minidot--${i < activeIndex ? 'done' : i === activeIndex ? 'doing' : 'todo'}`);
    if (i < activeIndex) dot.append(icon(ui, 'check'));
    st.append(dot, h(ui, 'div', `ph-mini-rail__label ${i === activeIndex ? 'is-active' : ''}`, label));
    stations.append(st);
  });
  inner.append(stations);
  rail.append(inner);
  return rail;
}

function mountOverview(ctx) {
  const ui = ctx.ui;
  const zh = /^zh/i.test(String(ctx.language || ''));
  const L = (a, b) => (zh ? a : b);
  const t = makeText(zh);
  const root = ctx.root;
  const panel = h(ui, 'div', 'ph-panel');
  root.replaceChildren(panel);

  let state = null;
  let details = new Map();
  let selectedId = '';
  let activity = [];
  let filter = 'active';
  let emptyMode = 'create';
  let creationNotice = '';
  let modal = null;
  let loading = false;

  const closeModal = () => {
    if (!modal) return;
    const m = modal;
    modal = null;
    m.close();
  };
  const showModal = (title, opts) => {
    closeModal();
    const m = openModal(ctx, title, Object.assign({}, opts || {}, { onClose: () => { if (modal === m) modal = null; } }));
    modal = m;
    return m;
  };

  async function pickInto(inputEl) {
    try {
      const picked = await ctx.pickPath({ kind: 'directory' });
      if (picked && inputEl) inputEl.value = picked;
    } catch (error) {
      toast(ctx, `${t.failed}: ${message(error)}`, 'bad');
    }
  }

  function pendingDecisions() {
    let n = state && state.pending ? state.pending.length : 0;
    for (const p of state?.projects || []) {
      const d = details.get(p.id);
      if (d && (d.proposals || []).some((x) => x.status === 'review')) n += 1;
    }
    return n;
  }

  function pickDefaultProject() {
    const projects = state?.projects || [];
    if (!projects.length) return '';
    const withReview = projects.find((p) => (details.get(p.id)?.proposals || []).some((x) => x.status === 'review'));
    if (withReview) return withReview.id;
    const pending = state.pending && state.pending[0];
    if (pending && pending.projectId && projects.some((p) => p.id === pending.projectId)) return pending.projectId;
    const active = projects.find((p) => p.status === 'active');
    return (active || projects[0]).id;
  }

  async function load(keepSelection) {
    if (loading) return;
    loading = true;
    try {
      const next = await call(ctx, t, 'state');
      if (!next) return;
      state = next;
      const map = new Map();
      if (state.projects && state.projects.length) {
        const pairs = await Promise.all(state.projects.map(async (p) => [p.id, await quiet(ctx, 'get', [p.id], null)]));
        for (const [id, detail] of pairs) if (detail) map.set(id, detail);
      }
      details = map;
      const valid = (state.projects || []).some((p) => p.id === selectedId);
      if (!keepSelection || !valid) selectedId = pickDefaultProject();
      activity = await quiet(ctx, 'activity', [undefined, 8], []);
      if (!Array.isArray(activity)) activity = [];
      render();
    } finally {
      loading = false;
    }
  }

  function reportCreation(project) {
    creationNotice = '';
    if (!project.scaffoldWarning) {
      toast(ctx, t.created, 'plain');
      return;
    }
    creationNotice = project.scaffoldWarning === 'unsupported-links'
      ? L(`「${project.name}」已创建，但初始文档未全部生成。当前目录不支持硬链接。请先确认存储位置支持硬链接，再让 AI 补齐缺少的文档。`,
          `Created “${project.name}” with incomplete starter documents. This folder does not support hard links. Once hard links are available, ask the AI to add the missing documents.`)
      : L(`「${project.name}」已创建，请检查初始文档是否齐全。如果有缺失，请检查目录和写入权限，再让 AI 补齐。`,
          `Created “${project.name}”. Check the starter documents. If any are missing, check the folder and write permissions, then ask the AI to add them.`);
  }

  function topbar() {
    const bar = h(ui, 'div', 'ph-topbar');
    const left = h(ui, 'div', 'ph-sync');
    left.append(h(ui, 'span', 'ph-dot ph-dot--accent', ''));
    left.append(h(ui, 'span', 'ph-sync__main', t.localData));
    let summary = t.noDirsSummary;
    if (state.managedDirs?.length && !(state.projects?.length)) summary = t.dirsOnly(state.managedDirs.length);
    else if (state.projects?.length) summary = t.workbenchSummary(state.projects.length, pendingDecisions());
    left.append(h(ui, 'span', 'ph-sync__sub', summary));
    const right = h(ui, 'div', 'ph-topbar__actions');
    if (state.managedDirs?.length && state.projects?.length) {
      right.append(linkIconButton(ui, 'plus', t.newProject, () => openProjectForm('create'), 'ph-link--accent'));
    }
    right.append(linkIconButton(ui, 'refresh', t.refresh, () => { void load(true); }));
    append(bar, left, right);
    return bar;
  }

  async function addDirectory(inputEl) {
    const dir = String(inputEl?.value || '').trim();
    if (!dir) {
      toast(ctx, t.dirInputHint, 'plain');
      return;
    }
    const res = await call(ctx, t, 'addManagedDir', [dir]);
    if (!res) return;
    toast(ctx, t.added, 'plain');
    await load(false);
  }

  function onboarding() {
    const wrap = h(ui, 'div', 'ph-onboard');
    const intro = h(ui, 'div', 'ph-intro');
    intro.append(h(ui, 'div', 'ph-kicker', t.firstUse));
    intro.append(h(ui, 'h1', 'ph-h1', t.onboardTitle));
    intro.append(h(ui, 'p', 'ph-lead', t.onboardDesc));
    wrap.append(intro);

    const setup = h(ui, 'section', 'ph-setup');
    const nav = h(ui, 'div', 'ph-stepnav');
    nav.append(h(ui, 'span', 'ph-pill ph-pill--plain', t.stepOf(1, 4)));
    const ticks = h(ui, 'div', 'ph-stepticks');
    for (let i = 0; i < 4; i += 1) ticks.append(h(ui, 'span', `ph-steptick ${i === 0 ? 'is-on' : ''}`, ''));
    nav.append(ticks);
    setup.append(nav);
    setup.append(h(ui, 'h2', 'ph-h2', t.step1));
    setup.append(h(ui, 'p', 'ph-copy', t.step1Desc));

    const boundary = h(ui, 'div', 'ph-boundary');
    const allow = h(ui, 'div', 'ph-boundary__allow');
    const allowIcon = folderIcon(ui);
    const allowText = h(ui, 'div', 'ph-boundary__text');
    allowText.append(h(ui, 'div', 'ph-micro', t.onlyThisDir));
    allowText.append(h(ui, 'div', 'ph-mono ph-boundary__path', t.dirPlaceholder + '\\*'));
    const allowState = h(ui, 'span', 'ph-state ph-state--ok', t.readWrite);
    append(allow, allowIcon, allowText, allowState);
    const lock = icon(ui, 'lock', 'ph-boundary__lock');
    const block = h(ui, 'div', 'ph-boundary__block');
    block.append(icon(ui, 'ban', 'ph-ban'));
    const blockText = h(ui, 'div', 'ph-boundary__text');
    blockText.append(h(ui, 'div', 'ph-micro', t.otherPlaces));
    blockText.append(h(ui, 'div', 'ph-boundary__blocked', t.noReadWrite));
    block.append(blockText);
    append(boundary, allow, lock, block);
    setup.append(boundary);

    const row = h(ui, 'div', 'ph-row ph-row--wrap');
    const inputWrap = h(ui, 'div', 'ph-inputwrap ph-grow');
    inputWrap.append(icon(ui, 'folder', 'ph-inputwrap__icon'));
    const dirInput = textInput(ui, '', t.dirPlaceholder, 'ph-input--bare ph-mono');
    inputWrap.append(dirInput);
    const pickBtn = button(ctx, t.chooseDir, 'ph-btn ph-btn--outline', async () => { await pickInto(dirInput); });
    const addBtn = button(ctx, t.addDir, 'ph-btn ph-btn--primary', async () => { await addDirectory(dirInput); });
    dirInput.addEventListener('keydown', (ev) => { if (ev && ev.key === 'Enter') void addDirectory(dirInput); });
    append(row, inputWrap, pickBtn, addBtn);
    setup.append(row);
    const hint = h(ui, 'div', 'ph-hintline');
    hint.append(icon(ui, 'info', 'ph-hinticon'), h(ui, 'span', null, t.dirInputHint));
    setup.append(hint);

    const preview = h(ui, 'div', 'ph-afteradd');
    const pi = folderIcon(ui, true, 'folder-check');
    const pt = h(ui, 'div', 'ph-afteradd__text');
    pt.append(h(ui, 'div', 'ph-micro', t.afterAdd), h(ui, 'div', 'ph-afteradd__line', t.afterAddPreview));
    preview.append(pi, pt, icon(ui, 'arrow-right', 'ph-arrow'));
    setup.append(preview);
    wrap.append(setup);

    const after = h(ui, 'section', 'ph-after');
    const ah = h(ui, 'div', 'ph-sechead');
    ah.append(h(ui, 'div', 'ph-sechead__left', t.afterTitle), h(ui, 'div', 'ph-sechead__right', t.moreSteps));
    after.append(ah);
    const cols = h(ui, 'div', 'ph-aftercols');
    t.nextSteps.forEach(([title, desc], i) => {
      const col = h(ui, 'div', 'ph-aftercol');
      col.append(h(ui, 'span', 'ph-stepbox', String(i + 2)));
      const txt = h(ui, 'div', 'ph-aftercol__text');
      txt.append(h(ui, 'div', 'ph-aftercol__title', title), h(ui, 'div', 'ph-aftercol__desc', desc));
      col.append(txt);
      cols.append(col);
    });
    after.append(cols);
    wrap.append(after);

    const trust = h(ui, 'div', 'ph-trust');
    const trustIcons = ['shield-check', 'archive', 'rotate-ccw'];
    t.trust.forEach(([title, desc], trustIndex) => {
      const item = h(ui, 'div', 'ph-trust__item');
      const trustIcon = h(ui, 'span', 'ph-trust__icon');
      trustIcon.append(icon(ui, trustIcons[trustIndex] || 'check'));
      item.append(trustIcon);
      const txt = h(ui, 'div', 'ph-trust__text');
      txt.append(h(ui, 'div', 'ph-trust__title', title), h(ui, 'div', 'ph-trust__desc', desc));
      item.append(txt);
      trust.append(item);
    });
    wrap.append(trust);
    return wrap;
  }

  function openInfoModal(title, lines) {
    const m = showModal(title);
    const box = h(ui, 'div', 'ph-stack');
    for (const line of lines) box.append(h(ui, 'p', 'ph-copy', line));
    m.body.append(box);
    m.foot.append(modalActions(ui, button(ctx, t.close, 'ph-btn ph-btn--primary', () => m.close())));
  }

  function projectFormBody(m, mode, onDone) {
    m.body.replaceChildren();
    m.foot.replaceChildren();
    const active = mode || 'create';
    const tabs = h(ui, 'div', 'ph-tabs');
    const tabCreate = button(ctx, t.formNewLabel, `ph-tab ${active === 'create' ? 'is-on' : ''}`.trim(), () => projectFormBody(m, 'create', onDone));
    const tabJoin = button(ctx, t.joinLabel, `ph-tab ${active === 'join' ? 'is-on' : ''}`.trim(), () => projectFormBody(m, 'join', onDone));
    append(tabs, tabCreate, tabJoin);
    m.body.append(tabs);
    const grid = h(ui, 'div', 'ph-formgrid');
    const actions = h(ui, 'div', 'ph-formactions');
    if (active === 'create') {
      const name = textInput(ui, '', t.projectNamePh);
      const parent = selectInput(ui, (state.managedDirs || []).map((d) => ({ value: d, label: d })), (state.managedDirs || [])[0] || '', '');
      const folder = textInput(ui, '', t.folderPh);
      const summary = textInput(ui, '', t.summaryPh);
      append(grid,
        field(ui, t.projectNameLabel, name),
        field(ui, t.parentLabel, parent),
        field(ui, t.folderLabel, folder),
        field(ui, t.summaryLabel, summary));
      m.body.append(grid);
      const submit = async () => {
        const n = name.value.trim();
        if (!n) { toast(ctx, t.projectNamePh, 'plain'); return; }
        const created = await call(ctx, t, 'create', [{ name: n, summary: summary.value, parentDir: parent.value, folder: folder.value }]);
        if (!created) return;
        reportCreation(created);
        m.close();
        if (onDone) onDone(created);
      };
      name.addEventListener('keydown', (ev) => { if (ev && ev.key === 'Enter') void submit(); });
      actions.append(button(ctx, t.createBtn, 'ph-btn ph-btn--primary', submit), cancelButton(ctx, m, t));
      m.body.append(actions);
      return;
    }
    const name = textInput(ui, '', t.projectNamePh);
    const rootWrap = h(ui, 'div', 'ph-inputwrap ph-grow');
    const root = textInput(ui, '', t.rootPh, 'ph-input--bare ph-mono');
    rootWrap.append(icon(ui, 'folder', 'ph-inputwrap__icon'), root);
    const pick = button(ctx, t.chooseDir, 'ph-btn ph-btn--outline', async () => { await pickInto(root); });
    const summary = textInput(ui, '', t.summaryPh);
    append(grid, field(ui, t.projectNameLabel, name), field(ui, t.joinLabel + ' · ' + t.rootLabel, append(h(ui, 'div', 'ph-row'), rootWrap, pick)), field(ui, t.summaryLabel, summary));
    m.body.append(grid);
    const submit = async () => {
      const n = name.value.trim();
      const r = root.value.trim();
      if (!n || !r) { toast(ctx, t.rootPh, 'plain'); return; }
      const joined = await call(ctx, t, 'join', [{ name: n, rootDir: r, summary: summary.value }]);
      if (!joined) return;
      toast(ctx, t.joined, 'plain');
      m.close();
      if (onDone) onDone(joined);
    };
    actions.append(button(ctx, t.joinBtn, 'ph-btn ph-btn--primary', submit), cancelButton(ctx, m, t));
    m.body.append(actions);
  }

  function openProjectForm(mode) {
    const m = showModal(t.newProject, { wide: true });
    projectFormBody(m, mode || 'create', (project) => { selectedId = project && project.id ? project.id : selectedId; void load(false); });
  }

  function openActivityModal() {
    const m = showModal(t.activityModalTitle);
    const body = h(ui, 'div', 'ph-list');
    m.body.append(body);
    body.append(h(ui, 'div', 'ph-placeholder', '…'));
    void quiet(ctx, 'activity', [undefined, 100], []).then((events) => {
      body.replaceChildren();
      if (!Array.isArray(events) || !events.length) body.append(h(ui, 'div', 'ph-placeholder', t.noActivity));
      else for (const e of events) body.append(auditRow(ctx, t, e, true));
    });
    m.foot.append(modalActions(ui, button(ctx, t.close, 'ph-btn ph-btn--ghost', () => m.close())));
  }

  function openRunModal(run) {
    const harness = (state.harnesses || []).find((x) => x.id === run.harnessId);
    const project = (state.projects || []).find((p) => p.id === run.projectId);
    const env = runEnvironment(run);
    const m = showModal(t.reviewRun, { wide: true });
    m.body.append(h(ui, 'div', 'ph-modal__kicker', `${harness ? harness.label : run.harnessId} · ${project ? project.name : t.noProjectLabel}`));
    m.body.append(h(ui, 'h3', 'ph-modal__heading', firstLine(run.prompt, 80) || t.reviewRun));
    const prompt = h(ui, 'pre', 'ph-pre', run.prompt || '');
    m.body.append(prompt);
    const meta = h(ui, 'div', 'ph-meta');
    meta.append(h(ui, 'span', null, t.requestMeta(actorLabel(t, run.requestedBy), fmtClock(ctx, run.createdAt))));
    meta.append(h(ui, 'span', null, `${t.workdir} ${env && env.cwd ? env.cwd : (project ? project.rootDir : '—')}`));
    m.body.append(meta);
    // 运行记录披露了真实环境就列出来:批准的人该看到命令到底从哪里、带着什么启动。
    if (env) m.body.append(environmentBlock(ctx, t, env));
    const gate = h(ui, 'div', 'ph-gate');
    gate.append(h(ui, 'div', 'ph-micro', t.gateTitle));
    const facts = h(ui, 'ul', 'ph-factlist');
    for (const fact of runFacts(t, env, runTimeout(t, zh, env, harness))) facts.append(h(ui, 'li', null, fact));
    gate.append(facts);
    m.body.append(gate);
    const decide = async (ok) => {
      const agreed = await confirmAction(ctx, { title: ok ? t.approveRun : t.denyRun, body: ok ? t.confirmApprove(run.id) : t.confirmDeny(run.id), danger: !ok });
      if (!agreed) return;
      const res = await call(ctx, t, ok ? 'approve' : 'deny', ok ? [run.id, run.rev] : [run.id]);
      if (res === undefined) return;
      toast(ctx, ok ? t.approveRun : t.denyRun, 'plain');
      closeModal();
      await load(true);
    };
    m.foot.append(modalActions(ui,
      button(ctx, t.denyRun, 'ph-btn ph-btn--outline', () => decide(false)),
      button(ctx, t.approveRun, 'ph-btn ph-btn--primary', () => decide(true))));
  }

  function openProposalReview(project, proposal) {
    const m = showModal(t.reviewProposal, { wide: true });
    m.body.append(h(ui, 'div', 'ph-modal__kicker', `${project.name} · ${t.proposalStage}`));
    m.body.append(h(ui, 'h3', 'ph-modal__heading', proposal.title));
    m.body.append(h(ui, 'pre', 'ph-pre ph-pre--wrap', proposal.body || t.empty));
    if (proposal.decisions && proposal.decisions.length) {
      const d = h(ui, 'div', 'ph-decisions');
      for (const item of proposal.decisions) d.append(h(ui, 'div', 'ph-decisionrow', `${fmtClock(ctx, item.at)} · ${actorLabel(t, item.actor)} · ${item.outcome} · ${item.summary || ''}`));
      m.body.append(d);
    }
    const reason = textInput(ui, '', t.decisionReason);
    m.body.append(field(ui, t.decisionReason, reason));
    const decide = async (outcome) => {
      const ok = await confirmAction(ctx, {
        title: outcome === 'approved' ? t.approve : t.reject,
        body: outcome === 'approved' ? t.confirmApproveProposal(proposal.title) : t.confirmRejectProposal(proposal.title),
        danger: outcome === 'rejected',
      });
      if (!ok) return;
      const res = await call(ctx, t, 'decideProposal', [project.id, proposal.id, outcome, String(reason.value || '').trim() || (outcome === 'approved' ? t.approveDefault : t.rejectDefault)]);
      if (res === undefined) return;
      toast(ctx, outcome === 'approved' ? t.approve : t.reject, 'plain');
      closeModal();
      await load(true);
    };
    m.foot.append(modalActions(ui,
      button(ctx, t.reject, 'ph-btn ph-btn--outline', () => decide('rejected')),
      button(ctx, t.approve, 'ph-btn ph-btn--primary', () => decide('approved'))));
  }

  function openTaskModal(summary, detail, todo) {
    const m = showModal(t.taskModalTitle);
    m.body.append(h(ui, 'div', 'ph-modal__kicker', summary.name));
    m.body.append(h(ui, 'h3', 'ph-modal__heading', todo.title));
    const step = sortedSteps(detail).find((s) => s.id === todo.stepId);
    const meta = h(ui, 'div', 'ph-meta');
    meta.append(h(ui, 'span', null, `${t.taskStatus}: ${statusLabel(t, 'todo', todo.status)}`));
    meta.append(h(ui, 'span', null, `${t.taskPriority}: ${statusLabel(t, 'priority', todo.priority)}`));
    if (step) meta.append(h(ui, 'span', null, step.title));
    m.body.append(meta);
    if (todo.detail) m.body.append(h(ui, 'pre', 'ph-pre ph-pre--wrap', todo.detail));
    const refresh = async () => { closeModal(); await load(true); };
    const startBtn = todo.status === 'doing' ? null : button(ctx, t.startTask, 'ph-btn ph-btn--outline', async () => {
      const res = await call(ctx, t, 'updateTodo', [summary.id, todo.id, { status: 'doing' }]);
      if (res === undefined) return;
      toast(ctx, t.markDoing, 'plain');
      await refresh();
    });
    const doneBtn = button(ctx, t.completeTask, 'ph-btn ph-btn--primary', async () => {
      const res = await call(ctx, t, 'completeTodo', [summary.id, todo.id]);
      if (res === undefined) return;
      toast(ctx, t.taskCompletedToast, 'plain');
      await refresh();
    });
    append(m.foot, modalActions(ui, startBtn, doneBtn));
  }

  function openSummaryModal(detailOrSummary) {
    const isDetail = detailOrSummary && Array.isArray(detailOrSummary.steps);
    const name = isDetail ? detailOrSummary.name : detailOrSummary.name;
    const m = showModal(t.projectSummaryTitle);
    m.body.append(h(ui, 'h3', 'ph-modal__heading', name));
    m.body.append(h(ui, 'p', 'ph-copy', (detailOrSummary.summary || t.projectSummaryEmpty)));
    const meta = h(ui, 'div', 'ph-meta');
    meta.append(h(ui, 'span', null, statusLabel(t, 'project', detailOrSummary.status)));
    if (detailOrSummary.rootDir) meta.append(h(ui, 'span', 'ph-mono', detailOrSummary.rootDir));
    m.body.append(meta);
    if (isDetail) {
      const stats = h(ui, 'div', 'ph-statrow');
      const counts = [
        [t.tasksTitle, (detailOrSummary.todos || []).length],
        [t.allProposals, (detailOrSummary.proposals || []).length],
        [t.docsTitle, (detailOrSummary.docs || []).length],
      ];
      for (const [label, n] of counts) {
        const c = h(ui, 'div', 'ph-stat');
        c.append(h(ui, 'div', 'ph-stat__n', String(n)), h(ui, 'div', 'ph-stat__l', label));
        stats.append(c);
      }
      m.body.append(stats);
    }
    m.foot.append(modalActions(ui, button(ctx, t.close, 'ph-btn ph-btn--ghost', () => m.close())));
  }

  function heroForSelected() {
    const summary = (state.projects || []).find((p) => p.id === selectedId) || state.projects?.[0];
    const detail = summary ? details.get(summary.id) : null;
    const pending = state.pending && state.pending[0];
    if (pending) {
      const harness = (state.harnesses || []).find((x) => x.id === pending.harnessId);
      const project = (state.projects || []).find((p) => p.id === pending.projectId);
      return {
        stage: t.stages.run,
        small: t.runKicker(harness ? harness.label : pending.harnessId, project ? project.name : t.noProjectLabel),
        title: firstLine(pending.prompt, 42) || t.reviewRun,
        body: t.runBody,
        cta: t.reviewRun,
        hint: t.approx2min,
        run: () => openRunModal(pending),
        chainTitle: t.chainRunTitle,
        chain: t.chainRun,
      };
    }
    const review = detail?.proposals?.find((p) => p.status === 'review');
    if (review && summary) {
      return {
        stage: t.stages.proposal, small: t.reviewKicker, title: review.title, body: t.reviewBody,
        cta: t.startReview, hint: t.approx2min, run: () => openProposalReview(detail, review),
        chainTitle: t.chainProposalTitle, chain: t.chainProposal,
      };
    }
    const todo = detail ? pickOpenTodo(detail) : null;
    if (todo && summary) {
      return {
        stage: t.stages.task,
        small: todo.status === 'doing' ? t.taskKickerDoing : t.taskKickerNext,
        title: todo.title,
        body: t.taskBody(statusLabel(t, 'priority', todo.priority)),
        cta: t.openTask,
        hint: statusLabel(t, 'todo', todo.status),
        run: () => openTaskModal(summary, detail, todo),
        chainTitle: t.chainTaskTitle,
        chain: t.chainTask,
      };
    }
    const draft = detail?.proposals?.find((p) => p.status === 'draft');
    if (draft && summary) {
      return {
        stage: t.stages.proposal, small: t.draftKicker, title: draft.title, body: t.draftBody,
        cta: t.editProposal, hint: t.approx2min, run: () => openDraftFromOverview(summary, draft),
        chainTitle: t.chainProposalTitle, chain: t.chainProposal,
      };
    }
    if (summary) {
      return {
        stage: t.stages.project, small: t.continueKicker, title: summary.name,
        body: summary.summary || t.continueBody, cta: t.openSummary, hint: statusLabel(t, 'project', summary.status),
        run: () => openSummaryModal(detail || summary),
        chainTitle: t.chainProjectTitle, chain: t.chainProject,
      };
    }
    return null;
  }

  function openDraftFromOverview(summary, proposal) {
    const m = showModal(t.proposalTitleLabel, { wide: true });
    m.body.append(h(ui, 'div', 'ph-modal__kicker', summary.name));
    const title = textInput(ui, proposal.title || '', t.proposalTitleLabel);
    const body = textArea(ui, proposal.body || '', t.proposalBodyLabel, '', 6);
    m.body.append(h(ui, 'h3', 'ph-modal__heading', t.editProposal));
    m.body.append(field(ui, t.proposalTitleLabel, title), field(ui, t.proposalBodyLabel, body));
    const save = async (status) => {
      const payload = { title: title.value.trim() || proposal.title, body: body.value };
      if (status) payload.status = status;
      const res = await call(ctx, t, 'updateProposal', [summary.id, proposal.id, payload]);
      if (res === undefined) return;
      toast(ctx, status === 'review' ? t.submitReview : t.saved, 'plain');
      closeModal();
      await load(true);
    };
    m.foot.append(modalActions(ui,
      button(ctx, t.saveDraft, 'ph-btn ph-btn--outline', () => save()),
      button(ctx, t.submitReview, 'ph-btn ph-btn--primary', () => save('review'))));
  }

  function hero() {
    const a = heroForSelected();
    if (!a) return h(ui, 'div');
    const el = h(ui, 'section', 'ph-hero');
    const main = h(ui, 'div', 'ph-hero__main');
    const top = h(ui, 'div', 'ph-hero__top');
    const eyebrow = h(ui, 'div', 'ph-eyebrow');
    eyebrow.append(h(ui, 'span', 'ph-orb', ''), h(ui, 'span', null, t.nextStep), h(ui, 'span', 'ph-eyebrow__line', ''), h(ui, 'span', 'ph-eyebrow__stage', a.stage));
    const title = h(ui, 'div', 'ph-hero__title');
    title.append(h(ui, 'div', 'ph-hero__small', a.small), h(ui, 'div', 'ph-hero__big', a.title));
    const body = h(ui, 'div', 'ph-hero__body', a.body);
    append(top, eyebrow, title, body);
    const actions = h(ui, 'div', 'ph-hero__actions');
    const cta = button(ctx, a.cta, 'ph-btn ph-btn--mint ph-btn--lg', async () => { await a.run(); });
    const hint = h(ui, 'span', 'ph-hero__hint', a.hint);
    append(actions, cta, hint);
    append(main, top, actions);
    el.append(main);
    const chain = h(ui, 'div', 'ph-hero__chain');
    chain.append(h(ui, 'div', 'ph-chain__label', a.chainTitle));
    const items = h(ui, 'div', 'ph-chain__items');
    a.chain.forEach(([label, sub], i) => {
      const item = h(ui, 'div', 'ph-chain__item');
      const num = h(ui, 'span', `ph-chain__num ${i === 0 ? 'is-on' : ''}`, String(i + 1));
      const txt = h(ui, 'div', 'ph-chain__text');
      txt.append(h(ui, 'div', 'ph-chain__title', label), h(ui, 'div', 'ph-chain__sub', sub));
      append(item, num, txt);
      items.append(item);
      if (i < a.chain.length - 1) items.append(icon(ui, 'chevron-right', 'ph-chain__arrow'));
    });
    chain.append(items);
    el.append(chain);
    return el;
  }

  function projectNext(summary) {
    const detail = details.get(summary.id);
    const review = detail?.proposals?.find((p) => p.status === 'review');
    if (review) return { label: t.reviewShort, run: () => openProposalReview(detail, review) };
    const run = (state.pending || []).find((r) => r.projectId === summary.id);
    if (run) return { label: t.runShort, run: () => openRunModal(run) };
    const todo = detail ? pickOpenTodo(detail) : null;
    if (todo) return { label: t.taskShort, run: () => openTaskModal(summary, detail, todo) };
    const draft = detail?.proposals?.find((p) => p.status === 'draft');
    if (draft) return { label: t.draftShort, run: () => openDraftFromOverview(summary, draft) };
    return { label: t.summaryShort, run: () => openSummaryModal(detail || summary) };
  }

  function projectRow(summary) {
    const detail = details.get(summary.id);
    const selected = summary.id === selectedId;
    const row = h(ui, 'div', `ph-projrow ${selected ? 'is-selected' : ''}`.trim());
    const info = h(ui, 'div', 'ph-projrow__info');
    const nameRow = h(ui, 'div', 'ph-projrow__name');
    nameRow.append(h(ui, 'span', 'ph-projrow__title', summary.name), statusBadge(ui, t, 'project', summary.status));
    const counts = summary.counts || { todosDone: 0, todos: 0 };
    const meta = h(ui, 'div', 'ph-projrow__meta', `${t.tasksMeta(counts.todosDone, counts.todos)} · ${t.updatedAt(fmtClock(ctx, summary.updatedAt))}`);
    append(info, nameRow, meta);
    const rail = h(ui, 'div', 'ph-projrow__rail');
    rail.append(buildMiniRail(ui, t, detail, summary));
    const next = projectNext(summary);
    const nextEl = h(ui, 'div', 'ph-projrow__next');
    const nextTxt = h(ui, 'div', 'ph-projrow__nexttxt');
    nextTxt.append(h(ui, 'div', 'ph-micro', t.nextLabel), h(ui, 'div', 'ph-projrow__action', next.label));
    const arrow = button(ctx, '', `ph-round ${selected ? 'ph-round--primary' : ''}`.trim(), async () => {
      selectedId = summary.id;
      await next.run();
    }, { stop: true, title: next.label });
    arrow.append(icon(ui, 'arrow-right'));
    append(nextEl, nextTxt, arrow);
    append(row, info, rail, nextEl);
    row.addEventListener('click', () => {
      if (selectedId === summary.id) return;
      selectedId = summary.id;
      render();
    });
    return row;
  }

  function projectsSection() {
    const projects = state.projects || [];
    const open = projects.filter((p) => !['done', 'archived'].includes(p.status));
    const visible = filter === 'active' ? open : projects;
    const sec = h(ui, 'section', 'ph-section');
    const head = h(ui, 'div', 'ph-sechead');
    const left = h(ui, 'div', 'ph-sechead__left');
    left.append(h(ui, 'span', 'ph-h3', t.sectionProjects), h(ui, 'span', 'ph-count', String(projects.length)));
    const tabs = h(ui, 'div', 'ph-filter');
    const mkTab = (value, label, n) => {
      const b = button(ctx, `${label} ${n}`, `ph-tab ${filter === value ? 'is-on' : ''}`.trim(), () => { filter = value; render(); });
      return b;
    };
    append(tabs, mkTab('active', t.filterOpen, open.length), mkTab('all', t.filterAll, projects.length));
    append(head, left, tabs);
    sec.append(head);
    const list = h(ui, 'div', 'ph-project-list');
    if (!visible.length) list.append(h(ui, 'div', 'ph-placeholder', t.noOpenProjects));
    else for (const p of visible) list.append(projectRow(p));
    sec.append(list);
    return sec;
  }

  function overviewActivity() {
    const sec = h(ui, 'section', 'ph-activity');
    const head = h(ui, 'div', 'ph-activity__head');
    head.append(h(ui, 'div', 'ph-activity__title', t.activityTitle));
    head.append(linkButton(ui, t.allActivity, () => openActivityModal(), 'ph-link--ok'));
    sec.append(head);
    const list = h(ui, 'div', 'ph-activity__list');
    if (!activity.length) list.append(h(ui, 'div', 'ph-placeholder', t.noActivity));
    else for (const e of activity.slice(0, 4)) list.append(auditRow(ctx, t, e, true));
    sec.append(list);
    return sec;
  }

  function emptyState() {
    const wrap = h(ui, 'div', 'ph-empty');
    const intro = h(ui, 'div', 'ph-intro');
    intro.append(h(ui, 'h1', 'ph-h1', t.emptyTitle), h(ui, 'p', 'ph-lead', t.emptyDesc));
    wrap.append(intro);

    const card = h(ui, 'section', 'ph-formcard');
    const parent0 = (state.managedDirs || [])[0] || '';
    const head = h(ui, 'div', 'ph-formcard__head');
    head.append(h(ui, 'span', 'ph-kicker ph-kicker--ok', emptyMode === 'create' ? t.formNewLabel : t.joinLabel));
    head.append(h(ui, 'h2', 'ph-h2', emptyMode === 'create' ? t.formNewTitle : t.joinTitle));
    head.append(h(ui, 'p', 'ph-copy', emptyMode === 'create' ? t.formNewDesc(parent0 || t.managedDirs) : t.joinDesc));
    card.append(head);
    const grid = h(ui, 'div', 'ph-formgrid');
    let submit;
    if (emptyMode === 'create') {
      const name = textInput(ui, '', t.projectNamePh);
      const parent = selectInput(ui, (state.managedDirs || []).map((d) => ({ value: d, label: d })), parent0, '');
      const folder = textInput(ui, '', t.folderPh);
      const summary = textInput(ui, '', t.summaryPh);
      append(grid, field(ui, t.projectNameLabel, name), field(ui, t.parentLabel, parent), field(ui, t.folderLabel, folder), field(ui, t.summaryLabel, summary));
      submit = async () => {
        const n = name.value.trim();
        if (!n) { toast(ctx, t.projectNamePh, 'plain'); return; }
        const res = await call(ctx, t, 'create', [{ name: n, summary: summary.value, parentDir: parent.value, folder: folder.value }]);
        if (!res) return;
        reportCreation(res);
        await load(false);
      };
      name.addEventListener('keydown', (ev) => { if (ev && ev.key === 'Enter') void submit(); });
    } else {
      const name = textInput(ui, '', t.projectNamePh);
      const rootWrap = h(ui, 'div', 'ph-inputwrap ph-grow');
      const root = textInput(ui, '', t.rootPh, 'ph-input--bare ph-mono');
      rootWrap.append(icon(ui, 'folder', 'ph-inputwrap__icon'), root);
      const pick = button(ctx, t.chooseDir, 'ph-btn ph-btn--outline', async () => { await pickInto(root); });
      const rootField = append(h(ui, 'div', 'ph-row'), rootWrap, pick);
      const summary = textInput(ui, '', t.summaryPh);
      append(grid, field(ui, t.projectNameLabel, name), field(ui, `${t.joinLabel} · ${t.rootLabel}`, rootField), field(ui, t.summaryLabel, summary));
      submit = async () => {
        const n = name.value.trim();
        const r = root.value.trim();
        if (!n || !r) { toast(ctx, t.rootPh, 'plain'); return; }
        const res = await call(ctx, t, 'join', [{ name: n, rootDir: r, summary: summary.value }]);
        if (!res) return;
        toast(ctx, t.joined, 'plain');
        await load(false);
      };
    }
    card.append(grid);
    const actions = h(ui, 'div', 'ph-formactions');
    actions.append(button(ctx, emptyMode === 'create' ? t.createBtn : t.joinBtn, 'ph-btn ph-btn--primary', submit));
    actions.append(h(ui, 'span', 'ph-formactions__hint', emptyMode === 'create' ? t.createHint : t.joinHint));
    card.append(actions);
    wrap.append(card);

    const preview = h(ui, 'section', 'ph-preview');
    const ph = h(ui, 'div', 'ph-preview__head');
    ph.append(h(ui, 'div', 'ph-preview__title', t.previewTitle), h(ui, 'div', 'ph-preview__desc', t.previewDesc));
    preview.append(ph);
    preview.append(buildStaticRail(ui, t.previewSteps, 0));
    const notes = h(ui, 'div', 'ph-preview__notes');
    for (const note of t.previewNotes) {
      const n = h(ui, 'div', 'ph-note');
      const checkIcon = h(ui, 'span', 'ph-note__check');
      checkIcon.append(icon(ui, 'check'));
      n.append(checkIcon, h(ui, 'span', null, note));
      notes.append(n);
    }
    preview.append(notes);
    wrap.append(preview);

    const alt = h(ui, 'div', 'ph-altrow');
    const left = h(ui, 'div', 'ph-altrow__left');
    left.append(h(ui, 'span', null, emptyMode === 'create' ? t.hasFolder : t.hasFolderNew));
    left.append(linkButton(ui, emptyMode === 'create' ? t.joinLink : t.newLink, () => { emptyMode = emptyMode === 'create' ? 'join' : 'create'; render(); }, 'ph-link--accent'));
    const right = h(ui, 'div', 'ph-altrow__right');
    right.append(linkIconButton(ui, 'settings', t.manageDirs, () => openInfoModal(t.manageDirs, [L('纳管目录在「设置与安全」页签里管理。', 'Managed folders are managed in the Settings & Safety tab.'), t.dirsDesc])));
    append(alt, left, right);
    wrap.append(alt);
    return wrap;
  }

  function render() {
    if (!state) return;
    const nodes = [topbar()];
    if (creationNotice) {
      const notice = h(ui, 'div', 'ph-modebanner ph-banner--warn');
      notice.setAttribute('role', 'status');
      notice.append(
        icon(ui, 'info', 'ph-modebanner__icon'),
        h(ui, 'span', 'ph-modebanner__text', creationNotice),
        button(ctx, t.close, 'ph-btn ph-btn--ghost ph-btn--sm', () => { creationNotice = ''; notice.remove(); }),
      );
      nodes.push(notice);
    }
    if (!state.managedDirs || !state.managedDirs.length) nodes.push(onboarding());
    else if (!state.projects || !state.projects.length) nodes.push(emptyState());
    else {
      nodes.push(hero());
      const heroId = selectedId;
      void heroId;
      nodes.push(projectsSection());
      nodes.push(overviewActivity());
    }
    panel.replaceChildren(...nodes.filter(Boolean));
  }

  void load(false);
}


// ---------------------------------------------------------------------------
// 项目工作台
// ---------------------------------------------------------------------------

function buildProjectRail(ctx, t, project, selectedStepId, onSelect) {
  const ui = ctx.ui;
  const steps = sortedSteps(project);
  const rail = h(ui, 'div', 'ph-rail');
  if (!steps.length) {
    rail.append(h(ui, 'div', 'ph-placeholder ph-placeholder--pad', t.noSteps));
    return rail;
  }
  const inner = h(ui, 'div', 'ph-rail__inner');
  const n = steps.length;
  const leftPct = 100 / (2 * n);
  const track = h(ui, 'div', 'ph-rail__track');
  track.style.left = `${leftPct}%`;
  track.style.right = `${leftPct}%`;
  inner.append(track);
  let currentIdx = steps.findIndex((s) => s.status === 'doing');
  let lastDone = -1;
  steps.forEach((s, i) => { if (s.status === 'done') lastDone = i; });
  const spanTo = currentIdx >= 0 ? currentIdx : Math.max(0, lastDone);
  const progress = h(ui, 'div', 'ph-rail__progress');
  progress.style.left = `${leftPct}%`;
  progress.style.width = `${(spanTo * 100) / n}%`;
  inner.append(progress);
  if (currentIdx > 0) {
    const pulse = h(ui, 'div', 'ph-rail__pulse');
    pulse.style.left = `${leftPct + ((currentIdx - 1) * 100) / n}%`;
    pulse.style.width = `${100 / n}%`;
    inner.append(pulse);
  }
  const stations = h(ui, 'div', 'ph-rail__stations');
  steps.forEach((step, i) => {
    const active = step.id === selectedStepId;
    const current = step.status === 'doing';
    const counts = stepTaskCounts(project, step);
    const btn = h(ui, 'button', `ph-station ph-station--${step.status} ${active ? 'is-selected' : ''} ${current ? 'is-current' : ''}`.trim());
    btn.type = 'button';
    btn.addEventListener('click', () => onSelect(step.id));
    const nodeWrap = h(ui, 'div', 'ph-station__nodewrap');
    if (current) nodeWrap.append(h(ui, 'div', 'ph-station__now', t.now));
    const node = h(ui, 'div', `ph-node ph-node--${step.status}`);
    if (step.status === 'done') node.append(icon(ui, 'check'));
    nodeWrap.append(node);
    const title = h(ui, 'div', 'ph-station__title', step.title);
    const metaText = step.status === 'doing' || step.status === 'blocked'
      ? `${t.stepTasksMeta(counts.done, counts.total)} · ${statusLabel(t, 'step', step.status)}`
      : t.stepTasksMeta(counts.done, counts.total);
    const meta = h(ui, 'div', 'ph-station__meta', metaText);
    append(btn, nodeWrap, title, meta);
    stations.append(btn);
  });
  inner.append(stations);
  rail.append(inner);
  return rail;
}

function mountProject(ctx) {
  const ui = ctx.ui;
  const zh = /^zh/i.test(String(ctx.language || ''));
  const L = (a, b) => (zh ? a : b);
  const t = makeText(zh);
  const panel = h(ui, 'div', 'ph-panel');
  ctx.root.replaceChildren(panel);

  let list = [];
  let currentId = '';
  let project = null;
  let selectedStepId = '';
  let filter = 'all';
  let showDone = false;
  let activity = [];
  let backups = [];
  let trash = [];
  let syncError = null;
  let modal = null;
  let loading = false;
  let loadAgain = false;

  const closeModal = () => {
    if (!modal) return;
    const m = modal;
    modal = null;
    m.close();
  };
  const showModal = (title, opts) => {
    closeModal();
    const m = openModal(ctx, title, Object.assign({}, opts || {}, { onClose: () => { if (modal === m) modal = null; } }));
    modal = m;
    return m;
  };

  function resetStepSelection() {
    if (!project) { selectedStepId = ''; return; }
    const steps = sortedSteps(project);
    if (steps.some((s) => s.id === selectedStepId)) return;
    const doing = steps.find((s) => s.status === 'doing');
    const next = steps.find((s) => s.status !== 'done');
    selectedStepId = (doing || next || steps[0])?.id || '';
  }

  async function pickInto(inputEl) {
    try {
      const picked = await ctx.pickPath({ kind: 'directory' });
      if (picked && inputEl) inputEl.value = picked;
    } catch (error) {
      toast(ctx, `${t.failed}: ${message(error)}`, 'bad');
    }
  }

  async function loadList() {
    if (loading) return;
    loading = true;
    try {
      const next = await call(ctx, t, 'list');
      if (!next) return;
      list = Array.isArray(next) ? next : [];
      if (!list.length) {
        currentId = '';
        project = null;
        selectedStepId = '';
        activity = [];
        backups = [];
        trash = [];
        render();
        return;
      }
      if (!list.some((p) => p.id === currentId)) currentId = list[0].id;
      await loadProjectInner();
    } finally {
      loading = false;
    }
  }

  async function loadProject() {
    // 加载中又来了刷新请求:排队重跑,而不是丢掉(丢掉会让界面停在旧数据上)。
    if (loading) { loadAgain = true; return; }
    if (!currentId) { await loadList(); return; }
    loading = true;
    try {
      await loadProjectInner();
    } finally {
      loading = false;
    }
    if (loadAgain) { loadAgain = false; await loadProject(); }
  }

  async function loadProjectInner() {
    const next = await call(ctx, t, 'get', [currentId]);
    if (!next) { project = null; render(); return; }
    project = next;
    resetStepSelection();
    const results = await Promise.all([
      quiet(ctx, 'activity', [project.id, 50], []),
      quiet(ctx, 'listBackups', [], []),
      quiet(ctx, 'listTrash', [], []),
      quiet(ctx, 'syncError', [project.id], { error: null }),
    ]);
    activity = Array.isArray(results[0]) ? results[0] : [];
    backups = Array.isArray(results[1]) ? results[1].filter((b) => b.projectId === project.id) : [];
    trash = Array.isArray(results[2]) ? results[2].filter((x) => x.projectId === project.id) : [];
    syncError = results[3] && typeof results[3].error === 'string' ? results[3].error : null;
    render();
  }

  function steps() { return sortedSteps(project); }
  function currentStep() { return steps().find((s) => s.id === selectedStepId) || null; }

  /** 项目的目录表:主目录恒在第一位。旧项目文件没有目录表时,主目录就是 rootDir。 */
  function projectDirectories(p) {
    const list = p && Array.isArray(p.directories) ? p.directories : [];
    const out = list.filter((d) => d && typeof d === 'object' && typeof d.path === 'string');
    if (!out.length && p && p.rootDir) return [{ id: 'main', path: p.rootDir }];
    return out;
  }

  function openProjectSettings() {
    if (!project) return;
    const m = showModal(t.settingsBtn, { wide: true });
    const name = textInput(ui, project.name, t.projectNamePh);
    const summary = textArea(ui, project.summary || '', t.summaryPh, '', 3);
    const status = selectInput(ui, ['idea', 'proposal', 'active', 'paused', 'done', 'archived'].map((v) => ({ value: v, label: statusLabel(t, 'project', v) })), project.status, '');
    m.body.append(field(ui, t.projectNameLabel, name), field(ui, t.summaryLabel, summary), field(ui, t.status, status));
    const metaLine = h(ui, 'div', 'ph-meta');
    const paintMeta = () => {
      metaLine.textContent = `${t.projectName} · ${fmtClock(ctx, project.updatedAt)} · ${t.revised(project.revision)}`;
    };
    paintMeta();
    m.body.append(metaLine);
    const save = async () => {
      const res = await call(ctx, t, 'update', [project.id, { name: name.value.trim() || project.name, summary: summary.value, status: status.value }, project.revision]);
      if (!res) return;
      toast(ctx, t.saved, 'plain');
      closeModal();
      await loadProject();
    };
    m.foot.append(modalActions(ui, button(ctx, t.saveProject, 'ph-btn ph-btn--primary', save), cancelButton(ctx, m, t)));

    // 目录(人类专属):增删立即生效,不走上面的「保存项目信息」。
    const dirCount = h(ui, 'span', 'ph-count', '');
    const dirList = h(ui, 'div', 'ph-dirlist');
    function projectDirRow(dir, isMain) {
      const row = h(ui, 'div', 'ph-dirrow');
      row.append(folderIcon(ui));
      const txt = h(ui, 'div', 'ph-dirrow__text');
      const nameLine = h(ui, 'div', 'ph-dirrow__name');
      // 文档路径以「@<目录 id>/」寻址:起了标签的目录也要看得到 id,才对得上「@d_xxx/x.md」。
      nameLine.append(h(ui, 'span', 'ph-dirrow__label', dir.label || dir.id));
      if (dir.label && dir.id) nameLine.append(h(ui, 'span', 'ph-mono ph-dirrow__id', dir.id));
      txt.append(nameLine, h(ui, 'div', 'ph-mono ph-dirrow__path', dir.path));
      row.append(txt);
      if (isMain) row.append(h(ui, 'span', 'ph-dirrow__main', t.mainDirBadge));
      else row.append(button(ctx, t.remove, 'ph-link ph-link--quiet', () => removeDir(dir)));
      return row;
    }
    const paintDirs = () => {
      const dirs = projectDirectories(project);
      dirCount.textContent = String(dirs.length);
      dirList.replaceChildren();
      if (!dirs.length) {
        dirList.append(h(ui, 'div', 'ph-placeholder', t.empty));
        return;
      }
      dirs.forEach((dir, index) => dirList.append(projectDirRow(dir, index === 0 || dir.id === 'main')));
    };
    // 服务端返回的就是最新项目:先用它重绘弹窗(含修订号,免得随后保存撞上版本冲突),再让面板整体刷新。
    const applyProject = (next) => {
      if (!project || !next || next.id !== project.id || !Array.isArray(next.directories)) return;
      project = next;
      paintMeta();
      paintDirs();
    };
    const removeDir = async (dir) => {
      if (!project) return;
      const ok = await confirmAction(ctx, { title: t.remove, body: t.confirmRemoveProjectDir(dir.label || dir.id, dir.path), danger: true });
      if (!ok || !project) return;
      const res = await call(ctx, t, 'removeDirectory', [project.id, dir.id]);
      if (!res) return;
      toast(ctx, t.dirRemoved, 'plain');
      applyProject(res);
      await loadProject();
      paintDirs();
    };
    let adding = false;
    let addBtn = null;
    const addProjectDir = async () => {
      // 后台刷新失败会把项目置空;这时什么都不做,别拿 null 去拼请求。
      if (adding || !project) return;
      const dirPath = pathInput.value.trim();
      if (!dirPath) {
        toast(ctx, t.dirNeedPath, 'plain');
        return;
      }
      const label = labelInput.value.trim();
      adding = true;
      if (addBtn) addBtn.disabled = true;
      try {
        // 没填标签就不传第三个参数:宿主可能把 undefined 序列化成 null,服务端会当成坏参数。
        const res = await call(ctx, t, 'addDirectory', label ? [project.id, dirPath, label] : [project.id, dirPath]);
        if (!res) return;
        toast(ctx, t.dirAdded, 'plain');
        pathInput.value = '';
        labelInput.value = '';
        applyProject(res);
        await loadProject();
        paintDirs();
      } finally {
        adding = false;
        if (addBtn) addBtn.disabled = false;
      }
    };
    const pathInput = textInput(ui, '', t.dirPathPh, 'ph-input--bare ph-mono');
    const labelInput = textInput(ui, '', t.dirLabelPh);
    addBtn = button(ctx, t.addDir, 'ph-btn ph-btn--primary', () => addProjectDir());
    const dirsSec = h(ui, 'div', 'ph-subsection ph-projdirs');
    const dirsHead = h(ui, 'div', 'ph-subsection__head');
    dirsHead.append(h(ui, 'span', 'ph-subsection__title', t.projectDirs), dirCount);
    dirsSec.append(dirsHead, h(ui, 'p', 'ph-copy ph-subsection__desc', t.projectDirsDesc), dirList);
    const pathWrap = h(ui, 'div', 'ph-inputwrap ph-grow');
    pathWrap.append(icon(ui, 'folder', 'ph-inputwrap__icon'), pathInput);
    const addGrid = h(ui, 'div', 'ph-formgrid');
    append(addGrid,
      field(ui, t.dirPathLabel, append(h(ui, 'div', 'ph-row'), pathWrap, button(ctx, t.pickFolder, 'ph-btn ph-btn--outline', () => pickInto(pathInput)))),
      field(ui, t.dirLabelOptional, labelInput));
    const addActions = h(ui, 'div', 'ph-formactions');
    append(addActions, addBtn, h(ui, 'span', 'ph-formactions__hint', t.dirAddHint));
    dirsSec.append(addGrid, addActions);
    for (const el of [pathInput, labelInput]) {
      el.addEventListener('keydown', (ev) => { if (ev && ev.key === 'Enter') void addProjectDir(); });
    }
    m.body.append(dirsSec);
    paintDirs();

    const imp = h(ui, 'div', 'ph-subsection');
    imp.append(h(ui, 'div', 'ph-subsection__title', t.importProject));
    const impRow = h(ui, 'div', 'ph-row');
    const path = textInput(ui, '', t.importPath, 'ph-mono ph-grow');
    const doImport = async () => {
      const rel = path.value.trim();
      if (!rel) { toast(ctx, t.importPath, 'plain'); return; }
      const ok = await confirmAction(ctx, { title: t.importProject, body: t.importProject, danger: true });
      if (!ok) return;
      const res = await call(ctx, t, 'import', [project.id, rel]);
      if (!res) return;
      toast(ctx, t.importDone, 'plain');
      closeModal();
      await loadProject();
    };
    append(impRow, path, button(ctx, t.importProject, 'ph-btn ph-btn--danger', doImport));
    imp.append(impRow);
    m.body.append(imp);
  }

  function openAddStep() {
    if (!project) return;
    const m = showModal(t.addStepTitle);
    const title = textInput(ui, '', t.stepTitlePh);
    m.body.append(field(ui, t.stepTitlePh, title));
    const submit = async () => {
      const value = title.value.trim();
      if (!value) { toast(ctx, t.stepTitlePh, 'plain'); return; }
      const res = await call(ctx, t, 'addStep', [project.id, value]);
      if (!res) return;
      toast(ctx, t.added, 'plain');
      closeModal();
      await loadProject();
    };
    title.addEventListener('keydown', (ev) => { if (ev && ev.key === 'Enter') void submit(); });
    m.foot.append(modalActions(ui, button(ctx, t.addStep, 'ph-btn ph-btn--primary', submit), cancelButton(ctx, m, t)));
  }

  function openProposalModal(proposal) {
    if (!project) return;
    const isNew = !proposal;
    const m = showModal(isNew ? t.writeProposal : (proposal.status === 'review' ? t.reviewShort : t.editProposal), { wide: true });
    const title = textInput(ui, proposal ? proposal.title : '', t.proposalTitleLabel);
    const body = textArea(ui, proposal ? proposal.body || '' : '', t.proposalBodyLabel, '', 8);
    const reason = textInput(ui, '', t.decisionReason);
    m.body.append(field(ui, t.proposalTitleLabel, title), field(ui, t.proposalBodyLabel, body));
    const prediction = !isNew
      ? textArea(ui, proposal.prediction || '', L('预测(通过前必填):会发生什么、用什么指标判断', 'Prediction (required before approval): what happens, which metric'), '', 3)
      : null;
    if (prediction) {
      // 预测示例按场景写全:区分阻断条件、硬截止和可选反馈,拿不到的证据就写「未验证」。
      const example = L(
        '预期:<会发生什么>\n指标:<用什么数字判断>\n证据:<去哪看>\n阻断 / 硬截止:<不可选项>\n可选反馈:<只作参考,拿不到也不影响>\n未验证:<暂时拿不到的证据>',
        'Expect: <what will happen>\nMetric: <the number that shows it>\nEvidence: <where to look>\nBlocking / hard deadline: <what cannot be skipped>\nOptional feedback: <nice to have>\nUnverified: <evidence not available yet>',
      );
      prediction.placeholder = example;
      const fillExample = button(ctx, L('填入预测示例', 'Fill a prediction example'), 'ph-btn ph-btn--ghost ph-btn--sm', () => {
        if (!prediction.value.trim()) prediction.value = example;
      });
      m.body.append(field(ui, L('预测', 'Prediction'), prediction), fillExample);
    }
    if (proposal && proposal.review) {
      const reviewBox = h(ui, 'div', 'ph-decisions');
      reviewBox.append(h(ui, 'div', 'ph-micro', L('独立评审(仅供参考,不替你做决定)', 'Independent review (for reference; not a decision)')));
      reviewBox.append(h(ui, 'pre', 'ph-pre ph-pre--wrap', proposal.review));
      m.body.append(reviewBox);
    }
    if (!isNew) {
      m.body.append(button(ctx, L('请 AI 独立评审', 'Ask the AI for an independent review'), 'ph-btn ph-btn--outline', async () => {
        const res = await call(ctx, t, 'reviewProposal', [project.id, proposal.id]);
        if (res === undefined) return;
        toast(ctx, L('已生成独立评审', 'Independent review ready'), 'plain');
        closeModal();
        await loadProject();
      }));
    }
    if (proposal && proposal.decisions && proposal.decisions.length) {
      const decisions = h(ui, 'div', 'ph-decisions');
      decisions.append(h(ui, 'div', 'ph-micro', L('审批决定', 'Approval decisions')));
      for (const d of proposal.decisions) decisions.append(h(ui, 'div', 'ph-decisionrow', `${fmtClock(ctx, d.at)} · ${actorLabel(t, d.actor)} · ${d.outcome} · ${d.summary || ''}`));
      m.body.append(decisions);
    }
    if (proposal && proposal.verdict) {
      // 审批通过是决定「去做」,裁决是执行后对结果的判断:分开显示,理由、时间与当时的指标快照都保留。
      const verdictBox = h(ui, 'div', 'ph-verdict');
      verdictBox.append(h(ui, 'div', 'ph-micro', L('执行后裁决', 'Verdict after execution')));
      verdictBox.append(h(ui, 'div', 'ph-decisionrow', `${proposal.verdict}${proposal.verdictAt ? ` · ${fmtClock(ctx, proposal.verdictAt)}` : ''}`));
      if (proposal.verdictNote) verdictBox.append(h(ui, 'div', 'ph-decisionrow', `${L('理由', 'Reason')}:${proposal.verdictNote}`));
      if (proposal.metrics) verdictBox.append(h(ui, 'div', 'ph-decisionrow', `${L('当时的指标快照', 'Metrics snapshot then')}:${proposal.metrics}`));
      m.body.append(verdictBox);
    } else if (proposal && proposal.status === 'approved') {
      // 审批通过不等于目标已达成:还没裁决就明说待裁决。
      m.body.append(h(ui, 'div', 'ph-decisionrow', L('审批已通过 · 待裁决(执行后由人类记录裁决)', 'Approved · awaiting a verdict (recorded by a human after execution)')));
    }
    if (!isNew) m.body.append(field(ui, t.decisionReason, reason));
    const busy = async (fn, okText) => {
      const res = await fn();
      if (res === undefined) return;
      toast(ctx, okText, 'plain');
      closeModal();
      await loadProject();
    };
    if (isNew) {
      const create = async () => {
        const n = title.value.trim();
        if (!n) { toast(ctx, t.proposalTitleLabel, 'plain'); return; }
        await busy(() => call(ctx, t, 'addProposal', [project.id, n, body.value]), t.created);
      };
      m.foot.append(modalActions(ui, button(ctx, t.saveDraft, 'ph-btn ph-btn--primary', create), cancelButton(ctx, m, t)));
      return;
    }
    const save = () => busy(() => call(ctx, t, 'updateProposal', [project.id, proposal.id, { title: title.value.trim() || proposal.title, body: body.value, prediction: prediction ? prediction.value : undefined }]), t.saved);
    const submit = () => busy(() => call(ctx, t, 'updateProposal', [project.id, proposal.id, { title: title.value.trim() || proposal.title, body: body.value, status: 'review', prediction: prediction ? prediction.value : undefined }]), t.submitReview);
    const decide = async (outcome) => {
      const ok = await confirmAction(ctx, {
        title: outcome === 'approved' ? t.approve : t.reject,
        body: outcome === 'approved' ? t.confirmApproveProposal(proposal.title) : t.confirmRejectProposal(proposal.title),
        danger: outcome === 'rejected',
      });
      if (!ok) return;
      const why = reason.value.trim() || (outcome === 'approved' ? t.approveDefault : t.rejectDefault);
      await busy(() => call(ctx, t, 'decideProposal', [project.id, proposal.id, outcome, why]), outcome === 'approved' ? t.approve : t.reject);
    };

    if (proposal.status === 'approved' && !proposal.verdict) {
      const metrics = textArea(ui, proposal.metrics || '', L('指标快照', 'Metric snapshot'), '', 2);
      const verdictNote = textInput(ui, '', L('裁决说明', 'Verdict note'));
      m.body.append(field(ui, L('指标快照', 'Metrics'), metrics), field(ui, L('裁决说明', 'Verdict note'), verdictNote));
      const decideVerdict = async (verdict) => {
        const ok = await confirmAction(ctx, {
          title: L('裁决', 'Verdict'),
          body: `${verdict} · ${proposal.title}`,
          danger: verdict === 'fail' || verdict === 'rolled_back',
        });
        if (!ok) return;
        const res = await call(ctx, t, 'decideVerdict', [project.id, proposal.id, verdict, verdictNote.value, metrics.value]);
        if (res === undefined) return;
        toast(ctx, L('已裁决', 'Verdict recorded'), 'plain');
        closeModal();
        await loadProject();
      };
      const verdictRow = h(ui, 'div', 'ph-row');
      for (const verdict of ['pass', 'partial', 'fail', 'rolled_back']) {
        verdictRow.append(button(ctx, verdict, verdict === 'pass' ? 'ph-btn ph-btn--primary' : 'ph-btn ph-btn--outline', () => decideVerdict(verdict)));
      }
      m.body.append(verdictRow);
    }
    if (proposal) {
      // 修订链双向可见:新稿能回看旧稿，旧稿能定位新稿。
      if (proposal.revisionOf) {
        const origin = (project.proposals || []).find((item) => item.id === proposal.revisionOf);
        const line = h(ui, 'div', 'ph-decision__note');
        line.append(h(ui, 'span', null, L(`修订自提案:${proposal.revisionOf}`, `Revision of proposal: ${proposal.revisionOf}`)));
        if (origin) line.append(button(ctx, L('查看旧稿', 'View the original'), 'ph-btn ph-btn--ghost ph-btn--sm', () => openProposalModal(origin)));
        m.body.append(line);
      }
      for (const successor of project.proposals || []) {
        if (successor.revisionOf !== proposal.id) continue;
        const line = h(ui, 'div', 'ph-decision__note');
        line.append(h(ui, 'span', null, L(`已有修订稿:${successor.id}`, `Revised by: ${successor.id}`)));
        line.append(button(ctx, L('查看修订稿', 'View the revision'), 'ph-btn ph-btn--ghost ph-btn--sm', () => openProposalModal(successor)));
        m.body.append(line);
      }
    }
    if (proposal && (proposal.status === 'approved' || proposal.status === 'rejected')) {
      // 决定之后由谁继续:默认等用户，也可以明确交给 AI(同一决定只会接续一次)。
      const handover = h(ui, 'div', 'ph-stack');
      handover.append(h(ui, 'div', 'ph-decision__note', L('下一步由你决定:默认等待你的指示;也可以交给 AI 继续。', 'The next step is yours: it waits for you by default, or you can hand it to the AI.')));
      handover.append(button(ctx, L('交给 AI 继续', 'Hand over to the AI'), 'ph-btn ph-btn--outline', async () => {
        const res = await call(ctx, t, 'continueProposal', [project.id, proposal.id]);
        if (res === undefined) return;
        toast(ctx, res.started ? L('已通知 AI 继续', 'The AI has been asked to continue') : L('这次决定已经请求过接续', 'Continuation was already requested for this decision'), 'plain');
      }));
      handover.append(button(ctx, L('基于此稿重提修订', 'Resubmit as a revision'), 'ph-btn ph-btn--outline', async () => {
        const created = await call(ctx, t, 'addProposal', [project.id, proposal.title, proposal.body || '', proposal.id]);
        if (created === undefined) return;
        const revision = (created.proposals || [])[created.proposals.length - 1];
        if (!revision) return;
        const res = await call(ctx, t, 'updateProposal', [project.id, revision.id, { status: 'review', prediction: proposal.prediction }]);
        if (res === undefined) return;
        toast(ctx, L('已创建修订稿并提交评审', 'Revision created and submitted for review'), 'plain');
        closeModal();
        await loadProject();
      }));
      m.body.append(handover);
    }
    m.foot.append(modalActions(ui,
      button(ctx, t.reject, 'ph-btn ph-btn--outline', () => decide('rejected')),
      button(ctx, t.approve, 'ph-btn ph-btn--primary', () => decide('approved')),
      button(ctx, t.saveChanges, 'ph-btn ph-btn--outline', save),
      button(ctx, t.submitReview, 'ph-btn ph-btn--outline', submit)));
  }

  function openProposalsList() {
    if (!project) return;
    const m = showModal(t.allProposals, { wide: true });
    const listEl = h(ui, 'div', 'ph-list');
    const all = [...(project.proposals || [])].sort((a, b) => String(b.updatedAt || '').localeCompare(String(a.updatedAt || '')));
    if (!all.length) listEl.append(h(ui, 'div', 'ph-placeholder', t.noProposalBody));
    else for (const proposal of all) {
      const row = h(ui, 'div', 'ph-listrow');
      const txt = h(ui, 'div', 'ph-listrow__text');
      txt.append(h(ui, 'div', 'ph-listrow__title', proposal.title), h(ui, 'div', 'ph-listrow__meta', clip(proposal.body || t.empty, 80)));
      row.append(txt, statusBadge(ui, t, 'proposal', proposal.status), button(ctx, t.open, 'ph-btn ph-btn--outline ph-btn--sm', () => openProposalModal(proposal)));
      listEl.append(row);
    }
    m.body.append(listEl);
    m.foot.append(modalActions(ui,
      iconButton(ctx, 'plus', t.writeProposal, 'ph-btn ph-btn--outline', () => openProposalModal(null)),
      button(ctx, t.close, 'ph-btn ph-btn--ghost', () => m.close())));
  }

  function openDoc(path) {
    if (!project) return;
    const m = showModal(t.docReadTitle, { wide: true });
    m.body.append(h(ui, 'div', 'ph-mono ph-modal__path', path));
    const holder = h(ui, 'div', 'ph-stack');
    holder.append(h(ui, 'div', 'ph-placeholder', '…'));
    m.body.append(holder);
    void quiet(ctx, 'readDoc', [project.id, path], null).then((res) => {
      holder.replaceChildren();
      if (!res) { holder.append(h(ui, 'div', 'ph-placeholder', t.failed)); return; }
      const meta = h(ui, 'div', 'ph-meta', `${fmtBytes(ctx, res.bytes)} · SHA-256 ${clip(res.sha256 || '', 12)}`);
      holder.append(meta, h(ui, 'pre', 'ph-pre ph-pre--wrap', res.text || t.empty));
    });
    const untrack = async () => {
      const ok = await confirmAction(ctx, { title: t.docUntrack, body: path });
      if (!ok) return;
      const res = await call(ctx, t, 'untrackDoc', [project.id, path]);
      if (res === undefined) return;
      toast(ctx, t.removed, 'plain');
      closeModal();
      await loadProject();
    };
    m.foot.append(modalActions(ui,
      button(ctx, t.docUntrack, 'ph-btn ph-btn--outline', untrack),
      button(ctx, t.close, 'ph-btn ph-btn--ghost', () => m.close())));
  }

  async function openDataModal(kind) {
    if (!project) return;
    const titles = { backups: t.backupModalTitle, trash: t.trashModalTitle, activity: t.activityModalTitle };
    const m = showModal(titles[kind] || t.dataTitle, { wide: true });
    const holder = h(ui, 'div', 'ph-list');
    m.body.append(holder);
    const closeFoot = () => m.foot.append(modalActions(ui, button(ctx, t.close, 'ph-btn ph-btn--ghost', () => m.close())));
    if (kind === 'activity') {
      if (!activity.length) holder.append(h(ui, 'div', 'ph-placeholder', t.noActivity));
      else for (const e of activity) holder.append(auditRow(ctx, t, e, true));
      closeFoot();
      return;
    }
    if (kind === 'backups') {
      const undoList = await quiet(ctx, 'listUndo', [], []);
      holder.append(h(ui, 'div', 'ph-subsection__title', L('最近写入(可撤销)', 'Recent writes (undo)')));
      if (!Array.isArray(undoList) || !undoList.length) {
        holder.append(h(ui, 'div', 'ph-placeholder', L('没有可撤销的写入', 'Nothing to undo')));
      } else {
        for (const u of undoList) {
          const row = h(ui, 'div', 'ph-listrow');
          const txt = h(ui, 'div', 'ph-listrow__text');
          txt.append(h(ui, 'div', 'ph-listrow__title ph-mono', u.targetPath), h(ui, 'div', 'ph-listrow__meta', `${u.ts} · ${u.status}`));
          row.append(txt, button(ctx, L('撤销', 'Undo'), 'ph-btn ph-btn--outline ph-btn--sm', async () => {
            const ok = await confirmAction(ctx, { title: L('撤销写入', 'Undo write'), body: u.targetPath, danger: true });
            if (!ok) return;
            const res = await call(ctx, t, 'undo', [u.id]);
            if (res === undefined) return;
            toast(ctx, L('已撤销', 'Undone'), 'plain');
            closeModal();
            await loadProject();
          }));
          holder.append(row);
        }
      }
      holder.append(h(ui, 'div', 'ph-subsection__title', t.backupModalTitle));
      if (!backups.length) holder.append(h(ui, 'div', 'ph-placeholder', t.noBackups));
      else for (const b of [...backups].reverse()) {
        const row = h(ui, 'div', 'ph-listrow');
        const txt = h(ui, 'div', 'ph-listrow__text');
        txt.append(h(ui, 'div', 'ph-listrow__title ph-mono', b.originalPath), h(ui, 'div', 'ph-listrow__meta', fmtClock(ctx, b.ts)));
        const restore = async () => {
          const ok = await confirmAction(ctx, { title: t.restore, body: t.confirmRestore, danger: true });
          if (!ok) return;
          const res = await call(ctx, t, 'restoreBackup', [b.id]);
          if (res !== undefined) toast(ctx, t.restore, 'plain');
          m.close();
          await loadProject();
        };
        row.append(txt, button(ctx, t.restore, 'ph-btn ph-btn--outline ph-btn--sm', restore));
        holder.append(row);
      }
    } else {
      if (!trash.length) holder.append(h(ui, 'div', 'ph-placeholder', t.noTrash));
      else for (const item of [...trash].reverse()) {
        const row = h(ui, 'div', 'ph-listrow');
        const txt = h(ui, 'div', 'ph-listrow__text');
        txt.append(h(ui, 'div', 'ph-listrow__title ph-mono', item.originalPath), h(ui, 'div', 'ph-listrow__meta', fmtClock(ctx, item.ts)));
        const restore = async () => {
          const res = await call(ctx, t, 'restoreTrash', [item.id]);
          if (res !== undefined) toast(ctx, t.restore, 'plain');
          m.close();
          await loadProject();
        };
        row.append(txt, button(ctx, item.cleanupPending ? t.retryCleanup : t.restore, 'ph-btn ph-btn--outline ph-btn--sm', restore));
        holder.append(row);
      }
    }
    const foot = [];
    if (kind === 'trash') {
      const purge = async () => {
        const ok = await confirmAction(ctx, { title: t.purge, body: t.purgeConfirm, danger: true });
        if (!ok) return;
        const res = await call(ctx, t, 'purgeTrash');
        if (res !== undefined) toast(ctx, t.removed, 'plain');
        m.close();
        await loadProject();
      };
      foot.push(button(ctx, t.purge, 'ph-btn ph-btn--danger', purge));
    }
    foot.push(button(ctx, t.close, 'ph-btn ph-btn--ghost', () => m.close()));
    m.foot.append(modalActions(ui, ...foot));
  }

  function decisionCard() {
    const card = h(ui, 'section', 'ph-card ph-decision');
    const proposals = [...(project.proposals || [])];
    // 待审、草稿优先。都已决定时，沿第一项的修订链前进，不让无关提案抢占主卡。
    let active = proposals.find((p) => p.status === 'review') || proposals.find((p) => p.status === 'draft');
    if (!active) {
      active = proposals[0];
      // 提案按创建顺序追加；同一稿有多份修订时，优先最后提交的分支。
      const revisions = new Map(proposals.filter((p) => p.revisionOf).map((p) => [p.revisionOf, p]));
      const seen = new Set();
      while (active && revisions.has(active.id) && !seen.has(active.id)) {
        seen.add(active.id);
        active = revisions.get(active.id);
      }
    }
    if (!active) {
      card.append(h(ui, 'div', 'ph-decision__kicker', t.noProposalTitle));
      card.append(h(ui, 'h3', 'ph-decision__title', t.noProposalTitle));
      card.append(h(ui, 'p', 'ph-copy', t.noProposalBody));
      const btn = button(ctx, t.writeProposal, 'ph-btn ph-btn--primary ph-btn--block', () => openProposalModal(null));
      card.append(btn);
      return card;
    }
    const kicker = active.status === 'review' ? t.proposalKickerReview : active.status === 'draft' ? t.proposalKickerDraft : statusLabel(t, 'proposal', active.status);
    const kick = h(ui, 'div', 'ph-decision__kicker');
    kick.append(h(ui, 'span', `ph-dot ${active.status === 'review' ? 'ph-dot--warn' : 'ph-dot--dim'}`, ''), h(ui, 'span', null, kicker), h(ui, 'span', 'ph-decision__stage', t.proposalStage));
    card.append(kick);
    card.append(h(ui, 'h3', 'ph-decision__title', active.title));
    card.append(h(ui, 'p', 'ph-copy ph-decision__body', clip(active.body || t.empty, 88)));
    const ctaLabel = active.status === 'review' ? t.reviewShort : active.status === 'draft' ? t.editProposal : t.open;
    const ctaBtn = button(ctx, '', 'ph-btn ph-btn--primary ph-btn--block', () => openProposalModal(active));
    ctaBtn.append(h(ui, 'span', null, ctaLabel), icon(ui, 'arrow-right'));
    card.append(ctaBtn);
    const note = active.status === 'review' ? t.proposalNoteReview : active.status === 'draft' ? t.proposalNoteDraft : t.proposalNoteDecided;
    card.append(h(ui, 'div', 'ph-decision__note', note));
    if (proposals.length > 1) {
      card.append(linkButton(ui, `${t.allProposals} ${proposals.length}`, () => openProposalsList(), 'ph-decision__all'));
    }
    return card;
  }

  function docsCard() {
    const card = h(ui, 'section', 'ph-card ph-docs');
    const tracked = (project.docs || []).filter((d) => d.tracked);
    const head = h(ui, 'div', 'ph-card__head');
    const title = h(ui, 'div', 'ph-card__title');
    title.append(h(ui, 'span', null, t.docsTitle), h(ui, 'span', 'ph-count', String(tracked.length)));
    head.append(title);
    card.append(head);
    card.append(h(ui, 'p', 'ph-copy ph-card__desc', t.docsDesc));
    // 自动同步失败时给出原因与手动重试入口(重试会用最新进度重写自动区块，手写区保留)。
    if (syncError) {
      const warn = h(ui, 'div', 'ph-bp__err');
      warn.append(h(ui, 'span', null, L(`自动同步文档失败:${syncError}。`, `Auto-sync failed: ${syncError}.`)));
      warn.append(button(ctx, L('重试同步', 'Retry sync'), 'ph-btn ph-btn--outline ph-btn--sm', async () => {
        const res = await call(ctx, t, 'syncDocs', [project.id]);
        if (res === undefined) return;
        toast(ctx, L('已同步', 'Synced'), 'plain');
        await loadProject();
      }));
      card.append(warn);
    }
    const list = h(ui, 'div', 'ph-doclist');
    if (!tracked.length) list.append(h(ui, 'div', 'ph-placeholder', t.docsEmpty));
    else {
      const shown = tracked.slice(0, 3);
      for (const doc of shown) {
        const row = h(ui, 'button', 'ph-docrow');
        row.type = 'button';
        row.addEventListener('click', () => openDoc(doc.path));
        row.append(h(ui, 'span', 'ph-docrow__icon', '▤'));
        const txt = h(ui, 'div', 'ph-docrow__text');
        txt.append(h(ui, 'div', 'ph-docrow__path ph-mono', doc.path));
        txt.append(h(ui, 'div', 'ph-docrow__meta', [doc.size ? fmtBytes(ctx, doc.size) : null, doc.lastSeenAt ? fmtClock(ctx, doc.lastSeenAt) : null].filter(Boolean).join(' · ') || t.empty));
        const state = h(ui, 'span', 'ph-state ph-state--ok', L('监控中', 'Watched'));
        append(row, txt, state);
        list.append(row);
      }
      if (tracked.length > shown.length) {
        list.append(linkButton(ui, t.docsMore(tracked.length - shown.length), () => openDocsList(), 'ph-card__more'));
      }
    }
    card.append(list);
    const foot = h(ui, 'div', 'ph-docfoot');
    foot.append(linkButton(ui, t.backupsLabel(backups.length), () => openDataModal('backups')));
    foot.append(linkButton(ui, t.trashLabel(trash.length), () => openDataModal('trash')));
    foot.append(linkButton(ui, t.activityLabel(activity.length), () => openDataModal('activity'), 'ph-link--ok'));
    card.append(foot);
    return card;
  }

  function openDocsList() {
    if (!project) return;
    const m = showModal(t.docsTitle, { wide: true });
    const holder = h(ui, 'div', 'ph-list');
    const docs = (project.docs || []).filter((d) => d.tracked);
    if (!docs.length) holder.append(h(ui, 'div', 'ph-placeholder', t.docsEmpty));
    else for (const doc of docs) {
      const row = h(ui, 'div', 'ph-listrow');
      const txt = h(ui, 'div', 'ph-listrow__text');
      txt.append(h(ui, 'div', 'ph-listrow__title ph-mono', doc.path), h(ui, 'div', 'ph-listrow__meta', [doc.size ? fmtBytes(ctx, doc.size) : null, doc.lastSeenAt ? fmtClock(ctx, doc.lastSeenAt) : null].filter(Boolean).join(' · ')));
      row.append(txt, button(ctx, t.open, 'ph-btn ph-btn--outline ph-btn--sm', () => openDoc(doc.path)));
      holder.append(row);
    }
    m.body.append(holder);
    m.foot.append(modalActions(ui, button(ctx, t.close, 'ph-btn ph-btn--ghost', () => m.close())));
  }

  function tasksCard() {
    const card = h(ui, 'section', 'ph-card ph-tasks');
    const step = currentStep();
    const all = step ? (project.todos || []).filter((x) => x.stepId === step.id) : [];
    const doing = all.filter((x) => x.status === 'doing').length;
    const todo = all.filter((x) => x.status === 'todo').length;
    card.append(tasksHead(step, doing, todo));
    // 最后一项完成后给下一步提示:是否把步骤也标成完成。
    if (step && all.length > 0 && all.every((x) => x.status === 'done') && step.status !== 'done') {
      const note = h(ui, 'div', 'ph-modebanner ph-banner--warn');
      note.append(
        icon(ui, 'info', 'ph-modebanner__icon'),
        h(ui, 'span', 'ph-modebanner__text', L('这一步的任务都完成了。要把步骤标记为完成吗?', 'All tasks in this step are done. Mark the step as done?')),
        button(ctx, L('完成步骤', 'Complete step'), 'ph-btn ph-btn--primary ph-btn--sm', async () => {
          const res = await call(ctx, t, 'updateStep', [project.id, step.id, { status: 'done' }]);
          if (res === undefined) return;
          await loadProject();
        }),
      );
      card.append(note);
    }

    const list = h(ui, 'div', 'ph-tasklist');
    if (!step) {
      list.append(h(ui, 'div', 'ph-placeholder ph-placeholder--pad', t.noSteps));
    } else {
      const doneItems = all.filter((x) => x.status === 'done');
      const visible = visibleTasks(all);
      // 空态分开判断:没有任务、全部完成(可展开)、当前筛选无结果。
      if (!all.length) list.append(h(ui, 'div', 'ph-placeholder ph-placeholder--pad', t.emptyStepTasks));
      else if (!visible.length) list.append(h(ui, 'div', 'ph-placeholder ph-placeholder--pad', filter === 'all' ? t.allDoneTasks(doneItems.length) : t.emptyFilterTasks));
      for (const task of visible) list.append(taskRow(task));
      if (filter === 'all' && doneItems.length) {
        const toggle = h(ui, 'button', 'ph-done-toggle');
        toggle.type = 'button';
        toggle.addEventListener('click', () => { showDone = !showDone; render(); });
        toggle.append(h(ui, 'span', null, showDone ? '▾' : '▸'), h(ui, 'span', 'ph-done-toggle__title', showDone ? t.doneExpanded : t.doneCollapsed(doneItems.length)), h(ui, 'span', 'ph-done-toggle__text', clip(doneItems[0].title, 28)));
        list.append(toggle);
      }
    }
    card.append(list, tasksAddRow());
    return card;
  }

  function tasksHead(step, doing, todo) {
    const head = h(ui, 'div', 'ph-card__head');
    const left = h(ui, 'div', 'ph-card__title');
    left.append(h(ui, 'span', null, t.tasksTitle));
    if (step) left.append(h(ui, 'span', 'ph-inline-step', step.title));
    const right = h(ui, 'div', 'ph-card__tools');
    right.append(h(ui, 'span', 'ph-card__meta', t.taskStats(doing, todo)));
    const filterOptions = ['all', 'todo', 'doing', 'blocked', 'review', 'done'].map((v) => ({ value: v, label: v === 'all' ? t.filterAll : statusLabel(t, 'todo', v) }));
    right.append(selectInput(ui, filterOptions, filter, 'ph-select--sm', (value) => { filter = value; showDone = value === 'done'; render(); }));
    append(head, left, right);
    return head;
  }

  /** 当前筛选下的任务列表:'all' 时已完成默认折叠。 */
  function visibleTasks(all) {
    if (filter === 'all') return showDone ? all : all.filter((x) => x.status !== 'done');
    return all.filter((x) => x.status === filter);
  }

  function taskRow(task) {
    const row = h(ui, 'div', `ph-task ${task.status === 'doing' ? 'is-doing' : ''}`.trim());
    const check = h(ui, 'button', `ph-check ${task.status === 'done' ? 'is-done' : task.status === 'doing' ? 'is-doing' : ''}`.trim(), '');
    if (task.status === 'done') check.append(icon(ui, 'check'));
    else if (task.status === 'doing') check.append(h(ui, 'span', 'ph-check__square', ''));
    check.type = 'button';
    check.addEventListener('click', async () => {
      if (task.status === 'done') return;
      const res = await call(ctx, t, 'completeTodo', [project.id, task.id]);
      if (res === undefined) return;
      toast(ctx, t.taskCompletedToast, 'plain');
      await loadProject();
    });
    const txt = h(ui, 'div', 'ph-task__text');
    txt.append(h(ui, 'div', 'ph-task__title', task.title));
    txt.append(h(ui, 'div', 'ph-task__meta', t.taskMeta(actorLabel(t, task.source), statusLabel(t, 'priority', task.priority))));
    if (task.detail) txt.append(h(ui, 'div', 'ph-task__meta', clip(task.detail, 80)));
    row.append(check, txt);
    row.append(button(ctx, L('编辑', 'Edit'), 'ph-link ph-link--quiet', () => openTaskEdit(task)));
    if (task.status === 'done') {
      row.append(badge(ui, statusLabel(t, 'todo', 'done'), 'accent'));
      row.append(button(ctx, t.reopenTask, 'ph-btn ph-btn--ghost ph-btn--sm', async () => {
        const res = await call(ctx, t, 'updateTodo', [project.id, task.id, { status: 'todo' }]);
        if (res === undefined) return;
        await loadProject();
      }));
    } else if (task.status === 'doing') {
      row.append(badge(ui, statusLabel(t, 'todo', 'doing'), 'accent'));
    } else {
      const start = iconButton(ctx, 'play', t.startTask, 'ph-btn ph-btn--outline ph-btn--sm', async () => {
        const res = await call(ctx, t, 'updateTodo', [project.id, task.id, { status: 'doing' }]);
        if (res === undefined) return;
        await loadProject();
      });
      row.append(start);
    }
    return row;
  }

  /** 任务编辑/移动:复用 updateTodo(改标题、说明、所属步骤、优先级)，改动进审计。 */
  function openTaskEdit(task) {
    if (!project) return;
    const m = showModal(L('编辑任务', 'Edit task'), {});
    const title = textInput(ui, task.title, t.todoTitle || t.addTodoPh, '');
    const detail = textArea(ui, task.detail || '', L('详情 / 验收标准', 'Details / acceptance'), '', 4);
    const stepOptions = [{ value: '', label: L('(不挂步骤)', '(no step)') }, ...steps().map((s) => ({ value: s.id, label: s.title }))];
    const stepSelect = selectInput(ui, stepOptions, task.stepId || '', '', null);
    const priority = selectInput(ui, ['low', 'normal', 'high', 'urgent'].map((v) => ({ value: v, label: statusLabel(t, 'priority', v) })), task.priority || 'normal', '', null);
    m.body.append(
      field(ui, L('标题', 'Title'), title),
      field(ui, L('详情 / 验收标准', 'Details / acceptance'), detail),
      field(ui, L('所属步骤', 'Step'), stepSelect),
      field(ui, L('优先级', 'Priority'), priority),
    );
    const save = async () => {
      const res = await call(ctx, t, 'updateTodo', [
        project.id,
        task.id,
        { title: title.value.trim() || task.title, detail: detail.value, stepId: stepSelect.value, priority: priority.value },
      ]);
      if (res === undefined) return;
      toast(ctx, t.saved, 'plain');
      closeModal();
      await loadProject();
    };
    m.foot.append(modalActions(ui, button(ctx, t.saveChanges, 'ph-btn ph-btn--primary', save), cancelButton(ctx, m, t)));
  }

  function tasksAddRow() {
    const step = currentStep();
    const addRow = h(ui, 'div', 'ph-addtask');
    addRow.append(icon(ui, 'plus', 'ph-addtask__plus'));
    // 输入区直接写清任务会加到哪一步，切换步骤后占位文字跟着变。
    const addInput = textInput(ui, '', step ? L(`添加到「${step.title}」…`, `Add to "${step.title}"…`) : t.addTodoPh, 'ph-input--bare ph-grow');
    const priority = selectInput(ui, ['low', 'normal', 'high', 'urgent'].map((v) => ({ value: v, label: statusLabel(t, 'priority', v) })), 'normal', 'ph-select--sm');
    const doAdd = async () => {
      const title = addInput.value.trim();
      if (!title) { toast(ctx, t.addTodoPh, 'plain'); return; }
      const res = await call(ctx, t, 'addTodo', [project.id, title, selectedStepId || '', priority.value]);
      if (res === undefined) return;
      await loadProject();
    };
    addInput.addEventListener('keydown', (ev) => { if (ev && ev.key === 'Enter') void doAdd(); });
    addRow.append(addInput, priority, button(ctx, t.add, 'ph-btn ph-btn--ghost ph-btn--sm', doAdd));
    return addRow;
  }

  function activityCard() {
    const card = h(ui, 'section', 'ph-activity ph-activity--card');
    const head = h(ui, 'div', 'ph-activity__head');
    head.append(h(ui, 'div', 'ph-activity__title', t.activityTitle), linkButton(ui, t.allActivity, () => openDataModal('activity'), 'ph-link--ok'));
    card.append(head);
    const list = h(ui, 'div', 'ph-activity__list');
    if (!activity.length) list.append(h(ui, 'div', 'ph-placeholder', t.noActivity));
    else for (const e of activity.slice(0, 4)) list.append(auditRow(ctx, t, e, true));
    card.append(list);
    return card;
  }

  function exportProject() {
    if (!project) return;
    void call(ctx, t, 'export', [project.id]).then((res) => {
      if (res) toast(ctx, t.exportDone, 'plain');
    });
  }

  function render() {
    // 每次重绘先清空:只追加不清空会让界面在每次操作后叠一整套。
    const scrollY = typeof window !== 'undefined' ? window.scrollY : 0;
    panel.replaceChildren();
    if (!list.length) {
      const wrap = h(ui, 'div', 'ph-emptybox ph-emptybox--standalone');
      wrap.append(h(ui, 'div', 'ph-emptybox__title', L('还没有项目', 'No projects yet')), h(ui, 'div', 'ph-emptybox__body', L('先在「总览」页签新建或加入一个项目。', 'Create or join a project from the Overview tab first.')));
      panel.replaceChildren(wrap);
      return;
    }
    if (!project) {
      panel.replaceChildren(h(ui, 'div', 'ph-placeholder ph-placeholder--pad', '…'));
      return;
    }
    const head = h(ui, 'div', 'ph-panelhead');
    const left = h(ui, 'div', 'ph-panelhead__left');
    const mark = h(ui, 'div', 'ph-mark');
    mark.append(icon(ui, 'folder'));
    const titleWrap = h(ui, 'div', 'ph-panelhead__titles');
    const titleRow = h(ui, 'div', 'ph-panelhead__titlerow');
    titleRow.append(h(ui, 'h1', 'ph-h1 ph-h1--project', project.name), statusBadge(ui, t, 'project', project.status));
    const meta = h(ui, 'div', 'ph-panelhead__meta');
    meta.append(h(ui, 'span', 'ph-mono', project.rootDir), h(ui, 'span', 'ph-sep', ''), h(ui, 'span', null, t.revised(project.revision)));
    append(titleWrap, titleRow, meta);
    append(left, mark, titleWrap);
    const actions = h(ui, 'div', 'ph-panelhead__actions');
    const switcher = selectInput(ui, list.map((p) => ({ value: p.id, label: p.name })), currentId, 'ph-select--switch', (value) => { currentId = value; selectedStepId = ''; filter = 'all'; showDone = false; void loadProject(); });
    switcher.title = t.switchProject;
    actions.append(
      switcher,
      button(ctx, t.settingsBtn, 'ph-btn ph-btn--outline', openProjectSettings),
      iconButton(ctx, 'arrow-up-right', t.exportProject, 'ph-btn ph-btn--outline', exportProject),
      button(ctx, t.backupModalTitle, 'ph-btn ph-btn--outline', () => openDataModal('backups')),
    );
    append(head, left, actions);
    panel.append(head);

    const stepsList = steps();
    const doneSteps = stepsList.filter((s) => s.status === 'done').length;
    const pct = stepsList.length ? Math.round((doneSteps / stepsList.length) * 100) : 0;
    const band = h(ui, 'section', 'ph-band');
    const bHead = h(ui, 'div', 'ph-band__head');
    const bL = h(ui, 'div', 'ph-band__left');
    bL.append(icon(ui, 'route', 'ph-band__icon'), h(ui, 'span', 'ph-band__title', t.routeTitle), h(ui, 'span', 'ph-band__hint', t.routeHint));
    const bR = h(ui, 'div', 'ph-band__right');
    if (stepsList.length) {
      // 有步骤时标明进度是按完成步骤数算的。
      bR.append(h(ui, 'span', 'ph-band__progress', t.routeProgress(doneSteps, stepsList.length, pct)));
      bR.append(meter(ui, pct, 'ph-meter--sm'));
    } else {
      // 没有步骤时不拿 0% 冒充进度:直接说未建立路线,并写明项目自己的状态(已完成 / 进行中…)。
      bR.append(h(ui, 'span', 'ph-band__progress', `${L('未建立路线', 'No route yet')} · ${statusLabel(t, 'project', project.status)}`));
    }
    bR.append(iconButton(ctx, 'plus', t.addStep, 'ph-btn ph-btn--ghost ph-btn--sm', openAddStep));
    append(bHead, bL, bR);
    band.append(bHead);
    band.append(buildProjectRail(ctx, t, project, selectedStepId, (id) => { selectedStepId = id; filter = 'all'; showDone = false; render(); }));
    panel.append(band);

    const cols = h(ui, 'div', 'ph-cols');
    const mainCol = h(ui, 'div', 'ph-col ph-col--main');
    append(mainCol, tasksCard(), activityCard());
    const sideCol = h(ui, 'div', 'ph-col ph-col--side');
    append(sideCol, decisionCard(), docsCard());
    append(cols, mainCol, sideCol);
    panel.append(cols);

    const foot = h(ui, 'div', 'ph-panelfoot');
    foot.append(h(ui, 'span', 'ph-panelfoot__left', L('数据保存在本机；覆盖前自动备份。', 'Data stays on this machine and is backed up before overwrite.')));
    foot.append(h(ui, 'span', 'ph-panelfoot__right ph-mono', `${fmtClock(ctx, project.updatedAt)} · ${t.revised(project.revision)}`));
    panel.append(foot);
    // 重绘重建了整块面板;把滚动位置放回去,操作后不会跳回顶部。
    if (typeof window !== 'undefined') window.scrollTo(0, scrollY);
  }

  void loadList();
}


// ---------------------------------------------------------------------------
// 委派与审批
// ---------------------------------------------------------------------------

function durationText(run) {
  if (!run.startedAt || !run.endedAt) return '';
  const ms = new Date(run.endedAt).getTime() - new Date(run.startedAt).getTime();
  if (!Number.isFinite(ms) || ms < 0) return '';
  const s = Math.round(ms / 1000);
  if (s < 60) return `${s}s`;
  return `${Math.floor(s / 60)}m ${s % 60}s`;
}

function mountDelegate(ctx) {
  const ui = ctx.ui;
  const zh = /^zh/i.test(String(ctx.language || ''));
  const L = (a, b) => (zh ? a : b);
  const t = makeText(zh);
  const panel = h(ui, 'div', 'ph-panel');
  ctx.root.replaceChildren(panel);

  let state = null;
  let modal = null;
  let loading = false;
  let refreshTimer = null;

  const closeModal = () => {
    if (!modal) return;
    const m = modal;
    modal = null;
    m.close();
  };
  const showModal = (title, opts) => {
    closeModal();
    const m = openModal(ctx, title, Object.assign({}, opts || {}, { onClose: () => { if (modal === m) modal = null; } }));
    modal = m;
    return m;
  };

  async function load(opts) {
    if (loading) return;
    loading = true;
    try {
      const next = opts && opts.silent ? await quiet(ctx, 'state', [], null) : await call(ctx, t, 'state');
      if (!next || ctx.signal?.aborted) return;
      const snapshot = {
        harnesses: Array.isArray(next.harnesses) ? next.harnesses : [],
        pending: Array.isArray(next.pending) ? next.pending : [],
        runs: Array.isArray(next.runs) ? next.runs : [],
        projects: Array.isArray(next.projects) ? next.projects : [],
        requireApproval: next.requireApproval !== false,
        // 执行档位:未知或缺失一律当默认的「需要批准」(与服务端 fail-closed 一致)。
        executionMode: next.executionMode === 'self-review' ? 'self-review' : 'require-approval',
        health: Array.isArray(next.health) ? next.health : [],
      };
      if (opts?.silent && JSON.stringify(snapshot) === JSON.stringify(state)) return;
      state = snapshot;
      render();
    } finally {
      loading = false;
      scheduleRefresh();
    }
  }

  // 空闲时仍需发现从其他入口发来的首个请求。离开面板后不再查询。
  const connected = () => !ctx.signal?.aborted && ctx.root.isConnected && panel.isConnected;
  ctx.signal?.addEventListener('abort', () => {
    if (refreshTimer) clearTimeout(refreshTimer);
  }, { once: true });

  function scheduleRefresh() {
    if (refreshTimer) { clearTimeout(refreshTimer); refreshTimer = null; }
    if (!connected()) return;
    // 首次加载失败时 state 仍为空，也按空闲间隔继续重试；成功后照常渲染。
    const active = !!state && (state.pending.length > 0 || state.runs.some((run) => ['pending-approval', 'running'].includes(run.status)));
    refreshTimer = setTimeout(() => {
      refreshTimer = null;
      if (connected()) void load({ silent: true });
    }, active ? 2000 : 5000);
  }

  function harnessById(id) { return state.harnesses.find((h) => h.id === id) || null; }
  function projectById(id) { return state.projects.find((p) => p.id === id) || null; }
  function harnessLabel(id) { const h = harnessById(id); return h ? (h.label || h.id) : id; }
  function projectLabel(id) { const p = projectById(id); return p ? p.name : t.noProjectLabel; }
  function cwdLabel(h) { return h && h.cwd === 'managed' ? t.cwdManaged : t.cwdProject; }
  function lastRunFor(id) { return state.runs.find((r) => r.harnessId === id) || null; }

  function confirmDecide(run, ok) {
    return confirmAction(ctx, {
      title: ok ? t.approveRun : t.denyRun,
      body: ok ? t.confirmApprove(run.id) : t.confirmDeny(run.id),
      danger: !ok,
    });
  }

  async function decideRun(run, ok) {
    const agreed = await confirmDecide(run, ok);
    if (!agreed) return;
    const res = await call(ctx, t, ok ? 'approve' : 'deny', ok ? [run.id, run.rev] : [run.id]);
    if (res === undefined) return;
    toast(ctx, ok ? t.approveRun : t.denyRun, 'plain');
    await load();
  }

  function pendingCard(run) {
    const harness = harnessById(run.harnessId);
    // 运行记录里带着派发前披露的真实环境(仅外部 CLI 通道);旧运行与 cognition 通道没有,退回白名单模板。
    const env = runEnvironment(run);
    const command = harness ? [harness.command, ...(harness.args || [])].join(' ') : run.harnessId;
    const timeout = runTimeout(t, zh, env, harness);
    const card = h(ui, 'section', 'ph-pending');
    const main = h(ui, 'div', 'ph-pending__main');
    const top = h(ui, 'div', 'ph-pending__top');
    const who = h(ui, 'div', 'ph-pending__who');
    who.append(h(ui, 'span', 'ph-terminal', '>_'));
    const whoText = h(ui, 'div', 'ph-pending__whotext');
    whoText.append(h(ui, 'div', 'ph-pending__harness', harness ? (harness.label || harness.id) : run.harnessId));
    whoText.append(h(ui, 'div', 'ph-mono ph-pending__runid', `${run.id} · ${t.requestMeta(actorLabel(t, run.requestedBy), fmtClock(ctx, run.createdAt))}`));
    who.append(whoText);
    const wait = h(ui, 'span', 'ph-status ph-status--warn');
    wait.append(h(ui, 'span', 'ph-status__bar', ''), h(ui, 'span', null, t.waitApproval));
    append(top, who, wait);
    const title = h(ui, 'h2', 'ph-pending__title', firstLine(run.prompt, 54) || t.reviewRun);
    const meta = h(ui, 'div', 'ph-metarow');
    meta.append(iconWithText(ui, 'folder', projectLabel(run.projectId)));
    meta.append(h(ui, 'span', 'ph-metarow__dot', ''));
    const workdir = projectLabel(run.projectId) === t.noProjectLabel ? '—' : (harness ? cwdLabel(harness) : (env && env.cwd ? env.cwd : t.cwdProject));
    meta.append(h(ui, 'span', null, `${t.workdir} ${workdir}`));
    meta.append(h(ui, 'span', 'ph-metarow__dot', ''));
    meta.append(h(ui, 'span', null, `${t.timeoutItem} ${timeout}`));
    append(main, top, title, meta);
    const lower = h(ui, 'div', 'ph-pending__lower');
    const prompt = h(ui, 'div', 'ph-promptbox', clip(run.prompt || '', 220) || t.empty);
    append(lower, prompt);
    if (env) {
      lower.append(environmentBlock(ctx, t, env));
    } else {
      const cmd = h(ui, 'div', 'ph-cmdrow');
      cmd.append(h(ui, 'span', 'ph-mono ph-cmdrow__text', `>_ ${clip(command, 84)}`), h(ui, 'span', 'ph-cmdrow__note', t.noShell));
      lower.append(cmd);
    }
    main.append(lower);
    card.append(main);

    const gate = h(ui, 'div', 'ph-gate ph-gate--card');
    const gateBody = h(ui, 'div', 'ph-gate__body');
    gateBody.append(h(ui, 'div', 'ph-kicker ph-kicker--ok', t.gateTitle));
    const facts = h(ui, 'div', 'ph-facts');
    for (const fact of runFacts(t, env, timeout)) {
      const item = h(ui, 'div', 'ph-fact');
      item.append(icon(ui, 'check', 'ph-fact__check'), h(ui, 'span', null, fact));
      facts.append(item);
    }
    gateBody.append(facts);
    const actions = h(ui, 'div', 'ph-gate__actions');
    actions.append(
      iconButton(ctx, 'play', t.approveRun, 'ph-btn ph-btn--primary', () => decideRun(run, true)),
      button(ctx, t.denyRun, 'ph-btn ph-btn--outline', () => decideRun(run, false)),
      h(ui, 'span', 'ph-gate__note', runGateHint(ctx, t, env)),
    );
    append(gate, gateBody, actions);
    card.append(gate);
    return card;
  }

  function openHarnessDetails(harness) {
    const m = showModal(t.harnessDetails, { wide: true });
    m.body.append(h(ui, 'h3', 'ph-modal__heading', harness.label || harness.id));
    const rows = [
      [t.harnessId, harness.id],
      [t.command, harness.command],
      [t.args, (harness.args || []).join(' ') || '—'],
      [t.cwdMode, cwdLabel(harness)],
      [t.timeout, harness.timeoutMs ? `${harness.timeoutMs} ms` : t.defaultTimeout],
      [t.maxOutput, harness.maxOutputBytes ? `${harness.maxOutputBytes} B` : '—'],
      [t.envAllow, (harness.envAllow || []).join(', ') || '—'],
      [t.stdinPrompt, harness.stdinPrompt === false ? t.no : t.yes],
    ];
    const list = h(ui, 'div', 'ph-kvlist');
    for (const [k, v] of rows) {
      const row = h(ui, 'div', 'ph-kvrow');
      row.append(h(ui, 'span', 'ph-kvrow__k', k), h(ui, 'span', 'ph-kvrow__v ph-mono', String(v)));
      list.append(row);
    }
    m.body.append(list, h(ui, 'p', 'ph-hint', t.harnessManageHint));
    m.foot.append(modalActions(ui, button(ctx, t.close, 'ph-btn ph-btn--ghost', () => m.close())));
  }

  function openRunOutput(run) {
    const m = showModal(t.runOutputTitle, { wide: true });
    m.body.append(h(ui, 'div', 'ph-modal__kicker', `${harnessLabel(run.harnessId)} · ${run.id}`));
    const holder = h(ui, 'div', 'ph-stack');
    holder.append(h(ui, 'div', 'ph-placeholder', '…'));
    m.body.append(holder);
    void quiet(ctx, 'output', [run.id], null).then((text) => {
      holder.replaceChildren();
      const pre = h(ui, 'pre', 'ph-pre ph-pre--wrap', text === null || text === undefined || text === '' ? t.noOutput : String(text));
      holder.append(pre);
    });
    m.foot.append(modalActions(ui, button(ctx, t.close, 'ph-btn ph-btn--ghost', () => m.close())));
  }

  async function cancelRun(run) {
    const ok = await confirmAction(ctx, { title: t.cancelRun, body: `${t.cancelRun} ${run.id}?`, danger: true });
    if (!ok) return;
    const res = await call(ctx, t, 'cancel', [run.id]);
    if (res === undefined) return;
    toast(ctx, t.cancelRun, 'plain');
    await load();
  }

  function runRow(run) {
    const active = ['pending-approval', 'running'].includes(run.status);
    const row = h(ui, 'div', 'ph-runrow');
    const txt = h(ui, 'div', 'ph-runrow__text');
    txt.append(h(ui, 'div', 'ph-runrow__title', `${harnessLabel(run.harnessId)} · ${projectLabel(run.projectId)}`));
    const meta = h(ui, 'div', 'ph-runrow__meta');
    meta.append(h(ui, 'span', 'ph-mono', fmtClock(ctx, run.createdAt)));
    const dur = durationText(run);
    if (dur) { meta.append(h(ui, 'span', 'ph-sep', ''), h(ui, 'span', null, dur)); }
    txt.append(meta);
    const right = h(ui, 'div', 'ph-runrow__right');
    // 自我审核档位下这笔运行没有经过人类批准:标出来,和批准过的运行区分。
    if (run.selfReviewed === true) right.append(badge(ui, t.selfReviewTag, 'warn'));
    // 审批被拒与运行中取消都是 cancelled,这里按原因区分显示(复用已有的 denied 文案)。
    const denied = run.status === 'cancelled' && /拒绝/.test(String(run.error || ''));
    right.append(statusBadge(ui, t, 'run', denied ? 'denied' : run.status));
    if (active) right.append(button(ctx, t.cancelRun, 'ph-btn ph-btn--ghost ph-btn--sm', () => cancelRun(run)));
    right.append(button(ctx, t.viewOutput, 'ph-link ph-link--ok', () => openRunOutput(run)));
    append(row, txt, right);
    return row;
  }

  function harnessCard() {
    const card = h(ui, 'section', 'ph-card ph-harness');
    const head = h(ui, 'div', 'ph-card__head');
    const title = h(ui, 'div', 'ph-card__title');
    title.append(h(ui, 'span', null, t.harnesses), h(ui, 'span', 'ph-count', String(state.harnesses.length)));
    head.append(title);
    card.append(head);
    card.append(h(ui, 'p', 'ph-copy ph-card__desc', t.harnessDesc));
    const list = h(ui, 'div', 'ph-harlist');
    if (!state.harnesses.length) list.append(h(ui, 'div', 'ph-placeholder', t.harnessEmpty));
    else for (const harness of state.harnesses) {
      const last = lastRunFor(harness.id);
      const row = h(ui, 'div', 'ph-harrow');
      row.append(h(ui, 'span', 'ph-harrow__mark', '>_'));
      const txt = h(ui, 'div', 'ph-harrow__text');
      const name = h(ui, 'div', 'ph-harrow__name');
      name.append(h(ui, 'span', 'ph-harrow__title', harness.label || harness.id), h(ui, 'span', 'ph-mono ph-harrow__code', harness.command));
      const metaText = `${cwdLabel(harness)} · ${last ? `${t.lastRun} ${statusLabel(t, 'run', last.status)} · ${fmtClock(ctx, last.createdAt)}` : t.noRuns}`;
      txt.append(name, h(ui, 'div', 'ph-harrow__meta', metaText));
      const btn = h(ui, 'button', 'ph-link ph-link--quiet', t.harnessDetails);
      btn.type = 'button';
      btn.addEventListener('click', () => openHarnessDetails(harness));
      append(row, txt, btn);
      list.append(row);
    }
    card.append(list);
    card.append(h(ui, 'div', 'ph-hint', t.harnessManageHint));
    return card;
  }

  function runsCard() {
    const card = h(ui, 'section', 'ph-card ph-runs');
    const head = h(ui, 'div', 'ph-card__head');
    const title = h(ui, 'div', 'ph-card__title');
    title.append(h(ui, 'span', null, t.recentRuns), h(ui, 'span', 'ph-count', String(state.runs.length)));
    head.append(title);
    card.append(head);
    const list = h(ui, 'div', 'ph-runlist');
    if (!state.runs.length) list.append(h(ui, 'div', 'ph-placeholder', L('还没有运行记录。', 'No runs yet.')));
    else for (const run of state.runs) list.append(runRow(run));
    card.append(list);
    const foot = h(ui, 'div', 'ph-runfoot');
    foot.append(h(ui, 'span', null, t.runRetain), h(ui, 'span', null, t.runLogRetain));
    card.append(foot);
    return card;
  }

  function render() {
    panel.replaceChildren();
    const pendingCount = state.pending.length;
    const top = h(ui, 'div', 'ph-topbar ph-topbar--delegate');
    const left = h(ui, 'div', 'ph-sync');
    left.append(h(ui, 'span', `ph-dot ${pendingCount ? 'ph-dot--warn' : 'ph-dot--ok'}`, ''));
    left.append(h(ui, 'span', 'ph-sync__main', pendingCount ? t.pendingCount(pendingCount) : t.noPendingTitle));
    if (pendingCount) left.append(h(ui, 'span', 'ph-sync__sub', t.firstPendingDesc(harnessLabel(state.pending[0].harnessId))));
    const selfReview = state.executionMode === 'self-review';
    const right = h(ui, 'div', 'ph-sync');
    if (selfReview) {
      // 自我审核档位不经过这里批准:不能再写「每次运行都需要你确认」,只标出当前档位。
      right.append(badge(ui, t.selfReviewTag, 'warn'));
    } else {
      right.append(icon(ui, 'lock', 'ph-lockglyph'), h(ui, 'span', 'ph-sync__sub', state.requireApproval ? t.approvalRequired : t.approvalOff));
    }
    append(top, left, right);
    panel.append(top);
    if (selfReview) {
      const banner = h(ui, 'div', 'ph-modebanner');
      banner.append(icon(ui, 'info', 'ph-modebanner__icon'), h(ui, 'span', 'ph-modebanner__text', t.selfReviewBanner));
      panel.append(banner);
    }
    // 静态探测发现不可用的 Harness:先提醒,别等派发时才报错。
    const unavailable = (state.health || []).filter((item) => !item.ok && item.id !== 'cognition');
    if (unavailable.length) {
      const warn = h(ui, 'div', 'ph-modebanner ph-banner--warn');
      warn.append(
        icon(ui, 'info', 'ph-modebanner__icon'),
        h(ui, 'span', 'ph-modebanner__text', L(
          `不可用的 Harness:${unavailable.map((item) => item.id).join('、')}。检查命令与 PATH,或在「设置与安全」里改配置。`,
          `Unavailable harnesses: ${unavailable.map((item) => item.id).join(', ')}. Check the command and PATH.`,
        )),
      );
      panel.append(warn);
    }

    if (!pendingCount) {
      const box = h(ui, 'section', 'ph-pending ph-pending--empty');
      box.append(emptyBox(ui, t.noPendingTitle, t.noPending));
      panel.append(box);
    } else {
      for (const run of state.pending) panel.append(pendingCard(run));
    }

    const cols = h(ui, 'div', 'ph-cols ph-cols--delegate');
    append(cols, harnessCard(), runsCard());
    panel.append(cols);

    const foot = h(ui, 'div', 'ph-panelfoot');
    const footL = h(ui, 'span', 'ph-panelfoot__left');
    footL.append(icon(ui, 'lock'), h(ui, 'span', null, t.footerAudit));
    foot.append(footL, h(ui, 'span', 'ph-panelfoot__right ph-mono', t.defaultLimits));
    panel.append(foot);
  }

  void load();
}


// ---------------------------------------------------------------------------
// 设置与安全
// ---------------------------------------------------------------------------

function mountSettings(ctx) {
  const ui = ctx.ui;
  const zh = /^zh/i.test(String(ctx.language || ''));
  const L = (a, b) => (zh ? a : b);
  const t = makeText(zh);
  const panel = h(ui, 'div', 'ph-panel');
  ctx.root.replaceChildren(panel);

  let state = null;
  let draft = {};
  let auditEvents = [];
  let dirDraft = '';
  let modal = null;

  const closeModal = () => {
    if (!modal) return;
    const m = modal;
    modal = null;
    m.close();
  };
  const showModal = (title, opts) => {
    closeModal();
    const m = openModal(ctx, title, Object.assign({}, opts || {}, { onClose: () => { if (modal === m) modal = null; } }));
    modal = m;
    return m;
  };

  function buildDraft(config) {
    const next = {};
    for (const key of boolKeys(config)) next[key] = !!(config && config[key]);
    for (const key of numberKeys(config)) next[key] = Number(config && config[key] !== undefined ? config[key] : 0) || 0;
    for (const key of ENUM_KEYS) next[key] = enumValue(config, key);
    return next;
  }

  async function load(keepDraft = false) {
    const next = await call(ctx, t, 'state');
    if (!next) return;
    state = {
      managedDirs: Array.isArray(next.managedDirs) ? next.managedDirs : [],
      projects: Array.isArray(next.projects) ? next.projects : [],
      harnesses: Array.isArray(next.harnesses) ? next.harnesses : [],
      config: next.config || {},
      backups: Array.isArray(next.backups) ? next.backups : [],
      trash: Array.isArray(next.trash) ? next.trash : [],
    };
    if (!keepDraft) draft = buildDraft(state.config);
    const events = await quiet(ctx, 'audit', [100], []);
    auditEvents = Array.isArray(events) ? events : [];
    render();
  }

  function cwdLabel(h) { return h && h.cwd === 'managed' ? t.cwdManaged : t.cwdProject; }
  /** 当前是否处于自我审核档位(Agent 自行审核后执行,跳过人类审批门)。 */
  function selfReviewOn() { return state.config?.executionMode === 'self-review'; }
  function latestBackup() { return state.backups.length ? state.backups[state.backups.length - 1] : null; }
  function latestAudit() { return auditEvents.length ? auditEvents[auditEvents.length - 1] : null; }

  function openInfoModal(title, lines) {
    const m = showModal(title);
    const box = h(ui, 'div', 'ph-stack');
    for (const line of lines) box.append(h(ui, 'p', 'ph-copy', line));
    m.body.append(box);
    m.foot.append(modalActions(ui, button(ctx, t.close, 'ph-btn ph-btn--primary', () => m.close())));
  }

  async function addDirectory(raw) {
    const dir = String(raw || '').trim();
    if (!dir) { toast(ctx, t.dirInputHint, 'plain'); return; }
    const res = await call(ctx, t, 'addManagedDir', [dir]);
    if (!res) return;
    dirDraft = '';
    toast(ctx, t.added, 'plain');
    await load();
  }

  /** 落在某个纳管目录下的项目数:主目录或任一附加目录在它之内即计入(按路径段、大小写不敏感)。 */
  function projectsUnder(dir) {
    const base = String(dir || '').toLowerCase().replace(/[\\/]+$/, '');
    if (!base) return 0;
    return state.projects.filter((p) => dirPathsOf(p).some((d) => {
      const child = d.toLowerCase().replace(/[\\/]+$/, '');
      return child === base || (child.startsWith(base) && /^[\\/]/.test(child.slice(base.length)));
    })).length;
  }

  async function removeDirectory(dir) {
    const affected = projectsUnder(dir);
    const body = `${t.confirmRemoveDir(dir)}${affected ? `\n${t.affectedProjects(affected)}` : ''}`;
    const ok = await confirmAction(ctx, { title: t.remove, body, danger: true });
    if (!ok) return;
    const res = await call(ctx, t, 'removeManagedDir', [dir]);
    if (res === undefined) return;
    toast(ctx, t.removed, 'plain');
    await load();
  }

  async function removeHarness(id) {
    const ok = await confirmAction(ctx, { title: t.remove, body: t.confirmRemoveHarness(id), danger: true });
    if (!ok) return;
    const res = await call(ctx, t, 'removeHarness', [id]);
    if (res === undefined) return;
    toast(ctx, t.removed, 'plain');
    await load();
  }

  function openAddHarness() {
    const m = showModal(t.addHarnessTitle, { wide: true });
    const id = textInput(ui, '', t.harnessIdPh);
    const label = textInput(ui, '', t.harnessLabelPh);
    const command = textInput(ui, '', t.commandPh);
    const args = textArea(ui, '', t.harnessArgsPh, 'ph-mono', 3);
    const cwd = selectInput(ui, [{ value: 'project', label: t.cwdProject }, { value: 'managed', label: t.cwdManaged }], 'project', '');
    const timeoutMs = textInput(ui, '0', '0', '', 'number');
    const maxOutputBytes = textInput(ui, '0', '0', '', 'number');
    const envAllow = textInput(ui, '', t.envAllowPh, 'ph-mono');
    const stdinWrap = h(ui, 'label', 'ph-checkline');
    const stdin = h(ui, 'input', 'ph-checkbox');
    stdin.type = 'checkbox';
    stdin.checked = true;
    stdinWrap.append(stdin, h(ui, 'span', null, t.stdinPrompt));
    m.body.append(
      field(ui, t.harnessId, id),
      field(ui, t.harnessLabel, label),
      field(ui, t.command, command),
      field(ui, t.args, args),
      field(ui, t.cwdMode, cwd),
      field(ui, t.timeout, timeoutMs),
      field(ui, t.maxOutput, maxOutputBytes),
      field(ui, t.envAllow, envAllow),
      stdinWrap,
    );
    const submit = async () => {
      const entry = {
        id: id.value.trim(),
        label: label.value.trim() || id.value.trim(),
        command: command.value.trim(),
        args: args.value.split('\n').map((x) => x.trim()).filter(Boolean),
        cwd: cwd.value,
        timeoutMs: Number(timeoutMs.value) || 0,
        maxOutputBytes: Number(maxOutputBytes.value) || 0,
        envAllow: envAllow.value.split(',').map((x) => x.trim()).filter(Boolean),
        stdinPrompt: !!stdin.checked,
      };
      if (!entry.id || !entry.command) { toast(ctx, t.addHarnessTitle, 'plain'); return; }
      const res = await call(ctx, t, 'addHarness', [entry]);
      if (res === undefined) return;
      toast(ctx, t.added, 'plain');
      closeModal();
      await load();
    };
    m.foot.append(modalActions(ui, button(ctx, t.add, 'ph-btn ph-btn--primary', submit), cancelButton(ctx, m, t)));
  }

  /** 自动搜索本机 PATH 上认识的 Agent CLI,一键登记(参数仍需按各自 CLI 补全)。 */
  async function openDiscoverHarness() {
    const found = await call(ctx, t, 'discoverHarnesses', []);
    if (!found) return;
    const m = showModal(L('自动搜索 Harness', 'Discover harnesses'), { wide: true });
    m.body.append(h(ui, 'p', 'ph-copy', L('只检查 PATH 上是否存在这些命令,不执行它们。登记时会带上各自的常见无头参数,请在表单里核对一遍。', 'This only checks whether these commands exist on PATH; nothing is executed. Each entry comes with its usual headless arguments; review them in the form.')));
    if (!found.length) {
      m.body.append(h(ui, 'div', 'ph-placeholder', L('PATH 上没有找到已知的 Agent CLI,或它们已经登记过了。', 'No known agent CLI found on PATH, or they are already registered.')));
    }
    for (const item of found) {
      const row = h(ui, 'div', 'ph-listrow');
      const txt = h(ui, 'div', 'ph-listrow__text');
      txt.append(h(ui, 'div', 'ph-listrow__title', `${item.label} · ${item.command}`), h(ui, 'div', 'ph-listrow__meta ph-mono', item.resolved));
      row.append(txt, button(ctx, t.add, 'ph-btn ph-btn--outline ph-btn--sm', async () => {
        const entry = { id: item.id, label: item.label, command: item.command, args: item.args || [], cwd: 'project', timeoutMs: 0, maxOutputBytes: 0, envAllow: [], stdinPrompt: item.stdinPrompt !== false };
        const res = await call(ctx, t, 'addHarness', [entry]);
        if (res === undefined) return;
        toast(ctx, t.added, 'plain');
        m.close();
        await load();
      }));
      m.body.append(row);
    }
    m.foot.append(modalActions(ui, cancelButton(ctx, m, t)));
  }

  function openBackupsModal() {
    const m = showModal(t.backupModalTitle, { wide: true });
    const list = h(ui, 'div', 'ph-list');
    if (!state.backups.length) list.append(h(ui, 'div', 'ph-placeholder', t.noBackups));
    else for (const b of [...state.backups].reverse()) {
      const row = h(ui, 'div', 'ph-listrow');
      const txt = h(ui, 'div', 'ph-listrow__text');
      txt.append(h(ui, 'div', 'ph-listrow__title ph-mono', b.originalPath), h(ui, 'div', 'ph-listrow__meta', fmtClock(ctx, b.ts)));
      const restore = async () => {
        const ok = await confirmAction(ctx, { title: t.restore, body: t.confirmRestore, danger: true });
        if (!ok) return;
        const res = await call(ctx, t, 'restoreBackup', [b.id]);
        if (res !== undefined) toast(ctx, t.restore, 'plain');
        m.close();
        await load(true);
      };
      row.append(txt, button(ctx, t.restore, 'ph-btn ph-btn--outline ph-btn--sm', restore));
      list.append(row);
    }
    m.body.append(list);
    m.foot.append(modalActions(ui, button(ctx, t.close, 'ph-btn ph-btn--ghost', () => m.close())));
  }

  function openTrashModal() {
    const m = showModal(t.trashModalTitle, { wide: true });
    const list = h(ui, 'div', 'ph-list');
    if (!state.trash.length) list.append(h(ui, 'div', 'ph-placeholder', t.noTrash));
    else for (const item of [...state.trash].reverse()) {
      const row = h(ui, 'div', 'ph-listrow');
      const txt = h(ui, 'div', 'ph-listrow__text');
      txt.append(h(ui, 'div', 'ph-listrow__title ph-mono', item.originalPath), h(ui, 'div', 'ph-listrow__meta', `${fmtClock(ctx, item.ts)}${item.reason ? ` · ${item.reason}` : ''}`));
      const restore = async () => {
        const res = await call(ctx, t, 'restoreTrash', [item.id]);
        if (res !== undefined) toast(ctx, t.restore, 'plain');
        m.close();
        await load(true);
      };
      row.append(txt, button(ctx, item.cleanupPending ? t.retryCleanup : t.restore, 'ph-btn ph-btn--outline ph-btn--sm', restore));
      list.append(row);
    }
    m.body.append(list);
    const purge = async () => {
      const ok = await confirmAction(ctx, { title: t.purge, body: t.purgeConfirm, danger: true });
      if (!ok) return;
      const res = await call(ctx, t, 'purgeTrash');
      if (res !== undefined) toast(ctx, t.removed, 'plain');
      m.close();
      await load(true);
    };
    m.foot.append(modalActions(ui, button(ctx, t.purge, 'ph-btn ph-btn--danger', purge), button(ctx, t.close, 'ph-btn ph-btn--ghost', () => m.close())));
  }

  function openAuditModal() {
    const m = showModal(t.activityModalTitle, { wide: true });
    const list = h(ui, 'div', 'ph-list');
    list.append(h(ui, 'div', 'ph-placeholder', '…'));
    m.body.append(list);
    void quiet(ctx, 'audit', [100], []).then((events) => {
      list.replaceChildren();
      const items = Array.isArray(events) ? events : [];
      if (!items.length) list.append(h(ui, 'div', 'ph-placeholder', t.auditEmpty));
      else for (const e of items) list.append(auditRow(ctx, t, e, true));
    });
    m.foot.append(modalActions(ui, button(ctx, t.close, 'ph-btn ph-btn--ghost', () => m.close())));
  }

  function dirCard() {
    const card = h(ui, 'section', 'ph-card ph-dirs');
    const head = h(ui, 'div', 'ph-card__head');
    const title = h(ui, 'div', 'ph-card__title');
    title.append(h(ui, 'span', null, t.managedDirs), h(ui, 'span', 'ph-count', String(state.managedDirs.length)));
    const hint = h(ui, 'span', 'ph-card__tag', t.pathFence);
    append(head, title, hint);
    card.append(head, h(ui, 'p', 'ph-copy ph-card__desc', t.dirsDesc));
    const list = h(ui, 'div', 'ph-dirlist');
    for (const dir of state.managedDirs) {
      const count = projectsUnder(dir);
      const row = h(ui, 'div', 'ph-dirrow');
      row.append(folderIcon(ui));
      const txt = h(ui, 'div', 'ph-dirrow__text');
      txt.append(h(ui, 'div', 'ph-mono ph-dirrow__path', dir), h(ui, 'div', 'ph-dirrow__meta', t.dirMeta(count)));
      row.append(txt, button(ctx, t.remove, 'ph-link ph-link--quiet', () => removeDirectory(dir)));
      list.append(row);
    }
    if (!state.managedDirs.length) list.append(h(ui, 'div', 'ph-placeholder', L('还没有纳管目录。', 'No managed folders yet.')));
    card.append(list);
    const add = h(ui, 'div', 'ph-adddir');
    const inputWrap = h(ui, 'div', 'ph-inputwrap ph-grow');
    inputWrap.append(icon(ui, 'folder', 'ph-inputwrap__icon'));
    const input = textInput(ui, dirDraft, t.dirNewPh, 'ph-input--bare ph-mono');
    input.addEventListener('input', () => { dirDraft = input.value; });
    inputWrap.append(input);
    const choose = button(ctx, t.pickDir, 'ph-btn ph-btn--outline', async () => {
      try {
        const picked = await ctx.pickPath({ kind: 'directory' });
        if (picked) { input.value = picked; dirDraft = picked; }
      } catch (error) {
        toast(ctx, `${t.failed}: ${message(error)}`, 'bad');
      }
    });
    const addBtn = button(ctx, t.addDirShort, 'ph-btn ph-btn--primary', async () => { await addDirectory(input.value); });
    append(add, inputWrap, choose, addBtn);
    card.append(add);
    card.append(h(ui, 'div', 'ph-hint', t.dirInputHint));
    return card;
  }

  function harnessCard() {
    const card = h(ui, 'section', 'ph-card ph-harness-settings');
    const head = h(ui, 'div', 'ph-card__head');
    const title = h(ui, 'div', 'ph-card__title');
    title.append(h(ui, 'span', null, t.harnessEditor), h(ui, 'span', 'ph-count', String(state.harnesses.length)));
    head.append(title);
    card.append(head, h(ui, 'p', 'ph-copy ph-card__desc', t.harnessDesc2));
    const list = h(ui, 'div', 'ph-harlist');
    if (!state.harnesses.length) list.append(h(ui, 'div', 'ph-placeholder', t.harnessEmpty));
    else for (const hItem of state.harnesses) {
      const row = h(ui, 'div', 'ph-harrow');
      row.append(h(ui, 'span', 'ph-harrow__mark', '>_'));
      const txt = h(ui, 'div', 'ph-harrow__text');
      const name = h(ui, 'div', 'ph-harrow__name');
      name.append(h(ui, 'span', 'ph-harrow__title', hItem.label || hItem.id), h(ui, 'span', 'ph-mono ph-harrow__code', hItem.command));
      const meta = `${t.cwdMode} ${cwdLabel(hItem)}${hItem.envAllow && hItem.envAllow.length ? ` · ENV ${hItem.envAllow.join(', ')}` : ''}`;
      txt.append(name, h(ui, 'div', 'ph-harrow__meta', meta));
      row.append(txt, button(ctx, t.harnessRemove, 'ph-link ph-link--quiet', () => removeHarness(hItem.id)));
      list.append(row);
    }
    card.append(list);
    card.append(iconButton(ctx, 'plus', t.addHarnessTitle, 'ph-btn ph-btn--outline ph-btn--block', openAddHarness));
    card.append(button(ctx, L('自动搜索本机的 Agent CLI', 'Search this machine for agent CLIs'), 'ph-btn ph-btn--ghost ph-btn--block', () => void openDiscoverHarness()));
    card.append(h(ui, 'div', 'ph-hint', selfReviewOn() ? t.harnessHintSelfReview : L('外部运行默认需要你批准，且随时可以取消。', 'External runs need your approval by default and can be cancelled.')));
    return card;
  }

  function switchControl(key) {
    const sw = h(ui, 'button', `ph-switch ${draft[key] ? 'is-on' : ''}`.trim());
    sw.type = 'button';
    sw.append(h(ui, 'span', 'ph-switch__knob', ''));
    sw.addEventListener('click', () => {
      draft[key] = !draft[key];
      sw.className = `ph-switch ${draft[key] ? 'is-on' : ''}`.trim();
    });
    return sw;
  }

  function configRow(key) {
    const isEnum = ENUM_KEYS.has(key);
    const row = h(ui, 'div', `ph-configrow ${isEnum ? 'ph-configrow--enum' : ''}`.trim());
    const txt = h(ui, 'div', 'ph-configrow__text');
    const label = h(ui, 'div', 'ph-configrow__label');
    // 枚举项只在选到会降低安全性的取值时才亮琥珀点、展开警示;默认档不吓人。
    const risky = (value) => !!(RISKY_VALUES[key] && RISKY_VALUES[key].has(value));
    const warnMark = isEnum ? h(ui, 'span', 'ph-warnmark', '') : null;
    if (warnMark) {
      warnMark.hidden = !risky(draft[key]);
      label.append(warnMark);
    } else if (WARN_KEYS.has(key)) {
      label.append(h(ui, 'span', 'ph-warnmark', ''));
    }
    label.append(h(ui, 'span', null, t.configLabels[key]));
    txt.append(label, h(ui, 'div', 'ph-configrow__hint', t.configHints[key]));
    row.append(txt);
    if (isEnum) {
      const warnRow = h(ui, 'div', 'ph-configrow__warn');
      warnRow.append(icon(ui, 'info'), h(ui, 'span', null, t.modeWarning));
      warnRow.hidden = !risky(draft[key]);
      const options = (t.configOptions && t.configOptions[key]) || [];
      row.append(selectInput(ui, options, draft[key], 'ph-select--sm', (value) => {
        draft[key] = value;
        warnMark.hidden = !risky(value);
        warnRow.hidden = !risky(value);
      }), warnRow);
    } else if (typeof draft[key] === 'boolean') {
      row.append(switchControl(key));
    } else {
      const wrap = h(ui, 'div', 'ph-numcontrol');
      const input = textInput(ui, String(draft[key] ?? 0), '', 'ph-input--num', 'number');
      input.addEventListener('input', () => { draft[key] = Number(input.value) || 0; });
      wrap.append(input, h(ui, 'span', 'ph-numcontrol__unit', t.configUnits[key] || ''));
      row.append(wrap);
    }
    return row;
  }

  async function saveSafety() {
    const values = {};
    for (const key of boolKeys(draft)) values[`worlds.project-hub.${key}`] = !!draft[key];
    for (const key of numberKeys(draft)) values[`worlds.project-hub.${key}`] = Number(draft[key]) || 0;
    for (const key of ENUM_KEYS) if (typeof draft[key] === 'string') values[`worlds.project-hub.${key}`] = draft[key];
    try {
      await ctx.setConfig('world:project-hub', values);
      toast(ctx, t.saved, 'plain');
      await load();
    } catch (error) {
      toast(ctx, `${t.failed}: ${message(error)}`, 'bad');
    }
  }

  function safetySection() {
    const wrap = h(ui, 'section', 'ph-safety');
    const head = h(ui, 'div', 'ph-sechead ph-sechead--safety');
    const left = h(ui, 'div', 'ph-sechead__left ph-sechead__left--col');
    left.append(h(ui, 'span', 'ph-h3', t.safety), h(ui, 'span', 'ph-sechead__sub', t.safetyDesc));
    const right = h(ui, 'div', 'ph-safety__actions');
    const legend = h(ui, 'span', 'ph-legend');
    legend.append(h(ui, 'span', 'ph-warnmark', ''), h(ui, 'span', null, t.riskLegend));
    right.append(legend, iconButton(ctx, 'check', t.saveSafety, 'ph-btn ph-btn--primary', saveSafety));
    append(head, left, right);
    wrap.append(head);
    const leftKeys = ['docWatchEnabled', 'docWatchIntervalSec', 'maxFileBytes', 'maxWritesPerMinute', 'auditRetentionDays'];
    const rightKeys = ['allowOverwrite', 'allowSoftDelete', 'harnessRequireApproval', 'executionMode', 'harnessTimeoutMs', 'harnessMaxOutputBytes'];
    const grid = h(ui, 'div', 'ph-configgrid');
    const colA = h(ui, 'div', 'ph-configcol');
    const colB = h(ui, 'div', 'ph-configcol');
    for (const key of leftKeys) colA.append(configRow(key));
    for (const key of rightKeys) colB.append(configRow(key));
    append(grid, colA, colB);
    wrap.append(grid);
    return wrap;
  }

  function dataSection() {
    const sec = h(ui, 'section', 'ph-data');
    const cols = h(ui, 'div', 'ph-datagrid');
    const b = latestBackup();
    const a = latestAudit();
    const defs = [
      { key: 'backups', label: t.backups, count: String(state.backups.length), countRaw: state.backups.length, meta: b ? `${t.latestBackup} ${b.originalPath} · ${fmtClock(ctx, b.ts)}` : t.noBackups, action: t.viewBackup, run: openBackupsModal },
      { key: 'trash', label: t.trash, count: String(state.trash.length), countRaw: state.trash.length, meta: state.trash.length ? L('可从回收站恢复', 'Can be restored from trash') : t.noTrash, action: t.openTrash, run: openTrashModal },
      { key: 'audit', label: t.audit, count: String(auditEvents.length), countRaw: auditEvents.length, meta: a ? `${t.latestAudit} ${fmtClock(ctx, a.ts)} · ${t.auditRetain(state.config?.auditRetentionDays ?? 30)}` : t.auditEmpty, action: t.viewAudit, run: openAuditModal },
    ];
    for (const d of defs) {
      const col = h(ui, 'div', 'ph-datacol');
      const top = h(ui, 'div', 'ph-datacol__top');
      const tl = h(ui, 'div', 'ph-datacol__title');
      tl.append(h(ui, 'span', 'ph-datacol__label', d.label), h(ui, 'span', 'ph-datacol__count', d.count));
      top.append(tl, linkButton(ui, d.action, d.run));
      col.append(top, h(ui, 'div', 'ph-datacol__meta', d.meta));
      cols.append(col);
    }
    sec.append(cols);
    return sec;
  }

  function experienceSection() {
    const sec = h(ui, 'section', 'ph-safety');
    sec.append(h(ui, 'h3', null, L('经验卡', 'Experience cards')));
    sec.append(h(ui, 'p', 'ph-note', L('AI 只能提议;启用与删除由你决定。启用的卡会按需注入工具回执,不常驻提示词。', 'The AI can only propose; enabling and deleting are yours. Enabled cards are injected into tool receipts on demand, never into the prompt.')));
    const list = h(ui, 'div', 'ph-list');
    sec.append(list);
    void quiet(ctx, 'experienceList', [], []).then((cards) => {
      list.replaceChildren();
      if (!Array.isArray(cards) || !cards.length) {
        list.append(h(ui, 'div', 'ph-placeholder', L('还没有经验卡。', 'No experience cards yet.')));
        return;
      }
      for (const card of cards) {
        const row = h(ui, 'div', 'ph-listrow');
        const txt = h(ui, 'div', 'ph-listrow__text');
        txt.append(
          h(ui, 'div', 'ph-listrow__title', card.title),
          h(ui, 'div', 'ph-listrow__meta', `${L('有用', 'helpful')} ${card.helpful} / ${L('误导', 'harmful')} ${card.harmful}${card.suggestRetire ? L(' · 建议退役', ' · consider retiring') : ''} · ${card.scope === 'global' ? L('全局', 'global') : card.scope} · ${card.whenToUse}`),
          h(ui, 'div', 'ph-listrow__meta ph-mono', `id: ${card.id}`),
        );
        const copyId = button(ctx, L('复制 ID', 'Copy ID'), 'ph-btn ph-btn--ghost ph-btn--sm', () => {
          const write = navigator.clipboard && navigator.clipboard.writeText ? navigator.clipboard.writeText(card.id) : Promise.reject(new Error('no clipboard'));
          write.then(
            () => ui.toast(L('已复制卡片 ID', 'Card ID copied'), 'ok'),
            () => ui.toast(L(`复制失败,ID 是 ${card.id}`, `Copy failed; the ID is ${card.id}`), 'bad'),
          );
        });
        const toggle = button(ctx, card.enabled ? L('停用', 'Disable') : L('启用', 'Enable'), 'ph-btn ph-btn--outline ph-btn--sm', async () => {
          await call(ctx, t, 'experienceEnable', [card.id, !card.enabled]);
          render();
        });
        const del = button(ctx, L('删除', 'Delete'), 'ph-btn ph-btn--danger ph-btn--sm', async () => {
          const ok = await confirmAction(ctx, { title: L('删除经验卡', 'Delete card'), body: card.title, danger: true });
          if (!ok) return;
          await call(ctx, t, 'experienceRemove', [card.id]);
          render();
        });
        const evaluate = button(ctx, L('评估', 'Evaluate'), 'ph-btn ph-btn--outline ph-btn--sm', async () => {
          const report = await call(ctx, t, 'evalRun', [card.id]);
          if (report === undefined) return;
          ui.toast(report.passed ? L('评估通过', 'Evaluation passed') : `${L('评估未通过', 'Evaluation failed')}: ${report.reason}`, report.passed ? 'ok' : 'bad');
          render();
        });
        row.append(txt, badge(ui, card.enabled ? L('已启用', 'Enabled') : L('待审', 'Proposed'), card.enabled ? 'on' : 'plain'), copyId, toggle, evaluate, del);
        list.append(row);
      }
      // 评估用例按卡片标题 + 作用域多选,提交的仍是卡片 ID;同名卡能按项目区分。
      const cardOptionLabel = (card) => `${card.title} · ${card.scope === 'global' ? L('全局', 'global') : card.scope}`;
      const multiSelect = (label) => {
        const select = h(ui, 'select', 'ph-select');
        select.multiple = true;
        select.size = Math.min(Math.max(cards.length, 2), 5);
        select.setAttribute('aria-label', label);
        for (const card of cards) {
          const option = h(ui, 'option', null, cardOptionLabel(card));
          option.value = card.id;
          select.append(option);
        }
        return select;
      };
      const picked = (select) => [...select.selectedOptions].map((option) => option.value);
      const scenarioInput = textInput(ui, '', L('场景描述', 'Scenario'));
      const codeInput = textInput(ui, '', L('错误码或工具名', 'Error code or tool name'));
      const expectSelect = multiSelect(L('必须注入的卡', 'Cards that must be injected'));
      const forbidSelect = multiSelect(L('禁止注入的卡', 'Cards that must not be injected'));
      const expectWrap = h(ui, 'div', 'ph-field');
      expectWrap.append(h(ui, 'div', 'ph-field__label', L('必须注入的卡(按住 Ctrl 可多选)', 'Must be injected (Ctrl for multi-select)')), expectSelect);
      const forbidWrap = h(ui, 'div', 'ph-field');
      forbidWrap.append(h(ui, 'div', 'ph-field__label', L('禁止注入的卡(按住 Ctrl 可多选)', 'Must not be injected (Ctrl for multi-select)')), forbidSelect);
      const form = h(ui, 'div', 'ph-evalform');
      form.append(
        field(ui, L('场景描述（可选）', 'Scenario (optional)'), scenarioInput),
        field(ui, L('错误码或工具名（可选）', 'Error code or tool name (optional)'), codeInput),
        expectWrap,
        forbidWrap,
        button(ctx, L('添加用例', 'Add case'), 'ph-btn ph-btn--outline ph-btn--sm', async () => {
          const expectIds = picked(expectSelect);
          const forbidIds = picked(forbidSelect);
          // 卡片可能已在别处被删掉:提交前再取一次清单，原选择失效就提示，不替换成另一张同名卡。
          const fresh = await quiet(ctx, 'experienceList', [], []);
          const alive = new Set(Array.isArray(fresh) ? fresh.map((item) => item.id) : []);
          const stale = [...expectIds, ...forbidIds].filter((id) => !alive.has(id));
          if (stale.length) {
            ui.toast(L(`原选择已失效(卡片不存在):${stale.join('、')}`, `Selection no longer valid: ${stale.join(', ')}`), 'bad');
            render();
            return;
          }
          const res = await call(ctx, t, 'evalCaseAdd', [
            { text: scenarioInput.value.trim(), code: codeInput.value.trim(), expect: expectIds, forbid: forbidIds },
          ]);
          if (res !== undefined) {
            ui.toast(L('已添加', 'Added'), 'ok');
            render();
          }
        }),
      );
      list.append(form);
    });
    return sec;
  }

  function render() {
    panel.replaceChildren();
    // 自我审核档位下 Agent 能启动外部命令,「AI 只能读写纳管目录」不再成立:横幅换成如实的警示。
    const selfReview = selfReviewOn();
    const banner = h(ui, 'div', `ph-banner ${selfReview ? 'ph-banner--warn' : ''}`.trim());
    const bl = h(ui, 'div', 'ph-banner__left');
    const bannerIcon = h(ui, 'span', 'ph-banner__icon');
    bannerIcon.append(icon(ui, selfReview ? 'info' : 'check'));
    bl.append(bannerIcon);
    const bt = h(ui, 'div', 'ph-banner__text');
    bt.append(
      h(ui, 'span', 'ph-banner__title', selfReview ? t.selfReviewOn : t.securityOn),
      h(ui, 'span', 'ph-banner__desc', selfReview ? t.selfReviewBannerDesc : t.securityDesc),
    );
    bl.append(bt);
    banner.append(bl, h(ui, 'span', 'ph-banner__summary', t.settingsSummary(state.managedDirs.length, state.harnesses.length)));
    panel.append(banner);

    const cols = h(ui, 'div', 'ph-cols ph-cols--settings');
    append(cols, dirCard(), harnessCard());
    panel.append(cols);
    panel.append(safetySection());
    panel.append(experienceSection());
    panel.append(dataSection());

    const foot = h(ui, 'div', 'ph-panelfoot');
    const footL = h(ui, 'span', 'ph-panelfoot__left');
    footL.append(icon(ui, 'lock'), h(ui, 'span', null, t.footerLock));
    foot.append(footL, h(ui, 'span', 'ph-panelfoot__right ph-mono', t.configPath));
    panel.append(foot);
  }

  void load();
}

// ---------------------------------------------------------------------------
// 蓝图面板:每项目一张节点图。执行在服务端(src/core/blueprint.ts),这里只做编辑与展示。
// ---------------------------------------------------------------------------

const BP_SVG = 'http://www.w3.org/2000/svg';
const BP_KINDS = ['start', 'text', 'document', 'analysis', 'task', 'proposal', 'harness', 'gate', 'skill', 'assemble', 'module', 'output'];
const BP_NODE_W = 168;
const BP_PORT_Y = 28;

/**
 * 读 zip(存储与 deflate 两种压缩):技能包就是 zip。
 * 有上限(条目数、单条、总量),防 zip 炸弹;只返回文本条目,不落盘。
 */
async function bpReadZip(buffer) {
  const view = new DataView(buffer);
  const bytes = new Uint8Array(buffer);
  const MAX_ENTRIES = 2000;
  const MAX_ENTRY = 1024 * 1024;
  const MAX_TOTAL = 20 * 1024 * 1024;
  let eocd = -1;
  for (let i = view.byteLength - 22; i >= Math.max(0, view.byteLength - 65558); i -= 1) {
    if (view.getUint32(i, true) === 0x06054b50) { eocd = i; break; }
  }
  if (eocd < 0) throw new Error('不是有效的 zip 文件');
  const count = view.getUint16(eocd + 10, true);
  const cdOffset = view.getUint32(eocd + 16, true);
  if (count > MAX_ENTRIES) throw new Error(`zip 条目太多(上限 ${MAX_ENTRIES})`);
  const decoder = new TextDecoder();
  const entries = [];
  let total = 0;
  let offset = cdOffset;
  for (let i = 0; i < count; i += 1) {
    if (view.getUint32(offset, true) !== 0x02014b50) throw new Error('zip 目录损坏');
    const method = view.getUint16(offset + 10, true);
    const compressed = view.getUint32(offset + 20, true);
    const uncompressed = view.getUint32(offset + 24, true);
    const nameLen = view.getUint16(offset + 28, true);
    const extraLen = view.getUint16(offset + 30, true);
    const commentLen = view.getUint16(offset + 32, true);
    const localOffset = view.getUint32(offset + 42, true);
    const name = decoder.decode(bytes.subarray(offset + 46, offset + 46 + nameLen));
    offset += 46 + nameLen + extraLen + commentLen;
    if (name.endsWith('/') || uncompressed > MAX_ENTRY) continue;
    total += uncompressed;
    if (total > MAX_TOTAL) throw new Error('zip 解压后过大');
    if (view.getUint32(localOffset, true) !== 0x04034b50) throw new Error('zip 条目损坏');
    const localNameLen = view.getUint16(localOffset + 26, true);
    const localExtraLen = view.getUint16(localOffset + 28, true);
    const dataStart = localOffset + 30 + localNameLen + localExtraLen;
    const raw = bytes.subarray(dataStart, dataStart + compressed);
    let text;
    if (method === 0) text = decoder.decode(raw);
    else if (method === 8) {
      if (typeof DecompressionStream === 'undefined') throw new Error('当前浏览器不支持解压 deflate');
      const stream = new Blob([raw]).stream().pipeThrough(new DecompressionStream('deflate-raw'));
      text = await new Response(stream).text();
    } else continue;
    entries.push({ name, text });
  }
  return entries;
}

/** 解析 md 顶部的 --- 元数据块,只取简单键值。 */
function bpFrontmatter(text) {
  const out = {};
  const block = /^---\r?\n([\s\S]*?)\r?\n---/.exec(String(text || ''));
  if (!block) return out;
  for (const line of block[1].split(/\r?\n/)) {
    const found = /^([A-Za-z_-]+):\s*(.*)$/.exec(line);
    if (found) out[found[1]] = found[2].replace(/^["']|["']$/g, '').trim();
  }
  return out;
}

/**
 * 把 zip 内容认成模块:
 * - 有 blueprint-pack.json 就按它声明({ name, modules: [{ name, category, text }] });
 * - 否则每个 SKILL.md(名字取目录或 frontmatter 的 name)与 agents/*.md 各成一个模块。
 * 正文截断到 4000 字,模块数在导入处另设上限。
 */
/** 清单声明的模块:清单不合法就直接报错，不静默退回自动发现。 */
function bpParseManifest(manifest, packName) {
  let data;
  try { data = JSON.parse(manifest.text); } catch { throw new Error('blueprint-pack.json 不是合法的 JSON'); }
  if (!data || data.schema !== 'project-hub/blueprint-pack@1') throw new Error('blueprint-pack.json 的 schema 必须是 project-hub/blueprint-pack@1');
  const pack = String(data.name || packName).slice(0, 120);
  const list = Array.isArray(data.modules) ? data.modules : [];
  if (!list.length) throw new Error('blueprint-pack.json 没有声明任何模块');
  if (list.length > 400) throw new Error('blueprint-pack.json 的模块超过 400 个');
  const seen = new Set();
  return list.map((item, index) => {
    if (!item || typeof item.name !== 'string' || !item.name.trim()) throw new Error(`modules[${index}] 缺少 name`);
    const name = item.name.trim().slice(0, 120);
    if (seen.has(name)) throw new Error(`模块名重复:${name}`);
    seen.add(name);
    const params = Array.isArray(item.params) ? item.params.filter((param) => typeof param === 'string') : [];
    const text = String(item.text || '').slice(0, 4000);
    for (const param of params) if (!text.includes(`{{${param}}}`)) throw new Error(`模块 ${name}: 正文没有用到 {{${param}}}`);
    return { name, category: String(item.category || '导入').slice(0, 64), text, params, version: params.length ? 'v2' : 'v1', pack };
  });
}

/** 自动发现:每个 SKILL.md 与 agents/*.md 各成一个模块。 */
function bpParseMarkdowns(entries, packName) {
  const modules = [];
  for (const entry of entries) {
    if (!/\.md$/i.test(entry.name)) continue;
    const parts = entry.name.split('/').filter(Boolean);
    const base = parts[parts.length - 1] || '';
    const isSkill = base.toLowerCase() === 'skill.md';
    const isAgent = parts.includes('agents');
    if (!isSkill && !isAgent) continue;
    const meta = bpFrontmatter(entry.text);
    const fallback = isSkill ? parts[parts.length - 2] : base.replace(/\.md$/i, '');
    const name = String(meta.name || fallback || '未命名').slice(0, 120);
    const category = isAgent ? '角色人设' : meta.category ? String(meta.category) : '技能';
    modules.push({ name, category: category.slice(0, 64), text: String(entry.text).slice(0, 4000), pack: packName });
  }
  return modules;
}

function bpParsePack(entries, packName) {
  const manifest = entries.find((entry) => /(^|\/)blueprint-pack\.json$/.test(entry.name));
  return manifest ? bpParseManifest(manifest, packName) : bpParseMarkdowns(entries, packName);
}

function mountBlueprint(ctx) {
  const ui = ctx.ui;
  const zh = /^zh/i.test(String(ctx.language || ''));
  const L = (a, b) => (zh ? a : b);
  const t = makeText(zh);
  const doc = ctx.root.ownerDocument;
  const panel = h(ui, 'div', 'ph-panel ph-bp');
  ctx.root.replaceChildren(panel);
  const closestOf = (target, sel) => (target && target.closest ? target.closest(sel) : null);

  const kindLabel = (kind) => ({
    start: L('开始', 'Start'),
    text: L('文本', 'Text'),
    document: L('文档', 'Document'),
    analysis: L('AI 分析', 'AI analysis'),
    task: L('任务', 'Task'),
    proposal: L('提案', 'Proposal'),
    harness: L('Harness', 'Harness'),
    gate: L('人类审批', 'Human approval'),
    skill: L('技能', 'Skill'),
    assemble: L('拼接提示词', 'Assemble prompt'),
    module: L('模块', 'Module'),
    output: L('输出', 'Output'),
  })[kind] || kind;
  const statusLabel = (value) => ({
    running: L('运行中', 'running'),
    waiting: L('等待批准', 'waiting'),
    failed: L('失败', 'failed'),
    cancelled: L('已取消', 'cancelled'),
    succeeded: L('成功', 'succeeded'),
    interrupted: L('已中断', 'interrupted'),
  })[value] || String(value || '');

  let projects = [];
  let projectId = '';
  let graph = { revision: 0, nodes: [], edges: [] };
  let choices = { proposals: [], harnesses: [] };
  let status = null;
  let history = [];
  let selected = null;
  let dirty = false;
  let seq = 0;
  let view = { x: 16, y: 16, k: 0.9 };
  let drag = null;
  let pan = null;
  let linking = null;
  let tempPath = null;
  let hoverPort = null;
  let waypoint = null;
  let pollTimer = null;
  const nodeEls = new Map();
  const edgeEls = new Map();
  const edgeIndex = new Map();

  const byId = (id) => graph.nodes.find((node) => node.id === id);
  const edgeKey = (edge) => `${edge.from}->${edge.to}`;

  // ---- 骨架 ----
  const bar = h(ui, 'div', 'ph-bp__bar');
  const projectSelect = selectInput(ui, [], '', 'ph-select--sm', () => { void onProjectChange(); });
  projectSelect.setAttribute('aria-label', L('项目', 'Project'));
  const kindSelect = selectInput(ui, BP_KINDS.map((kind) => ({ value: kind, label: kindLabel(kind) })), 'text', 'ph-select--sm', null);
  kindSelect.setAttribute('aria-label', L('要添加的节点类型', 'Node kind to add'));
  const saveBtn = button(ctx, L('保存', 'Save'), 'ph-btn ph-btn--primary ph-btn--sm', () => void saveGraph());
  const validateBtn = button(ctx, L('校验', 'Validate'), 'ph-btn ph-btn--outline ph-btn--sm', () => void validateGraph());
  const runBtn = button(ctx, L('运行', 'Run'), 'ph-btn ph-btn--primary ph-btn--sm', () => void runGraph());
  const stopBtn = button(ctx, L('停止', 'Stop'), 'ph-btn ph-btn--outline ph-btn--sm', () => void cancelRun());
  stopBtn.disabled = true;
  const statsEl = h(ui, 'span', 'ph-bp__stats');
  bar.append(
    projectSelect,
    kindSelect,
    button(ctx, L('添加节点', 'Add node'), 'ph-btn ph-btn--outline ph-btn--sm', () => {
      const rect = canvas.getBoundingClientRect();
      const point = toWorld(rect.left + canvas.clientWidth / 2, rect.top + canvas.clientHeight / 2);
      addNodeAt(kindSelect.value, point.x, point.y);
    }),
    saveBtn,
    validateBtn,
    runBtn,
    stopBtn,
    button(ctx, L('自动布局', 'Auto layout'), 'ph-btn ph-btn--outline ph-btn--sm', () => autoLayout()),
    button(ctx, L('从路线生成', 'From route'), 'ph-btn ph-btn--outline ph-btn--sm', () => void loadFromRoute()),
    button(ctx, L('刷新', 'Refresh'), 'ph-btn ph-btn--ghost ph-btn--sm', () => void onProjectChange()),
    statsEl,
  );

  const body = h(ui, 'div', 'ph-bp__body');
  const canvas = h(ui, 'div', 'ph-bp__canvas');
  const svg = doc.createElementNS(BP_SVG, 'svg');
  svg.setAttribute('class', 'ph-bp__edges');
  const edgeLayer = doc.createElementNS(BP_SVG, 'g');
  svg.append(edgeLayer);
  const nodeLayer = h(ui, 'div', 'ph-bp__nodes');
  const hint = h(ui, 'div', 'ph-bp__hint', L('拖动空白平移 · 滚轮缩放 · 从端口拖线 · Delete 删除 · 双击空白添加。运行需要:至少一个输出节点;没有上游的节点就是起点;不能有环。', 'Drag to pan · wheel to zoom · drag from ports · Delete to remove · double-click to add. To run: at least one output node; any node without upstream starts; no cycles.'));
  canvas.append(svg, nodeLayer, hint);
  const side = h(ui, 'aside', 'ph-bp__side');
  side.setAttribute('aria-label', L('属性面板', 'Properties'));
  body.append(canvas, side);
  const strip = h(ui, 'div', 'ph-bp__strip');
  panel.append(bar, body, strip);

  // ---- 数据 ----
  function syncSeq() {
    for (const node of graph.nodes) {
      const found = /^n(\d+)$/.exec(String(node.id));
      if (found) seq = Math.max(seq, Number(found[1]));
    }
  }

  function nextId() {
    let id;
    do { id = `n${++seq}`; } while (byId(id));
    return id;
  }

  async function invoke(method, ...args) {
    if (!projectId) {
      toast(ctx, L('先选择一个项目', 'Pick a project first'), 'plain');
      return undefined;
    }
    return call(ctx, t, method, [projectId, ...args]);
  }

  async function loadProjects() {
    projects = (await call(ctx, t, 'list', [])) || [];
    projectSelect.replaceChildren(...projects.map((project) => {
      const option = h(ui, 'option', null, project.name);
      option.value = project.id;
      return option;
    }));
    if (!projects.some((project) => project.id === projectId)) projectId = projects[0] ? projects[0].id : '';
    projectSelect.value = projectId;
  }

  async function onProjectChange() {
    projectId = projectSelect.value;
    selected = null;
    status = null;
    history = [];
    dirty = false;
    stopPoll();
    await Promise.all([loadGraph(), loadChoices(), loadStatus(), loadHistory()]);
  }

  async function loadGraph() {
    const next = await invoke('get');
    if (!next) return;
    graph = next;
    syncSeq();
    render();
    fitView();
  }

  async function loadChoices() {
    const next = await invoke('options');
    if (!next) return;
    choices = next;
    renderInspector();
  }

  async function loadStatus() {
    status = await invoke('status');
    renderStatus();
    if (status && ['running', 'waiting'].includes(status.status)) startPoll();
  }

  async function loadHistory() {
    history = (await invoke('history')) || [];
    renderStatus();
  }

  async function saveGraph() {
    const next = await invoke('save', graph);
    if (!next) return;
    graph = next;
    dirty = false;
    render();
    toast(ctx, L('已保存', 'Saved'), 'plain');
  }

  async function validateGraph() {
    const ids = await invoke('validate', graph);
    if (!ids) return;
    toast(ctx, L(`校验通过:${ids.length} 个节点`, `Valid: ${ids.length} nodes`), 'plain');
  }

  async function runGraph() {
    if (dirty) {
      toast(ctx, L('先保存再运行', 'Save before running'), 'plain');
      return;
    }
    const run = await invoke('run', graph.revision);
    if (!run) return;
    status = run;
    renderStatus();
    startPoll();
  }

  async function cancelRun() {
    if (!status) return;
    const ok = await invoke('cancel', status.id);
    if (ok) toast(ctx, L('已请求停止', 'Stop requested'), 'plain');
  }

  async function approveRun(runId) {
    const ok = await invoke('approve', runId);
    if (ok) toast(ctx, L('已批准', 'Approved'), 'plain');
  }

  // ---- 轮询:只在面板还挂着时继续,不留下裸定时器 ----
  function stopPoll() {
    if (pollTimer) { clearTimeout(pollTimer); pollTimer = null; }
  }

  function startPoll() {
    stopPoll();
    const tick = async () => {
      pollTimer = null;
      if (!ctx.root.isConnected) return;
      const next = await quiet(ctx, 'status', [projectId], null);
      if (next) { status = next; renderStatus(); }
      if (next && ['running', 'waiting'].includes(next.status)) pollTimer = setTimeout(tick, 900);
    };
    pollTimer = setTimeout(tick, 400);
  }

  // ---- 图操作 ----
  function addNodeAt(type, x, y) {
    const node = { id: nextId(), type, x: Math.round(x), y: Math.round(y), value: '' };
    if (type === 'harness' && choices.harnesses[0]) node.harnessId = choices.harnesses[0].id;
    graph.nodes.push(node);
    dirty = true;
    render();
    select({ kind: 'node', id: node.id });
  }

  function deleteNode(id, reconnect = false) {
    const incoming = graph.edges.filter((edge) => edge.to === id).map((edge) => edge.from);
    const outgoing = graph.edges.filter((edge) => edge.from === id).map((edge) => edge.to);
    graph.nodes = graph.nodes.filter((node) => node.id !== id);
    graph.edges = graph.edges.filter((edge) => edge.from !== id && edge.to !== id);
    if (reconnect) {
      // 删除并重接:上游 × 下游逐对重接,跳过自连、重复与会成环的。
      for (const from of incoming) {
        for (const to of outgoing) {
          if (from === to) continue;
          if (graph.edges.some((edge) => edge.from === from && edge.to === to)) continue;
          if (cycleWith(from, to)) { toast(ctx, L(`跳过会成环的重接:${from} → ${to}`, `Skipped a cyclic reconnect: ${from} → ${to}`), 'plain'); continue; }
          graph.edges.push({ from, to });
        }
      }
    }
    if (selected && selected.kind === 'node' && selected.id === id) selected = null;
    dirty = true;
    render();
  }

  function deleteEdge(key) {
    graph.edges = graph.edges.filter((edge) => edgeKey(edge) !== key);
    if (selected && selected.kind === 'edge' && selected.id === key) selected = null;
    dirty = true;
    render();
  }

  function deleteSelection(reconnect = false) {
    if (!selected) return;
    if (selected.kind === 'node') deleteNode(selected.id, reconnect);
    else deleteEdge(selected.id);
  }

  function cycleWith(from, to) {
    const adj = new Map();
    for (const edge of graph.edges) {
      if (!adj.has(edge.from)) adj.set(edge.from, []);
      adj.get(edge.from).push(edge.to);
    }
    const stack = [to];
    const seen = new Set();
    while (stack.length) {
      const current = stack.pop();
      if (current === from) return true;
      if (seen.has(current)) continue;
      seen.add(current);
      for (const next of adj.get(current) || []) stack.push(next);
    }
    return false;
  }

  function connect(from, to) {
    if (from === to) { logLine(L('不能连到自己', 'Cannot link a node to itself'), true); return; }
    if (graph.edges.some((edge) => edge.from === from && edge.to === to)) { logLine(L('这条连线已存在', 'That link already exists'), true); return; }
    if (cycleWith(from, to)) { logLine(L('这条连线会让图成环,已拒绝', 'That link would create a cycle'), true); return; }
    graph.edges.push({ from, to });
    dirty = true;
    render();
  }

  // ---- 渲染 ----
  function render() {
    nodeLayer.replaceChildren();
    edgeLayer.replaceChildren();
    nodeEls.clear();
    edgeEls.clear();
    edgeIndex.clear();
    for (const edge of graph.edges) {
      const key = edgeKey(edge);
      const path = doc.createElementNS(BP_SVG, 'path');
      path.setAttribute('class', 'ph-bp__edge');
      path.dataset.id = key;
      edgeEls.set(key, path);
      edgeLayer.append(path);
      for (const id of [edge.from, edge.to]) {
        if (!edgeIndex.has(id)) edgeIndex.set(id, new Set());
        edgeIndex.get(id).add(key);
      }
    }
    for (const node of graph.nodes) {
      const dom = nodeEl(node);
      nodeEls.set(node.id, dom);
      nodeLayer.append(dom);
    }
    for (const edge of graph.edges) updateEdge(edge);
    syncSelection();
    stats();
    renderInspector();
  }

  function nodeEl(node) {
    const dom = h(ui, 'div', 'ph-bp__node');
    dom.dataset.id = node.id;
    dom.dataset.type = node.type;
    if (node.mode === 'muted') dom.classList.add('is-muted');
    if (node.mode === 'bypass') dom.classList.add('is-bypass');
    dom.style.left = `${node.x}px`;
    dom.style.top = `${node.y}px`;
    const head = h(ui, 'div', 'ph-bp__head');
    head.append(h(ui, 'span', 'ph-bp__dot'), h(ui, 'span', 'ph-bp__title', kindLabel(node.type)));
    if (node.mode === 'muted' || node.mode === 'bypass') head.append(h(ui, 'span', 'ph-bp__tag', node.mode === 'muted' ? L('静音', 'muted') : L('旁路', 'bypass')));
    const del = h(ui, 'button', 'ph-bp__del', '×');
    del.type = 'button';
    del.setAttribute('aria-label', L('删除节点', 'Delete node'));
    head.append(del);
    const meta = h(ui, 'div', 'ph-bp__meta', node.value || (node.harnessId ? `Harness: ${node.harnessId}` : ''));
    const inPort = h(ui, 'div', 'ph-bp__port ph-bp__port--in');
    inPort.dataset.port = 'in';
    const outPort = h(ui, 'div', 'ph-bp__port ph-bp__port--out');
    outPort.dataset.port = 'out';
    dom.append(head, meta, inPort, outPort, h(ui, 'span', 'ph-bp__status'));
    return dom;
  }

  function edgePath(x1, y1, x2, y2) {
    const dx = Math.max(30, Math.min(140, Math.abs(x2 - x1) * 0.6));
    return `M ${x1} ${y1} C ${x1 + dx} ${y1}, ${x2 - dx} ${y2}, ${x2} ${y2}`;
  }

  function updateEdge(edge) {
    const from = byId(edge.from);
    const to = byId(edge.to);
    const path = edgeEls.get(edgeKey(edge));
    if (!from || !to || !path) return;
    const x1 = from.x + BP_NODE_W;
    const y1 = from.y + BP_PORT_Y;
    const x2 = to.x;
    const y2 = to.y + BP_PORT_Y;
    path.setAttribute('d', edge.via ? `${edgePath(x1, y1, edge.via.x, edge.via.y)} ${edgePath(edge.via.x, edge.via.y, x2, y2)}` : edgePath(x1, y1, x2, y2));
  }

  let waypointEl = null;

  /** 选中连线时给它一个拐点手柄:拖动即拉出拐点,双击去掉。 */
  function renderWaypoint() {
    if (waypointEl) { waypointEl.remove(); waypointEl = null; }
    if (!selected || selected.kind !== 'edge') return;
    const edge = graph.edges.find((item) => edgeKey(item) === selected.id);
    const from = edge && byId(edge.from);
    const to = edge && byId(edge.to);
    if (!edge || !from || !to) return;
    const mid = edge.via ?? { x: (from.x + BP_NODE_W + to.x) / 2, y: (from.y + to.y) / 2 + BP_PORT_Y };
    const handle = doc.createElementNS(BP_SVG, 'circle');
    handle.setAttribute('cx', mid.x);
    handle.setAttribute('cy', mid.y);
    handle.setAttribute('r', 6);
    handle.setAttribute('class', 'ph-bp__waypoint');
    edgeLayer.append(handle);
    waypointEl = handle;
  }

  function updateEdgesFor(nodeId) {
    for (const key of edgeIndex.get(nodeId) || []) {
      const edge = graph.edges.find((item) => edgeKey(item) === key);
      if (edge) updateEdge(edge);
    }
  }

  function stats() {
    const suffix = dirty ? L(' · 未保存', ' · unsaved') : '';
    statsEl.textContent = L(`节点 ${graph.nodes.length} · 连线 ${graph.edges.length} · 版本 ${graph.revision}${suffix}`, `${graph.nodes.length} nodes · ${graph.edges.length} edges · rev ${graph.revision}${suffix}`);
  }

  function applyView() {
    nodeLayer.style.transform = `translate(${view.x}px, ${view.y}px) scale(${view.k})`;
    edgeLayer.setAttribute('transform', `translate(${view.x} ${view.y}) scale(${view.k})`);
    canvas.style.backgroundSize = `${24 * view.k}px ${24 * view.k}px`;
    canvas.style.backgroundPosition = `${view.x}px ${view.y}px`;
  }

  function fitView() {
    if (!graph.nodes.length) return;
    const rect = canvas.getBoundingClientRect();
    if (!rect.width || !rect.height) return;
    const minX = Math.min(...graph.nodes.map((node) => node.x));
    const minY = Math.min(...graph.nodes.map((node) => node.y));
    const maxX = Math.max(...graph.nodes.map((node) => node.x + BP_NODE_W));
    const maxY = Math.max(...graph.nodes.map((node) => node.y + 60));
    const pad = 24;
    const k = Math.min(1, Math.max(0.3, Math.min((rect.width - pad * 2) / (maxX - minX), (rect.height - pad * 2) / (maxY - minY))));
    view = { k, x: pad - minX * k + Math.max(0, (rect.width - pad * 2 - (maxX - minX) * k) / 2), y: pad - minY * k };
    applyView();
  }

  function select(selection) {
    selected = selection;
    syncSelection();
    renderInspector();
  }

  function syncSelection() {
    for (const [id, dom] of nodeEls) dom.classList.toggle('is-selected', !!selected && selected.kind === 'node' && selected.id === id);
    for (const [id, path] of edgeEls) path.classList.toggle('is-selected', !!selected && selected.kind === 'edge' && selected.id === id);
    renderWaypoint();
  }

  // ---- 布局与 JSON(编辑格式与执行格式分开,导入导出在同一个窗口) ----
  function autoLayout() {
    const indeg = new Map(graph.nodes.map((node) => [node.id, 0]));
    const adj = new Map(graph.nodes.map((node) => [node.id, []]));
    for (const edge of graph.edges) {
      if (!adj.has(edge.from) || !indeg.has(edge.to)) continue;
      adj.get(edge.from).push(edge.to);
      indeg.set(edge.to, indeg.get(edge.to) + 1);
    }
    const level = new Map();
    let frontier = graph.nodes.filter((node) => indeg.get(node.id) === 0).map((node) => node.id);
    let depth = 0;
    while (frontier.length) {
      for (const id of frontier) level.set(id, depth);
      const next = [];
      for (const id of frontier) {
        for (const to of adj.get(id)) {
          indeg.set(to, indeg.get(to) - 1);
          if (indeg.get(to) === 0) next.push(to);
        }
      }
      frontier = next;
      depth += 1;
    }
    const rows = new Map();
    for (const node of graph.nodes) {
      const column = level.get(node.id) ?? 0;
      const row = rows.get(column) ?? 0;
      rows.set(column, row + 1);
      node.x = 40 + column * 240;
      node.y = 30 + row * 104;
    }
    dirty = true;
    render();
    fitView();
  }

  /** 从当前项目的执行路线生成蓝图预览:不保存、不运行，只放到画布上等你修改。 */
  async function loadFromRoute() {
    const preview = await invoke('fromRoute');
    if (!preview) return;
    graph = { revision: preview.revision, nodes: preview.nodes || [], edges: preview.edges || [], modules: preview.modules || graph.modules || [] };
    selected = null;
    dirty = true;
    syncSeq();
    render();
    fitView();
    toast(ctx, L('已从路线生成预览(未保存,可在画布上修改后保存)', 'Preview generated from the route (not saved; edit and save)'), 'plain');
  }

  /** 执行顺序(Kahn):画布上看到的顺序,就是运行时的顺序。 */
  function executionOrder() {
    const indeg = new Map(graph.nodes.map((node) => [node.id, 0]));
    const adj = new Map(graph.nodes.map((node) => [node.id, []]));
    for (const edge of graph.edges) {
      if (!adj.has(edge.from) || !indeg.has(edge.to)) continue;
      adj.get(edge.from).push(edge.to);
      indeg.set(edge.to, indeg.get(edge.to) + 1);
    }
    const queue = graph.nodes.filter((node) => indeg.get(node.id) === 0).map((node) => node.id);
    const order = [];
    while (queue.length) {
      const id = queue.shift();
      order.push(id);
      for (const to of adj.get(id)) {
        indeg.set(to, indeg.get(to) - 1);
        if (indeg.get(to) === 0) queue.push(to);
      }
    }
    return order.map((id, index) => ({ index: index + 1, id, type: byId(id) ? byId(id).type : '?' }));
  }

  /** 导入:先做形状检查,真正的校验交给服务端保存时做。 */
  function importGraph(text) {
    let data;
    try {
      data = JSON.parse(text);
    } catch {
      toast(ctx, L('不是合法的 JSON', 'Not valid JSON'), 'bad');
      return;
    }
    if (!data || !Array.isArray(data.nodes) || !Array.isArray(data.edges)) {
      toast(ctx, L('导入格式不对:需要含 nodes 与 edges 的对象', 'Bad import format: an object with nodes and edges'), 'bad');
      return;
    }
    const ids = new Set(data.nodes.map((node) => node && node.id));
    const bad = data.edges.find((edge) => !edge || !ids.has(edge.from) || !ids.has(edge.to));
    if (bad) {
      toast(ctx, L('导入的连线指向不存在的节点', 'An imported link points at a missing node'), 'bad');
      return;
    }
    graph = { revision: graph.revision, nodes: data.nodes, edges: data.edges };
    dirty = true;
    syncSeq();
    render();
    fitView();
    toast(ctx, L('已导入,记得保存(保存时服务端会校验)', 'Imported; save to persist (the server validates on save)'), 'plain');
  }

  function copyText(text) {
    const write = navigator.clipboard && navigator.clipboard.writeText ? navigator.clipboard.writeText(text) : Promise.reject(new Error('no clipboard'));
    write.then(() => toast(ctx, L('已复制', 'Copied'), 'plain'), () => toast(ctx, L('复制失败,请手动选中', 'Copy failed; select the text manually'), 'plain'));
  }

  // ---- 属性面板 ----
  function renderInspector() {
    side.replaceChildren();
    side.append(h(ui, 'h3', 'ph-bp__side-title', L('属性', 'Properties')));
    if (!selected) { renderEmptyInspector(); return; }
    if (selected.kind === 'edge') { renderEdgeInspector(); return; }
    const node = byId(selected.id);
    if (!node) { selected = null; renderInspector(); return; }
    renderNodeInspector(node);
  }

  /** 没选中时:JSON 工具(单窗口)与模块库。 */
  function renderEmptyInspector() {
    side.append(h(ui, 'p', 'ph-placeholder', L('点选节点或连线查看与编辑属性。', 'Select a node or a link to edit it.')));
    const codeHost = h(ui, 'div', 'ph-bp__codehost');
    const showJson = (title, value) => {
      codeHost.replaceChildren();
      const box = h(ui, 'div', 'ph-bp__code');
      const head = h(ui, 'div', 'ph-bp__code-head');
      const body = h(ui, 'pre', 'ph-bp__code-body', JSON.stringify(value, null, 2));
      head.append(
        h(ui, 'span', 'ph-bp__code-title', title),
        button(ctx, L('复制', 'Copy'), 'ph-btn ph-btn--ghost ph-btn--sm', () => copyText(body.textContent || '')),
        button(ctx, '×', 'ph-btn ph-btn--ghost ph-btn--sm', () => codeHost.replaceChildren()),
      );
      box.append(head, body);
      codeHost.append(box);
    };
    const openImport = () => {
      const m = openModal(ctx, L('导入蓝图', 'Import blueprint'), {});
      const area = h(ui, 'textarea', 'ph-textarea ph-bp__import');
      area.rows = 10;
      area.setAttribute('aria-label', L('工作流 JSON', 'Workflow JSON'));
      area.placeholder = L('粘贴工作流 JSON,或选择文件…', 'Paste workflow JSON, or choose a file…');
      const file = h(ui, 'input');
      file.type = 'file';
      file.accept = '.json,application/json';
      file.hidden = true;
      file.addEventListener('change', () => {
        const chosen = file.files && file.files[0];
        if (!chosen) return;
        const reader = new FileReader();
        reader.onload = () => { area.value = String(reader.result || ''); };
        reader.readAsText(chosen);
        file.value = '';
      });
      m.body.append(area);
      const fileRow = h(ui, 'div', 'ph-bp__filerow');
      fileRow.append(button(ctx, L('选择文件…', 'Choose file…'), 'ph-btn ph-btn--outline ph-btn--sm', () => file.click()), file);
      m.body.append(fileRow);
      m.foot.append(modalActions(ui,
        button(ctx, L('应用(导入)', 'Apply (import)'), 'ph-btn ph-btn--primary', () => { const text = area.value; m.close(); importGraph(text); }),
        cancelButton(ctx, m, { cancel: L('取消', 'Cancel') }),
      ));
    };
    const row = h(ui, 'div', 'ph-bp__jsonbar');
    row.append(
      button(ctx, L('工作流 JSON', 'Workflow JSON'), 'ph-btn ph-btn--outline ph-btn--sm', () => showJson(L('工作流 JSON', 'Workflow JSON'), { revision: graph.revision, nodes: graph.nodes, edges: graph.edges })),
      button(ctx, L('执行顺序', 'Execution order'), 'ph-btn ph-btn--outline ph-btn--sm', () => showJson(L('执行顺序', 'Execution order'), executionOrder())),
      button(ctx, L('导入…', 'Import…'), 'ph-btn ph-btn--outline ph-btn--sm', openImport),
    );
    side.append(row, codeHost, renderModuleLibrary());
  }

  function renderEdgeInspector() {
    side.append(h(ui, 'div', 'ph-mono ph-bp__tiny', selected.id.replace('->', ' → ')));
    side.append(button(ctx, L('删除连线', 'Delete link'), 'ph-btn ph-btn--sm ph-btn--danger', () => deleteEdge(selected.id)));
  }

  function renderNodeInspector(node) {
    const typeSelect = selectInput(ui, BP_KINDS.map((kind) => ({ value: kind, label: kindLabel(kind) })), node.type, '', (value) => {
      node.type = value;
      if (value === 'harness' && !node.harnessId && choices.harnesses[0]) node.harnessId = choices.harnesses[0].id;
      dirty = true;
      render();
    });
    const valueInput = h(ui, 'textarea', 'ph-textarea');
    valueInput.value = node.value || '';
    valueInput.rows = 3;
    valueInput.placeholder = L('节点参数:文本、文档路径、任务标题、提案标题…', 'Node parameter: text, document path, task or proposal title…');
    valueInput.addEventListener('input', () => {
      node.value = valueInput.value;
      dirty = true;
      const meta = nodeEls.get(node.id) ? nodeEls.get(node.id).querySelector('.ph-bp__meta') : null;
      if (meta) meta.textContent = node.value || (node.harnessId ? `Harness: ${node.harnessId}` : '');
      stats();
    });
    side.append(field(ui, L('类型', 'Kind'), typeSelect), field(ui, L('参数', 'Parameter'), valueInput));
    const modeSelect = selectInput(ui, [
      { value: 'normal', label: L('正常', 'Normal') },
      { value: 'muted', label: L('静音(跳过)', 'Muted (skip)') },
      { value: 'bypass', label: L('旁路(直通)', 'Bypass (pass through)') },
    ], node.mode || 'normal', '', (value) => {
      if (value === 'normal') delete node.mode;
      else node.mode = value;
      dirty = true;
      render();
    });
    side.append(field(ui, L('模式', 'Mode'), modeSelect));
    renderKindFields(node);
    side.append(button(ctx, L('把该节点及其下游构建成模块', 'Build this node and its downstream into a module'), 'ph-btn ph-btn--outline ph-btn--sm', () => buildModuleFromSelection()));
    const pos = h(ui, 'div', 'ph-bp__kv');
    pos.append(h(ui, 'span', null, L('位置', 'Position')), h(ui, 'span', 'ph-mono', `${Math.round(node.x)}, ${Math.round(node.y)}`));
    side.append(pos, button(ctx, L('删除节点', 'Delete node'), 'ph-btn ph-btn--sm ph-btn--danger', () => deleteNode(node.id)));
  }

  /** 每种节点类型多出来的属性字段。 */
  function renderKindFields(node) {
    if (node.type === 'skill') renderSkillField(node);
    if (node.type === 'module') {
      const options = [
        { value: '', label: (graph.modules || []).length ? L('选择模块…', 'Pick a module…') : L('还没有模块', 'No modules yet') },
        ...(graph.modules || []).map((module) => ({ value: module.id, label: `${module.name}(${module.version})` })),
      ];
      side.append(field(ui, L('模块', 'Module'), selectInput(ui, options, node.moduleId || '', '', (value) => {
        node.moduleId = value || undefined;
        dirty = true;
        render();
      })));
    }
    if (node.type === 'assemble') {
      side.append(h(ui, 'p', 'ph-placeholder', L('拼接节点把上游全部输出按执行顺序合并,并写进运行输出。', 'The assemble node merges every upstream output in execution order and adds it to the run output.')));
    }
    if (node.type === 'gate') {
      side.append(h(ui, 'p', 'ph-placeholder', L('运行到这里会暂停,等你在运行栏点「批准并继续」。', 'The run pauses here until you press Approve in the run strip below.')));
    }
    if (node.type === 'harness') {
      const options = choices.harnesses.length ? choices.harnesses.map((item) => ({ value: item.id, label: item.label })) : [{ value: '', label: L('还没有登记 Harness', 'No harness registered') }];
      side.append(field(ui, 'Harness', selectInput(ui, options, node.harnessId || '', '', (value) => { node.harnessId = value || undefined; dirty = true; render(); })));
    }
    if (node.type === 'harness' || node.type === 'analysis') {
      const options = [{ value: '', label: L('(不关联)', '(none)') }, ...choices.proposals.map((item) => ({ value: item.id, label: item.title }))];
      side.append(field(ui, L('关联提案(可选)', 'Linked proposal (optional)'), selectInput(ui, options, node.proposalId || '', '', (value) => { node.proposalId = value || undefined; dirty = true; })));
    }
  }

  function renderSkillField(node) {
    const category = textInput(ui, node.category || '', L('分类,例如:测试、审查', 'Category, e.g. test, review'), '');
    category.addEventListener('input', () => { node.category = category.value; dirty = true; });
    const picksWrap = h(ui, 'div', 'ph-bp__picks');
    const paintPicks = () => {
      picksWrap.replaceChildren();
      const list = node.picks || [];
      if (!list.length) picksWrap.append(h(ui, 'span', 'ph-placeholder', L('还没有选模块', 'No modules picked')));
      list.forEach((pick, index) => {
        const module = (graph.modules || []).find((item) => item.id === pick);
        const chip = h(ui, 'span', 'ph-bp__pick', `${index + 1}. ${module ? module.name : pick}`);
        const clear = h(ui, 'button', 'ph-bp__pickx', '×');
        clear.type = 'button';
        clear.setAttribute('aria-label', L('移除', 'Remove'));
        clear.addEventListener('click', () => {
          node.picks = (node.picks || []).filter((item) => item !== pick);
          dirty = true;
          paintPicks();
        });
        chip.append(clear);
        picksWrap.append(chip);
      });
    };
    const picker = selectInput(ui, [{ value: '', label: L('加入模块…', 'Add a module…') }, ...(graph.modules || []).map((module) => ({ value: module.id, label: `${module.name}(${module.version})` }))], '', '', (value) => {
      if (!value) return;
      node.picks = [...(node.picks || []), value];
      dirty = true;
      paintPicks();
      picker.value = '';
    });
    paintPicks();
    side.append(field(ui, L('分类', 'Category'), category), field(ui, L('模板(按加入顺序拼接)', 'Templates (joined in order)'), picksWrap), picker);
  }

  // ---- 模块库与自构建 ----
  /** 自构建:把选中节点及其下游闭包快照成模块(自动补一个输出节点收口)。 */
  function buildModuleFromSelection() {
    if (!selected || selected.kind !== 'node') {
      toast(ctx, L('先选中一个节点', 'Select a node first'), 'plain');
      return;
    }
    const root = byId(selected.id);
    const keep = new Set();
    const stack = [selected.id];
    while (stack.length) {
      const id = stack.pop();
      if (keep.has(id)) continue;
      keep.add(id);
      for (const edge of graph.edges) if (edge.from === id) stack.push(edge.to);
    }
    const nodes = graph.nodes.filter((node) => keep.has(node.id)).map((node) => ({ ...node }));
    const edges = graph.edges.filter((edge) => keep.has(edge.from) && keep.has(edge.to)).map((edge) => ({ ...edge }));
    // 收口:每个没有下游的节点接一个输出节点,模块的产物就是它们。
    const sinks = nodes.filter((node) => !edges.some((edge) => edge.from === node.id)).map((node) => node.id);
    const exit = { id: `out_${Date.now().toString(36)}`, type: 'output', x: 0, y: 0, value: '' };
    nodes.push(exit);
    for (const id of sinks) edges.push({ from: id, to: exit.id });
    const module = {
      id: `m${Date.now().toString(36)}`,
      name: `${kindLabel(root ? root.type : 'text')} 模块`,
      version: 'v1',
      category: L('自构建', 'built'),
      text: '',
      params: [],
      builtFrom: { nodes, edges },
    };
    graph.modules = [...(graph.modules || []), module];
    dirty = true;
    render();
    toast(ctx, L(`已构建模块:${module.name}`, `Module built: ${module.name}`), 'plain');
  }

  /** 导入技能包 zip:解析出的每个模块进模块库,来源包名只用于展示。 */
  async function importPack(file) {
    try {
      const entries = await bpReadZip(await file.arrayBuffer());
      const packName = file.name.replace(/\.zip$/i, '');
      const modules = bpParsePack(entries, packName);
      if (!modules.length) {
        toast(ctx, L('包里没有找到模块(SKILL.md、agents/*.md 或 blueprint-pack.json)', 'No modules found in the pack'), 'bad');
        return;
      }
      const seen = new Set((graph.modules || []).map((module) => `${module.pack || ''}:${module.name}`));
      const fresh = modules.filter((module) => !seen.has(`${module.pack || ''}:${module.name}`)).slice(0, 150);
      const stamp = Date.now().toString(36);
      graph.modules = [...(graph.modules || []), ...fresh.map((module, index) => ({ id: `m${stamp}${index}`, version: 'v1', params: [], ...module }))];
      dirty = true;
      render();
      toast(ctx, L(`已导入 ${fresh.length} 个模块(${modules.length - fresh.length} 个重复或超限已跳过)`, `Imported ${fresh.length} modules (${modules.length - fresh.length} skipped)`), 'plain');
    } catch (error) {
      toast(ctx, `${L('导入失败', 'Import failed')}: ${error instanceof Error ? error.message : String(error)}`, 'bad');
    }
  }

  function renderModuleLibrary() {
    const wrap = h(ui, 'div', 'ph-bp__lib');
    wrap.append(h(ui, 'h3', 'ph-bp__side-title', L('模块库', 'Module library')));
    const modules = graph.modules || [];
    if (!modules.length) wrap.append(h(ui, 'p', 'ph-placeholder', L('还没有模块。选中节点后可以「构建成模块」。', 'No modules yet. Select a node to build one.')));
    for (const module of modules) {
      const row = h(ui, 'div', 'ph-bp__librow');
      row.append(h(ui, 'span', 'ph-bp__libname', `${module.name} · ${module.version}`), h(ui, 'span', 'ph-bp__tiny', module.builtFrom ? L('自构建', 'built') : module.pack ? `${module.pack} · ${module.category || ''}` : module.category || ''));
      const del = h(ui, 'button', 'ph-btn ph-btn--ghost ph-btn--sm', L('删除', 'Delete'));
      del.type = 'button';
      del.addEventListener('click', () => {
        const used = graph.nodes.some((node) => node.moduleId === module.id || (node.picks || []).includes(module.id));
        if (used) { toast(ctx, L('还有节点在用它,先移除引用', 'Still referenced by nodes'), 'plain'); return; }
        graph.modules = (graph.modules || []).filter((item) => item.id !== module.id);
        dirty = true;
        render();
      });
      row.append(del);
      wrap.append(row);
    }
    const name = textInput(ui, '', L('模块名', 'Module name'), '');
    const version = selectInput(ui, [{ value: 'v1', label: 'V1' }, { value: 'v2', label: 'V2' }], 'v1', '', null);
    const category = textInput(ui, '', L('分类', 'Category'), '');
    const params = textInput(ui, '', L('参数(逗号分隔,仅 V2)', 'Params (comma separated, V2 only)'), '');
    const text = h(ui, 'textarea', 'ph-textarea');
    text.rows = 3;
    text.placeholder = L('这类事以后怎么做…(V2 用 {{参数}} 占位)', 'How to do this next time… (V2 uses {{param}})');
    const err = h(ui, 'div', 'ph-bp__err');
    const add = button(ctx, L('加入模块库', 'Add module'), 'ph-btn ph-btn--outline ph-btn--sm', () => {
      err.textContent = '';
      const list = params.value.split(',').map((item) => item.trim()).filter(Boolean);
      const entry = {
        id: `m${Date.now().toString(36)}`,
        name: name.value.trim() || L('未命名', 'Untitled'),
        version: version.value,
        category: category.value.trim(),
        text: text.value.trim(),
        params: version.value === 'v2' ? list : [],
      };
      if (version.value === 'v2') {
        if (!entry.params.length) { err.textContent = L('V2 至少要一个参数', 'V2 needs at least one parameter'); return; }
        const missing = entry.params.find((param) => !entry.text.includes(`{{${param}}}`));
        if (missing) { err.textContent = L(`正文没有用到 {{${missing}}}`, `Body does not use {{${missing}}}`); return; }
      }
      graph.modules = [...(graph.modules || []), entry];
      dirty = true;
      render();
    });
    const zipInput = h(ui, 'input');
    zipInput.type = 'file';
    zipInput.accept = '.zip,application/zip';
    zipInput.hidden = true;
    zipInput.setAttribute('aria-label', L('导入技能包 zip', 'Import a skill pack zip'));
    zipInput.addEventListener('change', () => {
      const chosen = zipInput.files && zipInput.files[0];
      if (chosen) void importPack(chosen);
      zipInput.value = '';
    });
    wrap.append(button(ctx, L('导入 zip 包…', 'Import a zip pack…'), 'ph-btn ph-btn--outline ph-btn--sm', () => zipInput.click()), zipInput);
    wrap.append(h(ui, 'p', 'ph-field__note', L('zip 里每个 SKILL.md 或 agents/*.md 成为一个模块;也可放 blueprint-pack.json 自己声明。', 'Each SKILL.md or agents/*.md in the zip becomes a module; a blueprint-pack.json may declare them.')));
    const manual = h(ui, 'details', 'ph-bp__manual');
    manual.append(h(ui, 'summary', null, L('手动添加一个模块', 'Add one module by hand')));
    manual.append(name, version, category, params, text, err, add);
    wrap.append(manual);
    return wrap;
  }

  // ---- 运行状态 ----
  function logLine(text, bad) {
    const line = h(ui, 'div', bad ? 'ph-bp__err' : 'ph-bp__note', text);
    strip.append(line);
  }

  function renderStatus() {
    strip.replaceChildren();
    const head = h(ui, 'div', 'ph-bp__strip-head');
    head.append(h(ui, 'span', 'ph-bp__strip-title', L('运行', 'Run')));
    if (status) {
      const tone = status.status === 'succeeded' ? 'ok' : status.status === 'failed' ? 'bad' : status.status === 'waiting' ? 'warn' : 'neutral';
      head.append(badge(ui, statusLabel(status.status), tone));
      head.append(h(ui, 'span', 'ph-mono ph-bp__tiny', `${status.id} · ${L('版本', 'rev')} ${status.revision}${status.delegated ? ` · ${status.delegated}` : ''}`));
      if (status.current) head.append(h(ui, 'span', 'ph-bp__tiny', `${L('当前', 'at')} ${status.current} · ${L('完成', 'done')} ${(status.completed || []).length}`));
      const waiting = status.current ? byId(status.current) : null;
      if (status.status === 'waiting' && waiting && waiting.type === 'gate') {
        head.append(button(ctx, L('批准并继续', 'Approve and continue'), 'ph-btn ph-btn--primary ph-btn--sm', () => void approveRun(status.id)));
      }
    } else {
      head.append(h(ui, 'span', 'ph-copy', L('还没有运行记录。', 'No runs yet.')));
    }
    strip.append(head);
    if (status && status.error) strip.append(h(ui, 'div', 'ph-bp__err', status.error));
    if (status && status.output) strip.append(h(ui, 'pre', 'ph-bp__out', status.output));
    if (history.length) {
      const list = h(ui, 'div', 'ph-bp__hist');
      for (const run of history.slice(0, 6)) {
        list.append(button(ctx, `${fmtClock(ctx, run.at)} · ${statusLabel(run.status)}`, 'ph-btn ph-btn--ghost ph-btn--sm', () => { status = run; renderStatus(); }));
      }
      strip.append(list);
    }
    stopBtn.disabled = !status || !['running', 'waiting'].includes(status.status);
    paintRun();
  }

  function paintRun() {
    for (const dom of nodeEls.values()) dom.classList.remove('is-running', 'is-done', 'is-waiting', 'is-failed');
    if (!status) return;
    for (const id of status.completed || []) {
      const dom = nodeEls.get(id);
      if (dom) dom.classList.add('is-done');
    }
    const current = status.current ? nodeEls.get(status.current) : null;
    if (current) current.classList.add(status.status === 'waiting' ? 'is-waiting' : status.status === 'running' ? 'is-running' : 'is-failed');
  }

  // ---- 画布交互 ----
  const toWorld = (clientX, clientY) => {
    const rect = canvas.getBoundingClientRect();
    return { x: (clientX - rect.left - view.x) / view.k, y: (clientY - rect.top - view.y) / view.k };
  };
  const portPoint = (nodeId, side) => {
    const node = byId(nodeId);
    if (!node) return { x: 0, y: 0 };
    return { x: side === 'out' ? node.x + BP_NODE_W : node.x, y: node.y + BP_PORT_Y };
  };
  const curve = (x1, y1, x2, y2) => {
    const dx = Math.max(30, Math.min(140, Math.abs(x2 - x1) * 0.6));
    return `M ${x1} ${y1} C ${x1 + dx} ${y1}, ${x2 - dx} ${y2}, ${x2} ${y2}`;
  };

  function startDrag(id, event) {
    const node = byId(id);
    if (!node) return;
    const point = toWorld(event.clientX, event.clientY);
    drag = { id, dx: point.x - node.x, dy: point.y - node.y };
    event.preventDefault();
  }

  function moveDrag(event) {
    const node = byId(drag.id);
    if (!node) return;
    const point = toWorld(event.clientX, event.clientY);
    node.x = Math.round((point.x - drag.dx) / 4) * 4;
    node.y = Math.round((point.y - drag.dy) / 4) * 4;
    const dom = nodeEls.get(node.id);
    if (dom) { dom.style.left = `${node.x}px`; dom.style.top = `${node.y}px`; }
    updateEdgesFor(node.id);
    renderWaypoint();
    dirty = true;
    stats();
  }

  function startPan(event) {
    pan = { sx: event.clientX, sy: event.clientY, ox: view.x, oy: view.y };
    canvas.classList.add('is-panning');
  }

  function moveWaypoint(event) {
    if (!selected || selected.kind !== 'edge') return;
    const edge = graph.edges.find((item) => edgeKey(item) === selected.id);
    if (!edge) return;
    edge.via = toWorld(event.clientX, event.clientY);
    dirty = true;
    updateEdge(edge);
    renderWaypoint();
  }

  function movePan(event) {
    view.x = pan.ox + (event.clientX - pan.sx);
    view.y = pan.oy + (event.clientY - pan.sy);
    applyView();
  }

  /** 从任一端拖线:抓住的一端断开,另一端留在原处跟着指针走。 */
  function startLink(nodeId, side, event) {
    linking = { fixed: { node: nodeId, side }, detached: null, startX: event.clientX, startY: event.clientY, active: false, origin: nodeId };
  }

  function activateLink() {
    if (!linking) return;
    linking.active = true;
    const attached = linking.fixed.side === 'out'
      ? [...graph.edges].reverse().find((edge) => edge.from === linking.fixed.node)
      : [...graph.edges].reverse().find((edge) => edge.to === linking.fixed.node);
    if (attached) {
      linking.detached = attached;
      linking.fixed = linking.fixed.side === 'out' ? { node: attached.to, side: 'in' } : { node: attached.from, side: 'out' };
      graph.edges = graph.edges.filter((edge) => edge !== attached);
      render();
    }
    const temp = doc.createElementNS(BP_SVG, 'path');
    temp.setAttribute('class', 'ph-bp__edge is-temp');
    edgeLayer.append(temp);
    tempPath = temp;
    panel.classList.add('is-linking');
  }

  function moveLinking(event) {
    if (!linking) return;
    if (!linking.active) {
      if (Math.hypot(event.clientX - linking.startX, event.clientY - linking.startY) < 4) return;
      activateLink();
    }
    if (!tempPath) return;
    const point = toWorld(event.clientX, event.clientY);
    const anchor = portPoint(linking.fixed.node, linking.fixed.side);
    tempPath.setAttribute('d', linking.fixed.side === 'out' ? curve(anchor.x, anchor.y, point.x, point.y) : curve(point.x, point.y, anchor.x, anchor.y));
    const hit = closestOf(document.elementFromPoint(event.clientX, event.clientY), '.ph-bp__port');
    const want = linking.fixed.side === 'out' ? 'in' : 'out';
    const next = hit && hit.dataset.port === want ? hit : null;
    if (hoverPort === next) return;
    if (hoverPort) hoverPort.classList.remove('is-hover');
    hoverPort = next;
    if (next) next.classList.add('is-hover');
  }

  function cleanupLink() {
    if (hoverPort) { hoverPort.classList.remove('is-hover'); hoverPort = null; }
    if (tempPath) tempPath.remove();
    tempPath = null;
    linking = null;
    panel.classList.remove('is-linking');
  }

  function endLinking(event) {
    if (!linking) return;
    if (!linking.active) { linking = null; return; }
    const moved = event ? Math.hypot(event.clientX - linking.startX, event.clientY - linking.startY) : 0;
    const target = event ? document.elementFromPoint(event.clientX, event.clientY) : null;
    const nodeDom = closestOf(target, '.ph-bp__node');
    const targetId = nodeDom ? nodeDom.dataset.id : null;
    const detached = linking.detached;
    const fixed = linking.fixed;
    const origin = linking.origin;
    cleanupLink();
    if (moved < 4 || targetId === origin) {
      if (detached) { graph.edges.push(detached); render(); logLine(L('连线未变', 'Link unchanged')); }
      return;
    }
    if (!targetId) {
      if (detached) { dirty = true; render(); logLine(L('已断开连线', 'Link removed')); }
      return;
    }
    if (fixed.side === 'out') connect(fixed.node, targetId);
    else connect(targetId, fixed.node);
  }

  nodeLayer.addEventListener('pointerdown', (event) => {
    const port = closestOf(event.target, '.ph-bp__port');
    const nodeDom = closestOf(event.target, '.ph-bp__node');
    if (port && nodeDom) { startLink(nodeDom.dataset.id, port.dataset.port === 'out' ? 'out' : 'in', event); return; }
    if (!nodeDom) return;
    if (closestOf(event.target, '.ph-bp__del')) { deleteNode(nodeDom.dataset.id); return; }
    select({ kind: 'node', id: nodeDom.dataset.id });
    startDrag(nodeDom.dataset.id, event);
  });

  edgeLayer.addEventListener('pointerdown', (event) => {
    const handle = closestOf(event.target, '.ph-bp__waypoint');
    if (handle) { event.stopPropagation(); waypoint = {}; return; }
    const path = closestOf(event.target, '.ph-bp__edge');
    if (!path || !path.dataset.id) return;
    event.stopPropagation();
    select({ kind: 'edge', id: path.dataset.id });
  });

  /** 双击拐点手柄:去掉拐点,连线回到直的。 */
  edgeLayer.addEventListener('dblclick', (event) => {
    if (!closestOf(event.target, '.ph-bp__waypoint') || !selected || selected.kind !== 'edge') return;
    const edge = graph.edges.find((item) => edgeKey(item) === selected.id);
    if (!edge) return;
    delete edge.via;
    dirty = true;
    updateEdge(edge);
    renderWaypoint();
  });

  canvas.addEventListener('pointerdown', (event) => {
    if (event.button !== 0 && event.button !== 1) return;
    if (closestOf(event.target, '.ph-bp__node') || closestOf(event.target, '.ph-bp__edge')) return;
    select(null);
    startPan(event);
  });

  window.addEventListener('pointermove', (event) => {
    if (drag) moveDrag(event);
    else if (pan) movePan(event);
    else if (linking) moveLinking(event);
    else if (waypoint) moveWaypoint(event);
  });

  window.addEventListener('pointerup', (event) => {
    if (drag) drag = null;
    else if (pan) { pan = null; canvas.classList.remove('is-panning'); }
    else if (linking) endLinking(event);
    else if (waypoint) waypoint = null;
  });

  canvas.addEventListener('wheel', (event) => {
    event.preventDefault();
    const rect = canvas.getBoundingClientRect();
    const mx = event.clientX - rect.left;
    const my = event.clientY - rect.top;
    const worldX = (mx - view.x) / view.k;
    const worldY = (my - view.y) / view.k;
    const k = Math.min(2.5, Math.max(0.25, view.k * Math.exp(-event.deltaY * 0.0015)));
    view = { k, x: mx - worldX * k, y: my - worldY * k };
    applyView();
  }, { passive: false });

  canvas.addEventListener('dblclick', (event) => {
    if (closestOf(event.target, '.ph-bp__node') || closestOf(event.target, '.ph-bp__edge')) return;
    const point = toWorld(event.clientX, event.clientY);
    addNodeAt(kindSelect.value, point.x, point.y);
  });

  // ---- 动作注册表:快捷键与动作面板(以及以后的右键菜单)共用一份表 ----
  const ACTIONS = [];
  const registerAction = (def) => { ACTIONS.push(def); };
  const actionById = (id) => ACTIONS.find((item) => item.id === id);
  function runAction(id) {
    const action = actionById(id);
    if (action && (!action.enabled || action.enabled())) action.run();
  }
  /** 按 event.key 与修饰键匹配;规格里没写 shift 的,要求未按 shift。 */
  function matchKey(event) {
    const key = String(event.key || '').toLowerCase();
    return ACTIONS.find((action) => (action.keys || '').split(',').filter(Boolean).some((spec) => {
      const parts = spec.trim().toLowerCase().split('+');
      const want = parts.pop();
      const wantCtrl = parts.includes('ctrl');
      const wantShift = parts.includes('shift');
      if (want !== key) return false;
      if (wantCtrl !== (event.ctrlKey || event.metaKey)) return false;
      return wantShift === !!event.shiftKey;
    }));
  }

  function zoomBy(factor) {
    const rect = canvas.getBoundingClientRect();
    const mx = rect.width / 2;
    const my = rect.height / 2;
    const worldX = (mx - view.x) / view.k;
    const worldY = (my - view.y) / view.k;
    const k = Math.min(2.5, Math.max(0.25, view.k * factor));
    view = { k, x: mx - worldX * k, y: my - worldY * k };
    applyView();
  }

  function openPalette() {
    const m = openModal(ctx, L('动作', 'Actions'), {});
    const input = h(ui, 'input', 'ph-input');
    input.placeholder = L('搜索动作…', 'Search actions…');
    input.setAttribute('aria-label', L('搜索动作', 'Search actions'));
    const list = h(ui, 'div', 'ph-bp__actions');
    let index = 0;
    const filtered = () => {
      const term = input.value.trim().toLowerCase();
      return ACTIONS.filter((action) => !action.enabled || action.enabled()).filter((action) => !term || `${action.label} ${action.id}`.toLowerCase().includes(term));
    };
    const paint = () => {
      const items = filtered();
      if (index >= items.length) index = Math.max(0, items.length - 1);
      list.replaceChildren();
      if (!items.length) list.append(h(ui, 'p', 'ph-placeholder', L('没有匹配的动作。', 'No matching action.')));
      items.forEach((action, i) => {
        const row = h(ui, 'button', `ph-bp__action${i === index ? ' is-active' : ''}`);
        row.type = 'button';
        row.append(h(ui, 'span', null, action.label), h(ui, 'span', 'ph-bp__tiny', action.keys || ''));
        row.addEventListener('click', () => { m.close(); runAction(action.id); });
        list.append(row);
      });
    };
    input.addEventListener('input', () => { index = 0; paint(); });
    input.addEventListener('keydown', (event) => {
      if (event.key === 'ArrowDown') { index += 1; paint(); event.preventDefault(); }
      else if (event.key === 'ArrowUp') { index -= 1; paint(); event.preventDefault(); }
      else if (event.key === 'Enter') {
        const action = filtered()[index];
        if (action) { m.close(); runAction(action.id); }
        event.preventDefault();
      }
    });
    paint();
    m.body.append(input, list);
    input.focus();
  }

  registerAction({ id: 'delete-reconnect', label: L('删除选中并重接线路', 'Delete and reconnect'), keys: 'shift+delete', enabled: () => !!selected, run: () => deleteSelection(true) });
  registerAction({ id: 'delete', label: L('删除选中', 'Delete selection'), keys: 'delete,backspace', enabled: () => !!selected, run: () => deleteSelection() });
  registerAction({ id: 'cancel', label: L('取消连线 / 取消选择', 'Cancel link / clear selection'), keys: 'escape', run: () => { if (linking) cleanupLink(); else select(null); } });
  registerAction({ id: 'fit', label: L('适应画布', 'Fit view'), keys: 'f', run: () => fitView() });
  registerAction({ id: 'zoom-in', label: L('放大', 'Zoom in'), keys: '=', run: () => zoomBy(1.25) });
  registerAction({ id: 'zoom-out', label: L('缩小', 'Zoom out'), keys: '-', run: () => zoomBy(0.8) });
  registerAction({ id: 'zoom-reset', label: L('重置缩放', 'Reset zoom'), keys: '0', run: () => { view.k = 1; applyView(); } });
  registerAction({ id: 'auto-layout', label: L('自动布局', 'Auto layout'), run: () => autoLayout() });
  registerAction({ id: 'save', label: L('保存', 'Save'), keys: 'ctrl+s', run: () => void saveGraph() });
  registerAction({ id: 'run', label: L('运行', 'Run'), keys: 'ctrl+enter', run: () => void runGraph() });
  registerAction({ id: 'stop', label: L('停止', 'Stop'), enabled: () => !!status && ['running', 'waiting'].includes(status.status), run: () => void cancelRun() });
  registerAction({ id: 'approve', label: L('批准并继续', 'Approve and continue'), enabled: () => !!status && status.status === 'waiting' && byId(status.current || '')?.type === 'gate', run: () => void approveRun(status.id) });
  registerAction({ id: 'palette', label: L('动作面板', 'Action palette'), keys: 'ctrl+k', run: () => openPalette() });

  window.addEventListener('keydown', (event) => {
    const tag = event.target && event.target.tagName;
    if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return;
    const action = matchKey(event);
    if (!action) return;
    if (action.enabled && !action.enabled()) return;
    event.preventDefault();
    runAction(action.id);
  });

  // ---- 启动 ----
  void (async () => {
    await loadProjects();
    await onProjectChange();
  })();
}

export default {
  panels: {
    overview: { mount: mountOverview },
    project: { mount: mountProject },
    blueprint: { mount: mountBlueprint },
    delegate: { mount: mountDelegate },
    settings: { mount: mountSettings },
  },
};
