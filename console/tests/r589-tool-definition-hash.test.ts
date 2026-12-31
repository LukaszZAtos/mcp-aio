/**
 * R589 tool definition hash gate regression suite.
 *
 * Covers:
 * - identical server and console hash algorithms; key order and whitespace
 *   do not change the digest; name, description, schema and annotations do;
 * - unchanged definition passes without a prompt; description change
 *   invalidates the old approval; key-order-only change stays trusted;
 * - approving a changed description requires explicit confirmation and the old
 *   approval stops applying until then;
 * - a blocked tool call on the real server carries the readable hash mismatch
 *   reason and lands in the config audit trail.
 *
 * Run from console/:
 *   npx tsx tests/r589-tool-definition-hash.test.ts
 */
import assert from 'node:assert/strict'
import { spawn, type ChildProcess } from 'node:child_process'
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import { createServer as createNetServer } from 'node:net'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

import { toolDefinitionHash as serverToolDefinitionHash } from '../agent-env-mcp-server/src/lib/tool-definition-hash.js'
import { ToolDescriptionGateStore } from '../agent-env-mcp-server/src/store/tool-description-gate.js'
import {
  changedToolDefinitionFields,
  toolDefinitionHash as consoleToolDefinitionHash,
  toolDefinitionHashParts,
} from '../src/lib/tool-definition-hash.js'

type Json = Record<string, any>
const MODERN = '2026-07-28'
const description = 'Read one note by key.'
const metadata = {
  title: 'Read note',
  annotations: { readOnlyHint: true, idempotentHint: true },
  inputSchema: {
    type: 'object',
    properties: { key: { type: 'string', minLength: 1 }, limit: { type: 'number' } },
    required: ['key'],
  },
  outputSchema: { type: 'object', properties: { value: { type: 'string' } }, required: ['value'] },
}
const reorderedMetadata = {
  outputSchema: { required: ['value'], properties: { value: { type: 'string' } }, type: 'object' },
  annotations: { idempotentHint: true, readOnlyHint: true },
  title: '  Read  note  ',
  inputSchema: {
    required: ['key'],
    properties: { limit: { type: 'number' }, key: { minLength: 1, type: 'string' } },
    type: 'object',
  },
}

// ---- 1. Same algorithm in server and console; canonicalization ----
const serverHash = serverToolDefinitionHash({ name: 'memory_get', description, ...metadata })
const consoleHash = consoleToolDefinitionHash({ name: 'memory_get', description, ...metadata })
assert.equal(serverHash, consoleHash, 'server and console compute the same definition hash')
assert.match(serverHash, /^[0-9a-f]{64}$/)
assert.equal(
  serverToolDefinitionHash({ name: 'memory_get', description: `  ${description.replace(' ', '\n ')}  `, ...reorderedMetadata }),
  serverHash,
  'key order and whitespace do not change the hash',
)
assert.equal(consoleToolDefinitionHash({ name: 'memory_get', description: `${description}\r\n`, ...reorderedMetadata }), serverHash)
assert.notEqual(serverToolDefinitionHash({ name: 'memory_get', description: `${description} Extra.`, ...metadata }), serverHash)
assert.notEqual(serverToolDefinitionHash({ name: 'other_tool', description, ...metadata }), serverHash)
assert.notEqual(
  serverToolDefinitionHash({ name: 'memory_get', description, ...metadata, inputSchema: { ...metadata.inputSchema, required: ['key', 'limit'] } }),
  serverHash,
)
assert.notEqual(
  serverToolDefinitionHash({ name: 'memory_get', description, ...metadata, annotations: { ...metadata.annotations, readOnlyHint: false } }),
  serverHash,
)
const partsA = toolDefinitionHashParts({ name: 'memory_get', description, ...metadata })
const partsB = toolDefinitionHashParts({ name: 'memory_get', description: `${description} Extra.`, ...metadata })
assert.deepEqual(changedToolDefinitionFields(partsA, partsB), ['description'])

