/**
 * R592/R598: deterministic context pack within one hard token limit.
 *
 * R598 gives each source section a minimum share of the hard limit and splits
 * the remainder adaptively by query overlap, available data and item
 * importance. A section with no data gives its share back to the others. No
 * single source may use more than half of the hard limit. Token counts come
 * from the same lazy gpt-tokenizer r50k_base path as server traces; the final
 * package never exceeds the hard limit. The hash is SHA-256 of the exact
 * package text, so the same history, traces, query and limit give the same
 * package and hash without depending on the wall clock.
 */
import { createHash } from 'node:crypto'

import { tokenizeContext } from './context-optimizer.js'
import { redactText } from './redact.js'
import {
  TOKENIZER_ENCODING,
  TOKENIZER_NAME,
  TOKENIZER_VERSION,
  getTokenCountFn,
  type CountFn,
} from './token-count.js'

export const CONTEXT_PACK_VERSION = 1
export const CONTEXT_PACK_DEFAULT_LIMIT = 900
export const CONTEXT_PACK_MIN_LIMIT = 200
export const CONTEXT_PACK_MAX_LIMIT = 4000
export const CONTEXT_PACK_PERIODS = ['24h', '7d', '30d', 'all'] as const

/** Minimum share of the section budget reserved for each non-empty source. */
export const CONTEXT_PACK_SECTION_MIN_SHARE = {
  handovers: 0.15,
  prompts: 0.24,
  traces: 0.24,
} as const
/** No single source line may use more than this share of the hard limit. */
export const CONTEXT_PACK_MAX_SINGLE_SOURCE_SHARE = 0.5

export type ContextPackPeriod = (typeof CONTEXT_PACK_PERIODS)[number]
export type ContextPackSectionId = 'handovers' | 'prompts' | 'traces'

export interface ContextPackSourceItem {
  id: string
  section: ContextPackSectionId
  timestamp: string | null
  title: string
  body: string
  projectId?: string | null
  /** Base importance (0..1+); blockers and errors rank higher. */
  importance?: number
}

export interface ContextPackClippedItem {
  section: ContextPackSectionId
  id: string
  title: string
  reason: 'budget' | 'trimmed-to-fit'
  originalTokens: number
  includedTokens: number
  droppedTokens: number
}

export interface ContextPackSectionInfo {
  id: ContextPackSectionId
  /** Adaptive rank: 1 is the section with the largest allocated budget. */
  priority: number
  candidates: number
  included: number
  clipped: number
  tokens: number
  /** Reserved minimum share for this non-empty source (0 when empty). */
  minTokens: number
  /** Final token budget allocated to this section (0 when empty). */
  budgetTokens: number
  /** Adaptive budget share of the section budget, in percent. */
  budgetSharePct: number
  /** Demand score used to split the remainder (0 when empty). */
  demand: number
}

export interface BuiltContextPack {
  version: 1
  format: 'mcp-aio/context-pack/v1'
  package: string
  hash: string
  bytes: number
  chars: number
  usedTokens: number
  limitTokens: number
  remainingTokens: number
  utilizationPct: number
  tokenEstimate: string
  tokensMeasured: boolean
  tokenizer: string
  tokenizerEncoding: string
  tokenizerVersion: string
  tokenEstimateReason?: string
  query: string
  projectId: string | null
  period: ContextPackPeriod
  includedItems: number
  candidateItems: number
  sourceTokens: number
  sections: ContextPackSectionInfo[]
  clippedSections: number
  clippedItems: number
  clipped: ContextPackClippedItem[]
  sourceCounts: Record<ContextPackSectionId, number>
  truncated: boolean
  allocation: {
    headerTokens: number
    sectionBudgetTokens: number
    minShare: Record<ContextPackSectionId, number>
    maxSingleSourceShare: number
    adaptive: true
  }
}

const SECTION_META: Record<ContextPackSectionId, { label: string }> = {
  handovers: { label: 'Handovers' },
  prompts: { label: 'Prompts' },
  traces: { label: 'Traces' },
}
const SECTION_ORDER: ContextPackSectionId[] = ['handovers', 'prompts', 'traces']
const MAX_CANDIDATES_PER_SECTION: Record<ContextPackSectionId, number> = {
  handovers: 40,
  prompts: 60,
  traces: 80,
}
const MAX_TITLE_CHARS = 120
const MAX_BODY_CHARS = 800
const MAX_QUERY_CHARS = 300

