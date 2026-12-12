import { FlowDiagram, PhosphorScan } from '../components/Art'
import { CountUp } from '../components/CountUp'
import { Container } from '../components/Container'
import { Reveal } from '../components/Reveal'
import { SectionHeading } from '../components/SectionHeading'
import { GROUP_COUNTS } from '../chart-data'
import { CHARTS } from '../content'
import { FACTS, MEASURED } from '../facts'
import { cx } from '../lib/cx'
import { useInView } from '../lib/useInView'

/*
  Four charts, all fed by the registry and by measurements taken from the
  repository. Every chart is one `role="img"` block with a full sentence in
  `aria-label`, a visible legend where colour carries meaning, and bars that
  grow once when they enter the viewport (no growth under reduced motion).
*/
export function Charts() {
  return (
    <section id="charts" className="scroll-mt-24 border-t border-white/6 bg-[linear-gradient(180deg,#08100f,#050b0d)] py-24 sm:py-28" aria-labelledby="charts-title">
      <Container wide>
        <SectionHeading as="h2" eyebrow={CHARTS.eyebrow} title={CHARTS.title} sub={CHARTS.sub} />
        <PhosphorScan className="mt-10 opacity-60" />

        <Reveal className="mt-6">
          <FlowDiagram />
        </Reveal>

        <div className="mt-4 grid items-start gap-4 lg:grid-cols-[1.08fr_0.92fr]">
          <Reveal>
            <GroupBars />
          </Reveal>
          <Reveal delay={80} className="grid min-w-0 gap-4">
            <ManifestBars />
            <SmallCaps />
            <SuiteRing />
          </Reveal>
        </div>

        <p className="mt-8 text-center font-mono text-[12px] text-faint">
          sources · console/agent-env-mcp-server/src/tools/env.ts · src/config.ts · tools/list over stdio at {MEASURED.ref} · GitHub Actions
        </p>
      </Container>
    </section>
  )
}

const TIER = (n: number) => (n >= 10 ? '#ff9f2e' : n >= 5 ? '#ffd166' : '#cf9331')
const MAX = GROUP_COUNTS[0]?.tools ?? 1

function GroupBars() {
  const { ref, seen } = useInView<HTMLDivElement>()
  const largest = GROUP_COUNTS[0]
  const label = `${FACTS.groups} tool groups, from 1 to ${largest?.tools} tools. The largest is ${largest?.group} with ${largest?.tools}, then ${GROUP_COUNTS[1]?.group} with ${GROUP_COUNTS[1]?.tools} and ${GROUP_COUNTS[2]?.group} with ${GROUP_COUNTS[2]?.tools}. The smallest are ${GROUP_COUNTS.filter((g) => g.tools === 1).map((g) => g.group).join(', ')} with 1 each.`

  return (
    <div ref={ref} className="depth lift min-w-0 rounded-card bg-surface p-5 sm:p-6">
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <h3 className="text-[18px] font-medium">Tools per group</h3>
        <span className="font-mono text-[12px] text-brand-text">
          <CountUp value={FACTS.tools} /> tools · {FACTS.groups} groups
        </span>
      </div>

      <ul className="mt-4 flex flex-wrap gap-x-5 gap-y-1.5 font-mono text-[11.5px] text-muted" aria-label="Colour key">
        <Legend color="#ff9f2e" text="10 or more" />
        <Legend color="#ffd166" text="5 to 9" />
        <Legend color="#cf9331" text="1 to 4" />
      </ul>

      <div role="img" aria-label={label} className="mt-4">
        <ul className="grid gap-[3px]">
          {GROUP_COUNTS.map((g, i) => (
            <li key={g.group} className="grid grid-cols-[minmax(0,8.6rem)_minmax(0,1fr)_2rem] items-center gap-2 sm:grid-cols-[minmax(0,11rem)_minmax(0,1fr)_2.5rem]">
              <span className="truncate font-mono text-[11px] text-muted sm:text-[11.5px]" title={g.group}>{g.group}</span>
              <span className="h-[7px] overflow-hidden rounded-full bg-white/6">
                <span
                  className="block h-full rounded-full"
                  style={{
                    width: seen ? `${(g.tools / MAX) * 100}%` : '0%',
                    minWidth: seen ? 3 : 0,
                    background: TIER(g.tools),
                    transition: 'width 620ms cubic-bezier(.22,1,.36,1)',
                    transitionDelay: `${Math.min(i, 30) * 11}ms`,
                  }}
                />
              </span>
              <span className="text-right font-mono text-[11px] tabular-nums text-[#c6d2cf] sm:text-[11.5px]">{g.tools}</span>
            </li>
          ))}
        </ul>
      </div>
    </div>
  )
}

