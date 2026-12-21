import { Container } from '../components/Container'
import { SectionHeading } from '../components/SectionHeading'
import { REPO } from '../content'
import { useI18n } from '../i18n'
import { useLazyCopy } from '../i18n/useLazyCopy'
import troubleshooting from '../troubleshooting.generated.json'

const DATA = troubleshooting
const LINK = 'underline decoration-line-strong underline-offset-4 hover:text-brand-text'
const CHIP = 'rounded border border-line bg-panel px-1.5 py-0.5 font-mono text-[11px] leading-[1.4] text-soft'
const CARD = 'min-w-0 rounded-card border border-line-strong bg-page p-4 sm:p-5'

/*
  Layout: duo. "Connected but no tools" troubleshooting: the five causes from
  console/docs/self-setup.md (R426), each with one check and one fix, the
  lighter gateway profile with its real tools and connect URL, and what doctor
  can and cannot see. Cause ids, gateway tool names, tool counts, URL and docs
  path come from src/troubleshooting.generated.json, checked against the doc
  and console/agent-env-mcp-server/src/tools/env.ts.
*/
export function Troubleshooting() {
  const { t } = useI18n()
  const lazy = useLazyCopy()
  if (!lazy) return <section id="troubleshooting" className="scroll-mt-24 band-page rhythm-tall" aria-busy="true" />
  const c = lazy.troubleshooting
  const docsHref = `${REPO}/blob/main/${DATA.docs}`

  return (
    <section id="troubleshooting" className="scroll-mt-24 band-page rhythm-tall" aria-labelledby="troubleshooting-title" data-troubleshooting>
      <Container>
        <SectionHeading
          id="troubleshooting-title"
          eyebrow={c.eyebrow}
          title={c.title}
          sub={c.sub(DATA.gateway.toolCount)}
        />

        <div className="col-span-12 mt-10 grid min-w-0 gap-x-10 gap-y-8 border-t border-line pt-8 lg:grid-cols-12">
          <div className="min-w-0 lg:col-span-7" data-troubleshooting-causes>
            <h3 className="t-body font-semibold text-fg">{c.causesTitle}</h3>
            <p className="mt-1.5 max-w-[76ch] break-words t-body-sm leading-[1.45] text-muted">{c.causesIntro}</p>
            <ol className="mt-4 grid gap-3">
              {DATA.causes.map((fact, index) => {
                const cause = c.causes[index]!
                return (
                  <li key={fact.id} data-troubleshooting-cause={fact.id} className="min-w-0 rounded-card border border-line bg-page p-4 sm:p-5">
                    <div className="flex min-w-0 items-baseline gap-3">
                      <span className="font-mono text-[12px] text-brand-text">{String(index + 1).padStart(2, '0')}</span>
                      <h4 className="min-w-0 break-words t-body-sm font-semibold text-fg">{cause.title}</h4>
                    </div>
                    <dl className="mt-2.5 grid gap-1.5">
                      <div className="flex min-w-0 flex-wrap items-baseline gap-x-2 gap-y-0.5">
                        <dt className="shrink-0 t-mono text-[10px] uppercase tracking-[0.08em] text-faint">{c.checkLabel}</dt>
                        <dd className="min-w-0 flex-1 basis-64 break-words t-body-sm leading-[1.45] text-muted">{cause.check}</dd>
                      </div>
                      <div className="flex min-w-0 flex-wrap items-baseline gap-x-2 gap-y-0.5">
                        <dt className="shrink-0 t-mono text-[10px] uppercase tracking-[0.08em] text-brand-text">{c.fixLabel}</dt>
                        <dd className="min-w-0 flex-1 basis-64 break-words t-body-sm leading-[1.45] text-muted">{cause.fix}</dd>
                      </div>
                    </dl>
                  </li>
                )
              })}
            </ol>
          </div>

          <div className="min-w-0 grid content-start gap-4 lg:col-span-5" data-troubleshooting-side>
            <div className={CARD} data-troubleshooting-gateway>
              <h3 className="break-words t-body font-semibold text-fg">{c.gatewayTitle}</h3>
              <p className="mt-1.5 break-words t-body-sm leading-[1.45] text-muted">
                {c.gatewayBody(DATA.gateway.fullProfileTools, DATA.gateway.toolCount)}
              </p>
              <ul className="mt-3 flex min-w-0 flex-wrap gap-1.5" aria-label={c.gatewayToolsLabel}>
                {DATA.gateway.tools.map((tool) => (
                  <li key={tool} className="min-w-0">
                    <code data-troubleshooting-tool={tool} className={`${CHIP} inline-block max-w-full break-all text-brand-text`}>
                      {tool}
                    </code>
                  </li>
                ))}
              </ul>
              <p className="mt-3 break-words t-body-sm leading-[1.45] text-muted">{c.gatewayNote}</p>
              <p className="mt-3 t-mono text-[10px] uppercase tracking-[0.08em] text-faint">{c.profileUrlLabel}</p>
              <code
                data-troubleshooting-profile-url
                className="mt-1 inline-block max-w-full break-all rounded border border-line bg-panel px-1.5 py-0.5 font-mono text-[11px] leading-[1.5] text-soft"
              >
                {DATA.gateway.url}
              </code>
              <p className="mt-3 border-t border-line pt-3">
                <a href={docsHref} target="_blank" rel="noreferrer" data-troubleshooting-docs className={`${LINK} break-words t-body-sm`}>
                  {c.docsLink} · {DATA.docs}
                </a>
              </p>
            </div>

            <div className={CARD} data-troubleshooting-doctor>
              <h3 className="break-words t-body font-semibold text-fg">{c.doctorTitle}</h3>
              <p className="mt-2 break-words t-body-sm leading-[1.45] text-muted">
                <span className="t-mono text-[10px] uppercase tracking-[0.08em] text-brand-text">{c.doctorCanLabel}</span>{' '}
                {c.doctorCan}
              </p>
              <p className="mt-2 break-words t-body-sm leading-[1.45] text-muted">
                <span className="t-mono text-[10px] uppercase tracking-[0.08em] text-faint">{c.doctorCannotLabel}</span>{' '}
                {c.doctorCannot}
              </p>
            </div>
          </div>
        </div>

        <p className="col-span-12 mt-8 flex flex-wrap items-baseline gap-x-2 gap-y-1 border-t border-line pt-5 t-mono text-[12px] leading-[1.5] text-faint">
          <span>{t.ui.source}</span>
          <span aria-hidden>·</span>
          <a
            href={docsHref}
            target="_blank"
            rel="noreferrer"
            data-troubleshooting-source
            className={`${LINK} break-words`}
          >
            {DATA.docs}
          </a>
        </p>
      </Container>
    </section>
  )
}
