import { inputRequired, inputResponse, type ServerContext } from '@modelcontextprotocol/server'

import { CLIENT_CAPABILITIES_META_KEY, isModernRequest } from '../irreversible/mrtr.js'
import { redactText } from './redact.js'
import { failCode, okJson, type ToolTextResult } from './result.js'

/**
 * R159 (L7): client sampling (`sampling/createMessage`).
 *
 * Sampling is opt-in with `AGENT_ENV_SAMPLING_ENABLED=1`. The server sends one
 * request without tools, so the client cannot loop back into server tools.
 * The client shows its own consent prompt; the server never sends raw secrets
 * (prompt and system text are redacted first) and caps the size and time.
 * A client without the `sampling` capability keeps the normal provider path.
 */
export const SAMPLING_KEY = 'sampling'
export const SAMPLING_MAX_PROMPT_CHARS = 24_000
export const SAMPLING_MAX_SYSTEM_CHARS = 4_000
export const SAMPLING_MAX_TOKENS = 1_024
export const SAMPLING_TIMEOUT_MS = 30_000

export interface SamplingParams {
  messages: Array<{ role: 'user'; content: { type: 'text'; text: string } }>
  maxTokens: number
  systemPrompt?: string
  includeContext: 'none'
}

export function clientSupportsSampling(ctx: ServerContext | undefined): boolean {
  const envelope = ctx?.mcpReq?.envelope as Record<string, unknown> | undefined
  const capabilities = envelope?.[CLIENT_CAPABILITIES_META_KEY]
  if (!capabilities || typeof capabilities !== 'object' || Array.isArray(capabilities)) return false
  const sampling = (capabilities as Record<string, unknown>).sampling
  return Boolean(sampling && typeof sampling === 'object' && !Array.isArray(sampling))
}

export function clientSupportsSamplingLegacy(server: {
  getClientCapabilities?: () => unknown
}): boolean {
  const capabilities = server.getClientCapabilities?.()
  if (!capabilities || typeof capabilities !== 'object') return false
  const sampling = (capabilities as Record<string, unknown>).sampling
  return Boolean(sampling && typeof sampling === 'object' && !Array.isArray(sampling))
}

export function buildSamplingParams(input: { prompt: string; system?: string }): SamplingParams {
  const prompt = redactText(input.prompt).slice(0, SAMPLING_MAX_PROMPT_CHARS)
  const system = input.system ? redactText(input.system).slice(0, SAMPLING_MAX_SYSTEM_CHARS) : ''
  return {
    messages: [{ role: 'user', content: { type: 'text', text: prompt } }],
    maxTokens: SAMPLING_MAX_TOKENS,
    ...(system ? { systemPrompt: system } : {}),
    includeContext: 'none',
  }
}

export function extractSamplingText(result: unknown): string | null {
  if (!result || typeof result !== 'object') return null
  const record = result as { role?: unknown; content?: unknown }
  if (record.role !== 'assistant') return null
  const content = record.content
  if (typeof content === 'string') return redactText(content)
  if (Array.isArray(content)) {
    const text = content
      .map((block) => {
        if (!block || typeof block !== 'object') return ''
        const item = block as { type?: unknown; text?: unknown }
        return item.type === 'text' && typeof item.text === 'string' ? item.text : ''
      })
      .filter(Boolean)
      .join('\n')
    return text ? redactText(text) : null
  }
  if (content && typeof content === 'object') {
    const item = content as { type?: unknown; text?: unknown }
    if (item.type === 'text' && typeof item.text === 'string') return redactText(item.text)
  }
  return null
}

export interface SamplingFallbackInput {
  server: { server: { createMessage?: (params: SamplingParams, options?: { timeout?: number }) => Promise<unknown>; getClientCapabilities?: () => unknown } }
  ctx: ServerContext | undefined
  prompt: string
  system?: string
  startedAt: number
}

/**
 * Try client sampling as a fallback when no AI provider is configured.
 * Returns `null` when sampling is off or the client does not support it, so
 * the caller keeps the original provider error.
 */
export async function samplingFallback(input: SamplingFallbackInput): Promise<ToolTextResult | null> {
  const params = buildSamplingParams({ prompt: input.prompt, system: input.system })
  if (isModernRequest(input.ctx)) {
    if (!clientSupportsSampling(input.ctx)) return null
    const responses = input.ctx?.mcpReq.inputResponses
    if (responses && Object.keys(responses).length > 0) {
      const view = inputResponse(responses, SAMPLING_KEY)
      if (view.kind === 'sampling') {
        const text = extractSamplingText(view.result)
        if (text) {
          return okJson({
            providerId: 'client-sampling',
            providerName: 'MCP client sampling',
            model: 'client-selected',
            durationMs: Date.now() - input.startedAt,
            usageTokens: Math.max(1, Math.ceil(text.length / 4)),
            text,
            sampling: true,
          })
        }
      }
      return failCode(
        'SAMPLING_DECLINED',
        'The client did not return a usable sampling answer. Nothing was sent to a provider.',
        'Answer the sampling request in the client, or configure an AI provider with ai_provider_list.',
      )
    }
    return inputRequired({
      inputRequests: {
        [SAMPLING_KEY]: inputRequired.createMessage(params),
      },
    }) as unknown as ToolTextResult
  }

  const legacyServer = input.server.server
  if (!clientSupportsSamplingLegacy(legacyServer) || typeof legacyServer.createMessage !== 'function') return null
  try {
    const result = await legacyServer.createMessage(params, { timeout: SAMPLING_TIMEOUT_MS })
    const text = extractSamplingText(result)
    if (!text) return null
    return okJson({
      providerId: 'client-sampling',
      providerName: 'MCP client sampling',
      model: 'client-selected',
      durationMs: Date.now() - input.startedAt,
      usageTokens: Math.max(1, Math.ceil(text.length / 4)),
      text,
      sampling: true,
    })
  } catch {
    return null
  }
}
