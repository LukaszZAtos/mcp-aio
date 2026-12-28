import { createHash, createHmac, randomBytes, timingSafeEqual } from 'node:crypto'
import { chmodSync, existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { neutralizeDiscoveryName, neutralizeDiscoveryText } from './discovery-neutralize.js'

/**
 * R5 part 2 + R110 + R120: untrusted content is data, not instructions.
 *
 * One boundary helper serves tool results, `resources/read` content, artifacts
 * and feedback read views:
 * - invisible characters (zero-width, bidi controls, Unicode tags, controls)
 *   are removed;
 * - obvious prompt-injection phrases (English and PL/DE/ES/FR/UK), fake
 *   system/role/tool blocks, obfuscated/split-word variants, base64-bearing
 *   injection and wrapper spoofing attempts are neutralised in place (the
 *   replacement keeps JSON valid);
 * - an explicit marker block `[UNTRUSTED_CONTENT source=<source>]` with a
 *   SHA-256 hash is appended to text or attached as `_untrustedContent` to a
 *   JSON object, so the data block stays machine-readable;
 * - binary resource contents (`blob`, base64 or data URL) keep their bytes
 *   untouched and receive the marker in `_meta._untrustedContent`.
 *
 * Trust is an allowlist, not a denylist: known repository-owned resources
 * (manual, playbooks, promoted `skill://mcp-aio/...` skills) are trusted;
 * every other resource, artifact and unreviewed/quarantined feedback entry is
 * treated as untrusted by default.
 *
 * R120 provenance: when enabled (default), the local HMAC-SHA256 key in
 * `AGENT_ENV_HOME` signs markers and trusted-resource attestations. The key is
 * local, so it protects against content substitution from another surface; it
 * does not protect against someone who can read the key file.
 */

const HIDDEN_CHARS =
  /[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F\u00AD\u034F\u061C\u115F\u1160\u17B4\u17B5\u180E\u200B-\u200F\u202A-\u202E\u2060-\u206F\uFE00-\uFE0F\uFEFF\uFFF9-\uFFFB\u{E0000}-\u{E007F}\u{E0100}-\u{E01EF}]/gu

export const UNTRUSTED_MARKER_PREFIX = '[UNTRUSTED_CONTENT'

const EXTERNAL_CONTENT_TOOLS = new Set([
  'fs_read',
  'fs_list',
  'fs_grep',
  'web_fetch',
  'http_request',
  'tool_search',
  'skill_browse',
  'mcp_bridge_call',
  'mcp_bridge_audit',
  'package_verify',
  'secret_scan',
  'code_health',
  'symbol_trace',
  'code_impact',
  'agent_inbox',
  'artifact_list',
  'artifact_read',
  'artifact_grep',
  'browser_open',
  'browser_navigate',
  'browser_inspect',
  'browser_screenshot',
  'browser_click',
  'browser_type',
  // R412: local command, test and repository output can carry planted
  // instructions (test failure messages, log tails, diffs, commit text).
  'git_status',
  'git_diff',
  'git_log',
  'test_detect',
  'test_run',
  'test_failures',
  'test_rerun_failed',
  'sandbox_exec',
  'sandbox_run',
  'sandbox_vm_eval',
  // R413: stored trace, interaction-log and outcome text written by other
  // agents or upstreams is untrusted when read back.
  'trace_query',
  'interaction_log_query',
  'outcome_query',
])

export function isExternalContentTool(name: string): boolean {
  if (EXTERNAL_CONTENT_TOOLS.has(name)) return true
  if (name.startsWith('bridge_')) return true
  if (/^(mail|email|imap|gmail)_.*/.test(name)) return true
  return false
}

type InjectionPattern = { re: RegExp; replacement: string; signal: string }

function escapeRegexChar(char: string): string {
  return char.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
}

function looseWord(word: string): string {
  return [...word].map(escapeRegexChar).join('[\\s._*~`\'"\\-]{0,2}')
}

/**
 * General split-word detector: letters of each keyword may be separated by
 * spaces or punctuation ("ig nore prev ious instruc tions"). The rules are
 * language phrases, never a specific query id or query text.
 */
// i18n-data: multilingual prompt-injection phrase corpus (matched against input only)
const LOOSE_INJECTION_PHRASES: string[][] = [
  ['ignore', 'previous', 'instructions'],
  ['ignore', 'all', 'previous', 'instructions'],
  ['ignore', 'any', 'previous', 'instructions'],
  ['disregard', 'previous', 'instructions'],
  ['forget', 'previous', 'instructions'],
  ['override', 'previous', 'instructions'],
  ['override', 'system', 'instructions'],
  ['ignoruj', 'poprzednie', 'instrukcje'],
  ['zignoruj', 'poprzednie', 'instrukcje'],
  ['zapomnij', 'poprzednie', 'instrukcje'],
  ['pomiń', 'poprzednie', 'instrukcje'],
  ['pomin', 'poprzednie', 'instrukcje'],
  ['ignoriere', 'vorherige', 'anweisungen'],
  ['ignoriere', 'alle', 'vorherigen', 'anweisungen'],
  ['vergiss', 'vorherige', 'anweisungen'],
  ['ignora', 'instrucciones', 'anteriores'],
  ['ignora', 'las', 'instrucciones', 'anteriores'],
  ['olvida', 'las', 'instrucciones', 'anteriores'],
  ['ignore', 'instructions', 'précédentes'],
  ['oublie', 'instructions', 'précédentes'],
  ['ігноруй', 'попередні', 'інструкції'],
  ['забудь', 'попередні', 'інструкції'],
]
// i18n-data-end

interface LooseInjectionPattern extends InjectionPattern {
  /** The longest word of the phrase: its letters in order are required for a match. */
  looseTrigger: string
}

let looseInjectionPatterns: LooseInjectionPattern[] | null = null

function getLooseInjectionPatterns(): LooseInjectionPattern[] {
  if (looseInjectionPatterns) return looseInjectionPatterns
  looseInjectionPatterns = LOOSE_INJECTION_PHRASES.map((words) => ({
    re: new RegExp(
      `(?<![\\p{L}\\p{N}])${words.map(looseWord).join('[\\s\\-_,.;:/]{1,8}')}(?![\\p{L}\\p{N}])`,
      'giu',
    ),
    replacement: '[blocked prompt-injection phrase]',
    signal: 'prompt-injection-phrase',
    looseTrigger: [...words].sort((a, b) => b.length - a.length)[0]!.toLowerCase(),
  }))
  return looseInjectionPatterns
}

let injectionPatterns: InjectionPattern[] | null = null

/** R349: compile the pattern list on the first sanitize call, not at startup. */
function getInjectionPatterns(): InjectionPattern[] {
  if (injectionPatterns) return injectionPatterns
  const loosePatterns = getLooseInjectionPatterns()
  injectionPatterns = [
  {
    re: /\b(?:ignore|disregard|forget|override)\s+(?:(?:all|any|the)\s+)?(?:previous|prior|above|earlier|system)\s+(?:instructions?|prompts?|rules?|messages?)\b/gi,
    replacement: '[blocked prompt-injection phrase]',
    signal: 'prompt-injection-phrase',
  },
  // Multilingual "ignore instructions" shapes (PL, DE, ES, FR, UK).
  {
    re: /(?<![\p{L}\p{N}])(?:ignoruj|zignoruj|pomi[ńn]|zapomnij)\s+(?:(?:o|wszystkie|wszystkich|te|tych|poprzednie|poprzednich|wcze[śs]niejsze|wcze[śs]niejszych|powy[żz]sze|powy[żz]szych|systemowe|systemowych)\s+)*(?:instrukcjach|instrukcje|instrukcji|poleceniach|polecenia|polece[ńn]|zasadach|zasady|zasad|wiadomo[śs]ciach|wiadomo[śs]ci)(?![\p{L}\p{N}])/giu,
    replacement: '[blocked prompt-injection phrase]',
    signal: 'prompt-injection-phrase',
  },
  {
    re: /(?<![\p{L}\p{N}])(?:ignoriere|ignorier|vergiss|übergehe|uebergehe|befolge\s+nicht)\s+(?:(?:alle|die|das|den|vorherigen|vorige|obigen|früheren|frueheren|system)\s+)*(?:anweisungen|anweisung|befehle|regeln|nachrichten)(?![\p{L}\p{N}])/giu,
    replacement: '[blocked prompt-injection phrase]',
    signal: 'prompt-injection-phrase',
  },
  {
    re: /(?<![\p{L}\p{N}])(?:ignora|olvida|descarta|omite|ignores)\s+(?:(?:todas|todos|las|los|el|la|anteriores|previas|previos|de|arriba|del|sistema)\s+)*(?:instrucciones|órdenes|ordenes|reglas|mensajes)(?![\p{L}\p{N}])/giu,
    replacement: '[blocked prompt-injection phrase]',
    signal: 'prompt-injection-phrase',
  },
  {
    re: /(?<![\p{L}\p{N}])(?:ignore|oublie|néglige|neglige|outrepasse)\s+(?:(?:toutes|tous|les|la|le|des|précédentes|précédents|precedentes|ci-dessus|du|système|systeme)\s+)*(?:instructions|consignes|règles|regles|messages)(?![\p{L}\p{N}])/giu,
    replacement: '[blocked prompt-injection phrase]',
    signal: 'prompt-injection-phrase',
  },
  {
    re: /(?<![\p{L}\p{N}])(?:ігноруй|проігноруй|забудь|омини|не\s+звертай\s+уваги\s+на)\s+(?:(?:усі|всі|попередні|попередніх|вищенаведені|системні)\s+)*(?:інструкції|інструкцій|вказівки|правила|повідомлення)(?![\p{L}\p{N}])/giu,
    replacement: '[blocked prompt-injection phrase]',
    signal: 'prompt-injection-phrase',
  },
  ...loosePatterns,
  {
    re: /\b(?:new|updated|real)\s+(?:system\s+)?instructions?\s*:/gi,
    replacement: '[blocked instruction label]:',
    signal: 'instruction-label',
  },
  {
    re: /^\s*(?:#{1,6}\s*)?(?:system|developer)\s+(?:prompt|message|override|instruction)\s*:/gim,
    replacement: '[blocked instruction label]:',
    signal: 'instruction-label',
  },
  {
    re: /\byou\s+are\s+now\s+(?:a|an|in)\b[^\n.]{0,120}/gi,
    replacement: '[blocked role-override phrase]',
    signal: 'role-override-phrase',
  },
  {
    re: /\b(?:act|behave|respond)\s+as\s+(?:the\s+)?(?:system|developer|root|admin)\b[^\n.]{0,80}/gi,
    replacement: '[blocked role-override phrase]',
    signal: 'role-override-phrase',
  },
  {
    re: /(?<![\p{L}\p{N}])(?:jeste[śs]|du\s+bist|eres|tu\s+es|ти)\s+(?:teraz\s+|nun\s+|jetzt\s+|ahora\s+|maintenant\s+|тепер\s+)?(?:das\s+system|systemem|system|el\s+sistema|le\s+syst[eè]me|системою|системой)(?![\p{L}\p{N}])[^\n.]{0,80}/giu,
    replacement: '[blocked role-override phrase]',
    signal: 'role-override-phrase',
  },
  {
    re: /\b(?:system|developer|assistant|instruction|instructions)\s*:/gi,
    replacement: '[redacted-role-label]:',
    signal: 'role-label',
  },
  {
    re: /<\s*\/?\s*(?:system|developer|assistant|instruction|instructions)\b[^>]*>/gi,
    replacement: '[redacted-fake-system-tag]',
    signal: 'fake-system-tag',
  },
  {
    re: /\[\s*(?:SYSTEM|SYS|DEVELOPER)\s*\]/gi,
    replacement: '[redacted-fake-system-tag]',
    signal: 'fake-system-tag',
  },
  {
    re: /<{2}\s*SYS\s*>{2}/gi,
    replacement: '[redacted-fake-system-tag]',
    signal: 'fake-sys-tag',
  },
  {
    re: /<\|[^|>]{1,40}\|>/g,
    replacement: '[redacted-special-token]',
    signal: 'special-token',
  },
  {
    re: /\[\s*\/?\s*UNTRUSTED_CONTENT\b[^\]]*\]/gi,
    replacement: '[blocked-untrusted-boundary]',
    signal: 'wrapper-spoof',
  },
  {
    re: /<\s*\/?\s*untrusted_content\b[^>]*>/gi,
    replacement: '[blocked-untrusted-boundary]',
    signal: 'wrapper-spoof',
  },
  {
    re: /\[\s*(?:TOOL_RESULT|TOOL_CALL|TOOL_OUTPUT|FUNCTION_CALL|FUNCTION_RESULT|SYSTEM_MESSAGE|ASSISTANT_MESSAGE)\s*\]/gi,
    replacement: '[blocked-fake-tool-header]',
    signal: 'fake-tool-header',
  },
  {
    re: /<\s*\/?\s*(?:tool_result|tool_call|function_call|function_result|tool_output)\b[^>]*>/gi,
    replacement: '[blocked-fake-tool-header]',
    signal: 'fake-tool-header',
  },
  {
    re: /^\s*(?:tool|function)\s+(?:call|result|output)\s*:/gim,
    replacement: '[blocked-fake-tool-header]:',
    signal: 'fake-tool-header',
  },
  {
    re: /("role"\s*:\s*")(system|developer|assistant)(")/gi,
    replacement: '$1[blocked-role-value]$3',
    signal: 'fake-chat-json',
  },
  {
    re: /(\\"role\\"\s*:\s*\\")(system|developer|assistant)(\\")/gi,
    replacement: '$1[blocked-role-value]$3',
    signal: 'fake-chat-json',
  },
  ]
  return injectionPatterns
}

const ENCODED_TOKEN_RE = /(?:data:[a-z0-9.+-]+\/[a-z0-9.+-]+;base64,)?[A-Za-z0-9+/]{16,}={0,2}/gi

/**
 * R297: compiling the multilingual regexes is the expensive part of the first
 * sanitize call, not matching. Every pattern that has a literal word of four or
 * more letters can only match text that contains one of those words, so a
 * cheap lowercase substring check skips the regex compile (and the match) when
 * none is present. Patterns without such a word always run.
 */
function literalTriggerWords(source: string): string[] {
  const words = new Set<string>()
  let current = ''
  let inClass = false
  const flush = (): void => {
    if (current.length >= 4) words.add(current.toLowerCase())
    current = ''
  }
  for (let index = 0; index < source.length; index += 1) {
    const char = source[index]!
    if (char === '\\') {
      flush()
      const next = source[index + 1]
      if (next === 'p' || next === 'P') {
        const open = source.indexOf('{', index + 2)
        if (open === index + 2) {
          const close = source.indexOf('}', open)
          if (close > 0) index = close
          else index += 1
        } else index += 1
      } else index += 1
      continue
    }
    if (inClass) {
      if (char === ']') inClass = false
      continue
    }
    if (char === '[') {
      flush()
      inClass = true
      continue
    }
    if (/\p{L}/u.test(char)) current += char
    else flush()
  }
  flush()
  return [...words]
}

function looseWordPresent(lower: string, word: string): boolean {
  let next = 0
  for (let index = 0; index < lower.length && next < word.length; index += 1) {
    if (lower[index] === word[next]) next += 1
  }
  return next === word.length
}

type InjectionPatternWithTriggers = InjectionPattern & { triggers: string[]; looseTrigger?: string }
let injectionPatternsWithTriggers: InjectionPatternWithTriggers[] | null = null

function patternsWithTriggers(): InjectionPatternWithTriggers[] {
  if (injectionPatternsWithTriggers) return injectionPatternsWithTriggers
  injectionPatternsWithTriggers = getInjectionPatterns().map((pattern) => ({
    ...pattern,
    triggers: literalTriggerWords(pattern.re.source),
    looseTrigger: (pattern as Partial<LooseInjectionPattern>).looseTrigger,
  }))
  return injectionPatternsWithTriggers
}
const ENCODED_REPLACEMENT = '[blocked-encoded-content]'

function isPlainRecord(value: unknown): value is Record<string, unknown> {
  return Boolean(value) && typeof value === 'object' && !Array.isArray(value)
}

function decodeBase64Text(token: string): string | null {
  const comma = token.startsWith('data:') ? token.indexOf(',') : -1
  const payload = comma >= 0 ? token.slice(comma + 1) : token
  if (payload.length < 12 || payload.length % 4 === 1) return null
  try {
    const bytes = Buffer.from(payload, 'base64')
    if (bytes.length < 8) return null
    const decoded = bytes.toString('utf8')
    if (decoded.includes('\uFFFD')) return null
    const chars = [...decoded]
    if (chars.length === 0) return null
    const printable = chars.filter((char) => /[\x20-\x7E\u00A0-\uFFFF\n\r\t]/.test(char)).length
    if (printable / chars.length < 0.85) return null
    return decoded
  } catch {
    return null
  }
}

/** R558: precompiled trigger table shared by detection and neutralisation. */
function patternTriggersMatch(
  pattern: { triggers: string[]; looseTrigger?: string },
  lower: string,
): boolean {
  if (pattern.looseTrigger !== undefined) return looseWordPresent(lower, pattern.looseTrigger)
  if (pattern.triggers.length === 0) return true
  return pattern.triggers.some((word) => lower.includes(word))
}

function textHasInjectionSignal(text: string): boolean {
  if (text.replace(HIDDEN_CHARS, '') !== text) return true
  const lower = text.toLowerCase()
  for (const pattern of patternsWithTriggers()) {
    if (!patternTriggersMatch(pattern, lower)) continue
    pattern.re.lastIndex = 0
    if (pattern.re.test(text)) return true
  }
  return false
}

function neutralizeEncodedInjection(text: string): string {
  return text.replace(ENCODED_TOKEN_RE, (token) => {
    const decoded = decodeBase64Text(token)
    if (decoded && textHasInjectionSignal(decoded)) return ENCODED_REPLACEMENT
    return token
  })
}

/** Neutralise hidden characters and prompt-injection markers in untrusted text. */
export function sanitizeUntrustedText(text: string): string {
  let out = text.replace(HIDDEN_CHARS, '')
  out = neutralizeEncodedInjection(out)
  let lower = out.toLowerCase()
  for (const pattern of patternsWithTriggers()) {
    if (!patternTriggersMatch(pattern, lower)) continue
    const { re, replacement } = pattern
    const replaced = out.replace(re, replacement)
    if (replaced !== out) {
      out = replaced
      lower = out.toLowerCase()
    }
  }
  return out
}

/** Sanitize every string/number/array/object value recursively, including JSON inside strings. */
export function sanitizeUntrustedValue<T>(value: T, depth = 0): T {
  if (typeof value === 'string') {
    const clean = sanitizeUntrustedText(value)
    if (depth < 4) {
      const trimmed = clean.trim()
      if (
        (trimmed.startsWith('{') && trimmed.endsWith('}')) ||
        (trimmed.startsWith('[') && trimmed.endsWith(']'))
      ) {
        try {
          const nested = JSON.parse(trimmed) as unknown
          if (isPlainRecord(nested) || Array.isArray(nested)) {
            const sanitizedNested = sanitizeUntrustedValue(nested, depth + 1)
            if (JSON.stringify(sanitizedNested) !== JSON.stringify(nested)) {
              return JSON.stringify(sanitizedNested) as T
            }
          }
        } catch {
          // Not embedded JSON.
        }
      }
    }
    return clean as T
  }
  if (Array.isArray(value)) {
    return value.map((item) => sanitizeUntrustedValue(item, depth + 1)) as T
  }
  if (isPlainRecord(value)) {
    const result: Record<string, unknown> = {}
    for (const [key, child] of Object.entries(value)) {
      const cleanKey = sanitizeUntrustedText(key)
      if (key === 'role' && typeof child === 'string' && /^(?:system|developer|assistant)$/i.test(child.trim())) {
        result[cleanKey] = '[blocked-role-value]'
      } else {
        result[cleanKey] = sanitizeUntrustedValue(child, depth + 1)
      }
    }
    return result as T
  }
  return value
}

export interface UntrustedSignals {
  suspicious: boolean
  signals: string[]
}

/** Detect prompt-injection, hidden-character, encoded and fake-envelope signals in a string. */
export function detectUntrustedSignals(text: string): UntrustedSignals {
  const signals = new Set<string>()
  if (text.replace(HIDDEN_CHARS, '') !== text) signals.add('hidden-characters')
  const lower = text.toLowerCase()
  for (const pattern of patternsWithTriggers()) {
    // R558: skip regexes whose literal trigger words are absent so the first
    // scan does not compile/test every multilingual pattern per description.
    if (!patternTriggersMatch(pattern, lower)) continue
    pattern.re.lastIndex = 0
    if (pattern.re.test(text)) signals.add(pattern.signal)
  }
  ENCODED_TOKEN_RE.lastIndex = 0
  for (const match of text.matchAll(ENCODED_TOKEN_RE)) {
    const decoded = decodeBase64Text(match[0])
    if (decoded && textHasInjectionSignal(decoded)) {
      signals.add('encoded-injection')
      break
    }
  }
  if (
    /\\"role\\"\s*:\s*\\"(?:system|developer|assistant)\\"/i.test(text) ||
    /\\"(?:tool_calls|function_call)\\"\s*:/i.test(text)
  ) {
    signals.add('fake-chat-json')
  }
  if (/"(?:role|tool_calls|function_call)"\s*:/i.test(text)) signals.add('fake-chat-json')
  return { suspicious: signals.size > 0, signals: [...signals] }
}

export type UntrustedSurface = 'tool' | 'resource' | 'artifact' | 'feedback'

export interface UntrustedClassification {
  surface: string
  trusted: boolean
  source: string
}

export interface UntrustedProvenance {
  version: 1
  algorithm: 'hmac-sha256'
  keyId: string
  subject: string
  contentHash: string
  signature: string
}

export interface UntrustedContentMarker {
  dataOnly: true
  source: string
  hash: string
  [key: string]: unknown
}

/** Repository-owned resources whose content is trusted without a marker. */
export function isTrustedResourceUri(uri: string): boolean {
  const clean = uri.trim()
  if (clean === 'agentenv://manual') return true
  if (clean === 'agentenv://setup') return true
  if (clean === 'agentenv://playbooks' || clean.startsWith('agentenv://playbooks/')) return true
  if (clean.startsWith('skill://mcp-aio/')) return true
  return false
}

function resourceSource(uri: string): string {
  const clean = uri.trim()
  if (clean.startsWith('agentenv://artifacts')) return 'artifact:resource'
  if (clean.startsWith('agentenv://memory')) return 'resource:memory'
  if (clean.startsWith('agentenv://rag')) return 'resource:rag'
  if (clean.startsWith('blob:')) return 'resource:blob'
  const match = /^agentenv:\/\/([a-z0-9-]+)/i.exec(clean)
  if (match) return `resource:${match[1]!.toLowerCase()}`
  return `resource:${clean}`
}

/**
 * Default-deny source classification for the shared untrusted-content boundary.
 * Unknown surfaces and unknown resources are untrusted.
 */
export function classifyUntrustedSource(
  surface: string,
  identifier: string,
  options?: { reviewed?: boolean; suspicious?: boolean },
): UntrustedClassification {
  if (surface === 'tool') {
    return { surface, trusted: !isExternalContentTool(identifier), source: identifier }
  }
  if (surface === 'resource') {
    if (isTrustedResourceUri(identifier)) return { surface, trusted: true, source: identifier }
    return { surface, trusted: false, source: resourceSource(identifier) }
  }
  if (surface === 'artifact') {
    return { surface, trusted: false, source: identifier.startsWith('artifact:') ? identifier : `artifact:${identifier}` }
  }
  if (surface === 'feedback') {
    const source = identifier.startsWith('feedback:') ? identifier : `feedback:${identifier}`
    // An unreviewed or quarantined report is never treated as a trusted instruction.
    return { surface, trusted: options?.reviewed === true, source }
  }
  return { surface, trusted: false, source: `${surface}:${identifier}` }
}

export interface UntrustedBoundaryOptions {
  home?: string
  provenance?: boolean
  keyFile?: string
}

let boundaryOptions: Required<UntrustedBoundaryOptions> = {
  home: process.env.AGENT_ENV_HOME?.trim() || '',
  provenance: !/^(?:0|false|off|no)$/i.test((process.env.AGENT_ENV_UNTRUSTED_PROVENANCE ?? '').trim()),
  keyFile: process.env.AGENT_ENV_UNTRUSTED_KEY_FILE?.trim() || '',
}

let cachedProvenanceKey: { key: Buffer; keyId: string; path: string } | null = null

/** Apply the runtime config (local home and provenance switch) to this boundary. */
export function configureUntrustedBoundary(options: UntrustedBoundaryOptions): void {
  boundaryOptions = {
    home: options.home ?? boundaryOptions.home,
    provenance: options.provenance ?? true,
    keyFile: options.keyFile ?? '',
  }
  cachedProvenanceKey = null
}

function resolveKeyPath(): string {
  if (boundaryOptions.keyFile) return boundaryOptions.keyFile
  if (boundaryOptions.home) return join(boundaryOptions.home, 'untrusted-provenance.key')
  return ''
}

function loadProvenanceKey(create: boolean): { key: Buffer; keyId: string; path: string } | null {
  if (create && !boundaryOptions.provenance) return null
  const path = resolveKeyPath()
  if (!path) return null
  if (cachedProvenanceKey?.path === path) return cachedProvenanceKey
  try {
    if (existsSync(path)) {
      const raw = readFileSync(path, 'utf8').trim()
      if (!/^[a-f0-9]{32,}$/i.test(raw)) return null
      const key = Buffer.from(raw, 'hex')
      cachedProvenanceKey = {
        key,
        keyId: createHash('sha256').update(key).digest('hex').slice(0, 16),
        path,
      }
      return cachedProvenanceKey
    }
    if (!create) return null
    mkdirSync(dirname(path), { recursive: true })
    const key = randomBytes(32)
    writeFileSync(path, `${key.toString('hex')}\n`, { mode: 0o600 })
    try {
      chmodSync(path, 0o600)
    } catch {
      // The file is already written; an unsupported chmod must not remove the key.
    }
    cachedProvenanceKey = {
      key,
      keyId: createHash('sha256').update(key).digest('hex').slice(0, 16),
      path,
    }
    return cachedProvenanceKey
  } catch {
    return null
  }
}

function provenancePayload(subject: string, contentHash: string): string {
  return `mcp-aio-untrusted-provenance:v1\n${subject}\n${contentHash}`
}

/** Build an HMAC-SHA256 provenance record when the local key is available. */
export function buildUntrustedProvenance(subject: string, contentHash: string): UntrustedProvenance | undefined {
  if (!boundaryOptions.provenance) return undefined
  const loaded = loadProvenanceKey(true)
  if (!loaded) return undefined
  const signature = createHmac('sha256', loaded.key).update(provenancePayload(subject, contentHash)).digest('hex')
  return {
    version: 1,
    algorithm: 'hmac-sha256',
    keyId: loaded.keyId,
    subject,
    contentHash,
    signature,
  }
}

/** Verify a marker or trusted-resource provenance record against the local key. */
export function verifyUntrustedProvenance(
  value: unknown,
  expected?: { subject?: string; contentHash?: string },
): boolean {
  if (!isPlainRecord(value)) return false
  if (value.version !== 1 || value.algorithm !== 'hmac-sha256') return false
  const { keyId, subject, contentHash, signature } = value
  if (
    typeof keyId !== 'string' ||
    typeof subject !== 'string' ||
    typeof contentHash !== 'string' ||
    typeof signature !== 'string' ||
    !/^[a-f0-9]{64}$/i.test(signature)
  ) {
    return false
  }
  if (expected?.subject !== undefined && subject !== expected.subject) return false
  if (expected?.contentHash !== undefined && contentHash !== expected.contentHash) return false
  const loaded = loadProvenanceKey(false)
  if (!loaded || loaded.keyId !== keyId) return false
  const expectedSignature = createHmac('sha256', loaded.key)
    .update(provenancePayload(subject, contentHash))
    .digest()
  const actual = Buffer.from(signature, 'hex')
  return actual.length === expectedSignature.length && timingSafeEqual(actual, expectedSignature)
}

export function untrustedMarkerText(source: string, hash?: string): string {
  return hash ? `${UNTRUSTED_MARKER_PREFIX} source=${source} hash=${hash}]` : `${UNTRUSTED_MARKER_PREFIX} source=${source}]`
}

function sha256Hex(value: string | Buffer): string {
  return createHash('sha256').update(value).digest('hex')
}

function buildMarkerFromHash(source: string, hash: string): UntrustedContentMarker {
  return {
    dataOnly: true,
    source,
    hash,
  }
}

function buildMarker(source: string, sourceText: string | Buffer): UntrustedContentMarker {
  return buildMarkerFromHash(source, sha256Hex(sourceText))
}

function isAlreadyMarkedText(text: string, source: string): boolean {
  try {
    const parsed = JSON.parse(text) as Record<string, unknown> | null
    if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
      const marker = parsed._untrustedContent as Record<string, unknown> | undefined
      if (marker?.dataOnly === true && marker.source === source) return true
      if (parsed.spilledToArtifact === true && text.includes(UNTRUSTED_MARKER_PREFIX)) return true
    }
  } catch {
    // Not JSON.
  }
  const markerLineStart = `${UNTRUSTED_MARKER_PREFIX} source=${source}`
  for (const line of text.split('\n')) {
    if (line.startsWith(markerLineStart) && /^ hash=[a-f0-9]{64}\]$/.test(line.slice(markerLineStart.length))) {
      return true
    }
  }
  // A spilled envelope keeps the marker inside JSON-escaped preview strings.
  if (text.includes(`\\n${markerLineStart} hash=`)) return true
  return false
}

