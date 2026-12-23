// lib/audit.mjs — 本地离线敏感信息自检与办公文档旁路扫描引擎（零网络依赖）。
// 仅使用 Node 内置模块（node:crypto, node:fs, node:path, node:zlib），严格 network:none。

import { createHash } from 'node:crypto'
import { constants as fsConstants } from 'node:fs'
import fs from 'node:fs/promises'
import path from 'node:path'
import { inflateRawSync } from 'node:zlib'
import {
  isAnchoredHighEntropySecret,
  isValidChinaIdCard,
  isValidLuhn,
  isValidUscc,
} from './cn-validators.mjs'

export const AUDIT_DISCLAIMER =
  '仅作本地涉敏自检与脱敏初筛辅助，非涉密合规或脱密工具。'

export const STATE_SECRET_WARNING =
  '【紧急合规提示】检出疑似国家秘密标识（绝密/机密/秘密★），已硬阻断处理。请立即断开网络连接、停止上传或外发，并严格依照《中华人民共和国保守国家秘密法》（2024年修订）规定向本单位保密工作机构报告处置。本工具绝非涉密合规或脱密工具。'

const STATE_SECRET_RE = /(?:绝密|机密|秘密)\s*[★*](?:\s*\d+\s*年)?/gu
const PHONE_RE = /(?<!\d)1[3-9]\d{9}(?!\d)/gu
const ID_CARD_RE = /(?<![0-9A-Za-z])\d{17}[\dXx](?![0-9A-Za-z])/gu
const BANK_CARD_RE = /(?<!\d)(?:\d[ -]?){13,19}(?!\d)/gu
const USCC_RE = /(?<![0-9A-Za-z])[0-9A-HJ-NPQRTUWXY]{18}(?![0-9A-Za-z])/gu
const PEM_KEY_RE = /-----BEGIN (?:RSA |EC |OPENSSH |DSA )?PRIVATE KEY-----/gu
const DB_URI_RE = /\b(?:postgres|postgresql|mysql|mongodb|redis|amqp):\/\/[^:\s/@]+:[^@\s]+@[^\s]+/giu
const TOKEN_CANDIDATE_RE = /[A-Za-z0-9_+/=-]{16,}/gu
const CN_NAME_COOCCUR_RE = /(?:姓名|联系人|申请人|法定代表人|经办人|患者|客户)\s*[：:]\s*([\u4e00-\u9fa5]{2,4})/gu

const INSIDER_GROUP_A = ['未公开', '内幕', '拟收购', '业绩预告', '重组方案', '停牌']
const INSIDER_GROUP_B = ['净利润', '营收', '估值', '交易对价', '增发', '董事会']

const DEFAULT_MAX_FILE_BYTES = 20 * 1024 * 1024
const DEFAULT_MAX_DECOMPRESSED_ENTRY_BYTES = 4 * 1024 * 1024
const DEFAULT_MAX_DECOMPRESSED_TOTAL_BYTES = 16 * 1024 * 1024

/**
 * 计算零二次泄露指纹（SHA-256 前 16 字节 hex）。
 * @param {string} ruleId
 * @param {string} raw
 * @returns {string}
 */
export function fingerprintOf(ruleId, raw) {
  return 'sha256:' + createHash('sha256').update(`${ruleId}\u0000${raw}`, 'utf8').digest('hex').slice(0, 32)
}

/**
 * 生成绝不包含完整明文的脱敏预览。
 * @param {string} raw
 * @returns {string}
 */
export function redactPreview(raw) {
  const s = String(raw)
  if (s.length <= 4) return '****'
  if (s.length <= 8) return `${s.slice(0, 1)}***${s.slice(-1)}`
  return `${s.slice(0, 2)}****${s.slice(-2)}`
}

