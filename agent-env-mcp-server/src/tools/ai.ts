/**
 * AI inference tools: which providers are configured, which models they offer,
 * and one call that asks any of them.
 */
import { z } from 'zod'
import type { McpServer } from '@modelcontextprotocol/server'
import type { Config } from '../config.js'
import type { SecretStore } from '../store/secrets.js'
import { OperationCancelled, reportProgress } from '../lib/request.js'
import { describeError, fail, okJson } from '../lib/result.js'
import {
  PROVIDER_IDS,
  chat,
  embed,
  embeddingModel,
  listModels,
  providerViews,
  providerLabel,
  providerDocs,
  type ChatMessage,
  type ProviderId,
} from '../ai/providers.js'

const providerEnum = z.enum(PROVIDER_IDS as [ProviderId, ...ProviderId[]])

const annotations = {
  readOnlyHint: false,
  destructiveHint: false,
  idempotentHint: false,
  openWorldHint: true,
} as const

function cancelledResult(provider: string | undefined, what: string) {
  return okJson({
    cancelled: true,
    provider: provider ?? null,
    hint: `The call to ${provider ? providerLabel(provider as ProviderId) : 'the AI provider'} was cancelled and the connection closed. ${what} A provider may still have generated (and billed) tokens for a request it had already received; nothing local was written.`,
  })
}

