import { Container } from '../components/Container'
import { SectionHeading } from '../components/SectionHeading'
import { useDraw } from '../components/diagrams/useDraw'
import { CONTEXT_COST } from '../context-cost-data'
import { REPO } from '../content'
import { formatNumber, useI18n } from '../i18n'
import { useLazyCopy } from '../i18n/useLazyCopy'
import profileTokenCost from '../profile-token-cost.generated.json'

const DATA = profileTokenCost
const COMPARE = CONTEXT_COST.compare
const LINK = 'underline decoration-line-strong underline-offset-4 hover:text-brand-text'
const CARD = 'min-w-0 rounded-card border border-line-strong bg-page p-4 sm:p-5'

/*
  Layout: duo. Context cost of the real tools/list from
  src/profile-token-cost.generated.json (R447, refreshed by R450): all seven profiles from gateway
  5 tools / 2,270 estimated tokens up to full 386 tools / 166,202, plus the
  public GitHub MCP 46 tools / 19,426 comparison from research round20. The
  comparison labels its different measurement method. The report, proof,
  script and research links sit in the section.
*/
export function ContextCost() {
  const { lang, t } = useI18n()
  const lazy = useLazyCopy()
  const { ref, drawn } = useDraw<HTMLDivElement>(800)
  if (!lazy) return <section id="context-cost" className="scroll-mt-24 band-panel rhythm-tall" aria-busy="true" />
  const c = lazy.contextCost
  const num = (value: number, digits = 0) => formatNumber(value, lang, digits)
  const gateway = DATA.profiles.find((profile) => profile.id === 'gateway')!
  const full = DATA.profiles.find((profile) => profile.id === 'full')!
  const maxTokens = Math.max(full.estimatedTokens, COMPARE.tokens)
  const savingPct = `${num((1 - gateway.estimatedTokens / full.estimatedTokens) * 100, 1)}%`
  const timesSmaller = num(COMPARE.tokens / gateway.estimatedTokens, 1)
  const rows = DATA.profiles.map((profile, index) => ({
    ...profile,
    colour:
      profile.id === 'gateway'
        ? 'var(--color-proof)'
        : profile.id === 'full'
          ? 'var(--color-amber)'
          : 'var(--color-brand)',
    delay: index,
  }))
  const compareRow = {
    id: COMPARE.id,
    tools: COMPARE.tools,
    tokens: COMPARE.tokens,
    colour: 'var(--color-amber)',
    delay: rows.length,
  }
  const chartLabel = `${c.chartTitle}. ${[
    ...rows.map((row) => `${row.id}: ${c.rowTools(num(row.tools))}, ${num(row.estimatedTokens)} ${c.tokensUnit}`),
    `${c.compareLabel}: ${c.rowTools(num(COMPARE.tools))}, ${num(COMPARE.tokens)} ${c.tokensUnit}`,
  ].join('; ')}`
  const docsHref = `${REPO}/blob/main/${CONTEXT_COST.docs}`
  const proofHref = `${REPO}/blob/main/${CONTEXT_COST.proof}`
  const scriptHref = `${REPO}/blob/main/${CONTEXT_COST.script}`
  const researchHref = `${REPO}/blob/main/${CONTEXT_COST.research}`
  const date = DATA.generatedAt.slice(0, 10)

  return (
    <section id="context-cost" className="scroll-mt-24 band-panel rhythm-tall" aria-labelledby="context-cost-title" data-context-cost>
      <Container>
        <SectionHeading
          id="context-cost-title"
          eyebrow={c.eyebrow}
          title={c.title}
          sub={c.sub(
            c.rowTools(num(gateway.tools)),
            num(gateway.estimatedTokens),
            c.rowTools(num(full.tools)),
            num(full.estimatedTokens),
          )}
        />

        <div className="col-span-12 mt-10 grid min-w-0 gap-x-10 gap-y-8 border-t border-line pt-8 lg:grid-cols-12">
          <div className="min-w-0 lg:col-span-7" data-context-cost-chart-card>
            <div className={`${CARD} mt-0`}>
              <div className="flex min-w-0 flex-wrap items-baseline justify-between gap-x-4 gap-y-1">
                <h3 className="min-w-0 break-words t-body font-semibold text-fg">{c.chartTitle}</h3>
                <p className="t-mono text-[11px] text-faint">{c.generated(date)}</p>
              </div>
              <p className="mt-1.5 max-w-[80ch] break-words t-body-sm leading-[1.45] text-muted">
                {c.chartNote(DATA.tokenEstimate)}
              </p>

              <div ref={ref} className="mt-4" data-context-cost-chart>
                <div role="img" aria-label={chartLabel} className="grid gap-3">
                  {rows.map((row) => (
                    <div key={row.id} data-context-cost-row={row.id} className="min-w-0">
                      <div className="flex min-w-0 flex-wrap items-baseline justify-between gap-x-3 gap-y-0.5">
                        <div className="flex min-w-0 flex-wrap items-baseline gap-x-2 gap-y-0.5">
                          <code className="rounded border border-line bg-panel px-1.5 py-0.5 font-mono text-[11px] leading-[1.4] text-soft">
                            {row.id}
                          </code>
                          <span className="t-mono text-[10px] leading-[1.4] text-faint">{c.rowTools(num(row.tools))}</span>
                        </div>
                        <span className="shrink-0 t-mono text-[12px] font-semibold tabular-nums" style={{ color: row.colour }}>
                          {num(row.estimatedTokens)} {c.tokensUnit}
                        </span>
                      </div>
                      <div aria-hidden className="mt-1 h-2 overflow-hidden rounded-full bg-raised/70">
                        <span
                          className="block h-full rounded-full"
                          style={{
                            width: `${Math.max(1.5, (row.estimatedTokens / maxTokens) * 100)}%`,
                            background: row.colour,
                            transformOrigin: 'left center',
                            transform: drawn ? 'scaleX(1)' : 'scaleX(0)',
                            transition: `transform 760ms cubic-bezier(.4, 0, .2, 1) ${row.delay * 70}ms`,
                          }}
                        />
                      </div>
                    </div>
                  ))}

                  <div
                    className="min-w-0 border-t border-line pt-3"
                    data-context-cost-compare-row={COMPARE.id}
                  >
                    <div className="flex min-w-0 flex-wrap items-baseline justify-between gap-x-3 gap-y-0.5">
                      <div className="flex min-w-0 flex-wrap items-baseline gap-x-2 gap-y-0.5">
                        <code className="rounded border border-line bg-panel px-1.5 py-0.5 font-mono text-[11px] leading-[1.4] text-soft">
                          {COMPARE.id}
                        </code>
                        <span className="t-mono text-[10px] leading-[1.4] text-faint">
                          {c.compareLabel} · {c.rowTools(num(COMPARE.tools))}
                        </span>
                      </div>
                      <span className="shrink-0 t-mono text-[12px] font-semibold tabular-nums" style={{ color: compareRow.colour }}>
                        {num(COMPARE.tokens)} {c.tokensUnit}
                      </span>
                    </div>
                    <div aria-hidden className="mt-1 h-2 overflow-hidden rounded-full bg-raised/70">
                      <span
                        className="block h-full rounded-full"
                        style={{
                          width: `${Math.max(1.5, (COMPARE.tokens / maxTokens) * 100)}%`,
                          background: compareRow.colour,
                          transformOrigin: 'left center',
                          transform: drawn ? 'scaleX(1)' : 'scaleX(0)',
                          transition: `transform 760ms cubic-bezier(.4, 0, .2, 1) ${compareRow.delay * 70}ms`,
                        }}
                      />
                    </div>
                  </div>
                </div>
              </div>

              <div className="mt-4 border-t border-line pt-3" data-context-cost-compare-note>
                <h4 className="min-w-0 break-words t-body-sm font-semibold text-fg">{c.compareTitle}</h4>
                <p className="mt-1 break-words t-body-sm leading-[1.45] text-muted">{c.compareNote(COMPARE.measured)}</p>
                <p className="mt-1 break-words t-mono text-[10px] leading-[1.5] text-faint">{c.compareCaveat}</p>
              </div>
            </div>
          </div>

          <div className="min-w-0 grid content-start gap-4 lg:col-span-5" data-context-cost-side>
            <div className={CARD} data-context-cost-gateway>
              <div className="flex min-w-0 flex-wrap items-baseline justify-between gap-x-4 gap-y-1">
                <h3 className="min-w-0 break-words t-body font-semibold text-fg">{c.gatewayTitle}</h3>
                <span className="shrink-0 rounded border border-proof/40 bg-panel px-1.5 py-0.5 font-mono text-[11px] leading-[1.4] text-proof">
                  {c.rowTools(num(gateway.tools))}
                </span>
              </div>
              <p className="mt-2 t-h2 tabular-nums text-proof">{num(gateway.estimatedTokens)}</p>
              <p className="t-mono text-[10px] uppercase tracking-[0.08em] text-faint">{c.tokensUnit}</p>
              <p className="mt-2 break-words t-body-sm leading-[1.45] text-muted">
                {c.gatewayBody(savingPct, num(full.estimatedTokens))}
              </p>
              <p className="mt-2 break-words t-mono text-[10px] leading-[1.5] text-warn">{c.gatewayDownside}</p>
            </div>

            <div className="grid min-w-0 gap-3 sm:grid-cols-2">
              <div className={CARD} data-context-cost-full>
                <div className="flex min-w-0 flex-wrap items-baseline justify-between gap-x-3 gap-y-1">
                  <h3 className="min-w-0 break-words t-body font-semibold text-fg">{c.fullTitle}</h3>
                  <span className="shrink-0 font-mono text-[11px] text-faint">{c.rowTools(num(full.tools))}</span>
                </div>
                <p className="mt-2 t-h3 tabular-nums text-amber">{num(full.estimatedTokens)}</p>
                <p className="t-mono text-[10px] uppercase tracking-[0.08em] text-faint">{c.tokensUnit}</p>
                <p className="mt-2 break-words t-body-sm leading-[1.45] text-muted">{c.fullBody}</p>
              </div>

              <div className={CARD} data-context-cost-compare>
                <div className="flex min-w-0 flex-wrap items-baseline justify-between gap-x-3 gap-y-1">
                  <h3 className="min-w-0 break-words t-body font-semibold text-fg">{c.githubTitle}</h3>
                  <span className="shrink-0 font-mono text-[11px] text-faint">{c.rowTools(num(COMPARE.tools))}</span>
                </div>
                <p className="mt-2 t-h3 tabular-nums text-amber">{num(COMPARE.tokens)}</p>
                <p className="t-mono text-[10px] uppercase tracking-[0.08em] text-faint">{c.tokensUnit}</p>
                <p className="mt-2 break-words t-body-sm leading-[1.45] text-muted">{c.githubBody(timesSmaller)}</p>
              </div>
            </div>

            <div className={CARD} data-context-cost-method>
              <h3 className="break-words t-body font-semibold text-fg">{c.methodTitle}</h3>
              <ol className="mt-3 grid gap-2.5">
                <li className="flex min-w-0 gap-2.5">
                  <span className="shrink-0 font-mono text-[12px] text-brand-text">01</span>
                  <span data-context-cost-method-line="1" className="min-w-0 break-words t-body-sm leading-[1.45] text-soft">
                    {c.methodLine1(DATA.profiles.length)}
                  </span>
                </li>
                <li className="flex min-w-0 gap-2.5">
                  <span className="shrink-0 font-mono text-[12px] text-brand-text">02</span>
                  <span data-context-cost-method-line="2" className="min-w-0 break-words t-body-sm leading-[1.45] text-soft">
                    {c.methodLine2(DATA.tokenEstimate)}
                  </span>
                </li>
              </ol>
            </div>

            <div className={CARD} data-context-cost-links>
              <h3 className="break-words t-body font-semibold text-fg">{c.docsTitle}</h3>
              <p className="mt-1.5 break-words t-body-sm leading-[1.45] text-muted">{c.docsNote}</p>
              <p className="mt-3 border-t border-line pt-3">
                <a href={docsHref} target="_blank" rel="noreferrer" data-context-cost-docs className={`${LINK} break-words t-body-sm`}>
                  {c.docsLink} · {CONTEXT_COST.docs}
                </a>
              </p>
            </div>
          </div>
        </div>

        <p className="col-span-12 mt-8 flex flex-wrap items-baseline gap-x-2 gap-y-1 border-t border-line pt-5 t-mono text-[12px] leading-[1.5] text-faint">
          <span>{t.ui.source}</span>
          <span aria-hidden>·</span>
          <a href={docsHref} target="_blank" rel="noreferrer" data-context-cost-source className={`${LINK} break-words`}>
            {CONTEXT_COST.docs}
          </a>
          <span aria-hidden>·</span>
          <a href={proofHref} target="_blank" rel="noreferrer" data-context-cost-proof className={`${LINK} break-words`}>
            {CONTEXT_COST.proof}
          </a>
          <span aria-hidden>·</span>
          <a href={scriptHref} target="_blank" rel="noreferrer" data-context-cost-script className={`${LINK} break-words`}>
            {CONTEXT_COST.script}
          </a>
          <span aria-hidden>·</span>
          <a href={researchHref} target="_blank" rel="noreferrer" data-context-cost-research className={`${LINK} break-words`}>
            {CONTEXT_COST.research}
          </a>
        </p>
      </Container>
    </section>
  )
}
