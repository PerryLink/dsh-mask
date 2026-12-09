// lib/strip.mjs — PII 脱敏/还原纯函数（零依赖）。
//
// 移植自上游 Pii-Stripper-Middleware 的 core.py（发送前匿名化 + 返回后恢复），
// 逐条对齐：正则检测、重叠消解（同起点取高分、区间不重叠）、相同原文复用同一
// 占位符、还原按占位符长度降序。新增：KEY（密钥）检测器（规格要求的"密钥"）、
// 每会话累计计数与类型分布（审计用，绝不含明文）、有界逐出（maxEntries）。
// 函数绝不访问 I/O；输入非字符串时保守转字符串。

import { ENTITY_LABELS, LIMITS } from './constants.mjs'

/**
 * 内置正则检测器（实体 -> 多条 pattern，各自带置信度）。
 * 与上游 REGEX_PATTERNS + 中文自定义识别器对齐，新增 key（密钥）检测器。
 * 每条 pattern 都以 g 标志编译（供 matchAll 遍历）。
 */
export const BUILTIN_PATTERNS = Object.freeze([
  { entity: 'phone', source: /(?<!\d)1[3-9]\d{9}(?!\d)/gu, score: 0.95 },
  { entity: 'id-card', source: /(?<!\d)\d{17}[\dXx](?!\d)/gu, score: 0.92 },
  // Bounded local/domain lengths: an unbounded `+` before `@` backtracks
  // quadratically on long unbroken runs (e.g. a 1 MB base64 blob with no @).
  { entity: 'email', source: /[a-zA-Z0-9._%+-]{1,64}@[a-zA-Z0-9.-]{1,255}\.[a-zA-Z]{2,}/gu, score: 0.9 },
  { entity: 'bank-card', source: /(?<!\d)\d{16,19}(?!\d)/gu, score: 0.65 },
  { entity: 'ip', source: /\b(?:\d{1,3}\.){3}\d{1,3}\b/gu, score: 0.85 },
  { entity: 'key', source: /sk-[A-Za-z0-9_-]{16,}/gu, score: 0.95 },
  { entity: 'key', source: /gh[pousr]_[A-Za-z0-9]{16,}/gu, score: 0.95 },
  { entity: 'key', source: /xox[baprs]-[A-Za-z0-9-]{10,}/gu, score: 0.9 },
  { entity: 'key', source: /AKIA[0-9A-Z]{16}/gu, score: 0.9 },
  { entity: 'key', source: /Bearer[ \t]+[A-Za-z0-9._~+/=-]{8,}/gu, score: 0.9 },
  { entity: 'key', source: /AIza[0-9A-Za-z_-]{35}/gu, score: 0.95 },
  { entity: 'key', source: /eyJ[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}/gu, score: 0.9 },
  { entity: 'key', source: /-----BEGIN [A-Z ]*PRIVATE KEY-----[\s\S]*?-----END [A-Z ]*PRIVATE KEY-----/gu, score: 0.95 },
  { entity: 'key', source: /aws_secret_access_key\s*[=:]\s*["']?[A-Za-z0-9/+=]{40}["']?/giu, score: 0.9 },
  { entity: 'key', source: /(?:password|passwd|pwd)\s*[=:]\s*["']?[^\s"']{4,}["']?/giu, score: 0.8 },
])

/**
 * 检测到的一个 PII 实体片段。
 * @typedef {{text: string, entity: string, label: string, start: number, end: number, score: number}} PIIEntity
 */

/**
 * 内置正则检测器（Provider 默认实现）：在文本上跑全部 pattern，返回实体列表。
 * 纯函数、零依赖；作为可插拔 detector 的缺省，不改变既有检测语义。
 * @param {string} text - 待检测文本。
 * @param {Array<{entity: string, source: RegExp, score: number}>} patterns - 正则 pattern 列表。
 * @returns {PIIEntity[]} 实体列表。
 */
export function regexDetect(text, patterns) {
  /** @type {PIIEntity[]} */
  const entities = []
  for (const pattern of patterns) {
    for (const match of text.matchAll(pattern.source)) {
      entities.push({
        text: match[0],
        entity: pattern.entity,
        label: ENTITY_LABELS[pattern.entity] ?? pattern.entity,
        start: match.index,
        end: match.index + match[0].length,
        score: pattern.score,
      })
    }
  }
  return entities
}

/**
 * PII 脱敏器：把 PII 替换为 `<LABEL_N>` 占位符，并能按映射还原。
 *
 * 检测器是可插拔 Provider：`detector` 为 `(text) => PIIEntity[]` 时用它（如
 * 外部 NER 识别器），否则回退到内置正则 {@link regexDetect}（零依赖默认，行为不变）。
 * 同一会话内跨请求累计（stripInto 不重置），保证同一原文始终复用同一占位符，
 * 使模型在整段历史里看到的占位符语义一致；strip() 是单次模式（每次重置），
 * 供 mask_test 这类"试跑一段文本"的独立场景使用。
 */
export class Stripper {
  /**
   * @param {object} options - {patterns: Array<{entity: string, source: RegExp, score: number}>, detector?: (text: string) => PIIEntity[], maxEntries?: number}。
   */
  constructor(options) {
    this.patterns = options.patterns
    this.detector = options.detector ?? null
    this.maxEntries = options.maxEntries ?? LIMITS.MAX_RESTORE_ENTRIES
    this.reset()
  }

  /** 清空占位符计数、映射与统计（每次单次 strip 前调用）。 */
  reset() {
    /** @type {Map<string, number>} 标签 -> 已生成占位符数（单调递增，保证跨请求唯一）。 */
    this.counter = new Map()
    /** @type {Map<string, string>} 占位符 -> 原文（还原用）。 */
    this.placeholderMap = new Map()
    /** @type {Map<string, string>} 原文 -> 占位符（相同原文复用）。 */
    this.valueMap = new Map()
    this.totalReplaced = 0
    /** @type {Map<string, number>} 标签 -> 累计替换次数（审计分布）。 */
    this.distribution = new Map()
  }

  /**
   * 单次脱敏：先重置再替换，返回脱敏文本（上游 strip 语义）。
   * @param {unknown} text - 待脱敏文本（非字符串保守转字符串）。
   * @returns {string} 脱敏后的文本。
   */
  strip(text) {
    this.reset()
    return this._apply(text)
  }

  /**
   * 累计脱敏：不重置，返回本次替换的增量统计。
   * @param {unknown} text - 待脱敏文本（非字符串保守转字符串）。
   * @returns {{text: string, replaced: number, distribution: Record<string, number>}} 脱敏文本 + 本次增量。
   */
  stripInto(text) {
    const startReplaced = this.totalReplaced
    const startDist = new Map(this.distribution)
    const out = this._apply(text)
    const replaced = this.totalReplaced - startReplaced
    const distribution = /** @type {Record<string, number>} */ ({})
    for (const [label, count] of this.distribution) {
      const before = startDist.get(label) ?? 0
      if (count > before) distribution[label] = count - before
    }
    return { text: out, replaced, distribution }
  }

  /**
   * 把脱敏文本中的占位符还原为原文（按占位符长度降序，避免短占位符提前匹配）。
   * @param {string} text - 含占位符的文本。
   * @returns {string} 还原后的文本。
   */
  restore(text) {
    if (typeof text !== 'string') return String(text)
    let result = text
    const entries = [...this.placeholderMap.entries()].sort((a, b) => b[0].length - a[0].length)
    for (const [placeholder, original] of entries) {
      result = result.split(placeholder).join(original)
    }
    return result
  }

  /**
   * 文本中出现的、本会话已知的占位符（按 `restore()` 的替换顺序：长度降序）。
   * 只读、不改文本、绝不返回原文——用于把「这次还原涉及哪些占位符」安全地
   * 写进用户可见结果（占位符本身已按设计存在于模型可见的日志里）。
   * @param {unknown} text - 含占位符的文本。
   * @returns {string[]} 命中的占位符（去重，长度降序）。
   */
  placeholdersIn(text) {
    if (typeof text !== 'string' || text.length === 0) return []
    return [...this.placeholderMap.keys()]
      .sort((a, b) => b.length - a.length)
      .filter(placeholder => text.includes(placeholder))
  }

  /** @returns {Record<string, string>} {占位符: 原文} 只读副本。 */
  mapping() {
    return Object.fromEntries(this.placeholderMap)
  }

  /**
   * 从持久化的 {占位符: 原文} 映射回载（恢复表跨重启还原）。
   * 回载后重建各标签计数，保证后续新占位符编号继续单调不冲突。
   * 累计统计（totalReplaced/distribution）属于进程内遥测，不回载。
   * @param {Record<string, string>} entries - 占位符到原文的映射。
   */
  loadMapping(entries) {
    for (const [placeholder, original] of Object.entries(entries ?? {})) {
      this.placeholderMap.set(placeholder, original)
      this.valueMap.set(original, placeholder)
      const match = /^<([A-Z_]+)_(\d+)>$/u.exec(placeholder)
      if (match !== null) {
        const label = match[1]
        const number = Number(match[2])
        const current = this.counter.get(label) ?? 0
        if (number > current) this.counter.set(label, number)
      }
    }
  }

  /**
   * 累计统计（审计用）：替换总数 + 类型分布。绝不含原文与映射。
   * @returns {{replaced: number, distribution: Record<string, number>}} 统计。
   */
  stats() {
    return { replaced: this.totalReplaced, distribution: Object.fromEntries(this.distribution) }
  }

  /**
   * 检测 + 重叠消解 + 替换，返回脱敏文本（核心管道）。
   * @param {unknown} input - 任意文本（非字符串保守转字符串）。
   * @returns {string} 脱敏文本。
   */
  _apply(input) {
    const text = typeof input === 'string' ? input : String(input)
    if (text.length === 0) return text
    const entities = this._detectChunked(text)
    const resolved = this._resolveOverlaps(entities)
    return this._applyReplacements(text, resolved)
  }

  /**
   * 检测长文本：按 MAX_TEXT_LENGTH 分块并保留重叠，避免旧实现的
   * “超过 1 MB 就原样返回”整段绕过。分块检测后把 offset 还原到全文，
   * 再交给全局重叠消解，因此跨块边界的实体仍会被替换。
   * @param {string} text - 文本。
   * @returns {PIIEntity[]} 全文坐标下的实体列表。
   */
  _detectChunked(text) {
    if (text.length <= LIMITS.MAX_TEXT_LENGTH) return this._detect(text)
    const size = Math.min(LIMITS.MAX_TEXT_LENGTH, 262_144)
    const overlap = Math.min(4096, size - 1)
    const seen = new Set()
    const entities = []
    for (let start = 0; start < text.length; start += size - overlap) {
      const end = Math.min(text.length, start + size)
      const chunk = text.slice(start, end)
      for (const entity of this._detect(chunk)) {
        const entityStart = entity.start + start
        const entityEnd = entity.end + start
        const key = `${entityStart}:${entityEnd}`
        if (seen.has(key)) continue
        seen.add(key)
        entities.push({ ...entity, start: entityStart, end: entityEnd })
      }
      if (end === text.length) break
    }
    return entities
  }

  /**
   * 检测全部实体：优先走注入的 detector Provider，否则回退内置正则。
   * @param {string} text - 文本。
   * @returns {PIIEntity[]} 实体列表。
   */
  _detect(text) {
    return this.detector !== null ? this.detector(text) : regexDetect(text, this.patterns)
  }

  /**
   * 重叠消解：按起点升序、同起点按置信度降序；与已选实体重叠者丢弃
   * （上游先到先得 + 同位置取高分语义）。
   * @param {PIIEntity[]} entities - 未消解实体。
   * @returns {PIIEntity[]} 消解后实体。
   */
  _resolveOverlaps(entities) {
    if (entities.length === 0) return []
    const sorted = [...entities].sort((a, b) => a.start - b.start || b.score - a.score)
    const result = []
    let lastEnd = -1
    for (const entity of sorted) {
      if (entity.start >= lastEnd) {
        result.push(entity)
        lastEnd = entity.end
      }
    }
    return result
  }

  /**
   * 逐实体替换为占位符（相同原文复用同一占位符），并累计统计。
   * @param {string} text - 原文。
   * @param {PIIEntity[]} entities - 已消解实体（按起点升序）。
   * @returns {string} 脱敏文本。
   */
  _applyReplacements(text, entities) {
    const parts = []
    let lastEnd = 0
    for (const entity of [...entities].sort((a, b) => a.start - b.start)) {
      parts.push(text.slice(lastEnd, entity.start))
      const original = entity.text
      let placeholder = this.valueMap.get(original)
      if (placeholder === undefined) {
        placeholder = this._makePlaceholder(entity.label)
        this.placeholderMap.set(placeholder, original)
        this.valueMap.set(original, placeholder)
      }
      parts.push(placeholder)
      lastEnd = entity.end
      this.totalReplaced += 1
      this.distribution.set(entity.label, (this.distribution.get(entity.label) ?? 0) + 1)
    }
    parts.push(text.slice(lastEnd))
    this._prune()
    return parts.join('')
  }

  /**
   * 生成唯一占位符 `<LABEL_N>`；计数单调递增，跨请求不重复。
   * @param {string} label - 实体标签。
   * @returns {string} 占位符。
   */
  _makePlaceholder(label) {
    const count = (this.counter.get(label) ?? 0) + 1
    this.counter.set(label, count)
    return `<${label}_${count}>`
  }

  /** 超过 maxEntries 时逐出最旧映射（计数仍单调，还原旧占位符会失效，可预期）。 */
  _prune() {
    while (this.placeholderMap.size > this.maxEntries) {
      const oldest = this.placeholderMap.keys().next().value
      const original = this.placeholderMap.get(oldest)
      this.placeholderMap.delete(oldest)
      if (original !== undefined) this.valueMap.delete(original)
    }
  }
}

/**
 * 按启用的实体集创建脱敏器。
 * @param {object} [options] - {entities?: string[], maxEntries?: number, detector?: (text: string) => PIIEntity[]}。
 *   detector 为可插拔检测器 Provider；缺省时使用内置正则（零依赖默认）。
 * @returns {Stripper} 配置好的脱敏器。
 */
export function createStripper(options = {}) {
  const enabled = new Set(options.entities ?? Object.keys(ENTITY_LABELS))
  const patterns = BUILTIN_PATTERNS.filter(pattern => enabled.has(pattern.entity))
  return new Stripper({ patterns, maxEntries: options.maxEntries, detector: options.detector })
}
