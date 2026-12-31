// index.mjs — dsh-mask 插件入口（唯一 host 面文件）。
//
// 功能：模型边界的 PII 匿名化-恢复中间件。
// - 请求前遮罩：监听 agent/pre-step（waterfall，直通 next()），把进入模型的
//   UserMessage 文本块里的 PII（电话/邮箱/身份证/银行卡/密钥/IP 可配）替换为
//   `<LABEL_N>` 占位符；遮罩后消息才作为 user/message 落盘 → 模型可见内容可自
//   日志重建（占位符形式），原文绝不进会话日志。
// - 恢复表：占位符→原文映射只存内存 + 受控 storageDomain（dsh_mask/restore），
//   绝不进会话日志明文；/mask restore 与恢复 seam 按需回载。
// - 还原交付：宿主把命令结果（command/done.text）原样写进持久会话日志，且客户端
//   用户可见输出就是从同一条事件渲染的（同源，无法分离）⇒ /mask restore 绝不把
//   明文放进结果文本，而是写进受控文件（lib/deliver.mjs）并把路径回给用户。
// - 审计：mask/applied 会话事件只记"替换了 N 处 + 类型分布"（log-only，自适应
//   门），不记明文与映射。
// - 表面：/mask 命令（status|on|off|restore|help）与 mask_test 工具（试跑一段
//   文本看替换效果，绝不回显原文）。
//
// 只消费公开服务：commands（inject 声明）、storageDomain（ctx.get 可选，缺失时
// 恢复表降级为纯内存并一次性告警），tools 经 ctx.inject 可选注册；lib/ 零 DSH
// 依赖，服务只在边界接线。

import Schema from '@deepseek-ai/schemastery'
import { KNOWN_SESSION_EVENT_TYPES, SessionId, checkSessionLog } from '@deepseek-ai/dsh-session'
import { ArraySessionData } from '@deepseek-ai/dsh-session-data'
import { Session } from '@deepseek-ai/dsh-session-store'
import { defineTool } from '@deepseek-ai/dsh-tools'
import {
  COMMAND_NAME,
  DEFAULTS,
  ENTITY_NAMES,
  LIMITS,
  MODES,
  NER_ENTITIES,
  PLUGIN_NAME,
  REGEX_ENTITIES,
  SCOPES,
  SESSION_EVENTS,
  TOOL_MASK_SCAN_FILE,
  TOOL_MASK_SCAN_TEXT,
  TOOL_MASK_TEST,
} from './lib/constants.mjs'
import { badConfig, messageOf, nerModeUnsupported, nerUnsupported, scopeUnsupported } from './lib/errors.mjs'
import { createStripper } from './lib/strip.mjs'
import { maskMessages, maskContentBlocks } from './lib/mask.mjs'
import { makeEventGate, maybeAppendSessionEvent } from './lib/gate.mjs'
import { RestoreStore } from './lib/store.mjs'
import { dshMaskDomainSpec } from './lib/domain.mjs'
import { deliverPlaintext, resolveRestoreDir } from './lib/deliver.mjs'
import { redactText } from './lib/sanitize.mjs'
import { scanFile, scanText, verifyPostMask, createBaseline, STATE_SECRET_WARNING } from './lib/audit.mjs'
import { isFiberLive } from '@perrylink/dsh-core/runtime/lifecycle'

export const name = PLUGIN_NAME

/**
 * 必需服务：缺失即加载失败（响亮）。storageDomain 是可选服务（apply 内
 * ctx.get 读取，缺失时恢复表降级为纯内存），不再作为 inject 硬依赖——否则
 * bare profile 会卡在 `pending (waiting for service: storageDomain)`。
 */
export const inject = ['commands']

/**
 * 宿主 append 是否盖章 ignorable 信封（运行时能力探测）。
 * 在纯内存 ArraySessionData 上构造 detached Session（绝不接入宿主持久化）：
 * 追加一条带 { ignorable: true } 的探测事件并回读信封标记。0.2.2 线与
 * 0.2.3-alpha.4 的 append 只消费 surfaceOp/sourceEventSeqs，静默丢弃未知选项键
 * → 标记缺失 → false（门保持关闭）；支持 ignorable 信封的宿主 → true。
 * 探测留下的 Session/ArraySessionData 不持有宿主句柄、定时器或监听器，
 * 返回后即成为 GC 垃圾，无需（也没有 API 可）显式收尾。
 * @param {import('@deepseek-ai/dsh-session-data').SessionDataService} [sessionData] -
 *   宿主当前挂载的 sessionData 服务：detached 数据只绑定它做 state 读取（append 不落盘，
 *   本探测也不读 state）；缺失时无法构造 0.3.0+ 要求的二参数据 → 失败关闭（false）。
 * @returns {boolean} 宿主支持 ignorable 信封。
 */
