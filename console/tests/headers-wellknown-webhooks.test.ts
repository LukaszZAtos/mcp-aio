/**
 * Stage 16 tests: HTTP security headers grading (`headers:`), `.well-known`
 * discovery (`wellknown:`), and Google Chat / PagerDuty / ntfy webhook formats.
 *
 * Run from console/:
 *   npx tsx tests/headers-wellknown-webhooks.test.ts
 */
import assert from 'node:assert/strict'

import {
  inspectHttpHeaders,
  inspectNetworkTarget,
  inspectWellKnown,
  isNetInspectTarget,
  type NetInspectOptions,
} from '../agent-env-mcp-server/src/lib/net-inspect.js'
import { formatWebhookBodyForUrl } from '../agent-env-mcp-server/src/store/webhooks.js'

type Responder = (url: URL) => { status: number; headers?: Record<string, string>; body: string }

function mockHttp(responder: Responder): NetInspectOptions {
  return {
    timeoutMs: 5_000,
    resolveHost: async () => [{ address: '93.184.216.34', family: 4 }],
    transport: async (url) => {
      const res = responder(url)
      return {
        status: res.status,
        statusText: res.status >= 200 && res.status < 300 ? 'OK' : 'Error',
        headers: res.headers ?? { 'content-type': 'text/plain' },
        body: Buffer.from(res.body, 'utf8'),
      }
    },
  }
}

async function run(): Promise<void> {
  assert.equal(isNetInspectTarget('headers:https://example.com'), true)
  assert.equal(isNetInspectTarget('wellknown:example.com'), true)

  // 1. A+ security headers
  const full = await inspectHttpHeaders(
    'https://example.com',
    mockHttp(() => ({
      status: 200,
      headers: {
        'strict-transport-security': 'max-age=63072000; includeSubDomains',
        'content-security-policy': "default-src 'self'",
        'x-content-type-options': 'nosniff',
        'x-frame-options': 'DENY',
        'referrer-policy': 'no-referrer',
        'permissions-policy': 'geolocation=()',
        'cross-origin-opener-policy': 'same-origin',
        server: 'caddy',
        'content-type': 'text/html',
      },
      body: 'ok',
    })),
  )
  assert.equal(full.ok, true)
  if (full.ok) {
    assert.equal(full.score, 100)
    assert.equal(full.grade, 'A+')
    assert.equal(full.missing.length, 0)
    assert.equal(full.server, 'caddy')
  }

  // 2. F security headers (none present)
  const bare = await inspectNetworkTarget(
    'headers:https://bare.example.com',
    mockHttp(() => ({ status: 200, headers: {}, body: 'hi' })),
  )
  assert.equal(bare.ok, true)
  if (bare.ok && bare.mode === 'http_headers') {
    assert.equal(bare.score, 0)
    assert.equal(bare.grade, 'F')
    assert.equal(bare.missing.length, 7)
  }

  // 3. Invalid URL
  const badUrl = await inspectHttpHeaders('ftp://example.com')
  assert.equal(badUrl.ok, false)

  // 4. well-known discovery (bare hostname + robots + security.txt + OIDC)
  const wk = await inspectWellKnown(
    'example.com',
    mockHttp((url) => {
      if (url.pathname === '/robots.txt') {
        return {
          status: 200,
          body: 'User-agent: *\nDisallow: /admin\nAllow: /public\nSitemap: https://example.com/sitemap.xml\n',
        }
      }
      if (url.pathname === '/.well-known/security.txt') {
        return {
          status: 200,
          body: 'Contact: mailto:sec@example.com\nExpires: 2027-01-01T00:00:00Z\nPolicy: https://example.com/sec\n',
        }
      }
      if (url.pathname === '/.well-known/openid-configuration') {
        return {
          status: 200,
          headers: { 'content-type': 'application/json' },
          body: JSON.stringify({
            issuer: 'https://example.com',
            authorization_endpoint: 'https://example.com/oauth/authorize',
            token_endpoint: 'https://example.com/oauth/token',
            jwks_uri: 'https://example.com/.well-known/jwks.json',
            scopes_supported: ['openid', 'profile'],
          }),
        }
      }
      return { status: 404, body: '' }
    }),
  )
  assert.equal(wk.ok, true)
  if (wk.ok) {
    assert.equal(wk.origin, 'https://example.com')
    assert.equal(wk.robots.present, true)
    assert.equal(wk.robots.disallowCount, 1)
    assert.equal(wk.robots.allowCount, 1)
    assert.deepEqual(wk.robots.sitemaps, ['https://example.com/sitemap.xml'])
    assert.equal(wk.securityTxt.present, true)
    assert.deepEqual(wk.securityTxt.contact, ['mailto:sec@example.com'])
    assert.equal(wk.oidc.present, true)
    assert.equal(wk.oidc.source, 'openid-configuration')
    assert.equal(wk.oidc.issuer, 'https://example.com')
  }

  // Invalid well-known host
  const badWk = await inspectWellKnown('localhost')
  assert.equal(badWk.ok, false)

  // 5. Webhook formatters: Google Chat, PagerDuty, ntfy, and generic passthrough
  const ev = { name: 'approval.expired', description: 'Approval #42 timed out' } as const
  const genericPayload = { event: ev.name, detail: ev.description }

  const gchat = JSON.parse(
    formatWebhookBodyForUrl('https://chat.googleapis.com/v1/spaces/ABC/messages?key=k', genericPayload, ev),
  ) as { text: string }
  assert.match(gchat.text, /approval\.expired/)

  const pd = JSON.parse(
    formatWebhookBodyForUrl('https://events.pagerduty.com/v2/enqueue?routing_key=rk123', genericPayload, ev),
  ) as { routing_key: string; event_action: string; payload: { summary: string } }
  assert.equal(pd.routing_key, 'rk123')
  assert.equal(pd.event_action, 'trigger')
  assert.match(pd.payload.summary, /approval\.expired/)

  const ntfy = JSON.parse(
    formatWebhookBodyForUrl('https://ntfy.sh/mcp-alerts', genericPayload, ev),
  ) as { topic: string; title: string; message: string }
  assert.equal(ntfy.topic, 'mcp-alerts')
  assert.match(ntfy.title, /approval\.expired/)
  assert.equal(ntfy.message, ev.description)

  const generic = JSON.parse(
    formatWebhookBodyForUrl('https://example.com/hook', genericPayload, ev),
  ) as typeof genericPayload
  assert.deepEqual(generic, genericPayload)

  console.log('PASS headers-wellknown-webhooks tests (headers A+/F, well-known robots/security/OIDC, Google Chat/PagerDuty/ntfy webhooks)')
}

await run()
