import {
  CheckCircle2,
  Cpu,
  Download,
  FileCode2,
  FileSpreadsheet,
  GitCompare,
  Layers,
  ListChecks,
  Play,
  RefreshCw,
  SearchCheck,
  ShieldCheck,
  Sparkles,
  Wrench,
} from 'lucide-react'
import { useCallback, useEffect, useState } from 'react'

import {
  AgentEfficiencyAuditExportModal,
  downloadEfficiencyAuditFile,
} from '../components/AgentEfficiencyAuditExportModal'
import { apiRequest } from '../lib/api'
import type {
  AdaptiveModelRouteDecision,
  AgentEfficiencyAuditExportBundle,
  AgentEfficiencyAuditPillar,
  AgentEfficiencyHubOverviewReport,
  BudgetedContextPackResult,
  DryRunSimulationReport,
  FuzzyPatchResult,
  GroundingVerificationReport,
  HypothesisStatus,
  IdempotencyCheckResponse,
  JsonAutoRepairResult,
  NavSection,
  SymbolSkeletonResult,
} from '../types'

interface AgentEfficiencyHubViewProps {
  refreshSignal: number
  onNavigate: (section: NavSection, entityId?: string | null) => void
}

type ActivePillarTab = AgentEfficiencyAuditPillar['id']