export function probeIgnorableAppend(sessionData) {
  try {
    if (sessionData === undefined) return false
    // 0.2.3 起 Session 类不再由 @deepseek-ai/dsh-session 导出：Session/SessionStore
    // 在 dsh-session-store，数据视图在 dsh-session-data。
    const id = SessionId('probe')
    const data = new ArraySessionData(checkSessionLog(id, undefined, undefined, undefined, 'snapshot'), sessionData)
    const session = Session.fromData(data, { mode: 'create' })
    const event = session.append(SESSION_EVENTS.APPLIED, {
      sessionId: 'probe',
      replaced: 0,
      distribution: {},
    // @ts-ignore append takes no envelope option for non-surface types — probing it is the point.
    }, /** @type {any} */ ({ ignorable: true }))
    return event?.ignorable === true
  } catch {
    return false
  }
}

/**
 * Service Definition — 服务契约：下方 Config schema 与 makeMaskTestTool 的工具 schema。
 */
/**
 * 插件配置（Schemastery，全部可 cordis.yml 覆盖；无硬编码 tunable）。
 * @typedef {import('./types.d.ts').Config} Config
 */
export const Config = Schema.object({
  enabled: Schema.boolean().default(DEFAULTS.ENABLED),
  mode: Schema.union([MODES.REGEX, MODES.REGEX_NER]).default(DEFAULTS.MODE),
  entities: Schema.array(Schema.string()).default(DEFAULTS.ENTITIES),
  scope: Schema.union([
    Schema.array(Schema.union([SCOPES.MESSAGES, SCOPES.TOOLS])),
    Schema.union([SCOPES.MESSAGES, SCOPES.TOOLS]),
  ]).default(DEFAULTS.SCOPE),
  registerCommand: Schema.boolean().default(DEFAULTS.REGISTER_COMMAND),
  registerTools: Schema.boolean().default(DEFAULTS.REGISTER_TOOLS),
  persistRestoreTable: Schema.boolean().default(DEFAULTS.PERSIST_RESTORE_TABLE),
  maxRestoreEntriesPerSession: Schema.number().default(DEFAULTS.MAX_RESTORE_ENTRIES_PER_SESSION),
  maxSessions: Schema.number().default(DEFAULTS.MAX_SESSIONS),
  maskClientEnabled: Schema.boolean().default(DEFAULTS.MASK_CLIENT_ENABLED),
  restoreDir: Schema.string().default(DEFAULTS.RESTORE_DIR),
})

/**
 * 显式补齐默认 + 加载期校验（非法配置响亮失败）。
 * @param {Partial<Config>|undefined} config - cordis loader 传入的配置。
 * @returns {Required<Config> & {entities: string[]}} 校验后的配置。
 */
