import { randomBytes } from 'node:crypto'
import { lookup } from 'node:dns/promises'
import { isIP } from 'node:net'
import { dirname, join } from 'node:path'

import type { Config } from '../config.js'
import { ensureDir, writeFileAtomic } from '../lib/fsx.js'
import { readJsonStateFile } from '../lib/json-store.js'
import { withLock } from '../lib/lock.js'
import type { SecretStore } from './secrets.js'

export type InferenceApiFormat = 'gemini' | 'openai-compatible' | 'anthropic'

export interface InferenceProviderPreset {
  presetId: string
  name: string
  apiFormat: InferenceApiFormat
  baseUrl: string
  defaultModel: string
  suggestedModels: string[]
  defaultEnvVar: string
  defaultSecretName: string
  description: string
  docsHint: string
}

export interface InferenceProviderRecord {
  id: string
  presetId: string | null
  name: string
  apiFormat: InferenceApiFormat
  baseUrl: string
  defaultModel: string
  models: string[]
  secretName: string | null
  envVarName: string | null
  extraHeaders: Record<string, string>
  enabled: boolean
  builtin: boolean
  lastTestedAt: string | null
  lastTestOk: boolean | null
  lastTestError: string | null
  createdAt: string
  updatedAt: string
}

export interface InferenceProviderPublicView extends InferenceProviderRecord {
  configured: boolean
  credentialSource: 'env' | 'secret_store' | 'missing'
  isDefault: boolean
}

interface InferenceProvidersFile {
  version: 1
  defaultProviderId: string
  providers: InferenceProviderRecord[]
}

