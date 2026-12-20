/**
 * A signed audit bundle: one file an operator can hand to somebody who has no
 * access to this machine.
 *
 * The console already shows the trace, the consents, the outcome ledger and the
 * costs, but that view stops at the screen. This module packs those records, the
 * hashes of the state files they came from and the cost receipts into one JSON
 * document, signs it with the Ed25519 key the snapshots already use, and proves
 * itself offline: the reader needs the file, nothing else.
 *
 * Every record carries its own SHA-256, so a changed byte names the record it
 * changed. A content digest and an event-root digest bind the whole set, the
 * signature covers those, and a final byte-for-byte comparison of the file
 * against the canonical form catches an edit that only touched whitespace.
 */
import { createPublicKey, verify as cryptoVerify } from 'node:crypto'

import { canonicalJson, sha256Hex } from '../lib/canonical.js'

export const AUDIT_BUNDLE_FORMAT = 'mcp-aio.audit-bundle'
export const AUDIT_BUNDLE_VERSION = 1
export const AUDIT_BUNDLE_DOMAIN = 'mcp-aio.audit-bundle.v1'
/** The acceptance size for 1 000 events; a bigger file is refused, not trimmed. */
export const AUDIT_BUNDLE_MAX_BYTES = 5_000_000
export const AUDIT_MAX_EVENTS = 5_000

export type AuditSection = 'trace' | 'outcome' | 'consent' | 'receipt'

export interface AuditEventDigest {
  index: number
  section: AuditSection
  id: string
  sha256: string
}

export interface AuditFileHash {
  path: string
  bytes: number | null
  sha256: string | null
  missing: boolean
}

export interface AuditCostSummary {
  receipts: number
  totalUsd: number
  totalTokens: number
  byModel: Array<{ model: string; calls: number; usd: number; tokens: number }>
}

export interface AuditPoisoningFinding {
  surface: string
  name: string
  class: string
  severity: string
  reason: string
  code?: string
  count?: number
  classes?: string[]
}

export interface AuditPoisoningSummary {
  warnOnly: true
  tools: number
  skills: number
  bridgeTools: number
  blocking: number
  warnings: number
  findings: AuditPoisoningFinding[]
}

export interface AuditSignatureStamp {
  keyId: string
  publicKeyFingerprint: string
  publicKeyPem: string
  signature: string
  signedAt: string
}

export interface AuditBundleIntegrity {
  hashAlgorithm: 'SHA-256'
  eventDigests: AuditEventDigest[]
  eventRoot: string
  contentDigest: string
  signature: {
    algorithm: 'Ed25519'
    keyId: string
    publicKeyFingerprint: string
    publicKeyPem: string
    signature: string
    signedAt: string
  }
}

export interface AuditBundle {
  format: typeof AUDIT_BUNDLE_FORMAT
  formatVersion: typeof AUDIT_BUNDLE_VERSION
  id: string
  createdAt: string
  createdBy: { agent: string; sessionId: string }
  window: { since: string | null; until: string | null }
  counts: {
    traces: number
    outcomes: number
    consents: number
    receipts: number
    files: number
    events: number
  }
  costs: AuditCostSummary
  files: AuditFileHash[]
  traces: Array<Record<string, unknown>>
  outcomes: Array<Record<string, unknown>>
  consents: Array<Record<string, unknown>>
  receipts: Array<Record<string, unknown>>
  /** R219: warn-only tool/skill/bridge description scan. */
  poisoning?: AuditPoisoningSummary
  integrity: AuditBundleIntegrity
}

/** A bundle before the signature is added: everything the payload covers. */
export interface AuditBundleBody {
  format: typeof AUDIT_BUNDLE_FORMAT
  formatVersion: typeof AUDIT_BUNDLE_VERSION
  id: string
  createdAt: string
  createdBy: { agent: string; sessionId: string }
  window: { since: string | null; until: string | null }
  counts: AuditBundle['counts']
  costs: AuditCostSummary
  files: AuditFileHash[]
  traces: Array<Record<string, unknown>>
  outcomes: Array<Record<string, unknown>>
  consents: Array<Record<string, unknown>>
  receipts: Array<Record<string, unknown>>
  poisoning?: AuditPoisoningSummary
  integrity: Omit<AuditBundleIntegrity, 'signature'>
}

