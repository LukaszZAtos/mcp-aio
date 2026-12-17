import type { ReactNode } from 'react'

import type { AgentInteractionEntry } from '../types'

export interface HighlightColorSlot {
  markClass: string
  chipClass: string
  swatchClass: string
}

export const SEARCH_HIGHLIGHT_SLOT: HighlightColorSlot = {
  markClass: 'bg-amber-200/85 dark:bg-amber-500/35 text-slate-950 dark:text-amber-100 rounded-xs px-0.5',
  chipClass:
    'bg-amber-50 dark:bg-amber-950/50 border-amber-300 dark:border-amber-700 text-amber-900 dark:text-amber-200',
  swatchClass: 'bg-amber-500',
}

export const PHRASE_HIGHLIGHT_PALETTE: readonly HighlightColorSlot[] = [
  {
    markClass: 'bg-sky-200/90 dark:bg-sky-500/35 text-slate-950 dark:text-sky-100 rounded-xs px-0.5',
    chipClass: 'bg-sky-50 dark:bg-sky-950/50 border-sky-300 dark:border-sky-700 text-sky-900 dark:text-sky-200',
    swatchClass: 'bg-sky-500',
  },
  {
    markClass:
      'bg-emerald-200/90 dark:bg-emerald-500/35 text-slate-950 dark:text-emerald-100 rounded-xs px-0.5',
    chipClass:
      'bg-emerald-50 dark:bg-emerald-950/50 border-emerald-300 dark:border-emerald-700 text-emerald-900 dark:text-emerald-200',
    swatchClass: 'bg-emerald-500',
  },
  {
    markClass: 'bg-violet-200/90 dark:bg-violet-500/35 text-slate-950 dark:text-violet-100 rounded-xs px-0.5',
    chipClass:
      'bg-violet-50 dark:bg-violet-950/50 border-violet-300 dark:border-violet-700 text-violet-900 dark:text-violet-200',
    swatchClass: 'bg-violet-500',
  },
  {
    markClass: 'bg-rose-200/90 dark:bg-rose-500/35 text-slate-950 dark:text-rose-100 rounded-xs px-0.5',
    chipClass:
      'bg-rose-50 dark:bg-rose-950/50 border-rose-300 dark:border-rose-700 text-rose-900 dark:text-rose-200',
    swatchClass: 'bg-rose-500',
  },
  {
    markClass: 'bg-orange-200/90 dark:bg-orange-500/35 text-slate-950 dark:text-orange-100 rounded-xs px-0.5',
    chipClass:
      'bg-orange-50 dark:bg-orange-950/50 border-orange-300 dark:border-orange-700 text-orange-900 dark:text-orange-200',
    swatchClass: 'bg-orange-500',
  },
] as const

export function getPhraseColorSlot(phraseIndex: number): HighlightColorSlot {
  const safeIdx = Math.abs(phraseIndex) % PHRASE_HIGHLIGHT_PALETTE.length
  return PHRASE_HIGHLIGHT_PALETTE[safeIdx]!
}

function normalizeFoldChar(ch: string): string {
  if (ch === 'ł' || ch === 'Ł') return 'l'
  return ch
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
}

export function foldDiacritics(input: string): string {
  return input
    .replace(/ł/g, 'l')
    .replace(/Ł/g, 'l')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .trim()
}

export function countPhraseOccurrencesInText(text: string, phrase: string): number {
  const needle = foldDiacritics(phrase)
  if (!text || needle.length < 2) return 0
  const haystack = foldDiacritics(text)
  let count = 0
  let from = 0
  while (from < haystack.length && count < 64) {
    const idx = haystack.indexOf(needle, from)
    if (idx === -1) break
    count += 1
    from = idx + needle.length
  }
  return count
}

export function buildEntryHighlightableHaystack(entry: AgentInteractionEntry): string {
  return [
    entry.fromAgent,
    entry.toAgent ?? '',
    entry.tool ?? '',
    entry.content,
    entry.argsSummary ?? '',
    entry.tags.join(' '),
    entry.sharedMemoryKeys.join(' '),
    entry.partitionPaths.join(' '),
  ].join(' ')
}

