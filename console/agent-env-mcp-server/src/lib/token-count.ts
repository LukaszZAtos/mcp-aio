/**
 * R15: one token measurement path for the server trace, /api/costs and
 * usage_report.
 *
 * The full o200k_base tokenizer is too heavy for the server memory budget
 * (about +71 MB RSS and ~790 ms load in a fresh process). The lighter route is
 * the smallest real BPE encoding shipped by gpt-tokenizer, r50k_base, loaded
 * lazily on the first token count so startup does not pay for it. The tradeoff
 * is explicit: r50k_base is a GPT-2 era vocabulary, not the o200k_base
 * vocabulary used by newer models, so counts can differ from o200k_base,
 * especially for non-English text and JSON punctuation.
 *
 * When the tokenizer cannot be loaded or fails, callers must use the
 * `ceil(chars / 4)` estimate and mark it `measured: false` with a visible
 * reason. An estimate is never labelled as measured.
 */

export const TOKENIZER_NAME = 'gpt-tokenizer'
export const TOKENIZER_ENCODING = 'r50k_base'
export const TOKENIZER_VERSION = '4.1.2'

export interface TokenCount {
  tokens: number
  measured: boolean
  tokenizer: string
  encoding: string
  tokenizerVersion: string
  reason?: string
}

export function estimateTokens(text: string): number {
  return Math.max(0, Math.ceil(text.length / 4))
}

export type CountFn = (text: string) => number

let countPromise: Promise<CountFn> | null = null

async function loadCounter(): Promise<CountFn> {
  if (!countPromise) {
    countPromise = import('gpt-tokenizer/encoding/r50k_base').then((mod) => {
      // Long-running agents see many unique IDs and text fragments. Retain a
      // small hot set rather than the tokenizer default of 100,000 merges.
      mod.setMergeCacheSize(1024)
      const counter = (mod as { countTokens?: CountFn }).countTokens
      if (typeof counter !== 'function') {
        throw new Error('gpt-tokenizer r50k_base did not export countTokens')
      }
      return counter
    })
  }
  return countPromise
}

/** Load the same lazy r50k_base counter synchronously after one await (R598 context pack budget). */
export async function getTokenCountFn(): Promise<CountFn> {
  return await loadCounter()
}

/** Measure text with the lazy r50k_base tokenizer; on failure return a labelled estimate. */
export async function measureTokens(text: string): Promise<TokenCount> {
  const value = typeof text === 'string' ? text : String(text ?? '')
  try {
    const countTokens = await loadCounter()
    const tokens = Math.max(0, Math.trunc(countTokens(value)))
    if (!Number.isFinite(tokens)) throw new Error('tokenizer returned a non-finite count')
    return {
      tokens,
      measured: true,
      tokenizer: TOKENIZER_NAME,
      encoding: TOKENIZER_ENCODING,
      tokenizerVersion: TOKENIZER_VERSION,
    }
  } catch (error) {
    const reason = `measurement unavailable (${TOKENIZER_NAME} ${TOKENIZER_ENCODING}@${TOKENIZER_VERSION}): ${
      error instanceof Error ? error.message : String(error)
    }; used ceil(chars/4) estimate`
    return {
      tokens: estimateTokens(value),
      measured: false,
      tokenizer: TOKENIZER_NAME,
      encoding: TOKENIZER_ENCODING,
      tokenizerVersion: TOKENIZER_VERSION,
      reason,
    }
  }
}

export function measurementFields(count: TokenCount): Record<string, unknown> {
  return {
    tokensMeasured: count.measured,
    tokenizer: count.tokenizer,
    tokenizerEncoding: count.encoding,
    tokenizerVersion: count.tokenizerVersion,
    ...(count.reason ? { tokenEstimateReason: count.reason } : {}),
  }
}
