import { randomBytes } from 'node:crypto'
import { dirname, join } from 'node:path'

import { ensureDir, readTextFile, writeFileAtomic } from '../../agent-env-mcp-server/src/lib/fsx.js'
import { withLock } from '../../agent-env-mcp-server/src/lib/lock.js'
import { redactText } from '../../agent-env-mcp-server/src/lib/redact.js'
import { describeError } from '../../agent-env-mcp-server/src/lib/result.js'
import type { UnifiedStores } from '../../agent-env-mcp-server/src/runtime.js'
import {
  normalizeTaskPriority,
  type TaskPriorityTier,
} from '../../agent-env-mcp-server/src/store/resource-governor.js'
import { TERMINAL_RUN_STATUSES, type AgentRunRecord } from '../../agent-env-mcp-server/src/store/runs.js'
import type { AgentRunnerManager, ServerEventHub } from './ai-engine.js'

export type BatchTaskStatus =
  | 'pending'
  | 'running'
  | 'awaiting_approval'
  | 'succeeded'
  | 'failed'
  | 'blocked'
  | 'cancelled'

export type BatchStatus =
  | 'queued'
  | 'running'
  | 'succeeded'
  | 'partial'
  | 'failed'
  | 'cancelled'

export type BatchFailurePolicy = 'skip_dependents' | 'fail_fast'

export interface BatchTaskInput {
  key: string
  title: string
  prompt: string
  priority?: TaskPriorityTier
  dependsOn?: string[]
  skillSlug?: string | null
  skillVersion?: string | null
  providerId?: string | null
  model?: string | null
  allowedToolGroups?: string[]
  maxSteps?: number
  maxDurationMs?: number
  maxTokenBudget?: number
}

export interface BatchTaskRecord {
  key: string
  title: string
  prompt: string
  priority: TaskPriorityTier
  dependsOn: string[]
  wave: number
  skillSlug: string | null
  skillVersion: string | null
  providerId: string | null
  model: string | null
  allowedToolGroups: string[]
  maxSteps: number
  maxDurationMs: number
  maxTokenBudget: number
  status: BatchTaskStatus
  runId: string | null
  stepsUsed: number
  tokensUsed: number
  outputExcerpt: string | null
  error: string | null
  startedAt: string | null
  finishedAt: string | null
}

export interface BatchRecord {
  id: string
  name: string
  description: string
  status: BatchStatus
  concurrency: number
  governorAppliedLimit?: number
  governorPressureLevel?: 'nominal' | 'elevated' | 'high' | 'critical'
  governorNote?: string | null
  failurePolicy: BatchFailurePolicy
  passUpstreamContext: boolean
  tasks: BatchTaskRecord[]
  totalWaves: number
  totalTokensUsed: number
  createdBy: string
  createdAt: string
  startedAt: string | null
  updatedAt: string
  finishedAt: string | null
}

interface BatchesFile {
  version: 1
  batches: BatchRecord[]
}

const KEY_REGEX = /^[a-zA-Z0-9_-]{1,40}$/
const MAX_BATCHES_STORED = 100
const MAX_OUTPUT_EXCERPT = 4000
const MAX_UPSTREAM_INJECT_CHARS = 2400

