# Spec · project-hub 架构收尾(窄查询 + Harness 账本/通道)

状态:ready-for-agent(本地规格,无远端 tracker)
依据:架构评审报告(候选 4、6)、`.archify/architecture-project-hub-20261219-120000/` 的前后快照。
基准 commit:`f480eff`。

## Problem Statement

项目中枢已经具备完整的项目/提案/任务/文档治理与证据链,但架构上还有两处摩擦:

1. **面板查询是一个宽对象。** 总览、设置、委派三块面板共享同一个聚合状态;新增一个配置项要在默认值、JSON Schema、`overview()` 切片、面板键数组、设置面板渲染五处同步;任何一方的形状变化都会波及另一方。
2. **HarnessRunner 同时承担两种秘密。** 它既是运行账本(审批栅栏、租约、持久化、重启对账),又是进程执行器(spawn、环境变量过滤、进程树终止、日志);`status()` 这个查询会顺手做清理并启动异步收尾;CLI 通道是即发即回,`cognition` 通道却当场等到结束,两种并发语义混在一个类里。

对使用者的影响:改配置容易漏、面板之间互相牵连、审批与执行的规则难以独立测试和审计。

## Solution

- 每个面板一个**窄查询**:`overview.state`、`settings.state`、`delegate.state` 各自返回自己需要的形状;配置值仍从 `config.ts` 的 Schema 派生,新增旋钮只改一处。
- 把 Harness 拆成**运行账本**(状态迁移、审批栅栏、租约、持久化)与**执行通道**(`cli` / `cognition` 两个适配器实现同一接口);`status()` 变成纯查询,过期清理由明确的入口触发。

## User Stories

1. As a 面板开发者, I want 每个面板只拿到自己的数据形状, so that 改一个面板不会打断另一个面板的渲染。
2. As a 配置维护者, I want 新增一个旋钮只改 `config.ts`, so that 我不再需要五处手写同步。
3. As a 人类审批者, I want 过期审批被明确拒绝(`STALE_APPROVAL`), so that 我不会误批一个已经变化的任务。
4. As a 审计者, I want 每次运行的状态迁移都有修订号与尝试次数, so that 我能复盘它到底发生了什么。
5. As a 运行时验证工程师, I want `status()` 不带副作用, so that 查询不会偷偷终止任务或改写状态。
6. As a 测试作者, I want 用假通道覆盖全部状态迁移, so that 我不必启动真实子进程。
7. As a 部署者, I want 重启后运行状态如实恢复(中断的标 interrupted), so that 面板不显示假运行。
8. As an AI 使用者, I want 失败回执带稳定 code 与下一步, so that 我能自己纠错而不是猜测。
9. As a 人类操作者, I want AI 不能批准/裁决/改白名单, so that 权限边界不会因为换个入口就被绕过。
10. As a 维护者, I want CLI 与 cognition 两种通道共享同一状态机, so that 它们的状态、取消与回执语义一致。
11. As a 面板用户, I want 已通过提案的观察窗到期时收到一次提醒, so that 提案不会烂尾。
12. As a 发布者, I want `describe.json` 与提示词、工具声明始终一致, so that `check:extension` 不会因漂移失败。

## Implementation Decisions

### 面板窄查询

- 三个查询方法:`overviewSummary()`(总览:统计、项目卡、待审数、配置值)、`settingsState()`(设置:目录、Harness 白名单、配置值、备份、回收站)、`delegateState()`(委派:白名单、待审、最近运行、审批模式)。
- 路由 `overview.state` / `settings.state` / `delegate.state` 各自返回自己的形状;不再共用一个 `OverviewState`。
- 配置值继续来自 `scalarConfig()`:它按 `PROJECT_HUB_CONFIG_GROUP.schema.properties` 的键从活配置读取,新增旋钮自动出现。
- 面板侧 `load()` 只读自己形状里的字段;缺字段按空值处理,不跨面板取数。
- `stats()`(纯计数遥测)只进总览。

### Harness 账本与通道

- `HarnessLedger` 拥有:`runs[]`、`rev`、`attempt`、`leaseUntil`、`pending/approve(rev)/deny/cancel`、`resumeInterrupted`、`shutdown`、`runs.json` 持久化。
- 通道接口:`HarnessChannel { start(run, entry, deps): Promise<void>; cancel(runId): void }`。
  - `CliChannel`:spawn、环境变量白名单、超时、输出上限、进程树终止、日志文件。
  - `CognitionChannel`:`host.cognition.request`。
- `HarnessRunner` 变成组合根,对外的 `request/approve/deny/cancel/status/recent/pending/resumeInterrupted/shutdown` 保留同名同语义,现有调用方不改。
- `status()` 纯查询;过期清理改为显式 `sweepExpired()`,由 `World.onTurnEnded` 触发。
- 审批仍强制 `actor === 'human'`;`expectedRev` 不匹配返回 `STALE_APPROVAL`。

### 不变的部分

- 权限面:AI 永远不能改纳管目录、白名单、安全配置、审批/裁决、永久删除、归档。
- 项目空间 I/O 仍只经 `ProjectSpace`。
- 无新工具、无新事件、无新配置键。

## Testing Decisions

- **什么算好测试**:只测外部行为(工具的文本回执、面板查询返回的形状、运行状态),不测私有方法,不依赖内部数据结构。
- **最高接缝优先**:
  - 查询形状:`svc.panelInvoke('overview'|'settings'|'delegate', 'state', [])`(现有 `tests/panel-routes.test.ts` 的风格)。
  - 运行账本:`HarnessRunner` 的公开方法(现有 `tests/harness.test.ts` 的风格,已有审批、栅栏、超时、取消、重启用例)。
- **新增用例**:
  1. `status()` 调用前后,运行中的 run 状态与 rev 不变(查询无副作用)。
  2. 两个通道(CLI 与 cognition)经过同一组状态迁移(可用假通道断言)。
  3. 过期审批(`STALE_APPROVAL`)与正常审批各一条。
  4. 三个面板查询各自的形状包含必需字段、互不依赖。
- **先例**:`tests/harness.test.ts` 的配对审批用例、`tests/panel-routes.test.ts` 的面板路由用例。

## Out of Scope

- 面板视觉改版(用户已自行重做,保持不动)。
- 新增工具 / 事件 / 配置键。
- npm 发布与真实宿主冒烟(需用户 OTP / 明确同意)。
- `webui/client.js` 之外的浏览器侧重构。

## Further Notes

- 架构快照:修改前 `project-hub-before.html`,修改目标 `project-hub-target.html`;修改完成后补第三张。
- 本规格对应的两项工作互相独立,可分两个 ticket 交付。
