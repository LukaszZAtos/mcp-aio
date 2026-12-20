/**
 * Polish-in-English detector shared by the width proof and its tests.
 *
 * The detector counts Polish diacritics and Polish words that a screenshot can
 * show without diacritics. It must catch real Polish interface text and must
 * not fire on technical text: route names, catalog keys, URLs, ETags, hashes or
 * other identifiers.
 */

export const POLISH_LETTERS = /[ąćęłńóśźżĄĆĘŁŃÓŚŹŻ]/g

/**
 * Polish words a screenshot can show without a single diacritic. The letter
 * count cannot see these, so the run looks for whole words instead.
 */
export const POLISH_WORDS = [
  'abym', 'aby', 'agenta', 'agentow', 'agentami', 'aktualnie', 'aktywny', 'aktywne',
  'analiza', 'analizy', 'analizuj', 'anulowano', 'anulowane', 'archiwum', 'automatycznie',
  'bedzie', 'bede', 'bezpieczenstwo', 'blad', 'bledy', 'brak', 'brana', 'bylo',
  'cala', 'caly', 'celu', 'celow', 'chce', 'chyba', 'ciezar', 'cos', 'czas', 'czasie',
  'czasow', 'czyli', 'dane', 'danych', 'dawaj', 'decyzja', 'decyzje', 'dla', 'dlaczego',
  'dluzej', 'dnia', 'dobre', 'dobrze', 'dodaj', 'dodano', 'dokument', 'dokumenty',
  'dostep', 'dostepne', 'druga', 'drugi', 'drzewo', 'dzialanie', 'dzialania', 'dzis',
  'elegancko', 'etapow', 'flota', 'floty', 'gotowe', 'gotowy', 'historia', 'historie',
  'idealnie', 'informacja', 'informacje', 'innych', 'jesli', 'jest', 'juz', 'kazdy',
  'kierunek', 'kilka', 'kolejce', 'kolejka', 'konsensus', 'kontekst', 'kontekstu',
  'krawedz', 'krawedzi', 'krok', 'kroki', 'ktore', 'ktorego', 'ktory', 'ktorych', 'ktos',
  'limitu', 'linii', 'lista', 'listy', 'mam', 'mapa', 'mapy', 'masz', 'metryka',
  'metryki', 'mial', 'miejsce', 'miesiac', 'misji', 'misja', 'modelu', 'mozna', 'mozliwe',
  'musi', 'musza', 'najlepszy', 'napisane', 'narzedzi', 'narzedzia', 'nastepnie',
  'nazwa', 'nazwy', 'nic', 'nie', 'niej', 'nowa', 'nowe', 'nowy', 'obu', 'ocena',
  'odczyt', 'odczytu', 'odepnij', 'odrzuc', 'odswiez', 'oferty', 'okno', 'opcja', 'opcje',
  'opis', 'opisu', 'ostania', 'ostatni', 'ostatnie', 'panelu', 'pamiec', 'pamieci',
  'paragonem', 'pewne', 'planu', 'planow', 'pliku', 'plikow', 'pobierz', 'podejscie',
  'podglad', 'podsumowanie', 'pokaz', 'pokazuje', 'pole', 'pola', 'polaczenie',
  'pomiar', 'pomocy', 'ponownie', 'popraw', 'potem', 'potrzebne', 'powod', 'powrot',
  'poziom', 'poziomie', 'poziomy', 'praca', 'prace', 'pracuje', 'prawda', 'prawidlowo',
  'proba', 'proby', 'proces', 'procesu', 'procesy', 'przebieg', 'przebiegi',
  'przeciagaj', 'przed', 'przekonany', 'przeliczanie', 'przepustowosc', 'przeszlo',
  'przez', 'przy', 'przypnij', 'przywrocono', 'punkt', 'punkty', 'razem', 'recznie',
  'rekomendacja', 'robota', 'rok', 'roku', 'rozne', 'roznica', 'rozwiazanie',
  'ruch', 'ruszt', 'rytm', 'sa', 'sama', 'serwer', 'serwera', 'serwery', 'sesji',
  'skad', 'skalowanie', 'sklad', 'skutecznosc', 'sledzenie', 'spadek', 'sposob',
  'sprawdz', 'sprezyst', 'srednia', 'stan', 'stanu', 'stary', 'strona', 'strojenie',
  'sukces', 'sukcesem', 'suma', 'swoje', 'szybciej', 'szablony', 'szczegoly', 'szukaj',
  'sciaga', 'sciezka', 'sciezki', 'tablica', 'tabela', 'tabele', 'tak', 'takze',
  'tam', 'tego', 'tej', 'teraz', 'toku', 'trasa', 'trasy', 'trwale',
  'trzeba', 'trzy', 'tryb', 'twoje', 'tylko', 'tytul', 'uczyc', 'udalo', 'ukryj',
  'ulepszenie', 'uruchom', 'ustaw', 'ustawienia', 'uwolnij', 'uwaga', 'warto',
  'wartosc', 'wartosci', 'wezel', 'wezla', 'wezly', 'widac', 'widok', 'wiec',
  'wiecej', 'wlasnie', 'wlacz', 'wolny', 'wpis', 'wpisy', 'wraca', 'wskaznik',
  'wszystkie', 'wszystkich', 'wybierz', 'wybrana', 'wybrane', 'wykonaj', 'wykonane',
  'wylacz', 'wymaga', 'wymagane', 'wynik', 'wyniki', 'wyniku', 'wyslij', 'wyswietl',
  'wyliczono', 'zadan', 'zadania', 'zadanie', 'zadaniami', 'zagrozenie', 'zaktualizowano',
  'zamknij', 'zapisz', 'zapisano', 'zawartosc', 'zawieszonych', 'zbadaj', 'zdarzenie',
  'zdarzenia', 'zeby', 'zeby', 'zgodnie', 'zielony', 'zestaw', 'zestawy', 'zostal',
  'zostanie', 'zostaly', 'zrobione', 'zwiazane', 'zwiekszenie', 'zwrot',
] as const

