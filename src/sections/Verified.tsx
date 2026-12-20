import { Container } from '../components/Container'
import { SectionHeading } from '../components/SectionHeading'
import { useLazyCopy } from '../i18n/useLazyCopy'
import verifiedData from '../verified.generated.json'

type ConfigKind = { id: string; checked: number; passed: number }
type SkippedRow = { id: string; kind: string; reason: string; command: string }
type VerifiedData = {
  hosts: { checked: number; passed: number; kinds: ConfigKind[] }
  skippedRows: SkippedRow[]
  container: {
    image: string
    matchesLocal: boolean
    tools: number
    groups: number
    profiles: number
    prefixHashesMatched: number
  }
}

const DATA = verifiedData as VerifiedData

/*
  Layout: metrics + table. The section reads every number from
  src/verified.generated.json (built from the same install-matrix spec the
  matrix script reads). The host rows are shown by config kind, and the two
  skipped rows are kept separate so a pass count for hosts cannot be read as
  every install row running everywhere.
*/
export function Verified() {
  const lazy = useLazyCopy()
  if (!lazy) return <section id="verified" className="scroll-mt-24 band-panel rhythm-mid" aria-busy="true" />
  const v = lazy.verified
  const container = DATA.container

  return (
    <section id="verified" className="scroll-mt-24 band-panel rhythm-mid" aria-labelledby="verified-title" data-verified>
      <Container>
        <SectionHeading id="verified-title" eyebrow={v.eyebrow} title={v.title} sub={v.sub(DATA.hosts.checked, DATA.hosts.passed)} />

        <ul className="col-span-12 mt-10 grid gap-6 border-t border-line pt-6 sm:grid-cols-2 lg:grid-cols-4" data-verified-stats>
          <li>
            <p className="t-h2 text-brand-text">{DATA.hosts.checked}</p>
            <p className="mt-1.5 t-body-sm text-fg">{v.stats.hostsLabel}</p>
          </li>
          <li>
            <p className="t-h2 text-brand-text">{DATA.hosts.passed}</p>
            <p className="mt-1.5 t-body-sm text-fg">{v.stats.passedLabel}</p>
          </li>
          <li>
            <p className="t-h2 text-brand-text">{container.tools}</p>
            <p className="mt-1.5 t-body-sm text-fg">{v.stats.toolsLabel}</p>
          </li>
          <li>
            <p className="t-h2 text-brand-text">{container.groups}</p>
            <p className="mt-1.5 t-body-sm text-fg">{v.stats.groupsLabel}</p>
          </li>
        </ul>

        <div className="col-span-12 mt-10 grid min-w-0 gap-x-10 gap-y-8 border-t border-line pt-6 lg:grid-cols-12">
          <div className="min-w-0 lg:col-span-7">
            <h3 className="t-body font-semibold text-fg">{v.kindsHeading}</h3>
            <div className="mt-3 min-w-0 w-full overflow-x-auto" tabIndex={0} role="region" aria-label={v.kindsCaption}>
              <table className="w-full border-collapse text-left">
                <caption className="sr-only">{v.kindsCaption}</caption>
                <thead>
                  <tr className="t-mono text-faint">
                    <th scope="col" className="pb-1.5 pr-2 font-normal">
                      {v.kindColumn}
                    </th>
                    <th scope="col" className="pb-1.5 text-right font-normal">
                      {v.passedColumn}
                    </th>
                  </tr>
                </thead>
                <tbody>
                  {DATA.hosts.kinds.map((kind) => (
                    <tr key={kind.id} className="border-t border-line" data-verified-kind={kind.id}>
                      <th scope="row" className="py-2 pr-2 text-left font-normal t-body-sm text-fg">
                        {v.kindLabel(kind.id)}
                      </th>
                      <td className="py-2 text-right t-mono tabular-nums text-brand-text">{v.passedOf(kind.passed, kind.checked)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>

          <div className="min-w-0 lg:col-span-5" data-verified-container>
            <h3 className="t-body font-semibold text-fg">{v.containerHeading}</h3>
            <p className="mt-3 break-words t-body-sm leading-[1.5] text-soft" data-verified-container-match={String(container.matchesLocal)}>
              {v.containerMatches(container.matchesLocal, container.image, container.tools, container.groups)}
            </p>
            <p className="mt-2 break-words t-mono text-[13px] leading-[1.5] text-faint">
              {v.containerHashes(container.prefixHashesMatched, container.profiles)}
            </p>
            <p className="mt-3 break-words t-body-sm leading-[1.5] text-muted">{v.containerNote}</p>
          </div>
        </div>

        <div className="col-span-12 mt-10 border-t border-line pt-6" data-verified-skipped-list>
          <h3 className="t-body font-semibold text-fg">{v.skippedHeading}</h3>
          <p className="mt-2 max-w-[80ch] t-body-sm leading-[1.5] text-muted">{v.skippedIntro(DATA.skippedRows.length)}</p>
          <ul className="mt-4 grid gap-4 sm:grid-cols-2">
            {DATA.skippedRows.map((row) => {
              const item = v.skip[row.id as keyof typeof v.skip] ?? { label: row.id, reason: row.reason }
              return (
                <li key={row.id} className="min-w-0 rounded-[12px] bg-page p-5 ring-1 ring-inset ring-line" data-verified-skipped={row.id}>
                  <p className="font-mono text-[12px] leading-[1.4] tracking-[0.14em] uppercase text-brand-text">{item.label}</p>
                  <p className="mt-2 break-words t-body-sm leading-[1.5] text-muted">{item.reason}</p>
                  {row.command ? (
                    <p className="mt-3 break-words t-mono text-[12px] leading-[1.5] text-faint [overflow-wrap:anywhere]">
                      <code>{row.command}</code>
                    </p>
                  ) : null}
                </li>
              )
            })}
          </ul>
        </div>

        <p className="col-span-12 mt-8 break-words t-mono leading-[1.5] text-faint">
          {v.source} · console/scripts/install-matrix.mjs · console/scripts/install-matrix-spec.json · src/verified.generated.json
        </p>
      </Container>
    </section>
  )
}
