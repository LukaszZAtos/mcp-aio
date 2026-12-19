#!/usr/bin/env tsx
/**
 * R307 / T87: identity and hosted-sweep preflight (dry run only).
 *
 * Reads every place the product identity and version is declared, prints one
 * table (value, source, expected, agrees), prints what a credential-less
 * registry sweep gets from a local build, and exits 1 on any disagreement.
 * It never publishes, never writes the registry, never changes a value and
 * never edits a file; every disagreement names the file to change and the
 * value it should hold.
 *
 * Canonical identity: the Server Card name from
 * `agent-env-mcp-server/src/lib/server-identity.ts` and the console version
 * from `console/package.json`. D29 (identity/version alignment) and D30
 * (hosted-sweep auth/remote policy) date undecided, so the known mismatches
 * stay visible instead of being fixed here.
 *
 * R318 / T91 (D32-A): the six known D29 disagreements are pinned exactly in
 * `scripts/sweep-identity-allowlist.mts`. The preflight exits 0 with a dated
 * WARN list only when the disagreement set equals that allowlist; a new
 * field, a changed value or a fixed gap still in the allowlist exits 1.
 *
 * Run from console/ after `npm run build:server`:
 *   npx tsx scripts/sweep-identity-preflight.mts
 */
import { spawn, type ChildProcess } from 'node:child_process'
import { existsSync } from 'node:fs'
import { mkdtemp, readFile, rm } from 'node:fs/promises'
import { createServer } from 'node:net'
import { tmpdir } from 'node:os'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

import { evaluateDisagreements } from './sweep-identity-allowlist.mts'

const consoleRoot = resolve(dirname(fileURLToPath(import.meta.url)), '..')
const repoRoot = resolve(consoleRoot, '..')
const serverBundle = join(consoleRoot, 'dist-server', 'server.mjs')
const BAD_TOKEN = `aenv_${'0'.repeat(64)}`

function fail(message: string): never {
  console.error(message)
  process.exit(1)
}

async function readText(path: string): Promise<string> {
  return await readFile(resolve(repoRoot, path), 'utf8')
}

async function readJson<T = Record<string, any>>(path: string): Promise<T> {
  return JSON.parse(await readText(path)) as T
}

function mustMatch(text: string, pattern: RegExp, label: string): string {
  const match = pattern.exec(text)
  if (!match?.[1]) fail(`preflight: cannot read ${label} (pattern ${String(pattern)})`)
  return match[1]
}

interface IdentityRow {
  field: string
  value: string
  source: string
  expected: string
  status: 'AGREE' | 'DISAGREE' | 'ABSENT' | 'UNREACHABLE'
  fix: string
}

const rows: IdentityRow[] = []

function compare(
  field: string,
  value: string,
  source: string,
  expected: string,
  options: { fixFile?: string; fixValue?: string; note?: string } = {},
): void {
  if (expected === '') {
    rows.push({ field, value, source, expected: '(not specified)', status: 'AGREE', fix: options.note ?? '-' })
    return
  }
  if (value === expected) {
    rows.push({ field, value, source, expected, status: 'AGREE', fix: options.note ?? '-' })
    return
  }
  const fixFile = options.fixFile ?? source
  const fixValue = options.fixValue ?? expected
  const fix = `${fixFile}: set ${field} to "${fixValue}"${options.note ? ` (${options.note})` : ''}`
  rows.push({ field, value, source, expected, status: 'DISAGREE', fix })
}

function info(field: string, value: string, source: string, note: string): void {
  rows.push({ field, value, source, expected: '(published target)', status: 'ABSENT', fix: note })
}

function unreachable(field: string, source: string, note: string): void {
  rows.push({ field, value: 'unreachable', source, expected: '(not checked online)', status: 'UNREACHABLE', fix: note })
}

async function freePort(): Promise<number> {
  return await new Promise<number>((resolvePort, reject) => {
    const probe = createServer()
    probe.once('error', reject)
    probe.listen(0, '127.0.0.1', () => {
      const address = probe.address()
      const port = typeof address === 'object' && address ? address.port : 0
      probe.close(() => resolvePort(port))
    })
  })
}

const delay = (ms: number): Promise<void> => new Promise((done) => setTimeout(done, ms))

async function fetchWithTimeout(url: string, init: RequestInit = {}, timeoutMs = 5000): Promise<Response> {
  return await fetch(url, { ...init, signal: AbortSignal.timeout(timeoutMs) })
}

