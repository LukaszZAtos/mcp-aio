import { __t } from '../lib/i18n'
import { ROUTE_TABS } from '../lib/view-tabs'
import { useUrlTab } from '../lib/view-state'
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
  // The open pillar lives in `?tab=`; a click replaces the URL, so Back stays on
  // the route rather than walking through pillars.
  const [activeTab, setActiveTab] = useUrlTab<ActivePillarTab>(ROUTE_TABS['agent-efficiency'], 'fuzzy_ast_patch')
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
  const [hypTitle, setHypTitle] = useState(__t('wplyw-rozmiaru-schematu-narzedzi-na-vtrq55'))
  const [hypObs, setHypObs] = useState(__t('profil-full-175-narzedzi-zwieksza-mnkckk'))
  const [hypStmt, setHypStmt] = useState(
    __t('przelaczenie-klienta-na-profil-gateway-w1eemr'),
  )
  const [hypStatus, setHypStatus] = useState<HypothesisStatus>('testing')
  const [hypEvidence, setHypEvidence] = useState('agent-env-mcp-server/src/tools/env.ts:MCP_CLIENT_PROFILES')

  // #5 Context Packer state
  const [packQuery, setPackQuery] = useState('auto-scale concurrency OOM memory budget')
  const [packBudget, setPackBudget] = useState(900)
  const [packResult, setPackResult] = useState<BudgetedContextPackResult | null>(null)

  // #6 Grounding Verifier state
  const [groundDraft, setGroundDraft] = useState(
    __t('plan-naprawczy-najpierw-wywolamy-env-2rigxv'),
  )
  const [groundResult, setGroundResult] = useState<GroundingVerificationReport | null>(null)

  // #7 Adaptive Model Tier Router state
  const [routePrompt, setRoutePrompt] = useState(
    __t('sformatuj-ponizsze-3-klucze-json-8g5pdi'),
  )
  const [routeRateLimited, setRouteRateLimited] = useState(false)
  const [routeSecurity, setRouteSecurity] = useState(false)
  const [routeResult, setRouteResult] = useState<AdaptiveModelRouteDecision | null>(null)

  // #8 Malformed JSON Auto-Repair state
  const [jsonRawInput, setJsonRawInput] = useState(
    __t('json-komentarz-llm-wewnatrz-wywolania-n4boz6'),
  )
  const [jsonRepairResult, setJsonRepairResult] = useState<JsonAutoRepairResult | null>(null)

  // #9 Checkpoint Cursor Queue state
  const [ckptTitle, setCkptTitle] = useState(__t('weryfikacja-kontraktow-bezpieczenstwa-w-4-sjp5g1'))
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
      setError(err instanceof Error ? err.message : __t('blad-pobierania-audytu-i-centrum-e9pmaj'))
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
        __t('fuzzy-patch-dopasowal-blok-ze-dgo1xn', { 0: res.matchStrategy, 1: res.matchConfidencePct, 2: res.tokensSavedVsFullRewrite }),
      )
      await loadHubReport()
    } catch (err) {
      setError(err instanceof Error ? err.message : __t('blad-wykonania-fuzzy-patch-fb39rb'))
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
        __t('wyodrebniono-szkielet-0-symboli-z-htrom4', { 0: res.symbolsCount, 1: res.path, 2: res.compressionRatioPct }),
      )
      await loadHubReport()
    } catch (err) {
      setError(err instanceof Error ? err.message : __t('blad-indeksowania-szkieletu-symboli-nictjs'))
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
        __t('symulacja-dry-run-zakonczona-gotowosc-foo155', { 0: res.readinessScorePct, 1: res.missingPathsCount }),
      )
      await loadHubReport()
    } catch (err) {
      setError(err instanceof Error ? err.message : __t('blad-symulacji-dry-run-gl0kr4'))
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
      setActionMessage(__t('zapisano-hipoteze-0-w-rejestrze-tv88wi', { 0: hypTitle, 1: hypStatus }))
      await loadHubReport()
    } catch (err) {
      setError(err instanceof Error ? err.message : __t('blad-zapisu-hipotezy-jb9nv4'))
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
      setActionMessage(__t('zaktualizowano-status-hipotezy-0-na-vkx164', { 0: id, 1: status }))
      await loadHubReport()
    } catch (err) {
      setError(err instanceof Error ? err.message : __t('blad-aktualizacji-hipotezy-i5vzi6'))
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
        __t('zlozono-pakiet-kontekstu-0-fragmentow-6dd3p2', { 0: res.includedChunksCount, 1: res.totalTokensUsed, 2: res.maxTokenBudget, 3: res.budgetUtilizationPct }),
      )
      await loadHubReport()
    } catch (err) {
      setError(err instanceof Error ? err.message : __t('blad-skladania-pakietu-kontekstu-fnypl7'))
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
        __t('weryfikacja-uziemienia-wynik-0-1-9qyati', { 0: res.groundingScorePct, 1: res.verifiedCount, 2: res.hallucinatedCount }),
      )
      await loadHubReport()
    } catch (err) {
      setError(err instanceof Error ? err.message : __t('blad-weryfikacji-uziemienia-referencji-cfx4fl'))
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
        __t('router-modelu-wybral-tier-0-p2yzct', { 0: res.recommendedTier, 1: res.primaryModel, 2: res.costSavingsPct }),
      )
      await loadHubReport()
    } catch (err) {
      setError(err instanceof Error ? err.message : __t('blad-routingu-modelu-nh7m8n'))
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
        __t('naprawa-json-zakonczona-0-regul-s1eyx6', { 0: res.repairsApplied.length, 1: res.repairsApplied.join(', ') }),
      )
      await loadHubReport()
    } catch (err) {
      setError(err instanceof Error ? err.message : __t('blad-naprawy-json-hbn3xe'))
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
        __t('kolejka-checkpoint-cursor-0-postep-8m73xu', { 0: action, 1: res.activeQueue?.progressPct ?? 0, 2: res.activeQueue?.nextPendingItem ?? 'FINISHED' }),
      )
      await loadHubReport()
    } catch (err) {
      setError(err instanceof Error ? err.message : __t('blad-operacji-na-kolejce-checkpoint-64gdyf'))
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
      setError(err instanceof Error ? err.message : __t('blad-straznika-idempotentnosci-vpnm70'))
    } finally {
      setBusy(false)
    }
  }

  if (loading && !report) {
    return (
      <div className="bg-surface border border-line rounded-lg p-6 text-xs text-muted-ink">
        {__t('ladowanie-audytu-i-10-filarow-12z3cm')}</div>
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
                {__t('audyt-i-10-nowych-filarow-ezqu2k')}</h2>
            </div>
            <p className="text-xs text-ink max-w-4xl">
              {__t('kompleksowy-audyt-waskich-gardel-na-imslhc')}</p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => onNavigate('dojo')}
              className="px-3 py-1.5 text-xs font-medium rounded-md border border-line hover:bg-raised cursor-pointer"
            >
              {__t('poligon-i-porownanie-a-b-x2015i')}</button>
            <button
              type="button"
              disabled={loading || busy}
              onClick={() => void loadHubReport()}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-md bg-accent hover:bg-accent text-on-accent cursor-pointer"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
              {__t('odswiez-telemetrie-audytu-sx2my2')}{' '}</button>
          </div>
        </div>

        {/* High-density KPI Strip */}
        {summary && (
          <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-3 pt-3 border-t border-line">
            <div className="p-3 rounded-md bg-raised border border-line">
              <span className="text-xs text-muted-ink block">{__t('wdrozone-filary-efektywnosci-p2nga3')}</span>
              <span className="text-sm font-mono tabular-nums font-semibold text-ok">
                {summary.totalPillarsActive} {__t('10-aktywnych-3g24r9')}{' '}</span>
              <span className="block text-micro font-mono tabular-nums text-muted-ink">
                {summary.totalEfficiencyInvocations} {__t('wywolan-lacznie-lk8xqm')}{' '}</span>
            </div>

            <div className="p-3 rounded-md bg-raised border border-line">
              <span className="text-xs text-muted-ink block">{__t('zaoszczedzone-tokeny-kontekstu-b4gro8')} ({__t('costs.budget.estimated')})</span>
              <span className="text-sm font-mono tabular-nums font-semibold text-ink">
                {summary.totalTokensSavedByHub.toLocaleString('pl-PL')} tok
              </span>
              <span className="block text-micro font-mono tabular-nums text-muted-ink">
                {__t('szkielety-symboli-pakowacz-fuzzy-patch-xax1ng')}</span>
            </div>

            <div className="p-3 rounded-md bg-raised border border-line">
              <span className="text-xs text-muted-ink block">{__t('unikniete-bledy-i-petle-agentow-7psd0f')} ({__t('costs.budget.estimated')})</span>
              <span className="text-sm font-mono tabular-nums font-semibold text-accent">
                {summary.totalPreventedAgentFailures} {__t('awarii-8agg7g')}{' '}</span>
              <span className="block text-micro font-mono tabular-nums text-muted-ink">
                {__t('dry-run-auto-repair-json-grounding-y8w4ee')}</span>
            </div>

            <div className="p-3 rounded-md bg-raised border border-line">
              <span className="text-xs text-muted-ink block">{__t('rejestr-hipotez-dead-ends-vv5rtz')}</span>
              <span className="text-sm font-mono tabular-nums font-semibold text-ink">
                {__t('r130.hypothesesSummary', { confirmed: summary.confirmedHypothesesCount, refuted: summary.refutedDeadEndsBlocked })}
              </span>
              <span className="block text-micro font-mono tabular-nums text-muted-ink">
                {__t('blokada-powtarzania-slepych-uliczek-i52g84')}</span>
            </div>

            <div className="p-3 rounded-md bg-raised border border-line">
              <span className="text-xs text-muted-ink block">{__t('uziemienie-referencji-grounding-r5gc4y')}</span>
              <span className="text-sm font-mono tabular-nums font-semibold text-ok">
                {summary.averageGroundingScorePct == null ? '—' : __t('r130.truthPct', { pct: summary.averageGroundingScorePct })}
              </span>
              <span className="block text-micro font-mono tabular-nums text-muted-ink">
                {__t('weryfikacja-sciezek-i-narzedzi-mcp-vyf4uh')}</span>
            </div>

            <div className="p-3 rounded-md bg-raised border border-line">
              <span className="text-xs text-muted-ink block">{__t('deduplikacja-idempotentna-ompqlm')}</span>
              <span className="text-sm font-mono tabular-nums font-semibold text-ink">
                {summary.idempotencyDeduplicatedReplays} {__t('powtorzen-6yazjp')}{' '}</span>
              <span className="block text-micro font-mono tabular-nums text-muted-ink">
                {summary.activeCheckpointQueuesCount} {__t('aktywne-kursory-wznowien-n99c0a')}{' '}</span>
            </div>
          </div>
        )}
      </div>

      {error && (
        <div role="alert" className="p-3.5 rounded-lg bg-danger-soft border border-danger-soft text-xs text-ink flex items-center justify-between gap-4">
          <span>{error}</span>
          <button type="button" onClick={() => setError(null)} className="underline shrink-0 cursor-pointer">
            {__t('ukryj-c7lkb2')}</button>
        </div>
      )}

      {actionMessage && (
        <div className="p-3.5 rounded-lg bg-ok-soft border border-ok-soft text-xs text-ink flex items-center justify-between gap-4">
          <span>{actionMessage}</span>
          <button type="button" onClick={() => setActionMessage(null)} className="underline shrink-0 cursor-pointer">
            {__t('ukryj-c7lkb2')}</button>
        </div>
      )}

      {/* Executive Audit Matrix of the 10 Implemented Agent Efficiency Capabilities */}
      <div className="bg-surface border border-line rounded-lg overflow-hidden">
        <div className="p-4 border-b border-line flex flex-wrap items-center justify-between gap-2">
          <div>
            <h3 className="text-sm font-semibold text-ink">
              {__t('macierz-audytu-czego-potrzebuja-agenci-s34csk')}</h3>
            <p className="text-xs text-ink">
              {__t('kliknij-wybrany-wiersz-lub-przycisk-96fykq')}</p>
          </div>
          <span className="text-xs font-mono tabular-nums text-muted-ink">
            {__t('10-narzedzi-mcp-10-endpointow-lrpehm')}</span>
        </div>

        <div tabIndex={0} className="overflow-x-auto">
          <table className="w-full text-left border-collapse text-xs">
            <thead>
              <tr className="border-b border-line bg-raised text-xs font-semibold text-muted-ink">
                <th className="py-2.5 px-3 font-mono">#</th>
                <th className="py-2.5 px-3">{__t('filar-efektywnosci-i-narzedzie-mcp-dpohfp')}</th>
                <th className="py-2.5 px-3">{__t('zidentyfikowana-bariera-pracy-agenta-audyt-33ahjx')}</th>
                <th className="py-2.5 px-3">{__t('wdrozony-mechanizm-i-efekt-fyvr3v')}</th>
                <th className="py-2.5 px-3 text-right font-mono">{__t('oszczednosc-unikniete-bledy-u2edy5')}</th>
                <th className="py-2.5 px-3 text-right">{__t('akcja-ez2cnf')}</th>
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
                      <p className="text-xs font-mono text-accent">
                        {p.mcpToolName} · {p.apiEndpoint}
                      </p>
                    </td>
                    <td className="py-2.5 px-3 text-ink max-w-xs">
                      {p.agentPainPoint}
                    </td>
                    <td className="py-2.5 px-3 text-ink max-w-xs">
                      <p>{p.implementedMechanism}</p>
                      <p className="text-xs text-ok font-medium mt-0.5">
                        → {p.measurableImpact}
                      </p>
                    </td>
                    <td className="py-2.5 px-3 text-right font-mono tabular-nums">
                      <span className="block font-semibold text-ink">
                        {p.tokensSavedTotal.toLocaleString('pl-PL')} tok
                      </span>
                      <span className="text-xs text-ok">
                        {p.preventedFailuresTotal} {__t('uniknietych-awarii-1i89ub')}{p.usageCount}×)
                      </span>
                    </td>
                    <td className="py-2.5 px-3 text-right">
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation()
                          setActiveTab(p.id)
                        }}
                        className={`inline-flex min-h-8 items-center px-2.5 py-1 text-xs rounded border whitespace-nowrap cursor-pointer ${
                          isSelected
                            ? 'bg-accent text-on-accent border-accent'
                            : 'bg-surface border-line text-ink'
                        }`}
                      >
                        {isSelected ? __t('aktywny-ponizej-p05hzl') : __t('otworz-silnik-e5y05q')}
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
                  ? 'bg-raised text-ink border-line-strong'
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
                  {__t('filar-6iw89e')}{activePillarMeta.pillarNumber}
                </span>
                <span aria-hidden="true">·</span>
                <span className="font-semibold text-ink">
                  {activePillarMeta.title}
                </span>
              </div>
              <p className="text-xs text-ink">
                {__t('narzedzie-mcp-6vb1oj')}{' '}<code className="font-mono">{activePillarMeta.mcpToolName}</code> {__t('r130.endpoint')}{' '}
                <code className="font-mono">{activePillarMeta.apiEndpoint}</code>
              </p>
            </div>
            <div className="text-xs font-mono tabular-nums text-muted-ink">
              {__t('wywolania-p3bb9g')}{' '}<strong>{activePillarMeta.usageCount}</strong> {__t('zaoszczedzone-3uih5z')}{' '}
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
                {__t('testuj-rozmyte-latanie-kodu-z-t8c6wv')}{' '}</h4>
              <div>
                <label className="block text-xs font-medium text-ink mb-1">
                  {__t('sciezka-docelowa-6k07f0')}</label>
                <input aria-label={__t('sciezka-docelowa-6k07f0')}
                  type="text"
                  value={fpPath}
                  onChange={(e) => setFpPath(e.target.value)}
                  className="w-full px-3 py-1.5 text-xs font-mono rounded border border-line bg-surface"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-ink mb-1">
                  {__t('zawartosc-pliku-z-glebokimi-wcieciami-yvo4yz')}</label>
                <textarea aria-label={__t('zawartosc-pliku-z-glebokimi-wcieciami-yvo4yz')}
                  rows={4}
                  value={fpSource}
                  onChange={(e) => setFpSource(e.target.value)}
                  className="w-full px-3 py-1.5 text-xs font-mono rounded border border-line bg-surface"
                />
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-medium text-ink mb-1">
                    {__t('szukany-blok-bez-wciec-dryf-a6q9e7')}</label>
                  <textarea aria-label={__t('szukany-blok-bez-wciec-dryf-a6q9e7')}
                    rows={3}
                    value={fpTarget}
                    onChange={(e) => setFpTarget(e.target.value)}
                    className="w-full px-3 py-1.5 text-xs font-mono rounded border border-line bg-surface"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-ink mb-1">
                    {__t('nowy-blok-zastepujacy-qvapqh')}</label>
                  <textarea aria-label={__t('nowy-blok-zastepujacy-qvapqh')}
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
                {__t('dopasuj-i-uzdrow-wciecia-fuzzy-jyvghd')}{' '}</button>
            </div>

            {fpResult && (
              <div className="p-4 rounded-md bg-raised border border-line space-y-2.5 text-xs font-mono">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="font-semibold text-ok">
                    {__t('strategia-qgfsz3')}{' '}{fpResult.matchStrategy} ({fpResult.matchConfidencePct}{__t('ufnosci-flugvg')}{' '}</span>
                  <span className="tabular-nums text-muted-ink">
                    {__t('linie-l-qjy78s')}{fpResult.matchedStartLine}–L{fpResult.matchedEndLine} {__t('wciecia-uzdrowione-uezqjp')}{' '}
                    {fpResult.indentationHealed ? __t('tak-a1mahj') : __t('nie-onp4l3')}
                  </span>
                </div>
                <pre tabIndex={0} className="p-2.5 rounded bg-surface border border-line whitespace-pre-wrap text-xs text-ink">
                  {fpResult.diffPreview}
                </pre>
                <div>
                  <span className="text-xs text-muted-ink block mb-1">{__t('wynikowy-kod-po-wyrownaniu-wciec-825xgt')}</span>
                  <pre tabIndex={0} className="p-2.5 rounded bg-surface border border-line whitespace-pre-wrap text-xs text-ok">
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
                <label className="block text-xs font-medium text-ink mb-1">
                  {__t('wybierz-lub-wpisz-sciezke-pliku-hx6mno')}</label>
                <div className="flex gap-2">
                  <input aria-label={__t('wybierz-lub-wpisz-sciezke-pliku-hx6mno')}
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
                {__t('wyodrebnij-szkielet-symboli-k78q06')}{' '}</button>
            </div>

            {skelResult && (
              <div className="p-4 rounded-md bg-raised border border-line space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-2 text-xs font-mono tabular-nums">
                  <span>
                    {__t('plik-taesn5')}{' '}<strong>{skelResult.path}</strong> ({skelResult.totalLines} {__t('linii-vjfizb')}{' '}{skelResult.symbolsCount} {__t('symboli-9crimr')}{' '}</span>
                  <span className="text-ok font-semibold">
                    {__t('redukcja-tokenow-043ud1')}{skelResult.compressionRatioPct}% ({skelResult.originalEstimatedTokens.toLocaleString('pl-PL')} tok → {skelResult.skeletonEstimatedTokens.toLocaleString('pl-PL')} tok)
                  </span>
                </div>
                <pre tabIndex={0} className="p-3 rounded bg-surface border border-line max-h-64 overflow-y-auto font-mono text-xs text-ink whitespace-pre-wrap">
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
                <label className="block text-xs font-medium text-ink mb-1">
                  {__t('tozsamosc-agenta-mfqhem')}</label>
                <input aria-label={__t('tozsamosc-agenta-mfqhem')}
                  type="text"
                  value={dryAgentId}
                  onChange={(e) => setDryAgentId(e.target.value)}
                  className="w-full px-3 py-1.5 text-xs font-mono rounded border border-line bg-surface"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-ink mb-1">
                  {__t('krok-1-fs-read-sciezka-6fgpme')}</label>
                <input aria-label={__t('krok-1-fs-read-sciezka-6fgpme')}
                  type="text"
                  value={dryPath1}
                  onChange={(e) => setDryPath1(e.target.value)}
                  className="w-full px-3 py-1.5 text-xs font-mono rounded border border-line bg-surface"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-ink mb-1">
                  {__t('krok-2-fs-edit-test-zfzzd3')}</label>
                <input aria-label={__t('krok-2-fs-edit-test-zfzzd3')}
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
              {__t('symuluj-plan-krokow-dry-run-69puvy')}{' '}</button>

            {dryResult && (
              <div className="p-4 rounded-md bg-raised border border-line space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-2 text-xs font-mono tabular-nums">
                  <span>
                    {__t('wynik-gotowosci-planu-fc4v5x')}{' '}<strong>{dryResult.readinessScorePct}%</strong> ({dryResult.readyStepsCount}/{dryResult.totalSteps} {__t('krokow-gotowych-tl0w37')}{' '}</span>
                  <span
                    className={
                      dryResult.canProceedWithoutBlocker
                        ? 'text-ok font-semibold'
                        : 'text-warn font-semibold'
                    }
                  >
                    {dryResult.canProceedWithoutBlocker ? __t('brak-blokad-krytycznych-ltjk4i') : __t('wykryto-blokady-brakujace-pliki-0-yil3yo', { 0: dryResult.missingPathsCount })}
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
                        className={`font-mono text-xs font-semibold ${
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
                <label className="block text-xs font-medium text-ink mb-1">
                  {__t('tytul-hipotezy-diagnostycznej-49p2x9')}</label>
                <input aria-label={__t('tytul-hipotezy-diagnostycznej-49p2x9')}
                  type="text"
                  value={hypTitle}
                  onChange={(e) => setHypTitle(e.target.value)}
                  className="w-full px-3 py-1.5 text-xs rounded border border-line bg-surface"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-ink mb-1">
                  {__t('zaobserwowany-fakt-observation-80lddx')}</label>
                <input aria-label={__t('zaobserwowany-fakt-observation-80lddx')}
                  type="text"
                  value={hypObs}
                  onChange={(e) => setHypObs(e.target.value)}
                  className="w-full px-3 py-1.5 text-xs rounded border border-line bg-surface"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-ink mb-1">
                  {__t('tresc-hipotezy-do-weryfikacji-fchswd')}</label>
                <input aria-label={__t('tresc-hipotezy-do-weryfikacji-fchswd')}
                  type="text"
                  value={hypStmt}
                  onChange={(e) => setHypStmt(e.target.value)}
                  className="w-full px-3 py-1.5 text-xs rounded border border-line bg-surface"
                />
              </div>
              <div className="flex items-end gap-2">
                <div className="flex-1">
                  <label className="block text-xs font-medium text-ink mb-1">
                    {__t('status-weryfikacji-a8pqgr')}</label>
                  <select aria-label={__t('status-weryfikacji-a8pqgr')}
                    value={hypStatus}
                    onChange={(e) => setHypStatus(e.target.value as HypothesisStatus)}
                    className="w-full px-3 py-1.5 text-xs rounded border border-line bg-surface"
                  >
                    <option value="untested">{__t('untested-niesprawdzona-fb11ed')}</option>
                    <option value="testing">{__t('testing-w-trakcie-badania-x0u8zq')}</option>
                    <option value="confirmed">{__t('confirmed-potwierdzona-dowodem-dl8sf2')}</option>
                    <option value="refuted">{__t('refuted-obalona-zablokuj-powtarzanie-52kgp7')}</option>
                  </select>
                </div>
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => void handleProposeHypothesis()}
                  className="px-3.5 py-1.5 text-xs font-medium rounded-md bg-accent hover:bg-accent text-on-accent cursor-pointer"
                >
                  {__t('zapisz-hipoteze-66ctua')}</button>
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
                      <span className="font-mono text-xs text-muted-ink">{h.id}</span>
                      <span aria-hidden="true">·</span>
                      <span className="font-semibold text-ink">{h.title}</span>
                      <span
                        className={`font-mono text-xs font-semibold ${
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
                      <strong>{__t('obserwacja-y0kfi8')}</strong> {h.observation}
                    </p>
                    <p className="text-ink">
                      <strong>{__t('hipoteza-2mb9x1')}</strong> {h.hypothesisStatement}
                    </p>
                  </div>
                  <div className="flex items-center gap-1.5">
                    <button
                      type="button"
                      onClick={() => void handleUpdateHypothesisStatus(h.id, 'confirmed')}
                      className="px-2 py-1 text-xs rounded border border-ok text-ok cursor-pointer"
                    >
                      {__t('potwierdz-l52fep')}</button>
                    <button
                      type="button"
                      onClick={() => void handleUpdateHypothesisStatus(h.id, 'refuted')}
                      className="px-2 py-1 text-xs rounded border border-danger text-danger cursor-pointer"
                    >
                      {__t('obal-zablokuj-petle-lo127c')}</button>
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
                <label className="block text-xs font-medium text-ink mb-1">
                  {__t('zapytanie-kontekstowe-przeszukuje-jednoczesnie-v-xbtbpr')}</label>
                <input aria-label={__t('zapytanie-kontekstowe-przeszukuje-jednoczesnie-v-xbtbpr')}
                  type="text"
                  value={packQuery}
                  onChange={(e) => setPackQuery(e.target.value)}
                  className="w-full px-3 py-1.5 text-xs rounded border border-line bg-surface"
                />
              </div>
              <div className="w-44">
                <label className="block text-xs font-medium text-ink mb-1">
                  {__t('twardy-limit-tokenow-zu9wgo')}</label>
                <input aria-label={__t('twardy-limit-tokenow-zu9wgo')}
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
                {__t('zloz-budzetowany-pakiet-kontekstu-vp1ijy')}</button>
            </div>

            {packResult && (
              <div className="p-4 rounded-md bg-raised border border-line space-y-2.5 text-xs">
                <div className="flex flex-wrap items-center justify-between gap-2 font-mono tabular-nums">
                  <span>
                    {__t('zapakowane-fragmenty-618fub')}{' '}<strong>{packResult.includedChunksCount}</strong> {__t('pominieto-ponad-budzet-c2o0h7')}{' '}{packResult.omittedChunksCount})
                  </span>
                  <span className="text-ok font-semibold">
                    {__t('wykorzystanie-budzetu-8kl3n3')}{' '}{packResult.totalTokensUsed} / {packResult.maxTokenBudget} tok ({packResult.budgetUtilizationPct}%)
                  </span>
                </div>
                <pre tabIndex={0} className="p-3 rounded bg-surface border border-line whitespace-pre-wrap font-mono text-xs text-ink">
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
              <label className="block text-xs font-medium text-ink mb-1">
                {__t('szkic-planu-lub-odpowiedzi-agenta-luvy87')}</label>
              <textarea aria-label={__t('szkic-planu-lub-odpowiedzi-agenta-luvy87')}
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
              {__t('zweryfikuj-uziemienie-i-wykryj-halucynacje-ip2gqr')}{' '}</button>

            {groundResult && (
              <div className="p-4 rounded-md bg-raised border border-line space-y-3 text-xs">
                <div className="flex flex-wrap items-center justify-between gap-2 font-mono tabular-nums">
                  <span>
                    {__t('grounding-score-8b20gq')}{' '}<strong>{groundResult.groundingScorePct}%</strong> {__t('r130.groundingCounts', { verified: groundResult.verifiedCount, hallucinated: groundResult.hallucinatedCount })}{' '}</span>
                  <span
                    className={
                      groundResult.isSafeToPublish
                        ? 'text-ok font-semibold'
                        : 'text-danger font-semibold'
                    }
                  >
                    {groundResult.isSafeToPublish ? __t('100-uziemione-w-repozytorium-6e6kvu') : __t('wykryto-halucynacje-referencji-1fzlk4')}
                  </span>
                </div>
                <p className="text-ink">{groundResult.summary}</p>
                <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                  <div className="p-2.5 rounded bg-surface border border-line space-y-1">
                    <span className="font-semibold text-ok block">
                      {__t('potwierdzone-referencje-yknfme')}{groundResult.verifiedReferences.length})
                    </span>
                    {groundResult.verifiedReferences.map((r, i) => (
                      <div key={`ver-${i}`} className="font-mono text-xs">
                        ✓ [{r.refType}] {r.rawReference}
                      </div>
                    ))}
                  </div>
                  <div className="p-2.5 rounded bg-surface border border-line space-y-1">
                    <span className="font-semibold text-danger block">
                      {__t('wykryte-halucynacje-i-podpowiedzi-6bhe9a')}{groundResult.hallucinatedReferences.length})
                    </span>
                    {groundResult.hallucinatedReferences.map((r, i) => (
                      <div key={`hal-${i}`} className="font-mono text-xs text-danger">
                        ✕ [{r.refType}] &quot;{r.rawReference}&quot; → {__t('r130.suggested', { value: r.closestValidSuggestion })}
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
                <label className="block text-xs font-medium text-ink mb-1">
                  {__t('prompt-podzadania-do-klasyfikacji-kosztowo-0sz2qz')}</label>
                <input aria-label={__t('prompt-podzadania-do-klasyfikacji-kosztowo-0sz2qz')}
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
                  <span>{__t('wymaga-glebokiego-audytu-architektury-bezpieczen-gf7hud')}</span>
                </label>
                <label className="inline-flex items-center gap-1.5 text-xs cursor-pointer">
                  <input
                    type="checkbox"
                    checked={routeRateLimited}
                    onChange={(e) => setRouteRateLimited(e.target.checked)}
                  />
                  <span>{__t('symuluj-blad-429-rate-limit-2uqvys')}</span>
                </label>
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => void handleRunModelRoute()}
                  className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium rounded-md bg-accent hover:bg-accent text-on-accent cursor-pointer"
                >
                  <Cpu className="w-3.5 h-3.5" />
                  {__t('dobierz-tier-modelu-3xipzo')}{' '}</button>
              </div>
            </div>

            {routeResult && (
              <div className="p-4 rounded-md bg-raised border border-line space-y-2 text-xs font-mono tabular-nums">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span>
                    {__t('klasyfikacja-9j1xli')}{' '}<strong>{routeResult.complexityClassification}</strong> {__t('r130.tierLabel')} <strong className="text-accent">{routeResult.recommendedTier}</strong>
                  </span>
                  <span className="text-ok font-semibold">
                    {__t('oszczednosc-kosztu-5vs0h2')}{routeResult.costSavingsPct}% {__t('r130.costCompare', { cost: routeResult.estimatedCostUsd, frontier: routeResult.baselineFrontierCostUsd })}
                  </span>
                </div>
                <p className="font-sans text-ink">
                  {__t('wybrany-model-kcqgc2')}{' '}<strong className="font-mono">{routeResult.primaryModel}</strong> {__t('r130.failoverLabel')} <code className="font-mono">{routeResult.failoverModel}</code>) — {routeResult.rationale}
                </p>
              </div>
            )}
          </div>
        )}

        {/* #8: Malformed Tool-Arg & JSON Output Auto-Repair */}
        {activeTab === 'malformed_json_auto_repair' && (
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
            <div className="space-y-3">
              <label className="block text-xs font-medium text-ink">
                {__t('uszkodzony-payload-json-z-odpowiedzi-cr966l')}</label>
              <textarea aria-label={__t('uszkodzony-payload-json-z-odpowiedzi-cr966l')}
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
                {__t('napraw-payload-json-w-0-691xnx')}{' '}</button>
            </div>

            {jsonRepairResult && (
              <div className="p-4 rounded-md bg-raised border border-line space-y-2 text-xs font-mono">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="text-ok font-semibold">
                    {__t('poprawny-po-naprawie-8puksl')}{' '}{jsonRepairResult.isValidAfterRepair ? __t('tak-100-k07844') : __t('nie-onp4l3')}
                  </span>
                  <span className="text-muted-ink">
                    {__t('zastosowane-reguly-4aoz5x')}{jsonRepairResult.repairsApplied.length}): {jsonRepairResult.repairsApplied.join(', ')}
                  </span>
                </div>
                <pre tabIndex={0} className="p-3 rounded bg-surface border border-line whitespace-pre-wrap text-xs text-ok">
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
                <label className="block text-xs font-medium text-ink mb-1">
                  {__t('tytul-kolejki-wsadowej-z-kursorem-xj8j0j')}</label>
                <input aria-label={__t('tytul-kolejki-wsadowej-z-kursorem-xj8j0j')}
                  type="text"
                  value={ckptTitle}
                  onChange={(e) => setCkptTitle(e.target.value)}
                  className="w-full px-3 py-1.5 text-xs rounded border border-line bg-surface"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-ink mb-1">
                  {__t('lista-elementow-do-przetworzenia-oddzielona-tbia4i')}</label>
                <input aria-label={__t('lista-elementow-do-przetworzenia-oddzielona-tbia4i')}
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
                {__t('utworz-nowa-kolejke-checkpoint-cursor-0iwsh4')}{' '}</button>
              <button
                type="button"
                disabled={busy}
                onClick={() => void handleCheckpointAction('advance', report?.checkpointQueues[0]?.queueId)}
                className="px-3.5 py-2 text-xs font-medium rounded-md border border-line hover:bg-raised cursor-pointer"
              >
                {__t('przesun-kursor-o-1-element-jefpe2')}</button>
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
                      {__t('postep-lzgxik')}{' '}{q.completedCount}/{q.totalItems} ({q.progressPct}{__t('nastepny-przy-wznowieniu-wjxshk')}{' '}
                      {q.nextPendingItem ?? __t('ukonczono-gg9ur4')}
                    </span>
                  </div>
                  <div className="flex flex-wrap gap-1.5 font-mono text-xs">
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
                <label className="block text-xs font-medium text-ink mb-1">
                  {__t('klucz-idempotentnosci-operacji-idempotency-key-ql3qfj')}</label>
                <input aria-label={__t('klucz-idempotentnosci-operacji-idempotency-key-ql3qfj')}
                  type="text"
                  value={idemKey}
                  onChange={(e) => setIdemKey(e.target.value)}
                  className="w-full px-3 py-1.5 text-xs font-mono rounded border border-line bg-surface"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-ink mb-1">
                  {__t('chronione-narzedzie-ze-skutkiem-ubocznym-r9ylrx')}</label>
                <input aria-label={__t('chronione-narzedzie-ze-skutkiem-ubocznym-r9ylrx')}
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
                {__t('sprawdz-zablokuj-duplikat-check-or-1bs9pu')}{' '}</button>
              <button
                type="button"
                disabled={busy}
                onClick={() => void handleIdempotencyCheck('commit')}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium rounded-md border border-line hover:bg-raised cursor-pointer"
              >
                <CheckCircle2 className="w-3.5 h-3.5" />
                {__t('zatwierdz-kanoniczny-wynik-commit-xk1anx')}{' '}</button>
            </div>

            {idemResult && (
              <div className="p-4 rounded-md bg-raised border border-line space-y-2 text-xs font-mono tabular-nums">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span>
                    {__t('klucz-efik3q')}{' '}<strong>{idemResult.idempotencyKey}</strong> · SHA-256: {idemResult.argsSha256.slice(0, 16)}…
                  </span>
                  <span
                    className={
                      idemResult.deduplicatedReplay
                        ? 'text-ok font-semibold'
                        : 'text-accent font-semibold'
                    }
                  >
                    {idemResult.deduplicatedReplay
                      ? __t('zablokowano-duplikat-replay-0-4cvnwb', { 0: idemResult.deduplicatedHits })
                      : __t('pierwsze-wykonanie-commit-7m4b27')}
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
