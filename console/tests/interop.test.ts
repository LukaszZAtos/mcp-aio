/**
 * Client interoperability suite.
 *
 * Drives the built artifacts in dist-server/ with the official MCP SDK clients:
 *   - TypeScript SDK (@modelcontextprotocol/client) over Streamable HTTP in
 *     2026-07-28 and 2025-11-25, and over stdio against dist-server/stdio.mjs
 *   - Python SDK (mcp) over the same HTTP versions and stdio
 *
 * Every HTTP client runs the same scenario: initialize/connect, tools/list,
 * two tools/call, resources/read, cancel a slow call, drop a live stream and
 * reconnect. Modern 2026-07-28 has no client notifications and a tool call
 * without progress is JSON, so the live stream there is subscriptions/listen.
 *
 * Run from console/ after `npm run build:server`:
 *   PYTHON_BIN=/path/to/python npm run test:interop
 */
import { spawn } from 'node:child_process'
import { readFileSync } from 'node:fs'
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

import { Client, StreamableHTTPClientTransport } from '@modelcontextprotocol/client'
import { StdioClientTransport, getDefaultEnvironment } from '@modelcontextprotocol/client/stdio'

import {
  LEGACY,
  MODERN,
  consoleRoot,
  delay,
  errorMessage,
  startBuiltServer,
  startSlowUpstream,
  stdioBundle,
  withTimeout,
  type SlowUpstream,
} from './interop/harness.js'

interface StepResult {
  name: string
  ok: boolean
  ms: number
  error?: string
}

interface ClientResult {
  client: string
  clientVersion: string
  mode: string
  protocolVersion: string
  ok: boolean
  totalMs: number
  steps: StepResult[]
  metrics: Record<string, unknown>
  python?: string
  error?: string
  errorStage?: string
}

const SLOW_MS = 4000
const CANCEL_LIMIT_MS = 2000
const PYTHON_BIN = process.env.PYTHON_BIN?.trim() || 'python3'
const PYTHON_SCRIPT = join(consoleRoot, 'tests', 'interop', 'python_client.py')
const PYTHON_VERSION = process.env.PYTHON_VERSION_LABEL?.trim() || ''

function clientVersion(): string {
  // The package does not export package.json; read the installed manifest.
  const path = join(consoleRoot, 'node_modules', '@modelcontextprotocol', 'client', 'package.json')
  const manifest = JSON.parse(readFileSync(path, 'utf8')) as { version?: string }
  return manifest.version ?? 'unknown'
}

function toolText(result: { content?: Array<{ type: string; text?: string }> }): string {
  return (result.content ?? [])
    .map((item) => (item.type === 'text' && typeof item.text === 'string' ? item.text : ''))
    .join('\n')
}

