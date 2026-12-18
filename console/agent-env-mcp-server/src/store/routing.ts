/**
 * Model routing data: the price list, the decisions and the receipts.
 *
 * A price list is a file in the home (`routing/prices.json`). It ships with
 * three neutral tiers so a fresh instance can decide something; the operator
 * replaces them with the models the provider really bills. A model that has no
 * price cannot produce a receipt: cost is never zero and never "unknown".
 *
 * Every decision is one line in `routing/routes.jsonl`, every finished call is
 * one line in `routing/receipts.jsonl`. A torn line is counted, not hidden.
 */
import { dirname } from 'node:path'
import { randomBytes } from 'node:crypto'

import { appendJsonlLine, journalMaxBytes, type JournalLimit } from '../lib/append-log.js'
import { byteLimitFromEnv, FileTooLargeError, readTextFileCapped } from '../lib/bounded-read.js'
import { ensureDir, writeFileAtomic } from '../lib/fsx.js'

export const ROUTES_JOURNAL_LIMIT: JournalLimit = {
  envName: 'AGENT_ENV_ROUTE_JOURNAL_MAX_BYTES',
  defaultBytes: 16 * 1024 * 1024,
}

export const RECEIPTS_JOURNAL_LIMIT: JournalLimit = {
  envName: 'AGENT_ENV_RECEIPT_JOURNAL_MAX_BYTES',
  defaultBytes: 32 * 1024 * 1024,
}

export interface ModelPrice {
  inputPerMTok: number
  outputPerMTok: number
  tier?: string
  note?: string
}

export interface PriceCatalog {
  version: 1
  baselineModel: string
  models: Record<string, ModelPrice>
  updatedAt: string
}

export interface ModelMeasurement {
  model: string
  passRate: number | null
  samples: number
  source: 'golden' | 'receipts' | 'none'
}

export interface RouteAlternative {
  model: string
  passRate: number | null
  samples: number
  estimatedCostUsd: number | null
  chosen: boolean
  note: string
}

export interface RouteDecision {
  version: 1
  id: string
  at: string
  taskClass: string
  model: string
  tier: string | null
  reason: string
  fallback: boolean
  qualityFloorPct: number | null
  ab: { enabled: boolean; bucket: number; arm: 'control' | 'treatment'; challenger: string | null }
  alternatives: RouteAlternative[]
  evidence: { goldenRuns: number; receipts: number; perModel: ModelMeasurement[] }
  estimatedCostUsd: number | null
  baselineCostUsd: number | null
  savingPct: number | null
}

export interface ReceiptRegression {
  blocked: boolean
  reason: string
  modelPassRate: number | null
  baselinePassRate: number | null
  limit: number
}

export interface Receipt {
  version: 1
  id: string
  at: string
  routeId: string | null
  taskClass: string
  model: string
  taskId: string | null
  agent: string | null
  tokensIn: number
  tokensOut: number
  price: ModelPrice
  costUsd: number
  baselineModel: string
  baselinePrice: ModelPrice | null
  baselineCostUsd: number
  savingPct: number
  durationMs: number
  outcome: 'success' | 'failed' | 'unknown'
  regression: ReceiptRegression | null
  ledgerId: string | null
}

export class PriceStore {
  constructor(
    readonly filePath: string,
    readonly seedFile: string,
  ) {}

  async read(): Promise<PriceCatalog> {
    const maxBytes = byteLimitFromEnv('AGENT_ENV_PRICE_CATALOG_MAX_BYTES', 1024 * 1024)
    try {
      const raw = await readTextFileCapped(this.filePath, maxBytes, 'AGENT_ENV_PRICE_CATALOG_MAX_BYTES')
      if (raw === null) throw new Error('missing price catalog')
      return normalizeCatalog(JSON.parse(raw), this.filePath)
    } catch (error) {
      if (error instanceof FileTooLargeError) throw error
      // First read: copy the shipped tiers, then use them.
      try {
        const seedRaw = await readTextFileCapped(this.seedFile, maxBytes, 'AGENT_ENV_PRICE_CATALOG_MAX_BYTES')
        if (seedRaw === null) throw new Error('missing seed catalog')
        const seed = JSON.parse(seedRaw) as unknown
        const catalog = normalizeCatalog(seed, this.filePath)
        await this.write(catalog)
        return catalog
      } catch (seedError) {
        if (seedError instanceof FileTooLargeError) throw seedError
        return {
          version: 1,
          baselineModel: '',
          models: {},
          updatedAt: new Date(0).toISOString(),
        }
      }
    }
  }

  private async write(catalog: PriceCatalog): Promise<void> {
    await ensureDir(dirname(this.filePath))
    await writeFileAtomic(this.filePath, `${JSON.stringify(catalog, null, 2)}\n`)
  }

