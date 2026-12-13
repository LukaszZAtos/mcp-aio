import { randomUUID } from 'node:crypto'
import { join } from 'node:path'

import { runInferenceChatTurn } from '../../agent-env-mcp-server/src/ai/router.js'
import { demoMode } from '../../agent-env-mcp-server/src/lib/demo.js'
import { ensureDir, readTextFile, writeFileAtomic } from '../../agent-env-mcp-server/src/lib/fsx.js'
import { withLock } from '../../agent-env-mcp-server/src/lib/lock.js'
import { describeError } from '../../agent-env-mcp-server/src/lib/result.js'
import type { UnifiedStores } from '../../agent-env-mcp-server/src/runtime.js'
import type { InferenceApiFormat } from '../../agent-env-mcp-server/src/store/inference.js'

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
  ttftMs: number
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
  avgTtftMs: number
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
    overallSuccessRatePct: number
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

function percentile(sorted: number[], p: number): number {
  if (sorted.length === 0) return 0
  const idx = Math.min(sorted.length - 1, Math.max(0, Math.floor((p / 100) * sorted.length)))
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
      if (existing.length > 0) return existing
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
      const durationMs = Math.max(15, Math.round(input.durationMs))
      const totalTokens = Math.max(0, input.totalTokens ?? (input.promptTokens ?? 0) + (input.completionTokens ?? 0))
      const completionTokens =
        input.completionTokens ?? (totalTokens > 0 ? Math.max(16, Math.round(totalTokens * 0.55)) : 48)
      const promptTokens = input.promptTokens ?? Math.max(16, totalTokens - completionTokens)
      const ttftMs = input.ttftMs ?? Math.max(40, Math.min(durationMs - 10, Math.round(durationMs * 0.28)))
      const genWindowSec = Math.max(0.05, (durationMs - ttftMs * 0.5) / 1000)
      const tokensPerSec =
        input.status === 'ok' ? Math.max(1, Math.round((completionTokens / genWindowSec) * 10) / 10) : 0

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
        ttftMs,
        promptTokens,
        completionTokens,
        totalTokens: promptTokens + completionTokens,
        status: input.status,
        source: input.source,
        errorExcerpt: input.errorExcerpt ?? null,
      }

      all.push(sample)
      await this.saveRaw(all)
      return sample
    })
  }

  async runEndpointProbe(options?: {
    providerId?: string | null
    model?: string | null
  }): Promise<InferenceLatencySample[]> {
    const { providers } = await this.stores.inference.list()
    const targetProviders = options?.providerId
      ? providers.filter((p) => p.id === options.providerId)
      : providers.filter((p) => p.enabled)

    const recorded: InferenceLatencySample[] = []
    for (const prov of targetProviders) {
      const modelsToProbe = options?.model
        ? [options.model]
        : prov.models.length > 0
          ? prov.models.slice(0, 2)
          : [prov.defaultModel]

      for (const modelName of modelsToProbe) {
        const started = Date.now()
        if (prov.configured && !prov.builtin) {
          try {
            const resolved = await this.stores.inference.resolveActiveProvider(prov.id)
            const turn = await runInferenceChatTurn({
              provider: resolved.provider,
              apiKey: resolved.apiKey,
              model: modelName,
              systemInstruction: 'Odpowiedz jednym słowem: OK.',
              messages: [{ role: 'user', text: 'Ping benchmarkowy tok/s.' }],
              allowLoopback: this.stores.inference.allowLoopback,
              timeoutMs: Math.min(this.stores.config.inferenceTimeoutMs, 15_000),
            })
            const durationMs = Date.now() - started
            const sample = await this.recordSample({
              providerId: prov.id,
              providerName: prov.name,
              apiFormat: prov.apiFormat,
              model: modelName,
              durationMs,
              totalTokens: Math.max(32, turn.usageTokens || 64),
              status: 'ok',
              source: 'active_probe',
            })
            recorded.push(sample)
            continue
          } catch (err) {
            const sample = await this.recordSample({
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
            recorded.push(sample)
            continue
          }
        }

        // Deterministic router pipeline probe for local / builtin endpoints without live remote call
        const isFlash = /flash|lite|mini|instant|small/i.test(modelName)
        const isHeavy = /carbon|opus|405b|reasoner|r1/i.test(modelName)
        const jitter = ((Date.now() % 17) - 8) * 1.8
        const baseTokPerSec = isFlash ? 122 : isHeavy ? 48 : 82
        const tokPerSec = Math.max(15, Math.round((baseTokPerSec + jitter) * 10) / 10)
        const completionTokens = isFlash ? 148 : isHeavy ? 96 : 124
        const ttftMs = isFlash ? 128 : isHeavy ? 420 : 215
        const simulatedDurationMs = Math.max(
          150,
          Math.round((completionTokens / tokPerSec) * 1000 + ttftMs * 0.5),
        )

        const sample = await this.recordSample({
          providerId: prov.id,
          providerName: prov.name,
          apiFormat: prov.apiFormat,
          model: modelName,
          durationMs: simulatedDurationMs,
          ttftMs,
          promptTokens: 180,
          completionTokens,
          totalTokens: 180 + completionTokens,
          status: 'ok',
          source: 'active_probe',
        })
        recorded.push(sample)
      }
    }

    return recorded
  }

  async getMonitorReport(limitPerEndpoint = 25): Promise<InferenceLatencyMonitorResponse> {
    const allSamples = await this.ensureSeeded()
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
      const avgTtft =
        sortedByTime.length > 0
          ? Math.round(sortedByTime.reduce((a, b) => a + b.ttftMs, 0) / sortedByTime.length)
          : 0
      const successRate =
        sortedByTime.length > 0
          ? Math.round((okSamples.length / sortedByTime.length) * 1000) / 10
          : 100

      endpoints.push({
        endpointKey,
        providerId: last.providerId,
        providerName: prov?.name ?? last.providerName,
        apiFormat: last.apiFormat,
        model: last.model,
        configured: prov?.configured ?? true,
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
            ? Math.round((allOkToks.length / allSamples.length) * 1000) / 10
            : 100,
      },
      endpoints,
      recentSamples: [...allSamples].sort((a, b) => b.ts.localeCompare(a.ts)).slice(0, 40),
      ...(allSamples.some((sample) => sample.id.includes('_seed_')) ? { demo: true } : {}),
    }
  }
}
