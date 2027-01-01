/*
  First-screen copy for FR. Keep this module small: it is the only
  language copy in the initial JavaScript closure. Below-the-fold copy is
  loaded on demand from the lazy copy chunks.
*/
import type { ShellCopy } from './en'
import { ISSUES, REPO, TOOL_REF } from '../../content'
import { FACTS, MEASURED } from '../../shell-facts'

const fmt = (value: number, digits = 0) =>
  value.toLocaleString('fr-FR', { minimumFractionDigits: digits, maximumFractionDigits: digits, useGrouping: true })

const pct = (value: number, digits = 0) => `${fmt(value, digits)}\u00A0%`

const usd = (value: number) => `${fmt(value, 2)}\u00A0$US`


export const shellFr: ShellCopy = {
  meta: {
    title: 'MCP-AIO\u00A0: l’environnement de travail le plus complet pour un agent MCP',
    description: `Un serveur MCP avec ${FACTS.tools} outils dans ${FACTS.groups} groupes, 53 routes de la console, 52 vues et 9\u202F216 clés de traduction\u00A0: mémoire, compétences, fichiers, bac à sable, objectifs, orchestrateur, RAG, hébergement Docker et Cloudflare, inférence et une console avec attribution des coûts et portail de consentement.`,
    locale: 'fr_FR',
    imageAlt: 'La vue d’ensemble de la console MCP-AIO\u00A0: nombres d’outils et de groupes, traces récentes sans erreur et audit d’efficacité.',
    notFoundTitle: 'Page introuvable',
  },
  ui: {
    skipToContent: 'Aller au contenu',
    language: 'Langue',
    languageEn: 'Anglais',
    languageDe: 'Allemand',
    languageEs: 'Espagnol',
    languageFr: 'Français',
    languageUk: 'Ukrainien',
    languagePl: 'Polonais',
    openMenu: 'Ouvrir le menu',
    closeMenu: 'Fermer le menu',
    mainNav: 'Principal',
    sectionsNav: 'Sections',
    homeLabel: 'Accueil MCP-AIO',
    copy: 'Copier',
    copied: 'Copié',
    yes: 'Oui',
    no: 'Non',
    screenshotFailed: 'La capture d’écran ne s’est pas chargée.',
    screenshotNotLoaded: 'capture non chargée',
    source: 'source',
    tokensUnit: 'jetons',
    date: '15 déc. 2026',
    keysUnit: 'clés',
  },
  brand: {
    name: 'MCP-AIO',
    tagline: 'L’environnement de travail le plus complet qu’un agent MCP puisse avoir',
  },
  nav: {
    items: [
      { id: 'start', label: 'Démarrer' },
      { id: 'savings', label: 'Pourquoi c’est rentable' },
      { id: 'tools', label: 'Catalogue' },
      { id: 'memory-search', label: 'Mémoire' },
      { id: 'new-features', label: 'Nouveau' },
      { id: 'security', label: 'Sécurité' },
      { id: 'console', label: 'Console' },
      { id: 'inside', label: 'Sous le capot' },
      { id: 'proof', label: 'Preuves' },
      { id: 'verified', label: 'Vérifié' },
      { id: 'install', label: 'Installer' },
      { id: 'faq', label: 'Questions' },
      { id: 'auto-update', label: 'Mise à jour auto' },
      { id: 'whats-new', label: 'Nouveautés' },
    ],
    docs: 'Docs',
    github: 'GitHub',
    more: 'Plus',
  },
  shots: {
    overview: {
      alt: 'Vue d’ensemble dans le thème phosphore\u00A0: tableau des outils par groupe, traces récentes avec 0 erreur, résumé exécutif de l’agent et configuration du client MCP pour le profil programmation.',
      caption: `Vue d’ensemble\u00A0: le tableau des outils par groupe, les traces récentes avec 0 erreur, le résumé exécutif de l’agent et le profil programmation qui garde ${fmt(MEASURED.manifest.coding.tools)} outils en contexte.`,
    },
  },
  hero: {
    eyebrow: `Serveur MCP · ${FACTS.tools} outils dans ${FACTS.groups} groupes`,
    titleOne: 'L’endroit le plus complet',
    titleTwo: 'pour faire travailler votre agent',
    sub: 'Mémoire, compétences, fichiers, bac à sable, objectifs, orchestrateur, RAG, hébergement Docker, Cloudflare, inférence IA et une console pour l’humain. Un serveur MCP, un dossier sur le disque et aucun abonnement.',
    primaryLabel: 'Voir pourquoi c’est rentable',
    secondaryLabel: `Les ${FACTS.tools} outils`,
    notes: ['Aucun coût par siège', 'Local d’abord, les clés restent à l’intérieur', 'Tout est stocké en fichiers simples'],
    terminalTitle: 'MCP-AIO · une session',
    terminalAria: 'Un exemple de session MCP',
    terminalLines: [
      { text: '$ agent-env-mcp --check', tone: 'cmd' },
      { text: `  tools     ${FACTS.groups} groupes · ${FACTS.tools} enregistrés`, tone: 'out' },
      { text: '  browser   prêt · Chromium 141', tone: 'out' },
      { text: '  docker    prêt · serveur 27.4', tone: 'out' },
      { text: '> orchestrator_claim_paths', tone: 'call' },
      { text: '  paths 3 · flux de travail audit · bail 30 min', tone: 'out' },
      { text: '> memory_search "deploy backoff"', tone: 'call' },
      { text: '  1 résultat · clé exacte · extrait 190 caractères', tone: 'out' },
      { text: '> test_run runner=vitest', tone: 'call' },
      { text: '  42 réussis · 0 échoués · code de sortie 0', tone: 'out' },
      { text: '> budget_status', tone: 'call' },
      { text: `  ${pct(17.9, 1)} de ${usd(6.95)} · prévision ${usd(5.09)} sur 14 jours`, tone: 'out' },
    ],
    numbers: [
      { value: String(FACTS.tools), label: 'outils dans un seul serveur' },
      { value: String(FACTS.groups), label: 'groupes, de la mémoire à l’audit' },
      { value: String(FACTS.suites), label: 'suites de tests' },
      { value: '0', label: 'siège ou clé pour commencer' },
    ],
  },

  notFound: {
    eyebrow: 'Erreur 404',
    title: 'Outil introuvable',
    sub: 'L’adresse ne correspond à aucune page. Elle a peut-être bougé, ou le lien comporte une faute de frappe.',
    primaryLabel: 'Retour à l’accueil',
    secondaryLabel: 'Lire la documentation',
    expectedLabel: 'attendu',
    pageToken: 'une page',
    gotLabel: 'obtenu',
    undefinedToken: 'indéfini',
    lookingPrefix: 'Vous cherchez quelque chose sur la page\u00A0? ',
    separator: ', ',
    conjunction: ' et ',
    suffix: ' sont à un clic.',
    links: [
      { href: '/#tools', label: 'le catalogue d’outils' },
      { href: '/#install', label: 'les étapes d’installation' },
      { href: '/#faq', label: 'les questions' },
    ],
  },

  footer: {
    blurb: 'Un serveur MCP et une console qui donnent à un agent de code mémoire, compétences, fichiers, bac à sable, objectifs, hébergement et piste d’audit, avec une vue pour l’humain qui regarde.',
    columns: [
      {
        title: 'Produit',
        links: [
          { label: 'Pourquoi c’est rentable', href: '/#savings' },
          { label: `Les ${FACTS.tools} outils`, href: '/#tools' },
          { label: 'Sécurité', href: '/#security' },
          { label: 'Console', href: '/#console' },
          { label: 'Fédération', href: '/#federation' },
          { label: 'Installer', href: '/#install' },
          { label: 'Questions', href: '/#faq' },
        ],
      },
      {
        title: 'Sous le capot',
        links: [
          { label: 'Contrôle des agents', href: '/#agents' },
          { label: 'Thèmes et langues', href: '/#inside' },
          { label: 'Preuves', href: '/#proof' },
          { label: 'Versions', href: '/#whats-new' },
        ],
      },
      {
        title: 'Docs',
        links: [
          { label: 'README de la console', href: TOOL_REF },
          { label: 'Architecture', href: `${REPO}/blob/main/docs/all-in-one-plan.md` },
          { label: 'Journal des modifications', href: `${REPO}/blob/main/console/CHANGELOG.md` },
          { label: 'Dépannage', href: TOOL_REF },
        ],
      },
      {
        title: 'Dépôt',
        links: [
          { label: 'mcp-aio sur GitHub', href: REPO },
          { label: 'Tickets', href: ISSUES },
          { label: 'Licence MIT', href: `${REPO}/blob/main/LICENSE` },
        ],
      },
    ],
    legal: '© 2026 MCP-AIO · licence MIT · Le serveur, la console et ce site vivent dans le dépôt mcp-aio.',
    versionLine: (page: string, product: string) => `cette page décrit la version ${page} · produit\u00A0: ${product}`,
  },
}

