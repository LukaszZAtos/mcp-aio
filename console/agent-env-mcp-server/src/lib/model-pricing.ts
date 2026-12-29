export interface ModelPricingSpec {
  model: string
  label: string
  providerFamily: string
  inputUsdPer1M: number
  outputUsdPer1M: number
}

export const MODEL_PRICING_CATALOG: ModelPricingSpec[] = [
  {
    model: 'gemini-3.1-flash-lite',
    label: 'Gemini 3.1 Flash Lite',
    providerFamily: 'gemini',
    inputUsdPer1M: 0.075,
    outputUsdPer1M: 0.3,
  },
  {
    model: 'gemini-4-hydrogen',
    label: 'Gemini 4 Hydrogen (Flash)',
    providerFamily: 'gemini',
    inputUsdPer1M: 0.15,
    outputUsdPer1M: 0.6,
  },
  {
    model: 'gemini-4-neon',
    label: 'Gemini 4 Neon (Pro)',
    providerFamily: 'gemini',
    inputUsdPer1M: 1.25,
    outputUsdPer1M: 5.0,
  },
  {
    model: 'gemini-4-carbon',
    label: 'Gemini 4 Carbon (Deep Reasoning)',
    providerFamily: 'gemini',
    inputUsdPer1M: 2.5,
    outputUsdPer1M: 10.0,
  },
  {
    model: 'gpt-4.1',
    label: 'OpenAI GPT-4.1',
    providerFamily: 'openai',
    inputUsdPer1M: 2.0,
    outputUsdPer1M: 8.0,
  },
  {
    model: 'gpt-4.1-mini',
    label: 'OpenAI GPT-4.1 Mini',
    providerFamily: 'openai',
    inputUsdPer1M: 0.4,
    outputUsdPer1M: 1.6,
  },
  {
    model: 'anthropic/claude-sonnet-4',
    label: 'Claude Sonnet 4',
    providerFamily: 'anthropic',
    inputUsdPer1M: 3.0,
    outputUsdPer1M: 15.0,
  },
  {
    model: 'Hermes-4-70B',
    label: 'Nous Hermes 4 70B',
    providerFamily: 'nous',
    inputUsdPer1M: 0.4,
    outputUsdPer1M: 0.8,
  },
  {
    model: 'mistral-large-latest',
    label: 'Mistral Large',
    providerFamily: 'mistral',
    inputUsdPer1M: 2.0,
    outputUsdPer1M: 6.0,
  },
]

export function resolveModelPricing(modelId?: string | null): ModelPricingSpec {
  const clean = (modelId ?? '').trim().toLowerCase()
  if (!clean) return MODEL_PRICING_CATALOG[1]!
  const exact = MODEL_PRICING_CATALOG.find((m) => m.model.toLowerCase() === clean)
  if (exact) return exact
  if (clean.includes('flash-lite') || clean.includes('mini') || clean.includes('small'))
    return MODEL_PRICING_CATALOG[0]!
  if (clean.includes('hydrogen') || clean.includes('flash')) return MODEL_PRICING_CATALOG[1]!
  if (clean.includes('carbon') || clean.includes('opus')) return MODEL_PRICING_CATALOG[3]!
  if (clean.includes('claude') || clean.includes('sonnet')) return MODEL_PRICING_CATALOG[6]!
  if (clean.includes('hermes') || clean.includes('llama') || clean.includes('deepseek'))
    return MODEL_PRICING_CATALOG[7]!
  if (clean.includes('mistral') || clean.includes('codestral')) return MODEL_PRICING_CATALOG[8]!
  if (clean.includes('gpt')) return MODEL_PRICING_CATALOG[4]!
  return MODEL_PRICING_CATALOG[2]!
}