/**
 * 本地离线扫描文本中的敏感信息，返回零明文泄露的结构化审计报告。
 * @param {string} text
 * @param {{
 *   baselineHashes?: Iterable<string>,
 *   allowSyntheticFixtures?: boolean,
 *   entryPath?: string,
 * }} [options]
 */
export function scanText(text, options = {}) {
  const source = typeof text === 'string' ? text : String(text ?? '')
  const baseline = new Set(options.baselineHashes ?? [])
  const allowSynthetic = options.allowSyntheticFixtures === true
  const entryPath = options.entryPath ?? '<text>'
  const lines = source.split(/\r?\n/u)
  const findings = []
  let suppressedByBaseline = 0
  let suppressedByInlineIgnore = 0

  /**
   * @param {{
   *   ruleId: string,
   *   severity: 'error' | 'warn' | 'info',
   *   action: 'block' | 'mask' | 'warn',
   *   line: number,
   *   raw: string,
   *   message: string,
   *   urgentProcedure?: string,
   *   canIgnore?: boolean,
   * }} item
   */
  const record = (item) => {
    const canIgnore = item.canIgnore !== false
    const lineText = lines[item.line - 1] ?? ''
    if (canIgnore && lineText.includes('dsh-mask-ignore-line')) {
      suppressedByInlineIgnore += 1
      return
    }
    const fingerprintSha256 = fingerprintOf(item.ruleId, item.raw)
    if (canIgnore && baseline.has(fingerprintSha256)) {
      suppressedByBaseline += 1
      return
    }
    findings.push({
      ruleId: item.ruleId,
      severity: item.severity,
      action: item.action,
      entryPath,
      line: item.line,
      maskedPreview: redactPreview(item.raw),
      fingerprintSha256,
      message: item.message,
      ...(item.urgentProcedure ? { urgentProcedure: item.urgentProcedure } : {}),
    })
  }

  for (let i = 0; i < lines.length; i += 1) {
    const lineNo = i + 1
    const line = lines[i]
    if (!line) continue

    // DLP-001: 国家秘密标识（不可忽略、不可基线豁免、强制阻断）
    for (const m of line.matchAll(STATE_SECRET_RE)) {
      record({
        ruleId: 'DLP-001',
        severity: 'error',
        action: 'block',
        line: lineNo,
        raw: m[0],
        message: '检出疑似国家秘密标识，已强制阻断',
        urgentProcedure: STATE_SECRET_WARNING,
        canIgnore: false,
      })
    }

    // DLP-002: 中国居民身份证号（Mod 11-2 校验）
    if (!allowSynthetic) {
      for (const m of line.matchAll(ID_CARD_RE)) {
        if (isValidChinaIdCard(m[0])) {
          record({
            ruleId: 'DLP-002',
            severity: 'warn',
            action: 'mask',
            line: lineNo,
            raw: m[0],
            message: '检出通过 GB 11643 校验的居民身份证号',
          })
        }
      }
    }

    // DLP-003: 银行卡号（Luhn 校验）
    for (const m of line.matchAll(BANK_CARD_RE)) {
      const digits = m[0].replace(/[\s-]/gu, '')
      if (digits.length >= 13 && digits.length <= 19 && !isValidChinaIdCard(digits) && isValidLuhn(digits)) {
        record({
          ruleId: 'DLP-003',
          severity: 'warn',
          action: 'mask',
          line: lineNo,
          raw: digits,
          message: '检出通过 Luhn 校验的疑似银行卡号',
        })
      }
    }

    // DLP-004: 中国大陆手机号
    for (const m of line.matchAll(PHONE_RE)) {
      record({
        ruleId: 'DLP-004',
        severity: 'warn',
        action: 'mask',
        line: lineNo,
        raw: m[0],
        message: '检出中国大陆手机号码',
      })
    }

    // DLP-005: 统一社会信用代码（Mod 31 校验）
    for (const m of line.matchAll(USCC_RE)) {
      if (isValidUscc(m[0])) {
        record({
          ruleId: 'DLP-005',
          severity: 'info',
          action: 'warn',
          line: lineNo,
          raw: m[0],
          message: '检出通过 Mod 31 校验的统一社会信用代码',
        })
      }
    }

    // DLP-006: 私钥或高熵凭据
    for (const m of line.matchAll(PEM_KEY_RE)) {
      record({
        ruleId: 'DLP-006',
        severity: 'error',
        action: 'block',
        line: lineNo,
        raw: m[0],
        message: '检出明文私钥区块头',
      })
    }
    for (const m of line.matchAll(TOKEN_CANDIDATE_RE)) {
      if (isAnchoredHighEntropySecret(line, m[0])) {
        record({
          ruleId: 'DLP-006',
          severity: 'error',
          action: 'block',
          line: lineNo,
          raw: m[0],
          message: '检出锚定上下文中的高熵 API 密钥/令牌',
        })
      }
    }

    // DLP-007: 含明文口令的数据库连接串
    for (const m of line.matchAll(DB_URI_RE)) {
      record({
        ruleId: 'DLP-007',
        severity: 'error',
        action: 'block',
        line: lineNo,
        raw: m[0],
        message: '检出含明文口令的数据库连接串',
      })
    }

    // DLP-008: 两级中文姓名共现（仅在明确身份标签后触发，降低误报）
    for (const m of line.matchAll(CN_NAME_COOCCUR_RE)) {
      record({
        ruleId: 'DLP-008',
        severity: 'warn',
        action: 'mask',
        line: lineNo,
        raw: m[1],
        message: '在身份语境下检出中文姓名',
      })
    }

    // DLP-009: 未公开财务/并购内幕敏感词近邻共现（40 字符窗口）
    let insiderHit = false
    for (const a of INSIDER_GROUP_A) {
      const idxA = line.indexOf(a)
      if (idxA < 0) continue
      for (const b of INSIDER_GROUP_B) {
        const idxB = line.indexOf(b)
        if (idxB >= 0 && Math.abs(idxA - idxB) <= 40) {
          record({
            ruleId: 'DLP-009',
            severity: 'warn',
            action: 'warn',
            line: lineNo,
            raw: `${a}..${b}`,
            message: '检出未公开财务或并购敏感词近邻共现',
          })
          insiderHit = true
          break
        }
      }
      if (insiderHit) break
    }
  }

  const blocked = findings.some((f) => f.action === 'block')
  const stateSecretDetected = findings.some((f) => f.ruleId === 'DLP-001')

  return {
    ok: !blocked,
    blocked,
    stateSecretDetected,
    disclaimer: AUDIT_DISCLAIMER,
    ...(stateSecretDetected ? { urgentProcedure: STATE_SECRET_WARNING } : {}),
    summary: {
      totalFindings: findings.length,
      blockCount: findings.filter((f) => f.action === 'block').length,
      maskCount: findings.filter((f) => f.action === 'mask').length,
      warnCount: findings.filter((f) => f.action === 'warn').length,
      suppressedByBaseline,
      suppressedByInlineIgnore,
    },
    findings,
  }
}

