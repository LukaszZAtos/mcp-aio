import { readFile } from 'node:fs/promises'
import { setTimeout as sleep } from 'node:timers/promises'
import { pathToFileURL } from 'node:url'

const budget = 300_000

function retryDelay(header, attempt) {
  const value = header?.trim()
  const seconds = /^\d+$/.test(value) ? Number(value) : null
  const date = value && seconds === null ? Date.parse(value) : NaN
  const requested = seconds !== null ? seconds * 1000 : Number.isFinite(date) ? date - Date.now() : 0
  return Math.max(30_000 * 2 ** attempt, requested)
}

export async function waitForSite(url, request = fetch, pause = sleep) {
  let remaining = budget
  for (let attempt = 0; attempt < 4; attempt++) {
    const response = await request(url, { signal: AbortSignal.timeout(15_000), redirect: 'manual' })
    await response.body?.cancel()
    if (response.status === 200) return
    if (response.status !== 429) throw new Error(`Lighthouse readiness HTTP ${response.status}`)
    const delay = retryDelay(response.headers.get('retry-after'), attempt)
    if (attempt === 3 || delay > remaining) {
      throw new Error('HTTP 429 persists or Retry-After exceeds the remaining wait budget')
    }
    console.log(`HTTP 429. Waiting ${Math.ceil(delay / 1000)} seconds before checking again.`)
    remaining -= delay
    await pause(delay)
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const config = JSON.parse(await readFile(new URL('../../lighthouserc.json', import.meta.url), 'utf8'))
  await waitForSite(config.ci.collect.url[0])
}
