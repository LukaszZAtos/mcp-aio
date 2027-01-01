/**
 * R588: SEP-2792 localization of tool, prompt and resource titles and
 * descriptions. Boots the real server without MCP_USER_LANGUAGE (default on),
 * checks `acceptLanguage: pl, en;q=0.9` -> Polish text and contentLanguage pl,
 * unknown language -> English, prompts/resources/templates follow the same
 * rule, and tool names/schemas never change.
 *
 * Run from console/:
 *   npx tsx tests/r588-tool-language.test.ts
 */
import assert from 'node:assert/strict'
import { spawn } from 'node:child_process'
import { readFileSync } from 'node:fs'
import { mkdtemp, rm } from 'node:fs/promises'
import net from 'node:net'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

const MODERN = '2026-07-28'
const META_KEY = 'io.modelcontextprotocol/acceptLanguage'
const CONTENT_KEY = 'io.modelcontextprotocol/contentLanguage'
type Json = any

// Catalog completeness: every tool/prompt/resource entry has all six languages.
const LANGUAGES = ['en', 'pl', 'de', 'es', 'fr', 'uk'] as const
const catalog = JSON.parse(
  readFileSync(join(process.cwd(), 'agent-env-mcp-server', 'src', 'lib', 'tool-language-catalog.json'), 'utf8'),
) as {
  languages: string[]
  tools: Record<string, { title?: Record<string, string>; description?: Record<string, string> }>
  prompts: Record<string, { title?: Record<string, string>; description?: Record<string, string>; arguments?: Record<string, Record<string, string>> }>
  resources: Record<string, { title?: Record<string, string>; description?: Record<string, string> }>
  resourceTemplates: Record<string, { title?: Record<string, string>; description?: Record<string, string> }>
}
assert.deepEqual(catalog.languages, [...LANGUAGES])
assert.equal(Object.keys(catalog.tools).length, 400)
assert.equal(Object.keys(catalog.prompts).length, 5)
assert.ok(Object.keys(catalog.resources).length >= 20)
assert.ok(Object.keys(catalog.resourceTemplates).length >= 7)
for (const section of ['tools', 'prompts', 'resources', 'resourceTemplates'] as const) {
  for (const [name, entry] of Object.entries(catalog[section])) {
    for (const field of ['title', 'description'] as const) {
      const text = entry[field]
      if (!text) continue
      for (const lang of LANGUAGES) {
        assert.ok(text[lang]?.trim(), `${section}.${name}.${field} missing ${lang}`)
      }
    }
    const entryArgs = (entry as { arguments?: Record<string, Record<string, string>> }).arguments ?? {}
    for (const [arg, text] of Object.entries(entryArgs)) {
      for (const lang of LANGUAGES) {
        assert.ok(text[lang]?.trim(), `${section}.${name}.arguments.${arg} missing ${lang}`)
      }
    }
  }
}

function freePort(): Promise<number> {
  return new Promise((resolve, reject) => {
    const s = net.createServer()
    s.once('error', reject)
    s.listen(0, '127.0.0.1', () => {
      const port = (s.address() as net.AddressInfo).port
      s.close(() => resolve(port))
    })
  })
}

function parseSse(text: string): Json[] {
  const events: Json[] = []
  let data: string[] = []
  const flush = () => {
    if (data.length > 0) {
      events.push(JSON.parse(data.join('\n')))
      data = []
    }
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
    const events = parseSse(text)
    return events[events.length - 1] ?? null
  }
  return JSON.parse(text)
}

interface Booted {
  base: string
  token: string
  stop: () => Promise<void>
}

async function boot(): Promise<Booted> {
  const port = await freePort()
  const home = await mkdtemp(join(tmpdir(), 'mcp-r588-'))
  const token = 'r588-tool-language-token'
  const env: NodeJS.ProcessEnv = {
    ...process.env,
    NODE_ENV: 'production',
    PORT: String(port),
    AGENT_ENV_HOME: home,
    AGENT_ENV_UI_TOKEN: token,
    AGENT_ENV_DEMO: '',
    AGENT_ENV_SKILL_SYNC: '0',
  }
  delete env.MCP_USER_LANGUAGE
  const server = spawn(join(process.cwd(), 'node_modules', '.bin', 'tsx'), ['server.ts'], {
    cwd: process.cwd(),
    env,
    stdio: ['ignore', 'pipe', 'pipe'],
  })
  const logs: string[] = []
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
    throw new Error(`server did not start; logs: ${logs.join('').slice(-2000)}`)
  }
  return {
    base,
    token,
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
        'io.modelcontextprotocol/clientInfo': { name: 'r588-tool-language-test', version: '1.0.0' },
        'io.modelcontextprotocol/clientCapabilities': {},
        ...(language !== undefined ? { [META_KEY]: language } : {}),
      },
    },
  }
}

async function rpc(
  ctx: Booted,
  body: Json,
  extraHeaders: Record<string, string> = {},
): Promise<{ status: number; headers: Headers; payload: Json | null }> {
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
  return { status: res.status, headers: res.headers, payload: rpcPayload(res.headers.get('content-type') ?? '', text) }
}

function resultOf(payload: Json | null): Json {
  assert.ok(payload?.result, `result missing: ${JSON.stringify(payload).slice(0, 500)}`)
  return payload.result
}