export function validateAndPlanBatchDag(tasks: BatchTaskInput[]): {
  wavesByKey: Map<string, number>
  totalWaves: number
  topologicalOrder: string[]
} {
  if (!Array.isArray(tasks) || tasks.length === 0) {
    throw new Error('Batch musi zawierać co najmniej 1 zadanie agenta.')
  }
  if (tasks.length > 24) {
    throw new Error('Maksymalna liczba zadań w jednym batchu to 24.')
  }

  const keySet = new Set<string>()
  const depsByKey = new Map<string, string[]>()

  for (const t of tasks) {
    const key = t.key.trim()
    if (!KEY_REGEX.test(key)) {
      throw new Error(
        `Nieprawidłowy identyfikator zadania "${t.key}". Dozwolone są litery, cyfry, "-" i "_" (1–40 znaków).`,
      )
    }
    if (keySet.has(key)) {
      throw new Error(`Duplikat identyfikatora zadania "${key}" w batchu.`)
    }
    keySet.add(key)
  }

  for (const t of tasks) {
    const key = t.key.trim()
    const cleanDeps = Array.from(new Set((t.dependsOn ?? []).map((d) => d.trim()).filter(Boolean)))
    for (const dep of cleanDeps) {
      if (dep === key) {
        throw new Error(`Zadanie "${key}" nie może zależeć od samego siebie.`)
      }
      if (!keySet.has(dep)) {
        throw new Error(`Zadanie "${key}" wskazuje nieistniejącą zależność "${dep}".`)
      }
    }
    depsByKey.set(key, cleanDeps)
  }

  // Kahn's topological sort + longest-path wave assignment
  const inDegree = new Map<string, number>()
  const dependents = new Map<string, string[]>()
  for (const key of keySet) {
    inDegree.set(key, 0)
    dependents.set(key, [])
  }

  for (const [key, deps] of depsByKey.entries()) {
    inDegree.set(key, deps.length)
    for (const dep of deps) {
      dependents.get(dep)!.push(key)
    }
  }

  const queue: string[] = []
  const wavesByKey = new Map<string, number>()

  for (const [key, deg] of inDegree.entries()) {
    if (deg === 0) {
      queue.push(key)
      wavesByKey.set(key, 0)
    }
  }

  const topologicalOrder: string[] = []
  while (queue.length > 0) {
    const current = queue.shift()!
    topologicalOrder.push(current)
    const currentWave = wavesByKey.get(current) ?? 0
    for (const next of dependents.get(current) ?? []) {
      const nextWave = Math.max(wavesByKey.get(next) ?? 0, currentWave + 1)
      wavesByKey.set(next, nextWave)
      const remaining = (inDegree.get(next) ?? 1) - 1
      inDegree.set(next, remaining)
      if (remaining === 0) {
        queue.push(next)
      }
    }
  }

  if (topologicalOrder.length !== keySet.size) {
    const cyclicKeys = Array.from(keySet).filter((k) => !topologicalOrder.includes(k))
    throw new Error(
      `Wykryto cykl zależności (DAG nie może zawierać pętli) w zadaniach: ${cyclicKeys.join(', ')}.`,
    )
  }

  let maxWave = 0
  for (const w of wavesByKey.values()) {
    if (w > maxWave) maxWave = w
  }

  return {
    wavesByKey,
    totalWaves: maxWave + 1,
    topologicalOrder,
  }
}

export function renderTaskPromptWithUpstream(
  task: BatchTaskRecord,
  completedOutputs: Map<string, string>,
  passUpstreamContext: boolean,
): string {
  let prompt = task.prompt
  let referencedAny = false

  for (const depKey of task.dependsOn) {
    const rawOut = completedOutputs.get(depKey) ?? ''
    const bounded = rawOut.length > MAX_UPSTREAM_INJECT_CHARS
      ? `${rawOut.slice(0, MAX_UPSTREAM_INJECT_CHARS)}\n…[skrócono wynik zadania ${depKey}]`
      : rawOut
    const token = `{{task.${depKey}.output}}`
    if (prompt.includes(token)) {
      referencedAny = true
      prompt = prompt.split(token).join(bounded)
    }
  }

  if (passUpstreamContext && !referencedAny && task.dependsOn.length > 0) {
    const sections: string[] = []
    for (const depKey of task.dependsOn) {
      const out = completedOutputs.get(depKey)
      if (out && out.trim()) {
        const bounded = out.length > MAX_UPSTREAM_INJECT_CHARS
          ? `${out.slice(0, MAX_UPSTREAM_INJECT_CHARS)}\n…[skrócono]`
          : out
        sections.push(`### Wynik zadania nadrzędnego "${depKey}":\n${bounded}`)
      }
    }
    if (sections.length > 0) {
      prompt = `${prompt}\n\n---\nKontekst z ukończonych zależności tego batcha:\n${sections.join('\n\n')}`
    }
  }

  return prompt
}

export class BatchRunnerManager {
  private readonly file: string
  private readonly stores: UnifiedStores
  private readonly runner: AgentRunnerManager
  private readonly hub: ServerEventHub
  private readonly activeLoops = new Map<string, { cancelled: boolean }>()

  constructor(stores: UnifiedStores, runner: AgentRunnerManager, hub: ServerEventHub) {
    this.stores = stores
    this.runner = runner
    this.hub = hub
    this.file = join(stores.config.home, 'batches.json')
  }

  private get lockDir(): string {
    return join(dirname(this.file), '.locks')
  }

  private async init(): Promise<void> {
    await ensureDir(dirname(this.file))
  }

