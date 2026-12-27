import { __t } from '../lib/i18n'
import { ListState, safeErrorMessage } from '../components/ListState'
import { ROUTE_TABS, type WorkspaceTabId } from '../lib/view-tabs'
import { useUrlTab, useViewSearchField } from '../lib/view-state'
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
import { type FormEvent, useCallback, useEffect, useMemo, useRef, useState } from 'react'

import { EphemeralMemorySweeperPanel } from '../components/EphemeralMemorySweeperPanel'
import { ApiRequestError, apiRequest, copyTextSafe, formatTimestamp } from '../lib/api'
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
  SkillSyncStatusView,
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
}

const STATUS_LABEL: Record<TaskStatus, string> = {
  todo: __t('do-zrobienia-esru3d'),
  doing: __t('w-trakcie-qw0onb'),
  done: __t('ukonczone-moajq9'),
  dropped: __t('porzucone-ndc0x0'),
}

const MILESTONE_LABELS: Record<AutoSnapshotMilestone, string> = {
  dojo_run_succeeded: __t('zakonczenie-przebiegu-dojo-succeeded-nnh0pj'),
  eval_suite_passed: __t('zaliczenie-zestawu-ewaluacyjnego-pass-53v7tm'),
  skill_evolved: __t('ewolucja-skilla-refleksja-profiler-3zvu6n'),
  collab_resolved: __t('wspolna-synteza-wspolpracy-agentow-6ss84u'),
  manual_checkpoint: __t('reczny-punkt-kontrolny-operatora-rbt8pz'),
  pre_restore_safety: __t('kopia-bezpieczenstwa-przed-przywroceniem-ozeh2a'),
}

const CONFIGURABLE_MILESTONES: AutoSnapshotMilestone[] = [
  'dojo_run_succeeded',
  'eval_suite_passed',
  'skill_evolved',
  'collab_resolved',
]

const GOAL_STATUS_LABEL: Record<GoalStatus, string> = {
  active: __t('aktywny-0j96de'),
  achieved: __t('osiagniety-29pbhl'),
  blocked: __t('zablokowany-0sp2f0'),
  paused: __t('wstrzymany-hrmd53'),
  archived: 'ZARCHIWIZOWANY',
}

const GOAL_PRIORITY_LABEL: Record<GoalPriority, string> = {
  critical: __t('krytyczny-w0haow'),
  high: __t('wysoki-iu62rz'),
  medium: __t('sredni-adluh1'),
  low: __t('niski-djtyad'),
}

const CRITERION_KIND_LABEL: Record<GoalCriterionKind, string> = {
  file_exists: __t('plik-w-workspace-w4du8h'),
  memory_key: __t('klucz-pamieci-1klqp4'),
  skill_exists: __t('skill-w-bibliotece-9xbkrh'),
  task_done: __t('zadanie-ukonczone-ihrnw7'),
  eval_passed: __t('eval-zaliczony-770eeq'),
  manual: __t('reczne-dumzw4'),
}

