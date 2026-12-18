import { randomBytes } from 'node:crypto'
import { dirname, join } from 'node:path'

import { ensureDir, writeFileAtomic } from '../lib/fsx.js'
import { readJsonStateFile } from '../lib/json-store.js'
import { withLock } from '../lib/lock.js'

export type EvalAssertionKind =
  | 'tool_called'
  | 'no_tool_errors'
  | 'output_contains'
  | 'output_not_contains'
  | 'file_exists'
  | 'max_tokens'

export interface EvalAssertion {
  id: string
  kind: EvalAssertionKind
  target: string
  description: string
}

export interface EvalSuite {
  id: string
  name: string
  description: string
  targetSkillSlug: string | null
  prompt: string
  allowedToolGroups: string[]
  maxSteps: number
  timeoutMs: number
  assertions: EvalAssertion[]
  createdAt: string
  updatedAt: string
}

export interface EvalAssertionOutcome {
  assertionId: string
  kind: EvalAssertionKind
  description: string
  passed: boolean
  evidence: string
}

export interface EvalRunRecord {
  id: string
  suiteId: string
  suiteName: string
  skillSlug: string | null
  skillVersion: string | null
  runId: string
  sessionId: string
  passed: boolean
  passedAssertions: number
  totalAssertions: number
  assertionOutcomes: EvalAssertionOutcome[]
  tokensUsed: number
  durationMs: number
  stepsUsed: number
  createdAt: string
}

interface EvalsFile {
  version: 1
  suites: EvalSuite[]
  results: EvalRunRecord[]
}

function isEvalsFile(value: unknown): boolean {
  const v = value as Partial<EvalsFile> | null
  if (!v || typeof v !== 'object' || Array.isArray(v)) return false
  return Array.isArray(v.suites) && Array.isArray(v.results)
}

export class EvalStore {
  private readonly file: string

  constructor(file: string) {
    this.file = file
  }

  private get lockDir(): string {
    return join(dirname(this.file), '.locks')
  }

  async init(): Promise<void> {
    await ensureDir(dirname(this.file))
    await readJsonStateFile(this.file, { store: 'evals', validate: isEvalsFile })
  }

  private async load(): Promise<EvalsFile> {
    const read = await readJsonStateFile(this.file, { store: 'evals', validate: isEvalsFile })
    if (!read.ok) throw read.error
    if (read.missing) return { version: 1, suites: [], results: [] }
    const parsed = read.value as Partial<EvalsFile>
    return {
      version: 1,
      suites: Array.isArray(parsed.suites) ? parsed.suites : [],
      results: Array.isArray(parsed.results) ? parsed.results : [],
    }
  }

  private async save(data: EvalsFile): Promise<void> {
    await this.init()
    const trimmed: EvalsFile = {
      version: 1,
      suites: data.suites,
      results: data.results.slice(-500),
    }
    await writeFileAtomic(this.file, `${JSON.stringify(trimmed, null, 2)}\n`)
  }

  async listSuites(skillSlug?: string): Promise<EvalSuite[]> {
    await this.init()
    const { suites } = await this.load()
    return suites
      .filter((s) => (!skillSlug ? true : s.targetSkillSlug === skillSlug))
      .sort((a, b) => b.updatedAt.localeCompare(a.updatedAt))
  }

  async getSuite(id: string): Promise<EvalSuite | null> {
    const { suites } = await this.load()
    return suites.find((s) => s.id === id) ?? null
  }

  async saveSuite(input: {
    id?: string
    name: string
    description: string
    targetSkillSlug?: string | null
    prompt: string
    allowedToolGroups?: string[]
    maxSteps?: number
    timeoutMs?: number
    assertions: Array<{ id?: string; kind: EvalAssertionKind; target: string; description: string }>
  }): Promise<EvalSuite> {
    return withLock(this.lockDir, 'evals', async () => {
      const data = await this.load()
      const now = new Date().toISOString()
      const existing = input.id ? data.suites.find((s) => s.id === input.id) : undefined
      const suite: EvalSuite = {
        id: existing?.id ?? `evl_${Date.now().toString(36)}${randomBytes(3).toString('hex')}`,
        name: input.name.trim(),
        description: input.description.trim(),
        targetSkillSlug: input.targetSkillSlug?.trim() || null,
        prompt: input.prompt.trim(),
        allowedToolGroups: input.allowedToolGroups?.length ? input.allowedToolGroups : ['memory', 'skills', 'files', 'tasks', 'traces'],
        maxSteps: Math.max(1, Math.min(input.maxSteps ?? 6, 20)),
        timeoutMs: Math.max(5_000, Math.min(input.timeoutMs ?? 60_000, 180_000)),
        assertions: input.assertions.map((a, idx) => ({
          id: a.id ?? `asr_${idx + 1}`,
          kind: a.kind,
          target: a.target.trim(),
          description: a.description.trim(),
        })),
        createdAt: existing?.createdAt ?? now,
        updatedAt: now,
      }
      if (existing) {
        const idx = data.suites.findIndex((s) => s.id === existing.id)
        data.suites[idx] = suite
      } else {
        data.suites.push(suite)
      }
      await this.save(data)
      return suite
    })
  }

  async deleteSuite(id: string): Promise<boolean> {
    return withLock(this.lockDir, 'evals', async () => {
      const data = await this.load()
      const before = data.suites.length
      data.suites = data.suites.filter((s) => s.id !== id)
      if (data.suites.length === before) return false
      await this.save(data)
      return true
    })
  }

  async recordResult(input: Omit<EvalRunRecord, 'id' | 'createdAt'>): Promise<EvalRunRecord> {
    return withLock(this.lockDir, 'evals', async () => {
      const data = await this.load()
      const record: EvalRunRecord = {
        ...input,
        id: `evr_${Date.now().toString(36)}${randomBytes(3).toString('hex')}`,
        createdAt: new Date().toISOString(),
      }
      data.results.push(record)
      await this.save(data)
      return record
    })
  }

  async listResults(filter?: { suiteId?: string; skillSlug?: string; limit?: number }): Promise<EvalRunRecord[]> {
    const { results } = await this.load()
    const limit = Math.max(1, Math.min(filter?.limit ?? 100, 500))
    return results
      .filter((r) => {
        if (filter?.suiteId && r.suiteId !== filter.suiteId) return false
        if (filter?.skillSlug && r.skillSlug !== filter.skillSlug) return false
        return true
      })
      .sort((a, b) => b.createdAt.localeCompare(a.createdAt))
      .slice(0, limit)
  }
}
