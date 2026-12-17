import { randomBytes } from 'node:crypto'
import { dirname, join } from 'node:path'

import { ensureDir, readTextFile, writeFileAtomic } from '../lib/fsx.js'
import { withLock } from '../lib/lock.js'
import { redactText } from '../lib/redact.js'
import type { CollaborationSessionRecord, CollaborationStore } from './collaborations.js'
import type { OrchestrationProject, OrchestratorStore } from './orchestrator.js'

export type InteractionLogKind =
  | 'task_partition'
  | 'reasoning'
  | 'handoff'
  | 'contract_publish'
  | 'tool_call'
  | 'tool_result'
  | 'memory_share'
  | 'approval_wait'
  | 'operator_note'
  | 'synthesis'
  | 'error'

export type InteractionLogStatus =
  | 'completed'
  | 'in_progress'
  | 'pending_approval'
  | 'warning'
  | 'error'

export type InteractionLogSearchMode = 'all_terms' | 'any_term' | 'exact_phrase'
export type InteractionLogSearchScope = 'all' | 'content_args' | 'agents_tools' | 'artifacts'
export type InteractionLogTimeWindow = 'all' | '1h' | '24h' | '7d'
export type InteractionLogTagMode = 'all' | 'any'
export type InteractionLogSortBy =
  | 'newest'
  | 'oldest'
  | 'relevance'
  | 'tokens'
  | 'duration_desc'
  | 'duration_asc'

export const INTERACTION_SEARCH_SCOPES: readonly InteractionLogSearchScope[] = [
  'all',
  'content_args',
  'agents_tools',
  'artifacts',
] as const

export const INTERACTION_LOG_STATUSES: readonly InteractionLogStatus[] = [
  'completed',
  'in_progress',
  'pending_approval',
  'warning',
  'error',
] as const

export type InteractionSpeakerRole =
  | 'alpha'
  | 'beta'
  | 'operator'
  | 'system'
  | 'orchestrator_agent'

export const INTERACTION_SPEAKER_ROLES: readonly InteractionSpeakerRole[] = [
  'alpha',
  'beta',
  'operator',
  'system',
  'orchestrator_agent',
] as const

export interface AgentInteractionEntry {
  id: string
  ts: string
  collaborationId: string | null
  sessionId: string | null
  projectId: string | null
  workstreamId: string | null
  round: number | null
  turnIndex: number | null
  fromAgent: string
  toAgent: string | null
  speakerRole: InteractionSpeakerRole
  kind: InteractionLogKind
  status: InteractionLogStatus
  tags: string[]
  customTags?: string[]
  tool: string | null
  argsSummary: string | null
  sharedMemoryKeys: string[]
  partitionPaths: string[]
  content: string
  tokens: number
  durationMs: number | null
  source: 'collab_runner' | 'orchestrator' | 'manual_mcp' | 'collab_backfill'
  relevanceScore?: number
  matchedTerms?: string[]
}

export interface AgentPartitionBreakdown {
  agent: string
  turns: number
  toolCalls: number
  handoffs: number
  memoryShares: number
  errors: number
  tokens: number
}

export interface InteractionStatusFacet {
  status: InteractionLogStatus
  count: number
}

export interface InteractionTagFacet {
  tag: string
  count: number
  isCustom: boolean
}

export interface InteractionKindFacet {
  kind: InteractionLogKind
  count: number
}

export interface InteractionToolFacet {
  tool: string
  count: number
  measuredCount: number
  avgDurationMs: number | null
}

export interface InteractionSpeakerRoleFacet {
  role: InteractionSpeakerRole
  count: number
}

export type InteractionLatencyBucketId = 'fast' | 'normal' | 'slow' | 'critical'

export interface InteractionExecutionTimeBucket {
  id: InteractionLatencyBucketId
  label: string
  minMs: number
  maxMs: number | null
  count: number
  pct: number
}

export interface InteractionToolLatencyStat {
  tool: string
  count: number
  avgDurationMs: number
  p95DurationMs: number
  maxDurationMs: number
  totalDurationMs: number
}

export interface InteractionSlowestEntry {
  id: string
  ts: string
  fromAgent: string
  toAgent: string | null
  kind: InteractionLogKind
  status: InteractionLogStatus
  tool: string | null
  durationMs: number
  tokens: number
}

export interface InteractionExecutionTimeSummary {
  measuredCount: number
  unmeasuredCount: number
  coveragePct: number
  totalDurationMs: number
  avgDurationMs: number | null
  minDurationMs: number | null
  p50DurationMs: number | null
  p95DurationMs: number | null
  maxDurationMs: number | null
  buckets: InteractionExecutionTimeBucket[]
  byTool: InteractionToolLatencyStat[]
  slowestEntries: InteractionSlowestEntry[]
}

export interface SavedInteractionQueryFilters {
  q?: string
  searchMode?: InteractionLogSearchMode
  searchScope?: InteractionLogSearchScope
  sortBy?: InteractionLogSortBy
  statuses?: InteractionLogStatus[]
  tags?: string[]
  tagMode?: InteractionLogTagMode
  collaborationId?: string
  projectId?: string
  kind?: string
  source?: AgentInteractionEntry['source'] | ''
  speaker?: string
  speakerRole?: InteractionSpeakerRole | ''
  tool?: string
  minDurationMs?: number | null
  maxDurationMs?: number | null
  minTokens?: number | null
  maxTokens?: number | null
  onlyWithTool?: boolean
  onlyWithSharedMemory?: boolean
  onlyWithPaths?: boolean
  onlyMeasuredDuration?: boolean
  timeWindow?: InteractionLogTimeWindow
  highlightPhrases?: string[]
}

export interface SavedInteractionQuery {
  id: string
  name: string
  description: string
  pinned: boolean
  usageCount: number
  lastUsedAt: string | null
  filters: SavedInteractionQueryFilters
  createdAt: string
  updatedAt: string
}

export interface InteractionLogQueryMeta {
  searchQuery: string
  searchMode: InteractionLogSearchMode
  searchScope: InteractionLogSearchScope
  tagMode: InteractionLogTagMode
  sortBy: InteractionLogSortBy
  parsedTerms: string[]
  excludedTerms: string[]
  fieldFilters: Array<{ field: string; value: string }>
  appliedFiltersCount: number
}

export interface InteractionLogQueryResult {
  entries: AgentInteractionEntry[]
  summary: {
    totalUnfiltered: number
    totalMatched: number
    totalTokens: number
    uniqueCollaborationsCount: number
    uniqueProjectsCount: number
    sharedMemoryKeys: string[]
    partitionPaths: string[]
    agentBreakdown: AgentPartitionBreakdown[]
    statusCounts: Record<InteractionLogStatus, number>
    executionTime: InteractionExecutionTimeSummary
  }
  facets: {
    statuses: InteractionStatusFacet[]
    tags: InteractionTagFacet[]
    kinds: InteractionKindFacet[]
    tools: InteractionToolFacet[]
    speakerRoles: InteractionSpeakerRoleFacet[]
  }
  queryMeta: InteractionLogQueryMeta
  collaborations: Array<{
    id: string
    sessionId: string
    title: string
    status: string
    agentAlphaName: string
    agentAlphaRole: string
    agentBetaName: string
    agentBetaRole: string
    currentRound: number
    maxRounds: number
    tokensUsed: number
    maxTokenBudget: number
    sharedSynthesis: string | null
    createdAt: string
  }>
  projects: Array<{
    id: string
    name: string
    status: string
  }>
}

interface InteractionLogFile {
  version: 1
  entries: AgentInteractionEntry[]
  tagOverrides?: Record<string, string[]>
  savedQueries?: SavedInteractionQuery[]
}

const MAX_STORED_ENTRIES = 1500
const MAX_TAGS_PER_ENTRY = 20
const MAX_SAVED_QUERIES = 60
const MAX_HIGHLIGHT_PHRASES = 12

export function normalizeHighlightPhrases(rawPhrases: unknown): string[] {
  if (!Array.isArray(rawPhrases)) return []
  const seen = new Set<string>()
  const out: string[] = []
  for (const item of rawPhrases) {
    if (typeof item !== 'string') continue
    const clean = redactText(item.trim()).replace(/\s+/g, ' ').slice(0, 80)
    if (clean.length < 2) continue
    const key = clean.toLowerCase()
    if (seen.has(key)) continue
    seen.add(key)
    out.push(clean)
    if (out.length >= MAX_HIGHLIGHT_PHRASES) break
  }
  return out
}

