import { TOOL_GROUPS } from '../tools/env.js'
import { UPSTREAM_NAME_PATTERN } from './validation.js'

export interface UpstreamToolList {
  readonly name: string
  readonly tools: readonly { readonly name?: unknown }[]
}

export interface UpstreamNameSnapshot {
  upstream: string
  tools: Array<{ index: number; originalName: string; resolvedName: string }>
  skippedTools: Array<{ index: number; reason: 'invalid_name' | 'too_long' | 'collision_limit' }>
}

const toolName = /^[A-Za-z0-9_-]{1,64}$/

/**
 * Resolve the complete set of approved lists together, in ASCII namespace order.
 * Keep tools/list order and positions, including duplicates. The result is JSON
 * data for the probe snapshot, never a mutation of the built-in registry.
 */
export function resolveUpstreamNames(
  lists: readonly UpstreamToolList[],
  additionalReserved: Iterable<string> = [],
): UpstreamNameSnapshot[] {
  const reserved = new Set(TOOL_GROUPS.flatMap(group => group.tools))
  for (const name of additionalReserved) reserved.add(name)
  const ordered = [...lists].sort((a, b) => a.name < b.name ? -1 : a.name > b.name ? 1 : 0)
  return ordered.map(({ name, tools }, position) => {
    if (typeof name !== 'string' || !UPSTREAM_NAME_PATTERN.test(name) || name.includes('__') ||
        ordered[position - 1]?.name === name) {
      throw new Error('Invalid or duplicate upstream namespace')
    }
    const snapshot: UpstreamNameSnapshot = { upstream: name, tools: [], skippedTools: [] }
    tools.forEach((tool, index) => {
      const originalName = tool?.name
      if (typeof originalName !== 'string' || !toolName.test(originalName)) {
        snapshot.skippedTools.push({ index, reason: 'invalid_name' })
        return
      }
      const base = `${name}__${originalName}`
      for (let attempt = 1; attempt <= 99; attempt++) {
        const resolvedName = attempt === 1 ? base : `${base}__${attempt}`
        if (resolvedName.length > 120) {
          snapshot.skippedTools.push({ index, reason: 'too_long' })
          return
        }
        if (reserved.has(resolvedName)) continue
        reserved.add(resolvedName)
        snapshot.tools.push({ index, originalName, resolvedName })
        return
      }
      snapshot.skippedTools.push({ index, reason: 'collision_limit' })
    })
    return snapshot
  })
}
