import { useId, useState } from 'react'

import { Container } from '../components/Container'
import { SectionHeading } from '../components/SectionHeading'
import {
  DEMO_DEFAULT_TOOL,
  DEMO_TOOLS,
  evaluateDescriptionGate,
  findDemoTool,
  runDemoDryRun,
  withDemoApproval,
  type ValidationError,
} from '../demo-data'
import type { LazyCopy } from '../i18n/copy/lazy-en'
import { useI18n } from '../i18n'
import { useLazyCopy } from '../i18n/useLazyCopy'
import { cx } from '../lib/cx'

const LINK = 'underline decoration-line-strong underline-offset-4 hover:text-brand-text'
const FIELD =
  'w-full rounded-control border border-line-strong bg-page text-fg focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-text'
const CARD = 'min-w-0 rounded-card border border-line-strong bg-page p-5 sm:p-6'

function argumentError(error: ValidationError, copy: LazyCopy['demo']): string {
  const field = error.field ?? ''
  const limit = error.limit ?? 0
  switch (error.code) {
    case 'json':
      return copy.errors.json
    case 'object':
      return copy.errors.object
    case 'required':
      return copy.errors.required(field)
    case 'type':
      return copy.errors.type(field, error.expected ?? '')
    case 'minLength':
      return copy.errors.minLength(field, limit)
    case 'maxLength':
      return copy.errors.maxLength(field, limit)
    case 'minimum':
      return copy.errors.minimum(field, limit)
    case 'maximum':
      return copy.errors.maximum(field, limit)
    case 'pattern':
      return copy.errors.pattern(field)
    case 'enum':
      return copy.errors.enum(field, (error.values ?? []).join(' | '))
    case 'unknown':
      return copy.errors.unknown(field)
  }
}

