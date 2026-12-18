# 03: Harness 运行账本独立

**What to build:** 运行的「状态机」单独成账本:状态迁移、审批栅栏(带修订号)、租约、尝试次数、持久化与重启对账都由账本负责,`HarnessRunner` 只做门面。外部方法名与语义不变,现有测试不改就应继续通过。

**Blocked by:** None (can start immediately)

**Status:** ready-for-agent

- [ ] 账本拥有 runs、rev、attempt、leaseUntil、pending/approve(rev)/deny/cancel、resumeInterrupted、shutdown、runs.json 持久化
- [ ] 过期审批返回 `STALE_APPROVAL`,正常审批通过
- [ ] 重启后运行中的记录标为 `interrupted`
- [ ] 现有 Harness 测试全绿(无需修改断言)
