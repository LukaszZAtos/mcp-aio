/*
  Polska wersja katalogu angielskiego. Ten sam kształt, sprawdzany przez `Copy`
  i ładowany tylko wtedy, gdy wybrano polski.
*/
import { GROUP_COUNTS } from '../chart-data'
import { ISSUES, REPO, TOOL_REF } from '../content'
import { FACTS, MEASURED, RESULTS } from '../facts'
import type { Copy } from './en'

const fmt = (value: number, digits = 0) =>
  value.toLocaleString('pl-PL', { minimumFractionDigits: digits, maximumFractionDigits: digits, useGrouping: true })
const pct = (value: number, digits = 0) => `${fmt(value, digits)}\u00A0%`
const entries = GROUP_COUNTS.reduce((sum, group) => sum + group.tools, 0)
const gatewaySavedPct = Math.round((1 - MEASURED.manifest.gateway.tokens / MEASURED.manifest.full.tokens) * 100)
const date = '15 grudnia 2026'
/* Polish has three plural forms: one (1, 21), few (2–4), many (0, 5–20). */
const plural = (count: number, forms: { one: string; few: string; many: string }) => {
  const n = Math.abs(Math.trunc(count))
  const mod10 = n % 10
  const mod100 = n % 100
  if (mod10 === 1 && mod100 !== 11) return forms.one
  if (mod10 >= 2 && mod10 <= 4 && (mod100 < 12 || mod100 > 14)) return forms.few
  return forms.many
}

