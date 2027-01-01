/*
  First-screen copy for English. Keep this module small: it is the only
  language copy in the initial JavaScript closure. Below-the-fold copy is
  loaded on demand from the lazy copy chunks.
*/
import { ISSUES, REPO, TOOL_REF } from '../../content'
import { FACTS, MEASURED } from '../../shell-facts'


export const shellEn = {
  meta: {
    title: 'MCP-AIO: the most complete working environment for an MCP agent',
    description: `One MCP server with ${FACTS.tools} tools in ${FACTS.groups} groups, 53 console routes, 52 views and 9 246 translation keys: memory, skills, files, a sandbox, goals, orchestrator, RAG, Docker and Cloudflare hosting, inference and a console with cost attribution and a consent gate.`,
    locale: 'en_US',
    imageAlt: 'The MCP-AIO console overview: tool and group counts, recent traces with no errors, and the efficiency audit.',
    notFoundTitle: 'Page not found',
  },
  ui: {
    skipToContent: 'Skip to content',
    language: 'Language',
    languageEn: 'English',
    languageDe: 'Deutsch',
    languageEs: 'Español',
    languageFr: 'Français',
    languageUk: 'Українська',
    languagePl: 'Polski',
    openMenu: 'Open menu',
    closeMenu: 'Close menu',
    mainNav: 'Main',
    sectionsNav: 'Sections',
    homeLabel: `${'MCP-AIO'} home`,
    copy: 'Copy',
    copied: 'Copied',
    yes: 'Yes',
    no: 'No',
    screenshotFailed: 'The screenshot did not load.',
    screenshotNotLoaded: 'screenshot not loaded',
    source: 'source',
    tokensUnit: 'tokens',
    date: '15 Dec 2026',
    keysUnit: 'keys',
  },
  brand: {
    name: 'MCP-AIO',
    tagline: 'The most complete working environment an MCP agent can have',
  },
  nav: {
    items: [
      { id: 'start', label: 'Start in 2 min' },
      { id: 'savings', label: 'Why it pays' },
      { id: 'tools', label: 'Catalogue' },
      { id: 'memory-search', label: 'Memory' },
      { id: 'new-features', label: 'New' },
      { id: 'security', label: 'Security' },
      { id: 'console', label: 'Console' },
      { id: 'inside', label: 'Inside' },
      { id: 'proof', label: 'Proof' },
      { id: 'verified', label: 'Verified' },
      { id: 'install', label: 'Install' },
      { id: 'faq', label: 'Questions' },
      { id: 'auto-update', label: 'Auto-update' },
      { id: 'whats-new', label: "What's new" },
    ],
    docs: 'Docs',
    github: 'GitHub',
    more: 'More',
  },
  shots: {
    overview: {
      alt: 'Overview in phosphor: tools by group, recent traces with 0 errors, the executive summary and MCP client config for the coding profile.',
      caption: `Overview: tools by group, recent traces with 0 errors, the executive summary and the coding profile with ${MEASURED.manifest.coding.tools} tools in context.`,
    },
  },
  hero: {
    eyebrow: `MCP server · ${FACTS.tools} tools in ${FACTS.groups} groups`,
    titleOne: 'The most complete',
    titleTwo: 'place to work for your agent',
    sub: 'Memory, skills, files, a sandbox, goals, an orchestrator, RAG, Docker hosting, Cloudflare, AI inference and a console for the human. One MCP server, one folder on disk, and nothing to subscribe to.',
    primaryLabel: 'See why it pays',
    secondaryLabel: `All ${FACTS.tools} tools`,
    notes: ['No per-seat fee', 'Local first, keys stay in', 'Everything stored as plain files'],
    terminalTitle: 'MCP-AIO · one session',
    terminalAria: 'A sample MCP session',
    terminalLines: [
      { text: '$ agent-env-mcp --check', tone: 'cmd' },
      { text: `  tools     ${FACTS.groups} groups · ${FACTS.tools} registered`, tone: 'out' },
      { text: '  browser   ready · Chromium 141', tone: 'out' },
      { text: '  docker    ready · server 27.4', tone: 'out' },
      { text: '> orchestrator_claim_paths', tone: 'call' },
      { text: '  paths 3 · workstream audit · lease 30 min', tone: 'out' },
      { text: '> memory_search "deploy backoff"', tone: 'call' },
      { text: '  1 hit · key exact · snippet 190 chars', tone: 'out' },
      { text: '> test_run runner=vitest', tone: 'call' },
      { text: '  42 passed · 0 failed · exit 0', tone: 'out' },
      { text: '> budget_status', tone: 'call' },
      { text: '  17.9% of $6.95 · forecast $5.09 over 14 days', tone: 'out' },
    ],
    numbers: [
      { value: String(FACTS.tools), label: 'tools in one server' },
      { value: String(FACTS.groups), label: 'groups, from memory to audit' },
      { value: String(FACTS.suites), label: 'test suites' },
      { value: '0', label: 'seats or keys to start' },
    ],
  },

  notFound: {
    eyebrow: 'Error 404',
    title: 'No such tool',
    sub: 'The address does not match any page. It may have moved, or the link has a typo.',
    primaryLabel: 'Back to home',
    secondaryLabel: 'Read the docs',
    expectedLabel: 'expected',
    pageToken: 'a page',
    gotLabel: 'got',
    undefinedToken: 'undefined',
    lookingPrefix: 'Looking for something on the page? ',
    separator: ', ',
    conjunction: ' and ',
    suffix: ' are one click away.',
    links: [
      { href: '/#tools', label: 'the tool catalogue' },
      { href: '/#install', label: 'the install steps' },
      { href: '/#faq', label: 'the questions' },
    ],
  },
  footer: {
    blurb: 'An MCP server and console that give a coding agent memory, skills, files, a sandbox, goals, hosting and an audit trail, with a human view.',
    columns: [
      {
        title: 'Product',
        links: [
          { label: 'Why it pays', href: '/#savings' },
          { label: `The ${FACTS.tools} tools`, href: '/#tools' },
          { label: 'Security', href: '/#security' },
          { label: 'Console', href: '/#console' },
          { label: 'Federation', href: '/#federation' },
          { label: 'Install', href: '/#install' },
          { label: 'Questions', href: '/#faq' },
        ],
      },
      {
        title: 'Inside',
        links: [
          { label: 'Agent control', href: '/#agents' },
          { label: 'Themes and languages', href: '/#inside' },
          { label: 'Proof', href: '/#proof' },
          { label: 'Releases', href: '/#whats-new' },
        ],
      },
      {
        title: 'Docs',
        links: [
          { label: 'Console README', href: TOOL_REF },
          { label: 'Architecture', href: `${REPO}/blob/main/docs/all-in-one-plan.md` },
          { label: 'Changelog', href: `${REPO}/blob/main/console/CHANGELOG.md` },
          { label: 'Troubleshooting', href: TOOL_REF },
        ],
      },
      {
        title: 'Repository',
        links: [
          { label: 'mcp-aio on GitHub', href: REPO },
          { label: 'Issues', href: ISSUES },
          { label: 'MIT licence', href: `${REPO}/blob/main/LICENSE` },
        ],
      },
    ],
    legal: '© 2026 MCP-AIO · MIT licence · The server, the console and this site live in the mcp-aio repository.',
    versionLine: (page: string, product: string) => `this page describes version ${page} · product: ${product}`,
  },
}

export type ShellCopy = typeof shellEn

