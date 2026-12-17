import {
  Activity,
  CheckCircle2,
  Compass,
  Download,
  FileDown,
  Globe,
  Layers,
  Play,
  RefreshCw,
  Search,
  ShieldAlert,
  ShieldCheck,
  Sparkles,
  Wrench,
  XCircle,
  Zap,
} from 'lucide-react'
import { useCallback, useEffect, useMemo, useState } from 'react'

import { apiRequest } from '../lib/api'
import type { NavSection } from '../types'

type ProTab = 'matcher' | 'gate' | 'lab'

interface WorkflowStepPreview {
  id: string
  title: string
  kind: string
  toolName?: string | null
}

interface ProfessionalWorkflowTemplate {
  id: string
  domain: string
  domainLabel: string
  name: string
  description: string
  rigorLevel: 'standard' | 'strict' | 'critical'
  estimatedDurationSec: number
  keywords: string[]
  recommendedInputs: Array<{ key: string; label: string; placeholder: string; required: boolean }>
  verificationGates: string[]
  tags: string[]
  steps: WorkflowStepPreview[]
}

interface WorkflowMatchResult {
  template: ProfessionalWorkflowTemplate
  score: number
  confidence: 'high' | 'medium' | 'baseline'
  matchedSignals: string[]
  rationale: string
}

interface WorkflowRunOutcome {
  id: string
  workflowId: string
  workflowName: string
  status: 'running' | 'succeeded' | 'failed'
  durationMs: number
  stepResults: Array<{
    stepId: string
    title: string
    status: 'ok' | 'error' | 'skipped'
    output: string
    error: string | null
    durationMs: number
  }>
}

interface WorkGateReport {
  verdict: 'PASS' | 'WARN' | 'FAIL'
  score: number
  durationMs: number
  checks: Array<{
    id: string
    name: string
    status: 'pass' | 'warn' | 'fail'
    durationMs: number
    summary: string
  }>
  remediations: string[]
}

interface HttpContractReport {
  ok: boolean
  url: string
  finalUrl: string
  status: number | null
  expectedStatus: number
  durationMs: number
  maxLatencyMs: number
  checks: Array<{ name: string; passed: boolean; detail: string }>
}

interface BrowserE2EReport {
  ok: boolean
  url: string
  title: string
  durationMs: number
  consoleErrors: number
  failedNetworkRequests: number
  interactiveElementCount: number
  responsiveOverflowDesktopPx: number
  responsiveOverflowMobilePx: number | null
  checks: Array<{ name: string; passed: boolean; detail: string }>
  screenshotDataUrl?: string | null
}

interface AccessibilityAuditReport {
  ok: boolean
  url: string
  title: string
  durationMs: number
  score: number
  issueCount: number
  issues: Array<{ severity: 'critical' | 'moderate' | 'minor'; rule: string; detail: string; selector?: string }>
}

interface SecurityStaticReport {
  ok: boolean
  durationMs: number
  scannedFiles: number
  highCount: number
  mediumCount: number
  lowCount: number
  findings: Array<{ severity: 'high' | 'medium' | 'low'; rule: string; file: string; line: number; detail: string }>
}

interface AutoWorkflowExecutionReport {
  ok: boolean
  overallStatus: 'VERIFIED' | 'ATTENTION_REQUIRED' | 'FAILED'
  task: string
  durationMs: number
  matchedTemplate: {
    id: string
    name: string
    domain: string
    domainLabel: string
    score: number
    matchedSignals: string[]
  }
  resolvedInputs: Record<string, string>
  workflowRun: WorkflowRunOutcome
  verificationGate: WorkGateReport | null
  certificateSummary: string
}

interface McpToolsHealthReport {
  ok: boolean
  checkedAt: string
  durationMs: number
  totalTools: number
  schemaValidCount: number
  schemaCompliancePct: number
  annotatedCount: number
  annotationsCoveragePct: number
  readOnlyCount: number
  destructiveCount: number
  schemaIssues: Array<{ tool: string; issue: string }>
  smokeProbes: Array<{
    tool: string
    ok: boolean
    durationMs: number
    structuredContent: boolean
    error?: string
  }>
}

interface RepoHygieneAuditReport {
  ok: boolean
  verdict: 'CLEAN' | 'WARNINGS' | 'CRITICAL_LEAK'
  score: number
  durationMs: number
  isGitRepo: boolean
  scannedFiles: number
  scannedGitCommits: number
  secretFindings: Array<{
    severity: 'critical' | 'warning'
    kind: string
    location: string
    line: number | null
    source: 'working_tree' | 'git_history'
    maskedSample: string
    likelyTestFixture: boolean
  }>
  sensitiveFileFindings: Array<{ severity: 'critical' | 'warning'; path: string; reason: string }>
  gitignoreGaps: string[]
  authorEmails: Array<{ email: string; isPrivateOrCorporate: boolean }>
  recommendations: string[]
}

interface ToolRecommendPlanReport {
  task: string
  recommendedProfile: string
  recommendedGroups: string[]
  recommendedTools: Array<{ tool: string; group: string; reason: string }>
  totalCatalogTools: number
  recommendedToolsCount: number
  estimatedSchemaTokensBefore: number
  estimatedSchemaTokensAfter: number
  tokenSavingsPct: number
  approvalAdvisories: string[]
  topWorkflowMatch: { id: string; name: string; domainLabel: string; score: number } | null
}

function downloadTextFile(filename: string, content: string, mimeType: string) {
  const blob = new Blob([content], { type: mimeType })
  const url = URL.createObjectURL(blob)
  const a = document.createElement('a')
  a.href = url
  a.download = filename
  document.body.appendChild(a)
  a.click()
  a.remove()
  setTimeout(() => URL.revokeObjectURL(url), 1000)
}

const EXAMPLE_TASKS = [
  'Sprawdź nową stronę frontendową na Mobile i Desktop, audyt WCAG i brak błędów w konsoli',
  'Przygotuj release produkcyjny — typecheck, build, skan bezpieczeństwa i bramka GO/NO-GO',
  'Zbadaj dokumentację pod adresem https://example.com i zapisz brief badawczy',
  'Przeprowadź audyt bezpieczeństwa i wykryj ewentualne sekrety lub podatności XSS',
]

interface Props {
  refreshSignal: number
  onNavigate?: (section: NavSection, entityId?: string) => void
}

