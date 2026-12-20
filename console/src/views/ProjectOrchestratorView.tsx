import { __t } from '../lib/i18n'
import { ListState, safeErrorMessage } from '../components/ListState'
import {
  Activity,
  AlertTriangle,
  ArrowRightLeft,
  CalendarClock,
  Check,
  Compass,
  Copy,
  Cpu,
  FileCode2,
  FolderLock,
  Gauge,
  GitBranch,
  History,
  Lock,
  MessageSquare,
  PauseCircle,
  Play,
  Plus,
  RefreshCw,
  RotateCcw,
  ShieldAlert,
  ShieldCheck,
  Sparkles,
  Trash2,
  Unlock,
  Users,
  Zap,
} from 'lucide-react'
import { type FormEvent, useCallback, useEffect, useMemo, useState } from 'react'

import { AgentDependencyGraph } from '../components/AgentDependencyGraph'
import { AutonomousSwarmAnalyticsDashboard } from '../components/AutonomousSwarmAnalyticsDashboard'
import { AutonomousSwarmPanel } from '../components/AutonomousSwarmPanel'
import { DojoTaskPrioritizerPanel } from '../components/DojoTaskPrioritizerPanel'
import { apiRequest, copyTextSafe, formatTimestamp } from '../lib/api'
import type {
  AgentWorkstream,
  DojoRunPrefillDraft,
  GlobalResourceGovernorReport,
  GovernorThrottleMode,
  NavSection,
  OrchestrationProjectView,
  OrchestratorMessageKind,
  OrchestratorTaskPlanReview,
  ProjectMissionStatus,
  ProjectResourceBudget,
  ResourcePressureLevel,
  SharedContractKind,
  SharedContractStatus,
  SkillMeta,
  WorkstreamPriority,
  WorkstreamResourceUsage,
  WorkstreamStatus,
} from '../types'

interface ProjectOrchestratorViewProps {
  refreshSignal: number
  onNavigate: (section: NavSection, entityId?: string, draft?: DojoRunPrefillDraft) => void
}

interface PresetTemplate {
  id: string
  label: string
  name: string
  goal: string
  workstreams: Array<{
    agentId: string
    agentName: string
    role: string
    goal: string
    priority?: WorkstreamPriority
    isCollaborativeWorkflow?: boolean
    dependsOnWorkstreams?: string[]
    ownedPaths: string[]
    readOnlyPaths: string[]
    allowedToolGroups: string[]
  }>
}

const MISSION_PRESETS: PresetTemplate[] = [
  {
    id: 'fullstack-squad',
    label: __t('fullstack-feature-squad-backend-ui-qa-68cqi5'),
    name: __t('wdrozenie-nowej-funkcji-fullstack'),
    goal: __t('rownolegla-implementacja-nowego-modulu-api-ghmfsj'),
    workstreams: [
      {
        agentId: 'agent-backend',
        agentName: __t('architekt-backend-api-di7h9i'),
        role: 'Backend / Express / Store',
        goal: __t('zaprojektuj-model-danych-warstwe-persystencji-j879of'),
        priority: 'high',
        isCollaborativeWorkflow: true,
        ownedPaths: ['src/server/**', 'server.ts', 'agent-env-mcp-server/src/store/**'],
        readOnlyPaths: ['src/types.ts'],
        allowedToolGroups: ['environment', 'files', 'memory', 'skills', 'orchestrator', 'sqlite', 'sandbox'],
      },
      {
        agentId: 'agent-frontend',
        agentName: __t('inzynier-interfejsu-react-wp3oxx'),
        role: 'Frontend / D3 / Tailwind',
        goal: __t('odczytaj-kontrakt-api-z-pamieci-89hqn1'),
        priority: 'high',
        isCollaborativeWorkflow: true,
        dependsOnWorkstreams: ['agent-backend'],
        ownedPaths: ['src/views/**', 'src/components/**', 'src/types.ts'],
        readOnlyPaths: ['server.ts', 'src/server/**'],
        allowedToolGroups: ['environment', 'files', 'memory', 'skills', 'orchestrator', 'browser'],
      },
      {
        agentId: 'agent-qa',
        agentName: __t('inzynier-qa-testow-p0av15'),
        role: __t('qa-and-verification-x1'),
        goal: __t('po-zakonczeniu-backend-i-ui-6vewcu'),
        priority: 'normal',
        isCollaborativeWorkflow: false,
        dependsOnWorkstreams: ['agent-backend', 'agent-frontend'],
        ownedPaths: ['tests/**'],
        readOnlyPaths: ['src/**', 'server.ts', 'agent-env-mcp-server/**'],
        allowedToolGroups: ['environment', 'files', 'memory', 'orchestrator', 'sandbox', 'traces'],
      },
    ],
  },
  {
    id: 'security-hardening',
    label: __t('audyt-bezpieczenstwa-hardening-w4lefq'),
    name: __t('security-and-mcp-hardening-x2'),
    goal: __t('podzial-audytu-na-analize-auth-ssvrgd'),
    workstreams: [
      {
        agentId: 'sec-api',
        agentName: __t('audytor-api-auth-rgbejf'),
        role: 'Security / Backend',
        goal: __t('zweryfikuj-naglowki-autoryzacje-scope-oraz-wd05oi'),
        priority: 'critical',
        isCollaborativeWorkflow: true,
        ownedPaths: ['server.ts', 'src/server/**'],
        readOnlyPaths: ['src/**', 'agent-env-mcp-server/**'],
        allowedToolGroups: ['environment', 'files', 'memory', 'orchestrator', 'governance'],
      },
      {
        agentId: 'sec-runtime',
        agentName: __t('audytor-sandbox-mcp-jo8tlg'),
        role: 'Runtime Isolation',
        goal: __t('sprawdz-izolacje-procesow-i-reguly-qjxigr'),
        priority: 'high',
        isCollaborativeWorkflow: true,
        ownedPaths: ['agent-env-mcp-server/src/**'],
        readOnlyPaths: ['server.ts', 'tests/**'],
        allowedToolGroups: ['environment', 'files', 'memory', 'orchestrator', 'sandbox', 'governance'],
      },
      {
        agentId: 'sec-tests',
        agentName: __t('autor-testow-penetracyjnych-jkjhwf'),
        role: 'Security QA',
        goal: __t('napisz-testy-regresyjne-dla-wykrytych-m4jotl'),
        priority: 'normal',
        isCollaborativeWorkflow: false,
        dependsOnWorkstreams: ['sec-api', 'sec-runtime'],
        ownedPaths: ['tests/**'],
        readOnlyPaths: ['server.ts', 'src/**', 'agent-env-mcp-server/**'],
        allowedToolGroups: ['environment', 'files', 'memory', 'orchestrator', 'sandbox'],
      },
    ],
  },
]

const STATUS_LABEL: Record<WorkstreamStatus, string> = {
  idle: __t('oczekuje-50z1eb'),
  running: __t('w-pracy-kb1gu7'),
  awaiting_handoff: __t('czeka-na-handoff-bids6m'),
  paused: __t('wstrzymany-tijkfb'),
  blocked: __t('zablokowany-izuyt8'),
  done: __t('ukonczony-h4ihut'),
}

const STATUS_CLASS: Record<WorkstreamStatus, string> = {
  idle: 'text-ink border-line bg-raised/70',
  running: 'text-accent border-accent bg-accent-soft',
  awaiting_handoff: 'text-warn border-warn bg-warn-soft',
  paused: 'text-muted-ink border-line bg-raised',
  blocked: 'text-danger border-danger bg-danger-soft',
  done: 'text-ok border-ok bg-ok-soft',
}

const PRIORITY_LABEL: Record<WorkstreamPriority, string> = {
  critical: __t('krytyczny-w0haow'),
  high: __t('wysoki-iu62rz'),
  normal: __t('normalny-95e2s7'),
  low: __t('niski-djtyad'),
}

const PRESSURE_BADGE: Record<ResourcePressureLevel, { label: string; className: string }> = {
  nominal: {
    label: __t('nominalne-obciazenie-dbwl0b'),
    className: 'text-ok border-ok bg-ok-soft',
  },
  elevated: {
    label: __t('podwyzszone-zuzycie-vuiy3y'),
    className: 'text-warn border-warn bg-warn-soft',
  },
  constrained: {
    label: __t('przekroczono-rezerwe-throttling-omef9y'),
    className: 'text-danger border-danger bg-danger-soft',
  },
}

const MISSION_STATUS_LABEL: Record<ProjectMissionStatus, string> = {
  planning: __t('planowanie-7a2g4t'),
  active: __t('aktywna-638ine'),
  paused: __t('wstrzymana-mut3rz'),
  completed: __t('zakonczona-sswwq9'),
}

function parsePathCsv(raw: string): string[] {
  return raw
    .split(/[,\n]/)
    .map((s) => s.trim())
    .filter(Boolean)
}

