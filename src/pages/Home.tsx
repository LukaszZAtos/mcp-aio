import type { ReactElement } from 'react'

import { deferred } from '../components/Deferred'
import { Hero } from '../sections/Hero'
import { SECTION_ORDER } from '../sections/layouts'

/*
  The order and the layout of every section come from src/sections/layouts.ts.
  This file only maps a component to each id, so the narrative is in one place.
*/
/* The second section and everything after the hero sit below the first paint.
   Their copy and data live in their own chunks, loaded when the reader
   approaches them. */
const LazyCost = deferred('savings', 'scroll-mt-24 band-panel rhythm-short', () =>
  import('../sections/Cost').then((m) => ({ default: m.Cost })),
)
const LazyCatalogue = deferred('tools', 'scroll-mt-24 band-page rhythm-tall', () =>
  import('../sections/Catalogue').then((m) => ({ default: m.Catalogue })),
)
const LazyCatalogSearch = deferred('catalog-search', 'scroll-mt-24 band-page rhythm-mid', () =>
  import('../sections/CatalogSearch').then((m) => ({ default: m.CatalogSearch })),
)
const LazyInside = deferred('inside', 'scroll-mt-24 band-page rhythm-short', () =>
  import('../sections/Inside').then((m) => ({ default: m.Inside })),
)

/* The MCP Apps previews embed three full HTML documents and sample payloads;
   they are needed only when the reader reaches that gallery. */
const LazyMcpApps = deferred(
  'mcp-apps',
  'scroll-mt-24 band-panel rhythm-mid',
  () => import('../sections/McpApps').then((m) => ({ default: m.McpApps })),
)
const LazyAppOnly = deferred('app-only', 'scroll-mt-24 band-page rhythm-mid', () =>
  import('../sections/AppOnlyTools').then((m) => ({ default: m.AppOnlyTools })),
)
/* The shipped Agent Skill section reads generated pickup paths and host rows;
   its copy and data load only when the reader approaches it. */
const LazyAgentSkill = deferred('agent-skill', 'scroll-mt-24 band-panel rhythm-mid', () =>
  import('../sections/AgentSkill').then((m) => ({ default: m.AgentSkill })),
)
/* Automatic updates and self-recovery: the update cycle, watchdog, commands and
   current signing and npm limits read generated data; its copy loads with the
   lazy chunk. */
const LazyAutoUpdate = deferred('auto-update', 'scroll-mt-24 band-page rhythm-tall', () =>
  import('../sections/AutoUpdate').then((m) => ({ default: m.AutoUpdate })),
)
/* "Connected but no tools" checklist: five causes, gateway tools and the doctor
   boundary read generated data; its copy loads with the lazy chunk. */
const LazyTroubleshooting = deferred('troubleshooting', 'scroll-mt-24 band-page rhythm-tall', () =>
  import('../sections/Troubleshooting').then((m) => ({ default: m.Troubleshooting })),
)
/* Measured server speed: CI p95, cold start, memory, method and slowdown proof
   read generated data; its copy loads with the lazy chunk. */
const LazySpeed = deferred('speed', 'scroll-mt-24 band-page rhythm-tall', () =>
  import('../sections/Speed').then((m) => ({ default: m.Speed })),
)
/* Round 40 browser intelligence: performance, network and ARIA snapshot
   measurements read generated data; its copy loads with the lazy chunk. */
const LazyBrowserIntelligence = deferred('browser-intelligence', 'scroll-mt-24 band-page rhythm-tall', () =>
  import('../sections/BrowserIntelligence').then((m) => ({ default: m.BrowserIntelligence })),
)

/* The host configs and Docker snippets are another below-the-fold block whose
   data is several kilobytes of exact commands. */
/* Verification before trust: poisoning scan, secret_scan, code_health,
   OpenAPI dry run and SSRF bounds read generated data; its copy loads with
   the lazy chunk. */
const LazyTrustChecks = deferred('trust-checks', 'scroll-mt-24 band-page rhythm-tall', () =>
  import('../sections/TrustChecks').then((m) => ({ default: m.TrustChecks })),
)
/* Real symbol_trace and code_impact examples read the shortened run data;
   their copy and outputs load only when the reader approaches them. */
const LazyCodeIntelligence = deferred('code-intelligence', 'scroll-mt-24 band-panel rhythm-tall', () =>
  import('../sections/CodeIntelligence').then((m) => ({ default: m.CodeIntelligence })),
)

