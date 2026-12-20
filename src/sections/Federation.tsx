import { Container } from '../components/Container'
import { Bars } from '../components/charts/Bars'
import { SectionHeading } from '../components/SectionHeading'
import { REPO } from '../content'
import {
  FEDERATION_APPROVAL,
  FEDERATION_DOCS,
  FEDERATION_LIMITS,
  FEDERATION_LIVE,
  FEDERATION_MEASUREMENT,
  FEDERATION_PROBE,
  FEDERATION_PROFILES,
  type FederationProfileId,
} from '../federation-data'
import { formatNumber, useI18n } from '../i18n'
import { useLazyCopy } from '../i18n/useLazyCopy'

const LINK = 'break-words underline decoration-line-strong underline-offset-4 hover:text-brand-text'
const TONE: Record<FederationProfileId, 'brand' | 'proof' | 'amber' | 'faint'> = {
  gateway: 'brand',
  tool_search: 'proof',
  full: 'amber',
  worstCase: 'faint',
}

/*
  Layout: metrics. What federation gives, the written limits and states, the
  measured R365 context cost as one bar per profile with the same numbers in a
  table, the live DeepWiki probe, then probe security and digest approval.
  All prose comes from the lazy language chunk; all numbers come from
  src/federation-data.ts.
*/
export function Federation() {
  const { lang } = useI18n()
  const lazy = useLazyCopy()
  if (!lazy) return <section id="federation" className="scroll-mt-24 band-panel rhythm-mid" aria-busy="true" />
  const f = lazy.federation
  const num = (value: number) => formatNumber(value, lang)
  const sourceNote = (path: string) => (
    <a key={path} href={`${REPO}/blob/main/${path}`} target="_blank" rel="noreferrer" className={LINK}>
      {path}
    </a>
  )

  return (
    <section id="federation" className="scroll-mt-24 band-panel rhythm-mid" aria-labelledby="federation-title">
      <Container>
        <SectionHeading id="federation-title" eyebrow={f.heading.eyebrow} title={f.heading.title} sub={f.heading.sub} />

        <ul className="col-span-12 mt-10 grid gap-4 border-t border-line pt-6 md:grid-cols-3">
          {f.gives.map((card, index) => (
            <li key={card.title} className="min-w-0 rounded-[12px] bg-page p-5 ring-1 ring-inset ring-line">
              <p className="font-mono text-[12px] leading-[1.4] tracking-[0.14em] uppercase text-brand-text">
                {String(index + 1).padStart(2, '0')}
              </p>
              <h3 className="mt-2 break-words t-h3 text-fg">{card.title}</h3>
              <p className="mt-2 break-words t-body-sm leading-[1.5] text-muted">{card.body}</p>
            </li>
          ))}
        </ul>

        <div className="col-span-12 mt-10 grid min-w-0 gap-x-10 gap-y-8 border-t border-line pt-8 lg:grid-cols-12">
          <div className="min-w-0 lg:col-span-5">
            <h3 className="t-body font-semibold text-fg">{f.limitsTitle}</h3>
            <p className="mt-1.5 max-w-[62ch] t-body-sm leading-[1.45] text-muted">{f.limitsNote}</p>
            <ul className="mt-4 grid border-t border-line" data-federation-limits>
              {[
                [f.limits.records, `${num(FEDERATION_LIMITS.records)}`],
                [f.limits.perServer, `${num(FEDERATION_LIMITS.toolsPerServer)}`],
                [f.limits.total, `${num(FEDERATION_LIMITS.toolsTotal)}`],
                [f.limits.perTool, `${num(FEDERATION_LIMITS.tokensPerTool)}`],
                [f.limits.perServerTokens, `${num(FEDERATION_LIMITS.tokensPerServer)}`],
                [f.limits.totalTokens, `${num(FEDERATION_LIMITS.tokensTotal)}`],
                [f.limits.discoveryTokens, `${num(FEDERATION_LIMITS.tokensDiscovery)}`],
              ].map(([label, value]) => (
                <li key={label} className="flex min-w-0 flex-wrap items-baseline justify-between gap-x-3 gap-y-1 border-b border-line py-2.5">
                  <span className="min-w-0 break-words t-body-sm text-muted">{label}</span>
                  <span className="t-mono tabular-nums text-brand-text">{value}</span>
                </li>
              ))}
            </ul>
            <div className="mt-5 flex flex-wrap items-center gap-2">
              <span className="t-mono text-[12px] uppercase tracking-[0.08em] text-faint">{f.statesLabel}</span>
              <code className="rounded border border-line px-1.5 py-0.5 font-mono text-[12px] text-soft">ready</code>
              <code className="rounded border border-line px-1.5 py-0.5 font-mono text-[12px] text-soft">degraded</code>
            </div>
            <p className="mt-2 max-w-[62ch] t-body-sm leading-[1.45] text-muted">{f.statesNote}</p>
          </div>

          <div className="min-w-0 lg:col-span-7">
            <div className="flex flex-wrap items-baseline justify-between gap-x-6 gap-y-1">
              <h3 className="t-body font-semibold text-fg">{f.costTitle}</h3>
              <p className="t-mono text-faint">
                {num(FEDERATION_MEASUREMENT.records)} × {num(FEDERATION_MEASUREMENT.entriesPerRecord)}
              </p>
            </div>
            <p className="mt-1 max-w-[70ch] t-body-sm leading-[1.45] text-muted">{f.costSub}</p>
            <Bars
              className="mt-4"
              titleId="federation-context-cost"
              title={f.chartTitle}
              unit={f.tokensUnit}
              max={FEDERATION_LIMITS.tokensDiscovery}
              bars={FEDERATION_PROFILES.map((row) => ({
                label: f.profiles[row.id],
                value: row.measured,
                display: `${num(row.measured)} / ${num(row.limit)}`,
                tone: TONE[row.id],
              }))}
            />
            <p className="mt-2 max-w-[78ch] t-mono leading-[1.45] text-faint">
              {f.chartNote} {f.sourceLabel} {sourceNote(FEDERATION_DOCS.proof365)}
              {' · '}
              {sourceNote(FEDERATION_DOCS.testBudget)}
            </p>

            <div className="mt-5 max-w-full overflow-x-auto" tabIndex={0} role="region" aria-label={f.tableCaption}>
              <table className="w-full min-w-[300px] border-collapse text-left">
                <caption className="sr-only">{f.tableCaption}</caption>
                <thead>
                  <tr className="border-b border-line-strong t-mono text-[11px] uppercase tracking-[0.08em] text-faint">
                    <th scope="col" className="pb-2 pr-2 font-normal">{f.tableHeaders.profile}</th>
                    <th scope="col" className="pb-2 pr-2 text-right font-normal">{f.tableHeaders.measured}</th>
                    <th scope="col" className="pb-2 pr-2 text-right font-normal">{f.tableHeaders.limit}</th>
                    <th scope="col" className="pb-2 text-right font-normal">{f.tableHeaders.within}</th>
                  </tr>
                </thead>
                <tbody>
                  {FEDERATION_PROFILES.map((row) => (
                    <tr key={row.id} className="border-b border-line last:border-b-0">
                      <th scope="row" className="py-2 pr-2 text-left font-normal t-body-sm text-fg">{f.profiles[row.id]}</th>
                      <td className="py-2 pr-2 text-right t-mono tabular-nums text-brand-text">{num(row.measured)}</td>
                      <td className="py-2 pr-2 text-right t-mono tabular-nums text-muted">{num(row.limit)}</td>
                      <td className="py-2 text-right t-mono text-proof">{f.within}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <p className="mt-2 t-mono leading-[1.4] text-faint">
              {f.measurementLine(
                FEDERATION_MEASUREMENT.ready,
                FEDERATION_MEASUREMENT.readyEntries,
                FEDERATION_MEASUREMENT.degraded,
                FEDERATION_MEASUREMENT.degradedReason,
              )}
            </p>

            <div className="mt-5 min-w-0 rounded-[12px] border border-line bg-page p-4" data-federation-live>
              <div className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1">
                <h4 className="break-words t-body-sm font-semibold text-fg">{f.liveTitle}</h4>
                <p className="t-mono text-[12px] text-brand-text">{FEDERATION_LIVE.server}</p>
              </div>
              <p className="mt-1 break-all t-mono text-[12px] leading-[1.5] text-faint">{FEDERATION_LIVE.url}</p>
              <div className="mt-3 flex flex-wrap items-baseline gap-x-5 gap-y-2">
                <p className="t-h3 text-fg">{f.liveTools(FEDERATION_LIVE.tools)}</p>
                <p className="t-h3 text-brand-text">{f.liveTime(FEDERATION_LIVE.probeMs)}</p>
              </div>
              <ul className="mt-3 flex flex-wrap gap-1.5">
                {FEDERATION_LIVE.toolNames.map((name) => (
                  <li key={name}>
                    <code className="inline-block max-w-full break-all rounded border border-line px-1.5 py-0.5 font-mono text-[11px] leading-[1.4] text-soft">
                      {name}
                    </code>
                  </li>
                ))}
              </ul>
              <p className="mt-3 break-words t-body-sm leading-[1.45] text-muted">{f.liveNote}</p>
              <p className="mt-2 flex flex-wrap items-baseline gap-x-2 gap-y-1 t-mono text-[12px] leading-[1.5] text-faint">
                <span>{f.sourceLabel}</span>
                {sourceNote(FEDERATION_DOCS.proof368)}
                <span aria-hidden>·</span>
                {sourceNote(FEDERATION_DOCS.testLive)}
                <span aria-hidden>·</span>
                {sourceNote(FEDERATION_DOCS.workflow)}
              </p>
            </div>
          </div>
        </div>

        <div className="col-span-12 mt-10 grid min-w-0 gap-x-10 gap-y-8 border-t border-line pt-8 lg:grid-cols-2">
          <div className="min-w-0">
            <h3 className="t-body font-semibold text-fg">{f.probeTitle}</h3>
            <p className="mt-1.5 max-w-[72ch] t-body-sm leading-[1.45] text-muted">{f.probeNote}</p>
            <ul className="mt-3 grid border-t border-line">
              {f.probeRules.map((rule) => (
                <li key={rule} className="border-b border-line py-2.5 t-body-sm leading-[1.45] text-soft">
                  {rule}
                </li>
              ))}
            </ul>
            <h4 className="mt-5 t-body-sm font-semibold text-fg">{f.errorsTitle}</h4>
            <p className="mt-1 t-body-sm leading-[1.45] text-muted">{f.errorsNote}</p>
            <div className="mt-3 max-w-full overflow-x-auto" tabIndex={0} role="region" aria-label={f.errorsTitle}>
              <table className="w-full min-w-[300px] border-collapse text-left">
                <thead>
                  <tr className="border-b border-line-strong t-mono text-[11px] uppercase tracking-[0.08em] text-faint">
                    <th scope="col" className="pb-2 pr-3 font-normal">{f.errorHeaders.code}</th>
                    <th scope="col" className="pb-2 font-normal">{f.errorHeaders.meaning}</th>
                  </tr>
                </thead>
                <tbody>
                  {(Object.keys(f.errorNotes) as Array<keyof typeof f.errorNotes>).map((key) => (
                    <tr key={key} className="border-b border-line last:border-b-0">
                      <th scope="row" className="py-2 pr-3 text-left align-top font-normal">
                        <code className="break-all font-mono text-[12px] leading-[1.45] text-brand-text">{f.errorCodes[key]}</code>
                      </th>
                      <td className="py-2 align-top t-body-sm leading-[1.45] text-muted">{f.errorNotes[key]}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <p className="mt-2 break-words t-mono text-[12px] leading-[1.45] text-faint">
              {f.probeLimits(
                FEDERATION_PROBE.transport,
                FEDERATION_PROBE.scheme,
                FEDERATION_PROBE.port,
                FEDERATION_PROBE.defaultTimeoutMs / 1000,
                FEDERATION_PROBE.maxTimeoutMs / 1000,
                FEDERATION_PROBE.maxResponseBytes / (1024 * 1024),
                FEDERATION_PROBE.maxToolsListBytes / (1024 * 1024),
                FEDERATION_PROBE.maxListEntries,
              )}
            </p>
          </div>

          <div className="min-w-0">
            <h3 className="t-body font-semibold text-fg">{f.approvalTitle}</h3>
            <p className="mt-1.5 max-w-[72ch] t-body-sm leading-[1.45] text-muted">{f.approvalNote}</p>
            <ol className="mt-3 grid gap-3 border-t border-line pt-3">
              {f.approvalSteps.map((step, index) => (
                <li key={step} className="grid grid-cols-[1.8rem_minmax(0,1fr)] gap-2 t-body-sm leading-[1.45] text-soft">
                  <span className="font-mono text-[12px] text-brand-text">{String(index + 1).padStart(2, '0')}</span>
                  <span className="min-w-0 break-words">{step}</span>
                </li>
              ))}
            </ol>
            <div className="mt-5 rounded-[12px] border border-line bg-page p-4">
              <p className="break-words t-body-sm leading-[1.45] text-muted">{f.auditNote}</p>
              <p className="mt-3 break-words t-mono text-[12px] leading-[1.6] text-faint">
                {FEDERATION_APPROVAL.actions.join(' · ')}
              </p>
              <p className="mt-2 break-all t-mono text-[12px] leading-[1.5] text-faint">{FEDERATION_APPROVAL.fallbackFile}</p>
            </div>
            <p className="mt-4 flex flex-wrap items-baseline gap-x-2 gap-y-1 t-mono text-[12px] leading-[1.5] text-faint">
              <span>{f.sourceLabel}</span>
              {sourceNote(FEDERATION_DOCS.probes)}
              <span aria-hidden>·</span>
              {sourceNote(FEDERATION_DOCS.proof365)}
              <span aria-hidden>·</span>
              {sourceNote(FEDERATION_DOCS.proof368)}
              <span aria-hidden>·</span>
              {sourceNote(FEDERATION_DOCS.sourceDir)}
            </p>
          </div>
        </div>
      </Container>
    </section>
  )
}