export function resolveConfig(config = {}) {
  const rawScope = config.scope ?? DEFAULTS.SCOPE
  const resolved = {
    enabled: config.enabled ?? DEFAULTS.ENABLED,
    mode: config.mode ?? DEFAULTS.MODE,
    entities: [...(config.entities ?? DEFAULTS.ENTITIES)],
    scope: typeof rawScope === 'string' ? [rawScope] : [...rawScope],
    registerCommand: config.registerCommand ?? DEFAULTS.REGISTER_COMMAND,
    registerTools: config.registerTools ?? DEFAULTS.REGISTER_TOOLS,
    persistRestoreTable: config.persistRestoreTable ?? DEFAULTS.PERSIST_RESTORE_TABLE,
    maxRestoreEntriesPerSession: config.maxRestoreEntriesPerSession ?? DEFAULTS.MAX_RESTORE_ENTRIES_PER_SESSION,
    maxSessions: config.maxSessions ?? DEFAULTS.MAX_SESSIONS,
    maskClientEnabled: config.maskClientEnabled ?? DEFAULTS.MASK_CLIENT_ENABLED,
    restoreDir: config.restoreDir ?? DEFAULTS.RESTORE_DIR,
  }
  if (resolved.enabled === false) return resolved

  if (typeof resolved.restoreDir !== 'string') {
    throw badConfig('restoreDir must be a string (empty = the OS temp directory)')
  }
  if (resolved.mode === MODES.REGEX_NER) {
    throw nerModeUnsupported(resolved.mode)
  }
  if (resolved.mode !== MODES.REGEX) {
    throw badConfig(`mode ${JSON.stringify(resolved.mode)} must be one of regex|regex+ner`)
  }
  const scopeSeen = new Set()
  resolved.scope = resolved.scope.filter((surface) => {
    if (scopeSeen.has(surface)) return false
    scopeSeen.add(surface)
    return true
  })
  if (resolved.scope.length === 0) {
    throw badConfig('scope must list at least one surface (messages and/or tools)')
  }
  for (const surface of resolved.scope) {
    if (surface !== SCOPES.MESSAGES && surface !== SCOPES.TOOLS) {
      throw scopeUnsupported(surface)
    }
  }
  const seen = new Set()
  resolved.entities = resolved.entities.filter((entity) => {
    if (seen.has(entity)) return false
    seen.add(entity)
    return true
  })
  if (resolved.entities.length === 0) {
    throw badConfig('entities must list at least one entity type')
  }
  if (resolved.entities.length > LIMITS.MAX_ENTITY_COUNT) {
    throw badConfig(`entities must list at most ${LIMITS.MAX_ENTITY_COUNT} types`)
  }
  for (const entity of resolved.entities) {
    if (!ENTITY_NAMES.includes(entity)) {
      throw badConfig(`unknown entity ${JSON.stringify(entity)}; valid: ${ENTITY_NAMES.join(', ')}`)
    }
    if (NER_ENTITIES.includes(entity)) {
      throw nerUnsupported(entity)
    }
  }
  if (!Number.isInteger(resolved.maxRestoreEntriesPerSession)
    || resolved.maxRestoreEntriesPerSession < LIMITS.MIN_RESTORE_ENTRIES
    || resolved.maxRestoreEntriesPerSession > LIMITS.MAX_RESTORE_ENTRIES) {
    throw badConfig(`maxRestoreEntriesPerSession must be an integer in [${LIMITS.MIN_RESTORE_ENTRIES}, ${LIMITS.MAX_RESTORE_ENTRIES}]`)
  }
  if (!Number.isInteger(resolved.maxSessions)
    || resolved.maxSessions < LIMITS.MIN_SESSIONS
    || resolved.maxSessions > LIMITS.MAX_SESSIONS) {
    throw badConfig(`maxSessions must be an integer in [${LIMITS.MIN_SESSIONS}, ${LIMITS.MAX_SESSIONS}]`)
  }
  return resolved
}

/** /mask 命令帮助文案。 */
const HELP_TEXT = [
  'mask: usage — /mask [status | on | off | audit <text> | restore <text> | help]',
  '  status   show masking state: enabled, total replaced, type distribution (default)',
  '  on       enable masking at runtime (config.enabled is the persistent switch)',
  '  off      disable masking at runtime',
  '  audit    run offline local DLP self-check on <text> (zero plaintext echo; hard-blocks state secret marks)',
  '  restore  unmap placeholders in <text> back to the values stored for this session and',
  '           deliver the plaintext as a file — never in this result text or the session log',
].join('\n')

/**
 * restore 结果的安全文案（纯函数）：只含占位符与落点路径，绝不含还原出的明文。
 * 路径由「配置目录 + 固定前缀 + 会话 id 的 sha256 前 16 位 + .txt」拼成，
 * 不含会话 id、更不含原文，因此可以安全地进日志/转录（这也是它与明文的关键区别）。
 * @param {{placeholders: string[], path: string}} delivery - 占位符与落点。
 * @returns {string} 命令结果文本。
 */
export function renderRestore(delivery) {
  return [
    `mask: restored ${delivery.placeholders.length} placeholder(s): ${delivery.placeholders.join(', ')}`,
    `  file: ${delivery.path}  (mode 0600, one file per session)`,
    '  The plaintext is NOT in this text and NOT in the session log: the host records a',
    '  command\'s result verbatim, so this command writes the restored text to the file above',
    '  instead. Open it to read the plaintext; the next /mask restore overwrites it.',
  ].join('\n')
}

/**
 * restore 无参形态的说明（该形态未实现，见 README「Known limitations」）：
 * 定位「最近一条助手消息」需要同步读会话事件史，而宿主已把
 * `Session.snapshotEvents()/eventAt()/ownEvents()` 标为 @deprecated 并禁止新调用方。
 */
const RESTORE_NO_ARG_NOTE = [
  '  (a no-argument form that would restore every placeholder of the last assistant message is',
  '   not offered: the restore table is a flat per-session map with no per-message index, and',
  '   locating that message needs a synchronous session-history read the host prohibits for new',
  '   callers — see README Known limitations.)',
].join('\n')

