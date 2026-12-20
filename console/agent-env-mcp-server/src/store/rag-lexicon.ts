// R359: deterministic, dependency-free term handling for RAG ranking.
// Everything here is offline and pure: plain suffix rules, a small Polish to
// English base-word map and a small set of general English synonym groups.
// No rule keys on a query, an id, a path or a tool name.

import { ragAlias } from '../lib/rag-terms.js'

// i18n-data: Polish to English base-word map (language data, matched offline on the query side only, never sent to the agent).
const POLISH_QUERY_STOPWORDS = ['si\u0119', 'sie']
// A Map avoids inherited Object keys such as `constructor` or `toString`.
const POLISH_TO_ENGLISH = new Map<string, string>(Object.entries({
  // Polish question words and glue that carry no topical signal.
  jak: 'how', gdzie: 'where', co: 'what', czy: 'whether', kto: 'who',
  kiedy: 'when', dlaczego: 'why', jaki: 'what', jaka: 'what', jakie: 'what',
  jakich: 'what', jest: 'be', sa: 'be', s\u0105: 'be',
  dla: 'for', oraz: 'and', lub: 'or', albo: 'or', przez: 'by', przy: 'at',
  // Common nouns and verbs.
  zapisz: 'save', zapisac: 'save', zapisa\u0107: 'save', zapisany: 'save', zapisane: 'save',
  zapisywac: 'save', zapisywa\u0107: 'save', zapisywanie: 'save', zachowaj: 'save',
  notatka: 'note', notatki: 'note', notatke: 'note', notatk\u0119: 'note', notatek: 'note', notatnik: 'note',
  pamiec: 'memory', pami\u0119\u0107: 'memory', pamieci: 'memory', pami\u0119ci: 'memory', pamietac: 'memory', pami\u0119ta\u0107: 'memory',
  plik: 'file', pliku: 'file', pliki: 'file', plikow: 'file', plik\u00f3w: 'file',
  katalog: 'folder', katalogu: 'folder', folder: 'folder', folderu: 'folder',
  ustawienie: 'config', ustawienia: 'config', ustawien: 'config', ustawie\u0144: 'config',
  konfiguracja: 'config', konfiguracji: 'config', konfiguracje: 'config',
  blad: 'error', b\u0142\u0105d: 'error', bledu: 'error', b\u0142\u0119du: 'error', bledy: 'error', b\u0142\u0119dy: 'error', bledow: 'error', b\u0142\u0119d\u00f3w: 'error',
  sprawdz: 'check', sprawd\u017a: 'check', sprawdzic: 'check', sprawdzi\u0107: 'check', sprawdza: 'check',
  sprawdzenie: 'check', sprawdzenia: 'check',
  znajdz: 'find', znajd\u017a: 'find', znalezc: 'find', znale\u017a\u0107: 'find', znajdowanie: 'find',
  szukaj: 'search', szukac: 'search', szuka\u0107: 'search', wyszukaj: 'search', wyszukiwanie: 'search', wyszukiwania: 'search',
  pokaz: 'show', poka\u017c: 'show', pokazac: 'show', pokaza\u0107: 'show', pokazuje: 'show', pokazanie: 'show',
  ostatni: 'latest', ostatnie: 'latest', ostatnia: 'latest', ostatnich: 'latest',
  commit: 'commit', commity: 'commit', commitow: 'commit', commit\u00f3w: 'commit', commita: 'commit',
  repozytorium: 'repository', repozytoria: 'repository', repo: 'repository',
  dokument: 'document', dokumenty: 'document', dokumentacja: 'document', dokumentacji: 'document',
  dokumentow: 'document', dokument\u00f3w: 'document',
  test: 'test', testy: 'test', testow: 'test', test\u00f3w: 'test', testowanie: 'test',
  wersja: 'version', wersji: 'version', wersje: 'version',
  limit: 'limit', limity: 'limit', limitu: 'limit', limitow: 'limit', limit\u00f3w: 'limit',
  rozmiar: 'size', rozmiaru: 'size', rozmiary: 'size',
  czas: 'time', czasu: 'time',
  wiadomosc: 'message', wiadomo\u015b\u0107: 'message', wiadomosci: 'message', wiadomo\u015bci: 'message',
  zadanie: 'task', zadania: 'task', zadan: 'task', zada\u0144: 'task',
  haslo: 'password', has\u0142o: 'password', hasla: 'password', has\u0142a: 'password',
  uzytkownik: 'user', u\u017cytkownik: 'user', uzytkownika: 'user', u\u017cytkownika: 'user',
  narzedzie: 'tool', narz\u0119dzie: 'tool', narzedzia: 'tool', narz\u0119dzia: 'tool', narzedzi: 'tool', narz\u0119dzi: 'tool',
  wylacz: 'disable', wy\u0142\u0105cz: 'disable', wlacz: 'enable', w\u0142\u0105cz: 'enable',
  blokada: 'lock', zablokuj: 'lock', odblokuj: 'unlock',
  usun: 'remove', usu\u0144: 'remove', usuwanie: 'remove', usunac: 'remove', usun\u0105\u0107: 'remove',
  dodaj: 'add', dodawanie: 'add', dodac: 'add', doda\u0107: 'add',
  uruchom: 'run', uruchomic: 'run', uruchomi\u0107: 'run', uruchomienie: 'run',
  zwroc: 'return', zwr\u00f3\u0107: 'return', zwraca: 'return', zwrocic: 'return', zwr\u00f3ci\u0107: 'return',
}))
// i18n-data-end