  async saveModel(input: {
    model: string
    inputPerMTok: number
    outputPerMTok: number
    tier?: string
    note?: string
    baseline?: boolean
  }): Promise<PriceCatalog> {
    const current = await this.read()
    const models = {
      ...current.models,
      [input.model]: {
        inputPerMTok: input.inputPerMTok,
        outputPerMTok: input.outputPerMTok,
        ...(input.tier ? { tier: input.tier } : {}),
        ...(input.note ? { note: input.note } : {}),
      },
    }
    const catalog: PriceCatalog = {
      version: 1,
      baselineModel: input.baseline ? input.model : current.baselineModel || input.model,
      models,
      updatedAt: new Date().toISOString(),
    }
    await this.write(catalog)
    return catalog
  }

  /** Cost in USD: tokens at the unit price, per one million tokens. */
  static cost(price: ModelPrice, tokensIn: number, tokensOut: number): number {
    return (tokensIn / 1_000_000) * price.inputPerMTok + (tokensOut / 1_000_000) * price.outputPerMTok
  }
}

function normalizeCatalog(raw: unknown, where: string): PriceCatalog {
  if (!raw || typeof raw !== 'object') throw new Error(`${where} is not a price catalog`)
  const value = raw as Partial<PriceCatalog>
  const models: Record<string, ModelPrice> = {}
  for (const [name, price] of Object.entries(value.models ?? {})) {
    if (!price || typeof price !== 'object') continue
    const entry = price as ModelPrice
    if (typeof entry.inputPerMTok !== 'number' || typeof entry.outputPerMTok !== 'number') continue
    if (entry.inputPerMTok < 0 || entry.outputPerMTok < 0) continue
    models[name] = {
      inputPerMTok: entry.inputPerMTok,
      outputPerMTok: entry.outputPerMTok,
      ...(typeof entry.tier === 'string' ? { tier: entry.tier } : {}),
      ...(typeof entry.note === 'string' ? { note: entry.note } : {}),
    }
  }
  const names = Object.keys(models)
  const baselineModel = typeof value.baselineModel === 'string' && models[value.baselineModel] ? value.baselineModel : (names[0] ?? '')
  return {
    version: 1,
    baselineModel,
    models,
    updatedAt: typeof value.updatedAt === 'string' ? value.updatedAt : new Date(0).toISOString(),
  }
}

export class RouteStore {
  private writeQueue: Promise<void> = Promise.resolve()
  readonly maxBytes: number

  constructor(
    readonly filePath: string,
    options?: { maxBytes?: number },
  ) {
    this.maxBytes = journalMaxBytes(ROUTES_JOURNAL_LIMIT, options?.maxBytes)
  }

  async append(decision: Omit<RouteDecision, 'version' | 'id' | 'at'>): Promise<RouteDecision> {
    const record: RouteDecision = {
      version: 1,
      id: `rte_${randomBytes(8).toString('hex')}`,
      at: new Date().toISOString(),
      ...decision,
    }
    this.writeQueue = this.writeQueue
      .catch(() => undefined)
      .then(async () => {
        await appendJsonlLine(this.filePath, JSON.stringify(record), {
          lockName: 'routing-routes',
          envName: ROUTES_JOURNAL_LIMIT.envName,
          defaultBytes: ROUTES_JOURNAL_LIMIT.defaultBytes,
          maxBytes: this.maxBytes,
        })
      })
    await this.writeQueue.catch(() => undefined)
    return record
  }

  private async parseAll(): Promise<{ routes: RouteDecision[]; skippedLines: number }> {
    await this.writeQueue.catch(() => undefined)
    let raw = ''
    try {
      raw = (await readTextFileCapped(
        this.filePath,
        this.maxBytes,
        'AGENT_ENV_ROUTE_JOURNAL_MAX_BYTES',
      )) ?? ''
    } catch (error) {
      if (error instanceof FileTooLargeError) throw error
      return { routes: [], skippedLines: 0 }
    }
    const routes: RouteDecision[] = []
    let skippedLines = 0
    for (const line of raw.split('\n')) {
      const trimmed = line.trim()
      if (!trimmed) continue
      try {
        const parsed = JSON.parse(trimmed) as RouteDecision
        if (!parsed || typeof parsed.id !== 'string' || typeof parsed.model !== 'string') {
          skippedLines += 1
          continue
        }
        routes.push({ ...parsed, version: 1 })
      } catch {
        skippedLines += 1
      }
    }
    return { routes, skippedLines }
  }

  async list(limit = 20): Promise<{ routes: RouteDecision[]; total: number; skippedLines: number; file: string }> {
    const { routes, skippedLines } = await this.parseAll()
    return {
      routes: [...routes].reverse().slice(0, Math.max(1, Math.min(limit, 200))),
      total: routes.length,
      skippedLines,
      file: this.filePath,
    }
  }