async function runNodeHttp(
  base: string,
  token: string,
  network: 'http',
  protocol: string,
  slow: SlowUpstream,
): Promise<ClientResult> {
  const steps: StepResult[] = []
  const metrics: ClientResult['metrics'] = {}
  const started = performance.now()
  const result: ClientResult = {
    client: 'typescript-sdk',
    clientVersion: clientVersion(),
    mode: network,
    protocolVersion: protocol,
    ok: false,
    totalMs: 0,
    steps,
    metrics,
  }
  let current = 'connect'
  const run = async <T>(name: string, fn: () => Promise<T>): Promise<T> => {
    current = name
    const stepStarted = performance.now()
    try {
      const value = await fn()
      steps.push({ name, ok: true, ms: Math.round(performance.now() - stepStarted) })
      return value
    } catch (error) {
      steps.push({
        name,
        ok: false,
        ms: Math.round(performance.now() - stepStarted),
        error: errorMessage(error).slice(0, 500),
      })
      throw error
    }
  }

  const url = `${base}/mcp?profile=full`
  const make = (): { transport: StreamableHTTPClientTransport; client: Client } => {
    const transport = new StreamableHTTPClientTransport(new URL(url), {
      requestInit: { headers: { Authorization: `Bearer ${token}` } },
    })
    const client = new Client(
      { name: 'mcp-aio-interop-ts', version: '1.0.0' },
      { versionNegotiation: { mode: protocol === MODERN ? 'auto' : 'legacy' } },
    )
    return { transport, client }
  }

  let transport: StreamableHTTPClientTransport | null = null
  let client: Client | null = null
  try {
    ;({ transport, client } = make())

    await run('connect', async () => {
      await client!.connect(transport!)
      const negotiated = client!.getNegotiatedProtocolVersion()
      if (negotiated !== protocol) throw new Error(`negotiated ${negotiated ?? 'unknown'}, expected ${protocol}`)
    })

    await run('tools/list', async () => {
      const listed = await client!.listTools()
      const names = new Set(listed.tools.map((tool) => tool.name))
      if (names.size < 10) throw new Error(`expected the full profile tool list, got ${names.size} tools`)
      for (const required of ['memory_set', 'memory_get', 'web_fetch']) {
        if (!names.has(required)) throw new Error(`tools/list is missing ${required}`)
      }
    })

    const key = `interop/ts/${protocol}/${Date.now()}`
    const marker = `typescript-interop-${protocol}`
    await run('tools/call x2', async () => {
      const setResult = await client!.callTool({
        name: 'memory_set',
        arguments: { key, value: marker, tags: ['interop'] },
      })
      if (setResult.isError) throw new Error(`memory_set failed: ${toolText(setResult).slice(0, 300)}`)
      const getResult = await client!.callTool({ name: 'memory_get', arguments: { key } })
      if (getResult.isError || !toolText(getResult).includes(marker)) {
        throw new Error(`memory_get did not return the saved value: ${toolText(getResult).slice(0, 300)}`)
      }
    })

    await run('resources/read', async () => {
      const read = await client!.readResource({ uri: 'agentenv://manual' })
      const text = read.contents
        .map((item) => ('text' in item && typeof item.text === 'string' ? item.text : ''))
        .join('\n')
      if (text.length < 50) throw new Error(`resource agentenv://manual returned ${text.length} chars`)
    })

    await run('cancel call', async () => {
      const controller = new AbortController()
      const requestId = `ts-cancel-${protocol}`
      const pending = client!.callTool(
        { name: 'web_fetch', arguments: { url: slow.urlFor(SLOW_MS, requestId) } },
        { signal: controller.signal },
      )
      const settled = pending.then(
        () => ({ kind: 'resolved' as const }),
        (error: unknown) => ({ kind: 'rejected' as const, error }),
      )
      await slow.waitFor(requestId, (stats) => stats.hits >= 1, 3000, `slow hit ${requestId}`)
      const settleRace = await Promise.race([settled, delay(1).then(() => null)])
      if (settleRace) throw new Error('the slow tool finished before it could be cancelled')
      const abortedAt = performance.now()
      controller.abort()
      const outcome = await Promise.race([settled, delay(2500).then(() => ({ kind: 'timeout' as const }))])
      const cancelMs = Math.round(performance.now() - abortedAt)
      metrics.cancelSettledMs = cancelMs
      if (outcome.kind === 'timeout') throw new Error('call did not end within 2.5 s after abort')
      if (outcome.kind === 'resolved') throw new Error('call resolved despite the abort signal')
      if (cancelMs > CANCEL_LIMIT_MS) throw new Error(`cancel took ${cancelMs} ms (limit ${CANCEL_LIMIT_MS} ms)`)
      const stats = await slow.waitFor(requestId, (s) => s.aborts >= 1, 2500, `server abort of ${requestId}`)
      metrics.cancelUpstreamAbortMs = Math.round(performance.now() - abortedAt)
      metrics.cancelStats = stats
      const after = await client!.listTools()
      if (after.tools.length === 0) throw new Error('tools/list returned no tools after cancellation')
    })

    await run('disconnect mid-stream', async () => {
      if (protocol === LEGACY) {
        const requestId = `ts-drop-${protocol}`
        const pending = client!.callTool({
          name: 'web_fetch',
          arguments: { url: slow.urlFor(SLOW_MS, requestId) },
        })
        const pendingSettled = pending.then(
          () => undefined,
          () => undefined,
        )
        await slow.waitFor(requestId, (stats) => stats.hits >= 1, 3000, `slow hit ${requestId}`)
        const early = await Promise.race([pendingSettled.then(() => true), delay(1).then(() => false)])
        if (early) throw new Error('the slow tool finished before the stream could be dropped')
        await delay(150)
        // Close the transport in the middle of the legacy SSE POST stream.
        await client!.close().catch(() => undefined)
        await withTimeout(Promise.race([pendingSettled, delay(1500)]), 2000, 'cancelled request to settle')
        client = null
        transport = null
      } else {
        const controller = new AbortController()
        const subscription = await client!.listen({ toolsListChanged: true }, { signal: controller.signal })
        if (subscription.honoredFilter.toolsListChanged !== true) {
          throw new Error(`subscriptions/listen did not honor toolsListChanged: ${JSON.stringify(subscription.honoredFilter)}`)
        }
        await delay(150)
        controller.abort()
        const closed = await withTimeout(subscription.closed, 1500, 'subscription stream to close')
        metrics.subscriptionClosedAs = closed
        if (closed !== 'local') throw new Error(`subscription closed as ${closed}, expected local`)
        await client!.close().catch(() => undefined)
        client = null
        transport = null
      }
    })

    await run('reconnect', async () => {
      ;({ transport, client } = make())
      await client.connect(transport)
      const negotiated = client.getNegotiatedProtocolVersion()
      if (negotiated !== protocol) throw new Error(`reconnected at ${negotiated ?? 'unknown'}, expected ${protocol}`)
      const listed = await client.listTools()
      if (listed.tools.length === 0) throw new Error('tools/list returned no tools after reconnecting')
      if (protocol === MODERN) {
        const subscription = await client.listen({ toolsListChanged: true })
        if (subscription.honoredFilter.toolsListChanged !== true) {
          throw new Error(`reconnected listen not honored: ${JSON.stringify(subscription.honoredFilter)}`)
        }
        await subscription.close()
      }
    })

    result.ok = true
  } catch (error) {
    result.ok = false
    result.errorStage = current
    result.error = errorMessage(error)
  } finally {
    if (client) await client.close().catch(() => undefined)
    if (transport) await transport.close().catch(() => undefined)
    result.totalMs = Math.round(performance.now() - started)
  }
  return result
}

