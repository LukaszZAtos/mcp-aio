/**
 * R116 (L5): preflight for paid tool calls.
 *
 * There is no wallet, no payment key and no automatic payment in the server.
 * The guard only prices a call, checks limits, asks for a one-time operator
 * consent and turns a provider's 402/MPP/x402 challenge into an explicit
 * `payment_required` answer. A refused call never reaches the handler, so no
 * network request leaves the process. A 402 challenge is never charged to the
 * budget; only a successful paid call is recorded as `budgetCharged: true`.
 *
 * Audit receipts contain the tool, amount, currency, consent and result, with
 * a hashed caller and parameter fingerprint. They never contain arguments,
 * headers, raw tokens or provider keys.
 */
import { appendFile, readFile } from 'node:fs/promises'
import { dirname, join } from 'node:path'

import type { ServerContext } from '@modelcontextprotocol/server'

import type { Config } from '../config.js'
import { guardCall, type GuardDecision } from '../budget/guard.js'
import { withLock } from '../lib/lock.js'
import { ensureDir } from '../lib/fsx.js'
import {
  ElicitationUrlError,
  urlElicitation,
  validateElicitationUrl,
} from '../lib/elicitation.js'
import { redactText } from '../lib/redact.js'
import { failCode, okJson, type ToolTextResult } from '../lib/result.js'
import {
  clientSupportsElicitationMode,
  isModernRequest,
  mrtrCodec,
  mrtrDigest,
} from '../irreversible/mrtr.js'
import { statusOf, type BudgetEnvelope, type EnvelopeStatus } from '../store/budgets.js'
import {
  computeParamsHash,
  extractToolTarget,
} from '../store/policies.js'
import type { Receipt } from '../store/routing.js'
import { BudgetStore } from '../store/budgets.js'
import { ReceiptStore } from '../store/routing.js'
import { loadPaidToolCatalog, priceMetadata, type PaidToolPrice } from './catalog.js'
import { hashPaidCaller, PaidConsentStore, type PaidConsentRefusalReason } from './consents.js'

export type PaidReceiptResult = 'reserved' | 'paid' | 'payment_required' | 'refused' | 'error'

export interface PaidReceipt {
  version: 1
  id: string
  at: string
  tool: string
  amount: number
  currency: string
  consentId: string | null
  consentGrantedBy: string | null
  paramsHash: string
  callerHash: string
  taskId: string | null
  taskClass?: string | null
  agent: string | null
  provider: string | null
  result: PaidReceiptResult
  reason: string | null
  budgetCharged: boolean
  ownerPid?: number
}

export interface PaidAllowedContext {
  price: PaidToolPrice
  consentId: string
  consentGrantedBy: string
  paramsHash: string
  callerHash: string
  taskId: string | null
  taskClass?: string | null
  agent: string | null
  now: number
}

export type PaidPreflightResult =
  | { allowed: true; paid: false }
  | { allowed: true; paid: true; context: PaidAllowedContext }
  | { allowed: false; paid: true; response: ToolTextResult; receipt: PaidReceipt }

export interface PaidChallengeTerms {
  scheme: string
  amount: number
  currency: string
  maxAmount: number
  network: string | null
  resource: string | null
  description: string | null
  expiresAt: string | null
  terms: Array<Record<string, unknown>>
}

export interface PaymentRequiredPayload {
  ok: false
  code: 'PAYMENT_REQUIRED'
  message: string
  hint: string
  next_step: string
  payment_required: PaidChallengeTerms & {
    tool: string
    provider: string | null
    autoPay: false
    paid: false
    budgetCharged: false
  }
}

export class PaidReceiptStore {
  private writeQueue: Promise<void> = Promise.resolve()

  constructor(readonly filePath: string) {}

  async init(): Promise<void> {
    await ensureDir(dirname(this.filePath))
  }

  append(input: Omit<PaidReceipt, 'version' | 'id' | 'at'> & { id?: string; at?: string }): PaidReceipt {
    const record: PaidReceipt = {
      version: 1,
      id: input.id ?? `prc_${Date.now().toString(36)}${Math.random().toString(16).slice(2, 10)}`,
      at: input.at ?? new Date().toISOString(),
      tool: input.tool,
      amount: input.amount,
      currency: input.currency,
      consentId: input.consentId,
      consentGrantedBy: input.consentGrantedBy,
      paramsHash: input.paramsHash,
      callerHash: input.callerHash,
      taskId: input.taskId,
      taskClass: input.taskClass ?? null,
      agent: input.agent,
      provider: input.provider,
      result: input.result,
      reason: input.reason,
      budgetCharged: input.budgetCharged,
      ...(input.result === 'reserved' ? { ownerPid: process.pid } : {}),
    }
    this.writeQueue = this.writeQueue
      .catch(() => undefined)
      .then(async () => {
        await ensureDir(dirname(this.filePath))
        await appendFile(this.filePath, `${JSON.stringify(record)}\n`, 'utf8')
      })
    return record
  }

