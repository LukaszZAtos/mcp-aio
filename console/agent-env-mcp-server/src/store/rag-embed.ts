import type { Config } from '../config.js'
import { InferenceProviderStore } from './inference.js'
import { SecretStore } from './secrets.js'
import { RAG_QUERY_STOPWORDS } from './rag-lexicon.js'

/**
 * R406: embedding layer for hybrid memory search.
 *
 * Two implementations sit behind one interface:
 * - LocalRagEmbedder: built in, deterministic, no dependency, no network and
 *   no key. It hashes character n-grams and words into a fixed dimension.
 *   It is WEAK on meaning: it captures spelling, word and prefix/substring
 *   overlap, not synonyms or concepts. A paraphrase with no shared word or
 *   character n-gram gets no help from it. It never replaces exact-word
 *   ranking; it only adds a small second signal beside it.
 * - RemoteRagEmbedder: optional, off by default. It calls the owner's own AI
 *   provider when configured (AGENT_ENV_RAG_EMBEDDINGS=remote). It needs a
 *   provider model that supports embeddings and a configured key.
 */

/** Fixed vector dimension of the built-in local embedder. */
export const RAG_LOCAL_EMBED_DIM = 64
/** Algorithm name recorded in the vector index metadata. */
export const RAG_LOCAL_EMBED_ALGORITHM = 'hashed-char3-word-v1'
/** Model name recorded in the vector index metadata for the local embedder. */
export const RAG_LOCAL_EMBED_MODEL = 'mcp-aio/local-hash-v1'
/** Character n-gram length used by the local embedder. */
export const RAG_LOCAL_EMBED_CHAR_NGRAM = 3
/** Weight of one word-level projection in the local embedder. */
export const RAG_LOCAL_EMBED_WORD_WEIGHT = 1
/** Weight of one character n-gram projection in the local embedder. */
export const RAG_LOCAL_EMBED_CHAR_WEIGHT = 0.35
/** Metadata version written with every vector index. */
export const RAG_EMBED_VERSION = 1
/** Default batch size for embedding during index writes. */
export const RAG_EMBED_BATCH = 64

export type RagEmbeddingMode = 'local' | 'remote' | 'off'

export interface RagEmbedder {
  /** Stable model name stored with the index. */
  readonly model: string
  /** Vector length; 0 until a remote provider reveals it. */
  readonly dimension: number
  /** Algorithm name stored with the index. */
  readonly algorithm: string
  /** Version stored with the index. */
  readonly version: number
  /** Embed texts in order. The result has the same length as the input. */
  embed(texts: string[]): Promise<number[][]>
  /** Optional synchronous path for local embedders (no await on search). */
  embedSync?(texts: string[]): number[][]
}

function fnv1a(text: string, seed: number): number {
  let hash = (0x811c9dc5 ^ seed) >>> 0
  for (let i = 0; i < text.length; i += 1) {
    hash ^= text.charCodeAt(i)
    hash = Math.imul(hash, 0x01000193) >>> 0
  }
  return hash >>> 0
}

function addProjection(vector: Float32Array, bucketSeed: number, text: string, weight: number): void {
  const hash = fnv1a(text, bucketSeed)
  const bucket = hash % vector.length
  const sign = (hash & 0x80000000) !== 0 ? -1 : 1
  vector[bucket] = vector[bucket]! + sign * weight
}

function localTokens(text: string): string[] {
  const out: string[] = []
  const lowered = text.normalize('NFKC').toLowerCase()
  for (const match of lowered.matchAll(/[\p{L}\p{N}]+/gu)) {
    const token = match[0]
    if (token.length < 2) continue
    if (RAG_QUERY_STOPWORDS.has(token)) continue
    out.push(token)
  }
  return out
}

/** Deterministic local embedding: hashed character n-grams plus word hashes. */
export class LocalRagEmbedder implements RagEmbedder {
  readonly model = RAG_LOCAL_EMBED_MODEL
  readonly dimension = RAG_LOCAL_EMBED_DIM
  readonly algorithm = RAG_LOCAL_EMBED_ALGORITHM
  readonly version = RAG_EMBED_VERSION

  embedSync(texts: string[]): number[][] {
    return texts.map((text) => {
      const vector = new Float32Array(this.dimension)
      for (const token of localTokens(text)) {
        addProjection(vector, 0, token, RAG_LOCAL_EMBED_WORD_WEIGHT)
        const padded = `^${token}$`
        const n = RAG_LOCAL_EMBED_CHAR_NGRAM
        if (padded.length >= n) {
          for (let i = 0; i <= padded.length - n; i += 1) {
            addProjection(vector, 0x9e3779b9, padded.slice(i, i + n), RAG_LOCAL_EMBED_CHAR_WEIGHT)
          }
        }
      }
      let norm = 0
      for (let i = 0; i < vector.length; i += 1) norm += vector[i]! * vector[i]!
      norm = Math.sqrt(norm)
      if (norm > 0) {
        for (let i = 0; i < vector.length; i += 1) vector[i] = vector[i]! / norm
      }
      return Array.from(vector)
    })
  }

  async embed(texts: string[]): Promise<number[][]> {
    return this.embedSync(texts)
  }
}

export interface RemoteRagEmbedderOptions {
  providerId?: string | null
  model?: string | null
  dimension?: number | null
  timeoutMs?: number
}

/** Optional remote embedder backed by the owner's configured AI provider. */
export class RemoteRagEmbedder implements RagEmbedder {
  readonly algorithm: string
  readonly version = RAG_EMBED_VERSION
  private resolvedDimension: number
  private readonly timeoutMs: number

