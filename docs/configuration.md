# `dsh-mask` 完整配置参考

本页列出 `dsh-mask` 的全部 11 个配置项。主 [README.md](../README.md) 仅保留最常用的 6 项核心配置。

| 键 | 默认值 | 说明 |
|---|---|---|
| `enabled` | `true` | 总开关；为 `false` 时卸载监听器、`/mask` 命令与 `mask_test` 工具 |
| `mode` | `'regex'` | 检测模式；当前仅实现 `regex`（`regex+ner` 预留，加载时显式失败） |
| `entities` | `['phone', 'email', 'id-card', 'bank-card', 'key']` | 要遮罩的 PII 类型；`ip` 为可选正则项，`person`/`address` 需 NER |
| `scope` | `['messages']` | 遮罩作用域：`messages` 遮罩 `agent/pre-step` 消息，`tools` 遮罩 `tools/post-execute` 工具结果 |
| `registerCommand` | `true` | 是否注册 `/mask` 斜杠命令 |
| `registerTools` | `true` | `tools` 服务存在时是否注册 `mask_test` 工具 |
| `persistRestoreTable` | `true` | 是否将恢复表持久化到受控 `dsh_mask` 存储域（`false` = 仅内存） |
| `maxRestoreEntriesPerSession` | `500` | 每会话恢复条目上限（最旧先逐出） |
| `maxSessions` | `1000` | 内存会话上限（LRU 逐出，映射按需回载） |
| `maskClientEnabled` | `false` | 浏览器侧「显示原文」气泡预留开关（默认关闭，当前不改变运行时行为） |
| `restoreDir` | `''` | `/mask restore` 交付原文的目录；留空默认 `os.tmpdir()/dsh-mask-restore`（目录 `0700`、文件 `0600`，每会话一个） |
