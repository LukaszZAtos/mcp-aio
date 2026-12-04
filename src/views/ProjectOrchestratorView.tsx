import {
  AlertTriangle,
  ArrowRightLeft,
  Check,
  Compass,
  Copy,
  FileCode2,
  FolderLock,
  History,
  Lock,
  MessageSquare,
  Play,
  Plus,
  RefreshCw,
  ShieldAlert,
  ShieldCheck,
  Sparkles,
  Trash2,
  Unlock,
  Users,
} from 'lucide-react'
import { type FormEvent, useCallback, useEffect, useMemo, useState } from 'react'

import { apiRequest, copyTextSafe, formatTimestamp } from '../lib/api'
import type {
  AgentWorkstream,
  DojoRunPrefillDraft,
  NavSection,
  OrchestrationProjectView,
  OrchestratorMessageKind,
  ProjectMissionStatus,
  SharedContractKind,
  SharedContractStatus,
  SkillMeta,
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
        ownedPaths: ['src/server/**', 'server.ts', 'agent-env-mcp-server/src/store/**'],
        readOnlyPaths: ['src/types.ts'],
        allowedToolGroups: ['environment', 'files', 'memory', 'skills', 'orchestrator', 'sqlite', 'sandbox'],
      },
      {
        agentId: 'agent-frontend',
        agentName: 'Inżynier Interfejsu React',
        role: 'Frontend / D3 / Tailwind',
        goal: 'Odczytaj kontrakt API z pamięci orkiestratora i zbuduj widoki w src/views/** oraz definicje w src/types.ts.',
        ownedPaths: ['src/views/**', 'src/components/**', 'src/types.ts'],
        readOnlyPaths: ['server.ts', 'src/server/**'],
        allowedToolGroups: ['environment', 'files', 'memory', 'skills', 'orchestrator', 'browser'],
      },
      {
        agentId: 'agent-qa',
        agentName: 'Inżynier QA & Testów',
        role: 'Testy / Weryfikacja',
        goal: 'Po zakończeniu Backend i UI uruchom weryfikację kontraktów i testy regresyjne w tests/** bez ingerencji w kod produkcyjny.',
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
        ownedPaths: ['server.ts', 'src/server/**'],
        readOnlyPaths: ['src/**', 'agent-env-mcp-server/**'],
        allowedToolGroups: ['environment', 'files', 'memory', 'orchestrator', 'governance'],
      },
      {
        agentId: 'sec-runtime',
        agentName: 'Audytor Sandbox & MCP',
        role: 'Runtime Isolation',
        goal: 'Sprawdź izolację procesów i reguły polityk w agent-env-mcp-server/src/**.',
        ownedPaths: ['agent-env-mcp-server/src/**'],
        readOnlyPaths: ['server.ts', 'tests/**'],
        allowedToolGroups: ['environment', 'files', 'memory', 'orchestrator', 'sandbox', 'governance'],
      },
      {
        agentId: 'sec-tests',
        agentName: 'Autor Testów Penetracyjnych',
        role: 'Security QA',
        goal: 'Napisz testy regresyjne dla wykrytych luk w tests/** po otrzymaniu handoffu.',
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
  const [selectedProjectId, setSelectedProjectId] = useState<string>('')
  const [skills, setSkills] = useState<SkillMeta[]>([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)
  const [notice, setNotice] = useState<string | null>(null)

  const [collabTab, setCollabTab] = useState<'contracts' | 'messages' | 'collisions'>('contracts')
  const [copiedId, setCopiedId] = useState<string | null>(null)
  const [busyKey, setBusyKey] = useState<string | null>(null)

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
      const [projRes, skillRes] = await Promise.all([
        apiRequest<{ projects: OrchestrationProjectView[] }>('/api/orchestrator/projects'),
        apiRequest<{ skills: SkillMeta[] }>('/api/skills').catch(() => ({ skills: [] })),
      ])
      setProjects(projRes.projects)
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

  useEffect(() => {
    if (selectedProject && !ctrOwner && selectedProject.workstreams.length > 0) {
      setCtrOwner(selectedProject.workstreams[0]!.agentId)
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

  async function handlePatchProject(patch: { status?: ProjectMissionStatus; autoEnforceLeases?: boolean }) {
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
                      active ? 'bg-blue-600/10 border-l-2 border-l-blue-500' : 'hover:bg-slate-50 dark:hover:bg-slate-800/50'
                    }`}
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-xs font-semibold truncate">{p.name}</span>
                      <span className="text-[10px] font-mono text-slate-500">{MISSION_STATUS_LABEL[p.status]}</span>
                    </div>
                    <p className="text-[11px] text-slate-500 dark:text-slate-400 line-clamp-2">{p.goal}</p>
                    <div className="flex flex-wrap items-center gap-2 pt-1 text-[10px] font-mono text-slate-500">
                      <span>{p.workstreams.length} agentów</span>
                      <span>· {p.contracts.length} kontraktów</span>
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
                  {selectedProject.workstreams.map((ws) => (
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
                            </div>
                            <p className="text-[11px] text-slate-500 dark:text-slate-400">{ws.role}</p>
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
                  ))}
                </div>
              </section>

              {/* Collaboration Hub: Contracts, Handoff Bus, Blocked Collisions */}
              <section className="bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800 rounded-lg overflow-hidden">
                <div className="px-5 pt-3 border-b border-slate-200 dark:border-slate-800 flex flex-wrap gap-2">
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
