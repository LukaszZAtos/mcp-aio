import { createHash } from 'node:crypto'

import { acceptedContent, inputRequired, type ServerContext } from '@modelcontextprotocol/server'
import { z } from 'zod'

import {
  clientSupportsElicitationMode,
  isModernRequest,
  mrtrCodec,
  mrtrDigest,
  mrtrStateTtlSeconds,
  PROTOCOL_VERSION_META_KEY,
  CLIENT_CAPABILITIES_META_KEY,
  type ElicitationCompleteSender,
} from '../irreversible/mrtr.js'
import { failCode } from './result.js'

/**
 * R3 form elicitation for one missing read parameter.
 *
 * When a modern client with the `elicitation` capability calls a read tool
 * without its single required parameter, the server asks for that value with
 * one form instead of returning a validation error. A client without the
 * capability keeps the existing INVALID_ARGUMENTS error with a hint.
 */
export interface ElicitSpec {
  field: string
  description: string
}

export const ELICITATION_FIELDS: Record<string, ElicitSpec> = {
  memory_get: { field: 'key', description: 'Memory note key to read, for example architecture/overview' },
  fs_read: { field: 'path', description: 'Workspace or sandbox relative file path to read' },
  goal_get: { field: 'goalId', description: 'Goal id to inspect, for example goal_...' },
  handover_read: { field: 'id', description: 'Handover id or session id to read' },
  skill_read: { field: 'name', description: 'Skill name or slug to read' },
  mcp_apps_diff: { field: 'path', description: 'Workspace-relative file path to diff against Git HEAD' },
}

const ELICIT_FIELD_TOKEN = (field: string) => field

function formSchema(spec: ElicitSpec): z.ZodObject<Record<string, z.ZodString>> {
  return z.object({
    [spec.field]: z.string().min(1).max(400).describe(spec.description),
  })
}

export interface MaybeElicitInput {
  tool: string
  args: Record<string, unknown>
  missingField: string
  ctx: ServerContext | undefined
  home: string
  profileId: string
  tokenId: string | null
}

export type ElicitOutcome =
  | { kind: 'response'; response: unknown }
  | { kind: 'resolved'; args: Record<string, unknown> }
  | { kind: 'fallback' }

export async function maybeElicitMissingField(input: MaybeElicitInput): Promise<ElicitOutcome> {
  const spec = ELICITATION_FIELDS[input.tool]
  if (!spec || input.missingField !== spec.field) return { kind: 'fallback' }
  if (!isModernRequest(input.ctx) || !clientSupportsElicitationMode(input.ctx, 'form')) return { kind: 'fallback' }
  if (input.args[spec.field] !== undefined) return { kind: 'fallback' }

  const responses = input.ctx?.mcpReq.inputResponses
  if (responses && Object.keys(responses).length > 0) {
    const accepted = acceptedContent(responses, ELICIT_FIELD_TOKEN(spec.field), formSchema(spec)) as
      | Record<string, unknown>
      | undefined
    const value = accepted?.[spec.field]
    if (typeof value === 'string' && value.trim().length > 0) {
      return { kind: 'resolved', args: { ...input.args, [spec.field]: value.trim() } }
    }
    const raw = responses[ELICIT_FIELD_TOKEN(spec.field)] as { action?: unknown } | undefined
    if (raw && (raw.action === 'decline' || raw.action === 'cancel')) {
      return {
        kind: 'response',
        response: failCode(
          'MRTR_DECLINED',
          `The operator ${raw.action === 'cancel' ? 'cancelled' : 'declined'} the request for "${spec.field}". Nothing was read.`,
          `Call ${input.tool} again with ${spec.field} when you have the value.`,
        ),
      }
    }
  }

  const ts = Date.now()
  const digest = mrtrDigest({
    tool: input.tool,
    args: input.args,
    profileId: input.profileId,
    tokenId: input.tokenId,
    ts,
  })
  const requestState = await mrtrCodec(input.home).mint(
    { v: 1, tool: input.tool, digest, profile: input.profileId, token: input.tokenId, ts },
    input.ctx,
  )
  const key = ELICIT_FIELD_TOKEN(spec.field)
  return {
    kind: 'response',
    response: inputRequired({
      inputRequests: {
        [key]: inputRequired.elicit({
          message: `${input.tool} needs "${spec.field}". ${spec.description}.`,
          requestedSchema: formSchema(spec),
        }),
      },
      requestState,
    }),
  }
}