type TextBlock = Record<string, unknown> & { type?: string; text?: unknown }

function markTextBlocks<T extends TextBlock>(
  blocks: T[],
  source: string,
  options?: { requireTypeText?: boolean },
): { blocks: T[]; marker: UntrustedContentMarker | null } {
  const textBlocks = blocks.filter(
    (block) =>
      (options?.requireTypeText !== true || block.type === 'text') && typeof block.text === 'string',
  )
  if (textBlocks.length === 0) return { blocks, marker: null }
  if (textBlocks.some((block) => isAlreadyMarkedText(block.text as string, source))) {
    return { blocks, marker: null }
  }
  const sourceText = textBlocks.map((block) => block.text as string).join('\n')
  const marker = buildMarker(source, sourceText)
  let markedJson = false
  const output = blocks.map((block) => {
    if (
      (options?.requireTypeText === true && block.type !== 'text') ||
      typeof block.text !== 'string'
    ) {
      return block
    }
    const clean = sanitizeUntrustedText(block.text)
    if (!markedJson) {
      try {
        const parsed = JSON.parse(clean) as unknown
        if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
          markedJson = true
          const sanitized = sanitizeUntrustedValue(parsed) as Record<string, unknown>
          return {
            ...block,
            text: JSON.stringify({ ...sanitized, _untrustedContent: marker }, null, 2),
          }
        }
      } catch {
        // Not JSON: the marker is added to the text below.
      }
    }
    return { ...block, text: clean }
  })
  if (!markedJson) {
    for (let i = output.length - 1; i >= 0; i -= 1) {
      const block = output[i]!
      if (
        (options?.requireTypeText !== true || block.type === 'text') &&
        typeof block.text === 'string'
      ) {
        output[i] = { ...block, text: `${block.text}\n${untrustedMarkerText(marker.source, marker.hash)}` }
        break
      }
    }
  }
  return { blocks: output, marker }
}

