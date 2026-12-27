/**
 * Dziennik (audit) endpoint suite.
 *
 * Boots the real console on a seeded trace store and checks the filters,
 * keyset cursor paging, CSV export and secret redaction of GET /api/audit and
 * GET /api/audit/export.csv. A secret placed in tool arguments must come back
 * only as a redaction marker, never as the raw value.
 *
 * Run from console/:
 *   npx tsx tests/audit.test.ts
 */
import assert from 'node:assert/strict'
import { spawn, type ChildProcess } from 'node:child_process'
import { mkdir, rm, writeFile } from 'node:fs/promises'
import { createServer } from 'node:net'
import { join } from 'node:path'

const API_TOKEN = 'audit-test-token'
const RAW_API_KEY = 'sk-proj-ABCDEFGHIJKLMNOPQRSTUVWX123456'
const RAW_AENV_TOKEN = 'aenv_abcdefghijklmnopqrstuvwxyz123456'

function freePort(): Promise<number> {
  return new Promise((accept, reject) => {
    const probe = createServer()
    probe.once('error', reject)
    probe.listen(0, '127.0.0.1', () => {
      const address = probe.address()
      const port = typeof address === 'object' && address ? address.port : 0
      probe.close(() => accept(port))
    })
  })
}

async function waitForServer(base: string, deadlineMs: number): Promise<void> {
  const stop = Date.now() + deadlineMs
  while (Date.now() < stop) {
    try {
      const answer = await fetch(`${base}/api/auth/status`)
      if (answer.ok) return
    } catch {
      // not up yet
    }
    await new Promise((done) => setTimeout(done, 300))
  }
  throw new Error(`console did not answer on ${base}`)
}

type AnyRecord = Record<string, any>

