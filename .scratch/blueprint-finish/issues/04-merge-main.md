# 04: 合并回 main 并验证

**What to build:** 前三张票完成后，特性分支快进合并进 `main` 并推送，全套检查通过。

**Blocked by:** 01、02、03

**Status:** ready-for-agent

- [ ] `pnpm check`（类型、全部测试、describe 漂移）全绿
- [ ] 宿主 `pnpm check:extension` 打印 `Extension check passed.`
- [ ] `feat/project-blueprint` 合并进 `main`（快进）并推送
- [ ] `git status` 干净，`main` 与 `origin/main` 同步
