/**
 * Confirmations over multi-round-trip requests (roadmap P4, protocol 2026-07-28).
 *
 * In the modern era a tool that needs consent does not fail: it answers
 * `input_required` with one embedded `elicitation/create` and an opaque
 * `requestState`. The client asks the user, then repeats the same `tools/call`
 * with `inputResponses` and the echoed `requestState`.
 *
 * The endpoint is stateless, so the state is self-contained: an HMAC-signed
 * payload (the SDK codec) that carries the call fingerprint — tool name,
 * normalized arguments, profile, token id and timestamp — and expires after
 * five minutes. The fingerprint is recomputed on re-entry, so state minted for
 * one call cannot authorize another: swapped arguments, another profile or
 * another token fail before the handler runs.
 *
 * Only `no_consent`, `expired` and `params_mismatch` move to MRTR. A revoked
 * consent, a read-only profile and a four-eyes action keep the old refusal: one
 * client confirmation is not a second operator.
 */
import { createHash, randomBytes } from 'node:crypto'
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'

import {
  acceptedContent,
  createRequestStateCodec,
  inputRequired,
  type ServerContext,
} from '@modelcontextprotocol/server'
import { z } from 'zod'

import { failCode, type ToolTextResult } from '../lib/result.js'
import type { IrreversibleRefusalReason } from './guard.js'
import type { IrreversibleAction } from './registry.js'

/** The key the server assigns to its one embedded input request. */
export const MRTR_CONFIRM_KEY = 'approve'
/** Without the operator knob, a confirmation lives as long as the roadmap says. */
export const MRTR_DEFAULT_TTL_SECONDS = 300
/** The file the state key is kept in when no shared secret is configured. */
export const MRTR_STATE_FILE = 'mrtr-state.key'
/** The reserved `_meta` keys, as the 2026-07-28 envelope spells them. */
export const PROTOCOL_VERSION_META_KEY = 'io.modelcontextprotocol/protocolVersion'
export const CLIENT_CAPABILITIES_META_KEY = 'io.modelcontextprotocol/clientCapabilities'
export const MRTR_MODERN_ERA = '2026-07-28'

/** The refusals a single confirmation can answer; the rest keep the old path. */
const MRTR_REASONS: ReadonlyArray<IrreversibleRefusalReason> = ['no_consent', 'expired', 'params_mismatch']

/** What the signed state carries. The SDK adds the expiry and the MAC. */
export interface MrtrStatePayload {
  v: 1
  tool: string
  digest: string
  profile: string
  token: string | null
  ts: number
  /** R158: URL elicitation id carried by paid URL-mode state. */
  eid?: string
}

interface MrtrStateCodec {
  mint: (payload: MrtrStatePayload, ctx?: ServerContext) => Promise<string>
  verify: (state: string, ctx: ServerContext) => Promise<MrtrStatePayload>
}

/** The form a client fills in: one boolean, so no free text is ever sent. */
export const mrtrConfirmationSchema = z.object({
  approve: z.boolean().describe('true confirms the action; false declines it'),
})

/** A confirmation answer: a tool result or the `input_required` driver payload. */
export type MrtrResponse = ToolTextResult | ReturnType<typeof inputRequired>

export interface MrtrConfirmationInput {
  tool: string
  args: Record<string, unknown>
  action: IrreversibleAction
  reason: IrreversibleRefusalReason
  ctx: ServerContext | undefined
  profileId: string
  tokenId: string | null
  /** The agent home that owns the state key. */
  home: string
  now?: number
}

export type MrtrConfirmationResult =
  | { kind: 'execute' }
  | { kind: 'response'; response: MrtrResponse }
  | { kind: 'fallback' }

const keyCache = new Map<string, Uint8Array>()
const codecCache = new Map<string, MrtrStateCodec>()

/**
 * The HMAC key for one home.
 *
 * `AGENT_ENV_MRTR_STATE_KEY` wins when it is at least 32 bytes, so several
 * server instances can verify each other's state. Otherwise the key is
 * generated once and kept next to the other home files: a restart must not
 * turn a live confirmation into an error.
 */
