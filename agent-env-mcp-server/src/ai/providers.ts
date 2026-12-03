/**
 * AI inference across providers, over their own HTTP APIs.
 *
 * Four shapes cover almost everything an agent meets: OpenAI's chat
 * completions (and every gateway that copies it), Anthropic's Messages API,
 * Google's generateContent and a local Ollama. Keys come from the environment
 * or the encrypted secret store; none of them is ever returned, traced or put
 * in an error message.
 */
import type { Config } from '../config.js'
import { sendRequest } from '../lib/web.js'
import { OperationCancelled, abortableSignal, requestCancelled } from '../lib/request.js'
import type { SecretStore } from '../store/secrets.js'

export type ProviderId = 'openai' | 'anthropic' | 'google' | 'ollama' | 'openai-compatible'

export const PROVIDER_IDS: ProviderId[] = ['openai', 'anthropic', 'google', 'ollama', 'openai-compatible']

export interface ChatMessage {
  role: 'system' | 'user' | 'assistant'
  content: string
}

export interface ChatInput {
  provider: ProviderId
  model: string
  messages: ChatMessage[]
  temperature?: number
  maxTokens?: number
  baseUrl?: string
  /** Ask for the provider's native stream and assemble it back into one reply. */
  stream?: boolean
  /** Called per text delta; never given the request body or the key. */
  onDelta?: (info: { chars: number; chunks: number; delta: string }) => void
}

export interface ChatUsage {
  input: number | null
  output: number | null
  total: number | null
}

export interface ChatOutput {
  provider: ProviderId
  model: string
  text: string
  finishReason: string | null
  usage: ChatUsage
  latencyMs: number
  /** True when the reply was assembled from a provider stream. */
  streamed: boolean
  /** False when the stream ended without its terminator (a cut connection). */
  complete: boolean
  chunks: number
}

export interface EmbeddingInput {
  provider: ProviderId
  model: string
  texts: string[]
  baseUrl?: string
}

export interface EmbeddingOutput {
  provider: ProviderId
  model: string
  vectors: number[][]
  dimensions: number
  usage: { input: number | null; total: number | null }
  latencyMs: number
}

export interface Capabilities {
  chat: boolean
  streaming: boolean
  embeddings: boolean
}

export interface ModelInfo {
  id: string
  name: string | null
}

interface ProviderShape {
  label: string
  baseUrl: (config: Config) => string
  keyEnv: string[]
  keySecret: string
  keyRequired: boolean
  docs: string
}

export const PROVIDERS: Record<Exclude<ProviderId, 'openai-compatible'>, ProviderShape> = {
  openai: {
    label: 'OpenAI',
    baseUrl: (config) => config.openaiBaseUrl,
    keyEnv: ['AGENT_ENV_OPENAI_API_KEY', 'OPENAI_API_KEY'],
    keySecret: 'openai-api-key',
    keyRequired: true,
    docs: 'https://platform.openai.com/docs/api-reference/chat',
  },
  anthropic: {
    label: 'Anthropic',
    baseUrl: (config) => config.anthropicBaseUrl,
    keyEnv: ['AGENT_ENV_ANTHROPIC_API_KEY', 'ANTHROPIC_API_KEY'],
    keySecret: 'anthropic-api-key',
    keyRequired: true,
    docs: 'https://platform.claude.com/docs/en/api/messages/create',
  },
  google: {
    label: 'Google Gemini',
    baseUrl: (config) => config.googleBaseUrl,
    keyEnv: ['AGENT_ENV_GOOGLE_API_KEY', 'GEMINI_API_KEY', 'GOOGLE_API_KEY'],
    keySecret: 'google-api-key',
    keyRequired: true,
    docs: 'https://ai.google.dev/api/generate-content',
  },
  ollama: {
    label: 'Ollama (local)',
    baseUrl: (config) => config.ollamaBaseUrl,
    keyEnv: [],
    keySecret: '',
    keyRequired: false,
    docs: 'https://docs.ollama.com/api/chat',
  },
}

const COMPATIBLE_DOCS = 'https://platform.openai.com/docs/api-reference/chat'

export interface KeyLookup {
  key: string
  source: 'env' | 'secret' | 'none'
  /** The environment variable that supplied it, for ai_providers. */
  variable: string | null
}

function envValue(names: string[]): { value: string; name: string } | null {
  for (const name of names) {
    const value = process.env[name]?.trim()
    if (value) return { value, name }
  }
  return null
}

