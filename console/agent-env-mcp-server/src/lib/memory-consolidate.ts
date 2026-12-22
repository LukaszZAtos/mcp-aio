import type { MemoryRecord } from '../store/memory.js'
import { DUPLICATE_JACCARD_THRESHOLD, factJaccard, isContradictingFact } from '../store/memory-facts.js'

/**
 * R454 / T179: offline memory consolidation report.
 *
 * Reads records from MemoryStore and reports near-duplicate groups, active
 * contradictions, stale notes and superseded chains. It never writes; the tool
 * layer can apply an explicit duplicate group through MemoryStore after a dry
 * run. Pairs are bounded and counts state any truncation.
 */
export const MEMORY_CONSOLIDATE_DEFAULT_STALE_DAYS = 90
export const MEMORY_CONSOLIDATE_MAX_COMPARE_NOTES = 500
export const MEMORY_CONSOLIDATE_MAX_GROUPS = 50
export const MEMORY_CONSOLIDATE_MAX_CONTRADICTIONS = 100
export const MEMORY_CONSOLIDATE_MAX_CHAINS = 100
export const MEMORY_CONSOLIDATE_MAX_STALE = 100
export const MEMORY_CONSOLIDATE_MAX_CHAIN_DEPTH = 50

export interface MemoryConsolidationOptions {
  staleDays?: number
  now?: Date
  limit?: number
}

export interface MemoryDuplicateMember {
  key: string
  similarity: number
  updatedAt: string
  tags: string[]
}

export interface MemoryDuplicateGroup {
  namespace: string
  keepKey: string
  duplicateKeys: string[]
  members: MemoryDuplicateMember[]
  maxSimilarity: number
  minSimilarity: number
}

export interface MemoryContradictionPair {
  leftKey: string
  rightKey: string
  reason: string
  namespace: string
}

export interface MemorySupersededChain {
  startKey: string
  chain: string[]
  terminalKey: string
  terminalActive: boolean
  dangling: boolean
  cycle: boolean
  depth: number
}

export interface MemoryStaleNote {
  key: string
  updatedAt: string
  ageDays: number
  tags: string[]
}

export interface MemoryConsolidationAnalysis {
  generatedAt: string
  staleDays: number
  counts: {
    records: number
    active: number
    superseded: number
    namespaceCount: number
    nearDuplicateGroups: number
    nearDuplicateNotes: number
    contradictions: number
    staleNotes: number
    supersededChains: number
    danglingSuperseded: number
    supersededCycles: number
    maxChainDepth: number
  }
  nearDuplicateGroups: MemoryDuplicateGroup[]
  contradictions: MemoryContradictionPair[]
  supersededChains: MemorySupersededChain[]
  staleNotes: MemoryStaleNote[]
  truncated: {
    comparedNotes: boolean
    nearDuplicateGroups: boolean
    contradictions: boolean
    supersededChains: boolean
    staleNotes: boolean
  }
  limits: {
    compareNotes: number
    groups: number
    contradictions: number
    chains: number
    staleNotes: number
    chainDepth: number
  }
}

function namespaceOf(key: string): string {
  const slash = key.lastIndexOf('/')
  return slash > 0 ? key.slice(0, slash) : ''
}

function chooseKeepKey(left: MemoryRecord, right: MemoryRecord): string {
  if (left.updatedAt !== right.updatedAt) return left.updatedAt > right.updatedAt ? left.key : right.key
  return left.key.localeCompare(right.key) <= 0 ? left.key : right.key
}

