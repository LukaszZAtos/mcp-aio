/**
 * Real proxy interoperability test for the built HTTP server.
 *
 * Starts nginx and Caddy with the configs in console/deploy/proxy/ in front of
 * dist-server/server.mjs and proves, through each proxy:
 *   - SSE reaches the client live (the first priming chunk arrives long before
 *     the slow tool call finishes, so the proxy is not buffering the stream)
 *   - the SSE response headers (Content-Type, Cache-Control, X-Accel-Buffering)
 *     arrive intact
 *   - Origin is passed untouched (an allowed origin succeeds, a foreign origin
 *     is rejected by the server's Origin check, not by the proxy)
 *   - MCP-Protocol-Version, Mcp-Method and Mcp-Session-Id are passed untouched
 *     (a correct modern request succeeds; a mismatched version gets the
 *     server's own HeaderMismatch 400, so the proxy cannot be rewriting it)
 *
 * Run from console/ after `npm run build:server`:
 *   NGINX_BIN=/path/to/nginx CADDY_BIN=/path/to/caddy npx tsx tests/proxy-interop.test.ts
 */
import { spawn, spawnSync, type ChildProcess } from 'node:child_process'
import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { delimiter, join } from 'node:path'

import {
  MODERN,
  LEGACY,
  consoleRoot,
  delay,
  errorMessage,
  freePort,
  startBuiltServer,
  startSlowUpstream,
  withTimeout,
  type BuiltServer,
  type SlowUpstream,
} from './interop/harness.js'

const ALLOWED_ORIGIN = 'https://allowed.example'
const SLOW_MS = 1600

interface ProxyRun {
  name: string
  version: string
  origin: string
  stop(): Promise<void>
}

interface ProxyResult {
  proxy: string
  version: string
  ok: boolean
  totalMs: number
  checks: Array<{ name: string; ok: boolean; ms: number; detail?: string; error?: string }>
  firstChunkMs?: number
  streamTotalMs?: number
  error?: string
}

function findBinary(name: 'NGINX_BIN' | 'CADDY_BIN', command: string, args: string[]): { path: string; version: string } {
  const candidates: string[] = []
  const fromEnv = process.env[name]?.trim()
  if (fromEnv) candidates.push(fromEnv)
  for (const dir of (process.env.PATH ?? '').split(delimiter)) {
    if (dir) candidates.push(join(dir, command))
  }
  for (const candidate of candidates) {
    const probe = spawnSync(candidate, args, { encoding: 'utf8' })
    if (!probe.error && probe.status === 0) {
      return { path: candidate, version: `${probe.stdout ?? ''}${probe.stderr ?? ''}`.trim().split('\n')[0] ?? command }
    }
  }
  throw new Error(
    `${command} binary not found; set ${name} or add ${command} to PATH. ` +
      'The proxy test does not skip, because an unchecked proxy would hide dropped SSE events.',
  )
}

async function waitForProxy(origin: string, child: ChildProcess, getLogs: () => string): Promise<void> {
  const startedAt = Date.now()
  while (Date.now() - startedAt < 15_000) {
    if (child.exitCode !== null) {
      throw new Error(`proxy exited with code ${child.exitCode} before it was ready:\n${getLogs().slice(-2000)}`)
    }
    try {
      const res = await fetch(`${origin}/mcp?profile=full`)
      await res.arrayBuffer().catch(() => undefined)
      if (res.status > 0) return
    } catch {
      await delay(50)
    }
  }
  throw new Error(`proxy did not become ready within 15 s:\n${getLogs().slice(-2000)}`)
}

