import type { HostConfig } from '../connect-types'
import { useLazyCopy } from '../i18n/useLazyCopy'
import { CopyButton } from './CopyButton'

/* One host's ready config snippets, copied byte-for-byte from console/docs/hosts. */
export function HostConfigPanel({ host }: { host: HostConfig }) {
  const lazy = useLazyCopy()
  if (!lazy) return null
  const hosts = lazy.connect.hosts
  const item = hosts.items[host.id as keyof typeof hosts.items]
  const optionLabels = item?.options as Record<string, string> | undefined
  return (
    <div id={`host-panel-${host.id}`} role="tabpanel" aria-labelledby={`host-tab-${host.id}`} className="mt-4 min-w-0">
      {host.options.map((opt, i) => (
        <div key={opt.id} className={i > 0 ? 'mt-5' : undefined}>
          <p className="t-mono text-[13px] leading-[1.45] break-words text-faint">{optionLabels?.[opt.id] ?? opt.id}</p>
          <div className="relative mt-1.5 min-w-0">
            <pre
              tabIndex={0}
              role="region"
              aria-label={hosts.configAria(host.label)}
              className="scrollbar-thin overflow-x-auto rounded-[10px] bg-page px-3 pt-3 pb-11 t-mono leading-[1.7] whitespace-pre-wrap break-words text-soft ring-1 ring-inset ring-line"
            >
              {opt.code}
            </pre>
            <CopyButton
              text={opt.code}
              label={hosts.copyConfig}
              ariaLabel={`${hosts.configAria(host.label)} · ${optionLabels?.[opt.id] ?? opt.id}`}
              className="absolute right-1.5 bottom-1.5"
            />
          </div>
        </div>
      ))}
      <p className="mt-2 max-w-[62ch] t-body-sm leading-[1.45] text-muted">{item?.note}</p>
    </div>
  )
}
