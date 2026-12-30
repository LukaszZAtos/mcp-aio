/**
 * R576: osiris-lite R139 round-results client.
 *
 * Fetches GET /api/v1/mcp/r139/round-results from osiris-lite, validates the
 * response schema, drops unknown fields and saves the result as the next-round
 * input material under the agent home directory. Loopback is the default and
 * remote hosts need an explicit opt-in. Tokens are read only from env or a
 * token file and are never returned or persisted.
 */
import { readdir, readFile, stat, unlink } from 'node:fs/promises'
import { join } from 'node:path'

import { ensureDir, writeFileAtomic } from './fsx.js'

export const OSIRIS_ROUND_RESULTS_SCHEMA = 'osiris.r139-mcp-round-results/v1' as const
export const OSIRIS_ROUND_INPUT_SCHEMA = 'mcp.osiris-round-input/v1' as const
export const OSIRIS_ROUND_INPUT_FILENAME = 'osiris-round-input.json'
export const OSIRIS_ROUND_BRIEF_SCHEMA = 'mcp.osiris-round-brief/v1' as const
export const OSIRIS_ROUND_BRIEF_FILENAME = 'osiris-round-brief.json'
export const OSIRIS_ROUND_BRIEF_MAX_ITEMS = 50
export const OSIRIS_ROUND_BRIEF_MAX_BYTES = 4 * 1024 * 1024
export const OSIRIS_ROUND_BRIEF_INDEX_SCHEMA = 'mcp.osiris-round-brief-index/v1' as const
export const OSIRIS_ROUND_BRIEF_INDEX_FILENAME = 'osiris-round-brief-index.json'
export const OSIRIS_ROUND_BRIEF_HISTORY_MAX_FILES = 20
export const OSIRIS_ROUND_RESULTS_ENDPOINT = '/api/v1/mcp/r139/round-results' as const
export const OSIRIS_ROUND_INPUT_MAX_BYTES = 4 * 1024 * 1024
export const OSIRIS_ROUND_RESPONSE_MAX_BYTES = 4 * 1024 * 1024
export const OSIRIS_ROUND_TIMEOUT_DEFAULT_MS = 10_000
export const OSIRIS_ROUND_LOCALES = ['pl', 'en', 'de', 'es', 'fr', 'uk'] as const

export interface OsirisRoundResultRecord {
  id: string
  stable_id: string
  round: string
  file: string
  kind: string
  size_bytes: number
  content_sha256: string
  content_sha256_bounded: boolean
  status: string
  ok: boolean | null
  schema: string | null
  proof_id: string | null
  checks_count: number | null
  steps_count: number | null
  failed_count: number | null
  failure_detail: string[]
  title: string | null
  oversize: boolean
  parse_error: boolean
  metrics: Record<string, number>
  needs_attention: boolean
}

export interface OsirisNextInput {
  stable_id: string
  id: string
  round: string
  file: string
  status: string
  failed_count: number | null
  failure_detail: string[]
  reason: string
}

export interface OsirisRoundBucket {
  needs_attention_count: number
  failed_ids: string[]
  next_inputs: OsirisNextInput[]
  suggested_round: string
}

export interface OsirisNextRound {
  after_round: string
  suggested_round: string
  ready: boolean
  needs_attention_count: number
  failed_ids: string[]
  next_inputs: OsirisNextInput[]
  rounds_present: string[]
  selected_rounds: string[]
  by_round: Record<string, OsirisRoundBucket>
}

export interface OsirisRoundResultsPayload {
  schema: typeof OSIRIS_ROUND_RESULTS_SCHEMA
  id: string
  r139: true
  ok: true
  status: string
  locale: string
  source_dir: string
  filters: Record<string, unknown>
  total: number
  total_all: number
  limit: number
  offset: number
  has_more: boolean
  truncated_files: boolean
  scanned_files: number
  round_counts: Record<string, { total: number; ok: number; failed: number; documents: number }>
  records: OsirisRoundResultRecord[]
  next_round: OsirisNextRound
  empty: boolean
  warnings: string[]
  duration_ms: number
  generated_at: string
  secrets_included: false
}

export interface OsirisRoundInputMaterial {
  schema: typeof OSIRIS_ROUND_INPUT_SCHEMA
  source: 'osiris-lite-r139'
  endpoint: typeof OSIRIS_ROUND_RESULTS_ENDPOINT
  source_url: string
  fetched_at: string
  round: string
  after_round: string
  ready: boolean
  next_round: OsirisNextRound
  next_inputs: OsirisNextInput[]
  result: OsirisRoundResultsPayload
  secrets_included: false
}

export interface OsirisRoundBriefItem {
  id: string
  stable_id: string
  source_id: string
  round: string
  file: string
  status: string
  failed_count: number | null
  failure_detail: string[]
  reason: string
  action: string
}

export interface OsirisRoundBriefComparisonItem {
  id: string
  stable_id: string
  source_id: string
  round: string
  file: string
  status: string
  failed_count: number | null
  failure_detail: string[]
  reason: string
  action: string
}

export interface OsirisRoundBriefChangedItem {
  id: string
  stable_id: string
  source_id: string
  file: string
  changed_fields: string[]
  before: Record<string, string | number | null | string[]>
  after: Record<string, string | number | null | string[]>
}

export interface OsirisRoundBriefComparison {
  previous_round: string | null
  previous_file: string | null
  added: OsirisRoundBriefComparisonItem[]
  removed: OsirisRoundBriefComparisonItem[]
  changed: OsirisRoundBriefChangedItem[]
  unchanged_count: number
}

export interface OsirisRoundBrief {
  schema: typeof OSIRIS_ROUND_BRIEF_SCHEMA
  source: 'osiris-lite-r139'
  generated_at: string
  material_fetched_at: string
  input_file: typeof OSIRIS_ROUND_INPUT_FILENAME
  round: string
  after_round: string
  ready: boolean
  needs_attention_count: number
  failed_ids: string[]
  rounds_present: string[]
  selected_rounds: string[]
  next_round: OsirisNextRound
  next_inputs: OsirisNextInput[]
  items: OsirisRoundBriefItem[]
  comparison: OsirisRoundBriefComparison | null
  warnings: string[]
  secrets_included: false
}

