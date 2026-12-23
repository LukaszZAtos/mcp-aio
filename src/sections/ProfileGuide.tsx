import { Bars } from '../components/charts/Bars'
import { Container } from '../components/Container'
import { SectionHeading } from '../components/SectionHeading'
import { formatNumber, useI18n } from '../i18n'
import { useLazyCopy } from '../i18n/useLazyCopy'
import profileTokenCost from '../profile-token-cost.generated.json'

type CostRow = {
  id: string
  tools: number
  pages: number
  jsonChars: number
  estimatedTokens: number
  descriptionChars: number
}

type StartKind = 'gateway' | 'code'

/*
  Layout: table + small chart. Every cost number is read from
  src/profile-token-cost.generated.json (real /mcp tools/list per profile);
  no figure is typed here. The table stacks into cards on a phone so the tool
  count and token number never need sideways scrolling. Starting badges call
  out gateway for a small always-on agent and coding / orchestrator for code
  work. The saving chart uses the existing Bars chart and Retro palette
  tokens, and compares the smallest profile with full.
*/
const DATA: { generatedAt: string; tokenEstimate: string; profiles: CostRow[] } = profileTokenCost
const ROWS = [...DATA.profiles].sort((a, b) => a.estimatedTokens - b.estimatedTokens)
const STARTS: Record<string, StartKind | undefined> = {
  gateway: 'gateway',
  coding: 'code',
  orchestrator: 'code',
}