async function runNodeStdio(token: string): Promise<ClientResult> {
  const steps: StepResult[] = []
  const metrics: ClientResult['metrics'] = {}
  const started = performance.now()
  const result: ClientResult = {
    client: 'typescript-sdk',
    clientVersion: clientVersion(),
    mode: 'stdio',
    protocolVersion: LEGACY,
    ok: false,
    totalMs: 0,
    steps,
    metrics,
  }
  let current = 'initialize'
  const run = async <T>(name: string, fn: () => Promise<T>): Promise<T> => {
    current = name
    const stepStarted = performance.now()
    try {
      const value = await fn()
      steps.push({ name, ok: true, ms: Math.round(performance.now() - stepStarted) })
      return value
    } catch (error) {
      steps.push({
        name,
        ok: false,
        ms: Math.round(performance.now() - stepStarted),
        error: errorMessage(error).slice(0, 500),
      })
      throw error
    }
  }

  const home = await mkdtemp(join(tmpdir(), 'mcp-interop-stdio-ts-'))
  const transport = new StdioClientTransport({
    command: process.execPath,
    args: [stdioBundle],
    env: {
      ...getDefaultEnvironment(),
      PATH: process.env.PATH ?? '',
      AGENT_ENV_HOME: home,
      AGENT_ENV_WORKSPACE_DIR: consoleRoot,
      AGENT_ENV_PROFILE: 'full',
    },
    stderr: 'pipe',
  })
  let stderr = ''
  transport.stderr?.on('data', (chunk) => {
    stderr += String(chunk)
  })
  const client = new Client({ name: 'mcp-aio-interop-ts-stdio', version: '1.0.0' })
  try {
    await run('initialize', async () => {
      await client.connect(transport)
      const negotiated = client.getNegotiatedProtocolVersion()
      if (negotiated !== LEGACY) throw new Error(`stdio negotiated ${negotiated ?? 'unknown'}, expected ${LEGACY}`)
      if (!client.getServerVersion()) throw new Error('stdio server did not report serverInfo')
    })

    await run('tools/list', async () => {
      const listed = await client.listTools()
      const names = new Set(listed.tools.map((tool) => tool.name))
      if (!names.has('memory_set') || !names.has('memory_get')) {
        throw new Error(`stdio tools/list is missing memory tools (got ${names.size} tools)`)
      }
    })

    const key = `interop/stdio/ts/${Date.now()}`
    const marker = 'typescript-stdio-interop'
    await run('tools/call x2', async () => {
      const setResult = await client.callTool({ name: 'memory_set', arguments: { key, value: marker } })
      if (setResult.isError) throw new Error(`stdio memory_set failed: ${toolText(setResult).slice(0, 300)}`)
      const getResult = await client.callTool({ name: 'memory_get', arguments: { key } })
      if (getResult.isError || !toolText(getResult).includes(marker)) {
        throw new Error(`stdio memory_get failed: ${toolText(getResult).slice(0, 300)}`)
      }
    })

    await run('resources/read', async () => {
      const read = await client.readResource({ uri: 'agentenv://manual' })
      const text = read.contents
        .map((item) => ('text' in item && typeof item.text === 'string' ? item.text : ''))
        .join('\n')
      if (text.length < 50) throw new Error('stdio resource read returned too little text')
    })

    if (/SyntaxError|Unexpected token|JSON at position|invalid JSON/i.test(stderr)) {
      throw new Error(`stdio stderr contains a parse error: ${stderr.slice(-300)}`)
    }
    result.ok = true
  } catch (error) {
    result.ok = false
    result.errorStage = current
    result.error = errorMessage(error)
  } finally {
    await client.close().catch(() => undefined)
    await transport.close().catch(() => undefined)
    await rm(home, { recursive: true, force: true }).catch(() => undefined)
    result.totalMs = Math.round(performance.now() - started)
  }
  return result
}