/** The key for a provider: environment first, then the encrypted store. */
export async function providerKey(provider: ProviderId, secrets: SecretStore): Promise<KeyLookup> {
  if (provider === 'openai-compatible') {
    const env = envValue(['AGENT_ENV_OPENAI_COMPATIBLE_API_KEY', 'OPENAI_COMPATIBLE_API_KEY'])
    if (env) return { key: env.value, source: 'env', variable: env.name }
    const stored = await secrets.get('openai-compatible-api-key')
    return stored ? { key: stored, source: 'secret', variable: null } : { key: '', source: 'none', variable: null }
  }
  const shape = PROVIDERS[provider]
  const env = envValue(shape.keyEnv)
  if (env) return { key: env.value, source: 'env', variable: env.name }
  if (!shape.keySecret) return { key: '', source: 'none', variable: null }
  const stored = await secrets.get(shape.keySecret)
  return stored ? { key: stored, source: 'secret', variable: null } : { key: '', source: 'none', variable: null }
}

const CAPABILITIES: Record<ProviderId, Capabilities> = {
  openai: { chat: true, streaming: true, embeddings: true },
  anthropic: { chat: true, streaming: true, embeddings: false },
  google: { chat: true, streaming: true, embeddings: true },
  ollama: { chat: true, streaming: true, embeddings: true },
  'openai-compatible': { chat: true, streaming: true, embeddings: true },
}

export function providerCapabilities(provider: ProviderId): Capabilities {
  return CAPABILITIES[provider]
}

/** The embeddings model configured for a provider, if any. */
export function embeddingModel(provider: ProviderId, config: Config): string {
  const perProvider: Record<ProviderId, string> = {
    openai: config.openaiEmbeddingsModel,
    anthropic: '',
    google: config.googleEmbeddingsModel,
    ollama: config.ollamaEmbeddingsModel,
    'openai-compatible': config.compatibleEmbeddingsModel,
  }
  return perProvider[provider] || config.aiEmbeddingsModel
}

export function embeddingModelVariable(provider: ProviderId): string {
  const names: Record<ProviderId, string> = {
    openai: 'AGENT_ENV_OPENAI_EMBEDDINGS_MODEL',
    anthropic: 'AGENT_ENV_AI_EMBEDDINGS_MODEL',
    google: 'AGENT_ENV_GOOGLE_EMBEDDINGS_MODEL',
    ollama: 'AGENT_ENV_OLLAMA_EMBEDDINGS_MODEL',
    'openai-compatible': 'AGENT_ENV_OPENAI_COMPATIBLE_EMBEDDINGS_MODEL',
  }
  return names[provider]
}

export function providerLabel(provider: ProviderId): string {
  return provider === 'openai-compatible' ? 'OpenAI-compatible endpoint' : PROVIDERS[provider].label
}

export function providerDocs(provider: ProviderId): string {
  return provider === 'openai-compatible' ? COMPATIBLE_DOCS : PROVIDERS[provider].docs
}

export function resolveBaseUrl(provider: ProviderId, config: Config, override?: string): string {
  const base = (override?.trim() || (provider === 'openai-compatible' ? '' : PROVIDERS[provider].baseUrl(config))).replace(/\/+$/, '')
  if (!base) {
    throw new Error('The openai-compatible provider needs base_url: the root of an OpenAI-shaped API, for example "https://openrouter.ai/api/v1".')
  }
  if (!/^https?:\/\//i.test(base)) {
    throw new Error(`base_url must start with http:// or https:// (got "${base}").`)
  }
  return base
}

export function providerNeedsKey(provider: ProviderId): boolean {
  return provider === 'openai-compatible' ? false : PROVIDERS[provider].keyRequired
}

interface JsonResult {
  status: number
  ok: boolean
  data: unknown
  text: string
  latencyMs: number
}

async function postJson(url: string, headers: Record<string, string>, body: unknown, config: Config): Promise<JsonResult> {
  const response = await sendRequest(url, {
    method: 'POST',
    headers: { 'content-type': 'application/json', ...headers },
    body: JSON.stringify(body),
    maxBytes: config.webMaxBytes,
    timeoutMs: config.aiTimeoutMs,
  })
  const text = response.buffer.toString('utf8')
  let data: unknown = null
  try {
    data = JSON.parse(text) as unknown
  } catch {
    data = null
  }
  return { status: response.status, ok: response.ok, data, text, latencyMs: response.ms }
}

async function getJson(url: string, headers: Record<string, string>, config: Config): Promise<JsonResult> {
  const response = await sendRequest(url, {
    method: 'GET',
    headers,
    maxBytes: config.webMaxBytes,
    timeoutMs: config.aiTimeoutMs,
  })
  const text = response.buffer.toString('utf8')
  let data: unknown = null
  try {
    data = JSON.parse(text) as unknown
  } catch {
    data = null
  }
  return { status: response.status, ok: response.ok, data, text, latencyMs: response.ms }
}