export function AgentEfficiencyHubView({ refreshSignal, onNavigate }: AgentEfficiencyHubViewProps) {
  const [report, setReport] = useState<AgentEfficiencyHubOverviewReport | null>(null)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)
  const [actionMessage, setActionMessage] = useState<string | null>(null)
  const [activeTab, setActiveTab] = useState<ActivePillarTab>('fuzzy_ast_patch')
  const [busy, setBusy] = useState(false)
  const [exportingFormat, setExportingFormat] = useState<'json' | 'csv' | null>(null)
  const [exportModalOpen, setExportModalOpen] = useState<boolean>(false)
  const [exportModalFormat, setExportModalFormat] = useState<'json' | 'csv' | 'both'>('both')

  // #1 Fuzzy Patch state
  const [fpPath, setFpPath] = useState('src/server/ai-engine.ts')
  const [fpSource, setFpSource] = useState(
    'export class AgentRunnerManager {\n  async evaluateConcurrency() {\n      const maxConcurrent = 2\n      return maxConcurrent\n  }\n}',
  )
  const [fpTarget, setFpTarget] = useState('const maxConcurrent = 2\nreturn maxConcurrent')
  const [fpReplacement, setFpReplacement] = useState(
    'const maxConcurrent = this.computeDynamicConcurrencyLimit()\nreturn Math.max(1, maxConcurrent)',
  )
  const [fpResult, setFpResult] = useState<FuzzyPatchResult | null>(null)

  // #2 Symbol Skeleton state
  const [skelPath, setSkelPath] = useState('src/types.ts')
  const [skelResult, setSkelResult] = useState<SymbolSkeletonResult | null>(null)

  // #3 Dry-Run Simulator state
  const [dryAgentId, setDryAgentId] = useState('coder-beta')
  const [dryPath1, setDryPath1] = useState('package.json')
  const [dryPath2, setDryPath2] = useState('src/nieistniejacy-plik-config.yaml')
  const [dryResult, setDryResult] = useState<DryRunSimulationReport | null>(null)

  // #4 Hypothesis Ledger state
  const [hypTitle, setHypTitle] = useState('Wpływ rozmiaru schematu narzędzi na latencję TTFT')
  const [hypObs, setHypObs] = useState('Profil full (175 narzędzi) zwiększa czas pierwszej odpowiedzi o ~420 ms.')
  const [hypStmt, setHypStmt] = useState(
    'Przełączenie klienta na profil gateway (3 meta-narzędzia) zredukuje narzut schematu o >95%.',
  )
  const [hypStatus, setHypStatus] = useState<HypothesisStatus>('testing')
  const [hypEvidence, setHypEvidence] = useState('agent-env-mcp-server/src/tools/env.ts:MCP_CLIENT_PROFILES')

  // #5 Context Packer state
  const [packQuery, setPackQuery] = useState('auto-scale concurrency OOM memory budget')
  const [packBudget, setPackBudget] = useState(900)
  const [packResult, setPackResult] = useState<BudgetedContextPackResult | null>(null)

  // #6 Grounding Verifier state
  const [groundDraft, setGroundDraft] = useState(
    'Plan naprawczy: najpierw wywołamy env_overview oraz odczytamy plik package.json i server.ts, a następnie uruchomimy zmyślone narzędzie magic_auto_fix_repo na pliku src/fake_nonexistent_module.ts.',
  )
  const [groundResult, setGroundResult] = useState<GroundingVerificationReport | null>(null)

  // #7 Adaptive Model Tier Router state
  const [routePrompt, setRoutePrompt] = useState(
    'Sformatuj poniższe 3 klucze JSON i wypisz krótki status zadania.',
  )
  const [routeRateLimited, setRouteRateLimited] = useState(false)
  const [routeSecurity, setRouteSecurity] = useState(false)
  const [routeResult, setRouteResult] = useState<AdaptiveModelRouteDecision | null>(null)

  // #8 Malformed JSON Auto-Repair state
  const [jsonRawInput, setJsonRawInput] = useState(
    '```json\n{\n  // Komentarz LLM wewnątrz wywołania narzędzia\n  path: "package.json",\n  maxLines: "150",\n  strictMode: "true",\n}\n```',
  )
  const [jsonRepairResult, setJsonRepairResult] = useState<JsonAutoRepairResult | null>(null)

  // #9 Checkpoint Cursor Queue state
  const [ckptTitle, setCkptTitle] = useState('Weryfikacja kontraktów bezpieczeństwa w 4 modułach')
  const [ckptItemsRaw, setCkptItemsRaw] = useState(
    'server.ts, agent-env-mcp-server/src/runtime.ts, agent-env-mcp-server/src/store/sandboxes.ts, src/App.tsx',
  )

  // #10 Idempotency Guard state
  const [idemKey, setIdemKey] = useState('idem_vault_commit_security_baseline_v2')
  const [idemTool, setIdemTool] = useState('knowledge_vault_commit')
  const [idemResult, setIdemResult] = useState<IdempotencyCheckResponse | null>(null)

  const loadHubReport = useCallback(async () => {
    setLoading(true)
    try {
      const res = await apiRequest<AgentEfficiencyHubOverviewReport>('/api/agent-efficiency')
      setReport(res)
      setFpResult((prev) => prev ?? res.recentFuzzyPatches[0] ?? null)
      setSkelResult((prev) => prev ?? res.recentSymbolSkeletons[0] ?? null)
      setDryResult((prev) => prev ?? res.recentDryRuns[0] ?? null)
      setPackResult((prev) => prev ?? res.recentContextPacks[0] ?? null)
      setGroundResult((prev) => prev ?? res.recentGroundingReports[0] ?? null)
      setRouteResult((prev) => prev ?? res.recentModelRoutes[0] ?? null)
      setJsonRepairResult((prev) => prev ?? res.recentJsonRepairs[0] ?? null)
      setError(null)
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Błąd pobierania Audytu i Centrum Efektywności Agentów.')
    } finally {
      setLoading(false)
    }
  }, [])

  useEffect(() => {
    void loadHubReport()
  }, [loadHubReport, refreshSignal])

  async function handleRunFuzzyPatch() {
    setBusy(true)
    setError(null)
    try {
      const res = await apiRequest<FuzzyPatchResult>('/api/agent-efficiency/fuzzy-patch', {
        method: 'POST',
        body: {
          path: fpPath,
          targetBlock: fpTarget,
          replacementBlock: fpReplacement,
          inlineSourceContent: fpSource,
          applyToDisk: false,
        },
      })
      setFpResult(res)
      setActionMessage(
        `Fuzzy Patch dopasował blok ze strategią "${res.matchStrategy}" (${res.matchConfidencePct}% ufności, oszczędność ~${res.tokensSavedVsFullRewrite} tok).`,
      )
      await loadHubReport()
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Błąd wykonania Fuzzy Patch.')
    } finally {
      setBusy(false)
    }
  }

  async function handleRunSymbolSkeleton() {
    setBusy(true)
    setError(null)
    try {
      const res = await apiRequest<SymbolSkeletonResult>('/api/agent-efficiency/symbol-skeleton', {
        method: 'POST',
        body: { path: skelPath },
      })
      setSkelResult(res)
      setActionMessage(
        `Wyodrębniono szkielet ${res.symbolsCount} symboli z pliku ${res.path} (kompresja tokenów: -${res.compressionRatioPct}%).`,
      )
      await loadHubReport()
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Błąd indeksowania szkieletu symboli.')
    } finally {
      setBusy(false)
    }
  }

  async function handleRunDryRun() {
    setBusy(true)
    setError(null)
    try {
      const res = await apiRequest<DryRunSimulationReport>('/api/agent-efficiency/dry-run', {
        method: 'POST',
        body: {
          agentId: dryAgentId,
          plannedSteps: [
            { tool: 'fs_read', args: { path: dryPath1 } },
            { tool: 'fs_edit', args: { path: dryPath2 } },
            { tool: 'memory_set', args: { key: 'audit/dry-run-verified', content: 'ok' } },
          ],
        },
      })
      setDryResult(res)
      setActionMessage(
        `Symulacja Dry-Run zakończona: gotowość ${res.readinessScorePct}%, wykryte brakujące ścieżki: ${res.missingPathsCount}.`,
      )
      await loadHubReport()
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Błąd symulacji Dry-Run.')
    } finally {
      setBusy(false)
    }
  }

  async function handleProposeHypothesis() {
    setBusy(true)
    setError(null)
    try {
      await apiRequest('/api/agent-efficiency/hypotheses', {
        method: 'POST',
        body: {
          action: 'propose',
          title: hypTitle,
          observation: hypObs,
          hypothesisStatement: hypStmt,
          status: hypStatus,
          confidencePct: hypStatus === 'confirmed' ? 95 : hypStatus === 'refuted' ? 98 : 65,
          supportingEvidenceRefs: hypEvidence ? [hypEvidence] : [],
          nextVerificationTool: 'tool_search',
        },
      })
      setActionMessage(`Zapisano hipotezę "${hypTitle}" w rejestrze Hypothesis Ledger (${hypStatus}).`)
      await loadHubReport()
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Błąd zapisu hipotezy.')
    } finally {
      setBusy(false)
    }
  }

  async function handleUpdateHypothesisStatus(id: string, status: HypothesisStatus) {
    setBusy(true)
    setError(null)
    try {
      await apiRequest('/api/agent-efficiency/hypotheses', {
        method: 'POST',
        body: {
          action: 'update_status',
          id,
          status,
          confidencePct: status === 'confirmed' || status === 'refuted' ? 96 : 60,
        },
      })
      setActionMessage(`Zaktualizowano status hipotezy ${id} na "${status}".`)
      await loadHubReport()
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Błąd aktualizacji hipotezy.')
    } finally {
      setBusy(false)
    }
  }

  async function handleRunContextPack() {
    setBusy(true)
    setError(null)
    try {
      const res = await apiRequest<BudgetedContextPackResult>('/api/agent-efficiency/context-pack', {
        method: 'POST',
        body: {
          query: packQuery,
          maxTokenBudget: packBudget,
        },
      })
      setPackResult(res)
      setActionMessage(
        `Złożono pakiet kontekstu: ${res.includedChunksCount} fragmentów w ${res.totalTokensUsed}/${res.maxTokenBudget} tokenach (${res.budgetUtilizationPct}% budżetu).`,
      )
      await loadHubReport()
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Błąd składania pakietu kontekstu.')
    } finally {
      setBusy(false)
    }
  }

  async function handleRunVerifyGrounding() {
    setBusy(true)
    setError(null)
    try {
      const res = await apiRequest<GroundingVerificationReport>('/api/agent-efficiency/verify-grounding', {
        method: 'POST',
        body: { draftText: groundDraft },
      })
      setGroundResult(res)
      setActionMessage(
        `Weryfikacja uziemienia: wynik ${res.groundingScorePct}% (${res.verifiedCount} potwierdzonych, ${res.hallucinatedCount} halucynacji).`,
      )
      await loadHubReport()
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Błąd weryfikacji uziemienia referencji.')
    } finally {
      setBusy(false)
    }
  }

  async function handleRunModelRoute() {
    setBusy(true)
    setError(null)
    try {
      const res = await apiRequest<AdaptiveModelRouteDecision>('/api/agent-efficiency/model-route', {
        method: 'POST',
        body: {
          taskPrompt: routePrompt,
          requiresSecurityAudit: routeSecurity,
          primaryProviderRateLimited: routeRateLimited,
        },
      })
      setRouteResult(res)
      setActionMessage(
        `Router modelu wybrał tier "${res.recommendedTier}" (${res.primaryModel}) — oszczędność kosztu: ${res.costSavingsPct}%.`,
      )
      await loadHubReport()
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Błąd routingu modelu.')
    } finally {
      setBusy(false)
    }
  }

  async function handleRunJsonRepair() {
    setBusy(true)
    setError(null)
    try {
      const res = await apiRequest<JsonAutoRepairResult>('/api/agent-efficiency/json-repair', {
        method: 'POST',
        body: {
          rawInput: jsonRawInput,
          coerceScalarTypes: true,
        },
      })
      setJsonRepairResult(res)
      setActionMessage(
        `Naprawa JSON zakończona (${res.repairsApplied.length} reguł naprawczych: ${res.repairsApplied.join(', ')}).`,
      )
      await loadHubReport()
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Błąd naprawy JSON.')
    } finally {
      setBusy(false)
    }
  }

  async function handleCheckpointAction(action: 'create' | 'advance' | 'resume', queueId?: string) {
    setBusy(true)
    setError(null)
    try {
      const items = ckptItemsRaw
        .split(',')
        .map((s) => s.trim())
        .filter(Boolean)
      const res = await apiRequest<{
        activeQueue: { queueId: string; progressPct: number; nextPendingItem: string | null } | null
      }>('/api/agent-efficiency/checkpoint-cursor', {
        method: 'POST',
        body: {
          action,
          queueId,
          title: ckptTitle,
          items,
          itemStatus: 'completed',
        },
      })
      setActionMessage(
        `Kolejka Checkpoint Cursor (${action}): postęp ${res.activeQueue?.progressPct ?? 0}%, następny element: ${res.activeQueue?.nextPendingItem ?? 'ZAKOŃCZONO'}.`,
      )
      await loadHubReport()
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Błąd operacji na kolejce Checkpoint Cursor.')
    } finally {
      setBusy(false)
    }
  }

  async function handleIdempotencyCheck(action: 'check_or_lock' | 'commit') {
    setBusy(true)
    setError(null)
    try {
      const res = await apiRequest<IdempotencyCheckResponse>('/api/agent-efficiency/idempotency-guard', {
        method: 'POST',
        body: {
          action,
          idempotencyKey: idemKey,
          toolName: idemTool,
          args: { slug: 'security-baseline-v2' },
          outcome: { ok: true, slug: 'security-baseline-v2', verifiedSha256: true },
        },
      })
      setIdemResult(res)
      setActionMessage(res.message)
      await loadHubReport()
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Błąd strażnika idempotentności.')
    } finally {
      setBusy(false)
    }
  }

  if (loading && !report) {
    return (
      <div className="bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800 rounded-lg p-6 text-xs text-slate-500">
        Ładowanie Audytu i 10 Filarów Efektywności Agentów AI…
      </div>
    )
  }

  async function handleQuickFullExport(format: 'json' | 'csv') {
    setExportingFormat(format)
    setError(null)
    setActionMessage(null)
    try {
      const bundle = await apiRequest<AgentEfficiencyAuditExportBundle>(
        '/api/agent-efficiency/export',
        {
          method: 'POST',
          body: {
            format,
            includeUtf8Bom: true,
          },
        },
      )
      if (format === 'json') {
        downloadEfficiencyAuditFile(
          bundle.jsonContent,
          bundle.jsonFileName,
          'application/json;charset=utf-8',
        )
        setActionMessage(
          `Wyeksportowano pełny raport audytu efektywności AI w formacie JSON (${bundle.totalRecordsExported} rekordów, SHA-256: ${bundle.reportSha256.slice(0, 16)}…).`,
        )
      } else {
        downloadEfficiencyAuditFile(
          bundle.csvContent,
          bundle.csvFileName,
          'text/csv;charset=utf-8',
        )
        setActionMessage(
          `Wyeksportowano pełny raport audytu efektywności AI w formacie CSV RFC 4180 (${bundle.totalRecordsExported} wierszy, SHA-256: ${bundle.reportSha256.slice(0, 16)}…).`,
        )
      }
    } catch (err) {
      setError(
        err instanceof Error
          ? err.message
          : 'Nie udało się wyeksportować pełnego raportu audytu efektywności AI.',
      )
    } finally {
      setExportingFormat(null)
    }
  }

  const summary = report?.summary
  const pillars = report?.auditPillars ?? []
  const activePillarMeta = pillars.find((p) => p.id === activeTab) ?? pillars[0] ?? null

  return (
    <div className="space-y-5">
      {/* Top Header & KPI Summary */}
      <div className="bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800 rounded-lg p-5 space-y-4">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div className="space-y-1">
            <div className="flex items-center gap-2">
              <Sparkles className="w-4 h-4 text-blue-600 dark:text-blue-400" />
              <h2 className="text-base font-semibold text-slate-900 dark:text-slate-100">
                Audyt i 10 Nowych Filarów Efektywności Agentów AI (Agent Efficiency & Autonomy Hub)
              </h2>
            </div>
            <p className="text-xs text-slate-600 dark:text-slate-400 max-w-4xl">
              Kompleksowy audyt wąskich gardeł, na których agenci AI najczęściej tracą tokeny, czas lub ulegają awariom, połączony z 10 wdrożonymi end-to-end mechanizmami wykonawczymi MCP (`agent_efficiency_*`) i REST API (`/api/agent-efficiency/*`).
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              disabled={exportingFormat !== null}
              onClick={() => void handleQuickFullExport('json')}
              data-testid="quick-export-efficiency-json"
              className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold rounded-md border border-blue-500/40 bg-blue-500/10 text-blue-700 dark:text-blue-300 hover:bg-blue-500/20 disabled:opacity-50 cursor-pointer"
            >
              <FileCode2 className="w-3.5 h-3.5" />
              {exportingFormat === 'json' ? 'Eksport JSON…' : 'Eksportuj Pełny Audyt (JSON)'}
            </button>

            <button
              type="button"
              disabled={exportingFormat !== null}
              onClick={() => void handleQuickFullExport('csv')}
              data-testid="quick-export-efficiency-csv"
              className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold rounded-md border border-emerald-500/40 bg-emerald-500/10 text-emerald-700 dark:text-emerald-300 hover:bg-emerald-500/20 disabled:opacity-50 cursor-pointer"
            >
              <FileSpreadsheet className="w-3.5 h-3.5" />
              {exportingFormat === 'csv' ? 'Eksport CSV…' : 'Eksportuj Pełny Audyt (CSV)'}
            </button>

            <button
              type="button"
              onClick={() => {
                setExportModalFormat('both')
                setExportModalOpen(true)
              }}
              data-testid="open-efficiency-export-configurator"
              className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-md border border-slate-300 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
            >
              <Download className="w-3.5 h-3.5" />
              Konfigurator Eksportu JSON / CSV
            </button>

            <button
              type="button"
              onClick={() => onNavigate('dojo')}
              className="px-3 py-1.5 text-xs font-medium rounded-md border border-slate-300 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
            >
              Poligon i Porównanie A/B
            </button>
            <button
              type="button"
              disabled={loading || busy}
              onClick={() => void loadHubReport()}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-md bg-blue-600 hover:bg-blue-500 text-white cursor-pointer"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
              Odśwież telemetrię audytu
            </button>
          </div>
        </div>

        {/* High-density KPI Strip */}
        {summary && (
          <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-3 pt-3 border-t border-slate-200 dark:border-slate-800">
            <div className="p-3 rounded-md bg-slate-50 dark:bg-[#0B0F17] border border-slate-200 dark:border-slate-800">
              <span className="text-[11px] text-slate-500 block">Wdrożone Filary Efektywności</span>
              <span className="text-sm font-mono tabular-nums font-semibold text-emerald-600 dark:text-emerald-400">
                {summary.totalPillarsActive} / 10 AKTYWNYCH
              </span>
              <span className="block text-[10px] font-mono tabular-nums text-slate-500">
                {summary.totalEfficiencyInvocations} wywołań łącznie
              </span>
            </div>

            <div className="p-3 rounded-md bg-slate-50 dark:bg-[#0B0F17] border border-slate-200 dark:border-slate-800">
              <span className="text-[11px] text-slate-500 block">Zaoszczędzone tokeny kontekstu</span>
              <span className="text-sm font-mono tabular-nums font-semibold text-slate-900 dark:text-slate-100">
                {summary.totalTokensSavedByHub.toLocaleString('pl-PL')} tok
              </span>
              <span className="block text-[10px] font-mono tabular-nums text-slate-500">
                Szkielety symboli + Pakowacz + Fuzzy Patch
              </span>
            </div>

            <div className="p-3 rounded-md bg-slate-50 dark:bg-[#0B0F17] border border-slate-200 dark:border-slate-800">
              <span className="text-[11px] text-slate-500 block">Uniknięte błędy i pętle agentów</span>
              <span className="text-sm font-mono tabular-nums font-semibold text-blue-600 dark:text-blue-400">
                {summary.totalPreventedAgentFailures} awarii
              </span>
              <span className="block text-[10px] font-mono tabular-nums text-slate-500">
                Dry-Run + Auto-Repair JSON + Grounding
              </span>
            </div>

            <div className="p-3 rounded-md bg-slate-50 dark:bg-[#0B0F17] border border-slate-200 dark:border-slate-800">
              <span className="text-[11px] text-slate-500 block">Rejestr Hipotez (Dead-Ends)</span>
              <span className="text-sm font-mono tabular-nums font-semibold text-slate-900 dark:text-slate-100">
                {summary.confirmedHypothesesCount} potw. · {summary.refutedDeadEndsBlocked} obalonych
              </span>
              <span className="block text-[10px] font-mono tabular-nums text-slate-500">
                Blokada powtarzania ślepych uliczek
              </span>
            </div>

            <div className="p-3 rounded-md bg-slate-50 dark:bg-[#0B0F17] border border-slate-200 dark:border-slate-800">
              <span className="text-[11px] text-slate-500 block">Uziemienie Referencji (Grounding)</span>
              <span className="text-sm font-mono tabular-nums font-semibold text-emerald-600 dark:text-emerald-400">
                {summary.averageGroundingScorePct}% prawdy
              </span>
              <span className="block text-[10px] font-mono tabular-nums text-slate-500">
                Weryfikacja ścieżek i narzędzi MCP
              </span>
            </div>

            <div className="p-3 rounded-md bg-slate-50 dark:bg-[#0B0F17] border border-slate-200 dark:border-slate-800">
              <span className="text-[11px] text-slate-500 block">Deduplikacja Idempotentna</span>
              <span className="text-sm font-mono tabular-nums font-semibold text-slate-900 dark:text-slate-100">
                {summary.idempotencyDeduplicatedReplays} powtórzeń
              </span>
              <span className="block text-[10px] font-mono tabular-nums text-slate-500">
                {summary.activeCheckpointQueuesCount} aktywne kursory wznowień
              </span>
            </div>
          </div>
        )}
      </div>

      {error && (
        <div role="alert" className="p-3.5 rounded-lg bg-red-50 dark:bg-red-950/30 border border-red-200 dark:border-red-900 text-xs text-red-700 dark:text-red-300 flex items-center justify-between gap-4">
          <span>{error}</span>
          <button type="button" onClick={() => setError(null)} className="underline shrink-0 cursor-pointer">
            Ukryj
          </button>
        </div>
      )}

      {actionMessage && (
        <div className="p-3.5 rounded-lg bg-emerald-50 dark:bg-emerald-950/30 border border-emerald-200 dark:border-emerald-900 text-xs text-emerald-800 dark:text-emerald-300 flex items-center justify-between gap-4">
          <span>{actionMessage}</span>
          <button type="button" onClick={() => setActionMessage(null)} className="underline shrink-0 cursor-pointer">
            Ukryj
          </button>
        </div>
      )}

      {/* Executive Audit Matrix of the 10 Implemented Agent Efficiency Capabilities */}
      <div className="bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800 rounded-lg overflow-hidden">
        <div className="p-4 border-b border-slate-200 dark:border-slate-800 flex flex-wrap items-center justify-between gap-2">
          <div>
            <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
              Macierz Audytu: Czego potrzebują agenci AI do efektywnej pracy (10 Wdrożonych Mechanizmów)
            </h3>
            <p className="text-xs text-slate-600 dark:text-slate-400">
              Kliknij wybrany wiersz lub przycisk „Otwórz silnik”, aby przetestować mechanizm na żywo w interaktywnym stanowisku poniżej.
            </p>
          </div>
          <span className="text-xs font-mono tabular-nums text-slate-500">
            10 narzędzi MCP + 10 endpointów REST API
          </span>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse text-xs">
            <thead>
              <tr className="border-b border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-[#0B0F17] text-[11px] font-semibold text-slate-500 dark:text-slate-400">
                <th className="py-2.5 px-3 font-mono">#</th>
                <th className="py-2.5 px-3">Filar Efektywności i Narzędzie MCP</th>
                <th className="py-2.5 px-3">Zidentyfikowana Bariera Pracy Agenta (Audyt)</th>
                <th className="py-2.5 px-3">Wdrożony Mechanizm i Efekt</th>
                <th className="py-2.5 px-3 text-right font-mono">Oszczędność / Uniknięte Błędy</th>
                <th className="py-2.5 px-3 text-right">Akcja</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-200 dark:divide-slate-800">
              {pillars.map((p) => {
                const isSelected = activeTab === p.id
                return (
                  <tr
                    key={p.id}
                    onClick={() => setActiveTab(p.id)}
                    className={`cursor-pointer transition-colors ${
                      isSelected
                        ? 'bg-blue-50/70 dark:bg-blue-950/25'
                        : 'hover:bg-slate-50/80 dark:hover:bg-slate-800/30'
                    }`}
                  >
                    <td className="py-2.5 px-3 font-mono tabular-nums font-semibold text-slate-500">
                      #{p.pillarNumber}
                    </td>
                    <td className="py-2.5 px-3">
                      <p className="font-semibold text-slate-900 dark:text-slate-100">{p.title}</p>
                      <p className="text-[11px] font-mono text-blue-600 dark:text-blue-400">
                        {p.mcpToolName} · {p.apiEndpoint}
                      </p>
                    </td>
                    <td className="py-2.5 px-3 text-slate-600 dark:text-slate-400 max-w-xs">
                      {p.agentPainPoint}
                    </td>
                    <td className="py-2.5 px-3 text-slate-700 dark:text-slate-300 max-w-xs">
                      <p>{p.implementedMechanism}</p>
                      <p className="text-[11px] text-emerald-700 dark:text-emerald-400 font-medium mt-0.5">
                        → {p.measurableImpact}
                      </p>
                    </td>
                    <td className="py-2.5 px-3 text-right font-mono tabular-nums">
                      <span className="block font-semibold text-slate-900 dark:text-slate-100">
                        {p.tokensSavedTotal.toLocaleString('pl-PL')} tok
                      </span>
                      <span className="text-[11px] text-emerald-600 dark:text-emerald-400">
                        {p.preventedFailuresTotal} unikniętych awarii ({p.usageCount}×)
                      </span>
                    </td>
                    <td className="py-2.5 px-3 text-right">
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation()
                          setActiveTab(p.id)
                        }}
                        className={`px-2.5 py-1 text-xs rounded border whitespace-nowrap cursor-pointer ${
                          isSelected
                            ? 'bg-blue-600 text-white border-blue-600'
                            : 'bg-white dark:bg-[#111827] border-slate-300 dark:border-slate-700 text-slate-700 dark:text-slate-300'
                        }`}
                      >
                        {isSelected ? 'Aktywny poniżej' : 'Otwórz silnik'}
                      </button>
                    </td>
                  </tr>
                )
              })}
            </tbody>
          </table>
        </div>
      </div>

      {/* Interactive Workbench for the Selected Pillar */}
      <div className="bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800 rounded-lg p-5 space-y-4">
        {/* Quick Pillar Selector Pills */}
        <div className="flex flex-wrap items-center gap-1.5 pb-3 border-b border-slate-200 dark:border-slate-800">
          {pillars.map((p) => (
            <button
              key={`tab-${p.id}`}
              type="button"
              onClick={() => setActiveTab(p.id)}
              className={`px-2.5 py-1.5 text-xs font-medium rounded-md border transition-colors cursor-pointer ${
                activeTab === p.id
                  ? 'bg-slate-900 text-white dark:bg-slate-100 dark:text-slate-900 border-slate-900 dark:border-slate-100'
                  : 'bg-slate-50 dark:bg-[#0B0F17] border-slate-200 dark:border-slate-800 text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
              }`}
            >
              <span className="font-mono tabular-nums mr-1">#{p.pillarNumber}</span>
              {p.mcpToolName.replace('agent_efficiency_', '')}
            </button>
          ))}
        </div>

        {activePillarMeta && (
          <div className="p-3.5 rounded-md bg-slate-50 dark:bg-[#0B0F17] border border-slate-200 dark:border-slate-800 flex flex-wrap items-center justify-between gap-3">
            <div className="space-y-0.5">
              <div className="flex items-center gap-2 text-xs">
                <span className="font-mono font-semibold text-blue-600 dark:text-blue-400">
                  FILAR #{activePillarMeta.pillarNumber}
                </span>
                <span aria-hidden="true">·</span>
                <span className="font-semibold text-slate-900 dark:text-slate-100">
                  {activePillarMeta.title}
                </span>
              </div>
              <p className="text-xs text-slate-600 dark:text-slate-400">
                Narzędzie MCP: <code className="font-mono">{activePillarMeta.mcpToolName}</code> · Endpoint:{' '}
                <code className="font-mono">{activePillarMeta.apiEndpoint}</code>
              </p>
            </div>
            <div className="text-xs font-mono tabular-nums text-slate-500">
              Wywołania: <strong>{activePillarMeta.usageCount}</strong> · Zaoszczędzone:{' '}
              <strong className="text-emerald-600 dark:text-emerald-400">
                {activePillarMeta.tokensSavedTotal.toLocaleString('pl-PL')} tok
              </strong>
            </div>
          </div>
        )}

        {/* #1: Fuzzy AST/Line Patch Anchor */}
        {activeTab === 'fuzzy_ast_patch' && (
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
            <div className="space-y-3">
              <h4 className="text-xs font-semibold text-slate-900 dark:text-slate-100 flex items-center gap-1.5">
                <FileCode2 className="w-3.5 h-3.5 text-blue-600" />
                Testuj Rozmyte Łatanie Kodu z Auto-Naprawą Wcięć
              </h4>
              <div>
                <label className="block text-[11px] font-medium text-slate-600 dark:text-slate-400 mb-1">
                  Ścieżka docelowa
                </label>
                <input
                  type="text"
                  value={fpPath}
                  onChange={(e) => setFpPath(e.target.value)}
                  className="w-full px-3 py-1.5 text-xs font-mono rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-[#0B0F17]"
                />
              </div>
              <div>
                <label className="block text-[11px] font-medium text-slate-600 dark:text-slate-400 mb-1">
                  Zawartość pliku (z głębokimi wcięciami 6 spacji)
                </label>
                <textarea
                  rows={4}
                  value={fpSource}
                  onChange={(e) => setFpSource(e.target.value)}
                  className="w-full px-3 py-1.5 text-xs font-mono rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-[#0B0F17]"
                />
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-[11px] font-medium text-slate-600 dark:text-slate-400 mb-1">
                    Szukany blok (bez wcięć — dryf whitespace)
                  </label>
                  <textarea
                    rows={3}
                    value={fpTarget}
                    onChange={(e) => setFpTarget(e.target.value)}
                    className="w-full px-3 py-1.5 text-xs font-mono rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-[#0B0F17]"
                  />
                </div>
                <div>
                  <label className="block text-[11px] font-medium text-slate-600 dark:text-slate-400 mb-1">
                    Nowy blok zastępujący
                  </label>
                  <textarea
                    rows={3}
                    value={fpReplacement}
                    onChange={(e) => setFpReplacement(e.target.value)}
                    className="w-full px-3 py-1.5 text-xs font-mono rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-[#0B0F17]"
                  />
                </div>
              </div>
              <button
                type="button"
                disabled={busy}
                onClick={() => void handleRunFuzzyPatch()}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium rounded-md bg-blue-600 hover:bg-blue-500 text-white cursor-pointer"
              >
                <Play className="w-3.5 h-3.5" />
                Dopasuj i uzdrów wcięcia (Fuzzy Patch)
              </button>
            </div>

            {fpResult && (
              <div className="p-4 rounded-md bg-slate-50 dark:bg-[#0B0F17] border border-slate-200 dark:border-slate-800 space-y-2.5 text-xs font-mono">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="font-semibold text-emerald-600 dark:text-emerald-400">
                    Strategia: {fpResult.matchStrategy} ({fpResult.matchConfidencePct}% ufności)
                  </span>
                  <span className="tabular-nums text-slate-500">
                    Linie: L{fpResult.matchedStartLine}–L{fpResult.matchedEndLine} · Wcięcia uzdrowione:{' '}
                    {fpResult.indentationHealed ? 'TAK' : 'NIE'}
                  </span>
                </div>
                <pre className="p-2.5 rounded bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800 whitespace-pre-wrap text-[11px] text-slate-700 dark:text-slate-300">
                  {fpResult.diffPreview}
                </pre>
                <div>
                  <span className="text-[11px] text-slate-500 block mb-1">Wynikowy kod po wyrównaniu wcięć:</span>
                  <pre className="p-2.5 rounded bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800 whitespace-pre-wrap text-[11px] text-emerald-700 dark:text-emerald-300">
                    {fpResult.repairedContentExcerpt}
                  </pre>
                </div>
              </div>
            )}
          </div>
        )}

        {/* #2: Repo Symbol & Signature Skeleton Indexer */}
        {activeTab === 'symbol_skeleton_indexer' && (
          <div className="space-y-4">
            <div className="flex flex-wrap items-end gap-3">
              <div className="flex-1 min-w-[240px]">
                <label className="block text-[11px] font-medium text-slate-600 dark:text-slate-400 mb-1">
                  Wybierz lub wpisz ścieżkę pliku z repozytorium do ekstrakcji szkieletu symboli
                </label>
                <div className="flex gap-2">
                  <input
                    type="text"
                    value={skelPath}
                    onChange={(e) => setSkelPath(e.target.value)}
                    className="flex-1 px-3 py-1.5 text-xs font-mono rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-[#0B0F17]"
                  />
                  {['src/types.ts', 'server.ts', 'agent-env-mcp-server/src/runtime.ts'].map((preset) => (
                    <button
                      key={preset}
                      type="button"
                      onClick={() => setSkelPath(preset)}
                      className="px-2.5 py-1.5 text-xs font-mono rounded border border-slate-300 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
                    >
                      {preset}
                    </button>
                  ))}
                </div>
              </div>
              <button
                type="button"
                disabled={busy}
                onClick={() => void handleRunSymbolSkeleton()}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium rounded-md bg-blue-600 hover:bg-blue-500 text-white cursor-pointer"
              >
                <Layers className="w-3.5 h-3.5" />
                Wyodrębnij Szkielet Symboli
              </button>
            </div>

            {skelResult && (
              <div className="p-4 rounded-md bg-slate-50 dark:bg-[#0B0F17] border border-slate-200 dark:border-slate-800 space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-2 text-xs font-mono tabular-nums">
                  <span>
                    Plik: <strong>{skelResult.path}</strong> ({skelResult.totalLines} linii · {skelResult.symbolsCount} symboli)
                  </span>
                  <span className="text-emerald-600 dark:text-emerald-400 font-semibold">
                    Redukcja tokenów: −{skelResult.compressionRatioPct}% ({skelResult.originalEstimatedTokens.toLocaleString('pl-PL')} tok → {skelResult.skeletonEstimatedTokens.toLocaleString('pl-PL')} tok)
                  </span>
                </div>
                <pre className="p-3 rounded bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800 max-h-64 overflow-y-auto font-mono text-[11px] text-slate-700 dark:text-slate-300 whitespace-pre-wrap">
                  {skelResult.skeletonText}
                </pre>
              </div>
            )}
          </div>
        )}

        {/* #3: Pre-Execution Dry-Run & Side-Effect Simulator */}
        {activeTab === 'pre_exec_dry_run' && (
          <div className="space-y-4">
            <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
              <div>
                <label className="block text-[11px] font-medium text-slate-600 dark:text-slate-400 mb-1">
                  Tożsamość agenta
                </label>
                <input
                  type="text"
                  value={dryAgentId}
                  onChange={(e) => setDryAgentId(e.target.value)}
                  className="w-full px-3 py-1.5 text-xs font-mono rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-[#0B0F17]"
                />
              </div>
              <div>
                <label className="block text-[11px] font-medium text-slate-600 dark:text-slate-400 mb-1">
                  Krok #1 (fs_read — ścieżka istniejąca)
                </label>
                <input
                  type="text"
                  value={dryPath1}
                  onChange={(e) => setDryPath1(e.target.value)}
                  className="w-full px-3 py-1.5 text-xs font-mono rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-[#0B0F17]"
                />
              </div>
              <div>
                <label className="block text-[11px] font-medium text-slate-600 dark:text-slate-400 mb-1">
                  Krok #2 (fs_edit — test detekcji ENOENT / Lease)
                </label>
                <input
                  type="text"
                  value={dryPath2}
                  onChange={(e) => setDryPath2(e.target.value)}
                  className="w-full px-3 py-1.5 text-xs font-mono rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-[#0B0F17]"
                />
              </div>
            </div>
            <button
              type="button"
              disabled={busy}
              onClick={() => void handleRunDryRun()}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium rounded-md bg-blue-600 hover:bg-blue-500 text-white cursor-pointer"
            >
              <ShieldCheck className="w-3.5 h-3.5" />
              Symuluj Plan Kroków (Dry-Run bez skutków ubocznych)
            </button>

            {dryResult && (
              <div className="p-4 rounded-md bg-slate-50 dark:bg-[#0B0F17] border border-slate-200 dark:border-slate-800 space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-2 text-xs font-mono tabular-nums">
                  <span>
                    Wynik gotowości planu: <strong>{dryResult.readinessScorePct}%</strong> ({dryResult.readyStepsCount}/{dryResult.totalSteps} kroków gotowych)
                  </span>
                  <span
                    className={
                      dryResult.canProceedWithoutBlocker
                        ? 'text-emerald-600 dark:text-emerald-400 font-semibold'
                        : 'text-amber-600 dark:text-amber-400 font-semibold'
                    }
                  >
                    {dryResult.canProceedWithoutBlocker ? 'BRAK BLOKAD KRYTYCZNYCH' : `WYKRYTO BLOKADY (Brakujące pliki: ${dryResult.missingPathsCount})`}
                  </span>
                </div>
                <p className="text-xs text-slate-700 dark:text-slate-300">{dryResult.remediationAdvice}</p>
                <div className="space-y-2">
                  {dryResult.steps.map((st) => (
                    <div
                      key={st.stepIndex}
                      className="p-2.5 rounded bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800 flex flex-wrap items-center justify-between gap-2 text-xs"
                    >
                      <div className="font-mono">
                        <strong>#{st.stepIndex} {st.tool}</strong>{' '}
                        {st.targetPath ? `(${st.targetPath})` : ''} — {st.reason}
                      </div>
                      <span
                        className={`font-mono text-[11px] font-semibold ${
                          st.verdict === 'ready'
                            ? 'text-emerald-600 dark:text-emerald-400'
                            : 'text-amber-600 dark:text-amber-400'
                        }`}
                      >
                        {st.verdict.toUpperCase()}
                      </span>
                    </div>
                  ))}
                </div>
              </div>
            )}
          </div>
        )}

        {/* #4: Structured Scratchpad & Hypothesis Ledger */}
        {activeTab === 'hypothesis_ledger' && (
          <div className="space-y-4">
            <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
              <div>
                <label className="block text-[11px] font-medium text-slate-600 dark:text-slate-400 mb-1">
                  Tytuł hipotezy diagnostycznej
                </label>
                <input
                  type="text"
                  value={hypTitle}
                  onChange={(e) => setHypTitle(e.target.value)}
                  className="w-full px-3 py-1.5 text-xs rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-[#0B0F17]"
                />
              </div>
              <div>
                <label className="block text-[11px] font-medium text-slate-600 dark:text-slate-400 mb-1">
                  Zaobserwowany fakt (Observation)
                </label>
                <input
                  type="text"
                  value={hypObs}
                  onChange={(e) => setHypObs(e.target.value)}
                  className="w-full px-3 py-1.5 text-xs rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-[#0B0F17]"
                />
              </div>
              <div>
                <label className="block text-[11px] font-medium text-slate-600 dark:text-slate-400 mb-1">
                  Treść hipotezy do weryfikacji
                </label>
                <input
                  type="text"
                  value={hypStmt}
                  onChange={(e) => setHypStmt(e.target.value)}
                  className="w-full px-3 py-1.5 text-xs rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-[#0B0F17]"
                />
              </div>
              <div className="flex items-end gap-2">
                <div className="flex-1">
                  <label className="block text-[11px] font-medium text-slate-600 dark:text-slate-400 mb-1">
                    Status weryfikacji
                  </label>
                  <select
                    value={hypStatus}
                    onChange={(e) => setHypStatus(e.target.value as HypothesisStatus)}
                    className="w-full px-3 py-1.5 text-xs rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-[#0B0F17]"
                  >
                    <option value="untested">untested (Niesprawdzona)</option>
                    <option value="testing">testing (W trakcie badania)</option>
                    <option value="confirmed">confirmed (Potwierdzona dowodem)</option>
                    <option value="refuted">refuted (Obalona — zablokuj powtarzanie)</option>
                  </select>
                </div>
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => void handleProposeHypothesis()}
                  className="px-3.5 py-1.5 text-xs font-medium rounded-md bg-blue-600 hover:bg-blue-500 text-white cursor-pointer"
                >
                  Zapisz hipotezę
                </button>
              </div>
            </div>

            <div className="space-y-2">
              {(report?.hypotheses ?? []).map((h) => (
                <div
                  key={h.id}
                  className="p-3 rounded-md bg-slate-50 dark:bg-[#0B0F17] border border-slate-200 dark:border-slate-800 flex flex-wrap items-start justify-between gap-3 text-xs"
                >
                  <div className="space-y-1 max-w-3xl">
                    <div className="flex items-center gap-2">
                      <span className="font-mono text-[11px] text-slate-500">{h.id}</span>
                      <span aria-hidden="true">·</span>
                      <span className="font-semibold text-slate-900 dark:text-slate-100">{h.title}</span>
                      <span
                        className={`font-mono text-[11px] font-semibold ${
                          h.status === 'confirmed'
                            ? 'text-emerald-600 dark:text-emerald-400'
                            : h.status === 'refuted'
                              ? 'text-red-600 dark:text-red-400'
                              : 'text-amber-600 dark:text-amber-400'
                        }`}
                      >
                        [{h.status.toUpperCase()} · {h.confidencePct}%]
                      </span>
                    </div>
                    <p className="text-slate-600 dark:text-slate-400">
                      <strong>Obserwacja:</strong> {h.observation}
                    </p>
                    <p className="text-slate-700 dark:text-slate-300">
                      <strong>Hipoteza:</strong> {h.hypothesisStatement}
                    </p>
                  </div>
                  <div className="flex items-center gap-1.5">
                    <button
                      type="button"
                      onClick={() => void handleUpdateHypothesisStatus(h.id, 'confirmed')}
                      className="px-2 py-1 text-[11px] rounded border border-emerald-300 dark:border-emerald-800 text-emerald-700 dark:text-emerald-300 cursor-pointer"
                    >
                      Potwierdź
                    </button>
                    <button
                      type="button"
                      onClick={() => void handleUpdateHypothesisStatus(h.id, 'refuted')}
                      className="px-2 py-1 text-[11px] rounded border border-red-300 dark:border-red-800 text-red-700 dark:text-red-300 cursor-pointer"
                    >
                      Obal (Zablokuj pętlę)
                    </button>
                  </div>
                </div>
              ))}
            </div>
          </div>
        )}

        {/* #5: Token-Budgeted Context Packer */}
        {activeTab === 'budgeted_context_packer' && (
          <div className="space-y-4">
            <div className="flex flex-wrap items-end gap-3">
              <div className="flex-1 min-w-[240px]">
                <label className="block text-[11px] font-medium text-slate-600 dark:text-slate-400 mb-1">
                  Zapytanie kontekstowe (przeszukuje jednocześnie Vault, Cele, Skille i Pamięć)
                </label>
                <input
                  type="text"
                  value={packQuery}
                  onChange={(e) => setPackQuery(e.target.value)}
                  className="w-full px-3 py-1.5 text-xs rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-[#0B0F17]"
                />
              </div>
              <div className="w-44">
                <label className="block text-[11px] font-medium text-slate-600 dark:text-slate-400 mb-1">
                  Twardy limit tokenów
                </label>
                <input
                  type="number"
                  min={150}
                  max={8000}
                  value={packBudget}
                  onChange={(e) => setPackBudget(Number(e.target.value) || 900)}
                  className="w-full px-3 py-1.5 text-xs font-mono tabular-nums rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-[#0B0F17]"
                />
              </div>
              <button
                type="button"
                disabled={busy}
                onClick={() => void handleRunContextPack()}
                className="px-3.5 py-2 text-xs font-medium rounded-md bg-blue-600 hover:bg-blue-500 text-white cursor-pointer"
              >
                Złóż Budżetowany Pakiet Kontekstu
              </button>
            </div>

            {packResult && (
              <div className="p-4 rounded-md bg-slate-50 dark:bg-[#0B0F17] border border-slate-200 dark:border-slate-800 space-y-2.5 text-xs">
                <div className="flex flex-wrap items-center justify-between gap-2 font-mono tabular-nums">
                  <span>
                    Zapakowane fragmenty: <strong>{packResult.includedChunksCount}</strong> (pominięto ponad budżet: {packResult.omittedChunksCount})
                  </span>
                  <span className="text-emerald-600 dark:text-emerald-400 font-semibold">
                    Wykorzystanie budżetu: {packResult.totalTokensUsed} / {packResult.maxTokenBudget} tok ({packResult.budgetUtilizationPct}%)
                  </span>
                </div>
                <pre className="p-3 rounded bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800 whitespace-pre-wrap font-mono text-[11px] text-slate-700 dark:text-slate-300">
                  {packResult.compiledContextMarkdown}
                </pre>
              </div>
            )}
          </div>
        )}

        {/* #6: Anti-Hallucination Reference & Grounding Verifier */}
        {activeTab === 'anti_hallucination_grounding' && (
          <div className="space-y-4">
            <div>
              <label className="block text-[11px] font-medium text-slate-600 dark:text-slate-400 mb-1">
                Szkic planu lub odpowiedzi agenta do weryfikacji uziemienia (ścieżki plików i nazwy narzędzi MCP)
              </label>
              <textarea
                rows={3}
                value={groundDraft}
                onChange={(e) => setGroundDraft(e.target.value)}
                className="w-full px-3 py-1.5 text-xs font-mono rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-[#0B0F17]"
              />
            </div>
            <button
              type="button"
              disabled={busy}
              onClick={() => void handleRunVerifyGrounding()}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium rounded-md bg-blue-600 hover:bg-blue-500 text-white cursor-pointer"
            >
              <SearchCheck className="w-3.5 h-3.5" />
              Zweryfikuj Uziemienie i Wykryj Halucynacje
            </button>

            {groundResult && (
              <div className="p-4 rounded-md bg-slate-50 dark:bg-[#0B0F17] border border-slate-200 dark:border-slate-800 space-y-3 text-xs">
                <div className="flex flex-wrap items-center justify-between gap-2 font-mono tabular-nums">
                  <span>
                    Grounding Score: <strong>{groundResult.groundingScorePct}%</strong> ({groundResult.verifiedCount} prawdziwych · {groundResult.hallucinatedCount} halucynacji)
                  </span>
                  <span
                    className={
                      groundResult.isSafeToPublish
                        ? 'text-emerald-600 dark:text-emerald-400 font-semibold'
                        : 'text-red-600 dark:text-red-400 font-semibold'
                    }
                  >
                    {groundResult.isSafeToPublish ? '100% UZIEMIONE W REPOZYTORIUM' : 'WYKRYTO HALUCYNACJE REFERENCJI'}
                  </span>
                </div>
                <p className="text-slate-700 dark:text-slate-300">{groundResult.summary}</p>
                <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                  <div className="p-2.5 rounded bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800 space-y-1">
                    <span className="font-semibold text-emerald-600 dark:text-emerald-400 block">
                      Potwierdzone referencje ({groundResult.verifiedReferences.length})
                    </span>
                    {groundResult.verifiedReferences.map((r, i) => (
                      <div key={`ver-${i}`} className="font-mono text-[11px]">
                        ✓ [{r.refType}] {r.rawReference}
                      </div>
                    ))}
                  </div>
                  <div className="p-2.5 rounded bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800 space-y-1">
                    <span className="font-semibold text-red-600 dark:text-red-400 block">
                      Wykryte halucynacje i podpowiedzi ({groundResult.hallucinatedReferences.length})
                    </span>
                    {groundResult.hallucinatedReferences.map((r, i) => (
                      <div key={`hal-${i}`} className="font-mono text-[11px] text-red-600 dark:text-red-400">
                        ✕ [{r.refType}] &quot;{r.rawReference}&quot; → sugerowane: <strong>{r.closestValidSuggestion}</strong>
                      </div>
                    ))}
                  </div>
                </div>
              </div>
            )}
          </div>
        )}

        {/* #7: Adaptive Model Tier & Fallback Escalator */}
        {activeTab === 'adaptive_model_tier_router' && (
          <div className="space-y-4">
            <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
              <div>
                <label className="block text-[11px] font-medium text-slate-600 dark:text-slate-400 mb-1">
                  Prompt podzadania do klasyfikacji kosztowo-wydajnościowej
                </label>
                <input
                  type="text"
                  value={routePrompt}
                  onChange={(e) => setRoutePrompt(e.target.value)}
                  className="w-full px-3 py-1.5 text-xs rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-[#0B0F17]"
                />
              </div>
              <div className="flex flex-wrap items-end gap-4">
                <label className="inline-flex items-center gap-1.5 text-xs cursor-pointer">
                  <input
                    type="checkbox"
                    checked={routeSecurity}
                    onChange={(e) => setRouteSecurity(e.target.checked)}
                  />
                  <span>Wymaga głębokiego audytu architektury / bezpieczeństwa</span>
                </label>
                <label className="inline-flex items-center gap-1.5 text-xs cursor-pointer">
                  <input
                    type="checkbox"
                    checked={routeRateLimited}
                    onChange={(e) => setRouteRateLimited(e.target.checked)}
                  />
                  <span>Symuluj błąd 429 Rate Limit na głównym modelu (Failover)</span>
                </label>
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => void handleRunModelRoute()}
                  className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium rounded-md bg-blue-600 hover:bg-blue-500 text-white cursor-pointer"
                >
                  <Cpu className="w-3.5 h-3.5" />
                  Dobierz Tier Modelu
                </button>
              </div>
            </div>

            {routeResult && (
              <div className="p-4 rounded-md bg-slate-50 dark:bg-[#0B0F17] border border-slate-200 dark:border-slate-800 space-y-2 text-xs font-mono tabular-nums">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span>
                    Klasyfikacja: <strong>{routeResult.complexityClassification}</strong> → Tier:{' '}
                    <strong className="text-blue-600 dark:text-blue-400">{routeResult.recommendedTier}</strong>
                  </span>
                  <span className="text-emerald-600 dark:text-emerald-400 font-semibold">
                    Oszczędność kosztu: −{routeResult.costSavingsPct}% (${routeResult.estimatedCostUsd} vs frontier ${routeResult.baselineFrontierCostUsd})
                  </span>
                </div>
                <p className="font-sans text-slate-700 dark:text-slate-300">
                  Wybrany model: <strong className="font-mono">{routeResult.primaryModel}</strong> (Failover:{' '}
                  <code className="font-mono">{routeResult.failoverModel}</code>) — {routeResult.rationale}
                </p>
              </div>
            )}
          </div>
        )}

        {/* #8: Malformed Tool-Arg & JSON Output Auto-Repair */}
        {activeTab === 'malformed_json_auto_repair' && (
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
            <div className="space-y-3">
              <label className="block text-[11px] font-medium text-slate-600 dark:text-slate-400">
                Uszkodzony payload JSON z odpowiedzi LLM (otoczki Markdown, komentarze //, brak cudzysłowów, wiszący przecinek, stringi liczbowe)
              </label>
              <textarea
                rows={6}
                value={jsonRawInput}
                onChange={(e) => setJsonRawInput(e.target.value)}
                className="w-full px-3 py-1.5 text-xs font-mono rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-[#0B0F17]"
              />
              <button
                type="button"
                disabled={busy}
                onClick={() => void handleRunJsonRepair()}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium rounded-md bg-blue-600 hover:bg-blue-500 text-white cursor-pointer"
              >
                <Wrench className="w-3.5 h-3.5" />
                Napraw Payload JSON w 0 ms
              </button>
            </div>

            {jsonRepairResult && (
              <div className="p-4 rounded-md bg-slate-50 dark:bg-[#0B0F17] border border-slate-200 dark:border-slate-800 space-y-2 text-xs font-mono">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="text-emerald-600 dark:text-emerald-400 font-semibold">
                    Poprawny po naprawie: {jsonRepairResult.isValidAfterRepair ? 'TAK (100%)' : 'NIE'}
                  </span>
                  <span className="text-slate-500">
                    Zastosowane reguły ({jsonRepairResult.repairsApplied.length}): {jsonRepairResult.repairsApplied.join(', ')}
                  </span>
                </div>
                <pre className="p-3 rounded bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800 whitespace-pre-wrap text-[11px] text-emerald-700 dark:text-emerald-300">
                  {jsonRepairResult.repairedJsonString}
                </pre>
              </div>
            )}
          </div>
        )}

        {/* #9: Resumable Sub-Goal Checkpoint & Cursor Queue */}
        {activeTab === 'resumable_checkpoint_cursor' && (
          <div className="space-y-4">
            <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
              <div>
                <label className="block text-[11px] font-medium text-slate-600 dark:text-slate-400 mb-1">
                  Tytuł kolejki wsadowej z kursorem wznowienia
                </label>
                <input
                  type="text"
                  value={ckptTitle}
                  onChange={(e) => setCkptTitle(e.target.value)}
                  className="w-full px-3 py-1.5 text-xs rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-[#0B0F17]"
                />
              </div>
              <div>
                <label className="block text-[11px] font-medium text-slate-600 dark:text-slate-400 mb-1">
                  Lista elementów do przetworzenia (oddzielona przecinkami)
                </label>
                <input
                  type="text"
                  value={ckptItemsRaw}
                  onChange={(e) => setCkptItemsRaw(e.target.value)}
                  className="w-full px-3 py-1.5 text-xs font-mono rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-[#0B0F17]"
                />
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                disabled={busy}
                onClick={() => void handleCheckpointAction('create')}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium rounded-md bg-blue-600 hover:bg-blue-500 text-white cursor-pointer"
              >
                <ListChecks className="w-3.5 h-3.5" />
                Utwórz nową kolejkę Checkpoint Cursor
              </button>
              <button
                type="button"
                disabled={busy}
                onClick={() => void handleCheckpointAction('advance', report?.checkpointQueues[0]?.queueId)}
                className="px-3.5 py-2 text-xs font-medium rounded-md border border-slate-300 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
              >
                Przesuń kursor o +1 element (Advance Cursor)
              </button>
            </div>

            <div className="space-y-3">
              {(report?.checkpointQueues ?? []).map((q) => (
                <div
                  key={q.queueId}
                  className="p-3.5 rounded-md bg-slate-50 dark:bg-[#0B0F17] border border-slate-200 dark:border-slate-800 space-y-2 text-xs"
                >
                  <div className="flex flex-wrap items-center justify-between gap-2 font-mono tabular-nums">
                    <span>
                      <strong>{q.title}</strong> ({q.queueId})
                    </span>
                    <span className="text-emerald-600 dark:text-emerald-400 font-semibold">
                      Postęp: {q.completedCount}/{q.totalItems} ({q.progressPct}%) · Następny przy wznowieniu:{' '}
                      {q.nextPendingItem ?? 'UKOŃCZONO'}
                    </span>
                  </div>
                  <div className="flex flex-wrap gap-1.5 font-mono text-[11px]">
                    {q.items.map((it) => (
                      <span
                        key={`${q.queueId}-${it.index}`}
                        className={`px-2 py-0.5 rounded border ${
                          it.status === 'completed'
                            ? 'bg-emerald-500/10 border-emerald-500/40 text-emerald-700 dark:text-emerald-300'
                            : 'bg-white dark:bg-[#111827] border-slate-300 dark:border-slate-700 text-slate-600 dark:text-slate-400'
                        }`}
                      >
                        #{it.index + 1} {it.item} [{it.status}]
                      </span>
                    ))}
                  </div>
                </div>
              ))}
            </div>
          </div>
        )}

        {/* #10: Idempotency Guard & Side-Effect Deduplicator */}
        {activeTab === 'idempotency_side_effect_guard' && (
          <div className="space-y-4">
            <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
              <div>
                <label className="block text-[11px] font-medium text-slate-600 dark:text-slate-400 mb-1">
                  Klucz idempotentności operacji (Idempotency Key)
                </label>
                <input
                  type="text"
                  value={idemKey}
                  onChange={(e) => setIdemKey(e.target.value)}
                  className="w-full px-3 py-1.5 text-xs font-mono rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-[#0B0F17]"
                />
              </div>
              <div>
                <label className="block text-[11px] font-medium text-slate-600 dark:text-slate-400 mb-1">
                  Chronione narzędzie ze skutkiem ubocznym
                </label>
                <input
                  type="text"
                  value={idemTool}
                  onChange={(e) => setIdemTool(e.target.value)}
                  className="w-full px-3 py-1.5 text-xs font-mono rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-[#0B0F17]"
                />
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                disabled={busy}
                onClick={() => void handleIdempotencyCheck('check_or_lock')}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium rounded-md bg-blue-600 hover:bg-blue-500 text-white cursor-pointer"
              >
                <GitCompare className="w-3.5 h-3.5" />
                Sprawdź / Zablokuj Duplikat (check_or_lock)
              </button>
              <button
                type="button"
                disabled={busy}
                onClick={() => void handleIdempotencyCheck('commit')}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium rounded-md border border-slate-300 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
              >
                <CheckCircle2 className="w-3.5 h-3.5" />
                Zatwierdź Kanoniczny Wynik (commit)
              </button>
            </div>

            {idemResult && (
              <div className="p-4 rounded-md bg-slate-50 dark:bg-[#0B0F17] border border-slate-200 dark:border-slate-800 space-y-2 text-xs font-mono tabular-nums">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span>
                    Klucz: <strong>{idemResult.idempotencyKey}</strong> · SHA-256: {idemResult.argsSha256.slice(0, 16)}…
                  </span>
                  <span
                    className={
                      idemResult.deduplicatedReplay
                        ? 'text-emerald-600 dark:text-emerald-400 font-semibold'
                        : 'text-blue-600 dark:text-blue-400 font-semibold'
                    }
                  >
                    {idemResult.deduplicatedReplay
                      ? `ZABLOKOWANO DUPLIKAT (Replay #${idemResult.deduplicatedHits})`
                      : 'PIERWSZE WYKONANIE / COMMIT'}
                  </span>
                </div>
                <p className="font-sans text-slate-700 dark:text-slate-300">{idemResult.message}</p>
              </div>
            )}
          </div>
        )}
      </div>

      <AgentEfficiencyAuditExportModal
        isOpen={exportModalOpen}
        initialFormat={exportModalFormat}
        onClose={() => setExportModalOpen(false)}
      />
    </div>
  )
}
