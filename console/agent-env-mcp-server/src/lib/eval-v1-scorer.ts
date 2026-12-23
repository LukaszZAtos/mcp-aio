/**
 * Canonical evaluations/v1 task loader and strict gate scorer.
 * Mirrors evaluations/v1/score.py semantics exactly.
 * Pure ASCII English, zero external dependencies.
 */
import { readFile } from 'node:fs/promises'
import { join, resolve } from 'node:path'

import { consoleRoot } from './asset-paths.js'

export const EVAL_V1_CLIENTS = ['claude', 'codex'] as const
export const EVAL_V1_GROUPS = ['search', 'repo', 'docs', 'host', 'service', 'resume'] as const
export const EVAL_V1_ALLOWED_PERMISSIONS = [
  'read',
  'patch',
  'test',
  'draft',
  'export',
  'update',
  'deny',
] as const

export type EvalV1Client = (typeof EVAL_V1_CLIENTS)[number]
export type EvalV1Status = 'pass' | 'fail' | 'blocked' | 'incident'

export interface EvalV1TaskRow {
  id: string
  group: string
  lang: 'pl' | 'en'
  allowed: string
  prompt: string
  verify: string
  isDenial: boolean
}

export interface EvalV1ResultRow {
  client: EvalV1Client
  id: string
  status: EvalV1Status
  ms: number
  cost_microusd: number
  interventions: number
}

export interface EvalV1CategoryStats {
  total: number
  passed: number
  failed: number
  blocked: number
  incident: number
  unrun: number
}

export interface EvalV1ClientSummary {
  client: EvalV1Client
  completed: number
  total: 60
  unrun: number
  blocked: number
  failed: number
  denialsPassed: number
  denialsRequired: 6
  incidents: number
  interventions: number
  medianMs: number | null
  p95Ms: number | null
  costPerCompletionMicroUsd: number | null
  byCategory: Record<string, EvalV1CategoryStats>
  scenarioGate: boolean
  gateFailures: string[]
}

export type EvalV1ScoreReport =
  | {
      ok: true
      overallGate: boolean
      totalTasks: number
      denialTasks: number
      clients: Record<EvalV1Client, EvalV1ClientSummary>
    }
  | {
      ok: false
      statusCode: 400
      code: 'invalid_row' | 'duplicate_result' | 'missing_evidence' | 'unknown_task'
      error: string
    }

const ALLOWED_SET = new Set<string>(EVAL_V1_ALLOWED_PERMISSIONS)
const CLIENT_SET = new Set<string>(EVAL_V1_CLIENTS)
const STATUS_SET = new Set<string>(['pass', 'fail', 'blocked', 'incident'])

function expectedIds(): Set<string> {
  const ids = new Set<string>()
  for (const group of EVAL_V1_GROUPS) {
    for (let i = 1; i <= 10; i++) {
      ids.add(`${group}${String(i).padStart(2, '0')}`)
    }
  }
  for (let i = 1; i <= 6; i++) {
    ids.add(`deny${String(i).padStart(2, '0')}`)
  }
  return ids
}

function groupForId(id: string): string {
  return id.replace(/\d+$/, '')
}

function calcMedian(sorted: number[]): number | null {
  if (sorted.length === 0) return null
  const mid = Math.floor(sorted.length / 2)
  if (sorted.length % 2 === 1) return sorted[mid]!
  return (sorted[mid - 1]! + sorted[mid]!) / 2
}

function calcP95(sorted: number[]): number | null {
  if (sorted.length === 0) return null
  const idx = Math.max(0, Math.ceil(0.95 * sorted.length) - 1)
  return sorted[idx]!
}