export const INFERENCE_PROVIDER_PRESETS: InferenceProviderPreset[] = [
  {
    presetId: 'gemini',
    name: 'Google Gemini (built-in)',
    apiFormat: 'gemini',
    baseUrl: 'https://generativelanguage.googleapis.com',
    defaultModel: 'gemini-4-hydrogen',
    suggestedModels: ['gemini-4-hydrogen', 'gemini-3.1-flash-lite', 'gemini-4-neon', 'gemini-4-carbon'],
    defaultEnvVar: 'GEMINI_API_KEY',
    defaultSecretName: '',
    description: 'Native @google/genai client managed by the GEMINI_API_KEY server key.',
    docsHint: 'The key is supplied automatically by the server environment (Settings > Secrets).',
  },
  {
    presetId: 'openrouter',
    name: 'OpenRouter',
    apiFormat: 'openai-compatible',
    baseUrl: 'https://openrouter.ai/api/v1',
    defaultModel: 'anthropic/claude-sonnet-4',
    suggestedModels: [
      'anthropic/claude-sonnet-4',
      'openai/gpt-4.1',
      'nousresearch/hermes-4-70b',
      'mistralai/mistral-large-2411',
      'deepseek/deepseek-r1',
      'google/gemini-2.5-flash',
    ],
    defaultEnvVar: 'OPENROUTER_API_KEY',
    defaultSecretName: 'openrouter-api-key',
    description: 'One access point to hundreds of models (Claude, GPT, Hermes, Mistral, DeepSeek, Llama).',
    docsHint: 'https://openrouter.ai/keys',
  },
  {
    presetId: 'nous',
    name: 'Nous Research',
    apiFormat: 'openai-compatible',
    baseUrl: 'https://inference-api.nousresearch.com/v1',
    defaultModel: 'Hermes-4-70B',
    suggestedModels: ['Hermes-4-70B', 'Hermes-4-405B', 'Hermes-3-Llama-3.1-70B', 'DeepHermes-3-Mistral-24B-Preview'],
    defaultEnvVar: 'NOUS_API_KEY',
    defaultSecretName: 'nous-api-key',
    description: 'Nous Research inference API for the Hermes and DeepHermes model family with tool calling support.',
    docsHint: 'https://portal.nousresearch.com',
  },
  {
    presetId: 'unorouter',
    name: 'UnoRouter',
    apiFormat: 'openai-compatible',
    baseUrl: 'https://api.unorouter.ai/v1',
    defaultModel: 'gpt-4.1',
    suggestedModels: ['gpt-4.1', 'claude-sonnet-4', 'deepseek-chat', 'mistral-large-latest'],
    defaultEnvVar: 'UNOROUTER_API_KEY',
    defaultSecretName: 'unorouter-api-key',
    description:
      'Multi-model router compatible with the OpenAI API (you can point the base URL at your own UnoRouter endpoint).',
    docsHint: 'Compatible with /v1/chat/completions and /v1/models.',
  },
  {
    presetId: 'mistral',
    name: 'Mistral AI',
    apiFormat: 'openai-compatible',
    baseUrl: 'https://api.mistral.ai/v1',
    defaultModel: 'mistral-large-latest',
    suggestedModels: [
      'mistral-large-latest',
      'mistral-medium-latest',
      'mistral-small-latest',
      'codestral-latest',
      'devstral-medium-latest',
    ],
    defaultEnvVar: 'MISTRAL_API_KEY',
    defaultSecretName: 'mistral-api-key',
    description: 'Official Mistral AI API (Mistral Large, Codestral, Devstral) with native function calling.',
    docsHint: 'https://console.mistral.ai/api-keys',
  },
  {
    presetId: 'openai',
    name: 'OpenAI',
    apiFormat: 'openai-compatible',
    baseUrl: 'https://api.openai.com/v1',
    defaultModel: 'gpt-4.1',
    suggestedModels: ['gpt-4.1', 'gpt-4.1-mini', 'o4-mini', 'gpt-4o'],
    defaultEnvVar: 'OPENAI_API_KEY',
    defaultSecretName: 'openai-api-key',
    description: 'Direct OpenAI Chat Completions API.',
    docsHint: 'https://platform.openai.com/api-keys',
  },
  {
    presetId: 'anthropic',
    name: 'Anthropic (Claude)',
    apiFormat: 'anthropic',
    baseUrl: 'https://api.anthropic.com',
    defaultModel: 'claude-sonnet-4-20250514',
    suggestedModels: [
      'claude-sonnet-4-20250514',
      'claude-opus-4-20250514',
      'claude-3-7-sonnet-latest',
      'claude-3-5-haiku-latest',
    ],
    defaultEnvVar: 'ANTHROPIC_API_KEY',
    defaultSecretName: 'anthropic-api-key',
    description: 'Native Anthropic Messages API (/v1/messages) with tool_use support.',
    docsHint: 'https://console.anthropic.com/settings/keys',
  },
  {
    presetId: 'groq',
    name: 'Groq',
    apiFormat: 'openai-compatible',
    baseUrl: 'https://api.groq.com/openai/v1',
    defaultModel: 'llama-3.3-70b-versatile',
    suggestedModels: [
      'llama-3.3-70b-versatile',
      'qwen-qwq-32b',
      'deepseek-r1-distill-llama-70b',
      'llama-3.1-8b-instant',
    ],
    defaultEnvVar: 'GROQ_API_KEY',
    defaultSecretName: 'groq-api-key',
    description: 'Ultra-fast LPU inference compatible with the OpenAI API.',
    docsHint: 'https://console.groq.com/keys',
  },
  {
    presetId: 'deepseek',
    name: 'DeepSeek',
    apiFormat: 'openai-compatible',
    baseUrl: 'https://api.deepseek.com/v1',
    defaultModel: 'deepseek-chat',
    suggestedModels: ['deepseek-chat', 'deepseek-reasoner'],
    defaultEnvVar: 'DEEPSEEK_API_KEY',
    defaultSecretName: 'deepseek-api-key',
    description: 'Oficjalne API DeepSeek (V3 / R1).',
    docsHint: 'https://platform.deepseek.com/api_keys',
  },
  {
    presetId: 'together',
    name: 'Together AI',
    apiFormat: 'openai-compatible',
    baseUrl: 'https://api.together.xyz/v1',
    defaultModel: 'meta-llama/Llama-3.3-70B-Instruct-Turbo',
    suggestedModels: [
      'meta-llama/Llama-3.3-70B-Instruct-Turbo',
      'Qwen/Qwen2.5-Coder-32B-Instruct',
      'deepseek-ai/DeepSeek-V3',
    ],
    defaultEnvVar: 'TOGETHER_API_KEY',
    defaultSecretName: 'together-api-key',
    description: 'Open-weights model hosting compatible with the OpenAI API.',
    docsHint: 'https://api.together.ai/settings/api-keys',
  },
  {
    presetId: 'xai',
    name: 'xAI (Grok)',
    apiFormat: 'openai-compatible',
    baseUrl: 'https://api.x.ai/v1',
    defaultModel: 'grok-3-mini',
    suggestedModels: ['grok-3', 'grok-3-mini'],
    defaultEnvVar: 'XAI_API_KEY',
    defaultSecretName: 'xai-api-key',
    description: 'xAI Grok model API.',
    docsHint: 'https://console.x.ai',
  },
  {
    presetId: 'custom',
    name: 'Custom OpenAI-compatible endpoint',
    apiFormat: 'openai-compatible',
    baseUrl: 'https://api.example.com/v1',
    defaultModel: 'custom-model',
    suggestedModels: [],
    defaultEnvVar: '',
    defaultSecretName: 'custom-ai-api-key',
    description: 'Any API compatible with OpenAI Chat Completions (Fireworks, Cerebras, DeepInfra, LiteLLM, vLLM).',
    docsHint: 'Give the base URL, for example ending in /v1.',
  },
]