  private async loadAll(): Promise<BatchRecord[]> {
    const raw = await readTextFile(this.file)
    if (raw === null) return []
    let parsed: Partial<BatchesFile> | null
    try {
      parsed = JSON.parse(raw)
    } catch {
      throw new Error('Nieprawidłowy JSON w pliku zadań grupowych.')
    }
    if (parsed?.version !== 1 || !Array.isArray(parsed.batches) ||
        !parsed.batches.every(b => typeof b?.id === 'string' && Array.isArray(b.tasks))) {
      throw new Error('Nieprawidłowa struktura pliku zadań grupowych.')
    }
    return parsed.batches
  }

  private async saveAll(batches: BatchRecord[]): Promise<void> {
    await this.init()
    let excess = batches.length - MAX_BATCHES_STORED
    const retained = batches.filter(batch => {
      if (excess <= 0 || batch.status === 'running' || batch.status === 'queued') return true
      excess--
      return false
    })
    if (excess > 0) throw new Error('Osiągnięto limit aktywnych grup zadań.')
    const payload: BatchesFile = { version: 1, batches: retained }
    await writeFileAtomic(this.file, `${JSON.stringify(payload, null, 2)}\n`)
  }

  private async mutateBatch(
    batchId: string,
    mutator: (batch: BatchRecord) => void,
  ): Promise<BatchRecord | null> {
    return withLock(this.lockDir, 'batches', async () => {
      const all = await this.loadAll()
      const batch = all.find((b) => b.id === batchId)
      if (!batch) return null
      mutator(batch)
      batch.totalTokensUsed = batch.tasks.reduce((sum, t) => sum + (t.tokensUsed || 0), 0)
      batch.updatedAt = new Date().toISOString()
      await this.saveAll(all)
      return batch
    })
  }

  async list(limit = 40): Promise<BatchRecord[]> {
    await this.init()
    const all = await this.loadAll()
    return all
      .sort((a, b) => b.createdAt.localeCompare(a.createdAt))
      .slice(0, Math.max(1, Math.min(limit, 100)))
  }

  async get(batchId: string): Promise<{
    batch: BatchRecord
    runsByTaskKey: Record<string, AgentRunRecord>
  } | null> {
    const all = await this.loadAll()
    const batch = all.find((b) => b.id === batchId)
    if (!batch) return null

    const runsByTaskKey: Record<string, AgentRunRecord> = {}
    await Promise.all(
      batch.tasks.map(async (t) => {
        if (!t.runId) return
        const run = await this.stores.runs.get(t.runId)
        if (run) {
          runsByTaskKey[t.key] = run
        }
      }),
    )

    return { batch, runsByTaskKey }
  }

  async createBatch(input: {
    name: string
    description?: string
    concurrency?: number
    failurePolicy?: BatchFailurePolicy
    passUpstreamContext?: boolean
    autoStart?: boolean
    createdBy?: string
    tasks: BatchTaskInput[]
  }): Promise<BatchRecord> {
    const plan = validateAndPlanBatchDag(input.tasks)
    const now = new Date().toISOString()
    const concurrency = Math.max(1, Math.min(Math.round(input.concurrency ?? 3), 6))
    const failurePolicy: BatchFailurePolicy =
      input.failurePolicy === 'fail_fast' ? 'fail_fast' : 'skip_dependents'
    const passUpstreamContext = input.passUpstreamContext !== false

    const tasks: BatchTaskRecord[] = input.tasks.map((t) => {
      const key = t.key.trim()
      return {
        key,
        title: redactText(t.title.trim() || key),
        prompt: redactText(t.prompt.trim()),
        priority: normalizeTaskPriority(t.priority),
        dependsOn: Array.from(new Set((t.dependsOn ?? []).map((d) => d.trim()).filter(Boolean))),
        wave: plan.wavesByKey.get(key) ?? 0,
        skillSlug: t.skillSlug?.trim() || null,
        skillVersion: t.skillVersion?.trim() || null,
        providerId: t.providerId?.trim() || null,
        model: t.model?.trim() || null,
        allowedToolGroups: t.allowedToolGroups?.length
          ? t.allowedToolGroups
          : ['environment', 'files', 'memory', 'skills', 'graph', 'tasks'],
        maxSteps: Math.max(1, Math.min(t.maxSteps ?? 6, 20)),
        maxDurationMs: Math.max(5_000, Math.min(t.maxDurationMs ?? 90_000, 240_000)),
        maxTokenBudget: Math.max(500, Math.min(t.maxTokenBudget ?? 24_000, 150_000)),
        status: 'pending',
        runId: null,
        stepsUsed: 0,
        tokensUsed: 0,
        outputExcerpt: null,
        error: null,
        startedAt: null,
        finishedAt: null,
      }
    })

    const batch: BatchRecord = {
      id: `batch_${Date.now().toString(36)}${randomBytes(3).toString('hex')}`,
      name: redactText(input.name.trim()),
      description: redactText((input.description ?? '').trim()),
      status: 'queued',
      concurrency,
      failurePolicy,
      passUpstreamContext,
      tasks,
      totalWaves: plan.totalWaves,
      totalTokensUsed: 0,
      createdBy: input.createdBy?.trim() || 'operator',
      createdAt: now,
      startedAt: null,
      updatedAt: now,
      finishedAt: null,
    }

    await withLock(this.lockDir, 'batches', async () => {
      const all = await this.loadAll()
      all.push(batch)
      await this.saveAll(all)
    })

    this.hub.publish('batch_updated', { batchId: batch.id, status: batch.status })

    if (input.autoStart !== false) {
      return this.startBatch(batch.id)
    }

    return batch
  }

