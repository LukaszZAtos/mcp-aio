import type { Content, FunctionDeclaration, GenerateContentParameters } from '@google/genai'

import { redactText } from '../lib/redact.js'
import {
  type InferenceProviderRecord,
  type InferenceProviderStore,
  validateInferenceBaseUrl,
} from '../store/inference.js'

export interface NormalizedToolDef {
  name: string
  description: string
  inputSchema: Record<string, unknown>
}

export interface NormalizedToolCall {
  id: string
  name: string
  args: Record<string, unknown>
}

export interface NormalizedToolResult {
  callId: string
  name: string
  isError: boolean
  resultText: string
}

export interface NormalizedChatMessage {
  role: 'user' | 'assistant' | 'tool_results'
  text?: string
  toolCalls?: NormalizedToolCall[]
  toolResults?: NormalizedToolResult[]
  geminiRawContent?: Content
}

interface TokenBreakdown {
  promptTokens?: number
  completionTokens?: number
}

export interface ChatTurnResult extends TokenBreakdown {
  text: string
  toolCalls: NormalizedToolCall[]
  usageTokens: number
  geminiRawContent?: Content
}

export interface InferenceTestResult extends TokenBreakdown {
  usageTokens: number
  ok: boolean
  providerId: string
  providerName: string
  model: string
  latencyMs: number
  replyExcerpt: string | null
  discoveredModelsCount: number | null
  error: string | null
}

const GEMINI_SCHEMA_TYPES = {
  STRING: 'STRING',
  NUMBER: 'NUMBER',
  INTEGER: 'INTEGER',
  BOOLEAN: 'BOOLEAN',
  ARRAY: 'ARRAY',
  OBJECT: 'OBJECT',
} as const

function mapJsonSchemaToGeminiSchema(rawSchema: unknown): Record<string, unknown> {
  if (!rawSchema || typeof rawSchema !== 'object') {
    return {
      type: GEMINI_SCHEMA_TYPES.OBJECT,
      properties: {
        _noop: { type: GEMINI_SCHEMA_TYPES.STRING, description: 'Optional note' },
      },
    }
  }
  const s = rawSchema as Record<string, unknown>
  const rawType = typeof s.type === 'string' ? s.type : 'object'

  if (rawType === 'string') {
    const out: Record<string, unknown> = { type: GEMINI_SCHEMA_TYPES.STRING }
    if (typeof s.description === 'string') out.description = s.description
    if (Array.isArray(s.enum)) out.enum = s.enum.filter((v): v is string => typeof v === 'string')
    return out
  }
  if (rawType === 'number') {
    const out: Record<string, unknown> = { type: GEMINI_SCHEMA_TYPES.NUMBER }
    if (typeof s.description === 'string') out.description = s.description
    return out
  }
  if (rawType === 'integer') {
    const out: Record<string, unknown> = { type: GEMINI_SCHEMA_TYPES.INTEGER }
    if (typeof s.description === 'string') out.description = s.description
    return out
  }
  if (rawType === 'boolean') {
    const out: Record<string, unknown> = { type: GEMINI_SCHEMA_TYPES.BOOLEAN }
    if (typeof s.description === 'string') out.description = s.description
    return out
  }
  if (rawType === 'array') {
    return {
      type: GEMINI_SCHEMA_TYPES.ARRAY,
      ...(typeof s.description === 'string' ? { description: s.description } : {}),
      items: s.items ? mapJsonSchemaToGeminiSchema(s.items) : { type: GEMINI_SCHEMA_TYPES.STRING },
    }
  }

  const rawProps = (s.properties && typeof s.properties === 'object' ? s.properties : {}) as Record<string, unknown>
  const properties: Record<string, unknown> = {}
  for (const [key, propVal] of Object.entries(rawProps)) {
    properties[key] = mapJsonSchemaToGeminiSchema(propVal)
  }
  if (Object.keys(properties).length === 0) {
    properties._context = {
      type: GEMINI_SCHEMA_TYPES.STRING,
      description: 'Optional call note (leave omitted if unused).',
    }
  }
  const required = Array.isArray(s.required)
    ? s.required.filter((k): k is string => typeof k === 'string' && k in properties)
    : []

  return {
    type: GEMINI_SCHEMA_TYPES.OBJECT,
    ...(typeof s.description === 'string' ? { description: s.description } : {}),
    properties,
    ...(required.length > 0 ? { required } : {}),
  }
}