const ctx = await boot()
try {
  // 1. acceptLanguage "pl, en;q=0.9" -> Polish description + contentLanguage pl.
  const listPl = await rpc(ctx, modernRequest('tools/list', {}, 'pl, en;q=0.9'))
  assert.equal(listPl.status, 200)
  assert.equal(listPl.headers.get('content-language'), 'pl')
  assert.ok(listPl.headers.get('vary')?.includes('Accept-Language'))
  const toolsPl = resultOf(listPl.payload)
  assert.equal(toolsPl._meta?.[CONTENT_KEY], 'pl')
  const memoryPl = toolsPl.tools.find((tool: Json) => tool.name === 'memory_set')
  assert.ok(memoryPl, 'memory_set must keep its English name')
  assert.equal(memoryPl.title, 'Zapisz notatkę w pamięci trwałej')
  assert.ok(String(memoryPl.description).startsWith('Przechowuj lub dołącz trwałą notatkę'))
  assert.ok(toolsPl.tools.some((tool: Json) => tool.name === 'fs_read'), 'tool names stay English')
  assert.ok(toolsPl.tools.every((tool: Json) => /^[a-z0-9_]+$/.test(tool.name)), 'no tool name is translated')

  // 2. Unknown language -> English fallback, contentLanguage en.
  const listUnknown = await rpc(ctx, modernRequest('tools/list', {}, 'xx-YY, zz;q=0.5'))
  assert.equal(listUnknown.status, 200)
  const toolsUnknown = resultOf(listUnknown.payload)
  assert.equal(toolsUnknown._meta?.[CONTENT_KEY], 'en')
  const memoryEn = toolsUnknown.tools.find((tool: Json) => tool.name === 'memory_set')
  assert.equal(memoryEn.title, 'Save a persistent memory note')
  assert.ok(String(memoryEn.description).startsWith('Store or append a durable note'))
  // Names and input schemas are identical across languages.
  assert.deepEqual(
    toolsPl.tools.map((tool: Json) => tool.name),
    toolsUnknown.tools.map((tool: Json) => tool.name),
  )
  assert.deepEqual(memoryPl.inputSchema, memoryEn.inputSchema)
  assert.deepEqual(memoryPl.outputSchema, memoryEn.outputSchema)

  // 3. Prompts behave the same: localized title/description/argument text, names unchanged.
  const promptsPl = resultOf((await rpc(ctx, modernRequest('prompts/list', {}, 'pl, en;q=0.9'))).payload)
  assert.equal(promptsPl._meta?.[CONTENT_KEY], 'pl')
  const briefing = promptsPl.prompts.find((prompt: Json) => prompt.name === 'briefing')
  assert.ok(briefing, 'prompt name stays English')
  assert.equal(briefing.title, 'Odprawa sesyjna')
  assert.ok(String(briefing.description).startsWith('Otwórz sesję'))
  assert.deepEqual(briefing.arguments.map((arg: Json) => arg.name), ['goal', 'focus'])
  assert.equal(briefing.arguments[0].description, 'Nad czym będziesz pracować')

  // 4. Resources and resource templates behave the same; URIs/names unchanged.
  const resourcesPl = resultOf((await rpc(ctx, modernRequest('resources/list', {}, 'pl, en;q=0.9'))).payload)
  assert.equal(resourcesPl._meta?.[CONTENT_KEY], 'pl')
  const manual = resourcesPl.resources.find((res: Json) => res.uri === 'agentenv://manual')
  assert.ok(manual, 'resource URI stays unchanged')
  assert.equal(manual.name, 'manual')
  assert.equal(manual.title, 'Podręcznik środowiska')
  const templatesPl = resultOf((await rpc(ctx, modernRequest('resources/templates/list', {}, 'pl, en;q=0.9'))).payload)
  assert.equal(templatesPl._meta?.[CONTENT_KEY], 'pl')
  const memoryTemplate = templatesPl.resourceTemplates.find(
    (res: Json) => res.uriTemplate === 'agentenv://memory/{key}',
  )
  assert.ok(memoryTemplate, 'template URI stays unchanged')
  assert.equal(memoryTemplate.name, 'memory-note')
  assert.equal(memoryTemplate.title, 'Notatka pamięci')
  assert.ok(String(memoryTemplate.description).startsWith('Jedna zapisana notatka pamięci'))

  // 5. Unknown language on prompts/resources also falls back to English.
  const promptsUnknown = resultOf((await rpc(ctx, modernRequest('prompts/list', {}, 'pt-BR'))).payload)
  assert.equal(promptsUnknown._meta?.[CONTENT_KEY], 'en')
  assert.equal(promptsUnknown.prompts.find((prompt: Json) => prompt.name === 'briefing').title, 'Session briefing')
  const resourcesUnknown = resultOf((await rpc(ctx, modernRequest('resources/list', {}, 'pt-BR'))).payload)
  assert.equal(resourcesUnknown._meta?.[CONTENT_KEY], 'en')
  assert.equal(resourcesUnknown.resources.find((res: Json) => res.uri === 'agentenv://manual').title, 'Environment manual')

  // 6. HTTP Accept-Language header fallback when _meta is absent.
  const listDe = await rpc(ctx, modernRequest('tools/list', {}), { 'Accept-Language': 'de-DE,de;q=0.9' })
  assert.equal(listDe.headers.get('content-language'), 'de')
  const toolsDe = resultOf(listDe.payload)
  assert.equal(toolsDe._meta?.[CONTENT_KEY], 'de')
  assert.equal(toolsDe.tools.find((tool: Json) => tool.name === 'memory_set').title, 'Speichern Sie eine dauerhafte Erinnerungsnotiz')
} finally {
  await ctx.stop()
}

console.log('ALL R588 TOOL LANGUAGE TESTS PASSED')
