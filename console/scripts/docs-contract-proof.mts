/**
 * Live proof for the documentation contract (0.1.28).
 *
 * Opens the running console with a real MCP client, reads the environment
 * overview and writes one note, then stores the result next to the output of
 * `verify:docs` so the proof shows both the live server and the checker.
 *
 *   AGENT_AUDIT_BASE=http://127.0.0.1:3000 AGENT_AUDIT_PASSCODE=... \
 *     npx tsx scripts/docs-contract-proof.mts
 */
import { mkdir, writeFile } from 'node:fs/promises'
import { join } from 'node:path'

import { Client, StreamableHTTPClientTransport } from '@modelcontextprotocol/client'

const base = process.env.AGENT_AUDIT_BASE ?? 'http://127.0.0.1:3000'
const passcode = process.env.AGENT_AUDIT_PASSCODE ?? 'acc-pass-2026'
const outDir = join(process.cwd(), 'docs', 'proof-docs-contract')

const post = (path: string, body: unknown) =>
  fetch(base + path, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(body),
  }).then((response) => response.json() as Promise<Record<string, any>>)

let session = await post('/api/auth/login', { credential: passcode })
if (!session.sessionToken) session = await post('/api/auth/claim', { passcode })
if (!session.sessionToken) throw new Error('The proof could not open an operator session.')

const tokenResponse = await fetch(base + '/api/tokens', {
  method: 'POST',
  headers: { 'content-type': 'application/json', authorization: `Bearer ${session.sessionToken}` },
  body: JSON.stringify({ label: `docs-proof-${Date.now()}`, role: 'admin', mcpProfile: 'full' }),
})
const tokenBody = (await tokenResponse.json()) as { token?: string }
if (!tokenBody.token) throw new Error('Token mint failed.')

const transport = new StreamableHTTPClientTransport(new URL(base + '/mcp?profile=full'), {
  requestInit: { headers: { authorization: `Bearer ${tokenBody.token}` } },
})
const client = new Client({ name: 'docs-contract-proof', version: '1.0.0' })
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
  return { ok: !(result as any).isError, json }
}

const overview = await call('env_overview', {})
const saved = await call('memory_set', { key: 'proof/docs-contract', value: '0.1.28 documentation contract' })
const listed = await call('memory_list', { prefix: 'proof/' })
const health = (await fetch(base + '/api/health').then((response) => response.json())) as Record<string, any>

const checks = [
  { name: 'health is green', ok: health.ok === true || health.status === 'ok', detail: JSON.stringify(health) },
  { name: 'env_overview answers with the server version', ok: typeof overview.json.version === 'string' && overview.json.version.length > 0, detail: String(overview.json.version) },
  { name: 'tool groups are exposed', ok: Object.keys(overview.json.toolGroupCounts ?? {}).length > 0, detail: String(Object.keys(overview.json.toolGroupCounts ?? {}).length) },
  { name: 'memory write works', ok: saved.ok, detail: '' },
  { name: 'memory read-back finds the note', ok: listed.ok && (listed.json.items ?? []).some((item: any) => item.key === 'proof/docs-contract'), detail: `count=${listed.json.count}` },
]

await mkdir(outDir, { recursive: true })
await writeFile(
  join(outDir, 'mcp-proof.json'),
  `${JSON.stringify({ at: new Date().toISOString(), base, version: overview.json.version, checks }, null, 2)}\n`,
  'utf8',
)
for (const check of checks) console.log(`${check.ok ? 'PASS' : 'FAIL'}  ${check.name} — ${check.detail}`)
await client.close()
if (checks.some((check) => !check.ok)) process.exit(1)
console.log('DOCS CONTRACT LIVE PROOF PASSED')