const ALLOWED_ENV_VAR_RE = /^[A-Z][A-Z0-9_]{1,63}$/
const DISALLOWED_ENV_PREFIXES = [
  'AGENT_ENV_',
  'CLOUDFLARE_',
  'DATABASE_',
  'POSTGRES_',
  'FIREBASE_',
  'GOOGLE_APPLICATION_',
]
const ALLOWED_ENV_SUFFIX_RE = /(?:_API_KEY|_TOKEN|_KEY)$/

const FORBIDDEN_HEADER_NAMES = new Set([
  'host',
  'content-length',
  'transfer-encoding',
  'connection',
  'authorization',
  'x-api-key',
])

function isPrivateOrMetadataIp(ip: string): boolean {
  const lower = ip.toLowerCase()
  if (
    lower === '::1' ||
    lower === '::' ||
    lower.startsWith('fe80:') ||
    lower.startsWith('fc') ||
    lower.startsWith('fd')
  ) {
    return true
  }
  const v4 = lower.startsWith('::ffff:') ? lower.slice(7) : lower
  const parts = v4.split('.').map((p) => Number.parseInt(p, 10))
  if (parts.length !== 4 || parts.some((n) => !Number.isFinite(n) || n < 0 || n > 255)) {
    return false
  }
  const [a, b] = parts as [number, number, number, number]
  if (a === 0 || a === 10 || a === 127) return true
  if (a === 169 && b === 254) return true
  if (a === 172 && b >= 16 && b <= 31) return true
  if (a === 192 && b === 168) return true
  if (a === 100 && b >= 64 && b <= 127) return true
  return false
}

function isLoopbackIp(ip: string): boolean {
  const lower = ip.toLowerCase()
  if (lower === '::1') return true
  const v4 = lower.startsWith('::ffff:') ? lower.slice(7) : lower
  return v4.startsWith('127.')
}

export async function validateInferenceBaseUrl(rawUrl: string, allowLoopback = false): Promise<string> {
  const trimmed = rawUrl.trim().replace(/\/+$/, '')
  let parsed: URL
  try {
    parsed = new URL(trimmed)
  } catch {
    throw new Error('Invalid AI provider base URL.')
  }
  if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') {
    throw new Error('Only https:// or http:// protocols are allowed.')
  }
  if (parsed.username || parsed.password) {
    throw new Error('The URL must not contain credentials (user:pass@).')
  }
  const host = parsed.hostname.toLowerCase()
  const isLocalHostName = host === 'localhost' || host.endsWith('.localhost') || host === '127.0.0.1' || host === '::1'
  if (parsed.protocol === 'http:' && !(allowLoopback && isLocalHostName)) {
    throw new Error('Remote inference APIs require the encrypted HTTPS protocol.')
  }
  if (host === '169.254.169.254' || host === 'metadata.google.internal' || host === 'metadata') {
    throw new Error('Connecting to the cloud metadata address is blocked.')
  }
  if (
    !allowLoopback &&
    (host === 'localhost' || host.endsWith('.localhost') || host.endsWith('.internal') || host.endsWith('.local'))
  ) {
    throw new Error('Connections to local hosts are blocked for security reasons.')
  }

  if (isIP(host)) {
    if (isPrivateOrMetadataIp(host) && !(allowLoopback && isLoopbackIp(host))) {
      throw new Error(`IP address "${host}" belongs to a private or metadata network and is blocked.`)
    }
    return trimmed
  }

  try {
    const records = await lookup(host, { all: true })
    for (const rec of records) {
      if (isPrivateOrMetadataIp(rec.address) && !(allowLoopback && isLoopbackIp(rec.address))) {
        throw new Error(`Host "${host}" resolves to a blocked private address (${rec.address}).`)
      }
    }
  } catch (err) {
    if (err instanceof Error && (err.message.includes('blocked private address') || err.message.includes('zablokowany'))) {
      throw err
    }
    // Allow saving when DNS lookup temporarily unavailable offline; re-validated at request time
  }

  return trimmed
}