export function ProjectOrchestratorView({ refreshSignal, onNavigate }: ProjectOrchestratorViewProps) {
  const [projects, setProjects] = useState<OrchestrationProjectView[]>([])
  const [governorReport, setGovernorReport] = useState<GlobalResourceGovernorReport | null>(null)
  const [selectedProjectId, setSelectedProjectId] = useState<string>('')
  const [skills, setSkills] = useState<SkillMeta[]>([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)
  const [notice, setNotice] = useState<string | null>(null)

  const [collabTab, setCollabTab] = useState<'peer_reviews' | 'contracts' | 'messages' | 'collisions'>('peer_reviews')
  const [copiedId, setCopiedId] = useState<string | null>(null)
  const [busyKey, setBusyKey] = useState<string | null>(null)

  // Peer Review Task Plan submission & sign-off state
  const [prWorkstreamId, setPrWorkstreamId] = useState<string>('')
  const [prPlanTitle, setPrPlanTitle] = useState('')
  const [prPlanSummary, setPrPlanSummary] = useState('')
  const [prTargetPathsRaw, setPrTargetPathsRaw] = useState('')
  const [prStepsRaw, setPrStepsRaw] = useState(
    __t('zsynchronizuj-granice-i-kontrakty-orkiestratora-9dtk9n'),
  )
  const [prRequiredApprovals, setPrRequiredApprovals] = useState(1)
  const [prReviewerByReviewId, setPrReviewerByReviewId] = useState<Record<string, string>>({})
  const [prCommentByReviewId, setPrCommentByReviewId] = useState<Record<string, string>>({})
  const [prAutoResolveByReviewId, setPrAutoResolveByReviewId] = useState<Record<string, boolean>>({})

  // Global Resource Governor editable budget draft
  const [govMaxTokens, setGovMaxTokens] = useState('120000')
  const [govMaxMemKb, setGovMaxMemKb] = useState('512')
  const [govReservePct, setGovReservePct] = useState('25')

  // New project form
  const [showNewProject, setShowNewProject] = useState(false)
  const [newProjName, setNewProjName] = useState('')
  const [newProjGoal, setNewProjGoal] = useState('')
  const [newProjEnforce, setNewProjEnforce] = useState(true)

  // Add/Edit Workstream form
  const [showWsForm, setShowWsForm] = useState(false)
  const [editingWsId, setEditingWsId] = useState<string | null>(null)
  const [wsAgentId, setWsAgentId] = useState('')
  const [wsAgentName, setWsAgentName] = useState('')
  const [wsRole, setWsRole] = useState('')
  const [wsGoal, setWsGoal] = useState('')
  const [wsPriority, setWsPriority] = useState<WorkstreamPriority>('normal')
  const [wsCollab, setWsCollab] = useState(false)
  const [wsDeps, setWsDeps] = useState<string[]>([])
  const [wsOwnedRaw, setWsOwnedRaw] = useState('')
  const [wsReadOnlyRaw, setWsReadOnlyRaw] = useState('')
  const [wsSkillSlug, setWsSkillSlug] = useState<string>('')

  // Publish Contract form
  const [ctrName, setCtrName] = useState('')
  const [ctrKind, setCtrKind] = useState<SharedContractKind>('api_schema')
  const [ctrOwner, setCtrOwner] = useState('')
  const [ctrConsumersRaw, setCtrConsumersRaw] = useState('all')
  const [ctrStatus, setCtrStatus] = useState<SharedContractStatus>('published')
  const [ctrSummary, setCtrSummary] = useState('')

  // Post message / directive form
  const [msgFrom, setMsgFrom] = useState('operator')
  const [msgTo, setMsgTo] = useState('all')
  const [msgKind, setMsgKind] = useState<OrchestratorMessageKind>('directive')
  const [msgContent, setMsgContent] = useState('')
  const [msgPathsRaw, setMsgPathsRaw] = useState('')

  const loadData = useCallback(async () => {
    try {
      const [projRes, govRes, skillRes] = await Promise.all([
        apiRequest<{ projects: OrchestrationProjectView[] }>('/api/orchestrator/projects'),
        apiRequest<GlobalResourceGovernorReport>('/api/orchestrator/governor').catch(() => null),
        apiRequest<{ skills: SkillMeta[] }>('/api/skills').catch(() => ({ skills: [] })),
      ])
      setProjects(projRes.projects)
      setGovernorReport(govRes)
      setSkills(skillRes.skills)
      setSelectedProjectId((prev) =>
        prev && projRes.projects.some((p) => p.id === prev) ? prev : projRes.projects[0]?.id ?? '',
      )
      setError(null)
    } catch (err) {
      setError(err instanceof Error ? err.message : __t('nie-udalo-sie-pobrac-projektow-9dcap9'))
    } finally {
      setLoading(false)
    }
  }, [])

  useEffect(() => {
    void loadData()
  }, [loadData, refreshSignal])

  const selectedProject = useMemo(
    () => projects.find((p) => p.id === selectedProjectId) ?? null,
    [projects, selectedProjectId],
  )

  const selectedGovernorSnapshot = useMemo(
    () => governorReport?.projects.find((p) => p.projectId === selectedProject?.id) ?? null,
    [governorReport, selectedProject?.id],
  )

  const resourceUsageByWsId = useMemo(() => {
    const map: Record<string, WorkstreamResourceUsage> = {}
    for (const item of selectedGovernorSnapshot?.workstreams ?? []) {
      map[item.workstreamId] = item
    }
    return map
  }, [selectedGovernorSnapshot])

  useEffect(() => {
    if (selectedProject) {
      setGovMaxTokens(String(selectedProject.resourceBudget.maxTokenBudget))
      setGovMaxMemKb(String(Math.max(1, Math.round(selectedProject.resourceBudget.maxMemoryBytes / 1024))))
      setGovReservePct(String(selectedProject.resourceBudget.reservePctForCollaborative))
      if (!ctrOwner && selectedProject.workstreams.length > 0) {
        setCtrOwner(selectedProject.workstreams[0]!.agentId)
      }
    }
  }, [selectedProject, ctrOwner])

  async function handleCreatePreset(preset: PresetTemplate) {
    setBusyKey(`preset:${preset.id}`)
    setError(null)
    setNotice(null)
    try {
      const res = await apiRequest<{ project: OrchestrationProjectView }>('/api/orchestrator/projects', {
        method: 'POST',
        body: {
          name: preset.name,
          goal: preset.goal,
          status: 'active',
          autoEnforceLeases: true,
          workstreams: preset.workstreams,
        },
      })
      setSelectedProjectId(res.project.id)
      setNotice(__t('utworzono-misje-0-z-1-68vfux', { 0: res.project.name, 1: res.project.workstreams.length }))
      await loadData()
    } catch (err) {
      setError(err instanceof Error ? err.message : __t('nie-udalo-sie-utworzyc-szablonu-ieclmo'))
    } finally {
      setBusyKey(null)
    }
  }

  async function handleCreateCustomProject(e: FormEvent) {
    e.preventDefault()
    if (!newProjName.trim() || !newProjGoal.trim()) return
    setBusyKey('create-project')
    setError(null)
    try {
      const res = await apiRequest<{ project: OrchestrationProjectView }>('/api/orchestrator/projects', {
        method: 'POST',
        body: {
          name: newProjName.trim(),
          goal: newProjGoal.trim(),
          status: 'active',
          autoEnforceLeases: newProjEnforce,
        },
      })
      setNewProjName('')
      setNewProjGoal('')
      setShowNewProject(false)
      setSelectedProjectId(res.project.id)
      setNotice(__t('utworzono-projekt-0-dodaj-teraz-mznja4', { 0: res.project.name }))
      await loadData()
    } catch (err) {
      setError(err instanceof Error ? err.message : __t('blad-tworzenia-projektu-fx6ngp'))
    } finally {
      setBusyKey(null)
    }
  }

  async function handlePatchProject(patch: {
    status?: ProjectMissionStatus
    autoEnforceLeases?: boolean
    requirePeerReviewSignOff?: boolean
  }) {
    if (!selectedProject) return
    setBusyKey('patch-project')
    setError(null)
    try {
      await apiRequest(`/api/orchestrator/projects/${encodeURIComponent(selectedProject.id)}`, {
        method: 'PATCH',
        body: patch,
      })
      await loadData()
    } catch (err) {
      setError(err instanceof Error ? err.message : __t('blad-aktualizacji-projektu-nsfyne'))
    } finally {
      setBusyKey(null)
    }
  }

  function prefillPeerReviewFormForWorkstream(ws: AgentWorkstream) {
    setPrWorkstreamId(ws.id)
    setPrPlanTitle(__t('plan-wykonawczy-dojo-0-1-1t65im', { 0: ws.agentName, 1: ws.role }))
    setPrPlanSummary(ws.goal)
    setPrTargetPathsRaw(ws.ownedPaths.join(', '))
    const firstPath = ws.ownedPaths[0] ?? 'src/index.ts'
    setPrStepsRaw(
      [
        __t('synchronizacja-granic-i-kontraktow-projektu-fdir2x', { 0: ws.agentId }),
        __t('realizacja-zadania-glownego-w-wylacznej-oj55p7', { 0: firstPath }),
        __t('weryfikacja-i-zwolnienie-blokad-zapisu-gslptc'),
      ].join('\n'),
    )
    setCollabTab('peer_reviews')
  }

  async function handleSubmitTaskPlanReview(e: FormEvent) {
    e.preventDefault()
    if (!selectedProject) return
    const targetWs =
      selectedProject.workstreams.find((w) => w.id === prWorkstreamId) ?? selectedProject.workstreams[0]
    if (!targetWs) {
      setError(__t('dodaj-najpierw-workstream-agenta-w-ljgd0v'))
      return
    }
    const parsedSteps = prStepsRaw
      .split('\n')
      .map((line) => line.trim())
      .filter(Boolean)
      .map((line, idx) => {
        const parts = line.split('|').map((p) => p.trim())
        const action = parts[0] || __t('krok-0-y37vcw', { 0: idx + 1 })
        const toolName = parts[1] || 'fs_edit'
        const rawPath = parts[2] && parts[2] !== '-' ? parts[2] : null
        const expectedOutcome = parts[3] || __t('zweryfikowany-rezultat-w-poligonie-dojo-84hkgs')
        return {
          stepNumber: idx + 1,
          action,
          toolName,
          targetPath: rawPath,
          expectedOutcome,
        }
      })

    if (parsedSteps.length === 0) {
      setError(__t('podaj-co-najmniej-jeden-krok-fknebw'))
      return
    }

    setBusyKey('submit-peer-review')
    setError(null)
    setNotice(null)
    try {
      const res = await apiRequest<{ review: OrchestratorTaskPlanReview; project: OrchestrationProjectView }>(
        `/api/orchestrator/projects/${encodeURIComponent(selectedProject.id)}/peer-reviews`,
        {
          method: 'POST',
          body: {
            workstreamId: targetWs.id,
            authorAgentId: targetWs.agentId,
            authorAgentName: targetWs.agentName,
            authorRole: targetWs.role,
            planTitle: prPlanTitle.trim() || __t('plan-zadan-0-r9rk7s', { 0: targetWs.agentName }),
            planSummary: prPlanSummary.trim() || targetWs.goal,
            proposedSteps: parsedSteps,
            targetPaths: parsePathCsv(prTargetPathsRaw || targetWs.ownedPaths.join(', ')),
            requiredToolGroups: targetWs.allowedToolGroups,
            pinnedSkillSlugs: targetWs.skillSlug ? [targetWs.skillSlug] : [],
            requiredApprovalsCount: prRequiredApprovals,
          },
        },
      )
      setNotice(
        __t('zgloszono-plan-zadan-0-v-33v215', { 0: res.review.planTitle, 1: res.review.version, 2: res.review.logicQualityScorePct, 3: res.review.detectedConflicts.length }),
      )
      await loadData()
    } catch (err) {
      setError(err instanceof Error ? err.message : __t('nie-udalo-sie-zglosic-planu-6r23vz'))
    } finally {
      setBusyKey(null)
    }
  }

  async function handleSignOffTaskPlanReview(
    review: OrchestratorTaskPlanReview,
    decision: 'approved' | 'changes_requested' | 'rejected',
  ) {
    if (!selectedProject) return
    const defaultPeer =
      review.assignedReviewerAgentIds[0] ??
      selectedProject.workstreams.find((w) => w.agentId !== review.authorAgentId)?.agentId ??
      'auditor-gamma'
    const reviewerAgentId = (prReviewerByReviewId[review.id] ?? defaultPeer).trim()
    const comments =
      (prCommentByReviewId[review.id] ?? '').trim() ||
      (decision === 'approved'
        ? __t('logika-planu-zweryfikowana-brak-konfliktu-q6w0tl')
        : decision === 'changes_requested'
          ? __t('wymagana-korekta-sciezek-docelowych-przed-pgtolc')
          : __t('plan-odrzucony-z-powodu-kolizji-5x1e1o'))
    const resolveBlockingPathConflicts = prAutoResolveByReviewId[review.id] ?? true

    setBusyKey(__t('signoff-0-ygpz31', { 0: review.id }))
    setError(null)
    setNotice(null)
    try {
      const res = await apiRequest<{ review: OrchestratorTaskPlanReview; project: OrchestrationProjectView }>(
        `/api/orchestrator/projects/${encodeURIComponent(selectedProject.id)}/peer-reviews/${encodeURIComponent(review.id)}/sign-off`,
        {
          method: 'POST',
          body: {
            reviewerAgentId,
            decision,
            logicQualityRatingPct: decision === 'approved' ? 95 : decision === 'changes_requested' ? 68 : 40,
            comments,
            resolveBlockingPathConflicts,
          },
        },
      )
      setNotice(
        res.review.status === 'approved'
          ? __t('plan-0-uzyskal-pelny-sign-szvn8j', { 0: res.review.planTitle, 1: reviewerAgentId, 2: res.review.approvalReceiptSha256?.slice(0, 14) })
          : __t('zapisano-decyzje-peer-review-0-clfknd', { 0: reviewerAgentId, 1: decision, 2: res.review.planTitle }),
      )
      await loadData()
    } catch (err) {
      setError(err instanceof Error ? err.message : __t('nie-udalo-sie-zapisac-podpisu-mbawz6'))
    } finally {
      setBusyKey(null)
    }
  }

  async function handleDeleteProject() {
    if (!selectedProject) return
    setBusyKey('delete-project')
    setError(null)
    try {
      await apiRequest(`/api/orchestrator/projects/${encodeURIComponent(selectedProject.id)}`, {
        method: 'DELETE',
      })
      setSelectedProjectId('')
      setNotice(__t('usunieto-projekt-0-5b3das', { 0: selectedProject.name }))
      await loadData()
    } catch (err) {
      setError(err instanceof Error ? err.message : __t('blad-usuwania-projektu-le6gk3'))
    } finally {
      setBusyKey(null)
    }
  }

  async function handleAutoPartition() {
    if (!selectedProject) return
    setBusyKey('auto-partition')
    setError(null)
    try {
      const res = await apiRequest<{ project: OrchestrationProjectView; removedCount: number }>(
        `/api/orchestrator/projects/${encodeURIComponent(selectedProject.id)}/auto-partition`,
        { method: 'POST' },
      )
      setNotice(
        res.removedCount > 0
          ? __t('auto-izolacja-przeniosla-0-nakladajacych-iktzzx', { 0: res.removedCount })
          : __t('wszystkie-sciezki-zapisu-sa-juz-yuygu9'),
      )
      await loadData()
    } catch (err) {
      setError(err instanceof Error ? err.message : __t('blad-auto-izolacji-sciezek-q59gab'))
    } finally {
      setBusyKey(null)
    }
  }

  function openNewWorkstreamForm() {
    setEditingWsId(null)
    setWsAgentId('')
    setWsAgentName('')
    setWsRole('')
    setWsGoal('')
    setWsPriority('normal')
    setWsCollab(false)
    setWsDeps([])
    setWsOwnedRaw('')
    setWsReadOnlyRaw('')
    setWsSkillSlug('')
    setShowWsForm(true)
  }

  function openEditWorkstreamForm(ws: AgentWorkstream) {
    setEditingWsId(ws.id)
    setWsAgentId(ws.agentId)
    setWsAgentName(ws.agentName)
    setWsRole(ws.role)
    setWsGoal(ws.goal)
    setWsPriority(ws.priority)
    setWsCollab(ws.isCollaborativeWorkflow)
    setWsDeps(ws.dependsOnWorkstreams ?? [])
    setWsOwnedRaw(ws.ownedPaths.join(', '))
    setWsReadOnlyRaw(ws.readOnlyPaths.join(', '))
    setWsSkillSlug(ws.skillSlug ?? '')
    setShowWsForm(true)
  }

  async function handleSaveWorkstream(e: FormEvent) {
    e.preventDefault()
    if (!selectedProject || !wsAgentId.trim()) return
    setBusyKey('save-ws')
    setError(null)
    try {
      await apiRequest(`/api/orchestrator/projects/${encodeURIComponent(selectedProject.id)}/workstreams`, {
        method: 'POST',
        body: {
          workstreamId: editingWsId ?? undefined,
          agentId: wsAgentId.trim(),
          agentName: wsAgentName.trim() || wsAgentId.trim(),
          role: wsRole.trim() || __t('specjalista-mcp-nay2ui'),
          goal: wsGoal.trim() || __t('realizacja-przydzielonego-wycinka-projektu-5s0kdq'),
          priority: wsPriority,
          isCollaborativeWorkflow: wsCollab,
          dependsOnWorkstreams: wsDeps.filter((dep) => dep !== editingWsId),
          ownedPaths: parsePathCsv(wsOwnedRaw),
          readOnlyPaths: parsePathCsv(wsReadOnlyRaw),
          skillSlug: wsSkillSlug || null,
        },
      })
      setShowWsForm(false)
      setNotice(__t('zapisano-workstream-dla-agenta-0-pkk5gu', { 0: wsAgentId.trim() }))
      await loadData()
    } catch (err) {
      setError(err instanceof Error ? err.message : __t('blad-zapisywania-workstreamu-xhu15g'))
    } finally {
      setBusyKey(null)
    }
  }

  async function handleWorkstreamStatusChange(ws: AgentWorkstream, status: WorkstreamStatus) {
    if (!selectedProject) return
    setBusyKey(`ws-status:${ws.id}`)
    try {
      await apiRequest(`/api/orchestrator/projects/${encodeURIComponent(selectedProject.id)}/workstreams`, {
        method: 'POST',
        body: {
          workstreamId: ws.id,
          agentId: ws.agentId,
          status,
        },
      })
      await loadData()
    } catch (err) {
      setError(err instanceof Error ? err.message : __t('nie-udalo-sie-zmienic-statusu-nyr0ct'))
    } finally {
      setBusyKey(null)
    }
  }

  async function handleWorkstreamPriorityChange(ws: AgentWorkstream, priority: WorkstreamPriority) {
    if (!selectedProject) return
    setBusyKey(`ws-prio:${ws.id}`)
    setError(null)
    try {
      await apiRequest(`/api/orchestrator/projects/${encodeURIComponent(selectedProject.id)}/workstreams`, {
        method: 'POST',
        body: {
          workstreamId: ws.id,
          agentId: ws.agentId,
          priority,
          governorAction: 'none',
          governorNote: null,
        },
      })
      await loadData()
    } catch (err) {
      setError(err instanceof Error ? err.message : __t('nie-udalo-sie-zmienic-priorytetu-81it5r'))
    } finally {
      setBusyKey(null)
    }
  }

  async function handleToggleWorkstreamCollab(ws: AgentWorkstream) {
    if (!selectedProject) return
    setBusyKey(`ws-collab:${ws.id}`)
    setError(null)
    try {
      await apiRequest(`/api/orchestrator/projects/${encodeURIComponent(selectedProject.id)}/workstreams`, {
        method: 'POST',
        body: {
          workstreamId: ws.id,
          agentId: ws.agentId,
          isCollaborativeWorkflow: !ws.isCollaborativeWorkflow,
        },
      })
      await loadData()
    } catch (err) {
      setError(err instanceof Error ? err.message : __t('nie-udalo-sie-zmienic-flagi-beyk2u'))
    } finally {
      setBusyKey(null)
    }
  }

  async function handleUpdateGovernor(patch: Partial<ProjectResourceBudget>) {
    if (!selectedProject) return
    setBusyKey('gov-update')
    setError(null)
    setNotice(null)
    try {
      const res = await apiRequest<{ actionsTaken: Array<{ reason: string }> }>(
        `/api/orchestrator/projects/${encodeURIComponent(selectedProject.id)}/governor`,
        { method: 'PATCH', body: patch },
      )
      setNotice(
        res.actionsTaken.length > 0
          ? __t('zapisano-reguly-global-resource-governor-oa2gjf', { 0: res.actionsTaken.length })
          : __t('zaktualizowano-budzet-zasobow-oraz-reguly-mk5u9s'),
      )
      await loadData()
    } catch (err) {
      setError(err instanceof Error ? err.message : __t('nie-udalo-sie-zapisac-ustawien-agdc2v'))
    } finally {
      setBusyKey(null)
    }
  }

  async function handleSaveGovernorBudgetForm(e: FormEvent) {
    e.preventDefault()
    const maxTokenBudget = Number.parseInt(govMaxTokens, 10)
    const maxMemoryKb = Number.parseInt(govMaxMemKb, 10)
    const reservePctForCollaborative = Number.parseInt(govReservePct, 10)
    if (!Number.isFinite(maxTokenBudget) || maxTokenBudget < 1000) {
      setError(__t('budzet-tokenow-musi-wynosic-co-q91ap5'))
      return
    }
    if (!Number.isFinite(maxMemoryKb) || maxMemoryKb < 1) {
      setError(__t('limit-pamieci-musi-wynosic-co-wj3ym4'))
      return
    }
    if (!Number.isFinite(reservePctForCollaborative) || reservePctForCollaborative < 5 || reservePctForCollaborative > 80) {
      setError(__t('rezerwa-collaborative-musi-miescic-sie-utzna5'))
      return
    }
    await handleUpdateGovernor({
      maxTokenBudget,
      maxMemoryBytes: maxMemoryKb * 1024,
      reservePctForCollaborative,
    })
  }

  async function handleEnforceGovernor() {
    if (!selectedProject) return
    setBusyKey('gov-enforce')
    setError(null)
    setNotice(null)
    try {
      const res = await apiRequest<{ actionsTaken: Array<{ targetAgentId: string | null; reason: string }> }>(
        `/api/orchestrator/projects/${encodeURIComponent(selectedProject.id)}/governor/enforce`,
        { method: 'POST', body: { force: true } },
      )
      setNotice(
        res.actionsTaken.length > 0
          ? __t('global-resource-governor-zastosowal-0-94535v', { 0: res.actionsTaken.length })
          : __t('wszystkie-workstreamy-mieszcza-sie-w-yujs0r'),
      )
      await loadData()
    } catch (err) {
      setError(err instanceof Error ? err.message : __t('nie-udalo-sie-uruchomic-egzekucji-4mesz1'))
    } finally {
      setBusyKey(null)
    }
  }

  async function handleRestoreGovernor() {
    if (!selectedProject) return
    setBusyKey('gov-restore')
    setError(null)
    setNotice(null)
    try {
      const res = await apiRequest<{ restoredCount: number }>(
        `/api/orchestrator/projects/${encodeURIComponent(selectedProject.id)}/governor/restore`,
        { method: 'POST' },
      )
      setNotice(
        res.restoredCount > 0
          ? __t('przywrocono-0-workstreamow-wczesniej-wstrzymanyc-i4jhhe', { 0: res.restoredCount })
          : __t('brak-workstreamow-z-aktywna-blokada-fwjlbj'),
      )
      await loadData()
    } catch (err) {
      setError(err instanceof Error ? err.message : __t('nie-udalo-sie-przywrocic-workstreamow-r6gmjq'))
    } finally {
      setBusyKey(null)
    }
  }

  async function handleToggleDependency(targetWs: AgentWorkstream, upstreamId: string, enable: boolean) {
    if (!selectedProject) return
    setBusyKey(`dep:${targetWs.id}:${upstreamId}`)
    setError(null)
    try {
      const nextDeps = enable
        ? Array.from(new Set([...targetWs.dependsOnWorkstreams, upstreamId]))
        : targetWs.dependsOnWorkstreams.filter((d) => d !== upstreamId)
      await apiRequest(`/api/orchestrator/projects/${encodeURIComponent(selectedProject.id)}/workstreams`, {
        method: 'POST',
        body: {
          workstreamId: targetWs.id,
          agentId: targetWs.agentId,
          dependsOnWorkstreams: nextDeps,
        },
      })
      await loadData()
    } catch (err) {
      setError(err instanceof Error ? err.message : __t('nie-udalo-sie-zaktualizowac-zaleznosci-imwluu'))
    } finally {
      setBusyKey(null)
    }
  }

  async function handleBreakCycleEdge(fromWorkstreamId: string, toWorkstreamId: string) {
    if (!selectedProject) return
    const toWs = selectedProject.workstreams.find((w) => w.id === toWorkstreamId)
    const fromWs = selectedProject.workstreams.find((w) => w.id === fromWorkstreamId)
    if (!toWs) return

    setBusyKey(`break-cycle:${fromWorkstreamId}:${toWorkstreamId}`)
    setError(null)
    setNotice(null)
    try {
      const filteredDeps = toWs.dependsOnWorkstreams.filter(
        (d) => d !== fromWorkstreamId && d !== fromWs?.agentId,
      )
      if (filteredDeps.length === toWs.dependsOnWorkstreams.length) {
        setNotice(
          __t('krawedz-0-1-wynika-z-cnav7l', { 0: fromWs?.agentId ?? fromWorkstreamId, 1: toWs.agentId }),
        )
        return
      }
      await apiRequest(`/api/orchestrator/projects/${encodeURIComponent(selectedProject.id)}/workstreams`, {
        method: 'POST',
        body: {
          workstreamId: toWs.id,
          agentId: toWs.agentId,
          dependsOnWorkstreams: filteredDeps,
        },
      })
      setNotice(__t('usunieto-zaleznosc-0-1-przerywajac-j1hgdo', { 0: fromWs?.agentId ?? fromWorkstreamId, 1: toWs.agentId }))
      await loadData()
    } catch (err) {
      setError(err instanceof Error ? err.message : __t('nie-udalo-sie-przerwac-zaleznosci-dlvctr'))
    } finally {
      setBusyKey(null)
    }
  }

  async function handleRemoveWorkstream(ws: AgentWorkstream) {
    if (!selectedProject) return
    setBusyKey(`ws-del:${ws.id}`)
    try {
      await apiRequest(
        `/api/orchestrator/projects/${encodeURIComponent(selectedProject.id)}/workstreams/${encodeURIComponent(ws.id)}`,
        { method: 'DELETE' },
      )
      await loadData()
    } catch (err) {
      setError(err instanceof Error ? err.message : __t('nie-udalo-sie-usunac-workstreamu-r1ggg8'))
    } finally {
      setBusyKey(null)
    }
  }

  async function handleLaunchWorkstreamInDojo(ws: AgentWorkstream) {
    if (!selectedProject) return
    setBusyKey(`launch:${ws.id}`)
    setError(null)
    setNotice(null)
    try {
      const res = await apiRequest<{ project: OrchestrationProjectView; run: { id: string; sessionId: string } }>(
        `/api/orchestrator/projects/${encodeURIComponent(selectedProject.id)}/workstreams/${encodeURIComponent(ws.id)}/launch-dojo`,
        { method: 'POST', body: { maxSteps: 8, maxTokenBudget: 32_000 } },
      )
      setNotice(__t('uruchomiono-agenta-0-w-poligonie-ux6amh', { 0: ws.agentName, 1: res.run.id, 2: res.run.sessionId }))
      await loadData()
    } catch (err) {
      setError(err instanceof Error ? err.message : __t('nie-udalo-sie-uruchomic-workstreamu-e1j6f3'))
    } finally {
      setBusyKey(null)
    }
  }

  async function handleTriggerProjectScheduled() {
    if (!selectedProject) return
    setBusyKey(`sched-trigger:${selectedProject.id}`)
    setError(null)
    setNotice(null)
    try {
      const res = await apiRequest<{
        offlineMode: boolean
        triggered: Array<{ runId: string | null; skipped: boolean; task: { name: string } | null }>
      }>(`/api/orchestrator/projects/${encodeURIComponent(selectedProject.id)}/trigger-scheduled`, {
        method: 'POST',
        body: { onlyDue: false },
      })
      const started = res.triggered.filter((t) => !t.skipped).length
      setNotice(
        res.triggered.length === 0
          ? __t('projekt-0-nie-ma-jeszcze-qim2bf', { 0: selectedProject.name })
          : __t('orkiestrator-przetworzyl-0-zadan-harmonogramu-naoo48', { 0: res.triggered.length, 1: started }),
      )
      await loadData()
    } catch (err) {
      setError(err instanceof Error ? err.message : __t('nie-udalo-sie-wyzwolic-zadan-rwtrh1'))
    } finally {
      setBusyKey(null)
    }
  }

  function handleSendWorkstreamDraftToDojo(ws: AgentWorkstream) {
    if (!selectedProject) return
    const peerDoNotEdit = selectedProject.workstreams
      .filter((p) => p.id !== ws.id && p.status !== 'done')
      .flatMap((p) => p.ownedPaths)
    const prompt = [
      __t('orkiestrator-0-1-m060sw', { 0: selectedProject.name, 1: selectedProject.id }),
      `Agent: ${ws.agentId} (${ws.role})`,
      __t('zadanie-0-vep7nv', { 0: ws.goal }),
      __t('wylaczne-sciezki-zapisu-ownedpaths-0-l2jvm4', { 0: ws.ownedPaths.join(', ') || __t('brak-mh2k52') }),
      __t('zakaz-edycji-zajete-przez-innych-queoa6', { 0: peerDoNotEdit.join(', ') || __t('brak-mh2k52') }),
      __t('najpierw-wywolaj-orchestrator-sync-projectid-xpide0', { 0: selectedProject.id, 1: ws.agentId }),
    ].join('\n')

    onNavigate('dojo', undefined, {
      title: `[${ws.agentId}] ${ws.role}`,
      prompt,
      skillSlug: ws.skillSlug,
      allowedToolGroups: Array.from(new Set([...(ws.allowedToolGroups ?? []), 'orchestrator'])),
      maxSteps: 8,
      maxTokenBudget: 32_000,
      sourceLabel: __t('orkiestrator-0-1-ikn3ua', { 0: selectedProject.name, 1: ws.agentId }),
    })
  }

  async function handleCopyAgentBrief(ws: AgentWorkstream) {
    if (!selectedProject) return
    const peerDoNotEdit = selectedProject.workstreams
      .filter((p) => p.id !== ws.id && p.status !== 'done')
      .flatMap((p) => p.ownedPaths.map((path) => `${path} (${p.agentId})`))

    const brief = [
      __t('instrukcja-agent-mcp-0-1-ck96y2', { 0: ws.agentName, 1: ws.agentId }),
      __t('projekt-0-id-1-hixayz', { 0: selectedProject.name, 1: selectedProject.id }),
      __t('rola-0-689idv', { 0: ws.role }),
      __t('cel-glowny-0-gpx1oh', { 0: selectedProject.goal }),
      __t('twoje-zadanie-0-kakqva', { 0: ws.goal }),
      ``,
      __t('granice-plikow-wymuszane-przez-blokade-mcp-write-lease'),
      __t('wylaczne-sciezki-do-zapisu-ownedpaths-mjsrve', { 0: ws.ownedPaths.join(', ') || __t('brak-uzyj-orchestrator-claim-paths-sfb4zw') }),
      __t('sciezki-tylko-do-odczytu-0-b4nsqp', { 0: ws.readOnlyPaths.join(', ') || __t('pozostale-pliki-repozytorium-rpjw9w') }),
      __t('zablokowane-przez-innych-agentow-0-j4nyre', { 0: peerDoNotEdit.join(', ') || __t('brak-vgti7p') }),
      ``,
      __t('obowiazkowe-wywolania-narzedzi-mcp'),
      `1. Start: orchestrator_sync(projectId="${selectedProject.id}", agentId="${ws.agentId}")`,
      __t('2-kontrakty-api-typow-orchestrator-icyei3', { 0: selectedProject.id }),
      __t('3-potrzebujesz-pliku-innego-agenta-09w74m', { 0: selectedProject.id }),
      __t('4-koniec-etapu-orchestrator-checkpoint-z8doa9', { 0: selectedProject.id, 1: ws.agentId }),
    ].join('\n')

    if (await copyTextSafe(brief)) {
      setCopiedId(ws.id)
      window.setTimeout(() => setCopiedId(null), 2000)
    }
  }

  async function handlePublishContract(e: FormEvent) {
    e.preventDefault()
    if (!selectedProject || !ctrName.trim() || !ctrSummary.trim()) return
    setBusyKey('publish-contract')
    setError(null)
    try {
      await apiRequest(`/api/orchestrator/projects/${encodeURIComponent(selectedProject.id)}/contracts`, {
        method: 'POST',
        body: {
          name: ctrName.trim(),
          kind: ctrKind,
          ownerAgentId: ctrOwner.trim() || 'operator',
          consumerAgentIds: parsePathCsv(ctrConsumersRaw),
          status: ctrStatus,
          summary: ctrSummary.trim(),
        },
      })
      setCtrName('')
      setCtrSummary('')
      setNotice(__t('opublikowano-kontrakt-wspolpracy-i-zapisano-w9hfyr'))
      await loadData()
    } catch (err) {
      setError(err instanceof Error ? err.message : __t('blad-publikacji-kontraktu-5lo7p1'))
    } finally {
      setBusyKey(null)
    }
  }

  async function handlePostMessage(e: FormEvent) {
    e.preventDefault()
    if (!selectedProject || !msgContent.trim()) return
    setBusyKey('post-message')
    setError(null)
    try {
      await apiRequest(`/api/orchestrator/projects/${encodeURIComponent(selectedProject.id)}/messages`, {
        method: 'POST',
        body: {
          fromAgent: msgFrom.trim() || 'operator',
          toAgent: msgTo.trim() || 'all',
          kind: msgKind,
          content: msgContent.trim(),
          relatedPaths: parsePathCsv(msgPathsRaw),
        },
      })
      setMsgContent('')
      setMsgPathsRaw('')
      await loadData()
    } catch (err) {
      setError(err instanceof Error ? err.message : __t('blad-wysylania-komunikatu-l0lp1r'))
    } finally {
      setBusyKey(null)
    }
  }

  async function handleResolveMessage(msgId: string, grantAccess: boolean) {
    if (!selectedProject) return
    setBusyKey(`resolve:${msgId}`)
    setError(null)
    try {
      await apiRequest(
        `/api/orchestrator/projects/${encodeURIComponent(selectedProject.id)}/messages/${encodeURIComponent(msgId)}/resolve`,
        {
          method: 'POST',
          body: { grantAccess },
        },
      )
      setNotice(
        grantAccess
          ? __t('przekazano-wylaczne-prawo-zapisu-sciezki-zc7rrq')
          : __t('oznaczono-handoff-jako-obsluzony-mn4yja'),
      )
      await loadData()
    } catch (err) {
      setError(err instanceof Error ? err.message : __t('nie-udalo-sie-obsluzyc-wiadomosci-swzewn'))
    } finally {
      setBusyKey(null)
    }
  }

  if (loading) {
    return <p className="text-sm text-muted-ink">{__t('ladowanie-orkiestratora-projektow-mcp-b3x0l3')}</p>
  }

  const unresolvedCount = selectedProject ? selectedProject.messages.filter((m) => !m.resolved).length : 0

  return (
    <div className="space-y-6">
      {/* Header + Presets & Project Selector */}
      <section className="bg-surface border border-line rounded-lg p-5 space-y-4">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div className="space-y-1 max-w-3xl">
            <div className="flex items-center gap-2">
              <Compass className="w-4 h-4 text-accent" />
              <h2 className="text-sm font-semibold">
                {__t('orkiestrator-projektow-kontrola-blokad-zapisu-blwewh')}</h2>
            </div>
            <p className="text-xs text-ink leading-relaxed">
              {__t('podziel-projekt-na-odizolowane-strumienie-u0kqla')}<code className="font-mono">ownedPaths</code>). {__t('serwer-mcp-na-poziomie-runtime-mcp-7xk2q')}<code className="font-mono">fs_write / fs_edit / fs_delete</code>{__t('blokuje-proby-nadpisania-cudzych-plikow-6nidja')}{' '}</p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => void loadData()}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs rounded-md border border-line hover:bg-raised cursor-pointer"
            >
              <RefreshCw className="w-3.5 h-3.5" />
              {__t('odswiez-rx68qi')}{' '}</button>
            <button
              type="button"
              onClick={() => setShowNewProject((v) => !v)}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-md bg-accent hover:bg-accent text-on-accent cursor-pointer"
            >
              <Plus className="w-3.5 h-3.5" />
              {__t('nowa-misja-projektowa-8w369i')}{' '}</button>
          </div>
        </div>

        {/* Mission Presets Strip */}
        <div className="flex flex-wrap items-center gap-2 pt-3 border-t border-line">
          <span className="text-xs font-medium text-muted-ink">{__t('szablony-startowe-mission-presets-4hb9t')}</span>
          {MISSION_PRESETS.map((preset) => (
            <button
              key={preset.id}
              type="button"
              disabled={busyKey === `preset:${preset.id}`}
              onClick={() => void handleCreatePreset(preset)}
              className="inline-flex items-center gap-1.5 px-2.5 py-1 text-xs rounded border border-line hover:bg-raised disabled:grayscale disabled:cursor-not-allowed cursor-pointer"
            >
              <Sparkles className="w-3 h-3 text-accent" />
              {preset.label}
            </button>
          ))}
        </div>

        {showNewProject && (
          <form
            onSubmit={(e) => void handleCreateCustomProject(e)}
            className="pt-4 border-t border-line grid grid-cols-1 md:grid-cols-12 gap-3"
          >
            <div className="md:col-span-4 space-y-1">
              <label htmlFor="orch-proj-name" className="block text-xs font-medium text-ink">
                {__t('nazwa-projektu-misji-pexp75')}</label>
              <input aria-label={__t('audyt-bezpieczenstwa-hardening-w4lefq')}
                id="orch-proj-name"
                type="text"
                required
                value={newProjName}
                onChange={(e) => setNewProjName(e.target.value)}
                placeholder={__t('np-refaktoryzacja-modulu-platnosci-crbfes')}
                className="w-full px-3 py-1.5 text-xs rounded-md bg-raised border border-line"
              />
            </div>
            <div className="md:col-span-6 space-y-1">
              <label htmlFor="orch-proj-goal" className="block text-xs font-medium text-ink">
                {__t('glowny-cel-projektu-ru2fr5')}</label>
              <input aria-label={__t('glowny-cel-projektu-ru2fr5')}
                id="orch-proj-goal"
                type="text"
                required
                value={newProjGoal}
                onChange={(e) => setNewProjGoal(e.target.value)}
                placeholder={__t('co-zespol-agentow-ma-wspolnie-fd7w00')}
                className="w-full px-3 py-1.5 text-xs rounded-md bg-raised border border-line"
              />
            </div>
            <div className="md:col-span-2 flex flex-col justify-end gap-2">
              <label className="inline-flex items-center gap-1.5 text-xs text-ink cursor-pointer">
                <input
                  type="checkbox"
                  checked={newProjEnforce}
                  onChange={(e) => setNewProjEnforce(e.target.checked)}
                />
                {__t('wymuszaj-blokady-zapisu-r26crl')}{' '}</label>
              <button
                type="submit"
                disabled={busyKey === 'create-project'}
                className="px-3 py-1.5 text-xs font-medium rounded-md bg-ok hover:bg-ok text-on-accent disabled:grayscale disabled:cursor-not-allowed cursor-pointer"
              >
                {__t('utworz-projekt-jpnvvj')}</button>
            </div>
          </form>
        )}

        {error && (
        <ListState
          kind="error"
          message={safeErrorMessage(error, __t('r352.error.none'))}
          onAction={() => void loadData()}
        />
      )}
        {notice && (
          <div className="p-3 rounded-md border border-ok bg-ok-soft text-xs text-ink flex items-center gap-2">
            <Check className="w-4 h-4 shrink-0" />
            <span>{notice}</span>
          </div>
        )}
      </section>

      {/* Dojo Task Prioritizer (RL Bottleneck Resolver) */}
      <DojoTaskPrioritizerPanel
        selectedProjectId={selectedProject?.id ?? null}
        onPrioritiesApplied={() => void loadData()}
      />

      {/* Autonomous Swarm Mode (Dynamic Task Negotiation & Parallel Jobs) */}
      <AutonomousSwarmPanel
        key={selectedProject?.id}
        projectId={selectedProject?.id ?? null}
        refreshSignal={refreshSignal}
        onSwarmCycleCompleted={() => void loadData()}
        onNavigate={onNavigate}
      />

      {/* Autonomous Swarm Analytics Dashboard (Negotiation Success Rates & Swarm Throughput Metrics) */}
      <AutonomousSwarmAnalyticsDashboard
        projectId={selectedProject?.id ?? null}
        refreshSignal={refreshSignal}
        onSwarmCycleTriggered={() => void loadData()}
        onNavigate={onNavigate}
      />

      {projects.length === 0 ? (
        <section className="bg-surface border border-line rounded-lg p-8 text-center space-y-3">
          <Users className="w-8 h-8 text-muted-ink mx-auto" />
          <h3 className="text-sm font-semibold">{__t('brak-aktywnych-projektow-orkiestracji-vht36a')}</h3>
          <p className="text-xs text-muted-ink max-w-md mx-auto">
            {__t('wybierz-jeden-z-szablonow-startowych-eoq055')}</p>
        </section>
      ) : (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
          {/* Left column: Projects list */}
          <div className="lg:col-span-3 bg-surface border border-line rounded-lg overflow-hidden">
            <div className="px-4 py-3 border-b border-line flex items-center justify-between">
              <h3 className="text-xs font-semibold uppercase tracking-wider text-ink">
                {__t('r130.missions', { count: projects.length })}
              </h3>
            </div>
            <div className="divide-y divide-line max-h-[540px] overflow-y-auto">
              {projects.map((p) => {
                const active = p.id === selectedProject?.id
                return (
                  <button
                    key={p.id}
                    type="button"
                    onClick={() => setSelectedProjectId(p.id)}
                    className={`w-full text-left p-3.5 space-y-1 transition-colors cursor-pointer ${
                      active ? 'bg-accent/10 ring-1 ring-inset ring-accent/40' : 'hover:bg-raised'
                    }`}
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-xs font-semibold truncate">{p.name}</span>
                      <span className="text-micro font-mono text-muted-ink">{MISSION_STATUS_LABEL[p.status]}</span>
                    </div>
                    <p className="text-xs text-muted-ink line-clamp-2">{p.goal}</p>
                    <div className="flex flex-wrap items-center gap-2 pt-1 text-micro font-mono text-muted-ink tabular-nums">
                      <span>{p.workstreams.length} {__t('agentow-f9z548')}</span>
                      <span>· {p.contracts.length} {__t('kontraktow-ylf139')}</span>
                      {p.dependencyAnalysis?.hasCycles && (
                        <span className="text-danger">{__t('cykl-zaleznosci-4hpbkx')}</span>
                      )}
                      {p.overlaps.length > 0 && (
                        <span className="text-warn">· {p.overlaps.length} {__t('kolizji-sciezek-mmxqdj')}</span>
                      )}
                      {p.leaseViolations.length > 0 && (
                        <span className="text-danger">· {p.leaseViolations.length} {__t('blokad-ct2rso')}</span>
                      )}
                    </div>
                  </button>
                )
              })}
            </div>
          </div>

          {/* Right column: Active Project Workspace */}
          {selectedProject && (
            <div className="lg:col-span-9 space-y-6">
              {/* Project Status & Lease Guard Controls */}
              <section className="bg-surface border border-line rounded-lg p-5 space-y-4">
                <div className="flex flex-wrap items-start justify-between gap-4">
                  <div className="space-y-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <h3 className="text-base font-semibold">{selectedProject.name}</h3>
                      <span className="text-xs font-mono text-muted-ink">({selectedProject.id})</span>
                    </div>
                    <p className="text-xs text-ink">{selectedProject.goal}</p>
                  </div>

                  <div className="flex flex-wrap items-center gap-2">
                    <select
                      aria-label={__t('status-misji-projektowej-ubjb7p')}
                      value={selectedProject.status}
                      onChange={(e) => void handlePatchProject({ status: e.target.value as ProjectMissionStatus })}
                      className="px-2.5 py-1.5 text-xs rounded-md bg-raised border border-line"
                    >
                      <option value="planning">{__t('planowanie-7a2g4t')}</option>
                      <option value="active">{__t('aktywna-blokady-aktywne-eiykj6')}</option>
                      <option value="paused">{__t('wstrzymana-mut3rz')}</option>
                      <option value="completed">{__t('zakonczona-sswwq9')}</option>
                    </select>

                    <button
                      type="button"
                      onClick={() => void handlePatchProject({ autoEnforceLeases: !selectedProject.autoEnforceLeases })}
                      className={`inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-md border cursor-pointer ${
                        selectedProject.autoEnforceLeases
                          ? 'border-ok bg-ok-soft text-ok'
                          : 'border-line text-ink'
                      }`}
                    >
                      {selectedProject.autoEnforceLeases ? <Lock className="w-3.5 h-3.5" /> : <Unlock className="w-3.5 h-3.5" />}
                      {selectedProject.autoEnforceLeases ? __t('mcp-write-leases-wymuszane-e5rpt4') : __t('mcp-write-leases-luzne-ietryo')}
                    </button>

                    <button
                      type="button"
                      onClick={() =>
                        void handlePatchProject({
                          requirePeerReviewSignOff: !selectedProject.requirePeerReviewSignOff,
                        })
                      }
                      className={`inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-md border cursor-pointer ${
                        selectedProject.requirePeerReviewSignOff
                          ? 'border-accent bg-accent-soft text-accent'
                          : 'border-line text-ink'
                      }`}
                    >
                      <ShieldCheck className="w-3.5 h-3.5" />
                      {selectedProject.requirePeerReviewSignOff
                        ? __t('bramka-peer-review-dojo-wymuszana-99sta4')
                        : __t('bramka-peer-review-dojo-opcjonalna-21nk62')}
                    </button>

                    <button
                      type="button"
                      onClick={() => onNavigate('dojo-scheduler', selectedProject.id)}
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-md border border-line hover:bg-raised cursor-pointer"
                    >
                      <CalendarClock className="w-3.5 h-3.5 text-accent" />
                      {__t('harmonogram-dojo-yu4a5m')}{' '}</button>

                    <button
                      type="button"
                      disabled={busyKey === `sched-trigger:${selectedProject.id}`}
                      onClick={() => void handleTriggerProjectScheduled()}
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-md border border-line hover:bg-raised disabled:grayscale disabled:cursor-not-allowed cursor-pointer"
                    >
                      <Zap className="w-3.5 h-3.5 text-warn" />
                      {__t('wyzwol-cykliczne-6od1fv')}{' '}</button>

                    <button
                      type="button"
                      onClick={() => void handleDeleteProject()}
                      title={__t('usun-projekt-k256rx')}
                      className="p-1.5 rounded-md border border-line text-muted-ink hover:text-danger cursor-pointer"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </div>
                </div>

                {/* Overlap Conflict Radar */}
                {selectedProject.overlaps.length > 0 ? (
                  <div className="p-3.5 rounded-md border border-warn bg-warn-soft/70 space-y-2">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div className="flex items-center gap-2 text-xs font-semibold text-warn">
                        <ShieldAlert className="w-4 h-4" />
                        {__t('wykryto-99kbly')}{' '}{selectedProject.overlaps.length} {__t('nakladajacych-sie-wzorcow-sciezek-miedzy-ov0c18')}{' '}</div>
                      <button
                        type="button"
                        disabled={busyKey === 'auto-partition'}
                        onClick={() => void handleAutoPartition()}
                        className="inline-flex items-center gap-1.5 px-3 py-1 text-xs font-medium rounded bg-warn hover:bg-warn text-on-accent disabled:grayscale disabled:cursor-not-allowed cursor-pointer"
                      >
                        <ArrowRightLeft className="w-3.5 h-3.5" />
                        {__t('auto-izoluj-sciezki-8xwf6u')}{' '}</button>
                    </div>
                    <ul className="space-y-1 text-xs font-mono text-warn">
                      {selectedProject.overlaps.map((ov, i) => (
                        <li key={i}>
                          • {ov.workstreamAAgent} ({ov.patternA}) ↔ {ov.workstreamBAgent} ({ov.patternB})
                        </li>
                      ))}
                    </ul>
                  </div>
                ) : (
                  <div className="p-3 rounded-md border border-ok-soft bg-ok-soft/50 flex flex-wrap items-center justify-between gap-2 text-xs text-ink">
                    <span className="inline-flex items-center gap-2">
                      <ShieldCheck className="w-4 h-4" />
                      {__t('matryca-sciezek-jest-rozlaczna-agenci-q5hxw5')}{' '}</span>
                    <button
                      type="button"
                      onClick={() => void handleAutoPartition()}
                      className="text-xs underline cursor-pointer"
                    >
                      {__t('sprawdz-izolacje-ponownie-72anio')}</button>
                  </div>
                )}
              </section>

              {/* Global Resource Governor Panel */}
              <section className="bg-surface border border-line rounded-lg p-5 space-y-4">
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div className="space-y-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <Gauge className="w-4 h-4 text-accent" />
                      <h3 className="text-xs font-semibold uppercase tracking-wider text-ink">
                        {__t('global-resource-governor-pamiec-agentow-o65va3')}</h3>
                      {selectedGovernorSnapshot && (
                        <span
                          className={`inline-flex items-center gap-1 px-2 py-0.5 text-xs font-medium rounded border ${PRESSURE_BADGE[selectedGovernorSnapshot.pressureLevel].className}`}
                        >
                          <Activity className="w-3 h-3" />
                          {PRESSURE_BADGE[selectedGovernorSnapshot.pressureLevel].label}
                        </span>
                      )}
                    </div>
                    <p className="text-xs text-ink">
                      {__t('monitoruje-zuzycie-tokenow-i-pamieci-vgzzq7')}</p>
                  </div>

                  <button
                    type="button"
                    role="switch"
                    aria-checked={selectedProject.resourceBudget.autoThrottleNonCritical}
                    disabled={busyKey === 'gov-update'}
                    onClick={() =>
                      void handleUpdateGovernor({
                        autoThrottleNonCritical: !selectedProject.resourceBudget.autoThrottleNonCritical,
                      })
                    }
                    className={`inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-md border cursor-pointer shrink-0 ${
                      selectedProject.resourceBudget.autoThrottleNonCritical
                        ? 'border-accent bg-accent-soft text-accent'
                        : 'border-line text-ink'
                    }`}
                  >
                    <Zap className="w-3.5 h-3.5" />
                    {selectedProject.resourceBudget.autoThrottleNonCritical
                      ? __t('auto-governor-aktywny-878cuq')
                      : __t('auto-governor-reczny-2elxd3')}
                  </button>
                </div>

                {selectedGovernorSnapshot && (
                  <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-3">
                    <div className="p-3 rounded-md border border-line bg-raised/70 space-y-1.5">
                      <div className="flex items-center justify-between text-xs text-muted-ink">
                        <span>{__t('zuzycie-tokenow-projektu-2n62uv')}</span>
                        <span className="font-mono tabular-nums font-semibold text-ink">
                          {selectedGovernorSnapshot.tokenUtilizationPct}%
                        </span>
                      </div>
                      <div className="text-sm font-mono tabular-nums font-semibold">
                        {selectedGovernorSnapshot.totalTokensUsed.toLocaleString('pl-PL')} /{' '}
                        {selectedGovernorSnapshot.budget.maxTokenBudget.toLocaleString('pl-PL')}
                      </div>
                      <div className="h-1.5 w-full rounded bg-raised overflow-hidden">
                        <div
                          className={`h-full transition-all ${
                            selectedGovernorSnapshot.tokenUtilizationPct >= selectedGovernorSnapshot.triggerThresholdPct
                              ? 'bg-danger'
                              : selectedGovernorSnapshot.tokenUtilizationPct >= 60
                                ? 'bg-warn'
                                : 'bg-accent'
                          }`}
                          style={{ width: `${Math.min(100, selectedGovernorSnapshot.tokenUtilizationPct)}%` }}
                        />
                      </div>
                    </div>

                    <div className="p-3 rounded-md border border-line bg-raised/70 space-y-1.5">
                      <div className="flex items-center justify-between text-xs text-muted-ink">
                        <span>{__t('pamiec-mcp-utf-8-wpisy-i91ruy')}</span>
                        <span className="font-mono tabular-nums font-semibold text-ink">
                          {selectedGovernorSnapshot.memoryBytesUtilizationPct}%
                        </span>
                      </div>
                      <div className="text-sm font-mono tabular-nums font-semibold">
                        {(selectedGovernorSnapshot.totalMemoryBytes / 1024).toFixed(1)} KB ·{' '}
                        {selectedGovernorSnapshot.totalMemoryEntries} {__t('wpisow-o7qdrs')}{' '}</div>
                      <p className="text-xs font-mono tabular-nums text-muted-ink">
                        {__t('limit-qvdokq')}{' '}{Math.round(selectedGovernorSnapshot.budget.maxMemoryBytes / 1024)} KB /{' '}
                        {selectedGovernorSnapshot.budget.maxMemoryEntries} {__t('wpisow-o7qdrs')}{' '}</p>
                    </div>

                    <div className="p-3 rounded-md border border-line bg-raised/70 space-y-1.5">
                      <div className="flex items-center justify-between text-xs text-muted-ink">
                        <span>{__t('rezerwa-collaborative-tzggig')}</span>
                        <span className="font-mono tabular-nums font-semibold text-accent">
                          {selectedGovernorSnapshot.budget.reservePctForCollaborative}%
                        </span>
                      </div>
                      <div className="text-sm font-mono tabular-nums font-semibold">
                        {selectedGovernorSnapshot.reservedCollaborativeTokens.toLocaleString('pl-PL')} tok
                      </div>
                      <p className="text-xs font-mono tabular-nums text-muted-ink">
                        {__t('chronione-gd8n66')}{' '}{selectedGovernorSnapshot.activeCollaborativeCount} {__t('prog-jiz39o')}{' '}
                        {selectedGovernorSnapshot.triggerThresholdPct}%
                      </p>
                    </div>

                    <div className="p-3 rounded-md border border-line bg-raised/70 space-y-1.5">
                      <div className="flex items-center justify-between text-xs text-muted-ink">
                        <span>{__t('aktywne-zadania-dojo-9matrl')}</span>
                        <span className="font-mono tabular-nums font-semibold text-ink">
                          {selectedGovernorSnapshot.activeDojoRunsCount} {__t('aktywnych-7m78rl')}{' '}</span>
                      </div>
                      <div className="text-sm font-mono tabular-nums font-semibold">
                        {selectedGovernorSnapshot.remainingCapacityTokens.toLocaleString('pl-PL')} tok wolnych
                      </div>
                      <p className="text-xs font-mono tabular-nums text-muted-ink">
                        {__t('globalnie-wstrzymane-fmb8pi')}{' '}{governorReport?.totals.pausedByGovernorCount ?? 0} {__t('obnizone-6njyz0')}{' '}
                        {governorReport?.totals.throttledWorkstreamsCount ?? 0}
                      </p>
                    </div>
                  </div>
                )}

                {/* Governor Policy & Budget Controls */}
                <form
                  onSubmit={(e) => void handleSaveGovernorBudgetForm(e)}
                  className="grid grid-cols-1 md:grid-cols-12 gap-3 pt-2 border-t border-line items-end"
                >
                  <div className="md:col-span-3 space-y-1">
                    <label htmlFor="gov-throttle-mode" className="block text-xs font-medium">
                      {__t('tryb-ochrony-pojemnosci-ancrn5')}</label>
                    <select aria-label={__t('status-misji-projektowej-ubjb7p')}
                      id="gov-throttle-mode"
                      value={selectedProject.resourceBudget.throttleMode}
                      disabled={busyKey === 'gov-update'}
                      onChange={(e) =>
                        void handleUpdateGovernor({ throttleMode: e.target.value as GovernorThrottleMode })
                      }
                      className="w-full px-2.5 py-1.5 text-xs rounded bg-raised border border-line"
                    >
                      <option value="lower_priority_first">{__t('obnizaj-priorytet-najpierw-normal-low-ys26m8')}</option>
                      <option value="pause_immediately">{__t('wstrzymuj-natychmiast-pause-immediately-95oolr')}</option>
                    </select>
                  </div>
                  <div className="md:col-span-2 space-y-1">
                    <label htmlFor="gov-max-tokens" className="block text-xs font-medium">
                      {__t('budzet-tokenow-yvnj6i')}</label>
                    <input aria-label={__t('budzet-tokenow-yvnj6i')}
                      id="gov-max-tokens"
                      type="number"
                      min={1000}
                      step={1000}
                      value={govMaxTokens}
                      onChange={(e) => setGovMaxTokens(e.target.value)}
                      className="w-full px-2.5 py-1.5 text-xs font-mono tabular-nums rounded bg-raised border border-line"
                    />
                  </div>
                  <div className="md:col-span-2 space-y-1">
                    <label htmlFor="gov-max-mem" className="block text-xs font-medium">
                      {__t('limit-pamieci-kb-y7xmgc')}</label>
                    <input aria-label={__t('limit-pamieci-kb-y7xmgc')}
                      id="gov-max-mem"
                      type="number"
                      min={1}
                      value={govMaxMemKb}
                      onChange={(e) => setGovMaxMemKb(e.target.value)}
                      className="w-full px-2.5 py-1.5 text-xs font-mono tabular-nums rounded bg-raised border border-line"
                    />
                  </div>
                  <div className="md:col-span-2 space-y-1">
                    <label htmlFor="gov-reserve-pct" className="block text-xs font-medium">
                      {__t('rezerwa-collab-l3kvn0')}</label>
                    <input aria-label={__t('rezerwa-collab-l3kvn0')}
                      id="gov-reserve-pct"
                      type="number"
                      min={5}
                      max={80}
                      value={govReservePct}
                      onChange={(e) => setGovReservePct(e.target.value)}
                      className="w-full px-2.5 py-1.5 text-xs font-mono tabular-nums rounded bg-raised border border-line"
                    />
                  </div>
                  <div className="md:col-span-3 flex flex-wrap items-center gap-1.5">
                    <button
                      type="submit"
                      disabled={busyKey === 'gov-update'}
                      className="px-2.5 py-1.5 text-xs font-medium rounded border border-line hover:bg-raised disabled:grayscale disabled:cursor-not-allowed cursor-pointer"
                    >
                      {__t('zapisz-limity-fd6unw')}</button>
                    <button
                      type="button"
                      disabled={busyKey === 'gov-enforce'}
                      onClick={() => void handleEnforceGovernor()}
                      className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-medium rounded bg-warn hover:bg-warn text-on-accent disabled:grayscale disabled:cursor-not-allowed cursor-pointer"
                    >
                      <PauseCircle className="w-3.5 h-3.5" />
                      {__t('egzekwuj-teraz-m46of5')}{' '}</button>
                    {selectedProject.workstreams.some((w) => w.governorAction !== 'none') && (
                      <button
                        type="button"
                        disabled={busyKey === 'gov-restore'}
                        onClick={() => void handleRestoreGovernor()}
                        className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-medium rounded bg-ok hover:bg-ok text-on-accent disabled:grayscale disabled:cursor-not-allowed cursor-pointer"
                      >
                        <RotateCcw className="w-3.5 h-3.5" />
                        {__t('przywroc-895aqh')}{' '}</button>
                    )}
                  </div>
                </form>

                {/* Per-workstream real-time telemetry table */}
                {selectedGovernorSnapshot && selectedGovernorSnapshot.workstreams.length > 0 && (
                  <div className="overflow-x-auto border border-line rounded-md">
                    <table className="w-full text-left text-xs border-collapse">
                      <thead className="bg-raised text-xs text-muted-ink border-b border-line">
                        <tr>
                          <th className="py-2 px-3 font-medium">{__t('r130.agentWorkstream')}</th>
                          <th className="py-2 px-3 font-medium">{__t('priorytet-6zsmwr')}</th>
                          <th className="py-2 px-3 font-medium">{__t('typ-przeplywu-qztq4y')}</th>
                          <th className="py-2 px-3 font-medium text-right">{__t('tokeny-ld3rch')}</th>
                          <th className="py-2 px-3 font-medium text-right">{__t('pamiec-mcp-9jcmjo')}</th>
                          <th className="py-2 px-3 font-medium">{__t('stan-governor-m21tk9')}</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-line">
                        {selectedGovernorSnapshot.workstreams.map((item) => {
                          const wsObj = selectedProject.workstreams.find((w) => w.id === item.workstreamId)
                          return (
                            <tr key={item.workstreamId} className="hover:bg-raised/70">
                              <td className="py-2 px-3">
                                <div className="font-medium">{item.agentName}</div>
                                <div className="text-xs font-mono text-muted-ink">
                                  @{item.agentId} · {STATUS_LABEL[item.status]}
                                </div>
                              </td>
                              <td className="py-2 px-3">
                                {wsObj ? (
                                  <select
                                    aria-label={__t('priorytet-dla-0-kqxzma', { 0: item.agentId })}
                                    value={wsObj.priority}
                                    disabled={busyKey === `ws-prio:${wsObj.id}`}
                                    onChange={(e) =>
                                      void handleWorkstreamPriorityChange(wsObj, e.target.value as WorkstreamPriority)
                                    }
                                    className="px-2 py-1 text-xs rounded bg-raised border border-line cursor-pointer"
                                  >
                                    {Object.entries(PRIORITY_LABEL).map(([val, lbl]) => (
                                      <option key={val} value={val}>
                                        {lbl}
                                      </option>
                                    ))}
                                  </select>
                                ) : (
                                  PRIORITY_LABEL[item.priority]
                                )}
                              </td>
                              <td className="py-2 px-3">
                                {wsObj ? (
                                  <button
                                    type="button"
                                    disabled={busyKey === `ws-collab:${wsObj.id}`}
                                    onClick={() => void handleToggleWorkstreamCollab(wsObj)}
                                    className={`px-2 py-1 text-xs font-medium rounded border cursor-pointer ${
                                      wsObj.isCollaborativeWorkflow
                                        ? 'border-accent bg-accent-soft text-accent'
                                        : 'border-line text-ink'
                                    }`}
                                  >
                                    {wsObj.isCollaborativeWorkflow ? __t('chroniony-collab-0jsnjp') : __t('standardowy-0pnjq5')}
                                  </button>
                                ) : null}
                              </td>
                              <td className="py-2 px-3 text-right font-mono tabular-nums">
                                {item.tokensUsed.toLocaleString('pl-PL')}
                              </td>
                              <td className="py-2 px-3 text-right font-mono tabular-nums">
                                <div>
                                  {(item.memoryBytes / 1024).toFixed(1)} KB ({item.memoryEntries})
                                </div>
                                {item.largestMemoryKey && (
                                  <div className="text-micro text-muted-ink max-w-[180px] ml-auto truncate" title={item.largestMemoryKey}>
                                    {item.largestMemoryKey}
                                  </div>
                                )}
                              </td>
                              <td className="py-2 px-3 text-xs">
                                {item.governorAction === 'paused_by_governor' ? (
                                  <span className="text-danger font-medium">
                                    {__t('wstrzymany-przez-governor-9x13ou')}</span>
                                ) : item.governorAction === 'throttled_low_priority' ? (
                                  <span className="text-warn font-medium">
                                    {__t('obnizony-priorytet-low-is0sg0')}</span>
                                ) : (
                                  <span className="text-muted-ink">{__t('pelna-pojemnosc-1xsqtn')}</span>
                                )}
                              </td>
                            </tr>
                          )
                        })}
                      </tbody>
                    </table>
                  </div>
                )}

                {selectedGovernorSnapshot && selectedGovernorSnapshot.recentEvents.length > 0 && (
                  <div className="pt-2 border-t border-line space-y-1.5">
                    <span className="text-xs font-medium text-muted-ink block">
                      {__t('ostatnie-zdarzenia-global-resource-governor-86pk8x')}</span>
                    <div className="space-y-1 max-h-28 overflow-y-auto">
                      {selectedGovernorSnapshot.recentEvents.slice(0, 5).map((ev) => (
                        <div
                          key={ev.id}
                          className="text-xs font-mono text-ink flex flex-wrap items-center justify-between gap-2 bg-raised px-2.5 py-1 rounded border border-line"
                        >
                          <span className="truncate max-w-2xl" title={ev.reason}>
                            [{ev.action}] {ev.targetAgentId ? `@${ev.targetAgentId} · ` : ''}
                            {ev.reason}
                          </span>
                          <span className="text-muted-ink tabular-nums shrink-0">{formatTimestamp(ev.ts)}</span>
                        </div>
                      ))}
                    </div>
                  </div>
                )}
              </section>

              {/* Agent Dependency Graph Visualization */}
              <section className="bg-surface border border-line rounded-lg p-5 space-y-4">
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <div className="space-y-1">
                    <div className="flex items-center gap-2">
                      <GitBranch className="w-4 h-4 text-accent" />
                      <h3 className="text-xs font-semibold uppercase tracking-wider text-ink">
                        {__t('agent-dependency-graph-zaleznosci-cykle-9s2c73')}</h3>
                    </div>
                    <p className="text-xs text-ink">
                      {__t('wizualizuje-jawne-zaleznosci-pomiedzy-workstream-j1rs63')}</p>
                  </div>
                  <div className="flex flex-wrap items-center gap-3 text-xs font-mono tabular-nums text-muted-ink">
                    <span>{__t('sciezka-krytyczna-8ywhun')}{' '}{selectedProject.dependencyAnalysis.criticalPathIds.length} {__t('etapow-d0hazj')}</span>
                    <span>{__t('waskie-gardla-s66syx')}{' '}{selectedProject.dependencyAnalysis.bottlenecks.length}</span>
                    <span
                      className={
                        selectedProject.dependencyAnalysis.hasCycles
                          ? 'text-danger font-semibold'
                          : 'text-ok'
                      }
                    >
                      · {selectedProject.dependencyAnalysis.hasCycles ? __t('wykryto-cykl-lx0dop') : __t('acykliczny-dag-rz0oua')}
                    </span>
                  </div>
                </div>

                <AgentDependencyGraph
                  project={selectedProject}
                  resourceUsageByWsId={resourceUsageByWsId}
                  busyKey={busyKey}
                  onToggleDependency={handleToggleDependency}
                  onBreakCycleEdge={handleBreakCycleEdge}
                  onOpenWorkstreamEdit={openEditWorkstreamForm}
                />
              </section>

              {/* Agent Workstreams Matrix */}
              <section className="bg-surface border border-line rounded-lg p-5 space-y-4">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-2">
                    <FolderLock className="w-4 h-4 text-accent" />
                    <h3 className="text-xs font-semibold uppercase tracking-wider text-ink">
                      {__t('przydzial-agentow-wylaczne-sciezki-pracy-57cwl4')}{selectedProject.workstreams.length})
                    </h3>
                  </div>
                  <button
                    type="button"
                    onClick={openNewWorkstreamForm}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-md border border-line hover:bg-raised cursor-pointer"
                  >
                    <Plus className="w-3.5 h-3.5" />
                    {__t('dodaj-agenta-workstream-jol2xt')}{' '}</button>
                </div>

                {showWsForm && (
                  <form
                    onSubmit={(e) => void handleSaveWorkstream(e)}
                    className="p-4 rounded-md border border-accent bg-raised space-y-3"
                  >
                    <div className="flex items-center justify-between">
                      <h4 className="text-xs font-semibold">
                        {editingWsId ? __t('edycja-workstreamu-0-b2uy38', { 0: wsAgentId }) : __t('nowy-workstream-agenta-mp1o5t')}
                      </h4>
                      <button
                        type="button"
                        onClick={() => setShowWsForm(false)}
                        className="text-xs text-muted-ink hover:underline cursor-pointer"
                      >
                        {__t('anuluj-kr93jw')}</button>
                    </div>
                    <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                      <div className="space-y-1">
                        <label htmlFor="ws-agent-id" className="block text-xs font-medium">
                          {__t('r130.agentIdPlaceholder', { example: 'agent-backend' })}
                        </label>
                        <input aria-label={__t('priorytet-dla-0-kqxzma')}
                          id="ws-agent-id"
                          type="text"
                          required
                          value={wsAgentId}
                          onChange={(e) => setWsAgentId(e.target.value)}
                          className="w-full px-2.5 py-1.5 text-xs font-mono rounded bg-surface border border-line"
                        />
                      </div>
                      <div className="space-y-1">
                        <label htmlFor="ws-agent-name" className="block text-xs font-medium">
                          {__t('nazwa-wyswietlana-toehsw')}</label>
                        <input aria-label={__t('nazwa-wyswietlana-toehsw')}
                          id="ws-agent-name"
                          type="text"
                          value={wsAgentName}
                          onChange={(e) => setWsAgentName(e.target.value)}
                          className="w-full px-2.5 py-1.5 text-xs rounded bg-surface border border-line"
                        />
                      </div>
                      <div className="space-y-1">
                        <label htmlFor="ws-role" className="block text-xs font-medium">
                          {__t('rola-54118l')}</label>
                        <input aria-label={__t('rola-54118l')}
                          id="ws-role"
                          type="text"
                          value={wsRole}
                          onChange={(e) => setWsRole(e.target.value)}
                          placeholder={__t('r130.example', { example: 'Backend / API' })}
                          className="w-full px-2.5 py-1.5 text-xs rounded bg-surface border border-line"
                        />
                      </div>
                    </div>

                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                      <div className="space-y-1">
                        <label htmlFor="ws-owned" className="block text-xs font-medium">
                          {__t('wylaczne-sciezki-zapisu-ownedpaths-oddzielone-t731vy')}</label>
                        <input aria-label={__t('wylaczne-sciezki-zapisu-ownedpaths-oddzielone-t731vy')}
                          id="ws-owned"
                          type="text"
                          value={wsOwnedRaw}
                          onChange={(e) => setWsOwnedRaw(e.target.value)}
                          placeholder="src/server/**, server.ts"
                          className="w-full px-2.5 py-1.5 text-xs font-mono rounded bg-surface border border-line"
                        />
                      </div>
                      <div className="space-y-1">
                        <label htmlFor="ws-readonly" className="block text-xs font-medium">
                          {__t('sciezki-tylko-do-odczytu-readonlypaths-jfpnab')}</label>
                        <input aria-label={__t('sciezki-tylko-do-odczytu-readonlypaths-jfpnab')}
                          id="ws-readonly"
                          type="text"
                          value={wsReadOnlyRaw}
                          onChange={(e) => setWsReadOnlyRaw(e.target.value)}
                          placeholder="src/types.ts, tests/**"
                          className="w-full px-2.5 py-1.5 text-xs font-mono rounded bg-surface border border-line"
                        />
                      </div>
                    </div>

                    <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                      <div className="sm:col-span-2 space-y-1">
                        <label htmlFor="ws-goal" className="block text-xs font-medium">
                          {__t('zadanie-agenta-86svx3')}</label>
                        <input aria-label={__t('zadanie-agenta-86svx3')}
                          id="ws-goal"
                          type="text"
                          value={wsGoal}
                          onChange={(e) => setWsGoal(e.target.value)}
                          className="w-full px-2.5 py-1.5 text-xs rounded bg-surface border border-line"
                        />
                      </div>
                      <div className="space-y-1">
                        <label htmlFor="ws-skill" className="block text-xs font-medium">
                          {__t('opcjonalny-skill-mcp-jqmyub')}</label>
                        <select aria-label={__t('opcjonalny-skill-mcp-jqmyub')}
                          id="ws-skill"
                          value={wsSkillSlug}
                          onChange={(e) => setWsSkillSlug(e.target.value)}
                          className="w-full px-2.5 py-1.5 text-xs rounded bg-surface border border-line"
                        >
                          <option value="">{__t('brak-ogolny-agent-rli39j')}</option>
                          {skills.map((sk) => (
                            <option key={sk.slug} value={sk.slug}>
                              {sk.name} ({sk.slug})
                            </option>
                          ))}
                        </select>
                      </div>
                    </div>

                    <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 items-start">
                      <div className="space-y-1">
                        <label htmlFor="ws-priority" className="block text-xs font-medium">
                          {__t('priorytet-global-resource-governor-4r5pns')}</label>
                        <select aria-label={__t('priorytet-global-resource-governor-4r5pns')}
                          id="ws-priority"
                          value={wsPriority}
                          onChange={(e) => setWsPriority(e.target.value as WorkstreamPriority)}
                          className="w-full px-2.5 py-1.5 text-xs rounded bg-surface border border-line"
                        >
                          <option value="critical">{__t('krytyczny-nie-wstrzymywany-5g02mp')}</option>
                          <option value="high">{__t('wysoki-iu62rz')}</option>
                          <option value="normal">{__t('normalny-95e2s7')}</option>
                          <option value="low">{__t('niski-pierwszy-do-wstrzymania-8wnvrx')}</option>
                        </select>
                      </div>
                      <div className="space-y-1 pt-5">
                        <label className="inline-flex items-center gap-2 text-xs cursor-pointer">
                          <input
                            type="checkbox"
                            checked={wsCollab}
                            onChange={(e) => setWsCollab(e.target.checked)}
                          />
                          <span>{__t('chroniony-workflow-kooperacyjny-collaborative-wcs473')}</span>
                        </label>
                      </div>
                      <div className="space-y-1">
                        <span className="block text-xs font-medium">{__t('zalezy-od-workstreamow-upstream-p2p4ha')}</span>
                        {selectedProject.workstreams.filter((w) => w.id !== editingWsId).length === 0 ? (
                          <p className="text-xs text-muted-ink">{__t('brak-innych-workstreamow-w-projekcie-5i0zkg')}</p>
                        ) : (
                          <div className="flex flex-wrap gap-2">
                            {selectedProject.workstreams
                              .filter((w) => w.id !== editingWsId)
                              .map((peer) => {
                                const checked = wsDeps.includes(peer.id) || wsDeps.includes(peer.agentId)
                                return (
                                  <label
                                    key={peer.id}
                                    className="inline-flex items-center gap-1.5 px-2 py-1 text-xs font-mono rounded border border-line bg-surface cursor-pointer"
                                  >
                                    <input
                                      type="checkbox"
                                      checked={checked}
                                      onChange={(e) => {
                                        if (e.target.checked) {
                                          setWsDeps((prev) => Array.from(new Set([...prev, peer.id])))
                                        } else {
                                          setWsDeps((prev) => prev.filter((d) => d !== peer.id && d !== peer.agentId))
                                        }
                                      }}
                                    />
                                    <span>@{peer.agentId}</span>
                                  </label>
                                )
                              })}
                          </div>
                        )}
                      </div>
                    </div>

                    <button
                      type="submit"
                      disabled={busyKey === 'save-ws'}
                      className="px-3.5 py-1.5 text-xs font-medium rounded bg-accent hover:bg-accent text-on-accent disabled:grayscale disabled:cursor-not-allowed cursor-pointer"
                    >
                      {__t('zapisz-workstream-u7bsob')}</button>
                  </form>
                )}

                <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                  {selectedProject.workstreams.map((ws) => {
                    const usage = resourceUsageByWsId[ws.id]
                    const wsReview = (selectedProject.peerReviews ?? []).find(
                      (r) => r.workstreamId === ws.id || r.authorAgentId === ws.agentId,
                    )
                    return (
                    <article
                      key={ws.id}
                      className="rounded-lg border border-line bg-raised/70 p-4 flex flex-col justify-between gap-3"
                    >
                      <div className="space-y-2.5">
                        <div className="flex items-start justify-between gap-2">
                          <div className="min-w-0">
                            <div className="flex items-center gap-2 flex-wrap">
                              <span className="text-xs font-semibold truncate">{ws.agentName}</span>
                              <span className="text-xs font-mono text-muted-ink">@{ws.agentId}</span>
                              {wsReview && (
                                <span
                                  className={`px-1.5 py-0.5 text-micro font-mono rounded border ${
                                    wsReview.status === 'approved'
                                      ? 'border-ok/40 bg-ok/10 text-ok font-semibold'
                                      : wsReview.status === 'rejected'
                                        ? 'border-danger/40 bg-danger/10 text-danger'
                                        : 'border-warn/40 bg-warn/10 text-warn'
                                  }`}
                                >
                                  {__t('peer-review-910dij')}{' '}{wsReview.status.toUpperCase()} ({wsReview.logicQualityScorePct}%)
                                </span>
                              )}
                            </div>
                            <p className="text-xs text-muted-ink">
                              {ws.role} {__t('priorytet-wbqx80')}{' '}{PRIORITY_LABEL[ws.priority]}
                              {ws.isCollaborativeWorkflow ? __t('chroniony-collab-rjtb18') : ''}
                            </p>
                          </div>

                          <select
                            aria-label={__t('status-dla-0-m1xh9a', { 0: ws.agentId })}
                            value={ws.status}
                            disabled={busyKey === `ws-status:${ws.id}`}
                            onChange={(e) => void handleWorkstreamStatusChange(ws, e.target.value as WorkstreamStatus)}
                            className={`px-2 py-1 text-xs font-medium rounded border cursor-pointer ${STATUS_CLASS[ws.status]}`}
                          >
                            {Object.entries(STATUS_LABEL).map(([val, label]) => (
                              <option key={val} value={val}>
                                {label}
                              </option>
                            ))}
                          </select>
                        </div>

                        {ws.governorAction !== 'none' && (
                          <div className="p-2 rounded border border-warn bg-warn-soft/70 text-xs text-ink flex items-center gap-1.5">
                            <Cpu className="w-3.5 h-3.5 shrink-0" />
                            <span>
                              {ws.governorNote ??
                                (ws.governorAction === 'paused_by_governor'
                                  ? __t('wstrzymany-przez-global-resource-governor-u46zap')
                                  : __t('priorytet-obnizony-przez-global-resource-9duhlj'))}
                            </span>
                          </div>
                        )}

                        {usage && (
                          <div className="text-xs font-mono tabular-nums text-muted-ink">
                            {__t('zasoby-kvq85j')}{' '}{usage.tokensUsed.toLocaleString('pl-PL')} tok ·{' '}
                            {(usage.memoryBytes / 1024).toFixed(1)} KB ({usage.memoryEntries} {__t('wpisow-pamieci-jsh5o3')}{' '}</div>
                        )}

                        <p className="text-xs text-ink leading-relaxed">{ws.goal}</p>

                        <div className="space-y-1.5 text-xs">
                          <div>
                            <span className="font-medium text-ok block mb-1">
                              {__t('wylaczny-zapis-ownedpaths-9ptaof')}</span>
                            {ws.ownedPaths.length > 0 ? (
                              <div className="flex flex-wrap gap-1.5">
                                {ws.ownedPaths.map((p) => (
                                  <code
                                    key={p}
                                    className="px-1.5 py-0.5 rounded bg-ok/10 border border-ok/30 text-ink font-mono"
                                  >
                                    {p}
                                  </code>
                                ))}
                              </div>
                            ) : (
                              <span className="text-muted-ink">{__t('brak-zastrzezonych-wzorcow-v7ue1k')}</span>
                            )}
                          </div>

                          {ws.readOnlyPaths.length > 0 && (
                            <div>
                              <span className="font-medium text-muted-ink block mb-1">{__t('tylko-odczyt-readonlypaths-rwktx8')}</span>
                              <div className="flex flex-wrap gap-1.5">
                                {ws.readOnlyPaths.map((p) => (
                                  <code
                                    key={p}
                                    className="px-1.5 py-0.5 rounded bg-raised/70 text-ink font-mono"
                                  >
                                    {p}
                                  </code>
                                ))}
                              </div>
                            </div>
                          )}
                        </div>

                        {(ws.progressNote || ws.boundSessionId || ws.lastRunId) && (
                          <div className="pt-2 border-t border-line text-xs space-y-1">
                            {ws.progressNote && (
                              <p className="text-ink">{__t('postep-lzgxik')}{' '}{ws.progressNote}</p>
                            )}
                            <div className="flex flex-wrap items-center gap-3 font-mono text-muted-ink">
                              {ws.boundSessionId && (
                                <button
                                  type="button"
                                  onClick={() => onNavigate('timeline', ws.boundSessionId!)}
                                  className="inline-flex items-center gap-1 text-accent hover:underline cursor-pointer"
                                >
                                  <History className="w-3 h-3" />
                                  {__t('sesja-bl52wj')}{' '}{ws.boundSessionId.slice(0, 16)}…
                                </button>
                              )}
                              {ws.lastRunId && (
                                <button
                                  type="button"
                                  onClick={() => onNavigate('dojo', ws.lastRunId!)}
                                  className="inline-flex items-center gap-1 text-ok hover:underline cursor-pointer"
                                >
                                  <Play className="w-3 h-3" />
                                  {__t('otworz-run-zko7m9')}{ws.lastRunId.slice(0, 12)})
                                </button>
                              )}
                            </div>
                          </div>
                        )}
                      </div>

                      <div className="pt-2 border-t border-line flex flex-wrap items-center justify-between gap-2">
                        <div className="flex flex-wrap items-center gap-1.5">
                          <button
                            type="button"
                            disabled={busyKey === `launch:${ws.id}`}
                            onClick={() => void handleLaunchWorkstreamInDojo(ws)}
                            className="inline-flex items-center gap-1 px-2.5 py-1 text-xs font-medium rounded bg-accent hover:bg-accent text-on-accent disabled:grayscale disabled:cursor-not-allowed cursor-pointer"
                          >
                            <Play className="w-3 h-3" />
                            {busyKey === `launch:${ws.id}` ? __t('uruchamianie-1rqxaw') : __t('uruchom-w-dojo-kh0n3j')}
                          </button>
                          <button
                            type="button"
                            onClick={() => handleSendWorkstreamDraftToDojo(ws)}
                            className="inline-flex items-center gap-1 px-2 py-1 text-xs rounded border border-line hover:bg-raised cursor-pointer"
                          >
                            {__t('szkic-bj29vt')}</button>
                          <button
                            type="button"
                            onClick={() => prefillPeerReviewFormForWorkstream(ws)}
                            className="inline-flex items-center gap-1 px-2 py-1 text-xs rounded border border-accent bg-accent-soft/70 text-ink hover:bg-accent-soft cursor-pointer"
                          >
                            <ShieldCheck className="w-3 h-3" />
                            {__t('plan-peer-review-4raf1m')}{' '}</button>
                          <button
                            type="button"
                            onClick={() => void handleCopyAgentBrief(ws)}
                            className="inline-flex items-center gap-1 px-2 py-1 text-xs rounded border border-line hover:bg-raised cursor-pointer"
                          >
                            {copiedId === ws.id ? <Check className="w-3 h-3 text-ok" /> : <Copy className="w-3 h-3" />}
                            {copiedId === ws.id ? __t('skopiowano-qkqmur') : __t('brief-mcp-1zp1xn')}
                          </button>
                        </div>

                        <div className="flex items-center gap-2 text-xs">
                          <button
                            type="button"
                            onClick={() => openEditWorkstreamForm(ws)}
                            className="text-ink hover:underline cursor-pointer"
                          >
                            {__t('edytuj-3g3i3m')}</button>
                          <button
                            type="button"
                            onClick={() => void handleRemoveWorkstream(ws)}
                            className="text-danger hover:underline cursor-pointer"
                          >
                            {__t('usun-t27asg')}</button>
                        </div>
                      </div>
                    </article>
                    )
                  })}
                </div>
              </section>

              {/* Collaboration Hub: Peer Reviews, Contracts, Handoff Bus, Blocked Collisions */}
              <section className="bg-surface border border-line rounded-lg overflow-hidden">
                <div className="px-5 pt-3 border-b border-line flex flex-wrap gap-2">
                  <button
                    type="button"
                    onClick={() => setCollabTab('peer_reviews')}
                    className={`px-3 py-2 text-xs font-medium border-b-2 transition-colors cursor-pointer flex items-center gap-1.5 ${
                      collabTab === 'peer_reviews'
                        ? 'border-accent text-accent'
                        : 'border-transparent text-ink'
                    }`}
                  >
                    <ShieldCheck className="w-3.5 h-3.5" />
                    {__t('peer-review-planow-zadan-konflikty-a34p65')}{(selectedProject.peerReviews ?? []).length})
                  </button>
                  <button
                    type="button"
                    onClick={() => setCollabTab('contracts')}
                    className={`px-3 py-2 text-xs font-medium border-b-2 transition-colors cursor-pointer flex items-center gap-1.5 ${
                      collabTab === 'contracts'
                        ? 'border-accent text-accent'
                        : 'border-transparent text-ink'
                    }`}
                  >
                    <FileCode2 className="w-3.5 h-3.5" />
                    {__t('kontrakty-interfejsow-94kht8')}{selectedProject.contracts.length})
                  </button>
                  <button
                    type="button"
                    onClick={() => setCollabTab('messages')}
                    className={`px-3 py-2 text-xs font-medium border-b-2 transition-colors cursor-pointer flex items-center gap-1.5 ${
                      collabTab === 'messages'
                        ? 'border-accent text-accent'
                        : 'border-transparent text-ink'
                    }`}
                  >
                    <MessageSquare className="w-3.5 h-3.5" />
                    {__t('magistrala-handoffow-n2ygny')}{selectedProject.messages.length}
                    {unresolvedCount > 0 ? __t('0-otwartych-88sf3p', { 0: unresolvedCount }) : ''})
                  </button>
                  <button
                    type="button"
                    onClick={() => setCollabTab('collisions')}
                    className={`px-3 py-2 text-xs font-medium border-b-2 transition-colors cursor-pointer flex items-center gap-1.5 ${
                      collabTab === 'collisions'
                        ? 'border-danger text-danger'
                        : 'border-transparent text-ink'
                    }`}
                  >
                    <ShieldAlert className="w-3.5 h-3.5" />
                    {__t('zablokowane-kolizje-mcp-n3vn5k')}{selectedProject.leaseViolations.length})
                  </button>
                </div>

                <div className="p-5">
                  {collabTab === 'peer_reviews' && (
                    <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-start">
                      <form
                        onSubmit={(e) => void handleSubmitTaskPlanReview(e)}
                        className="lg:col-span-5 space-y-3 bg-raised/70 p-4 rounded-lg border border-line"
                      >
                        <div className="space-y-1">
                          <h4 className="text-xs font-semibold flex items-center gap-1.5">
                            <ShieldCheck className="w-3.5 h-3.5 text-accent" />
                            {__t('zglos-plan-zadan-workstreamu-do-j96lns')}{' '}</h4>
                          <p className="text-xs text-muted-ink">
                            {__t('przed-wykonaniem-operacji-w-poligonie-y79wvr')}</p>
                        </div>

                        <div className="space-y-1">
                          <label htmlFor="pr-ws-select" className="block text-xs font-medium">
                            {__t('workstream-agent-zglaszajacy-plan-kjfba6')}</label>
                          <select aria-label={__t('status-dla-0-m1xh9a')}
                            id="pr-ws-select"
                            value={prWorkstreamId || selectedProject.workstreams[0]?.id || ''}
                            onChange={(e) => {
                              const ws = selectedProject.workstreams.find((w) => w.id === e.target.value)
                              setPrWorkstreamId(e.target.value)
                              if (ws) {
                                setPrPlanTitle(__t('plan-wykonawczy-dojo-0-14jpys', { 0: ws.agentName }))
                                setPrPlanSummary(ws.goal)
                                setPrTargetPathsRaw(ws.ownedPaths.join(', '))
                              }
                            }}
                            className="w-full px-2.5 py-1.5 text-xs rounded bg-surface border border-line"
                          >
                            {selectedProject.workstreams.map((w) => (
                              <option key={w.id} value={w.id}>
                                {w.agentName} (@{w.agentId}) — {w.role}
                              </option>
                            ))}
                          </select>
                        </div>

                        <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                          <div className="sm:col-span-2 space-y-1">
                            <label htmlFor="pr-plan-title" className="block text-xs font-medium">
                              {__t('tytul-planu-zadan-izcsxd')}</label>
                            <input aria-label={__t('tytul-planu-zadan-izcsxd')}
                              id="pr-plan-title"
                              type="text"
                              value={prPlanTitle}
                              onChange={(e) => setPrPlanTitle(e.target.value)}
                              placeholder={__t('np-wdrozenie-endpointow-rest-i-gkim8e')}
                              className="w-full px-2.5 py-1.5 text-xs rounded bg-surface border border-line"
                            />
                          </div>
                          <div className="space-y-1">
                            <label htmlFor="pr-req-approvals" className="block text-xs font-medium">
                              {__t('wymagane-podpisy-afpyuy')}</label>
                            <input aria-label={__t('wymagane-podpisy-afpyuy')}
                              id="pr-req-approvals"
                              type="number"
                              min={1}
                              max={5}
                              value={prRequiredApprovals}
                              onChange={(e) => setPrRequiredApprovals(Math.max(1, Number(e.target.value) || 1))}
                              className="w-full px-2.5 py-1.5 text-xs font-mono rounded bg-surface border border-line"
                            />
                          </div>
                        </div>

                        <div className="space-y-1">
                          <label htmlFor="pr-plan-summary" className="block text-xs font-medium">
                            {__t('podsumowanie-i-zalozenia-architektoniczne-d1lhyh')}</label>
                          <textarea aria-label={__t('podsumowanie-i-zalozenia-architektoniczne-d1lhyh')}
                            id="pr-plan-summary"
                            rows={2}
                            value={prPlanSummary}
                            onChange={(e) => setPrPlanSummary(e.target.value)}
                            placeholder={__t('cel-wykonania-w-dojo-oraz-vhe6gh')}
                            className="w-full px-2.5 py-1.5 text-xs rounded bg-surface border border-line"
                          />
                        </div>

                        <div className="space-y-1">
                          <label htmlFor="pr-target-paths" className="block text-xs font-medium">
                            {__t('planowane-sciezki-zapisu-w-dojo-2av7l0')}</label>
                          <input aria-label={__t('planowane-sciezki-zapisu-w-dojo-2av7l0')}
                            id="pr-target-paths"
                            type="text"
                            value={prTargetPathsRaw}
                            onChange={(e) => setPrTargetPathsRaw(e.target.value)}
                            placeholder={__t('r130.example', { example: 'server.ts, src/server/routes.ts' })}
                            className="w-full px-2.5 py-1.5 text-xs font-mono rounded bg-surface border border-line"
                          />
                        </div>

                        <div className="space-y-1">
                          <label htmlFor="pr-steps-raw" className="block text-xs font-medium">
                            {__t('kroki-wykonawcze-1-w-linii-r3giws')}{' '}<code className="font-mono">{__t('akcja-narzedzie-mcp-sciezka-oczekiwany-f0q2lw')}</code>)
                          </label>
                          <textarea
                            id="pr-steps-raw"
                            rows={4}
                            value={prStepsRaw}
                            onChange={(e) => setPrStepsRaw(e.target.value)}
                            className="w-full px-2.5 py-1.5 text-xs font-mono rounded bg-surface border border-line"
                          />
                        </div>

                        <button
                          type="submit"
                          disabled={busyKey === 'submit-peer-review'}
                          className="w-full px-3.5 py-2 text-xs font-medium rounded bg-accent hover:bg-accent text-on-accent disabled:grayscale disabled:cursor-not-allowed cursor-pointer"
                        >
                          {busyKey === 'submit-peer-review'
                            ? __t('analiza-konfliktow-dojo-i-rejestracja-ftuo8q')
                            : __t('zglos-plan-do-peer-review-akzp88')}
                        </button>
                      </form>

                      <div className="lg:col-span-7 space-y-3">
                        {(selectedProject.peerReviews ?? []).length === 0 ? (
                          <div className="p-6 rounded-lg border border-dashed border-line text-center space-y-2">
                            <ShieldCheck className="w-6 h-6 text-muted-ink mx-auto" />
                            <p className="text-xs font-medium text-ink">
                              {__t('brak-zgloszonych-planow-zadan-do-jsqhd0')}</p>
                            <p className="text-xs text-muted-ink max-w-md mx-auto">
                              {__t('wybierz-workstream-po-lewej-stronie-jr3ms7')}</p>
                          </div>
                        ) : (
                          (selectedProject.peerReviews ?? []).map((rev) => {
                            const peerCandidates = selectedProject.workstreams.filter(
                              (w) => w.agentId.toLowerCase() !== rev.authorAgentId.toLowerCase(),
                            )
                            const selectedReviewer =
                              prReviewerByReviewId[rev.id] ??
                              rev.assignedReviewerAgentIds[0] ??
                              peerCandidates[0]?.agentId ??
                              'auditor-gamma'
                            const approvedCount = rev.signOffs.filter((s) => s.decision === 'approved').length

                            return (
                              <div
                                key={rev.id}
                                className="p-4 rounded-lg border border-line bg-raised/70 space-y-3 text-xs"
                              >
                                <div className="flex flex-wrap items-start justify-between gap-2">
                                  <div>
                                    <div className="flex flex-wrap items-center gap-2">
                                      <span className="font-semibold text-ink">
                                        {rev.planTitle}
                                      </span>
                                      <span className="text-xs font-mono text-muted-ink">
                                        v{rev.version} {__t('autor-obv6u5')}{rev.authorAgentId}
                                      </span>
                                      <span
                                        className={`px-2 py-0.5 text-micro font-mono rounded border ${
                                          rev.status === 'approved'
                                            ? 'border-ok/40 bg-ok/15 text-ok font-semibold'
                                            : rev.status === 'rejected'
                                              ? 'border-danger/40 bg-danger/15 text-danger'
                                              : rev.status === 'changes_requested'
                                                ? 'border-warn/40 bg-warn/15 text-warn'
                                                : 'border-accent/40 bg-accent/15 text-accent'
                                        }`}
                                      >
                                        {rev.status.toUpperCase()} ({approvedCount}/{rev.requiredApprovalsCount} {__t('podpisow-6wwwfp')}{' '}</span>
                                    </div>
                                    <p className="text-ink mt-1">{rev.planSummary}</p>
                                  </div>

                                  <div className="text-right font-mono text-xs">
                                    <div className="font-semibold text-accent">
                                      {__t('jakosc-logiki-mbkrd9')}{' '}{rev.logicQualityScorePct}%
                                    </div>
                                    <div className="text-micro text-muted-ink">
                                      Plan SHA-256: {rev.planSha256.slice(0, 12)}…
                                    </div>
                                  </div>
                                </div>

                                {rev.approvalReceiptSha256 && (
                                  <div className="p-2 rounded bg-ok/10 border border-ok/30 text-xs font-mono text-ink flex items-center justify-between gap-2">
                                    <span>
                                      {__t('odblokowano-wykonanie-w-dojo-approval-ii8t01')}{' '}
                                      {rev.approvalReceiptSha256.slice(0, 24)}…
                                    </span>
                                    <span className="text-micro uppercase font-bold">{__t('dojo-ready-0k0orw')}</span>
                                  </div>
                                )}

                                {/* Detected Dojo Conflicts */}
                                {rev.detectedConflicts.length > 0 ? (
                                  <div className="p-3 rounded border border-warn bg-warn-soft/70 space-y-1.5">
                                    <div className="font-semibold text-xs text-warn flex items-center gap-1.5">
                                      <ShieldAlert className="w-3.5 h-3.5" />
                                      {__t('detektor-konfliktow-dojo-przed-wykonaniem-ag7qxk')}{rev.detectedConflicts.length}):
                                    </div>
                                    {rev.detectedConflicts.map((c) => (
                                      <div key={c.id} className="text-xs space-y-0.5 pl-2 border-l-2 border-warn">
                                        <div className="font-mono font-semibold text-warn">
                                          [{c.severity.toUpperCase()} · {c.kind}] {c.targetPathOrResource}
                                        </div>
                                        <p className="text-ink">{c.description}</p>
                                        <p className="text-micro text-muted-ink">
                                          {__t('rekomendacja-89hpn3')}{' '}{c.remediationHint}
                                        </p>
                                      </div>
                                    ))}
                                  </div>
                                ) : (
                                  <div className="p-2 rounded border border-ok-soft bg-ok-soft/40 text-xs text-ink">
                                    {__t('brak-kolizji-sciezek-zapisu-ani-ro3tnb')}</div>
                                )}

                                {/* Proposed Steps */}
                                <div className="space-y-1">
                                  <span className="text-xs font-semibold text-ink">
                                    {__t('proponowane-kroki-wykonawcze-0nb8a7')}{rev.proposedSteps.length}):
                                  </span>
                                  <div className="space-y-1">
                                    {rev.proposedSteps.map((st) => (
                                      <div
                                        key={st.stepNumber}
                                        className="p-2 rounded bg-surface border border-line flex flex-wrap items-center justify-between gap-2 text-xs"
                                      >
                                        <div>
                                          <span className="font-mono font-semibold text-accent">
                                            #{st.stepNumber} [{st.toolName}
                                            {st.targetPath ? ` → ${st.targetPath}` : ''}]
                                          </span>{' '}
                                          <span>{st.action}</span>
                                        </div>
                                        <span className="text-micro font-mono text-muted-ink">
                                          {__t('cel-4qyytv')}{' '}{st.expectedOutcome}
                                        </span>
                                      </div>
                                    ))}
                                  </div>
                                </div>

                                {/* Recorded Peer Sign-Offs */}
                                {rev.signOffs.length > 0 && (
                                  <div className="space-y-1 pt-2 border-t border-line">
                                    <span className="text-xs font-semibold text-ink">
                                      {__t('podpisy-peer-review-vi3l6z')}{rev.signOffs.length}):
                                    </span>
                                    {rev.signOffs.map((sig) => (
                                      <div
                                        key={sig.id}
                                        className="p-2 rounded bg-surface border border-line text-xs space-y-0.5"
                                      >
                                        <div className="flex flex-wrap items-center justify-between gap-2 font-mono">
                                          <span className="font-semibold">
                                            @{sig.reviewerAgentId} ({sig.reviewerRole}) →{' '}
                                            <span
                                              className={
                                                sig.decision === 'approved'
                                                  ? 'text-ok'
                                                  : sig.decision === 'rejected'
                                                    ? 'text-danger'
                                                    : 'text-warn'
                                              }
                                            >
                                              {sig.decision.toUpperCase()}
                                            </span>{' '}
                                            ({sig.logicQualityRatingPct}%)
                                          </span>
                                          <span className="text-micro text-muted-ink">
                                            sig: {sig.signatureSha256.slice(0, 14)}…
                                          </span>
                                        </div>
                                        <p className="text-ink">{sig.comments}</p>
                                      </div>
                                    ))}
                                  </div>
                                )}

                                {/* Peer Reviewer Sign-Off Action Bar */}
                                <div className="pt-2 border-t border-line space-y-2">
                                  <div className="grid grid-cols-1 sm:grid-cols-12 gap-2 items-center">
                                    <div className="sm:col-span-4">
                                      <select
                                        aria-label={__t('recenzent-peer-review-dla-0-jpa0aw', { 0: rev.planTitle })}
                                        value={selectedReviewer}
                                        onChange={(e) =>
                                          setPrReviewerByReviewId((prev) => ({
                                            ...prev,
                                            [rev.id]: e.target.value,
                                          }))
                                        }
                                        className="w-full px-2 py-1 text-xs font-mono rounded bg-surface border border-line"
                                      >
                                        {peerCandidates.map((p) => (
                                          <option key={p.id} value={p.agentId}>
                                            {__t('r130.reviewerOption', { agent: p.agentId, role: p.role })}
                                          </option>
                                        ))}
                                        <option value="auditor-gamma">{__t('recenzent-auditor-gamma-security-qa-fbxocu')}</option>
                                        <option value="architect-alpha">{__t('recenzent-architect-alpha-lead-architect-1j5cer')}</option>
                                      </select>
                                    </div>
                                    <div className="sm:col-span-8">
                                      <input aria-label={__t('recenzent-peer-review-dla-0-jpa0aw')}
                                        type="text"
                                        value={prCommentByReviewId[rev.id] ?? ''}
                                        onChange={(e) =>
                                          setPrCommentByReviewId((prev) => ({
                                            ...prev,
                                            [rev.id]: e.target.value,
                                          }))
                                        }
                                        placeholder={__t('komentarz-weryfikacyjny-recenzenta-np-brak-xfh700')}
                                        className="w-full px-2.5 py-1 text-xs rounded bg-surface border border-line"
                                      />
                                    </div>
                                  </div>

                                  <div className="flex flex-wrap items-center justify-between gap-2">
                                    <label className="inline-flex items-center gap-1.5 text-xs text-ink cursor-pointer">
                                      <input
                                        type="checkbox"
                                        checked={prAutoResolveByReviewId[rev.id] ?? true}
                                        onChange={(e) =>
                                          setPrAutoResolveByReviewId((prev) => ({
                                            ...prev,
                                            [rev.id]: e.target.checked,
                                          }))
                                        }
                                      />
                                      {__t('auto-rozwiaz-kolizje-sciezek-przy-oqnjgk')}{' '}</label>

                                    <div className="flex flex-wrap items-center gap-1.5">
                                      <button
                                        type="button"
                                        disabled={busyKey === `signoff:${rev.id}`}
                                        onClick={() => void handleSignOffTaskPlanReview(rev, 'approved')}
                                        className="px-2.5 py-1 text-xs font-medium rounded bg-ok hover:bg-ok text-on-accent disabled:grayscale disabled:cursor-not-allowed cursor-pointer"
                                      >
                                        {__t('podpisz-i-zatwierdz-approve-sha-b3kkwt')}</button>
                                      <button
                                        type="button"
                                        disabled={busyKey === `signoff:${rev.id}`}
                                        onClick={() => void handleSignOffTaskPlanReview(rev, 'changes_requested')}
                                        className="px-2.5 py-1 text-xs rounded border border-warn text-ink hover:bg-warn/10 disabled:grayscale disabled:cursor-not-allowed cursor-pointer"
                                      >
                                        {__t('wymagaj-zmian-7g139s')}</button>
                                      <button
                                        type="button"
                                        disabled={busyKey === `signoff:${rev.id}`}
                                        onClick={() => void handleSignOffTaskPlanReview(rev, 'rejected')}
                                        className="px-2.5 py-1 text-xs rounded border border-danger text-ink hover:bg-danger/10 disabled:grayscale disabled:cursor-not-allowed cursor-pointer"
                                      >
                                        {__t('odrzuc-ygdgqm')}</button>
                                    </div>
                                  </div>
                                </div>
                              </div>
                            )
                          })
                        )}
                      </div>
                    </div>
                  )}

                  {collabTab === 'contracts' && (
                    <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-start">
                      <form onSubmit={(e) => void handlePublishContract(e)} className="lg:col-span-5 space-y-3">
                        <h4 className="text-xs font-semibold">{__t('opublikuj-kontrakt-specyfikacje-dla-zespolu-sbgmbd')}</h4>
                        <div className="space-y-1">
                          <label htmlFor="ctr-name" className="block text-xs font-medium">
                            {__t('nazwa-kontraktu-h2cm9j')}</label>
                          <input aria-label={__t('auto-rozwiaz-kolizje-sciezek-przy-oqnjgk')}
                            id="ctr-name"
                            type="text"
                            required
                            value={ctrName}
                            onChange={(e) => setCtrName(e.target.value)}
                            placeholder={__t('r130.example', { example: 'OrdersAPI v1 Schema' })}
                            className="w-full px-2.5 py-1.5 text-xs rounded bg-raised border border-line"
                          />
                        </div>
                        <div className="grid grid-cols-2 gap-2">
                          <div className="space-y-1">
                            <label htmlFor="ctr-kind" className="block text-xs font-medium">
                              {__t('typ-893bfe')}</label>
                            <select aria-label={__t('typ-893bfe')}
                              id="ctr-kind"
                              value={ctrKind}
                              onChange={(e) => setCtrKind(e.target.value as SharedContractKind)}
                              className="w-full px-2 py-1.5 text-xs rounded bg-raised border border-line"
                            >
                              <option value="api_schema">{__t('api-schema-evqpxy')}</option>
                              <option value="types_interface">{__t('types-interface-ntwgxx')}</option>
                              <option value="file_ready">{__t('file-ready-wt814w')}</option>
                              <option value="test_gate">{__t('test-gate-rs8lo8')}</option>
                              <option value="constraint">{__t('constraint-9t6hyy')}</option>
                            </select>
                          </div>
                          <div className="space-y-1">
                            <label htmlFor="ctr-status" className="block text-xs font-medium">
                              {__t('status-03pd73')}</label>
                            <select aria-label={__t('status-03pd73')}
                              id="ctr-status"
                              value={ctrStatus}
                              onChange={(e) => setCtrStatus(e.target.value as SharedContractStatus)}
                              className="w-full px-2 py-1.5 text-xs rounded bg-raised border border-line"
                            >
                              <option value="draft">{__t('szkic-bj29vt')}</option>
                              <option value="published">{__t('published-75k7c9')}</option>
                              <option value="verified">{__t('verified-jnn2zp')}</option>
                              <option value="needs_change">{__t('needs-change-subl22')}</option>
                            </select>
                          </div>
                        </div>
                        <div className="grid grid-cols-2 gap-2">
                          <div className="space-y-1">
                            <label htmlFor="ctr-owner" className="block text-xs font-medium">
                              {__t('wlasciciel-agent-id-gc34m2')}</label>
                            <input aria-label={__t('wlasciciel-agent-id-gc34m2')}
                              id="ctr-owner"
                              type="text"
                              value={ctrOwner}
                              onChange={(e) => setCtrOwner(e.target.value)}
                              className="w-full px-2.5 py-1.5 text-xs font-mono rounded bg-raised border border-line"
                            />
                          </div>
                          <div className="space-y-1">
                            <label htmlFor="ctr-consumers" className="block text-xs font-medium">
                              {__t('odbiorcy-yolhka')}</label>
                            <input
                              id="ctr-consumers"
                              type="text"
                              value={ctrConsumersRaw}
                              onChange={(e) => setCtrConsumersRaw(e.target.value)}
                              className="w-full px-2.5 py-1.5 text-xs font-mono rounded bg-raised border border-line"
                            />
                          </div>
                        </div>
                        <div className="space-y-1">
                          <label htmlFor="ctr-summary" className="block text-xs font-medium">
                            {__t('tresc-kontraktu-zapisywana-tez-do-4v0qt6')}</label>
                          <textarea aria-label={__t('tresc-kontraktu-zapisywana-tez-do-4v0qt6')}
                            id="ctr-summary"
                            rows={3}
                            required
                            value={ctrSummary}
                            onChange={(e) => setCtrSummary(e.target.value)}
                            placeholder={__t('post-api-orders-id-string-ohesma')}
                            className="w-full px-2.5 py-1.5 text-xs font-mono rounded bg-raised border border-line"
                          />
                        </div>
                        <button
                          type="submit"
                          disabled={busyKey === 'publish-contract'}
                          className="px-3.5 py-1.5 text-xs font-medium rounded bg-accent hover:bg-accent text-on-accent disabled:grayscale disabled:cursor-not-allowed cursor-pointer"
                        >
                          {__t('opublikuj-kontrakt-1tzbyu')}</button>
                      </form>

                      <div className="lg:col-span-7 space-y-2.5">
                        {selectedProject.contracts.length === 0 ? (
                          <p className="text-xs text-muted-ink">
                            {__t('brak-opublikowanych-kontraktow-agenci-moga-8q3sau')}{' '}
                            <code className="font-mono">orchestrator_publish_contract</code> {__t('lub-mozesz-je-dodac-obok-g3ibdz')}{' '}</p>
                        ) : (
                          selectedProject.contracts.map((c) => (
                            <div
                              key={c.id}
                              className="p-3.5 rounded-md border border-line bg-raised/70 space-y-1.5 text-xs"
                            >
                              <div className="flex flex-wrap items-center justify-between gap-2">
                                <div className="flex items-center gap-2">
                                  <span className="font-semibold">{c.name}</span>
                                  <span className="text-xs font-mono text-accent">
                                    v{c.version} · {c.kind}
                                  </span>
                                </div>
                                <span className="text-xs font-mono text-muted-ink">
                                  {c.status} · {c.ownerAgentId} ➔ {c.consumerAgentIds.join(', ')}
                                </span>
                              </div>
                              <pre tabIndex={0} className="p-2 rounded bg-surface border border-line text-xs font-mono whitespace-pre-wrap break-words">
                                {c.summary}
                              </pre>
                              {c.memoryKey && (
                                <p className="text-micro font-mono text-muted-ink">{__t('r130.mcpMemoryKey')} {c.memoryKey}</p>
                              )}
                            </div>
                          ))
                        )}
                      </div>
                    </div>
                  )}

                  {collabTab === 'messages' && (
                    <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-start">
                      <form onSubmit={(e) => void handlePostMessage(e)} className="lg:col-span-5 space-y-3">
                        <h4 className="text-xs font-semibold">{__t('wyslij-dyrektywe-lub-handoff-do-7kt6r2')}</h4>
                        <div className="grid grid-cols-3 gap-2">
                          <div className="space-y-1">
                            <label htmlFor="msg-from" className="block text-xs font-medium">
                              {__t('r130.fromLabel')}
                            </label>
                            <input
                              id="msg-from"
                              type="text"
                              value={msgFrom}
                              onChange={(e) => setMsgFrom(e.target.value)}
                              className="w-full px-2 py-1.5 text-xs font-mono rounded bg-raised border border-line"
                            />
                          </div>
                          <div className="space-y-1">
                            <label htmlFor="msg-to" className="block text-xs font-medium">
                              {__t('do-agent-id-all-n9s7o3')}</label>
                            <input
                              id="msg-to"
                              type="text"
                              value={msgTo}
                              onChange={(e) => setMsgTo(e.target.value)}
                              className="w-full px-2 py-1.5 text-xs font-mono rounded bg-raised border border-line"
                            />
                          </div>
                          <div className="space-y-1">
                            <label htmlFor="msg-kind" className="block text-xs font-medium">
                              {__t('rodzaj-welsav')}</label>
                            <select
                              id="msg-kind"
                              value={msgKind}
                              onChange={(e) => setMsgKind(e.target.value as OrchestratorMessageKind)}
                              className="w-full px-2 py-1.5 text-xs rounded bg-raised border border-line"
                            >
                              <option value="directive">{__t('directive-36tcvu')}</option>
                              <option value="handoff">{__t('r130.handoff')}</option>
                              <option value="request_access">{__t('request-access-4al4hc')}</option>
                              <option value="blocker">{__t('bloker-72gmae')}</option>
                              <option value="status_update">{__t('status-update-ipow6k')}</option>
                            </select>
                          </div>
                        </div>
                        <div className="space-y-1">
                          <label htmlFor="msg-paths" className="block text-xs font-medium">
                            {__t('powiazane-sciezki-opcjonalnie-bp7cqe')}</label>
                          <input aria-label={__t('powiazane-sciezki-opcjonalnie-bp7cqe')}
                            id="msg-paths"
                            type="text"
                            value={msgPathsRaw}
                            onChange={(e) => setMsgPathsRaw(e.target.value)}
                            placeholder={__t('r130.example', { example: 'src/types.ts' })}
                            className="w-full px-2.5 py-1.5 text-xs font-mono rounded bg-raised border border-line"
                          />
                        </div>
                        <div className="space-y-1">
                          <label htmlFor="msg-content" className="block text-xs font-medium">
                            {__t('tresc-wiadomosci-l2qcbf')}</label>
                          <textarea aria-label={__t('tresc-wiadomosci-l2qcbf')}
                            id="msg-content"
                            rows={3}
                            required
                            value={msgContent}
                            onChange={(e) => setMsgContent(e.target.value)}
                            className="w-full px-2.5 py-1.5 text-xs rounded bg-raised border border-line"
                          />
                        </div>
                        <button
                          type="submit"
                          disabled={busyKey === 'post-message'}
                          className="px-3.5 py-1.5 text-xs font-medium rounded bg-accent hover:bg-accent text-on-accent disabled:grayscale disabled:cursor-not-allowed cursor-pointer"
                        >
                          {__t('wyslij-na-magistrale-nr8nlp')}</button>
                      </form>

                      <div className="lg:col-span-7 space-y-2.5 max-h-[420px] overflow-y-auto">
                        {selectedProject.messages.map((m) => (
                          <div
                            key={m.id}
                            className={`p-3 rounded-md border text-xs space-y-1.5 ${
                              m.resolved
                                ? 'border-line bg-raised/50'
                                : 'border-warn bg-warn-soft/50'
                            }`}
                          >
                            <div className="flex flex-wrap items-center justify-between gap-2 text-xs font-mono">
                              <span>
                                <strong>{m.fromAgent}</strong> ➔ <strong>{m.toAgent}</strong> [{m.kind}]
                              </span>
                              <span className="text-muted-ink">{formatTimestamp(m.ts)}</span>
                            </div>
                            <p className="text-ink">{m.content}</p>
                            {m.relatedPaths.length > 0 && (
                              <p className="text-xs font-mono text-muted-ink">
                                {__t('sciezki-qszlu6')}{' '}{m.relatedPaths.join(', ')}
                              </p>
                            )}
                            {!m.resolved && (
                              <div className="flex flex-wrap items-center gap-2 pt-1">
                                <button
                                  type="button"
                                  disabled={busyKey === `resolve:${m.id}`}
                                  onClick={() => void handleResolveMessage(m.id, false)}
                                  className="px-2.5 py-1 text-xs rounded border border-line hover:bg-raised cursor-pointer"
                                >
                                  {__t('oznacz-jako-obsluzone-rzjz74')}</button>
                                {m.kind === 'request_access' && m.relatedPaths.length > 0 && (
                                  <button
                                    type="button"
                                    disabled={busyKey === `resolve:${m.id}`}
                                    onClick={() => void handleResolveMessage(m.id, true)}
                                    className="px-2.5 py-1 text-xs font-medium rounded bg-ok hover:bg-ok text-on-accent cursor-pointer"
                                  >
                                    {__t('przyznaj-dostep-i-przenies-wlasnosc-23u5dl')}</button>
                                )}
                              </div>
                            )}
                            {m.resolvedNote && (
                              <p className="text-xs text-ok">
                                ✓ {m.resolvedNote}
                              </p>
                            )}
                          </div>
                        ))}
                      </div>
                    </div>
                  )}

                  {collabTab === 'collisions' && (
                    <div className="space-y-2.5">
                      {selectedProject.leaseViolations.length === 0 ? (
                        <p className="text-xs text-muted-ink">
                          {__t('brak-zablokowanych-prob-naruszenia-wlasnosci-jmxdwc')}<code className="font-mono">fs_write / fs_edit / fs_delete</code>{__t('operacja-zostanie-tu-zatrzymana-i-tm86fi')}{' '}</p>
                      ) : (
                        selectedProject.leaseViolations.map((col) => (
                          <div
                            key={col.id}
                            className="p-3.5 rounded-md border border-danger-soft bg-danger-soft/60 text-xs space-y-1"
                          >
                            <div className="flex flex-wrap items-center justify-between gap-2 font-mono text-xs">
                              <span className="font-semibold text-danger">
                                {__t('zablokowano-2o3g2c')}{' '}{col.actorAgent} → {col.tool}({col.targetPath})
                              </span>
                              <span className="text-muted-ink">{formatTimestamp(col.ts)}</span>
                            </div>
                            <p className="text-ink">{col.resolutionHint}</p>
                            <p className="text-micro font-mono text-muted-ink">
                              {__t('sesja-sprawcy-prd5cy')}{' '}{col.actorSessionId} {__t('wlasciciel-blokady-7c5e3k')}{' '}{col.ownerAgentId}
                            </p>
                          </div>
                        ))
                      )}
                    </div>
                  )}
                </div>
              </section>
            </div>
          )}
        </div>
      )}
    </div>
  )
}
