import { createHash, createHmac, randomBytes, timingSafeEqual } from 'node:crypto'
import { hostname } from 'node:os'
import { dirname, join } from 'node:path'

import { ensureDir, readTextFile, writeFileAtomic } from '../lib/fsx.js'
import { withLock } from '../lib/lock.js'
import { redactText } from '../lib/redact.js'

export type AutomationActionType = 'agent_run' | 'mcp_tool'

export interface CronJobRecord {
  id: string
  name: string
  intervalMinutes: number
  cronExpr: string | null
  actionType: AutomationActionType
  prompt: string | null
  toolName: string | null
  toolArgs: Record<string, unknown>
  allowedToolGroups: string[]
  enabled: boolean
  lastRunAt: string | null
  nextRunAt: string | null
  lastStatus: 'idle' | 'running' | 'ok' | 'error'
  lastOutput: string | null
  runCount: number
  author: string
  createdAt: string
  updatedAt: string
}

export interface WebhookRecord {
  id: string
  slug: string
  name: string
  actionType: AutomationActionType
  promptTemplate: string | null
  toolName: string | null
  toolArgs: Record<string, unknown>
  allowedToolGroups: string[]
  secretHash: string
  secretPrefix: string
  enabled: boolean
  triggerCount: number
  lastTriggeredAt: string | null
  lastStatus: 'idle' | 'ok' | 'error'
  lastError: string | null
  author: string
  createdAt: string
  updatedAt: string
}

export interface AutomationExecutionRecord {
  id: string
  sourceType: 'cron' | 'webhook'
  sourceId: string
  sourceName: string
  actionType: AutomationActionType
  status: 'ok' | 'error'
  runId: string | null
  summary: string
  durationMs: number
  createdAt: string
}

interface CronClaim {
  ownerPid: number
  ownerHost: string
  ownerInstance: string
  claimId: string
}

interface AutomationsFile {
  claims: Record<string, CronClaim>
  version: 1
  cronJobs: CronJobRecord[]
  webhooks: WebhookRecord[]
  executions: AutomationExecutionRecord[]
}

const cronHost = createHash('sha256').update(hostname()).digest('hex').slice(0, 16)
const cronInstance = randomBytes(12).toString('hex')

function hasLiveOwner(job: CronClaim | undefined): boolean {
  if (!job) return false
  // A local PID check cannot establish liveness on a different host.
  if (job.ownerHost && job.ownerHost !== cronHost) return true
  if (!job.ownerPid) return false
  if (job.ownerPid === process.pid) return job.ownerInstance === cronInstance
  try {
    process.kill(job.ownerPid, 0)
    return true
  } catch (error) {
    return (error as NodeJS.ErrnoException).code !== 'ESRCH'
  }
}

function isDue(job: CronJobRecord, now: number): boolean {
  return job.enabled && job.lastStatus !== 'running' && !!job.nextRunAt && Date.parse(job.nextRunAt) <= now
}

const SLUG_RE = /^[a-z0-9][a-z0-9_-]{1,48}$/

function sha256Hex(value: string): string {
  return createHash('sha256').update(value).digest('hex')
}

function constantTimeHexMatch(a: string, b: string): boolean {
  const bufA = Buffer.from(a, 'utf8')
  const bufB = Buffer.from(b, 'utf8')
  if (bufA.length !== bufB.length) return false
  return timingSafeEqual(bufA, bufB)
}

function parseCronField(field: string, min: number, max: number): Set<number> {
  const values = new Set<number>()
  for (const part of field.split(',')) {
    const match = /^(?:\*|(\d+)(?:-(\d+))?)(?:\/(\d+))?$/.exec(part)
    if (!match) throw new Error(`Invalid cron expression field: "${field}".`)
    const start = match[1] === undefined ? min : Number(match[1])
    const end = match[2] !== undefined ? Number(match[2]) : match[3] || part === '*' ? max : start
    const step = Number(match[3] ?? 1)
    if (start < min || end > max || start > end || !Number.isSafeInteger(step) || step < 1) {
      throw new Error(`Invalid cron range or step: "${field}".`)
    }
    for (let value = start; value <= end; value += step) values.add(value)
  }
  return values
}

