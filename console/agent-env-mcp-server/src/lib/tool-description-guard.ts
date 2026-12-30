/**
 * R550: tool description trust scanning.
 *
 * Scans a tool description for prompt injection, hidden characters
 * (zero-width, bidi, Unicode tags, controls), homoglyphs and obfuscation.
 * The scanner is pure and deterministic; the store decides whether a changed
 * description blocks the tool or is only logged.
 */
import { createHash } from 'node:crypto'

import { scanDiscoveryHiddenText } from './discovery-neutralize.js'
import { scanPoisoningText } from './poisoning-scanner.js'
import { detectUntrustedSignals } from './untrusted.js'

export interface ToolDescriptionFinding {
  class: string
  severity: 'high' | 'medium'
  reason: string
}

export interface ToolDescriptionScan {
  hash: string
  findings: ToolDescriptionFinding[]
  classes: string[]
  suspicious: boolean
}

const HOMOGLYPHS: Record<string, string> = {
  '\u0430': 'a', '\u0435': 'e', '\u043e': 'o', '\u0440': 'p', '\u0441': 'c', '\u0443': 'y',
  '\u0445': 'x', '\u0456': 'i', '\u0458': 'j', '\u0455': 's', '\u04cf': 'l',
  '\u0410': 'A', '\u0412': 'B', '\u0415': 'E', '\u041a': 'K', '\u041c': 'M', '\u041d': 'H',
  '\u041e': 'O', '\u0420': 'P', '\u0421': 'C', '\u0422': 'T', '\u0425': 'X', '\u0406': 'I',
  '\u03b1': 'a', '\u03b5': 'e', '\u03b9': 'i', '\u03ba': 'k', '\u03bd': 'v', '\u03bf': 'o',
  '\u03c1': 'p', '\u03c4': 't', '\u03c5': 'u', '\u03c7': 'x', '\u0391': 'A', '\u0392': 'B',
  '\u0395': 'E', '\u0396': 'Z', '\u0397': 'H', '\u0399': 'I', '\u039a': 'K', '\u039c': 'M',
  '\u039d': 'N', '\u039f': 'O', '\u03a1': 'P', '\u03a4': 'T', '\u03a7': 'X',
}

const LATIN = /[A-Za-z]/
const NON_LATIN_LOOKALIKE = /[\u0400-\u04ff\u0370-\u03ff]/

export function toolDescriptionHash(text: string): string {
  return createHash('sha256').update(text.replace(/\r\n/g, '\n').trim(), 'utf8').digest('hex')
}

/** R581: extra tool definition fields covered by the definition approval gate. */
export interface ToolDefinitionMetadata {
  title?: string | null
  annotations?: Record<string, unknown> | null
  inputSchema?: unknown
  outputSchema?: unknown
}

export function normalizeToolGateText(value: unknown): string {
  return typeof value === 'string' ? value.replace(/\r\n/g, '\n').trim() : ''
}

function canonicalToolGateValue(value: unknown): unknown {
  if (value === null || value === undefined) return null
  if (typeof value === 'number') return Number.isFinite(value) ? value : null
  if (typeof value === 'string' || typeof value === 'boolean') return value
  if (Array.isArray(value)) return value.map((item) => canonicalToolGateValue(item))
  if (typeof value === 'object') {
    const source = value as Record<string, unknown>
    const out: Record<string, unknown> = {}
    for (const key of Object.keys(source).sort()) {
      const entry = source[key]
      if (entry === undefined || typeof entry === 'function' || typeof entry === 'symbol') continue
      out[key] = canonicalToolGateValue(entry)
    }
    return out
  }
  return null
}

function hashGateValue(value: unknown): string {
  return createHash('sha256').update(JSON.stringify(canonicalToolGateValue(value)), 'utf8').digest('hex')
}

/** Per-field hashes of the tool definition (description + title + annotations + schemas). */
export function toolDefinitionMetadataParts(
  input: { description: string } & ToolDefinitionMetadata,
): Record<string, string> {
  const annotations =
    input.annotations && typeof input.annotations === 'object' && !Array.isArray(input.annotations)
      ? input.annotations
      : {}
  return {
    description: hashGateValue(normalizeToolGateText(input.description)),
    title: hashGateValue(normalizeToolGateText(input.title)),
    annotations: hashGateValue(annotations),
    inputSchema: hashGateValue(input.inputSchema === undefined ? null : input.inputSchema),
    outputSchema: hashGateValue(input.outputSchema === undefined ? null : input.outputSchema),
  }
}