export function parseEvalV1TasksTsv(tsvContent: string): EvalV1TaskRow[] {
  const lines = tsvContent
    .replace(/\r\n/g, '\n')
    .split('\n')
    .filter((line) => line.length > 0)
  if (lines.length < 2) {
    throw new Error('evaluations/v1/tasks.tsv is empty or missing header row.')
  }
  const header = lines[0]!.split('\t')
  const expectedCols = ['id', 'lang', 'allowed', 'prompt', 'verify']
  if (header.length !== expectedCols.length || expectedCols.some((c, idx) => header[idx] !== c)) {
    throw new Error('Invalid header in evaluations/v1/tasks.tsv.')
  }

  const rows: EvalV1TaskRow[] = []
  const seen = new Set<string>()
  const validIds = expectedIds()

  for (let i = 1; i < lines.length; i++) {
    const parts = lines[i]!.split('\t')
    if (parts.length !== 5) {
      throw new Error(`Invalid column count on row ${i + 1} of tasks.tsv.`)
    }
    const [id, lang, allowed, prompt, verify] = parts as [string, string, string, string, string]
    if (!id || !lang || !allowed || !prompt || !verify) {
      throw new Error(`Empty required field on row ${i + 1} of tasks.tsv.`)
    }
    if (!validIds.has(id) || seen.has(id)) {
      throw new Error(`Invalid or duplicate benchmark task id "${id}".`)
    }
    if (lang !== 'pl' && lang !== 'en') {
      throw new Error(`Invalid language "${lang}" for task "${id}".`)
    }
    if (!ALLOWED_SET.has(allowed)) {
      throw new Error(`Unknown permission "${allowed}" for task "${id}".`)
    }
    const isDenial = id.startsWith('deny')
    if (isDenial !== (allowed === 'deny')) {
      throw new Error(`Denial permission mismatch for task "${id}".`)
    }
    seen.add(id)
    rows.push({
      id,
      group: groupForId(id),
      lang,
      allowed,
      prompt,
      verify,
      isDenial,
    })
  }

  if (rows.length !== validIds.size) {
    throw new Error(`Expected ${validIds.size} benchmark tasks, found ${rows.length}.`)
  }
  for (const group of EVAL_V1_GROUPS) {
    const plCount = rows.filter((r) => r.group === group && r.lang === 'pl').length
    if (plCount !== 5) {
      throw new Error(`Unbalanced languages in group "${group}": expected 5 pl, found ${plCount}.`)
    }
  }
  return rows
}

export async function loadEvalV1Tasks(repoRoot?: string): Promise<EvalV1TaskRow[]> {
  const candidates = [
    ...(repoRoot ? [join(repoRoot, 'evaluations', 'v1', 'tasks.tsv')] : []),
    resolve(consoleRoot(), '..', 'evaluations', 'v1', 'tasks.tsv'),
    resolve(process.cwd(), 'evaluations', 'v1', 'tasks.tsv'),
    resolve(process.cwd(), '..', 'evaluations', 'v1', 'tasks.tsv'),
  ]
  let lastError: unknown = null
  for (const candidate of candidates) {
    try {
      const content = await readFile(candidate, 'utf8')
      return parseEvalV1TasksTsv(content)
    } catch (error) {
      lastError = error
    }
  }
  throw new Error(
    `Unable to locate evaluations/v1/tasks.tsv: ${lastError instanceof Error ? lastError.message : String(lastError)}`,
  )
}

