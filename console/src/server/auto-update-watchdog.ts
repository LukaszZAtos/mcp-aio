/**
 * R563: watchdog and post-switch probes split out of the auto-update manager
 * so the manager chunk does not carry them until a watchdog or update watch
 * actually runs.
 */
import { spawn } from 'node:child_process'
import { existsSync } from 'node:fs'
import { join } from 'node:path'

import { TokenStore } from '../../agent-env-mcp-server/src/store/tokens.js'
import { redactAutoUpdateText } from './auto-update.js'
import type { AutoUpdateWatchContext } from './auto-update.js'

function oneLine(text: string): string {
  return text.replace(/\s*\r?\n\s*/g, ' ').trim()
}

export function parseMcpPayload(contentType: string, text: string): Record<string, unknown> | null {
  const candidates: string[] = []
  if (contentType.includes('text/event-stream')) {
    for (const line of text.split(/\r?\n/)) {
      if (line.startsWith('data:')) candidates.push(line.slice(5).trim())
    }
  } else {
    candidates.push(text.trim())
  }
  for (const candidate of candidates) {
    if (!candidate) continue
    try {
      const parsed = JSON.parse(candidate) as unknown
      if (parsed && typeof parsed === 'object') return parsed as Record<string, unknown>
    } catch {
      // Try the next event or leave the response invalid.
    }
  }
  return null
}

/** R395: after the switch, the new build must answer health and one real tool call. */
export async function defaultPostSwitchWatch(context: AutoUpdateWatchContext, timeoutMs: number): Promise<void> {
  const entry = join(context.versionDir, 'console', 'dist-server', 'server.mjs')
  if (!existsSync(entry)) throw new Error('built server entry is missing')
  const tokens = new TokenStore(join(context.home, 'tokens.json'))
  await tokens.init()
  const created = await tokens.create({ label: 'auto-update-watch', role: 'agent', scopes: ['mcp:call'] })
  const child = spawn(process.execPath, ['--enable-source-maps', '--max-old-space-size=192', entry], {
    cwd: join(context.versionDir, 'console'),
    env: {
      PATH: process.env.PATH,
      SystemRoot: process.env.SystemRoot,
      HOME: context.home,
      USERPROFILE: context.home,
      TMPDIR: context.home,
      TEMP: context.home,
      TMP: context.home,
      AGENT_ENV_BIND_HOST: '127.0.0.1',
      AGENT_ENV_WORKSPACE_DIR: context.home,
      NODE_ENV: 'production',
      PORT: String(context.port),
      AGENT_ENV_HOME: context.home,
      AGENT_ENV_AUTO_UPDATE: '0',
    },
    stdio: ['ignore', 'ignore', 'pipe'],
  })
  let stderr = ''
  child.stderr?.on('data', (chunk: Buffer) => {
    stderr = (stderr + chunk.toString('utf8')).slice(-1000)
  })
  let exited: { code: number | null; signal: NodeJS.Signals | null } | null = null
  child.once('exit', (code, signal) => {
    exited = { code, signal }
  })
  const deadline = Date.now() + timeoutMs
  try {
    let healthy = false
    while (Date.now() < deadline) {
      const exitNow = exited as { code: number | null; signal: NodeJS.Signals | null } | null
      if (exitNow) {
        throw new Error(`new server exited before post-switch check (${exitNow.code ?? exitNow.signal ?? 'unknown'})${stderr ? `: ${redactAutoUpdateText(stderr)}` : ''}`)
      }
      try {
        const response = await fetch(`http://127.0.0.1:${context.port}/api/health`, { signal: AbortSignal.timeout(2000) })
        if (response.ok) {
          const body = (await response.json()) as { ok?: unknown }
          if (body.ok === true) {
            healthy = true
            break
          }
        }
      } catch {
        // Server still starting; poll again until the deadline.
      }
      await new Promise((resolve) => setTimeout(resolve, 250))
    }
    if (!healthy) throw new Error('new server did not answer /api/health in time')
    const remaining = Math.max(1000, deadline - Date.now())
    await probeTaskList(`http://127.0.0.1:${context.port}`, created.token, remaining)
  } finally {
    if (!exited) {
      child.kill('SIGTERM')
      await new Promise<void>((resolve) => {
        const timer = setTimeout(() => {
          child.kill('SIGKILL')
          resolve()
        }, 3000)
        child.once('exit', () => {
          clearTimeout(timer)
          resolve()
        })
      })
    }
  }
}

/** R404: one real task_list call, the same check R395 uses after the switch. */
export async function probeTaskList(baseUrl: string, token: string, timeoutMs: number): Promise<void> {
  let response: Response
  try {
    response = await fetch(`${baseUrl}/mcp?profile=full`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Accept: 'application/json, text/event-stream',
        Authorization: `Bearer ${token}`,
        'MCP-Protocol-Version': '2026-07-28',
        'Mcp-Method': 'tools/call',
        'Mcp-Name': 'task_list',
      },
      body: JSON.stringify({
        jsonrpc: '2.0',
        id: 1,
        method: 'tools/call',
        params: {
          name: 'task_list',
          arguments: {},
          _meta: {
            'io.modelcontextprotocol/protocolVersion': '2026-07-28',
            'io.modelcontextprotocol/clientInfo': { name: 'mcp-aio-auto-update', version: '1.0.0' },
            'io.modelcontextprotocol/clientCapabilities': {},
          },
        },
      }),
      signal: AbortSignal.timeout(Math.max(100, Math.min(5000, timeoutMs))),
    })
  } catch (error) {
    const detail = oneLine(error instanceof Error ? error.message : String(error))
    throw new Error(`tool call task_list failed: ${redactAutoUpdateText(detail)}`)
  }
  if (!response.ok) throw new Error(`tool call task_list failed: HTTP ${response.status}`)
  const text = await response.text().catch(() => '')
  const payload = parseMcpPayload(response.headers.get('content-type') ?? '', text)
  if (!payload) throw new Error('tool call task_list failed: invalid MCP response')
  const rpcError = payload.error as { message?: unknown } | undefined
  if (rpcError && typeof rpcError === 'object') {
    throw new Error(`tool call task_list failed: ${redactAutoUpdateText(oneLine(String(rpcError.message ?? 'JSON-RPC error')))}`)
  }
  const result = payload.result as { isError?: unknown; content?: Array<{ text?: string }> } | undefined
  if (!result || typeof result !== 'object') throw new Error('tool call task_list failed: missing result')
  if (result.isError === true) {
    const detail = (result.content ?? []).map((item) => item?.text ?? '').join(' ').trim()
    throw new Error(`tool call task_list failed: ${redactAutoUpdateText(oneLine(detail || 'tool returned an error'))}`)
  }
}

/** R404: health plus one real tool call against the serving build. */
export async function probeServingBuild(baseUrl: string, token: string, timeoutMs: number): Promise<void> {
  const deadline = Date.now() + timeoutMs
  let healthy = false
  while (Date.now() < deadline) {
    try {
      const response = await fetch(`${baseUrl}/api/health`, { signal: AbortSignal.timeout(2000) })
      if (response.ok) {
        const body = (await response.json()) as { ok?: unknown }
        if (body.ok === true) {
          healthy = true
          break
        }
      }
    } catch {
      // Server may still be starting; poll again until the deadline.
    }
    await new Promise((resolve) => setTimeout(resolve, Math.min(250, Math.max(10, timeoutMs / 20))))
  }
  if (!healthy) throw new Error('serving build did not answer /api/health in time')
  const remaining = Math.max(100, deadline - Date.now())
  await probeTaskList(baseUrl, token, remaining)
}