  async waitForPending(): Promise<void> {
    await this.writeQueue
  }

  async all(): Promise<{ receipts: PaidReceipt[]; skippedLines: number }> {
    const { receipts, skippedLines } = await this.readJournal()
    return { receipts: receipts.filter(row => row.result !== 'reserved'), skippedLines }
  }

  // A consent is single use. Its final receipt supersedes its reservation
  // even when a different server process reads the journal after restart.
  async budgetEntries(): Promise<PaidReceipt[]> {
    const { receipts, skippedLines } = await this.readJournal()
    if (skippedLines) throw new Error('Cannot verify paid budget from incomplete receipt journal')
    const settled = new Set(receipts.filter(row => row.result !== 'reserved').map(row => row.consentId))
    return receipts.filter(row => row.result !== 'reserved' || !settled.has(row.consentId))
  }

  async pendingReservations() {
    return (await this.budgetEntries())
      .filter(row => row.result === 'reserved')
      .map(({ id, at, tool, amount, currency, ownerPid }) => ({
        id, at, tool, amount, currency, ownerPid: ownerPid ?? null,
      }))
  }

  // Local operator only. A timeout or restart is not evidence that the
  // provider did not charge. Require an explicit outcome for a single record.
  async reconcile(id: string, outcome: 'charged' | 'not-charged'): Promise<PaidReceipt> {
    return withLock(join(dirname(this.filePath), '.locks'), 'paid-admission', async () => {
      const { receipts, skippedLines } = await this.readJournal()
      if (skippedLines) throw new Error('Cannot reconcile an incomplete receipt journal')
      const matches = receipts.filter(row => row.id === id && row.result === 'reserved')
      const entry = matches[0]
      if (matches.length !== 1 || !entry?.consentId) throw new Error('Expected one reservation with a consent')
      const related = receipts.filter(row => row.consentId === entry.consentId)
      if (related.filter(row => row.result === 'reserved').length !== 1) throw new Error('Ambiguous reservation')
      const final = related.filter(row => row.result !== 'reserved')
      if (final.length === 1 && final[0]!.reason === 'operator_' + outcome) return final[0]!
      if (final.length) throw new Error('Reservation already settled')
      if (entry.ownerPid !== undefined) {
        try {
          process.kill(entry.ownerPid, 0)
          throw new Error('Reservation owner is still running')
        } catch (error) {
          if ((error as NodeJS.ErrnoException).code !== 'ESRCH') throw error
        }
      }
      const charged = outcome === 'charged'
      const receipt = this.append({
        ...entry, id: undefined, at: new Date().toISOString(),
        result: charged ? 'paid' : 'error', budgetCharged: charged, reason: 'operator_' + outcome,
      })
      await this.waitForPending()
      return receipt
    })
  }

  // Compete with recovery under the same lock, without keeping the lock
  // during any provider request. Never double-charge a repeated completion.
  async settle(input: Parameters<PaidReceiptStore['append']>[0]): Promise<PaidReceipt> {
    return withLock(join(dirname(this.filePath), '.locks'), 'paid-admission', async () => {
      const entries = await this.budgetEntries()
      const existing = entries.find(row => row.consentId === input.consentId && row.result !== 'reserved')
      if (existing) {
        if (existing.result !== input.result) throw new Error('Conflicting paid call outcome')
        return existing
      }
      const record = this.append(input)
      await this.waitForPending()
      return record
    })
  }