export function analyzeMemoryConsolidation(
  records: MemoryRecord[],
  options: MemoryConsolidationOptions = {},
): MemoryConsolidationAnalysis {
  const staleDays = Math.max(1, Math.trunc(options.staleDays ?? MEMORY_CONSOLIDATE_DEFAULT_STALE_DAYS))
  const limit = Math.max(1, Math.min(Math.trunc(options.limit ?? 20), 50))
  const now = options.now ?? new Date()
  const nowMs = now.getTime()
  const generatedAt = now.toISOString()
  const activeAll = records.filter((record) => !record.supersededBy)
  const sortedActive = [...activeAll].sort((a, b) => b.updatedAt.localeCompare(a.updatedAt) || a.key.localeCompare(b.key))
  const comparedNotes = sortedActive.length > MEMORY_CONSOLIDATE_MAX_COMPARE_NOTES
  const active = sortedActive.slice(0, MEMORY_CONSOLIDATE_MAX_COMPARE_NOTES)

  // Near-duplicate groups via union-find inside the same key namespace.
  const parent = new Map<string, string>()
  const find = (key: string): string => {
    let root = parent.get(key) ?? key
    while ((parent.get(root) ?? root) !== root) root = parent.get(root) ?? root
    parent.set(key, root)
    return root
  }
  const union = (a: string, b: string): void => {
    const ra = find(a)
    const rb = find(b)
    if (ra !== rb) parent.set(ra, rb)
  }
  const similarityByPair = new Map<string, number>()
  for (const record of active) if (!parent.has(record.key)) parent.set(record.key, record.key)

  const byNamespace = new Map<string, MemoryRecord[]>()
  for (const record of active) {
    const ns = namespaceOf(record.key)
    const list = byNamespace.get(ns) ?? []
    list.push(record)
    byNamespace.set(ns, list)
  }
  for (const list of byNamespace.values()) {
    for (let i = 0; i < list.length; i += 1) {
      for (let j = i + 1; j < list.length; j += 1) {
        const left = list[i]!
        const right = list[j]!
        const similarity = factJaccard(left.value, right.value)
        if (similarity >= DUPLICATE_JACCARD_THRESHOLD) {
          union(left.key, right.key)
          similarityByPair.set(`${left.key}\u0000${right.key}`, similarity)
          similarityByPair.set(`${right.key}\u0000${left.key}`, similarity)
        }
      }
    }
  }
  const groupsByRoot = new Map<string, MemoryRecord[]>()
  for (const record of active) {
    const root = find(record.key)
    const list = groupsByRoot.get(root) ?? []
    list.push(record)
    groupsByRoot.set(root, list)
  }
  const groups: MemoryDuplicateGroup[] = []
  for (const members of groupsByRoot.values()) {
    if (members.length < 2) continue
    const sortedMembers = [...members].sort(
      (a, b) => b.updatedAt.localeCompare(a.updatedAt) || a.key.localeCompare(b.key),
    )
    const keep = sortedMembers[0]!
    const withSimilarity = sortedMembers.map((member) => ({
      key: member.key,
      similarity: member.key === keep.key ? 1 : (similarityByPair.get(`${keep.key}\u0000${member.key}`) ?? factJaccard(keep.value, member.value)),
      updatedAt: member.updatedAt,
      tags: [...member.tags],
    }))
    const similarities = withSimilarity.filter((m) => m.key !== keep.key).map((m) => m.similarity)
    groups.push({
      namespace: namespaceOf(keep.key),
      keepKey: keep.key,
      duplicateKeys: sortedMembers.slice(1).map((m) => m.key),
      members: withSimilarity,
      maxSimilarity: similarities.length ? Math.max(...similarities) : 1,
      minSimilarity: similarities.length ? Math.min(...similarities) : 1,
    })
  }
  groups.sort((a, b) => b.duplicateKeys.length - a.duplicateKeys.length || a.keepKey.localeCompare(b.keepKey))
  const nearDuplicateGroupsTruncated = groups.length > limit
  const topGroups = groups.slice(0, limit)

  // Active contradictions: same namespace or a shared tag.
  const contradictions: MemoryContradictionPair[] = []
  let contradictionsTruncated = false
  outer: for (let i = 0; i < active.length; i += 1) {
    for (let j = i + 1; j < active.length; j += 1) {
      const left = active[i]!
      const right = active[j]!
      const sharedTag = left.tags.find((tag) => right.tags.includes(tag))
      const sameNamespace = namespaceOf(left.key) === namespaceOf(right.key)
      if (!sameNamespace && !sharedTag) continue
      if (!isContradictingFact(left.value, right.value)) continue
      if (contradictions.length >= MEMORY_CONSOLIDATE_MAX_CONTRADICTIONS) {
        contradictionsTruncated = true
        break outer
      }
      contradictions.push({
        leftKey: left.key,
        rightKey: right.key,
        reason: sameNamespace
          ? `same namespace (${namespaceOf(left.key) || 'root'})`
          : `shared tag (${sharedTag})`,
        namespace: namespaceOf(left.key),
      })
    }
  }

  // Superseded chains and staleness.
  const byKey = new Map(records.map((record) => [record.key, record]))
  const supersededChains: MemorySupersededChain[] = []
  let danglingSuperseded = 0
  let supersededCycles = 0
  let maxChainDepth = 0
  let chainsTruncated = false
  for (const record of records) {
    if (!record.supersededBy) continue
    const chain = [record.key]
    const seen = new Set([record.key])
    let current = record.supersededBy
    let dangling = false
    let cycle = false
    for (let depth = 0; depth < MEMORY_CONSOLIDATE_MAX_CHAIN_DEPTH; depth += 1) {
      if (seen.has(current)) {
        cycle = true
        chain.push(current)
        break
      }
      chain.push(current)
      seen.add(current)
      const next = byKey.get(current)
      if (!next) {
        dangling = true
        break
      }
      if (!next.supersededBy) break
      current = next.supersededBy
    }
    const terminalKey = chain.at(-1) ?? record.key
    const terminalRecord = byKey.get(terminalKey)
    const terminalActive = Boolean(terminalRecord && !terminalRecord.supersededBy)
    const depth = chain.length - 1
    maxChainDepth = Math.max(maxChainDepth, depth)
    if (dangling) danglingSuperseded += 1
    if (cycle) supersededCycles += 1
    if (supersededChains.length >= MEMORY_CONSOLIDATE_MAX_CHAINS) {
      chainsTruncated = true
    } else {
      supersededChains.push({ startKey: record.key, chain, terminalKey, terminalActive, dangling, cycle, depth })
    }
  }

  const staleThreshold = nowMs - staleDays * 86_400_000
  const staleAll = activeAll
    .filter((record) => {
      const updated = Date.parse(record.updatedAt)
      return Number.isFinite(updated) && updated < staleThreshold
    })
    .map((record) => {
      const ageDays = Math.max(0, Math.floor((nowMs - Date.parse(record.updatedAt)) / 86_400_000))
      return { key: record.key, updatedAt: record.updatedAt, ageDays, tags: [...record.tags] }
    })
    .sort((a, b) => b.ageDays - a.ageDays || a.key.localeCompare(b.key))
  const staleNotesTruncated = staleAll.length > MEMORY_CONSOLIDATE_MAX_STALE
  const staleNotes = staleAll.slice(0, MEMORY_CONSOLIDATE_MAX_STALE)

  const namespaces = new Set(records.map((record) => namespaceOf(record.key)))
  const duplicateNoteCount = groups.reduce((sum, group) => sum + group.duplicateKeys.length, 0)
  return {
    generatedAt,
    staleDays,
    counts: {
      records: records.length,
      active: activeAll.length,
      superseded: records.length - activeAll.length,
      namespaceCount: namespaces.size,
      nearDuplicateGroups: groups.length,
      nearDuplicateNotes: duplicateNoteCount,
      contradictions: contradictions.length,
      staleNotes: staleAll.length,
      supersededChains: records.filter((record) => Boolean(record.supersededBy)).length,
      danglingSuperseded,
      supersededCycles,
      maxChainDepth,
    },
    nearDuplicateGroups: topGroups,
    contradictions,
    supersededChains,
    staleNotes,
    truncated: {
      comparedNotes,
      nearDuplicateGroups: nearDuplicateGroupsTruncated,
      contradictions: contradictionsTruncated,
      supersededChains: chainsTruncated,
      staleNotes: staleNotesTruncated,
    },
    limits: {
      compareNotes: MEMORY_CONSOLIDATE_MAX_COMPARE_NOTES,
      groups: limit,
      contradictions: MEMORY_CONSOLIDATE_MAX_CONTRADICTIONS,
      chains: MEMORY_CONSOLIDATE_MAX_CHAINS,
      staleNotes: MEMORY_CONSOLIDATE_MAX_STALE,
      chainDepth: MEMORY_CONSOLIDATE_MAX_CHAIN_DEPTH,
    },
  }
}

export function canChooseKeepKey(records: MemoryRecord[], keepKey: string): boolean {
  return records.some((record) => record.key === keepKey && !record.supersededBy)
}

export { chooseKeepKey }
