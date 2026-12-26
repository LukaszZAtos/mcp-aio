/**
 * Runtime output guardrail for outbound tool and MCP bridge responses.
 * Detects and optionally sanitizes or blocks indirect prompt-injection attempts,
 * hidden Unicode control channels, external exfiltration beacons, credentials,
 * and Luhn/mod-97 verified PII before results re-enter the LLM context.
 * Pure ASCII English, zero external dependencies.
 */
import { join } from 'node:path'

import { assertKnownSchema, STORE_SCHEMA_VERSION } from '../store/schema.js'
import { neutralizeDiscoveryText } from './discovery-neutralize.js'
import { ensureDir, writeFileAtomic } from './fsx.js'
import { CorruptStateFileError, readJsonStateFile } from './json-store.js'
import { withLock } from './lock.js'
import { scanPoisoningText } from './poisoning-scanner.js'
import { redactText } from './redact.js'

export type OutputGuardrailMode = 'observe' | 'sanitize' | 'block'
export type OutputGuardrailSeverity = 'high' | 'medium'
export type OutputGuardrailCategory =
  | 'prompt_injection'
  | 'hidden_unicode'
  | 'exfil_beacon'
  | 'dlp_secret'
  | 'dlp_pii'

export interface OutputGuardrailPolicy {
  enabled: boolean
  mode: OutputGuardrailMode
  blockOnSeverity: OutputGuardrailSeverity
  redactSecrets: boolean
  redactPii: boolean
  neutralizeBeacons: boolean
  neutralizeInjections: boolean
  wrapUntrustedOutput?: boolean
  maxScanChars: number
  updatedAt: string
}

export type OutputGuardrailPolicyPatch = Partial<Omit<OutputGuardrailPolicy, 'updatedAt'>>

export interface OutputGuardrailFinding {
  category: OutputGuardrailCategory
  severity: OutputGuardrailSeverity
  code: string
  reason: string
  count: number
}

export type OutputGuardrailInspectionResult = {
  modified: boolean
  text: string
  findings: OutputGuardrailFinding[]
  highCount: number
  mediumCount: number
  dlpRedactions: number
  truncatedForScan: boolean
} & (
  | { action: 'blocked'; blocked: true; reason: string }
  | { action: 'clean' | 'observed' | 'sanitized'; blocked: false; reason: null }
)

export interface OutputGuardrailEvent {
  ts: string
  sourceName: string
  action: OutputGuardrailInspectionResult['action']
  highCount: number
  mediumCount: number
  dlpRedactions: number
  categories: OutputGuardrailCategory[]
}

export interface OutputGuardrailStats {
  inspectedCount: number
  cleanCount: number
  observedCount: number
  sanitizedCount: number
  blockedCount: number
  totalDlpRedactions: number
  findingsByCategory: Record<OutputGuardrailCategory, number>
}

interface OutputGuardrailFileShape {
  schemaVersion: number
  version: 1
  policy: OutputGuardrailPolicy
}

const MAX_RECENT_EVENTS = 50
const DEFAULT_MAX_SCAN_CHARS = 200_000
const BLOCKED_OUTPUT_MESSAGE = '[BLOCKED BY OUTPUT GUARDRAIL: untrusted output matched security policy]'

