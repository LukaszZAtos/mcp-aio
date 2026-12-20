import { __t } from '../lib/i18n'
import { ListState, safeErrorMessage } from '../components/ListState'
import { useViewSearchField } from '../lib/view-state'
import {
  ArrowUpRight,
  Copy,
  Layers,
  Play,
  Plus,
  RefreshCw,
  RotateCcw,
  Search,
  Square,
  Trash2,
} from 'lucide-react'
import { type FormEvent, useCallback, useEffect, useMemo, useState } from 'react'

import { type BatchDagNodeInput, D3BatchDag } from '../components/D3BatchDag'
import { TaskQueuePanel } from '../components/TaskQueuePanel'
import { apiRequest, formatTimestamp } from '../lib/api'
import type {
  BatchDetailResponse,
  BatchFailurePolicy,
  BatchRecord,
  BatchStatus,
  BatchTaskStatus,
  InferenceProvidersResponse,
  InferenceProviderView,
  NavSection,
  ResourceGovernorTelemetry,
  SkillMeta,
  TaskPriorityTier,
} from '../types'

interface BatchRunnerViewProps {
  refreshSignal: number
  onNavigate: (section: NavSection, entityId?: string) => void
}

interface DraftTask {
  key: string
  title: string
  prompt: string
  priority: TaskPriorityTier
  dependsOn: string[]
  skillSlug: string
  providerId: string
  model: string
  allowedToolGroups: string[]
  maxSteps: number
  maxTokenBudget: number
}

interface BatchTemplate {
  id: string
  label: string
  summary: string
  name: string
  description: string
  concurrency: number
  failurePolicy: BatchFailurePolicy
  tasks: DraftTask[]
}

const DEFAULT_TOOL_GROUPS = ['environment', 'files', 'memory', 'skills', 'graph', 'tasks']

const BATCH_TEMPLATES: BatchTemplate[] = [
  {
    id: 'parallel-audit-synthesis',
    label: __t('audyt-rownolegly-synteza-mq2vc1'),
    summary: __t('2-rownolegle-zadania-inspekcji-1-ztt3v5'),
    name: __t('audyt-rownolegly-srodowiska-i-synteza'),
    description: __t('rownolegla-inspekcja-struktury-projektu-oraz-5oeny4'),
    concurrency: 2,
    failurePolicy: 'skip_dependents',
    tasks: [
      {
        key: 'env_scan',
        title: __t('inspekcja-srodowiska-i-plikow-l4gjhs'),
        prompt: __t('uzyj-narzedzi-srodowiskowych-i-plikowych-xu1e3a'),
        priority: 'critical',
        dependsOn: [],
        skillSlug: '',
        providerId: '',
        model: '',
        allowedToolGroups: ['environment', 'files'],
        maxSteps: 5,
        maxTokenBudget: 16000,
      },
      {
        key: 'memory_audit',
        title: __t('przeglad-pamieci-i-skilli-x0shul'),
        prompt: __t('sprawdz-zapisane-fakty-w-pamieci-kufwme'),
        priority: 'high',
        dependsOn: [],
        skillSlug: '',
        providerId: '',
        model: '',
        allowedToolGroups: ['memory', 'skills', 'graph'],
        maxSteps: 5,
        maxTokenBudget: 16000,
      },
      {
        key: 'final_synthesis',
        title: __t('synteza-i-plan-dzialan-2zasr8'),
        prompt:
          __t('polacz-wnioski-z-rownoleglego-audytu-v1sjfq'),
        priority: 'critical',
        dependsOn: ['env_scan', 'memory_audit'],
        skillSlug: '',
        providerId: '',
        model: '',
        allowedToolGroups: ['memory', 'tasks'],
        maxSteps: 5,
        maxTokenBudget: 20000,
      },
    ],
  },
  {
    id: 'diamond-pipeline',
    label: __t('diament-analiza-2-sciezki-weryfikacja-t52cz3'),
    summary: __t('3-fale-1-wejscie-2-45b5g8'),
    name: __t('batch.diamondPipelineName'),
    description: __t('wieloetapowy-dag-dzielacy-prace-na-4i3k3e'),
    concurrency: 3,
    failurePolicy: 'skip_dependents',
    tasks: [
      {
        key: 'scope',
        title: __t('rozpoznanie-zakresu-projektu-izig7x'),
        prompt: __t('sprawdz-liste-zadan-tasks-oraz-mj9qje'),
        priority: 'critical',
        dependsOn: [],
        skillSlug: '',
        providerId: '',
        model: '',
        allowedToolGroups: ['environment', 'tasks', 'files'],
        maxSteps: 4,
        maxTokenBudget: 14000,
      },
      {
        key: 'branch_quality',
        title: __t('sciezka-a-jakosc-i-testy-bur7bw'),
        prompt: __t('na-podstawie-rozpoznania-ocen-ryzyka-sej4on'),
        priority: 'normal',
        dependsOn: ['scope'],
        skillSlug: '',
        providerId: '',
        model: '',
        allowedToolGroups: ['files', 'memory', 'skills'],
        maxSteps: 5,
        maxTokenBudget: 16000,
      },
      {
        key: 'branch_ops',
        title: __t('sciezka-b-bezpieczenstwo-i-narzedzia-340e4r'),
        prompt: __t('na-podstawie-rozpoznania-sprawdz-konfiguracje-xgd8qa'),
        priority: 'high',
        dependsOn: ['scope'],
        skillSlug: '',
        providerId: '',
        model: '',
        allowedToolGroups: ['environment', 'memory', 'graph'],
        maxSteps: 5,
        maxTokenBudget: 16000,
      },
      {
        key: 'verify_merge',
        title: __t('konsolidacja-i-koncowa-weryfikacja-etjrzk'),
        prompt: __t('porownaj-obie-galezie-a-i-tpdsfp'),
        priority: 'critical',
        dependsOn: ['branch_quality', 'branch_ops'],
        skillSlug: '',
        providerId: '',
        model: '',
        allowedToolGroups: ['memory', 'tasks'],
        maxSteps: 4,
        maxTokenBudget: 18000,
      },
    ],
  },
  {
    id: 'multi-provider-compare',
    label: __t('porownanie-wielomodelowe-pg9ejb'),
    summary: __t('2-niezalezne-galezie-rownolegle-1-gmubv1'),
    name: __t('porownanie-odpowiedzi-dwoch-agentow'),
    description: __t('uruchamia-dwie-niezalezne-analizy-rownolegle-g34d18'),
    concurrency: 2,
    failurePolicy: 'skip_dependents',
    tasks: [
      {
        key: 'agent_a',
        title: __t('analiza-architektoniczna-wariant-a-6mvr8s'),
        prompt: __t('przeanalizuj-aktualny-stan-projektu-z-hfb0fj'),
        priority: 'high',
        dependsOn: [],
        skillSlug: '',
        providerId: '',
        model: '',
        allowedToolGroups: ['environment', 'files', 'memory'],
        maxSteps: 4,
        maxTokenBudget: 16000,
      },
      {
        key: 'agent_b',
        title: __t('analiza-operacyjna-wariant-b-33he3w'),
        prompt: __t('przeanalizuj-aktualny-stan-projektu-z-2vgp33'),
        priority: 'normal',
        dependsOn: [],
        skillSlug: '',
        providerId: '',
        model: '',
        allowedToolGroups: ['environment', 'skills', 'memory'],
        maxSteps: 4,
        maxTokenBudget: 16000,
      },
      {
        key: 'judge',
        title: __t('ocena-i-synteza-rekomendacji-t63nx6'),
        prompt: __t('porownaj-rekomendacje-z-wariantu-a-xk9ysq'),
        priority: 'critical',
        dependsOn: ['agent_a', 'agent_b'],
        skillSlug: '',
        providerId: '',
        model: '',
        allowedToolGroups: ['memory'],
        maxSteps: 4,
        maxTokenBudget: 16000,
      },
    ],
  },
]

function batchStatusMeta(status: BatchStatus): { label: string; textClass: string } {
  switch (status) {
    case 'succeeded':
      return { label: __t('zakonczony-v0tqa1'), textClass: 'text-ok' }
    case 'running':
      return { label: __t('w-toku-9dycib'), textClass: 'text-accent' }
    case 'partial':
      return { label: __t('czesciowy-bq4d0t'), textClass: 'text-warn' }
    case 'failed':
      return { label: __t('blad-nm8izw'), textClass: 'text-danger' }
    case 'cancelled':
      return { label: __t('anulowany-uetnm5'), textClass: 'text-muted-ink' }
    default:
      return { label: __t('w-kolejce-rur5pv'), textClass: 'text-ink' }
  }
}

function taskStatusMeta(status: BatchTaskStatus): { label: string; textClass: string } {
  switch (status) {
    case 'succeeded':
      return { label: __t('sukces-c1rt3f'), textClass: 'text-ok' }
    case 'running':
      return { label: __t('w-toku-9dycib'), textClass: 'text-accent' }
    case 'awaiting_approval':
      return { label: __t('czeka-na-zgode-h2b9nv'), textClass: 'text-warn' }
    case 'failed':
      return { label: __t('blad-nm8izw'), textClass: 'text-danger' }
    case 'blocked':
      return { label: __t('zablokowane-fnzqhk'), textClass: 'text-warn' }
    case 'cancelled':
      return { label: __t('anulowane-mn4s6x'), textClass: 'text-muted-ink' }
    default:
      return { label: __t('w-kolejce-rur5pv'), textClass: 'text-ink' }
  }
}

function formatDuration(startIso: string | null, endIso: string | null): string {
  if (!startIso) return '—'
  const start = Date.parse(startIso)
  const end = endIso ? Date.parse(endIso) : Date.now()
  if (!Number.isFinite(start) || !Number.isFinite(end)) return '—'
  const sec = Math.max(0, Math.round((end - start) / 1000))
  if (sec < 60) return `${sec}s`
  const min = Math.floor(sec / 60)
  const rem = sec % 60
  return `${min}m ${rem}s`
}

