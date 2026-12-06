import {
  AlertCircle,
  CheckCircle2,
  History,
  MessageSquarePlus,
  MessageSquareText,
  Play,
  RefreshCw,
  Send,
  ShieldAlert,
  Square,
  Terminal,
  Users,
} from 'lucide-react'
import { type FormEvent, useCallback, useEffect, useMemo, useRef, useState } from 'react'

import { apiRequest, formatTimestamp } from '../lib/api'
import type {
  ApprovalRequestRecord,
  CollaborationSessionRecord,
  CollaborationStatus,
  InferenceProvidersResponse,
  InferenceProviderView,
  NavSection,
  SkillMeta,
} from '../types'

interface AgentCollaborationViewProps {
  refreshSignal: number
  onNavigate: (section: NavSection, entityId?: string) => void
}

const STATUS_FILTER_OPTIONS: Array<{ value: 'all' | CollaborationStatus; label: string }> = [
  { value: 'all', label: 'Wszystkie' },
  { value: 'running', label: 'W toku' },
  { value: 'awaiting_approval', label: 'Czeka na zgodę' },
  { value: 'succeeded', label: 'Zakończone' },
  { value: 'failed', label: 'Błąd' },
  { value: 'cancelled', label: 'Anulowane' },
]

export function AgentCollaborationView({ refreshSignal, onNavigate }: AgentCollaborationViewProps) {
  const [sessions, setSessions] = useState<CollaborationSessionRecord[]>([])
  const [selectedId, setSelectedId] = useState<string | null>(null)
  const [selectedDetail, setSelectedDetail] = useState<{
    session: CollaborationSessionRecord
    approvals: ApprovalRequestRecord[]
  } | null>(null)

  const [skills, setSkills] = useState<SkillMeta[]>([])
  const [toolGroups, setToolGroups] = useState<Array<{ group: string; tools: string[] }>>([])
  const [providers, setProviders] = useState<InferenceProviderView[]>([])
  const [defaultProviderId, setDefaultProviderId] = useState<string>('gemini-builtin')

  const [statusFilter, setStatusFilter] = useState<'all' | CollaborationStatus>('all')
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)
  const [feedback, setFeedback] = useState<string | null>(null)

  // New Collaboration Launcher state
  const [showNewForm, setShowNewForm] = useState(false)
  const [title, setTitle] = useState('Wspólny audyt bezpieczeństwa i plan refaktoryzacji architektury')
  const [problemPrompt, setProblemPrompt] = useState(
    'Zbadaj strukturę projektu przez narzędzia MCP, zidentyfikuj potencjalne wąskie gardła lub ryzyka konfiguracji, wymień dowody w pamięci współdzielonej i wypracuj uzgodniony plan działań.',
  )
  const [maxRounds, setMaxRounds] = useState<number>(2)
  const [maxTokenBudget, setMaxTokenBudget] = useState<number>(36000)
  const [selectedGroups, setSelectedGroups] = useState<string[]>([
    'environment',
    'files',
    'memory',
    'skills',
    'graph',
    'tasks',
  ])

  const [alphaName, setAlphaName] = useState('Agent Alpha')
  const [alphaRole, setAlphaRole] = useState('Architekt Systemowy i Analityk Hipotez')
  const [alphaPersona, setAlphaPersona] = useState(
    'Formułujesz precyzyjne hipotezy architektoniczne, wskazujesz pliki oraz narzędzia do sprawdzenia i syntetyzujesz ustalenia.',
  )
  const [alphaSkill, setAlphaSkill] = useState<string>('workspace-audit-protocol')
  const [alphaProvider, setAlphaProvider] = useState<string>('')
  const [alphaModel, setAlphaModel] = useState<string>('')

  const [betaName, setBetaName] = useState('Agent Beta')
  const [betaRole, setBetaRole] = useState('Inżynier Weryfikacji i Audytor Dowodów')
  const [betaPersona, setBetaPersona] = useState(
    'Weryfikujesz hipotezy Alpha za pomocą narzędzi MCP, sprawdzasz rzeczywiste dane w repozytorium i zapisujesz potwierdzone fakty w pamięci.',
  )
  const [betaSkill, setBetaSkill] = useState<string>('')
  const [betaProvider, setBetaProvider] = useState<string>('')
  const [betaModel, setBetaModel] = useState<string>('')

  const [launching, setLaunching] = useState(false)
  const [operatorMessage, setOperatorMessage] = useState('')
  const [sendingMessage, setSendingMessage] = useState(false)

  // Smart scroll-lock on the live collaboration stream
  const streamContainerRef = useRef<HTMLDivElement | null>(null)
  const [stickToBottom, setStickToBottom] = useState(true)

  const loadListAndMeta = useCallback(async () => {
    try {
      const [listRes, skillsRes, catRes, infRes] = await Promise.all([
        apiRequest<{ sessions: CollaborationSessionRecord[] }>('/api/collaborations'),
        apiRequest<{ skills: SkillMeta[] }>('/api/skills').catch(() => ({ skills: [] })),
        apiRequest<{ groups: Array<{ group: string; tools: string[] }> }>('/api/tools/catalog').catch(() => ({
          groups: [],
        })),
        apiRequest<InferenceProvidersResponse>('/api/inference/providers').catch(() => null),
      ])
      setSessions(listRes.sessions)
      setSkills(skillsRes.skills)
      setToolGroups(catRes.groups)
      if (infRes) {
        setProviders(infRes.providers)
        setDefaultProviderId(infRes.defaultProviderId)
      }
      setError(null)
      setSelectedId((prev) => prev ?? listRes.sessions[0]?.id ?? null)
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Nie udało się pobrać sesji współpracy agentów.')
    } finally {
      setLoading(false)
    }
  }, [])

  useEffect(() => {
    void loadListAndMeta()
  }, [loadListAndMeta, refreshSignal])

  const loadSessionDetail = useCallback(async (id: string) => {
    try {
      const res = await apiRequest<{
        session: CollaborationSessionRecord
        approvals: ApprovalRequestRecord[]
      }>(`/api/collaborations/${encodeURIComponent(id)}`)
      setSelectedDetail(res)
    } catch {
      // Preserve current view on transient network glitch
    }
  }, [])

  useEffect(() => {
    if (!selectedId) {
      setSelectedDetail(null)
      return
    }
    void loadSessionDetail(selectedId)
  }, [selectedId, refreshSignal, loadSessionDetail])

  // Reconcile active multi-agent session every 1.5s while non-terminal
  useEffect(() => {
    const st = selectedDetail?.session.status
    if (!selectedId || !st || ['succeeded', 'failed', 'cancelled'].includes(st)) return
    const timer = window.setInterval(() => {
      void loadSessionDetail(selectedId)
      void apiRequest<{ sessions: CollaborationSessionRecord[] }>('/api/collaborations')
        .then((r) => setSessions(r.sessions))
        .catch(() => undefined)
    }, 1500)
    return () => window.clearInterval(timer)
  }, [selectedId, selectedDetail?.session.status, loadSessionDetail])

  useEffect(() => {
    if (stickToBottom && streamContainerRef.current) {
      streamContainerRef.current.scrollTop = streamContainerRef.current.scrollHeight
    }
  }, [selectedDetail?.session.turns.length, stickToBottom])

  function handleStreamScroll() {
    const el = streamContainerRef.current
    if (!el) return
    const dist = el.scrollHeight - el.scrollTop - el.clientHeight
    setStickToBottom(dist < 40)
  }

  const filteredSessions = useMemo(() => {
    return sessions.filter((s) => (statusFilter === 'all' ? true : s.status === statusFilter))
  }, [sessions, statusFilter])

  function toggleGroup(group: string) {
    setSelectedGroups((prev) => (prev.includes(group) ? prev.filter((g) => g !== group) : [...prev, group]))
  }

  async function handleStartCollaboration(e: FormEvent) {
    e.preventDefault()
    setError(null)
    setFeedback(null)
    if (problemPrompt.trim().length < 6) {
      setError('Opisz problem do wspólnego rozwiązania przez obu agentów (min. 6 znaków).')
      return
    }
    setLaunching(true)
    try {
      const res = await apiRequest<{ session: CollaborationSessionRecord }>('/api/collaborations', {
        method: 'POST',
        body: {
          title: title.trim() || problemPrompt.trim().slice(0, 80),
          problemPrompt: problemPrompt.trim(),
          maxRounds,
          maxTokenBudget,
          allowedToolGroups: selectedGroups,
          agentAlpha: {
            name: alphaName.trim() || 'Agent Alpha',
            role: alphaRole.trim() || 'Architekt Systemowy',
            personaPrompt: alphaPersona.trim(),
            skillSlug: alphaSkill || null,
            providerId: alphaProvider || null,
            model: alphaModel.trim() || null,
          },
          agentBeta: {
            name: betaName.trim() || 'Agent Beta',
            role: betaRole.trim() || 'Inżynier Weryfikacji',
            personaPrompt: betaPersona.trim(),
            skillSlug: betaSkill || null,
            providerId: betaProvider || null,
            model: betaModel.trim() || null,
          },
        },
      })
      setShowNewForm(false)
      setSelectedId(res.session.id)
      setStickToBottom(true)
      await loadListAndMeta()
      await loadSessionDetail(res.session.id)
      setFeedback(`Rozpoczęto sesję współpracy ${res.session.id} (${res.session.agentAlpha.name} + ${res.session.agentBeta.name}).`)
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Nie udało się uruchomić sesji współpracy agentów.')
    } finally {
      setLaunching(false)
    }
  }

  async function handleSendOperatorMessage(e: FormEvent) {
    e.preventDefault()
    if (!selectedDetail || operatorMessage.trim().length < 2) return
    setSendingMessage(true)
    setError(null)
    try {
      const res = await apiRequest<{ session: CollaborationSessionRecord }>(
        `/api/collaborations/${encodeURIComponent(selectedDetail.session.id)}/message`,
        {
          method: 'POST',
          body: { message: operatorMessage.trim() },
        },
      )
      setOperatorMessage('')
      setSelectedDetail((prev) => (prev ? { ...prev, session: res.session } : prev))
      setStickToBottom(true)
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Nie udało się przekazać wskazówki do sesji.')
    } finally {
      setSendingMessage(false)
    }
  }

  async function handleCancelSession(collabId: string) {
    setError(null)
    try {
      const res = await apiRequest<{ session: CollaborationSessionRecord }>(
        `/api/collaborations/${encodeURIComponent(collabId)}/cancel`,
        { method: 'POST' },
      )
      setSelectedDetail((prev) => (prev && prev.session.id === collabId ? { ...prev, session: res.session } : prev))
      await loadListAndMeta()
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Nie udało się wysłać żądania anulowania współpracy.')
    }
  }

  async function handleInlineApproval(approvalId: string, decision: 'approved' | 'rejected') {
    setError(null)
    try {
      await apiRequest(`/api/approvals/${encodeURIComponent(approvalId)}/decide`, {
        method: 'POST',
        body: { decision },
      })
      if (selectedId) await loadSessionDetail(selectedId)
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Nie udało się zapisać decyzji na Bramce Zgód.')
    }
  }

  const activeSession = selectedDetail?.session ?? null
  const isSessionActive =
    activeSession !== null && ['queued', 'running', 'awaiting_approval', 'cancelling'].includes(activeSession.status)

  return (
    <div className="space-y-6">
      {/* Top Action Header */}
      <div className="bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800 rounded-lg p-5 flex flex-wrap items-center justify-between gap-4">
        <div className="space-y-1 min-w-0">
          <div className="flex items-center gap-2">
            <Users className="w-4 h-4 text-blue-600 dark:text-blue-400 shrink-0" />
            <h2 className="text-sm font-semibold">
              Współpraca Agentów na Żywo — współdzielona sesja MCP i wymiana rozumowania
            </h2>
          </div>
          <p className="text-xs text-slate-600 dark:text-slate-400">
            Dwa wyspecjalizowane agenty (Alpha i Beta) pracują naprzemiennie we wspólnej sesji serwerowej, współdzieląc narzędzia MCP, pamięć roboczą, Bramkę Zgód oraz syntezę końcową.
          </p>
        </div>

        <div className="flex items-center gap-2.5 shrink-0">
          <button
            type="button"
            onClick={() => void loadListAndMeta()}
            className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium rounded-md border border-slate-300 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800 whitespace-nowrap cursor-pointer"
          >
            <RefreshCw className="w-3.5 h-3.5" />
            Odśwież
          </button>
          <button
            type="button"
            onClick={() => setShowNewForm((v) => !v)}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium rounded-md bg-blue-600 hover:bg-blue-500 text-white whitespace-nowrap cursor-pointer"
          >
            <Play className="w-3.5 h-3.5" />
            {showNewForm ? 'Zamknij konfigurator sesji' : 'Nowa sesja dwóch agentów'}
          </button>
        </div>
      </div>

      {error && (
        <div role="alert" className="p-3.5 rounded-lg bg-red-50 dark:bg-red-950/30 border border-red-200 dark:border-red-900 text-xs text-red-700 dark:text-red-300 flex items-center justify-between gap-3">
          <span>{error}</span>
          <button type="button" onClick={() => setError(null)} className="underline shrink-0 cursor-pointer">
            Ukryj
          </button>
        </div>
      )}

      {feedback && (
        <div className="p-3.5 rounded-lg bg-emerald-50 dark:bg-emerald-950/30 border border-emerald-200 dark:border-emerald-900 text-xs text-emerald-800 dark:text-emerald-300 flex items-center justify-between gap-3">
          <span>{feedback}</span>
          <button type="button" onClick={() => setFeedback(null)} className="underline shrink-0 cursor-pointer">
            Ukryj
          </button>
        </div>
      )}

      {/* Dual-Agent Session Launcher */}
      {showNewForm && (
        <form
          onSubmit={handleStartCollaboration}
          className="bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800 rounded-lg p-5 space-y-5"
        >
          <div className="grid grid-cols-1 md:grid-cols-12 gap-4">
            <div className="md:col-span-6">
              <label htmlFor="collab-title" className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                Tytuł wspólnej sesji
              </label>
              <input
                id="collab-title"
                type="text"
                value={title}
                onChange={(e) => setTitle(e.target.value)}
                className="w-full px-3 py-2 text-xs rounded-md bg-slate-50 dark:bg-[#0B0F17] border border-slate-300 dark:border-slate-700"
              />
            </div>
            <div className="md:col-span-3">
              <label htmlFor="collab-rounds" className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                Rundy wymiany (1–8)
              </label>
              <input
                id="collab-rounds"
                type="number"
                min={1}
                max={8}
                value={maxRounds}
                onChange={(e) => setMaxRounds(Number.parseInt(e.target.value, 10) || 2)}
                className="w-full px-3 py-2 text-xs font-mono tabular-nums rounded-md bg-slate-50 dark:bg-[#0B0F17] border border-slate-300 dark:border-slate-700"
              />
            </div>
            <div className="md:col-span-3">
              <label htmlFor="collab-budget" className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                Wspólny budżet tokenów
              </label>
              <input
                id="collab-budget"
                type="number"
                min={2000}
                max={200000}
                step={2000}
                value={maxTokenBudget}
                onChange={(e) => setMaxTokenBudget(Number.parseInt(e.target.value, 10) || 36000)}
                className="w-full px-3 py-2 text-xs font-mono tabular-nums rounded-md bg-slate-50 dark:bg-[#0B0F17] border border-slate-300 dark:border-slate-700"
              />
            </div>
          </div>

          <div>
            <label htmlFor="collab-problem" className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
              Złożony problem do rozwiązania przez zespół Alpha + Beta
            </label>
            <textarea
              id="collab-problem"
              rows={3}
              value={problemPrompt}
              onChange={(e) => setProblemPrompt(e.target.value)}
              className="w-full px-3 py-2 text-xs rounded-md bg-slate-50 dark:bg-[#0B0F17] border border-slate-300 dark:border-slate-700"
            />
          </div>

          {/* Side-by-side Agent Alpha & Agent Beta Role Configuration */}
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-5 pt-2 border-t border-slate-200 dark:border-slate-800">
            {/* Agent Alpha */}
            <div className="space-y-3">
              <p className="text-xs font-semibold text-blue-600 dark:text-blue-400">
                Konfiguracja Agenta Alpha (inicjator rundy i syntezy)
              </p>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                <input
                  type="text"
                  aria-label="Nazwa Agenta Alpha"
                  value={alphaName}
                  onChange={(e) => setAlphaName(e.target.value)}
                  placeholder="Nazwa Agenta Alpha"
                  className="px-2.5 py-1.5 text-xs rounded-md bg-slate-50 dark:bg-[#0B0F17] border border-slate-300 dark:border-slate-700"
                />
                <input
                  type="text"
                  aria-label="Rola Agenta Alpha"
                  value={alphaRole}
                  onChange={(e) => setAlphaRole(e.target.value)}
                  placeholder="Rola, np. Architekt"
                  className="px-2.5 py-1.5 text-xs rounded-md bg-slate-50 dark:bg-[#0B0F17] border border-slate-300 dark:border-slate-700"
                />
              </div>
              <textarea
                rows={2}
                aria-label="Instrukcja roli Agenta Alpha"
                value={alphaPersona}
                onChange={(e) => setAlphaPersona(e.target.value)}
                className="w-full px-2.5 py-1.5 text-xs rounded-md bg-slate-50 dark:bg-[#0B0F17] border border-slate-300 dark:border-slate-700"
              />
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                <select
                  aria-label="Skill Agenta Alpha"
                  value={alphaSkill}
                  onChange={(e) => setAlphaSkill(e.target.value)}
                  className="px-2 py-1.5 text-xs rounded-md bg-slate-50 dark:bg-[#0B0F17] border border-slate-300 dark:border-slate-700"
                >
                  <option value="">(Brak skilla)</option>
                  {skills.map((s) => (
                    <option key={s.slug} value={s.slug}>
                      {s.name}
                    </option>
                  ))}
                </select>
                <select
                  aria-label="Dostawca AI Agenta Alpha"
                  value={alphaProvider}
                  onChange={(e) => setAlphaProvider(e.target.value)}
                  className="px-2 py-1.5 text-xs rounded-md bg-slate-50 dark:bg-[#0B0F17] border border-slate-300 dark:border-slate-700"
                >
                  <option value="">
                    Domyślny ({providers.find((p) => p.id === defaultProviderId)?.name ?? 'AI'})
                  </option>
                  {providers
                    .filter((p) => p.enabled)
                    .map((p) => (
                      <option key={p.id} value={p.id}>
                        {p.name}
                      </option>
                    ))}
                </select>
                <input
                  type="text"
                  aria-label="Model Agenta Alpha"
                  value={alphaModel}
                  onChange={(e) => setAlphaModel(e.target.value)}
                  placeholder="Model (opcjonalnie)"
                  className="px-2 py-1.5 text-xs font-mono rounded-md bg-slate-50 dark:bg-[#0B0F17] border border-slate-300 dark:border-slate-700"
                />
              </div>
            </div>

            {/* Agent Beta */}
            <div className="space-y-3">
              <p className="text-xs font-semibold text-emerald-600 dark:text-emerald-400">
                Konfiguracja Agenta Beta (weryfikator narzędziowy i krytyk)
              </p>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                <input
                  type="text"
                  aria-label="Nazwa Agenta Beta"
                  value={betaName}
                  onChange={(e) => setBetaName(e.target.value)}
                  placeholder="Nazwa Agenta Beta"
                  className="px-2.5 py-1.5 text-xs rounded-md bg-slate-50 dark:bg-[#0B0F17] border border-slate-300 dark:border-slate-700"
                />
                <input
                  type="text"
                  aria-label="Rola Agenta Beta"
                  value={betaRole}
                  onChange={(e) => setBetaRole(e.target.value)}
                  placeholder="Rola, np. Audytor"
                  className="px-2.5 py-1.5 text-xs rounded-md bg-slate-50 dark:bg-[#0B0F17] border border-slate-300 dark:border-slate-700"
                />
              </div>
              <textarea
                rows={2}
                aria-label="Instrukcja roli Agenta Beta"
                value={betaPersona}
                onChange={(e) => setBetaPersona(e.target.value)}
                className="w-full px-2.5 py-1.5 text-xs rounded-md bg-slate-50 dark:bg-[#0B0F17] border border-slate-300 dark:border-slate-700"
              />
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                <select
                  aria-label="Skill Agenta Beta"
                  value={betaSkill}
                  onChange={(e) => setBetaSkill(e.target.value)}
                  className="px-2 py-1.5 text-xs rounded-md bg-slate-50 dark:bg-[#0B0F17] border border-slate-300 dark:border-slate-700"
                >
                  <option value="">(Brak skilla)</option>
                  {skills.map((s) => (
                    <option key={s.slug} value={s.slug}>
                      {s.name}
                    </option>
                  ))}
                </select>
                <select
                  aria-label="Dostawca AI Agenta Beta"
                  value={betaProvider}
                  onChange={(e) => setBetaProvider(e.target.value)}
                  className="px-2 py-1.5 text-xs rounded-md bg-slate-50 dark:bg-[#0B0F17] border border-slate-300 dark:border-slate-700"
                >
                  <option value="">
                    Domyślny ({providers.find((p) => p.id === defaultProviderId)?.name ?? 'AI'})
                  </option>
                  {providers
                    .filter((p) => p.enabled)
                    .map((p) => (
                      <option key={p.id} value={p.id}>
                        {p.name}
                      </option>
                    ))}
                </select>
                <input
                  type="text"
                  aria-label="Model Agenta Beta"
                  value={betaModel}
                  onChange={(e) => setBetaModel(e.target.value)}
                  placeholder="Model (opcjonalnie)"
                  className="px-2 py-1.5 text-xs font-mono rounded-md bg-slate-50 dark:bg-[#0B0F17] border border-slate-300 dark:border-slate-700"
                />
              </div>
            </div>
          </div>

          {toolGroups.length > 0 && (
            <div className="pt-2 border-t border-slate-200 dark:border-slate-800">
              <p className="text-xs font-medium text-slate-700 dark:text-slate-300 mb-1.5">
                Współdzielone grupy narzędzi MCP dostępne dla obu agentów:
              </p>
              <div className="flex flex-wrap gap-1.5">
                {toolGroups.map((g) => {
                  const checked = selectedGroups.includes(g.group)
                  return (
                    <button
                      key={g.group}
                      type="button"
                      onClick={() => toggleGroup(g.group)}
                      className={`px-2.5 py-1 text-xs font-mono rounded border transition-colors cursor-pointer ${
                        checked
                          ? 'bg-blue-600/15 border-blue-500 text-blue-700 dark:text-blue-300'
                          : 'bg-slate-50 dark:bg-[#0B0F17] border-slate-300 dark:border-slate-700 text-slate-500'
                      }`}
                    >
                      {g.group} ({g.tools.length})
                    </button>
                  )
                })}
              </div>
            </div>
          )}

          <div className="flex justify-end gap-2 pt-2">
            <button
              type="button"
              onClick={() => setShowNewForm(false)}
              className="px-4 py-2 text-xs font-medium rounded-md border border-slate-300 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
            >
              Anuluj
            </button>
            <button
              type="submit"
              disabled={launching}
              className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-medium rounded-md bg-blue-600 hover:bg-blue-500 text-white disabled:opacity-50 cursor-pointer"
            >
              <Play className="w-3.5 h-3.5" />
              {launching ? 'Uruchamianie sesji…' : 'Rozpocznij współpracę Alpha + Beta'}
            </button>
          </div>
        </form>
      )}

      {/* Master-Detail: Sessions List (Left) & Shared Collaboration Room (Right) */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        <section className="lg:col-span-4 bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800 rounded-lg overflow-hidden">
          <div className="p-4 border-b border-slate-200 dark:border-slate-800 space-y-2.5">
            <h3 className="text-xs font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-400">
              Sesje współpracy ({sessions.length})
            </h3>
            <div className="flex flex-wrap gap-1">
              {STATUS_FILTER_OPTIONS.map((opt) => (
                <button
                  key={opt.value}
                  type="button"
                  onClick={() => setStatusFilter(opt.value)}
                  className={`px-2 py-1 text-xs rounded-md cursor-pointer ${
                    statusFilter === opt.value
                      ? 'bg-slate-900 text-white dark:bg-slate-100 dark:text-slate-900 font-medium'
                      : 'text-slate-600 dark:text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800'
                  }`}
                >
                  {opt.label}
                </button>
              ))}
            </div>
          </div>

          {loading ? (
            <div className="p-4 space-y-2">
              {[1, 2, 3].map((n) => (
                <div key={n} className="h-16 rounded bg-slate-100 dark:bg-slate-800 animate-pulse" />
              ))}
            </div>
          ) : filteredSessions.length === 0 ? (
            <div className="p-6 text-xs text-slate-500 dark:text-slate-400 space-y-3">
              <p>Brak sesji współpracy agentów dla wybranego filtra.</p>
              <button
                type="button"
                onClick={() => setShowNewForm(true)}
                className="px-3 py-1.5 rounded-md bg-blue-600 text-white font-medium cursor-pointer"
              >
                Utwórz pierwszą sesję Alpha + Beta
              </button>
            </div>
          ) : (
            <div className="divide-y divide-slate-200 dark:divide-slate-800 max-h-[600px] overflow-y-auto">
              {filteredSessions.map((item) => {
                const active = item.id === selectedId
                return (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => {
                      setSelectedId(item.id)
                      setStickToBottom(true)
                    }}
                    className={`w-full px-4 py-3.5 text-left transition-colors cursor-pointer ${
                      active ? 'bg-blue-50/70 dark:bg-blue-950/30' : 'hover:bg-slate-50 dark:hover:bg-slate-800/40'
                    }`}
                  >
                    <div className="flex items-start justify-between gap-2">
                      <p className="text-xs font-semibold line-clamp-1">{item.title}</p>
                      <span className="text-[11px] font-mono tabular-nums text-slate-500 dark:text-slate-400 shrink-0">
                        {item.status}
                      </span>
                    </div>
                    <p className="text-[11px] text-slate-600 dark:text-slate-400 mt-1 truncate">
                      {item.agentAlpha.name} ↔ {item.agentBeta.name}
                    </p>
                    <p className="text-[11px] font-mono tabular-nums text-slate-500 dark:text-slate-400 mt-0.5">
                      runda {item.currentRound}/{item.maxRounds} · {item.turns.length} wpisów · {item.tokensUsed} tok
                    </p>
                  </button>
                )
              })}
            </div>
          )}
        </section>

        {/* Active Collaboration Room */}
        <section className="lg:col-span-8 space-y-4">
          {!activeSession ? (
            <div className="bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800 rounded-lg p-8 text-sm text-slate-500 dark:text-slate-400">
              Wybierz sesję współpracy po lewej stronie lub skonfiguruj nową parę agentów Alpha + Beta.
            </div>
          ) : (
            <div className="bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800 rounded-lg p-5 space-y-5">
              {/* Session Header */}
              <div className="flex flex-wrap items-start justify-between gap-4 pb-4 border-b border-slate-200 dark:border-slate-800">
                <div className="space-y-1 min-w-0">
                  <h3 className="text-base font-semibold break-words">{activeSession.title}</h3>
                  <p className="text-xs text-slate-600 dark:text-slate-300">
                    <span className="font-semibold text-blue-600 dark:text-blue-400">{activeSession.agentAlpha.name}</span>{' '}
                    ({activeSession.agentAlpha.role}) ↔{' '}
                    <span className="font-semibold text-emerald-600 dark:text-emerald-400">{activeSession.agentBeta.name}</span>{' '}
                    ({activeSession.agentBeta.role})
                  </p>
                  <p className="text-xs font-mono tabular-nums text-slate-500 dark:text-slate-400">
                    ID: {activeSession.id} · Sesja MCP: {activeSession.sessionId} · Stan: <strong>{activeSession.status}</strong> · Runda:{' '}
                    {activeSession.currentRound}/{activeSession.maxRounds} · Tokeny: {activeSession.tokensUsed}/
                    {activeSession.maxTokenBudget}
                  </p>
                </div>

                <div className="flex flex-wrap items-center gap-2 shrink-0">
                  <button
                    type="button"
                    onClick={() => onNavigate('interaction-log', activeSession.id)}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-md border border-slate-300 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800 whitespace-nowrap cursor-pointer"
                  >
                    <MessageSquareText className="w-3.5 h-3.5 text-blue-600 dark:text-blue-400" />
                    Log Interakcji ({activeSession.id})
                  </button>
                  <button
                    type="button"
                    onClick={() => onNavigate('timeline', activeSession.sessionId)}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-md border border-slate-300 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800 whitespace-nowrap cursor-pointer"
                  >
                    <History className="w-3.5 h-3.5 text-blue-600 dark:text-blue-400" />
                    Oś czasu (Timeline)
                  </button>

                  {isSessionActive && (
                    <button
                      type="button"
                      disabled={activeSession.status === 'cancelling'}
                      onClick={() => void handleCancelSession(activeSession.id)}
                      className="inline-flex items-center gap-1 px-3 py-1.5 text-xs font-medium rounded-md bg-red-600 hover:bg-red-500 text-white disabled:opacity-50 whitespace-nowrap cursor-pointer"
                    >
                      <Square className="w-3.5 h-3.5" />
                      {activeSession.status === 'cancelling' ? 'Zatrzymywanie (cancelling)…' : 'Anuluj współpracę'}
                    </button>
                  )}
                </div>
              </div>

              {/* Problem Prompt */}
              <div className="p-3 rounded-md bg-slate-50 dark:bg-[#0B0F17] border border-slate-200 dark:border-slate-800 text-xs">
                <span className="font-semibold text-slate-700 dark:text-slate-300">Wspólny cel sesji: </span>
                <span className="text-slate-600 dark:text-slate-400 whitespace-pre-wrap">{activeSession.problemPrompt}</span>
              </div>

              {/* Inline Approval Gate if awaiting_approval */}
              {activeSession.status === 'awaiting_approval' && activeSession.pendingApprovalId && (
                <div className="p-4 rounded-md bg-amber-50 dark:bg-amber-950/30 border border-amber-300 dark:border-amber-800 space-y-3">
                  <div className="flex items-start gap-2.5">
                    <ShieldAlert className="w-5 h-5 text-amber-600 dark:text-amber-400 shrink-0 mt-0.5" />
                    <div className="text-xs space-y-1">
                      <p className="font-semibold text-slate-900 dark:text-slate-100">
                        Współpraca wstrzymana na Bramce Zgód ({activeSession.pendingApprovalId})
                      </p>
                      {(selectedDetail?.approvals ?? [])
                        .filter((a) => a.id === activeSession.pendingApprovalId)
                        .map((a) => (
                          <div key={a.id} className="space-y-1 text-slate-700 dark:text-slate-300">
                            <p>{a.reason}</p>
                            <p className="font-mono break-all">
                              Agent: {a.agent} · Narzędzie: {a.tool} · sha256:{a.paramsHash.slice(0, 14)} · Argumenty:{' '}
                              {a.argsSummary}
                            </p>
                          </div>
                        ))}
                    </div>
                  </div>
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={() => void handleInlineApproval(activeSession.pendingApprovalId!, 'approved')}
                      className="px-3 py-1.5 text-xs font-medium rounded-md bg-emerald-600 hover:bg-emerald-500 text-white cursor-pointer"
                    >
                      Zatwierdź i wznów współpracę
                    </button>
                    <button
                      type="button"
                      onClick={() => void handleInlineApproval(activeSession.pendingApprovalId!, 'rejected')}
                      className="px-3 py-1.5 text-xs font-medium rounded-md bg-red-600 hover:bg-red-500 text-white cursor-pointer"
                    >
                      Odrzuć wywołanie narzędzia
                    </button>
                  </div>
                </div>
              )}

              {activeSession.errorReason && (
                <div className="p-3.5 rounded-md bg-red-50 dark:bg-red-950/30 border border-red-200 dark:border-red-900 text-xs text-red-700 dark:text-red-300 flex items-start gap-2">
                  <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
                  <div>
                    <p className="font-semibold">Przyczyna przerwania współpracy:</p>
                    <p className="mt-0.5 break-words">{activeSession.errorReason}</p>
                  </div>
                </div>
              )}

              {/* Chronological Multi-Agent Dialogue & Tool Exchange Stream */}
              <div className="space-y-2">
                <div className="flex items-center justify-between gap-2 text-xs">
                  <h4 className="font-semibold text-slate-700 dark:text-slate-300">
                    Strumień wymiany rozumowania i narzędzi MCP ({activeSession.turns.length})
                  </h4>
                  {!stickToBottom && (
                    <button
                      type="button"
                      onClick={() => setStickToBottom(true)}
                      className="text-blue-600 dark:text-blue-400 underline cursor-pointer"
                    >
                      Przewiń do najnowszych wpisów
                    </button>
                  )}
                </div>

                <div
                  ref={streamContainerRef}
                  onScroll={handleStreamScroll}
                  className="max-h-[460px] overflow-y-auto rounded-md bg-slate-50 dark:bg-[#0B0F17] border border-slate-200 dark:border-slate-800 p-4 space-y-3 select-text"
                >
                  {activeSession.turns.length === 0 ? (
                    <p className="text-xs text-slate-500 dark:text-slate-400">
                      Inicjalizacja wspólnej sesji MCP dla agentów…
                    </p>
                  ) : (
                    activeSession.turns.map((turn) => {
                      const isAlpha = turn.speaker === 'alpha'
                      const isBeta = turn.speaker === 'beta'
                      const isOperator = turn.speaker === 'operator'
                      const isTool = turn.kind === 'tool_call' || turn.kind === 'tool_result'
                      const speakerColor = isAlpha
                        ? 'text-blue-700 dark:text-blue-400'
                        : isBeta
                          ? 'text-emerald-700 dark:text-emerald-400'
                          : isOperator
                            ? 'text-amber-700 dark:text-amber-400'
                            : 'text-slate-600 dark:text-slate-400'

                      return (
                        <div
                          key={turn.index}
                          className="p-3.5 rounded-md bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800 space-y-1.5 text-xs"
                        >
                          <div className="flex flex-wrap items-center justify-between gap-2">
                            <div className="flex items-center gap-2">
                              {isTool && <Terminal className="w-3.5 h-3.5 text-slate-400 shrink-0" />}
                              <span className={`font-semibold ${speakerColor}`}>{turn.speakerName}</span>
                              <span className="text-slate-400">·</span>
                              <span className="font-mono text-[11px] text-slate-500 dark:text-slate-400">
                                runda {turn.round} · {turn.kind}
                                {turn.tool ? ` (${turn.tool})` : ''}
                              </span>
                            </div>
                            <span className="font-mono tabular-nums text-[11px] text-slate-400">
                              {formatTimestamp(turn.ts)}
                              {turn.durationMs !== undefined ? ` · ${turn.durationMs} ms` : ''}
                              {turn.tokens ? ` · ${turn.tokens} tok` : ''}
                            </span>
                          </div>

                          {turn.argsSummary && (
                            <pre className="p-2 rounded bg-slate-900 text-slate-200 font-mono text-[11px] overflow-x-auto whitespace-pre-wrap break-all">
                              args: {turn.argsSummary}
                            </pre>
                          )}

                          <div
                            className={
                              isTool
                                ? 'p-2.5 rounded bg-slate-900 text-slate-100 font-mono text-[11px] overflow-x-auto whitespace-pre-wrap break-words max-h-52 overflow-y-auto'
                                : 'text-slate-700 dark:text-slate-200 whitespace-pre-wrap leading-relaxed break-words'
                            }
                          >
                            {turn.content}
                          </div>
                        </div>
                      )
                    })
                  )}
                </div>
              </div>

              {/* Final Shared Synthesis */}
              {activeSession.sharedSynthesis && (
                <div className="p-4 rounded-md bg-emerald-50/70 dark:bg-emerald-950/25 border border-emerald-300 dark:border-emerald-800 space-y-2 text-xs">
                  <div className="flex items-center gap-2 font-semibold text-emerald-900 dark:text-emerald-300">
                    <CheckCircle2 className="w-4 h-4 shrink-0" />
                    <span>Uzgodniona synteza końcowa zespołu ({activeSession.agentAlpha.name} + {activeSession.agentBeta.name})</span>
                  </div>
                  <div className="text-slate-800 dark:text-slate-200 whitespace-pre-wrap leading-relaxed">
                    {activeSession.sharedSynthesis}
                  </div>
                </div>
              )}

              {/* Live Mid-Session Operator Steering Bar */}
              <form onSubmit={handleSendOperatorMessage} className="pt-3 border-t border-slate-200 dark:border-slate-800 flex items-center gap-2">
                <MessageSquarePlus className="w-4 h-4 text-slate-400 shrink-0" />
                <label htmlFor="collab-operator-note" className="sr-only">
                  Wskazówka operatora dla współpracujących agentów
                </label>
                <input
                  id="collab-operator-note"
                  type="text"
                  value={operatorMessage}
                  onChange={(e) => setOperatorMessage(e.target.value)}
                  disabled={!isSessionActive}
                  placeholder={
                    isSessionActive
                      ? 'Wstrzyknij wskazówkę lub dodatkowe ograniczenie dla kolejnej tury agenta…'
                      : 'Sesja zakończona — wskazówki na żywo dostępne podczas aktywnej współpracy'
                  }
                  className="flex-1 px-3 py-2 text-xs rounded-md bg-slate-50 dark:bg-[#0B0F17] border border-slate-300 dark:border-slate-700 disabled:opacity-50"
                />
                <button
                  type="submit"
                  disabled={!isSessionActive || sendingMessage || operatorMessage.trim().length < 2}
                  className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium rounded-md bg-blue-600 hover:bg-blue-500 text-white disabled:opacity-50 whitespace-nowrap shrink-0 cursor-pointer"
                >
                  <Send className="w-3.5 h-3.5" />
                  Wyślij wskazówkę
                </button>
              </form>
            </div>
          )}
        </section>
      </div>
    </div>
  )
}
