/**
 * Golden tasks: the questions a version has to answer before it is called
 * better.
 *
 * A task is a file, not a line of code: id, prompt, the command that proves it,
 * the expected exit code, an optional stdout fragment, a timeout and the scope
 * it belongs to (skill, version, model). The repository lives in
 * `$AGENT_ENV_HOME/golden/tasks`; the starter set ships with this package and is
 * copied there the first time the repository is read, so a fresh home has
 * something to run and the files stay editable.
 *
 * Runs are one JSONL line each, appended. A torn line is skipped and counted,
 * so a half-written line cannot hide the results behind it.
 */
import { appendFile, readdir, readFile } from 'node:fs/promises'
import { copyFile, mkdir } from 'node:fs/promises'
import { dirname, join } from 'node:path'
import { randomBytes } from 'node:crypto'

import { ensureDir, writeFileAtomic } from '../lib/fsx.js'

/** A promotion is blocked when the pass rate falls by more than 3 points. */
export const REGRESSION_LIMIT = 0.03

export interface GoldenScope {
  skillSlug?: string
  skillVersion?: string
  model?: string
}

export interface GoldenTask {
  version: 1
  id: string
  prompt: string
  command: string
  cwd?: string
  expectExitCode: number
  expectStdoutContains?: string
  timeoutMs: number
  scope: GoldenScope
}

export interface GoldenTaskInput {
  id: string
  prompt: string
  command: string
  cwd?: string
  expectExitCode?: number
  expectStdoutContains?: string
  timeoutMs?: number
  scope?: GoldenScope
}

export interface GoldenRunResult {
  id: string
  passed: boolean
  durationMs: number
  detail: string
}

export interface GoldenRun {
  version: 1
  id: string
  at: string
  label: string
  scope: GoldenScope
  total: number
  passed: number
  failed: number
  passRate: number
  durationMs: number
  p95Ms: number
  tasks: GoldenRunResult[]
  ledgerOutcomeId: string | null
}

export interface GoldenRunInput {
  label: string
  scope: GoldenScope
  total: number
  passed: number
  failed: number
  passRate: number
  durationMs: number
  p95Ms: number
  tasks: GoldenRunResult[]
  ledgerOutcomeId?: string | null
}

export interface GoldenSchedule {
  version: 1
  enabled: boolean
  intervalHours: number
  label: string
  scope: GoldenScope
  nextAt: string | null
  lastRunAt: string | null
  lastRunId: string | null
  updatedAt: string
}

function normalizeTask(raw: unknown): GoldenTask | null {
  if (!raw || typeof raw !== 'object') return null
  const value = raw as Partial<GoldenTask>
  if (typeof value.id !== 'string' || !value.id.trim()) return null
  if (typeof value.prompt !== 'string' || value.prompt.trim().length < 3) return null
  if (typeof value.command !== 'string' || value.command.trim().length < 2) return null
  const scope = value.scope && typeof value.scope === 'object' ? value.scope : {}
  return {
    version: 1,
    id: value.id.trim(),
    prompt: value.prompt.trim(),
    command: value.command.trim(),
    ...(typeof value.cwd === 'string' && value.cwd.trim() ? { cwd: value.cwd.trim() } : {}),
    expectExitCode: typeof value.expectExitCode === 'number' ? value.expectExitCode : 0,
    ...(typeof value.expectStdoutContains === 'string' && value.expectStdoutContains.length > 0
      ? { expectStdoutContains: value.expectStdoutContains }
      : {}),
    timeoutMs:
      typeof value.timeoutMs === 'number' ? Math.max(1_000, Math.min(value.timeoutMs, 180_000)) : 60_000,
    scope: {
      ...(typeof scope.skillSlug === 'string' && scope.skillSlug ? { skillSlug: scope.skillSlug } : {}),
      ...(typeof scope.skillVersion === 'string' && scope.skillVersion ? { skillVersion: scope.skillVersion } : {}),
      ...(typeof scope.model === 'string' && scope.model ? { model: scope.model } : {}),
    },
  }
}

export function scopeMatches(taskScope: GoldenScope, wanted: GoldenScope): boolean {
  if (wanted.skillSlug && taskScope.skillSlug !== wanted.skillSlug) return false
  if (wanted.skillVersion && taskScope.skillVersion !== wanted.skillVersion) return false
  if (wanted.model && taskScope.model !== wanted.model) return false
  return true
}

