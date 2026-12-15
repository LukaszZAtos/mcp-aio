import type { McpServer, ServerContext } from '@modelcontextprotocol/server'

import type { SecretStore } from '../store/secrets.js'
import type { TraceStore } from '../store/traces.js'
import { emitOtelSpan, type OtelConfig } from './otel.js'
import { redactText } from './redact.js'
import { runWithResilienceMeta } from './resilience.js'
import { writeLog } from './structured-log.js'
import {
  isLogLevel,
  LOG_LEVEL_META_KEY,
  readRequestLogLevel,
  resolveTraceContext,
  runWithTrace,
  type RequestTrace,
} from './trace-context.js'

interface PatchableServer {
  registerTool: (name: string, toolConfig: unknown, handler: (...callArgs: unknown[]) => unknown) => unknown
}

interface ToolCallContext {
  mcpReq?: { _meta?: unknown; envelope?: unknown }
}

/**
 * The request `_meta` as the handler sees it. The SDK lifts the
 * `io.modelcontextprotocol/*` keys into `envelope`; the reserved W3C keys
 * (`traceparent`, `tracestate`, `baggage`) and the per-request log level stay in
 * `_meta`, so both are read and merged.
 */
function metaOf(ctx: ServerContext | undefined): unknown {
  const req = (ctx as ToolCallContext | undefined)?.mcpReq
  const meta = req?._meta
  const envelope = req?.envelope
  if (meta && typeof meta === 'object' && envelope && typeof envelope === 'object') {
    return { ...(envelope as Record<string, unknown>), ...(meta as Record<string, unknown>) }
  }
  return meta ?? envelope
}

function envelopeOf(ctx: ServerContext | undefined): unknown {
  return metaOf(ctx)
}

/**
 * The one `notifications/message` a call may send (roadmap P7).
 *
 * The 2026-07-28 revision moved logging out of the protocol: the level comes in
 * `_meta["io.modelcontextprotocol/logLevel"]` for this request only. Without
 * that key the server sends nothing. The note carries ids and timings, never
 * arguments. A failed send is a warning, not a failed call.
 */
async function maybeNotify(
  ctx: ServerContext | undefined,
  trace: RequestTrace,
  details: { tool: string; durationMs: number; status: 'ok' | 'error' },
  requestLevel: string | null,
  requestIsModern: boolean,
): Promise<void> {
  if (!ctx || !requestIsModern) return
  const meta = metaOf(ctx)
  // The endpoint reads the level from the raw `_meta` before dispatch, because
  // the SDK lifts the `io.modelcontextprotocol/*` keys out of the handler's
  // `_meta`. The handler copy stays a fallback.
  const fromMeta = readRequestLogLevel(meta)
  const { level, warning } = requestLevel !== null ? { level: isLogLevel(requestLevel) ? requestLevel : null, warning: isLogLevel(requestLevel) ? null : fromMeta.warning } : fromMeta
  if (warning) {
    writeLog({
      level: 'warning',
      msg: warning,
      traceId: trace.traceId,
      method: 'tools/call',
      tool: details.tool,
    })
  }
  if (!level) return
  try {
    // `ctx.mcpReq.notify` attaches the current request id, so the
    // per-request transport can put the frame on this exchange.
    await ctx.mcpReq.notify({
      method: 'notifications/message',
      params: {
        level,
        logger: 'mcp-aio',
        data: { traceId: trace.traceId, tool: details.tool, durationMs: details.durationMs, status: details.status },
      },
    })
  } catch (error) {
    writeLog({
      level: 'warning',
      msg: `Could not send notifications/message (${LOG_LEVEL_META_KEY} was set): ${error instanceof Error ? error.message : String(error)}`,
      traceId: trace.traceId,
      method: 'tools/call',
      tool: details.tool,
    })
  }
}

