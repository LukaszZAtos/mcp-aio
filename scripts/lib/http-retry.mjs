/*
  R612: bounded retry for live-site checks that meet HTTP 429.

  GitHub Actions runners share a small set of IP addresses, so the live site
  sometimes answers 429 to a check while a normal browser gets 200. This helper
  keeps the same checks and the same pass/fail rules, and only adds a bounded
  retry around a rate-limited request:

  - HTTP 429 is retried with exponential backoff (base * 2^attempt, capped).
  - A Retry-After header (seconds or HTTP date) is respected and can only make
    the wait longer; the check never retries earlier than the server asked.
  - The number of attempts, the single wait and the total retry budget are
    bounded. A Retry-After or backoff beyond the budget fails at once with a
    readable error, so a lasting limit still fails the job.
  - Other statuses (404, 403, 500, ...) are returned unchanged and are not
    retried.
  - A shared limiter keeps parallel requests below a small cap so the checks
    do not cause the limit they handle.
*/
import { setTimeout as sleep } from 'node:timers/promises'

export const RETRY_DEFAULTS = {
  maxAttempts: 6,
  baseDelayMs: 2000,
  maxDelayMs: 30000,
  totalBudgetMs: 240000,
  maxRetryAfterMs: 120000,
  retryStatuses: [429],
  retryNetworkErrors: false,
  maxConcurrent: 2,
}

export class HttpRetryError extends Error {
  constructor(message, { status, attempts, url } = {}) {
    super(message)
    this.name = 'HttpRetryError'
    this.status = status
    this.attempts = attempts
    this.url = url === undefined ? undefined : String(url)
  }
}

/**
 * Retry-After as milliseconds: delta-seconds or an HTTP date. Null if absent or malformed.
 * @param {string | null | undefined} value
 * @param {number} [now]
 * @returns {number | null}
 */
export function parseRetryAfter(value, now = Date.now()) {
  if (typeof value !== 'string') return null
  const trimmed = value.trim()
  if (trimmed === '') return null
  if (/^\d+$/.test(trimmed)) return Number(trimmed) * 1000
  const date = Date.parse(trimmed)
  if (!Number.isFinite(date)) return null
  return Math.max(0, date - now)
}

/**
 * Wait before the next attempt: the larger of exponential backoff and Retry-After.
 * @param {number} attempt
 * @param {number | null} [retryAfterMs]
 * @param {{ baseDelayMs?: number, maxDelayMs?: number }} [options]
 * @returns {number}
 */
export function retryDelay(attempt, retryAfterMs = null, options = {}) {
  const baseDelayMs = options.baseDelayMs ?? RETRY_DEFAULTS.baseDelayMs
  const maxDelayMs = options.maxDelayMs ?? RETRY_DEFAULTS.maxDelayMs
  const backoff = Math.min(maxDelayMs, baseDelayMs * 2 ** Math.max(0, attempt))
  return Math.max(backoff, retryAfterMs ?? 0)
}

/**
 * Run at most maxConcurrent tasks at the same time; the rest wait in order.
 * @param {number} [maxConcurrent]
 * @returns {<T>(task: () => Promise<T> | T) => Promise<T>}
 */
export function createLimiter(maxConcurrent = RETRY_DEFAULTS.maxConcurrent) {
  const limit = Math.max(1, Math.floor(Number.isFinite(maxConcurrent) ? maxConcurrent : 1))
  let active = 0
  const queue = []
  const next = () => {
    while (active < limit && queue.length > 0) {
      const job = queue.shift()
      active += 1
      Promise.resolve()
        .then(job.task)
        .then(job.resolve, job.reject)
        .finally(() => {
          active -= 1
          next()
        })
    }
  }
  return function runLimited(task) {
    return new Promise((resolve, reject) => {
      queue.push({ task, resolve, reject })
      next()
    })
  }
}

function seconds(ms) {
  return `${Math.ceil(ms / 1000)} s`
}

