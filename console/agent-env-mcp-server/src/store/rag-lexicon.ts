// R359: deterministic, dependency-free term handling for RAG ranking.
// Everything here is offline and pure: plain suffix rules, a small Polish to
// English base-word map and a small set of general English synonym groups.
// No rule keys on a query, an id, a path or a tool name.

import { ragAlias } from '../lib/rag-terms.js'

// i18n-data: Polish to English base-word map (language data, matched offline on the query side only, never sent to the agent).
const POLISH_QUERY_STOPWORDS = ['się', 'sie']
// A Map avoids inherited Object keys such as `constructor` or `toString`.
const POLISH_TO_ENGLISH = new Map<string, string>(Object.entries({
  // Polish question words and glue that carry no topical signal.
  jak: 'how', gdzie: 'where', co: 'what', czy: 'whether', kto: 'who',
  kiedy: 'when', dlaczego: 'why', jaki: 'what', jaka: 'what', jakie: 'what',
  jakich: 'what', jest: 'be', sa: 'be', są: 'be',
  dla: 'for', oraz: 'and', lub: 'or', albo: 'or', przez: 'by', przy: 'at',
  // Common nouns and verbs.
  zapisz: 'save', zapisac: 'save', zapisać: 'save', zapisany: 'save', zapisane: 'save',
  zapisywac: 'save', zapisywać: 'save', zapisywanie: 'save', zachowaj: 'save',
  notatka: 'note', notatki: 'note', notatke: 'note', notatkę: 'note', notatek: 'note', notatnik: 'note',
  pamiec: 'memory', pamięć: 'memory', pamieci: 'memory', pamięci: 'memory', pamietac: 'memory', pamiętać: 'memory',
  plik: 'file', pliku: 'file', pliki: 'file', plikow: 'file', plików: 'file',
  katalog: 'folder', katalogu: 'folder', folder: 'folder', folderu: 'folder',
  ustawienie: 'config', ustawienia: 'config', ustawien: 'config', ustawień: 'config',
  konfiguracja: 'config', konfiguracji: 'config', konfiguracje: 'config',
  blad: 'error', błąd: 'error', bledu: 'error', błędu: 'error', bledy: 'error', błędy: 'error', bledow: 'error', błędów: 'error',
  sprawdz: 'check', sprawdź: 'check', sprawdzic: 'check', sprawdzić: 'check', sprawdza: 'check',
  sprawdzenie: 'check', sprawdzenia: 'check',
  znajdz: 'find', znajdź: 'find', znalezc: 'find', znaleźć: 'find', znajdowanie: 'find',
  szukaj: 'search', szukac: 'search', szukać: 'search', wyszukaj: 'search', wyszukiwanie: 'search', wyszukiwania: 'search',
  pokaz: 'show', pokaż: 'show', pokazac: 'show', pokazać: 'show', pokazuje: 'show', pokazanie: 'show',
  ostatni: 'latest', ostatnie: 'latest', ostatnia: 'latest', ostatnich: 'latest',
  commit: 'commit', commity: 'commit', commitow: 'commit', commitów: 'commit', commita: 'commit',
  repozytorium: 'repository', repozytoria: 'repository', repo: 'repository',
  dokument: 'document', dokumenty: 'document', dokumentacja: 'document', dokumentacji: 'document',
  dokumentow: 'document', dokumentów: 'document',
  test: 'test', testy: 'test', testow: 'test', testów: 'test', testowanie: 'test',
  wersja: 'version', wersji: 'version', wersje: 'version',
  limit: 'limit', limity: 'limit', limitu: 'limit', limitow: 'limit', limitów: 'limit',
  rozmiar: 'size', rozmiaru: 'size', rozmiary: 'size',
  czas: 'time', czasu: 'time',
  wiadomosc: 'message', wiadomość: 'message', wiadomosci: 'message', wiadomości: 'message',
  zadanie: 'task', zadania: 'task', zadan: 'task', zadań: 'task',
  haslo: 'password', hasło: 'password', hasla: 'password', hasła: 'password',
  uzytkownik: 'user', użytkownik: 'user', uzytkownika: 'user', użytkownika: 'user',
  narzedzie: 'tool', narzędzie: 'tool', narzedzia: 'tool', narzędzia: 'tool', narzedzi: 'tool', narzędzi: 'tool',
  wylacz: 'disable', wyłącz: 'disable', wlacz: 'enable', włącz: 'enable',
  blokada: 'lock', zablokuj: 'lock', odblokuj: 'unlock',
  usun: 'remove', usuń: 'remove', usuwanie: 'remove', usunac: 'remove', usunąć: 'remove',
  dodaj: 'add', dodawanie: 'add', dodac: 'add', dodać: 'add',
  uruchom: 'run', uruchomic: 'run', uruchomić: 'run', uruchomienie: 'run',
  zwroc: 'return', zwróć: 'return', zwraca: 'return', zwrocic: 'return', zwrócić: 'return',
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