export function validateSafeEnvVarName(raw: string | null | undefined): string | null {
  const clean = raw?.trim() ?? ''
  if (!clean) return null
  if (!ALLOWED_ENV_VAR_RE.test(clean)) {
    throw new Error(
      'The environment variable name must use uppercase letters, digits and underscores (for example OPENROUTER_API_KEY).',
    )
  }
  if (DISALLOWED_ENV_PREFIXES.some((p) => clean.startsWith(p))) {
    throw new Error(`The variable "${clean}" is reserved by the platform and cannot be used as an AI provider key.`)
  }
  if (!ALLOWED_ENV_SUFFIX_RE.test(clean)) {
    throw new Error('The AI provider environment variable must end in _API_KEY, _KEY or _TOKEN.')
  }
  return clean
}

export function sanitizeExtraHeaders(raw?: Record<string, string> | null): Record<string, string> {
  const out: Record<string, string> = {}
  if (!raw || typeof raw !== 'object') return out
  let count = 0
  for (const [k, v] of Object.entries(raw)) {
    if (count >= 8) break
    const key = k.trim()
    const val = String(v ?? '').trim()
    if (!key || !val) continue
    if (FORBIDDEN_HEADER_NAMES.has(key.toLowerCase())) continue
    if (/[\r\n]/.test(key) || /[\r\n]/.test(val)) continue
    if (!/^[A-Za-z0-9-]{2,64}$/.test(key)) continue
    out[key] = val.slice(0, 300)
    count += 1
  }
  return out
}

function defaultGeminiRecord(now: string): InferenceProviderRecord {
  const preset = INFERENCE_PROVIDER_PRESETS[0]!
  return {
    id: 'gemini',
    presetId: 'gemini',
    name: preset.name,
    apiFormat: 'gemini',
    baseUrl: preset.baseUrl,
    defaultModel: preset.defaultModel,
    models: [...preset.suggestedModels],
    secretName: null,
    envVarName: 'GEMINI_API_KEY',
    extraHeaders: {},
    enabled: true,
    builtin: true,
    lastTestedAt: null,
    lastTestOk: null,
    lastTestError: null,
    createdAt: now,
    updatedAt: now,
  }
}

function isInferenceFile(value: unknown): boolean {
  const v = value as Partial<InferenceProvidersFile> | null
  return Boolean(v) && typeof v === 'object' && !Array.isArray(v) && Array.isArray(v!.providers)
}

function nextRevision(previous: string): string {
  const prior = Date.parse(previous)
  return new Date(Math.max(Date.now(), Number.isFinite(prior) ? prior + 1 : 0)).toISOString()
}

export class InferenceProviderStore {
  private readonly filePath: string
  private readonly lockDir: string
  private readonly secrets: SecretStore
  public readonly allowLoopback: boolean

  constructor(config: Config, secrets: SecretStore, options?: { allowLoopback?: boolean }) {
    this.filePath = config.inferenceProvidersFile
    this.lockDir = join(config.home, '.locks')
    this.secrets = secrets
    this.allowLoopback = Boolean(options?.allowLoopback)
  }

  async init(): Promise<void> {
    await ensureDir(dirname(this.filePath))
    const read = await readJsonStateFile(this.filePath, { store: 'inference', validate: isInferenceFile })
    if (!read.ok) return
    if (read.missing) {
      const now = new Date().toISOString()
      await this.save({
        version: 1,
        defaultProviderId: 'gemini',
        providers: [defaultGeminiRecord(now)],
      })
      return
    }
    const parsed = read.value as InferenceProvidersFile
    if (!parsed.providers.some((p) => p.id === 'gemini')) {
      const now = new Date().toISOString()
      const providers = [defaultGeminiRecord(now), ...parsed.providers]
      await this.save({
        version: 1,
        defaultProviderId: parsed.defaultProviderId || 'gemini',
        providers,
      })
    }
  }

