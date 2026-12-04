import { randomBytes } from 'node:crypto'
import { dirname, join } from 'node:path'

import { ensureDir, readTextFile, writeFileAtomic } from '../lib/fsx.js'
import { withLock } from '../lib/lock.js'

export type ProjectMissionStatus = 'planning' | 'active' | 'paused' | 'completed'
export type WorkstreamStatus = 'idle' | 'running' | 'awaiting_handoff' | 'paused' | 'blocked' | 'done'
export type SharedContractKind = 'api_schema' | 'types_interface' | 'file_ready' | 'test_gate' | 'constraint'
export type SharedContractStatus = 'draft' | 'published' | 'verified' | 'needs_change'
export type OrchestratorMessageKind = 'handoff' | 'request_access' | 'blocker' | 'directive' | 'status_update'

export interface AgentWorkstream {
  id: string
  agentId: string
  agentName: string
  role: string
  goal: string
  status: WorkstreamStatus
  ownedPaths: string[]
  readOnlyPaths: string[]
  dependsOnWorkstreams: string[]
  skillSlug: string | null
  allowedToolGroups: string[]
  boundSessionId: string | null
  lastRunId: string | null
  progressNote: string
  deliverables: string[]
  updatedAt: string
}

export interface SharedContract {
  id: string
  name: string
  kind: SharedContractKind
  ownerAgentId: string
  consumerAgentIds: string[]
  status: SharedContractStatus
  summary: string
  memoryKey: string | null
  version: number
  updatedAt: string
}

export interface OrchestratorMessage {
  id: string
  ts: string
  fromAgent: string
  toAgent: string
  kind: OrchestratorMessageKind
  content: string
  relatedPaths: string[]
  resolved: boolean
  resolvedNote: string | null
}

export interface LeaseCollisionEvent {
  id: string
  ts: string
  projectId: string
  actorAgent: string
  actorSessionId: string
  tool: string
  targetPath: string
  ownerAgentId: string
  ownerWorkstreamId: string
  blocked: boolean
  resolutionHint: string
}

export interface PathOverlapConflict {
  workstreamAId: string
  workstreamAAgent: string
  patternA: string
  workstreamBId: string
  workstreamBAgent: string
  patternB: string
}

export interface OrchestrationProject {
  id: string
  name: string
  goal: string
  repoRoot: string
  status: ProjectMissionStatus
  autoEnforceLeases: boolean
  workstreams: AgentWorkstream[]
  contracts: SharedContract[]
  messages: OrchestratorMessage[]
  leaseViolations: LeaseCollisionEvent[]
  createdBy: string
  createdAt: string
  updatedAt: string
}

export interface OrchestrationProjectView extends OrchestrationProject {
  overlaps: PathOverlapConflict[]
}

interface PersistedOrchestratorState {
  version: 1
  projects: OrchestrationProject[]
}

export function normalizeRepoPath(raw: string): string {
  const cleaned = raw
    .trim()
    .replace(/\\/g, '/')
    .replace(/^\.\/+/, '')
    .replace(/^\/+/, '')
    .replace(/\/+$/, '')
  return cleaned || '.'
}

function globToRegex(patternRaw: string): RegExp {
  const norm = normalizeRepoPath(patternRaw)
  if (norm === '.' || norm === '**' || norm === '*') {
    return /^.*$/
  }
  // Treat trailing /** or directory prefix (e.g. "src/views") cleanly
  const isDirPrefix = !norm.includes('*') && !norm.includes('?') && !norm.split('/').pop()?.includes('.')
  const effective = isDirPrefix ? `${norm}/**` : norm

  let re = '^'
  for (let i = 0; i < effective.length; i += 1) {
    const ch = effective[i]!
    if (ch === '*') {
      if (effective[i + 1] === '*') {
        if (effective[i + 2] === '/') {
          re += '(?:.*/)?'
          i += 2
        } else {
          re += '.*'
          i += 1
        }
      } else {
        re += '[^/]*'
      }
    } else if (ch === '?') {
      re += '[^/]'
    } else {
      re += ch.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
    }
  }
  re += '$'
  return new RegExp(re)
}

export function pathMatchesPattern(targetPathRaw: string, patternRaw: string): boolean {
  const target = normalizeRepoPath(targetPathRaw)
  const pat = normalizeRepoPath(patternRaw)
  if (!pat || !target) return false
  if (pat === target) return true
  if (pat.endsWith('/**')) {
    const prefix = pat.slice(0, -3)
    if (target === prefix || target.startsWith(`${prefix}/`)) return true
  }
  return globToRegex(pat).test(target)
}

