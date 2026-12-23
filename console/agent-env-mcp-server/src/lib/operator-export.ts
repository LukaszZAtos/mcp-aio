import type { Config } from '../config.js'
import type { SourceRecord } from '../store/sources.js'
import type { TokenPublicRecord } from '../store/tokens.js'
import { HOST_MATRIX, HOST_MATRIX_CHECKED, hostMatrixReport, type HostSupport } from './host-matrix.js'
import { scanSecretText } from './secret-scan.js'

export type DiagnosticStepStatus = 'passed' | 'failed' | 'not_run' | 'skipped'

export interface DiagnosticStep {
  id: string
  label: string
  status: DiagnosticStepStatus
  detail: string
  durationMs: number | null
}

export interface SanitizedProjectRef {
  projectId: string
  alias: string
  isPrimary: boolean
  state: string
}

export interface SanitizedSettingsExport {
  schemaVersion: 1
  exportedAt: string
  serverVersion: string
  secretFreeVerified: boolean
  secretFindingsCount: number
  runtime: {
    irreversibleGuard: boolean
    extraWorkspaceCount: number
    ragMaxChunks: number
    ragMaxBytes: number
    toolCount: number
    profiles: string[]
  }
  projects: SanitizedProjectRef[]
  sources: Array<{
    id: string
    kind: string
    label: string
    target: string
    path: string
    ref: string
    builtin: boolean
    lastSyncAt: string | null
    hasError: boolean
  }>
  tokens: Array<{
    id: string
    label: string
    role: string
    scopes: string[]
    mcpProfile: string | null
    expiresAt: string | null
    revoked: boolean
    expired: boolean
  }>
  autoUpdate: {
    enabled: boolean
    branch: string | null
    currentSha: string | null
    lastResult: string | null
  } | null
}

const DEFAULT_PROFILES = ['gateway', 'minimal', 'coding', 'orchestrator', 'research', 'ops', 'full']

/**
 * Deterministic, secret-free configuration export with defense-in-depth
 * secret scanning over the serialized output.
 */
export function exportSanitizedSettings(opts: {
  version: string
  config: Config
  projects: SanitizedProjectRef[]
  sources: SourceRecord[]
  tokens: TokenPublicRecord[]
  autoUpdate: { enabled: boolean; branch?: string; currentSha?: string | null; lastResult?: string } | null
}): SanitizedSettingsExport {
  const payload = {
    schemaVersion: 1 as const,
    exportedAt: new Date().toISOString(),
    serverVersion: opts.version,
    runtime: {
      irreversibleGuard: Boolean(opts.config.irreversibleGuard),
      extraWorkspaceCount: Array.isArray(opts.config.extraWorkspaceRoots) ? opts.config.extraWorkspaceRoots.length : 0,
      ragMaxChunks: Number.parseInt(process.env.AGENT_ENV_RAG_MAX_CHUNKS ?? '', 10) || 6000,
      ragMaxBytes: Number.parseInt(process.env.AGENT_ENV_RAG_MAX_BYTES ?? '', 10) || 64 * 1024 * 1024,
      toolCount: 397,
      profiles: DEFAULT_PROFILES,
    },
    projects: opts.projects.map((p) => ({
      projectId: p.projectId,
      alias: p.alias,
      isPrimary: p.isPrimary,
      state: p.state,
    })),
    sources: opts.sources.map((s) => ({
      id: s.id,
      kind: s.kind,
      label: s.label,
      target: s.target,
      path: s.path,
      ref: s.ref,
      builtin: Boolean(s.builtin),
      lastSyncAt: s.lastSyncAt ?? null,
      hasError: Boolean(s.lastError),
    })),
    tokens: opts.tokens.map((t) => ({
      id: t.id,
      label: t.label,
      role: t.role,
      scopes: [...t.scopes],
      mcpProfile: t.mcpProfile ?? null,
      expiresAt: t.expiresAt ?? null,
      revoked: Boolean(t.revokedAt),
      expired: Boolean(t.expired),
    })),
    autoUpdate: opts.autoUpdate
      ? {
          enabled: opts.autoUpdate.enabled,
          branch: opts.autoUpdate.branch ?? null,
          currentSha: opts.autoUpdate.currentSha ?? null,
          lastResult: opts.autoUpdate.lastResult ?? null,
        }
      : null,
  }

  const scan = scanSecretText(JSON.stringify(payload), 20)
  const secretFindingsCount = scan.findings.length
  return {
    ...payload,
    secretFreeVerified: secretFindingsCount === 0,
    secretFindingsCount,
  }
}

export interface PostUpdateDiagnosticsReport {
  checkedAt: string
  serverVersion: string
  overall: 'healthy' | 'degraded' | 'incomplete'
  autoUpdate: {
    currentSha: string | null
    previousSha: string | null
    lastResult: string | null
    failedAttempts: number
    updatedAt: string | null
  } | null
  counts: {
    total: number
    passed: number
    failed: number
    not_run: number
    skipped: number
  }
  steps: DiagnosticStep[]
}

/**
 * Post-update self-diagnostics separating `passed | failed | not_run | skipped`.
 * A missing or unexecuted check (`not_run`) NEVER counts as `passed` or `healthy`.
 */