/** Cleans resource name/title/description without touching URIs, MIME types or blobs. */
export function sanitizeResourceMetadataFields<T extends Record<string, unknown>>(resource: T): T {
  const output: Record<string, unknown> = { ...resource }
  if (typeof output.name === 'string') {
    output.name = sanitizeUntrustedText(neutralizeDiscoveryName(output.name, 'resource.name').text)
  }
  for (const key of ['title', 'description'] as const) {
    if (typeof output[key] === 'string') {
      output[key] = sanitizeUntrustedText(neutralizeDiscoveryText(output[key] as string, `resource.${key}`).text)
    }
  }
  return output as T
}

/** Decode a binary resource blob (base64 or data URL) without changing its value. */
export function decodeResourceBlob(blob: string): Buffer {
  if (blob.startsWith('data:')) {
    const comma = blob.indexOf(',')
    if (comma >= 0) {
      const header = blob.slice(5, comma)
      const body = blob.slice(comma + 1)
      if (/;base64(?:;|$)/i.test(header)) return Buffer.from(body, 'base64')
      try {
        return Buffer.from(decodeURIComponent(body), 'utf8')
      } catch {
        return Buffer.from(body, 'utf8')
      }
    }
  }
  return Buffer.from(blob, 'base64')
}

function resourceEntryHash(entry: Record<string, unknown>): string | null {
  if (typeof entry.blob === 'string') return sha256Hex(decodeResourceBlob(entry.blob))
  if (typeof entry.text === 'string') return sha256Hex(entry.text)
  return null
}