export interface PolishDetectorOptions {
  /** Words generated from the Polish catalog (`scripts/i18n-pl-words.json`). */
  catalogWords?: readonly string[]
  /** Route identifiers that are navigation data, not interface copy. */
  routeNames?: readonly string[]
}

export interface PolishDetection {
  polishLetters: number
  polishWords: number
  polishSample: string
}

const LANGUAGE_NAMES = new Set([
  'polski',
  'english',
  'deutsch',
  'español',
  'українська',
  'français',
])

function escapeRegExp(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
}

function wordPattern(words: readonly string[]): RegExp {
  return new RegExp(`\\b(${words.map(escapeRegExp).join('|')})\\b`, 'gi')
}

/**
 * True when a whitespace-delimited token is a technical value, not interface
 * copy: a route id, catalog key, URL, ETag, hash, version or other identifier.
 * A real Polish word never hides inside such a token, so masking it cannot
 * weaken the check for interface text.
 */
function isNonUiToken(token: string, ignored: ReadonlySet<string>): boolean {
  if (/^["'][^"']+["']\s*:$/.test(token)) return true
  const core = token.replace(/^[^\p{L}\p{N}]+|[^\p{L}\p{N}]+$/gu, '')
  if (!core) return true
  const lower = core.toLowerCase()
  if (ignored.has(lower) || LANGUAGE_NAMES.has(lower)) return true
  if (/^(https?:|www\.)/i.test(core)) return true
  if (/[._/:@=#?&\\]/.test(core)) return true
  if (/[a-z][A-Z]/.test(core)) return true
  // Versioned names, ETags, hashes and hyphenated identifiers.
  if (core.includes('-') && (/\d/.test(core) || core.length >= 12)) return true
  if (core.length >= 12 && /\d/.test(core) && /[A-Za-z]/.test(core)) return true
  if (core.length >= 16 && /[a-z]/.test(core) && /[A-Z]/.test(core)) return true
  return false
}

/**
 * Mask technical tokens before word matching. Diacritics are counted on the
 * original text, so real Polish letters anywhere visible are still caught.
 */
function interfaceWords(text: string, ignored: ReadonlySet<string>): string {
  return text.replace(/\S+/g, (token) => (isNonUiToken(token, ignored) ? ' '.repeat(token.length) : token))
}

export function detectPolish(text: string, options: PolishDetectorOptions = {}): PolishDetection {
  const ignored = new Set((options.routeNames ?? []).map((name) => name.toLowerCase()))
  const words = interfaceWords(text, ignored)
  const hardMatches = [...words.matchAll(wordPattern(POLISH_WORDS))].map((match) => match[0])
  const catalogMatches = [...words.matchAll(wordPattern(options.catalogWords ?? []))].map((match) => match[0])
  const matches = [...hardMatches, ...catalogMatches]
  return {
    polishLetters: (text.match(POLISH_LETTERS) ?? []).length,
    polishWords: matches.length,
    polishSample: matches.slice(0, 6).join(', '),
  }
}