function planClientDag(tasks: DraftTask[]): {
  valid: boolean
  error: string | null
  wavesByKey: Map<string, number>
  totalWaves: number
} {
  const keyRegex = /^[a-zA-Z0-9_-]{1,40}$/
  const keySet = new Set<string>()
  const wavesByKey = new Map<string, number>()

  if (tasks.length === 0) {
    return { valid: false, error: __t('dodaj-co-najmniej-jedno-zadanie-afg9vx'), wavesByKey, totalWaves: 0 }
  }

  for (const t of tasks) {
    const k = t.key.trim()
    if (!keyRegex.test(k)) {
      return {
        valid: false,
        error: __t('nieprawidlowy-klucz-zadania-0-dozwolone-6zz4vo', { 0: t.key }),
        wavesByKey,
        totalWaves: 0,
      }
    }
    if (keySet.has(k)) {
      return { valid: false, error: __t('duplikat-klucza-zadania-0-5sakbz', { 0: k }), wavesByKey, totalWaves: 0 }
    }
    keySet.add(k)
  }

  const inDegree = new Map<string, number>()
  const dependents = new Map<string, string[]>()
  for (const k of keySet) {
    inDegree.set(k, 0)
    dependents.set(k, [])
  }

  for (const t of tasks) {
    const k = t.key.trim()
    const deps = Array.from(new Set(t.dependsOn.map((d) => d.trim()).filter(Boolean)))
    for (const dep of deps) {
      if (dep === k) {
        return { valid: false, error: __t('zadanie-0-nie-moze-zalezec-4rzk4m', { 0: k }), wavesByKey, totalWaves: 0 }
      }
      if (!keySet.has(dep)) {
        return {
          valid: false,
          error: __t('zadanie-0-wskazuje-nieistniejaca-zaleznosc-4xx8em', { 0: k, 1: dep }),
          wavesByKey,
          totalWaves: 0,
        }
      }
      dependents.get(dep)!.push(k)
    }
    inDegree.set(k, deps.length)
  }

  const queue: string[] = []
  for (const [k, deg] of inDegree.entries()) {
    if (deg === 0) {
      queue.push(k)
      wavesByKey.set(k, 0)
    }
  }

  let visited = 0
  while (queue.length > 0) {
    const cur = queue.shift()!
    visited += 1
    const curWave = wavesByKey.get(cur) ?? 0
    for (const nxt of dependents.get(cur) ?? []) {
      wavesByKey.set(nxt, Math.max(wavesByKey.get(nxt) ?? 0, curWave + 1))
      const rem = (inDegree.get(nxt) ?? 1) - 1
      inDegree.set(nxt, rem)
      if (rem === 0) queue.push(nxt)
    }
  }

  if (visited !== keySet.size) {
    return {
      valid: false,
      error: __t('wykryto-cykl-w-grafie-zaleznosci-t83y08'),
      wavesByKey,
      totalWaves: 0,
    }
  }

  const totalWaves = Math.max(0, ...Array.from(wavesByKey.values())) + 1
  return { valid: true, error: null, wavesByKey, totalWaves }
}

