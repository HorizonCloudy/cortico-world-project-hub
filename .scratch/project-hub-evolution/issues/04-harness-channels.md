# 04: Harness 执行通道适配器

**What to build:** CLI 与 cognition 变成两个实现同一接口的执行通道,账本只负责状态;`status()` 变成纯查询,过期清理由 `onTurnEnded` 显式触发。两种通道的状态、取消与回执语义一致。

**Blocked by:** 03(Harness 运行账本独立)

**Status:** ready-for-agent

- [ ] 通道接口只有 `start` 与 `cancel`;CLI 通道管 spawn/环境变量白名单/超时/输出上限/进程树终止/日志
- [ ] cognition 通道走 `host.cognition`,与 CLI 共享同一状态迁移
- [ ] `status()` 无副作用(调用前后运行中的 run 状态与 rev 不变)
- [ ] 过期清理只在显式入口执行
- [ ] 新增用例:查询无副作用、两通道同一状态机
