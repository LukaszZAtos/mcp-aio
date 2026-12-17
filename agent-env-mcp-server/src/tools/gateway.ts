import vm from 'node:vm'
import type { McpServer } from '@modelcontextprotocol/server'
import { z } from 'zod'

import { readTextFile, writeFileAtomic } from '../lib/fsx.js'
import { redactMessage, redactText } from '../lib/redact.js'
import { describeError, fail, okJson } from '../lib/result.js'
import {
  buildGroupLookupMap,
  normalizeToolAnnotations,
  runSemanticToolSearch,
  type SemanticCatalogToolCandidate,
} from '../lib/semantic-tool-retriever.js'
import { formatDidYouMeanHint } from '../lib/tool-suggestions.js'
import type { SecretStore } from '../store/secrets.js'
import type { RegisteredToolCatalogEntry } from './sources.js'

const RECURSIVE_GATEWAY_TOOLS = new Set(['tool_dispatch', 'code_mode_exec'])

const FORBIDDEN_CODE_PATTERNS: Array<{ re: RegExp; label: string }> = [
  { re: /\bprocess\b/, label: 'process' },
  { re: /\brequire\s*\(/, label: 'require()' },
  { re: /\bchild_process\b/, label: 'child_process' },
  { re: /\b__proto__\b/, label: '__proto__' },
  { re: /\bconstructor\s*\.\s*constructor\b/, label: 'constructor.constructor' },
  { re: /\bimport\s*\(/, label: 'dynamic import()' },
  { re: /\bglobalThis\b/, label: 'globalThis' },
]

export interface GatewayDispatchResult {
  isError: boolean
  content: Array<{ type: 'text'; text: string }>
  text: string
  structuredContent?: Record<string, unknown>
}

export interface GatewayToolsDeps {
  sessionId?: string
  invokeGuardedTool: (tool: string, args: Record<string, unknown>) => Promise<GatewayDispatchResult>
  isToolDispatchable: (tool: string) => boolean
  listDispatchableCatalog: () => RegisteredToolCatalogEntry[]
  maxOutputChars: number
  secrets?: SecretStore
}

export interface ScratchpadSnapshotRecord {
  name: string
  createdAt: string
  keyCount: number
  totalBytes: number
  entries: Array<{ key: string; value: unknown; bytes: number; updatedAt: string }>
}

interface SessionScratchpadBucket {
  updatedAt: number
  totalBytes: number
  entries: Map<string, { value: unknown; bytes: number; updatedAt: string }>
  snapshots: Map<string, ScratchpadSnapshotRecord>
}

const MAX_SCRATCHPAD_SESSIONS = 128
const MAX_SCRATCHPAD_KEYS_PER_SESSION = 32
const MAX_SCRATCHPAD_BYTES_PER_SESSION = 64 * 1024
const MAX_SCRATCHPAD_SNAPSHOTS_PER_SESSION = 8
const sessionScratchpads = new Map<string, SessionScratchpadBucket>()

function getOrCreateSessionScratchpad(sessionId: string): SessionScratchpadBucket {
  const cleanSession = (sessionId || 'default').slice(0, 80)
  let bucket = sessionScratchpads.get(cleanSession)
  if (!bucket) {
    if (sessionScratchpads.size >= MAX_SCRATCHPAD_SESSIONS) {
      let oldestKey: string | null = null
      let oldestTs = Infinity
      for (const [k, v] of sessionScratchpads.entries()) {
        if (v.updatedAt < oldestTs) {
          oldestTs = v.updatedAt
          oldestKey = k
        }
      }
      if (oldestKey) sessionScratchpads.delete(oldestKey)
    }
    bucket = {
      updatedAt: Date.now(),
      totalBytes: 0,
      entries: new Map(),
      snapshots: new Map(),
    }
    sessionScratchpads.set(cleanSession, bucket)
  }
  bucket.updatedAt = Date.now()
  return bucket
}

export function writeSessionScratchpadValue(
  sessionId: string,
  key: string,
  value: unknown,
  extraSecrets: string[] = [],
): { ok: true; key: string; bytes: number; keysInSession: number } | { ok: false; key: string; error: string } {
  const cleanKey = key.trim()
  if (!/^[a-zA-Z0-9._:/-]{1,64}$/.test(cleanKey)) {
    return { ok: false, key: cleanKey, error: 'Klucz scratchpad wymaga 1..64 znaków alfanumerycznych (. _ : / -).' }
  }
  const bucket = getOrCreateSessionScratchpad(sessionId)
  const safeVal = redactMessage(value === undefined ? null : value, extraSecrets)
  const serialized = JSON.stringify(safeVal) ?? 'null'
  const byteLen = Buffer.byteLength(serialized, 'utf8')
  if (byteLen > 32 * 1024) {
    return { ok: false, key: cleanKey, error: 'Wartość przekracza limit 32 KB dla pojedynczego klucza scratchpad.' }
  }
  const existing = bucket.entries.get(cleanKey)
  if (!existing && bucket.entries.size >= MAX_SCRATCHPAD_KEYS_PER_SESSION) {
    const oldestEntryKey = bucket.entries.keys().next().value
    if (oldestEntryKey) {
      const evicted = bucket.entries.get(oldestEntryKey)
      bucket.totalBytes = Math.max(0, bucket.totalBytes - (evicted?.bytes ?? 0))
      bucket.entries.delete(oldestEntryKey)
    }
  }
  const projectedBytes = bucket.totalBytes - (existing?.bytes ?? 0) + byteLen
  if (projectedBytes > MAX_SCRATCHPAD_BYTES_PER_SESSION) {
    return { ok: false, key: cleanKey, error: 'Przekroczono limit 64 KB scratchpada dla bieżącej sesji.' }
  }
  bucket.totalBytes = projectedBytes
  bucket.entries.set(cleanKey, {
    value: JSON.parse(serialized),
    bytes: byteLen,
    updatedAt: new Date().toISOString(),
  })
  scheduleGatewayStatePersist()
  return { ok: true, key: cleanKey, bytes: byteLen, keysInSession: bucket.entries.size }
}

export function readSessionScratchpadEntry(
  sessionId: string,
  key: string,
  extraSecrets: string[] = [],
): { key: string; bytes: number; updatedAt: string; value: unknown } | null {
  const cleanSession = (sessionId || '').trim().slice(0, 80)
  const cleanKey = (key || '').trim()
  if (!cleanSession || !cleanKey) return null
  const bucket = sessionScratchpads.get(cleanSession)
  if (!bucket) return null
  const found = bucket.entries.get(cleanKey)
  if (!found) return null
  return {
    key: cleanKey,
    bytes: found.bytes,
    updatedAt: found.updatedAt,
    value: redactMessage(safeCloneJson(found.value, 32_000), extraSecrets),
  }
}

export function createSessionScratchpadSnapshot(
  sessionId: string,
  name: string,
  extraSecrets: string[] = [],
):
  | {
      ok: true
      sessionId: string
      name: string
      createdAt: string
      keyCount: number
      totalBytes: number
      snapshotsCount: number
    }
  | { ok: false; error: string } {
  const cleanName = (name || '').trim()
  if (!/^[a-zA-Z0-9._:-]{1,48}$/.test(cleanName)) {
    return {
      ok: false,
      error: 'Nazwa snapshotu scratchpada wymaga 1..48 znaków alfanumerycznych (. _ : -).',
    }
  }
  const cleanSession = (sessionId || 'default').trim().slice(0, 80) || 'default'
  const bucket = getOrCreateSessionScratchpad(cleanSession)
  if (!bucket.snapshots.has(cleanName) && bucket.snapshots.size >= MAX_SCRATCHPAD_SNAPSHOTS_PER_SESSION) {
    const oldestSnapKey = bucket.snapshots.keys().next().value
    if (oldestSnapKey) bucket.snapshots.delete(oldestSnapKey)
  }
  const entries: Array<{ key: string; value: unknown; bytes: number; updatedAt: string }> = []
  let totalBytes = 0
  for (const [k, entry] of bucket.entries.entries()) {
    const safeVal = redactMessage(safeCloneJson(entry.value, 32_000), extraSecrets)
    const serialized = JSON.stringify(safeVal) ?? 'null'
    const byteLen = Buffer.byteLength(serialized, 'utf8')
    totalBytes += byteLen
    entries.push({
      key: k,
      value: JSON.parse(serialized),
      bytes: byteLen,
      updatedAt: entry.updatedAt,
    })
  }
  const createdAt = new Date().toISOString()
  bucket.snapshots.set(cleanName, {
    name: cleanName,
    createdAt,
    keyCount: entries.length,
    totalBytes,
    entries,
  })
  recordGatewayMetric('scratchpadSnapshots', 1)
  scheduleGatewayStatePersist()
  return {
    ok: true,
    sessionId: cleanSession,
    name: cleanName,
    createdAt,
    keyCount: entries.length,
    totalBytes,
    snapshotsCount: bucket.snapshots.size,
  }
}

export function listSessionScratchpadSnapshots(
  sessionId: string,
): Array<{ name: string; createdAt: string; keyCount: number; totalBytes: number }> {
  const cleanSession = (sessionId || 'default').trim().slice(0, 80)
  const bucket = sessionScratchpads.get(cleanSession)
  if (!bucket) return []
  return Array.from(bucket.snapshots.values()).map((snap) => ({
    name: snap.name,
    createdAt: snap.createdAt,
    keyCount: snap.keyCount,
    totalBytes: snap.totalBytes,
  }))
}

export function diffSessionScratchpadSnapshot(
  sessionId: string,
  name: string,
  extraSecrets: string[] = [],
):
  | {
      ok: true
      sessionId: string
      name: string
      createdAt: string
      diff: StructuralJsonDiffReport
    }
  | { ok: false; error: string } {
  const cleanSession = (sessionId || 'default').trim().slice(0, 80)
  const cleanName = (name || '').trim()
  const bucket = sessionScratchpads.get(cleanSession)
  const snap = bucket?.snapshots.get(cleanName)
  if (!bucket || !snap) {
    return {
      ok: false,
      error: `Brak snapshotu "${cleanName}" w sesji scratchpad "${cleanSession}".`,
    }
  }
  const beforeMap: Record<string, unknown> = {}
  for (const item of snap.entries) {
    beforeMap[item.key] = redactMessage(safeCloneJson(item.value, 32_000), extraSecrets)
  }
  const afterMap: Record<string, unknown> = {}
  for (const [k, item] of bucket.entries.entries()) {
    afterMap[k] = redactMessage(safeCloneJson(item.value, 32_000), extraSecrets)
  }
  return {
    ok: true,
    sessionId: cleanSession,
    name: cleanName,
    createdAt: snap.createdAt,
    diff: computeStructuralJsonDiff(beforeMap, afterMap, 120),
  }
}

export function restoreSessionScratchpadSnapshot(
  sessionId: string,
  name: string,
  extraSecrets: string[] = [],
):
  | {
      ok: true
      sessionId: string
      name: string
      createdAt: string
      restoredKeys: number
      totalBytes: number
    }
  | { ok: false; error: string } {
  const cleanSession = (sessionId || 'default').trim().slice(0, 80)
  const cleanName = (name || '').trim()
  const bucket = sessionScratchpads.get(cleanSession)
  const snap = bucket?.snapshots.get(cleanName)
  if (!bucket || !snap) {
    return {
      ok: false,
      error: `Brak snapshotu "${cleanName}" w sesji scratchpad "${cleanSession}".`,
    }
  }
  bucket.entries.clear()
  let totalBytes = 0
  for (const item of snap.entries.slice(0, MAX_SCRATCHPAD_KEYS_PER_SESSION)) {
    const safeVal = redactMessage(safeCloneJson(item.value, 32_000), extraSecrets)
    const serialized = JSON.stringify(safeVal) ?? 'null'
    const byteLen = Buffer.byteLength(serialized, 'utf8')
    if (totalBytes + byteLen > MAX_SCRATCHPAD_BYTES_PER_SESSION) continue
    totalBytes += byteLen
    bucket.entries.set(item.key, {
      value: JSON.parse(serialized),
      bytes: byteLen,
      updatedAt: item.updatedAt,
    })
  }
  bucket.totalBytes = totalBytes
  bucket.updatedAt = Date.now()
  scheduleGatewayStatePersist()
  return {
    ok: true,
    sessionId: cleanSession,
    name: cleanName,
    createdAt: snap.createdAt,
    restoredKeys: bucket.entries.size,
    totalBytes,
  }
}

export type GatewayExecutionMode = 'single' | 'batch' | 'code_mode'

export type GatewayReplayPayload =
  | { mode: 'single'; tool: string; args: Record<string, unknown> }
  | {
      mode: 'batch'
      steps: Array<Record<string, unknown>>
      parallelReadOnly: boolean
      stopOnError: boolean
    }
  | { mode: 'code_mode'; code: string; timeoutMs: number; maxCalls: number }

export interface GatewayExecutionHistoryEntry {
  id: string
  ts: string
  sessionId: string
  mode: GatewayExecutionMode
  dryRun: boolean
  ok: boolean
  durationMs: number
  tools: string[]
  callsCount: number
  skippedSteps: number
  savedScratchpadKeys: string[]
  summary: string
  replayPayload: GatewayReplayPayload
}

const MAX_GATEWAY_HISTORY_ENTRIES = 60
let gatewayHistorySeq = 0
const gatewayExecutionHistory: GatewayExecutionHistoryEntry[] = []

export function recordGatewayExecutionHistory(
  entry: Omit<GatewayExecutionHistoryEntry, 'id' | 'ts'>,
  extraSecrets: string[] = [],
): GatewayExecutionHistoryEntry {
  gatewayHistorySeq += 1
  const id = `gwx_${Date.now().toString(36)}_${gatewayHistorySeq}`
  const safeReplay = redactMessage(entry.replayPayload, extraSecrets) as GatewayReplayPayload
  if (safeReplay.mode === 'code_mode' && typeof safeReplay.code === 'string' && safeReplay.code.length > 12_000) {
    safeReplay.code = `${safeReplay.code.slice(0, 12_000)}\n// [truncated in history ledger]`
  }
  const record: GatewayExecutionHistoryEntry = {
    id,
    ts: new Date().toISOString(),
    sessionId: (entry.sessionId || 'default').slice(0, 80),
    mode: entry.mode,
    dryRun: Boolean(entry.dryRun),
    ok: Boolean(entry.ok),
    durationMs: Math.max(1, Math.round(entry.durationMs)),
    tools: Array.from(new Set(entry.tools.map((t) => t.trim()).filter(Boolean))).slice(0, 20),
    callsCount: Math.max(0, entry.callsCount),
    skippedSteps: Math.max(0, entry.skippedSteps),
    savedScratchpadKeys: Array.from(new Set(entry.savedScratchpadKeys)).slice(0, 12),
    summary: redactText(entry.summary, extraSecrets).slice(0, 240),
    replayPayload: safeReplay,
  }
  gatewayExecutionHistory.unshift(record)
  if (gatewayExecutionHistory.length > MAX_GATEWAY_HISTORY_ENTRIES) {
    gatewayExecutionHistory.length = MAX_GATEWAY_HISTORY_ENTRIES
  }
  scheduleGatewayStatePersist()
  return record
}

export function listGatewayExecutionHistory(opts?: {
  mode?: GatewayExecutionMode
  sessionId?: string
  limit?: number
}): GatewayExecutionHistoryEntry[] {
  const limit = Math.min(Math.max(Math.floor(opts?.limit ?? 25), 1), MAX_GATEWAY_HISTORY_ENTRIES)
  const modeFilter = opts?.mode
  const sessionFilter = opts?.sessionId?.trim()
  const filtered = gatewayExecutionHistory.filter((item) => {
    if (modeFilter && item.mode !== modeFilter) return false
    if (sessionFilter && item.sessionId !== sessionFilter) return false
    return true
  })
  return filtered.slice(0, limit)
}

export function getGatewayExecutionHistoryEntry(id: string): GatewayExecutionHistoryEntry | null {
  const clean = id.trim()
  if (!clean) return null
  return gatewayExecutionHistory.find((entry) => entry.id === clean) ?? null
}

export function clearGatewayExecutionHistory(sessionId?: string): { clearedCount: number; remaining: number } {
  const cleanSession = sessionId?.trim()
  if (!cleanSession) {
    const clearedCount = gatewayExecutionHistory.length
    gatewayExecutionHistory.length = 0
    scheduleGatewayStatePersist()
    return { clearedCount, remaining: 0 }
  }
  const before = gatewayExecutionHistory.length
  for (let i = gatewayExecutionHistory.length - 1; i >= 0; i--) {
    if (gatewayExecutionHistory[i]?.sessionId === cleanSession) {
      gatewayExecutionHistory.splice(i, 1)
    }
  }
  scheduleGatewayStatePersist()
  return { clearedCount: before - gatewayExecutionHistory.length, remaining: gatewayExecutionHistory.length }
}

export interface GatewayHistoryCompareEntrySummary {
  id: string
  ts: string
  sessionId: string
  mode: GatewayExecutionMode
  ok: boolean
  durationMs: number
  tools: string[]
  callsCount: number
  skippedSteps: number
  savedScratchpadKeys: string[]
  summary: string
}

export type GatewayHistoryCompareResult =
  | {
      ok: true
      entryA: GatewayHistoryCompareEntrySummary
      entryB: GatewayHistoryCompareEntrySummary
      delta: {
        durationMs: number
        durationPct: number
        callsCount: number
        skippedSteps: number
        statusChanged: boolean
        modeChanged: boolean
        addedTools: string[]
        removedTools: string[]
        commonTools: string[]
        replayDiff: StructuralJsonDiffReport
      }
    }
  | { ok: false; error: string }

export function compareGatewayExecutionHistory(
  idA: string,
  idB: string,
  extraSecrets: string[] = [],
): GatewayHistoryCompareResult {
  const cleanA = (idA || '').trim()
  const cleanB = (idB || '').trim()
  if (!cleanA || !cleanB) {
    return { ok: false, error: 'Podaj oba identyfikatory wykonań (a oraz b) do porównania.' }
  }
  const recA = getGatewayExecutionHistoryEntry(cleanA)
  if (!recA) {
    return { ok: false, error: `Nie znaleziono wykonania A o identyfikatorze "${cleanA}".` }
  }
  const recB = getGatewayExecutionHistoryEntry(cleanB)
  if (!recB) {
    return { ok: false, error: `Nie znaleziono wykonania B o identyfikatorze "${cleanB}".` }
  }
  const setA = new Set(recA.tools)
  const setB = new Set(recB.tools)
  const addedTools = recB.tools.filter((t) => !setA.has(t))
  const removedTools = recA.tools.filter((t) => !setB.has(t))
  const commonTools = recB.tools.filter((t) => setA.has(t))
  const durationDelta = recB.durationMs - recA.durationMs
  const durationPct =
    recA.durationMs > 0 ? Math.round((durationDelta / recA.durationMs) * 1000) / 10 : 0

  const toSummary = (rec: GatewayExecutionHistoryEntry): GatewayHistoryCompareEntrySummary => ({
    id: rec.id,
    ts: rec.ts,
    sessionId: rec.sessionId,
    mode: rec.mode,
    ok: rec.ok,
    durationMs: rec.durationMs,
    tools: [...rec.tools],
    callsCount: rec.callsCount,
    skippedSteps: rec.skippedSteps,
    savedScratchpadKeys: [...rec.savedScratchpadKeys],
    summary: redactText(rec.summary, extraSecrets),
  })

  const safeReplayA = redactMessage(recA.replayPayload, extraSecrets)
  const safeReplayB = redactMessage(recB.replayPayload, extraSecrets)

  return {
    ok: true,
    entryA: toSummary(recA),
    entryB: toSummary(recB),
    delta: {
      durationMs: durationDelta,
      durationPct,
      callsCount: recB.callsCount - recA.callsCount,
      skippedSteps: recB.skippedSteps - recA.skippedSteps,
      statusChanged: recA.ok !== recB.ok,
      modeChanged: recA.mode !== recB.mode,
      addedTools,
      removedTools,
      commonTools,
      replayDiff: computeStructuralJsonDiff(safeReplayA, safeReplayB, 80),
    },
  }
}

export interface GatewayPersistenceStatus {
  enabled: boolean
  fileName: string | null
  lastSavedAt: string | null
  lastLoadedAt: string | null
  persistedSessions: number
  persistedHistoryEntries: number
  persistedIdempotencyKeys: number
  persistedAffinityTools: number
  saveErrors: number
}

export interface GatewayExecutionTelemetry {
  startedAt: string
  lastActivityAt: string | null
  singleDispatchCalls: number
  batchPipelineRuns: number
  dryRunPreflights: number
  codeModeRuns: number
  conditionalStepsSkipped: number
  projectedStepOutputs: number
  estimatedProjectionCharsSaved: number
  retryRecoveries: number
  fallbackRecoveries: number
  memoCacheHits: number
  schemaLookups: number
  recipeRuns: number
  scratchpadBridgedSaves: number
  codeModeBatchRuns: number
  codeModeMapRuns: number
  codeModeDiffOps: number
  scratchpadPromotions: number
  historyReplays: number
  idempotencyHits: number
  scratchpadInterpolations: number
  schemaValidations: number
  historyRecipePromotions: number
  dagPlansComputed: number
  dagDependencyWaves: number
  scratchpadSnapshots: number
  stepTimeoutsTriggered: number
  stepAssertionsChecked: number
  persistence: GatewayPersistenceStatus
}

type GatewayTelemetryCounters = Omit<GatewayExecutionTelemetry, 'startedAt' | 'lastActivityAt' | 'persistence'>

const gatewayTelemetry: Omit<GatewayExecutionTelemetry, 'persistence'> = {
  startedAt: new Date().toISOString(),
  lastActivityAt: null,
  singleDispatchCalls: 0,
  batchPipelineRuns: 0,
  dryRunPreflights: 0,
  codeModeRuns: 0,
  conditionalStepsSkipped: 0,
  projectedStepOutputs: 0,
  estimatedProjectionCharsSaved: 0,
  retryRecoveries: 0,
  fallbackRecoveries: 0,
  memoCacheHits: 0,
  schemaLookups: 0,
  recipeRuns: 0,
  scratchpadBridgedSaves: 0,
  codeModeBatchRuns: 0,
  codeModeMapRuns: 0,
  codeModeDiffOps: 0,
  scratchpadPromotions: 0,
  historyReplays: 0,
  idempotencyHits: 0,
  scratchpadInterpolations: 0,
  schemaValidations: 0,
  historyRecipePromotions: 0,
  dagPlansComputed: 0,
  dagDependencyWaves: 0,
  scratchpadSnapshots: 0,
  stepTimeoutsTriggered: 0,
  stepAssertionsChecked: 0,
}

let gatewayPersistenceFilePath: string | null = null
let gatewayPersistenceLastSavedAt: string | null = null
let gatewayPersistenceLastLoadedAt: string | null = null
let gatewayPersistenceSaveErrors = 0
let gatewayPersistQueue: Promise<void> = Promise.resolve()

const MAX_IDEMPOTENCY_ENTRIES = 128
const IDEMPOTENCY_TTL_MS = 15 * 60 * 1000

interface PersistedIdempotencyEntry {
  cacheKey: string
  sessionId: string
  idempotencyKey: string
  mode: 'single' | 'batch'
  createdAtMs: number
  expiresAtMs: number
  executionId: string | null
  isError: boolean
  content: Array<{ type: 'text'; text: string }>
  structuredContent?: Record<string, unknown>
}

const dispatchIdempotencyCache = new Map<string, PersistedIdempotencyEntry>()

function pruneExpiredIdempotencyEntries(now = Date.now()): void {
  for (const [k, entry] of dispatchIdempotencyCache.entries()) {
    if (entry.expiresAtMs <= now) {
      dispatchIdempotencyCache.delete(k)
    }
  }
}

function getIdempotencyCachedEntry(sessionId: string, idempotencyKey: string): PersistedIdempotencyEntry | null {
  const cleanSession = (sessionId || 'default').trim().slice(0, 80)
  const cleanKey = idempotencyKey.trim().slice(0, 80)
  if (!cleanKey) return null
  pruneExpiredIdempotencyEntries()
  const found = dispatchIdempotencyCache.get(`${cleanSession}::${cleanKey}`)
  if (!found || found.expiresAtMs <= Date.now()) {
    if (found) dispatchIdempotencyCache.delete(`${cleanSession}::${cleanKey}`)
    return null
  }
  return found
}

function saveIdempotencyCachedEntry(
  params: {
    sessionId: string
    idempotencyKey: string
    mode: 'single' | 'batch'
    executionId: string | null
    isError: boolean
    content: Array<{ type: 'text'; text: string }>
    structuredContent?: Record<string, unknown>
  },
  extraSecrets: string[] = [],
): void {
  const cleanSession = (params.sessionId || 'default').trim().slice(0, 80)
  const cleanKey = params.idempotencyKey.trim().slice(0, 80)
  if (!cleanKey) return
  const now = Date.now()
  pruneExpiredIdempotencyEntries(now)
  const cacheKey = `${cleanSession}::${cleanKey}`
  if (!dispatchIdempotencyCache.has(cacheKey) && dispatchIdempotencyCache.size >= MAX_IDEMPOTENCY_ENTRIES) {
    const oldestKey = dispatchIdempotencyCache.keys().next().value
    if (oldestKey) dispatchIdempotencyCache.delete(oldestKey)
  }
  const safeContent = params.content.slice(0, 4).map((item) => ({
    type: 'text' as const,
    text: redactText(item.text, extraSecrets).slice(0, 24_000),
  }))
  const safeStructured = params.structuredContent
    ? (redactMessage(safeCloneJson(params.structuredContent, 24_000), extraSecrets) as Record<string, unknown>)
    : undefined
  dispatchIdempotencyCache.set(cacheKey, {
    cacheKey,
    sessionId: cleanSession,
    idempotencyKey: cleanKey,
    mode: params.mode,
    createdAtMs: now,
    expiresAtMs: now + IDEMPOTENCY_TTL_MS,
    executionId: params.executionId,
    isError: params.isError,
    content: safeContent,
    ...(safeStructured ? { structuredContent: safeStructured } : {}),
  })
  scheduleGatewayStatePersist()
}

export interface GatewayIdempotencyCacheEntry {
  idempotencyKey: string
  sessionId: string
  mode: 'single' | 'batch'
  executionId: string | null
  isError: boolean
  createdAt: string
  expiresAt: string
  ttlRemainingMs: number
}

export function listIdempotencyCacheEntries(opts?: {
  sessionId?: string
  limit?: number
}): GatewayIdempotencyCacheEntry[] {
  const now = Date.now()
  pruneExpiredIdempotencyEntries(now)
  const sessionFilter = opts?.sessionId?.trim()
  const limit = Math.min(Math.max(Math.floor(opts?.limit ?? 50), 1), MAX_IDEMPOTENCY_ENTRIES)
  const out: GatewayIdempotencyCacheEntry[] = []
  for (const entry of dispatchIdempotencyCache.values()) {
    if (sessionFilter && entry.sessionId !== sessionFilter) continue
    out.push({
      idempotencyKey: entry.idempotencyKey,
      sessionId: entry.sessionId,
      mode: entry.mode,
      executionId: entry.executionId,
      isError: entry.isError,
      createdAt: new Date(entry.createdAtMs).toISOString(),
      expiresAt: new Date(entry.expiresAtMs).toISOString(),
      ttlRemainingMs: Math.max(0, entry.expiresAtMs - now),
    })
  }
  return out
    .sort((a, b) => b.createdAt.localeCompare(a.createdAt))
    .slice(0, limit)
}

export function clearIdempotencyCache(opts?: {
  sessionId?: string
  idempotencyKey?: string
}): { clearedCount: number; remaining: number } {
  pruneExpiredIdempotencyEntries()
  const sessionFilter = opts?.sessionId?.trim()
  const keyFilter = opts?.idempotencyKey?.trim()
  let clearedCount = 0
  if (!sessionFilter && !keyFilter) {
    clearedCount = dispatchIdempotencyCache.size
    dispatchIdempotencyCache.clear()
  } else {
    for (const [cacheKey, entry] of dispatchIdempotencyCache.entries()) {
      const matchSession = !sessionFilter || entry.sessionId === sessionFilter
      const matchKey = !keyFilter || entry.idempotencyKey === keyFilter
      if (matchSession && matchKey) {
        dispatchIdempotencyCache.delete(cacheKey)
        clearedCount += 1
      }
    }
  }
  if (clearedCount > 0) {
    scheduleGatewayStatePersist()
  }
  return { clearedCount, remaining: dispatchIdempotencyCache.size }
}

interface PersistedGatewayStateDiskV1 {
  schemaVersion: 1
  savedAt: string
  telemetry: Partial<GatewayTelemetryCounters> & { lastActivityAt?: string | null }
  scratchpads: Array<{
    sessionId: string
    updatedAt: number
    entries: Array<{ key: string; value: unknown; bytes: number; updatedAt: string }>
    snapshots?: ScratchpadSnapshotRecord[]
  }>
  history: GatewayExecutionHistoryEntry[]
  idempotencyCache?: PersistedIdempotencyEntry[]
  affinity?: {
    stats: Array<{ tool: string; record: ToolAffinityRecord }>
    transitions: Array<{ from: string; next: Array<{ to: string; count: number }> }>
  }
}

function buildPersistedGatewaySnapshot(): PersistedGatewayStateDiskV1 {
  pruneExpiredIdempotencyEntries()
  const scratchpads: PersistedGatewayStateDiskV1['scratchpads'] = []
  for (const [sessionId, bucket] of sessionScratchpads.entries()) {
    const entries: Array<{ key: string; value: unknown; bytes: number; updatedAt: string }> = []
    for (const [key, entry] of bucket.entries.entries()) {
      entries.push({
        key,
        value: redactMessage(entry.value),
        bytes: entry.bytes,
        updatedAt: entry.updatedAt,
      })
    }
    const snapshots: ScratchpadSnapshotRecord[] = Array.from(bucket.snapshots.values())
      .slice(0, MAX_SCRATCHPAD_SNAPSHOTS_PER_SESSION)
      .map((snap) => ({
        name: snap.name,
        createdAt: snap.createdAt,
        keyCount: snap.keyCount,
        totalBytes: snap.totalBytes,
        entries: snap.entries.map((e) => ({
          key: e.key,
          value: redactMessage(e.value),
          bytes: e.bytes,
          updatedAt: e.updatedAt,
        })),
      }))
    scratchpads.push({
      sessionId,
      updatedAt: bucket.updatedAt,
      entries,
      ...(snapshots.length > 0 ? { snapshots } : {}),
    })
  }
  const affinityStatsArr: Array<{ tool: string; record: ToolAffinityRecord }> = []
  for (const [tool, record] of toolAffinityStats.entries()) {
    affinityStatsArr.push({ tool, record: { ...record } })
  }
  const affinityTransitionsArr: Array<{ from: string; next: Array<{ to: string; count: number }> }> = []
  for (const [from, nextMap] of toolTransitions.entries()) {
    affinityTransitionsArr.push({
      from,
      next: Array.from(nextMap.entries())
        .sort((a, b) => b[1] - a[1])
        .slice(0, 12)
        .map(([to, count]) => ({ to, count })),
    })
  }
  return {
    schemaVersion: 1,
    savedAt: new Date().toISOString(),
    telemetry: {
      lastActivityAt: gatewayTelemetry.lastActivityAt,
      singleDispatchCalls: gatewayTelemetry.singleDispatchCalls,
      batchPipelineRuns: gatewayTelemetry.batchPipelineRuns,
      dryRunPreflights: gatewayTelemetry.dryRunPreflights,
      codeModeRuns: gatewayTelemetry.codeModeRuns,
      conditionalStepsSkipped: gatewayTelemetry.conditionalStepsSkipped,
      projectedStepOutputs: gatewayTelemetry.projectedStepOutputs,
      estimatedProjectionCharsSaved: gatewayTelemetry.estimatedProjectionCharsSaved,
      retryRecoveries: gatewayTelemetry.retryRecoveries,
      fallbackRecoveries: gatewayTelemetry.fallbackRecoveries,
      memoCacheHits: gatewayTelemetry.memoCacheHits,
      schemaLookups: gatewayTelemetry.schemaLookups,
      recipeRuns: gatewayTelemetry.recipeRuns,
      scratchpadBridgedSaves: gatewayTelemetry.scratchpadBridgedSaves,
      codeModeBatchRuns: gatewayTelemetry.codeModeBatchRuns,
      codeModeMapRuns: gatewayTelemetry.codeModeMapRuns,
      codeModeDiffOps: gatewayTelemetry.codeModeDiffOps,
      scratchpadPromotions: gatewayTelemetry.scratchpadPromotions,
      historyReplays: gatewayTelemetry.historyReplays,
      idempotencyHits: gatewayTelemetry.idempotencyHits,
      scratchpadInterpolations: gatewayTelemetry.scratchpadInterpolations,
      schemaValidations: gatewayTelemetry.schemaValidations,
      historyRecipePromotions: gatewayTelemetry.historyRecipePromotions,
      dagPlansComputed: gatewayTelemetry.dagPlansComputed,
      dagDependencyWaves: gatewayTelemetry.dagDependencyWaves,
      scratchpadSnapshots: gatewayTelemetry.scratchpadSnapshots,
      stepTimeoutsTriggered: gatewayTelemetry.stepTimeoutsTriggered,
      stepAssertionsChecked: gatewayTelemetry.stepAssertionsChecked,
    },
    scratchpads: scratchpads.slice(0, MAX_SCRATCHPAD_SESSIONS),
    history: gatewayExecutionHistory.slice(0, MAX_GATEWAY_HISTORY_ENTRIES),
    idempotencyCache: Array.from(dispatchIdempotencyCache.values()).slice(0, MAX_IDEMPOTENCY_ENTRIES),
    affinity: {
      stats: affinityStatsArr.slice(0, MAX_TRACKED_TOOLS),
      transitions: affinityTransitionsArr.slice(0, MAX_TRACKED_TOOLS),
    },
  }
}

export function scheduleGatewayStatePersist(): void {
  const targetPath = gatewayPersistenceFilePath
  if (!targetPath) return
  gatewayPersistQueue = gatewayPersistQueue
    .then(async () => {
      const snapshot = buildPersistedGatewaySnapshot()
      await writeFileAtomic(targetPath, JSON.stringify(snapshot, null, 2))
      gatewayPersistenceLastSavedAt = snapshot.savedAt
    })
    .catch(() => {
      gatewayPersistenceSaveErrors += 1
    })
}

export async function flushGatewayStatePersist(): Promise<void> {
  scheduleGatewayStatePersist()
  await gatewayPersistQueue
}

export async function initGatewayStatePersistence(filePath: string): Promise<GatewayPersistenceStatus> {
  gatewayPersistenceFilePath = filePath
  const raw = await readTextFile(filePath).catch(() => null)
  if (raw) {
    try {
      const parsed = JSON.parse(raw) as Partial<PersistedGatewayStateDiskV1>
      if (parsed && parsed.schemaVersion === 1) {
        if (Array.isArray(parsed.scratchpads)) {
          for (const sess of parsed.scratchpads.slice(0, MAX_SCRATCHPAD_SESSIONS)) {
            if (!sess || typeof sess.sessionId !== 'string' || !Array.isArray(sess.entries)) continue
            const cleanSession = sess.sessionId.trim().slice(0, 80)
            if (!cleanSession) continue
            const bucket = getOrCreateSessionScratchpad(cleanSession)
            if (typeof sess.updatedAt === 'number' && Number.isFinite(sess.updatedAt)) {
              bucket.updatedAt = sess.updatedAt
            }
            for (const entry of sess.entries.slice(0, MAX_SCRATCHPAD_KEYS_PER_SESSION)) {
              if (!entry || typeof entry.key !== 'string') continue
              const cleanKey = entry.key.trim()
              if (!/^[a-zA-Z0-9._:/-]{1,64}$/.test(cleanKey)) continue
              if (bucket.entries.has(cleanKey)) continue
              const safeVal = redactMessage(entry.value === undefined ? null : entry.value)
              const serialized = JSON.stringify(safeVal) ?? 'null'
              const byteLen = Buffer.byteLength(serialized, 'utf8')
              if (byteLen > 32 * 1024 || bucket.totalBytes + byteLen > MAX_SCRATCHPAD_BYTES_PER_SESSION) {
                continue
              }
              bucket.totalBytes += byteLen
                bucket.entries.set(cleanKey, {
                  value: JSON.parse(serialized),
                  bytes: byteLen,
                  updatedAt: typeof entry.updatedAt === 'string' ? entry.updatedAt : new Date().toISOString(),
                })
              }
              if (Array.isArray(sess.snapshots)) {
                for (const snap of sess.snapshots.slice(0, MAX_SCRATCHPAD_SNAPSHOTS_PER_SESSION)) {
                  if (!snap || typeof snap.name !== 'string' || !Array.isArray(snap.entries)) continue
                  const cleanSnapName = snap.name.trim()
                  if (!/^[a-zA-Z0-9._:-]{1,48}$/.test(cleanSnapName) || bucket.snapshots.has(cleanSnapName)) continue
                  const safeEntries = snap.entries
                    .slice(0, MAX_SCRATCHPAD_KEYS_PER_SESSION)
                    .filter((e) => e && typeof e.key === 'string' && /^[a-zA-Z0-9._:/-]{1,64}$/.test(e.key.trim()))
                    .map((e) => {
                      const safeVal = redactMessage(e.value === undefined ? null : e.value)
                      const serialized = JSON.stringify(safeVal) ?? 'null'
                      return {
                        key: e.key.trim(),
                        value: JSON.parse(serialized),
                        bytes: Buffer.byteLength(serialized, 'utf8'),
                        updatedAt: typeof e.updatedAt === 'string' ? e.updatedAt : new Date().toISOString(),
                      }
                    })
                  bucket.snapshots.set(cleanSnapName, {
                    name: cleanSnapName,
                    createdAt: typeof snap.createdAt === 'string' ? snap.createdAt : new Date().toISOString(),
                    keyCount: safeEntries.length,
                    totalBytes: safeEntries.reduce((acc, item) => acc + item.bytes, 0),
                    entries: safeEntries,
                  })
                }
              }
          }
        }
        if (Array.isArray(parsed.history)) {
          const existingIds = new Set(gatewayExecutionHistory.map((h) => h.id))
          for (const rec of parsed.history.slice(0, MAX_GATEWAY_HISTORY_ENTRIES)) {
            if (!rec || typeof rec.id !== 'string' || existingIds.has(rec.id)) continue
            existingIds.add(rec.id)
            gatewayExecutionHistory.push(rec)
          }
          gatewayExecutionHistory.sort((a, b) => b.ts.localeCompare(a.ts))
          if (gatewayExecutionHistory.length > MAX_GATEWAY_HISTORY_ENTRIES) {
            gatewayExecutionHistory.length = MAX_GATEWAY_HISTORY_ENTRIES
          }
        }
        if (parsed.telemetry && typeof parsed.telemetry === 'object') {
          const numericKeys: Array<keyof GatewayTelemetryCounters> = [
            'singleDispatchCalls',
            'batchPipelineRuns',
            'dryRunPreflights',
            'codeModeRuns',
            'conditionalStepsSkipped',
            'projectedStepOutputs',
            'estimatedProjectionCharsSaved',
            'retryRecoveries',
            'fallbackRecoveries',
            'memoCacheHits',
            'schemaLookups',
            'recipeRuns',
            'scratchpadBridgedSaves',
            'codeModeBatchRuns',
            'codeModeMapRuns',
            'codeModeDiffOps',
            'scratchpadPromotions',
            'historyReplays',
            'idempotencyHits',
            'scratchpadInterpolations',
            'schemaValidations',
            'historyRecipePromotions',
            'dagPlansComputed',
            'dagDependencyWaves',
            'scratchpadSnapshots',
            'stepTimeoutsTriggered',
            'stepAssertionsChecked',
          ]
          for (const key of numericKeys) {
            const val = parsed.telemetry[key]
            if (typeof val === 'number' && Number.isFinite(val) && val > gatewayTelemetry[key]) {
              gatewayTelemetry[key] = val
            }
          }
          if (typeof parsed.telemetry.lastActivityAt === 'string' && !gatewayTelemetry.lastActivityAt) {
            gatewayTelemetry.lastActivityAt = parsed.telemetry.lastActivityAt
          }
        }
        if (Array.isArray(parsed.idempotencyCache)) {
          const now = Date.now()
          for (const item of parsed.idempotencyCache.slice(0, MAX_IDEMPOTENCY_ENTRIES)) {
            if (
              !item ||
              typeof item.cacheKey !== 'string' ||
              typeof item.expiresAtMs !== 'number' ||
              item.expiresAtMs <= now ||
              dispatchIdempotencyCache.has(item.cacheKey)
            ) {
              continue
            }
            dispatchIdempotencyCache.set(item.cacheKey, item)
          }
        }
        if (parsed.affinity && typeof parsed.affinity === 'object') {
          if (Array.isArray(parsed.affinity.stats)) {
            for (const row of parsed.affinity.stats.slice(0, MAX_TRACKED_TOOLS)) {
              if (!row || typeof row.tool !== 'string' || !row.record || toolAffinityStats.has(row.tool)) continue
              const cleanTool = row.tool.trim()
              if (!cleanTool) continue
              toolAffinityStats.set(cleanTool, {
                invocations: Math.max(0, Number(row.record.invocations) || 0),
                successes: Math.max(0, Number(row.record.successes) || 0),
                errors: Math.max(0, Number(row.record.errors) || 0),
                totalDurationMs: Math.max(0, Number(row.record.totalDurationMs) || 0),
                lastUsedAt:
                  typeof row.record.lastUsedAt === 'string' ? row.record.lastUsedAt : new Date().toISOString(),
              })
            }
          }
          if (Array.isArray(parsed.affinity.transitions)) {
            for (const tr of parsed.affinity.transitions.slice(0, MAX_TRACKED_TOOLS)) {
              if (!tr || typeof tr.from !== 'string' || !Array.isArray(tr.next)) continue
              const cleanFrom = tr.from.trim()
              if (!cleanFrom) continue
              let nextMap = toolTransitions.get(cleanFrom)
              if (!nextMap) {
                nextMap = new Map<string, number>()
                toolTransitions.set(cleanFrom, nextMap)
              }
              for (const edge of tr.next.slice(0, 12)) {
                if (!edge || typeof edge.to !== 'string' || typeof edge.count !== 'number') continue
                const cleanTo = edge.to.trim()
                if (!cleanTo || nextMap.has(cleanTo)) continue
                nextMap.set(cleanTo, Math.max(1, Math.floor(edge.count)))
              }
            }
          }
        }
        gatewayPersistenceLastLoadedAt = new Date().toISOString()
      }
    } catch {
      // Ignore corrupt disk cache; fresh snapshot will overwrite on next mutation
    }
  }
  await flushGatewayStatePersist()
  return getGatewayPersistenceStatus()
}

export function getGatewayPersistenceStatus(): GatewayPersistenceStatus {
  pruneExpiredIdempotencyEntries()
  const fileName = gatewayPersistenceFilePath
    ? gatewayPersistenceFilePath.split(/[\\/]/).pop() ?? 'gateway-state.json'
    : null
  return {
    enabled: Boolean(gatewayPersistenceFilePath),
    fileName,
    lastSavedAt: gatewayPersistenceLastSavedAt,
    lastLoadedAt: gatewayPersistenceLastLoadedAt,
    persistedSessions: sessionScratchpads.size,
    persistedHistoryEntries: gatewayExecutionHistory.length,
    persistedIdempotencyKeys: dispatchIdempotencyCache.size,
    persistedAffinityTools: toolAffinityStats.size,
    saveErrors: gatewayPersistenceSaveErrors,
  }
}

export type GatewayMetricKey = keyof GatewayTelemetryCounters

export function recordGatewayMetric(metric: GatewayMetricKey, delta = 1): void {
  if (!Number.isFinite(delta) || delta <= 0) return
  gatewayTelemetry[metric] += delta
  gatewayTelemetry.lastActivityAt = new Date().toISOString()
}

export function getGatewayExecutionTelemetry(): GatewayExecutionTelemetry {
  return {
    ...gatewayTelemetry,
    persistence: getGatewayPersistenceStatus(),
  }
}

interface ToolAffinityRecord {
  invocations: number
  successes: number
  errors: number
  totalDurationMs: number
  lastUsedAt: string
}

const MAX_TRACKED_TOOLS = 200
const MAX_TRACKED_SESSIONS_TRANSITION = 128
const toolAffinityStats = new Map<string, ToolAffinityRecord>()
const toolTransitions = new Map<string, Map<string, number>>()
const lastToolBySession = new Map<string, string>()

export function recordToolInvocationTelemetry(
  toolName: string,
  ok: boolean,
  durationMs: number,
  sessionId?: string,
): void {
  const cleanTool = toolName.trim()
  if (!cleanTool) return
  if (!toolAffinityStats.has(cleanTool) && toolAffinityStats.size >= MAX_TRACKED_TOOLS) {
    const oldestKey = toolAffinityStats.keys().next().value
    if (oldestKey) toolAffinityStats.delete(oldestKey)
  }
  const existing = toolAffinityStats.get(cleanTool) ?? {
    invocations: 0,
    successes: 0,
    errors: 0,
    totalDurationMs: 0,
    lastUsedAt: new Date().toISOString(),
  }
  existing.invocations += 1
  if (ok) existing.successes += 1
  else existing.errors += 1
  existing.totalDurationMs += Math.max(0, durationMs)
  existing.lastUsedAt = new Date().toISOString()
  toolAffinityStats.set(cleanTool, existing)

  const cleanSession = (sessionId || 'default').trim().slice(0, 80)
  const prevTool = lastToolBySession.get(cleanSession)
  if (prevTool && prevTool !== cleanTool) {
    let nextMap = toolTransitions.get(prevTool)
    if (!nextMap) {
      if (toolTransitions.size >= MAX_TRACKED_TOOLS) {
        const firstKey = toolTransitions.keys().next().value
        if (firstKey) toolTransitions.delete(firstKey)
      }
      nextMap = new Map<string, number>()
      toolTransitions.set(prevTool, nextMap)
    }
    nextMap.set(cleanTool, (nextMap.get(cleanTool) ?? 0) + 1)
  }
  if (!lastToolBySession.has(cleanSession) && lastToolBySession.size >= MAX_TRACKED_SESSIONS_TRANSITION) {
    const firstSess = lastToolBySession.keys().next().value
    if (firstSess) lastToolBySession.delete(firstSess)
  }
  lastToolBySession.set(cleanSession, cleanTool)
  scheduleGatewayStatePersist()
}

export interface GatewayToolAffinityEntry {
  tool: string
  invocations: number
  successes: number
  errors: number
  successRatePct: number
  avgDurationMs: number
  lastUsedAt: string
}

export interface GatewayToolAffinitySummary {
  trackedToolsCount: number
  topTools: GatewayToolAffinityEntry[]
  degradedTools: GatewayToolAffinityEntry[]
  coOccurrences: Record<string, Array<{ nextTool: string; count: number }>>
}

export function getRecommendedFollowUpTools(
  toolName: string,
  limit = 3,
): Array<{ nextTool: string; count: number }> {
  const map = toolTransitions.get(toolName.trim())
  if (!map || map.size === 0) return []
  return Array.from(map.entries())
    .sort((a, b) => b[1] - a[1])
    .slice(0, Math.max(1, limit))
    .map(([nextTool, count]) => ({ nextTool, count }))
}

export function getGatewayToolAffinitySummary(limit = 10): GatewayToolAffinitySummary {
  const allEntries: GatewayToolAffinityEntry[] = Array.from(toolAffinityStats.entries()).map(([tool, rec]) => ({
    tool,
    invocations: rec.invocations,
    successes: rec.successes,
    errors: rec.errors,
    successRatePct: rec.invocations > 0 ? Math.round((rec.successes / rec.invocations) * 1000) / 10 : 100,
    avgDurationMs: rec.invocations > 0 ? Math.round(rec.totalDurationMs / rec.invocations) : 0,
    lastUsedAt: rec.lastUsedAt,
  }))

  const topTools = [...allEntries]
    .sort((a, b) => b.invocations - a.invocations || b.successRatePct - a.successRatePct)
    .slice(0, Math.max(1, limit))

  const degradedTools = allEntries
    .filter((entry) => entry.invocations >= 2 && entry.successRatePct <= 75)
    .sort((a, b) => a.successRatePct - b.successRatePct || b.errors - a.errors)
    .slice(0, Math.max(1, limit))

  const coOccurrences: Record<string, Array<{ nextTool: string; count: number }>> = {}
  for (const item of topTools) {
    const nexts = getRecommendedFollowUpTools(item.tool, 3)
    if (nexts.length > 0) {
      coOccurrences[item.tool] = nexts
    }
  }
  return {
    trackedToolsCount: toolAffinityStats.size,
    topTools,
    degradedTools,
    coOccurrences,
  }
}

export function resetGatewayToolAffinity(): { clearedTools: number; clearedTransitions: number } {
  const clearedTools = toolAffinityStats.size
  const clearedTransitions = toolTransitions.size
  toolAffinityStats.clear()
  toolTransitions.clear()
  lastToolBySession.clear()
  scheduleGatewayStatePersist()
  return { clearedTools, clearedTransitions }
}

export function getCodeModeScratchpadStats(): {
  activeSessions: number
  totalStoredKeys: number
  totalStoredBytes: number
} {
  let totalStoredKeys = 0
  let totalStoredBytes = 0
  for (const b of sessionScratchpads.values()) {
    totalStoredKeys += b.entries.size
    totalStoredBytes += b.totalBytes
  }
  return {
    activeSessions: sessionScratchpads.size,
    totalStoredKeys,
    totalStoredBytes,
  }
}

export interface ScratchpadEntryPreview {
  key: string
  bytes: number
  updatedAt: string
  valuePreview: string
}

export interface ScratchpadSessionSummary {
  sessionId: string
  keyCount: number
  totalBytes: number
  updatedAt: string
  keys: ScratchpadEntryPreview[]
  snapshots: Array<{ name: string; createdAt: string; keyCount: number; totalBytes: number }>
}

export function listCodeModeScratchpadSessions(extraSecrets: string[] = []): ScratchpadSessionSummary[] {
  const out: ScratchpadSessionSummary[] = []
  for (const [sessionId, bucket] of sessionScratchpads.entries()) {
    const keys: ScratchpadEntryPreview[] = []
    for (const [key, entry] of bucket.entries.entries()) {
      const raw = JSON.stringify(entry.value) ?? 'null'
      keys.push({
        key,
        bytes: entry.bytes,
        updatedAt: entry.updatedAt,
        valuePreview: redactText(raw.slice(0, 260), extraSecrets),
      })
    }
    out.push({
      sessionId,
      keyCount: bucket.entries.size,
      totalBytes: bucket.totalBytes,
      updatedAt: new Date(bucket.updatedAt).toISOString(),
      keys,
      snapshots: Array.from(bucket.snapshots.values()).map((snap) => ({
        name: snap.name,
        createdAt: snap.createdAt,
        keyCount: snap.keyCount,
        totalBytes: snap.totalBytes,
      })),
    })
  }
  return out.sort((a, b) => b.updatedAt.localeCompare(a.updatedAt))
}

export function getCodeModeScratchpadSession(
  sessionId: string,
  extraSecrets: string[] = [],
): {
  sessionId: string
  keyCount: number
  totalBytes: number
  updatedAt: string
  entries: Array<{ key: string; bytes: number; updatedAt: string; value: unknown }>
} | null {
  const cleanSession = (sessionId || '').trim().slice(0, 80)
  const bucket = sessionScratchpads.get(cleanSession)
  if (!bucket) return null
  const entries = Array.from(bucket.entries.entries()).map(([key, entry]) => ({
    key,
    bytes: entry.bytes,
    updatedAt: entry.updatedAt,
    value: redactMessage(safeCloneJson(entry.value, 8_000), extraSecrets),
  }))
  return {
    sessionId: cleanSession,
    keyCount: bucket.entries.size,
    totalBytes: bucket.totalBytes,
    updatedAt: new Date(bucket.updatedAt).toISOString(),
    entries,
  }
}

export function clearCodeModeScratchpadSession(sessionId: string): {
  cleared: boolean
  sessionId: string
  removedKeys: number
  freedBytes: number
} {
  const cleanSession = (sessionId || '').trim().slice(0, 80)
  const bucket = sessionScratchpads.get(cleanSession)
  if (!bucket) {
    return { cleared: false, sessionId: cleanSession, removedKeys: 0, freedBytes: 0 }
  }
  const removedKeys = bucket.entries.size
  const freedBytes = bucket.totalBytes
  sessionScratchpads.delete(cleanSession)
  scheduleGatewayStatePersist()
  return { cleared: true, sessionId: cleanSession, removedKeys, freedBytes }
}

export interface StructuralDiffEntry {
  path: string
  kind: 'added' | 'removed' | 'modified'
  before?: unknown
  after?: unknown
}

export interface StructuralJsonDiffReport {
  changed: boolean
  addedCount: number
  removedCount: number
  modifiedCount: number
  unchangedCount: number
  truncated: boolean
  entries: StructuralDiffEntry[]
}

export function computeStructuralJsonDiff(
  before: unknown,
  after: unknown,
  maxEntries = 80,
): StructuralJsonDiffReport {
  const entries: StructuralDiffEntry[] = []
  let addedCount = 0
  let removedCount = 0
  let modifiedCount = 0
  let unchangedCount = 0
  let truncated = false
  const MAX_DEPTH = 8

  const pushEntry = (entry: StructuralDiffEntry) => {
    if (entry.kind === 'added') addedCount += 1
    else if (entry.kind === 'removed') removedCount += 1
    else modifiedCount += 1
    if (entries.length < maxEntries) {
      entries.push(entry)
    } else {
      truncated = true
    }
  }

  const walk = (a: unknown, b: unknown, path: string, depth: number) => {
    if (Object.is(a, b)) {
      unchangedCount += 1
      return
    }
    const aObj = a !== null && typeof a === 'object'
    const bObj = b !== null && typeof b === 'object'
    if (!aObj || !bObj || Array.isArray(a) !== Array.isArray(b) || depth >= MAX_DEPTH) {
      if (JSON.stringify(a) === JSON.stringify(b)) {
        unchangedCount += 1
        return
      }
      pushEntry({
        path: path || '$',
        kind: 'modified',
        before: safeCloneJson(a, 500),
        after: safeCloneJson(b, 500),
      })
      return
    }
    if (Array.isArray(a) && Array.isArray(b)) {
      const len = Math.max(a.length, b.length)
      for (let i = 0; i < len; i++) {
        const nextPath = path ? `${path}[${i}]` : `[${i}]`
        if (i >= a.length) {
          pushEntry({ path: nextPath, kind: 'added', after: safeCloneJson(b[i], 500) })
        } else if (i >= b.length) {
          pushEntry({ path: nextPath, kind: 'removed', before: safeCloneJson(a[i], 500) })
        } else {
          walk(a[i], b[i], nextPath, depth + 1)
        }
      }
      return
    }
    const recA = a as Record<string, unknown>
    const recB = b as Record<string, unknown>
    const keys = Array.from(new Set([...Object.keys(recA), ...Object.keys(recB)])).sort()
    for (const key of keys) {
      const nextPath = path ? `${path}.${key}` : key
      const hasA = Object.prototype.hasOwnProperty.call(recA, key)
      const hasB = Object.prototype.hasOwnProperty.call(recB, key)
      if (!hasA && hasB) {
        pushEntry({ path: nextPath, kind: 'added', after: safeCloneJson(recB[key], 500) })
      } else if (hasA && !hasB) {
        pushEntry({ path: nextPath, kind: 'removed', before: safeCloneJson(recA[key], 500) })
      } else {
        walk(recA[key], recB[key], nextPath, depth + 1)
      }
    }
  }

  walk(before, after, '', 0)
  return {
    changed: addedCount + removedCount + modifiedCount > 0,
    addedCount,
    removedCount,
    modifiedCount,
    unchangedCount,
    truncated,
    entries,
  }
}

function tryParseJson(text: string): unknown {
  const trimmed = text.trim()
  if (!trimmed || (trimmed[0] !== '{' && trimmed[0] !== '[')) return null
  try {
    return JSON.parse(trimmed)
  } catch {
    return null
  }
}

function formatLogArg(val: unknown): string {
  if (typeof val === 'string') return val
  try {
    return JSON.stringify(val)
  } catch {
    return String(val)
  }
}

function safeCloneJson(value: unknown, maxChars: number): unknown {
  if (value === undefined) return null
  try {
    const serialized = JSON.stringify(value)
    if (serialized === undefined) return String(value)
    if (serialized.length <= maxChars) return JSON.parse(serialized)
    return {
      truncated: true,
      preview: serialized.slice(0, maxChars),
      originalChars: serialized.length,
    }
  } catch {
    return String(value).slice(0, maxChars)
  }
}

function resolveDotPath(root: unknown, dotPath: string): unknown {
  if (!dotPath) return root
  const parts = dotPath.split('.').filter(Boolean)
  let cur: unknown = root
  for (const part of parts) {
    if (cur === null || cur === undefined) return undefined
    if (Array.isArray(cur)) {
      const idx = Number.parseInt(part, 10)
      if (!Number.isFinite(idx) || idx < 0 || idx >= cur.length) return undefined
      cur = cur[idx]
    } else if (typeof cur === 'object') {
      if (part === '__proto__' || part === 'constructor' || part === 'prototype') return undefined
      cur = (cur as Record<string, unknown>)[part]
    } else {
      return undefined
    }
  }
  return cur
}

function setNestedDotPath(target: Record<string, unknown>, dotPath: string, value: unknown): void {
  const parts = dotPath.split('.').filter(Boolean)
  if (parts.length === 0) return
  let cur: Record<string, unknown> = target
  for (let i = 0; i < parts.length; i++) {
    const part = parts[i]!
    if (part === '__proto__' || part === 'constructor' || part === 'prototype') return
    if (i === parts.length - 1) {
      cur[part] = value
      return
    }
    const existing = cur[part]
    if (!existing || typeof existing !== 'object' || Array.isArray(existing)) {
      cur[part] = {}
    }
    cur = cur[part] as Record<string, unknown>
  }
}

/**
 * Projects a step result object down to only the requested dot-paths, cutting
 * JSON tokens returned to the LLM while preserving nested field structure.
 */
export function projectStepOutput(data: unknown, pick?: string[]): unknown {
  if (!pick || pick.length === 0) return data
  if (!data || typeof data !== 'object') return data
  const projected: Record<string, unknown> = {}
  for (const rawPath of pick.slice(0, 20)) {
    const cleanPath = rawPath.trim()
    if (!cleanPath) continue
    const val = resolveDotPath(data, cleanPath)
    if (val !== undefined) {
      setNestedDotPath(projected, cleanPath, val)
    }
  }
  return projected
}

export interface BatchWhenCondition {
  path: string
  equals?: unknown
  notEquals?: unknown
  exists?: boolean
  gt?: number
  gte?: number
  lt?: number
  lte?: number
  contains?: string
  in?: unknown[]
}

export const BatchWhenConditionSchema = z.object({
  path: z
    .string()
    .min(1)
    .max(120)
    .describe('Reference path into a previous step output or session scratchpad, e.g. "$steps.s1.ok" or "$scratchpad.ctx.count"'),
  equals: z.unknown().optional().describe('Step runs only if resolved value equals this value'),
  notEquals: z.unknown().optional().describe('Step runs only if resolved value does not equal this value'),
  exists: z.boolean().optional().describe('Step runs only if resolved value is non-null/defined (true) or missing (false)'),
  gt: z.number().finite().optional().describe('Step runs only if resolved numeric value is strictly greater than gt'),
  gte: z.number().finite().optional().describe('Step runs only if resolved numeric value is >= gte'),
  lt: z.number().finite().optional().describe('Step runs only if resolved numeric value is strictly less than lt'),
  lte: z.number().finite().optional().describe('Step runs only if resolved numeric value is <= lte'),
  contains: z
    .string()
    .min(1)
    .max(120)
    .optional()
    .describe('Step runs only if resolved string contains substring OR resolved array contains matching element'),
  in: z
    .array(z.unknown())
    .min(1)
    .max(20)
    .optional()
    .describe('Step runs only if resolved value equals at least one item in this set'),
})

function valuesEqual(a: unknown, b: unknown): boolean {
  if (a === b) return true
  try {
    return JSON.stringify(a) === JSON.stringify(b)
  } catch {
    return false
  }
}

/**
 * Resolves a `$scratchpad.<key>[.<dotPath>]` reference against the session's
 * durable zero-token scratchpad bucket. Supports keys containing dots by
 * matching the longest existing key prefix first.
 */
function resolveScratchpadReference(
  sessionId: string | undefined,
  rawRemainder: string,
): { found: boolean; value: unknown } {
  const cleanSession = (sessionId || 'default').trim().slice(0, 80)
  const bucket = sessionScratchpads.get(cleanSession)
  if (!bucket || bucket.entries.size === 0) return { found: false, value: undefined }
  const cleanRem = rawRemainder.trim()
  if (!cleanRem) return { found: false, value: undefined }

  if (bucket.entries.has(cleanRem)) {
    recordGatewayMetric('scratchpadInterpolations', 1)
    return { found: true, value: safeCloneJson(bucket.entries.get(cleanRem)!.value, 32_000) }
  }

  const segments = cleanRem.split('.')
  for (let splitIdx = segments.length - 1; splitIdx >= 1; splitIdx--) {
    const candidateKey = segments.slice(0, splitIdx).join('.')
    if (bucket.entries.has(candidateKey)) {
      const subPath = segments.slice(splitIdx).join('.')
      const resolved = resolveDotPath(bucket.entries.get(candidateKey)!.value, subPath)
      recordGatewayMetric('scratchpadInterpolations', 1)
      return { found: true, value: resolved !== undefined ? safeCloneJson(resolved, 32_000) : null }
    }
  }
  return { found: false, value: undefined }
}

function evaluateConditionAgainstValue(
  cond: BatchWhenCondition,
  label: string,
  resolved: unknown,
  prefix: 'when' | 'assert',
): { matched: boolean; reason: string | null } {
  const isPresent = resolved !== undefined && resolved !== null
  if (typeof cond.exists === 'boolean' && isPresent !== cond.exists) {
    return {
      matched: false,
      reason: `Warunek ${prefix}.exists=${String(cond.exists)} niespełniony dla ${label} (obecny=${String(isPresent)}).`,
    }
  }
  if (cond.equals !== undefined && !valuesEqual(resolved, cond.equals)) {
    return {
      matched: false,
      reason: `Warunek ${prefix}.equals niespełniony dla ${label} (otrzymano=${JSON.stringify(resolved ?? null)}).`,
    }
  }
  if (cond.notEquals !== undefined && valuesEqual(resolved, cond.notEquals)) {
    return {
      matched: false,
      reason: `Warunek ${prefix}.notEquals niespełniony dla ${label} (wartość równa wykluczonej).`,
    }
  }
  const hasNumericOp =
    typeof cond.gt === 'number' ||
    typeof cond.gte === 'number' ||
    typeof cond.lt === 'number' ||
    typeof cond.lte === 'number'
  if (hasNumericOp) {
    const numVal = typeof resolved === 'number' ? resolved : Number.NaN
    if (!Number.isFinite(numVal)) {
      return {
        matched: false,
        reason: `Warunek numeryczny ${prefix} (gt/gte/lt/lte) niespełniony dla ${label}: wartość nie jest liczbą (${JSON.stringify(resolved ?? null)}).`,
      }
    }
    if (typeof cond.gt === 'number' && !(numVal > cond.gt)) {
      return {
        matched: false,
        reason: `Warunek ${prefix}.gt=${cond.gt} niespełniony dla ${label} (otrzymano=${numVal}).`,
      }
    }
    if (typeof cond.gte === 'number' && !(numVal >= cond.gte)) {
      return {
        matched: false,
        reason: `Warunek ${prefix}.gte=${cond.gte} niespełniony dla ${label} (otrzymano=${numVal}).`,
      }
    }
    if (typeof cond.lt === 'number' && !(numVal < cond.lt)) {
      return {
        matched: false,
        reason: `Warunek ${prefix}.lt=${cond.lt} niespełniony dla ${label} (otrzymano=${numVal}).`,
      }
    }
    if (typeof cond.lte === 'number' && !(numVal <= cond.lte)) {
      return {
        matched: false,
        reason: `Warunek ${prefix}.lte=${cond.lte} niespełniony dla ${label} (otrzymano=${numVal}).`,
      }
    }
  }
  if (typeof cond.contains === 'string' && cond.contains.length > 0) {
    const needle = cond.contains
    const matched =
      typeof resolved === 'string'
        ? resolved.includes(needle)
        : Array.isArray(resolved)
          ? resolved.some(
              (item) => valuesEqual(item, needle) || (typeof item === 'string' && item.includes(needle)),
            )
          : false
    if (!matched) {
      return {
        matched: false,
        reason: `Warunek ${prefix}.contains="${needle}" niespełniony dla ${label}.`,
      }
    }
  }
  if (Array.isArray(cond.in) && cond.in.length > 0) {
    const matched = cond.in.some((candidate) => valuesEqual(resolved, candidate))
    if (!matched) {
      return {
        matched: false,
        reason: `Warunek ${prefix}.in niespełniony dla ${label} (otrzymano=${JSON.stringify(resolved ?? null)}).`,
      }
    }
  }
  return { matched: true, reason: null }
}

/**
 * Evaluates a declarative `when` guard against prior `$steps` outputs
 * or cross-turn `$scratchpad.<key>[.<dotPath>]` values.
 * Supports rich operators: exists, equals, notEquals, gt, gte, lt, lte, contains, in.
 */
export function evaluateStepWhenCondition(
  when: BatchWhenCondition | undefined,
  stepOutputs: Map<string, unknown>,
  sessionId?: string,
): { shouldRun: boolean; reason: string | null } {
  if (!when) return { shouldRun: true, reason: null }
  const trimmed = when.path.trim()
  const exactStepMatch = /^\$steps\.([a-zA-Z0-9_-]+)(?:\.([a-zA-Z0-9_.-]+))?$/.exec(trimmed)
  const exactScratchpadMatch = /^\$scratchpad\.([a-zA-Z0-9._:/-]+)$/.exec(trimmed)
  let resolved: unknown = undefined
  if (exactStepMatch) {
    const stepId = exactStepMatch[1]!
    const subPath = exactStepMatch[2] ?? ''
    if (stepOutputs.has(stepId)) {
      resolved = resolveDotPath(stepOutputs.get(stepId), subPath)
    }
  } else if (exactScratchpadMatch) {
    const ref = resolveScratchpadReference(sessionId, exactScratchpadMatch[1]!)
    if (ref.found) resolved = ref.value
  } else {
    resolved = interpolateStepReferences(trimmed, stepOutputs, 0, sessionId)
  }

  const check = evaluateConditionAgainstValue(when, trimmed, resolved, 'when')
  return { shouldRun: check.matched, reason: check.reason }
}

/**
 * Evaluates a declarative post-step `assert` condition against the step's own output
 * (`$output` or `$output.<dotPath>`), prior `$steps.<id>[.<dotPath>]`, or `$scratchpad.<key>`.
 */
export function evaluateStepPostAssertion(
  assertion: BatchWhenCondition | undefined,
  stepOutput: unknown,
  stepOutputs: Map<string, unknown>,
  sessionId?: string,
): { passed: boolean; reason: string | null } {
  if (!assertion) return { passed: true, reason: null }
  recordGatewayMetric('stepAssertionsChecked', 1)
  const trimmed = assertion.path.trim()
  const exactOutputMatch = /^\$output(?:\.([a-zA-Z0-9_.-]+))?$/.exec(trimmed)
  const exactStepMatch = /^\$steps\.([a-zA-Z0-9_-]+)(?:\.([a-zA-Z0-9_.-]+))?$/.exec(trimmed)
  const exactScratchpadMatch = /^\$scratchpad\.([a-zA-Z0-9._:/-]+)$/.exec(trimmed)
  let resolved: unknown = undefined
  if (exactOutputMatch) {
    resolved = resolveDotPath(stepOutput, exactOutputMatch[1] ?? '')
  } else if (exactStepMatch) {
    const stepId = exactStepMatch[1]!
    const subPath = exactStepMatch[2] ?? ''
    if (stepOutputs.has(stepId)) {
      resolved = resolveDotPath(stepOutputs.get(stepId), subPath)
    }
  } else if (exactScratchpadMatch) {
    const ref = resolveScratchpadReference(sessionId, exactScratchpadMatch[1]!)
    if (ref.found) resolved = ref.value
  } else {
    resolved = resolveDotPath(stepOutput, trimmed)
  }

  const check = evaluateConditionAgainstValue(assertion, trimmed, resolved, 'assert')
  return { passed: check.matched, reason: check.reason }
}

/**
 * Wraps a single DAG step invocation in a bounded per-step timeout guard (100..30000ms)
 * without leaking Node.js timer handles.
 */
export async function withStepTimeout<T>(
  promise: Promise<T>,
  timeoutMs?: number,
): Promise<{ timedOut: false; value: T } | { timedOut: true; timeoutMs: number }> {
  if (typeof timeoutMs !== 'number' || !Number.isFinite(timeoutMs)) {
    return { timedOut: false, value: await promise }
  }
  const boundedMs = Math.min(Math.max(Math.floor(timeoutMs), 100), 30_000)
  let timer: NodeJS.Timeout | undefined
  try {
    const raced = await Promise.race([
      promise.then((value) => ({ timedOut: false as const, value })),
      new Promise<{ timedOut: true; timeoutMs: number }>((resolve) => {
        timer = setTimeout(() => resolve({ timedOut: true, timeoutMs: boundedMs }), boundedMs)
      }),
    ])
    return raced
  } finally {
    if (timer) clearTimeout(timer)
  }
}

/**
 * Resolves `$steps.<stepId>.<path>` and cross-turn `$scratchpad.<key>[.<path>]`
 * expressions inside tool/batch arguments.
 * Supports full-value replacement (preserving arrays/numbers/booleans/objects)
 * and inline string interpolation (`"Value: {{$steps.s1.record.value}}"` / `"{{$scratchpad.ctx.id}}"`).
 */
export function interpolateStepReferences(
  value: unknown,
  stepOutputs: Map<string, unknown>,
  depth = 0,
  sessionId?: string,
): unknown {
  if (depth > 8) return value
  if (typeof value === 'string') {
    const trimmed = value.trim()
    const exactStepMatch = /^\$steps\.([a-zA-Z0-9_-]+)(?:\.([a-zA-Z0-9_.-]+))?$/.exec(trimmed)
    if (exactStepMatch) {
      const stepId = exactStepMatch[1]!
      const subPath = exactStepMatch[2] ?? ''
      if (!stepOutputs.has(stepId)) return value
      const resolved = resolveDotPath(stepOutputs.get(stepId), subPath)
      return resolved !== undefined ? resolved : null
    }
    const exactScratchpadMatch = /^\$scratchpad\.([a-zA-Z0-9._:/-]+)$/.exec(trimmed)
    if (exactScratchpadMatch) {
      const ref = resolveScratchpadReference(sessionId, exactScratchpadMatch[1]!)
      if (!ref.found) return value
      return ref.value
    }
    let out = value
    if (out.includes('$steps.')) {
      out = out.replace(/\{\{\$steps\.([a-zA-Z0-9_-]+)(?:\.([a-zA-Z0-9_.-]+))?\}\}/g, (_full, stepId: string, subPath?: string) => {
        if (!stepOutputs.has(stepId)) return ''
        const resolved = resolveDotPath(stepOutputs.get(stepId), subPath ?? '')
        if (resolved === undefined || resolved === null) return ''
        return typeof resolved === 'string' ? resolved : JSON.stringify(resolved)
      })
    }
    if (out.includes('$scratchpad.')) {
      out = out.replace(/\{\{\$scratchpad\.([a-zA-Z0-9._:/-]+)\}\}/g, (_full, rem: string) => {
        const ref = resolveScratchpadReference(sessionId, rem)
        if (!ref.found || ref.value === undefined || ref.value === null) return ''
        return typeof ref.value === 'string' ? ref.value : JSON.stringify(ref.value)
      })
    }
    return out
  }
  if (Array.isArray(value)) {
    return value.map((item) => interpolateStepReferences(item, stepOutputs, depth + 1, sessionId))
  }
  if (value && typeof value === 'object') {
    const out: Record<string, unknown> = {}
    for (const [k, v] of Object.entries(value as Record<string, unknown>)) {
      if (k === '__proto__' || k === 'constructor' || k === 'prototype') continue
      out[k] = interpolateStepReferences(v, stepOutputs, depth + 1, sessionId)
    }
    return out
  }
  return value
}

function referencesPriorStep(value: unknown): boolean {
  if (typeof value === 'string') return value.includes('$steps.') || value.includes('$scratchpad.')
  if (Array.isArray(value)) return value.some(referencesPriorStep)
  if (value && typeof value === 'object') {
    return Object.values(value as Record<string, unknown>).some(referencesPriorStep)
  }
  return false
}

function extractSchemaParams(inputSchema: Record<string, unknown> | null | undefined): {
  requiredParameters: string[]
  allowedProperties: string[]
} {
  if (!inputSchema || typeof inputSchema !== 'object') {
    return { requiredParameters: [], allowedProperties: [] }
  }
  const propsRaw = inputSchema.properties
  const propsObj =
    propsRaw && typeof propsRaw === 'object' && !Array.isArray(propsRaw)
      ? (propsRaw as Record<string, unknown>)
      : {}
  const reqRaw = inputSchema.required
  const requiredParameters = Array.isArray(reqRaw)
    ? reqRaw.filter((k): k is string => {
        if (typeof k !== 'string') return false
        const propDef = propsObj[k]
        if (propDef && typeof propDef === 'object' && !Array.isArray(propDef) && 'default' in propDef) {
          return false
        }
        return true
      })
    : []
  const allowedProperties = Object.keys(propsObj).slice(0, 30)
  return { requiredParameters, allowedProperties }
}

export interface BatchStepRetryConfig {
  maxAttempts?: number
  backoffMs?: number
}

export interface BatchStepFallbackConfig {
  tool: string
  args?: Record<string, unknown>
}

export type BatchStepOnErrorPolicy = 'fail' | 'skip' | 'fallback'

export const BatchStepRetrySchema = z.object({
  maxAttempts: z.number().int().min(1).max(3).optional().default(1).describe('Maximum attempts (1..3) for transient non-policy failures'),
  backoffMs: z.number().int().min(0).max(1_000).optional().default(150).describe('Delay between retry attempts in ms (0..1000)'),
})

export const BatchStepFallbackSchema = z.object({
  tool: z.string().min(1).max(120).describe('Fallback MCP tool invoked when primary step fails and onError="fallback"'),
  args: z.record(z.string(), z.unknown()).optional().default({}),
})

const NON_RETRYABLE_ERROR_PATTERNS: RegExp[] = [
  /APPROVAL_REQUIRED/i,
  /INVALID_TOOL_ARGUMENTS/i,
  /TOKEN_POLICY_DENIED/i,
  /CODE_MODE_POLICY_BLOCKED/i,
  /Polityka bezpieczeństwa/i,
  /zablokowane przez profil/i,
  /Rekurencyjne wywołanie/i,
  /Konflikt dzierżawy/i,
  /Write-path lease conflict/i,
]

export function isNonRetryableToolError(errorText: string): boolean {
  if (!errorText) return false
  return NON_RETRYABLE_ERROR_PATTERNS.some((re) => re.test(errorText))
}

async function sleepBoundedMs(ms: number): Promise<void> {
  const clamped = Math.min(Math.max(Math.floor(ms), 0), 1_000)
  if (clamped <= 0) return
  await new Promise((resolve) => setTimeout(resolve, clamped))
}

const BatchStepSchema = z.object({
  id: z.string().min(1).max(48).regex(/^[a-zA-Z0-9_-]+$/).optional(),
  tool: z.string().min(1).max(120),
  args: z.record(z.string(), z.unknown()).optional().default({}),
  dependsOn: z
    .array(z.string().min(1).max(48).regex(/^[a-zA-Z0-9_-]+$/))
    .max(8)
    .optional()
    .describe('Optional explicit prior step IDs forming a DAG; enables parallel fan-out/fan-in wave scheduling and cycle detection'),
  when: BatchWhenConditionSchema.optional().describe('Optional conditional guard against prior $steps output'),
  pick: z
    .array(z.string().min(1).max(80))
    .max(20)
    .optional()
    .describe('Optional dot-path projection of step output fields to minimize LLM context tokens'),
  retry: BatchStepRetrySchema.optional().describe('Optional bounded retry policy for transient non-policy errors (max 3 attempts)'),
  onError: z
    .enum(['fail', 'skip', 'fallback'])
    .optional()
    .default('fail')
    .describe('Error recovery policy: fail (default), skip (continue DAG), or fallback (invoke fallback tool)'),
  fallback: BatchStepFallbackSchema.optional().describe('Fallback tool to execute when onError="fallback" and primary step fails'),
  timeoutMs: z
    .number()
    .int()
    .min(100)
    .max(30_000)
    .optional()
    .describe('Optional per-step timeout guard in milliseconds (100..30000)'),
  assert: BatchWhenConditionSchema.optional().describe(
    'Optional declarative post-step assertion evaluated against $output.<path>, $steps.<id>.<path>, or $scratchpad.<key>',
  ),
  saveAs: z
    .string()
    .min(1)
    .max(64)
    .regex(/^[a-zA-Z0-9._:/-]+$/)
    .optional()
    .describe('Optional session scratchpad key to store full redacted step output at 0 LLM tokens for later Code Mode / cross-turn reuse'),
})

export function extractStepReferenceIds(value: unknown, depth = 0): string[] {
  if (depth > 8 || value === null || value === undefined) return []
  const refs = new Set<string>()
  const collectString = (text: string) => {
    const regex = /\$steps\.([a-zA-Z0-9_-]+)/g
    let m: RegExpExecArray | null
    while ((m = regex.exec(text)) !== null) {
      if (m[1]) refs.add(m[1])
    }
  }
  if (typeof value === 'string') {
    collectString(value)
    return Array.from(refs)
  }
  if (Array.isArray(value)) {
    for (const item of value) {
      for (const r of extractStepReferenceIds(item, depth + 1)) refs.add(r)
    }
    return Array.from(refs)
  }
  if (typeof value === 'object') {
    for (const val of Object.values(value as Record<string, unknown>)) {
      for (const r of extractStepReferenceIds(val, depth + 1)) refs.add(r)
    }
  }
  return Array.from(refs)
}

export interface DagWaveSchedulableStep {
  id: string
  isReadOnly: boolean
  hasStepRef: boolean
  dependsOn?: string[]
  rawArgs?: unknown
  when?: BatchWhenCondition
  fallback?: { rawArgs?: unknown }
}

export type DagWavePlanResult<T extends DagWaveSchedulableStep> =
  | {
      ok: true
      usedExplicitDag: boolean
      waves: Array<{ wave: number; parallel: boolean; steps: T[] }>
    }
  | {
      ok: false
      error: string
      cycleStepIds?: string[]
    }

/**
 * Computes execution waves for a multi-step DAG pipeline.
 * - When no step specifies `dependsOn`, preserves linear wave grouping (up to 4 consecutive
 *   independent read-only steps per wave) for 100% backward compatibility.
 * - When any step specifies `dependsOn`, validates dependencies, detects cycles via Kahn's
 *   topological wave scheduling, and runs parallel fan-out/fan-in read-only waves (max 4/wave)
 *   while isolating mutating steps into dedicated sequential waves.
 */
export function planDagExecutionWaves<T extends DagWaveSchedulableStep>(
  steps: T[],
  parallelReadOnly = true,
): DagWavePlanResult<T> {
  const hasExplicitDag = steps.some((s) => Array.isArray(s.dependsOn) && s.dependsOn.length > 0)

  if (!hasExplicitDag) {
    const waves: Array<{ wave: number; parallel: boolean; steps: T[] }> = []
    let cursor = 0
    let waveNum = 0
    while (cursor < steps.length) {
      waveNum += 1
      const current = steps[cursor]!
      const slice: T[] = [current]
      if (parallelReadOnly && current.isReadOnly && !current.hasStepRef) {
        let lookahead = cursor + 1
        while (
          lookahead < steps.length &&
          slice.length < 4 &&
          steps[lookahead]!.isReadOnly &&
          !steps[lookahead]!.hasStepRef
        ) {
          slice.push(steps[lookahead]!)
          lookahead += 1
        }
      }
      waves.push({ wave: waveNum, parallel: slice.length > 1, steps: slice })
      cursor += slice.length
    }
    return { ok: true, usedExplicitDag: false, waves }
  }

  const byId = new Map<string, T>()
  for (const s of steps) {
    byId.set(s.id, s)
  }

  const depsById = new Map<string, Set<string>>()
  for (const step of steps) {
    const depSet = new Set<string>()
    for (const rawDep of step.dependsOn ?? []) {
      const depId = rawDep.trim()
      if (!depId) continue
      if (depId === step.id) {
        return {
          ok: false,
          error: `DAG_CYCLE_DETECTED: Krok "${step.id}" nie może zależeć od samego siebie.`,
          cycleStepIds: [step.id],
        }
      }
      if (!byId.has(depId)) {
        return {
          ok: false,
          error: `DAG_UNKNOWN_DEPENDENCY: Krok "${step.id}" zależy od nieistniejącego kroku "${depId}".`,
        }
      }
      depSet.add(depId)
    }

    const implicitRefs = new Set<string>([
      ...extractStepReferenceIds(step.rawArgs),
      ...(step.when ? extractStepReferenceIds(step.when.path) : []),
      ...(step.fallback ? extractStepReferenceIds(step.fallback.rawArgs) : []),
    ])
    for (const refId of implicitRefs) {
      if (refId === step.id) {
        return {
          ok: false,
          error: `DAG_CYCLE_DETECTED: Krok "${step.id}" odwołuje się do samego siebie przez $steps.${refId}.`,
          cycleStepIds: [step.id],
        }
      }
      if (byId.has(refId)) {
        depSet.add(refId)
      }
    }
    depsById.set(step.id, depSet)
  }

  const remaining = new Set<string>(steps.map((s) => s.id))
  const completed = new Set<string>()
  const waves: Array<{ wave: number; parallel: boolean; steps: T[] }> = []
  let waveNum = 0

  while (remaining.size > 0) {
    const ready: T[] = []
    for (const step of steps) {
      if (!remaining.has(step.id)) continue
      const deps = depsById.get(step.id)!
      let allSatisfied = true
      for (const dep of deps) {
        if (!completed.has(dep)) {
          allSatisfied = false
          break
        }
      }
      if (allSatisfied) ready.push(step)
    }

    if (ready.length === 0) {
      const cycleIds = Array.from(remaining)
      return {
        ok: false,
        error: `DAG_CYCLE_DETECTED: Wykryto cykl zależności pomiędzy krokami [${cycleIds.join(', ')}].`,
        cycleStepIds: cycleIds,
      }
    }

    waveNum += 1
    let slice: T[]
    if (parallelReadOnly) {
      const readyReadOnly = ready.filter((s) => s.isReadOnly)
      if (readyReadOnly.length > 0) {
        slice = readyReadOnly.slice(0, 4)
      } else {
        slice = [ready[0]!]
      }
    } else {
      slice = [ready[0]!]
    }

    for (const item of slice) {
      remaining.delete(item.id)
      completed.add(item.id)
    }
    waves.push({ wave: waveNum, parallel: slice.length > 1, steps: slice })
  }

  return { ok: true, usedExplicitDag: true, waves }
}

const AUTO_PARAM_CANDIDATE_KEYS = new Set([
  'key',
  'query',
  'path',
  'prefix',
  'tag',
  'slug',
  'url',
  'task',
  'goal',
  'summary',
  'target',
  'pattern',
])

export interface AutoParameterizedRecipeParam {
  name: string
  description: string
  required: boolean
  defaultValue: string
}

/**
 * Extracts high-signal plain string arguments from promoted history steps into
 * reusable `{{inputs.<param>}}` recipe templates with original values preserved
 * as `defaultValue` so the promoted DAG recipe remains runnable out-of-the-box.
 */
export function autoParameterizeStepsForRecipe<
  T extends { id?: string; tool: string; args?: Record<string, unknown> },
>(
  steps: T[],
  maxParams = 8,
): { steps: T[]; parameters: AutoParameterizedRecipeParam[] } {
  const parameters: AutoParameterizedRecipeParam[] = []
  const usedNames = new Set<string>()
  const valueToParamName = new Map<string, string>()

  const allocParamName = (baseKey: string): string => {
    const cleanBase = baseKey.replace(/[^a-zA-Z0-9_]/g, '_').replace(/^[^a-zA-Z]+/, 'p_') || 'param'
    if (!usedNames.has(cleanBase)) {
      usedNames.add(cleanBase)
      return cleanBase
    }
    let idx = 2
    while (usedNames.has(`${cleanBase}_${idx}`)) {
      idx += 1
    }
    const candidate = `${cleanBase}_${idx}`
    usedNames.add(candidate)
    return candidate
  }

  const nextSteps = steps.map((step, idx) => {
    const rawArgs = step.args
    if (!rawArgs || typeof rawArgs !== 'object' || Array.isArray(rawArgs)) return step
    let mutated = false
    const clonedArgs: Record<string, unknown> = { ...rawArgs }
    for (const [argKey, argVal] of Object.entries(rawArgs)) {
      if (argKey === '__proto__' || argKey === 'constructor' || argKey === 'prototype') continue
      if (!AUTO_PARAM_CANDIDATE_KEYS.has(argKey)) continue
      if (typeof argVal !== 'string') continue
      const trimmed = argVal.trim()
      if (!trimmed || trimmed.length > 240) continue
      if (
        trimmed.includes('{{') ||
        trimmed.includes('$steps.') ||
        trimmed.includes('$scratchpad.')
      ) {
        continue
      }
      const dedupSig = `${argKey}::${trimmed}`
      let paramName = valueToParamName.get(dedupSig)
      if (!paramName) {
        if (parameters.length >= maxParams) continue
        paramName = allocParamName(argKey)
        valueToParamName.set(dedupSig, paramName)
        parameters.push({
          name: paramName,
          description: `Auto-wyekstrahowany parametr "${argKey}" z kroku ${step.id ?? `s${idx + 1}`} (${step.tool})`,
          required: false,
          defaultValue: trimmed,
        })
      }
      clonedArgs[argKey] = `{{inputs.${paramName}}}`
      mutated = true
    }
    return mutated ? { ...step, args: clonedArgs } : step
  })

  return { steps: nextSteps, parameters }
}

export function registerGatewayTools(server: McpServer, deps: GatewayToolsDeps): void {
  const buildCatalogCandidates = (): SemanticCatalogToolCandidate[] => {
    const groupMap = buildGroupLookupMap()
    return deps.listDispatchableCatalog().map((entry) => ({
      name: entry.name,
      group: entry.name.startsWith('bridge_')
        ? 'mcp_bridge'
        : entry.name.startsWith('macro_')
          ? 'optimization_journal'
          : (groupMap.get(entry.name) ?? 'other'),
      source: entry.name.startsWith('bridge_')
        ? 'bridge'
        : entry.name.startsWith('macro_')
          ? 'macro'
          : 'builtin',
      title: entry.title,
      description: entry.description,
      inputSchema: entry.inputSchema,
      annotations: entry.annotations ?? normalizeToolAnnotations(entry.name, null),
    }))
  }

  server.registerTool(
    'tool_dispatch',
    {
      title: 'Dynamically invoke one or a declarative batch of permitted MCP tools',
      description:
        'Progressive Disclosure gateway dispatcher (MCP 2.9). Call tool_dispatch({ tool, args, idempotencyKey? }) for a single tool, OR tool_dispatch({ batch: [{ id: "root", tool: "memory_list", timeoutMs: 5000, assert: { path: "$output.ok", equals: true }, args: {} }, { id: "b1", tool: "workflow_list", dependsOn: ["root"], args: {} }], parallelReadOnly: true, idempotencyKey?, dryRun: false }) to run a self-verifying topological fan-out/fan-in DAG pipeline in 1 turn with cycle detection, per-step timeoutMs guards, declarative post-step assertions ($output.<path>), rich when operators, cross-turn $scratchpad.<key> interpolation, and 15-min idempotency deduplication. Enforces Policy Gate, Approval Gate, Orchestrator write leases, secret redaction, tracing, and Token Policy Ceiling.',
      inputSchema: z.object({
        tool: z.string().min(1).max(120).optional().describe('Exact MCP tool name for single-tool dispatch'),
        args: z
          .record(z.string(), z.unknown())
          .optional()
          .default({})
          .describe('Arguments object matching the target tool schema (supports $scratchpad.<key>[.<path>] interpolation)'),
        batch: z
          .array(BatchStepSchema)
          .min(1)
          .max(12)
          .optional()
          .describe('Optional multi-tool batch pipeline (1..12 steps) supporting "$steps.<id>.<path>", cross-turn "$scratchpad.<key>[.<path>]", conditional "when", "saveAs", and "pick" output projection'),
        parallelReadOnly: z
          .boolean()
          .optional()
          .default(true)
          .describe('When batch is provided, execute independent read-only steps in parallel waves'),
        stopOnError: z
          .boolean()
          .optional()
          .default(true)
          .describe('When batch is provided, abort remaining steps on first tool error or APPROVAL_REQUIRED'),
        idempotencyKey: z
          .string()
          .trim()
          .min(1)
          .max(80)
          .regex(/^[a-zA-Z0-9._:-]+$/)
          .optional()
          .describe('Optional 15-minute deduplication key preventing duplicate side-effect execution on agent retries (ignored in dryRun)'),
        dryRun: z
          .boolean()
          .optional()
          .default(false)
          .describe('Validate tools, required parameters, and parallel wave execution plan without invoking any tool side effects'),
      }),
      annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: false, openWorldHint: true },
    },
    async (args) => {
      const catalogByName = new Map(deps.listDispatchableCatalog().map((e) => [e.name, e]))
      const effectiveSessionId = deps.sessionId ?? 'default'
      const cleanIdempotencyKey = !args.dryRun && args.idempotencyKey ? args.idempotencyKey.trim() : null

      if (cleanIdempotencyKey) {
        const cached = getIdempotencyCachedEntry(effectiveSessionId, cleanIdempotencyKey)
        if (cached) {
          recordGatewayMetric('idempotencyHits', 1)
          const mergedStructured: Record<string, unknown> = {
            ...(cached.structuredContent ?? {}),
            deduplicated: true,
            idempotencyKey: cleanIdempotencyKey,
            cachedFromExecutionId: cached.executionId,
          }
          return {
            isError: cached.isError,
            content: [{ type: 'text' as const, text: JSON.stringify(mergedStructured, null, 2) }],
            structuredContent: mergedStructured,
          }
        }
      }

      const validateDispatchableName = (rawName: string): { ok: true; name: string } | { ok: false; res: ReturnType<typeof fail> } => {
        const targetName = rawName.trim()
        if (RECURSIVE_GATEWAY_TOOLS.has(targetName)) {
          return {
            ok: false,
            res: fail(`Rekurencyjne wywołanie meta-narzędzia bramy "${targetName}" jest zabronione.`),
          }
        }
        if (!deps.isToolDispatchable(targetName)) {
          const candidates = deps.listDispatchableCatalog().map((entry) => entry.name)
          const didYouMean = formatDidYouMeanHint(targetName, candidates, 3)
          const hint = didYouMean
            ? `${didYouMean} Użyj tool_search aby sprawdzić narzędzia dozwolone dla bieżącej sesji i tokenu.`
            : 'Użyj tool_search aby sprawdzić narzędzia dozwolone dla bieżącej sesji i tokenu.'
          return {
            ok: false,
            res: fail(
              `Narzędzie "${targetName}" jest niedostępne lub zablokowane przez profil/politykę tokenu (Token Policy Ceiling).`,
              hint,
            ),
          }
        }
        return { ok: true, name: targetName }
      }

      // Mode B: Multi-tool declarative batch pipeline with $steps piping, when guards, pick projection, and dryRun
      if (Array.isArray(args.batch) && args.batch.length > 0) {
        const startedAt = Date.now()
        const normalizedSteps: Array<{
          id: string
          tool: string
          rawArgs: Record<string, unknown>
          dependsOn?: string[]
          when?: BatchWhenCondition
          pick?: string[]
          retry?: BatchStepRetryConfig
          onError: BatchStepOnErrorPolicy
          fallback?: { tool: string; rawArgs: Record<string, unknown> }
          timeoutMs?: number
          assert?: BatchWhenCondition
          saveAs?: string
          isReadOnly: boolean
          hasStepRef: boolean
        }> = []

        const seenIds = new Set<string>()
        for (let i = 0; i < args.batch.length; i++) {
          const item = args.batch[i]!
          const check = validateDispatchableName(item.tool)
          if (!check.ok) return check.res
          const stepId = item.id ?? `s${i + 1}`
          if (seenIds.has(stepId)) {
            return fail(`Zduplikowany identyfikator kroku batch "${stepId}" w tool_dispatch.`)
          }
          seenIds.add(stepId)
          let normalizedFallback: { tool: string; rawArgs: Record<string, unknown> } | undefined
          if (item.fallback) {
            const fbCheck = validateDispatchableName(item.fallback.tool)
            if (!fbCheck.ok) return fbCheck.res
            normalizedFallback = {
              tool: fbCheck.name,
              rawArgs:
                item.fallback.args && typeof item.fallback.args === 'object' && !Array.isArray(item.fallback.args)
                  ? (item.fallback.args as Record<string, unknown>)
                  : {},
            }
          }
          const onError: BatchStepOnErrorPolicy = item.onError ?? (normalizedFallback ? 'fallback' : 'fail')
          const meta = catalogByName.get(check.name)
          const ann = normalizeToolAnnotations(check.name, meta?.annotations ?? null)
          const safeStepArgs =
            item.args && typeof item.args === 'object' && !Array.isArray(item.args)
              ? (item.args as Record<string, unknown>)
              : {}
          normalizedSteps.push({
            id: stepId,
            tool: check.name,
            rawArgs: safeStepArgs,
            dependsOn: item.dependsOn,
            when: item.when,
            pick: item.pick,
            retry: item.retry,
            onError,
            fallback: normalizedFallback,
            timeoutMs: item.timeoutMs,
            assert: item.assert,
            saveAs: item.saveAs,
            isReadOnly: ann.readOnlyHint,
            hasStepRef:
              referencesPriorStep(safeStepArgs) ||
              Boolean(item.when) ||
              Boolean(normalizedFallback && referencesPriorStep(normalizedFallback.rawArgs)),
          })
        }

        // Pre-compute wave plan (linear or topological DAG when dependsOn is specified)
        const wavePlan = planDagExecutionWaves(normalizedSteps, args.parallelReadOnly !== false)
        if (!wavePlan.ok) {
          return fail(wavePlan.error, 'Sprawdź zależności dependsOn oraz referencje $steps.<id> pod kątem cykli lub literówek.')
        }
        const plannedWaves = wavePlan.waves

        if (args.dryRun) {
          recordGatewayMetric('dryRunPreflights', 1)
          const plan = plannedWaves.flatMap((w) =>
            w.steps.map((s) => {
              const meta = catalogByName.get(s.tool)
              const schemaInfo = extractSchemaParams(meta?.inputSchema)
              const missingRequired = schemaInfo.requiredParameters.filter((reqKey) => {
                const val = s.rawArgs[reqKey]
                return val === undefined || val === null
              })
              return {
                id: s.id,
                tool: s.tool,
                wave: w.wave,
                dependsOn: s.dependsOn ?? [],
                readOnly: s.isReadOnly,
                conditional: Boolean(s.when),
                timeoutMs: s.timeoutMs ?? null,
                hasAssertion: Boolean(s.assert),
                projectedFields: s.pick ?? [],
                maxAttempts: Math.min(Math.max(s.retry?.maxAttempts ?? 1, 1), 3),
                onError: s.onError,
                fallbackTool: s.fallback?.tool ?? null,
                requiredParameters: schemaInfo.requiredParameters,
                missingRequired,
              }
            }),
          )
          return okJson({
            mode: 'batch',
            dryRun: true,
            ok: true,
            usedExplicitDag: wavePlan.usedExplicitDag,
            totalRequested: normalizedSteps.length,
            plannedWaves: plannedWaves.length,
            plan,
          })
        }

        recordGatewayMetric('batchPipelineRuns', 1)
        if (wavePlan.usedExplicitDag) {
          recordGatewayMetric('dagDependencyWaves', plannedWaves.length)
        }
        const stepOutputs = new Map<string, unknown>()
        const stepResults: Array<{
          id: string
          tool: string
          ok: boolean
          skipped?: boolean
          skipReason?: string
          projected?: boolean
          attempts?: number
          fallbackUsed?: boolean
          fallbackTool?: string
          isError: boolean
          durationMs: number
          wave: number
          data: unknown
          errorText?: string
        }> = []

        const extraSecrets = deps.secrets ? await deps.secrets.rawValues().catch(() => []) : []
        const savedScratchpadKeys: string[] = []
        let haltedByError = false
        let executedWaves = 0

        for (const planned of plannedWaves) {
          executedWaves = planned.wave
          const executedWave = await Promise.all(
            planned.steps.map(async (step) => {
              const whenCheck = evaluateStepWhenCondition(step.when, stepOutputs, effectiveSessionId)
              if (!whenCheck.shouldRun) {
                recordGatewayMetric('conditionalStepsSkipped', 1)
                return {
                  step,
                  skipped: true as const,
                  skipReason: whenCheck.reason ?? 'Warunek when niespełniony.',
                  durationMs: 0,
                  attempts: 0,
                  fallbackUsed: false,
                }
              }
              const t0 = Date.now()
              const resolvedArgs = interpolateStepReferences(step.rawArgs, stepOutputs, 0, effectiveSessionId)
              const safeArgs =
                resolvedArgs && typeof resolvedArgs === 'object' && !Array.isArray(resolvedArgs)
                  ? (resolvedArgs as Record<string, unknown>)
                  : {}

              const maxAttempts = Math.min(Math.max(step.retry?.maxAttempts ?? 1, 1), 3)
              const backoffMs = Math.min(Math.max(step.retry?.backoffMs ?? 150, 0), 1_000)
              let attempts = 0
              let timedOut = false
              let outcome!: GatewayDispatchResult
              while (attempts < maxAttempts) {
                attempts += 1
                const timed = await withStepTimeout(deps.invokeGuardedTool(step.tool, safeArgs), step.timeoutMs)
                if (timed.timedOut) {
                  timedOut = true
                  recordGatewayMetric('stepTimeoutsTriggered', 1)
                  const timeoutText = `STEP_TIMEOUT_EXCEEDED: Krok "${step.id}" (${step.tool}) przekroczył limit ${timed.timeoutMs} ms.`
                  outcome = {
                    isError: true,
                    content: [{ type: 'text', text: timeoutText }],
                    text: timeoutText,
                  }
                } else {
                  timedOut = false
                  outcome = timed.value
                }
                if (!outcome.isError) {
                  if (attempts > 1) recordGatewayMetric('retryRecoveries', 1)
                  break
                }
                if (isNonRetryableToolError(outcome.text) || attempts >= maxAttempts) {
                  break
                }
                await sleepBoundedMs(backoffMs)
              }

              let assertionFailedReason: string | undefined
              if (!outcome.isError && step.assert) {
                const candidateOutput = outcome.structuredContent ?? tryParseJson(outcome.text) ?? { text: outcome.text }
                const assertCheck = evaluateStepPostAssertion(
                  step.assert,
                  candidateOutput,
                  stepOutputs,
                  effectiveSessionId,
                )
                if (!assertCheck.passed) {
                  assertionFailedReason = assertCheck.reason ?? 'Asercja kroku niespełniona.'
                  const errMsg = `STEP_ASSERTION_FAILED: Krok "${step.id}" (${step.tool}) — ${assertionFailedReason}`
                  outcome = {
                    isError: true,
                    content: [{ type: 'text', text: errMsg }],
                    text: errMsg,
                  }
                }
              }

              let fallbackUsed = false
              let fallbackTool: string | undefined
              let primaryErrorText: string | undefined
              if (outcome.isError && step.onError === 'fallback' && step.fallback) {
                primaryErrorText = outcome.text.slice(0, 300)
                const fbResolved = interpolateStepReferences(
                  step.fallback.rawArgs,
                  stepOutputs,
                  0,
                  effectiveSessionId,
                )
                const fbSafeArgs =
                  fbResolved && typeof fbResolved === 'object' && !Array.isArray(fbResolved)
                    ? (fbResolved as Record<string, unknown>)
                    : {}
                const fbTimed = await withStepTimeout(
                  deps.invokeGuardedTool(step.fallback.tool, fbSafeArgs),
                  step.timeoutMs,
                )
                const fbOutcome: GatewayDispatchResult = fbTimed.timedOut
                  ? (() => {
                      recordGatewayMetric('stepTimeoutsTriggered', 1)
                      const tMsg = `STEP_TIMEOUT_EXCEEDED: Fallback "${step.fallback!.tool}" kroku "${step.id}" przekroczył limit ${fbTimed.timeoutMs} ms.`
                      return { isError: true, content: [{ type: 'text', text: tMsg }], text: tMsg }
                    })()
                  : fbTimed.value
                fallbackUsed = true
                fallbackTool = step.fallback.tool
                outcome = fbOutcome
                if (!fbOutcome.isError) {
                  recordGatewayMetric('fallbackRecoveries', 1)
                }
              } else if (outcome.isError && step.onError === 'skip') {
                recordGatewayMetric('conditionalStepsSkipped', 1)
                return {
                  step,
                  skipped: true as const,
                  skipReason: `Pominięto krok po błędzie (onError=skip): ${outcome.text.slice(0, 200)}`,
                  durationMs: Math.max(1, Date.now() - t0),
                  attempts,
                  fallbackUsed: false,
                }
              }

              const parsedData = outcome.structuredContent ?? tryParseJson(outcome.text)
              const stepDurationMs = Math.max(1, Date.now() - t0)
              recordToolInvocationTelemetry(
                fallbackUsed && fallbackTool ? fallbackTool : step.tool,
                !outcome.isError,
                stepDurationMs,
                deps.sessionId,
              )
              return {
                step,
                skipped: false as const,
                outcome,
                parsedData,
                durationMs: stepDurationMs,
                attempts,
                timedOut,
                assertionFailedReason,
                fallbackUsed,
                fallbackTool,
                primaryErrorText,
              }
            }),
          )

          for (const entry of executedWave) {
            if (entry.skipped) {
              const skippedVal = { skipped: true, reason: entry.skipReason }
              stepOutputs.set(entry.step.id, skippedVal)
              stepResults.push({
                id: entry.step.id,
                tool: entry.step.tool,
                ok: true,
                skipped: true,
                skipReason: entry.skipReason,
                ...(entry.attempts > 0 ? { attempts: entry.attempts } : {}),
                isError: false,
                durationMs: entry.durationMs,
                wave: planned.wave,
                data: skippedVal,
              })
              continue
            }
            const storedVal = entry.parsedData ?? { text: entry.outcome.text }
            stepOutputs.set(entry.step.id, storedVal)
            let outputData: unknown = storedVal
            if (!entry.outcome.isError && entry.step.pick && entry.step.pick.length > 0) {
              outputData = projectStepOutput(storedVal, entry.step.pick)
              recordGatewayMetric('projectedStepOutputs', 1)
              const beforeLen = JSON.stringify(storedVal)?.length ?? 0
              const afterLen = JSON.stringify(outputData)?.length ?? 0
              if (beforeLen > afterLen) {
                recordGatewayMetric('estimatedProjectionCharsSaved', beforeLen - afterLen)
              }
            }
            const stepRow: (typeof stepResults)[number] & {
              savedToScratchpad?: { key: string; bytes: number }
              savedToScratchpadError?: string
            } = {
              id: entry.step.id,
              tool: entry.step.tool,
              ok: !entry.outcome.isError,
              ...(entry.step.pick && entry.step.pick.length > 0 ? { projected: true } : {}),
              attempts: entry.attempts,
              ...(entry.fallbackUsed ? { fallbackUsed: true, fallbackTool: entry.fallbackTool } : {}),
              isError: entry.outcome.isError,
              durationMs: entry.durationMs,
              wave: planned.wave,
              data: safeCloneJson(outputData, 6_000),
              ...(entry.outcome.isError
                ? { errorText: entry.outcome.text.slice(0, 600) }
                : entry.primaryErrorText
                  ? { errorText: `Odzyskano przez fallback (${entry.fallbackTool}): ${entry.primaryErrorText}` }
                  : {}),
            }
            if (!entry.outcome.isError && entry.step.saveAs) {
              const saved = writeSessionScratchpadValue(effectiveSessionId, entry.step.saveAs, storedVal, extraSecrets)
              if (saved.ok) {
                recordGatewayMetric('scratchpadBridgedSaves', 1)
                savedScratchpadKeys.push(saved.key)
                stepRow.savedToScratchpad = { key: saved.key, bytes: saved.bytes }
              } else {
                stepRow.savedToScratchpadError = saved.error
              }
            }
            stepResults.push(stepRow)
            if (entry.outcome.isError && args.stopOnError !== false) {
              haltedByError = true
            }
          }

          if (haltedByError) break
        }
        const skippedSteps = stepResults.filter((s) => s.skipped).length
        const succeededSteps = stepResults.filter((s) => s.ok && !s.skipped).length
        const failedSteps = stepResults.filter((s) => !s.ok).length
        const durationMs = Math.max(1, Date.now() - startedAt)
        const historyRecord = recordGatewayExecutionHistory(
          {
            sessionId: deps.sessionId ?? 'default',
            mode: 'batch',
            dryRun: false,
            ok: failedSteps === 0,
            durationMs,
            tools: normalizedSteps.map((s) => s.tool),
            callsCount: stepResults.length - skippedSteps,
            skippedSteps,
            savedScratchpadKeys,
            summary: `DAG batch (${succeededSteps}/${normalizedSteps.length} OK, ${skippedSteps} skipped, ${executedWaves} waves)`,
            replayPayload: {
              mode: 'batch',
              steps: args.batch as Array<Record<string, unknown>>,
              parallelReadOnly: args.parallelReadOnly !== false,
              stopOnError: args.stopOnError !== false,
            },
          },
          extraSecrets,
        )
        const batchPayload = {
          mode: 'batch' as const,
          executionId: historyRecord.id,
          ...(cleanIdempotencyKey ? { idempotencyKey: cleanIdempotencyKey, deduplicated: false } : {}),
          ok: failedSteps === 0,
          usedExplicitDag: wavePlan.usedExplicitDag,
          totalRequested: normalizedSteps.length,
          executedSteps: stepResults.length - skippedSteps,
          skippedSteps,
          succeededSteps,
          failedSteps,
          wavesExecuted: executedWaves,
          haltedEarly: haltedByError && stepResults.length < normalizedSteps.length,
          savedScratchpadKeys,
          durationMs,
          steps: stepResults,
        }
        const redacted = redactMessage(batchPayload, extraSecrets) as Record<string, unknown>
        const batchResponse = {
          isError: failedSteps > 0 && args.stopOnError !== false,
          content: [{ type: 'text' as const, text: JSON.stringify(redacted, null, 2) }],
          structuredContent: redacted,
        }
        if (cleanIdempotencyKey) {
          saveIdempotencyCachedEntry(
            {
              sessionId: effectiveSessionId,
              idempotencyKey: cleanIdempotencyKey,
              mode: 'batch',
              executionId: historyRecord.id,
              isError: batchResponse.isError,
              content: batchResponse.content,
              structuredContent: batchResponse.structuredContent,
            },
            extraSecrets,
          )
        }
        return batchResponse
      }

      // Mode A: Single-tool dispatch (100% backward-compatible)
      if (!args.tool || !args.tool.trim()) {
        return fail('Podaj parametr "tool" dla pojedynczego wywołania lub tablicę "batch" dla potoku wielonarzędziowego.')
      }
      const check = validateDispatchableName(args.tool)
      if (!check.ok) return check.res

      const meta = catalogByName.get(check.name)
      const schemaInfo = extractSchemaParams(meta?.inputSchema)

      if (args.dryRun) {
        recordGatewayMetric('dryRunPreflights', 1)
        const ann = normalizeToolAnnotations(check.name, meta?.annotations ?? null)
        const safeArgs =
          args.args && typeof args.args === 'object' && !Array.isArray(args.args)
            ? (args.args as Record<string, unknown>)
            : {}
        const missingRequired = schemaInfo.requiredParameters.filter((k) => safeArgs[k] === undefined || safeArgs[k] === null)
        return okJson({
          mode: 'single',
          dryRun: true,
          ok: missingRequired.length === 0,
          tool: check.name,
          annotations: ann,
          requiredParameters: schemaInfo.requiredParameters,
          allowedProperties: schemaInfo.allowedProperties,
          missingRequired,
        })
      }

      recordGatewayMetric('singleDispatchCalls', 1)
      try {
        const rawSingleArgs =
          args.args && typeof args.args === 'object' && !Array.isArray(args.args)
            ? (args.args as Record<string, unknown>)
            : {}
        const interpolatedSingleArgs = interpolateStepReferences(
          rawSingleArgs,
          new Map<string, unknown>(),
          0,
          effectiveSessionId,
        )
        const safeArgs =
          interpolatedSingleArgs && typeof interpolatedSingleArgs === 'object' && !Array.isArray(interpolatedSingleArgs)
            ? (interpolatedSingleArgs as Record<string, unknown>)
            : {}
        const singleT0 = Date.now()
        const result = await deps.invokeGuardedTool(check.name, safeArgs)
        const singleDur = Math.max(1, Date.now() - singleT0)
        recordToolInvocationTelemetry(check.name, !result.isError, singleDur, deps.sessionId)
        const singleExtraSecrets = deps.secrets ? await deps.secrets.rawValues().catch(() => []) : []
        const singleHist = recordGatewayExecutionHistory(
          {
            sessionId: effectiveSessionId,
            mode: 'single',
            dryRun: false,
            ok: !result.isError,
            durationMs: singleDur,
            tools: [check.name],
            callsCount: 1,
            skippedSteps: 0,
            savedScratchpadKeys: [],
            summary: `Single dispatch: ${check.name} (${result.isError ? 'error' : 'ok'})`,
            replayPayload: {
              mode: 'single',
              tool: check.name,
              args: safeArgs,
            },
          },
          singleExtraSecrets,
        )
        const parsedStructured =
          result.structuredContent ??
          (() => {
            const p = tryParseJson(result.text)
            return p && typeof p === 'object' && !Array.isArray(p) ? (p as Record<string, unknown>) : undefined
          })()
        const enrichedStructured =
          result.isError && (!parsedStructured || !('recovery' in parsedStructured))
            ? {
                ...(parsedStructured ?? { ok: false, error: result.text.slice(0, 600) }),
                recovery: {
                  tool: check.name,
                  requiredParameters: schemaInfo.requiredParameters,
                  allowedProperties: schemaInfo.allowedProperties,
                  suggestedNextTool: 'tool_search',
                },
              }
            : parsedStructured
        const finalStructured = enrichedStructured
          ? {
              ...enrichedStructured,
              ...(cleanIdempotencyKey ? { idempotencyKey: cleanIdempotencyKey, deduplicated: false } : {}),
            }
          : cleanIdempotencyKey
            ? { ok: !result.isError, text: result.text, idempotencyKey: cleanIdempotencyKey, deduplicated: false }
            : undefined
        const singleResponse = {
          isError: result.isError,
          content: result.content.length > 0 ? result.content : [{ type: 'text' as const, text: result.text || '{}' }],
          ...(finalStructured ? { structuredContent: finalStructured } : {}),
        }
        if (cleanIdempotencyKey) {
          saveIdempotencyCachedEntry(
            {
              sessionId: effectiveSessionId,
              idempotencyKey: cleanIdempotencyKey,
              mode: 'single',
              executionId: singleHist.id,
              isError: singleResponse.isError,
              content: singleResponse.content,
              structuredContent: singleResponse.structuredContent,
            },
            singleExtraSecrets,
          )
        }
        return singleResponse
      } catch (error) {
        return fail(describeError(error))
      }
    },
  )

  server.registerTool(
    'code_mode_exec',
    {
      title: 'Execute multi-step MCP logic inside a Zero-I/O JS Code Mode sandbox',
      description:
        'Anthropic/Cloudflare Code Mode 2.9: run an async JavaScript snippet inside an isolated Zero-I/O V8 node:vm sandbox with injected mcp.call(tool, args), mcp.validate(tool, args), mcp.plan(steps, { parallelReadOnly }), mcp.history(limit?), mcp.parallel(calls, { concurrency }), mcp.map(items, fn, { concurrency }), mcp.retry(fn, { maxAttempts, backoffMs }), mcp.batch(steps, opts) [with dependsOn, timeoutMs, assert], mcp.diff(before, after), mcp.pick(obj, paths), mcp.budget(), mcp.search(query, opts), mcp.schema(tool), mcp.memo(key, fn), mcp.recipe(slug, inputs, opts), mcp.assert(cond, msg), and durable cross-restart mcp.scratchpad.{get,set,list,keys,delete,clear,promote,snapshot,listSnapshots,diffSnapshot,restore}. Self-verify steps with assert & timeoutMs, inspect recent session runs via mcp.history(), and chain calls at 0 LLM tokens.',
      inputSchema: z.object({
        code: z
          .string()
          .min(1)
          .max(24_000)
          .describe(
            'Async JS function body supporting await and return. Exposes mcp.call, mcp.validate, mcp.plan, mcp.history, mcp.parallel, mcp.map, mcp.retry, mcp.batch (with dependsOn/timeoutMs/assert), mcp.diff, mcp.pick, mcp.budget, mcp.search, mcp.schema, mcp.memo, mcp.recipe, mcp.assert, and mcp.scratchpad (with promote, snapshot, listSnapshots, diffSnapshot, restore).',
          ),
        timeoutMs: z.number().int().min(100).max(15_000).optional().default(8_000),
        maxCalls: z.number().int().min(1).max(20).optional().default(12),
      }),
      annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: false, openWorldHint: true },
    },
    async (args) => executeCodeModeSandbox(deps, args),
  )
}

