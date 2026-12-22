import { randomBytes } from 'node:crypto'
import { dirname, join } from 'node:path'

import { ensureDir, writeFileAtomic } from '../lib/fsx.js'
import { readJsonStateFile } from '../lib/json-store.js'
import { withLock } from '../lib/lock.js'
import { redactText } from '../lib/redact.js'

export type CollaborationStatus =
  'queued' | 'running' | 'awaiting_approval' | 'cancelling' | 'succeeded' | 'failed' | 'cancelled'

export interface CollaborationAgentSpec {
  id: 'alpha' | 'beta'
  name: string
  role: string
  personaPrompt: string
  skillSlug: string | null
  providerId: string | null
  model: string | null
}

export interface CollaborationTurnEntry {
  index: number
  ts: string
  round: number
  speaker: 'alpha' | 'beta' | 'operator' | 'system'
  speakerName: string
  kind: 'reasoning' | 'tool_call' | 'tool_result' | 'approval_wait' | 'operator_note' | 'synthesis' | 'error'
  content: string
  tool?: string
  argsSummary?: string
  durationMs?: number
  tokens?: number
  approvalId?: string
}

export interface CollaborationSessionRecord {
  id: string
  sessionId: string
  title: string
  problemPrompt: string
  status: CollaborationStatus
  agentAlpha: CollaborationAgentSpec
  agentBeta: CollaborationAgentSpec
  allowedToolGroups: string[]
  maxRounds: number
  currentRound: number
  maxTokenBudget: number
  tokensUsed: number
  pendingApprovalId: string | null
  sharedSynthesis: string | null
  errorReason: string | null
  turns: CollaborationTurnEntry[]
  operatorQueue: string[]
  createdBy: string
  createdAt: string
  startedAt: string | null
  updatedAt: string
  finishedAt: string | null
}

interface CollaborationsFile {
  version: 1
  sessions: CollaborationSessionRecord[]
}

const MAX_TURNS_STORED = 160

function isCollaborationsFile(value: unknown): boolean {
  return Boolean(value) && typeof value === 'object' && !Array.isArray(value) &&
    Array.isArray((value as Partial<CollaborationsFile>).sessions)
}

export class CollaborationStore {
  private readonly file: string

  constructor(file: string) {
    this.file = file
  }

  private get lockDir(): string {
    return join(dirname(this.file), '.locks')
  }

  async init(): Promise<void> {
    await ensureDir(dirname(this.file))
    await readJsonStateFile(this.file, { store: 'collaborations', validate: isCollaborationsFile })
  }

  private async loadAll(): Promise<CollaborationSessionRecord[]> {
    const read = await readJsonStateFile(this.file, { store: 'collaborations', validate: isCollaborationsFile })
    if (!read.ok) throw read.error
    if (read.missing) return []
    return (read.value as CollaborationsFile).sessions.filter((s): s is CollaborationSessionRecord => typeof s?.id === 'string')
  }

  private async saveAll(sessions: CollaborationSessionRecord[]): Promise<void> {
    await this.init()
    const payload: CollaborationsFile = {
      version: 1,
      sessions: sessions.slice(-150),
    }
    await writeFileAtomic(this.file, `${JSON.stringify(payload, null, 2)}\n`)
  }

  async list(limit = 40): Promise<CollaborationSessionRecord[]> {
    await this.init()
    const all = await this.loadAll()
    return all.sort((a, b) => b.createdAt.localeCompare(a.createdAt)).slice(0, Math.max(1, Math.min(limit, 100)))
  }

  async get(id: string): Promise<CollaborationSessionRecord | null> {
    const all = await this.loadAll()
    return all.find((s) => s.id === id) ?? null
  }

  async create(input: {
    sessionId: string
    title: string
    problemPrompt: string
    agentAlpha: Omit<CollaborationAgentSpec, 'id'>
    agentBeta: Omit<CollaborationAgentSpec, 'id'>
    allowedToolGroups?: string[]
    maxRounds?: number
    maxTokenBudget?: number
    createdBy: string
  }): Promise<CollaborationSessionRecord> {
    return withLock(this.lockDir, 'collaborations', async () => {
      const all = await this.loadAll()
      const now = new Date().toISOString()
      const record: CollaborationSessionRecord = {
        id: `col_${Date.now().toString(36)}${randomBytes(3).toString('hex')}`,
        sessionId: input.sessionId,
        title: redactText(input.title.trim()),
        problemPrompt: redactText(input.problemPrompt.trim()),
        status: 'queued',
        agentAlpha: { id: 'alpha', ...input.agentAlpha },
        agentBeta: { id: 'beta', ...input.agentBeta },
        allowedToolGroups: input.allowedToolGroups?.length
          ? input.allowedToolGroups
          : ['environment', 'files', 'memory', 'skills', 'graph', 'tasks'],
        maxRounds: Math.max(1, Math.min(input.maxRounds ?? 3, 8)),
        currentRound: 0,
        maxTokenBudget: Math.max(2000, Math.min(input.maxTokenBudget ?? 36_000, 200_000)),
        tokensUsed: 0,
        pendingApprovalId: null,
        sharedSynthesis: null,
        errorReason: null,
        turns: [],
        operatorQueue: [],
        createdBy: input.createdBy,
        createdAt: now,
        startedAt: null,
        updatedAt: now,
        finishedAt: null,
      }
      all.push(record)
      await this.saveAll(all)
      return record
    })
  }

