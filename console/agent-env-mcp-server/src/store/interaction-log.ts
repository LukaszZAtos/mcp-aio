import { randomBytes } from 'node:crypto'
import { dirname, join } from 'node:path'

import { ensureDir, writeFileAtomic } from '../lib/fsx.js'
import { readJsonStateFile } from '../lib/json-store.js'
import { withLock } from '../lib/lock.js'
import { redactText } from '../lib/redact.js'
import type { CollaborationSessionRecord, CollaborationStore } from './collaborations.js'
import type { OrchestrationProject, OrchestratorStore } from './orchestrator.js'

export type InteractionLogKind =
  | 'task_partition'
  | 'reasoning'
  | 'handoff'
  | 'contract_publish'
  | 'tool_call'
  | 'tool_result'
  | 'memory_share'
  | 'approval_wait'
  | 'operator_note'
  | 'synthesis'
  | 'error'

export type InteractionSpeakerRole = 'alpha' | 'beta' | 'operator' | 'system' | 'orchestrator_agent'

export interface AgentInteractionEntry {
  id: string
  ts: string
  collaborationId: string | null
  sessionId: string | null
  projectId: string | null
  workstreamId: string | null
  round: number | null
  turnIndex: number | null
  fromAgent: string
  toAgent: string | null
  speakerRole: InteractionSpeakerRole
  kind: InteractionLogKind
  tool: string | null
  argsSummary: string | null
  sharedMemoryKeys: string[]
  partitionPaths: string[]
  content: string
  tokens: number
  durationMs: number | null
  source: 'collab_runner' | 'orchestrator' | 'manual_mcp' | 'collab_backfill'
}

export interface AgentPartitionBreakdown {
  agent: string
  turns: number
  toolCalls: number
  handoffs: number
  memoryShares: number
  errors: number
  tokens: number
}

export interface InteractionLogQueryResult {
  entries: AgentInteractionEntry[]
  summary: {
    totalMatched: number
    totalTokens: number
    uniqueCollaborationsCount: number
    uniqueProjectsCount: number
    sharedMemoryKeys: string[]
    partitionPaths: string[]
    agentBreakdown: AgentPartitionBreakdown[]
  }
  collaborations: Array<{
    id: string
    sessionId: string
    title: string
    status: string
    agentAlphaName: string
    agentAlphaRole: string
    agentBetaName: string
    agentBetaRole: string
    currentRound: number
    maxRounds: number
    tokensUsed: number
    maxTokenBudget: number
    sharedSynthesis: string | null
    createdAt: string
  }>
  projects: Array<{
    id: string
    name: string
    status: string
  }>
}

interface InteractionLogFile {
  version: 1
  entries: AgentInteractionEntry[]
}

const MAX_STORED_ENTRIES = 1500

export function extractCollaborationArtifacts(
  tool: string | null | undefined,
  argsSummary: string | null | undefined,
  content: string,
): { sharedMemoryKeys: string[]; partitionPaths: string[] } {
  const memKeys = new Set<string>()
  const paths = new Set<string>()

  if (argsSummary) {
    try {
      const parsed = JSON.parse(argsSummary) as Record<string, unknown>
      if (tool && tool.startsWith('memory_') && typeof parsed.key === 'string' && parsed.key.trim()) {
        memKeys.add(parsed.key.trim())
      }
      if (typeof parsed.memoryKey === 'string' && parsed.memoryKey.trim()) {
        memKeys.add(parsed.memoryKey.trim())
      }
      if (typeof parsed.path === 'string' && parsed.path.trim()) {
        paths.add(parsed.path.trim())
      }
      if (Array.isArray(parsed.relatedPaths)) {
        for (const p of parsed.relatedPaths) {
          if (typeof p === 'string' && p.trim()) paths.add(p.trim())
        }
      }
      if (Array.isArray(parsed.claimPaths)) {
        for (const p of parsed.claimPaths) {
          if (typeof p === 'string' && p.trim()) paths.add(p.trim())
        }
      }
    } catch {
      // Ignore partial JSON
    }
  }

  const memMatch = content.match(/collab\/col_[a-z0-9]+\/[a-z0-9/_-]+/gi)
  if (memMatch) {
    for (const m of memMatch) memKeys.add(m)
  }
  const contractMemMatch = content.match(/orchestrator\/contracts\/[a-z0-9/_-]+/gi)
  if (contractMemMatch) {
    for (const m of contractMemMatch) memKeys.add(m)
  }

  return {
    sharedMemoryKeys: Array.from(memKeys).slice(0, 12),
    partitionPaths: Array.from(paths).slice(0, 16),
  }
}

