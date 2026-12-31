import { withCheckedSearch } from './search-learning.js'
import { createHash } from 'node:crypto'
import { ProtocolError, type McpServer, type ServerContext } from '@modelcontextprotocol/server'

import type { PromptHistoryStore } from '../store/prompt-history.js'
import type { SecretStore } from '../store/secrets.js'
import type { TraceStore } from '../store/traces.js'
import type { UsageLearningStore } from '../store/usage-learning.js'
import { emitOtelSpan, type OtelConfig } from './otel.js'
import { shortTokenLabel } from './operator-alerts.js'
import { recordPrometheusToolCall } from './prometheus-metrics.js'
import { roundUsd, tokenBudgetCallCostUsd } from './token-period-budget.js'
import { measurementFields, measureTokens } from './token-count.js'
import { attachNextLikelyHint, canAttachNextLikely } from './next-step.js'
import { failCode } from './result.js'
import { redactText, redactToolResultForTool } from './redact.js'
import {
  describeUnexpectedError,
  markedToolHandlerError,
  newCorrelationId,
} from './handler-error.js'
import {
  SESSION_BUDGET_IDLE_MS,
  perCallBudgetSnapshot,
  sessionBudgetHint,
  tokenBudgetSnapshot,
  tokenBudgetWarning,
  withTokenBudgetWarning,
  type TokenBudgetSettings,
  type TokenBudgetSnapshot,
  type TokenBudgetWarning,
} from './token-budget.js'
import { runWithResilienceMeta } from './resilience.js'
import { writeLog } from './structured-log.js'
import { currentUserLanguage } from './request-lang.js'
import { userLanguageTraceFields, withContentLanguage } from './user-language.js'
import { currentMcpHeaderFields, currentToolGateMetering } from './request-storage.js'
import {
  childTrace,
  currentTrace,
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

export interface ToolCallUsage {
  tokens: number
  resultTokens: number
  inputTokens: number
  outputTokens: number
  measured: boolean
  executed: boolean
  isError: boolean
}

const TOOL_CALL_USAGE = Symbol.for('agent-env.toolCallUsage')

/** R210: carry the measured tokens to the tools/call middleware without serializing them. */
export function attachToolCallUsage<T>(result: T, usage: ToolCallUsage): T {
  if (result && typeof result === 'object') {
    try {
      Object.defineProperty(result, TOOL_CALL_USAGE, {
        value: usage,
        enumerable: false,
        configurable: true,
      })
    } catch {
      // A frozen result keeps its body; the middleware falls back to its estimate.
    }
  }
  return result
}

export function getToolCallUsage(result: unknown): ToolCallUsage | null {
  if (!result || typeof result !== 'object') return null
  const value = (result as Record<PropertyKey, unknown>)[TOOL_CALL_USAGE]
  if (!value || typeof value !== 'object') return null
  const usage = value as Partial<ToolCallUsage>
  if (typeof usage.tokens !== 'number' || typeof usage.resultTokens !== 'number') return null
  return {
    tokens: Math.max(0, usage.tokens),
    resultTokens: Math.max(0, usage.resultTokens),
    inputTokens: Math.max(0, usage.inputTokens ?? 0),
    outputTokens: Math.max(0, usage.outputTokens ?? usage.resultTokens),
    measured: usage.measured === true,
    executed: usage.executed !== false,
    isError: usage.isError === true,
  }
}

export function wrapToolHandlerWithTracing(
  name: string,
  handler: (...callArgs: unknown[]) => unknown,
  traces: TraceStore,
  sessionId: string | (() => string),
  agent: string | (() => string),
  secrets?: SecretStore,
  requestLevel: string | null = null,
  requestIsModern = false,
  otel?: OtelConfig,
  budget?: TokenBudgetSettings,
  profile = 'stdio',
  nested = false,
  usage?: UsageLearningStore,
  tokenId?: string | null | (() => string | null),
  promptHistory?: PromptHistoryStore,
): (...callArgs: unknown[]) => Promise<unknown> {
  return async (...callArgs: unknown[]) => {
    const currentSessionId = typeof sessionId === 'function' ? sessionId() : sessionId
    const currentAgent = typeof agent === 'function' ? agent() : agent
    const currentTokenId = (typeof tokenId === 'function' ? tokenId() : tokenId) ?? null
    const otelTokenLabel = shortTokenLabel(currentTokenId)
    const ctx = callArgs[1] as ServerContext | undefined
    // Roadmap P7: one trace per request, taken from `_meta` or generated here.
    // A malformed value is a warning on stderr; the call goes on.
    const parentTrace = nested ? currentTrace() : null
    const trace = parentTrace ? childTrace(parentTrace) : resolveTraceContext(envelopeOf(ctx))
    for (const warning of trace.warnings) {
      writeLog({ level: 'warning', msg: warning, traceId: trace.traceId, method: 'tools/call', tool: name })
    }

    return runWithTrace(trace, async () => {
      const started = Date.now()
      const rawArgs = callArgs[0]
      const checkedSecrets = secrets ? await secrets.rawValues().catch(() => null) : []
      const extraSecrets = checkedSecrets ?? []
      let rawArgsText = '{}'
      let argsText = '{}'
      try {
        rawArgsText = JSON.stringify(rawArgs ?? {})
        argsText = redactText(rawArgsText, extraSecrets).slice(0, 1200)
      } catch {
        rawArgsText = '{}'
        argsText = '{}'
      }

      // R8c: the runtime fills this holder with attempts, timeout, circuit and
      // idempotency data; it lands in the trace event `meta` below.
      const resilienceMeta: Record<string, unknown> = {}
      const baseMeta = (): Record<string, unknown> => {
        const toolGate = currentToolGateMetering()
        return {
          ...resilienceMeta,
          ...(nested ? { dispatched: true } : {}),
          ...userLanguageTraceFields(currentUserLanguage()),
          ...currentMcpHeaderFields(),
          ...(toolGate ? { toolDescriptionGate: toolGate } : {}),
        }
      }

      // R9: pre-check the session budget before any work runs. A nested call
      // (dispatch inner call) is charged through its outer call instead.
      let sessionBefore: TokenBudgetSnapshot | undefined
      if (budget && !nested) {
        const usage = await traces.sessionTokenUsage(currentSessionId, undefined, SESSION_BUDGET_IDLE_MS)
        sessionBefore = tokenBudgetSnapshot(usage.tokens, budget)
        if (sessionBefore.state === 'stop') {
          const durationMs = Date.now() - started
          const ended = Date.now()
          const message = `Session token budget exceeded for session ${currentSessionId}: ${sessionBefore.usedTokens} of ${sessionBefore.limitTokens} tokens used (${sessionBefore.usedPct}%). The call ${name} was refused before it ran.`
          const hint = sessionBudgetHint(budget.perSessionTokens)
          const refusal = failCode('TOKEN_BUDGET_EXCEEDED', message, hint, extraSecrets)
          const refusalText = refusal.content.map((c) => c.text).join('\n')
          const outputBytes = Buffer.byteLength(refusalText, 'utf8')
          const refusalEvent = traces.record({
            sessionId: currentSessionId,
            agent: currentAgent,
            kind: 'tool',
            tool: name,
            status: 'error',
            durationMs,
            args: argsText,
            error: refusalText.slice(0, 500),
            outputChars: refusalText.length,
            outputBytes,
            tokens: 0,
            resultTokens: 0,
            profile,
            traceId: trace.traceId,
            tokenId: currentTokenId,
            tokensMeasured: false,
            tokenizer: 'none',
            tokenizerVersion: 'none',
            tokenEstimateReason: 'call refused by session token budget before execution; no payload was measured',
            meta: {
              ...baseMeta(),
              tokenBudget: sessionBefore,
              budgetStop: true,
              scope: 'session',
              tokensMeasured: false,
              tokenEstimateReason: 'call refused by session token budget before execution; no payload was measured',
            },
          })
          // R230 (R31 T21): count every finished call, refused or not, for /metrics.
          recordPrometheusToolCall({
            tool: name,
            profile,
            status: refusalEvent.status,
            durationMs,
            tokens: 0,
            costUsd: 0,
          })
          if (otel?.enabled) {
            void emitOtelSpan(
              {
                traceId: trace.traceId,
                spanId: trace.spanId,
                parentSpanId: trace.parentSpanId,
                tracestate: trace.tracestate,
                tool: name,
                startedAtMs: started,
                endedAtMs: ended,
                durationMs,
                status: refusalEvent.status,
                outputBytes,
                outputChars: refusalText.length,
                sessionId: currentSessionId,
                agent: currentAgent,
                profile,
                tokenLabel: otelTokenLabel,
                error: refusalText.slice(0, 500),
              },
              otel,
            )
          }
          writeLog({
            level: 'error',
            msg: 'TOKEN_BUDGET_EXCEEDED',
            traceId: trace.traceId,
            method: 'tools/call',
            tool: name,
            durationMs,
            status: 'error',
          })
          await maybeNotify(ctx, trace, { tool: name, durationMs, status: 'error' }, requestLevel, requestIsModern)
          return attachToolCallUsage(refusal, {
            tokens: 0,
            resultTokens: 0,
            inputTokens: 0,
            outputTokens: 0,
            measured: false,
            executed: false,
            isError: true,
          })
        }
      }

      try {
        const invoke = () => runWithResilienceMeta(resilienceMeta, async () => handler(...callArgs))
        const result = (await (name === 'tool_search' ? withCheckedSearch(rawArgs, checkedSecrets, invoke) : invoke())) as
          | { isError?: boolean; content?: Array<{ type?: string; text?: string }>; _meta?: Record<string, unknown>; structuredContent?: Record<string, unknown> }
          | undefined
        const durationMs = Date.now() - started
        const text = (result?.content ?? [])
          .filter((c) => c.type === 'text' && typeof c.text === 'string')
          .map((c) => c.text!)
          .join('\n')
        const outputChars = text.length
        const outputBytes = Buffer.byteLength(text, 'utf8')
        const [inputCount, outputCount] = await Promise.all([measureTokens(rawArgsText), measureTokens(text)])
        const measured = inputCount.measured && outputCount.measured
        const estimateReason = !measured
          ? inputCount.reason ?? outputCount.reason ?? 'tokenizer measurement unavailable; used ceil(chars/4) estimate'
          : undefined
        const resultTokens = measured ? outputCount.tokens : Math.max(0, Math.ceil(outputChars / 4))
        const tokens = measured
          ? inputCount.tokens + outputCount.tokens
          : Math.max(1, Math.ceil((argsText.length + outputChars) / 4))
        let isError = Boolean(result?.isError)
        const ended = Date.now()

        let finalResult = result as Record<string, unknown> | undefined
        let finalText = text
        let perCallStop = false
        const meta: Record<string, unknown> = baseMeta()
        Object.assign(meta, measurementFields(outputCount))
        meta.tokensMeasured = measured
        meta.tokenizer = inputCount.tokenizer
        meta.tokenizerEncoding = inputCount.encoding
        meta.tokenizerVersion = inputCount.tokenizerVersion
        meta.inputTokensMeasured = inputCount.tokens
        meta.outputTokensMeasured = outputCount.tokens
        if (estimateReason) meta.tokenEstimateReason = estimateReason
        else delete meta.tokenEstimateReason

        // R9: per-call budget on the cost of the result itself.
        if (budget && !nested && !isError) {
          const callSnapshot = perCallBudgetSnapshot(resultTokens, budget)
          if (callSnapshot.state === 'stop') {
            perCallStop = true
            isError = true
            const refusal = failCode(
              'TOOL_TOKEN_BUDGET_EXCEEDED',
              `Tool ${name} result is ${resultTokens} tokens, above the per-call budget of ${budget.perCallTokens} tokens. The result was withheld.`,
              `Ask for less data (smaller limit or narrower filter) or raise AGENT_ENV_TOKEN_BUDGET_PER_CALL (currently ${budget.perCallTokens}); run token_savings_report to find costly tools.`,
              extraSecrets,
            )
            finalResult = refusal as unknown as Record<string, unknown>
            finalText = refusal.content.map((c) => c.text).join('\n')
            meta.budgetPerCallStop = true
            meta.tokenBudget = { ...callSnapshot, scope: 'call' }
          }
        }

        // R9: session warning/stop after the call. The agent sees it in the
        // JSON body, in structuredContent and in _meta.
        if (budget && !nested && sessionBefore) {
          const sessionAfter = tokenBudgetSnapshot(sessionBefore.usedTokens + tokens, budget)
          if (sessionAfter.state !== 'ok') {
            const warning: TokenBudgetWarning = tokenBudgetWarning(sessionAfter, 'session', budget)
            meta.tokenBudget = { ...sessionAfter, scope: 'session' }
            meta.tokenBudgetWarning = true
            if (!perCallStop && finalResult && typeof finalResult === 'object') {
              finalResult = withTokenBudgetWarning(
                finalResult as { content?: Array<{ type?: string; text?: string }> },
                warning,
              ) as Record<string, unknown>
            }
          }
        }

        const errorText = isError ? redactText(finalText.slice(0, 500), extraSecrets) : undefined

        // R54: count every real call locally; nested dispatch calls resolve the
        // pending tool_search outcome with the inner tool name.
        const inputRequired = finalResult?.resultType === 'input_required'
        usage?.recordToolCall({ tool: name, isError, inputRequired, resultTokens, sessionId: currentSessionId })

        const estimatedCostUsd = roundUsd(
          tokenBudgetCallCostUsd({ inputTokens: inputCount.tokens, outputTokens: outputCount.tokens }),
        )
        const event = traces.record({
          sessionId: currentSessionId,
          agent: currentAgent,
          kind: 'tool',
          tool: name,
          status: isError ? 'error' : 'ok',
          durationMs,
          args: argsText,
          error: errorText,
          outputChars,
          outputBytes,
          tokens,
          resultTokens,
          tokensMeasured: measured,
          tokenizer: inputCount.tokenizer,
          tokenizerEncoding: inputCount.encoding,
          tokenizerVersion: inputCount.tokenizerVersion,
          ...(estimateReason ? { tokenEstimateReason: estimateReason } : {}),
          profile,
          traceId: trace.traceId,
          tokenId: currentTokenId,
          costUsd: estimatedCostUsd,
          ...(Object.keys(meta).length > 0 ? { meta } : {}),
        })
        // R230 (R31 T21): record the same names/numbers for Prometheus /metrics.
        recordPrometheusToolCall({ tool: name, profile, status: event.status, durationMs, tokens, costUsd: estimatedCostUsd })
        if (promptHistory?.enabled) {
          await promptHistory
            .recordFromToolCall({
              rawArgs,
              profile,
              tool: name,
              inputTokens: inputCount.tokens,
              outputTokens: outputCount.tokens,
              durationMs,
              outcome: isError ? 'failed' : 'success',
              sessionId: currentSessionId,
              agent: currentAgent,
              extraSecrets,
            })
            .catch(() => null)
        }
        if (otel?.enabled) {
          void emitOtelSpan(
            {
              traceId: trace.traceId,
              spanId: trace.spanId,
              parentSpanId: trace.parentSpanId,
              tracestate: trace.tracestate,
              tool: name,
              startedAtMs: started,
              endedAtMs: ended,
              durationMs,
              status: event.status,
              outputBytes,
              outputChars,
              sessionId: currentSessionId,
              agent: currentAgent,
              profile,
              tokenLabel: otelTokenLabel,
              usage: {
                inputTokens: inputCount.tokens,
                outputTokens: outputCount.tokens,
                totalTokens: tokens,
                costUsd: estimatedCostUsd,
                measured,
              },
              error: errorText,
            },
            otel,
          )
        }
        writeLog({
          level: isError ? (nested ? 'warning' : 'error') : 'info',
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
        // R63: count the transition and add a small next-step hint to the JSON
        // body after measurement, so trace tokens keep the tool's own size.
        const nextHint = inputRequired ? null : usage?.nextStep({ sessionId: currentSessionId, tool: name, isError, showHint: canAttachNextLikely(finalResult) })
        if (nextHint && finalResult) {
          finalResult = attachNextLikelyHint(finalResult, nextHint) as Record<string, unknown>
        }
        // R152: after a successful tool_search, attach one short numeric
        // next_step when search cost crosses the configured threshold. The
        // body, structuredContent, result order and tools/list stay unchanged.
        if (name === 'tool_search' && !isError && finalResult) {
          const searchNextStep = usage?.searchOverheadHint({ sessionId: currentSessionId, now: ended })
          if (searchNextStep) {
            const existingMeta =
              finalResult._meta && typeof finalResult._meta === 'object' && !Array.isArray(finalResult._meta)
                ? (finalResult._meta as Record<string, unknown>)
                : {}
            finalResult = { ...finalResult, _meta: { ...existingMeta, next_step: searchNextStep } }
          }
        }
        if (finalResult && typeof finalResult === 'object') {
          attachToolCallUsage(finalResult, {
            tokens,
            resultTokens,
            inputTokens: inputCount.tokens,
            outputTokens: outputCount.tokens,
            measured,
            executed: true,
            isError,
          })
        }
        return withContentLanguage(redactToolResultForTool(finalResult, name, extraSecrets), currentUserLanguage())
      } catch (error) {
        const durationMs = Date.now() - started
        const ended = Date.now()
        const msg = redactText(error instanceof Error ? error.message : String(error), extraSecrets)
        const outputBytes = Buffer.byteLength(msg, 'utf8')
        const [inputCount, outputCount] = await Promise.all([measureTokens(rawArgsText), measureTokens(msg)])
        const measured = inputCount.measured && outputCount.measured
        const estimateReason = !measured
          ? inputCount.reason ?? outputCount.reason ?? 'tokenizer measurement unavailable; used ceil(chars/4) estimate'
          : undefined
        const resultTokens = measured ? outputCount.tokens : Math.max(0, Math.ceil(msg.length / 4))
        const tokens = measured
          ? inputCount.tokens + outputCount.tokens
          : Math.max(1, Math.ceil((argsText.length + msg.length) / 4))
        const meta: Record<string, unknown> = baseMeta()
        meta.tokensMeasured = measured
        meta.tokenizer = inputCount.tokenizer
        meta.tokenizerEncoding = inputCount.encoding
        meta.tokenizerVersion = inputCount.tokenizerVersion
        meta.inputTokensMeasured = inputCount.tokens
        meta.outputTokensMeasured = outputCount.tokens
        if (estimateReason) meta.tokenEstimateReason = estimateReason
        if (budget && !nested && sessionBefore) {
          const sessionAfter = tokenBudgetSnapshot(sessionBefore.usedTokens + tokens, budget)
          if (sessionAfter.state !== 'ok') {
            meta.tokenBudget = { ...sessionAfter, scope: 'session' }
            meta.tokenBudgetWarning = true
          }
        }
        usage?.recordToolCall({ tool: name, isError: true, resultTokens, sessionId: currentSessionId })
        usage?.nextStep({ sessionId: currentSessionId, tool: name, isError: true, showHint: false })
        const event = traces.record({
          sessionId: currentSessionId,
          agent: currentAgent,
          kind: 'tool',
          tool: name,
          status: 'error',
          durationMs,
          args: argsText,
          error: msg.slice(0, 500),
          outputChars: msg.length,
          outputBytes,
          tokens,
          resultTokens,
          tokensMeasured: measured,
          tokenizer: inputCount.tokenizer,
          tokenizerEncoding: inputCount.encoding,
          tokenizerVersion: inputCount.tokenizerVersion,
          ...(estimateReason ? { tokenEstimateReason: estimateReason } : {}),
          profile,
          traceId: trace.traceId,
          tokenId: currentTokenId,
          costUsd: roundUsd(tokenBudgetCallCostUsd({ inputTokens: inputCount.tokens, outputTokens: outputCount.tokens })),
          ...(Object.keys(meta).length > 0 ? { meta } : {}),
        })
        recordPrometheusToolCall({
          tool: name,
          profile,
          status: 'error',
          durationMs,
          tokens,
          costUsd: roundUsd(tokenBudgetCallCostUsd({ inputTokens: inputCount.tokens, outputTokens: outputCount.tokens })),
        })
        if (promptHistory?.enabled) {
          await promptHistory
            .recordFromToolCall({
              rawArgs,
              profile,
              tool: name,
              inputTokens: inputCount.tokens,
              outputTokens: outputCount.tokens,
              durationMs,
              outcome: 'failed',
              sessionId: currentSessionId,
              agent: currentAgent,
              extraSecrets,
            })
            .catch(() => null)
        }
        if (otel?.enabled) {
          void emitOtelSpan(
            {
              traceId: trace.traceId,
              spanId: trace.spanId,
              parentSpanId: trace.parentSpanId,
              tracestate: trace.tracestate,
              tool: name,
              startedAtMs: started,
              endedAtMs: ended,
              durationMs,
              status: 'error',
              outputBytes,
              outputChars: msg.length,
              sessionId: currentSessionId,
              agent: currentAgent,
              profile,
              tokenLabel: otelTokenLabel,
              usage: {
                inputTokens: inputCount.tokens,
                outputTokens: outputCount.tokens,
                totalTokens: tokens,
                costUsd: roundUsd(
                  tokenBudgetCallCostUsd({ inputTokens: inputCount.tokens, outputTokens: outputCount.tokens }),
                ),
                measured,
              },
              error: msg.slice(0, 500),
            },
            otel,
          )
        }
        writeLog({
          level: nested ? 'warning' : 'error',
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

// Keep measurements, never schema text. Share identical concurrent tokenizations
// across stateless HTTP requests while still recording every external listing.
const listingMeasurements = new Map<string, ReturnType<typeof measureTokens>>()

async function measureListing(text: string) {
  const key = createHash('sha256').update(text).digest('hex')
  const cached = listingMeasurements.get(key)
  if (cached) return cached
  if (listingMeasurements.size >= 16) listingMeasurements.delete(listingMeasurements.keys().next().value!)
  const pending = measureTokens(text)
  listingMeasurements.set(key, pending)
  const result = await pending
  if (!result.measured && listingMeasurements.get(key) === pending) listingMeasurements.delete(key)
  return result
}

/**
 * R15: measure every tools/list result with the same tokenizer the trace uses
 * for tool input/output, and record it as a custom trace event (`tools/list`).
 * The event is not a tool call, so session budgets and call counts do not change;
 * it makes the schema token count auditable from the trace.
 */
export function installToolsListTracing(
  server: McpServer,
  traces: TraceStore,
  sessionId: string | (() => string),
  agent: string | (() => string),
  profile = 'stdio',
  tokenId?: string | null | (() => string | null),
): void {
  interface HandlerSeam {
    _requestHandlers?: Map<string, unknown>
    setRequestHandler: (method: string, handler: unknown) => void
  }
  const low = (server as unknown as { server?: HandlerSeam }).server
  if (!low || !(low._requestHandlers instanceof Map)) return
  const previous = low._requestHandlers.get('tools/list')
  if (typeof previous !== 'function') return
  const handler = async (request: unknown, context: unknown): Promise<unknown> => {
    const rawResult = await (previous as (r: unknown, c: unknown) => Promise<unknown>)(request, context)
    const result = withContentLanguage(rawResult, currentUserLanguage())
    try {
      const text = JSON.stringify(rawResult ?? {})
      const measured = await measureListing(text)
      const currentSessionId = typeof sessionId === 'function' ? sessionId() : sessionId
      const currentAgent = typeof agent === 'function' ? agent() : agent
      const currentTokenId = (typeof tokenId === 'function' ? tokenId() : tokenId) ?? null
      traces.record({
        sessionId: currentSessionId,
        agent: currentAgent,
        kind: 'custom',
        tool: 'tools/list',
        status: 'ok',
        args: '{}',
        outputChars: text.length,
        outputBytes: Buffer.byteLength(text, 'utf8'),
        tokens: measured.tokens,
        resultTokens: measured.tokens,
        tokensMeasured: measured.measured,
        tokenizer: measured.tokenizer,
        tokenizerEncoding: measured.encoding,
        tokenizerVersion: measured.tokenizerVersion,
        ...(measured.reason ? { tokenEstimateReason: measured.reason } : {}),
        profile,
        tokenId: currentTokenId,
        meta: {
          toolsList: true,
          schemaTokens: measured.tokens,
          ...measurementFields(measured),
          ...userLanguageTraceFields(currentUserLanguage()),
          ...currentMcpHeaderFields(),
        },
      })
    } catch {
      // Tracing must never break tools/list; measurement failures are reported
      // on tool calls through the same fallback path.
    }
    return result
  }
  low.setRequestHandler('tools/list', handler)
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
  budget?: TokenBudgetSettings,
  profile = 'stdio',
  usage?: UsageLearningStore,
  tokenId?: string | null | (() => string | null),
  promptHistory?: PromptHistoryStore,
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
      budget,
      profile,
      false,
      usage,
      tokenId,
      promptHistory,
    )
    const safeHandler = async (...callArgs: unknown[]) => {
      try {
        return await wrapped(...callArgs)
      } catch (error) {
        if (error instanceof ProtocolError) throw error
        const correlationId = newCorrelationId()
        const extraSecrets = secrets ? await secrets.rawValues().catch(() => []) : []
        console.warn(
          `[mcp] unexpected handler error correlationId=${correlationId}: ${describeUnexpectedError(error, extraSecrets)}`,
        )
        throw markedToolHandlerError(correlationId)
      }
    }
    return original(name, toolConfig, safeHandler)
  }
}
