import { __t } from '../lib/i18n'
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
  { value: 'all', label: __t('wszystkie-h9h1as') },
  { value: 'running', label: __t('w-toku-9dycib') },
  { value: 'awaiting_approval', label: __t('czeka-na-zgode-h2b9nv') },
  { value: 'succeeded', label: __t('zakonczone-twvbi5') },
  { value: 'failed', label: __t('blad-nm8izw') },
  { value: 'cancelled', label: __t('anulowane-mn4s6x') },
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
  const [title, setTitle] = useState(__t('wspolny-audyt-bezpieczenstwa-i-plan-x4akaf'))
  const [problemPrompt, setProblemPrompt] = useState(
    __t('zbadaj-strukture-projektu-przez-narzedzia-j4qbsf'),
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
  const [alphaRole, setAlphaRole] = useState(__t('architekt-systemowy-i-analityk-hipotez-e1iq85'))
  const [alphaPersona, setAlphaPersona] = useState(
    __t('formulujesz-precyzyjne-hipotezy-architektoniczne-rmiihq'),
  )
  const [alphaSkill, setAlphaSkill] = useState<string>('workspace-audit-protocol')
  const [alphaProvider, setAlphaProvider] = useState<string>('')
  const [alphaModel, setAlphaModel] = useState<string>('')

  const [betaName, setBetaName] = useState('Agent Beta')
  const [betaRole, setBetaRole] = useState(__t('inzynier-weryfikacji-i-audytor-dowodow-rwshlp'))
  const [betaPersona, setBetaPersona] = useState(
    __t('weryfikujesz-hipotezy-alpha-za-pomoca-52jk57'),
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
      setError(err instanceof Error ? err.message : __t('nie-udalo-sie-pobrac-sesji-l2k6az'))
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
      setError(__t('opisz-problem-do-wspolnego-rozwiazania-k8yw08'))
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
            role: alphaRole.trim() || __t('architekt-systemowy-h6eh1a'),
            personaPrompt: alphaPersona.trim(),
            skillSlug: alphaSkill || null,
            providerId: alphaProvider || null,
            model: alphaModel.trim() || null,
          },
          agentBeta: {
            name: betaName.trim() || 'Agent Beta',
            role: betaRole.trim() || __t('inzynier-weryfikacji-hjghtv'),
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
      setFeedback(__t('rozpoczeto-sesje-wspolpracy-0-1-mkprmx', { 0: res.session.id, 1: res.session.agentAlpha.name, 2: res.session.agentBeta.name }))
    } catch (err) {
      setError(err instanceof Error ? err.message : __t('nie-udalo-sie-uruchomic-sesji-obsykp'))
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
      setError(err instanceof Error ? err.message : __t('nie-udalo-sie-przekazac-wskazowki-4b3mkb'))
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
      setError(err instanceof Error ? err.message : __t('nie-udalo-sie-wyslac-zadania-40s3u3'))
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
      setError(err instanceof Error ? err.message : __t('nie-udalo-sie-zapisac-decyzji-6nro1t'))
    }
  }

  const activeSession = selectedDetail?.session ?? null
  const isSessionActive =
    activeSession !== null && ['queued', 'running', 'awaiting_approval', 'cancelling'].includes(activeSession.status)

  return (
    <div className="space-y-6">
      {/* Top Action Header */}
      <div className="bg-surface border border-line rounded-lg p-5 flex flex-wrap items-center justify-between gap-4">
        <div className="space-y-1 min-w-0">
          <div className="flex items-center gap-2">
            <Users className="w-4 h-4 text-accent shrink-0" />
            <h2 className="text-sm font-semibold">
              {__t('wspolpraca-agentow-na-zywo-wspoldzielona-kiv6ah')}</h2>
          </div>
          <p className="text-xs text-ink">
            {__t('dwa-wyspecjalizowane-agenty-alpha-i-cdb9tm')}</p>
        </div>

        <div className="flex min-w-0 flex-wrap items-center gap-2.5">
          <button
            type="button"
            onClick={() => void loadListAndMeta()}
            className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium rounded-md border border-line hover:bg-raised whitespace-nowrap cursor-pointer"
          >
            <RefreshCw className="w-3.5 h-3.5" />
            {__t('odswiez-rx68qi')}{' '}</button>
          <button
            type="button"
            onClick={() => setShowNewForm((v) => !v)}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium rounded-md bg-accent hover:bg-accent text-on-accent whitespace-nowrap cursor-pointer"
          >
            <Play className="w-3.5 h-3.5" />
            {showNewForm ? __t('zamknij-konfigurator-sesji-ge7rs6') : __t('nowa-sesja-dwoch-agentow-f0eqp8')}
          </button>
        </div>
      </div>

      {error && (
        <div role="alert" className="p-3.5 rounded-lg bg-danger-soft border border-danger-soft text-xs text-ink flex items-center justify-between gap-3">
          <span>{error}</span>
          <button type="button" onClick={() => setError(null)} className="underline shrink-0 cursor-pointer">
            {__t('ukryj-c7lkb2')}</button>
        </div>
      )}

      {feedback && (
        <div className="p-3.5 rounded-lg bg-ok-soft border border-ok-soft text-xs text-ink flex items-center justify-between gap-3">
          <span>{feedback}</span>
          <button type="button" onClick={() => setFeedback(null)} className="underline shrink-0 cursor-pointer">
            {__t('ukryj-c7lkb2')}</button>
        </div>
      )}

      {/* Dual-Agent Session Launcher */}
      {showNewForm && (
        <form
          onSubmit={handleStartCollaboration}
          className="bg-surface border border-line rounded-lg p-5 space-y-5"
        >
          <div className="grid grid-cols-1 md:grid-cols-12 gap-4">
            <div className="md:col-span-6">
              <label htmlFor="collab-title" className="block text-xs font-medium text-ink mb-1">
                {__t('tytul-wspolnej-sesji-xjohil')}</label>
              <input aria-label={__t('wszystkie-h9h1as')}
                id="collab-title"
                type="text"
                value={title}
                onChange={(e) => setTitle(e.target.value)}
                className="w-full px-3 py-2 text-xs rounded-md bg-raised border border-line"
              />
            </div>
            <div className="md:col-span-3">
              <label htmlFor="collab-rounds" className="block text-xs font-medium text-ink mb-1">
                {__t('rundy-wymiany-1-8-l2egh6')}</label>
              <input aria-label={__t('rundy-wymiany-1-8-l2egh6')}
                id="collab-rounds"
                type="number"
                min={1}
                max={8}
                value={maxRounds}
                onChange={(e) => setMaxRounds(Number.parseInt(e.target.value, 10) || 2)}
                className="w-full px-3 py-2 text-xs font-mono tabular-nums rounded-md bg-raised border border-line"
              />
            </div>
            <div className="md:col-span-3">
              <label htmlFor="collab-budget" className="block text-xs font-medium text-ink mb-1">
                {__t('wspolny-budzet-tokenow-crmuiy')}</label>
              <input aria-label={__t('wspolny-budzet-tokenow-crmuiy')}
                id="collab-budget"
                type="number"
                min={2000}
                max={200000}
                step={2000}
                value={maxTokenBudget}
                onChange={(e) => setMaxTokenBudget(Number.parseInt(e.target.value, 10) || 36000)}
                className="w-full px-3 py-2 text-xs font-mono tabular-nums rounded-md bg-raised border border-line"
              />
            </div>
          </div>

          <div>
            <label htmlFor="collab-problem" className="block text-xs font-medium text-ink mb-1">
              {__t('zlozony-problem-do-rozwiazania-przez-w3yvm8')}</label>
            <textarea aria-label={__t('zlozony-problem-do-rozwiazania-przez-w3yvm8')}
              id="collab-problem"
              rows={3}
              value={problemPrompt}
              onChange={(e) => setProblemPrompt(e.target.value)}
              className="w-full px-3 py-2 text-xs rounded-md bg-raised border border-line"
            />
          </div>

          {/* Side-by-side Agent Alpha & Agent Beta Role Configuration */}
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-5 pt-2 border-t border-line">
            {/* Agent Alpha */}
            <div className="space-y-3">
              <p className="text-xs font-semibold text-accent">
                {__t('konfiguracja-agenta-alpha-inicjator-rundy-9wotzq')}</p>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                <input
                  type="text"
                  aria-label={__t('nazwa-agenta-alpha-fp5wbq')}
                  value={alphaName}
                  onChange={(e) => setAlphaName(e.target.value)}
                  placeholder={__t('nazwa-agenta-alpha-fp5wbq')}
                  className="px-2.5 py-1.5 text-xs rounded-md bg-raised border border-line"
                />
                <input
                  type="text"
                  aria-label={__t('rola-agenta-alpha-do9nz7')}
                  value={alphaRole}
                  onChange={(e) => setAlphaRole(e.target.value)}
                  placeholder={__t('rola-np-architekt-ghkbw8')}
                  className="px-2.5 py-1.5 text-xs rounded-md bg-raised border border-line"
                />
              </div>
              <textarea
                rows={2}
                aria-label={__t('instrukcja-roli-agenta-alpha-0tjc53')}
                value={alphaPersona}
                onChange={(e) => setAlphaPersona(e.target.value)}
                className="w-full px-2.5 py-1.5 text-xs rounded-md bg-raised border border-line"
              />
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                <select
                  aria-label={__t('skill-agenta-alpha-91fe66')}
                  value={alphaSkill}
                  onChange={(e) => setAlphaSkill(e.target.value)}
                  className="px-2 py-1.5 text-xs rounded-md bg-raised border border-line"
                >
                  <option value="">{__t('brak-skilla-zugtzs')}</option>
                  {skills.map((s) => (
                    <option key={s.slug} value={s.slug}>
                      {s.name}
                    </option>
                  ))}
                </select>
                <select
                  aria-label={__t('dostawca-ai-agenta-alpha-6da3y5')}
                  value={alphaProvider}
                  onChange={(e) => setAlphaProvider(e.target.value)}
                  className="px-2 py-1.5 text-xs rounded-md bg-raised border border-line"
                >
                  <option value="">
                    {__t('domyslny-4jh7ec')}{providers.find((p) => p.id === defaultProviderId)?.name ?? 'AI'})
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
                  aria-label={__t('model-agenta-alpha-lm0to2')}
                  value={alphaModel}
                  onChange={(e) => setAlphaModel(e.target.value)}
                  placeholder={__t('model-opcjonalnie-dpkw1n')}
                  className="px-2 py-1.5 text-xs font-mono rounded-md bg-raised border border-line"
                />
              </div>
            </div>

            {/* Agent Beta */}
            <div className="space-y-3">
              <p className="text-xs font-semibold text-ok">
                {__t('konfiguracja-agenta-beta-weryfikator-narzedziowy-w9dh7m')}</p>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                <input
                  type="text"
                  aria-label={__t('nazwa-agenta-beta-gs2sbg')}
                  value={betaName}
                  onChange={(e) => setBetaName(e.target.value)}
                  placeholder={__t('nazwa-agenta-beta-gs2sbg')}
                  className="px-2.5 py-1.5 text-xs rounded-md bg-raised border border-line"
                />
                <input
                  type="text"
                  aria-label={__t('rola-agenta-beta-kwpsb3')}
                  value={betaRole}
                  onChange={(e) => setBetaRole(e.target.value)}
                  placeholder={__t('rola-np-audytor-mnxk15')}
                  className="px-2.5 py-1.5 text-xs rounded-md bg-raised border border-line"
                />
              </div>
              <textarea
                rows={2}
                aria-label={__t('instrukcja-roli-agenta-beta-q65voj')}
                value={betaPersona}
                onChange={(e) => setBetaPersona(e.target.value)}
                className="w-full px-2.5 py-1.5 text-xs rounded-md bg-raised border border-line"
              />
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                <select
                  aria-label={__t('skill-agenta-beta-q282g4')}
                  value={betaSkill}
                  onChange={(e) => setBetaSkill(e.target.value)}
                  className="px-2 py-1.5 text-xs rounded-md bg-raised border border-line"
                >
                  <option value="">{__t('brak-skilla-zugtzs')}</option>
                  {skills.map((s) => (
                    <option key={s.slug} value={s.slug}>
                      {s.name}
                    </option>
                  ))}
                </select>
                <select
                  aria-label={__t('dostawca-ai-agenta-beta-b0n0pt')}
                  value={betaProvider}
                  onChange={(e) => setBetaProvider(e.target.value)}
                  className="px-2 py-1.5 text-xs rounded-md bg-raised border border-line"
                >
                  <option value="">
                    {__t('domyslny-4jh7ec')}{providers.find((p) => p.id === defaultProviderId)?.name ?? 'AI'})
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
                  aria-label={__t('model-agenta-beta-q767mg')}
                  value={betaModel}
                  onChange={(e) => setBetaModel(e.target.value)}
                  placeholder={__t('model-opcjonalnie-dpkw1n')}
                  className="px-2 py-1.5 text-xs font-mono rounded-md bg-raised border border-line"
                />
              </div>
            </div>
          </div>

          {toolGroups.length > 0 && (
            <div className="pt-2 border-t border-line">
              <p className="text-xs font-medium text-ink mb-1.5">
                {__t('wspoldzielone-grupy-narzedzi-mcp-dostepne-o9i310')}</p>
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
                          ? 'bg-accent/15 border-accent text-accent'
                          : 'bg-raised border-line text-muted-ink'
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
              className="px-4 py-2 text-xs font-medium rounded-md border border-line hover:bg-raised cursor-pointer"
            >
              {__t('anuluj-kr93jw')}</button>
            <button
              type="submit"
              disabled={launching}
              className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-medium rounded-md bg-accent hover:bg-accent text-on-accent disabled:grayscale disabled:cursor-not-allowed cursor-pointer"
            >
              <Play className="w-3.5 h-3.5" />
              {launching ? __t('uruchamianie-sesji-yplta0') : __t('rozpocznij-wspolprace-alpha-beta-a40f50')}
            </button>
          </div>
        </form>
      )}

      {/* Master-Detail: Sessions List (Left) & Shared Collaboration Room (Right) */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        <section className="lg:col-span-4 bg-surface border border-line rounded-lg overflow-hidden">
          <div className="p-4 border-b border-line space-y-2.5">
            <h3 className="text-xs font-semibold uppercase tracking-wider text-muted-ink">
              {__t('sesje-wspolpracy-pxivi1')}{sessions.length})
            </h3>
            <div className="flex flex-wrap gap-1">
              {STATUS_FILTER_OPTIONS.map((opt) => (
                <button
                  key={opt.value}
                  type="button"
                  onClick={() => setStatusFilter(opt.value)}
                  className={`px-2 py-1 text-xs rounded-md cursor-pointer ${
                    statusFilter === opt.value
                      ? 'bg-raised text-ink font-medium'
                      : 'text-ink hover:bg-raised'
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
                <div key={n} className="h-16 rounded bg-raised animate-pulse" />
              ))}
            </div>
          ) : filteredSessions.length === 0 ? (
            <div className="p-6 text-xs text-muted-ink space-y-3">
              <p>{__t('brak-sesji-wspolpracy-agentow-dla-9s4oc1')}</p>
              <button
                type="button"
                onClick={() => setShowNewForm(true)}
                className="px-3 py-1.5 rounded-md bg-accent text-on-accent font-medium cursor-pointer"
              >
                {__t('utworz-pierwsza-sesje-alpha-beta-0j677u')}</button>
            </div>
          ) : (
            <div className="divide-y divide-line max-h-[600px] overflow-y-auto">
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
                      active ? 'bg-accent-soft/70' : 'hover:bg-raised'
                    }`}
                  >
                    <div className="flex items-start justify-between gap-2">
                      <p className="text-xs font-semibold line-clamp-1">{item.title}</p>
                      <span className="text-xs font-mono tabular-nums text-muted-ink shrink-0">
                        {item.status}
                      </span>
                    </div>
                    <p className="text-xs text-ink mt-1 truncate">
                      {item.agentAlpha.name} ↔ {item.agentBeta.name}
                    </p>
                    <p className="text-xs font-mono tabular-nums text-muted-ink mt-0.5">
                      {__t('runda-xb9781')}{' '}{item.currentRound}/{item.maxRounds} · {item.turns.length} {__t('wpisow-g4vhf1')}{' '}{item.tokensUsed} tok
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
            <div className="bg-surface border border-line rounded-lg p-8 text-sm text-muted-ink">
              {__t('wybierz-sesje-wspolpracy-po-lewej-92lkbk')}</div>
          ) : (
            <div className="bg-surface border border-line rounded-lg p-5 space-y-5">
              {/* Session Header */}
              <div className="flex flex-wrap items-start justify-between gap-4 pb-4 border-b border-line">
                <div className="space-y-1 min-w-0">
                  <h3 className="text-base font-semibold break-words">{activeSession.title}</h3>
                  <p className="text-xs text-ink">
                    <span className="font-semibold text-accent">{activeSession.agentAlpha.name}</span>{' '}
                    ({activeSession.agentAlpha.role}) ↔{' '}
                    <span className="font-semibold text-ok">{activeSession.agentBeta.name}</span>{' '}
                    ({activeSession.agentBeta.role})
                  </p>
                  <p className="text-xs font-mono tabular-nums text-muted-ink">
                    ID: {activeSession.id} {__t('sesja-mcp-s47jhw')}{' '}{activeSession.sessionId} {__t('stan-2um64k')}{' '}<strong>{activeSession.status}</strong> {__t('runda-scxsg2')}{' '}
                    {activeSession.currentRound}/{activeSession.maxRounds} {__t('tokeny-7hykz4')}{' '}{activeSession.tokensUsed}/
                    {activeSession.maxTokenBudget}
                  </p>
                </div>

                <div className="flex min-w-0 flex-wrap items-center gap-2">
                  <button
                    type="button"
                    onClick={() => onNavigate('interaction-log', activeSession.id)}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-md border border-line hover:bg-raised whitespace-nowrap cursor-pointer"
                  >
                    <MessageSquareText className="w-3.5 h-3.5 text-accent" />
                    {__t('log-interakcji-9votx5')}{activeSession.id})
                  </button>
                  <button
                    type="button"
                    onClick={() => onNavigate('timeline', activeSession.sessionId)}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-md border border-line hover:bg-raised whitespace-nowrap cursor-pointer"
                  >
                    <History className="w-3.5 h-3.5 text-accent" />
                    {__t('os-czasu-timeline-t0ts2f')}{' '}</button>

                  {isSessionActive && (
                    <button
                      type="button"
                      disabled={activeSession.status === 'cancelling'}
                      onClick={() => void handleCancelSession(activeSession.id)}
                      className="inline-flex items-center gap-1 px-3 py-1.5 text-xs font-medium rounded-md bg-danger hover:bg-danger text-on-accent disabled:grayscale disabled:cursor-not-allowed whitespace-nowrap cursor-pointer"
                    >
                      <Square className="w-3.5 h-3.5" />
                      {activeSession.status === 'cancelling' ? __t('zatrzymywanie-cancelling-xbo4t6') : __t('anuluj-wspolprace-k6gaew')}
                    </button>
                  )}
                </div>
              </div>

              {/* Problem Prompt */}
              <div className="p-3 rounded-md bg-raised border border-line text-xs">
                <span className="font-semibold text-ink">{__t('wspolny-cel-sesji-35fxfz')}</span>
                <span className="text-ink whitespace-pre-wrap">{activeSession.problemPrompt}</span>
              </div>

              {/* Inline Approval Gate if awaiting_approval */}
              {activeSession.status === 'awaiting_approval' && activeSession.pendingApprovalId && (
                <div className="p-4 rounded-md bg-warn-soft border border-warn space-y-3">
                  <div className="flex items-start gap-2.5">
                    <ShieldAlert className="w-5 h-5 text-warn shrink-0 mt-0.5" />
                    <div className="text-xs space-y-1">
                      <p className="font-semibold text-ink">
                        {__t('wspolpraca-wstrzymana-na-bramce-zgod-x7tcv8')}{activeSession.pendingApprovalId})
                      </p>
                      {(selectedDetail?.approvals ?? [])
                        .filter((a) => a.id === activeSession.pendingApprovalId)
                        .map((a) => (
                          <div key={a.id} className="space-y-1 text-ink">
                            <p>{a.reason}</p>
                            <p className="font-mono break-all">
                              Agent: {a.agent} {__t('narzedzie-dcpsqo')}{' '}{a.tool} · sha256:{a.paramsHash.slice(0, 14)} {__t('argumenty-mj6hlu')}{' '}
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
                      className="px-3 py-1.5 text-xs font-medium rounded-md bg-ok hover:bg-ok text-on-accent cursor-pointer"
                    >
                      {__t('zatwierdz-i-wznow-wspolprace-4561fb')}</button>
                    <button
                      type="button"
                      onClick={() => void handleInlineApproval(activeSession.pendingApprovalId!, 'rejected')}
                      className="px-3 py-1.5 text-xs font-medium rounded-md bg-danger hover:bg-danger text-on-accent cursor-pointer"
                    >
                      {__t('odrzuc-wywolanie-narzedzia-4f72pn')}</button>
                  </div>
                </div>
              )}

              {activeSession.errorReason && (
                <div className="p-3.5 rounded-md bg-danger-soft border border-danger-soft text-xs text-ink flex items-start gap-2">
                  <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
                  <div>
                    <p className="font-semibold">{__t('przyczyna-przerwania-wspolpracy-us3vku')}</p>
                    <p className="mt-0.5 break-words">{activeSession.errorReason}</p>
                  </div>
                </div>
              )}

              {/* Chronological Multi-Agent Dialogue & Tool Exchange Stream */}
              <div className="space-y-2">
                <div className="flex items-center justify-between gap-2 text-xs">
                  <h4 className="font-semibold text-ink">
                    {__t('strumien-wymiany-rozumowania-i-narzedzi-87o0nu')}{activeSession.turns.length})
                  </h4>
                  {!stickToBottom && (
                    <button
                      type="button"
                      onClick={() => setStickToBottom(true)}
                      className="text-accent underline cursor-pointer"
                    >
                      {__t('przewin-do-najnowszych-wpisow-lqep0e')}</button>
                  )}
                </div>

                <div
                  ref={streamContainerRef}
                  onScroll={handleStreamScroll}
                  className="max-h-[460px] overflow-y-auto rounded-md bg-raised border border-line p-4 space-y-3 select-text"
                >
                  {activeSession.turns.length === 0 ? (
                    <p className="text-xs text-muted-ink">
                      {__t('inicjalizacja-wspolnej-sesji-mcp-dla-qwvk6n')}</p>
                  ) : (
                    activeSession.turns.map((turn) => {
                      const isAlpha = turn.speaker === 'alpha'
                      const isBeta = turn.speaker === 'beta'
                      const isOperator = turn.speaker === 'operator'
                      const isTool = turn.kind === 'tool_call' || turn.kind === 'tool_result'
                      const speakerColor = isAlpha
                        ? 'text-accent'
                        : isBeta
                          ? 'text-ok'
                          : isOperator
                            ? 'text-warn'
                            : 'text-ink'

                      return (
                        <div
                          key={turn.index}
                          className="p-3.5 rounded-md bg-surface border border-line space-y-1.5 text-xs"
                        >
                          <div className="flex flex-wrap items-center justify-between gap-2">
                            <div className="flex items-center gap-2">
                              {isTool && <Terminal className="w-3.5 h-3.5 text-muted-ink shrink-0" />}
                              <span className={`font-semibold ${speakerColor}`}>{turn.speakerName}</span>
                              <span className="text-muted-ink">·</span>
                              <span className="font-mono text-xs text-muted-ink">
                                {__t('runda-xb9781')}{' '}{turn.round} · {turn.kind}
                                {turn.tool ? ` (${turn.tool})` : ''}
                              </span>
                            </div>
                            <span className="font-mono tabular-nums text-xs text-muted-ink">
                              {formatTimestamp(turn.ts)}
                              {turn.durationMs !== undefined ? ` · ${turn.durationMs} ms` : ''}
                              {turn.tokens ? ` · ${turn.tokens} tok` : ''}
                            </span>
                          </div>

                          {turn.argsSummary && (
                            <pre tabIndex={0} className="p-2 rounded bg-raised text-ink font-mono text-xs overflow-x-auto whitespace-pre-wrap break-all">
                              args: {turn.argsSummary}
                            </pre>
                          )}

                          <div
                            className={
                              isTool
                                ? 'p-2.5 rounded bg-raised text-ink font-mono text-xs overflow-x-auto whitespace-pre-wrap break-words max-h-52 overflow-y-auto'
                                : 'text-ink whitespace-pre-wrap leading-relaxed break-words'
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
                <div className="p-4 rounded-md bg-ok-soft/70 border border-ok space-y-2 text-xs">
                  <div className="flex items-center gap-2 font-semibold text-ok">
                    <CheckCircle2 className="w-4 h-4 shrink-0" />
                    <span>{__t('uzgodniona-synteza-koncowa-zespolu-t5mvzl')}{activeSession.agentAlpha.name} + {activeSession.agentBeta.name})</span>
                  </div>
                  <div className="text-ink whitespace-pre-wrap leading-relaxed">
                    {activeSession.sharedSynthesis}
                  </div>
                </div>
              )}

              {/* Live Mid-Session Operator Steering Bar */}
              <form onSubmit={handleSendOperatorMessage} className="pt-3 border-t border-line flex items-center gap-2">
                <MessageSquarePlus className="w-4 h-4 text-muted-ink shrink-0" />
                <label htmlFor="collab-operator-note" className="sr-only">
                  {__t('wskazowka-operatora-dla-wspolpracujacych-agentow-hwyq5m')}</label>
                <input aria-label={__t('model-agenta-beta-q767mg')}
                  id="collab-operator-note"
                  type="text"
                  value={operatorMessage}
                  onChange={(e) => setOperatorMessage(e.target.value)}
                  disabled={!isSessionActive}
                  placeholder={
                    isSessionActive
                      ? __t('wstrzyknij-wskazowke-lub-dodatkowe-ograniczenie-40obp2')
                      : __t('sesja-zakonczona-wskazowki-na-zywo-lrveb8')
                  }
                  className="flex-1 px-3 py-2 text-xs rounded-md bg-raised border border-line disabled:grayscale disabled:cursor-not-allowed"
                />
                <button
                  type="submit"
                  disabled={!isSessionActive || sendingMessage || operatorMessage.trim().length < 2}
                  className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium rounded-md bg-accent hover:bg-accent text-on-accent disabled:grayscale disabled:cursor-not-allowed whitespace-nowrap shrink-0 cursor-pointer"
                >
                  <Send className="w-3.5 h-3.5" />
                  {__t('wyslij-wskazowke-klsxj7')}{' '}</button>
              </form>
            </div>
          )}
        </section>
      </div>
    </div>
  )
}
