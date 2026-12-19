/**
 * v2.0 P0 validators & AES-256-GCM local vault for `dsh-mask`:
 * - Chinese PII checksums: 18-digit Resident ID (ISO 7064 Mod 11-2 + province + date),
 *   Bank Card Luhn, Unified Social Credit Code (GB 32100-2015 Mod 31).
 * - Anchored Shannon entropy detector excluding Git SHAs, UUIDs, and lockfile hashes.
 * - Session format-preserving placeholder <-> AES-256-GCM (96-bit nonce + AAD) vault.
 * - Baseline rule lock & Confused Deputy outbound detokenization blocklist.
 */

import { createCipheriv, createDecipheriv, randomBytes } from 'node:crypto'

const VALID_PROVINCE_CODES = new Set([
  '11', '12', '13', '14', '15', '21', '22', '23',
  '31', '32', '33', '34', '35', '36', '37', '41',
  '42', '43', '44', '45', '46', '50', '51', '52',
  '53', '54', '61', '62', '63', '64', '65', '71', '81', '82',
])
const ID_WEIGHTS = [7, 9, 10, 5, 8, 4, 2, 1, 6, 3, 7, 9, 10, 5, 8, 4, 2]
const ID_CHECK = ['1', '0', 'X', '9', '8', '7', '6', '5', '4', '3', '2']

/** Validate 18-digit Chinese Resident ID (province + calendar date + ISO 7064 Mod 11-2). */
export function isValidChinaIdCard(raw) {
  const id = String(raw).trim().toUpperCase()
  if (!/^\d{17}[\dX]$/u.test(id)) return false
  if (!VALID_PROVINCE_CODES.has(id.slice(0, 2))) return false
  const year = Number(id.slice(6, 10))
  const month = Number(id.slice(10, 12))
  const day = Number(id.slice(12, 14))
  if (year < 1900 || year > 2100 || month < 1 || month > 12 || day < 1 || day > 31) return false
  const date = new Date(Date.UTC(year, month - 1, day))
  if (date.getUTCFullYear() !== year || date.getUTCMonth() !== month - 1 || date.getUTCDate() !== day) return false
  let sum = 0
  for (let i = 0; i < 17; i += 1) sum += Number(id[i]) * ID_WEIGHTS[i]
  return ID_CHECK[sum % 11] === id[17]
}

/** Validate a bank card number via the Luhn algorithm (13–19 digits). */
export function isValidLuhn(raw) {
  const digits = String(raw).replace(/[\s-]/gu, '')
  if (!/^\d{13,19}$/u.test(digits)) return false
  let sum = 0
  let doubleNext = false
  for (let i = digits.length - 1; i >= 0; i -= 1) {
    let d = Number(digits[i])
    if (doubleNext) {
      d *= 2
      if (d > 9) d -= 9
    }
    sum += d
    doubleNext = !doubleNext
  }
  return sum % 10 === 0
}

const USCC_CHARS = '0123456789ABCDEFGHJKLMNPQRTUWXY'
const USCC_WEIGHTS = [1, 3, 9, 27, 19, 26, 16, 17, 20, 29, 25, 13, 8, 24, 10, 30, 28]

/** Validate 18-character China Unified Social Credit Code (GB 32100-2015 Mod 31). */
export function isValidUscc(raw) {
  const code = String(raw).trim().toUpperCase()
  if (!/^[0-9A-HJ-NPQRTUWXY]{18}$/u.test(code)) return false
  let sum = 0
  for (let i = 0; i < 17; i += 1) {
    const idx = USCC_CHARS.indexOf(code[i])
    if (idx < 0) return false
    sum += idx * USCC_WEIGHTS[i]
  }
  const checkIdx = (31 - (sum % 31)) % 31
  return USCC_CHARS[checkIdx] === code[17]
}

/** Compute Shannon entropy (bits per character). */
export function shannonEntropy(text) {
  if (!text) return 0
  const freq = new Map()
  for (const ch of text) freq.set(ch, (freq.get(ch) ?? 0) + 1)
  let entropy = 0
  for (const count of freq.values()) {
    const p = count / text.length
    entropy -= p * Math.log2(p)
  }
  return entropy
}

const GIT_SHA_RE = /^[0-9a-f]{40}$/iu
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/iu
const LOCKFILE_INTEGRITY_RE = /^sha(?:256|384|512)-[A-Za-z0-9+/=]+$/u
const SECRET_ANCHOR_RE = /\b(?:api[_-]?key|secret|token|password|passwd|auth|bearer|private[_-]?key|access[_-]?key)\b/iu

/**
 * Anchored high-entropy secret check: requires a secret keyword anchor in surrounding
 * context and explicitly ignores Git SHAs, UUIDs, and lockfile integrity hashes.
 */
export function isAnchoredHighEntropySecret(contextText, candidate, threshold = 3.8) {
  if (!candidate || candidate.length < 16) return false
  if (GIT_SHA_RE.test(candidate) || UUID_RE.test(candidate) || LOCKFILE_INTEGRITY_RE.test(candidate)) {
    return false
  }
  if (!SECRET_ANCHOR_RE.test(contextText)) return false
  return shannonEntropy(candidate) >= threshold
}

/** Seal a vault entry using AES-256-GCM (96-bit CSPRNG nonce + AAD). */
export function encryptVaultEntry(plaintext, key32, aad = 'dsh-mask-vault-v2') {
  if (!Buffer.isBuffer(key32) || key32.length !== 32) {
    throw new TypeError('dsh-mask: AES-256-GCM key must be a 32-byte Buffer')
  }
  const nonce = randomBytes(12)
  const cipher = createCipheriv('aes-256-gcm', key32, nonce)
  cipher.setAAD(Buffer.from(aad, 'utf8'))
  const ciphertext = Buffer.concat([cipher.update(plaintext, 'utf8'), cipher.final()])
  const tag = cipher.getAuthTag()
  return {
    alg: 'aes-256-gcm',
    nonce: nonce.toString('base64'),
    tag: tag.toString('base64'),
    ciphertext: ciphertext.toString('base64'),
  }
}

/** Decrypt a vault entry sealed by {@link encryptVaultEntry}. */
export function decryptVaultEntry(sealed, key32, aad = 'dsh-mask-vault-v2') {
  const decipher = createDecipheriv('aes-256-gcm', key32, Buffer.from(sealed.nonce, 'base64'))
  decipher.setAAD(Buffer.from(aad, 'utf8'))
  decipher.setAuthTag(Buffer.from(sealed.tag, 'base64'))
  const plain = Buffer.concat([
    decipher.update(Buffer.from(sealed.ciphertext, 'base64')),
    decipher.final(),
  ])
  return plain.toString('utf8')
}

const LOCKED_BASELINE_RULES = new Set([
  'aws-access-key', 'github-pat', 'private-key', 'openai-key', 'anthropic-key', 'jwt',
])

/** Built-in high-risk secret rules cannot be disabled by repo-local `.dshmaskignore`. */
export function isBaselineRuleOverridable(ruleId) {
  return !LOCKED_BASELINE_RULES.has(String(ruleId).toLowerCase())
}

const OUTBOUND_DETOKENIZE_BLOCK_RE = /(?:http|fetch|curl|web|git[_-]?push|git[_-]?commit|pr[_-]?comment|review[_-]?post|issue[_-]?comment|send[_-]?email|slack|webhook)/iu

/** Block automatic detokenization on outbound / external tools (anti-Confused Deputy). */
export function isOutboundDetokenizeBlocked(toolName) {
  return OUTBOUND_DETOKENIZE_BLOCK_RE.test(String(toolName))
}