export interface AuditBundleSource {
  id: string
  createdAt: string
  createdBy: { agent: string; sessionId: string }
  window: { since: string | null; until: string | null }
  traces: Array<Record<string, unknown>>
  outcomes: Array<Record<string, unknown>>
  consents: Array<Record<string, unknown>>
  receipts: Array<Record<string, unknown>>
  files: AuditFileHash[]
  poisoning?: AuditPoisoningSummary
}

export interface AuditVerificationChangedEvent {
  index: number
  section: string
  id: string
  problem: 'digest_mismatch' | 'missing' | 'extra'
}

export interface AuditVerification {
  bundleId: string | null
  format: string | null
  formatVersion: number | null
  valid: boolean
  code: string | null
  reason: string
  checkedAt: string
  sizeBytes: number
  signatureValid: boolean
  contentValid: boolean
  bytesValid: boolean
  keyId: string | null
  publicKeyFingerprint: string | null
  counts: AuditBundle['counts'] | null
  poisoning: AuditPoisoningSummary | null
  events: number
  changedEvents: AuditVerificationChangedEvent[]
  computed: { contentDigest: string | null; eventRoot: string | null }
  recorded: { contentDigest: string | null; eventRoot: string | null }
}

export const AUDIT_VERIFY_CODES = {
  unreadable: 'AUDIT_BUNDLE_UNREADABLE',
  unsupported: 'AUDIT_BUNDLE_FORMAT_UNSUPPORTED',
  contentChanged: 'AUDIT_CONTENT_CHANGED',
  signatureInvalid: 'AUDIT_SIGNATURE_INVALID',
  bytesChanged: 'AUDIT_BYTES_CHANGED',
  notFound: 'AUDIT_BUNDLE_NOT_FOUND',
  tooLarge: 'AUDIT_BUNDLE_TOO_LARGE',
} as const

function recordId(section: AuditSection, record: Record<string, unknown>, index: number): string {
  const id = record?.id
  if (typeof id === 'string' && id.trim()) return id
  return `${section}_${index}`
}

function eventDigestsOf(
  traces: Array<Record<string, unknown>>,
  outcomes: Array<Record<string, unknown>>,
  consents: Array<Record<string, unknown>>,
  receipts: Array<Record<string, unknown>>,
): AuditEventDigest[] {
  const sections: Array<[AuditSection, Array<Record<string, unknown>>]> = [
    ['trace', traces],
    ['outcome', outcomes],
    ['consent', consents],
    ['receipt', receipts],
  ]
  const digests: AuditEventDigest[] = []
  let index = 0
  for (const [section, records] of sections) {
    for (const record of records) {
      digests.push({
        index,
        section,
        id: recordId(section, record, index),
        sha256: sha256Hex(canonicalJson(record)),
      })
      index += 1
    }
  }
  return digests
}

function costsOf(receipts: Array<Record<string, unknown>>): AuditCostSummary {
  const byModel = new Map<string, { model: string; calls: number; usd: number; tokens: number }>()
  let totalUsd = 0
  let totalTokens = 0
  for (const receipt of receipts) {
    const model = typeof receipt.model === 'string' ? receipt.model : '(unknown model)'
    const usd = typeof receipt.costUsd === 'number' && Number.isFinite(receipt.costUsd) ? receipt.costUsd : 0
    const tokensIn = typeof receipt.tokensIn === 'number' ? receipt.tokensIn : 0
    const tokensOut = typeof receipt.tokensOut === 'number' ? receipt.tokensOut : 0
    const entry = byModel.get(model) ?? { model, calls: 0, usd: 0, tokens: 0 }
    entry.calls += 1
    entry.usd += usd
    entry.tokens += tokensIn + tokensOut
    byModel.set(model, entry)
    totalUsd += usd
    totalTokens += tokensIn + tokensOut
  }
  return {
    receipts: receipts.length,
    totalUsd: Number(totalUsd.toFixed(6)),
    totalTokens,
    byModel: [...byModel.values()]
      .map((entry) => ({ ...entry, usd: Number(entry.usd.toFixed(6)) }))
      .sort((a, b) => b.usd - a.usd || a.model.localeCompare(b.model)),
  }
}

