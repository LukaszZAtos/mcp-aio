#!/usr/bin/env node
/**
 * Start an MCP server over stdio, send `initialize` and `tools/list`, and print
 * one line with the server name, version and tool count. Used by the Docker
 * check and by the package check, so a build is proven to answer a real client
 * instead of only starting.
 *
 *   node scripts/probe-mcp.mjs /path/to/agent-env-mcp
 *   node scripts/probe-mcp.mjs node /app/dist/index.js   # inside a container
 */
import { spawn } from 'node:child_process'

const [command = 'agent-env-mcp', ...commandArgs] = process.argv.slice(2)
const env = { ...process.env, AGENT_ENV_HOME: process.env.AGENT_ENV_HOME ?? '/tmp/agent-env-probe' }
const child = spawn(command, commandArgs, { env, stdio: ['pipe', 'pipe', 'pipe'] })

let buffer = ''
const replies = new Map()
let stderr = ''
child.stderr.on('data', (chunk) => {
  stderr += String(chunk)
})
child.stdout.on('data', (chunk) => {
  buffer += String(chunk)
  let newline = buffer.indexOf('\n')
  while (newline !== -1) {
    const line = buffer.slice(0, newline).trim()
    buffer = buffer.slice(newline + 1)
    if (line.startsWith('{')) {
      try {
        const message = JSON.parse(line)
        if (message.id !== undefined) replies.set(message.id, message)
      } catch {
        // A non-JSON banner is not a protocol reply.
      }
    }
    newline = buffer.indexOf('\n')
  }
})

const send = (message) => child.stdin.write(`${JSON.stringify(message)}\n`)
const waitFor = async (id, timeoutMs = 20000) => {
  const started = Date.now()
  while (!replies.has(id)) {
    if (Date.now() - started > timeoutMs) throw new Error(`no reply to request ${id}; stderr: ${stderr.slice(-500)}`)
    await new Promise((resolve) => setTimeout(resolve, 100))
  }
  return replies.get(id)
}

try {
  send({ jsonrpc: '2.0', id: 1, method: 'initialize', params: { protocolVersion: '2026-07-28', capabilities: {}, clientInfo: { name: 'probe', version: '1.0.0' } } })
  const init = await waitFor(1)
  send({ jsonrpc: '2.0', method: 'notifications/initialized' })
  send({ jsonrpc: '2.0', id: 2, method: 'tools/list', params: {} })
  const tools = await waitFor(2)
  const list = tools.result?.tools ?? []
  const name = init.result?.serverInfo?.name ?? 'unknown'
  const version = init.result?.serverInfo?.version ?? 'unknown'
  if (list.length === 0) throw new Error('tools/list returned no tools')
  console.log(`MCP PROBE OK ${name} ${version} tools=${list.length} first=${list[0]?.name}`)
} finally {
  child.stdin.end()
  child.kill('SIGTERM')
}
