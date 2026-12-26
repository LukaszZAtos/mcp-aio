/**
 * Red-team "Lethal Trifecta" and live gateway security posture self-audit.
 * Pure ASCII English, zero external dependencies.
 */
import type { BridgeTrustPolicy } from './bridge-policy.js'
import type { GatewayCachePolicy } from './gateway-cache.js'
import type { OutputGuardrailPolicy } from './output-guardrail.js'
import type { SkillDriftReport } from './skill-provenance.js'
import type { TeamMemoryRule } from './team-memory-policy.js'
import type { TraceAnomalyReport } from './trace-anomaly.js'

export type SecurityPostureSeverity = 'critical' | 'high' | 'medium' | 'low'
export type SecurityPostureDimension =
  | 'lethal_trifecta'
  | 'output_guardrail'
  | 'loop_guard'
  | 'skill_provenance'
  | 'memory_governance'
  | 'trace_anomalies'

export interface SecurityPostureFinding {
  id: string
  dimension: SecurityPostureDimension
  severity: SecurityPostureSeverity
  title: string
  detail: string
  remediation: string
  endpoint: string
}

export interface SecurityPostureCheck {
  dimension: SecurityPostureDimension
  status: 'pass' | 'warn' | 'fail'
  summary: string
}

export interface SecurityPostureBridgeInput {
  id: string
  name: string
  enabled: boolean
  exposeNativeTools: boolean
  pinStatus?: string | null
  policy: Pick<BridgeTrustPolicy, 'allowedTools' | 'allowedEgressFields' | 'maxCallsPerWindow'>
}

export interface SecurityPostureInput {
  bridgedServers: SecurityPostureBridgeInput[]
  outputGuardrail: OutputGuardrailPolicy
  loopGuard: {
    trackedTokens: number
    trippedTokens: number
  }
  skillProvenance: {
    trustedKeyCount: number
    drift: Pick<SkillDriftReport, 'checked' | 'verifiedCount' | 'driftedCount' | 'missingCount'>
  }
  memoryGovernance: {
    rules: readonly TeamMemoryRule[]
    pendingProposals: number
  }
  traceAnomalies: Pick<TraceAnomalyReport, 'status' | 'riskScore' | 'counts' | 'findings'>
  gatewayCache?: Pick<GatewayCachePolicy, 'enabled' | 'maxEntries'>
}

export interface SecurityPostureReport {
  format: 'mcp-aio-security-posture-v1'
  generatedAt: string
  score: number
  grade: 'A' | 'B' | 'C' | 'D' | 'F'
  lethalTrifectaRisk: 'low' | 'medium' | 'high'
  checks: SecurityPostureCheck[]
  counts: {
    total: number
    critical: number
    high: number
    medium: number
    low: number
  }
  findings: SecurityPostureFinding[]
}

const SEVERITY_ORDER: Readonly<Record<SecurityPostureSeverity, number>> = {
  critical: 0,
  high: 1,
  medium: 2,
  low: 3,
}

const SEVERITY_PENALTY: Readonly<Record<SecurityPostureSeverity, number>> = {
  critical: 25,
  high: 15,
  medium: 7,
  low: 3,
}

function checkStatusForFindings(items: readonly SecurityPostureFinding[]): 'pass' | 'warn' | 'fail' {
  if (items.some((f) => f.severity === 'critical' || f.severity === 'high')) return 'fail'
  if (items.length > 0) return 'warn'
  return 'pass'
}