/**
 * /mask status 渲染（纯函数）。
 * @param {{enabled: boolean, replaced: number, distribution: Record<string, number>}} stats - 统计。
 * @returns {string} 状态文本。
 */
export function renderStatus(stats) {
  const distribution = Object.entries(stats.distribution ?? {}).sort((a, b) => b[1] - a[1])
  return [
    `mask: ${stats.enabled ? 'enabled' : 'disabled (runtime off)'}`,
    `  replaced: ${stats.replaced} total`,
    `  distribution: ${distribution.length === 0 ? '(none yet)' : distribution.map(([label, count]) => `${label}=${count}`).join(', ')}`,
  ].join('\n')
}

/**
 * mask_test 结果渲染（纯函数）。
 * @param {{ok: boolean, masked?: string, replaced?: number, distribution?: Array<{label?: string, count?: number}>, error?: string}} value - 工具结果。
 * @returns {string} 渲染文本。
 */
export function renderMaskTest(value) {
  if (!value.ok) return `mask_test failed: ${value.error ?? 'unknown error'}`
  const distribution = (value.distribution ?? []).map((entry) => `${entry.label}=${entry.count}`).join(', ')
  return [
    `mask_test: replaced ${value.replaced} PII value(s)${distribution ? ` (${distribution})` : ''}`,
    'masked:',
    value.masked,
  ].join('\n')
}

/**
 * 审计报告渲染（纯函数）：只输出脱敏预览、指纹与计数，绝不回显原文。
 * @param {object} report - scanText/scanFile 的结构化结果。
 * @param {string} [heading] - 首行标题前缀。
 * @returns {string} 渲染文本。
 */
export function renderAuditReport(report, heading = 'mask audit') {
  const summary = report.summary ?? {}
  const findings = report.findings ?? []
  const lines = [
    `${heading}: ${report.blocked ? 'BLOCKED' : 'OK'} (findings=${summary.totalFindings ?? 0}, block=${summary.blockCount ?? 0}, mask=${summary.maskCount ?? 0}, warn=${summary.warnCount ?? 0})`,
    `  disclaimer: ${report.disclaimer ?? ''}`,
  ]
  if (report.note) lines.push(`  note: ${report.note}`)
  if (report.urgentProcedure) lines.push(`  ${report.urgentProcedure}`)
  for (const f of findings.slice(0, 20)) {
    lines.push(`  - [${f.ruleId}/${f.action}] L${f.line} ${f.maskedPreview}: ${f.message}`)
  }
  if (findings.length > 20) lines.push(`  ... (${findings.length - 20} more findings)`)
  return lines.join('\n')
}

/**
 * mask_test 工具定义：试跑一段文本看替换效果；绝不回显原文。
 * @param {string[]} entities - 启用的实体类型。
 * @param {number} maxEntries - 单次 stripper 条目上限。
 * @returns {object} 工具定义。
 */
export function makeMaskTestTool(entities, maxEntries) {
  return defineTool({
    name: TOOL_MASK_TEST,
    description: 'Mask a snippet of text through the structured regex PII detector (phone, email, ID card, bank card, key, opt-in IP) and report the placeholder result plus replacement count and type…',
    parameters: {
      text: { type: 'string', required: true, description: 'The text to run through the structured regex PII masker (phone, email, ID card, bank card, key, opt-in IP). Free-text names, diagnoses, and addresses are not masked.' },
    },
    output: {
      schema: {
        type: 'object',
        additionalProperties: false,
        properties: {
          ok: { type: 'boolean', required: true },
          masked: { type: 'string' },
          replaced: { type: 'integer' },
          distribution: {
            type: 'array',
            items: {
              type: 'object',
              additionalProperties: false,
              properties: {
                label: { type: 'string' },
                count: { type: 'integer' },
              },
            },
          },
          error: { type: 'string' },
        },
      },
      render(_args, value) {
        return [{ type: 'text', text: renderMaskTest(value) }]
      },
    },
    isConcurrencySafe: () => true,
    async execute(args, exec) {
      exec.signal?.throwIfAborted()
      try {
        const stripper = createStripper({ entities, maxEntries })
        const masked = stripper.strip(args.text)
        const stats = stripper.stats()
        return {
          ok: true,
          masked,
          replaced: stats.replaced,
          distribution: Object.entries(stats.distribution).map(([label, count]) => ({ label, count })),
        }
      } catch (error) {
        return { ok: false, masked: '', replaced: 0, distribution: [], error: messageOf(error) }
      }
    },
  })
}

