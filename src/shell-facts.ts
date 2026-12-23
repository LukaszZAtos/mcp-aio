/*
  The first-screen subset of the facts in src/facts.ts. The shell copy and the
  hero render before the below-the-fold chunks load, so they read these small
  constants; the full facts module stays in the on-demand chunks. Keep these
  values in sync with src/facts.ts (check:facts validates that file).
*/
export const FACTS = {
  version: '0.1.75',
  tools: 392,
  groups: 52,
  hosts: 20,
  suites: 88,
  profiles: 7,
} as const

export const MEASURED = {
  manifest: {
    gateway: { tools: 5, tokens: 2554 },
    coding: { tools: 40, groups: 8, tokens: 20995 },
    full: { tools: 392, tokens: 196841 },
  },
} as const