export interface OsirisRoundBriefHistoryEntry {
  round: string
  after_round: string
  file: string
  generated_at: string
  ready: boolean
  needs_attention_count: number
  items_count: number
  comparison: OsirisRoundBriefComparison
}

export interface OsirisRoundBriefIndex {
  schema: typeof OSIRIS_ROUND_BRIEF_INDEX_SCHEMA
  updated_at: string
  max_entries: number
  entries: OsirisRoundBriefHistoryEntry[]
  secrets_included: false
}

export interface OsirisRoundResultsArgs {
  mode?: 'fetch' | 'brief'
  url?: string
  round?: string | string[]
  kind?: 'proof_json' | 'proof_markdown'
  id?: string
  limit?: number
  offset?: number
  next_round?: boolean
  max_files?: number
  max_file_bytes?: number
  locale?: 'pl' | 'en' | 'de' | 'es' | 'fr' | 'uk'
}

function isPlainObject(value: unknown): value is Record<string, unknown> {
  return Boolean(value) && typeof value === 'object' && !Array.isArray(value)
}

function boundedString(value: unknown, max = 500): string {
  return typeof value === 'string' ? value.slice(0, max) : ''
}

function boundedNullableString(value: unknown, max = 500): string | null {
  return typeof value === 'string' ? value.slice(0, max) : null
}

function boundedBool(value: unknown): boolean {
  return value === true
}

function boundedInt(value: unknown, fallback = 0, max = 1_000_000_000): number {
  return typeof value === 'number' && Number.isFinite(value) ? Math.max(0, Math.min(max, Math.trunc(value))) : fallback
}

function boundedNullableInt(value: unknown, max = 1_000_000_000): number | null {
  return typeof value === 'number' && Number.isFinite(value) ? Math.max(0, Math.min(max, Math.trunc(value))) : null
}

function boundedStringList(value: unknown, max = 50, maxChars = 500): string[] {
  if (!Array.isArray(value)) return []
  return value.slice(0, max).map((item) => boundedString(item, maxChars)).filter(Boolean)
}

function normalizeNextInput(raw: unknown): OsirisNextInput | null {
  if (!isPlainObject(raw)) return null
  const stableId = boundedString(raw.stable_id, 120)
  const id = boundedString(raw.id, 240)
  if (!stableId && !id) return null
  return {
    stable_id: stableId,
    id,
    round: boundedString(raw.round, 40),
    file: boundedString(raw.file, 240),
    status: boundedString(raw.status, 80),
    failed_count: boundedNullableInt(raw.failed_count, 100_000),
    failure_detail: boundedStringList(raw.failure_detail, 10, 240),
    reason: boundedString(raw.reason, 80),
  }
}

function normalizeNextInputs(value: unknown, max = 50): OsirisNextInput[] {
  if (!Array.isArray(value)) return []
  return value.slice(0, max).map(normalizeNextInput).filter((item): item is OsirisNextInput => item !== null)
}

function normalizeRecord(raw: unknown): OsirisRoundResultRecord | null {
  if (!isPlainObject(raw)) return null
  const stableId = boundedString(raw.stable_id, 120)
  const id = boundedString(raw.id, 240)
  if (!stableId && !id) return null
  const metrics: Record<string, number> = {}
  if (isPlainObject(raw.metrics)) {
    for (const [key, value] of Object.entries(raw.metrics).slice(0, 32)) {
      if (typeof value === 'number' && Number.isFinite(value)) metrics[boundedString(key, 80)] = value
    }
  }
  return {
    id,
    stable_id: stableId,
    round: boundedString(raw.round, 40),
    file: boundedString(raw.file, 240),
    kind: boundedString(raw.kind, 40),
    size_bytes: boundedInt(raw.size_bytes, 0),
    content_sha256: boundedString(raw.content_sha256, 128),
    content_sha256_bounded: boundedBool(raw.content_sha256_bounded),
    status: boundedString(raw.status, 80),
    ok: typeof raw.ok === 'boolean' ? raw.ok : null,
    schema: boundedNullableString(raw.schema, 160),
    proof_id: boundedNullableString(raw.proof_id, 160),
    checks_count: boundedNullableInt(raw.checks_count, 1_000_000),
    steps_count: boundedNullableInt(raw.steps_count, 1_000_000),
    failed_count: boundedNullableInt(raw.failed_count, 1_000_000),
    failure_detail: boundedStringList(raw.failure_detail, 10, 240),
    title: boundedNullableString(raw.title, 300),
    oversize: boundedBool(raw.oversize),
    parse_error: boundedBool(raw.parse_error),
    metrics,
    needs_attention: boundedBool(raw.needs_attention),
  }
}

function normalizeBucket(raw: unknown): OsirisRoundBucket {
  const bucket = isPlainObject(raw) ? raw : {}
  return {
    needs_attention_count: boundedInt(bucket.needs_attention_count, 0),
    failed_ids: boundedStringList(bucket.failed_ids, 50, 120),
    next_inputs: normalizeNextInputs(bucket.next_inputs, 20),
    suggested_round: boundedString(bucket.suggested_round, 40),
  }
}

function normalizeNextRound(raw: unknown): OsirisNextRound {
  const next = isPlainObject(raw) ? raw : {}
  const byRound: Record<string, OsirisRoundBucket> = {}
  if (isPlainObject(next.by_round)) {
    for (const [round, bucket] of Object.entries(next.by_round).slice(0, 200)) {
      byRound[boundedString(round, 40)] = normalizeBucket(bucket)
    }
  }
  return {
    after_round: boundedString(next.after_round, 40),
    suggested_round: boundedString(next.suggested_round, 40),
    ready: next.ready === true,
    needs_attention_count: boundedInt(next.needs_attention_count, 0),
    failed_ids: boundedStringList(next.failed_ids, 50, 120),
    next_inputs: normalizeNextInputs(next.next_inputs, 50),
    rounds_present: boundedStringList(next.rounds_present, 200, 40),
    selected_rounds: boundedStringList(next.selected_rounds, 50, 40),
    by_round: byRound,
  }
}

