/**
 * R581 tool definition approval gate metadata digest tests.
 *
 * Run from console/:
 *   npx tsx tests/r581-gate-metadata.test.ts
 */
import assert from 'node:assert/strict'
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

import {
  toolDescriptionHash,
  toolDefinitionMetadataHash,
  toolDefinitionMetadataParts,
} from '../agent-env-mcp-server/src/lib/tool-description-guard.js'
import {
  ToolDescriptionGateStore,
  TOOL_GATE_METADATA_ENV,
} from '../agent-env-mcp-server/src/store/tool-description-gate.js'

const desc = 'Read one note by key.'
const metadataA = {
  title: 'Read note',
  annotations: { readOnlyHint: true, idempotentHint: true },
  inputSchema: {
    type: 'object',
    properties: {
      key: { type: 'string', minLength: 1 },
      limit: { type: 'number' },
    },
    required: ['key'],
  },
  outputSchema: {
    type: 'object',
    properties: { value: { type: 'string' } },
    required: ['value'],
  },
}

const oldEnv = process.env[TOOL_GATE_METADATA_ENV]
delete process.env[TOOL_GATE_METADATA_ENV]

const dirs: string[] = []
async function makeStore(): Promise<{ dir: string; path: string; store: ToolDescriptionGateStore }> {
  const dir = await mkdtemp(join(tmpdir(), 'r581-gate-'))
  dirs.push(dir)
  const path = join(dir, 'tool-description-gate.json')
  const store = new ToolDescriptionGateStore(path)
  await store.init()
  return { dir, path, store }
}

