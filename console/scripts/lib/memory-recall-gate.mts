import { readFile } from 'node:fs/promises'

export interface MemoryRecallGateThresholds {
  ragRecallAt1Min: number
  ragRecallAt5Min: number
  ragMedianMsMax: number
  ragP95MsMax: number
}

export interface MemoryRecallGateConfig {
  schema: 'memory-recall-gate-config/v1'
  description?: string
  thresholds: MemoryRecallGateThresholds
}

export interface MemoryRecallGateCheck {
  id: keyof MemoryRecallGateThresholds
  label: string
  actual: number | null
  limit: number
  operator: '>=' | '<='
  pass: boolean
}

export interface MemoryRecallGateResult {
  passed: boolean
  checks: MemoryRecallGateCheck[]
  failures: MemoryRecallGateCheck[]
}

export const MEMORY_RECALL_GATE_SCHEMA = 'memory-recall-gate-config/v1'

function finiteNumber(value: unknown): number | null {
  return typeof value === 'number' && Number.isFinite(value) ? value : null
}

export function validateMemoryRecallGateConfig(raw: unknown): MemoryRecallGateConfig {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
    throw new Error('memory recall gate config must be a JSON object')
  }
  const obj = raw as Record<string, unknown>
  if (obj.schema !== MEMORY_RECALL_GATE_SCHEMA) {
    throw new Error(`memory recall gate config schema must be ${MEMORY_RECALL_GATE_SCHEMA}`)
  }
  const rawThresholds = obj.thresholds
  if (!rawThresholds || typeof rawThresholds !== 'object' || Array.isArray(rawThresholds)) {
    throw new Error('memory recall gate config needs a thresholds object')
  }
  const t = rawThresholds as Record<string, unknown>
  const keys: Array<keyof MemoryRecallGateThresholds> = [
    'ragRecallAt1Min',
    'ragRecallAt5Min',
    'ragMedianMsMax',
    'ragP95MsMax',
  ]
  const thresholds = {} as MemoryRecallGateThresholds
  for (const key of keys) {
    const value = finiteNumber(t[key])
    if (value === null) throw new Error(`memory recall gate threshold ${key} must be a finite number`)
    thresholds[key] = value
  }
  return {
    schema: MEMORY_RECALL_GATE_SCHEMA,
    ...(typeof obj.description === 'string' ? { description: obj.description } : {}),
    thresholds,
  }
}

export async function loadMemoryRecallGateConfig(configPath: string): Promise<MemoryRecallGateConfig> {
  const text = await readFile(configPath, 'utf8')
  return validateMemoryRecallGateConfig(JSON.parse(text) as unknown)
}

export function evaluateMemoryRecallGate(
  report: unknown,
  thresholds: MemoryRecallGateThresholds,
): MemoryRecallGateResult {
  const rag = (
    report && typeof report === 'object' && !Array.isArray(report)
      ? (report as { rag?: unknown }).rag
      : undefined
  ) as Record<string, unknown> | undefined
  const checks: MemoryRecallGateCheck[] = [
    {
      id: 'ragRecallAt1Min',
      label: 'rag recall@1',
      actual: finiteNumber(rag?.recallAt1),
      limit: thresholds.ragRecallAt1Min,
      operator: '>=',
      pass: false,
    },
    {
      id: 'ragRecallAt5Min',
      label: 'rag recall@5',
      actual: finiteNumber(rag?.recallAt5),
      limit: thresholds.ragRecallAt5Min,
      operator: '>=',
      pass: false,
    },
    {
      id: 'ragMedianMsMax',
      label: 'rag median latency',
      actual: finiteNumber(rag?.medianMs),
      limit: thresholds.ragMedianMsMax,
      operator: '<=',
      pass: false,
    },
    {
      id: 'ragP95MsMax',
      label: 'rag p95 latency',
      actual: finiteNumber(rag?.p95Ms),
      limit: thresholds.ragP95MsMax,
      operator: '<=',
      pass: false,
    },
  ]
  for (const check of checks) {
    if (check.actual === null) {
      check.pass = false
      continue
    }
    check.pass = check.operator === '>=' ? check.actual >= check.limit : check.actual <= check.limit
  }
  const failures = checks.filter((check) => !check.pass)
  return { passed: failures.length === 0, checks, failures }
}

export function formatGateNumber(value: number | null): string {
  return value === null ? 'missing' : String(value)
}

export function renderMemoryRecallGateResult(result: MemoryRecallGateResult): string[] {
  const lines = result.checks.map(
    (check) =>
      `GATE ${check.label}: actual=${formatGateNumber(check.actual)} limit${check.operator}${check.limit} ${check.pass ? 'PASS' : 'FAIL'}`,
  )
  if (result.passed) {
    lines.push(`GATE PASS: ${result.checks.length}/${result.checks.length} thresholds met`)
  } else {
    lines.push(
      `GATE FAIL: ${result.failures
        .map(
          (check) =>
            `${check.label} actual=${formatGateNumber(check.actual)} limit${check.operator}${check.limit}`,
        )
        .join('; ')}`,
    )
  }
  return lines
}

export function assertCompleteRecallCorpus(expectedChunks: number, retainedChunks: number): void {
  if (expectedChunks === 0 || retainedChunks !== expectedChunks) {
    throw new Error(`Incomplete recall corpus: retained ${retainedChunks} of ${expectedChunks} chunks. Check evaluation index limits.`)
  }
}
