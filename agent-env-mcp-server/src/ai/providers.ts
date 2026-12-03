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
    const result = await postJson(`${base}/models/${encodeURIComponent(input.model)}:generateContent`, { 'x-goog-api-key': lookup.key }, body, config)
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
    })
  }
  return views
}