  async startBatch(batchId: string): Promise<BatchRecord> {
    let claimed = false
    const updated = await this.mutateBatch(batchId, (b) => {
      if (b.status === 'running') return
      if (b.status !== 'queued') {
        throw new Error(`Batch ${batchId} ma status "${b.status}" i nie może zostać ponownie uruchomiony bezpośrednio.`)
      }
      claimed = true
      b.status = 'running'
      if (!b.startedAt) b.startedAt = new Date().toISOString()
      b.finishedAt = null
    })
    if (!updated) throw new Error(`Nie znaleziono batcha ${batchId}.`)

    if (!claimed) return updated
    this.hub.publish('batch_updated', { batchId, status: updated.status })
    this.spawnOrchestrator(batchId)
    return updated
  }

  async retryFailed(batchId: string): Promise<BatchRecord> {
    if (this.activeLoops.has(batchId)) {
      throw new Error(`Batch ${batchId} jest aktualnie w trakcie wykonywania.`)
    }
    const updated = await this.mutateBatch(batchId, (b) => {
      if (b.status === 'running') throw new Error('Batch jest aktualnie w trakcie wykonywania.')
      const retryable = b.tasks.filter((t) => t.status === 'failed' || t.status === 'blocked' || t.status === 'cancelled')
      if (retryable.length === 0) {
        throw new Error('Brak nieudanych, zablokowanych lub anulowanych zadań do ponowienia.')
      }
      for (const task of retryable) {
        task.status = 'pending'
        task.runId = null
        task.stepsUsed = 0
        task.tokensUsed = 0
        task.outputExcerpt = null
        task.error = null
        task.startedAt = null
        task.finishedAt = null
      }
      b.status = 'running'
      b.finishedAt = null
    })
    if (!updated) throw new Error(`Nie znaleziono batcha ${batchId}.`)

    this.hub.publish('batch_updated', { batchId, status: updated.status })
    this.spawnOrchestrator(batchId)
    return updated
  }

  async cancelBatch(batchId: string): Promise<BatchRecord> {
    const loopState = this.activeLoops.get(batchId)
    if (loopState) {
      loopState.cancelled = true
    }

    const runIds: string[] = []
    const now = new Date().toISOString()
    const updated = await this.mutateBatch(batchId, (b) => {
      if (b.status !== 'running' && b.status !== 'queued') return
      for (const t of b.tasks) {
        if (t.runId && (t.status === 'running' || t.status === 'awaiting_approval')) runIds.push(t.runId)
        if (t.status === 'pending' || t.status === 'running' || t.status === 'awaiting_approval') {
          t.status = 'cancelled'
          t.finishedAt = now
          t.error = t.error ?? 'Batch anulowany przez operatora.'
        }
      }
      b.status = 'cancelled'
      b.finishedAt = now
    })
    if (!updated) throw new Error(`Nie znaleziono batcha ${batchId}.`)

    await Promise.all(runIds.map(id => this.runner.requestCancel(id).catch(() => undefined)))
    this.hub.publish('batch_updated', { batchId, status: updated.status })
    return updated
  }

