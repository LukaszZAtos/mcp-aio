// English words for the Polish demo seeds.
//
// The stores keep their Polish seed records exactly as they are: the Polish
// product shows them unchanged. A request in English asks the console API for
// `lang=en`, and this module swaps the seeded human text for English on the way
// out. Lookup is by the exact string, so a number, an id or a hash never
// changes. A seeded string with no entry here stays Polish, which is why the
// render proof is the check, not a grep.

export type SeedLang = 'pl' | 'en'

const ENGLISH: Record<string, string> = {
  'Nadmierne uprawnienia "Lethal Trifecta" w strumieniu roboczym agenta backend-core':
    'Excessive "Lethal Trifecta" permissions in the backend-core agent workstream',
  'Agent Workstream: claude-backend (Architekt Backend & MCP)':
    'Agent workstream: claude-backend (backend architect and MCP)',
  'Zatwierdzanie nowych hashy SHA-256 i zdejmowanie kwarantanny ze zmienionego serwera MCP (Re-pin) wymaga zgody operatora.':
    'Approving new SHA-256 hashes and lifting the quarantine of a changed MCP server (a re-pin) needs the operator to agree.',
}

const lookup = (text: string): string => ENGLISH[text] ?? text

/**
 * A copy of `value` with every seeded Polish string translated. Only exact
 * matches change; objects, arrays and primitive fields are walked in place.
 */
export function localizeSeed<T>(value: T, lang: SeedLang): T {
  if (lang !== 'en') return value
  if (typeof value === 'string') return lookup(value) as unknown as T
  if (Array.isArray(value)) return value.map((item) => localizeSeed(item, lang)) as unknown as T
  if (value && typeof value === 'object') {
    const out: Record<string, unknown> = {}
    for (const [key, item] of Object.entries(value as Record<string, unknown>)) {
      out[key] = localizeSeed(item, lang)
    }
    return out as unknown as T
  }
  return value
}

/** The English for one seeded string, for code that needs a single value. */
export function seedText(text: string, lang: SeedLang): string {
  return lang === 'en' ? lookup(text) : text
}
