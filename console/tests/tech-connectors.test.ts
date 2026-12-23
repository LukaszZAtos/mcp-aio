/**
 * Stage 23 tests: Hacker News (`hn:`), Stack Overflow (`so:` with real gzip
 * decompression), and Wayback Machine (`wayback:`) connectors.
 *
 * Run from console/:
 *   npx tsx tests/tech-connectors.test.ts
 */
import assert from 'node:assert/strict'
import { gzipSync } from 'node:zlib'

import { fetchWebIntel, isWebIntelTarget } from '../agent-env-mcp-server/src/lib/research-feeds.js'
import {
  fetchHackerNews,
  fetchStackOverflow,
  fetchWaybackSnapshot,
  type TechConnectorOptions,
} from '../agent-env-mcp-server/src/lib/tech-connectors.js'

type Responder = (url: URL) => { status: number; body: Buffer | string }

function mockOpts(responder: Responder): TechConnectorOptions {
  return {
    timeoutMs: 5_000,
    userAgent: 'mcp-aio-test/1.0',
    resolveHost: async () => [{ address: '93.184.216.34', family: 4 }],
    transport: async (url) => {
      const res = responder(url)
      const buf = Buffer.isBuffer(res.body) ? res.body : Buffer.from(res.body, 'utf8')
      const headers: Record<string, string> = { 'content-type': 'application/json' }
      return {
        status: res.status,
        statusText: res.status >= 200 && res.status < 300 ? 'OK' : 'Error',
        headers,
        body: buf,
      }
    },
  }
}

async function run(): Promise<void> {
  assert.equal(isWebIntelTarget('hn:top'), true)
  assert.equal(isWebIntelTarget('so:typescript generic'), true)
  assert.equal(isWebIntelTarget('wayback:https://example.com'), true)

  // 1. HN top
  const hnTop = await fetchHackerNews(
    'top',
    mockOpts((url) => {
      assert.match(url.toString(), /tags=front_page/)
      return {
        status: 200,
        body: JSON.stringify({
          hits: [{ objectID: '42', title: 'Show HN: MCP-AIO', url: 'https://example.com', author: 'pg', points: 120, num_comments: 30 }],
        }),
      }
    }),
  )
  assert.equal(hnTop.ok, true)
  if (hnTop.ok) {
    assert.equal(hnTop.kind, 'top')
    assert.equal(hnTop.items?.[0]?.title, 'Show HN: MCP-AIO')
  }

  // 2. HN item with comments
  const hnItem = await fetchWebIntel(
    'hn:item/12345',
    mockOpts(() => ({
      status: 200,
      body: JSON.stringify({
        id: 12345,
        title: 'Deep Dive',
        author: 'alice',
        points: 55,
        children: [{ author: 'bob', text: '<p>Great &amp; useful post!</p>' }],
      }),
    })),
  )
  assert.equal(hnItem.ok, true)
  assert.equal(hnItem.mode, 'hacker_news')
  if (hnItem.ok && hnItem.mode === 'hacker_news') {
    assert.equal(hnItem.item?.comments[0]?.text, 'Great & useful post!')
  }

  // 3. Stack Overflow with real gzipSync body
  const soPayload = JSON.stringify({
    items: [
      {
        question_id: 99,
        title: 'How to type &quot;generic&quot; helpers?',
        link: 'https://stackoverflow.com/q/99',
        score: 14,
        answer_count: 3,
        is_answered: true,
        tags: ['typescript'],
        creation_date: 1735000000,
      },
    ],
  })
  const soRes = await fetchStackOverflow(
    'typescript generic',
    mockOpts(() => ({ status: 200, body: gzipSync(Buffer.from(soPayload, 'utf8')) })),
  )
  assert.equal(soRes.ok, true)
  if (soRes.ok) {
    assert.equal(soRes.questions[0]?.title, 'How to type "generic" helpers?')
    assert.equal(soRes.questions[0]?.isAnswered, true)
  }

  // 4. Wayback available + unavailable
  const wbOk = await fetchWaybackSnapshot(
    'https://example.com',
    mockOpts(() => ({
      status: 200,
      body: JSON.stringify({
        archived_snapshots: {
          closest: { available: true, url: 'http://web.archive.org/web/20260101/https://example.com', timestamp: '20260101000000', status: '200' },
        },
      }),
    })),
  )
  assert.equal(wbOk.ok, true)
  if (wbOk.ok) {
    assert.equal(wbOk.available, true)
    assert.equal(wbOk.timestamp, '20260101000000')
  }

  const wbEmpty = await fetchWaybackSnapshot(
    'https://never-archived.example.com',
    mockOpts(() => ({ status: 200, body: JSON.stringify({ archived_snapshots: {} }) })),
  )
  assert.equal(wbEmpty.ok, true)
  if (wbEmpty.ok) assert.equal(wbEmpty.available, false)

  // 5. Error handling
  const badWb = await fetchWaybackSnapshot('ftp://example.com', mockOpts(() => ({ status: 200, body: '{}' })))
  assert.equal(badWb.ok, false)

  const soErr = await fetchStackOverflow('fail', mockOpts(() => ({ status: 500, body: '{}' })))
  assert.equal(soErr.ok, false)

  console.log('PASS tech-connectors tests (HN top/item, Stack Overflow gzip, Wayback available/empty, errors)')
}

await run()