export function makeMaskScanTextTool() {
  return defineTool({
    name: TOOL_MASK_SCAN_TEXT,
    description: 'Run offline local DLP self-check on text (state secret marks, CN ID/bank/phone/USCC checksums, secrets, CN name co-occurrence, insider proximity). Never echoes plaintext.',
    parameters: {
      text: { type: 'string', required: true, description: 'Text to scan locally without network access.' },
      allowSyntheticFixtures: { type: 'boolean', description: 'Optional flag to skip synthetic ID fixture hits.' },
    },
    output: {
      schema: {
        type: 'object',
        additionalProperties: false,
        properties: {
          ok: { type: 'boolean', required: true },
          blocked: { type: 'boolean', required: true },
          stateSecretDetected: { type: 'boolean', required: true },
          disclaimer: { type: 'string', required: true },
          urgentProcedure: { type: 'string' },
          summary: {
            type: 'object',
            required: true,
            additionalProperties: false,
            properties: {
              totalFindings: { type: 'integer' },
              blockCount: { type: 'integer' },
              maskCount: { type: 'integer' },
              warnCount: { type: 'integer' },
              suppressedByBaseline: { type: 'integer' },
              suppressedByInlineIgnore: { type: 'integer' },
            },
          },
          findings: {
            type: 'array',
            required: true,
            items: {
              type: 'object',
              additionalProperties: false,
              properties: {
                ruleId: { type: 'string' },
                severity: { type: 'string', enum: ['error', 'warn', 'info'] },
                action: { type: 'string', enum: ['block', 'mask', 'warn'] },
                entryPath: { type: 'string' },
                line: { type: 'integer' },
                maskedPreview: { type: 'string' },
                fingerprintSha256: { type: 'string' },
                message: { type: 'string' },
                urgentProcedure: { type: 'string' },
              },
            },
          },
        },
      },
      render(_args, value) {
        return [{ type: 'text', text: renderAuditReport(value, 'mask_scan_text') }]
      },
    },
    isConcurrencySafe: () => true,
    async execute(args, exec) {
      exec.signal?.throwIfAborted()
      return scanText(args.text, { allowSyntheticFixtures: args.allowSyntheticFixtures === true })
    },
  })
}

export function makeMaskScanFileTool() {
  return defineTool({
    name: TOOL_MASK_SCAN_FILE,
    description: 'Run offline local DLP self-check on a local text or OOXML (.docx/.xlsx/.pptx) file, inspecting tracked deletions, metadata, hidden sheets, and speaker notes without network access.',
    parameters: {
      filePath: { type: 'string', required: true, description: 'Local path to the file to scan offline.' },
    },
    output: {
      schema: {
        type: 'object',
        additionalProperties: false,
        properties: {
          ok: { type: 'boolean', required: true },
          blocked: { type: 'boolean', required: true },
          stateSecretDetected: { type: 'boolean', required: true },
          disclaimer: { type: 'string', required: true },
          urgentProcedure: { type: 'string' },
          summary: {
            type: 'object',
            required: true,
            additionalProperties: false,
            properties: {
              totalFindings: { type: 'integer' },
              blockCount: { type: 'integer' },
              maskCount: { type: 'integer' },
              warnCount: { type: 'integer' },
              suppressedByBaseline: { type: 'integer' },
              suppressedByInlineIgnore: { type: 'integer' },
            },
          },
          findings: {
            type: 'array',
            required: true,
            items: {
              type: 'object',
              additionalProperties: false,
              properties: {
                ruleId: { type: 'string' },
                severity: { type: 'string', enum: ['error', 'warn', 'info'] },
                action: { type: 'string', enum: ['block', 'mask', 'warn'] },
                entryPath: { type: 'string' },
                line: { type: 'integer' },
                maskedPreview: { type: 'string' },
                fingerprintSha256: { type: 'string' },
                message: { type: 'string' },
                urgentProcedure: { type: 'string' },
              },
            },
          },
          fileType: { type: 'string', required: true },
          fileName: { type: 'string', required: true },
          note: { type: 'string' },
        },
      },
      render(_args, value) {
        const heading = value.fileName === undefined
          ? 'mask_scan_file'
          : `mask_scan_file: ${value.fileName} (${value.fileType ?? 'unknown'})`
        return [{ type: 'text', text: renderAuditReport(value, heading) }]
      },
    },
    isConcurrencySafe: () => true,
    async execute(args, exec) {
      exec.signal?.throwIfAborted()
      return scanFile(args.filePath)
    },
  })
}

