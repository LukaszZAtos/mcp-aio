export type Layout = 'hero' | 'split' | 'table' | 'figure' | 'duo' | 'list' | 'split-reverse' | 'gallery' | 'metrics' | 'faq' | 'cta'

export type SectionSpec = { id: string; component: string; layout: Layout; rhythm: 'short' | 'mid' | 'tall'; tells: string }

const s = (id: string, component: string, layout: Layout, rhythm: SectionSpec['rhythm'], tells: string): SectionSpec => ({ id, component, layout, rhythm, tells })

export const SECTIONS: SectionSpec[] = [
  s('hero', 'Hero', 'hero', 'tall', 'The promise, a sample session, four numbers and the first capture.'),
  s('savings', 'Cost', 'split', 'short', 'Time, money, context and risk, then the budget tools that measure them.'),
  s('tools', 'Catalogue', 'table', 'tall', 'Groups, profiles and results.'),
  s('catalog-search', 'CatalogSearch', 'table', 'mid', 'Lazy in-browser search of every tool, group and profile from the repository snapshot.'),
  s('knowledge', 'Knowledge', 'figure', 'mid', 'Memory, skills and handovers, with the search bench drawn large.'),
  s('ai', 'Ai', 'duo', 'short', 'Providers on the left, the five keyless calls on the right.'),
  s('hosting', 'Hosting', 'list', 'mid', 'Docker, Pages and the audit bundle as three wide rows.'),
  s('security', 'Control', 'split-reverse', 'tall', 'Fleet and six rules.'),
  s('console', 'Console', 'gallery', 'mid', 'Two real captures, the command and the thirteen views.'),
  s('quality', 'Accuracy', 'split', 'mid', 'Nine blind sets and control12.'),
  s('learning', 'Learning', 'split', 'mid', 'Usage learning simulation.'),
  s('inside', 'Inside', 'duo', 'short', 'Eight themes with their contrast pairs, next to six active languages.'),
  s('proof', 'Proof', 'metrics', 'mid', 'Three counted numbers, the claims the suite proves, and the limits.'),
  s('agent-ux', 'AgentUx', 'split', 'tall', 'Playbooks and agent UX evaluation.'),
  s('mcp-apps', 'McpApps', 'gallery', 'mid', 'Three tools with HTML views.'),
  s('whats-new', 'Releases', 'list', 'short', 'Five releases in full, the rest one click away.'),
  s('start', 'Start', 'split', 'mid', 'Start in two minutes: steps and host configs.'),
  s('install', 'Install', 'split', 'tall', 'Distribution and quickstart.'),
  s('connect', 'Connect', 'duo', 'short', 'Six host configs and Docker.'),
  s('profiles', 'ProfileGuide', 'table', 'mid', 'A goal switcher and all seven profiles sorted from cheapest to most expensive.'),
  s('pricing', 'Pricing', 'metrics', 'mid', 'Measured token costs per profile and task, plus a call-count estimate.'),
  s('faq', 'Faq', 'faq', 'mid', 'Ten questions folded into one column.'),
  s('cta', 'Cta', 'cta', 'short', 'One panel, two buttons, no more.'),
]
