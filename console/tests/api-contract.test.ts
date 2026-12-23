import assert from 'node:assert/strict'
import { execFile } from 'node:child_process'
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { isAbsolute, join } from 'node:path'
import { promisify } from 'node:util'

import {
  buildApiContractDocument,
  diffApiContracts,
} from '../agent-env-mcp-server/src/lib/api-contract.js'
import { TOOL_GROUPS } from '../agent-env-mcp-server/src/tools/env.js'

const execFileAsync = promisify(execFile)
const tempDir = await mkdtemp(join(tmpdir(), 'api-contract-'))
try {
  // Prepare a temp home with a versioned store file for homeAudit checks.
  await mkdir(join(tempDir, 'memory'), { recursive: true })
  await writeFile(
    join(tempDir, 'tokens.json'),
    JSON.stringify({ schemaVersion: 1, version: 1, tokens: [] }),
    'utf8',
  )
  await writeFile(
    join(tempDir, 'memory', 'note.json'),
    JSON.stringify({ schemaVersion: 1, key: 'k', value: 'v' }),
    'utf8',
  )

  const sampleTools = [
    {
      name: 'memory_get',
      description: 'Read a note',
      inputSchema: { type: 'object', properties: { key: { type: 'string' } }, required: ['key'] },
    },
    {
      name: 'legacy_tool',
      description: 'Old tool scheduled for removal',
      inputSchema: { type: 'object', properties: { id: { type: 'string' } }, required: ['id'] },
    },
  ]

  // 1. Contract structure, determinism, embedded schema option, relative-only homeAudit paths.
  const contractA = await buildApiContractDocument({
    serverName: 'agent-env-mcp-server',
    serverVersion: '0.1.75',
    tools: sampleTools,
    home: tempDir,
    includeToolSchemas: true,
    includeStoreAudit: true,
    extraDeprecations: [
      {
        tool: 'legacy_tool',
        status: 'deprecated',
        sinceVersion: '0.1.75',
        removeAfterVersion: '0.2.0',
        replacement: 'memory_get',
        reason: 'Replaced by memory_get.',
      },
    ],
  })
  const contractB = await buildApiContractDocument({
    serverName: 'agent-env-mcp-server',
    serverVersion: '0.1.75',
    tools: [...sampleTools].reverse(),
    home: tempDir,
    includeToolSchemas: false,
    includeStoreAudit: false,
  })

  assert.equal(contractA.$schema, 'https://json-schema.org/draft/2020-12/schema')
  assert.equal(contractA.type, 'object')
  assert.equal(contractA.surface.toolCount, 2)
  assert.equal(contractA.surface.surfaceDigest, contractB.surface.surfaceDigest)
  assert.ok(contractA.surface.tools[0]?.inputSchema)
  assert.equal(contractB.surface.tools[0]?.inputSchema, undefined)
  assert.ok(contractA.$defs.ToolContract)
  assert.ok(contractA.$defs.DeprecationEntry)
  assert.ok(contractA.$defs.StoreEntry)
  assert.ok(contractA.stores.homeAudit && contractA.stores.homeAudit.checked)
  assert.equal(contractA.stores.homeAudit.refused, 0)
  for (const f of contractA.stores.homeAudit.files) {
    assert.equal(isAbsolute(f.file), false, `homeAudit path must be relative: ${f.file}`)
    assert.equal(f.file.includes(tempDir), false, `homeAudit must not leak tempDir: ${f.file}`)
  }

  // 2. Identical contracts -> compatible, 0 violations.
  const identical = diffApiContracts(contractA, contractA)
  assert.equal(identical.compatible, true)
  assert.equal(identical.breakingCount, 0)
  assert.equal(identical.warningCount, 0)

  // 3. Additive new tool -> compatible.
  const added = diffApiContracts(contractA, {
    storeSchemaVersion: contractA.storeSchemaVersion,
    surface: {
      surfaceDigest: 'new-digest',
      tools: [
        ...contractA.surface.tools,
        { name: 'brand_new_tool', requiredParams: ['x'], inputSchemaDigest: '0'.repeat(64) },
      ],
    },
  })
  assert.equal(added.compatible, true)
  assert.deepEqual(added.addedTools, ['brand_new_tool'])

  // 4. Removing non-deprecated tool -> breaking.
  const removedBreaking = diffApiContracts(contractA, {
    storeSchemaVersion: contractA.storeSchemaVersion,
    surface: {
      surfaceDigest: 'd2',
      tools: contractA.surface.tools.filter((t) => t.name !== 'memory_get'),
    },
  })
  assert.equal(removedBreaking.compatible, false)
  assert.ok(removedBreaking.violations.some((v) => v.code === 'tool_removed_without_deprecation' && v.target === 'memory_get'))

  // 5. Removing previously deprecated tool -> compatible with warning.
  const removedDeprecated = diffApiContracts(contractA, {
    storeSchemaVersion: contractA.storeSchemaVersion,
    surface: {
      surfaceDigest: 'd3',
      tools: contractA.surface.tools.filter((t) => t.name !== 'legacy_tool'),
    },
  })
  assert.equal(removedDeprecated.compatible, true)
  assert.ok(removedDeprecated.violations.some((v) => v.code === 'tool_retired_after_deprecation' && v.target === 'legacy_tool'))

  // 6. Adding new required param -> breaking.
  const newRequired = diffApiContracts(contractA, {
    storeSchemaVersion: contractA.storeSchemaVersion,
    surface: {
      surfaceDigest: 'd4',
      tools: contractA.surface.tools.map((t) =>
        t.name === 'memory_get' ? { ...t, requiredParams: ['key', 'namespace'] } : t,
      ),
    },
  })
  assert.equal(newRequired.compatible, false)
  assert.ok(newRequired.violations.some((v) => v.code === 'required_param_added' && v.target === 'memory_get.namespace'))

  // 7. Store schema downgrade -> breaking.
  const downgrade = diffApiContracts(
    { ...contractA, storeSchemaVersion: 2 },
    { ...contractA, storeSchemaVersion: 1 },
  )
  assert.equal(downgrade.compatible, false)
  assert.ok(downgrade.violations.some((v) => v.code === 'store_schema_downgrade'))

  // 8. CLI smoke: scripts/print-schema.mts outputs valid JSON Schema 2020-12 matching TOOL_GROUPS.
  const expectedGroupCount = TOOL_GROUPS.length
  const expectedToolCount = new Set(TOOL_GROUPS.flatMap((g) => g.tools)).size
  const { stdout } = await execFileAsync(
    process.execPath,
    ['--import', 'tsx', 'scripts/print-schema.mts'],
    { cwd: process.cwd(), maxBuffer: 20 * 1024 * 1024 },
  )
  const emitted = JSON.parse(stdout) as {
    $schema: string
    surface: { toolCount: number; groupCount: number; surfaceDigest: string }
    deprecations: Array<{ tool: string; status: string }>
    stores: { declared: Array<{ id: string }> }
  }
  assert.equal(emitted.$schema, 'https://json-schema.org/draft/2020-12/schema')
  assert.equal(emitted.surface.groupCount, expectedGroupCount)
  assert.equal(emitted.surface.toolCount, expectedToolCount)
  assert.match(emitted.surface.surfaceDigest, /^[a-f0-9]{64}$/)
  assert.ok(emitted.deprecations.some((d) => d.tool === 'mcp_booster_blast_radius' && d.status === 'retired'))
  assert.ok(emitted.stores.declared.some((s) => s.id === 'instincts'))

  console.log(`PASS api-contract tests (2020-12 schema, deterministic digest, relative homeAudit, diff rules, print-schema CLI ${emitted.surface.toolCount}/${emitted.surface.groupCount})`)
} finally {
  await rm(tempDir, { recursive: true, force: true })
}
