import { Container } from '../components/Container'
import { SectionHeading } from '../components/SectionHeading'
import { useDraw } from '../components/diagrams/useDraw'
import { REPO } from '../content'
import { formatNumber, useI18n } from '../i18n'
import { useLazyCopy } from '../i18n/useLazyCopy'
import round40 from '../round40.generated.json'

const DATA = round40
const LINK = 'underline decoration-line-strong underline-offset-4 hover:text-brand-text'
const CARD = 'min-w-0 rounded-card border border-line-strong bg-page p-4 sm:p-5'
const CHIP = 'rounded border border-line bg-panel px-1.5 py-0.5 font-mono text-[11px] leading-[1.4] text-soft'

/*
  Layout: duo. Round 40 browser intelligence: browser_performance and
  browser_network (R448 / T173) plus browser_inspect mode "aria" (R455 / T180).
  The only cost chart is the R455 measured fixture comparison (text 1,514
  tokens vs aria 704 tokens) and every number comes from
  src/round40.generated.json, checked against the two proofs by
  scripts/round40-data.mjs. No live performance score is claimed.
*/
export function BrowserIntelligence() {
  const { lang, t } = useI18n()
  const lazy = useLazyCopy()
  const { ref, drawn } = useDraw<HTMLDivElement>(800)
  if (!lazy) {
    return <section id="browser-intelligence" className="scroll-mt-24 band-page rhythm-tall" aria-busy="true" />
  }
  const c = lazy.browserIntelligence
  const a = DATA.aria
  const b = DATA.browser
  const fmt = (value: number, digits = 0) => formatNumber(value, lang, digits)
  const tokenPct = `${fmt(a.fewerTokensPct, 1)}%`
  const charPct = `${fmt(a.fewerCharsPct, 1)}%`
  const barMax = Math.max(a.text.tokens, a.aria.tokens)
  const bars = [
    {
      id: 'text',
      label: c.ariaTextLabel,
      tokens: a.text.tokens,
      color: 'var(--color-amber)',
    },
    {
      id: 'aria',
      label: c.ariaAriaLabel,
      tokens: a.aria.tokens,
      color: 'var(--color-proof)',
    },
  ]
  const barLabel = `${c.ariaChartTitle}. ${bars
    .map((bar) => `${bar.label}: ${fmt(bar.tokens)} ${c.tokensUnit}`)
    .join('; ')}`
  const sampleText = a.sampleNodes
    .map((node) => `${node.role}${node.ref ? ` ${node.ref}` : ''} "${node.name}"  ${node.state}`)
    .join('\n')
  const truncLabels: Record<string, string> = {
    'node-cap': c.ariaTruncNodeLabel,
    'max-chars': c.ariaTruncCharsLabel,
    combined: c.ariaTruncBothLabel,
  }
  const docsHref = `${REPO}/blob/main/${b.docs}`
  const perfProofHref = `${REPO}/blob/main/${b.proof}`
  const ariaProofHref = `${REPO}/blob/main/${a.proof}`

  return (
    <section
      id="browser-intelligence"
      className="scroll-mt-24 band-page rhythm-tall"
      aria-labelledby="browser-intelligence-title"
      data-browser-intelligence
    >
      <Container>
        <SectionHeading
          id="browser-intelligence-title"
          eyebrow={c.eyebrow}
          title={c.title}
          sub={c.sub(DATA.version, DATA.claims.tools, DATA.claims.groups)}
        />

        <div className="col-span-12 mt-10 grid min-w-0 gap-x-10 gap-y-8 border-t border-line pt-8 lg:grid-cols-12">
          <div className="min-w-0 lg:col-span-7" data-browser-intelligence-main>
            <div className={CARD} data-browser-aria-cost-card>
              <div className="flex min-w-0 flex-wrap items-baseline justify-between gap-x-4 gap-y-1">
                <h3 className="min-w-0 break-words t-body font-semibold text-fg">{c.ariaChartTitle}</h3>
                <p className="min-w-0 break-words t-mono text-[11px] uppercase tracking-[0.08em] text-brand-text">{c.ariaCardBadge}</p>
              </div>
              <p className="mt-1.5 max-w-[78ch] break-words t-body-sm leading-[1.45] text-muted">
                {c.ariaChartNote(a.browser, a.totalNodes)}
              </p>

              <div ref={ref} className="mt-4" data-browser-aria-chart>
                <div role="img" aria-label={barLabel} className="grid gap-2.5">
                  {bars.map((bar, i) => (
                    <div key={bar.id} data-browser-aria-bar={bar.id} className="min-w-0">
                      <div className="flex min-w-0 items-baseline justify-between gap-3">
                        <span className="min-w-0 break-words t-mono text-[11px] leading-[1.3] text-muted">{bar.label}</span>
                        <span className="shrink-0 t-mono text-[12px] font-semibold tabular-nums" style={{ color: bar.color }}>
                          {fmt(bar.tokens)} {c.tokensUnit}
                        </span>
                      </div>
                      <div aria-hidden className="mt-1.5 h-2.5 overflow-hidden rounded-full bg-raised/70">
                        <span
                          className="block h-full rounded-full"
                          style={{
                            width: `${Math.max(1.5, (bar.tokens / barMax) * 100)}%`,
                            background: bar.color,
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

              <div className="mt-4 border-t border-line pt-3" data-browser-aria-cost>
                <p className="break-words t-body-sm leading-[1.45] text-soft">{c.ariaSaving(tokenPct, charPct)}</p>
                <p className="mt-1 break-words t-mono text-[11px] leading-[1.5] text-muted" data-browser-aria-chars>
                  {c.ariaCharsStat(fmt(a.text.chars), fmt(a.aria.chars), fmt(a.fewerChars))}
                </p>
                <p className="mt-0.5 break-words t-mono text-[11px] leading-[1.5] text-muted" data-browser-aria-tokens>
                  {c.ariaTokensStat(fmt(a.text.tokens), fmt(a.aria.tokens), fmt(a.fewerTokens))}
                </p>
              </div>

              <div className="mt-4 border-t border-line pt-3" data-browser-aria-refs>
                <h4 className="break-words t-body-sm font-semibold text-fg">{c.ariaRefsTitle}</h4>
                <p className="mt-1 break-words t-body-sm leading-[1.45] text-muted">
                  {c.ariaRefsBody(a.refs.clickRef, a.refs.typeRef, a.refs.typedValue)}
                </p>
              </div>
            </div>

            <div className="mt-4 grid min-w-0 gap-3 sm:grid-cols-2">
              <div className={CARD} data-browser-performance>
                <div className="flex min-w-0 flex-wrap items-baseline justify-between gap-x-3 gap-y-1">
                  <h3 className="min-w-0 break-words font-mono text-[14px] font-semibold text-fg">{c.perfTitle}</h3>
                  <span className="shrink-0 rounded border border-proof/40 bg-panel px-1.5 py-0.5 t-mono text-[11px] leading-[1.4] text-proof">
                    {c.perfBadge}
                  </span>
                </div>
                <p className="mt-2 break-words t-body-sm leading-[1.45] text-muted">
                  {c.perfBody(
                    b.performance.vitals.join(', '),
                    b.performance.waitDefaultMs,
                    b.performance.waitMaxMs,
                  )}
                </p>
                <p className="mt-2 break-words t-mono text-[10px] leading-[1.5] text-faint">{c.perfTrace}</p>
              </div>

              <div className={CARD} data-browser-network>
                <div className="flex min-w-0 flex-wrap items-baseline justify-between gap-x-3 gap-y-1">
                  <h3 className="min-w-0 break-words font-mono text-[14px] font-semibold text-fg">{c.networkTitle}</h3>
                  <span className="shrink-0 rounded border border-proof/40 bg-panel px-1.5 py-0.5 t-mono text-[11px] leading-[1.4] text-proof">
                    {c.networkBadge}
                  </span>
                </div>
                <p className="mt-2 break-words t-body-sm leading-[1.45] text-muted">
                  {c.networkBody(b.network.defaultLimit, b.network.maxLimit, b.network.filterMaxChars)}
                </p>
                <p className="mt-2 break-words t-mono text-[10px] leading-[1.5] text-faint">{c.networkSafe}</p>
                <p className="mt-2 flex min-w-0 flex-wrap items-baseline gap-x-2 gap-y-1 border-t border-line pt-2">
                  <span className="shrink-0 t-mono text-[10px] uppercase tracking-[0.08em] text-faint">{c.noSessionLabel}</span>
                  <code className={`${CHIP} max-w-full break-all text-warn`}>{b.noSession}</code>
                </p>
              </div>
            </div>
          </div>

          <div className="min-w-0 grid content-start gap-4 lg:col-span-5" data-browser-intelligence-side>
            <div className={CARD} data-browser-aria>
              <div className="flex min-w-0 flex-wrap items-baseline justify-between gap-x-3 gap-y-1">
                <h3 className="min-w-0 break-words font-mono text-[14px] font-semibold text-fg">{c.ariaTitle}</h3>
                <span className="shrink-0 rounded border border-brand/40 bg-panel px-1.5 py-0.5 t-mono text-[11px] leading-[1.4] text-brand-text">
                  {c.ariaBadge}
                </span>
              </div>
              <p className="mt-2 break-words t-body-sm leading-[1.45] text-muted">
                {c.ariaBody(a.defaultMaxNodes, a.maxNodes, fmt(a.defaultMaxChars), fmt(a.maxChars))}
              </p>
              <pre
                tabIndex={0}
                role="region"
                aria-label={c.sampleNodeAria}
                data-browser-aria-sample
                className="mt-3 max-w-full overflow-x-auto rounded border border-line bg-raised/40 p-2.5 font-mono text-[11px] leading-[1.55] text-soft"
              >
                <code className="whitespace-pre-wrap break-words">{sampleText}</code>
              </pre>

              <div className="mt-3 border-t border-line pt-3" data-browser-aria-caps>
                <h4 className="break-words t-body-sm font-semibold text-fg">{c.ariaCapsTitle}</h4>
                <p className="mt-1 break-words t-body-sm leading-[1.45] text-muted">
                  {c.ariaCapsBody(a.returnedNodes, a.totalNodes)}
                </p>
              </div>

              <div className="mt-3 border-t border-line pt-3" data-browser-truncation>
                <h4 className="break-words t-body-sm font-semibold text-fg">{c.ariaTruncationTitle}</h4>
                <ul className="mt-2 grid gap-1.5">
                  {a.truncation.map((row) => (
                    <li
                      key={row.id}
                      data-browser-truncation-row={row.id}
                      className="min-w-0 break-words t-mono text-[11px] leading-[1.5] text-muted"
                    >
                      {c.ariaTruncationRow(
                        truncLabels[row.id] ?? row.id,
                        row.returned,
                        row.total,
                        fmt(row.chars),
                        fmt(row.tokens),
                        row.reason,
                      )}
                    </li>
                  ))}
                </ul>
              </div>
            </div>

            <div className={CARD} data-browser-limits>
              <h3 className="break-words t-body font-semibold text-fg">{c.limitsTitle}</h3>
              <p className="mt-1.5 break-words t-body-sm leading-[1.45] text-muted">
                {c.limitsBody(a.browser)}
              </p>
            </div>

            <div className={CARD} data-browser-links>
              <h3 className="break-words t-body font-semibold text-fg">{c.docsLink}</h3>
              <p className="mt-1.5 break-words t-body-sm leading-[1.45] text-muted">{c.docsNote}</p>
              <p className="mt-3 border-t border-line pt-3">
                <a href={docsHref} target="_blank" rel="noreferrer" data-browser-docs className={`${LINK} break-words t-body-sm`}>
                  {c.docsLink} · {b.docs}
                </a>
              </p>
              <p className="mt-2 break-words t-mono text-[10px] leading-[1.5] text-faint" data-browser-snapshot>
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

        <p className="col-span-12 mt-8 flex flex-wrap items-baseline gap-x-2 gap-y-1 border-t border-line pt-5 t-mono text-[12px] leading-[1.5] text-faint">
          <span>{t.ui.source}</span>
          <span aria-hidden>·</span>
          <a href={docsHref} target="_blank" rel="noreferrer" data-browser-source className={`${LINK} break-words`}>
            {b.docs}
          </a>
          <span aria-hidden>·</span>
          <a href={perfProofHref} target="_blank" rel="noreferrer" data-browser-proof-perf className={`${LINK} break-words`}>
            {b.proof}
          </a>
          <span aria-hidden>·</span>
          <a href={ariaProofHref} target="_blank" rel="noreferrer" data-browser-proof-aria className={`${LINK} break-words`}>
            {a.proof}
          </a>
        </p>
      </Container>
    </section>
  )
}
