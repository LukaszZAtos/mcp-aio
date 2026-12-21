import { Container } from '../components/Container'
import { SectionHeading } from '../components/SectionHeading'
import { REPO } from '../content'
import { useI18n } from '../i18n'
import { useLazyCopy } from '../i18n/useLazyCopy'
import updates from '../auto-update.generated.json'

const DATA = updates
const LINK = 'underline decoration-line-strong underline-offset-4 hover:text-brand-text'
const CHIP = 'rounded border border-line bg-panel px-1.5 py-0.5 font-mono text-[11px] leading-[1.4] text-soft'
const CARD = 'min-w-0 rounded-card border border-line-strong bg-page p-4 sm:p-5'

/*
  Layout: duo. Automatic updates and self-recovery: GitHub main every 12 h,
  build and health test in a separate folder, atomic switch with a post-switch
  task_list watch, watchdog restarts and rollback, status and rollback commands,
  and the current limits (no production signing key, no npm release). Every
  number, command, endpoint, limit and key count comes from
  src/auto-update.generated.json, checked against console/docs/auto-update.md and
  console/src/server/auto-update.ts.
*/
export function AutoUpdate() {
  const { t } = useI18n()
  const lazy = useLazyCopy()
  if (!lazy) return <section id="auto-update" className="scroll-mt-24 band-page rhythm-tall" aria-busy="true" />
  const c = lazy.autoUpdate
  const defaults = DATA.defaults
  const cycle = DATA.cycle
  const watchdog = DATA.watchdog
  const envRows = [
    `${defaults.env}=${defaults.enabledValue}`,
    `${defaults.intervalEnv}=${defaults.intervalHours}`,
    `${defaults.dirEnv}=${defaults.dir}`,
    `${defaults.branchEnv}=${DATA.repo.branch}`,
  ]
  const stepChips: string[][] = [
    [DATA.repo.full, DATA.repo.branch, `${defaults.intervalHours} h`, `${defaults.firstCheckSeconds} s`],
    cycle.buildCommands,
    [cycle.healthPath, cycle.healthBody],
    [cycle.watchTool, `/mcp?profile=${cycle.watchProfile}`, `${cycle.postSwitchWindowSeconds} s`],
    [`${c.exitLabel} ${cycle.restartExitCode}`],
  ]

  return (
    <section id="auto-update" className="scroll-mt-24 band-page rhythm-tall" aria-labelledby="auto-update-title" data-auto-update>
      <Container>
        <SectionHeading
          id="auto-update-title"
          eyebrow={c.eyebrow}
          title={c.title}
          sub={c.sub(DATA.repo.full, DATA.repo.branch, defaults.intervalHours, defaults.firstCheckSeconds)}
        />

        <div className="col-span-12 mt-10 grid min-w-0 gap-x-10 gap-y-8 border-t border-line pt-8 lg:grid-cols-12">
          <div className="min-w-0 lg:col-span-7" data-auto-update-cycle>
            <h3 className="t-body font-semibold text-fg">{c.cycleTitle}</h3>
            <p className="mt-1.5 max-w-[76ch] break-words t-body-sm leading-[1.45] text-muted">{c.cycleIntro(cycle.maxAttempts)}</p>
            <ul className="mt-4 flex min-w-0 flex-wrap gap-1.5" aria-label={c.defaultsLabel}>
              {envRows.map((row) => (
                <li key={row} data-auto-update-env={row} className={`${CHIP} max-w-full break-all`}>
                  {row}
                </li>
              ))}
            </ul>
            <ol className="mt-4 grid gap-3">
              {c.steps.map((step, index) => (
                <li key={step.title} data-auto-update-step={index + 1} className="min-w-0 rounded-card border border-line bg-page p-4 sm:p-5">
                  <div className="flex min-w-0 items-baseline gap-3">
                    <span className="font-mono text-[12px] text-brand-text">{String(index + 1).padStart(2, '0')}</span>
                    <h4 className="min-w-0 break-words t-body-sm font-semibold text-fg">{step.title}</h4>
                  </div>
                  <p className="mt-1.5 break-words t-body-sm leading-[1.45] text-muted">{step.body}</p>
                  <ul className="mt-3 flex min-w-0 flex-wrap gap-1.5 border-t border-line pt-3">
                    {stepChips[index]!.map((chip) => (
                      <li key={chip} className={`${CHIP} max-w-full break-all`}>
                        {chip}
                      </li>
                    ))}
                  </ul>
                </li>
              ))}
            </ol>
          </div>

          <div className="min-w-0 grid content-start gap-4 lg:col-span-5" data-auto-update-recovery>
            <div className={CARD} data-auto-update-failure>
              <h3 className="break-words t-body font-semibold text-fg">{c.recoveryTitle}</h3>
              <p className="mt-1.5 break-words t-body-sm leading-[1.45] text-muted">{c.recoveryBody}</p>
              <code
                data-auto-update-refusal
                className="mt-3 inline-block max-w-full break-all rounded border border-line bg-raised px-2 py-1 font-mono text-[12px] leading-[1.5] text-brand-text"
              >
                {'<reason>'}
                {DATA.recovery.refusalSuffix}
              </code>
            </div>

            <div className={CARD} data-auto-update-watchdog>
              <h3 className="break-words t-body font-semibold text-fg">{c.watchdogTitle}</h3>
              <p className="mt-1.5 break-words t-body-sm leading-[1.45] text-muted">
                {c.watchdogBody(watchdog.intervalMinutes, watchdog.backoffSeconds, watchdog.probeTimeoutSeconds, watchdog.maxRestarts)}
              </p>
            </div>

            <div className={CARD} data-auto-update-commands>
              <h3 className="break-words t-body font-semibold text-fg">{c.commandsTitle}</h3>
              <dl className="mt-3 grid gap-2">
                {[
                  [c.statusLabel, DATA.commands.status],
                  [c.rollbackLabel, DATA.commands.rollback],
                ].map(([label, command]) => (
                  <div key={command} className="flex min-w-0 flex-wrap items-baseline gap-x-2 gap-y-1">
                    <dt className="t-mono text-[11px] uppercase tracking-[0.08em] text-faint">{label}</dt>
                    <dd className="min-w-0">
                      <code data-auto-update-command={command} className={`${CHIP} inline-block max-w-full break-all text-brand-text`}>
                        {command}
                      </code>
                    </dd>
                  </div>
                ))}
              </dl>
              <p className="mt-3 break-words t-body-sm leading-[1.45] text-muted">{c.consoleNote(DATA.commands.statusPath, DATA.commands.statusScope)}</p>
              <code
                data-auto-update-endpoint
                className="mt-2 inline-block max-w-full break-all rounded border border-line bg-panel px-1.5 py-0.5 font-mono text-[11px] leading-[1.5] text-soft"
              >
                {`GET ${DATA.commands.statusPath}`}
              </code>
            </div>

            <div className="min-w-0 rounded-card border border-line bg-page p-5 sm:p-6" data-auto-update-limits>
              <h3 className="break-words t-body font-semibold text-fg">{c.limitsTitle}</h3>
              <ul className="mt-3 grid gap-3">
                {c.limits.map((limit) => (
                  <li key={limit.id} data-auto-update-limit={limit.id} className="min-w-0 border-t border-line pt-3 first:border-t-0 first:pt-0">
                    <h4 className="flex min-w-0 items-baseline gap-2 break-words t-body-sm font-semibold text-fg">
                      <span aria-hidden className="font-mono text-[11px] text-brand-text">!</span>
                      {limit.title}
                    </h4>
                    <p className="mt-1 break-words t-body-sm leading-[1.45] text-muted">
                      {typeof limit.body === 'function'
                        ? limit.body(DATA.security.keysSource, DATA.security.unknownKeyCode)
                        : limit.body}
                    </p>
                  </li>
                ))}
              </ul>
            </div>
          </div>
        </div>

        <p className="col-span-12 mt-8 flex flex-wrap items-baseline gap-x-2 gap-y-1 border-t border-line pt-5 t-mono text-[12px] leading-[1.5] text-faint">
          <span>{t.ui.source}</span>
          <span aria-hidden>·</span>
          <a
            href={`${REPO}/blob/main/${DATA.docs}`}
            target="_blank"
            rel="noreferrer"
            data-auto-update-docs
            className={`${LINK} break-words`}
          >
            {DATA.docs}
          </a>
        </p>
      </Container>
    </section>
  )
}
