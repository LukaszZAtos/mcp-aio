/**
 * R532: SLA queue metrics exports in Prometheus text and JSON form, plus a
 * signed audit-chain file. The Prometheus and JSON renderers are pure so tests
 * and scrapers can call them without a server. The signed file carries its
 * content, SHA-256 and an Ed25519 signature; the chain entry binds each export
 * to the previous entry hash.
 */
import { createPublicKey, verify as cryptoVerify } from 'node:crypto'

import { canonicalJson, sha256Hex } from './canonical.js'
import type { SlaQueueStatus } from './sla-delivery.js'

export const SLA_METRICS_EXPORT_KIND = 'mcp-aio.sla-metrics-export'
export const SLA_METRICS_EXPORT_DOMAIN = 'mcp-aio.sla-metrics-export.v1'
export const SLA_METRICS_CHAIN_DOMAIN = 'mcp-aio.sla-metrics-chain-entry.v1'

export type SlaMetricsFormat = 'prometheus' | 'json'

export interface SlaMetricsSignature {
  algorithm: 'Ed25519'
  keyId: string
  publicKeyFingerprint: string
  publicKeyPem: string
  signature: string
  signedAt: string
}

export interface SlaMetricsExportFile {
  schemaVersion: 1
  kind: typeof SLA_METRICS_EXPORT_KIND
  id: string
  index: number
  createdAt: string
  format: SlaMetricsFormat
  contentType: string
  contentSha256: string
  chain: { index: number; prevHash: string; entryHash: string }
  content: string
  signature: SlaMetricsSignature
}

export interface SlaMetricsChainEntry {
  index: number
  id: string
  createdAt: string
  format: SlaMetricsFormat
  contentType: string
  contentSha256: string
  prevHash: string
  entryHash: string
  file: string
  keyId: string
  publicKeyFingerprint: string
  signature?: string
  signedAt: string
}

export interface SlaMetricsExportBuildInput {
  status: SlaQueueStatus
  format: SlaMetricsFormat
  id: string
  index: number
  createdAt: string
  prevHash: string
  stamp: SlaMetricsSignature
  filePath: string
}

function promLine(name: string, value: number | null): string {
  const safe = typeof value === 'number' && Number.isFinite(value) ? String(Math.round(value * 1000) / 1000) : '0'
  return `${name} ${safe}`
}

/** Prometheus text exposition format 0.0.4, one family per queue count/limit. */
export function renderSlaQueuePrometheus(status: SlaQueueStatus): string {
  const lines: string[] = []
  const gauge = (name: string, help: string, value: number): void => {
    lines.push(`# HELP ${name} ${help}`)
    lines.push(`# TYPE ${name} gauge`)
    lines.push(promLine(name, value))
  }
  const counter = (name: string, help: string, value: number): void => {
    lines.push(`# HELP ${name} ${help}`)
    lines.push(`# TYPE ${name} counter`)
    lines.push(promLine(name, value))
  }
  lines.push('# HELP mcp_aio_sla_queue_jobs Current SLA queue jobs by state.')
  lines.push('# TYPE mcp_aio_sla_queue_jobs gauge')
  lines.push(`mcp_aio_sla_queue_jobs{state="queued"} ${status.counts.queued}`)
  lines.push(`mcp_aio_sla_queue_jobs{state="due"} ${status.counts.due}`)
  lines.push(`mcp_aio_sla_queue_jobs{state="dead_letter"} ${status.counts.deadLetters}`)
  gauge('mcp_aio_sla_queue_max_jobs', 'Maximum active SLA queue jobs.', status.limits.maxJobs)
  gauge('mcp_aio_sla_queue_max_dead_letters', 'Maximum retained dead letters.', status.limits.maxDeadLetters)
  gauge('mcp_aio_sla_queue_max_attempts', 'Maximum delivery attempts per job.', status.limits.maxAttempts)
  gauge('mcp_aio_sla_queue_batch_limit', 'Maximum jobs processed per watch.', status.limits.batchLimit)
  gauge('mcp_aio_sla_queue_dead_letter_oldest_age_seconds', 'Age of the oldest dead letter in seconds (0 when none).', (status.deadLetterAging.oldestAgeMs ?? 0) / 1000)
  gauge('mcp_aio_sla_queue_dead_letter_max_age_seconds', 'Dead-letter expiry age in seconds.', status.deadLetterAging.maxAgeMs / 1000)
  counter('mcp_aio_sla_queue_enqueued_total', 'Jobs enqueued since state creation.', status.metrics.enqueued)
  counter('mcp_aio_sla_queue_attempts_total', 'Delivery attempts since state creation.', status.metrics.attempts)
  counter('mcp_aio_sla_queue_retries_total', 'Retry attempts after the first try.', status.metrics.retries)
  counter('mcp_aio_sla_queue_delivered_total', 'Jobs delivered since state creation.', status.metrics.delivered)
  counter('mcp_aio_sla_queue_dead_lettered_total', 'Jobs moved to dead letters since state creation.', status.metrics.deadLettered)
  counter('mcp_aio_sla_queue_manual_retries_total', 'Manual retries requested by operators.', status.metrics.manualRetries)
  counter('mcp_aio_sla_queue_bulk_requeues_total', 'Confirmed bulk requeue requests.', status.metrics.bulkRequeues)
  counter('mcp_aio_sla_queue_requeued_jobs_total', 'Jobs requeued from dead letters.', status.metrics.requeuedJobs)
  counter('mcp_aio_sla_queue_expired_total', 'Dead letters expired by age.', status.metrics.expired)
  counter('mcp_aio_sla_queue_full_total', 'Enqueue attempts refused because the queue was full.', status.metrics.queueFull)
  return `${lines.join('\n')}\n`
}

