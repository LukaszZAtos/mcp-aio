import type { MemorySearchCopy } from './memory-search-en'

export const memorySearchPl: MemorySearchCopy = {
  eyebrow: 'Pami\u0119\u0107 i wyszukiwanie',
  title: 'Notatki, kt\u00f3re wracaj\u0105, gdy ich potrzebujesz',
  sub: (toolCount, profileCount, totalProfiles, group) =>
    `${toolCount} narz\u0119dzi w grupie ${group} zapisuje, wyszukuje, listuje i konsoliduje notatki. ${profileCount} z ${totalProfiles} profili klienta listuje je bezpo\u015brednio; profil gateway si\u0119ga po nie przez tool_search i tool_dispatch.`,
  demo: {
    title: 'Pytanie wchodzi. Zapisany fakt wraca.',
    questionBadge: 'pytanie',
    question: 'Gdzie le\u017cy runbook kopii zapasowej?',
    queryLabel: 'szukanie',
    query: 'memory_search("gdzie runbook kopii")',
    hitBadge: 'trafienie memory_search \u2192 memory_get',
    noteKey: 'r344/profile-coding/notes/runbook',
    noteValue: 'The backup runbook lives in docs/runbook.md and restores from the nightly archive.',
    caption: 'Zapisana notatka pochodzi z testu przestrzeni nazw R461 w console/tests/state.test.ts; pytanie i \u015bcie\u017cka wyszukiwania s\u0105 przyk\u0142adowe.',
  },
  cards: {
    saveTitle: 'Zapisz notatk\u0119',
    saveBody: (keyMax, valueMax, tagsMax, tagMax) =>
      `memory_set zapisuje notatk\u0119 pod hierarchicznym kluczem (do ${keyMax} znak\u00f3w) z warto\u015bci\u0105 do ${valueMax} znak\u00f3w i maksymalnie ${tagsMax} tagami po ${tagMax} znak\u00f3w ka\u017cdy. mode to overwrite albo append; memory_get zwraca ca\u0142\u0105 notatk\u0119 po kluczu.`,
    searchTitle: 'Znajd\u017a notatk\u0119 po s\u0142owach',
    searchBody: (excerptChars, excerptBefore, defaultLimit, maxLimit) =>
      `memory_search sprawdza klucze, tagi i warto\u015bci bez rozr\u00f3\u017cniania wielko\u015bci liter. Pe\u0142ne dopasowanie zapytania daje 10 w kluczu, 6 w tagach i 5 w warto\u015bci; ka\u017cde s\u0142owo dodaje 4, 3 lub 2. Trafienie zwraca wycinek ${excerptChars} znak\u00f3w zaczynaj\u0105cy si\u0119 do ${excerptBefore} znak\u00f3w przed dopasowaniem, domy\u015blnie ${defaultLimit} trafie\u0144 na stron\u0119 i maksymalnie ${maxLimit}; zast\u0105pione notatki s\u0105 ukryte, dop\u00f3ki includeSuperseded nie jest true.`,
    recallTitle: 'Przypomnij sobie bez dok\u0142adnych s\u0142\u00f3w',
    recallBody: (dim, cosine, questions, paraphrase, ragProfiles, ragGroup) =>
      `memory_search potrzebuje wsp\u00f3lnego s\u0142owa. rag_search (grupa ${ragGroup}, listuj\u0105 ${ragProfiles}) dodaje lokaln\u0105 \u015bcie\u017ck\u0119 wektorow\u0105: ${dim}-wymiarowy embedder int8 haszuje s\u0142owa, trigramy znak\u00f3w, bigramy s\u0142\u00f3w i s\u0142ownik polsko-angielski, a potem miesza wynik leksykalny z kosinusem wektorowym. Trafienie tylko wektorowe wymaga kosinusa co najmniej ${cosine} i wsp\u00f3lnego trigramu. Zamro\u017cony zestaw ${questions} pyta\u0144 sprawdza recall@1 i recall@5; drugi zestaw dodaje ${paraphrase} pyta\u0144 parafrazowanych.`,
    recallLimit: 'To nie jest model j\u0119zykowy: trafienie wymaga wsp\u00f3lnego s\u0142owa, n-gramu znak\u00f3w lub terminu ze s\u0142ownika. Lokalny embedder dzia\u0142a offline bez wywo\u0142ania sieciowego.',
  },
  isolation: {
    title: 'Jeden profil trzyma w\u0142asne notatki',
    body: '\u015acie\u017cka nadrz\u0119dna przed ostatnim uko\u015bnikiem to przestrze\u0144 nazw notatki. Deduplikacja i zast\u0119powanie por\u00f3wnuj\u0105 notatki tylko w tej samej przestrzeni nazw, wi\u0119c notatka jednego profilu nigdy nie nadpisuje ani nie wycofuje notatki innego. Listowanie z prefix pokazuje tylko jeden profil.',
    keysLabel: 'Ten sam fakt, dwie \u015bcie\u017cki profilu',
    gatewayKey: 'r344/profile-gateway/notes/runbook',
    codingKey: 'r344/profile-coding/notes/runbook',
    sameFact: 'Zapis tego samego zdania pod oboma kluczami tworzy dwie notatki i nie rusza pierwszej.',
    profilesLabel: 'Profile, kt\u00f3re listuj\u0105 narz\u0119dzia pami\u0119ci',
    gateway: (reachTools) => `gateway nie ma bezpo\u015bredniego narz\u0119dzia pami\u0119ci; si\u0119ga po nie przez ${reachTools}.`,
    listPrefix: 'memory_list z prefix "r344/profile-coding" zwraca tylko notatki tego profilu.',
  },
  statsTitle: 'Liczby z kodu serwera',
  stats: {
    tools: 'Narz\u0119dzia pami\u0119ci \u00b7 grupa',
    profiles: 'Profile listuj\u0105ce je bezpo\u015brednio',
    keyMax: 'Maksymalna d\u0142ugo\u015b\u0107 klucza (znaki)',
    valueMax: 'Maksymalna warto\u015b\u0107 notatki (znaki)',
    tags: 'Tagi na notatk\u0119 \u00b7 znak\u00f3w ka\u017cdy',
    duplicate: 'Pr\u00f3g prawie duplikat\u00f3w (Jaccard)',
    searchLimit: 'Trafienia wyszukiwania domy\u015blnie / maks.',
    listLimit: 'Wiersze listy domy\u015blnie / maks.',
    ragChunks: 'Maksimum fragment\u00f3w indeksu RAG',
    ragBytes: 'Maksimum bajt\u00f3w RAG tekst / wektor',
    vectorDim: 'Lokalne wymiary wektora (int8)',
    vectorCosine: 'Minimalny kosinus, trafienie tylko wektorowe',
    frozenSet: 'Zamro\u017cone pytania recall + parafrazy',
    gate: 'Minimum recall@1 / recall@5',
    latency: 'Mediana / p95 maks. recall (ms)',
  },
  statsNote: (version, reachTools) =>
    `Odczytane ze schemat\u00f3w narz\u0119dzi, magazyn\u00f3w i konfiguracji bramki recall w v${version} przez scripts/memory-data.mjs. Profil gateway nie ma bezpo\u015bredniego narz\u0119dzia pami\u0119ci; si\u0119ga po nie przez ${reachTools}.`,
  sourceLabel: '\u0179r\u00f3d\u0142a',
}
