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
    label: 'Audyt równoległy + Synteza',
    summary: '2 równoległe zadania inspekcji -> 1 zadanie syntezy',
    name: 'Audyt równoległy środowiska i synteza',
    description: 'Równoległa inspekcja struktury projektu oraz pamięci/skilli, a następnie połączenie wyników w końcowy raport.',
    concurrency: 2,
    failurePolicy: 'skip_dependents',
    tasks: [
      {
        key: 'env_scan',
        title: 'Inspekcja środowiska i plików',
        prompt: 'Użyj narzędzi środowiskowych i plikowych, aby sprawdzić najważniejsze pliki konfiguracyjne projektu i wypisać 5 kluczowych obserwacji.',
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
        title: 'Przegląd pamięci i skilli',
        prompt: 'Sprawdź zapisane fakty w pamięci oraz listę dostępnych skilli. Podsumuj pokrycie dokumentacją i ewentualne luki.',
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
        title: 'Synteza i plan działań',
        prompt:
          'Połącz wnioski z równoległego audytu w zwięzły plan priorytetowy (Top 5 rekomendacji) i zapisz podsumowanie pod kluczem memory "batch/audit-latest".\n\nSkan środowiska:\n{{task.env_scan.output}}\n\nAudyt pamięci:\n{{task.memory_audit.output}}',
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
    label: 'Diament: Analiza → 2 ścieżki → Weryfikacja',
    summary: '3 fale: 1 wejście -> 2 równoległe -> 1 weryfikacja',
    name: 'Potok diamentowy: analiza i weryfikacja',
    description: 'Wieloetapowy DAG dzielący pracę na dwa równoległe wątki robocze po fazie rozpoznania.',
    concurrency: 3,
    failurePolicy: 'skip_dependents',
    tasks: [
      {
        key: 'scope',
        title: 'Rozpoznanie zakresu projektu',
        prompt: 'Sprawdź listę zadań (tasks) oraz ogólny stan repozytorium. Zidentyfikuj 2 obszary wymagające analizy.',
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
        title: 'Ścieżka A: Jakość i testy',
        prompt: 'Na podstawie rozpoznania oceń ryzyka jakościowe i luki w testach. Wypisz konkretne propozycje asercji.',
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
        title: 'Ścieżka B: Bezpieczeństwo i narzędzia',
        prompt: 'Na podstawie rozpoznania sprawdź konfigurację polityk narzędzi i rekomendacje operacyjne.',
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
        title: 'Konsolidacja i końcowa weryfikacja',
        prompt: 'Porównaj obie gałęzie (A i B), usuń duplikaty i przygotuj jedną końcową listę kontrolną wdrożenia.',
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
    label: 'Porównanie wielomodelowe',
    summary: '2 niezależne gałęzie równolegle -> 1 ocena',
    name: 'Porównanie odpowiedzi dwóch agentów',
    description: 'Uruchamia dwie niezależne analizy równolegle, a następnie trzeci agent ocenia spójność i wybiera najlepsze wnioski.',
    concurrency: 2,
    failurePolicy: 'skip_dependents',
    tasks: [
      {
        key: 'agent_a',
        title: 'Analiza architektoniczna (Wariant A)',
        prompt: 'Przeanalizuj aktualny stan projektu z perspektywy skalowalności i podaj 3 konkretne ulepszenia.',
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
        title: 'Analiza operacyjna (Wariant B)',
        prompt: 'Przeanalizuj aktualny stan projektu z perspektywy ergonomii operatora i niezawodności. Podaj 3 ulepszenia.',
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
        title: 'Ocena i synteza rekomendacji',
        prompt: 'Porównaj rekomendacje z Wariantu A i Wariantu B. Zbuduj finalną tabelę priorytetów (wpływ vs nakład pracy).',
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
      return { label: 'Zakończony', textClass: 'text-emerald-600 dark:text-emerald-400' }
    case 'running':
      return { label: 'W toku', textClass: 'text-blue-600 dark:text-blue-400' }
    case 'partial':
      return { label: 'Częściowy', textClass: 'text-amber-600 dark:text-amber-400' }
    case 'failed':
      return { label: 'Błąd', textClass: 'text-red-600 dark:text-red-400' }
    case 'cancelled':
      return { label: 'Anulowany', textClass: 'text-slate-500 dark:text-slate-400' }
    default:
      return { label: 'W kolejce', textClass: 'text-slate-600 dark:text-slate-300' }
  }
}

function taskStatusMeta(status: BatchTaskStatus): { label: string; textClass: string } {
  switch (status) {
    case 'succeeded':
      return { label: 'Sukces', textClass: 'text-emerald-600 dark:text-emerald-400' }
    case 'running':
      return { label: 'W toku', textClass: 'text-blue-600 dark:text-blue-400' }
    case 'awaiting_approval':
      return { label: 'Czeka na zgodę', textClass: 'text-amber-600 dark:text-amber-400' }
    case 'failed':
      return { label: 'Błąd', textClass: 'text-red-600 dark:text-red-400' }
    case 'blocked':
      return { label: 'Zablokowane', textClass: 'text-orange-600 dark:text-orange-400' }
    case 'cancelled':
      return { label: 'Anulowane', textClass: 'text-slate-500 dark:text-slate-400' }
    default:
      return { label: 'W kolejce', textClass: 'text-slate-600 dark:text-slate-300' }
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
    return { valid: false, error: 'Dodaj co najmniej jedno zadanie.', wavesByKey, totalWaves: 0 }
  }

  for (const t of tasks) {
    const k = t.key.trim()
    if (!keyRegex.test(k)) {
      return {
        valid: false,
        error: `Nieprawidłowy klucz zadania "${t.key}" (dozwolone: a-z, 0-9, -, _).`,
        wavesByKey,
        totalWaves: 0,
      }
    }
    if (keySet.has(k)) {
      return { valid: false, error: `Duplikat klucza zadania "${k}".`, wavesByKey, totalWaves: 0 }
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
        return { valid: false, error: `Zadanie "${k}" nie może zależeć od siebie.`, wavesByKey, totalWaves: 0 }
      }
      if (!keySet.has(dep)) {
        return {
          valid: false,
          error: `Zadanie "${k}" wskazuje nieistniejącą zależność "${dep}".`,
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
      error: 'Wykryto cykl w grafie zależności. Usuń zapętlone powiązania.',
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
  const [searchQuery, setSearchQuery] = useState('')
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
      setError(err instanceof Error ? err.message : 'Nie udało się pobrać kolejki Batch Runnera.')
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
        `Zaktualizowano Global Resource Governor — aktywny limit współbieżności: ×${res.governor.effectiveConcurrencyLimit}.`,
      )
    } catch (err) {
      setActionError(err instanceof Error ? err.message : 'Nie udało się zapisać konfiguracji Resource Governor.')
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
      title: t.title.trim() || t.key.trim() || 'Nowe zadanie',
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
    setDraftName(`${batch.name} (kopia)`)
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
      title: `Zadanie agenta #${idx}`,
      prompt: 'Opisz krok roboczy dla agenta w środowisku Dojo…',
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
      setActionError('Podaj nazwę batcha.')
      return
    }
    if (!draftPlan.valid) {
      setActionError(draftPlan.error ?? 'Nieprawidłowy graf zależności DAG.')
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
          ? `Uruchomiono batch "${res.batch.name}" (${res.batch.tasks.length} zadań, ${res.batch.totalWaves} fale).`
          : `Zapisano batch "${res.batch.name}" w kolejce.`,
      )
      await loadAll()
      await loadBatchDetail(res.batch.id)
    } catch (err) {
      setActionError(err instanceof Error ? err.message : 'Nie udało się utworzyć batcha.')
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
        setActionSuccess('Usunięto batch z historii.')
      } else {
        await apiRequest<{ batch: BatchRecord }>(`/api/batches/${encodeURIComponent(batchId)}/${action}`, {
          method: 'POST',
        })
        const labels = {
          start: 'Uruchomiono kolejkowany batch.',
          cancel: 'Wysłano żądanie anulowania batcha i aktywnych uruchomień Dojo.',
          retry: 'Ponowiono nieudane i zablokowane zadania w batchu.',
        }
        setActionSuccess(labels[action])
        await loadBatchDetail(batchId)
      }
      await loadAll()
    } catch (err) {
      setActionError(err instanceof Error ? err.message : 'Operacja na batchu nie powiodła się.')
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
          <h2 className="text-lg font-semibold tracking-tight text-slate-900 dark:text-slate-100">
            Batch Runner (Równoległe kolejki DAG)
          </h2>
          <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
            Kolejkuj niezależne zadania agentów AI z grafem zależności, automatycznym przekazywaniem wyników i monitoringiem na żywo w Dojo.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <div
            className="inline-flex rounded-md border border-slate-200 bg-white p-0.5 dark:border-slate-800 dark:bg-[#111827]"
            role="tablist"
            aria-label="Tryb Batch Runnera"
          >
            <button
              type="button"
              role="tab"
              aria-selected={mode === 'monitor'}
              onClick={() => setMode('monitor')}
              className={`rounded px-3 py-1.5 text-xs font-medium whitespace-nowrap transition-colors cursor-pointer ${
                mode === 'monitor'
                  ? 'bg-blue-600 text-white'
                  : 'text-slate-600 hover:text-slate-900 dark:text-slate-400 dark:hover:text-slate-100'
              }`}
            >
              Monitor kolejek ({batches.length})
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={mode === 'compose'}
              onClick={() => setMode('compose')}
              className={`inline-flex items-center gap-1.5 rounded px-3 py-1.5 text-xs font-medium whitespace-nowrap transition-colors cursor-pointer ${
                mode === 'compose'
                  ? 'bg-blue-600 text-white'
                  : 'text-slate-600 hover:text-slate-900 dark:text-slate-400 dark:hover:text-slate-100'
              }`}
            >
              <Plus className="h-3.5 w-3.5" />
              Nowy batch DAG
            </button>
          </div>

          <button
            type="button"
            onClick={() => {
              void loadAll()
              if (selectedBatchId) void loadBatchDetail(selectedBatchId)
            }}
            className="inline-flex items-center gap-1.5 rounded-md border border-slate-200 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50 dark:border-slate-800 dark:bg-[#111827] dark:text-slate-200 dark:hover:bg-slate-800 cursor-pointer"
          >
            <RefreshCw className={`h-3.5 w-3.5 ${loading ? 'animate-spin' : ''}`} />
            Odśwież
          </button>
        </div>
      </div>

      {error && (
        <div className="rounded-lg border border-red-200 bg-red-50/70 px-4 py-3 text-xs text-red-700 dark:border-red-900/60 dark:bg-red-950/30 dark:text-red-300">
          {error}
        </div>
      )}
      {actionError && (
        <div className="rounded-lg border border-red-200 bg-red-50/70 px-4 py-3 text-xs text-red-700 dark:border-red-900/60 dark:bg-red-950/30 dark:text-red-300">
          {actionError}
        </div>
      )}
      {actionSuccess && (
        <div className="rounded-lg border border-emerald-200 bg-emerald-50/70 px-4 py-3 text-xs text-emerald-700 dark:border-emerald-900/60 dark:bg-emerald-950/30 dark:text-emerald-300">
          {actionSuccess}
        </div>
      )}

      {/* Global Resource Governor & System Load Balancer */}
      {governor && (
        <section className="rounded-lg border border-slate-200 bg-white p-4 dark:border-slate-800 dark:bg-[#111827] space-y-3">
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div>
              <div className="flex flex-wrap items-center gap-2 text-xs">
                <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                  System Load Balancer &amp; Global Resource Governor
                </h3>
                <span className="text-slate-400">·</span>
                <span
                  className={`font-mono tabular-nums font-semibold ${
                    governor.pressureLevel === 'nominal'
                      ? 'text-emerald-600 dark:text-emerald-400'
                      : governor.pressureLevel === 'elevated'
                        ? 'text-amber-600 dark:text-amber-400'
                        : 'text-red-600 dark:text-red-400'
                  }`}
                >
                  Ciśnienie zasobów: {governor.pressureLevel.toUpperCase()}
                </span>
                <span className="text-slate-400">·</span>
                <span className="font-mono tabular-nums font-semibold text-blue-600 dark:text-blue-400">
                  Aktywny limit: ×{governor.effectiveConcurrencyLimit} (rekomendacja: ×{governor.recommendedConcurrency})
                </span>
              </div>
              <p className="mt-1 text-xs text-slate-600 dark:text-slate-300">{governor.adaptationReason}</p>
            </div>

            <div className="flex flex-wrap items-center gap-2 shrink-0">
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
                    ? 'border-blue-300 dark:border-blue-800 text-blue-700 dark:text-blue-300 bg-blue-50/50 dark:bg-blue-950/30'
                    : 'border-slate-300 dark:border-slate-700 text-slate-600 dark:text-slate-400'
                }`}
              >
                Priorytet zadań: {(governor.config.priorityBalancingEnabled ?? true) ? 'CHRONIONY' : 'RÓWNY'}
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
                    ? 'border-emerald-300 dark:border-emerald-800 text-emerald-700 dark:text-emerald-300 bg-emerald-50/50 dark:bg-emerald-950/30'
                    : 'border-slate-300 dark:border-slate-700 text-slate-600 dark:text-slate-400'
                }`}
              >
                Auto-Throttling: {governor.config.autoThrottleEnabled ? 'WŁĄCZONY' : 'WYŁĄCZONY'}
              </button>
              <button
                type="button"
                onClick={() => setShowGovernorSettings((v) => !v)}
                className="px-3 py-1.5 text-xs font-medium rounded-md border border-slate-200 dark:border-slate-700 hover:bg-slate-50 dark:hover:bg-slate-800 text-slate-700 dark:text-slate-200 whitespace-nowrap cursor-pointer"
              >
                {showGovernorSettings ? 'Ukryj progi' : 'Progi i limity'}
              </button>
            </div>
          </div>

          <div className="grid grid-cols-2 sm:grid-cols-5 gap-3 pt-2 border-t border-slate-200 dark:border-slate-800 text-xs font-mono tabular-nums">
            <div>
              <span className="text-[11px] font-sans text-slate-500 dark:text-slate-400 block">Obciążenie CPU</span>
              <span className="font-semibold text-slate-900 dark:text-slate-100">
                {governor.metrics.cpuLoadPct}% ({governor.metrics.cpuCores} rdzeni)
              </span>
            </div>
            <div>
              <span className="text-[11px] font-sans text-slate-500 dark:text-slate-400 block">Pamięć procesu / sys</span>
              <span className="font-semibold text-slate-900 dark:text-slate-100">
                {governor.metrics.memoryUsedMb} MB ({governor.metrics.memoryUtilizationPct}%)
              </span>
            </div>
            <div>
              <span className="text-[11px] font-sans text-slate-500 dark:text-slate-400 block">Historyczne opóźnienie p95</span>
              <span className="font-semibold text-slate-900 dark:text-slate-100">
                {governor.metrics.historicalP95LatencyMs} ms (cel ≤ {governor.config.targetP95LatencyMs} ms)
              </span>
            </div>
            <div>
              <span className="text-[11px] font-sans text-slate-500 dark:text-slate-400 block">Skuteczność historyczna</span>
              <span className="font-semibold text-slate-900 dark:text-slate-100">
                {governor.metrics.historicalSuccessRatePct}% (cel ≥ {governor.config.minTargetSuccessRatePct ?? 85}%)
              </span>
            </div>
            <div>
              <span className="text-[11px] font-sans text-slate-500 dark:text-slate-400 block">Aktywne procesy / batche</span>
              <span className="font-semibold text-slate-900 dark:text-slate-100">
                {governor.metrics.activeRunsCount} run · {governor.metrics.activeBatchesCount} batch
              </span>
            </div>
          </div>

          {/* System Load Balancer Priority-Tier Concurrency Allocation Matrix */}
          {governor.loadBalancer && (
            <div className="pt-2.5 border-t border-slate-200 dark:border-slate-800">
              <div className="flex flex-wrap items-center justify-between gap-2 mb-2 text-xs">
                <span className="font-semibold text-slate-800 dark:text-slate-200">
                  Macierz przydziału slotów wg priorytetu zadań (System Load Balancer)
                </span>
                <span className="font-mono tabular-nums text-[11px] text-slate-500">
                  Zarezerwowane sloty Critical: ×{governor.loadBalancer.criticalReservedSlots} · Próg skuteczności: {governor.loadBalancer.minTargetSuccessRatePct}%
                </span>
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-4 gap-2.5 text-xs">
                {governor.loadBalancer.tierPolicies.map((tp) => (
                  <div
                    key={tp.tier}
                    className="p-2.5 rounded-md border border-slate-200 dark:border-slate-800 bg-slate-50/60 dark:bg-slate-900/40"
                  >
                    <div className="flex items-center justify-between font-mono tabular-nums">
                      <span className="font-semibold uppercase text-slate-900 dark:text-slate-100">
                        {tp.tier}
                      </span>
                      <span
                        className={`font-bold ${
                          tp.tier === 'critical'
                            ? 'text-emerald-600 dark:text-emerald-400'
                            : tp.status === 'throttled' || tp.status === 'deferred'
                              ? 'text-amber-600 dark:text-amber-400'
                              : 'text-blue-600 dark:text-blue-400'
                        }`}
                      >
                        Limit ×{tp.maxConcurrency} ({tp.status})
                      </span>
                    </div>
                    <p className="mt-1 text-[11px] text-slate-500 dark:text-slate-400 leading-snug">
                      {tp.rationale}
                    </p>
                  </div>
                ))}
              </div>
            </div>
          )}

          {showGovernorSettings && (
            <div className="pt-3 border-t border-slate-200 dark:border-slate-800 grid grid-cols-1 sm:grid-cols-4 gap-4 text-xs">
              <div>
                <label className="block font-medium text-slate-700 dark:text-slate-300 mb-1">
                  Maksymalny pułap współbieżności (Ceiling)
                </label>
                <div className="flex items-center gap-1.5">
                  {[2, 3, 4, 5, 6].map((n) => (
                    <button
                      key={n}
                      type="button"
                      disabled={savingGovernor}
                      onClick={() => void handleUpdateGovernorConfig({ maxConcurrencyCeiling: n })}
                      className={`px-2.5 py-1 rounded font-mono tabular-nums border cursor-pointer ${
                        governor.config.maxConcurrencyCeiling === n
                          ? 'bg-blue-600 text-white border-blue-600'
                          : 'border-slate-300 dark:border-slate-700 text-slate-700 dark:text-slate-300'
                      }`}
                    >
                      ×{n}
                    </button>
                  ))}
                </div>
              </div>

              <div>
                <label className="block font-medium text-slate-700 dark:text-slate-300 mb-1">
                  Ręczne wymuszenie limitu (Override)
                </label>
                <div className="flex items-center gap-1.5">
                  <button
                    type="button"
                    disabled={savingGovernor}
                    onClick={() => void handleUpdateGovernorConfig({ manualOverrideLimit: null })}
                    className={`px-2.5 py-1 rounded text-xs border cursor-pointer ${
                      governor.config.manualOverrideLimit === null
                        ? 'bg-blue-600 text-white border-blue-600'
                        : 'border-slate-300 dark:border-slate-700 text-slate-700 dark:text-slate-300'
                    }`}
                  >
                    Auto
                  </button>
                  {[1, 2, 3, 4].map((n) => (
                    <button
                      key={n}
                      type="button"
                      disabled={savingGovernor}
                      onClick={() => void handleUpdateGovernorConfig({ manualOverrideLimit: n })}
                      className={`px-2.5 py-1 rounded font-mono tabular-nums border cursor-pointer ${
                        governor.config.manualOverrideLimit === n
                          ? 'bg-blue-600 text-white border-blue-600'
                          : 'border-slate-300 dark:border-slate-700 text-slate-700 dark:text-slate-300'
                      }`}
                    >
                      ×{n}
                    </button>
                  ))}
                </div>
              </div>

              <div>
                <label className="block font-medium text-slate-700 dark:text-slate-300 mb-1">
                  Docelowe opóźnienie p95 narzędzi (ms)
                </label>
                <div className="flex items-center gap-1.5">
                  {[1200, 2200, 3500].map((ms) => (
                    <button
                      key={ms}
                      type="button"
                      disabled={savingGovernor}
                      onClick={() => void handleUpdateGovernorConfig({ targetP95LatencyMs: ms })}
                      className={`px-2.5 py-1 rounded font-mono tabular-nums border cursor-pointer ${
                        governor.config.targetP95LatencyMs === ms
                          ? 'bg-blue-600 text-white border-blue-600'
                          : 'border-slate-300 dark:border-slate-700 text-slate-700 dark:text-slate-300'
                      }`}
                    >
                      {ms} ms
                    </button>
                  ))}
                </div>
              </div>

              <div>
                <label className="block font-medium text-slate-700 dark:text-slate-300 mb-1">
                  Min. próg skuteczności historycznej (%)
                </label>
                <div className="flex items-center gap-1.5">
                  {[75, 85, 92].map((pct) => (
                    <button
                      key={pct}
                      type="button"
                      disabled={savingGovernor}
                      onClick={() => void handleUpdateGovernorConfig({ minTargetSuccessRatePct: pct })}
                      className={`px-2.5 py-1 rounded font-mono tabular-nums border cursor-pointer ${
                        (governor.config.minTargetSuccessRatePct ?? 85) === pct
                          ? 'bg-blue-600 text-white border-blue-600'
                          : 'border-slate-300 dark:border-slate-700 text-slate-700 dark:text-slate-300'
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

      {mode === 'compose' ? (
        /* ==================== COMPOSER MODE ==================== */
        <form onSubmit={handleCreateBatch} className="space-y-6">
          {/* Quick Templates Bar */}
          <section className="rounded-lg border border-slate-200 bg-white p-4 dark:border-slate-800 dark:bg-[#111827]">
            <div className="mb-3 flex items-center justify-between gap-2">
              <div>
                <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                  Gotowe szablony DAG
                </h3>
                <p className="text-xs text-slate-500 dark:text-slate-400">
                  Załaduj sprawdzony schemat równoległy i dostosuj prompty, skille oraz dostawców AI przed uruchomieniem.
                </p>
              </div>
            </div>
            <div className="grid grid-cols-1 gap-3 md:grid-cols-3">
              {BATCH_TEMPLATES.map((tpl) => (
                <button
                  key={tpl.id}
                  type="button"
                  onClick={() => applyTemplate(tpl)}
                  className="rounded-md border border-slate-200 bg-slate-50/60 p-3 text-left transition-colors hover:border-blue-500/70 dark:border-slate-800 dark:bg-slate-900/40 dark:hover:border-blue-500/70 cursor-pointer"
                >
                  <div className="text-xs font-semibold text-slate-900 dark:text-slate-100">{tpl.label}</div>
                  <div className="mt-1 font-mono text-[11px] text-slate-500 dark:text-slate-400">{tpl.summary}</div>
                </button>
              ))}
            </div>
          </section>

          {/* Batch Metadata + Live DAG Preview Split */}
          <section className="grid grid-cols-1 gap-4 xl:grid-cols-12 items-stretch">
            <div className="rounded-lg border border-slate-200 bg-white p-5 space-y-4 dark:border-slate-800 dark:bg-[#111827] xl:col-span-5">
              <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">Konfiguracja kolejki</h3>

              <div>
                <label className="mb-1 block text-xs font-medium text-slate-700 dark:text-slate-300">
                  Nazwa batcha
                </label>
                <input
                  type="text"
                  value={draftName}
                  onChange={(e) => setDraftName(e.target.value)}
                  required
                  maxLength={140}
                  className="w-full rounded-md border border-slate-300 bg-white px-3 py-2 text-xs text-slate-900 focus:border-blue-500 focus:outline-none dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100"
                />
              </div>

              <div>
                <label className="mb-1 block text-xs font-medium text-slate-700 dark:text-slate-300">
                  Opis (opcjonalnie)
                </label>
                <textarea
                  rows={2}
                  value={draftDescription}
                  onChange={(e) => setDraftDescription(e.target.value)}
                  maxLength={500}
                  className="w-full rounded-md border border-slate-300 bg-white px-3 py-2 text-xs text-slate-900 focus:border-blue-500 focus:outline-none dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100"
                />
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="mb-1 block text-xs font-medium text-slate-700 dark:text-slate-300">
                    Maks. równoległość (1–6)
                  </label>
                  <input
                    type="number"
                    min={1}
                    max={6}
                    value={draftConcurrency}
                    onChange={(e) => setDraftConcurrency(Math.max(1, Math.min(6, Number(e.target.value) || 1)))}
                    className="w-full rounded-md border border-slate-300 bg-white px-3 py-2 font-mono text-xs tabular-nums text-slate-900 focus:border-blue-500 focus:outline-none dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100"
                  />
                </div>
                <div>
                  <label className="mb-1 block text-xs font-medium text-slate-700 dark:text-slate-300">
                    Polityka błędów
                  </label>
                  <select
                    value={draftFailurePolicy}
                    onChange={(e) => setDraftFailurePolicy(e.target.value as BatchFailurePolicy)}
                    className="w-full rounded-md border border-slate-300 bg-white px-2.5 py-2 text-xs text-slate-900 focus:border-blue-500 focus:outline-none dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100"
                  >
                    <option value="skip_dependents">Pomiń zależne (kontynuuj gałęzie)</option>
                    <option value="fail_fast">Fail-fast (zatrzymaj cały batch)</option>
                  </select>
                </div>
              </div>

              <div className="space-y-2 border-t border-slate-200 pt-3 dark:border-slate-800">
                <label className="flex items-center gap-2 text-xs text-slate-700 dark:text-slate-300 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={draftPassContext}
                    onChange={(e) => setDraftPassContext(e.target.checked)}
                    className="rounded border-slate-300 dark:border-slate-700"
                  />
                  <span>Automatycznie wstrzykuj wyniki ukończonych zależności do podrzędnych promptów</span>
                </label>
                <label className="flex items-center gap-2 text-xs text-slate-700 dark:text-slate-300 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={draftAutoStart}
                    onChange={(e) => setDraftAutoStart(e.target.checked)}
                    className="rounded border-slate-300 dark:border-slate-700"
                  />
                  <span>Uruchom natychmiast po utworzeniu kolejki</span>
                </label>
              </div>
            </div>

            <div className="rounded-lg border border-slate-200 bg-white p-5 flex flex-col dark:border-slate-800 dark:bg-[#111827] xl:col-span-7">
              <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
                <div>
                  <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                    Podgląd grafu zależności DAG
                  </h3>
                  <p className="text-xs text-slate-500 dark:text-slate-400">
                    {draftPlan.valid ? (
                      <span className="text-emerald-600 dark:text-emerald-400">
                        Graf acykliczny poprawny · {draftTasks.length} zadań · {draftPlan.totalWaves} fal równoległych
                      </span>
                    ) : (
                      <span className="text-red-600 dark:text-red-400">{draftPlan.error}</span>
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
          <section className="rounded-lg border border-slate-200 bg-white dark:border-slate-800 dark:bg-[#111827]">
            <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-200 px-5 py-3.5 dark:border-slate-800">
              <div>
                <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                  Zadania w kolejce ({draftTasks.length}/24)
                </h3>
                <p className="text-[11px] text-slate-500 dark:text-slate-400">
                  Zdefiniuj zadania niezależne i wskaż ich zależności. Możesz odwoływać się do wyników przez{' '}
                  <code className="font-mono text-slate-700 dark:text-slate-300">{'{{task.<klucz>.output}}'}</code>.
                </p>
              </div>
              <button
                type="button"
                onClick={addDraftTask}
                disabled={draftTasks.length >= 24}
                className="inline-flex items-center gap-1.5 rounded-md border border-slate-300 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50 disabled:opacity-50 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200 dark:hover:bg-slate-800 cursor-pointer"
              >
                <Plus className="h-3.5 w-3.5" />
                Dodaj zadanie
              </button>
            </div>

            <div className="divide-y divide-slate-200 dark:divide-slate-800">
              {draftTasks.map((task, idx) => {
                const wave = draftPlan.wavesByKey.get(task.key.trim())
                const otherKeys = draftTasks
                  .map((t) => t.key.trim())
                  .filter((k) => k && k !== task.key.trim())
                return (
                  <div key={`${idx}-${task.key}`} className="p-5 space-y-4">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div className="flex items-center gap-2 text-xs">
                        <span className="font-mono font-semibold text-slate-900 dark:text-slate-100">
                          #{idx + 1}
                        </span>
                        <span className="text-slate-400">·</span>
                        <span className="font-mono text-slate-500 dark:text-slate-400">
                          {wave !== undefined ? `Fala ${wave + 1}` : 'Brak fali (sprawdź cykl)'}
                        </span>
                      </div>
                      {draftTasks.length > 1 && (
                        <button
                          type="button"
                          onClick={() => removeDraftTask(idx)}
                          className="inline-flex items-center gap-1 text-xs text-slate-500 hover:text-red-600 dark:text-slate-400 dark:hover:text-red-400 cursor-pointer"
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                          Usuń
                        </button>
                      )}
                    </div>

                    <div className="grid grid-cols-1 gap-3 md:grid-cols-12">
                      <div className="md:col-span-2">
                        <label className="mb-1 block text-[11px] font-medium text-slate-600 dark:text-slate-400">
                          Klucz zadania (ID)
                        </label>
                        <input
                          type="text"
                          value={task.key}
                          onChange={(e) => updateDraftTask(idx, { key: e.target.value })}
                          required
                          maxLength={40}
                          className="w-full rounded-md border border-slate-300 bg-white px-2.5 py-1.5 font-mono text-xs text-slate-900 focus:border-blue-500 focus:outline-none dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100"
                        />
                      </div>
                      <div className="md:col-span-4">
                        <label className="mb-1 block text-[11px] font-medium text-slate-600 dark:text-slate-400">
                          Tytuł zadania
                        </label>
                        <input
                          type="text"
                          value={task.title}
                          onChange={(e) => updateDraftTask(idx, { title: e.target.value })}
                          required
                          maxLength={160}
                          className="w-full rounded-md border border-slate-300 bg-white px-2.5 py-1.5 text-xs text-slate-900 focus:border-blue-500 focus:outline-none dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100"
                        />
                      </div>
                      <div className="md:col-span-2">
                        <label className="mb-1 block text-[11px] font-medium text-slate-600 dark:text-slate-400">
                          Priorytet (Load Balancer)
                        </label>
                        <select
                          value={task.priority}
                          onChange={(e) => updateDraftTask(idx, { priority: e.target.value as TaskPriorityTier })}
                          className="w-full rounded-md border border-slate-300 bg-white px-2 py-1.5 text-xs font-mono text-slate-900 focus:border-blue-500 focus:outline-none dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100"
                        >
                          <option value="critical">CRITICAL (Chroniony)</option>
                          <option value="high">HIGH (Wysoki)</option>
                          <option value="normal">NORMAL (Standard)</option>
                          <option value="low">LOW (Tło)</option>
                        </select>
                      </div>
                      <div className="md:col-span-2">
                        <label className="mb-1 block text-[11px] font-medium text-slate-600 dark:text-slate-400">
                          Skill (opcjonalnie)
                        </label>
                        <select
                          value={task.skillSlug}
                          onChange={(e) => updateDraftTask(idx, { skillSlug: e.target.value })}
                          className="w-full rounded-md border border-slate-300 bg-white px-2 py-1.5 text-xs text-slate-900 focus:border-blue-500 focus:outline-none dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100"
                        >
                          <option value="">Brak</option>
                          {skills.map((s) => (
                            <option key={s.slug} value={s.slug}>
                              {s.slug}
                            </option>
                          ))}
                        </select>
                      </div>
                      <div className="md:col-span-2">
                        <label className="mb-1 block text-[11px] font-medium text-slate-600 dark:text-slate-400">
                          Dostawca AI
                        </label>
                        <select
                          value={task.providerId}
                          onChange={(e) => updateDraftTask(idx, { providerId: e.target.value })}
                          className="w-full rounded-md border border-slate-300 bg-white px-2 py-1.5 text-xs text-slate-900 focus:border-blue-500 focus:outline-none dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100"
                        >
                          <option value="">Domyślny</option>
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
                        <label className="text-[11px] font-medium text-slate-600 dark:text-slate-400">
                          Instrukcja / Prompt dla agenta
                        </label>
                        {task.dependsOn.length > 0 && (
                          <div className="flex flex-wrap items-center gap-1.5 text-[11px]">
                            <span className="text-slate-400">Wstaw wynik:</span>
                            {task.dependsOn.map((dep) => (
                              <button
                                key={dep}
                                type="button"
                                onClick={() =>
                                  updateDraftTask(idx, {
                                    prompt: `${task.prompt}\n{{task.${dep}.output}}`,
                                  })
                                }
                                className="rounded border border-slate-300 px-1.5 py-0.5 font-mono text-[10px] text-blue-600 hover:bg-blue-50 dark:border-slate-700 dark:text-blue-400 dark:hover:bg-slate-800 cursor-pointer"
                              >
                                +{dep}
                              </button>
                            ))}
                          </div>
                        )}
                      </div>
                      <textarea
                        rows={3}
                        value={task.prompt}
                        onChange={(e) => updateDraftTask(idx, { prompt: e.target.value })}
                        required
                        className="w-full rounded-md border border-slate-300 bg-white px-3 py-2 text-xs text-slate-900 focus:border-blue-500 focus:outline-none dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100"
                      />
                    </div>

                    <div className="grid grid-cols-1 gap-4 lg:grid-cols-12">
                      {/* Dependencies Selector */}
                      <div className="lg:col-span-5">
                        <div className="mb-1.5 text-[11px] font-medium text-slate-600 dark:text-slate-400">
                          Zależy od ukończenia zadań (DAG)
                        </div>
                        {otherKeys.length === 0 ? (
                          <p className="text-[11px] text-slate-400">Dodaj kolejne zadania, aby tworzyć zależności.</p>
                        ) : (
                          <div className="flex flex-wrap gap-1.5">
                            {otherKeys.map((k) => {
                              const checked = task.dependsOn.includes(k)
                              return (
                                <button
                                  key={k}
                                  type="button"
                                  onClick={() => toggleDependency(idx, k)}
                                  className={`rounded border px-2 py-1 font-mono text-[11px] transition-colors cursor-pointer ${
                                    checked
                                      ? 'border-blue-600 bg-blue-600/10 text-blue-700 dark:border-blue-500 dark:text-blue-300'
                                      : 'border-slate-200 text-slate-600 hover:border-slate-300 dark:border-slate-700 dark:text-slate-400'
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
                        <div className="mb-1.5 text-[11px] font-medium text-slate-600 dark:text-slate-400">
                          Dozwolone grupy narzędzi MCP
                        </div>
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
                                className={`rounded border px-2 py-0.5 font-mono text-[11px] transition-colors cursor-pointer ${
                                  active
                                    ? 'border-slate-700 bg-slate-900 text-white dark:border-slate-300 dark:bg-slate-200 dark:text-slate-900'
                                    : 'border-slate-200 text-slate-500 hover:border-slate-300 dark:border-slate-800 dark:text-slate-400'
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
                          <label className="mb-1 block text-[11px] font-medium text-slate-600 dark:text-slate-400">
                            Max kroków
                          </label>
                          <input
                            type="number"
                            min={1}
                            max={20}
                            value={task.maxSteps}
                            onChange={(e) =>
                              updateDraftTask(idx, { maxSteps: Math.max(1, Math.min(20, Number(e.target.value) || 6)) })
                            }
                            className="w-full rounded-md border border-slate-300 bg-white px-2 py-1 font-mono text-xs tabular-nums text-slate-900 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100"
                          />
                        </div>
                        <div>
                          <label className="mb-1 block text-[11px] font-medium text-slate-600 dark:text-slate-400">
                            Budżet tok.
                          </label>
                          <input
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
                            className="w-full rounded-md border border-slate-300 bg-white px-2 py-1 font-mono text-xs tabular-nums text-slate-900 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100"
                          />
                        </div>
                      </div>
                    </div>
                  </div>
                )
              })}
            </div>

            <div className="flex flex-wrap items-center justify-between gap-3 border-t border-slate-200 px-5 py-4 dark:border-slate-800">
              <div className="text-xs text-slate-500 dark:text-slate-400">
                {draftPlan.valid ? (
                  <span>
                    Gotowe do kolejkowania · <strong className="font-mono tabular-nums">{draftTasks.length}</strong> zadań w{' '}
                    <strong className="font-mono tabular-nums">{draftPlan.totalWaves}</strong> falach (max{' '}
                    <strong className="font-mono tabular-nums">{draftConcurrency}</strong> równolegle).
                  </span>
                ) : (
                  <span className="text-red-600 dark:text-red-400">{draftPlan.error}</span>
                )}
              </div>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => setMode('monitor')}
                  className="rounded-md border border-slate-300 px-3.5 py-2 text-xs font-medium text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:text-slate-300 dark:hover:bg-slate-800 cursor-pointer"
                >
                  Anuluj
                </button>
                <button
                  type="submit"
                  disabled={busyAction || !draftPlan.valid}
                  className="inline-flex items-center gap-1.5 rounded-md bg-blue-600 px-4 py-2 text-xs font-medium text-white hover:bg-blue-500 disabled:opacity-50 cursor-pointer"
                >
                  <Play className="h-3.5 w-3.5" />
                  {busyAction
                    ? 'Zapisywanie…'
                    : draftAutoStart
                      ? 'Zakolejkuj i uruchom w Dojo'
                      : 'Zapisz batch w kolejce'}
                </button>
              </div>
            </div>
          </section>
        </form>
      ) : (
        /* ==================== MONITOR MODE ==================== */
        <div className="grid grid-cols-1 gap-5 lg:grid-cols-12 items-start">
          {/* Left Queue Sidebar */}
          <aside className="rounded-lg border border-slate-200 bg-white dark:border-slate-800 dark:bg-[#111827] lg:col-span-4">
            <div className="space-y-3 border-b border-slate-200 p-4 dark:border-slate-800">
              <div className="relative">
                <Search className="pointer-events-none absolute left-2.5 top-2.5 h-3.5 w-3.5 text-slate-400" />
                <input
                  type="text"
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  placeholder="Szukaj batcha lub zadania…"
                  className="w-full rounded-md border border-slate-200 bg-slate-50/70 py-1.5 pl-8 pr-3 text-xs text-slate-900 placeholder:text-slate-400 focus:border-blue-500 focus:bg-white focus:outline-none dark:border-slate-800 dark:bg-slate-900/60 dark:text-slate-100"
                />
              </div>

              <div className="flex flex-wrap gap-1">
                {(
                  [
                    { id: 'all', label: 'Wszystkie' },
                    { id: 'running', label: 'Aktywne' },
                    { id: 'succeeded', label: 'Sukces' },
                    { id: 'issues', label: 'Błędy' },
                  ] as const
                ).map((tab) => (
                  <button
                    key={tab.id}
                    type="button"
                    onClick={() => setStatusFilter(tab.id)}
                    className={`rounded px-2.5 py-1 text-[11px] font-medium transition-colors cursor-pointer ${
                      statusFilter === tab.id
                        ? 'bg-slate-900 text-white dark:bg-slate-100 dark:text-slate-900'
                        : 'text-slate-600 hover:bg-slate-100 dark:text-slate-400 dark:hover:bg-slate-800'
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
                  <div key={i} className="h-16 animate-pulse rounded bg-slate-100 dark:bg-slate-800/60" />
                ))}
              </div>
            ) : filteredBatches.length === 0 ? (
              <div className="px-5 py-12 text-center space-y-3">
                <Layers className="mx-auto h-6 w-6 text-slate-400" />
                <p className="text-xs text-slate-500 dark:text-slate-400">
                  {batches.length === 0
                    ? 'Brak jeszcze zakolejkowanych batchy DAG.'
                    : 'Brak batchy pasujących do bieżących filtrów.'}
                </p>
                {batches.length === 0 && (
                  <button
                    type="button"
                    onClick={() => setMode('compose')}
                    className="inline-flex items-center gap-1.5 rounded-md bg-blue-600 px-3.5 py-2 text-xs font-medium text-white hover:bg-blue-500 cursor-pointer"
                  >
                    <Plus className="h-3.5 w-3.5" />
                    Utwórz pierwszy batch DAG
                  </button>
                )}
              </div>
            ) : (
              <div className="divide-y divide-slate-100 max-h-[680px] overflow-y-auto dark:divide-slate-800/70">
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
                          ? 'bg-blue-600/10'
                          : 'hover:bg-slate-50 dark:hover:bg-slate-800/40'
                      }`}
                    >
                      <div className="flex items-start justify-between gap-2">
                        <span className="truncate text-xs font-semibold text-slate-900 dark:text-slate-100">
                          {b.name}
                        </span>
                        <span className={`shrink-0 text-[11px] font-medium ${st.textClass}`}>{st.label}</span>
                      </div>
                      <div className="mt-1 flex flex-wrap items-center gap-x-2 text-[11px] font-mono tabular-nums text-slate-500 dark:text-slate-400">
                        <span>
                          {doneCount}/{b.tasks.length} zadań
                        </span>
                        <span>·</span>
                        <span>{b.totalWaves} fal</span>
                        <span>·</span>
                        <span>×{b.concurrency}</span>
                      </div>
                      <div className="mt-2 h-1.5 w-full overflow-hidden rounded-full bg-slate-200 dark:bg-slate-800">
                        <div
                          className={`h-full transition-all ${
                            b.status === 'failed'
                              ? 'bg-red-500'
                              : b.status === 'partial'
                                ? 'bg-amber-500'
                                : b.status === 'running'
                                  ? 'bg-blue-500'
                                  : 'bg-emerald-500'
                          }`}
                          style={{ width: `${pct}%` }}
                        />
                      </div>
                      <div className="mt-1.5 font-mono text-[10px] tabular-nums text-slate-400">
                        {formatTimestamp(b.createdAt)}
                      </div>
                    </button>
                  )
                })}
              </div>
            )}
          </aside>

          {/* Right Detail Workspace */}
          <div className="space-y-4 lg:col-span-8">
            {!activeBatch ? (
              <div className="rounded-lg border border-slate-200 bg-white px-6 py-16 text-center dark:border-slate-800 dark:bg-[#111827]">
                <p className="text-sm font-medium text-slate-700 dark:text-slate-200">
                  Wybierz batch z kolejki po lewej lub zbuduj nowy graf zadań
                </p>
                <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
                  Każde zadanie uruchamia pełny proces agenta w środowisku Dojo z politykami bezpieczeństwa, śladami i bramką zgód.
                </p>
                <button
                  type="button"
                  onClick={() => setMode('compose')}
                  className="mt-4 inline-flex items-center gap-1.5 rounded-md bg-blue-600 px-4 py-2 text-xs font-medium text-white hover:bg-blue-500 cursor-pointer"
                >
                  <Plus className="h-3.5 w-3.5" />
                  Nowy batch DAG
                </button>
              </div>
            ) : (
              <>
                {/* Batch Control Header */}
                <section className="rounded-lg border border-slate-200 bg-white p-5 dark:border-slate-800 dark:bg-[#111827]">
                  <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
                    <div className="min-w-0">
                      <div className="flex flex-wrap items-center gap-2">
                        <h3 className="truncate text-base font-semibold text-slate-900 dark:text-slate-100">
                          {activeBatch.name}
                        </h3>
                        <span className={`text-xs font-semibold ${batchStatusMeta(activeBatch.status).textClass}`}>
                          · {batchStatusMeta(activeBatch.status).label}
                        </span>
                      </div>
                      {activeBatch.description && (
                        <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">{activeBatch.description}</p>
                      )}
                      <div className="mt-2 flex flex-wrap items-center gap-x-2 gap-y-1 font-mono text-[11px] tabular-nums text-slate-500 dark:text-slate-400">
                        <span>{activeBatch.id}</span>
                        <span>·</span>
                        <span>równoległość max {activeBatch.concurrency}</span>
                        <span>·</span>
                        <span>
                          polityka:{' '}
                          {activeBatch.failurePolicy === 'fail_fast' ? 'fail-fast' : 'pomiń zależne'}
                        </span>
                        <span>·</span>
                        <span>autor: {activeBatch.createdBy}</span>
                      </div>
                    </div>

                    <div className="flex flex-wrap items-center gap-2 shrink-0">
                      {activeBatch.status === 'queued' && (
                        <button
                          type="button"
                          disabled={busyAction}
                          onClick={() => void handleBatchControl('start', activeBatch.id)}
                          className="inline-flex items-center gap-1.5 rounded-md bg-blue-600 px-3 py-1.5 text-xs font-medium text-white hover:bg-blue-500 disabled:opacity-50 cursor-pointer"
                        >
                          <Play className="h-3.5 w-3.5" />
                          Uruchom
                        </button>
                      )}
                      {activeBatch.status === 'running' && (
                        <button
                          type="button"
                          disabled={busyAction}
                          onClick={() => void handleBatchControl('cancel', activeBatch.id)}
                          className="inline-flex items-center gap-1.5 rounded-md border border-red-300 px-3 py-1.5 text-xs font-medium text-red-700 hover:bg-red-50 disabled:opacity-50 dark:border-red-900/70 dark:text-red-400 dark:hover:bg-red-950/40 cursor-pointer"
                        >
                          <Square className="h-3.5 w-3.5" />
                          Anuluj batch
                        </button>
                      )}
                      {activeBatch.status !== 'running' && batchStats?.retryable && (
                        <button
                          type="button"
                          disabled={busyAction}
                          onClick={() => void handleBatchControl('retry', activeBatch.id)}
                          className="inline-flex items-center gap-1.5 rounded-md border border-blue-300 px-3 py-1.5 text-xs font-medium text-blue-700 hover:bg-blue-50 disabled:opacity-50 dark:border-blue-800 dark:text-blue-400 dark:hover:bg-blue-950/30 cursor-pointer"
                        >
                          <RotateCcw className="h-3.5 w-3.5" />
                          Ponów nieudane
                        </button>
                      )}
                      <button
                        type="button"
                        onClick={() => cloneBatchToComposer(activeBatch)}
                        className="inline-flex items-center gap-1.5 rounded-md border border-slate-200 px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:text-slate-300 dark:hover:bg-slate-800 cursor-pointer"
                      >
                        <Copy className="h-3.5 w-3.5" />
                        Klonuj
                      </button>
                      {activeBatch.status !== 'running' && (
                        <button
                          type="button"
                          disabled={busyAction}
                          onClick={() => void handleBatchControl('delete', activeBatch.id)}
                          title="Usuń batch"
                          aria-label="Usuń batch"
                          className="rounded-md border border-slate-200 p-1.5 text-slate-500 hover:text-red-600 dark:border-slate-700 dark:text-slate-400 dark:hover:text-red-400 cursor-pointer"
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </button>
                      )}
                    </div>
                  </div>

                  {/* 4-Column KPI Strip */}
                  {batchStats && (
                    <div className="mt-4 grid grid-cols-2 gap-3 border-t border-slate-200 pt-4 sm:grid-cols-4 dark:border-slate-800">
                      <div>
                        <div className="text-[11px] text-slate-500 dark:text-slate-400">Ukończone zadania</div>
                        <div className="mt-1 font-mono text-lg font-semibold tabular-nums text-slate-900 dark:text-slate-100">
                          {batchStats.succeeded}/{batchStats.total}
                        </div>
                      </div>
                      <div>
                        <div className="text-[11px] text-slate-500 dark:text-slate-400">Równoległość / Governor</div>
                        <div className="mt-1 font-mono text-lg font-semibold tabular-nums text-slate-900 dark:text-slate-100">
                          {batchStats.running}/{activeBatch.governorAppliedLimit ?? activeBatch.concurrency}
                          <span className="ml-1.5 text-xs font-normal text-slate-400">
                            · max ×{activeBatch.concurrency} · {activeBatch.totalWaves} fal
                          </span>
                        </div>
                      </div>
                      <div>
                        <div className="text-[11px] text-slate-500 dark:text-slate-400">Zużyte tokeny</div>
                        <div className="mt-1 font-mono text-lg font-semibold tabular-nums text-slate-900 dark:text-slate-100">
                          {new Intl.NumberFormat('pl-PL').format(activeBatch.totalTokensUsed)}
                        </div>
                      </div>
                      <div>
                        <div className="text-[11px] text-slate-500 dark:text-slate-400">Czas wykonania</div>
                        <div className="mt-1 font-mono text-lg font-semibold tabular-nums text-slate-900 dark:text-slate-100">
                          {formatDuration(activeBatch.startedAt, activeBatch.finishedAt)}
                        </div>
                      </div>
                    </div>
                  )}
                </section>

                {/* Interactive D3 Batch DAG Graph */}
                <section className="rounded-lg border border-slate-200 bg-white p-5 dark:border-slate-800 dark:bg-[#111827]">
                  <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
                    <div>
                      <h4 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                        Graf wykonania DAG (D3.js)
                      </h4>
                      <p className="text-xs text-slate-500 dark:text-slate-400">
                        Kliknij dowolny węzeł, aby podejrzeć jego kroki, wynik oraz przejść do szczegółów uruchomienia w Dojo.
                      </p>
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
                <section className="rounded-lg border border-slate-200 bg-white dark:border-slate-800 dark:bg-[#111827]">
                  <div className="border-b border-slate-200 px-5 py-3 dark:border-slate-800">
                    <h4 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                      Harmonogram i status zadań
                    </h4>
                  </div>
                  <div className="overflow-x-auto">
                    <table className="w-full text-left text-xs">
                      <thead>
                        <tr className="border-b border-slate-100 text-[11px] font-medium text-slate-500 dark:border-slate-800/80 dark:text-slate-400">
                          <th className="px-5 py-2.5">Zadanie</th>
                          <th className="px-3 py-2.5">Fala</th>
                          <th className="px-3 py-2.5">Zależności</th>
                          <th className="px-3 py-2.5">Status</th>
                          <th className="px-3 py-2.5 text-right">Kroki</th>
                          <th className="px-3 py-2.5 text-right">Tokeny</th>
                          <th className="px-5 py-2.5 text-right">Dojo</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-100 dark:divide-slate-800/70">
                        {activeBatch.tasks.map((t) => {
                          const st = taskStatusMeta(t.status)
                          const isSelected = selectedTaskKey === t.key
                          return (
                            <tr
                              key={t.key}
                              onClick={() => setSelectedTaskKey(t.key)}
                              className={`cursor-pointer transition-colors ${
                                isSelected
                                  ? 'bg-blue-600/10'
                                  : 'hover:bg-slate-50/70 dark:hover:bg-slate-800/30'
                              }`}
                            >
                              <td className="px-5 py-2.5">
                                <div className="font-medium text-slate-900 dark:text-slate-100">{t.title}</div>
                                <div className="font-mono text-[10px] text-slate-400">
                                  <span>{t.key}</span>
                                  <span aria-hidden="true"> · </span>
                                  <span
                                    className={
                                      t.priority === 'critical'
                                        ? 'text-emerald-600 dark:text-emerald-400 font-semibold'
                                        : t.priority === 'high'
                                          ? 'text-blue-600 dark:text-blue-400'
                                          : 'text-slate-400'
                                    }
                                  >
                                    {(t.priority ?? 'normal').toUpperCase()}
                                  </span>
                                </div>
                              </td>
                              <td className="px-3 py-2.5 font-mono tabular-nums text-slate-600 dark:text-slate-300">
                                F{t.wave + 1}
                              </td>
                              <td className="px-3 py-2.5 font-mono text-[11px] text-slate-500 dark:text-slate-400">
                                {t.dependsOn.length > 0 ? t.dependsOn.join(', ') : '—'}
                              </td>
                              <td className={`px-3 py-2.5 font-medium ${st.textClass}`}>{st.label}</td>
                              <td className="px-3 py-2.5 text-right font-mono tabular-nums text-slate-700 dark:text-slate-300">
                                {t.stepsUsed}/{t.maxSteps}
                              </td>
                              <td className="px-3 py-2.5 text-right font-mono tabular-nums text-slate-700 dark:text-slate-300">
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
                                    className="inline-flex items-center gap-1 font-mono text-[11px] font-medium text-blue-600 hover:text-blue-500 dark:text-blue-400 cursor-pointer"
                                  >
                                    <span>Dojo</span>
                                    <ArrowUpRight className="h-3 w-3" />
                                  </button>
                                ) : (
                                  <span className="font-mono text-[11px] text-slate-400">—</span>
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
                  <section className="rounded-lg border border-slate-200 bg-white p-5 space-y-4 dark:border-slate-800 dark:bg-[#111827]">
                    <div className="flex flex-wrap items-start justify-between gap-3">
                      <div>
                        <div className="flex items-center gap-2">
                          <h4 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                            {selectedTask.title}
                          </h4>
                          <span className="font-mono text-xs text-slate-400">({selectedTask.key})</span>
                        </div>
                        <div className="mt-1 flex flex-wrap items-center gap-x-2 text-[11px] font-mono tabular-nums text-slate-500 dark:text-slate-400">
                          <span className={taskStatusMeta(selectedTask.status).textClass}>
                            {taskStatusMeta(selectedTask.status).label}
                          </span>
                          <span>·</span>
                          <span>Fala {selectedTask.wave + 1}</span>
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
                          <span>czas: {formatDuration(selectedTask.startedAt, selectedTask.finishedAt)}</span>
                        </div>
                      </div>

                      {selectedTask.runId && (
                        <button
                          type="button"
                          onClick={() => onNavigate('dojo', selectedTask.runId!)}
                          className="inline-flex items-center gap-1.5 rounded-md bg-blue-600 px-3 py-1.5 text-xs font-medium text-white hover:bg-blue-500 cursor-pointer"
                        >
                          <span>Otwórz w Poligonie (Dojo)</span>
                          <ArrowUpRight className="h-3.5 w-3.5" />
                        </button>
                      )}
                    </div>

                    <div className="space-y-3 border-t border-slate-200 pt-3 dark:border-slate-800">
                      <div>
                        <div className="mb-1 text-[11px] font-medium text-slate-500 dark:text-slate-400">Prompt</div>
                        <pre className="whitespace-pre-wrap rounded-md border border-slate-200 bg-slate-50 p-3 font-mono text-[11px] text-slate-700 dark:border-slate-800 dark:bg-slate-900/60 dark:text-slate-300">
                          {selectedTask.prompt}
                        </pre>
                      </div>

                      {selectedTask.error && (
                        <div>
                          <div className="mb-1 text-[11px] font-medium text-red-600 dark:text-red-400">
                            Powód błędu / blokady
                          </div>
                          <div className="rounded-md border border-red-200 bg-red-50/70 p-3 font-mono text-xs text-red-700 dark:border-red-900/60 dark:bg-red-950/30 dark:text-red-300">
                            {selectedTask.error}
                          </div>
                        </div>
                      )}

                      {selectedTask.outputExcerpt && (
                        <div>
                          <div className="mb-1 text-[11px] font-medium text-emerald-600 dark:text-emerald-400">
                            Wynik końcowy zadania
                          </div>
                          <pre className="max-h-64 overflow-y-auto whitespace-pre-wrap rounded-md border border-slate-200 bg-slate-50 p-3 font-mono text-[11px] text-slate-800 dark:border-slate-800 dark:bg-slate-900/60 dark:text-slate-200">
                            {selectedTask.outputExcerpt}
                          </pre>
                        </div>
                      )}

                      {selectedTaskRun && selectedTaskRun.steps.length > 0 && (
                        <div>
                          <div className="mb-1.5 text-[11px] font-medium text-slate-500 dark:text-slate-400">
                            Ostatnie kroki wykonania w Dojo ({selectedTaskRun.steps.length})
                          </div>
                          <div className="divide-y divide-slate-100 rounded-md border border-slate-200 dark:divide-slate-800 dark:border-slate-800">
                            {selectedTaskRun.steps.slice(-6).map((step) => (
                              <div key={step.index} className="flex items-start justify-between gap-3 px-3 py-2 text-xs">
                                <div className="min-w-0">
                                  <span className="font-mono text-[10px] text-slate-400">#{step.index} </span>
                                  <span className="font-medium text-slate-800 dark:text-slate-200">{step.title}</span>
                                  {step.tool && (
                                    <span className="ml-1.5 font-mono text-[11px] text-blue-600 dark:text-blue-400">
                                      {step.tool}
                                    </span>
                                  )}
                                </div>
                                <span className="shrink-0 font-mono text-[10px] tabular-nums text-slate-400">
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