export function mrtrStateKey(home: string): Uint8Array {
  const cached = keyCache.get(home)
  if (cached) return cached
  const fromEnv = process.env.AGENT_ENV_MRTR_STATE_KEY?.trim()
  let key: Uint8Array
  if (fromEnv && Buffer.byteLength(fromEnv, 'utf8') >= 32) {
    key = new Uint8Array(Buffer.from(fromEnv, 'utf8'))
  } else {
    const file = join(home, MRTR_STATE_FILE)
    let stored: Uint8Array | null = null
    try {
      const hex = readFileSync(file, 'utf8').trim()
      const parsed = new Uint8Array(Buffer.from(hex, 'hex'))
      if (parsed.byteLength >= 32) stored = parsed
    } catch {
      stored = null
    }
    if (stored) {
      key = stored
    } else {
      key = new Uint8Array(randomBytes(32))
      mkdirSync(dirname(file), { recursive: true })
      writeFileSync(file, `${Buffer.from(key).toString('hex')}\n`, { mode: 0o600 })
    }
  }
  keyCache.set(home, key)
  return key
}

/** Five minutes, unless an operator narrows it for a test or a short flow. */
export function mrtrStateTtlSeconds(): number {
  const raw = Number.parseInt(process.env.AGENT_ENV_MRTR_STATE_TTL_SECONDS ?? '', 10)
  if (!Number.isFinite(raw) || raw < 1) return MRTR_DEFAULT_TTL_SECONDS
  return Math.min(raw, 3_600)
}

/** One codec per home, so a key is read and a signer built once. */
export function mrtrCodec(home: string): MrtrStateCodec {
  const cached = codecCache.get(home)
  if (cached) return cached
  const codec = createRequestStateCodec<MrtrStatePayload>({
    key: mrtrStateKey(home),
    ttlSeconds: mrtrStateTtlSeconds(),
    // The state belongs to the method that minted it; another method never
    // verifies against it.
    bind: (ctx) => ctx.mcpReq.method,
  })
  codecCache.set(home, codec)
  return codec
}

function canonicalize(value: unknown): unknown {
  if (value === null || typeof value !== 'object') return value
  if (Array.isArray(value)) return value.map(canonicalize)
  const record = value as Record<string, unknown>
  const sorted: Record<string, unknown> = {}
  for (const key of Object.keys(record).sort()) sorted[key] = canonicalize(record[key])
  return sorted
}

/**
 * The call fingerprint. The timestamp is part of the signed payload, not of
 * what the client picks: a retry reuses the minted value, so a different
 * argument list hashes to a different digest.
 */
export function mrtrDigest(input: {
  tool: string
  args: Record<string, unknown>
  profileId: string
  tokenId: string | null
  ts: number
}): string {
  const canonical = JSON.stringify(
    canonicalize({
      tool: input.tool,
      args: input.args,
      profile: input.profileId,
      token: input.tokenId,
      ts: input.ts,
    }),
  )
  return createHash('sha256').update(canonical, 'utf8').digest('hex')
}

function envelopeOf(ctx: ServerContext | undefined): Record<string, unknown> | undefined {
  const envelope = ctx?.mcpReq?.envelope
  return envelope && typeof envelope === 'object' ? (envelope as Record<string, unknown>) : undefined
}

/** A 2026-07-28 request carries the envelope; a 2025 request never does. */
export function isModernRequest(ctx: ServerContext | undefined): boolean {
  return envelopeOf(ctx)?.[PROTOCOL_VERSION_META_KEY] === MRTR_MODERN_ERA
}

/** R150: the two elicitation modes a client can declare on 2026-07-28. */
export type ElicitationMode = 'form' | 'url'

/**
 * A client declares elicitation modes per the 2026-07-28 capability object:
 * `elicitation: {}` means form only, `{ form: {}, url: {} }` means both,
 * `{ url: {} }` means URL only. A missing or malformed capability supports
 * neither mode.
 */