  async get(id: string): Promise<RouteDecision | null> {
    const { routes } = await this.parseAll()
    return routes.find((route) => route.id === id) ?? null
  }
}

export interface ReceiptInput {
  routeId: string | null
  taskClass: string
  model: string
  taskId: string | null
  agent: string | null
  tokensIn: number
  tokensOut: number
  price: ModelPrice
  baselineModel: string
  baselinePrice: ModelPrice | null
  durationMs: number
  outcome: 'success' | 'failed' | 'unknown'
  regression: ReceiptRegression | null
  ledgerId: string | null
}

export class ReceiptStore {
  private writeQueue: Promise<void> = Promise.resolve()
  readonly maxBytes: number

  constructor(
    readonly filePath: string,
    options?: { maxBytes?: number },
  ) {
    this.maxBytes = journalMaxBytes(RECEIPTS_JOURNAL_LIMIT, options?.maxBytes)
  }

  async append(input: ReceiptInput): Promise<{ receipt: Receipt; stored: boolean; error?: string }> {
    const costUsd = PriceStore.cost(input.price, input.tokensIn, input.tokensOut)
    const baselineCostUsd = input.baselinePrice
      ? PriceStore.cost(input.baselinePrice, input.tokensIn, input.tokensOut)
      : costUsd
    const savingPct = baselineCostUsd > 0 ? ((baselineCostUsd - costUsd) / baselineCostUsd) * 100 : 0
    const receipt: Receipt = {
      version: 1,
      id: `rcp_${randomBytes(8).toString('hex')}`,
      at: new Date().toISOString(),
      routeId: input.routeId,
      taskClass: input.taskClass,
      model: input.model,
      taskId: input.taskId,
      agent: input.agent,
      tokensIn: input.tokensIn,
      tokensOut: input.tokensOut,
      price: input.price,
      costUsd,
      baselineModel: input.baselineModel,
      baselinePrice: input.baselinePrice,
      baselineCostUsd,
      savingPct,
      durationMs: input.durationMs,
      outcome: input.outcome,
      regression: input.regression,
      ledgerId: input.ledgerId,
    }
    let error: string | undefined
    this.writeQueue = this.writeQueue
      .catch(() => undefined)
      .then(async () => {
        await appendJsonlLine(this.filePath, JSON.stringify(receipt), {
          lockName: 'routing-receipts',
          envName: RECEIPTS_JOURNAL_LIMIT.envName,
          defaultBytes: RECEIPTS_JOURNAL_LIMIT.defaultBytes,
          maxBytes: this.maxBytes,
        })
      })
    try {
      await this.writeQueue
    } catch (caught) {
      error = caught instanceof Error ? caught.message : String(caught)
    }
    return { receipt, stored: !error, ...(error ? { error } : {}) }
  }

  private async parseAll(): Promise<{ receipts: Receipt[]; skippedLines: number }> {
    await this.writeQueue.catch(() => undefined)
    let raw = ''
    try {
      raw = (await readTextFileCapped(
        this.filePath,
        this.maxBytes,
        'AGENT_ENV_RECEIPT_JOURNAL_MAX_BYTES',
      )) ?? ''
    } catch (error) {
      if (error instanceof FileTooLargeError) throw error
      return { receipts: [], skippedLines: 0 }
    }
    const receipts: Receipt[] = []
    let skippedLines = 0
    for (const line of raw.split('\n')) {
      const trimmed = line.trim()
      if (!trimmed) continue
      try {
        const parsed = JSON.parse(trimmed) as Receipt
        if (!parsed || typeof parsed.id !== 'string' || typeof parsed.costUsd !== 'number') {
          skippedLines += 1
          continue
        }
        receipts.push({
          ...parsed,
          version: 1,
          taskId: typeof parsed.taskId === 'string' ? parsed.taskId : null,
          agent: typeof parsed.agent === 'string' ? parsed.agent : null,
        })
      } catch {
        skippedLines += 1
      }
    }
    return { receipts, skippedLines }
  }

  async list(filter: { taskClass?: string; limit?: number } = {}): Promise<{
    receipts: Receipt[]
    total: number
    skippedLines: number
    file: string
  }> {
    const { receipts, skippedLines } = await this.parseAll()
    const matched = filter.taskClass
      ? receipts.filter((receipt) => receipt.taskClass === filter.taskClass)
      : receipts
    return {
      receipts: [...matched].reverse().slice(0, Math.max(1, Math.min(filter.limit ?? 20, 200))),
      total: matched.length,
      skippedLines,
      file: this.filePath,
    }
  }

  async all(): Promise<Receipt[]> {
    return (await this.parseAll()).receipts
  }

  /** Every receipt with the torn lines counted, which the product metrics show. */
  async allWithSkipped(): Promise<{ receipts: Receipt[]; skippedLines: number }> {
    return this.parseAll()
  }
}
