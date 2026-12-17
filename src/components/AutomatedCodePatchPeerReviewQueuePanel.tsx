import {
  AlertTriangle,
  Check,
  CheckCircle2,
  Code2,
  FileCode2,
  GitBranch,
  GitPullRequest,
  Lock,
  Play,
  Plus,
  RefreshCw,
  Rocket,
  ShieldAlert,
  ShieldCheck,
  Sparkles,
  UserCheck,
  XCircle,
} from 'lucide-react'
import { type FormEvent, useCallback, useEffect, useMemo, useState } from 'react'

import { apiRequest, copyTextSafe, formatTimestamp } from '../lib/api'
import type {
  CodePatchPeerReviewQueueItem,
  CodePatchPeerReviewQueueReport,
  CodePatchPeerReviewQueueStatus,
  CodePatchPeerSignOffRecord,
} from '../types'

interface AutomatedCodePatchPeerReviewQueuePanelProps {
  projectId: string | null
  refreshSignal: number
  onQueueUpdated?: () => void
}

const PEER_AGENT_DIRECTORY: Array<{
  agentId: string
  agentName: string
  role: string
}> = [
  {
    agentId: 'security-delta',
    agentName: 'Audytor Bezpieczeństwa Delta',
    role: 'Security & Policy Compliance Specialist',
  },
  {
    agentId: 'agent-qa',
    agentName: 'Inżynier QA & Testów',
    role: 'Testy / Weryfikacja',
  },
  {
    agentId: 'agent-backend',
    agentName: 'Architekt Backend & API',
    role: 'Backend / Express / Store',
  },
  {
    agentId: 'agent-frontend',
    agentName: 'Inżynier Interfejsu React',
    role: 'Frontend / D3 / Tailwind',
  },
]

function getStatusBadgeMeta(status: CodePatchPeerReviewQueueStatus): {
  label: string
  className: string
} {
  switch (status) {
    case 'queued_for_review':
      return {
        label: 'QUEUED FOR PEER REVIEW',
        className:
          'bg-amber-500/15 text-amber-700 dark:text-amber-300 border-amber-500/30',
      }
    case 'in_peer_review':
      return {
        label: 'IN PEER VALIDATION (QUORUM PENDING)',
        className:
          'bg-blue-500/15 text-blue-700 dark:text-blue-300 border-blue-500/30',
      }
    case 'approved_for_deployment':
      return {
        label: 'APPROVED FOR DEPLOYMENT',
        className:
          'bg-emerald-500/15 text-emerald-700 dark:text-emerald-300 border-emerald-500/30',
      }
    case 'changes_requested':
      return {
        label: 'CHANGES REQUESTED (BLOCKED)',
        className:
          'bg-red-500/15 text-red-700 dark:text-red-300 border-red-500/30',
      }
    case 'deployed':
      return {
        label: 'DEPLOYED (SIGNED RECEIPT)',
        className:
          'bg-indigo-500/15 text-indigo-700 dark:text-indigo-300 border-indigo-500/30',
      }
  }
}

