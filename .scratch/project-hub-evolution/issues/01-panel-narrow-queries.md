# 01: 每面板窄查询

**What to build:** 总览、设置、委派三块面板各自只拿到自己需要的查询形状;配置值仍从 Schema 派生,新增一个旋钮只改 `config.ts` 就能出现在所有面板。

**Blocked by:** None (can start immediately)

**Status:** ready-for-agent

- [ ] `overview.state` 只返回总览需要的字段(统计、项目、待审数、配置值)
- [ ] `settings.state` 只返回设置需要的字段(目录、Harness 白名单、配置值、备份、回收站)
- [ ] `delegate.state` 只返回委派需要的字段(白名单、待审、最近运行、审批模式)
- [ ] 配置值由 Schema 键派生;新增一个测试键能在不手改面板键数组的情况下出现
- [ ] 面板各自的 `load()` 只读自己的形状;缺字段按空值处理
- [ ] 现有面板路由测试全绿
