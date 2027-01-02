import { readFile } from 'node:fs/promises'
import { setTimeout as sleep } from 'node:timers/promises'
import { pathToFileURL } from 'node:url'

import { createLimiter, fetchWithRetry, parseRetryAfter, retryDelay } from '../../scripts/lib/http-retry.mjs'

const budget = 360_000
const readyLimit = createLimiter(1)

/*
  R612: readiness now uses the shared bounded 429 retry helper
  (scripts/lib/http-retry.mjs). A 200 means ready; 429 is retried with
  exponential backoff and Retry-After within a six-minute budget; any other
  status fails at once. The retry count and waits are logged so the job log
  shows why it waited.
*/
export async function waitForSite(url, request = fetch, pause = sleep, options = {}) {
  const response = await fetchWithRetry(
    url,
    { signal: AbortSignal.timeout(15_000), redirect: 'manual' },
    {
      maxAttempts: 5,
      baseDelayMs: 30_000,
      maxDelayMs: 120_000,
      totalBudgetMs: budget,
      maxRetryAfterMs: budget,
      limit: readyLimit,
      request,
      pause,
      onRetry: ({ delay }) => {
        console.log(`HTTP 429. Waiting ${Math.ceil(delay / 1000)} seconds before checking again.`)
      },
      ...options,
    },
  )
  await response.body?.cancel()
  if (response.status === 200) return
  throw new Error(`Lighthouse readiness HTTP ${response.status}`)
}

export { parseRetryAfter, retryDelay }

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const config = JSON.parse(await readFile(new URL('../../lighthouserc.json', import.meta.url), 'utf8'))
  await waitForSite(config.ci.collect.url[0])
}
