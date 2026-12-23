import { type Content, type FunctionDeclaration, GoogleGenAI, Type } from '@google/genai'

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

export interface ChatTurnResult {
  text: string
  toolCalls: NormalizedToolCall[]
  usageTokens: number
  geminiRawContent?: Content
}

export interface InferenceTestResult {
  ok: boolean
  providerId: string
  providerName: string
  model: string
  latencyMs: number
  replyExcerpt: string | null
  discoveredModelsCount: number | null
  error: string | null
}

function mapJsonSchemaToGeminiSchema(rawSchema: unknown): Record<string, unknown> {
  if (!rawSchema || typeof rawSchema !== 'object') {
    return { type: Type.OBJECT, properties: { _noop: { type: Type.STRING, description: 'Optional note' } } }
  }
  const s = rawSchema as Record<string, unknown>
  const rawType = typeof s.type === 'string' ? s.type : 'object'

  if (rawType === 'string') {
    const out: Record<string, unknown> = { type: Type.STRING }
    if (typeof s.description === 'string') out.description = s.description
    if (Array.isArray(s.enum)) out.enum = s.enum.filter((v): v is string => typeof v === 'string')
    return out
  }
  if (rawType === 'number') {
    const out: Record<string, unknown> = { type: Type.NUMBER }
    if (typeof s.description === 'string') out.description = s.description
    return out
  }
  if (rawType === 'integer') {
    const out: Record<string, unknown> = { type: Type.INTEGER }
    if (typeof s.description === 'string') out.description = s.description
    return out
  }
  if (rawType === 'boolean') {
    const out: Record<string, unknown> = { type: Type.BOOLEAN }
    if (typeof s.description === 'string') out.description = s.description
    return out
  }
  if (rawType === 'array') {
    return {
      type: Type.ARRAY,
      ...(typeof s.description === 'string' ? { description: s.description } : {}),
      items: s.items ? mapJsonSchemaToGeminiSchema(s.items) : { type: Type.STRING },
    }
  }

  const rawProps = (s.properties && typeof s.properties === 'object' ? s.properties : {}) as Record<string, unknown>
  const properties: Record<string, unknown> = {}
  for (const [key, propVal] of Object.entries(rawProps)) {
    properties[key] = mapJsonSchemaToGeminiSchema(propVal)
  }
  if (Object.keys(properties).length === 0) {
    properties._context = { type: Type.STRING, description: 'Optional call note (leave omitted if unused).' }
  }
  const required = Array.isArray(s.required)
    ? s.required.filter((k): k is string => typeof k === 'string' && k in properties)
    : []

  return {
    type: Type.OBJECT,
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

function createGeminiClient(apiKey: string): GoogleGenAI {
  return new GoogleGenAI({
    apiKey,
    httpOptions: {
      headers: {
        'User-Agent': 'aistudio-build',
      },
    },
  })
}

function parseObject(raw: unknown): Record<string, unknown> {
  let value = raw
  if (typeof raw === 'string') {
    try {
      value = JSON.parse(raw)
    } catch {
      throw new Error('Dostawca AI zwrócił nieprawidłowy JSON.')
    }
  }
  if (!value || typeof value !== 'object' || Array.isArray(value)) {
    throw new Error('Oczekiwano obiektu JSON od dostawcy AI.')
  }
  return value as Record<string, unknown>
}

function parseStructuredResponse(text: string): Record<string, unknown> {
  const fenced = /^```(?:json)?\s*([\s\S]*?)```$/i.exec(text.trim())
  return parseObject(fenced?.[1] ?? text)
}

function inferenceSignal(timeoutMs = 90_000, signal?: AbortSignal): AbortSignal {
  signal?.throwIfAborted()
  const timeout = AbortSignal.timeout(timeoutMs)
  return signal ? AbortSignal.any([signal, timeout]) : timeout
}

function validateTurn(turn: ChatTurnResult): ChatTurnResult {
  if (!turn.text && !turn.toolCalls.length) throw new Error('Dostawca AI zwrócił pustą odpowiedź.')
  if (turn.toolCalls.some(call => typeof call.name !== 'string' || !call.name.trim())) {
    throw new Error('Brak nazwy narzędzia w odpowiedzi dostawcy AI.')
  }
  if (!Number.isSafeInteger(turn.usageTokens) || turn.usageTokens <= 0) {
    turn.usageTokens = Math.max(1, Math.ceil((turn.text.length + JSON.stringify(turn.toolCalls).length) / 4))
  }
  return turn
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
  signal: AbortSignal
}): Promise<ChatTurnResult> {
  const ai = createGeminiClient(input.apiKey)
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

  const response = await ai.models.generateContent({
    model: input.model,
    contents,
    config: {
      abortSignal: input.signal,
      systemInstruction: input.systemInstruction,
      ...(functionDeclarations.length > 0 ? { tools: [{ functionDeclarations }] } : {}),
    },
  })

  const calls: NormalizedToolCall[] = (response.functionCalls ?? []).map((c, idx) => {
    const rawArgs = { ...parseObject(c.args === undefined ? {} : c.args) }
    delete rawArgs._context
    return {
      id: c.id ?? `call_${Date.now().toString(36)}_${idx}`,
      name: c.name ?? '',
      args: rawArgs,
    }
  })

  const text = (response.text ?? '').trim()
  const usageTokens = response.usageMetadata?.totalTokenCount ?? Math.ceil(text.length / 4)
  return {
    text,
    toolCalls: calls,
    usageTokens,
    geminiRawContent: response.candidates?.[0]?.content,
  }
}

async function runOpenAiCompatibleTurn(input: {
  provider: InferenceProviderRecord
  apiKey: string
  model: string
  systemInstruction: string
  messages: NormalizedChatMessage[]
  tools: NormalizedToolDef[]
  allowLoopback: boolean
  signal: AbortSignal
  jsonMode?: boolean
}): Promise<ChatTurnResult> {
  const baseUrl = await validateInferenceBaseUrl(input.provider.baseUrl, input.allowLoopback)
  const endpoint = `${baseUrl}/chat/completions`

  const openAiMessages: Array<Record<string, unknown>> = [
    { role: 'system', content: input.systemInstruction },
  ]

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
    ...(openAiTools.length > 0 ? { tools: openAiTools, tool_choice: 'auto' } : {}),
    ...(input.jsonMode ? { response_format: { type: 'json_object' } } : {}),
  }


  const doRequest = async (payload: Record<string, unknown>) =>
    fetch(endpoint, {
      method: 'POST',
      headers: buildOpenAiHeaders(input.provider, input.apiKey),
      body: JSON.stringify(payload),
      signal: input.signal,
    })

  let res = await doRequest(body)
  // Some OpenAI-compatible routers/models don't support response_format: json_object -> retry once without it
  if (!res.ok && input.jsonMode && (res.status === 400 || res.status === 422)) {
    await res.body?.cancel()
    const fallbackBody = { ...body }
    delete fallbackBody.response_format
    res = await doRequest(fallbackBody)
  }

  const rawText = await res.text()
  if (!res.ok) {
    throw new Error(
      `Błąd API ${input.provider.name} (HTTP ${res.status}): ${redactText(rawText).slice(0, 400)}`,
    )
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
    usage?: { total_tokens?: number }
  }
  try {
    parsed = JSON.parse(rawText) as typeof parsed
  } catch {
    throw new Error(`Nieprawidłowa odpowiedź JSON z ${input.provider.name}: ${redactText(rawText).slice(0, 240)}`)
  }

  const message = parsed?.choices?.[0]?.message
  if (!message) throw new Error('Brak wiadomości w odpowiedzi dostawcy AI.')
  const text = extractOpenAiContentText(message?.content).trim()
  const rawCalls = Array.isArray(message?.tool_calls) ? message.tool_calls : []
  const toolCalls: NormalizedToolCall[] = rawCalls.map((tc, idx) => ({
    id: tc.id || `call_${Date.now().toString(36)}_${idx}`,
    name: tc.function?.name ?? '',
    args: parseObject(tc.function?.arguments === undefined ? {} : tc.function.arguments),
  }))

  const usageTokens = parsed.usage?.total_tokens ?? Math.max(1, Math.ceil(text.length / 4))
  return { text, toolCalls, usageTokens }
}