function Legend({ color, text }: { color: string; text: string }) {
  return (
    <li className="inline-flex items-center gap-1.5">
      <span aria-hidden className="size-2 rounded-full" style={{ background: color }} />
      {text}
    </li>
  )
}

function ManifestBars() {
  const { ref, seen } = useInView<HTMLDivElement>()
  const { full, coding, gateway } = MEASURED.manifest
  const rows = [
    { key: 'full', label: 'full catalogue', tools: full.tools, tokens: full.tokens, color: '#cf9331' },
    { key: 'coding', label: 'coding profile', tools: coding.tools, tokens: coding.tokens, color: '#ff9f2e' },
    { key: 'gateway', label: 'gateway profile', tools: gateway.tools, tokens: gateway.tokens, color: '#2ec4b6' },
  ]
  const savedCoding = Math.round((1 - coding.tokens / full.tokens) * 100)
  const savedGateway = Math.round((1 - gateway.tokens / full.tokens) * 100)
  const label = `Tool manifest in estimated tokens: the full catalogue is ${full.tokens.toLocaleString('en-US')}, the coding profile ${coding.tokens.toLocaleString('en-US')} and the gateway profile ${gateway.tokens.toLocaleString('en-US')}. The coding profile saves ${savedCoding} percent and the gateway profile ${savedGateway} percent.`

  return (
    <div ref={ref} className="depth lift min-w-0 rounded-card bg-surface p-5 sm:p-6">
      <h3 className="text-[18px] font-medium">What a turn pays before the task</h3>
      <p className="mt-1.5 text-[14px] leading-relaxed text-muted">Tool definitions are sent on every connection. A profile decides how much of the catalogue goes with them.</p>

      <div role="img" aria-label={label} className="mt-5 grid gap-3">
        {rows.map((r, i) => (
          <div key={r.key}>
            <div className="flex items-baseline justify-between gap-3">
              <span className="font-mono text-[12px] text-[#c6d2cf]">{r.label}</span>
              <span className="font-mono text-[12px] tabular-nums text-fg">
                {r.tokens.toLocaleString('en-US')} tok
                <span className="ml-1.5 text-[11px] text-faint">{r.tools} tools</span>
              </span>
            </div>
            <span className="mt-1.5 block h-[10px] overflow-hidden rounded-full bg-white/6">
              <span
                className="block h-full rounded-full"
                style={{
                  width: seen ? `${(r.tokens / full.tokens) * 100}%` : '0%',
                  minWidth: seen ? 3 : 0,
                  background: r.color,
                  transition: 'width 700ms cubic-bezier(.22,1,.36,1)',
                  transitionDelay: `${140 + i * 90}ms`,
                }}
              />
            </span>
          </div>
        ))}
      </div>

      <dl className="mt-5 grid grid-cols-2 gap-3 border-t border-white/6 pt-4">
        <div>
          <dd className="halo text-[26px] leading-none text-brand-text"><CountUp value={savedCoding} suffix="%" /></dd>
          <dt className="mt-1 text-[12.5px] text-faint">fewer tokens, coding</dt>
        </div>
        <div>
          <dd className="halo text-[26px] leading-none text-[#2ec4b6]"><CountUp value={savedGateway} suffix="%" /></dd>
          <dt className="mt-1 text-[12.5px] text-faint">fewer tokens, gateway</dt>
        </div>
      </dl>
    </div>
  )
}