function isInteractionLogFile(value: unknown): boolean {
  return Boolean(value) && typeof value === 'object' && !Array.isArray(value) &&
    Array.isArray((value as Partial<InteractionLogFile>).entries)
}

export class InteractionLogStore {
  private readonly filePath: string

  constructor(filePath: string) {
    this.filePath = filePath
  }

  private get lockDir(): string {
    return join(dirname(this.filePath), '.locks')
  }

  async init(): Promise<void> {
    await ensureDir(dirname(this.filePath))
    await readJsonStateFile(this.filePath, { store: 'interaction-log', validate: isInteractionLogFile })
  }

  private async loadAll(): Promise<AgentInteractionEntry[]> {
    const read = await readJsonStateFile(this.filePath, { store: 'interaction-log', validate: isInteractionLogFile })
    if (!read.ok) throw read.error
    if (read.missing) return []
    return (read.value as InteractionLogFile).entries.filter((e): e is AgentInteractionEntry => typeof e?.id === 'string')
  }

  private async saveAll(entries: AgentInteractionEntry[]): Promise<void> {
    await this.init()
    const payload: InteractionLogFile = {
      version: 1,
      entries: entries.slice(-MAX_STORED_ENTRIES),
    }
    await writeFileAtomic(this.filePath, `${JSON.stringify(payload, null, 2)}\n`)
  }

  async record(input: {
    ts?: string
    collaborationId?: string | null
    sessionId?: string | null
    projectId?: string | null
    workstreamId?: string | null
    round?: number | null
    turnIndex?: number | null
    fromAgent: string
    toAgent?: string | null
    speakerRole: InteractionSpeakerRole
    kind: InteractionLogKind
    tool?: string | null
    argsSummary?: string | null
    sharedMemoryKeys?: string[]
    partitionPaths?: string[]
    content: string
    tokens?: number
    durationMs?: number | null
    source: AgentInteractionEntry['source']
  }): Promise<AgentInteractionEntry> {
    return withLock(this.lockDir, 'interaction-logs', async () => {
      const all = await this.loadAll()
      const cleanContent = redactText(input.content.trim()).slice(0, 6000)
      const cleanArgs = input.argsSummary ? redactText(input.argsSummary).slice(0, 1000) : null
      const extracted = extractCollaborationArtifacts(input.tool, cleanArgs, cleanContent)

      const entry: AgentInteractionEntry = {
        id: `ilog_${Date.now().toString(36)}${randomBytes(3).toString('hex')}`,
        ts: input.ts ?? new Date().toISOString(),
        collaborationId: input.collaborationId?.trim() || null,
        sessionId: input.sessionId?.trim() || null,
        projectId: input.projectId?.trim() || null,
        workstreamId: input.workstreamId?.trim() || null,
        round: input.round ?? null,
        turnIndex: input.turnIndex ?? null,
        fromAgent: redactText(input.fromAgent.trim() || 'agent').slice(0, 120),
        toAgent: input.toAgent ? redactText(input.toAgent.trim()).slice(0, 120) : null,
        speakerRole: input.speakerRole,
        kind: input.kind,
        tool: input.tool?.trim() || null,
        argsSummary: cleanArgs,
        sharedMemoryKeys: Array.from(new Set([...(input.sharedMemoryKeys ?? []), ...extracted.sharedMemoryKeys])).slice(
          0,
          16,
        ),
        partitionPaths: Array.from(new Set([...(input.partitionPaths ?? []), ...extracted.partitionPaths])).slice(
          0,
          20,
        ),
        content: cleanContent,
        tokens: Math.max(0, Math.round(input.tokens ?? 0)),
        durationMs: typeof input.durationMs === 'number' ? Math.max(0, Math.round(input.durationMs)) : null,
        source: input.source,
      }

      all.push(entry)
      await this.saveAll(all)
      return entry
    })
  }

