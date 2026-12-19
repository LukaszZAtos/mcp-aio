import { randomBytes } from 'node:crypto'
import { stat } from 'node:fs/promises'
import { dirname, join } from 'node:path'

import type { Config } from '../config.js'
import { byteLimitFromEnv, FileTooLargeError, readTextFileCapped } from '../lib/bounded-read.js'
import { ensureDir, PathError, resolveInsideReal, writeFileAtomic } from '../lib/fsx.js'
import { readJsonStateFile } from '../lib/json-store.js'
import { withLock } from '../lib/lock.js'
import type { EvalStore } from './evals.js'
import type { MemoryStore } from './memory.js'
import type { SkillStore } from './skills.js'
import type { TaskStore } from './tasks.js'

export const GOAL_FILE_MAX_BYTES_DEFAULT = 8 * 1024 * 1024

/** R195: `file_exists` with `expectedText` never reads a workspace file over this limit. */
export function goalFileMaxBytes(): number {
  return byteLimitFromEnv('AGENT_ENV_GOAL_FILE_MAX_BYTES', GOAL_FILE_MAX_BYTES_DEFAULT)
}

export const GOAL_STATUSES = ['active', 'achieved', 'blocked', 'paused', 'archived'] as const
export type GoalStatus = (typeof GOAL_STATUSES)[number]

export const GOAL_PRIORITIES = ['low', 'medium', 'high', 'critical'] as const
export type GoalPriority = (typeof GOAL_PRIORITIES)[number]

export const GOAL_CRITERION_KINDS = [
  'manual',
  'memory_key',
  'file_exists',
  'skill_exists',
  'task_done',
  'eval_passed',
] as const
export type GoalCriterionKind = (typeof GOAL_CRITERION_KINDS)[number]

export type GoalCriterionStatus = 'pending' | 'passed' | 'failed'

export interface GoalCriterion {
  id: string
  title: string
  kind: GoalCriterionKind
  target: string | null
  expectedText: string | null
  status: GoalCriterionStatus
  evidence: string | null
  checkedAt: string | null
}

export type GoalCheckpointKind = 'progress' | 'decision' | 'blocker' | 'verification'

export interface GoalCheckpoint {
  id: string
  kind: GoalCheckpointKind
  summary: string
  nextStep: string | null
  agent: string
  sessionId: string | null
  createdAt: string
}

export interface GoalRecord {
  id: string
  title: string
  objective: string
  status: GoalStatus
  priority: GoalPriority
  tags: string[]
  criteria: GoalCriterion[]
  progressPct: number
  linkedTaskIds: string[]
  linkedMemoryKeys: string[]
  linkedSkillSlugs: string[]
  checkpoints: GoalCheckpoint[]
  nextAction: string | null
  ownerAgent: string
  createdAt: string
  updatedAt: string
  achievedAt: string | null
}

export interface GoalVerificationDeps {
  config: Config
  memory: MemoryStore
  skills: SkillStore
  tasks: TaskStore
  evals: EvalStore
}

export interface GoalVerificationResult {
  goal: GoalRecord
  passedCount: number
  failedCount: number
  pendingCount: number
  totalCount: number
  progressPct: number
  allPassed: boolean
  newlyAchieved: boolean
  recommendedNextAction: string | null
}

export interface GoalResumeBrief {
  goal: {
    id: string
    title: string
    objective: string
    status: GoalStatus
    priority: GoalPriority
    progressPct: number
    tags: string[]
    nextAction: string | null
    updatedAt: string
    achievedAt: string | null
  }
  verification: {
    passedCount: number
    failedCount: number
    pendingCount: number
    totalCount: number
    allPassed: boolean
    recommendedNextAction: string | null
  }
  unmetCriteria: GoalCriterion[]
  passedCriteria: GoalCriterion[]
  linkedTasks: Array<{
    id: string
    title: string
    status: string
    note: string
  }>
  relevantMemories: Array<{
    key: string
    tags: string[]
    excerpt: string
    linked: boolean
  }>
  relevantSkills: Array<{
    slug: string
    name: string
    description: string
    linked: boolean
  }>
  recentCheckpoints: GoalCheckpoint[]
  renderedMarkdown: string
}

export interface GoalCounts {
  total: number
  active: number
  achieved: number
  blocked: number
  paused: number
  archived: number
  avgProgressPct: number
}

interface GoalsFileShape {
  version: 1
  goals: GoalRecord[]
}

function isGoalsFile(value: unknown): boolean {
  return Boolean(value) && typeof value === 'object' && !Array.isArray(value) && Array.isArray((value as Partial<GoalsFileShape>).goals)
}