function SmallCaps() {
  const { ref, seen } = useInView<HTMLDivElement>()
  const capShare = (MEASURED.resultCap.tokens / MEASURED.window) * 100
  const groupShare = (MEASURED.manifest.coding.groups / FACTS.groups) * 100
  const label = `A tool result is capped at ${MEASURED.resultCap.chars.toLocaleString('en-US')} characters, about ${MEASURED.resultCap.tokens.toLocaleString('en-US')} tokens, ${Math.round(capShare)} percent of a ${MEASURED.window.toLocaleString('en-US')}-token window. The coding profile exposes ${MEASURED.manifest.coding.groups} of the ${FACTS.groups} groups, ${Math.round(groupShare)} percent of the catalogue.`

  return (
    <div ref={ref} className="depth lift min-w-0 rounded-card bg-surface p-5 sm:p-6">
      <h3 className="text-[18px] font-medium">Two limits that hold</h3>
      <div role="img" aria-label={label} className="mt-4 grid gap-4 sm:grid-cols-2">
        <Tile
          value={`${(MEASURED.resultCap.chars / 1000).toFixed(0)}k`}
          unit="chars per result"
          fill={capShare}
          seen={seen}
          note={`About ${MEASURED.resultCap.tokens.toLocaleString('en-US')} tokens: ${Math.round(capShare)}% of a 200k window. Head and tail are kept.`}
        />
        <Tile
          value={`${MEASURED.manifest.coding.groups}`}
          unit={`of ${FACTS.groups} groups`}
          fill={groupShare}
          seen={seen}
          note={`The coding profile: ${Math.round(groupShare)}% of the catalogue, and every tool a coding session reaches for.`}
        />
      </div>
    </div>
  )
}

function Tile({ value, unit, fill, seen, note }: { value: string; unit: string; fill: number; seen: boolean; note: string }) {
  return (
    <div className="rounded-[14px] bg-[#02080a] p-3.5 ring-1 ring-inset ring-white/8">
      <p className="text-[24px] leading-none text-fg">{value}</p>
      <p className="mt-1 font-mono text-[11.5px] text-faint">{unit}</p>
      <span className="mt-3 block h-[6px] overflow-hidden rounded-full bg-white/8">
        <span
          className="block h-full rounded-full bg-brand"
          style={{ width: seen ? `${Math.max(fill, 1.5)}%` : '0%', transition: 'width 800ms cubic-bezier(.22,1,.36,1) 200ms' }}
        />
      </span>
      <p className="mt-2.5 text-[12.5px] leading-relaxed text-muted">{note}</p>
    </div>
  )
}

const R = 44
const CIRC = 2 * Math.PI * R

function SuiteRing() {
  const { ref, seen } = useInView<HTMLDivElement>()
  const ok = MEASURED.ci.status === 'success'
  const label = `${FACTS.suites} test suites in the repository. The last CI run on main, commit ${MEASURED.ref} on ${MEASURED.date}, ${ok ? 'succeeded' : 'did not succeed'}.`

  return (
    <div ref={ref} className="depth lift min-w-0 rounded-card bg-surface p-5 sm:p-6">
      <h3 className="text-[18px] font-medium">Suites, and the run that proves them</h3>
      <div role="img" aria-label={label} className="mt-4 flex items-center gap-5">
        <div className="relative shrink-0">
          <svg viewBox="0 0 108 108" className="size-[108px] -rotate-90" aria-hidden fill="none">
            <circle cx="54" cy="54" r="52" stroke="#ff9f2e" strokeOpacity="0.22" strokeDasharray="2 7" className="animate-spin-slow" style={{ transformOrigin: '54px 54px' }} />
            <circle cx="54" cy="54" r={R} stroke="rgb(255 214 170 / 0.14)" strokeWidth="7" />
            <circle
              cx="54"
              cy="54"
              r={R}
              stroke="#ff9f2e"
              strokeWidth="7"
              strokeLinecap="round"
              strokeDasharray={CIRC}
              style={{ strokeDashoffset: seen ? 0 : CIRC, transition: 'stroke-dashoffset 900ms cubic-bezier(.22,1,.36,1)' }}
            />
          </svg>
          <div className="absolute inset-0 grid place-items-center text-center">
            <div>
              <p className="text-[26px] leading-none text-fg"><CountUp value={FACTS.suites} /></p>
              <p className="mt-1 font-mono text-[10.5px] tracking-[0.04em] text-faint">suites</p>
            </div>
          </div>
        </div>
        <div className="min-w-0">
          <p className="flex items-center gap-2 text-[14px] text-fg">
            <span aria-hidden className={cx('size-2 shrink-0 rounded-full', ok ? 'bg-[#2ec4b6]' : 'bg-[#ff8f7a]')} />
            CI on main
            <span className={cx('font-mono text-[12px]', ok ? 'text-[#2ec4b6]' : 'text-[#ff8f7a]')}>{MEASURED.ci.status}</span>
          </p>
          <p className="mt-1.5 font-mono text-[11.5px] text-faint">{MEASURED.ref} · {MEASURED.date}</p>
          <p className="mt-3 text-[13px] leading-relaxed text-muted">Orange ring: suites counted in the repository. Teal dot: the last run on main passed.</p>
        </div>
      </div>
    </div>
  )
}