export function clientSupportsElicitationMode(
  ctx: ServerContext | undefined,
  mode: ElicitationMode,
): boolean {
  const capabilities = envelopeOf(ctx)?.[CLIENT_CAPABILITIES_META_KEY]
  if (!capabilities || typeof capabilities !== 'object' || Array.isArray(capabilities)) return false
  const elicitation = (capabilities as Record<string, unknown>).elicitation
  if (!elicitation || typeof elicitation !== 'object' || Array.isArray(elicitation)) return false
  const modes = elicitation as Record<string, unknown>
  if (mode === 'url') return modes.url !== undefined && modes.url !== null
  if (Object.prototype.hasOwnProperty.call(modes, 'form')) return modes.form !== undefined && modes.form !== null
  // The empty capability object keeps its pre-mode meaning: form support.
  return !Object.prototype.hasOwnProperty.call(modes, 'url')
}

/** A client without form `elicitation` cannot answer an embedded form elicitation. */
export function clientSupportsElicitation(ctx: ServerContext | undefined): boolean {
  return clientSupportsElicitationMode(ctx, 'form')
}

/** R158: URL-mode completion notification and its per-request sender. */
export const ELICITATION_COMPLETE_METHOD = 'notifications/elicitation/complete'

export type ElicitationCompleteSender = (elicitationId: string) => void | Promise<void>

interface NotificationLike {
  method?: string
  params?: unknown
}

interface PatchableProtocol {
  _notificationViaCodec?: (
    codec: unknown,
    notification: NotificationLike,
    options?: unknown,
  ) => Promise<unknown>
  _sendNotificationMessage?: (message: unknown, options?: unknown) => Promise<unknown>
  _envelopeOutbound?: (message: unknown) => unknown
  [key: symbol]: unknown
}

const ELICITATION_COMPLETE_PATCH = Symbol.for('mcp-aio.r158.elicitationCompletePatch')

/**
 * R158: the SDK's 2026 era table dropped notifications/elicitation/complete,
 * so its normal notify path rejects the spec method before it reaches the
 * transport. Patch each connected Server instance to pass this one method to
 * the transport; every other notification keeps the SDK path.
 */
export function installElicitationCompleteNotify(server: unknown): void {
  const root = server as { server?: unknown } | undefined
  const protocol = (root && typeof root === 'object' && 'server' in root ? root.server : root) as
    | PatchableProtocol
    | undefined
  if (!protocol || protocol[ELICITATION_COMPLETE_PATCH] === true) return
  const original = protocol._notificationViaCodec
  const sendMessage = protocol._sendNotificationMessage
  if (typeof original !== 'function' || typeof sendMessage !== 'function') return
  protocol._notificationViaCodec = async function (codec, notification, options) {
    if (notification?.method === ELICITATION_COMPLETE_METHOD) {
      const message = { jsonrpc: '2.0', ...notification }
      const enveloped = typeof protocol._envelopeOutbound === 'function' ? protocol._envelopeOutbound(message) : message
      await sendMessage.call(protocol, enveloped, options)
      return
    }
    return original.call(protocol, codec, notification, options)
  }
  protocol[ELICITATION_COMPLETE_PATCH] = true
}

/** Sends the completion on the current request exchange through ctx.mcpReq.notify. */
export function urlElicitationSender(ctx: ServerContext | undefined): ElicitationCompleteSender | undefined {
  const notify = ctx?.mcpReq?.notify
  if (typeof notify !== 'function') return undefined
  return async (elicitationId: string) => {
    await notify({
      method: ELICITATION_COMPLETE_METHOD,
      params: { elicitationId },
    } as never)
  }
}

/** A fresh opaque id for one URL-mode elicitation; no URL or secret enters it. */
export function newUrlElicitationId(): string {
  return `el_${randomBytes(12).toString('hex')}`
}