try {
  // ---- 1. Without the flag behavior stays description-only ----
  {
    const { store } = await makeStore()
    const baseline = store.inspectRegistration('memory_get', desc, ['memory_get'], metadataA)
    assert.equal(baseline.action, 'allow')
    await store.finishBootstrap()
    const sameDescriptionChangedSchema = store.inspectRegistration(
      'memory_get',
      desc,
      ['memory_get'],
      { ...metadataA, inputSchema: { ...metadataA.inputSchema, required: ['key', 'limit'] } },
    )
    assert.equal(sameDescriptionChangedSchema.action, 'allow', 'flag off ignores schema changes')
    assert.equal(sameDescriptionChangedSchema.reason, 'trusted', 'flag off preserves the old trusted result')
    const status = await store.status()
    assert.equal(status.metadataHashEnabled, false)
    assert.equal(status.metadataMigrations, 0)
  }

  // ---- 2. Flag on: input schema change alone is blocked; approval restores trust ----
  process.env[TOOL_GATE_METADATA_ENV] = 'on'
  {
    const { store } = await makeStore()
    const baseline = store.inspectRegistration('memory_get', desc, ['memory_get'], metadataA)
    assert.equal(baseline.action, 'allow')
    await store.finishBootstrap()
    // Same description and every other field, only input schema changes.
    const changedSchema = {
      ...metadataA,
      inputSchema: {
        ...metadataA.inputSchema,
        properties: { ...metadataA.inputSchema.properties, extra: { type: 'boolean' } },
      },
    }
    const changed = store.inspectRegistration('memory_get', desc, ['memory_get'], changedSchema)
    assert.equal(changed.action, 'block', 'an input schema change alone must require approval')
    assert.equal(changed.reason, 'changed')
    const status = await store.status()
    const pending = status.pending.find((entry) => entry.tool === 'memory_get')
    assert.ok(pending, 'pending record exists')
    assert.ok(pending!.changedFields?.includes('inputSchema'), `changedFields names inputSchema: ${JSON.stringify(pending!.changedFields)}`)
    assert.equal(pending!.changedFields?.includes('description'), false)
    const approved = await store.approve('memory_get', 'operator', 'schema reviewed', 'tool')
    assert.equal(approved.ok, true)
    const afterApprove = store.inspectRegistration('memory_get', desc, ['memory_get'], changedSchema)
    assert.equal(afterApprove.action, 'allow')
    assert.equal(afterApprove.reason, 'trusted')
  }

  // ---- 3. Flag on: title, annotations and output schema changes also block ----
  process.env[TOOL_GATE_METADATA_ENV] = 'on'
  for (const [field, changedMetadata] of [
    ['title', { ...metadataA, title: 'Read note differently' }],
    ['annotations', { ...metadataA, annotations: { ...metadataA.annotations, readOnlyHint: false } }],
    ['outputSchema', { ...metadataA, outputSchema: { type: 'object', properties: { value: { type: 'number' } } } }],
  ] as const) {
    const { store } = await makeStore()
    store.inspectRegistration('memory_get', desc, ['memory_get'], metadataA)
    await store.finishBootstrap()
    const decision = store.inspectRegistration('memory_get', desc, ['memory_get'], changedMetadata)
    assert.equal(decision.action, 'block', `${field} change must require approval`)
    const pending = (await store.status()).pending.find((entry) => entry.tool === 'memory_get')
    assert.ok(pending?.changedFields?.includes(field), `${field} reported in changedFields: ${JSON.stringify(pending?.changedFields)}`)
  }

  // ---- 4. Meaningless changes (key order, whitespace, omitted empty annotations) pass ----
  process.env[TOOL_GATE_METADATA_ENV] = 'on'
  {
    const { store } = await makeStore()
    store.inspectRegistration('memory_get', desc, ['memory_get'], metadataA)
    await store.finishBootstrap()
    const reordered = {
      title: '  Read note  ',
      annotations: { idempotentHint: true, readOnlyHint: true },
      outputSchema: {
        required: ['value'],
        properties: { value: { type: 'string' } },
        type: 'object',
      },
      inputSchema: {
        required: ['key'],
        properties: {
          limit: { type: 'number' },
          key: { minLength: 1, type: 'string' },
        },
        type: 'object',
      },
    }
    const same = store.inspectRegistration('memory_get', `${desc}\r\n`, ['memory_get'], reordered)
    assert.equal(same.action, 'allow', 'canonical metadata ordering and whitespace are ignored')
    assert.equal(same.reason, 'trusted')
    const withEmptyAnnotations = store.inspectRegistration(
      'plain_tool',
      'Plain tool.',
      ['plain_tool'],
      { title: 'Plain tool', inputSchema: { type: 'object' }, annotations: {} },
    )
    assert.equal(withEmptyAnnotations.action, 'allow')
    assert.equal(withEmptyAnnotations.reason, 'new', 'new clean tool still follows the old alert-only path')
  }

  // ---- 5. Legacy description-hash migration is one-time and idempotent ----
  process.env[TOOL_GATE_METADATA_ENV] = 'on'
  {
    const { path, store } = await makeStore()
    const legacyHash = toolDescriptionHash(desc)
    const legacy = {
      schemaVersion: 1,
      version: 1,
      bootstrapped: true,
      mode: 'enforce',
      pendingTtlMs: 7 * 24 * 60 * 60 * 1000,
      defaultExpiryDays: null,
      expiryTemplates: [7, 30],
      expiryNoticeLeadMs: 24 * 60 * 60 * 1000,
      expiryNotifications: {},
      approved: {
        memory_get: {
          tool: 'memory_get',
          subject: 'memory_get',
          subjectKind: 'tool',
          objectKind: 'tool',
          hash: legacyHash,
          description: desc,
          approvedAt: '2026-12-01T00:00:00.000Z',
          approvedBy: 'baseline',
          source: 'baseline',
        },
      },
      pending: {},
      alerts: [],
      updatedAt: '2026-12-01T00:00:00.000Z',
    }
    await writeFile(path, `${JSON.stringify(legacy, null, 2)}\n`, 'utf8')
    const reopened = new ToolDescriptionGateStore(path)
    await reopened.init()
    const migrated = reopened.inspectRegistration('memory_get', desc, ['memory_get'], metadataA)
    assert.equal(migrated.action, 'allow', 'legacy approved entry must not block startup after enabling the flag')
    assert.equal(migrated.reason, 'trusted')
    await reopened.flush()
    let status = await reopened.status()
    assert.equal(status.metadataMigrations, 1, 'first registration performs one migration')
    const parts = toolDefinitionMetadataParts({ description: desc, ...metadataA })
    const expectedHash = toolDefinitionMetadataHash(parts)
    assert.equal(status.pending.length, 0)
    const saved = JSON.parse(await readFile(path, 'utf8'))!
    assert.equal(saved.approved.memory_get.hash, expectedHash)
    assert.equal(saved.approved.memory_get.metadataHash, expectedHash)
    assert.equal(saved.approved.memory_get.descriptionHash, legacyHash)

    // Same store, second call: no new migration, no pending block.
    const again = reopened.inspectRegistration('memory_get', desc, ['memory_get'], metadataA)
    assert.equal(again.reason, 'trusted')
    await reopened.flush()
    status = await reopened.status()
    assert.equal(status.metadataMigrations, 1, 'migration is idempotent in the same process')

    // Restart: still one migration and still trusted (no startup block).
    const restarted = new ToolDescriptionGateStore(path)
    await restarted.init()
    const afterRestart = restarted.inspectRegistration('memory_get', desc, ['memory_get'], metadataA)
    assert.equal(afterRestart.action, 'allow')
    assert.equal(afterRestart.reason, 'trusted')
    await restarted.flush()
    const restartedStatus = await restarted.status()
    assert.equal(restartedStatus.metadataMigrations, 1, 'migration is idempotent across restart')
    assert.equal(restartedStatus.pending.length, 0)
  }

  // ---- 6. Metadata-mode approval stays trusted when the flag is turned off ----
  process.env[TOOL_GATE_METADATA_ENV] = 'on'
  {
    const { path, store } = await makeStore()
    store.inspectRegistration('memory_get', desc, ['memory_get'], metadataA)
    await store.finishBootstrap()
    await store.flush()
    delete process.env[TOOL_GATE_METADATA_ENV]
    const flagOff = new ToolDescriptionGateStore(path)
    await flagOff.init()
    const trusted = flagOff.inspectRegistration('memory_get', desc, ['memory_get'], {
      ...metadataA,
      inputSchema: { type: 'object', properties: { changed: { type: 'string' } } },
    })
    assert.equal(trusted.action, 'allow', 'turning the flag off restores description-only trust')
    assert.equal(trusted.reason, 'trusted')
  }

  console.log('PASS R581 gate metadata: schema/title/annotations/output block, canonical no-op passes, migration idempotent, flag-off unchanged')
} finally {
  if (oldEnv === undefined) delete process.env[TOOL_GATE_METADATA_ENV]
  else process.env[TOOL_GATE_METADATA_ENV] = oldEnv
  for (const dir of dirs) await rm(dir, { recursive: true, force: true }).catch(() => undefined)
}
