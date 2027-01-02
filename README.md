# dsh-mask

[![npm](https://img.shields.io/npm/v/dsh-mask?style=flat-square&labelColor=2B3245&color=CB3837)](https://www.npmjs.com/package/dsh-mask)
[![CI](https://img.shields.io/github/actions/workflow/status/PerryLink/dsh-mask/ci.yml?branch=main&label=CI&style=flat-square&labelColor=2B3245)](https://github.com/PerryLink/dsh-mask/actions/workflows/ci.yml)
[![License](https://img.shields.io/badge/license-Apache--2.0-3366CC?style=flat-square&labelColor=2B3245)](LICENSE)
[![npm downloads](https://img.shields.io/npm/dm/dsh-mask?style=flat-square&labelColor=2B3245&color=CB3837)](https://www.npmjs.com/package/dsh-mask)
[![dshfind](https://dshfind.com/api/badge/PerryLink/dsh-mask?metric=downloads)](https://dshfind.com/plugins/PerryLink/dsh-mask?ref=badge)

**在个人数据抵达模型之前完成脱敏——恢复表只留在你自己的机器上。**
*PII masking middleware for DeepSeek Harness: regex-masks Mainland-China phones and IDs, emails, bank cards, keys, and opt-in IPs before model calls, keeping the restore table host-side with `/mask` and `mask_test`.*

> **隐私双轴声明**：`轴1 执行隔离：Plugin Local-Only（插件零外联）` × `轴2 端到端数据边界：Egress: Unknown (Host-Managed)`（端到端是否出境取决于 DSH 宿主机所接模型端点）。  
> **脱敏边界明示**：当前仅提供**结构化 PII 正则脱敏**（手机号、邮箱、身份证、银行卡、密钥、可选 IP）；自由文本中的**姓名、诊断、地址未脱敏**，请勿视为端到端全量匿名化或 `E2E-Airgapped`。

<!-- automd:compat -->
DSH `>=0.4.0-rc.1 <0.5.0-0`（已验证 `0.4.1-alpha.1` PTC 默认模式） · Node `^24.22.3 || >=26.13.1` · Apache-2.0 · 社区插件，与 DeepSeek 官方无关 · 简体中文 | [English](README-en.md) | [繁體中文](README-zh-TW.md) | [日本語](README-ja.md) | [한국어](README-ko.md) | [हिन्दी](README-hi.md) | [Español](README-es.md) | [Português](README-pt.md) | [Français](README-fr.md) | [Deutsch](README-de.md) | [Русский](README-ru.md)
<!-- /automd:compat -->

<!-- automd:npm-downloads -->
> npm 累计下载量：**17,088**（2026-08-17 至 2026-12-21，[官方 API 核验](https://api.npmjs.org/downloads/point/2026-08-17:2026-12-21/dsh-mask)；npm 官方口径，含 CI/镜像/爬虫）
<!-- /automd:npm-downloads -->

```sh
dsh plugin --profile web add dsh-mask
```

![dsh-mask 在 DeepSeek Harness Web UI 插件详情页中的真实运行状态](docs/assets/dsh-mask-plugins-card-2026-12-13.png)

## 简介

`dsh-mask` 是面向 DeepSeek Harness 的纯主机端 PII 遮罩中间件。在用户消息进入模型之前（`agent/pre-step`）以及可选的工具结果回喂之前（`tools/post-execute`），它将电话、邮箱、身份证、银行卡、密钥与可选 IP 替换为 `<PHONE_1>` 等可逆占位符；真实原文只保存在本机内存与受控 `dsh_mask` 存储域中，绝不进入会话日志。纯正则实现、零外部依赖、零网络请求。

## 快速上手

### 1. 安装插件

```sh
dsh plugin --profile web add dsh-mask
```

### 2. 按需配置脱敏实体

默认开箱即用；如需追加 IP 或同时覆盖工具输出，可在 profile 中配置：

```yaml
- insert:
    - id: mask
      name: dsh-mask
      config:
        entities: [phone, email, id-card, bank-card, key, ip]
        scope: [messages, tools]
```

### 3. 查看统计与显式还原

> **前 5 分钟无焦虑验活卡**：① 默认开箱即用，仅在本地正则脱敏手机号/邮箱/身份证/银行卡/密钥；② 首次验活可直接输入 `/mask status` 或让模型调用 `mask_test` 试跑一条虚构手机号；③ **两个常见避坑**：请勿把 `mode` 设为 `regex+ner`（无内置 NER，加载时会直接报错失败）；若运行在无持久化存储的裸 profile 下，恢复表会静默退化为仅内存保存（重启即清空）。

```text
> /mask status
> /mask restore <PHONE_1>
```

还原后的原文会写入 `0600` 权限的受控文件，命令结果与会话日志中只保留文件路径与占位符名称。


### 从 DSH Desktop 市场安装

所有 PerryLink 插件均可在 DSH Desktop 内置市场中浏览：**市场 → 来源 → 添加来源 → 粘贴** `https://perrylink-dsh-catalog.perrylink.workers.dev/catalog-source.json` **→ 选中**。安装仍需通过市场的 npm 身份校验与你的确认。

## 核心能力

- **模型边界自动脱敏**：拦截 `agent/pre-step`（及可选 `tools/post-execute`），将敏感实体重写为带编号占位符后再落盘和送给模型。
- **主机侧受控恢复表**：`占位符 → 原文` 映射仅驻留内存与受控 `dsh_mask` 存储域（支持按会话 `maxRestoreEntriesPerSession` 与全局 `maxSessions` 有界淘汰），会话日志与 `mask/applied` 审计事件均不含明文。
- **安全文件还原**：`/mask restore <text>` 将还原结果写入 `0700` 目录下的 `0600` 单会话文件，避免明文回流到对话历史。
- **本地离线涉敏自检与 OOXML 旁路扫描**：新增 `dsh-mask/core`、`/mask audit`、`mask_scan_text` 与 `mask_scan_file`，支持身份证/银行卡/统一社会信用代码校验位验真、国家秘密标识（`绝密/机密/秘密★`）不可豁免硬阻断与《保守国家秘密法》断网+上报提示、DOCX/XLSX/PPTX 修订删除/元数据/隐藏表/演讲者备注与 XXE 前置阻断，以及零二次泄露脱敏预览和哈希基线。
- **双门禁离线证明**：通过 `node scripts/verify-offline.mjs`（静态导入扫描 + 运行时 `net-blackhole.mjs` 网络黑洞）验证零外联。
- **可复现正则基准**：仓库自带 `benchmark/RESULTS.md`（108 个合成样本，phone/email/id-card/bank-card/key F1 为 `1.000`，可选 ip 为 `0.833`），可通过 `node benchmark/run.mjs` 直接复现。

## 工作原理

![dsh-mask 数据流：用户消息经 agent/pre-step 打码、模型仅见占位符、/mask restore 写入 0600 受控文件](docs/assets/dsh-mask-flow-v4-light.svg)

1. 用户输入或工具结果在进入模型前由正则引擎扫描匹配，命中项替换为会话内唯一占位符，并把映射登记到主机侧恢复表。
2. 仅占位符文本进入模型请求与会话持久化日志；审计事件 `mask/applied` 仅记录替换计数与类型分布。
3. 需要取回原文时，由用户显式执行 `/mask restore <text>`，插件查表并写入受控本地文件，对话中仅回显文件路径。完整架构见 [ARCHITECTURE.md](ARCHITECTURE.md)。

## 命令、工具与界面

| 入口 | 类型 | 是否回显原文 | 用途 |
|---|---|---|---|
| `/mask status` | 斜杠命令 | 永不 | 查看当前会话启用状态、累计替换数与类型分布 |
| `/mask on` / `/mask off` | 斜杠命令 | 永不 | 运行时切换当前会话的脱敏开关（不影响其他会话） |
| `/mask audit <text>` | 斜杠命令 | 永不（仅脱敏预览） | 本地离线涉敏自检，检出国家秘密标识硬阻断并提示处置流程 |
| `/mask restore <text>` | 斜杠命令 | 仅写入 `0600` 文件 | 按当前会话恢复表还原占位符并交付受控文件路径 |
| `mask_test` | 模型工具 | 永不 | 对输入文本试跑脱敏规则，返回占位符结果与命中统计 |
| `mask_scan_text` | 模型工具 | 永不（仅脱敏预览） | 本地离线涉敏文本审计（含校验位验真、内幕词近邻与脱敏后复检） |
| `mask_scan_file` | 模型工具 | 永不（仅脱敏预览） | 本地离线文件与 OOXML（`.docx`/`.xlsx`/`.pptx`）旁路审计 |

## 配置

下表列出最常用的 6 项核心配置；全部 11 项完整参数与默认值见 [docs/configuration.md](docs/configuration.md)。

| 键 | 默认值 | 说明 |
|---|---|---|
| `enabled` | `true` | 总开关；为 `false` 时卸载监听器、`/mask` 命令与 `mask_test` 工具 |
| `mode` | `'regex'` | 检测模式；当前仅实现 `regex`（`regex+ner` 预留并在加载时显式失败） |
| `entities` | `['phone', 'email', 'id-card', 'bank-card', 'key']` | 要遮罩的 PII 类型；`ip` 为可选正则项 |
| `scope` | `['messages']` | 遮罩作用域：`messages` 覆盖 `agent/pre-step`，`tools` 覆盖 `tools/post-execute` |
| `persistRestoreTable` | `true` | 是否将恢复表持久化到受控 `dsh_mask` 存储域（`false` = 仅内存） |
| `restoreDir` | `''` | `/mask restore` 交付目录；留空默认 `os.tmpdir()/dsh-mask-restore`（`0700` 目录、`0600` 文件） |

## 安全边界、权限与已知限制

- **执行隔离与端到端边界**：插件本身零外联（`network:none`、`credentials:none`、`filesystem:read/write`、`storage-domain:read/write`、`session-log:read`），但端到端数据边界为 `Egress: Unknown (Host-Managed)`，取决于宿主机模型配置，不构成 `E2E-Airgapped` 自证。详情见 [SECURITY.md](SECURITY.md)。
- **脱敏边界（仅结构化 PII 正则脱敏）**：仅覆盖中国大陆手机号、邮箱、身份证、银行卡、密钥与可选 IP；**姓名、诊断、地址未脱敏**（未内置外部 NER 模型，不识别自由文本人名、病历诊断与详细住址）。
- **无 storage 栈降级**：在未组合 `storageDomain` 的 bare profile 上插件仍正常遮罩，但恢复表自动降级为仅内存（重启后清空）并输出一次性可见告警。
- **共享事件直通**：所有共享钩子均通过 `next()` 委托，不短路其他插件链条。

## 兼容性

- **DeepSeek Harness**：`>=0.4.0-rc.1 <0.5.0-0`。
- **Node.js**：`^24.22.3 || >=26.13.1`。
- **Cordis / Schemastery**：`@deepseek-ai/cordis ^4.0.5 || ~4.2.0-alpha.3`、`@deepseek-ai/schemastery ^3.18.5 || ~3.20.0-alpha.3`。
- **纯 ESM**：无构建步骤、零原生编译依赖，支持 Linux、macOS 与 Windows。

## 扩展与进阶

- **覆盖工具返回结果**：将 `scope` 设为 `[messages, tools]`，可在读取本地日志、数据库查询或外部接口返回后同步脱敏再回喂模型。
- **内存隔离模式**：对极高敏感度会话可将 `persistRestoreTable` 设为 `false`，确保恢复表仅存进程内存、会话结束或进程退出即彻底销毁。
- **复现基准测试**：运行 `node benchmark/run.mjs` 可在本地复现各实体类型的精确率、召回率与 F1 指标。

## FAQ

**原文到底存在哪？会不会被写进会话日志？**
恢复表仅存本机内存与（开启 `persistRestoreTable` 时的）受控 `dsh_mask` 存储域，绝不写入会话日志。唯一落盘的明文副本是用户显式执行 `/mask restore` 时生成的 `0600` 文件。

**能识别自然语言里的中文姓名和家庭住址吗？**
当前仅实现 `regex` 模式，聚焦结构化敏感数据（电话、邮箱、身份证、银行卡、密钥、可选 IP）；`mode: 'regex+ner'` 属于预留配置，加载时会明确报错而非静默放行。

**会影响已安装的其他插件吗？**
不会。工具与命令均带命名空间，不注册客户端 slot 或 `webServer` 路由，共享事件一律调用 `next()` 向下传递。

## 生态与互操作

- 搭配 **[dsh-observe](https://github.com/PerryLink/dsh-observe)**：`dsh-mask` 在模型与会话边界前置遮罩通用 PII，`dsh-observe` 在遥测导出前进一步脱敏凭据，形成双层隐私防护。
- 搭配 **[dsh-permission-rules](https://github.com/PerryLink/dsh-permission-rules)**：规则拦截敏感文件读取，`dsh-mask` 兜底对话与工具输出中的 PII 泄露。
- 完整 99 个 PerryLink DSH 插件清单见 [docs/family.md](docs/family.md)。

## 开发与许可证

```sh
pnpm install
pnpm run check
```

变更记录见 [CHANGELOG.md](CHANGELOG.md)，架构说明见 [ARCHITECTURE.md](ARCHITECTURE.md)，第三方许可声明见 [THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md)。本项目采用 [Apache-2.0](LICENSE) 许可证开源。

<!-- automd:footer -->
<!-- /automd:footer -->