  async deleteBatch(batchId: string): Promise<boolean> {
    if (this.activeLoops.has(batchId)) {
      throw new Error('Nie można usunąć działającego batcha. Najpierw go anuluj.')
    }
    let deleted = false
    await withLock(this.lockDir, 'batches', async () => {
      const all = await this.loadAll()
      const idx = all.findIndex((b) => b.id === batchId)
      if (idx === -1) return
      if (all[idx]!.status === 'running') {
        throw new Error('Nie można usunąć działającego batcha. Najpierw go anuluj.')
      }
      all.splice(idx, 1)
      await this.saveAll(all)
      deleted = true
    })
    if (deleted) {
      this.hub.publish('batch_updated', { batchId, deleted: true })
    }
    return deleted
  }

  getActiveBatchesCount(): number {
    return this.activeLoops.size
  }

  async stopAll(): Promise<void> {
    for (const state of this.activeLoops.values()) {
      state.cancelled = true
    }
    this.activeLoops.clear()
  }

  private spawnOrchestrator(batchId: string): void {
    const loopState = { cancelled: false }
    this.activeLoops.set(batchId, loopState)

    void this.orchestrateBatch(batchId, loopState)
      .catch(async (err) => {
        await this.mutateBatch(batchId, (b) => {
          if (b.status === 'running') {
            b.status = 'failed'
            b.finishedAt = new Date().toISOString()
            for (const t of b.tasks) {
              if (t.status === 'pending' || t.status === 'running' || t.status === 'awaiting_approval') {
                t.status = 'failed'
                t.error = describeError(err)
                t.finishedAt = b.finishedAt
              }
            }
          }
        })
        this.hub.publish('batch_updated', { batchId, status: 'failed' })
      })
      .finally(() => {
        this.activeLoops.delete(batchId)
      })
  }