function normalizeFilters(raw: unknown): Record<string, unknown> {
  if (!isPlainObject(raw)) return {}
  const out: Record<string, unknown> = {}
  for (const [key, value] of Object.entries(raw).slice(0, 20)) {
    if (typeof value === 'string') out[key] = value.slice(0, 200)
    else if (typeof value === 'number' && Number.isFinite(value)) out[key] = value
    else if (typeof value === 'boolean') out[key] = value
    else if (Array.isArray(value)) out[key] = value.slice(0, 50).map((item) => boundedString(item, 200)).filter(Boolean)
  }
  return out
}

function normalizeRoundCounts(raw: unknown): Record<string, { total: number; ok: number; failed: number; documents: number }> {
  const out: Record<string, { total: number; ok: number; failed: number; documents: number }> = {}
  if (!isPlainObject(raw)) return out
  for (const [round, counts] of Object.entries(raw).slice(0, 200)) {
    const bucket = isPlainObject(counts) ? counts : {}
    out[boundedString(round, 40)] = {
      total: boundedInt(bucket.total, 0),
      ok: boundedInt(bucket.ok, 0),
      failed: boundedInt(bucket.failed, 0),
      documents: boundedInt(bucket.documents, 0),
    }
  }
  return out
}

/** Validate and copy only the known R139 fields; unknown fields are dropped. */
export function normalizeOsirisRoundResults(raw: unknown): OsirisRoundResultsPayload {
  if (!isPlainObject(raw)) throw new Error('OSIRIS_ROUND_RESULTS_INVALID: response is not a JSON object')
  if (raw.schema !== OSIRIS_ROUND_RESULTS_SCHEMA) {
    throw new Error(`OSIRIS_ROUND_RESULTS_SCHEMA_UNSUPPORTED: expected ${OSIRIS_ROUND_RESULTS_SCHEMA}`)
  }
  if (raw.ok !== true) {
    const detail = boundedString(raw.error_message ?? raw.error ?? raw.detail, 300) || 'response ok is not true'
    throw new Error(`OSIRIS_ROUND_RESULTS_UNSUCCESSFUL: ${detail}`)
  }
  if (!Array.isArray(raw.records)) throw new Error('OSIRIS_ROUND_RESULTS_INVALID: records must be an array')
  if (!isPlainObject(raw.next_round)) throw new Error('OSIRIS_ROUND_RESULTS_INVALID: next_round must be an object')
  const records = raw.records
    .slice(0, 200)
    .map(normalizeRecord)
    .filter((record): record is OsirisRoundResultRecord => record !== null)
  const nextRound = normalizeNextRound(raw.next_round)
  return {
    schema: OSIRIS_ROUND_RESULTS_SCHEMA,
    id: boundedString(raw.id, 80) || 'R139-001',
    r139: true,
    ok: true,
    status: boundedString(raw.status, 80),
    locale: boundedString(raw.locale, 16),
    source_dir: boundedString(raw.source_dir, 120),
    filters: normalizeFilters(raw.filters),
    total: boundedInt(raw.total, records.length),
    total_all: boundedInt(raw.total_all, records.length),
    limit: boundedInt(raw.limit, records.length, 200),
    offset: boundedInt(raw.offset, 0),
    has_more: boundedBool(raw.has_more),
    truncated_files: boundedBool(raw.truncated_files),
    scanned_files: boundedInt(raw.scanned_files, 0),
    round_counts: normalizeRoundCounts(raw.round_counts),
    records,
    next_round: nextRound,
    empty: boundedBool(raw.empty),
    warnings: boundedStringList(raw.warnings, 20, 240),
    duration_ms: typeof raw.duration_ms === 'number' && Number.isFinite(raw.duration_ms) ? Math.max(0, raw.duration_ms) : 0,
    generated_at: boundedString(raw.generated_at, 80),
    secrets_included: false,
  }
}

function isLoopbackHost(hostname: string): boolean {
  const host = hostname.replace(/^\[|\]$/g, '').toLowerCase()
  return host === 'localhost' || host === '::1' || host === '127.0.0.1' || /^127\.\d{1,3}\.\d{1,3}\.\d{1,3}$/.test(host)
}

function flag(name: string): boolean {
  const value = process.env[name]?.trim().toLowerCase()
  return value === '1' || value === 'true' || value === 'yes'
}

/** Resolve the configured endpoint and enforce the loopback/remote policy. */
export function resolveOsirisRoundResultsUrl(input?: string): URL {
  const raw = input?.trim() || process.env.OSIRIS_LITE_URL?.trim() || process.env.OSIRIS_MCP_REST_BASE_URL?.trim() || 'http://127.0.0.1:3099'
  if (raw.length > 2000) throw new Error('OSIRIS_ROUND_RESULTS_URL_INVALID: URL is too long')
  let url: URL
  try {
    url = new URL(raw)
  } catch {
    throw new Error('OSIRIS_ROUND_RESULTS_URL_INVALID: not a valid URL')
  }
  if (!['http:', 'https:'].includes(url.protocol)) throw new Error('OSIRIS_ROUND_RESULTS_URL_NOT_ALLOWED: only http and https are allowed')
  if (url.username || url.password) throw new Error('OSIRIS_ROUND_RESULTS_URL_NOT_ALLOWED: credentials in the URL are refused')
  const allowRemote = flag('OSIRIS_LITE_ALLOW_REMOTE') || flag('OSIRIS_MCP_REST_ALLOW_REMOTE')
  if (!isLoopbackHost(url.hostname) && !allowRemote) {
    throw new Error('OSIRIS_ROUND_RESULTS_URL_NOT_ALLOWED: non-loopback hosts need OSIRIS_LITE_ALLOW_REMOTE=1 or OSIRIS_MCP_REST_ALLOW_REMOTE=1')
  }
  const path = url.pathname.replace(/\/+$/, '')
  url.pathname = path.endsWith(OSIRIS_ROUND_RESULTS_ENDPOINT)
    ? path
    : `${path}${OSIRIS_ROUND_RESULTS_ENDPOINT}`.replace(/\/{2,}/g, '/')
  url.search = ''
  url.hash = ''
  return url
}