async function main(): Promise<void> {
  const root = join('/tmp', `console-audit-${Date.now()}-${Math.random().toString(16).slice(2)}`)
  const home = join(root, 'home')
  const tracesDir = join(home, 'traces')
  await mkdir(tracesDir, { recursive: true })
  const now = Date.now()
  const at = (minutesAgo: number) => new Date(now - minutesAgo * 60_000).toISOString()
  const events = [
    {
      id: 'aud-1',
      ts: at(5),
      sessionId: 's1',
      agent: 'audit-agent',
      kind: 'tool',
      tool: 'memory_list',
      status: 'ok',
      durationMs: 12,
      args: JSON.stringify({ query: 'hello' }),
      outputChars: 120,
      outputBytes: 120,
      resultTokens: 30,
      tokens: 40,
      profile: 'full',
      traceId: 'a'.repeat(32),
    },
    {
      id: 'aud-2',
      ts: at(10),
      sessionId: 's1',
      agent: 'audit-agent',
      kind: 'tool',
      tool: 'fs_read',
      status: 'error',
      durationMs: 34,
      args: JSON.stringify({ apiKey: RAW_API_KEY, token: RAW_AENV_TOKEN, path: 'README.md' }),
      error: 'INVALID_ARGUMENTS: path is required',
      outputChars: 80,
      resultTokens: 20,
      tokens: 60,
      profile: 'full',
      traceId: 'b'.repeat(32),
    },
    {
      id: 'aud-3',
      ts: at(20),
      sessionId: 's2',
      agent: 'audit-agent',
      kind: 'tool',
      tool: 'task_add',
      status: 'error',
      durationMs: 2,
      args: JSON.stringify({ title: 'blocked task' }),
      error: 'TOKEN_BUDGET_EXCEEDED: session budget exceeded',
      outputChars: 40,
      resultTokens: 10,
      tokens: 15,
      profile: 'gateway',
      meta: { budgetStop: true, scope: 'session' },
    },
    {
      id: 'aud-4',
      ts: at(2 * 24 * 60),
      sessionId: 's3',
      agent: 'audit-agent',
      kind: 'tool',
      tool: 'memory_get',
      status: 'ok',
      durationMs: 7,
      args: JSON.stringify({ key: 'old' }),
      outputChars: 50,
      resultTokens: 12,
      tokens: 20,
      profile: 'full',
    },
    {
      id: 'aud-5',
      ts: at(10 * 24 * 60),
      sessionId: 's4',
      agent: 'audit-agent',
      kind: 'tool',
      tool: 'memory_list',
      status: 'ok',
      durationMs: 3,
      args: '{}',
      outputChars: 10,
      resultTokens: 3,
      tokens: 5,
      profile: 'full',
    },
  ]
  await writeFile(join(tracesDir, 'events.jsonl'), `${events.map((event) => JSON.stringify(event)).join('\n')}\n`, 'utf8')

  const port = await freePort()
  const base = `http://127.0.0.1:${port}`
  const tsx = process.platform === 'win32' ? 'tsx.cmd' : 'tsx'
  let server: ChildProcess | null = null
  try {
    server = spawn(join(process.cwd(), 'node_modules', '.bin', tsx), ['server.ts'], {
      cwd: process.cwd(),
      env: {
        ...process.env,
        NODE_ENV: 'production',
        PORT: String(port),
        AGENT_ENV_HOME: home,
        AGENT_ENV_UI_TOKEN: API_TOKEN,
        AGENT_ENV_DEMO: '',
        AGENT_ENV_SKILL_SYNC: '0',
      },
      stdio: ['ignore', 'pipe', 'pipe'],
    })
    const log: string[] = []
    server.stdout?.on('data', (chunk) => log.push(String(chunk)))
    server.stderr?.on('data', (chunk) => log.push(String(chunk)))
    await waitForServer(base, 60_000)

    const get = async (path: string): Promise<Response> =>
      fetch(`${base}${path}`, { headers: { Authorization: `Bearer ${API_TOKEN}` } })
    const getJson = async (path: string): Promise<AnyRecord> => {
      const response = await get(path)
      const text = await response.text()
      assert.equal(response.status, 200, `${path} must answer 200; body: ${text}; log: ${log.join('').slice(-400)}`)
      return JSON.parse(text) as AnyRecord
    }

    // Default range (day), default limit 50, newest first, installation count.
    const day = await getJson('/api/audit')
    assert.equal(day.ok, true)
    assert.equal(day.limit, 50)
    assert.equal(day.total, 3, 'three calls in the last day')
    assert.equal(day.installationCalls, 5, 'all five calls exist in the installation')
    assert.deepEqual(day.items.map((item: AnyRecord) => item.id), ['aud-1', 'aud-2', 'aud-3'])
    assert.equal(day.nextCursor, null)
    assert.equal(day.items[0].durationMs, 12)
    assert.equal(day.items[0].result, 'success')
    assert.equal(day.items[0].group, 'memory')
    assert.equal(day.items[1].result, 'error')
    assert.equal(day.items[1].errorCode, 'INVALID_ARGUMENTS')
    assert.equal(day.items[1].resultChars, 80)
    assert.equal(day.items[2].result, 'refusal')
    assert.equal(day.items[2].errorCode, 'TOKEN_BUDGET_EXCEEDED')

    // Time ranges.
    assert.equal((await getJson('/api/audit?range=hour')).total, 3)
    assert.equal((await getJson('/api/audit?range=week')).total, 4)
    const customFrom = encodeURIComponent(new Date(now - 3 * 86_400_000).toISOString())
    const customTo = encodeURIComponent(new Date(now - 1 * 86_400_000).toISOString())
    const custom = await getJson(`/api/audit?range=custom&from=${customFrom}&to=${customTo}`)
    assert.deepEqual(custom.items.map((item: AnyRecord) => item.id), ['aud-4'])

    // Cursor paging: two pages cover the day without overlap.
    const first = await getJson('/api/audit?range=day&limit=2')
    assert.deepEqual(first.items.map((item: AnyRecord) => item.id), ['aud-1', 'aud-2'])
    assert.ok(first.nextCursor)
    assert.equal(first.total, 3)
    const second = await getJson(`/api/audit?range=day&limit=2&cursor=${encodeURIComponent(first.nextCursor)}`)
    assert.deepEqual(second.items.map((item: AnyRecord) => item.id), ['aud-3'])
    assert.equal(second.nextCursor, null)
    const seen = [...first.items, ...second.items].map((item: AnyRecord) => item.id)
    assert.equal(new Set(seen).size, 3)

    // Tool, group, profile, session and result filters.
    assert.deepEqual((await getJson('/api/audit?range=day&tool=memory_list')).items.map((i: AnyRecord) => i.id), ['aud-1'])
    assert.equal((await getJson('/api/audit?range=week&tool=memory_list')).total, 1)
    assert.equal((await getJson('/api/audit?range=week&tool=memory_get')).total, 1)
    assert.equal((await getJson('/api/audit?range=week&group=memory')).total, 2)
    assert.deepEqual((await getJson('/api/audit?range=day&group=tasks')).items.map((i: AnyRecord) => i.id), ['aud-3'])
    assert.deepEqual((await getJson('/api/audit?range=day&profile=gateway')).items.map((i: AnyRecord) => i.id), ['aud-3'])
    assert.deepEqual((await getJson('/api/audit?range=day&session=s1')).items.map((i: AnyRecord) => i.id), ['aud-1', 'aud-2'])
    assert.deepEqual((await getJson('/api/audit?range=day&result=success')).items.map((i: AnyRecord) => i.id), ['aud-1'])
    assert.deepEqual((await getJson('/api/audit?range=day&result=error')).items.map((i: AnyRecord) => i.id), ['aud-2'])
    assert.deepEqual((await getJson('/api/audit?range=day&result=refusal')).items.map((i: AnyRecord) => i.id), ['aud-3'])
    assert.equal((await getJson('/api/audit?range=day&tool=fs_read&session=s1&result=error')).total, 1)

    // Secret redaction in the API answer.
    const apiText = JSON.stringify(await getJson('/api/audit?range=day&tool=fs_read'))
    assert.equal(apiText.includes(RAW_API_KEY), false, 'raw API key must not appear in /api/audit')
    assert.equal(apiText.includes(RAW_AENV_TOKEN), false, 'raw token must not appear in /api/audit')
    assert.equal(apiText.includes('[REDACTED:api_key]'), true, 'API key is replaced by its marker')
    assert.equal(apiText.includes('[REDACTED:aenv_token]'), true, 'token is replaced by its marker')

    // CSV export: same filters, header row, redacted values.
    const csvResponse = await get('/api/audit/export.csv?range=day')
    assert.equal(csvResponse.status, 200)
    assert.match(csvResponse.headers.get('content-type') ?? '', /^text\/csv/)
    assert.match(csvResponse.headers.get('content-disposition') ?? '', /attachment; filename="audit-.*\.csv"/)
    const csv = await csvResponse.text()
    assert.ok(csv.startsWith('time,tool,group,profile,session,agent,result,status,duration_ms'), 'CSV header')
    assert.equal(csv.includes(RAW_API_KEY), false, 'raw API key must not appear in CSV')
    assert.equal(csv.includes(RAW_AENV_TOKEN), false, 'raw token must not appear in CSV')
    assert.equal(csv.includes('[REDACTED:api_key]'), true, 'CSV carries the API key marker')
    assert.equal(csv.includes('[REDACTED:aenv_token]'), true, 'CSV carries the token marker')
    assert.equal(csv.includes('fs_read'), true)
    assert.equal(csv.includes('memory_list'), true)
    assert.equal(csv.includes('INVALID_ARGUMENTS'), true)

    const csvFiltered = await (await get('/api/audit/export.csv?range=day&result=refusal')).text()
    assert.equal(csvFiltered.includes('task_add'), true, 'CSV uses the result filter')
    assert.equal(csvFiltered.includes('fs_read'), false, 'CSV excludes other results')
    const csvTool = await (await get('/api/audit/export.csv?range=day&tool=memory_list')).text()
    assert.equal(csvTool.includes('memory_list'), true)
    assert.equal(csvTool.includes('fs_read'), false)
    assert.equal(csvTool.trim().split(/\r?\n/).length, 2, 'header plus one matching row')

    // Invalid filters are rejected.
    assert.equal((await get('/api/audit?range=month')).status, 400)
    assert.equal((await get('/api/audit?result=weird')).status, 400)
    assert.equal((await get('/api/audit?range=custom')).status, 400)

    console.log('audit tests passed: filters, cursor, CSV and secret redaction')
  } finally {
    if (server) {
      server.kill('SIGTERM')
      await new Promise((done) => setTimeout(done, 300))
    }
    await rm(root, { recursive: true, force: true }).catch(() => undefined)
  }
}

main().catch((error) => {
  console.error(error)
  process.exit(1)
})