/** JSON view suitable for scrapers and human review; no channel URLs or bodies. */
export function renderSlaQueueJsonExport(status: SlaQueueStatus): string {
  return `${JSON.stringify({
    format: 'mcp-aio.sla-queue-metrics',
    formatVersion: 1,
    generatedAt: status.generatedAt,
    counts: status.counts,
    limits: status.limits,
    metrics: status.metrics,
    deadLetterAging: status.deadLetterAging,
  }, null, 2)}\n`
}

export function renderSlaMetricsContent(status: SlaQueueStatus, format: SlaMetricsFormat): { content: string; contentType: string } {
  if (format === 'prometheus') {
    return { content: renderSlaQueuePrometheus(status), contentType: 'text/plain; version=0.0.4; charset=utf-8' }
  }
  return { content: renderSlaQueueJsonExport(status), contentType: 'application/json; charset=utf-8' }
}

export function slaMetricsSigningPayload(input: {
  id: string
  createdAt: string
  format: SlaMetricsFormat
  contentSha256: string
  prevHash: string
}): string {
  return canonicalJson({
    domain: SLA_METRICS_EXPORT_DOMAIN,
    id: input.id,
    createdAt: input.createdAt,
    format: input.format,
    contentSha256: input.contentSha256,
    prevHash: input.prevHash,
  })
}

export function buildSlaMetricsExport(input: SlaMetricsExportBuildInput): {
  file: SlaMetricsExportFile
  chainEntry: SlaMetricsChainEntry
  signingPayload: string
} {
  const { content, contentType } = renderSlaMetricsContent(input.status, input.format)
  const contentSha256 = sha256Hex(content)
  const signingPayload = slaMetricsSigningPayload({
    id: input.id,
    createdAt: input.createdAt,
    format: input.format,
    contentSha256,
    prevHash: input.prevHash,
  })
  const entryHash = sha256Hex(canonicalJson({
    domain: SLA_METRICS_CHAIN_DOMAIN,
    index: input.index,
    id: input.id,
    createdAt: input.createdAt,
    format: input.format,
    contentSha256,
    prevHash: input.prevHash,
    keyId: input.stamp.keyId,
    signature: input.stamp.signature,
    signedAt: input.stamp.signedAt,
  }))
  const file: SlaMetricsExportFile = {
    schemaVersion: 1,
    kind: SLA_METRICS_EXPORT_KIND,
    id: input.id,
    index: input.index,
    createdAt: input.createdAt,
    format: input.format,
    contentType,
    contentSha256,
    chain: { index: input.index, prevHash: input.prevHash, entryHash },
    content,
    signature: input.stamp,
  }
  const chainEntry: SlaMetricsChainEntry = {
    index: input.index,
    id: input.id,
    createdAt: input.createdAt,
    format: input.format,
    contentType,
    contentSha256,
    prevHash: input.prevHash,
    entryHash,
    file: input.filePath,
    keyId: input.stamp.keyId,
    publicKeyFingerprint: input.stamp.publicKeyFingerprint,
    signature: input.stamp.signature,
    signedAt: input.stamp.signedAt,
  }
  return { file, chainEntry, signingPayload }
}