/**
 * 脱敏后二次复检：确认文本中不存在残留的阻断或待脱敏敏感命中。
 * @param {string} maskedText
 */
export function verifyPostMask(maskedText) {
  const report = scanText(maskedText)
  const residual = report.findings.filter((f) => f.action === 'block' || f.action === 'mask')
  return {
    clean: residual.length === 0,
    residualCount: residual.length,
    residualRuleIds: [...new Set(residual.map((f) => f.ruleId))],
  }
}

/**
 * 生成仅含指纹哈希的基线 JSON（不存储任何明文，排除 DLP-001）。
 * @param {ReturnType<typeof scanText>} report
 */
export function createBaseline(report) {
  const hashes = [...new Set(
    (report.findings ?? [])
      .filter((f) => f.ruleId !== 'DLP-001')
      .map((f) => f.fingerprintSha256),
  )]
  return {
    schema: 'dsh-mask-baseline/v1',
    note: 'Hash-only baseline; never stores plaintext and never suppresses DLP-001 state secret blocks.',
    hashes,
  }
}

/**
 * 纯 Node 有界 ZIP 读取器（防压缩炸弹：解压前后双重字节上限控制）。
 * @param {Buffer} buf
 * @param {{ maxEntryBytes?: number, maxTotalBytes?: number }} [limits]
 * @returns {Array<{ name: string, data: Buffer }>}
 */