const PRIORITY_WEIGHT: Record<GoalPriority, number> = {
  critical: 4,
  high: 3,
  medium: 2,
  low: 1,
}

function uniqueStrings(items?: string[] | null, max = 50): string[] {
  if (!Array.isArray(items)) return []
  const seen = new Set<string>()
  const out: string[] = []
  for (const raw of items) {
    const clean = String(raw ?? '').trim()
    if (!clean || seen.has(clean)) continue
    seen.add(clean)
    out.push(clean)
    if (out.length >= max) break
  }
  return out
}

function computeProgressPct(criteria: GoalCriterion[], status: GoalStatus): number {
  if (criteria.length === 0) return status === 'achieved' ? 100 : 0
  const passed = criteria.filter((c) => c.status === 'passed').length
  return Math.round((passed / criteria.length) * 100)
}

function deriveNextAction(goal: GoalRecord): string | null {
  const unmet = goal.criteria.find((c) => c.status !== 'passed')
  if (!unmet) {
    return goal.status === 'achieved'
      ? 'The goal is fully met and verified.'
      : 'All criteria passed: approve the goal status or add more criteria.'
  }
  switch (unmet.kind) {
    case 'file_exists':
      return `Create or update the file "${unmet.target ?? '?'}"${unmet.expectedText ? ` (required content: "${unmet.expectedText.slice(0, 60)}")` : ''}: criterion ${unmet.title}`
    case 'memory_key':
      return `Store a memory note under key "${unmet.target ?? '?'}" with memory_set: criterion ${unmet.title}`
    case 'skill_exists':
      return `Create or update skill "${unmet.target ?? '?'}" with skill_create: criterion ${unmet.title}`
    case 'task_done':
      return `Complete task "${unmet.target ?? '?'}" (status=done): criterion ${unmet.title}`
    case 'eval_passed':
      return `Run and pass the evaluation suite "${unmet.target ?? '?'}" — criterion: ${unmet.title}`
    default:
      return `Complete the manual criterion: ${unmet.title}`
  }
}

export class GoalStore {
  private readonly lockDir: string

  constructor(private readonly filePath: string) {
    this.lockDir = join(dirname(filePath), '.locks')
  }

  async init(): Promise<void> {
    await ensureDir(dirname(this.filePath))
    await readJsonStateFile(this.filePath, { store: 'goals', requireObject: true, validate: isGoalsFile })
  }

  private normalizeGoal(raw: Partial<GoalRecord>): GoalRecord {
    const status: GoalStatus = GOAL_STATUSES.includes(raw.status as GoalStatus) ? (raw.status as GoalStatus) : 'active'
    const priority: GoalPriority = GOAL_PRIORITIES.includes(raw.priority as GoalPriority)
      ? (raw.priority as GoalPriority)
      : 'medium'
    const criteria: GoalCriterion[] = Array.isArray(raw.criteria)
      ? raw.criteria.map((c) => ({
          id: typeof c.id === 'string' && c.id ? c.id : `crit_${randomBytes(4).toString('hex')}`,
          title: String(c.title ?? '').trim() || 'Criterion',
          kind: GOAL_CRITERION_KINDS.includes(c.kind) ? c.kind : 'manual',
          target: typeof c.target === 'string' && c.target.trim() ? c.target.trim() : null,
          expectedText: typeof c.expectedText === 'string' && c.expectedText.trim() ? c.expectedText.trim() : null,
          status: c.status === 'passed' || c.status === 'failed' ? c.status : 'pending',
          evidence: typeof c.evidence === 'string' ? c.evidence : null,
          checkedAt: typeof c.checkedAt === 'string' ? c.checkedAt : null,
        }))
      : []
    const now = new Date().toISOString()
    return {
      id: typeof raw.id === 'string' && raw.id ? raw.id : `goal_${randomBytes(5).toString('hex')}`,
      title: String(raw.title ?? '').trim() || 'Untitled',
      objective: String(raw.objective ?? '').trim(),
      status,
      priority,
      tags: uniqueStrings(raw.tags, 20),
      criteria,
      progressPct: computeProgressPct(criteria, status),
      linkedTaskIds: uniqueStrings(raw.linkedTaskIds, 50),
      linkedMemoryKeys: uniqueStrings(raw.linkedMemoryKeys, 50),
      linkedSkillSlugs: uniqueStrings(raw.linkedSkillSlugs, 30),
      checkpoints: Array.isArray(raw.checkpoints) ? raw.checkpoints.slice(0, 40) : [],
      nextAction: typeof raw.nextAction === 'string' && raw.nextAction.trim() ? raw.nextAction.trim() : null,
      ownerAgent: typeof raw.ownerAgent === 'string' && raw.ownerAgent.trim() ? raw.ownerAgent.trim() : 'agent',
      createdAt: typeof raw.createdAt === 'string' ? raw.createdAt : now,
      updatedAt: typeof raw.updatedAt === 'string' ? raw.updatedAt : now,
      achievedAt: typeof raw.achievedAt === 'string' ? raw.achievedAt : null,
    }
  }