function patternBaseSegments(patternRaw: string): string[] {
  const norm = normalizeRepoPath(patternRaw)
  const parts = norm.split('/')
  const fixed: string[] = []
  for (const p of parts) {
    if (p.includes('*') || p.includes('?')) break
    fixed.push(p)
  }
  return fixed
}

export function patternsOverlap(patternARaw: string, patternBRaw: string): boolean {
  const a = normalizeRepoPath(patternARaw)
  const b = normalizeRepoPath(patternBRaw)
  if (!a || !b) return false
  if (a === b) return true
  if (pathMatchesPattern(a, b) || pathMatchesPattern(b, a)) return true

  const segA = patternBaseSegments(a)
  const segB = patternBaseSegments(b)
  const minLen = Math.min(segA.length, segB.length)
  for (let i = 0; i < minLen; i += 1) {
    if (segA[i] !== segB[i]) return false
  }

  // Shared fixed prefix; overlap unless one has explicit non-wildcard remaining literal path that diverges
  const hasWildA = a.includes('*') || a.includes('?')
  const hasWildB = b.includes('*') || b.includes('?')
  if (!hasWildA && !hasWildB) {
    return a === b || a.startsWith(`${b}/`) || b.startsWith(`${a}/`)
  }
  if (segA.length === 0 || segB.length === 0) return true
  return true
}

export function detectWorkstreamOverlaps(workstreams: AgentWorkstream[]): PathOverlapConflict[] {
  const active = workstreams.filter((w) => w.status !== 'done')
  const conflicts: PathOverlapConflict[] = []
  for (let i = 0; i < active.length; i += 1) {
    for (let j = i + 1; j < active.length; j += 1) {
      const a = active[i]!
      const b = active[j]!
      for (const patA of a.ownedPaths) {
        for (const patB of b.ownedPaths) {
          if (patternsOverlap(patA, patB)) {
            conflicts.push({
              workstreamAId: a.id,
              workstreamAAgent: a.agentId,
              patternA: patA,
              workstreamBId: b.id,
              workstreamBAgent: b.agentId,
              patternB: patB,
            })
          }
        }
      }
    }
  }
  return conflicts
}

function sanitizePathsList(paths: string[] | undefined): string[] {
  if (!Array.isArray(paths)) return []
  const seen = new Set<string>()
  const out: string[] = []
  for (const p of paths) {
    const clean = normalizeRepoPath(String(p))
    if (!clean || clean === '.') continue
    if (!seen.has(clean)) {
      seen.add(clean)
      out.push(clean)
    }
  }
  return out
}

export class OrchestratorStore {
  private readonly lockDir: string
  private readonly filePath: string

  constructor(filePath: string) {
    this.filePath = filePath
    this.lockDir = join(dirname(filePath), '.locks')
  }

  async init(): Promise<void> {
    await ensureDir(dirname(this.filePath))
  }

  private async load(): Promise<OrchestrationProject[]> {
    const raw = await readTextFile(this.filePath)
    if (!raw) return []
    try {
      const parsed = JSON.parse(raw) as Partial<PersistedOrchestratorState>
      return Array.isArray(parsed.projects) ? parsed.projects : []
    } catch {
      return []
    }
  }

  private async persist(projects: OrchestrationProject[]): Promise<void> {
    const payload: PersistedOrchestratorState = {
      version: 1,
      projects: projects.slice(0, 40),
    }
    await writeFileAtomic(this.filePath, JSON.stringify(payload, null, 2))
  }

  private toView(project: OrchestrationProject): OrchestrationProjectView {
    return {
      ...project,
      overlaps: detectWorkstreamOverlaps(project.workstreams),
    }
  }

  async listProjects(): Promise<OrchestrationProjectView[]> {
    const projects = await this.load()
    return projects
      .sort((a, b) => b.updatedAt.localeCompare(a.updatedAt))
      .map((p) => this.toView(p))
  }

  async getProject(projectId: string): Promise<OrchestrationProjectView | null> {
    const projects = await this.load()
    const found = projects.find((p) => p.id === projectId)
    return found ? this.toView(found) : null
  }