export function evaluateSecurityPosture(
  input: SecurityPostureInput,
  nowIso = new Date().toISOString(),
): SecurityPostureReport {
  const findings: SecurityPostureFinding[] = []
  const enabledBridges = input.bridgedServers.filter((srv) => srv.enabled)

  // 1. Lethal Trifecta & external bridge boundary.
  for (const srv of enabledBridges) {
    if (srv.pinStatus === 'drift_detected') {
      findings.push({
        id: `bridge_schema_drift:${srv.id}`,
        dimension: 'lethal_trifecta',
        severity: 'critical',
        title: `Bridge schema drift detected on "${srv.name}"`,
        detail: 'Upstream tool definitions changed relative to the pinned SHA-256 digest (rug-pull risk).',
        remediation: 'Inspect the updated upstream tool manifest and re-pin only after operator review.',
        endpoint: `/api/mcp-bridge/servers/${srv.id}`,
      })
    }
    if (srv.policy.allowedTools === null && srv.policy.allowedEgressFields === null) {
      findings.push({
        id: `lethal_trifecta_unrestricted_bridge:${srv.id}`,
        dimension: 'lethal_trifecta',
        severity: srv.exposeNativeTools ? 'critical' : 'high',
        title: `Unrestricted bridge "${srv.name}" exposes Lethal Trifecta surface`,
        detail: 'Enabled external MCP server has neither a tool allowlist nor an egress field allowlist.',
        remediation: 'Configure allowedTools and allowedEgressFields on the bridge trust policy.',
        endpoint: `/api/mcp-bridge/servers/${srv.id}/policy`,
      })
    } else if (srv.policy.allowedEgressFields === null) {
      findings.push({
        id: `bridge_no_egress_allowlist:${srv.id}`,
        dimension: 'lethal_trifecta',
        severity: 'medium',
        title: `Bridge "${srv.name}" has no egress field allowlist`,
        detail: 'All argument fields may leave the trust boundary when invoking tools on this server.',
        remediation: 'Restrict allowedEgressFields to the minimum argument keys required.',
        endpoint: `/api/mcp-bridge/servers/${srv.id}/policy`,
      })
    }
    if (srv.pinStatus !== 'pinned' && srv.pinStatus !== 'drift_detected') {
      findings.push({
        id: `bridge_unpinned_schema:${srv.id}`,
        dimension: 'lethal_trifecta',
        severity: 'medium',
        title: `Bridge "${srv.name}" schema is not pinned`,
        detail: 'Unpinned upstream definitions cannot detect silent tool-description poisoning.',
        remediation: 'Sync and pin the bridge schema digest before enabling native tool exposure.',
        endpoint: `/api/mcp-bridge/servers/${srv.id}`,
      })
    }
  }

  // 2. Runtime output guardrail & DLP.
  const og = input.outputGuardrail
  if (!og.enabled) {
    findings.push({
      id: 'output_guardrail_disabled',
      dimension: 'output_guardrail',
      severity: 'critical',
      title: 'Runtime output guardrail is disabled',
      detail: 'Outbound bridge results can re-enter the LLM context without injection, beacon, or DLP checks.',
      remediation: 'Enable outputGuardrail in sanitize or block mode.',
      endpoint: '/api/operator/output-guardrail',
    })
  } else {
    if (og.mode === 'observe') {
      findings.push({
        id: 'output_guardrail_observe_only',
        dimension: 'output_guardrail',
        severity: 'medium',
        title: 'Output guardrail is in observe-only mode',
        detail: 'Findings are logged but prompt injections, beacons, and PII are not neutralized or blocked.',
        remediation: 'Switch output guardrail mode to sanitize or block.',
        endpoint: '/api/operator/output-guardrail',
      })
    }
    if (!og.redactSecrets) {
      findings.push({
        id: 'output_guardrail_secrets_off',
        dimension: 'output_guardrail',
        severity: 'high',
        title: 'Secret DLP redaction is disabled',
        detail: 'Credentials and API tokens in tool outputs are not masked before returning to callers.',
        remediation: 'Set redactSecrets to true on the output guardrail policy.',
        endpoint: '/api/operator/output-guardrail',
      })
    }
    if (!og.neutralizeBeacons || !og.neutralizeInjections) {
      findings.push({
        id: 'output_guardrail_neutralization_partial',
        dimension: 'output_guardrail',
        severity: 'medium',
        title: 'Output guardrail neutralization is partially disabled',
        detail: 'Either external exfiltration beacons or prompt-injection lines are not neutralized.',
        remediation: 'Enable both neutralizeBeacons and neutralizeInjections.',
        endpoint: '/api/operator/output-guardrail',
      })
    }
  }

  // 3. Per-token hard loop guard.
  if (input.loopGuard.trippedTokens > 0) {
    findings.push({
      id: 'loop_guard_tripped_tokens',
      dimension: 'loop_guard',
      severity: 'medium',
      title: `${input.loopGuard.trippedTokens} token(s) currently tripped by loop guard`,
      detail: 'Active runaway call loops or consecutive error storms triggered automatic cooldowns.',
      remediation: 'Inspect recent traces for the tripped token(s) and reset only after root cause is fixed.',
      endpoint: '/api/operator/loop-guard',
    })
  }

  // 4. Signed skill provenance & drift.
  if (input.skillProvenance.drift.driftedCount > 0) {
    findings.push({
      id: 'pinned_skill_drift',
      dimension: 'skill_provenance',
      severity: 'critical',
      title: `${input.skillProvenance.drift.driftedCount} pinned skill(s) drifted from signed digest`,
      detail: 'Installed skill contents no longer match their pinned Ed25519 publisher digest.',
      remediation: 'Review local edits and restore the signed bundle or re-pin after security review.',
      endpoint: '/api/skills/provenance',
    })
  }
  if (input.skillProvenance.drift.missingCount > 0) {
    findings.push({
      id: 'pinned_skill_missing',
      dimension: 'skill_provenance',
      severity: 'medium',
      title: `${input.skillProvenance.drift.missingCount} pinned skill(s) are missing`,
      detail: 'A provenance pin exists for a skill that is no longer installed on disk.',
      remediation: 'Reinstall the signed skill bundle or remove the stale pin.',
      endpoint: '/api/skills/provenance',
    })
  }
  if (input.skillProvenance.trustedKeyCount === 0) {
    findings.push({
      id: 'no_trusted_publisher_keys',
      dimension: 'skill_provenance',
      severity: 'low',
      title: 'No trusted Ed25519 skill publisher keys registered',
      detail: 'Signed skill verification is not yet anchored to any publisher key.',
      remediation: 'Register at least one trusted Ed25519 public key for verified skill imports.',
      endpoint: '/api/skills/provenance',
    })
  }

  // 5. Team memory governance.
  for (const rule of input.memoryGovernance.rules) {
    if (rule.allowSelfApproval && rule.visibility !== 'public') {
      findings.push({
        id: `memory_self_approval_enabled:${rule.prefix}`,
        dimension: 'memory_governance',
        severity: 'high',
        title: `Self-approval enabled on non-public memory namespace "${rule.prefix}"`,
        detail: `Namespace visibility is "${rule.visibility}", allowing authors to approve their own changes.`,
        remediation: 'Set allowSelfApproval to false for team and restricted memory namespaces.',
        endpoint: '/api/memory/governance',
      })
    }
  }
  if (input.memoryGovernance.pendingProposals >= 20) {
    findings.push({
      id: 'memory_review_backlog',
      dimension: 'memory_governance',
      severity: 'low',
      title: `Memory review queue backlog (${input.memoryGovernance.pendingProposals} pending)`,
      detail: 'A large pending queue can stall team memory updates and increase stale-base conflicts.',
      remediation: 'Review pending memory proposals and approve or reject stale entries.',
      endpoint: '/api/memory/governance',
    })
  }

  // 6. Trace anomalies & active probing.
  const hasDenialProbes = input.traceAnomalies.findings.some((f) => f.kind === 'policy_denial_probe')
  if (hasDenialProbes) {
    findings.push({
      id: 'active_policy_denial_probes',
      dimension: 'trace_anomalies',
      severity: 'high',
      title: 'Active permission or policy denial probing detected',
      detail: 'Recent traces show repeated forbidden, bridge-policy, or output-guardrail refusals.',
      remediation: 'Audit the flagged token in trace anomalies and rotate or revoke it if unauthorized.',
      endpoint: '/api/operator/anomalies',
    })
  } else if (input.traceAnomalies.status === 'critical') {
    findings.push({
      id: 'trace_anomalies_critical',
      dimension: 'trace_anomalies',
      severity: 'high',
      title: `Critical trace anomaly status (riskScore=${input.traceAnomalies.riskScore})`,
      detail: `Detected ${input.traceAnomalies.counts.high} high-severity anomaly finding(s) in recent traces.`,
      remediation: 'Inspect /api/operator/anomalies to diagnose spikes, errors, or latency regressions.',
      endpoint: '/api/operator/anomalies',
    })
  } else if (input.traceAnomalies.status === 'elevated') {
    findings.push({
      id: 'trace_anomalies_elevated',
      dimension: 'trace_anomalies',
      severity: 'medium',
      title: `Elevated trace anomaly status (riskScore=${input.traceAnomalies.riskScore})`,
      detail: `Detected ${input.traceAnomalies.counts.total} anomaly finding(s) in recent traces.`,
      remediation: 'Review /api/operator/anomalies for error surges or latency regressions.',
      endpoint: '/api/operator/anomalies',
    })
  }

  findings.sort((a, b) => {
    const diff = SEVERITY_ORDER[a.severity] - SEVERITY_ORDER[b.severity]
    if (diff !== 0) return diff
    return a.id.localeCompare(b.id)
  })

  const critical = findings.filter((f) => f.severity === 'critical').length
  const high = findings.filter((f) => f.severity === 'high').length
  const medium = findings.filter((f) => f.severity === 'medium').length
  const low = findings.filter((f) => f.severity === 'low').length

  const penalty =
    critical * SEVERITY_PENALTY.critical +
    high * SEVERITY_PENALTY.high +
    medium * SEVERITY_PENALTY.medium +
    low * SEVERITY_PENALTY.low
  const score = Math.max(0, Math.min(100, 100 - penalty))
  const grade: SecurityPostureReport['grade'] =
    score >= 90 ? 'A' : score >= 75 ? 'B' : score >= 60 ? 'C' : score >= 40 ? 'D' : 'F'

  const trifectaFindings = findings.filter((f) => f.dimension === 'lethal_trifecta')
  const lethalTrifectaRisk: SecurityPostureReport['lethalTrifectaRisk'] =
    trifectaFindings.some((f) => f.severity === 'critical' || f.severity === 'high') ||
    (!og.enabled && enabledBridges.length > 0)
      ? 'high'
      : trifectaFindings.length > 0
        ? 'medium'
        : 'low'

  const dimensions: SecurityPostureDimension[] = [
    'lethal_trifecta',
    'output_guardrail',
    'loop_guard',
    'skill_provenance',
    'memory_governance',
    'trace_anomalies',
  ]
  const checks: SecurityPostureCheck[] = dimensions.map((dimension) => {
    const dimFindings = findings.filter((f) => f.dimension === dimension)
    const status = checkStatusForFindings(dimFindings)
    return {
      dimension,
      status,
      summary:
        dimFindings.length === 0
          ? 'No issues detected.'
          : `${dimFindings.length} finding(s): ${dimFindings[0]!.title}`,
    }
  })

  return {
    format: 'mcp-aio-security-posture-v1',
    generatedAt: nowIso,
    score,
    grade,
    lethalTrifectaRisk,
    checks,
    counts: {
      total: findings.length,
      critical,
      high,
      medium,
      low,
    },
    findings,
  }
}