function normalizeOpenAiParameters(rawSchema: unknown): Record<string, unknown> {
  if (!rawSchema || typeof rawSchema !== 'object') {
    return { type: 'object', properties: {} }
  }
  const s = rawSchema as Record<string, unknown>
  const properties = s.properties && typeof s.properties === 'object' ? s.properties : {}
  const required = Array.isArray(s.required) ? s.required.filter((k): k is string => typeof k === 'string') : []
  return {
    type: 'object',
    properties,
    ...(required.length > 0 ? { required } : {}),
  }
}

async function generateGemini(
  input: { apiKey: string; timeoutMs?: number; signal?: AbortSignal },
  request: GenerateContentParameters,
) {
  const deadline = AbortSignal.timeout(input.timeoutMs ?? 90_000)
  const signal = input.signal ? AbortSignal.any([input.signal, deadline]) : deadline
  signal.throwIfAborted()
  const { GoogleGenAI } = await import('@google/genai')
  signal.throwIfAborted()
  const ai = new GoogleGenAI({
    apiKey: input.apiKey,
    httpOptions: {
      headers: {
        'User-Agent': 'aistudio-build',
      },
    },
  })
  try {
    const response = await ai.models.generateContent({
      ...request,
      config: { ...request.config, abortSignal: signal },
    })
    signal.throwIfAborted()
    return response
  } catch (error) {
    // The SDK forwards cancellation through its own controller, losing TimeoutError.
    signal.throwIfAborted()
    throw error
  }
}

function safeParseJsonObject(raw: string): Record<string, unknown> {
  const trimmed = raw.trim()
  if (!trimmed) return {}
  try {
    const parsed = JSON.parse(trimmed) as unknown
    if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
      return parsed as Record<string, unknown>
    }
    return {}
  } catch {
    // Attempt extracting fenced JSON block
    const fence = /```(?:json)?\s*([\s\S]*?)```/i.exec(trimmed)
    if (fence?.[1]) {
      try {
        const inner = JSON.parse(fence[1].trim()) as unknown
        if (inner && typeof inner === 'object' && !Array.isArray(inner)) {
          return inner as Record<string, unknown>
        }
      } catch {
        // Fall through
      }
    }
    const start = trimmed.indexOf('{')
    const end = trimmed.lastIndexOf('}')
    if (start >= 0 && end > start) {
      try {
        const sliced = JSON.parse(trimmed.slice(start, end + 1)) as unknown
        if (sliced && typeof sliced === 'object' && !Array.isArray(sliced)) {
          return sliced as Record<string, unknown>
        }
      } catch {
        // Fall through
      }
    }
    return {}
  }
}

function extractOpenAiContentText(content: unknown): string {
  if (typeof content === 'string') return content
  if (Array.isArray(content)) {
    return content
      .map((part) => {
        if (typeof part === 'string') return part
        if (part && typeof part === 'object' && 'text' in part && typeof part.text === 'string') return part.text
        return ''
      })
      .filter(Boolean)
      .join('\n')
  }
  return ''
}

function buildOpenAiHeaders(provider: InferenceProviderRecord, apiKey: string): Record<string, string> {
  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
    Authorization: `Bearer ${apiKey}`,
    ...provider.extraHeaders,
  }
  if (provider.presetId === 'openrouter' && !headers['X-Title']) {
    headers['X-Title'] = 'MCP-AIO'
  }
  return headers
}