export function countEntryPhraseHits(entry: AgentInteractionEntry, phrases: string[]): number {
  if (phrases.length === 0) return 0
  const haystack = buildEntryHighlightableHaystack(entry)
  let total = 0
  for (const phrase of phrases) {
    total += countPhraseOccurrencesInText(haystack, phrase)
  }
  return total
}

interface HighlightToken {
  folded: string
  markClass: string
  priority: number
}

/**
 * Diacritic-aware, ReDoS-safe, pure-React multi-phrase highlighter (zero raw HTML).
 * Custom operator watch phrases get distinct color slots; active global search terms use amber.
 */
export function renderMultiHighlightedText(
  text: string,
  searchTerms: string[] | undefined,
  customPhrases: string[],
  highlightEnabled: boolean,
): ReactNode {
  if (!text || !highlightEnabled) return text

  const tokenMap = new Map<string, HighlightToken>()

  // Custom highlight phrases take priority and distinct color slots
  customPhrases.slice(0, 12).forEach((phrase, idx) => {
    const folded = foldDiacritics(phrase)
    if (folded.length < 2) return
    if (!tokenMap.has(folded)) {
      tokenMap.set(folded, {
        folded,
        markClass: getPhraseColorSlot(idx).markClass,
        priority: 2,
      })
    }
  })

  // Global search query terms use amber highlight slot
  for (const rawTerm of (searchTerms ?? []).slice(0, 10)) {
    const folded = foldDiacritics(rawTerm)
    if (folded.length < 2) continue
    if (!tokenMap.has(folded)) {
      tokenMap.set(folded, {
        folded,
        markClass: SEARCH_HIGHLIGHT_SLOT.markClass,
        priority: 1,
      })
    }
  }

  const tokens = Array.from(tokenMap.values()).sort(
    (a, b) => b.folded.length - a.folded.length || b.priority - a.priority,
  )
  if (tokens.length === 0) return text

  // Build UTF-16 index map between folded string and original text
  let foldedText = ''
  const origIndexMap: number[] = []
  for (let i = 0; i < text.length; i += 1) {
    const piece = normalizeFoldChar(text[i]!)
    for (let j = 0; j < piece.length; j += 1) {
      foldedText += piece[j]
      origIndexMap.push(i)
    }
  }

  interface MatchSpan {
    start: number
    end: number
    markClass: string
    priority: number
  }

  const spans: MatchSpan[] = []
  for (const token of tokens) {
    let from = 0
    let hits = 0
    while (from < foldedText.length && hits < 28) {
      const idx = foldedText.indexOf(token.folded, from)
      if (idx === -1) break
      const origStart = origIndexMap[idx] ?? 0
      const endMappedIdx = idx + token.folded.length - 1
      const origEnd = (origIndexMap[endMappedIdx] ?? origStart) + 1
      spans.push({
        start: origStart,
        end: origEnd,
        markClass: token.markClass,
        priority: token.priority,
      })
      from = idx + token.folded.length
      hits += 1
    }
  }

  if (spans.length === 0) return text

  // Sort by start asc, then priority desc, then longer match first
  spans.sort((a, b) => a.start - b.start || b.priority - a.priority || b.end - a.end)

  // Greedily pick non-overlapping spans (higher-priority / longer custom phrases win overlaps)
  const chosen: MatchSpan[] = []
  let lastEnd = 0
  for (const sp of spans) {
    if (sp.start < lastEnd) continue
    chosen.push(sp)
    lastEnd = sp.end
  }

  const nodes: ReactNode[] = []
  let cursor = 0
  for (let i = 0; i < chosen.length; i += 1) {
    const sp = chosen[i]!
    if (sp.start > cursor) {
      nodes.push(text.slice(cursor, sp.start))
    }
    nodes.push(
      <mark key={`mhl-${i}-${sp.start}`} className={sp.markClass}>
        {text.slice(sp.start, sp.end)}
      </mark>,
    )
    cursor = sp.end
  }
  if (cursor < text.length) {
    nodes.push(text.slice(cursor))
  }
  return nodes
}
