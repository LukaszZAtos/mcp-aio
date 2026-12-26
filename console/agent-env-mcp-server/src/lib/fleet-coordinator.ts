/**
 * Multi-machine fleet coordinator with heartbeats, path-lease collision avoidance,
 * and automatic work stealing from offline/stale machines (all-in-one-plan.md E1).
 * Pure ASCII English, zero external dependencies.
 */
import { randomBytes } from 'node:crypto'
import { join, posix } from 'node:path'

import { assertKnownSchema, STORE_SCHEMA_VERSION } from '../store/schema.js'
import { ensureDir, writeFileAtomic } from './fsx.js'
import { CorruptStateFileError, readJsonStateFile } from './json-store.js'
import { withLock } from './lock.js'

export type FleetMachineStatus = 'online' | 'offline'
export type FleetTaskStatus = 'queued' | 'in_progress' | 'completed' | 'failed'

export interface FleetMachineRecord {
  machineId: string
  hostname: string
  capabilities: string[]
  maxConcurrent: number
  heartbeatTimeoutMs: number
  status: FleetMachineStatus
  load: number | null
  registeredAt: string
  lastHeartbeatAt: string
  lastHeartbeatAtMs: number
}

export interface FleetTaskRecord {
  id: string
  title: string
  paths: string[]
  requiredCapabilities: string[]
  priority: number
  status: FleetTaskStatus
  attempts: number
  maxAttempts: number
  assignedMachineId: string | null
  lastStolenFrom: string | null
  leaseExpiresAtMs: number | null
  createdAt: string
  createdAtMs: number
  updatedAt: string
  completedAt: string | null
  summary: string | null
}

export interface FleetLeaseRecord {
  taskId: string
  machineId: string
  paths: string[]
  expiresAtMs: number
}

export interface ClaimFleetTaskResult {
  ok: boolean
  statusCode: 200 | 404 | 409
  code: 'claimed' | 'no_eligible_task' | 'machine_unavailable' | 'capacity_reached'
  reason: string
  task?: FleetTaskRecord
  stolenTasksCount: number
}

export interface CompleteFleetTaskResult {
  ok: boolean
  statusCode: 200 | 404 | 409
  code: 'completed' | 'failed' | 'task_not_found' | 'not_task_owner' | 'task_not_in_progress'
  reason: string
  task?: FleetTaskRecord
}

interface FleetCoordinatorFileShape {
  schemaVersion: number
  version: 1
  stolenCount: number
  machines: Record<string, FleetMachineRecord>
  tasks: FleetTaskRecord[]
}

const DEFAULT_MAX_CONCURRENT = 2
const DEFAULT_HEARTBEAT_TIMEOUT_MS = 30_000
const DEFAULT_LEASE_TTL_MS = 120_000
const DEFAULT_MAX_ATTEMPTS = 3
const MAX_TASKS = 2000

function clampInt(value: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, Math.round(value)))
}

export function normalizeFleetPath(raw: string): string {
  const cleaned = raw.trim().replace(/\\/g, '/').replace(/^\/+/, '')
  if (!cleaned) return ''
  const normalized = posix.normalize(cleaned)
  return normalized === '.' ? '' : normalized.replace(/\/+$/, '')
}

export function validateFleetPath(raw: string): string {
  if (raw.includes('\0')) {
    throw new Error('Task path must not contain ".." traversal or NUL bytes.')
  }
  const slashNorm = raw.trim().replace(/\\/g, '/')
  const rawSegments = slashNorm.split('/')
  if (rawSegments.some((segment) => segment === '..')) {
    throw new Error('Task path must not contain ".." traversal or NUL bytes.')
  }
  return normalizeFleetPath(slashNorm)
}

function getMachine(
  state: FleetCoordinatorFileShape,
  machineId: string,
): FleetMachineRecord | undefined {
  return Object.prototype.hasOwnProperty.call(state.machines, machineId)
    ? state.machines[machineId]
    : undefined
}