  private async readJournal(): Promise<{ receipts: PaidReceipt[]; skippedLines: number }> {
    await this.waitForPending()
    let raw = ''
    try {
      raw = await readFile(this.filePath, 'utf8')
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== 'ENOENT') throw error
      return { receipts: [], skippedLines: 0 }
    }
    const receipts: PaidReceipt[] = []
    let skippedLines = 0
    for (const line of raw.split('\n')) {
      const trimmed = line.trim()
      if (!trimmed) continue
      try {
        const parsed = JSON.parse(trimmed) as PaidReceipt
        if (!parsed || typeof parsed !== 'object' || typeof parsed.id !== 'string' || typeof parsed.tool !== 'string' ||
          !['reserved', 'paid', 'payment_required', 'refused', 'error'].includes(parsed.result) ||
          !Number.isFinite(parsed.amount) || parsed.amount < 0 || typeof parsed.currency !== 'string' ||
          parsed.budgetCharged !== (parsed.result === 'paid') ||
          (parsed.result !== 'refused' && (typeof parsed.consentId !== 'string' || !parsed.consentId)) ||
          (parsed.ownerPid !== undefined && (!Number.isSafeInteger(parsed.ownerPid) || parsed.ownerPid <= 0))) {
          skippedLines += 1
          continue
        }
        receipts.push({ ...parsed, version: 1 })
      } catch {
        skippedLines += 1
      }
    }
    return { receipts, skippedLines }
  }
}

function paidSpendForEnvelope(envelope: BudgetEnvelope, receipts: PaidReceipt[], currency: string): number {
  let sum = 0
  for (const receipt of receipts) {
    if (receipt.result !== 'reserved' && !(receipt.budgetCharged && receipt.result === 'paid')) continue
    if (receipt.currency !== currency) continue
    if (envelope.scope === 'agent') {
      if (receipt.agent === envelope.ref) sum += receipt.amount
    } else if (envelope.scope === 'project') {
      if (receipt.taskClass === envelope.ref) sum += receipt.amount
    } else if (envelope.scope === 'task' || envelope.scope === 'run') {
      if (receipt.taskId === envelope.ref) sum += receipt.amount
    }
  }
  return sum
}

function envelopeStatuses(
  envelopes: BudgetEnvelope[],
  receipts: Receipt[],
  paidReceipts: PaidReceipt[],
  currency: string,
): EnvelopeStatus[] {
  return envelopes.map((envelope) => {
    const base = statusOf(envelope, receipts)
    const extra = paidSpendForEnvelope(envelope, paidReceipts, currency)
    if (extra <= 0) return base
    const spendUsd = base.spendUsd + extra
    const usedPct = envelope.limitUsd > 0 ? (spendUsd / envelope.limitUsd) * 100 : null
    const tokenPct = envelope.limitTokens > 0 ? (base.spendTokens / envelope.limitTokens) * 100 : null
    const worst = Math.max(usedPct ?? 0, tokenPct ?? 0)
    const state = worst >= envelope.hardStopPct ? 'stop' : worst >= envelope.degradeAtPct ? 'degrade' : 'ok'
    return {
      ...base,
      spendUsd,
      usedPct,
      remainingUsd: Math.max(0, envelope.limitUsd - spendUsd),
      state,
    }
  })
}

function matchingEnvelopes(
  envelopes: BudgetEnvelope[],
  input: { taskId: string | null; agent: string | null; taskClass: string | null },
): BudgetEnvelope[] {
  return envelopes.filter((envelope) => {
    if (envelope.scope === 'agent') return input.agent ? envelope.ref === input.agent : false
    if (envelope.scope === 'project') return input.taskClass ? envelope.ref === input.taskClass : false
    return input.taskId ? envelope.ref === input.taskId : false
  })
}

function publicCaller(caller: string): string {
  return caller.trim()
}

async function refusal(
  price: PaidToolPrice,
  receiptBase: { paramsHash: string; callerHash: string; taskId: string | null; agent: string | null; now: number },
  code: string,
  message: string,
  hint: string,
  reason: string,
  store: PaidReceiptStore,
): Promise<PaidPreflightResult> {
  const receipt = store.append({
    tool: price.tool,
    amount: price.maxAmount,
    currency: price.currency,
    consentId: null,
    consentGrantedBy: null,
    paramsHash: receiptBase.paramsHash,
    callerHash: receiptBase.callerHash,
    taskId: receiptBase.taskId,
    agent: receiptBase.agent,
    provider: price.provider ?? null,
    result: 'refused',
    reason,
    budgetCharged: false,
    at: new Date(receiptBase.now).toISOString(),
  })
  await store.waitForPending()
  const response = failCode(code, message, hint)
  try {
    response.structuredContent = JSON.parse(response.content[0]?.text ?? '{}') as Record<string, unknown>
  } catch {
    // Keep the text result even if the body is not JSON.
  }
  return {
    allowed: false,
    paid: true,
    response,
    receipt,
  }
}