export function extractBoundedZipEntries(buf, limits = {}) {
  const maxEntryBytes = limits.maxEntryBytes ?? DEFAULT_MAX_DECOMPRESSED_ENTRY_BYTES
  const maxTotalBytes = limits.maxTotalBytes ?? DEFAULT_MAX_DECOMPRESSED_TOTAL_BYTES
  // 查找 End of Central Directory (0x06054b50)
  let eocdOffset = -1
  const minOffset = Math.max(0, buf.length - 65557)
  for (let i = buf.length - 22; i >= minOffset; i -= 1) {
    if (buf.readUInt32LE(i) === 0x06054b50) {
      eocdOffset = i
      break
    }
  }
  if (eocdOffset < 0) throw new Error('Invalid ZIP/OOXML container: EOCD signature not found')

  const totalEntries = buf.readUInt16LE(eocdOffset + 10)
  const cdOffset = buf.readUInt32LE(eocdOffset + 16)
  const entries = []
  let ptr = cdOffset
  let totalDecompressed = 0

  for (let idx = 0; idx < totalEntries; idx += 1) {
    if (ptr + 46 > buf.length || buf.readUInt32LE(ptr) !== 0x02014b50) {
      throw new Error('Invalid ZIP/OOXML central directory header')
    }
    const method = buf.readUInt16LE(ptr + 10)
    const compressedSize = buf.readUInt32LE(ptr + 20)
    const nameLen = buf.readUInt16LE(ptr + 28)
    const extraLen = buf.readUInt16LE(ptr + 30)
    const commentLen = buf.readUInt16LE(ptr + 32)
    const localHeaderOffset = buf.readUInt32LE(ptr + 42)
    const name = buf.subarray(ptr + 46, ptr + 46 + nameLen).toString('utf8')
    ptr += 46 + nameLen + extraLen + commentLen

    // 仅解压文本/XML 相关 OOXML 条目
    if (!name.endsWith('.xml') && !name.endsWith('.rels')) continue
    if (localHeaderOffset + 30 > buf.length || buf.readUInt32LE(localHeaderOffset) !== 0x04034b50) {
      throw new Error(`Invalid ZIP local header for ${name}`)
    }
    const localNameLen = buf.readUInt16LE(localHeaderOffset + 26)
    const localExtraLen = buf.readUInt16LE(localHeaderOffset + 28)
    const dataStart = localHeaderOffset + 30 + localNameLen + localExtraLen
    const slice = buf.subarray(dataStart, dataStart + compressedSize)

    let data
    if (method === 0) {
      if (slice.length > maxEntryBytes) throw new Error(`ZIP_BOMB_LIMIT: entry ${name} exceeds ${maxEntryBytes} bytes`)
      data = Buffer.from(slice)
    } else if (method === 8) {
      data = inflateRawSync(slice, { maxOutputLength: maxEntryBytes })
    } else {
      continue
    }
    totalDecompressed += data.length
    if (totalDecompressed > maxTotalBytes) {
      throw new Error(`ZIP_BOMB_LIMIT: total decompressed size exceeds ${maxTotalBytes} bytes`)
    }
    entries.push({ name, data })
  }
  return entries
}

function stripXmlTags(xml) {
  return xml.replace(/<[^>]+>/gu, ' ').replace(/\s+/gu, ' ').trim()
}