export class GoldenRepository {
  constructor(
    readonly tasksDir: string,
    readonly seedDir: string,
  ) {}

  /** The starter set is copied once, only when the home has no tasks of its own. */
  async ensureSeeded(): Promise<number> {
    await ensureDir(this.tasksDir)
    const existing = (await readdir(this.tasksDir).catch(() => [] as string[])).filter((name) => name.endsWith('.json'))
    if (existing.length > 0) return 0
    let seeds: string[] = []
    try {
      seeds = (await readdir(this.seedDir)).filter((name) => name.endsWith('.json')).sort()
    } catch {
      return 0
    }
    let copied = 0
    for (const name of seeds) {
      try {
        await copyFile(join(this.seedDir, name), join(this.tasksDir, name))
        copied += 1
      } catch {
        // A missing seed is not fatal; the repository can hold fewer tasks.
      }
    }
    return copied
  }

  async list(filter: GoldenScope = {}): Promise<{
    tasks: GoldenTask[]
    total: number
    skippedFiles: string[]
    seeded: number
    dir: string
  }> {
    const seeded = await this.ensureSeeded()
    const names = (await readdir(this.tasksDir).catch(() => [] as string[])).filter((name) => name.endsWith('.json')).sort()
    const tasks: GoldenTask[] = []
    const skippedFiles: string[] = []
    for (const name of names) {
      try {
        const parsed = normalizeTask(JSON.parse(await readFile(join(this.tasksDir, name), 'utf8')))
        if (!parsed) {
          skippedFiles.push(name)
          continue
        }
        if (!scopeMatches(parsed.scope, filter)) continue
        tasks.push(parsed)
      } catch {
        skippedFiles.push(name)
      }
    }
    return { tasks, total: tasks.length, skippedFiles, seeded, dir: this.tasksDir }
  }

  async get(id: string): Promise<GoldenTask | null> {
    const { tasks } = await this.list()
    return tasks.find((task) => task.id === id) ?? null
  }

  async save(input: GoldenTaskInput): Promise<{ task: GoldenTask; file: string }> {
    const task = normalizeTask({ ...input, version: 1 })
    if (!task) throw new Error('A task needs an id, a prompt of 3 characters and a command.')
    await ensureDir(this.tasksDir)
    const slug = task.id.replace(/[^a-zA-Z0-9._-]+/g, '-').slice(0, 120)
    const file = join(this.tasksDir, `${slug}.json`)
    await writeFileAtomic(file, `${JSON.stringify(task, null, 2)}\n`)
    return { task, file }
  }
}

function normalizeRun(raw: unknown): GoldenRun | null {
  if (!raw || typeof raw !== 'object') return null
  const value = raw as Partial<GoldenRun>
  if (typeof value.id !== 'string' || typeof value.at !== 'string' || typeof value.total !== 'number') return null
  return {
    version: 1,
    id: value.id,
    at: value.at,
    label: typeof value.label === 'string' ? value.label : 'manual',
    scope: value.scope && typeof value.scope === 'object' ? value.scope : {},
    total: value.total,
    passed: typeof value.passed === 'number' ? value.passed : 0,
    failed: typeof value.failed === 'number' ? value.failed : 0,
    passRate: typeof value.passRate === 'number' ? value.passRate : 0,
    durationMs: typeof value.durationMs === 'number' ? value.durationMs : 0,
    p95Ms: typeof value.p95Ms === 'number' ? value.p95Ms : 0,
    tasks: Array.isArray(value.tasks) ? (value.tasks as GoldenRunResult[]) : [],
    ledgerOutcomeId: typeof value.ledgerOutcomeId === 'string' ? value.ledgerOutcomeId : null,
  }
}

export class GoldenRunStore {
  private writeQueue: Promise<void> = Promise.resolve()

  constructor(readonly filePath: string) {}

  async append(input: GoldenRunInput): Promise<{ run: GoldenRun; stored: boolean; error?: string }> {
    const run: GoldenRun = {
      version: 1,
      id: `gtr_${randomBytes(8).toString('hex')}`,
      at: new Date().toISOString(),
      ...input,
      ledgerOutcomeId: input.ledgerOutcomeId ?? null,
    }
    let error: string | undefined
    this.writeQueue = this.writeQueue.catch(() => undefined).then(async () => {
      await ensureDir(dirname(this.filePath))
      await appendFile(this.filePath, `${JSON.stringify(run)}\n`, 'utf8')
    })
    try {
      await this.writeQueue
    } catch (caught) {
      error = caught instanceof Error ? caught.message : String(caught)
    }
    return { run, stored: !error, ...(error ? { error } : {}) }
  }

