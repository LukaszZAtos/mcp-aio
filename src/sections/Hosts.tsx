import { useState } from 'react'

import { Container } from '../components/Container'
import { Check, Copy } from '../components/icons-extra'
import { SectionHeading } from '../components/SectionHeading'
import { useI18n } from '../i18n'
import { useLazyCopy } from '../i18n/useLazyCopy'
import hostsCatalog from '../hosts.generated.json'

type HostEntry = { id: string; name: string; configPath: string; docPath: string; config: string }
type HostsCatalog = { counts: { hosts: number }; hosts: HostEntry[] }

const HOSTS = (hostsCatalog as HostsCatalog).hosts

/*
  Layout: list. Every supported host comes from the generated catalogue with
  its name, localized one-line description, config path and exact config block.
  OAuth is the default; each block can be copied with a keyboard-reachable
  button that reports copied and failed states.
*/
export function Hosts() {
  const { lang } = useI18n()
  const lazy = useLazyCopy()
  const [states, setStates] = useState<Record<string, 'copied' | 'failed' | undefined>>({})

  if (!lazy) {
    return <section id="hosts" className="scroll-mt-24 band-panel rhythm-mid" aria-busy="true" />
  }

  const copy = lazy.hosts
  const descriptions = copy.descriptions as Record<string, string | undefined>

  async function handleCopy(host: HostEntry) {
    try {
      if (!navigator.clipboard?.writeText) throw new Error('clipboard unavailable')
      await navigator.clipboard.writeText(host.config)
      setStates((prev) => ({ ...prev, [host.id]: 'copied' }))
    } catch {
      setStates((prev) => ({ ...prev, [host.id]: 'failed' }))
    }
  }

  return (
    <section id="hosts" className="scroll-mt-24 band-panel rhythm-mid" aria-labelledby="hosts-title" data-hosts lang={lang}>
      <Container>
        <SectionHeading id="hosts-title" eyebrow={copy.eyebrow} title={copy.title} sub={copy.sub} />

        <p className="col-span-12 mt-6 t-mono text-faint" data-hosts-count>
          {copy.count(HOSTS.length)}
        </p>

        {HOSTS.length === 0 ? (
          <p role="status" className="col-span-12 mt-6 max-w-[70ch] border-t border-line py-8 t-body-sm text-muted">
            {copy.empty}
          </p>
        ) : (
          <ul className="col-span-12 mt-6 grid gap-4 lg:grid-cols-2" data-hosts-list>
            {HOSTS.map((host) => {
              const state = states[host.id]
              const action = state === 'copied' ? copy.copied : state === 'failed' ? copy.copyFailed : copy.copyLabel
              const status = state === 'copied' ? copy.copiedStatus(host.name) : state === 'failed' ? copy.failedStatus(host.name) : ''
              return (
                <li key={host.id} className="min-w-0 rounded-panel border border-line bg-raised p-5" data-host={host.id}>
                  <div className="flex min-w-0 flex-wrap items-start justify-between gap-3">
                    <div className="min-w-0 flex-1">
                      <h3 className="break-words t-body font-medium text-fg">{host.name}</h3>
                      <p className="mt-1 break-words t-body-sm leading-[1.45] text-muted [overflow-wrap:anywhere]">
                        {descriptions[host.id] ?? copy.descriptionFallback}
                      </p>
                    </div>
                    <button
                      type="button"
                      onClick={() => void handleCopy(host)}
                      aria-label={copy.copyAria(action, host.name)}
                      data-host-copy={host.id}
                      data-copy-state={state ?? 'idle'}
                      className="inline-flex min-h-11 shrink-0 items-center gap-1.5 rounded-control border border-line-strong bg-page px-3 py-2 t-mono text-muted transition-colors hover:text-fg focus-visible:ring-2 focus-visible:ring-brand/40 focus-visible:outline-none"
                    >
                      {state === 'copied' ? <Check aria-hidden className="size-3.5 text-brand-text" /> : <Copy aria-hidden className="size-3.5" />}
                      <span>{action}</span>
                    </button>
                  </div>
                  <p className="mt-3 break-words t-mono text-[13px] leading-[1.5] text-faint [overflow-wrap:anywhere]">
                    <span>{copy.configPath}: </span>
                    <span className="text-muted">{host.configPath}</span>
                  </p>
                  <pre
                    tabIndex={0}
                    className="mt-3 max-w-full whitespace-pre-wrap break-words rounded-control border border-line bg-panel p-3 t-mono text-[13px] leading-[1.5] text-fg [overflow-wrap:anywhere] focus-visible:ring-2 focus-visible:ring-brand/40 focus-visible:outline-none"
                  >
                    <code>{host.config}</code>
                  </pre>
                  <p role="status" className="sr-only">
                    {status}
                  </p>
                </li>
              )
            })}
          </ul>
        )}

        <p className="col-span-12 mt-8 break-words t-mono leading-[1.5] text-faint">
          {copy.source} · console/src/lib/agent-panel.ts · console/agent-env-mcp-server/src/setup-installer.ts
        </p>
      </Container>
    </section>
  )
}
