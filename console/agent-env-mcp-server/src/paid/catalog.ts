/**
 * R116 (L5): optional price metadata for paid tools.
 *
 * The catalog lives in a small JSON file in `AGENT_ENV_HOME`
 * (`AGENT_ENV_PAID_TOOLS_FILE`). It is off by default: with
 * `AGENT_ENV_PAID_TOOLS_ENABLED=0` nothing reads the file and every tool keeps
 * its old behaviour. No tool is added to `tools/list`; a tool that is listed in
 * the catalog gets `_meta.paid` with its maximum price, currency and validity
 * period, so an agent sees the price before the call.
 */
import { readFileSync } from 'node:fs'
import { readFile } from 'node:fs/promises'

export interface PaidToolPrice {
  tool: string
  /** Maximum price of one call in `currency`. */
  maxAmount: number
  /** ISO 4217 code, upper case (for example USD). */
  currency: string
  /** ISO timestamp after which this price is no longer valid. */
  validUntil: string
  /** Optional ISO timestamp before which this price is not valid yet. */
  validFrom?: string
  /** Optional provider name, shown in metadata and receipts. */
  provider?: string
}

export interface PaidToolCatalog {
  version: 1
  prices: Map<string, PaidToolPrice>
  skipped: number
}

export interface PaidPriceMetadata {
  maxAmount: number
  currency: string
  validUntil: string
  validFrom?: string
  provider?: string
}

const CURRENCY_RE = /^[A-Z]{3}$/
const MAX_AMOUNT_LIMIT = 1_000_000

function parseIso(value: unknown): string | null {
  if (typeof value !== 'string') return null
  const trimmed = value.trim()
  if (!trimmed) return null
  const ms = Date.parse(trimmed)
  if (!Number.isFinite(ms)) return null
  return new Date(ms).toISOString()
}

function parseEntry(tool: string, raw: unknown): PaidToolPrice | null {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null
  const value = raw as Record<string, unknown>
  const maxAmount = typeof value.maxAmount === 'number' ? value.maxAmount : Number.NaN
  if (!Number.isFinite(maxAmount) || maxAmount <= 0 || maxAmount > MAX_AMOUNT_LIMIT) return null
  const currency = typeof value.currency === 'string' ? value.currency.trim().toUpperCase() : ''
  if (!CURRENCY_RE.test(currency)) return null
  const validUntil = parseIso(value.validUntil)
  if (!validUntil) return null
  const validFromRaw = value.validFrom === undefined ? undefined : parseIso(value.validFrom)
  if (value.validFrom !== undefined && !validFromRaw) return null
  const provider =
    typeof value.provider === 'string' && value.provider.trim() ? value.provider.trim().slice(0, 80) : undefined
  return {
    tool,
    maxAmount,
    currency,
    validUntil,
    ...(validFromRaw ? { validFrom: validFromRaw } : {}),
    ...(provider ? { provider } : {}),
  }
}

export function parsePaidToolCatalog(raw: string): PaidToolCatalog {
  const prices = new Map<string, PaidToolPrice>()
  let skipped = 0
  let parsed: unknown
  try {
    parsed = JSON.parse(raw)
  } catch {
    return { version: 1, prices, skipped: 1 }
  }
  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
    return { version: 1, prices, skipped: 1 }
  }
  const tools = (parsed as { tools?: unknown }).tools
  if (!tools || typeof tools !== 'object' || Array.isArray(tools)) {
    return { version: 1, prices, skipped: 1 }
  }
  for (const [tool, value] of Object.entries(tools as Record<string, unknown>)) {
    const name = tool.trim()
    const entry = name ? parseEntry(name, value) : null
    if (entry) prices.set(name, entry)
    else skipped += 1
  }
  return { version: 1, prices, skipped }
}

/** Async read for the guard. A missing or damaged file is an empty catalog. */
export async function loadPaidToolCatalog(filePath: string): Promise<PaidToolCatalog> {
  try {
    const raw = await readFile(filePath, 'utf8')
    return parsePaidToolCatalog(raw)
  } catch {
    return { version: 1, prices: new Map(), skipped: 0 }
  }
}

/** Sync read used only to add `_meta.paid` to tools/list when enabled. */
export function loadPaidToolCatalogSync(filePath: string): PaidToolCatalog {
  try {
    const raw = readFileSync(filePath, 'utf8')
    return parsePaidToolCatalog(raw)
  } catch {
    return { version: 1, prices: new Map(), skipped: 0 }
  }
}

export function priceMetadata(price: PaidToolPrice): PaidPriceMetadata {
  return {
    maxAmount: price.maxAmount,
    currency: price.currency,
    validUntil: price.validUntil,
    ...(price.validFrom ? { validFrom: price.validFrom } : {}),
    ...(price.provider ? { provider: price.provider } : {}),
  }
}

/** Price for one tool, or null when the tool is not paid. */
export function paidPriceFor(filePath: string, tool: string): PaidToolPrice | null {
  return loadPaidToolCatalogSync(filePath).prices.get(tool) ?? null
}
