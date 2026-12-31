/**
 * R548 SEP-2792 per-request user language over real HTTP /mcp requests.
 *
 * Boots the server twice: once with MCP_USER_LANGUAGE=on and once off.
 * Checks pl/de/uk and no-language requests, unknown language fallback plus a
 * warning log, the unchanged old behavior when the flag is off, the response
 * contentLanguage metadata/header, trace meta.language and unchanged tool
 * schemas.
 *
 * Run from console/:
 *   npx tsx tests/user-language-http.test.ts
 */
import assert from 'node:assert/strict'
import { spawn, type ChildProcess } from 'node:child_process'
import { mkdtemp, rm } from 'node:fs/promises'
import { createServer as createNetServer } from 'node:net'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

type Json = Record<string, unknown>

const MODERN = '2026-07-28'
const DETAIL = 'path: Invalid input: expected string, received undefined'
const EN_MESSAGE = `Invalid arguments for tool "fs_read": ${DETAIL}`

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

function parseSse(text: string): unknown[] {
  const events: unknown[] = []
  let data: string[] = []
  const flush = () => {
    if (data.length === 0) return
    try {
      events.push(JSON.parse(data.join('\n')))
    } catch {
      // ignore malformed event
    }
    data = []
  }
  for (const line of text.split(/\r?\n/)) {
    if (line.startsWith('data:')) data.push(line.slice(5).trim())
    else if (line.trim() === '') flush()
  }
  flush()
  return events
}

function rpcPayload(contentType: string, text: string): Json | null {
  if (!text.trim()) return null
  if (contentType.includes('text/event-stream')) {
    const events = parseSse(text) as Json[]
    return events[events.length - 1] ?? null
  }
  return JSON.parse(text) as Json
}

interface Booted {
  base: string
  token: string
  server: ChildProcess
  logs: string[]
  stop: () => Promise<void>
}

async function boot(flag: 'on' | 'off'): Promise<Booted> {
  const port = await freePort()
  const home = await mkdtemp(join(tmpdir(), `mcp-user-language-${flag}-`))
  const token = `user-language-${flag}-token`
  const tsx = process.platform === 'win32' ? 'tsx.cmd' : 'tsx'
  const logs: string[] = []
  const server = spawn(join(process.cwd(), 'node_modules', '.bin', tsx), ['server.ts'], {
    cwd: process.cwd(),
    env: {
      ...process.env,
      NODE_ENV: 'production',
      PORT: String(port),
      AGENT_ENV_HOME: home,
      AGENT_ENV_UI_TOKEN: token,
      AGENT_ENV_DEMO: '',
      AGENT_ENV_SKILL_SYNC: '0',
      MCP_USER_LANGUAGE: flag,
    },
    stdio: ['ignore', 'pipe', 'pipe'],
  })
  server.stdout?.on('data', (chunk) => logs.push(String(chunk)))
  server.stderr?.on('data', (chunk) => logs.push(String(chunk)))
  const base = `http://127.0.0.1:${port}`
  const deadline = Date.now() + 60_000
  let up = false
  while (Date.now() < deadline) {
    try {
      const res = await fetch(`${base}/api/health`)
      if (res.ok) {
        up = true
        break
      }
    } catch {
      // not ready yet
    }
    await new Promise((resolve) => setTimeout(resolve, 200))
  }
  if (!up) {
    server.kill('SIGKILL')
    throw new Error(`server did not start (${flag}); logs: ${logs.join('').slice(-2000)}`)
  }
  return {
    base,
    token,
    server,
    logs,
    stop: async () => {
      await new Promise<void>((resolve) => {
        if (server.exitCode !== null) return resolve()
        const timer = setTimeout(() => {
          server.kill('SIGKILL')
          resolve()
        }, 5000)
        server.once('exit', () => {
          clearTimeout(timer)
          resolve()
        })
        server.kill('SIGTERM')
      })
      await rm(home, { recursive: true, force: true })
    },
  }
}