  constructor(
    private readonly provider: {
      id: string
      apiFormat: string
      baseUrl: string
      extraHeaders: Record<string, string>
    },
    private readonly apiKey: string,
    readonly model: string,
    dimension: number,
    timeoutMs: number,
  ) {
    this.algorithm = `remote-${provider.apiFormat}`
    this.resolvedDimension = dimension
    this.timeoutMs = timeoutMs
  }

  get dimension(): number {
    return this.resolvedDimension
  }

  private async request(texts: string[]): Promise<number[][]> {
    const baseUrl = this.provider.baseUrl.replace(/\/+$/, '')
    const headers: Record<string, string> = {
      ...this.provider.extraHeaders,
      'content-type': 'application/json',
    }
    const signal = AbortSignal.timeout(Math.min(Math.max(this.timeoutMs, 1000), 60_000))
    if (this.provider.apiFormat === 'openai-compatible') {
      const response = await fetch(`${baseUrl}/embeddings`, {
        method: 'POST',
        headers: { ...headers, authorization: `Bearer ${this.apiKey}` },
        body: JSON.stringify({ model: this.model, input: texts }),
        signal,
      })
      if (!response.ok) throw new Error(`remote embedding failed with HTTP ${response.status}`)
      const json = (await response.json()) as { data?: Array<{ embedding?: number[] }> }
      const data = json.data
      if (!Array.isArray(data) || data.length !== texts.length) {
        throw new Error('remote embedding response has the wrong shape')
      }
      const vectors = data.map((item) => item.embedding)
      if (vectors.some((vector) => !Array.isArray(vector) || vector.length === 0)) {
        throw new Error('remote embedding response has an empty vector')
      }
      return vectors as number[][]
    }
    if (this.provider.apiFormat === 'gemini') {
      const url = `${baseUrl}/v1beta/models/${encodeURIComponent(this.model)}:batchEmbedContents?key=${encodeURIComponent(this.apiKey)}`
      const response = await fetch(url, {
        method: 'POST',
        headers,
        body: JSON.stringify({
          requests: texts.map((text) => ({
            model: `models/${this.model}`,
            content: { parts: [{ text }] },
          })),
        }),
        signal,
      })
      if (!response.ok) throw new Error(`remote embedding failed with HTTP ${response.status}`)
      const json = (await response.json()) as { embeddings?: Array<{ values?: number[] }> }
      const embeddings = json.embeddings
      if (!Array.isArray(embeddings) || embeddings.length !== texts.length) {
        throw new Error('remote embedding response has the wrong shape')
      }
      const vectors = embeddings.map((item) => item.values)
      if (vectors.some((vector) => !Array.isArray(vector) || vector.length === 0)) {
        throw new Error('remote embedding response has an empty vector')
      }
      return vectors as number[][]
    }
    throw new Error(`provider format "${this.provider.apiFormat}" does not support embeddings`)
  }

  async embed(texts: string[]): Promise<number[][]> {
    if (texts.length === 0) return []
    const vectors = await this.request(texts)
    const first = vectors[0]!
    if (vectors.some((vector) => vector.length !== first.length)) {
      throw new Error('remote embedding response has mixed dimensions')
    }
    if (this.resolvedDimension === 0) this.resolvedDimension = first.length
    if (first.length !== this.resolvedDimension) {
      throw new Error(
        `remote embedding dimension changed: expected ${this.resolvedDimension}, got ${first.length}`,
      )
    }
    return vectors
  }
}

export function resolveRagEmbeddingMode(env: NodeJS.ProcessEnv = process.env): RagEmbeddingMode {
  const raw = env.AGENT_ENV_RAG_EMBEDDINGS?.trim().toLowerCase()
  if (raw === 'off' || raw === '0' || raw === 'false' || raw === 'none') return 'off'
  if (raw === 'remote') return 'remote'
  return 'local'
}

export interface ResolveRagEmbedderOptions extends RemoteRagEmbedderOptions {
  env?: NodeJS.ProcessEnv
}

/**
 * Resolve the configured embedder. Returns null when embeddings are off or
 * when remote mode has no configured provider/key; search then stays
 * lexical-only and byte-identical to the pre-vector ranking.
 */
export async function resolveRagEmbedder(
  config: Config,
  options: ResolveRagEmbedderOptions = {},
): Promise<RagEmbedder | null> {
  const env = options.env ?? process.env
  const mode = resolveRagEmbeddingMode(env)
  if (mode === 'off') return null
  if (mode === 'local') return new LocalRagEmbedder()

  try {
    const secrets = new SecretStore(config.secretsFile, config.secretKey)
    const providers = new InferenceProviderStore(config, secrets)
    const providerId = options.providerId ?? env.AGENT_ENV_RAG_EMBED_PROVIDER?.trim() ?? null
    const active = await providers.resolveActiveProvider(providerId || null)
    if (active.provider.apiFormat === 'anthropic') return null
    const model = (options.model ?? env.AGENT_ENV_RAG_EMBED_MODEL?.trim()) || active.provider.defaultModel
    if (!model) return null
    const dimRaw = options.dimension ?? Number.parseInt(env.AGENT_ENV_RAG_EMBED_DIM?.trim() ?? '', 10)
    const dimension = Number.isFinite(dimRaw) && dimRaw > 0 ? dimRaw : 0
    const timeoutMs = Number.isFinite(options.timeoutMs) && (options.timeoutMs ?? 0) > 0
      ? options.timeoutMs!
      : config.inferenceTimeoutMs
    return new RemoteRagEmbedder(
      {
        id: active.provider.id,
        apiFormat: active.provider.apiFormat,
        baseUrl: active.provider.baseUrl,
        extraHeaders: active.provider.extraHeaders,
      },
      active.apiKey,
      `${active.provider.apiFormat}/${model}`,
      dimension,
      timeoutMs,
    )
  } catch {
    // Remote mode is optional: a missing provider or key falls back to lexical.
    return null
  }
}