/**
 * fetch with a bounded retry on HTTP 429 (and any other retryStatuses).
 * Returns the response for every non-retryable status, including 4xx/5xx.
 * Throws HttpRetryError when the limit persists after the last attempt, when
 * Retry-After exceeds maxRetryAfterMs, or when the next wait exceeds the
 * remaining total budget. Network errors propagate unchanged.
 *
 * Options: maxAttempts, baseDelayMs, maxDelayMs, totalBudgetMs,
 * maxRetryAfterMs, retryStatuses, retryNetworkErrors, limit, request, pause,
 * now, onRetry, timeoutMs.
 * @param {string | URL} url
 * @param {RequestInit & { timeoutMs?: number }} [init]
 * @param {Record<string, any>} [options]
 * @returns {Promise<Response>}
 */
export async function fetchWithRetry(url, init = {}, options = {}) {
  const config = { ...RETRY_DEFAULTS, ...options }
  const request = config.request ?? globalThis.fetch
  const pause = config.pause ?? sleep
  const now = config.now ?? Date.now
  const limit = config.limit ?? ((task) => task())
  const retryStatuses = config.retryStatuses ?? RETRY_DEFAULTS.retryStatuses
  const { timeoutMs, ...requestInit } = init
  let attempt = 0
  let spent = 0

  for (;;) {
    const signal = timeoutMs ? AbortSignal.timeout(timeoutMs) : requestInit.signal
    let response
    try {
      response = await limit(() => request(url, { ...requestInit, signal }))
    } catch (error) {
      // Optional: treat a connection error (DNS, timeout, reset) like a 429.
      if (!config.retryNetworkErrors) throw error
      const attemptNumber = attempt + 1
      const delay = retryDelay(attempt, null, config)
      if (attemptNumber >= config.maxAttempts) {
        throw new HttpRetryError(
          `${String(url)} failed after ${attemptNumber} attempt(s): ${error instanceof Error ? error.message : String(error)}`,
          { attempts: attemptNumber, url },
        )
      }
      const remaining = config.totalBudgetMs - spent
      if (delay > remaining) {
        throw new HttpRetryError(
          `network error persists at ${String(url)}: the next wait of ${seconds(delay)} exceeds the remaining retry budget of ${seconds(Math.max(0, remaining))}`,
          { attempts: attemptNumber, url },
        )
      }
      config.onRetry?.({ attempt: attemptNumber, delay, status: 0, retryAfterMs: null, url: String(url) })
      spent += delay
      await pause(delay)
      attempt = attemptNumber
      continue
    }
    if (!retryStatuses.includes(response.status)) return response

    const attemptNumber = attempt + 1
    const retryAfterMs = parseRetryAfter(response.headers?.get?.('retry-after'), now())
    const delay = retryDelay(attempt, retryAfterMs, config)
    const fail = async (message) => {
      await response.body?.cancel?.().catch(() => {})
      return new HttpRetryError(message, { status: response.status, attempts: attemptNumber, url })
    }

    if (attemptNumber >= config.maxAttempts) {
      throw await fail(`${String(url)} answered HTTP ${response.status} after ${attemptNumber} attempt(s)`)
    }
    if (retryAfterMs !== null && retryAfterMs > config.maxRetryAfterMs) {
      throw await fail(
        `${String(url)} answered HTTP ${response.status} with Retry-After ${seconds(retryAfterMs)}, above the ${seconds(config.maxRetryAfterMs)} limit`,
      )
    }
    const remaining = config.totalBudgetMs - spent
    if (delay > remaining) {
      throw await fail(
        `HTTP ${response.status} persists at ${String(url)}: the next wait of ${seconds(delay)} exceeds the remaining retry budget of ${seconds(Math.max(0, remaining))}`,
      )
    }
    config.onRetry?.({ attempt: attemptNumber, delay, status: response.status, retryAfterMs, url: String(url) })
    await response.body?.cancel?.().catch(() => {})
    spent += delay
    await pause(delay)
    attempt = attemptNumber
  }
}
