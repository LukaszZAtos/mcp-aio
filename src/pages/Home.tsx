import type { ReactElement } from 'react'

import { AgentUx } from '../sections/AgentUx'
import { Ai } from '../sections/Ai'
import { Catalogue } from '../sections/Catalogue'
import { Connect } from '../sections/Connect'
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
import { McpApps } from '../sections/McpApps'
import { ProfileGuide } from '../sections/ProfileGuide'
import { Proof } from '../sections/Proof'
import { Releases } from '../sections/Releases'
import { SECTIONS } from '../sections/layouts'

/*
  The order and the layout of every section come from src/sections/layouts.ts.
  This file only maps a component to each id, so the narrative is in one place.
*/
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
  'mcp-apps': McpApps,
  'whats-new': Releases,
  install: Install,
  connect: Connect,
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
