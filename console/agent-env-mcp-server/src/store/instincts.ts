/**
 * ECC rollout point 4: opt-in, project-scoped instincts.
 *
 * An instinct is a small structured lesson from earlier work. Nothing is saved
 * or injected on a default install: the operator enables the feature with
 * AGENT_ENV_INSTINCTS_ENABLED=1, and the user explicitly opts a project in.
 * Promotion is arithmetic, never an opinion: at least five successful runs and
 * a two-sided 95% Wilson lower bound above 0.5, using the same Wilson helper as
 * the skill promotion gate. Below that threshold an instinct stays a candidate.
 *
 * Rows are isolated by owner and project. Deletes rewrite the file without the
 * row. Limits per project and per owner evict the weakest, then oldest, rows.
 * Saving makes no network or model call.
 */
import { randomBytes } from 'node:crypto'
import { existsSync } from 'node:fs'
import { mkdir, readFile, rm } from 'node:fs/promises'
import { dirname, join } from 'node:path'

import { ensureDir, writeFileAtomic } from '../lib/fsx.js'
import { withLock } from '../lib/lock.js'
import { redactPersonalData, redactText } from '../lib/redact.js'
import { sanitizeUntrustedText } from '../lib/untrusted.js'
import { wilsonLowerBound } from './promotions.js'

export const INSTINCT_SOURCES = ['session', 'eval', 'manual'] as const
export type InstinctSource = (typeof INSTINCT_SOURCES)[number]

export const INSTINCT_STATUSES = ['candidate', 'promoted'] as const
export type InstinctStatus = (typeof INSTINCT_STATUSES)[number]

export const INSTINCT_TRIGGER_MAX = 200
export const INSTINCT_ACTION_MAX = 500
export const INSTINCT_PROJECT_MAX = 64
export const INSTINCT_PROJECT_PATTERN = /^[A-Za-z0-9][A-Za-z0-9._-]{0,63}$/
export const INSTINCT_ID_PATTERN = /^inst_[a-f0-9]{16}$/

/** Promotion gate: at least five successful runs and a Wilson lower bound > 0.5. */
export const INSTINCT_MIN_SUCCESSES = 5
export const INSTINCT_MIN_LOWER_BOUND = 0.5
export const INSTINCT_MAX_EVIDENCE = 1_000_000

/** Memory limits. Per project, and across all projects of one owner. */
export const INSTINCT_MAX_PER_PROJECT = 20
export const INSTINCT_MAX_GLOBAL = 100
/** Maximum active instincts injected into one context pack. */
export const INSTINCT_PROMPT_MAX = 5

export interface InstinctEvidence {
  successes: number
  failures: number
}

export interface InstinctRecord {
  id: string
  projectId: string
  trigger: string
  action: string
  confidence: number
  evidence: InstinctEvidence
  createdAt: string
  updatedAt: string
  source: InstinctSource
  status: InstinctStatus
}

export interface StoredInstinct extends InstinctRecord {
  ownerId: string
}

export interface InstinctPromotion {
  eligible: boolean
  status: InstinctStatus
  successes: number
  failures: number
  runs: number
  lowerBound: number
  minSuccesses: number
  minLowerBound: number
  checks: Array<{ name: string; ok: boolean; detail: string }>
  reasons: string[]
}

export interface InstinctLimits {
  maxPerProject: number
  maxGlobal: number
  perProject: number
  global: number
}

export interface InstinctStoreOptions {
  /** Master switch from AGENT_ENV_INSTINCTS_ENABLED. Direct store defaults to on; the runtime passes config. */
  enabled?: boolean
  /** All agents (tokens) of one instance share one pool of lessons. Direct store defaults to off (per owner); the runtime passes config.instinctsShared. */
  sharedAcrossAgents?: boolean
  maxPerProject?: number
  maxGlobal?: number
  now?: () => Date
}

