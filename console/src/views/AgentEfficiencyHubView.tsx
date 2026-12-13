import {
  CheckCircle2,
  Cpu,
  FileCode2,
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

import { apiRequest } from '../lib/api'
import type {
  AdaptiveModelRouteDecision,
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
      <div className="bg-surface border border-line rounded-lg p-6 text-xs text-muted-ink">
        Ładowanie Audytu i 10 Filarów Efektywności Agentów AI…
      </div>
    )
  }

  const summary = report?.summary
  const pillars = report?.auditPillars ?? []
  const activePillarMeta = pillars.find((p) => p.id === activeTab) ?? pillars[0] ?? null

  return (
    <div className="space-y-5">
      {/* Top Header & KPI Summary */}
      <div className="bg-surface border border-line rounded-lg p-5 space-y-4">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div className="space-y-1">
            <div className="flex items-center gap-2">
              <Sparkles className="w-4 h-4 text-accent" />
              <h2 className="text-base font-semibold text-ink">
                Audyt i 10 Nowych Filarów Efektywności Agentów AI (Agent Efficiency & Autonomy Hub)
              </h2>
            </div>
            <p className="text-xs text-ink max-w-4xl">
              Kompleksowy audyt wąskich gardeł, na których agenci AI najczęściej tracą tokeny, czas lub ulegają awariom, połączony z 10 wdrożonymi end-to-end mechanizmami wykonawczymi MCP (`agent_efficiency_*`) i REST API (`/api/agent-efficiency/*`).
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => onNavigate('dojo')}
              className="px-3 py-1.5 text-xs font-medium rounded-md border border-line hover:bg-raised cursor-pointer"
            >
              Poligon i Porównanie A/B
            </button>
            <button
              type="button"
              disabled={loading || busy}
              onClick={() => void loadHubReport()}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-md bg-accent hover:bg-accent text-on-accent cursor-pointer"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
              Odśwież telemetrię audytu
            </button>
          </div>
        </div>

        {/* High-density KPI Strip */}
        {summary && (
          <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-3 pt-3 border-t border-line">
            <div className="p-3 rounded-md bg-raised border border-line">
              <span className="text-[11px] text-muted-ink block">Wdrożone Filary Efektywności</span>
              <span className="text-sm font-mono tabular-nums font-semibold text-ok">
                {summary.totalPillarsActive} / 10 AKTYWNYCH
              </span>
              <span className="block text-[10px] font-mono tabular-nums text-muted-ink">
                {summary.totalEfficiencyInvocations} wywołań łącznie
              </span>
            </div>

            <div className="p-3 rounded-md bg-raised border border-line">
              <span className="text-[11px] text-muted-ink block">Zaoszczędzone tokeny kontekstu</span>
              <span className="text-sm font-mono tabular-nums font-semibold text-ink">
                {summary.totalTokensSavedByHub.toLocaleString('pl-PL')} tok
              </span>
              <span className="block text-[10px] font-mono tabular-nums text-muted-ink">
                Szkielety symboli + Pakowacz + Fuzzy Patch
              </span>
            </div>

            <div className="p-3 rounded-md bg-raised border border-line">
              <span className="text-[11px] text-muted-ink block">Uniknięte błędy i pętle agentów</span>
              <span className="text-sm font-mono tabular-nums font-semibold text-accent">
                {summary.totalPreventedAgentFailures} awarii
              </span>
              <span className="block text-[10px] font-mono tabular-nums text-muted-ink">
                Dry-Run + Auto-Repair JSON + Grounding
              </span>
            </div>

            <div className="p-3 rounded-md bg-raised border border-line">
              <span className="text-[11px] text-muted-ink block">Rejestr Hipotez (Dead-Ends)</span>
              <span className="text-sm font-mono tabular-nums font-semibold text-ink">
                {summary.confirmedHypothesesCount} potw. · {summary.refutedDeadEndsBlocked} obalonych
              </span>
              <span className="block text-[10px] font-mono tabular-nums text-muted-ink">
                Blokada powtarzania ślepych uliczek
              </span>
            </div>

            <div className="p-3 rounded-md bg-raised border border-line">
              <span className="text-[11px] text-muted-ink block">Uziemienie Referencji (Grounding)</span>
              <span className="text-sm font-mono tabular-nums font-semibold text-ok">
                {summary.averageGroundingScorePct}% prawdy
              </span>
              <span className="block text-[10px] font-mono tabular-nums text-muted-ink">
                Weryfikacja ścieżek i narzędzi MCP
              </span>
            </div>

            <div className="p-3 rounded-md bg-raised border border-line">
              <span className="text-[11px] text-muted-ink block">Deduplikacja Idempotentna</span>
              <span className="text-sm font-mono tabular-nums font-semibold text-ink">
                {summary.idempotencyDeduplicatedReplays} powtórzeń
              </span>
              <span className="block text-[10px] font-mono tabular-nums text-muted-ink">
                {summary.activeCheckpointQueuesCount} aktywne kursory wznowień
              </span>
            </div>
          </div>
        )}
      </div>

      {error && (
        <div role="alert" className="p-3.5 rounded-lg bg-danger-soft border border-danger-soft text-xs text-danger flex items-center justify-between gap-4">
          <span>{error}</span>
          <button type="button" onClick={() => setError(null)} className="underline shrink-0 cursor-pointer">
            Ukryj
          </button>
        </div>
      )}

      {actionMessage && (
        <div className="p-3.5 rounded-lg bg-ok-soft border border-ok-soft text-xs text-ok flex items-center justify-between gap-4">
          <span>{actionMessage}</span>
          <button type="button" onClick={() => setActionMessage(null)} className="underline shrink-0 cursor-pointer">
            Ukryj
          </button>
        </div>
      )}

      {/* Executive Audit Matrix of the 10 Implemented Agent Efficiency Capabilities */}
      <div className="bg-surface border border-line rounded-lg overflow-hidden">
        <div className="p-4 border-b border-line flex flex-wrap items-center justify-between gap-2">
          <div>
            <h3 className="text-sm font-semibold text-ink">
              Macierz Audytu: Czego potrzebują agenci AI do efektywnej pracy (10 Wdrożonych Mechanizmów)
            </h3>
            <p className="text-xs text-ink">
              Kliknij wybrany wiersz lub przycisk „Otwórz silnik”, aby przetestować mechanizm na żywo w interaktywnym stanowisku poniżej.
            </p>
          </div>
          <span className="text-xs font-mono tabular-nums text-muted-ink">
            10 narzędzi MCP + 10 endpointów REST API
          </span>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse text-xs">
            <thead>
              <tr className="border-b border-line bg-raised text-[11px] font-semibold text-muted-ink">
                <th className="py-2.5 px-3 font-mono">#</th>
                <th className="py-2.5 px-3">Filar Efektywności i Narzędzie MCP</th>
                <th className="py-2.5 px-3">Zidentyfikowana Bariera Pracy Agenta (Audyt)</th>
                <th className="py-2.5 px-3">Wdrożony Mechanizm i Efekt</th>
                <th className="py-2.5 px-3 text-right font-mono">Oszczędność / Uniknięte Błędy</th>
                <th className="py-2.5 px-3 text-right">Akcja</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-line">
              {pillars.map((p) => {
                const isSelected = activeTab === p.id
                return (
                  <tr
                    key={p.id}
                    onClick={() => setActiveTab(p.id)}
                    className={`cursor-pointer transition-colors ${
                      isSelected
                        ? 'bg-accent-soft/70'
                        : 'hover:bg-raised/80'
                    }`}
                  >
                    <td className="py-2.5 px-3 font-mono tabular-nums font-semibold text-muted-ink">
                      #{p.pillarNumber}
                    </td>
                    <td className="py-2.5 px-3">
                      <p className="font-semibold text-ink">{p.title}</p>
                      <p className="text-[11px] font-mono text-accent">
                        {p.mcpToolName} · {p.apiEndpoint}
                      </p>
                    </td>
                    <td className="py-2.5 px-3 text-ink max-w-xs">
                      {p.agentPainPoint}
                    </td>
                    <td className="py-2.5 px-3 text-ink max-w-xs">
                      <p>{p.implementedMechanism}</p>
                      <p className="text-[11px] text-ok font-medium mt-0.5">
                        → {p.measurableImpact}
                      </p>
                    </td>
                    <td className="py-2.5 px-3 text-right font-mono tabular-nums">
                      <span className="block font-semibold text-ink">
                        {p.tokensSavedTotal.toLocaleString('pl-PL')} tok
                      </span>
                      <span className="text-[11px] text-ok">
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
                            ? 'bg-accent text-on-accent border-accent'
                            : 'bg-surface border-line text-ink'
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
      <div className="bg-surface border border-line rounded-lg p-5 space-y-4">
        {/* Quick Pillar Selector Pills */}
        <div className="flex flex-wrap items-center gap-1.5 pb-3 border-b border-line">
          {pillars.map((p) => (
            <button
              key={`tab-${p.id}`}
              type="button"
              onClick={() => setActiveTab(p.id)}
              className={`px-2.5 py-1.5 text-xs font-medium rounded-md border transition-colors cursor-pointer ${
                activeTab === p.id
                  ? 'bg-raised text-on-accent border-line-strong'
                  : 'bg-raised border-line text-ink hover:text-ink'
              }`}
            >
              <span className="font-mono tabular-nums mr-1">#{p.pillarNumber}</span>
              {p.mcpToolName.replace('agent_efficiency_', '')}
            </button>
          ))}
        </div>

        {activePillarMeta && (
          <div className="p-3.5 rounded-md bg-raised border border-line flex flex-wrap items-center justify-between gap-3">
            <div className="space-y-0.5">
              <div className="flex items-center gap-2 text-xs">
                <span className="font-mono font-semibold text-accent">
                  FILAR #{activePillarMeta.pillarNumber}
                </span>
                <span aria-hidden="true">·</span>
                <span className="font-semibold text-ink">
                  {activePillarMeta.title}
                </span>
              </div>
              <p className="text-xs text-ink">
                Narzędzie MCP: <code className="font-mono">{activePillarMeta.mcpToolName}</code> · Endpoint:{' '}
                <code className="font-mono">{activePillarMeta.apiEndpoint}</code>
              </p>
            </div>
            <div className="text-xs font-mono tabular-nums text-muted-ink">
              Wywołania: <strong>{activePillarMeta.usageCount}</strong> · Zaoszczędzone:{' '}
              <strong className="text-ok">
                {activePillarMeta.tokensSavedTotal.toLocaleString('pl-PL')} tok
              </strong>
            </div>
          </div>
        )}

        {/* #1: Fuzzy AST/Line Patch Anchor */}
        {activeTab === 'fuzzy_ast_patch' && (
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
            <div className="space-y-3">
              <h4 className="text-xs font-semibold text-ink flex items-center gap-1.5">
                <FileCode2 className="w-3.5 h-3.5 text-accent" />
                Testuj Rozmyte Łatanie Kodu z Auto-Naprawą Wcięć
              </h4>
              <div>
                <label className="block text-[11px] font-medium text-ink mb-1">
                  Ścieżka docelowa
                </label>
                <input
                  type="text"
                  value={fpPath}
                  onChange={(e) => setFpPath(e.target.value)}
                  className="w-full px-3 py-1.5 text-xs font-mono rounded border border-line bg-surface"
                />
              </div>
              <div>
                <label className="block text-[11px] font-medium text-ink mb-1">
                  Zawartość pliku (z głębokimi wcięciami 6 spacji)
                </label>
                <textarea
                  rows={4}
                  value={fpSource}
                  onChange={(e) => setFpSource(e.target.value)}
                  className="w-full px-3 py-1.5 text-xs font-mono rounded border border-line bg-surface"
                />
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-[11px] font-medium text-ink mb-1">
                    Szukany blok (bez wcięć — dryf whitespace)
                  </label>
                  <textarea
                    rows={3}
                    value={fpTarget}
                    onChange={(e) => setFpTarget(e.target.value)}
                    className="w-full px-3 py-1.5 text-xs font-mono rounded border border-line bg-surface"
                  />
                </div>
                <div>
                  <label className="block text-[11px] font-medium text-ink mb-1">
                    Nowy blok zastępujący
                  </label>
                  <textarea
                    rows={3}
                    value={fpReplacement}
                    onChange={(e) => setFpReplacement(e.target.value)}
                    className="w-full px-3 py-1.5 text-xs font-mono rounded border border-line bg-surface"
                  />
                </div>
              </div>
              <button
                type="button"
                disabled={busy}
                onClick={() => void handleRunFuzzyPatch()}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium rounded-md bg-accent hover:bg-accent text-on-accent cursor-pointer"
              >
                <Play className="w-3.5 h-3.5" />
                Dopasuj i uzdrów wcięcia (Fuzzy Patch)
              </button>
            </div>

            {fpResult && (
              <div className="p-4 rounded-md bg-raised border border-line space-y-2.5 text-xs font-mono">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="font-semibold text-ok">
                    Strategia: {fpResult.matchStrategy} ({fpResult.matchConfidencePct}% ufności)
                  </span>
                  <span className="tabular-nums text-muted-ink">
                    Linie: L{fpResult.matchedStartLine}–L{fpResult.matchedEndLine} · Wcięcia uzdrowione:{' '}
                    {fpResult.indentationHealed ? 'TAK' : 'NIE'}
                  </span>
                </div>
                <pre tabIndex={0} className="p-2.5 rounded bg-surface border border-line whitespace-pre-wrap text-[11px] text-ink">
                  {fpResult.diffPreview}
                </pre>
                <div>
                  <span className="text-[11px] text-muted-ink block mb-1">Wynikowy kod po wyrównaniu wcięć:</span>
                  <pre tabIndex={0} className="p-2.5 rounded bg-surface border border-line whitespace-pre-wrap text-[11px] text-ok">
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
                <label className="block text-[11px] font-medium text-ink mb-1">
                  Wybierz lub wpisz ścieżkę pliku z repozytorium do ekstrakcji szkieletu symboli
                </label>
                <div className="flex gap-2">
                  <input
                    type="text"
                    value={skelPath}
                    onChange={(e) => setSkelPath(e.target.value)}
                    className="flex-1 px-3 py-1.5 text-xs font-mono rounded border border-line bg-surface"
                  />
                  {['src/types.ts', 'server.ts', 'agent-env-mcp-server/src/runtime.ts'].map((preset) => (
                    <button
                      key={preset}
                      type="button"
                      onClick={() => setSkelPath(preset)}
                      className="px-2.5 py-1.5 text-xs font-mono rounded border border-line hover:bg-raised cursor-pointer"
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
                className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium rounded-md bg-accent hover:bg-accent text-on-accent cursor-pointer"
              >
                <Layers className="w-3.5 h-3.5" />
                Wyodrębnij Szkielet Symboli
              </button>
            </div>

            {skelResult && (
              <div className="p-4 rounded-md bg-raised border border-line space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-2 text-xs font-mono tabular-nums">
                  <span>
                    Plik: <strong>{skelResult.path}</strong> ({skelResult.totalLines} linii · {skelResult.symbolsCount} symboli)
                  </span>
                  <span className="text-ok font-semibold">
                    Redukcja tokenów: −{skelResult.compressionRatioPct}% ({skelResult.originalEstimatedTokens.toLocaleString('pl-PL')} tok → {skelResult.skeletonEstimatedTokens.toLocaleString('pl-PL')} tok)
                  </span>
                </div>
                <pre tabIndex={0} className="p-3 rounded bg-surface border border-line max-h-64 overflow-y-auto font-mono text-[11px] text-ink whitespace-pre-wrap">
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
                <label className="block text-[11px] font-medium text-ink mb-1">
                  Tożsamość agenta
                </label>
                <input
                  type="text"
                  value={dryAgentId}
                  onChange={(e) => setDryAgentId(e.target.value)}
                  className="w-full px-3 py-1.5 text-xs font-mono rounded border border-line bg-surface"
                />
              </div>
              <div>
                <label className="block text-[11px] font-medium text-ink mb-1">
                  Krok #1 (fs_read — ścieżka istniejąca)
                </label>
                <input
                  type="text"
                  value={dryPath1}
                  onChange={(e) => setDryPath1(e.target.value)}
                  className="w-full px-3 py-1.5 text-xs font-mono rounded border border-line bg-surface"
                />
              </div>
              <div>
                <label className="block text-[11px] font-medium text-ink mb-1">
                  Krok #2 (fs_edit — test detekcji ENOENT / Lease)
                </label>
                <input
                  type="text"
                  value={dryPath2}
                  onChange={(e) => setDryPath2(e.target.value)}
                  className="w-full px-3 py-1.5 text-xs font-mono rounded border border-line bg-surface"
                />
              </div>
            </div>
            <button
              type="button"
              disabled={busy}
              onClick={() => void handleRunDryRun()}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium rounded-md bg-accent hover:bg-accent text-on-accent cursor-pointer"
            >
              <ShieldCheck className="w-3.5 h-3.5" />
              Symuluj Plan Kroków (Dry-Run bez skutków ubocznych)
            </button>

            {dryResult && (
              <div className="p-4 rounded-md bg-raised border border-line space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-2 text-xs font-mono tabular-nums">
                  <span>
                    Wynik gotowości planu: <strong>{dryResult.readinessScorePct}%</strong> ({dryResult.readyStepsCount}/{dryResult.totalSteps} kroków gotowych)
                  </span>
                  <span
                    className={
                      dryResult.canProceedWithoutBlocker
                        ? 'text-ok font-semibold'
                        : 'text-warn font-semibold'
                    }
                  >
                    {dryResult.canProceedWithoutBlocker ? 'BRAK BLOKAD KRYTYCZNYCH' : `WYKRYTO BLOKADY (Brakujące pliki: ${dryResult.missingPathsCount})`}
                  </span>
                </div>
                <p className="text-xs text-ink">{dryResult.remediationAdvice}</p>
                <div className="space-y-2">
                  {dryResult.steps.map((st) => (
                    <div
                      key={st.stepIndex}
                      className="p-2.5 rounded bg-surface border border-line flex flex-wrap items-center justify-between gap-2 text-xs"
                    >
                      <div className="font-mono">
                        <strong>#{st.stepIndex} {st.tool}</strong>{' '}
                        {st.targetPath ? `(${st.targetPath})` : ''} — {st.reason}
                      </div>
                      <span
                        className={`font-mono text-[11px] font-semibold ${
                          st.verdict === 'ready'
                            ? 'text-ok'
                            : 'text-warn'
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
                <label className="block text-[11px] font-medium text-ink mb-1">
                  Tytuł hipotezy diagnostycznej
                </label>
                <input
                  type="text"
                  value={hypTitle}
                  onChange={(e) => setHypTitle(e.target.value)}
                  className="w-full px-3 py-1.5 text-xs rounded border border-line bg-surface"
                />
              </div>
              <div>
                <label className="block text-[11px] font-medium text-ink mb-1">
                  Zaobserwowany fakt (Observation)
                </label>
                <input
                  type="text"
                  value={hypObs}
                  onChange={(e) => setHypObs(e.target.value)}
                  className="w-full px-3 py-1.5 text-xs rounded border border-line bg-surface"
                />
              </div>
              <div>
                <label className="block text-[11px] font-medium text-ink mb-1">
                  Treść hipotezy do weryfikacji
                </label>
                <input
                  type="text"
                  value={hypStmt}
                  onChange={(e) => setHypStmt(e.target.value)}
                  className="w-full px-3 py-1.5 text-xs rounded border border-line bg-surface"
                />
              </div>
              <div className="flex items-end gap-2">
                <div className="flex-1">
                  <label className="block text-[11px] font-medium text-ink mb-1">
                    Status weryfikacji
                  </label>
                  <select
                    value={hypStatus}
                    onChange={(e) => setHypStatus(e.target.value as HypothesisStatus)}
                    className="w-full px-3 py-1.5 text-xs rounded border border-line bg-surface"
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
                  className="px-3.5 py-1.5 text-xs font-medium rounded-md bg-accent hover:bg-accent text-on-accent cursor-pointer"
                >
                  Zapisz hipotezę
                </button>
              </div>
            </div>

            <div className="space-y-2">
              {(report?.hypotheses ?? []).map((h) => (
                <div
                  key={h.id}
                  className="p-3 rounded-md bg-raised border border-line flex flex-wrap items-start justify-between gap-3 text-xs"
                >
                  <div className="space-y-1 max-w-3xl">
                    <div className="flex items-center gap-2">
                      <span className="font-mono text-[11px] text-muted-ink">{h.id}</span>
                      <span aria-hidden="true">·</span>
                      <span className="font-semibold text-ink">{h.title}</span>
                      <span
                        className={`font-mono text-[11px] font-semibold ${
                          h.status === 'confirmed'
                            ? 'text-ok'
                            : h.status === 'refuted'
                              ? 'text-danger'
                              : 'text-warn'
                        }`}
                      >
                        [{h.status.toUpperCase()} · {h.confidencePct}%]
                      </span>
                    </div>
                    <p className="text-ink">
                      <strong>Obserwacja:</strong> {h.observation}
                    </p>
                    <p className="text-ink">
                      <strong>Hipoteza:</strong> {h.hypothesisStatement}
                    </p>
                  </div>
                  <div className="flex items-center gap-1.5">
                    <button
                      type="button"
                      onClick={() => void handleUpdateHypothesisStatus(h.id, 'confirmed')}
                      className="px-2 py-1 text-[11px] rounded border border-ok text-ok cursor-pointer"
                    >
                      Potwierdź
                    </button>
                    <button
                      type="button"
                      onClick={() => void handleUpdateHypothesisStatus(h.id, 'refuted')}
                      className="px-2 py-1 text-[11px] rounded border border-danger text-danger cursor-pointer"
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
                <label className="block text-[11px] font-medium text-ink mb-1">
                  Zapytanie kontekstowe (przeszukuje jednocześnie Vault, Cele, Skille i Pamięć)
                </label>
                <input
                  type="text"
                  value={packQuery}
                  onChange={(e) => setPackQuery(e.target.value)}
                  className="w-full px-3 py-1.5 text-xs rounded border border-line bg-surface"
                />
              </div>
              <div className="w-44">
                <label className="block text-[11px] font-medium text-ink mb-1">
                  Twardy limit tokenów
                </label>
                <input
                  type="number"
                  min={150}
                  max={8000}
                  value={packBudget}
                  onChange={(e) => setPackBudget(Number(e.target.value) || 900)}
                  className="w-full px-3 py-1.5 text-xs font-mono tabular-nums rounded border border-line bg-surface"
                />
              </div>
              <button
                type="button"
                disabled={busy}
                onClick={() => void handleRunContextPack()}
                className="px-3.5 py-2 text-xs font-medium rounded-md bg-accent hover:bg-accent text-on-accent cursor-pointer"
              >
                Złóż Budżetowany Pakiet Kontekstu
              </button>
            </div>

            {packResult && (
              <div className="p-4 rounded-md bg-raised border border-line space-y-2.5 text-xs">
                <div className="flex flex-wrap items-center justify-between gap-2 font-mono tabular-nums">
                  <span>
                    Zapakowane fragmenty: <strong>{packResult.includedChunksCount}</strong> (pominięto ponad budżet: {packResult.omittedChunksCount})
                  </span>
                  <span className="text-ok font-semibold">
                    Wykorzystanie budżetu: {packResult.totalTokensUsed} / {packResult.maxTokenBudget} tok ({packResult.budgetUtilizationPct}%)
                  </span>
                </div>
                <pre tabIndex={0} className="p-3 rounded bg-surface border border-line whitespace-pre-wrap font-mono text-[11px] text-ink">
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
              <label className="block text-[11px] font-medium text-ink mb-1">
                Szkic planu lub odpowiedzi agenta do weryfikacji uziemienia (ścieżki plików i nazwy narzędzi MCP)
              </label>
              <textarea
                rows={3}
                value={groundDraft}
                onChange={(e) => setGroundDraft(e.target.value)}
                className="w-full px-3 py-1.5 text-xs font-mono rounded border border-line bg-surface"
              />
            </div>
            <button
              type="button"
              disabled={busy}
              onClick={() => void handleRunVerifyGrounding()}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium rounded-md bg-accent hover:bg-accent text-on-accent cursor-pointer"
            >
              <SearchCheck className="w-3.5 h-3.5" />
              Zweryfikuj Uziemienie i Wykryj Halucynacje
            </button>

            {groundResult && (
              <div className="p-4 rounded-md bg-raised border border-line space-y-3 text-xs">
                <div className="flex flex-wrap items-center justify-between gap-2 font-mono tabular-nums">
                  <span>
                    Grounding Score: <strong>{groundResult.groundingScorePct}%</strong> ({groundResult.verifiedCount} prawdziwych · {groundResult.hallucinatedCount} halucynacji)
                  </span>
                  <span
                    className={
                      groundResult.isSafeToPublish
                        ? 'text-ok font-semibold'
                        : 'text-danger font-semibold'
                    }
                  >
                    {groundResult.isSafeToPublish ? '100% UZIEMIONE W REPOZYTORIUM' : 'WYKRYTO HALUCYNACJE REFERENCJI'}
                  </span>
                </div>
                <p className="text-ink">{groundResult.summary}</p>
                <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                  <div className="p-2.5 rounded bg-surface border border-line space-y-1">
                    <span className="font-semibold text-ok block">
                      Potwierdzone referencje ({groundResult.verifiedReferences.length})
                    </span>
                    {groundResult.verifiedReferences.map((r, i) => (
                      <div key={`ver-${i}`} className="font-mono text-[11px]">
                        ✓ [{r.refType}] {r.rawReference}
                      </div>
                    ))}
                  </div>
                  <div className="p-2.5 rounded bg-surface border border-line space-y-1">
                    <span className="font-semibold text-danger block">
                      Wykryte halucynacje i podpowiedzi ({groundResult.hallucinatedReferences.length})
                    </span>
                    {groundResult.hallucinatedReferences.map((r, i) => (
                      <div key={`hal-${i}`} className="font-mono text-[11px] text-danger">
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
                <label className="block text-[11px] font-medium text-ink mb-1">
                  Prompt podzadania do klasyfikacji kosztowo-wydajnościowej
                </label>
                <input
                  type="text"
                  value={routePrompt}
                  onChange={(e) => setRoutePrompt(e.target.value)}
                  className="w-full px-3 py-1.5 text-xs rounded border border-line bg-surface"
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
                  className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium rounded-md bg-accent hover:bg-accent text-on-accent cursor-pointer"
                >
                  <Cpu className="w-3.5 h-3.5" />
                  Dobierz Tier Modelu
                </button>
              </div>
            </div>

            {routeResult && (
              <div className="p-4 rounded-md bg-raised border border-line space-y-2 text-xs font-mono tabular-nums">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span>
                    Klasyfikacja: <strong>{routeResult.complexityClassification}</strong> → Tier:{' '}
                    <strong className="text-accent">{routeResult.recommendedTier}</strong>
                  </span>
                  <span className="text-ok font-semibold">
                    Oszczędność kosztu: −{routeResult.costSavingsPct}% (${routeResult.estimatedCostUsd} vs frontier ${routeResult.baselineFrontierCostUsd})
                  </span>
                </div>
                <p className="font-sans text-ink">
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
              <label className="block text-[11px] font-medium text-ink">
                Uszkodzony payload JSON z odpowiedzi LLM (otoczki Markdown, komentarze //, brak cudzysłowów, wiszący przecinek, stringi liczbowe)
              </label>
              <textarea
                rows={6}
                value={jsonRawInput}
                onChange={(e) => setJsonRawInput(e.target.value)}
                className="w-full px-3 py-1.5 text-xs font-mono rounded border border-line bg-surface"
              />
              <button
                type="button"
                disabled={busy}
                onClick={() => void handleRunJsonRepair()}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium rounded-md bg-accent hover:bg-accent text-on-accent cursor-pointer"
              >
                <Wrench className="w-3.5 h-3.5" />
                Napraw Payload JSON w 0 ms
              </button>
            </div>

            {jsonRepairResult && (
              <div className="p-4 rounded-md bg-raised border border-line space-y-2 text-xs font-mono">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="text-ok font-semibold">
                    Poprawny po naprawie: {jsonRepairResult.isValidAfterRepair ? 'TAK (100%)' : 'NIE'}
                  </span>
                  <span className="text-muted-ink">
                    Zastosowane reguły ({jsonRepairResult.repairsApplied.length}): {jsonRepairResult.repairsApplied.join(', ')}
                  </span>
                </div>
                <pre tabIndex={0} className="p-3 rounded bg-surface border border-line whitespace-pre-wrap text-[11px] text-ok">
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
                <label className="block text-[11px] font-medium text-ink mb-1">
                  Tytuł kolejki wsadowej z kursorem wznowienia
                </label>
                <input
                  type="text"
                  value={ckptTitle}
                  onChange={(e) => setCkptTitle(e.target.value)}
                  className="w-full px-3 py-1.5 text-xs rounded border border-line bg-surface"
                />
              </div>
              <div>
                <label className="block text-[11px] font-medium text-ink mb-1">
                  Lista elementów do przetworzenia (oddzielona przecinkami)
                </label>
                <input
                  type="text"
                  value={ckptItemsRaw}
                  onChange={(e) => setCkptItemsRaw(e.target.value)}
                  className="w-full px-3 py-1.5 text-xs font-mono rounded border border-line bg-surface"
                />
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                disabled={busy}
                onClick={() => void handleCheckpointAction('create')}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium rounded-md bg-accent hover:bg-accent text-on-accent cursor-pointer"
              >
                <ListChecks className="w-3.5 h-3.5" />
                Utwórz nową kolejkę Checkpoint Cursor
              </button>
              <button
                type="button"
                disabled={busy}
                onClick={() => void handleCheckpointAction('advance', report?.checkpointQueues[0]?.queueId)}
                className="px-3.5 py-2 text-xs font-medium rounded-md border border-line hover:bg-raised cursor-pointer"
              >
                Przesuń kursor o +1 element (Advance Cursor)
              </button>
            </div>

            <div className="space-y-3">
              {(report?.checkpointQueues ?? []).map((q) => (
                <div
                  key={q.queueId}
                  className="p-3.5 rounded-md bg-raised border border-line space-y-2 text-xs"
                >
                  <div className="flex flex-wrap items-center justify-between gap-2 font-mono tabular-nums">
                    <span>
                      <strong>{q.title}</strong> ({q.queueId})
                    </span>
                    <span className="text-ok font-semibold">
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
                            ? 'bg-ok/10 border-ok/40 text-ok'
                            : 'bg-surface border-line text-ink'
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
                <label className="block text-[11px] font-medium text-ink mb-1">
                  Klucz idempotentności operacji (Idempotency Key)
                </label>
                <input
                  type="text"
                  value={idemKey}
                  onChange={(e) => setIdemKey(e.target.value)}
                  className="w-full px-3 py-1.5 text-xs font-mono rounded border border-line bg-surface"
                />
              </div>
              <div>
                <label className="block text-[11px] font-medium text-ink mb-1">
                  Chronione narzędzie ze skutkiem ubocznym
                </label>
                <input
                  type="text"
                  value={idemTool}
                  onChange={(e) => setIdemTool(e.target.value)}
                  className="w-full px-3 py-1.5 text-xs font-mono rounded border border-line bg-surface"
                />
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                disabled={busy}
                onClick={() => void handleIdempotencyCheck('check_or_lock')}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium rounded-md bg-accent hover:bg-accent text-on-accent cursor-pointer"
              >
                <GitCompare className="w-3.5 h-3.5" />
                Sprawdź / Zablokuj Duplikat (check_or_lock)
              </button>
              <button
                type="button"
                disabled={busy}
                onClick={() => void handleIdempotencyCheck('commit')}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium rounded-md border border-line hover:bg-raised cursor-pointer"
              >
                <CheckCircle2 className="w-3.5 h-3.5" />
                Zatwierdź Kanoniczny Wynik (commit)
              </button>
            </div>

            {idemResult && (
              <div className="p-4 rounded-md bg-raised border border-line space-y-2 text-xs font-mono tabular-nums">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span>
                    Klucz: <strong>{idemResult.idempotencyKey}</strong> · SHA-256: {idemResult.argsSha256.slice(0, 16)}…
                  </span>
                  <span
                    className={
                      idemResult.deduplicatedReplay
                        ? 'text-ok font-semibold'
                        : 'text-accent font-semibold'
                    }
                  >
                    {idemResult.deduplicatedReplay
                      ? `ZABLOKOWANO DUPLIKAT (Replay #${idemResult.deduplicatedHits})`
                      : 'PIERWSZE WYKONANIE / COMMIT'}
                  </span>
                </div>
                <p className="font-sans text-ink">{idemResult.message}</p>
              </div>
            )}
          </div>
        )}
      </div>
    </div>
  )
}