  private async load(): Promise<InferenceProvidersFile> {
    const read = await readJsonStateFile(this.filePath, { store: 'inference', validate: isInferenceFile })
    if (!read.ok) throw read.error
    const now = new Date().toISOString()
    if (read.missing) {
      return {
        version: 1,
        defaultProviderId: 'gemini',
        providers: [defaultGeminiRecord(now)],
      }
    }
    const parsed = read.value as InferenceProvidersFile
    const providers = parsed.providers.filter((p): p is InferenceProviderRecord =>
      Boolean(p && typeof p.id === 'string'),
    )
    if (!providers.some((p) => p.id === 'gemini')) {
      providers.unshift(defaultGeminiRecord(now))
    }
    const defaultProviderId =
      typeof parsed.defaultProviderId === 'string' && providers.some((p) => p.id === parsed.defaultProviderId)
        ? parsed.defaultProviderId
        : 'gemini'
    return { version: 1, defaultProviderId, providers }
  }

  private async save(data: InferenceProvidersFile): Promise<void> {
    await ensureDir(dirname(this.filePath))
    await writeFileAtomic(this.filePath, `${JSON.stringify(data, null, 2)}\n`)
  }

  private environmentKey(provider: InferenceProviderRecord): string | null {
    const name = provider.apiFormat === 'gemini' && provider.builtin
      ? 'GEMINI_API_KEY'
      : provider.envVarName && validateSafeEnvVarName(provider.envVarName)
    const value = name ? process.env[name]?.trim() : undefined
    return value && value !== 'MY_GEMINI_API_KEY' ? value : null
  }

  private secretName(provider: InferenceProviderRecord): string | null {
    if (provider.apiFormat === 'gemini' && provider.builtin) return null
    return provider.secretName?.trim().toLowerCase() || null
  }

  async resolveCredentials(provider: InferenceProviderRecord): Promise<{
    apiKey: string | null
    source: 'env' | 'secret_store' | 'missing'
  }> {
    const name = this.secretName(provider)
    const stored = name && (await this.secrets.get(name))?.trim()
    if (stored) return { apiKey: stored, source: 'secret_store' }
    const apiKey = this.environmentKey(provider)
    return { apiKey, source: apiKey ? 'env' : 'missing' }
  }

  private async toPublicView(
    provider: InferenceProviderRecord,
    defaultProviderId: string,
    configured?: ReadonlySet<string>,
  ): Promise<InferenceProviderPublicView> {
    const name = this.secretName(provider)
    let source: InferenceProviderPublicView['credentialSource']
    if (!configured) source = (await this.resolveCredentials(provider)).source
    else if (name && configured.has(name)) source = 'secret_store'
    else source = this.environmentKey(provider) ? 'env' : 'missing'
    return {
      ...provider,
      configured: source !== 'missing',
      credentialSource: source,
      isDefault: provider.id === defaultProviderId,
    }
  }

  private async providerSnapshot(includeNames: boolean) {
    const data = await this.load()
    const names = data.providers.map(p => this.secretName(p)).filter((name): name is string => !!name)
    const availability = includeNames || names.length
      ? await this.secrets.availability(names)
      : { configured: new Set<string>(), names: [] }
    const views = await Promise.all(data.providers.map(p =>
      this.toPublicView(p, data.defaultProviderId, availability.configured)))
    return {
      state: {
        providers: views,
        defaultProviderId: data.defaultProviderId,
        anyConfigured: views.some(v => v.enabled && v.configured),
        presets: INFERENCE_PROVIDER_PRESETS,
      },
      names: availability.names,
    }
  }

  async list() {
    return (await this.providerSnapshot(false)).state
  }

  async listForAdmin() {
    const { state, names } = await this.providerSnapshot(true)
    return { ...state, availableSecrets: names }
  }

  async get(id: string): Promise<InferenceProviderRecord | null> {
    const data = await this.load()
    return data.providers.find((p) => p.id === id) ?? null
  }

  async getDefaultProvider(): Promise<InferenceProviderPublicView> {
    const data = await this.load()
    const target =
      data.providers.find((p) => p.id === data.defaultProviderId && p.enabled) ??
      data.providers.find((p) => p.enabled) ??
      data.providers[0]!
    return this.toPublicView(target, data.defaultProviderId)
  }

