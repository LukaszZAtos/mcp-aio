/**
 * The one guard every tool passes through before its handler runs.
 *
 * It reads the registry, asks the consent store and writes a ledger line when
 * it refuses. Nothing here is per tool: a call is classified from `tool` and
 * `args`, so a push hidden inside `sandbox_exec` is judged as a push.
 *
 * A refusal is `isError: true` with the action id in the first line, and it is
 * recorded in the C1 ledger as `kind: "irreversible_refused"` with
 * `workPerformed: false`, so "no consent" never looks like "it failed".
 */
import { fileURLToPath } from 'node:url'
import { isBundledRuntime, stdioEntry } from '../lib/asset-paths.js'

import { fail, okJson, type ToolTextResult } from '../lib/result.js'
import {
  attachAuthorizationDenial,
  consentDenial,
  type AuthorizationDenial,
} from '../lib/authorization-denial.js'
import type { ConsentStore } from '../store/consents.js'
import type { OutcomeStore } from '../store/outcomes.js'
import {
  detectIrreversibleCall,
  type IrreversibleAction,
  IRREVERSIBLE_ACTIONS,
  type IrreversibleMatch,
} from './registry.js'

export type AccessMode = 'read' | 'write'

export interface IrreversibleGuardInput {
  tool: string
  args: Record<string, unknown>
  consents: ConsentStore
  outcomes?: OutcomeStore
  accessMode?: AccessMode
  sessionId: string
  agent: string
  registry?: IrreversibleAction[]
  now?: number
}

export type IrreversibleRefusalReason =
  'no_consent' | 'expired' | 'revoked' | 'params_mismatch' | 'second_eye_required' | 'read_only_access'

export interface IrreversibleAllowance {
  allowed: true
  action: IrreversibleAction | null
}

export interface IrreversibleRefusal {
  allowed: false
  response: ToolTextResult
  action: IrreversibleAction
  reason: IrreversibleRefusalReason
  /** True for a dry run: the call was answered with a preview, not refused. */
  preview: boolean
}

export type IrreversibleGuardResult = IrreversibleAllowance | IrreversibleRefusal

/**
 * The CLI entry of the variant that is running, as an absolute path.
 *
 * A relative path only works from one working directory: the console runs from
 * `console/`, the package from its own root, and a path copied from the other
 * variant does not run at all. The absolute path works from both.
 */
function cliEntry(): string {
  if (isBundledRuntime()) return stdioEntry()
  return fileURLToPath(new URL('../index.ts', import.meta.url))
}

function grantHint(action: IrreversibleAction, portable = false): string {
  const ttl = Math.max(1, Math.round(action.consentTtlMs / 60_000))
  const entry = cliEntry()
  const invocation = portable ? 'npx agent-env-mcp-server' : entry.endsWith('.ts') ? `npx tsx ${entry}` : `node ${entry}`
  const command = `${invocation} --consent grant --action ${action.id} --ttl ${ttl}m --by operator`
  const second = action.fourEyes
    ? ' This action requires two different operators (four eyes): issue the second approval with a different --by.'
    : ''
  return `Operator consent: ${command}.${second} Preview without execution: add "dryRun": true.`
}

function refusalReasonText(reason: IrreversibleRefusalReason, action: IrreversibleAction): string {
  switch (reason) {
    case 'read_only_access':
      return `The profile or access mode is read-only, so action "${action.id}" is not available.`
    case 'expired':
      return `Consent for "${action.id}" expired before this call.`
    case 'revoked':
      return `Consent for "${action.id}" was revoked.`
    case 'params_mismatch':
      return `Consent for "${action.id}" covers other parameters (call digest mismatch).`
    case 'second_eye_required':
      return `Approval for "${action.id}" requires two different operators (four eyes).`
    case 'no_consent':
    default:
      return `No operator consent for action "${action.id}".`
  }
}

/** Ask the registry whether this call needs anything at all. */
export function classifyIrreversibleCall(
  tool: string,
  args: Record<string, unknown>,
  registry: IrreversibleAction[] = IRREVERSIBLE_ACTIONS,
): IrreversibleMatch | null {
  return detectIrreversibleCall(tool, args, registry)
}

function safeRemediation(action: IrreversibleAction, requestId?: string | null) {
  return requestId
    ? {
        hint: 'Approve or reject the out-of-band request in the console approval API or with the CLI, then retry with the same approval id.',
        command: `npx agent-env-mcp-server --consent approve --id ${requestId} --by operator`,
        url: `/api/consents/oob/${requestId}/decide`,
      }
    : {
        // The structured denial travels to remote clients and must not expose host paths.
        hint: grantHint(action, true),
        command: `npx agent-env-mcp-server --consent grant --action ${action.id} --by operator`,
        url: null,
      }
}

