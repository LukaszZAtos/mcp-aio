/**
 * R318 / T91: known-decision allowlist for the identity preflight (D32-A).
 *
 * Every entry pins one exact disagreement (field, current value, canonical
 * expected value) to the open decision that owns it. The preflight passes
 * only when the disagreement set equals this list exactly:
 * - a new field is fatal (not allowlisted);
 * - a changed value or changed expected value is fatal (decision named);
 * - a fixed gap still present here is fatal (stale allowlist entry, decision
 *   named);
 * - a removed gap that no longer disagrees is the same stale case.
 *
 * No value is changed here. Empty this list only after D29 settles.
 */
export interface IdentityDisagreement {
  field: string
  value: string
  expected: string
  source?: string
  fix?: string
}

export interface KnownDecisionEntry {
  field: string
  value: string
  expected: string
  decision: string
}

export const KNOWN_DECISION_ALLOWLIST: readonly KnownDecisionEntry[] = [
  {
    field: 'standalone package version',
    value: '0.2.0',
    expected: '0.1.74',
    decision: 'D29',
  },
  {
    field: 'standalone package mcpName',
    value: 'io.github.LukaszZAtos/agent-env-mcp-server',
    expected: 'io.github.LukaszZAtos/agent-env',
    decision: 'D29',
  },
  {
    field: 'server.json name',
    value: 'io.github.LukaszZAtos/agent-env-mcp-server',
    expected: 'io.github.LukaszZAtos/agent-env',
    decision: 'D29',
  },
  {
    field: 'server.json version',
    value: '0.2.0',
    expected: '0.1.74',
    decision: 'D29',
  },
  {
    field: 'server.json packages[0].version',
    value: '0.2.0',
    expected: '0.1.74',
    decision: 'D29',
  },
  {
    field: 'local /.well-known/mcp-registry-auth serverName',
    value: 'io.github/LukaszZAtos/agent-env-mcp-server',
    expected: 'io.github.LukaszZAtos/agent-env',
    decision: 'D29',
  },
]

export interface KnownWarning {
  field: string
  value: string
  expected: string
  decision: string
  source?: string
  fix?: string
}

export interface AllowlistEvaluation {
  ok: boolean
  known: KnownWarning[]
  failures: string[]
}

export function evaluateDisagreements(
  disagreements: readonly IdentityDisagreement[],
  allowlist: readonly KnownDecisionEntry[] = KNOWN_DECISION_ALLOWLIST,
): AllowlistEvaluation {
  const known: KnownWarning[] = []
  const failures: string[] = []
  const seenAllowlistFields = new Set<string>()
  const matchedFields = new Set<string>()

  for (const entry of allowlist) {
    if (seenAllowlistFields.has(entry.field)) {
      failures.push(`FAIL duplicate allowlist entry for "${entry.field}" (${entry.decision}).`)
    }
    seenAllowlistFields.add(entry.field)
  }

  for (const row of disagreements) {
    const entry = allowlist.find((candidate) => candidate.field === row.field)
    if (!entry) {
      failures.push(
        `FAIL new disagreement not in the allowlist: "${row.field}" holds "${row.value}"; expected "${row.expected}". Fix it or review a new decision entry.`,
      )
      continue
    }
    matchedFields.add(entry.field)
    if (row.value !== entry.value || row.expected !== entry.expected) {
      failures.push(
        `FAIL changed known disagreement for ${entry.decision}: "${row.field}" holds "${row.value}" (allowlisted "${entry.value}"); expected "${row.expected}" (allowlisted "${entry.expected}").`,
      )
      continue
    }
    known.push({
      field: row.field,
      value: row.value,
      expected: row.expected,
      decision: entry.decision,
      source: row.source,
      fix: row.fix,
    })
  }

  for (const entry of allowlist) {
    if (matchedFields.has(entry.field)) continue
    failures.push(
      `FAIL fixed known gap still in the allowlist for ${entry.decision}: "${entry.field}" ("${entry.value}" vs "${entry.expected}") no longer disagrees. Remove the entry once ${entry.decision} is settled.`,
    )
  }

  return { ok: failures.length === 0, known, failures }
}