  async resolveActiveProvider(requestedId?: string | null): Promise<{
    provider: InferenceProviderRecord
    apiKey: string
    source: 'env' | 'secret_store'
  }> {
    const data = await this.load()
    const targetId = requestedId?.trim() || data.defaultProviderId
    const provider = data.providers.find((p) => p.id === targetId)
    if (!provider) {
      throw new Error(`No AI provider "${targetId}" found.`)
    }
    if (!provider.enabled) {
      throw new Error(`AI provider "${provider.name}" is currently disabled.`)
    }
    const creds = await this.resolveCredentials(provider)
    if (!creds.apiKey || creds.source === 'missing') {
      if (provider.apiFormat === 'gemini' && provider.builtin) {
        throw new Error(
          'No GEMINI_API_KEY configured on the server. Set the key in Settings > Secrets or pick another configured AI provider (for example OpenRouter, Nous, UnoRouter, Mistral).',
        )
      }
      throw new Error(
        `AI provider "${provider.name}" has no API key configured. Save the key in the vault as "${provider.secretName || 'api-key'}" or set the environment variable "${provider.envVarName || 'API_KEY'}".`,
      )
    }
    return { provider, apiKey: creds.apiKey, source: creds.source }
  }

  async add(input: {
    presetId?: string | null
    name: string
    apiFormat: InferenceApiFormat
    baseUrl: string
    defaultModel: string
    models?: string[]
    secretName?: string | null
    envVarName?: string | null
    extraHeaders?: Record<string, string>
    enabled?: boolean
    setAsDefault?: boolean
  }): Promise<InferenceProviderPublicView> {
    const name = input.name.trim()
    if (!name || name.length > 80) {
      throw new Error('The AI provider name must be 1 to 80 characters.')
    }
    if (input.apiFormat === 'gemini') {
      throw new Error('The built-in Google Gemini provider is already registered (id: "gemini").')
    }
    const defaultModel = input.defaultModel.trim()
    if (!defaultModel || defaultModel.length > 160) {
      throw new Error('Give the default model name (1-160 characters).')
    }
    const validatedUrl = await validateInferenceBaseUrl(input.baseUrl, this.allowLoopback)
    const envVarName = validateSafeEnvVarName(input.envVarName)
    const secretName = input.secretName?.trim() || null
    const extraHeaders = sanitizeExtraHeaders(input.extraHeaders)
    const models = Array.from(
      new Set([defaultModel, ...(input.models ?? []).map((m) => m.trim()).filter(Boolean)]),
    ).slice(0, 80)

    return withLock(this.lockDir, 'inference-providers', async () => {
      const data = await this.load()
      if (data.providers.length >= 40) {
        throw new Error('The limit of 40 AI providers is reached.')
      }
      const now = new Date().toISOString()
      const slugBase = name
        .toLowerCase()
        .replace(/[^a-z0-9]+/g, '-')
        .replace(/^-+|-+$/g, '')
        .slice(0, 24)
      const id = `ai_${slugBase || 'provider'}_${randomBytes(3).toString('hex')}`
      const record: InferenceProviderRecord = {
        id,
        presetId: input.presetId?.trim() || null,
        name,
        apiFormat: input.apiFormat,
        baseUrl: validatedUrl,
        defaultModel,
        models,
        secretName,
        envVarName,
        extraHeaders,
        enabled: input.enabled ?? true,
        builtin: false,
        lastTestedAt: null,
        lastTestOk: null,
        lastTestError: null,
        createdAt: now,
        updatedAt: now,
      }
      data.providers.push(record)
      if (input.setAsDefault) {
        data.defaultProviderId = record.id
      }
      await this.save(data)
      return this.toPublicView(record, data.defaultProviderId)
    })
  }