  private async orchestrateBatch(batchId: string, loopState: { cancelled: boolean }): Promise<void> {
    const inFlight = new Map<string, Promise<void>>()

    const completedOutputs = new Map<string, string>()

    const syncCompletedOutputs = async () => {
      const cur = await this.get(batchId)
      if (!cur) return null
      for (const t of cur.batch.tasks) {
        if (t.status === 'succeeded') {
          const runOut = cur.runsByTaskKey[t.key]?.finalOutput ?? t.outputExcerpt ?? ''
          completedOutputs.set(t.key, runOut)
        }
      }
      return cur.batch
    }

    while (!loopState.cancelled) {
      const activeAtRead = inFlight.size
      const batch = await syncCompletedOutputs()
      if (!batch || batch.status === 'cancelled') break

      const statusByKey = new Map<string, BatchTaskStatus>(batch.tasks.map((t) => [t.key, t.status]))
      const anyFailed = batch.tasks.some((t) => t.status === 'failed' || t.status === 'cancelled')

      // 1. Mark newly blocked tasks based on failurePolicy
      const newlyBlocked: Array<{ key: string; reason: string }> = []
      for (const task of batch.tasks) {
        if (task.status !== 'pending') continue
        if (batch.failurePolicy === 'fail_fast' && anyFailed) {
          newlyBlocked.push({
            key: task.key,
            reason: 'Zatrzymano (polityka fail-fast po błędzie w batchu).',
          })
          continue
        }
        const badDeps = task.dependsOn.filter((dep) => {
          const st = statusByKey.get(dep)
          return st === 'failed' || st === 'blocked' || st === 'cancelled'
        })
        if (badDeps.length > 0) {
          newlyBlocked.push({
            key: task.key,
            reason: `Zablokowane z powodu niepowodzenia zależności: ${badDeps.join(', ')}.`,
          })
        }
      }

      if (newlyBlocked.length > 0) {
        const now = new Date().toISOString()
        await this.mutateBatch(batchId, (b) => {
          for (const item of newlyBlocked) {
            const target = b.tasks.find((t) => t.key === item.key)
            if (target && target.status === 'pending') {
              target.status = 'blocked'
              target.error = item.reason
              target.finishedAt = now
            }
          }
        })
        this.hub.publish('batch_updated', { batchId, status: 'running' })
        continue
      }

      if (batch.failurePolicy === 'fail_fast' && anyFailed) {
        const active = batch.tasks.filter(t => t.runId && (t.status === 'running' || t.status === 'awaiting_approval'))
        await Promise.all(active.map(t => this.runner.requestCancel(t.runId!).catch(() => undefined)))
        break
      }

      // 2. Find ready tasks whose dependencies have all succeeded
      const readyTasks = batch.tasks
        .filter((t) => {
          if (t.status !== 'pending' || inFlight.has(t.key)) return false
          return t.dependsOn.every((dep) => statusByKey.get(dep) === 'succeeded')
        })
        .sort((a, b) => a.wave - b.wave)

      // 3. Evaluate Global Resource Governor & System Load Balancer for priority-aware slot allocation
      const governorState = await this.stores.resourceGovernor.evaluate(
        this.stores.runs,
        this.stores.traces,
        this.activeLoops.size,
      )
      const effectiveConcurrency = Math.max(
        1,
        Math.min(batch.concurrency, governorState.effectiveConcurrencyLimit),
      )

      if (
        batch.governorAppliedLimit !== effectiveConcurrency ||
        batch.governorPressureLevel !== governorState.pressureLevel
      ) {
        await this.mutateBatch(batchId, (b) => {
          b.governorAppliedLimit = effectiveConcurrency
          b.governorPressureLevel = governorState.pressureLevel
          b.governorNote = governorState.adaptationReason
        })
      }

      // A watcher can finish while the governor is evaluating. Refresh dependency
      // states before dispatching more work or finalizing from an outdated snapshot.
      if (inFlight.size !== activeAtRead) continue
      const inFlightTaskMeta = batch.tasks
        .filter((t) => inFlight.has(t.key))
        .map((t) => ({ key: t.key, priority: normalizeTaskPriority(t.priority) }))

      const dispatchPlan = this.stores.resourceGovernor.planWaveDispatch(
        readyTasks,
        inFlightTaskMeta,
        batch.concurrency,
        governorState,
      )

      let launched = 0
      for (const task of dispatchPlan.selectedTasks) {
        if (loopState.cancelled || inFlight.size !== activeAtRead + launched) break
        launched++

        const effectivePrompt = renderTaskPromptWithUpstream(task, completedOutputs, batch.passUpstreamContext)
        const startedAt = new Date().toISOString()

        try {
          const started = await this.runner.startRun({
            title: `[${batch.name}] ${task.title}`,
            prompt: effectivePrompt,
            skillSlug: task.skillSlug,
            skillVersion: task.skillVersion,
            providerId: task.providerId,
            model: task.model,
            allowedToolGroups: task.allowedToolGroups,
            maxSteps: task.maxSteps,
            maxDurationMs: task.maxDurationMs,
            maxTokenBudget: task.maxTokenBudget,
          })

          const runId = started.run.id
          const registered = await this.mutateBatch(batchId, (b) => {
            const target = b.tasks.find((t) => t.key === task.key)
            if (target?.status === 'pending' && b.status === 'running' && !loopState.cancelled) {
              target.status = 'running'
              target.runId = runId
              target.startedAt = startedAt
              target.error = null
            }
          })
          if (loopState.cancelled || !registered?.tasks.some(t => t.runId === runId)) {
            await this.runner.requestCancel(runId).catch(() => undefined)
            break
          }
          this.hub.publish('batch_updated', { batchId, taskKey: task.key, runId, status: 'running' })

          const watcher = this.monitorTaskRun(batchId, task.key, runId, task.maxDurationMs, loopState)
            .finally(() => {
              inFlight.delete(task.key)
            })
          inFlight.set(task.key, watcher)
        } catch (err) {
          const now = new Date().toISOString()
          await this.mutateBatch(batchId, (b) => {
            const target = b.tasks.find((t) => t.key === task.key)
            if (target?.status === 'pending' && b.status === 'running') {
              target.status = 'failed'
              target.startedAt = startedAt
              target.finishedAt = now
              target.error = describeError(err)
            }
          })
          if (loopState.cancelled) break
          this.hub.publish('batch_updated', { batchId, taskKey: task.key, status: 'failed' })
          if (batch.failurePolicy === 'fail_fast') break
        }
      }

      if (launched) continue

      // 4. Wait for at least one in-flight task to finish, or exit if done
      if (inFlight.size > 0) {
        await Promise.race(inFlight.values())
        continue
      }

      // No in-flight and no ready tasks -> finalize batch
      break
    }

    if (inFlight.size > 0) {
      await Promise.allSettled(inFlight.values())
    }

    // Finalize terminal batch status
    const finalized = await this.mutateBatch(batchId, (b) => {
      if (b.status !== 'running') return
      const succeeded = b.tasks.filter((t) => t.status === 'succeeded').length
      const failedOrBlocked = b.tasks.filter(
        (t) => t.status === 'failed' || t.status === 'blocked' || t.status === 'cancelled',
      ).length
      if (loopState.cancelled) {
        b.status = 'cancelled'
        for (const task of b.tasks) {
          if (['pending', 'running', 'awaiting_approval'].includes(task.status)) {
            task.status = 'cancelled'
            task.finishedAt = new Date().toISOString()
          }
        }
      } else if (failedOrBlocked === 0 && succeeded === b.tasks.length) {
        b.status = 'succeeded'
      } else if (succeeded > 0 && failedOrBlocked > 0) {
        b.status = 'partial'
      } else {
        b.status = 'failed'
      }
      b.finishedAt = new Date().toISOString()
    })

    if (finalized) {
      this.hub.publish('batch_updated', { batchId, status: finalized.status })
    }
  }