export function TestingWorkflowsProView({ refreshSignal, onNavigate }: Props) {
  const [tab, setTab] = useState<ProTab>('matcher')
  const [catalog, setCatalog] = useState<ProfessionalWorkflowTemplate[]>([])
  const [installedIds, setInstalledIds] = useState<string[]>([])
  const [domainFilter, setDomainFilter] = useState('all')

  const [taskInput, setTaskInput] = useState(EXAMPLE_TASKS[0]!)
  const [matches, setMatches] = useState<WorkflowMatchResult[]>([])
  const [runInputs, setRunInputs] = useState<Record<string, Record<string, string>>>({})
  const [lastWorkflowRun, setLastWorkflowRun] = useState<WorkflowRunOutcome | null>(null)

  // Work Verification Gate state
  const [gateDiff, setGateDiff] = useState(true)
  const [gateTypecheck, setGateTypecheck] = useState(true)
  const [gateSecurity, setGateSecurity] = useState(true)
  const [gateBuild, setGateBuild] = useState(false)
  const [gateTargetDir, setGateTargetDir] = useState('src')
  const [gateHttpUrl, setGateHttpUrl] = useState('')
  const [gateBrowserUrl, setGateBrowserUrl] = useState('')
  const [gateReport, setGateReport] = useState<WorkGateReport | null>(null)

  // Individual Testing Lab state
  const [httpUrl, setHttpUrl] = useState('https://example.com')
  const [httpStatus, setHttpStatus] = useState(200)
  const [httpContains, setHttpContains] = useState('Example Domain')
  const [httpReport, setHttpReport] = useState<HttpContractReport | null>(null)

  const [e2eUrl, setE2eUrl] = useState('https://example.com')
  const [e2eExpectedText, setE2eExpectedText] = useState('Example Domain')
  const [e2eReport, setE2eReport] = useState<BrowserE2EReport | null>(null)
  const [a11yReport, setA11yReport] = useState<AccessibilityAuditReport | null>(null)

  const [secDir, setSecDir] = useState('src')
  const [secReport, setSecReport] = useState<SecurityStaticReport | null>(null)
  const [autoReport, setAutoReport] = useState<AutoWorkflowExecutionReport | null>(null)
  const [mcpHealthReport, setMcpHealthReport] = useState<McpToolsHealthReport | null>(null)
  const [repoHygieneReport, setRepoHygieneReport] = useState<RepoHygieneAuditReport | null>(null)
  const [scanGitHistory, setScanGitHistory] = useState(true)
  const [toolPlan, setToolPlan] = useState<ToolRecommendPlanReport | null>(null)

  const [busy, setBusy] = useState<string | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [notice, setNotice] = useState<string | null>(null)

  const loadCatalog = useCallback(async () => {
    try {
      const res = await apiRequest<{
        totalDomains: number
        installedIds: string[]
        catalog: ProfessionalWorkflowTemplate[]
      }>('/api/workflows/catalog')
      setCatalog(res.catalog)
      setInstalledIds(res.installedIds)
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Nie udało się załadować katalogu profesjonalnych workflowów.')
    }
  }, [])

  useEffect(() => {
    void loadCatalog()
  }, [loadCatalog, refreshSignal])

  const handleMatchTask = async (overrideTask?: string) => {
    const query = (overrideTask ?? taskInput).trim()
    if (query.length < 2) return
    setBusy('match')
    setError(null)
    try {
      const [res, planRes] = await Promise.all([
        apiRequest<{ matches: WorkflowMatchResult[] }>('/api/workflows/match', {
          method: 'POST',
          body: { task: query, domain: domainFilter, limit: 4 },
        }),
        query.length >= 3
          ? apiRequest<{ plan: ToolRecommendPlanReport }>('/api/mcp/recommend-plan', {
              method: 'POST',
              body: { task: query, maxTools: 14 },
            }).catch(() => null)
          : Promise.resolve(null),
      ])
      setMatches(res.matches)
      if (planRes?.plan) setToolPlan(planRes.plan)
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Nie udało się dopasować workflow do zadania.')
    } finally {
      setBusy(null)
    }
  }

  const handleInstallWorkflow = async (templateId: string, runAfter = false) => {
    setBusy(`${runAfter ? 'run' : 'install'}-${templateId}`)
    setError(null)
    setNotice(null)
    try {
      await apiRequest('/api/workflows/catalog/install', {
        method: 'POST',
        body: { templateId },
      })
      await loadCatalog()
      if (!runAfter) {
        setNotice(`Zainstalowano profesjonalny workflow "${templateId}" w bibliotece MCP.`)
        return
      }
      const inputs = runInputs[templateId] ?? {}
      const runRes = await apiRequest<{ run: WorkflowRunOutcome }>(
        `/api/workflows/${encodeURIComponent(templateId)}/run`,
        {
          method: 'POST',
          body: { inputs },
        },
      )
      setLastWorkflowRun(runRes.run)
      setNotice(
        `Wykonano workflow "${runRes.run.workflowName}" (${runRes.run.status}) w ${runRes.run.durationMs} ms.`,
      )
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Błąd instalacji lub wykonania workflow.')
    } finally {
      setBusy(null)
    }
  }

  const handleRunWorkGate = async () => {
    setBusy('gate')
    setError(null)
    try {
      const res = await apiRequest<{ report: WorkGateReport }>('/api/verification/gate', {
        method: 'POST',
        body: {
          runDiff: gateDiff,
          runTypecheck: gateTypecheck,
          runSecurity: gateSecurity,
          runBuild: gateBuild,
          targetDir: gateTargetDir.trim() || undefined,
          httpUrl: gateHttpUrl.trim() || undefined,
          browserUrl: gateBrowserUrl.trim() || undefined,
        },
      })
      setGateReport(res.report)
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Błąd wykonania bramki weryfikacji.')
    } finally {
      setBusy(null)
    }
  }

  const handleRunHttpTest = async (e: React.FormEvent) => {
    e.preventDefault()
    setBusy('http')
    setError(null)
    try {
      const res = await apiRequest<{ report: HttpContractReport }>('/api/verification/http', {
        method: 'POST',
        body: {
          url: httpUrl.trim(),
          expectedStatus: httpStatus,
          containsText: httpContains.trim() || undefined,
          maxLatencyMs: 5000,
        },
      })
      setHttpReport(res.report)
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Błąd testu kontraktu HTTP.')
    } finally {
      setBusy(null)
    }
  }

  const handleRunBrowserAudit = async (e: React.FormEvent) => {
    e.preventDefault()
    setBusy('e2e')
    setError(null)
    try {
      const [e2eRes, a11yRes] = await Promise.all([
        apiRequest<{ report: BrowserE2EReport }>('/api/verification/browser-e2e', {
          method: 'POST',
          body: {
            url: e2eUrl.trim(),
            expectedText: e2eExpectedText.trim() || undefined,
            checkResponsive: true,
            includeScreenshot: true,
          },
        }),
        apiRequest<{ report: AccessibilityAuditReport }>('/api/verification/accessibility', {
          method: 'POST',
          body: { url: e2eUrl.trim() },
        }),
      ])
      setE2eReport(e2eRes.report)
      setA11yReport(a11yRes.report)
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Błąd audytu E2E / WCAG w Chromium.')
    } finally {
      setBusy(null)
    }
  }

  const handleRunSecurityScan = async () => {
    setBusy('security')
    setError(null)
    try {
      const res = await apiRequest<{ report: SecurityStaticReport }>('/api/verification/security', {
        method: 'POST',
        body: { targetDir: secDir.trim() || undefined, maxFiles: 250 },
      })
      setSecReport(res.report)
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Błąd skanu bezpieczeństwa.')
    } finally {
      setBusy(null)
    }
  }

  const handleAutoExecutePipeline = async () => {
    const query = taskInput.trim()
    if (query.length < 3) return
    setBusy('auto-execute')
    setError(null)
    setNotice(null)
    try {
      const res = await apiRequest<{ report: AutoWorkflowExecutionReport }>('/api/workflows/auto-execute', {
        method: 'POST',
        body: {
          task: query,
          domain: domainFilter,
          runVerificationGate: true,
          runTypecheckInGate: false,
        },
      })
      setAutoReport(res.report)
      setLastWorkflowRun(res.report.workflowRun)
      await loadCatalog()
      setNotice(res.report.certificateSummary)
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Błąd automatycznego pipeline zadania.')
    } finally {
      setBusy(null)
    }
  }

  const handleRunMcpHealth = async () => {
    setBusy('mcp-health')
    setError(null)
    try {
      const res = await apiRequest<{ report: McpToolsHealthReport }>('/api/verification/mcp-health', {
        method: 'POST',
      })
      setMcpHealthReport(res.report)
      setNotice(
        `Auto-test MCP zakończony: ${res.report.totalTools} narzędzi · ${res.report.schemaCompliancePct}% zgodności schematów · ${res.report.durationMs} ms.`,
      )
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Błąd auto-testu serwera MCP.')
    } finally {
      setBusy(null)
    }
  }

  const handleRunRepoHygiene = async () => {
    setBusy('repo-hygiene')
    setError(null)
    try {
      const res = await apiRequest<{ report: RepoHygieneAuditReport }>('/api/verification/repo-hygiene', {
        method: 'POST',
        body: { scanGitHistory, maxFiles: 350 },
      })
      setRepoHygieneReport(res.report)
      setNotice(
        `Audyt repozytorium: ${res.report.verdict} (${res.report.score}/100) · przeskanowano ${res.report.scannedFiles} plików i ${res.report.scannedGitCommits} commitów.`,
      )
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Błąd audytu sekretów i higieny repozytorium.')
    } finally {
      setBusy(null)
    }
  }

  const exportRepoHygieneReport = (format: 'md' | 'json') => {
    if (!repoHygieneReport) return
    const stamp = new Date().toISOString().slice(0, 19).replace(/[:T]/g, '-')
    if (format === 'json') {
      downloadTextFile(`audyt-repo-${stamp}.json`, JSON.stringify(repoHygieneReport, null, 2), 'application/json')
      return
    }
    const md = [
      `# Audyt Repozytorium i Sekretów (${repoHygieneReport.verdict})`,
      '',
      `- **Wynik**: ${repoHygieneReport.score}/100`,
      `- **Przeskanowane pliki**: ${repoHygieneReport.scannedFiles}`,
      `- **Przeskanowane commity Git**: ${repoHygieneReport.scannedGitCommits}`,
      `- **Luki .gitignore**: ${repoHygieneReport.gitignoreGaps.length}`,
      '',
      '## Rekomendacje',
      ...repoHygieneReport.recommendations.map((r) => `- ${r}`),
    ].join('\n')
    downloadTextFile(`audyt-repo-${stamp}.md`, md, 'text/markdown')
  }

  const exportGateReport = (format: 'md' | 'json') => {
    if (!gateReport) return
    const stamp = new Date().toISOString().slice(0, 19).replace(/[:T]/g, '-')
    if (format === 'json') {
      downloadTextFile(`raport-weryfikacji-${stamp}.json`, JSON.stringify(gateReport, null, 2), 'application/json')
      return
    }
    const md = [
      `# Raport Bramki Weryfikacji Pracy (${gateReport.verdict})`,
      '',
      `- **Wynik**: ${gateReport.score}/100`,
      `- **Czas wykonania**: ${gateReport.durationMs} ms`,
      `- **Liczba sprawdzeń**: ${gateReport.checks.length}`,
      '',
      '## Wyniki sprawdzeń',
      ...gateReport.checks.map((c) => `- **[${c.status.toUpperCase()}]** ${c.name} (${c.durationMs} ms) — ${c.summary}`),
      ...(gateReport.remediations.length > 0
        ? ['', '## Działania naprawcze', ...gateReport.remediations.map((r) => `- ${r}`)]
        : []),
    ].join('\n')
    downloadTextFile(`raport-weryfikacji-${stamp}.md`, md, 'text/markdown')
  }

  const exportAutoCertificate = (format: 'md' | 'json') => {
    if (!autoReport) return
    const stamp = new Date().toISOString().slice(0, 19).replace(/[:T]/g, '-')
    if (format === 'json') {
      downloadTextFile(`certyfikat-misji-${stamp}.json`, JSON.stringify(autoReport, null, 2), 'application/json')
      return
    }
    const md = [
      `# Certyfikat Ukończenia Misji: ${autoReport.overallStatus}`,
      '',
      `- **Zadanie**: ${autoReport.task}`,
      `- **Dopasowany workflow**: ${autoReport.matchedTemplate.name} (${autoReport.matchedTemplate.domainLabel}, ${autoReport.matchedTemplate.score}%)`,
      `- **Status wykonania**: ${autoReport.workflowRun.status} (${autoReport.durationMs} ms)`,
      `- **Podsumowanie**: ${autoReport.certificateSummary}`,
      '',
      '## Kroki workflow',
      ...autoReport.workflowRun.stepResults.map(
        (s) => `- **[${s.status.toUpperCase()}]** ${s.title} (${s.durationMs} ms)${s.error ? ` — ${s.error}` : ''}`,
      ),
    ].join('\n')
    downloadTextFile(`certyfikat-misji-${stamp}.md`, md, 'text/markdown')
  }

  const filteredCatalog = useMemo(() => {
    if (domainFilter === 'all') return catalog
    return catalog.filter((item) => item.domain === domainFilter)
  }, [catalog, domainFilter])

  return (
    <div className="space-y-5">
      {/* Header */}
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <h2 className="text-xl font-semibold tracking-tight text-slate-900 dark:text-slate-100">
            Testy Pracy i Workflowy Profesjonalne
          </h2>
          <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
            <span className="font-mono tabular-nums">{catalog.length} dziedzin profesjonalnych</span>
            {' · '}
            <span>Automatyczny dobór workflow do zadania</span>
            {' · '}
            <span className="font-mono tabular-nums">11 narzędzi weryfikacji (Typecheck · Security · Repo Hygiene · E2E · WCAG · HTTP · MCP Health)</span>
          </p>
        </div>

        <div className="flex items-center gap-2">
          {onNavigate && (
            <button
              type="button"
              onClick={() => onNavigate('mcp-browser')}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs rounded-md border border-slate-300 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800 whitespace-nowrap cursor-pointer"
            >
              <Globe className="w-3.5 h-3.5" />
              Otwórz Browser Studio
            </button>
          )}
        </div>
      </div>

      {/* Segmented Mode Switcher */}
      <div className="flex flex-wrap items-center gap-1 p-1 rounded-lg bg-slate-100 dark:bg-[#111827] border border-slate-200 dark:border-slate-800 w-fit">
        {(
          [
            ['matcher', 'Dobór Workflow i 12 Dziedzin', Compass],
            ['gate', 'Bramka Weryfikacji Pracy (GO/NO-GO)', ShieldCheck],
            ['lab', 'Laboratorium Testów (HTTP · E2E · WCAG · Sec)', Wrench],
          ] as const
        ).map(([id, label, Icon]) => (
          <button
            key={id}
            type="button"
            onClick={() => setTab(id)}
            className={`inline-flex items-center gap-1.5 px-3 py-1.5 text-xs rounded-md transition-colors whitespace-nowrap cursor-pointer ${
              tab === id
                ? 'bg-white dark:bg-[#1E293B] text-slate-900 dark:text-slate-100 font-medium shadow-xs'
                : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
            }`}
          >
            <Icon className="w-3.5 h-3.5" />
            {label}
          </button>
        ))}
      </div>

      {error && (
        <div role="alert" className="px-4 py-2.5 rounded-md border border-red-300 dark:border-red-900 bg-red-50 dark:bg-red-950/40 text-xs text-red-700 dark:text-red-300">
          {error}
        </div>
      )}
      {notice && (
        <div className="px-4 py-2 rounded-md border border-emerald-300 dark:border-emerald-900 bg-emerald-50 dark:bg-emerald-950/30 text-xs text-emerald-800 dark:text-emerald-300">
          {notice}
        </div>
      )}

      {/* TAB 1: Smart Task Matcher & 12-Domain Catalog */}
      {tab === 'matcher' && (
        <div className="space-y-5">
          <section className="bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800 rounded-lg p-5 space-y-3.5">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                  Inteligentny dobór workflow do zadania (workflow_match_task)
                </h3>
                <p className="text-xs text-slate-500 dark:text-slate-400">
                  Opisz dowolne zadanie inżynierskie, QA, bezpieczeństwa, danych lub researchu — silnik dopasuje najlepszy proces wraz z bramkami testowymi.
                </p>
              </div>
              <select
                aria-label="Filtr dziedziny"
                value={domainFilter}
                onChange={(e) => setDomainFilter(e.target.value)}
                className="px-2.5 py-1.5 text-xs rounded-md bg-slate-50 dark:bg-[#0B0F17] border border-slate-300 dark:border-slate-700"
              >
                <option value="all">Wszystkie 12 dziedzin</option>
                {catalog.map((c) => (
                  <option key={c.id} value={c.domain}>
                    {c.domainLabel}
                  </option>
                ))}
              </select>
            </div>

            <div className="flex flex-col sm:flex-row gap-2">
              <input
                type="text"
                value={taskInput}
                onChange={(e) => setTaskInput(e.target.value)}
                placeholder="Opisz zadanie (np. Wdrażam płatności API i chcę sprawdzić bezpieczeństwo, kontrakty HTTP i typy)..."
                className="flex-1 px-3 py-2 text-xs rounded-md bg-slate-50 dark:bg-[#0B0F17] border border-slate-300 dark:border-slate-700 text-slate-900 dark:text-slate-100"
              />
              <button
                type="button"
                disabled={busy !== null}
                onClick={() => void handleMatchTask()}
                className="inline-flex items-center justify-center gap-1.5 px-3.5 py-2 text-xs font-medium rounded-md border border-slate-300 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800 disabled:opacity-50 whitespace-nowrap cursor-pointer"
              >
                <Sparkles className="w-3.5 h-3.5" />
                Dobierz workflow
              </button>
              <button
                type="button"
                disabled={busy !== null || taskInput.trim().length < 3}
                onClick={() => void handleAutoExecutePipeline()}
                className="inline-flex items-center justify-center gap-1.5 px-4 py-2 text-xs font-medium rounded-md bg-blue-600 hover:bg-blue-500 text-white disabled:opacity-50 whitespace-nowrap cursor-pointer"
              >
                <Zap className="w-3.5 h-3.5" />
                Auto-Wykonaj + Weryfikuj
              </button>
            </div>

            <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-[11px] text-slate-500 dark:text-slate-400">
              <span>Przykłady:</span>
              {EXAMPLE_TASKS.map((ex, idx) => (
                <button
                  key={idx}
                  type="button"
                  onClick={() => {
                    setTaskInput(ex)
                    void handleMatchTask(ex)
                  }}
                  className="text-blue-600 dark:text-blue-400 hover:underline text-left cursor-pointer"
                >
                  {ex.slice(0, 48)}…
                </button>
              ))}
            </div>
          </section>

          {/* Autonomous Mission Completion Certificate */}
          {autoReport && (
            <section className="bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800 rounded-lg p-5 space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div className="flex items-center gap-2.5">
                  {autoReport.overallStatus === 'VERIFIED' ? (
                    <CheckCircle2 className="w-5 h-5 text-emerald-600 dark:text-emerald-400" />
                  ) : autoReport.overallStatus === 'ATTENTION_REQUIRED' ? (
                    <ShieldAlert className="w-5 h-5 text-amber-600 dark:text-amber-400" />
                  ) : (
                    <XCircle className="w-5 h-5 text-red-600 dark:text-red-400" />
                  )}
                  <div>
                    <p className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                      Certyfikat Misji (workflow_auto_execute): {autoReport.overallStatus}
                    </p>
                    <p className="text-xs text-slate-500 dark:text-slate-400 font-mono tabular-nums">
                      {autoReport.matchedTemplate.domainLabel} · {autoReport.matchedTemplate.name} ({autoReport.matchedTemplate.score}%) · {autoReport.durationMs} ms
                    </p>
                  </div>
                </div>
                <div className="flex items-center gap-1.5">
                  <button
                    type="button"
                    onClick={() => exportAutoCertificate('md')}
                    className="inline-flex items-center gap-1 px-2.5 py-1 text-[11px] rounded border border-slate-300 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
                  >
                    <FileDown className="w-3.5 h-3.5" />
                    Eksportuj MD
                  </button>
                  <button
                    type="button"
                    onClick={() => exportAutoCertificate('json')}
                    className="inline-flex items-center gap-1 px-2.5 py-1 text-[11px] rounded border border-slate-300 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
                  >
                    <FileDown className="w-3.5 h-3.5" />
                    JSON
                  </button>
                </div>
              </div>
              <p className="text-xs text-slate-700 dark:text-slate-300">{autoReport.certificateSummary}</p>
            </section>
          )}

          {/* Minimal Least-Privilege MCP Tool Plan */}
          {toolPlan && (
            <section className="bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800 rounded-lg p-5 space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                    Planer Minimalnych Narzędzi MCP (tool_recommend_plan)
                  </h3>
                  <p className="text-xs text-slate-500 dark:text-slate-400 font-mono tabular-nums">
                    Zalecany profil: ?profile={toolPlan.recommendedProfile} · Grupy: {toolPlan.recommendedGroups.join(', ')}
                  </p>
                </div>
                <div className="text-right font-mono tabular-nums text-xs">
                  <p className="font-semibold text-emerald-600 dark:text-emerald-400">
                    -{toolPlan.tokenSavingsPct}% tokenów schematu ({toolPlan.recommendedToolsCount}/{toolPlan.totalCatalogTools} narzędzi)
                  </p>
                  <p className="text-[11px] text-slate-500">
                    ~{toolPlan.estimatedSchemaTokensBefore.toLocaleString()} → ~{toolPlan.estimatedSchemaTokensAfter.toLocaleString()} tok/turę
                  </p>
                </div>
              </div>
              <div className="overflow-x-auto border border-slate-200 dark:border-slate-800 rounded-md">
                <table className="w-full text-[11px]">
                  <thead className="bg-slate-50 dark:bg-[#0B0F17] border-b border-slate-200 dark:border-slate-800 text-slate-500 dark:text-slate-400">
                    <tr>
                      <th className="py-1.5 px-3 text-left font-medium">Narzędzie MCP</th>
                      <th className="py-1.5 px-3 text-left font-medium">Grupa</th>
                      <th className="py-1.5 px-3 text-left font-medium">Uzasadnienie doboru</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-200 dark:divide-slate-800">
                    {toolPlan.recommendedTools.map((item) => (
                      <tr key={item.tool}>
                        <td className="py-1 px-3 font-mono font-medium text-slate-800 dark:text-slate-200">{item.tool}</td>
                        <td className="py-1 px-3 font-mono text-slate-500 dark:text-slate-400">{item.group}</td>
                        <td className="py-1 px-3 text-slate-600 dark:text-slate-300">{item.reason}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
              {toolPlan.approvalAdvisories.length > 0 && (
                <div className="text-[11px] text-amber-700 dark:text-amber-300 space-y-0.5">
                  {toolPlan.approvalAdvisories.map((adv, idx) => (
                    <p key={idx}>• {adv}</p>
                  ))}
                </div>
              )}
            </section>
          )}

          {/* Ranked Matches */}
          {matches.length > 0 && (
            <section className="space-y-3">
              <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                Rekomendowane workflowy dla Twojego zadania ({matches.length})
              </h3>
              <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
                {matches.map((m) => {
                  const tpl = m.template
                  const isInstalled = installedIds.includes(tpl.id)
                  return (
                    <div
                      key={tpl.id}
                      className="bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800 rounded-lg p-4 space-y-3 flex flex-col justify-between"
                    >
                      <div className="space-y-2">
                        <div className="flex items-start justify-between gap-2">
                          <div>
                            <p className="text-[11px] text-slate-500 dark:text-slate-400">
                              {tpl.domainLabel} · rygor: {tpl.rigorLevel} · ~{tpl.estimatedDurationSec}s
                            </p>
                            <h4 className="text-sm font-semibold text-slate-900 dark:text-slate-100">{tpl.name}</h4>
                          </div>
                          <span className="font-mono tabular-nums text-xs font-semibold text-blue-600 dark:text-blue-400 shrink-0">
                            {m.score}% match
                          </span>
                        </div>
                        <p className="text-xs text-slate-600 dark:text-slate-300 leading-relaxed">{m.rationale}</p>

                        <div className="text-[11px] text-slate-500 dark:text-slate-400 space-y-1 pt-1">
                          <p className="font-medium text-slate-700 dark:text-slate-300">Kroki pipeline ({tpl.steps.length}):</p>
                          <ol className="list-decimal list-inside space-y-0.5">
                            {tpl.steps.map((st) => (
                              <li key={st.id}>
                                {st.title}{' '}
                                {st.toolName && <span className="font-mono text-slate-400">({st.toolName})</span>}
                              </li>
                            ))}
                          </ol>
                        </div>

                        {tpl.recommendedInputs.length > 0 && (
                          <div className="pt-2 grid grid-cols-1 sm:grid-cols-2 gap-2">
                            {tpl.recommendedInputs.map((inp) => (
                              <input
                                key={inp.key}
                                type="text"
                                placeholder={`${inp.label} (${inp.placeholder})`}
                                value={runInputs[tpl.id]?.[inp.key] ?? ''}
                                onChange={(e) =>
                                  setRunInputs((prev) => ({
                                    ...prev,
                                    [tpl.id]: { ...(prev[tpl.id] ?? {}), [inp.key]: e.target.value },
                                  }))
                                }
                                className="px-2.5 py-1.5 text-xs rounded bg-slate-50 dark:bg-[#0B0F17] border border-slate-200 dark:border-slate-700"
                              />
                            ))}
                          </div>
                        )}
                      </div>

                      <div className="pt-2 border-t border-slate-200 dark:border-slate-800 flex items-center justify-between gap-2">
                        <span className="text-[11px] font-mono text-slate-400">
                          {isInstalled ? 'Zainstalowany w bibliotece' : 'Szablon katalogowy'}
                        </span>
                        <div className="flex items-center gap-2">
                          <button
                            type="button"
                            disabled={busy !== null}
                            onClick={() => void handleInstallWorkflow(tpl.id, false)}
                            className="inline-flex items-center gap-1 px-2.5 py-1 text-xs rounded border border-slate-300 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800 disabled:opacity-40 cursor-pointer"
                          >
                            <Download className="w-3 h-3" />
                            Zainstaluj
                          </button>
                          <button
                            type="button"
                            disabled={busy !== null}
                            onClick={() => void handleInstallWorkflow(tpl.id, true)}
                            className="inline-flex items-center gap-1 px-3 py-1 text-xs font-medium rounded bg-blue-600 hover:bg-blue-500 text-white disabled:opacity-40 cursor-pointer"
                          >
                            <Play className="w-3 h-3" />
                            Uruchom
                          </button>
                        </div>
                      </div>
                    </div>
                  )
                })}
              </div>
            </section>
          )}

          {/* Latest Workflow Execution Trace */}
          {lastWorkflowRun && (
            <section className="bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800 rounded-lg overflow-hidden">
              <div className="px-4 py-3 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between text-xs">
                <span className="font-semibold text-slate-900 dark:text-slate-100">
                  Ostatnie wykonanie: {lastWorkflowRun.workflowName} ({lastWorkflowRun.status.toUpperCase()})
                </span>
                <span className="font-mono tabular-nums text-slate-500">{lastWorkflowRun.durationMs} ms</span>
              </div>
              <div className="divide-y divide-slate-200 dark:divide-slate-800">
                {lastWorkflowRun.stepResults.map((st) => (
                  <div key={st.stepId} className="px-4 py-2.5 text-xs space-y-1">
                    <div className="flex items-center justify-between gap-2">
                      <span className={st.status === 'ok' ? 'text-emerald-600 dark:text-emerald-400 font-medium' : 'text-red-600 dark:text-red-400 font-medium'}>
                        {st.status.toUpperCase()} · {st.title}
                      </span>
                      <span className="font-mono tabular-nums text-slate-400">{st.durationMs} ms</span>
                    </div>
                    {(st.error || st.output) && (
                      <pre className="p-2 rounded bg-slate-50 dark:bg-[#0B0F17] text-[11px] font-mono text-slate-600 dark:text-slate-300 max-h-28 overflow-auto whitespace-pre-wrap">
                        {st.error || st.output.slice(0, 600)}
                      </pre>
                    )}
                  </div>
                ))}
              </div>
            </section>
          )}

          {/* Complete 12-Domain Catalog Table */}
          <section className="bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800 rounded-lg overflow-hidden">
            <div className="px-5 py-3.5 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between">
              <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                Katalog Profesjonalnych Workflowów ({filteredCatalog.length} / {catalog.length})
              </h3>
              <span className="text-xs text-slate-500 dark:text-slate-400">
                Dostępne także dla agentów przez <code className="font-mono">workflow_match_task</code>
              </span>
            </div>
            <div className="overflow-x-auto">
              <table className="w-full text-xs">
                <thead className="bg-slate-50 dark:bg-[#0B0F17] border-b border-slate-200 dark:border-slate-800 text-slate-500 dark:text-slate-400">
                  <tr>
                    <th className="py-2.5 px-4 text-left font-medium">Dziedzina</th>
                    <th className="py-2.5 px-4 text-left font-medium">Workflow i bramki weryfikacji</th>
                    <th className="py-2.5 px-4 text-right font-medium">Kroki</th>
                    <th className="py-2.5 px-4 text-right font-medium">Akcje</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-200 dark:divide-slate-800">
                  {filteredCatalog.map((tpl) => {
                    const installed = installedIds.includes(tpl.id)
                    return (
                      <tr key={tpl.id} className="hover:bg-slate-50/70 dark:hover:bg-slate-800/30">
                        <td className="py-3 px-4 align-top whitespace-nowrap">
                          <p className="font-medium text-slate-900 dark:text-slate-100">{tpl.domainLabel}</p>
                          <p className="text-[11px] text-slate-500 dark:text-slate-400">rygor: {tpl.rigorLevel}</p>
                        </td>
                        <td className="py-3 px-4 align-top max-w-xl">
                          <p className="font-semibold text-slate-900 dark:text-slate-100">{tpl.name}</p>
                          <p className="text-[11px] text-slate-600 dark:text-slate-400 mt-0.5">{tpl.description}</p>
                          <p className="text-[11px] font-mono text-slate-400 mt-1">
                            Bramki: {tpl.verificationGates.join(' · ')}
                          </p>
                        </td>
                        <td className="py-3 px-4 align-top text-right font-mono tabular-nums text-slate-600 dark:text-slate-300">
                          {tpl.steps.length}
                        </td>
                        <td className="py-3 px-4 align-top text-right whitespace-nowrap space-x-2">
                          <button
                            type="button"
                            disabled={busy !== null}
                            onClick={() => void handleInstallWorkflow(tpl.id, false)}
                            className="px-2.5 py-1 text-[11px] rounded border border-slate-300 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer disabled:opacity-40"
                          >
                            {installed ? 'Aktualizuj' : 'Zainstaluj'}
                          </button>
                          <button
                            type="button"
                            disabled={busy !== null}
                            onClick={() => void handleInstallWorkflow(tpl.id, true)}
                            className="px-2.5 py-1 text-[11px] font-medium rounded bg-blue-600 hover:bg-blue-500 text-white cursor-pointer disabled:opacity-40"
                          >
                            Uruchom
                          </button>
                        </td>
                      </tr>
                    )
                  })}
                </tbody>
              </table>
            </div>
          </section>
        </div>
      )}

      {/* TAB 2: Master Work Verification Gate */}
      {tab === 'gate' && (
        <div className="space-y-5">
          <section className="bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800 rounded-lg p-5 space-y-4">
            <div>
              <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                Bramka Weryfikacji Wykonanej Pracy (verify_work_gate)
              </h3>
              <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                Uruchom zestaw deterministycznych testów jakości i bezpieczeństwa przed oddaniem zadania lub wdrożeniem.
              </p>
            </div>

            <div className="flex flex-wrap gap-4 text-xs text-slate-700 dark:text-slate-300">
              <label className="inline-flex items-center gap-2 cursor-pointer">
                <input type="checkbox" checked={gateDiff} onChange={(e) => setGateDiff(e.target.checked)} />
                Przegląd zmian Git (konflikty, diff)
              </label>
              <label className="inline-flex items-center gap-2 cursor-pointer">
                <input type="checkbox" checked={gateTypecheck} onChange={(e) => setGateTypecheck(e.target.checked)} />
                TypeScript (tsc --noEmit)
              </label>
              <label className="inline-flex items-center gap-2 cursor-pointer">
                <input type="checkbox" checked={gateSecurity} onChange={(e) => setGateSecurity(e.target.checked)} />
                Statyczny skan bezpieczeństwa
              </label>
              <label className="inline-flex items-center gap-2 cursor-pointer">
                <input type="checkbox" checked={gateBuild} onChange={(e) => setGateBuild(e.target.checked)} />
                Kompilacja produkcyjna (npm run build)
              </label>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
              <input
                type="text"
                value={gateTargetDir}
                onChange={(e) => setGateTargetDir(e.target.value)}
                placeholder="Katalog skanu bezpieczeństwa (np. src)"
                className="px-3 py-1.5 text-xs font-mono rounded-md bg-slate-50 dark:bg-[#0B0F17] border border-slate-300 dark:border-slate-700"
              />
              <input
                type="url"
                value={gateHttpUrl}
                onChange={(e) => setGateHttpUrl(e.target.value)}
                placeholder="Opcjonalny URL do testu HTTP (https://...)"
                className="px-3 py-1.5 text-xs font-mono rounded-md bg-slate-50 dark:bg-[#0B0F17] border border-slate-300 dark:border-slate-700"
              />
              <input
                type="url"
                value={gateBrowserUrl}
                onChange={(e) => setGateBrowserUrl(e.target.value)}
                placeholder="Opcjonalny URL do testu Chromium E2E (https://...)"
                className="px-3 py-1.5 text-xs font-mono rounded-md bg-slate-50 dark:bg-[#0B0F17] border border-slate-300 dark:border-slate-700"
              />
            </div>

            <button
              type="button"
              disabled={busy !== null}
              onClick={() => void handleRunWorkGate()}
              className="inline-flex items-center gap-2 px-4 py-2 text-xs font-medium rounded-md bg-blue-600 hover:bg-blue-500 text-white disabled:opacity-50 cursor-pointer"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${busy === 'gate' ? 'animate-spin' : ''}`} />
              Uruchom pełną bramkę weryfikacji
            </button>
          </section>

          {gateReport && (
            <section className="bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800 rounded-lg overflow-hidden">
              <div className="px-5 py-4 border-b border-slate-200 dark:border-slate-800 flex flex-wrap items-center justify-between gap-3">
                <div className="flex items-center gap-2.5">
                  {gateReport.verdict === 'PASS' ? (
                    <CheckCircle2 className="w-5 h-5 text-emerald-600 dark:text-emerald-400" />
                  ) : gateReport.verdict === 'WARN' ? (
                    <ShieldAlert className="w-5 h-5 text-amber-600 dark:text-amber-400" />
                  ) : (
                    <XCircle className="w-5 h-5 text-red-600 dark:text-red-400" />
                  )}
                  <div>
                    <p className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                      Werdykt Bramki: {gateReport.verdict}
                    </p>
                    <p className="text-xs text-slate-500 dark:text-slate-400 font-mono tabular-nums">
                      Wynik: {gateReport.score}/100 · Czas: {gateReport.durationMs} ms · Sprawdzeń: {gateReport.checks.length}
                    </p>
                  </div>
                </div>
                <div className="flex items-center gap-1.5">
                  <button
                    type="button"
                    onClick={() => exportGateReport('md')}
                    className="inline-flex items-center gap-1 px-2.5 py-1 text-xs rounded border border-slate-300 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
                  >
                    <FileDown className="w-3.5 h-3.5" />
                    Eksportuj raport MD
                  </button>
                  <button
                    type="button"
                    onClick={() => exportGateReport('json')}
                    className="inline-flex items-center gap-1 px-2.5 py-1 text-xs rounded border border-slate-300 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
                  >
                    <FileDown className="w-3.5 h-3.5" />
                    JSON
                  </button>
                </div>
              </div>

              <div className="divide-y divide-slate-200 dark:divide-slate-800">
                {gateReport.checks.map((ch) => (
                  <div key={ch.id} className="px-5 py-3 flex items-center justify-between gap-3 text-xs">
                    <div>
                      <p className="font-medium text-slate-900 dark:text-slate-100">
                        <span
                          className={`font-mono mr-2 ${
                            ch.status === 'pass'
                              ? 'text-emerald-600 dark:text-emerald-400'
                              : ch.status === 'warn'
                                ? 'text-amber-600 dark:text-amber-400'
                                : 'text-red-600 dark:text-red-400'
                          }`}
                        >
                          [{ch.status.toUpperCase()}]
                        </span>
                        {ch.name}
                      </p>
                      <p className="text-slate-500 dark:text-slate-400 mt-0.5">{ch.summary}</p>
                    </div>
                    <span className="font-mono tabular-nums text-slate-400 shrink-0">{ch.durationMs} ms</span>
                  </div>
                ))}
              </div>

              {gateReport.remediations.length > 0 && (
                <div className="px-5 py-3 bg-amber-50/60 dark:bg-amber-950/20 border-t border-slate-200 dark:border-slate-800 text-xs space-y-1">
                  <p className="font-semibold text-amber-800 dark:text-amber-300">Zalecane działania naprawcze:</p>
                  <ul className="list-disc list-inside text-amber-700 dark:text-amber-200 space-y-0.5">
                    {gateReport.remediations.map((rem, i) => (
                      <li key={i}>{rem}</li>
                    ))}
                  </ul>
                </div>
              )}
            </section>
          )}
        </div>
      )}

      {/* TAB 3: Individual Testing Tool Lab */}
      {tab === 'lab' && (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
          {/* HTTP Contract Verifier */}
          <section className="bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800 rounded-lg p-5 space-y-3">
            <div className="flex items-center gap-2">
              <Layers className="w-4 h-4 text-blue-600 dark:text-blue-400" />
              <h3 className="text-sm font-semibold">Tester Kontraktów HTTP (verify_http_contract)</h3>
            </div>
            <form onSubmit={(e) => void handleRunHttpTest(e)} className="space-y-2.5">
              <input
                type="url"
                required
                value={httpUrl}
                onChange={(e) => setHttpUrl(e.target.value)}
                placeholder="https://example.com"
                className="w-full px-3 py-1.5 text-xs font-mono rounded-md bg-slate-50 dark:bg-[#0B0F17] border border-slate-300 dark:border-slate-700"
              />
              <div className="grid grid-cols-2 gap-2">
                <input
                  type="number"
                  value={httpStatus}
                  onChange={(e) => setHttpStatus(Number(e.target.value))}
                  placeholder="Status (200)"
                  className="px-3 py-1.5 text-xs font-mono rounded-md bg-slate-50 dark:bg-[#0B0F17] border border-slate-300 dark:border-slate-700"
                />
                <input
                  type="text"
                  value={httpContains}
                  onChange={(e) => setHttpContains(e.target.value)}
                  placeholder="Oczekiwany tekst"
                  className="px-3 py-1.5 text-xs rounded-md bg-slate-50 dark:bg-[#0B0F17] border border-slate-300 dark:border-slate-700"
                />
              </div>
              <button
                type="submit"
                disabled={busy !== null}
                className="px-3.5 py-1.5 text-xs font-medium rounded-md bg-blue-600 hover:bg-blue-500 text-white disabled:opacity-50 cursor-pointer"
              >
                Weryfikuj kontrakt HTTP
              </button>
            </form>

            {httpReport && (
              <div className="pt-2 border-t border-slate-200 dark:border-slate-800 space-y-1.5 text-xs">
                <p className={`font-semibold ${httpReport.ok ? 'text-emerald-600 dark:text-emerald-400' : 'text-red-600 dark:text-red-400'}`}>
                  {httpReport.ok ? 'PASS' : 'FAIL'} · HTTP {httpReport.status} · {httpReport.durationMs} ms
                </p>
                {httpReport.checks.map((c, idx) => (
                  <p key={idx} className="text-[11px] text-slate-600 dark:text-slate-300">
                    <span className={c.passed ? 'text-emerald-600 dark:text-emerald-400 font-mono' : 'text-red-600 dark:text-red-400 font-mono'}>
                      {c.passed ? '[OK]' : '[FAIL]'}
                    </span>{' '}
                    {c.name} — {c.detail}
                  </p>
                ))}
              </div>
            )}
          </section>

          {/* Static Security Scanner */}
          <section className="bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800 rounded-lg p-5 space-y-3">
            <div className="flex items-center gap-2">
              <ShieldCheck className="w-4 h-4 text-emerald-600 dark:text-emerald-400" />
              <h3 className="text-sm font-semibold">Statyczny Skan Bezpieczeństwa (verify_security_static)</h3>
            </div>
            <div className="flex gap-2">
              <input
                type="text"
                value={secDir}
                onChange={(e) => setSecDir(e.target.value)}
                placeholder="Podkatalog (np. src lub puste = cały projekt)"
                className="flex-1 px-3 py-1.5 text-xs font-mono rounded-md bg-slate-50 dark:bg-[#0B0F17] border border-slate-300 dark:border-slate-700"
              />
              <button
                type="button"
                disabled={busy !== null}
                onClick={() => void handleRunSecurityScan()}
                className="px-3.5 py-1.5 text-xs font-medium rounded-md bg-slate-900 dark:bg-slate-100 text-white dark:text-slate-900 disabled:opacity-50 cursor-pointer whitespace-nowrap"
              >
                Skanuj kod
              </button>
            </div>
            {secReport && (
              <div className="pt-2 border-t border-slate-200 dark:border-slate-800 space-y-2 text-xs">
                <p className="font-mono tabular-nums text-slate-600 dark:text-slate-300">
                  Plików: {secReport.scannedFiles} · High: {secReport.highCount} · Medium: {secReport.mediumCount} · Low: {secReport.lowCount} · {secReport.durationMs} ms
                </p>
                {secReport.findings.length === 0 ? (
                  <p className="text-emerald-600 dark:text-emerald-400 font-medium">Brak wykrytych problemów bezpieczeństwa.</p>
                ) : (
                  <div className="max-h-40 overflow-y-auto divide-y divide-slate-200 dark:divide-slate-800 border border-slate-200 dark:border-slate-800 rounded">
                    {secReport.findings.map((f, i) => (
                      <div key={i} className="px-2.5 py-1.5 text-[11px]">
                        <span className="font-mono font-semibold text-amber-600 dark:text-amber-400">
                          [{f.severity.toUpperCase()}] {f.rule}
                        </span>{' '}
                        <span className="font-mono text-slate-500">{f.file}:{f.line}</span>
                        <p className="text-slate-600 dark:text-slate-300">{f.detail}</p>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            )}
          </section>

          {/* Chromium E2E & WCAG Accessibility Auditor */}
          <section className="lg:col-span-2 bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800 rounded-lg p-5 space-y-3">
            <div className="flex items-center gap-2">
              <Search className="w-4 h-4 text-blue-600 dark:text-blue-400" />
              <h3 className="text-sm font-semibold">Audyt Chromium E2E + Dostępność WCAG (verify_ui_browser_e2e + verify_accessibility)</h3>
            </div>
            <form onSubmit={(e) => void handleRunBrowserAudit(e)} className="flex flex-wrap gap-2">
              <input
                type="url"
                required
                value={e2eUrl}
                onChange={(e) => setE2eUrl(e.target.value)}
                placeholder="https://example.com"
                className="flex-1 min-w-[220px] px-3 py-1.5 text-xs font-mono rounded-md bg-slate-50 dark:bg-[#0B0F17] border border-slate-300 dark:border-slate-700"
              />
              <input
                type="text"
                value={e2eExpectedText}
                onChange={(e) => setE2eExpectedText(e.target.value)}
                placeholder="Oczekiwany tekst na stronie (opcjonalnie)"
                className="w-64 px-3 py-1.5 text-xs rounded-md bg-slate-50 dark:bg-[#0B0F17] border border-slate-300 dark:border-slate-700"
              />
              <button
                type="submit"
                disabled={busy !== null}
                className="px-4 py-1.5 text-xs font-medium rounded-md bg-blue-600 hover:bg-blue-500 text-white disabled:opacity-50 cursor-pointer whitespace-nowrap"
              >
                Uruchom E2E + WCAG
              </button>
            </form>

            {(e2eReport || a11yReport) && (
              <div className="grid grid-cols-1 lg:grid-cols-2 gap-4 pt-3 border-t border-slate-200 dark:border-slate-800 text-xs">
                {e2eReport && (
                  <div className="space-y-2">
                    <p className={`font-semibold ${e2eReport.ok ? 'text-emerald-600 dark:text-emerald-400' : 'text-red-600 dark:text-red-400'}`}>
                      Chromium E2E: {e2eReport.ok ? 'PASS' : 'FAIL'} · {e2eReport.durationMs} ms
                    </p>
                    <div className="space-y-1">
                      {e2eReport.checks.map((c, idx) => (
                        <p key={idx} className="text-[11px] text-slate-600 dark:text-slate-300">
                          <span className={c.passed ? 'text-emerald-600 dark:text-emerald-400 font-mono' : 'text-red-600 dark:text-red-400 font-mono'}>
                            {c.passed ? '[OK]' : '[FAIL]'}
                          </span>{' '}
                          {c.name} — {c.detail}
                        </p>
                      ))}
                    </div>
                  </div>
                )}

                {a11yReport && (
                  <div className="space-y-2">
                    <p className="font-semibold text-slate-900 dark:text-slate-100 font-mono tabular-nums">
                      Audyt WCAG: {a11yReport.score}/100 · {a11yReport.issueCount} uwag · {a11yReport.durationMs} ms
                    </p>
                    {a11yReport.issues.length === 0 ? (
                      <p className="text-emerald-600 dark:text-emerald-400">Brak problemów dostępności WCAG.</p>
                    ) : (
                      <div className="space-y-1 max-h-40 overflow-y-auto">
                        {a11yReport.issues.map((iss, idx) => (
                          <p key={idx} className="text-[11px] text-slate-600 dark:text-slate-300">
                            <span className="font-mono font-semibold text-amber-600 dark:text-amber-400">
                              [{iss.severity.toUpperCase()}] {iss.rule}
                            </span>{' '}
                            — {iss.detail}
                          </p>
                        ))}
                      </div>
                    )}
                  </div>
                )}
              </div>
            )}
          </section>

          {/* Live MCP Self-Test & Schema Compliance Benchmark */}
          <section className="lg:col-span-2 bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800 rounded-lg p-5 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="flex items-center gap-2">
                <Activity className="w-4 h-4 text-emerald-600 dark:text-emerald-400" />
                <div>
                  <h3 className="text-sm font-semibold">Auto-Test Serwera MCP i Zgodność Schematów (verify_mcp_tools_health)</h3>
                  <p className="text-xs text-slate-500 dark:text-slate-400">
                    Uruchamia klienta MCP in-memory, audytuje opisy, schematy JSON i adnotacje wszystkich narzędzi oraz mierzy opóźnienia wywołań smoke.
                  </p>
                </div>
              </div>
              <button
                type="button"
                disabled={busy !== null}
                onClick={() => void handleRunMcpHealth()}
                className="inline-flex items-center gap-1.5 px-3.5 py-1.5 text-xs font-medium rounded-md bg-slate-900 dark:bg-slate-100 text-white dark:text-slate-900 disabled:opacity-50 cursor-pointer whitespace-nowrap"
              >
                <RefreshCw className={`w-3.5 h-3.5 ${busy === 'mcp-health' ? 'animate-spin' : ''}`} />
                Uruchom Auto-Test MCP
              </button>
            </div>

            {mcpHealthReport && (
              <div className="pt-3 border-t border-slate-200 dark:border-slate-800 space-y-3">
                <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 text-xs">
                  <div className="p-2.5 rounded border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-[#0B0F17]">
                    <p className="text-slate-500 dark:text-slate-400">Zarejestrowane narzędzia</p>
                    <p className="text-lg font-semibold font-mono tabular-nums text-slate-900 dark:text-slate-100">
                      {mcpHealthReport.totalTools}
                    </p>
                  </div>
                  <div className="p-2.5 rounded border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-[#0B0F17]">
                    <p className="text-slate-500 dark:text-slate-400">Zgodność JSON Schema</p>
                    <p className="text-lg font-semibold font-mono tabular-nums text-emerald-600 dark:text-emerald-400">
                      {mcpHealthReport.schemaCompliancePct}%
                    </p>
                  </div>
                  <div className="p-2.5 rounded border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-[#0B0F17]">
                    <p className="text-slate-500 dark:text-slate-400">Pokrycie adnotacji MCP</p>
                    <p className="text-lg font-semibold font-mono tabular-nums text-slate-900 dark:text-slate-100">
                      {mcpHealthReport.annotationsCoveragePct}%
                    </p>
                  </div>
                  <div className="p-2.5 rounded border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-[#0B0F17]">
                    <p className="text-slate-500 dark:text-slate-400">Czas pełnego audytu</p>
                    <p className="text-lg font-semibold font-mono tabular-nums text-slate-900 dark:text-slate-100">
                      {mcpHealthReport.durationMs} ms
                    </p>
                  </div>
                </div>

                <div className="overflow-x-auto border border-slate-200 dark:border-slate-800 rounded-md">
                  <table className="w-full text-xs">
                    <thead className="bg-slate-50 dark:bg-[#0B0F17] border-b border-slate-200 dark:border-slate-800 text-slate-500 dark:text-slate-400">
                      <tr>
                        <th className="py-2 px-3 text-left font-medium">Narzędzie (Smoke Probe)</th>
                        <th className="py-2 px-3 text-left font-medium">Status</th>
                        <th className="py-2 px-3 text-left font-medium">structuredContent</th>
                        <th className="py-2 px-3 text-right font-medium">Opóźnienie</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-200 dark:divide-slate-800">
                      {mcpHealthReport.smokeProbes.map((p) => (
                        <tr key={p.tool}>
                          <td className="py-1.5 px-3 font-mono text-slate-800 dark:text-slate-200">{p.tool}</td>
                          <td className={`py-1.5 px-3 font-mono font-semibold ${p.ok ? 'text-emerald-600 dark:text-emerald-400' : 'text-red-600 dark:text-red-400'}`}>
                            {p.ok ? 'OK' : `FAIL${p.error ? `: ${p.error}` : ''}`}
                          </td>
                          <td className="py-1.5 px-3 font-mono text-slate-600 dark:text-slate-300">
                            {p.structuredContent ? 'MCP 2026 JSON' : 'text'}
                          </td>
                          <td className="py-1.5 px-3 text-right font-mono tabular-nums text-slate-500">{p.durationMs} ms</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>
            )}
          </section>

          {/* GitHub / Workspace Repository Secrets & Hygiene Auditor */}
          <section className="lg:col-span-2 bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800 rounded-lg p-5 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="flex items-center gap-2">
                <ShieldCheck className="w-4 h-4 text-blue-600 dark:text-blue-400" />
                <div>
                  <h3 className="text-sm font-semibold">
                    Audyt Repozytorium Git, Sekretów i Higieny .gitignore (verify_repo_secrets_hygiene)
                  </h3>
                  <p className="text-xs text-slate-500 dark:text-slate-400">
                    Skanuje pliki robocze, indeks Git, reguły .gitignore, metadane autorów oraz historię commitów pod kątem wycieków kluczy lub niechcianych plików.
                  </p>
                </div>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <label className="inline-flex items-center gap-1.5 text-xs text-slate-600 dark:text-slate-400 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={scanGitHistory}
                    onChange={(e) => setScanGitHistory(e.target.checked)}
                  />
                  Skanuj historię Git
                </label>
                <button
                  type="button"
                  disabled={busy !== null}
                  onClick={() => void handleRunRepoHygiene()}
                  className="inline-flex items-center gap-1.5 px-3.5 py-1.5 text-xs font-medium rounded-md bg-blue-600 hover:bg-blue-500 text-white disabled:opacity-50 cursor-pointer whitespace-nowrap"
                >
                  <RefreshCw className={`w-3.5 h-3.5 ${busy === 'repo-hygiene' ? 'animate-spin' : ''}`} />
                  Przeszukaj repozytorium
                </button>
              </div>
            </div>

            {repoHygieneReport && (
              <div className="pt-3 border-t border-slate-200 dark:border-slate-800 space-y-3 text-xs">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <p
                    className={`font-semibold font-mono tabular-nums ${
                      repoHygieneReport.verdict === 'CLEAN'
                        ? 'text-emerald-600 dark:text-emerald-400'
                        : repoHygieneReport.verdict === 'WARNINGS'
                          ? 'text-amber-600 dark:text-amber-400'
                          : 'text-red-600 dark:text-red-400'
                    }`}
                  >
                    Werdykt: {repoHygieneReport.verdict} ({repoHygieneReport.score}/100) · Pliki: {repoHygieneReport.scannedFiles} · Commity: {repoHygieneReport.scannedGitCommits} · {repoHygieneReport.durationMs} ms
                  </p>
                  <div className="flex items-center gap-1.5">
                    <button
                      type="button"
                      onClick={() => exportRepoHygieneReport('md')}
                      className="inline-flex items-center gap-1 px-2.5 py-1 text-[11px] rounded border border-slate-300 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
                    >
                      <FileDown className="w-3.5 h-3.5" />
                      Eksportuj MD
                    </button>
                    <button
                      type="button"
                      onClick={() => exportRepoHygieneReport('json')}
                      className="inline-flex items-center gap-1 px-2.5 py-1 text-[11px] rounded border border-slate-300 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
                    >
                      <FileDown className="w-3.5 h-3.5" />
                      JSON
                    </button>
                  </div>
                </div>

                {repoHygieneReport.secretFindings.length > 0 && (
                  <div className="space-y-1">
                    <p className="font-medium text-slate-700 dark:text-slate-300">
                      Dopasowania wzorców sekretów ({repoHygieneReport.secretFindings.length}):
                    </p>
                    <div className="max-h-36 overflow-y-auto border border-slate-200 dark:border-slate-800 rounded divide-y divide-slate-200 dark:divide-slate-800">
                      {repoHygieneReport.secretFindings.map((f, idx) => (
                        <div key={idx} className="px-3 py-1.5 text-[11px] font-mono flex flex-wrap items-center justify-between gap-2">
                          <span className={f.severity === 'critical' ? 'text-red-600 dark:text-red-400 font-semibold' : 'text-amber-600 dark:text-amber-400'}>
                            [{f.likelyTestFixture ? 'TEST FIXTURE' : f.severity.toUpperCase()}] {f.kind}
                          </span>
                          <span className="text-slate-500">
                            {f.location}{f.line ? `:${f.line}` : ''} · {f.maskedSample}
                          </span>
                        </div>
                      ))}
                    </div>
                  </div>
                )}

                {repoHygieneReport.gitignoreGaps.length > 0 && (
                  <div className="text-[11px] text-amber-700 dark:text-amber-300 space-y-0.5">
                    <p className="font-semibold">Braki w .gitignore:</p>
                    {repoHygieneReport.gitignoreGaps.map((g, i) => (
                      <p key={i}>• {g}</p>
                    ))}
                  </div>
                )}

                <div className="space-y-1 text-[11px] text-slate-600 dark:text-slate-300">
                  <p className="font-semibold text-slate-800 dark:text-slate-200">Rekomendacje:</p>
                  {repoHygieneReport.recommendations.map((rec, i) => (
                    <p key={i}>• {rec}</p>
                  ))}
                </div>
              </div>
            )}
          </section>
        </div>
      )}
    </div>
  )
}
