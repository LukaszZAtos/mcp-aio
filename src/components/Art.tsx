import { cx } from '../lib/cx'

/*
  Decorative and explanatory SVG drawn in code, in the page palette. No images,
  no generated art, no gradient: every path is here and uses a palette variable.
*/

const SHAPES: Record<string, string> = {
  stack: 'M12 3 3 7.5 12 12l9-4.5L12 3ZM3 12l9 4.5 9-4.5M3 16.5 12 21l9-4.5',
  file: 'M7 3h7l4 4v14H7V3Zm7 0v4h4M10 12h5M10 16h5',
  git: 'M6 4v9a5 5 0 0 0 5 5h7M6 20a2 2 0 1 0 0-4 2 2 0 0 0 0 4Zm12-4a2 2 0 1 0 0-4 2 2 0 0 0 0 4Z',
  check: 'M4 12.5l5 5L20 6',
  box: 'M4 8l8-4 8 4v8l-8 4-8-4V8Zm0 0 8 4 8-4M12 12v8',
  globe: 'M12 3a9 9 0 1 0 0 18 9 9 0 0 0 0-18Zm-9 9h18M12 3c3 3 3 15 0 18-3-3-3-15 0-18Z',
  spark: 'M12 4v4M12 16v4M4 12h4M16 12h4M6.5 6.5 9 9M15 15l2.5 2.5M17.5 6.5 15 9M9 15l-2.5 2.5',
  cloud: 'M7 18a4 4 0 0 1 .6-8A5.5 5.5 0 0 1 18 10.5 3.75 3.75 0 0 1 17.5 18H7Z',
  shield: 'M12 3l7 3v6c0 4-3 7-7 9-4-2-7-5-7-9V6l7-3Zm-3 9 2 2 4-4',
  nodes: 'M4 6h5v4H4V6Zm11 8h5v4h-5v-4ZM9 8h4a3 3 0 0 1 3 3v3M7.5 21v-6',
  db: 'M4 7c0-1.7 3.6-3 8-3s8 1.3 8 3-3.6 3-8 3-8-1.3-8-3Zm0 0v10c0 1.7 3.6 3 8 3s8-1.6 8-3V7M4 12c0 1.7 3.6 3 8 3s8-1.3 8-3',
  pulse: 'M3 12h4l2-5 4 10 2-5h6',
  cube: 'M12 3l8 4.5v9L12 21l-8-4.5v-9L12 3Zm0 0v18M4 7.5l8 4.5 8-4.5',
}

function shapeFor(group: string): string {
  if (/optimization|evolution|trajectory|evaluation|promotion|routing|reflections|outcomes|dojo/.test(group)) return 'pulse'
  if (/memory|skills|sources|prompts|artifacts/.test(group)) return 'stack'
  if (/git/.test(group)) return 'git'
  if (/files|environment/.test(group)) return 'file'
  if (/test/.test(group)) return 'check'
  if (/sandbox|processes|workflows|automations/.test(group)) return 'box'
  if (/web|http|browser|bridge|gateway/.test(group)) return 'globe'
  if (/ai|inference|rag|graph/.test(group)) return 'spark'
  if (/apps|cloudflare/.test(group)) return 'cloud'
  if (/secrets|tokens|audit|governance|handover|security/.test(group)) return 'shield'
  if (/orchestrator|tasks|goals|product/.test(group)) return 'nodes'
  if (/sqlite/.test(group)) return 'db'
  return 'cube'
}

/** A large, faint motif for a section corner. Decoration only, never moving. */
export function SectionMark({ shape, className }: { shape: keyof typeof SHAPES; className?: string }) {
  return (
    <svg
      aria-hidden
      viewBox="0 0 24 24"
      className={cx('pointer-events-none absolute hidden text-brand/10 sm:block', className)}
      fill="none"
      stroke="currentColor"
      strokeWidth="0.5"
      strokeLinecap="round"
      strokeLinejoin="round"
    >
      <path d={SHAPES[shape]!} />
    </svg>
  )
}

/** A 20 px glyph for a tool group, picked by what the group does. */
export function GroupGlyph({ group, className }: { group: string; className?: string }) {
  const d = SHAPES[shapeFor(group)]!
  return (
    <svg viewBox="0 0 24 24" aria-hidden className={cx('size-[18px]', className)} fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round">
      <path d={d} />
    </svg>
  )
}

const FEATURE: Record<string, string> = {
  time: 'M12 21a9 9 0 1 0 0-18 9 9 0 0 0 0 18Zm0-13v5l3.5 2',
  money: 'M12 4v16M16 8c0-1.7-1.8-3-4-3s-4 1.1-4 2.6S9.4 10 12 10.4s4 1.2 4 2.9-1.8 2.7-4 2.7-4-1.1-4-2.7',
  resources: 'M4 18a8 8 0 1 1 16 0M12 18l3.5-4.5',
  risk: 'M12 3l7 3v6c0 4-3 7-7 9-4-2-7-5-7-9V6l7-3Zm0 6v4m0 3h.01',
}

/** One glyph per argument: time, money, resources, risk. */
export function FeatureGlyph({ kind, className }: { kind: 'time' | 'money' | 'resources' | 'risk'; className?: string }) {
  return (
    <svg viewBox="0 0 24 24" aria-hidden className={cx('size-4', className)} fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round">
      <path d={FEATURE[kind]!} />
    </svg>
  )
}
