/*
  R114 authorization denial and out-of-band approval facts for the card in the
  #security section. Every code, reason, flag, variable, command and path comes
  from console/agent-env-mcp-server/src/lib/authorization-denial.ts,
  console/agent-env-mcp-server/src/irreversible/oob-approvals.ts,
  console/docs/operator-runbook.md (sections 32 and 38), console/README.md and
  console/CHANGELOG.md (R114). The site renders these rows directly so names,
  defaults and flags cannot drift from the server documentation.
*/
export type DenialId =
  | 'authTokenMissing'
  | 'authTokenInvalid'
  | 'authScopeRequired'
  | 'scopeElevation'
  | 'readOnly'
  | 'consentRequired'
  | 'consentExpired'
  | 'consentRevoked'
  | 'paramsMismatch'
  | 'secondEye'
  | 'consentRejected'
  | 'alreadyUsed'
  | 'approvalPending'
  | 'approvalNotFound'
  | 'policyDenied'
  | 'policyApprovalRequired'

export type AuthorizationDenialRow = {
  id: DenialId
  code: string
  reason: string
  requestable: boolean
  approvable: boolean
  retryable: boolean
}

export type ApprovalEnvId = 'enabled' | 'ttl'

export type ApprovalEnvVar = {
  id: ApprovalEnvId
  name: string
  default: string
}

export const AUTHORIZATION_DENIALS: AuthorizationDenialRow[] = [
  { id: 'authTokenMissing', code: 'AUTH_TOKEN_MISSING', reason: 'missing_token', requestable: false, approvable: false, retryable: true },
  { id: 'authTokenInvalid', code: 'AUTH_TOKEN_INVALID', reason: 'invalid_token', requestable: false, approvable: false, retryable: true },
  { id: 'authScopeRequired', code: 'AUTH_SCOPE_REQUIRED', reason: 'missing_scope', requestable: false, approvable: false, retryable: true },
  { id: 'scopeElevation', code: 'MCP_SCOPE_ELEVATION_REQUIRED', reason: 'missing_scope', requestable: true, approvable: false, retryable: true },
  { id: 'readOnly', code: 'READ_ONLY_MODE', reason: 'read_only_access', requestable: false, approvable: false, retryable: false },
  { id: 'consentRequired', code: 'CONSENT_REQUIRED', reason: 'no_consent', requestable: true, approvable: true, retryable: true },
  { id: 'consentExpired', code: 'CONSENT_EXPIRED', reason: 'expired', requestable: true, approvable: true, retryable: true },
  { id: 'consentRevoked', code: 'CONSENT_REVOKED', reason: 'revoked', requestable: false, approvable: false, retryable: false },
  { id: 'paramsMismatch', code: 'CONSENT_PARAMS_MISMATCH', reason: 'params_mismatch', requestable: true, approvable: true, retryable: true },
  { id: 'secondEye', code: 'CONSENT_SECOND_EYE_REQUIRED', reason: 'second_eye_required', requestable: true, approvable: true, retryable: true },
  { id: 'consentRejected', code: 'CONSENT_REJECTED', reason: 'consent_rejected', requestable: true, approvable: false, retryable: false },
  { id: 'alreadyUsed', code: 'CONSENT_ALREADY_USED', reason: 'approval_used', requestable: true, approvable: false, retryable: false },
  { id: 'approvalPending', code: 'APPROVAL_PENDING', reason: 'approval_pending', requestable: true, approvable: true, retryable: true },
  { id: 'approvalNotFound', code: 'APPROVAL_NOT_FOUND', reason: 'approval_not_found', requestable: true, approvable: false, retryable: false },
  { id: 'policyDenied', code: 'POLICY_DENIED', reason: 'policy_denied', requestable: false, approvable: false, retryable: false },
  { id: 'policyApprovalRequired', code: 'POLICY_APPROVAL_REQUIRED', reason: 'policy_approval_required', requestable: true, approvable: true, retryable: true },
]

export const APPROVAL_ENV: ApprovalEnvVar[] = [
  { id: 'enabled', name: 'AGENT_ENV_APPROVALS_OUT_OF_BAND_ENABLED', default: '0' },
  { id: 'ttl', name: 'AGENT_ENV_APPROVALS_OUT_OF_BAND_TTL_MS', default: '900000' },
]

export const APPROVAL_FACTS = {
  envelopeVersion: 1,
  defaultEnabled: '0',
  defaultTtlMs: 900000,
  minTtlMs: 1000,
  maxTtlMs: 86400000,
  denialMetaKey: 'io.github.LukaszZAtos/agent-env/authorizationDenial',
  approvalIdMetaKey: 'io.github.LukaszZAtos/agent-env/approvalId',
  approvalIdHeader: 'X-MCP-Approval-Id',
  approvalsFile: '$AGENT_ENV_HOME/consents/approvals.jsonl',
  approvalIdExample: 'oob_...',
  policyApprovalExample: 'apr_...',
  restStatus: 428,
  cliApprove: 'npx tsx agent-env-mcp-server/src/index.ts --consent approve --id oob_... --by operator',
  cliReject: 'npx tsx agent-env-mcp-server/src/index.ts --consent reject --id oob_... --by operator --note "later"',
  cliList: 'npx tsx agent-env-mcp-server/src/index.ts --consent list --all',
  apiListSpec: 'GET /api/consents/oob',
  apiDecideSpec: 'POST /api/consents/oob/:id/decide',
  apiList: 'curl -H "Authorization: Bearer $ADMIN" http://127.0.0.1:3000/api/consents/oob',
  apiDecide:
    'curl -X POST -H "Authorization: Bearer $ADMIN" -H \'Content-Type: application/json\' -d \'{"decision":"approved"}\' http://127.0.0.1:3000/api/consents/oob/oob_.../decide',
  retryExample: `{
  "method": "tools/call",
  "params": {
    "name": "memory_delete",
    "arguments": { "key": "notes/old" },
    "_meta": {
      "io.github.LukaszZAtos/agent-env/approvalId": "oob_..."
    }
  }
}`,
  legacyCodes: ['IRREVERSIBLE_CONSENT_REQUIRED', 'APPROVAL_REQUIRED', 'READ_ONLY_MODE', 'MCP_SCOPE_ELEVATION_REQUIRED'],
  docs: {
    runbook: 'console/docs/operator-runbook.md',
    readme: 'console/README.md',
    denialSource: 'console/agent-env-mcp-server/src/lib/authorization-denial.ts',
    oobSource: 'console/agent-env-mcp-server/src/irreversible/oob-approvals.ts',
  },
} as const