  async createProject(input: {
    name: string
    goal: string
    repoRoot?: string
    status?: ProjectMissionStatus
    autoEnforceLeases?: boolean
    createdBy?: string
    workstreams?: Array<{
      agentId: string
      agentName: string
      role: string
      goal: string
      ownedPaths?: string[]
      readOnlyPaths?: string[]
      dependsOnWorkstreams?: string[]
      skillSlug?: string | null
      allowedToolGroups?: string[]
    }>
  }): Promise<OrchestrationProjectView> {
    const name = input.name.trim()
    const goal = input.goal.trim()
    if (!name || !goal) {
      throw new Error('Podaj nazwę projektu oraz główny cel misji wieloagentowej.')
    }

    return withLock(this.lockDir, 'orchestrator', async () => {
      const projects = await this.load()
      const now = new Date().toISOString()
      const projectId = `proj_${randomBytes(4).toString('hex')}`

      const workstreams: AgentWorkstream[] = (input.workstreams ?? []).map((ws) => ({
        id: `ws_${randomBytes(4).toString('hex')}`,
        agentId: ws.agentId.trim() || `agent-${randomBytes(2).toString('hex')}`,
        agentName: ws.agentName.trim() || ws.agentId.trim(),
        role: ws.role.trim() || 'Specjalista MCP',
        goal: ws.goal.trim(),
        status: 'idle',
        ownedPaths: sanitizePathsList(ws.ownedPaths),
        readOnlyPaths: sanitizePathsList(ws.readOnlyPaths),
        dependsOnWorkstreams: Array.isArray(ws.dependsOnWorkstreams) ? ws.dependsOnWorkstreams : [],
        skillSlug: ws.skillSlug ?? null,
        allowedToolGroups:
          ws.allowedToolGroups && ws.allowedToolGroups.length > 0
            ? ws.allowedToolGroups
            : ['environment', 'files', 'memory', 'skills', 'orchestrator', 'sandbox'],
        boundSessionId: null,
        lastRunId: null,
        progressNote: '',
        deliverables: [],
        updatedAt: now,
      }))

      const project: OrchestrationProject = {
        id: projectId,
        name,
        goal,
        repoRoot: input.repoRoot?.trim() || '.',
        status: input.status ?? 'active',
        autoEnforceLeases: input.autoEnforceLeases ?? true,
        workstreams,
        contracts: [],
        messages: [
          {
            id: `msg_${randomBytes(4).toString('hex')}`,
            ts: now,
            fromAgent: input.createdBy ?? 'operator',
            toAgent: 'all',
            kind: 'directive',
            content: `Utworzono misję projektową "${name}". Przydzielono ${workstreams.length} ścieżek pracy z izolowanymi blokadami zapisu MCP.`,
            relatedPaths: [],
            resolved: true,
            resolvedNote: null,
          },
        ],
        leaseViolations: [],
        createdBy: input.createdBy ?? 'operator',
        createdAt: now,
        updatedAt: now,
      }

      projects.unshift(project)
      await this.persist(projects)
      return this.toView(project)
    })
  }

  async updateProject(
    projectId: string,
    patch: {
      name?: string
      goal?: string
      status?: ProjectMissionStatus
      autoEnforceLeases?: boolean
    },
  ): Promise<OrchestrationProjectView | null> {
    return withLock(this.lockDir, 'orchestrator', async () => {
      const projects = await this.load()
      const project = projects.find((p) => p.id === projectId)
      if (!project) return null
      if (patch.name !== undefined && patch.name.trim()) project.name = patch.name.trim()
      if (patch.goal !== undefined && patch.goal.trim()) project.goal = patch.goal.trim()
      if (patch.status !== undefined) project.status = patch.status
      if (patch.autoEnforceLeases !== undefined) project.autoEnforceLeases = patch.autoEnforceLeases
      project.updatedAt = new Date().toISOString()
      await this.persist(projects)
      return this.toView(project)
    })
  }

  async deleteProject(projectId: string): Promise<boolean> {
    return withLock(this.lockDir, 'orchestrator', async () => {
      const projects = await this.load()
      const next = projects.filter((p) => p.id !== projectId)
      if (next.length === projects.length) return false
      await this.persist(next)
      return true
    })
  }