function modernRequest(method: string, params: Json, language?: string, id = 1): Json {
  return {
    jsonrpc: '2.0',
    id,
    method,
    params: {
      ...params,
      _meta: {
        'io.modelcontextprotocol/protocolVersion': MODERN,
        'io.modelcontextprotocol/clientInfo': { name: 'user-language-test', version: '1.0.0' },
        'io.modelcontextprotocol/clientCapabilities': {},
        ...(language !== undefined ? { 'io.modelcontextprotocol/acceptLanguage': language } : {}),
      },
    },
  }
}

async function rpc(
  ctx: Booted,
  body: Json,
  extraHeaders: Record<string, string> = {},
): Promise<{ status: number; headers: Headers; text: string; payload: Json | null }> {
  const method = String(body.method)
  const name = (body.params as { name?: string } | undefined)?.name
  const res = await fetch(`${ctx.base}/mcp?profile=full`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Accept: 'application/json, text/event-stream',
      Authorization: `Bearer ${ctx.token}`,
      'MCP-Protocol-Version': MODERN,
      'Mcp-Method': method,
      ...(name ? { 'Mcp-Name': name } : {}),
      ...extraHeaders,
    },
    body: JSON.stringify(body),
  })
  const text = await res.text()
  return { status: res.status, headers: res.headers, text, payload: rpcPayload(res.headers.get('content-type') ?? '', text) }
}

function toolResult(payload: Json | null): { text: string; json: Json; meta: Json | undefined; full: Json } {
  assert.ok(payload, 'payload must exist')
  const result = payload.result as Json | undefined
  assert.ok(result, `result missing: ${JSON.stringify(payload).slice(0, 500)}`)
  const content = Array.isArray(result.content) ? (result.content as Array<{ type?: string; text?: string }>) : []
  const text = content.filter((block) => block.type === 'text').map((block) => block.text ?? '').join('\n')
  let json: Json = {}
  try {
    json = JSON.parse(text) as Json
  } catch {
    // non-JSON tool result
  }
  return { text, json, meta: result._meta as Json | undefined, full: result }
}

