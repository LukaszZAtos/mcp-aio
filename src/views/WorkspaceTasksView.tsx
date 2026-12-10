import {
  Check,
  CheckCircle2,
  Copy,
  Download,
  FileText,
  Folder,
  Globe,
  ListTodo,
  Lock,
  Plus,
  RefreshCw,
  RotateCcw,
  Search,
  ShieldAlert,
  ShieldCheck,
  Sparkles,
  Target,
  Trash2,
} from 'lucide-react'
import { type FormEvent, useCallback, useEffect, useMemo, useState } from 'react'

import { EphemeralMemorySweeperPanel } from '../components/EphemeralMemorySweeperPanel'
import { apiRequest, copyTextSafe, formatTimestamp } from '../lib/api'
import type {
  AutoSnapshotMilestone,
  GoalCriterionKind,
  GoalPriority,
  GoalRecord,
  GoalResumeBrief,
  GoalStatus,
  HandoverRecord,
  NavSection,
  SnapshotAutoConfig,
  SnapshotVerificationResult,
  SnapshotWorkspaceDiff,
  SourceRecordView,
  TaskRecord,
  TaskStatus,
  WorkspaceSnapshotDetailResponse,
  WorkspaceSnapshotSummary,
  WorkspaceWalkEntry,
} from '../types'

interface WorkspaceTasksViewProps {
  initialSnapshotId?: string | null
  refreshSignal: number
  onNavigate: (section: NavSection, entityId?: string) => void
}

interface CatalogBrowseItem {
  name: string
  description: string
  path: string
  url: string | null
  provenance: string
}

const STATUS_LABEL: Record<TaskStatus, string> = {
  todo: 'Do zrobienia',
  doing: 'W trakcie',
  done: 'Ukończone',
  dropped: 'Porzucone',
}

const MILESTONE_LABELS: Record<AutoSnapshotMilestone, string> = {
  dojo_run_succeeded: 'Zakończenie przebiegu Dojo (succeeded)',
  eval_suite_passed: 'Zaliczenie zestawu ewaluacyjnego (PASS)',
  skill_evolved: 'Ewolucja skilla (Refleksja / Profiler)',
  collab_resolved: 'Wspólna synteza Współpracy Agentów',
  manual_checkpoint: 'Ręczny punkt kontrolny operatora',
  pre_restore_safety: 'Kopia bezpieczeństwa przed przywróceniem',
}

const CONFIGURABLE_MILESTONES: AutoSnapshotMilestone[] = [
  'dojo_run_succeeded',
  'eval_suite_passed',
  'skill_evolved',
  'collab_resolved',
]

const GOAL_STATUS_LABEL: Record<GoalStatus, string> = {
  active: 'AKTYWNY',
  achieved: 'OSIĄGNIĘTY',
  blocked: 'ZABLOKOWANY',
  paused: 'WSTRZYMANY',
  archived: 'ZARCHIWIZOWANY',
}

const GOAL_PRIORITY_LABEL: Record<GoalPriority, string> = {
  critical: 'Krytyczny',
  high: 'Wysoki',
  medium: 'Średni',
  low: 'Niski',
}

const CRITERION_KIND_LABEL: Record<GoalCriterionKind, string> = {
  file_exists: 'Plik w workspace',
  memory_key: 'Klucz pamięci',
  skill_exists: 'Skill w bibliotece',
  task_done: 'Zadanie ukończone',
  eval_passed: 'Eval zaliczony',
  manual: 'Ręczne',
}