export function consentGrantHint(tool: string, price: PaidToolPrice, paramsHash: string): string {
  return `Ask the operator for one-time consent: agent-env-mcp --paid-consent grant --tool ${tool} --amount ${price.maxAmount} --currency ${price.currency} --params ${paramsHash} --caller <caller-id> --ttl 10m --by operator. Nothing is paid automatically.`
}

/**
 * Price, limits and consent before the handler runs. When the switch is off
 * or the tool is not in the catalog, the call is an ordinary unpaid call.
 */
export async function preflightPaidCall(input: {
  config: Config
  tool: string
  args: Record<string, unknown>
  caller: string
  taskId?: string | null
  agent?: string | null
  taskClass?: string | null
  now?: number
}): Promise<PaidPreflightResult> {
  const { config, tool, args } = input
  if (!config.paidToolsEnabled) return { allowed: true, paid: false }
  const catalog = await loadPaidToolCatalog(config.paidToolsFile)
  const price = catalog.prices.get(tool)
  if (!price) return { allowed: true, paid: false }

  const now = input.now ?? Date.now()
  const taskId = input.taskId?.trim() || null
  const agent = input.agent?.trim() || null
  const taskClass = input.taskClass?.trim() || null
  const paramsHash = computeParamsHash(tool, extractToolTarget(tool, args), args)
  const callerHash = hashPaidCaller(publicCaller(input.caller))
  const store = new PaidReceiptStore(config.paidReceiptsFile)
  const base = { paramsHash, callerHash, taskId, agent, now }

  const priceValidUntil = Date.parse(price.validUntil)
  if (!Number.isFinite(priceValidUntil)) {
    return refusal(
      price,
      base,
      'PAID_PRICE_INVALID',
      `The price metadata for paid tool "${tool}" has no valid validity date. The call was not started.`,
      'Fix the price metadata (maxAmount, currency, validUntil) in the paid tools catalog.',
      'price_invalid',
      store,
    )
  }
  if (price.validFrom) {
    const from = Date.parse(price.validFrom)
    if (Number.isFinite(from) && now < from) {
      return refusal(
        price,
        base,
        'PAID_PRICE_NOT_YET_VALID',
        `The price for paid tool "${tool}" is not valid before ${price.validFrom}. The call was not started.`,
        'Wait for the price validity period to start or update the paid tools catalog.',
        'price_not_yet_valid',
        store,
      )
    }
  }
  if (now >= priceValidUntil) {
    return refusal(
      price,
      base,
      'PAID_PRICE_EXPIRED',
      `The price metadata for paid tool "${tool}" expired at ${price.validUntil}. The call was not started.`,
      'Update the price and validity period in the paid tools catalog before calling the tool.',
      'price_expired',
      store,
    )
  }
  const wantedCurrency = config.paidCurrency.toUpperCase()
  if (price.currency !== wantedCurrency) {
    return refusal(
      price,
      base,
      'PAID_CURRENCY_MISMATCH',
      `Paid tool "${tool}" is priced in ${price.currency}, but the limit is set in ${wantedCurrency}. The call was not started.`,
      `Set AGENT_ENV_PAID_CURRENCY=${price.currency} or use a tool priced in ${wantedCurrency}.`,
      'currency_mismatch',
      store,
    )
  }
  if (price.maxAmount > config.paidMaxAmount) {
    return refusal(
      price,
      base,
      'PAID_LIMIT_EXCEEDED',
      `Paid tool "${tool}" costs up to ${price.maxAmount} ${price.currency} per call, above the limit of ${config.paidMaxAmount} ${price.currency} (AGENT_ENV_PAID_MAX_AMOUNT). The call was not started.`,
      `Raise AGENT_ENV_PAID_MAX_AMOUNT above ${price.maxAmount} or use a cheaper tool.`,
      'limit_exceeded',
      store,
    )
  }

  // Serialize only admission, never provider I/O or elicitation.
  return withLock(join(dirname(config.paidReceiptsFile), '.locks'), 'paid-admission', async (): Promise<PaidPreflightResult> => {
    // Include outstanding reservations in the same currency.
    const budgets = new BudgetStore(config.budgetsFile, config.budgetsJournalFile)
    const receiptsStore = new ReceiptStore(config.receiptsFile)
    const [catalogBudgets, receipts, paidReceipts] = await Promise.all([
      budgets.read(),
      receiptsStore.all(),
      store.budgetEntries(),
    ])
    const envelopes = matchingEnvelopes(Object.values(catalogBudgets.envelopes), { taskId, agent, taskClass })
    const statuses = envelopeStatuses(envelopes, receipts, paidReceipts, wantedCurrency)
    const decision: GuardDecision = guardCall({
      statuses,
      estimateUsd: price.maxAmount,
      estimateTokens: 0,
      taskId,
      agent,
    })
    if (!decision.allowed) {
      return refusal(
        price,
        base,
        'PAID_BUDGET_EXCEEDED',
        `Paid tool "${tool}" costs up to ${price.maxAmount} ${price.currency}; ${decision.reason ?? 'the budget hard stop was reached'}. The call was not started and no request was sent.`,
        'Raise the envelope with budget_set, lower the price or use a cheaper tool; the call will be refused again until the hard stop clears.',
        'budget_exceeded',
        store,
      )
    }

    const consents = new PaidConsentStore(config.paidConsentsFile)
    const consentDecision = await consents.consume({
      tool,
      amount: price.maxAmount,
      currency: price.currency,
      paramsHash,
      caller: publicCaller(input.caller),
      now,
    })
    if (!consentDecision.ok || !consentDecision.consent) {
      const reason: PaidConsentRefusalReason = consentDecision.reason ?? 'no_consent'
      return refusal(
        price,
        base,
        'PAID_CONSENT_REQUIRED',
        `Paid tool "${tool}" (up to ${price.maxAmount} ${price.currency}) needs a one-time operator consent; reason: ${reason}. The call was not started and no request was sent.`,
        consentGrantHint(tool, price, paramsHash),
        reason,
        store,
      )
    }

    if (envelopes.length) {
      store.append({
        tool, amount: price.maxAmount, currency: price.currency,
        consentId: consentDecision.consent.id, consentGrantedBy: consentDecision.consent.grantedBy,
        paramsHash, callerHash, taskId, taskClass, agent, provider: price.provider ?? null,
        result: 'reserved', reason: null, budgetCharged: false, at: new Date(now).toISOString(),
      })
      await store.waitForPending()
    }

    return {
      allowed: true,
      paid: true,
      context: {
        price,
        consentId: consentDecision.consent.id,
        consentGrantedBy: consentDecision.consent.grantedBy,
        paramsHash,
        callerHash,
        taskId,
        taskClass,
        agent,
        now,
      },
    }
  })
}