  private async load(): Promise<GoalRecord[]> {
    const read = await readJsonStateFile(this.filePath, { store: 'goals', requireObject: true, validate: isGoalsFile })
    if (!read.ok) throw read.error
    if (read.missing) return []
    const parsed = read.value as GoalsFileShape
    return parsed.goals.map((g) => this.normalizeGoal(g))
  }

  private async persist(goals: GoalRecord[]): Promise<void> {
    await ensureDir(dirname(this.filePath))
    await writeFileAtomic(this.filePath, `${JSON.stringify({ version: 1, goals }, null, 2)}\n`)
  }

  async list(options?: { status?: GoalStatus; priority?: GoalPriority; limit?: number }): Promise<GoalRecord[]> {
    const all = await this.load()
    const filtered = all.filter((g) => {
      if (options?.status && g.status !== options.status) return false
      if (options?.priority && g.priority !== options.priority) return false
      return true
    })
    filtered.sort((a, b) => {
      const aActive = a.status === 'active' || a.status === 'blocked' ? 1 : 0
      const bActive = b.status === 'active' || b.status === 'blocked' ? 1 : 0
      if (aActive !== bActive) return bActive - aActive
      const pDiff = PRIORITY_WEIGHT[b.priority] - PRIORITY_WEIGHT[a.priority]
      if (pDiff !== 0) return pDiff
      return b.updatedAt.localeCompare(a.updatedAt)
    })
    return filtered.slice(0, options?.limit ?? 100)
  }

  async counts(): Promise<GoalCounts> {
    const all = await this.load()
    const active = all.filter((g) => g.status === 'active').length
    const achieved = all.filter((g) => g.status === 'achieved').length
    const blocked = all.filter((g) => g.status === 'blocked').length
    const paused = all.filter((g) => g.status === 'paused').length
    const archived = all.filter((g) => g.status === 'archived').length
    const avgProgressPct = all.length > 0 ? Math.round(all.reduce((sum, g) => sum + g.progressPct, 0) / all.length) : 0
    return {
      total: all.length,
      active,
      achieved,
      blocked,
      paused,
      archived,
      avgProgressPct,
    }
  }

  async get(id: string): Promise<GoalRecord | null> {
    const all = await this.load()
    return all.find((g) => g.id === id) ?? null
  }

  async create(input: {
    title: string
    objective: string
    priority?: GoalPriority
    tags?: string[]
    criteria?: Array<{
      title: string
      kind?: GoalCriterionKind
      target?: string | null
      expectedText?: string | null
    }>
    linkedTaskIds?: string[]
    linkedMemoryKeys?: string[]
    linkedSkillSlugs?: string[]
    nextAction?: string | null
    ownerAgent?: string
  }): Promise<GoalRecord> {
    const title = input.title.trim()
    const objective = input.objective.trim()
    if (!title) throw new Error('A goal title is required.')
    if (!objective) throw new Error('The goal description (objective) is required.')

    return withLock(this.lockDir, 'goals', async () => {
      const goals = await this.load()
      if (goals.length >= 200) {
        throw new Error('The limit of 200 stored goals is reached.')
      }
      const now = new Date().toISOString()
      const criteria: GoalCriterion[] = (input.criteria ?? []).slice(0, 30).map((c) => ({
        id: `crit_${randomBytes(4).toString('hex')}`,
        title: c.title.trim(),
        kind: c.kind && GOAL_CRITERION_KINDS.includes(c.kind) ? c.kind : 'manual',
        target: c.target?.trim() || null,
        expectedText: c.expectedText?.trim() || null,
        status: 'pending',
        evidence: null,
        checkedAt: null,
      }))
      const record: GoalRecord = {
        id: `goal_${randomBytes(5).toString('hex')}`,
        title,
        objective,
        status: 'active',
        priority: input.priority ?? 'medium',
        tags: uniqueStrings(input.tags, 20),
        criteria,
        progressPct: computeProgressPct(criteria, 'active'),
        linkedTaskIds: uniqueStrings(input.linkedTaskIds, 50),
        linkedMemoryKeys: uniqueStrings(input.linkedMemoryKeys, 50),
        linkedSkillSlugs: uniqueStrings(input.linkedSkillSlugs, 30),
        checkpoints: [
          {
            id: `chk_${randomBytes(4).toString('hex')}`,
            kind: 'progress',
            summary: `Goal defined (${criteria.length} verification criteria).`,
            nextStep: null,
            agent: input.ownerAgent?.trim() || 'agent',
            sessionId: null,
            createdAt: now,
          },
        ],
        nextAction: input.nextAction?.trim() || null,
        ownerAgent: input.ownerAgent?.trim() || 'agent',
        createdAt: now,
        updatedAt: now,
        achievedAt: null,
      }
      if (!record.nextAction) {
        record.nextAction = deriveNextAction(record)
      }
      goals.unshift(record)
      await this.persist(goals)
      return record
    })
  }