function searchTokens(text: string): string[] {
  const tokens = text
    .replace(/([a-z0-9])([A-Z])/g, '$1 $2')
    .toLowerCase()
    .split(/[^\p{L}\p{N}]+/u)
    .map((term) => term.trim())
    .filter((term) => term.length >= 3)
    .map((term) => {
      if (term.length > 5 && term.endsWith('ing')) return term.slice(0, -3)
      if (term.length > 4 && term.endsWith('ed')) return term.slice(0, -2)
      if (term.length > 4 && term.endsWith('ies')) return `${term.slice(0, -3)}y`
      if (term.length > 3 && term.endsWith('s') && !term.endsWith('ss')) return term.slice(0, -1)
      return term
    })
  return [...new Set(tokens)]
}

function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value))
}

export function normalizeContextPackPeriod(value: unknown): ContextPackPeriod {
  return typeof value === 'string' && (CONTEXT_PACK_PERIODS as readonly string[]).includes(value)
    ? (value as ContextPackPeriod)
    : 'all'
}

export function contextPackPeriodStartMs(period: ContextPackPeriod, nowMs: number): number | null {
  if (period === '24h') return nowMs - 24 * 60 * 60 * 1000
  if (period === '7d') return nowMs - 7 * 24 * 60 * 60 * 1000
  if (period === '30d') return nowMs - 30 * 24 * 60 * 60 * 1000
  return null
}

export function normalizeContextPackLimit(value: unknown): number | null {
  if (typeof value !== 'number' || !Number.isFinite(value)) return null
  const limit = Math.round(value)
  if (limit < CONTEXT_PACK_MIN_LIMIT || limit > CONTEXT_PACK_MAX_LIMIT) return null
  return limit
}

function clean(value: unknown, extraSecrets: string[], max: number): string {
  if (typeof value !== 'string') return ''
  return redactText(value, extraSecrets).replace(/\s+/g, ' ').trim().slice(0, max)
}

function timestampMs(timestamp: string | null | undefined): number | null {
  if (!timestamp) return null
  const parsed = Date.parse(timestamp)
  return Number.isFinite(parsed) ? parsed : null
}

function truncateToTokenLimit(text: string, limit: number, measure: CountFn): string {
  if (measure(text) <= limit) return text
  let lo = 0
  let hi = text.length
  while (lo < hi) {
    const mid = Math.ceil((lo + hi) / 2)
    if (measure(text.slice(0, mid)) <= limit) lo = mid
    else hi = mid - 1
  }
  return text.slice(0, Math.max(0, lo))
}