function readOsirisToken(): string {
  for (const name of ['OSIRIS_LITE_TOKEN', 'OSIRIS_TOOLS_API_TOKEN', 'OSIRIS_MCP_REST_TOKEN']) {
    const value = process.env[name]?.trim()
    if (value) return value
  }
  return ''
}

async function readOsirisTokenFromFile(): Promise<string> {
  for (const name of ['OSIRIS_LITE_TOKEN_FILE', 'OSIRIS_MCP_REST_TOKEN_FILE']) {
    const file = process.env[name]?.trim()
    if (!file) continue
    try {
      const info = await stat(file)
      if (!info.isFile() || info.size > 8192) continue
      const token = (await readFile(file, 'utf8')).trim().split(/\r?\n/)[0]?.trim() ?? ''
      if (token) return token
    } catch {
      // ignore unreadable token file; the request will fail with the endpoint status
    }
  }
  return ''
}

function buildQuery(args: OsirisRoundResultsArgs): URLSearchParams {
  const params = new URLSearchParams()
  if (Array.isArray(args.round)) {
    for (const round of args.round.slice(0, 50)) if (round.trim()) params.append('round', round.trim().slice(0, 40))
  } else if (typeof args.round === 'string' && args.round.trim()) {
    params.set('round', args.round.trim().slice(0, 40))
  }
  if (args.kind) params.set('kind', args.kind)
  if (args.id?.trim()) params.set('id', args.id.trim().slice(0, 120))
  if (typeof args.limit === 'number' && Number.isFinite(args.limit)) params.set('limit', String(Math.max(1, Math.min(200, Math.trunc(args.limit)))))
  if (typeof args.offset === 'number' && Number.isFinite(args.offset)) params.set('offset', String(Math.max(0, Math.min(1_000_000, Math.trunc(args.offset)))))
  if (typeof args.next_round === 'boolean') params.set('next_round', args.next_round ? 'true' : 'false')
  if (typeof args.max_files === 'number' && Number.isFinite(args.max_files)) params.set('max_files', String(Math.max(1, Math.min(5000, Math.trunc(args.max_files)))))
  if (typeof args.max_file_bytes === 'number' && Number.isFinite(args.max_file_bytes)) {
    params.set('max_file_bytes', String(Math.max(1, Math.min(16 * 1024 * 1024, Math.trunc(args.max_file_bytes)))))
  }
  if (args.locale && (OSIRIS_ROUND_LOCALES as readonly string[]).includes(args.locale)) params.set('locale', args.locale)
  return params
}

async function readBoundedResponseText(response: Response, maxBytes: number): Promise<string> {
  const declared = Number(response.headers.get('content-length') ?? '')
  if (Number.isFinite(declared) && declared > maxBytes) {
    throw new Error(`OSIRIS_ROUND_RESULTS_TOO_LARGE: response exceeds ${maxBytes} bytes`)
  }
  if (!response.body) return (await response.text()).slice(0, maxBytes)
  const reader = response.body.getReader()
  const chunks: Uint8Array[] = []
  let total = 0
  try {
    for (;;) {
      const { done, value } = await reader.read()
      if (done) break
      if (!value) continue
      total += value.byteLength
      if (total > maxBytes) throw new Error(`OSIRIS_ROUND_RESULTS_TOO_LARGE: response exceeds ${maxBytes} bytes`)
      chunks.push(value)
    }
  } catch (error) {
    await reader.cancel().catch(() => undefined)
    throw error
  }
  return Buffer.concat(chunks.map((chunk) => Buffer.from(chunk))).toString('utf8')
}

function errorDetail(rawText: string, status: number): string {
  try {
    const parsed = JSON.parse(rawText) as Record<string, unknown>
    const detail = boundedString(parsed.error_message ?? parsed.error ?? parsed.detail ?? parsed.message, 300)
    if (detail) return detail
  } catch {
    // not JSON
  }
  return `HTTP ${status}`
}

export function osirisRoundInputPath(home: string): string {
  return join(home, OSIRIS_ROUND_INPUT_FILENAME)
}

export function osirisRoundBriefPath(home: string): string {
  return join(home, OSIRIS_ROUND_BRIEF_FILENAME)
}

export function sanitizeOsirisRoundBriefRound(round: string): string {
  const cleaned = round.trim().replace(/[^A-Za-z0-9._-]+/g, '_').replace(/^\.+/, '').slice(0, 60)
  return cleaned || 'unknown'
}

/** File name for one versioned brief, for example osiris-round-brief-R141.json. */
export function osirisRoundBriefHistoryFilename(round: string): string {
  return `osiris-round-brief-${sanitizeOsirisRoundBriefRound(round)}.json`
}

export function osirisRoundBriefHistoryPath(home: string, roundOrFilename: string): string {
  const filename = roundOrFilename.startsWith('osiris-round-brief-') && roundOrFilename.endsWith('.json')
    ? osirisRoundBriefHistoryFilename(roundOrFilename.slice('osiris-round-brief-'.length, -'.json'.length))
    : osirisRoundBriefHistoryFilename(roundOrFilename)
  return join(home, filename)
}

export function osirisRoundBriefIndexPath(home: string): string {
  return join(home, OSIRIS_ROUND_BRIEF_INDEX_FILENAME)
}

function briefActionFor(input: OsirisNextInput): string {
  const file = input.file || input.id || input.stable_id || 'proof'
  const details = input.failure_detail.slice(0, 3).join(', ')
  if (input.reason === 'parse_error') return `Repair malformed proof JSON in ${file}`
  if (input.reason === 'oversize') return `Trim proof ${file} below the configured size cap`
  if (details) return `Re-run and fix ${file}: ${details}`
  if (input.reason) return `Review ${file} (${input.reason})`
  return `Review ${file} and close the finding`
}

