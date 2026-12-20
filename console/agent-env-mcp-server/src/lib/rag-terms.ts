/** Canonical abbreviations used both by retrieval and by context ranking. */
export function ragAlias(term: string): string {
  if (term === 'maximum') return 'max'
  if (term === 'minimum') return 'min'
  return term
}
