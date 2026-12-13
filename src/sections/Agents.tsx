import { Container } from '../components/Container'
import { Reveal } from '../components/Reveal'
import { SectionHeading } from '../components/SectionHeading'
import { AGENTS } from '../content'

/*
  The Agent Control Center: the tools an operator calls, the inbox a command
  walks through, the scopes it needs and the fleet the committed MCP run left.
*/
export function Agents() {
  return (
    <section id="agents" className="scroll-mt-24 band-panel rhythm-mid" aria-labelledby="agents-title">
      <Container>
        <div className="grid gap-12 lg:grid-cols-[1.05fr_0.95fr] lg:items-start lg:gap-6">
          <div className="min-w-0">
            <SectionHeading as="h2" align="left" eyebrow={AGENTS.eyebrow} title={AGENTS.title} sub={AGENTS.sub} />

            <div className="mt-8 flex flex-wrap gap-1.5">
              {AGENTS.scopes.map((s) => (
                <span key={s} className="rounded-[8px] bg-page px-2 py-1 t-mono text-muted ring-1 ring-inset ring-line">
                  {s}
                </span>
              ))}
            </div>

            <div className="mt-8 rounded-card bg-raised p-6">
              <p className="t-mono text-brand-text">a command, end to end</p>
              <ol className="mt-4 flex flex-wrap items-center gap-x-2 gap-y-2 t-mono text-muted">
                {AGENTS.flow.map((step, i) => (
                  <li key={step} className="flex items-center gap-2">
                    <span className="rounded-[7px] bg-page px-2 py-1 ring-1 ring-inset ring-line">{step}</span>
                    {i < AGENTS.flow.length - 1 && <span aria-hidden className="text-brand/60">→</span>}
                  </li>
                ))}
              </ol>
              <p className="mt-4 t-body-sm text-muted">
                agent_command_send writes it, the agent reads its inbox in its own session, acks it, then returns a result. A
                disable, a token rotation and a privileged command pass the consent gate first.
              </p>
            </div>

            <div className="mt-6 rounded-card bg-raised p-6">
              <p className="t-mono text-brand-text">the proof run</p>
              <p className="mt-2 t-body-sm text-muted">{AGENTS.proof.body}</p>
              <a
                href={AGENTS.proof.href}
                target="_blank"
                rel="noreferrer"
                className="mt-3 inline-block t-mono text-brand-text underline decoration-brand/40 underline-offset-4 hover:decoration-brand"
              >
                {AGENTS.proof.label}
              </a>
            </div>
          </div>

          <Reveal>
            <ul className="grid gap-6 sm:grid-cols-2">
              {AGENTS.tools.map((t) => (
                <li key={t.name} className="depth min-w-0 rounded-card-sm bg-raised p-6">
                  <p className="t-mono break-words text-amber">{t.name}</p>
                  <p className="mt-1.5 t-body-sm text-muted">{t.body}</p>
                </li>
              ))}
            </ul>
          </Reveal>
        </div>
      </Container>
    </section>
  )
}