function comparisonItemFor(item: OsirisRoundBriefItem): OsirisRoundBriefComparisonItem {
  return {
    id: item.id,
    stable_id: item.stable_id,
    source_id: item.source_id,
    round: item.round,
    file: item.file,
    status: item.status,
    failed_count: item.failed_count,
    failure_detail: item.failure_detail,
    reason: item.reason,
    action: item.action,
  }
}

function briefItemKey(item: OsirisRoundBriefItem): string {
  return item.stable_id || item.source_id || item.file || item.id
}

function briefComparableFields(item: OsirisRoundBriefItem): Record<string, string | number | null | string[]> {
  return {
    round: item.round,
    file: item.file,
    status: item.status,
    failed_count: item.failed_count,
    failure_detail: item.failure_detail,
    reason: item.reason,
    action: item.action,
  }
}

function sameComparableValue(a: unknown, b: unknown): boolean {
  return JSON.stringify(a) === JSON.stringify(b)
}

/** Compare two briefs: added, removed and changed items keyed by stable/source/file id. */
export function compareOsirisRoundBriefs(
  previous: OsirisRoundBrief | null,
  current: OsirisRoundBrief,
): OsirisRoundBriefComparison {
  const previousItems = previous?.items ?? []
  const currentItems = current.items
  const previousByKey = new Map(previousItems.map((item) => [briefItemKey(item), item]))
  const currentByKey = new Map(currentItems.map((item) => [briefItemKey(item), item]))
  const added: OsirisRoundBriefComparisonItem[] = []
  const removed: OsirisRoundBriefComparisonItem[] = []
  const changed: OsirisRoundBriefChangedItem[] = []
  let unchangedCount = 0
  for (const item of currentItems) {
    const key = briefItemKey(item)
    const before = previousByKey.get(key)
    if (!before) {
      added.push(comparisonItemFor(item))
      continue
    }
    const beforeFields = briefComparableFields(before)
    const afterFields = briefComparableFields(item)
    const changedFields = Object.keys(afterFields).filter((field) => !sameComparableValue(beforeFields[field], afterFields[field]))
    if (changedFields.length === 0) {
      unchangedCount += 1
      continue
    }
    const beforeSubset: Record<string, string | number | null | string[]> = {}
    const afterSubset: Record<string, string | number | null | string[]> = {}
    for (const field of changedFields) {
      beforeSubset[field] = beforeFields[field]!
      afterSubset[field] = afterFields[field]!
    }
    changed.push({
      id: item.id,
      stable_id: item.stable_id,
      source_id: item.source_id,
      file: item.file,
      changed_fields: changedFields,
      before: beforeSubset,
      after: afterSubset,
    })
  }
  for (const item of previousItems) {
    if (!currentByKey.has(briefItemKey(item))) removed.push(comparisonItemFor(item))
  }
  return {
    previous_round: previous ? previous.round : null,
    previous_file: previous ? osirisRoundBriefHistoryFilename(previous.round) : null,
    added,
    removed,
    changed,
    unchanged_count: unchangedCount,
  }
}

/** Build a deterministic next-round brief from normalized R139 results without network access. */
export function buildOsirisRoundBrief(
  material: OsirisRoundInputMaterial,
  options: { generatedAt?: string; maxItems?: number; previousBrief?: OsirisRoundBrief | null } = {},
): OsirisRoundBrief {
  const maxItems = Math.max(1, Math.min(OSIRIS_ROUND_BRIEF_MAX_ITEMS, Math.trunc(options.maxItems ?? OSIRIS_ROUND_BRIEF_MAX_ITEMS)))
  const nextRound = normalizeNextRound(material.next_round)
  const rawInputs = Array.isArray(material.next_round?.next_inputs)
    ? material.next_round.next_inputs
    : Array.isArray(material.next_inputs)
      ? material.next_inputs
      : []
  const nextInputs = normalizeNextInputs(rawInputs, maxItems)
  const round = nextRound.suggested_round || boundedString(material.round, 40) || 'R139'
  const items: OsirisRoundBriefItem[] = nextInputs.map((input, index) => ({
    id: `${round}-item-${String(index + 1).padStart(2, '0')}`,
    stable_id: input.stable_id,
    source_id: input.id,
    round: input.round,
    file: input.file,
    status: input.status,
    failed_count: input.failed_count,
    failure_detail: input.failure_detail,
    reason: input.reason,
    action: briefActionFor(input),
  }))
  const warnings: string[] = []
  if (rawInputs.length > maxItems) warnings.push('next_inputs_truncated')
  if (!nextRound.ready && nextInputs.length === 0) warnings.push('attention_without_next_inputs')
  const brief: OsirisRoundBrief = {
    schema: OSIRIS_ROUND_BRIEF_SCHEMA,
    source: 'osiris-lite-r139',
    generated_at: boundedString(options.generatedAt, 80) || new Date().toISOString(),
    material_fetched_at: boundedString(material.fetched_at, 80),
    input_file: OSIRIS_ROUND_INPUT_FILENAME,
    round,
    after_round: nextRound.after_round,
    ready: nextRound.ready,
    needs_attention_count: nextRound.needs_attention_count,
    failed_ids: nextRound.failed_ids,
    rounds_present: nextRound.rounds_present,
    selected_rounds: nextRound.selected_rounds,
    next_round: nextRound,
    next_inputs: nextInputs,
    items,
    comparison: null,
    warnings,
    secrets_included: false,
  }
  brief.comparison = compareOsirisRoundBriefs(options.previousBrief ?? null, brief)
  return brief
}

function normalizeBriefItem(raw: unknown, index: number): OsirisRoundBriefItem {
  const item = isPlainObject(raw) ? raw : {}
  const stableId = boundedString(item.stable_id, 120)
  const sourceId = boundedString(item.source_id, 240)
  const id = boundedString(item.id, 160) || `brief-item-${String(index + 1).padStart(2, '0')}`
  return {
    id,
    stable_id: stableId,
    source_id: sourceId,
    round: boundedString(item.round, 40),
    file: boundedString(item.file, 240),
    status: boundedString(item.status, 80),
    failed_count: boundedNullableInt(item.failed_count, 100_000),
    failure_detail: boundedStringList(item.failure_detail, 10, 240),
    reason: boundedString(item.reason, 80),
    action: boundedString(item.action, 500),
  }
}

