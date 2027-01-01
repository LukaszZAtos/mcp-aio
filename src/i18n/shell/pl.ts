/*
  First-screen copy for PL. Keep this module small: it is the only
  language copy in the initial JavaScript closure. Below-the-fold copy is
  loaded on demand from the lazy copy chunks.
*/
import type { ShellCopy } from './en'
import { ISSUES, REPO, TOOL_REF } from '../../content'
import { FACTS, MEASURED } from '../../shell-facts'

const fmt = (value: number, digits = 0) =>
  value.toLocaleString('pl-PL', { minimumFractionDigits: digits, maximumFractionDigits: digits, useGrouping: true })


export const shellPl: ShellCopy = {
  meta: {
    title: 'MCP-AIO: najpełniejsze środowisko pracy dla agenta MCP',
    description: `Jeden serwer MCP z ${fmt(FACTS.tools)} narz\u0119dziami w ${fmt(FACTS.groups)} grupach, 53 tras konsoli, 52 widok\u00f3w i 9 246 kluczy t\u0142umacze\u0144: pami\u0119\u0107, umiej\u0119tno\u015bci, pliki, piaskownica, cele, orkiestrator, RAG, hosting Docker i Cloudflare, wnioskowanie oraz konsola z rozliczaniem koszt\u00f3w i bram\u0105 zgody.`,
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
      { id: 'memory-search', label: 'Pami\u0119\u0107' },
      { id: 'new-features', label: 'Nowe' },
      { id: 'security', label: 'Bezpieczeństwo' },
      { id: 'console', label: 'Konsola' },
      { id: 'inside', label: 'Wnętrze' },
      { id: 'proof', label: 'Dowody' },
      { id: 'verified', label: 'Zweryfikowane' },
      { id: 'install', label: 'Instalacja' },
      { id: 'faq', label: 'Pytania' },
      { id: 'auto-update', label: 'Automatyczne aktualizacje' },
      { id: 'whats-new', label: 'Nowości' },
    ],
    docs: 'Dokumentacja',
    github: 'GitHub',
    more: 'Wi\u0119cej',
  },
  shots: {
    overview: {
      alt: 'Przegląd w motywie fosforowym: tabela narzędzi według grup, ostatnie ślady z 0 błędów, streszczenie wykonawcze agenta i konfiguracja klienta MCP dla profilu coding.',
      caption: `Przegląd: tabela narzędzi według grup, ostatnie ślady z 0 błędów, streszczenie wykonawcze agenta i profil coding, który utrzymuje ${fmt(MEASURED.manifest.coding.tools)} narzędzi w kontekście.`,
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
          { label: 'Federacja', href: '/#federation' },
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
}