const LazyConnect = deferred('connect', 'scroll-mt-24 band-page rhythm-short', () =>
  import('../sections/Connect').then((m) => ({ default: m.Connect })),
)

/* Below-the-fold sections whose copy and code are not needed for the first
   paint. Each chunk follows the same section shell and its localized copy is
   shared in one language chunk once any of them approaches the viewport. */
const LazyReleases = deferred('whats-new', 'scroll-mt-24 band-page rhythm-short', () =>
  import('../sections/Releases').then((m) => ({ default: m.Releases })),
)
/* The full generated tool catalogue lives in its own lazy chunk, imported only
   when the Tools section approaches the viewport. */
const LazyTools = deferred('tool-catalog', 'scroll-mt-24 band-panel rhythm-tall', () =>
  import('../sections/Tools').then((m) => ({ default: m.Tools })),
)
/* The generated host catalogue and its config blocks live in their own lazy
   chunk, imported only when the Hosts section approaches the viewport. */
const LazyHosts = deferred('hosts', 'scroll-mt-24 band-panel rhythm-mid', () =>
  import('../sections/Hosts').then((m) => ({ default: m.Hosts })),
)
const LazyAi = deferred('ai', 'scroll-mt-24 band-page rhythm-short', () =>
  import('../sections/Ai').then((m) => ({ default: m.Ai })),
)
const LazyHosting = deferred('hosting', 'scroll-mt-24 band-panel rhythm-mid', () =>
  import('../sections/Hosting').then((m) => ({ default: m.Hosting })),
)
const LazyControl = deferred('security', 'scroll-mt-24 band-page rhythm-tall', () =>
  import('../sections/Control').then((m) => ({ default: m.Control })),
)
const LazyProtections = deferred('protections', 'scroll-mt-24 band-panel rhythm-mid', () =>
  import('../sections/Protections').then((m) => ({ default: m.Protections })),
)
const LazyApprovalEvents = deferred('approval-events', 'scroll-mt-24 band-panel rhythm-mid', () =>
  import('../sections/ApprovalEvents').then((m) => ({ default: m.ApprovalEvents })),
)
/* Public dry-run and description-gate demo: pure browser logic from
   src/demo-data.ts, no network, no account and no side effects. */
const LazyDemo = deferred('demo', 'scroll-mt-24 band-page rhythm-tall', () =>
  import('../sections/Demo').then((m) => ({ default: m.Demo })),
)
const LazyProof = deferred('proof', 'scroll-mt-24 band-panel rhythm-mid', () =>
  import('../sections/Proof').then((m) => ({ default: m.Proof })),
)
/* The install matrix results are generated from the matrix spec and shown as
   numbers; the section stays outside the first paint like the other below-fold
   sections. */
const LazyVerified = deferred('verified', 'scroll-mt-24 band-panel rhythm-mid', () =>
  import('../sections/Verified').then((m) => ({ default: m.Verified })),
)
const LazyConformanceWatchlist = deferred('conformance-watchlist', 'scroll-mt-24 band-page rhythm-tall', () =>
  import('../sections/ConformanceWatchlist').then((m) => ({ default: m.ConformanceWatchlist })),
)
const LazyAgentUx = deferred('agent-ux', 'scroll-mt-24 band-page rhythm-tall', () =>
  import('../sections/AgentUx').then((m) => ({ default: m.AgentUx })),
)
const LazyFaq = deferred('faq', 'scroll-mt-24 band-page rhythm-mid', () =>
  import('../sections/Faq').then((m) => ({ default: m.Faq })),
)
const LazyCta = deferred('cta', 'band-panel rhythm-short', () =>
  import('../sections/Cta').then((m) => ({ default: m.Cta })),
)
const LazyStart = deferred('start', 'scroll-mt-24 band-panel rhythm-mid', () =>
  import('../sections/Start').then((m) => ({ default: m.Start })),
)
const LazyCalculator = deferred('kalkulator', 'scroll-mt-24 band-panel rhythm-mid', () =>
  import('../sections/Calculator').then((m) => ({ default: m.Calculator })),
)
const LazyInstall = deferred('install', 'scroll-mt-24 band-panel rhythm-tall', () =>
  import('../sections/Install').then((m) => ({ default: m.Install })),
)
const LazyProfileGuide = deferred('profiles', 'scroll-mt-24 band-panel rhythm-mid', () =>
  import('../sections/ProfileGuide').then((m) => ({ default: m.ProfileGuide })),
)
/* Real tools/list token cost across seven profiles and the GitHub MCP scale
   comparison read the generated profile-token-cost artifact. */
