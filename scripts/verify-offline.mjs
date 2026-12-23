#!/usr/bin/env node
// scripts/verify-offline.mjs — 静态导入扫描 + 运行时网络黑洞双门禁校验。

import fs from 'node:fs'
import path from 'node:path'
import { spawnSync } from 'node:child_process'
import { fileURLToPath, pathToFileURL } from 'node:url'

const REPO = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const FORBIDDEN_PATTERNS = [
  /from\s+['"]node:(?:http|http2|https|net|tls|dgram|dns)['"]/u,
  /import\s*\(\s*['"]node:(?:http|http2|https|net|tls|dgram|dns)['"]\s*\)/u,
  /\bfetch\s*\(/u,
  /\bnew\s+WebSocket\s*\(/u,
]

function scanDir(dir, out = []) {
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name)
    if (entry.isDirectory()) scanDir(full, out)
    else if (entry.name.endsWith('.mjs') || entry.name.endsWith('.js')) out.push(full)
  }
  return out
}

const binDir = path.join(REPO, 'bin')
const files = [
  path.join(REPO, 'index.mjs'),
  ...scanDir(path.join(REPO, 'lib')),
  ...(fs.existsSync(binDir) ? scanDir(binDir) : []),
]
const violations = []
for (const file of files) {
  const src = fs.readFileSync(file, 'utf8')
  for (const pattern of FORBIDDEN_PATTERNS) {
    if (pattern.test(src)) {
      violations.push(`${path.relative(REPO, file)} matched ${pattern}`)
    }
  }
}

if (violations.length > 0) {
  console.error('OFFLINE_STATIC_GATE_FAIL:\n' + violations.map((v) => '  - ' + v).join('\n'))
  process.exit(1)
}

const blackholeUrl = pathToFileURL(path.join(REPO, 'scripts', 'net-blackhole.mjs')).href
const runtimeRes = spawnSync(
  process.execPath,
  ['--import', blackholeUrl, '--test', path.join(REPO, 'test', 'audit-offline.test.mjs')],
  { stdio: 'inherit', cwd: REPO },
)
if (runtimeRes.status !== 0) {
  console.error('OFFLINE_RUNTIME_GATE_FAIL')
  process.exit(runtimeRes.status ?? 1)
}

console.log(`OK verify:offline passed (${files.length} source files static-verified + runtime net-blackhole passed)`)
