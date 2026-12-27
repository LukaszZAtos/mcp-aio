import { demoMode, stripSeedEntries } from './demo.js'
import { MESSAGES } from './messages.js'
import { redactMessage, redactText } from './redact.js'
import { neutralizeDiscoveryText } from './discovery-neutralize.js'
import { safeHead } from './text-safety.js'
import { activeUserLanguage } from './request-lang.js'
import { localizeUserText } from './user-language.js'

export function attachStructuredContent<
  T extends {
    isError?: boolean
    content?: Array<{ type?: string; text?: string }>
    structuredContent?: Record<string, unknown>
  },
>(result: T | undefined): T | undefined {
  if (!result || typeof result !== 'object' || result.isError || result.structuredContent !== undefined) {
    return result
  }
  const text = (result.content ?? [])
    .filter((block) => block.type === 'text' && typeof block.text === 'string')
    .map((block) => block.text as string)
    .join('\n')
  if (!text) return result
  try {
    const parsed = JSON.parse(text) as unknown
    if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
      return { ...result, structuredContent: parsed as Record<string, unknown> }
    }
  } catch {
    // Plain text still gets a structured envelope below; the text stays intact.
  }
  return { ...result, structuredContent: { text } }
}

export interface ToolTextResult {
  [key: string]: unknown
  isError?: boolean
  content: Array<{ type: 'text'; text: string }>
  /** Optional protocol result metadata, e.g. the R114 authorization denial. */
  _meta?: Record<string, unknown>
  /**
   * The same object the text block serialises, for the 2026-07-28 revision.
   * Only the tools with a declared `outputSchema` are validated against one; a
   * tool without a schema may still carry it and a client reads it as data.
   */
  structuredContent?: Record<string, unknown>
}

/**
 * One error shape for every tool: `{ ok: false, code, message, hint }`.
 *
 * The code is stable and machine readable (`IRREVERSIBLE_CONSENT_REQUIRED`,
 * `unknown_model`, `INVALID_ARGUMENTS`, ...), the message says what happened in
 * one sentence, and the hint says what to do next. A tool that already wrote a
 * `CODE: text` message keeps both the code and its message; anything else
 * becomes `TOOL_ERROR`.
 */
export interface ToolErrorBody {
  ok: false
  code: string
  message: string
  hint: string | null
}

const CODE_PREFIX = /^([A-Za-z][A-Za-z0-9_]{1,60}):\s*/

function cleanErrorText(text: string): string {
  return neutralizeDiscoveryText(text, 'error').text
}

function errorResult(code: string, message: string, hint: string | null): ToolTextResult {
  let safeMessage = cleanErrorText(message)
  let safeHint = hint === null ? null : cleanErrorText(hint)
  // R548: only with MCP_USER_LANGUAGE=on does the request language localize
  // the shared human-facing error and hint text; with the flag off this is a
  // no-op and the result stays byte-for-byte the old one.
  const userLang = activeUserLanguage()
  if (userLang && userLang !== 'en') {
    safeMessage = localizeUserText(safeMessage, userLang)
    if (safeHint !== null) safeHint = localizeUserText(safeHint, userLang)
  }
  const body: ToolErrorBody = { ok: false, code, message: safeMessage, hint: safeHint }
  return {
    isError: true,
    content: [{ type: 'text', text: JSON.stringify(body, null, 2) }],
  }
}

export function okJson(data: unknown, extraSecrets: string[] = []): ToolTextResult {
  const safe = redactMessage(data, extraSecrets)
  // A fresh home must not look like a used one: seed rows are demo data and
  // only leave the server when the demo flag is on. When they do, the payload
  // says so with `demo: true`.
  const visible = demoMode() ? markDemo(safe) : stripSeedEntries(safe)
  const text = JSON.stringify(visible, null, 2)
  const result: ToolTextResult = { content: [{ type: 'text', text }] }
  // Roadmap P3: the text block stays what it was and the object goes next to it,
  // so a client reads the same answer twice instead of parsing JSON out of text.
  // The protocol wants an object here, so an array or a scalar stays text only.
  if (visible && typeof visible === 'object' && !Array.isArray(visible)) {
    result.structuredContent = visible as Record<string, unknown>
  }
  return result
}

/**
 * The one reply that hands a freshly minted secret to its owner.
 *
 * `okJson` redacts every aenv_ token, which is right for a report and wrong for
 * the single call that exists to deliver a new one: the operator would never see
 * it. Only token delivery uses this helper, and it is never used for a value
 * that came from somewhere else.
 */
export function okJsonFreshSecret(data: unknown): ToolTextResult {
  return { content: [{ type: 'text', text: JSON.stringify(data, null, 2) }] }
}

function markDemo(value: unknown): unknown {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return value
  const text = JSON.stringify(value)
  if (!text.includes('_seed_')) return value
  return { ...(value as Record<string, unknown>), demo: true }
}

