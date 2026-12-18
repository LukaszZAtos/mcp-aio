import { useCallback, useEffect, useRef, useState } from 'react'

import { apiRequest } from './api'
import { __t } from './i18n'
import type { InferenceProviderView, InferenceProvidersResponse } from '../types'

/**
 * Built-in model list. It is only shown when no AI provider is configured, and
 * the views label it as a fallback so it is never mistaken for live data.
 */
export const FALLBACK_INFERENCE_MODELS = [
  'gemini-2.5-flash',
  'gemini-2.5-pro',
  'gemini-2.5-flash-lite',
  'claude-3-7-sonnet',
  'gpt-4o',
  'hermes-3-llama-3.1-70b',
] as const

function uniqueModels(values: unknown): string[] {
  if (!Array.isArray(values)) return []
  const seen = new Set<string>()
  const out: string[] = []
  for (const value of values) {
    if (typeof value !== 'string') continue
    const trimmed = value.trim()
    if (!trimmed || seen.has(trimmed)) continue
    seen.add(trimmed)
    out.push(trimmed)
  }
  return out
}

export interface InferenceModelsState {
  models: string[]
  provider: InferenceProviderView | null
  providerName: string | null
  loading: boolean
  refreshing: boolean
  error: string | null
  usingFallback: boolean
  refresh: () => void
}

/**
 * Loads the model list from the active/default AI provider:
 * `GET /api/inference/providers` picks the provider and
 * `GET /api/inference/providers/:id/models` returns its models.
 */
export function useInferenceModels(refreshKey?: number): InferenceModelsState {
  const [models, setModels] = useState<string[]>([])
  const [provider, setProvider] = useState<InferenceProviderView | null>(null)
  const [loading, setLoading] = useState(true)
  const [refreshing, setRefreshing] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [usingFallback, setUsingFallback] = useState(false)
  const requestId = useRef(0)

  const load = useCallback(async (initial: boolean) => {
    const id = ++requestId.current
    if (initial) setLoading(true)
    else setRefreshing(true)
    setError(null)
    try {
      const res = await apiRequest<InferenceProvidersResponse>('/api/inference/providers')
      if (id !== requestId.current) return
      const list = Array.isArray(res.providers) ? res.providers : []
      const active =
        list.find((p) => p.id === res.defaultProviderId) ??
        list.find((p) => p.isDefault) ??
        list.find((p) => p.enabled && p.configured) ??
        list[0] ??
        null
      setProvider(active)
      if (!active) {
        setModels([...FALLBACK_INFERENCE_MODELS])
        setUsingFallback(true)
        return
      }
      try {
        const result = await apiRequest<{ models: string[] }>(
          `/api/inference/providers/${encodeURIComponent(active.id)}/models`,
        )
        if (id !== requestId.current) return
        const fetched = uniqueModels(result.models)
        const saved = uniqueModels(active.models)
        const next = fetched.length > 0 ? fetched : saved
        setModels(next)
        setUsingFallback(false)
        if (next.length === 0) setError(__t('r192.models.empty', { 0: active.name }))
      } catch {
        if (id !== requestId.current) return
        const saved = uniqueModels(active.models)
        setModels(saved)
        setUsingFallback(false)
        setError(
          saved.length > 0
            ? __t('r192.models.liveFailed', { 0: active.name })
            : __t('r192.models.loadFailed', { 0: active.name }),
        )
      }
    } catch {
      if (id !== requestId.current) return
      setProvider(null)
      setModels([])
      setUsingFallback(false)
      setError(__t('r192.models.providersFailed'))
    } finally {
      if (id === requestId.current) {
        setLoading(false)
        setRefreshing(false)
      }
    }
  }, [])

  useEffect(() => {
    void load(true)
  }, [load, refreshKey])

  const refresh = useCallback(() => {
    void load(false)
  }, [load])

  return {
    models,
    provider,
    providerName: provider?.name ?? null,
    loading,
    refreshing,
    error,
    usingFallback,
    refresh,
  }
}
