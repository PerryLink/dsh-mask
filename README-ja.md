# dsh-mask

**個人データがモデルへ届く前にホスト側でマスキングし、復元テーブルは常にローカルに保持します。**

> **プライバシー二軸宣言**：`軸1 実行分離：Plugin Local-Only（プラグイン外信ゼロ）` × `軸2 E2E データ境界：Egress: Unknown (Host-Managed)`（外部送信の有無は DSH ホストのモデル設定に依存します）。
> **マスキング境界**：構造化 PII の**正規表現マスキングのみ**提供（電話番号・メール・身分証番号・銀行カード・シークレット鍵・任意 IP）。自由記述内の**氏名・診断名・住所は対象外**です。

DSH `>=0.4.0-rc.1 <0.5.0-0`（`0.4.1-alpha.1` PTC デフォルトモード検証済み） · Node `^24.22.3 || >=26.13.1` · Apache-2.0 · コミュニティプラグイン（DeepSeek 公式とは無関係） · [简体中文](README.md) | [English](README-en.md) | [繁體中文](README-zh-TW.md) | 日本語 | [한국어](README-ko.md) | [हिन्दी](README-hi.md) | [Español](README-es.md) | [Português](README-pt.md) | [Français](README-fr.md) | [Deutsch](README-de.md) | [Русский](README-ru.md)

```sh
dsh plugin --profile web add dsh-mask
```

![DeepSeek Harness Web UI での dsh-mask 実行状態](docs/assets/dsh-mask-plugins-card-2026-12-13.png)

## 概要

`dsh-mask` は DeepSeek Harness 向けのホスト側 PII マスキングミドルウェアです。モデル呼び出し前（`agent/pre-step`）および任意のツール出力後（`tools/post-execute`）に電話番号・メール・ID・銀行カード・キー・任意 IP を可逆プレースホルダへ置換し、原文はローカルメモリと管理ストレージ `dsh_mask` のみに保持します。

## クイックスタート

1. プラグインをインストールします：

```sh
dsh plugin --profile web add dsh-mask
```

2. 既定で即時動作します。`ip` の追加やツール出力の対象化は `entities` と `scope` で調整できます。
3. `/mask` コマンド（`/mask status`、`/mask restore <PHONE_1>`）や `mask_test` ツールで動作を確認してください。

## 主な機能

- **モデル境界での自動マスキング**：`agent/pre-step` と任意の `tools/post-execute` でプレースホルダ置換を実施。
- **ホスト側復元テーブル**：セッションログや監査イベントに平文を残さず管理ストレージで保持。
- **安全なファイル復元**：`/mask restore <text>` は `0700` ディレクトリ下の `0600` ファイルへ出力し、チャットにはパスのみ表示。
- **オフライン監査と OOXML スキャン**：`/mask audit`、`mask_scan_text`、`mask_scan_file` を提供。
- **オフライン検証とベンチマーク**：`scripts/verify-offline.mjs` と `benchmark/run.mjs` で再現可能。

## 動作の仕組み

![dsh-mask データフロー：agent/pre-step でマスキングし、/mask restore で 0600 ファイルへ出力](docs/assets/dsh-mask-flow-v4-light.svg)

1. 正規表現エンジンが送信前テキストを走査し、セッション内一意のプレースホルダへ置換して復元テーブルへ登録。
2. モデルとセッションログへはプレースホルダのみ渡されます。
3. 必要な場合のみ `/mask restore <text>` で受控ファイルへ復元します（詳細は [ARCHITECTURE.md](ARCHITECTURE.md)）。

## コマンド・ツール・UI

- **スラッシュコマンド**：`/mask`（`/mask status`、`/mask on`、`/mask off`、`/mask audit <text>`、`/mask restore <text>`）。
- **モデルツール**：`mask_test`、`mask_scan_text`、`mask_scan_file`。

## 設定

主な設定キー（全 11 項目は [docs/configuration.md](docs/configuration.md)）：

| キー | 既定値 | 説明 |
| --- | --- | --- |
| `enabled` | `true` | 全体スイッチ（無効時は `/mask` と `mask_test` を解除） |
| `mode` | `'regex'` | 検出モード（現在は `regex` のみ、`regex+ner` は予約で明示エラー） |
| `entities` | `['phone', 'email', 'id-card', 'bank-card', 'key']` | 対象 PII 種別（`ip` は任意） |
| `scope` | `['messages']` | 対象範囲：`messages` と `tools` |
| `persistRestoreTable` | `true` | 復元テーブルを `dsh_mask` ストレージへ永続化するか |
| `restoreDir` | `''` | `/mask restore` の出力先ディレクトリ |

## セキュリティ境界・権限・既知の制限

- プラグイン自体は完全オフライン（`network:none`、`credentials:none`）。詳細は [SECURITY.md](SECURITY.md) を参照。
- 構造化 PII の正規表現のみ対象であり、自由文中の氏名・診断・住所はマスクされません。
- 永続ストレージなしの裸プロファイルでは自動的にメモリ専用モードへ降格します。

## 互換性

- **DeepSeek Harness**：`>=0.4.0-rc.1 <0.5.0-0`。
- **Node.js**：`^24.22.3 || >=26.13.1`。
- 純 ESM、ネイティブビルド不要（Linux / macOS / Windows 対応）。

## 拡張と高度な使い方

- `scope: [messages, tools]` でツール返却値も一括マスキング可能。
- `persistRestoreTable: false` でプロセス終了時に復元テーブルを完全破棄。
- `node benchmark/run.mjs` で精度・再現率・F1 を再現可能。

## FAQ

- **原文はセッションログに書かれますか？** いいえ。プレースホルダのみ記録されます。
- **自然言語の氏名や住所も検出できますか？** いいえ。構造化 `regex` モードのみ対応です。
- **他のプラグインに影響しますか？** いいえ。共有フックはすべて `next()` に委譲します。

## エコシステムと相互運用性

`dsh-observe` や `dsh-permission-rules` と併用して多層プライバシー保護を構築できます（[docs/family.md](docs/family.md)）。

## 開発とライセンス

```sh
pnpm install
pnpm run check
```

変更履歴は [CHANGELOG.md](CHANGELOG.md)、ライセンスは [Apache-2.0](LICENSE) です。コミュニティプラグインであり DeepSeek 公式とは無関係です。
