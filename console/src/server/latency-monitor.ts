import { randomUUID } from 'node:crypto'
import { join } from 'node:path'

import { runInferenceChatTurn } from '../../agent-env-mcp-server/src/ai/router.js'
import { demoMode } from '../../agent-env-mcp-server/src/lib/demo.js'
import { ensureDir, readTextFile, writeFileAtomic } from '../../agent-env-mcp-server/src/lib/fsx.js'
import { withLock } from '../../agent-env-mcp-server/src/lib/lock.js'
import { describeError } from '../../agent-env-mcp-server/src/lib/result.js'
import type { UnifiedStores } from '../../agent-env-mcp-server/src/runtime.js'
import type { InferenceApiFormat, InferenceProviderPublicView } from '../../agent-env-mcp-server/src/store/inference.js'

export interface InferenceLatencySample {
  id: string
  ts: string
  providerId: string
  providerName: string
  apiFormat: InferenceApiFormat
  model: string
  endpointKey: string
  tokensPerSec: number
  latencyMs: number
  ttftMs: number | null
  ttftMeasured?: boolean
  promptTokens: number
  completionTokens: number
  totalTokens: number
  status: 'ok' | 'error'
  source: 'live_completion' | 'provider_test' | 'dojo_run' | 'active_probe' | 'baseline_telemetry'
  errorExcerpt: string | null
}

export interface EndpointLatencySeriesSummary {
  endpointKey: string
  providerId: string
  providerName: string
  apiFormat: InferenceApiFormat
  model: string
  configured: boolean
  enabled: boolean
  color: string
  samplesCount: number
  successRatePct: number
  avgTokensPerSec: number
  peakTokensPerSec: number
  p50TokensPerSec: number
  p95TokensPerSec: number
  avgLatencyMs: number
  p50LatencyMs: number
  p95LatencyMs: number
  avgTtftMs: number | null
  lastSampleAt: string | null
  samples: InferenceLatencySample[]
}

export interface InferenceLatencyMonitorResponse {
  generatedAt: string
  totals: {
    endpointsCount: number
    totalSamples: number
    overallAvgTokensPerSec: number
    overallPeakTokensPerSec: number
    overallP50LatencyMs: number
    overallP95LatencyMs: number
    overallSuccessRatePct: number | null
  }
  endpoints: EndpointLatencySeriesSummary[]
  recentSamples: InferenceLatencySample[]
  /** Set when the payload carries sample rows from the demo flag. */
  demo?: boolean
}

interface LatencyPersistenceFile {
  version: 1
  samples: InferenceLatencySample[]
}

const ENDPOINT_PALETTE: string[] = [
  'var(--chart-1)', // blue-500
  'var(--chart-3)', // emerald-500
  'var(--warn)', // amber-500
  'var(--chart-2)', // second accent
  'var(--chart-6)', // code accent
  'var(--chart-1)', // accent
  'var(--chart-4)', // warning
  'var(--chart-3)', // success
]

function throughput(tokens: number, durationMs: number): number {
  return durationMs > 0 && Number.isFinite(tokens) && tokens > 0 ? Math.round(tokens * 10000 / durationMs) / 10 : 0
}

function percentile(sorted: number[], p: number): number {
  if (sorted.length === 0) return 0
  const idx = Math.min(sorted.length - 1, Math.max(0, Math.ceil((p / 100) * sorted.length) - 1))
  return Math.round((sorted[idx] ?? 0) * 10) / 10
}

export class InferenceLatencyMonitorStore {
  private readonly filePath: string
  private readonly lockDir: string

  constructor(private readonly stores: UnifiedStores) {
    this.filePath = join(stores.config.home, 'inference-latency.json')
    this.lockDir = join(stores.config.home, '.locks')
  }

  private async loadRaw(): Promise<InferenceLatencySample[]> {
    const raw = await readTextFile(this.filePath)
    if (!raw) return []
    try {
      const parsed = JSON.parse(raw) as Partial<LatencyPersistenceFile>
      return Array.isArray(parsed.samples) ? parsed.samples : []
    } catch {
      return []
    }
  }

  private async saveRaw(samples: InferenceLatencySample[]): Promise<void> {
    await ensureDir(this.stores.config.home)
    const payload: LatencyPersistenceFile = {
      version: 1,
      samples: samples.slice(-400),
    }
    await writeFileAtomic(this.filePath, `${JSON.stringify(payload, null, 2)}\n`)
  }