  private synthesizeFromCollaborations(
    sessions: CollaborationSessionRecord[],
    existingEntries: AgentInteractionEntry[],
  ): AgentInteractionEntry[] {
    const existingKeys = new Set<string>()
    for (const e of existingEntries) {
      if (e.collaborationId && e.turnIndex !== null) {
        existingKeys.add(`${e.collaborationId}:${e.turnIndex}:${e.kind}`)
      }
      if (e.collaborationId && e.kind === 'task_partition') {
        existingKeys.add(`${e.collaborationId}:partition`)
      }
    }

    const derived: AgentInteractionEntry[] = []
    for (const s of sessions) {
      if (!existingKeys.has(`${s.id}:partition`)) {
        derived.push({
          id: `ilog_bf_part_${s.id}`,
          ts: s.createdAt,
          collaborationId: s.id,
          sessionId: s.sessionId,
          projectId: null,
          workstreamId: null,
          round: 0,
          turnIndex: 0,
          fromAgent: s.agentAlpha.name,
          toAgent: s.agentBeta.name,
          speakerRole: 'system',
          kind: 'task_partition',
          tool: null,
          argsSummary: null,
          sharedMemoryKeys: s.sharedSynthesis ? [`collab/${s.id}/synthesis`] : [],
          partitionPaths: [],
          content: `Session role split "${s.title}": ${s.agentAlpha.name} [${s.agentAlpha.role}] <-> ${s.agentBeta.name} [${s.agentBeta.role}]. Budget: ${s.maxTokenBudget} tok., rounds: ${s.maxRounds}.`,
          tokens: 0,
          durationMs: null,
          source: 'collab_backfill',
        })
      }

      for (const t of s.turns) {
        const mappedKind: InteractionLogKind =
          t.tool?.startsWith('memory_') && t.kind === 'tool_call' ? 'memory_share' : t.kind
        const keyA = `${s.id}:${t.index}:${t.kind}`
        const keyB = `${s.id}:${t.index}:${mappedKind}`
        if (existingKeys.has(keyA) || existingKeys.has(keyB)) continue

        const partner =
          t.speaker === 'alpha'
            ? s.agentBeta.name
            : t.speaker === 'beta'
              ? s.agentAlpha.name
              : `${s.agentAlpha.name} & ${s.agentBeta.name}`
        const artifacts = extractCollaborationArtifacts(t.tool, t.argsSummary, t.content)

        derived.push({
          id: `ilog_bf_${s.id}_${t.index}`,
          ts: t.ts,
          collaborationId: s.id,
          sessionId: s.sessionId,
          projectId: null,
          workstreamId: null,
          round: t.round,
          turnIndex: t.index,
          fromAgent: t.speakerName,
          toAgent: partner,
          speakerRole: t.speaker,
          kind: mappedKind,
          tool: t.tool ?? null,
          argsSummary: t.argsSummary ?? null,
          sharedMemoryKeys: artifacts.sharedMemoryKeys,
          partitionPaths: artifacts.partitionPaths,
          content: t.content,
          tokens: t.tokens ?? 0,
          durationMs: t.durationMs ?? null,
          source: 'collab_backfill',
        })
      }
    }
    return derived
  }