export function WorkspaceTasksView({ initialSnapshotId, refreshSignal, onNavigate }: WorkspaceTasksViewProps) {
  // The open tab lives in `?tab=`; a deep link to a snapshot still opens the
  // snapshot tab, and the default tab is the absence of the parameter.
  const [tab, setTab] = useUrlTab<WorkspaceTabId>(ROUTE_TABS.workspace, initialSnapshotId ? 'snapshots' : 'goals')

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
  const [snapshotRefresh, setSnapshotRefresh] = useState(0)
  const [loadedSnapshot, setSnapshotDetail] = useState<WorkspaceSnapshotDetailResponse | null>(null)
  const [manualLabel, setManualLabel] = useState(__t('punkt-kontrolny-przed-eksperymentem-w-bpd3h4'))
  const [creatingSnapshot, setCreatingSnapshot] = useState(false)
  const [verifyingSnapshot, setVerifyingSnapshot] = useState(false)
  const [restoringSnapshot, setRestoringSnapshot] = useState(false)
  const [savingSnapConfig, setSavingSnapConfig] = useState(false)

  // Workspace Files state
  const [workspaceRoot, setWorkspaceRoot] = useState('')
  const [files, setFiles] = useState<WorkspaceWalkEntry[]>([])
  const [fileFilter, setFileFilter] = useViewSearchField()
  const [selectedFilePath, setSelectedFilePath] = useState<string | null>(null)
  const [filePreview, setFilePreview] = useState<{
    path: string
    content: string
    truncated: boolean
    totalChars: number
  } | null>(null)
  const fileRequest = useRef(0)
  const [loadingFile, setLoadingFile] = useState(false)

  // Sources catalog state
  // Overview refreshes can finish after a newer catalog browse.
  // Catalog refreshes invalidate only sources. A newer workspace load supersedes the whole response.
  const loadRevision = useRef(0)
  const sourceRevision = useRef(0)
  const [sources, setSources] = useState<SourceRecordView[]>([])
  const [skillSync, setSkillSync] = useState<SkillSyncStatusView | null>(null)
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

  const loadAll = useCallback(async (taskConflict = false) => {
    const request = ++loadRevision.current
    const revision = ++sourceRevision.current
    try {
      const [gRes, tRes, fRes, sRes, snapRes] = await Promise.all([
        apiRequest<{ items: GoalRecord[] }>('/api/goals'),
        apiRequest<{ items: TaskRecord[]; handovers: HandoverRecord[] }>('/api/tasks'),
        apiRequest<{ root: string; entries: WorkspaceWalkEntry[] }>('/api/workspace/files'),
        apiRequest<{ sources: SourceRecordView[]; skillSync?: SkillSyncStatusView }>('/api/sources'),
        apiRequest<{
          config: SnapshotAutoConfig
          keyInfo: { keyId: string; publicKeyFingerprint: string; publicKeyPem: string }
          snapshots: WorkspaceSnapshotSummary[]
        }>('/api/snapshots'),
      ])
      if (request !== loadRevision.current) return
      setGoals(gRes.items)
      setSelectedGoalId((prev) => (prev && gRes.items.some((g) => g.id === prev) ? prev : gRes.items[0]?.id ?? null))
      setTasks(tRes.items)
      setHandovers(tRes.handovers)
      setWorkspaceRoot(fRes.root)
      setFiles(fRes.entries)
      if (revision === sourceRevision.current) {
        setSources(sRes.sources)
        setSkillSync(sRes.skillSync ?? null)
        setSelectedSourceId(prev => sRes.sources.some(item => item.id === prev) ? prev : sRes.sources[0]?.id ?? null)
        setError(taskConflict ? __t('tasks.revisionConflict') : null)
      }
      setSnapshots(snapRes.snapshots)
      setSnapshotConfig(snapRes.config)
      setSigningKeyInfo(snapRes.keyInfo)
      setSelectedSnapshotId((prev) => prev ?? snapRes.snapshots[0]?.id ?? null)
    } catch (err) {
      if (request !== loadRevision.current) return
      setError(err instanceof Error ? err.message : __t('nie-udalo-sie-pobrac-danych-85znzb'))
    } finally {
      if (request === loadRevision.current) setLoading(false)
    }
  }, [])

  useEffect(() => {
    void loadAll()
  }, [loadAll, refreshSignal])

  // Never expose restore or verify actions for a different selection, even before effects run.
  const snapshotDetail = loadedSnapshot?.snapshot.id === selectedSnapshotId ? loadedSnapshot : null
  useEffect(() => {
    setSnapshotDetail(null)
    if (!selectedSnapshotId) return
    let current = true
    void apiRequest<WorkspaceSnapshotDetailResponse>(
      `/api/snapshots/${encodeURIComponent(selectedSnapshotId)}`,
    ).then(
      detail => { if (current) setSnapshotDetail(detail) },
      () => { if (current) setSnapshotDetail(null) },
    )
    return () => { current = false }
  }, [selectedSnapshotId, refreshSignal, snapshotRefresh])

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
      setFeedback(__t('dodano-zadanie-do-wspoldzielonego-planu-d3ulfy'))
    } catch (err) {
      setError(err instanceof Error ? err.message : __t('nie-udalo-sie-dodac-zadania-svlp3k'))
    } finally {
      setAddingTask(false)
    }
  }

  async function handleTaskStatus({ id, updatedAt }: TaskRecord, status: TaskStatus) {
    setError(null)
    try {
      await apiRequest(`/api/tasks/${encodeURIComponent(id)}`, {
        method: 'PATCH',
        body: { status, expectedUpdatedAt: updatedAt },
      })
      await loadAll()
    } catch (err) {
      if (err instanceof ApiRequestError && err.status === 409) {
        await loadAll(true)
        return
      }
      setError(err instanceof Error ? err.message : __t('nie-udalo-sie-zaktualizowac-statusu-lbu7q5'))
    }
  }

  async function handleTaskDelete({ id, updatedAt }: TaskRecord) {
    setError(null)
    try {
      const query = new URLSearchParams({ expectedUpdatedAt: updatedAt })
      await apiRequest(`/api/tasks/${encodeURIComponent(id)}?${query}`, { method: 'DELETE' })
      await loadAll()
    } catch (err) {
      if (err instanceof ApiRequestError && err.status === 409) {
        await loadAll(true)
        return
      }
      setError(err instanceof Error ? err.message : __t('nie-udalo-sie-usunac-zadania-nwfjrq'))
    }
  }

  async function openWorkspaceFile(relPath: string) {
    const request = ++fileRequest.current
    setFilePreview(null)
    setSelectedFilePath(relPath)
    setLoadingFile(true)
    setError(null)
    try {
      const res = await apiRequest<{ path: string; content: string; truncated: boolean; totalChars: number }>(
        `/api/workspace/file?path=${encodeURIComponent(relPath)}`,
      )
      if (request === fileRequest.current) setFilePreview(res)
    } catch (err) {
      if (request !== fileRequest.current) return
      setFilePreview(null)
      setError(err instanceof Error ? err.message : __t('nie-udalo-sie-odczytac-pliku-pzj38h'))
    } finally {
      if (request === fileRequest.current) setLoadingFile(false)
    }
  }

  const selectedSourceKind = sources.find(s => s.id === selectedSourceId)?.kind
  const browseRequest = useRef(0)
  const [submittedQuery, setSubmittedQuery] = useState('')
  useEffect(() => {
    if (tab === 'sources' && selectedSourceId && selectedSourceKind && selectedSourceKind !== 'mcp') {
      void handleBrowseSource(undefined, false, '')
    }
    return () => { browseRequest.current++ }
  }, [tab, selectedSourceId, selectedSourceKind])

  async function handleBrowseSource(e?: FormEvent, refresh = false, query = catalogQuery.trim()) {
    if (e) e.preventDefault()
    if (!selectedSourceId) return
    const request = ++browseRequest.current
    setBrowsingSource(true)
    setError(null)
    setFeedback(null)
    try {
      const res = await apiRequest<{ skills: CatalogBrowseItem[]; refreshFailed?: boolean; fetchedAt: string; cachedCount?: number; source?: SourceRecordView }>(
        `/api/sources/${encodeURIComponent(selectedSourceId)}/browse`,
        {
          method: 'POST',
          body: { query, refresh },
        },
      )
      if (request !== browseRequest.current) return
      const cachedCount = res.cachedCount
      if (cachedCount !== undefined) {
        sourceRevision.current++
        setSources(prev => prev.map(item => item.id === selectedSourceId
          ? { ...item, ...res.source, cachedCount, cachedAt: res.fetchedAt }
          : item))
      }
      setSubmittedQuery(query)
      setCatalogSkills(res.skills)
      if (res.refreshFailed) setError(__t('catalog-refresh-failed-cache', { 0: res.fetchedAt }))
      setFeedback(__t('znaleziono-0-pozycji-w-zrodle-7g7mrk', { 0: res.skills.length, 1: selectedSourceId }))
    } catch (err) {
      if (request !== browseRequest.current) return
      setError(err instanceof Error ? err.message : __t('nie-udalo-sie-pobrac-katalogu-ktbph2'))
    } finally {
      if (request === browseRequest.current) setBrowsingSource(false)
    }
  }

  async function handleImportSkill({ name, path }: CatalogBrowseItem) {
    if (!selectedSourceId) return
    setImportingName(name)
    setError(null)
    setFeedback(null)
    try {
      await apiRequest(`/api/sources/${encodeURIComponent(selectedSourceId)}/import`, {
        method: 'POST',
        body: { name, path, query: submittedQuery, overwrite: false },
      })
      setFeedback(__t('zaimportowano-skill-0-do-lokalnej-fgpx6k', { 0: name }))
    } catch (err) {
      setError(err instanceof Error ? err.message : __t('nie-udalo-sie-zaimportowac-skilla-g39o6t'))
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
      setSnapshotRefresh(value => value + 1)
      setFeedback(__t('utworzono-i-podpisano-ed25519-punkt-kontrolny-0-t6n4ps', { 0: res.snapshot.id }))
    } catch (err) {
      setError(err instanceof Error ? err.message : __t('nie-udalo-sie-utworzyc-punktu-xw566r'))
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
          ? __t('zweryfikowano-podpis-ed25519-punktu-0-hit8ym', { 0: snapId })
          : __t('weryfikacja-0-wykryla-naruszenie-integralnosci-4e4123', { 0: snapId }),
      )
    } catch (err) {
      setError(err instanceof Error ? err.message : __t('nie-udalo-sie-zweryfikowac-podpisu-y5qud3'))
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
      setSnapshotRefresh(value => value + 1)
      setFeedback(
        __t('przywrocono-graf-pamieci-i-skille-0r3g1m', { 0: res.restoredSnapshot.id, 1: res.safetyBackupSnapshot.id }),
      )
    } catch (err) {
      setError(err instanceof Error ? err.message : __t('nie-udalo-sie-przywrocic-punktu-kum4t8'))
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
      setError(err instanceof Error ? err.message : __t('nie-udalo-sie-zapisac-ustawien-reh6ya'))
    } finally {
      setSavingSnapConfig(false)
    }
  }

  async function handleDeleteSnapshot(snapId: string) {
    setError(null)
    try {
      await apiRequest(`/api/snapshots/${encodeURIComponent(snapId)}`, { method: 'DELETE' })
      setSelectedSnapshotId(current => current === snapId ? null : current)
      await loadAll()
    } catch (err) {
      setError(err instanceof Error ? err.message : __t('nie-udalo-sie-usunac-punktu-o8lraf'))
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
      setFeedback(__t('utworzono-cel-0-1-kryteriow-s85q96', { 0: res.goal.title, 1: res.goal.criteria.length }))
    } catch (err) {
      setError(err instanceof Error ? err.message : __t('nie-udalo-sie-utworzyc-celu-lbdr2t'))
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
          ? __t('cel-0-osiagniety-1-2-0l5iew', { 0: res.goal.title, 1: res.passedCount, 2: res.totalCount })
          : __t('zweryfikowano-0-1-2-kryteriow-aoykq7', { 0: res.goal.title, 1: res.passedCount, 2: res.totalCount, 3: res.progressPct }),
      )
    } catch (err) {
      setError(err instanceof Error ? err.message : __t('nie-udalo-sie-zweryfikowac-celu-cq9g5j'))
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
        setFeedback(__t('skopiowano-aktualny-zweryfikowany-brief-mcp-fwxy3n'))
      }
      await loadAll()
    } catch (err) {
      setError(err instanceof Error ? err.message : __t('nie-udalo-sie-wygenerowac-briefu-ur80ow'))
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
            evidence: nextStatus === 'passed' ? __t('zatwierdzone-recznie-przez-operatora-evo177') : null,
          },
        },
      })
      await loadAll()
    } catch (err) {
      setError(err instanceof Error ? err.message : __t('nie-udalo-sie-zaktualizowac-kryterium-3cgs9o'))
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
      setError(err instanceof Error ? err.message : __t('nie-udalo-sie-zmienic-statusu-us86pa'))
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
      setFeedback(__t('zapisano-wpis-w-dzienniku-postepow-s12zdk'))
    } catch (err) {
      setError(err instanceof Error ? err.message : __t('nie-udalo-sie-zapisac-wpisu-nxaga2'))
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
      setError(err instanceof Error ? err.message : __t('nie-udalo-sie-usunac-celu-aczo3t'))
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
      <div className="flex flex-wrap items-center justify-between gap-4 border-b border-line pb-3">
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => setTab('goals')}
            className={`inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium max-w-full rounded-md whitespace-normal text-left cursor-pointer sm:whitespace-nowrap ${
              tab === 'goals'
                ? 'bg-accent text-on-accent'
                : 'bg-surface border border-line text-ink'
            }`}
          >
            <Target className="w-3.5 h-3.5" /> {__t('cele-i-weryfikacja-68h7dl')}{goals.length})
          </button>
          <button
            type="button"
            onClick={() => setTab('tasks')}
            className={`inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium max-w-full rounded-md whitespace-normal text-left cursor-pointer sm:whitespace-nowrap ${
              tab === 'tasks'
                ? 'bg-accent text-on-accent'
                : 'bg-surface border border-line text-ink'
            }`}
          >
            <ListTodo className="w-3.5 h-3.5" /> {__t('zadania-i-przekazania-2togp4')}{tasks.length})
          </button>
          <button
            type="button"
            onClick={() => setTab('snapshots')}
            className={`inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium max-w-full rounded-md whitespace-normal text-left cursor-pointer sm:whitespace-nowrap ${
              tab === 'snapshots'
                ? 'bg-accent text-on-accent'
                : 'bg-surface border border-line text-ink'
            }`}
          >
            <Lock className="w-3.5 h-3.5" /> {__t('auto-snapshoty-ed25519-0-x7k2mv', { 0: snapshots.length })}
          </button>
          <button
            type="button"
            onClick={() => setTab('files')}
            className={`inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium max-w-full rounded-md whitespace-normal text-left cursor-pointer sm:whitespace-nowrap ${
              tab === 'files'
                ? 'bg-accent text-on-accent'
                : 'bg-surface border border-line text-ink'
            }`}
          >
            <FileText className="w-3.5 h-3.5" /> {__t('pliki-robocze-nl2gdc')}{files.length})
          </button>
          <button
            type="button"
            onClick={() => setTab('sources')}
            className={`inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium max-w-full rounded-md whitespace-normal text-left cursor-pointer sm:whitespace-nowrap ${
              tab === 'sources'
                ? 'bg-accent text-on-accent'
                : 'bg-surface border border-line text-ink'
            }`}
          >
            <Globe className="w-3.5 h-3.5" /> {__t('katalogi-skilli-0-q8v3nw', { 0: sources.length })}
          </button>
          <button
            type="button"
            onClick={() => setTab('sweeper')}
            className={`inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium max-w-full rounded-md whitespace-normal text-left cursor-pointer sm:whitespace-nowrap ${
              tab === 'sweeper'
                ? 'bg-accent text-on-accent'
                : 'bg-surface border border-accent/40 text-accent'
            }`}
          >
            <Sparkles className="w-3.5 h-3.5" /> {__t('ephemeral-memory-sweeper-idle-archiver-iqw82h')}{' '}</button>
        </div>

        <button
          type="button"
          onClick={() => void loadAll()}
          className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-md border border-line hover:bg-raised whitespace-nowrap shrink-0 cursor-pointer"
        >
          <RefreshCw className="w-3.5 h-3.5" /> {__t('odswiez-rx68qi')}{' '}</button>
      </div>

      {error && (
        <ListState
          kind="error"
          message={safeErrorMessage(error, __t('r352.error.none'))}
          onAction={() => void loadAll()}
        />
      )}
      {feedback && (
        <div className="p-3 rounded-md bg-ok-soft border border-ok text-xs text-ink">
          {feedback}
        </div>
      )}

      {loading && tasks.length === 0 && files.length === 0 ? (
        <div className="h-48 rounded-lg bg-surface border border-line animate-pulse" />
      ) : null}

      {/* TAB 0: Verifiable Goals & Execution Briefs */}
      {tab === 'goals' && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
          {/* Left: Goal List + Create Goal Form */}
          <div className="lg:col-span-5 space-y-5">
            <section className="bg-surface border border-line rounded-lg overflow-hidden">
              <div className="px-4 py-3 border-b border-line flex items-center justify-between gap-2">
                <div>
                  <h2 className="text-sm font-semibold">{__t('zdefiniowane-cele-jye9vd')}{goals.length})</h2>
                  <p className="text-xs text-muted-ink">
                    {__t('zasob-mcp-dh6bii')}{' '}<span className="font-mono">agentenv://goals</span> · Prompt:{' '}
                    <span className="font-mono">goal_execution_brief</span>
                  </p>
                </div>
              </div>
              {goals.length === 0 ? (
                <div className="p-4">
                  <ListState
                    kind="empty"
                    message={__t('r352.empty.none')}
                    actionLabel={__t('r352.action.refresh')}
                    onAction={() => void loadAll()}
                  />
                </div>
              ) : (
                <div className="divide-y divide-line">
                  {goals.map((g) => {
                    const passed = g.criteria.filter((c) => c.status === 'passed').length
                    return (
                      <div
                        key={g.id}
                        onClick={() => setSelectedGoalId(g.id)}
                        className={`px-4 py-3 cursor-pointer transition-colors space-y-1.5 ${
                          selectedGoalId === g.id
                            ? 'bg-accent-soft/70'
                            : 'hover:bg-raised'
                        }`}
                      >
                        <div className="flex items-center justify-between gap-2">
                          <span className="text-xs font-semibold truncate">{g.title}</span>
                          <span
                            className={`text-xs font-mono shrink-0 ${
                              g.status === 'achieved'
                                ? 'text-ok font-semibold'
                                : g.status === 'blocked'
                                  ? 'text-danger font-semibold'
                                  : 'text-accent'
                            }`}
                          >
                            {GOAL_STATUS_LABEL[g.status]}
                          </span>
                        </div>
                        <div className="flex items-center justify-between gap-2 text-xs text-muted-ink font-mono tabular-nums">
                          <span>
                            {GOAL_PRIORITY_LABEL[g.priority]} · {passed}/{g.criteria.length} kryt.
                          </span>
                          <span>{g.progressPct}%</span>
                        </div>
                        <div className="h-1.5 w-full rounded-sm bg-raised overflow-hidden">
                          <div
                            className={`h-full transition-all ${
                              g.status === 'achieved'
                                ? 'bg-ok'
                                : g.status === 'blocked'
                                  ? 'bg-danger'
                                  : 'bg-accent'
                            }`}
                            style={{ width: `${g.progressPct}%` }}
                          />
                        </div>
                        {g.nextAction && (
                          <p className="text-xs text-ink truncate">
                            {__t('nastepny-krok-0r5ue4')}{' '}{g.nextAction}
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
              className="bg-surface border border-line rounded-lg p-4 space-y-3"
            >
              <h2 className="text-sm font-semibold">{__t('nowy-cel-z-weryfikacja-kryteriow-uiznwc')}</h2>
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
                <div className="sm:col-span-2">
                  <label htmlFor="goal-title" className="block text-xs text-ink mb-1">
                    {__t('nazwa-celu-yl6i2d')}</label>
                  <input aria-label={__t('nazwa-celu-yl6i2d')}
                    id="goal-title"
                    required
                    value={goalTitle}
                    onChange={(e) => setGoalTitle(e.target.value)}
                    placeholder={__t('np-wdrozyc-modul-platnosci-i-dlwp3f')}
                    className="w-full px-3 py-1.5 text-xs rounded-md bg-raised border border-line"
                  />
                </div>
                <div>
                  <label htmlFor="goal-priority" className="block text-xs text-ink mb-1">
                    {__t('priorytet-6zsmwr')}</label>
                  <select aria-label={__t('priorytet-6zsmwr')}
                    id="goal-priority"
                    value={goalPriority}
                    onChange={(e) => setGoalPriority(e.target.value as GoalPriority)}
                    className="w-full px-2.5 py-1.5 text-xs rounded-md bg-raised border border-line"
                  >
                    <option value="critical">{__t('krytyczny-w0haow')}</option>
                    <option value="high">{__t('wysoki-iu62rz')}</option>
                    <option value="medium">{__t('sredni-adluh1')}</option>
                    <option value="low">{__t('niski-djtyad')}</option>
                  </select>
                </div>
              </div>

              <div>
                <label htmlFor="goal-objective" className="block text-xs text-ink mb-1">
                  {__t('opis-celu-co-ma-zostac-ujd78y')}</label>
                <textarea aria-label={__t('opis-celu-co-ma-zostac-ujd78y')}
                  id="goal-objective"
                  required
                  rows={2}
                  value={goalObjective}
                  onChange={(e) => setGoalObjective(e.target.value)}
                  placeholder={__t('konkretny-rezultat-biznesowy-lub-techniczny-ahy7kb')}
                  className="w-full px-3 py-1.5 text-xs rounded-md bg-raised border border-line"
                />
              </div>

              <div className="space-y-2 pt-1 border-t border-line">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-xs font-medium text-ink">
                    {__t('kryteria-weryfikacji-he0dyk')}{draftCriteria.length})
                  </span>
                  <button
                    type="button"
                    onClick={() =>
                      setDraftCriteria((prev) => [
                        ...prev,
                        { title: '', kind: 'memory_key', target: '', expectedText: '' },
                      ])
                    }
                    className="text-xs text-accent hover:underline cursor-pointer"
                  >
                    {__t('dodaj-kryterium-rtrwq2')}</button>
                </div>
                {draftCriteria.map((crit, idx) => (
                  <div
                    key={idx}
                    className="p-2.5 rounded-md bg-raised border border-line space-y-2"
                  >
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                      <input
                        value={crit.title}
                        onChange={(e) =>
                          setDraftCriteria((prev) =>
                            prev.map((item, i) => (i === idx ? { ...item, title: e.target.value } : item)),
                          )
                        }
                        placeholder={__t('opis-kryterium-np-zapisano-architekture-izkiup')}
                        className="px-2.5 py-1.5 text-xs rounded-md bg-surface border border-line"
                      />
                      <select
                        aria-label={__t('ui.criterionKind')}
                        value={crit.kind}
                        onChange={(e) =>
                          setDraftCriteria((prev) =>
                            prev.map((item, i) =>
                              i === idx ? { ...item, kind: e.target.value as GoalCriterionKind } : item,
                            ),
                          )
                        }
                        className="px-2.5 py-1.5 text-xs rounded-md bg-surface border border-line"
                      >
                        <option value="file_exists">{__t('plik-istnieje-file-exists-xq8x4g')}</option>
                        <option value="memory_key">{__t('klucz-pamieci-memory-key-w5e7em')}</option>
                        <option value="skill_exists">{__t('skill-istnieje-skill-exists-fbu7qw')}</option>
                        <option value="task_done">{__t('zadanie-done-task-done-81b0ke')}</option>
                        <option value="eval_passed">{__t('eval-zaliczony-eval-passed-x5ry2s')}</option>
                        <option value="manual">{__t('kryterium-reczne-manual-ozcich')}</option>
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
                              ? __t('sciezka-pliku-np-src-auth-85bxr8')
                              : crit.kind === 'memory_key'
                                ? __t('klucz-pamieci-np-plan-auth-iwfokx')
                                : crit.kind === 'skill_exists'
                                  ? __t('slug-skilla-rbj4u6')
                                  : __t('id-zadania-lub-zestawu-eval-9k5vq6')
                          }
                          className="px-2.5 py-1.5 text-xs font-mono rounded-md bg-surface border border-line"
                        />
                        {(crit.kind === 'file_exists' || crit.kind === 'memory_key' || crit.kind === 'skill_exists') && (
                          <input
                            value={crit.expectedText}
                            onChange={(e) =>
                              setDraftCriteria((prev) =>
                                prev.map((item, i) => (i === idx ? { ...item, expectedText: e.target.value } : item)),
                              )
                            }
                            placeholder={__t('opcjonalny-oczekiwany-tekst-ht1acr')}
                            className="px-2.5 py-1.5 text-xs font-mono rounded-md bg-surface border border-line"
                          />
                        )}
                      </div>
                    )}
                  </div>
                ))}
              </div>

              <label className="inline-flex items-center gap-2 text-xs text-ink cursor-pointer">
                <input
                  type="checkbox"
                  checked={goalCreateTasks}
                  onChange={(e) => setGoalCreateTasks(e.target.checked)}
                />
                <span>{__t('automatycznie-utworz-powiazane-zadania-z-w1dhmp')}</span>
              </label>

              <div className="flex justify-end">
                <button
                  type="submit"
                  disabled={goalBusy === 'create'}
                  className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-medium rounded-md bg-accent hover:bg-accent text-on-accent disabled:grayscale disabled:cursor-not-allowed whitespace-nowrap shrink-0 cursor-pointer"
                >
                  <Plus className="w-3.5 h-3.5" />
                  <span>{goalBusy === 'create' ? __t('zapisywanie-ara9b5') : __t('utworz-cel-jbs152')}</span>
                </button>
              </div>
            </form>
          </div>

          {/* Right: Selected Goal Workbench */}
          <section className="lg:col-span-7 bg-surface border border-line rounded-lg p-5 space-y-5">
            {!selectedGoal ? (
              <div className="text-xs text-muted-ink flex items-center gap-2">
                <Target className="w-4 h-4 shrink-0" />
                <span>{__t('wybierz-cel-z-listy-po-5ohqbi')}</span>
              </div>
            ) : (
              <>
                <div className="pb-4 border-b border-line space-y-3">
                  <div className="flex flex-wrap items-start justify-between gap-3">
                    <div className="space-y-1">
                      <h2 className="text-base font-semibold">{selectedGoal.title}</h2>
                      <p className="text-xs text-ink">{selectedGoal.objective}</p>
                      <p className="text-xs font-mono tabular-nums text-muted-ink">
                        ID: {selectedGoal.id} {__t('priorytet-3i9mkw')}{' '}{GOAL_PRIORITY_LABEL[selectedGoal.priority]} {__t('postep-l2uon1')}{' '}
                        {selectedGoal.progressPct}% · URI: agentenv://goals/{selectedGoal.id}
                      </p>
                    </div>
                    <div className="flex flex-wrap items-center gap-2">
                      <select
                        aria-label={__t('status-celu-o3wd6a')}
                        value={selectedGoal.status}
                        disabled={goalBusy === selectedGoal.id}
                        onChange={(e) => void handleGoalStatusChange(selectedGoal.id, e.target.value as GoalStatus)}
                        className="px-2.5 py-1.5 text-xs font-mono rounded-md bg-raised border border-line"
                      >
                        <option value="active">{__t('aktywny-0j96de')}</option>
                        <option value="achieved">{__t('osiagniety-29pbhl')}</option>
                        <option value="blocked">{__t('zablokowany-0sp2f0')}</option>
                        <option value="paused">{__t('wstrzymany-hrmd53')}</option>
                        <option value="archived">ZARCHIWIZOWANY</option>
                      </select>
                      <button
                        type="button"
                        disabled={goalBusy === selectedGoal.id}
                        onClick={() => void handleVerifyGoal(selectedGoal.id)}
                        className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-md bg-ok hover:bg-ok text-on-accent disabled:grayscale disabled:cursor-not-allowed whitespace-nowrap shrink-0 cursor-pointer"
                      >
                        <CheckCircle2 className="w-3.5 h-3.5" />
                        <span>{goalBusy === selectedGoal.id ? __t('weryfikacja-8wwdqf') : __t('weryfikuj-na-zywo-xr8wqr')}</span>
                      </button>
                      <button
                        type="button"
                        disabled={goalBusy === `brief:${selectedGoal.id}`}
                        onClick={() => void handleCopyGoalBrief(selectedGoal.id)}
                        className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs rounded-md border border-line hover:bg-raised whitespace-nowrap shrink-0 cursor-pointer"
                      >
                        {copiedGoalBriefId === selectedGoal.id ? (
                          <>
                            <Check className="w-3.5 h-3.5 text-ok" /> {__t('skopiowano-brief-f8ob9n')}{' '}</>
                        ) : (
                          <>
                            <Copy className="w-3.5 h-3.5" /> {__t('kopiuj-brief-mcp-7y6o7z')}{' '}</>
                        )}
                      </button>
                      <button
                        type="button"
                        disabled={goalBusy === selectedGoal.id}
                        onClick={() => void handleDeleteGoal(selectedGoal.id)}
                        className="p-1.5 rounded-md border border-line text-ink hover:bg-danger-soft cursor-pointer"
                        aria-label={__t('usun-cel-yhgyko')}
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  </div>

                  {selectedGoal.nextAction && (
                    <div className="px-3 py-2 rounded-md bg-raised border border-line text-xs">
                      <span className="font-semibold text-accent">{__t('zalecany-nastepny-krok-zxtas7')}</span>
                      <span className="text-ink">{selectedGoal.nextAction}</span>
                    </div>
                  )}
                </div>

                {/* Criteria Checklist */}
                <div className="space-y-2">
                  <div className="flex items-center justify-between gap-2">
                    <h4 className="text-xs font-semibold uppercase tracking-wide text-muted-ink">
                      {__t('kryteria-akceptacji-j7cn0x')}{selectedGoal.criteria.filter((c) => c.status === 'passed').length}/
                      {selectedGoal.criteria.length})
                    </h4>
                    <button
                      type="button"
                      onClick={() => onNavigate('dojo')}
                      className="text-xs text-accent hover:underline cursor-pointer"
                    >
                      {__t('otworz-poligon-dojo-e8tdoh')}</button>
                  </div>

                  {selectedGoal.criteria.length === 0 ? (
                    <p className="text-xs text-muted-ink">
                      {__t('brak-kryteriow-dodaj-kryteria-przez-dcreol')}{' '}<span className="font-mono">goal_update</span>.
                    </p>
                  ) : (
                    <div className="divide-y divide-line border border-line rounded-md">
                      {selectedGoal.criteria.map((c) => (
                        <div key={c.id} className="px-3.5 py-2.5 flex items-start justify-between gap-3">
                          <div className="min-w-0 space-y-0.5">
                            <div className="flex flex-wrap items-center gap-2">
                              <span
                                className={`text-xs font-mono font-semibold ${
                                  c.status === 'passed'
                                    ? 'text-ok'
                                    : c.status === 'failed'
                                      ? 'text-danger'
                                      : 'text-warn'
                                }`}
                              >
                                {c.status === 'passed' ? 'ZALICZONE' : c.status === 'failed' ? 'NIEZALICZONE' : __t('oczekuje-h12qib')}
                              </span>
                              <span className="text-xs font-medium">{c.title}</span>
                            </div>
                            <p className="text-xs font-mono text-muted-ink">
                              {CRITERION_KIND_LABEL[c.kind]}
                              {c.target ? __t('cel-0-fljn9o', { 0: c.target }) : ''}
                              {c.expectedText ? __t('wzorzec-0-q1uvpq', { 0: c.expectedText }) : ''}
                            </p>
                            {c.evidence && (
                              <p className="text-xs text-ink break-words">
                                {__t('dowod-r15m9o')}{' '}{c.evidence}
                              </p>
                            )}
                          </div>
                          {c.kind === 'manual' && (
                            <button
                              type="button"
                              disabled={goalBusy === selectedGoal.id}
                              onClick={() => void handleToggleManualCriterion(selectedGoal, c.id, c.status)}
                              className="px-2.5 py-1 text-xs rounded-md border border-line hover:bg-raised whitespace-nowrap shrink-0 cursor-pointer"
                            >
                              {c.status === 'passed' ? __t('cofnij-406bi8') : __t('zatwierdz-xqyspp')}
                            </button>
                          )}
                        </div>
                      ))}
                    </div>
                  )}
                </div>

                {/* Decision & Progress Log */}
                <div className="pt-4 border-t border-line space-y-3">
                  <h4 className="text-xs font-semibold uppercase tracking-wide text-muted-ink">
                    {__t('dziennik-postepow-decyzji-i-blokerow-6iipfg')}{selectedGoal.checkpoints.length})
                  </h4>
                  <form onSubmit={(e) => void handleAddGoalCheckpoint(e, selectedGoal.id)} className="space-y-2">
                    <div className="grid grid-cols-1 sm:grid-cols-4 gap-2">
                      <select aria-label={__t('status-celu-o3wd6a')}
                        value={checkpointKind}
                        onChange={(e) => setCheckpointKind(e.target.value as 'progress' | 'decision' | 'blocker')}
                        className="px-2.5 py-1.5 text-xs rounded-md bg-raised border border-line"
                      >
                        <option value="progress">{__t('postep-zzho9q')}</option>
                        <option value="decision">{__t('decyzja-cujg21')}</option>
                        <option value="blocker">{__t('bloker-72gmae')}</option>
                      </select>
                      <input
                        required
                        value={checkpointSummary}
                        onChange={(e) => setCheckpointSummary(e.target.value)}
                        placeholder={__t('co-ustalono-zrobiono-lub-co-fz8p8z')}
                        className="sm:col-span-3 px-3 py-1.5 text-xs rounded-md bg-raised border border-line"
                      />
                    </div>
                    <div className="flex flex-wrap items-center gap-2">
                      <input
                        value={checkpointNextStep}
                        onChange={(e) => setCheckpointNextStep(e.target.value)}
                        placeholder={__t('opcjonalny-nastepny-krok-dla-kolejnej-v14vpk')}
                        className="flex-1 min-w-[200px] px-3 py-1.5 text-xs rounded-md bg-raised border border-line"
                      />
                      <button
                        type="submit"
                        disabled={goalBusy === `chk:${selectedGoal.id}`}
                        className="px-3.5 py-1.5 text-xs font-medium rounded-md bg-accent hover:bg-accent text-on-accent disabled:grayscale disabled:cursor-not-allowed whitespace-nowrap shrink-0 cursor-pointer"
                      >
                        {__t('zapisz-wpis-h3l8y9')}</button>
                    </div>
                  </form>

                  {selectedGoal.checkpoints.length > 0 && (
                    <div className="divide-y divide-line border border-line rounded-md max-h-56 overflow-y-auto">
                      {selectedGoal.checkpoints.map((ch) => (
                        <div key={ch.id} className="px-3.5 py-2 text-xs space-y-0.5">
                          <div className="flex items-center justify-between gap-2 text-xs font-mono">
                            <span
                              className={
                                ch.kind === 'blocker'
                                  ? 'text-danger font-semibold'
                                  : ch.kind === 'verification'
                                    ? 'text-ok font-semibold'
                                    : ch.kind === 'decision'
                                      ? 'text-accent font-semibold'
                                      : 'text-ink'
                              }
                            >
                              {ch.kind.toUpperCase()} · {ch.agent}
                            </span>
                            <span className="text-muted-ink tabular-nums">{formatTimestamp(ch.createdAt)}</span>
                          </div>
                          <p className="text-ink">{ch.summary}</p>
                          {ch.nextStep && (
                            <p className="text-xs text-muted-ink">{__t('nastepnie-8rnpzk')}{' '}{ch.nextStep}</p>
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
              className="bg-surface border border-line rounded-lg p-4 space-y-3"
            >
              <h2 className="text-sm font-semibold">{__t('nowe-zadanie-we-wspoldzielonym-planie-uti0fb')}</h2>
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                <input
                  type="text"
                  value={taskTitle}
                  onChange={(e) => setTaskTitle(e.target.value)}
                  placeholder={__t('tytul-zadania-np-zweryfikowac-eval-t40xur')}
                  className="sm:col-span-2 px-3 py-2 text-xs rounded-md bg-raised border border-line"
                />
                <button
                  type="submit"
                  disabled={addingTask || !taskTitle.trim()}
                  className="inline-flex items-center justify-center gap-1.5 px-3 py-2 text-xs font-medium rounded-md bg-accent hover:bg-accent text-on-accent disabled:grayscale disabled:cursor-not-allowed whitespace-nowrap cursor-pointer"
                >
                  <Plus className="w-3.5 h-3.5" /> {__t('dodaj-zadanie-1ybhll')}{' '}</button>
              </div>
              <input
                type="text"
                value={taskNote}
                onChange={(e) => setTaskNote(e.target.value)}
                placeholder={__t('opcjonalna-notatka-kontekstowa-dla-kolejnej-ltno5l')}
                className="w-full px-3 py-2 text-xs rounded-md bg-raised border border-line"
              />
            </form>

            <section className="bg-surface border border-line rounded-lg">
              <div className="px-4 py-3 border-b border-line flex flex-wrap items-center justify-between gap-2">
                <h2 className="text-sm font-semibold">{__t('lista-zadan-agkj92')}{filteredTasks.length})</h2>
                <div className="flex items-center gap-1">
                  {(['all', 'todo', 'doing', 'done', 'dropped'] as const).map((st) => (
                    <button
                      key={st}
                      type="button"
                      onClick={() => setTaskStatusFilter(st)}
                      className={`px-2 py-1 text-xs rounded cursor-pointer ${
                        taskStatusFilter === st
                          ? 'bg-raised text-ink font-medium'
                          : 'text-ink hover:bg-raised'
                      }`}
                    >
                      {st === 'all' ? __t('wszystkie-h9h1as') : STATUS_LABEL[st]}
                    </button>
                  ))}
                </div>
              </div>

              {filteredTasks.length === 0 ? (
                <div className="p-4">
                  <ListState
                    kind="empty"
                    message={__t('r352.empty.none')}
                    actionLabel={__t('r352.action.refresh')}
                    onAction={() => void loadAll()}
                  />
                </div>
              ) : (
                <div className="divide-y divide-line">
                  {filteredTasks.map((t) => (
                    <div key={t.id} className="p-4 flex flex-wrap items-start justify-between gap-3">
                      <div className="min-w-0 flex-1 space-y-1">
                        <div className="flex items-center gap-2">
                          {t.status === 'done' ? (
                            <CheckCircle2 className="w-4 h-4 text-ok shrink-0" />
                          ) : null}
                          <p className={`text-sm font-medium ${t.status === 'done' ? 'line-through text-muted-ink' : ''}`}>
                            {t.title}
                          </p>
                        </div>
                        {t.note && <p className="text-xs text-ink">{t.note}</p>}
                        <p className="text-xs text-muted-ink font-mono">
                          {t.id} {__t('autor-7nykol')}{' '}{t.agent} · {formatTimestamp(t.updatedAt)}
                        </p>
                      </div>

                      <div className="flex min-w-0 flex-wrap items-center gap-2">
                        <select
                          aria-label={__t('status-zadania-0-m3rzhj', { 0: t.title })}
                          value={t.status}
                          onChange={(e) => void handleTaskStatus(t, e.target.value as TaskStatus)}
                          className="px-2 py-1 text-xs rounded border border-line bg-raised"
                        >
                          <option value="todo">{__t('do-zrobienia-esru3d')}</option>
                          <option value="doing">{__t('w-trakcie-qw0onb')}</option>
                          <option value="done">{__t('ukonczone-moajq9')}</option>
                          <option value="dropped">{__t('porzucone-ndc0x0')}</option>
                        </select>
                        <button
                          type="button"
                          onClick={() => void handleTaskDelete(t)}
                          aria-label={__t('usun-zadanie-0-boaaao', { 0: t.title })}
                          className="p-1.5 rounded text-muted-ink hover:text-danger cursor-pointer"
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
            <section className="bg-surface border border-line rounded-lg">
              <div className="px-4 py-3 border-b border-line flex items-center justify-between gap-2">
                <h2 className="text-sm font-semibold">{__t('przekazania-miedzysesyjne-handovers-dv89p3')}</h2>
                <span className="text-xs font-mono tabular-nums text-muted-ink">{handovers.length}</span>
              </div>

              {handovers.length === 0 ? (
                <div className="p-4">
                  <ListState
                    kind="empty"
                    message={__t('r352.empty.none')}
                    actionLabel={__t('r352.action.refresh')}
                    onAction={() => void loadAll()}
                  />
                </div>
              ) : (
                <div className="divide-y divide-line max-h-[640px] overflow-y-auto">
                  {handovers.map((h) => (
                    <div key={h.id} className="p-4 space-y-2">
                      <div className="flex items-start justify-between gap-2">
                        <p className="text-sm font-medium">{h.title}</p>
                        <span className="text-xs font-mono text-muted-ink shrink-0">{h.sessionId}</span>
                      </div>
                      {h.summary && <p className="text-xs text-ink leading-relaxed">{h.summary}</p>}
                      {Array.isArray(h.done) && h.done.length > 0 && (
                        <div className="text-xs">
                          <span className="font-medium text-ok">{__t('wykonano-3kwiw5')}</span>{' '}
                          <span className="text-ink">{h.done.join(' · ')}</span>
                        </div>
                      )}
                      {Array.isArray(h.next) && h.next.length > 0 && (
                        <div className="text-xs">
                          <span className="font-medium text-accent">{__t('nastepny-krok-0r5ue4')}</span>{' '}
                          <span className="text-ink">{h.next.join(' · ')}</span>
                        </div>
                      )}
                      {Array.isArray(h.blockers) && h.blockers.length > 0 && (
                        <div className="text-xs text-danger">
                          {__t('blokery-d58sed')}{' '}{h.blockers.join(' · ')}
                        </div>
                      )}
                      {Array.isArray(h.artifacts) && h.artifacts.length > 0 && (
                        <p className="text-xs font-mono text-muted-ink truncate">
                          {__t('artefakty-xa6720')}{' '}{h.artifacts.join(', ')}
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
          <div className="lg:col-span-5 bg-surface border border-line rounded-lg">
            <div className="p-3 border-b border-line space-y-2">
              <p className="text-xs font-mono text-muted-ink truncate" title={workspaceRoot}>
                {__t('katalog-j8hnvi')}{' '}{workspaceRoot || '.'}
              </p>
              <div className="relative">
                <Search className="w-3.5 h-3.5 text-muted-ink absolute left-3 top-2.5" />
                <input aria-label={__t('status-zadania-0-m3rzhj')}
                  type="search"
                  value={fileFilter}
                  onChange={(e) => setFileFilter(e.target.value)}
                  placeholder={__t('filtruj-sciezke-pliku-51cxdc')}
                  className="w-full pl-8 pr-3 py-1.5 text-xs rounded-md bg-raised border border-line"
                />
              </div>
            </div>

            <div className="divide-y divide-line max-h-[560px] overflow-y-auto">
              {filteredFiles.map((entry) => (
                <button
                  key={entry.path}
                  type="button"
                  disabled={entry.type === 'directory'}
                  onClick={() => entry.type === 'file' && void openWorkspaceFile(entry.path)}
                  className={`w-full px-3.5 py-2 text-left text-xs flex items-center justify-between gap-2 ${
                    entry.type === 'directory'
                      ? 'text-muted-ink bg-raised/50 cursor-default'
                      : selectedFilePath === entry.path
                        ? 'bg-accent-soft text-accent font-medium cursor-pointer'
                        : 'hover:bg-raised cursor-pointer'
                  }`}
                >
                  <span className="inline-flex items-center gap-2 min-w-0 font-mono truncate">
                    {entry.type === 'directory' ? (
                      <Folder className="w-3.5 h-3.5 text-warn shrink-0" />
                    ) : (
                      <FileText className="w-3.5 h-3.5 text-muted-ink shrink-0" />
                    )}
                    <span className="truncate">{entry.path}</span>
                  </span>
                  {entry.type === 'file' && (
                    <span className="font-mono tabular-nums text-muted-ink shrink-0">{entry.size} B</span>
                  )}
                </button>
              ))}
            </div>
          </div>

          <div className="lg:col-span-7 bg-surface border border-line rounded-lg">
            <div className="px-4 py-3 border-b border-line flex items-center justify-between gap-4">
              <span className="text-xs font-mono font-medium truncate">
                {filePreview ? filePreview.path : __t('podglad-pliku-roboczego-tylko-bezpieczne-itu06y')}
              </span>
              {filePreview && (
                <span className="text-xs font-mono tabular-nums text-muted-ink shrink-0">
                  {filePreview.totalChars} {__t('znakow-0rdmrv')}{filePreview.truncated ? __t('przycieto-podglad-do-40-kb-1b2eqy') : ''}
                </span>
              )}
            </div>
            <div className="p-4">
              {loadingFile ? (
                <p className="text-xs text-muted-ink">{__t('wczytywanie-zawartosci-f6zwfa')}</p>
              ) : filePreview ? (
                <pre tabIndex={0} className="p-3 rounded-md bg-raised text-ink text-xs font-mono overflow-auto max-h-[540px] leading-relaxed">
                  {filePreview.content}
                </pre>
              ) : (
                <p className="text-xs text-muted-ink">
                  {__t('wybierz-plik-z-listy-po-rn8zxk')}</p>
              )}
            </div>
          </div>
        </div>
      )}

      {/* TAB 3: Remote Skill Sources Catalog */}
      {tab === 'sources' && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
          {skillSync && (
            <div className="lg:col-span-12 rounded-lg border border-line bg-surface px-4 py-3 text-xs font-mono text-muted-ink space-y-1">
              <p className="text-ink">
                {__t('catalog.sync.title')}{' · '}
                {!skillSync.enabled
                  ? __t('catalog.sync.disabled')
                  : skillSync.running
                    ? __t('catalog.sync.running')
                    : skillSync.lastRun
                      ? __t('catalog.sync.summary', {
                          fetched: skillSync.lastRun.fetched,
                          skipped: skillSync.lastRun.skipped,
                          errors: skillSync.lastRun.errors,
                          entries: skillSync.lastRun.entries,
                        })
                      : __t('catalog.sync.waiting')}
              </p>
              {skillSync.lastRun && (() => {
                const run = skillSync.lastRun
                const downloadedCount = run.downloaded ?? 0
                const rejectedCount = run.rejected ?? 0
                const rejectedItems = (run.sources ?? []).flatMap((source) =>
                  (source.rejectedSkills ?? []).map((item) => ({ source: source.label, ...item })),
                ).slice(0, 8)
                return (
                  <div data-skill-sync-downloads data-downloaded={downloadedCount} data-rejected={rejectedCount}>
                    <p>{__t('catalog.sync.downloads', { downloaded: downloadedCount, rejected: rejectedCount })}</p>
                    {rejectedItems.length > 0 && (
                      <ul className="space-y-0.5">
                        {rejectedItems.map((item, index) => (
                          <li key={`${item.source}-${item.name}-${index}`} className="break-words">
                            {__t('catalog.sync.rejectedReason', { source: item.source, name: item.name, reason: item.reason })}
                          </li>
                        ))}
                      </ul>
                    )}
                  </div>
                )
              })()}
              {skillSync.lastRun && (() => {
                const diff = skillSync.lastRun.diff ?? { added: 0, removed: 0, changed: 0 }
                const total = diff.added + diff.removed + diff.changed
                const sources = skillSync.lastRun.sources ?? []
                const baseline = sources.some((source) => source.diff?.baseline)
                if (total === 0 && baseline) {
                  return (
                    <p data-skill-sync-diff="baseline">
                      {__t('catalog.sync.diffBaseline', { count: skillSync.lastRun.entries })}
                    </p>
                  )
                }
                if (total === 0) {
                  return <p data-skill-sync-diff="empty">{__t('catalog.sync.diffEmpty')}</p>
                }
                const names = sources.flatMap((source) => {
                  const sourceDiff = source.diff
                  if (!sourceDiff) return []
                  return [
                    ...(sourceDiff.addedSkills ?? []).map((name) => `+${name}`),
                    ...(sourceDiff.removedSkills ?? []).map((name) => `-${name}`),
                    ...(sourceDiff.changedSkills ?? []).map((name) => `~${name}`),
                  ]
                }).slice(0, 20)
                return (
                  <div data-skill-sync-diff="changed" data-diff-added={diff.added} data-diff-removed={diff.removed} data-diff-changed={diff.changed}>
                    <p>
                      {__t('catalog.sync.diff', { added: diff.added, removed: diff.removed, changed: diff.changed })}
                    </p>
                    {names.length > 0 && (
                      <p className="break-words text-muted-ink">{names.join(' · ')}</p>
                    )}
                  </div>
                )
              })()}
              {skillSync.enabled && skillSync.nextRunAt && (
                <p>{__t('catalog.sync.nextRun', { at: formatTimestamp(skillSync.nextRunAt) })}</p>
              )}
            </div>
          )}
          <div className="lg:col-span-4 bg-surface border border-line rounded-lg divide-y divide-line">
            {sources.map((src) => (
              <button
                key={src.id}
                type="button"
                onClick={() => {
                  if (src.id === selectedSourceId) return
                  setCatalogQuery('')
                  setSelectedSourceId(src.id)
                  setCatalogSkills([])
                }}
                className={`w-full p-4 text-left transition-colors cursor-pointer ${
                  selectedSourceId === src.id
                    ? 'bg-accent-soft'
                    : 'hover:bg-raised'
                }`}
              >
                <div className="flex items-center justify-between gap-2">
                  <p className="text-sm font-medium">{src.label}</p>
                  <span className="text-xs font-mono text-muted-ink">{src.kind}</span>
                </div>
                <p className="text-xs font-mono text-muted-ink truncate mt-1">{src.target}</p>
                {src.cachedCount !== null && (
                  <p className="text-xs text-muted-ink mt-1 font-mono tabular-nums">
                    {__t('w-pamieci-podrecznej-ysjs3w')}{' '}{src.cachedCount} {__t('pozycji-isil4z')}{' '}</p>
                )}
                {src.schedule && (
                  <p className="text-xs text-muted-ink mt-1">
                    {src.schedule === 'scheduled' ? __t('catalog.schedule.auto')
                      : src.schedule === 'registry' ? __t('catalog.schedule.registry')
                      : src.schedule === 'custom' ? __t('catalog.schedule.custom')
                      : __t('catalog.schedule.disabled')}
                  </p>
                )}
                {src.cachedAt && (
                  <p className="text-xs text-muted-ink mt-1">{__t('catalog.lastSuccess', { 0: formatTimestamp(src.cachedAt) })}</p>
                )}
                {src.lastError && <p className="text-xs text-danger mt-1">{__t('catalog.syncError')}</p>}
              </button>
            ))}
          </div>

          <div className="lg:col-span-8 bg-surface border border-line rounded-lg p-5 space-y-4">
            {selectedSource ? (
              <>
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <div>
                    <h2 className="text-sm font-semibold">{selectedSource.label}</h2>
                    <p className="text-xs font-mono text-muted-ink">{selectedSource.target}</p>
                  </div>
                  <button
                    type="button"
                    onClick={() => onNavigate('skills')}
                    className="text-xs font-medium text-accent hover:underline cursor-pointer"
                  >
                    {__t('otworz-lokalne-skille-lf1uxy')}</button>
                </div>

                {selectedSource.kind === 'mcp' ? (
                  <p className="text-xs text-ink">
                    {__t('to-zrodlo-jest-oficjalnym-rejestrem-dnojgj')}{' '}<code className="font-mono">tool_search</code> {__t('w-poligonie-aby-wyszukac-zewnetrzne-7cksvh')}{' '}</p>
                ) : (
                  <form onSubmit={(e) => void handleBrowseSource(e, false)} className="flex flex-wrap gap-2">
                    <input
                      type="search"
                      value={catalogQuery}
                      onChange={(e) => setCatalogQuery(e.target.value)}
                      placeholder={
                        selectedSource.kind === 'skills-sh'
                          ? __t('wpisz-fraze-wyszukiwania-wymagana-dla-ww7s5t')
                          : __t('filtruj-skille-w-repozytorium-opcjonalnie-xvsb3y')
                      }
                      className="flex-1 min-w-[220px] px-3 py-2 text-xs rounded-md bg-raised border border-line"
                    />
                    <button
                      type="submit"
                      disabled={browsingSource}
                      className="px-3.5 py-2 text-xs font-medium rounded-md bg-accent hover:bg-accent text-on-accent disabled:grayscale disabled:cursor-not-allowed whitespace-nowrap cursor-pointer"
                    >
                      {browsingSource ? __t('pobieranie-yntykb') : __t('przegladaj-katalog-zrb9eg')}
                    </button>
                    <button
                      type="button"
                      disabled={browsingSource}
                      onClick={() => void handleBrowseSource(undefined, true)}
                      className="px-3 py-2 text-xs font-medium rounded-md border border-line hover:bg-raised whitespace-nowrap cursor-pointer"
                    >
                      {__t('odswiez-zrodlo-9tr2t2')}</button>
                  </form>
                )}

                {catalogSkills.length > 0 && (
                  <div className="divide-y divide-line border-t border-line pt-2">
                    {catalogSkills.map((item) => (
                      <div key={item.path ?? item.name} className="py-3 flex flex-wrap items-start justify-between gap-3">
                        <div className="min-w-0 flex-1">
                          <p className="text-sm font-medium">{item.name}</p>
                          <p className="text-xs text-ink mt-0.5">{item.description || item.path}</p>
                          <p className="text-xs font-mono text-muted-ink mt-1 truncate">{item.url}</p>
                        </div>
                        <button
                          type="button"
                          disabled={importingName === item.name}
                          onClick={() => void handleImportSkill(item)}
                          className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-md border border-line hover:bg-raised whitespace-nowrap shrink-0 cursor-pointer"
                        >
                          <Download className="w-3.5 h-3.5" />
                          {importingName === item.name ? 'Importowanie…' : __t('importuj-skill-eempga')}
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
          <section className="bg-surface border border-line rounded-lg p-5 space-y-4">
            <div className="flex flex-wrap items-start justify-between gap-4">
              <div className="space-y-1 max-w-2xl">
                <h2 className="text-sm font-semibold flex items-center gap-2">
                  <ShieldCheck className="w-4 h-4 text-ok shrink-0" />
                  {__t('kryptograficzne-punkty-kontrolne-auto-snapshot-lk1ybr')}{' '}</h2>
                <p className="text-xs text-ink">
                  {__t('automatyczny-zapis-i-podpis-cyfrowy-forqeu')}</p>
                {signingKeyInfo && (
                  <p className="text-xs font-mono text-muted-ink pt-0.5">
                    {__t('klucz-podpisujacy-gpobax')}{' '}{signingKeyInfo.keyId} {__t('odcisk-n2mbkj')}{' '}{signingKeyInfo.publicKeyFingerprint}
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
                    className="rounded border-line"
                  />
                  <span>{__t('auto-snapshot-aktywny-cswyoo')}</span>
                </label>
              )}
            </div>

            {snapshotConfig && (
              <div className="flex flex-wrap items-center justify-between gap-4 pt-3 border-t border-line text-xs">
                <div className="flex flex-wrap items-center gap-3">
                  <span className="text-muted-ink">{__t('wyzwalacze-kamieni-milowych-i3cq4k')}</span>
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
                        className={`px-2.5 py-1 rounded border text-xs font-medium transition-colors cursor-pointer ${
                          active
                            ? 'bg-accent/10 border-accent text-accent'
                            : 'bg-raised border-line text-muted-ink'
                        }`}
                      >
                        {MILESTONE_LABELS[ms]}
                      </button>
                    )
                  })}
                </div>

                <label className="inline-flex items-center gap-1.5 text-ink cursor-pointer">
                  <input
                    type="checkbox"
                    disabled={savingSnapConfig}
                    checked={snapshotConfig.dedupeIdenticalState}
                    onChange={(e) => void handleUpdateSnapshotConfig({ dedupeIdenticalState: e.target.checked })}
                    className="rounded border-line"
                  />
                  <span>{__t('pomijaj-duplikaty-bez-zmian-stanu-96770r')}</span>
                </label>
              </div>
            )}

            <form
              onSubmit={(e) => void handleCreateManualSnapshot(e)}
              className="flex flex-wrap items-center gap-2 pt-3 border-t border-line"
            >
              <input
                type="text"
                value={manualLabel}
                onChange={(e) => setManualLabel(e.target.value)}
                placeholder={__t('nazwa-recznego-punktu-kontrolnego-1ibric')}
                className="flex-1 min-w-[240px] px-3 py-2 text-xs rounded-md bg-raised border border-line"
              />
              <button
                type="submit"
                disabled={creatingSnapshot}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium rounded-md bg-accent hover:bg-accent text-on-accent disabled:grayscale disabled:cursor-not-allowed whitespace-nowrap cursor-pointer"
              >
                <Plus className="w-3.5 h-3.5" />
                {creatingSnapshot ? 'Podpisywanie…' : __t('zapisz-podpisany-snapshot-5w45xp')}
              </button>
            </form>
          </section>

          {/* Master-Detail: Checkpoints List -> Cryptographic Signature & Drift Inspector */}
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
            <div className="lg:col-span-5 bg-surface border border-line rounded-lg divide-y divide-line">
              {snapshots.length === 0 ? (
                <div className="p-6 text-xs text-muted-ink">
                  {__t('brak-zapisanych-punktow-kontrolnych-ukoncz-0q3fdd')}</div>
              ) : (
                snapshots.map((snap) => {
                  const selected = snap.id === selectedSnapshotId
                  return (
                    <div
                      key={snap.id}
                      className={`p-4 flex items-start justify-between gap-3 transition-colors ${
                        selected ? 'bg-accent-soft/70' : 'hover:bg-raised'
                      }`}
                    >
                      <button
                        type="button"
                        onClick={() => setSelectedSnapshotId(snap.id)}
                        className="flex-1 text-left min-w-0 cursor-pointer space-y-1"
                      >
                        <p className="text-xs font-semibold truncate">{snap.label}</p>
                        <p className="text-xs text-muted-ink">
                          {MILESTONE_LABELS[snap.milestone] ?? snap.milestone} · {formatTimestamp(snap.createdAt)}
                        </p>
                        <p className="text-xs font-mono tabular-nums text-muted-ink truncate">
                          {snap.id} · root {snap.envelope.stateRootHash.slice(0, 12)}{__t('pamiec-rdylm9')}{' '}{snap.counts.memories} {__t('krawedzie-gacyau')}{' '}{snap.counts.graphEdges} {__t('skille-cqqa1e')}{' '}{snap.counts.skills}
                        </p>
                      </button>

                      <button
                        type="button"
                        aria-label={__t('usun-snapshot-0-vwelh2', { 0: snap.id })}
                        onClick={() => void handleDeleteSnapshot(snap.id)}
                        className="p-1 text-muted-ink hover:text-danger cursor-pointer shrink-0"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  )
                })
              )}
            </div>

            <div className="lg:col-span-7 bg-surface border border-line rounded-lg p-5 space-y-5">
              {!snapshotDetail ? (
                <p className="text-xs text-muted-ink">
                  {__t('wybierz-punkt-kontrolny-z-listy-u52dy0')}</p>
              ) : (
                <>
                  <div className="flex flex-wrap items-start justify-between gap-3 pb-4 border-b border-line">
                    <div className="space-y-1 min-w-0">
                      <h2 className="text-sm font-semibold break-words">{snapshotDetail.snapshot.label}</h2>
                      <p className="text-xs font-mono tabular-nums text-muted-ink">
                        {snapshotDetail.snapshot.id} {__t('autor-n93oyd')}{' '}{snapshotDetail.snapshot.triggeredBy} · {formatTimestamp(snapshotDetail.snapshot.createdAt)}
                      </p>
                      {snapshotDetail.snapshot.runId && (
                        <button
                          type="button"
                          onClick={() => onNavigate('dojo', snapshotDetail.snapshot.runId!)}
                          className="text-xs font-mono text-accent hover:underline cursor-pointer"
                        >
                          {__t('powiazany-przebieg-dojo-qyi9d3')}{' '}{snapshotDetail.snapshot.runId}
                        </button>
                      )}
                    </div>

                    <div className="flex min-w-0 flex-wrap items-center gap-2">
                      <button
                        type="button"
                        disabled={verifyingSnapshot}
                        onClick={() => void handleVerifySelectedSnapshot(snapshotDetail.snapshot.id)}
                        className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-md border border-line hover:bg-raised cursor-pointer"
                      >
                        <ShieldCheck className="w-3.5 h-3.5 text-ok" />
                        {verifyingSnapshot ? __t('weryfikacja-8wwdqf') : __t('zweryfikuj-podpis-hd2l6y')}
                      </button>

                      <button
                        type="button"
                        disabled={restoringSnapshot || snapshotDetail.verification?.valid === false}
                        onClick={() => void handleRestoreSnapshot(snapshotDetail.snapshot.id)}
                        className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-md bg-accent hover:bg-accent text-on-accent disabled:grayscale disabled:cursor-not-allowed cursor-pointer"
                      >
                        <RotateCcw className="w-3.5 h-3.5" />
                        {restoringSnapshot ? __t('przywracanie-9h99qc') : __t('przywroc-punkt-kontrolny-vgi8hh')}
                      </button>
                    </div>
                  </div>

                  {/* Verification Verdict */}
                  {snapshotDetail.verification && (
                    <div
                      className={`p-3.5 rounded-md border text-xs space-y-1.5 ${
                        snapshotDetail.verification.valid
                          ? 'bg-ok-soft/70 border-ok'
                          : 'bg-danger-soft/70 border-danger'
                      }`}
                    >
                      <p className="font-semibold flex items-center gap-1.5">
                        {snapshotDetail.verification.valid ? (
                          <ShieldCheck className="w-4 h-4 text-ok shrink-0" />
                        ) : (
                          <ShieldAlert className="w-4 h-4 text-danger shrink-0" />
                        )}
                        {snapshotDetail.verification.valid
                          ? __t('podpis-cyfrowy-ed25519-zweryfikowany-pomyslnie-ob1ik9')
                          : __t('naruszenie-integralnosci-podpisu-lub-skrotow-m06oi1')}
                      </p>
                      <p className="text-ink">{snapshotDetail.verification.reason}</p>
                      <p className="font-mono text-xs text-muted-ink">
                        {__t('algorytm-7mrhia')}{' '}{snapshotDetail.verification.algorithm} {__t('odcisk-klucza-9ere7b')}{' '}{snapshotDetail.verification.publicKeyFingerprint} {__t('lancuch-6brvwr')}{' '}{snapshotDetail.verification.chainValid ? __t('spojny-ne2qce') : 'przerwany'}
                      </p>
                    </div>
                  )}

                  {/* Cryptographic Envelope Digests */}
                  <div className="space-y-2 text-xs">
                    <p className="font-semibold">{__t('koperta-kryptograficzna-sha-256-ed25519-n50oru')}</p>
                    <div className="p-3 rounded-md bg-raised border border-line font-mono text-xs space-y-1 break-all">
                      <p>
                        <span className="text-muted-ink">{__t('state-root-hash-xadhhg')}</span>{' '}
                        {snapshotDetail.snapshot.envelope.stateRootHash}
                      </p>
                      <p>
                        <span className="text-muted-ink">{__t('r130.memoryDigest', { count: snapshotDetail.snapshot.counts.memories })}</span>{' '}
                        {snapshotDetail.snapshot.envelope.memoryDigest}
                      </p>
                      <p>
                        <span className="text-muted-ink">{__t('r130.graphDigest', { count: snapshotDetail.snapshot.counts.graphEdges })}</span>{' '}
                        {snapshotDetail.snapshot.envelope.graphDigest}
                      </p>
                      <p>
                        <span className="text-muted-ink">{__t('r130.skillsDigest', { count: snapshotDetail.snapshot.counts.skills })}</span>{' '}
                        {snapshotDetail.snapshot.envelope.skillsDigest}
                      </p>
                      <p>
                        <span className="text-muted-ink">{__t('poprzedni-snapshot-2jh7aq')}</span>{' '}
                        {snapshotDetail.snapshot.envelope.previousSnapshotId ?? __t('genesis-pierwszy-punkt-lancucha-h9q1e8')}
                      </p>
                      <p>
                        <span className="text-muted-ink">{__t('podpis-ed25519-78n6pl')}</span>{' '}
                        {snapshotDetail.snapshot.envelope.signature}
                      </p>
                    </div>
                  </div>

                  {/* Drift vs Current Live Workspace */}
                  {snapshotDetail.diff && (
                    <div className="space-y-2 pt-2 border-t border-line text-xs">
                      <p className="font-semibold">{__t('porownanie-ze-stanem-biezacym-przestrzeni-4muivs')}</p>
                      {snapshotDetail.diff.identicalToLive ? (
                        <p className="text-ok">
                          {__t('biezacy-stan-pamieci-grafu-wiedzy-sbhc42')}</p>
                      ) : (
                        <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 font-mono tabular-nums text-xs">
                          <div className="p-2.5 rounded bg-raised border border-line">
                            <p className="font-sans text-muted-ink">{__t('pamiec-live-vs-snapshot-vw95da')}</p>
                            <p className="mt-0.5">
                              +{snapshotDetail.diff.memories.addedInLive.length} {__t('dodane-5qg1w9')}{snapshotDetail.diff.memories.modifiedInLive.length} {__t('zmienione-pgw2zb')}{snapshotDetail.diff.memories.removedInLive.length} {__t('usuniete-8ua9ov')}{' '}</p>
                          </div>
                          <div className="p-2.5 rounded bg-raised border border-line">
                            <p className="font-sans text-muted-ink">{__t('skille-live-vs-snapshot-wddqmh')}</p>
                            <p className="mt-0.5">
                              +{snapshotDetail.diff.skills.addedInLive.length} {__t('dodane-5qg1w9')}{snapshotDetail.diff.skills.modifiedInLive.length} {__t('zmienione-pgw2zb')}{snapshotDetail.diff.skills.removedInLive.length} {__t('usuniete-8ua9ov')}{' '}</p>
                          </div>
                          <div className="p-2.5 rounded bg-raised border border-line">
                            <p className="font-sans text-muted-ink">{__t('krawedzie-grafu-7kn2wa')}</p>
                            <p className="mt-0.5">
                              +{snapshotDetail.diff.graphEdges.addedInLive} {__t('dodane-r3lgb4')}{snapshotDetail.diff.graphEdges.removedInLive} {__t('usuniete-8ua9ov')}{' '}</p>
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