async function startNginx(upstreamPort: number): Promise<ProxyRun> {
  const binary = findBinary('NGINX_BIN', 'nginx', ['-v'])
  const prefix = await mkdtemp(join(tmpdir(), 'mcp-interop-nginx-'))
  const port = await freePort()
  const nginxOrigin = `http://127.0.0.1:${port}`
  const template = await readFile(join(consoleRoot, 'deploy', 'proxy', 'nginx-mcp.conf'), 'utf8')
  const serverConf = template
    .replaceAll('__PROXY_LISTEN__', `127.0.0.1:${port}`)
    .replaceAll('__UPSTREAM__', `127.0.0.1:${upstreamPort}`)
  await mkdir(join(prefix, 'temp'), { recursive: true })
  const serverConfPath = join(prefix, 'mcp-server.conf')
  const mainConfPath = join(prefix, 'nginx.conf')
  await writeFile(serverConfPath, serverConf, 'utf8')
  await writeFile(
    mainConfPath,
    [
      'worker_processes 1;',
      'daemon off;',
      `pid ${join(prefix, 'nginx.pid')};`,
      `error_log ${join(prefix, 'error.log')} warn;`,
      'events { worker_connections 128; }',
      'http {',
      `  access_log ${join(prefix, 'access.log')};`,
      `  client_body_temp_path ${join(prefix, 'temp', 'client_body')};`,
      `  proxy_temp_path ${join(prefix, 'temp', 'proxy')};`,
      `  fastcgi_temp_path ${join(prefix, 'temp', 'fastcgi')};`,
      `  uwsgi_temp_path ${join(prefix, 'temp', 'uwsgi')};`,
      `  scgi_temp_path ${join(prefix, 'temp', 'scgi')};`,
      `  include ${serverConfPath};`,
      '}',
      '',
    ].join('\n'),
    'utf8',
  )
  let logs = ''
  const child = spawn(binary.path, ['-p', prefix, '-c', mainConfPath], {
    cwd: consoleRoot,
    stdio: ['ignore', 'pipe', 'pipe'],
  })
  child.stdout?.on('data', (chunk) => {
    logs += String(chunk)
  })
  child.stderr?.on('data', (chunk) => {
    logs += String(chunk)
  })
  const stop = async (): Promise<void> => {
    if (child.exitCode === null) {
      child.kill('SIGTERM')
      await Promise.race([new Promise<void>((done) => child.once('exit', () => done())), delay(2500)])
      if (child.exitCode === null) child.kill('SIGKILL')
    }
    await rm(prefix, { recursive: true, force: true }).catch(() => undefined)
  }
  try {
    await waitForProxy(nginxOrigin, child, () => logs)
    return { name: 'nginx', version: binary.version, origin: nginxOrigin, stop }
  } catch (error) {
    await stop()
    throw error
  }
}

async function startCaddy(upstreamPort: number): Promise<ProxyRun> {
  const binary = findBinary('CADDY_BIN', 'caddy', ['version'])
  const prefix = await mkdtemp(join(tmpdir(), 'mcp-interop-caddy-'))
  const port = await freePort()
  const caddyOrigin = `http://127.0.0.1:${port}`
  const template = await readFile(join(consoleRoot, 'deploy', 'proxy', 'Caddyfile'), 'utf8')
  const caddyfile = `{\n\tadmin off\n}\n${template
    .replaceAll('__PROXY_PORT__', String(port))
    .replaceAll('__UPSTREAM__', `127.0.0.1:${upstreamPort}`)}`
  const configPath = join(prefix, 'Caddyfile')
  await writeFile(configPath, caddyfile, 'utf8')
  let logs = ''
  const child = spawn(binary.path, ['run', '--config', configPath, '--adapter', 'caddyfile', '--watch=false'], {
    cwd: consoleRoot,
    env: {
      ...process.env,
      XDG_CONFIG_HOME: join(prefix, 'config'),
      XDG_DATA_HOME: join(prefix, 'data'),
    },
    stdio: ['ignore', 'pipe', 'pipe'],
  })
  child.stdout?.on('data', (chunk) => {
    logs += String(chunk)
  })
  child.stderr?.on('data', (chunk) => {
    logs += String(chunk)
  })
  const stop = async (): Promise<void> => {
    if (child.exitCode === null) {
      child.kill('SIGTERM')
      await Promise.race([new Promise<void>((done) => child.once('exit', () => done())), delay(2500)])
      if (child.exitCode === null) child.kill('SIGKILL')
    }
    await rm(prefix, { recursive: true, force: true }).catch(() => undefined)
  }
  try {
    await waitForProxy(caddyOrigin, child, () => logs)
    return { name: 'caddy', version: binary.version, origin: caddyOrigin, stop }
  } catch (error) {
    await stop()
    throw error
  }
}

function lastSseJson(text: string): Record<string, unknown> | null {
  let last: Record<string, unknown> | null = null
  for (const line of text.split(/\r?\n/)) {
    if (!line.startsWith('data:')) continue
    const data = line.slice(5).trim()
    if (!data) continue
    try {
      last = JSON.parse(data) as Record<string, unknown>
    } catch {
      // Priming events carry no data and non-JSON comments are ignored.
    }
  }
  return last
}

