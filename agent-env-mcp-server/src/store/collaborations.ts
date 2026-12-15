import { randomBytes } from 'node:crypto'
import { dirname, join } from 'node:path'

import { ensureDir, readTextFile, writeFileAtomic } from '../lib/fsx.js'
import { withLock } from '../lib/lock.js'
import { redactText } from '../lib/redact.js'

export type CollaborationStatus =
  | 'queued'
  | 'running'
  | 'awaiting_approval'
  | 'cancelling'
  | 'succeeded'
  | 'failed'
  | 'cancelled'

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
const TERMINAL = new Set<CollaborationStatus>(['succeeded', 'failed', 'cancelled'])

function pushTurn(rec: CollaborationSessionRecord, turn: Omit<CollaborationTurnEntry, 'index'>): void {
  const index = (rec.turns.at(-1)?.index ?? 0) + 1
  rec.turns.push({ ...turn, index })
  if (rec.turns.length > MAX_TURNS_STORED) rec.turns = rec.turns.slice(-MAX_TURNS_STORED)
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
  }

  private async loadAll(): Promise<CollaborationSessionRecord[]> {
    const raw = await readTextFile(this.file)
    if (raw === null) return []
    let parsed: Partial<CollaborationsFile> | null
    try {
      parsed = JSON.parse(raw)
    } catch {
      throw new Error('Nieprawidłowy JSON w pliku sesji współpracy.')
    }
    if (parsed?.version !== 1 || !Array.isArray(parsed.sessions) ||
        !parsed.sessions.every(s => typeof s?.id === 'string' && Array.isArray(s.turns))) {
      throw new Error('Nieprawidłowa struktura pliku sesji współpracy.')
    }
    return parsed.sessions
  }

  private async saveAll(sessions: CollaborationSessionRecord[]): Promise<void> {
    await this.init()
    let excess = sessions.length - 150
    const retained = sessions.filter(session => {
      if (excess <= 0 || !TERMINAL.has(session.status)) return true
      excess--
      return false
    })
    if (excess > 0) throw new Error('Osiągnięto limit 150 aktywnych sesji współpracy.')
    const payload: CollaborationsFile = { version: 1, sessions: retained }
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
    turn: Omit<CollaborationTurnEntry, 'index' | 'ts'> & { ts?: string },
  ): Promise<CollaborationSessionRecord> {
    return withLock(this.lockDir, 'collaborations', async () => {
      const all = await this.loadAll()
      const rec = all.find((s) => s.id === id)
      if (!rec) throw new Error(`Nie znaleziono sesji współpracy ${id}.`)
      const now = turn.ts ?? new Date().toISOString()
      const cleanContent = redactText(turn.content).slice(0, 6000)
      pushTurn(rec, {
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
      })
      if (turn.tokens && turn.tokens > 0) {
        rec.tokensUsed += turn.tokens
      }
      rec.currentRound = Math.max(rec.currentRound, turn.round)
      rec.updatedAt = now
      await this.saveAll(all)
      return rec
    })
  }

  async enqueueOperatorMessage(id: string, message: string, author: string): Promise<CollaborationSessionRecord> {
    return withLock(this.lockDir, 'collaborations', async () => {
      const all = await this.loadAll()
      const rec = all.find((s) => s.id === id)
      if (!rec) throw new Error(`Nie znaleziono sesji współpracy ${id}.`)
      if (TERMINAL.has(rec.status) || rec.status === 'cancelling') {
        throw new Error('Sesja współpracy nie przyjmuje już wiadomości.')
      }
      const clean = redactText(message.trim()).slice(0, 2000)
      const now = new Date().toISOString()
      rec.operatorQueue.push(clean)
      pushTurn(rec, {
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
      if (!rec) throw new Error(`Nie znaleziono sesji współpracy ${id}.`)
      const now = new Date().toISOString()
      if (TERMINAL.has(rec.status)) {
        if (rec.status === status || status === 'cancelling') return rec
        throw new Error('Sesja współpracy została już zakończona.')
      }
      if (rec.status === 'cancelling' && status !== 'cancelled' && status !== 'cancelling') {
        throw new Error('Trwa anulowanie sesji współpracy.')
      }
      rec.status = status
      if (status === 'running' && !rec.startedAt) rec.startedAt = now
      if (patch?.currentRound !== undefined) rec.currentRound = patch.currentRound
      if (patch?.pendingApprovalId !== undefined) rec.pendingApprovalId = patch.pendingApprovalId
      if (TERMINAL.has(status)) {
        rec.finishedAt = now
        rec.pendingApprovalId = null
      }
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