async function runGeminiTurn(input: {
  apiKey: string
  model: string
  systemInstruction: string
  messages: NormalizedChatMessage[]
  tools: NormalizedToolDef[]
  timeoutMs: number
  maxOutputTokens?: number | undefined
  signal?: AbortSignal
}): Promise<ChatTurnResult> {
  const functionDeclarations: FunctionDeclaration[] = input.tools.map((tool) => ({
    name: tool.name,
    description: (tool.description || tool.name).slice(0, 1000),
    parameters: mapJsonSchemaToGeminiSchema(tool.inputSchema) as unknown as FunctionDeclaration['parameters'],
  }))

  const contents: Content[] = []
  for (const msg of input.messages) {
    if (msg.role === 'user') {
      contents.push({ role: 'user', parts: [{ text: msg.text ?? '' }] })
    } else if (msg.role === 'assistant') {
      if (msg.geminiRawContent) {
        contents.push(msg.geminiRawContent)
      } else {
        contents.push({ role: 'model', parts: [{ text: msg.text ?? '' }] })
      }
    } else if (msg.role === 'tool_results' && msg.toolResults?.length) {
      contents.push({
        role: 'user',
        parts: msg.toolResults.map((tr) => ({
          functionResponse: {
            ...(tr.callId ? { id: tr.callId } : {}),
            name: tr.name,
            response: {
              isError: tr.isError,
              result: tr.resultText.slice(0, 12_000),
            },
          },
        })),
      })
    }
  }

  const response = await generateGemini(input, {
    model: input.model,
    contents,
    config: {
      systemInstruction: input.systemInstruction,
      ...(input.maxOutputTokens ? { maxOutputTokens: input.maxOutputTokens } : {}),
      ...(functionDeclarations.length > 0 ? { tools: [{ functionDeclarations }] } : {}),
    },
  })

  const calls: NormalizedToolCall[] = (response.functionCalls ?? []).map((c, idx) => {
    const rawArgs = (c.args && typeof c.args === 'object' ? { ...c.args } : {}) as Record<string, unknown>
    delete rawArgs._context
    return {
      id: c.id ?? `call_${Date.now().toString(36)}_${idx}`,
      name: c.name ?? 'unknown',
      args: rawArgs,
    }
  })

  const text = (response.text ?? '').trim()
  const usageTokens = response.usageMetadata?.totalTokenCount ?? Math.ceil(text.length / 4)
  return {
    text,
    toolCalls: calls,
    usageTokens,
    promptTokens: response.usageMetadata?.promptTokenCount,
    completionTokens: response.usageMetadata?.candidatesTokenCount,
    geminiRawContent: response.candidates?.[0]?.content,
  }
}

