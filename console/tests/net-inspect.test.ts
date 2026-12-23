/**
 * Stage 14 tests: SSRF-safe DNS record and TLS certificate inspector.
 *
 * Run from console/:
 *   npx tsx tests/net-inspect.test.ts
 */
import assert from 'node:assert/strict'

import {
  inspectDns,
  inspectNetworkTarget,
  inspectTls,
  isNetInspectTarget,
  validatePublicHostname,
} from '../agent-env-mcp-server/src/lib/net-inspect.js'

async function run(): Promise<void> {
  // 1. Prefix and hostname validation
  assert.equal(isNetInspectTarget('dns:example.com'), true)
  assert.equal(isNetInspectTarget('tls:example.com:443'), true)
  assert.equal(isNetInspectTarget('https://example.com'), false)

  assert.equal(validatePublicHostname('example.com'), 'example.com')
  assert.equal(validatePublicHostname('Sub.Example.COM.'), 'sub.example.com')
  assert.equal(validatePublicHostname('localhost'), null)
  assert.equal(validatePublicHostname('service.local'), null)
  assert.equal(validatePublicHostname('db.internal'), null)
  assert.equal(validatePublicHostname('127.0.0.1'), null)
  assert.equal(validatePublicHostname('bad host'), null)

  // 2. DNS lookup filters private/reserved IPs
  const dnsRes = await inspectDns('example.com', {
    dnsResolver: {
      resolve4: async () => ['93.184.216.34', '10.0.0.1', '127.0.0.1'],
      resolve6: async () => ['2606:2800:220:1:248:1893:25c8:1946'],
      resolveCname: async () => [],
      resolveMx: async () => [
        { exchange: 'mx2.example.com', priority: 20 },
        { exchange: 'mx1.example.com', priority: 10 },
      ],
      resolveTxt: async () => [['v=spf1 ', 'include:example.com']],
      resolveNs: async () => ['ns1.example.com'],
    },
  })
  assert.equal(dnsRes.ok, true)
  if (dnsRes.ok) {
    assert.deepEqual(dnsRes.records.a, ['93.184.216.34'])
    assert.equal(dnsRes.filteredPrivateCount, 2)
    assert.equal(dnsRes.records.mx[0]?.exchange, 'mx1.example.com')
    assert.deepEqual(dnsRes.records.txt, ['v=spf1 include:example.com'])
    assert.deepEqual(dnsRes.records.ns, ['ns1.example.com'])
  }

  // 3. TLS SSRF guard refuses private IP BEFORE opening socket
  let connectorCalls = 0
  const tlsBlocked = await inspectTls('example.com', {
    lookupHost: async () => [{ address: '10.0.0.5', family: 4 }],
    tlsConnector: async () => {
      connectorCalls += 1
      throw new Error('must not be called')
    },
  })
  assert.equal(tlsBlocked.ok, false)
  assert.equal(connectorCalls, 0)
  if (!tlsBlocked.ok) assert.match(tlsBlocked.error, /SSRF blocked/)

  // 4. TLS happy path
  const future = new Date(Date.now() + 45 * 86_400_000).toUTCString()
  const tlsOk = await inspectNetworkTarget('tls:example.com:8443', {
    lookupHost: async () => [{ address: '93.184.216.34', family: 4 }],
    tlsConnector: async ({ host, port, servername }) => {
      assert.equal(host, '93.184.216.34')
      assert.equal(port, 8443)
      assert.equal(servername, 'example.com')
      return {
        authorized: true,
        authorizationError: null,
        protocol: 'TLSv1.3',
        cipher: 'TLS_AES_256_GCM_SHA384',
        subject: { CN: 'example.com' },
        issuer: { O: 'Test CA' },
        validFrom: new Date(Date.now() - 86_400_000).toUTCString(),
        validTo: future,
        subjectAltName: 'DNS:example.com, DNS:www.example.com',
        fingerprint256: 'AA:BB:CC',
      }
    },
  })
  assert.equal(tlsOk.ok, true)
  if (tlsOk.ok && tlsOk.mode === 'tls_inspect') {
    assert.equal(tlsOk.authorized, true)
    assert.equal(tlsOk.protocol, 'TLSv1.3')
    assert.equal(tlsOk.expired, false)
    assert.ok(tlsOk.daysRemaining !== null && tlsOk.daysRemaining >= 43)
    assert.deepEqual(tlsOk.subjectAltNames, ['DNS:example.com', 'DNS:www.example.com'])
  }

  // 5. Invalid hostname & unsupported scheme
  const localRefused = await inspectNetworkTarget('tls:localhost')
  assert.equal(localRefused.ok, false)

  const badScheme = await inspectNetworkTarget('ssh:example.com')
  assert.equal(badScheme.ok, false)

  console.log('PASS net-inspect tests (hostname validation, DNS private-IP filtering, TLS SSRF pin, TLS cert metadata)')
}

await run()