  async update(
    id: string,
    patch: {
      name?: string
      baseUrl?: string
      defaultModel?: string
      models?: string[]
      secretName?: string | null
      envVarName?: string | null
      extraHeaders?: Record<string, string>
      enabled?: boolean
      credentialsChanged?: boolean
    },
    expectedUpdatedAt?: string,
  ): Promise<InferenceProviderPublicView> {
    return withLock(this.lockDir, 'inference-providers', async () => {
      const data = await this.load()
      const target = data.providers.find((p) => p.id === id)
      if (!target) {
        throw new Error(`No AI provider "${id}" found.`)
      }

      if (expectedUpdatedAt !== undefined && target.updatedAt !== expectedUpdatedAt) {
        throw new Error('Provider changed during model discovery. Refresh the provider and try again.')
      }
      const before = { ...target }
      if (patch.name !== undefined && !target.builtin) {
        const clean = patch.name.trim()
        if (!clean || clean.length > 80) throw new Error('The AI provider name must be 1-80 characters.')
        target.name = clean
      }
      if (patch.baseUrl !== undefined && !target.builtin) {
        target.baseUrl = await validateInferenceBaseUrl(patch.baseUrl, this.allowLoopback)
      }
      if (patch.defaultModel !== undefined) {
        const cleanModel = patch.defaultModel.trim()
        if (!cleanModel || cleanModel.length > 160) throw new Error('Give a valid model name.')
        target.defaultModel = cleanModel
        if (!target.models.includes(cleanModel)) {
          target.models = [cleanModel, ...target.models].slice(0, 80)
        }
      }
      if (patch.models !== undefined) {
        target.models = Array.from(
          new Set([target.defaultModel, ...patch.models.map((m) => m.trim()).filter(Boolean)]),
        ).slice(0, 80)
      }
      if (patch.secretName !== undefined && !target.builtin) {
        target.secretName = patch.secretName?.trim() || null
      }
      if (patch.envVarName !== undefined && !target.builtin) {
        target.envVarName = validateSafeEnvVarName(patch.envVarName)
      }
      if (patch.extraHeaders !== undefined && !target.builtin) {
        target.extraHeaders = sanitizeExtraHeaders(patch.extraHeaders)
      }
      if (patch.enabled !== undefined) {
        target.enabled = patch.enabled
      }
      // Saving a new key can reuse the same vault name.
      if (target.baseUrl !== before.baseUrl || target.defaultModel !== before.defaultModel ||
          target.enabled !== before.enabled || target.envVarName !== before.envVarName ||
          target.secretName !== before.secretName || patch.credentialsChanged ||
          JSON.stringify(target.extraHeaders) !== JSON.stringify(before.extraHeaders)) {
        target.lastTestedAt = null
        target.lastTestOk = null
        target.lastTestError = null
      }
      target.updatedAt = nextRevision(target.updatedAt)
      await this.save(data)
      return this.toPublicView(target, data.defaultProviderId)
    })
  }

  async setDefault(id: string): Promise<InferenceProviderPublicView> {
    return withLock(this.lockDir, 'inference-providers', async () => {
      const data = await this.load()
      const target = data.providers.find((p) => p.id === id)
      if (!target) {
        throw new Error(`No AI provider "${id}" found.`)
      }
      if (!target.enabled) {
        throw new Error('A disabled provider cannot be the default.')
      }
      data.defaultProviderId = target.id
      await this.save(data)
      return this.toPublicView(target, data.defaultProviderId)
    })
  }

  async recordTestOutcome(
    id: string,
    outcome: { ok: boolean; error: string | null; discoveredModels?: string[] },
    expectedUpdatedAt: string,
  ): Promise<InferenceProviderPublicView | null> {
    return withLock(this.lockDir, 'inference-providers', async () => {
      const data = await this.load()
      const target = data.providers.find((p) => p.id === id)
      if (!target || target.updatedAt !== expectedUpdatedAt) return null
      const now = nextRevision(target.updatedAt)
      target.lastTestedAt = now
      target.lastTestOk = outcome.ok
      target.lastTestError = outcome.error
      if (outcome.discoveredModels && outcome.discoveredModels.length > 0) {
        target.models = Array.from(new Set([target.defaultModel, ...outcome.discoveredModels])).slice(0, 80)
      }
      target.updatedAt = now
      await this.save(data)
      return this.toPublicView(target, data.defaultProviderId)
    })
  }

  async remove(id: string): Promise<{ removed: boolean; id: string }> {
    return withLock(this.lockDir, 'inference-providers', async () => {
      const data = await this.load()
      const target = data.providers.find((p) => p.id === id)
      if (!target) throw new Error(`No AI provider "${id}" found.`)
      if (target.builtin) throw new Error('The built-in Google Gemini provider cannot be removed.')
      data.providers = data.providers.filter((p) => p.id !== id)
      if (data.defaultProviderId === id) {
        data.defaultProviderId = 'gemini'
      }
      await this.save(data)
      return { removed: true, id }
    })
  }
}