export function AutomatedCodePatchPeerReviewQueuePanel({
  projectId,
  refreshSignal,
  onQueueUpdated,
}: AutomatedCodePatchPeerReviewQueuePanelProps) {
  const [report, setReport] = useState<CodePatchPeerReviewQueueReport | null>(null)
  const [loading, setLoading] = useState<boolean>(true)
  const [autoReviewBusy, setAutoReviewBusy] = useState<boolean>(false)
  const [signOffBusy, setSignOffBusy] = useState<boolean>(false)
  const [deployBusyId, setDeployBusyId] = useState<string | null>(null)
  const [enqueueBusy, setEnqueueBusy] = useState<boolean>(false)

  const [error, setError] = useState<string | null>(null)
  const [notice, setNotice] = useState<string | null>(null)
  const [copiedId, setCopiedId] = useState<string | null>(null)

  const [statusFilter, setStatusFilter] = useState<'all' | CodePatchPeerReviewQueueStatus>('all')
  const [selectedPatchId, setSelectedPatchId] = useState<string | null>(null)
  const [showEnqueueModal, setShowEnqueueModal] = useState<boolean>(false)

  // Peer Sign-Off form state
  const [reviewerAgentId, setReviewerAgentId] = useState<string>('security-delta')
  const [signOffVerdict, setSignOffVerdict] = useState<'approve' | 'request_changes' | 'reject'>(
    'approve',
  )
  const [signOffComment, setSignOffComment] = useState<string>(
    'Zweryfikowano spójność kontraktu TypeScript, brak wycieku sekretów oraz zgodność z blokadą zapisu (Write-Lease). Zatwierdzam do wdrożenia.',
  )
  const [securityChecklistPassed, setSecurityChecklistPassed] = useState<boolean>(true)

  // Enqueue New Patch form state
  const [newPatchTitle, setNewPatchTitle] = useState<string>(
    'Hardening walidacji JSON-RPC i izolacji parametrów powłoki w narzędziu wykonawczym',
  )
  const [newPatchSummary, setNewPatchSummary] = useState<string>(
    'Dodaje ścisłą walidację schematu wejściowego i blokuje niejawne przekazywanie flag powłoki przed uruchomieniem procesu.',
  )
  const [newPatchAuthorId, setNewPatchAuthorId] = useState<string>('agent-backend')
  const [newPatchWorkstreamId, setNewPatchWorkstreamId] = useState<string>('ws_backend_core')
  const [newPatchTargetFiles, setNewPatchTargetFiles] = useState<string>(
    'server.ts, agent-env-mcp-server/src/store/agent-coordination-hub.ts',
  )
  const [newPatchRequiredApprovals, setNewPatchRequiredApprovals] = useState<number>(2)
  const [newPatchDiffSnippet, setNewPatchDiffSnippet] = useState<string>(
    `@@ -42,6 +42,11 @@ export async function executeGuardedCommand(args: CommandArgs) {\n+  if (!Array.isArray(args.argv) || args.argv.some((token) => token.includes(';'))) {\n+    throw new Error('COMMAND_VALIDATION_FAILED: Unsafe argument token rejected');\n+  }\n   return runIsolatedProcess(args.binary, args.argv);\n }`,
  )

  const loadQueue = useCallback(async () => {
    setLoading(true)
    setError(null)
    try {
      const query = projectId ? `?projectId=${encodeURIComponent(projectId)}` : ''
      const res = await apiRequest<CodePatchPeerReviewQueueReport>(
        `/api/orchestrator/patch-peer-review-queue${query}`,
      )
      setReport(res)
      setSelectedPatchId((prev) => {
        if (prev && res.items.some((item) => item.patchId === prev)) {
          return prev
        }
        return res.items[0]?.patchId ?? null
      })
    } catch (err) {
      setError(
        err instanceof Error
          ? err.message
          : 'Nie udało się pobrać kolejki Automated Code Patch Peer Review.',
      )
    } finally {
      setLoading(false)
    }
  }, [projectId])

  useEffect(() => {
    void loadQueue()
  }, [loadQueue, refreshSignal])

  const filteredItems = useMemo(() => {
    if (!report) return []
    if (statusFilter === 'all') return report.items
    return report.items.filter((item) => item.status === statusFilter)
  }, [report, statusFilter])

  const selectedPatch: CodePatchPeerReviewQueueItem | null = useMemo(() => {
    if (!report || report.items.length === 0) return null
    return (
      report.items.find((item) => item.patchId === selectedPatchId) ??
      filteredItems[0] ??
      report.items[0] ??
      null
    )
  }, [report, selectedPatchId, filteredItems])

  // Automatically pick a default peer reviewer different from the patch author
  useEffect(() => {
    if (!selectedPatch) return
    if (reviewerAgentId === selectedPatch.authorAgentId) {
      const distinctPeer = PEER_AGENT_DIRECTORY.find(
        (peer) => peer.agentId !== selectedPatch.authorAgentId,
      )
      if (distinctPeer) {
        setReviewerAgentId(distinctPeer.agentId)
      }
    }
  }, [selectedPatch, reviewerAgentId])

  async function handleRunAutomatedReviewCycle() {
    setAutoReviewBusy(true)
    setError(null)
    setNotice(null)
    try {
      const res = await apiRequest<{
        reviewedPatchesCount: number
        newlyApprovedCount: number
        signOffsGenerated: CodePatchPeerSignOffRecord[]
        queue: CodePatchPeerReviewQueueReport
      }>('/api/orchestrator/patch-peer-review-queue/auto-review', {
        method: 'POST',
        body: {
          projectId: projectId ?? undefined,
        },
      })
      setReport(res.queue)
      setNotice(
        `Automatyczny obieg Peer Review zakończony: zweryfikowano ${res.reviewedPatchesCount} patchy, zatwierdzono do wdrożenia: ${res.newlyApprovedCount}, wygenerowano podpisów SHA-256: ${res.signOffsGenerated.length}.`,
      )
      onQueueUpdated?.()
    } catch (err) {
      setError(
        err instanceof Error
          ? err.message
          : 'Błąd podczas wykonywania automatycznego obiegu Peer Review.',
      )
    } finally {
      setAutoReviewBusy(false)
    }
  }

  async function handleSubmitPeerSignOff(e: FormEvent) {
    e.preventDefault()
    if (!selectedPatch) return
    setSignOffBusy(true)
    setError(null)
    setNotice(null)

    const peerMeta = PEER_AGENT_DIRECTORY.find((a) => a.agentId === reviewerAgentId) ?? {
      agentId: reviewerAgentId,
      agentName: reviewerAgentId,
      role: 'Peer Verification Agent',
    }

    try {
      const res = await apiRequest<{
        item: CodePatchPeerReviewQueueItem
        signOff: CodePatchPeerSignOffRecord
        queue: CodePatchPeerReviewQueueReport
      }>(
        `/api/orchestrator/patch-peer-review-queue/${encodeURIComponent(selectedPatch.patchId)}/sign-off`,
        {
          method: 'POST',
          body: {
            reviewerAgentId: peerMeta.agentId,
            reviewerAgentName: peerMeta.agentName,
            reviewerRole: peerMeta.role,
            verdict: signOffVerdict,
            reviewComment: signOffComment.trim(),
            securityChecklistPassed,
          },
        },
      )
      setReport(res.queue)
      setSelectedPatchId(res.item.patchId)
      setNotice(
        `Zarejestrowano podpis Peer Sign-Off od agenta ${res.signOff.reviewerAgentName} (${res.signOff.verdict.toUpperCase()}) · SHA-256: ${res.signOff.signatureSha256.slice(0, 16)}…`,
      )
      onQueueUpdated?.()
    } catch (err) {
      setError(
        err instanceof Error
          ? err.message
          : 'Nie udało się zarejestrować podpisu Peer Sign-Off.',
      )
    } finally {
      setSignOffBusy(false)
    }
  }

  async function handleDeployPatch(patch: CodePatchPeerReviewQueueItem) {
    setDeployBusyId(patch.patchId)
    setError(null)
    setNotice(null)
    try {
      const res = await apiRequest<{
        item: CodePatchPeerReviewQueueItem
        deploymentReceiptSha256: string
        deployedAt: string
        queue: CodePatchPeerReviewQueueReport
      }>(
        `/api/orchestrator/patch-peer-review-queue/${encodeURIComponent(patch.patchId)}/deploy`,
        {
          method: 'POST',
          body: {
            deployedByAgentId: 'orchestrator-release-gate',
          },
        },
      )
      setReport(res.queue)
      setSelectedPatchId(res.item.patchId)
      setNotice(
        `Wdrożono zatwierdzony patch "${res.item.patchTitle}" (${res.item.patchId}) · Pokwitowanie SHA-256: ${res.deploymentReceiptSha256.slice(0, 20)}…`,
      )
      onQueueUpdated?.()
    } catch (err) {
      setError(
        err instanceof Error
          ? err.message
          : 'Brama wdrożeniowa (Deployment Gate) odrzuciła wdrożenie patcha.',
      )
    } finally {
      setDeployBusyId(null)
    }
  }

  async function handleEnqueueNewPatch(e: FormEvent) {
    e.preventDefault()
    setEnqueueBusy(true)
    setError(null)
    setNotice(null)

    const authorMeta = PEER_AGENT_DIRECTORY.find((a) => a.agentId === newPatchAuthorId) ?? {
      agentId: newPatchAuthorId,
      agentName: 'Autonomous-Code-Generator',
      role: 'Developer Agent',
    }
    const targetFilePaths = newPatchTargetFiles
      .split(',')
      .map((f) => f.trim())
      .filter(Boolean)

    try {
      const res = await apiRequest<{
        item: CodePatchPeerReviewQueueItem
        queue: CodePatchPeerReviewQueueReport
      }>('/api/orchestrator/patch-peer-review-queue/enqueue', {
        method: 'POST',
        body: {
          projectId: projectId ?? undefined,
          workstreamId: newPatchWorkstreamId.trim() || 'ws_backend_core',
          patchTitle: newPatchTitle.trim(),
          summary: newPatchSummary.trim(),
          authorAgentId: authorMeta.agentId,
          authorAgentName: authorMeta.agentName,
          authorRole: authorMeta.role,
          targetFilePaths: targetFilePaths.length > 0 ? targetFilePaths : ['server.ts'],
          unifiedDiffPatch: newPatchDiffSnippet,
          requiredApprovals: newPatchRequiredApprovals,
        },
      })
      setReport(res.queue)
      setSelectedPatchId(res.item.patchId)
      setShowEnqueueModal(false)
      setNotice(
        `Dodano nowy patch "${res.item.patchTitle}" (${res.item.patchId}) do kolejki Peer Review i wykonano automatyczną walidację statyczną (wynik: ${res.item.automatedValidation.contractParityScorePct}%).`,
      )
      onQueueUpdated?.()
    } catch (err) {
      setError(
        err instanceof Error
          ? err.message
          : 'Nie udało się zgłosić nowego patcha do kolejki Peer Review.',
      )
    } finally {
      setEnqueueBusy(false)
    }
  }

  async function handleCopySignature(id: string, value: string) {
    const ok = await copyTextSafe(value)
    if (ok) {
      setCopiedId(id)
      window.setTimeout(() => {
        setCopiedId((prev) => (prev === id ? null : prev))
      }, 1800)
    }
  }

  const isValidationFullyClean = (item: CodePatchPeerReviewQueueItem) =>
    item.automatedValidation.leaseBoundaryPassed &&
    item.automatedValidation.secretLeakScanPassed &&
    item.automatedValidation.syntaxAndTypeSafetyPassed

  return (
    <section
      aria-label="Kolejka Automated Code Patch Peer Review"
      className="bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800 rounded-lg p-5 space-y-5"
    >
      {/* Header */}
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div className="space-y-1 max-w-3xl">
          <div className="flex flex-wrap items-center gap-2">
            <GitPullRequest className="w-5 h-5 text-indigo-600 dark:text-indigo-400" />
            <h2 className="text-sm font-bold text-slate-900 dark:text-slate-100">
              Kolejka Wzajemnej Weryfikacji Kodu (Automated Code Patch Peer Review Queue)
            </h2>
            <span className="px-2 py-0.5 text-[10px] font-mono font-semibold rounded bg-indigo-500/15 text-indigo-700 dark:text-indigo-300 border border-indigo-500/30">
              Anti-Self-Sign-Off · Quorum Gate · SHA-256 Receipt
            </span>
          </div>
          <p className="text-xs text-slate-600 dark:text-slate-400 leading-relaxed">
            Brama przedwdrożeniowa w Project Orchestratorze wymuszająca niezależną walidację statyczną (Write-Lease, Secret Scanner, AST &amp; UI Safety) oraz kryptograficzny podpis (Sign-Off) przez innych agentów przed odblokowaniem wdrożenia wygenerowanego patcha.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2 shrink-0">
          <button
            type="button"
            disabled={autoReviewBusy}
            onClick={() => void handleRunAutomatedReviewCycle()}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold rounded-md bg-indigo-600 hover:bg-indigo-500 text-white disabled:opacity-50 cursor-pointer"
          >
            <Sparkles className={`w-3.5 h-3.5 ${autoReviewBusy ? 'animate-spin' : ''}`} />
            {autoReviewBusy
              ? 'Wykonywanie obiegu Peer Review…'
              : 'Uruchom Automatyczny Obieg Peer Review (Auto-Validate & Sign-Off)'}
          </button>

          <button
            type="button"
            onClick={() => setShowEnqueueModal((prev) => !prev)}
            className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-semibold rounded-md border border-indigo-500/40 bg-indigo-500/10 text-indigo-700 dark:text-indigo-300 hover:bg-indigo-500/20 cursor-pointer"
          >
            <Plus className="w-3.5 h-3.5" />
            Zgłoś Code Patch do Kolejki
          </button>

          <button
            type="button"
            disabled={loading}
            onClick={() => void loadQueue()}
            className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium rounded-md border border-slate-300 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800 disabled:opacity-50 cursor-pointer"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
            Odśwież
          </button>
        </div>
      </div>

      {/* Banners */}
      {error && (
        <div
          role="alert"
          className="p-3 rounded-md border border-red-300 dark:border-red-800 bg-red-50 dark:bg-red-950/30 text-xs text-red-700 dark:text-red-300 flex items-center gap-2"
        >
          <AlertTriangle className="w-4 h-4 shrink-0" />
          <span>{error}</span>
        </div>
      )}

      {notice && (
        <div className="p-3 rounded-md border border-emerald-300 dark:border-emerald-800 bg-emerald-50 dark:bg-emerald-950/30 text-xs text-emerald-700 dark:text-emerald-300 flex items-center gap-2">
          <CheckCircle2 className="w-4 h-4 shrink-0" />
          <span>{notice}</span>
        </div>
      )}

      {/* Enqueue New Code Patch Drawer / Form */}
      {showEnqueueModal && (
        <form
          onSubmit={(e) => void handleEnqueueNewPatch(e)}
          className="p-4 rounded-lg bg-slate-50 dark:bg-[#0B0F17] border border-indigo-500/40 space-y-3"
        >
          <div className="flex items-center justify-between">
            <h3 className="text-xs font-bold uppercase tracking-wider text-indigo-600 dark:text-indigo-400 flex items-center gap-1.5">
              <FileCode2 className="w-4 h-4" />
              Zgłoś Wygenerowany Code Patch do Kolejki Peer Review
            </h3>
            <button
              type="button"
              onClick={() => setShowEnqueueModal(false)}
              className="text-xs text-slate-500 hover:text-slate-700 dark:hover:text-slate-300 cursor-pointer"
            >
              Zamknij
            </button>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-3 gap-3 text-xs">
            <label className="space-y-1 md:col-span-2">
              <span className="font-medium text-slate-700 dark:text-slate-300">Tytuł patcha</span>
              <input
                type="text"
                required
                value={newPatchTitle}
                onChange={(e) => setNewPatchTitle(e.target.value)}
                className="w-full px-2.5 py-1.5 rounded bg-white dark:bg-[#111827] border border-slate-300 dark:border-slate-700"
              />
            </label>

            <label className="space-y-1">
              <span className="font-medium text-slate-700 dark:text-slate-300">
                Agent-autor (nie może sam podpisać patcha)
              </span>
              <select
                value={newPatchAuthorId}
                onChange={(e) => setNewPatchAuthorId(e.target.value)}
                className="w-full px-2.5 py-1.5 rounded bg-white dark:bg-[#111827] border border-slate-300 dark:border-slate-700 font-mono"
              >
                {PEER_AGENT_DIRECTORY.map((agent) => (
                  <option key={agent.agentId} value={agent.agentId}>
                    {agent.agentName} ({agent.agentId})
                  </option>
                ))}
              </select>
            </label>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-3 gap-3 text-xs">
            <label className="space-y-1">
              <span className="font-medium text-slate-700 dark:text-slate-300">Workstream ID</span>
              <input
                type="text"
                required
                value={newPatchWorkstreamId}
                onChange={(e) => setNewPatchWorkstreamId(e.target.value)}
                className="w-full px-2.5 py-1.5 rounded bg-white dark:bg-[#111827] border border-slate-300 dark:border-slate-700 font-mono"
              />
            </label>

            <label className="space-y-1">
              <span className="font-medium text-slate-700 dark:text-slate-300">
                Docelowe pliki (oddzielone przecinkiem)
              </span>
              <input
                type="text"
                required
                value={newPatchTargetFiles}
                onChange={(e) => setNewPatchTargetFiles(e.target.value)}
                className="w-full px-2.5 py-1.5 rounded bg-white dark:bg-[#111827] border border-slate-300 dark:border-slate-700 font-mono"
              />
            </label>

            <label className="space-y-1">
              <span className="font-medium text-slate-700 dark:text-slate-300">
                Wymagane kworum podpisów (Quorum)
              </span>
              <select
                value={newPatchRequiredApprovals}
                onChange={(e) => setNewPatchRequiredApprovals(Number(e.target.value))}
                className="w-full px-2.5 py-1.5 rounded bg-white dark:bg-[#111827] border border-slate-300 dark:border-slate-700 font-mono"
              >
                <option value={1}>1 niezależny agent</option>
                <option value={2}>2 niezależnych agentów (Domyślne)</option>
                <option value={3}>3 niezależnych agentów (High-Security)</option>
              </select>
            </label>
          </div>

          <label className="block space-y-1 text-xs">
            <span className="font-medium text-slate-700 dark:text-slate-300">Opis zakresu zmian</span>
            <input
              type="text"
              value={newPatchSummary}
              onChange={(e) => setNewPatchSummary(e.target.value)}
              className="w-full px-2.5 py-1.5 rounded bg-white dark:bg-[#111827] border border-slate-300 dark:border-slate-700"
            />
          </label>

          <label className="block space-y-1 text-xs">
            <span className="font-medium text-slate-700 dark:text-slate-300">
              Unified Diff Snippet (skanowany przez Static Validation Engine)
            </span>
            <textarea
              rows={4}
              required
              value={newPatchDiffSnippet}
              onChange={(e) => setNewPatchDiffSnippet(e.target.value)}
              className="w-full px-2.5 py-1.5 rounded bg-white dark:bg-[#111827] border border-slate-300 dark:border-slate-700 font-mono text-[11px]"
            />
          </label>

          <div className="flex justify-end gap-2">
            <button
              type="button"
              onClick={() => setShowEnqueueModal(false)}
              className="px-3 py-1.5 text-xs rounded border border-slate-300 dark:border-slate-700 cursor-pointer"
            >
              Anuluj
            </button>
            <button
              type="submit"
              disabled={enqueueBusy}
              className="inline-flex items-center gap-1.5 px-3.5 py-1.5 text-xs font-semibold rounded bg-indigo-600 hover:bg-indigo-500 text-white disabled:opacity-50 cursor-pointer"
            >
              <Play className="w-3.5 h-3.5" />
              {enqueueBusy ? 'Walidacja i dodawanie…' : 'Dodaj do Kolejki i Uruchom Static Check'}
            </button>
          </div>
        </form>
      )}

      {/* KPI Summary Strip */}
      {report && (
        <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-3 text-xs">
          <div className="p-3 rounded-lg bg-slate-50 dark:bg-[#0B0F17] border border-slate-200 dark:border-slate-800 space-y-0.5">
            <span className="text-[11px] text-slate-500">Wszystkie Patche</span>
            <p className="text-lg font-bold font-mono tabular-nums text-slate-900 dark:text-slate-100">
              {report.summary.totalPatchesCount}
            </p>
            <span className="text-[10px] font-mono text-slate-400">W kolejce orkiestratora</span>
          </div>

          <div className="p-3 rounded-lg bg-slate-50 dark:bg-[#0B0F17] border border-slate-200 dark:border-slate-800 space-y-0.5">
            <span className="text-[11px] text-slate-500">Oczekujące na Kworum</span>
            <p className="text-lg font-bold font-mono tabular-nums text-amber-600 dark:text-amber-400">
              {report.summary.queuedForReviewCount}
            </p>
            <span className="text-[10px] font-mono text-slate-400">Wymagają Peer Sign-Off</span>
          </div>

          <div className="p-3 rounded-lg bg-slate-50 dark:bg-[#0B0F17] border border-slate-200 dark:border-slate-800 space-y-0.5">
            <span className="text-[11px] text-slate-500">Gotowe do Wdrożenia</span>
            <p className="text-lg font-bold font-mono tabular-nums text-emerald-600 dark:text-emerald-400">
              {report.summary.approvedReadyForDeployCount}
            </p>
            <span className="text-[10px] font-mono text-slate-400">Kworum podpisów osiągnięte</span>
          </div>

          <div className="p-3 rounded-lg bg-slate-50 dark:bg-[#0B0F17] border border-slate-200 dark:border-slate-800 space-y-0.5">
            <span className="text-[11px] text-slate-500">Wymagające Poprawek</span>
            <p className="text-lg font-bold font-mono tabular-nums text-red-600 dark:text-red-400">
              {report.summary.changesRequestedCount}
            </p>
            <span className="text-[10px] font-mono text-slate-400">Zablokowane przed deployem</span>
          </div>

          <div className="p-3 rounded-lg bg-slate-50 dark:bg-[#0B0F17] border border-slate-200 dark:border-slate-800 space-y-0.5">
            <span className="text-[11px] text-slate-500">Wdrożone (Deployed)</span>
            <p className="text-lg font-bold font-mono tabular-nums text-indigo-600 dark:text-indigo-400">
              {report.summary.deployedPatchesCount}
            </p>
            <span className="text-[10px] font-mono text-slate-400">Z pokwitowaniem SHA-256</span>
          </div>

          <div className="p-3 rounded-lg bg-slate-50 dark:bg-[#0B0F17] border border-slate-200 dark:border-slate-800 space-y-0.5">
            <span className="text-[11px] text-slate-500">Śr. Wynik Static Check</span>
            <p className="text-lg font-bold font-mono tabular-nums text-blue-600 dark:text-blue-400">
              {report.summary.avgAutomatedParityScorePct}%
            </p>
            <span className="text-[10px] font-mono text-slate-400">Write-Lease + AST + Secrets</span>
          </div>
        </div>
      )}

      {/* Filter Bar */}
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-200 dark:border-slate-800 pb-3">
        <div className="flex flex-wrap items-center gap-1.5">
          {(
            [
              { id: 'all', label: 'Wszystkie' },
              { id: 'queued_for_review', label: 'Oczekujące (Queued)' },
              { id: 'in_peer_review', label: 'W trakcie walidacji' },
              { id: 'approved_for_deployment', label: 'Zatwierdzone (Ready)' },
              { id: 'changes_requested', label: 'Do poprawy (Blocked)' },
              { id: 'deployed', label: 'Wdrożone (Deployed)' },
            ] as const
          ).map((tab) => (
            <button
              key={tab.id}
              type="button"
              onClick={() => setStatusFilter(tab.id)}
              className={`px-2.5 py-1 text-xs rounded-md font-medium cursor-pointer ${
                statusFilter === tab.id
                  ? 'bg-indigo-600 text-white'
                  : 'bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300 hover:bg-slate-200 dark:hover:bg-slate-700'
              }`}
            >
              {tab.label}
            </button>
          ))}
        </div>

        <span className="text-[11px] font-mono text-slate-500">
          Pokazano: {filteredItems.length} / {report?.items.length ?? 0} patchy
        </span>
      </div>

      {/* Master-Detail Layout: Queue List → Selected Patch Diff, Static Evidence, Peer Sign-Off & Deploy Gate */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-start">
        {/* Left column: Queue Items List */}
        <div className="lg:col-span-5 space-y-2.5 max-h-[680px] overflow-y-auto pr-1">
          {filteredItems.length === 0 ? (
            <div className="p-6 rounded-lg border border-slate-200 dark:border-slate-800 text-center text-xs text-slate-500">
              Brak patchy spełniających wybrany filtr statusu w kolejce Peer Review.
            </div>
          ) : (
            filteredItems.map((item) => {
              const active = selectedPatch?.patchId === item.patchId
              const statusBadge = getStatusBadgeMeta(item.status)
              const approvedCount = item.peerSignOffs.filter(
                (s) => s.verdict === 'approve',
              ).length
              return (
                <button
                  key={item.patchId}
                  type="button"
                  onClick={() => setSelectedPatchId(item.patchId)}
                  className={`w-full text-left p-3.5 rounded-lg border transition-colors cursor-pointer space-y-2 ${
                    active
                      ? 'bg-indigo-50/70 dark:bg-indigo-950/30 border-indigo-500'
                      : 'bg-slate-50/60 dark:bg-[#0B0F17] border-slate-200 dark:border-slate-800 hover:border-slate-300 dark:hover:border-slate-700'
                  }`}
                >
                  <div className="flex items-start justify-between gap-2">
                    <span className="font-mono text-[11px] font-semibold text-indigo-600 dark:text-indigo-400">
                      {item.patchId} · {item.workstreamId}
                    </span>
                    <span
                      className={`px-2 py-0.5 text-[10px] font-mono font-bold rounded border ${statusBadge.className}`}
                    >
                      {statusBadge.label}
                    </span>
                  </div>

                  <p className="text-xs font-semibold text-slate-900 dark:text-slate-100 line-clamp-2">
                    {item.patchTitle}
                  </p>

                  <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] text-slate-500 font-mono">
                    <span>
                      Autor: <strong className="text-slate-700 dark:text-slate-300">{item.authorAgentName}</strong>
                    </span>
                    <span>
                      +{item.linesAdded} / -{item.linesDeleted} ({item.targetFilePaths.length} plik)
                    </span>
                  </div>

                  <div className="flex flex-wrap items-center justify-between gap-2 pt-1 border-t border-slate-200/70 dark:border-slate-800 text-[11px] font-mono">
                    <span
                      className={
                        isValidationFullyClean(item)
                          ? 'text-emerald-600 dark:text-emerald-400'
                          : 'text-red-600 dark:text-red-400'
                      }
                    >
                      Static Check: {item.automatedValidation.contractParityScorePct}%
                    </span>
                    <span className="text-slate-600 dark:text-slate-300">
                      Podpisy Peer Sign-Off:{' '}
                      <strong>
                        {approvedCount}/{item.requiredApprovals}
                      </strong>
                    </span>
                  </div>
                </button>
              )
            })
          )}
        </div>

        {/* Right column: Selected Patch Inspector, Static Validation, Peer Sign-Off Ledger & Deployment Gate */}
        <div className="lg:col-span-7">
          {!selectedPatch ? (
            <div className="p-8 rounded-lg border border-slate-200 dark:border-slate-800 text-center text-xs text-slate-500">
              Wybierz patch z kolejki po lewej stronie, aby przejrzeć kod, raport walidacji statycznej oraz złożyć podpis Peer Sign-Off.
            </div>
          ) : (
            <div className="p-4 rounded-lg bg-slate-50/70 dark:bg-[#0B0F17] border border-slate-200 dark:border-slate-800 space-y-4">
              {/* Patch Title & Status Header */}
              <div className="flex flex-wrap items-start justify-between gap-3 border-b border-slate-200 dark:border-slate-800 pb-3">
                <div className="space-y-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="px-2 py-0.5 text-[11px] font-mono font-bold rounded bg-slate-200 dark:bg-slate-800 text-slate-800 dark:text-slate-200">
                      {selectedPatch.patchId}
                    </span>
                    <span
                      className={`px-2 py-0.5 text-[10px] font-mono font-bold rounded border ${
                        getStatusBadgeMeta(selectedPatch.status).className
                      }`}
                    >
                      {getStatusBadgeMeta(selectedPatch.status).label}
                    </span>
                  </div>
                  <h3 className="text-sm font-bold text-slate-900 dark:text-slate-100">
                    {selectedPatch.patchTitle}
                  </h3>
                  <p className="text-xs text-slate-600 dark:text-slate-400">
                    {selectedPatch.summary}
                  </p>
                </div>

                {/* Deployment Gate Action Button */}
                <div className="flex flex-col items-end gap-1">
                  <button
                    type="button"
                    disabled={
                      deployBusyId === selectedPatch.patchId ||
                      selectedPatch.status === 'deployed'
                    }
                    onClick={() => void handleDeployPatch(selectedPatch)}
                    className={`inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold rounded-md cursor-pointer disabled:opacity-50 ${
                      selectedPatch.status === 'approved_for_deployment'
                        ? 'bg-emerald-600 hover:bg-emerald-500 text-white'
                        : selectedPatch.status === 'deployed'
                          ? 'bg-indigo-600/20 text-indigo-400 border border-indigo-500/30'
                          : 'bg-slate-200 dark:bg-slate-800 text-slate-700 dark:text-slate-300 hover:bg-slate-300 dark:hover:bg-slate-700'
                    }`}
                  >
                    {selectedPatch.status === 'approved_for_deployment' ? (
                      <Rocket className="w-3.5 h-3.5" />
                    ) : (
                      <Lock className="w-3.5 h-3.5" />
                    )}
                    {selectedPatch.status === 'deployed'
                      ? 'Patch Wdrożony (Deployed)'
                      : deployBusyId === selectedPatch.patchId
                        ? 'Wdrażanie patcha…'
                        : 'Wdróż Zatwierdzony Patch (Deploy Gate)'}
                  </button>
                  <span className="text-[10px] font-mono text-slate-500">
                    {selectedPatch.status === 'approved_for_deployment'
                      ? 'Kworum Peer Sign-Off spełnione — gotowy do wdrożenia'
                      : selectedPatch.status === 'deployed'
                        ? `Wdrożono: ${formatTimestamp(selectedPatch.deployedAt ?? selectedPatch.updatedAt)}`
                        : selectedPatch.deploymentBlockedReason ??
                          'Brama zablokowana do czasu uzyskania kworum Peer Sign-Off'}
                  </span>
                </div>
              </div>

              {/* Author, Workstream & Target Files Metadata */}
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5 text-xs font-mono">
                <div className="p-2.5 rounded bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800">
                  <div className="text-[10px] text-slate-500">Agent-Autor Patcha</div>
                  <div className="font-bold text-slate-900 dark:text-slate-100">
                    {selectedPatch.authorAgentName}
                  </div>
                  <div className="text-[10px] text-slate-500">
                    {selectedPatch.authorAgentId} · {selectedPatch.authorRole}
                  </div>
                </div>

                <div className="p-2.5 rounded bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800">
                  <div className="text-[10px] text-slate-500">Workstream &amp; Rozmiar Diffa</div>
                  <div className="font-bold text-slate-900 dark:text-slate-100">
                    {selectedPatch.workstreamId}
                  </div>
                  <div className="text-[10px] text-emerald-600 dark:text-emerald-400">
                    +{selectedPatch.linesAdded} linii /{' '}
                    <span className="text-red-500">-{selectedPatch.linesDeleted} linii</span>
                  </div>
                </div>

                <div className="p-2.5 rounded bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800">
                  <div className="text-[10px] text-slate-500">
                    Zmodyfikowane Pliki ({selectedPatch.targetFilePaths.length})
                  </div>
                  <div
                    className="font-semibold text-slate-800 dark:text-slate-200 truncate"
                    title={selectedPatch.targetFilePaths.join(', ')}
                  >
                    {selectedPatch.targetFilePaths.join(', ')}
                  </div>
                  <div className="text-[10px] text-slate-500">
                    Zgłoszono: {formatTimestamp(selectedPatch.createdAt)}
                  </div>
                </div>
              </div>

              {/* Automated Static Validation Evidence */}
              <div className="p-3 rounded-lg bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800 space-y-2">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-1.5 text-xs font-semibold text-slate-900 dark:text-slate-100">
                    {isValidationFullyClean(selectedPatch) ? (
                      <ShieldCheck className="w-4 h-4 text-emerald-500" />
                    ) : (
                      <ShieldAlert className="w-4 h-4 text-red-500" />
                    )}
                    <span>
                      Dowód Walidacji Statycznej (Automated Static Gate):{' '}
                      {selectedPatch.automatedValidation.contractParityScorePct}%
                    </span>
                  </div>
                  <div className="flex flex-wrap items-center gap-1.5 text-[10px] font-mono">
                    <span
                      className={`px-2 py-0.5 rounded ${
                        selectedPatch.automatedValidation.leaseBoundaryPassed
                          ? 'bg-emerald-500/15 text-emerald-700 dark:text-emerald-300'
                          : 'bg-red-500/15 text-red-700 dark:text-red-300'
                      }`}
                    >
                      Write-Lease:{' '}
                      {selectedPatch.automatedValidation.leaseBoundaryPassed ? 'OK' : 'VIOLATION'}
                    </span>
                    <span
                      className={`px-2 py-0.5 rounded ${
                        selectedPatch.automatedValidation.secretLeakScanPassed
                          ? 'bg-emerald-500/15 text-emerald-700 dark:text-emerald-300'
                          : 'bg-red-500/15 text-red-700 dark:text-red-300'
                      }`}
                    >
                      Secret Scan:{' '}
                      {selectedPatch.automatedValidation.secretLeakScanPassed
                        ? 'CLEAN'
                        : 'LEAK DETECTED'}
                    </span>
                    <span
                      className={`px-2 py-0.5 rounded ${
                        selectedPatch.automatedValidation.syntaxAndTypeSafetyPassed
                          ? 'bg-emerald-500/15 text-emerald-700 dark:text-emerald-300'
                          : 'bg-red-500/15 text-red-700 dark:text-red-300'
                      }`}
                    >
                      AST &amp; UI Safety:{' '}
                      {selectedPatch.automatedValidation.syntaxAndTypeSafetyPassed
                        ? 'CLEAN'
                        : 'UNSAFE PATTERN'}
                    </span>
                  </div>
                </div>

                {selectedPatch.automatedValidation.validationNotes.length > 0 && (
                  <ul className="space-y-1 text-[11px] font-mono text-slate-600 dark:text-slate-300 pl-4 list-disc">
                    {selectedPatch.automatedValidation.validationNotes.map(
                      (note: string, idx: number) => (
                        <li key={idx}>{note}</li>
                      ),
                    )}
                  </ul>
                )}
              </div>

              {/* Unified Diff Code View */}
              <div className="space-y-1.5">
                <div className="flex items-center justify-between text-xs">
                  <span className="font-semibold text-slate-700 dark:text-slate-300 flex items-center gap-1.5">
                    <Code2 className="w-3.5 h-3.5 text-indigo-500" />
                    Podgląd Diffa Kodu (Unified Code Patch Diff)
                  </span>
                  <button
                    type="button"
                    onClick={() =>
                      void handleCopySignature(
                        `diff-${selectedPatch.patchId}`,
                        selectedPatch.unifiedDiffPatch,
                      )
                    }
                    className="text-[11px] font-mono text-indigo-600 dark:text-indigo-400 hover:underline cursor-pointer"
                  >
                    {copiedId === `diff-${selectedPatch.patchId}` ? 'Skopiowano diff!' : 'Kopiuj diff'}
                  </button>
                </div>
                <pre className="p-3 rounded-lg bg-slate-900 text-slate-100 font-mono text-[11px] overflow-x-auto max-h-48 leading-relaxed border border-slate-800">
                  {selectedPatch.unifiedDiffPatch}
                </pre>
              </div>

              {/* Deployment Receipt Banner (when deployed) */}
              {selectedPatch.deploymentReceiptSha256 && (
                <div className="p-3 rounded-lg bg-indigo-500/10 border border-indigo-500/30 flex flex-wrap items-center justify-between gap-2 text-xs font-mono">
                  <div className="space-y-0.5 min-w-0">
                    <div className="font-bold text-indigo-700 dark:text-indigo-300">
                      Pokwitowanie Wdrożenia (Deployment Receipt SHA-256)
                    </div>
                    <div className="text-[11px] text-slate-600 dark:text-slate-300 truncate">
                      {selectedPatch.deploymentReceiptSha256}
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={() =>
                      void handleCopySignature(
                        `deploy-${selectedPatch.patchId}`,
                        selectedPatch.deploymentReceiptSha256 ?? '',
                      )
                    }
                    className="px-2.5 py-1 text-[11px] rounded bg-indigo-600 text-white cursor-pointer shrink-0"
                  >
                    {copiedId === `deploy-${selectedPatch.patchId}` ? 'Skopiowano!' : 'Kopiuj SHA-256'}
                  </button>
                </div>
              )}

              {/* Peer Sign-Off Ledger */}
              <div className="space-y-2">
                <div className="flex items-center justify-between text-xs">
                  <h4 className="font-semibold text-slate-800 dark:text-slate-200 flex items-center gap-1.5">
                    <UserCheck className="w-4 h-4 text-emerald-500" />
                    Rejestr Podpisów Wzajemnej Weryfikacji (Peer Sign-Off Ledger:{' '}
                    {selectedPatch.peerSignOffs.filter((s) => s.verdict === 'approve').length}/
                    {selectedPatch.requiredApprovals} wymaganych)
                  </h4>
                </div>

                {selectedPatch.peerSignOffs.length === 0 ? (
                  <div className="p-3 rounded bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800 text-xs text-slate-500">
                    Brak podpisów Peer Sign-Off dla tego patcha. Złóż podpis poniżej jako inny agent lub uruchom automatyczny obieg Peer Review.
                  </div>
                ) : (
                  <div className="space-y-2">
                    {selectedPatch.peerSignOffs.map((sig) => (
                      <div
                        key={sig.signOffId}
                        className="p-3 rounded-lg bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800 space-y-1.5 text-xs"
                      >
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <div className="flex flex-wrap items-center gap-2">
                            {sig.verdict === 'approve' ? (
                              <span className="inline-flex items-center gap-1 px-2 py-0.5 text-[10px] font-mono font-bold rounded bg-emerald-500/15 text-emerald-700 dark:text-emerald-300 border border-emerald-500/30">
                                <Check className="w-3 h-3" />
                                SIGNED OFF (APPROVED)
                              </span>
                            ) : (
                              <span className="inline-flex items-center gap-1 px-2 py-0.5 text-[10px] font-mono font-bold rounded bg-red-500/15 text-red-700 dark:text-red-300 border border-red-500/30">
                                <XCircle className="w-3 h-3" />
                                CHANGES REQUESTED
                              </span>
                            )}
                            <span className="font-bold text-slate-900 dark:text-slate-100">
                              {sig.reviewerAgentName}
                            </span>
                            <span className="font-mono text-[11px] text-slate-500">
                              ({sig.reviewerAgentId} · {sig.reviewerRole})
                            </span>
                          </div>
                          <span className="text-[11px] font-mono text-slate-400">
                            {formatTimestamp(sig.reviewedAt)}
                          </span>
                        </div>

                        <p className="text-slate-700 dark:text-slate-300">{sig.reviewComment}</p>

                        <div className="flex flex-wrap items-center justify-between gap-2 pt-1 text-[10px] font-mono text-slate-500">
                          <span className="px-1.5 py-0.5 rounded bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-300">
                            {sig.securityChecklistPassed
                              ? '✓ Security Checklist Passed'
                              : '⚠ Security Flag Raised'}
                          </span>
                          <button
                            type="button"
                            onClick={() =>
                              void handleCopySignature(sig.signOffId, sig.signatureSha256)
                            }
                            className="text-indigo-600 dark:text-indigo-400 hover:underline cursor-pointer"
                            title={sig.signatureSha256}
                          >
                            {copiedId === sig.signOffId
                              ? 'Skopiowano SHA-256!'
                              : `SHA-256: ${sig.signatureSha256.slice(0, 16)}…`}
                          </button>
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </div>

              {/* Submit Peer Sign-Off Form */}
              {selectedPatch.status !== 'deployed' && (
                <form
                  onSubmit={(e) => void handleSubmitPeerSignOff(e)}
                  className="p-3.5 rounded-lg bg-white dark:bg-[#111827] border border-indigo-500/30 space-y-3"
                >
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <h4 className="text-xs font-bold uppercase tracking-wider text-indigo-600 dark:text-indigo-400 flex items-center gap-1.5">
                      <GitBranch className="w-3.5 h-3.5" />
                      Złóż Podpis Weryfikacyjny Agenta (Submit Peer Sign-Off)
                    </h4>
                    <span className="text-[10px] font-mono text-slate-500">
                      Reguła bezpieczeństwa: Autor ({selectedPatch.authorAgentId}) jest zablokowany przed self-sign-off
                    </span>
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
                    <label className="space-y-1">
                      <span className="font-medium text-slate-700 dark:text-slate-300">
                        Agent Weryfikujący (Peer Reviewer)
                      </span>
                      <select
                        value={reviewerAgentId}
                        onChange={(e) => setReviewerAgentId(e.target.value)}
                        className="w-full px-2.5 py-1.5 rounded bg-slate-50 dark:bg-[#0B0F17] border border-slate-300 dark:border-slate-700 font-mono"
                      >
                        {PEER_AGENT_DIRECTORY.map((peer) => (
                          <option key={peer.agentId} value={peer.agentId}>
                            {peer.agentName} ({peer.agentId})
                            {peer.agentId === selectedPatch.authorAgentId
                              ? ' [AUTOR - ZABLOKOWANY SELF-SIGNOFF]'
                              : ''}
                          </option>
                        ))}
                      </select>
                    </label>

                    <label className="space-y-1">
                      <span className="font-medium text-slate-700 dark:text-slate-300">
                        Decyzja Weryfikacyjna (Verdict)
                      </span>
                      <select
                        value={signOffVerdict}
                        onChange={(e) =>
                          setSignOffVerdict(
                            e.target.value as 'approve' | 'request_changes' | 'reject',
                          )
                        }
                        className="w-full px-2.5 py-1.5 rounded bg-slate-50 dark:bg-[#0B0F17] border border-slate-300 dark:border-slate-700 font-mono"
                      >
                        <option value="approve">APPROVE (Zatwierdź i złóż podpis SHA-256)</option>
                        <option value="request_changes">
                          REQUEST_CHANGES (Zablokuj wdrożenie i zażądaj poprawek)
                        </option>
                        <option value="reject">REJECT (Odrzuć patch ze względów bezpieczeństwa)</option>
                      </select>
                    </label>
                  </div>

                  <label className="inline-flex items-center gap-2 text-xs font-mono cursor-pointer">
                    <input
                      type="checkbox"
                      checked={securityChecklistPassed}
                      onChange={(e) => setSecurityChecklistPassed(e.target.checked)}
                    />
                    <span>
                      Potwierdzam zgodność z Write-Lease, brak wycieku sekretów oraz spójność kontraktów AST
                    </span>
                  </label>

                  <label className="block space-y-1 text-xs">
                    <span className="font-medium text-slate-700 dark:text-slate-300">
                      Komentarz weryfikacyjny (Review Comment)
                    </span>
                    <input
                      type="text"
                      required
                      value={signOffComment}
                      onChange={(e) => setSignOffComment(e.target.value)}
                      className="w-full px-2.5 py-1.5 rounded bg-slate-50 dark:bg-[#0B0F17] border border-slate-300 dark:border-slate-700"
                    />
                  </label>

                  <div className="flex justify-end">
                    <button
                      type="submit"
                      disabled={signOffBusy}
                      className="inline-flex items-center gap-1.5 px-3.5 py-1.5 text-xs font-semibold rounded bg-indigo-600 hover:bg-indigo-500 text-white disabled:opacity-50 cursor-pointer"
                    >
                      <UserCheck className="w-3.5 h-3.5" />
                      {signOffBusy ? 'Podpisywanie…' : 'Złóż Podpis Peer Sign-Off'}
                    </button>
                  </div>
                </form>
              )}
            </div>
          )}
        </div>
      </div>
    </section>
  )
}