function rejectsJsonFormat(raw: string): boolean {
  let message = raw
  try {
    const body = JSON.parse(raw)
    const error = body?.error ?? body
    if (error?.param != null && !['response_format', 'response_format.type'].includes(error.param)) return false
    if (error?.param && ['unsupported_parameter', 'unsupported_value'].includes(error.code)) return true
    message = typeof error === 'string' ? error : error?.message
  } catch {
    // Some compatible providers return a plain-text rejection.
  }
  if (typeof message !== 'string') return false
  const reason = message.toLowerCase().replace(/['"`]/g, '')
  return /\bresponse_format(?:\.type)? (?:of type json_object )?(?:is )?(?:unsupported|not supported|not available|not allowed)\b/.test(reason)
    || /\b(?:does not support|unsupported parameter:|unknown parameter:|unrecognized request argument supplied:) response_format\b/.test(reason)
}

async function runOpenAiCompatibleTurn(input: {
  provider: InferenceProviderRecord
  apiKey: string
  model: string
  systemInstruction: string
  messages: NormalizedChatMessage[]
  tools: NormalizedToolDef[]
  allowLoopback: boolean
  timeoutMs: number
  maxOutputTokens?: number | undefined
  signal?: AbortSignal
  jsonMode?: boolean
}): Promise<ChatTurnResult> {
  const baseUrl = await validateInferenceBaseUrl(input.provider.baseUrl, input.allowLoopback)
  const endpoint = `${baseUrl}/chat/completions`

  const openAiMessages: Array<Record<string, unknown>> = [{ role: 'system', content: input.systemInstruction }]

  for (const msg of input.messages) {
    if (msg.role === 'user') {
      openAiMessages.push({ role: 'user', content: msg.text ?? '' })
    } else if (msg.role === 'assistant') {
      const assistantMsg: Record<string, unknown> = {
        role: 'assistant',
        content: msg.text ?? (msg.toolCalls?.length ? null : ''),
      }
      if (msg.toolCalls && msg.toolCalls.length > 0) {
        assistantMsg.tool_calls = msg.toolCalls.map((tc) => ({
          id: tc.id,
          type: 'function',
          function: {
            name: tc.name,
            arguments: JSON.stringify(tc.args),
          },
        }))
      }
      openAiMessages.push(assistantMsg)
    } else if (msg.role === 'tool_results' && msg.toolResults?.length) {
      for (const tr of msg.toolResults) {
        openAiMessages.push({
          role: 'tool',
          tool_call_id: tr.callId,
          name: tr.name,
          content: tr.isError ? `ERROR: ${tr.resultText.slice(0, 12_000)}` : tr.resultText.slice(0, 12_000),
        })
      }
    }
  }

  const openAiTools = input.tools.map((t) => ({
    type: 'function',
    function: {
      name: t.name,
      description: (t.description || t.name).slice(0, 1000),
      parameters: normalizeOpenAiParameters(t.inputSchema),
    },
  }))

  const body: Record<string, unknown> = {
    model: input.model,
    messages: openAiMessages,
    ...(input.maxOutputTokens ? { max_tokens: input.maxOutputTokens } : {}),
    ...(openAiTools.length > 0 ? { tools: openAiTools, tool_choice: 'auto' } : {}),
    ...(input.jsonMode ? { response_format: { type: 'json_object' } } : {}),
  }

  const timeoutSignal = AbortSignal.timeout(input.timeoutMs)
  const combinedSignal = input.signal ? AbortSignal.any([input.signal, timeoutSignal]) : timeoutSignal

  const doRequest = async (payload: Record<string, unknown>) =>
    fetch(endpoint, {
      method: 'POST',
      headers: buildOpenAiHeaders(input.provider, input.apiKey),
      body: JSON.stringify(payload),
      signal: combinedSignal,
      redirect: 'error',
    })

  let res = await doRequest(body)
  let rawText = await res.text()
  // Only replay an explicitly rejected format, within the original deadline.
  if (input.jsonMode && (res.status === 400 || res.status === 422) && rejectsJsonFormat(rawText)) {
    const fallbackBody = { ...body }
    delete fallbackBody.response_format
    res = await doRequest(fallbackBody)
    rawText = await res.text()
  }

  if (!res.ok) {
    throw new Error(`${input.provider.name} API error (HTTP ${res.status}): ${redactText(rawText).slice(0, 400)}`)
  }

  let parsed: {
    choices?: Array<{
      message?: {
        content?: unknown
        tool_calls?: Array<{
          id?: string
          function?: { name?: string; arguments?: string }
        }>
      }
    }>
    usage?: { total_tokens?: number; prompt_tokens?: number; completion_tokens?: number }
  }
  try {
    parsed = JSON.parse(rawText) as typeof parsed
  } catch {
    throw new Error(`Invalid JSON response from ${input.provider.name}: ${redactText(rawText).slice(0, 240)}`)
  }

  const message = parsed.choices?.[0]?.message
  const text = extractOpenAiContentText(message?.content).trim()
  const rawCalls = Array.isArray(message?.tool_calls) ? message.tool_calls : []
  const toolCalls: NormalizedToolCall[] = rawCalls.map((tc, idx) => ({
    id: tc.id || `call_${Date.now().toString(36)}_${idx}`,
    name: tc.function?.name || 'unknown',
    args: typeof tc.function?.arguments === 'string' ? safeParseJsonObject(tc.function.arguments) : {},
  }))

  const breakdown = (parsed.usage?.prompt_tokens ?? 0) + (parsed.usage?.completion_tokens ?? 0)
  const usageTokens = parsed.usage?.total_tokens ?? (breakdown || Math.ceil(text.length / 4))
  return {
    text, toolCalls, usageTokens,
    promptTokens: parsed.usage?.prompt_tokens,
    completionTokens: parsed.usage?.completion_tokens,
  }
}

async function runAnthropicTurn(input: {
  provider: InferenceProviderRecord
  apiKey: string
  model: string
  systemInstruction: string
  messages: NormalizedChatMessage[]
  tools: NormalizedToolDef[]
  allowLoopback: boolean
  timeoutMs: number
  maxOutputTokens?: number | undefined
  signal?: AbortSignal
}): Promise<ChatTurnResult> {
  const baseUrl = await validateInferenceBaseUrl(input.provider.baseUrl, input.allowLoopback)
  const endpoint = baseUrl.endsWith('/v1') ? `${baseUrl}/messages` : `${baseUrl}/v1/messages`

  const anthropicMessages: Array<Record<string, unknown>> = []
  for (const msg of input.messages) {
    if (msg.role === 'user') {
      anthropicMessages.push({ role: 'user', content: msg.text ?? '' })
    } else if (msg.role === 'assistant') {
      const blocks: Array<Record<string, unknown>> = []
      if (msg.text) blocks.push({ type: 'text', text: msg.text })
      for (const tc of msg.toolCalls ?? []) {
        blocks.push({
          type: 'tool_use',
          id: tc.id,
          name: tc.name,
          input: tc.args,
        })
      }
      anthropicMessages.push({
        role: 'assistant',
        content: blocks.length > 0 ? blocks : [{ type: 'text', text: '' }],
      })
    } else if (msg.role === 'tool_results' && msg.toolResults?.length) {
      anthropicMessages.push({
        role: 'user',
        content: msg.toolResults.map((tr) => ({
          type: 'tool_result',
          tool_use_id: tr.callId,
          is_error: tr.isError,
          content: tr.resultText.slice(0, 12_000),
        })),
      })
    }
  }

  const anthropicTools = input.tools.map((t) => ({
    name: t.name,
    description: (t.description || t.name).slice(0, 1000),
    input_schema: normalizeOpenAiParameters(t.inputSchema),
  }))

  const timeoutSignal = AbortSignal.timeout(input.timeoutMs)
  const combinedSignal = input.signal ? AbortSignal.any([input.signal, timeoutSignal]) : timeoutSignal

  const res = await fetch(endpoint, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'x-api-key': input.apiKey,
      'anthropic-version': '2023-06-01',
      ...input.provider.extraHeaders,
    },
    body: JSON.stringify({
      model: input.model,
      max_tokens: input.maxOutputTokens ?? 4096,
      system: input.systemInstruction,
      messages: anthropicMessages,
      ...(anthropicTools.length > 0 ? { tools: anthropicTools } : {}),
    }),
    signal: combinedSignal,
    redirect: 'error',
  })

  const rawText = await res.text()
  if (!res.ok) {
    throw new Error(`${input.provider.name} API error (HTTP ${res.status}): ${redactText(rawText).slice(0, 400)}`)
  }

  const parsed = JSON.parse(rawText) as {
    content?: Array<{
      type?: string
      text?: string
      id?: string
      name?: string
      input?: Record<string, unknown>
    }>
    usage?: { input_tokens?: number; output_tokens?: number }
  }
  const blocks = Array.isArray(parsed.content) ? parsed.content : []
  const text = blocks
    .filter((b) => b.type === 'text' && typeof b.text === 'string')
    .map((b) => b.text!)
    .join('\n')
    .trim()
  const toolCalls: NormalizedToolCall[] = blocks
    .filter((b) => b.type === 'tool_use' && typeof b.name === 'string')
    .map((b, idx) => ({
      id: b.id || `toolu_${Date.now().toString(36)}_${idx}`,
      name: b.name!,
      args: b.input && typeof b.input === 'object' ? b.input : {},
    }))

  const usageTokens =
    (parsed.usage?.input_tokens ?? 0) + (parsed.usage?.output_tokens ?? 0) || Math.ceil(text.length / 4)
  return {
    text, toolCalls, usageTokens,
    promptTokens: parsed.usage?.input_tokens,
    completionTokens: parsed.usage?.output_tokens,
  }
}