  async ensureSeeded(): Promise<InferenceLatencySample[]> {
    return withLock(this.lockDir, 'inference-latency', async () => {
      const existing = await this.loadRaw()
      if (existing.length > 0) {
        // Filter before grouping and computing totals. Keep the original file for demo mode.
        return demoMode() ? existing : existing.filter(sample => sample.source !== 'baseline_telemetry' && !sample.id.includes('_seed_'))
      }
      // The baseline series is sample data: without the demo flag a fresh home
      // shows no latency history until a real probe records a sample.
      if (!demoMode()) return []

      const { providers } = await this.stores.inference.list()
      const now = Date.now()

      // Build multi-endpoint profiles from configured providers + secondary models so D3 chart has rich multi-line series
      const targetEndpoints: Array<{
        providerId: string
        providerName: string
        apiFormat: InferenceApiFormat
        model: string
        baseTokPerSec: number
        baseLatencyMs: number
        baseTtftMs: number
      }> = []

      for (const p of providers) {
        const models = p.models.length > 0 ? p.models.slice(0, 3) : [p.defaultModel]
        models.forEach((m, idx) => {
          const isFlash = /flash|lite|mini|instant|small/i.test(m)
          const isHeavy = /carbon|opus|405b|reasoner|r1/i.test(m)
          targetEndpoints.push({
            providerId: p.id,
            providerName: p.name,
            apiFormat: p.apiFormat,
            model: m,
            baseTokPerSec: isFlash ? 118 - idx * 8 : isHeavy ? 46 : 78 - idx * 6,
            baseLatencyMs: isFlash ? 420 + idx * 60 : isHeavy ? 1480 : 790 + idx * 90,
            baseTtftMs: isFlash ? 135 : isHeavy ? 460 : 240,
          })
        })
      }

      const seeded: InferenceLatencySample[] = []
      const pointsPerEndpoint = 12
      for (let step = pointsPerEndpoint - 1; step >= 0; step--) {
        const pointTs = new Date(now - step * 5 * 60_000).toISOString()
        targetEndpoints.forEach((ep, epIdx) => {
          const wave = Math.sin((step + epIdx * 1.7) * 0.75)
          const cosWave = Math.cos((step * 0.9 + epIdx) * 0.6)
          const tokensPerSec = Math.max(12, Math.round((ep.baseTokPerSec + wave * 11 + cosWave * 5) * 10) / 10)
          const completionTokens = Math.max(45, Math.round(140 + wave * 35 + epIdx * 12))
          const promptTokens = Math.max(60, Math.round(210 + cosWave * 40))
          const latencyMs = Math.max(
            160,
            Math.round((completionTokens / tokensPerSec) * 1000 + ep.baseTtftMs * 0.5),
          )
          const ttftMs = Math.max(65, Math.round(ep.baseTtftMs + cosWave * 28))

          seeded.push({
            id: `lat_seed_${ep.providerId}_${step}_${epIdx}`,
            ts: pointTs,
            providerId: ep.providerId,
            providerName: ep.providerName,
            apiFormat: ep.apiFormat,
            model: ep.model,
            endpointKey: `${ep.providerId}::${ep.model}`,
            tokensPerSec,
            latencyMs,
            ttftMs,
            promptTokens,
            completionTokens,
            totalTokens: promptTokens + completionTokens,
            status: 'ok',
            source: 'baseline_telemetry',
            errorExcerpt: null,
          })
        })
      }

      await this.saveRaw(seeded)
      return seeded
    })
  }

  async recordSample(input: {
    providerId: string
    providerName: string
    apiFormat: InferenceApiFormat
    model: string
    durationMs: number
    ttftMs?: number
    promptTokens?: number
    completionTokens?: number
    totalTokens?: number
    status: 'ok' | 'error'
    source: InferenceLatencySample['source']
    errorExcerpt?: string | null
  }): Promise<InferenceLatencySample> {
    await this.ensureSeeded()
    return withLock(this.lockDir, 'inference-latency', async () => {
      const all = await this.loadRaw()
      const durationMs = Number.isFinite(input.durationMs) ? Math.max(0, Math.round(input.durationMs)) : 0
      const count = (value?: number) => value != null && Number.isSafeInteger(value) && value >= 0 ? value : undefined
      const prompt = count(input.promptTokens)
      const completion = count(input.completionTokens)
      const totalTokens = count(input.totalTokens) ?? (prompt ?? 0) + (completion ?? 0)
      const completionTokens = completion ?? (prompt == null ? Math.round(totalTokens * 0.55) : Math.max(0, totalTokens - prompt))
      const promptTokens = prompt ?? Math.max(0, totalTokens - completionTokens)
      const ttftMs = input.status === 'ok' && input.ttftMs != null && input.ttftMs >= 0 && input.ttftMs <= durationMs
        ? input.ttftMs : null
      const tokensPerSec = input.status === 'ok' ? throughput(completionTokens, durationMs) : 0

      const sample: InferenceLatencySample = {
        id: `lat_${randomUUID().slice(0, 8)}`,
        ts: new Date().toISOString(),
        providerId: input.providerId,
        providerName: input.providerName,
        apiFormat: input.apiFormat,
        model: input.model,
        endpointKey: `${input.providerId}::${input.model}`,
        tokensPerSec,
        latencyMs: durationMs,
        ttftMeasured: ttftMs !== null,
        ttftMs,
        promptTokens,
        completionTokens,
        totalTokens,
        status: input.status,
        source: input.source,
        errorExcerpt: input.errorExcerpt ?? null,
      }

      all.push(sample)
      await this.saveRaw(all)
      return sample
    })
  }

