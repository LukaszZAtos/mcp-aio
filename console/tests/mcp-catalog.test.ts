import assert from 'node:assert/strict'
import { once } from 'node:events'
import { mkdir, mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

import { config as baseConfig } from '../agent-env-mcp-server/src/config.js'
import {
  getMcpPreset,
  prepareOrInstallPreset,
  recommendMcpPresetsForTask,
  searchMcpCatalog,
} from '../agent-env-mcp-server/src/lib/mcp-catalog.js'
import { McpBridgeService } from '../agent-env-mcp-server/src/store/bridge.js'
import { SecretStore } from '../agent-env-mcp-server/src/store/secrets.js'
import { createMcpAioApp } from '../server.js'

const tempDir = await mkdtemp(join(tmpdir(), 'mcp-catalog-'))
try {
  // 1. Search & filter presets.
  const all = searchMcpCatalog()
  assert.equal(all.total, 18)
  const dbs = searchMcpCatalog({ category: 'db' })
  assert.ok(dbs.items.some((p) => p.id === 'postgres'))
  assert.ok(dbs.items.every((p) => p.category === 'db'))
  const gh = searchMcpCatalog({ query: 'pull requests' })
  assert.ok(gh.items.some((p) => p.id === 'github'))
  assert.equal(getMcpPreset('nonexistent'), null)

  // 1b. An SSE endpoint must use the sse transport, or the bridge connects with the wrong protocol.
  const jira = getMcpPreset('jira')
  assert.ok(jira)
  assert.equal(jira.transport, 'sse')
  for (const preset of all.items) {
    if (preset.url?.endsWith('/sse')) assert.equal(preset.transport, 'sse', preset.id)
    if (preset.transport === 'sse') assert.ok(preset.url?.endsWith('/sse'), preset.id)
  }

  const secrets = new SecretStore(join(tempDir, 'secrets.json'), 'test-master-secret')
  await secrets.init()
  const bridge = new McpBridgeService(
    { ...baseConfig, home: tempDir, mcpBridgeFile: join(tempDir, 'bridge.json') },
    secrets,
  )
  await bridge.init()

  // 2. Missing required secret MUST refuse install and leave BridgeStore empty.
  const blocked = await prepareOrInstallPreset({
    presetId: 'linear',
    dryRun: false,
    secrets,
    bridge,
  })
  assert.equal(blocked.ok, false)
  if (!blocked.ok) {
    assert.equal(blocked.statusCode, 400)
    assert.deepEqual(blocked.missingSecrets, ['LINEAR_API_KEY'])
  }
  assert.equal((await bridge.list()).length, 0)

  // 3. Configure secret -> dry-run preview succeeds without adding to BridgeStore.
  const secretValue = 'lin_api_fake_test_value_123456'
  await secrets.set({ name: 'LINEAR_API_KEY', value: secretValue })

  const preview = await prepareOrInstallPreset({
    presetId: 'linear',
    dryRun: true,
    secrets,
    bridge,
  })
  assert.equal(preview.ok, true)
  if (preview.ok) {
    assert.equal(preview.dryRun, true)
    assert.equal(preview.secretStatus.ready, true)
    assert.equal(JSON.stringify(preview).includes(secretValue), false)
  }
  assert.equal((await bridge.list()).length, 0)

  // 4. Actual install creates disabled bridge entry with zero secret value exposure.
  const installed = await prepareOrInstallPreset({
    presetId: 'linear',
    dryRun: false,
    enabled: false,
    secrets,
    bridge,
  })
  assert.equal(installed.ok, true)
  if (installed.ok && !installed.dryRun) {
    assert.equal(installed.server.enabled, false)
    assert.equal(installed.server.secretName, 'LINEAR_API_KEY')
    assert.equal(JSON.stringify(installed).includes(secretValue), false)
  }
  assert.equal((await bridge.list()).length, 1)

  // 5. Unknown preset returns 404.
  const missing = await prepareOrInstallPreset({
    presetId: 'does-not-exist',
    secrets,
    bridge,
  })
  assert.equal(missing.ok, false)
  if (!missing.ok) assert.equal(missing.statusCode, 404)

  // 5b. Presets with required arguments refuse install until the values are provided.
  const sqliteMissing = await prepareOrInstallPreset({ presetId: 'sqlite', secrets, bridge })
  assert.equal(sqliteMissing.ok, false)
  if (!sqliteMissing.ok) {
    assert.equal(sqliteMissing.statusCode, 400)
    assert.deepEqual(sqliteMissing.missingArguments, ['dbPath'])
    assert.ok(sqliteMissing.error.includes('--db-path'))
  }
  const sqliteReady = await prepareOrInstallPreset({
    presetId: 'sqlite',
    argValues: { dbPath: '/tmp/demo.sqlite' },
    secrets,
    bridge,
  })
  assert.equal(sqliteReady.ok, true)
  if (sqliteReady.ok && sqliteReady.dryRun) {
    assert.deepEqual(sqliteReady.bridgeInput.args, ['mcp-server-sqlite', '--db-path', '/tmp/demo.sqlite'])
  }
  const fsReady = await prepareOrInstallPreset({
    presetId: 'filesystem',
    argValues: { directory: '/srv/data' },
    secrets,
    bridge,
  })
  assert.equal(fsReady.ok, true)
  if (fsReady.ok && fsReady.dryRun) {
    assert.deepEqual(fsReady.bridgeInput.args, ['-y', '@modelcontextprotocol/server-filesystem', '/srv/data'])
  }
  const badArg = await prepareOrInstallPreset({
    presetId: 'filesystem',
    argValues: { directory: '/srv/data\n--flag' },
    secrets,
    bridge,
  })
  assert.equal(badArg.ok, false)
  if (!badArg.ok) assert.equal(badArg.statusCode, 400)
  assert.equal((await bridge.list()).length, 1)

  // 6. Deterministic recommender: English & Polish tasks, availability states, unknown when omitted.
  const recUnknown = await recommendMcpPresetsForTask({
    task: 'open a GitHub pull request and run SQL query on postgres database',
    secrets,
  })
  assert.equal(recUnknown.inventorySource, 'not_provided')
  assert.ok(recUnknown.recommendations.some((r) => r.presetId === 'github'))
  assert.ok(recUnknown.recommendations.some((r) => r.presetId === 'postgres'))
  assert.ok(recUnknown.recommendations.every((r) => r.availability === 'unknown'))
  assert.ok(recUnknown.hint?.includes('unknown'))

  const recPl = await recommendMcpPresetsForTask({
    task: 'sprawdź dokumentację biblioteki i uruchom testy w przeglądarce playwright',
    connectedServers: [
      { name: 'playwright', enabled: true },
      { name: 'Linear', enabled: false },
    ],
    secrets,
  })
  assert.equal(recPl.inventorySource, 'caller_supplied')
  const pw = recPl.recommendations.find((r) => r.presetId === 'playwright')
  const c7 = recPl.recommendations.find((r) => r.presetId === 'context7')
  assert.equal(pw?.availability, 'connected')
  assert.equal(pw?.matchedServerName, 'playwright')
  assert.equal(c7?.availability, 'missing')
  assert.ok(recPl.missingRecommended.includes('context7'))

  const recDisabled = await recommendMcpPresetsForTask({
    task: 'create a linear ticket',
    connectedServers: [{ name: 'Linear', enabled: false }],
    secrets,
  })
  const lin = recDisabled.recommendations.find((r) => r.presetId === 'linear')
  assert.equal(lin?.availability, 'disabled')
  assert.equal(lin?.installReady, true)
  assert.deepEqual(lin?.missingSecrets, [])
  assert.equal(JSON.stringify(recDisabled).includes(secretValue), false)

  const recNone = await recommendMcpPresetsForTask({ task: 'qqqzzz xxxvvv', secrets })
  assert.equal(recNone.recommendations.length, 0)
  assert.ok(recNone.hint && recNone.hint.length > 0)

  // 7. HTTP least-privilege check: skills:read-only token accesses catalog/triggers/recommend,
  //    gets 403 on admin install and memory routes; traces:read-only gets 403 with both scopes listed.
  const appHome = join(tempDir, 'app-home')
  const appWorkspace = join(tempDir, 'app-ws')
  await mkdir(appHome, { recursive: true })
  await mkdir(appWorkspace, { recursive: true })
  const { app, stores, stopBackground } = await createMcpAioApp(
    {
      ...baseConfig,
      home: appHome,
      workspaceDir: appWorkspace,
      sandboxDir: join(tempDir, 'app-sb'),
      tokensFile: join(appHome, 'tokens.json'),
      secretsFile: join(appHome, 'secrets.json'),
      mcpBridgeFile: join(appHome, 'bridge.json'),
    },
    { disableScheduler: true, allowLocalBridge: false, allowLocalInference: false },
  )
  const skillsOnly = await stores.tokens.create({
    label: 'skills-reader',
    role: 'agent',
    scopes: ['skills:read'],
  })
  const tracesOnly = await stores.tokens.create({
    label: 'traces-reader',
    role: 'agent',
    scopes: ['traces:read'],
  })
  const server = app.listen(0, '127.0.0.1')
  try {
    await once(server, 'listening')
    const addr = server.address()
    assert(addr && typeof addr !== 'string')
    const base = `http://127.0.0.1:${addr.port}`
    const skillsHeaders = {
      Authorization: `Bearer ${skillsOnly.token}`,
      'Content-Type': 'application/json',
    }
    const tracesHeaders = {
      Authorization: `Bearer ${tracesOnly.token}`,
      'Content-Type': 'application/json',
    }

    for (const path of ['/api/skills/triggers', '/api/catalog/unified', '/api/mcp-catalog']) {
      const res = await fetch(`${base}${path}`, { headers: skillsHeaders })
      assert.equal(res.status, 200, `skills:read token should access ${path}`)
    }
    const resolveRes = await fetch(`${base}/api/skills/resolve`, {
      method: 'POST',
      headers: skillsHeaders,
      body: JSON.stringify({ task: 'review pull request' }),
    })
    assert.equal(resolveRes.status, 200)

    const recUnknownHttp = await fetch(`${base}/api/mcp-catalog/recommend`, {
      method: 'POST',
      headers: skillsHeaders,
      body: JSON.stringify({ task: 'query postgres database' }),
    })
    assert.equal(recUnknownHttp.status, 200)
    const recUnknownBody = (await recUnknownHttp.json()) as {
      ok: boolean
      inventorySource: string
      recommendations: Array<{ presetId: string; availability: string }>
    }
    assert.equal(recUnknownBody.ok, true)
    assert.equal(recUnknownBody.inventorySource, 'not_provided')
    assert.equal(
      recUnknownBody.recommendations.find((r) => r.presetId === 'postgres')?.availability,
      'unknown',
    )

    const recSuppliedHttp = await fetch(`${base}/api/mcp-catalog/recommend`, {
      method: 'POST',
      headers: skillsHeaders,
      body: JSON.stringify({
        task: 'open a GitHub PR and query postgres',
        connectedServers: ['github'],
      }),
    })
    assert.equal(recSuppliedHttp.status, 200)
    const recSuppliedBody = (await recSuppliedHttp.json()) as {
      inventorySource: string
      recommendations: Array<{ presetId: string; availability: string }>
    }
    assert.equal(recSuppliedBody.inventorySource, 'caller_supplied')
    assert.equal(recSuppliedBody.recommendations.find((r) => r.presetId === 'github')?.availability, 'connected')
    assert.equal(recSuppliedBody.recommendations.find((r) => r.presetId === 'postgres')?.availability, 'missing')

    const installDenied = await fetch(`${base}/api/mcp-catalog/github/install`, {
      method: 'POST',
      headers: skillsHeaders,
      body: JSON.stringify({ dryRun: true }),
    })
    assert.equal(installDenied.status, 403)

    const memoryDenied = await fetch(`${base}/api/memory`, { headers: skillsHeaders })
    assert.equal(memoryDenied.status, 403)

    const tracesDenied = await fetch(`${base}/api/mcp-catalog`, { headers: tracesHeaders })
    assert.equal(tracesDenied.status, 403)
    const deniedBody = (await tracesDenied.json()) as { denial?: { requiredScopes?: string[] } }
    assert.deepEqual(deniedBody.denial?.requiredScopes, ['skills:read', 'memory:read'])
  } finally {
    server.close()
    await stopBackground()
  }

  console.log('PASS mcp-catalog tests (18 presets, recommend, unknown/disabled/missing/connected, skills:read least-privilege HTTP checks)')
} finally {
  await rm(tempDir, { recursive: true, force: true })
}