function setMachine(state: FleetCoordinatorFileShape, machineId: string, record: FleetMachineRecord): void {
  Object.defineProperty(state.machines, machineId, {
    value: record,
    enumerable: true,
    configurable: true,
    writable: true,
  })
}

export function pathsOverlap(aRaw: string, bRaw: string): boolean {
  const a = normalizeFleetPath(aRaw)
  const b = normalizeFleetPath(bRaw)
  if (!a || !b) return false
  return a === b || a.startsWith(`${b}/`) || b.startsWith(`${a}/`)
}

function anyPathOverlaps(pathsA: readonly string[], pathsB: readonly string[]): boolean {
  for (const a of pathsA) {
    for (const b of pathsB) {
      if (pathsOverlap(a, b)) return true
    }
  }
  return false
}

function hasCapabilities(machineCaps: readonly string[], required: readonly string[]): boolean {
  if (required.length === 0) return true
  const set = new Set(machineCaps.map((c) => c.toLowerCase()))
  return required.every((r) => set.has(r.toLowerCase()))
}

export class FleetCoordinatorStore {
  readonly filePath: string
  private readonly lockDir: string

  constructor(homeDir: string) {
    this.filePath = join(homeDir, 'fleet-coordinator.json')
    this.lockDir = join(homeDir, '.locks')
  }

  private emptyState(): FleetCoordinatorFileShape {
    return {
      schemaVersion: STORE_SCHEMA_VERSION,
      version: 1,
      stolenCount: 0,
      machines: {},
      tasks: [],
    }
  }

