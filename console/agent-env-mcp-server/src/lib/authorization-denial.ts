/**
 * R114: one structural shape for authorization refusals (SEP-2643 / SEP-2848).
 *
 * Every refusal keeps its legacy tool/HTTP code and human text. The structural
 * envelope lives in `structuredContent` and in `_meta` under a private key, so
 * an agent can tell "ask for approval", "retry with the same id" and "stop"
 * apart without parsing prose. It never carries arguments, tokens, headers,
 * secrets or local filesystem paths.
 */
import type { ToolTextResult } from './result.js'
import type { TokenBudgetSnapshot } from './token-period-budget.js'

export const AUTHORIZATION_DENIAL_META_KEY = 'io.github.LukaszZAtos/agent-env/authorizationDenial'
export const APPROVAL_ID_META_KEY = 'io.github.LukaszZAtos/agent-env/approvalId'
export const APPROVAL_ID_HEADER = 'x-mcp-approval-id'

export type AuthorizationDenialCode =
  | 'AUTH_TOKEN_MISSING'
  | 'AUTH_TOKEN_INVALID'
  | 'AUTH_SCOPE_REQUIRED'
  | 'MCP_SCOPE_ELEVATION_REQUIRED'
  | 'READ_ONLY_MODE'
  | 'IRREVERSIBLE_CONSENT_REQUIRED'
  | 'CONSENT_REQUIRED'
  | 'CONSENT_EXPIRED'
  | 'CONSENT_REVOKED'
  | 'CONSENT_PARAMS_MISMATCH'
  | 'CONSENT_SECOND_EYE_REQUIRED'
  | 'CONSENT_REJECTED'
  | 'CONSENT_ALREADY_USED'
  | 'APPROVAL_PENDING'
  | 'APPROVAL_NOT_FOUND'
  | 'POLICY_DENIED'
  | 'POLICY_APPROVAL_REQUIRED'
  | 'RATE_LIMITED'
  | 'PROFILE_UNKNOWN'
  | 'TOOL_NOT_IN_PROFILE'
  | 'AGENT_LIMIT_EXCEEDED'
  | 'TOKEN_BUDGET_EXCEEDED'

export type AuthorizationDenialStatus = 'none' | 'pending' | 'approved' | 'rejected' | 'expired' | 'consumed'

export interface AuthorizationDenial {
  version: 1
  code: AuthorizationDenialCode
  reason: string
  requestable: boolean
  retryable: boolean
  approvable: boolean
  requiredScopes: string[]
  requestId: string | null
  approvalId: string | null
  actionId: string | null
  paramsDigest: string | null
  status: AuthorizationDenialStatus
  legacyCode: string | null
  /** R125: present on RATE_LIMITED denials, in milliseconds and whole seconds. */
  retryAfterMs?: number
  retryAfterSeconds?: number
  /** R135: short English next step for first-contact errors. */
  next_step?: string
  /** R155: own-agent usage when a daily cost/task limit blocks the call. */
  agentLimit?: {
    kind: 'cost_usd' | 'tasks_per_day'
    limit: number
    used: number
    day: string
    resetsAt: string
  }
  /** R210: own-token period budget state when a token budget refuses the call. */
  tokenBudget?: TokenBudgetSnapshot
  remediation: {
    hint: string | null
    command: string | null
    url: string | null
  }
}

export interface AuthorizationDenialInput {
  code: AuthorizationDenialCode
  reason: string
  requestable?: boolean
  retryable?: boolean
  approvable?: boolean
  requiredScopes?: string[]
  requestId?: string | null
  approvalId?: string | null
  actionId?: string | null
  paramsDigest?: string | null
  status?: AuthorizationDenialStatus
  legacyCode?: string | null
  retryAfterMs?: number
  retryAfterSeconds?: number
  next_step?: string
  tokenBudget?: TokenBudgetSnapshot
  remediation?: { hint?: string | null; command?: string | null; url?: string | null }
}

export function makeAuthorizationDenial(input: AuthorizationDenialInput): AuthorizationDenial {
  return {
    version: 1,
    code: input.code,
    reason: input.reason,
    requestable: input.requestable ?? false,
    retryable: input.retryable ?? false,
    approvable: input.approvable ?? false,
    requiredScopes: [...(input.requiredScopes ?? [])],
    requestId: input.requestId ?? null,
    approvalId: input.approvalId ?? input.requestId ?? null,
    actionId: input.actionId ?? null,
    paramsDigest: input.paramsDigest ?? null,
    status: input.status ?? 'none',
    legacyCode: input.legacyCode ?? null,
    ...(typeof input.retryAfterMs === 'number' ? { retryAfterMs: input.retryAfterMs } : {}),
    ...(typeof input.retryAfterSeconds === 'number' ? { retryAfterSeconds: input.retryAfterSeconds } : {}),
    ...(typeof input.next_step === 'string' && input.next_step.trim() ? { next_step: input.next_step.trim() } : {}),
    ...(input.tokenBudget ? { tokenBudget: input.tokenBudget } : {}),
    remediation: {
      hint: input.remediation?.hint ?? null,
      command: input.remediation?.command ?? null,
      url: input.remediation?.url ?? null,
    },
  }
}

export function attachAuthorizationDenial(result: ToolTextResult, denial: AuthorizationDenial): ToolTextResult {
  const existingMeta =
    result._meta && typeof result._meta === 'object' && !Array.isArray(result._meta) ? result._meta : {}
  return {
    ...result,
    structuredContent: { ...denial },
    _meta: {
      ...existingMeta,
      [AUTHORIZATION_DENIAL_META_KEY]: denial,
    },
  }
}

