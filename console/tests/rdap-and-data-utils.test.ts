/**
 * Stage 25 tests: RDAP domain/IP registration (`rdap:`) with private-IP SSRF
 * guard, plus CSV/JSON/YAML/CIDR developer toolkit utilities.
 *
 * Run from console/:
 *   npx tsx tests/rdap-and-data-utils.test.ts
 */
import assert from 'node:assert/strict'

import { runDevUtility, runDevUtilityAsync } from '../agent-env-mcp-server/src/lib/dev-toolkit.js'
import {
  inspectNetworkTarget,
  inspectRdap,
  isNetInspectTarget,
  type NetInspectOptions,
} from '../agent-env-mcp-server/src/lib/net-inspect.js'

function mockRdap(body: unknown, status = 200): NetInspectOptions {
  return {
    timeoutMs: 5_000,
    resolveHost: async () => [{ address: '93.184.216.34', family: 4 }],
    transport: async () => ({
      status,
      statusText: status >= 200 && status < 300 ? 'OK' : 'Error',
      headers: { 'content-type': 'application/rdap+json' },
      body: Buffer.from(JSON.stringify(body), 'utf8'),
    }),
  }
}

async function run(): Promise<void> {
  // 1. RDAP domain & IP
  assert.equal(isNetInspectTarget('rdap:github.com'), true)

  const domainRes = await inspectRdap(
    'github.com',
    mockRdap({
      handle: '12345_DOMAIN_COM-VRSN',
      ldhName: 'GITHUB.COM',
      status: ['client delete prohibited', 'client transfer prohibited'],
      nameservers: [{ ldhName: 'dns1.p08.nsone.net' }],
      secureDNS: { delegationSigned: true },
      events: [
        { eventAction: 'registration', eventDate: '2007-10-09T18:20:50Z' },
        { eventAction: 'expiration', eventDate: '2028-10-09T18:20:50Z' },
      ],
      entities: [
        { roles: ['registrar'], vcardArray: ['vcard', [['fn', {}, 'text', 'MarkMonitor Inc.']]] },
      ],
    }),
  )
  assert.equal(domainRes.ok, true)
  if (domainRes.ok) {
    assert.equal(domainRes.kind, 'domain')
    assert.equal(domainRes.registrar, 'MarkMonitor Inc.')
    assert.equal(domainRes.dnssecSigned, true)
    assert.equal(domainRes.nameservers[0], 'dns1.p08.nsone.net')
    assert.equal(domainRes.events.registration, '2007-10-09T18:20:50Z')
  }

  const ipRes = await inspectNetworkTarget(
    'rdap:93.184.216.34',
    mockRdap({
      handle: 'NET-93-184-216-0-1',
      name: 'EDGECAST',
      country: 'US',
      startAddress: '93.184.216.0',
      endAddress: '93.184.216.255',
    }),
  )
  assert.equal(ipRes.ok, true)
  if (ipRes.ok && ipRes.mode === 'rdap') {
    assert.equal(ipRes.kind, 'ip')
    assert.equal(ipRes.country, 'US')
  }

  // Private IPs & localhost must be refused
  const privIp = await inspectRdap('10.0.0.1')
  assert.equal(privIp.ok, false)
  if (!privIp.ok) assert.match(privIp.error, /SSRF blocked/)
  assert.equal((await inspectRdap('127.0.0.1')).ok, false)
  assert.equal((await inspectRdap('localhost')).ok, false)

  // 2. csv_to_json & json_to_csv round-trip
  const c2j = runDevUtility({
    op: 'csv_to_json',
    text: 'name,note\n"Alice, A","said ""hi"""\nBob,ok\n',
  })
  assert.equal(c2j.ok, true)
  if (c2j.ok) {
    const rows = c2j.rows as Array<Record<string, string>>
    assert.equal(rows.length, 2)
    assert.equal(rows[0]?.name, 'Alice, A')
    assert.equal(rows[0]?.note, 'said "hi"')

    const j2c = runDevUtility({ op: 'json_to_csv', data: rows })
    assert.equal(j2c.ok, true)
    if (j2c.ok) assert.match(String(j2c.csv), /"Alice, A"/)
  }

  // 3. yaml_to_json
  const y2j = runDevUtility({
    op: 'yaml_to_json',
    text: `# sample\nname: mcp-aio\nport: 8080\nenabled: true\ntags:\n  - mcp\n  - hub\ndb:\n  host: localhost\n  pool: 5\n`,
  })
  assert.equal(y2j.ok, true)
  if (y2j.ok) {
    const val = y2j.value as Record<string, unknown>
    assert.equal(val.name, 'mcp-aio')
    assert.equal(val.port, 8080)
    assert.equal(val.enabled, true)
    assert.deepEqual(val.tags, ['mcp', 'hub'])
    assert.deepEqual(val.db, { host: 'localhost', pool: 5 })
  }

  // 4. ip_cidr
  const cidr = runDevUtility({ op: 'ip_cidr', cidr: '192.168.10.50/24', containsIp: '192.168.10.99' })
  assert.equal(cidr.ok, true)
  if (cidr.ok) {
    assert.equal(cidr.network, '192.168.10.0')
    assert.equal(cidr.broadcast, '192.168.10.255')
    assert.equal(cidr.usableHosts, 254)
    assert.equal(cidr.isPrivate, true)
    assert.equal(cidr.contains, true)
  }
  const cidrOut = runDevUtility({ op: 'ip_cidr', cidr: '192.168.10.0/24', containsIp: '10.0.0.1' })
  assert.equal(cidrOut.ok, true)
  if (cidrOut.ok) assert.equal(cidrOut.contains, false)
  const cidr32 = runDevUtility({ op: 'ip_cidr', cidr: '8.8.8.8/32' })
  assert.equal(cidr32.ok, true)
  if (cidr32.ok) assert.equal(cidr32.usableHosts, 1)
  const cidr31 = runDevUtility({ op: 'ip_cidr', cidr: '10.0.0.0/31' })
  assert.equal(cidr31.ok, true)
  if (cidr31.ok) assert.equal(cidr31.usableHosts, 2)

  // 5. regex_test runs in a bounded worker so a catastrophic pattern cannot hang the event loop.
  const startedAt = Date.now()
  const pathological = await runDevUtilityAsync({
    op: 'regex_test',
    pattern: '^(a+)+$',
    text: 'a'.repeat(12000) + 'b',
    flags: 'g',
  })
  assert.equal(pathological.ok, false)
  if (!pathological.ok) assert.match(pathological.error, /exceeded 250 ms/)
  assert.ok(Date.now() - startedAt < 2000, 'pathological regex must be stopped by the worker timeout')
  const normalRegex = await runDevUtilityAsync({
    op: 'regex_test',
    pattern: 'mcp-[0-9]+',
    text: 'mcp-1 mcp-22',
    flags: 'g',
  })
  assert.equal(normalRegex.ok, true)
  if (normalRegex.ok) assert.equal(normalRegex.count, 2)

  console.log('PASS rdap-and-data-utils tests (RDAP domain/IP/SSRF, csv_to_json, json_to_csv, yaml_to_json, ip_cidr, regex timeout)')
}

await run()
