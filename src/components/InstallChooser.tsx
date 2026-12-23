import { useState } from 'react'

import { REPO } from '../content'
import { useI18n } from '../i18n'
import { useLazyCopy } from '../i18n/useLazyCopy'
import {
  INSTALL_ENDPOINT,
  INSTALL_GATEWAY_TOOLS,
  INSTALL_HOSTS,
  INSTALL_LOCAL_STDIO,
  type InstallHostId,
} from '../install-chooser-data'
import { cx } from '../lib/cx'
import { CopyButton } from './CopyButton'

const LINK = 'underline decoration-line-strong underline-offset-4 hover:text-brand-text'

/* Install chooser: one radio list of hosts, and the exact config/command,
   paths, endpoint, steps and working line for the selected host. On a phone
   the radio list is one column; code blocks scroll sideways inside the panel. */
export function InstallChooser() {
  const { t } = useI18n()
  const lazy = useLazyCopy()
  const [activeId, setActiveId] = useState(INSTALL_HOSTS[0]?.id ?? '')
  if (!lazy) return null
  const c = lazy.install.chooser
  const active = INSTALL_HOSTS.find((host) => host.id === activeId) ?? INSTALL_HOSTS[0]!
  const copy = c.hosts[active.id as InstallHostId]
  const tools = INSTALL_GATEWAY_TOOLS.join(', ')
  const configFile = active.paths[0] ?? 'config'
  const docHref = `${REPO}/blob/main/${active.docPath}`

  return (
    <div
      id="install-chooser"
      data-install-chooser
      className="col-span-12 mt-10 min-w-0 rounded-card border border-line-strong bg-panel p-5 sm:p-6"
    >
      <div className="flex min-w-0 flex-wrap items-baseline justify-between gap-x-4 gap-y-1">
        <p className="t-mono text-[12px] uppercase tracking-[0.08em] text-brand-text">{c.eyebrow}</p>
        <p className="t-mono text-[12px] text-faint" data-install-host-count>
          {c.hostCount(INSTALL_HOSTS.length)}
        </p>
      </div>
      <h3 className="mt-2 max-w-[52ch] break-words t-h3 text-fg">{c.title}</h3>
      <p className="mt-2 max-w-[86ch] break-words t-body-sm leading-[1.45] text-muted">{c.sub}</p>

      <dl className="mt-4 grid min-w-0 gap-2 border-t border-line pt-4 sm:grid-cols-2">
        <div className="min-w-0">
          <dt className="t-mono text-[12px] text-faint">{c.endpointLabel}</dt>
          <dd className="mt-1 break-all t-mono text-[13px] leading-[1.45] text-brand-text">{INSTALL_ENDPOINT}</dd>
        </div>
        <div className="min-w-0">
          <dt className="t-mono text-[12px] text-faint">{c.localStdioLabel}</dt>
          <dd className="mt-1 break-all t-mono text-[13px] leading-[1.45] text-soft">{INSTALL_LOCAL_STDIO}</dd>
        </div>
      </dl>

      <fieldset className="mt-5 min-w-0 border-t border-line pt-4">
        <legend className="t-mono text-[12px] uppercase tracking-[0.08em] text-faint">{c.legend}</legend>
        <div className="mt-2 grid min-w-0 grid-cols-1 gap-1.5 sm:grid-cols-2 lg:grid-cols-4" data-install-host-list>
          {INSTALL_HOSTS.map((host) => {
            const on = host.id === active.id
            return (
              <label
                key={host.id}
                data-install-choice={host.id}
                className={cx(
                  'flex min-h-11 min-w-0 cursor-pointer items-center gap-2.5 rounded-[10px] border px-3 py-2 transition-colors focus-within:outline-2 focus-within:outline-offset-2 focus-within:outline-brand-text',
                  on
                    ? 'border-brand/50 bg-brand/10 text-fg'
                    : 'border-line-strong bg-page text-muted hover:text-fg',
                )}
              >
                <input
                  type="radio"
                  name="install-host"
                  value={host.id}
                  checked={on}
                  onChange={() => setActiveId(host.id)}
                  onKeyDown={(event) => {
                    if (event.key !== 'Enter') return
                    event.preventDefault()
                    setActiveId(host.id)
                  }}
                  className="size-4 shrink-0 accent-brand focus-visible:outline-none"
                />
                <span className="min-w-0 break-words t-body-sm font-medium leading-[1.3]">{host.label}</span>
              </label>
            )
          })}
        </div>
      </fieldset>

      <div
        role="region"
        aria-label={c.panelAria(active.label)}
        data-install-panel={active.id}
        className="mt-5 min-w-0 border-t border-line pt-5"
      >
        <div className="flex min-w-0 flex-wrap items-baseline justify-between gap-x-4 gap-y-1">
          <h4 className="break-words t-body font-semibold text-fg">{active.label}</h4>
          <a href={docHref} target="_blank" rel="noreferrer" className={`${LINK} min-w-0 break-words t-mono text-[12px]`}>
            {c.docsLabel} · {active.docPath}
          </a>
        </div>

        <div className="mt-3 min-w-0" data-install-paths>
          <p className="t-mono text-[12px] uppercase tracking-[0.08em] text-faint">{c.configPathLabel}</p>
          <ul className="mt-1.5 grid min-w-0 gap-1">
            {active.paths.map((path) => (
              <li key={path} className="min-w-0 break-all t-mono text-[13px] leading-[1.45] text-soft">
                {path}
              </li>
            ))}
          </ul>
        </div>

        <div className="mt-4 grid min-w-0 gap-4" data-install-blocks>
          <div className="relative min-w-0" data-install-block="config">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <p className="min-w-0 break-all t-mono text-[12px] leading-[1.45] text-faint">
                {c.configBlockLabel} · {configFile}
              </p>
              <CopyButton
                key={`${active.id}-config`}
                text={active.config}
                ariaLabel={c.copyAria(active.label, c.configBlockLabel)}
                className="shrink-0"
              />
            </div>
            <pre
              tabIndex={0}
              role="region"
              aria-label={c.blockAria(active.label, c.configBlockLabel)}
              className="scrollbar-thin mt-2 max-w-full overflow-x-auto rounded-[10px] bg-page px-3 py-3 t-mono text-[13px] leading-[1.7] whitespace-pre text-soft ring-1 ring-inset ring-line"
            >
              {active.config}
            </pre>
          </div>

          {active.commands.map((command) => (
            <div key={command.id} className="relative min-w-0" data-install-block={command.id}>
              <div className="flex flex-wrap items-center justify-between gap-2">
                <p className="min-w-0 break-all t-mono text-[12px] leading-[1.45] text-faint">
                  {c.commandBlockLabel} · {command.file}
                </p>
                <CopyButton
                  key={`${active.id}-${command.id}`}
                  text={command.code}
                  ariaLabel={c.copyAria(active.label, c.commandBlockLabel)}
                  className="shrink-0"
                />
              </div>
              <pre
                tabIndex={0}
                role="region"
                aria-label={c.blockAria(active.label, `${c.commandBlockLabel} ${command.file}`)}
                className="scrollbar-thin mt-2 max-w-full overflow-x-auto rounded-[10px] bg-page px-3 py-3 t-mono text-[13px] leading-[1.7] whitespace-pre text-soft ring-1 ring-inset ring-line"
              >
                {command.code}
              </pre>
            </div>
          ))}
        </div>

        <dl className="mt-4 grid min-w-0 gap-2 border-t border-line pt-4" data-install-success>
          <div className="min-w-0">
            <dt className="t-mono text-[12px] uppercase tracking-[0.08em] text-faint">{c.successLabel}</dt>
            <dd className="mt-1 break-words rounded-[10px] bg-page px-3 py-2 t-mono text-[13px] leading-[1.5] text-brand-text ring-1 ring-inset ring-line">
              {c.success(active.label, tools)}
            </dd>
          </div>
        </dl>

        <div className="mt-4 grid min-w-0 gap-5 border-t border-line pt-4 lg:grid-cols-12" data-install-steps>
          <div className="min-w-0 lg:col-span-7">
            <h5 className="t-mono text-[12px] uppercase tracking-[0.08em] text-faint">{c.stepsLabel}</h5>
            <ol className="mt-2 grid gap-2">
              {copy.steps.map((step, index) => (
                <li key={step} className="grid grid-cols-[1.8rem_minmax(0,1fr)] gap-2 t-body-sm leading-[1.45] text-soft">
                  <span aria-hidden className="font-mono text-[12px] text-brand-text">
                    {String(index + 1).padStart(2, '0')}
                  </span>
                  <span className="min-w-0 break-words">{step}</span>
                </li>
              ))}
            </ol>
          </div>
          <div className="min-w-0 lg:col-span-5">
            {copy.note ? (
              <p className="break-words rounded-[10px] border border-line bg-page p-3 t-body-sm leading-[1.45] text-muted" data-install-note>
                {copy.note}
              </p>
            ) : null}
            <p className="mt-3 t-mono text-[12px] leading-[1.5] text-faint">
              {t.ui.source} ·{' '}
              <a href={docHref} target="_blank" rel="noreferrer" className={`${LINK} break-words`}>
                {active.docPath}
              </a>
            </p>
          </div>
        </div>
      </div>

      <p className="mt-4 max-w-[86ch] break-words t-mono text-[12px] leading-[1.5] text-faint">{c.sourceNote}</p>
    </div>
  )
}
