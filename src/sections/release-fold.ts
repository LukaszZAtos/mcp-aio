/*
  One release in CHANGELOG.md can carry hundreds of entries (v0.1.76 has 298).
  Rendering all of them inline made the releases section taller than 250 000 px.
  Ordinary releases stay whole; a huge release keeps its first few entries
  inline and the remaining headings behind one closed <details>.
*/
export interface ReleaseBlockLike {
  kind: string
  text?: string
  items?: string[]
}

export interface ReleaseChangeLike {
  heading: string
  blocks: ReleaseBlockLike[]
}

export const RELEASE_INLINE_MAX_CHARS = 4500
export const RELEASE_INLINE_MAX_COUNT = 3
export const RELEASE_WHOLE_MAX_CHANGES = 8
export const RELEASE_WHOLE_MAX_CHARS = 12000

function blockChars(block: ReleaseBlockLike): number {
  if (typeof block.text === 'string') return block.text.length
  if (Array.isArray(block.items)) return block.items.reduce((sum, item) => sum + item.length, 0)
  return 0
}

export function changeChars(change: ReleaseChangeLike): number {
  return change.heading.length + change.blocks.reduce((sum, block) => sum + blockChars(block), 0)
}

export function totalChangesChars(changes: ReleaseChangeLike[]): number {
  return changes.reduce((sum, change) => sum + changeChars(change), 0)
}

export function splitReleaseChanges<T extends ReleaseChangeLike>(
  changes: T[],
  maxChars = RELEASE_INLINE_MAX_CHARS,
  maxCount = RELEASE_INLINE_MAX_COUNT,
): { inline: T[]; folded: T[] } {
  if (
    changes.length <= RELEASE_WHOLE_MAX_CHANGES &&
    totalChangesChars(changes) <= RELEASE_WHOLE_MAX_CHARS
  ) {
    return { inline: changes, folded: [] }
  }
  const inline: T[] = []
  let chars = 0
  for (const change of changes) {
    const size = changeChars(change)
    if (inline.length > 0 && (inline.length >= maxCount || chars + size > maxChars)) break
    inline.push(change)
    chars += size
  }
  return { inline, folded: changes.slice(inline.length) }
}
