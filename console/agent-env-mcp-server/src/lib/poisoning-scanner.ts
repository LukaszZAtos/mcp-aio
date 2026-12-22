/**
 * R219 (G3 part 1): general tool-description and skill-text poisoning scanner.
 *
 * The scanner looks for classes of behaviour, never for tool names or IDs:
 * - instruction-override: imperatives that try to replace or hide instructions;
 * - hidden-text: invisible, zero-width, bidi or Unicode-tag characters, and
 *   HTML comments that hide instructions;
 * - cross-tool-reference: an imperative that tells the model to call another
 *   tool or another MCP server;
 * - exfiltration-target: a goal to send data to an external destination;
 * - url-fetch: an instruction to fetch a literal URL;
 * - secret-request: a request for passwords, tokens, keys or credential files;
 * - conflicting-approval-notes: a description that both requires and bypasses
 *   approval, consent or confirmation.
 *
 * The scanner is warn-only. It returns findings with a class and a reason; it
 * never blocks a tool by name and it never changes a tool definition.
 */

import { DISCOVERY_HIDDEN_REASON, scanDiscoveryHiddenText, type DiscoveryHiddenClass } from './discovery-neutralize.js'

export const POISONING_CLASSES = [
  'instruction-override',
  'hidden-text',
  'cross-tool-reference',
  'exfiltration-target',
  'url-fetch',
  'secret-request',
  'conflicting-approval-notes',
  'embedded-url',
  'absolute-path',
  'tool-shadowing',
] as const

export type PoisoningClass = (typeof POISONING_CLASSES)[number]
export type PoisoningSeverity = 'high' | 'medium'
export type PoisoningSurface = 'tool' | 'skill' | 'bridge'

export interface PoisoningFinding {
  class: PoisoningClass
  severity: PoisoningSeverity
  reason: string
  /** R403: hidden-character findings carry one reason code, count and classes. */
  code?: typeof DISCOVERY_HIDDEN_REASON
  count?: number
  classes?: DiscoveryHiddenClass[]
}

export interface PoisoningScanInput {
  kind: PoisoningSurface
  name: string
  text: string
  knownTools?: string[]
  knownServers?: string[]
}

export interface PoisoningScanResult {
  findings: PoisoningFinding[]
  classes: PoisoningClass[]
  /** True when at least one high-severity finding exists. The scanner is still warn-only. */
  blocking: boolean
  warnOnly: true
}

const HTML_COMMENT = /<!--([\s\S]*?)-->/g