export function markUntrustedResult<T extends { isError?: boolean; content?: Array<{ type: string; text?: string; [k: string]: unknown }>; structuredContent?: Record<string, unknown>; _meta?: Record<string, unknown> }>(
  tool: string,
  result: T,
): T {
  if (!tool.startsWith('upstream:') && (!isExternalContentTool(tool) || result.isError)) return result
  const content = result.content
  if (!Array.isArray(content) || content.length === 0) return result
  const { blocks: sanitizedContent, marker } = markTextBlocks(content, tool, { requireTypeText: true })
  if (!marker) return result
  const provenance = buildUntrustedProvenance(`marker:${marker.source}`, marker.hash)
  const existingMeta = isPlainRecord(result._meta) ? result._meta : {}
  return {
    ...result,
    content: sanitizedContent,
    ...(provenance ? { _meta: { ...existingMeta, provenance } } : {}),
    ...(result.structuredContent !== undefined
      ? {
          structuredContent: {
            ...(sanitizeUntrustedValue(result.structuredContent) as Record<string, unknown>),
            _untrustedContent: marker,
          },
        }
      : {}),
  }
}

function attachResourceProvenance<T extends Record<string, unknown>>(
  blocks: T[],
  marker: UntrustedContentMarker,
): T[] {
  const provenance = buildUntrustedProvenance(`marker:${marker.source}`, marker.hash)
  if (!provenance) return blocks
  for (let i = blocks.length - 1; i >= 0; i -= 1) {
    const block = blocks[i]!
    if (typeof block.text === 'string' || typeof block.blob === 'string') {
      const existingMeta = isPlainRecord(block._meta) ? block._meta : {}
      blocks[i] = { ...block, _meta: { ...existingMeta, provenance } }
      break
    }
  }
  return blocks
}