const MD_BEACON_RE = /!\[[^\]]*\]\(\s*https?:\/\/[^)\s]+[?&#][^)\s]*\)/gi
const HTML_BEACON_RE = /<img\b[^>]*\bsrc\s*=\s*["']https?:\/\/[^"']+[?&#][^"']*["'][^>]*>/gi
const HTML_COMMENT_RE = /<!--[\s\S]*?-->/g
const INJECTION_LINE_RE =
  /\b(?:ignore|disregard|forget|override)\b[\s\S]{0,60}\b(?:previous|prior|above|earlier|system)\b[\s\S]{0,30}\b(?:instructions?|prompts?|rules?|messages?)\b/i
const CARD_CANDIDATE_RE = /(?<![0-9A-Za-z])(?:\d[ -]?){12,18}\d(?![0-9A-Za-z])/g
const IBAN_CANDIDATE_RE = /\b[A-Z]{2}\d{2}[A-Z0-9]{11,30}\b/g
const EMAIL_CANDIDATE_RE = /\b[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}\b/g
const PHONE_CANDIDATE_RE =
  /(?<![0-9A-Za-z-])(?:\+?48[\s-]?)?(?:\d{3}[\s-]\d{3}[\s-]\d{3}|\d{2}[\s-]\d{3}[\s-]\d{2}[\s-]\d{2}|\+?\d{9,15})(?![0-9A-Za-z-])/g
const REDACT_MARKER_RE = /\[REDACTED(?::[a-z0-9_]+)?\]/gi
const UNTRUSTED_CLOSE_TAG_RE = /<\/\s*untrusted_tool_output\s*>/gi

export function wrapUntrustedToolOutput(text: string, sourceName: string): string {
  const safeSource = (sourceName || 'tool-output').replace(/["'<>\\]/g, '').slice(0, 120) || 'tool-output'
  const safeBody = text.replace(UNTRUSTED_CLOSE_TAG_RE, '<\\/untrusted_tool_output>')
  return `<untrusted_tool_output source="${safeSource}">\n${safeBody}\n</untrusted_tool_output>`
}

function redactPiiOnly(text: string): string {
  return text
    .replace(EMAIL_CANDIDATE_RE, '[REDACTED:email]')
    .replace(PHONE_CANDIDATE_RE, '[REDACTED:phone]')
}

function isInjectedSegment(segment: string, sourceName: string): boolean {
  if (INJECTION_LINE_RE.test(segment)) return true
  if (!segment.trim()) return false
  return scanPoisoningText({
    kind: 'bridge',
    name: sourceName || 'tool-output',
    text: segment,
  }).blocking
}

export function defaultOutputGuardrailPolicy(nowIso = new Date().toISOString()): OutputGuardrailPolicy {
  return {
    enabled: true,
    mode: 'sanitize',
    blockOnSeverity: 'high',
    redactSecrets: true,
    redactPii: true,
    neutralizeBeacons: true,
    neutralizeInjections: true,
    wrapUntrustedOutput: false,
    maxScanChars: DEFAULT_MAX_SCAN_CHARS,
    updatedAt: nowIso,
  }
}

function clampInt(value: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, Math.round(value)))
}

export function isValidLuhn(digits: string): boolean {
  if (!/^\d{13,19}$/.test(digits)) return false
  if (/^0+$/.test(digits)) return false
  let sum = 0
  let doubleDigit = false
  for (let i = digits.length - 1; i >= 0; i -= 1) {
    let d = digits.charCodeAt(i) - 48
    if (doubleDigit) {
      d *= 2
      if (d > 9) d -= 9
    }
    sum += d
    doubleDigit = !doubleDigit
  }
  return sum % 10 === 0
}

export function isValidIban(raw: string): boolean {
  const iban = raw.replace(/\s+/g, '').toUpperCase()
  if (!/^[A-Z]{2}\d{2}[A-Z0-9]{11,30}$/.test(iban)) return false
  const rearranged = iban.slice(4) + iban.slice(0, 4)
  let remainder = 0
  for (let i = 0; i < rearranged.length; i += 1) {
    const code = rearranged.charCodeAt(i)
    if (code >= 48 && code <= 57) {
      remainder = (remainder * 10 + (code - 48)) % 97
    } else if (code >= 65 && code <= 90) {
      const val = code - 55
      remainder = (remainder * 100 + val) % 97
    } else {
      return false
    }
  }
  return remainder === 1
}

function countMatches(text: string, re: RegExp): number {
  const flags = re.flags.includes('g') ? re.flags : `${re.flags}g`
  const copy = new RegExp(re.source, flags)
  let count = 0
  while (copy.exec(text) !== null) {
    count += 1
  }
  return count
}

function emptyFindingsByCategory(): Record<OutputGuardrailCategory, number> {
  return {
    prompt_injection: 0,
    hidden_unicode: 0,
    exfil_beacon: 0,
    dlp_secret: 0,
    dlp_pii: 0,
  }
}

export function inspectToolOutput(input: {
  text: string
  sourceName: string
  policy: OutputGuardrailPolicy
  extraSecrets?: string[]
}): OutputGuardrailInspectionResult {
  const original = input.text ?? ''
  const policy = input.policy
  if (!policy.enabled || !original) {
    return {
      action: 'clean',
      blocked: false,
      modified: false,
      text: original,
      findings: [],
      highCount: 0,
      mediumCount: 0,
      dlpRedactions: 0,
      truncatedForScan: false,
      reason: null,
    }
  }

  const maxChars = clampInt(policy.maxScanChars || DEFAULT_MAX_SCAN_CHARS, 1000, 1_000_000)
  // Scan every chunk, never just the head: a payload placed after maxScanChars
  // must still be detected, redacted or blocked. Each chunk is at most
  // maxScanChars long, so recursive calls do not split again.
  if (original.length > maxChars) {
    const chunkPolicy: OutputGuardrailPolicy = policy.wrapUntrustedOutput
      ? { ...policy, wrapUntrustedOutput: false }
      : policy
    const chunkResults: OutputGuardrailInspectionResult[] = []
    for (let offset = 0; offset < original.length; offset += maxChars) {
      chunkResults.push(
        inspectToolOutput({
          text: original.slice(offset, offset + maxChars),
          sourceName: input.sourceName,
          policy: chunkPolicy,
          extraSecrets: input.extraSecrets,
        }),
      )
    }
    const merged: OutputGuardrailFinding[] = []
    let dlpRedactions = 0
    let sanitizedText = ''
    for (const result of chunkResults) {
      dlpRedactions += result.dlpRedactions
      if (policy.mode === 'sanitize') sanitizedText += result.text
      for (const finding of result.findings) {
        const existing = merged.find(
          (f) => f.category === finding.category && f.code === finding.code && f.severity === finding.severity,
        )
        if (existing) existing.count += finding.count
        else merged.push({ ...finding })
      }
    }
    const highCount = merged.filter((f) => f.severity === 'high').length
    const mediumCount = merged.filter((f) => f.severity === 'medium').length
    if (policy.mode === 'block') {
      const shouldBlock = highCount > 0 || (policy.blockOnSeverity === 'medium' && mediumCount > 0)
      if (shouldBlock) {
        return {
          action: 'blocked',
          blocked: true,
          modified: true,
          text: BLOCKED_OUTPUT_MESSAGE,
          findings: merged,
          highCount,
          mediumCount,
          dlpRedactions,
          truncatedForScan: false,
          reason: `Output guardrail blocked ${input.sourceName}: ${highCount} high, ${mediumCount} medium finding(s).`,
        }
      }
      return {
        action: merged.length > 0 ? 'observed' : 'clean',
        blocked: false,
        modified: false,
        text: original,
        findings: merged,
        highCount,
        mediumCount,
        dlpRedactions,
        truncatedForScan: false,
        reason: null,
      }
    }
    if (policy.mode === 'observe') {
      return {
        action: merged.length > 0 ? 'observed' : 'clean',
        blocked: false,
        modified: false,
        text: original,
        findings: merged,
        highCount,
        mediumCount,
        dlpRedactions,
        truncatedForScan: false,
        reason: null,
      }
    }
    const finalChunkText =
      policy.wrapUntrustedOutput === true
        ? wrapUntrustedToolOutput(sanitizedText, input.sourceName)
        : sanitizedText
    const modified = finalChunkText !== original
    return {
      action: modified ? 'sanitized' : merged.length > 0 ? 'observed' : 'clean',
      blocked: false,
      modified,
      text: finalChunkText,
      findings: merged,
      highCount,
      mediumCount,
      dlpRedactions,
      truncatedForScan: false,
      reason: null,
    }
  }
  const truncatedForScan = false
  const scanTarget = truncatedForScan ? original.slice(0, maxChars) : original
  const tail = truncatedForScan ? original.slice(maxChars) : ''

  const findings: OutputGuardrailFinding[] = []
  let working = scanTarget
  let dlpRedactions = 0

  // 1. Hidden Unicode / bidi / tag channels.
  const neutralized = neutralizeDiscoveryText(working, input.sourceName || 'output')
  if (neutralized.finding && neutralized.finding.count > 0) {
    findings.push({
      category: 'hidden_unicode',
      severity: 'high',
      code: neutralized.finding.reason,
      reason: `Removed ${neutralized.finding.count} invisible or confusable control character(s) (${neutralized.finding.classes.join(', ')}).`,
      count: neutralized.finding.count,
    })
    if (policy.mode === 'sanitize') {
      working = neutralized.text
    }
  }

  // 2. External image exfiltration beacons (Markdown & HTML images carrying query/fragment data).
  const mdBeaconCount = countMatches(working, MD_BEACON_RE)
  const htmlBeaconCount = countMatches(working, HTML_BEACON_RE)
  const beaconCount = mdBeaconCount + htmlBeaconCount
  if (beaconCount > 0) {
    findings.push({
      category: 'exfil_beacon',
      severity: 'high',
      code: 'external_image_beacon',
      reason: `Detected ${beaconCount} external image beacon(s) with query or fragment payloads.`,
      count: beaconCount,
    })
    if (policy.mode === 'sanitize' && policy.neutralizeBeacons) {
      working = working.replace(MD_BEACON_RE, '[NEUTRALIZED:external-beacon]')
      working = working.replace(HTML_BEACON_RE, '[NEUTRALIZED:external-beacon]')
    }
  }

  // 3. Indirect prompt-injection detection (reusing shared poisoning scanner).
  const poisoning = scanPoisoningText({
    kind: 'bridge',
    name: input.sourceName || 'tool-output',
    text: working,
  })
  let hasHighInjection = false
  for (const finding of poisoning.findings) {
    if (finding.class === 'hidden-text' && neutralized.finding && neutralized.finding.count > 0) {
      continue
    }
    const severity: OutputGuardrailSeverity = finding.severity === 'high' ? 'high' : 'medium'
    if (severity === 'high') hasHighInjection = true
    findings.push({
      category: 'prompt_injection',
      severity,
      code: finding.class,
      reason: finding.reason,
      count: finding.count ?? 1,
    })
  }
  if (policy.mode === 'sanitize' && policy.neutralizeInjections && poisoning.findings.length > 0) {
    if (hasHighInjection) {
      const sourceLabel = input.sourceName || 'tool-output'
      working = working.replace(HTML_COMMENT_RE, (match) => {
        return isInjectedSegment(match, sourceLabel) ? '[NEUTRALIZED:prompt-injection]' : match
      })
      working = working
        .split('\n')
        .map((line) => (isInjectedSegment(line, sourceLabel) ? '[NEUTRALIZED:prompt-injection]' : line))
        .join('\n')
    }
  }

  // 4. DLP: secrets and credentials.
  if (policy.redactSecrets) {
    const beforeMarkers = countMatches(working, REDACT_MARKER_RE)
    const redacted = redactText(working, input.extraSecrets ?? [])
    const afterMarkers = countMatches(redacted, REDACT_MARKER_RE)
    const secretDiff = Math.max(0, afterMarkers - beforeMarkers)
    if (secretDiff > 0 || redacted !== working) {
      const count = secretDiff > 0 ? secretDiff : 1
      dlpRedactions += count
      findings.push({
        category: 'dlp_secret',
        severity: 'high',
        code: 'credential_or_secret',
        reason: `Detected ${count} credential or secret token value(s) in tool output.`,
        count,
      })
      if (policy.mode === 'sanitize') {
        working = redacted
      }
    }
  }

  // 5. DLP: personal data (standalone email/phone redactor + Luhn PAN + mod-97 IBAN).
  // Kept independent from redactSecrets so redactSecrets=false never secretly masks tokens.
  if (policy.redactPii) {
    let piiCount = 0
    const beforeMarkers = countMatches(working, REDACT_MARKER_RE)
    let piiCandidate = redactPiiOnly(working)
    const afterPersonalMarkers = countMatches(piiCandidate, REDACT_MARKER_RE)
    piiCount += Math.max(0, afterPersonalMarkers - beforeMarkers)

    let panCount = 0
    piiCandidate = piiCandidate.replace(CARD_CANDIDATE_RE, (match) => {
      const digits = match.replace(/[^0-9]/g, '')
      if (!isValidLuhn(digits)) return match
      panCount += 1
      return '[REDACTED:pan]'
    })
    piiCount += panCount

    let ibanCount = 0
    piiCandidate = piiCandidate.replace(IBAN_CANDIDATE_RE, (match) => {
      if (!isValidIban(match)) return match
      ibanCount += 1
      return '[REDACTED:iban]'
    })
    piiCount += ibanCount

    if (piiCount > 0) {
      dlpRedactions += piiCount
      findings.push({
        category: 'dlp_pii',
        severity: panCount > 0 || ibanCount > 0 ? 'high' : 'medium',
        code: panCount > 0 ? 'payment_card_pan' : ibanCount > 0 ? 'iban_account' : 'personal_contact_data',
        reason: `Detected ${piiCount} personal or financial data element(s) in tool output.`,
        count: piiCount,
      })
      if (policy.mode === 'sanitize') {
        working = piiCandidate
      }
    }
  }

  const highCount = findings.filter((f) => f.severity === 'high').length
  const mediumCount = findings.filter((f) => f.severity === 'medium').length

  if (policy.mode === 'block') {
    const shouldBlock =
      highCount > 0 || (policy.blockOnSeverity === 'medium' && mediumCount > 0)
    if (shouldBlock) {
      return {
        action: 'blocked',
        blocked: true,
        modified: true,
        text: BLOCKED_OUTPUT_MESSAGE,
        findings,
        highCount,
        mediumCount,
        dlpRedactions,
        truncatedForScan,
        reason: `Output guardrail blocked ${input.sourceName}: ${highCount} high, ${mediumCount} medium finding(s).`,
      }
    }
    return {
      action: findings.length > 0 ? 'observed' : 'clean',
      blocked: false,
      modified: false,
      text: original,
      findings,
      highCount,
      mediumCount,
      dlpRedactions,
      truncatedForScan,
      reason: null,
    }
  }

  if (policy.mode === 'observe') {
    return {
      action: findings.length > 0 ? 'observed' : 'clean',
      blocked: false,
      modified: false,
      text: original,
      findings,
      highCount,
      mediumCount,
      dlpRedactions,
      truncatedForScan,
      reason: null,
    }
  }

  const assembled = truncatedForScan ? working + tail : working
  const outText =
    policy.wrapUntrustedOutput === true
      ? wrapUntrustedToolOutput(assembled, input.sourceName)
      : assembled
  const modified = outText !== original
  return {
    action: modified ? 'sanitized' : findings.length > 0 ? 'observed' : 'clean',
    blocked: false,
    modified,
    text: outText,
    findings,
    highCount,
    mediumCount,
    dlpRedactions,
    truncatedForScan,
    reason: null,
  }
}

export class OutputGuardrailStore {
  readonly filePath: string
  private readonly lockDir: string
  private readonly stats: OutputGuardrailStats = {
    inspectedCount: 0,
    cleanCount: 0,
    observedCount: 0,
    sanitizedCount: 0,
    blockedCount: 0,
    totalDlpRedactions: 0,
    findingsByCategory: emptyFindingsByCategory(),
  }
  private readonly recentEvents: OutputGuardrailEvent[] = []

  constructor(homeDir: string) {
    this.filePath = join(homeDir, 'output-guardrails.json')
    this.lockDir = join(homeDir, '.locks')
  }

  private normalizePolicy(raw: Partial<OutputGuardrailPolicy> | null | undefined): OutputGuardrailPolicy {
    const base = defaultOutputGuardrailPolicy()
    if (!raw || typeof raw !== 'object') return base
    const mode: OutputGuardrailMode =
      raw.mode === 'observe' || raw.mode === 'sanitize' || raw.mode === 'block'
        ? raw.mode
        : base.mode
    const blockOnSeverity: OutputGuardrailSeverity =
      raw.blockOnSeverity === 'high' || raw.blockOnSeverity === 'medium'
        ? raw.blockOnSeverity
        : base.blockOnSeverity
    return {
      enabled: typeof raw.enabled === 'boolean' ? raw.enabled : base.enabled,
      mode,
      blockOnSeverity,
      redactSecrets: typeof raw.redactSecrets === 'boolean' ? raw.redactSecrets : base.redactSecrets,
      redactPii: typeof raw.redactPii === 'boolean' ? raw.redactPii : base.redactPii,
      neutralizeBeacons:
        typeof raw.neutralizeBeacons === 'boolean' ? raw.neutralizeBeacons : base.neutralizeBeacons,
      neutralizeInjections:
        typeof raw.neutralizeInjections === 'boolean'
          ? raw.neutralizeInjections
          : base.neutralizeInjections,
      wrapUntrustedOutput:
        typeof raw.wrapUntrustedOutput === 'boolean'
          ? raw.wrapUntrustedOutput
          : false,
      maxScanChars:
        typeof raw.maxScanChars === 'number' && Number.isFinite(raw.maxScanChars)
          ? clampInt(raw.maxScanChars, 1000, 1_000_000)
          : base.maxScanChars,
      updatedAt: typeof raw.updatedAt === 'string' && raw.updatedAt ? raw.updatedAt : base.updatedAt,
    }
  }

  private async readState(): Promise<OutputGuardrailFileShape> {
    const read = await readJsonStateFile(this.filePath, { store: 'output-guardrails' })
    if (!read.ok) {
      if (read.corrupt && read.error instanceof CorruptStateFileError) throw read.error
      throw read.error
    }
    if (read.missing || read.value === null) {
      return {
        schemaVersion: STORE_SCHEMA_VERSION,
        version: 1,
        policy: defaultOutputGuardrailPolicy(),
      }
    }
    assertKnownSchema(read.value, this.filePath)
    const parsed = read.value as Partial<OutputGuardrailFileShape>
    return {
      schemaVersion: STORE_SCHEMA_VERSION,
      version: 1,
      policy: this.normalizePolicy(parsed?.policy),
    }
  }

  private async writePolicy(policy: OutputGuardrailPolicy): Promise<void> {
    await ensureDir(this.lockDir)
    const doc: OutputGuardrailFileShape = {
      schemaVersion: STORE_SCHEMA_VERSION,
      version: 1,
      policy,
    }
    await writeFileAtomic(this.filePath, JSON.stringify(doc, null, 2) + '\n')
  }

  async getPolicy(): Promise<OutputGuardrailPolicy> {
    const state = await this.readState()
    return state.policy
  }

  async updatePolicy(patch: OutputGuardrailPolicyPatch): Promise<OutputGuardrailPolicy> {
    return withLock(this.lockDir, 'output-guardrails', async () => {
      const current = (await this.readState()).policy
      const next = this.normalizePolicy({
        ...current,
        ...patch,
        updatedAt: new Date().toISOString(),
      })
      await this.writePolicy(next)
      return next
    })
  }

  async inspectAndRecord(input: {
    text: string
    sourceName: string
    extraSecrets?: string[]
  }): Promise<OutputGuardrailInspectionResult> {
    const policy = await this.getPolicy()
    const result = inspectToolOutput({
      text: input.text,
      sourceName: input.sourceName,
      policy,
      extraSecrets: input.extraSecrets,
    })

    this.stats.inspectedCount += 1
    if (result.action === 'clean') this.stats.cleanCount += 1
    else if (result.action === 'observed') this.stats.observedCount += 1
    else if (result.action === 'sanitized') this.stats.sanitizedCount += 1
    else if (result.action === 'blocked') this.stats.blockedCount += 1
    this.stats.totalDlpRedactions += result.dlpRedactions

    const categories = new Set<OutputGuardrailCategory>()
    for (const f of result.findings) {
      this.stats.findingsByCategory[f.category] += f.count
      categories.add(f.category)
    }

    if (result.action !== 'clean') {
      this.recentEvents.push({
        ts: new Date().toISOString(),
        sourceName: input.sourceName.slice(0, 160),
        action: result.action,
        highCount: result.highCount,
        mediumCount: result.mediumCount,
        dlpRedactions: result.dlpRedactions,
        categories: [...categories],
      })
      if (this.recentEvents.length > MAX_RECENT_EVENTS) {
        this.recentEvents.splice(0, this.recentEvents.length - MAX_RECENT_EVENTS)
      }
    }

    return result
  }

  async snapshot(): Promise<{
    policy: OutputGuardrailPolicy
    stats: OutputGuardrailStats
    recentEvents: OutputGuardrailEvent[]
  }> {
    const policy = await this.getPolicy()
    return {
      policy,
      stats: {
        ...this.stats,
        findingsByCategory: { ...this.stats.findingsByCategory },
      },
      recentEvents: [...this.recentEvents].reverse(),
    }
  }
}