/** A provider error with its status and message, never the request headers. */
function failure(provider: ProviderId, result: JsonResult): Error {
  const data = result.data as { error?: { message?: unknown; type?: unknown }; message?: unknown } | null
  const message =
    (typeof data?.error?.message === 'string' && data.error.message) ||
    (typeof data?.message === 'string' && data.message) ||
    result.text.replace(/\s+/g, ' ').slice(0, 300) ||
    'no body'
  const label = providerLabel(provider)
  const hint =
    result.status === 401 || result.status === 403
      ? ` Check the API key for ${label}: set AGENT_ENV_${provider.replace(/-/g, '_').toUpperCase()}_API_KEY, or store it with secret_set under "${provider}-api-key".`
      : result.status === 429
        ? ' The provider is rate limiting or out of quota; retry later or use another model.'
        : result.status === 404
          ? ' Check the model id (ai_models lists them) and the base URL.'
          : ''
  return new Error(`${label} answered ${result.status}: ${message}${hint}`)
}

/** Gemini accepts a model id with or without the "models/" prefix; URLs need it stripped once. */
function googleModelId(model: string): string {
  return model.replace(/^models\//, '')
}

function pickNumber(value: unknown): number | null {
  return typeof value === 'number' && Number.isFinite(value) ? value : null
}

function textFrom(value: unknown): string {
  if (typeof value === 'string') return value
  if (Array.isArray(value)) {
    return value
      .map((part) => {
        if (typeof part === 'string') return part
        if (part && typeof part === 'object' && typeof (part as { text?: unknown }).text === 'string') return (part as { text: string }).text
        return ''
      })
      .join('')
  }
  return ''
}

function splitSystem(messages: ChatMessage[]): { system: string | null; rest: ChatMessage[] } {
  const system = messages.filter((message) => message.role === 'system').map((message) => message.content).join('\n\n')
  return { system: system || null, rest: messages.filter((message) => message.role !== 'system') }
}

export async function chat(
  input: ChatInput,
  config: Config,
  secrets: SecretStore,
): Promise<ChatOutput> {
  if (input.stream) return streamChat(input, config, secrets)
  const lookup = await providerKey(input.provider, secrets)
  if (providerNeedsKey(input.provider) && !lookup.key) {
    throw new Error(
      `No API key for ${providerLabel(input.provider)}. Set ${PROVIDERS[input.provider as Exclude<ProviderId, 'openai-compatible'>]?.keyEnv[0] ?? 'AGENT_ENV_OPENAI_COMPATIBLE_API_KEY'}, or store it with secret_set {name: "${input.provider}-api-key"}. ai_providers shows which providers are ready.`,
    )
  }
  const base = resolveBaseUrl(input.provider, config, input.baseUrl)
  const { system, rest } = splitSystem(input.messages)

  if (input.provider === 'anthropic') {
    const body: Record<string, unknown> = {
      model: input.model,
      max_tokens: input.maxTokens ?? config.aiMaxTokens,
      messages: rest.map((message) => ({ role: message.role, content: message.content })),
    }
    if (system) body.system = system
    if (input.temperature !== undefined) body.temperature = input.temperature
    const result = await postJson(`${base}/messages`, { 'x-api-key': lookup.key, 'anthropic-version': config.anthropicVersion }, body, config)
    if (!result.ok) throw failure(input.provider, result)
    const data = result.data as { content?: { type?: string; text?: string }[]; stop_reason?: string; usage?: { input_tokens?: number; output_tokens?: number } } | null
    const text = (data?.content ?? []).filter((block) => block.type === 'text').map((block) => block.text ?? '').join('')
    const inputTokens = pickNumber(data?.usage?.input_tokens)
    const outputTokens = pickNumber(data?.usage?.output_tokens)
    return {
      provider: input.provider,
      model: input.model,
      text,
      finishReason: data?.stop_reason ?? null,
      usage: { input: inputTokens, output: outputTokens, total: inputTokens !== null && outputTokens !== null ? inputTokens + outputTokens : null },
      latencyMs: result.latencyMs,
      streamed: false,
      complete: true,
      chunks: 1,
    }
  }

  if (input.provider === 'google') {
    const contents = rest.map((message) => ({ role: message.role === 'assistant' ? 'model' : 'user', parts: [{ text: message.content }] }))
    const body: Record<string, unknown> = { contents }
    if (system) body.systemInstruction = { parts: [{ text: system }] }
    const generationConfig: Record<string, unknown> = {}
    if (input.maxTokens !== undefined) generationConfig.maxOutputTokens = input.maxTokens
    if (input.temperature !== undefined) generationConfig.temperature = input.temperature
    if (Object.keys(generationConfig).length > 0) body.generationConfig = generationConfig
    const result = await postJson(`${base}/models/${encodeURIComponent(googleModelId(input.model))}:generateContent`, { 'x-goog-api-key': lookup.key }, body, config)
    if (!result.ok) throw failure(input.provider, result)
    const data = result.data as {
      candidates?: { content?: { parts?: { text?: string }[] }; finishReason?: string }[]
      usageMetadata?: { promptTokenCount?: number; candidatesTokenCount?: number; totalTokenCount?: number }
    } | null
    const candidate = data?.candidates?.[0]
    return {
      provider: input.provider,
      model: input.model,
      text: (candidate?.content?.parts ?? []).map((part) => part.text ?? '').join(''),
      finishReason: candidate?.finishReason ?? null,
      usage: {
        input: pickNumber(data?.usageMetadata?.promptTokenCount),
        output: pickNumber(data?.usageMetadata?.candidatesTokenCount),
        total: pickNumber(data?.usageMetadata?.totalTokenCount),
      },
      latencyMs: result.latencyMs,
      streamed: false,
      complete: true,
      chunks: 1,
    }
  }

  if (input.provider === 'ollama') {
    const body: Record<string, unknown> = {
      model: input.model,
      messages: input.messages.map((message) => ({ role: message.role, content: message.content })),
      stream: false,
    }
    const options: Record<string, unknown> = {}
    if (input.temperature !== undefined) options.temperature = input.temperature
    if (input.maxTokens !== undefined) options.num_predict = input.maxTokens
    if (Object.keys(options).length > 0) body.options = options
    const result = await postJson(`${base}/api/chat`, {}, body, config)
    if (!result.ok) throw failure(input.provider, result)
    const data = result.data as { message?: { content?: string }; done_reason?: string; prompt_eval_count?: number; eval_count?: number } | null
    const inputTokens = pickNumber(data?.prompt_eval_count)
    const outputTokens = pickNumber(data?.eval_count)
    return {
      provider: input.provider,
      model: input.model,
      text: data?.message?.content ?? '',
      finishReason: data?.done_reason ?? null,
      usage: { input: inputTokens, output: outputTokens, total: inputTokens !== null && outputTokens !== null ? inputTokens + outputTokens : null },
      latencyMs: result.latencyMs,
      streamed: false,
      complete: true,
      chunks: 1,
    }
  }

  // OpenAI and every OpenAI-compatible gateway share this shape.
  const body: Record<string, unknown> = {
    model: input.model,
    messages: input.messages.map((message) => ({ role: message.role, content: message.content })),
  }
  if (input.maxTokens !== undefined) body.max_tokens = input.maxTokens
  if (input.temperature !== undefined) body.temperature = input.temperature
  const headers: Record<string, string> = lookup.key ? { authorization: `Bearer ${lookup.key}` } : {}
  const result = await postJson(`${base}/chat/completions`, headers, body, config)
  if (!result.ok) throw failure(input.provider, result)
  const data = result.data as {
    choices?: { message?: { content?: unknown }; finish_reason?: string }[]
    usage?: { prompt_tokens?: number; completion_tokens?: number; total_tokens?: number }
  } | null
  const choice = data?.choices?.[0]
  return {
    provider: input.provider,
    model: input.model,
    text: textFrom(choice?.message?.content),
    finishReason: choice?.finish_reason ?? null,
    usage: {
      input: pickNumber(data?.usage?.prompt_tokens),
      output: pickNumber(data?.usage?.completion_tokens),
      total: pickNumber(data?.usage?.total_tokens),
    },
    latencyMs: result.latencyMs,
    streamed: false,
    complete: true,
    chunks: 1,
  }
}

/** Lists the model ids a provider offers, using the provider's own endpoint. */
export async function listModels(provider: ProviderId, config: Config, secrets: SecretStore, baseUrl?: string): Promise<ModelInfo[]> {
  const lookup = await providerKey(provider, secrets)
  if (providerNeedsKey(provider) && !lookup.key) {
    throw new Error(`No API key for ${providerLabel(provider)}; ai_providers lists what is configured.`)
  }
  const base = resolveBaseUrl(provider, config, baseUrl)
  if (provider === 'anthropic') {
    const result = await getJson(`${base}/models?limit=100`, { 'x-api-key': lookup.key, 'anthropic-version': config.anthropicVersion }, config)
    if (!result.ok) throw failure(provider, result)
    const data = result.data as { data?: { id?: string; display_name?: string }[] } | null
    return (data?.data ?? [])
      .filter((model) => typeof model.id === 'string')
      .map((model) => ({ id: model.id!, name: typeof model.display_name === 'string' ? model.display_name : null }))
  }
  if (provider === 'google') {
    const result = await getJson(`${base}/models?pageSize=200`, { 'x-goog-api-key': lookup.key }, config)
    if (!result.ok) throw failure(provider, result)
    const data = result.data as { models?: { name?: string; displayName?: string; supportedGenerationMethods?: string[] }[] } | null
    return (data?.models ?? [])
      .filter((model) => typeof model.name === 'string' && (model.supportedGenerationMethods ?? ['generateContent']).includes('generateContent'))
      .map((model) => ({ id: model.name!.replace(/^models\//, ''), name: typeof model.displayName === 'string' ? model.displayName : null }))
  }
  if (provider === 'ollama') {
    const result = await getJson(`${base}/api/tags`, {}, config)
    if (!result.ok) throw failure(provider, result)
    const data = result.data as { models?: { name?: string; model?: string }[] } | null
    return (data?.models ?? [])
      .map((model) => model.name ?? model.model ?? '')
      .filter(Boolean)
      .map((id) => ({ id, name: null }))
  }
  const headers: Record<string, string> = lookup.key ? { authorization: `Bearer ${lookup.key}` } : {}
  const result = await getJson(`${base}/models`, headers, config)
  if (!result.ok) throw failure(provider, result)
  const data = result.data as { data?: { id?: string }[] } | null
  return (data?.data ?? []).filter((model) => typeof model.id === 'string').map((model) => ({ id: model.id!, name: null }))
}

export interface ProviderView {
  provider: ProviderId
  label: string
  baseUrl: string
  keyRequired: boolean
  keyConfigured: boolean
  keySource: 'env' | 'secret' | 'none'
  keyVariable: string | null
  secretName: string | null
  docs: string
  capabilities: Capabilities
  embeddingsModel: string | null
  embeddingsModelVariable: string
}

/** What is configured, without a network call and without the key itself. */
export async function providerViews(config: Config, secrets: SecretStore, baseUrl?: string): Promise<ProviderView[]> {
  const views: ProviderView[] = []
  for (const provider of PROVIDER_IDS) {
    const lookup = await providerKey(provider, secrets)
    views.push({
      provider,
      label: providerLabel(provider),
      // A gateway has no default root: report the one given, or an empty string.
      baseUrl:
        provider === 'openai-compatible' && !baseUrl?.trim()
          ? ''
          : resolveBaseUrl(provider, config, provider === 'openai-compatible' ? baseUrl : undefined),
      keyRequired: providerNeedsKey(provider),
      keyConfigured: lookup.source !== 'none',
      keySource: lookup.source,
      keyVariable: lookup.variable,
      secretName: provider === 'openai-compatible' ? 'openai-compatible-api-key' : PROVIDERS[provider].keySecret || null,
      docs: providerDocs(provider),
      capabilities: CAPABILITIES[provider],
      embeddingsModel: embeddingModel(provider, config) || null,
      embeddingsModelVariable: embeddingModelVariable(provider),
    })
  }
  return views
}

/** Builds the headers for an inference request; the key is never logged. */
function authHeaders(provider: ProviderId, key: string, config: Config): Record<string, string> {
  if (provider === 'anthropic') return { 'x-api-key': key, 'anthropic-version': config.anthropicVersion }
  if (provider === 'google') return { 'x-goog-api-key': key }
  if (provider === 'ollama') return {}
  return key ? { authorization: `Bearer ${key}` } : {}
}

function failureFromText(provider: ProviderId, status: number, text: string): Error {
  let data: unknown = null
  try {
    data = JSON.parse(text) as unknown
  } catch {
    data = null
  }
  return failure(provider, { status, ok: false, data, text, latencyMs: 0 })
}

interface StreamState {
  text: string
  chunks: number
  finishReason: string | null
  usage: ChatUsage
  complete: boolean
}

function emptyState(): StreamState {
  return { text: '', chunks: 0, finishReason: null, usage: { input: null, output: null, total: null }, complete: false }
}

function addDelta(state: StreamState, delta: string, input: ChatInput): void {
  if (!delta) return
  state.text += delta
  state.chunks += 1
  input.onDelta?.({ chars: state.text.length, chunks: state.chunks, delta })
}

/** One SSE event's payload lines, joined; null when the event carries none. */
function ssePayload(event: string): string | null {
  const lines = event.split(/\r?\n/).filter((line) => line.startsWith('data:'))
  if (lines.length === 0) return null
  return lines.map((line) => line.slice(5).replace(/^ /, '')).join('\n')
}

/** Splits complete SSE events off the buffer and returns the unterminated rest. */
function drainSse(buffer: string): { events: string[]; rest: string } {
  const parts = buffer.split(/\r?\n\r?\n/)
  const rest = parts.pop() ?? ''
  return { events: parts, rest }
}

/** Applies one parsed stream event; returns true when the stream finished cleanly. */
function applyStreamEvent(provider: ProviderId, payload: string, state: StreamState, input: ChatInput): boolean {
  if (payload === '[DONE]') {
    if (provider !== 'ollama') state.complete = true
    return true
  }
  let data: Record<string, unknown>
  try {
    data = JSON.parse(payload) as Record<string, unknown>
  } catch {
    return false
  }

  if (provider === 'anthropic') {
    const type = data.type
    if (type === 'message_start') {
      const message = (data.message ?? {}) as { usage?: { input_tokens?: number } }
      state.usage.input = pickNumber(message.usage?.input_tokens)
    } else if (type === 'content_block_delta') {
      const delta = (data.delta ?? {}) as { type?: string; text?: string }
      if (delta.type === 'text_delta') addDelta(state, delta.text ?? '', input)
    } else if (type === 'message_delta') {
      const delta = (data.delta ?? {}) as { stop_reason?: string | null }
      if (delta.stop_reason) state.finishReason = delta.stop_reason
      const usage = (data.usage ?? {}) as { output_tokens?: number }
      state.usage.output = pickNumber(usage.output_tokens)
      state.complete = true
    } else if (type === 'message_stop') {
      state.complete = true
    } else if (type === 'error') {
      const error = (data.error ?? {}) as { message?: string }
      throw new Error(`Anthropic stream error: ${error.message ?? 'unknown'}`)
    }
    if (state.usage.input !== null && state.usage.output !== null) state.usage.total = state.usage.input + state.usage.output
    return false
  }

  if (provider === 'google') {
    const candidates = (data.candidates ?? []) as { content?: { parts?: { text?: string }[] }; finishReason?: string }[]
    const candidate = candidates[0]
    const delta = (candidate?.content?.parts ?? []).map((part) => part.text ?? '').join('')
    addDelta(state, delta, input)
    if (candidate?.finishReason) state.finishReason = candidate.finishReason
    const usage = (data.usageMetadata ?? {}) as { promptTokenCount?: number; candidatesTokenCount?: number; totalTokenCount?: number }
    if (usage.promptTokenCount !== undefined) state.usage.input = pickNumber(usage.promptTokenCount)
    if (usage.candidatesTokenCount !== undefined) state.usage.output = pickNumber(usage.candidatesTokenCount)
    if (usage.totalTokenCount !== undefined) state.usage.total = pickNumber(usage.totalTokenCount)
    return false
  }

  if (provider === 'ollama') {
    const message = (data.message ?? {}) as { content?: string }
    addDelta(state, message.content ?? '', input)
    if (data.done === true) {
      state.complete = true
      if (typeof data.done_reason === 'string') state.finishReason = data.done_reason
      state.usage.input = pickNumber(data.prompt_eval_count)
      state.usage.output = pickNumber(data.eval_count)
      if (state.usage.input !== null && state.usage.output !== null) state.usage.total = state.usage.input + state.usage.output
    }
    return false
  }

  // OpenAI and every OpenAI-compatible gateway.
  const choices = (data.choices ?? []) as { delta?: { content?: unknown }; finish_reason?: string | null }[]
  const choice = choices[0]
  addDelta(state, textFrom(choice?.delta?.content), input)
  if (choice?.finish_reason) state.finishReason = choice.finish_reason
  const usage = (data.usage ?? null) as { prompt_tokens?: number; completion_tokens?: number; total_tokens?: number } | null
  if (usage) {
    state.usage.input = pickNumber(usage.prompt_tokens)
    state.usage.output = pickNumber(usage.completion_tokens)
    state.usage.total = pickNumber(usage.total_tokens)
  }
  return false
}

/**
 * Streams a reply in the provider's own format and assembles it back into the
 * same shape ai_chat returns without streaming. A stream that ends without its
 * terminator (no [DONE], no message_stop, no done:true) is returned with
 * complete:false and whatever text arrived, never silently passed off as whole.
 */
async function streamChat(input: ChatInput, config: Config, secrets: SecretStore): Promise<ChatOutput> {
  const lookup = await providerKey(input.provider, secrets)
  if (providerNeedsKey(input.provider) && !lookup.key) {
    throw new Error(
      `No API key for ${providerLabel(input.provider)}. Set ${PROVIDERS[input.provider as Exclude<ProviderId, 'openai-compatible'>]?.keyEnv[0] ?? 'AGENT_ENV_OPENAI_COMPATIBLE_API_KEY'}, or store it with secret_set {name: "${input.provider}-api-key"}. ai_providers shows which providers are ready.`,
    )
  }
  const base = resolveBaseUrl(input.provider, config, input.baseUrl)
  const { system, rest } = splitSystem(input.messages)
  const headers: Record<string, string> = { 'content-type': 'application/json', ...authHeaders(input.provider, lookup.key, config) }
  const started = Date.now()
  let url = ''
  let body: Record<string, unknown>

  if (input.provider === 'anthropic') {
    body = {
      model: input.model,
      max_tokens: input.maxTokens ?? config.aiMaxTokens,
      messages: rest.map((message) => ({ role: message.role, content: message.content })),
      stream: true,
    }
    if (system) body.system = system
    if (input.temperature !== undefined) body.temperature = input.temperature
    url = `${base}/messages`
  } else if (input.provider === 'google') {
    body = { contents: rest.map((message) => ({ role: message.role === 'assistant' ? 'model' : 'user', parts: [{ text: message.content }] })) }
    if (system) body.systemInstruction = { parts: [{ text: system }] }
    const generationConfig: Record<string, unknown> = {}
    if (input.maxTokens !== undefined) generationConfig.maxOutputTokens = input.maxTokens
    if (input.temperature !== undefined) generationConfig.temperature = input.temperature
    if (Object.keys(generationConfig).length > 0) body.generationConfig = generationConfig
    url = `${base}/models/${encodeURIComponent(googleModelId(input.model))}:streamGenerateContent?alt=sse`
  } else if (input.provider === 'ollama') {
    body = { model: input.model, messages: input.messages.map((message) => ({ role: message.role, content: message.content })), stream: true }
    const options: Record<string, unknown> = {}
    if (input.temperature !== undefined) options.temperature = input.temperature
    if (input.maxTokens !== undefined) options.num_predict = input.maxTokens
    if (Object.keys(options).length > 0) body.options = options
    url = `${base}/api/chat`
  } else {
    body = {
      model: input.model,
      messages: input.messages.map((message) => ({ role: message.role, content: message.content })),
      stream: true,
    }
    if (input.maxTokens !== undefined) body.max_tokens = input.maxTokens
    if (input.temperature !== undefined) body.temperature = input.temperature
    if (input.provider === 'openai') body.stream_options = { include_usage: true }
    url = `${base}/chat/completions`
  }

  const signal = abortableSignal(config.aiTimeoutMs)
  let response: Response
  try {
    response = await fetch(url, { method: 'POST', headers, body: JSON.stringify(body), signal })
  } catch (error) {
    if (requestCancelled()) throw new OperationCancelled('The inference stream was cancelled before it started.')
    throw error
  }
  if (!response.ok) {
    const text = (await response.text()).slice(0, 4_000)
    throw failureFromText(input.provider, response.status, text)
  }
  if (!response.body) throw new Error(`${providerLabel(input.provider)} returned an empty stream.`)

  const state = emptyState()
  const reader = response.body.getReader()
  const decoder = new TextDecoder()
  let buffer = ''
  const sse = input.provider !== 'ollama'
  let ended = false

  const consume = (flush: boolean) => {
    if (sse) {
      const { events, rest } = drainSse(buffer)
      buffer = rest
      for (const event of events) {
        const payload = ssePayload(event)
        if (payload === null) continue
        if (applyStreamEvent(input.provider, payload, state, input)) ended = true
      }
      if (flush && buffer.trim()) {
        const payload = ssePayload(buffer)
        buffer = ''
        if (payload !== null && applyStreamEvent(input.provider, payload, state, input)) ended = true
      }
    } else {
      const lines = buffer.split(/\r?\n/)
      buffer = lines.pop() ?? ''
      for (const line of lines) {
        if (!line.trim()) continue
        if (applyStreamEvent(input.provider, line.trim(), state, input)) ended = true
      }
      if (flush && buffer.trim()) {
        const line = buffer.trim()
        buffer = ''
        applyStreamEvent(input.provider, line, state, input)
      }
    }
  }

  try {
    while (true) {
      const { done, value } = await reader.read()
      if (done) break
      buffer += decoder.decode(value, { stream: true })
      consume(false)
      if (ended) break
    }
    if (!ended) {
      buffer += decoder.decode()
      consume(true)
    }
  } catch (error) {
    if (requestCancelled()) {
      await reader.cancel().catch(() => undefined)
      throw new OperationCancelled('The inference stream was cancelled mid-reply; tokens already generated may be billed.')
    }
    if (state.text.length === 0 && state.chunks === 0) throw error
    // A cut connection after some text: keep what arrived and say it is partial.
    state.complete = false
  } finally {
    await reader.cancel().catch(() => undefined)
  }

  // Gemini has no terminator event: a normal end of body is a complete stream.
  if (input.provider === 'google' && state.chunks > 0) state.complete = true

  return {
    provider: input.provider,
    model: input.model,
    text: state.text,
    finishReason: state.finishReason,
    usage: state.usage,
    latencyMs: Date.now() - started,
    streamed: true,
    complete: state.complete,
    chunks: state.chunks,
  }
}

/**
 * Embeddings in the shape each provider actually offers. Anthropic has no
 * embeddings endpoint, and that is an error rather than a fallback to another
 * model: a vector from a different embedding space would silently be useless.
 */
export async function embed(input: EmbeddingInput, config: Config, secrets: SecretStore): Promise<EmbeddingOutput> {
  const capabilities = CAPABILITIES[input.provider]
  if (!capabilities.embeddings) {
    throw new Error(
      `Anthropic does not offer an embeddings API, so this call was not sent. Use provider "openai", "openai-compatible", "google" (Gemini) or "ollama" for embeddings, and ai_chat for Anthropic.`,
    )
  }
  if (!input.model.trim()) {
    throw new Error(
      `No embeddings model for ${providerLabel(input.provider)}. Pass model, or set ${embeddingModelVariable(input.provider)} (or AGENT_ENV_AI_EMBEDDINGS_MODEL). No default is assumed because vectors from different models are not comparable.`,
    )
  }
  if (input.texts.length === 0) throw new Error('At least one text is required.')
  const lookup = await providerKey(input.provider, secrets)
  if (providerNeedsKey(input.provider) && !lookup.key) {
    throw new Error(`No API key for ${providerLabel(input.provider)}; ai_providers lists what is configured.`)
  }
  const base = resolveBaseUrl(input.provider, config, input.baseUrl)

  let vectors: number[][] = []
  let usage: { input: number | null; total: number | null } = { input: null, total: null }
  let latencyMs = 0

  if (input.provider === 'google') {
    const modelPath = googleModelId(input.model)
    const result = await postJson(
      `${base}/models/${encodeURIComponent(modelPath)}:batchEmbedContents`,
      { 'x-goog-api-key': lookup.key },
      {
        requests: input.texts.map((text) => ({
          model: `models/${modelPath}`,
          content: { parts: [{ text }] },
        })),
      },
      config,
    )
    if (!result.ok) throw failure(input.provider, result)
    const data = result.data as { embeddings?: { values?: number[] }[] } | null
    vectors = (data?.embeddings ?? []).map((embedding) => embedding.values ?? [])
    latencyMs = result.latencyMs
  } else if (input.provider === 'ollama') {
    const result = await postJson(`${base}/api/embed`, {}, { model: input.model, input: input.texts }, config)
    if (!result.ok) throw failure(input.provider, result)
    const data = result.data as { embeddings?: number[][]; prompt_eval_count?: number } | null
    vectors = data?.embeddings ?? []
    usage = { input: pickNumber(data?.prompt_eval_count), total: pickNumber(data?.prompt_eval_count) }
    latencyMs = result.latencyMs
  } else {
    const result = await postJson(
      `${base}/embeddings`,
      lookup.key ? { authorization: `Bearer ${lookup.key}` } : {},
      { model: input.model, input: input.texts, encoding_format: 'float' },
      config,
    )
    if (!result.ok) throw failure(input.provider, result)
    const data = result.data as { data?: { embedding?: number[]; index?: number }[]; usage?: { prompt_tokens?: number; total_tokens?: number } } | null
    vectors = (data?.data ?? [])
      .slice()
      .sort((a, b) => (a.index ?? 0) - (b.index ?? 0))
      .map((entry) => entry.embedding ?? [])
    usage = {
      input: pickNumber(data?.usage?.prompt_tokens),
      total: pickNumber(data?.usage?.total_tokens ?? data?.usage?.prompt_tokens),
    }
    latencyMs = result.latencyMs
  }

  if (vectors.length !== input.texts.length) {
    throw new Error(`${providerLabel(input.provider)} returned ${vectors.length} vectors for ${input.texts.length} texts; refusing an incomplete answer.`)
  }
  const dimensions = vectors[0]?.length ?? 0
  if (dimensions === 0) throw new Error(`${providerLabel(input.provider)} returned an empty vector; check the embeddings model id ("${input.model}").`)
  if (vectors.some((vector) => vector.length !== dimensions)) {
    throw new Error(`${providerLabel(input.provider)} returned vectors of different dimensions; refusing to mix them.`)
  }

  return { provider: input.provider, model: input.model, vectors, dimensions, usage, latencyMs }
}