  async update(
    id: string,
    patch: {
      title?: string
      objective?: string
      status?: GoalStatus
      priority?: GoalPriority
      tags?: string[]
      nextAction?: string | null
      addCriteria?: Array<{
        title: string
        kind?: GoalCriterionKind
        target?: string | null
        expectedText?: string | null
      }>
      updateCriterion?: {
        criterionId: string
        status?: GoalCriterionStatus
        evidence?: string | null
        title?: string
      }
      linkTaskIds?: string[]
      linkMemoryKeys?: string[]
      linkSkillSlugs?: string[]
    },
  ): Promise<GoalRecord | null> {
    return withLock(this.lockDir, 'goals', async () => {
      const goals = await this.load()
      const target = goals.find((g) => g.id === id)
      if (!target) return null
      const now = new Date().toISOString()

      if (patch.title !== undefined && patch.title.trim()) target.title = patch.title.trim()
      if (patch.objective !== undefined && patch.objective.trim()) target.objective = patch.objective.trim()
      if (patch.status !== undefined) {
        target.status = patch.status
        if (patch.status === 'achieved' && !target.achievedAt) {
          target.achievedAt = now
        } else if (patch.status !== 'achieved') {
          target.achievedAt = null
        }
      }
      if (patch.priority !== undefined) target.priority = patch.priority
      if (patch.tags !== undefined) target.tags = uniqueStrings(patch.tags, 20)
      if (patch.nextAction !== undefined) target.nextAction = patch.nextAction?.trim() || null

      if (Array.isArray(patch.addCriteria) && patch.addCriteria.length > 0) {
        for (const c of patch.addCriteria) {
          if (target.criteria.length >= 30) break
          if (!c.title.trim()) continue
          target.criteria.push({
            id: `crit_${randomBytes(4).toString('hex')}`,
            title: c.title.trim(),
            kind: c.kind && GOAL_CRITERION_KINDS.includes(c.kind) ? c.kind : 'manual',
            target: c.target?.trim() || null,
            expectedText: c.expectedText?.trim() || null,
            status: 'pending',
            evidence: null,
            checkedAt: null,
          })
        }
      }

      if (patch.updateCriterion) {
        const crit = target.criteria.find((c) => c.id === patch.updateCriterion!.criterionId)
        if (!crit) {
          throw new Error(`No criterion "${patch.updateCriterion.criterionId}" in goal "${id}" found.`)
        }
        if (patch.updateCriterion.title !== undefined && patch.updateCriterion.title.trim()) {
          crit.title = patch.updateCriterion.title.trim()
        }
        if (patch.updateCriterion.status !== undefined) {
          crit.status = patch.updateCriterion.status
          crit.checkedAt = now
        }
        if (patch.updateCriterion.evidence !== undefined) {
          crit.evidence = patch.updateCriterion.evidence?.trim() || null
        }
      }

      if (patch.linkTaskIds) {
        target.linkedTaskIds = uniqueStrings([...target.linkedTaskIds, ...patch.linkTaskIds], 50)
      }
      if (patch.linkMemoryKeys) {
        target.linkedMemoryKeys = uniqueStrings([...target.linkedMemoryKeys, ...patch.linkMemoryKeys], 50)
      }
      if (patch.linkSkillSlugs) {
        target.linkedSkillSlugs = uniqueStrings([...target.linkedSkillSlugs, ...patch.linkSkillSlugs], 30)
      }

      target.progressPct = computeProgressPct(target.criteria, target.status)
      if (target.criteria.length > 0 && target.progressPct === 100 && target.status === 'active') {
        target.status = 'achieved'
        target.achievedAt = now
      }
      if (!patch.nextAction) {
        target.nextAction = deriveNextAction(target)
      }
      target.updatedAt = now
      await this.persist(goals)
      return target
    })
  }