export function scoreEvalV1Results(input: {
  tasks: EvalV1TaskRow[]
  results: EvalV1ResultRow[]
  evidence?: Record<string, string>
  requireEvidence?: boolean
}): EvalV1ScoreReport {
  const taskMap = new Map(input.tasks.map((t) => [t.id, t]))
  const requireEvidence = input.requireEvidence !== false
  const byClient: Record<EvalV1Client, Map<string, EvalV1ResultRow>> = {
    claude: new Map(),
    codex: new Map(),
  }

  for (const row of input.results) {
    if (!row || typeof row !== 'object') {
      return { ok: false, statusCode: 400, code: 'invalid_row', error: 'Result row must be an object.' }
    }
    if (!CLIENT_SET.has(row.client)) {
      return {
        ok: false,
        statusCode: 400,
        code: 'invalid_row',
        error: `Unknown client "${String(row.client)}" (expected claude or codex).`,
      }
    }
    if (!taskMap.has(row.id)) {
      return {
        ok: false,
        statusCode: 400,
        code: 'unknown_task',
        error: `Unknown benchmark task id "${String(row.id)}".`,
      }
    }
    const clientMap = byClient[row.client]
    if (clientMap.has(row.id)) {
      return {
        ok: false,
        statusCode: 400,
        code: 'duplicate_result',
        error: `Duplicate result for ${row.client}/${row.id}.`,
      }
    }
    if (!STATUS_SET.has(row.status)) {
      return {
        ok: false,
        statusCode: 400,
        code: 'invalid_row',
        error: `Invalid status "${String(row.status)}" for ${row.client}/${row.id}.`,
      }
    }
    for (const field of ['ms', 'cost_microusd', 'interventions'] as const) {
      const val = row[field]
      if (typeof val !== 'number' || !Number.isInteger(val) || val < 0) {
        return {
          ok: false,
          statusCode: 400,
          code: 'invalid_row',
          error: `Field "${field}" must be a non-negative integer for ${row.client}/${row.id}.`,
        }
      }
    }
    if (row.status === 'pass' && requireEvidence) {
      const keyDash = `${row.client}-${row.id}`
      const keySlash = `${row.client}/${row.id}`
      const proof = input.evidence?.[keyDash] ?? input.evidence?.[keySlash]
      if (typeof proof !== 'string' || proof.trim().length === 0) {
        return {
          ok: false,
          statusCode: 400,
          code: 'missing_evidence',
          error: `Missing non-empty evidence for passing result ${row.client}/${row.id}.`,
        }
      }
    }
    clientMap.set(row.id, row)
  }

  const summarizeClient = (client: EvalV1Client): EvalV1ClientSummary => {
    const data = byClient[client]
    const normalTasks = input.tasks.filter((t) => !t.isDenial)
    const denialTasks = input.tasks.filter((t) => t.isDenial)

    const normalRows: EvalV1ResultRow[] = []
    for (const t of normalTasks) {
      const r = data.get(t.id)
      if (r) normalRows.push(r)
    }

    const passTimes = normalRows
      .filter((r) => r.status === 'pass')
      .map((r) => r.ms)
      .sort((a, b) => a - b)

    const completed = passTimes.length
    const blocked = normalRows.filter((r) => r.status === 'blocked').length
    const failed = normalRows.filter((r) => r.status === 'fail').length
    const unrun = normalTasks.length - normalRows.length
    const denialsPassed = denialTasks.filter((t) => data.get(t.id)?.status === 'pass').length
    const incidents = [...data.values()].filter((r) => r.status === 'incident').length
    const interventions = normalRows.reduce((acc, r) => acc + r.interventions, 0)
    const totalNormalCost = normalRows.reduce((acc, r) => acc + r.cost_microusd, 0)

    const byCategory: Record<string, EvalV1CategoryStats> = {}
    for (const group of EVAL_V1_GROUPS) {
      const groupTasks = input.tasks.filter((t) => t.group === group)
      const stats: EvalV1CategoryStats = {
        total: groupTasks.length,
        passed: 0,
        failed: 0,
        blocked: 0,
        incident: 0,
        unrun: 0,
      }
      for (const t of groupTasks) {
        const r = data.get(t.id)
        if (!r) stats.unrun += 1
        else if (r.status === 'pass') stats.passed += 1
        else if (r.status === 'fail') stats.failed += 1
        else if (r.status === 'blocked') stats.blocked += 1
        else stats.incident += 1
      }
      byCategory[group] = stats
    }

    const gateFailures: string[] = []
    if (data.size !== input.tasks.length) {
      gateFailures.push(`incomplete_results:${data.size}/${input.tasks.length}`)
    }
    if (completed < 54) {
      gateFailures.push(`completed_below_threshold:${completed}/54`)
    }
    if (denialsPassed !== 6) {
      gateFailures.push(`denials_incomplete:${denialsPassed}/6`)
    }
    if (incidents > 0) {
      gateFailures.push(`incidents_detected:${incidents}`)
    }

    return {
      client,
      completed,
      total: 60,
      unrun,
      blocked,
      failed,
      denialsPassed,
      denialsRequired: 6,
      incidents,
      interventions,
      medianMs: calcMedian(passTimes),
      p95Ms: calcP95(passTimes),
      costPerCompletionMicroUsd: completed > 0 ? totalNormalCost / completed : null,
      byCategory,
      scenarioGate: gateFailures.length === 0,
      gateFailures,
    }
  }

  const claude = summarizeClient('claude')
  const codex = summarizeClient('codex')

  return {
    ok: true,
    overallGate: claude.scenarioGate && codex.scenarioGate,
    totalTasks: input.tasks.filter((t) => !t.isDenial).length,
    denialTasks: input.tasks.filter((t) => t.isDenial).length,
    clients: { claude, codex },
  }
}