function defaultHintFor(message: string): string | null {
  if (/^SSRF_BLOCKED\b/.test(message)) {
    return 'Use a public http(s) address. Local, private and link-local addresses are blocked on purpose; do not retry this one.'
  }
  if (/^File "[^"]+" not found in skill /i.test(message)) {
    return 'Call skill_read without file and pick a path from the files list.'
  }
  if (/^Skill "[^"]*" not found/i.test(message)) {
    return 'Call skill_list to see the installed skills. If it is not installed, find it with skill_browse {"query": "..."} and install it with skill_import.'
  }
  if (/^No public git repository\b/i.test(message)) {
    return 'Check the owner and repository name, or search all sources with skill_browse {"query": "..."}.'
  }
  if (/\b(file|path|directory|folder)\s+"[^"]+"\s+(?:was\s+)?not found\b/i.test(message)) {
    return 'Check the path: list the directory with fs_list and check the scope (workspace or sandbox), then retry with an existing path.'
  }
  if (/\b(not found|does not exist|no such|unknown)\b/i.test(message)) {
    return 'Check the id with the matching list tool (for example memory_list, task_list, goal_list or agent_list), then retry with an existing id.'
  }
  if (/\b(permission denied|forbidden|not allowed|unauthorized|access denied)\b/i.test(message)) {
    return 'Check the token scopes and the active profile; ask the operator to grant the missing scope or use an allowed tool.'
  }
  if (/\b(rate limit|too many requests|throttl)\b/i.test(message)) {
    return 'Wait for the retry window (Retry-After or X-RateLimit-Reset), then call the tool again.'
  }
  if (/\b(no github token|token missing|missing token|token is required)\b/i.test(message)) {
    return 'Set the required token in the server environment or configuration, then call the tool again; never put a token in a repository file.'
  }
  if (/\b(escapes? .*root|outside .*workspace|path traversal|absolute path not allowed)\b/i.test(message)) {
    return 'Use a workspace or sandbox relative path inside the allowed root; do not use ".." or absolute paths.'
  }
  if (/\b(unreachable|upstream|timed out|timeout|connection refused)\b/i.test(message)) {
    return 'Stop and check the upstream service or network, then retry once when it is reachable; do not loop.'
  }
  return null
}

export function fail(message: string, hint?: string, extraSecrets: string[] = []): ToolTextResult {
  const safeMessage = redactText(message, extraSecrets)
  const safeHint = hint
    ? redactText(hint, extraSecrets)
    : (() => {
        const fallback = defaultHintFor(safeMessage)
        return fallback ? redactText(fallback, extraSecrets) : null
      })()
  const match = CODE_PREFIX.exec(safeMessage)
  if (match) {
    // The code moves into its own field and the message keeps the text callers
    // already log ("APPROVAL_REQUIRED:req_7f — ..."): the approval id stays
    // readable and the code gets a stable place.
    return errorResult(match[1]!, safeMessage, safeHint)
  }
  return errorResult('TOOL_ERROR', safeMessage, safeHint)
}

/**
 * A missing project is not a generic tool error: it has its own code and says
 * what to do. Tools wrap their catch block with this helper so the hint is the
 * same everywhere.
 */
export function failForProjectError(error: unknown): ToolTextResult | null {
  const message = describeError(error)
  if (message.includes('NO_ACTIVE_PROJECT')) {
    return failCode('NO_ACTIVE_PROJECT', MESSAGES.noActiveProject, MESSAGES.noActiveProjectHint)
  }
  if (message.includes('PROJECT_NOT_FOUND')) {
    const cleaned = message.replace(/^[A-Z_]+:\s*/, '')
    return failCode('PROJECT_NOT_FOUND', cleaned, MESSAGES.projectNotFoundHint)
  }
  return null
}

/** A refusal with a code the caller can branch on. */
export function failCode(
  code: string,
  message: string,
  hint?: string,
  extraSecrets: string[] = [],
): ToolTextResult {
  const safeMessage = redactText(message, extraSecrets)
  const safeHint = hint
    ? redactText(hint, extraSecrets)
    : (() => {
        const fallback = defaultHintFor(safeMessage)
        return fallback ? redactText(fallback, extraSecrets) : null
      })()
  return errorResult(code, safeMessage, safeHint)
}

export function describeError(error: unknown, extraSecrets: string[] = []): string {
  if (error instanceof Error) {
    return cleanErrorText(redactText(error.message || error.name, extraSecrets))
  }
  return cleanErrorText(redactText(String(error), extraSecrets))
}

export function capText(
  text: string,
  maxChars: number,
): { text: string; truncated: boolean; originalChars: number } {
  const originalChars = text.length
  if (originalChars <= maxChars) {
    return { text, truncated: false, originalChars }
  }
  const head = Math.max(100, maxChars - 80)
  return {
    text: `${safeHead(text, head)}\n... [truncated ${originalChars - head} chars; cap ${maxChars} chars, total ${originalChars} chars]`,
    truncated: true,
    originalChars,
  }
}

/**
 * R86: a tool can declare the byte limit its result must fit in inline. When
 * the result is larger, the runtime stores the complete result as an artifact
 * and returns a summary with a resource_link instead of a silent preview.
 * The symbol lives on the result object only and never reaches the wire.
 */
export const RESULT_LIMIT_BYTES = Symbol('mcpResultLimitBytes')

export function withResultLimit<T extends object>(result: T, maxBytes: number): T {
  if (!Number.isFinite(maxBytes) || maxBytes <= 0) return result
  Object.defineProperty(result, RESULT_LIMIT_BYTES, {
    value: Math.floor(maxBytes),
    enumerable: false,
    configurable: true,
  })
  return result
}

export function resultLimitOf(result: unknown): number | undefined {
  if (!result || typeof result !== 'object') return undefined
  const value = (result as Record<PropertyKey, unknown>)[RESULT_LIMIT_BYTES]
  return typeof value === 'number' && Number.isFinite(value) && value > 0 ? value : undefined
}
