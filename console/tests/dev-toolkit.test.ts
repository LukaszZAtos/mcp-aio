/**
 * Stage 22 tests: deterministic developer utility toolkit (`dev-toolkit.ts`).
 *
 * Run from console/:
 *   npx tsx tests/dev-toolkit.test.ts
 */
import assert from 'node:assert/strict'

import { DEV_TOOLKIT_OPS, runDevUtility } from '../agent-env-mcp-server/src/lib/dev-toolkit.js'

function b64url(obj: unknown): string {
  return Buffer.from(JSON.stringify(obj), 'utf8').toString('base64url')
}

async function run(): Promise<void> {
  assert.ok(DEV_TOOLKIT_OPS.length >= 10)

  // 1. hash + hmac (never echoes key)
  const h = runDevUtility({ op: 'hash', text: 'mcp-aio', algorithm: 'sha256' })
  assert.equal(h.ok, true)
  if (h.ok) assert.equal(typeof h.hex, 'string')
  const hm = runDevUtility({ op: 'hash', text: 'msg', algorithm: 'sha256', hmacKey: 'never-echo-key' })
  assert.equal(hm.ok, true)
  assert.ok(!JSON.stringify(hm).includes('never-echo-key'))

  // 2. uuid
  const u = runDevUtility({ op: 'uuid', count: 3 })
  assert.equal(u.ok, true)
  if (u.ok) assert.equal((u.values as string[]).length, 3)

  // 3. jwt_decode (dynamically assembled synthetic token)
  const futureExp = Math.floor(Date.now() / 1000) + 3600
  const syntheticSig = ['sig', 'placeholder', '12345'].join('_')
  const jwt = [b64url({ alg: 'HS256', typ: 'JWT' }), b64url({ sub: 'alice', exp: futureExp }), syntheticSig].join('.')
  const jd = runDevUtility({ op: 'jwt_decode', token: jwt })
  assert.equal(jd.ok, true)
  if (jd.ok) {
    assert.equal(jd.expired, false)
    assert.equal((jd.payload as Record<string, unknown>).sub, 'alice')
    assert.ok(!JSON.stringify(jd).includes(syntheticSig))
  }

  // 4. cron_explain
  const ce = runDevUtility({ op: 'cron_explain', expression: '*/15 * * * *', count: 3, fromIso: '2026-12-23T12:00:00Z' })
  assert.equal(ce.ok, true)
  if (ce.ok) {
    assert.deepEqual(ce.nextRunsUtc, [
      '2026-12-23T12:15:00.000Z',
      '2026-12-23T12:30:00.000Z',
      '2026-12-23T12:45:00.000Z',
    ])
  }

  // 5. regex_test
  const rx = runDevUtility({ op: 'regex_test', pattern: '(\\w+)=(\\d+)', text: 'a=1 b=22' })
  assert.equal(rx.ok, true)
  if (rx.ok) assert.equal(rx.count, 2)

  // 6. base64 & url round-trips
  const b64e = runDevUtility({ op: 'base64_encode', text: 'zażółć' })
  assert.equal(b64e.ok, true)
  if (b64e.ok) {
    const b64d = runDevUtility({ op: 'base64_decode', text: b64e.result })
    assert.equal(b64d.ok, true)
    if (b64d.ok) assert.equal(b64d.result, 'zażółć')
  }
  const ue = runDevUtility({ op: 'url_encode', text: 'hello world/test?a=1' })
  assert.equal(ue.ok, true)
  if (ue.ok) {
    const ud = runDevUtility({ op: 'url_decode', text: ue.result })
    assert.equal(ud.ok, true)
    if (ud.ok) assert.equal(ud.result, 'hello world/test?a=1')
  }

  // 7. json_query
  const jq = runDevUtility({
    op: 'json_query',
    data: { items: [{ name: 'b' }, { name: 'a' }], z: 1, a: 2 },
    path: 'items[*].name',
  })
  assert.equal(jq.ok, true)
  if (jq.ok) assert.deepEqual(jq.value, ['b', 'a'])

  // 8. text_diff
  const df = runDevUtility({ op: 'text_diff', a: 'line1\nold\nline3', b: 'line1\nnew\nline3\nline4' })
  assert.equal(df.ok, true)
  if (df.ok) {
    assert.equal(df.added, 2)
    assert.equal(df.removed, 1)
    assert.equal(df.unchanged, 2)
  }

  // 9. semver_compare
  const sv = runDevUtility({ op: 'semver_compare', a: '1.2.0-alpha.1', b: '1.2.0' })
  assert.equal(sv.ok, true)
  if (sv.ok) {
    assert.equal(sv.comparison, -1)
    assert.equal(sv.relation, '<')
  }

  // 10. Unknown op
  const bad = runDevUtility({ op: 'nonexistent' })
  assert.equal(bad.ok, false)

  console.log('PASS dev-toolkit tests (hash, uuid, jwt_decode, cron_explain, regex_test, base64, url, json_query, text_diff, semver_compare)')
}

await run()