function reasonText(action: IrreversibleAction): string {
  return `Action "${action.id}": ${action.description}`
}

function stateMismatch(): ToolTextResult {
  return failCode(
    'MRTR_STATE_MISMATCH',
    'The requestState does not match this call: the tool, the arguments, the profile or the token changed.',
    'Start the call again without requestState, approve the same arguments, and send the state the server returned.',
  )
}

/**
 * Answers a consent refusal in the modern era, or says that the old path stays.
 *
 * `execute` means the client approved this exact call on a retry: the caller
 * runs the handler. `response` is the whole answer (the input request, or a
 * refusal with a stable code). `fallback` means the caller keeps the existing
 * refusal: legacy era, no elicitation capability, four eyes, revoked consent or
 * a read-only profile.
 */
export async function maybeMrtrConfirmation(input: MrtrConfirmationInput): Promise<MrtrConfirmationResult> {
  if (!isModernRequest(input.ctx) || !clientSupportsElicitationMode(input.ctx, 'form')) return { kind: 'fallback' }
  if (input.action.fourEyes || !MRTR_REASONS.includes(input.reason)) return { kind: 'fallback' }

  const responses = input.ctx?.mcpReq.inputResponses
  const state = input.ctx?.mcpReq.requestState<MrtrStatePayload>()
  const isRetry = Boolean(responses && Object.keys(responses).length > 0)

  if (isRetry) {
    // No state means the client skipped the round-trip contract: never run.
    if (!state) {
      return {
        kind: 'response',
        response: failCode(
          'MRTR_REQUEST_STATE_REQUIRED',
          'A retried call must send back the requestState the server minted.',
          'Repeat the call with the requestState from the input_required result. Nothing was executed.',
        ),
      }
    }
    const digest = mrtrDigest({
      tool: input.tool,
      args: input.args,
      profileId: input.profileId,
      tokenId: input.tokenId,
      ts: state.ts,
    })
    if (
      state.tool !== input.tool ||
      state.digest !== digest ||
      state.profile !== input.profileId ||
      state.token !== input.tokenId
    ) {
      return { kind: 'response', response: stateMismatch() }
    }

    const answer = responses?.[MRTR_CONFIRM_KEY] as { action?: unknown } | undefined
    if (!answer || typeof answer !== 'object') {
      return {
        kind: 'response',
        response: failCode(
          'MRTR_INPUT_MISSING',
          `The retry carries no "${MRTR_CONFIRM_KEY}" answer.`,
          'Answer the elicitation request and send the response under its own key. Nothing was executed.',
        ),
      }
    }
    if (answer.action === 'decline' || answer.action === 'cancel') {
      const cancelled = answer.action === 'cancel'
      return {
        kind: 'response',
        response: failCode(
          cancelled ? 'MRTR_CANCELLED' : 'MRTR_DECLINED',
          `${reasonText(input.action)} The operator ${cancelled ? 'cancelled' : 'declined'} the confirmation. Nothing was executed.`,
          'Run the call again when the action is wanted, or grant a consent in the console for this action.',
        ),
      }
    }
    const accepted = acceptedContent(responses, MRTR_CONFIRM_KEY, mrtrConfirmationSchema)
    if (accepted?.approve !== true) {
      return {
        kind: 'response',
        response: failCode(
          'MRTR_DECLINED',
          `${reasonText(input.action)} The answer did not approve the action. Nothing was executed.`,
          'Run the call again when the action is wanted, or grant a consent in the console for this action.',
        ),
      }
    }
    return { kind: 'execute' }
  }

  const ts = input.now ?? Date.now()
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

  return {
    kind: 'response',
    response: inputRequired({
      inputRequests: {
        [MRTR_CONFIRM_KEY]: inputRequired.elicit({
          message: `Approve "${input.tool}"? ${reasonText(input.action)} Nothing runs until the answer is accepted.`,
          requestedSchema: mrtrConfirmationSchema,
        }),
      },
      requestState,
    }),
  }
}