async function runPython(args: {
  mode: 'http' | 'stdio'
  protocol: string
  base?: string
  token?: string
  slowOrigin?: string
}): Promise<ClientResult> {
  const out = join(tmpdir(), `mcp-interop-python-${args.mode}-${args.protocol.replace(/[^0-9]/g, '')}-${Date.now()}.json`)
  const cliArgs = [PYTHON_SCRIPT, '--mode', args.mode, '--protocol', args.protocol, '--out', out]
  if (args.mode === 'http') {
    cliArgs.push('--url', `${args.base}/mcp`, '--token', args.token!, '--slow-origin', args.slowOrigin!)
  } else {
    cliArgs.push('--stdio-path', stdioBundle, '--workspace', consoleRoot, '--node', process.execPath)
  }
  const started = performance.now()
  const proc = spawn(PYTHON_BIN, cliArgs, { cwd: consoleRoot, env: process.env, stdio: ['ignore', 'pipe', 'pipe'] })
  let stdout = ''
  let stderr = ''
  proc.stdout.on('data', (chunk) => {
    stdout += String(chunk)
  })
  proc.stderr.on('data', (chunk) => {
    stderr += String(chunk)
  })
  const exitCode = await new Promise<number | null>((resolveExit) => {
    const timer = setTimeout(() => {
      proc.kill('SIGKILL')
    }, 60_000)
    proc.once('exit', (code) => {
      clearTimeout(timer)
      resolveExit(code)
    })
  })
  let parsed: ClientResult | null = null
  try {
    parsed = JSON.parse(String(await readFile(out, 'utf8'))) as ClientResult
  } catch {
    parsed = null
  }
  await rm(out, { force: true }).catch(() => undefined)
  if (stdout.trim()) process.stdout.write(stdout)
  if (stderr.trim()) process.stderr.write(stderr)
  if (!parsed) {
    return {
      client: 'python-sdk',
      clientVersion: PYTHON_VERSION || 'unknown',
      mode: args.mode,
      protocolVersion: args.protocol,
      ok: false,
      totalMs: Math.round(performance.now() - started),
      steps: [],
      metrics: {},
      errorStage: 'python-process',
      error: `python client produced no JSON report (exit ${exitCode}): ${(stderr || stdout).slice(-500)}`,
    }
  }
  if (exitCode !== 0 && parsed.ok) parsed.ok = false
  return parsed
}