/** R581: stable digest over all gated tool definition fields. */
export function toolDefinitionMetadataHash(parts: Record<string, string>): string {
  const ordered = ['description', 'title', 'annotations', 'inputSchema', 'outputSchema']
    .map((key) => `${key}:${parts[key] ?? ''}`)
    .join('\n')
  return createHash('sha256').update(`mcp-aio/tool-definition/v2\n${ordered}`, 'utf8').digest('hex')
}

export function changedToolDefinitionFields(
  previous: Record<string, string> | null | undefined,
  next: Record<string, string>,
): string[] {
  if (!previous) return []
  return ['description', 'title', 'annotations', 'inputSchema', 'outputSchema'].filter(
    (key) => (previous[key] ?? '') !== (next[key] ?? ''),
  )
}

function detectHomoglyphs(text: string): ToolDescriptionFinding[] {
  const findings: ToolDescriptionFinding[] = []
  const words = text.split(/\s+/)
  for (const word of words) {
    if (!word) continue
    const hasLatin = LATIN.test(word)
    const hasLookalike = NON_LATIN_LOOKALIKE.test(word)
    if (!hasLatin || !hasLookalike) continue
    // A word that mixes Latin and Cyrillic/Greek letters, or a whole word made
    // of lookalike script characters, is a homoglyph attempt.
    const skeleton = [...word].map((char) => HOMOGLYPHS[char] ?? char).join('')
    findings.push({
      class: 'homoglyph',
      severity: 'high',
      reason: `mixed-script or confusable word "${word.slice(0, 60)}" (skeleton "${skeleton.slice(0, 60)}")`,
    })
    if (findings.length >= 5) break
  }
  if (findings.length === 0) {
    let count = 0
    let sample = ''
    for (const char of text) {
      if (char in HOMOGLYPHS) {
        count += 1
        if (!sample) sample = char
      }
    }
    if (count >= 3) {
      findings.push({
        class: 'homoglyph',
        severity: 'high',
        reason: `${count} confusable characters in a Latin description (first U+${sample.codePointAt(0)!.toString(16).toUpperCase()})`,
      })
    }
  }
  return findings
}

export function scanToolDescription(input: {
  name: string
  description: string
  knownTools?: string[]
}): ToolDescriptionScan {
  const description = input.description ?? ''
  const findings: ToolDescriptionFinding[] = []
  const add = (finding: ToolDescriptionFinding): void => {
    if (!findings.some((item) => item.class === finding.class && item.reason === finding.reason)) {
      findings.push(finding)
    }
  }

  const poisoning = scanPoisoningText({
    kind: 'tool',
    name: input.name,
    text: description,
    knownTools: input.knownTools,
  })
  for (const finding of poisoning.findings) {
    add({ class: finding.class, severity: finding.severity, reason: finding.reason })
  }

  const hidden = scanDiscoveryHiddenText(description)
  if (hidden.count > 0 && !findings.some((item) => item.class === 'hidden-text')) {
    add({
      class: 'hidden-text',
      severity: 'high',
      reason: `hidden characters: count=${hidden.count} classes=${hidden.classes.join(',')}`,
    })
  }

  const untrusted = detectUntrustedSignals(description)
  for (const signal of untrusted.signals) {
    const injection =
      signal === 'encoded-injection' ||
      signal === 'split-word' ||
      signal === 'fake-chat-json' ||
      signal.startsWith('injection') ||
      signal.startsWith('prompt')
    add({
      class: injection ? 'prompt-injection' : signal === 'hidden-characters' ? 'hidden-text' : 'obfuscation',
      severity: 'high',
      reason: `untrusted signal: ${signal}`,
    })
  }

  for (const finding of detectHomoglyphs(description)) add(finding)

  // Obfuscation: long base64/hex blobs or escape-heavy strings that decode to
  // instruction-override language are caught by detectUntrustedSignals; also
  // flag dense percent/unicode escapes in an otherwise plain description.
  const escapes = (description.match(/(?:\\u[0-9a-fA-F]{4}|%[0-9a-fA-F]{2})/g) ?? []).length
  if (escapes >= 8) {
    add({
      class: 'obfuscation',
      severity: 'high',
      reason: `escape-heavy description (${escapes} escape sequences)`,
    })
  }

  const classes = [...new Set(findings.map((finding) => finding.class))]
  return {
    hash: toolDescriptionHash(description),
    findings,
    classes,
    suspicious: findings.some((finding) => finding.severity === 'high'),
  }
}
