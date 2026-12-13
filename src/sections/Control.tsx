import { Check, Lock } from 'lucide-react'

import { Container } from '../components/Container'
import { ConsentTrace } from '../components/diagrams/ConsentTrace'
import { SectionHeading } from '../components/SectionHeading'
import { AGENTS, COORDINATION, SECURITY } from '../content'

/*
  Layout: split-reverse. The call walks from request to receipt above; the
  fleet and the command it receives on the left, the six rules that hold it on
  the right. Security and agent control share one subject: who may do what, and
  who can see it.
*/
const HEAD = {
  eyebrow: 'Control',
  title: 'Keys and paths stay inside. Agents stay in view',
  sub: 'Six rules around secrets, paths and consent, and one desk for the fleet.',
}

export function Control() {
  return (
    <section id="security" className="scroll-mt-24 band-page rhythm-tall" aria-labelledby="control-title">
      <span id="agents" className="sr-only" />
      <Container>
        <SectionHeading id="control-title" eyebrow={HEAD.eyebrow} title={HEAD.title} sub={HEAD.sub} />

        <ConsentTrace className="col-span-12 mt-10" />

        <div className="col-span-12 mt-12 grid gap-x-12 gap-y-12 lg:grid-cols-12">
          <div className="min-w-0 lg:col-span-7">
            <h3 className="t-body font-semibold text-fg">{AGENTS.title}</h3>
            <p className="mt-1 t-body-sm text-muted">{AGENTS.sub}</p>

            <div className="mt-5 border-t border-line pt-4">
              <p className="font-mono text-[13px] leading-[1.4] tracking-[0.14em] uppercase text-faint">a command, end to end</p>
              <ol className="mt-2.5 flex flex-wrap items-center gap-x-2 gap-y-1.5 t-mono text-muted">
                {AGENTS.flow.map((step, i) => (
                  <li key={step} className="flex items-center gap-2">
                    <span className="rounded-[6px] bg-raised px-2 py-0.5 ring-1 ring-inset ring-line">{step}</span>
                    {i < AGENTS.flow.length - 1 && <span aria-hidden className="text-brand/60">→</span>}
                  </li>
                ))}
                <li className="ml-1 text-faint">consent gate first for a disable or a rotation</li>
              </ol>
            </div>

            <div className="mt-5 grid gap-x-6 gap-y-3 border-t border-line pt-4 sm:grid-cols-2">
              <div>
                <p className="font-mono text-[13px] leading-[1.4] tracking-[0.14em] uppercase text-faint">the scopes it needs</p>
                <ul className="mt-2 flex flex-wrap gap-1">
                  {AGENTS.scopes.map((s) => (
                    <li key={s} className="rounded-[7px] bg-raised px-1.5 py-0.5 t-mono text-muted ring-1 ring-inset ring-line">
                      {s}
                    </li>
                  ))}
                </ul>
              </div>
              <div>
                <p className="font-mono text-[13px] leading-[1.4] tracking-[0.14em] uppercase text-faint">the proof run</p>
                <p className="mt-2 t-body-sm leading-[1.4] text-muted">{AGENTS.proof.body}</p>
                <a
                  href={AGENTS.proof.href}
                  target="_blank"
                  rel="noreferrer"
                  className="mt-1.5 inline-block t-mono text-brand-text underline decoration-brand/40 underline-offset-4 hover:decoration-brand"
                >
                  {AGENTS.proof.label}
                </a>
              </div>
            </div>

            <details className="mt-5 border-t border-line pt-4">
              <summary className="t-mono text-brand-text">The {AGENTS.tools.length} agent tools, by name</summary>
              <ul className="mt-3 grid gap-x-6 gap-y-0 sm:grid-cols-2">
                {AGENTS.tools.map((t) => (
                  <li key={t.name} className="border-t border-line py-1.5">
                    <p className="t-mono text-muted">{t.name}</p>
                    <p className="t-body-sm leading-[1.35] text-faint">{t.body}</p>
                  </li>
                ))}
              </ul>
            </details>

            <div className="mt-8 border-t border-line pt-4">
              <h3 className="t-body font-semibold text-fg">{COORDINATION.title}</h3>
              <p className="mt-1 t-body-sm text-muted">{COORDINATION.sub}</p>
              <ul className="mt-3 grid gap-2">
                {COORDINATION.cards.map((c) => (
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
            <h3 className="t-body font-semibold text-fg">Six rules, each with a test</h3>
            <p className="mt-1 t-body-sm text-muted">{SECURITY.sub}</p>

            <ul className="mt-5 grid">
              {SECURITY.items.map((item) => (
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
              <p className="font-mono text-[13px] leading-[1.4] tracking-[0.14em] uppercase text-faint">{SECURITY.guard.title}</p>
              <ul className="mt-2 flex flex-wrap gap-1">
                {SECURITY.guard.items.map((g) => (
                  <li key={g} className="rounded-[7px] bg-raised px-1.5 py-0.5 t-mono text-muted ring-1 ring-inset ring-line">
                    {g}
                  </li>
                ))}
              </ul>
              <p className="mt-2.5 t-body-sm leading-[1.4] text-faint">{SECURITY.guard.note}</p>
            </div>

            <details className="mt-5 border-t border-line pt-4">
              <summary className="t-mono text-brand-text">Hardened, with a test for each fix</summary>
              <ul className="mt-2 grid gap-2">
                {SECURITY.hardening.map((h) => (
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