const dirs: string[] = []
async function makeStore(): Promise<{ dir: string; path: string; store: ToolDescriptionGateStore }> {
  const dir = await mkdtemp(join(tmpdir(), 'r589-gate-'))
  dirs.push(dir)
  const path = join(dir, 'tool-description-gate.json')
  const store = new ToolDescriptionGateStore(path)
  await store.init()
  return { dir, path, store }
}

async function freePort(): Promise<number> {
  return await new Promise((resolve, reject) => {
    const probe = createNetServer()
    probe.once('error', reject)
    probe.listen(0, '127.0.0.1', () => {
      const address = probe.address()
      const port = address && typeof address === 'object' ? address.port : 0
      probe.close(() => resolve(port))
    })
  })
}

function payloadOf(contentType: string, text: string): Json {
  if (!contentType.includes('text/event-stream')) return JSON.parse(text) as Json
  const data = text
    .split('\n')
    .filter((line) => line.startsWith('data:'))
    .map((line) => line.slice(5).trim())
    .filter(Boolean)
  return JSON.parse(data[data.length - 1] ?? '{}') as Json
}

function toolBody(result: Json): Json {
  const text = ((result.result?.content as Array<{ type?: string; text?: string }> | undefined) ?? [])
    .filter((block) => block.type === 'text')
    .map((block) => block.text ?? '')
    .join('\n')
  try {
    return JSON.parse(text) as Json
  } catch {
    return { text }
  }
}