function sanitizeText(value: unknown, limit = 200): string | null {
  if (typeof value !== 'string') return null
  const clean = redactText(value)
    .replace(/[\u0000-\u001f\u007f]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
  return clean ? clean.slice(0, limit) : null
}

function sanitizeAmount(value: unknown): number | null {
  const number = typeof value === 'number' ? value : typeof value === 'string' ? Number(value) : Number.NaN
  if (!Number.isFinite(number) || number < 0 || number > 1_000_000) return null
  return number
}

function sanitizeTerms(raw: unknown): Array<Record<string, unknown>> {
  if (!Array.isArray(raw)) return []
  const out: Array<Record<string, unknown>> = []
  for (const entry of raw.slice(0, 10)) {
    if (!entry || typeof entry !== 'object' || Array.isArray(entry)) continue
    const item = entry as Record<string, unknown>
    const clean: Record<string, unknown> = {}
    for (const key of [
      'scheme',
      'network',
      'asset',
      'currency',
      'amount',
      'maxAmountRequired',
      'payTo',
      'resource',
      'description',
      'maxTimeoutSeconds',
      'validUntil',
      'expiresAt',
    ]) {
      const value = item[key]
      if (typeof value === 'number' && Number.isFinite(value)) clean[key] = value
      else if (typeof value === 'string') {
        const text = sanitizeText(value)
        if (text) clean[key] = text
      }
    }
    if (Object.keys(clean).length > 0) out.push(clean)
  }
  return out
}

interface RawChallenge {
  scheme: string
  amount: number | null
  currency: string | null
  network: string | null
  resource: string | null
  description: string | null
  expiresAt: string | null
  terms: Array<Record<string, unknown>>
  /** R150: provider checkout/authorization URL; only used after URL validation. */
  url: string | null
}

const CHALLENGE_URL_KEYS = [
  'url',
  'checkoutUrl',
  'checkout_url',
  'paymentUrl',
  'payment_url',
  'authorizationUrl',
  'authorization_url',
  'approvalUrl',
  'approval_url',
  'verification_uri_complete',
  'verification_uri',
] as const

function extractChallengeUrl(body: Record<string, unknown>, first: Record<string, unknown>): string | null {
  for (const source of [body, first]) {
    for (const key of CHALLENGE_URL_KEYS) {
      const value = source[key]
      if (typeof value === 'string' && value.trim() && value.length <= 4096) return value.trim()
    }
  }
  return null
}

function schemeFromHeaders(headers: Record<string, unknown> | undefined): string {
  if (!headers) return ''
  const found: string[] = []
  for (const [key, value] of Object.entries(headers)) {
    if (!/^(www-authenticate|payment-required|mpp|x402)$/i.test(key)) continue
    const text = typeof value === 'string' ? value.toLowerCase() : Array.isArray(value) ? value.join(' ').toLowerCase() : ''
    if (text.includes('x402')) found.push('x402')
    else if (text.includes('mpp')) found.push('mpp')
    else if (text.includes('l402')) found.push('l402')
    else if (text) found.push('http_402')
  }
  return found[0] ?? ''
}

function parseBodyObject(value: unknown): Record<string, unknown> | null {
  if (value && typeof value === 'object' && !Array.isArray(value)) return value as Record<string, unknown>
  if (typeof value === 'string') {
    try {
      const parsed = JSON.parse(value) as unknown
      if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) return parsed as Record<string, unknown>
    } catch {
      return null
    }
  }
  return null
}