async function runAnthropicTurn(input: {
  provider: InferenceProviderRecord
  apiKey: string
  model: string
  systemInstruction: string
  messages: NormalizedChatMessage[]
  tools: NormalizedToolDef[]
  allowLoopback: boolean
  signal: AbortSignal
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
        blocks.push({ type: 'tool_use', id: tc.id, name: tc.name, input: tc.args })
      }
      anthropicMessages.push({ role: 'assistant', content: blocks.length > 0 ? blocks : [{ type: 'text', text: '' }] })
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
      max_tokens: 4096,
      system: input.systemInstruction,
      messages: anthropicMessages,
      ...(anthropicTools.length > 0 ? { tools: anthropicTools } : {}),
    }),
    signal: input.signal,
  })

  const rawText = await res.text()
  if (!res.ok) {
    throw new Error(
      `Błąd API ${input.provider.name} (HTTP ${res.status}): ${redactText(rawText).slice(0, 400)}`,
    )
  }

  const parsed = parseObject(rawText) as {
    content?: Array<{ type?: string; text?: string; id?: string; name?: string; input?: Record<string, unknown> }>
    usage?: { input_tokens?: number; output_tokens?: number }
  }
  const blocks = Array.isArray(parsed.content) ? parsed.content : []
  const text = blocks
    .filter((b) => b.type === 'text' && typeof b.text === 'string')
    .map((b) => b.text!)
    .join('\n')
    .trim()
  const toolCalls: NormalizedToolCall[] = blocks
    .filter((b) => b.type === 'tool_use')
    .map((b, idx) => ({
      id: b.id || `toolu_${Date.now().toString(36)}_${idx}`,
      name: b.name!,
      args: parseObject(b.input === undefined ? {} : b.input),
    }))

  const usageTokens =
    (parsed.usage?.input_tokens ?? 0) + (parsed.usage?.output_tokens ?? 0) || Math.max(1, Math.ceil(text.length / 4))
  return { text, toolCalls, usageTokens }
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
  signal?: AbortSignal
  jsonMode?: boolean
}): Promise<ChatTurnResult> {
  const model = input.model?.trim() || input.provider.defaultModel
  const tools = input.tools ?? []
  const signal = inferenceSignal(input.timeoutMs, input.signal)
  const common = {
    apiKey: input.apiKey,
    model,
    systemInstruction: input.systemInstruction,
    messages: input.messages,
    tools,
    signal,
  }
  if (input.provider.apiFormat === 'gemini') {
    return validateTurn(await runGeminiTurn(common))
  }
  const request = { ...common, provider: input.provider, allowLoopback: Boolean(input.allowLoopback) }
  if (input.provider.apiFormat === 'anthropic') {
    return validateTurn(await runAnthropicTurn(request))
  }
  return validateTurn(await runOpenAiCompatibleTurn({ ...request, jsonMode: input.jsonMode }))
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
    const ai = createGeminiClient(input.apiKey)
    const response = await ai.models.generateContent({
      model,
      contents: input.prompt,
      config: {
        systemInstruction: input.systemInstruction,
        abortSignal: inferenceSignal(input.timeoutMs, input.signal),
        responseMimeType: 'application/json',
        responseSchema: input.geminiResponseSchema as never,
      },
    })
    return parseStructuredResponse(response.text ?? '') as T
  }

  const turn = await runInferenceChatTurn({
    provider: input.provider,
    apiKey: input.apiKey,
    model,
    systemInstruction: `${input.systemInstruction}\nZwróć wyłącznie poprawny, pojedynczy obiekt JSON bez żadnego tekstu ani znaczników wokół niego.`,
    messages: [{ role: 'user', text: input.prompt }],
    allowLoopback: input.allowLoopback,
    timeoutMs: input.timeoutMs,
    signal: input.signal,
    jsonMode: true,
  })

  return parseStructuredResponse(turn.text) as T
}