  async logCheckpoint(
    id: string,
    input: {
      kind?: GoalCheckpointKind
      summary: string
      nextStep?: string | null
      agent?: string
      sessionId?: string | null
      status?: GoalStatus
      linkTaskIds?: string[]
      linkMemoryKeys?: string[]
      linkSkillSlugs?: string[]
    },
  ): Promise<GoalRecord | null> {
    const summary = input.summary.trim()
    if (!summary) throw new Error('The progress entry body (summary) is required.')
    return withLock(this.lockDir, 'goals', async () => {
      const goals = await this.load()
      const target = goals.find((g) => g.id === id)
      if (!target) return null
      const now = new Date().toISOString()

      const checkpoint: GoalCheckpoint = {
        id: `chk_${randomBytes(4).toString('hex')}`,
        kind: input.kind ?? 'progress',
        summary,
        nextStep: input.nextStep?.trim() || null,
        agent: input.agent?.trim() || 'agent',
        sessionId: input.sessionId?.trim() || null,
        createdAt: now,
      }
      target.checkpoints = [checkpoint, ...target.checkpoints].slice(0, 40)
      if (input.nextStep?.trim()) {
        target.nextAction = input.nextStep.trim()
      }
      if (input.status) {
        target.status = input.status
        if (input.status === 'achieved' && !target.achievedAt) target.achievedAt = now
      } else if (checkpoint.kind === 'blocker' && target.status === 'active') {
        target.status = 'blocked'
      }
      if (input.linkTaskIds) {
        target.linkedTaskIds = uniqueStrings([...target.linkedTaskIds, ...input.linkTaskIds], 50)
      }
      if (input.linkMemoryKeys) {
        target.linkedMemoryKeys = uniqueStrings([...target.linkedMemoryKeys, ...input.linkMemoryKeys], 50)
      }
      if (input.linkSkillSlugs) {
        target.linkedSkillSlugs = uniqueStrings([...target.linkedSkillSlugs, ...input.linkSkillSlugs], 30)
      }
      target.updatedAt = now
      await this.persist(goals)
      return target
    })
  }