interface ProjectOptIn {
  ownerId: string
  projectId: string
  enabled: boolean
  updatedAt: string
}

interface InstinctFile {
  version: 1
  projects: ProjectOptIn[]
  instincts: StoredInstinct[]
}

function emptyFile(): InstinctFile {
  return { version: 1, projects: [], instincts: [] }
}

function validEvidence(value: unknown): value is InstinctEvidence {
  if (!value || typeof value !== 'object') return false
  const item = value as Record<string, unknown>
  return (
    Number.isInteger(item.successes) &&
    Number.isInteger(item.failures) &&
    (item.successes as number) >= 0 &&
    (item.failures as number) >= 0 &&
    (item.successes as number) <= INSTINCT_MAX_EVIDENCE &&
    (item.failures as number) <= INSTINCT_MAX_EVIDENCE
  )
}

function validStored(value: unknown): value is StoredInstinct {
  if (!value || typeof value !== 'object') return false
  const item = value as Record<string, unknown>
  return (
    typeof item.ownerId === 'string' &&
    typeof item.id === 'string' &&
    INSTINCT_ID_PATTERN.test(item.id) &&
    typeof item.projectId === 'string' &&
    INSTINCT_PROJECT_PATTERN.test(item.projectId) &&
    typeof item.trigger === 'string' &&
    item.trigger.length > 0 &&
    item.trigger.length <= INSTINCT_TRIGGER_MAX &&
    typeof item.action === 'string' &&
    item.action.length > 0 &&
    item.action.length <= INSTINCT_ACTION_MAX &&
    typeof item.confidence === 'number' &&
    item.confidence >= 0 &&
    item.confidence <= 1 &&
    validEvidence(item.evidence) &&
    typeof item.createdAt === 'string' &&
    typeof item.updatedAt === 'string' &&
    (INSTINCT_SOURCES as readonly string[]).includes(String(item.source)) &&
    (INSTINCT_STATUSES as readonly string[]).includes(String(item.status))
  )
}

function parseFile(raw: string): InstinctFile {
  const parsed = JSON.parse(raw) as unknown
  if (!parsed || typeof parsed !== 'object') throw new Error('Cannot verify instincts store.')
  const obj = parsed as Record<string, unknown>
  if (obj.version !== 1 || !Array.isArray(obj.projects) || !Array.isArray(obj.instincts)) {
    throw new Error('Cannot verify instincts store.')
  }
  const projects = obj.projects.filter((entry): entry is ProjectOptIn => {
    if (!entry || typeof entry !== 'object') return false
    const row = entry as Record<string, unknown>
    return (
      typeof row.ownerId === 'string' &&
      typeof row.projectId === 'string' &&
      INSTINCT_PROJECT_PATTERN.test(row.projectId) &&
      typeof row.enabled === 'boolean' &&
      typeof row.updatedAt === 'string'
    )
  })
  const instincts = obj.instincts.filter(validStored)
  return { version: 1, projects, instincts }
}

export function publicInstinct(record: StoredInstinct): InstinctRecord {
  return {
    id: record.id,
    projectId: record.projectId,
    trigger: record.trigger,
    action: record.action,
    confidence: record.confidence,
    evidence: { successes: record.evidence.successes, failures: record.evidence.failures },
    createdAt: record.createdAt,
    updatedAt: record.updatedAt,
    source: record.source,
    status: record.status,
  }
}

export function instinctProjectKey(ownerId: string, projectId: string): string {
  return `${ownerId}\u0000${projectId}`
}

/**
 * Deterministic promotion from evidence only. `confidence` is the two-sided
 * 95% Wilson lower bound of successful runs, the same value `skill_reliability`
 * and the R482 harness summarise as the reliability lower bound.
 */