/**
 * 扫描 OOXML（DOCX/XLSX/PPTX）容器内的正文与旁路敏感面。
 * @param {Buffer} buf
 * @param {{ baselineHashes?: Iterable<string>, allowSyntheticFixtures?: boolean }} [options]
 */
export function scanOoxmlBuffer(buf, options = {}) {
  const entries = extractBoundedZipEntries(buf)
  const findings = []
  let suppressedByBaseline = 0
  let suppressedByInlineIgnore = 0

  for (const entry of entries) {
    const xml = entry.data.toString('utf8')
    // XXE 前置阻断：拒绝任何含 <!DOCTYPE 或 <!ENTITY 的 XML
    if (/<!(?:DOCTYPE|ENTITY)\b/iu.test(xml)) {
      findings.push({
        ruleId: 'DLP-XXE',
        severity: 'error',
        action: 'block',
        entryPath: entry.name,
        line: 1,
        maskedPreview: '<!DOCTYPE/ENTITY>',
        fingerprintSha256: fingerprintOf('DLP-XXE', entry.name),
        message: '检测到 XML DTD/实体声明（疑似 XXE 注入风险），已拒绝解析并阻断',
      })
      continue
    }

    // DLP-010: DOCX 修订删除痕迹 w:del
    if (entry.name === 'word/document.xml' && /<w:del\b/u.test(xml)) {
      findings.push({
        ruleId: 'DLP-010',
        severity: 'warn',
        action: 'warn',
        entryPath: entry.name,
        line: 1,
        maskedPreview: '<w:del>...</w:del>',
        fingerprintSha256: fingerprintOf('DLP-010', `${entry.name}:w:del`),
        message: 'DOCX 检测到未清理的修订删除痕迹（w:del），可能残留历史敏感内容',
      })
    }

    // DLP-011: OOXML 核心属性作者/最后修改人暴露
    if (entry.name === 'docProps/core.xml') {
      for (const prop of ['dc:creator', 'cp:lastModifiedBy']) {
        const match = xml.match(new RegExp(`<${prop}[^>]*>([^<]+)</${prop}>`, 'u'))
        if (match && match[1].trim().length > 0) {
          findings.push({
            ruleId: 'DLP-011',
            severity: 'info',
            action: 'warn',
            entryPath: entry.name,
            line: 1,
            maskedPreview: redactPreview(match[1].trim()),
            fingerprintSha256: fingerprintOf('DLP-011', `${prop}:${match[1].trim()}`),
            message: `文档元数据属性 ${prop} 非空，建议外发前清理`,
          })
        }
      }
    }

    // DLP-012: XLSX 隐藏工作表 / 公式 或 PPTX 演讲者备注
    if (entry.name === 'xl/workbook.xml' && /state="(?:hidden|veryHidden)"/u.test(xml)) {
      findings.push({
        ruleId: 'DLP-012',
        severity: 'warn',
        action: 'warn',
        entryPath: entry.name,
        line: 1,
        maskedPreview: 'sheet[state=hidden]',
        fingerprintSha256: fingerprintOf('DLP-012', `${entry.name}:hidden-sheet`),
        message: 'XLSX 包含隐藏或深度隐藏工作表（hidden/veryHidden），请复核旁路泄露风险',
      })
    }
    if (entry.name.startsWith('xl/worksheets/') && /<f\b[^>]*>[^<]+<\/f>/u.test(xml)) {
      findings.push({
        ruleId: 'DLP-012',
        severity: 'warn',
        action: 'warn',
        entryPath: entry.name,
        line: 1,
        maskedPreview: '<f>...</f>',
        fingerprintSha256: fingerprintOf('DLP-012', `${entry.name}:formula`),
        message: 'XLSX 工作表包含公式单元格，请确认未引用隐藏表或敏感常量',
      })
    }
    if (entry.name.startsWith('ppt/notesSlides/')) {
      const notesText = stripXmlTags(xml)
      if (notesText.length > 0) {
        findings.push({
          ruleId: 'DLP-012',
          severity: 'warn',
          action: 'warn',
          entryPath: entry.name,
          line: 1,
          maskedPreview: redactPreview(notesText),
          fingerprintSha256: fingerprintOf('DLP-012', `${entry.name}:notes`),
          message: 'PPTX 包含演讲者备注（notesSlides），外发前请核查是否含内部口径或敏感信息',
        })
      }
    }

    // 对提取出的纯文本执行全量 DLP 文本规则扫描
    const plain = stripXmlTags(xml)
    if (plain.length > 0) {
      const sub = scanText(plain, { ...options, entryPath: entry.name })
      findings.push(...sub.findings)
      suppressedByBaseline += sub.summary.suppressedByBaseline
      suppressedByInlineIgnore += sub.summary.suppressedByInlineIgnore
    }
  }

  const blocked = findings.some((f) => f.action === 'block')
  const stateSecretDetected = findings.some((f) => f.ruleId === 'DLP-001')

  return {
    ok: !blocked,
    blocked,
    stateSecretDetected,
    disclaimer: AUDIT_DISCLAIMER,
    ...(stateSecretDetected ? { urgentProcedure: STATE_SECRET_WARNING } : {}),
    summary: {
      totalFindings: findings.length,
      blockCount: findings.filter((f) => f.action === 'block').length,
      maskCount: findings.filter((f) => f.action === 'mask').length,
      warnCount: findings.filter((f) => f.action === 'warn').length,
      suppressedByBaseline,
      suppressedByInlineIgnore,
    },
    findings,
  }
}

