import type { McpServer, ServerContext } from '@modelcontextprotocol/server'
import { z } from 'zod'

import { fetchProviderModels, runInferenceChatTurn, testInferenceProvider } from '../ai/router.js'
import type { Config } from '../config.js'
import { samplingFallback } from '../lib/client-sampling.js'
import { redactText } from '../lib/redact.js'
import { describeError, fail, okJson } from '../lib/result.js'
import type { InferenceProviderStore } from '../store/inference.js'

export function registerInferenceTools(
  server: McpServer,
  inference: InferenceProviderStore,
  config: Config,
): void {
  server.registerTool(
    'ai_provider_list',
    {
      title: 'List configured AI inference providers',
      description:
        'Return all configured AI inference providers (Gemini, OpenRouter, Nous Research, UnoRouter, Mistral, OpenAI, Anthropic, custom endpoints), default provider, and credential readiness (never exposes API keys).',
      inputSchema: z.object({}),
      annotations: { readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: false },
    },
    async () => {
      try {
        const state = await inference.list()
        return okJson({
          defaultProviderId: state.defaultProviderId,
          anyConfigured: state.anyConfigured,
          providers: state.providers.map((p) => ({
            id: p.id,
            name: p.name,
            apiFormat: p.apiFormat,
            baseUrl: p.baseUrl,
            defaultModel: p.defaultModel,
            models: p.models.slice(0, 20),
            enabled: p.enabled,
            configured: p.configured,
            credentialSource: p.credentialSource,
            isDefault: p.isDefault,
            lastTestOk: p.lastTestOk,
          })),
        })
      } catch (error) {
        return fail(describeError(error))
      }
    },
  )

  server.registerTool(
    'ai_provider_models',
    {
      title: 'Fetch available models for an AI inference provider',
      description: 'Query live /models endpoint (for OpenAI-compatible APIs like OpenRouter, Nous, UnoRouter, Mistral) or return configured models for a provider.',
      inputSchema: z.object({
        providerId: z.string().min(1).max(80).describe('Provider ID from ai_provider_list (e.g. gemini, ai_openrouter_...)'),
      }),
      annotations: { readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: true },
    },
    async (args) => {
      try {
        const res = await fetchProviderModels(inference, args.providerId, Math.min(config.inferenceTimeoutMs, 20_000))
        return okJson(res)
      } catch (error) {
        return fail(describeError(error))
      }
    },
  )

  server.registerTool(
    'ai_provider_test',
    {
      title: 'Test connectivity to an AI inference provider',
      description: 'Send a short server-side ping request to verify API key, endpoint URL, and model availability.',
      inputSchema: z.object({
        providerId: z.string().min(1).max(80).describe('Provider ID to test'),
      }),
      annotations: { readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: true },
    },
    async (args) => {
      try {
        const res = await testInferenceProvider(inference, args.providerId, Math.min(config.inferenceTimeoutMs, 30_000))
        return okJson(res)
      } catch (error) {
        return fail(describeError(error))
      }
    },
  )

  server.registerTool(
    'ai_complete',
    {
      title: 'Run a prompt completion on a configured AI inference provider',
      description:
        'Delegate a prompt to any configured AI inference provider (Gemini, Nous, OpenRouter, UnoRouter, Mistral, Anthropic, OpenAI, or custom OpenAI-compatible API). API keys are injected strictly server-side.',
      inputSchema: z.object({
        prompt: z.string().min(1).max(24_000).describe('User prompt to send to the selected model'),
        system: z.string().max(4000).optional().describe('Optional system instruction'),
        providerId: z.string().max(80).optional().describe('Optional provider ID (defaults to active default provider)'),
        model: z.string().max(160).optional().describe('Optional model override (e.g. Hermes-4-70B, mistral-large-latest, anthropic/claude-sonnet-4)'),
      }),
      annotations: { readOnlyHint: true, destructiveHint: false, idempotentHint: false, openWorldHint: true },
    },
    async (args, ctx?: ServerContext) => {
      const started = Date.now()
      try {
        const resolved = await inference.resolveActiveProvider(args.providerId)
        const chosenModel = args.model?.trim() || resolved.provider.defaultModel
        const turn = await runInferenceChatTurn({
          provider: resolved.provider,
          apiKey: resolved.apiKey,
          model: chosenModel,
          systemInstruction: args.system?.trim() || 'You are a concise, accurate engineering assistant.',
          messages: [{ role: 'user', text: args.prompt }],
          allowLoopback: inference.allowLoopback,
          timeoutMs: config.inferenceTimeoutMs,
        })
        return okJson({
          providerId: resolved.provider.id,
          providerName: resolved.provider.name,
          model: chosenModel,
          durationMs: Date.now() - started,
          usageTokens: turn.usageTokens,
          text: redactText(turn.text),
        })
      } catch (error) {
        if (config.samplingEnabled && !args.providerId) {
          const sampled = await samplingFallback({
            server: server as unknown as Parameters<typeof samplingFallback>[0]['server'],
            ctx,
            prompt: args.prompt,
            system: args.system,
            startedAt: started,
          })
          if (sampled) return sampled
        }
        return fail(describeError(error))
      }
    },
  )
}
