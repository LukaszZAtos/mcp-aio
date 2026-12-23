import type { McpServer } from '@modelcontextprotocol/server'

import type { SecretStore } from '../store/secrets.js'
import type { TraceStore } from '../store/traces.js'
import { redactText, redactToolResult } from './redact.js'
import { runWithRequestContext, type RequestContext } from './request.js'
import { describeError } from './result.js'
import { measureResult } from './tokens.js'

const SECRET_KEY = /token|secret|password|passphrase|apikey|api_key|authorization/i

/**
 * A tool that was cancelled returns `{cancelled: true, hint}`, which is a
 * successful result for the protocol. The trace records the hint anyway, so a
 * cancelled call still says what it left behind after the client has gone.
 */
function cancelledNote(result: unknown): string | null {
  const content = (result as { content?: { type?: string; text?: string }[] } | undefined)?.content
  const text = content?.find((block) => block.type === 'text')?.text
  if (!text) return null
  try {
    const parsed = JSON.parse(text) as { cancelled?: unknown; hint?: unknown }
    if (parsed.cancelled !== true) return null
    return typeof parsed.hint === 'string' && parsed.hint ? parsed.hint : 'The client cancelled this call.'
  } catch {
    return null
  }
}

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
    const redacted = redactText(json)
    return redacted.length > 400 ? `${redacted.slice(0, 400)}…` : redacted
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
export function installToolTracing(
  server: McpServer,
  traces: TraceStore,
  sessionId: string,
  agent: string,
  secrets?: SecretStore,
): void {
  const target = server as unknown as PatchableServer
  const original = target.registerTool.bind(server)
  target.registerTool = (name, config, handler) => {
    const traced = async (...callArgs: unknown[]) => {
      const startedAt = Date.now()
      // The second handler argument is the SDK's request context. It carries
      // the client's abort signal and the progress token, which a long tool
      // (a shell command, a Docker build, an upload) needs while it runs.
      const client = callArgs[1] as
        | {
            mcpReq?: {
              signal?: AbortSignal
              _meta?: { progressToken?: string | number }
              notify?: (notification: { method: string; params: Record<string, unknown> }) => Promise<void>
            }
          }
        | undefined
      const abortSignal = client?.mcpReq?.signal
      const progressToken = client?.mcpReq?._meta?.progressToken
      const context: RequestContext = {
        ...(abortSignal ? { signal: abortSignal } : {}),
        cancelled: abortSignal?.aborted === true,
        progress: (progress, total, message) => {
          if (progressToken === undefined) return
          const params: Record<string, unknown> = { progressToken, progress }
          if (total !== undefined) params.total = total
          if (message !== undefined) params.message = message
          void client?.mcpReq?.notify?.({ method: 'notifications/progress', params }).catch(() => undefined)
        },
      }
      abortSignal?.addEventListener('abort', () => { context.cancelled = true }, { once: true })
      try {
        // A secret another process stored while this one runs must still be
        // filtered here, before the handler can echo it back.
        await secrets?.refreshRedactionIfChanged()
        // Every tool result leaves through the redaction filter: a secret echoed
        // by a test server, a shell command or a page cannot reach the transcript.
        const result = redactToolResult(
          (await runWithRequestContext(context, async () => handler(...callArgs))) as { isError?: boolean; content?: unknown } | undefined,
          name,
        )
        const measured = measureResult(result)
        const cancelled = cancelledNote(result)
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
          ...(cancelled ? { error: `cancelled: ${cancelled}` } : {}),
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