function printResult(result: ClientResult): void {
  const status = result.ok ? 'PASS' : 'FAIL'
  const version = result.python ? `python ${result.python}` : `node ${process.version}`
  console.log(
    `[interop] ${status} ${result.client}@${result.clientVersion} ${result.mode} ${result.protocolVersion} ` +
      `${result.totalMs} ms (${version})`,
  )
  for (const step of result.steps) {
    console.log(
      `[interop]   ${step.ok ? 'ok  ' : 'FAIL'} ${step.name.padEnd(28)} ${String(step.ms).padStart(5)} ms` +
        (step.error ? `  ${step.error}` : ''),
    )
  }
  if (!result.ok) console.log(`[interop]   error at ${result.errorStage ?? '?'}: ${result.error ?? 'unknown'}`)
}

async function main(): Promise<void> {
  const slow = await startSlowUpstream()
  const server = await startBuiltServer()
  const results: ClientResult[] = []
  try {
    for (const protocol of [MODERN, LEGACY]) {
      const result = await runNodeHttp(server.base, server.token, 'http', protocol, slow)
      results.push(result)
      printResult(result)
    }
    const nodeStdio = await runNodeStdio(server.token)
    results.push(nodeStdio)
    printResult(nodeStdio)

    for (const protocol of [MODERN, LEGACY]) {
      const result = await runPython({
        mode: 'http',
        protocol,
        base: server.base,
        token: server.token,
        slowOrigin: slow.origin,
      })
      results.push(result)
      printResult(result)
    }
    const pythonStdio = await runPython({ mode: 'stdio', protocol: LEGACY })
    results.push(pythonStdio)
    printResult(pythonStdio)
  } finally {
    await server.stop()
    await slow.close()
  }

  const outPath = process.env.INTEROP_RESULTS_OUT?.trim() || join(tmpdir(), 'mcp-interop-results.json')
  await writeFile(
    outPath,
    `${JSON.stringify({ date: new Date().toISOString(), node: process.version, pythonBin: PYTHON_BIN, results }, null, 2)}\n`,
    'utf8',
  )
  const failed = results.filter((result) => !result.ok)
  if (failed.length > 0) {
    throw new Error(
      `${failed.length} of ${results.length} interoperability scenarios failed:\n` +
        failed
          .map(
            (result) =>
              `- ${result.client}@${result.clientVersion} ${result.mode} ${result.protocolVersion}: ` +
              `${result.errorStage ?? '?'}: ${result.error ?? 'unknown'}`,
          )
          .join('\n'),
    )
  }
  console.log(`[interop] all ${results.length} scenarios passed; report: ${outPath}`)
  if (server.logs().trim() && process.env.INTEROP_SERVER_LOGS === '1') console.log(server.logs())
}

main().catch((error) => {
  console.error(`[interop] FAILED: ${errorMessage(error)}`)
  process.exitCode = 1
})
