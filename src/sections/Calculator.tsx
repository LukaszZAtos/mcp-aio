import { useEffect, useId, useRef, useState } from 'react'

import { Container } from '../components/Container'
import { SectionHeading } from '../components/SectionHeading'
import {
  CALCULATOR_EVIDENCE,
  CALCULATOR_FULL,
  CALCULATOR_LIMITS,
  CALCULATOR_PROFILES,
  clampCalls,
  findCalculatorProfile,
  parseCalls,
  savingsPercent,
  sessionTokens,
  type CalculatorProfileId,
} from '../calculator-data'
import { REPO } from '../content'
import { formatNumber, useI18n } from '../i18n'
import { useLazyCopy } from '../i18n/useLazyCopy'
import { cx } from '../lib/cx'

const LINK = 'underline decoration-line-strong underline-offset-4 hover:text-brand-text'
const FIELD =
  'rounded-control border border-line-strong bg-page text-fg focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-text'

function localeFor(lang: string): string {
  return `${lang}-${lang === 'uk' ? 'UA' : lang.toUpperCase()}`
}

/* Locale date without adding a date helper to the initial bundle. */
function formatDate(iso: string, lang: string): string {
  return new Intl.DateTimeFormat(localeFor(lang), { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' }).format(
    new Date(`${iso}T00:00:00Z`),
  )
}

/*
  Layout: metrics. A radio group picks one of seven profiles, a range slider and
  a number field set the calls in a session, and two live numbers show the
  session input tokens and the saving against full. The comparison bars grow
  once when they enter the viewport; motion-reduce disables the transition.
  Every number comes from src/calculator-data.ts and is formatted for the
  active locale.
*/
export function Calculator() {
  const { lang } = useI18n()
  const lazy = useLazyCopy()
  const [profileId, setProfileId] = useState<CalculatorProfileId>('gateway')
  const [callsText, setCallsText] = useState(String(CALCULATOR_LIMITS.default))
  const [seen, setSeen] = useState(false)
  const barsRef = useRef<HTMLDivElement>(null)
  const rangeId = useId()
  const callsId = useId()
  const profileHeadingId = useId()
  const callsHeadingId = useId()
  const comparisonHeadingId = useId()

  useEffect(() => {
    if (seen) return
    const el = barsRef.current
    if (!el || typeof IntersectionObserver === 'undefined') {
      setSeen(true)
      return
    }
    const observer = new IntersectionObserver(
      (entries) => {
        if (!entries.some((entry) => entry.isIntersecting)) return
        setSeen(true)
        observer.disconnect()
      },
      { threshold: 0.2 },
    )
    observer.observe(el)
    return () => observer.disconnect()
  }, [seen])

  if (!lazy) return <section id="kalkulator" className="scroll-mt-24 band-panel rhythm-mid" aria-busy="true" />
  const g = lazy.calculator
  const num = (value: number, digits = 0) => formatNumber(value, lang, digits)
  const profile = findCalculatorProfile(profileId)
  const calls = clampCalls(parseCalls(callsText))
  const total = sessionTokens(profile.id, calls)
  const saved = savingsPercent(profile.id)
  const profileLabel = (id: CalculatorProfileId) => lazy.profiles[id]?.label ?? id
  const selectedName = profileLabel(profile.id)
  const measuredDate = formatDate(CALCULATOR_EVIDENCE.measuredAt, lang)
  const evalDate = formatDate(CALCULATOR_EVIDENCE.hardQueries.generatedAt, lang)
  const profileShare = Math.min(100, (profile.tokens / CALCULATOR_FULL.tokens) * 100)
  const sourceNote = g.sourceNote(
    num(CALCULATOR_EVIDENCE.facts.tools),
    num(CALCULATOR_EVIDENCE.facts.groups),
    num(CALCULATOR_EVIDENCE.facts.profiles),
    num(CALCULATOR_EVIDENCE.schemaRange.gateway),
    num(CALCULATOR_EVIDENCE.schemaRange.full),
    num(CALCULATOR_EVIDENCE.hardQueries.schemaOnly.gateway),
    num(CALCULATOR_EVIDENCE.hardQueries.schemaOnly.full),
    num(CALCULATOR_EVIDENCE.hardQueries.averageTask.gateway),
    num(CALCULATOR_EVIDENCE.hardQueries.averageTask.full),
  )

  const setCalls = (value: number) => {
    const next = clampCalls(value)
    setCallsText(String(next))
  }

  return (
    <section id="kalkulator" className="scroll-mt-24 band-panel rhythm-mid" aria-labelledby="kalkulator-title">
      <Container>
        <SectionHeading id="kalkulator-title" eyebrow={g.eyebrow} title={g.title} sub={g.sub} />

        <div className="col-span-12 mt-10 grid min-w-0 gap-x-10 gap-y-8 lg:grid-cols-12">
          <div className="min-w-0 lg:col-span-5">
            <div className="rounded-card border border-line-strong bg-raised p-5 sm:p-6">
              <fieldset className="min-w-0" aria-labelledby={profileHeadingId}>
                <legend id={profileHeadingId} className="t-body font-semibold text-fg">
                  {g.profilesLabel}
                </legend>
                <p className="mt-1 max-w-[46ch] t-body-sm leading-[1.45] text-muted">{g.profilesAria}</p>
                <div className="mt-4 grid min-w-0 grid-cols-1 gap-2 min-[480px]:grid-cols-2">
                  {CALCULATOR_PROFILES.map((row) => {
                    const active = row.id === profile.id
                    return (
                      <label
                        key={row.id}
                        data-calc-profile={row.id}
                        className={cx(
                          'relative flex min-w-0 cursor-pointer items-start gap-2 rounded-control border px-3 py-2.5 transition-colors focus-within:outline-2 focus-within:outline-offset-2 focus-within:outline-brand-text',
                          active
                            ? 'border-brand bg-brand/10'
                            : 'border-line-strong bg-page hover:border-brand/50 hover:bg-raised',
                        )}
                      >
                        <input
                          type="radio"
                          name="calculator-profile"
                          value={row.id}
                          checked={active}
                          onChange={() => setProfileId(row.id)}
                          onKeyDown={(event) => {
                            if (event.key !== 'Enter') return
                            event.preventDefault()
                            setProfileId(row.id)
                          }}
                          className="sr-only"
                        />
                        <span
                          aria-hidden
                          className={cx(
                            'mt-0.5 flex size-4 shrink-0 items-center justify-center rounded-full border',
                            active ? 'border-brand bg-brand' : 'border-line-strong bg-page',
                          )}
                        >
                          {active && <span className="size-1.5 rounded-full bg-on-brand" />}
                        </span>
                        <span className="min-w-0">
                          <span className="block break-words t-body-sm font-semibold text-fg">{profileLabel(row.id)}</span>
                          <span className="mt-0.5 block break-words t-mono text-[11px] leading-[1.45] text-muted">
                            {g.profileMeta(num(row.tools), num(row.tokens))}
                          </span>
                        </span>
                      </label>
                    )
                  })}
                </div>
              </fieldset>

              <div className="mt-6 border-t border-line pt-5">
                <h3 id={callsHeadingId} className="t-body font-semibold text-fg">
                  {g.callsHeading}
                </h3>
                <div className="mt-3 flex min-w-0 flex-wrap items-end gap-x-4 gap-y-3">
                  <div className="min-w-0 flex-1 basis-48">
                    <label htmlFor={rangeId} className="block font-mono text-[11px] uppercase tracking-[0.1em] text-faint">
                      {g.callsLabel}
                    </label>
                    <input
                      id={rangeId}
                      type="range"
                      min={CALCULATOR_LIMITS.min}
                      max={CALCULATOR_LIMITS.max}
                      step={1}
                      value={calls}
                      aria-label={g.sliderAria}
                      onChange={(event) => setCalls(parseCalls(event.target.value))}
                      className="mt-2 h-6 w-full min-w-0 cursor-pointer focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-text"
                      style={{ accentColor: 'var(--color-brand)' }}
                    />
                  </div>
                  <div className="w-32 shrink-0">
                    <label htmlFor={callsId} className="block font-mono text-[11px] uppercase tracking-[0.1em] text-faint">
                      {g.callsLabel}
                    </label>
                    <input
                      id={callsId}
                      type="number"
                      inputMode="numeric"
                      min={CALCULATOR_LIMITS.min}
                      max={CALCULATOR_LIMITS.max}
                      step={1}
                      value={callsText}
                      aria-label={g.callsAria}
                      data-calc-calls-input
                      onChange={(event) => setCallsText(event.target.value)}
                      onBlur={() => setCallsText(String(calls))}
                      className={cx(FIELD, 'mt-1.5 h-10 w-full min-w-0 px-3 t-body-sm tabular-nums')}
                    />
                  </div>
                </div>
                <p className="mt-2 t-mono text-[11px] leading-[1.45] text-faint">
                  {g.callsHint(num(CALCULATOR_LIMITS.min), num(CALCULATOR_LIMITS.max))}
                </p>
              </div>
            </div>
          </div>

          <div className="min-w-0 lg:col-span-7">
            <div
              aria-live="polite"
              aria-atomic="true"
              data-calc-result
              className="rounded-card border border-line-strong bg-raised p-5 sm:p-6"
            >
              <p className="t-mono text-[11px] uppercase tracking-[0.1em] text-faint">{g.sessionLabel}</p>
              <p className="mt-1 break-words t-h2 tabular-nums text-brand-text">
                <span data-calc-session-tokens={total}>{num(total)}</span>{' '}
                <span className="t-body-sm font-normal text-muted">{g.tokensUnit}</span>
              </p>
              <div className="mt-4 flex flex-wrap items-baseline gap-x-5 gap-y-2 border-t border-line pt-4">
                <div className="min-w-0">
                  <p className="t-mono text-[11px] uppercase tracking-[0.1em] text-faint">{g.savingsLabel}</p>
                  <p className="mt-1 break-words text-[24px] leading-[1.2] font-semibold tabular-nums text-fg">
                    <span data-calc-savings={saved.toFixed(2)}>{num(saved, 1)}%</span>
                  </p>
                </div>
                <p className="min-w-0 max-w-[44ch] break-words t-body-sm leading-[1.45] text-muted">
                  {g.savingsNote(num(CALCULATOR_FULL.tokens))}
                </p>
              </div>
            </div>

            <div className="mt-6 min-w-0" ref={barsRef}>
              <h3 id={comparisonHeadingId} className="t-body font-semibold text-fg">
                {g.comparisonHeading}
              </h3>
              <p className="mt-1 max-w-[62ch] t-body-sm leading-[1.45] text-muted">{g.barNote}</p>
              <div
                role="img"
                aria-label={g.barAria(selectedName, num(profile.tokens), num(CALCULATOR_FULL.tokens))}
                data-calc-bars
                className="mt-4 grid min-w-0 gap-4 rounded-card border border-line-strong bg-raised p-5 sm:p-6"
              >
                <div className="min-w-0" data-calc-bar="profile">
                  <div className="flex min-w-0 flex-wrap items-baseline justify-between gap-x-3 gap-y-1">
                    <p className="min-w-0 break-words t-body-sm font-semibold text-fg">{g.selectedLabel(selectedName)}</p>
                    <p className="t-mono text-[12px] tabular-nums text-muted">{g.perCall(num(profile.tokens))}</p>
                  </div>
                  <div className="mt-2 h-2.5 w-full min-w-0 overflow-hidden rounded-full bg-page ring-1 ring-inset ring-line">
                    <div
                      data-calc-fill="profile"
                      className="h-full rounded-full bg-brand transition-[width] duration-700 ease-out motion-reduce:transition-none"
                      style={{ width: `${seen ? Math.max(profileShare, 1.5) : 0}%` }}
                    />
                  </div>
                </div>
                <div className="min-w-0" data-calc-bar="full">
                  <div className="flex min-w-0 flex-wrap items-baseline justify-between gap-x-3 gap-y-1">
                    <p className="min-w-0 break-words t-body-sm font-semibold text-fg">{g.fullLabel}</p>
                    <p className="t-mono text-[12px] tabular-nums text-muted">{g.perCall(num(CALCULATOR_FULL.tokens))}</p>
                  </div>
                  <div className="mt-2 h-2.5 w-full min-w-0 overflow-hidden rounded-full bg-page ring-1 ring-inset ring-line">
                    <div
                      data-calc-fill="full"
                      className="h-full rounded-full bg-faint transition-[width] duration-700 ease-out motion-reduce:transition-none"
                      style={{ width: `${seen ? 100 : 0}%` }}
                    />
                  </div>
                </div>
              </div>
              <p className="sr-only">{g.liveResult(selectedName, num(calls), num(total), num(saved, 1))}</p>
            </div>

            <p data-calc-source className="mt-5 max-w-[84ch] break-words t-mono text-[12px] leading-[1.55] text-faint">
              {g.sourcePrefix}{' '}
              <a href={`${REPO}/blob/main/${CALCULATOR_EVIDENCE.files.tasks}`} target="_blank" rel="noreferrer" className={`${LINK} break-words`}>
                {g.sourceTasks}
              </a>{' '}
              ({measuredDate}){' · '}
              <a href={`${REPO}/blob/main/${CALCULATOR_EVIDENCE.files.discovery}`} target="_blank" rel="noreferrer" className={`${LINK} break-words`}>
                {g.sourceDiscovery}
              </a>{' '}
              ·{' '}
              <a href={`${REPO}/blob/main/${CALCULATOR_EVIDENCE.files.eval}`} target="_blank" rel="noreferrer" className={`${LINK} break-words`}>
                {g.sourceEval}
              </a>{' '}
              ({evalDate}) — {sourceNote}
            </p>
          </div>
        </div>
      </Container>
    </section>
  )
}