  private synthesizeFromOrchestrator(
    projects: OrchestrationProject[],
    existingEntries: AgentInteractionEntry[],
  ): AgentInteractionEntry[] {
    const existingIds = new Set(existingEntries.map((e) => e.id))
    const derived: AgentInteractionEntry[] = []

    for (const p of projects) {
      for (const msg of p.messages) {
        const synId = `ilog_orch_msg_${p.id}_${msg.id}`
        if (existingIds.has(synId)) continue
        const mappedKind: InteractionLogKind =
          msg.kind === 'handoff' || msg.kind === 'request_access'
            ? 'handoff'
            : msg.kind === 'blocker'
              ? 'error'
              : msg.kind === 'directive'
                ? 'operator_note'
                : 'task_partition'
        derived.push({
          id: synId,
          ts: msg.ts,
          collaborationId: null,
          sessionId: null,
          projectId: p.id,
          workstreamId: null,
          round: null,
          turnIndex: null,
          fromAgent: msg.fromAgent,
          toAgent: msg.toAgent,
          speakerRole: msg.fromAgent === 'operator' ? 'operator' : 'orchestrator_agent',
          kind: mappedKind,
          tool: msg.kind === 'handoff' ? 'orchestrator_handoff' : null,
          argsSummary: msg.relatedPaths.length > 0 ? JSON.stringify({ relatedPaths: msg.relatedPaths }) : null,
          sharedMemoryKeys: [],
          partitionPaths: msg.relatedPaths,
          content: msg.content,
          tokens: Math.max(1, Math.ceil(msg.content.length / 4)),
          durationMs: null,
          source: 'orchestrator',
        })
      }

      for (const c of p.contracts) {
        const synId = `ilog_orch_ctr_${p.id}_${c.id}_v${c.version}`
        if (existingIds.has(synId)) continue
        derived.push({
          id: synId,
          ts: c.updatedAt,
          collaborationId: null,
          sessionId: null,
          projectId: p.id,
          workstreamId: null,
          round: null,
          turnIndex: null,
          fromAgent: c.ownerAgentId,
          toAgent: c.consumerAgentIds.length > 0 ? c.consumerAgentIds.join(', ') : 'all',
          speakerRole: 'orchestrator_agent',
          kind: 'contract_publish',
          tool: 'orchestrator_publish_contract',
          argsSummary: JSON.stringify({
            name: c.name,
            kind: c.kind,
            version: c.version,
          }),
          sharedMemoryKeys: c.memoryKey ? [c.memoryKey] : [],
          partitionPaths: [],
          content: `[Kontrakt ${c.kind} v${c.version} · ${c.status}] ${c.name}: ${c.summary}`,
          tokens: Math.max(1, Math.ceil(c.summary.length / 4)),
          durationMs: null,
          source: 'orchestrator',
        })
      }
    }

    return derived
  }

