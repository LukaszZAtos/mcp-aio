/**
 * Audit trail for policy rule changes (POLICY-AUDIT-1, closing phase 2 of the plan in
 * `docs/ecc-parity-plan.md`).
 *
 * `policy_status` answers "what does the gate do now"; nothing answered "who changed the rules,
 * when and from which session". With rule authoring exposed as an MCP tool, an unexplained
 * `allow` in the list is a real risk, so every write lands in the outcome ledger that the audit
 * bundle already collects.
 *
 * The ledger is an audit trail, not a transaction participant: a write that cannot be recorded
 * must not fail the change the caller asked for, because then the operator is stuck fixing the
 * ledger instead of the gate. Failures are swallowed on purpose and the caller gets its result.
 */
import type { AgentContext } from './context.js'
import type { OutcomeStatus, OutcomeStore } from '../store/outcomes.js'

export type PolicyChangeKind = 'policy_rule_write' | 'policy_rule_delete'

export async function recordPolicyChange(
  outcomes: OutcomeStore | undefined,
  context: Pick<AgentContext, 'sessionId' | 'agent'>,
  kind: PolicyChangeKind,
  outcome: OutcomeStatus,
  evidence: Record<string, unknown>,
): Promise<boolean> {
  if (!outcomes) return false
  try {
    const result = await outcomes.record({
      source: 'mcp',
      kind,
      outcome,
      sessionId: context.sessionId,
      agent: context.agent,
      evidence,
    })
    return result.ok
  } catch {
    return false
  }
}
