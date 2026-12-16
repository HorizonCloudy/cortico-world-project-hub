## 0.0.1-Alpha4

- 经验卡(议案阶段 1):新增 `proj_experience_list`、`proj_experience_propose`、`proj_experience_feedback` 三个工具。
- AI 只能提议与反馈;启用、停用、删除由人类在「设置与安全」面板操作。
- 启用的经验卡按需注入 `proj_show` 回执(带 token 预算),不常驻提示词;卡片总数、启用数都有上限。
- 有用 / 有害计数原位累加,不改写卡片正文。
- 统一错误形状:工具失败回执带 `[CODE]` 与「下一步」,覆盖路径拒绝、版本冲突、人类专属、Harness 不可用、限速、未找到等类别。
- 提案账本(议案阶段 2):提案可写预测、观察窗、最小证据与指标草稿;人类通过前必须已有预测。
- 人类专属裁决(pass / partial / fail / rolled_back),AI 不能写;观察窗到 80% / 100% 时各提醒一次。
- 并发栅栏(议案阶段 3):审批带运行修订号,过期审批返回 `STALE_APPROVAL`,不误批新任务;修订号随运行持久化。
- 受保护资源:项目中枢自身的数据目录与部署 `config.json` 不能经项目空间读写;Harness 运行带租约,到期由状态查询强制终止。
- 前像账本(议案阶段 4):覆盖写入前保存原内容(WAL `pending → committed/aborted`),`proj_doc_write` 回执带 `undoId`;面板「备份」弹窗可一键撤销,撤销本身也可再撤销;启动时按哈希对账并清理过期条目。
- 聚合遥测:总览状态附带纯计数统计(项目/任务/提案/经验卡/可撤销条目),不含正文、路径或参数。
- 经验卡生命周期:作用域(`global` / 项目)、过期时间、替代链与来源;注入按项目过滤,过期卡不再注入。
- 评估器:留出用例(`proj_eval_case_add`)、配对回放(`proj_eval_run`)、已知坏样本注入(canary);经验卡只有在评估通过后才可启用,未通过时人类须强制启用并写明原因。

## 0.0.1-Alpha3

- 主文件夹文档新增 `EVOLUTION.md`(经验总结 / 进化属性 / skill 编写)。
- 新工具 `proj_evolve`:追加经验、进化属性或 skill 编写记录。
- `autoSyncDocs`(默认开):任务、步骤或项目属性变更后,自动刷新 `TODO.md`、`HANDOFF.md` 的自动区块;手写区不动。`THINKING.md` 只由 AI 的 `proj_think` 写入,不做自动同步。
- `autoThink`(默认开):每轮结束由 `host.cognition` 按人设写一条反思到 `THINKING.md`(宿主没有该通道就不写;最小间隔 `autoThinkMinIntervalSec`,默认 300 秒)。
- 加固:审计写失败进待提交清单并在重启后按文件哈希补记(P1);写入 rename 前复检父目录与目标链接(P2);`proj_doc_read` 描述写明默认 20000 字符上限(P3);新增人类专属 `extraDenyPatterns` 追加拒止规则(P4)。

## 0.0.1-Alpha2

- 主文件夹文档脚手架:新建项目时生成 `AGENTS.md`、`CLAUDE.md`、`TODO.md`、`HANDOFF.md`、`THINKING.md`、`COOPANION.md`(已存在不覆盖)。
- 新工具:`proj_scaffold`、`proj_sync_docs`、`proj_think`、`proj_note`;配置项 `scaffoldOnCreate`。
- 恢复与失败可见:重启后中断的 Harness 运行会在挂载事件里报告;面板错误改为行内常驻错误条;
  项目面板加入备份/回收站入口;样式尊重 `prefers-reduced-motion`。
- 面板修复:重绘前清空(不再追加整页)、加载中刷新改为排队重跑、重绘后保留滚动位置。

## 0.0.1-Alpha1

首个 alpha 版本。

- 项目中枢 World 扩展:`kind: world`、`api: 6`、`main: ./src/index.ts`。
- 项目:新建(纳管目录下建文件夹)与加入已有目录;状态机;revision 乐观并发;每项目原子写与锁。
- 提案与想法:正文、评审状态、人类决策记录(AI 不能通过/驳回)。
- 步骤与任务:步骤里程碑、任务状态/优先级/归属步骤、完成时间。
- 项目空间文档:路径围栏读写(拒 `..`、绝对路径、UNC、符号链接逃逸、拒止模式、二进制、非 UTF-8、超限);
  覆盖前备份;软删除进回收站;每分钟写操作限速;追加式审计。
- 文档监控:`fs.watch` 触发 + 去抖哈希扫描 + 定时兜底,外部改动推 `project-hub.doc-changed`。
- Harness 委派:外部 CLI 白名单(`shell: false`、cwd 钉死、env 过滤、超时、输出上限、进程树终止、
  人类审批门、可取消)+ 可选 `host.cognition` 通道。
- 四块 WebUI 面板(总览 / 项目 / 委派 / 设置与安全),中英双语,空状态引导。
- 面板改用 Coopanion 原版配色与面板槽布局;默认应用原版(深色「下一步」卡与卡片式结构);极简版保留在 `.ph-min` 下,给面板加上该类即可切换;默认窗口 824px 基准、最小窗口单列收拢,独立 `webui/client.css`;明暗主题跟随宿主变量,夜间模式同步适配;面板图标改为 CSS mask 矢量图标,不依赖宿主字体。
- 面板快捷路由补齐:总览可直接添加纳管目录、审阅提案、完成/开始任务;设置面板补齐备份/回收站恢复与清空。
- 配置组 `worlds.project-hub`:标量项可热改,危险项带警示,数组由面板编辑。
- 测试:干装载、路径逃逸矩阵、存储并发、Harness 白名单/审批/超时/取消、文档监控、工具权限、面板产物。