export function evaluateInstinctPromotion(evidence: InstinctEvidence): InstinctPromotion {
  const successes = Math.max(0, Math.trunc(evidence.successes))
  const failures = Math.max(0, Math.trunc(evidence.failures))
  const runs = successes + failures
  const lowerBound = wilsonLowerBound(successes, runs) ?? 0
  const enoughSuccesses = successes >= INSTINCT_MIN_SUCCESSES
  const boundAbove = lowerBound > INSTINCT_MIN_LOWER_BOUND
  const checks = [
    {
      name: 'min_successes',
      ok: enoughSuccesses,
      detail: `${successes} successful run(s); ${INSTINCT_MIN_SUCCESSES} required`,
    },
    {
      name: 'wilson_lower_bound',
      ok: boundAbove,
      detail: `lower bound ${lowerBound.toFixed(4)}; must be greater than ${INSTINCT_MIN_LOWER_BOUND}`,
    },
  ]
  const reasons: string[] = []
  if (!enoughSuccesses) {
    reasons.push(`insufficient_successes: ${successes} of ${INSTINCT_MIN_SUCCESSES} required`)
  }
  if (!boundAbove) {
    reasons.push(`low_confidence: Wilson lower bound ${lowerBound.toFixed(4)} is not above ${INSTINCT_MIN_LOWER_BOUND}`)
  }
  const eligible = enoughSuccesses && boundAbove
  return {
    eligible,
    status: eligible ? 'promoted' : 'candidate',
    successes,
    failures,
    runs,
    lowerBound,
    minSuccesses: INSTINCT_MIN_SUCCESSES,
    minLowerBound: INSTINCT_MIN_LOWER_BOUND,
    checks,
    reasons,
  }
}

export interface InstinctSaveInput {
  id?: string
  projectId: string
  trigger: string
  action: string
  source?: InstinctSource
  evidence?: InstinctEvidence
}

export interface InstinctSaveResult {
  instinct: InstinctRecord
  promotion: InstinctPromotion
  limits: InstinctLimits
  evicted: string[]
}

export interface InstinctReviewResult {
  enabled: boolean
  projectEnabled: boolean
  limits: InstinctLimits
  instincts: InstinctRecord[]
  candidates: string[]
  promoted: string[]
  review: InstinctPromotion & { id: string | null }
}

/** Internal owner key used when agents of one instance share their lessons. */
export const SHARED_OWNER_KEY = 'shared'

function defaultOwner(ownerId: string | null | undefined): string {
  return ownerId && ownerId.trim() ? ownerId : 'local'
}

function clippedRedacted(value: string, max: number, extraSecrets: string[]): string {
  const safe = sanitizeUntrustedText(redactPersonalData(redactText(value, extraSecrets), extraSecrets))
    .replace(/\s+/g, ' ')
    .trim()
  return safe.slice(0, max)
}

export class InstinctStore {
  private file: InstinctFile = emptyFile()
  private readonly lockDir: string
  private readonly masterEnabled: boolean
  private readonly sharedAcrossAgentsFlag: boolean
  private readonly maxPerProject: number
  private readonly maxGlobal: number
  private readonly now: () => Date

  constructor(
    private readonly filePath: string,
    options: InstinctStoreOptions = {},
  ) {
    this.lockDir = join(dirname(filePath), '.locks')
    this.masterEnabled = options.enabled !== false
    this.sharedAcrossAgentsFlag = options.sharedAcrossAgents === true
    this.maxPerProject = Math.max(1, options.maxPerProject ?? INSTINCT_MAX_PER_PROJECT)
    this.maxGlobal = Math.max(1, options.maxGlobal ?? INSTINCT_MAX_GLOBAL)
    this.now = options.now ?? (() => new Date())
  }

  async init(): Promise<void> {
    await ensureDir(dirname(this.filePath))
    await mkdir(this.lockDir, { recursive: true })
    this.file = await this.readFile()
  }

  private async readFile(): Promise<InstinctFile> {
    if (!existsSync(this.filePath)) return emptyFile()
    const raw = await readFile(this.filePath, 'utf8')
    return parseFile(raw)
  }

