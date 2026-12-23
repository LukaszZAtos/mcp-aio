import assert from 'node:assert/strict'

import { clearPackageVerifyCache, verifyPackages } from '../agent-env-mcp-server/src/lib/package-verify.js'

const publicAddresses: Record<string, string> = {
  'registry.npmjs.org': '104.16.24.34',
  'pypi.org': '151.101.0.223',
  'api.osv.dev': '34.117.65.55',
}

const resolveHost = async (host: string) => {
  const addr = publicAddresses[host]
  assert.ok(addr, `unexpected host: ${host}`)
  return [{ address: addr, family: 4 }]
}

async function main() {
  // 1. Clean package with OSV enabled
  {
    const cache = new Map()
    clearPackageVerifyCache(cache)
    const res = await verifyPackages(
      { packages: ['safe-pkg'], ecosystem: 'npm' },
      {
        timeoutMs: 1500,
        userAgent: 'mcp-aio-test/1.0',
        osvEnabled: true,
        cache,
        resolveHost,
        transport: async (url, _addr, init) => {
          if (url.hostname === 'registry.npmjs.org') {
            return {
              status: 200,
              statusText: 'OK',
              headers: {},
              body: Buffer.from(
                JSON.stringify({
                  'dist-tags': { latest: '1.2.3' },
                  time: { '1.2.3': '2026-01-01T00:00:00.000Z' },
                  license: 'MIT',
                  repository: { url: 'https://github.com/example/safe-pkg' },
                }),
              ),
            }
          }
          if (url.hostname === 'api.osv.dev') {
            assert.equal(init.method, 'POST')
            return {
              status: 200,
              statusText: 'OK',
              headers: {},
              body: Buffer.from(JSON.stringify({ vulns: [] })),
            }
          }
          throw new Error(`unexpected URL ${url.toString()}`)
        },
      },
    )
    assert.equal(res.ok, true)
    assert.equal(res.packages[0]?.advisoryStatus, 'checked')
    assert.deepEqual(res.packages[0]?.advisories, [])
    assert.equal(res.packages[0]?.warnings.some((w) => w.includes('OSV')), false)
  }

  // 2. Vulnerable package with CVE/GHSA
  {
    const cache = new Map()
    const res = await verifyPackages(
      { packages: ['vuln-pkg'], ecosystem: 'npm', version: '1.0.0' },
      {
        timeoutMs: 1500,
        userAgent: 'mcp-aio-test/1.0',
        osvEnabled: true,
        cache,
        resolveHost,
        transport: async (url) => {
          if (url.hostname === 'registry.npmjs.org') {
            return {
              status: 200,
              statusText: 'OK',
              headers: {},
              body: Buffer.from(
                JSON.stringify({
                  'dist-tags': { latest: '2.0.0' },
                  time: { '2.0.0': '2026-01-01T00:00:00.000Z' },
                  license: 'MIT',
                  repository: { url: 'https://github.com/example/vuln-pkg' },
                }),
              ),
            }
          }
          if (url.hostname === 'api.osv.dev') {
            return {
              status: 200,
              statusText: 'OK',
              headers: {},
              body: Buffer.from(
                JSON.stringify({
                  vulns: [
                    {
                      id: 'GHSA-1234-5678-90ab',
                      aliases: ['CVE-2026-0001'],
                      summary: 'Prototype pollution in vuln-pkg',
                      database_specific: { severity: 'HIGH' },
                      affected: [{ ranges: [{ events: [{ introduced: '0' }, { fixed: '1.0.1' }] }] }],
                      references: [{ url: 'https://github.com/advisories/GHSA-1234-5678-90ab' }],
                    },
                  ],
                }),
              ),
            }
          }
          throw new Error(`unexpected URL ${url.toString()}`)
        },
      },
    )
    const entry = res.packages[0]!
    assert.equal(entry.advisoryStatus, 'checked')
    assert.equal(entry.advisories.length, 1)
    assert.equal(entry.advisories[0]?.id, 'GHSA-1234-5678-90ab')
    assert.deepEqual(entry.advisories[0]?.fixedVersions, ['1.0.1'])
    assert.ok(entry.warnings.some((w) => w.includes('GHSA-1234-5678-90ab')))
  }

  // 3. OSV outage degrades gracefully to unverified
  {
    const cache = new Map()
    const res = await verifyPackages(
      { packages: ['requests'], ecosystem: 'pypi' },
      {
        timeoutMs: 1500,
        userAgent: 'mcp-aio-test/1.0',
        osvEnabled: true,
        cache,
        resolveHost,
        transport: async (url) => {
          if (url.hostname === 'pypi.org') {
            return {
              status: 200,
              statusText: 'OK',
              headers: {},
              body: Buffer.from(
                JSON.stringify({
                  info: {
                    version: '2.32.0',
                    license: 'Apache-2.0',
                    project_urls: { Source: 'https://github.com/psf/requests' },
                  },
                }),
              ),
            }
          }
          return { status: 503, statusText: 'Service Unavailable', headers: {}, body: Buffer.from('') }
        },
      },
    )
    const entry = res.packages[0]!
    assert.equal(res.ok, true)
    assert.equal(entry.exists, true)
    assert.equal(entry.advisoryStatus, 'unverified')
    assert.deepEqual(entry.advisories, [])
  }

  // 4. osvEnabled: false skips OSV completely
  {
    const cache = new Map()
    let osvCalled = false
    const res = await verifyPackages(
      { packages: ['zod'], ecosystem: 'npm' },
      {
        timeoutMs: 1500,
        userAgent: 'mcp-aio-test/1.0',
        osvEnabled: false,
        cache,
        resolveHost,
        transport: async (url) => {
          if (url.hostname === 'api.osv.dev') osvCalled = true
          return {
            status: 200,
            statusText: 'OK',
            headers: {},
            body: Buffer.from(
              JSON.stringify({
                'dist-tags': { latest: '4.0.0' },
                license: 'MIT',
                repository: { url: 'https://github.com/colinhacks/zod' },
              }),
            ),
          }
        },
      },
    )
    assert.equal(osvCalled, false)
    assert.equal(res.packages[0]?.advisoryStatus, 'disabled')
  }

  console.log('PASS package-verify OSV tests')
}

main().catch((err) => {
  console.error(err)
  process.exit(1)
})