  private readonly pendingProbes = new Map<string, Promise<InferenceLatencySample>>()

  async runEndpointProbe(options?: {
    providerId?: string | null
    model?: string | null
  }): Promise<InferenceLatencySample[]> {
    const { providers } = await this.stores.inference.list()
    const requested = options?.model?.trim()
    const providerId = options?.providerId?.trim()
    // An explicitly empty selector must never expand to a paid batch.
    if (providerId === '' || requested === '') return []
    const targetProviders = providerId
      ? providers.filter((p) => p.id === providerId)
      : providers.filter((p) => p.enabled)

    const results: Promise<InferenceLatencySample>[] = []
    const owned: string[] = []
    // Reserve the entire batch before awaiting the first model. A concurrent
    // single-model probe can then join a queued call without sending it twice.
    try {
      for (const prov of targetProviders) {
        if (!prov.enabled || !prov.configured || prov.builtin) continue
        const models = requested ? [requested] : prov.models.length ? prov.models.slice(0, 2) : [prov.defaultModel]
        for (const model of new Set(models.map(name => name.trim() || prov.defaultModel))) {
          const key = JSON.stringify([prov.id, prov.updatedAt, model])
          let pending = this.pendingProbes.get(key)
          if (!pending) {
            const previous = results.at(-1)
            pending = Promise.resolve(previous).then(() => this.probeModel(prov, model))
            this.pendingProbes.set(key, pending)
            owned.push(key)
          }
          results.push(pending)
        }
      }
      return await Promise.all(results)
    } catch (error) {
      // A storage failure must not release reservations still running in parallel.
      await Promise.allSettled(results)
      throw error
    } finally {
      for (const key of owned) this.pendingProbes.delete(key)
    }
  }

  private async probeModel(prov: InferenceProviderPublicView, modelName: string): Promise<InferenceLatencySample> {
    const started = Date.now()
    try {
      const resolved = await this.stores.inference.resolveActiveProvider(prov.id)
      if (resolved.provider.updatedAt !== prov.updatedAt) {
        throw new Error('Provider configuration changed before the probe started.')
      }
      const turn = await runInferenceChatTurn({
        provider: resolved.provider,
        apiKey: resolved.apiKey,
        model: modelName,
        systemInstruction: 'Answer with one word: OK.',
        messages: [{ role: 'user', text: 'Ping benchmarkowy tok/s.' }],
        allowLoopback: this.stores.inference.allowLoopback,
        timeoutMs: Math.min(this.stores.config.inferenceTimeoutMs, 15_000),
      })
      const durationMs = Date.now() - started
      return this.recordSample({
        providerId: prov.id,
        providerName: prov.name,
        apiFormat: prov.apiFormat,
        model: modelName,
        durationMs,
        totalTokens: turn.usageTokens,
        promptTokens: turn.promptTokens,
        completionTokens: turn.completionTokens,
        status: turn.text ? 'ok' : 'error',
        errorExcerpt: turn.text ? null : 'Provider probe returned no text.',
        source: 'active_probe',
      })
    } catch (err) {
      return this.recordSample({
        providerId: prov.id,
        providerName: prov.name,
        apiFormat: prov.apiFormat,
        model: modelName,
        durationMs: Date.now() - started,
        totalTokens: 0,
        status: 'error',
        source: 'active_probe',
        errorExcerpt: describeError(err),
      })
    }
  }

