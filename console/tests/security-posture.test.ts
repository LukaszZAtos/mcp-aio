import assert from 'node:assert/strict'

import { defaultOutputGuardrailPolicy } from '../agent-env-mcp-server/src/lib/output-guardrail.js'
import { evaluateSecurityPosture } from '../agent-env-mcp-server/src/lib/security-posture.js'
import { defaultTeamMemoryRules } from '../agent-env-mcp-server/src/lib/team-memory-policy.js'

// 1. Hardened hub scores grade A with low Lethal Trifecta risk.
const hardened = evaluateSecurityPosture({
  bridgedServers: [
    {
      id: 'srv_1',
      name: 'docs-reader',
      enabled: true,
      exposeNativeTools: true,
      pinStatus: 'pinned',
      policy: {
        allowedTools: ['search_docs'],
        allowedEgressFields: ['query'],
        maxCallsPerWindow: 60,
      },
    },
  ],
  outputGuardrail: { ...defaultOutputGuardrailPolicy(), mode: 'sanitize' },
  loopGuard: { trackedTokens: 4, trippedTokens: 0 },
  skillProvenance: {
    trustedKeyCount: 2,
    drift: { checked: 3, verifiedCount: 3, driftedCount: 0, missingCount: 0 },
  },
  memoryGovernance: { rules: defaultTeamMemoryRules(), pendingProposals: 1 },
  traceAnomalies: { status: 'healthy', riskScore: 0, counts: { total: 0, high: 0, medium: 0, low: 0 }, findings: [] },
})
assert.equal(hardened.format, 'mcp-aio-security-posture-v1')
assert.equal(hardened.score, 100)
assert.equal(hardened.grade, 'A')
assert.equal(hardened.lethalTrifectaRisk, 'low')
assert.equal(hardened.counts.total, 0)
assert.equal(hardened.checks.length, 6)
assert.ok(hardened.checks.every((c) => c.status === 'pass'))

// 2. Exposed hub scores grade F with high Lethal Trifecta risk and deterministic severity order.
const exposed = evaluateSecurityPosture({
  bridgedServers: [
    {
      id: 'srv_bad',
      name: 'untrusted-ext',
      enabled: true,
      exposeNativeTools: true,
      pinStatus: 'drift_detected',
      policy: {
        allowedTools: null,
        allowedEgressFields: null,
        maxCallsPerWindow: null,
      },
    },
  ],
  outputGuardrail: { ...defaultOutputGuardrailPolicy(), enabled: false },
  loopGuard: { trackedTokens: 3, trippedTokens: 2 },
  skillProvenance: {
    trustedKeyCount: 0,
    drift: { checked: 1, verifiedCount: 0, driftedCount: 1, missingCount: 1 },
  },
  memoryGovernance: {
    rules: defaultTeamMemoryRules().map((r) =>
      r.prefix === 'security/' ? { ...r, allowSelfApproval: true } : r,
    ),
    pendingProposals: 25,
  },
  traceAnomalies: {
    status: 'critical',
    riskScore: 80,
    counts: { total: 2, high: 2, medium: 0, low: 0 },
    findings: [
      {
        id: 'denial:tok_x',
        kind: 'policy_denial_probe',
        severity: 'high',
        subjectType: 'token',
        subject: 'tok_x',
        score: 84,
        summary: 'Repeated denials',
        metrics: { denialCount: 6 },
        remediation: 'Rotate token',
      },
    ],
  },
})
assert.equal(exposed.grade, 'F')
assert.equal(exposed.lethalTrifectaRisk, 'high')
assert.equal(exposed.findings[0]?.severity, 'critical')
assert.ok(exposed.findings.some((f) => f.id === 'bridge_schema_drift:srv_bad'))
assert.ok(exposed.findings.some((f) => f.id === 'lethal_trifecta_unrestricted_bridge:srv_bad' && f.severity === 'critical'))
assert.ok(exposed.findings.some((f) => f.id === 'output_guardrail_disabled'))
assert.ok(exposed.findings.some((f) => f.id === 'pinned_skill_drift'))
assert.ok(exposed.findings.some((f) => f.id === 'memory_self_approval_enabled:security/'))
assert.ok(exposed.findings.some((f) => f.id === 'active_policy_denial_probes'))

console.log('PASS security-posture tests (hardened A/low-risk, exposed F/high-risk Lethal Trifecta, deterministic ordering)')