export async function runInferenceChatTurn(input: {
  provider: InferenceProviderRecord
  apiKey: string
  model?: string | null
  systemInstruction: string
  messages: NormalizedChatMessage[]
  tools?: NormalizedToolDef[]
  allowLoopback?: boolean
  timeoutMs?: number
  maxOutputTokens?: number | undefined
  signal?: AbortSignal
  jsonMode?: boolean
}): Promise<ChatTurnResult> {
  const model = input.model?.trim() || input.provider.defaultModel
  const tools = input.tools ?? []
  const timeoutMs = input.timeoutMs ?? 90_000

  if (input.provider.apiFormat === 'gemini') {
    return runGeminiTurn({
      apiKey: input.apiKey,
      model,
      systemInstruction: input.systemInstruction,
      messages: input.messages,
      tools,
      timeoutMs,
      ...(input.maxOutputTokens ? { maxOutputTokens: input.maxOutputTokens } : {}),
      signal: input.signal,
    })
  }
  if (input.provider.apiFormat === 'anthropic') {
    return runAnthropicTurn({
      provider: input.provider,
      apiKey: input.apiKey,
      model,
      systemInstruction: input.systemInstruction,
      messages: input.messages,
      tools,
      allowLoopback: Boolean(input.allowLoopback),
      timeoutMs,
      ...(input.maxOutputTokens ? { maxOutputTokens: input.maxOutputTokens } : {}),
      signal: input.signal,
    })
  }
  return runOpenAiCompatibleTurn({
    provider: input.provider,
    apiKey: input.apiKey,
    model,
    systemInstruction: input.systemInstruction,
    messages: input.messages,
    tools,
    allowLoopback: Boolean(input.allowLoopback),
    timeoutMs,
    ...(input.maxOutputTokens ? { maxOutputTokens: input.maxOutputTokens } : {}),
    signal: input.signal,
    jsonMode: input.jsonMode,
  })
}