const LazyContextCost = deferred('context-cost', 'scroll-mt-24 band-panel rhythm-tall', () =>
  import('../sections/ContextCost').then((m) => ({ default: m.ContextCost })),
)
const LazyPricing = deferred('pricing', 'scroll-mt-24 band-page rhythm-mid', () =>
  import('../sections/Pricing').then((m) => ({ default: m.Pricing })),
)
const LazyKnowledge = deferred('knowledge', 'scroll-mt-24 band-panel rhythm-mid', () =>
  import('../sections/Knowledge').then((m) => ({ default: m.Knowledge })),
)
/* Memory and search: tools, profile isolation, limits and recall read generated
   data; its copy loads with the lazy chunk. */
const LazyMemorySearch = deferred('memory-search', 'scroll-mt-24 band-page rhythm-tall', () =>
  import('../sections/MemorySearch').then((m) => ({ default: m.MemorySearch })),
)
const LazyNewFeatures = deferred('new-features', 'scroll-mt-24 band-page rhythm-tall', () =>
  import('../sections/NewFeatures').then((m) => ({ default: m.NewFeatures })),
)
const LazyConsole = deferred('console', 'scroll-mt-24 band-panel rhythm-mid', () =>
  import('../sections/Console').then((m) => ({ default: m.Console })),
)
const LazyFederation = deferred('federation', 'scroll-mt-24 band-panel rhythm-mid', () =>
  import('../sections/Federation').then((m) => ({ default: m.Federation })),
)
const LazyAccuracy = deferred(
  'quality',
  'scroll-mt-24 band-page rhythm-mid',
  () => import('../sections/Accuracy').then((m) => ({ default: m.Accuracy })),
  'accuracy',
)
const LazyLearning = deferred('learning', 'scroll-mt-24 band-panel rhythm-mid', () =>
  import('../sections/Learning').then((m) => ({ default: m.Learning })),
)
const LazyImprovement = deferred('improvement', 'scroll-mt-24 band-panel rhythm-mid', () =>
  import('../sections/Improvement').then((m) => ({ default: m.Improvement })),
)

const RENDER: Record<string, () => ReactElement> = {
  hero: Hero,
  savings: LazyCost,
  tools: LazyCatalogue,
  'tool-catalog': LazyTools,
  hosts: LazyHosts,
  'catalog-search': LazyCatalogSearch,
  knowledge: LazyKnowledge,
  'memory-search': LazyMemorySearch,
  'new-features': LazyNewFeatures,
  ai: LazyAi,
  hosting: LazyHosting,
  security: LazyControl,
  protections: LazyProtections,
  'approval-events': LazyApprovalEvents,
  demo: LazyDemo,
  console: LazyConsole,
  federation: LazyFederation,
  quality: LazyAccuracy,
  learning: LazyLearning,
  improvement: LazyImprovement,
  inside: LazyInside,
  proof: LazyProof,
  'conformance-watchlist': LazyConformanceWatchlist,
  verified: LazyVerified,
  'agent-ux': LazyAgentUx,
  'mcp-apps': LazyMcpApps,
  'app-only': LazyAppOnly,
  'agent-skill': LazyAgentSkill,
  'auto-update': LazyAutoUpdate,
  troubleshooting: LazyTroubleshooting,
  speed: LazySpeed,
  'browser-intelligence': LazyBrowserIntelligence,
  'trust-checks': LazyTrustChecks,
  'code-intelligence': LazyCodeIntelligence,
  'whats-new': LazyReleases,
  start: LazyStart,
  install: LazyInstall,
  connect: LazyConnect,
  profiles: LazyProfileGuide,
  'context-cost': LazyContextCost,
  pricing: LazyPricing,
  kalkulator: LazyCalculator,
  faq: LazyFaq,
  cta: LazyCta,
}

export function Home() {
  return (
    <>
      {SECTION_ORDER.map((id) => {
        const Section = RENDER[id]
        return Section ? <Section key={id} /> : null
      })}
    </>
  )
}
