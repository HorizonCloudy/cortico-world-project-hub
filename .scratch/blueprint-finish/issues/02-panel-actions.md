# 02: 面板动作层与删除并重接

**What to build:** 面板有一份动作注册表，快捷键和动作面板（Ctrl+K）共用它;删除支持「删除并重接线路」。

**Blocked by:** None (can start immediately)

**Status:** ready-for-agent

- [ ] 动作注册表：删除、删除并重接、取消选择、适应画布、放大、缩小、重置缩放、自动布局、保存、运行、停止、批准（等待中可用）、导入
- [ ] 快捷键：Delete/Backspace、Shift+Delete、Escape、F、=、-、0、Ctrl+S、Ctrl+Enter、Ctrl+K
- [ ] 动作面板：可搜索、回车执行、点击执行、Esc 关闭
- [ ] 删除并重接：上游 × 下游逐对重接，跳过自连、重复边、会成环的边，并逐条说明
- [ ] 输入框聚焦时快捷键不触发
- [ ] 假宿主实测：动作面板执行、Shift+Delete 重接、F 适应画布
