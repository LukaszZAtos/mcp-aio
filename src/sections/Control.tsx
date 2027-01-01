import { Check, Lock } from '../components/icons-extra'

import { APPROVAL_ENV, APPROVAL_FACTS, AUTHORIZATION_DENIALS } from '../approvals-data'
import { Container } from '../components/Container'
import { OAuthConformanceChart } from '../components/charts/OAuthConformanceChart'
import { OAUTH_CONFORMANCE_FACTS } from '../oauth-conformance-data'
import { DPOP_ENV, TRANSPORT_ERRORS, TRANSPORT_FACTS } from '../transport-data'
import { ConsentTrace } from '../components/diagrams/ConsentTrace'
import { SectionHeading } from '../components/SectionHeading'
import { REPO } from '../content'
import { useI18n } from '../i18n'
import { useLazyCopy } from '../i18n/useLazyCopy'

const LINK = 'underline decoration-line-strong underline-offset-4 hover:text-brand-text'

/*
  Layout: split-reverse. The call walks from request to receipt above; the
  fleet and the command it receives on the left, the six rules that hold it on
  the right. Security and agent control share one subject: who may do what, and
  who can see it.
*/
const AGENT_SCOPES = ['agents:read', 'agents:write', 'agents:command']

export function Control() {
  const { t } = useI18n()
  const lazy = useLazyCopy()
  if (!lazy) return <section id="security" className="scroll-mt-24 band-page rhythm-tall" aria-busy="true" />
  const agents = lazy.agents
  const coordination = lazy.coordination
  const security = lazy.security
  const approvals = security.approvals
  const transport = security.transport
  const conformance = security.oauthConformance
  const control = lazy.control
  const conformanceRows = OAUTH_CONFORMANCE_FACTS.groups.map((group) => ({
    id: group.id,
    label: conformance.groupNames[group.id],
    count: group.count,
  }))
  const conformanceDesc = conformanceRows
    .map((row) => `${row.label}: ${row.count}`)
    .join('; ')
  const conformanceCoverage = `${conformance.positiveLabel}: ${OAUTH_CONFORMANCE_FACTS.coverage.positive}/${OAUTH_CONFORMANCE_FACTS.totalPoints}; ${conformance.negativeLabel}: ${OAUTH_CONFORMANCE_FACTS.coverage.negative}/${OAUTH_CONFORMANCE_FACTS.totalPoints}`
  const conformancePointNumber = (id: string) => OAUTH_CONFORMANCE_FACTS.items.findIndex((item) => item.id === id) + 1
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
              <ul className="mt-2 grid grid-cols-1 gap-2">
                {security.hardening.map((h) => (
                  <li key={h} className="min-w-0 break-words t-body-sm leading-[1.4] text-muted [overflow-wrap:anywhere]">
                    {h}
                  </li>
                ))}
              </ul>
            </details>
          </div>
        </div>

        <div className="col-span-12 mt-12 min-w-0 border-t border-line pt-8" data-auth-denials>
          <article aria-labelledby="auth-denials-title" className="min-w-0 rounded-card border border-line-strong bg-panel p-5 sm:p-6">
            <div className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1">
              <h3 id="auth-denials-title" className="min-w-0 break-words t-body font-semibold text-fg">
                {approvals.title}
              </h3>
              <p className="t-mono text-[12px] uppercase tracking-[0.08em] text-brand-text">{approvals.badge}</p>
            </div>
            <p className="mt-2 max-w-[86ch] break-words t-body-sm leading-[1.45] text-muted">{approvals.body}</p>
            <div className="mt-4 flex min-w-0 flex-wrap gap-1.5">
              {[
                'authorizationDenial',
                'structuredContent',
                APPROVAL_FACTS.denialMetaKey,
                APPROVAL_FACTS.approvalIdHeader,
                APPROVAL_FACTS.approvalIdExample,
                APPROVAL_FACTS.policyApprovalExample,
              ].map((item) => (
                <code
                  key={item}
                  className="inline-block max-w-full break-all rounded border border-line px-1.5 py-0.5 font-mono text-[11px] leading-[1.4] text-soft"
                >
                  {item}
                </code>
              ))}
            </div>

            <div className="mt-6 min-w-0" data-auth-denial-table>
              <h4 className="t-mono text-[12px] uppercase tracking-[0.08em] text-faint">{approvals.denialsTitle}</h4>
              <p className="mt-1.5 max-w-[86ch] break-words t-body-sm leading-[1.45] text-muted">{approvals.denialsNote}</p>
              <ul className="mt-3 grid border-t border-line">
                {AUTHORIZATION_DENIALS.map((row) => (
                  <li key={row.id} data-auth-denial={row.id} className="min-w-0 border-b border-line py-3">
                    <div className="grid min-w-0 gap-2.5 md:grid-cols-[minmax(0,1.05fr)_minmax(0,0.95fr)_minmax(0,1.4fr)] md:gap-4">
                      <div className="min-w-0">
                        <code data-denial-code className="block break-all font-mono text-[12px] leading-[1.45] text-soft">
                          {row.code}
                        </code>
                        <code data-denial-reason className="mt-0.5 block break-all font-mono text-[11px] leading-[1.4] text-faint">
                          {row.reason}
                        </code>
                      </div>
                      <div className="flex min-w-0 flex-wrap content-start gap-1">
                        {(['requestable', 'approvable', 'retryable'] as const).map((flag) => {
                          const value = row[flag]
                          return (
                            <span
                              key={flag}
                              data-denial-flag={flag}
                              data-denial-value={String(value)}
                              className={`inline-flex max-w-full items-baseline gap-1 rounded-[6px] px-1.5 py-0.5 font-mono text-[11px] leading-[1.4] ring-1 ring-inset ${value ? 'bg-raised text-brand-text ring-line' : 'bg-page text-faint ring-line'}`}
                            >
                              <span className="break-all">{approvals.flags[flag]}</span>
                              <span>{value ? approvals.yes : approvals.no}</span>
                            </span>
                          )
                        })}
                      </div>
                      <p data-denial-next className="min-w-0 break-words t-body-sm leading-[1.45] text-muted">
                        {approvals.nextSteps[row.id]}
                      </p>
                    </div>
                  </li>
                ))}
              </ul>
            </div>

            <div className="mt-8 grid min-w-0 gap-6 lg:grid-cols-2" data-oob-approvals>
              <div className="min-w-0">
                <h4 className="t-mono text-[12px] uppercase tracking-[0.08em] text-faint">{approvals.oobTitle}</h4>
                <p className="mt-2 break-words t-body-sm leading-[1.5] text-muted">{approvals.oobBody}</p>
                <ul className="mt-3 grid gap-2.5">
                  {approvals.oobPoints.map((item) => (
                    <li key={item} className="flex min-w-0 gap-2.5 t-body-sm leading-[1.5] text-muted">
                      <span aria-hidden className="mt-[0.55em] size-1.5 shrink-0 rounded-full bg-brand" />
                      <span className="min-w-0 break-words">{item}</span>
                    </li>
                  ))}
                </ul>
                <h4 className="mt-5 t-mono text-[12px] uppercase tracking-[0.08em] text-faint">{approvals.envTitle}</h4>
                <ul className="mt-3 grid border-t border-line">
                  {APPROVAL_ENV.map((row) => (
                    <li key={row.id} data-approval-env={row.id} className="min-w-0 border-b border-line py-2.5">
                      <div className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-1">
                        <code data-approval-name className="break-all font-mono text-[12px] leading-[1.45] text-soft">
                          {row.name}
                        </code>
                        <span data-approval-default className="font-mono text-[12px] text-brand-text">
                          {row.default}
                        </span>
                      </div>
                      <p className="mt-1 break-words t-body-sm leading-[1.4] text-muted">{approvals.envNotes[row.id]}</p>
                    </li>
                  ))}
                </ul>
              </div>

              <div className="min-w-0">
                <h4 className="t-mono text-[12px] uppercase tracking-[0.08em] text-faint">{approvals.cliTitle}</h4>
                <p className="mt-1.5 break-words t-body-sm leading-[1.45] text-muted">{approvals.cliNote}</p>
                <pre
                  tabIndex={0}
                  role="region"
                  aria-label={approvals.cliAria}
                  data-approval-cli
                  className="scrollbar-thin mt-2 overflow-x-auto rounded-[10px] bg-page px-3 py-3 t-mono text-[12px] leading-[1.7] whitespace-pre-wrap break-words text-soft ring-1 ring-inset ring-line"
                >
                  {`${APPROVAL_FACTS.cliApprove}\n${APPROVAL_FACTS.cliReject}\n${APPROVAL_FACTS.cliList}`}
                </pre>
                <h4 className="mt-5 t-mono text-[12px] uppercase tracking-[0.08em] text-faint">{approvals.apiTitle}</h4>
                <p className="mt-1.5 break-words t-body-sm leading-[1.45] text-muted">{approvals.apiNote}</p>
                <pre
                  tabIndex={0}
                  role="region"
                  aria-label={approvals.apiAria}
                  data-approval-api
                  className="scrollbar-thin mt-2 overflow-x-auto rounded-[10px] bg-page px-3 py-3 t-mono text-[12px] leading-[1.7] whitespace-pre-wrap break-words text-soft ring-1 ring-inset ring-line"
                >
                  {`${APPROVAL_FACTS.apiListSpec}\n${APPROVAL_FACTS.apiList}\n${APPROVAL_FACTS.apiDecideSpec}\n${APPROVAL_FACTS.apiDecide}`}
                </pre>
                <h4 className="mt-5 t-mono text-[12px] uppercase tracking-[0.08em] text-faint">{approvals.retryTitle}</h4>
                <p className="mt-1.5 break-words t-body-sm leading-[1.45] text-muted">{approvals.retryNote}</p>
                <pre
                  tabIndex={0}
                  role="region"
                  aria-label={approvals.retryAria}
                  data-approval-retry
                  className="scrollbar-thin mt-2 max-h-72 overflow-auto rounded-[10px] bg-page px-3 py-3 t-mono text-[12px] leading-[1.7] whitespace-pre-wrap break-words text-soft ring-1 ring-inset ring-line"
                >
                  {APPROVAL_FACTS.retryExample}
                </pre>
              </div>
            </div>

            <p className="mt-5 flex flex-wrap items-baseline gap-x-2 gap-y-1 t-mono text-[12px] leading-[1.5] text-faint">
              <span>{t.ui.source}</span>
              <span aria-hidden>·</span>
              <a href={`${REPO}/blob/main/${APPROVAL_FACTS.docs.runbook}`} target="_blank" rel="noreferrer" className={`${LINK} break-words`}>
                {APPROVAL_FACTS.docs.runbook}
              </a>
              <span aria-hidden>·</span>
              <a href={`${REPO}/blob/main/${APPROVAL_FACTS.docs.readme}`} target="_blank" rel="noreferrer" className={`${LINK} break-words`}>
                {APPROVAL_FACTS.docs.readme}
              </a>
              <span aria-hidden>·</span>
              <a href={`${REPO}/blob/main/${APPROVAL_FACTS.docs.denialSource}`} target="_blank" rel="noreferrer" className={`${LINK} break-words`}>
                {APPROVAL_FACTS.docs.denialSource}
              </a>
              <span aria-hidden>·</span>
              <a href={`${REPO}/blob/main/${APPROVAL_FACTS.docs.oobSource}`} target="_blank" rel="noreferrer" className={`${LINK} break-words`}>
                {APPROVAL_FACTS.docs.oobSource}
              </a>
            </p>
          </article>
        </div>

        <div className="col-span-12 mt-6 min-w-0" data-transport-security>
          <article aria-labelledby="transport-security-title" className="min-w-0 rounded-card border border-line-strong bg-panel p-5 sm:p-6">
            <div className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1">
              <h3 id="transport-security-title" className="min-w-0 break-words t-body font-semibold text-fg">
                {transport.title}
              </h3>
              <p className="t-mono text-[12px] uppercase tracking-[0.08em] text-brand-text">{transport.badge}</p>
            </div>
            <p className="mt-2 max-w-[86ch] break-words t-body-sm leading-[1.45] text-muted">{transport.body}</p>

            <div className="mt-5 grid min-w-0 gap-6 lg:grid-cols-2">
              <div className="min-w-0">
                <h4 className="t-mono text-[12px] uppercase tracking-[0.08em] text-faint">{transport.hostTitle}</h4>
                <p className="mt-1.5 break-words t-body-sm leading-[1.45] text-muted">{transport.hostBody}</p>
                <h4 className="mt-5 t-mono text-[12px] uppercase tracking-[0.08em] text-faint">{transport.bodyTitle}</h4>
                <p className="mt-1.5 break-words t-body-sm leading-[1.45] text-muted">{transport.bodyBody}</p>
                <h4 className="mt-5 t-mono text-[12px] uppercase tracking-[0.08em] text-faint">{transport.dpopTitle}</h4>
                <p className="mt-1.5 break-words t-body-sm leading-[1.45] text-muted">{transport.dpopBody}</p>
                <ul className="mt-3 grid gap-2.5">
                  {transport.dpopPoints.map((item) => (
                    <li key={item} className="flex min-w-0 gap-2.5 t-body-sm leading-[1.5] text-muted">
                      <span aria-hidden className="mt-[0.55em] size-1.5 shrink-0 rounded-full bg-brand" />
                      <span className="min-w-0 break-words">{item}</span>
                    </li>
                  ))}
                </ul>
              </div>

              <div className="min-w-0">
                <h4 className="t-mono text-[12px] uppercase tracking-[0.08em] text-faint">{transport.errorsTitle}</h4>
                <p className="mt-1.5 break-words t-body-sm leading-[1.45] text-muted">{transport.errorsNote}</p>
                <ul className="mt-3 grid border-t border-line">
                  {TRANSPORT_ERRORS.map((row) => (
                    <li key={row.id} data-transport-error={row.id} className="min-w-0 border-b border-line py-2.5">
                      <div className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-1">
                        <code data-transport-error-code className="break-all font-mono text-[12px] leading-[1.45] text-soft">
                          {row.code}
                        </code>
                        <span data-transport-error-status className="font-mono text-[12px] text-brand-text">
                          {row.status}
                        </span>
                      </div>
                      <p className="mt-1 break-words t-body-sm leading-[1.4] text-muted">{transport.errorNotes[row.id]}</p>
                    </li>
                  ))}
                </ul>

                <h4 className="mt-5 t-mono text-[12px] uppercase tracking-[0.08em] text-faint">{transport.envTitle}</h4>
                <ul className="mt-3 grid border-t border-line">
                  {DPOP_ENV.map((row) => (
                    <li key={row.id} data-transport-env={row.id} className="min-w-0 border-b border-line py-2.5">
                      <div className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-1">
                        <code data-transport-env-name className="break-all font-mono text-[12px] leading-[1.45] text-soft">
                          {row.name}
                        </code>
                        <span data-transport-env-default className="font-mono text-[12px] text-brand-text">
                          {row.default}
                        </span>
                      </div>
                      <p className="mt-1 break-words t-body-sm leading-[1.4] text-muted">{transport.envNotes[row.id]}</p>
                    </li>
                  ))}
                </ul>
              </div>
            </div>

            <p className="mt-5 flex flex-wrap items-baseline gap-x-2 gap-y-1 t-mono text-[12px] leading-[1.5] text-faint">
              <span>{t.ui.source}</span>
              <span aria-hidden>·</span>
              <a href={`${REPO}/blob/main/${TRANSPORT_FACTS.docs.runbook}`} target="_blank" rel="noreferrer" className={`${LINK} break-words`}>
                {TRANSPORT_FACTS.docs.runbook}
              </a>
              <span aria-hidden>·</span>
              <a href={`${REPO}/blob/main/${TRANSPORT_FACTS.docs.hosts}`} target="_blank" rel="noreferrer" className={`${LINK} break-words`}>
                {TRANSPORT_FACTS.docs.hosts}
              </a>
              <span aria-hidden>·</span>
              <a href={`${REPO}/blob/main/${TRANSPORT_FACTS.docs.dpopSource}`} target="_blank" rel="noreferrer" className={`${LINK} break-words`}>
                {TRANSPORT_FACTS.docs.dpopSource}
              </a>
              <span aria-hidden>·</span>
              <a href={`${REPO}/blob/main/${TRANSPORT_FACTS.docs.serverSource}`} target="_blank" rel="noreferrer" className={`${LINK} break-words`}>
                {TRANSPORT_FACTS.docs.serverSource}
              </a>
            </p>
          </article>
        </div>

        <div id="oauth-conformance" className="col-span-12 mt-6 min-w-0 scroll-mt-24" data-oauth-conformance>
          <article aria-labelledby="oauth-conformance-title" className="min-w-0 rounded-card border border-line-strong bg-panel p-5 sm:p-6">
            <div className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1">
              <h3 id="oauth-conformance-title" className="min-w-0 break-words t-body font-semibold text-fg">
                {conformance.title}
              </h3>
              <p className="t-mono text-[12px] uppercase tracking-[0.08em] text-brand-text">{conformance.badge}</p>
            </div>
            <p className="mt-2 max-w-[96ch] break-words t-body-sm leading-[1.45] text-muted">{conformance.body}</p>

            <div className="mt-6 grid gap-x-8 gap-y-7 border-t border-line pt-5 lg:grid-cols-12">
              <div className="min-w-0 lg:col-span-5">
                <div className="min-w-0 rounded-card border border-line-strong bg-page p-4 sm:p-5">
                  <h4 className="min-w-0 break-words t-body-sm font-semibold text-fg">{conformance.chartTitle}</h4>
                  <OAuthConformanceChart
                    className="mt-4"
                    data={conformanceRows}
                    title={conformance.chartTitle}
                    desc={`${conformanceDesc}; ${conformanceCoverage}`}
                    positiveLabel={conformance.positiveLabel}
                    negativeLabel={conformance.negativeLabel}
                    positive={OAUTH_CONFORMANCE_FACTS.coverage.positive}
                    negative={OAUTH_CONFORMANCE_FACTS.coverage.negative}
                    total={OAUTH_CONFORMANCE_FACTS.totalPoints}
                    unitLabel={conformance.pointsLabel}
                  />
                  <p className="mt-4 t-mono text-[11px] uppercase tracking-[0.08em] text-warn">{conformance.chartBadge}</p>
                  <p className="mt-1 break-words t-body-sm leading-[1.45] text-muted">{conformance.chartNote}</p>
                </div>

                <div className="mt-5 min-w-0 rounded-card border border-line-strong bg-page p-4 sm:p-5" data-oauth-conformance-finding>
                  <h4 className="min-w-0 break-words t-body-sm font-semibold text-fg">{conformance.noBugTitle}</h4>
                  <p className="mt-1.5 break-words t-body-sm leading-[1.45] text-muted">{conformance.noBugNote}</p>
                </div>
              </div>

              <div className="min-w-0 lg:col-span-7">
                <h4 className="min-w-0 break-words t-body-sm font-semibold text-fg">{conformance.checklistTitle}</h4>
                <p className="mt-1.5 break-words t-body-sm leading-[1.45] text-muted">{conformance.checklistNote}</p>
                <div className="mt-3 grid gap-4">
                  {OAUTH_CONFORMANCE_FACTS.groups.map((group) => (
                    <div key={group.id} className="min-w-0">
                      <p className="t-mono text-[11px] uppercase tracking-[0.08em] text-brand-text">
                        {conformance.groupNames[group.id]} · {group.count}/{group.count}
                      </p>
                      <ul className="mt-1.5 grid border-t border-line">
                        {OAUTH_CONFORMANCE_FACTS.items
                          .filter((item) => item.group === group.id)
                          .map((item) => (
                            <li
                              key={item.id}
                              data-oauth-point={item.id}
                              data-oauth-group={group.id}
                              data-oauth-positive="covered"
                              data-oauth-negative="covered"
                              className="min-w-0 border-b border-line py-2.5"
                            >
                              <div className="flex min-w-0 gap-2.5">
                                <span className="shrink-0 t-mono text-[12px] text-brand-text">
                                  {String(conformancePointNumber(item.id)).padStart(2, '0')}
                                </span>
                                <p className="min-w-0 break-words t-body-sm leading-[1.45] text-soft">{conformance.items[item.id]}</p>
                              </div>
                              <div className="mt-1.5 flex min-w-0 flex-wrap gap-1.5 pl-7">
                                <span className="rounded-[6px] bg-raised px-1.5 py-0.5 t-mono text-[10px] leading-[1.4] text-proof ring-1 ring-inset ring-line">
                                  + {conformance.positiveLabel}
                                </span>
                                <span className="rounded-[6px] bg-raised px-1.5 py-0.5 t-mono text-[10px] leading-[1.4] text-brand-text ring-1 ring-inset ring-line">
                                  − {conformance.negativeLabel}
                                </span>
                              </div>
                            </li>
                          ))}
                      </ul>
                    </div>
                  ))}
                </div>

                <div className="mt-4 border-t border-line pt-3">
                  <h4 className="min-w-0 break-words t-body-sm font-semibold text-fg">{conformance.areaTitle}</h4>
                  <p className="mt-1.5 break-words t-body-sm leading-[1.45] text-muted">{conformance.areaNote}</p>
                </div>
              </div>
            </div>

            <p className="mt-5 flex flex-wrap items-baseline gap-x-2 gap-y-1 border-t border-line pt-4 t-mono text-[12px] leading-[1.5] text-faint">
              <span>{t.ui.source}</span>
              <span aria-hidden>·</span>
              <a href={`${REPO}/blob/main/${OAUTH_CONFORMANCE_FACTS.docs.conformance}`} target="_blank" rel="noreferrer" className={`${LINK} break-words`}>
                {OAUTH_CONFORMANCE_FACTS.docs.conformance}
              </a>
              <span aria-hidden>·</span>
              <a href={`${REPO}/blob/main/${OAUTH_CONFORMANCE_FACTS.docs.proof}`} target="_blank" rel="noreferrer" className={`${LINK} break-words`}>
                {OAUTH_CONFORMANCE_FACTS.docs.proof}
              </a>
              <span aria-hidden>·</span>
              <a href={`${REPO}/blob/main/${OAUTH_CONFORMANCE_FACTS.docs.test}`} target="_blank" rel="noreferrer" className={`${LINK} break-words`}>
                {OAUTH_CONFORMANCE_FACTS.docs.test}
              </a>
            </p>
          </article>
        </div>
      </Container>
    </section>
  )
}