export function BatchRunnerView({ refreshSignal, onNavigate }: BatchRunnerViewProps) {
  const [mode, setMode] = useState<'monitor' | 'compose'>('monitor')
  const [batches, setBatches] = useState<BatchRecord[]>([])
  const [selectedBatchId, setSelectedBatchId] = useState<string | null>(null)
  const [detail, setDetail] = useState<BatchDetailResponse | null>(null)
  const [selectedTaskKey, setSelectedTaskKey] = useState<string | null>(null)

  const [skills, setSkills] = useState<SkillMeta[]>([])
  const [providers, setProviders] = useState<InferenceProviderView[]>([])
  const [toolGroups, setToolGroups] = useState<Array<{ group: string; tools: string[] }>>([])

  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)
  const [actionError, setActionError] = useState<string | null>(null)
  const [actionSuccess, setActionSuccess] = useState<string | null>(null)
  const [busyAction, setBusyAction] = useState(false)

  // Queue filters
  const [searchQuery, setSearchQuery] = useViewSearchField()
  const [statusFilter, setStatusFilter] = useState<'all' | 'running' | 'succeeded' | 'issues'>('all')

  // Composer state
  const [draftName, setDraftName] = useState(BATCH_TEMPLATES[0]!.name)
  const [draftDescription, setDraftDescription] = useState(BATCH_TEMPLATES[0]!.description)
  const [draftConcurrency, setDraftConcurrency] = useState(BATCH_TEMPLATES[0]!.concurrency)
  const [draftFailurePolicy, setDraftFailurePolicy] = useState<BatchFailurePolicy>(BATCH_TEMPLATES[0]!.failurePolicy)
  const [draftPassContext, setDraftPassContext] = useState(true)
  const [draftAutoStart, setDraftAutoStart] = useState(true)
  const [draftTasks, setDraftTasks] = useState<DraftTask[]>(() =>
    BATCH_TEMPLATES[0]!.tasks.map((t) => ({ ...t, dependsOn: [...t.dependsOn], allowedToolGroups: [...t.allowedToolGroups] })),
  )
  const [previewSelectedKey, setPreviewSelectedKey] = useState<string | null>(BATCH_TEMPLATES[0]!.tasks[0]?.key ?? null)

  const [governor, setGovernor] = useState<ResourceGovernorTelemetry | null>(null)
  const [showGovernorSettings, setShowGovernorSettings] = useState(false)
  const [savingGovernor, setSavingGovernor] = useState(false)

  const loadAll = useCallback(async () => {
    try {
      const [batchRes, skillsRes, catRes, infRes, govRes] = await Promise.all([
        apiRequest<{ batches: BatchRecord[] }>('/api/batches'),
        apiRequest<{ skills: SkillMeta[] }>('/api/skills'),
        apiRequest<{ groups: Array<{ group: string; tools: string[] }> }>('/api/tools/catalog'),
        apiRequest<InferenceProvidersResponse>('/api/inference/providers').catch(() => null),
        apiRequest<{ governor: ResourceGovernorTelemetry }>('/api/batches/resource-governor').catch(() => null),
      ])
      setBatches(batchRes.batches)
      setSkills(skillsRes.skills)
      setToolGroups(catRes.groups)
      if (infRes) setProviders(infRes.providers)
      if (govRes) setGovernor(govRes.governor)
      setSelectedBatchId((prev) => {
        if (prev && batchRes.batches.some((b) => b.id === prev)) return prev
        return batchRes.batches[0]?.id ?? null
      })
      setError(null)
    } catch (err) {
      setError(err instanceof Error ? err.message : __t('nie-udalo-sie-pobrac-kolejki-2szhia'))
    } finally {
      setLoading(false)
    }
  }, [])

  async function handleUpdateGovernorConfig(patch: {
    autoThrottleEnabled?: boolean
    priorityBalancingEnabled?: boolean
    maxConcurrencyCeiling?: number
    criticalReservedSlots?: number
    manualOverrideLimit?: number | null
    targetP95LatencyMs?: number
    minTargetSuccessRatePct?: number
  }) {
    setSavingGovernor(true)
    setActionError(null)
    try {
      const res = await apiRequest<{ governor: ResourceGovernorTelemetry }>(
        '/api/batches/resource-governor/config',
        {
          method: 'PATCH',
          body: patch,
        },
      )
      setGovernor(res.governor)
      setActionSuccess(
        __t('zaktualizowano-global-resource-governor-aktywny-4ghzr5', { 0: res.governor.effectiveConcurrencyLimit }),
      )
    } catch (err) {
      setActionError(err instanceof Error ? err.message : __t('nie-udalo-sie-zapisac-konfiguracji-57inus'))
    } finally {
      setSavingGovernor(false)
    }
  }

  useEffect(() => {
    void loadAll()
  }, [loadAll, refreshSignal])

  const loadBatchDetail = useCallback(async (id: string) => {
    try {
      const res = await apiRequest<BatchDetailResponse>(`/api/batches/${encodeURIComponent(id)}`)
      setDetail(res)
      setSelectedTaskKey((prev) => {
        if (prev && res.batch.tasks.some((t) => t.key === prev)) return prev
        return res.batch.tasks[0]?.key ?? null
      })
    } catch {
      // Keep last good snapshot during transient poll
    }
  }, [])

  useEffect(() => {
    if (!selectedBatchId) {
      setDetail(null)
      setSelectedTaskKey(null)
      return
    }
    void loadBatchDetail(selectedBatchId)
  }, [selectedBatchId, refreshSignal, loadBatchDetail])

  // Poll every 1.5s while any batch is running
  const hasRunningBatch = useMemo(
    () => batches.some((b) => b.status === 'running') || detail?.batch.status === 'running',
    [batches, detail?.batch.status],
  )

  useEffect(() => {
    if (!hasRunningBatch) return
    const timer = setInterval(() => {
      void apiRequest<{ batches: BatchRecord[] }>('/api/batches')
        .then((r) => setBatches(r.batches))
        .catch(() => undefined)
      void apiRequest<{ governor: ResourceGovernorTelemetry }>('/api/batches/resource-governor')
        .then((r) => setGovernor(r.governor))
        .catch(() => undefined)
      if (selectedBatchId) {
        void loadBatchDetail(selectedBatchId)
      }
    }, 1500)
    return () => clearInterval(timer)
  }, [hasRunningBatch, selectedBatchId, loadBatchDetail])

  const filteredBatches = useMemo(() => {
    const q = searchQuery.trim().toLowerCase()
    return batches.filter((b) => {
      if (statusFilter === 'running' && b.status !== 'running' && b.status !== 'queued') return false
      if (statusFilter === 'succeeded' && b.status !== 'succeeded') return false
      if (statusFilter === 'issues' && !['failed', 'partial', 'cancelled'].includes(b.status)) return false
      if (!q) return true
      return (
        b.name.toLowerCase().includes(q) ||
        b.id.toLowerCase().includes(q) ||
        b.tasks.some((t) => t.title.toLowerCase().includes(q) || t.key.toLowerCase().includes(q))
      )
    })
  }, [batches, searchQuery, statusFilter])

  const draftPlan = useMemo(() => planClientDag(draftTasks), [draftTasks])

  const previewNodes = useMemo<BatchDagNodeInput[]>(() => {
    return draftTasks.map((t) => ({
      key: t.key.trim() || 'task',
      title: t.title.trim() || t.key.trim() || __t('nowe-zadanie-gxrp8g'),
      dependsOn: t.dependsOn,
      wave: draftPlan.wavesByKey.get(t.key.trim()) ?? 0,
      status: 'pending',
      skillSlug: t.skillSlug || null,
      providerId: t.providerId || null,
      maxSteps: t.maxSteps,
    }))
  }, [draftTasks, draftPlan.wavesByKey])

  const monitorNodes = useMemo<BatchDagNodeInput[]>(() => {
    if (!detail) return []
    return detail.batch.tasks.map((t) => ({
      key: t.key,
      title: t.title,
      dependsOn: t.dependsOn,
      wave: t.wave,
      status: t.status,
      skillSlug: t.skillSlug,
      providerId: t.providerId,
      stepsUsed: t.stepsUsed,
      maxSteps: t.maxSteps,
      tokensUsed: t.tokensUsed,
      runId: t.runId,
    }))
  }, [detail])

  const selectedTask = useMemo(() => {
    if (!detail || !selectedTaskKey) return null
    return detail.batch.tasks.find((t) => t.key === selectedTaskKey) ?? null
  }, [detail, selectedTaskKey])

  const selectedTaskRun = useMemo(() => {
    if (!detail || !selectedTask) return null
    return detail.runsByTaskKey[selectedTask.key] ?? null
  }, [detail, selectedTask])

  // Composer helpers
  function applyTemplate(tpl: BatchTemplate) {
    setDraftName(tpl.name)
    setDraftDescription(tpl.description)
    setDraftConcurrency(tpl.concurrency)
    setDraftFailurePolicy(tpl.failurePolicy)
    setDraftTasks(
      tpl.tasks.map((t) => ({
        ...t,
        dependsOn: [...t.dependsOn],
        allowedToolGroups: [...t.allowedToolGroups],
      })),
    )
    setPreviewSelectedKey(tpl.tasks[0]?.key ?? null)
    setActionError(null)
  }

  function cloneBatchToComposer(batch: BatchRecord) {
    setDraftName(__t('0-kopia-cxv912', { 0: batch.name }))
    setDraftDescription(batch.description)
    setDraftConcurrency(batch.concurrency)
    setDraftFailurePolicy(batch.failurePolicy)
    setDraftPassContext(batch.passUpstreamContext)
    setDraftAutoStart(true)
    setDraftTasks(
      batch.tasks.map((t) => ({
        key: t.key,
        title: t.title,
        prompt: t.prompt,
        priority: t.priority ?? 'normal',
        dependsOn: [...t.dependsOn],
        skillSlug: t.skillSlug ?? '',
        providerId: t.providerId ?? '',
        model: t.model ?? '',
        allowedToolGroups: [...t.allowedToolGroups],
        maxSteps: t.maxSteps,
        maxTokenBudget: t.maxTokenBudget,
      })),
    )
    setPreviewSelectedKey(batch.tasks[0]?.key ?? null)
    setMode('compose')
    setActionError(null)
    setActionSuccess(null)
  }

  function addDraftTask() {
    let idx = draftTasks.length + 1
    let key = `task_${idx}`
    while (draftTasks.some((t) => t.key === key)) {
      idx += 1
      key = `task_${idx}`
    }
    const next: DraftTask = {
      key,
      title: __t('zadanie-agenta-0-g2kq2s', { 0: idx }),
      prompt: __t('opisz-krok-roboczy-dla-agenta-oz7l1j'),
      priority: 'normal',
      dependsOn: [],
      skillSlug: '',
      providerId: '',
      model: '',
      allowedToolGroups: [...DEFAULT_TOOL_GROUPS],
      maxSteps: 6,
      maxTokenBudget: 24000,
    }
    setDraftTasks((prev) => [...prev, next])
    setPreviewSelectedKey(key)
  }

  function removeDraftTask(index: number) {
    setDraftTasks((prev) => {
      const removedKey = prev[index]?.key
      const remaining = prev.filter((_, i) => i !== index)
      if (!removedKey) return remaining
      return remaining.map((t) => ({
        ...t,
        dependsOn: t.dependsOn.filter((d) => d !== removedKey),
      }))
    })
  }

  function updateDraftTask(index: number, patch: Partial<DraftTask>) {
    setDraftTasks((prev) => {
      const oldKey = prev[index]?.key
      const updated = prev.map((t, i) => (i === index ? { ...t, ...patch } : t))
      if (patch.key !== undefined && oldKey && patch.key !== oldKey) {
        return updated.map((t, i) =>
          i === index
            ? t
            : { ...t, dependsOn: t.dependsOn.map((d) => (d === oldKey ? patch.key! : d)) },
        )
      }
      return updated
    })
  }

  function toggleDependency(taskIndex: number, depKey: string) {
    setDraftTasks((prev) =>
      prev.map((t, i) => {
        if (i !== taskIndex) return t
        const exists = t.dependsOn.includes(depKey)
        return {
          ...t,
          dependsOn: exists ? t.dependsOn.filter((d) => d !== depKey) : [...t.dependsOn, depKey],
        }
      }),
    )
  }

  function toggleToolGroup(taskIndex: number, group: string) {
    setDraftTasks((prev) =>
      prev.map((t, i) => {
        if (i !== taskIndex) return t
        const exists = t.allowedToolGroups.includes(group)
        const nextGroups = exists
          ? t.allowedToolGroups.filter((g) => g !== group)
          : [...t.allowedToolGroups, group]
        return { ...t, allowedToolGroups: nextGroups.length > 0 ? nextGroups : [group] }
      }),
    )
  }

  async function handleCreateBatch(e: FormEvent) {
    e.preventDefault()
    setActionError(null)
    setActionSuccess(null)

    if (!draftName.trim()) {
      setActionError(__t('podaj-nazwe-batcha-bdr7pl'))
      return
    }
    if (!draftPlan.valid) {
      setActionError(draftPlan.error ?? __t('nieprawidlowy-graf-zaleznosci-dag-bafy47'))
      return
    }

    setBusyAction(true)
    try {
      const res = await apiRequest<{ batch: BatchRecord }>('/api/batches', {
        method: 'POST',
        body: {
          name: draftName.trim(),
          description: draftDescription.trim(),
          concurrency: draftConcurrency,
          failurePolicy: draftFailurePolicy,
          passUpstreamContext: draftPassContext,
          autoStart: draftAutoStart,
          tasks: draftTasks.map((t) => ({
            key: t.key.trim(),
            title: t.title.trim() || t.key.trim(),
            prompt: t.prompt.trim(),
            priority: t.priority,
            dependsOn: t.dependsOn,
            skillSlug: t.skillSlug || null,
            providerId: t.providerId || null,
            model: t.model.trim() || null,
            allowedToolGroups: t.allowedToolGroups,
            maxSteps: t.maxSteps,
            maxTokenBudget: t.maxTokenBudget,
          })),
        },
      })
      setSelectedBatchId(res.batch.id)
      setSelectedTaskKey(res.batch.tasks[0]?.key ?? null)
      setMode('monitor')
      setActionSuccess(
        draftAutoStart
          ? __t('uruchomiono-batch-0-1-zadan-lwe4z5', { 0: res.batch.name, 1: res.batch.tasks.length, 2: res.batch.totalWaves })
          : __t('zapisano-batch-0-w-kolejce-k96eow', { 0: res.batch.name }),
      )
      await loadAll()
      await loadBatchDetail(res.batch.id)
    } catch (err) {
      setActionError(err instanceof Error ? err.message : __t('nie-udalo-sie-utworzyc-batcha-gzggd1'))
    } finally {
      setBusyAction(false)
    }
  }

  async function handleBatchControl(action: 'start' | 'cancel' | 'retry' | 'delete', batchId: string) {
    setBusyAction(true)
    setActionError(null)
    setActionSuccess(null)
    try {
      if (action === 'delete') {
        await apiRequest(`/api/batches/${encodeURIComponent(batchId)}`, { method: 'DELETE' })
        setSelectedBatchId(null)
        setDetail(null)
        setActionSuccess(__t('usunieto-batch-z-historii-vvg7l4'))
      } else {
        await apiRequest<{ batch: BatchRecord }>(`/api/batches/${encodeURIComponent(batchId)}/${action}`, {
          method: 'POST',
        })
        const labels = {
          start: __t('uruchomiono-kolejkowany-batch-7cqr83'),
          cancel: __t('wyslano-zadanie-anulowania-batcha-i-j1dota'),
          retry: __t('ponowiono-nieudane-i-zablokowane-zadania-9bu2qg'),
        }
        setActionSuccess(labels[action])
        await loadBatchDetail(batchId)
      }
      await loadAll()
    } catch (err) {
      setActionError(err instanceof Error ? err.message : __t('operacja-na-batchu-nie-powiodla-wrwf7u'))
    } finally {
      setBusyAction(false)
    }
  }

  const activeBatch = detail?.batch ?? null
  const batchStats = useMemo(() => {
    if (!activeBatch) return null
    const total = activeBatch.tasks.length
    const succeeded = activeBatch.tasks.filter((t) => t.status === 'succeeded').length
    const running = activeBatch.tasks.filter((t) => t.status === 'running' || t.status === 'awaiting_approval').length
    const failed = activeBatch.tasks.filter((t) => t.status === 'failed' || t.status === 'blocked').length
    const retryable = activeBatch.tasks.some((t) => ['failed', 'blocked', 'cancelled'].includes(t.status))
    return { total, succeeded, running, failed, retryable }
  }, [activeBatch])

  return (
    <div className="space-y-6">
      {/* Top Header & Mode Switch */}
      <div className="flex flex-col gap-4 lg:flex-row lg:items-end lg:justify-between">
        <div>
          <h2 className="text-lg font-semibold tracking-tight text-ink">
            {__t('batch-runner-rownolegle-kolejki-dag-ly3r9d')}</h2>
          <p className="mt-1 text-xs text-muted-ink">
            {__t('kolejkuj-niezalezne-zadania-agentow-ai-r4zj6p')}</p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <div
            className="inline-flex rounded-md border border-line bg-surface p-0.5"
            role="tablist"
            aria-label={__t('tryb-batch-runnera-2ktqth')}
          >
            <button
              type="button"
              role="tab"
              aria-selected={mode === 'monitor'}
              onClick={() => setMode('monitor')}
              className={`rounded px-3 py-1.5 text-xs font-medium whitespace-nowrap transition-colors cursor-pointer ${
                mode === 'monitor'
                  ? 'bg-accent text-on-accent'
                  : 'text-ink hover:text-ink'
              }`}
            >
              {__t('r130.batchMonitorTab', { count: batches.length })}
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={mode === 'compose'}
              onClick={() => setMode('compose')}
              className={`inline-flex items-center gap-1.5 rounded px-3 py-1.5 text-xs font-medium whitespace-nowrap transition-colors cursor-pointer ${
                mode === 'compose'
                  ? 'bg-accent text-on-accent'
                  : 'text-ink hover:text-ink'
              }`}
            >
              <Plus className="h-3.5 w-3.5" />
              {__t('nowy-batch-dag-42v2ni')}{' '}</button>
          </div>

          <button
            type="button"
            onClick={() => {
              void loadAll()
              if (selectedBatchId) void loadBatchDetail(selectedBatchId)
            }}
            className="inline-flex items-center gap-1.5 rounded-md border border-line bg-surface px-3 py-1.5 text-xs font-medium text-ink hover:bg-raised cursor-pointer"
          >
            <RefreshCw className={`h-3.5 w-3.5 ${loading ? 'animate-spin' : ''}`} />
            {__t('odswiez-rx68qi')}{' '}</button>
        </div>
      </div>

      {error && (
        <ListState
          kind="error"
          message={safeErrorMessage(error, __t('r352.error.none'))}
          onAction={() => void loadAll()}
        />
      )}
      {actionError && (
        <div className="rounded-lg border border-danger-soft bg-danger-soft/70 px-4 py-3 text-xs text-ink">
          {actionError}
        </div>
      )}
      {actionSuccess && (
        <div className="rounded-lg border border-ok-soft bg-ok-soft/70 px-4 py-3 text-xs text-ink">
          {actionSuccess}
        </div>
      )}

      {/* Global Resource Governor & System Load Balancer */}
      {governor && (
        <section className="rounded-lg border border-line bg-surface p-4 space-y-3">
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div>
              <div className="flex flex-wrap items-center gap-2 text-xs">
                <h3 className="text-sm font-semibold text-ink">
                  {__t('r130.loadBalancerHeading')}
                </h3>
                <span className="text-muted-ink">·</span>
                <span
                  className={`font-mono tabular-nums font-semibold ${
                    governor.pressureLevel === 'nominal'
                      ? 'text-ok'
                      : governor.pressureLevel === 'elevated'
                        ? 'text-warn'
                        : 'text-danger'
                  }`}
                >
                  {__t('cisnienie-zasobow-avcwzr')}{' '}{governor.pressureLevel.toUpperCase()}
                </span>
                <span className="text-muted-ink">·</span>
                <span className="font-mono tabular-nums font-semibold text-accent">
                  {__t('aktywny-limit-93tsxs')}{governor.effectiveConcurrencyLimit} {__t('rekomendacja-t69fvg')}{governor.recommendedConcurrency})
                </span>
              </div>
              <p className="mt-1 text-xs text-ink">{governor.adaptationReason}</p>
            </div>

            <div className="flex min-w-0 flex-wrap items-center gap-2">
              <button
                type="button"
                disabled={savingGovernor}
                onClick={() =>
                  void handleUpdateGovernorConfig({
                    priorityBalancingEnabled: !(governor.config.priorityBalancingEnabled ?? true),
                  })
                }
                className={`px-3 py-1.5 text-xs font-medium rounded-md border transition-colors whitespace-nowrap cursor-pointer ${
                  (governor.config.priorityBalancingEnabled ?? true)
                    ? 'border-accent text-accent bg-accent-soft/50'
                    : 'border-line text-ink'
                }`}
              >
                {__t('priorytet-zadan-ubzbwp')}{' '}{(governor.config.priorityBalancingEnabled ?? true) ? __t('chroniony-svyt1w') : __t('rowny-tzb6su')}
              </button>
              <button
                type="button"
                disabled={savingGovernor}
                onClick={() =>
                  void handleUpdateGovernorConfig({
                    autoThrottleEnabled: !governor.config.autoThrottleEnabled,
                  })
                }
                className={`px-3 py-1.5 text-xs font-medium rounded-md border transition-colors whitespace-nowrap cursor-pointer ${
                  governor.config.autoThrottleEnabled
                    ? 'border-ok text-ok bg-ok-soft/50'
                    : 'border-line text-ink'
                }`}
              >
                {__t('r130.autoThrottlingPrefix')} {governor.config.autoThrottleEnabled ? __t('wlaczony-fp2t0a') : __t('wylaczony-dh6u5z')}
              </button>
              <button
                type="button"
                onClick={() => setShowGovernorSettings((v) => !v)}
                className="px-3 py-1.5 text-xs font-medium rounded-md border border-line hover:bg-raised text-ink whitespace-nowrap cursor-pointer"
              >
                {showGovernorSettings ? __t('ukryj-progi-fz61j5') : __t('progi-i-limity-ybrijr')}
              </button>
            </div>
          </div>

          <div className="grid grid-cols-2 sm:grid-cols-5 gap-3 pt-2 border-t border-line text-xs font-mono tabular-nums">
            <div>
              <span className="text-xs font-sans text-muted-ink block">{__t('obciazenie-cpu-txkdry')}</span>
              <span className="font-semibold text-ink">
                {governor.metrics.cpuLoadPct}% ({__t('r130.coresCount', { count: governor.metrics.cpuCores })})
              </span>
            </div>
            <div>
              <span className="text-xs font-sans text-muted-ink block">{__t('pamiec-procesu-sys-q9wd8r')}</span>
              <span className="font-semibold text-ink">
                {governor.metrics.memoryUsedMb} MB ({governor.metrics.memoryUtilizationPct}%)
              </span>
            </div>
            <div>
              <span className="text-xs font-sans text-muted-ink block">{__t('historyczne-opoznienie-p95-v6ossp')}</span>
              <span className="font-semibold text-ink">
                {governor.metrics.historicalP95LatencyMs} {__t('ms-cel-dirsiz')}{' '}{governor.config.targetP95LatencyMs} ms)
              </span>
            </div>
            <div>
              <span className="text-xs font-sans text-muted-ink block">{__t('skutecznosc-historyczna-tlgh0x')}</span>
              <span className="font-semibold text-ink">
                {governor.metrics.historicalSuccessRatePct}{__t('cel-2axxsv')}{' '}{governor.config.minTargetSuccessRatePct ?? 85}%)
              </span>
            </div>
            <div>
              <span className="text-xs font-sans text-muted-ink block">{__t('aktywne-procesy-batche-gv12uf')}</span>
              <span className="font-semibold text-ink">
                {__t('r130.runsAndBatches', { runs: governor.metrics.activeRunsCount, batches: governor.metrics.activeBatchesCount })}
              </span>
            </div>
          </div>

          {/* System Load Balancer Priority-Tier Concurrency Allocation Matrix */}
          {governor.loadBalancer && (
            <div className="pt-2.5 border-t border-line">
              <div className="flex flex-wrap items-center justify-between gap-2 mb-2 text-xs">
                <span className="font-semibold text-ink">
                  {__t('macierz-przydzialu-slotow-wg-priorytetu-o2ixtp')}</span>
                <span className="font-mono tabular-nums text-xs text-muted-ink">
                  {__t('zarezerwowane-sloty-critical-a348se')}{governor.loadBalancer.criticalReservedSlots} {__t('prog-skutecznosci-02pff7')}{' '}{governor.loadBalancer.minTargetSuccessRatePct}%
                </span>
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-4 gap-2.5 text-xs">
                {governor.loadBalancer.tierPolicies.map((tp) => (
                  <div
                    key={tp.tier}
                    className="p-2.5 rounded-md border border-line bg-raised/60"
                  >
                    <div className="flex items-center justify-between font-mono tabular-nums">
                      <span className="font-semibold uppercase text-ink">
                        {tp.tier}
                      </span>
                      <span
                        className={`font-bold ${
                          tp.tier === 'critical'
                            ? 'text-ok'
                            : tp.status === 'throttled' || tp.status === 'deferred'
                              ? 'text-warn'
                              : 'text-accent'
                        }`}
                      >
                        Limit ×{tp.maxConcurrency} ({tp.status})
                      </span>
                    </div>
                    <p className="mt-1 text-xs text-muted-ink leading-snug">
                      {tp.rationale}
                    </p>
                  </div>
                ))}
              </div>
            </div>
          )}

          {showGovernorSettings && (
            <div className="pt-3 border-t border-line grid grid-cols-1 sm:grid-cols-4 gap-4 text-xs">
              <div>
                <label className="block font-medium text-ink mb-1">
                  {__t('maksymalny-pulap-wspolbieznosci-ceiling-65m984')}</label>
                <div className="flex items-center gap-1.5">
                  {[2, 3, 4, 5, 6].map((n) => (
                    <button
                      key={n}
                      type="button"
                      disabled={savingGovernor}
                      onClick={() => void handleUpdateGovernorConfig({ maxConcurrencyCeiling: n })}
                      className={`px-2.5 py-1 rounded font-mono tabular-nums border cursor-pointer ${
                        governor.config.maxConcurrencyCeiling === n
                          ? 'bg-accent text-on-accent border-accent'
                          : 'border-line text-ink'
                      }`}
                    >
                      ×{n}
                    </button>
                  ))}
                </div>
              </div>

              <div>
                <label className="block font-medium text-ink mb-1">
                  {__t('reczne-wymuszenie-limitu-override-szfzlf')}</label>
                <div className="flex items-center gap-1.5">
                  <button
                    type="button"
                    disabled={savingGovernor}
                    onClick={() => void handleUpdateGovernorConfig({ manualOverrideLimit: null })}
                    className={`px-2.5 py-1 rounded text-xs border cursor-pointer ${
                      governor.config.manualOverrideLimit === null
                        ? 'bg-accent text-on-accent border-accent'
                        : 'border-line text-ink'
                    }`}
                  >
                    {__t('auto-540b06')}</button>
                  {[1, 2, 3, 4].map((n) => (
                    <button
                      key={n}
                      type="button"
                      disabled={savingGovernor}
                      onClick={() => void handleUpdateGovernorConfig({ manualOverrideLimit: n })}
                      className={`px-2.5 py-1 rounded font-mono tabular-nums border cursor-pointer ${
                        governor.config.manualOverrideLimit === n
                          ? 'bg-accent text-on-accent border-accent'
                          : 'border-line text-ink'
                      }`}
                    >
                      ×{n}
                    </button>
                  ))}
                </div>
              </div>

              <div>
                <label className="block font-medium text-ink mb-1">
                  {__t('docelowe-opoznienie-p95-narzedzi-ms-otrtwr')}</label>
                <div className="flex items-center gap-1.5">
                  {[1200, 2200, 3500].map((ms) => (
                    <button
                      key={ms}
                      type="button"
                      disabled={savingGovernor}
                      onClick={() => void handleUpdateGovernorConfig({ targetP95LatencyMs: ms })}
                      className={`px-2.5 py-1 rounded font-mono tabular-nums border cursor-pointer ${
                        governor.config.targetP95LatencyMs === ms
                          ? 'bg-accent text-on-accent border-accent'
                          : 'border-line text-ink'
                      }`}
                    >
                      {ms} ms
                    </button>
                  ))}
                </div>
              </div>

              <div>
                <label className="block font-medium text-ink mb-1">
                  {__t('min-prog-skutecznosci-historycznej-3zi17a')}</label>
                <div className="flex items-center gap-1.5">
                  {[75, 85, 92].map((pct) => (
                    <button
                      key={pct}
                      type="button"
                      disabled={savingGovernor}
                      onClick={() => void handleUpdateGovernorConfig({ minTargetSuccessRatePct: pct })}
                      className={`px-2.5 py-1 rounded font-mono tabular-nums border cursor-pointer ${
                        (governor.config.minTargetSuccessRatePct ?? 85) === pct
                          ? 'bg-accent text-on-accent border-accent'
                          : 'border-line text-ink'
                      }`}
                    >
                      {pct}%
                    </button>
                  ))}
                </div>
              </div>
            </div>
          )}
        </section>
      )}

      {/* Roadmap P5: the durable task queue of the Tasks extension. */}
      <TaskQueuePanel refreshSignal={refreshSignal} />

      {mode === 'compose' ? (
        /* ==================== COMPOSER MODE ==================== */
        <form onSubmit={handleCreateBatch} className="space-y-6">
          {/* Quick Templates Bar */}
          <section className="rounded-lg border border-line bg-surface p-4">
            <div className="mb-3 flex items-center justify-between gap-2">
              <div>
                <h3 className="text-sm font-semibold text-ink">
                  {__t('gotowe-szablony-dag-6hjg6s')}</h3>
                <p className="text-xs text-muted-ink">
                  {__t('zaladuj-sprawdzony-schemat-rownolegly-i-t8m2v7')}</p>
              </div>
            </div>
            <div className="grid grid-cols-1 gap-3 md:grid-cols-3">
              {BATCH_TEMPLATES.map((tpl) => (
                <button
                  key={tpl.id}
                  type="button"
                  onClick={() => applyTemplate(tpl)}
                  className="rounded-md border border-line bg-raised/60 p-3 text-left transition-colors hover:border-accent/70 cursor-pointer"
                >
                  <div className="text-xs font-semibold text-ink">{tpl.label}</div>
                  <div className="mt-1 font-mono text-xs text-muted-ink">{tpl.summary}</div>
                </button>
              ))}
            </div>
          </section>

          {/* Batch Metadata + Live DAG Preview Split */}
          <section className="grid grid-cols-1 gap-4 xl:grid-cols-12 items-stretch">
            <div className="rounded-lg border border-line bg-surface p-5 space-y-4 xl:col-span-5">
              <h3 className="text-sm font-semibold text-ink">{__t('konfiguracja-kolejki-g5p6rs')}</h3>

              <div>
                <label className="mb-1 block text-xs font-medium text-ink">
                  {__t('nazwa-batcha-03xyyt')}</label>
                <input aria-label={__t('audyt-rownolegly-synteza-mq2vc1')}
                  type="text"
                  value={draftName}
                  onChange={(e) => setDraftName(e.target.value)}
                  required
                  maxLength={140}
                  className="w-full rounded-md border border-line bg-surface px-3 py-2 text-xs text-ink focus:border-accent focus:outline-none"
                />
              </div>

              <div>
                <label className="mb-1 block text-xs font-medium text-ink">
                  {__t('opis-opcjonalnie-1ekw4f')}</label>
                <textarea aria-label={__t('opis-opcjonalnie-1ekw4f')}
                  rows={2}
                  value={draftDescription}
                  onChange={(e) => setDraftDescription(e.target.value)}
                  maxLength={500}
                  className="w-full rounded-md border border-line bg-surface px-3 py-2 text-xs text-ink focus:border-accent focus:outline-none"
                />
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="mb-1 block text-xs font-medium text-ink">
                    {__t('maks-rownoleglosc-1-6-qvoloa')}</label>
                  <input aria-label={__t('maks-rownoleglosc-1-6-qvoloa')}
                    type="number"
                    min={1}
                    max={6}
                    value={draftConcurrency}
                    onChange={(e) => setDraftConcurrency(Math.max(1, Math.min(6, Number(e.target.value) || 1)))}
                    className="w-full rounded-md border border-line bg-surface px-3 py-2 font-mono text-xs tabular-nums text-ink focus:border-accent focus:outline-none"
                  />
                </div>
                <div>
                  <label className="mb-1 block text-xs font-medium text-ink">
                    {__t('polityka-bledow-f5o28j')}</label>
                  <select aria-label={__t('polityka-bledow-f5o28j')}
                    value={draftFailurePolicy}
                    onChange={(e) => setDraftFailurePolicy(e.target.value as BatchFailurePolicy)}
                    className="w-full rounded-md border border-line bg-surface px-2.5 py-2 text-xs text-ink focus:border-accent focus:outline-none"
                  >
                    <option value="skip_dependents">{__t('pomin-zalezne-kontynuuj-galezie-2yrtvw')}</option>
                    <option value="fail_fast">{__t('fail-fast-zatrzymaj-caly-batch-z5iof4')}</option>
                  </select>
                </div>
              </div>

              <div className="space-y-2 border-t border-line pt-3">
                <label className="flex items-center gap-2 text-xs text-ink cursor-pointer">
                  <input
                    type="checkbox"
                    checked={draftPassContext}
                    onChange={(e) => setDraftPassContext(e.target.checked)}
                    className="rounded border-line"
                  />
                  <span>{__t('automatycznie-wstrzykuj-wyniki-ukonczonych-zalez-y5wxx2')}</span>
                </label>
                <label className="flex items-center gap-2 text-xs text-ink cursor-pointer">
                  <input
                    type="checkbox"
                    checked={draftAutoStart}
                    onChange={(e) => setDraftAutoStart(e.target.checked)}
                    className="rounded border-line"
                  />
                  <span>{__t('uruchom-natychmiast-po-utworzeniu-kolejki-cwudk3')}</span>
                </label>
              </div>
            </div>

            <div className="rounded-lg border border-line bg-surface p-5 flex flex-col xl:col-span-7">
              <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
                <div>
                  <h3 className="text-sm font-semibold text-ink">
                    {__t('podglad-grafu-zaleznosci-dag-l0oxcv')}</h3>
                  <p className="text-xs text-muted-ink">
                    {draftPlan.valid ? (
                      <span className="text-ok">
                        {__t('graf-acykliczny-poprawny-kknbuh')}{' '}{draftTasks.length} {__t('zadan-a03348')}{' '}{draftPlan.totalWaves} {__t('fal-rownoleglych-7wy9kn')}{' '}</span>
                    ) : (
                      <span className="text-danger">{draftPlan.error}</span>
                    )}
                  </p>
                </div>
              </div>
              <div className="flex-1">
                <D3BatchDag
                  tasks={previewNodes}
                  selectedKey={previewSelectedKey}
                  onSelectTask={(k) => setPreviewSelectedKey(k)}
                  height={280}
                />
              </div>
            </div>
          </section>

          {/* Task Definitions List */}
          <section className="rounded-lg border border-line bg-surface">
            <div className="flex flex-wrap items-center justify-between gap-3 border-b border-line px-5 py-3.5">
              <div>
                <h3 className="text-sm font-semibold text-ink">
                  {__t('zadania-w-kolejce-eyphjt')}{draftTasks.length}/24)
                </h3>
                <p className="text-xs text-muted-ink">
                  {__t('zdefiniuj-zadania-niezalezne-i-wskaz-6hjqv5')}{' '}
                  <code className="font-mono text-ink">{'{{task.<klucz>.output}}'}</code>.
                </p>
              </div>
              <button
                type="button"
                onClick={addDraftTask}
                disabled={draftTasks.length >= 24}
                className="inline-flex items-center gap-1.5 rounded-md border border-line bg-surface px-3 py-1.5 text-xs font-medium text-ink hover:bg-raised disabled:grayscale disabled:cursor-not-allowed cursor-pointer"
              >
                <Plus className="h-3.5 w-3.5" />
                {__t('dodaj-zadanie-1ybhll')}{' '}</button>
            </div>

            <div className="divide-y divide-line">
              {draftTasks.map((task, idx) => {
                const wave = draftPlan.wavesByKey.get(task.key.trim())
                const otherKeys = draftTasks
                  .map((t) => t.key.trim())
                  .filter((k) => k && k !== task.key.trim())
                return (
                  <div key={`${idx}-${task.key}`} className="p-5 space-y-4">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div className="flex items-center gap-2 text-xs">
                        <span className="font-mono font-semibold text-ink">
                          #{idx + 1}
                        </span>
                        <span className="text-muted-ink">·</span>
                        <span className="font-mono text-muted-ink">
                          {wave !== undefined ? __t('fala-0-1yd7ih', { 0: wave + 1 }) : __t('brak-fali-sprawdz-cykl-y9zbmk')}
                        </span>
                      </div>
                      {draftTasks.length > 1 && (
                        <button
                          type="button"
                          onClick={() => removeDraftTask(idx)}
                          className="inline-flex items-center gap-1 text-xs text-muted-ink hover:text-danger cursor-pointer"
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                          {__t('usun-t27asg')}{' '}</button>
                      )}
                    </div>

                    <div className="grid grid-cols-1 gap-3 md:grid-cols-12">
                      <div className="md:col-span-2">
                        <label className="mb-1 block text-xs font-medium text-ink">
                          {__t('klucz-zadania-id-sp5wha')}</label>
                        <input aria-label={__t('klucz-zadania-id-sp5wha')}
                          type="text"
                          value={task.key}
                          onChange={(e) => updateDraftTask(idx, { key: e.target.value })}
                          required
                          maxLength={40}
                          className="w-full rounded-md border border-line bg-surface px-2.5 py-1.5 font-mono text-xs text-ink focus:border-accent focus:outline-none"
                        />
                      </div>
                      <div className="md:col-span-4">
                        <label className="mb-1 block text-xs font-medium text-ink">
                          {__t('tytul-zadania-2fowe3')}</label>
                        <input aria-label={__t('tytul-zadania-2fowe3')}
                          type="text"
                          value={task.title}
                          onChange={(e) => updateDraftTask(idx, { title: e.target.value })}
                          required
                          maxLength={160}
                          className="w-full rounded-md border border-line bg-surface px-2.5 py-1.5 text-xs text-ink focus:border-accent focus:outline-none"
                        />
                      </div>
                      <div className="md:col-span-2">
                        <label className="mb-1 block text-xs font-medium text-ink">
                          {__t('priorytet-load-balancer-zmhdw2')}</label>
                        <select aria-label={__t('priorytet-load-balancer-zmhdw2')}
                          value={task.priority}
                          onChange={(e) => updateDraftTask(idx, { priority: e.target.value as TaskPriorityTier })}
                          className="w-full rounded-md border border-line bg-surface px-2 py-1.5 text-xs font-mono text-ink focus:border-accent focus:outline-none"
                        >
                          <option value="critical">{__t('critical-chroniony-mnxf5y')}</option>
                          <option value="high">{__t('high-wysoki-q6qo5m')}</option>
                          <option value="normal">{__t('normal-standard-e2aqba')}</option>
                          <option value="low">{__t('low-tlo-vbc2qb')}</option>
                        </select>
                      </div>
                      <div className="md:col-span-2">
                        <label className="mb-1 block text-xs font-medium text-ink">
                          {__t('skill-opcjonalnie-dk1ll3')}</label>
                        <select aria-label={__t('skill-opcjonalnie-dk1ll3')}
                          value={task.skillSlug}
                          onChange={(e) => updateDraftTask(idx, { skillSlug: e.target.value })}
                          className="w-full rounded-md border border-line bg-surface px-2 py-1.5 text-xs text-ink focus:border-accent focus:outline-none"
                        >
                          <option value="">{__t('brak-o0e5qt')}</option>
                          {skills.map((s) => (
                            <option key={s.slug} value={s.slug}>
                              {s.slug}
                            </option>
                          ))}
                        </select>
                      </div>
                      <div className="md:col-span-2">
                        <label className="mb-1 block text-xs font-medium text-ink">
                          {__t('dostawca-ai-ubck5f')}</label>
                        <select aria-label={__t('dostawca-ai-ubck5f')}
                          value={task.providerId}
                          onChange={(e) => updateDraftTask(idx, { providerId: e.target.value })}
                          className="w-full rounded-md border border-line bg-surface px-2 py-1.5 text-xs text-ink focus:border-accent focus:outline-none"
                        >
                          <option value="">{__t('domyslny-atred8')}</option>
                          {providers.map((p) => (
                            <option key={p.id} value={p.id}>
                              {p.name}
                            </option>
                          ))}
                        </select>
                      </div>
                    </div>

                    <div>
                      <div className="mb-1 flex flex-wrap items-center justify-between gap-2">
                        <label className="text-xs font-medium text-ink">
                          {__t('instrukcja-prompt-dla-agenta-vas579')}</label>
                        {task.dependsOn.length > 0 && (
                          <div className="flex flex-wrap items-center gap-1.5 text-xs">
                            <span className="text-muted-ink">{__t('wstaw-wynik-v6i1fv')}</span>
                            {task.dependsOn.map((dep) => (
                              <button
                                key={dep}
                                type="button"
                                onClick={() =>
                                  updateDraftTask(idx, {
                                    prompt: `${task.prompt}\n{{task.${dep}.output}}`,
                                  })
                                }
                                className="rounded border border-line px-1.5 py-0.5 font-mono text-micro text-ink hover:bg-accent-soft cursor-pointer"
                              >
                                +{dep}
                              </button>
                            ))}
                          </div>
                        )}
                      </div>
                      <textarea aria-label={__t('instrukcja-prompt-dla-agenta-vas579')}
                        rows={3}
                        value={task.prompt}
                        onChange={(e) => updateDraftTask(idx, { prompt: e.target.value })}
                        required
                        className="w-full rounded-md border border-line bg-surface px-3 py-2 text-xs text-ink focus:border-accent focus:outline-none"
                      />
                    </div>

                    <div className="grid grid-cols-1 gap-4 lg:grid-cols-12">
                      {/* Dependencies Selector */}
                      <div className="lg:col-span-5">
                        <div className="mb-1.5 text-xs font-medium text-ink">
                          {__t('zalezy-od-ukonczenia-zadan-dag-bnh4u3')}</div>
                        {otherKeys.length === 0 ? (
                          <p className="text-xs text-muted-ink">{__t('dodaj-kolejne-zadania-aby-tworzyc-oflwrz')}</p>
                        ) : (
                          <div className="flex flex-wrap gap-1.5">
                            {otherKeys.map((k) => {
                              const checked = task.dependsOn.includes(k)
                              return (
                                <button
                                  key={k}
                                  type="button"
                                  onClick={() => toggleDependency(idx, k)}
                                  className={`rounded border px-2 py-1 font-mono text-xs transition-colors cursor-pointer ${
                                    checked
                                      ? 'border-accent bg-accent/10 text-accent'
                                      : 'border-line text-ink hover:border-line'
                                  }`}
                                >
                                  {checked ? '✓ ' : '+ '}
                                  {k}
                                </button>
                              )
                            })}
                          </div>
                        )}
                      </div>

                      {/* Tool Groups & Limits */}
                      <div className="lg:col-span-5">
                        <div className="mb-1.5 text-xs font-medium text-ink">
                          {__t('dozwolone-grupy-narzedzi-mcp-jz3914')}</div>
                        <div className="flex flex-wrap gap-1.5">
                          {(toolGroups.length > 0
                            ? toolGroups.map((g) => g.group)
                            : DEFAULT_TOOL_GROUPS
                          ).slice(0, 10).map((grp) => {
                            const active = task.allowedToolGroups.includes(grp)
                            return (
                              <button
                                key={grp}
                                type="button"
                                onClick={() => toggleToolGroup(idx, grp)}
                                className={`rounded border px-2 py-0.5 font-mono text-xs transition-colors cursor-pointer ${
                                  active
                                    ? 'border-line-strong bg-raised text-ink'
                                    : 'border-line text-muted-ink hover:border-line'
                                }`}
                              >
                                {grp}
                              </button>
                            )
                          })}
                        </div>
                      </div>

                      <div className="lg:col-span-2 grid grid-cols-2 gap-2">
                        <div>
                          <label className="mb-1 block text-xs font-medium text-ink">
                            {__t('max-krokow-jr33wa')}</label>
                          <input aria-label={__t('max-krokow-jr33wa')}
                            type="number"
                            min={1}
                            max={20}
                            value={task.maxSteps}
                            onChange={(e) =>
                              updateDraftTask(idx, { maxSteps: Math.max(1, Math.min(20, Number(e.target.value) || 6)) })
                            }
                            className="w-full rounded-md border border-line bg-surface px-2 py-1 font-mono text-xs tabular-nums text-ink"
                          />
                        </div>
                        <div>
                          <label className="mb-1 block text-xs font-medium text-ink">
                            {__t('budzet-tok-x1zj7n')}</label>
                          <input aria-label={__t('budzet-tok-x1zj7n')}
                            type="number"
                            min={500}
                            max={150000}
                            step={1000}
                            value={task.maxTokenBudget}
                            onChange={(e) =>
                              updateDraftTask(idx, {
                                maxTokenBudget: Math.max(500, Math.min(150000, Number(e.target.value) || 24000)),
                              })
                            }
                            className="w-full rounded-md border border-line bg-surface px-2 py-1 font-mono text-xs tabular-nums text-ink"
                          />
                        </div>
                      </div>
                    </div>
                  </div>
                )
              })}
            </div>

            <div className="flex flex-wrap items-center justify-between gap-3 border-t border-line px-5 py-4">
              <div className="text-xs text-muted-ink">
                {draftPlan.valid ? (
                  <span>
                    {__t('gotowe-do-kolejkowania-nbkbp5')}{' '}<strong className="font-mono tabular-nums">{draftTasks.length}</strong> {__t('zadan-w-rrdnig')}{' '}
                    <strong className="font-mono tabular-nums">{draftPlan.totalWaves}</strong> {__t('falach-max-otr736')}{' '}
                    <strong className="font-mono tabular-nums">{draftConcurrency}</strong> {__t('rownolegle-rj0wao')}{' '}</span>
                ) : (
                  <span className="text-danger">{draftPlan.error}</span>
                )}
              </div>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => setMode('monitor')}
                  className="rounded-md border border-line px-3.5 py-2 text-xs font-medium text-ink hover:bg-raised cursor-pointer"
                >
                  {__t('anuluj-kr93jw')}</button>
                <button
                  type="submit"
                  disabled={busyAction || !draftPlan.valid}
                  className="inline-flex items-center gap-1.5 rounded-md bg-accent px-4 py-2 text-xs font-medium text-on-accent hover:bg-accent disabled:grayscale disabled:cursor-not-allowed cursor-pointer"
                >
                  <Play className="h-3.5 w-3.5" />
                  {busyAction
                    ? __t('zapisywanie-ara9b5')
                    : draftAutoStart
                      ? __t('zakolejkuj-i-uruchom-w-dojo-73splo')
                      : __t('zapisz-batch-w-kolejce-xb2eda')}
                </button>
              </div>
            </div>
          </section>
        </form>
      ) : (
        /* ==================== MONITOR MODE ==================== */
        <div className="grid grid-cols-1 gap-5 lg:grid-cols-12 items-start">
          {/* Left Queue Sidebar */}
          <div className="rounded-lg border border-line bg-surface lg:col-span-4">
            <div className="space-y-3 border-b border-line p-4">
              <div className="relative">
                <Search className="pointer-events-none absolute left-2.5 top-2.5 h-3.5 w-3.5 text-muted-ink" />
                <input
                  type="text"
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  placeholder={__t('szukaj-batcha-lub-zadania-8iw7jf')}
                  className="w-full rounded-md border border-line bg-raised/70 py-1.5 pl-8 pr-3 text-xs text-ink placeholder:text-muted-ink focus:border-accent focus:bg-surface focus:outline-none"
                />
              </div>

              <div className="flex flex-wrap gap-1">
                {(
                  [
                    { id: 'all', label: __t('wszystkie-h9h1as') },
                    { id: 'running', label: __t('aktywne-4za3vi') },
                    { id: 'succeeded', label: __t('sukces-c1rt3f') },
                    { id: 'issues', label: __t('bledy-etc18r') },
                  ] as const
                ).map((tab) => (
                  <button
                    key={tab.id}
                    type="button"
                    onClick={() => setStatusFilter(tab.id)}
                    className={`rounded px-2.5 py-1 text-xs font-medium transition-colors cursor-pointer ${
                      statusFilter === tab.id
                        ? 'bg-raised text-ink'
                        : 'text-ink hover:bg-raised'
                    }`}
                  >
                    {tab.label}
                  </button>
                ))}
              </div>
            </div>

            {loading && batches.length === 0 ? (
              <div className="space-y-2 p-4">
                {[0, 1, 2].map((i) => (
                  <div key={i} className="h-16 animate-pulse rounded bg-raised" />
                ))}
              </div>
            ) : filteredBatches.length === 0 ? (
              <div className="px-5 py-12 text-center space-y-3">
                <Layers className="mx-auto h-6 w-6 text-muted-ink" />
                <p className="text-xs text-muted-ink">
                  {batches.length === 0
                    ? __t('brak-jeszcze-zakolejkowanych-batchy-dag-3jw430')
                    : __t('brak-batchy-pasujacych-do-biezacych-0whodt')}
                </p>
                {batches.length === 0 && (
                  <button
                    type="button"
                    onClick={() => setMode('compose')}
                    className="inline-flex items-center gap-1.5 rounded-md bg-accent px-3.5 py-2 text-xs font-medium text-on-accent hover:bg-accent cursor-pointer"
                  >
                    <Plus className="h-3.5 w-3.5" />
                    {__t('utworz-pierwszy-batch-dag-1nxcc5')}{' '}</button>
                )}
              </div>
            ) : (
              <div className="divide-y divide-line max-h-[680px] overflow-y-auto">
                {filteredBatches.map((b) => {
                  const selected = selectedBatchId === b.id
                  const st = batchStatusMeta(b.status)
                  const doneCount = b.tasks.filter((t) => t.status === 'succeeded').length
                  const pct = b.tasks.length > 0 ? Math.round((doneCount / b.tasks.length) * 100) : 0
                  return (
                    <button
                      key={b.id}
                      type="button"
                      onClick={() => setSelectedBatchId(b.id)}
                      className={`w-full px-4 py-3.5 text-left transition-colors cursor-pointer ${
                        selected
                          ? 'bg-accent/10'
                          : 'hover:bg-raised'
                      }`}
                    >
                      <div className="flex items-start justify-between gap-2">
                        <span className="truncate text-xs font-semibold text-ink">
                          {b.name}
                        </span>
                        <span className={`shrink-0 text-xs font-medium ${st.textClass}`}>{st.label}</span>
                      </div>
                      <div className="mt-1 flex flex-wrap items-center gap-x-2 text-xs font-mono tabular-nums text-muted-ink">
                        <span>
                          {doneCount}/{b.tasks.length} {__t('zadan-brswwl')}{' '}</span>
                        <span>·</span>
                        <span>{b.totalWaves} {__t('fal-abswng')}</span>
                        <span>·</span>
                        <span>×{b.concurrency}</span>
                      </div>
                      <div className="mt-2 h-1.5 w-full overflow-hidden rounded-full bg-raised">
                        <div
                          className={`h-full transition-all ${
                            b.status === 'failed'
                              ? 'bg-danger'
                              : b.status === 'partial'
                                ? 'bg-warn'
                                : b.status === 'running'
                                  ? 'bg-accent'
                                  : 'bg-ok'
                          }`}
                          style={{ width: `${pct}%` }}
                        />
                      </div>
                      <div className="mt-1.5 font-mono text-micro tabular-nums text-muted-ink">
                        {formatTimestamp(b.createdAt)}
                      </div>
                    </button>
                  )
                })}
              </div>
            )}
          </div>

          {/* Right Detail Workspace */}
          <div className="space-y-4 lg:col-span-8">
            {!activeBatch ? (
              <div className="rounded-lg border border-line bg-surface px-6 py-16 text-center">
                <p className="text-sm font-medium text-ink">
                  {__t('wybierz-batch-z-kolejki-po-bk103g')}</p>
                <p className="mt-1 text-xs text-muted-ink">
                  {__t('kazde-zadanie-uruchamia-pelny-proces-ykc15j')}</p>
                <button
                  type="button"
                  onClick={() => setMode('compose')}
                  className="mt-4 inline-flex items-center gap-1.5 rounded-md bg-accent px-4 py-2 text-xs font-medium text-on-accent hover:bg-accent cursor-pointer"
                >
                  <Plus className="h-3.5 w-3.5" />
                  {__t('nowy-batch-dag-42v2ni')}{' '}</button>
              </div>
            ) : (
              <>
                {/* Batch Control Header */}
                <section className="rounded-lg border border-line bg-surface p-5">
                  <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
                    <div className="min-w-0">
                      <div className="flex flex-wrap items-center gap-2">
                        <h3 className="truncate text-base font-semibold text-ink">
                          {activeBatch.name}
                        </h3>
                        <span className={`text-xs font-semibold ${batchStatusMeta(activeBatch.status).textClass}`}>
                          · {batchStatusMeta(activeBatch.status).label}
                        </span>
                      </div>
                      {activeBatch.description && (
                        <p className="mt-1 text-xs text-muted-ink">{activeBatch.description}</p>
                      )}
                      <div className="mt-2 flex flex-wrap items-center gap-x-2 gap-y-1 font-mono text-xs tabular-nums text-muted-ink">
                        <span>{activeBatch.id}</span>
                        <span>·</span>
                        <span>{__t('rownoleglosc-max-g1ffon')}{' '}{activeBatch.concurrency}</span>
                        <span>·</span>
                        <span>
                          {__t('polityka-gg9qn2')}{' '}
                          {activeBatch.failurePolicy === 'fail_fast' ? 'fail-fast' : __t('pomin-zalezne-0a0wl9')}
                        </span>
                        <span>·</span>
                        <span>{__t('autor-oyuvoi')}{' '}{activeBatch.createdBy}</span>
                      </div>
                    </div>

                    <div className="flex min-w-0 flex-wrap items-center gap-2">
                      {activeBatch.status === 'queued' && (
                        <button
                          type="button"
                          disabled={busyAction}
                          onClick={() => void handleBatchControl('start', activeBatch.id)}
                          className="inline-flex items-center gap-1.5 rounded-md bg-accent px-3 py-1.5 text-xs font-medium text-on-accent hover:bg-accent disabled:grayscale disabled:cursor-not-allowed cursor-pointer"
                        >
                          <Play className="h-3.5 w-3.5" />
                          {__t('uruchom-uzlkvi')}{' '}</button>
                      )}
                      {activeBatch.status === 'running' && (
                        <button
                          type="button"
                          disabled={busyAction}
                          onClick={() => void handleBatchControl('cancel', activeBatch.id)}
                          className="inline-flex items-center gap-1.5 rounded-md border border-danger px-3 py-1.5 text-xs font-medium text-ink hover:bg-danger-soft disabled:grayscale disabled:cursor-not-allowed cursor-pointer"
                        >
                          <Square className="h-3.5 w-3.5" />
                          {__t('anuluj-batch-rfh3x8')}{' '}</button>
                      )}
                      {activeBatch.status !== 'running' && batchStats?.retryable && (
                        <button
                          type="button"
                          disabled={busyAction}
                          onClick={() => void handleBatchControl('retry', activeBatch.id)}
                          className="inline-flex items-center gap-1.5 rounded-md border border-accent px-3 py-1.5 text-xs font-medium text-ink hover:bg-accent-soft disabled:grayscale disabled:cursor-not-allowed cursor-pointer"
                        >
                          <RotateCcw className="h-3.5 w-3.5" />
                          {__t('ponow-nieudane-1dsdv9')}{' '}</button>
                      )}
                      <button
                        type="button"
                        onClick={() => cloneBatchToComposer(activeBatch)}
                        className="inline-flex items-center gap-1.5 rounded-md border border-line px-3 py-1.5 text-xs font-medium text-ink hover:bg-raised cursor-pointer"
                      >
                        <Copy className="h-3.5 w-3.5" />
                        {__t('klonuj-fiqvf4')}{' '}</button>
                      {activeBatch.status !== 'running' && (
                        <button
                          type="button"
                          disabled={busyAction}
                          onClick={() => void handleBatchControl('delete', activeBatch.id)}
                          title={__t('usun-batch-fwj1lk')}
                          aria-label={__t('usun-batch-fwj1lk')}
                          className="rounded-md border border-line p-1.5 text-muted-ink hover:text-danger cursor-pointer"
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </button>
                      )}
                    </div>
                  </div>

                  {/* 4-Column KPI Strip */}
                  {batchStats && (
                    <div className="mt-4 grid grid-cols-2 gap-3 border-t border-line pt-4 sm:grid-cols-4">
                      <div>
                        <div className="text-xs text-muted-ink">{__t('ukonczone-zadania-563c1f')}</div>
                        <div className="mt-1 font-mono text-lg font-semibold tabular-nums text-ink">
                          {batchStats.succeeded}/{batchStats.total}
                        </div>
                      </div>
                      <div>
                        <div className="text-xs text-muted-ink">{__t('rownoleglosc-governor-apx8ky')}</div>
                        <div className="mt-1 font-mono text-lg font-semibold tabular-nums text-ink">
                          {batchStats.running}/{activeBatch.governorAppliedLimit ?? activeBatch.concurrency}
                          <span className="ml-1.5 text-xs font-normal text-muted-ink">
                            · max ×{activeBatch.concurrency} · {activeBatch.totalWaves} {__t('fal-abswng')}{' '}</span>
                        </div>
                      </div>
                      <div>
                        <div className="text-xs text-muted-ink">{__t('zuzyte-tokeny-sxzpq0')}</div>
                        <div className="mt-1 font-mono text-lg font-semibold tabular-nums text-ink">
                          {new Intl.NumberFormat('pl-PL').format(activeBatch.totalTokensUsed)}
                        </div>
                      </div>
                      <div>
                        <div className="text-xs text-muted-ink">{__t('czas-wykonania-vo0f69')}</div>
                        <div className="mt-1 font-mono text-lg font-semibold tabular-nums text-ink">
                          {formatDuration(activeBatch.startedAt, activeBatch.finishedAt)}
                        </div>
                      </div>
                    </div>
                  )}
                </section>

                {/* Interactive D3 Batch DAG Graph */}
                <section className="rounded-lg border border-line bg-surface p-5">
                  <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
                    <div>
                      <h4 className="text-sm font-semibold text-ink">
                        {__t('graf-wykonania-dag-d3-js-faukj7')}</h4>
                      <p className="text-xs text-muted-ink">
                        {__t('kliknij-dowolny-wezel-aby-podejrzec-fx4owo')}</p>
                    </div>
                  </div>
                  <D3BatchDag
                    tasks={monitorNodes}
                    selectedKey={selectedTaskKey}
                    onSelectTask={(k) => setSelectedTaskKey(k)}
                    height={310}
                  />
                </section>

                {/* Compact Task Queue Table */}
                <section className="rounded-lg border border-line bg-surface">
                  <div className="border-b border-line px-5 py-3">
                    <h4 className="text-sm font-semibold text-ink">
                      {__t('harmonogram-i-status-zadan-cqlys9')}</h4>
                  </div>
                  <div tabIndex={0} className="overflow-x-auto">
                    <table className="w-full text-left text-xs">
                      <thead>
                        <tr className="border-b border-line text-xs font-medium text-muted-ink">
                          <th className="px-5 py-2.5">{__t('zadanie-j2q0f1')}</th>
                          <th className="px-3 py-2.5">{__t('fala-1qhxbr')}</th>
                          <th className="px-3 py-2.5">{__t('zaleznosci-zy6s27')}</th>
                          <th className="px-3 py-2.5">{__t('status-03pd73')}</th>
                          <th className="px-3 py-2.5 text-right">{__t('kroki-dsuvll')}</th>
                          <th className="px-3 py-2.5 text-right">{__t('tokeny-ld3rch')}</th>
                          <th className="px-5 py-2.5 text-right">{__t('dojo-9gr4pb')}</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-line">
                        {activeBatch.tasks.map((t) => {
                          const st = taskStatusMeta(t.status)
                          const isSelected = selectedTaskKey === t.key
                          return (
                            <tr
                              key={t.key}
                              onClick={() => setSelectedTaskKey(t.key)}
                              className={`cursor-pointer transition-colors ${
                                isSelected
                                  ? 'bg-accent/10'
                                  : 'hover:bg-raised/70'
                              }`}
                            >
                              <td className="px-5 py-2.5">
                                <div className="font-medium text-ink">{t.title}</div>
                                <div className="font-mono text-micro text-muted-ink">
                                  <span>{t.key}</span>
                                  <span aria-hidden="true"> · </span>
                                  <span
                                    className={
                                      t.priority === 'critical'
                                        ? 'text-ok font-semibold'
                                        : t.priority === 'high'
                                          ? 'text-accent'
                                          : 'text-muted-ink'
                                    }
                                  >
                                    {(t.priority ?? 'normal').toUpperCase()}
                                  </span>
                                </div>
                              </td>
                              <td className="px-3 py-2.5 font-mono tabular-nums text-ink">
                                F{t.wave + 1}
                              </td>
                              <td className="px-3 py-2.5 font-mono text-xs text-muted-ink">
                                {t.dependsOn.length > 0 ? t.dependsOn.join(', ') : '—'}
                              </td>
                              <td className={`px-3 py-2.5 font-medium ${st.textClass}`}>{st.label}</td>
                              <td className="px-3 py-2.5 text-right font-mono tabular-nums text-ink">
                                {t.stepsUsed}/{t.maxSteps}
                              </td>
                              <td className="px-3 py-2.5 text-right font-mono tabular-nums text-ink">
                                {t.tokensUsed}
                              </td>
                              <td className="px-5 py-2.5 text-right">
                                {t.runId ? (
                                  <button
                                    type="button"
                                    onClick={(e) => {
                                      e.stopPropagation()
                                      onNavigate('dojo', t.runId!)
                                    }}
                                    className="inline-flex items-center gap-1 font-mono text-xs font-medium text-accent hover:text-accent cursor-pointer"
                                  >
                                    <span>{__t('dojo-9gr4pb')}</span>
                                    <ArrowUpRight className="h-3 w-3" />
                                  </button>
                                ) : (
                                  <span className="font-mono text-xs text-muted-ink">—</span>
                                )}
                              </td>
                            </tr>
                          )
                        })}
                      </tbody>
                    </table>
                  </div>
                </section>

                {/* Selected Task Live Inspector */}
                {selectedTask && (
                  <section className="rounded-lg border border-line bg-surface p-5 space-y-4">
                    <div className="flex flex-wrap items-start justify-between gap-3">
                      <div>
                        <div className="flex items-center gap-2">
                          <h4 className="text-sm font-semibold text-ink">
                            {selectedTask.title}
                          </h4>
                          <span className="font-mono text-xs text-muted-ink">({selectedTask.key})</span>
                        </div>
                        <div className="mt-1 flex flex-wrap items-center gap-x-2 text-xs font-mono tabular-nums text-muted-ink">
                          <span className={taskStatusMeta(selectedTask.status).textClass}>
                            {taskStatusMeta(selectedTask.status).label}
                          </span>
                          <span>·</span>
                          <span>{__t('fala-1qhxbr')}{' '}{selectedTask.wave + 1}</span>
                          {selectedTask.skillSlug && (
                            <>
                              <span>·</span>
                              <span>skill: {selectedTask.skillSlug}</span>
                            </>
                          )}
                          {selectedTask.providerId && (
                            <>
                              <span>·</span>
                              <span>provider: {selectedTask.providerId}</span>
                            </>
                          )}
                          <span>·</span>
                          <span>{__t('czas-grr3l2')}{' '}{formatDuration(selectedTask.startedAt, selectedTask.finishedAt)}</span>
                        </div>
                      </div>

                      {selectedTask.runId && (
                        <button
                          type="button"
                          onClick={() => onNavigate('dojo', selectedTask.runId!)}
                          className="inline-flex items-center gap-1.5 rounded-md bg-accent px-3 py-1.5 text-xs font-medium text-on-accent hover:bg-accent cursor-pointer"
                        >
                          <span>{__t('otworz-w-poligonie-dojo-2um8ye')}</span>
                          <ArrowUpRight className="h-3.5 w-3.5" />
                        </button>
                      )}
                    </div>

                    <div className="space-y-3 border-t border-line pt-3">
                      <div>
                        <div className="mb-1 text-xs font-medium text-muted-ink">{__t('prompt-lmzxp7')}</div>
                        <pre tabIndex={0} className="whitespace-pre-wrap rounded-md border border-line bg-raised p-3 font-mono text-xs text-ink">
                          {selectedTask.prompt}
                        </pre>
                      </div>

                      {selectedTask.error && (
                        <div>
                          <div className="mb-1 text-xs font-medium text-danger">
                            {__t('powod-bledu-blokady-srx76b')}</div>
                          <div className="rounded-md border border-danger-soft bg-danger-soft/70 p-3 font-mono text-xs text-ink">
                            {selectedTask.error}
                          </div>
                        </div>
                      )}

                      {selectedTask.outputExcerpt && (
                        <div>
                          <div className="mb-1 text-xs font-medium text-ok">
                            {__t('wynik-koncowy-zadania-d55mfb')}</div>
                          <pre tabIndex={0} className="max-h-64 overflow-y-auto whitespace-pre-wrap rounded-md border border-line bg-raised p-3 font-mono text-xs text-ink">
                            {selectedTask.outputExcerpt}
                          </pre>
                        </div>
                      )}

                      {selectedTaskRun && selectedTaskRun.steps.length > 0 && (
                        <div>
                          <div className="mb-1.5 text-xs font-medium text-muted-ink">
                            {__t('ostatnie-kroki-wykonania-w-dojo-ek824c')}{selectedTaskRun.steps.length})
                          </div>
                          <div className="divide-y divide-line rounded-md border border-line">
                            {selectedTaskRun.steps.slice(-6).map((step) => (
                              <div key={step.index} className="flex items-start justify-between gap-3 px-3 py-2 text-xs">
                                <div className="min-w-0">
                                  <span className="font-mono text-micro text-muted-ink">#{step.index} </span>
                                  <span className="font-medium text-ink">{step.title}</span>
                                  {step.tool && (
                                    <span className="ml-1.5 font-mono text-xs text-accent">
                                      {step.tool}
                                    </span>
                                  )}
                                </div>
                                <span className="shrink-0 font-mono text-micro tabular-nums text-muted-ink">
                                  {step.durationMs ? `${step.durationMs}ms` : formatTimestamp(step.ts)}
                                </span>
                              </div>
                            ))}
                          </div>
                        </div>
                      )}
                    </div>
                  </section>
                )}
              </>
            )}
          </div>
        </div>
      )}
    </div>
  )
}