export async function executeCodeModeSandbox(
  deps: GatewayToolsDeps,
  args: { code: string; timeoutMs?: number; maxCalls?: number },
): Promise<{
  isError?: boolean
  content: Array<{ type: 'text'; text: string }>
  structuredContent?: Record<string, unknown>
}> {
  const startedAt = Date.now()
  const code = args.code
  for (const rule of FORBIDDEN_CODE_PATTERNS) {
    if (rule.re.test(code)) {
      return fail(
        `CODE_MODE_POLICY_BLOCKED: Niedozwolony identyfikator "${rule.label}" w skrypcie Code Mode.`,
        'Piaskownica Code Mode jest ściśle Zero-I/O i udostępnia wyłącznie mcp.call(), mcp.parallel(), mcp.search(), mcp.schema(), mcp.memo(), mcp.recipe(), mcp.assert(), mcp.scratchpad oraz standardowe API ECMAScript.',
      )
    }
  }

  recordGatewayMetric('codeModeRuns', 1)
  const timeoutMs = Math.min(Math.max(args.timeoutMs ?? 8_000, 100), 15_000)
  const maxCalls = Math.min(Math.max(args.maxCalls ?? 12, 1), 20)
  const deadline = startedAt + timeoutMs
  const extraSecrets = deps.secrets ? await deps.secrets.rawValues().catch(() => []) : []
  const scratchpadBucket = getOrCreateSessionScratchpad(deps.sessionId ?? 'default')

  const buildCatalogCandidates = (): SemanticCatalogToolCandidate[] => {
    const groupMap = buildGroupLookupMap()
    return deps.listDispatchableCatalog().map((entry) => ({
      name: entry.name,
      group: entry.name.startsWith('bridge_')
        ? 'mcp_bridge'
        : entry.name.startsWith('macro_')
          ? 'optimization_journal'
          : (groupMap.get(entry.name) ?? 'other'),
      source: entry.name.startsWith('bridge_')
        ? 'bridge'
        : entry.name.startsWith('macro_')
          ? 'macro'
          : 'builtin',
      title: entry.title,
      description: entry.description,
      inputSchema: entry.inputSchema,
      annotations: entry.annotations ?? normalizeToolAnnotations(entry.name, null),
    }))
  }

  const logs: string[] = []
  const calls: Array<{ index: number; tool: string; durationMs: number; isError: boolean }> = []
  let aborted = false

  const pushLog = (level: string, items: unknown[]) => {
    if (logs.length >= 50) return
    const line = items.map(formatLogArg).join(' ')
    const safeLine = redactText(line, extraSecrets).slice(0, 500)
    logs.push(level === 'log' ? safeLine : `[${level}] ${safeLine}`)
  }

  const executeSingleMcpCall = async (toolName: unknown, toolArgs?: unknown) => {
    if (aborted || Date.now() > deadline) {
      throw new Error(`CODE_MODE_TIMEOUT: Przekroczono limit czasu wykonania (${timeoutMs} ms).`)
    }
    if (typeof toolName !== 'string' || !toolName.trim()) {
      throw new Error('mcp.call wymaga niepustej nazwy narzędzia (string).')
    }
    const cleanName = toolName.trim()
    if (RECURSIVE_GATEWAY_TOOLS.has(cleanName)) {
      throw new Error(`Rekurencyjne wywołanie "${cleanName}" z poziomu Code Mode jest zabronione.`)
    }
    if (calls.length >= maxCalls) {
      throw new Error(`CODE_MODE_MAX_CALLS: Osiągnięto limit ${maxCalls} wywołań mcp.call w jednej sesji Code Mode.`)
    }
    if (!deps.isToolDispatchable(cleanName)) {
      throw new Error(
        `TOKEN_POLICY_DENIED: Narzędzie "${cleanName}" jest zablokowane przez profil lub politykę tokenu (Token Policy Ceiling).`,
      )
    }
    const reservedIndex = calls.length + 1
    const callRecord = {
      index: reservedIndex,
      tool: cleanName,
      durationMs: 0,
      isError: false,
    }
    calls.push(callRecord)

    const safeArgs =
      toolArgs && typeof toolArgs === 'object' && !Array.isArray(toolArgs)
        ? (toolArgs as Record<string, unknown>)
        : {}
    const callStart = Date.now()
    const outcome = await deps.invokeGuardedTool(cleanName, safeArgs)
    callRecord.durationMs = Math.max(1, Date.now() - callStart)
    callRecord.isError = outcome.isError
    recordToolInvocationTelemetry(cleanName, !outcome.isError, callRecord.durationMs, deps.sessionId)

    const redactedText = redactText(outcome.text, extraSecrets)
    return {
      ok: !outcome.isError,
      isError: outcome.isError,
      data: outcome.structuredContent
        ? redactMessage(outcome.structuredContent, extraSecrets)
        : tryParseJson(redactedText),
      text: redactedText,
    }
  }

  const scratchpadApi = Object.freeze({
    get: (key: unknown) => {
      if (typeof key !== 'string' || !key.trim()) return null
      const found = scratchpadBucket.entries.get(key.trim())
      if (!found) return null
      return safeCloneJson(found.value, 32_000)
    },
    set: (key: unknown, value: unknown) => {
      if (typeof key !== 'string') {
        throw new Error('mcp.scratchpad.set wymaga klucza alfanumerycznego (1..64 znaki).')
      }
      const saved = writeSessionScratchpadValue(deps.sessionId ?? 'default', key, value, extraSecrets)
      if (!saved.ok) {
        throw new Error(saved.error)
      }
      return saved
    },
    keys: () => Array.from(scratchpadBucket.entries.keys()),
    list: () => {
      return Array.from(scratchpadBucket.entries.entries()).map(([k, entry]) => ({
        key: k,
        bytes: entry.bytes,
        updatedAt: entry.updatedAt,
      }))
    },
    delete: (key: unknown) => {
      if (typeof key !== 'string' || !key.trim()) return false
      const cleanKey = key.trim()
      const existing = scratchpadBucket.entries.get(cleanKey)
      if (!existing) return false
      scratchpadBucket.totalBytes = Math.max(0, scratchpadBucket.totalBytes - existing.bytes)
      scratchpadBucket.entries.delete(cleanKey)
      scheduleGatewayStatePersist()
      return true
    },
    clear: () => {
      const cleared = scratchpadBucket.entries.size
      scratchpadBucket.entries.clear()
      scratchpadBucket.totalBytes = 0
      scheduleGatewayStatePersist()
      return { cleared }
    },
    promote: async (
      key: unknown,
      opts?: { memoryKey?: unknown; tags?: unknown },
    ) => {
      if (typeof key !== 'string' || !key.trim()) {
        throw new Error('mcp.scratchpad.promote wymaga niepustego klucza scratchpada (string).')
      }
      const cleanKey = key.trim()
      const found = scratchpadBucket.entries.get(cleanKey)
      if (!found) {
        throw new Error(`Brak klucza "${cleanKey}" w scratchpadzie bieżącej sesji.`)
      }
      const targetMemoryKey =
        typeof opts?.memoryKey === 'string' && opts.memoryKey.trim().length > 0
          ? opts.memoryKey.trim().slice(0, 120)
          : `scratchpad/${cleanKey.replace(/[^a-zA-Z0-9._/-]/g, '_')}`
      const rawTags = Array.isArray(opts?.tags)
        ? opts.tags.filter((t): t is string => typeof t === 'string' && t.trim().length > 0).map((t) => t.trim().slice(0, 40))
        : []
      const tags = Array.from(new Set(['scratchpad-promoted', ...rawTags])).slice(0, 10)
      const valueText =
        typeof found.value === 'string' ? found.value : JSON.stringify(found.value, null, 2)
      const outcome = await executeSingleMcpCall('memory_set', {
        key: targetMemoryKey,
        value: valueText.slice(0, 30_000),
        tags,
      })
      if (outcome.ok) {
        recordGatewayMetric('scratchpadPromotions', 1)
      }
      return {
        ok: outcome.ok,
        sourceKey: cleanKey,
        memoryKey: targetMemoryKey,
        tags,
        bytes: found.bytes,
        result: outcome.data ?? outcome.text,
      }
    },
    snapshot: (name: unknown) => {
      if (typeof name !== 'string' || !name.trim()) {
        throw new Error('mcp.scratchpad.snapshot wymaga nazwy checkpointu (1..48 znaków).')
      }
      const res = createSessionScratchpadSnapshot(deps.sessionId ?? 'default', name, extraSecrets)
      if (!res.ok) throw new Error(res.error)
      return res
    },
    listSnapshots: () => listSessionScratchpadSnapshots(deps.sessionId ?? 'default'),
    diffSnapshot: (name: unknown) => {
      if (typeof name !== 'string' || !name.trim()) {
        throw new Error('mcp.scratchpad.diffSnapshot wymaga nazwy checkpointu.')
      }
      const res = diffSessionScratchpadSnapshot(deps.sessionId ?? 'default', name, extraSecrets)
      if (!res.ok) throw new Error(res.error)
      recordGatewayMetric('codeModeDiffOps', 1)
      return res
    },
    restore: (name: unknown) => {
      if (typeof name !== 'string' || !name.trim()) {
        throw new Error('mcp.scratchpad.restore wymaga nazwy checkpointu.')
      }
      const res = restoreSessionScratchpadSnapshot(deps.sessionId ?? 'default', name, extraSecrets)
      if (!res.ok) throw new Error(res.error)
      return res
    },
  })

  const mcpBridge = Object.freeze({
    call: executeSingleMcpCall,
    parallel: async (items: unknown, opts?: { concurrency?: number }) => {
      if (!Array.isArray(items)) {
        throw new Error('mcp.parallel oczekuje tablicy obiektów [{ tool, args }].')
      }
      if (items.length === 0) return []
      if (items.length > maxCalls) {
        throw new Error(`mcp.parallel otrzymało ${items.length} zadań, co przekracza maxCalls (${maxCalls}).`)
      }
      const concurrency = Math.min(Math.max(Math.floor(Number(opts?.concurrency) || 4), 1), 6)
      const results: unknown[] = new Array(items.length)
      let nextIdx = 0

      const worker = async () => {
        while (nextIdx < items.length) {
          if (aborted || Date.now() > deadline) {
            throw new Error(`CODE_MODE_TIMEOUT: Przekroczono limit czasu wykonania (${timeoutMs} ms).`)
          }
          const currentIdx = nextIdx
          nextIdx += 1
          const spec = items[currentIdx]
          if (!spec || typeof spec !== 'object') {
            throw new Error(`Element mcp.parallel[${currentIdx}] musi być obiektem { tool, args }.`)
          }
          const obj = spec as { tool?: unknown; args?: unknown }
          results[currentIdx] = await executeSingleMcpCall(obj.tool, obj.args)
        }
      }

      const workers = Array.from({ length: Math.min(concurrency, items.length) }, () => worker())
      await Promise.all(workers)
      return results
    },
    search: (
      query = '',
      opts?: { limit?: number; group?: string; onlyReadOnly?: boolean; excludeDestructive?: boolean },
    ) => {
      const limit = Math.min(Math.max(Number(opts?.limit) || 20, 1), 50)
      const sem = runSemanticToolSearch(buildCatalogCandidates(), {
        query: typeof query === 'string' ? query : '',
        group: typeof opts?.group === 'string' ? opts.group : null,
        onlyReadOnly: Boolean(opts?.onlyReadOnly),
        excludeDestructive: Boolean(opts?.excludeDestructive),
        limit,
      })
      return {
        total: sem.total,
        matches: sem.matches.map((entry) => ({
          tool: entry.tool,
          group: entry.group,
          title: entry.title,
          description: entry.description.slice(0, 180),
          annotations: entry.annotations,
          requiredParams: entry.requiredParams,
          callHint: entry.callHint,
        })),
      }
    },
    scratchpad: scratchpadApi,
    memo: async (key: unknown, computeFn: unknown) => {
      if (typeof key !== 'string' || !/^[a-zA-Z0-9._:/-]{1,64}$/.test(key.trim())) {
        throw new Error('mcp.memo wymaga klucza alfanumerycznego (1..64 znaki).')
      }
      if (typeof computeFn !== 'function') {
        throw new Error('mcp.memo wymaga funkcji asynchronicznej jako drugiego argumentu.')
      }
      const cleanKey = key.trim()
      const cached = scratchpadBucket.entries.get(cleanKey)
      if (cached) {
        recordGatewayMetric('memoCacheHits', 1)
        return safeCloneJson(cached.value, 32_000)
      }
      const computed = await (computeFn as () => Promise<unknown>)()
      scratchpadApi.set(cleanKey, computed)
      const stored = scratchpadBucket.entries.get(cleanKey)
      return stored ? safeCloneJson(stored.value, 32_000) : safeCloneJson(computed, 32_000)
    },
    schema: (toolName: unknown) => {
      recordGatewayMetric('schemaLookups', 1)
      if (typeof toolName !== 'string' || !toolName.trim()) {
        return { exists: false, tool: '', error: 'Podaj nazwę narzędzia (string).' }
      }
      const cleanName = toolName.trim()
      const entry = deps.listDispatchableCatalog().find((c) => c.name === cleanName)
      if (!entry) {
        const didYouMean = formatDidYouMeanHint(
          cleanName,
          deps.listDispatchableCatalog().map((c) => c.name),
          3,
        )
        return {
          exists: false,
          tool: cleanName,
          error: `Narzędzie "${cleanName}" jest niedostępne dla bieżącej sesji.`,
          ...(didYouMean ? { suggestion: didYouMean } : {}),
        }
      }
      const params = extractSchemaParams(entry.inputSchema)
      return {
        exists: true,
        tool: entry.name,
        title: entry.title,
        description: entry.description.slice(0, 320),
        annotations: entry.annotations ?? normalizeToolAnnotations(entry.name, null),
        requiredParameters: params.requiredParameters,
        allowedProperties: params.allowedProperties,
        inputSchema: entry.inputSchema ?? null,
      }
    },
    recipe: async (slug: unknown, inputs?: unknown, opts?: { dryRun?: boolean }) => {
      if (typeof slug !== 'string' || !slug.trim()) {
        throw new Error('mcp.recipe wymaga niepustego sluga przepisu DAG (string).')
      }
      const safeInputs =
        inputs && typeof inputs === 'object' && !Array.isArray(inputs)
          ? (inputs as Record<string, unknown>)
          : {}
      return executeSingleMcpCall('mcp_autopilot_recipe_run', {
        slug: slug.trim(),
        inputs: safeInputs,
        dryRun: Boolean(opts?.dryRun),
      })
    },
    budget: () => {
      const elapsedMs = Math.max(0, Date.now() - startedAt)
      return {
        callsUsed: calls.length,
        callsRemaining: Math.max(0, maxCalls - calls.length),
        maxCalls,
        elapsedMs,
        remainingMs: Math.max(0, deadline - Date.now()),
        timeoutMs,
        scratchpadKeys: scratchpadBucket.entries.size,
      }
    },
    batch: async (
      rawSteps: unknown,
      opts?: { stopOnError?: boolean; parallelReadOnly?: boolean },
    ) => {
      if (!Array.isArray(rawSteps) || rawSteps.length === 0) {
        throw new Error('mcp.batch wymaga niepustej tablicy kroków (1..10).')
      }
      if (rawSteps.length > 10) {
        throw new Error('mcp.batch obsługuje maksymalnie 10 kroków w jednym wywołaniu.')
      }
      recordGatewayMetric('codeModeBatchRuns', 1)
      const catalogByName = new Map(deps.listDispatchableCatalog().map((e) => [e.name, e]))
      const parsedSteps: Array<{
        id: string
        spec: z.infer<typeof BatchStepSchema>
        isReadOnly: boolean
        hasStepRef: boolean
        dependsOn?: string[]
        rawArgs: Record<string, unknown>
        when?: BatchWhenCondition
        fallback?: { rawArgs: Record<string, unknown> }
      }> = []
      const seenBatchIds = new Set<string>()
      for (let i = 0; i < rawSteps.length; i++) {
        const res = BatchStepSchema.safeParse(rawSteps[i])
        if (!res.success) {
          throw new Error(`mcp.batch krok #${i + 1}: ${res.error.issues[0]?.message ?? 'nieprawidłowa definicja kroku'}`)
        }
        const st = res.data
        const stepId = st.id ?? `s${i + 1}`
        if (seenBatchIds.has(stepId)) {
          throw new Error(`mcp.batch: zduplikowany identyfikator kroku "${stepId}".`)
        }
        seenBatchIds.add(stepId)
        const meta = catalogByName.get(st.tool.trim())
        const ann = normalizeToolAnnotations(st.tool.trim(), meta?.annotations ?? null)
        const safeArgs = st.args ?? {}
        parsedSteps.push({
          id: stepId,
          spec: st,
          isReadOnly: ann.readOnlyHint,
          hasStepRef:
            referencesPriorStep(safeArgs) ||
            Boolean(st.when) ||
            Boolean(st.fallback && referencesPriorStep(st.fallback.args ?? {})),
          dependsOn: st.dependsOn,
          rawArgs: safeArgs,
          when: st.when,
          fallback: st.fallback ? { rawArgs: st.fallback.args ?? {} } : undefined,
        })
      }
      const wavePlan = planDagExecutionWaves(parsedSteps, opts?.parallelReadOnly !== false)
      if (!wavePlan.ok) {
        throw new Error(wavePlan.error)
      }
      if (wavePlan.usedExplicitDag) {
        recordGatewayMetric('dagDependencyWaves', wavePlan.waves.length)
      }

      const stopOnError = opts?.stopOnError !== false
      const stepOutputs = new Map<string, unknown>()
      const results: Array<Record<string, unknown>> = []
      let failedSteps = 0
      let skippedSteps = 0
      let halted = false
      const activeSessionId = deps.sessionId ?? 'default'

      const runOneStep = async (
        entry: (typeof parsedSteps)[number],
        waveNum: number,
      ): Promise<{ stepId: string; storedVal: unknown; isError: boolean; skipped: boolean; row: Record<string, unknown> }> => {
        const st = entry.spec
        const stepId = entry.id
        if (st.when) {
          const cond = evaluateStepWhenCondition(st.when, stepOutputs, activeSessionId)
          if (!cond.shouldRun) {
            recordGatewayMetric('conditionalStepsSkipped', 1)
            const skippedVal = { skipped: true, reason: cond.reason ?? 'when condition not met' }
            return {
              stepId,
              storedVal: skippedVal,
              isError: false,
              skipped: true,
              row: { id: stepId, tool: st.tool, wave: waveNum, ok: true, skipped: true, skipReason: cond.reason, data: skippedVal },
            }
          }
        }
        const resolvedArgs = interpolateStepReferences(st.args ?? {}, stepOutputs, 0, activeSessionId)
        const safeStepArgs =
          resolvedArgs && typeof resolvedArgs === 'object' && !Array.isArray(resolvedArgs)
            ? (resolvedArgs as Record<string, unknown>)
            : {}
        const maxAttempts = Math.min(Math.max(st.retry?.maxAttempts ?? 1, 1), 3)
        const backoffMs = Math.min(Math.max(st.retry?.backoffMs ?? 120, 0), 1_000)
        const invokeBatchTool = async (toolName: string, stepArgs: Record<string, unknown>) => {
          const timed = await withStepTimeout(executeSingleMcpCall(toolName, stepArgs), st.timeoutMs)
          if (timed.timedOut) {
            recordGatewayMetric('stepTimeoutsTriggered', 1)
            const msg = `STEP_TIMEOUT_EXCEEDED: Krok "${stepId}" (${toolName}) przekroczył limit ${timed.timeoutMs} ms.`
            return { ok: false, isError: true, data: null, text: msg }
          }
          return timed.value
        }
        let attempts = 0
        let outcome = await invokeBatchTool(st.tool, safeStepArgs)
        attempts = 1
        while (outcome.isError && attempts < maxAttempts && !isNonRetryableToolError(outcome.text)) {
          await sleepBoundedMs(backoffMs * attempts)
          attempts += 1
          outcome = await invokeBatchTool(st.tool, safeStepArgs)
        }
        if (!outcome.isError && attempts > 1) {
          recordGatewayMetric('retryRecoveries', 1)
        }
        if (!outcome.isError && st.assert) {
          const candidateVal = outcome.data ?? { text: outcome.text }
          const assertCheck = evaluateStepPostAssertion(st.assert, candidateVal, stepOutputs, activeSessionId)
          if (!assertCheck.passed) {
            const msg = `STEP_ASSERTION_FAILED: Krok "${stepId}" (${st.tool}) — ${assertCheck.reason ?? 'Asercja niespełniona.'}`
            outcome = { ok: false, isError: true, data: candidateVal, text: msg }
          }
        }
        let fallbackUsed = false
        let fallbackTool: string | undefined
        if (outcome.isError && st.onError === 'fallback' && st.fallback) {
          const fbResolved = interpolateStepReferences(st.fallback.args ?? {}, stepOutputs, 0, activeSessionId)
          const fbArgs =
            fbResolved && typeof fbResolved === 'object' && !Array.isArray(fbResolved)
              ? (fbResolved as Record<string, unknown>)
              : {}
          outcome = await invokeBatchTool(st.fallback.tool, fbArgs)
          fallbackUsed = true
          fallbackTool = st.fallback.tool
          if (!outcome.isError) {
            recordGatewayMetric('fallbackRecoveries', 1)
          }
        } else if (outcome.isError && st.onError === 'skip') {
          recordGatewayMetric('conditionalStepsSkipped', 1)
          const skippedVal = { skipped: true, reason: `onError=skip: ${outcome.text.slice(0, 160)}` }
          return {
            stepId,
            storedVal: skippedVal,
            isError: false,
            skipped: true,
            row: { id: stepId, tool: st.tool, wave: waveNum, ok: true, skipped: true, attempts, data: skippedVal },
          }
        }

        const storedVal = outcome.data ?? { text: outcome.text }
        let savedKey: string | undefined
        if (!outcome.isError && st.saveAs) {
          const saved = writeSessionScratchpadValue(activeSessionId, st.saveAs, storedVal, extraSecrets)
          if (saved.ok) {
            savedKey = saved.key
            recordGatewayMetric('scratchpadBridgedSaves', 1)
          }
        }
        let outputData: unknown = storedVal
        if (!outcome.isError && st.pick && st.pick.length > 0) {
          outputData = projectStepOutput(storedVal, st.pick)
          recordGatewayMetric('projectedStepOutputs', 1)
        }
        return {
          stepId,
          storedVal,
          isError: outcome.isError,
          skipped: false,
          row: {
            id: stepId,
            tool: st.tool,
            wave: waveNum,
            ok: !outcome.isError,
            skipped: false,
            attempts,
            ...(fallbackUsed ? { fallbackUsed: true, fallbackTool } : {}),
            ...(savedKey ? { savedToScratchpad: savedKey } : {}),
            data: safeCloneJson(outputData, 6_000),
            ...(outcome.isError ? { errorText: outcome.text.slice(0, 400) } : {}),
          },
        }
      }

      let executedWaves = 0
      for (const wave of wavePlan.waves) {
        executedWaves += 1
        const outcomes =
          wave.steps.length > 1
            ? await Promise.all(wave.steps.map((s) => runOneStep(s, wave.wave)))
            : [await runOneStep(wave.steps[0]!, wave.wave)]
        for (const out of outcomes) {
          stepOutputs.set(out.stepId, out.storedVal)
          if (out.skipped) skippedSteps += 1
          if (out.isError) failedSteps += 1
          results.push(out.row)
          if (out.isError && stopOnError) halted = true
        }
        if (halted) break
      }

      return {
        ok: failedSteps === 0,
        usedExplicitDag: wavePlan.usedExplicitDag,
        wavesExecuted: executedWaves,
        totalRequested: parsedSteps.length,
        executedSteps: results.length - skippedSteps,
        skippedSteps,
        failedSteps,
        steps: results,
      }
    },
    assert: (condition: unknown, message?: unknown) => {
      if (!condition) {
        const msg =
          typeof message === 'string' && message.trim()
            ? message.trim().slice(0, 240)
            : 'Warunek asercji mcp.assert niespełniony.'
        throw new Error(`CODE_MODE_ASSERTION_FAILED: ${msg}`)
      }
      return true
    },
    retry: async (
      fn: unknown,
      opts?: { maxAttempts?: number; backoffMs?: number },
    ) => {
      if (typeof fn !== 'function') {
        throw new Error('mcp.retry wymaga funkcji asynchronicznej jako pierwszego argumentu.')
      }
      const maxAttempts = Math.min(Math.max(Math.floor(Number(opts?.maxAttempts) || 2), 1), 3)
      const backoffMs = Math.min(Math.max(Math.floor(Number(opts?.backoffMs) || 80), 0), 1_000)
      let lastError: unknown = null
      let lastResult: unknown = null
      for (let attempt = 1; attempt <= maxAttempts; attempt++) {
        if (aborted || Date.now() > deadline) {
          throw new Error(`CODE_MODE_TIMEOUT: Przekroczono limit czasu wykonania (${timeoutMs} ms).`)
        }
        try {
          const res = await (fn as (attemptNum: number) => Promise<unknown>)(attempt)
          const isToolErrorObj =
            res !== null &&
            typeof res === 'object' &&
            (res as { isError?: unknown; ok?: unknown }).isError === true
          if (!isToolErrorObj) {
            if (attempt > 1) recordGatewayMetric('retryRecoveries', 1)
            return res
          }
          lastResult = res
          const errText = String((res as { text?: unknown }).text ?? '')
          if (isNonRetryableToolError(errText) || attempt >= maxAttempts) {
            return res
          }
        } catch (err) {
          lastError = err
          const msg = describeError(err)
          if (
            isNonRetryableToolError(msg) ||
            msg.includes('CODE_MODE_TIMEOUT') ||
            msg.includes('CODE_MODE_MAX_CALLS') ||
            msg.includes('CODE_MODE_ASSERTION_FAILED') ||
            attempt >= maxAttempts
          ) {
            throw err
          }
        }
        const remaining = deadline - Date.now()
        if (remaining <= 20) {
          if (lastError) throw lastError
          return lastResult
        }
        await sleepBoundedMs(Math.min(backoffMs * attempt, remaining - 15))
      }
      if (lastError) throw lastError
      return lastResult
    },
    map: async (
      items: unknown,
      fn: unknown,
      opts?: { concurrency?: number },
    ) => {
      if (!Array.isArray(items)) {
        throw new Error('mcp.map oczekuje tablicy elementów jako pierwszego argumentu.')
      }
      if (typeof fn !== 'function') {
        throw new Error('mcp.map oczekuje funkcji mapującej (item, index) jako drugiego argumentu.')
      }
      if (items.length === 0) return []
      if (items.length > 20) {
        throw new Error('mcp.map obsługuje maksymalnie 20 elementów w jednym wywołaniu.')
      }
      recordGatewayMetric('codeModeMapRuns', 1)
      const concurrency = Math.min(Math.max(Math.floor(Number(opts?.concurrency) || 4), 1), 6)
      const results: unknown[] = new Array(items.length)
      let cursor = 0
      const worker = async () => {
        while (cursor < items.length) {
          if (aborted || Date.now() > deadline) {
            throw new Error(`CODE_MODE_TIMEOUT: Przekroczono limit czasu wykonania (${timeoutMs} ms).`)
          }
          const idx = cursor
          cursor += 1
          results[idx] = await (fn as (item: unknown, index: number) => Promise<unknown>)(items[idx], idx)
        }
      }
      const workers = Array.from({ length: Math.min(concurrency, items.length) }, () => worker())
      await Promise.all(workers)
      return results
    },
    diff: (before: unknown, after: unknown) => {
      recordGatewayMetric('codeModeDiffOps', 1)
      return computeStructuralJsonDiff(before, after, 80)
    },
    pick: (obj: unknown, paths: unknown) => {
      if (!Array.isArray(paths) || paths.length === 0) {
        throw new Error('mcp.pick wymaga niepustej tablicy ścieżek pól (string[]).')
      }
      const cleanPaths = paths
        .filter((p): p is string => typeof p === 'string' && p.trim().length > 0)
        .map((p) => p.trim())
        .slice(0, 24)
      if (cleanPaths.length === 0) {
        throw new Error('mcp.pick wymaga poprawnych nazw ścieżek pól (string[]).')
      }
      recordGatewayMetric('projectedStepOutputs', 1)
      return projectStepOutput(obj, cleanPaths)
    },
    validate: (toolName: unknown, rawArgs?: unknown) => {
      recordGatewayMetric('schemaValidations', 1)
      if (typeof toolName !== 'string' || !toolName.trim()) {
        return {
          valid: false,
          tool: '',
          dispatchable: false,
          annotations: null,
          requiredParameters: [] as string[],
          allowedProperties: [] as string[],
          missingRequired: [] as string[],
          unknownProperties: [] as string[],
          suggestions: {} as Record<string, string>,
          warnings: ['Podaj niepustą nazwę narzędzia (string).'],
        }
      }
      const cleanName = toolName.trim()
      if (RECURSIVE_GATEWAY_TOOLS.has(cleanName)) {
        return {
          valid: false,
          tool: cleanName,
          dispatchable: false,
          annotations: null,
          requiredParameters: [] as string[],
          allowedProperties: [] as string[],
          missingRequired: [] as string[],
          unknownProperties: [] as string[],
          suggestions: {} as Record<string, string>,
          warnings: [`Rekurencyjne wywołanie "${cleanName}" z poziomu Code Mode jest zabronione.`],
        }
      }
      const dispatchable = deps.isToolDispatchable(cleanName)
      const catalog = deps.listDispatchableCatalog()
      const entry = catalog.find((c) => c.name === cleanName)
      if (!dispatchable || !entry) {
        const didYouMean = formatDidYouMeanHint(
          cleanName,
          catalog.map((c) => c.name),
          3,
        )
        return {
          valid: false,
          tool: cleanName,
          dispatchable: false,
          annotations: null,
          requiredParameters: [] as string[],
          allowedProperties: [] as string[],
          missingRequired: [] as string[],
          unknownProperties: [] as string[],
          suggestions: didYouMean ? { tool: didYouMean } : ({} as Record<string, string>),
          warnings: [
            `Narzędzie "${cleanName}" jest niedostępne lub zablokowane przez profil/Token Policy Ceiling.`,
          ],
        }
      }
      const ann = entry.annotations ?? normalizeToolAnnotations(entry.name, null)
      const params = extractSchemaParams(entry.inputSchema)
      const warnings: string[] = []
      const argObj =
        rawArgs === undefined || rawArgs === null
          ? {}
          : typeof rawArgs === 'object' && !Array.isArray(rawArgs)
            ? (rawArgs as Record<string, unknown>)
            : null
      if (argObj === null) {
        return {
          valid: false,
          tool: entry.name,
          dispatchable: true,
          annotations: ann,
          requiredParameters: params.requiredParameters,
          allowedProperties: params.allowedProperties,
          missingRequired: params.requiredParameters,
          unknownProperties: [] as string[],
          suggestions: {} as Record<string, string>,
          warnings: ['Argumenty narzędzia muszą być obiektem JSON (Record<string, unknown>).'],
        }
      }
      const missingRequired = params.requiredParameters.filter((req) => {
        const v = argObj[req]
        return v === undefined || v === null || (typeof v === 'string' && v.trim() === '')
      })
      const allowedSet = new Set(params.allowedProperties)
      const unknownProperties: string[] = []
      const suggestions: Record<string, string> = {}
      if (allowedSet.size > 0) {
        for (const key of Object.keys(argObj)) {
          if (!allowedSet.has(key)) {
            unknownProperties.push(key)
            const hint = formatDidYouMeanHint(key, params.allowedProperties, 2)
            if (hint) suggestions[key] = hint
          }
        }
      }
      if (ann.destructiveHint) {
        warnings.push('Narzędzie ma adnotację destructiveHint=true — rozważ walidację dryRun lub zatwierdzenie.')
      }
      return {
        valid: missingRequired.length === 0 && unknownProperties.length === 0,
        tool: entry.name,
        dispatchable: true,
        annotations: ann,
        requiredParameters: params.requiredParameters,
        allowedProperties: params.allowedProperties,
        missingRequired,
        unknownProperties,
        suggestions,
        warnings,
      }
    },
    plan: (rawSteps: unknown, opts?: { parallelReadOnly?: boolean }) => {
      recordGatewayMetric('dagPlansComputed', 1)
      if (!Array.isArray(rawSteps) || rawSteps.length === 0 || rawSteps.length > 12) {
        return {
          ok: false,
          totalSteps: Array.isArray(rawSteps) ? rawSteps.length : 0,
          plannedWavesCount: 0,
          hasDestructiveSteps: false,
          issues: ['mcp.plan wymaga tablicy 1..12 kroków DAG.'],
          waves: [] as Array<{ wave: number; parallel: boolean; stepIds: string[] }>,
          steps: [] as Array<Record<string, unknown>>,
        }
      }
      const catalog = deps.listDispatchableCatalog()
      const catalogByName = new Map(catalog.map((e) => [e.name, e]))
      const catalogNames = catalog.map((e) => e.name)
      const issues: string[] = []
      const seenIds = new Set<string>()
      const normalized: Array<{
        id: string
        tool: string
        isReadOnly: boolean
        isDestructive: boolean
        hasStepRef: boolean
        dependsOn?: string[]
        rawArgs: Record<string, unknown>
        when?: BatchWhenCondition
        fallback?: { rawArgs: Record<string, unknown> }
        valid: boolean
        missingRequired: string[]
        unknownProperties: string[]
        suggestions: Record<string, string>
        warnings: string[]
        fallbackTool?: string
      }> = []

      const anyExplicitDag = rawSteps.some(
        (raw) =>
          Boolean(
            raw &&
              typeof raw === 'object' &&
              Array.isArray((raw as { dependsOn?: unknown }).dependsOn) &&
              ((raw as { dependsOn?: unknown[] }).dependsOn?.length ?? 0) > 0,
          ),
      )

      for (let i = 0; i < rawSteps.length; i++) {
        const parsed = BatchStepSchema.safeParse(rawSteps[i])
        if (!parsed.success) {
          issues.push(`Krok #${i + 1}: ${parsed.error.issues[0]?.message ?? 'nieprawidłowa definicja kroku'}`)
          continue
        }
        const st = parsed.data
        const stepId = st.id ?? `s${i + 1}`
        if (seenIds.has(stepId)) {
          issues.push(`Zduplikowany identyfikator kroku "${stepId}".`)
        }
        seenIds.add(stepId)

        const cleanTool = st.tool.trim()
        const stepWarnings: string[] = []
        const suggestions: Record<string, string> = {}
        let missingRequired: string[] = []
        let unknownProperties: string[] = []
        let isReadOnly = false
        let isDestructive = false
        let stepValid = true

        if (RECURSIVE_GATEWAY_TOOLS.has(cleanTool)) {
          stepValid = false
          issues.push(`Krok "${stepId}": rekurencyjne wywołanie "${cleanTool}" jest zabronione.`)
        } else if (!deps.isToolDispatchable(cleanTool) || !catalogByName.has(cleanTool)) {
          stepValid = false
          const hint = formatDidYouMeanHint(cleanTool, catalogNames, 3)
          if (hint) suggestions.tool = hint
          issues.push(
            `Krok "${stepId}": narzędzie "${cleanTool}" jest niedostępne lub zablokowane przez profil/Token Policy Ceiling.${hint ? ` ${hint}` : ''}`,
          )
        } else {
          const meta = catalogByName.get(cleanTool)!
          const ann = normalizeToolAnnotations(meta.name, meta.annotations ?? null)
          isReadOnly = ann.readOnlyHint
          isDestructive = ann.destructiveHint
          if (isDestructive) {
            stepWarnings.push('destructiveHint=true — wymagana rozwaga lub dryRun.')
          }
          const params = extractSchemaParams(meta.inputSchema)
          const argObj = st.args ?? {}
          missingRequired = params.requiredParameters.filter((req) => {
            const v = argObj[req]
            return v === undefined || v === null || (typeof v === 'string' && v.trim() === '')
          })
          const allowedSet = new Set(params.allowedProperties)
          if (allowedSet.size > 0) {
            for (const k of Object.keys(argObj)) {
              if (!allowedSet.has(k)) {
                unknownProperties.push(k)
                const hint = formatDidYouMeanHint(k, params.allowedProperties, 2)
                if (hint) suggestions[k] = hint
              }
            }
          }
          if (missingRequired.length > 0) {
            stepValid = false
            issues.push(`Krok "${stepId}" (${cleanTool}): brak wymaganych parametrów [${missingRequired.join(', ')}].`)
          }
          if (unknownProperties.length > 0) {
            stepValid = false
            issues.push(`Krok "${stepId}" (${cleanTool}): nieznane parametry [${unknownProperties.join(', ')}].`)
          }
        }

        let fallbackTool: string | undefined
        if (st.fallback) {
          const cleanFb = st.fallback.tool.trim()
          fallbackTool = cleanFb
          if (RECURSIVE_GATEWAY_TOOLS.has(cleanFb) || !deps.isToolDispatchable(cleanFb)) {
            stepValid = false
            issues.push(`Krok "${stepId}": narzędzie fallback "${cleanFb}" jest niedostępne lub zabronione.`)
          }
        }

        if (st.when && !anyExplicitDag) {
          const refMatch = /^\$steps\.([a-zA-Z0-9_-]+)/.exec(st.when.path.trim())
          if (refMatch && !seenIds.has(refMatch[1]!)) {
            stepValid = false
            issues.push(`Krok "${stepId}": warunek when odwołuje się do nieistniejącego wcześniejszego kroku "${refMatch[1]}".`)
          }
        }

        normalized.push({
          id: stepId,
          tool: cleanTool,
          isReadOnly,
          isDestructive,
          hasStepRef:
            referencesPriorStep(st.args ?? {}) ||
            Boolean(st.when) ||
            Boolean(st.fallback && referencesPriorStep(st.fallback.args ?? {})),
          dependsOn: st.dependsOn,
          rawArgs: st.args ?? {},
          when: st.when,
          fallback: st.fallback ? { rawArgs: st.fallback.args ?? {} } : undefined,
          valid: stepValid,
          missingRequired,
          unknownProperties,
          suggestions,
          warnings: stepWarnings,
          ...(fallbackTool ? { fallbackTool } : {}),
        })
      }

      if (anyExplicitDag) {
        const allIds = new Set(normalized.map((n) => n.id))
        for (const item of normalized) {
          if (item.when) {
            const refMatch = /^\$steps\.([a-zA-Z0-9_-]+)/.exec(item.when.path.trim())
            if (refMatch && !allIds.has(refMatch[1]!)) {
              item.valid = false
              issues.push(`Krok "${item.id}": warunek when odwołuje się do nieistniejącego kroku "${refMatch[1]}".`)
            }
          }
        }
      }

      const parallelReadOnly = opts?.parallelReadOnly !== false
      const wavePlan = planDagExecutionWaves(normalized, parallelReadOnly)
      const waves: Array<{ wave: number; parallel: boolean; stepIds: string[] }> = []
      const stepWaveById = new Map<string, number>()
      let usedExplicitDag = false
      let cycleStepIds: string[] | undefined

      if (!wavePlan.ok) {
        issues.push(wavePlan.error)
        cycleStepIds = wavePlan.cycleStepIds
      } else {
        usedExplicitDag = wavePlan.usedExplicitDag
        for (const w of wavePlan.waves) {
          for (const st of w.steps) stepWaveById.set(st.id, w.wave)
          waves.push({ wave: w.wave, parallel: w.parallel, stepIds: w.steps.map((s) => s.id) })
        }
      }

      return {
        ok: issues.length === 0 && normalized.length === rawSteps.length,
        usedExplicitDag,
        ...(cycleStepIds ? { cycleStepIds } : {}),
        totalSteps: normalized.length,
        plannedWavesCount: waves.length,
        hasDestructiveSteps: normalized.some((s) => s.isDestructive),
        issues,
        waves,
        steps: normalized.map((s) => ({
          id: s.id,
          tool: s.tool,
          wave: stepWaveById.get(s.id) ?? 0,
          dependsOn: s.dependsOn ?? [],
          readOnly: s.isReadOnly,
          destructive: s.isDestructive,
          valid: s.valid,
          missingRequired: s.missingRequired,
          unknownProperties: s.unknownProperties,
          suggestions: s.suggestions,
          warnings: s.warnings,
          ...(s.fallbackTool ? { fallbackTool: s.fallbackTool } : {}),
        })),
      }
    },
    history: (limit?: unknown) => {
      const capped = Math.min(Math.max(Math.floor(Number(limit) || 10), 1), 20)
      const activeSessionId = deps.sessionId ?? 'default'
      return listGatewayExecutionHistory({ sessionId: activeSessionId, limit: capped }).map((item) => ({
        id: item.id,
        ts: item.ts,
        mode: item.mode,
        ok: item.ok,
        durationMs: item.durationMs,
        tools: [...item.tools],
        callsCount: item.callsCount,
        skippedSteps: item.skippedSteps,
        savedScratchpadKeys: [...item.savedScratchpadKeys],
        summary: redactText(item.summary, extraSecrets),
      }))
    },
  })

  const sandboxGlobals = Object.create(null) as Record<string, unknown>
  sandboxGlobals.mcp = mcpBridge
  sandboxGlobals.console = Object.freeze({
    log: (...items: unknown[]) => pushLog('log', items),
    warn: (...items: unknown[]) => pushLog('warn', items),
    error: (...items: unknown[]) => pushLog('error', items),
  })
  sandboxGlobals.JSON = JSON
  sandboxGlobals.Math = Math
  sandboxGlobals.Date = Date
  sandboxGlobals.URL = URL
  sandboxGlobals.URLSearchParams = URLSearchParams

  const context = vm.createContext(sandboxGlobals, {
    name: 'mcp-aio-code-mode',
    codeGeneration: { strings: false, wasm: false },
  })

  const wrappedSource = `(async () => {\n"use strict";\n${code}\n})()`
  let timer: NodeJS.Timeout | undefined

  try {
    const script = new vm.Script(wrappedSource, { filename: 'code-mode.mjs' })
    const execPromise = Promise.resolve(
      script.runInContext(context, {
        timeout: timeoutMs,
        breakOnSigint: true,
      }) as Promise<unknown>,
    )

    const timeoutPromise = new Promise<never>((_, reject) => {
      timer = setTimeout(() => {
        aborted = true
        reject(new Error(`CODE_MODE_TIMEOUT: Przekroczono limit czasu wykonania (${timeoutMs} ms).`))
      }, timeoutMs)
    })

    const rawResult = await Promise.race([execPromise, timeoutPromise])
    if (timer) clearTimeout(timer)

    const cloned = safeCloneJson(rawResult, Math.min(deps.maxOutputChars, 40_000))
    const durationMs = Math.max(1, Date.now() - startedAt)
    const cmHist = recordGatewayExecutionHistory(
      {
        sessionId: deps.sessionId ?? 'default',
        mode: 'code_mode',
        dryRun: false,
        ok: true,
        durationMs,
        tools: calls.map((c) => c.tool),
        callsCount: calls.length,
        skippedSteps: 0,
        savedScratchpadKeys: Array.from(scratchpadBucket.entries.keys()).slice(0, 12),
        summary: `Code Mode 2.9 OK (${calls.length} calls, ${scratchpadBucket.entries.size} scratchpad keys)`,
        replayPayload: {
          mode: 'code_mode',
          code,
          timeoutMs,
          maxCalls,
        },
      },
      extraSecrets,
    )
    const finalPayload = {
      ok: true,
      executionId: cmHist.id,
      result: cloned,
      logs,
      callsCount: calls.length,
      calls,
      scratchpadKeys: scratchpadBucket.entries.size,
      durationMs,
    }
    const safeStructured = redactMessage(finalPayload, extraSecrets) as Record<string, unknown>
    const safeText = JSON.stringify(safeStructured, null, 2).slice(0, deps.maxOutputChars)
    return {
      isError: false,
      content: [{ type: 'text' as const, text: safeText }],
      structuredContent: safeStructured,
    }
  } catch (error) {
    if (timer) clearTimeout(timer)
    aborted = true
    const msg = redactText(describeError(error), extraSecrets)
    const durationMs = Math.max(1, Date.now() - startedAt)
    recordGatewayExecutionHistory(
      {
        sessionId: deps.sessionId ?? 'default',
        mode: 'code_mode',
        dryRun: false,
        ok: false,
        durationMs,
        tools: calls.map((c) => c.tool),
        callsCount: calls.length,
        skippedSteps: 0,
        savedScratchpadKeys: Array.from(scratchpadBucket.entries.keys()).slice(0, 12),
        summary: `Code Mode 2.9 ERROR: ${msg.slice(0, 160)}`,
        replayPayload: {
          mode: 'code_mode',
          code,
          timeoutMs,
          maxCalls,
        },
      },
      extraSecrets,
    )
    return fail(
      `Błąd wykonania Code Mode: ${msg}`,
      JSON.stringify({
        ok: false,
        error: msg,
        logs,
        callsCount: calls.length,
        calls,
        durationMs,
      }),
    )
  }
}
