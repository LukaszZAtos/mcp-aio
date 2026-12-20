export type Layout = 'hero' | 'split' | 'table' | 'figure' | 'duo' | 'list' | 'split-reverse' | 'gallery' | 'metrics' | 'faq' | 'cta'

export type SectionSpec = { id: string; component: string; layout: Layout; rhythm: 'short' | 'mid' | 'tall'; tells: string }

const s = (id: string, component: string, layout: Layout, rhythm: SectionSpec['rhythm'], tells: string): SectionSpec => ({ id, component, layout, rhythm, tells })

/* Only the narrative order is needed at runtime by Home; keeping the metadata
   table out of the initial bundle preserves the 100 kB main JS budget. */
export const SECTION_ORDER = [
  'hero',
  'savings',
  'tools',
  'tool-catalog',
  'catalog-search',
  'knowledge',
  'ai',
  'hosting',
  'security',
  'protections',
  'console',
  'federation',
  'quality',
  'learning',
  'improvement',
  'inside',
  'proof',
  'agent-ux',
  'mcp-apps',
  'whats-new',
  'start',
  'install',
  'connect',
  'profiles',
  'pricing',
  'kalkulator',
  'faq',
  'cta',
] as const

export const SECTIONS: SectionSpec[] = [
  s('hero', 'Hero', 'hero', 'tall', 'Promise, sample session, four numbers, first capture.'),
  s('savings', 'Cost', 'split', 'short', 'Time, money, context, risk and budget tools.'),
  s('tools', 'Catalogue', 'table', 'tall', 'Groups, profiles, results.'),
  s('tool-catalog', 'Tools', 'list', 'tall', 'Every group and tool from the server registry, searchable.'),
  s('catalog-search', 'CatalogSearch', 'table', 'mid', 'Lazy tool, group and profile search.'),
  s('knowledge', 'Knowledge', 'figure', 'mid', 'Memory, skills, handovers and search bench.'),
  s('ai', 'Ai', 'duo', 'short', 'Providers and five keyless calls.'),
  s('hosting', 'Hosting', 'list', 'mid', 'Docker, Pages and audit bundle.'),
  s('security', 'Control', 'split-reverse', 'tall', 'Fleet and six rules.'),
  s('protections', 'Protections', 'list', 'mid', 'Read-only views, one error shape, checked hosts, verified live build.'),
  s('console', 'Console', 'gallery', 'mid', 'Gallery, command and 13 highlighted routes of 50.'),
  s('federation', 'Federation', 'metrics', 'mid', 'Remote MCP servers behind one gateway, limits, measured context cost, probe security and digest approval.'),
  s('quality', 'Accuracy', 'split', 'mid', 'Nine blind sets and control12.'),
  s('learning', 'Learning', 'split', 'mid', 'Usage learning simulation.'),
  s('improvement', 'Improvement', 'split', 'mid', 'Continuous Improvement cycle and cost alerts with forecast.'),
  s('inside', 'Inside', 'duo', 'short', 'Eight themes and six languages.'),
  s('proof', 'Proof', 'metrics', 'mid', 'Three numbers, proofs and limits.'),
  s('agent-ux', 'AgentUx', 'split', 'tall', 'Playbooks and agent UX evaluation.'),
  s('mcp-apps', 'McpApps', 'gallery', 'mid', 'Three MCP Apps tools and existing read-only tools with eight HTML views.'),
  s('whats-new', 'Releases', 'list', 'short', 'Two releases in full and the rest.'),
  s('start', 'Start', 'split', 'mid', 'Start in two minutes: steps and configs.'),
  s('install', 'Install', 'split', 'tall', 'Distribution and quickstart.'),
  s('connect', 'Connect', 'duo', 'short', 'Six host configs and Docker.'),
  s('profiles', 'ProfileGuide', 'table', 'mid', 'Goal switcher and seven profiles.'),
  s('pricing', 'Pricing', 'metrics', 'mid', 'Profile and task token costs, plus estimate.'),
  s('kalkulator', 'Calculator', 'metrics', 'mid', 'Token cost calculator.'),
  s('faq', 'Faq', 'faq', 'mid', 'Ten folded questions.'),
  s('cta', 'Cta', 'cta', 'short', 'One panel, two buttons.'),
]