  async upsertWorkstream(
    projectId: string,
    input: {
      workstreamId?: string
      agentId: string
      agentName?: string
      role?: string
      goal?: string
      status?: WorkstreamStatus
      ownedPaths?: string[]
      readOnlyPaths?: string[]
      dependsOnWorkstreams?: string[]
      skillSlug?: string | null
      allowedToolGroups?: string[]
      boundSessionId?: string | null
      lastRunId?: string | null
      progressNote?: string
      deliverables?: string[]
    },
  ): Promise<OrchestrationProjectView | null> {
    return withLock(this.lockDir, 'orchestrator', async () => {
      const projects = await this.load()
      const project = projects.find((p) => p.id === projectId)
      if (!project) return null
      const now = new Date().toISOString()

      const existing = input.workstreamId
        ? project.workstreams.find((w) => w.id === input.workstreamId)
        : project.workstreams.find((w) => w.agentId === input.agentId)

      if (existing) {
        if (input.agentId.trim()) existing.agentId = input.agentId.trim()
        if (input.agentName !== undefined) existing.agentName = input.agentName.trim() || existing.agentId
        if (input.role !== undefined) existing.role = input.role.trim()
        if (input.goal !== undefined) existing.goal = input.goal.trim()
        if (input.status !== undefined) existing.status = input.status
        if (input.ownedPaths !== undefined) existing.ownedPaths = sanitizePathsList(input.ownedPaths)
        if (input.readOnlyPaths !== undefined) existing.readOnlyPaths = sanitizePathsList(input.readOnlyPaths)
        if (input.dependsOnWorkstreams !== undefined) existing.dependsOnWorkstreams = input.dependsOnWorkstreams
        if (input.skillSlug !== undefined) existing.skillSlug = input.skillSlug
        if (input.allowedToolGroups !== undefined && input.allowedToolGroups.length > 0) {
          existing.allowedToolGroups = input.allowedToolGroups
        }
        if (input.boundSessionId !== undefined) existing.boundSessionId = input.boundSessionId
        if (input.lastRunId !== undefined) existing.lastRunId = input.lastRunId
        if (input.progressNote !== undefined) existing.progressNote = input.progressNote.trim()
        if (input.deliverables !== undefined) existing.deliverables = input.deliverables
        existing.updatedAt = now
      } else {
        project.workstreams.push({
          id: input.workstreamId ?? `ws_${randomBytes(4).toString('hex')}`,
          agentId: input.agentId.trim(),
          agentName: input.agentName?.trim() || input.agentId.trim(),
          role: input.role?.trim() || 'Specjalista MCP',
          goal: input.goal?.trim() || 'Przydzielone zadanie projektowe',
          status: input.status ?? 'idle',
          ownedPaths: sanitizePathsList(input.ownedPaths),
          readOnlyPaths: sanitizePathsList(input.readOnlyPaths),
          dependsOnWorkstreams: input.dependsOnWorkstreams ?? [],
          skillSlug: input.skillSlug ?? null,
          allowedToolGroups:
            input.allowedToolGroups && input.allowedToolGroups.length > 0
              ? input.allowedToolGroups
              : ['environment', 'files', 'memory', 'skills', 'orchestrator', 'sandbox'],
          boundSessionId: input.boundSessionId ?? null,
          lastRunId: input.lastRunId ?? null,
          progressNote: input.progressNote?.trim() ?? '',
          deliverables: input.deliverables ?? [],
          updatedAt: now,
        })
      }

      project.updatedAt = now
      await this.persist(projects)
      return this.toView(project)
    })
  }

  async removeWorkstream(projectId: string, workstreamId: string): Promise<OrchestrationProjectView | null> {
    return withLock(this.lockDir, 'orchestrator', async () => {
      const projects = await this.load()
      const project = projects.find((p) => p.id === projectId)
      if (!project) return null
      project.workstreams = project.workstreams.filter((w) => w.id !== workstreamId)
      for (const ws of project.workstreams) {
        ws.dependsOnWorkstreams = ws.dependsOnWorkstreams.filter((id) => id !== workstreamId)
      }
      project.updatedAt = new Date().toISOString()
      await this.persist(projects)
      return this.toView(project)
    })
  }