  async query(options: {
    collaborations?: CollaborationStore
    orchestrator?: OrchestratorStore
    collaborationId?: string
    projectId?: string
    speaker?: string
    kind?: string
    search?: string
    limit?: number
  }): Promise<InteractionLogQueryResult> {
    await this.init()
    const [persisted, collabSessions, orchProjects] = await Promise.all([
      this.loadAll(),
      options.collaborations ? options.collaborations.list(100) : Promise.resolve([]),
      options.orchestrator ? options.orchestrator.listProjects() : Promise.resolve([]),
    ])

    const backfilledCollab = this.synthesizeFromCollaborations(collabSessions, persisted)
    const backfilledOrch = this.synthesizeFromOrchestrator(orchProjects, persisted)

    const merged = [...persisted, ...backfilledCollab, ...backfilledOrch].sort((a, b) => b.ts.localeCompare(a.ts))

    const collabFilter = options.collaborationId?.trim() || ''
    const projectFilter = options.projectId?.trim() || ''
    const speakerFilter = options.speaker?.trim().toLowerCase() || ''
    const kindFilter = options.kind?.trim() || ''
    const searchQ = options.search?.trim().toLowerCase() || ''

    const filtered = merged.filter((e) => {
      if (collabFilter && e.collaborationId !== collabFilter) return false
      if (projectFilter && e.projectId !== projectFilter) return false
      if (kindFilter && e.kind !== kindFilter) return false
      if (speakerFilter) {
        const fromMatch = e.fromAgent.toLowerCase().includes(speakerFilter)
        const toMatch = (e.toAgent ?? '').toLowerCase().includes(speakerFilter)
        if (!fromMatch && !toMatch && e.speakerRole !== speakerFilter) return false
      }
      if (searchQ) {
        const haystack = [
          e.content,
          e.fromAgent,
          e.toAgent ?? '',
          e.collaborationId ?? '',
          e.projectId ?? '',
          e.tool ?? '',
          e.argsSummary ?? '',
          ...e.sharedMemoryKeys,
          ...e.partitionPaths,
        ]
          .join(' ')
          .toLowerCase()
        if (!haystack.includes(searchQ)) return false
      }
      return true
    })

    const agentMap = new Map<string, AgentPartitionBreakdown>()
    const sharedMemSet = new Set<string>()
    const partitionPathSet = new Set<string>()
    const uniqueCollabSet = new Set<string>()
    const uniqueProjSet = new Set<string>()
    let totalTokens = 0

    for (const e of filtered) {
      totalTokens += e.tokens
      if (e.collaborationId) uniqueCollabSet.add(e.collaborationId)
      if (e.projectId) uniqueProjSet.add(e.projectId)
      for (const k of e.sharedMemoryKeys) sharedMemSet.add(k)
      for (const p of e.partitionPaths) partitionPathSet.add(p)

      const cur = agentMap.get(e.fromAgent) ?? {
        agent: e.fromAgent,
        turns: 0,
        toolCalls: 0,
        handoffs: 0,
        memoryShares: 0,
        errors: 0,
        tokens: 0,
      }
      cur.turns += 1
      cur.tokens += e.tokens
      if (e.kind === 'tool_call') cur.toolCalls += 1
      if (e.kind === 'handoff' || e.kind === 'task_partition' || e.kind === 'contract_publish') {
        cur.handoffs += 1
      }
      if (e.kind === 'memory_share' || e.sharedMemoryKeys.length > 0) cur.memoryShares += 1
      if (e.kind === 'error') cur.errors += 1
      agentMap.set(e.fromAgent, cur)
    }

    const limit = Math.max(1, Math.min(options.limit ?? 200, 500))

    return {
      entries: filtered.slice(0, limit),
      summary: {
        totalMatched: filtered.length,
        totalTokens,
        uniqueCollaborationsCount: uniqueCollabSet.size,
        uniqueProjectsCount: uniqueProjSet.size,
        sharedMemoryKeys: Array.from(sharedMemSet).slice(0, 40),
        partitionPaths: Array.from(partitionPathSet).slice(0, 40),
        agentBreakdown: Array.from(agentMap.values()).sort((a, b) => b.turns - a.turns),
      },
      collaborations: collabSessions.map((s) => ({
        id: s.id,
        sessionId: s.sessionId,
        title: s.title,
        status: s.status,
        agentAlphaName: s.agentAlpha.name,
        agentAlphaRole: s.agentAlpha.role,
        agentBetaName: s.agentBeta.name,
        agentBetaRole: s.agentBeta.role,
        currentRound: s.currentRound,
        maxRounds: s.maxRounds,
        tokensUsed: s.tokensUsed,
        maxTokenBudget: s.maxTokenBudget,
        sharedSynthesis: s.sharedSynthesis,
        createdAt: s.createdAt,
      })),
      projects: orchProjects.map((p) => ({
        id: p.id,
        name: p.name,
        status: p.status,
      })),
    }
  }
}