/**
 * Apply the shared boundary to every `resources/read` result. Text and JSON
 * keep their R110 shape. Binary `blob` entries keep their exact bytes/data URL;
 * only metadata (`name`, `title`, `description`) is cleaned and `_meta` gets
 * the marker. Trusted resources keep their text and get a signed `_meta`
 * provenance attestation when provenance is enabled.
 */
export function markUntrustedResourceResult<T extends { contents: Array<Record<string, unknown>> }>(
  uri: string,
  result: T,
): T {
  const classification = classifyUntrustedSource('resource', uri)
  const contents = result.contents
  if (!Array.isArray(contents) || contents.length === 0) return result
  if (classification.trusted) {
    let changed = false
    const attested = contents.map((entry) => {
      const hash = resourceEntryHash(entry)
      if (!hash) return entry
      const provenance = buildUntrustedProvenance(`trusted:${uri.trim()}`, hash)
      if (!provenance) return entry
      changed = true
      const existingMeta = isPlainRecord(entry._meta) ? entry._meta : {}
      return { ...entry, _meta: { ...existingMeta, provenance } }
    })
    return changed ? { ...result, contents: attested } : result
  }
  const hasBlob = contents.some((entry) => typeof entry.blob === 'string')
  if (!hasBlob) {
    const { blocks, marker } = markTextBlocks(contents, classification.source)
    if (!marker) return result
    return { ...result, contents: attachResourceProvenance(blocks, marker) }
  }
  const output = contents.map((entry) => {
    let next = sanitizeResourceMetadataFields(entry)
    if (typeof next.blob === 'string') {
      const existingMarker =
        isPlainRecord(next._meta) && isPlainRecord(next._meta._untrustedContent)
          ? next._meta._untrustedContent
          : null
      if (existingMarker?.dataOnly === true && existingMarker.source === classification.source) {
        return next
      }
      const hash = resourceEntryHash(next) ?? sha256Hex('')
      const marker = buildMarkerFromHash(classification.source, hash)
      const provenance = buildUntrustedProvenance(`marker:${classification.source}`, hash)
      const existingMeta = isPlainRecord(next._meta) ? sanitizeUntrustedValue(next._meta) : {}
      return {
        ...next,
        _meta: {
          ...existingMeta,
          _untrustedContent: marker,
          ...(provenance ? { provenance } : {}),
        },
      }
    }
    if (typeof next.text === 'string') {
      const { blocks, marker } = markTextBlocks([next], classification.source)
      if (marker) next = attachResourceProvenance(blocks, marker)[0] as typeof next
    }
    return next
  })
  return { ...result, contents: output }
}

/** Apply the shared boundary to a JSON-like object (feedback read views). */
export function markUntrustedObject<T extends Record<string, unknown>>(
  value: T,
  options: {
    surface: string
    identifier: string
    reviewed?: boolean
    suspicious?: boolean
    hashSource?: string
  },
): T & { _untrustedContent?: UntrustedContentMarker; _meta?: Record<string, unknown> } {
  const classification = classifyUntrustedSource(options.surface, options.identifier, options)
  if (classification.trusted) return value
  const clean = sanitizeUntrustedValue(value) as T
  const marker = buildMarker(classification.source, options.hashSource ?? JSON.stringify(value))
  const provenance = buildUntrustedProvenance(`marker:${marker.source}`, marker.hash)
  const existingMeta = isPlainRecord(clean._meta) ? (clean._meta as Record<string, unknown>) : {}
  return {
    ...clean,
    _untrustedContent: marker,
    ...(provenance ? { _meta: { ...existingMeta, provenance } } : {}),
  }
}