  async verify(id: string, deps: GoalVerificationDeps, actor = 'verifier'): Promise<GoalVerificationResult> {
    const existing = await this.get(id)
    if (!existing) throw new Error(`No goal "${id}" found.`)

    const now = new Date().toISOString()
    const allTasks = await deps.tasks.list({ limit: 500 })
    const taskById = new Map(allTasks.map((t) => [t.id, t]))

    const evaluatedCriteria: GoalCriterion[] = []
    for (const c of existing.criteria) {
      if (c.kind === 'manual') {
        evaluatedCriteria.push({ ...c })
        continue
      }

      const target = c.target?.trim() || ''
      if (!target) {
        evaluatedCriteria.push({
          ...c,
          status: 'failed',
          evidence: 'No verification goal (target) defined.',
          checkedAt: now,
        })
        continue
      }

      if (c.kind === 'memory_key') {
        const mem = await deps.memory.get(target)
        if (!mem) {
          evaluatedCriteria.push({
            ...c,
            status: 'pending',
            evidence: `Memory key "${target}" does not exist yet.`,
            checkedAt: now,
          })
        } else if (c.expectedText && !mem.value.includes(c.expectedText)) {
          evaluatedCriteria.push({
            ...c,
            status: 'failed',
            evidence: `Memory key "${target}" exists (${mem.value.length} chars) but does not contain the required pattern "${c.expectedText.slice(0, 60)}".`,
            checkedAt: now,
          })
        } else {
          evaluatedCriteria.push({
            ...c,
            status: 'passed',
            evidence: `Memory key "${target}" verified (${mem.value.length} chars, updated ${mem.updatedAt}).`,
            checkedAt: now,
          })
        }
        continue
      }

      if (c.kind === 'file_exists') {
        try {
          const abs = await resolveInsideReal(deps.config.workspaceDir, target)
          const st = await stat(abs)
          if (!st.isFile()) {
            evaluatedCriteria.push({
              ...c,
              status: 'failed',
              evidence: `Path "${target}" is not a regular file.`,
              checkedAt: now,
            })
          } else if (c.expectedText) {
            const maxBytes = goalFileMaxBytes()
            if (st.size > maxBytes) {
              evaluatedCriteria.push({
                ...c,
                status: 'failed',
                evidence: `File "${target}" is too large for pattern matching (${st.size} B > limit ${maxBytes} B): not read; raise AGENT_ENV_GOAL_FILE_MAX_BYTES or shrink the file.`,
                checkedAt: now,
              })
              continue
            }
            let raw: string | null
            try {
              raw = await readTextFileCapped(abs, maxBytes, 'AGENT_ENV_GOAL_FILE_MAX_BYTES')
            } catch (error) {
              if (error instanceof FileTooLargeError) {
                evaluatedCriteria.push({
                  ...c,
                  status: 'failed',
                  evidence: `File "${target}" is too large for pattern matching (${error.size} B > limit ${error.maxBytes} B): not read; raise AGENT_ENV_GOAL_FILE_MAX_BYTES or shrink the file.`,
                  checkedAt: now,
                })
                continue
              }
              throw error
            }
            if (raw === null) {
              evaluatedCriteria.push({
                ...c,
                status: 'pending',
                evidence: `File "${target}" does not exist in the workspace yet.`,
                checkedAt: now,
              })
              continue
            }
            if (raw.includes(c.expectedText)) {
              evaluatedCriteria.push({
                ...c,
                status: 'passed',
                evidence: `File "${target}" exists (${st.size} B) and contains the required pattern.`,
                checkedAt: now,
              })
            } else {
              evaluatedCriteria.push({
                ...c,
                status: 'failed',
                evidence: `File "${target}" exists (${st.size} B) but the required pattern "${c.expectedText.slice(0, 60)}" is missing.`,
                checkedAt: now,
              })
            }
          } else {
            evaluatedCriteria.push({
              ...c,
              status: 'passed',
              evidence: `File "${target}" exists in the workspace (${st.size} B).`,
              checkedAt: now,
            })
          }
        } catch (error) {
          if (error instanceof PathError) {
            evaluatedCriteria.push({
              ...c,
              status: 'failed',
              evidence: `File "${target}" was refused: ${error.message}`,
              checkedAt: now,
            })
          } else {
            evaluatedCriteria.push({
              ...c,
              status: 'pending',
              evidence: `File "${target}" does not exist in the workspace yet.`,
              checkedAt: now,
            })
          }
        }
        continue
      }

      if (c.kind === 'skill_exists') {
        const sk = await deps.skills.read(target)
        if (!sk) {
          evaluatedCriteria.push({
            ...c,
            status: 'pending',
            evidence: `Skill "${target}" does not exist in SkillStore yet.`,
            checkedAt: now,
          })
        } else if (c.expectedText && !sk.instructions.includes(c.expectedText)) {
          evaluatedCriteria.push({
            ...c,
            status: 'failed',
            evidence: `Skill "${sk.slug}" exists but its instructions do not contain the pattern "${c.expectedText.slice(0, 60)}".`,
            checkedAt: now,
          })
        } else {
          evaluatedCriteria.push({
            ...c,
            status: 'passed',
            evidence: `Skill "${sk.slug}" verified (updated ${sk.updatedAt}).`,
            checkedAt: now,
          })
        }
        continue
      }

      if (c.kind === 'task_done') {
        const task = taskById.get(target)
        if (!task) {
          evaluatedCriteria.push({
            ...c,
            status: 'failed',
            evidence: `Task "${target}" was not found in TaskStore.`,
            checkedAt: now,
          })
        } else if (task.status === 'done') {
          evaluatedCriteria.push({
            ...c,
            status: 'passed',
            evidence: `Task "${task.title}" (${task.id}) has status done.`,
            checkedAt: now,
          })
        } else {
          evaluatedCriteria.push({
            ...c,
            status: 'pending',
            evidence: `Task "${task.title}" (${task.id}) currently has status "${task.status}".`,
            checkedAt: now,
          })
        }
        continue
      }

      if (c.kind === 'eval_passed') {
        const runs = await deps.evals.listResults({
          suiteId: target,
          limit: 1,
        })
        const latest = runs[0]
        if (!latest) {
          evaluatedCriteria.push({
            ...c,
            status: 'pending',
            evidence: `No runs of evaluation set "${target}".`,
            checkedAt: now,
          })
        } else if (latest.passed) {
          evaluatedCriteria.push({
            ...c,
            status: 'passed',
            evidence: `Evaluation suite "${latest.suiteName}" passed (${latest.passedAssertions}/${latest.totalAssertions} assertions).`,
            checkedAt: now,
          })
        } else {
          evaluatedCriteria.push({
            ...c,
            status: 'failed',
            evidence: `Latest run of evaluation suite "${latest.suiteName}" did not pass (${latest.passedAssertions}/${latest.totalAssertions}).`,
            checkedAt: now,
          })
        }
      }
    }

    const passedCount = evaluatedCriteria.filter((c) => c.status === 'passed').length
    const failedCount = evaluatedCriteria.filter((c) => c.status === 'failed').length
    const pendingCount = evaluatedCriteria.filter((c) => c.status === 'pending').length
    const totalCount = evaluatedCriteria.length
    const allPassed = totalCount > 0 && passedCount === totalCount

    let newlyAchieved = false
    const updatedGoal = await withLock(this.lockDir, 'goals', async () => {
      const goals = await this.load()
      const targetGoal = goals.find((g) => g.id === id)
      if (!targetGoal) throw new Error(`No goal "${id}" found.`)

      const prevProgress = targetGoal.progressPct
      targetGoal.criteria = evaluatedCriteria
      targetGoal.progressPct = computeProgressPct(evaluatedCriteria, targetGoal.status)

      if (allPassed && targetGoal.status !== 'achieved') {
        targetGoal.status = 'achieved'
        targetGoal.achievedAt = now
        newlyAchieved = true
      } else if (!allPassed && targetGoal.status === 'achieved') {
        targetGoal.status = 'active'
        targetGoal.achievedAt = null
      }

      const recommended = deriveNextAction(targetGoal)
      targetGoal.nextAction = recommended

      if (prevProgress !== targetGoal.progressPct || newlyAchieved) {
        targetGoal.checkpoints = [
          {
            id: `chk_${randomBytes(4).toString('hex')}`,
            kind: 'verification' as const,
            summary: newlyAchieved
              ? `GOAL MET: all ${passedCount}/${totalCount} criteria passed (100%).`
              : `Live verification: ${passedCount}/${totalCount} criteria passed (${targetGoal.progressPct}%).`,
            nextStep: recommended,
            agent: actor,
            sessionId: null,
            createdAt: now,
          },
          ...targetGoal.checkpoints,
        ].slice(0, 40)
      }

      targetGoal.updatedAt = now
      await this.persist(goals)
      return targetGoal
    })

    return {
      goal: updatedGoal,
      passedCount,
      failedCount,
      pendingCount,
      totalCount,
      progressPct: updatedGoal.progressPct,
      allPassed,
      newlyAchieved,
      recommendedNextAction: updatedGoal.nextAction,
    }
  }

