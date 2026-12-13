/**
 * Live proof for store record quarantine.
 *
 * Phase "seed" writes three memory notes through a real MCP client. The runner
 * then cuts one file in half and restarts the server. Phase "verify" reads the
 * same home: memory_list must return two notes and one corrupt key, the file
 * must lie in quarantine, and the next write must still work.
 *
 *   AGENT_AUDIT_BASE=http://127.0.0.1:3000 AGENT_AUDIT_PASSCODE=... \
 *     QUARANTINE_PHASE=seed npx tsx scripts/store-quarantine-audit.mts
 */
import { existsSync } from 'node:fs'
import { mkdir, readdir, writeFile } from 'node:fs/promises'
import { join } from 'node:path'

import { Client, StreamableHTTPClientTransport } from '@modelcontextprotocol/client'

const base = process.env.AGENT_AUDIT_BASE ?? 'http://127.0.0.1:3000'
const passcode = process.env.AGENT_AUDIT_PASSCODE ?? 'acc-pass-2026'
const phase = process.env.QUARANTINE_PHASE ?? 'verify'
const home = process.env.AGENT_ENV_HOME ?? '/tmp/acc-quarantine'
const outDir = join(process.cwd(), 'docs', 'proof-store-quarantine')
const keys = ['quarantine/alpha', 'quarantine/beta', 'quarantine/gamma']
const memoryFile = join(home, 'memory', `${Buffer.from(keys[1]!, 'utf8').toString('base64url')}.json`)

const post = (path: string, body: unknown) =>
  fetch(base + path, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(body),
  }).then((response) => response.json() as Promise<Record<string, any>>)

let session = await post('/api/auth/login', { credential: passcode })
if (!session.sessionToken) session = await post('/api/auth/claim', { passcode })
const sessionToken = session.sessionToken as string
if (!sessionToken) throw new Error('The audit could not open an operator session.')

const tokenResponse = await fetch(base + '/api/tokens', {
  method: 'POST',
  headers: { 'content-type': 'application/json', authorization: `Bearer ${sessionToken}` },
  body: JSON.stringify({ label: `quarantine-audit-${Date.now()}`, role: 'admin', mcpProfile: 'full' }),
})
const tokenBody = (await tokenResponse.json()) as { token?: string }
if (!tokenBody.token) throw new Error('Token mint failed.')

const transport = new StreamableHTTPClientTransport(new URL(base + '/mcp?profile=full'), {
  requestInit: { headers: { authorization: `Bearer ${tokenBody.token}` } },
})
const client = new Client({ name: 'store-quarantine-audit', version: '1.0.0' })
await client.connect(transport)

const call = async (tool: string, args: Record<string, unknown>) => {
  const result = await client.callTool({ name: tool, arguments: args })
  const text = (result.content ?? []).map((item: any) => (item?.type === 'text' ? item.text : '')).join('\n')
  let json: Record<string, any> = {}
  try {
    json = JSON.parse(text) as Record<string, any>
  } catch {
    json = { raw: text }
  }
  return { tool, ok: !(result as any).isError, text, json }
}

if (phase === 'seed') {
  for (const key of keys) {
    const saved = await call('memory_set', { key, value: `live proof note ${key}`, tags: ['quarantine-proof'] })
    if (!saved.ok) throw new Error(`memory_set ${key} failed: ${saved.text}`)
  }
  const list = await call('memory_list', {})
  if (list.json.count !== 3) throw new Error(`seed expected 3 notes, saw ${list.json.count}`)
  console.log(`SEED OK 3 notes, ${memoryFile}`)
  await client.close()
  process.exit(0)
}

const list = await call('memory_list', {})
const overview = await call('env_overview', {})
const got = await call('memory_get', { key: keys[1] })
const after = await call('memory_set', { key: 'quarantine/delta', value: 'written next to a bad record' })
const relisted = await call('memory_list', {})
const quarantineDir = join(home, '.quarantine', 'memory')
const quarantined = existsSync(quarantineDir) ? await readdir(quarantineDir) : []

const checks = [
  { name: 'memory_list count is 2', ok: list.json.count === 2, detail: `count=${list.json.count}` },
  { name: 'corrupt.count is 1', ok: list.json.corrupt?.count === 1, detail: JSON.stringify(list.json.corrupt?.keys) },
  { name: 'corrupt key is quarantine/beta', ok: JSON.stringify(list.json.corrupt?.keys) === JSON.stringify([keys[1]]), detail: JSON.stringify(list.json.corrupt?.keys) },
  { name: 'corrupt.quarantineDir', ok: list.json.corrupt?.quarantineDir === quarantineDir, detail: String(list.json.corrupt?.quarantineDir) },
  { name: 'recover text', ok: /memory_set/.test(String(list.json.corrupt?.recover)), detail: String(list.json.corrupt?.recover).slice(0, 80) },
  { name: 'memory_get names quarantine', ok: !got.ok && /quarantine/i.test(got.text), detail: got.text.slice(0, 100) },
  { name: 'write next to bad record', ok: after.ok && relisted.json.count === 3, detail: `count=${relisted.json.count}` },
  { name: 'env_overview corrupt', ok: overview.json.corrupt?.count >= 1, detail: `count=${overview.json.corrupt?.count}` },
  { name: 'file in quarantine', ok: quarantined.some((name) => name.endsWith('.json')), detail: quarantined.join(',') },
  { name: 'original path free', ok: !existsSync(memoryFile), detail: memoryFile },
]

await mkdir(outDir, { recursive: true })
await writeFile(
  join(outDir, 'mcp-proof.json'),
  `${JSON.stringify({ at: new Date().toISOString(), base, home, checks, memoryList: list.json, memoryGet: got.text, envOverviewCorrupt: overview.json.corrupt }, null, 2)}\n`,
  'utf8',
)
for (const check of checks) console.log(`${check.ok ? 'PASS' : 'FAIL'}  ${check.name} — ${check.detail}`)
await client.close()
if (checks.some((check) => !check.ok)) process.exit(1)
console.log('STORE QUARANTINE LIVE PROOF PASSED')
