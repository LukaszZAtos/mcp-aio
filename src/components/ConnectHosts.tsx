import { useState } from 'react'

import { CONNECT_FACTS, HOSTS, HOSTS_DOCS } from '../connect-content'
import { ConnectEndpoint } from './ConnectEndpoint'
import { HostConfigPanel } from './HostConfigPanel'
import { HostTabs } from './HostTabs'

const LINK = 'underline decoration-line-strong underline-offset-4 hover:text-brand-text'
const REPO_BLOB = 'https://github.com/LukaszZAtos/mcp-aio/blob/main/console/docs/hosts'

/* Left half of the connect block: six host tabs, exact configs and their docs. */
export function ConnectHosts() {
  const [activeId, setActiveId] = useState(HOSTS[0].id)
  const active = HOSTS.find((h) => h.id === activeId) ?? HOSTS[0]

  return (
    <div className="min-w-0">
      <h3 className="t-body font-semibold text-fg">Pick your host</h3>
      <p className="mt-1 max-w-[62ch] t-body-sm leading-[1.45] text-muted">
        Six ready configs copied from{' '}
        <a href={HOSTS_DOCS.readme.href} target="_blank" rel="noreferrer" className={LINK}>
          {HOSTS_DOCS.readme.label}
        </a>
        . Export AENV_TOKEN with the mcp:call scope; the variable stays in the environment, never in the file.
      </p>

      <ConnectEndpoint />
      <HostTabs hosts={HOSTS} activeId={active.id} onSelect={setActiveId} />
      <HostConfigPanel host={active} />

      <p className="mt-4 t-mono text-[13px] leading-[1.5] break-words text-faint">
        source ·{' '}
        <a href={HOSTS_DOCS.readme.href} target="_blank" rel="noreferrer" className={LINK}>
          {HOSTS_DOCS.readme.label}
        </a>{' '}
        ·{' '}
        <a href={`${REPO_BLOB}/${active.doc}`} target="_blank" rel="noreferrer" className={LINK}>
          console/docs/hosts/{active.doc}
        </a>{' '}
        · {CONNECT_FACTS.date} · commit {CONNECT_FACTS.hostsRef}
      </p>
    </div>
  )
}