// General English synonym groups. They expand the query only; indexed text
// keeps its own words, so a list of synonyms in a file cannot inflate a term
// count for the whole group. Groups are general vocabulary pairs, not terms
// tied to a question, a path or a tool.
const ENGLISH_SYNONYM_GROUPS: string[][] = [
  ['latest', 'recent', 'newest'],
  ['const', 'constant', 'define', 'defined', 'definition'],
]

/** Baseline normalisation used since R332: alias + English plural rules. */
export function ragLegacyTerm(term: string): string {
  const aliased = ragAlias(term)
  if (aliased.length > 4 && aliased.endsWith('ies')) return `${aliased.slice(0, -3)}y`
  if (aliased.length > 3 && aliased.endsWith('s') && !aliased.endsWith('ss')) return aliased.slice(0, -1)
  return aliased
}

/** Light suffix stripping without a new dependency (R359). */
export function ragStem(term: string): string {
  let t = term
  if (t.length <= 3) return t
  if (t.endsWith('ies') && t.length > 4) t = `${t.slice(0, -3)}y`
  else if (t.endsWith('sses') && t.length > 5) t = t.slice(0, -2)
  else if (t.endsWith('s') && !t.endsWith('ss') && !t.endsWith('us') && !t.endsWith('is')) t = t.slice(0, -1)
  if (t.length > 5 && t.endsWith('ation')) t = t.slice(0, -5)
  else if (t.length > 5 && t.endsWith('tion')) t = t.slice(0, -3)
  else if (t.length > 5 && t.endsWith('ment')) t = t.slice(0, -4)
  else if (t.length > 5 && t.endsWith('ing')) t = t.slice(0, -3)
  else if (t.length > 4 && t.endsWith('ed')) t = t.slice(0, -2)
  else if (t.length > 5 && t.endsWith('ly')) t = t.slice(0, -2)
  if (t.length > 4 && t.endsWith('e')) t = t.slice(0, -1)
  if (t.length > 3 && /([b-df-hj-np-tv-z])\1$/.test(t) && !/(ll|ss|zz)$/.test(t)) t = t.slice(0, -1)
  return t
}

const SYNONYM_VARIANTS = new Map<string, string[]>()
for (const group of ENGLISH_SYNONYM_GROUPS) {
  const legacyForms = [...new Set(group.map((word) => ragLegacyTerm(word)))]
  const stems = [...new Set(group.map((word) => ragStem(ragAlias(word))))]
  const variants = [...new Set([...legacyForms, ...stems])]
  for (const key of [...legacyForms, ...stems]) SYNONYM_VARIANTS.set(key, variants)
}

/** One raw token of indexed text: legacy alias + plural normalisation. */
export function ragIndexTerm(raw: string): string {
  return ragLegacyTerm(raw)
}

/**
 * Query terms for one raw token: Polish base word mapped to English, then the
 * legacy normalised form plus general synonym variants.
 */
export function ragQueryTermVariants(raw: string): string[] {
  // R359: Polish base words map to English on the query side only, so a
  // Polish question matches English documents and indexed text keeps its words.
  const input = POLISH_TO_ENGLISH.get(raw) ?? raw
  const legacy = ragLegacyTerm(input)
  const out = new Set<string>([legacy])
  const synonyms = SYNONYM_VARIANTS.get(legacy) ?? SYNONYM_VARIANTS.get(ragStem(legacy))
  if (synonyms) for (const synonym of synonyms) out.add(synonym)
  return [...out]
}

/** Query-side function words. They stay in indexed text but do not score. */
export const RAG_QUERY_STOPWORDS: ReadonlySet<string> = new Set([
  'a', 'an', 'and', 'are', 'as', 'at', 'be', 'been', 'being', 'but', 'by', 'can',
  'could', 'did', 'do', 'does', 'done', 'for', 'from', 'had', 'has', 'have', 'how',
  'i', 'if', 'in', 'into', 'is', 'it', 'its', 'may', 'me', 'might', 'must', 'my',
  'no', 'not', 'of', 'on', 'or', 'our', 'shall', 'should', 'than', 'that', 'the',
  'their', 'them', 'then', 'there', 'these', 'they', 'this', 'those', 'to', 'was',
  'we', 'were', 'what', 'when', 'where', 'which', 'who', 'whom', 'whose', 'why',
  'will', 'with', 'would', 'you', 'your', 'whether', ...POLISH_QUERY_STOPWORDS,
])