  private async withWriter<T>(operation: () => Promise<T>): Promise<T> {
    await ensureDir(dirname(this.filePath))
    return withLock(this.lockDir, 'instincts-write', async () => {
      this.file = await this.readFile()
      return operation()
    })
  }

  private async persist(next: InstinctFile): Promise<void> {
    const enabledProjects = next.projects.filter((entry) => entry.enabled)
    if (next.instincts.length === 0 && enabledProjects.length === 0) {
      await rm(this.filePath, { force: true })
      this.file = next
      return
    }
    await writeFileAtomic(this.filePath, JSON.stringify({ ...next, projects: enabledProjects }, null, 2))
    this.file = next
  }

  get enabled(): boolean {
    return this.masterEnabled
  }

  get sharedAcrossAgents(): boolean {
    return this.sharedAcrossAgentsFlag
  }

  private ownerKey(ownerId: string | null | undefined): string {
    // Shared mode: every agent token of the instance reads and writes one pool.
    return this.sharedAcrossAgentsFlag ? SHARED_OWNER_KEY : defaultOwner(ownerId)
  }

  isProjectEnabled(ownerId: string | null | undefined, projectId: string): boolean {
    const owner = this.ownerKey(ownerId)
    return this.file.projects.some(
      (entry) => entry.ownerId === owner && entry.projectId === projectId && entry.enabled,
    )
  }

  async setProjectEnabled(
    ownerId: string | null | undefined,
    projectId: string,
    enabled: boolean,
  ): Promise<{ projectId: string; enabled: boolean }> {
    if (!INSTINCT_PROJECT_PATTERN.test(projectId)) throw new Error('Invalid project id.')
    if (!this.masterEnabled) {
      throw new Error('Instincts are disabled. Set AGENT_ENV_INSTINCTS_ENABLED=1 first.')
    }
    const owner = this.ownerKey(ownerId)
    return this.withWriter(async () => {
      const now = this.now().toISOString()
      const next: InstinctFile = {
        ...this.file,
        projects: this.file.projects.filter((entry) => !(entry.ownerId === owner && entry.projectId === projectId)),
      }
      next.projects.push({ ownerId: owner, projectId, enabled, updatedAt: now })
      await this.persist(next)
      return { projectId, enabled }
    })
  }

  private limitsFor(owner: string, projectId: string): InstinctLimits {
    const own = this.file.instincts.filter((item) => item.ownerId === owner)
    return {
      maxPerProject: this.maxPerProject,
      maxGlobal: this.maxGlobal,
      perProject: own.filter((item) => item.projectId === projectId).length,
      global: own.length,
    }
  }

  list(ownerId: string | null | undefined, projectId: string, maxGlobal = 100): InstinctRecord[] {
    const owner = this.ownerKey(ownerId)
    if (!INSTINCT_PROJECT_PATTERN.test(projectId)) return []
    return this.file.instincts
      .filter((item) => item.ownerId === owner && item.projectId === projectId)
      .sort((a, b) => b.updatedAt.localeCompare(a.updatedAt) || a.id.localeCompare(b.id))
      .slice(0, maxGlobal)
      .map(publicInstinct)
  }

  listAll(ownerId: string | null | undefined): InstinctRecord[] {
    const owner = this.ownerKey(ownerId)
    return this.file.instincts
      .filter((item) => item.ownerId === owner)
      .sort((a, b) => b.updatedAt.localeCompare(a.updatedAt) || a.id.localeCompare(b.id))
      .slice(0, this.maxGlobal)
      .map(publicInstinct)
  }

  /** Active, promoted instincts for prompt/context injection. Empty unless both switches are on. */
  activeForPrompt(ownerId: string | null | undefined, projectId: string): InstinctRecord[] {
    if (!this.masterEnabled || !this.isProjectEnabled(ownerId, projectId)) return []
    return this.list(ownerId, projectId)
      .filter((item) => item.status === 'promoted')
      .sort((a, b) => b.confidence - a.confidence || b.updatedAt.localeCompare(a.updatedAt))
      .slice(0, INSTINCT_PROMPT_MAX)
  }

