/*
  The narrative of the page in one place: which section comes next, and which
  layout it uses. A section file reads its layout from here; Home renders the
  order. No two neighbours share a layout, and no two neighbours share a
  rhythm step (short 96, mid 160, tall 240 px), so the page never repeats the
  same block twice in a row.

  A layout is how the section is built, not what it says:
  - hero           a display statement, then the argument beside the proof
  - split          argument on the left, measured numbers on the right
  - table          one full-width table the reader can search
  - figure         one large measured figure, notes at its side
  - duo            two equal columns that answer each other
  - list           wide rows on a rule, no cards
  - split-reverse  the proof on the left, the rules on the right
  - gallery        two real captures, captions under each
  - metrics        a row of counted numbers over two dense lists
  - faq            the questions, folded
  - cta            the close, in one raised panel
*/
export type Layout =
  | 'hero'
  | 'split'
  | 'table'
  | 'figure'
  | 'duo'
  | 'list'
  | 'split-reverse'
  | 'gallery'
  | 'metrics'
  | 'faq'
  | 'cta'

export type SectionSpec = {
  /* The element id and the hash a link uses. */
  id: string
  /* The component that renders it. */
  component: string
  layout: Layout
  rhythm: 'short' | 'mid' | 'tall'
  /* What this section is for, in one line. */
  tells: string
}

export const SECTIONS: SectionSpec[] = [
  { id: 'hero', component: 'Hero', layout: 'hero', rhythm: 'tall', tells: 'The promise, a sample session, four numbers and the first capture.' },
  { id: 'savings', component: 'Cost', layout: 'split', rhythm: 'short', tells: 'Time, money, context and risk, then the budget tools that measure them.' },
  { id: 'tools', component: 'Catalogue', layout: 'table', rhythm: 'tall', tells: 'All 49 groups with their counts, the seven profile sizes, the R2 tool-selection measurements and the 0.1.64 compact-result reduction.' },
  { id: 'knowledge', component: 'Knowledge', layout: 'figure', rhythm: 'mid', tells: 'Memory, skills and handovers, with the search bench drawn large.' },
  { id: 'ai', component: 'Ai', layout: 'duo', rhythm: 'short', tells: 'Providers on the left, the five keyless calls on the right.' },
  { id: 'hosting', component: 'Hosting', layout: 'list', rhythm: 'mid', tells: 'Docker, Pages and the audit bundle as three wide rows.' },
  { id: 'security', component: 'Control', layout: 'split-reverse', rhythm: 'tall', tells: 'The fleet and its command inbox beside the six rules that hold it.' },
  { id: 'console', component: 'Console', layout: 'gallery', rhythm: 'mid', tells: 'Two real captures, the command and the thirteen views.' },
  { id: 'inside', component: 'Inside', layout: 'duo', rhythm: 'short', tells: 'Eight themes with their contrast pairs, next to six active languages.' },
  { id: 'proof', component: 'Proof', layout: 'metrics', rhythm: 'mid', tells: 'Three counted numbers, the claims the suite proves, and the limits.' },
  { id: 'agent-ux', component: 'AgentUx', layout: 'split', rhythm: 'tall', tells: 'Six on-demand playbooks beside the 20-scenario agent UX evaluation in CI.' },
  { id: 'whats-new', component: 'Releases', layout: 'list', rhythm: 'short', tells: 'Five releases in full, the rest one click away.' },
  { id: 'install', component: 'Install', layout: 'split', rhythm: 'tall', tells: 'Three ways to get the package, then three steps to a registered server.' },
  { id: 'faq', component: 'Faq', layout: 'faq', rhythm: 'mid', tells: 'Ten questions folded into one column.' },
  { id: 'cta', component: 'Cta', layout: 'cta', rhythm: 'short', tells: 'One panel, two buttons, no more.' },
]