const on = await boot('on')
const off = await boot('off')
try {
  // --- Flag on: pl, de, uk human-facing error and contentLanguage ---
  const expectations: Array<{ lang: 'pl' | 'de' | 'uk'; message: string; hintPrefix: string; statusLabel: string }> = [
    { lang: 'pl', message: 'Nieprawidłowe argumenty narzędzia „fs_read”:', hintPrefix: 'Popraw te pola: path.', statusLabel: 'pełne' },
    { lang: 'de', message: 'Ungültige Argumente für Werkzeug „fs_read”:', hintPrefix: 'Korrigieren Sie diese Felder: path.', statusLabel: 'vollständig' },
    { lang: 'uk', message: 'Неприпустимі аргументи для інструменту «fs_read»:', hintPrefix: 'Виправте ці поля: path.', statusLabel: 'повне' },
  ]
  for (const expect of expectations) {
    const call = await rpc(on, modernRequest('tools/call', { name: 'fs_read', arguments: {} }, expect.lang))
    assert.equal(call.status, 200, `${expect.lang}: HTTP 200`)
    assert.equal(call.headers.get('content-language'), expect.lang, `${expect.lang}: Content-Language header`)
    assert.ok(call.headers.get('vary')?.includes('Accept-Language'), `${expect.lang}: Vary includes Accept-Language`)
    const result = toolResult(call.payload)
    assert.equal(result.meta?.['io.modelcontextprotocol/contentLanguage'], expect.lang, `${expect.lang}: result _meta.contentLanguage`)
    assert.equal(result.json.code, 'INVALID_ARGUMENTS')
    assert.ok(String(result.json.message).startsWith(expect.message), `${expect.lang}: localized message: ${String(result.json.message)}`)
    assert.ok(String(result.json.hint).startsWith(expect.hintPrefix), `${expect.lang}: localized hint: ${String(result.json.hint)}`)

    // capability_lookup status label flows from the same request language.
    const lookup = await rpc(on, modernRequest('tools/call', { name: 'capability_lookup', arguments: { query: 'symbol search' } }, expect.lang))
    assert.equal(lookup.status, 200)
    const lookupResult = toolResult(lookup.payload)
    assert.equal(lookupResult.meta?.['io.modelcontextprotocol/contentLanguage'], expect.lang)
    const matches = lookupResult.json.matches as Array<{ statusLabel?: string }>
    assert.equal(matches[0]?.statusLabel, expect.statusLabel, `${expect.lang}: localized capability statusLabel`)
  }

  // --- Flag on: request without language defaults to en ---
  const noLang = await rpc(on, modernRequest('tools/call', { name: 'fs_read', arguments: {} }))
  assert.equal(noLang.status, 200)
  assert.equal(noLang.headers.get('content-language'), 'en')
  const noLangResult = toolResult(noLang.payload)
  assert.equal(noLangResult.meta?.['io.modelcontextprotocol/contentLanguage'], 'en')
  assert.equal(noLangResult.json.message, EN_MESSAGE)
  assert.ok(String(noLangResult.json.hint).startsWith('Fix these fields: path.'))

  // --- Flag on: Accept-Language header fallback when metadata is absent ---
  const headerDe = await rpc(on, modernRequest('tools/call', { name: 'fs_read', arguments: {} }), { 'Accept-Language': 'de-DE,de;q=0.9' })
  const headerDeResult = toolResult(headerDe.payload)
  assert.equal(headerDe.headers.get('content-language'), 'de')
  assert.equal(headerDeResult.meta?.['io.modelcontextprotocol/contentLanguage'], 'de')
  assert.ok(String(headerDeResult.json.message).startsWith('Ungültige Argumente für Werkzeug „fs_read”:'))

  // --- Flag on: metadata wins over Accept-Language (pl metadata, de header) ---
  const metaWins = await rpc(on, modernRequest('tools/call', { name: 'fs_read', arguments: {} }, 'pl'), { 'Accept-Language': 'de-DE' })
  assert.equal(metaWins.headers.get('content-language'), 'pl')
  assert.ok(String(toolResult(metaWins.payload).json.message).startsWith('Nieprawidłowe argumenty narzędzia „fs_read”:'))

  // --- Flag on: unknown language -> en, warning in the log, no request error ---
  const beforeLogs = on.logs.join('').length
  const unknown = await rpc(on, modernRequest('tools/call', { name: 'fs_read', arguments: {} }, 'pt-BR'))
  assert.equal(unknown.status, 200)
  assert.equal(unknown.headers.get('content-language'), 'en')
  const unknownResult = toolResult(unknown.payload)
  assert.equal(unknownResult.meta?.['io.modelcontextprotocol/contentLanguage'], 'en')
  assert.equal(unknownResult.json.message, EN_MESSAGE)
  await new Promise((resolve) => setTimeout(resolve, 100))
  const newLogs = on.logs.slice(0).join('').slice(beforeLogs)
  assert.ok(newLogs.includes('Unknown user language') && newLogs.includes('pt-BR') && newLogs.includes('using'), `warning must be logged: ${newLogs.slice(-1000)}`)

  // --- Flag on: trace log carries meta.language and the console reads it ---
  const tracesRes = await fetch(`${on.base}/api/traces?limit=50`, { headers: { Authorization: `Bearer ${on.token}` } })
  assert.equal(tracesRes.status, 200)
  const traces = (await tracesRes.json()) as Json
  const events = traces.events as Array<Json>
  const fsEvents = events.filter((event) => event.tool === 'fs_read')
  const languages = fsEvents.map((event) => (event.meta as Json | undefined)?.language)
  assert.ok(languages.includes('pl'), `trace meta.language has pl: ${JSON.stringify(languages)}`)
  assert.ok(languages.includes('de'))
  assert.ok(languages.includes('uk'))
  assert.ok(languages.includes('en'))

  // --- Flag on: R588 localizes tools/list title/description per request language;
  // names and input/output schemas stay identical, _meta.contentLanguage follows. ---
  const listOn = await rpc(on, modernRequest('tools/list', {}), undefined)
  const listOnPl = await rpc(on, modernRequest('tools/list', {}, 'pl'))
  assert.equal(listOnPl.status, 200)
  assert.equal(listOnPl.headers.get('content-language'), 'pl')
  const listOnPayload = listOn.payload as Json
  const listOnPlPayload = listOnPl.payload as Json
  const listOnTools = (listOnPayload.result as Json).tools as Array<Json>
  const listOnPlTools = (listOnPlPayload.result as Json).tools as Array<Json>
  assert.deepEqual(
    listOnPlTools.map((tool) => ({ name: tool.name, inputSchema: tool.inputSchema, outputSchema: tool.outputSchema })),
    listOnTools.map((tool) => ({ name: tool.name, inputSchema: tool.inputSchema, outputSchema: tool.outputSchema })),
    'request language does not change tool names or schemas',
  )
  const memoryOn = listOnTools.find((tool) => tool.name === 'memory_set')
  const memoryOnPl = listOnPlTools.find((tool) => tool.name === 'memory_set')
  assert.equal(memoryOn?.title, 'Save a persistent memory note')
  assert.equal(memoryOnPl?.title, 'Zapisz notatkę w pamięci trwałej')
  assert.ok(String(memoryOnPl?.description).startsWith('Przechowuj lub dołącz trwałą notatkę'))
  assert.equal((listOnPlPayload.result as Json)._meta && ((listOnPlPayload.result as Json)._meta as Json)['io.modelcontextprotocol/contentLanguage'], 'pl')
  assert.equal(((listOnPayload.result as Json)._meta as Json | undefined)?.['io.modelcontextprotocol/contentLanguage'], 'en')

  // --- Flag off: old behavior, no contentLanguage metadata/header, English text, no trace language ---
  const offPl = await rpc(off, modernRequest('tools/call', { name: 'fs_read', arguments: {} }, 'pl'), { 'Accept-Language': 'pl-PL' })
  assert.equal(offPl.status, 200)
  assert.equal(offPl.headers.get('content-language'), null)
  const offResult = toolResult(offPl.payload)
  assert.equal(offResult.meta?.['io.modelcontextprotocol/contentLanguage'], undefined)
  assert.equal(offResult.json.message, EN_MESSAGE)
  assert.ok(String(offResult.json.hint).startsWith('Fix these fields: path.'))
  const offTracesRes = await fetch(`${off.base}/api/traces?limit=50`, { headers: { Authorization: `Bearer ${off.token}` } })
  const offTraces = (await offTracesRes.json()) as Json
  const offEvents = offTraces.events as Array<Json>
  assert.equal(
    offEvents.filter((event) => event.tool === 'fs_read').some((event) => (event.meta as Json | undefined)?.language !== undefined),
    false,
    'flag off writes no language into trace meta',
  )
  // Flag off with metadata only (no Accept-Language): default stays English as before.
  const offMeta = await rpc(off, modernRequest('tools/call', { name: 'fs_read', arguments: {} }, 'pl'))
  assert.equal(toolResult(offMeta.payload).json.message, EN_MESSAGE)
  const listOff = await rpc(off, modernRequest('tools/list', {}, 'pl'))
  assert.equal(((listOff.payload?.result as Json | undefined)?._meta as Json | undefined)?.['io.modelcontextprotocol/contentLanguage'], undefined)
  assert.equal(
    JSON.stringify((listOff.payload?.result as Json | undefined)?.tools),
    JSON.stringify((listOnPayload.result as Json).tools),
    'tools/list schema text matches between flag off and flag on',
  )
} finally {
  await on.stop()
  await off.stop()
}

console.log('ALL USER LANGUAGE HTTP TESTS PASSED')