  promptBlock(ownerId: string | null | undefined, projectId: string): string | null {
    const active = this.activeForPrompt(ownerId, projectId)
    if (active.length === 0) return null
    return active
      .map(
        (item) =>
          `[${item.id}] when ${item.trigger} -> ${item.action} (confidence ${item.confidence.toFixed(3)}, successes ${item.evidence.successes}, failures ${item.evidence.failures})`,
      )
      .join('\n')
  }

  private evictionCandidates(rows: StoredInstinct[], owner: string, keepId: string): StoredInstinct[] {
    return rows
      .filter((item) => item.ownerId === owner && item.id !== keepId)
      .sort((a, b) => {
        // Keep promoted rows longer than candidates; then weakest bound; then oldest.
        const rankA = a.status === 'promoted' ? 1 : 0
        const rankB = b.status === 'promoted' ? 1 : 0
        if (rankA !== rankB) return rankA - rankB
        if (a.confidence !== b.confidence) return a.confidence - b.confidence
        return a.updatedAt.localeCompare(b.updatedAt) || a.createdAt.localeCompare(b.createdAt) || a.id.localeCompare(b.id)
      })
  }

  async save(
    ownerId: string | null | undefined,
    input: InstinctSaveInput,
    extraSecrets: string[] = [],
  ): Promise<InstinctSaveResult> {
    if (!this.masterEnabled) {
      throw new Error('Instincts are disabled. Set AGENT_ENV_INSTINCTS_ENABLED=1 and opt the project in.')
    }
    const owner = this.ownerKey(ownerId)
    if (!INSTINCT_PROJECT_PATTERN.test(input.projectId)) throw new Error('Invalid project id.')
    if (typeof input.trigger !== 'string' || input.trigger.trim().length === 0) throw new Error('Trigger is required.')
    if (input.trigger.length > INSTINCT_TRIGGER_MAX) {
      throw new Error(`Trigger must be at most ${INSTINCT_TRIGGER_MAX} characters.`)
    }
    if (typeof input.action !== 'string' || input.action.trim().length === 0) throw new Error('Action is required.')
    if (input.action.length > INSTINCT_ACTION_MAX) {
      throw new Error(`Action must be at most ${INSTINCT_ACTION_MAX} characters.`)
    }
    if (input.source !== undefined && !(INSTINCT_SOURCES as readonly string[]).includes(input.source)) {
      throw new Error('Invalid instinct source.')
    }
    if (input.evidence !== undefined && !validEvidence(input.evidence)) {
      throw new Error('Invalid instinct evidence.')
    }
    if (input.id !== undefined && !INSTINCT_ID_PATTERN.test(input.id)) throw new Error('Invalid instinct id.')

    return this.withWriter(async () => {
      if (!this.isProjectEnabled(owner, input.projectId)) {
        throw new Error('Project opt-in is off. Enable the project with explicit user consent first.')
      }
      const now = this.now().toISOString()
      const existing = input.id
        ? this.file.instincts.find(
            (item) => item.id === input.id && item.ownerId === owner && item.projectId === input.projectId,
          )
        : undefined
      if (input.id && !existing) throw new Error('Instinct not found for this owner and project.')

      const trigger = clippedRedacted(input.trigger, INSTINCT_TRIGGER_MAX, extraSecrets)
      const action = clippedRedacted(input.action, INSTINCT_ACTION_MAX, extraSecrets)
      if (!trigger) throw new Error('Trigger is empty after redaction.')
      if (!action) throw new Error('Action is empty after redaction.')

      const evidence: InstinctEvidence = input.evidence
        ? { successes: Math.trunc(input.evidence.successes), failures: Math.trunc(input.evidence.failures) }
        : existing
          ? { ...existing.evidence }
          : { successes: 0, failures: 0 }
      const promotion = evaluateInstinctPromotion(evidence)
      const record: StoredInstinct = {
        ownerId: owner,
        id: existing?.id ?? `inst_${randomBytes(8).toString('hex')}`,
        projectId: input.projectId,
        trigger,
        action,
        confidence: promotion.lowerBound,
        evidence,
        createdAt: existing?.createdAt ?? now,
        updatedAt: now,
        source: input.source ?? existing?.source ?? 'manual',
        status: promotion.status,
      }

      let rows = this.file.instincts.filter((item) => item.id !== record.id)
      rows.push(record)
      const evicted: string[] = []

      // Per-project cap (for this owner and project).
      const sameProject = rows
        .filter((item) => item.ownerId === owner && item.projectId === input.projectId)
        .sort((a, b) => b.updatedAt.localeCompare(a.updatedAt) || a.id.localeCompare(b.id))
      let projectCount = sameProject.length
      while (projectCount > this.maxPerProject) {
        const victim = this.evictionCandidates(sameProject, owner, record.id)[0]
        if (!victim) break
        rows = rows.filter((item) => item.id !== victim.id)
        evicted.push(victim.id)
        projectCount -= 1
        const index = sameProject.findIndex((item) => item.id === victim.id)
        if (index >= 0) sameProject.splice(index, 1)
      }

      // Global cap across all projects of this owner.
      while (rows.filter((item) => item.ownerId === owner).length > this.maxGlobal) {
        const victim = this.evictionCandidates(rows, owner, record.id)[0]
        if (!victim) break
        rows = rows.filter((item) => item.id !== victim.id)
        evicted.push(victim.id)
      }

      const next: InstinctFile = { ...this.file, instincts: rows }
      await this.persist(next)
      return {
        instinct: publicInstinct(record),
        promotion,
        limits: this.limitsFor(owner, input.projectId),
        evicted,
      }
    })
  }