export function normalizeSavedQueryFilters(raw: unknown): SavedInteractionQueryFilters {
  if (!raw || typeof raw !== 'object') return {}
  const src = raw as Record<string, unknown>
  const out: SavedInteractionQueryFilters = {}

  if (typeof src.q === 'string' && src.q.trim()) {
    out.q = redactText(src.q.trim()).slice(0, 300)
  }
  if (src.searchMode === 'all_terms' || src.searchMode === 'any_term' || src.searchMode === 'exact_phrase') {
    out.searchMode = src.searchMode
  }
  if (
    src.searchScope === 'all' ||
    src.searchScope === 'content_args' ||
    src.searchScope === 'agents_tools' ||
    src.searchScope === 'artifacts'
  ) {
    out.searchScope = src.searchScope
  }
  if (
    src.sortBy === 'newest' ||
    src.sortBy === 'oldest' ||
    src.sortBy === 'relevance' ||
    src.sortBy === 'tokens' ||
    src.sortBy === 'duration_desc' ||
    src.sortBy === 'duration_asc'
  ) {
    out.sortBy = src.sortBy
  }
  if (Array.isArray(src.statuses)) {
    const valid = src.statuses.filter(
      (s): s is InteractionLogStatus =>
        typeof s === 'string' && (INTERACTION_LOG_STATUSES as readonly string[]).includes(s),
    )
    if (valid.length > 0) out.statuses = Array.from(new Set(valid))
  }
  if (Array.isArray(src.tags)) {
    const normTags = normalizeInteractionTagList(src.tags.filter((t): t is string => typeof t === 'string'))
    if (normTags.length > 0) out.tags = normTags
  }
  if (src.tagMode === 'all' || src.tagMode === 'any') {
    out.tagMode = src.tagMode
  }
  if (typeof src.collaborationId === 'string' && src.collaborationId.trim()) {
    out.collaborationId = src.collaborationId.trim().slice(0, 120)
  }
  if (typeof src.projectId === 'string' && src.projectId.trim()) {
    out.projectId = src.projectId.trim().slice(0, 120)
  }
  if (typeof src.kind === 'string' && src.kind.trim()) {
    out.kind = src.kind.trim().slice(0, 120)
  }
  if (
    src.source === 'collab_runner' ||
    src.source === 'orchestrator' ||
    src.source === 'manual_mcp' ||
    src.source === 'collab_backfill'
  ) {
    out.source = src.source
  }
  if (typeof src.speaker === 'string' && src.speaker.trim()) {
    out.speaker = redactText(src.speaker.trim()).slice(0, 120)
  }
  if (
    typeof src.speakerRole === 'string' &&
    (INTERACTION_SPEAKER_ROLES as readonly string[]).includes(src.speakerRole)
  ) {
    out.speakerRole = src.speakerRole as InteractionSpeakerRole
  }
  if (typeof src.tool === 'string' && src.tool.trim()) {
    out.tool = src.tool.trim().slice(0, 120)
  }

  const parseBound = (val: unknown, max: number): number | null => {
    if (typeof val === 'number' && Number.isFinite(val) && val >= 0) {
      return Math.min(Math.floor(val), max)
    }
    return null
  }
  const minDur = parseBound(src.minDurationMs, 3_600_000)
  const maxDur = parseBound(src.maxDurationMs, 3_600_000)
  if (minDur !== null) out.minDurationMs = minDur
  if (maxDur !== null && (minDur === null || maxDur >= minDur)) out.maxDurationMs = maxDur

  const minTok = parseBound(src.minTokens, 10_000_000)
  const maxTok = parseBound(src.maxTokens, 10_000_000)
  if (minTok !== null) out.minTokens = minTok
  if (maxTok !== null && (minTok === null || maxTok >= minTok)) out.maxTokens = maxTok

  if (src.onlyWithTool === true) out.onlyWithTool = true
  if (src.onlyWithSharedMemory === true) out.onlyWithSharedMemory = true
  if (src.onlyWithPaths === true) out.onlyWithPaths = true
  if (src.onlyMeasuredDuration === true) out.onlyMeasuredDuration = true

  if (src.timeWindow === 'all' || src.timeWindow === '1h' || src.timeWindow === '24h' || src.timeWindow === '7d') {
    out.timeWindow = src.timeWindow
  }

  const phrases = normalizeHighlightPhrases(src.highlightPhrases)
  if (phrases.length > 0) {
    out.highlightPhrases = phrases
  }
  return out
}