function extractChallenge(source: Record<string, unknown>, headers?: Record<string, unknown>): RawChallenge | null {
  const body =
    parseBodyObject(source.body) ??
    parseBodyObject(source.json) ??
    source
  const statusRaw = source.status ?? source.statusCode ?? source.httpStatus
  const status = typeof statusRaw === 'number' ? statusRaw : typeof statusRaw === 'string' ? Number(statusRaw) : Number.NaN
  const explicit = source.code === 'PAYMENT_REQUIRED' || source.payment_required !== undefined || body.payment_required !== undefined
  if (status !== 402 && !explicit) return null
  const accepts = Array.isArray(body.accepts) ? (body.accepts as unknown[]) : []
  const first =
    accepts[0] && typeof accepts[0] === 'object' && !Array.isArray(accepts[0])
      ? (accepts[0] as Record<string, unknown>)
      : ({} as Record<string, unknown>)
  const terms = sanitizeTerms(accepts.length > 0 ? accepts : body.terms)
  const headerScheme = schemeFromHeaders(headers)
  const scheme =
    headerScheme ||
    (body.x402Version !== undefined || accepts.length > 0 ? 'x402' : body.mpp !== undefined ? 'mpp' : 'http_402')
  const amount =
    sanitizeAmount(body.amount ?? body.maxAmountRequired ?? first.amount ?? first.maxAmountRequired) ?? null
  const currencyRaw =
    sanitizeText(body.currency ?? first.currency ?? first.asset, 12)?.toUpperCase() ?? null
  const network = sanitizeText(body.network ?? first.network, 80)
  const resource = sanitizeText(body.resource ?? first.resource, 200)
  const description = sanitizeText(body.description ?? first.description, 200)
  const expiresAt =
    sanitizeText(body.expiresAt ?? body.validUntil ?? first.expiresAt ?? first.validUntil, 40) ?? null
  const url = extractChallengeUrl(body, first)
  return { scheme, amount, currency: currencyRaw, network, resource, description, expiresAt, terms, url }
}

/**
 * Find a 402/MPP/x402 challenge in a provider answer. Headers are used only to
 * name the scheme; they are never copied into the answer or the audit receipt.
 */
export function detectPaymentChallenge(value: unknown): RawChallenge | null {
  if (!value || typeof value !== 'object') return null
  const obj = value as Record<string, unknown>
  if (Array.isArray(obj.content)) {
    const text = obj.content
      .filter((item): item is { type?: string; text?: string } => Boolean(item) && typeof item === 'object')
      .filter((item) => item.type === 'text' && typeof item.text === 'string')
      .map((item) => item.text as string)
      .join('\n')
    let parsed: unknown = null
    try {
      parsed = JSON.parse(text)
    } catch {
      parsed = null
    }
    if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
      const fromContent = detectPaymentChallenge(parsed)
      if (fromContent) return fromContent
    }
    if (obj.structuredContent !== undefined) return detectPaymentChallenge(obj.structuredContent)
    return null
  }
  if (obj.payment_required && typeof obj.payment_required === 'object' && !Array.isArray(obj.payment_required)) {
    const nested = obj.payment_required as Record<string, unknown>
    const extracted = extractChallenge({ ...nested, status: 402 }, undefined)
    if (extracted) return extracted
  }
  const headers =
    obj.headers && typeof obj.headers === 'object' && !Array.isArray(obj.headers)
      ? (obj.headers as Record<string, unknown>)
      : undefined
  return extractChallenge(obj, headers)
}