/** R150 (L4): URL-mode elicitation key and hard URL validation. */
export const URL_ELICITATION_KEY = 'payment'

const SENSITIVE_KEY_RE =
  /(token|secret|password|passwd|pwd|passcode|api[_-]?key|apikey|access[_-]?key|private[_-]?key|credential|authorization|signature|jwt|cvv|cvc|iban)/i
const SENSITIVE_EXACT_KEYS = new Set(['key', 'sig', 'auth', 'code', 'card', 'pan'])
const SECRET_VALUE_RE =
  /\b(?:aenv_[A-Za-z0-9_-]{8,}|sk-[A-Za-z0-9_-]{8,}|(?:ghp|gho|ghu|ghs|ghr)_[A-Za-z0-9]{8,}|AKIA[0-9A-Z]{12,}|AIza[0-9A-Za-z_-]{12,}|xox[baprs]-[A-Za-z0-9-]{8,}|eyJ[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+|Bearer\s+[A-Za-z0-9._~+/=-]{8,})\b/i

function looksSensitive(key: string, value: string): boolean {
  const normalizedKey = key.trim().toLowerCase()
  if (SENSITIVE_KEY_RE.test(normalizedKey) || SENSITIVE_EXACT_KEYS.has(normalizedKey)) return true
  return SECRET_VALUE_RE.test(value)
}

function decodeSafely(value: string): string {
  try {
    return decodeURIComponent(value)
  } catch {
    return value
  }
}

function hasSensitiveUrlData(url: URL): boolean {
  for (const [key, value] of url.searchParams.entries()) {
    if (looksSensitive(decodeSafely(key), decodeSafely(value))) return true
  }
  const rawQuery = url.search.replace(/^\?/, '')
  if (rawQuery) {
    for (const pair of rawQuery.split('&')) {
      const [rawKey = '', rawValue = ''] = pair.split('=')
      if (looksSensitive(decodeSafely(rawKey), decodeSafely(rawValue))) return true
    }
  }
  const fragment = url.hash.replace(/^#/, '')
  if (fragment) {
    if (SECRET_VALUE_RE.test(decodeSafely(fragment))) return true
    for (const part of fragment.split(/[&;]/)) {
      const [rawKey = '', rawValue = ''] = part.split('=')
      if (rawKey && looksSensitive(decodeSafely(rawKey), decodeSafely(rawValue))) return true
    }
    // A bare fragment that looks like a token is not a safe section anchor.
    const bare = decodeSafely(fragment)
    if (bare.length >= 24 && /^[A-Za-z0-9._~+/=-]+$/.test(bare) && /[A-Za-z]/.test(bare) && /[0-9]/.test(bare)) {
      return true
    }
  }
  return false
}

export type ElicitationUrlFailure =
  | 'invalid_url'
  | 'not_https'
  | 'credentials'
  | 'sensitive_data'
  | 'host_not_allowed'

export type ElicitationUrlCheck =
  | { ok: true; url: string; host: string }
  | { ok: false; reason: ElicitationUrlFailure; message: string }

export class ElicitationUrlError extends Error {
  readonly code = 'ELICITATION_URL_INVALID'
  readonly reason: ElicitationUrlFailure

  constructor(reason: ElicitationUrlFailure, message: string) {
    super(message)
    this.name = 'ElicitationUrlError'
    this.reason = reason
  }
}

function urlFailure(reason: ElicitationUrlFailure, message: string): ElicitationUrlCheck {
  return { ok: false, reason, message }
}

/**
 * Validate a URL for URL-mode elicitation. Only HTTPS is accepted; userinfo,
 * sensitive query or fragment parameters and hosts outside the optional
 * allowlist are rejected. Error messages never include the raw URL.
 */
export function validateElicitationUrl(
  rawUrl: string,
  options: { allowedHosts?: readonly string[] } = {},
): ElicitationUrlCheck {
  if (typeof rawUrl !== 'string' || !rawUrl.trim() || rawUrl.length > 4096) {
    return urlFailure('invalid_url', 'URL elicitation requires a valid URL of at most 4096 characters.')
  }
  let url: URL
  try {
    url = new URL(rawUrl.trim())
  } catch {
    return urlFailure('invalid_url', 'URL elicitation requires a valid absolute URL.')
  }
  if (url.protocol !== 'https:') {
    return urlFailure('not_https', 'URL elicitation requires an https URL.')
  }
  if (url.username || url.password) {
    return urlFailure('credentials', 'URL elicitation rejects credentials in the URL.')
  }
  if (!url.hostname) {
    return urlFailure('invalid_url', 'URL elicitation requires a URL with a host.')
  }
  if (hasSensitiveUrlData(url)) {
    return urlFailure(
      'sensitive_data',
      'URL elicitation rejects tokens, keys or other secret parameters in the query or fragment.',
    )
  }
  const allowedHosts = (options.allowedHosts ?? [])
    .map((entry) => entry.trim().toLowerCase())
    .filter((entry) => entry.length > 0)
  const host = url.hostname.toLowerCase()
  if (allowedHosts.length > 0 && !allowedHosts.includes(host)) {
    return urlFailure('host_not_allowed', 'URL elicitation host is not on the configured provider allowlist.')
  }
  return { ok: true, url: url.toString(), host }
}

export interface UrlElicitationInput {
  message: string
  url: string
  requestState: string
  allowedHosts?: readonly string[]
  structuredContent?: Record<string, unknown>
  meta?: Record<string, unknown>
  key?: string
  /** R158: id shared by the URL request and notifications/elicitation/complete. */
  elicitationId?: string
}

export function urlElicitationIdFor(requestState: string, explicit?: string): string {
  const trimmed = typeof explicit === 'string' ? explicit.trim() : ''
  if (trimmed) return trimmed.slice(0, 128)
  return `el_${createHash('sha256').update(requestState, 'utf8').digest('hex').slice(0, 24)}`
}

/**
 * Build an `input_required` result with one URL-mode `elicitation/create`.
 * The server checks the URL locally and never fetches it.
 */
export function urlElicitation(input: UrlElicitationInput): ReturnType<typeof inputRequired> {
  const message = input.message.trim()
  if (!message) throw new ElicitationUrlError('invalid_url', 'URL elicitation requires a non-empty message.')
  if (typeof input.requestState !== 'string' || !input.requestState) {
    throw new ElicitationUrlError('invalid_url', 'URL elicitation requires a signed requestState.')
  }
  const checked = validateElicitationUrl(input.url, { allowedHosts: input.allowedHosts })
  if (!checked.ok) throw new ElicitationUrlError(checked.reason, checked.message)
  const elicitationId = urlElicitationIdFor(input.requestState, input.elicitationId)
  const elicitParams = { message, url: checked.url, elicitationId } as { message: string; url: string }
  const base = inputRequired({
    inputRequests: {
      [input.key ?? URL_ELICITATION_KEY]: inputRequired.elicitUrl(elicitParams),
    },
    requestState: input.requestState,
  })
  return {
    ...base,
    ...(input.structuredContent ? { structuredContent: input.structuredContent } : {}),
    ...(input.meta ? { _meta: input.meta } : {}),
  } as ReturnType<typeof inputRequired>
}

export { PROTOCOL_VERSION_META_KEY, CLIENT_CAPABILITIES_META_KEY }

export type UrlElicitationOutcome = 'accepted' | 'rejected' | 'timeout' | 'failed'

interface TrackedUrlElicitation {
  elicitationId: string
  expiresAt: number
  sent: boolean
  sender?: ElicitationCompleteSender
  timer?: ReturnType<typeof setTimeout>
}

const MAX_TRACKED_URL_ELICITATIONS = 256
const urlElicitations = new Map<string, TrackedUrlElicitation>()

function pruneUrlElicitations(now: number, keepId?: string): void {
  for (const [id, entry] of urlElicitations) {
    if (id !== keepId && entry.expiresAt <= now) {
      if (entry.timer !== undefined) clearTimeout(entry.timer)
      urlElicitations.delete(id)
    }
  }
  while (urlElicitations.size > MAX_TRACKED_URL_ELICITATIONS) {
    const oldest = urlElicitations.keys().next().value
    if (oldest === undefined) break
    const entry = urlElicitations.get(oldest)
    if (entry?.timer !== undefined) clearTimeout(entry.timer)
    urlElicitations.delete(oldest)
  }
}

/**
 * R158: remember one issued URL elicitation and schedule its timeout completion.
 * Clients without URL mode are not tracked and never receive a notification.
 */
export function registerUrlElicitation(input: {
  elicitationId: string
  ctx: ServerContext | undefined
  expiresAt?: number
  sender?: ElicitationCompleteSender
  now?: number
}): boolean {
  const elicitationId = input.elicitationId.trim()
  if (!elicitationId) return false
  if (!isModernRequest(input.ctx) || !clientSupportsElicitationMode(input.ctx, 'url')) return false
  const now = input.now ?? Date.now()
  pruneUrlElicitations(now)
  if (urlElicitations.has(elicitationId)) return true
  const expiresAt = input.expiresAt ?? now + mrtrStateTtlSeconds() * 1000
  const entry: TrackedUrlElicitation = { elicitationId, expiresAt, sent: false, sender: input.sender }
  const delay = expiresAt - now
  if (entry.sender && delay > 0 && Number.isFinite(delay)) {
    entry.timer = setTimeout(() => {
      void completeUrlElicitation({ elicitationId, outcome: 'timeout' })
    }, Math.min(delay, 2_147_483_647))
    entry.timer.unref?.()
  }
  urlElicitations.set(elicitationId, entry)
  while (urlElicitations.size > MAX_TRACKED_URL_ELICITATIONS) {
    const oldest = urlElicitations.keys().next().value
    if (oldest === undefined) break
    const old = urlElicitations.get(oldest)
    if (old?.timer !== undefined) clearTimeout(old.timer)
    urlElicitations.delete(oldest)
  }
  return true
}

/**
 * Send notifications/elicitation/complete once for one URL elicitation:
 * accepted, rejected/cancelled or timed out. A closed transport or send error
 * is swallowed so the tool call keeps its normal result.
 */
export async function completeUrlElicitation(input: {
  elicitationId: string
  outcome: UrlElicitationOutcome
  sender?: ElicitationCompleteSender
  now?: number
}): Promise<boolean> {
  const elicitationId = input.elicitationId.trim()
  if (!elicitationId) return false
  const now = input.now ?? Date.now()
  pruneUrlElicitations(now, elicitationId)
  const existing = urlElicitations.get(elicitationId)
  if (existing?.sent) return false
  const sender = input.sender ?? existing?.sender
  if (!sender) return false
  if (existing) {
    if (existing.timer !== undefined) clearTimeout(existing.timer)
    existing.timer = undefined
    existing.sent = true
    existing.sender = undefined
    // Keep the tombstone long enough to reject a duplicate completion even
    // after the original state TTL has elapsed.
    existing.expiresAt = Math.max(existing.expiresAt, now + mrtrStateTtlSeconds() * 1000)
  } else {
    urlElicitations.set(elicitationId, {
      elicitationId,
      expiresAt: now + mrtrStateTtlSeconds() * 1000,
      sent: true,
    })
    while (urlElicitations.size > MAX_TRACKED_URL_ELICITATIONS) {
      const oldest = urlElicitations.keys().next().value
      if (oldest === undefined) break
      const old = urlElicitations.get(oldest)
      if (old?.timer !== undefined) clearTimeout(old.timer)
      urlElicitations.delete(oldest)
    }
  }
  try {
    await sender(elicitationId)
    return true
  } catch {
    return false
  }
}

/**
 * R158: when a modern URL-capable client retries with the answer to its URL
 * elicitation (accept, decline or cancel), complete that elicitation. The
 * signed state supplies the id; form MRTR state and other calls have no eid.
 */
export async function completeUrlElicitationOnRetry(input: {
  ctx: ServerContext | undefined
  sender?: ElicitationCompleteSender
  now?: number
}): Promise<boolean> {
  const ctx = input.ctx
  if (!ctx || !isModernRequest(ctx) || !clientSupportsElicitationMode(ctx, 'url')) return false
  const responses = ctx.mcpReq?.inputResponses
  if (!responses || typeof responses !== 'object') return false
  const answer = responses[URL_ELICITATION_KEY] as { action?: unknown } | undefined
  if (!answer || typeof answer !== 'object') return false
  const action = answer.action
  if (action !== 'accept' && action !== 'decline' && action !== 'cancel') return false
  let state: { eid?: unknown } | undefined
  try {
    state = ctx.mcpReq.requestState<{ eid?: unknown }>()
  } catch {
    return false
  }
  const elicitationId = state && typeof state.eid === 'string' ? state.eid : ''
  if (!elicitationId) return false
  return completeUrlElicitation({
    elicitationId,
    outcome: action === 'accept' ? 'accepted' : 'rejected',
    sender: input.sender,
    now: input.now,
  })
}