  async autoPartitionPaths(projectId: string): Promise<{
    project: OrchestrationProjectView
    removedCount: number
  } | null> {
    return withLock(this.lockDir, 'orchestrator', async () => {
      const projects = await this.load()
      const project = projects.find((p) => p.id === projectId)
      if (!project) return null
      const now = new Date().toISOString()
      let removedCount = 0

      // Sort more specific patterns first so earlier/narrower owners keep explicit files while broad owners yield overlaps
      const active = project.workstreams.filter((w) => w.status !== 'done')
      const claimedByEarlier: Array<{ ownerId: string; pat: string }> = []

      // Pass 1: exact files / deep patterns first
      const entries: Array<{ ws: AgentWorkstream; pat: string; specificity: number }> = []
      for (const ws of active) {
        for (const pat of ws.ownedPaths) {
          const wildPenalty = (pat.match(/\*/g) ?? []).length * 10
          const depthScore = normalizeRepoPath(pat).split('/').length * 5 - wildPenalty
          entries.push({ ws, pat, specificity: depthScore })
        }
      }
      entries.sort((a, b) => b.specificity - a.specificity)

      const keptByWs = new Map<string, string[]>()
      for (const ws of active) keptByWs.set(ws.id, [])

      for (const item of entries) {
        const collides = claimedByEarlier.some(
          (prev) => prev.ownerId !== item.ws.id && patternsOverlap(prev.pat, item.pat),
        )
        if (collides) {
          removedCount += 1
          // Demote colliding claim to readOnlyPaths so the agent can still read it!
          if (!item.ws.readOnlyPaths.includes(item.pat)) {
            item.ws.readOnlyPaths.push(item.pat)
          }
        } else {
          claimedByEarlier.push({ ownerId: item.ws.id, pat: item.pat })
          keptByWs.get(item.ws.id)!.push(item.pat)
        }
      }

      for (const ws of active) {
        ws.ownedPaths = keptByWs.get(ws.id) ?? ws.ownedPaths
        ws.updatedAt = now
      }

      if (removedCount > 0) {
        project.messages.unshift({
          id: `msg_${randomBytes(4).toString('hex')}`,
          ts: now,
          fromAgent: 'orchestrator',
          toAgent: 'all',
          kind: 'directive',
          content: `Auto-izolacja ścieżek usunęła ${removedCount} nakładających się uprawnień zapisu i przeniosła je do odczytu (read-only).`,
          relatedPaths: [],
          resolved: true,
          resolvedNote: null,
        })
      }

      project.updatedAt = now
      await this.persist(projects)
      return { project: this.toView(project), removedCount }
    })
  }

  async claimPaths(input: {
    projectId?: string
    agentId: string
    sessionId?: string
    claimPaths?: string[]
    releasePaths?: string[]
  }): Promise<{
    granted: string[]
    released: string[]
    conflicts: Array<{ path: string; heldByAgent: string; heldByWorkstream: string; pattern: string }>
    project: OrchestrationProjectView
  }> {
    return withLock(this.lockDir, 'orchestrator', async () => {
      const projects = await this.load()
      const project =
        (input.projectId ? projects.find((p) => p.id === input.projectId) : null) ??
        projects.find((p) => p.status === 'active') ??
        projects[0]
      if (!project) {
        throw new Error('Brak aktywnego projektu w Orkiestratorze.')
      }

      const now = new Date().toISOString()
      let ws = project.workstreams.find(
        (w) =>
          w.agentId === input.agentId ||
          w.agentName === input.agentId ||
          (input.sessionId && w.boundSessionId === input.sessionId),
      )

      if (!ws) {
        ws = {
          id: `ws_${randomBytes(4).toString('hex')}`,
          agentId: input.agentId,
          agentName: input.agentId,
          role: 'Agent Zewnętrzny MCP',
          goal: 'Dynamiczna rezerwacja ścieżek roboczych',
          status: 'running',
          ownedPaths: [],
          readOnlyPaths: [],
          dependsOnWorkstreams: [],
          skillSlug: null,
          allowedToolGroups: ['environment', 'files', 'memory', 'skills', 'orchestrator', 'sandbox'],
          boundSessionId: input.sessionId ?? null,
          lastRunId: null,
          progressNote: '',
          deliverables: [],
          updatedAt: now,
        }
        project.workstreams.push(ws)
      } else if (input.sessionId && !ws.boundSessionId) {
        ws.boundSessionId = input.sessionId
      }

      const releaseList = sanitizePathsList(input.releasePaths)
      const released: string[] = []
      if (releaseList.length > 0) {
        const releaseSet = new Set(releaseList)
        ws.ownedPaths = ws.ownedPaths.filter((p) => {
          if (releaseSet.has(p)) {
            released.push(p)
            return false
          }
          return true
        })
      }

      const claimList = sanitizePathsList(input.claimPaths)
      const granted: string[] = []
      const conflicts: Array<{ path: string; heldByAgent: string; heldByWorkstream: string; pattern: string }> = []

      for (const reqPath of claimList) {
        let blockedBy: { agentId: string; wsId: string; pattern: string } | null = null
        for (const peer of project.workstreams) {
          if (peer.id === ws.id || peer.status === 'done') continue
          for (const peerPat of peer.ownedPaths) {
            if (patternsOverlap(reqPath, peerPat)) {
              blockedBy = { agentId: peer.agentId, wsId: peer.id, pattern: peerPat }
              break
            }
          }
          if (blockedBy) break
        }
        if (blockedBy) {
          conflicts.push({
            path: reqPath,
            heldByAgent: blockedBy.agentId,
            heldByWorkstream: blockedBy.wsId,
            pattern: blockedBy.pattern,
          })
        } else {
          if (!ws.ownedPaths.includes(reqPath)) {
            ws.ownedPaths.push(reqPath)
          }
          granted.push(reqPath)
        }
      }

      ws.updatedAt = now
      project.updatedAt = now
      await this.persist(projects)
      return { granted, released, conflicts, project: this.toView(project) }
    })
  }

