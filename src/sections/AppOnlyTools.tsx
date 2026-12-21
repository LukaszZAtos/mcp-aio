import { Container } from '../components/Container'
import { SectionHeading } from '../components/SectionHeading'
import { REPO } from '../content'
import { useI18n } from '../i18n'
import { useLazyCopy } from '../i18n/useLazyCopy'
import features from '../features.generated.json'

const DATA = features.appOnly
const LINK = 'underline decoration-line-strong underline-offset-4 hover:text-brand-text'

/*
  Layout: split. R409 app-only MCP Apps tools. A tool can opt in to
  `_meta.ui.visibility: ["app"]`: the model never sees it, an app or interface
  calls it, and app calls keep policy, approvals, audit and the read-only
  floor. All counts and host rows come from src/features.generated.json,
  checked against the R409 proof, host-capabilities.md and the tool catalogue.
*/
export function AppOnlyTools() {
  const { t } = useI18n()
  const lazy = useLazyCopy()
  if (!lazy) return <section id="app-only" className="scroll-mt-24 band-page rhythm-mid" aria-busy="true" />
  const c = lazy.appOnly
  const summary = DATA.hostMatrix.visibilitySummary as Record<string, number>
  const refusalJson = JSON.stringify({ ok: false, ...DATA.refusal }, null, 2)

  return (
    <section id="app-only" className="scroll-mt-24 band-page rhythm-mid" aria-labelledby="app-only-title" data-app-only>
      <Container>
        <SectionHeading
          id="app-only-title"
          eyebrow={c.eyebrow}
          title={c.title}
          sub={c.sub(DATA.existingTools, DATA.existingMcpAppsTools)}
        />

        <div className="col-span-12 mt-10 grid min-w-0 gap-x-10 gap-y-10 border-t border-line pt-8 lg:grid-cols-12">
          <div className="min-w-0 lg:col-span-7">
            <div className="min-w-0 rounded-card border border-line-strong bg-panel p-5 sm:p-6" data-app-only-rule>
              <div className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1">
                <h3 className="min-w-0 break-words t-body font-semibold text-fg">{c.ruleTitle}</h3>
                <code className="max-w-full break-all rounded border border-line bg-page px-2 py-1 font-mono text-[11px] leading-[1.4] text-brand-text">
                  _meta.ui.visibility: [&quot;app&quot;]
                </code>
              </div>
              <p className="mt-3 break-words t-body-sm leading-[1.5] text-muted">{c.ruleBody}</p>
              <div className="mt-4 grid gap-2 border-t border-line pt-4 sm:grid-cols-2">
                <p className="break-words t-body-sm leading-[1.45] text-soft" data-app-only-optin>
                  <span className="text-fg">{c.optInTitle}.</span> {c.optInBody(DATA.existingTools)}
                </p>
                <p className="break-words t-mono text-[12px] leading-[1.55] text-faint">
                  _meta.ui.visibility: [&quot;model&quot;, &quot;app&quot;] · default ·{' '}
                  {DATA.productionToolsOptIn === 0 ? '0' : DATA.productionToolsOptIn} opt-in
                </p>
              </div>
            </div>

            <div className="mt-6 grid min-w-0 gap-6 md:grid-cols-2">
              <article className="min-w-0 rounded-card border border-line bg-panel p-5" data-app-only-refusal>
                <h3 className="break-words t-body font-semibold text-fg">{c.refusalTitle}</h3>
                <p className="mt-2 break-words t-body-sm leading-[1.5] text-muted">{c.refusalBody(DATA.refusal.code)}</p>
                <pre
                  tabIndex={0}
                  role="region"
                  aria-label={DATA.refusal.code}
                  className="scrollbar-thin mt-3 overflow-x-auto rounded-[10px] bg-page px-3 py-3 t-mono text-[12px] leading-[1.65] whitespace-pre-wrap break-words text-soft ring-1 ring-inset ring-line"
                >
                  {refusalJson}
                </pre>
              </article>

              <article className="min-w-0 rounded-card border border-line bg-panel p-5" data-app-only-guards>
                <h3 className="break-words t-body font-semibold text-fg">{c.guardTitle}</h3>
                <p className="mt-2 break-words t-body-sm leading-[1.5] text-muted">{c.guardBody}</p>
                <ul className="mt-3 grid gap-2.5">
                  {c.guardPoints.map((item) => (
                    <li key={item} className="flex min-w-0 gap-2.5 t-body-sm leading-[1.45] text-muted">
                      <span aria-hidden className="mt-[0.55em] size-1.5 shrink-0 rounded-full bg-proof" />
                      <span className="min-w-0 break-words">{item}</span>
                    </li>
                  ))}
                </ul>
                <div className="mt-4 flex flex-wrap gap-1.5">
                  {['APP_ONLY_TOOL', 'UI_HOST_READ_ONLY', DATA.originMarker].map((item) => (
                    <code
                      key={item}
                      className="inline-block max-w-full break-all rounded border border-line bg-page px-1.5 py-0.5 font-mono text-[11px] leading-[1.4] text-soft"
                    >
                      {item}
                    </code>
                  ))}
                </div>
              </article>
            </div>
          </div>

          <div className="min-w-0 lg:col-span-5">
            <ul className="grid gap-4 border-t border-line pt-5 sm:grid-cols-3 lg:grid-cols-1 lg:border-t-0 lg:pt-0 xl:grid-cols-3" data-app-only-stats>
              <li className="min-w-0 rounded-[12px] bg-panel p-4 ring-1 ring-inset ring-line">
                <p className="t-h2 text-brand-text">{DATA.productionToolsOptIn}</p>
                <p className="mt-1 t-body-sm leading-[1.35] text-fg">{c.stats.optInLabel}</p>
              </li>
              <li className="min-w-0 rounded-[12px] bg-panel p-4 ring-1 ring-inset ring-line">
                <p className="t-h2 text-brand-text">{DATA.existingMcpAppsTools}</p>
                <p className="mt-1 t-body-sm leading-[1.35] text-fg">{c.stats.dualLabel}</p>
              </li>
              <li className="min-w-0 rounded-[12px] bg-panel p-4 ring-1 ring-inset ring-line">
                <p className="t-h2 text-brand-text">{DATA.hostMatrix.total}</p>
                <p className="mt-1 t-body-sm leading-[1.35] text-fg">{c.stats.matrixLabel}</p>
                <p className="mt-1 break-words t-mono text-[11px] leading-[1.45] text-faint">
                  {c.stats.matrixNote(DATA.hostMatrix.total, summary.yes ?? 0, summary.partial ?? 0)}
                </p>
              </li>
            </ul>

            <div className="mt-7 min-w-0 border-t border-line pt-6" data-app-only-hosts>
              <h3 className="break-words t-body font-semibold text-fg">{c.hostsTitle}</h3>
              <p className="mt-1.5 break-words t-body-sm leading-[1.45] text-muted">
                {c.hostsIntro(DATA.hosts.length - 1, DATA.hostMatrix.total)}
              </p>

              <ul className="mt-4 grid gap-3">
                {DATA.hosts.map((host) => {
                  const name = c.hostNames[host.id as keyof typeof c.hostNames] ?? host.host
                  const text = c.hosts[host.id as keyof typeof c.hosts]
                  if (!text) return null
                  return (
                    <li key={host.id} className="min-w-0 rounded-[12px] bg-page p-4 ring-1 ring-inset ring-line" data-app-only-host={host.id}>
                      <div className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-1">
                        <h4 className="break-words t-body-sm font-semibold text-fg">{name}</h4>
                        <p className="t-mono text-[11px] text-brand-text">
                          {host.version} · {host.date}
                        </p>
                      </div>
                      <dl className="mt-2.5 grid gap-2">
                        {[
                          ['shape', text.shape],
                          ['call', text.call],
                          ['limit', text.limit],
                        ].map(([key, value]) => (
                          <div key={key} className="min-w-0">
                            <dt className="t-mono text-[10px] uppercase tracking-[0.08em] text-faint">
                              {c.hostLabels[key as keyof typeof c.hostLabels]}
                            </dt>
                            <dd className="mt-0.5 break-words t-body-sm leading-[1.4] text-muted">{value}</dd>
                          </div>
                        ))}
                      </dl>
                    </li>
                  )
                })}
              </ul>

              <ul className="mt-4 grid grid-cols-2 gap-2 sm:grid-cols-4" data-app-only-host-summary>
                {[
                  ['yes', summary.yes ?? 0],
                  ['partial', summary.partial ?? 0],
                  ['undocumented', summary.undocumented ?? 0],
                  ['marker', DATA.hostMatrix.markerDocumented],
                ].map(([key, value]) => (
                  <li key={key} className="min-w-0 rounded-[8px] bg-page px-2.5 py-2 ring-1 ring-inset ring-line">
                    <p className="font-mono text-[13px] text-brand-text">{value}</p>
                    <p className="mt-0.5 break-words font-mono text-[10px] leading-[1.35] text-faint">
                      {c.summary[key as keyof typeof c.summary]}
                    </p>
                  </li>
                ))}
              </ul>

              <details className="mt-4 min-w-0 border-t border-line pt-3">
                <summary className="t-mono text-[12px] leading-[1.5] text-brand-text">{c.detailsTitle(DATA.hostMatrix.total)}</summary>
                <div className="mt-3 min-w-0 overflow-x-auto" tabIndex={0} role="region" aria-label={c.detailsTitle(DATA.hostMatrix.total)}>
                  <table className="w-full min-w-[640px] border-collapse text-left">
                    <thead>
                      <tr className="t-mono text-[11px] text-faint">
                        <th scope="col" className="pb-2 pr-3 font-normal">{c.detailsColumns.host}</th>
                        <th scope="col" className="pb-2 pr-3 font-normal">{c.detailsColumns.visibility}</th>
                        <th scope="col" className="pb-2 pr-3 font-normal">{c.detailsColumns.marker}</th>
                        <th scope="col" className="pb-2 font-normal">{c.detailsColumns.source}</th>
                      </tr>
                    </thead>
                    <tbody>
                      {DATA.hostMatrix.rows.map((row) => (
                        <tr key={row.id} data-app-only-matrix-row={row.id} className="border-t border-line align-top">
                          <th scope="row" className="py-2 pr-3 font-mono text-[11px] font-normal break-all text-soft">{row.id}</th>
                          <td className="py-2 pr-3 font-mono text-[11px] text-brand-text">{row.visibility}</td>
                          <td className="py-2 pr-3 font-mono text-[11px] text-faint">{row.marker}</td>
                          <td className="py-2 font-mono text-[11px] leading-[1.4] text-faint">{row.source}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </details>
            </div>

            <div className="mt-6 min-w-0 rounded-[12px] border border-line bg-panel p-4" data-app-only-marker>
              <h3 className="break-words t-body-sm font-semibold text-fg">{c.markerTitle}</h3>
              <p className="mt-1.5 break-words t-body-sm leading-[1.45] text-muted">{c.markerBody(DATA.originMarker)}</p>
            </div>
          </div>
        </div>

        <div className="col-span-12 mt-8 grid gap-3 border-t border-line pt-5">
          <p className="max-w-[90ch] break-words t-body-sm leading-[1.5] text-faint">{c.note}</p>
          <p className="flex flex-wrap items-baseline gap-x-2 gap-y-1 t-mono text-[12px] leading-[1.5] text-faint">
            <span>{t.ui.source}</span>
            <span aria-hidden>·</span>
            <a href={`${REPO}/blob/main/${DATA.sources.proof}`} target="_blank" rel="noreferrer" className={`${LINK} break-words`}>
              {DATA.sources.proof}
            </a>
            <span aria-hidden>·</span>
            <a href={`${REPO}/blob/main/${DATA.sources.hostCapabilities}`} target="_blank" rel="noreferrer" className={`${LINK} break-words`}>
              {DATA.sources.hostCapabilities}
            </a>
            <span aria-hidden>·</span>
            <a href={`${REPO}/blob/main/${DATA.sources.mcpApps}`} target="_blank" rel="noreferrer" className={`${LINK} break-words`}>
              {DATA.sources.mcpApps}
            </a>
          </p>
        </div>
      </Container>
    </section>
  )
}