export function normalizeInteractionTag(raw: string): string | null {
  const cleaned = raw
    .trim()
    .toLowerCase()
    .replace(/^#+/, '')
    .replace(/\s+/g, '-')
    .replace(/[^a-z0-9._:/-]/g, '')
    .slice(0, 48)
  if (!cleaned || !/^[a-z0-9]/.test(cleaned)) return null
  return cleaned
}

export function normalizeInteractionTagList(rawTags: string[] | undefined): string[] {
  if (!Array.isArray(rawTags)) return []
  const out = new Set<string>()
  for (const t of rawTags) {
    if (typeof t !== 'string') continue
    const norm = normalizeInteractionTag(t)
    if (norm) out.add(norm)
    if (out.size >= MAX_TAGS_PER_ENTRY) break
  }
  return Array.from(out)
}

export function normalizeForFts(value: string): string {
  return value
    .replace(/ł/g, 'l')
    .replace(/Ł/g, 'l')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
}

export function inferInteractionStatus(
  entry: Pick<AgentInteractionEntry, 'kind' | 'content' | 'argsSummary'> & {
    status?: InteractionLogStatus | null
  },
  context?: { collabStatus?: string; projectStatus?: string },
): InteractionLogStatus {
  if (entry.status && INTERACTION_LOG_STATUSES.includes(entry.status)) {
    return entry.status
  }
  const text = normalizeForFts(`${entry.content ?? ''} ${entry.argsSummary ?? ''}`)
  if (entry.kind === 'error') return 'error'
  if (entry.kind === 'approval_wait') return 'pending_approval'

  if (
    text.includes('approval_required') ||
    text.includes('oczekuje na zgode') ||
    text.includes('awaiting_approval') ||
    text.includes('bramka zgod')
  ) {
    return 'pending_approval'
  }
  if (
    text.includes('error:') ||
    text.includes('blad:') ||
    text.includes('bloker') ||
    text.includes('blocker') ||
    text.includes('exception') ||
    text.includes('failed') ||
    text.includes('nie powiodl') ||
    text.includes('odrzucon') ||
    text.includes('denied')
  ) {
    return 'error'
  }
  if (
    text.includes('warning') ||
    text.includes('ostrzezen') ||
    text.includes('timeout') ||
    text.includes('retry') ||
    text.includes('ponowien') ||
    text.includes('throttle') ||
    text.includes('limit') ||
    text.includes('dryf') ||
    text.includes('drift') ||
    context?.collabStatus === 'cancelled' ||
    context?.collabStatus === 'timed_out'
  ) {
    return 'warning'
  }
  if (
    (entry.kind === 'tool_call' || entry.kind === 'handoff' || entry.kind === 'reasoning') &&
    (context?.collabStatus === 'running' || context?.collabStatus === 'queued')
  ) {
    return 'in_progress'
  }
  if (context?.collabStatus === 'awaiting_approval') {
    return 'pending_approval'
  }
  return 'completed'
}

export function deriveInteractionTags(
  entry: Pick<
    AgentInteractionEntry,
    | 'kind'
    | 'speakerRole'
    | 'tool'
    | 'source'
    | 'content'
    | 'sharedMemoryKeys'
    | 'partitionPaths'
    | 'collaborationId'
    | 'projectId'
  > & { tags?: string[]; customTags?: string[] },
  extraCustomTags: string[] = [],
): string[] {
  const tags = new Set<string>()

  // 1. Existing persisted + custom tags
  for (const t of normalizeInteractionTagList(entry.tags)) tags.add(t)
  for (const t of normalizeInteractionTagList(entry.customTags)) tags.add(t)
  for (const t of normalizeInteractionTagList(extraCustomTags)) tags.add(t)

  // 2. Semantic kind tag
  const kindTagMap: Record<InteractionLogKind, string> = {
    task_partition: 'partition',
    reasoning: 'dialogue',
    handoff: 'handoff',
    contract_publish: 'contract',
    tool_call: 'mcp-tool',
    tool_result: 'tool-result',
    memory_share: 'memory-sync',
    approval_wait: 'approval-gate',
    operator_note: 'operator',
    synthesis: 'synthesis',
    error: 'incident',
  }
  const kindTag = kindTagMap[entry.kind]
  if (kindTag) tags.add(kindTag)

  // 3. Source & role domain tags
  if (entry.source === 'orchestrator' || entry.projectId) tags.add('orchestrator')
  if (entry.source === 'collab_runner' || entry.source === 'collab_backfill' || entry.collaborationId) {
    tags.add('collaboration')
  }
  if (entry.speakerRole === 'operator') tags.add('operator-directive')

  // 4. Tool namespace tag (e.g., tool:memory, tool:fs, tool:orchestrator)
  if (entry.tool) {
    const rawTool = entry.tool.trim().toLowerCase()
    const prefix = rawTool.split('_')[0]
    if (prefix && prefix.length >= 2) {
      const nsTag = normalizeInteractionTag(`mcp:${prefix}`)
      if (nsTag) tags.add(nsTag)
    }
  }

  // 5. Artifact indicators
  if (entry.sharedMemoryKeys.length > 0) tags.add('shared-memory')
  if (entry.partitionPaths.length > 0) tags.add('workspace-paths')

  // 6. Explicit #hashtags from content (e.g., #security, #api-v2, #p1)
  const hashMatches = entry.content.match(/(?:^|[\s(])#([a-zA-Z0-9][a-zA-Z0-9._:/-]{1,36})/g)
  if (hashMatches) {
    for (const raw of hashMatches.slice(0, 6)) {
      const hashIdx = raw.indexOf('#')
      const cleaned = normalizeInteractionTag(raw.slice(hashIdx + 1))
      if (cleaned) tags.add(cleaned)
    }
  }

  // 7. Key domain concepts
  const normText = normalizeForFts(entry.content)
  if (normText.includes('security') || normText.includes('bezpieczen') || normText.includes('auth')) {
    tags.add('security')
  }
  if (normText.includes('kontrakt') || normText.includes('contract') || normText.includes('schema')) {
    tags.add('contract')
  }
  if (normText.includes('audit') || normText.includes('audyt')) {
    tags.add('audit')
  }

  return Array.from(tags).slice(0, MAX_TAGS_PER_ENTRY)
}

export interface ParsedFullTextQuery {
  raw: string
  positiveTerms: string[]
  excludedTerms: string[]
  fieldFilters: Array<{ field: string; value: string; negated: boolean }>
}

const SUPPORTED_FTS_FIELDS = new Set([
  'agent',
  'role',
  'from',
  'to',
  'tool',
  'tag',
  'status',
  'kind',
  'collab',
  'project',
  'source',
  'path',
  'mem',
])

/**
 * Deterministic, ReDoS-safe parser for full-text queries:
 * Supports `"exact phrases"`, `-exclusions`, and `field:value` operators.
 */
export function parseFullTextQuery(rawQuery: string): ParsedFullTextQuery {
  const trimmed = rawQuery.trim().slice(0, 300)
  const positiveTerms: string[] = []
  const excludedTerms: string[] = []
  const fieldFilters: Array<{ field: string; value: string; negated: boolean }> = []

  if (!trimmed) {
    return { raw: '', positiveTerms, excludedTerms, fieldFilters }
  }

  const tokens: string[] = []
  let i = 0
  while (i < trimmed.length && tokens.length < 24) {
    while (i < trimmed.length && /\s/.test(trimmed[i]!)) i += 1
    if (i >= trimmed.length) break

    let neg = false
    if (trimmed[i] === '-' && i + 1 < trimmed.length && !/\s/.test(trimmed[i + 1]!)) {
      neg = true
      i += 1
    }

    if (trimmed[i] === '"') {
      i += 1
      const start = i
      while (i < trimmed.length && trimmed[i] !== '"') i += 1
      const phrase = trimmed.slice(start, i).trim()
      if (i < trimmed.length && trimmed[i] === '"') i += 1
      if (phrase) {
        tokens.push(neg ? `-"${phrase}"` : `"${phrase}"`)
      }
      continue
    }

    const start = i
    while (i < trimmed.length && !/\s/.test(trimmed[i]!)) {
      if (trimmed[i] === '"') {
        i += 1
        while (i < trimmed.length && trimmed[i] !== '"') i += 1
        if (i < trimmed.length) i += 1
      } else {
        i += 1
      }
    }
    const word = trimmed.slice(start, i).trim()
    if (word) tokens.push(neg ? `-${word}` : word)
  }

  for (const rawTok of tokens) {
    let tok = rawTok
    let negated = false
    if (tok.startsWith('-')) {
      negated = true
      tok = tok.slice(1)
    }
    if (tok.startsWith('"') && tok.endsWith('"') && tok.length >= 2) {
      const phrase = normalizeForFts(tok.slice(1, -1).trim())
      if (!phrase) continue
      if (negated) excludedTerms.push(phrase)
      else positiveTerms.push(phrase)
      continue
    }

    const colonIdx = tok.indexOf(':')
    if (colonIdx > 0 && colonIdx < tok.length - 1) {
      const fieldCandidate = tok.slice(0, colonIdx).toLowerCase()
      const valRaw = tok.slice(colonIdx + 1).replace(/^"|"$/g, '').trim()
      if (SUPPORTED_FTS_FIELDS.has(fieldCandidate) && valRaw) {
        fieldFilters.push({
          field: fieldCandidate,
          value: normalizeForFts(valRaw),
          negated,
        })
        continue
      }
    }

    const normTok = normalizeForFts(tok)
    if (!normTok) continue
    if (negated) excludedTerms.push(normTok)
    else positiveTerms.push(normTok)
  }

  return { raw: trimmed, positiveTerms, excludedTerms, fieldFilters }
}

function evaluateFieldFilter(
  entry: AgentInteractionEntry,
  filter: { field: string; value: string; negated: boolean },
): boolean {
  const v = filter.value
  let matched = false
  switch (filter.field) {
    case 'agent':
      matched =
        normalizeForFts(entry.fromAgent).includes(v) ||
        normalizeForFts(entry.toAgent ?? '').includes(v) ||
        normalizeForFts(entry.speakerRole).includes(v)
      break
    case 'role':
      matched = normalizeForFts(entry.speakerRole) === v || normalizeForFts(entry.speakerRole).includes(v)
      break
    case 'from':
      matched = normalizeForFts(entry.fromAgent).includes(v)
      break
    case 'to':
      matched = normalizeForFts(entry.toAgent ?? '').includes(v)
      break
    case 'tool':
      matched = normalizeForFts(entry.tool ?? '').includes(v)
      break
    case 'tag':
      matched = entry.tags.some((t) => normalizeForFts(t) === v || normalizeForFts(t).includes(v))
      break
    case 'status':
      matched = normalizeForFts(entry.status) === v || normalizeForFts(entry.status).includes(v)
      break
    case 'kind':
      matched = normalizeForFts(entry.kind) === v || normalizeForFts(entry.kind).includes(v)
      break
    case 'collab':
      matched = normalizeForFts(entry.collaborationId ?? '').includes(v)
      break
    case 'project':
      matched = normalizeForFts(entry.projectId ?? '').includes(v)
      break
    case 'source':
      matched = normalizeForFts(entry.source).includes(v)
      break
    case 'path':
      matched = entry.partitionPaths.some((p) => normalizeForFts(p).includes(v))
      break
    case 'mem':
      matched = entry.sharedMemoryKeys.some((m) => normalizeForFts(m).includes(v))
      break
    default:
      matched = true
  }
  return filter.negated ? !matched : matched
}

export function evaluateFullTextMatch(
  entry: AgentInteractionEntry,
  parsed: ParsedFullTextQuery,
  searchMode: InteractionLogSearchMode,
  searchScope: InteractionLogSearchScope = 'all',
): { matched: boolean; score: number; matchedTerms: string[] } {
  if (!parsed.raw) {
    return { matched: true, score: 0, matchedTerms: [] }
  }

  // 1. Evaluate structured field operators first (always AND)
  let fieldScore = 0
  const matchedTerms = new Set<string>()
  for (const ff of parsed.fieldFilters) {
    if (!evaluateFieldFilter(entry, ff)) {
      return { matched: false, score: 0, matchedTerms: [] }
    }
    if (!ff.negated) {
      fieldScore += 5
      matchedTerms.add(ff.value)
    }
  }

  const allFields = {
    content: normalizeForFts(entry.content),
    tool: normalizeForFts(entry.tool ?? ''),
    fromAgent: normalizeForFts(entry.fromAgent),
    toAgent: normalizeForFts(entry.toAgent ?? ''),
    tags: normalizeForFts(entry.tags.join(' ')),
    args: normalizeForFts(entry.argsSummary ?? ''),
    mem: normalizeForFts(entry.sharedMemoryKeys.join(' ')),
    paths: normalizeForFts(entry.partitionPaths.join(' ')),
    ids: normalizeForFts(
      `${entry.collaborationId ?? ''} ${entry.projectId ?? ''} ${entry.sessionId ?? ''} ${entry.id}`,
    ),
    meta: normalizeForFts(`${entry.kind} ${entry.status} ${entry.speakerRole} ${entry.source}`),
  }

  const fields =
    searchScope === 'content_args'
      ? {
          content: allFields.content,
          tool: '',
          fromAgent: '',
          toAgent: '',
          tags: '',
          args: allFields.args,
          mem: '',
          paths: '',
          ids: '',
          meta: '',
        }
      : searchScope === 'agents_tools'
        ? {
            content: '',
            tool: allFields.tool,
            fromAgent: allFields.fromAgent,
            toAgent: allFields.toAgent,
            tags: allFields.tags,
            args: '',
            mem: '',
            paths: '',
            ids: '',
            meta: normalizeForFts(entry.speakerRole),
          }
        : searchScope === 'artifacts'
          ? {
              content: '',
              tool: '',
              fromAgent: '',
              toAgent: '',
              tags: '',
              args: '',
              mem: allFields.mem,
              paths: allFields.paths,
              ids: allFields.ids,
              meta: '',
            }
          : allFields

  const combinedHaystack = `${fields.content} ${fields.tool} ${fields.fromAgent} ${fields.toAgent} ${fields.tags} ${fields.args} ${fields.mem} ${fields.paths} ${fields.ids} ${fields.meta}`

  // 2. Exclusions (-term) always reject if present anywhere in scoped haystack
  for (const ex of parsed.excludedTerms) {
    if (combinedHaystack.includes(ex)) {
      return { matched: false, score: 0, matchedTerms: [] }
    }
  }

  // 3. Exact phrase mode
  if (searchMode === 'exact_phrase') {
    const fullNorm = normalizeForFts(parsed.raw.replace(/^"|"$/g, ''))
    if (!fullNorm) return { matched: true, score: fieldScore, matchedTerms: Array.from(matchedTerms) }
    if (!combinedHaystack.includes(fullNorm)) {
      return { matched: false, score: 0, matchedTerms: [] }
    }
    let score = fieldScore + 10
    if (fields.content.includes(fullNorm)) score += 6
    if (fields.tool.includes(fullNorm)) score += 6
    if (fields.tags.includes(fullNorm)) score += 5
    matchedTerms.add(fullNorm)
    return { matched: true, score, matchedTerms: Array.from(matchedTerms).slice(0, 12) }
  }

  // 4. Positive terms scoring
  if (parsed.positiveTerms.length === 0) {
    return { matched: true, score: fieldScore, matchedTerms: Array.from(matchedTerms).slice(0, 12) }
  }

  let totalScore = fieldScore
  let matchedCount = 0

  for (const term of parsed.positiveTerms) {
    let termScore = 0
    if (fields.tool.includes(term)) termScore += 5
    if (fields.tags.includes(term)) termScore += 4
    if (fields.content.includes(term)) {
      termScore += 4
      // Extra boost for multiple occurrences (capped)
      const secondIdx = fields.content.indexOf(term, fields.content.indexOf(term) + term.length)
      if (secondIdx !== -1) termScore += 2
    }
    if (fields.fromAgent.includes(term) || fields.toAgent.includes(term)) termScore += 3
    if (fields.mem.includes(term) || fields.paths.includes(term)) termScore += 3
    if (fields.ids.includes(term)) termScore += 3
    if (fields.args.includes(term)) termScore += 2
    if (fields.meta.includes(term)) termScore += 1

    if (termScore > 0) {
      matchedCount += 1
      totalScore += termScore
      matchedTerms.add(term)
    } else if (searchMode === 'all_terms') {
      return { matched: false, score: 0, matchedTerms: [] }
    }
  }

  if (searchMode === 'any_term' && matchedCount === 0) {
    return { matched: false, score: 0, matchedTerms: [] }
  }

  return {
    matched: true,
    score: totalScore,
    matchedTerms: Array.from(matchedTerms).slice(0, 12),
  }
}

export function extractCollaborationArtifacts(
  tool: string | null | undefined,
  argsSummary: string | null | undefined,
  content: string,
): { sharedMemoryKeys: string[]; partitionPaths: string[] } {
  const memKeys = new Set<string>()
  const paths = new Set<string>()

  if (argsSummary) {
    try {
      const parsed = JSON.parse(argsSummary) as Record<string, unknown>
      if (tool && tool.startsWith('memory_') && typeof parsed.key === 'string' && parsed.key.trim()) {
        memKeys.add(parsed.key.trim())
      }
      if (typeof parsed.memoryKey === 'string' && parsed.memoryKey.trim()) {
        memKeys.add(parsed.memoryKey.trim())
      }
      if (typeof parsed.path === 'string' && parsed.path.trim()) {
        paths.add(parsed.path.trim())
      }
      if (Array.isArray(parsed.relatedPaths)) {
        for (const p of parsed.relatedPaths) {
          if (typeof p === 'string' && p.trim()) paths.add(p.trim())
        }
      }
      if (Array.isArray(parsed.claimPaths)) {
        for (const p of parsed.claimPaths) {
          if (typeof p === 'string' && p.trim()) paths.add(p.trim())
        }
      }
    } catch {
      // Ignore partial JSON
    }
  }

  const memMatch = content.match(/collab\/col_[a-z0-9]+\/[a-z0-9/_-]+/gi)
  if (memMatch) {
    for (const m of memMatch) memKeys.add(m)
  }
  const contractMemMatch = content.match(/orchestrator\/contracts\/[a-z0-9/_-]+/gi)
  if (contractMemMatch) {
    for (const m of contractMemMatch) memKeys.add(m)
  }

  return {
    sharedMemoryKeys: Array.from(memKeys).slice(0, 12),
    partitionPaths: Array.from(paths).slice(0, 16),
  }
}

function computePercentile(sortedAsc: number[], percentile: number): number | null {
  if (sortedAsc.length === 0) return null
  const rank = Math.ceil((percentile / 100) * sortedAsc.length)
  const idx = Math.min(Math.max(rank - 1, 0), sortedAsc.length - 1)
  return sortedAsc[idx] ?? null
}

export function computeExecutionTimeSummary(
  entries: AgentInteractionEntry[],
): InteractionExecutionTimeSummary {
  const measuredEntries: Array<{ entry: AgentInteractionEntry; durationMs: number }> = []
  for (const e of entries) {
    if (typeof e.durationMs === 'number' && Number.isFinite(e.durationMs) && e.durationMs >= 0) {
      measuredEntries.push({ entry: e, durationMs: Math.round(e.durationMs) })
    }
  }

  const measuredCount = measuredEntries.length
  const unmeasuredCount = Math.max(0, entries.length - measuredCount)
  const coveragePct =
    entries.length > 0 ? Math.round((measuredCount / entries.length) * 1000) / 10 : 0

  const durationsAsc = measuredEntries.map((m) => m.durationMs).sort((a, b) => a - b)
  const totalDurationMs = durationsAsc.reduce((acc, v) => acc + v, 0)
  const avgDurationMs = measuredCount > 0 ? Math.round(totalDurationMs / measuredCount) : null
  const minDurationMs = durationsAsc[0] ?? null
  const maxDurationMs = durationsAsc.length > 0 ? durationsAsc[durationsAsc.length - 1]! : null
  const p50DurationMs = computePercentile(durationsAsc, 50)
  const p95DurationMs = computePercentile(durationsAsc, 95)

  let fastCount = 0
  let normalCount = 0
  let slowCount = 0
  let criticalCount = 0

  const toolDurationsMap = new Map<string, number[]>()
  for (const { entry, durationMs } of measuredEntries) {
    if (durationMs < 100) fastCount += 1
    else if (durationMs < 500) normalCount += 1
    else if (durationMs < 2000) slowCount += 1
    else criticalCount += 1

    if (entry.tool) {
      const list = toolDurationsMap.get(entry.tool) ?? []
      list.push(durationMs)
      toolDurationsMap.set(entry.tool, list)
    }
  }

  const pctOf = (count: number): number =>
    measuredCount > 0 ? Math.round((count / measuredCount) * 1000) / 10 : 0

  const buckets: InteractionExecutionTimeBucket[] = [
    { id: 'fast', label: '< 100 ms', minMs: 0, maxMs: 99, count: fastCount, pct: pctOf(fastCount) },
    {
      id: 'normal',
      label: '100–499 ms',
      minMs: 100,
      maxMs: 499,
      count: normalCount,
      pct: pctOf(normalCount),
    },
    {
      id: 'slow',
      label: '500–1999 ms',
      minMs: 500,
      maxMs: 1999,
      count: slowCount,
      pct: pctOf(slowCount),
    },
    {
      id: 'critical',
      label: '>= 2000 ms',
      minMs: 2000,
      maxMs: null,
      count: criticalCount,
      pct: pctOf(criticalCount),
    },
  ]

  const byTool: InteractionToolLatencyStat[] = Array.from(toolDurationsMap.entries())
    .map(([tool, vals]) => {
      const sorted = [...vals].sort((a, b) => a - b)
      const total = sorted.reduce((acc, v) => acc + v, 0)
      return {
        tool,
        count: sorted.length,
        avgDurationMs: Math.round(total / sorted.length),
        p95DurationMs: computePercentile(sorted, 95) ?? sorted[sorted.length - 1]!,
        maxDurationMs: sorted[sorted.length - 1]!,
        totalDurationMs: total,
      }
    })
    .sort((a, b) => b.p95DurationMs - a.p95DurationMs || b.avgDurationMs - a.avgDurationMs)
    .slice(0, 6)

  const slowestEntries: InteractionSlowestEntry[] = [...measuredEntries]
    .sort((a, b) => b.durationMs - a.durationMs || b.entry.ts.localeCompare(a.entry.ts))
    .slice(0, 4)
    .map(({ entry, durationMs }) => ({
      id: entry.id,
      ts: entry.ts,
      fromAgent: entry.fromAgent,
      toAgent: entry.toAgent,
      kind: entry.kind,
      status: entry.status,
      tool: entry.tool,
      durationMs,
      tokens: entry.tokens,
    }))

  return {
    measuredCount,
    unmeasuredCount,
    coveragePct,
    totalDurationMs,
    avgDurationMs,
    minDurationMs,
    p50DurationMs,
    p95DurationMs,
    maxDurationMs,
    buckets,
    byTool,
    slowestEntries,
  }
}

export class InteractionLogStore {
  private readonly filePath: string

  constructor(filePath: string) {
    this.filePath = filePath
  }

  private get lockDir(): string {
    return join(dirname(this.filePath), '.locks')
  }

  async init(): Promise<void> {
    await ensureDir(dirname(this.filePath))
  }

  private async loadFile(): Promise<InteractionLogFile> {
    const raw = await readTextFile(this.filePath)
    if (!raw) return { version: 1, entries: [], tagOverrides: {}, savedQueries: [] }
    try {
      const parsed = JSON.parse(raw) as Partial<InteractionLogFile> | null
      if (!parsed || !Array.isArray(parsed.entries)) {
        return { version: 1, entries: [], tagOverrides: {}, savedQueries: [] }
      }
      const tagOverrides: Record<string, string[]> = {}
      if (parsed.tagOverrides && typeof parsed.tagOverrides === 'object') {
        for (const [k, v] of Object.entries(parsed.tagOverrides)) {
          if (typeof k === 'string' && Array.isArray(v)) {
            const norm = normalizeInteractionTagList(v)
            if (norm.length > 0) tagOverrides[k] = norm
          }
        }
      }
      const savedQueries: SavedInteractionQuery[] = []
      if (Array.isArray(parsed.savedQueries)) {
        for (const item of parsed.savedQueries) {
          if (!item || typeof item.id !== 'string' || typeof item.name !== 'string') continue
          const name = redactText(item.name.trim()).slice(0, 80)
          if (!name) continue
          savedQueries.push({
            id: item.id.trim().slice(0, 80),
            name,
            description:
              typeof item.description === 'string'
                ? redactText(item.description.trim()).slice(0, 240)
                : '',
            pinned: Boolean(item.pinned),
            usageCount:
              typeof item.usageCount === 'number' && Number.isFinite(item.usageCount)
                ? Math.max(0, Math.floor(item.usageCount))
                : 0,
            lastUsedAt: typeof item.lastUsedAt === 'string' ? item.lastUsedAt : null,
            filters: normalizeSavedQueryFilters(item.filters),
            createdAt: typeof item.createdAt === 'string' ? item.createdAt : new Date().toISOString(),
            updatedAt: typeof item.updatedAt === 'string' ? item.updatedAt : new Date().toISOString(),
          })
          if (savedQueries.length >= MAX_SAVED_QUERIES) break
        }
      }
      const entries = parsed.entries
        .filter((e): e is AgentInteractionEntry => typeof e?.id === 'string')
        .map((e) => {
          const status = inferInteractionStatus(e)
          const customTags = normalizeInteractionTagList(e.customTags ?? tagOverrides[e.id])
          const tags = deriveInteractionTags({ ...e, customTags }, customTags)
          return {
            ...e,
            sharedMemoryKeys: Array.isArray(e.sharedMemoryKeys) ? e.sharedMemoryKeys : [],
            partitionPaths: Array.isArray(e.partitionPaths) ? e.partitionPaths : [],
            status,
            tags,
            customTags,
          }
        })
      return { version: 1, entries, tagOverrides, savedQueries }
    } catch {
      return { version: 1, entries: [], tagOverrides: {}, savedQueries: [] }
    }
  }

  private async saveFile(file: InteractionLogFile): Promise<void> {
    await this.init()
    const payload: InteractionLogFile = {
      version: 1,
      entries: file.entries.slice(-MAX_STORED_ENTRIES),
      tagOverrides: file.tagOverrides ?? {},
      savedQueries: (file.savedQueries ?? []).slice(0, MAX_SAVED_QUERIES),
    }
    await writeFileAtomic(this.filePath, `${JSON.stringify(payload, null, 2)}\n`)
  }

  async record(input: {
    ts?: string
    collaborationId?: string | null
    sessionId?: string | null
    projectId?: string | null
    workstreamId?: string | null
    round?: number | null
    turnIndex?: number | null
    fromAgent: string
    toAgent?: string | null
    speakerRole: InteractionSpeakerRole
    kind: InteractionLogKind
    status?: InteractionLogStatus
    tags?: string[]
    tool?: string | null
    argsSummary?: string | null
    sharedMemoryKeys?: string[]
    partitionPaths?: string[]
    content: string
    tokens?: number
    durationMs?: number | null
    source: AgentInteractionEntry['source']
  }): Promise<AgentInteractionEntry> {
    return withLock(this.lockDir, 'interaction-logs', async () => {
      const file = await this.loadFile()
      const cleanContent = redactText(input.content.trim()).slice(0, 6000)
      const cleanArgs = input.argsSummary ? redactText(input.argsSummary).slice(0, 1000) : null
      const extracted = extractCollaborationArtifacts(input.tool, cleanArgs, cleanContent)
      const customTags = normalizeInteractionTagList(input.tags)

      const baseEntry = {
        id: `ilog_${Date.now().toString(36)}${randomBytes(3).toString('hex')}`,
        ts: input.ts ?? new Date().toISOString(),
        collaborationId: input.collaborationId?.trim() || null,
        sessionId: input.sessionId?.trim() || null,
        projectId: input.projectId?.trim() || null,
        workstreamId: input.workstreamId?.trim() || null,
        round: input.round ?? null,
        turnIndex: input.turnIndex ?? null,
        fromAgent: redactText(input.fromAgent.trim() || 'agent').slice(0, 120),
        toAgent: input.toAgent ? redactText(input.toAgent.trim()).slice(0, 120) : null,
        speakerRole: input.speakerRole,
        kind: input.kind,
        tool: input.tool?.trim() || null,
        argsSummary: cleanArgs,
        sharedMemoryKeys: Array.from(
          new Set([...(input.sharedMemoryKeys ?? []), ...extracted.sharedMemoryKeys]),
        ).slice(0, 16),
        partitionPaths: Array.from(
          new Set([...(input.partitionPaths ?? []), ...extracted.partitionPaths]),
        ).slice(0, 20),
        content: cleanContent,
        tokens: Math.max(0, Math.round(input.tokens ?? 0)),
        durationMs: typeof input.durationMs === 'number' ? Math.max(0, Math.round(input.durationMs)) : null,
        source: input.source,
      }

      const status = inferInteractionStatus({ ...baseEntry, status: input.status ?? null })
      const tags = deriveInteractionTags({ ...baseEntry, customTags }, customTags)

      const entry: AgentInteractionEntry = {
        ...baseEntry,
        status,
        tags,
        customTags,
      }

      file.entries.push(entry)
      await this.saveFile(file)
      return entry
    })
  }

  /**
   * Persist custom operator/agent tags on any interaction log entry (both persisted and synthesized IDs).
   */
  async updateEntryTags(
    entryId: string,
    rawTags: string[],
  ): Promise<{ id: string; customTags: string[]; tags: string[]; updated: boolean }> {
    const cleanId = entryId.trim()
    if (!cleanId) {
      throw new Error('Brak identyfikatora wpisu logu interakcji.')
    }
    return withLock(this.lockDir, 'interaction-logs', async () => {
      const file = await this.loadFile()
      const customTags = normalizeInteractionTagList(rawTags)
      const overrides = { ...(file.tagOverrides ?? {}) }
      if (customTags.length > 0) {
        overrides[cleanId] = customTags
      } else {
        delete overrides[cleanId]
      }
      file.tagOverrides = overrides

      let finalTags = customTags
      const idx = file.entries.findIndex((e) => e.id === cleanId)
      if (idx !== -1) {
        const existing = file.entries[idx]!
        finalTags = deriveInteractionTags(
          { ...existing, tags: [], customTags },
          customTags,
        )
        file.entries[idx] = {
          ...existing,
          customTags,
          tags: finalTags,
        }
      }

      await this.saveFile(file)
      return { id: cleanId, customTags, tags: finalTags, updated: true }
    })
  }

  async listSavedQueries(): Promise<SavedInteractionQuery[]> {
    await this.init()
    const file = await this.loadFile()
    return [...(file.savedQueries ?? [])].sort((a, b) => {
      if (a.pinned !== b.pinned) return a.pinned ? -1 : 1
      if (b.usageCount !== a.usageCount) return b.usageCount - a.usageCount
      return b.updatedAt.localeCompare(a.updatedAt)
    })
  }

  async getSavedQuery(id: string): Promise<SavedInteractionQuery | null> {
    const cleanId = id.trim()
    if (!cleanId) return null
    const all = await this.listSavedQueries()
    return all.find((q) => q.id === cleanId) ?? null
  }

  async saveQuery(input: {
    id?: string
    name: string
    description?: string
    pinned?: boolean
    filters: SavedInteractionQueryFilters
  }): Promise<{ query: SavedInteractionQuery; created: boolean }> {
    const name = redactText(input.name.trim()).slice(0, 80)
    if (name.length < 2) {
      throw new Error('Nazwa zapisanego zapytania musi mieć co najmniej 2 znaki.')
    }
    const description = redactText((input.description ?? '').trim()).slice(0, 240)
    const normalizedFilters = normalizeSavedQueryFilters(input.filters)

    return withLock(this.lockDir, 'interaction-logs', async () => {
      const file = await this.loadFile()
      const list = [...(file.savedQueries ?? [])]
      const now = new Date().toISOString()

      if (input.id && input.id.trim()) {
        const cleanId = input.id.trim()
        const existingIdx = list.findIndex((q) => q.id === cleanId)
        if (existingIdx !== -1) {
          const existing = list[existingIdx]!
          const updated: SavedInteractionQuery = {
            ...existing,
            name,
            description,
            pinned: input.pinned !== undefined ? Boolean(input.pinned) : existing.pinned,
            filters: normalizedFilters,
            updatedAt: now,
          }
          list[existingIdx] = updated
          file.savedQueries = list
          await this.saveFile(file)
          return { query: updated, created: false }
        }
      }

      if (list.length >= MAX_SAVED_QUERIES) {
        throw new Error(`Osiągnięto maksymalny limit zapisanych zapytań (${MAX_SAVED_QUERIES}). Usuń nieużywane zapytanie.`)
      }

      const duplicate = list.find((q) => q.name.toLowerCase() === name.toLowerCase())
      if (duplicate) {
        throw new Error(`Zapisane zapytanie o nazwie „${name}” już istnieje.`)
      }

      const created: SavedInteractionQuery = {
        id: `ilq_${Date.now().toString(36)}${randomBytes(3).toString('hex')}`,
        name,
        description,
        pinned: Boolean(input.pinned),
        usageCount: 0,
        lastUsedAt: null,
        filters: normalizedFilters,
        createdAt: now,
        updatedAt: now,
      }
      list.unshift(created)
      file.savedQueries = list
      await this.saveFile(file)
      return { query: created, created: true }
    })
  }

  async updateSavedQuery(
    id: string,
    patch: {
      name?: string
      description?: string
      pinned?: boolean
      filters?: SavedInteractionQueryFilters
      incrementUsage?: boolean
    },
  ): Promise<SavedInteractionQuery | null> {
    const cleanId = id.trim()
    if (!cleanId) return null

    return withLock(this.lockDir, 'interaction-logs', async () => {
      const file = await this.loadFile()
      const list = [...(file.savedQueries ?? [])]
      const idx = list.findIndex((q) => q.id === cleanId)
      if (idx === -1) return null

      const existing = list[idx]!
      const now = new Date().toISOString()

      let nextName = existing.name
      if (patch.name !== undefined) {
        const candidate = redactText(patch.name.trim()).slice(0, 80)
        if (candidate.length < 2) {
          throw new Error('Nazwa zapisanego zapytania musi mieć co najmniej 2 znaki.')
        }
        const dup = list.find((q) => q.id !== cleanId && q.name.toLowerCase() === candidate.toLowerCase())
        if (dup) {
          throw new Error(`Zapisane zapytanie o nazwie „${candidate}” już istnieje.`)
        }
        nextName = candidate
      }

      const updated: SavedInteractionQuery = {
        ...existing,
        name: nextName,
        description:
          patch.description !== undefined
            ? redactText(patch.description.trim()).slice(0, 240)
            : existing.description,
        pinned: patch.pinned !== undefined ? Boolean(patch.pinned) : existing.pinned,
        filters:
          patch.filters !== undefined
            ? normalizeSavedQueryFilters(patch.filters)
            : existing.filters,
        usageCount: patch.incrementUsage ? existing.usageCount + 1 : existing.usageCount,
        lastUsedAt: patch.incrementUsage ? now : existing.lastUsedAt,
        updatedAt: patch.incrementUsage && patch.name === undefined && patch.filters === undefined && patch.pinned === undefined
          ? existing.updatedAt
          : now,
      }

      list[idx] = updated
      file.savedQueries = list
      await this.saveFile(file)
      return updated
    })
  }

  async deleteSavedQuery(id: string): Promise<{ deleted: boolean; id: string }> {
    const cleanId = id.trim()
    if (!cleanId) return { deleted: false, id: cleanId }
    return withLock(this.lockDir, 'interaction-logs', async () => {
      const file = await this.loadFile()
      const list = [...(file.savedQueries ?? [])]
      const next = list.filter((q) => q.id !== cleanId)
      if (next.length === list.length) {
        return { deleted: false, id: cleanId }
      }
      file.savedQueries = next
      await this.saveFile(file)
      return { deleted: true, id: cleanId }
    })
  }

  private synthesizeFromCollaborations(
    sessions: CollaborationSessionRecord[],
    existingEntries: AgentInteractionEntry[],
    tagOverrides: Record<string, string[]>,
  ): AgentInteractionEntry[] {
    const existingKeys = new Set<string>()
    for (const e of existingEntries) {
      if (e.collaborationId && e.turnIndex !== null) {
        existingKeys.add(`${e.collaborationId}:${e.turnIndex}:${e.kind}`)
      }
      if (e.collaborationId && e.kind === 'task_partition') {
        existingKeys.add(`${e.collaborationId}:partition`)
      }
    }

    const derived: AgentInteractionEntry[] = []
    for (const s of sessions) {
      if (!existingKeys.has(`${s.id}:partition`)) {
        const id = `ilog_bf_part_${s.id}`
        const customTags = normalizeInteractionTagList(tagOverrides[id])
        const base = {
          id,
          ts: s.createdAt,
          collaborationId: s.id,
          sessionId: s.sessionId,
          projectId: null,
          workstreamId: null,
          round: 0,
          turnIndex: 0,
          fromAgent: s.agentAlpha.name,
          toAgent: s.agentBeta.name,
          speakerRole: 'system' as const,
          kind: 'task_partition' as const,
          tool: null,
          argsSummary: null,
          sharedMemoryKeys: s.sharedSynthesis ? [`collab/${s.id}/synthesis`] : [],
          partitionPaths: [],
          content: `Podział ról sesji "${s.title}": ${s.agentAlpha.name} [${s.agentAlpha.role}] ⇄ ${s.agentBeta.name} [${s.agentBeta.role}]. Budżet: ${s.maxTokenBudget} tok., rundy: ${s.maxRounds}.`,
          tokens: 0,
          durationMs: null,
          source: 'collab_backfill' as const,
        }
        derived.push({
          ...base,
          status: inferInteractionStatus(base, { collabStatus: s.status }),
          tags: deriveInteractionTags(base, customTags),
          customTags,
        })
      }

      for (const t of s.turns) {
        const mappedKind: InteractionLogKind =
          t.tool?.startsWith('memory_') && t.kind === 'tool_call' ? 'memory_share' : t.kind
        const keyA = `${s.id}:${t.index}:${t.kind}`
        const keyB = `${s.id}:${t.index}:${mappedKind}`
        if (existingKeys.has(keyA) || existingKeys.has(keyB)) continue

        const partner =
          t.speaker === 'alpha'
            ? s.agentBeta.name
            : t.speaker === 'beta'
              ? s.agentAlpha.name
              : `${s.agentAlpha.name} & ${s.agentBeta.name}`
        const artifacts = extractCollaborationArtifacts(t.tool, t.argsSummary, t.content)
        const id = `ilog_bf_${s.id}_${t.index}`
        const customTags = normalizeInteractionTagList(tagOverrides[id])

        const base = {
          id,
          ts: t.ts,
          collaborationId: s.id,
          sessionId: s.sessionId,
          projectId: null,
          workstreamId: null,
          round: t.round,
          turnIndex: t.index,
          fromAgent: t.speakerName,
          toAgent: partner,
          speakerRole: t.speaker,
          kind: mappedKind,
          tool: t.tool ?? null,
          argsSummary: t.argsSummary ?? null,
          sharedMemoryKeys: artifacts.sharedMemoryKeys,
          partitionPaths: artifacts.partitionPaths,
          content: t.content,
          tokens: t.tokens ?? 0,
          durationMs: t.durationMs ?? null,
          source: 'collab_backfill' as const,
        }
        derived.push({
          ...base,
          status: inferInteractionStatus(base, { collabStatus: s.status }),
          tags: deriveInteractionTags(base, customTags),
          customTags,
        })
      }
    }
    return derived
  }

  private synthesizeFromOrchestrator(
    projects: OrchestrationProject[],
    existingEntries: AgentInteractionEntry[],
    tagOverrides: Record<string, string[]>,
  ): AgentInteractionEntry[] {
    const existingIds = new Set(existingEntries.map((e) => e.id))
    const derived: AgentInteractionEntry[] = []

    for (const p of projects) {
      for (const msg of p.messages) {
        const synId = `ilog_orch_msg_${p.id}_${msg.id}`
        if (existingIds.has(synId)) continue
        const mappedKind: InteractionLogKind =
          msg.kind === 'handoff' || msg.kind === 'request_access'
            ? 'handoff'
            : msg.kind === 'blocker'
              ? 'error'
              : msg.kind === 'directive'
                ? 'operator_note'
                : 'task_partition'
        const customTags = normalizeInteractionTagList(tagOverrides[synId])
        const base = {
          id: synId,
          ts: msg.ts,
          collaborationId: null,
          sessionId: null,
          projectId: p.id,
          workstreamId: null,
          round: null,
          turnIndex: null,
          fromAgent: msg.fromAgent,
          toAgent: msg.toAgent,
          speakerRole: (msg.fromAgent === 'operator' ? 'operator' : 'orchestrator_agent') as InteractionSpeakerRole,
          kind: mappedKind,
          tool: msg.kind === 'handoff' ? 'orchestrator_handoff' : null,
          argsSummary: msg.relatedPaths.length > 0 ? JSON.stringify({ relatedPaths: msg.relatedPaths }) : null,
          sharedMemoryKeys: [],
          partitionPaths: msg.relatedPaths,
          content: msg.content,
          tokens: Math.max(1, Math.ceil(msg.content.length / 4)),
          durationMs: null,
          source: 'orchestrator' as const,
        }
        derived.push({
          ...base,
          status: inferInteractionStatus(base, { projectStatus: p.status }),
          tags: deriveInteractionTags(base, customTags),
          customTags,
        })
      }

      for (const c of p.contracts) {
        const synId = `ilog_orch_ctr_${p.id}_${c.id}_v${c.version}`
        if (existingIds.has(synId)) continue
        const customTags = normalizeInteractionTagList(tagOverrides[synId])
        const base = {
          id: synId,
          ts: c.updatedAt,
          collaborationId: null,
          sessionId: null,
          projectId: p.id,
          workstreamId: null,
          round: null,
          turnIndex: null,
          fromAgent: c.ownerAgentId,
          toAgent: c.consumerAgentIds.length > 0 ? c.consumerAgentIds.join(', ') : 'all',
          speakerRole: 'orchestrator_agent' as const,
          kind: 'contract_publish' as const,
          tool: 'orchestrator_publish_contract',
          argsSummary: JSON.stringify({ name: c.name, kind: c.kind, version: c.version }),
          sharedMemoryKeys: c.memoryKey ? [c.memoryKey] : [],
          partitionPaths: [],
          content: `[Kontrakt ${c.kind} v${c.version} · ${c.status}] ${c.name}: ${c.summary}`,
          tokens: Math.max(1, Math.ceil(c.summary.length / 4)),
          durationMs: null,
          source: 'orchestrator' as const,
        }
        const status: InteractionLogStatus =
          c.status === 'needs_change'
            ? 'warning'
            : c.status === 'draft'
              ? 'in_progress'
              : 'completed'
        derived.push({
          ...base,
          status,
          tags: deriveInteractionTags(base, customTags),
          customTags,
        })
      }
    }

    return derived
  }

  async query(options: {
    collaborations?: CollaborationStore
    orchestrator?: OrchestratorStore
    collaborationId?: string
    projectId?: string
    speaker?: string
    speakerRole?: InteractionSpeakerRole
    tool?: string
    kind?: string
    kinds?: string[]
    status?: InteractionLogStatus
    statuses?: InteractionLogStatus[]
    tags?: string[]
    tagMode?: InteractionLogTagMode
    source?: AgentInteractionEntry['source']
    search?: string
    searchMode?: InteractionLogSearchMode
    searchScope?: InteractionLogSearchScope
    dateFrom?: string
    dateTo?: string
    minTokens?: number
    maxTokens?: number
    minDurationMs?: number
    maxDurationMs?: number
    onlyWithTool?: boolean
    onlyWithSharedMemory?: boolean
    onlyWithPaths?: boolean
    onlyMeasuredDuration?: boolean
    sortBy?: InteractionLogSortBy
    limit?: number
  }): Promise<InteractionLogQueryResult> {
    await this.init()
    const [file, collabSessions, orchProjects] = await Promise.all([
      this.loadFile(),
      options.collaborations ? options.collaborations.list(100) : Promise.resolve([]),
      options.orchestrator ? options.orchestrator.listProjects() : Promise.resolve([]),
    ])

    const persisted = file.entries
    const tagOverrides = file.tagOverrides ?? {}
    const backfilledCollab = this.synthesizeFromCollaborations(collabSessions, persisted, tagOverrides)
    const backfilledOrch = this.synthesizeFromOrchestrator(orchProjects, persisted, tagOverrides)

    const merged = [...persisted, ...backfilledCollab, ...backfilledOrch].sort((a, b) =>
      b.ts.localeCompare(a.ts),
    )

    const collabFilter = options.collaborationId?.trim() || ''
    const projectFilter = options.projectId?.trim() || ''
    const speakerFilter = normalizeForFts(options.speaker?.trim() || '')
    const speakerRoleFilter = options.speakerRole?.trim() || ''
    const toolFilter = normalizeForFts(options.tool?.trim() || '')
    const sourceFilter = options.source?.trim() || ''
    const kindList = Array.from(
      new Set([
        ...(options.kind
          ? options.kind
              .split(',')
              .map((k) => k.trim())
              .filter(Boolean)
          : []),
        ...(options.kinds ?? []).map((k) => k.trim()).filter(Boolean),
      ]),
    )
    const statusSet = new Set<InteractionLogStatus>([
      ...(options.status ? [options.status] : []),
      ...(options.statuses ?? []),
    ])
    const selectedTags = normalizeInteractionTagList(options.tags)
    const tagMode: InteractionLogTagMode = options.tagMode === 'any' ? 'any' : 'all'
    const searchMode: InteractionLogSearchMode =
      options.searchMode === 'any_term' || options.searchMode === 'exact_phrase'
        ? options.searchMode
        : 'all_terms'
    const searchScope: InteractionLogSearchScope =
      options.searchScope === 'content_args' ||
      options.searchScope === 'agents_tools' ||
      options.searchScope === 'artifacts'
        ? options.searchScope
        : 'all'
    const parsedQuery = parseFullTextQuery(options.search ?? '')
    const sortBy: InteractionLogSortBy =
      options.sortBy === 'oldest' ||
      options.sortBy === 'relevance' ||
      options.sortBy === 'tokens' ||
      options.sortBy === 'duration_desc' ||
      options.sortBy === 'duration_asc'
        ? options.sortBy
        : parsedQuery.raw
          ? 'relevance'
          : 'newest'

    const dateFromMs = options.dateFrom ? Date.parse(options.dateFrom) : Number.NaN
    const dateToMs = options.dateTo ? Date.parse(options.dateTo) : Number.NaN
    const minTokens =
      typeof options.minTokens === 'number' && Number.isFinite(options.minTokens)
        ? Math.max(0, Math.floor(options.minTokens))
        : null
    const maxTokens =
      typeof options.maxTokens === 'number' && Number.isFinite(options.maxTokens)
        ? Math.max(0, Math.floor(options.maxTokens))
        : null
    const minDurationMs =
      typeof options.minDurationMs === 'number' && Number.isFinite(options.minDurationMs)
        ? Math.max(0, Math.floor(options.minDurationMs))
        : null
    const maxDurationMs =
      typeof options.maxDurationMs === 'number' && Number.isFinite(options.maxDurationMs)
        ? Math.max(0, Math.floor(options.maxDurationMs))
        : null
    const onlyWithTool = options.onlyWithTool === true
    const onlyWithSharedMemory = options.onlyWithSharedMemory === true
    const onlyWithPaths = options.onlyWithPaths === true
    const onlyMeasuredDuration = options.onlyMeasuredDuration === true

    // Step A: Filter by all non-faceted base criteria + full-text search
    type ScoredEntry = { entry: AgentInteractionEntry; score: number; matchedTerms: string[] }
    const baseMatched: ScoredEntry[] = []

    for (const e of merged) {
      if (collabFilter && e.collaborationId !== collabFilter) continue
      if (projectFilter && e.projectId !== projectFilter) continue
      if (sourceFilter && e.source !== sourceFilter) continue
      if (kindList.length > 0 && !kindList.includes(e.kind)) continue
      if (speakerFilter) {
        const fromMatch = normalizeForFts(e.fromAgent).includes(speakerFilter)
        const toMatch = normalizeForFts(e.toAgent ?? '').includes(speakerFilter)
        const roleMatch = normalizeForFts(e.speakerRole) === speakerFilter
        if (!fromMatch && !toMatch && !roleMatch) continue
      }
      if (minTokens !== null && e.tokens < minTokens) continue
      if (maxTokens !== null && e.tokens > maxTokens) continue
      if (onlyWithTool && !e.tool) continue
      if (onlyWithSharedMemory && e.sharedMemoryKeys.length === 0) continue
      if (onlyWithPaths && e.partitionPaths.length === 0) continue
      if (onlyMeasuredDuration && e.durationMs === null) continue
      if (minDurationMs !== null) {
        if (e.durationMs === null || e.durationMs < minDurationMs) continue
      }
      if (maxDurationMs !== null) {
        if (e.durationMs === null || e.durationMs > maxDurationMs) continue
      }
      if (Number.isFinite(dateFromMs) || Number.isFinite(dateToMs)) {
        const tsMs = Date.parse(e.ts)
        if (Number.isFinite(dateFromMs) && (!Number.isFinite(tsMs) || tsMs < dateFromMs)) continue
        if (Number.isFinite(dateToMs) && (!Number.isFinite(tsMs) || tsMs > dateToMs)) continue
      }
      const fts = evaluateFullTextMatch(e, parsedQuery, searchMode, searchScope)
      if (!fts.matched) continue
      baseMatched.push({ entry: e, score: fts.score, matchedTerms: fts.matchedTerms })
    }

    const matchesTags = (e: AgentInteractionEntry): boolean => {
      if (selectedTags.length === 0) return true
      if (tagMode === 'any') {
        return selectedTags.some((t) => e.tags.includes(t))
      }
      return selectedTags.every((t) => e.tags.includes(t))
    }

    const matchesStatus = (e: AgentInteractionEntry): boolean => {
      if (statusSet.size === 0) return true
      return statusSet.has(e.status)
    }

    const matchesRole = (e: AgentInteractionEntry): boolean => {
      if (!speakerRoleFilter) return true
      return e.speakerRole === speakerRoleFilter
    }

    const matchesTool = (e: AgentInteractionEntry): boolean => {
      if (!toolFilter) return true
      return normalizeForFts(e.tool ?? '').includes(toolFilter)
    }

    // Step B: Compute sibling-preserving facets (status, tag, speakerRole, tool)
    const statusFacetCounts: Record<InteractionLogStatus, number> = {
      completed: 0,
      in_progress: 0,
      pending_approval: 0,
      warning: 0,
      error: 0,
    }
    const customTagSet = new Set<string>()
    for (const list of Object.values(tagOverrides)) {
      for (const t of list) customTagSet.add(t)
    }
    const tagCountMap = new Map<string, number>()
    const roleCountMap = new Map<InteractionSpeakerRole, number>()
    const toolFacetMap = new Map<string, { count: number; measuredCount: number; totalMs: number }>()

    for (const item of baseMatched) {
      const e = item.entry
      const okStatus = matchesStatus(e)
      const okTags = matchesTags(e)
      const okRole = matchesRole(e)
      const okTool = matchesTool(e)

      if (okRole && okTool && okTags) {
        statusFacetCounts[e.status] += 1
      }
      if (okRole && okTool && okStatus) {
        for (const t of e.customTags ?? []) customTagSet.add(t)
        for (const t of e.tags) {
          tagCountMap.set(t, (tagCountMap.get(t) ?? 0) + 1)
        }
      }
      if (okTool && okStatus && okTags) {
        roleCountMap.set(e.speakerRole, (roleCountMap.get(e.speakerRole) ?? 0) + 1)
      }
      if (okRole && okStatus && okTags && e.tool) {
        const tf = toolFacetMap.get(e.tool) ?? { count: 0, measuredCount: 0, totalMs: 0 }
        tf.count += 1
        if (typeof e.durationMs === 'number' && Number.isFinite(e.durationMs) && e.durationMs >= 0) {
          tf.measuredCount += 1
          tf.totalMs += Math.round(e.durationMs)
        }
        toolFacetMap.set(e.tool, tf)
      }
    }
    // Ensure currently selected tags always appear in facet list even if count is 0
    for (const t of selectedTags) {
      if (!tagCountMap.has(t)) tagCountMap.set(t, 0)
    }

    // Step D: Final filtered set
    const filteredScored = baseMatched.filter(
      (item) =>
        matchesRole(item.entry) &&
        matchesTool(item.entry) &&
        matchesStatus(item.entry) &&
        matchesTags(item.entry),
    )

    // Step E: Sort according to sortBy
    filteredScored.sort((a, b) => {
      if (sortBy === 'oldest') return a.entry.ts.localeCompare(b.entry.ts)
      if (sortBy === 'tokens') {
        return b.entry.tokens - a.entry.tokens || b.entry.ts.localeCompare(a.entry.ts)
      }
      if (sortBy === 'duration_desc') {
        const da = a.entry.durationMs ?? -1
        const db = b.entry.durationMs ?? -1
        return db - da || b.entry.ts.localeCompare(a.entry.ts)
      }
      if (sortBy === 'duration_asc') {
        const da = a.entry.durationMs ?? Number.MAX_SAFE_INTEGER
        const db = b.entry.durationMs ?? Number.MAX_SAFE_INTEGER
        return da - db || b.entry.ts.localeCompare(a.entry.ts)
      }
      if (sortBy === 'relevance' && parsedQuery.raw) {
        return b.score - a.score || b.entry.ts.localeCompare(a.entry.ts)
      }
      return b.entry.ts.localeCompare(a.entry.ts)
    })

    const agentMap = new Map<string, AgentPartitionBreakdown>()
    const sharedMemSet = new Set<string>()
    const partitionPathSet = new Set<string>()
    const uniqueCollabSet = new Set<string>()
    const uniqueProjSet = new Set<string>()
    const kindCountMap = new Map<InteractionLogKind, number>()
    const finalStatusCounts: Record<InteractionLogStatus, number> = {
      completed: 0,
      in_progress: 0,
      pending_approval: 0,
      warning: 0,
      error: 0,
    }
    let totalTokens = 0

    for (const { entry: e } of filteredScored) {
      totalTokens += e.tokens
      finalStatusCounts[e.status] += 1
      kindCountMap.set(e.kind, (kindCountMap.get(e.kind) ?? 0) + 1)
      if (e.collaborationId) uniqueCollabSet.add(e.collaborationId)
      if (e.projectId) uniqueProjSet.add(e.projectId)
      for (const k of e.sharedMemoryKeys) sharedMemSet.add(k)
      for (const p of e.partitionPaths) partitionPathSet.add(p)

      const cur = agentMap.get(e.fromAgent) ?? {
        agent: e.fromAgent,
        turns: 0,
        toolCalls: 0,
        handoffs: 0,
        memoryShares: 0,
        errors: 0,
        tokens: 0,
      }
      cur.turns += 1
      cur.tokens += e.tokens
      if (e.kind === 'tool_call') cur.toolCalls += 1
      if (e.kind === 'handoff' || e.kind === 'task_partition' || e.kind === 'contract_publish') {
        cur.handoffs += 1
      }
      if (e.kind === 'memory_share' || e.sharedMemoryKeys.length > 0) cur.memoryShares += 1
      if (e.kind === 'error' || e.status === 'error') cur.errors += 1
      agentMap.set(e.fromAgent, cur)
    }

    // Build global tool catalog facet from merged entries so operators can always pick known tools
    for (const e of merged) {
      if (e.tool && !toolFacetMap.has(e.tool)) {
        toolFacetMap.set(e.tool, { count: 0, measuredCount: 0, totalMs: 0 })
      }
    }

    const executionTime = computeExecutionTimeSummary(filteredScored.map((s) => s.entry))

    const limit = Math.max(1, Math.min(options.limit ?? 200, 500))
    const entries = filteredScored.slice(0, limit).map(({ entry, score, matchedTerms }) => ({
      ...entry,
      ...(parsedQuery.raw ? { relevanceScore: score, matchedTerms } : {}),
    }))

    let appliedFiltersCount = 0
    if (collabFilter) appliedFiltersCount += 1
    if (projectFilter) appliedFiltersCount += 1
    if (speakerFilter) appliedFiltersCount += 1
    if (speakerRoleFilter) appliedFiltersCount += 1
    if (toolFilter) appliedFiltersCount += 1
    if (sourceFilter) appliedFiltersCount += 1
    if (kindList.length > 0) appliedFiltersCount += 1
    if (statusSet.size > 0) appliedFiltersCount += statusSet.size
    if (selectedTags.length > 0) appliedFiltersCount += selectedTags.length
    if (parsedQuery.raw) appliedFiltersCount += 1
    if (Number.isFinite(dateFromMs) || Number.isFinite(dateToMs)) appliedFiltersCount += 1
    if (minTokens !== null || maxTokens !== null) appliedFiltersCount += 1
    if (minDurationMs !== null || maxDurationMs !== null) appliedFiltersCount += 1
    if (onlyWithTool) appliedFiltersCount += 1
    if (onlyWithSharedMemory) appliedFiltersCount += 1
    if (onlyWithPaths) appliedFiltersCount += 1
    if (onlyMeasuredDuration) appliedFiltersCount += 1

    return {
      entries,
      summary: {
        totalUnfiltered: merged.length,
        totalMatched: filteredScored.length,
        totalTokens,
        uniqueCollaborationsCount: uniqueCollabSet.size,
        uniqueProjectsCount: uniqueProjSet.size,
        sharedMemoryKeys: Array.from(sharedMemSet).slice(0, 40),
        partitionPaths: Array.from(partitionPathSet).slice(0, 40),
        agentBreakdown: Array.from(agentMap.values()).sort((a, b) => b.turns - a.turns),
        statusCounts: finalStatusCounts,
        executionTime,
      },
      facets: {
        statuses: INTERACTION_LOG_STATUSES.map((st) => ({
          status: st,
          count: statusFacetCounts[st],
        })),
        tags: Array.from(tagCountMap.entries())
          .map(([tag, count]) => ({
            tag,
            count,
            isCustom: customTagSet.has(tag),
          }))
          .sort((a, b) => b.count - a.count || a.tag.localeCompare(b.tag))
          .slice(0, 40),
        kinds: Array.from(kindCountMap.entries())
          .map(([kind, count]) => ({ kind, count }))
          .sort((a, b) => b.count - a.count),
        tools: Array.from(toolFacetMap.entries())
          .map(([tool, st]) => ({
            tool,
            count: st.count,
            measuredCount: st.measuredCount,
            avgDurationMs: st.measuredCount > 0 ? Math.round(st.totalMs / st.measuredCount) : null,
          }))
          .sort((a, b) => b.count - a.count || a.tool.localeCompare(b.tool))
          .slice(0, 25),
        speakerRoles: INTERACTION_SPEAKER_ROLES.map((role) => ({
          role,
          count: roleCountMap.get(role) ?? 0,
        })),
      },
      queryMeta: {
        searchQuery: parsedQuery.raw,
        searchMode,
        searchScope,
        tagMode,
        sortBy,
        parsedTerms: parsedQuery.positiveTerms,
        excludedTerms: parsedQuery.excludedTerms,
        fieldFilters: parsedQuery.fieldFilters.map((f) => ({
          field: f.negated ? `-${f.field}` : f.field,
          value: f.value,
        })),
        appliedFiltersCount,
      },
      collaborations: collabSessions.map((s) => ({
        id: s.id,
        sessionId: s.sessionId,
        title: s.title,
        status: s.status,
        agentAlphaName: s.agentAlpha.name,
        agentAlphaRole: s.agentAlpha.role,
        agentBetaName: s.agentBeta.name,
        agentBetaRole: s.agentBeta.role,
        currentRound: s.currentRound,
        maxRounds: s.maxRounds,
        tokensUsed: s.tokensUsed,
        maxTokenBudget: s.maxTokenBudget,
        sharedSynthesis: s.sharedSynthesis,
        createdAt: s.createdAt,
      })),
      projects: orchProjects.map((p) => ({
        id: p.id,
        name: p.name,
        status: p.status,
      })),
    }
  }
}
