# Screenshot Storyboard — dsh-mask

本文件规划 `dsh-mask` 在官方插件市场与 11 语 README 中的视觉资产分镜，当前既有视觉资产均保留不动：
- `docs/assets/dsh-mask-plugins-card-2026-12-13.png`（Web UI 插件详情页实拍图）
- `docs/assets/dsh-mask-flow-v4-light.svg`（数据流与 0600 还原流程图）

## 后续补拍分镜清单（1440×900，脱敏虚构样本）

1. **Shot 1 — 会话脱敏与 `/mask status`**：展示含虚构手机号/邮箱的输入自动转为 `<PHONE_1>` / `<EMAIL_1>`，及 `/mask status` 返回的计数与类型分布。
2. **Shot 2 — `/mask restore` 受控文件交付**：展示还原命令仅回显 `0600` 受控文件路径而不泄露明文到对话日志。
3. **Shot 3 — `mask_scan_file` 离线涉敏自检**：展示对测试文档执行涉敏扫描后的脱敏预览与风险提示。
