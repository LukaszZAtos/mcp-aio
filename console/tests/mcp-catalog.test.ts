import assert from 'node:assert/strict'
import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

import { config as baseConfig } from '../agent-env-mcp-server/src/config.js'
import {
  getMcpPreset,
  prepareOrInstallPreset,
  searchMcpCatalog,
} from '../agent-env-mcp-server/src/lib/mcp-catalog.js'
import { McpBridgeService } from '../agent-env-mcp-server/src/store/bridge.js'
import { SecretStore } from '../agent-env-mcp-server/src/store/secrets.js'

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

  console.log('PASS mcp-catalog tests (18 presets, filter, missing-secret block, dry-run, install, zero leak)')
} finally {
  await rm(tempDir, { recursive: true, force: true })
}
