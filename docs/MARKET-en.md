# Mask — Host-Side PII Middleware (dsh-mask)

Host-side PII masking middleware for DeepSeek Harness: regex-masks Mainland-China phones and IDs, emails, bank cards, keys, and opt-in IPs before model calls (`agent/pre-step`) and optionally tool outputs (`tools/post-execute`), keeping the restore table exclusively on your machine and out of session logs.

## Install

```sh
dsh plugin --profile web add dsh-mask
```

## Key Capabilities

- **Automatic masking at the model boundary**: Zero-egress regex replacement into numbered placeholders.
- **Host-side restore table & safe file delivery**: Manage runtime state with `/mask status`, `/mask on|off`, and deliver restored text only via a `0600` file inside a `0700` directory using `/mask restore <text>`.
- **Offline sensitivity audit & OOXML scanning**: Includes `/mask audit`, `mask_test`, `mask_scan_text`, and `mask_scan_file` with checksum verification and DOCX/XLSX/PPTX side-channel inspection.

## Security & Compatibility

- Plugin Local-Only (`network:none`, `credentials:none`); end-to-end egress depends on your host model endpoint.
- Structured regex PII masking only; free-text names, diagnoses, and street addresses are not masked.
- Compatible with DSH `>=0.4.0-rc.1 <0.5.0-0` and Node `^24.22.3 || >=26.13.1`; Apache-2.0 licensed. Community plugin, unaffiliated with DeepSeek.
