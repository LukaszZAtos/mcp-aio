import type { ReactElement } from 'react'

import { deferred } from '../components/Deferred'
import { AgentUx } from '../sections/AgentUx'
import { Ai } from '../sections/Ai'
import { Catalogue } from '../sections/Catalogue'
import { Console } from '../sections/Console'
import { Control } from '../sections/Control'
import { Cost } from '../sections/Cost'
import { Cta } from '../sections/Cta'
import { Faq } from '../sections/Faq'
import { Hero } from '../sections/Hero'
import { Hosting } from '../sections/Hosting'
import { Inside } from '../sections/Inside'
import { Install } from '../sections/Install'
import { Knowledge } from '../sections/Knowledge'
import { ProfileGuide } from '../sections/ProfileGuide'
import { Proof } from '../sections/Proof'
import { Releases } from '../sections/Releases'
import { SECTIONS } from '../sections/layouts'

/*
  The order and the layout of every section come from src/sections/layouts.ts.
  This file only maps a component to each id, so the narrative is in one place.
*/
/* The MCP Apps previews embed three full HTML documents and sample payloads;
   they are needed only when the reader reaches that gallery. */
const LazyMcpApps = deferred(
  'mcp-apps',
  'scroll-mt-24 band-panel rhythm-mid',
  () => import('../sections/McpApps').then((m) => ({ default: m.McpApps })),
)

/* The host configs and Docker snippets are another below-the-fold block whose
   data is several kilobytes of exact commands. */
const LazyConnect = deferred('connect', 'scroll-mt-24 band-page rhythm-short', () =>
  import('../sections/Connect').then((m) => ({ default: m.Connect })),
)

const RENDER: Record<string, () => ReactElement> = {
  hero: Hero,
  savings: Cost,
  tools: Catalogue,
  knowledge: Knowledge,
  ai: Ai,
  hosting: Hosting,
  security: Control,
  console: Console,
  inside: Inside,
  proof: Proof,
  'agent-ux': AgentUx,
  'mcp-apps': LazyMcpApps,
  'whats-new': Releases,
  install: Install,
  connect: LazyConnect,
  profiles: ProfileGuide,
  faq: Faq,
  cta: Cta,
}

export function Home() {
  return (
    <>
      {SECTIONS.map((s) => {
        const Section = RENDER[s.id]
        return Section ? <Section key={s.id} /> : null
      })}
    </>
  )
}