export async function generateStructuredJsonWithProvider<T>(input: {
  provider: InferenceProviderRecord
  apiKey: string
  model?: string | null
  systemInstruction: string
  prompt: string
  geminiResponseSchema?: Record<string, unknown>
  allowLoopback?: boolean
  timeoutMs?: number
  signal?: AbortSignal
}): Promise<T> {
  const model = input.model?.trim() || input.provider.defaultModel

  if (input.provider.apiFormat === 'gemini' && input.geminiResponseSchema) {
    const response = await generateGemini(input, {
      model,
      contents: input.prompt,
      config: {
        systemInstruction: input.systemInstruction,
        responseMimeType: 'application/json',
        responseSchema: input.geminiResponseSchema as never,
      },
    })
    return safeParseJsonObject(response.text ?? '{}') as T
  }

  const turn = await runInferenceChatTurn({
    provider: input.provider,
    apiKey: input.apiKey,
    model,
    systemInstruction: `${input.systemInstruction}\nReturn only a single valid JSON object with no text or markup around it.`,
    messages: [{ role: 'user', text: input.prompt }],
    allowLoopback: input.allowLoopback,
    timeoutMs: input.timeoutMs,
    signal: input.signal,
    jsonMode: true,
  })

  return safeParseJsonObject(turn.text) as T
}

async function discoverModels(
  provider: InferenceProviderRecord,
  apiKey: string,
  allowLoopback: boolean,
  timeoutMs: number,
): Promise<string[]> {
  const baseUrl = await validateInferenceBaseUrl(provider.baseUrl, allowLoopback)
  const res = await fetch(`${baseUrl}/models`, {
    method: 'GET',
    headers: buildOpenAiHeaders(provider, apiKey),
    signal: AbortSignal.timeout(timeoutMs),
    redirect: 'error',
  })
  if (!res.ok) {
    const raw = await res.text().catch(() => '')
    throw new Error(
      `Could not fetch the model list from ${provider.name} (HTTP ${res.status}): ${redactText(raw).slice(0, 240)}`,
    )
  }
  const parsed = (await res.json()) as { data?: Array<{ id?: string }> }
  return (Array.isArray(parsed.data) ? parsed.data : [])
    .map((m) => (typeof m?.id === 'string' ? m.id.trim() : ''))
    .filter(Boolean)
    .slice(0, 80)
}