async function runProxyChecks(proxy: ProxyRun, server: BuiltServer, slow: SlowUpstream): Promise<ProxyResult> {
  const result: ProxyResult = { proxy: proxy.name, version: proxy.version, ok: false, totalMs: 0, checks: [] }
  const started = performance.now()
  let current = 'initialize through proxy'
  const check = async (name: string, fn: () => Promise<string | void>): Promise<void> => {
    current = name
    const stepStarted = performance.now()
    try {
      const detail = await fn()
      result.checks.push({
        name,
        ok: true,
        ms: Math.round(performance.now() - stepStarted),
        ...(detail ? { detail } : {}),
      })
    } catch (error) {
      const message = errorMessage(error)
      result.checks.push({
        name,
        ok: false,
        ms: Math.round(performance.now() - stepStarted),
        error: message.slice(0, 500),
      })
      throw error
    }
  }
  const jsonHeaders = {
    'Content-Type': 'application/json',
    Accept: 'application/json, text/event-stream',
    Authorization: `Bearer ${server.token}`,
  }

  try {
    let sid = ''
    await check('initialize through proxy', async () => {
      const res = await fetch(`${proxy.origin}/mcp?profile=full`, {
        method: 'POST',
        headers: {
          ...jsonHeaders,
          Origin: ALLOWED_ORIGIN,
          'MCP-Protocol-Version': LEGACY,
        },
        body: JSON.stringify({
          jsonrpc: '2.0',
          id: 1,
          method: 'initialize',
          params: {
            protocolVersion: LEGACY,
            capabilities: {},
            clientInfo: { name: 'proxy-interop', version: '1.0.0' },
          },
        }),
      })
      const text = await res.text()
      if (res.status !== 200) throw new Error(`initialize status ${res.status}: ${text.slice(0, 300)}`)
      const contentType = res.headers.get('content-type') ?? ''
      if (!contentType.includes('text/event-stream')) throw new Error(`unexpected content-type ${contentType}`)
      const cacheControl = res.headers.get('cache-control') ?? ''
      if (!cacheControl.includes('no-cache') || !cacheControl.includes('no-transform')) {
        throw new Error(`Cache-Control changed by proxy: ${cacheControl}`)
      }
      const buffering = res.headers.get('x-accel-buffering')
      if (buffering !== 'no') throw new Error(`X-Accel-Buffering arrived as ${JSON.stringify(buffering)}; expected "no"`)
      const payload = lastSseJson(text)
      if (!payload || (payload.result as { protocolVersion?: string } | undefined)?.protocolVersion !== LEGACY) {
        throw new Error(`initialize response did not negotiate ${LEGACY}: ${text.slice(0, 300)}`)
      }
      sid = res.headers.get('mcp-session-id') ?? ''
      if (!sid || !/^mcp_[a-f0-9]{32}$/.test(sid)) throw new Error(`legacy session id missing through proxy: ${sid}`)
      return `session=${sid.slice(0, 12)}...`
    })

    await check('Origin and version headers pass untouched', async () => {
      const modernBody = {
        jsonrpc: '2.0',
        id: 2,
        method: 'tools/list',
        params: {
          _meta: {
            'io.modelcontextprotocol/protocolVersion': MODERN,
            'io.modelcontextprotocol/clientInfo': { name: 'proxy-interop', version: '1.0.0' },
            'io.modelcontextprotocol/clientCapabilities': {},
          },
        },
      }
      const allowed = await fetch(`${proxy.origin}/mcp?profile=full`, {
        method: 'POST',
        headers: {
          ...jsonHeaders,
          Origin: ALLOWED_ORIGIN,
          'MCP-Protocol-Version': MODERN,
          'Mcp-Method': 'tools/list',
        },
        body: JSON.stringify(modernBody),
      })
      const allowedText = await allowed.text()
      if (allowed.status !== 200) {
        throw new Error(`modern request with allowed Origin failed (${allowed.status}): ${allowedText.slice(0, 300)}`)
      }
      const allowedJson = JSON.parse(allowedText) as { result?: { resultType?: string; tools?: unknown[] } }
      if (allowedJson.result?.resultType !== 'complete') {
        throw new Error(`modern response lost resultType: ${allowedText.slice(0, 300)}`)
      }

      const foreign = await fetch(`${proxy.origin}/mcp?profile=full`, {
        method: 'POST',
        headers: {
          ...jsonHeaders,
          Origin: 'https://foreign.example',
          'MCP-Protocol-Version': MODERN,
          'Mcp-Method': 'tools/list',
        },
        body: JSON.stringify(modernBody),
      })
      const foreignText = await foreign.text()
      if (foreign.status !== 403) {
        throw new Error(`foreign Origin should reach the server and be rejected with 403, got ${foreign.status}: ${foreignText.slice(0, 300)}`)
      }

      const mismatch = await fetch(`${proxy.origin}/mcp?profile=full`, {
        method: 'POST',
        headers: {
          ...jsonHeaders,
          Origin: ALLOWED_ORIGIN,
          'MCP-Protocol-Version': LEGACY,
          'Mcp-Method': 'tools/list',
        },
        body: JSON.stringify(modernBody),
      })
      const mismatchText = await mismatch.text()
      const mismatchJson = lastSseJson(mismatchText) ?? (JSON.parse(mismatchText) as Record<string, unknown>)
      const errorCode = (mismatchJson.error as { code?: number } | undefined)?.code
      if (mismatch.status !== 400 || errorCode !== -32020) {
        throw new Error(`mismatched version should get the server's 400/-32020, got ${mismatch.status}/${String(errorCode)}: ${mismatchText.slice(0, 300)}`)
      }
      return 'allowed=200 foreign=403 version mismatch=400/-32020'
    })

    await check('legacy session header passes untouched', async () => {
      const res = await fetch(`${proxy.origin}/mcp?profile=full`, {
        method: 'POST',
        headers: {
          ...jsonHeaders,
          Origin: ALLOWED_ORIGIN,
          'MCP-Protocol-Version': LEGACY,
          'Mcp-Session-Id': sid,
        },
        body: JSON.stringify({ jsonrpc: '2.0', id: 3, method: 'tools/list', params: {} }),
      })
      const text = await res.text()
      if (res.status !== 200) throw new Error(`session request failed (${res.status}): ${text.slice(0, 300)}`)
      if (res.headers.get('mcp-session-id') !== sid) {
        throw new Error(`Mcp-Session-Id was not echoed unchanged: ${res.headers.get('mcp-session-id')}`)
      }
      if (!text.includes('id:')) throw new Error('session SSE response lost event ids (session header missing?)')
      return 'session id echoed, event ids present'
    })

    await check('SSE streams live through proxy', async () => {
      const id = `proxy-${proxy.name}-${Date.now()}`
      const startedAt = performance.now()
      const res = await fetch(`${proxy.origin}/mcp?profile=full`, {
        method: 'POST',
        headers: {
          ...jsonHeaders,
          Origin: ALLOWED_ORIGIN,
          'MCP-Protocol-Version': LEGACY,
          'Mcp-Session-Id': sid,
        },
        body: JSON.stringify({
          jsonrpc: '2.0',
          id: 4,
          method: 'tools/call',
          params: { name: 'web_fetch', arguments: { url: slow.urlFor(SLOW_MS, id) } },
        }),
      })
      if (res.status !== 200) throw new Error(`SSE tool call failed (${res.status}): ${(await res.text()).slice(0, 300)}`)
      if (!(res.headers.get('content-type') ?? '').includes('text/event-stream')) {
        throw new Error(`SSE tool call content-type: ${res.headers.get('content-type')}`)
      }
      if ((res.headers.get('x-accel-buffering') ?? '').toLowerCase() !== 'no') {
        throw new Error(`SSE tool call X-Accel-Buffering: ${JSON.stringify(res.headers.get('x-accel-buffering'))}`)
      }
      const cacheControl = res.headers.get('cache-control') ?? ''
      if (!cacheControl.includes('no-cache') || !cacheControl.includes('no-transform')) {
        throw new Error(`SSE tool call Cache-Control: ${cacheControl}`)
      }
      const reader = res.body?.getReader()
      if (!reader) throw new Error('SSE tool call has no response body')
      const decoder = new TextDecoder()
      let firstChunkAt: number | null = null
      let firstChunk = ''
      let allText = ''
      let chunks = 0
      for (;;) {
        const { done, value } = await reader.read()
        if (done) break
        if (value) {
          const elapsed = performance.now() - startedAt
          if (firstChunkAt === null) {
            firstChunkAt = elapsed
            firstChunk = decoder.decode(value, { stream: true })
          }
          chunks += 1
          allText += decoder.decode(value, { stream: true })
        }
      }
      allText += decoder.decode()
      const totalMs = performance.now() - startedAt
      if (firstChunkAt === null) throw new Error('SSE stream produced no chunks')
      result.firstChunkMs = Math.round(firstChunkAt)
      result.streamTotalMs = Math.round(totalMs)
      if (!/^id:\s*\S+/m.test(firstChunk)) {
        throw new Error(`first chunk is not the priming event: ${JSON.stringify(firstChunk.slice(0, 200))}`)
      }
      if (firstChunkAt > 700) {
        throw new Error(`first SSE chunk took ${Math.round(firstChunkAt)} ms; proxy is buffering the stream`)
      }
      if (totalMs - firstChunkAt < 500) {
        throw new Error(
          `SSE stream ended too soon after the first chunk (first ${Math.round(firstChunkAt)} ms, total ${Math.round(totalMs)} ms); proxy buffered it`,
        )
      }
      if (!allText.includes('slow-ok') && !allText.includes('"id":4')) {
        throw new Error(`SSE stream is missing the tool result: ${allText.slice(-300)}`)
      }
      return `first chunk ${Math.round(firstChunkAt)} ms, total ${Math.round(totalMs)} ms, ${chunks} chunks`
    })

    result.ok = true
  } catch (error) {
    result.ok = false
    result.error = `at ${current}: ${errorMessage(error)}`
  } finally {
    result.totalMs = Math.round(performance.now() - started)
  }
  return result
}

