const aliases = new Map<string, string>()
for (const group of [
  'memory note notes pamiec pamieci notatka notatke notatki',
  'set save store remember zapisz zapamietaj',
  'get read fetch retrieve odczytaj pobierz przeczytaj',
  'search find lookup szukaj wyszukaj znajdz',
  'list show display pokaz wyswietl wypisz liste',
  'remove delete usun skasuj', 'create add new dodaj utworz stworz',
  'task tasks todo zadanie zadania zadan', 'run execute start uruchom wykonaj',
  'fs file files filesystem plik pliki pliku plikow',
  'write edit modify edytuj zmien', 'log history historie historia',
  'git repository repo repozytorium commit commits commitow',
  'branch branches galaz galezie', 'diff changes zmiany roznice',
  'workflow workflows przeplyw', 'skill skills umiejetnosc umiejetnosci',
  'browser przegladarka przegladarce', 'screenshot zrzut',
  'open otworz', 'cron schedule harmonogram zaplanuj',
  'snapshot backup kopia kopie migawke', 'restore przywroc',
  'graph graf grafie', 'process processes procesy procesow',
  'secret secrets sekret sekrety', 'handover przekazanie',
  'workspace environment srodowisko srodowiska', 'status stan sprawdz',
]) {
  const words = group.split(' ')
  for (const word of words) aliases.set(word, words[0]!)
}

function words(text: string) {
  return text.toLowerCase().normalize('NFD').replace(/\p{M}/gu, '').replaceAll('ł', 'l')
    .match(/[\p{L}\p{N}]+/gu) ?? []
}

function concepts(tokens: string[]) {
  return new Set(tokens.map(word => aliases.get(word) ?? word))
}

/** Rank only the entries already admitted by the caller's catalog and group filters. */
export function toolScorer(query: string) {
  const q = query.trim().toLowerCase()
  const terms = words(q).filter(word => word.length > 1 && !['the','and','for','from','with','to','my','do','na','mi','jak'].includes(word))
  const wanted = concepts(terms)
  return (name: string, text: string) => {
    if (!q) return 1
    if (name.toLowerCase() === q) return 10000
    const names = words(name)
    const keys = concepts(names)
    const catalog = concepts(words(text))
    let score = name.toLowerCase().includes(q) ? 80 : text.toLowerCase().includes(q) ? 10 : 0
    let matches = 0
    for (const term of wanted) {
      if (keys.has(term)) score += 30
      else if (catalog.has(term)) score += 4
      else continue
      matches++
    }
    if (matches && matches === wanted.size) score += 25
    return score + names.filter(word => terms.includes(word)).length * 5
  }
}
