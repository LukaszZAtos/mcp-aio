import { useState } from 'react'

import { Container } from '../components/Container'
import { SectionHeading } from '../components/SectionHeading'
import { cx } from '../lib/cx'
import {
  PROFILE_GUIDE_HEAD,
  PROFILE_GUIDE_SOURCE,
  PROFILE_GOALS,
  PROFILE_ROWS,
  type GoalId,
} from '../profile-guide-content'

/*
  Layout: table. A lightweight goal switcher names a recommended profile and
  its measured tools/list size; the table lists all seven profiles cheapest
  first. No numbers are stored here: rows come from facts and profile data.
*/
export function ProfileGuide() {
  const [goalId, setGoalId] = useState<GoalId>('chat')
  const goal = PROFILE_GOALS.find((item) => item.id === goalId) ?? PROFILE_GOALS[0]
  const rec = PROFILE_ROWS.find((row) => row.id === goal.profile) ?? PROFILE_ROWS[0]

  return (
    <section id="profiles" className="scroll-mt-24 band-panel rhythm-mid" aria-labelledby="profiles-title">
      <Container>
        <SectionHeading
          id="profiles-title"
          eyebrow={PROFILE_GUIDE_HEAD.eyebrow}
          title={PROFILE_GUIDE_HEAD.title}
          sub={PROFILE_GUIDE_HEAD.sub}
        />

        <div className="col-span-12 mt-10 min-w-0">
          <div className="grid gap-x-10 gap-y-8 lg:grid-cols-12">
            <div className="min-w-0 lg:col-span-5">
              <h3 className="text-[18px] leading-[1.25] font-semibold text-fg">Start with what you do most</h3>
              <p className="mt-2 max-w-[42ch] t-body-sm leading-[1.5] text-muted">
                Pick one goal. The recommendation uses the token cost and tool count measured from the repository.
              </p>

              <div role="group" aria-label="Choose your main goal" className="mt-4 flex flex-wrap gap-2">
                {PROFILE_GOALS.map((item) => {
                  const active = item.id === goal.id
                  return (
                    <button
                      key={item.id}
                      type="button"
                      aria-pressed={active}
                      onClick={() => setGoalId(item.id)}
                      className={cx(
                        'min-h-10 rounded-full border px-3.5 py-2 text-left font-mono text-[12px] leading-[1.3] transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand',
                        active
                          ? 'border-brand bg-brand text-on-brand'
                          : 'border-line-strong bg-raised text-muted hover:border-brand/50 hover:text-fg',
                      )}
                    >
                      {item.label}
                    </button>
                  )
                })}
              </div>

              <p className="mt-4 max-w-[42ch] t-body-sm leading-[1.5] text-faint">
                A profile filters <code className="font-mono text-[12px] text-soft">tools/list</code> on the same server;
                it does not install or start anything extra.
              </p>
            </div>

            <div className="min-w-0 lg:col-span-7">
              <div className="rounded-card border border-line-strong bg-raised p-5 sm:p-6" aria-live="polite">
                <p className="font-mono text-[11px] uppercase tracking-[0.12em] text-brand-text">Recommended profile</p>
                <div className="mt-2 flex flex-wrap items-center gap-x-3 gap-y-2">
                  <h3 className="text-[24px] leading-[1.2] font-semibold tracking-[-0.01em] text-fg">{rec.id}</h3>
                  <span className="rounded-full border border-line-strong px-2 py-0.5 font-mono text-[10px] uppercase tracking-[0.08em] text-muted">
                    {rec.access === 'read' ? 'read-only' : 'read and write'}
                  </span>
                  {rec.isDefault && (
                    <span className="rounded-full border border-brand/40 bg-brand/10 px-2 py-0.5 font-mono text-[10px] uppercase tracking-[0.08em] text-brand-text">
                      Default recommendation
                    </span>
                  )}
                </div>
                <p className="mt-2 max-w-[54ch] t-body-sm leading-[1.5] text-muted">{rec.use}</p>

                <dl className="mt-5 grid grid-cols-2 gap-4 border-t border-line pt-5">
                  <div>
                    <dt className="font-mono text-[11px] uppercase tracking-[0.1em] text-faint">Tools</dt>
                    <dd className="mt-1 t-h2 tabular-nums text-fg">{rec.tools}</dd>
                    <dd className="mt-1 t-body-sm text-muted">
                      in <code className="font-mono text-[12px] text-soft">tools/list</code>
                    </dd>
                  </div>
                  <div>
                    <dt className="font-mono text-[11px] uppercase tracking-[0.1em] text-faint">Token cost</dt>
                    <dd className="mt-1 t-h2 tabular-nums text-fg">{rec.tokens.toLocaleString('en-US')}</dd>
                    <dd className="mt-1 t-body-sm text-muted">
                      estimated tokens per <code className="font-mono text-[12px] text-soft">tools/list</code>
                    </dd>
                  </div>
                </dl>
              </div>
            </div>
          </div>

          <div className="mt-10 border-t border-line pt-8">
            <div className="flex flex-wrap items-baseline justify-between gap-x-6 gap-y-2">
              <h3 className="text-[18px] leading-[1.25] font-semibold text-fg">All seven profiles, cheapest first</h3>
              <p className="font-mono text-[11px] text-faint">measured {PROFILE_GUIDE_SOURCE.measured}</p>
            </div>

            <div className="mt-4 border-t border-line-strong sm:hidden">
              {PROFILE_ROWS.map((row) => (
                <div key={row.id} className="border-b border-line py-4 last:border-b-0">
                  <div className="flex flex-wrap items-center gap-x-2 gap-y-1.5">
                    <h4 className="font-mono text-[14px] font-medium text-fg">{row.id}</h4>
                    {row.isDefault && (
                      <span className="rounded-full border border-brand/40 bg-brand/10 px-2 py-0.5 font-mono text-[10px] leading-[1.35] text-brand-text">
                        Default recommendation
                      </span>
                    )}
                    <span className="font-mono text-[10px] text-faint">
                      {row.access === 'read' ? 'read-only' : 'read and write'}
                    </span>
                  </div>
                  <p className="mt-2 t-body-sm leading-[1.45] text-muted">{row.use}</p>
                  <div className="mt-2 flex flex-wrap gap-x-4 gap-y-1 font-mono text-[12px] text-fg">
                    <span>
                      <span className="text-faint">tools</span> {row.tools}
                    </span>
                    <span>
                      <span className="text-faint">tools/list</span> {row.tokens.toLocaleString('en-US')} tokens
                    </span>
                  </div>
                </div>
              ))}
            </div>

            <div className="mt-4 hidden max-w-full overflow-x-auto sm:block">
              <table className="w-full min-w-[540px] border-collapse text-left">
                <caption className="sr-only">
                  All seven client profiles sorted from the lowest to the highest tools/list token cost.
                </caption>
                <thead>
                  <tr className="border-b border-line-strong">
                    <th scope="col" className="pb-2.5 pr-3 font-mono text-[11px] font-normal uppercase tracking-[0.08em] text-faint sm:pr-4">
                      Profile
                    </th>
                    <th scope="col" className="pb-2.5 pr-3 text-right font-mono text-[11px] font-normal uppercase tracking-[0.08em] text-faint sm:pr-4">
                      Tools
                    </th>
                    <th scope="col" className="pb-2.5 pr-3 text-right font-mono text-[11px] font-normal uppercase tracking-[0.08em] text-faint sm:pr-4">
                      tools/list tokens
                    </th>
                    <th scope="col" className="pb-2.5 font-mono text-[11px] font-normal uppercase tracking-[0.08em] text-faint">
                      What it is for
                    </th>
                  </tr>
                </thead>
                <tbody>
                  {PROFILE_ROWS.map((row) => (
                    <tr key={row.id} className="border-b border-line align-top last:border-b-0">
                      <th scope="row" className="py-3.5 pr-3 text-left font-normal sm:pr-4">
                        <span className="block font-mono text-[12px] font-medium text-fg sm:text-[13px]">{row.id}</span>
                        {row.isDefault && (
                          <span className="mt-1 block w-fit rounded-full border border-brand/40 bg-brand/10 px-2 py-0.5 font-mono text-[10px] leading-[1.35] text-brand-text">
                            Default recommendation
                          </span>
                        )}
                        <span className="mt-1 block font-mono text-[10px] text-faint">
                          {row.access === 'read' ? 'read-only' : 'read and write'}
                        </span>
                      </th>
                      <td className="py-3.5 pr-3 text-right align-top font-mono text-[12px] whitespace-nowrap tabular-nums text-fg sm:pr-4 sm:text-[13px]">
                        {row.tools}
                      </td>
                      <td className="py-3.5 pr-3 text-right align-top font-mono text-[12px] whitespace-nowrap tabular-nums text-fg sm:pr-4 sm:text-[13px]">
                        {row.tokens.toLocaleString('en-US')}
                      </td>
                      <td className="py-3.5 align-top">
                        <p className="max-w-[52ch] t-body-sm leading-[1.45] text-muted [overflow-wrap:anywhere]">{row.use}</p>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <p className="mt-4 max-w-[80ch] t-body-sm leading-[1.5] text-faint">
              Source:{' '}
              <a
                href={PROFILE_GUIDE_SOURCE.gateway}
                target="_blank"
                rel="noreferrer"
                className="text-brand-text underline decoration-brand/40 underline-offset-4 hover:decoration-brand"
              >
                gateway.md
              </a>
              ,{' '}
              <a
                href={PROFILE_GUIDE_SOURCE.profiles}
                target="_blank"
                rel="noreferrer"
                className="text-brand-text underline decoration-brand/40 underline-offset-4 hover:decoration-brand"
              >
                env.ts
              </a>{' '}
              and <code className="font-mono text-[12px] text-soft">src/profile-data.ts</code>. Token estimates use 4
              characters per token; the meta-tool text is included.
            </p>
          </div>
        </div>
      </Container>
    </section>
  )
}