  async publishContract(
    projectId: string,
    input: {
      name: string
      kind?: SharedContractKind
      ownerAgentId: string
      consumerAgentIds?: string[]
      status?: SharedContractStatus
      summary: string
      memoryKey?: string | null
    },
  ): Promise<{ contract: SharedContract; project: OrchestrationProjectView }> {
    return withLock(this.lockDir, 'orchestrator', async () => {
      const projects = await this.load()
      const project =
        projects.find((p) => p.id === projectId) ?? projects.find((p) => p.status === 'active') ?? projects[0]
      if (!project) throw new Error(`Nie znaleziono projektu "${projectId}".`)

      const now = new Date().toISOString()
      const cleanName = input.name.trim()
      const existing = project.contracts.find((c) => c.name.toLowerCase() === cleanName.toLowerCase())

      let contract: SharedContract
      if (existing) {
        existing.kind = input.kind ?? existing.kind
        existing.ownerAgentId = input.ownerAgentId.trim() || existing.ownerAgentId
        if (input.consumerAgentIds !== undefined) existing.consumerAgentIds = input.consumerAgentIds
        existing.status = input.status ?? 'published'
        existing.summary = input.summary.trim()
        if (input.memoryKey !== undefined) existing.memoryKey = input.memoryKey
        existing.version += 1
        existing.updatedAt = now
        contract = { ...existing }
      } else {
        contract = {
          id: `ctr_${randomBytes(4).toString('hex')}`,
          name: cleanName,
          kind: input.kind ?? 'api_schema',
          ownerAgentId: input.ownerAgentId.trim() || 'agent',
          consumerAgentIds: input.consumerAgentIds ?? ['all'],
          status: input.status ?? 'published',
          summary: input.summary.trim(),
          memoryKey: input.memoryKey ?? null,
          version: 1,
          updatedAt: now,
        }
        project.contracts.unshift(contract)
      }

      project.messages.unshift({
        id: `msg_${randomBytes(4).toString('hex')}`,
        ts: now,
        fromAgent: contract.ownerAgentId,
        toAgent: contract.consumerAgentIds.join(', ') || 'all',
        kind: 'handoff',
        content: `Opublikowano kontrakt [${contract.kind}] "${contract.name}" v${contract.version} (${contract.status}): ${contract.summary}`,
        relatedPaths: [],
        resolved: false,
        resolvedNote: null,
      })

      project.updatedAt = now
      await this.persist(projects)
      return { contract, project: this.toView(project) }
    })
  }

  async postMessage(
    projectId: string,
    input: {
      fromAgent: string
      toAgent?: string
      kind?: OrchestratorMessageKind
      content: string
      relatedPaths?: string[]
    },
  ): Promise<{ message: OrchestratorMessage; project: OrchestrationProjectView }> {
    return withLock(this.lockDir, 'orchestrator', async () => {
      const projects = await this.load()
      const project =
        projects.find((p) => p.id === projectId) ?? projects.find((p) => p.status === 'active') ?? projects[0]
      if (!project) throw new Error(`Nie znaleziono projektu "${projectId}".`)

      const now = new Date().toISOString()
      const msg: OrchestratorMessage = {
        id: `msg_${randomBytes(4).toString('hex')}`,
        ts: now,
        fromAgent: input.fromAgent.trim() || 'operator',
        toAgent: input.toAgent?.trim() || 'all',
        kind: input.kind ?? 'handoff',
        content: input.content.trim(),
        relatedPaths: sanitizePathsList(input.relatedPaths),
        resolved: input.kind === 'status_update',
        resolvedNote: null,
      }
      project.messages.unshift(msg)
      if (project.messages.length > 150) {
        project.messages = project.messages.slice(0, 150)
      }
      project.updatedAt = now
      await this.persist(projects)
      return { message: msg, project: this.toView(project) }
    })
  }

