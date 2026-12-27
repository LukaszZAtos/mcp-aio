/**
 * R547: osiris-lite loop feedback envelope (`osiris.mcp-aio.loop-feedback/v1`)
 * and its acknowledgement (`osiris.mcp-aio.loop-ack/v1`).
 *
 * Osiris sends the existing feedback report plus `schema` and `loop` to the
 * same `POST /api/observability/feedback` route. A body without `schema` and
 * `loop` stays on the old report path unchanged. A wrong `schema` is an
 * explicit 400 error (`OSIRIS_LOOP_SCHEMA_UNSUPPORTED`); a valid schema with an
 * invalid envelope or loop answers 200 with `status: "rejected"` and the reasons
 * in `errors`. Accepted loops are stored on the report (owner-scoped like old
 * reports) and feed the read-only loop read model in the console. No new MCP
 * tool and no new route.
 *
 * Contract: osiris-lite `docs/integration/mcp-aio-feedback.md`.
 */
import { redactText } from './redact.js'

export const OSIRIS_LOOP_FEEDBACK_SCHEMA = 'osiris.mcp-aio.loop-feedback/v1' as const
export const OSIRIS_LOOP_ACK_SCHEMA = 'osiris.mcp-aio.loop-ack/v1' as const
export const OSIRIS_LOOP_READ_MODEL_FORMAT = 'mcp-aio-osiris-loop-read-model-v1' as const
export const OSIRIS_LOOP_MAX_REPORT_BYTES = 262_144
export const OSIRIS_LOOP_MAX_CALLS = 500
export const OSIRIS_LOOP_DEFAULT_MAX_DURATION_MS = 600_000
export const OSIRIS_LOOP_MAX_ACK_ERRORS = 20

export type OsirisLoopStatus = 'OK' | 'DEGRADED' | 'ERROR'
export type OsirisLoopCostStatus = 'measured' | 'not_measured'
export type OsirisLoopPathStatus = 'PASS' | 'FAIL' | 'SKIPPED'
export type OsirisLoopDecision = 'continue' | 'stop' | 'retry'

export interface OsirisLoopError {
  code: string
  phase: string
  count: number
  fatal: boolean
}

export interface OsirisLoopPath {
  name: string
  status: OsirisLoopPathStatus
  evidence: string
}

export interface OsirisLoopPayload {
  loop_id: string
  round: string
  task_id: string
  workspace_id: string
  started_at: string
  finished_at: string
  duration_ms: number
  status: OsirisLoopStatus
  cost_usd: number | null
  cost_status: OsirisLoopCostStatus
  errors: OsirisLoopError[]
  paths: OsirisLoopPath[]
}

export interface OsirisLoopAckAction {
  id: string
  action: string
  reason: string
}

export interface OsirisLoopAckLimits {
  max_cost_usd: number | null
  max_duration_ms: number | null
}

export interface OsirisLoopAckError {
  code: string
  message: string
}

export interface OsirisLoopAck {
  schema: typeof OSIRIS_LOOP_ACK_SCHEMA
  loop_id: string
  received_at: string
  status: 'accepted' | 'rejected'
  decision: OsirisLoopDecision
  next_actions: OsirisLoopAckAction[]
  limits: OsirisLoopAckLimits
  errors: OsirisLoopAckError[]
}

/** Stored on an accepted feedback report; everything else stays as before. */
export interface ObservabilityLoopRecord extends OsirisLoopPayload {
  decision: OsirisLoopDecision
  next_actions: OsirisLoopAckAction[]
  received_at: string
}

export interface OsirisLoopMappedCall {
  tool: string
  time: string
  result: 'ok' | 'error'
  error?: string
  durationMs?: number
}

export type OsirisLoopParseResult =
  | { kind: 'error'; status: 400 | 413; code: string; message: string }
  | { kind: 'ack'; accepted: false; ack: OsirisLoopAck }
  | {
      kind: 'ack'
      accepted: true
      ack: OsirisLoopAck
      nowMs: number
      report: {
        source: string
        generatedAt: string
        calls: OsirisLoopMappedCall[]
        loop: ObservabilityLoopRecord
      }
    }

const SOURCE_RE = /^[A-Za-z0-9][A-Za-z0-9._:@-]{0,63}$/
const ISO_UTC_RE = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(\.\d{1,3})?Z$/
const MAX_ID_LEN = 128
const MAX_ROUND_LEN = 16
const MAX_CODE_LEN = 64
const MAX_PATH_LEN = 200
const MAX_EVIDENCE_LEN = 256
const MAX_MESSAGE_LEN = 300