export async function fetchProviderModels(
  store: InferenceProviderStore,
  providerId: string,
  timeoutMs = 20_000,
): Promise<{ providerId: string; models: string[]; liveFetched: boolean; note: string | null }> {
  const provider = await store.get(providerId)
  if (!provider) {
    throw new Error(`Nie znaleziono dostawcy AI "${providerId}".`)
  }
  if (provider.apiFormat === 'gemini' || provider.apiFormat === 'anthropic') {
    return {
      providerId: provider.id,
      models: provider.models,
      liveFetched: false,
      note: 'Zwrócono wbudowaną listę rekomendowanych modeli dla tego protokołu.',
    }
  }

  const creds = await store.resolveCredentials(provider)
  if (!creds.apiKey) {
    return {
      providerId: provider.id,
      models: provider.models,
      liveFetched: false,
      note: 'Brak klucza API — zwrócono zapisaną listę modeli.',
    }
  }

  const baseUrl = await validateInferenceBaseUrl(provider.baseUrl, store.allowLoopback)
  const res = await fetch(`${baseUrl}/models`, {
    method: 'GET',
    headers: buildOpenAiHeaders(provider, creds.apiKey),
    signal: AbortSignal.timeout(timeoutMs),
  })
  if (!res.ok) {
    const raw = await res.text().catch(() => '')
    throw new Error(`Nie udało się pobrać listy modeli z ${provider.name} (HTTP ${res.status}): ${redactText(raw).slice(0, 240)}`)
  }
  const parsed = (await res.json()) as { data?: Array<{ id?: string }> }
  const discovered = (Array.isArray(parsed.data) ? parsed.data : [])
    .map((m) => (typeof m?.id === 'string' ? m.id.trim() : ''))
    .filter(Boolean)
    .slice(0, 80)

  if (discovered.length > 0) {
    await store.update(provider.id, { models: discovered })
  }

  return {
    providerId: provider.id,
    models: discovered.length > 0 ? discovered : provider.models,
    liveFetched: true,
    note: `Pobrano ${discovered.length} modeli z ${provider.name}.`,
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
    throw new Error(`Nie znaleziono dostawcy AI "${providerId}".`)
  }

  try {
    const { apiKey } = await store.resolveActiveProvider(provider.id)
    let discoveredModels: string[] | undefined

    if (provider.apiFormat === 'openai-compatible') {
      try {
        const fetched = await fetchProviderModels(store, provider.id, Math.min(timeoutMs, 10_000))
        if (fetched.liveFetched && fetched.models.length > 0) {
          discoveredModels = fetched.models
        }
      } catch {
        // Some custom endpoints omit /models even when /chat/completions works
      }
    }

    const turn = await runInferenceChatTurn({
      provider,
      apiKey,
      model: provider.defaultModel,
      systemInstruction: 'Reply concisely with OK.',
      messages: [{ role: 'user', text: 'Ping. Odpowiedz krótko słowem OK.' }],
      allowLoopback: store.allowLoopback,
      timeoutMs,
    })

    await store.recordTestOutcome(provider.id, {
      ok: true,
      error: null,
      discoveredModels,
    })

    return {
      ok: true,
      providerId: provider.id,
      providerName: provider.name,
      model: provider.defaultModel,
      latencyMs: Date.now() - started,
      replyExcerpt: redactText(turn.text).slice(0, 160),
      discoveredModelsCount: discoveredModels?.length ?? null,
      error: null,
    }
  } catch (err) {
    const message = redactText(err instanceof Error ? err.message : String(err)).slice(0, 400)
    await store.recordTestOutcome(provider.id, {
      ok: false,
      error: message,
    })
    return {
      ok: false,
      providerId: provider.id,
      providerName: provider.name,
      model: provider.defaultModel,
      latencyMs: Date.now() - started,
      replyExcerpt: null,
      discoveredModelsCount: null,
      error: message,
    }
  }
}