  async buildResumeBrief(
    id: string,
    deps: GoalVerificationDeps,
    options?: { verifyFirst?: boolean; maxChars?: number; actor?: string },
  ): Promise<GoalResumeBrief> {
    const verifyFirst = options?.verifyFirst ?? true
    const maxChars = Math.min(Math.max(options?.maxChars ?? 6000, 1000), 24_000)

    let verification: GoalVerificationResult
    if (verifyFirst) {
      verification = await this.verify(id, deps, options?.actor ?? 'resume-brief')
    } else {
      const g = await this.get(id)
      if (!g) throw new Error(`No goal "${id}" found.`)
      const passedCount = g.criteria.filter((c) => c.status === 'passed').length
      const failedCount = g.criteria.filter((c) => c.status === 'failed').length
      const pendingCount = g.criteria.filter((c) => c.status === 'pending').length
      verification = {
        goal: g,
        passedCount,
        failedCount,
        pendingCount,
        totalCount: g.criteria.length,
        progressPct: g.progressPct,
        allPassed: g.criteria.length > 0 && passedCount === g.criteria.length,
        newlyAchieved: false,
        recommendedNextAction: g.nextAction ?? deriveNextAction(g),
      }
    }

    const goal = verification.goal
    const unmetCriteria = goal.criteria.filter((c) => c.status !== 'passed')
    const passedCriteria = goal.criteria.filter((c) => c.status === 'passed')

    const [allTasks, allSkills] = await Promise.all([deps.tasks.list({ limit: 300 }), deps.skills.list()])
    const taskSet = new Set(goal.linkedTaskIds)
    const linkedTasks = allTasks
      .filter((t) => taskSet.has(t.id))
      .map((t) => ({
        id: t.id,
        title: t.title,
        status: t.status,
        note: t.note.slice(0, 180),
      }))

    // Gather linked memories + automatic keyword matches
    const relevantMemories: Array<{
      key: string
      tags: string[]
      excerpt: string
      linked: boolean
    }> = []
    const seenMemKeys = new Set<string>()
    for (const key of goal.linkedMemoryKeys.slice(0, 8)) {
      const mem = await deps.memory.get(key)
      if (!mem) continue
      seenMemKeys.add(mem.key)
      relevantMemories.push({
        key: mem.key,
        tags: mem.tags,
        excerpt: mem.value.replace(/\s+/g, ' ').slice(0, 260),
        linked: true,
      })
    }

    const keywords = [goal.title, ...goal.tags]
      .join(' ')
      .split(/\s+/)
      .map((w) => w.replace(/[^a-zA-Z0-9ąćęłńóśźżĄĆĘŁŃÓŚŹŻ_-]/g, '').trim())
      .filter((w) => w.length >= 3)
    const queryTerm = keywords.slice(0, 4).join(' ')
    if (queryTerm) {
      const searchRes = await deps.memory.search({
        query: queryTerm,
        limit: 6,
        offset: 0,
      })
      for (const hit of searchRes.hits) {
        if (seenMemKeys.has(hit.key)) continue
        seenMemKeys.add(hit.key)
        relevantMemories.push({
          key: hit.key,
          tags: hit.tags,
          excerpt: hit.excerpt.replace(/\s+/g, ' ').slice(0, 220),
          linked: false,
        })
      }
    }

    // Gather linked skills + keyword-matched skills
    const linkedSkillSet = new Set(goal.linkedSkillSlugs)
    const lowerKeywords = keywords.map((k) => k.toLowerCase())
    const relevantSkills = allSkills
      .filter((s) => {
        if (linkedSkillSet.has(s.slug)) return true
        if (lowerKeywords.length === 0) return false
        const hay = `${s.slug} ${s.name} ${s.description}`.toLowerCase()
        return lowerKeywords.some((k) => hay.includes(k))
      })
      .slice(0, 6)
      .map((s) => ({
        slug: s.slug,
        name: s.name,
        description: s.description.slice(0, 180),
        linked: linkedSkillSet.has(s.slug),
      }))

    const recentCheckpoints = goal.checkpoints.slice(0, 6)

    const lines: string[] = [
      `# Goal Execution Brief: ${goal.title} (${goal.id})`,
      `Status: ${goal.status.toUpperCase()} · Priority: ${goal.priority} · Progress: ${goal.progressPct}% (${verification.passedCount}/${verification.totalCount} criteria passed)`,
      `Objective: ${goal.objective}`,
      `Recommended next action: ${verification.recommendedNextAction ?? 'None'}`,
      '',
      '## Unmet Criteria (Action Required)',
      ...(unmetCriteria.length > 0
        ? unmetCriteria.map(
            (c) =>
              `- [${c.status.toUpperCase()}] (${c.kind}${c.target ? `: ${c.target}` : ''}) **${c.title}** - ${c.evidence ?? 'pending completion'}`,
          )
        : ['- No unmet criteria: the goal is ready!']),
      '',
      '## Passed Criteria',
      ...(passedCriteria.length > 0
        ? passedCriteria.map((c) => `- [PASSED] **${c.title}** — ${c.evidence ?? 'verified'}`)
        : ['- No criteria are met yet.']),
    ]

    if (linkedTasks.length > 0) {
      lines.push('', '## Linked Tasks', ...linkedTasks.map((t) => `- [${t.status}] ${t.id}: ${t.title}`))
    }
    if (relevantMemories.length > 0) {
      lines.push(
        '',
        '## Relevant Memory Context',
        ...relevantMemories.map((m) => `- **${m.key}**${m.linked ? ' [linked]' : ''}: ${m.excerpt}`),
      )
    }
    if (relevantSkills.length > 0) {
      lines.push(
        '',
        '## Relevant Skills',
        ...relevantSkills.map((s) => `- **${s.slug}**${s.linked ? ' [linked]' : ''}: ${s.description}`),
      )
    }
    if (recentCheckpoints.length > 0) {
      lines.push(
        '',
        '## Recent Checkpoints & Decisions',
        ...recentCheckpoints.map((ch) => `- [${ch.kind}] (${ch.agent}, ${ch.createdAt}): ${ch.summary}`),
      )
    }
    lines.push(
      '',
      '## Goal Execution Loop',
      '1. Complete the first unmet criterion above.',
      '2. After every change record the decisions and artifacts with `goal_log_progress`.',
      '3. Call `goal_verify` to deterministically confirm progress and goal completion.',
    )

    const renderedMarkdown = lines.join('\n').slice(0, maxChars)

    return {
      goal: {
        id: goal.id,
        title: goal.title,
        objective: goal.objective,
        status: goal.status,
        priority: goal.priority,
        progressPct: goal.progressPct,
        tags: goal.tags,
        nextAction: goal.nextAction,
        updatedAt: goal.updatedAt,
        achievedAt: goal.achievedAt,
      },
      verification: {
        passedCount: verification.passedCount,
        failedCount: verification.failedCount,
        pendingCount: verification.pendingCount,
        totalCount: verification.totalCount,
        allPassed: verification.allPassed,
        recommendedNextAction: verification.recommendedNextAction,
      },
      unmetCriteria,
      passedCriteria,
      linkedTasks,
      relevantMemories,
      relevantSkills,
      recentCheckpoints,
      renderedMarkdown,
    }
  }

  async remove(id: string): Promise<boolean> {
    return withLock(this.lockDir, 'goals', async () => {
      const goals = await this.load()
      const next = goals.filter((g) => g.id !== id)
      if (next.length === goals.length) return false
      await this.persist(next)
      return true
    })
  }
}
