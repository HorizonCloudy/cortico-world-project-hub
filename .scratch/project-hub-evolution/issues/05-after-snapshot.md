# 05: 修改后架构快照与收口验证

**What to build:** 前面四项完成后,用 archify 生成「修改后」架构快照,与修改前、修改目标三张图对照;并跑完整验收(类型、测试、describe、check:extension、安全审计)。

**Blocked by:** 01、02、03、04

**Status:** ready-for-agent

- [ ] `project-hub-after.html` 生成并通过全部闸门
- [ ] 三张快照(前 / 目标 / 后)存放在同一 `.archify` 目录
- [ ] `pnpm typecheck`、`pnpm test`、`pnpm describe:extension`、`pnpm check:extension`、`security_audit.py` 全部通过
- [ ] CHANGELOG 记录本批改动
