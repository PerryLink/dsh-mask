# 隐私脱敏中间件（dsh-mask）

面向 DeepSeek Harness 的纯主机端 PII 遮罩中间件：在用户消息进入模型前（`agent/pre-step`）及可选工具结果回喂前（`tools/post-execute`），将手机号、邮箱、身份证、银行卡、密钥与可选 IP 替换为可逆占位符，真实原文仅保留在本机内存与受控 `dsh_mask` 存储域中，绝不写入会话日志。

## 一键安装

```sh
dsh plugin --profile web add dsh-mask
```

## 核心能力

- **模型边界自动脱敏**：纯正则、零外联自动重写结构化敏感信息为带编号占位符。
- **主机侧受控恢复表与安全还原**：通过 `/mask status`、`/mask on|off` 管理状态，执行 `/mask restore <text>` 仅将明文写入 `0700` 目录下的 `0600` 受控文件并在对话中回显路径。
- **离线涉敏自检与 OOXML 旁路审计**：提供 `/mask audit`、`mask_test`、`mask_scan_text` 与 `mask_scan_file`，支持校验位验真、国家秘密标识硬阻断与 DOCX/XLSX/PPTX 旁路扫描。

## 安全与兼容边界

- 插件本身零外联（`network:none`、`credentials:none`）；端到端数据是否出境取决于宿主机模型端点配置。
- 仅覆盖结构化 PII 正则脱敏；自由文本中的姓名、诊断与地址未脱敏。
- 兼容 DSH `>=0.4.0-rc.1 <0.5.0-0` 与 Node `^24.22.3 || >=26.13.1`，采用 Apache-2.0 许可证。社区插件，与 DeepSeek 官方无关。