/** The exact text the signature covers, rebuilt from the fields it protects. */
export function auditSigningPayload(bundle: {
  format: string
  formatVersion: number
  id: string
  createdAt: string
  createdBy: { agent: string; sessionId: string }
  window: { since: string | null; until: string | null }
  counts: AuditBundle['counts']
  contentDigest: string
  eventRoot: string
}): string {
  return canonicalJson({
    domain: AUDIT_BUNDLE_DOMAIN,
    format: bundle.format,
    formatVersion: bundle.formatVersion,
    id: bundle.id,
    createdAt: bundle.createdAt,
    createdBy: bundle.createdBy,
    window: bundle.window,
    counts: bundle.counts,
    contentDigest: bundle.contentDigest,
    eventRoot: bundle.eventRoot,
  })
}

export function prepareAuditBundle(source: AuditBundleSource): {
  body: AuditBundleBody
  signingPayload: string
  contentDigest: string
  eventRoot: string
} {
  const eventDigests = eventDigestsOf(source.traces, source.outcomes, source.consents, source.receipts)
  const eventRoot = sha256Hex(canonicalJson(eventDigests))
  const costs = costsOf(source.receipts)
  const poisoning = source.poisoning
  const contentDigest = sha256Hex(
    canonicalJson({
      files: source.files,
      costs,
      traces: source.traces,
      outcomes: source.outcomes,
      consents: source.consents,
      receipts: source.receipts,
      ...(poisoning ? { poisoning } : {}),
    }),
  )
  const counts = {
    traces: source.traces.length,
    outcomes: source.outcomes.length,
    consents: source.consents.length,
    receipts: source.receipts.length,
    files: source.files.length,
    events: eventDigests.length,
  }
  const body: AuditBundleBody = {
    format: AUDIT_BUNDLE_FORMAT,
    formatVersion: AUDIT_BUNDLE_VERSION,
    id: source.id,
    createdAt: source.createdAt,
    createdBy: source.createdBy,
    window: source.window,
    counts,
    costs,
    files: source.files,
    traces: source.traces,
    outcomes: source.outcomes,
    consents: source.consents,
    receipts: source.receipts,
    ...(poisoning ? { poisoning } : {}),
    integrity: {
      hashAlgorithm: 'SHA-256',
      eventDigests,
      eventRoot,
      contentDigest,
    },
  }
  return {
    body,
    signingPayload: auditSigningPayload({
      format: body.format,
      formatVersion: body.formatVersion,
      id: body.id,
      createdAt: body.createdAt,
      createdBy: body.createdBy,
      window: body.window,
      counts: body.counts,
      contentDigest,
      eventRoot,
    }),
    contentDigest,
    eventRoot,
  }
}

export function sealAuditBundle(body: AuditBundleBody, stamp: AuditSignatureStamp): AuditBundle {
  return {
    ...body,
    integrity: {
      ...body.integrity,
      signature: {
        algorithm: 'Ed25519',
        keyId: stamp.keyId,
        publicKeyFingerprint: stamp.publicKeyFingerprint,
        publicKeyPem: stamp.publicKeyPem,
        signature: stamp.signature,
        signedAt: stamp.signedAt,
      },
    },
  }
}

/** The bytes that go to disk: canonical JSON and one newline. */
export function serializeAuditBundle(bundle: AuditBundle): string {
  return `${canonicalJson(bundle)}\n`
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return Boolean(value) && typeof value === 'object' && !Array.isArray(value)
}

function recordsOf(value: unknown): Array<Record<string, unknown>> {
  if (!Array.isArray(value)) return []
  return value.filter(isRecord)
}

/**
 * Verify a bundle offline: no store, no home, no signature key. Everything the
 * check needs is in the text, and the result names the event that changed.
 */
