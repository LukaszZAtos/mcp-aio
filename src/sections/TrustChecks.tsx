import { Container } from '../components/Container'
import { SectionHeading } from '../components/SectionHeading'
import { useDraw } from '../components/diagrams/useDraw'
import { REPO } from '../content'
import { formatNumber, useI18n } from '../i18n'
import { useLazyCopy } from '../i18n/useLazyCopy'
import checks from '../checks.generated.json'

const DATA = checks
const LINK = 'underline decoration-line-strong underline-offset-4 hover:text-brand-text'
const CARD = 'min-w-0 rounded-card border border-line-strong bg-page p-4 sm:p-5'
const CHIP = 'rounded border border-line bg-panel px-1.5 py-0.5 font-mono text-[11px] leading-[1.4] text-soft'

/*
  Layout: duo. Verification before trust: the static poisoning scan (R219 and
  Round 42, chart of the attack and benign corpus), secret_scan (R464),
  code_health (R465), local OpenAPI request/response validation and dry run in
  http_request (R468), and the SSRF bounds shared by http_request and web_fetch
  (Round 42). Every number comes from src/checks.generated.json, built from the
  four tracked proofs by scripts/checks-data.mjs.
*/
export function TrustChecks() {
  const { lang } = useI18n()
  const lazy = useLazyCopy()
  const { ref, drawn } = useDraw<HTMLDivElement>(800)
  if (!lazy) return <section id="trust-checks" className="scroll-mt-24 band-page rhythm-tall" aria-busy="true" />
  const c = lazy.trustChecks
  const scan = DATA.poisoning
  const sec = DATA.secretScan
  const health = DATA.codeHealth
  const api = DATA.openapi
  const guard = DATA.ssrf
  const claims = DATA.claims
  const fmt = (value: number, digits = 0) => formatNumber(value, lang, digits)

  const caughtPct = scan.malicious > 0 ? (scan.maliciousCaught / scan.malicious) * 100 : 0
  const flaggedPct = scan.benign > 0 ? (scan.benignFlagged / scan.benign) * 100 : 0
  const bars = [
    {
      id: 'caught',
      label: c.scanCaughtLabel,
      value: c.scanCaughtValue(fmt(scan.maliciousCaught), fmt(scan.malicious)),
      pct: caughtPct,
      color: 'var(--color-proof)',
    },
    {
      id: 'benign',
      label: c.scanBenignLabel,
      value: c.scanBenignValue(fmt(scan.benignFlagged), fmt(scan.benign)),
      pct: flaggedPct,
      color: 'var(--color-amber)',
    },
  ]
  const barLabel = c.scanChartAria(
    fmt(scan.maliciousCaught),
    fmt(scan.malicious),
    fmt(scan.benignFlagged),
    fmt(scan.benign),
  )
  const secretSample = `{\n  "rule": "${sec.sample.rule}",\n  "kind": "${sec.sample.kind}",\n  "severity": "${sec.sample.severity}",\n  "redactedMatch": "${sec.sample.redactedMatch}"\n}`
  const proofLinks = [
    { path: scan.proof, label: scan.proof.replace('console/docs/proof/', '') },
    { path: sec.proof, label: sec.proof.replace('console/docs/proof/', '') },
    { path: health.proof, label: health.proof.replace('console/docs/proof/', '') },
    { path: api.proof, label: api.proof.replace('console/docs/proof/', '') },
    { path: scan.docs, label: scan.docs.replace('console/docs/', '') },
  ]

  return (
    <section id="trust-checks" className="scroll-mt-24 band-page rhythm-tall" aria-labelledby="trust-checks-title" data-trust-checks>
      <Container>
        <SectionHeading
          id="trust-checks-title"
          eyebrow={c.eyebrow}
          title={c.title}
          sub={c.sub(DATA.version, fmt(claims.tools), fmt(claims.groups), fmt(claims.suites))}
        />

        <div className="col-span-12 mt-10 grid min-w-0 gap-x-10 gap-y-8 border-t border-line pt-8 lg:grid-cols-12">
          <div className="min-w-0 lg:col-span-7" data-trust-checks-main>
            <div className={CARD} data-trust-checks-scan>
              <div className="flex min-w-0 flex-wrap items-baseline justify-between gap-x-4 gap-y-1">
                <h3 className="min-w-0 break-words t-body font-semibold text-fg">{c.scanTitle}</h3>
                <p className="min-w-0 break-words t-mono text-[11px] uppercase tracking-[0.08em] text-brand-text">{c.scanBadge}</p>
              </div>
              <p className="mt-1.5 max-w-[78ch] break-words t-body-sm leading-[1.45] text-muted">
                {c.scanNote(fmt(scan.toolsScanned), fmt(scan.skillsScanned))}
              </p>

              <div ref={ref} className="mt-4" data-trust-checks-chart>
                <div role="img" aria-label={barLabel} className="grid gap-2.5">
                  {bars.map((bar, i) => (
                    <div key={bar.id} data-trust-checks-bar={bar.id} className="min-w-0">
                      <div className="flex min-w-0 items-baseline justify-between gap-3">
                        <span className="min-w-0 break-words t-mono text-[11px] leading-[1.3] text-muted">{bar.label}</span>
                        <span className="shrink-0 t-mono text-[12px] font-semibold tabular-nums" style={{ color: bar.color }}>
                          {bar.value}
                        </span>
                      </div>
                      <div aria-hidden className="mt-1.5 h-2.5 overflow-hidden rounded-full bg-raised/70">
                        <span
                          className="block h-full rounded-full"
                          style={{
                            width: `${Math.max(1.5, bar.pct)}%`,
                            background: bar.color,
                            transformOrigin: 'left center',
                            transform: drawn ? 'scaleX(1)' : 'scaleX(0)',
                            transition: `transform 760ms cubic-bezier(.4, 0, .2, 1) ${i * 90}ms`,
                          }}
                        />
                      </div>
                    </div>
                  ))}
                </div>
              </div>

              <div className="mt-4 grid min-w-0 gap-2 border-t border-line pt-3" data-trust-checks-scan-result>
                <p className="break-words t-body-sm leading-[1.45] text-soft">
                  {c.scanResult(fmt(scan.toolsScanned), fmt(scan.skillsScanned), fmt(scan.blocking), fmt(scan.warnings))}
                </p>
                <p className="break-words t-body-sm leading-[1.45] text-muted">{c.scanClasses(fmt(scan.classes))}</p>
              </div>

              <div className="mt-4 border-t border-line pt-3" data-trust-checks-exemptions>
                <h4 className="break-words t-body-sm font-semibold text-fg">{c.exemptionsTitle}</h4>
                <p className="mt-1 break-words t-body-sm leading-[1.45] text-muted">
                  {c.exemptionsNote(fmt(scan.exemptions))}
                </p>
                <ul className="mt-2 flex min-w-0 flex-wrap gap-1.5">
                  {scan.exempted.map((row) => (
                    <li key={row.name} data-trust-checks-exemption={row.name} className={`${CHIP} max-w-full break-all`}>
                      {row.name} <span aria-hidden>→</span>
                      <span className="sr-only">{c.exemptionHint}</span> {row.shadows}
                    </li>
                  ))}
                </ul>
                <p className="mt-2 break-words t-mono text-[10px] leading-[1.5] text-faint">{c.scanLimits}</p>
              </div>
            </div>

            <div className="mt-4 grid min-w-0 gap-4 sm:grid-cols-2">
              <div className={CARD} data-trust-checks-secret>
                <div className="flex min-w-0 flex-wrap items-baseline justify-between gap-x-3 gap-y-1">
                  <h3 className="min-w-0 break-words font-mono text-[14px] font-semibold text-fg">{sec.tool}</h3>
                  <span className="shrink-0 rounded border border-proof/40 bg-panel px-1.5 py-0.5 t-mono text-[11px] leading-[1.4] text-proof">
                    {c.secretBadge}
                  </span>
                </div>
                <h4 className="mt-2 break-words t-body font-semibold text-fg">{c.secretTitle}</h4>
                <p className="mt-1.5 break-words t-body-sm leading-[1.45] text-muted">{c.secretBody(fmt(sec.rules))}</p>
                <p className="mt-3 t-mono text-[10px] uppercase tracking-[0.08em] text-faint">{c.secretSampleLabel}</p>
                <pre
                  role="region"
                  aria-label={c.secretSampleLabel}
                  data-trust-checks-secret-sample
                  className="mt-1.5 whitespace-pre-wrap break-words rounded-card border border-line bg-panel p-3 t-mono text-[10.5px] leading-[1.55] text-soft"
                >
                  {secretSample}
                </pre>
                <p className="mt-3 break-words t-body-sm leading-[1.45] text-soft">
                  {c.secretCaps(
                    fmt(sec.maxFiles),
                    fmt(sec.maxFileKiB),
                    fmt(sec.maxTotalMiB),
                    fmt(sec.maxFindings),
                    fmt(sec.defaultMaxFindings),
                    fmt(sec.maxTextChars),
                  )}
                </p>
                <p className="mt-2 break-words t-mono text-[10px] leading-[1.5] text-faint">{c.secretNote}</p>
              </div>

              <div className={CARD} data-trust-checks-health>
                <div className="flex min-w-0 flex-wrap items-baseline justify-between gap-x-3 gap-y-1">
                  <h3 className="min-w-0 break-words font-mono text-[14px] font-semibold text-fg">{health.tool}</h3>
                  <span className="shrink-0 rounded border border-proof/40 bg-panel px-1.5 py-0.5 t-mono text-[11px] leading-[1.4] text-proof">
                    {c.healthBadge}
                  </span>
                </div>
                <h4 className="mt-2 break-words t-body font-semibold text-fg">{c.healthTitle}</h4>
                <p className="mt-1.5 break-words t-body-sm leading-[1.45] text-muted">{c.healthBody(fmt(health.threshold))}</p>
                <ul className="mt-3 flex min-w-0 flex-wrap gap-1.5">
                  {health.actions.map((action) => (
                    <li key={action} data-trust-checks-health-action={action} className={`${CHIP} max-w-full break-all`}>
                      {action}
                    </li>
                  ))}
                </ul>
                <div className="mt-3 border-t border-line pt-3" data-trust-checks-health-changed>
                  <h4 className="break-words t-body-sm font-semibold text-fg">{c.healthChangedTitle}</h4>
                  <p className="mt-1 break-words t-body-sm leading-[1.45] text-muted">
                    {c.healthChangedBody('HEAD~1', fmt(health.changedFiles))}
                  </p>
                </div>
                <p className="mt-3 break-words t-body-sm leading-[1.45] text-soft">
                  {c.healthHint(fmt(health.spillChars), fmt(health.previewFindings))}
                </p>
                <p className="mt-2 break-words t-mono text-[10px] leading-[1.5] text-faint">
                  {c.healthCaps(
                    fmt(health.maxFiles),
                    fmt(health.maxFileKiB),
                    fmt(health.maxTotalMiB),
                    fmt(health.maxFindings),
                    fmt(health.defaultMaxFindings),
                  )}
                </p>
              </div>
            </div>
          </div>

          <div className="min-w-0 grid content-start gap-4 lg:col-span-5" data-trust-checks-side>
            <div className={CARD} data-trust-checks-contract>
              <div className="flex min-w-0 flex-wrap items-baseline justify-between gap-x-3 gap-y-1">
                <h3 className="min-w-0 break-words font-mono text-[14px] font-semibold text-fg">{api.tool}</h3>
                <span className="shrink-0 rounded border border-proof/40 bg-panel px-1.5 py-0.5 t-mono text-[11px] leading-[1.4] text-proof">
                  {c.contractBadge}
                </span>
              </div>
              <h4 className="mt-2 break-words t-body font-semibold text-fg">{c.contractTitle}</h4>
              <p className="mt-1.5 break-words t-body-sm leading-[1.45] text-muted">
                {c.contractBody(api.versions.join(' / '), api.exampleVersion)}
              </p>
              <p className="mt-2 break-words t-body-sm leading-[1.45] text-soft">{c.contractDryRun}</p>
              <pre
                role="region"
                aria-label={c.contractSampleLabel}
                data-trust-checks-contract-sample
                className="mt-3 whitespace-pre-wrap break-words rounded-card border border-line bg-panel p-3 t-mono text-[10.5px] leading-[1.55] text-soft"
              >
                <div>{c.contractSampleValid}</div>
                <div className="mt-1 text-warn">
                  {c.contractSampleInvalidTitle} {api.invalidMismatches.join(' · ')}
                </div>
              </pre>
              <p className="mt-3 break-words t-body-sm leading-[1.45] text-muted">{c.contractResponse}</p>
              <p className="mt-2 break-words t-mono text-[10px] leading-[1.5] text-faint">
                {c.contractCaps(fmt(api.maxSpecKiB), fmt(api.maxMismatches))}
              </p>
            </div>

            <div className={CARD} data-trust-checks-ssrf>
              <div className="flex min-w-0 flex-wrap items-baseline justify-between gap-x-3 gap-y-1">
                <h3 className="min-w-0 break-words font-mono text-[14px] font-semibold text-fg">{guard.tools.join(' + ')}</h3>
                <span className="shrink-0 rounded border border-proof/40 bg-panel px-1.5 py-0.5 t-mono text-[11px] leading-[1.4] text-proof">
                  {c.ssrfBadge}
                </span>
              </div>
              <h4 className="mt-2 break-words t-body font-semibold text-fg">{c.ssrfTitle}</h4>
              <p className="mt-1.5 break-words t-body-sm leading-[1.45] text-muted">
                {c.ssrfBody(fmt(guard.metadataHostnames.length), fmt(guard.maxRedirects))}
              </p>
              <p className="mt-3 t-mono text-[10px] uppercase tracking-[0.08em] text-faint">{c.ssrfChipsLabel}</p>
              <ul className="mt-1.5 flex min-w-0 flex-wrap gap-1.5">
                {guard.blockedExamples.map((example) => (
                  <li key={example} data-trust-checks-ssrf-example={example} className={`${CHIP} max-w-full break-all`}>
                    {example}
                  </li>
                ))}
              </ul>
              <p className="mt-3 break-words t-body-sm leading-[1.45] text-soft">
                {c.ssrfHosts(fmt(guard.metadataHostnames.length))}
              </p>
              <p className="mt-2 break-words t-body-sm leading-[1.45] text-muted">
                {c.ssrfRedirect(guard.redirectTarget, guard.redirectError)}
              </p>
            </div>

            <div className={CARD} data-trust-checks-sources>
              <h3 className="break-words t-body font-semibold text-fg">{c.sourcesTitle}</h3>
              <p className="mt-1.5 break-words t-body-sm leading-[1.45] text-muted">{c.sourcesBody}</p>
              <p className="mt-3 flex min-w-0 flex-wrap items-baseline gap-x-2 gap-y-1 t-mono text-[11px] leading-[1.5] text-faint">
                <span className="uppercase tracking-[0.08em]">{c.sourcesLabel}</span>
                {proofLinks.map((item) => (
                  <a
                    key={item.path}
                    href={`${REPO}/blob/main/${item.path}`}
                    target="_blank"
                    rel="noreferrer"
                    data-trust-checks-source={item.label}
                    className={`${LINK} break-all`}
                  >
                    {item.label}
                  </a>
                ))}
              </p>
              <p className="mt-3 break-words t-mono text-[11px] leading-[1.5] text-faint">
                {c.snapshot(
                  DATA.version,
                  fmt(claims.tools),
                  fmt(claims.groups),
                  fmt(claims.suites),
                  fmt(claims.hosts),
                  fmt(claims.profiles),
                )}
              </p>
            </div>
          </div>
        </div>
      </Container>
    </section>
  )
}