  review(ownerId: string | null | undefined, projectId: string, id?: string): InstinctReviewResult {
    const owner = this.ownerKey(ownerId)
    if (!INSTINCT_PROJECT_PATTERN.test(projectId)) throw new Error('Invalid project id.')
    const projectEnabled = this.masterEnabled && this.isProjectEnabled(owner, projectId)
    const instincts = this.list(owner, projectId)
    let target: StoredInstinct | undefined
    if (id !== undefined) {
      if (!INSTINCT_ID_PATTERN.test(id)) throw new Error('Invalid instinct id.')
      target = this.file.instincts.find(
        (item) => item.id === id && item.ownerId === owner && item.projectId === projectId,
      )
      if (!target) throw new Error('Instinct not found for this owner and project.')
    }
    const promotion = target
      ? evaluateInstinctPromotion(target.evidence)
      : evaluateInstinctPromotion({ successes: 0, failures: 0 })
    return {
      enabled: this.masterEnabled,
      projectEnabled,
      limits: this.limitsFor(owner, projectId),
      instincts,
      candidates: instincts.filter((item) => item.status === 'candidate').map((item) => item.id),
      promoted: instincts.filter((item) => item.status === 'promoted').map((item) => item.id),
      review: { ...promotion, id: id ?? null },
    }
  }

  async delete(ownerId: string | null | undefined, projectId: string, id: string): Promise<boolean> {
    const owner = this.ownerKey(ownerId)
    if (!INSTINCT_PROJECT_PATTERN.test(projectId) || !INSTINCT_ID_PATTERN.test(id)) return false
    return this.withWriter(async () => {
      const before = this.file.instincts.length
      const rows = this.file.instincts.filter(
        (item) => !(item.id === id && item.ownerId === owner && item.projectId === projectId),
      )
      if (rows.length === before) return false
      await this.persist({ ...this.file, instincts: rows })
      return true
    })
  }
}
