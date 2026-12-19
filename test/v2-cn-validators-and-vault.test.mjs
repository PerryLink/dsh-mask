import test from 'node:test'
import assert from 'node:assert/strict'
import { randomBytes } from 'node:crypto'
import {
  decryptVaultEntry,
  encryptVaultEntry,
  isAnchoredHighEntropySecret,
  isBaselineRuleOverridable,
  isOutboundDetokenizeBlocked,
  isValidChinaIdCard,
  isValidLuhn,
  isValidUscc,
} from '../lib/cn-validators.mjs'

test('Chinese ID card Mod 11-2, Luhn, and USCC Mod 31 validators', () => {
  assert.equal(isValidChinaIdCard('11010519491231002X'), true)
  assert.equal(isValidChinaIdCard('110105194912310021'), false)
  assert.equal(isValidLuhn('4532015112830366'), true)
  assert.equal(isValidLuhn('4532015112830367'), false)
  assert.equal(isValidUscc('91350100M000100Y43'), true)
  assert.equal(isValidUscc('91350100M000100Y44'), false)
})

test('anchored high-entropy detector skips Git SHAs, UUIDs, and lockfile hashes', () => {
  assert.equal(isAnchoredHighEntropySecret('commit=a', '0123456789abcdef0123456789abcdef01234567'), false)
  assert.equal(isAnchoredHighEntropySecret('token=a', '550e8400-e29b-41d4-a716-446655440000'), false)
  assert.equal(isAnchoredHighEntropySecret('api_key=x', 'sha512-abc123def456ghi789=='), false)
  assert.equal(isAnchoredHighEntropySecret('api_key=x', 'Xk9pLm2Qr8Tv4Wz7Yb1Nd6Jf3Hs5'), true)
  assert.equal(isAnchoredHighEntropySecret('normal_text', 'Xk9pLm2Qr8Tv4Wz7Yb1Nd6Jf3Hs5'), false)
})

test('AES-256-GCM vault round-trip, baseline lock, and outbound detokenize guard', () => {
  const key = randomBytes(32)
  const sealed = encryptVaultEntry('13800138000', key, 'session-1')
  assert.equal(decryptVaultEntry(sealed, key, 'session-1'), '13800138000')
  assert.throws(() => decryptVaultEntry(sealed, key, 'wrong-aad'))
  assert.equal(isBaselineRuleOverridable('private-key'), false)
  assert.equal(isBaselineRuleOverridable('custom-internal-tag'), true)
  assert.equal(isOutboundDetokenizeBlocked('git_push'), true)
  assert.equal(isOutboundDetokenizeBlocked('review_post'), true)
  assert.equal(isOutboundDetokenizeBlocked('local_preview'), false)
})