export const PAYMENT_REQUIRED_NEXT_STEP =
  'Ask the operator to pay through the provider checkout page, check the domain, then call the tool again if you want to pay through the provider. Nothing is paid automatically.'

export function paymentRequiredResult(
  tool: string,
  price: PaidToolPrice,
  challenge: RawChallenge,
  nextStep: string = PAYMENT_REQUIRED_NEXT_STEP,
): { result: ToolTextResult; payload: PaymentRequiredPayload } {
  const amount = challenge.amount !== null && challenge.amount > 0 ? challenge.amount : price.maxAmount
  const currency = challenge.currency && /^[A-Z]{3}$/.test(challenge.currency) ? challenge.currency : price.currency
  const payload: PaymentRequiredPayload = {
    ok: false,
    code: 'PAYMENT_REQUIRED',
    message: `The provider returned a payment challenge (402) for "${tool}". The server does not pay automatically.`,
    hint: 'Ask the operator to grant one-time consent for this tool, amount, currency and parameter fingerprint, then call the tool again if you want to pay through the provider.',
    next_step: nextStep,
    payment_required: {
      tool,
      scheme: challenge.scheme,
      amount,
      currency,
      maxAmount: price.maxAmount,
      network: challenge.network,
      resource: challenge.resource,
      description: challenge.description,
      expiresAt: challenge.expiresAt ?? price.validUntil,
      terms: challenge.terms,
      provider: price.provider ?? null,
      autoPay: false,
      paid: false,
      budgetCharged: false,
    },
  }
  const result = okJson(payload)
  result.isError = true
  return { result, payload }
}

function normalizeProviderResult(value: unknown): ToolTextResult {
  if (value && typeof value === 'object' && Array.isArray((value as { content?: unknown }).content)) {
    return value as ToolTextResult
  }
  if (value && typeof value === 'object') {
    const obj = value as Record<string, unknown>
    const statusRaw = obj.status ?? obj.statusCode ?? obj.httpStatus
    const status = typeof statusRaw === 'number' ? statusRaw : typeof statusRaw === 'string' ? Number(statusRaw) : Number.NaN
    if (Number.isFinite(status) && (status < 200 || status >= 300)) {
      return failCode(
        'PAID_PROVIDER_ERROR',
        `The paid provider answered HTTP ${status}. The call did not succeed.`,
        'Check the provider response and try again; a failed paid call is not charged to the budget.',
      )
    }
    if (obj.body !== undefined) return okJson(obj.body)
    return okJson(obj)
  }
  return okJson(value ?? {})
}

/**
 * Finish an allowed paid call: a 402 becomes `payment_required` and is not
 * charged; a successful answer is recorded as a charged receipt; an error is
 * recorded without charging the budget. One audit receipt is written for each.
 */
export interface PaidElicitationContext {
  ctx: ServerContext | undefined
  home: string
  profileId: string
  tokenId: string | null
  args: Record<string, unknown>
  allowedHosts?: readonly string[]
}

