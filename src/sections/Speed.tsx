import { Container } from '../components/Container'
import { Round526Charts } from '../components/charts/Round526Charts'
import { SectionHeading } from '../components/SectionHeading'
import { useDraw } from '../components/diagrams/useDraw'
import { REPO } from '../content'
import { useI18n } from '../i18n'
import { useLazyCopy } from '../i18n/useLazyCopy'
import speed from '../speed.generated.json'

const DATA = speed
const LINK = 'underline decoration-line-strong underline-offset-4 hover:text-brand-text'
const CHIP = 'rounded border border-line bg-panel px-1.5 py-0.5 font-mono text-[11px] leading-[1.4] text-soft'
const CARD = 'min-w-0 rounded-card border border-line-strong bg-page p-4 sm:p-5'

const ms = (value: number) => `${value.toFixed(2)} ms`
const msLimit = (value: number) => `${value} ms`
const mb = (value: number) => `${value.toFixed(2)} MB`
const mbLimit = (value: number) => `${value} MB`
const signedPct = (value: number) => `${value > 0 ? '+' : ''}${value.toFixed(2)}%`

/*
  Layout: duo. Server speed from the R417b steady p95 measurement: the latest CI
  p95 at 50 clients against the stored baseline and 5% limit, cold start and
  memory after the call set, the two-line method, the deliberate 3 ms slowdown
  proof and the timing docs link. Every number and the version/tool-count claims
  come from src/speed.generated.json, checked against
  console/docs/proof/r417b-p95-steady.md, src/facts.ts and console/package.json.
*/
export function Speed() {
  const { t } = useI18n()
  const lazy = useLazyCopy()
  const { ref, drawn } = useDraw<HTMLDivElement>(800)
  if (!lazy) return <section id="speed" className="scroll-mt-24 band-page rhythm-tall" aria-busy="true" />
  const c = lazy.speed
  const docsHref = `${REPO}/blob/main/${DATA.docs}`
  const proofHref = `${REPO}/blob/main/${DATA.proof}`
  const ci = DATA.ci
  const slow = DATA.slowdown
  const method = DATA.method
  const barMax = Math.max(DATA.allowedMs, DATA.baselineMs, ci.p95Ms)
  const barRows = [
    { id: 'baseline', label: c.baselineLabel, value: ms(DATA.baselineMs), amount: DATA.baselineMs, color: 'var(--color-brand)' },
    { id: 'allowed', label: c.allowedLabel, value: ms(DATA.allowedMs), amount: DATA.allowedMs, color: 'var(--color-amber)' },
    { id: 'measured', label: c.measuredLabel, value: ms(ci.p95Ms), amount: ci.p95Ms, color: 'var(--color-proof)' },
  ]
  const barLabel = `${c.chartTitle}. ${barRows.map((row) => `${row.label}: ${row.value}`).join('; ')}`
  const regression = signedPct(ci.regressionPct)
  const slowRegression = signedPct(slow.regressionPct)

  return (
    <section id="speed" className="scroll-mt-24 band-page rhythm-tall" aria-labelledby="speed-title" data-speed>
      <Container>
        <SectionHeading
          id="speed-title"
          eyebrow={c.eyebrow}
          title={c.title}
          sub={c.sub(DATA.version, DATA.claims.tools, DATA.claims.groups)}
        />

        <div className="col-span-12 mt-10 grid min-w-0 gap-x-10 gap-y-8 border-t border-line pt-8 lg:grid-cols-12">
          <div className="min-w-0 lg:col-span-7" data-speed-metrics>
            <div className="flex min-w-0 flex-wrap items-baseline justify-between gap-x-4 gap-y-1">
              <h3 className="min-w-0 break-words t-body font-semibold text-fg">{c.metricsTitle}</h3>
              <p className="t-mono text-[12px] uppercase tracking-[0.08em] text-brand-text">{c.ciBadge}</p>
            </div>
            <p className="mt-1.5 max-w-[78ch] break-words t-body-sm leading-[1.45] text-muted" data-speed-machine>
              {c.headlineNote(ci.runId, ci.commit, ci.runner, ci.node)}
            </p>

            <div className={`${CARD} mt-4`} data-speed-p95>
              <div className="flex min-w-0 flex-wrap items-baseline justify-between gap-x-4 gap-y-1">
                <p className="min-w-0 break-words t-mono text-[11px] uppercase tracking-[0.08em] text-faint">{c.p95Label}</p>
                <span className="shrink-0 rounded border border-proof/40 bg-panel px-1.5 py-0.5 t-mono text-[11px] leading-[1.4] tabular-nums text-proof">
                  {regression}
                </span>
              </div>
              <p className="mt-2 t-h2 tabular-nums text-brand-text">{ms(ci.p95Ms)}</p>
              <p className="mt-1 break-words t-body-sm leading-[1.45] text-muted">
                {c.p95Compare(regression, ms(DATA.baselineMs))}
              </p>

              <div ref={ref} className="mt-4" data-speed-chart>
                <div role="img" aria-label={barLabel} className="grid gap-2.5">
                  {barRows.map((row, i) => (
                    <div key={row.id} data-speed-bar={row.id} className="min-w-0">
                      <div className="flex min-w-0 items-baseline justify-between gap-3">
                        <span className="min-w-0 break-words t-mono text-[11px] leading-[1.3] text-muted">{row.label}</span>
                        <span className="shrink-0 t-mono text-[12px] font-semibold tabular-nums" style={{ color: row.color }}>
                          {row.value}
                        </span>
                      </div>
                      <div aria-hidden className="mt-1.5 h-2.5 overflow-hidden rounded-full bg-raised/70">
                        <span
                          className="block h-full rounded-full"
                          style={{
                            width: `${Math.max(1.5, (row.amount / barMax) * 100)}%`,
                            background: row.color,
                            transformOrigin: 'left center',
                            transform: drawn ? 'scaleX(1)' : 'scaleX(0)',
                            transition: `transform 760ms cubic-bezier(.4, 0, .2, 1) ${i * 90}ms`,
                          }}
                        />
                      </div>
                    </div>
                  ))}
                </div>
              </div>

              <div
                className="mt-4 flex min-w-0 flex-wrap items-baseline gap-x-2 gap-y-1 border-t border-line pt-3 t-mono text-[11px] leading-[1.5] text-soft"
                data-speed-trial-range
              >
                <span className="shrink-0 uppercase tracking-[0.08em] text-faint">{c.trialRangeLabel}</span>
                <span className="break-words">{c.trialRange(ms(ci.trialMinMs), ms(ci.trialMaxMs))}</span>
                <span aria-hidden>·</span>
                <span className="break-words">{c.belowAllowed(ms(ci.belowAllowedMs))}</span>
              </div>
            </div>

            <div className="mt-4 grid min-w-0 gap-3 sm:grid-cols-2">
              <div className={CARD} data-speed-cold>
                <p className="t-mono text-[10px] uppercase tracking-[0.08em] text-faint">{c.coldTitle}</p>
                <p className="mt-1 t-h3 tabular-nums text-brand-text">{ms(ci.coldStartMs)}</p>
                <p className="mt-1 break-words t-body-sm leading-[1.45] text-muted">{c.coldNote(msLimit(ci.coldStartLimitMs))}</p>
              </div>

              <div className={CARD} data-speed-memory>
                <p className="t-mono text-[10px] uppercase tracking-[0.08em] text-faint">{c.memoryTitle}</p>
                <p className="mt-1 break-words t-mono text-[14px] font-semibold leading-[1.45] tabular-nums text-brand-text">
                  {mb(ci.rssAfterStartMb)} / {mb(ci.rssAfterFirstCallMb)} / {mb(ci.rssAfter100CallsMb)}
                </p>
                <p className="mt-1 break-words t-body-sm leading-[1.45] text-muted">
                  {c.memoryNote(mb(ci.rssAfterStartMb), mb(ci.rssAfterFirstCallMb), mb(ci.rssAfter100CallsMb))}
                </p>
                <p className="mt-2 break-words t-mono text-[10px] leading-[1.5] text-faint">
                  {c.memoryLimits(
                    mbLimit(ci.rssAfterStartLimitMb),
                    mbLimit(ci.rssAfterFirstCallLimitMb),
                    mbLimit(ci.rssAfter100CallsLimitMb),
                  )}
                </p>
                <p className="mt-1 break-words t-mono text-[10px] leading-[1.5] text-faint">
                  {c.processRss(`${ci.rssProcessAfterAllCallsMb} MB`)}
                </p>
              </div>
            </div>
          </div>

          <div className="min-w-0 grid content-start gap-4 lg:col-span-5" data-speed-side>
            <div className={CARD} data-speed-method>
              <h3 className="break-words t-body font-semibold text-fg">{c.methodTitle}</h3>
              <p className="mt-1.5 break-words t-body-sm leading-[1.45] text-muted">{c.methodIntro}</p>
              <ol className="mt-3 grid gap-2.5">
                <li className="flex min-w-0 gap-2.5">
                  <span className="shrink-0 font-mono text-[12px] text-brand-text">01</span>
                  <span data-speed-method-line="1" className="min-w-0 break-words t-body-sm leading-[1.45] text-soft">
                    {c.methodLine1(method.trials, method.processes, method.trialsPerProcess, method.warmupCalls)}
                  </span>
                </li>
                <li className="flex min-w-0 gap-2.5">
                  <span className="shrink-0 font-mono text-[12px] text-brand-text">02</span>
                  <span data-speed-method-line="2" className="min-w-0 break-words t-body-sm leading-[1.45] text-soft">
                    {c.methodLine2(method.callsPerTrial, ms(DATA.baselineMs), DATA.limitPct, ms(DATA.allowedMs))}
                  </span>
                </li>
              </ol>
            </div>

            <div className={CARD} data-speed-slowdown>
              <div className="flex min-w-0 flex-wrap items-baseline justify-between gap-x-4 gap-y-1">
                <h3 className="min-w-0 break-words t-body font-semibold text-fg">{c.slowdownTitle}</h3>
                <span className="min-w-0 break-words t-mono text-[10px] uppercase tracking-[0.08em] text-warn">
                  {c.slowdownFailed(slow.failedMetric, slow.exitCode)}
                </span>
              </div>
              <p className="mt-2 break-words t-body-sm leading-[1.45] text-muted">
                {c.slowdownBody(slow.delayMs, ms(slow.p95Ms), slowRegression)}
              </p>
              <div className="mt-3 flex min-w-0 flex-wrap items-baseline gap-x-2 gap-y-1 border-t border-line pt-3">
                <span className={`${CHIP} max-w-full break-all text-warn`}>
                  {ms(slow.p95Ms)} · {slowRegression}
                </span>
                <span className="break-words t-mono text-[11px] leading-[1.5] text-faint">
                  {c.slowdownRange(ms(slow.trialMinMs), ms(slow.trialMaxMs))}
                </span>
              </div>
            </div>

            <div className={CARD} data-speed-links>
              <h3 className="break-words t-body font-semibold text-fg">{c.docsTitle}</h3>
              <p className="mt-1.5 break-words t-body-sm leading-[1.45] text-muted">{c.docsNote}</p>
              <p className="mt-3 border-t border-line pt-3">
                <a href={docsHref} target="_blank" rel="noreferrer" data-speed-docs className={`${LINK} break-words t-body-sm`}>
                  {c.docsLink} · {DATA.docs}
                </a>
              </p>
              <p className="mt-2 break-words t-mono text-[10px] leading-[1.5] text-faint" data-speed-snapshot>
                {c.snapshot(
                  DATA.version,
                  DATA.claims.tools,
                  DATA.claims.groups,
                  DATA.claims.suites,
                  DATA.claims.hosts,
                  DATA.claims.profiles,
                )}
              </p>
            </div>
          </div>
        </div>

        <Round526Charts />

        <p className="col-span-12 mt-8 flex flex-wrap items-baseline gap-x-2 gap-y-1 border-t border-line pt-5 t-mono text-[12px] leading-[1.5] text-faint">
          <span>{t.ui.source}</span>
          <span aria-hidden>·</span>
          <a href={docsHref} target="_blank" rel="noreferrer" data-speed-source className={`${LINK} break-words`}>
            {DATA.docs}
          </a>
          <span aria-hidden>·</span>
          <a href={proofHref} target="_blank" rel="noreferrer" data-speed-proof className={`${LINK} break-words`}>
            {DATA.proof}
          </a>
        </p>
      </Container>
    </section>
  )
}
