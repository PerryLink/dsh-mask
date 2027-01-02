// scripts/verify-readmes.mjs — 11 语 README 一致性门（CI 与本地共用）。
import { readFileSync, existsSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import path from 'node:path'

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const FILES = [
  'README.md',
  'README-en.md',
  'README-zh-TW.md',
  'README-ja.md',
  'README-ko.md',
  'README-hi.md',
  'README-es.md',
  'README-pt.md',
  'README-fr.md',
  'README-de.md',
  'README-ru.md',
]

let failed = 0
for (const file of FILES) {
  const filePath = path.join(ROOT, file)
  if (!existsSync(filePath)) {
    console.log(`MISSING  ${file}`)
    failed += 1
    continue
  }
  const text = readFileSync(filePath, 'utf8')
  const checks = [
    ['title', text.includes('# dsh-mask')],
    ['lang link', file === 'README.md' ? text.includes('[English](README-en.md)') : text.includes('[简体中文](README.md)')],
    ['install cmd', text.includes('dsh plugin --profile')],
    ['license link', text.includes('[Apache-2.0](LICENSE)') || text.includes('[LICENSE](LICENSE)')],
    ['command token', /`\/mask`/.test(text)],
    ['mask test tool token', /`mask_test`/.test(text)],
    ['config mode token', /`mode`/.test(text)],
    ['config entities token', /`entities`/.test(text)],
    ['config persist token', /`persistRestoreTable`/.test(text)],
    ['trailing newline', text.endsWith('\n') && !text.endsWith('\n\n')],
  ]
  const bad = checks.filter(([, ok]) => !ok).map(([name]) => name)
  if (bad.length === 0) console.log(`OK       ${file} (${text.length} chars)`)
  else {
    console.log(`FAIL     ${file}: ${bad.join(', ')}`)
    failed += 1
  }
}
console.log(failed === 0 ? 'ALL PASS' : `${failed} file(s) failed`)
process.exit(failed === 0 ? 0 : 1)