function normalizeComparisonItem(raw: unknown, index: number): OsirisRoundBriefComparisonItem {
  const item = isPlainObject(raw) ? raw : {}
  const stableId = boundedString(item.stable_id, 120)
  const sourceId = boundedString(item.source_id, 240)
  return {
    id: boundedString(item.id, 160) || `brief-diff-item-${String(index + 1).padStart(2, '0')}`,
    stable_id: stableId,
    source_id: sourceId,
    round: boundedString(item.round, 40),
    file: boundedString(item.file, 240),
    status: boundedString(item.status, 80),
    failed_count: boundedNullableInt(item.failed_count, 100_000),
    failure_detail: boundedStringList(item.failure_detail, 10, 240),
    reason: boundedString(item.reason, 80),
    action: boundedString(item.action, 500),
  }
}

function normalizeComparableRecord(raw: unknown): Record<string, string | number | null | string[]> {
  const input = isPlainObject(raw) ? raw : {}
  const out: Record<string, string | number | null | string[]> = {}
  for (const [key, value] of Object.entries(input).slice(0, 16)) {
    const name = boundedString(key, 40)
    if (!name) continue
    if (typeof value === 'string') out[name] = value.slice(0, 500)
    else if (typeof value === 'number' && Number.isFinite(value)) out[name] = Math.max(0, Math.min(100_000, Math.trunc(value)))
    else if (value === null) out[name] = null
    else if (Array.isArray(value)) out[name] = boundedStringList(value, 10, 240)
  }
  return out
}

function normalizeChangedItem(raw: unknown, index: number): OsirisRoundBriefChangedItem {
  const item = isPlainObject(raw) ? raw : {}
  return {
    id: boundedString(item.id, 160) || `brief-change-${String(index + 1).padStart(2, '0')}`,
    stable_id: boundedString(item.stable_id, 120),
    source_id: boundedString(item.source_id, 240),
    file: boundedString(item.file, 240),
    changed_fields: boundedStringList(item.changed_fields, 16, 40),
    before: normalizeComparableRecord(item.before),
    after: normalizeComparableRecord(item.after),
  }
}

export function normalizeOsirisRoundBriefComparison(raw: unknown): OsirisRoundBriefComparison | null {
  if (!isPlainObject(raw)) return null
  const added = Array.isArray(raw.added)
    ? raw.added.slice(0, OSIRIS_ROUND_BRIEF_MAX_ITEMS).map(normalizeComparisonItem)
    : []
  const removed = Array.isArray(raw.removed)
    ? raw.removed.slice(0, OSIRIS_ROUND_BRIEF_MAX_ITEMS).map(normalizeComparisonItem)
    : []
  const changed = Array.isArray(raw.changed)
    ? raw.changed.slice(0, OSIRIS_ROUND_BRIEF_MAX_ITEMS).map(normalizeChangedItem)
    : []
  return {
    previous_round: boundedNullableString(raw.previous_round, 40),
    previous_file: boundedNullableString(raw.previous_file, 120),
    added,
    removed,
    changed,
    unchanged_count: boundedInt(raw.unchanged_count, 0, OSIRIS_ROUND_BRIEF_MAX_ITEMS),
  }
}

export function normalizeOsirisRoundBrief(raw: unknown): OsirisRoundBrief {
  if (!isPlainObject(raw) || raw.schema !== OSIRIS_ROUND_BRIEF_SCHEMA) {
    throw new Error(`OSIRIS_ROUND_BRIEF_SCHEMA_UNSUPPORTED: expected ${OSIRIS_ROUND_BRIEF_SCHEMA}`)
  }
  if (!isPlainObject(raw.next_round)) throw new Error('OSIRIS_ROUND_BRIEF_INVALID: next_round must be an object')
  const nextRound = normalizeNextRound(raw.next_round)
  const itemsRaw = Array.isArray(raw.items) ? raw.items : []
  const items = itemsRaw.slice(0, OSIRIS_ROUND_BRIEF_MAX_ITEMS).map(normalizeBriefItem)
  return {
    schema: OSIRIS_ROUND_BRIEF_SCHEMA,
    source: 'osiris-lite-r139',
    generated_at: boundedString(raw.generated_at, 80),
    material_fetched_at: boundedString(raw.material_fetched_at, 80),
    input_file: OSIRIS_ROUND_INPUT_FILENAME,
    round: boundedString(raw.round, 40) || nextRound.suggested_round,
    after_round: boundedString(raw.after_round, 40) || nextRound.after_round,
    ready: raw.ready === true,
    needs_attention_count: boundedInt(raw.needs_attention_count, nextRound.needs_attention_count),
    failed_ids: boundedStringList(raw.failed_ids, 50, 120),
    rounds_present: boundedStringList(raw.rounds_present, 200, 40),
    selected_rounds: boundedStringList(raw.selected_rounds, 50, 40),
    next_round: nextRound,
    next_inputs: normalizeNextInputs(raw.next_inputs, OSIRIS_ROUND_BRIEF_MAX_ITEMS),
    items,
    comparison: normalizeOsirisRoundBriefComparison(raw.comparison),
    warnings: boundedStringList(raw.warnings, 20, 120),
    secrets_included: false,
  }
}

function normalizeHistoryEntry(raw: unknown): OsirisRoundBriefHistoryEntry | null {
  if (!isPlainObject(raw)) return null
  const round = boundedString(raw.round, 40)
  if (!round) return null
  return {
    round,
    after_round: boundedString(raw.after_round, 40),
    file: osirisRoundBriefHistoryFilename(round),
    generated_at: boundedString(raw.generated_at, 80),
    ready: raw.ready === true,
    needs_attention_count: boundedInt(raw.needs_attention_count, 0, 100_000),
    items_count: boundedInt(raw.items_count, 0, OSIRIS_ROUND_BRIEF_MAX_ITEMS),
    comparison: normalizeOsirisRoundBriefComparison(raw.comparison) ?? {
      previous_round: null,
      previous_file: null,
      added: [],
      removed: [],
      changed: [],
      unchanged_count: 0,
    },
  }
}

