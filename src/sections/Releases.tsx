import { Check } from '../components/icons-extra'

import { Container } from '../components/Container'
import { Fold } from '../components/Fold'
import { RichText } from '../components/RichText'
import { SectionHeading } from '../components/SectionHeading'
import { useI18n } from '../i18n'
import { useLazyCopy } from '../i18n/useLazyCopy'
import releaseHistory from '../release-history.generated.json'
import { splitReleaseChanges } from './release-fold'

const OPEN = 2

type ReleaseBlock =
  | { kind: 'p'; text: string }
  | { kind: 'ul'; items: string[] }
  | { kind: 'pre'; text: string }
type ReleaseChange = { heading: string; blocks: ReleaseBlock[] }
type ReleaseEntry = { version: string; date: string; changes: ReleaseChange[] }

const RELEASES = releaseHistory.releases as ReleaseEntry[]

/*
  Layout: list. The newest releases (version, date and the full change list)
  as ruled rows, and the rest folded behind one summary. Every version keeps
  its date and headings, and the changelog link stays. On a phone the notes
  fold as well. The entry text is English, straight from console/CHANGELOG.md;
  the section labels around it come from the six language catalogs.
*/
export function Releases() {
  const { t } = useI18n()
  const lazy = useLazyCopy()
  if (!lazy) return <section id="whats-new" className="scroll-mt-24 band-page rhythm-short" aria-busy="true" />
  const r = lazy.releases
  const recent = RELEASES.slice(0, OPEN)
  const older = RELEASES.slice(OPEN)
  const first = older[0]?.version ?? ''
  const last = older[older.length - 1]?.version ?? ''

  return (
    <section id="whats-new" className="scroll-mt-24 band-page rhythm-short" aria-labelledby="whats-new-title">
      <Container>
        <SectionHeading id="whats-new-title" eyebrow={r.eyebrow} title={r.title} sub={r.sub(recent.length, older.length)} />

        <div className="col-span-12 mt-10 grid gap-x-12 gap-y-8 lg:grid-cols-12">
          <Fold open title={r.recentFold(recent.length)}>
            <ol className="min-w-0 lg:col-span-7" data-releases>
              {recent.map((item) => (
                <li
                  key={item.version}
                  className="grid min-w-0 gap-x-6 gap-y-1 border-t border-line py-4 sm:grid-cols-[5.5rem_minmax(0,1fr)]"
                  data-release-version={item.version}
                >
                  <div className="min-w-0">
                    <span className="block t-mono leading-6 text-brand-text">v{item.version}</span>
                    <time className="block t-mono text-[11px] leading-[1.4] text-faint" dateTime={item.date}>
                      {item.date}
                    </time>
                  </div>
                  <div className="min-w-0">
                    {(() => {
                      const { inline, folded } = splitReleaseChanges(item.changes)
                      return (
                        <>
                          {inline.map((change) => (
                            <div key={change.heading} className="mt-4 min-w-0 first:mt-0">
                              <h3 className="break-words t-body-sm font-semibold text-fg">
                                <RichText text={change.heading} codeClassName="t-mono text-fg break-all" />
                              </h3>
                              {change.blocks.map((block, index) =>
                                block.kind === 'p' ? (
                                  <p key={index} className="mt-1 break-words t-body-sm leading-[1.45] text-muted [overflow-wrap:anywhere]">
                                    <RichText text={block.text} codeClassName="t-mono text-fg break-all" />
                                  </p>
                                ) : block.kind === 'ul' ? (
                                  <ul key={index} className="mt-1.5 grid list-disc gap-1 pl-4">
                                    {block.items.map((entry, itemIndex) => (
                                      <li key={itemIndex} className="break-words t-body-sm leading-[1.45] text-muted [overflow-wrap:anywhere]">
                                        <RichText text={entry} codeClassName="t-mono text-fg break-all" />
                                      </li>
                                    ))}
                                  </ul>
                                ) : (
                                  <pre
                                    key={index}
                                    className="scrollbar-thin mt-2 max-w-full overflow-x-auto rounded-[8px] bg-page px-3 py-2 t-mono whitespace-pre-wrap break-words text-muted ring-1 ring-inset ring-line"
                                  >
                                    <RichText text={block.text} codeClassName="t-mono text-fg break-all" />
                                  </pre>
                                ),
                              )}
                            </div>
                          ))}
                          {folded.length > 0 && (
                            <details className="mt-4 border-t border-line pt-3" data-release-more>
                              <summary className="cursor-pointer t-mono text-brand-text">
                                {r.moreChanges(folded.length)}
                              </summary>
                              <ul className="mt-2 grid grid-cols-1 gap-1.5">
                                {folded.map((change) => (
                                  <li
                                    key={change.heading}
                                    className="min-w-0 break-words t-body-sm leading-[1.4] text-muted [overflow-wrap:anywhere]"
                                  >
                                    <RichText text={change.heading} codeClassName="t-mono text-fg break-all" />
                                  </li>
                                ))}
                              </ul>
                            </details>
                          )}
                        </>
                      )
                    })()}
                  </div>
                </li>
              ))}
            </ol>
          </Fold>

          <div className="min-w-0 lg:col-span-5">
            <div className="border-t border-line pt-4">
              <p className="flex items-center gap-2 t-mono text-brand-text">
                <span aria-hidden className="size-1.5 rounded-full bg-brand" />
                {r.currentLabel}
              </p>
              <h3 className="mt-2 t-h3 text-fg">{r.guarantee.title}</h3>
              <ul className="mt-4 grid">
                {r.guarantee.items.map((g) => (
                  <li key={g.title} className="flex items-start gap-2.5 border-t border-line py-3">
                    <Check aria-hidden className="mt-1 size-3.5 shrink-0 text-proof" />
                    <div className="min-w-0">
                      <p className="t-body-sm text-fg">{g.title}</p>
                      <p className="mt-0.5 t-body-sm leading-[1.4] text-muted">{g.body}</p>
                    </div>
                  </li>
                ))}
              </ul>
              <p className="mt-2 t-body-sm leading-[1.4] text-faint">{r.guarantee.honest}</p>
            </div>
          </div>
        </div>

        <details className="col-span-12 mt-8 border-t border-line pt-4">
          <summary className="t-mono text-brand-text">{r.olderSummary(older.length, first, last)}</summary>
          <ul className="mt-3 grid gap-x-8 sm:grid-cols-2" data-older-releases>
            {older.map((item) => (
              <li key={item.version} className="grid min-w-0 grid-cols-[5.5rem_minmax(0,1fr)] gap-2 border-t border-line py-2">
                <span className="min-w-0 t-mono text-muted">
                  v{item.version}
                  <time className="block text-[11px] leading-[1.4] text-faint" dateTime={item.date}>
                    {item.date}
                  </time>
                </span>
                <span className="min-w-0 break-words t-body-sm leading-[1.4] text-soft [overflow-wrap:anywhere]">
                  {item.changes.map((change) => change.heading).join(' · ')}
                </span>
              </li>
            ))}
          </ul>
        </details>

        <p className="col-span-12 mt-4 t-mono text-faint">
          {t.ui.source} ·{' '}
          <a
            href={r.guarantee.source.href}
            target="_blank"
            rel="noreferrer"
            className="underline decoration-line-strong underline-offset-4 hover:text-brand-text"
          >
            {r.guarantee.source.label}
          </a>
        </p>
      </Container>
    </section>
  )
}
