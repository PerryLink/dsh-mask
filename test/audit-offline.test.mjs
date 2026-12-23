import test from 'node:test'
import assert from 'node:assert/strict'
import { deflateRawSync } from 'node:zlib'
import {
  STATE_SECRET_WARNING,
  createBaseline,
  scanOoxmlBuffer,
  scanText,
  verifyPostMask,
} from '../lib/audit.mjs'

function buildMinimalZip(entries) {
  const localParts = []
  const centralParts = []
  let offset = 0

  for (const { name, content } of entries) {
    const nameBuf = Buffer.from(name, 'utf8')
    const rawBuf = Buffer.from(content, 'utf8')
    const compBuf = deflateRawSync(rawBuf)

    const local = Buffer.alloc(30 + nameBuf.length)
    local.writeUInt32LE(0x04034b50, 0)
    local.writeUInt16LE(20, 4)
    local.writeUInt16LE(0, 6)
    local.writeUInt16LE(8, 8)
    local.writeUInt32LE(compBuf.length, 18)
    local.writeUInt32LE(rawBuf.length, 22)
    local.writeUInt16LE(nameBuf.length, 26)
    local.writeUInt16LE(0, 28)
    nameBuf.copy(local, 30)
    localParts.push(local, compBuf)

    const central = Buffer.alloc(46 + nameBuf.length)
    central.writeUInt32LE(0x02014b50, 0)
    central.writeUInt16LE(20, 4)
    central.writeUInt16LE(20, 6)
    central.writeUInt16LE(0, 8)
    central.writeUInt16LE(8, 10)
    central.writeUInt32LE(compBuf.length, 20)
    central.writeUInt32LE(rawBuf.length, 24)
    central.writeUInt16LE(nameBuf.length, 28)
    central.writeUInt32LE(offset, 42)
    nameBuf.copy(central, 46)
    centralParts.push(central)

    offset += local.length + compBuf.length
  }

  const centralBuf = Buffer.concat(centralParts)
  const eocd = Buffer.alloc(22)
  eocd.writeUInt32LE(0x06054b50, 0)
  eocd.writeUInt16LE(entries.length, 8)
  eocd.writeUInt16LE(entries.length, 10)
  eocd.writeUInt32LE(centralBuf.length, 12)
  eocd.writeUInt32LE(offset, 16)

  return Buffer.concat([...localParts, centralBuf, eocd])
}

test('DLP-001 state secret mark triggers hard block and cannot be ignored by baseline or inline comment', () => {
  const text = '密级：机密★20年 // dsh-mask-ignore-line\n联系电话：13800138000'
  const first = scanText(text)
  assert.equal(first.blocked, true)
  assert.equal(first.stateSecretDetected, true)
  assert.equal(first.urgentProcedure, STATE_SECRET_WARNING)
  assert.ok(first.findings.some((f) => f.ruleId === 'DLP-001'))

  // 零二次泄露断言：报告 JSON 中不得出现完整明文手机号
  assert.equal(JSON.stringify(first).includes('13800138000'), false)

  // 基线不得豁免 DLP-001，但可豁免手机号
  const baseline = createBaseline(first)
  const second = scanText(text, { baselineHashes: baseline.hashes })
  assert.equal(second.blocked, true)
  assert.ok(second.findings.some((f) => f.ruleId === 'DLP-001'))
  assert.equal(second.findings.some((f) => f.ruleId === 'DLP-004'), false)
})

test('DLP-002/004/008/009 detect valid ID, phone, CN name co-occurrence and insider proximity', () => {
  const sample = [
    '申请人：张伟',
    '身份证：11010519491231002X',
    '手机：13912345678',
    '未公开的重组方案预计使净利润大幅增长',
  ].join('\n')
  const report = scanText(sample)
  const ids = new Set(report.findings.map((f) => f.ruleId))
  assert.ok(ids.has('DLP-002'))
  assert.ok(ids.has('DLP-004'))
  assert.ok(ids.has('DLP-008'))
  assert.ok(ids.has('DLP-009'))

  const post = verifyPostMask('申请人：<PERSON_1>\n身份证：<ID_CARD_1>\n手机：<PHONE_1>')
  assert.equal(post.clean, true)
})

test('OOXML scanner detects w:del, core.xml metadata, hidden sheet, and blocks XXE', () => {
  const zip = buildMinimalZip([
    { name: 'word/document.xml', content: '<w:document><w:body><w:del><w:t>13800138000</w:t></w:del></w:body></w:document>' },
    { name: 'docProps/core.xml', content: '<cp:coreProperties><dc:creator>Alice</dc:creator></cp:coreProperties>' },
    { name: 'xl/workbook.xml', content: '<workbook><sheets><sheet name="Secret" state="veryHidden"/></sheets></workbook>' },
  ])
  const report = scanOoxmlBuffer(zip)
  const ids = new Set(report.findings.map((f) => f.ruleId))
  assert.ok(ids.has('DLP-010'))
  assert.ok(ids.has('DLP-011'))
  assert.ok(ids.has('DLP-012'))
  assert.ok(ids.has('DLP-004'))

  const xxeZip = buildMinimalZip([
    { name: 'word/document.xml', content: '<!DOCTYPE foo [<!ENTITY xxe SYSTEM "file:///etc/passwd">]><w:document/>' },
  ])
  const xxeReport = scanOoxmlBuffer(xxeZip)
  assert.equal(xxeReport.blocked, true)
  assert.ok(xxeReport.findings.some((f) => f.ruleId === 'DLP-XXE'))
})

test('standalone CLI bin/dsh-mask.mjs audits stdin offline, exits 2 on DLP-001, and leaks zero plaintext', async () => {
  const { spawnSync } = await import('node:child_process')
  const { fileURLToPath } = await import('node:url')
  const path = await import('node:path')
  const cliPath = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', 'bin', 'dsh-mask.mjs')

  const blocked = spawnSync(process.execPath, [cliPath, 'audit', '-', '--json'], {
    input: '密级：机密★20年\n手机：13800138000',
    encoding: 'utf8',
  })
  assert.equal(blocked.status, 2)
  assert.equal(blocked.stdout.includes('13800138000'), false)
  const parsed = JSON.parse(blocked.stdout)
  assert.equal(parsed.blocked, true)
  assert.ok(parsed.findings.some((f) => f.ruleId === 'DLP-001'))

  const clean = spawnSync(process.execPath, [cliPath, 'audit', '-', '--json'], {
    input: '普通公开测试文档，不含敏感字段。',
    encoding: 'utf8',
  })
  assert.equal(clean.status, 0)
  assert.equal(JSON.parse(clean.stdout).blocked, false)
})