export function WorkspaceTasksView({ initialSnapshotId, refreshSignal, onNavigate }: WorkspaceTasksViewProps) {
  const [tab, setTab] = useState<'goals' | 'tasks' | 'snapshots' | 'files' | 'sources' | 'sweeper'>(
    initialSnapshotId ? 'snapshots' : 'goals',
  )

  // Verifiable Goals state
  const [goals, setGoals] = useState<GoalRecord[]>([])
  const [selectedGoalId, setSelectedGoalId] = useState<string | null>(null)
  const [goalTitle, setGoalTitle] = useState('')
  const [goalObjective, setGoalObjective] = useState('')
  const [goalPriority, setGoalPriority] = useState<GoalPriority>('high')
  const [goalCreateTasks, setGoalCreateTasks] = useState(false)
  const [draftCriteria, setDraftCriteria] = useState<
    Array<{ title: string; kind: GoalCriterionKind; target: string; expectedText: string }>
  >([{ title: '', kind: 'file_exists', target: '', expectedText: '' }])
  const [goalBusy, setGoalBusy] = useState<string | null>(null)
  const [copiedGoalBriefId, setCopiedGoalBriefId] = useState<string | null>(null)
  const [checkpointKind, setCheckpointKind] = useState<'progress' | 'decision' | 'blocker'>('progress')
  const [checkpointSummary, setCheckpointSummary] = useState('')
  const [checkpointNextStep, setCheckpointNextStep] = useState('')

  // Tasks & Handovers state
  const [tasks, setTasks] = useState<TaskRecord[]>([])
  const [handovers, setHandovers] = useState<HandoverRecord[]>([])
  const [taskTitle, setTaskTitle] = useState('')
  const [taskNote, setTaskNote] = useState('')
  const [taskStatusFilter, setTaskStatusFilter] = useState<'all' | TaskStatus>('all')
  const [addingTask, setAddingTask] = useState(false)

  // Cryptographic Auto-Snapshots state
  const [snapshots, setSnapshots] = useState<WorkspaceSnapshotSummary[]>([])
  const [snapshotConfig, setSnapshotConfig] = useState<SnapshotAutoConfig | null>(null)
  const [signingKeyInfo, setSigningKeyInfo] = useState<{
    keyId: string
    publicKeyFingerprint: string
    publicKeyPem: string
  } | null>(null)
  const [selectedSnapshotId, setSelectedSnapshotId] = useState<string | null>(initialSnapshotId ?? null)
  const [snapshotDetail, setSnapshotDetail] = useState<WorkspaceSnapshotDetailResponse | null>(null)
  const [manualLabel, setManualLabel] = useState('Punkt kontrolny przed eksperymentem w Dojo')
  const [creatingSnapshot, setCreatingSnapshot] = useState(false)
  const [verifyingSnapshot, setVerifyingSnapshot] = useState(false)
  const [restoringSnapshot, setRestoringSnapshot] = useState(false)
  const [savingSnapConfig, setSavingSnapConfig] = useState(false)

  // Workspace Files state
  const [workspaceRoot, setWorkspaceRoot] = useState('')
  const [files, setFiles] = useState<WorkspaceWalkEntry[]>([])
  const [fileFilter, setFileFilter] = useState('')
  const [selectedFilePath, setSelectedFilePath] = useState<string | null>(null)
  const [filePreview, setFilePreview] = useState<{
    path: string
    content: string
    truncated: boolean
    totalChars: number
  } | null>(null)
  const [loadingFile, setLoadingFile] = useState(false)

  // Sources catalog state
  const [sources, setSources] = useState<SourceRecordView[]>([])
  const [selectedSourceId, setSelectedSourceId] = useState<string | null>(null)
  const [catalogQuery, setCatalogQuery] = useState('')
  const [catalogSkills, setCatalogSkills] = useState<CatalogBrowseItem[]>([])
  const [browsingSource, setBrowsingSource] = useState(false)
  const [importingName, setImportingName] = useState<string | null>(null)

  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)
  const [feedback, setFeedback] = useState<string | null>(null)

  useEffect(() => {
    if (initialSnapshotId) {
      setTab('snapshots')
      setSelectedSnapshotId(initialSnapshotId)
    }
  }, [initialSnapshotId])

  const loadAll = useCallback(async () => {
    try {
      const [gRes, tRes, fRes, sRes, snapRes] = await Promise.all([
        apiRequest<{ items: GoalRecord[] }>('/api/goals'),
        apiRequest<{ items: TaskRecord[]; handovers: HandoverRecord[] }>('/api/tasks'),
        apiRequest<{ root: string; entries: WorkspaceWalkEntry[] }>('/api/workspace/files'),
        apiRequest<{ sources: SourceRecordView[] }>('/api/sources'),
        apiRequest<{
          config: SnapshotAutoConfig
          keyInfo: { keyId: string; publicKeyFingerprint: string; publicKeyPem: string }
          snapshots: WorkspaceSnapshotSummary[]
        }>('/api/snapshots'),
      ])
      setGoals(gRes.items)
      setSelectedGoalId((prev) => (prev && gRes.items.some((g) => g.id === prev) ? prev : gRes.items[0]?.id ?? null))
      setTasks(tRes.items)
      setHandovers(tRes.handovers)
      setWorkspaceRoot(fRes.root)
      setFiles(fRes.entries)
      setSources(sRes.sources)
      setSnapshots(snapRes.snapshots)
      setSnapshotConfig(snapRes.config)
      setSigningKeyInfo(snapRes.keyInfo)
      setSelectedSourceId((prev) => prev ?? sRes.sources[0]?.id ?? null)
      setSelectedSnapshotId((prev) => prev ?? snapRes.snapshots[0]?.id ?? null)
      setError(null)
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Nie udało się pobrać danych przestrzeni roboczej.')
    } finally {
      setLoading(false)
    }
  }, [])

  useEffect(() => {
    void loadAll()
  }, [loadAll, refreshSignal])

  const loadSnapshotDetail = useCallback(async (snapId: string) => {
    try {
      const detail = await apiRequest<WorkspaceSnapshotDetailResponse>(
        `/api/snapshots/${encodeURIComponent(snapId)}`,
      )
      setSnapshotDetail(detail)
    } catch {
      setSnapshotDetail(null)
    }
  }, [])

  useEffect(() => {
    if (!selectedSnapshotId) {
      setSnapshotDetail(null)
      return
    }
    void loadSnapshotDetail(selectedSnapshotId)
  }, [selectedSnapshotId, refreshSignal, loadSnapshotDetail])

  async function handleAddTask(e: FormEvent) {
    e.preventDefault()
    if (!taskTitle.trim()) return
    setAddingTask(true)
    setError(null)
    setFeedback(null)
    try {
      await apiRequest('/api/tasks', {
        method: 'POST',
        body: {
          title: taskTitle.trim(),
          note: taskNote.trim() || undefined,
          status: 'todo',
        },
      })
      setTaskTitle('')
      setTaskNote('')
      await loadAll()
      setFeedback('Dodano zadanie do współdzielonego planu.')
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Nie udało się dodać zadania.')
    } finally {
      setAddingTask(false)
    }
  }

  async function handleTaskStatus(id: string, status: TaskStatus) {
    setError(null)
    try {
      await apiRequest(`/api/tasks/${encodeURIComponent(id)}`, {
        method: 'PATCH',
        body: { status },
      })
      await loadAll()
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Nie udało się zaktualizować statusu zadania.')
    }
  }

  async function handleTaskDelete(id: string) {
    setError(null)
    try {
      await apiRequest(`/api/tasks/${encodeURIComponent(id)}`, { method: 'DELETE' })
      await loadAll()
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Nie udało się usunąć zadania.')
    }
  }

  async function openWorkspaceFile(relPath: string) {
    setSelectedFilePath(relPath)
    setLoadingFile(true)
    setError(null)
    try {
      const res = await apiRequest<{ path: string; content: string; truncated: boolean; totalChars: number }>(
        `/api/workspace/file?path=${encodeURIComponent(relPath)}`,
      )
      setFilePreview(res)
    } catch (err) {
      setFilePreview(null)
      setError(err instanceof Error ? err.message : 'Nie udało się odczytać pliku.')
    } finally {
      setLoadingFile(false)
    }
  }

  async function handleBrowseSource(e?: FormEvent, refresh = false) {
    if (e) e.preventDefault()
    if (!selectedSourceId) return
    setBrowsingSource(true)
    setError(null)
    setFeedback(null)
    try {
      const res = await apiRequest<{ skills: CatalogBrowseItem[] }>(
        `/api/sources/${encodeURIComponent(selectedSourceId)}/browse`,
        {
          method: 'POST',
          body: { query: catalogQuery.trim(), refresh },
        },
      )
      setCatalogSkills(res.skills)
      setFeedback(`Znaleziono ${res.skills.length} pozycji w źródle ${selectedSourceId}.`)
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Nie udało się pobrać katalogu źródła.')
    } finally {
      setBrowsingSource(false)
    }
  }

  async function handleImportSkill(name: string) {
    if (!selectedSourceId) return
    setImportingName(name)
    setError(null)
    setFeedback(null)
    try {
      await apiRequest(`/api/sources/${encodeURIComponent(selectedSourceId)}/import`, {
        method: 'POST',
        body: { name, overwrite: true },
      })
      setFeedback(`Zaimportowano skill "${name}" do lokalnej biblioteki z pełną proweniencją.`)
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Nie udało się zaimportować skilla.')
    } finally {
      setImportingName(null)
    }
  }

  async function handleCreateManualSnapshot(e: FormEvent) {
    e.preventDefault()
    if (!manualLabel.trim()) return
    setCreatingSnapshot(true)
    setError(null)
    setFeedback(null)
    try {
      const res = await apiRequest<{ created: boolean; snapshot: WorkspaceSnapshotSummary }>('/api/snapshots', {
        method: 'POST',
        body: { label: manualLabel.trim() },
      })
      await loadAll()
      setSelectedSnapshotId(res.snapshot.id)
      await loadSnapshotDetail(res.snapshot.id)
      setFeedback(`Utworzono i podpisano Ed25519 punkt kontrolny ${res.snapshot.id}.`)
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Nie udało się utworzyć punktu kontrolnego.')
    } finally {
      setCreatingSnapshot(false)
    }
  }

  async function handleVerifySelectedSnapshot(snapId: string) {
    setVerifyingSnapshot(true)
    setError(null)
    setFeedback(null)
    try {
      const res = await apiRequest<{ verification: SnapshotVerificationResult; diff: SnapshotWorkspaceDiff }>(
        `/api/snapshots/${encodeURIComponent(snapId)}/verify`,
        { method: 'POST' },
      )
      setSnapshotDetail((prev) =>
        prev && prev.snapshot.id === snapId ? { ...prev, verification: res.verification, diff: res.diff } : prev,
      )
      setFeedback(
        res.verification.valid
          ? `Zweryfikowano podpis Ed25519 punktu ${snapId} — integralność potwierdzona.`
          : `Weryfikacja ${snapId} wykryła naruszenie integralności!`,
      )
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Nie udało się zweryfikować podpisu snapshotu.')
    } finally {
      setVerifyingSnapshot(false)
    }
  }

  async function handleRestoreSnapshot(snapId: string) {
    setRestoringSnapshot(true)
    setError(null)
    setFeedback(null)
    try {
      const res = await apiRequest<{
        restoredSnapshot: WorkspaceSnapshotSummary
        safetyBackupSnapshot: WorkspaceSnapshotSummary
      }>(`/api/snapshots/${encodeURIComponent(snapId)}/restore`, { method: 'POST' })
      await loadAll()
      await loadSnapshotDetail(snapId)
      setFeedback(
        `Przywrócono graf pamięci i skille z punktu ${res.restoredSnapshot.id} (utworzono kopię bezpieczeństwa ${res.safetyBackupSnapshot.id}).`,
      )
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Nie udało się przywrócić punktu kontrolnego.')
    } finally {
      setRestoringSnapshot(false)
    }
  }

  async function handleUpdateSnapshotConfig(patch: Partial<SnapshotAutoConfig>) {
    if (!snapshotConfig) return
    setSavingSnapConfig(true)
    setError(null)
    try {
      const res = await apiRequest<{ config: SnapshotAutoConfig }>('/api/snapshots/config', {
        method: 'PUT',
        body: {
          enabled: patch.enabled ?? snapshotConfig.enabled,
          triggers: patch.triggers ?? snapshotConfig.triggers,
          dedupeIdenticalState: patch.dedupeIdenticalState ?? snapshotConfig.dedupeIdenticalState,
          maxRetained: patch.maxRetained ?? snapshotConfig.maxRetained,
        },
      })
      setSnapshotConfig(res.config)
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Nie udało się zapisać ustawień Auto-Snapshot.')
    } finally {
      setSavingSnapConfig(false)
    }
  }

  async function handleDeleteSnapshot(snapId: string) {
    setError(null)
    try {
      await apiRequest(`/api/snapshots/${encodeURIComponent(snapId)}`, { method: 'DELETE' })
      if (selectedSnapshotId === snapId) setSelectedSnapshotId(null)
      await loadAll()
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Nie udało się usunąć punktu kontrolnego.')
    }
  }

  async function handleCreateGoal(e: FormEvent) {
    e.preventDefault()
    if (!goalTitle.trim() || !goalObjective.trim()) return
    setGoalBusy('create')
    setError(null)
    setFeedback(null)
    try {
      const cleanedCriteria = draftCriteria
        .filter((c) => c.title.trim())
        .map((c) => ({
          title: c.title.trim(),
          kind: c.kind,
          target: c.target.trim() || null,
          expectedText: c.expectedText.trim() || null,
        }))
      const res = await apiRequest<{ goal: GoalRecord }>('/api/goals', {
        method: 'POST',
        body: {
          title: goalTitle.trim(),
          objective: goalObjective.trim(),
          priority: goalPriority,
          criteria: cleanedCriteria,
          createTasksFromCriteria: goalCreateTasks,
        },
      })
      setGoalTitle('')
      setGoalObjective('')
      setDraftCriteria([{ title: '', kind: 'file_exists', target: '', expectedText: '' }])
      setGoalCreateTasks(false)
      setSelectedGoalId(res.goal.id)
      await loadAll()
      setFeedback(`Utworzono cel "${res.goal.title}" (${res.goal.criteria.length} kryteriów).`)
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Nie udało się utworzyć celu.')
    } finally {
      setGoalBusy(null)
    }
  }

  async function handleVerifyGoal(id: string) {
    setGoalBusy(id)
    setError(null)
    setFeedback(null)
    try {
      const res = await apiRequest<{
        goal: GoalRecord
        passedCount: number
        totalCount: number
        progressPct: number
        newlyAchieved: boolean
      }>(`/api/goals/${encodeURIComponent(id)}/verify`, { method: 'POST' })
      await loadAll()
      setFeedback(
        res.newlyAchieved
          ? `Cel "${res.goal.title}" OSIĄGNIĘTY (${res.passedCount}/${res.totalCount} kryteriów zaliczonych).`
          : `Zweryfikowano "${res.goal.title}": ${res.passedCount}/${res.totalCount} kryteriów (${res.progressPct}%).`,
      )
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Nie udało się zweryfikować celu.')
    } finally {
      setGoalBusy(null)
    }
  }

  async function handleCopyGoalBrief(id: string) {
    setGoalBusy(`brief:${id}`)
    setError(null)
    try {
      const brief = await apiRequest<GoalResumeBrief>(`/api/goals/${encodeURIComponent(id)}/brief`)
      const ok = await copyTextSafe(brief.renderedMarkdown)
      if (ok) {
        setCopiedGoalBriefId(id)
        setTimeout(() => setCopiedGoalBriefId((prev) => (prev === id ? null : prev)), 2500)
        setFeedback('Skopiowano aktualny, zweryfikowany Brief MCP celu do schowka (gotowy do wklejenia w Cursor / Claude Code).')
      }
      await loadAll()
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Nie udało się wygenerować briefu celu.')
    } finally {
      setGoalBusy(null)
    }
  }

  async function handleToggleManualCriterion(goal: GoalRecord, criterionId: string, currentStatus: string) {
    setGoalBusy(goal.id)
    setError(null)
    try {
      const nextStatus = currentStatus === 'passed' ? 'pending' : 'passed'
      await apiRequest(`/api/goals/${encodeURIComponent(goal.id)}`, {
        method: 'PATCH',
        body: {
          updateCriterion: {
            criterionId,
            status: nextStatus,
            evidence: nextStatus === 'passed' ? 'Zatwierdzone ręcznie przez operatora.' : null,
          },
        },
      })
      await loadAll()
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Nie udało się zaktualizować kryterium.')
    } finally {
      setGoalBusy(null)
    }
  }

  async function handleGoalStatusChange(id: string, status: GoalStatus) {
    setGoalBusy(id)
    setError(null)
    try {
      await apiRequest(`/api/goals/${encodeURIComponent(id)}`, {
        method: 'PATCH',
        body: { status },
      })
      await loadAll()
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Nie udało się zmienić statusu celu.')
    } finally {
      setGoalBusy(null)
    }
  }

  async function handleAddGoalCheckpoint(e: FormEvent, goalId: string) {
    e.preventDefault()
    if (!checkpointSummary.trim()) return
    setGoalBusy(`chk:${goalId}`)
    setError(null)
    try {
      await apiRequest(`/api/goals/${encodeURIComponent(goalId)}/checkpoints`, {
        method: 'POST',
        body: {
          kind: checkpointKind,
          summary: checkpointSummary.trim(),
          nextStep: checkpointNextStep.trim() || null,
        },
      })
      setCheckpointSummary('')
      setCheckpointNextStep('')
      await loadAll()
      setFeedback('Zapisano wpis w dzienniku postępów i decyzji celu.')
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Nie udało się zapisać wpisu postępu.')
    } finally {
      setGoalBusy(null)
    }
  }

  async function handleDeleteGoal(id: string) {
    setGoalBusy(id)
    setError(null)
    try {
      await apiRequest(`/api/goals/${encodeURIComponent(id)}`, { method: 'DELETE' })
      if (selectedGoalId === id) setSelectedGoalId(null)
      await loadAll()
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Nie udało się usunąć celu.')
    } finally {
      setGoalBusy(null)
    }
  }

  const selectedGoal = goals.find((g) => g.id === selectedGoalId) ?? null

  const filteredTasks = useMemo(
    () => tasks.filter((t) => (taskStatusFilter === 'all' ? true : t.status === taskStatusFilter)),
    [tasks, taskStatusFilter],
  )

  const filteredFiles = useMemo(() => {
    const q = fileFilter.trim().toLowerCase()
    if (!q) return files
    return files.filter((f) => f.path.toLowerCase().includes(q))
  }, [files, fileFilter])

  const selectedSource = sources.find((s) => s.id === selectedSourceId) ?? null

  return (
    <div className="space-y-5">
      {/* Sub-navigation tabs */}
      <div className="flex flex-wrap items-center justify-between gap-4 border-b border-slate-200 dark:border-slate-800 pb-3">
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => setTab('goals')}
            className={`inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-md whitespace-nowrap cursor-pointer ${
              tab === 'goals'
                ? 'bg-blue-600 text-white'
                : 'bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800 text-slate-700 dark:text-slate-300'
            }`}
          >
            <Target className="w-3.5 h-3.5" /> Cele i Weryfikacja ({goals.length})
          </button>
          <button
            type="button"
            onClick={() => setTab('tasks')}
            className={`inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-md whitespace-nowrap cursor-pointer ${
              tab === 'tasks'
                ? 'bg-blue-600 text-white'
                : 'bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800 text-slate-700 dark:text-slate-300'
            }`}
          >
            <ListTodo className="w-3.5 h-3.5" /> Zadania i Przekazania ({tasks.length})
          </button>
          <button
            type="button"
            onClick={() => setTab('snapshots')}
            className={`inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-md whitespace-nowrap cursor-pointer ${
              tab === 'snapshots'
                ? 'bg-blue-600 text-white'
                : 'bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800 text-slate-700 dark:text-slate-300'
            }`}
          >
            <Lock className="w-3.5 h-3.5" /> Auto-Snapshoty Ed25519 ({snapshots.length})
          </button>
          <button
            type="button"
            onClick={() => setTab('files')}
            className={`inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-md whitespace-nowrap cursor-pointer ${
              tab === 'files'
                ? 'bg-blue-600 text-white'
                : 'bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800 text-slate-700 dark:text-slate-300'
            }`}
          >
            <FileText className="w-3.5 h-3.5" /> Pliki Robocze ({files.length})
          </button>
          <button
            type="button"
            onClick={() => setTab('sources')}
            className={`inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-md whitespace-nowrap cursor-pointer ${
              tab === 'sources'
                ? 'bg-blue-600 text-white'
                : 'bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800 text-slate-700 dark:text-slate-300'
            }`}
          >
            <Globe className="w-3.5 h-3.5" /> Katalogi Skilli ({sources.length})
          </button>
          <button
            type="button"
            onClick={() => setTab('sweeper')}
            className={`inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-md whitespace-nowrap cursor-pointer ${
              tab === 'sweeper'
                ? 'bg-sky-600 text-white'
                : 'bg-white dark:bg-[#111827] border border-sky-500/40 text-sky-600 dark:text-sky-300'
            }`}
          >
            <Sparkles className="w-3.5 h-3.5" /> Ephemeral Memory Sweeper (Idle Archiver)
          </button>
        </div>

        <button
          type="button"
          onClick={() => void loadAll()}
          className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-md border border-slate-300 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800 whitespace-nowrap shrink-0 cursor-pointer"
        >
          <RefreshCw className="w-3.5 h-3.5" /> Odśwież
        </button>
      </div>

      {error && (
        <div role="alert" className="p-3 rounded-md bg-red-50 dark:bg-red-950/40 border border-red-300 dark:border-red-900 text-xs text-red-700 dark:text-red-300">
          {error}
        </div>
      )}
      {feedback && (
        <div className="p-3 rounded-md bg-emerald-50 dark:bg-emerald-950/30 border border-emerald-300 dark:border-emerald-900 text-xs text-emerald-700 dark:text-emerald-300">
          {feedback}
        </div>
      )}

      {loading && tasks.length === 0 && files.length === 0 ? (
        <div className="h-48 rounded-lg bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800 animate-pulse" />
      ) : null}

      {/* TAB 0: Verifiable Goals & Execution Briefs */}
      {tab === 'goals' && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
          {/* Left: Goal List + Create Goal Form */}
          <div className="lg:col-span-5 space-y-5">
            <section className="bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800 rounded-lg overflow-hidden">
              <div className="px-4 py-3 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between gap-2">
                <div>
                  <h3 className="text-sm font-semibold">Zdefiniowane cele ({goals.length})</h3>
                  <p className="text-[11px] text-slate-500 dark:text-slate-400">
                    Zasób MCP: <span className="font-mono">agentenv://goals</span> · Prompt:{' '}
                    <span className="font-mono">goal_execution_brief</span>
                  </p>
                </div>
              </div>
              {goals.length === 0 ? (
                <div className="p-4 text-xs text-slate-500 dark:text-slate-400">
                  Brak zdefiniowanych celów. Utwórz poniżej cel z mierzalnymi kryteriami akceptacji (pliki, pamięć, skille, zadania, evale), aby agenci MCP mogli automatycznie weryfikować postęp.
                </div>
              ) : (
                <div className="divide-y divide-slate-200 dark:divide-slate-800">
                  {goals.map((g) => {
                    const passed = g.criteria.filter((c) => c.status === 'passed').length
                    return (
                      <div
                        key={g.id}
                        onClick={() => setSelectedGoalId(g.id)}
                        className={`px-4 py-3 cursor-pointer transition-colors space-y-1.5 ${
                          selectedGoalId === g.id
                            ? 'bg-blue-50/70 dark:bg-blue-950/30'
                            : 'hover:bg-slate-50 dark:hover:bg-slate-800/40'
                        }`}
                      >
                        <div className="flex items-center justify-between gap-2">
                          <span className="text-xs font-semibold truncate">{g.title}</span>
                          <span
                            className={`text-[11px] font-mono shrink-0 ${
                              g.status === 'achieved'
                                ? 'text-emerald-600 dark:text-emerald-400 font-semibold'
                                : g.status === 'blocked'
                                  ? 'text-red-600 dark:text-red-400 font-semibold'
                                  : 'text-blue-600 dark:text-blue-400'
                            }`}
                          >
                            {GOAL_STATUS_LABEL[g.status]}
                          </span>
                        </div>
                        <div className="flex items-center justify-between gap-2 text-[11px] text-slate-500 dark:text-slate-400 font-mono tabular-nums">
                          <span>
                            {GOAL_PRIORITY_LABEL[g.priority]} · {passed}/{g.criteria.length} kryt.
                          </span>
                          <span>{g.progressPct}%</span>
                        </div>
                        <div className="h-1.5 w-full rounded-sm bg-slate-200 dark:bg-slate-800 overflow-hidden">
                          <div
                            className={`h-full transition-all ${
                              g.status === 'achieved'
                                ? 'bg-emerald-500'
                                : g.status === 'blocked'
                                  ? 'bg-red-500'
                                  : 'bg-blue-500'
                            }`}
                            style={{ width: `${g.progressPct}%` }}
                          />
                        </div>
                        {g.nextAction && (
                          <p className="text-[11px] text-slate-600 dark:text-slate-400 truncate">
                            Następny krok: {g.nextAction}
                          </p>
                        )}
                      </div>
                    )
                  })}
                </div>
              )}
            </section>

            {/* Create Goal Form */}
            <form
              onSubmit={(e) => void handleCreateGoal(e)}
              className="bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800 rounded-lg p-4 space-y-3"
            >
              <h3 className="text-sm font-semibold">Nowy cel z weryfikacją kryteriów</h3>
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
                <div className="sm:col-span-2">
                  <label htmlFor="goal-title" className="block text-xs text-slate-600 dark:text-slate-300 mb-1">
                    Nazwa celu
                  </label>
                  <input
                    id="goal-title"
                    required
                    value={goalTitle}
                    onChange={(e) => setGoalTitle(e.target.value)}
                    placeholder="np. Wdrożyć moduł płatności i przejść eval"
                    className="w-full px-3 py-1.5 text-xs rounded-md bg-slate-50 dark:bg-[#0B0F17] border border-slate-300 dark:border-slate-700"
                  />
                </div>
                <div>
                  <label htmlFor="goal-priority" className="block text-xs text-slate-600 dark:text-slate-300 mb-1">
                    Priorytet
                  </label>
                  <select
                    id="goal-priority"
                    value={goalPriority}
                    onChange={(e) => setGoalPriority(e.target.value as GoalPriority)}
                    className="w-full px-2.5 py-1.5 text-xs rounded-md bg-slate-50 dark:bg-[#0B0F17] border border-slate-300 dark:border-slate-700"
                  >
                    <option value="critical">Krytyczny</option>
                    <option value="high">Wysoki</option>
                    <option value="medium">Średni</option>
                    <option value="low">Niski</option>
                  </select>
                </div>
              </div>

              <div>
                <label htmlFor="goal-objective" className="block text-xs text-slate-600 dark:text-slate-300 mb-1">
                  Opis celu (co ma zostać osiągnięte)
                </label>
                <textarea
                  id="goal-objective"
                  required
                  rows={2}
                  value={goalObjective}
                  onChange={(e) => setGoalObjective(e.target.value)}
                  placeholder="Konkretny rezultat biznesowy lub techniczny dla agentów MCP…"
                  className="w-full px-3 py-1.5 text-xs rounded-md bg-slate-50 dark:bg-[#0B0F17] border border-slate-300 dark:border-slate-700"
                />
              </div>

              <div className="space-y-2 pt-1 border-t border-slate-200 dark:border-slate-800">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-xs font-medium text-slate-700 dark:text-slate-300">
                    Kryteria weryfikacji ({draftCriteria.length})
                  </span>
                  <button
                    type="button"
                    onClick={() =>
                      setDraftCriteria((prev) => [
                        ...prev,
                        { title: '', kind: 'memory_key', target: '', expectedText: '' },
                      ])
                    }
                    className="text-xs text-blue-600 dark:text-blue-400 hover:underline cursor-pointer"
                  >
                    + Dodaj kryterium
                  </button>
                </div>
                {draftCriteria.map((crit, idx) => (
                  <div
                    key={idx}
                    className="p-2.5 rounded-md bg-slate-50 dark:bg-[#0B0F17] border border-slate-200 dark:border-slate-800 space-y-2"
                  >
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                      <input
                        value={crit.title}
                        onChange={(e) =>
                          setDraftCriteria((prev) =>
                            prev.map((item, i) => (i === idx ? { ...item, title: e.target.value } : item)),
                          )
                        }
                        placeholder="Opis kryterium (np. Zapisano architekturę)"
                        className="px-2.5 py-1.5 text-xs rounded-md bg-white dark:bg-[#111827] border border-slate-300 dark:border-slate-700"
                      />
                      <select
                        value={crit.kind}
                        onChange={(e) =>
                          setDraftCriteria((prev) =>
                            prev.map((item, i) =>
                              i === idx ? { ...item, kind: e.target.value as GoalCriterionKind } : item,
                            ),
                          )
                        }
                        className="px-2.5 py-1.5 text-xs rounded-md bg-white dark:bg-[#111827] border border-slate-300 dark:border-slate-700"
                      >
                        <option value="file_exists">Plik istnieje (file_exists)</option>
                        <option value="memory_key">Klucz pamięci (memory_key)</option>
                        <option value="skill_exists">Skill istnieje (skill_exists)</option>
                        <option value="task_done">Zadanie done (task_done)</option>
                        <option value="eval_passed">Eval zaliczony (eval_passed)</option>
                        <option value="manual">Kryterium ręczne (manual)</option>
                      </select>
                    </div>
                    {crit.kind !== 'manual' && (
                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                        <input
                          value={crit.target}
                          onChange={(e) =>
                            setDraftCriteria((prev) =>
                              prev.map((item, i) => (i === idx ? { ...item, target: e.target.value } : item)),
                            )
                          }
                          placeholder={
                            crit.kind === 'file_exists'
                              ? 'Ścieżka pliku (np. src/auth.ts)'
                              : crit.kind === 'memory_key'
                                ? 'Klucz pamięci (np. plan/auth)'
                                : crit.kind === 'skill_exists'
                                  ? 'Slug skilla'
                                  : 'ID zadania lub zestawu eval'
                          }
                          className="px-2.5 py-1.5 text-xs font-mono rounded-md bg-white dark:bg-[#111827] border border-slate-300 dark:border-slate-700"
                        />
                        {(crit.kind === 'file_exists' || crit.kind === 'memory_key' || crit.kind === 'skill_exists') && (
                          <input
                            value={crit.expectedText}
                            onChange={(e) =>
                              setDraftCriteria((prev) =>
                                prev.map((item, i) => (i === idx ? { ...item, expectedText: e.target.value } : item)),
                              )
                            }
                            placeholder="Opcjonalny oczekiwany tekst…"
                            className="px-2.5 py-1.5 text-xs font-mono rounded-md bg-white dark:bg-[#111827] border border-slate-300 dark:border-slate-700"
                          />
                        )}
                      </div>
                    )}
                  </div>
                ))}
              </div>

              <label className="inline-flex items-center gap-2 text-xs text-slate-600 dark:text-slate-300 cursor-pointer">
                <input
                  type="checkbox"
                  checked={goalCreateTasks}
                  onChange={(e) => setGoalCreateTasks(e.target.checked)}
                />
                <span>Automatycznie utwórz powiązane zadania z kryteriów</span>
              </label>

              <div className="flex justify-end">
                <button
                  type="submit"
                  disabled={goalBusy === 'create'}
                  className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-medium rounded-md bg-blue-600 hover:bg-blue-500 text-white disabled:opacity-50 whitespace-nowrap shrink-0 cursor-pointer"
                >
                  <Plus className="w-3.5 h-3.5" />
                  <span>{goalBusy === 'create' ? 'Zapisywanie…' : 'Utwórz cel'}</span>
                </button>
              </div>
            </form>
          </div>

          {/* Right: Selected Goal Workbench */}
          <section className="lg:col-span-7 bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800 rounded-lg p-5 space-y-5">
            {!selectedGoal ? (
              <div className="text-xs text-slate-500 dark:text-slate-400 flex items-center gap-2">
                <Target className="w-4 h-4 shrink-0" />
                <span>Wybierz cel z listy po lewej lub zdefiniuj nowy, aby weryfikować kryteria i kopiować Brief MCP dla agentów.</span>
              </div>
            ) : (
              <>
                <div className="pb-4 border-b border-slate-200 dark:border-slate-800 space-y-3">
                  <div className="flex flex-wrap items-start justify-between gap-3">
                    <div className="space-y-1">
                      <h3 className="text-base font-semibold">{selectedGoal.title}</h3>
                      <p className="text-xs text-slate-600 dark:text-slate-300">{selectedGoal.objective}</p>
                      <p className="text-[11px] font-mono tabular-nums text-slate-500 dark:text-slate-400">
                        ID: {selectedGoal.id} · Priorytet: {GOAL_PRIORITY_LABEL[selectedGoal.priority]} · Postęp:{' '}
                        {selectedGoal.progressPct}% · URI: agentenv://goals/{selectedGoal.id}
                      </p>
                    </div>
                    <div className="flex flex-wrap items-center gap-2">
                      <select
                        aria-label="Status celu"
                        value={selectedGoal.status}
                        disabled={goalBusy === selectedGoal.id}
                        onChange={(e) => void handleGoalStatusChange(selectedGoal.id, e.target.value as GoalStatus)}
                        className="px-2.5 py-1.5 text-xs font-mono rounded-md bg-slate-50 dark:bg-[#0B0F17] border border-slate-300 dark:border-slate-700"
                      >
                        <option value="active">AKTYWNY</option>
                        <option value="achieved">OSIĄGNIĘTY</option>
                        <option value="blocked">ZABLOKOWANY</option>
                        <option value="paused">WSTRZYMANY</option>
                        <option value="archived">ZARCHIWIZOWANY</option>
                      </select>
                      <button
                        type="button"
                        disabled={goalBusy === selectedGoal.id}
                        onClick={() => void handleVerifyGoal(selectedGoal.id)}
                        className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-md bg-emerald-600 hover:bg-emerald-500 text-white disabled:opacity-50 whitespace-nowrap shrink-0 cursor-pointer"
                      >
                        <CheckCircle2 className="w-3.5 h-3.5" />
                        <span>{goalBusy === selectedGoal.id ? 'Weryfikacja…' : 'Weryfikuj na żywo'}</span>
                      </button>
                      <button
                        type="button"
                        disabled={goalBusy === `brief:${selectedGoal.id}`}
                        onClick={() => void handleCopyGoalBrief(selectedGoal.id)}
                        className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs rounded-md border border-slate-300 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800 whitespace-nowrap shrink-0 cursor-pointer"
                      >
                        {copiedGoalBriefId === selectedGoal.id ? (
                          <>
                            <Check className="w-3.5 h-3.5 text-emerald-500" /> Skopiowano Brief
                          </>
                        ) : (
                          <>
                            <Copy className="w-3.5 h-3.5" /> Kopiuj Brief MCP
                          </>
                        )}
                      </button>
                      <button
                        type="button"
                        disabled={goalBusy === selectedGoal.id}
                        onClick={() => void handleDeleteGoal(selectedGoal.id)}
                        className="p-1.5 rounded-md border border-slate-300 dark:border-slate-700 text-red-600 dark:text-red-400 hover:bg-red-50 dark:hover:bg-red-950/30 cursor-pointer"
                        aria-label="Usuń cel"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  </div>

                  {selectedGoal.nextAction && (
                    <div className="px-3 py-2 rounded-md bg-slate-50 dark:bg-[#0B0F17] border border-slate-200 dark:border-slate-800 text-xs">
                      <span className="font-semibold text-blue-600 dark:text-blue-400">Zalecany następny krok: </span>
                      <span className="text-slate-700 dark:text-slate-300">{selectedGoal.nextAction}</span>
                    </div>
                  )}
                </div>

                {/* Criteria Checklist */}
                <div className="space-y-2">
                  <div className="flex items-center justify-between gap-2">
                    <h4 className="text-xs font-semibold uppercase tracking-wide text-slate-500 dark:text-slate-400">
                      Kryteria akceptacji ({selectedGoal.criteria.filter((c) => c.status === 'passed').length}/
                      {selectedGoal.criteria.length})
                    </h4>
                    <button
                      type="button"
                      onClick={() => onNavigate('dojo')}
                      className="text-xs text-blue-600 dark:text-blue-400 hover:underline cursor-pointer"
                    >
                      Otwórz Poligon (Dojo) →
                    </button>
                  </div>

                  {selectedGoal.criteria.length === 0 ? (
                    <p className="text-xs text-slate-500 dark:text-slate-400">
                      Brak kryteriów. Dodaj kryteria przez narzędzie <span className="font-mono">goal_update</span>.
                    </p>
                  ) : (
                    <div className="divide-y divide-slate-200 dark:divide-slate-800 border border-slate-200 dark:border-slate-800 rounded-md">
                      {selectedGoal.criteria.map((c) => (
                        <div key={c.id} className="px-3.5 py-2.5 flex items-start justify-between gap-3">
                          <div className="min-w-0 space-y-0.5">
                            <div className="flex flex-wrap items-center gap-2">
                              <span
                                className={`text-[11px] font-mono font-semibold ${
                                  c.status === 'passed'
                                    ? 'text-emerald-600 dark:text-emerald-400'
                                    : c.status === 'failed'
                                      ? 'text-red-600 dark:text-red-400'
                                      : 'text-amber-600 dark:text-amber-400'
                                }`}
                              >
                                {c.status === 'passed' ? 'ZALICZONE' : c.status === 'failed' ? 'NIEZALICZONE' : 'OCZEKUJE'}
                              </span>
                              <span className="text-xs font-medium">{c.title}</span>
                            </div>
                            <p className="text-[11px] font-mono text-slate-500 dark:text-slate-400">
                              {CRITERION_KIND_LABEL[c.kind]}
                              {c.target ? ` · cel: ${c.target}` : ''}
                              {c.expectedText ? ` · wzorzec: "${c.expectedText}"` : ''}
                            </p>
                            {c.evidence && (
                              <p className="text-[11px] text-slate-600 dark:text-slate-300 break-words">
                                Dowód: {c.evidence}
                              </p>
                            )}
                          </div>
                          {c.kind === 'manual' && (
                            <button
                              type="button"
                              disabled={goalBusy === selectedGoal.id}
                              onClick={() => void handleToggleManualCriterion(selectedGoal, c.id, c.status)}
                              className="px-2.5 py-1 text-[11px] rounded-md border border-slate-300 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800 whitespace-nowrap shrink-0 cursor-pointer"
                            >
                              {c.status === 'passed' ? 'Cofnij' : 'Zatwierdź'}
                            </button>
                          )}
                        </div>
                      ))}
                    </div>
                  )}
                </div>

                {/* Decision & Progress Log */}
                <div className="pt-4 border-t border-slate-200 dark:border-slate-800 space-y-3">
                  <h4 className="text-xs font-semibold uppercase tracking-wide text-slate-500 dark:text-slate-400">
                    Dziennik postępów, decyzji i blokerów ({selectedGoal.checkpoints.length})
                  </h4>
                  <form onSubmit={(e) => void handleAddGoalCheckpoint(e, selectedGoal.id)} className="space-y-2">
                    <div className="grid grid-cols-1 sm:grid-cols-4 gap-2">
                      <select
                        value={checkpointKind}
                        onChange={(e) => setCheckpointKind(e.target.value as 'progress' | 'decision' | 'blocker')}
                        className="px-2.5 py-1.5 text-xs rounded-md bg-slate-50 dark:bg-[#0B0F17] border border-slate-300 dark:border-slate-700"
                      >
                        <option value="progress">Postęp</option>
                        <option value="decision">Decyzja</option>
                        <option value="blocker">Bloker</option>
                      </select>
                      <input
                        required
                        value={checkpointSummary}
                        onChange={(e) => setCheckpointSummary(e.target.value)}
                        placeholder="Co ustalono, zrobiono lub co blokuje realizację…"
                        className="sm:col-span-3 px-3 py-1.5 text-xs rounded-md bg-slate-50 dark:bg-[#0B0F17] border border-slate-300 dark:border-slate-700"
                      />
                    </div>
                    <div className="flex flex-wrap items-center gap-2">
                      <input
                        value={checkpointNextStep}
                        onChange={(e) => setCheckpointNextStep(e.target.value)}
                        placeholder="Opcjonalny następny krok dla kolejnej sesji agenta…"
                        className="flex-1 min-w-[200px] px-3 py-1.5 text-xs rounded-md bg-slate-50 dark:bg-[#0B0F17] border border-slate-300 dark:border-slate-700"
                      />
                      <button
                        type="submit"
                        disabled={goalBusy === `chk:${selectedGoal.id}`}
                        className="px-3.5 py-1.5 text-xs font-medium rounded-md bg-blue-600 hover:bg-blue-500 text-white disabled:opacity-50 whitespace-nowrap shrink-0 cursor-pointer"
                      >
                        Zapisz wpis
                      </button>
                    </div>
                  </form>

                  {selectedGoal.checkpoints.length > 0 && (
                    <div className="divide-y divide-slate-200 dark:divide-slate-800 border border-slate-200 dark:border-slate-800 rounded-md max-h-56 overflow-y-auto">
                      {selectedGoal.checkpoints.map((ch) => (
                        <div key={ch.id} className="px-3.5 py-2 text-xs space-y-0.5">
                          <div className="flex items-center justify-between gap-2 text-[11px] font-mono">
                            <span
                              className={
                                ch.kind === 'blocker'
                                  ? 'text-red-600 dark:text-red-400 font-semibold'
                                  : ch.kind === 'verification'
                                    ? 'text-emerald-600 dark:text-emerald-400 font-semibold'
                                    : ch.kind === 'decision'
                                      ? 'text-blue-600 dark:text-blue-400 font-semibold'
                                      : 'text-slate-600 dark:text-slate-300'
                              }
                            >
                              {ch.kind.toUpperCase()} · {ch.agent}
                            </span>
                            <span className="text-slate-400 tabular-nums">{formatTimestamp(ch.createdAt)}</span>
                          </div>
                          <p className="text-slate-700 dark:text-slate-200">{ch.summary}</p>
                          {ch.nextStep && (
                            <p className="text-[11px] text-slate-500 dark:text-slate-400">Następnie: {ch.nextStep}</p>
                          )}
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              </>
            )}
          </section>
        </div>
      )}

      {/* TAB 1: Shared Tasks & Session Handovers */}
      {tab === 'tasks' && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
          <div className="lg:col-span-7 space-y-4">
            <form
              onSubmit={handleAddTask}
              className="bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800 rounded-lg p-4 space-y-3"
            >
              <h2 className="text-sm font-semibold">Nowe zadanie we współdzielonym planie</h2>
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                <input
                  type="text"
                  value={taskTitle}
                  onChange={(e) => setTaskTitle(e.target.value)}
                  placeholder="Tytuł zadania (np. Zweryfikować eval v2)…"
                  className="sm:col-span-2 px-3 py-2 text-xs rounded-md bg-slate-50 dark:bg-[#0B0F17] border border-slate-300 dark:border-slate-700"
                />
                <button
                  type="submit"
                  disabled={addingTask || !taskTitle.trim()}
                  className="inline-flex items-center justify-center gap-1.5 px-3 py-2 text-xs font-medium rounded-md bg-blue-600 hover:bg-blue-500 text-white disabled:opacity-50 whitespace-nowrap cursor-pointer"
                >
                  <Plus className="w-3.5 h-3.5" /> Dodaj zadanie
                </button>
              </div>
              <input
                type="text"
                value={taskNote}
                onChange={(e) => setTaskNote(e.target.value)}
                placeholder="Opcjonalna notatka kontekstowa dla kolejnej sesji…"
                className="w-full px-3 py-2 text-xs rounded-md bg-slate-50 dark:bg-[#0B0F17] border border-slate-300 dark:border-slate-700"
              />
            </form>

            <section className="bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800 rounded-lg">
              <div className="px-4 py-3 border-b border-slate-200 dark:border-slate-800 flex flex-wrap items-center justify-between gap-2">
                <h3 className="text-sm font-semibold">Lista zadań ({filteredTasks.length})</h3>
                <div className="flex items-center gap-1">
                  {(['all', 'todo', 'doing', 'done', 'dropped'] as const).map((st) => (
                    <button
                      key={st}
                      type="button"
                      onClick={() => setTaskStatusFilter(st)}
                      className={`px-2 py-1 text-xs rounded cursor-pointer ${
                        taskStatusFilter === st
                          ? 'bg-slate-900 dark:bg-slate-100 text-white dark:text-slate-900 font-medium'
                          : 'text-slate-600 dark:text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800'
                      }`}
                    >
                      {st === 'all' ? 'Wszystkie' : STATUS_LABEL[st]}
                    </button>
                  ))}
                </div>
              </div>

              {filteredTasks.length === 0 ? (
                <div className="p-6 text-xs text-slate-500 dark:text-slate-400">
                  Brak zadań spełniających wybrane kryterium statusu.
                </div>
              ) : (
                <div className="divide-y divide-slate-200 dark:divide-slate-800">
                  {filteredTasks.map((t) => (
                    <div key={t.id} className="p-4 flex flex-wrap items-start justify-between gap-3">
                      <div className="min-w-0 flex-1 space-y-1">
                        <div className="flex items-center gap-2">
                          {t.status === 'done' ? (
                            <CheckCircle2 className="w-4 h-4 text-emerald-600 dark:text-emerald-400 shrink-0" />
                          ) : null}
                          <p className={`text-sm font-medium ${t.status === 'done' ? 'line-through text-slate-500' : ''}`}>
                            {t.title}
                          </p>
                        </div>
                        {t.note && <p className="text-xs text-slate-600 dark:text-slate-400">{t.note}</p>}
                        <p className="text-xs text-slate-500 dark:text-slate-400 font-mono">
                          {t.id} · autor: {t.agent} · {formatTimestamp(t.updatedAt)}
                        </p>
                      </div>

                      <div className="flex items-center gap-2 shrink-0">
                        <select
                          aria-label={`Status zadania ${t.title}`}
                          value={t.status}
                          onChange={(e) => void handleTaskStatus(t.id, e.target.value as TaskStatus)}
                          className="px-2 py-1 text-xs rounded border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-[#0B0F17]"
                        >
                          <option value="todo">Do zrobienia</option>
                          <option value="doing">W trakcie</option>
                          <option value="done">Ukończone</option>
                          <option value="dropped">Porzucone</option>
                        </select>
                        <button
                          type="button"
                          onClick={() => void handleTaskDelete(t.id)}
                          aria-label={`Usuń zadanie ${t.title}`}
                          className="p-1.5 rounded text-slate-500 hover:text-red-600 dark:hover:text-red-400 cursor-pointer"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </section>
          </div>

          {/* Right column: Handover History */}
          <div className="lg:col-span-5">
            <section className="bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800 rounded-lg">
              <div className="px-4 py-3 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between gap-2">
                <h3 className="text-sm font-semibold">Przekazania międzysesyjne (Handovers)</h3>
                <span className="text-xs font-mono tabular-nums text-slate-500">{handovers.length}</span>
              </div>

              {handovers.length === 0 ? (
                <div className="p-6 text-xs text-slate-500 dark:text-slate-400">
                  Brak zapisanych przekazań kontekstu. Agenci zapisują je przez narzędzie <code className="font-mono">handover_save</code>.
                </div>
              ) : (
                <div className="divide-y divide-slate-200 dark:divide-slate-800 max-h-[640px] overflow-y-auto">
                  {handovers.map((h) => (
                    <div key={h.id} className="p-4 space-y-2">
                      <div className="flex items-start justify-between gap-2">
                        <p className="text-sm font-medium">{h.title}</p>
                        <span className="text-xs font-mono text-slate-500 shrink-0">{h.sessionId}</span>
                      </div>
                      {h.summary && <p className="text-xs text-slate-600 dark:text-slate-300 leading-relaxed">{h.summary}</p>}
                      {Array.isArray(h.done) && h.done.length > 0 && (
                        <div className="text-xs">
                          <span className="font-medium text-emerald-600 dark:text-emerald-400">Wykonano:</span>{' '}
                          <span className="text-slate-600 dark:text-slate-400">{h.done.join(' · ')}</span>
                        </div>
                      )}
                      {Array.isArray(h.next) && h.next.length > 0 && (
                        <div className="text-xs">
                          <span className="font-medium text-blue-600 dark:text-blue-400">Następny krok:</span>{' '}
                          <span className="text-slate-600 dark:text-slate-400">{h.next.join(' · ')}</span>
                        </div>
                      )}
                      {Array.isArray(h.blockers) && h.blockers.length > 0 && (
                        <div className="text-xs text-red-600 dark:text-red-400">
                          Blokery: {h.blockers.join(' · ')}
                        </div>
                      )}
                      {Array.isArray(h.artifacts) && h.artifacts.length > 0 && (
                        <p className="text-xs font-mono text-slate-500 truncate">
                          Artefakty: {h.artifacts.join(', ')}
                        </p>
                      )}
                    </div>
                  ))}
                </div>
              )}
            </section>
          </div>
        </div>
      )}

      {/* TAB 2: Workspace Safe File Explorer */}
      {tab === 'files' && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
          <div className="lg:col-span-5 bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800 rounded-lg">
            <div className="p-3 border-b border-slate-200 dark:border-slate-800 space-y-2">
              <p className="text-xs font-mono text-slate-500 truncate" title={workspaceRoot}>
                Katalog: {workspaceRoot || '.'}
              </p>
              <div className="relative">
                <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-2.5" />
                <input
                  type="search"
                  value={fileFilter}
                  onChange={(e) => setFileFilter(e.target.value)}
                  placeholder="Filtruj ścieżkę pliku…"
                  className="w-full pl-8 pr-3 py-1.5 text-xs rounded-md bg-slate-50 dark:bg-[#0B0F17] border border-slate-300 dark:border-slate-700"
                />
              </div>
            </div>

            <div className="divide-y divide-slate-200 dark:divide-slate-800 max-h-[560px] overflow-y-auto">
              {filteredFiles.map((entry) => (
                <button
                  key={entry.path}
                  type="button"
                  disabled={entry.type === 'directory'}
                  onClick={() => entry.type === 'file' && void openWorkspaceFile(entry.path)}
                  className={`w-full px-3.5 py-2 text-left text-xs flex items-center justify-between gap-2 ${
                    entry.type === 'directory'
                      ? 'text-slate-500 bg-slate-50/50 dark:bg-slate-900/30 cursor-default'
                      : selectedFilePath === entry.path
                        ? 'bg-blue-50 dark:bg-blue-950/30 text-blue-700 dark:text-blue-300 font-medium cursor-pointer'
                        : 'hover:bg-slate-50 dark:hover:bg-slate-800/50 cursor-pointer'
                  }`}
                >
                  <span className="inline-flex items-center gap-2 min-w-0 font-mono truncate">
                    {entry.type === 'directory' ? (
                      <Folder className="w-3.5 h-3.5 text-amber-500 shrink-0" />
                    ) : (
                      <FileText className="w-3.5 h-3.5 text-slate-400 shrink-0" />
                    )}
                    <span className="truncate">{entry.path}</span>
                  </span>
                  {entry.type === 'file' && (
                    <span className="font-mono tabular-nums text-slate-500 shrink-0">{entry.size} B</span>
                  )}
                </button>
              ))}
            </div>
          </div>

          <div className="lg:col-span-7 bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800 rounded-lg">
            <div className="px-4 py-3 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between gap-4">
              <span className="text-xs font-mono font-medium truncate">
                {filePreview ? filePreview.path : 'Podgląd pliku roboczego (tylko bezpieczne ścieżki)'}
              </span>
              {filePreview && (
                <span className="text-xs font-mono tabular-nums text-slate-500 shrink-0">
                  {filePreview.totalChars} znaków{filePreview.truncated ? ' (przycięto podgląd do 40 KB)' : ''}
                </span>
              )}
            </div>
            <div className="p-4">
              {loadingFile ? (
                <p className="text-xs text-slate-500">Wczytywanie zawartości…</p>
              ) : filePreview ? (
                <pre className="p-3 rounded-md bg-slate-950 text-slate-100 text-xs font-mono overflow-auto max-h-[540px] leading-relaxed">
                  {filePreview.content}
                </pre>
              ) : (
                <p className="text-xs text-slate-500 dark:text-slate-400">
                  Wybierz plik z listy po lewej stronie. Pliki środowiskowe (.env) oraz zaszyfrowane sekrety są chronione przed odczytem.
                </p>
              )}
            </div>
          </div>
        </div>
      )}

      {/* TAB 3: Remote Skill Sources Catalog */}
      {tab === 'sources' && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
          <div className="lg:col-span-4 bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800 rounded-lg divide-y divide-slate-200 dark:divide-slate-800">
            {sources.map((src) => (
              <button
                key={src.id}
                type="button"
                onClick={() => {
                  setSelectedSourceId(src.id)
                  setCatalogSkills([])
                }}
                className={`w-full p-4 text-left transition-colors cursor-pointer ${
                  selectedSourceId === src.id
                    ? 'bg-blue-50 dark:bg-blue-950/30'
                    : 'hover:bg-slate-50 dark:hover:bg-slate-800/40'
                }`}
              >
                <div className="flex items-center justify-between gap-2">
                  <p className="text-sm font-medium">{src.label}</p>
                  <span className="text-xs font-mono text-slate-500">{src.kind}</span>
                </div>
                <p className="text-xs font-mono text-slate-500 dark:text-slate-400 truncate mt-1">{src.target}</p>
                {src.cachedCount !== null && (
                  <p className="text-xs text-slate-500 mt-1 font-mono tabular-nums">
                    W pamięci podręcznej: {src.cachedCount} pozycji
                  </p>
                )}
              </button>
            ))}
          </div>

          <div className="lg:col-span-8 bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800 rounded-lg p-5 space-y-4">
            {selectedSource ? (
              <>
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <div>
                    <h2 className="text-sm font-semibold">{selectedSource.label}</h2>
                    <p className="text-xs font-mono text-slate-500">{selectedSource.target}</p>
                  </div>
                  <button
                    type="button"
                    onClick={() => onNavigate('skills')}
                    className="text-xs font-medium text-blue-600 dark:text-blue-400 hover:underline cursor-pointer"
                  >
                    Otwórz lokalne Skille
                  </button>
                </div>

                {selectedSource.kind === 'mcp' ? (
                  <p className="text-xs text-slate-600 dark:text-slate-400">
                    To źródło jest oficjalnym rejestrem serwerów MCP. Użyj narzędzia <code className="font-mono">tool_search</code> w Poligonie, aby wyszukać zewnętrzne integracje MCP.
                  </p>
                ) : (
                  <form onSubmit={(e) => void handleBrowseSource(e, false)} className="flex flex-wrap gap-2">
                    <input
                      type="search"
                      value={catalogQuery}
                      onChange={(e) => setCatalogQuery(e.target.value)}
                      placeholder={
                        selectedSource.kind === 'skills-sh'
                          ? 'Wpisz frazę wyszukiwania (wymagana dla skills.sh, np. playwright)…'
                          : 'Filtruj skille w repozytorium (opcjonalnie)…'
                      }
                      className="flex-1 min-w-[220px] px-3 py-2 text-xs rounded-md bg-slate-50 dark:bg-[#0B0F17] border border-slate-300 dark:border-slate-700"
                    />
                    <button
                      type="submit"
                      disabled={browsingSource}
                      className="px-3.5 py-2 text-xs font-medium rounded-md bg-blue-600 hover:bg-blue-500 text-white disabled:opacity-50 whitespace-nowrap cursor-pointer"
                    >
                      {browsingSource ? 'Pobieranie…' : 'Przeglądaj katalog'}
                    </button>
                    <button
                      type="button"
                      disabled={browsingSource}
                      onClick={() => void handleBrowseSource(undefined, true)}
                      className="px-3 py-2 text-xs font-medium rounded-md border border-slate-300 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800 whitespace-nowrap cursor-pointer"
                    >
                      Odśwież źródło
                    </button>
                  </form>
                )}

                {catalogSkills.length > 0 && (
                  <div className="divide-y divide-slate-200 dark:divide-slate-800 border-t border-slate-200 dark:border-slate-800 pt-2">
                    {catalogSkills.map((item) => (
                      <div key={item.provenance + item.path} className="py-3 flex flex-wrap items-start justify-between gap-3">
                        <div className="min-w-0 flex-1">
                          <p className="text-sm font-medium">{item.name}</p>
                          <p className="text-xs text-slate-600 dark:text-slate-400 mt-0.5">{item.description || item.path}</p>
                          <p className="text-xs font-mono text-slate-500 mt-1 truncate">{item.provenance}</p>
                        </div>
                        <button
                          type="button"
                          disabled={importingName === item.name}
                          onClick={() => void handleImportSkill(item.name)}
                          className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-md border border-slate-300 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800 whitespace-nowrap shrink-0 cursor-pointer"
                        >
                          <Download className="w-3.5 h-3.5" />
                          {importingName === item.name ? 'Importowanie…' : 'Importuj skill'}
                        </button>
                      </div>
                    ))}
                  </div>
                )}
              </>
            ) : null}
          </div>
        </div>
      )}

      {tab === 'snapshots' && (
        <div className="space-y-6">
          {/* Policy & Manual Checkpoint Header */}
          <section className="bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800 rounded-lg p-5 space-y-4">
            <div className="flex flex-wrap items-start justify-between gap-4">
              <div className="space-y-1 max-w-2xl">
                <h2 className="text-sm font-semibold flex items-center gap-2">
                  <ShieldCheck className="w-4 h-4 text-emerald-600 dark:text-emerald-400 shrink-0" />
                  Kryptograficzne Punkty Kontrolne Auto-Snapshot (Ed25519 + SHA-256)
                </h2>
                <p className="text-xs text-slate-600 dark:text-slate-400">
                  Automatyczny zapis i podpis cyfrowy stanu pamięci roboczej, grafu wiedzy oraz procedur skilli po osiągnięciu kamieni milowych w Poligonie Dojo. Każdy punkt kontrolny jest powiązany łańcuchem skrótów SHA-256 i weryfikowany przed przywróceniem.
                </p>
                {signingKeyInfo && (
                  <p className="text-[11px] font-mono text-slate-500 dark:text-slate-400 pt-0.5">
                    Klucz podpisujący: {signingKeyInfo.keyId} · Odcisk: {signingKeyInfo.publicKeyFingerprint}
                  </p>
                )}
              </div>

              {snapshotConfig && (
                <label className="inline-flex items-center gap-2 text-xs font-medium cursor-pointer">
                  <input
                    type="checkbox"
                    disabled={savingSnapConfig}
                    checked={snapshotConfig.enabled}
                    onChange={(e) => void handleUpdateSnapshotConfig({ enabled: e.target.checked })}
                    className="rounded border-slate-300 dark:border-slate-700"
                  />
                  <span>Auto-Snapshot aktywny</span>
                </label>
              )}
            </div>

            {snapshotConfig && (
              <div className="flex flex-wrap items-center justify-between gap-4 pt-3 border-t border-slate-200 dark:border-slate-800 text-xs">
                <div className="flex flex-wrap items-center gap-3">
                  <span className="text-slate-500 dark:text-slate-400">Wyzwalacze kamieni milowych:</span>
                  {CONFIGURABLE_MILESTONES.map((ms) => {
                    const active = snapshotConfig.triggers.includes(ms)
                    return (
                      <button
                        key={ms}
                        type="button"
                        disabled={savingSnapConfig}
                        onClick={() => {
                          const next = active
                            ? snapshotConfig.triggers.filter((t) => t !== ms)
                            : [...snapshotConfig.triggers, ms]
                          void handleUpdateSnapshotConfig({ triggers: next })
                        }}
                        className={`px-2.5 py-1 rounded border text-[11px] font-medium transition-colors cursor-pointer ${
                          active
                            ? 'bg-blue-600/10 border-blue-500 text-blue-700 dark:text-blue-300'
                            : 'bg-slate-50 dark:bg-[#0B0F17] border-slate-300 dark:border-slate-700 text-slate-500'
                        }`}
                      >
                        {MILESTONE_LABELS[ms]}
                      </button>
                    )
                  })}
                </div>

                <label className="inline-flex items-center gap-1.5 text-slate-600 dark:text-slate-400 cursor-pointer">
                  <input
                    type="checkbox"
                    disabled={savingSnapConfig}
                    checked={snapshotConfig.dedupeIdenticalState}
                    onChange={(e) => void handleUpdateSnapshotConfig({ dedupeIdenticalState: e.target.checked })}
                    className="rounded border-slate-300 dark:border-slate-700"
                  />
                  <span>Pomijaj duplikaty bez zmian stanu</span>
                </label>
              </div>
            )}

            <form
              onSubmit={(e) => void handleCreateManualSnapshot(e)}
              className="flex flex-wrap items-center gap-2 pt-3 border-t border-slate-200 dark:border-slate-800"
            >
              <input
                type="text"
                value={manualLabel}
                onChange={(e) => setManualLabel(e.target.value)}
                placeholder="Nazwa ręcznego punktu kontrolnego…"
                className="flex-1 min-w-[240px] px-3 py-2 text-xs rounded-md bg-slate-50 dark:bg-[#0B0F17] border border-slate-300 dark:border-slate-700"
              />
              <button
                type="submit"
                disabled={creatingSnapshot}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium rounded-md bg-blue-600 hover:bg-blue-500 text-white disabled:opacity-50 whitespace-nowrap cursor-pointer"
              >
                <Plus className="w-3.5 h-3.5" />
                {creatingSnapshot ? 'Podpisywanie…' : 'Zapisz podpisany snapshot'}
              </button>
            </form>
          </section>

          {/* Master-Detail: Checkpoints List -> Cryptographic Signature & Drift Inspector */}
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
            <div className="lg:col-span-5 bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800 rounded-lg divide-y divide-slate-200 dark:divide-slate-800">
              {snapshots.length === 0 ? (
                <div className="p-6 text-xs text-slate-500 dark:text-slate-400">
                  Brak zapisanych punktów kontrolnych. Ukończ zadanie w Poligonie Dojo lub kliknij „Zapisz podpisany snapshot” powyżej.
                </div>
              ) : (
                snapshots.map((snap) => {
                  const selected = snap.id === selectedSnapshotId
                  return (
                    <div
                      key={snap.id}
                      className={`p-4 flex items-start justify-between gap-3 transition-colors ${
                        selected ? 'bg-blue-50/70 dark:bg-blue-950/30' : 'hover:bg-slate-50 dark:hover:bg-slate-800/40'
                      }`}
                    >
                      <button
                        type="button"
                        onClick={() => setSelectedSnapshotId(snap.id)}
                        className="flex-1 text-left min-w-0 cursor-pointer space-y-1"
                      >
                        <p className="text-xs font-semibold truncate">{snap.label}</p>
                        <p className="text-[11px] text-slate-500 dark:text-slate-400">
                          {MILESTONE_LABELS[snap.milestone] ?? snap.milestone} · {formatTimestamp(snap.createdAt)}
                        </p>
                        <p className="text-[11px] font-mono tabular-nums text-slate-500 dark:text-slate-400 truncate">
                          {snap.id} · root {snap.envelope.stateRootHash.slice(0, 12)}… · pamięć {snap.counts.memories} · krawędzie {snap.counts.graphEdges} · skille {snap.counts.skills}
                        </p>
                      </button>

                      <button
                        type="button"
                        aria-label={`Usuń snapshot ${snap.id}`}
                        onClick={() => void handleDeleteSnapshot(snap.id)}
                        className="p-1 text-slate-400 hover:text-red-600 cursor-pointer shrink-0"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  )
                })
              )}
            </div>

            <div className="lg:col-span-7 bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800 rounded-lg p-5 space-y-5">
              {!snapshotDetail ? (
                <p className="text-xs text-slate-500 dark:text-slate-400">
                  Wybierz punkt kontrolny z listy po lewej stronie, aby sprawdzić podpis cyfrowy Ed25519, skróty SHA-256 oraz różnice względem bieżącej przestrzeni roboczej.
                </p>
              ) : (
                <>
                  <div className="flex flex-wrap items-start justify-between gap-3 pb-4 border-b border-slate-200 dark:border-slate-800">
                    <div className="space-y-1 min-w-0">
                      <h3 className="text-sm font-semibold break-words">{snapshotDetail.snapshot.label}</h3>
                      <p className="text-xs font-mono tabular-nums text-slate-500 dark:text-slate-400">
                        {snapshotDetail.snapshot.id} · Autor: {snapshotDetail.snapshot.triggeredBy} · {formatTimestamp(snapshotDetail.snapshot.createdAt)}
                      </p>
                      {snapshotDetail.snapshot.runId && (
                        <button
                          type="button"
                          onClick={() => onNavigate('dojo', snapshotDetail.snapshot.runId!)}
                          className="text-xs font-mono text-blue-600 dark:text-blue-400 hover:underline cursor-pointer"
                        >
                          Powiązany przebieg Dojo: {snapshotDetail.snapshot.runId}
                        </button>
                      )}
                    </div>

                    <div className="flex flex-wrap items-center gap-2 shrink-0">
                      <button
                        type="button"
                        disabled={verifyingSnapshot}
                        onClick={() => void handleVerifySelectedSnapshot(snapshotDetail.snapshot.id)}
                        className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-md border border-slate-300 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
                      >
                        <ShieldCheck className="w-3.5 h-3.5 text-emerald-600 dark:text-emerald-400" />
                        {verifyingSnapshot ? 'Weryfikacja…' : 'Zweryfikuj podpis'}
                      </button>

                      <button
                        type="button"
                        disabled={restoringSnapshot || snapshotDetail.verification?.valid === false}
                        onClick={() => void handleRestoreSnapshot(snapshotDetail.snapshot.id)}
                        className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-md bg-blue-600 hover:bg-blue-500 text-white disabled:opacity-50 cursor-pointer"
                      >
                        <RotateCcw className="w-3.5 h-3.5" />
                        {restoringSnapshot ? 'Przywracanie…' : 'Przywróć punkt kontrolny'}
                      </button>
                    </div>
                  </div>

                  {/* Verification Verdict */}
                  {snapshotDetail.verification && (
                    <div
                      className={`p-3.5 rounded-md border text-xs space-y-1.5 ${
                        snapshotDetail.verification.valid
                          ? 'bg-emerald-50/70 dark:bg-emerald-950/25 border-emerald-300 dark:border-emerald-800'
                          : 'bg-red-50/70 dark:bg-red-950/25 border-red-300 dark:border-red-800'
                      }`}
                    >
                      <p className="font-semibold flex items-center gap-1.5">
                        {snapshotDetail.verification.valid ? (
                          <ShieldCheck className="w-4 h-4 text-emerald-600 dark:text-emerald-400 shrink-0" />
                        ) : (
                          <ShieldAlert className="w-4 h-4 text-red-600 dark:text-red-400 shrink-0" />
                        )}
                        {snapshotDetail.verification.valid
                          ? 'Podpis cyfrowy Ed25519 zweryfikowany pomyślnie'
                          : 'Naruszenie integralności podpisu lub skrótów SHA-256'}
                      </p>
                      <p className="text-slate-700 dark:text-slate-300">{snapshotDetail.verification.reason}</p>
                      <p className="font-mono text-[11px] text-slate-500 dark:text-slate-400">
                        Algorytm: {snapshotDetail.verification.algorithm} · Odcisk klucza: {snapshotDetail.verification.publicKeyFingerprint} · Łańcuch: {snapshotDetail.verification.chainValid ? 'spójny' : 'przerwany'}
                      </p>
                    </div>
                  )}

                  {/* Cryptographic Envelope Digests */}
                  <div className="space-y-2 text-xs">
                    <p className="font-semibold">Koperta kryptograficzna (SHA-256 + Ed25519)</p>
                    <div className="p-3 rounded-md bg-slate-50 dark:bg-[#0B0F17] border border-slate-200 dark:border-slate-800 font-mono text-[11px] space-y-1 break-all">
                      <p>
                        <span className="text-slate-500">State Root Hash:</span>{' '}
                        {snapshotDetail.snapshot.envelope.stateRootHash}
                      </p>
                      <p>
                        <span className="text-slate-500">Memory Digest ({snapshotDetail.snapshot.counts.memories}):</span>{' '}
                        {snapshotDetail.snapshot.envelope.memoryDigest}
                      </p>
                      <p>
                        <span className="text-slate-500">Graph Digest ({snapshotDetail.snapshot.counts.graphEdges}):</span>{' '}
                        {snapshotDetail.snapshot.envelope.graphDigest}
                      </p>
                      <p>
                        <span className="text-slate-500">Skills Digest ({snapshotDetail.snapshot.counts.skills}):</span>{' '}
                        {snapshotDetail.snapshot.envelope.skillsDigest}
                      </p>
                      <p>
                        <span className="text-slate-500">Poprzedni Snapshot:</span>{' '}
                        {snapshotDetail.snapshot.envelope.previousSnapshotId ?? 'genesis (pierwszy punkt łańcucha)'}
                      </p>
                      <p>
                        <span className="text-slate-500">Podpis Ed25519:</span>{' '}
                        {snapshotDetail.snapshot.envelope.signature}
                      </p>
                    </div>
                  </div>

                  {/* Drift vs Current Live Workspace */}
                  {snapshotDetail.diff && (
                    <div className="space-y-2 pt-2 border-t border-slate-200 dark:border-slate-800 text-xs">
                      <p className="font-semibold">Porównanie ze stanem bieżącym przestrzeni roboczej</p>
                      {snapshotDetail.diff.identicalToLive ? (
                        <p className="text-emerald-600 dark:text-emerald-400">
                          Bieżący stan pamięci, grafu wiedzy i skilli jest identyczny z tym punktem kontrolnym.
                        </p>
                      ) : (
                        <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 font-mono tabular-nums text-[11px]">
                          <div className="p-2.5 rounded bg-slate-50 dark:bg-[#0B0F17] border border-slate-200 dark:border-slate-800">
                            <p className="font-sans text-slate-500">Pamięć (live vs snapshot)</p>
                            <p className="mt-0.5">
                              +{snapshotDetail.diff.memories.addedInLive.length} dodane · ~{snapshotDetail.diff.memories.modifiedInLive.length} zmienione · -{snapshotDetail.diff.memories.removedInLive.length} usunięte
                            </p>
                          </div>
                          <div className="p-2.5 rounded bg-slate-50 dark:bg-[#0B0F17] border border-slate-200 dark:border-slate-800">
                            <p className="font-sans text-slate-500">Skille (live vs snapshot)</p>
                            <p className="mt-0.5">
                              +{snapshotDetail.diff.skills.addedInLive.length} dodane · ~{snapshotDetail.diff.skills.modifiedInLive.length} zmienione · -{snapshotDetail.diff.skills.removedInLive.length} usunięte
                            </p>
                          </div>
                          <div className="p-2.5 rounded bg-slate-50 dark:bg-[#0B0F17] border border-slate-200 dark:border-slate-800">
                            <p className="font-sans text-slate-500">Krawędzie grafu</p>
                            <p className="mt-0.5">
                              +{snapshotDetail.diff.graphEdges.addedInLive} dodane · -{snapshotDetail.diff.graphEdges.removedInLive} usunięte
                            </p>
                          </div>
                        </div>
                      )}
                    </div>
                  )}
                </>
              )}
            </div>
          </div>
        </div>
      )}

      {tab === 'sweeper' && (
        <EphemeralMemorySweeperPanel onSweeperActionCompleted={() => void loadAll()} />
      )}
    </div>
  )
}
