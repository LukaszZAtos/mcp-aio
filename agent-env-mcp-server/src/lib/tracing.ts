import type { McpServer } from '@modelcontextprotocol/server'

import type { TraceStore } from '../store/traces.js'
import { describeError } from './result.js'
import { measureResult } from './tokens.js'

const SECRET_KEY = /token|secret|password|passphrase|apikey|api_key|authorization/i

/** A short, secret-free rendering of a call's arguments for the trace log. */
export function summarizeArgs(args: unknown): string {
  if (args === undefined || args === null || typeof args !== 'object') return ''
  try {
    const json = JSON.stringify(args, (key, value: unknown) => {
      if (SECRET_KEY.test(key)) return '[redacted]'
      if (typeof value === 'string' && value.length > 120) return `${value.slice(0, 120)}…`
      return value
    })
    if (!json) return ''
    return json.length > 400 ? `${json.slice(0, 400)}…` : json
  } catch {
    return '[unserialisable arguments]'
  }
}

interface PatchableServer {
  registerTool: (name: string, config: unknown, handler: (...callArgs: unknown[]) => unknown) => unknown
}

/**
 * Wraps registerTool once, at boot, so every tool call of every session is
 * recorded without touching the tool modules: name, duration, status and a
 * redacted argument summary. A tracing failure must never fail a tool call.
 */
export function installToolTracing(server: McpServer, traces: TraceStore, sessionId: string, agent: string): void {
  const target = server as unknown as PatchableServer
  const original = target.registerTool.bind(server)
  target.registerTool = (name, config, handler) => {
    const traced = async (...callArgs: unknown[]) => {
      const startedAt = Date.now()
      try {
        const result = (await handler(...callArgs)) as { isError?: boolean } | undefined
        const measured = measureResult(result)
        traces.record({
          sessionId,
          agent,
          kind: 'tool',
          tool: name,
          status: result?.isError ? 'error' : 'ok',
          durationMs: Date.now() - startedAt,
          args: summarizeArgs(callArgs[0]),
          outputChars: measured.chars,
          tokens: measured.tokens,
        })
        return result
      } catch (error) {
        traces.record({
          sessionId,
          agent,
          kind: 'tool',
          tool: name,
          status: 'error',
          durationMs: Date.now() - startedAt,
          args: summarizeArgs(callArgs[0]),
          error: describeError(error),
        })
        throw error
      }
    }
    return original(name, config, traced)
  }
}
