import type { McpServer } from '@modelcontextprotocol/server'

import type { SecretStore } from '../store/secrets.js'
import type { TraceStore } from '../store/traces.js'
import { redactText } from './redact.js'

interface PatchableServer {
  registerTool: (name: string, toolConfig: unknown, handler: (...callArgs: unknown[]) => unknown) => unknown
}

export function wrapToolHandlerWithTracing(
  name: string,
  handler: (...callArgs: unknown[]) => unknown,
  traces: TraceStore,
  sessionId: string,
  agent: string,
  secrets?: SecretStore,
): (...callArgs: unknown[]) => Promise<unknown> {
  return async (...callArgs: unknown[]) => {
    const started = Date.now()
    const rawArgs = callArgs[0]
    const extraSecrets = secrets ? await secrets.rawValues().catch(() => []) : []
    let argsText = '{}'
    try {
      argsText = redactText(JSON.stringify(rawArgs ?? {}), extraSecrets).slice(0, 1200)
    } catch {
      argsText = '{}'
    }

    try {
      const result = (await handler(...callArgs)) as
        | { isError?: boolean; content?: Array<{ type?: string; text?: string }> }
        | undefined
      const durationMs = Date.now() - started
      const text = (result?.content ?? [])
        .filter((c) => c.type === 'text' && typeof c.text === 'string')
        .map((c) => c.text!)
        .join('\n')
      const outputChars = text.length
      const tokens = Math.max(1, Math.ceil((argsText.length + outputChars) / 4))
      const isError = Boolean(result?.isError)

      traces.record({
        sessionId,
        agent,
        kind: 'tool',
        tool: name,
        status: isError ? 'error' : 'ok',
        durationMs,
        args: argsText,
        error: isError ? redactText(text.slice(0, 500), extraSecrets) : undefined,
        outputChars,
        tokens,
      })
      return result
    } catch (error) {
      const durationMs = Date.now() - started
      const msg = redactText(error instanceof Error ? error.message : String(error), extraSecrets)
      traces.record({
        sessionId,
        agent,
        kind: 'tool',
        tool: name,
        status: 'error',
        durationMs,
        args: argsText,
        error: msg.slice(0, 500),
        outputChars: msg.length,
        tokens: Math.max(1, Math.ceil((argsText.length + msg.length) / 4)),
      })
      throw error
    }
  }
}

export function installToolTracing(
  server: McpServer,
  traces: TraceStore,
  sessionId: string,
  agent: string,
  secrets?: SecretStore,
): void {
  const target = server as unknown as PatchableServer
  const original = target.registerTool.bind(server)

  target.registerTool = (name, toolConfig, handler) => {
    const wrapped = wrapToolHandlerWithTracing(name, handler, traces, sessionId, agent, secrets)
    return original(name, toolConfig, wrapped)
  }
}