export function verifyAuditBundle(rawText: string, now = new Date().toISOString()): AuditVerification {
  const sizeBytes = Buffer.byteLength(rawText, 'utf8')
  const base: AuditVerification = {
    bundleId: null,
    format: null,
    formatVersion: null,
    valid: false,
    code: null,
    reason: '',
    checkedAt: now,
    sizeBytes,
    signatureValid: false,
    contentValid: false,
    bytesValid: false,
    keyId: null,
    publicKeyFingerprint: null,
    counts: null,
    poisoning: null,
    events: 0,
    changedEvents: [],
    computed: { contentDigest: null, eventRoot: null },
    recorded: { contentDigest: null, eventRoot: null },
  }

  let parsed: unknown
  try {
    parsed = JSON.parse(rawText)
  } catch {
    return {
      ...base,
      code: AUDIT_VERIFY_CODES.unreadable,
      reason: 'The file is not JSON, so nothing in it can be trusted.',
    }
  }
  if (!isRecord(parsed)) {
    return {
      ...base,
      code: AUDIT_VERIFY_CODES.unreadable,
      reason: 'The file is JSON but not an object, so it is not an audit bundle.',
    }
  }
  const format = typeof parsed.format === 'string' ? parsed.format : null
  const formatVersion = typeof parsed.formatVersion === 'number' ? parsed.formatVersion : null
  const integrity = isRecord(parsed.integrity) ? parsed.integrity : null
  const signed = integrity && isRecord(integrity.signature) ? integrity.signature : null
  const poisoning = isRecord(parsed.poisoning) ? (parsed.poisoning as unknown as AuditPoisoningSummary) : null
  const withHeader: AuditVerification = {
    ...base,
    bundleId: typeof parsed.id === 'string' ? parsed.id : null,
    format,
    formatVersion,
    keyId: signed && typeof signed.keyId === 'string' ? signed.keyId : null,
    publicKeyFingerprint:
      signed && typeof signed.publicKeyFingerprint === 'string' ? signed.publicKeyFingerprint : null,
    counts: isRecord(parsed.counts) ? (parsed.counts as AuditBundle['counts']) : null,
    poisoning,
  }
  if (format !== AUDIT_BUNDLE_FORMAT) {
    return {
      ...withHeader,
      code: AUDIT_VERIFY_CODES.unsupported,
      reason: `The file says format "${format ?? '(none)'}"; this verifier reads "${AUDIT_BUNDLE_FORMAT}".`,
    }
  }
  if (formatVersion !== AUDIT_BUNDLE_VERSION) {
    return {
      ...withHeader,
      code: AUDIT_VERIFY_CODES.unsupported,
      reason: `The file says version ${formatVersion ?? '(none)'}; this verifier reads version ${AUDIT_BUNDLE_VERSION}.`,
    }
  }
  if (!integrity || !signed) {
    return {
      ...withHeader,
      code: AUDIT_VERIFY_CODES.unreadable,
      reason: 'The bundle has no integrity block or no signature, so it proves nothing.',
    }
  }

  const traces = recordsOf(parsed.traces)
  const outcomes = recordsOf(parsed.outcomes)
  const consents = recordsOf(parsed.consents)
  const receipts = recordsOf(parsed.receipts)
  const computedDigests = eventDigestsOf(traces, outcomes, consents, receipts)
  const recordedDigests = (Array.isArray(integrity.eventDigests) ? integrity.eventDigests : []).filter(isRecord)

  const changedEvents: AuditVerificationChangedEvent[] = []
  const recordedByKey = new Map<string, AuditEventDigest>()
  for (const entry of recordedDigests) {
    const section = typeof entry.section === 'string' ? entry.section : 'unknown'
    const index = typeof entry.index === 'number' ? entry.index : -1
    recordedByKey.set(`${section}:${index}`, {
      index,
      section: section as AuditSection,
      id: typeof entry.id === 'string' ? entry.id : `${section}_${index}`,
      sha256: typeof entry.sha256 === 'string' ? entry.sha256 : '',
    })
  }
  const seen = new Set<string>()
  for (const entry of computedDigests) {
    const key = `${entry.section}:${entry.index}`
    seen.add(key)
    const recorded = recordedByKey.get(key)
    if (!recorded) {
      changedEvents.push({ index: entry.index, section: entry.section, id: entry.id, problem: 'extra' })
      continue
    }
    if (recorded.sha256 !== entry.sha256 || recorded.id !== entry.id) {
      changedEvents.push({ index: entry.index, section: entry.section, id: recorded.id, problem: 'digest_mismatch' })
    }
  }
  for (const [key, recorded] of recordedByKey) {
    if (seen.has(key)) continue
    changedEvents.push({ index: recorded.index, section: recorded.section, id: recorded.id, problem: 'missing' })
  }
  changedEvents.sort((a, b) => a.index - b.index)

  const costs = (() => {
    const source = isRecord(parsed.costs) ? parsed.costs : {}
    return {
      receipts: typeof source.receipts === 'number' ? source.receipts : receipts.length,
      totalUsd: typeof source.totalUsd === 'number' ? source.totalUsd : 0,
      totalTokens: typeof source.totalTokens === 'number' ? source.totalTokens : 0,
      byModel: Array.isArray(source.byModel) ? source.byModel : [],
    }
  })()
  const files = Array.isArray(parsed.files) ? parsed.files.filter(isRecord) : []
  const computedContentDigest = sha256Hex(
    canonicalJson({ files, costs, traces, outcomes, consents, receipts, ...(poisoning ? { poisoning } : {}) }),
  )
  const computedEventRoot = sha256Hex(canonicalJson(computedDigests))
  const recordedContentDigest = typeof integrity.contentDigest === 'string' ? integrity.contentDigest : null
  const recordedEventRoot = typeof integrity.eventRoot === 'string' ? integrity.eventRoot : null

  const contentValid =
    changedEvents.length === 0 &&
    computedContentDigest === recordedContentDigest &&
    computedEventRoot === recordedEventRoot

  let signatureValid = false
  const counts = isRecord(parsed.counts) ? (parsed.counts as AuditBundle['counts']) : null
  try {
    if (
      counts &&
      typeof parsed.id === 'string' &&
      typeof parsed.createdAt === 'string' &&
      isRecord(parsed.createdBy) &&
      isRecord(parsed.window) &&
      recordedContentDigest &&
      recordedEventRoot &&
      typeof signed.publicKeyPem === 'string' &&
      typeof signed.signature === 'string'
    ) {
      const payload = auditSigningPayload({
        format: AUDIT_BUNDLE_FORMAT,
        formatVersion: AUDIT_BUNDLE_VERSION,
        id: parsed.id,
        createdAt: parsed.createdAt,
        createdBy: parsed.createdBy as { agent: string; sessionId: string },
        window: parsed.window as { since: string | null; until: string | null },
        counts,
        contentDigest: recordedContentDigest,
        eventRoot: recordedEventRoot,
      })
      signatureValid = cryptoVerify(
        null,
        Buffer.from(payload, 'utf8'),
        createPublicKey(signed.publicKeyPem),
        Buffer.from(signed.signature, 'base64url'),
      )
    }
  } catch {
    signatureValid = false
  }

  // The file is written as canonical JSON, so a byte that changed only its
  // layout produces a different text and no content digests move.
  const bytesValid = canonicalJson(parsed) === rawText.replace(/\n$/, '')

  let code: string | null = null
  let reason = 'The signature, the record digests and the file bytes all match.'
  if (!contentValid) {
    code = AUDIT_VERIFY_CODES.contentChanged
    const first = changedEvents[0]
    reason = first
      ? `${changedEvents.length} record(s) changed; the first is ${first.section}[${first.index}] (${first.id}, ${first.problem}).`
      : 'A content digest or the event root does not match the signed value.'
  } else if (!signatureValid) {
    code = AUDIT_VERIFY_CODES.signatureInvalid
    reason = 'The Ed25519 signature does not verify with the public key in the bundle.'
  } else if (!bytesValid) {
    code = AUDIT_VERIFY_CODES.bytesChanged
    reason = 'The file is not the canonical text that was signed, so a byte changed outside the records.'
  }

  return {
    ...withHeader,
    valid: code === null,
    code,
    reason,
    signatureValid,
    contentValid,
    bytesValid,
    counts,
    events: computedDigests.length,
    changedEvents,
    computed: { contentDigest: computedContentDigest, eventRoot: computedEventRoot },
    recorded: { contentDigest: recordedContentDigest, eventRoot: recordedEventRoot },
  }
}