/** Envelope for a consent/irreversible refusal, keeping the old tool code. */
export function consentDenial(input: {
  reason: string
  actionId: string
  paramsDigest: string
  requestId?: string | null
  status?: AuthorizationDenialStatus
  requestable?: boolean
  retryable?: boolean
  approvable?: boolean
  remediation?: { hint?: string | null; command?: string | null; url?: string | null }
}): AuthorizationDenial {
  const reason = input.reason
  const code: AuthorizationDenialCode =
    reason === 'expired'
      ? 'CONSENT_EXPIRED'
      : reason === 'revoked'
        ? 'CONSENT_REVOKED'
        : reason === 'params_mismatch'
          ? 'CONSENT_PARAMS_MISMATCH'
          : reason === 'second_eye_required'
            ? 'CONSENT_SECOND_EYE_REQUIRED'
            : reason === 'read_only_access'
              ? 'READ_ONLY_MODE'
              : reason === 'consent_rejected'
                ? 'CONSENT_REJECTED'
                : reason === 'approval_pending'
                  ? 'APPROVAL_PENDING'
                  : reason === 'approval_used'
                    ? 'CONSENT_ALREADY_USED'
                    : reason === 'approval_not_found'
                      ? 'APPROVAL_NOT_FOUND'
                      : 'CONSENT_REQUIRED'
  const legacyCode = 'IRREVERSIBLE_CONSENT_REQUIRED'
  const requestable =
    input.requestable ??
    (reason === 'no_consent' || reason === 'expired' || reason === 'params_mismatch' || reason === 'second_eye_required')
  const approvable =
    input.approvable ??
    (reason === 'no_consent' || reason === 'expired' || reason === 'params_mismatch' || reason === 'second_eye_required')
  return makeAuthorizationDenial({
    code,
    reason,
    requestable,
    retryable: input.retryable ?? requestable,
    approvable,
    requestId: input.requestId ?? null,
    approvalId: input.requestId ?? null,
    actionId: input.actionId,
    paramsDigest: input.paramsDigest,
    status: input.status ?? (reason === 'no_consent' ? 'none' : reason === 'expired' ? 'expired' : 'none'),
    legacyCode,
    remediation: input.remediation,
  })
}

/** Envelope for a missing scope or a bad/missing Bearer token on HTTP/REST. */
export const NEXT_STEP_AUTH =
  'Authenticate with OAuth 2.1 via /.well-known/oauth-protected-resource (DCR/CIMD) or send Authorization: Bearer <token>, then retry.'
export const NEXT_STEP_SCOPE = 'Use a token with the mcp:call scope, then retry.'
export const UNKNOWN_PROFILE_MESSAGE = 'Unknown profile: use gateway or another valid profile id.'
export const NEXT_STEP_GATEWAY =
  'Use profile gateway (?profile=gateway); other valid profiles are minimal, coding, orchestrator, research, ops and full. On gateway, call tool_search first.'
export const NEXT_STEP_TOOL_SEARCH =
  'Call tool_search to find a tool allowed in this profile, then call tool_dispatch with its exact name; if none fits, call submit_feedback.'

export function authDenial(input: {
  code: 'AUTH_TOKEN_MISSING' | 'AUTH_TOKEN_INVALID' | 'AUTH_SCOPE_REQUIRED' | 'MCP_SCOPE_ELEVATION_REQUIRED'
  requiredScopes?: string[]
  remediationHint?: string | null
  remediationCommand?: string | null
  remediationUrl?: string | null
  legacyCode?: string | null
}): AuthorizationDenial {
  const scope = input.code === 'AUTH_SCOPE_REQUIRED' || input.code === 'MCP_SCOPE_ELEVATION_REQUIRED'
  const requestable = input.code === 'MCP_SCOPE_ELEVATION_REQUIRED'
  const reason =
    input.code === 'AUTH_TOKEN_MISSING'
      ? 'missing_token'
      : input.code === 'AUTH_TOKEN_INVALID'
        ? 'invalid_token'
        : 'missing_scope'
  const nextStep =
    input.code === 'AUTH_TOKEN_MISSING' || input.code === 'AUTH_TOKEN_INVALID'
      ? NEXT_STEP_AUTH
      : input.code === 'AUTH_SCOPE_REQUIRED'
        ? NEXT_STEP_SCOPE
        : undefined
  return makeAuthorizationDenial({
    code: input.code,
    reason,
    requestable,
    retryable: true,
    approvable: false,
    requiredScopes: input.requiredScopes ?? [],
    legacyCode: input.legacyCode ?? null,
    ...(nextStep ? { next_step: nextStep } : {}),
    remediation: {
      hint: input.remediationHint ?? null,
      command: input.remediationCommand ?? null,
      url: input.remediationUrl ?? null,
    },
  })
}

export function approvalIdFromEnvelope(envelope: Record<string, unknown> | undefined): string | null {
  if (!envelope) return null
  const candidates = [
    envelope[APPROVAL_ID_META_KEY],
    envelope['io.github.LukaszZAtos/agent-env/approval-request-id'],
    envelope['io.modelcontextprotocol/approvalId'],
    envelope.approvalId,
    envelope.requestId,
  ]
  for (const candidate of candidates) {
    if (typeof candidate === 'string') {
      const trimmed = candidate.trim()
      if (/^oob_[A-Za-z0-9_-]{4,120}$/.test(trimmed)) return trimmed
    }
  }
  return null
}
