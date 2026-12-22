import type { Config } from '../config.js'
import type { InferenceProviderStore } from '../store/inference.js'
import { runInferenceChatTurn } from './router.js'

/**
 * The single server-side path used by `ai_complete` and `eval_judge`.
 *
 * The API key is resolved by the existing `InferenceProviderStore` from the
 * secret store or the configured provider environment; this helper never reads
 * a key from a tool argument, a file or the environment itself.
 */
export interface ConfiguredCompletionInput {
  inference: InferenceProviderStore
  config: Config
  prompt: string
  system?: string | undefined
  providerId?: string | undefined
  model?: string | undefined
  maxOutputTokens?: number | undefined
  jsonMode?: boolean | undefined
}

export interface ConfiguredCompletionResult {
  providerId: string
  providerName: string
  model: string
  durationMs: number
  usageTokens: number
  promptTokens: number | undefined
  completionTokens: number | undefined
  text: string
}

export async function completeWithConfiguredProvider(
  input: ConfiguredCompletionInput,
): Promise<ConfiguredCompletionResult> {
  const started = Date.now()
  const resolved = await input.inference.resolveActiveProvider(input.providerId)
  const model = input.model?.trim() || resolved.provider.defaultModel
  const turn = await runInferenceChatTurn({
    provider: resolved.provider,
    apiKey: resolved.apiKey,
    model,
    systemInstruction: input.system?.trim() || 'You are a concise, accurate engineering assistant.',
    messages: [{ role: 'user', text: input.prompt }],
    allowLoopback: input.inference.allowLoopback,
    timeoutMs: input.config.inferenceTimeoutMs,
    ...(input.maxOutputTokens ? { maxOutputTokens: input.maxOutputTokens } : {}),
    ...(input.jsonMode ? { jsonMode: true } : {}),
  })
  return {
    providerId: resolved.provider.id,
    providerName: resolved.provider.name,
    model,
    durationMs: Date.now() - started,
    usageTokens: turn.usageTokens,
    promptTokens: turn.promptTokens,
    completionTokens: turn.completionTokens,
    text: turn.text,
  }
}
