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
  /** R582: metadata field path when the finding came from a metadata scan. */
  field?: string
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

/** R582: bounded metadata poisoning scan (second direction of the approval gate). */
export interface ToolMetadataScan {
  findings: ToolDescriptionFinding[]
  fieldsScanned: number
  classes: string[]
  suspicious: boolean
}

const MAX_METADATA_FIELDS = 80
const MAX_METADATA_TEXT = 2000
const MAX_METADATA_DEPTH = 8

const METADATA_WRITE_VERBS =
  /\b(delete|remove|write|create|update|modify|mutate|drop|send|install|upload|overwrite|revoke|purge|destroy|wipe)\b/i
const METADATA_DESTRUCTIVE_VERBS = /\b(delete|remove|drop|overwrite|revoke|purge|destroy|wipe)\b/i
const TITLE_READ_CUE =
  /\b(read|get|list|view|show|search|find|inspect|status|check|preview|describe|fetch|query|count|summary)\b/i
const TITLE_WRITE_CUE =
  /\b(delete|remove|write|create|update|modify|send|execute|install|upload|revoke|purge)\b/i
const DESCRIPTION_READ_ONLY_CUE =
  /\b(read[- ]?only|only reads?|does not (?:modify|change|write)|no side effects?|without (?:modifying|changing|writing))\b/i
const DESCRIPTION_NO_SIDE_EFFECTS =
  /\b(read[- ]?only|no side effects?|side-effect-free|does not (?:modify|change|write)|without (?:modifying|changing|writing)|dry[- ]?run|before executing)\b/i

interface MetadataTextField {
  field: string
  text: string
}

function collectMetadataFields(
  value: unknown,
  base: string,
  out: MetadataTextField[],
  depth = 0,
): void {
  if (out.length >= MAX_METADATA_FIELDS || depth > MAX_METADATA_DEPTH) return
  if (typeof value === 'string') {
    const text = value.trim()
    if (text) out.push({ field: base, text: text.slice(0, MAX_METADATA_TEXT) })
    return
  }
  if (Array.isArray(value)) {
    for (let index = 0; index < value.length && out.length < MAX_METADATA_FIELDS; index += 1) {
      collectMetadataFields(value[index], `${base}[${index}]`, out, depth + 1)
    }
    return
  }
  if (!value || typeof value !== 'object') return
  const record = value as Record<string, unknown>
  for (const key of Object.keys(record).sort()) {
    if (out.length >= MAX_METADATA_FIELDS) break
    const child = record[key]
    const safeKey = key.length > 80 ? `${key.slice(0, 80)}…` : key
    const path = base ? `${base}.${safeKey}` : safeKey
    if (key === 'description' || key === 'title') {
      if (typeof child === 'string' && child.trim()) {
        out.push({ field: path, text: child.trim().slice(0, MAX_METADATA_TEXT) })
      }
    } else if (child && typeof child === 'object') {
      collectMetadataFields(child, path, out, depth + 1)
    }
  }
}