  private async readState(): Promise<FleetCoordinatorFileShape> {
    const read = await readJsonStateFile(this.filePath, { store: 'fleet-coordinator' })
    if (!read.ok) {
      if (read.corrupt && read.error instanceof CorruptStateFileError) throw read.error
      throw read.error
    }
    if (read.missing || read.value === null) return this.emptyState()
    assertKnownSchema(read.value, this.filePath)
    const parsed = read.value as Partial<FleetCoordinatorFileShape>
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
      return this.emptyState()
    }
    return {
      schemaVersion: STORE_SCHEMA_VERSION,
      version: 1,
      stolenCount: typeof parsed.stolenCount === 'number' && Number.isFinite(parsed.stolenCount) ? parsed.stolenCount : 0,
      machines:
        parsed.machines && typeof parsed.machines === 'object' && !Array.isArray(parsed.machines)
          ? parsed.machines
          : {},
      tasks: Array.isArray(parsed.tasks) ? parsed.tasks : [],
    }
  }

  private async writeState(state: FleetCoordinatorFileShape): Promise<void> {
    await ensureDir(this.lockDir)
    const bounded: FleetCoordinatorFileShape = {
      schemaVersion: STORE_SCHEMA_VERSION,
      version: 1,
      stolenCount: state.stolenCount,
      machines: state.machines,
      tasks: state.tasks.slice(-MAX_TASKS),
    }
    await writeFileAtomic(this.filePath, JSON.stringify(bounded, null, 2) + '\n')
  }

  private sweepStale(state: FleetCoordinatorFileShape, nowMs: number): number {
    let stolenNow = 0
    const offlineIds = new Set<string>()
    for (const machine of Object.values(state.machines)) {
      if (!machine || typeof machine !== 'object' || typeof machine.lastHeartbeatAtMs !== 'number') continue
      if (nowMs - machine.lastHeartbeatAtMs > machine.heartbeatTimeoutMs) {
        machine.status = 'offline'
        offlineIds.add(machine.machineId)
      }
    }

    const nowIso = new Date(nowMs).toISOString()
    for (const task of state.tasks) {
      if (task.status !== 'in_progress') continue
      const ownerOffline = task.assignedMachineId !== null && offlineIds.has(task.assignedMachineId)
      const leaseExpired = task.leaseExpiresAtMs !== null && task.leaseExpiresAtMs <= nowMs
      if (!ownerOffline && !leaseExpired) continue

      const previousOwner = task.assignedMachineId
      task.assignedMachineId = null
      task.leaseExpiresAtMs = null
      task.updatedAt = nowIso
      if (task.attempts >= task.maxAttempts) {
        task.status = 'failed'
        task.completedAt = nowIso
        task.summary = `Exceeded maxAttempts (${task.maxAttempts}) after owner "${previousOwner ?? 'unknown'}" went offline or expired.`
      } else {
        task.status = 'queued'
        task.lastStolenFrom = previousOwner
        state.stolenCount += 1
        stolenNow += 1
      }
    }
    return stolenNow
  }

  private activeLeasesFromState(state: FleetCoordinatorFileShape): FleetLeaseRecord[] {
    const leases: FleetLeaseRecord[] = []
    for (const task of state.tasks) {
      if (task.status === 'in_progress' && task.assignedMachineId && task.leaseExpiresAtMs !== null) {
        leases.push({
          taskId: task.id,
          machineId: task.assignedMachineId,
          paths: [...task.paths],
          expiresAtMs: task.leaseExpiresAtMs,
        })
      }
    }
    return leases
  }

  async registerMachine(input: {
    machineId: string
    hostname: string
    capabilities?: string[]
    maxConcurrent?: number
    heartbeatTimeoutMs?: number
    nowMs?: number
  }): Promise<FleetMachineRecord> {
    const machineId = input.machineId.trim()
    const hostname = input.hostname.trim()
    if (!machineId) throw new Error('machineId is required.')
    if (!hostname) throw new Error('hostname is required.')
    const nowMs = input.nowMs ?? Date.now()
    const nowIso = new Date(nowMs).toISOString()
    const capabilities = [...new Set((input.capabilities ?? []).map((c) => c.trim()).filter(Boolean))]
    const maxConcurrent = clampInt(input.maxConcurrent ?? DEFAULT_MAX_CONCURRENT, 1, 64)
    const heartbeatTimeoutMs = clampInt(input.heartbeatTimeoutMs ?? DEFAULT_HEARTBEAT_TIMEOUT_MS, 1000, 600_000)

    return withLock(this.lockDir, 'fleet-coordinator', async () => {
      const state = await this.readState()
      this.sweepStale(state, nowMs)
      const existing = getMachine(state, machineId)
      const record: FleetMachineRecord = {
        machineId,
        hostname,
        capabilities,
        maxConcurrent,
        heartbeatTimeoutMs,
        status: 'online',
        load: existing?.load ?? null,
        registeredAt: existing?.registeredAt ?? nowIso,
        lastHeartbeatAt: nowIso,
        lastHeartbeatAtMs: nowMs,
      }
      setMachine(state, machineId, record)
      await this.writeState(state)
      return record
    })
  }

  async heartbeat(input: {
    machineId: string
    load?: number | null
    nowMs?: number
  }): Promise<FleetMachineRecord | null> {
    const machineId = input.machineId.trim()
    const nowMs = input.nowMs ?? Date.now()
    const nowIso = new Date(nowMs).toISOString()
    return withLock(this.lockDir, 'fleet-coordinator', async () => {
      const state = await this.readState()
      this.sweepStale(state, nowMs)
      const machine = getMachine(state, machineId)
      if (!machine) return null
      machine.status = 'online'
      machine.lastHeartbeatAt = nowIso
      machine.lastHeartbeatAtMs = nowMs
      if (typeof input.load === 'number' && Number.isFinite(input.load)) {
        machine.load = Math.max(0, input.load)
      }
      await this.writeState(state)
      return machine
    })
  }

  async enqueueTask(input: {
    id?: string
    title: string
    paths: string[]
    requiredCapabilities?: string[]
    priority?: number
    maxAttempts?: number
    nowMs?: number
  }): Promise<FleetTaskRecord> {
    const title = input.title.trim()
    if (!title) throw new Error('Task title is required.')
    const normalizedPaths = [...new Set(input.paths.map(validateFleetPath).filter(Boolean))]
    if (normalizedPaths.length === 0) throw new Error('At least one task path is required for lease isolation.')
    if (normalizedPaths.some((path) => path === '..' || path.startsWith('../'))) {
      throw new Error('Task paths must stay inside the workspace root.')
    }
    const nowMs = input.nowMs ?? Date.now()
    const nowIso = new Date(nowMs).toISOString()
    const task: FleetTaskRecord = {
      id: input.id?.trim() || `ftsk_${randomBytes(8).toString('hex')}`,
      title,
      paths: normalizedPaths,
      requiredCapabilities: [...new Set((input.requiredCapabilities ?? []).map((c) => c.trim()).filter(Boolean))],
      priority: clampInt(input.priority ?? 0, -100, 100),
      status: 'queued',
      attempts: 0,
      maxAttempts: clampInt(input.maxAttempts ?? DEFAULT_MAX_ATTEMPTS, 1, 20),
      assignedMachineId: null,
      lastStolenFrom: null,
      leaseExpiresAtMs: null,
      createdAt: nowIso,
      createdAtMs: nowMs,
      updatedAt: nowIso,
      completedAt: null,
      summary: null,
    }
    return withLock(this.lockDir, 'fleet-coordinator', async () => {
      const state = await this.readState()
      if (state.tasks.some((t) => t.id === task.id)) {
        throw new Error(`Fleet task "${task.id}" already exists.`)
      }
      state.tasks.push(task)
      await this.writeState(state)
      return task
    })
  }

  async claimNextTask(input: {
    machineId: string
    leaseTtlMs?: number
    nowMs?: number
  }): Promise<ClaimFleetTaskResult> {
    const machineId = input.machineId.trim()
    const nowMs = input.nowMs ?? Date.now()
    const leaseTtlMs = clampInt(input.leaseTtlMs ?? DEFAULT_LEASE_TTL_MS, 5_000, 3_600_000)

    return withLock(this.lockDir, 'fleet-coordinator', async () => {
      const state = await this.readState()
      const stolenTasksCount = this.sweepStale(state, nowMs)
      const machine = getMachine(state, machineId)
      if (!machine || machine.status !== 'online') {
        await this.writeState(state)
        return {
          ok: false,
          statusCode: 404,
          code: 'machine_unavailable',
          reason: `Machine "${machineId}" is not registered or is offline.`,
          stolenTasksCount,
        }
      }

      const currentRunning = state.tasks.filter(
        (t) => t.status === 'in_progress' && t.assignedMachineId === machineId,
      ).length
      if (currentRunning >= machine.maxConcurrent) {
        if (stolenTasksCount > 0) await this.writeState(state)
        return {
          ok: false,
          statusCode: 409,
          code: 'capacity_reached',
          reason: `Machine "${machineId}" is already at maxConcurrent (${machine.maxConcurrent}).`,
          stolenTasksCount,
        }
      }

      const activeLeases = this.activeLeasesFromState(state)
      const candidates = state.tasks
        .filter((t) => t.status === 'queued')
        .sort((a, b) => b.priority - a.priority || a.createdAtMs - b.createdAtMs)

      const chosen = candidates.find((task) => {
        if (!hasCapabilities(machine.capabilities, task.requiredCapabilities)) return false
        for (const lease of activeLeases) {
          if (anyPathOverlaps(task.paths, lease.paths)) return false
        }
        return true
      })

      if (!chosen) {
        if (stolenTasksCount > 0) await this.writeState(state)
        return {
          ok: true,
          statusCode: 200,
          code: 'no_eligible_task',
          reason: 'No queued task satisfies capabilities and non-overlapping file leases.',
          stolenTasksCount,
        }
      }

      const nowIso = new Date(nowMs).toISOString()
      chosen.status = 'in_progress'
      chosen.assignedMachineId = machineId
      chosen.attempts += 1
      chosen.leaseExpiresAtMs = nowMs + leaseTtlMs
      chosen.updatedAt = nowIso
      await this.writeState(state)

      return {
        ok: true,
        statusCode: 200,
        code: 'claimed',
        reason: `Claimed task "${chosen.id}" for machine "${machineId}".`,
        task: chosen,
        stolenTasksCount,
      }
    })
  }

  async completeTask(input: {
    taskId: string
    machineId: string
    status: 'completed' | 'failed'
    summary?: string
    nowMs?: number
  }): Promise<CompleteFleetTaskResult> {
    const nowMs = input.nowMs ?? Date.now()
    const nowIso = new Date(nowMs).toISOString()
    return withLock(this.lockDir, 'fleet-coordinator', async () => {
      const state = await this.readState()
      const task = state.tasks.find((t) => t.id === input.taskId.trim())
      if (!task) {
        return {
          ok: false,
          statusCode: 404,
          code: 'task_not_found',
          reason: `Fleet task "${input.taskId}" was not found.`,
        }
      }
      if (task.status !== 'in_progress') {
        return {
          ok: false,
          statusCode: 409,
          code: 'task_not_in_progress',
          reason: `Fleet task "${task.id}" is ${task.status}, not in_progress.`,
          task,
        }
      }
      if (task.assignedMachineId !== input.machineId.trim()) {
        return {
          ok: false,
          statusCode: 409,
          code: 'not_task_owner',
          reason: `Fleet task "${task.id}" is assigned to "${task.assignedMachineId}", not "${input.machineId}".`,
          task,
        }
      }
      task.status = input.status
      task.assignedMachineId = null
      task.leaseExpiresAtMs = null
      task.updatedAt = nowIso
      task.completedAt = nowIso
      task.summary = input.summary?.trim() || null
      await this.writeState(state)

      return {
        ok: true,
        statusCode: 200,
        code: input.status,
        reason: `Fleet task "${task.id}" marked ${input.status}.`,
        task,
      }
    })
  }

  async snapshot(nowMs = Date.now()): Promise<{
    machines: FleetMachineRecord[]
    activeLeases: FleetLeaseRecord[]
    counts: {
      onlineMachines: number
      offlineMachines: number
      queued: number
      inProgress: number
      completed: number
      failed: number
      stolenCount: number
    }
    tasks: FleetTaskRecord[]
  }> {
    const state = await this.readState()
    // Project stale status without mutating disk on read-only snapshot.
    const projected: FleetCoordinatorFileShape = {
      schemaVersion: state.schemaVersion,
      version: state.version,
      stolenCount: state.stolenCount,
      machines: Object.fromEntries(
        Object.entries(state.machines).map(([k, v]) => [k, { ...v, capabilities: [...v.capabilities] }]),
      ),
      tasks: state.tasks.map((t) => ({ ...t, paths: [...t.paths], requiredCapabilities: [...t.requiredCapabilities] })),
    }
    this.sweepStale(projected, nowMs)

    const machines = Object.values(projected.machines).sort((a, b) => a.machineId.localeCompare(b.machineId))
    const activeLeases = this.activeLeasesFromState(projected)
    let queued = 0
    let inProgress = 0
    let completed = 0
    let failed = 0
    for (const t of projected.tasks) {
      if (t.status === 'queued') queued += 1
      else if (t.status === 'in_progress') inProgress += 1
      else if (t.status === 'completed') completed += 1
      else if (t.status === 'failed') failed += 1
    }

    return {
      machines,
      activeLeases,
      counts: {
        onlineMachines: machines.filter((m) => m.status === 'online').length,
        offlineMachines: machines.filter((m) => m.status === 'offline').length,
        queued,
        inProgress,
        completed,
        failed,
        stolenCount: projected.stolenCount,
      },
      tasks: projected.tasks,
    }
  }
}
