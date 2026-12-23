import { Container } from '../components/Container'
import { CopyButton } from '../components/CopyButton'
import { SectionHeading } from '../components/SectionHeading'
import {
  CODE_INTELLIGENCE_COMMANDS,
  CODE_INTELLIGENCE_DOC,
  CODE_INTELLIGENCE_GROUP,
  CODE_INTELLIGENCE_IMPACT_OUTPUT,
  CODE_INTELLIGENCE_PROFILES,
  CODE_INTELLIGENCE_PROOF,
  CODE_INTELLIGENCE_SYMBOL_OUTPUT,
  CODE_INTELLIGENCE_TOOLS,
} from '../code-intelligence-data'
import { REPO } from '../content'
import { useLazyCopy } from '../i18n/useLazyCopy'

const LINK = 'underline decoration-line-strong underline-offset-4 hover:text-brand-text'
const CARD = 'min-w-0 rounded-card border border-line-strong bg-page p-4 sm:p-5'
const CHIP = 'rounded border border-line bg-panel px-1.5 py-0.5 font-mono text-[11px] leading-[1.4] text-soft'

/*
  Layout: duo. Two real code-intelligence examples on the left, limits,
  read-only facts and sources on the right. Output blocks are shortened
  excerpts of the real stdio MCP responses in src/code-intelligence-data.ts.
*/
export function CodeIntelligence() {
  const lazy = useLazyCopy()
  if (!lazy) return <section id="code-intelligence" className="scroll-mt-24 band-panel rhythm-tall" aria-busy="true" />
  const c = lazy.codeIntelligence
  const examples = [
    {
      tool: CODE_INTELLIGENCE_TOOLS[0],
      ask: c.symbolAsk,
      command: CODE_INTELLIGENCE_COMMANDS.symbol_trace,
      output: CODE_INTELLIGENCE_SYMBOL_OUTPUT,
      summary: c.symbolSummary,
    },
    {
      tool: CODE_INTELLIGENCE_TOOLS[1],
      ask: c.impactAsk,
      command: CODE_INTELLIGENCE_COMMANDS.code_impact,
      output: CODE_INTELLIGENCE_IMPACT_OUTPUT,
      summary: c.impactSummary,
    },
  ]
  const docHref = `${REPO}/blob/main/${CODE_INTELLIGENCE_DOC}`
  const proofHref = `${REPO}/blob/main/${CODE_INTELLIGENCE_PROOF}`

  return (
    <section
      id="code-intelligence"
      className="scroll-mt-24 band-panel rhythm-tall"
      aria-labelledby="code-intelligence-title"
      data-code-intelligence
    >
      <Container>
        <SectionHeading
          id="code-intelligence-title"
          eyebrow={c.eyebrow}
          title={c.title}
          sub={c.sub}
        />

        <div className="col-span-12 mt-10 grid min-w-0 gap-x-10 gap-y-8 border-t border-line pt-8 lg:grid-cols-12">
          <div className="min-w-0 grid content-start gap-4 lg:col-span-7" data-code-intelligence-examples>
            <p className="break-words rounded-[10px] border border-line bg-page px-3 py-2 t-mono text-[12px] leading-[1.5] text-faint" data-code-intelligence-note>
              {c.realNote}
            </p>

            {examples.map((example) => (
              <div key={example.tool} className={CARD} data-code-intelligence-example={example.tool}>
                <div className="flex min-w-0 flex-wrap items-baseline justify-between gap-x-3 gap-y-1">
                  <h3 className="min-w-0 break-words font-mono text-[14px] font-semibold text-fg">{example.tool}</h3>
                  <span className="shrink-0 rounded border border-proof/40 bg-panel px-1.5 py-0.5 t-mono text-[11px] leading-[1.4] text-proof">
                    {c.realBadge}
                  </span>
                </div>
                <p className="mt-1.5 max-w-[78ch] break-words t-body-sm leading-[1.45] text-muted">{example.ask}</p>

                <div className="mt-3 min-w-0" data-code-intelligence-input={example.tool}>
                  <p className="t-mono text-[12px] uppercase tracking-[0.08em] text-faint">{c.inputLabel}</p>
                  <pre className="scrollbar-thin mt-1.5 max-w-full overflow-x-auto rounded-[10px] bg-page px-3 py-2 t-mono text-[12.5px] leading-[1.65] whitespace-pre-wrap break-words text-amber ring-1 ring-inset ring-line">
                    {example.command}
                  </pre>
                </div>

                <div className="mt-3 min-w-0">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <p className="min-w-0 break-all t-mono text-[12px] leading-[1.45] text-faint">
                      {c.excerptLabel} · {example.tool}
                    </p>
                    <CopyButton
                      key={example.tool}
                      text={example.output}
                      ariaLabel={c.copyAria(example.tool)}
                      className="shrink-0"
                    />
                  </div>
                  <pre
                    tabIndex={0}
                    role="region"
                    aria-label={c.outputAria(example.tool)}
                    data-code-intelligence-output={example.tool}
                    className="scrollbar-thin mt-2 max-w-full overflow-x-auto rounded-[10px] bg-page px-3 py-3 t-mono text-[12.5px] leading-[1.65] whitespace-pre-wrap break-words text-soft ring-1 ring-inset ring-line"
                  >
                    {example.output}
                  </pre>
                </div>

                <p className="mt-3 break-words t-body-sm leading-[1.45] text-soft" data-code-intelligence-summary={example.tool}>
                  {example.summary}
                </p>
              </div>
            ))}
          </div>

          <div className="min-w-0 grid content-start gap-4 lg:col-span-5" data-code-intelligence-side>
            <div className={CARD} data-code-intelligence-readonly>
              <h3 className="break-words t-body font-semibold text-fg">{c.readOnlyTitle}</h3>
              <p className="mt-1.5 break-words t-body-sm leading-[1.45] text-muted">{c.readOnlyBody}</p>
              <dl className="mt-3 grid min-w-0 gap-2.5 border-t border-line pt-3">
                <div className="min-w-0">
                  <dt className="t-mono text-[10px] uppercase tracking-[0.08em] text-faint">{c.groupLabel}</dt>
                  <dd className="mt-1 flex min-w-0 flex-wrap gap-1.5">
                    <span className={CHIP}>{CODE_INTELLIGENCE_GROUP}</span>
                  </dd>
                </div>
                <div className="min-w-0">
                  <dt className="t-mono text-[10px] uppercase tracking-[0.08em] text-faint">{c.profilesLabel}</dt>
                  <dd className="mt-1 flex min-w-0 flex-wrap gap-1.5" data-code-intelligence-profiles>
                    {CODE_INTELLIGENCE_PROFILES.map((profile) => (
                      <span key={profile} className={CHIP}>
                        {profile}
                      </span>
                    ))}
                  </dd>
                </div>
              </dl>
            </div>

            <div className={CARD} data-code-intelligence-limits>
              <h3 className="break-words t-body font-semibold text-fg">{c.limitsTitle}</h3>
              <ul className="mt-3 grid gap-2.5">
                {c.limits.map((line, index) => (
                  <li key={line} className="grid min-w-0 grid-cols-[1.8rem_minmax(0,1fr)] gap-2 t-body-sm leading-[1.45] text-soft">
                    <span aria-hidden className="font-mono text-[12px] text-brand-text">
                      {String(index + 1).padStart(2, '0')}
                    </span>
                    <span className="min-w-0 break-words">{line}</span>
                  </li>
                ))}
              </ul>
            </div>

            <div className={CARD} data-code-intelligence-sources>
              <h3 className="break-words t-body font-semibold text-fg">{c.sourceLabel}</h3>
              <p className="mt-2 flex min-w-0 flex-wrap items-baseline gap-x-2 gap-y-1 t-mono text-[11px] leading-[1.5] text-faint">
                <a href={docHref} target="_blank" rel="noreferrer" className={`${LINK} break-all`}>
                  {CODE_INTELLIGENCE_DOC}
                </a>
                <span aria-hidden>·</span>
                <a href={proofHref} target="_blank" rel="noreferrer" className={`${LINK} break-all`}>
                  {CODE_INTELLIGENCE_PROOF}
                </a>
              </p>
            </div>
          </div>
        </div>
      </Container>
    </section>
  )
}