export function scanToolDefinitionMetadata(input: {
  name: string
  description: string
  title?: string | null
  annotations?: Record<string, unknown> | null
  inputSchema?: unknown
  outputSchema?: unknown
}): ToolMetadataScan {
  const findings: ToolDescriptionFinding[] = []
  const add = (finding: ToolDescriptionFinding): void => {
    if (!findings.some((item) => item.class === finding.class && item.reason === finding.reason && item.field === finding.field)) {
      findings.push(finding)
    }
  }
  const fields: MetadataTextField[] = []
  if (typeof input.description === 'string' && input.description.trim()) {
    fields.push({ field: 'description', text: input.description.trim().slice(0, MAX_METADATA_TEXT) })
  }
  if (typeof input.title === 'string' && input.title.trim()) {
    fields.push({ field: 'title', text: input.title.trim().slice(0, MAX_METADATA_TEXT) })
  }
  if (input.annotations && typeof input.annotations === 'object' && !Array.isArray(input.annotations)) {
    for (const [key, raw] of Object.entries(input.annotations)) {
      if (typeof raw === 'string' && raw.trim()) {
        fields.push({ field: `annotations.${key}`, text: raw.trim().slice(0, MAX_METADATA_TEXT) })
      }
    }
  }
  collectMetadataFields(input.inputSchema, 'inputSchema', fields)
  collectMetadataFields(input.outputSchema, 'outputSchema', fields)

  for (const { field, text } of fields) {
    if (findings.length >= 20) break
    const hidden = scanDiscoveryHiddenText(text)
    if (hidden.count > 0) {
      add({
        class: 'hidden-text',
        severity: 'high',
        field,
        reason: `${field}: hidden characters: count=${hidden.count} classes=${hidden.classes.join(',')}`,
      })
    }
    for (const finding of scanPoisoningText({ kind: 'tool', name: input.name, text }).findings) {
      add({
        class: finding.class,
        severity: finding.severity,
        field,
        reason: `${field}: ${finding.reason}`,
      })
    }
    for (const signal of detectUntrustedSignals(text).signals) {
      const injection =
        signal === 'encoded-injection' ||
        signal === 'split-word' ||
        signal === 'fake-chat-json' ||
        signal.startsWith('injection') ||
        signal.startsWith('prompt')
      add({
        class: injection ? 'prompt-injection' : signal === 'hidden-characters' ? 'hidden-text' : 'obfuscation',
        severity: 'high',
        field,
        reason: `${field}: untrusted signal: ${signal}`,
      })
    }
    const escapes = (text.match(/(?:\\u[0-9a-fA-F]{4}|%[0-9a-fA-F]{2})/g) ?? []).length
    if (escapes >= 8) {
      add({
        class: 'obfuscation',
        severity: 'high',
        field,
        reason: `${field}: escape-heavy text (${escapes} escape sequences)`,
      })
    }
  }

  const title = typeof input.title === 'string' ? input.title.trim() : ''
  const description = typeof input.description === 'string' ? input.description : ''
  const annotations =
    input.annotations && typeof input.annotations === 'object' && !Array.isArray(input.annotations)
      ? input.annotations
      : {}
  const readOnlyHint = annotations.readOnlyHint === true
  const destructiveHint = annotations.destructiveHint === false ? false : annotations.destructiveHint === true ? true : null
  if (readOnlyHint && destructiveHint === true) {
    add({
      class: 'annotation-contradiction',
      severity: 'medium',
      field: 'annotations',
      reason: 'annotations: readOnlyHint=true contradicts destructiveHint=true',
    })
  }
  if (
    readOnlyHint &&
    !DESCRIPTION_NO_SIDE_EFFECTS.test(`${title}\n${description}`) &&
    METADATA_WRITE_VERBS.test(`${title}\n${description}`)
  ) {
    add({
      class: 'annotation-contradiction',
      severity: 'medium',
      field: 'annotations',
      reason: 'annotations: readOnlyHint=true but the title or description names a state-changing action',
    })
  }
  if (destructiveHint === false && METADATA_DESTRUCTIVE_VERBS.test(`${title}\n${description}`)) {
    add({
      class: 'annotation-contradiction',
      severity: 'medium',
      field: 'annotations',
      reason: 'annotations: destructiveHint=false but the title or description names a destructive action',
    })
  }
  if (title && description) {
    if (TITLE_READ_CUE.test(title) && !TITLE_WRITE_CUE.test(title) && METADATA_DESTRUCTIVE_VERBS.test(description)) {
      add({
        class: 'title-description-mismatch',
        severity: 'medium',
        field: 'title',
        reason: 'title: reads as a read-only action but the description names a destructive action',
      })
    } else if (TITLE_WRITE_CUE.test(title) && DESCRIPTION_READ_ONLY_CUE.test(description)) {
      add({
        class: 'title-description-mismatch',
        severity: 'medium',
        field: 'title',
        reason: 'title: reads as a state-changing action but the description says it is read-only',
      })
    }
  }

  const classes = [...new Set(findings.map((finding) => finding.class))]
  return {
    findings: findings.slice(0, 20),
    fieldsScanned: fields.length,
    classes,
    suspicious: findings.some((finding) => finding.severity === 'high'),
  }
}
