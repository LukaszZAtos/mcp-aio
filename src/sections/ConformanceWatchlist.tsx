import { Bars } from '../components/charts/Bars'
import { Container } from '../components/Container'
import { SectionHeading } from '../components/SectionHeading'
import { REPO } from '../content'
import { useI18n } from '../i18n'
import { useLazyCopy } from '../i18n/useLazyCopy'
import features from '../features.generated.json'

const DATA = features.watchlist
const LINK = 'underline decoration-line-strong underline-offset-4 hover:text-brand-text'

const AREA_TONES: Record<string, 'brand' | 'proof' | 'amber' | 'faint'> = {
  tools: 'brand',
  events: 'proof',
  discovery: 'amber',
  resources: 'proof',
  prompts: 'brand',
  auth: 'faint',
}

/*
  Layout: table. T136 / R408 SEP-3371 watchlist. All 36 requirements are quoted
  from console/docs/mcp-conformance-watchlist.json and cross-checked against
  the markdown document by scripts/features-data.mjs. Every number, requirement
  row, date and area count comes from src/features.generated.json.
*/
export function ConformanceWatchlist() {
  const { t } = useI18n()
  const lazy = useLazyCopy()
  if (!lazy) return <section id="conformance-watchlist" className="scroll-mt-24 band-page rhythm-tall" aria-busy="true" />
  const c = lazy.watchlist
  const areaCounts = DATA.areaCounts as Record<string, number>
  const areaNames = Object.keys(areaCounts)
  const areaBars = areaNames.map((area) => ({
    label: c.areaLabels[area as keyof typeof c.areaLabels] ?? area,
    value: areaCounts[area]!,
    display: String(areaCounts[area]!),
    tone: AREA_TONES[area] ?? 'faint',
  }))
  const maxArea = Math.max(...areaBars.map((bar) => bar.value), 1)
  const areaParts = areaBars.map((bar) => `${bar.label} ${bar.display}`).join(', ')

  return (
    <section
      id="conformance-watchlist"
      className="scroll-mt-24 band-page rhythm-tall"
      aria-labelledby="conformance-watchlist-title"
      data-conformance-watchlist
    >
      <Container>
        <SectionHeading
          id="conformance-watchlist-title"
          eyebrow={c.eyebrow}
          title={c.title}
          sub={c.sub(DATA.counts.total, DATA.counts.watched, DATA.counts.resolved)}
        />

        <ul className="col-span-12 mt-8 grid grid-cols-2 gap-4 border-t border-line pt-6 sm:grid-cols-3 lg:grid-cols-6" data-watchlist-stats>
          {[
            ['total', DATA.counts.total],
            ['tested', DATA.counts.tested],
            ['notTestable', DATA.counts.notTestable],
            ['excludedByChoice', DATA.counts.excludedByChoice],
            ['watched', DATA.counts.watched],
            ['resolved', DATA.counts.resolved],
          ].map(([key, value]) => (
            <li key={key} className="min-w-0">
              <p className="t-h2 text-brand-text">{value}</p>
              <p className="mt-1 t-body-sm leading-[1.35] text-fg">
                {c.stats[`${key}Label` as keyof typeof c.stats]}
              </p>
            </li>
          ))}
        </ul>

        <div className="col-span-12 mt-10 grid min-w-0 gap-x-12 gap-y-8 border-t border-line pt-8 lg:grid-cols-12">
          <div className="min-w-0 lg:col-span-7" data-watchlist-state>
            <div className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1">
              <h3 className="t-body font-semibold text-fg">{c.stateTitle}</h3>
              <p className="t-mono text-[11px] text-faint">{c.reviewed(DATA.reviewDate)}</p>
            </div>
            <ul className="mt-3 grid gap-3">
              {[
                c.stateBody(DATA.sep, DATA.sepAccepted, DATA.sepPr.state),
                c.trackingBody(
                  DATA.conformancePr.number,
                  DATA.conformancePr.state,
                  DATA.conformancePr.mergeableState,
                  DATA.counts.total,
                  DATA.counts.tested,
                  DATA.counts.notTestable,
                  DATA.counts.excludedByChoice,
                ),
                c.baselineBody(DATA.baseline.package, DATA.baseline.version, DATA.baseline.releasedAt),
              ].map((item) => (
                <li key={item} className="flex min-w-0 gap-2.5 t-body-sm leading-[1.5] text-muted">
                  <span aria-hidden className="mt-[0.55em] size-1.5 shrink-0 rounded-full bg-brand" />
                  <span className="min-w-0 break-words">{item}</span>
                </li>
              ))}
            </ul>

            <div className="mt-5 min-w-0 rounded-card border border-line-strong bg-panel p-5" data-watchlist-binding>
              <div className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1">
                <h4 className="break-words t-body-sm font-semibold text-fg">{c.bindingTitle}</h4>
                <p className="rounded-full border border-line-strong bg-page px-2 py-0.5 font-mono text-[12px] text-brand-text">
                  {DATA.earliestBinding}
                </p>
              </div>
              <p className="mt-2 break-words t-body-sm leading-[1.5] text-muted">
                {c.bindingBody(
                  DATA.earliestBinding,
                  DATA.timeline.softFreeze,
                  DATA.timeline.sdkBeta,
                  DATA.timeline.hardFreeze,
                )}
              </p>
              <p className="mt-2 break-words t-mono text-[11px] leading-[1.5] text-faint">{c.reviewBody(DATA.nextReview)}</p>
            </div>


            <div className="mt-3 flex flex-wrap items-center gap-x-4 gap-y-2" data-watchlist-sep-votes>
              {DATA.sepVotes?.map((vote) => (
                <div key={vote.number} className="flex items-center gap-2 t-body-sm text-muted" style={{ flexWrap: "wrap" }}>
                  <a href={vote.url} target="_blank" rel="noreferrer" className="font-medium text-brand-text hover:underline">
                    SEP-{vote.sep}: {vote.title}
                  </a>
                  <span className="text-[10px] text-faint">{vote.state}</span>
                  <span className="text-[10px] text-faint ml-2">{vote.updatedAt}</span>
                </div>
              ))}
            </div>
            <p className="mt-4 max-w-[86ch] break-words t-body-sm leading-[1.5] text-muted" data-watchlist-not-implementation>
              {c.notImpl}
            </p>

            <div className="mt-4 flex flex-wrap items-center gap-x-4 gap-y-2">
              <a href={`${REPO}/blob/main/${DATA.sources.markdown}`} target="_blank" rel="noreferrer" className={`${LINK} break-words t-mono text-[12px]`}>
                {c.links.document} ↗
              </a>
              <a href={`${REPO}/blob/main/${DATA.sources.json}`} target="_blank" rel="noreferrer" className={`${LINK} break-words t-mono text-[12px]`}>
                {c.links.json} ↗
              </a>
            </div>
            <p className="mt-3 flex flex-wrap items-baseline gap-x-2 gap-y-1 font-mono text-[11px] leading-[1.5] text-faint">
              <a href={DATA.sepPr.url} target="_blank" rel="noreferrer" className={`${LINK} break-words`}>
                {c.links.sep}
              </a>
              <span aria-hidden>·</span>
              <a href={DATA.conformancePr.url} target="_blank" rel="noreferrer" className={`${LINK} break-words`}>
                {c.links.conformance}
              </a>
            </p>
          </div>

          <div className="min-w-0 lg:col-span-5" data-watchlist-areas>
            <h3 className="break-words t-body font-semibold text-fg">{c.areasTitle}</h3>
            <p className="mt-1.5 max-w-[70ch] break-words t-body-sm leading-[1.45] text-muted">{c.areasNote}</p>
            <div className="mt-4 min-w-0 rounded-card border border-line bg-panel p-4">
              <Bars
                bars={areaBars}
                max={maxArea}
                titleId="watchlist-area-chart"
                title={c.areaChartTitle(DATA.counts.total)}
              />
              <p className="sr-only">{c.areaChartDesc(areaParts)}</p>
              <p className="mt-3 break-words t-mono text-[11px] leading-[1.5] text-faint">{c.areaChartDesc(areaParts)}</p>
            </div>
            <p className="mt-3 break-words t-mono text-[11px] leading-[1.5] text-faint">
              {areaNames.join(' · ')} · {c.areaLabels.none}
            </p>
          </div>
        </div>

        <div className="col-span-12 mt-12 min-w-0 border-t border-line pt-8" data-watchlist-requirements>
          <div className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1">
            <h3 className="break-words t-body font-semibold text-fg">{c.requirementsTitle(DATA.requirements.length)}</h3>
            <p className="t-mono text-[11px] text-brand-text">{DATA.counts.total} / {DATA.counts.total}</p>
          </div>
          <p className="mt-1.5 max-w-[90ch] break-words t-body-sm leading-[1.45] text-muted">{c.requirementsNote}</p>

          <ol className="mt-4 grid min-w-0 border-t border-line">
            {DATA.requirements.map((row) => (
              <li
                key={row.id}
                data-watchlist-requirement={row.index}
                data-watchlist-classification={row.classification}
                className="min-w-0 border-b border-line py-4"
              >
                <div className="flex min-w-0 flex-wrap items-center gap-x-3 gap-y-1.5">
                  <span className="font-mono text-[12px] text-brand-text">#{String(row.index).padStart(2, '0')}</span>
                  <span
                    className={`rounded-full border px-2 py-0.5 font-mono text-[10px] uppercase tracking-[0.06em] ${
                      row.classification === 'tested'
                        ? 'border-proof/40 bg-raised text-proof'
                        : row.classification === 'not_testable'
                          ? 'border-line-strong bg-raised text-muted'
                          : 'border-brand/40 bg-raised text-brand-text'
                    }`}
                  >
                    {c.classifications[row.classification as keyof typeof c.classifications]}
                  </span>
                  <span
                    data-watchlist-binding={row.earliestBinding}
                    className="rounded-[6px] border border-line bg-panel px-1.5 py-0.5 font-mono text-[11px] text-faint"
                  >
                    {c.earliestLabel}: {row.earliestBinding}
                  </span>
                  <span className="ml-auto max-w-full font-mono text-[10px] leading-[1.4] break-all text-faint">{row.id}</span>
                </div>

                <p className="mt-2 max-w-[100ch] break-words t-body-sm leading-[1.45] text-fg">{row.text}</p>
                <p className="mt-1.5 max-w-[100ch] break-words t-body-sm leading-[1.45] text-muted">
                  <span className="text-faint">{c.impactLabel}: </span>
                  {row.serverImpact}
                </p>
                <div className="mt-2 flex flex-wrap items-center gap-1.5">
                  {row.areas.length === 0 ? (
                    <span className="rounded-[6px] border border-line px-1.5 py-0.5 font-mono text-[10px] text-faint">
                      {c.noArea}
                    </span>
                  ) : (
                    row.areas.map((area) => (
                      <span
                        key={area}
                        data-watchlist-area={area}
                        className="rounded-[6px] bg-raised px-1.5 py-0.5 font-mono text-[10px] text-soft ring-1 ring-inset ring-line"
                      >
                        {c.areaLabels[area as keyof typeof c.areaLabels] ?? area}
                      </span>
                    ))
                  )}
                </div>
              </li>
            ))}
          </ol>
        </div>

        <p className="col-span-12 mt-6 flex flex-wrap items-baseline gap-x-2 gap-y-1 border-t border-line pt-5 t-mono text-[12px] leading-[1.5] text-faint">
          <span>{t.ui.source}</span>
          <span aria-hidden>·</span>
          <a href={`${REPO}/blob/main/${DATA.sources.markdown}`} target="_blank" rel="noreferrer" className={`${LINK} break-words`}>
            {DATA.sources.markdown}
          </a>
          <span aria-hidden>·</span>
          <a href={`${REPO}/blob/main/${DATA.sources.json}`} target="_blank" rel="noreferrer" className={`${LINK} break-words`}>
            {DATA.sources.json}
          </a>
        </p>
      </Container>
    </section>
  )
}
