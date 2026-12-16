import { Check, Lock } from '../components/icons'

import { Container } from '../components/Container'
import { ConsentTrace } from '../components/diagrams/ConsentTrace'
import { SectionHeading } from '../components/SectionHeading'
import { useLazyCopy } from '../i18n/useLazyCopy'

/*
  Layout: split-reverse. The call walks from request to receipt above; the
  fleet and the command it receives on the left, the six rules that hold it on
  the right. Security and agent control share one subject: who may do what, and
  who can see it.
*/
const AGENT_SCOPES = ['agents:read', 'agents:write', 'agents:command']

export function Control() {
  const lazy = useLazyCopy()
  if (!lazy) return <section id="security" className="scroll-mt-24 band-page rhythm-tall" aria-busy="true" />
  const agents = lazy.agents
  const coordination = lazy.coordination
  const security = lazy.security
  const control = lazy.control
  return (
    <section id="security" className="scroll-mt-24 band-page rhythm-tall" aria-labelledby="control-title">
      <span id="agents" className="sr-only" />
      <Container>
        <SectionHeading id="control-title" eyebrow={control.heading.eyebrow} title={control.heading.title} sub={control.heading.sub} />

        <ConsentTrace className="col-span-12 mt-10" />

        <div className="col-span-12 mt-12 grid gap-x-12 gap-y-12 lg:grid-cols-12">
          <div className="min-w-0 lg:col-span-7">
            <h3 className="t-body font-semibold text-fg">{agents.title}</h3>
            <p className="mt-1 t-body-sm text-muted">{agents.sub}</p>

            <div className="mt-5 border-t border-line pt-4">
              <p className="font-mono text-[13px] leading-[1.4] tracking-[0.14em] uppercase text-faint">{control.commandFlowLabel}</p>
              <ol className="mt-2.5 flex flex-wrap items-center gap-x-2 gap-y-1.5 t-mono text-muted">
                {control.flow.map((step, i) => (
                  <li key={step} className="flex items-center gap-2">
                    <span className="rounded-[6px] bg-raised px-2 py-0.5 ring-1 ring-inset ring-line">{step}</span>
                    {i < control.flow.length - 1 && <span aria-hidden className="text-brand/60">→</span>}
                  </li>
                ))}
                <li className="ml-1 text-faint">{control.consentHint}</li>
              </ol>
            </div>

            <div className="mt-5 grid gap-x-6 gap-y-3 border-t border-line pt-4 sm:grid-cols-2">
              <div>
                <p className="font-mono text-[13px] leading-[1.4] tracking-[0.14em] uppercase text-faint">{control.scopesLabel}</p>
                <ul className="mt-2 flex flex-wrap gap-1">
                  {AGENT_SCOPES.map((s) => (
                    <li key={s} className="rounded-[7px] bg-raised px-1.5 py-0.5 t-mono text-muted ring-1 ring-inset ring-line">
                      {s}
                    </li>
                  ))}
                </ul>
              </div>
              <div>
                <p className="font-mono text-[13px] leading-[1.4] tracking-[0.14em] uppercase text-faint">{control.proofLabel}</p>
                <p className="mt-2 t-body-sm leading-[1.4] text-muted">{agents.proof.body}</p>
                <a
                  href={agents.proof.href}
                  target="_blank"
                  rel="noreferrer"
                  className="mt-1.5 inline-block t-mono text-brand-text underline decoration-brand/40 underline-offset-4 hover:decoration-brand"
                >
                  {agents.proof.label}
                </a>
              </div>
            </div>

            <details className="mt-5 border-t border-line pt-4">
              <summary className="t-mono text-brand-text">{control.toolsSummary(agents.tools.length)}</summary>
              <ul className="mt-3 grid gap-x-6 gap-y-0 sm:grid-cols-2">
                {agents.tools.map((tool) => (
                  <li key={tool.name} className="border-t border-line py-1.5">
                    <p className="t-mono text-muted">{tool.name}</p>
                    <p className="t-body-sm leading-[1.35] text-faint">{tool.body}</p>
                  </li>
                ))}
              </ul>
            </details>

            <div className="mt-8 border-t border-line pt-4">
              <h3 className="t-body font-semibold text-fg">{coordination.title}</h3>
              <p className="mt-1 t-body-sm text-muted">{coordination.sub}</p>
              <ul className="mt-3 grid gap-2">
                {coordination.cards.map((c) => (
                  <li key={c.title} className="flex items-start gap-2.5 t-body-sm leading-[1.45] text-soft">
                    <Check aria-hidden className="mt-1 size-3.5 shrink-0 text-proof" />
                    <span>
                      <span className="text-fg">{c.title}.</span> {c.body}
                    </span>
                  </li>
                ))}
              </ul>
            </div>
          </div>

          <div className="min-w-0 lg:col-span-5">
            <h3 className="t-body font-semibold text-fg">{control.rulesTitle}</h3>
            <p className="mt-1 t-body-sm text-muted">{security.sub}</p>

            <ul className="mt-5 grid">
              {security.items.map((item) => (
                <li key={item.title} className="flex gap-3 border-t border-line py-3">
                  <Lock aria-hidden className="mt-1 size-3.5 shrink-0 text-brand-text" />
                  <div>
                    <p className="t-body-sm font-semibold text-fg">{item.title}</p>
                    <p className="mt-0.5 t-body-sm leading-[1.4] text-muted">{item.body}</p>
                  </div>
                </li>
              ))}
            </ul>

            <div className="mt-5 border-t border-line pt-4">
              <p className="font-mono text-[13px] leading-[1.4] tracking-[0.14em] uppercase text-faint">{security.guard.title}</p>
              <ul className="mt-2 flex flex-wrap gap-1">
                {security.guard.items.map((g) => (
                  <li key={g} className="rounded-[7px] bg-raised px-1.5 py-0.5 t-mono text-muted ring-1 ring-inset ring-line">
                    {g}
                  </li>
                ))}
              </ul>
              <p className="mt-2.5 t-body-sm leading-[1.4] text-faint">{security.guard.note}</p>
            </div>

            <details className="mt-5 border-t border-line pt-4">
              <summary className="t-mono text-brand-text">{control.hardenedSummary}</summary>
              <ul className="mt-2 grid gap-2">
                {security.hardening.map((h) => (
                  <li key={h} className="t-body-sm leading-[1.4] text-muted">
                    {h}
                  </li>
                ))}
              </ul>
            </details>
          </div>
        </div>
      </Container>
    </section>
  )
}