export async function completePaidCall(input: {
  config: Config
  context: PaidAllowedContext
  result: unknown
  elicitation?: PaidElicitationContext
}): Promise<{ result: ToolTextResult; receipt: PaidReceipt }> {
  const { config, context } = input
  const store = new PaidReceiptStore(config.paidReceiptsFile)
  const challenge = detectPaymentChallenge(input.result)
  if (challenge) {
    let { result } = paymentRequiredResult(context.price.tool, context.price, challenge)
    const elicitation = input.elicitation
    if (
      elicitation &&
      isModernRequest(elicitation.ctx) &&
      clientSupportsElicitationMode(elicitation.ctx, 'url')
    ) {
      if (!challenge.url) {
        result = paymentRequiredResult(
          context.price.tool,
          context.price,
          challenge,
          `The provider returned a payment challenge without a checkout URL. ${PAYMENT_REQUIRED_NEXT_STEP}`,
        ).result
      } else {
        const checked = validateElicitationUrl(challenge.url, { allowedHosts: elicitation.allowedHosts })
        if (!checked.ok) {
          result = paymentRequiredResult(
            context.price.tool,
            context.price,
            challenge,
            `${checked.message} The URL was not shown to the client. ${PAYMENT_REQUIRED_NEXT_STEP}`,
          ).result
        } else {
          try {
            const ts = Date.now()
            const digest = mrtrDigest({
              tool: context.price.tool,
              args: elicitation.args,
              profileId: elicitation.profileId,
              tokenId: elicitation.tokenId,
              ts,
            })
            const requestState = await mrtrCodec(elicitation.home).mint(
              {
                v: 1,
                tool: context.price.tool,
                digest,
                profile: elicitation.profileId,
                token: elicitation.tokenId,
                ts,
              },
              elicitation.ctx,
            )
            const payload = result.structuredContent as Record<string, unknown> | undefined
            result = urlElicitation({
              message: `Payment is required for "${context.price.tool}". Check the domain before you open the HTTPS payment page. Nothing is paid automatically.`,
              url: checked.url,
              requestState,
              allowedHosts: elicitation.allowedHosts,
              ...(payload ? { structuredContent: payload } : {}),
              ...(result._meta ? { meta: result._meta } : {}),
            }) as unknown as ToolTextResult
          } catch (error) {
            const reason =
              error instanceof ElicitationUrlError
                ? error.message
                : 'The provider challenge URL could not be used safely.'
            result = paymentRequiredResult(
              context.price.tool,
              context.price,
              challenge,
              `${reason} The URL was not shown to the client. ${PAYMENT_REQUIRED_NEXT_STEP}`,
            ).result
          }
        }
      }
    }
    const receipt = await store.settle({
      tool: context.price.tool,
      amount: context.price.maxAmount,
      currency: context.price.currency,
      consentId: context.consentId,
      consentGrantedBy: context.consentGrantedBy,
      paramsHash: context.paramsHash,
      callerHash: context.callerHash,
      taskId: context.taskId,
      taskClass: context.taskClass ?? null,
      agent: context.agent,
      provider: context.price.provider ?? null,
      result: 'payment_required',
      reason: `payment_required:${challenge.scheme}`,
      budgetCharged: false,
      at: new Date(context.now).toISOString(),
    })
    return { result, receipt }
  }
  const normalized = normalizeProviderResult(input.result)
  const failed = Boolean(normalized.isError)
  const receipt = await store.settle({
    tool: context.price.tool,
    amount: context.price.maxAmount,
    currency: context.price.currency,
    consentId: context.consentId,
    consentGrantedBy: context.consentGrantedBy,
    paramsHash: context.paramsHash,
    callerHash: context.callerHash,
    taskId: context.taskId,
    taskClass: context.taskClass ?? null,
    agent: context.agent,
    provider: context.price.provider ?? null,
    result: failed ? 'error' : 'paid',
    reason: failed ? 'provider_error' : null,
    budgetCharged: !failed,
    at: new Date(context.now).toISOString(),
  })
  return { result: normalized, receipt }
}

/**
 * One-call helper used by tests and embedders: preflight, optional execute,
 * challenge handling and the receipt in one step. `execute` is called only
 * when the preflight allows the call.
 */
export async function executePaidCall(input: {
  config: Config
  tool: string
  args: Record<string, unknown>
  caller: string
  taskId?: string | null
  agent?: string | null
  taskClass?: string | null
  now?: number
  execute: () => Promise<unknown>
}): Promise<{ result: ToolTextResult; receipt: PaidReceipt | null; requested: boolean; preflight: PaidPreflightResult }> {
  const preflight = await preflightPaidCall({
    config: input.config,
    tool: input.tool,
    args: input.args,
    caller: input.caller,
    taskId: input.taskId,
    agent: input.agent,
    taskClass: input.taskClass,
    now: input.now,
  })
  if (!preflight.allowed) {
    return { result: preflight.response, receipt: preflight.receipt, requested: false, preflight }
  }
  if (!preflight.paid) {
    const value = await input.execute()
    return { result: normalizeProviderResult(value), receipt: null, requested: true, preflight }
  }
  let value: unknown
  try {
    value = await input.execute()
  } catch (error) {
    await completePaidCall({ config: input.config, context: preflight.context, result: { isError: true, content: [] } })
    throw error
  }
  const done = await completePaidCall({ config: input.config, context: preflight.context, result: value })
  return { result: done.result, receipt: done.receipt, requested: true, preflight }
}

export { priceMetadata }