  async resolveMessage(
    projectId: string,
    messageId: string,
    options?: { grantAccess?: boolean; note?: string; resolverAgent?: string },
  ): Promise<OrchestrationProjectView | null> {
    return withLock(this.lockDir, 'orchestrator', async () => {
      const projects = await this.load()
      const project = projects.find((p) => p.id === projectId)
      if (!project) return null
      const msg = project.messages.find((m) => m.id === messageId)
      if (!msg) return null
      const now = new Date().toISOString()

      msg.resolved = true
      msg.resolvedNote = options?.note?.trim() || (options?.grantAccess ? 'Przyznano czasowy dostęp do ścieżek' : 'Oznaczono jako obsłużone')

      if (options?.grantAccess && msg.relatedPaths.length > 0) {
        const requesterWs = project.workstreams.find(
          (w) => w.agentId === msg.fromAgent || w.agentName === msg.fromAgent,
        )
        if (requesterWs) {
          for (const relPath of msg.relatedPaths) {
            // Remove conflicting pattern from peer workstreams or transfer ownership cleanly
            for (const peer of project.workstreams) {
              if (peer.id === requesterWs.id) continue
              const removed = peer.ownedPaths.filter((p) => patternsOverlap(p, relPath))
              if (removed.length > 0) {
                peer.ownedPaths = peer.ownedPaths.filter((p) => !patternsOverlap(p, relPath))
                for (const r of removed) {
                  if (!peer.readOnlyPaths.includes(r)) peer.readOnlyPaths.push(r)
                }
                peer.updatedAt = now
              }
            }
            if (!requesterWs.ownedPaths.includes(relPath)) {
              requesterWs.ownedPaths.push(relPath)
            }
          }
          requesterWs.updatedAt = now
        }
        project.messages.unshift({
          id: `msg_${randomBytes(4).toString('hex')}`,
          ts: now,
          fromAgent: options?.resolverAgent ?? 'operator',
          toAgent: msg.fromAgent,
          kind: 'directive',
          content: `Przekazano własność zapisu ścieżek [${msg.relatedPaths.join(', ')}] do ${msg.fromAgent}.`,
          relatedPaths: msg.relatedPaths,
          resolved: true,
          resolvedNote: null,
        })
      }

      project.updatedAt = now
      await this.persist(projects)
      return this.toView(project)
    })
  }

  async checkpointWorkstream(input: {
    projectId?: string
    agentId: string
    sessionId?: string
    status?: WorkstreamStatus
    progressNote?: string
    deliverables?: string[]
    releaseLocks?: boolean
  }): Promise<OrchestrationProjectView> {
    return withLock(this.lockDir, 'orchestrator', async () => {
      const projects = await this.load()
      const project =
        (input.projectId ? projects.find((p) => p.id === input.projectId) : null) ??
        projects.find((p) => p.status === 'active') ??
        projects[0]
      if (!project) throw new Error('Brak aktywnego projektu w Orkiestratorze.')

      const ws = project.workstreams.find(
        (w) =>
          w.agentId === input.agentId ||
          w.agentName === input.agentId ||
          (input.sessionId && w.boundSessionId === input.sessionId),
      )
      if (!ws) throw new Error(`Nie znaleziono workstreamu dla agenta "${input.agentId}".`)

      const now = new Date().toISOString()
      if (input.status) ws.status = input.status
      if (input.progressNote !== undefined) ws.progressNote = input.progressNote.trim()
      if (input.deliverables !== undefined && input.deliverables.length > 0) {
        ws.deliverables = Array.from(new Set([...ws.deliverables, ...input.deliverables]))
      }
      if (input.releaseLocks) {
        ws.readOnlyPaths = Array.from(new Set([...ws.readOnlyPaths, ...ws.ownedPaths]))
        ws.ownedPaths = []
      }
      ws.updatedAt = now

      project.messages.unshift({
        id: `msg_${randomBytes(4).toString('hex')}`,
        ts: now,
        fromAgent: ws.agentId,
        toAgent: 'all',
        kind: 'status_update',
        content: `[${ws.status}] ${ws.progressNote || 'Zaktualizowano punkt kontrolny pracy.'}${
          input.releaseLocks ? ' (zwolniono blokady zapisu ścieżek)' : ''
        }`,
        relatedPaths: [],
        resolved: true,
        resolvedNote: null,
      })

      project.updatedAt = now
      await this.persist(projects)
      return this.toView(project)
    })
  }