export async function buildContextPack(input: {
  query?: string
  limitTokens: number
  projectId?: string | null
  period?: ContextPackPeriod
  sources: ContextPackSourceItem[]
  extraSecrets?: string[]
}): Promise<BuiltContextPack> {
  const extraSecrets = input.extraSecrets ?? []
  const limit = normalizeContextPackLimit(input.limitTokens) ?? CONTEXT_PACK_DEFAULT_LIMIT
  const period = normalizeContextPackPeriod(input.period)
  const projectId = clean(input.projectId ?? '', extraSecrets, 64) || null
  const query = clean(input.query ?? '', extraSecrets, MAX_QUERY_CHARS)
  const baseQueryTerms = searchTokens(query).slice(0, 16)
  const numericQueryTerms = [...new Set(query.match(/\d+/g) ?? [])].filter(
    (term) => !baseQueryTerms.includes(term),
  )
  const queryTerms = [...new Set([...baseQueryTerms, ...numericQueryTerms])].slice(0, 24)
  const textHasTerm = (textLower: string, term: string): boolean =>
    /^\d+$/.test(term) ? new RegExp(`(?:^|\\D)${term}(?:\\D|$)`).test(textLower) : textLower.includes(term)
  const sourceCounts: Record<ContextPackSectionId, number> = { handovers: 0, prompts: 0, traces: 0 }

  let countFn: CountFn | null = null
  let tokenizerFailure: string | null = null
  try {
    countFn = await getTokenCountFn()
  } catch (error) {
    tokenizerFailure = `tokenizer unavailable (${TOKENIZER_NAME} ${TOKENIZER_ENCODING}@${TOKENIZER_VERSION}): ${
      error instanceof Error ? error.message : String(error)
    }`
  }
  const measure: CountFn = (text) =>
    countFn ? Math.max(0, Math.trunc(countFn(text))) : Math.max(0, Math.ceil(text.length / 4))
  const tokensMeasured = countFn !== null

  const prepared = input.sources.map((source) => {
    const title = clean(source.title, extraSecrets, MAX_TITLE_CHARS) || source.section
    const body = clean(source.body, extraSecrets, MAX_BODY_CHARS)
    const sourceId = clean(source.id, extraSecrets, 80) || 'item'
    const textLower = `${title} ${body} ${sourceId}`.toLowerCase()
    // R599: match query terms against whole tokens (and numeric values against
    // digit boundaries), not arbitrary substrings. Camel-case and compound
    // identifiers are split into words so inputSchema matches schema and
    // diffDefinitionFields matches diff/definition/field. This stops generic
    // words like "the" or "read" in unrelated titles/bodies from outranking
    // the item that contains the actual query terms.
    const tokenSet = new Set(searchTokens(`${title} ${body} ${sourceId}`))
    const sourceTimestamp = clean(source.timestamp ?? '', extraSecrets, 40) || null
    const importance = typeof source.importance === 'number' && Number.isFinite(source.importance)
      ? clamp(source.importance, 0, 2)
      : 0.5
    return {
      section: source.section,
      id: sourceId,
      title,
      body,
      timestamp: sourceTimestamp,
      timestampMs: timestampMs(sourceTimestamp),
      importance,
      textLower,
      tokenSet,
    }
  })

  const itemMatchesQueryTerm = (
    item: { textLower: string; tokenSet: Set<string> },
    term: string,
  ): boolean =>
    /^\d+$/.test(term) ? textHasTerm(item.textLower, term) : item.tokenSet.has(term)

  const maxTimestampBySection = new Map<ContextPackSectionId, number>()
  for (const item of prepared) {
    const current = maxTimestampBySection.get(item.section)
    if (item.timestampMs !== null && (current === undefined || item.timestampMs > current)) {
      maxTimestampBySection.set(item.section, item.timestampMs)
    }
  }

  const rankedBySection = new Map<
    ContextPackSectionId,
    Array<(typeof prepared)[number] & { overlap: number; score: number }>
  >()
  for (const section of SECTION_ORDER) {
    const maxTimestamp = maxTimestampBySection.get(section)
    const items = prepared.filter((item) => item.section === section)
    sourceCounts[section] = items.length
    // R599: inverse-document-frequency weights inside the section make rare
    // query terms such as "deterministic" and "package" count more than
    // generic words like "the" or "read" that also appear in other items.
    const termWeights = new Map<string, number>()
    for (const term of queryTerms) {
      const documentFrequency = items.filter((item) => itemMatchesQueryTerm(item, term)).length
      termWeights.set(term, Math.log((items.length + 1) / (documentFrequency + 1)) + 0.1)
    }
    const totalTermWeight = [...termWeights.values()].reduce((sum, weight) => sum + weight, 0)
    const scored = items.map((item) => {
      const recency =
        item.timestampMs !== null && maxTimestamp !== undefined
          ? clamp(1 - Math.max(0, maxTimestamp - item.timestampMs) / (30 * 24 * 60 * 60 * 1000), 0, 1)
          : 0
      const matchedWeight = queryTerms.reduce(
        (sum, term) => sum + (itemMatchesQueryTerm(item, term) ? termWeights.get(term)! : 0),
        0,
      )
      const overlap = totalTermWeight > 0 ? matchedWeight / totalTermWeight : 0
      // Query overlap is the strongest ranking signal so a specific request
      // reaches its matching source even when older or less important than
      // recent failures. Importance and recency still break ties.
      const score = Math.round((0.25 * item.importance + 0.25 * recency + 0.65 * overlap) * 10_000) / 10_000
      return { ...item, overlap, score }
    })
    scored.sort(
      (a, b) =>
        b.score - a.score ||
        (b.timestampMs ?? -1) - (a.timestampMs ?? -1) ||
        a.id.localeCompare(b.id) ||
        a.title.localeCompare(b.title),
    )
    rankedBySection.set(section, scored.slice(0, MAX_CANDIDATES_PER_SECTION[section]))
  }

  const sourceTokens = prepared.reduce(
    (sum, item) =>
      sum +
      measure(`- [${item.section}:${item.id}] ${item.timestamp ?? 'unknown-time'} | ${item.title}: ${item.body}`),
    0,
  )

  const headerText = `# Context pack v${CONTEXT_PACK_VERSION} (hard limit ${limit} tokens)`
    + `\nQuery: ${query || '(none)'}`
    + `\nProject: ${projectId ?? '(all)'}`
    + `\nPeriod: ${period}`
    + `\nPriority: adaptive per-source budgets.`
  const headerTokens = measure(headerText)
  const sectionBudgetTokens = Math.max(0, limit - headerTokens)

  const demands = {} as Record<ContextPackSectionId, number>
  const minTokens = {} as Record<ContextPackSectionId, number>
  const budgetTokens = {} as Record<ContextPackSectionId, number>
  const nonEmptySections: ContextPackSectionId[] = []
  for (const section of SECTION_ORDER) {
    const items = rankedBySection.get(section) ?? []
    if (items.length === 0) {
      demands[section] = 0
      minTokens[section] = 0
      budgetTokens[section] = 0
      continue
    }
    nonEmptySections.push(section)
    const top = items.slice(0, 8)
    const topOverlap = Math.max(...top.map((item) => item.overlap))
    const avgOverlap = top.reduce((sum, item) => sum + item.overlap, 0) / top.length
    const querySignal = queryTerms.length > 0 ? clamp(topOverlap * 0.7 + avgOverlap * 0.3, 0, 1) : 0
    const availability = clamp(Math.log1p(items.length) / Math.log1p(80), 0, 1)
    const importance = clamp(top.reduce((sum, item) => sum + Math.min(1, item.importance / 2), 0) / top.length, 0, 1)
    demands[section] = Math.round((0.1 + 0.55 * querySignal + 0.25 * availability + 0.1 * importance) * 10_000) / 10_000
    minTokens[section] = Math.floor(sectionBudgetTokens * CONTEXT_PACK_SECTION_MIN_SHARE[section])
  }

  const minSum = nonEmptySections.reduce((sum, section) => sum + minTokens[section], 0)
  const remainder = Math.max(0, sectionBudgetTokens - minSum)
  const demandSum = nonEmptySections.reduce((sum, section) => sum + demands[section], 0)
  const rawShares = new Map<ContextPackSectionId, number>()
  for (const section of nonEmptySections) {
    const share = demandSum > 0 ? remainder * (demands[section] / demandSum) : remainder / nonEmptySections.length
    rawShares.set(section, minTokens[section] + share)
    budgetTokens[section] = Math.floor(rawShares.get(section)!)
  }
  let distributed = nonEmptySections.reduce((sum, section) => sum + budgetTokens[section], 0)
  const residualOrder = [...nonEmptySections].sort((a, b) => {
    const fracA = rawShares.get(a)! - Math.floor(rawShares.get(a)!)
    const fracB = rawShares.get(b)! - Math.floor(rawShares.get(b)!)
    return fracB - fracA || demands[b] - demands[a] || SECTION_ORDER.indexOf(a) - SECTION_ORDER.indexOf(b)
  })
  for (const section of residualOrder) {
    if (distributed >= Math.min(sectionBudgetTokens, minSum + remainder)) break
    budgetTokens[section] += 1
    distributed += 1
  }
  // Defensive clamp: token arithmetic can never exceed the section budget.
  if (distributed > sectionBudgetTokens) {
    let excess = distributed - sectionBudgetTokens
    for (const section of [...nonEmptySections].reverse()) {
      const take = Math.min(excess, budgetTokens[section])
      budgetTokens[section] -= take
      excess -= take
      if (excess <= 0) break
    }
  }

  const maxSingleSourceTokens = Math.max(1, Math.floor(limit * CONTEXT_PACK_MAX_SINGLE_SOURCE_SHARE))
  const buildLine = (
    item: { section: ContextPackSectionId; id: string; timestamp: string | null; title: string },
    body: string,
  ): string => `- [${item.section}:${item.id}] ${item.timestamp ?? 'unknown-time'} | ${item.title}: ${body}`

  const renderPack = () => {
    const orderedSections = [...SECTION_ORDER].sort(
      (a, b) =>
        budgetTokens[b] - budgetTokens[a] ||
        demands[b] - demands[a] ||
        SECTION_ORDER.indexOf(a) - SECTION_ORDER.indexOf(b),
    )
    const priorityOf = new Map(orderedSections.map((section, index) => [section, index + 1]))
    const sectionInfos: ContextPackSectionInfo[] = SECTION_ORDER.map((id) => ({
      id,
      priority: priorityOf.get(id) ?? SECTION_ORDER.indexOf(id) + 1,
      candidates: sourceCounts[id],
      included: 0,
      clipped: 0,
      tokens: 0,
      minTokens: minTokens[id],
      budgetTokens: budgetTokens[id],
      budgetSharePct:
        sectionBudgetTokens > 0 ? Math.round((budgetTokens[id] / sectionBudgetTokens) * 10_000) / 100 : 0,
      demand: demands[id],
    }))
    const infoById = new Map(sectionInfos.map((info) => [info.id, info]))
    const clipped: ContextPackClippedItem[] = []
    let includedItems = 0
    let packageText = headerText

    for (const section of orderedSections) {
      const items = rankedBySection.get(section) ?? []
      const info = infoById.get(section)!
      const label = SECTION_META[section].label
      const sectionStartTokens = measure(packageText)
      let headingAdded = false
      const fits = (candidateText: string): boolean =>
        measure(candidateText) <= limit &&
        measure(candidateText) - sectionStartTokens <= info.budgetTokens &&
        measure(candidateText) - sectionStartTokens <= sectionBudgetTokens

      for (const item of items) {
        const baseLine = buildLine(item, '')
        const heading = headingAdded ? '' : `\n\n## ${label}`
        const fullLine = buildLine(item, item.body || '(empty)')
        const originalTokens = measure(fullLine)
        const withFull = `${packageText}${heading}\n${fullLine}`
        if (originalTokens <= maxSingleSourceTokens && fits(withFull)) {
          packageText = withFull
          headingAdded = true
          const itemTokens = measure(fullLine)
          info.included += 1
          info.tokens += itemTokens
          includedItems += 1
          continue
        }

        let included = false
        if (item.body) {
          const fixedWithHeading = `${packageText}${heading}\n${baseLine}`
          if (measure(baseLine) <= maxSingleSourceTokens && fits(fixedWithHeading)) {
            let lo = 0
            let hi = item.body.length
            let best = 0
            while (lo <= hi) {
              const mid = Math.floor((lo + hi) / 2)
              const candidateBody = `${item.body.slice(0, mid).trimEnd()}${mid < item.body.length ? '…' : ''}`
              if (!candidateBody.trim()) {
                lo = mid + 1
                continue
              }
              const candidateLine = buildLine(item, candidateBody)
              if (measure(candidateLine) > maxSingleSourceTokens) {
                hi = mid - 1
                continue
              }
              const candidateText = `${packageText}${heading}\n${candidateLine}`
              if (fits(candidateText)) {
                best = mid
                lo = mid + 1
              } else {
                hi = mid - 1
              }
            }
            if (best >= 8) {
              const trimmedBody = `${item.body.slice(0, best).trimEnd()}…`
              const trimmedLine = buildLine(item, trimmedBody)
              const candidateText = `${packageText}${heading}\n${trimmedLine}`
              const includedTokens = measure(trimmedLine)
              if (includedTokens <= maxSingleSourceTokens && fits(candidateText)) {
                packageText = candidateText
                headingAdded = true
                info.included += 1
                info.clipped += 1
                info.tokens += includedTokens
                includedItems += 1
                clipped.push({
                  section,
                  id: item.id,
                  title: item.title,
                  reason: 'trimmed-to-fit',
                  originalTokens,
                  includedTokens,
                  droppedTokens: Math.max(0, originalTokens - includedTokens),
                })
                included = true
              }
            }
          }
        }
        if (!included) {
          info.clipped += 1
          clipped.push({
            section,
            id: item.id,
            title: item.title,
            reason: 'budget',
            originalTokens,
            includedTokens: 0,
            droppedTokens: originalTokens,
          })
        }
      }
    }
    return { packageText, sectionInfos, clipped, includedItems }
  }

  let rendered = renderPack()
  // R599: protect the best-ranked item of a source at very small limits.
  // If that item was dropped for budget and other sources include no items,
  // move their unused budget above the minimum to the highest-demand section
  // and render again. Minimum shares stay intact and no single source can take
  // the whole limit.
  const topItemNeedsBudget = (section: ContextPackSectionId): boolean => {
    const top = rankedBySection.get(section)?.[0]
    if (!top) return false
    const fullLine = buildLine(top, top.body || '(empty)')
    if (measure(fullLine) > maxSingleSourceTokens) return false
    return rendered.clipped.some(
      (entry) =>
        entry.section === section &&
        entry.id === top.id &&
        (entry.reason === 'budget' || (entry.reason === 'trimmed-to-fit' && entry.droppedTokens > 0)),
    )
  }
  const unmet = SECTION_ORDER.filter((section) => rankedBySection.get(section)?.length && topItemNeedsBudget(section))
  if (unmet.length > 0) {
    const recipient = [...unmet].sort(
      (a, b) => demands[b] - demands[a] || SECTION_ORDER.indexOf(a) - SECTION_ORDER.indexOf(b),
    )[0]!
    let moved = 0
    for (const donor of nonEmptySections) {
      if (donor === recipient) continue
      if (demands[donor] >= demands[recipient]) continue
      const spare = Math.max(0, budgetTokens[donor] - minTokens[donor])
      if (spare <= 0) continue
      budgetTokens[donor] -= spare
      budgetTokens[recipient] += spare
      moved += spare
    }
    if (moved > 0) rendered = renderPack()
  }
  let packageText = rendered.packageText
  const { sectionInfos, clipped, includedItems } = rendered

  let usedTokens = measure(packageText)
  let truncated = false
  if (usedTokens > limit) {
    packageText = truncateToTokenLimit(packageText, limit, measure)
    usedTokens = measure(packageText)
    truncated = true
  }
  const hash = createHash('sha256').update(packageText, 'utf8').digest('hex')
  const bytes = Buffer.byteLength(packageText, 'utf8')
  const clippedSections = sectionInfos.filter((info) => info.clipped > 0).length

  return {
    version: 1,
    format: 'mcp-aio/context-pack/v1',
    package: packageText,
    hash,
    bytes,
    chars: packageText.length,
    usedTokens,
    limitTokens: limit,
    remainingTokens: Math.max(0, limit - usedTokens),
    utilizationPct: Math.round((usedTokens / limit) * 10_000) / 100,
    tokenEstimate: tokensMeasured ? `${TOKENIZER_NAME} ${TOKENIZER_ENCODING}` : 'ceil(chars/4)',
    tokensMeasured,
    tokenizer: TOKENIZER_NAME,
    tokenizerEncoding: TOKENIZER_ENCODING,
    tokenizerVersion: TOKENIZER_VERSION,
    ...(tokenizerFailure ? { tokenEstimateReason: `${tokenizerFailure}; used ceil(chars/4) estimate` } : {}),
    query,
    projectId,
    period,
    includedItems,
    candidateItems: prepared.length,
    sourceTokens,
    sections: sectionInfos,
    clippedSections,
    clippedItems: clipped.length,
    clipped,
    sourceCounts,
    truncated,
    allocation: {
      headerTokens,
      sectionBudgetTokens,
      minShare: { ...CONTEXT_PACK_SECTION_MIN_SHARE },
      maxSingleSourceShare: CONTEXT_PACK_MAX_SINGLE_SOURCE_SHARE,
      adaptive: true,
    },
  }
}