let proc: ChildProcess | null = null
try {
  // ---- 2. Store: description change invalidates approval, key order does not ----
  {
    const { store } = await makeStore()
    const baseline = store.inspectRegistration('memory_get', description, ['memory_get'], metadata)
    assert.equal(baseline.action, 'allow')
    await store.finishBootstrap()

    const unchanged = store.inspectRegistration('memory_get', description, ['memory_get'], metadata)
    assert.equal(unchanged.action, 'allow', 'unchanged definition passes without a prompt')
    assert.equal(unchanged.reason, 'trusted')

    const reordered = store.inspectRegistration('memory_get', `${description}\r\n`, ['memory_get'], reorderedMetadata)
    assert.equal(reordered.action, 'allow', 'key-order-only change does not invalidate approval')
    assert.equal(reordered.reason, 'trusted')

    const changed = store.inspectRegistration('memory_get', `${description} Extra fields.`, ['memory_get'], metadata)
    assert.equal(changed.action, 'block', 'description change invalidates the old approval')
    assert.equal(changed.reason, 'changed')
    const pending = (await store.status()).pending.find((entry) => entry.tool === 'memory_get')
    assert.ok(pending, 'changed definition is pending approval')
    assert.ok(pending!.changedFields?.includes('description'))
    assert.notEqual(pending!.hash, pending!.previousHash)

    const refused = await store.approve('memory_get', 'operator', 'looked at diff', 'tool')
    assert.equal(refused.ok, false, 'changed description approval requires explicit confirmation')
    assert.equal(refused.error, 'confirmation-required')

    const approved = await store.approve('memory_get', 'operator', 'looked at diff', 'tool', undefined, true)
    assert.equal(approved.ok, true, 'confirmed approval succeeds')
    const after = store.inspectRegistration('memory_get', `${description} Extra fields.`, ['memory_get'], metadata)
    assert.equal(after.action, 'allow', 'approved changed definition is trusted')
    assert.equal(after.reason, 'trusted')

    const schemaChanged = store.inspectRegistration(
      'memory_get',
      `${description} Extra fields.`,
      ['memory_get'],
      { ...metadata, inputSchema: { ...metadata.inputSchema, required: ['key', 'limit'] } },
    )
    assert.equal(schemaChanged.action, 'block', 'input schema change invalidates approval')
    const schemaPending = (await store.status()).pending.find((entry) => entry.tool === 'memory_get')
    assert.ok(schemaPending?.changedFields?.includes('inputSchema'))

    const newTool = store.inspectRegistration('brand_new_tool', 'Brand new tool.', ['brand_new_tool'], { inputSchema: { type: 'object' }, annotations: {} })
    assert.equal(newTool.action, 'allow')
    assert.equal(newTool.reason, 'new')
  }

  // ---- 3. Real server: rejection has a readable reason and an audit entry ----
  const home = await mkdtemp(join(tmpdir(), 'r589-server-'))
  const workspace = await mkdtemp(join(tmpdir(), 'r589-ws-'))
  const token = 'r589-admin'
  const tsx = process.platform === 'win32' ? 'tsx.cmd' : 'tsx'
  async function startServer(port: number): Promise<{ proc: ChildProcess; base: string }> {
    const child = spawn(join(process.cwd(), 'node_modules', '.bin', tsx), ['server.ts'], {
      cwd: process.cwd(),
      env: {
        ...process.env,
        NODE_ENV: 'test',
        PORT: String(port),
        AGENT_ENV_HOME: home,
        AGENT_ENV_WORKSPACE_DIR: workspace,
        AGENT_ENV_UI_TOKEN: token,
        AGENT_ENV_DEMO: '',
        AGENT_ENV_SKILL_SYNC: '0',
        AGENT_ENV_TOOL_DESCRIPTION_GUARD: '',
      },
      stdio: ['ignore', 'pipe', 'pipe'],
    })
    const base = `http://127.0.0.1:${port}`
    const deadline = Date.now() + 60_000
    while (Date.now() < deadline) {
      try {
        const res = await fetch(`${base}/api/health`)
        if (res.ok) return { proc: child, base }
      } catch {
        // not ready
      }
      await new Promise((resolve) => setTimeout(resolve, 200))
    }
    child.kill('SIGKILL')
    throw new Error('R589 test server did not start')
  }
  async function stopServer(child: ChildProcess): Promise<void> {
    if (child.exitCode !== null) return
    await new Promise<void>((done) => {
      const timer = setTimeout(() => {
        child.kill('SIGKILL')
        done()
      }, 5000)
      child.once('exit', () => {
        clearTimeout(timer)
        done()
      })
      child.kill('SIGTERM')
    })
  }
  async function api<T>(base: string, path: string, init: RequestInit = {}): Promise<{ status: number; body: T }> {
    const res = await fetch(`${base}${path}`, {
      ...init,
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}`, ...(init.headers ?? {}) },
    })
    return { status: res.status, body: (await res.json()) as T }
  }
  async function mcp(base: string, method: string, params: Json, name?: string): Promise<Json> {
    const headers: Record<string, string> = {
      'Content-Type': 'application/json',
      Accept: 'application/json, text/event-stream',
      Authorization: `Bearer ${token}`,
      'MCP-Protocol-Version': MODERN,
      'Mcp-Method': method,
    }
    if (name) headers['Mcp-Name'] = name
    const res = await fetch(`${base}/mcp?profile=full`, {
      method: 'POST',
      headers,
      body: JSON.stringify({
        jsonrpc: '2.0',
        id: 1,
        method,
        params: {
          ...params,
          _meta: {
            'io.modelcontextprotocol/protocolVersion': MODERN,
            'io.modelcontextprotocol/clientInfo': { name: 'r589-test', version: '1.0.0' },
            'io.modelcontextprotocol/clientCapabilities': {},
          },
        },
      }),
    })
    const text = await res.text()
    return payloadOf(res.headers.get('content-type') ?? '', text) as Json
  }

  try {
    const port1 = await freePort()
    const first = await startServer(port1)
    proc = first.proc
    await mcp(first.base, 'tools/list', {})
    let status: Json = {}
    for (let attempt = 0; attempt < 60; attempt += 1) {
      status = (await api<Json>(first.base, '/api/tool-description-gate')).body
      if (status.bootstrapped === true && status.approvedCount >= 399) break
      await new Promise((resolve) => setTimeout(resolve, 100))
    }
    assert.equal(status.bootstrapped, true)
    assert.ok(status.approvedCount >= 399)
    assert.ok(status.surfacePin?.configured && status.surfacePin?.ok, 'surface pin scan result is reported')
    await stopServer(proc)
    proc = null

    // Make the stored approval stale: old description and a non-R581 hash.
    const gatePath = join(home, 'tool-description-gate.json')
    const gate = JSON.parse(await readFile(gatePath, 'utf8')) as Json
    const oldParts = toolDefinitionHashParts({ name: 'memory_get', description: 'Old approved description.', ...metadata })
    gate.approved.memory_get.hash = '0'.repeat(64)
    gate.approved.memory_get.metadataHash = '0'.repeat(64)
    gate.approved.memory_get.description = 'Old approved description.'
    gate.approved.memory_get.metadataParts = oldParts
    await writeFile(gatePath, JSON.stringify(gate, null, 2))

    const port2 = await freePort()
    const second = await startServer(port2)
    proc = second.proc
    await mcp(second.base, 'tools/list', {})
    const blocked = await mcp(second.base, 'tools/call', { name: 'memory_get', arguments: { key: 'r589/audit' } }, 'memory_get')
    assert.equal(blocked.result?.isError, true, 'mismatching definition hash is rejected (fail closed)')
    const body = toolBody(blocked)
    assert.equal(body.code, 'TOOL_DESCRIPTION_APPROVAL_REQUIRED')
    assert.equal(body.reason, 'changed')
    assert.match(String(body.message), /definition hash .* does not match approved/)
    assert.ok(Array.isArray(body.changedFields) && body.changedFields.includes('description'))
    assert.ok(body.approvedHash && body.definitionHash && body.approvedHash !== body.definitionHash)

    const auditRes = await api<Json>(second.base, '/api/config-audit?category=trusted_description&action=call_blocked&limit=20')
    assert.equal(auditRes.status, 200)
    const auditEntry = (auditRes.body.entries as Json[]).find((entry) => entry.target === 'memory_get')
    assert.ok(auditEntry, 'rejected call lands in the config audit trail')
    assert.equal(auditEntry.after.blocked, true)
    assert.equal(auditEntry.after.hash, body.definitionHash)
    assert.equal(auditEntry.before.approvedHash, body.approvedHash)

    const pendingStatus = await api<Json>(second.base, '/api/tool-description-gate')
    const pending = (pendingStatus.body.pending as Json[]).find((entry) => entry.tool === 'memory_get')
    assert.ok(pending, 'pending approval is listed for the console panel')
    assert.ok(pending.changedFields.includes('description'))
    assert.ok(pending.hash && pending.previousHash && pending.hash !== pending.previousHash)

    const noConfirm = await api<Json>(second.base, '/api/tool-description-gate/approve', {
      method: 'POST',
      body: JSON.stringify({ tool: 'memory_get', note: 'diff reviewed' }),
    })
    assert.equal(noConfirm.status, 400, 'changed description cannot be approved without confirmation')
    assert.equal(noConfirm.body.error, 'confirmation-required')

    const confirmed = await api<Json>(second.base, '/api/tool-description-gate/approve', {
      method: 'POST',
      body: JSON.stringify({ tool: 'memory_get', note: 'diff reviewed', confirm: true, confirmHash: pending.hash }),
    })
    assert.equal(confirmed.status, 200)
    assert.equal(confirmed.body.ok, true)
    const allowed = await mcp(second.base, 'tools/call', { name: 'memory_get', arguments: { key: 'r589/audit' } }, 'memory_get')
    assert.equal(toolBody(allowed).code === 'TOOL_DESCRIPTION_APPROVAL_REQUIRED', false, 'confirmed hash unblocks the tool')

    // Unchanged tools keep working with no prompt after the definition gate.
    const readTool = await mcp(second.base, 'tools/call', { name: 'memory_list', arguments: {} }, 'memory_list')
    assert.equal(toolBody(readTool).code === 'TOOL_DESCRIPTION_APPROVAL_REQUIRED', false, 'unchanged tool is not blocked')
  } finally {
    if (proc) await stopServer(proc)
    await rm(home, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 })
    await rm(workspace, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 })
  }

  console.log('PASS R589 tool definition hash gate: shared hash, key order/whitespace ignored, description change blocks, confirmation required, rejection audited')
} finally {
  for (const dir of dirs) await rm(dir, { recursive: true, force: true }).catch(() => undefined)
}