  async syncForAgent(input: {
    projectId?: string
    agentId?: string
    sessionId?: string
  }): Promise<{
    project: OrchestrationProjectView | null
    myWorkstream: AgentWorkstream | null
    peerBoundaries: Array<{
      agentId: string
      agentName: string
      role: string
      status: WorkstreamStatus
      doNotEditPaths: string[]
      progressNote: string
    }>
    relevantContracts: SharedContract[]
    inboxMessages: OrchestratorMessage[]
  }> {
    const projects = await this.load()
    const project =
      (input.projectId ? projects.find((p) => p.id === input.projectId) : null) ??
      projects.find((p) =>
        p.workstreams.some(
          (w) =>
            (input.agentId && (w.agentId === input.agentId || w.agentName === input.agentId)) ||
            (input.sessionId && w.boundSessionId === input.sessionId),
        ),
      ) ??
      projects.find((p) => p.status === 'active') ??
      projects[0] ??
      null

    if (!project) {
      return {
        project: null,
        myWorkstream: null,
        peerBoundaries: [],
        relevantContracts: [],
        inboxMessages: [],
      }
    }

    const myWorkstream =
      project.workstreams.find(
        (w) =>
          (input.agentId && (w.agentId === input.agentId || w.agentName === input.agentId)) ||
          (input.sessionId && w.boundSessionId === input.sessionId),
      ) ?? null

    const peerBoundaries = project.workstreams
      .filter((w) => !myWorkstream || w.id !== myWorkstream.id)
      .filter((w) => w.status !== 'done')
      .map((w) => ({
        agentId: w.agentId,
        agentName: w.agentName,
        role: w.role,
        status: w.status,
        doNotEditPaths: w.ownedPaths,
        progressNote: w.progressNote,
      }))

    const myAgentKey = myWorkstream?.agentId ?? input.agentId ?? ''
    const inboxMessages = project.messages
      .filter((m) => !m.resolved && (m.toAgent === 'all' || (myAgentKey && m.toAgent.includes(myAgentKey))))
      .slice(0, 20)

    return {
      project: this.toView(project),
      myWorkstream,
      peerBoundaries,
      relevantContracts: project.contracts.slice(0, 20),
      inboxMessages,
    }
  }

  /**
   * Runtime enforcement hook invoked by MCP policy/guard layer on workspace file mutations
   * (`fs_write`, `fs_edit`, `fs_delete`). Blocks cross-agent write collisions when a path is
   * exclusively leased to a different active workstream.
   */
  async checkWriteAccess(input: {
    path: string
    sessionId: string
    agent: string
    tool: string
  }): Promise<{
    allowed: boolean
    reason?: string
    collision?: LeaseCollisionEvent
  }> {
    const cleanPath = normalizeRepoPath(input.path)
    if (!cleanPath || cleanPath === '.') return { allowed: true }

    return withLock(this.lockDir, 'orchestrator', async () => {
      const projects = await this.load()
      const activeProjects = projects.filter((p) => p.status === 'active' && p.autoEnforceLeases)
      if (activeProjects.length === 0) return { allowed: true }

      for (const project of activeProjects) {
        // Identify which workstream (if any) owns the target path
        const matchingOwners = project.workstreams.filter(
          (ws) =>
            ws.status !== 'done' &&
            ws.status !== 'paused' &&
            ws.ownedPaths.some((pat) => pathMatchesPattern(cleanPath, pat)),
        )
        if (matchingOwners.length === 0) continue

        // Does the caller match at least one of those owners?
        const callerIsOwner = matchingOwners.some(
          (ws) =>
            (ws.boundSessionId && ws.boundSessionId === input.sessionId) ||
            ws.agentId === input.agent ||
            ws.agentName === input.agent,
        )
        if (callerIsOwner) {
          return { allowed: true }
        }

        // Caller is NOT the owner -> collision prevented!
        const primaryOwner = matchingOwners[0]!
        const collision: LeaseCollisionEvent = {
          id: `col_${randomBytes(4).toString('hex')}`,
          ts: new Date().toISOString(),
          projectId: project.id,
          actorAgent: input.agent,
          actorSessionId: input.sessionId,
          tool: input.tool,
          targetPath: cleanPath,
          ownerAgentId: primaryOwner.agentId,
          ownerWorkstreamId: primaryOwner.id,
          blocked: true,
          resolutionHint: `Ścieżka "${cleanPath}" jest zablokowana wyłącznością zapisu (Write Lease) przez "${primaryOwner.agentName}" (${primaryOwner.agentId}). Użyj orchestrator_handoff(toAgent="${primaryOwner.agentId}", kind="request_access", relatedPaths=["${cleanPath}"]) lub pracuj w swojej przestrzeni.`,
        }

        project.leaseViolations.unshift(collision)
        if (project.leaseViolations.length > 100) {
          project.leaseViolations = project.leaseViolations.slice(0, 100)
        }
        project.updatedAt = collision.ts
        await this.persist(projects)

        return {
          allowed: false,
          reason: `COLLISION_PREVENTED (${primaryOwner.agentId}): ${collision.resolutionHint}`,
          collision,
        }
      }

      return { allowed: true }
    })
  }
}
