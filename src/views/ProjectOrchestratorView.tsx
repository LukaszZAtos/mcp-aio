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
import { AutomatedCodePatchPeerReviewQueuePanel } from '../components/AutomatedCodePatchPeerReviewQueuePanel'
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
    label: 'Fullstack Feature Squad (Backend + UI + QA)',
    name: 'Wdrożenie nowej funkcji Fullstack',
    goal: 'Równoległa implementacja nowego modułu API, interfejsu React oraz testów E2E/regresyjnych bez kolizji plików.',
    workstreams: [
      {
        agentId: 'agent-backend',
        agentName: 'Architekt Backend & API',
        role: 'Backend / Express / Store',
        goal: 'Zaprojektuj model danych, warstwę persystencji i endpointy REST w server.ts oraz opublikuj kontrakt api_schema.',
        priority: 'high',
        isCollaborativeWorkflow: true,
        ownedPaths: ['src/server/**', 'server.ts', 'agent-env-mcp-server/src/store/**'],
        readOnlyPaths: ['src/types.ts'],
        allowedToolGroups: ['environment', 'files', 'memory', 'skills', 'orchestrator', 'sqlite', 'sandbox'],
      },
      {
        agentId: 'agent-frontend',
        agentName: 'Inżynier Interfejsu React',
        role: 'Frontend / D3 / Tailwind',
        goal: 'Odczytaj kontrakt API z pamięci orkiestratora i zbuduj widoki w src/views/** oraz definicje w src/types.ts.',
        priority: 'high',
        isCollaborativeWorkflow: true,
        dependsOnWorkstreams: ['agent-backend'],
        ownedPaths: ['src/views/**', 'src/components/**', 'src/types.ts'],
        readOnlyPaths: ['server.ts', 'src/server/**'],
        allowedToolGroups: ['environment', 'files', 'memory', 'skills', 'orchestrator', 'browser'],
      },
      {
        agentId: 'agent-qa',
        agentName: 'Inżynier QA & Testów',
        role: 'Testy / Weryfikacja',
        goal: 'Po zakończeniu Backend i UI uruchom weryfikację kontraktów i testy regresyjne w tests/** bez ingerencji w kod produkcyjny.',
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
    label: 'Audyt Bezpieczeństwa & Hardening',
    name: 'Audyt i uszczelnienie granic MCP',
    goal: 'Podział audytu na analizę auth/API, walidację sandboxów i przegląd komponentów UI bez wzajemnego nadpisywania poprawek.',
    workstreams: [
      {
        agentId: 'sec-api',
        agentName: 'Audytor API & Auth',
        role: 'Security / Backend',
        goal: 'Zweryfikuj nagłówki, autoryzację scope oraz walidację Zod w server.ts i src/server/**.',
        priority: 'critical',
        isCollaborativeWorkflow: true,
        ownedPaths: ['server.ts', 'src/server/**'],
        readOnlyPaths: ['src/**', 'agent-env-mcp-server/**'],
        allowedToolGroups: ['environment', 'files', 'memory', 'orchestrator', 'governance'],
      },
      {
        agentId: 'sec-runtime',
        agentName: 'Audytor Sandbox & MCP',
        role: 'Runtime Isolation',
        goal: 'Sprawdź izolację procesów i reguły polityk w agent-env-mcp-server/src/**.',
        priority: 'high',
        isCollaborativeWorkflow: true,
        ownedPaths: ['agent-env-mcp-server/src/**'],
        readOnlyPaths: ['server.ts', 'tests/**'],
        allowedToolGroups: ['environment', 'files', 'memory', 'orchestrator', 'sandbox', 'governance'],
      },
      {
        agentId: 'sec-tests',
        agentName: 'Autor Testów Penetracyjnych',
        role: 'Security QA',
        goal: 'Napisz testy regresyjne dla wykrytych luk w tests/** po otrzymaniu handoffu.',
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
  idle: 'Oczekuje',
  running: 'W pracy',
  awaiting_handoff: 'Czeka na handoff',
  paused: 'Wstrzymany',
  blocked: 'Zablokowany',
  done: 'Ukończony',
}

const STATUS_CLASS: Record<WorkstreamStatus, string> = {
  idle: 'text-slate-600 dark:text-slate-300 border-slate-300 dark:border-slate-700 bg-slate-100/70 dark:bg-slate-800/60',
  running: 'text-blue-700 dark:text-blue-300 border-blue-300 dark:border-blue-800 bg-blue-50 dark:bg-blue-950/40',
  awaiting_handoff: 'text-amber-700 dark:text-amber-300 border-amber-300 dark:border-amber-800 bg-amber-50 dark:bg-amber-950/40',
  paused: 'text-slate-500 dark:text-slate-400 border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-900',
  blocked: 'text-red-700 dark:text-red-300 border-red-300 dark:border-red-800 bg-red-50 dark:bg-red-950/40',
  done: 'text-emerald-700 dark:text-emerald-300 border-emerald-300 dark:border-emerald-800 bg-emerald-50 dark:bg-emerald-950/40',
}

const PRIORITY_LABEL: Record<WorkstreamPriority, string> = {
  critical: 'Krytyczny',
  high: 'Wysoki',
  normal: 'Normalny',
  low: 'Niski',
}

const PRESSURE_BADGE: Record<ResourcePressureLevel, { label: string; className: string }> = {
  nominal: {
    label: 'Nominalne obciążenie',
    className: 'text-emerald-700 dark:text-emerald-300 border-emerald-300 dark:border-emerald-800 bg-emerald-50 dark:bg-emerald-950/30',
  },
  elevated: {
    label: 'Podwyższone zużycie',
    className: 'text-amber-700 dark:text-amber-300 border-amber-300 dark:border-amber-800 bg-amber-50 dark:bg-amber-950/30',
  },
  constrained: {
    label: 'Przekroczono rezerwę — throttling',
    className: 'text-red-700 dark:text-red-300 border-red-300 dark:border-red-800 bg-red-50 dark:bg-red-950/30',
  },
}

const MISSION_STATUS_LABEL: Record<ProjectMissionStatus, string> = {
  planning: 'Planowanie',
  active: 'Aktywna',
  paused: 'Wstrzymana',
  completed: 'Zakończona',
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
    'Zsynchronizuj granice i kontrakty orkiestratora | orchestrator_sync | - | Pobranie aktualnych blokad zapisu\nZaimplementuj zmianę w wyłącznej ścieżce | fs_edit | src/views/NewFeature.tsx | Kod przechodzi walidację typów\nZwolnij blokady i zgłoś punkt kontrolny | orchestrator_checkpoint_workstream | - | Workstream oznaczony jako done',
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
      setError(err instanceof Error ? err.message : 'Nie udało się pobrać projektów Orkiestratora.')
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
      setNotice(`Utworzono misję "${res.project.name}" z ${res.project.workstreams.length} izolowanymi workstreamami.`)
      await loadData()
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Nie udało się utworzyć szablonu misji.')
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
      setNotice(`Utworzono projekt "${res.project.name}". Dodaj teraz agentów i przydziel im rozłączne ścieżki.`)
      await loadData()
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Błąd tworzenia projektu.')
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
      setError(err instanceof Error ? err.message : 'Błąd aktualizacji projektu.')
    } finally {
      setBusyKey(null)
    }
  }

  function prefillPeerReviewFormForWorkstream(ws: AgentWorkstream) {
    setPrWorkstreamId(ws.id)
    setPrPlanTitle(`Plan wykonawczy Dojo: ${ws.agentName} (${ws.role})`)
    setPrPlanSummary(ws.goal)
    setPrTargetPathsRaw(ws.ownedPaths.join(', '))
    const firstPath = ws.ownedPaths[0] ?? 'src/index.ts'
    setPrStepsRaw(
      [
        `Synchronizacja granic i kontraktów projektu | orchestrator_sync | - | Potwierdzone wyłączne ścieżki zapisu dla ${ws.agentId}`,
        `Realizacja zadania głównego w wyłącznej przestrzeni | fs_edit | ${firstPath} | Wdrożona logika zgodna z kontraktem bez kolizji w Dojo`,
        `Weryfikacja i zwolnienie blokad zapisu | orchestrator_checkpoint_workstream | - | Przekazanie artefaktów i status done`,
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
      setError('Dodaj najpierw workstream agenta w projekcie.')
      return
    }
    const parsedSteps = prStepsRaw
      .split('\n')
      .map((line) => line.trim())
      .filter(Boolean)
      .map((line, idx) => {
        const parts = line.split('|').map((p) => p.trim())
        const action = parts[0] || `Krok ${idx + 1}`
        const toolName = parts[1] || 'fs_edit'
        const rawPath = parts[2] && parts[2] !== '-' ? parts[2] : null
        const expectedOutcome = parts[3] || 'Zweryfikowany rezultat w Poligonie Dojo'
        return {
          stepNumber: idx + 1,
          action,
          toolName,
          targetPath: rawPath,
          expectedOutcome,
        }
      })

    if (parsedSteps.length === 0) {
      setError('Podaj co najmniej jeden krok planu zadań.')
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
            planTitle: prPlanTitle.trim() || `Plan zadań: ${targetWs.agentName}`,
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
        `Zgłoszono plan zadań "${res.review.planTitle}" v${res.review.version} do Peer Review (ocena logiki: ${res.review.logicQualityScorePct}%, wykryte konflikty Dojo: ${res.review.detectedConflicts.length}).`,
      )
      await loadData()
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Nie udało się zgłosić planu zadań do Peer Review.')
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
        ? 'Logika planu zweryfikowana, brak konfliktu granic zapisu w Poligonie Dojo — zatwierdzono.'
        : decision === 'changes_requested'
          ? 'Wymagana korekta ścieżek docelowych przed uruchomieniem w Dojo.'
          : 'Plan odrzucony z powodu kolizji z aktywnym workstreamem.')
    const resolveBlockingPathConflicts = prAutoResolveByReviewId[review.id] ?? true

    setBusyKey(`signoff:${review.id}`)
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
          ? `Plan "${res.review.planTitle}" uzyskał pełny Sign-Off (${ reviewerAgentId })! Pokwitowanie SHA-256: ${res.review.approvalReceiptSha256?.slice(0, 14)}… — odblokowano uruchomienie w Dojo.`
          : `Zapisano decyzję Peer Review (${reviewerAgentId} → ${decision}) dla planu "${res.review.planTitle}".`,
      )
      await loadData()
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Nie udało się zapisać podpisu Peer Review.')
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
      setNotice(`Usunięto projekt "${selectedProject.name}".`)
      await loadData()
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Błąd usuwania projektu.')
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
          ? `Auto-izolacja przeniosła ${res.removedCount} nakładających się uprawnień zapisu do ścieżek read-only.`
          : 'Wszystkie ścieżki zapisu są już rozłączne — brak kolizji.',
      )
      await loadData()
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Błąd auto-izolacji ścieżek.')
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
          role: wsRole.trim() || 'Specjalista MCP',
          goal: wsGoal.trim() || 'Realizacja przydzielonego wycinka projektu',
          priority: wsPriority,
          isCollaborativeWorkflow: wsCollab,
          dependsOnWorkstreams: wsDeps.filter((dep) => dep !== editingWsId),
          ownedPaths: parsePathCsv(wsOwnedRaw),
          readOnlyPaths: parsePathCsv(wsReadOnlyRaw),
          skillSlug: wsSkillSlug || null,
        },
      })
      setShowWsForm(false)
      setNotice(`Zapisano workstream dla agenta "${wsAgentId.trim()}".`)
      await loadData()
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Błąd zapisywania workstreamu.')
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
      setError(err instanceof Error ? err.message : 'Nie udało się zmienić statusu workstreamu.')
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
      setError(err instanceof Error ? err.message : 'Nie udało się zmienić priorytetu workstreamu.')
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
      setError(err instanceof Error ? err.message : 'Nie udało się zmienić flagi workflow kooperacyjnego.')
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
          ? `Zapisano reguły Global Resource Governor i wykonano ${res.actionsTaken.length} akcji ochrony przepustowości.`
          : 'Zaktualizowano budżet zasobów oraz reguły Global Resource Governor.',
      )
      await loadData()
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Nie udało się zapisać ustawień Global Resource Governor.')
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
      setError('Budżet tokenów musi wynosić co najmniej 1000.')
      return
    }
    if (!Number.isFinite(maxMemoryKb) || maxMemoryKb < 1) {
      setError('Limit pamięci musi wynosić co najmniej 1 KB.')
      return
    }
    if (!Number.isFinite(reservePctForCollaborative) || reservePctForCollaborative < 5 || reservePctForCollaborative > 80) {
      setError('Rezerwa Collaborative musi mieścić się w przedziale 5%–80%.')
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
          ? `Global Resource Governor zastosował ${res.actionsTaken.length} akcji ochronnych (obniżenie priorytetu / pauza).`
          : 'Wszystkie workstreamy mieszczą się w budżecie lub są chronione jako workflow krytyczny/kooperacyjny.',
      )
      await loadData()
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Nie udało się uruchomić egzekucji Governor.')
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
          ? `Przywrócono ${res.restoredCount} workstreamów wcześniej wstrzymanych lub obniżonych przez Governor.`
          : 'Brak workstreamów z aktywną blokadą lub obniżeniem przez Governor.',
      )
      await loadData()
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Nie udało się przywrócić workstreamów.')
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
      setError(err instanceof Error ? err.message : 'Nie udało się zaktualizować zależności workstreamu.')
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
          `Krawędź ${fromWs?.agentId ?? fromWorkstreamId} -> ${toWs.agentId} wynika z kontraktu lub otwartego blokera — oznacz wiadomość na magistrali jako obsłużoną.`,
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
      setNotice(`Usunięto zależność ${fromWs?.agentId ?? fromWorkstreamId} -> ${toWs.agentId}, przerywając cykl w grafie.`)
      await loadData()
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Nie udało się przerwać zależności cyklicznej.')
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
      setError(err instanceof Error ? err.message : 'Nie udało się usunąć workstreamu.')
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
      setNotice(`Uruchomiono agenta "${ws.agentName}" w Poligonie Dojo (Run: ${res.run.id}, powiązano sesję ${res.run.sessionId}).`)
      await loadData()
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Nie udało się uruchomić workstreamu w Dojo.')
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
          ? `Projekt "${selectedProject.name}" nie ma jeszcze przypisanych cyklicznych zadań w Harmonogramie Dojo.`
          : `Orkiestrator przetworzył ${res.triggered.length} zadań harmonogramu (uruchomiono: ${started}).`,
      )
      await loadData()
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Nie udało się wyzwolić zadań harmonogramu projektu.')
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
      `[ORKIESTRATOR: ${selectedProject.name} (${selectedProject.id})]`,
      `Agent: ${ws.agentId} (${ws.role})`,
      `Zadanie: ${ws.goal}`,
      `Wyłączne ścieżki zapisu (ownedPaths): ${ws.ownedPaths.join(', ') || '(brak)'}`,
      `ZAKAZ EDYCJI (zajęte przez innych): ${peerDoNotEdit.join(', ') || '(brak)'}`,
      `Najpierw wywołaj orchestrator_sync(projectId="${selectedProject.id}", agentId="${ws.agentId}").`,
    ].join('\n')

    onNavigate('dojo', undefined, {
      title: `[${ws.agentId}] ${ws.role}`,
      prompt,
      skillSlug: ws.skillSlug,
      allowedToolGroups: Array.from(new Set([...(ws.allowedToolGroups ?? []), 'orchestrator'])),
      maxSteps: 8,
      maxTokenBudget: 32_000,
      sourceLabel: `Orkiestrator: ${selectedProject.name} -> ${ws.agentId}`,
    })
  }

  async function handleCopyAgentBrief(ws: AgentWorkstream) {
    if (!selectedProject) return
    const peerDoNotEdit = selectedProject.workstreams
      .filter((p) => p.id !== ws.id && p.status !== 'done')
      .flatMap((p) => p.ownedPaths.map((path) => `${path} (${p.agentId})`))

    const brief = [
      `# Instrukcja Agent MCP (${ws.agentName} / ${ws.agentId})`,
      `Projekt: ${selectedProject.name} (ID: ${selectedProject.id})`,
      `Rola: ${ws.role}`,
      `Cel główny: ${selectedProject.goal}`,
      `Twoje zadanie: ${ws.goal}`,
      ``,
      `## Granice plików (wymuszane przez blokadę MCP Write Lease)`,
      `- Wyłączne ścieżki do zapisu (ownedPaths): ${ws.ownedPaths.join(', ') || '(brak — użyj orchestrator_claim_paths)'}`,
      `- Ścieżki tylko do odczytu: ${ws.readOnlyPaths.join(', ') || 'pozostałe pliki repozytorium'}`,
      `- Zablokowane przez innych agentów: ${peerDoNotEdit.join(', ') || 'brak'}`,
      ``,
      `## Obowiązkowe wywołania narzędzi MCP`,
      `1. Start: orchestrator_sync(projectId="${selectedProject.id}", agentId="${ws.agentId}")`,
      `2. Kontrakty API/typów: orchestrator_publish_contract(projectId="${selectedProject.id}", name="...", kind="api_schema", summary="...")`,
      `3. Potrzebujesz pliku innego agenta? orchestrator_handoff(projectId="${selectedProject.id}", toAgent="...", kind="request_access", relatedPaths=["..."], content="...")`,
      `4. Koniec etapu: orchestrator_checkpoint_workstream(projectId="${selectedProject.id}", agentId="${ws.agentId}", status="done", releaseLocks=true)`,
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
      setNotice('Opublikowano kontrakt współpracy i zapisano kotwicę w MCP Memory.')
      await loadData()
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Błąd publikacji kontraktu.')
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
      setError(err instanceof Error ? err.message : 'Błąd wysyłania komunikatu.')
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
          ? 'Przekazano wyłączne prawo zapisu ścieżki do agenta zgłaszającego i przeniesiono poprzedniego właściciela do odczytu.'
          : 'Oznaczono handoff jako obsłużony.',
      )
      await loadData()
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Nie udało się obsłużyć wiadomości.')
    } finally {
      setBusyKey(null)
    }
  }

  if (loading) {
    return <p className="text-sm text-slate-500 dark:text-slate-400">Ładowanie Orkiestratora Projektów MCP…</p>
  }

  const unresolvedCount = selectedProject ? selectedProject.messages.filter((m) => !m.resolved).length : 0

  return (
    <div className="space-y-6">
      {/* Header + Presets & Project Selector */}
      <section className="bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800 rounded-lg p-5 space-y-4">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div className="space-y-1 max-w-3xl">
            <div className="flex items-center gap-2">
              <Compass className="w-4 h-4 text-blue-600 dark:text-blue-400" />
              <h2 className="text-sm font-semibold">
                Orkiestrator Projektów &amp; Kontrola Blokad Zapisu MCP (Multi-Agent Control Plane)
              </h2>
            </div>
            <p className="text-xs text-slate-600 dark:text-slate-400 leading-relaxed">
              Podziel projekt na odizolowane strumienie pracy (Workstreamy) z wyłącznymi prawami zapisu (<code className="font-mono">ownedPaths</code>). Serwer MCP na poziomie runtime (<code className="font-mono">fs_write / fs_edit / fs_delete</code>) blokuje próby nadpisania cudzych plików i wymusza współpracę przez kontrakty interfejsów oraz handoffy.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => void loadData()}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs rounded-md border border-slate-300 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
            >
              <RefreshCw className="w-3.5 h-3.5" />
              Odśwież
            </button>
            <button
              type="button"
              onClick={() => setShowNewProject((v) => !v)}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-md bg-blue-600 hover:bg-blue-500 text-white cursor-pointer"
            >
              <Plus className="w-3.5 h-3.5" />
              Nowa misja projektowa
            </button>
          </div>
        </div>

        {/* Mission Presets Strip */}
        <div className="flex flex-wrap items-center gap-2 pt-3 border-t border-slate-200 dark:border-slate-800">
          <span className="text-[11px] font-medium text-slate-500 dark:text-slate-400">Szablony startowe:</span>
          {MISSION_PRESETS.map((preset) => (
            <button
              key={preset.id}
              type="button"
              disabled={busyKey === `preset:${preset.id}`}
              onClick={() => void handleCreatePreset(preset)}
              className="inline-flex items-center gap-1.5 px-2.5 py-1 text-xs rounded border border-slate-300 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800 disabled:opacity-50 cursor-pointer"
            >
              <Sparkles className="w-3 h-3 text-blue-500" />
              {preset.label}
            </button>
          ))}
        </div>

        {showNewProject && (
          <form
            onSubmit={(e) => void handleCreateCustomProject(e)}
            className="pt-4 border-t border-slate-200 dark:border-slate-800 grid grid-cols-1 md:grid-cols-12 gap-3"
          >
            <div className="md:col-span-4 space-y-1">
              <label htmlFor="orch-proj-name" className="block text-[11px] font-medium text-slate-600 dark:text-slate-400">
                Nazwa projektu / misji
              </label>
              <input
                id="orch-proj-name"
                type="text"
                required
                value={newProjName}
                onChange={(e) => setNewProjName(e.target.value)}
                placeholder="np. Refaktoryzacja modułu płatności"
                className="w-full px-3 py-1.5 text-xs rounded-md bg-slate-50 dark:bg-[#0B0F17] border border-slate-300 dark:border-slate-700"
              />
            </div>
            <div className="md:col-span-6 space-y-1">
              <label htmlFor="orch-proj-goal" className="block text-[11px] font-medium text-slate-600 dark:text-slate-400">
                Główny cel projektu
              </label>
              <input
                id="orch-proj-goal"
                type="text"
                required
                value={newProjGoal}
                onChange={(e) => setNewProjGoal(e.target.value)}
                placeholder="Co zespół agentów ma wspólnie dostarczyć"
                className="w-full px-3 py-1.5 text-xs rounded-md bg-slate-50 dark:bg-[#0B0F17] border border-slate-300 dark:border-slate-700"
              />
            </div>
            <div className="md:col-span-2 flex flex-col justify-end gap-2">
              <label className="inline-flex items-center gap-1.5 text-[11px] text-slate-600 dark:text-slate-300 cursor-pointer">
                <input
                  type="checkbox"
                  checked={newProjEnforce}
                  onChange={(e) => setNewProjEnforce(e.target.checked)}
                />
                Wymuszaj blokady zapisu
              </label>
              <button
                type="submit"
                disabled={busyKey === 'create-project'}
                className="px-3 py-1.5 text-xs font-medium rounded-md bg-emerald-600 hover:bg-emerald-500 text-white disabled:opacity-50 cursor-pointer"
              >
                Utwórz projekt
              </button>
            </div>
          </form>
        )}

        {error && (
          <div className="p-3 rounded-md border border-red-300 dark:border-red-800 bg-red-50 dark:bg-red-950/30 text-xs text-red-700 dark:text-red-300 flex items-center gap-2">
            <AlertTriangle className="w-4 h-4 shrink-0" />
            <span>{error}</span>
          </div>
        )}
        {notice && (
          <div className="p-3 rounded-md border border-emerald-300 dark:border-emerald-800 bg-emerald-50 dark:bg-emerald-950/30 text-xs text-emerald-700 dark:text-emerald-300 flex items-center gap-2">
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

      {/* Automated Code Patch Peer Review Queue (Pre-Deployment Multi-Agent Validation & Sign-Off Gate) */}
      <AutomatedCodePatchPeerReviewQueuePanel
        projectId={selectedProject?.id ?? null}
        refreshSignal={refreshSignal}
        onQueueUpdated={() => void loadData()}
      />

      {projects.length === 0 ? (
        <section className="bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800 rounded-lg p-8 text-center space-y-3">
          <Users className="w-8 h-8 text-slate-400 mx-auto" />
          <h3 className="text-sm font-semibold">Brak aktywnych projektów orkiestracji</h3>
          <p className="text-xs text-slate-500 dark:text-slate-400 max-w-md mx-auto">
            Wybierz jeden z szablonów startowych powyżej (np. Fullstack Feature Squad), aby automatycznie podzielić repozytorium między wyspecjalizowanych agentów MCP z ochroną przed kolizją plików.
          </p>
        </section>
      ) : (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
          {/* Left column: Projects list */}
          <aside className="lg:col-span-3 bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800 rounded-lg overflow-hidden">
            <div className="px-4 py-3 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between">
              <h3 className="text-xs font-semibold uppercase tracking-wider text-slate-600 dark:text-slate-300">
                Misje ({projects.length})
              </h3>
            </div>
            <div className="divide-y divide-slate-200 dark:divide-slate-800 max-h-[540px] overflow-y-auto">
              {projects.map((p) => {
                const active = p.id === selectedProject?.id
                return (
                  <button
                    key={p.id}
                    type="button"
                    onClick={() => setSelectedProjectId(p.id)}
                    className={`w-full text-left p-3.5 space-y-1 transition-colors cursor-pointer ${
                      active ? 'bg-blue-600/10 ring-1 ring-inset ring-blue-500/40' : 'hover:bg-slate-50 dark:hover:bg-slate-800/50'
                    }`}
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-xs font-semibold truncate">{p.name}</span>
                      <span className="text-[10px] font-mono text-slate-500">{MISSION_STATUS_LABEL[p.status]}</span>
                    </div>
                    <p className="text-[11px] text-slate-500 dark:text-slate-400 line-clamp-2">{p.goal}</p>
                    <div className="flex flex-wrap items-center gap-2 pt-1 text-[10px] font-mono text-slate-500 tabular-nums">
                      <span>{p.workstreams.length} agentów</span>
                      <span>· {p.contracts.length} kontraktów</span>
                      {p.dependencyAnalysis?.hasCycles && (
                        <span className="text-red-600 dark:text-red-400">· cykl zależności</span>
                      )}
                      {p.overlaps.length > 0 && (
                        <span className="text-amber-600 dark:text-amber-400">· {p.overlaps.length} kolizji ścieżek</span>
                      )}
                      {p.leaseViolations.length > 0 && (
                        <span className="text-red-600 dark:text-red-400">· {p.leaseViolations.length} blokad</span>
                      )}
                    </div>
                  </button>
                )
              })}
            </div>
          </aside>

          {/* Right column: Active Project Workspace */}
          {selectedProject && (
            <div className="lg:col-span-9 space-y-6">
              {/* Project Status & Lease Guard Controls */}
              <section className="bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800 rounded-lg p-5 space-y-4">
                <div className="flex flex-wrap items-start justify-between gap-4">
                  <div className="space-y-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <h3 className="text-base font-semibold">{selectedProject.name}</h3>
                      <span className="text-[11px] font-mono text-slate-500">({selectedProject.id})</span>
                    </div>
                    <p className="text-xs text-slate-600 dark:text-slate-400">{selectedProject.goal}</p>
                  </div>

                  <div className="flex flex-wrap items-center gap-2">
                    <select
                      aria-label="Status misji projektowej"
                      value={selectedProject.status}
                      onChange={(e) => void handlePatchProject({ status: e.target.value as ProjectMissionStatus })}
                      className="px-2.5 py-1.5 text-xs rounded-md bg-slate-50 dark:bg-[#0B0F17] border border-slate-300 dark:border-slate-700"
                    >
                      <option value="planning">Planowanie</option>
                      <option value="active">Aktywna (Blokady aktywne)</option>
                      <option value="paused">Wstrzymana</option>
                      <option value="completed">Zakończona</option>
                    </select>

                    <button
                      type="button"
                      onClick={() => void handlePatchProject({ autoEnforceLeases: !selectedProject.autoEnforceLeases })}
                      className={`inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-md border cursor-pointer ${
                        selectedProject.autoEnforceLeases
                          ? 'border-emerald-300 dark:border-emerald-800 bg-emerald-50 dark:bg-emerald-950/30 text-emerald-700 dark:text-emerald-300'
                          : 'border-slate-300 dark:border-slate-700 text-slate-600 dark:text-slate-300'
                      }`}
                    >
                      {selectedProject.autoEnforceLeases ? <Lock className="w-3.5 h-3.5" /> : <Unlock className="w-3.5 h-3.5" />}
                      {selectedProject.autoEnforceLeases ? 'MCP Write Leases: WYMUSZANE' : 'MCP Write Leases: LUŹNE'}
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
                          ? 'border-blue-300 dark:border-blue-800 bg-blue-50 dark:bg-blue-950/30 text-blue-700 dark:text-blue-300'
                          : 'border-slate-300 dark:border-slate-700 text-slate-600 dark:text-slate-300'
                      }`}
                    >
                      <ShieldCheck className="w-3.5 h-3.5" />
                      {selectedProject.requirePeerReviewSignOff
                        ? 'Bramka Peer Review Dojo: WYMUSZANA'
                        : 'Bramka Peer Review Dojo: OPCJONALNA'}
                    </button>

                    <button
                      type="button"
                      onClick={() => onNavigate('dojo-scheduler', selectedProject.id)}
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-md border border-slate-300 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
                    >
                      <CalendarClock className="w-3.5 h-3.5 text-blue-600 dark:text-blue-400" />
                      Harmonogram Dojo
                    </button>

                    <button
                      type="button"
                      disabled={busyKey === `sched-trigger:${selectedProject.id}`}
                      onClick={() => void handleTriggerProjectScheduled()}
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-md border border-slate-300 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800 disabled:opacity-50 cursor-pointer"
                    >
                      <Zap className="w-3.5 h-3.5 text-amber-500" />
                      Wyzwól cykliczne
                    </button>

                    <button
                      type="button"
                      onClick={() => void handleDeleteProject()}
                      title="Usuń projekt"
                      className="p-1.5 rounded-md border border-slate-300 dark:border-slate-700 text-slate-500 hover:text-red-600 dark:hover:text-red-400 cursor-pointer"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </div>
                </div>

                {/* Overlap Conflict Radar */}
                {selectedProject.overlaps.length > 0 ? (
                  <div className="p-3.5 rounded-md border border-amber-300 dark:border-amber-800 bg-amber-50/70 dark:bg-amber-950/30 space-y-2">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div className="flex items-center gap-2 text-xs font-semibold text-amber-800 dark:text-amber-300">
                        <ShieldAlert className="w-4 h-4" />
                        Wykryto {selectedProject.overlaps.length} nakładających się wzorców ścieżek między agentami!
                      </div>
                      <button
                        type="button"
                        disabled={busyKey === 'auto-partition'}
                        onClick={() => void handleAutoPartition()}
                        className="inline-flex items-center gap-1.5 px-3 py-1 text-xs font-medium rounded bg-amber-600 hover:bg-amber-500 text-white disabled:opacity-50 cursor-pointer"
                      >
                        <ArrowRightLeft className="w-3.5 h-3.5" />
                        Auto-izoluj ścieżki
                      </button>
                    </div>
                    <ul className="space-y-1 text-[11px] font-mono text-amber-900 dark:text-amber-200">
                      {selectedProject.overlaps.map((ov, i) => (
                        <li key={i}>
                          • {ov.workstreamAAgent} ({ov.patternA}) ↔ {ov.workstreamBAgent} ({ov.patternB})
                        </li>
                      ))}
                    </ul>
                  </div>
                ) : (
                  <div className="p-3 rounded-md border border-emerald-200 dark:border-emerald-900/60 bg-emerald-50/50 dark:bg-emerald-950/20 flex flex-wrap items-center justify-between gap-2 text-xs text-emerald-700 dark:text-emerald-300">
                    <span className="inline-flex items-center gap-2">
                      <ShieldCheck className="w-4 h-4" />
                      Matryca ścieżek jest rozłączna — agenci nie wchodzą sobie w drogę podczas zapisu.
                    </span>
                    <button
                      type="button"
                      onClick={() => void handleAutoPartition()}
                      className="text-[11px] underline cursor-pointer"
                    >
                      Sprawdź izolację ponownie
                    </button>
                  </div>
                )}
              </section>

              {/* Global Resource Governor Panel */}
              <section className="bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800 rounded-lg p-5 space-y-4">
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div className="space-y-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <Gauge className="w-4 h-4 text-blue-600 dark:text-blue-400" />
                      <h3 className="text-xs font-semibold uppercase tracking-wider text-slate-600 dark:text-slate-300">
                        Global Resource Governor — Pamięć Agentów &amp; Budżet Tokenów
                      </h3>
                      {selectedGovernorSnapshot && (
                        <span
                          className={`inline-flex items-center gap-1 px-2 py-0.5 text-[11px] font-medium rounded border ${PRESSURE_BADGE[selectedGovernorSnapshot.pressureLevel].className}`}
                        >
                          <Activity className="w-3 h-3" />
                          {PRESSURE_BADGE[selectedGovernorSnapshot.pressureLevel].label}
                        </span>
                      )}
                    </div>
                    <p className="text-xs text-slate-600 dark:text-slate-400">
                      Monitoruje zużycie tokenów i pamięci MCP w czasie rzeczywistym. Gdy obciążenie przekroczy próg rezerwy, automatycznie obniża priorytet lub wstrzymuje zadania niskiego priorytetu, chroniąc krytyczne sesje kooperacyjne.
                    </p>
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
                        ? 'border-blue-300 dark:border-blue-800 bg-blue-50 dark:bg-blue-950/30 text-blue-700 dark:text-blue-300'
                        : 'border-slate-300 dark:border-slate-700 text-slate-600 dark:text-slate-300'
                    }`}
                  >
                    <Zap className="w-3.5 h-3.5" />
                    {selectedProject.resourceBudget.autoThrottleNonCritical
                      ? 'Auto-Governor: AKTYWNY'
                      : 'Auto-Governor: RĘCZNY'}
                  </button>
                </div>

                {selectedGovernorSnapshot && (
                  <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-3">
                    <div className="p-3 rounded-md border border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-[#0B0F17] space-y-1.5">
                      <div className="flex items-center justify-between text-[11px] text-slate-500 dark:text-slate-400">
                        <span>Zużycie tokenów projektu</span>
                        <span className="font-mono tabular-nums font-semibold text-slate-700 dark:text-slate-200">
                          {selectedGovernorSnapshot.tokenUtilizationPct}%
                        </span>
                      </div>
                      <div className="text-sm font-mono tabular-nums font-semibold">
                        {selectedGovernorSnapshot.totalTokensUsed.toLocaleString('pl-PL')} /{' '}
                        {selectedGovernorSnapshot.budget.maxTokenBudget.toLocaleString('pl-PL')}
                      </div>
                      <div className="h-1.5 w-full rounded bg-slate-200 dark:bg-slate-800 overflow-hidden">
                        <div
                          className={`h-full transition-all ${
                            selectedGovernorSnapshot.tokenUtilizationPct >= selectedGovernorSnapshot.triggerThresholdPct
                              ? 'bg-red-500'
                              : selectedGovernorSnapshot.tokenUtilizationPct >= 60
                                ? 'bg-amber-500'
                                : 'bg-blue-500'
                          }`}
                          style={{ width: `${Math.min(100, selectedGovernorSnapshot.tokenUtilizationPct)}%` }}
                        />
                      </div>
                    </div>

                    <div className="p-3 rounded-md border border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-[#0B0F17] space-y-1.5">
                      <div className="flex items-center justify-between text-[11px] text-slate-500 dark:text-slate-400">
                        <span>Pamięć MCP (UTF-8 / wpisy)</span>
                        <span className="font-mono tabular-nums font-semibold text-slate-700 dark:text-slate-200">
                          {selectedGovernorSnapshot.memoryBytesUtilizationPct}%
                        </span>
                      </div>
                      <div className="text-sm font-mono tabular-nums font-semibold">
                        {(selectedGovernorSnapshot.totalMemoryBytes / 1024).toFixed(1)} KB ·{' '}
                        {selectedGovernorSnapshot.totalMemoryEntries} wpisów
                      </div>
                      <p className="text-[11px] font-mono tabular-nums text-slate-500">
                        Limit: {Math.round(selectedGovernorSnapshot.budget.maxMemoryBytes / 1024)} KB /{' '}
                        {selectedGovernorSnapshot.budget.maxMemoryEntries} wpisów
                      </p>
                    </div>

                    <div className="p-3 rounded-md border border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-[#0B0F17] space-y-1.5">
                      <div className="flex items-center justify-between text-[11px] text-slate-500 dark:text-slate-400">
                        <span>Rezerwa Collaborative</span>
                        <span className="font-mono tabular-nums font-semibold text-blue-600 dark:text-blue-400">
                          {selectedGovernorSnapshot.budget.reservePctForCollaborative}%
                        </span>
                      </div>
                      <div className="text-sm font-mono tabular-nums font-semibold">
                        {selectedGovernorSnapshot.reservedCollaborativeTokens.toLocaleString('pl-PL')} tok
                      </div>
                      <p className="text-[11px] font-mono tabular-nums text-slate-500">
                        Chronione: {selectedGovernorSnapshot.activeCollaborativeCount} · Próg:{' '}
                        {selectedGovernorSnapshot.triggerThresholdPct}%
                      </p>
                    </div>

                    <div className="p-3 rounded-md border border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-[#0B0F17] space-y-1.5">
                      <div className="flex items-center justify-between text-[11px] text-slate-500 dark:text-slate-400">
                        <span>Aktywne zadania / Dojo</span>
                        <span className="font-mono tabular-nums font-semibold text-slate-700 dark:text-slate-200">
                          {selectedGovernorSnapshot.activeDojoRunsCount} aktywnych
                        </span>
                      </div>
                      <div className="text-sm font-mono tabular-nums font-semibold">
                        {selectedGovernorSnapshot.remainingCapacityTokens.toLocaleString('pl-PL')} tok wolnych
                      </div>
                      <p className="text-[11px] font-mono tabular-nums text-slate-500">
                        Globalnie wstrzymane: {governorReport?.totals.pausedByGovernorCount ?? 0} · Obniżone:{' '}
                        {governorReport?.totals.throttledWorkstreamsCount ?? 0}
                      </p>
                    </div>
                  </div>
                )}

                {/* Governor Policy & Budget Controls */}
                <form
                  onSubmit={(e) => void handleSaveGovernorBudgetForm(e)}
                  className="grid grid-cols-1 md:grid-cols-12 gap-3 pt-2 border-t border-slate-200 dark:border-slate-800 items-end"
                >
                  <div className="md:col-span-3 space-y-1">
                    <label htmlFor="gov-throttle-mode" className="block text-[11px] font-medium">
                      Tryb ochrony pojemności
                    </label>
                    <select
                      id="gov-throttle-mode"
                      value={selectedProject.resourceBudget.throttleMode}
                      disabled={busyKey === 'gov-update'}
                      onChange={(e) =>
                        void handleUpdateGovernor({ throttleMode: e.target.value as GovernorThrottleMode })
                      }
                      className="w-full px-2.5 py-1.5 text-xs rounded bg-slate-50 dark:bg-[#0B0F17] border border-slate-300 dark:border-slate-700"
                    >
                      <option value="lower_priority_first">Obniżaj priorytet najpierw (normal → low → pause)</option>
                      <option value="pause_immediately">Wstrzymuj natychmiast (pause_immediately)</option>
                    </select>
                  </div>
                  <div className="md:col-span-2 space-y-1">
                    <label htmlFor="gov-max-tokens" className="block text-[11px] font-medium">
                      Budżet tokenów
                    </label>
                    <input
                      id="gov-max-tokens"
                      type="number"
                      min={1000}
                      step={1000}
                      value={govMaxTokens}
                      onChange={(e) => setGovMaxTokens(e.target.value)}
                      className="w-full px-2.5 py-1.5 text-xs font-mono tabular-nums rounded bg-slate-50 dark:bg-[#0B0F17] border border-slate-300 dark:border-slate-700"
                    />
                  </div>
                  <div className="md:col-span-2 space-y-1">
                    <label htmlFor="gov-max-mem" className="block text-[11px] font-medium">
                      Limit pamięci (KB)
                    </label>
                    <input
                      id="gov-max-mem"
                      type="number"
                      min={1}
                      value={govMaxMemKb}
                      onChange={(e) => setGovMaxMemKb(e.target.value)}
                      className="w-full px-2.5 py-1.5 text-xs font-mono tabular-nums rounded bg-slate-50 dark:bg-[#0B0F17] border border-slate-300 dark:border-slate-700"
                    />
                  </div>
                  <div className="md:col-span-2 space-y-1">
                    <label htmlFor="gov-reserve-pct" className="block text-[11px] font-medium">
                      Rezerwa Collab (%)
                    </label>
                    <input
                      id="gov-reserve-pct"
                      type="number"
                      min={5}
                      max={80}
                      value={govReservePct}
                      onChange={(e) => setGovReservePct(e.target.value)}
                      className="w-full px-2.5 py-1.5 text-xs font-mono tabular-nums rounded bg-slate-50 dark:bg-[#0B0F17] border border-slate-300 dark:border-slate-700"
                    />
                  </div>
                  <div className="md:col-span-3 flex flex-wrap items-center gap-1.5">
                    <button
                      type="submit"
                      disabled={busyKey === 'gov-update'}
                      className="px-2.5 py-1.5 text-xs font-medium rounded border border-slate-300 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800 disabled:opacity-50 cursor-pointer"
                    >
                      Zapisz limity
                    </button>
                    <button
                      type="button"
                      disabled={busyKey === 'gov-enforce'}
                      onClick={() => void handleEnforceGovernor()}
                      className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-medium rounded bg-amber-600 hover:bg-amber-500 text-white disabled:opacity-50 cursor-pointer"
                    >
                      <PauseCircle className="w-3.5 h-3.5" />
                      Egzekwuj teraz
                    </button>
                    {selectedProject.workstreams.some((w) => w.governorAction !== 'none') && (
                      <button
                        type="button"
                        disabled={busyKey === 'gov-restore'}
                        onClick={() => void handleRestoreGovernor()}
                        className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-medium rounded bg-emerald-600 hover:bg-emerald-500 text-white disabled:opacity-50 cursor-pointer"
                      >
                        <RotateCcw className="w-3.5 h-3.5" />
                        Przywróć
                      </button>
                    )}
                  </div>
                </form>

                {/* Per-workstream real-time telemetry table */}
                {selectedGovernorSnapshot && selectedGovernorSnapshot.workstreams.length > 0 && (
                  <div className="overflow-x-auto border border-slate-200 dark:border-slate-800 rounded-md">
                    <table className="w-full text-left text-xs border-collapse">
                      <thead className="bg-slate-50 dark:bg-[#0B0F17] text-[11px] text-slate-500 dark:text-slate-400 border-b border-slate-200 dark:border-slate-800">
                        <tr>
                          <th className="py-2 px-3 font-medium">Agent / Workstream</th>
                          <th className="py-2 px-3 font-medium">Priorytet</th>
                          <th className="py-2 px-3 font-medium">Typ przepływu</th>
                          <th className="py-2 px-3 font-medium text-right">Tokeny</th>
                          <th className="py-2 px-3 font-medium text-right">Pamięć MCP</th>
                          <th className="py-2 px-3 font-medium">Stan Governor</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-200 dark:divide-slate-800">
                        {selectedGovernorSnapshot.workstreams.map((item) => {
                          const wsObj = selectedProject.workstreams.find((w) => w.id === item.workstreamId)
                          return (
                            <tr key={item.workstreamId} className="hover:bg-slate-50/70 dark:hover:bg-slate-800/30">
                              <td className="py-2 px-3">
                                <div className="font-medium">{item.agentName}</div>
                                <div className="text-[11px] font-mono text-slate-500">
                                  @{item.agentId} · {STATUS_LABEL[item.status]}
                                </div>
                              </td>
                              <td className="py-2 px-3">
                                {wsObj ? (
                                  <select
                                    aria-label={`Priorytet dla ${item.agentId}`}
                                    value={wsObj.priority}
                                    disabled={busyKey === `ws-prio:${wsObj.id}`}
                                    onChange={(e) =>
                                      void handleWorkstreamPriorityChange(wsObj, e.target.value as WorkstreamPriority)
                                    }
                                    className="px-2 py-1 text-[11px] rounded bg-slate-50 dark:bg-[#0B0F17] border border-slate-300 dark:border-slate-700 cursor-pointer"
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
                                    className={`px-2 py-1 text-[11px] font-medium rounded border cursor-pointer ${
                                      wsObj.isCollaborativeWorkflow
                                        ? 'border-blue-300 dark:border-blue-800 bg-blue-50 dark:bg-blue-950/30 text-blue-700 dark:text-blue-300'
                                        : 'border-slate-300 dark:border-slate-700 text-slate-600 dark:text-slate-400'
                                    }`}
                                  >
                                    {wsObj.isCollaborativeWorkflow ? 'Chroniony Collab' : 'Standardowy'}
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
                                  <div className="text-[10px] text-slate-500 max-w-[180px] ml-auto truncate" title={item.largestMemoryKey}>
                                    {item.largestMemoryKey}
                                  </div>
                                )}
                              </td>
                              <td className="py-2 px-3 text-[11px]">
                                {item.governorAction === 'paused_by_governor' ? (
                                  <span className="text-red-600 dark:text-red-400 font-medium">
                                    Wstrzymany przez Governor
                                  </span>
                                ) : item.governorAction === 'throttled_low_priority' ? (
                                  <span className="text-amber-600 dark:text-amber-400 font-medium">
                                    Obniżony priorytet (low)
                                  </span>
                                ) : (
                                  <span className="text-slate-500">Pełna pojemność</span>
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
                  <div className="pt-2 border-t border-slate-200 dark:border-slate-800 space-y-1.5">
                    <span className="text-[11px] font-medium text-slate-500 dark:text-slate-400 block">
                      Ostatnie zdarzenia Global Resource Governor:
                    </span>
                    <div className="space-y-1 max-h-28 overflow-y-auto">
                      {selectedGovernorSnapshot.recentEvents.slice(0, 5).map((ev) => (
                        <div
                          key={ev.id}
                          className="text-[11px] font-mono text-slate-600 dark:text-slate-300 flex flex-wrap items-center justify-between gap-2 bg-slate-50 dark:bg-[#0B0F17] px-2.5 py-1 rounded border border-slate-200 dark:border-slate-800"
                        >
                          <span className="truncate max-w-2xl" title={ev.reason}>
                            [{ev.action}] {ev.targetAgentId ? `@${ev.targetAgentId} · ` : ''}
                            {ev.reason}
                          </span>
                          <span className="text-slate-500 tabular-nums shrink-0">{formatTimestamp(ev.ts)}</span>
                        </div>
                      ))}
                    </div>
                  </div>
                )}
              </section>

              {/* Agent Dependency Graph Visualization */}
              <section className="bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800 rounded-lg p-5 space-y-4">
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <div className="space-y-1">
                    <div className="flex items-center gap-2">
                      <GitBranch className="w-4 h-4 text-blue-600 dark:text-blue-400" />
                      <h3 className="text-xs font-semibold uppercase tracking-wider text-slate-600 dark:text-slate-300">
                        Agent Dependency Graph — Zależności, Cykle i Wąskie Gardła
                      </h3>
                    </div>
                    <p className="text-xs text-slate-600 dark:text-slate-400">
                      Wizualizuje jawne zależności pomiędzy workstreamami, przepływy kontraktów interfejsów oraz aktywne blokery. Automatycznie wykrywa cykle grożące zakleszczeniem oraz wąskie gardła wstrzymujące inne zadania.
                    </p>
                  </div>
                  <div className="flex flex-wrap items-center gap-3 text-[11px] font-mono tabular-nums text-slate-500">
                    <span>Ścieżka krytyczna: {selectedProject.dependencyAnalysis.criticalPathIds.length} etapów</span>
                    <span>· Wąskie gardła: {selectedProject.dependencyAnalysis.bottlenecks.length}</span>
                    <span
                      className={
                        selectedProject.dependencyAnalysis.hasCycles
                          ? 'text-red-600 dark:text-red-400 font-semibold'
                          : 'text-emerald-600 dark:text-emerald-400'
                      }
                    >
                      · {selectedProject.dependencyAnalysis.hasCycles ? 'WYKRYTO CYKL' : 'Acykliczny DAG'}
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
              <section className="bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800 rounded-lg p-5 space-y-4">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-2">
                    <FolderLock className="w-4 h-4 text-blue-600 dark:text-blue-400" />
                    <h3 className="text-xs font-semibold uppercase tracking-wider text-slate-600 dark:text-slate-300">
                      Przydział Agentów &amp; Wyłączne Ścieżki Pracy ({selectedProject.workstreams.length})
                    </h3>
                  </div>
                  <button
                    type="button"
                    onClick={openNewWorkstreamForm}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-md border border-slate-300 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
                  >
                    <Plus className="w-3.5 h-3.5" />
                    Dodaj agenta / workstream
                  </button>
                </div>

                {showWsForm && (
                  <form
                    onSubmit={(e) => void handleSaveWorkstream(e)}
                    className="p-4 rounded-md border border-blue-300 dark:border-blue-800 bg-slate-50 dark:bg-[#0B0F17] space-y-3"
                  >
                    <div className="flex items-center justify-between">
                      <h4 className="text-xs font-semibold">
                        {editingWsId ? `Edycja workstreamu (${wsAgentId})` : 'Nowy workstream agenta'}
                      </h4>
                      <button
                        type="button"
                        onClick={() => setShowWsForm(false)}
                        className="text-xs text-slate-500 hover:underline cursor-pointer"
                      >
                        Anuluj
                      </button>
                    </div>
                    <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                      <div className="space-y-1">
                        <label htmlFor="ws-agent-id" className="block text-[11px] font-medium">
                          Agent ID (np. agent-backend)
                        </label>
                        <input
                          id="ws-agent-id"
                          type="text"
                          required
                          value={wsAgentId}
                          onChange={(e) => setWsAgentId(e.target.value)}
                          className="w-full px-2.5 py-1.5 text-xs font-mono rounded bg-white dark:bg-[#111827] border border-slate-300 dark:border-slate-700"
                        />
                      </div>
                      <div className="space-y-1">
                        <label htmlFor="ws-agent-name" className="block text-[11px] font-medium">
                          Nazwa wyświetlana
                        </label>
                        <input
                          id="ws-agent-name"
                          type="text"
                          value={wsAgentName}
                          onChange={(e) => setWsAgentName(e.target.value)}
                          className="w-full px-2.5 py-1.5 text-xs rounded bg-white dark:bg-[#111827] border border-slate-300 dark:border-slate-700"
                        />
                      </div>
                      <div className="space-y-1">
                        <label htmlFor="ws-role" className="block text-[11px] font-medium">
                          Rola
                        </label>
                        <input
                          id="ws-role"
                          type="text"
                          value={wsRole}
                          onChange={(e) => setWsRole(e.target.value)}
                          placeholder="np. Backend / API"
                          className="w-full px-2.5 py-1.5 text-xs rounded bg-white dark:bg-[#111827] border border-slate-300 dark:border-slate-700"
                        />
                      </div>
                    </div>

                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                      <div className="space-y-1">
                        <label htmlFor="ws-owned" className="block text-[11px] font-medium">
                          Wyłączne ścieżki zapisu (ownedPaths, oddzielone przecinkiem)
                        </label>
                        <input
                          id="ws-owned"
                          type="text"
                          value={wsOwnedRaw}
                          onChange={(e) => setWsOwnedRaw(e.target.value)}
                          placeholder="src/server/**, server.ts"
                          className="w-full px-2.5 py-1.5 text-xs font-mono rounded bg-white dark:bg-[#111827] border border-slate-300 dark:border-slate-700"
                        />
                      </div>
                      <div className="space-y-1">
                        <label htmlFor="ws-readonly" className="block text-[11px] font-medium">
                          Ścieżki tylko do odczytu (readOnlyPaths)
                        </label>
                        <input
                          id="ws-readonly"
                          type="text"
                          value={wsReadOnlyRaw}
                          onChange={(e) => setWsReadOnlyRaw(e.target.value)}
                          placeholder="src/types.ts, tests/**"
                          className="w-full px-2.5 py-1.5 text-xs font-mono rounded bg-white dark:bg-[#111827] border border-slate-300 dark:border-slate-700"
                        />
                      </div>
                    </div>

                    <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                      <div className="sm:col-span-2 space-y-1">
                        <label htmlFor="ws-goal" className="block text-[11px] font-medium">
                          Zadanie agenta
                        </label>
                        <input
                          id="ws-goal"
                          type="text"
                          value={wsGoal}
                          onChange={(e) => setWsGoal(e.target.value)}
                          className="w-full px-2.5 py-1.5 text-xs rounded bg-white dark:bg-[#111827] border border-slate-300 dark:border-slate-700"
                        />
                      </div>
                      <div className="space-y-1">
                        <label htmlFor="ws-skill" className="block text-[11px] font-medium">
                          Opcjonalny Skill MCP
                        </label>
                        <select
                          id="ws-skill"
                          value={wsSkillSlug}
                          onChange={(e) => setWsSkillSlug(e.target.value)}
                          className="w-full px-2.5 py-1.5 text-xs rounded bg-white dark:bg-[#111827] border border-slate-300 dark:border-slate-700"
                        >
                          <option value="">(brak — ogólny agent)</option>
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
                        <label htmlFor="ws-priority" className="block text-[11px] font-medium">
                          Priorytet Global Resource Governor
                        </label>
                        <select
                          id="ws-priority"
                          value={wsPriority}
                          onChange={(e) => setWsPriority(e.target.value as WorkstreamPriority)}
                          className="w-full px-2.5 py-1.5 text-xs rounded bg-white dark:bg-[#111827] border border-slate-300 dark:border-slate-700"
                        >
                          <option value="critical">Krytyczny (nie wstrzymywany)</option>
                          <option value="high">Wysoki</option>
                          <option value="normal">Normalny</option>
                          <option value="low">Niski (pierwszy do wstrzymania)</option>
                        </select>
                      </div>
                      <div className="space-y-1 pt-5">
                        <label className="inline-flex items-center gap-2 text-xs cursor-pointer">
                          <input
                            type="checkbox"
                            checked={wsCollab}
                            onChange={(e) => setWsCollab(e.target.checked)}
                          />
                          <span>Chroniony workflow kooperacyjny (Collaborative)</span>
                        </label>
                      </div>
                      <div className="space-y-1">
                        <span className="block text-[11px] font-medium">Zależy od workstreamów (upstream)</span>
                        {selectedProject.workstreams.filter((w) => w.id !== editingWsId).length === 0 ? (
                          <p className="text-[11px] text-slate-500">Brak innych workstreamów w projekcie.</p>
                        ) : (
                          <div className="flex flex-wrap gap-2">
                            {selectedProject.workstreams
                              .filter((w) => w.id !== editingWsId)
                              .map((peer) => {
                                const checked = wsDeps.includes(peer.id) || wsDeps.includes(peer.agentId)
                                return (
                                  <label
                                    key={peer.id}
                                    className="inline-flex items-center gap-1.5 px-2 py-1 text-[11px] font-mono rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-[#111827] cursor-pointer"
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
                      className="px-3.5 py-1.5 text-xs font-medium rounded bg-blue-600 hover:bg-blue-500 text-white disabled:opacity-50 cursor-pointer"
                    >
                      Zapisz workstream
                    </button>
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
                      className="rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-[#0B0F17] p-4 flex flex-col justify-between gap-3"
                    >
                      <div className="space-y-2.5">
                        <div className="flex items-start justify-between gap-2">
                          <div className="min-w-0">
                            <div className="flex items-center gap-2 flex-wrap">
                              <span className="text-xs font-semibold truncate">{ws.agentName}</span>
                              <span className="text-[11px] font-mono text-slate-500">@{ws.agentId}</span>
                              {wsReview && (
                                <span
                                  className={`px-1.5 py-0.5 text-[10px] font-mono rounded border ${
                                    wsReview.status === 'approved'
                                      ? 'border-emerald-500/40 bg-emerald-500/10 text-emerald-700 dark:text-emerald-300 font-semibold'
                                      : wsReview.status === 'rejected'
                                        ? 'border-red-500/40 bg-red-500/10 text-red-700 dark:text-red-300'
                                        : 'border-amber-500/40 bg-amber-500/10 text-amber-700 dark:text-amber-300'
                                  }`}
                                >
                                  Peer Review: {wsReview.status.toUpperCase()} ({wsReview.logicQualityScorePct}%)
                                </span>
                              )}
                            </div>
                            <p className="text-[11px] text-slate-500 dark:text-slate-400">
                              {ws.role} · priorytet: {PRIORITY_LABEL[ws.priority]}
                              {ws.isCollaborativeWorkflow ? ' · Chroniony Collab' : ''}
                            </p>
                          </div>

                          <select
                            aria-label={`Status dla ${ws.agentId}`}
                            value={ws.status}
                            disabled={busyKey === `ws-status:${ws.id}`}
                            onChange={(e) => void handleWorkstreamStatusChange(ws, e.target.value as WorkstreamStatus)}
                            className={`px-2 py-1 text-[11px] font-medium rounded border cursor-pointer ${STATUS_CLASS[ws.status]}`}
                          >
                            {Object.entries(STATUS_LABEL).map(([val, label]) => (
                              <option key={val} value={val}>
                                {label}
                              </option>
                            ))}
                          </select>
                        </div>

                        {ws.governorAction !== 'none' && (
                          <div className="p-2 rounded border border-amber-300 dark:border-amber-800 bg-amber-50/70 dark:bg-amber-950/30 text-[11px] text-amber-800 dark:text-amber-300 flex items-center gap-1.5">
                            <Cpu className="w-3.5 h-3.5 shrink-0" />
                            <span>
                              {ws.governorNote ??
                                (ws.governorAction === 'paused_by_governor'
                                  ? 'Wstrzymany przez Global Resource Governor.'
                                  : 'Priorytet obniżony przez Global Resource Governor.')}
                            </span>
                          </div>
                        )}

                        {usage && (
                          <div className="text-[11px] font-mono tabular-nums text-slate-500 dark:text-slate-400">
                            Zasoby: {usage.tokensUsed.toLocaleString('pl-PL')} tok ·{' '}
                            {(usage.memoryBytes / 1024).toFixed(1)} KB ({usage.memoryEntries} wpisów pamięci)
                          </div>
                        )}

                        <p className="text-xs text-slate-700 dark:text-slate-300 leading-relaxed">{ws.goal}</p>

                        <div className="space-y-1.5 text-[11px]">
                          <div>
                            <span className="font-medium text-emerald-700 dark:text-emerald-400 block mb-1">
                              Wyłączny zapis (ownedPaths):
                            </span>
                            {ws.ownedPaths.length > 0 ? (
                              <div className="flex flex-wrap gap-1.5">
                                {ws.ownedPaths.map((p) => (
                                  <code
                                    key={p}
                                    className="px-1.5 py-0.5 rounded bg-emerald-500/10 border border-emerald-500/30 text-emerald-700 dark:text-emerald-300 font-mono"
                                  >
                                    {p}
                                  </code>
                                ))}
                              </div>
                            ) : (
                              <span className="text-slate-500">Brak zastrzeżonych wzorców</span>
                            )}
                          </div>

                          {ws.readOnlyPaths.length > 0 && (
                            <div>
                              <span className="font-medium text-slate-500 block mb-1">Tylko odczyt (readOnlyPaths):</span>
                              <div className="flex flex-wrap gap-1.5">
                                {ws.readOnlyPaths.map((p) => (
                                  <code
                                    key={p}
                                    className="px-1.5 py-0.5 rounded bg-slate-200/70 dark:bg-slate-800 text-slate-600 dark:text-slate-300 font-mono"
                                  >
                                    {p}
                                  </code>
                                ))}
                              </div>
                            </div>
                          )}
                        </div>

                        {(ws.progressNote || ws.boundSessionId || ws.lastRunId) && (
                          <div className="pt-2 border-t border-slate-200 dark:border-slate-800 text-[11px] space-y-1">
                            {ws.progressNote && (
                              <p className="text-slate-600 dark:text-slate-400">Postęp: {ws.progressNote}</p>
                            )}
                            <div className="flex flex-wrap items-center gap-3 font-mono text-slate-500">
                              {ws.boundSessionId && (
                                <button
                                  type="button"
                                  onClick={() => onNavigate('timeline', ws.boundSessionId!)}
                                  className="inline-flex items-center gap-1 text-blue-600 dark:text-blue-400 hover:underline cursor-pointer"
                                >
                                  <History className="w-3 h-3" />
                                  Sesja: {ws.boundSessionId.slice(0, 16)}…
                                </button>
                              )}
                              {ws.lastRunId && (
                                <button
                                  type="button"
                                  onClick={() => onNavigate('dojo', ws.lastRunId!)}
                                  className="inline-flex items-center gap-1 text-emerald-600 dark:text-emerald-400 hover:underline cursor-pointer"
                                >
                                  <Play className="w-3 h-3" />
                                  Otwórz Run ({ws.lastRunId.slice(0, 12)})
                                </button>
                              )}
                            </div>
                          </div>
                        )}
                      </div>

                      <div className="pt-2 border-t border-slate-200 dark:border-slate-800 flex flex-wrap items-center justify-between gap-2">
                        <div className="flex flex-wrap items-center gap-1.5">
                          <button
                            type="button"
                            disabled={busyKey === `launch:${ws.id}`}
                            onClick={() => void handleLaunchWorkstreamInDojo(ws)}
                            className="inline-flex items-center gap-1 px-2.5 py-1 text-[11px] font-medium rounded bg-blue-600 hover:bg-blue-500 text-white disabled:opacity-50 cursor-pointer"
                          >
                            <Play className="w-3 h-3" />
                            {busyKey === `launch:${ws.id}` ? 'Uruchamianie…' : 'Uruchom w Dojo'}
                          </button>
                          <button
                            type="button"
                            onClick={() => handleSendWorkstreamDraftToDojo(ws)}
                            className="inline-flex items-center gap-1 px-2 py-1 text-[11px] rounded border border-slate-300 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
                          >
                            Szkic
                          </button>
                          <button
                            type="button"
                            onClick={() => prefillPeerReviewFormForWorkstream(ws)}
                            className="inline-flex items-center gap-1 px-2 py-1 text-[11px] rounded border border-blue-300 dark:border-blue-800 bg-blue-50/70 dark:bg-blue-950/30 text-blue-700 dark:text-blue-300 hover:bg-blue-100 dark:hover:bg-blue-900/40 cursor-pointer"
                          >
                            <ShieldCheck className="w-3 h-3" />
                            Plan Peer Review
                          </button>
                          <button
                            type="button"
                            onClick={() => void handleCopyAgentBrief(ws)}
                            className="inline-flex items-center gap-1 px-2 py-1 text-[11px] rounded border border-slate-300 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
                          >
                            {copiedId === ws.id ? <Check className="w-3 h-3 text-emerald-500" /> : <Copy className="w-3 h-3" />}
                            {copiedId === ws.id ? 'Skopiowano' : 'Brief MCP'}
                          </button>
                        </div>

                        <div className="flex items-center gap-2 text-[11px]">
                          <button
                            type="button"
                            onClick={() => openEditWorkstreamForm(ws)}
                            className="text-slate-600 dark:text-slate-400 hover:underline cursor-pointer"
                          >
                            Edytuj
                          </button>
                          <button
                            type="button"
                            onClick={() => void handleRemoveWorkstream(ws)}
                            className="text-red-600 dark:text-red-400 hover:underline cursor-pointer"
                          >
                            Usuń
                          </button>
                        </div>
                      </div>
                    </article>
                    )
                  })}
                </div>
              </section>

              {/* Collaboration Hub: Peer Reviews, Contracts, Handoff Bus, Blocked Collisions */}
              <section className="bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800 rounded-lg overflow-hidden">
                <div className="px-5 pt-3 border-b border-slate-200 dark:border-slate-800 flex flex-wrap gap-2">
                  <button
                    type="button"
                    onClick={() => setCollabTab('peer_reviews')}
                    className={`px-3 py-2 text-xs font-medium border-b-2 transition-colors cursor-pointer flex items-center gap-1.5 ${
                      collabTab === 'peer_reviews'
                        ? 'border-blue-500 text-blue-600 dark:text-blue-400'
                        : 'border-transparent text-slate-600 dark:text-slate-400'
                    }`}
                  >
                    <ShieldCheck className="w-3.5 h-3.5" />
                    Peer Review Planów Zadań &amp; Konflikty Dojo ({(selectedProject.peerReviews ?? []).length})
                  </button>
                  <button
                    type="button"
                    onClick={() => setCollabTab('contracts')}
                    className={`px-3 py-2 text-xs font-medium border-b-2 transition-colors cursor-pointer flex items-center gap-1.5 ${
                      collabTab === 'contracts'
                        ? 'border-blue-500 text-blue-600 dark:text-blue-400'
                        : 'border-transparent text-slate-600 dark:text-slate-400'
                    }`}
                  >
                    <FileCode2 className="w-3.5 h-3.5" />
                    Kontrakty Interfejsów ({selectedProject.contracts.length})
                  </button>
                  <button
                    type="button"
                    onClick={() => setCollabTab('messages')}
                    className={`px-3 py-2 text-xs font-medium border-b-2 transition-colors cursor-pointer flex items-center gap-1.5 ${
                      collabTab === 'messages'
                        ? 'border-blue-500 text-blue-600 dark:text-blue-400'
                        : 'border-transparent text-slate-600 dark:text-slate-400'
                    }`}
                  >
                    <MessageSquare className="w-3.5 h-3.5" />
                    Magistrala Handoffów ({selectedProject.messages.length}
                    {unresolvedCount > 0 ? ` · ${unresolvedCount} otwartych` : ''})
                  </button>
                  <button
                    type="button"
                    onClick={() => setCollabTab('collisions')}
                    className={`px-3 py-2 text-xs font-medium border-b-2 transition-colors cursor-pointer flex items-center gap-1.5 ${
                      collabTab === 'collisions'
                        ? 'border-red-500 text-red-600 dark:text-red-400'
                        : 'border-transparent text-slate-600 dark:text-slate-400'
                    }`}
                  >
                    <ShieldAlert className="w-3.5 h-3.5" />
                    Zablokowane Kolizje MCP ({selectedProject.leaseViolations.length})
                  </button>
                </div>

                <div className="p-5">
                  {collabTab === 'peer_reviews' && (
                    <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-start">
                      <form
                        onSubmit={(e) => void handleSubmitTaskPlanReview(e)}
                        className="lg:col-span-5 space-y-3 bg-slate-50/70 dark:bg-[#0B0F17] p-4 rounded-lg border border-slate-200 dark:border-slate-800"
                      >
                        <div className="space-y-1">
                          <h4 className="text-xs font-semibold flex items-center gap-1.5">
                            <ShieldCheck className="w-3.5 h-3.5 text-blue-600 dark:text-blue-400" />
                            Zgłoś Plan Zadań Workstreamu do Peer Review
                          </h4>
                          <p className="text-[11px] text-slate-500 dark:text-slate-400">
                            Przed wykonaniem operacji w Poligonie Dojo inni agenci z zespołu weryfikują logikę kroków oraz brak kolizji ścieżek i kontraktów (`orchestrator_submit_task_plan`).
                          </p>
                        </div>

                        <div className="space-y-1">
                          <label htmlFor="pr-ws-select" className="block text-[11px] font-medium">
                            Workstream / Agent zgłaszający plan
                          </label>
                          <select
                            id="pr-ws-select"
                            value={prWorkstreamId || selectedProject.workstreams[0]?.id || ''}
                            onChange={(e) => {
                              const ws = selectedProject.workstreams.find((w) => w.id === e.target.value)
                              setPrWorkstreamId(e.target.value)
                              if (ws) {
                                setPrPlanTitle(`Plan wykonawczy Dojo: ${ws.agentName}`)
                                setPrPlanSummary(ws.goal)
                                setPrTargetPathsRaw(ws.ownedPaths.join(', '))
                              }
                            }}
                            className="w-full px-2.5 py-1.5 text-xs rounded bg-white dark:bg-[#111827] border border-slate-300 dark:border-slate-700"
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
                            <label htmlFor="pr-plan-title" className="block text-[11px] font-medium">
                              Tytuł planu zadań
                            </label>
                            <input
                              id="pr-plan-title"
                              type="text"
                              value={prPlanTitle}
                              onChange={(e) => setPrPlanTitle(e.target.value)}
                              placeholder="np. Wdrożenie endpointów REST i schematu SQLite"
                              className="w-full px-2.5 py-1.5 text-xs rounded bg-white dark:bg-[#111827] border border-slate-300 dark:border-slate-700"
                            />
                          </div>
                          <div className="space-y-1">
                            <label htmlFor="pr-req-approvals" className="block text-[11px] font-medium">
                              Wymagane podpisy
                            </label>
                            <input
                              id="pr-req-approvals"
                              type="number"
                              min={1}
                              max={5}
                              value={prRequiredApprovals}
                              onChange={(e) => setPrRequiredApprovals(Math.max(1, Number(e.target.value) || 1))}
                              className="w-full px-2.5 py-1.5 text-xs font-mono rounded bg-white dark:bg-[#111827] border border-slate-300 dark:border-slate-700"
                            />
                          </div>
                        </div>

                        <div className="space-y-1">
                          <label htmlFor="pr-plan-summary" className="block text-[11px] font-medium">
                            Podsumowanie i założenia architektoniczne
                          </label>
                          <textarea
                            id="pr-plan-summary"
                            rows={2}
                            value={prPlanSummary}
                            onChange={(e) => setPrPlanSummary(e.target.value)}
                            placeholder="Cel wykonania w Dojo oraz sposób weryfikacji rezultatu..."
                            className="w-full px-2.5 py-1.5 text-xs rounded bg-white dark:bg-[#111827] border border-slate-300 dark:border-slate-700"
                          />
                        </div>

                        <div className="space-y-1">
                          <label htmlFor="pr-target-paths" className="block text-[11px] font-medium">
                            Planowane ścieżki zapisu w Dojo (sprawdzane pod kątem kolizji)
                          </label>
                          <input
                            id="pr-target-paths"
                            type="text"
                            value={prTargetPathsRaw}
                            onChange={(e) => setPrTargetPathsRaw(e.target.value)}
                            placeholder="np. server.ts, src/server/routes.ts"
                            className="w-full px-2.5 py-1.5 text-xs font-mono rounded bg-white dark:bg-[#111827] border border-slate-300 dark:border-slate-700"
                          />
                        </div>

                        <div className="space-y-1">
                          <label htmlFor="pr-steps-raw" className="block text-[11px] font-medium">
                            Kroki wykonawcze (1 w linii: <code className="font-mono">Akcja | Narzędzie MCP | Ścieżka | Oczekiwany wynik</code>)
                          </label>
                          <textarea
                            id="pr-steps-raw"
                            rows={4}
                            value={prStepsRaw}
                            onChange={(e) => setPrStepsRaw(e.target.value)}
                            className="w-full px-2.5 py-1.5 text-[11px] font-mono rounded bg-white dark:bg-[#111827] border border-slate-300 dark:border-slate-700"
                          />
                        </div>

                        <button
                          type="submit"
                          disabled={busyKey === 'submit-peer-review'}
                          className="w-full px-3.5 py-2 text-xs font-medium rounded bg-blue-600 hover:bg-blue-500 text-white disabled:opacity-50 cursor-pointer"
                        >
                          {busyKey === 'submit-peer-review'
                            ? 'Analiza konfliktów Dojo i rejestracja…'
                            : 'Zgłoś plan do Peer Review i uruchom detektor konfliktów Dojo'}
                        </button>
                      </form>

                      <div className="lg:col-span-7 space-y-3">
                        {(selectedProject.peerReviews ?? []).length === 0 ? (
                          <div className="p-6 rounded-lg border border-dashed border-slate-300 dark:border-slate-700 text-center space-y-2">
                            <ShieldCheck className="w-6 h-6 text-slate-400 mx-auto" />
                            <p className="text-xs font-medium text-slate-700 dark:text-slate-300">
                              Brak zgłoszonych planów zadań do Peer Review w tym projekcie
                            </p>
                            <p className="text-[11px] text-slate-500 dark:text-slate-400 max-w-md mx-auto">
                              Wybierz workstream po lewej stronie lub kliknij „Plan Peer Review” na karcie agenta, aby przesłać plan kroków przed uruchomieniem sesji w Dojo.
                            </p>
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
                                className="p-4 rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-[#0B0F17] space-y-3 text-xs"
                              >
                                <div className="flex flex-wrap items-start justify-between gap-2">
                                  <div>
                                    <div className="flex flex-wrap items-center gap-2">
                                      <span className="font-semibold text-slate-900 dark:text-slate-100">
                                        {rev.planTitle}
                                      </span>
                                      <span className="text-[11px] font-mono text-slate-500">
                                        v{rev.version} · autor: @{rev.authorAgentId}
                                      </span>
                                      <span
                                        className={`px-2 py-0.5 text-[10px] font-mono rounded border ${
                                          rev.status === 'approved'
                                            ? 'border-emerald-500/40 bg-emerald-500/15 text-emerald-700 dark:text-emerald-300 font-semibold'
                                            : rev.status === 'rejected'
                                              ? 'border-red-500/40 bg-red-500/15 text-red-700 dark:text-red-300'
                                              : rev.status === 'changes_requested'
                                                ? 'border-amber-500/40 bg-amber-500/15 text-amber-700 dark:text-amber-300'
                                                : 'border-blue-500/40 bg-blue-500/15 text-blue-700 dark:text-blue-300'
                                        }`}
                                      >
                                        {rev.status.toUpperCase()} ({approvedCount}/{rev.requiredApprovalsCount} podpisów)
                                      </span>
                                    </div>
                                    <p className="text-slate-600 dark:text-slate-400 mt-1">{rev.planSummary}</p>
                                  </div>

                                  <div className="text-right font-mono text-[11px]">
                                    <div className="font-semibold text-blue-600 dark:text-blue-400">
                                      Jakość logiki: {rev.logicQualityScorePct}%
                                    </div>
                                    <div className="text-[10px] text-slate-500">
                                      Plan SHA-256: {rev.planSha256.slice(0, 12)}…
                                    </div>
                                  </div>
                                </div>

                                {rev.approvalReceiptSha256 && (
                                  <div className="p-2 rounded bg-emerald-500/10 border border-emerald-500/30 text-[11px] font-mono text-emerald-800 dark:text-emerald-300 flex items-center justify-between gap-2">
                                    <span>
                                      ✓ Odblokowano wykonanie w Dojo · Approval Receipt SHA-256:{' '}
                                      {rev.approvalReceiptSha256.slice(0, 24)}…
                                    </span>
                                    <span className="text-[10px] uppercase font-bold">DOJO READY</span>
                                  </div>
                                )}

                                {/* Detected Dojo Conflicts */}
                                {rev.detectedConflicts.length > 0 ? (
                                  <div className="p-3 rounded border border-amber-300 dark:border-amber-800 bg-amber-50/70 dark:bg-amber-950/30 space-y-1.5">
                                    <div className="font-semibold text-[11px] text-amber-800 dark:text-amber-300 flex items-center gap-1.5">
                                      <ShieldAlert className="w-3.5 h-3.5" />
                                      Detektor Konfliktów Dojo przed wykonaniem ({rev.detectedConflicts.length}):
                                    </div>
                                    {rev.detectedConflicts.map((c) => (
                                      <div key={c.id} className="text-[11px] space-y-0.5 pl-2 border-l-2 border-amber-500">
                                        <div className="font-mono font-semibold text-amber-900 dark:text-amber-200">
                                          [{c.severity.toUpperCase()} · {c.kind}] {c.targetPathOrResource}
                                        </div>
                                        <p className="text-slate-700 dark:text-slate-300">{c.description}</p>
                                        <p className="text-[10px] text-slate-500 dark:text-slate-400">
                                          Rekomendacja: {c.remediationHint}
                                        </p>
                                      </div>
                                    ))}
                                  </div>
                                ) : (
                                  <div className="p-2 rounded border border-emerald-200 dark:border-emerald-900/50 bg-emerald-50/40 dark:bg-emerald-950/20 text-[11px] text-emerald-700 dark:text-emerald-300">
                                    ✓ Brak kolizji ścieżek zapisu ani konfliktów równoległych planów w Poligonie Dojo.
                                  </div>
                                )}

                                {/* Proposed Steps */}
                                <div className="space-y-1">
                                  <span className="text-[11px] font-semibold text-slate-600 dark:text-slate-300">
                                    Proponowane kroki wykonawcze ({rev.proposedSteps.length}):
                                  </span>
                                  <div className="space-y-1">
                                    {rev.proposedSteps.map((st) => (
                                      <div
                                        key={st.stepNumber}
                                        className="p-2 rounded bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800 flex flex-wrap items-center justify-between gap-2 text-[11px]"
                                      >
                                        <div>
                                          <span className="font-mono font-semibold text-blue-600 dark:text-blue-400">
                                            #{st.stepNumber} [{st.toolName}
                                            {st.targetPath ? ` → ${st.targetPath}` : ''}]
                                          </span>{' '}
                                          <span>{st.action}</span>
                                        </div>
                                        <span className="text-[10px] font-mono text-slate-500">
                                          cel: {st.expectedOutcome}
                                        </span>
                                      </div>
                                    ))}
                                  </div>
                                </div>

                                {/* Recorded Peer Sign-Offs */}
                                {rev.signOffs.length > 0 && (
                                  <div className="space-y-1 pt-2 border-t border-slate-200 dark:border-slate-800">
                                    <span className="text-[11px] font-semibold text-slate-600 dark:text-slate-300">
                                      Podpisy Peer Review ({rev.signOffs.length}):
                                    </span>
                                    {rev.signOffs.map((sig) => (
                                      <div
                                        key={sig.id}
                                        className="p-2 rounded bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800 text-[11px] space-y-0.5"
                                      >
                                        <div className="flex flex-wrap items-center justify-between gap-2 font-mono">
                                          <span className="font-semibold">
                                            @{sig.reviewerAgentId} ({sig.reviewerRole}) →{' '}
                                            <span
                                              className={
                                                sig.decision === 'approved'
                                                  ? 'text-emerald-600 dark:text-emerald-400'
                                                  : sig.decision === 'rejected'
                                                    ? 'text-red-600 dark:text-red-400'
                                                    : 'text-amber-600 dark:text-amber-400'
                                              }
                                            >
                                              {sig.decision.toUpperCase()}
                                            </span>{' '}
                                            ({sig.logicQualityRatingPct}%)
                                          </span>
                                          <span className="text-[10px] text-slate-400">
                                            sig: {sig.signatureSha256.slice(0, 14)}…
                                          </span>
                                        </div>
                                        <p className="text-slate-600 dark:text-slate-300">{sig.comments}</p>
                                      </div>
                                    ))}
                                  </div>
                                )}

                                {/* Peer Reviewer Sign-Off Action Bar */}
                                <div className="pt-2 border-t border-slate-200 dark:border-slate-800 space-y-2">
                                  <div className="grid grid-cols-1 sm:grid-cols-12 gap-2 items-center">
                                    <div className="sm:col-span-4">
                                      <select
                                        aria-label={`Recenzent Peer Review dla ${rev.planTitle}`}
                                        value={selectedReviewer}
                                        onChange={(e) =>
                                          setPrReviewerByReviewId((prev) => ({
                                            ...prev,
                                            [rev.id]: e.target.value,
                                          }))
                                        }
                                        className="w-full px-2 py-1 text-[11px] font-mono rounded bg-white dark:bg-[#111827] border border-slate-300 dark:border-slate-700"
                                      >
                                        {peerCandidates.map((p) => (
                                          <option key={p.id} value={p.agentId}>
                                            Recenzent: @{p.agentId} ({p.role})
                                          </option>
                                        ))}
                                        <option value="auditor-gamma">Recenzent: @auditor-gamma (Security QA)</option>
                                        <option value="architect-alpha">Recenzent: @architect-alpha (Lead Architect)</option>
                                      </select>
                                    </div>
                                    <div className="sm:col-span-8">
                                      <input
                                        type="text"
                                        value={prCommentByReviewId[rev.id] ?? ''}
                                        onChange={(e) =>
                                          setPrCommentByReviewId((prev) => ({
                                            ...prev,
                                            [rev.id]: e.target.value,
                                          }))
                                        }
                                        placeholder="Komentarz weryfikacyjny recenzenta (np. brak kolizji ścieżek, zatwierdzam logikę)…"
                                        className="w-full px-2.5 py-1 text-[11px] rounded bg-white dark:bg-[#111827] border border-slate-300 dark:border-slate-700"
                                      />
                                    </div>
                                  </div>

                                  <div className="flex flex-wrap items-center justify-between gap-2">
                                    <label className="inline-flex items-center gap-1.5 text-[11px] text-slate-600 dark:text-slate-300 cursor-pointer">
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
                                      Auto-rozwiąż kolizje ścieżek przy zatwierdzeniu (przenieś kolidujące do readOnly)
                                    </label>

                                    <div className="flex flex-wrap items-center gap-1.5">
                                      <button
                                        type="button"
                                        disabled={busyKey === `signoff:${rev.id}`}
                                        onClick={() => void handleSignOffTaskPlanReview(rev, 'approved')}
                                        className="px-2.5 py-1 text-[11px] font-medium rounded bg-emerald-600 hover:bg-emerald-500 text-white disabled:opacity-50 cursor-pointer"
                                      >
                                        Podpisz i Zatwierdź (Approve SHA-256)
                                      </button>
                                      <button
                                        type="button"
                                        disabled={busyKey === `signoff:${rev.id}`}
                                        onClick={() => void handleSignOffTaskPlanReview(rev, 'changes_requested')}
                                        className="px-2.5 py-1 text-[11px] rounded border border-amber-400 dark:border-amber-700 text-amber-700 dark:text-amber-300 hover:bg-amber-500/10 disabled:opacity-50 cursor-pointer"
                                      >
                                        Wymagaj zmian
                                      </button>
                                      <button
                                        type="button"
                                        disabled={busyKey === `signoff:${rev.id}`}
                                        onClick={() => void handleSignOffTaskPlanReview(rev, 'rejected')}
                                        className="px-2.5 py-1 text-[11px] rounded border border-red-400 dark:border-red-700 text-red-700 dark:text-red-300 hover:bg-red-500/10 disabled:opacity-50 cursor-pointer"
                                      >
                                        Odrzuć
                                      </button>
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
                        <h4 className="text-xs font-semibold">Opublikuj kontrakt / specyfikację dla zespołu</h4>
                        <div className="space-y-1">
                          <label htmlFor="ctr-name" className="block text-[11px] font-medium">
                            Nazwa kontraktu
                          </label>
                          <input
                            id="ctr-name"
                            type="text"
                            required
                            value={ctrName}
                            onChange={(e) => setCtrName(e.target.value)}
                            placeholder="np. OrdersAPI v1 Schema"
                            className="w-full px-2.5 py-1.5 text-xs rounded bg-slate-50 dark:bg-[#0B0F17] border border-slate-300 dark:border-slate-700"
                          />
                        </div>
                        <div className="grid grid-cols-2 gap-2">
                          <div className="space-y-1">
                            <label htmlFor="ctr-kind" className="block text-[11px] font-medium">
                              Typ
                            </label>
                            <select
                              id="ctr-kind"
                              value={ctrKind}
                              onChange={(e) => setCtrKind(e.target.value as SharedContractKind)}
                              className="w-full px-2 py-1.5 text-xs rounded bg-slate-50 dark:bg-[#0B0F17] border border-slate-300 dark:border-slate-700"
                            >
                              <option value="api_schema">API Schema</option>
                              <option value="types_interface">Types Interface</option>
                              <option value="file_ready">File Ready</option>
                              <option value="test_gate">Test Gate</option>
                              <option value="constraint">Constraint</option>
                            </select>
                          </div>
                          <div className="space-y-1">
                            <label htmlFor="ctr-status" className="block text-[11px] font-medium">
                              Status
                            </label>
                            <select
                              id="ctr-status"
                              value={ctrStatus}
                              onChange={(e) => setCtrStatus(e.target.value as SharedContractStatus)}
                              className="w-full px-2 py-1.5 text-xs rounded bg-slate-50 dark:bg-[#0B0F17] border border-slate-300 dark:border-slate-700"
                            >
                              <option value="draft">Draft</option>
                              <option value="published">Published</option>
                              <option value="verified">Verified</option>
                              <option value="needs_change">Needs change</option>
                            </select>
                          </div>
                        </div>
                        <div className="grid grid-cols-2 gap-2">
                          <div className="space-y-1">
                            <label htmlFor="ctr-owner" className="block text-[11px] font-medium">
                              Właściciel (Agent ID)
                            </label>
                            <input
                              id="ctr-owner"
                              type="text"
                              value={ctrOwner}
                              onChange={(e) => setCtrOwner(e.target.value)}
                              className="w-full px-2.5 py-1.5 text-xs font-mono rounded bg-slate-50 dark:bg-[#0B0F17] border border-slate-300 dark:border-slate-700"
                            />
                          </div>
                          <div className="space-y-1">
                            <label htmlFor="ctr-consumers" className="block text-[11px] font-medium">
                              Odbiorcy
                            </label>
                            <input
                              id="ctr-consumers"
                              type="text"
                              value={ctrConsumersRaw}
                              onChange={(e) => setCtrConsumersRaw(e.target.value)}
                              className="w-full px-2.5 py-1.5 text-xs font-mono rounded bg-slate-50 dark:bg-[#0B0F17] border border-slate-300 dark:border-slate-700"
                            />
                          </div>
                        </div>
                        <div className="space-y-1">
                          <label htmlFor="ctr-summary" className="block text-[11px] font-medium">
                            Treść kontraktu (zapisywana też do MCP Memory)
                          </label>
                          <textarea
                            id="ctr-summary"
                            rows={3}
                            required
                            value={ctrSummary}
                            onChange={(e) => setCtrSummary(e.target.value)}
                            placeholder="POST /api/orders -> { id: string, status: 'queued' }..."
                            className="w-full px-2.5 py-1.5 text-xs font-mono rounded bg-slate-50 dark:bg-[#0B0F17] border border-slate-300 dark:border-slate-700"
                          />
                        </div>
                        <button
                          type="submit"
                          disabled={busyKey === 'publish-contract'}
                          className="px-3.5 py-1.5 text-xs font-medium rounded bg-blue-600 hover:bg-blue-500 text-white disabled:opacity-50 cursor-pointer"
                        >
                          Opublikuj kontrakt
                        </button>
                      </form>

                      <div className="lg:col-span-7 space-y-2.5">
                        {selectedProject.contracts.length === 0 ? (
                          <p className="text-xs text-slate-500">
                            Brak opublikowanych kontraktów. Agenci mogą publikować je sami narzędziem{' '}
                            <code className="font-mono">orchestrator_publish_contract</code> lub możesz je dodać obok.
                          </p>
                        ) : (
                          selectedProject.contracts.map((c) => (
                            <div
                              key={c.id}
                              className="p-3.5 rounded-md border border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-[#0B0F17] space-y-1.5 text-xs"
                            >
                              <div className="flex flex-wrap items-center justify-between gap-2">
                                <div className="flex items-center gap-2">
                                  <span className="font-semibold">{c.name}</span>
                                  <span className="text-[11px] font-mono text-blue-600 dark:text-blue-400">
                                    v{c.version} · {c.kind}
                                  </span>
                                </div>
                                <span className="text-[11px] font-mono text-slate-500">
                                  {c.status} · {c.ownerAgentId} ➔ {c.consumerAgentIds.join(', ')}
                                </span>
                              </div>
                              <pre className="p-2 rounded bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800 text-[11px] font-mono whitespace-pre-wrap break-words">
                                {c.summary}
                              </pre>
                              {c.memoryKey && (
                                <p className="text-[10px] font-mono text-slate-500">MCP Memory key: {c.memoryKey}</p>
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
                        <h4 className="text-xs font-semibold">Wyślij dyrektywę lub handoff do agentów</h4>
                        <div className="grid grid-cols-3 gap-2">
                          <div className="space-y-1">
                            <label htmlFor="msg-from" className="block text-[11px] font-medium">
                              Od
                            </label>
                            <input
                              id="msg-from"
                              type="text"
                              value={msgFrom}
                              onChange={(e) => setMsgFrom(e.target.value)}
                              className="w-full px-2 py-1.5 text-xs font-mono rounded bg-slate-50 dark:bg-[#0B0F17] border border-slate-300 dark:border-slate-700"
                            />
                          </div>
                          <div className="space-y-1">
                            <label htmlFor="msg-to" className="block text-[11px] font-medium">
                              Do (Agent ID / all)
                            </label>
                            <input
                              id="msg-to"
                              type="text"
                              value={msgTo}
                              onChange={(e) => setMsgTo(e.target.value)}
                              className="w-full px-2 py-1.5 text-xs font-mono rounded bg-slate-50 dark:bg-[#0B0F17] border border-slate-300 dark:border-slate-700"
                            />
                          </div>
                          <div className="space-y-1">
                            <label htmlFor="msg-kind" className="block text-[11px] font-medium">
                              Rodzaj
                            </label>
                            <select
                              id="msg-kind"
                              value={msgKind}
                              onChange={(e) => setMsgKind(e.target.value as OrchestratorMessageKind)}
                              className="w-full px-2 py-1.5 text-xs rounded bg-slate-50 dark:bg-[#0B0F17] border border-slate-300 dark:border-slate-700"
                            >
                              <option value="directive">Directive</option>
                              <option value="handoff">Handoff</option>
                              <option value="request_access">Request access</option>
                              <option value="blocker">Blocker</option>
                              <option value="status_update">Status update</option>
                            </select>
                          </div>
                        </div>
                        <div className="space-y-1">
                          <label htmlFor="msg-paths" className="block text-[11px] font-medium">
                            Powiązane ścieżki (opcjonalnie)
                          </label>
                          <input
                            id="msg-paths"
                            type="text"
                            value={msgPathsRaw}
                            onChange={(e) => setMsgPathsRaw(e.target.value)}
                            placeholder="np. src/types.ts"
                            className="w-full px-2.5 py-1.5 text-xs font-mono rounded bg-slate-50 dark:bg-[#0B0F17] border border-slate-300 dark:border-slate-700"
                          />
                        </div>
                        <div className="space-y-1">
                          <label htmlFor="msg-content" className="block text-[11px] font-medium">
                            Treść wiadomości
                          </label>
                          <textarea
                            id="msg-content"
                            rows={3}
                            required
                            value={msgContent}
                            onChange={(e) => setMsgContent(e.target.value)}
                            className="w-full px-2.5 py-1.5 text-xs rounded bg-slate-50 dark:bg-[#0B0F17] border border-slate-300 dark:border-slate-700"
                          />
                        </div>
                        <button
                          type="submit"
                          disabled={busyKey === 'post-message'}
                          className="px-3.5 py-1.5 text-xs font-medium rounded bg-blue-600 hover:bg-blue-500 text-white disabled:opacity-50 cursor-pointer"
                        >
                          Wyślij na magistralę
                        </button>
                      </form>

                      <div className="lg:col-span-7 space-y-2.5 max-h-[420px] overflow-y-auto">
                        {selectedProject.messages.map((m) => (
                          <div
                            key={m.id}
                            className={`p-3 rounded-md border text-xs space-y-1.5 ${
                              m.resolved
                                ? 'border-slate-200 dark:border-slate-800 bg-slate-50/50 dark:bg-[#0B0F17]/60'
                                : 'border-amber-300 dark:border-amber-800 bg-amber-50/50 dark:bg-amber-950/20'
                            }`}
                          >
                            <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] font-mono">
                              <span>
                                <strong>{m.fromAgent}</strong> ➔ <strong>{m.toAgent}</strong> [{m.kind}]
                              </span>
                              <span className="text-slate-500">{formatTimestamp(m.ts)}</span>
                            </div>
                            <p className="text-slate-800 dark:text-slate-200">{m.content}</p>
                            {m.relatedPaths.length > 0 && (
                              <p className="text-[11px] font-mono text-slate-500">
                                Ścieżki: {m.relatedPaths.join(', ')}
                              </p>
                            )}
                            {!m.resolved && (
                              <div className="flex flex-wrap items-center gap-2 pt-1">
                                <button
                                  type="button"
                                  disabled={busyKey === `resolve:${m.id}`}
                                  onClick={() => void handleResolveMessage(m.id, false)}
                                  className="px-2.5 py-1 text-[11px] rounded border border-slate-300 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
                                >
                                  Oznacz jako obsłużone
                                </button>
                                {m.kind === 'request_access' && m.relatedPaths.length > 0 && (
                                  <button
                                    type="button"
                                    disabled={busyKey === `resolve:${m.id}`}
                                    onClick={() => void handleResolveMessage(m.id, true)}
                                    className="px-2.5 py-1 text-[11px] font-medium rounded bg-emerald-600 hover:bg-emerald-500 text-white cursor-pointer"
                                  >
                                    Przyznaj dostęp i przenieś własność ścieżek
                                  </button>
                                )}
                              </div>
                            )}
                            {m.resolvedNote && (
                              <p className="text-[11px] text-emerald-700 dark:text-emerald-400">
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
                        <p className="text-xs text-slate-500">
                          Brak zablokowanych prób naruszenia własności ścieżek. Gdy inny agent spróbuje zmodyfikować plik należący do cudzego workstreamu (<code className="font-mono">fs_write / fs_edit / fs_delete</code>), operacja zostanie tu zatrzymana i zalogowana.
                        </p>
                      ) : (
                        selectedProject.leaseViolations.map((col) => (
                          <div
                            key={col.id}
                            className="p-3.5 rounded-md border border-red-200 dark:border-red-900/60 bg-red-50/60 dark:bg-red-950/20 text-xs space-y-1"
                          >
                            <div className="flex flex-wrap items-center justify-between gap-2 font-mono text-[11px]">
                              <span className="font-semibold text-red-700 dark:text-red-300">
                                ZABLOKOWANO: {col.actorAgent} → {col.tool}({col.targetPath})
                              </span>
                              <span className="text-slate-500">{formatTimestamp(col.ts)}</span>
                            </div>
                            <p className="text-slate-700 dark:text-slate-300">{col.resolutionHint}</p>
                            <p className="text-[10px] font-mono text-slate-500">
                              Sesja sprawcy: {col.actorSessionId} · Właściciel blokady: {col.ownerAgentId}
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