/**
 * 插件挂载。enabled:false 时不注册任何东西；非法配置在加载期响亮抛错。
 * @param {import('@deepseek-ai/cordis').Context} ctx - Cordis 上下文。
 * @param {Partial<Config>} [config] - 插件配置。
 */
export function apply(ctx, config = {}) {
  if (!isFiberLive(ctx)) return
  const resolved = resolveConfig(config)
  if (resolved.enabled === false) return

  const logger = ctx.logger(PLUGIN_NAME)
  const warn = (message) => logger.warn(message)
  const eventGate = makeEventGate(KNOWN_SESSION_EVENT_TYPES, probeIgnorableAppend(ctx.get('sessionData')), warn)

  // --- 恢复表：可选 storageDomain 的 'dsh_mask' 领域（异步打开，操作路径 await）。
  // storageDomain 缺失（bare profile 未组合存储栈）时降级为纯内存恢复表，
  // persistRestoreTable 视为 no-op 并一次性告警（可选 seam 失败关闭，绝不卡 pending）。
  const storageDomain = ctx.get('storageDomain')
  /** @type {Promise<any>|null} 打开的领域（含 table/close），RestoreStore 按需消费。 */
  let domainPromise = null
  if (storageDomain !== undefined) {
    // V2 形态（A02 T1，与 dsh-score/src/index.ts 同构）：effect 先注册，disposer
    // 通过闭包读取 domainPromise，因此卸载竞态（apply 期间卸载）不再把 close 挂在
    // 一个 INACTIVE_EFFECT 的 ctx.effect 上——句柄要么被消费方持有、要么由本
    // disposer 关闭，绝不泄漏，也不再有浮空 promise 被静默吞掉。
    domainPromise = (async () => storageDomain.open(dshMaskDomainSpec))()
    // 拒绝必须可见：打开失败在此响亮告警一次（绝不空 catch 吞掉）；消费方
    // （RestoreStore）按操作继续走各自 onError 路径。
    domainPromise.catch((error) => {
      warn(`storage domain unavailable: ${messageOf(error)}`)
    })
    ctx.effect(() => () => {
      // 打开失败时没有句柄可关，故这里只忽略「无句柄可关」这一种情况。
      void domainPromise.then((domain) => domain.close()).catch(() => {})
    }, `${PLUGIN_NAME}.domain.close`)
  } else if (resolved.persistRestoreTable) {
    warn('storageDomain not composed: the restore table is memory-only (lost on restart). Compose the storage stack (storage / storage-json / storage-domain) in the profile, or set persistRestoreTable: false.')
  }

  const store = new RestoreStore({
    entities: resolved.entities,
    maxEntries: resolved.maxRestoreEntriesPerSession,
    maxSessions: resolved.maxSessions,
    persist: resolved.persistRestoreTable,
    domainPromise: resolved.persistRestoreTable ? domainPromise : null,
    onError: (error) => warn(messageOf(error)),
  })

  // --- 运行时开关（/mask on|off；按会话隔离，重启回到默认开启）。
  // 一个会话关闭遮罩不得让其他并行会话的 PII 也失去保护。
  const runtimeDisabled = new Set()
  const isRuntimeEnabled = (sessionId) =>
    sessionId === undefined || sessionId === null || sessionId === ''
      ? true
      : !runtimeDisabled.has(String(sessionId))

  const fiber = /** @type {any} */ (ctx?.fiber)
  const trackPersist = (sessionId) => {
    // Cordis 4.3 的 task 接收回调。复用已启动的写入，旧版或已卸载的 fiber 不登记任务。
    const pending = store.persist(sessionId)
    const tracked = typeof fiber?.task === 'function' && !fiber.signal?.aborted
      ? fiber.task(() => pending)
      : pending
    void tracked.catch(() => warn('restore table persistence failed'))
  }

  // --- agent/pre-step 遮罩（waterfall：先 next() 取下游决策，再遮罩其消息）。
  if (resolved.scope.includes(SCOPES.MESSAGES)) {
    ctx.on('agent/pre-step', async ({ agent, messages }, next) => {
      if (fiber?.isDisposed || fiber?.signal?.aborted) return next()
      const sessionId = agent?.session?.id
      if (!isRuntimeEnabled(sessionId)) return next()
      const decision = await next()
      if (decision.kind !== 'enter') return decision
      if (sessionId === undefined || sessionId === null || sessionId === '') return decision
      const stripper = store.stripperFor(sessionId)
      const before = stripper.stats()
      const { messages: maskedMessages, replaced } = maskMessages(decision.messages, stripper)
      if (replaced === 0) return decision
      const after = stripper.stats()
      const distribution = {}
      for (const [label, count] of Object.entries(after.distribution)) {
        const delta = count - (before.distribution[label] ?? 0)
        if (delta > 0) distribution[label] = delta
      }
      trackPersist(sessionId)
      maybeAppendSessionEvent(agent.session, SESSION_EVENTS.APPLIED, {
        sessionId,
        replaced,
        distribution,
      }, eventGate, warn)
      return { kind: 'enter', messages: maskedMessages }
    })
  }

  // --- tools/post-execute 遮罩（scope: tools）：工具结果 text 块里的 PII 在回喂模型
  // 与落盘前脱敏为占位符。工具入参本身无法在 pre-execute 改写（上游契约），故 tools
  // 作用域落在结果这一可改写的模型可见面（见 ARCHITECTURE.md）。
  if (resolved.scope.includes(SCOPES.TOOLS)) {
    ctx.on('tools/post-execute', async (exec, result, next) => {
      if (fiber?.isDisposed || fiber?.signal?.aborted) return next()
      const sessionId = exec?.agent?.session?.id
      if (!isRuntimeEnabled(sessionId)) return next()
      const decision = await next()
      if (decision.kind !== 'accept') return decision
      if (sessionId === undefined || sessionId === null || sessionId === '') return decision
      const stripper = store.stripperFor(sessionId)
      const before = stripper.stats()
      const { blocks: maskedBlocks, replaced } = maskContentBlocks(result.content, stripper)
      if (replaced === 0) return decision
      const after = stripper.stats()
      const distribution = {}
      for (const [label, count] of Object.entries(after.distribution)) {
        const delta = count - (before.distribution[label] ?? 0)
        if (delta > 0) distribution[label] = delta
      }
      trackPersist(sessionId)
      maybeAppendSessionEvent(exec.agent?.session, SESSION_EVENTS.APPLIED, {
        sessionId,
        replaced,
        distribution,
      }, eventGate, warn)
      return { kind: 'accept', content: maskedBlocks }
    })
  }

  // Service Provider — 实现注册处：ctx.commands.register（/mask 命令）与 ctx.inject(['tools']) 的工具注册（下方两段）。
  // --- /mask 命令（Consumer）。
  if (resolved.registerCommand) {
    ctx.commands.register({
      name: COMMAND_NAME,
      description: 'PII masking status and controls: status (replaced count + type distribution), on/off (runtime toggle), restore <text> (unmap placeholders to this session\'s values), help.',
      input: { hint: '[status | on | off | restore <text> | help]' },
      // `recordInput: false` —— 输入侧的同类泄漏闸（2026-10-13，用户裁定）。
      //
      // 为什么必须关：宿主把 `parsed.rawInput`（逐字原文）写进 `command/run` 事件的 `args`
      // 字段（dsh-commands `index.ts:376`），而该事件同样进持久会话转录。于是
      // `/mask restore 13812345678`（用户直接粘贴明文）会把 PII 写进日志 —— 与
      // 结果侧那条缺陷同一个洞，只是入口不同。关掉它后 `args` 字段整体缺席（宿主
      // `index.ts:215` 只在显式设置时才带上该键）。
      //
      // 代价（如实记录，勿以为无损）：`recordInput` 是**命令级、无子命令粒度**
      // （宿主 `types.ts:75`），所以 `status` / `on` / `off` 的 args 也一并退出转录。
      // 这三条都是无参数或单关键词调用，信息量本来就为零；而恢复映射本身另有
      // 交付文件与 `mask/applied` 审计事件承载，不依赖 args。因此这是净收益。
      recordInput: false,
      async handler(invocation) {
        return handleMaskCommand(invocation)
      },
    })
  }

  /**
   * /mask 命令处理器。
   * @param {import('@deepseek-ai/dsh-commands').CommandInvocation} invocation - 命令调用。
   * @returns {Promise<import('@deepseek-ai/dsh-commands').CommandResult>} 命令结果。
   */
  async function handleMaskCommand(invocation) {
    const { agent, rawInput } = invocation
    const sessionId = agent?.session?.id
    const input = (rawInput ?? '').trim()
    const [action, ...rest] = input.split(/\s+/u)
    const actionKey = (action || 'status').toLowerCase()
    try {
      if (actionKey === 'help' || !['status', 'on', 'off', 'audit', 'restore'].includes(actionKey)) {
        return { kind: 'success', text: HELP_TEXT }
      }
      if (actionKey === 'audit') {
        const snippet = rest.join(' ')
        if (snippet === '') {
          return { kind: 'error', text: 'mask: audit requires text, e.g. /mask audit <text>' }
        }
        const report = scanText(snippet)
        return { kind: report.blocked ? 'error' : 'success', text: renderAuditReport(report) }
      }
      if (actionKey === 'on') {
        if (sessionId === undefined || sessionId === null || sessionId === '') {
          return { kind: 'error', text: 'mask: on requires an active session' }
        }
        runtimeDisabled.delete(String(sessionId))
        return { kind: 'success', text: 'mask: masking enabled (runtime; config.enabled is the persistent switch)' }
      }
      if (actionKey === 'off') {
        if (sessionId === undefined || sessionId === null || sessionId === '') {
          return { kind: 'error', text: 'mask: off requires an active session' }
        }
        runtimeDisabled.add(String(sessionId))
        return { kind: 'success', text: 'mask: masking disabled (runtime; re-enable with /mask on)' }
      }
      if (actionKey === 'status') {
        const stats = sessionId ? store.stats(sessionId) : { replaced: 0, distribution: {} }
        return { kind: 'success', text: renderStatus({ enabled: isRuntimeEnabled(sessionId), ...stats }) }
      }
      if (actionKey === 'restore') {
        const snippet = rest.join(' ')
        if (sessionId === undefined || sessionId === null || sessionId === '') {
          return { kind: 'error', text: 'mask: restore requires an active session' }
        }
        if (snippet === '') {
          return { kind: 'error', text: `mask: restore needs text, e.g. /mask restore <PHONE_1>\n${RESTORE_NO_ARG_NOTE}` }
        }
        const { text: restored, placeholders } = await store.restoreDetailed(sessionId, snippet)
        if (placeholders.length === 0) {
          return {
            kind: 'success',
            text: [
              'mask: restore found no placeholder this session knows — nothing was revealed or written.',
              '  Pass a placeholder exactly as the model saw it, e.g. /mask restore <PHONE_1>',
            ].join('\n'),
          }
        }
        // 安全缺陷修复点：宿主把 result.text 原样写进持久会话日志（command/done），
        // 客户端又从同一条事件渲染用户可见输出 ⇒ 结果文本既是转录也是日志。
        // 因此明文绝不进结果文本，只进受控文件，结果里只回路径 + 占位符名。
        const delivery = await deliverPlaintext({
          dir: resolveRestoreDir(resolved.restoreDir),
          sessionId,
          text: restored,
        })
        return { kind: 'success', text: renderRestore({ placeholders, path: delivery.path }) }
      }
      return { kind: 'success', text: HELP_TEXT }
    } catch (error) {
      // 失败关闭：交付失败也绝不回退到「把明文放进结果文本」。错误消息同样过
      // redactText（ARCHITECTURE「Sanitize before display/log」），因为它同样会进日志。
      const message = redactText(`mask: ${actionKey} failed: ${messageOf(error)}`)
      logger.error(message)
      return { kind: 'error', text: message }
    }
  }

  // --- mask_test + mask_scan_text + mask_scan_file 模型工具（Consumer；tools 服务存在时才注册）。
  if (resolved.registerTools) {
    ctx.inject(['tools'], (toolCtx) => {
      if (!isFiberLive(toolCtx)) return
      const registerTools = () => {
        const disposers = [
          toolCtx.tools.register(makeMaskTestTool(resolved.entities, resolved.maxRestoreEntriesPerSession)),
          toolCtx.tools.register(makeMaskScanTextTool()),
          toolCtx.tools.register(makeMaskScanFileTool()),
        ]
        return () => {
          for (let i = disposers.length - 1; i >= 0; i--) {
            if (typeof disposers[i] === 'function') disposers[i]()
          }
        }
      }
      if (typeof toolCtx.effect === 'function') {
        toolCtx.effect(registerTools, 'dsh-mask: tools')
      } else {
        registerTools()
      }
    })
  }
}

export {
  // 复用/测试面：纯函数与词汇。
  RestoreStore,
  createStripper,
  maskMessages,
  maskContentBlocks,
  makeEventGate,
  maybeAppendSessionEvent,
  dshMaskDomainSpec,
  nerUnsupported,
  nerModeUnsupported,
  scopeUnsupported,
  scanText,
  scanFile,
  verifyPostMask,
  createBaseline,
  STATE_SECRET_WARNING,
}
export {
  isValidChinaIdCard,
  isValidLuhn,
  isValidUscc,
  shannonEntropy,
  isAnchoredHighEntropySecret,
  encryptVaultEntry,
  decryptVaultEntry,
  isBaselineRuleOverridable,
  isOutboundDetokenizeBlocked,
} from './lib/cn-validators.mjs'