/**
 * 本地离线扫描文件（禁止符号链接跟随、魔数嗅探、OOXML 旁路与文本全检）。
 * @param {string} filePath
 * @param {{
 *   maxBytes?: number,
 *   baselineHashes?: Iterable<string>,
 *   allowSyntheticFixtures?: boolean,
 * }} [options]
 */
export async function scanFile(filePath, options = {}) {
  const resolved = path.resolve(filePath)
  const maxBytes = options.maxBytes ?? DEFAULT_MAX_FILE_BYTES
  const openFlags = fsConstants.O_RDONLY | (fsConstants.O_NOFOLLOW ?? 0)
  const fh = await fs.open(resolved, openFlags)
  try {
    const stat = await fh.stat()
    if (!stat.isFile()) {
      throw new Error(`dsh-mask: target is not a regular file: ${path.basename(resolved)}`)
    }
    if (stat.size > maxBytes) {
      throw new Error(`dsh-mask: file exceeds max audit limit (${stat.size} > ${maxBytes} bytes)`)
    }
    const buf = await fh.readFile()
    // 魔数嗅探：PK\x03\x04 -> OOXML/ZIP
    if (buf.length >= 4 && buf[0] === 0x50 && buf[1] === 0x4b && buf[2] === 0x03 && buf[3] === 0x04) {
      return {
        fileType: 'ooxml',
        fileName: path.basename(resolved),
        ...scanOoxmlBuffer(buf, options),
      }
    }
    // 魔数嗅探：%PDF- -> 提示需文本层或 OCR
    if (buf.length >= 5 && buf.subarray(0, 5).toString('ascii') === '%PDF-') {
      const latinText = buf.toString('latin1')
      const sub = scanText(latinText, { ...options, entryPath: path.basename(resolved) })
      return {
        fileType: 'pdf-raw-bytes',
        fileName: path.basename(resolved),
        note: 'PDF 二进制流仅完成明文流初筛，扫描件或压缩字体层请结合 dsh-doc-anchor OCR 核查。',
        ...sub,
      }
    }
    const text = buf.toString('utf8')
    return {
      fileType: 'text',
      fileName: path.basename(resolved),
      ...scanText(text, { ...options, entryPath: path.basename(resolved) }),
    }
  } finally {
    await fh.close()
  }
}