function parseCron(expr: string) {
  const parts = expr.trim().split(/\s+/)
  if (parts.length !== 5) throw new Error('A cron expression must have 5 fields: minute hour day-of-month month day-of-week (for example "*/15 * * * *").')
  const minutes = parseCronField(parts[0]!, 0, 59)
  const hours = parseCronField(parts[1]!, 0, 23)
  const days = parseCronField(parts[2]!, 1, 31)
  const months = parseCronField(parts[3]!, 1, 12)
  const weekdays = parseCronField(parts[4]!, 0, 7)
  if (weekdays.has(7)) weekdays.add(0)
  // Use a leap year so 29 February remains a valid schedule.
  if (![...months].some((month) => new Date(2000, month, 0).getDate() >= Math.min(...days))) {
    throw new Error('The cron expression does not match any calendar date.')
  }
  return {
    expression: parts.join(' '),
    matchesDay: (date: Date) => months.has(date.getMonth() + 1) && days.has(date.getDate()) && weekdays.has(date.getDay()),
    matchesTime: (date: Date) => hours.has(date.getHours()) && minutes.has(date.getMinutes()),
  }
}

export function validateCronExpression(expr: string): string {
  return parseCron(expr).expression
}

export function matchesCronExpression(expr: string, date: Date): boolean {
  try {
    const cron = parseCron(expr)
    return cron.matchesDay(date) && cron.matchesTime(date)
  } catch {
    return false
  }
}

export function computeNextRunIso(job: { intervalMinutes: number; cronExpr: string | null; enabled: boolean }, fromMs = Date.now()): string | null {
  if (!job.enabled) return null
  if (job.cronExpr) {
    let cron: ReturnType<typeof parseCron>
    try {
      cron = parseCron(job.cronExpr)
    } catch {
      // Older versions accepted malformed expressions. Never run these on an interval.
      return null
    }
    const candidate = new Date(Math.floor(fromMs / 60_000) * 60_000 + 60_000)
    // The Gregorian calendar repeats every 400 years. Skip nonmatching local dates
    // and advance by elapsed minutes on matching dates to include repeated DST hours.
    const endYear = candidate.getFullYear() + 400
    while (candidate.getFullYear() <= endYear) {
      if (!cron.matchesDay(candidate)) {
        candidate.setHours(24, 0, 0, 0)
        continue
      }
      if (cron.matchesTime(candidate)) return candidate.toISOString()
      candidate.setTime(candidate.getTime() + 60_000)
    }
    return null
  }
  const mins = Math.max(1, Math.min(job.intervalMinutes || 60, 10_080))
  return new Date(fromMs + mins * 60_000).toISOString()
}

export class AutomationStore {
  constructor(private readonly filePath: string) {}

  private get lockDir(): string {
    return join(dirname(this.filePath), '.locks')
  }

  async init(): Promise<void> {
    await ensureDir(dirname(this.filePath))
  }