export function normalizeOsirisRoundBriefIndex(raw: unknown): OsirisRoundBriefIndex {
  if (!isPlainObject(raw) || raw.schema !== OSIRIS_ROUND_BRIEF_INDEX_SCHEMA) {
    throw new Error(`OSIRIS_ROUND_BRIEF_INDEX_SCHEMA_UNSUPPORTED: expected ${OSIRIS_ROUND_BRIEF_INDEX_SCHEMA}`)
  }
  const entriesRaw = Array.isArray(raw.entries) ? raw.entries : []
  const entries = entriesRaw
    .slice(0, OSIRIS_ROUND_BRIEF_HISTORY_MAX_FILES)
    .map(normalizeHistoryEntry)
    .filter((entry): entry is OsirisRoundBriefHistoryEntry => entry !== null)
  return {
    schema: OSIRIS_ROUND_BRIEF_INDEX_SCHEMA,
    updated_at: boundedString(raw.updated_at, 80),
    max_entries: OSIRIS_ROUND_BRIEF_HISTORY_MAX_FILES,
    entries,
    secrets_included: false,
  }
}

async function readHistoryBriefFile(home: string, round: string): Promise<OsirisRoundBrief | null> {
  const file = join(home, osirisRoundBriefHistoryFilename(round))
  try {
    const info = await stat(file)
    if (!info.isFile() || info.size > OSIRIS_ROUND_BRIEF_MAX_BYTES) return null
    return normalizeOsirisRoundBrief(JSON.parse(await readFile(file, 'utf8')) as unknown)
  } catch {
    return null
  }
}

async function pruneOsirisRoundBriefHistory(home: string, keepFiles: Set<string>): Promise<void> {
  try {
    const names = await readdir(home)
    for (const name of names) {
      if (name === OSIRIS_ROUND_BRIEF_FILENAME || name === OSIRIS_ROUND_BRIEF_INDEX_FILENAME) continue
      if (!/^osiris-round-brief-.+\.json$/.test(name)) continue
      if (keepFiles.has(name)) continue
      await unlink(join(home, name)).catch(() => undefined)
    }
  } catch {
    // Rotation is best effort when the home directory is unreadable; writes above already succeeded.
  }
}

/** Build and save the next-round brief plus a versioned history file, index and comparison. */
export async function buildAndSaveOsirisRoundBrief(
  home: string,
  options: { generatedAt?: string; maxItems?: number } = {},
): Promise<Record<string, unknown>> {
  const input = await readOsirisRoundInput(home)
  if (!input.available) {
    throw new Error(
      input.reason === 'missing'
        ? 'OSIRIS_ROUND_INPUT_MISSING: run osiris_round_results mode=fetch first to save osiris-round-input.json'
        : 'OSIRIS_ROUND_INPUT_INVALID: saved osiris-round-input.json is unreadable or has an unsupported schema',
    )
  }
  const draft = buildOsirisRoundBrief(input.material, options)
  const historyFilename = osirisRoundBriefHistoryFilename(draft.round)
  const previousHistory = await readOsirisRoundBriefHistory(home)
  let previousBrief: OsirisRoundBrief | null = null
  if (previousHistory.available) {
    const previousEntry = previousHistory.history.entries.find((entry) => entry.file !== historyFilename)
    if (previousEntry) previousBrief = await readHistoryBriefFile(home, previousEntry.round)
  }
  const brief = buildOsirisRoundBrief(input.material, { ...options, previousBrief })
  const entry: OsirisRoundBriefHistoryEntry = {
    round: brief.round,
    after_round: brief.after_round,
    file: historyFilename,
    generated_at: brief.generated_at,
    ready: brief.ready,
    needs_attention_count: brief.needs_attention_count,
    items_count: brief.items.length,
    comparison: brief.comparison ?? compareOsirisRoundBriefs(null, brief),
  }
  const existingEntries = previousHistory.available ? previousHistory.history.entries : []
  const entries = [entry, ...existingEntries.filter((old) => old.file !== historyFilename)]
    .slice(0, OSIRIS_ROUND_BRIEF_HISTORY_MAX_FILES)
  const index: OsirisRoundBriefIndex = {
    schema: OSIRIS_ROUND_BRIEF_INDEX_SCHEMA,
    updated_at: brief.generated_at,
    max_entries: OSIRIS_ROUND_BRIEF_HISTORY_MAX_FILES,
    entries,
    secrets_included: false,
  }
  await ensureDir(home)
  const briefJson = `${JSON.stringify(brief, null, 2)}\n`
  await writeFileAtomic(osirisRoundBriefPath(home), briefJson, { mode: 0o600 })
  await writeFileAtomic(join(home, historyFilename), briefJson, { mode: 0o600 })
  await writeFileAtomic(osirisRoundBriefIndexPath(home), `${JSON.stringify(index, null, 2)}\n`, { mode: 0o600 })
  await pruneOsirisRoundBriefHistory(home, new Set(entries.map((item) => item.file)))
  return {
    ok: true,
    ...brief,
    brief_file: OSIRIS_ROUND_BRIEF_FILENAME,
    history_file: historyFilename,
    history_index_file: OSIRIS_ROUND_BRIEF_INDEX_FILENAME,
    history_entry_count: entries.length,
    history_max_files: OSIRIS_ROUND_BRIEF_HISTORY_MAX_FILES,
    brief_saved: true,
    secrets_returned: false,
  }
}

/** Read and validate the saved brief history index for the console history view. */
export async function readOsirisRoundBriefHistory(home: string): Promise<
  { available: true; history: OsirisRoundBriefIndex } | { available: false; reason: 'missing' | 'invalid' }