export async function runPostUpdateSelfDiagnostics(opts: {
  version: string
  autoUpdate: {
    currentSha?: string | null
    previousSha?: string | null
    lastResult?: string
    failedAttempts?: number
    updatedAt?: string | null
  } | null
  checks: Array<{
    id: string
    label: string
    enabled?: boolean
    skipReason?: string
    run: () => Promise<{ ok: boolean; detail: string }>
  }>
}): Promise<PostUpdateDiagnosticsReport> {
  const steps: DiagnosticStep[] = []
  for (const check of opts.checks) {
    if (check.enabled === false) {
      steps.push({
        id: check.id,
        label: check.label,
        status: check.skipReason ? 'skipped' : 'not_run',
        detail: check.skipReason ?? 'Check was not executed.',
        durationMs: null,
      })
      continue
    }
    const start = Date.now()
    try {
      const outcome = await check.run()
      steps.push({
        id: check.id,
        label: check.label,
        status: outcome.ok ? 'passed' : 'failed',
        detail: outcome.detail.slice(0, 240),
        durationMs: Date.now() - start,
      })
    } catch (error) {
      steps.push({
        id: check.id,
        label: check.label,
        status: 'failed',
        detail: (error instanceof Error ? error.message : 'Check failed').slice(0, 240),
        durationMs: Date.now() - start,
      })
    }
  }

  const counts = {
    total: steps.length,
    passed: steps.filter((s) => s.status === 'passed').length,
    failed: steps.filter((s) => s.status === 'failed').length,
    not_run: steps.filter((s) => s.status === 'not_run').length,
    skipped: steps.filter((s) => s.status === 'skipped').length,
  }
  const overall: PostUpdateDiagnosticsReport['overall'] =
    counts.failed > 0
      ? 'degraded'
      : counts.not_run > 0 || counts.passed === 0
        ? 'incomplete'
        : 'healthy'

  return {
    checkedAt: new Date().toISOString(),
    serverVersion: opts.version,
    overall,
    autoUpdate: opts.autoUpdate
      ? {
          currentSha: opts.autoUpdate.currentSha ?? null,
          previousSha: opts.autoUpdate.previousSha ?? null,
          lastResult: opts.autoUpdate.lastResult ?? null,
          failedAttempts: opts.autoUpdate.failedAttempts ?? 0,
          updatedAt: opts.autoUpdate.updatedAt ?? null,
        }
      : null,
    counts,
    steps,
  }
}

export interface ClientCompatibilityEntry {
  host: string
  displayName: string
  minVersion: string | null
  verifiedVersion: string | null
  defaultProtocolEra: string
  listedInClientMatrix: boolean
  support: {
    apps: HostSupport
    clientCredentials: HostSupport
    enterpriseAuth: HostSupport
    skills: HostSupport
    tasks: HostSupport
    events: HostSupport
  }
  tier: 'full' | 'partial' | 'unknown'
  pilotPrimary: boolean
  knownBugsCount: number
  recommendations: string[]
  checkedAt: string
}

export interface ClientCompatibilityReport {
  generatedAt: string
  serverVersion: string
  matrixCheckedAt: string
  profiles: string[]
  pilotClients: string[]
  summary: {
    totalHosts: number
    full: number
    partial: number
    unknown: number
    listedInClientMatrix: number
  }
  hosts: ClientCompatibilityEntry[]
}

function classifyTier(support: ClientCompatibilityEntry['support']): 'full' | 'partial' | 'unknown' {
  const values = Object.values(support)
  if (values.every((v) => v === 'unknown')) return 'unknown'
  if (values.every((v) => v === 'yes')) return 'full'
  return 'partial'
}

export function buildClientCompatibilityReport(opts: {
  version: string
  profiles?: string[]
}): ClientCompatibilityReport {
  const pilotSet = new Set(['claude-code', 'codex'])
  const hosts: ClientCompatibilityEntry[] = Object.values(HOST_MATRIX)
    .map((entry) => {
      const report = hostMatrixReport(entry)
      return {
        host: report.host,
        displayName: report.name,
        minVersion: report.minVersion,
        verifiedVersion: report.verifiedVersion,
        defaultProtocolEra: report.defaultProtocolEra,
        listedInClientMatrix: report.listedInClientMatrix,
        support: report.support,
        tier: classifyTier(report.support),
        pilotPrimary: pilotSet.has(report.host),
        knownBugsCount: report.knownBugs.length,
        recommendations: report.recommendations,
        checkedAt: report.checkedAt,
      }
    })
    .sort((a, b) => {
      if (a.pilotPrimary !== b.pilotPrimary) return a.pilotPrimary ? -1 : 1
      return a.host.localeCompare(b.host)
    })

  return {
    generatedAt: new Date().toISOString(),
    serverVersion: opts.version,
    matrixCheckedAt: HOST_MATRIX_CHECKED,
    profiles: opts.profiles ?? DEFAULT_PROFILES,
    pilotClients: ['claude-code', 'codex'],
    summary: {
      totalHosts: hosts.length,
      full: hosts.filter((h) => h.tier === 'full').length,
      partial: hosts.filter((h) => h.tier === 'partial').length,
      unknown: hosts.filter((h) => h.tier === 'unknown').length,
      listedInClientMatrix: hosts.filter((h) => h.listedInClientMatrix).length,
    },
    hosts,
  }
}
