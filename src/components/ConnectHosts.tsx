import { useState } from 'react'

import { CONNECT_FACTS, HOSTS } from '../connect-content'
import { REPO } from '../content'
import { useI18n } from '../i18n'
import { useLazyCopy } from '../i18n/useLazyCopy'
import { ConnectEndpoint } from './ConnectEndpoint'
import { HostConfigPanel } from './HostConfigPanel'
import { HostTabs } from './HostTabs'

const LINK = 'underline decoration-line-strong underline-offset-4 hover:text-brand-text'

/* Left half of the connect block: six host tabs, exact configs and their docs. */
export function ConnectHosts() {
  const { t } = useI18n()
  const lazy = useLazyCopy()
  const [activeId, setActiveId] = useState(HOSTS[0]?.id ?? '')
  if (!lazy) return null
  const hosts = lazy.connect.hosts
  const active = HOSTS.find((h) => h.id === activeId) ?? HOSTS[0]!

  return (
    <div className="min-w-0">
      <h3 className="t-body font-semibold text-fg">{hosts.title}</h3>
      <p className="mt-1 max-w-[62ch] t-body-sm leading-[1.45] text-muted">
        {hosts.introPrefix}{' '}
        <a href={hosts.readme.href} target="_blank" rel="noreferrer" className={LINK}>
          {hosts.readme.label}
        </a>
        {hosts.introSuffix}
      </p>

      <ConnectEndpoint />
      <HostTabs hosts={HOSTS} activeId={active.id} onSelect={setActiveId} />
      <HostConfigPanel host={active} />

      <p className="mt-4 t-mono text-[13px] leading-[1.5] break-words text-faint">
        {t.ui.source} ·{' '}
        <a href={hosts.readme.href} target="_blank" rel="noreferrer" className={LINK}>
          {hosts.readme.label}
        </a>{' '}
        ·{' '}
        <a href={`${REPO}/blob/main/console/docs/hosts/${active.doc}`} target="_blank" rel="noreferrer" className={LINK}>
          console/docs/hosts/{active.doc}
        </a>{' '}
        · {lazy.mcpApps.date} · commit {CONNECT_FACTS.hostsRef}
      </p>
    </div>
  )
}