export function registerAiTools(server: McpServer, config: Config, secrets: SecretStore): void {
  server.registerTool(
    'ai_providers',
    {
      title: 'See which AI providers are ready',
      description: `One call that answers "which AI can I call from here, and with what key?" without sending anything to a provider.

Args:
  - base_url (string): optional root of an OpenAI-shaped API, shown for the "openai-compatible" entry (e.g. "https://openrouter.ai/api/v1").

Returns: JSON {default_provider, providers: [{provider, label, base_url, key_required, key_configured, key_source, key_variable, secret_name, docs}], hint, checked_at}. Key values are never included, only where a key comes from (an environment variable or secret_set) or that it is missing.

Providers: openai, anthropic, google (Gemini), ollama (local, no key), openai-compatible (any gateway that copies /chat/completions: OpenRouter, Groq, Together, vLLM, LM Studio, a proxy).`,
      inputSchema: {
        base_url: z.string().min(1).max(2_000).optional(),
      },
      annotations: { readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: false },
    },
    async ({ base_url }) => {
      try {
        const providers = (await providerViews(config, secrets, base_url)).map((provider) => ({
          provider: provider.provider,
          label: provider.label,
          base_url: provider.baseUrl,
          key_required: provider.keyRequired,
          key_configured: provider.keyConfigured,
          key_source: provider.keySource,
          key_variable: provider.keyVariable,
          secret_name: provider.secretName,
          docs: provider.docs,
          capabilities: provider.capabilities,
          embeddings_model: provider.embeddingsModel,
          embeddings_model_variable: provider.embeddingsModelVariable,
        }))
        const ready = providers.filter((provider) => !provider.key_required || provider.key_configured).map((provider) => provider.provider)
        return okJson({
          default_provider: config.aiDefaultProvider || null,
          providers,
          hint: ready.length > 0
            ? `Ready now: ${ready.join(', ')}. ai_models lists model ids; ai_chat sends a prompt.`
            : `No key is configured. Set AGENT_ENV_OPENAI_API_KEY (or ANTHROPIC/GOOGLE), store one with secret_set under "openai-api-key", or use "ollama" against a local server.`,
          checked_at: new Date().toISOString(),
        })
      } catch (error) {
        return fail(describeError(error))
      }
    },
  )

  server.registerTool(
    'ai_models',
    {
      title: 'List a provider\'s models',
      description: `Ask one provider which models it currently offers, so a model id is never guessed.

Args:
  - provider ("openai" | "anthropic" | "google" | "ollama" | "openai-compatible"): which API to ask.
  - base_url (string): optional root override, required for "openai-compatible" (e.g. "https://openrouter.ai/api/v1").
  - limit (number): how many ids to return, 1-200. Default 50.

Returns: JSON {provider, count, truncated, models: [{id, name}], docs}. Anthropic uses GET /v1/models, Gemini filters to models that support generateContent, Ollama reads /api/tags, OpenAI-compatible uses GET /models.

Errors: a missing key (names where to put it); the provider's own status and message; a base URL that is not http(s).`,
      inputSchema: {
        provider: providerEnum,
        base_url: z.string().min(1).max(2_000).optional(),
        limit: z.number().int().min(1).max(200).default(50),
      },
      annotations: { readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: true },
    },
    async ({ provider, base_url, limit }) => {
      try {
        const models = await listModels(provider, config, secrets, base_url)
        return okJson({
          provider,
          count: models.length,
          truncated: models.length > limit,
          models: models.slice(0, limit),
          docs: providerDocs(provider),
        })
      } catch (error) {
        if (error instanceof OperationCancelled) return cancelledResult(provider, 'The model list may be incomplete.')
        return fail(describeError(error))
      }
    },
  )

  server.registerTool(
    'ai_chat',
    {
      title: 'Ask any AI model',
      description: `Send one prompt (or a short conversation) to OpenAI, Anthropic, Google Gemini, a local Ollama, or any OpenAI-compatible gateway, and get the reply with its token usage.

Args:
  - provider ("openai" | "anthropic" | "google" | "ollama" | "openai-compatible"): optional when AGENT_ENV_AI_PROVIDER is set.
  - model (string): the model id, e.g. from ai_models. Required; no model name is assumed.
  - prompt (string): a single user message. Use one of prompt or messages.
  - messages (array of {role: "system" | "user" | "assistant", content}): a conversation, oldest first. A system message here is sent as the provider's system prompt.
  - system (string): optional system prompt, added before the conversation.
  - temperature (number 0-2): optional sampling temperature.
  - max_tokens (number): optional ceiling on the reply; defaults to AGENT_ENV_AI_MAX_TOKENS (${config.aiMaxTokens}).
  - base_url (string): optional root override; required for "openai-compatible" (e.g. "https://openrouter.ai/api/v1").

Returns: JSON {provider, model, text, finish_reason, usage: {input, output, total}, latency_ms, chars}. Text is the reply as the provider returned it; an empty text is reported as such, not hidden.

Keys come from AGENT_ENV_<PROVIDER>_API_KEY or the encrypted store ("openai-api-key", "anthropic-api-key", "google-api-key"); ai_providers says which is configured. The request is cancelled with the call and returns {cancelled: true}.

Errors: no key; unknown model or base URL (404); authentication (401/403); rate limit or quota (429); timeout; the provider's own message is included.`,
      inputSchema: {
        provider: providerEnum.optional(),
        model: z.string().min(1).max(200),
        prompt: z.string().min(1).max(200_000).optional(),
        messages: z
          .array(
            z.object({
              role: z.enum(['system', 'user', 'assistant']),
              content: z.string().min(1).max(200_000),
            }),
          )
          .min(1)
          .max(200)
          .optional(),
        system: z.string().max(50_000).optional(),
        temperature: z.number().min(0).max(2).optional(),
        max_tokens: z.number().int().min(1).max(100_000).optional(),
        base_url: z.string().min(1).max(2_000).optional(),
        stream: z.boolean().default(false),
      },
      annotations,
    },
    async ({ provider, model, prompt, messages, system, temperature, max_tokens, base_url, stream }) => {
      const chosen = provider ?? (PROVIDER_IDS.includes(config.aiDefaultProvider as ProviderId) ? (config.aiDefaultProvider as ProviderId) : undefined)
      if (!chosen) {
        return fail('Name a provider (openai, anthropic, google, ollama, openai-compatible), or set AGENT_ENV_AI_PROVIDER to a default. ai_providers shows which are configured.')
      }
      if (!prompt && !messages) {
        return fail('Pass prompt (one user message) or messages (a conversation).')
      }
      const conversation: ChatMessage[] = []
      if (system) conversation.push({ role: 'system', content: system })
      if (prompt) conversation.push({ role: 'user', content: prompt })
      if (messages) conversation.push(...messages)
      try {
        const result = await chat(
          {
            provider: chosen,
            model,
            messages: conversation,
            temperature,
            maxTokens: max_tokens ?? config.aiMaxTokens,
            baseUrl: base_url,
            stream,
            // Each reply delta goes out as progress, with the chunk number as
            // progress. The prompt, the request body and the key never do.
            onDelta: stream ? ({ delta, chunks }) => reportProgress(chunks, undefined, delta) : undefined,
          },
          config,
          secrets,
        )
        return okJson({
          provider: result.provider,
          model: result.model,
          text: result.text,
          finish_reason: result.finishReason,
          usage: result.usage,
          latency_ms: result.latencyMs,
          chars: result.text.length,
          streamed: result.streamed,
          complete: result.complete,
          chunks: result.chunks,
          hint:
            result.text.length === 0
              ? 'The provider returned no text; check finish_reason (a safety stop or a token ceiling can do that).'
              : !result.complete
                ? 'The stream ended before its terminator (no [DONE]/message_stop/done), so the text above may be cut off; retry or call without stream.'
                : undefined,
        })
      } catch (error) {
        if (error instanceof OperationCancelled) return cancelledResult(chosen, 'Tokens may already have been counted by the provider.')
        return fail(describeError(error))
      }
    },
  )

  server.registerTool(
    'ai_embeddings',
    {
      title: 'Embed texts',
      description: `Turn a list of texts into vectors with the provider that really offers embeddings: OpenAI and OpenAI-compatible (/embeddings), Gemini (:batchEmbedContents) and Ollama (/api/embed). Anthropic has no embeddings endpoint and this tool refuses it explicitly instead of falling back to another model.

Args:
  - provider ("openai" | "anthropic" | "google" | "ollama" | "openai-compatible"): which API to ask.
  - texts (string[]): 1-128 texts to embed.
  - model (string): the embeddings model id. Optional only when ${config ? 'the provider-specific environment variable (e.g. AGENT_ENV_OPENAI_EMBEDDINGS_MODEL) or AGENT_ENV_AI_EMBEDDINGS_MODEL' : 'an environment variable'} names one; no default is guessed because vectors from different models are not comparable.
  - base_url (string): root override; required for "openai-compatible".
  - full (boolean, default false): return every value of every vector.
  - preview (number 1-64, default 8): when full is false, how many values per vector to include.

Returns: JSON {provider, model, count, dimensions, vectors, preview, truncated, values_total, usage: {input, total}, latency_ms, hint?}. By default each vector is cut to its first preview values and truncated is true, so a 1536-dimension batch does not flood the transcript; set full=true when the vectors themselves are needed.

Errors: provider anthropic (no embeddings API, no request sent); no model (names the variable to set); no key; Gemini batch errors; a provider that returns a different number of vectors or mixed dimensions (refused rather than silently mixed).`,
      inputSchema: {
        provider: providerEnum,
        texts: z.array(z.string().min(1).max(200_000)).min(1).max(128),
        model: z.string().min(1).max(200).optional(),
        base_url: z.string().min(1).max(2_000).optional(),
        full: z.boolean().default(false),
        preview: z.number().int().min(1).max(64).default(8),
      },
      annotations,
    },
    async ({ provider, texts, model, base_url, full, preview }) => {
      const chosenModel = model ?? embeddingModel(provider, config)
      try {
        const result = await embed({ provider, texts, model: chosenModel, baseUrl: base_url }, config, secrets)
        const shown = full ? result.dimensions : Math.min(preview, result.dimensions)
        return okJson({
          provider: result.provider,
          model: result.model,
          count: result.vectors.length,
          dimensions: result.dimensions,
          vectors: result.vectors.map((vector) => vector.slice(0, shown)),
          preview: shown,
          truncated: shown < result.dimensions,
          values_total: result.vectors.length * result.dimensions,
          usage: result.usage,
          latency_ms: result.latencyMs,
          hint:
            shown < result.dimensions
              ? `Each vector is cut to ${shown} of ${result.dimensions} values. Set full=true for complete vectors (${result.vectors.length * result.dimensions} numbers).`
              : undefined,
        })
      } catch (error) {
        if (error instanceof OperationCancelled) return cancelledResult(provider, 'Embeddings may already have been computed and billed.')
        return fail(describeError(error))
      }
    },
  )
}