  private async load(): Promise<AutomationsFile> {
    const raw = await readTextFile(this.filePath)
    if (raw === null) return { version: 1, cronJobs: [], webhooks: [], executions: [], claims: {} }
    try {
      const parsed = JSON.parse(raw) as Partial<AutomationsFile> | null
      if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed) ||
          (parsed.version !== undefined && parsed.version !== 1) ||
          [parsed.cronJobs, parsed.webhooks, parsed.executions].some(value => value !== undefined && !Array.isArray(value)) ||
          (parsed.claims !== undefined && (!parsed.claims || typeof parsed.claims !== 'object' || Array.isArray(parsed.claims)))) {
        throw new Error('Invalid automation data')
      }
      return {
        version: 1,
        cronJobs: parsed.cronJobs ?? [],
        webhooks: parsed.webhooks ?? [],
        executions: parsed.executions ?? [],
        claims: parsed.claims ?? {},
      }
    } catch {
      throw new Error('Cannot read the automation store. Check the file format before writing changes.')
    }
  }

  private async save(data: AutomationsFile): Promise<void> {
    await ensureDir(dirname(this.filePath))
    const trimmed: AutomationsFile = {
      claims: data.claims,
      version: 1,
      cronJobs: data.cronJobs,
      webhooks: data.webhooks,
      executions: data.executions.slice(0, 200),
    }
    await writeFileAtomic(this.filePath, `${JSON.stringify(trimmed, null, 2)}\n`)
  }

  async listAll(): Promise<{
    cronJobs: CronJobRecord[]
    webhooks: WebhookRecord[]
    executions: AutomationExecutionRecord[]
  }> {
    const data = await this.load()
    return {
      cronJobs: data.cronJobs,
      webhooks: data.webhooks,
      executions: data.executions,
    }
  }

  async listCronJobs(): Promise<CronJobRecord[]> {
    return (await this.load()).cronJobs
  }

  async getCronJob(id: string): Promise<CronJobRecord | null> {
    return (await this.load()).cronJobs.find((j) => j.id === id) ?? null
  }

  async createCronJob(input: {
    name: string
    intervalMinutes?: number
    cronExpr?: string | null
    actionType: AutomationActionType
    prompt?: string | null
    toolName?: string | null
    toolArgs?: Record<string, unknown>
    allowedToolGroups?: string[]
    enabled?: boolean
    author: string
  }): Promise<CronJobRecord> {
    const name = input.name.trim()
    if (!name || name.length > 100) throw new Error('The cron task name must be 1 to 100 characters.')
    const cronExpr = input.cronExpr?.trim() ? validateCronExpression(input.cronExpr) : null
    const intervalMinutes = Math.max(1, Math.min(input.intervalMinutes ?? 60, 10_080))
    if (input.actionType === 'agent_run' && !input.prompt?.trim()) {
      throw new Error('An agent_run task requires a prompt.')
    }
    if (input.actionType === 'mcp_tool' && !input.toolName?.trim()) {
      throw new Error('An mcp_tool task requires an MCP tool name.')
    }

    return withLock(this.lockDir, 'automations', async () => {
      const data = await this.load()
      if (data.cronJobs.length >= 50) throw new Error('The limit of 50 recurring tasks is reached.')
      const now = new Date().toISOString()
      const enabled = input.enabled ?? true
      const record: CronJobRecord = {
        id: `cron_${Date.now().toString(36)}${randomBytes(3).toString('hex')}`,
        name,
        intervalMinutes,
        cronExpr,
        actionType: input.actionType,
        prompt: input.prompt?.trim() || null,
        toolName: input.toolName?.trim() || null,
        toolArgs: input.toolArgs ?? {},
        allowedToolGroups: input.allowedToolGroups ?? ['environment', 'memory', 'tasks', 'git', 'sqlite', 'traces'],
        enabled,
        lastRunAt: null,
        nextRunAt: computeNextRunIso({ intervalMinutes, cronExpr, enabled }),
        lastStatus: 'idle',
        lastOutput: null,
        runCount: 0,
        author: input.author,
        createdAt: now,
        updatedAt: now,
      }
      data.cronJobs.unshift(record)
      await this.save(data)
      return record
    })
  }

  async toggleCronJob(id: string, enabled: boolean): Promise<CronJobRecord> {
    return withLock(this.lockDir, 'automations', async () => {
      const data = await this.load()
      const job = data.cronJobs.find((j) => j.id === id)
      if (!job) throw new Error(`No cron task "${id}" found.`)
      if (job.enabled === enabled) return job
      job.enabled = enabled
      job.nextRunAt = computeNextRunIso(job)
      job.updatedAt = new Date().toISOString()
      await this.save(data)
      return job
    })
  }

  async deleteCronJob(id: string): Promise<{ deleted: boolean; id: string }> {
    return withLock(this.lockDir, 'automations', async () => {
      const data = await this.load()
      delete data.claims[id]
      const before = data.cronJobs.length
      data.cronJobs = data.cronJobs.filter((j) => j.id !== id)
      if (data.cronJobs.length === before) throw new Error(`No cron task "${id}" found.`)
      await this.save(data)
      return { deleted: true, id }
    })
  }

  async listDueCronJobs(nowMs = Date.now()): Promise<CronJobRecord[]> {
    const data = await this.load()
    return data.cronJobs.filter(job => isDue(job, nowMs))
  }

  async recoverInterruptedCronJobs(): Promise<number> {
    return withLock(this.lockDir, 'automations', async () => {
      const data = await this.load()
      let recovered = 0
      for (const job of data.cronJobs) {
        if (job.lastStatus !== 'running' || hasLiveOwner(data.claims[job.id])) continue
        this.finishCron(data, job, {
          status: 'error',
          summary: 'Cron execution interrupted. Outcome unknown. The interrupted run was not retried.',
          durationMs: 0,
        })
        recovered++
      }
      if (recovered) await this.save(data)
      return recovered
    })
  }

  async claimCronJob(id: string, mode: 'scheduled' | 'manual'): Promise<(CronJobRecord & { claimId: string }) | null> {
    return withLock(this.lockDir, 'automations', async () => {
      const data = await this.load()
      const job = data.cronJobs.find((j) => j.id === id)
      if (!job || job.lastStatus === 'running') return null
      if (mode === 'scheduled' && !isDue(job, Date.now())) return null
      job.lastStatus = 'running'
      const claimId = randomBytes(16).toString('hex')
      data.claims[id] = { claimId, ownerHost: cronHost, ownerPid: process.pid, ownerInstance: cronInstance }
      job.updatedAt = new Date().toISOString()
      await this.save(data)
      return { ...job, claimId }
    })
  }

  async recordCronFinished(
    id: string,
    claimId: string,
    outcome: { status: 'ok' | 'error'; summary: string; runId?: string | null; durationMs: number },
  ): Promise<AutomationExecutionRecord | null> {
    return withLock(this.lockDir, 'automations', async () => {
      const data = await this.load()
      const job = data.cronJobs.find((j) => j.id === id)
      const claim = data.claims[id]
      if (!job || job.lastStatus !== 'running' || claim?.ownerInstance !== cronInstance || claim.claimId !== claimId) return null
      const execRecord = this.finishCron(data, job, outcome)
      await this.save(data)
      return execRecord
    })
  }

  private finishCron(
    data: AutomationsFile,
    job: CronJobRecord,
    outcome: { status: 'ok' | 'error'; summary: string; runId?: string | null; durationMs: number },
  ): AutomationExecutionRecord {
    delete data.claims[job.id]
    const now = Date.now()
    const iso = new Date(now).toISOString()
    job.lastRunAt = iso
    job.nextRunAt = computeNextRunIso(job, now)
    job.lastStatus = outcome.status
    job.lastOutput = redactText(outcome.summary).slice(0, 600)
    job.runCount += 1
    job.updatedAt = iso
    const execRecord: AutomationExecutionRecord = {
      id: `aex_${now.toString(36)}${randomBytes(3).toString('hex')}`,
      sourceType: 'cron',
      sourceId: job.id,
      sourceName: job.name,
      actionType: job.actionType,
      status: outcome.status,
      runId: outcome.runId ?? null,
      summary: redactText(outcome.summary).slice(0, 600),
      durationMs: outcome.durationMs,
      createdAt: iso,
    }
    data.executions.unshift(execRecord)
    return execRecord
  }

  async listWebhooks(): Promise<WebhookRecord[]> {
    return (await this.load()).webhooks
  }

  async getWebhookBySlug(slug: string): Promise<WebhookRecord | null> {
    const clean = slug.trim().toLowerCase()
    return (await this.load()).webhooks.find((w) => w.slug === clean) ?? null
  }

  async createWebhook(input: {
    name: string
    slug: string
    actionType: AutomationActionType
    promptTemplate?: string | null
    toolName?: string | null
    toolArgs?: Record<string, unknown>
    allowedToolGroups?: string[]
    enabled?: boolean
    author: string
  }): Promise<{ webhook: WebhookRecord; secret: string }> {
    const name = input.name.trim()
    const slug = input.slug.trim().toLowerCase()
    if (!name || name.length > 100) throw new Error('The webhook name must be 1 to 100 characters.')
    if (!SLUG_RE.test(slug)) {
      throw new Error('The webhook slug must be 2-49 characters (lowercase letters, digits, dashes, underscores).')
    }
    if (input.actionType === 'agent_run' && !input.promptTemplate?.trim()) {
      throw new Error('An agent_run webhook requires a prompt template.')
    }
    if (input.actionType === 'mcp_tool' && !input.toolName?.trim()) {
      throw new Error('An mcp_tool webhook requires an MCP tool name.')
    }

    const secret = `whsec_${randomBytes(24).toString('hex')}`
    const secretHash = sha256Hex(secret)

    return withLock(this.lockDir, 'automations', async () => {
      const data = await this.load()
      if (data.webhooks.some((w) => w.slug === slug)) {
        throw new Error(`A webhook with slug "${slug}" already exists.`)
      }
      if (data.webhooks.length >= 50) throw new Error('The limit of 50 webhooks is reached.')
      const now = new Date().toISOString()
      const record: WebhookRecord = {
        id: `wh_${Date.now().toString(36)}${randomBytes(3).toString('hex')}`,
        slug,
        name,
        actionType: input.actionType,
        promptTemplate: input.promptTemplate?.trim() || null,
        toolName: input.toolName?.trim() || null,
        toolArgs: input.toolArgs ?? {},
        allowedToolGroups: input.allowedToolGroups ?? ['environment', 'memory', 'tasks', 'git', 'sqlite', 'traces'],
        secretHash,
        secretPrefix: secret.slice(0, 12),
        enabled: input.enabled ?? true,
        triggerCount: 0,
        lastTriggeredAt: null,
        lastStatus: 'idle',
        lastError: null,
        author: input.author,
        createdAt: now,
        updatedAt: now,
      }
      data.webhooks.unshift(record)
      await this.save(data)
      return { webhook: record, secret }
    })
  }

  async deleteWebhook(idOrSlug: string): Promise<{ deleted: boolean; id: string }> {
    return withLock(this.lockDir, 'automations', async () => {
      const data = await this.load()
      const found = data.webhooks.find((w) => w.id === idOrSlug || w.slug === idOrSlug)
      if (!found) throw new Error(`No webhook "${idOrSlug}" found.`)
      data.webhooks = data.webhooks.filter((w) => w.id !== found.id)
      await this.save(data)
      return { deleted: true, id: found.id }
    })
  }

  verifyWebhookAuth(
    webhook: WebhookRecord,
    providedToken: string | undefined,
    providedHmacHex?: string,
    rawBody?: string,
    plaintextSecretForHmac?: string | null,
  ): boolean {
    if (providedToken?.trim()) {
      const candidateHash = sha256Hex(providedToken.trim())
      if (constantTimeHexMatch(candidateHash, webhook.secretHash)) return true
    }
    if (providedHmacHex?.trim() && rawBody !== undefined && plaintextSecretForHmac) {
      const cleanHex = providedHmacHex.trim().replace(/^sha256=/i, '')
      const expected = createHmac('sha256', plaintextSecretForHmac).update(rawBody).digest('hex')
      if (constantTimeHexMatch(cleanHex.toLowerCase(), expected.toLowerCase())) return true
    }
    return false
  }

  async recordWebhookExecution(
    webhookId: string,
    outcome: {
      status: 'ok' | 'error'
      summary: string
      runId?: string | null
      durationMs: number
    },
  ): Promise<AutomationExecutionRecord | null> {
    return withLock(this.lockDir, 'automations', async () => {
      const data = await this.load()
      const wh = data.webhooks.find((w) => w.id === webhookId)
      if (!wh) return null
      const now = Date.now()
      const iso = new Date(now).toISOString()
      wh.triggerCount += 1
      wh.lastTriggeredAt = iso
      wh.lastStatus = outcome.status
      wh.lastError = outcome.status === 'error' ? redactText(outcome.summary).slice(0, 400) : null
      wh.updatedAt = iso

      const execRecord: AutomationExecutionRecord = {
        id: `aex_${now.toString(36)}${randomBytes(3).toString('hex')}`,
        sourceType: 'webhook',
        sourceId: wh.id,
        sourceName: wh.name,
        actionType: wh.actionType,
        status: outcome.status,
        runId: outcome.runId ?? null,
        summary: redactText(outcome.summary).slice(0, 600),
        durationMs: outcome.durationMs,
        createdAt: iso,
      }
      data.executions.unshift(execRecord)
      await this.save(data)
      return execRecord
    })
  }
}
