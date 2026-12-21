import { Container } from '../components/Container'
import { SectionHeading } from '../components/SectionHeading'
import { REPO } from '../content'
import { useI18n } from '../i18n'
import { useLazyCopy } from '../i18n/useLazyCopy'
import features from '../features.generated.json'

const DATA = features.approvalEvents
const LINK = 'underline decoration-line-strong underline-offset-4 hover:text-brand-text'

/*
  Layout: list. R402/R406 approval events. The server emits
  approval.requested when an out-of-band approval is raised and
  approval.decided when an operator approves or rejects it. Event names,
  fields, statuses, filters, delivery methods and omitted fields come from
  src/features.generated.json, checked against console/docs/events.md.
*/
export function ApprovalEvents() {
  const { t } = useI18n()
  const lazy = useLazyCopy()
  if (!lazy) return <section id="approval-events" className="scroll-mt-24 band-panel rhythm-mid" aria-busy="true" />
  const c = lazy.approvalEvents
  const typeNames = DATA.types.map((item) => item.name)
  const filterArgs = `{ ${DATA.filters.join(', ')} }`

  return (
    <section id="approval-events" className="scroll-mt-24 band-panel rhythm-mid" aria-labelledby="approval-events-title" data-approval-events>
      <Container>
        <SectionHeading
          id="approval-events-title"
          eyebrow={c.eyebrow}
          title={c.title}
          sub={c.sub(DATA.totalEventTypes, DATA.types.length)}
        />

        <ul className="col-span-12 mt-8 grid gap-4 border-t border-line pt-6 sm:grid-cols-2 lg:grid-cols-4" data-approval-events-stats>
          <li className="min-w-0">
            <p className="t-h2 text-brand-text">{DATA.totalEventTypes}</p>
            <p className="mt-1 t-body-sm leading-[1.35] text-fg">{c.stats.totalLabel}</p>
          </li>
          <li className="min-w-0">
            <p className="t-h2 text-brand-text">{DATA.types.length}</p>
            <p className="mt-1 t-body-sm leading-[1.35] text-fg">{c.stats.approvalsLabel}</p>
          </li>
          <li className="min-w-0">
            <p className="t-h2 text-brand-text">{DATA.deliveryModes.length}</p>
            <p className="mt-1 t-body-sm leading-[1.35] text-fg">{c.stats.modesLabel}</p>
          </li>
          <li className="min-w-0">
            <p className="t-h2 text-fg">0</p>
            <p className="mt-1 t-body-sm leading-[1.35] text-muted">{c.stats.webhookLabel}</p>
          </li>
        </ul>

        <div className="col-span-12 mt-10 grid min-w-0 gap-x-10 gap-y-8 border-t border-line pt-8 lg:grid-cols-12">
          <div className="min-w-0 lg:col-span-7" data-approval-events-watch>
            <h3 className="t-body font-semibold text-fg">{c.timelineTitle}</h3>
            <p className="mt-1.5 max-w-[80ch] t-body-sm leading-[1.45] text-muted">{c.timelineNote}</p>

            <ol className="mt-4 grid gap-4">
              {DATA.types.map((event, index) => {
                const key = event.name === 'approval.requested' ? 'requested' : 'decided'
                const copy = c.types[key]
                return (
                  <li
                    key={event.name}
                    data-approval-event={event.name}
                    className="min-w-0 rounded-card border border-line-strong bg-page p-5 sm:p-6"
                  >
                    <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2">
                      <div className="flex min-w-0 items-center gap-3">
                        <span className="font-mono text-[12px] text-brand-text">{String(index + 1).padStart(2, '0')}</span>
                        <code className="break-all font-mono text-[15px] text-fg">{event.name}</code>
                      </div>
                      <div className="flex flex-wrap items-center gap-1.5">
                        {event.statuses.map((status) => (
                          <span
                            key={status}
                            data-approval-status={status}
                            className="rounded-full border border-line-strong bg-raised px-2 py-0.5 font-mono text-[10px] uppercase tracking-[0.08em] text-brand-text"
                          >
                            {status}
                          </span>
                        ))}
                      </div>
                    </div>

                    <p className="mt-2.5 max-w-[76ch] break-words t-body-sm leading-[1.5] text-muted">
                      <span className="text-faint">{c.sourceLabel}: </span>
                      {copy.trigger}
                    </p>

                    <div className="mt-4 border-t border-line pt-3">
                      <p className="t-mono text-[11px] uppercase tracking-[0.08em] text-faint">{c.fieldsLabel}</p>
                      <ul className="mt-2 flex min-w-0 flex-wrap gap-1.5">
                        {event.fields.map((field) => (
                          <li
                            key={field.name}
                            data-approval-field={field.name}
                            className="inline-flex max-w-full flex-wrap items-baseline gap-1.5 rounded-[7px] bg-panel px-2 py-1 font-mono text-[12px] leading-[1.4] text-soft ring-1 ring-inset ring-line"
                          >
                            <span className="break-all text-fg">{field.name}</span>
                            {'value' in field && field.value ? (
                              <span className="break-all text-brand-text">{field.value}</span>
                            ) : null}
                            {'note' in field && field.note ? (
                              <span className="break-all text-faint">{field.note}</span>
                            ) : null}
                          </li>
                        ))}
                      </ul>
                    </div>
                  </li>
                )
              })}
            </ol>
          </div>

          <div className="min-w-0 lg:col-span-5">
            <div className="min-w-0 rounded-card border border-line bg-page p-5 sm:p-6" data-approval-events-delivery>
              <h3 className="break-words t-body font-semibold text-fg">{c.deliveryTitle}</h3>
              <p className="mt-1.5 break-words t-body-sm leading-[1.45] text-muted">{c.deliveryIntro}</p>
              <ul className="mt-3 grid border-t border-line">
                {DATA.deliveryModes.map((mode) => {
                  const copy = c.deliveries[mode as keyof typeof c.deliveries]
                  const method = DATA.methods[mode as keyof typeof DATA.methods]
                  return (
                    <li key={mode} data-approval-delivery={mode} className="min-w-0 border-b border-line py-3">
                      <div className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-1">
                        <h4 className="t-body-sm font-semibold text-fg">{copy.title}</h4>
                        <code className="font-mono text-[11px] break-all text-brand-text">{method}</code>
                      </div>
                      <p className="mt-1 break-words t-body-sm leading-[1.45] text-muted">{copy.body}</p>
                    </li>
                  )
                })}
              </ul>
              <p className="mt-3 break-words t-mono text-[11px] leading-[1.5] text-faint">{c.webhookNote(DATA.webhookEnv)}</p>
            </div>

            <div className="mt-5 min-w-0 rounded-card border border-line bg-page p-5 sm:p-6" data-approval-events-filters>
              <h3 className="break-words t-body font-semibold text-fg">{c.filtersTitle}</h3>
              <p className="mt-1.5 break-words t-body-sm leading-[1.45] text-muted">{c.filtersBody}</p>
              <div className="mt-3 flex min-w-0 flex-wrap items-center gap-2">
                <span className="t-mono text-[11px] text-faint">{c.filtersLabel}</span>
                <code className="max-w-full break-all rounded border border-line bg-panel px-2 py-1 font-mono text-[12px] text-brand-text">
                  {filterArgs}
                </code>
                {DATA.filters.map((filter) => (
                  <code
                    key={filter}
                    data-approval-filter={filter}
                    className="rounded border border-line bg-raised px-1.5 py-0.5 font-mono text-[11px] text-soft"
                  >
                    {filter}
                  </code>
                ))}
              </div>
              <p className="mt-3 break-words t-mono text-[11px] leading-[1.5] text-faint">
                {typeNames.join(' · ')}
              </p>
            </div>

            <div className="mt-5 min-w-0 rounded-card border border-line bg-page p-5 sm:p-6" data-approval-events-privacy>
              <h3 className="break-words t-body font-semibold text-fg">{c.privacyTitle}</h3>
              <p className="mt-1.5 break-words t-body-sm leading-[1.45] text-muted">{c.privacyBody}</p>
              <p className="mt-4 t-mono text-[11px] uppercase tracking-[0.08em] text-faint">{c.omittedLabel}</p>
              <ul className="mt-2 flex min-w-0 flex-wrap gap-1.5">
                {DATA.privacy.omitted.map((item) => (
                  <li
                    key={item}
                    data-approval-omitted={item}
                    className="rounded-[6px] border border-line bg-panel px-1.5 py-0.5 font-mono text-[11px] leading-[1.4] text-soft"
                  >
                    {item}
                  </li>
                ))}
              </ul>
              <p className="mt-3 break-words t-body-sm leading-[1.45] text-faint">{c.visibilityNote}</p>
            </div>
          </div>
        </div>

        <p className="col-span-12 mt-8 flex flex-wrap items-baseline gap-x-2 gap-y-1 border-t border-line pt-5 t-mono text-[12px] leading-[1.5] text-faint">
          <span>{t.ui.source}</span>
          <span aria-hidden>·</span>
          <a href={`${REPO}/blob/main/${DATA.sources.events}`} target="_blank" rel="noreferrer" className={`${LINK} break-words`}>
            {DATA.sources.events}
          </a>
        </p>
      </Container>
    </section>
  )
}