export function wrapToolHandlerWithTracing(
  name: string,
  handler: (...callArgs: unknown[]) => unknown,
  traces: TraceStore,
  sessionId: string,
  agent: string,
  secrets?: SecretStore,
  requestLevel: string | null = null,
  requestIsModern = false,
  otel?: OtelConfig,
): (...callArgs: unknown[]) => Promise<unknown> {
  return async (...callArgs: unknown[]) => {
    const ctx = callArgs[1] as ServerContext | undefined
    // Roadmap P7: one trace per request, taken from `_meta` or generated here.
    // A malformed value is a warning on stderr; the call goes on.
    const trace = resolveTraceContext(envelopeOf(ctx))
    for (const warning of trace.warnings) {
      writeLog({ level: 'warning', msg: warning, traceId: trace.traceId, method: 'tools/call', tool: name })
    }

    return runWithTrace(trace, async () => {
      const started = Date.now()
      const rawArgs = callArgs[0]
      const extraSecrets = secrets ? await secrets.rawValues().catch(() => []) : []
      let argsText = '{}'
      try {
        argsText = redactText(JSON.stringify(rawArgs ?? {}), extraSecrets).slice(0, 1200)
      } catch {
        argsText = '{}'
      }

      // R8c: the runtime fills this holder with attempts, timeout, circuit and
      // idempotency data; it lands in the trace event `meta` below.
      const resilienceMeta: Record<string, unknown> = {}
      try {
        const result = (await runWithResilienceMeta(resilienceMeta, async () => handler(...callArgs))) as
          | { isError?: boolean; content?: Array<{ type?: string; text?: string }> }
          | undefined
        const durationMs = Date.now() - started
        const text = (result?.content ?? [])
          .filter((c) => c.type === 'text' && typeof c.text === 'string')
          .map((c) => c.text!)
          .join('\n')
        const outputChars = text.length
        const outputBytes = Buffer.byteLength(text, 'utf8')
        const tokens = Math.max(1, Math.ceil((argsText.length + outputChars) / 4))
        const isError = Boolean(result?.isError)
        const ended = Date.now()
        const errorText = isError ? redactText(text.slice(0, 500), extraSecrets) : undefined

        const event = traces.record({
          sessionId,
          agent,
          kind: 'tool',
          tool: name,
          status: isError ? 'error' : 'ok',
          durationMs,
          args: argsText,
          error: errorText,
          outputChars,
          outputBytes,
          tokens,
          traceId: trace.traceId,
          ...(Object.keys(resilienceMeta).length > 0 ? { meta: resilienceMeta } : {}),
        })
        if (otel?.enabled) {
          void emitOtelSpan(
            {
              traceId: trace.traceId,
              tool: name,
              startedAtMs: started,
              endedAtMs: ended,
              durationMs,
              status: event.status,
              outputBytes,
              outputChars,
              sessionId,
              agent,
              error: errorText,
            },
            otel,
          )
        }
        writeLog({
          level: isError ? 'error' : 'info',
          msg: 'tool_call',
          traceId: trace.traceId,
          method: 'tools/call',
          tool: name,
          durationMs,
          status: isError ? 'error' : 'ok',
        })
        await maybeNotify(
          ctx,
          trace,
          { tool: name, durationMs, status: isError ? 'error' : 'ok' },
          requestLevel,
          requestIsModern,
        )
        return result
      } catch (error) {
        const durationMs = Date.now() - started
        const ended = Date.now()
        const msg = redactText(error instanceof Error ? error.message : String(error), extraSecrets)
        const outputBytes = Buffer.byteLength(msg, 'utf8')
        const event = traces.record({
          sessionId,
          agent,
          kind: 'tool',
          tool: name,
          status: 'error',
          durationMs,
          args: argsText,
          error: msg.slice(0, 500),
          outputChars: msg.length,
          outputBytes,
          tokens: Math.max(1, Math.ceil((argsText.length + msg.length) / 4)),
          traceId: trace.traceId,
          ...(Object.keys(resilienceMeta).length > 0 ? { meta: resilienceMeta } : {}),
        })
        if (otel?.enabled) {
          void emitOtelSpan(
            {
              traceId: trace.traceId,
              tool: name,
              startedAtMs: started,
              endedAtMs: ended,
              durationMs,
              status: 'error',
              outputBytes,
              outputChars: msg.length,
              sessionId,
              agent,
              error: msg.slice(0, 500),
            },
            otel,
          )
        }
        writeLog({
          level: 'error',
          msg: `tool_error: ${msg}`,
          traceId: trace.traceId,
          method: 'tools/call',
          tool: name,
          durationMs,
          status: 'error',
        })
        await maybeNotify(ctx, trace, { tool: name, durationMs, status: 'error' }, requestLevel, requestIsModern)
        throw error
      }
    })
  }
}

export function installToolTracing(
  server: McpServer,
  traces: TraceStore,
  sessionId: string,
  agent: string,
  secrets?: SecretStore,
  requestLevel: string | null = null,
  requestIsModern = false,
  otel?: OtelConfig,
): void {
  const target = server as unknown as PatchableServer
  const original = target.registerTool.bind(server)

  target.registerTool = (name, toolConfig, handler) => {
    const wrapped = wrapToolHandlerWithTracing(
      name,
      handler,
      traces,
      sessionId,
      agent,
      secrets,
      requestLevel,
      requestIsModern,
      otel,
    )
    return original(name, toolConfig, wrapped)
  }
}