function isPlainObject(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

function isNonEmptyString(value: unknown, maxLen: number): value is string {
  return typeof value === 'string' && value.trim().length > 0 && value.trim().length <= maxLen
}

function isIsoUtc(value: unknown): value is string {
  return typeof value === 'string' && ISO_UTC_RE.test(value) && Number.isFinite(Date.parse(value))
}

function cleanText(value: string, maxLen: number): string {
  return redactText(value).replace(/[\u0000-\u001f\u007f]/g, ' ').trim().slice(0, maxLen)
}

function clip(value: string, maxLen: number): string {
  return value.slice(0, maxLen)
}

/** Limits returned in every ack; env overrides stay optional and bounded by validation. */
export function osirisLoopLimits(env: NodeJS.ProcessEnv = process.env): OsirisLoopAckLimits {
  const rawCost = typeof env.AGENT_ENV_OSIRIS_LOOP_MAX_COST_USD === 'string' ? env.AGENT_ENV_OSIRIS_LOOP_MAX_COST_USD.trim() : ''
  const rawDuration = typeof env.AGENT_ENV_OSIRIS_LOOP_MAX_DURATION_MS === 'string' ? env.AGENT_ENV_OSIRIS_LOOP_MAX_DURATION_MS.trim() : ''
  const cost = rawCost === '' ? Number.NaN : Number(rawCost)
  const duration = rawDuration === '' ? Number.NaN : Number(rawDuration)
  return {
    max_cost_usd: Number.isFinite(cost) && cost >= 0 ? cost : null,
    max_duration_ms: Number.isFinite(duration) && duration >= 0 ? Math.round(duration) : OSIRIS_LOOP_DEFAULT_MAX_DURATION_MS,
  }
}

/** Any body that carries `schema` or `loop` belongs to the loop envelope path. */
export function isOsirisLoopEnvelope(raw: unknown): boolean {
  return isPlainObject(raw) && (Object.prototype.hasOwnProperty.call(raw, 'schema') || Object.prototype.hasOwnProperty.call(raw, 'loop'))
}

function validateLoopPayload(value: unknown): { loop?: OsirisLoopPayload; errors: string[] } {
  const errors: string[] = []
  if (!isPlainObject(value)) return { errors: ['loop must be an object'] }
  if (!isNonEmptyString(value.loop_id, MAX_ID_LEN)) errors.push(`loop.loop_id must be a non-empty string (max ${MAX_ID_LEN})`)
  if (!isNonEmptyString(value.round, MAX_ROUND_LEN)) errors.push(`loop.round must be a non-empty string (max ${MAX_ROUND_LEN})`)
  if (!isNonEmptyString(value.task_id, MAX_ID_LEN)) errors.push(`loop.task_id must be a non-empty string (max ${MAX_ID_LEN})`)
  if (!isNonEmptyString(value.workspace_id, MAX_ID_LEN)) errors.push(`loop.workspace_id must be a non-empty string (max ${MAX_ID_LEN})`)
  if (!isIsoUtc(value.started_at)) errors.push('loop.started_at must be an ISO UTC timestamp')
  if (!isIsoUtc(value.finished_at)) errors.push('loop.finished_at must be an ISO UTC timestamp')
  if (isIsoUtc(value.started_at) && isIsoUtc(value.finished_at) && Date.parse(value.finished_at) < Date.parse(value.started_at)) {
    errors.push('loop.finished_at must not be before loop.started_at')
  }
  if (typeof value.duration_ms !== 'number' || !Number.isFinite(value.duration_ms) || value.duration_ms < 0) {
    errors.push('loop.duration_ms must be a non-negative number')
  }
  if (value.status !== 'OK' && value.status !== 'DEGRADED' && value.status !== 'ERROR') {
    errors.push('loop.status must be OK, DEGRADED or ERROR')
  }
  if (value.cost_status !== 'measured' && value.cost_status !== 'not_measured') {
    errors.push('loop.cost_status must be measured or not_measured')
  }
  if (value.cost_usd !== null && (typeof value.cost_usd !== 'number' || !Number.isFinite(value.cost_usd) || value.cost_usd < 0)) {
    errors.push('loop.cost_usd must be null or a non-negative number')
  }
  if (value.cost_status === 'measured' && (typeof value.cost_usd !== 'number' || !Number.isFinite(value.cost_usd))) {
    errors.push('loop.cost_usd is required when cost_status is measured')
  }
  if (value.cost_status === 'not_measured' && value.cost_usd !== null) {
    errors.push('loop.cost_usd must be null when cost_status is not_measured')
  }
  const loopErrors: OsirisLoopError[] = []
  if (!Array.isArray(value.errors)) {
    errors.push('loop.errors must be an array')
  } else {
    value.errors.forEach((item, index) => {
      if (!isPlainObject(item)) {
        errors.push(`loop.errors[${index}] must be an object`)
        return
      }
      if (!isNonEmptyString(item.code, MAX_CODE_LEN)) errors.push(`loop.errors[${index}].code must be a non-empty string (max ${MAX_CODE_LEN})`)
      if (!isNonEmptyString(item.phase, MAX_CODE_LEN)) errors.push(`loop.errors[${index}].phase must be a non-empty string (max ${MAX_CODE_LEN})`)
      if (!Number.isInteger(item.count) || (item.count as number) < 0) errors.push(`loop.errors[${index}].count must be a non-negative integer`)
      if (typeof item.fatal !== 'boolean') errors.push(`loop.errors[${index}].fatal must be a boolean`)
      if (isNonEmptyString(item.code, MAX_CODE_LEN) && isNonEmptyString(item.phase, MAX_CODE_LEN) && Number.isInteger(item.count) && (item.count as number) >= 0 && typeof item.fatal === 'boolean') {
        loopErrors.push({
          code: cleanText(item.code, MAX_CODE_LEN),
          phase: cleanText(item.phase, MAX_CODE_LEN),
          count: item.count as number,
          fatal: item.fatal,
        })
      }
    })
  }
  const loopPaths: OsirisLoopPath[] = []
  if (!Array.isArray(value.paths)) {
    errors.push('loop.paths must be an array')
  } else {
    value.paths.forEach((item, index) => {
      if (!isPlainObject(item)) {
        errors.push(`loop.paths[${index}] must be an object`)
        return
      }
      if (!isNonEmptyString(item.name, MAX_PATH_LEN)) errors.push(`loop.paths[${index}].name must be a non-empty string (max ${MAX_PATH_LEN})`)
      if (item.status !== 'PASS' && item.status !== 'FAIL' && item.status !== 'SKIPPED') {
        errors.push(`loop.paths[${index}].status must be PASS, FAIL or SKIPPED`)
      }
      if (!isNonEmptyString(item.evidence, MAX_EVIDENCE_LEN)) errors.push(`loop.paths[${index}].evidence must be a non-empty string (max ${MAX_EVIDENCE_LEN})`)
      if (isNonEmptyString(item.name, MAX_PATH_LEN) && (item.status === 'PASS' || item.status === 'FAIL' || item.status === 'SKIPPED') && isNonEmptyString(item.evidence, MAX_EVIDENCE_LEN)) {
        loopPaths.push({
          name: cleanText(item.name, MAX_PATH_LEN),
          status: item.status,
          evidence: cleanText(item.evidence, MAX_EVIDENCE_LEN),
        })
      }
    })
  }
  if (errors.length > 0) return { errors }
  return {
    errors: [],
    loop: {
      loop_id: (value.loop_id as string).trim(),
      round: (value.round as string).trim(),
      task_id: (value.task_id as string).trim(),
      workspace_id: (value.workspace_id as string).trim(),
      started_at: new Date(Date.parse(value.started_at as string)).toISOString(),
      finished_at: new Date(Date.parse(value.finished_at as string)).toISOString(),
      duration_ms: Math.round((value.duration_ms as number) * 1000) / 1000,
      status: value.status as OsirisLoopStatus,
      cost_usd: value.cost_usd === null ? null : Math.round((value.cost_usd as number) * 1_000_000) / 1_000_000,
      cost_status: value.cost_status as OsirisLoopCostStatus,
      errors: loopErrors,
      paths: loopPaths,
    },
  }
}

function validateEnvelope(body: Record<string, unknown>): {
  errors: string[]
  source?: string
  generatedAt?: string
  calls?: OsirisLoopMappedCall[]
  loop?: OsirisLoopPayload
} {
  const errors: string[] = []
  const source = typeof body.source === 'string' ? body.source.trim() : ''
  if (!source || !SOURCE_RE.test(source)) {
    errors.push('source must be 1-64 characters: letters, digits, dot, underscore, colon, at or hyphen.')
  }
  const generatedAt = isIsoUtc(body.generated_at) ? new Date(Date.parse(body.generated_at)).toISOString() : ''
  if (!generatedAt) errors.push('generated_at must be an ISO UTC timestamp')
  const summary = isPlainObject(body.summary) ? body.summary : null
  if (!summary) {
    errors.push('summary must be an object')
  } else {
    for (const key of ['call_count', 'ok_count', 'error_count'] as const) {
      if (!Number.isInteger(summary[key]) || (summary[key] as number) < 0) errors.push(`summary.${key} must be a non-negative integer`)
    }
    if (!isPlainObject(summary.error_codes)) {
      errors.push('summary.error_codes must be an object')
    } else {
      for (const [key, count] of Object.entries(summary.error_codes)) {
        if (!isNonEmptyString(key, MAX_CODE_LEN) || !Number.isInteger(count) || (count as number) < 0) {
          errors.push('summary.error_codes must map error codes to non-negative integers')
          break
        }
      }
    }
  }
  const calls: OsirisLoopMappedCall[] = []
  if (!Array.isArray(body.calls)) {
    errors.push('calls must be an array')
  } else {
    if (body.calls.length > OSIRIS_LOOP_MAX_CALLS) {
      errors.push(`calls holds ${body.calls.length} entries; limit is ${OSIRIS_LOOP_MAX_CALLS}`)
    }
    body.calls.forEach((item, index) => {
      if (!isPlainObject(item)) {
        errors.push(`calls[${index}] must be an object`)
        return
      }
      const tool = isNonEmptyString(item.tool, 120) ? item.tool.trim() : ''
      if (!tool) errors.push(`calls[${index}].tool must be a non-empty string (max 120)`)
      const durationOk = typeof item.duration_ms === 'number' && Number.isFinite(item.duration_ms) && item.duration_ms >= 0
      if (!durationOk) errors.push(`calls[${index}].duration_ms must be a non-negative number`)
      if (item.result !== 'OK' && item.result !== 'ERROR') errors.push(`calls[${index}].result must be OK or ERROR`)
      if (item.result === 'OK' && item.error !== null) errors.push(`calls[${index}].error must be null for OK`)
      if (item.result === 'ERROR' && !isNonEmptyString(item.error, MAX_CODE_LEN)) {
        errors.push(`calls[${index}].error must be a non-empty error code (max ${MAX_CODE_LEN})`)
      }
      if (typeof item.response_bytes !== 'number' || !Number.isFinite(item.response_bytes) || item.response_bytes < 0) {
        errors.push(`calls[${index}].response_bytes must be a non-negative number`)
      }
      if (!isIsoUtc(item.timestamp)) errors.push(`calls[${index}].timestamp must be an ISO UTC timestamp`)
      if (
        tool &&
        durationOk &&
        (item.result === 'OK' || item.result === 'ERROR') &&
        (item.result === 'OK' ? item.error === null : isNonEmptyString(item.error, MAX_CODE_LEN)) &&
        isIsoUtc(item.timestamp)
      ) {
        calls.push({
          tool: cleanText(tool, 128),
          time: new Date(Date.parse(item.timestamp)).toISOString(),
          result: item.result === 'OK' ? 'ok' : 'error',
          ...(item.result === 'ERROR' ? { error: cleanText(item.error as string, 500) } : {}),
          durationMs: Math.round(item.duration_ms as number),
        })
      }
    })
    if (summary && Number.isInteger(summary.call_count) && summary.call_count !== body.calls.length) {
      errors.push('summary.call_count must equal calls.length')
    }
  }
  const loopResult = validateLoopPayload(body.loop)
  errors.push(...loopResult.errors)
  if (errors.length > 0) return { errors }
  return { errors: [], source, generatedAt, calls, loop: loopResult.loop }
}

function decisionFor(loop: OsirisLoopPayload): { decision: OsirisLoopDecision; next_actions: OsirisLoopAckAction[]; errors: OsirisLoopAckError[] } {
  const failedPaths = loop.paths.filter((path) => path.status === 'FAIL')
  const fatal = loop.errors.find((error) => error.fatal)
  const warnings: OsirisLoopAckError[] = loop.errors.map((error) => ({
    code: clip(error.code, MAX_CODE_LEN),
    message: clip(`${error.phase}: ${error.count} error(s), fatal=${error.fatal}`, MAX_MESSAGE_LEN),
  }))
  if (loop.status === 'ERROR' || fatal) {
    const reason = fatal ? `fatal error ${fatal.code} in ${fatal.phase}` : 'loop status is ERROR'
    return {
      decision: 'stop',
      next_actions: [{ id: clip(`${loop.loop_id}-stop`, MAX_PATH_LEN), action: 'stop_loop', reason: clip(cleanText(reason, MAX_PATH_LEN), MAX_PATH_LEN) }],
      errors: warnings,
    }
  }
  if (loop.status === 'DEGRADED' || failedPaths.length > 0 || loop.errors.length > 0) {
    if (failedPaths.length > 0) {
      return {
        decision: 'retry',
        next_actions: failedPaths.map((path, index) => ({
          id: clip(`${loop.loop_id}-retry-${index + 1}`, MAX_PATH_LEN),
          action: 'retry_failed_path',
          reason: clip(cleanText(`${path.name} failed: ${path.evidence}`, MAX_PATH_LEN), MAX_PATH_LEN),
        })),
        errors: warnings,
      }
    }
    return {
      decision: 'retry',
      next_actions: [
        {
          id: clip(`${loop.loop_id}-retry`, MAX_PATH_LEN),
          action: 'retry_loop',
          reason: clip(loop.status === 'DEGRADED' ? 'loop status is DEGRADED' : `loop reported ${loop.errors.length} error(s)`, MAX_PATH_LEN),
        },
      ],
      errors: warnings,
    }
  }
  return { decision: 'continue', next_actions: [], errors: warnings }
}

export function buildOsirisLoopAck(
  loop: OsirisLoopPayload,
  receivedAt: string,
  limits: OsirisLoopAckLimits = osirisLoopLimits(),
): OsirisLoopAck {
  const { decision, next_actions, errors } = decisionFor(loop)
  return {
    schema: OSIRIS_LOOP_ACK_SCHEMA,
    loop_id: loop.loop_id,
    received_at: receivedAt,
    status: 'accepted',
    decision,
    next_actions,
    limits,
    errors,
  }
}

export function buildOsirisLoopRejectedAck(
  loopId: string,
  errors: readonly string[],
  receivedAt: string,
  limits: OsirisLoopAckLimits = osirisLoopLimits(),
): OsirisLoopAck {
  const messages = errors.length > 0 ? errors : ['loop feedback did not pass validation']
  return {
    schema: OSIRIS_LOOP_ACK_SCHEMA,
    loop_id: loopId,
    received_at: receivedAt,
    status: 'rejected',
    decision: 'stop',
    next_actions: [],
    limits,
    errors: messages.slice(0, OSIRIS_LOOP_MAX_ACK_ERRORS).map((message) => ({
      code: 'OSIRIS_LOOP_INVALID',
      message: clip(cleanText(message, MAX_MESSAGE_LEN) || 'invalid loop feedback', MAX_MESSAGE_LEN),
    })),
  }
}

/**
 * Parses a loop envelope. Wrong `schema` (or a missing one) is an explicit
 * error; a valid schema with invalid content answers a rejected ack when the
 * loop id is available, so the caller can return a valid ack envelope.
 */
export function parseOsirisLoopFeedback(
  raw: unknown,
  nowMs: number = Date.now(),
  limits: OsirisLoopAckLimits = osirisLoopLimits(),
): OsirisLoopParseResult {
  if (!isPlainObject(raw)) return { kind: 'error', status: 400, code: 'OSIRIS_LOOP_INVALID', message: 'Body must be a JSON object.' }
  let serializedBytes = 0
  try {
    serializedBytes = Buffer.byteLength(JSON.stringify(raw))
  } catch {
    return { kind: 'error', status: 400, code: 'OSIRIS_LOOP_INVALID', message: 'Body must be serializable JSON.' }
  }
  if (serializedBytes > OSIRIS_LOOP_MAX_REPORT_BYTES) {
    return {
      kind: 'error',
      status: 413,
      code: 'FEEDBACK_TOO_LARGE',
      message: `Report is ${serializedBytes} bytes; limit is ${OSIRIS_LOOP_MAX_REPORT_BYTES}.`,
    }
  }
  if (raw.schema !== OSIRIS_LOOP_FEEDBACK_SCHEMA) {
    const seen = typeof raw.schema === 'string' ? raw.schema.trim().slice(0, 80) : ''
    return {
      kind: 'error',
      status: 400,
      code: 'OSIRIS_LOOP_SCHEMA_UNSUPPORTED',
      message: seen
        ? `Unsupported osiris loop schema "${seen}"; expected "${OSIRIS_LOOP_FEEDBACK_SCHEMA}".`
        : `schema must be "${OSIRIS_LOOP_FEEDBACK_SCHEMA}".`,
    }
  }
  const receivedAt = new Date(nowMs).toISOString()
  const validated = validateEnvelope(raw)
  const loopRef = isPlainObject(raw.loop) ? raw.loop : null
  const loopId = loopRef && isNonEmptyString(loopRef.loop_id, MAX_ID_LEN) ? loopRef.loop_id.trim() : null
  if (validated.errors.length > 0 || !validated.source || !validated.generatedAt || !validated.calls || !validated.loop) {
    if (!loopId) {
      return {
        kind: 'error',
        status: 400,
        code: 'OSIRIS_LOOP_INVALID',
        message: validated.errors.length > 0 ? validated.errors.slice(0, 3).join('; ') : 'loop.loop_id is required.',
      }
    }
    return {
      kind: 'ack',
      accepted: false,
      ack: buildOsirisLoopRejectedAck(loopId, validated.errors, receivedAt, limits),
    }
  }
  const loop = validated.loop
  const ack = buildOsirisLoopAck(loop, receivedAt, limits)
  const record: ObservabilityLoopRecord = {
    ...loop,
    errors: loop.errors.map((error) => ({ ...error })),
    paths: loop.paths.map((path) => ({ ...path })),
    decision: ack.decision,
    next_actions: ack.next_actions.map((action) => ({ ...action })),
    received_at: receivedAt,
  }
  return {
    kind: 'ack',
    accepted: true,
    ack,
    nowMs,
    report: {
      source: validated.source,
      generatedAt: validated.generatedAt,
      calls: validated.calls,
      loop: record,
    },
  }
}

/** Re-validates a stored loop record when the feedback store loads from disk. */
export function sanitizeStoredLoop(raw: unknown): ObservabilityLoopRecord | null {
  if (!isPlainObject(raw)) return null
  const loopResult = validateLoopPayload(raw)
  if (!loopResult.loop) return null
  if (raw.decision !== 'continue' && raw.decision !== 'stop' && raw.decision !== 'retry') return null
  if (!isIsoUtc(raw.received_at)) return null
  const actions: OsirisLoopAckAction[] = []
  if (!Array.isArray(raw.next_actions)) return null
  for (const item of raw.next_actions) {
    if (!isPlainObject(item)) return null
    if (!isNonEmptyString(item.id, MAX_PATH_LEN) || !isNonEmptyString(item.action, MAX_PATH_LEN) || !isNonEmptyString(item.reason, MAX_PATH_LEN)) return null
    actions.push({ id: item.id.trim(), action: item.action.trim(), reason: item.reason.trim() })
  }
  return {
    ...loopResult.loop,
    decision: raw.decision,
    next_actions: actions,
    received_at: new Date(Date.parse(raw.received_at)).toISOString(),
  }
}

export interface OsirisLoopReadModelRow {
  loopId: string
  round: string
  taskId: string
  workspaceId: string
  status: OsirisLoopStatus
  decision: OsirisLoopDecision
  ackStatus: 'accepted'
  durationMs: number
  costUsd: number | null
  costStatus: OsirisLoopCostStatus
  startedAt: string
  finishedAt: string
  receivedAt: string
  errors: number
  fatalErrors: number
  failedPaths: number
  paths: number
  nextActions: number
}

export interface OsirisLoopReadModel {
  format: typeof OSIRIS_LOOP_READ_MODEL_FORMAT
  generatedAt: string
  readOnly: true
  limits: OsirisLoopAckLimits
  summary: {
    loops: number
    byStatus: Record<OsirisLoopStatus, number>
    byDecision: Record<OsirisLoopDecision, number>
    durationMs: { total: number; avg: number; max: number }
    costUsd: { total: number | null; measuredLoops: number; notMeasuredLoops: number; status: 'measured' | 'not_measured' }
    errorCount: number
    fatalErrorCount: number
    failedPaths: number
    skippedPaths: number
    rounds: string[]
    lastReceivedAt: string | null
    lastFinishedAt: string | null
  }
  loops: OsirisLoopReadModelRow[]
}

function roundUsd(value: number): number {
  return Math.round(value * 1_000_000) / 1_000_000
}

/** Read-only loop metrics from owner-scoped feedback reports. */
export function buildOsirisLoopReadModel(
  reports: readonly { loop?: ObservabilityLoopRecord | null }[],
  nowMs: number = Date.now(),
  limits: OsirisLoopAckLimits = osirisLoopLimits(),
): OsirisLoopReadModel {
  const records = reports
    .map((report) => report.loop)
    .filter((record): record is ObservabilityLoopRecord => Boolean(record))
    .sort((a, b) => b.received_at.localeCompare(a.received_at) || b.finished_at.localeCompare(a.finished_at) || a.loop_id.localeCompare(b.loop_id))
  const byStatus: Record<OsirisLoopStatus, number> = { OK: 0, DEGRADED: 0, ERROR: 0 }
  const byDecision: Record<OsirisLoopDecision, number> = { continue: 0, stop: 0, retry: 0 }
  let durationTotal = 0
  let durationMax = 0
  let costTotal = 0
  let measuredLoops = 0
  let notMeasuredLoops = 0
  let errorCount = 0
  let fatalErrorCount = 0
  let failedPaths = 0
  let skippedPaths = 0
  let lastReceivedAt: string | null = null
  let lastFinishedAt: string | null = null
  const rounds = new Set<string>()
  for (const record of records) {
    byStatus[record.status] += 1
    byDecision[record.decision] += 1
    durationTotal += record.duration_ms
    durationMax = Math.max(durationMax, record.duration_ms)
    if (record.cost_status === 'measured' && typeof record.cost_usd === 'number') {
      costTotal += record.cost_usd
      measuredLoops += 1
    } else {
      notMeasuredLoops += 1
    }
    errorCount += record.errors.reduce((sum, error) => sum + error.count, 0)
    fatalErrorCount += record.errors.filter((error) => error.fatal).reduce((sum, error) => sum + error.count, 0)
    failedPaths += record.paths.filter((path) => path.status === 'FAIL').length
    skippedPaths += record.paths.filter((path) => path.status === 'SKIPPED').length
    rounds.add(record.round)
    if (!lastReceivedAt || record.received_at > lastReceivedAt) lastReceivedAt = record.received_at
    if (!lastFinishedAt || record.finished_at > lastFinishedAt) lastFinishedAt = record.finished_at
  }
  return {
    format: OSIRIS_LOOP_READ_MODEL_FORMAT,
    generatedAt: new Date(nowMs).toISOString(),
    readOnly: true,
    limits,
    summary: {
      loops: records.length,
      byStatus,
      byDecision,
      durationMs: {
        total: Math.round(durationTotal),
        avg: records.length > 0 ? Math.round(durationTotal / records.length) : 0,
        max: Math.round(durationMax),
      },
      costUsd: {
        total: measuredLoops > 0 ? roundUsd(costTotal) : null,
        measuredLoops,
        notMeasuredLoops,
        status: measuredLoops > 0 ? 'measured' : 'not_measured',
      },
      errorCount,
      fatalErrorCount,
      failedPaths,
      skippedPaths,
      rounds: [...rounds].sort(),
      lastReceivedAt,
      lastFinishedAt,
    },
    loops: records.map((record) => ({
      loopId: record.loop_id,
      round: record.round,
      taskId: record.task_id,
      workspaceId: record.workspace_id,
      status: record.status,
      decision: record.decision,
      ackStatus: 'accepted',
      durationMs: Math.round(record.duration_ms),
      costUsd: record.cost_usd,
      costStatus: record.cost_status,
      startedAt: record.started_at,
      finishedAt: record.finished_at,
      receivedAt: record.received_at,
      errors: record.errors.reduce((sum, error) => sum + error.count, 0),
      fatalErrors: record.errors.filter((error) => error.fatal).reduce((sum, error) => sum + error.count, 0),
      failedPaths: record.paths.filter((path) => path.status === 'FAIL').length,
      paths: record.paths.length,
      nextActions: record.next_actions.length,
    })),
  }
}
