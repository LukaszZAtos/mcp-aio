/**
 * R592: deterministic context pack within one hard token limit.
 *
 * The pack is built from prompt history, handovers and traces. Section priority
 * is fixed (handovers, prompts, traces). Inside one section the newest and most
 * important items come first. Every byte in the package is redacted, the token
 * count uses the same local ceil(chars / 4) estimate as R225, and the final
 * package is checked against the hard limit before it is returned. The hash is
 * SHA-256 of the exact package text, so the same history, traces and limit give
 * the same package and hash without depending on the wall clock.
 */
import { createHash } from 'node:crypto'

import { estimateTokens, tokenizeContext } from './context-optimizer.js'
import { redactText } from './redact.js'

export const CONTEXT_PACK_VERSION = 1
export const CONTEXT_PACK_DEFAULT_LIMIT = 900
export const CONTEXT_PACK_MIN_LIMIT = 200
export const CONTEXT_PACK_MAX_LIMIT = 4000
export const CONTEXT_PACK_PERIODS = ['24h', '7d', '30d', 'all'] as const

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
  priority: number
  candidates: number
  included: number
  clipped: number
  tokens: number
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
  tokenEstimate: 'ceil(chars/4)'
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
}

const SECTION_META: Record<ContextPackSectionId, { priority: number; label: string }> = {
  handovers: { priority: 1, label: 'Handovers' },
  prompts: { priority: 2, label: 'Prompts' },
  traces: { priority: 3, label: 'Traces' },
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

function truncateToTokenLimit(text: string, limit: number): string {
  if (estimateTokens(text) <= limit) return text
  let lo = 0
  let hi = text.length
  while (lo < hi) {
    const mid = Math.ceil((lo + hi) / 2)
    if (estimateTokens(text.slice(0, mid)) <= limit) lo = mid
    else hi = mid - 1
  }
  return text.slice(0, Math.max(0, lo))
}

export function buildContextPack(input: {
  query?: string
  limitTokens: number
  projectId?: string | null
  period?: ContextPackPeriod
  sources: ContextPackSourceItem[]
  extraSecrets?: string[]
}): BuiltContextPack {
  const extraSecrets = input.extraSecrets ?? []
  const limit = normalizeContextPackLimit(input.limitTokens) ?? CONTEXT_PACK_DEFAULT_LIMIT
  const period = normalizeContextPackPeriod(input.period)
  const projectId = clean(input.projectId ?? '', extraSecrets, 64) || null
  const query = clean(input.query ?? '', extraSecrets, MAX_QUERY_CHARS)
  const queryTerms = tokenizeContext(query).slice(0, 16)
  const sourceCounts: Record<ContextPackSectionId, number> = { handovers: 0, prompts: 0, traces: 0 }

  const prepared = input.sources.map((source) => {
    const title = clean(source.title, extraSecrets, MAX_TITLE_CHARS) || source.section
    const body = clean(source.body, extraSecrets, MAX_BODY_CHARS)
    const sourceId = clean(source.id, extraSecrets, 80) || 'item'
    const textLower = `${title} ${body} ${sourceId}`.toLowerCase()
    const matched = queryTerms.filter((term) => textLower.includes(term))
    const overlap = queryTerms.length > 0 ? matched.length / queryTerms.length : 0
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
      overlap,
    }
  })

  const maxTimestampBySection = new Map<ContextPackSectionId, number>()
  for (const item of prepared) {
    const current = maxTimestampBySection.get(item.section)
    if (item.timestampMs !== null && (current === undefined || item.timestampMs > current)) {
      maxTimestampBySection.set(item.section, item.timestampMs)
    }
  }

  const rankedBySection = new Map<ContextPackSectionId, typeof prepared>()
  for (const section of SECTION_ORDER) {
    const maxTimestamp = maxTimestampBySection.get(section)
    const items = prepared.filter((item) => item.section === section)
    sourceCounts[section] = items.length
    const scored = items.map((item) => {
      const recency =
        item.timestampMs !== null && maxTimestamp !== undefined
          ? clamp(1 - Math.max(0, maxTimestamp - item.timestampMs) / (30 * 24 * 60 * 60 * 1000), 0, 1)
          : 0
      const score = Math.round((item.importance + 0.35 * recency + 0.25 * item.overlap) * 10_000) / 10_000
      return { ...item, score }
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
    (sum, item) => sum + estimateTokens(`- [${item.section}:${item.id}] ${item.timestamp ?? 'unknown-time'} | ${item.title}: ${item.body}`),
    0,
  )

  let packageText = `# Context pack v${CONTEXT_PACK_VERSION} (hard limit ${limit} tokens)`
  packageText += `\nQuery: ${query || '(none)'}`
  packageText += `\nProject: ${projectId ?? '(all)'}`
  packageText += `\nPeriod: ${period}`
  packageText += `\nPriority: handovers > prompts > traces; newest and most important first.`

  const sectionInfos: ContextPackSectionInfo[] = SECTION_ORDER.map((id) => ({
    id,
    priority: SECTION_META[id].priority,
    candidates: sourceCounts[id],
    included: 0,
    clipped: 0,
    tokens: 0,
  }))
  const infoById = new Map(sectionInfos.map((info) => [info.id, info]))
  const clipped: ContextPackClippedItem[] = []
  let includedItems = 0

  const buildLine = (item: { section: ContextPackSectionId; id: string; timestamp: string | null; title: string }, body: string): string =>
    `- [${item.section}:${item.id}] ${item.timestamp ?? 'unknown-time'} | ${item.title}: ${body}`

  for (const section of SECTION_ORDER) {
    const items = rankedBySection.get(section) ?? []
    const info = infoById.get(section)!
    const label = SECTION_META[section].label
    let headingAdded = false
    for (const item of items) {
      const baseLine = buildLine(item, '')
      const heading = headingAdded ? '' : `\n\n## ${label}`
      const fullLine = buildLine(item, item.body || '(empty)')
      const withFull = `${packageText}${heading}\n${fullLine}`
      if (estimateTokens(withFull) <= limit) {
        packageText = withFull
        headingAdded = true
        const itemTokens = estimateTokens(fullLine)
        info.included += 1
        info.tokens += itemTokens
        includedItems += 1
        continue
      }

      const originalTokens = estimateTokens(fullLine)
      let included = false
      if (item.body) {
        const fixedWithHeading = `${packageText}${heading}\n${baseLine}`
        if (estimateTokens(fixedWithHeading) <= limit) {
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
            const candidate = buildLine(item, candidateBody)
            if (estimateTokens(`${packageText}${heading}\n${candidate}`) <= limit) {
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
            if (estimateTokens(candidateText) <= limit) {
              packageText = candidateText
              headingAdded = true
              const includedTokens = estimateTokens(trimmedLine)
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

  let usedTokens = estimateTokens(packageText)
  let truncated = false
  if (usedTokens > limit) {
    packageText = truncateToTokenLimit(packageText, limit)
    usedTokens = estimateTokens(packageText)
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
    tokenEstimate: 'ceil(chars/4)',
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
  }
}
