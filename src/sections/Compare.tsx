import { SectionMark } from '../components/Art'
import { Container } from '../components/Container'
import { Reveal } from '../components/Reveal'
import { SectionHeading } from '../components/SectionHeading'
import { COMPARE } from '../content'
import { FACTS, MEASURED } from '../facts'
import { CLIENT_PROFILES } from '../profile-data'

/*
  The same server at three sizes. Every number in the table is measured: the
  tool and group counts come from the registry, the token count from
  `tools/list` over stdio at MEASURED.ref, and the saving is arithmetic on
  those two rows. A real table on a wide screen, one card per profile on a
  phone, both fed by the same array.
*/

const { full, coding, gateway } = MEASURED.manifest
const gatewayGroups = CLIENT_PROFILES.find((p) => p.id === 'gateway')?.groups.length ?? 1

const ROWS = [
  {
    id: 'full',
    label: 'Full catalogue',
    color: '#cf9331',
    tools: full.tools,
    groups: FACTS.groups,
    tokens: full.tokens,
    body: 'Every registered group. Nothing filtered, nothing left out.',
  },
  {
    id: 'coding',
    label: 'Coding profile',
    color: '#ff9f2e',
    tools: coding.tools,
    groups: coding.groups,
    tokens: coding.tokens,
    body: 'Environment, files, memory, skills, git, test, sandbox and artifacts.',
  },
  {
    id: 'gateway',
    label: 'Gateway profile',
    color: '#2ec4b6',
    tools: gateway.tools,
    groups: gatewayGroups,
    tokens: gateway.tokens,
    body: 'tool_search, tool_dispatch and code_mode_exec; the rest is reached by calling them.',
  },
].map((r) => ({ ...r, saved: Math.round((1 - r.tokens / full.tokens) * 100) }))

export function Compare() {
  return (
    <section
      id="compare"
      aria-labelledby="compare-title"
      className="relative scroll-mt-24 overflow-hidden border-t border-white/6 bg-[linear-gradient(180deg,#050b0d,#08100f)] py-24 sm:py-28"
    >
      <SectionMark shape="cube" className="top-10 right-4 size-[260px]" />
      <Container wide>
        <SectionHeading as="h2" id="compare-title" eyebrow={COMPARE.eyebrow} title={COMPARE.title} sub={COMPARE.sub} />

        <Reveal className="mt-12">
          <div className="depth overflow-hidden rounded-card bg-surface">
            <table className="hidden w-full text-left sm:table">
              <caption className="sr-only">
                Tools, groups and schema tokens per turn for three client profiles, measured at {MEASURED.ref}.
              </caption>
              <thead>
                <tr className="border-b border-white/8 font-mono text-[11.5px] text-faint">
                  <th scope="col" className="px-5 py-3.5 font-normal">Profile</th>
                  <th scope="col" className="px-4 py-3.5 text-right font-normal">Tools</th>
                  <th scope="col" className="px-4 py-3.5 text-right font-normal">Groups</th>
                  <th scope="col" className="px-4 py-3.5 font-normal">Schema tokens per turn</th>
                  <th scope="col" className="px-5 py-3.5 text-right font-normal">Saved</th>
                </tr>
              </thead>
              <tbody>
                {ROWS.map((r) => (
                  <tr key={r.id} className="border-t border-white/6">
                    <th scope="row" className="px-5 py-4 align-top font-normal">
                      <span className="flex items-center gap-2 text-[15px] font-medium text-fg">
                        <span aria-hidden className="size-2 shrink-0 rounded-full" style={{ background: r.color }} />
                        {r.label}
                      </span>
                      <span className="mt-1 block max-w-[36ch] text-[13px] leading-relaxed text-muted">{r.body}</span>
                    </th>
                    <td className="px-4 py-4 text-right align-top font-mono text-[13.5px] tabular-nums text-fg">{r.tools}</td>
                    <td className="px-4 py-4 text-right align-top font-mono text-[13.5px] tabular-nums text-fg">{r.groups}</td>
                    <td className="px-4 py-4 align-top">
                      <span className="font-mono text-[13.5px] tabular-nums text-fg">{r.tokens.toLocaleString('en-US')}</span>
                      <span className="mt-2 block h-[6px] overflow-hidden rounded-full bg-white/6">
                        <span
                          className="block h-full rounded-full"
                          style={{ width: `${(r.tokens / full.tokens) * 100}%`, minWidth: 4, background: r.color }}
                        />
                      </span>
                    </td>
                    <td className="px-5 py-4 text-right align-top font-mono text-[13.5px] tabular-nums text-brand-text">
                      {r.saved === 0 ? '—' : `${r.saved}%`}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>

            <ul className="grid gap-px sm:hidden">
              {ROWS.map((r) => (
                <li key={r.id} className="bg-surface p-5">
                  <div className="flex items-baseline justify-between gap-3">
                    <h3 className="flex items-center gap-2 text-[15.5px] font-medium text-fg">
                      <span aria-hidden className="size-2 shrink-0 rounded-full" style={{ background: r.color }} />
                      {r.label}
                    </h3>
                    <span className="font-mono text-[13px] text-brand-text">{r.saved === 0 ? 'baseline' : `−${r.saved}%`}</span>
                  </div>
                  <p className="mt-1 text-[13.5px] leading-relaxed text-muted">{r.body}</p>
                  <dl className="mt-3 grid grid-cols-3 gap-2">
                    <div>
                      <dd className="font-mono text-[15px] tabular-nums text-fg">{r.tools}</dd>
                      <dt className="font-mono text-[11px] text-faint">tools</dt>
                    </div>
                    <div>
                      <dd className="font-mono text-[15px] tabular-nums text-fg">{r.groups}</dd>
                      <dt className="font-mono text-[11px] text-faint">groups</dt>
                    </div>
                    <div>
                      <dd className="font-mono text-[15px] tabular-nums text-fg">{r.tokens.toLocaleString('en-US')}</dd>
                      <dt className="font-mono text-[11px] text-faint">tokens</dt>
                    </div>
                  </dl>
                  <span aria-hidden className="mt-3 block h-[6px] overflow-hidden rounded-full bg-white/6">
                    <span
                      className="block h-full rounded-full"
                      style={{ width: `${(r.tokens / full.tokens) * 100}%`, minWidth: 4, background: r.color }}
                    />
                  </span>
                </li>
              ))}
            </ul>
          </div>
        </Reveal>

        <p className="mx-auto mt-6 max-w-[720px] text-center font-mono text-[12px] leading-relaxed text-faint">{COMPARE.note}</p>
      </Container>
    </section>
  )
}