export async function fetchProviderModels(
  store: InferenceProviderStore,
  providerId: string,
  timeoutMs = 20_000,
): Promise<{
  providerId: string
  models: string[]
  liveFetched: boolean
  note: string | null
}> {
  const provider = await store.get(providerId)
  if (!provider) {
    throw new Error(`No AI provider "${providerId}" found.`)
  }
  if (provider.apiFormat === 'gemini' || provider.apiFormat === 'anthropic') {
    return {
      providerId: provider.id,
      models: provider.models,
      liveFetched: false,
      note: 'Returned the built-in list of recommended models for this protocol.',
    }
  }

  const creds = await store.resolveCredentials(provider)
  if (!creds.apiKey) {
    return {
      providerId: provider.id,
      models: provider.models,
      liveFetched: false,
      note: 'No API key - the stored model list was returned.',
    }
  }

  const discovered = await discoverModels(provider, creds.apiKey, store.allowLoopback, timeoutMs)
  if (discovered.length > 0) {
    await store.update(provider.id, { models: discovered }, provider.updatedAt)
  }

  return {
    providerId: provider.id,
    models: discovered.length > 0 ? discovered : provider.models,
    liveFetched: true,
    note: `Fetched ${discovered.length} models from ${provider.name}.`,
  }
}

export async function testInferenceProvider(
  store: InferenceProviderStore,
  providerId: string,
  timeoutMs = 30_000,
): Promise<InferenceTestResult> {
  const started = Date.now()
  const provider = await store.get(providerId)
  if (!provider) {
    throw new Error(`No AI provider "${providerId}" found.`)
  }

  let usage: TokenBreakdown & { usageTokens: number } = { usageTokens: 0 }
  let discoveredModels: string[] | undefined
  let error: string | null = null
  let replyExcerpt: string | null = null
  try {
    const { apiKey, provider: active } = await store.resolveActiveProvider(provider.id)
    if (active.updatedAt !== provider.updatedAt) throw new Error('Provider changed before the test.')
    if (provider.apiFormat === 'openai-compatible') {
      try {
        // Save the list and test outcome in one conditional write, after the ping.
        const models = await discoverModels(provider, apiKey, store.allowLoopback, Math.min(timeoutMs, 10_000))
        if (models.length) discoveredModels = models
      } catch {
        // Some custom endpoints omit /models even when /chat/completions works.
      }
      if ((await store.get(provider.id))?.updatedAt !== provider.updatedAt) {
        throw new Error('Provider changed during discovery.')
      }
    }

    const turn = await runInferenceChatTurn({
      provider,
      apiKey,
      model: provider.defaultModel,
      systemInstruction: 'Reply concisely with OK.',
      messages: [{ role: 'user', text: 'Ping. Answer with the single word OK.' }],
      allowLoopback: store.allowLoopback,
      timeoutMs,
    })

    usage = { usageTokens: turn.usageTokens, promptTokens: turn.promptTokens, completionTokens: turn.completionTokens }
    if (!turn.text) throw new Error('Provider test returned no text.')

    replyExcerpt = redactText(turn.text).slice(0, 160)
  } catch (err) {
    error = redactText(err instanceof Error ? err.message : String(err)).slice(0, 400)
  }
  const saved = await store.recordTestOutcome(provider.id, {
    ok: error === null, error, discoveredModels,
  }, provider.updatedAt)
  if (!saved) error = 'Provider changed during the test. Refresh the provider and try again.'
  return {
    ok: error === null,
    providerId: provider.id,
    providerName: provider.name,
    model: provider.defaultModel,
    latencyMs: Date.now() - started,
    ...usage,
    replyExcerpt: saved ? replyExcerpt : null,
    discoveredModelsCount: saved ? discoveredModels?.length ?? null : null,
    error,
  }
}