async function main(): Promise<void> {
  const slow = await startSlowUpstream()
  const server = await startBuiltServer({ allowedOrigins: [ALLOWED_ORIGIN] })
  const upstream = new URL(server.base)
  const upstreamPort = Number(upstream.port)
  const results: ProxyResult[] = []
  try {
    const proxies: ProxyRun[] = []
    try {
      proxies.push(await startNginx(upstreamPort))
    } catch (error) {
      console.error(`[proxy] nginx setup failed: ${errorMessage(error)}`)
      results.push({ proxy: 'nginx', version: 'setup-failed', ok: false, totalMs: 0, checks: [], error: errorMessage(error) })
    }
    try {
      proxies.push(await startCaddy(upstreamPort))
    } catch (error) {
      console.error(`[proxy] caddy setup failed: ${errorMessage(error)}`)
      results.push({ proxy: 'caddy', version: 'setup-failed', ok: false, totalMs: 0, checks: [], error: errorMessage(error) })
    }
    for (const proxy of proxies) {
      const result = await runProxyChecks(proxy, server, slow)
      results.push(result)
      console.log(
        `[proxy] ${result.ok ? 'PASS' : 'FAIL'} ${result.proxy} ${result.version} ${result.totalMs} ms ` +
          `(first SSE chunk ${result.firstChunkMs ?? '?'} ms, stream ${result.streamTotalMs ?? '?'} ms)`,
      )
      for (const step of result.checks) {
        console.log(
          `[proxy]   ${step.ok ? 'ok  ' : 'FAIL'} ${step.name.padEnd(38)} ${String(step.ms).padStart(5)} ms` +
            (step.detail ? `  ${step.detail}` : '') +
            (step.error ? `  ${step.error}` : ''),
        )
      }
      if (!result.ok) console.log(`[proxy]   ${result.error ?? 'failed'}`)
    }
    for (const proxy of proxies) await proxy.stop()
  } finally {
    await server.stop()
    await slow.close()
  }
  await writeFile(
    process.env.PROXY_RESULTS_OUT?.trim() || join(tmpdir(), 'mcp-proxy-results.json'),
    `${JSON.stringify({ date: new Date().toISOString(), results }, null, 2)}\n`,
    'utf8',
  )
  const failed = results.filter((result) => !result.ok)
  if (failed.length > 0) {
    throw new Error(
      `proxy tests failed: ${failed.map((result) => `${result.proxy}: ${result.error ?? 'unknown'}`).join('; ')}`,
    )
  }
  console.log(`[proxy] nginx and Caddy passed (${results.length} proxies)`)
}

main().catch((error) => {
  console.error(`[proxy] FAILED: ${errorMessage(error)}`)
  process.exitCode = 1
})