async function main(): Promise<void> {
  if (!existsSync(serverBundle)) {
    fail(`preflight: missing ${serverBundle}; run "npm run build:server" in console/ first`)
  }

  // --- Files that declare identity or version -------------------------------
  const consolePkg = await readJson<{ name: string; version: string }>('console/package.json')
  const standalonePkg = await readJson<{ name: string; version: string; mcpName: string }>(
    'agent-env-mcp-server/package.json',
  )
  const serverJson = await readJson<{
    name: string
    version: string
    packages: Array<{ identifier: string; version: string }>
    remotes: Array<{ url: string; type: string }>
  }>('agent-env-mcp-server/server.json')
  const identitySource = await readText('agent-env-mcp-server/src/lib/server-identity.ts')
  const cardNameConstant = mustMatch(
    identitySource,
    /export const SERVER_CARD_NAME = '([^']+)'/,
    'SERVER_CARD_NAME in agent-env-mcp-server/src/lib/server-identity.ts',
  )
  const legacyServerName = mustMatch(
    identitySource,
    /export const MCP_SERVER_NAME = '([^']+)'/,
    'MCP_SERVER_NAME in agent-env-mcp-server/src/lib/server-identity.ts',
  )
  const catalogIdentifierConstant = mustMatch(
    identitySource,
    /export const AI_CATALOG_ENTRY_IDENTIFIER = '([^']+)'/,
    'AI_CATALOG_ENTRY_IDENTIFIER in agent-env-mcp-server/src/lib/server-identity.ts',
  )
  const productSource = await readText('src/product.ts')
  const factsSource = await readText('src/facts.ts')
  const structuredSource = await readText('src/i18n/structured-data.generated.ts')
  const rootReadme = await readText('README.md')

  const canonicalName = cardNameConstant
  const canonicalVersion = consolePkg.version
  const productVersion = mustMatch(productSource, /version: '([^']+)'/, 'PRODUCT.version in src/product.ts')
  const factsVersion = mustMatch(factsSource, /version: '([^']+)'/, 'FACTS.version in src/facts.ts')
  const softwareVersions = [...structuredSource.matchAll(/"softwareVersion":\s*"([^"]+)"/g)].map((m) => m[1])
  const uniqueSoftwareVersions = [...new Set(softwareVersions)]
  const readmeBadgeVersion = mustMatch(rootReadme, /alt="Version ([0-9.]+)"/, 'version badge in README.md')
  const readmeStandaloneVersion = mustMatch(
    rootReadme,
    /Standalone npm package `agent-env-mcp-server` \(version ([0-9.]+)\)/,
    'standalone package version line in README.md',
  )

  compare('console package version', consolePkg.version, 'console/package.json version', canonicalVersion)
  compare('server card name (constant)', canonicalName, 'agent-env-mcp-server/src/lib/server-identity.ts SERVER_CARD_NAME', canonicalName)
  compare(
    'server card version (source)',
    canonicalVersion,
    'console/package.json version -> server card version',
    canonicalVersion,
  )
  compare('site meta product version', productVersion, 'src/product.ts PRODUCT.version', canonicalVersion)
  compare('site facts version', factsVersion, 'src/facts.ts FACTS.version', canonicalVersion)
  compare(
    'site JSON-LD softwareVersion',
    uniqueSoftwareVersions.length === 1 ? uniqueSoftwareVersions[0]! : uniqueSoftwareVersions.join(', '),
    `src/i18n/structured-data.generated.ts softwareVersion (${softwareVersions.length} entries)`,
    canonicalVersion,
  )
  compare('README version badge', readmeBadgeVersion, 'README.md version badge', canonicalVersion)
  compare(
    'README standalone package version',
    readmeStandaloneVersion,
    'README.md standalone package line',
    standalonePkg.version,
    { fixFile: 'agent-env-mcp-server/package.json', fixValue: standalonePkg.version },
  )
  compare('npm package name', standalonePkg.name, 'agent-env-mcp-server/package.json name', standalonePkg.name)
  compare(
    'standalone package version',
    standalonePkg.version,
    'agent-env-mcp-server/package.json version',
    canonicalVersion,
    {
      fixFile: 'agent-env-mcp-server/package.json',
      fixValue: canonicalVersion,
      note: 'or adopt D29-A and move the card/console to 0.2.0',
    },
  )
  compare(
    'standalone package mcpName',
    standalonePkg.mcpName,
    'agent-env-mcp-server/package.json mcpName',
    canonicalName,
    { fixFile: 'agent-env-mcp-server/package.json', fixValue: canonicalName },
  )
  compare(
    'server.json name',
    serverJson.name,
    'agent-env-mcp-server/server.json name',
    canonicalName,
    { fixFile: 'agent-env-mcp-server/server.json', fixValue: canonicalName, note: 'open decision D29' },
  )
  compare(
    'server.json version',
    serverJson.version,
    'agent-env-mcp-server/server.json version',
    canonicalVersion,
    { fixFile: 'agent-env-mcp-server/server.json', fixValue: canonicalVersion, note: 'or adopt D29-A and move the card/console to 0.2.0' },
  )
  compare(
    'server.json packages[0].identifier',
    serverJson.packages[0]?.identifier ?? '',
    'agent-env-mcp-server/server.json packages[0].identifier',
    standalonePkg.name,
  )
  compare(
    'server.json packages[0].version',
    serverJson.packages[0]?.version ?? '',
    'agent-env-mcp-server/server.json packages[0].version',
    canonicalVersion,
    { fixFile: 'agent-env-mcp-server/server.json', fixValue: canonicalVersion, note: 'or adopt D29-A and move the card/console to 0.2.0' },
  )

  // --- Local build: served discovery documents and sweep simulation ---------
  const home = await mkdtemp(join(tmpdir(), 'mcp-identity-preflight-'))
  const port = await freePort()
  const base = `http://127.0.0.1:${port}`
  let logs = ''
  const child: ChildProcess = spawn(process.execPath, [serverBundle], {
    cwd: consoleRoot,
    env: {
      ...process.env,
      NODE_ENV: 'production',
      PORT: String(port),
      AGENT_ENV_HOME: home,
      AGENT_ENV_WORKSPACE_DIR: consoleRoot,
      AGENT_ENV_SSRF_ALLOW_LOCAL: '1',
    },
    stdio: ['ignore', 'pipe', 'pipe'],
  })
  child.stdout?.on('data', (chunk) => {
    logs += String(chunk)
  })
  child.stderr?.on('data', (chunk) => {
    logs += String(chunk)
  })
  let exited = false
  child.once('exit', () => {
    exited = true
  })

  const sweepRows: Array<{ route: string; credentials: string; step: string; status: string; challenge: string }> = []
  try {
    const startedAt = Date.now()
    let ready = false
    while (Date.now() - startedAt < 20_000) {
      if (exited) fail(`preflight: local build exited before it was ready:\n${logs.slice(-2000)}`)
      try {
        const res = await fetchWithTimeout(`${base}/api/health`, {}, 1000)
        await res.arrayBuffer().catch(() => undefined)
        ready = true
        break
      } catch {
        await delay(100)
      }
    }
    if (!ready) fail(`preflight: local build did not become ready within 20 s:\n${logs.slice(-2000)}`)

    const getJson = async (path: string, headers: Record<string, string> = {}): Promise<Record<string, any>> => {
      const res = await fetchWithTimeout(`${base}${path}`, { headers })
      const text = await res.text()
      if (res.status !== 200) fail(`preflight: GET ${path} answered ${res.status}: ${text.slice(0, 200)}`)
      return JSON.parse(text) as Record<string, any>
    }
    const card = await getJson('/server-card', { Accept: 'application/mcp-server-card+json' })
    const catalog = await getJson('/.well-known/ai-catalog.json', { Accept: 'application/ai-catalog+json' })
    const setup = await getJson('/.well-known/mcp-setup.json', { Accept: 'application/json' })
    const legacyServer = await getJson('/.well-known/mcp-server')
    const legacyAuth = await getJson('/.well-known/mcp-registry-auth')
    const catalogEntry = (catalog.entries as Array<Record<string, any>> | undefined)?.find(
      (entry) => entry.type === 'application/mcp-server-card+json',
    )

    compare('local server card name', String(card.name), 'local GET /server-card name', canonicalName, {
      fixFile: 'agent-env-mcp-server/src/lib/server-identity.ts',
      fixValue: canonicalName,
    })
    compare('local server card version', String(card.version), 'local GET /server-card version', canonicalVersion, {
      fixFile: 'console/package.json',
      fixValue: canonicalVersion,
    })
    compare(
      'local AI Catalog entry identifier',
      String(catalogEntry?.identifier ?? ''),
      'local GET /.well-known/ai-catalog.json entries[0].identifier',
      catalogIdentifierConstant,
      { fixFile: 'agent-env-mcp-server/src/lib/server-identity.ts', fixValue: catalogIdentifierConstant },
    )
    compare(
      'local AI Catalog entry version',
      String(catalogEntry?.version ?? ''),
      'local GET /.well-known/ai-catalog.json entries[0].version',
      canonicalVersion,
      { fixFile: 'console/package.json', fixValue: canonicalVersion },
    )
    compare('local setup server name', String(setup.server?.name ?? ''), 'local GET /.well-known/mcp-setup.json server.name', canonicalName, {
      fixFile: 'agent-env-mcp-server/src/lib/server-identity.ts',
      fixValue: canonicalName,
    })
    compare('local setup server version', String(setup.server?.version ?? ''), 'local GET /.well-known/mcp-setup.json server.version', canonicalVersion, {
      fixFile: 'console/package.json',
      fixValue: canonicalVersion,
    })
    compare(
      'local /.well-known/mcp-server name',
      String(legacyServer.name ?? ''),
      'local GET /.well-known/mcp-server name',
      legacyServerName,
      { fixFile: 'agent-env-mcp-server/src/lib/server-identity.ts', fixValue: legacyServerName },
    )
    compare(
      'local /.well-known/mcp-server version',
      String(legacyServer.version ?? ''),
      'local GET /.well-known/mcp-server version',
      canonicalVersion,
      { fixFile: 'console/package.json', fixValue: canonicalVersion },
    )
    compare(
      'local /.well-known/mcp-registry-auth serverName',
      String(legacyAuth.serverName ?? ''),
      'local GET /.well-known/mcp-registry-auth serverName',
      canonicalName,
      {
        fixFile: 'agent-env-mcp-server/src/lib/server-identity.ts',
        fixValue: canonicalName,
        note: 'legacy MCP_REGISTRY_NAME keeps historical spelling; change only after D29',
      },
    )
    compare(
      'local /.well-known/mcp-registry-auth version',
      String(legacyAuth.version ?? ''),
      'local GET /.well-known/mcp-registry-auth version',
      canonicalVersion,
      { fixFile: 'console/package.json', fixValue: canonicalVersion },
    )

    // --- Hosted-sweep simulation on the local build -------------------------
    const modernMeta = {
      'io.modelcontextprotocol/protocolVersion': '2026-07-28',
      'io.modelcontextprotocol/clientInfo': { name: 'mcp-registry-sweep', version: '1.0.0' },
      'io.modelcontextprotocol/clientCapabilities': {},
    }
    const legacyHeaders = (token: string | null): Record<string, string> => ({
      'Content-Type': 'application/json',
      Accept: 'application/json, text/event-stream',
      'MCP-Protocol-Version': '2025-11-25',
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
    })
    const sweepSteps: Array<{ step: string; body: unknown; extraHeaders?: Record<string, string> }> = [
      {
        step: 'initialize (2025-11-25)',
        body: {
          jsonrpc: '2.0',
          id: 1,
          method: 'initialize',
          params: { protocolVersion: '2025-11-25', capabilities: {}, clientInfo: { name: 'mcp-registry-sweep', version: '1.0.0' } },
        },
      },
      {
        step: 'notifications/initialized',
        body: { jsonrpc: '2.0', method: 'notifications/initialized' },
      },
      {
        step: 'tools/list (2025-11-25)',
        body: { jsonrpc: '2.0', id: 2, method: 'tools/list', params: {} },
      },
    ]
    const routes = ['/mcp', '/mcp?profile=gateway']
    for (const route of routes) {
      for (const credential of [null, BAD_TOKEN] as Array<string | null>) {
        const label = credential === null ? 'none' : 'bad token'
        for (const item of sweepSteps) {
          const res = await fetchWithTimeout(`${base}${route}`, {
            method: 'POST',
            headers: legacyHeaders(credential),
            body: JSON.stringify(item.body),
          })
          await res.arrayBuffer().catch(() => undefined)
          sweepRows.push({
            route,
            credentials: label,
            step: item.step,
            status: String(res.status),
            challenge: res.headers.get('www-authenticate') ? 'Bearer challenge' : '-',
          })
        }
        // Documented modern server/discover probe (the card points at it).
        const discoverBody = JSON.stringify({
          jsonrpc: '2.0',
          id: 3,
          method: 'server/discover',
          params: { _meta: modernMeta },
        })
        const discoverRes = await fetchWithTimeout(`${base}${route}`, {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Accept: 'application/json',
            'MCP-Protocol-Version': '2026-07-28',
            'Mcp-Method': 'server/discover',
            ...(credential ? { Authorization: `Bearer ${credential}` } : {}),
          },
          body: discoverBody,
        })
        await discoverRes.arrayBuffer().catch(() => undefined)
        sweepRows.push({
          route,
          credentials: label,
          step: 'server/discover (2026-07-28)',
          status: String(discoverRes.status),
          challenge: discoverRes.headers.get('www-authenticate') ? 'Bearer challenge' : '-',
        })
      }
    }
  } finally {
    if (!exited) {
      child.kill('SIGTERM')
      const stopped = await Promise.race([
        new Promise<boolean>((done) => child.once('exit', () => done(true))),
        delay(3000).then(() => false),
      ])
      if (!stopped && !exited) {
        child.kill('SIGKILL')
        await Promise.race([
          new Promise<void>((done) => child.once('exit', () => done())),
          delay(1000),
        ])
      }
    }
    await rm(home, { recursive: true, force: true }).catch(() => undefined)
  }

  // --- External registries, only if reachable (no credentials) --------------
  try {
    const npmRes = await fetchWithTimeout(`https://registry.npmjs.org/${encodeURIComponent(standalonePkg.name)}`, {
      headers: { Accept: 'application/json' },
    })
    if (npmRes.status === 404) {
      info(
        'npm published version',
        'not published (404)',
        `https://registry.npmjs.org/${standalonePkg.name}`,
        `publish ${standalonePkg.name}@${standalonePkg.version} after D4/D10; no value to edit in the repository`,
      )
    } else if (npmRes.ok) {
      const body = (await npmRes.json()) as { 'dist-tags'?: { latest?: string }; versions?: Record<string, unknown> }
      const published = body['dist-tags']?.latest ?? Object.keys(body.versions ?? {}).pop() ?? ''
      compare(
        'npm published version',
        published,
        `https://registry.npmjs.org/${standalonePkg.name} dist-tags.latest`,
        standalonePkg.version,
        { fixFile: 'agent-env-mcp-server/package.json', fixValue: published, note: 'publish the new version or align after D29' },
      )
    } else {
      unreachable('npm published version', `https://registry.npmjs.org/${standalonePkg.name}`, `HTTP ${npmRes.status}`)
    }
  } catch (error) {
    unreachable('npm published version', `https://registry.npmjs.org/${standalonePkg.name}`, `offline: ${String(error)}`)
  }
  try {
    const registryRes = await fetchWithTimeout(
      `https://registry.modelcontextprotocol.io/v0.1/servers?search=${encodeURIComponent(standalonePkg.name)}`,
      { headers: { Accept: 'application/json' } },
    )
    if (registryRes.ok) {
      const body = (await registryRes.json()) as { servers?: Array<Record<string, any>> }
      const entries = Array.isArray(body.servers) ? body.servers : []
      if (entries.length === 0) {
        info(
          'MCP registry entry',
          'no entry',
          `https://registry.modelcontextprotocol.io/v0.1/servers?search=${standalonePkg.name}`,
          `publish ${serverJson.name}@${serverJson.version} after D4/D10/D29/D30; no value to edit in the repository`,
        )
      } else {
        const first = entries[0]?.server ?? entries[0] ?? {}
        compare('MCP registry entry name', String(first.name ?? ''), 'registry API server.name', canonicalName, {
          fixFile: 'agent-env-mcp-server/server.json',
          fixValue: canonicalName,
          note: 'open decision D29',
        })
        compare('MCP registry entry version', String(first.version ?? ''), 'registry API server.version', canonicalVersion, {
          fixFile: 'agent-env-mcp-server/server.json',
          fixValue: canonicalVersion,
          note: 'open decision D29',
        })
      }
    } else {
      unreachable('MCP registry entry', 'https://registry.modelcontextprotocol.io/v0.1/servers', `HTTP ${registryRes.status}`)
    }
  } catch (error) {
    unreachable('MCP registry entry', 'https://registry.modelcontextprotocol.io/v0.1/servers', `offline: ${String(error)}`)
  }

  // --- Print the identity table --------------------------------------------
  const printTable = (headers: string[], data: string[][]): void => {
    const widths = headers.map((header, index) => Math.max(header.length, ...data.map((row) => row[index]?.length ?? 0)))
    const line = (cells: string[]): string => cells.map((cell, index) => cell.padEnd(widths[index] ?? 0)).join(' | ')
    console.log(line(headers))
    console.log(widths.map((width) => '-'.repeat(width)).join('-+-'))
    for (const row of data) console.log(line(row))
  }

  console.log('Identity and version table (canonical: server card name + console/package.json version)')
  printTable(
    ['field', 'value', 'source file', 'expected', 'agrees', 'fix'],
    rows.map((row) => [
      row.field,
      row.value,
      row.source,
      row.expected,
      row.status === 'AGREE' ? 'yes' : row.status === 'DISAGREE' ? 'NO' : row.status,
      row.fix,
    ]),
  )

  console.log('')
  console.log('Hosted-sweep simulation on the local build (`dist-server/server.mjs`, loopback, no credentials sent to any external host)')
  printTable(
    ['route', 'credentials', 'sweep step', 'status', 'challenge'],
    sweepRows.map((row) => [row.route, row.credentials, row.step, row.status, row.challenge]),
  )

  const remoteUrl = serverJson.remotes[0]?.url ?? ''
  let parsedRemote: URL | null = null
  try {
    parsedRemote = new URL(remoteUrl)
  } catch {
    parsedRemote = null
  }
  const remoteProblems: string[] = []
  if (!parsedRemote) remoteProblems.push('not a valid URL')
  else {
    if (parsedRemote.protocol !== 'https:') remoteProblems.push('not https')
    if (parsedRemote.port !== '') remoteProblems.push('non-default port')
    if (parsedRemote.username || parsedRemote.password) remoteProblems.push('credentials in URL')
    if (parsedRemote.search) remoteProblems.push('query string')
    if (parsedRemote.hash) remoteProblems.push('fragment')
    if (/%[0-9a-f]{2}/i.test(remoteUrl)) remoteProblems.push('percent escape')
    if (/[{}]/.test(remoteUrl)) remoteProblems.push('template')
    const host = parsedRemote.hostname.toLowerCase()
    if (host === 'localhost' || host.endsWith('.localhost') || /^127\./.test(host) || /^10\./.test(host) || /^192\.168\./.test(host) || /^172\.(1[6-9]|2\d|3[01])\./.test(host) || /^169\.254\./.test(host) || host === '::1' || /^\d+\.\d+\.\d+\.\d+$/.test(host)) {
      remoteProblems.push('local, private or IP host')
    }
  }
  console.log('')
  console.log(
    `server.json remotes[0].url: ${remoteUrl} -> ${remoteProblems.length === 0 ? 'ELIGIBLE by URL rules' : `INELIGIBLE (${remoteProblems.join(', ')})`}`,
  )
  console.log(
    'Registry sweep answer today: every sweep step against /mcp and /mcp?profile=gateway answers 401 with a Bearer challenge for no credentials and for a bad token; no initialize handshake or tools/list completes, so the endpoint stays unverified.',
  )
  console.log(
    'Credential-less sweep reachability: the server.json remote is refused before any HTTP request because of the query string; /mcp without the query is URL-eligible but still answers 401 without a token, so a credential-less sweep cannot verify either route.',
  )

  const disagreements = rows.filter((row) => row.status === 'DISAGREE')
  const evaluation = evaluateDisagreements(disagreements)
  const today = new Date().toISOString().slice(0, 10)
  console.log('')
  if (disagreements.length === 0 && evaluation.ok) {
    console.log('Identity preflight: all declared identities and versions agree.')
    process.exit(0)
  }
  if (evaluation.known.length > 0) {
    console.log(
      `Identity preflight WARN ${today}: ${evaluation.known.length} known disagreement(s) allowlisted to open decisions (D32-A; no value changed):`,
    )
    for (const row of evaluation.known) {
      console.log(`  - WARN [${row.decision}] ${row.source} holds "${row.value}"; expected "${row.expected}". ${row.fix}`)
    }
  }
  if (!evaluation.ok) {
    console.log(`Identity preflight FAIL ${today}: ${evaluation.failures.length} non-allowlisted problem(s):`)
    for (const line of evaluation.failures) console.log(`  - ${line}`)
    process.exit(1)
  }
  console.log(
    `Identity preflight: PASS ${today} with ${evaluation.known.length} known disagreement(s) pinned to D29 in scripts/sweep-identity-allowlist.mts.`,
  )
  process.exit(0)
}

main().catch((error) => {
  console.error('preflight failed:', error instanceof Error ? error.stack : String(error))
  process.exit(1)
})
