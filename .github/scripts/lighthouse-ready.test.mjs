import assert from 'node:assert/strict'
import test from 'node:test'
import { waitForSite } from './lighthouse-ready.mjs'

function probe(...responses) {
  const delays = []
  const run = waitForSite('https://example.invalid/', async () => {
    const [status, retry] = responses.shift()
    return new Response(null, { status, headers: retry ? { 'Retry-After': retry } : {} })
  }, async ms => { delays.push(ms) })
  return { run, delays }
}

test('ready site needs no retry', async () => {
  const { run, delays } = probe([200])
  await run
  assert.deepEqual(delays, [])
})

test('honors server seconds and backs off on malformed headers', async () => {
  const { run, delays } = probe([429, '45'], [429, 'bad'], [429, '0'], [200])
  await run
  assert.deepEqual(delays, [45000, 60000, 120000])
})

test('never retries early if server asks for a later date or budget runs out', async () => {
  for (const sequence of [[[429, 'Wed, 01 Jan 2098 00:00:00 GMT']], [[429, '250'], [429, '120']]]) {
    const { run, delays } = probe(...sequence)
    await assert.rejects(run, /HTTP 429/)
    assert.equal(delays.length, sequence.length - 1)
  }
})

test('persistent throttling fails after five attempts', async () => {
  const { run, delays } = probe([429], [429], [429], [429], [429])
  await assert.rejects(run, /HTTP 429/)
  assert.deepEqual(delays, [30000, 60000, 120000, 120000])
})

test('redirects and other HTTP failures fail immediately', async () => {
  for (const status of [301, 403, 503]) {
    const { run, delays } = probe([status])
    await assert.rejects(run, new RegExp(String(status)))
    assert.deepEqual(delays, [])
  }
})
