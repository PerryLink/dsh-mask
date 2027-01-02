# dsh-mask

**在個人資料抵達模型之前完成脫敏——恢復表僅保留在你自己的機器上。**

> **隱私雙軸聲明**：`軸1 執行隔離：Plugin Local-Only（外掛零外聯）` × `軸2 端到端資料邊界：Egress: Unknown (Host-Managed)`（端到端是否出境取決於 DSH 宿主機所接模型端點）。
> **脫敏邊界明示**：目前僅提供**結構化 PII 正則脫敏**（手機號、信箱、身分證、銀行卡、金鑰、可選 IP）；自由文本中的**姓名、診斷、地址未脫敏**，請勿視為端到端全量匿名化。

DSH `>=0.4.0-rc.1 <0.5.0-0`（已驗證 `0.4.1-alpha.1` PTC 預設模式） · Node `^24.22.3 || >=26.13.1` · Apache-2.0 · 社群外掛，與 DeepSeek 官方無關 · [简体中文](README.md) | [English](README-en.md) | 繁體中文 | [日本語](README-ja.md) | [한국어](README-ko.md) | [हिन्दी](README-hi.md) | [Español](README-es.md) | [Português](README-pt.md) | [Français](README-fr.md) | [Deutsch](README-de.md) | [Русский](README-ru.md)

```sh
dsh plugin --profile web add dsh-mask
```

![dsh-mask 在 DeepSeek Harness Web UI 外掛詳情頁中的實際執行狀態](docs/assets/dsh-mask-plugins-card-2026-12-13.png)

## 簡介

`dsh-mask` 是面向 DeepSeek Harness 的純主機端 PII 遮罩中介軟體。在使用者訊息進入模型之前（`agent/pre-step`）與可選的工具結果回傳之前（`tools/post-execute`），將電話、信箱、身分證、銀行卡、金鑰與可選 IP 替換為可逆佔位符；真實原文僅保留於本機記憶體與受控 `dsh_mask` 儲存域，絕不進入會話日誌。

## 快速上手

1. 安裝外掛：

```sh
dsh plugin --profile web add dsh-mask
```

2. 預設開箱即用；如需追加 `ip` 或覆蓋工具輸出，可在 profile 設定 `entities` 與 `scope`。
3. 透過 `/mask` 指令查看統計（`/mask status`）、顯式還原（`/mask restore <PHONE_1>`），或呼叫 `mask_test` 試跑規則。

## 核心能力

- **模型邊界自動脫敏**：攔截 `agent/pre-step` 與可選 `tools/post-execute`，送出前轉為編號佔位符。
- **主機側受控恢復表**：映射僅駐留記憶體與受控 `dsh_mask` 儲存域，會話日誌與審計事件不含明文。
- **安全檔案還原**：`/mask restore <text>` 寫入 `0700` 目錄下的 `0600` 受控檔案，對話僅顯示路徑。
- **本地離線涉敏自檢與 OOXML 旁路掃描**：提供 `/mask audit`、`mask_scan_text` 與 `mask_scan_file`。
- **雙門禁離線證明與可複現基準**：`scripts/verify-offline.mjs` 驗證零外聯，`benchmark/run.mjs` 可複現各實體 F1。

## 工作原理

![dsh-mask 資料流：經 agent/pre-step 打碼、模型僅見佔位符、/mask restore 寫入 0600 受控檔案](docs/assets/dsh-mask-flow-v4-light.svg)

1. 訊息或工具輸出進入模型前由正則引擎掃描並替換為會話內唯一佔位符，同時登記恢復表。
2. 僅佔位符進入模型請求與會話日誌，審計事件僅記錄計數與類型分布。
3. 執行 `/mask restore <text>` 時查表寫入受控本地檔案，詳見 [ARCHITECTURE.md](ARCHITECTURE.md)。

## 命令、工具與介面

- **斜線命令**：`/mask`（`/mask status`、`/mask on`、`/mask off`、`/mask audit <text>`、`/mask restore <text>`）。
- **模型工具**：`mask_test`、`mask_scan_text`、`mask_scan_file`。

## 配置

核心設定鍵（全部 11 項詳見 [docs/configuration.md](docs/configuration.md)）：

| 鍵 | 預設值 | 說明 |
| --- | --- | --- |
| `enabled` | `true` | 總開關；關閉時卸載監聽器、`/mask` 命令與 `mask_test` 工具 |
| `mode` | `'regex'` | 偵測模式；目前僅實作 `regex`（`regex+ner` 預留並顯式報錯） |
| `entities` | `['phone', 'email', 'id-card', 'bank-card', 'key']` | 遮罩的 PII 類型；`ip` 為可選項目 |
| `scope` | `['messages']` | 遮罩作用域：`messages` 與 `tools` |
| `persistRestoreTable` | `true` | 是否將恢復表持久化至受控 `dsh_mask` 儲存域 |
| `restoreDir` | `''` | `/mask restore` 交付目錄；留空預設為系統暫存目錄下的 `0700` 目錄 |

## 安全邊界、權限與已知限制

- 外掛本身零外聯（`network:none`、`credentials:none`），端到端邊界取決於宿主模型端點；詳見 [SECURITY.md](SECURITY.md)。
- 僅覆蓋結構化正則 PII；自由文本中的姓名、診斷與地址未脫敏。
- 在無持久化儲存棧的 bare profile 上自動降級為僅記憶體模式並輸出提示。

## 相容性

- **DeepSeek Harness**：`>=0.4.0-rc.1 <0.5.0-0`。
- **Node.js**：`^24.22.3 || >=26.13.1`。
- 純 ESM、零原生編譯依賴，支援 Linux、macOS 與 Windows。

## 擴充與進階

- 將 `scope` 設為 `[messages, tools]` 可同步脫敏工具回傳結果。
- 將 `persistRestoreTable` 設為 `false` 可在極高敏感會話中強制僅記憶體保存。
- 執行 `node benchmark/run.mjs` 可本地複現正則基準。

## FAQ

- **原文會寫進會話日誌嗎？** 不會。僅佔位符進入模型與日誌，明文僅存本機恢復表或 `/mask restore` 產出的 `0600` 檔案。
- **支援自然語言人名與住址嗎？** 不支援。目前僅實作結構化 `regex` 模式。
- **會干擾其他外掛嗎？** 不會。所有共享事件皆透過 `next()` 向下傳遞。

## 生態與互操作

可搭配 `dsh-observe` 與 `dsh-permission-rules` 建立多層隱私防護，完整清單見 [docs/family.md](docs/family.md)。

## 開發與授權條款

```sh
pnpm install
pnpm run check
```

變更紀錄見 [CHANGELOG.md](CHANGELOG.md)，採用 [Apache-2.0](LICENSE) 授權。社群外掛，與 DeepSeek 官方無關。