export function verifySlaMetricsExport(raw: unknown): {
  ok: boolean
  contentValid: boolean
  signatureValid: boolean
  chainEntryValid: boolean
  reason: string
} {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
    return { ok: false, contentValid: false, signatureValid: false, chainEntryValid: false, reason: 'invalid_schema' }
  }
  const file = raw as Partial<SlaMetricsExportFile>
  if (
    file.schemaVersion !== 1 || file.kind !== SLA_METRICS_EXPORT_KIND ||
    typeof file.id !== 'string' || typeof file.createdAt !== 'string' ||
    (file.format !== 'prometheus' && file.format !== 'json') ||
    typeof file.content !== 'string' || typeof file.contentSha256 !== 'string' ||
    !file.chain || typeof file.chain.entryHash !== 'string' || typeof file.chain.prevHash !== 'string' ||
    !file.signature || typeof file.signature.signature !== 'string' || typeof file.signature.publicKeyPem !== 'string'
  ) {
    return { ok: false, contentValid: false, signatureValid: false, chainEntryValid: false, reason: 'invalid_schema' }
  }
  const contentValid = sha256Hex(file.content) === file.contentSha256
  let signatureValid = false
  try {
    const payload = slaMetricsSigningPayload({
      id: file.id,
      createdAt: file.createdAt,
      format: file.format,
      contentSha256: file.contentSha256,
      prevHash: file.chain.prevHash,
    })
    signatureValid = cryptoVerify(
      null,
      Buffer.from(payload, 'utf8'),
      createPublicKey(file.signature.publicKeyPem),
      Buffer.from(file.signature.signature, 'base64'),
    )
  } catch {
    signatureValid = false
  }
  const entryHash = sha256Hex(canonicalJson({
    domain: SLA_METRICS_CHAIN_DOMAIN,
    index: file.index,
    id: file.id,
    createdAt: file.createdAt,
    format: file.format,
    contentSha256: file.contentSha256,
    prevHash: file.chain.prevHash,
    keyId: file.signature.keyId,
    signature: file.signature.signature,
    signedAt: file.signature.signedAt,
  }))
  const chainEntryValid = file.chain.index === file.index && entryHash === file.chain.entryHash
  const ok = contentValid && signatureValid && chainEntryValid
  return {
    ok,
    contentValid,
    signatureValid,
    chainEntryValid,
    reason: ok ? 'ok' : !contentValid ? 'content_changed' : !signatureValid ? 'signature_invalid' : 'chain_entry_invalid',
  }
}

/**
 * R533: verify the hash links and (when the signature is stored) entry hashes
 * of a chain slice. A trimmed chain whose first retained entry has index > 1
 * cannot prove the dropped prefix, so it reports `trimmedStart: true` instead
 * of claiming the first prevHash is the genesis zero hash.
 */
