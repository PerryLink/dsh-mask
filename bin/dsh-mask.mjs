#!/usr/bin/env node
// bin/dsh-mask.mjs — dsh-mask 独立离线 CLI（严格 network:none，绝不回显原始明文）。
// 用法：
//   dsh-mask audit <file|-> [--json] [--baseline <path>] [--write-baseline <path>]
//   dsh-mask --help

import fs from 'node:fs/promises'
import path from 'node:path'
import { createBaseline, scanFile, scanText } from '../lib/audit.mjs'

function printHelp() {
  process.stdout.write(
    [
      'dsh-mask (offline DLP audit CLI — network:none)',
      '',
      'Usage:',
      '  dsh-mask audit <file|-> [--json] [--baseline <path>] [--write-baseline <path>]',
      '  dsh-mask --help',
      '',
      'Exit codes:',
      '  0  No blocking findings (clean or advisory warnings only)',
      '  2  Blocked (DLP-001 state-secret mark, XXE, or hard-block secret detected)',
      '  1  Invalid arguments or I/O error',
      '',
    ].join('\n'),
  )
}

async function readStdinUtf8() {
  const chunks = []
  for await (const chunk of process.stdin) {
    chunks.push(typeof chunk === 'string' ? Buffer.from(chunk, 'utf8') : chunk)
  }
  return Buffer.concat(chunks).toString('utf8')
}

async function loadBaselineHashes(baselinePath) {
  try {
    const raw = await fs.readFile(path.resolve(baselinePath), 'utf8')
    const parsed = JSON.parse(raw)
    if (Array.isArray(parsed?.hashes)) return parsed.hashes.filter((h) => typeof h === 'string')
  } catch {
    // Missing or unreadable baseline is treated as empty
  }
  return []
}

async function runAudit(args) {
  let target = null
  let asJson = false
  let baselinePath = null
  let writeBaselinePath = null

  for (let i = 0; i < args.length; i += 1) {
    const arg = args[i]
    if (arg === '--json') {
      asJson = true
    } else if (arg === '--baseline' && i + 1 < args.length) {
      baselinePath = args[++i]
    } else if (arg === '--write-baseline' && i + 1 < args.length) {
      writeBaselinePath = args[++i]
    } else if (!arg.startsWith('-') || arg === '-') {
      if (!target) target = arg
    } else {
      process.stderr.write(`Unknown option: ${arg}\n`)
      return 1
    }
  }

  if (!target) {
    process.stderr.write('Missing <file|-> argument. Run `dsh-mask --help` for usage.\n')
    return 1
  }

  const baselineHashes = baselinePath ? await loadBaselineHashes(baselinePath) : []
  const report =
    target === '-'
      ? scanText(await readStdinUtf8(), { baselineHashes })
      : await scanFile(path.resolve(target), { baselineHashes })

  if (writeBaselinePath) {
    const baseline = createBaseline(report)
    await fs.writeFile(path.resolve(writeBaselinePath), JSON.stringify(baseline, null, 2) + '\n', { encoding: 'utf8', mode: 0o600 })
  }

  if (asJson) {
    process.stdout.write(JSON.stringify(report, null, 2) + '\n')
  } else {
    const lines = [
      `dsh-mask audit (${target}): blocked=${report.blocked} findings=${report.findings.length}`,
    ]
    if (report.urgentProcedure) {
      lines.push(report.urgentProcedure)
    }
    for (const f of report.findings) {
      lines.push(`- [${f.severity.toUpperCase()}] ${f.ruleId} (${f.preview}) fp=${f.fingerprint}`)
    }
    if (report.disclaimer) {
      lines.push(`Note: ${report.disclaimer}`)
    }
    process.stdout.write(lines.join('\n') + '\n')
  }

  return report.blocked ? 2 : 0
}

async function main() {
  const argv = process.argv.slice(2)
  if (argv.length === 0 || argv.includes('--help') || argv.includes('-h')) {
    printHelp()
    process.exit(0)
  }
  const [cmd, ...rest] = argv
  if (cmd !== 'audit') {
    process.stderr.write(`Unknown command: ${cmd}. Supported: audit\n`)
    process.exit(1)
  }
  try {
    const code = await runAudit(rest)
    process.exit(code)
  } catch (err) {
    process.stderr.write(`dsh-mask error: ${err instanceof Error ? err.message : String(err)}\n`)
    process.exit(1)
  }
}

await main()