  async getMonitorReport(limitPerEndpoint = 25): Promise<InferenceLatencyMonitorResponse> {
    // Older releases stored 28% of elapsed time as TTFT without provenance.
    const allSamples = (await this.ensureSeeded()).map(sample => {
      if (sample.source === 'baseline_telemetry' || sample.ttftMeasured !== undefined) return sample
      return {
        ...sample, ttftMs: null, ttftMeasured: false,
        tokensPerSec: sample.status === 'ok' ? throughput(sample.completionTokens, sample.latencyMs) : 0,
      }
    })
    const { providers } = await this.stores.inference.list()
    const providerMap = new Map(providers.map((p) => [p.id, p]))

    const byEndpoint = new Map<string, InferenceLatencySample[]>()
    for (const s of allSamples) {
      const list = byEndpoint.get(s.endpointKey) ?? []
      list.push(s)
      byEndpoint.set(s.endpointKey, list)
    }

    const endpoints: EndpointLatencySeriesSummary[] = []
    let colorIdx = 0
    for (const [endpointKey, list] of byEndpoint.entries()) {
      const sortedByTime = [...list]
        .sort((a, b) => a.ts.localeCompare(b.ts))
        .slice(-Math.max(5, Math.min(100, limitPerEndpoint)))
      const last = sortedByTime[sortedByTime.length - 1]!
      const prov = providerMap.get(last.providerId)
      const okSamples = sortedByTime.filter((s) => s.status === 'ok' && s.tokensPerSec > 0)
      const tokValues = okSamples.map((s) => s.tokensPerSec).sort((a, b) => a - b)
      const latValues = sortedByTime.map((s) => s.latencyMs).sort((a, b) => a - b)

      const avgTok =
        tokValues.length > 0
          ? Math.round((tokValues.reduce((a, b) => a + b, 0) / tokValues.length) * 10) / 10
          : 0
      const peakTok = tokValues.length > 0 ? tokValues[tokValues.length - 1]! : 0
      const avgLat =
        latValues.length > 0 ? Math.round(latValues.reduce((a, b) => a + b, 0) / latValues.length) : 0
      const firstTokens = sortedByTime.flatMap(s => s.status === 'ok' && s.ttftMs != null ? [s.ttftMs] : [])
      const avgTtft = firstTokens.length
        ? Math.round(firstTokens.reduce((sum, value) => sum + value, 0) / firstTokens.length)
        : null
      const successRate =
        sortedByTime.length > 0
          ? Math.round((sortedByTime.filter(s => s.status === 'ok').length / sortedByTime.length) * 1000) / 10
          : 100

      endpoints.push({
        endpointKey,
        providerId: last.providerId,
        providerName: prov?.name ?? last.providerName,
        apiFormat: last.apiFormat,
        model: last.model,
        configured: prov?.configured ?? false,
        enabled: prov?.enabled ?? false,
        color: ENDPOINT_PALETTE[colorIdx % ENDPOINT_PALETTE.length]!,
        samplesCount: sortedByTime.length,
        successRatePct: successRate,
        avgTokensPerSec: avgTok,
        peakTokensPerSec: peakTok,
        p50TokensPerSec: percentile(tokValues, 50),
        p95TokensPerSec: percentile(tokValues, 95),
        avgLatencyMs: avgLat,
        p50LatencyMs: percentile(latValues, 50),
        p95LatencyMs: percentile(latValues, 95),
        avgTtftMs: avgTtft,
        lastSampleAt: last.ts,
        samples: sortedByTime,
      })
      colorIdx += 1
    }

    endpoints.sort((a, b) => b.avgTokensPerSec - a.avgTokensPerSec)

    const allOkToks = allSamples
      .filter((s) => s.status === 'ok' && s.tokensPerSec > 0)
      .map((s) => s.tokensPerSec)
      .sort((a, b) => a - b)
    const allLats = allSamples.map((s) => s.latencyMs).sort((a, b) => a - b)

    return {
      generatedAt: new Date().toISOString(),
      totals: {
        endpointsCount: endpoints.length,
        totalSamples: allSamples.length,
        overallAvgTokensPerSec:
          allOkToks.length > 0
            ? Math.round((allOkToks.reduce((a, b) => a + b, 0) / allOkToks.length) * 10) / 10
            : 0,
        overallPeakTokensPerSec: allOkToks.length > 0 ? allOkToks[allOkToks.length - 1]! : 0,
        overallP50LatencyMs: percentile(allLats, 50),
        overallP95LatencyMs: percentile(allLats, 95),
        overallSuccessRatePct:
          allSamples.length > 0
            ? Math.round((allSamples.filter(s => s.status === 'ok').length / allSamples.length) * 1000) / 10
            : null,
      },
      endpoints,
      recentSamples: [...allSamples].sort((a, b) => b.ts.localeCompare(a.ts)).slice(0, 40),
      ...(allSamples.some(sample => sample.source === 'baseline_telemetry' || sample.id.includes('_seed_')) ? { demo: true } : {}),
    }
  }
}