function denialFor(
  action: IrreversibleAction,
  reason: IrreversibleRefusalReason,
  match: IrreversibleMatch,
  extra: { requestId?: string | null; status?: AuthorizationDenial['status']; requestable?: boolean; retryable?: boolean } = {},
): AuthorizationDenial {
  return consentDenial({
    reason: reason === 'read_only_access' ? 'read_only_access' : reason,
    actionId: action.id,
    paramsDigest: match.paramsHash,
    requestId: extra.requestId ?? null,
    status: extra.status,
    requestable: extra.requestable,
    retryable: extra.retryable,
    remediation: safeRemediation(action, extra.requestId ?? null),
  })
}

export async function guardIrreversibleCall(input: IrreversibleGuardInput): Promise<IrreversibleGuardResult> {
  const match = classifyIrreversibleCall(input.tool, input.args, input.registry ?? IRREVERSIBLE_ACTIONS)
  if (!match || !match.action.requiresConsent) {
    return { allowed: true, action: match?.action ?? null }
  }
  const action = match.action
  const now = input.now ?? Date.now()

  // A preview never executes anything, so it needs no consent: it is how an
  // operator or an agent sees which action a call is before asking for one.
  if (input.args.dryRun === true && action.dryRun) {
    const decision = await input.consents.check({
      action: action.id,
      paramsHash: match.paramsHash,
      fourEyes: action.fourEyes,
      now,
    })
    await recordOutcome(input, 'irreversible_dry_run', 'success', match, {
      reason: 'dry_run',
      workPerformed: false,
      wouldRequireConsent: !decision.ok,
      consentState: decision.ok ? 'granted' : (decision.reason ?? 'no_consent'),
    })
    return {
      allowed: false,
      preview: true,
      action,
      reason: 'no_consent',
      response: okJson({
        dryRun: true,
        executed: false,
        action: {
          id: action.id,
          description: action.description,
          weight: action.weight,
          requiresConsent: action.requiresConsent,
          consumesConsent: true,
        },
        call: {
          tool: input.tool,
          target: match.target,
          paramsHash: match.paramsHash,
        },
        consent: {
          satisfied: decision.ok,
          reason: decision.ok ? null : (decision.reason ?? 'no_consent'),
          grantedBy: decision.grantedBy,
        },
        message: `Preview of action "${action.id}". Nothing was executed.`,
      }),
    }
  }

  if ((input.accessMode ?? 'write') === 'read') {
    await recordOutcome(input, 'irreversible_refused', 'failed', match, {
      reason: 'read_only_access',
      workPerformed: false,
      accessMode: input.accessMode,
    })
    const refusal = fail(
      `IRREVERSIBLE_CONSENT_REQUIRED:${action.id} — ${refusalReasonText('read_only_access', action)}`,
      `${action.description} Enable write access (AGENT_ENV_ACCESS=write or the ops/full profile) and issue the approval: ${grantHint(action)}`,
    )
    return {
      allowed: false,
      preview: false,
      action,
      reason: 'read_only_access',
      response: attachAuthorizationDenial(refusal, denialFor(action, 'read_only_access', match)),
    }
  }

  const decision = await input.consents.check({
    action: action.id,
    paramsHash: match.paramsHash,
    fourEyes: action.fourEyes,
    now,
  })
  if (!decision.ok) {
    const reason = (decision.reason ?? 'no_consent') as IrreversibleRefusalReason
    await recordOutcome(input, 'irreversible_refused', 'failed', match, {
      reason,
      workPerformed: false,
      activeConsents: decision.consents.filter((record) => record.active).length,
      grantedBy: decision.grantedBy,
    })
    const refusal = fail(
      `IRREVERSIBLE_CONSENT_REQUIRED:${action.id} — ${refusalReasonText(reason, action)}`,
      `${action.description} Weight: ${action.weight}. ${grantHint(action)}`,
    )
    return {
      allowed: false,
      preview: false,
      action,
      reason,
      response: attachAuthorizationDenial(refusal, denialFor(action, reason, match)),
    }
  }

  return { allowed: true, action }
}

async function recordOutcome(
  input: IrreversibleGuardInput,
  kind: 'irreversible_refused' | 'irreversible_dry_run',
  outcome: 'success' | 'failed',
  match: IrreversibleMatch,
  extra: Record<string, unknown>,
): Promise<void> {
  if (!input.outcomes) return
  await input.outcomes
    .record({
      source: 'irreversible',
      kind,
      outcome,
      sessionId: input.sessionId,
      agent: input.agent,
      evidence: {
        action: match.action.id,
        actionWeight: match.action.weight,
        tool: input.tool,
        target: match.target,
        paramsHash: match.paramsHash,
        matchedBy: match.matchedBy,
        fourEyes: match.action.fourEyes,
        ...extra,
      },
    })
    .catch(() => undefined)
}