export const pl: Copy = {
  meta: {
    title: 'MCP-AIO: najpełniejsze środowisko pracy dla agenta MCP',
    description: `Jeden serwer MCP z ${fmt(FACTS.tools)} narzędziami w ${fmt(FACTS.groups)} grupach: pamięć, umiejętności, pliki, piaskownica, cele, orkiestrator, RAG, hosting Docker i Cloudflare, wnioskowanie oraz konsola z rozliczaniem kosztów i bramą zgody.`,
    locale: 'pl_PL',
    imageAlt: 'Przegląd konsoli MCP-AIO: liczba narzędzi i grup, ostatnie ślady bez błędów oraz audyt efektywności.',
    notFoundTitle: 'Nie znaleziono strony',
  },
  ui: {
    skipToContent: 'Przejdź do treści',
    language: 'Język',
    languageEn: 'Angielski',
    languageDe: 'Niemiecki',
    languageEs: 'Hiszpański',
    languageFr: 'Francuski',
    languageUk: 'Ukraiński',
    languagePl: 'Polski',
    openMenu: 'Otwórz menu',
    closeMenu: 'Zamknij menu',
    mainNav: 'Główna',
    sectionsNav: 'Sekcje',
    homeLabel: 'Strona główna MCP-AIO',
    copy: 'Kopiuj',
    copied: 'Skopiowano',
    yes: 'Tak',
    no: 'Nie',
    screenshotFailed: 'Nie udało się wczytać zrzutu ekranu.',
    screenshotNotLoaded: 'nie wczytano zrzutu ekranu',
    source: 'źródło',
    tokensUnit: 'tokenów',
    date: '15 grudnia 2026',
    keysUnit: 'kluczy',
  },
  brand: {
    name: 'MCP-AIO',
    tagline: 'Najpełniejsze środowisko pracy, jakie może mieć agent MCP',
  },
  nav: {
    items: [
      { id: 'start', label: 'Start w 2 min' },
      { id: 'savings', label: 'Dlaczego się opłaca' },
      { id: 'tools', label: 'Katalog' },
      { id: 'security', label: 'Bezpieczeństwo' },
      { id: 'console', label: 'Konsola' },
      { id: 'inside', label: 'Wnętrze' },
      { id: 'proof', label: 'Dowody' },
      { id: 'install', label: 'Instalacja' },
      { id: 'faq', label: 'Pytania' },
      { id: 'whats-new', label: 'Nowości' },
    ],
    docs: 'Dokumentacja',
    github: 'GitHub',
  },
  shots: {
    overview: {
      alt: 'Przegląd w motywie fosforowym: tabela narzędzi według grup, ostatnie ślady z 0 błędów, streszczenie wykonawcze agenta i konfiguracja klienta MCP dla profilu coding.',
      caption: 'Przegląd: tabela narzędzi według grup, ostatnie ślady z 0 błędów, streszczenie wykonawcze agenta i profil coding, który utrzymuje 40 narzędzi w kontekście.',
    },
  },
  hero: {
    eyebrow: `Serwer MCP · ${fmt(FACTS.tools)} narzędzi w ${fmt(FACTS.groups)} grupach`,
    titleOne: 'Najpełniejsze',
    titleTwo: 'miejsce pracy dla Twojego agenta',
    sub: 'Pamięć, umiejętności, pliki, piaskownica, cele, orkiestrator, RAG, hosting Docker, Cloudflare, wnioskowanie AI i konsola dla człowieka. Jeden serwer MCP, jeden folder na dysku i żadnego abonamentu.',
    primaryLabel: 'Zobacz, dlaczego się opłaca',
    secondaryLabel: `Wszystkie ${fmt(FACTS.tools)} narzędzia`,
    notes: ['Bez opłat za użytkownika', 'Najpierw lokalnie, klucze zostają w środku', 'Wszystko zapisane jako zwykłe pliki'],
    terminalTitle: 'MCP-AIO · jedna sesja',
    terminalAria: 'Przykładowa sesja MCP',
    terminalLines: [
      { text: '$ agent-env-mcp --check', tone: 'cmd' },
      { text: `  narzędzia ${fmt(FACTS.groups)} grup · ${fmt(FACTS.tools)} zarejestrowanych`, tone: 'out' },
      { text: '  przeglądarka gotowa · Chromium 141', tone: 'out' },
      { text: '  docker    gotowy · serwer 27.4', tone: 'out' },
      { text: '> orchestrator_claim_paths', tone: 'call' },
      { text: '  ścieżki 3 · strumień audytu · dzierżawa 30 min', tone: 'out' },
      { text: '> memory_search "deploy backoff"', tone: 'call' },
      { text: '  1 trafienie · klucz dokładny · fragment 190 znaków', tone: 'out' },
      { text: '> test_run runner=vitest', tone: 'call' },
      { text: '  42 zaliczone · 0 nieudanych · kod wyjścia 0', tone: 'out' },
      { text: '> budget_status', tone: 'call' },
      { text: '  17,9\u00A0% z 6,95 USD · prognoza 5,09 USD na 14 dni', tone: 'out' },
    ],
    numbers: [
      { value: String(FACTS.tools), label: 'narzędzi na jednym serwerze' },
      { value: String(FACTS.groups), label: 'grup, od pamięci po audyt' },
      { value: String(FACTS.suites), label: 'zestawów testów' },
      { value: '0', label: 'miejsc lub kluczy na start' },
    ],
  },
  cost: {
    heading: {
      eyebrow: 'Dlaczego się opłaca',
      title: 'Większość czasu agenta pochłaniają cztery koszty',
      sub: 'Czas, pieniądze, kontekst i ryzyko: każdy zmierzony, żaden nie tylko zapewniany.',
    },
    cards: [
      {
        kicker: 'Czas',
        title: 'Wiedza, która nigdy nie zaczyna od zera',
        body: 'Pamięć, umiejętności, cele, wspólny plan i przekazania żyją w jednym folderze. Nowa sesja czyta briefing i kontynuuje tam, gdzie skończyła poprzednia, zamiast na nowo odkrywać projekt.',
        points: [
          'Briefing otwiera sesję z korzeniami, planem, nazwami sekretów, najnowszymi przekazaniami i wspomnieniami pasującymi do celu.',
          'Umiejętności to procedury zapisane raz, z wersjami, różnicami i cofaniem: następny agent czyta kroki, zamiast wyprowadzać je od nowa.',
          'Dwaj agenci na tym samym folderze dzielą tę samą wiedzę, z przypisaniem każdego zapisu i dzierżawami ścieżek zamiast kolizji.',
          'Przekazanie z zrobionym, następnym krokiem i blokadami to najtańsze kontynuowanie, jakie istnieje.',
        ],
      },
      {
        kicker: 'Pieniądze',
        title: 'Mniejsze wydatki na model na każdy ukończony task',
        body: `Każde wywołanie jest śledzone wraz z rozmiarem i szacowanym kosztem, narzędzie budżetu prognozuje kolejne 14 dni, a ${fmt(FACTS.profiles)} profili klienta udostępnia tylko grupy, których sesja potrzebuje. Narzędzia wsparcia wykonują pięć zadań bez klucza i bez sieci.`,
        points: [
          `Profil gateway utrzymuje w kontekście ${fmt(MEASURED.manifest.gateway.tools)} narzędzi: ${fmt(MEASURED.manifest.gateway.tokens)} tokenów wobec ${fmt(MEASURED.manifest.full.tokens)} dla pełnego profilu, o ${pct(gatewaySavedPct)} mniej tokenów schematu na turę.`,
          'Katalogi przycinane przez profile od gateway do pełnego: sesja kodowania nie płaci za grupy, których nie może wywołać.',
          'Pięć lokalnych narzędzi wsparcia — streszczenie, przegląd różnic, wiadomość commita, wyjaśnienie błędu, changelog — nic nie wysyła i nic nie kosztuje.',
          'Jeden proces na Twojej maszynie zastępuje płatne miejsce na pamięć, hosting, podglądy i stronę statusu.',
        ],
      },
      {
        kicker: 'Zasoby',
        title: 'Najsurowszy budżet kontekstu, jaki możesz wymusić',
        body: 'Okno kontekstu to najcenniejsza rzecz, jaką wydaje agent, a każdy wynik płaci się ponownie w każdej kolejnej turze. Narzędzia ograniczają każdy wynik, dziennik śladów zapisuje koszt, a narzędzia budżetu zamieniają wydatki w prognozę.',
        points: [
          'Każdy wynik narzędzia ma limit, z zachowanym początkiem i końcem, więc jeden wymykający się log nie zapełni okna.',
          'usage_report i trace_analyze wskazują najcięższe wywołania, powtarzane wywołania i zmarnowane przez nie tokeny.',
          'Logi procesów to pierścień z kursorem przesunięcia, więc drugi odczyt dopisuje zamiast powtarzać.',
          'Praca w tle ma limity: procesy, znaki logów i zakończone rekordy mają swoje ograniczenia.',
        ],
      },
      {
        kicker: 'Ryzyko',
        title: 'Mniej kluczy, mniej kopii, mniej wypadków',
        body: 'Klucze pozostają zaszyfrowane i nigdy nie trafiają do modelu. Pliki zostają w obszarze roboczym. Zapisy są atomowe. Jeden filtrowany punkt wyjścia redaguje zapisane wartości w wynikach, podpowiedziach, śladach, logach i odpowiedziach API.',
        points: [
          'AES-256-GCM w spoczynku; secret_list odpowiada tylko nazwami i długościami.',
          '{{secret:name}} jest podmieniane wewnątrz procesu, więc klucz API nigdy nie trafia do podpowiedzi.',
          'Ścieżki są rozwiązywane wewnątrz ich korzenia: ścieżki bezwzględne, wyjścia przez .. i dowiązania symboliczne są odrzucane.',
          'Reguły polityk i brama zgody stawiają decyzję człowieka przed ryzykownym wywołaniem.',
        ],
      },
    ],
    stats: [
      { value: `${fmt(FACTS.groups)}`, label: 'grup, które możesz ukryć', note: 'Profil udostępnia tylko grupy potrzebne sesji.' },
      { value: `${fmt(FACTS.profiles)}`, label: 'profili klienta', note: 'gateway, minimal, coding, orchestrator, research, ops i full.' },
      { value: `${pct(gatewaySavedPct)}`, label: 'mniej schematu na turę', note: 'Profil gateway utrzymuje w kontekście zestaw narzędzi gateway zamiast całego katalogu.' },
    ],
    filter: {
      title: 'Przytnij katalog przed pierwszą turą',
      body: `Za definicje narzędzi płaci się przy każdym połączeniu, zanim model przeczyta zadanie. Profil wybiera grupy potrzebne klientowi: Cursor i Claude Code mogą działać na profilu coding, agent badawczy na profilu research, a profil gateway stawia przed resztą cztery meta-narzędzia (tool_search, tool_describe, tool_dispatch, code_mode_exec) oraz submit_feedback.`,
      code: 'MCP_CLIENT_PROFILES = gateway · minimal · coding · orchestrator · research · ops · full',
      after: 'Sesja kodowania płaci za grupy kodowania, a nie za cały katalog.',
    },
    advice: {
      title: 'Co narzędzia budżetu mówią agentowi',
      items: [
        'budget_status pokazuje wydatki względem limitu, a budget_forecast prognozuje kolejne 14 dni na podstawie historii i zaplanowanych zadań.',
        'usage_report wskazuje najcięższe wywołania, powtarzane wywołania i zmarnowane przez nie tokeny.',
        'trace_analyze zamienia opóźnienia, błędy i zużycie tokenów w jedną tabelę na narzędzie.',
        'route_report pokazuje, który model obsłużył każde zadanie i ile kosztowałaby tańsza trasa.',
      ],
    },
  },
  profiles: {
    gateway: { label: 'Gateway', blurb: `${fmt(MEASURED.manifest.gateway.tools)} narzędzi gateway w kontekście, cały katalog za tool_search.` },
    minimal: { label: 'Minimalny', blurb: 'Pamięć, umiejętności, środowisko i źródła. Najmniejszy schemat, jaki ma sens.' },
    coding: { label: 'Kodowanie', blurb: 'Pliki, git, testy, piaskownica, pamięć, umiejętności i artefakty: 40 narzędzi.' },
    orchestrator: { label: 'Orkiestrator', blurb: 'Dzierżawy ścieżek, kontrakty, cele i przekazania dla kilku agentów w jednym folderze.' },
    research: { label: 'Badania', blurb: 'RAG, graf wiedzy, sieć, HTTP, podpowiedzi i źródła, tylko do odczytu.' },
    ops: { label: 'Operacje', blurb: 'Ślady, budżet, przepływy pracy, automatyzacje, SQLite i most MCP.' },
    full: { label: 'Pełny', blurb: 'Każda grupa w rejestrze, bez żadnego filtra.' },
  },
  catalogue: {
    head: {
      eyebrow: 'Katalog',
      title: `${fmt(FACTS.tools)} narzędzi w ${fmt(FACTS.groups)} grupach`,
      sub: 'Każda grupa, każda liczba, każdy profil klienta i za co płaci przed zadaniem.',
      note: `Rejestr wymienia ${fmt(entries)} pozycji, bo trzy narzędzia należą do dwóch grup; ${fmt(FACTS.tools)} to liczba odrębnych narzędzi.`,
    },
    compare: {
      title: 'Ten sam serwer w siedmiu rozmiarach',
      sub: 'Każdy profil klienta decyduje, za jaką część katalogu sesja płaci, zanim przeczyta zadanie.',
      note: `Zmierzone na żywym tools/list dla ${MEASURED.ref}, ${date}, serwerowym tokenizatorem gpt-tokenizer r50k_base (lekki BPE ładowany leniwie) — tym samym, którego używa dziennik śladów. Wszystkie ${fmt(FACTS.profiles)} profile są dostarczane z serwerem; profil filtruje katalog i nie uruchamia drugiego serwera. Gateway, coding, orchestrator, ops i full mogą zapisywać; minimal i research otwierają się tylko do odczytu.`,
      chartTitle: 'Waga tools/list według profilu, w szacowanych tokenach',
      logNote: 'skala logarytmiczna · jedna odpowiedź tools/list · źródło ·',
      tableCaption: `Narzędzia, grupy i szacowane tokeny tools/list na turę dla wszystkich siedmiu profili klienta, zmierzone ${date}.`,
      columns: { profile: 'Profil', tools: 'Narzędzia', groups: 'Grupy', tokens: 'Tokeny', saved: 'Oszczędność' },
      source: { label: 'console/docs/proof-agent-ux/gateway.md', href: `${REPO}/blob/main/console/docs/proof-agent-ux/gateway.md` },
    },
    searchLabel: 'Szukaj w grupach narzędzi',
    searchPlaceholder: `Szukaj w ${fmt(FACTS.groups)} grupach`,
    profileFilterAria: 'Filtruj według profilu klienta',
    all: 'Wszystkie',
    summary: (shown: number, groups: number, count: number, meta?: { label: string; access: 'read' | 'write' }) =>
      `${fmt(shown)} z ${fmt(groups)} grup · ${fmt(count)} ${plural(count, { one: 'pozycja grupy', few: 'pozycje grup', many: 'pozycji grup' })}${meta ? ` · profil ${meta.label.toLowerCase()}, ${meta.access === 'read' ? 'tylko odczyt' : 'odczyt i zapis'}` : ''}`,
    showAll: (groups: number) => `Pokaż wszystkie (${fmt(groups)})`,
    noMatch: (query: string) => `Żadna grupa nie pasuje do „${query}”. Spróbuj: pamięć, git, hosting lub audyt.`,
    selection: {
      heading: 'Wybór właściwego narzędzia',
      intro: `tool_search na ${fmt(MEASURED.selection.queries)} realistycznych poleceniach (30 po polsku, 30 po angielsku), zmierzone w profilu gateway.`,
      chartTitle: `Jakość wyboru narzędzi w ${fmt(MEASURED.selection.queries)} zapytaniach`,
      bars: [
        { label: 'top-1', value: MEASURED.selection.top1, display: pct(MEASURED.selection.top1, 1), tone: 'brand' as const },
        { label: 'top-3', value: MEASURED.selection.top3, display: pct(MEASURED.selection.top3, 1), tone: 'proof' as const },
        { label: 'MRR', value: MEASURED.selection.mrr * 100, display: fmt(MEASURED.selection.mrr, 3), tone: 'amber' as const },
      ],
      note: 'MRR to średnia ranga odwrotna w skali 0–1; jej słupek korzysta z osi 0–100. źródło ·',
      tableCaption: `Trafność tool_search w ${fmt(MEASURED.selection.queries)} zapytaniach, raport R2, zmierzone ${date}.`,
      columns: { measure: 'Miara', result: 'Wynik' },
      rows: [
        { label: 'trafność top-1', value: `${pct(MEASURED.selection.top1, 1)} (${fmt(MEASURED.selection.hitsTop1)} z ${fmt(MEASURED.selection.queries)})` },
        { label: 'trafność top-3', value: `${pct(MEASURED.selection.top3, 1)} (${fmt(MEASURED.selection.hitsTop3)} z ${fmt(MEASURED.selection.queries)})` },
        { label: 'MRR', value: `${fmt(MEASURED.selection.mrr, 3)} (${fmt(MEASURED.selection.rawMrr, 4)} surowo)` },
        { label: 'zapytania bez wyniku', value: fmt(MEASURED.selection.zeroResult) },
      ],
      source: { label: 'console/docs/proof-agent-ux/surface.md', href: `${REPO}/blob/main/console/docs/proof-agent-ux/surface.md` },
    },
    limits: {
      heading: 'Dwa limity, które się trzymają',
      charsLabel: 'znaków na wynik',
      charsNote: `Około ${fmt(MEASURED.resultCap.tokens)} tokenów, ${pct(Math.round((MEASURED.resultCap.tokens / MEASURED.window) * 100))} okna 200k. Początek i koniec są zachowane.`,
      groupsLabel: 'grup w profilu coding',
      groupsNote: 'Każde narzędzie, po które sięga sesja kodowania, i nic, czego nie może wywołać.',
    },
    reference: {
      linkLabel: 'Dokumentacja katalogu',
      suffix: ' opisuje każde narzędzie, argument i wynik.',
    },
    results: {
      eyebrow: 'Wyniki i błędy · 0.1.64',
      title: 'Zwarte wyniki, czytelniejsze błędy',
      sub: `${fmt(RESULTS.tools)} często używanych narzędzi odczytu i listy domyślnie zwraca zwarte wiersze decyzyjne. Liczba tokenów wyników spada o ${pct(RESULTS.reductionPct, 1)}, z ${fmt(RESULTS.fullTokens)} do ${fmt(RESULTS.compactTokens)}, a detail: "full" nadal zwraca pełny ładunek.`,
      statValue: pct(RESULTS.reductionPct, 1),
      statLabel: 'mniej tokenów wyników',
      statNote: `${fmt(RESULTS.fullTokens)} → ${fmt(RESULTS.compactTokens)} tokenów w ${fmt(RESULTS.tools)} narzędziach odczytu/listy.`,
      points: [
        {
          title: 'Zwarte wiersze domyślnie, pełne na żądanie',
          body: 'Jedenaście narzędzi odczytu i listy zachowuje w każdym wierszu stabilne identyfikatory oraz nazwę/tytuł i status; detail: "full" zwraca poprzedni pełny ładunek.',
        },
        {
          title: 'Błędy niosą podpowiedź',
          body: 'Każdy błąd zachowuje kod i dodaje podpowiedź z krokiem naprawy; walidacja schematu wskazuje pole, typ i dozwolone wartości.',
        },
        {
          title: 'Elicitation prosi o jeden brakujący parametr',
          body: 'Klient z obsługą elicitation, który pominie jeden wymagany parametr odczytu, dostaje jeden formularz input_required (memory_get.key, fs_read.path, goal_get.goalId, handover_read.id, skill_read.name); pozostali klienci dostają błąd INVALID_ARGUMENTS z podpowiedzią.',
        },
        {
          title: 'Paginacja kursorowa',
          body: 'Narzędzia listy przyjmują cursor i limit oraz zwracają najwyższego poziomu nextCursor (null na ostatniej stronie) i wspólny obiekt pagination; dotychczasowe offset i limit nadal działają.',
        },
      ],
      chartTitle: `Tokeny wyników w ${fmt(RESULTS.tools)} narzędziach odczytu/listy: pełny ładunek kontra zwarty domyślny`,
      chartNote: `szacowane tokeny, ceil(znaki / 4) · źródło · console/docs/proof-agent-ux/results.md · results.json · ${date}`,
      bars: [
        { label: 'Pełny', value: RESULTS.fullTokens, display: fmt(RESULTS.fullTokens), tone: 'faint' as const },
        { label: 'Zwarty', value: RESULTS.compactTokens, display: fmt(RESULTS.compactTokens), tone: 'proof' as const },
      ],
      tableCaption: `Tokeny wyników dla ${fmt(RESULTS.tools)} zmierzonych narzędzi odczytu/listy, pełny ładunek kontra zwarty domyślny, zmierzone ${date}.`,
      rows: [
        { label: 'Zmierzone narzędzia odczytu/listy', value: fmt(RESULTS.tools) },
        { label: 'Tokeny pełnego ładunku', value: fmt(RESULTS.fullTokens) },
        { label: 'Tokeny zwartego domyślnego', value: fmt(RESULTS.compactTokens) },
        { label: 'Zaoszczędzone tokeny', value: `${pct(RESULTS.reductionPct, 1)} (${fmt(RESULTS.savedTokens)})` },
      ],
      source: {
        label: 'źródło ·',
        links: [
          { label: 'console/docs/proof-agent-ux/results.md', href: `${REPO}/blob/main/console/docs/proof-agent-ux/results.md` },
          { label: 'console/docs/proof-agent-ux/results.json', href: `${REPO}/blob/main/console/docs/proof-agent-ux/results.json` },
          { label: 'console/docs/operator-runbook.md §40', href: `${REPO}/blob/main/console/docs/operator-runbook.md` },
        ],
      },
    },
    groupBars: {
      heading: 'Narzędzia według grupy',
      intro: `Wszystkie ${fmt(FACTS.groups)} grup w rejestrze, od największej. Trzy narzędzia należą do dwóch grup, więc słupki sumują się do ${fmt(entries)} pozycji dla ${fmt(FACTS.tools)} odrębnych narzędzi.`,
      chartTitle: `Liczba narzędzi w każdej z ${fmt(FACTS.groups)} grup`,
    },
    groups: [
      { id: 'environment', name: 'Środowisko' },
      { id: 'memory', name: 'Pamięć' },
      { id: 'skills', name: 'Umiejętności' },
      { id: 'evolution', name: 'Ewolucja' },
      { id: 'graph', name: 'Graf' },
      { id: 'governance', name: 'Ład' },
      { id: 'audit', name: 'Audyt' },
      { id: 'product', name: 'Produkt' },
      { id: 'sources', name: 'Źródła' },
      { id: 'tasks', name: 'Zadania' },
      { id: 'agent_self', name: 'Agent o sobie' },
      { id: 'agents', name: 'Agenci' },
      { id: 'secrets', name: 'Sekrety' },
      { id: 'http', name: 'HTTP' },
      { id: 'web', name: 'Sieć' },
      { id: 'files', name: 'Pliki' },
      { id: 'git', name: 'Git' },
      { id: 'pr', name: 'PR' },
      { id: 'deploy', name: 'Wdrożenia' },
      { id: 'test', name: 'Testy' },
      { id: 'outcomes', name: 'Rezultaty' },
      { id: 'reflections', name: 'Refleksje' },
      { id: 'promotion', name: 'Promocja' },
      { id: 'trajectory', name: 'Trajektorie' },
      { id: 'evaluation', name: 'Ewaluacja' },
      { id: 'routing', name: 'Routing' },
      { id: 'budget', name: 'Budżet' },
      { id: 'optimization_advice', name: 'Porady optymalizacyjne' },
      { id: 'sqlite', name: 'SQLite' },
      { id: 'mcp_bridge', name: 'Most MCP' },
      { id: 'inference', name: 'Wnioskowanie' },
      { id: 'automations', name: 'Automatyzacje' },
      { id: 'sandbox', name: 'Piaskownica' },
      { id: 'traces', name: 'Ślady' },
      { id: 'handovers', name: 'Przekazania' },
      { id: 'tokens', name: 'Tokeny' },
      { id: 'apps', name: 'Aplikacje' },
      { id: 'cloudflare', name: 'Cloudflare' },
      { id: 'browser', name: 'Przeglądarka' },
      { id: 'rag', name: 'RAG' },
      { id: 'workflows', name: 'Przepływy pracy' },
      { id: 'prompts', name: 'Podpowiedzi' },
      { id: 'processes', name: 'Procesy' },
      { id: 'orchestrator', name: 'Orkiestrator' },
      { id: 'dojo_scheduler', name: 'Harmonogram Dojo' },
      { id: 'gateway', name: 'Gateway' },
      { id: 'goals', name: 'Cele' },
      { id: 'optimization_journal', name: 'Dziennik optymalizacji' },
      { id: 'mcp_apps', name: 'Aplikacje MCP' },
      { id: 'artifacts', name: 'Artefakty' },
      { id: 'discovery', name: 'Odkrywanie' },
      { id: 'feedback', name: 'Zgłoszenia' },
    ],
  },
  diagrams: {
    oneServer: {
      title: 'Siedem profili klienta, jeden serwer',
      desc: `Gateway, minimal, coding, orchestrator, research, ops i full to nazwy profili na jednym połączeniu. Każdy profil wybiera grupy, które sesja może wywołać. Wszystkie siedem kończą na tym samym serwerze, który odpowiada ${fmt(FACTS.tools)} narzędziami w ${fmt(FACTS.groups)} grupach.`,
      server: 'Jeden serwer',
      tools: `${fmt(FACTS.tools)} narzędzi`,
      groups: `${fmt(FACTS.groups)} grup`,
      folder: 'jeden folder',
      caption: `Nazwy profili i dostęp z \`src/profile-data.ts\`; liczby z \`src/facts.ts\`, sprawdzone względem rejestru w wersji ${FACTS.version}. Profil filtruje katalog; nigdy nie uruchamia drugiego serwera.`,
    },
  },
  inside: {
    heading: {
      eyebrow: 'Wnętrze konsoli',
      title: 'Osiem motywów, sześć języków, jeden zestaw tokenów',
      sub: 'Żaden widok konsoli nie nazywa koloru ani słowa; jedno i drugie pochodzi z magazynu.',
    },
    themes: {
      title: 'Motyw to zestaw kolorów, a nie warstwa farby',
      sub: 'Osiem palet, cztery pary kontrastu i zestaw 81, który nie przepuszcza poniżej progu.',
      foldTitle: 'Tabela motywów · 8 wierszy',
      required: 'tekst na tle 4,5:1 · przygaszony tekst na powierzchni 4,5:1 · akcent na tle 4,5:1 · akcent na powierzchni 3:1',
      columns: { theme: 'Motyw', accent: 'Akcent', contrast: 'Kontrast' },
      defaultLabel: 'domyślny',
      looks: {
        phosphor: 'Terminal retro: czarne szkło, pomarańczowy fosfor, linie skanowania',
        paper: 'Jasny i minimalistyczny: białe karty, atramentowy tekst',
        graphite: 'Ciemny szary z chłodnym niebieskim akcentem',
        sand: 'Ciepły beż i brąz, wygodne w świetle dziennym',
        nord: 'Zimny niebiesko-szary w stylu północnym',
        contrast: 'Czerń i biel z wyrazistymi sygnałami, dla słabego wzroku',
        solarized: 'Solarized Light: kremowy papier, morski atrament',
        pastel: 'Miękki róż i fiolet, przygaszony kontrast',
      },
      note: 'Zestaw 82 skanuje potem każdą linię w console/src i przerywa przy wariancie dark:, odcieniu palety, dowolnej klasie koloru lub zaszytym kolorze wykresu. Istnieje jeden wyjątek: próbki podglądu, które muszą pokazać inny motyw przed jego wybraniem.',
      source: { label: 'console/docs/themes.md', href: `${REPO}/blob/main/console/docs/themes.md` },
    },
    languages: {
      title: 'Domyślnie polski, sześć języków w konsoli',
      subInline: 'Jeden katalog na język, 7 827 kluczy, przełączanie bez przeładowania.',
      stats: [
        { value: '7 827', label: 'kluczy w każdym katalogu', note: 'pl.ts jest listą kluczy; en.ts, de.ts, es.ts, uk.ts i fr.ts mają po tyle samo, 7 827 kluczy.' },
        { value: '6', label: 'aktywnych języków', note: 'pl, en, de, es, uk i fr są podłączone w console/src/lib/i18n.ts.' },
        { value: '50', label: 'tras konsoli', note: 'Wszystkie 50 tras sprawdzono przy 375/768/1024/1440 px w sześciu językach: 0 przepełnień, 0 polskiego tekstu po angielsku i 0 uwag układu 18 grudnia 2026.' },
        { value: '14', label: 'polskich liter w kodzie', note: 'Jeden plik, src/server/trace-prompt-optimizer.ts. Lista zaległości pozwala im maleć, nigdy rosnąć.' },
      ],
      keysHeading: 'Klucze w każdym aktywnym katalogu',
      keysChartTitle: 'Klucze tłumaczeń w każdym aktywnym katalogu',
      keysFoldTitle: 'Tabela kluczy · 8 wierszy',
      keysTableCaption: 'Klucze według aktywnego katalogu i trasy, które je czytają',
      keysTableHeaders: { measure: 'Miara', value: 'Wartość' },
      keysIn: (id: string) => `kluczy w ${id}.ts`,
      consoleRoutes: 'tras konsoli',
      polishLetters: 'polskich liter w kodzie',
      points: [
        { title: 'Bez przeładowania', body: 'Ustawienia → Język, wiersz w panelu bocznym i ekran logowania przełączają język. Aplikacja ustawia go przed renderowaniem drzewa i ponownie renderuje każdy widok.' },
        { title: 'Tekst serwera też podąża', body: 'console/src/server/i18n-server.ts wybiera ?lang, potem Accept-Language, a na końcu polski, dla pl, en, de, es, uk i fr. Seedowane rekordy demonstracyjne i tekst serwera odpowiadają w tym języku.' },
        { title: 'Liczby mnogie i daty przez Intl', body: 'plural() wybiera formę przez Intl.PluralRules, a formatNumber, formatDate i formatRelative używają pl-PL, en-GB, de-DE, es-ES, uk-UA lub fr-FR, więc stopka tabeli i oś wykresu są zgodne.' },
        { title: 'Francuski dołącza w formie grzecznościowej', body: 'Francuski („vous”) jest szóstym katalogiem w console/src/lib/locales/fr.ts, z przełącznikiem języka, ?lang=fr i bieżącym audytem 50 tras w console/docs/proof-i18n/widths.md.' },
      ],
      sources: [
        { label: 'console/src/lib/i18n.ts', href: `${REPO}/blob/main/console/src/lib/i18n.ts` },
        { label: 'console/docs/proof-i18n/uk/audit.md', href: `${REPO}/blob/main/console/docs/proof-i18n/uk/audit.md` },
        { label: 'console/docs/proof-i18n/fr/audit.md', href: `${REPO}/blob/main/console/docs/proof-i18n/fr/audit.md` },
        { label: 'console/docs/proof-i18n/widths.md', href: `${REPO}/blob/main/console/docs/proof-i18n/widths.md` },
        { label: 'console/docs/i18n-backlog.json', href: `${REPO}/blob/main/console/docs/i18n-backlog.json` },
      ],
    },
  },
  footer: {
    blurb: 'Serwer MCP i konsola, które dają agentowi kodującemu pamięć, umiejętności, pliki, piaskownicę, cele, hosting i ścieżkę audytu, z widokiem dla człowieka, który to obserwuje.',
    columns: [
      {
        title: 'Produkt',
        links: [
          { label: 'Dlaczego się opłaca', href: '/#savings' },
          { label: `${fmt(FACTS.tools)} narzędzi`, href: '/#tools' },
          { label: 'Bezpieczeństwo', href: '/#security' },
          { label: 'Konsola', href: '/#console' },
          { label: 'Instalacja', href: '/#install' },
          { label: 'Pytania', href: '/#faq' },
        ],
      },
      {
        title: 'Wnętrze',
        links: [
          { label: 'Sterowanie agentami', href: '/#agents' },
          { label: 'Motywy i języki', href: '/#inside' },
          { label: 'Dowody', href: '/#proof' },
          { label: 'Wydania', href: '/#whats-new' },
        ],
      },
      {
        title: 'Dokumentacja',
        links: [
          { label: 'README konsoli', href: TOOL_REF },
          { label: 'Architektura', href: `${REPO}/blob/main/docs/all-in-one-plan.md` },
          { label: 'Historia zmian', href: `${REPO}/blob/main/console/CHANGELOG.md` },
          { label: 'Rozwiązywanie problemów', href: TOOL_REF },
        ],
      },
      {
        title: 'Repozytorium',
        links: [
          { label: 'mcp-aio na GitHubie', href: REPO },
          { label: 'Zgłoszenia', href: ISSUES },
          { label: 'Licencja MIT', href: `${REPO}/blob/main/LICENSE` },
        ],
      },
    ],
    legal: '© 2026 MCP-AIO · licencja MIT · Serwer, konsola i ta strona mieszkają w repozytorium mcp-aio.',
    versionLine: (page: string, product: string) => `ta strona opisuje wersję ${page} · produkt: ${product}`,
  },
  catalogSearch: {
    eyebrow: 'Przeszukaj katalog',
    title: 'Znajdź narzędzie bez podłączania serwera',
    sub: 'Przeglądarka czyta prawdziwy snapshot z repozytorium. Wybierz grupę albo wpisz, czego szukasz; nazwy i opisy zostają po angielsku, bo tak dostarcza je serwer.',
    open: 'Otwórz wyszukiwanie katalogu',
    openHint: 'Indeks narzędzi ładuje się dopiero po kliknięciu.',
    loading: 'Wczytywanie indeksu narzędzi…',
  },
  faq: {
    heading: {
      eyebrow: 'Pytania',
      title: 'Pytania zadawane przed pierwszą instalacją',
      sub: 'Klucze, koszt, dane, hosty i limity, z odpowiedziami takimi, jakie daje repozytorium.',
    },
    items: [
      {
        q: 'Czy potrzebuję klucza API na start?',
        a: 'Nie. Zainstaluj pakiet, zarejestruj go w swoim hoście i każde lokalne narzędzie działa: pliki, pamięć, umiejętności, git, testy, SQLite i piaskownica. Pięć narzędzi wsparcia — streszczenie, przegląd różnic, wiadomość commita, wyjaśnienie błędu i changelog — odpowiada na podstawie podanego tekstu, bez klucza i bez sieci. Klucz jest potrzebny tylko do wnioskowania i funkcji wywołujących model.',
      },
      {
        q: 'Czy pakiet jest na npm?',
        a: 'Jeszcze nie. Zbuduj go w repozytorium przez npm pack i zainstaluj archiwum tar, jak pokazują trzy kroki powyżej. Zainstalowana kopia działa z własnego node_modules, więc nigdy nie sięga z powrotem do checkoutu.',
      },
      {
        q: 'Które hosty z nim działają?',
        a: 'Działają wszystkie dwadzieścia hostów z console/docs/hosts, w tym Claude Code, Cursor, VS Code i Kiro.',
      },
      {
        q: 'Gdzie mieszkają moje dane?',
        a: 'W jednym folderze, AGENT_ENV_HOME. Stan to JSON i SQLite, umiejętności to foldery z plikiem SKILL.md, sekrety to zaszyfrowane pliki z uprawnieniami 0600. Nic nie chowa się w bazie, której nie możesz przeczytać: ls, diff, tar i rm działają na tym wszystkim.',
      },
      {
        q: 'Ile kosztuje uruchomienie?',
        a: 'Licencja to MIT, bez miejsc, abonamentu i planu hostowanego. Płacisz za model, którego już używasz, a narzędzia budżetu mierzą, ograniczają i prognozują te wydatki, zanim Cię zaskoczą. Lokalne narzędzia wsparcia nie kosztują nic.',
      },
      {
        q: 'Czy dwaj agenci mogą dzielić jeden folder?',
        a: 'Tak. Obaj czytają tę samą pamięć, umiejętności, cele i przekazania, a każdy zapis zapisuje agenta i sesję. Dzierżawa ścieżki trzyma dwóch agentów z dala od tych samych plików, kontrakt ustala interfejs, zanim którykolwiek napisze kod, a przekazanie oddaje pracę z zrobionym, następnym krokiem i blokadami.',
      },
      {
        q: 'Czy Docker albo przeglądarka są wymagane?',
        a: 'Nie. Docker jest potrzebny tylko dla narzędzi hostingu app_*, przeglądarka z rodziny Chromium tylko dla browser_*, a token Cloudflare tylko dla Pages. Wszystko inne działa na samym Node.',
      },
      {
        q: 'Jak to jest testowane?',
        a: `${fmt(FACTS.suites)} zestawów testów uruchamia serwer i konsolę przeciw tymczasowemu domowi, więc prawdziwe dane nigdy nie są ruszane. Osobne zadania używają prawdziwego Dockera i prawdziwego Chromium. CI uruchamia te same zestawy przy każdym pushu do main.`,
      },
      {
        q: 'Jak utrzymać mały kontekst?',
        a: `Wybierz profil klienta: coding utrzymuje ${fmt(MEASURED.manifest.coding.tools)} narzędzi z ${fmt(MEASURED.manifest.coding.groups)} grup w kontekście, gateway utrzymuje ${fmt(MEASURED.manifest.gateway.tools)} narzędzi zamiast ${fmt(MEASURED.manifest.full.tools)}. Każdy wynik ma też limit, więc jeden długi log nie wypełni okna.`,
      },
      {
        q: 'Jakie są limity?',
        a: 'Powiedziane wprost w sekcji Dowody: piaskownica jest odizolowana polityką, a nie hiperwizorem; wyszukiwanie RAG korzysta z indeksu leksykalnego z tokenizacją świadomą kodu i mierzy medianę 67,38 ms na 393 plikach i 5367 fragmentach na zamrożonym zestawie 40 pytań; przeglądarka czyta jedną stronę na wywołanie; Pages było testowane wobec lokalnego zastępnika, a nie prawdziwego konta.',
      },
    ],
    noAnswerPrefix: 'Brak odpowiedzi tutaj?',
    issueLabel: 'Otwórz zgłoszenie',
    noAnswerSuffix: 'i odpowiedź trafi do tej listy.',
  },
  notFound: {
    eyebrow: 'Błąd 404',
    title: 'Nie ma takiego narzędzia',
    sub: 'Adres nie pasuje do żadnej strony. Mógł się zmienić albo w linku jest literówka.',
    primaryLabel: 'Wróć na stronę główną',
    secondaryLabel: 'Przeczytaj dokumentację',
    expectedLabel: 'oczekiwano',
    pageToken: 'strona',
    gotLabel: 'otrzymano',
    undefinedToken: 'undefined',
    lookingPrefix: 'Szukasz czegoś na stronie? ',
    separator: ', ',
    conjunction: ' i ',
    suffix: ' są o jedno kliknięcie.',
    links: [
      { href: '/#tools', label: 'katalog narzędzi' },
      { href: '/#install', label: 'kroki instalacji' },
      { href: '/#faq', label: 'pytania' },
    ],
  },
}