export function ProfileGuide() {
  const { lang } = useI18n()
  const lazy = useLazyCopy()
  if (!lazy) return <section id="profiles" className="scroll-mt-24 band-panel rhythm-mid" aria-busy="true" />
  const g = lazy.profileGuide
  const num = (value: number, digits = 0) => formatNumber(value, lang, digits)
  const date = DATA.generatedAt.slice(0, 10)
  const gateway = ROWS.find((row) => row.id === 'gateway')!
  const full = ROWS.find((row) => row.id === 'full')!
  const saving = full.estimatedTokens - gateway.estimatedTokens
  const times = Math.round(full.estimatedTokens / gateway.estimatedTokens)
  const label = (id: string) => lazy.profiles[id as keyof typeof lazy.profiles]?.label ?? id
  const badge = (kind: StartKind | undefined) =>
    kind === 'gateway' ? g.startGateway : kind === 'code' ? g.startCode : null

  return (
    <section id="profiles" className="scroll-mt-24 band-panel rhythm-mid" aria-labelledby="profiles-title" data-profile-guide>
      <Container>
        <SectionHeading
          id="profiles-title"
          eyebrow={g.head.eyebrow}
          title={g.head.title}
          sub={g.head.sub(date, num(gateway.estimatedTokens), num(full.estimatedTokens))}
        />

        <div className="col-span-12 mt-10 min-w-0">
          <div className="grid gap-4 border-t border-line pt-8 sm:grid-cols-2">
            <div className="rounded-card border border-line-strong bg-raised p-5 sm:p-6" data-profile-guide-start="gateway">
              <p className="font-mono text-[11px] uppercase tracking-[0.12em] text-brand-text">{g.startLabel}</p>
              <h3 className="mt-2 flex flex-wrap items-baseline gap-x-2 gap-y-1 text-[20px] leading-[1.25] font-semibold tracking-[-0.01em] text-fg">
                <code className="font-mono text-[16px] text-brand-text">gateway</code>
                <span className="text-faint" aria-hidden>·</span>
                <span>{g.startGateway}</span>
              </h3>
              <p className="mt-2 max-w-[56ch] t-body-sm leading-[1.5] text-muted">{g.startGatewayLine}</p>
            </div>

            <div className="rounded-card border border-line-strong bg-raised p-5 sm:p-6" data-profile-guide-start="code">
              <p className="font-mono text-[11px] uppercase tracking-[0.12em] text-brand-text">{g.startLabel}</p>
              <h3 className="mt-2 flex flex-wrap items-baseline gap-x-2 gap-y-1 text-[20px] leading-[1.25] font-semibold tracking-[-0.01em] text-fg">
                <code className="font-mono text-[16px] text-brand-text">coding</code>
                <span className="text-[14px] text-faint">{g.codeOr}</span>
                <code className="font-mono text-[16px] text-brand-text">orchestrator</code>
                <span className="text-faint" aria-hidden>·</span>
                <span>{g.startCode}</span>
              </h3>
              <p className="mt-2 max-w-[56ch] t-body-sm leading-[1.5] text-muted">{g.startCodeLine}</p>
            </div>
          </div>

          <p className="mt-4 max-w-[96ch] t-body-sm leading-[1.5] text-muted" data-profile-guide-worth>
            <span className="font-mono text-[11px] uppercase tracking-[0.1em] text-faint">{g.worthHeading}</span>{' '}
            {g.worthLine}
          </p>

          <div className="mt-8 grid min-w-0 gap-x-10 gap-y-8 lg:grid-cols-12">
            <div className="min-w-0 lg:col-span-7">
              <div className="flex flex-wrap items-baseline justify-between gap-x-6 gap-y-2">
                <h3 className="text-[18px] leading-[1.25] font-semibold text-fg">{g.tableHeading}</h3>
                <p className="font-mono text-[11px] leading-[1.45] text-faint">{g.tableNote(date, DATA.tokenEstimate)}</p>
              </div>

              <div className="mt-4 border-t border-line-strong sm:hidden">
                {ROWS.map((row) => (
                  <div key={row.id} className="border-b border-line py-4 last:border-b-0" data-profile-guide-card={row.id}>
                    <div className="flex flex-wrap items-center gap-x-2 gap-y-1.5">
                      <h4 className="font-mono text-[14px] font-medium text-fg">{label(row.id)}</h4>
                      {STARTS[row.id] && (
                        <span
                          data-profile-guide-card-badge={row.id}
                          className="rounded-full border border-brand/40 bg-brand/10 px-2 py-0.5 font-mono text-[10px] leading-[1.35] text-brand-text"
                        >
                          {badge(STARTS[row.id])}
                        </span>
                      )}
                    </div>
                    <p className="mt-2 t-body-sm leading-[1.45] text-muted">{g.use[row.id as keyof typeof g.use]}</p>
                    <div className="mt-2 flex flex-wrap gap-x-4 gap-y-1 font-mono text-[12px] text-fg">
                      <span>
                        <span className="text-faint">{g.mobileToolsLabel}</span> {row.tools}
                      </span>
                      <span>
                        <span className="text-faint">{g.mobileTokensLabel}</span> {num(row.estimatedTokens)}
                      </span>
                    </div>
                  </div>
                ))}
              </div>

              <div className="mt-4 hidden max-w-full sm:block">
                <table className="w-full border-collapse text-left">
                  <caption className="sr-only">{g.tableCaption}</caption>
                  <thead>
                    <tr className="border-b border-line-strong">
                      <th scope="col" className="pb-2.5 pr-3 font-mono text-[11px] font-normal uppercase tracking-[0.08em] text-faint sm:pr-4">
                        {g.columns.profile}
                      </th>
                      <th scope="col" className="pb-2.5 pr-3 text-right font-mono text-[11px] font-normal uppercase tracking-[0.08em] text-faint sm:pr-4">
                        {g.columns.tools}
                      </th>
                      <th scope="col" className="pb-2.5 pr-3 text-right font-mono text-[11px] font-normal uppercase tracking-[0.08em] text-faint sm:pr-4">
                        {g.columns.tokens}
                      </th>
                      <th scope="col" className="pb-2.5 font-mono text-[11px] font-normal uppercase tracking-[0.08em] text-faint">
                        {g.columns.use}
                      </th>
                    </tr>
                  </thead>
                  <tbody>
                    {ROWS.map((row) => (
                      <tr key={row.id} className="border-b border-line align-top last:border-b-0" data-profile-guide-row={row.id}>
                        <th scope="row" className="py-3.5 pr-3 text-left font-normal sm:pr-4">
                          <span className="block font-mono text-[12px] font-medium text-fg sm:text-[13px]">{label(row.id)}</span>
                          {STARTS[row.id] && (
                            <span
                              data-profile-guide-badge={row.id}
                              className="mt-1 block w-fit rounded-full border border-brand/40 bg-brand/10 px-2 py-0.5 font-mono text-[10px] leading-[1.35] text-brand-text"
                            >
                              {badge(STARTS[row.id])}
                            </span>
                          )}
                        </th>
                        <td
                          data-profile-guide-tools={row.id}
                          className="py-3.5 pr-3 text-right align-top font-mono text-[12px] whitespace-nowrap tabular-nums text-fg sm:pr-4 sm:text-[13px]"
                        >
                          {row.tools}
                        </td>
                        <td
                          data-profile-guide-tokens={row.id}
                          className="py-3.5 pr-3 text-right align-top font-mono text-[12px] whitespace-nowrap tabular-nums text-fg sm:pr-4 sm:text-[13px]"
                        >
                          {num(row.estimatedTokens)}
                        </td>
                        <td className="py-3.5 align-top">
                          <p className="max-w-[52ch] t-body-sm leading-[1.45] text-muted [overflow-wrap:anywhere]">
                            {g.use[row.id as keyof typeof g.use]}
                          </p>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>

            <div className="min-w-0 lg:col-span-5">
              <div className="rounded-card border border-line-strong bg-raised p-5 sm:p-6" data-profile-guide-chart>
                <div className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1">
                  <h3 className="min-w-0 break-words t-body font-semibold text-fg">{g.savingHeading}</h3>
                  <p className="t-mono text-[11px] text-faint">{g.tokensUnit}</p>
                </div>
                <Bars
                  className="mt-3"
                  titleId="profile-guide-chart-title"
                  title={g.chartTitle}
                  unit={g.tokensUnit}
                  max={full.estimatedTokens}
                  bars={[
                    {
                      label: label(gateway.id),
                      value: gateway.estimatedTokens,
                      display: num(gateway.estimatedTokens),
                      tone: 'proof',
                    },
                    {
                      label: label(full.id),
                      value: full.estimatedTokens,
                      display: num(full.estimatedTokens),
                      tone: 'amber',
                    },
                  ]}
                />
                <p className="mt-2 max-w-[56ch] t-body-sm leading-[1.45] text-soft" data-profile-guide-saving>
                  {g.savingLine(num(saving), num(times), num(gateway.estimatedTokens), num(full.estimatedTokens))}
                </p>
                <p className="mt-1.5 max-w-[56ch] t-mono leading-[1.45] text-faint">{g.chartNote(DATA.tokenEstimate)}</p>
              </div>
            </div>
          </div>

          <div className="mt-8 grid min-w-0 gap-x-10 gap-y-5 border-t border-line pt-6 lg:grid-cols-12">
            <div className="min-w-0 lg:col-span-7" data-profile-guide-tradeoff>
              <h3 className="text-[18px] leading-[1.25] font-semibold text-fg">{g.tradeoffHeading}</h3>
              <p className="mt-2 max-w-[72ch] t-body-sm leading-[1.5] text-muted">{g.tradeoffLine}</p>
            </div>
            <div className="min-w-0 lg:col-span-5" data-profile-guide-source>
              <p className="max-w-[72ch] break-words t-body-sm leading-[1.5] text-faint">
                {g.source.prefix}{' '}
                {g.source.links.map((link, i) => (
                  <span key={link.href}>
                    {i > 0 && ', '}
                    <a
                      href={link.href}
                      target="_blank"
                      rel="noreferrer"
                      className="text-brand-text underline decoration-brand/40 underline-offset-4 hover:decoration-brand"
                    >
                      {link.label}
                    </a>
                  </span>
                ))}{' '}
                {g.source.and} <code className="font-mono text-[12px] text-soft">{g.source.code}</code>
                {g.source.suffix}
              </p>
            </div>
          </div>
        </div>
      </Container>
    </section>
  )
}
