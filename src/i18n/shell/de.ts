/*
  First-screen copy for DE. Keep this module small: it is the only
  language copy in the initial JavaScript closure. Below-the-fold copy is
  loaded on demand from the lazy copy chunks.
*/
import type { ShellCopy } from './en'
import { ISSUES, REPO, TOOL_REF } from '../../content'
import { FACTS, MEASURED } from '../../shell-facts'

const fmt = (value: number, digits = 0) =>
  value.toLocaleString('de-DE', { minimumFractionDigits: digits, maximumFractionDigits: digits })


export const shellDe: ShellCopy = {
  meta: {
    title: 'MCP-AIO: die vollständigste Arbeitsumgebung für einen MCP-Agenten',
    description: `Ein MCP-Server mit ${FACTS.tools} Werkzeugen in ${FACTS.groups} Gruppen, 53 Konsolenrouten, 52 Ansichten und 9 246 Übersetzungsschlüssel: Gedächtnis, Skills, Dateien, eine Sandbox, Ziele, Orchestrator, RAG, Docker- und Cloudflare-Hosting, Inferenz und eine Konsole mit Kostenzuordnung und Zustimmungsgate.`,
    locale: 'de_DE',
    imageAlt: 'Die MCP-AIO-Konsolenübersicht: Werkzeug- und Gruppenzahlen, aktuelle Traces ohne Fehler und das Effizienzaudit.',
    notFoundTitle: 'Seite nicht gefunden',
  },
  ui: {
    skipToContent: 'Zum Inhalt springen',
    language: 'Sprache',
    languageEn: 'Englisch',
    languageDe: 'Deutsch',
    languageEs: 'Spanisch',
    languageFr: 'Französisch',
    languageUk: 'Ukrainisch',
    languagePl: 'Polnisch',
    openMenu: 'Menü öffnen',
    closeMenu: 'Menü schließen',
    mainNav: 'Hauptnavigation',
    sectionsNav: 'Abschnitte',
    homeLabel: 'MCP-AIO Startseite',
    copy: 'Kopieren',
    copied: 'Kopiert',
    yes: 'Ja',
    no: 'Nein',
    screenshotFailed: 'Der Screenshot konnte nicht geladen werden.',
    screenshotNotLoaded: 'Screenshot nicht geladen',
    source: 'Quelle',
    tokensUnit: 'Tokens',
    date: '15. Dez. 2026',
    keysUnit: 'Schlüssel',
  },
  brand: {
    name: 'MCP-AIO',
    tagline: 'Die vollständigste Arbeitsumgebung, die ein MCP-Agent haben kann',
  },
  nav: {
    items: [
      { id: 'start', label: 'Start in 2 Min' },
      { id: 'savings', label: 'Vorteile' },
      { id: 'tools', label: 'Katalog' },
      { id: 'memory-search', label: 'Gedächtnis' },
      { id: 'new-features', label: 'Neu' },
      { id: 'security', label: 'Sicherheit' },
      { id: 'console', label: 'Konsole' },
      { id: 'inside', label: 'Einblick' },
      { id: 'proof', label: 'Nachweis' },
      { id: 'verified', label: 'Verifiziert' },
      { id: 'install', label: 'Installation' },
      { id: 'faq', label: 'Fragen' },
      { id: 'auto-update', label: 'Automatische Updates' },
      { id: 'whats-new', label: 'Neues' },
    ],
    docs: 'Doku',
    github: 'GitHub',
    more: 'Mehr',
  },
  shots: {
    overview: {
      alt: 'Übersicht im Phosphor-Theme: die Tabelle der Werkzeuge je Gruppe, aktuelle Traces mit 0 Fehlern, die Executive Summary des Agenten und die MCP-Client-Konfiguration für das Coding-Profil.',
      caption: `Übersicht: die Tabelle der Werkzeuge je Gruppe, aktuelle Traces mit 0 Fehlern, die Executive Summary des Agenten und das Coding-Profil, das ${fmt(MEASURED.manifest.coding.tools)} Werkzeuge im Kontext hält.`,
    },
  },
  hero: {
    eyebrow: `MCP-Server · ${FACTS.tools} Werkzeuge in ${FACTS.groups} Gruppen`,
    titleOne: 'Der vollständigste',
    titleTwo: 'Arbeitsplatz für Ihren Agenten',
    sub: 'Gedächtnis, Skills, Dateien, eine Sandbox, Ziele, ein Orchestrator, RAG, Docker-Hosting, Cloudflare, KI-Inferenz und eine Konsole für den Menschen. Ein MCP-Server, ein Ordner auf der Festplatte und kein Abonnement.',
    primaryLabel: 'Warum es sich lohnt',
    secondaryLabel: `Alle ${FACTS.tools} Werkzeuge`,
    notes: ['Keine Gebühr pro Platz', 'Lokal zuerst, Schlüssel bleiben drinnen', 'Alles als einfache Dateien gespeichert'],
    terminalTitle: 'MCP-AIO · eine Sitzung',
    terminalAria: 'Eine Beispiel-MCP-Sitzung',
    terminalLines: [
      { text: '$ agent-env-mcp --check', tone: 'cmd' },
      { text: `  tools     ${FACTS.groups} Gruppen · ${FACTS.tools} registriert`, tone: 'out' },
      { text: '  browser   bereit · Chromium 141', tone: 'out' },
      { text: '  docker    bereit · Server 27.4', tone: 'out' },
      { text: '> orchestrator_claim_paths', tone: 'call' },
      { text: '  Pfade 3 · Workstream audit · Lease 30 Min.', tone: 'out' },
      { text: '> memory_search "deploy backoff"', tone: 'call' },
      { text: '  1 Treffer · Schlüssel exakt · Ausschnitt 190 Zeichen', tone: 'out' },
      { text: '> test_run runner=vitest', tone: 'call' },
      { text: '  42 bestanden · 0 fehlgeschlagen · Exit 0', tone: 'out' },
      { text: '> budget_status', tone: 'call' },
      { text: '  17,9 % von $6.95 · Prognose $5.09 über 14 Tage', tone: 'out' },
    ],
    numbers: [
      { value: String(FACTS.tools), label: 'Werkzeuge in einem Server' },
      { value: String(FACTS.groups), label: 'Gruppen, von Gedächtnis bis Audit' },
      { value: String(FACTS.suites), label: 'Test-Suiten' },
      { value: '0', label: 'Plätze oder Schlüssel zum Start' },
    ],
  },

  notFound: {
    eyebrow: 'Fehler 404',
    title: 'Dieses Werkzeug gibt es nicht',
    sub: 'Die Adresse passt zu keiner Seite. Vielleicht wurde sie verschoben, oder der Link enthält einen Tippfehler.',
    primaryLabel: 'Zur Startseite',
    secondaryLabel: 'Die Docs lesen',
    expectedLabel: 'erwartet',
    pageToken: 'eine Seite',
    gotLabel: 'erhalten',
    undefinedToken: 'undefined',
    lookingPrefix: 'Suchen Sie etwas auf der Seite? ',
    separator: ', ',
    conjunction: ' und ',
    suffix: ' sind einen Klick entfernt.',
    links: [
      { href: '/#tools', label: 'der Werkzeugkatalog' },
      { href: '/#install', label: 'die Installationsschritte' },
      { href: '/#faq', label: 'die Fragen' },
    ],
  },

  footer: {
    blurb: 'Ein MCP-Server und eine Konsole, die einem Coding-Agenten Gedächtnis, Skills, Dateien, eine Sandbox, Ziele, Hosting und einen Audit-Trail geben, mit einer Ansicht für den Menschen, der zusieht.',
    columns: [
      {
        title: 'Produkt',
        links: [
          { label: 'Warum es sich lohnt', href: '/#savings' },
          { label: `Die ${FACTS.tools} Werkzeuge`, href: '/#tools' },
          { label: 'Sicherheit', href: '/#security' },
          { label: 'Konsole', href: '/#console' },
          { label: 'Federation', href: '/#federation' },
          { label: 'Installation', href: '/#install' },
          { label: 'Fragen', href: '/#faq' },
        ],
      },
      {
        title: 'Innen',
        links: [
          { label: 'Agenten-Kontrolle', href: '/#agents' },
          { label: 'Themes und Sprachen', href: '/#inside' },
          { label: 'Nachweis', href: '/#proof' },
          { label: 'Versionen', href: '/#whats-new' },
        ],
      },
      {
        title: 'Docs',
        links: [
          { label: 'Konsolen-README', href: TOOL_REF },
          { label: 'Architektur', href: `${REPO}/blob/main/docs/all-in-one-plan.md` },
          { label: 'Changelog', href: `${REPO}/blob/main/console/CHANGELOG.md` },
          { label: 'Fehlerbehebung', href: TOOL_REF },
        ],
      },
      {
        title: 'Repository',
        links: [
          { label: 'mcp-aio auf GitHub', href: REPO },
          { label: 'Issues', href: ISSUES },
          { label: 'MIT-Lizenz', href: `${REPO}/blob/main/LICENSE` },
        ],
      },
    ],
    legal: '© 2026 MCP-AIO · MIT-Lizenz · Server, Konsole und diese Seite leben im Repository mcp-aio.',
    versionLine: (page: string, product: string) => `diese Seite beschreibt Version ${page} · Produkt: ${product}`,
  },
}

