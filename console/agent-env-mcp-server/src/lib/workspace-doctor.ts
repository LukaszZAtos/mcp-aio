/**
 * Unified read-only workspace doctor (`GET /api/code/doctor`).
 *
 * Aggregates project metrics, SBOM summary, secret-safe env-key drift audit,
 * config/CI security validation, diagnostic toolchain detection, and Compose
 * file discovery into a single bounded readiness report with a 0–100 score.
 * Zero subprocesses, zero external npm dependencies.
 */
import type { Config } from '../config.js'
import { detectDiagnosticTools, type DiagnosticsTool } from './code-diagnostics.js'
import { validateWorkspaceConfigs, type ConfigFinding } from './config-validate.js'
import { discoverComposeFiles } from './container-inspect.js'
import { auditWorkspaceEnvKeys } from './env-audit.js'
import { computeProjectMetrics, type LanguageMetric } from './project-metrics.js'
import { generateProjectSbom } from './project-sbom.js'
import { resolveWorkspaceTarget } from './workspace-roots.js'

export interface WorkspaceDoctorResult {
  ok: true
  cwd: string
  score: number
  grade: 'A' | 'B' | 'C' | 'D' | 'F'
  recommendations: string[]
  diagnosticsTools: Array<Exclude<DiagnosticsTool, 'auto'>>
  composeFileCount: number
  metrics: {
    totalFiles: number
    totalLines: number
    topLanguages: LanguageMetric[]
    markers: { todo: number; fixme: number; hack: number }
    signals: {
      hasGit: boolean
      hasDocker: boolean
      hasCi: boolean
      hasTests: boolean
      hasEnvExample: boolean
    }
  }
  sbom: {
    manifests: string[]
    ecosystems: Record<string, number>
    totalCount: number
  }
  envAudit: {
    templates: string[]
    localEnvPresent: boolean
    missingFromTemplate: string[]
    unusedInCode: string[]
    missingInLocalEnv: string[]
  }
  configValidation: {
    filesChecked: number
    errorCount: number
    warningCount: number
    topFindings: ConfigFinding[]
  }
}

function scoreToGrade(score: number): WorkspaceDoctorResult['grade'] {
  if (score >= 90) return 'A'
  if (score >= 75) return 'B'
  if (score >= 60) return 'C'
  if (score >= 40) return 'D'
  return 'F'
}

export async function runWorkspaceDoctor(
  config: Config,
  input: { path?: string; clientRoots?: () => string[] } = {},
): Promise<WorkspaceDoctorResult> {
  const relPath = (input.path ?? '.').trim() || '.'
  const { target: cwd } = await resolveWorkspaceTarget(config, 'workspace', relPath, input.clientRoots)

  const [metrics, sbom, envAudit, configValidation, diagnosticsTools, composeFiles] = await Promise.all([
    computeProjectMetrics(config, { path: relPath, clientRoots: input.clientRoots }),
    generateProjectSbom(config, { path: relPath, clientRoots: input.clientRoots }),
    auditWorkspaceEnvKeys(config, { path: relPath, clientRoots: input.clientRoots }),
    validateWorkspaceConfigs(config, { path: relPath, clientRoots: input.clientRoots }),
    detectDiagnosticTools(cwd),
    discoverComposeFiles(cwd),
  ])

  let score = 100
  const recommendations: string[] = []

  if (configValidation.errorCount > 0) {
    const penalty = Math.min(40, configValidation.errorCount * 10)
    score -= penalty
    recommendations.push(`Fix ${configValidation.errorCount} configuration/CI security error(s) found by config-validate.`)
  }
  if (configValidation.warningCount > 0) {
    const penalty = Math.min(20, configValidation.warningCount * 3)
    score -= penalty
    recommendations.push(`Review ${configValidation.warningCount} configuration warning(s) (unpinned images/actions or wildcards).`)
  }
  if (envAudit.missingFromTemplate.length > 0) {
    const penalty = Math.min(15, envAudit.missingFromTemplate.length * 3)
    score -= penalty
    recommendations.push(`Document ${envAudit.missingFromTemplate.length} referenced env key(s) in .env.example.`)
  }
  if (envAudit.missingInLocalEnv.length > 0) {
    recommendations.push(`Local .env is missing ${envAudit.missingInLocalEnv.length} key(s) declared in .env.example.`)
  }
  if (metrics.totalFiles > 0) {
    if (!metrics.signals.hasTests) {
      score -= 10
      recommendations.push('Add automated tests to protect critical code paths.')
    }
    if (!metrics.signals.hasCi) {
      score -= 10
      recommendations.push('Add CI workflow automation (e.g. .github/workflows/ci.yml).')
    }
  }
  if (metrics.markers.fixme > 0) {
    recommendations.push(`Triage ${metrics.markers.fixme} FIXME marker(s) across the codebase.`)
  }

  score = Math.max(0, Math.min(100, score))

  return {
    ok: true,
    cwd,
    score,
    grade: scoreToGrade(score),
    recommendations: recommendations.slice(0, 15),
    diagnosticsTools,
    composeFileCount: composeFiles.length,
    metrics: {
      totalFiles: metrics.totalFiles,
      totalLines: metrics.totalLines,
      topLanguages: metrics.languages.slice(0, 8),
      markers: metrics.markers,
      signals: metrics.signals,
    },
    sbom: {
      manifests: sbom.manifests,
      ecosystems: sbom.ecosystems,
      totalCount: sbom.totalCount,
    },
    envAudit: {
      templates: envAudit.templates,
      localEnvPresent: envAudit.localEnvPresent,
      missingFromTemplate: envAudit.missingFromTemplate.slice(0, 25),
      unusedInCode: envAudit.unusedInCode.slice(0, 25),
      missingInLocalEnv: envAudit.missingInLocalEnv.slice(0, 25),
    },
    configValidation: {
      filesChecked: configValidation.filesChecked,
      errorCount: configValidation.errorCount,
      warningCount: configValidation.warningCount,
      topFindings: configValidation.findings.slice(0, 10),
    },
  }
}