export function verifySlaMetricsChain(entries: readonly unknown[]): {
  ok: boolean
  checked: number
  brokenAt: number | null
  reason: string
  trimmedStart: boolean
  firstIndex: number | null
  lastEntryHash: string | null
} {
  if (!Array.isArray(entries)) {
    return { ok: false, checked: 0, brokenAt: null, reason: 'invalid_chain', trimmedStart: false, firstIndex: null, lastEntryHash: null }
  }
  const zeros = '0'.repeat(64)
  if (entries.length === 0) {
    return { ok: true, checked: 0, brokenAt: null, reason: 'ok', trimmedStart: false, firstIndex: null, lastEntryHash: null }
  }
  let previousHash = zeros
  let firstIndex: number | null = null
  let trimmedStart = false
  let lastEntryHash: string | null = null
  for (let i = 0; i < entries.length; i += 1) {
    const raw = entries[i]
    if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
      return { ok: false, checked: i, brokenAt: i, reason: 'invalid_entry', trimmedStart, firstIndex, lastEntryHash }
    }
    const entry = raw as Partial<SlaMetricsChainEntry>
    if (
      typeof entry.index !== 'number' || !Number.isInteger(entry.index) || entry.index < 1 ||
      typeof entry.id !== 'string' || typeof entry.createdAt !== 'string' ||
      (entry.format !== 'prometheus' && entry.format !== 'json') ||
      typeof entry.contentSha256 !== 'string' || typeof entry.prevHash !== 'string' ||
      typeof entry.entryHash !== 'string' || typeof entry.signedAt !== 'string' || typeof entry.keyId !== 'string'
    ) {
      return { ok: false, checked: i, brokenAt: i, reason: 'invalid_entry', trimmedStart, firstIndex, lastEntryHash }
    }
    if (i === 0) {
      firstIndex = entry.index
      if (entry.index === 1) {
        if (entry.prevHash !== zeros) {
          return { ok: false, checked: i, brokenAt: i, reason: 'genesis_prev_hash_mismatch', trimmedStart, firstIndex, lastEntryHash }
        }
      } else {
        trimmedStart = true
      }
    } else {
      if (entry.prevHash !== previousHash) {
        return { ok: false, checked: i, brokenAt: i, reason: 'prev_hash_mismatch', trimmedStart, firstIndex, lastEntryHash }
      }
      const previous = entries[i - 1] as Partial<SlaMetricsChainEntry>
      if (typeof previous.index === 'number' && entry.index !== previous.index + 1) {
        return { ok: false, checked: i, brokenAt: i, reason: 'index_gap', trimmedStart, firstIndex, lastEntryHash }
      }
    }
    if (typeof entry.signature === 'string') {
      const expected = sha256Hex(canonicalJson({
        domain: SLA_METRICS_CHAIN_DOMAIN,
        index: entry.index,
        id: entry.id,
        createdAt: entry.createdAt,
        format: entry.format,
        contentSha256: entry.contentSha256,
        prevHash: entry.prevHash,
        keyId: entry.keyId,
        signature: entry.signature,
        signedAt: entry.signedAt,
      }))
      if (expected !== entry.entryHash) {
        return { ok: false, checked: i, brokenAt: i, reason: 'entry_hash_mismatch', trimmedStart, firstIndex, lastEntryHash }
      }
    }
    previousHash = entry.entryHash
    lastEntryHash = entry.entryHash
  }
  return { ok: true, checked: entries.length, brokenAt: null, reason: 'ok', trimmedStart, firstIndex, lastEntryHash }
}

/** R534: chain entry retention by age and count (oldest first). */
import { SLA_EXPORT_CHAIN_MAX_ENTRIES, SLA_EXPORT_CHAIN_MAX_AGE_MS, SLA_EXPORT_FILE_MAX_COUNT, SLA_EXPORT_DIR_MAX_BYTES, SLA_EXPORT_ORPHAN_MAX_AGE_MS } from './sla-metrics-export-limits.js'
export { SLA_EXPORT_CHAIN_MAX_ENTRIES, SLA_EXPORT_CHAIN_MAX_AGE_MS, SLA_EXPORT_FILE_MAX_COUNT, SLA_EXPORT_DIR_MAX_BYTES, SLA_EXPORT_ORPHAN_MAX_AGE_MS }

export function trimSlaMetricsChain<T extends { id: string; index: number; createdAt: string }>(
  entries: readonly T[],
  nowMs: number,
  options: { maxEntries?: number; maxAgeMs?: number } = {},
): { kept: T[]; dropped: T[]; trimmed: boolean } {
  const maxEntries = options.maxEntries ?? SLA_EXPORT_CHAIN_MAX_ENTRIES
  const maxAgeMs = options.maxAgeMs ?? SLA_EXPORT_CHAIN_MAX_AGE_MS
  const kept: T[] = []
  const dropped: T[] = []
  for (const entry of entries) {
    const createdMs = Date.parse(entry.createdAt)
    if (!Number.isFinite(createdMs) || nowMs - createdMs > maxAgeMs) dropped.push(entry)
    else kept.push(entry)
  }
  while (kept.length > maxEntries) dropped.push(kept.shift()!)
  dropped.sort((a, b) => a.index - b.index)
  return { kept, dropped, trimmed: dropped.length > 0 }
}
