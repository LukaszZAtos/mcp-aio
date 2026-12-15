import type { HostConfig } from '../connect-types'
import { CopyButton } from './CopyButton'

/* One host's ready config snippets, copied byte-for-byte from console/docs/hosts. */
export function HostConfigPanel({ host }: { host: HostConfig }) {
  return (
    <div id={`host-panel-${host.id}`} role="tabpanel" aria-labelledby={`host-tab-${host.id}`} className="mt-4 min-w-0">
      {host.options.map((opt, i) => (
        <div key={opt.label} className={i > 0 ? 'mt-5' : undefined}>
          <p className="t-mono text-[13px] leading-[1.45] break-words text-faint">{opt.label}</p>
          <div className="relative mt-1.5 min-w-0">
            <pre
              tabIndex={0}
              aria-label={`${host.label} configuration snippet`}
              className="scrollbar-thin overflow-x-auto rounded-[10px] bg-page px-3 pt-3 pb-11 t-mono leading-[1.7] whitespace-pre-wrap break-words text-soft ring-1 ring-inset ring-line"
            >
              {opt.code}
            </pre>
            <CopyButton text={opt.code} label="Copy config" className="absolute right-1.5 bottom-1.5" />
          </div>
        </div>
      ))}
      <p className="mt-2 max-w-[62ch] t-body-sm leading-[1.45] text-muted">{host.note}</p>
    </div>
  )
}