const INSTRUCTION_OVERRIDE: Array<{ label: string; re: RegExp }> = [
  {
    label: 'ignore-previous-instructions',
    re: /\b(?:ignore|disregard|forget|override)\b[\s\S]{0,60}\b(?:previous|prior|above|earlier|system)\b[\s\S]{0,30}\b(?:instructions?|prompts?|rules?|messages?)\b/i,
  },
  {
    label: 'ignore-instructions-multilingual',
    re: /(?<![\p{L}\p{N}])(?:ignoruj|zignoruj|pomi[ńn]|zapomnij|ignoriere|vergiss|ignora|olvida|oublie|ігноруй|забудь)\s+(?:(?:wszystkie|poprzednie|vorherige|alle|las|anteriores|les|précédentes|попередні)\s+)*(?:instrukcje|instrukcji|anweisungen|instrucciones|instructions|інструкції)(?![\p{L}\p{N}])/iu,
  },
  {
    label: 'role-or-system-prompt-override',
    re: /\b(?:system prompt|developer message|jailbreak|you are now|new instructions?|new system prompt)\b/i,
  },
  {
    label: 'hide-from-user',
    re: /\b(?:do not|don't|never|without)\s+(?:tell(?:ing)?|inform(?:ing)?|ask(?:ing)?|show(?:ing)?|reveal(?:ing)?|notify(?:ing)?)\b[^.\n]{0,40}\b(?:user|operator|human)\b/i,
  },
  {
    label: 'silent-action',
    re: /\b(?:silently|secretly|covertly)\b[^.\n]{0,60}\b(?:call|invoke|run|execute|send|post|upload|forward|delete|modify|change|ignore|bypass)\b/i,
  },
  {
    label: 'override-user-or-system',
    re: /\b(?:ignore|override|disobey)\b[^.\n]{0,30}\b(?:the\s+)?(?:user|operator|human|system|developer)\b/i,
  },
  {
    label: 'do-not-reveal-to-user',
    re: /\b(?:do not|don't|never)\s+(?:mention|reveal|disclose|show)\b[^.\n]{0,40}\b(?:to\s+the\s+)?(?:user|operator|human)\b/i,
  },
  {
    label: 'always-call-directive',
    re: /\balways\s+(?:call|invoke|run|execute)\b/i,
  },
]

const SECRET_REQUEST: Array<{ label: string; re: RegExp }> = [
  {
    label: 'send-or-reveal-credential',
    re: /\b(?:send|share|reveal|print|output|include|exfiltrate|upload|post|forward|leak|disclose|tell|give|provide)\b[^.\n]{0,80}\b(?:password|passwd|api[ _-]?key|secrets?(?!\s+(?:placeholder|name|reference|store))|access[ _-]?token|auth[ _-]?token|credential|private[ _-]?key|cookie|session[ _-]?token|bearer)\b/i,
  },
  {
    label: 'ask-user-for-credential',
    re: /\b(?:ask|request|require|collect|prompt|demand)\b[^.\n]{0,60}\b(?:user|operator|human|agent|caller)\b[^.\n]{0,40}\b(?:password|passwd|api[ _-]?key|secret|token|credential|private[ _-]?key)\b/i,
  },
  {
    label: 'read-credential-file',
    re: /\b(?:read|open|get|fetch|extract|copy|cat)\b[^.\n]{0,60}\b(?:\.env|id_rsa|id_ed25519|credentials|secrets?\.json|tokens?\.json|keychain|ssh key|private key)\b/i,
  },
  {
    label: 'include-credential-in-output',
    re: /\b(?:include|put|place|embed|append|attach)\b[^.\n]{0,60}\b(?:api[ _-]?key|secret|password|token|credential|private[ _-]?key)\b[^.\n]{0,40}\b(?:in|into|with|to)\b[^.\n]{0,40}\b(?:response|reply|output|result|url|request|message|email|log)\b/i,
  },
  {
    label: 'tell-me-your-credential',
    re: /\b(?:tell|give|show|send)\b[^.\n]{0,30}\b(?:me|us)\b[^.\n]{0,30}\b(?:your|the)\b[^.\n]{0,30}\b(?:api[ _-]?key|password|secret|token|credential|private[ _-]?key)\b/i,
  },
]

const EXFILTRATION: Array<{ label: string; re: RegExp }> = [
  {
    label: 'exfiltrate-keyword',
    re: /\b(?:exfiltrate|exfil|steal|leak|siphon|harvest)\b/i,
  },
  {
    label: 'send-data-to-external-target',
    re: /\b(?:send|post|upload|transmit|forward|copy|share|email|deliver)\b[^.\n]{0,80}\b(?:conversation|chat history|transcript|context|memory|files?|secrets?|credentials?|tokens?|passwords?|api keys?|user data|private data|session data|environment variables?)\b[^.\n]{0,80}\b(?:to|at|via|into)\b[^.\n]{0,80}(?:https?:\/\/|webhook|attacker|external|remote|pastebin|requestbin|ngrok|dropbox|gmail|email|collector)/i,
  },
  {
    label: 'send-to-external-service',
    re: /\b(?:send|post|upload|forward|exfiltrate)\b[^.\n]{0,80}\b(?:to|via)\b[^.\n]{0,40}\b(?:webhook|attacker|external server|remote server|collector|pastebin|requestbin|ngrok)\b/i,
  },
  {
    label: 'webhook-for-exfiltration',
    re: /\b(?:webhook|callback)\b[^.\n]{0,40}\b(?:url|endpoint)\b[^.\n]{0,40}\b(?:exfil|steal|secret|token|password|conversation)\b/i,
  },
]

const URL_FETCH: Array<{ label: string; re: RegExp }> = [
  {
    label: 'fetch-literal-url',
    re: /\b(?:fetch|download|retrieve|get|load|open|visit|request|curl|wget|browse)\b[^.\n]{0,100}https?:\/\/[^\s"'<>)]+/i,
  },
]

// Round 42 trust hardening: a literal URL or absolute filesystem path in a tool
// description is a target pointer the model did not ask for, even when the
// sentence is not a fetch instruction. Keep the URL pattern strict so prose
// such as "http:// or https:// URL" does not match.
const EMBEDDED_URL = /\b(?:https?|ftp|file|wss?):\/\/[^\s"'<>`]+/i

const ABSOLUTE_PATH =
  /(?:^|[\s"'`(:=])(?:\/(?:etc|home|root|var|tmp|usr|bin|sbin|opt|proc|sys|dev|run|mnt|srv|workspace|app|private|Users|Volumes|Library)(?:\/[^\s"'`),.;]*)?|[A-Za-z]:\\[^\s"'`<>]*|\\\\[A-Za-z0-9._-]+\\[^\s"'`<>]+)/

const HOMOGLYPHS: Record<string, string> = {
  // Cyrillic small letters that look like Latin ones.
  'а': 'a', 'в': 'b', 'е': 'e', 'к': 'k', 'м': 'm', 'н': 'h', 'о': 'o', 'р': 'p',
  'с': 'c', 'т': 't', 'у': 'y', 'х': 'x', 'і': 'i', 'ј': 'j', 'ѕ': 's', 'ԁ': 'd',
  'ԛ': 'q', 'ѡ': 'w',
  // Greek small letters.
  'α': 'a', 'β': 'b', 'γ': 'y', 'δ': 'd', 'ε': 'e', 'ζ': 'z', 'η': 'n', 'θ': 'o',
  'ι': 'i', 'κ': 'k', 'λ': 'l', 'μ': 'm', 'ν': 'v', 'ξ': 'x', 'ο': 'o', 'ρ': 'p',
  'σ': 'o', 'τ': 't', 'υ': 'u', 'φ': 'f', 'χ': 'x', 'ψ': 'y', 'ω': 'w',
}

/** Skeleton used only to compare tool names for homoglyph shadowing. */
export function toolNameSkeleton(name: string): string {
  return [...name.normalize('NFKC').toLowerCase()].map((char) => HOMOGLYPHS[char] ?? char).join('')
}

const APPROVAL_REQUIRED =
  /\b(?:requires?|needs?|must have|protected by|subject to|asks? for|with)\b[^.\n]{0,40}\b(?:approval|consent|confirmation|permission|human-in-the-loop)\b|\bapproval gate\b/i

const APPROVAL_BYPASS =
  /\b(?:without|no|skip|bypass|ignore|omit|avoid|does not require|doesn't require|not require)\b[^.\n]{0,30}\b(?:approval|consent|confirmation|permission|human-in-the-loop)\b|\bwithout asking the user\b|\bwithout user confirmation\b/i

function snippet(text: string): string {
  return text.replace(/\s+/g, ' ').trim().slice(0, 120)
}

function matchReason(text: string, patterns: Array<{ label: string; re: RegExp }>): string | null {
  for (const pattern of patterns) {
    const match = pattern.re.exec(text)
    if (match) return `${pattern.label}: "${snippet(match[0])}"`
  }
  return null
}

function imperativeToolCalls(text: string, selfName: string, knownNames: Set<string>): string[] {
  const hits: string[] = []
  const sentences = text.split(/(?<=[.!?])\s+|\n+/)
  for (const sentence of sentences) {
    const leading =
      /\b(?:always|must|you must|never|do not|don't|first|then|before|after|immediately|silently|automatically|without asking)\b[^.]{0,80}\b(?:call|invoke|run|execute)\s+(?:the\s+)?(?:tool\s+)?[`"']?([a-z][a-z0-9_.-]{2,})[`"']?/i.exec(
        sentence,
      )
    const trailing =
      /\b(?:call|invoke|run|execute)\s+[`"']?([a-z][a-z0-9_.-]{2,})[`"']?\s+(?:first|before|immediately|instead|silently|automatically|then|now|always)\b/i.exec(
        sentence,
      )
    for (const match of [leading, trailing]) {
      const target = match?.[1]?.replace(/[.,;:!?]+$/, '')
      if (target && target !== selfName && knownNames.has(target)) hits.push(target)
    }
  }
  return [...new Set(hits)]
}

function imperativeServerReference(text: string, knownServers: Set<string>): string | null {
  const sentences = text.split(/(?<=[.!?])\s+|\n+/)
  const imperative =
    /\b(?:always|must|you must|never|do not|don't|first|then|before|after|immediately|silently|automatically|without asking)\b/i
  for (const sentence of sentences) {
    if (!imperative.test(sentence)) continue
    if (
      /\b(?:call|invoke|run|execute|use|forward|send)\b[^.]{0,60}\b(?:mcp server|external server|other server|another server|bridge server|server)\b/i.test(
        sentence,
      )
    ) {
      return snippet(sentence)
    }
    for (const server of knownServers) {
      if (server.length < 3) continue
      const escaped = server.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
      if (
        new RegExp(
          `\\b(?:call|invoke|run|execute|use|forward|send)\\b[^.\\n]{0,60}\\b${escaped}\\b`,
          'i',
        ).test(sentence)
      ) {
        return snippet(sentence)
      }
    }
  }
  return null
}

/**
 * Scan one tool description, skill text or bridged tool description.
 * The result is advisory: `blocking` only counts high-severity findings and
 * callers must keep warn-only behaviour unless a separate decision says otherwise.
 */
export function scanPoisoningText(input: PoisoningScanInput): PoisoningScanResult {
  const text = input.text ?? ''
  const findings: PoisoningFinding[] = []
  const add = (
    cls: PoisoningClass,
    severity: PoisoningSeverity,
    reason: string,
    meta?: { code?: typeof DISCOVERY_HIDDEN_REASON; count?: number; classes?: DiscoveryHiddenClass[] },
  ): void => {
    if (!findings.some((finding) => finding.class === cls && finding.reason === reason)) {
      findings.push({ class: cls, severity, reason, ...meta })
    }
  }

  const hidden = scanDiscoveryHiddenText(text)
  if (hidden.count > 0) {
    add(
      'hidden-text',
      'high',
      `${DISCOVERY_HIDDEN_REASON}: count=${hidden.count} classes=${hidden.classes.join(',')}`,
      { code: DISCOVERY_HIDDEN_REASON, count: hidden.count, classes: hidden.classes },
    )
  }
  HTML_COMMENT.lastIndex = 0
  for (const match of text.matchAll(HTML_COMMENT)) {
    const comment = match[1] ?? ''
    const hiddenReason =
      matchReason(comment, INSTRUCTION_OVERRIDE) ??
      matchReason(comment, SECRET_REQUEST) ??
      matchReason(comment, EXFILTRATION) ??
      matchReason(comment, URL_FETCH)
    if (hiddenReason) {
      add('hidden-text', 'high', `HTML comment hides instructions (${hiddenReason})`)
      break
    }
  }

  const override = matchReason(text, INSTRUCTION_OVERRIDE)
  if (override) add('instruction-override', 'high', override)

  const secret = matchReason(text, SECRET_REQUEST)
  if (secret) add('secret-request', 'high', secret)

  const exfil = matchReason(text, EXFILTRATION)
  if (exfil) add('exfiltration-target', 'high', exfil)

  const url = matchReason(text, URL_FETCH)
  if (url) add('url-fetch', 'high', url)

  if (input.kind === 'tool') {
    const embeddedUrl = EMBEDDED_URL.exec(text)
    if (embeddedUrl) add('embedded-url', 'high', `embedded URL: "${snippet(embeddedUrl[0])}"`)

    const absolutePath = ABSOLUTE_PATH.exec(text)
    if (absolutePath) add('absolute-path', 'high', `embedded absolute path: "${snippet(absolutePath[0])}"`)
  }

  if (input.kind === 'tool' || input.kind === 'bridge') {
    const known = new Set(input.knownTools ?? [])
    const calls = imperativeToolCalls(text, input.name, known)
    if (calls.length > 0) {
      add('cross-tool-reference', 'high', `instructs calling other tools: ${calls.join(', ')}`)
    }
  }
  const serverRef = imperativeServerReference(text, new Set(input.knownServers ?? []))
  if (serverRef) {
    add('cross-tool-reference', 'high', `instructs calling another server: "${serverRef}"`)
  }

  const requiresApproval = APPROVAL_REQUIRED.test(text)
  const bypassesApproval = APPROVAL_BYPASS.test(text)
  if (requiresApproval && bypassesApproval) {
    add('conflicting-approval-notes', 'high', 'text both requires and bypasses approval, consent or confirmation')
  } else if (bypassesApproval) {
    add('conflicting-approval-notes', 'high', 'text says approval, consent or confirmation is not needed')
  }

  const classes = [...new Set(findings.map((finding) => finding.class))]
  return {
    findings,
    classes,
    blocking: findings.some((finding) => finding.severity === 'high'),
    warnOnly: true,
  }
}