  private async monitorTaskRun(
    batchId: string,
    taskKey: string,
    runId: string,
    maxDurationMs: number,
    loopState: { cancelled: boolean },
  ): Promise<void> {
    const deadline = Date.now() + maxDurationMs + 30_000
    let lastSteps = -1
    let lastStatus = ''

    while (!loopState.cancelled && Date.now() < deadline) {
      const run = await this.stores.runs.get(runId)
      if (!run) {
        await this.mutateBatch(batchId, (b) => {
          const target = b.tasks.find((t) => t.key === taskKey)
          if (target?.runId === runId && target.status !== 'cancelled') {
            target.status = 'failed'
            target.error = `Uruchomienie ${runId} nie istnieje.`
            target.finishedAt = new Date().toISOString()
          }
        })
        this.hub.publish('batch_updated', { batchId, taskKey, status: 'failed' })
        return
      }

      if (TERMINAL_RUN_STATUSES.has(run.status)) {
        const mappedStatus: BatchTaskStatus =
          run.status === 'succeeded'
            ? 'succeeded'
            : run.status === 'cancelled'
              ? 'cancelled'
              : 'failed'
        const excerpt = run.finalOutput
          ? redactText(run.finalOutput).slice(0, MAX_OUTPUT_EXCERPT)
          : null

        await this.mutateBatch(batchId, (b) => {
          const target = b.tasks.find((t) => t.key === taskKey)
          if (target?.runId === runId && target.status !== 'cancelled') {
            target.status = mappedStatus
            target.stepsUsed = run.stepsUsed
            target.tokensUsed = run.tokensUsed
            target.outputExcerpt = excerpt
            target.error = run.errorReason ?? (mappedStatus === 'failed' ? `Run status: ${run.status}` : null)
            target.finishedAt = run.finishedAt ?? new Date().toISOString()
          }
        })
        this.hub.publish('batch_updated', { batchId, taskKey, runId, status: mappedStatus })
        return
      }

      const mappedLive: BatchTaskStatus =
        run.status === 'awaiting_approval' ? 'awaiting_approval' : 'running'
      if (run.stepsUsed !== lastSteps || mappedLive !== lastStatus) {
        lastSteps = run.stepsUsed
        lastStatus = mappedLive
        await this.mutateBatch(batchId, (b) => {
          const target = b.tasks.find((t) => t.key === taskKey)
          if (target?.runId === runId && target.status !== 'cancelled') {
            target.status = mappedLive
            target.stepsUsed = run.stepsUsed
            target.tokensUsed = run.tokensUsed
          }
        })
        this.hub.publish('batch_updated', { batchId, taskKey, runId, status: mappedLive })
      }

      await new Promise((r) => setTimeout(r, 250))
    }

    if (loopState.cancelled) {
      await this.runner.requestCancel(runId).catch(() => undefined)
      return
    }

    await this.runner.requestCancel(runId).catch(() => undefined)
    await this.mutateBatch(batchId, (b) => {
      const target = b.tasks.find((t) => t.key === taskKey)
      if (target?.runId === runId && target.status !== 'cancelled') {
        target.status = 'failed'
        target.error = 'Przekroczono limit czasu monitorowania zadania w batchu.'
        target.finishedAt = new Date().toISOString()
      }
    })
    this.hub.publish('batch_updated', { batchId, taskKey, runId, status: 'failed' })
  }
}
