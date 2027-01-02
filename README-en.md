# dsh-mask

[![npm](https://img.shields.io/npm/v/dsh-mask?style=flat-square&labelColor=2B3245&color=CB3837)](https://www.npmjs.com/package/dsh-mask)
[![CI](https://img.shields.io/github/actions/workflow/status/PerryLink/dsh-mask/ci.yml?branch=main&label=CI&style=flat-square&labelColor=2B3245)](https://github.com/PerryLink/dsh-mask/actions/workflows/ci.yml)
[![License](https://img.shields.io/badge/license-Apache--2.0-3366CC?style=flat-square&labelColor=2B3245)](LICENSE)
[![npm downloads](https://img.shields.io/npm/dm/dsh-mask?style=flat-square&labelColor=2B3245&color=CB3837)](https://www.npmjs.com/package/dsh-mask)
[![dshfind](https://dshfind.com/api/badge/PerryLink/dsh-mask?metric=downloads)](https://dshfind.com/plugins/PerryLink/dsh-mask?ref=badge)

**Anonymize personal data at the model boundary — keep the restore table exclusively on your host.**
*PII masking middleware for DeepSeek Harness: regex-masks Mainland-China phones and IDs, emails, bank cards, keys, and opt-in IPs before model calls, keeping the restore table host-side with `/mask` and `mask_test`.*

> **Dual-Axis Privacy Notice**: `Axis 1 Execution Isolation: Plugin Local-Only (zero plugin egress)` × `Axis 2 E2E Data Boundary: Egress: Unknown (Host-Managed)` (whether session/tool text leaves the machine depends on the DSH host model endpoint; not an `E2E-Airgapped` guarantee).  
> **Masking Boundary**: **Structured regex PII masking only** (phone, email, ID card, bank card, key, opt-in IP). **Personal names, medical diagnoses, and street addresses in free text are NOT masked.**

<!-- automd:compat -->
DSH `>=0.4.0-rc.1 <0.5.0-0` (verified `v0.4.0-rc.1`) · Node `>=24.9.0 <25 || >=26.13.1` · Apache-2.0 · Community plugin, unaffiliated with DeepSeek · [简体中文](README.md) | English | [繁體中文](README-zh-TW.md) | [日本語](README-ja.md) | [한국어](README-ko.md) | [हिन्दी](README-hi.md) | [Español](README-es.md) | [Português](README-pt.md) | [Français](README-fr.md) | [Deutsch](README-de.md) | [Русский](README-ru.md)
<!-- /automd:compat -->

<!-- automd:npm-downloads -->
> npm total downloads: **17,088** (2026-08-17 to 2026-12-21, [official API](https://api.npmjs.org/downloads/point/2026-08-17:2026-12-21/dsh-mask); raw npm count incl. CI/mirrors/bots)
<!-- /automd:npm-downloads -->

```sh
dsh plugin --profile web add dsh-mask
```

![Real DSH Web UI screenshot showing dsh-mask Running in Plugins -> Installed](docs/assets/dsh-mask-plugins-card-2026-12-13.png)

## Overview

`dsh-mask` is a host-side PII masking middleware for DeepSeek Harness. Before messages reach the model (`agent/pre-step`)—and optionally before tool outputs are fed back (`tools/post-execute`)—it rewrites phones, emails, ID cards, bank cards, API keys, and opt-in IPs into reversible placeholders like `<PHONE_1>`. Plaintext values stay strictly in host memory and the controlled `dsh_mask` storage domain, never entering session logs. Pure regex, zero runtime dependencies, zero network calls.

## Quick Start

### 1. Install the plugin

```sh
dsh plugin --profile web add dsh-mask
```

### 2. Configure entities and scope (optional)

Works out of the box; to include IPs or mask tool outputs as well:

```yaml
- insert:
    - id: mask
      name: dsh-mask
      config:
        entities: [phone, email, id-card, bank-card, key, ip]
        scope: [messages, tools]
```

### 3. Inspect counts and restore explicitly

```text
> /mask status
> /mask restore <PHONE_1>
```

Restored plaintext is written to a `0600` file on disk; only the file path and placeholder names appear in command output and session logs.

> **First-5-Minute Verification**:
> - **Quick check**: Run `/mask status` in chat, or ask the model to call `mask_test` on a synthetic phone/email string to verify `<PHONE_1>` placeholder substitution.
> - **Persistence note**: In bare profiles without persistent storage configured, the restore table lives in host memory only and clears on restart.
> - **Masking scope**: Uses pure structured regex only (no NER model) — free-text personal names, diagnoses, and street addresses are not masked.

## Core Capabilities

- **Model-Boundary Masking**: Intercepts `agent/pre-step` (and optionally `tools/post-execute`) so only placeholder text is persisted or sent to the LLM.
- **Host-Side Controlled Restore Table**: Stores `placeholder → plaintext` mappings in memory and the `dsh_mask` storage domain (bounded by `maxRestoreEntriesPerSession` and `maxSessions`); `mask/applied` audit events log only counts and entity types.
- **Safe File Delivery**: `/mask restore <text>` delivers unmapped plaintext into a single per-session `0600` file inside a `0700` directory, keeping plaintext out of chat transcripts.
- **Offline Local DLP Self-Check & OOXML Side-Channel Scan**: Ships `dsh-mask/core`, `/mask audit`, `mask_scan_text`, and `mask_scan_file` with checksum-verified CN ID/bank/USCC detection, non-overridable state-secret mark (`DLP-001`) hard-blocking, bounded OOXML (`w:del`, `docProps/core.xml`, hidden sheets, speaker notes, XXE guard) inspection, hash-only baselines, and post-mask verification.
- **Dual Offline Proof Gate**: `node scripts/verify-offline.mjs` enforces both static import scanning and a runtime `net-blackhole.mjs` hook.
- **Reproducible Regex Benchmark**: Ships `benchmark/RESULTS.md` (108 synthetic samples; F1 `1.000` on phone/email/id-card/bank-card/key and `0.833` on opt-in IP), reproducible via `node benchmark/run.mjs`.

## How It Works

![dsh-mask data flow: user messages masked at agent/pre-step, model sees placeholders only, /mask restore writes 0600 controlled file](docs/assets/dsh-mask-flow-v4-light.svg)

1. Incoming messages or tool outputs are scanned by the regex engine; matches are replaced with per-session placeholders and recorded in the host-side restore table.
2. Only masked text enters model requests and persisted session logs; `mask/applied` records replacement counts and entity distribution.
3. Explicit `/mask restore <text>` resolves placeholders from the current session table into a `0600` local file and returns only the path. See [ARCHITECTURE.md](ARCHITECTURE.md) for details.

## Commands, Tools & UI

| Surface | Kind | Echoes Plaintext? | Purpose |
|---|---|---|---|
| `/mask status` | Slash command | Never | Show enabled state, replacement total, and entity distribution |
| `/mask on` / `/mask off` | Slash command | Never | Toggle masking at runtime for the current session only |
| `/mask audit <text>` | Slash command | Never (redacted preview) | Offline local DLP self-check with state-secret hard block |
| `/mask restore <text>` | Slash command | `0600` file only | Unmap placeholders into a controlled per-session file and return its path |
| `mask_test` | Model tool | Never | Dry-run masking on a snippet and return placeholder output plus counts |
| `mask_scan_text` | Model tool | Never (redacted preview) | Offline text DLP audit with checksum validators and hash baselines |
| `mask_scan_file` | Model tool | Never (redacted preview) | Offline text & OOXML (`.docx`/`.xlsx`/`.pptx`) side-channel audit |

## Configuration

The table below lists the 6 most common settings. See [docs/configuration.md](docs/configuration.md) for all 11 keys and defaults.

| Key | Default | Description |
|---|---|---|
| `enabled` | `true` | Master toggle; `false` unloads listeners, `/mask`, and `mask_test` |
| `mode` | `'regex'` | Detection mode; only `regex` is implemented (`regex+ner` fails loudly at load) |
| `entities` | `['phone', 'email', 'id-card', 'bank-card', 'key']` | PII entity types to mask (`ip` is an opt-in regex entity) |
| `scope` | `['messages']` | Masking scope: `messages` (`agent/pre-step`) and/or `tools` (`tools/post-execute`) |
| `persistRestoreTable` | `true` | Persist restore table to the controlled `dsh_mask` storage domain (`false` = memory only) |
| `restoreDir` | `''` | Directory for `/mask restore` files; empty defaults to `os.tmpdir()/dsh-mask-restore` (`0700` dir, `0600` file) |

## Security Boundaries, Permissions & Known Limitations

- **Local-Only, Zero Network**: Declares `network:none`, `credentials:none`, `filesystem:read/write`, `storage-domain:read/write`, and `session-log:read`. See [SECURITY.md](SECURITY.md).
- **Regex Scope**: `phone` and `id-card` patterns target Mainland-China formats using shape matching (no checksum validation). External NER is not bundled, so free-text `person` and `address` entities are not matched.
- **Bare Profile Fallback**: Without a composed `storageDomain`, masking still runs normally while the restore table falls back to in-memory storage with a one-time visible warning.
- **Pass-Through Hooks**: All shared event listeners delegate via `next()` without short-circuiting other plugins.

## Compatibility

- **DeepSeek Harness**: `>=0.4.0-rc.1 <0.5.0-0`.
- **Node.js**: `>=24.9.0 <25 || >=26.13.1`.
- **Cordis / Schemastery**: `@deepseek-ai/cordis ^4.0.5 || ~4.2.0-alpha.3`, `@deepseek-ai/schemastery ^3.18.5 || ~3.20.0-alpha.3`.
- **Pure ESM**: Zero build step and zero native addons; runs on Linux, macOS, and Windows.

## Extensions & Advanced Usage

- **Mask Tool Outputs**: Set `scope: [messages, tools]` to redact PII returned by local log readers, database queries, or external APIs before feeding results back to the model.
- **Memory-Only Mode**: Set `persistRestoreTable: false` for high-sensitivity sessions so mappings vanish immediately when the process exits.
- **Run the Benchmark**: Execute `node benchmark/run.mjs` locally to reproduce precision, recall, and F1 scores across all entity types.

## FAQ

**Where is plaintext stored, and can it leak into session logs?**
The restore table lives only in host memory and (when `persistRestoreTable: true`) the controlled `dsh_mask` storage domain—never in session logs. The only plaintext file written to disk is created explicitly by `/mask restore` with mode `0600`.

**Does it detect free-text person names or street addresses?**
No. Only `regex` mode is implemented for structured PII (phones, emails, ID/bank cards, keys, opt-in IPs); `mode: 'regex+ner'` is reserved and fails loudly at startup.

**Will it conflict with other DSH plugins?**
No. Commands and tools are namespaced, no client slots or `webServer` routes are registered, and shared event hooks always pass through via `next()`.

## Ecosystem & Interoperability

- Pair with **[dsh-observe](https://github.com/PerryLink/dsh-observe)**: `dsh-mask` anonymizes PII at the model boundary while `dsh-observe` applies credential redaction before external OTLP/Langfuse export.
- Pair with **[dsh-permission-rules](https://github.com/PerryLink/dsh-permission-rules)**: gate sensitive file access with rules and backstop message/tool outputs with masking.
- See [docs/family.md](docs/family.md) for the full 99-plugin PerryLink DSH catalog.

## Development & License

```sh
pnpm install
pnpm run check
```

See [CHANGELOG.md](CHANGELOG.md), [ARCHITECTURE.md](ARCHITECTURE.md), and [THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md). Licensed under [Apache-2.0](LICENSE).

<!-- automd:footer -->
<!-- /automd:footer -->