  private async parseAll(): Promise<{ runs: GoldenRun[]; skippedLines: number }> {
    await this.writeQueue.catch(() => undefined)
    let raw = ''
    try {
      raw = await readFile(this.filePath, 'utf8')
    } catch {
      return { runs: [], skippedLines: 0 }
    }
    const runs: GoldenRun[] = []
    let skippedLines = 0
    for (const line of raw.split('\n')) {
      const trimmed = line.trim()
      if (!trimmed) continue
      try {
        const parsed = normalizeRun(JSON.parse(trimmed))
        if (!parsed) {
          skippedLines += 1
          continue
        }
        runs.push(parsed)
      } catch {
        skippedLines += 1
      }
    }
    return { runs, skippedLines }
  }

  async list(filter: { label?: string; scope?: GoldenScope; limit?: number } = {}): Promise<{
    runs: GoldenRun[]
    total: number
    skippedLines: number
    file: string
  }> {
    const { runs, skippedLines } = await this.parseAll()
    const matched = runs.filter((run) => {
      if (filter.label && run.label !== filter.label) return false
      if (filter.scope) return scopeMatches(run.scope, filter.scope)
      return true
    })
    const limit = Math.max(1, Math.min(filter.limit ?? 20, 200))
    return {
      runs: [...matched].reverse().slice(0, limit),
      total: matched.length,
      skippedLines,
      file: this.filePath,
    }
  }

  /** One run by id, for the receipt path: a receipt names one run, not the newest one. */
  async getById(id: string): Promise<{ run: GoldenRun | null; skippedLines: number; file: string }> {
    const { runs, skippedLines } = await this.parseAll()
    return { run: runs.find((candidate) => candidate.id === id) ?? null, skippedLines, file: this.filePath }
  }

  async latestFor(scope: GoldenScope): Promise<GoldenRun | null> {
    const { runs } = await this.parseAll()
    const matched = runs.filter((run) => scopeMatches(run.scope, scope))
    return matched.length > 0 ? matched[matched.length - 1] : null
  }
}

export class GoldenScheduleStore {
  constructor(readonly filePath: string) {}

  async read(): Promise<GoldenSchedule> {
    try {
      const parsed = JSON.parse(await readFile(this.filePath, 'utf8')) as Partial<GoldenSchedule>
      return {
        version: 1,
        enabled: parsed.enabled === true,
        intervalHours: typeof parsed.intervalHours === 'number' ? parsed.intervalHours : 24,
        label: typeof parsed.label === 'string' ? parsed.label : 'nightly',
        scope: parsed.scope && typeof parsed.scope === 'object' ? parsed.scope : {},
        nextAt: typeof parsed.nextAt === 'string' ? parsed.nextAt : null,
        lastRunAt: typeof parsed.lastRunAt === 'string' ? parsed.lastRunAt : null,
        lastRunId: typeof parsed.lastRunId === 'string' ? parsed.lastRunId : null,
        updatedAt: typeof parsed.updatedAt === 'string' ? parsed.updatedAt : new Date(0).toISOString(),
      }
    } catch {
      return {
        version: 1,
        enabled: false,
        intervalHours: 24,
        label: 'nightly',
        scope: {},
        nextAt: null,
        lastRunAt: null,
        lastRunId: null,
        updatedAt: new Date(0).toISOString(),
      }
    }
  }

  async write(patch: Partial<Omit<GoldenSchedule, 'version' | 'updatedAt'>>): Promise<GoldenSchedule> {
    const current = await this.read()
    const next: GoldenSchedule = {
      ...current,
      ...patch,
      version: 1,
      intervalHours: Math.max(0.01, Math.min(patch.intervalHours ?? current.intervalHours, 24 * 30)),
      updatedAt: new Date().toISOString(),
    }
    await mkdir(dirname(this.filePath), { recursive: true })
    await writeFileAtomic(this.filePath, `${JSON.stringify(next, null, 2)}\n`)
    return next
  }
}