/*
  Layout: split. Public dry-run and description-gate demo (R584), extended in
  R585 with a field-level metadata diff preview (field name, before, after).
  Everything is computed in the browser from src/demo-data.ts: no network
  request, no account, no cost and no side effects. The gate blocks a changed
  definition diff until the visitor simulates an operator approval, and the
  metadata scan is advisory like on the server (R581/R582).
*/
export function Demo() {
  const { t } = useI18n()
  const lazy = useLazyCopy()
  const toolId = useId()
  const argsId = useId()
  const gateTitleId = useId()
  const resultTitleId = useId()
  const [toolName, setToolName] = useState(DEMO_DEFAULT_TOOL)
  const [argsText, setArgsText] = useState(() => JSON.stringify(findDemoTool(DEMO_DEFAULT_TOOL)?.sample ?? {}, null, 2))
  const [ranArgs, setRanArgs] = useState<string | null>(null)
  const [approved, setApproved] = useState<string[]>([])

  if (!lazy) return <section id="demo" className="scroll-mt-24 band-page rhythm-tall" aria-busy="true" />
  const c = lazy.demo
  const tool = findDemoTool(toolName) ?? DEMO_TOOLS[0]!
  const gate = evaluateDescriptionGate(tool.name, approved)
  const result = ranArgs === null ? null : runDemoDryRun(tool.name, ranArgs, approved)
  const schema = tool.candidate.inputSchema

  const selectTool = (name: string) => {
    const next = findDemoTool(name) ?? DEMO_TOOLS[0]!
    setToolName(next.name)
    setArgsText(JSON.stringify(next.sample, null, 2))
    setRanArgs(null)
  }

  const resetArgs = () => {
    setArgsText(JSON.stringify(tool.sample, null, 2))
    setRanArgs(null)
  }

  const approveChange = () => {
    setApproved((previous) => withDemoApproval(previous, tool.name))
  }

  return (
    <section id="demo" className="scroll-mt-24 band-page rhythm-tall" aria-labelledby="demo-title" data-demo>
      <Container>
        <SectionHeading id="demo-title" eyebrow={c.eyebrow} title={c.title} sub={c.sub} />

        <ul className="col-span-12 mt-6 flex min-w-0 flex-wrap gap-x-5 gap-y-2 border-t border-line pt-5 t-body-sm text-muted" data-demo-privacy>
          <li className="min-w-0 break-words">{c.noNetwork}</li>
          <li className="min-w-0 break-words">{c.noAccount}</li>
          <li className="min-w-0 break-words">{c.noCost}</li>
        </ul>

        <div className="col-span-12 mt-8 grid min-w-0 gap-x-10 gap-y-8 lg:grid-cols-12">
          <div className="min-w-0 lg:col-span-6" data-demo-controls>
            <div className={CARD}>
              <label htmlFor={toolId} className="t-body font-semibold text-fg">
                {c.toolLabel}
              </label>
              <select
                id={toolId}
                data-demo-tool
                value={tool.name}
                onChange={(event) => selectTool(event.target.value)}
                className={cx(FIELD, 'mt-2 px-3 py-2.5 t-mono text-[13px]')}
              >
                {DEMO_TOOLS.map((item) => (
                  <option key={item.name} value={item.name}>
                    {item.name}
                  </option>
                ))}
              </select>

              <div className="mt-4 flex min-w-0 flex-wrap items-center gap-2">
                <span className="rounded-full border border-line-strong bg-raised px-2 py-0.5 font-mono text-[10px] uppercase tracking-[0.08em] text-brand-text">
                  {tool.readOnly ? c.readOnly : c.writes}
                </span>
                <code className="break-all font-mono text-[11px] text-faint">{tool.group}</code>
              </div>

              <p className="mt-3 max-w-[76ch] break-words t-body-sm leading-[1.45] text-muted">
                <span className="text-faint">{c.descriptionLabel}: </span>
                <code className="break-words font-mono text-[12px] text-soft">{tool.candidate.description}</code>
              </p>

              <div className="mt-5 border-t border-line pt-4">
                <h3 className="t-mono text-[11px] uppercase tracking-[0.08em] text-faint">{c.fieldsLabel}</h3>
                <ul className="mt-2 grid gap-2">
                  {Object.entries(schema.properties).map(([name, property]) => {
                    const required = schema.required.includes(name)
                    return (
                      <li key={name} data-demo-field={name} className="min-w-0 rounded-[7px] bg-panel px-2.5 py-2 ring-1 ring-inset ring-line">
                        <div className="flex min-w-0 flex-wrap items-baseline gap-x-2 gap-y-1">
                          <code className="break-all font-mono text-[12px] text-fg">{name}</code>
                          <span className="font-mono text-[10px] uppercase tracking-[0.08em] text-brand-text">{property.type}</span>
                          {required ? <span className="font-mono text-[10px] uppercase tracking-[0.08em] text-warn">{c.requiredLabel}</span> : null}
                        </div>
                        <p className="mt-1 break-words font-mono text-[11px] leading-[1.4] text-faint">{property.description}</p>
                      </li>
                    )
                  })}
                </ul>
              </div>

              <div className="mt-5 border-t border-line pt-4">
                <label htmlFor={argsId} className="t-body font-semibold text-fg">
                  {c.argsLabel}
                </label>
                <p className="mt-1 t-body-sm leading-[1.45] text-muted">{c.argsHint}</p>
                <textarea
                  id={argsId}
                  data-demo-args
                  value={argsText}
                  onChange={(event) => {
                    setArgsText(event.target.value)
                    setRanArgs(null)
                  }}
                  rows={9}
                  spellCheck={false}
                  className={cx(FIELD, 'mt-2 min-h-[180px] resize-y px-3 py-2.5 font-mono text-[12px] leading-[1.5]')}
                />
                <div className="mt-3 flex min-w-0 flex-wrap gap-2">
                  <button
                    type="button"
                    data-demo-run
                    onClick={() => setRanArgs(argsText)}
                    className="inline-flex items-center justify-center rounded-control bg-brand px-4 py-2.5 t-body-sm font-semibold text-on-brand hover:bg-brand/90 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-text"
                  >
                    {c.run}
                  </button>
                  <button
                    type="button"
                    data-demo-reset
                    onClick={resetArgs}
                    className="inline-flex items-center justify-center rounded-control border border-line-strong bg-page px-4 py-2.5 t-body-sm font-semibold text-fg hover:bg-raised focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-text"
                  >
                    {c.reset}
                  </button>
                </div>
              </div>
            </div>
          </div>

          <div className="min-w-0 lg:col-span-6">
            <div className={CARD} data-demo-gate data-demo-gate-status={gate?.status ?? 'unknown'}>
              <div className="flex min-w-0 flex-wrap items-start justify-between gap-x-4 gap-y-2">
                <h3 id={gateTitleId} className="min-w-0 break-words t-body font-semibold text-fg">
                  {c.gateTitle}
                </h3>
                <span
                  data-demo-gate-badge
                  className={cx(
                    'shrink-0 rounded-full border px-2.5 py-0.5 font-mono text-[10px] uppercase tracking-[0.08em]',
                    gate?.status === 'allowed'
                      ? 'border-brand/60 bg-brand/10 text-brand-text'
                      : 'border-warn/60 bg-warn/10 text-warn',
                  )}
                >
                  {gate?.status === 'allowed' ? c.gateAllowed : c.gateBlocked}
                </span>
              </div>
              <p className="mt-1.5 max-w-[78ch] break-words t-body-sm leading-[1.45] text-muted">{c.gateIntro}</p>

              {gate ? (
                <div className="mt-4 border-t border-line pt-3" data-demo-diff>
                  <div className="flex min-w-0 flex-wrap items-baseline justify-between gap-x-3 gap-y-1">
                    <p className="t-mono text-[11px] uppercase tracking-[0.08em] text-faint">{c.diffTitle}</p>
                    {gate.diff.length > 0 ? (
                      <p className="t-mono text-[11px] text-soft" data-demo-diff-count>
                        {c.changedFields(gate.diff.length)}
                      </p>
                    ) : null}
                  </div>
                  {gate.diff.length === 0 ? (
                    <p className="mt-2 break-words t-body-sm leading-[1.45] text-soft" data-demo-diff-empty>
                      {c.diffNoChange}
                    </p>
                  ) : (
                    <ul className="mt-2 grid min-w-0 gap-2" data-demo-changed-fields>
                      {gate.diff.map((entry) => (
                        <li
                          key={entry.field}
                          data-demo-changed-field={entry.field}
                          data-demo-diff-field={entry.field}
                          className="min-w-0 rounded-[7px] bg-panel p-2.5 ring-1 ring-inset ring-line"
                        >
                          <div className="flex min-w-0 flex-wrap items-baseline justify-between gap-x-2 gap-y-1">
                            <code className="break-all font-mono text-[12px] text-fg">{entry.field}</code>
                            <span aria-hidden className="font-mono text-[10px] text-faint">
                              - / +
                            </span>
                          </div>
                          <dl className="mt-2 grid min-w-0 grid-cols-1 gap-2 min-[520px]:grid-cols-2">
                            <div className="min-w-0">
                              <dt className="font-mono text-[10px] uppercase tracking-[0.08em] text-warn">{c.diffBefore}</dt>
                              <dd className="mt-1 min-w-0">
                                <pre
                                  data-demo-diff-before
                                  className="max-w-full whitespace-pre-wrap break-words [overflow-wrap:anywhere] rounded-[5px] bg-page px-2 py-1.5 font-mono text-[11px] leading-[1.45] text-soft ring-1 ring-inset ring-line"
                                >
                                  {entry.before}
                                </pre>
                              </dd>
                            </div>
                            <div className="min-w-0">
                              <dt className="font-mono text-[10px] uppercase tracking-[0.08em] text-brand-text">{c.diffAfter}</dt>
                              <dd className="mt-1 min-w-0">
                                <pre
                                  data-demo-diff-after
                                  className="max-w-full whitespace-pre-wrap break-words [overflow-wrap:anywhere] rounded-[5px] bg-page px-2 py-1.5 font-mono text-[11px] leading-[1.45] text-soft ring-1 ring-inset ring-line"
                                >
                                  {entry.after}
                                </pre>
                              </dd>
                            </div>
                          </dl>
                        </li>
                      ))}
                    </ul>
                  )}
                </div>
              ) : null}
              {gate && gate.diff.length === 0 ? (
                <p className="mt-3 break-words t-body-sm leading-[1.45] text-soft">{c.gateNoChange}</p>
              ) : null}

              {gate ? (
                <div className="mt-4 border-t border-line pt-3" data-demo-scan>
                  <p className="t-mono text-[11px] uppercase tracking-[0.08em] text-faint">{c.scanLabel}</p>
                  <p className="mt-1.5 break-words t-body-sm leading-[1.45] text-soft" data-demo-scan-summary>
                    {gate.metadataScan.findings.length === 0
                      ? c.scanClean
                      : c.scanSummary(gate.metadataScan.suspicious, gate.metadataScan.advisory)}
                  </p>
                  {gate.metadataScan.findings.length > 0 ? (
                    <ul className="mt-2 grid gap-1.5">
                      {gate.metadataScan.findings.map((finding) => (
                        <li
                          key={`${finding.code}-${finding.field}`}
                          data-demo-scan-finding={finding.code}
                          className="min-w-0 break-words rounded-[6px] bg-panel px-2 py-1.5 font-mono text-[11px] leading-[1.45] text-muted ring-1 ring-inset ring-line"
                        >
                          <span className={finding.severity === 'suspicious' ? 'text-warn' : 'text-brand-text'}>{c.findings[finding.kind]}</span>
                          {' · '}
                          <span className="text-soft">{finding.field}</span>
                        </li>
                      ))}
                    </ul>
                  ) : null}
                </div>
              ) : null}

              <p className="mt-4 break-words border-t border-line pt-3 t-mono text-[11px] leading-[1.5] text-faint">
                {c.hashLabel}: <span className="text-soft">{gate?.candidateHash ?? '—'}</span>
              </p>

              {gate?.status === 'blocked' ? (
                <div className="mt-4">
                  <button
                    type="button"
                    data-demo-approve
                    onClick={approveChange}
                    className="inline-flex items-center justify-center rounded-control border border-brand bg-brand/10 px-4 py-2.5 t-body-sm font-semibold text-brand-text hover:bg-brand/20 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-text"
                  >
                    {c.approve}
                  </button>
                  <p className="mt-2 break-words t-body-sm leading-[1.45] text-faint">{c.approveNote}</p>
                </div>
              ) : null}
              {gate?.approved ? (
                <p className="mt-3 break-words t-body-sm leading-[1.45] text-brand-text" data-demo-approved-note>
                  {c.gateApprovedNote}
                </p>
              ) : null}
            </div>

            <div className={cx(CARD, 'mt-5')} data-demo-result aria-live="polite">
              <h3 id={resultTitleId} className="min-w-0 break-words t-body font-semibold text-fg">
                {c.resultTitle}
              </h3>
              <p className="mt-1.5 break-words t-body-sm leading-[1.45] text-muted">{c.resultNote}</p>

              {!result ? (
                <p className="mt-4 break-words border-t border-line pt-3 t-body-sm leading-[1.45] text-soft" data-demo-result-empty>
                  {c.resultEmpty}
                </p>
              ) : (
                <>
                  <div className="mt-4 border-t border-line pt-3" data-demo-validation data-demo-validation-status={result.validation.ok ? 'ok' : 'error'}>
                    <p className="t-mono text-[11px] uppercase tracking-[0.08em] text-faint">{c.validationTitle}</p>
                    {result.validation.ok ? (
                      <p className="mt-1.5 break-words t-body-sm leading-[1.45] text-brand-text">{c.validationOk}</p>
                    ) : (
                      <ul className="mt-2 grid gap-1.5">
                        {result.validation.errors.map((error, index) => (
                          <li
                            key={`${error.code}-${error.field ?? index}`}
                            data-demo-error={error.code}
                            className="break-words rounded-[6px] bg-panel px-2 py-1.5 t-body-sm leading-[1.45] text-warn ring-1 ring-inset ring-line"
                          >
                            {argumentError(error, c)}
                          </li>
                        ))}
                      </ul>
                    )}
                  </div>

                  <dl className="mt-4 grid grid-cols-1 gap-2 border-t border-line pt-3 min-[420px]:grid-cols-3">
                    <div className="min-w-0">
                      <dt className="t-mono text-[10px] uppercase tracking-[0.08em] text-faint">{c.executedLabel}</dt>
                      <dd className="mt-0.5 t-body-sm font-semibold text-fg">{c.executedValue}</dd>
                    </div>
                    <div className="min-w-0">
                      <dt className="t-mono text-[10px] uppercase tracking-[0.08em] text-faint">{c.networkLabel}</dt>
                      <dd className="mt-0.5 t-body-sm font-semibold text-fg">{c.networkValue}</dd>
                    </div>
                    <div className="min-w-0">
                      <dt className="t-mono text-[10px] uppercase tracking-[0.08em] text-faint">{c.sideEffectsLabel}</dt>
                      <dd className="mt-0.5 t-body-sm font-semibold text-fg">{c.sideEffectsValue}</dd>
                    </div>
                  </dl>

                  <div className="mt-4 border-t border-line pt-3">
                    <p className="t-mono text-[11px] uppercase tracking-[0.08em] text-faint">{c.responseLabel}</p>
                    <pre className="mt-2 max-w-full overflow-x-auto rounded-[7px] bg-panel p-3 font-mono text-[11px] leading-[1.5] text-soft ring-1 ring-inset ring-line" data-demo-response>
                      {JSON.stringify(result.response, null, 2)}
                    </pre>
                  </div>
                </>
              )}
            </div>
          </div>
        </div>

        <p className="col-span-12 mt-8 flex flex-wrap items-baseline gap-x-2 gap-y-1 border-t border-line pt-5 t-mono text-[12px] leading-[1.5] text-faint">
          <span>{t.ui.source}</span>
          <span aria-hidden>·</span>
          <a href="https://github.com/LukaszZAtos/mcp-aio/blob/main/src/demo-data.ts" target="_blank" rel="noreferrer" className={`${LINK} break-words`}>
            src/demo-data.ts
          </a>
        </p>
      </Container>
    </section>
  )
}