> {
  const file = osirisRoundBriefIndexPath(home)
  try {
    const info = await stat(file)
    if (!info.isFile() || info.size > OSIRIS_ROUND_BRIEF_MAX_BYTES) return { available: false, reason: 'invalid' }
    const parsed = JSON.parse(await readFile(file, 'utf8')) as unknown
    return { available: true, history: normalizeOsirisRoundBriefIndex(parsed) }
  } catch (error) {
    const code = (error as NodeJS.ErrnoException).code
    return { available: false, reason: code === 'ENOENT' ? 'missing' : 'invalid' }
  }
}

/** Read and validate the saved next-round brief for the console preview. */
export async function readOsirisRoundBrief(home: string): Promise<
  { available: true; brief: OsirisRoundBrief } | { available: false; reason: 'missing' | 'invalid' }
> {
  const file = osirisRoundBriefPath(home)
  try {
    const info = await stat(file)
    if (!info.isFile() || info.size > OSIRIS_ROUND_BRIEF_MAX_BYTES) return { available: false, reason: 'invalid' }
    const parsed = JSON.parse(await readFile(file, 'utf8')) as unknown
    return { available: true, brief: normalizeOsirisRoundBrief(parsed) }
  } catch (error) {
    const code = (error as NodeJS.ErrnoException).code
    return { available: false, reason: code === 'ENOENT' ? 'missing' : 'invalid' }
  }
}

/** Fetch R139 results, validate, and atomically persist the round input material. */
export async function fetchAndSaveOsirisRoundResults(
  home: string,
  args: OsirisRoundResultsArgs = {},
  fetchImpl: typeof fetch = fetch,
): Promise<Record<string, unknown>> {
  const endpoint = resolveOsirisRoundResultsUrl(args.url)
  const query = buildQuery(args)
  endpoint.search = query.toString()
  const token = readOsirisToken() || await readOsirisTokenFromFile()
  const timeoutRaw = Number(process.env.OSIRIS_LITE_TIMEOUT_MS ?? process.env.OSIRIS_MCP_REST_TIMEOUT_MS ?? '')
  const timeoutMs = Number.isFinite(timeoutRaw) && timeoutRaw > 0 ? Math.max(250, Math.min(60_000, Math.trunc(timeoutRaw))) : OSIRIS_ROUND_TIMEOUT_DEFAULT_MS
  const headers: Record<string, string> = { accept: 'application/json' }
  if (token) headers.authorization = `Bearer ${token}`
  const response = await fetchImpl(endpoint, {
    method: 'GET',
    headers,
    redirect: 'error',
    signal: AbortSignal.timeout(timeoutMs),
  })
  const text = await readBoundedResponseText(response, OSIRIS_ROUND_RESPONSE_MAX_BYTES)
  if (!response.ok) {
    throw new Error(`OSIRIS_ROUND_RESULTS_HTTP_${response.status}: ${errorDetail(text, response.status)}`)
  }
  let raw: unknown
  try {
    raw = JSON.parse(text)
  } catch {
    throw new Error('OSIRIS_ROUND_RESULTS_INVALID_JSON: response is not valid JSON')
  }
  const result = normalizeOsirisRoundResults(raw)
  const fetchedAt = new Date().toISOString()
  const sourceUrl = `${endpoint.origin}${endpoint.pathname}`
  const material: OsirisRoundInputMaterial = {
    schema: OSIRIS_ROUND_INPUT_SCHEMA,
    source: 'osiris-lite-r139',
    endpoint: OSIRIS_ROUND_RESULTS_ENDPOINT,
    source_url: sourceUrl,
    fetched_at: fetchedAt,
    round: result.next_round.suggested_round,
    after_round: result.next_round.after_round,
    ready: result.next_round.ready,
    next_round: result.next_round,
    next_inputs: result.next_round.next_inputs,
    result,
    secrets_included: false,
  }
  await ensureDir(home)
  await writeFileAtomic(osirisRoundInputPath(home), `${JSON.stringify(material, null, 2)}\n`, { mode: 0o600 })
  return {
    fetched_at: fetchedAt,
    source_url: sourceUrl,
    endpoint: OSIRIS_ROUND_RESULTS_ENDPOINT,
    material_file: OSIRIS_ROUND_INPUT_FILENAME,
    material_saved: true,
    network_used: true,
    secrets_returned: false,
    ...result,
    ok: true,
    next_inputs: result.next_round.next_inputs,
  }
}

/** Read and re-normalize the saved round input material for the console view. */
export async function readOsirisRoundInput(home: string): Promise<
  { available: true; material: OsirisRoundInputMaterial } | { available: false; reason: 'missing' | 'invalid' }
> {
  const file = osirisRoundInputPath(home)
  try {
    const info = await stat(file)
    if (!info.isFile() || info.size > OSIRIS_ROUND_INPUT_MAX_BYTES) return { available: false, reason: 'invalid' }
    const parsed = JSON.parse(await readFile(file, 'utf8')) as unknown
    if (!isPlainObject(parsed) || parsed.schema !== OSIRIS_ROUND_INPUT_SCHEMA) return { available: false, reason: 'invalid' }
    const result = normalizeOsirisRoundResults(parsed.result)
    const fetchedAt = boundedString(parsed.fetched_at, 80)
    const material: OsirisRoundInputMaterial = {
      schema: OSIRIS_ROUND_INPUT_SCHEMA,
      source: 'osiris-lite-r139',
      endpoint: OSIRIS_ROUND_RESULTS_ENDPOINT,
      source_url: boundedString(parsed.source_url, 300),
      fetched_at: fetchedAt,
      round: result.next_round.suggested_round,
      after_round: result.next_round.after_round,
      ready: result.next_round.ready,
      next_round: result.next_round,
      next_inputs: result.next_round.next_inputs,
      result,
      secrets_included: false,
    }
    return { available: true, material }
  } catch (error) {
    const code = (error as NodeJS.ErrnoException).code
    return { available: false, reason: code === 'ENOENT' ? 'missing' : 'invalid' }
  }
}