  async appendTurn(
    id: string,
    turn: Omit<CollaborationTurnEntry, 'index' | 'ts'> & { ts?: string; countTowardBudget?: boolean },
  ): Promise<CollaborationSessionRecord> {
    return withLock(this.lockDir, 'collaborations', async () => {
      const all = await this.loadAll()
      const rec = all.find((s) => s.id === id)
      if (!rec) throw new Error(`No collaboration session ${id} found.`)
      const now = turn.ts ?? new Date().toISOString()
      const cleanContent = redactText(turn.content).slice(0, 6000)
      const countTowardBudget = turn.countTowardBudget !== false
      const entry: CollaborationTurnEntry = {
        index: rec.turns.length + 1,
        ts: now,
        round: turn.round,
        speaker: turn.speaker,
        speakerName: turn.speakerName,
        kind: turn.kind,
        content: cleanContent,
        ...(turn.tool ? { tool: turn.tool } : {}),
        ...(turn.argsSummary ? { argsSummary: redactText(turn.argsSummary).slice(0, 800) } : {}),
        ...(turn.durationMs !== undefined ? { durationMs: turn.durationMs } : {}),
        ...(turn.tokens !== undefined ? { tokens: turn.tokens } : {}),
        ...(turn.approvalId ? { approvalId: turn.approvalId } : {}),
      }
      rec.turns.push(entry)
      if (rec.turns.length > MAX_TURNS_STORED) {
        rec.turns = rec.turns.slice(-MAX_TURNS_STORED)
      }
      if (countTowardBudget && turn.tokens && turn.tokens > 0) {
        rec.tokensUsed += turn.tokens
      }
      rec.currentRound = Math.max(rec.currentRound, turn.round)
      rec.updatedAt = now
      await this.saveAll(all)
      return rec
    })
  }

  /**
   * R467: record model usage for a response that carried tool calls and no text.
   * Provider usage already includes the prompt (and any tool results sent in
   * it), so tool_result turn estimates stay display-only and are never added
   * here as well.
   */
  async addTokenUsage(id: string, tokens: number): Promise<CollaborationSessionRecord> {
    const delta = Number.isFinite(tokens) ? Math.max(0, Math.trunc(tokens)) : 0
    return withLock(this.lockDir, 'collaborations', async () => {
      const all = await this.loadAll()
      const rec = all.find((s) => s.id === id)
      if (!rec) throw new Error(`No collaboration session ${id} found.`)
      if (delta > 0) {
        rec.tokensUsed += delta
        rec.updatedAt = new Date().toISOString()
        await this.saveAll(all)
      }
      return rec
    })
  }

  async enqueueOperatorMessage(id: string, message: string, author: string): Promise<CollaborationSessionRecord> {
    return withLock(this.lockDir, 'collaborations', async () => {
      const all = await this.loadAll()
      const rec = all.find((s) => s.id === id)
      if (!rec) throw new Error(`No collaboration session ${id} found.`)
      const clean = redactText(message.trim()).slice(0, 2000)
      const now = new Date().toISOString()
      rec.operatorQueue.push(clean)
      rec.turns.push({
        index: rec.turns.length + 1,
        ts: now,
        round: rec.currentRound || 1,
        speaker: 'operator',
        speakerName: author,
        kind: 'operator_note',
        content: clean,
      })
      rec.updatedAt = now
      await this.saveAll(all)
      return rec
    })
  }

  async drainOperatorQueue(id: string): Promise<string[]> {
    return withLock(this.lockDir, 'collaborations', async () => {
      const all = await this.loadAll()
      const rec = all.find((s) => s.id === id)
      if (!rec || rec.operatorQueue.length === 0) return []
      const drained = [...rec.operatorQueue]
      rec.operatorQueue = []
      await this.saveAll(all)
      return drained
    })
  }

  async updateStatus(
    id: string,
    status: CollaborationStatus,
    patch?: {
      currentRound?: number
      pendingApprovalId?: string | null
      sharedSynthesis?: string | null
      errorReason?: string | null
    },
  ): Promise<CollaborationSessionRecord> {
    return withLock(this.lockDir, 'collaborations', async () => {
      const all = await this.loadAll()
      const rec = all.find((s) => s.id === id)
      if (!rec) throw new Error(`No collaboration session ${id} found.`)
      const now = new Date().toISOString()
      rec.status = status
      if (status === 'running' && !rec.startedAt) rec.startedAt = now
      if (['succeeded', 'failed', 'cancelled'].includes(status)) rec.finishedAt = now
      if (patch?.currentRound !== undefined) rec.currentRound = patch.currentRound
      if (patch?.pendingApprovalId !== undefined) rec.pendingApprovalId = patch.pendingApprovalId
      if (patch?.sharedSynthesis !== undefined) {
        rec.sharedSynthesis = patch.sharedSynthesis ? redactText(patch.sharedSynthesis) : null
      }
      if (patch?.errorReason !== undefined) {
        rec.errorReason = patch.errorReason ? redactText(patch.errorReason) : null
      }
      rec.updatedAt = now
      await this.saveAll(all)
      return rec
    })
  }
}
