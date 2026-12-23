import { useRef, type KeyboardEvent } from 'react'

import type { HostConfig } from '../connect-types'
import { useLazyCopy } from '../i18n/useLazyCopy'
import { cx } from '../lib/cx'

type Props = {
  hosts: HostConfig[]
  activeId: string
  onSelect: (id: string) => void
}

/* Host tabs with arrow-key movement and a roving tab stop. */
export function HostTabs({ hosts, activeId, onSelect }: Props) {
  const lazy = useLazyCopy()
  const refs = useRef<(HTMLButtonElement | null)[]>([])
  if (!lazy) return null
  const onKey = (e: KeyboardEvent<HTMLButtonElement>, i: number) => {
    const d = e.key === 'ArrowRight' || e.key === 'ArrowDown' ? 1 : e.key === 'ArrowLeft' || e.key === 'ArrowUp' ? -1 : 0
    let next: number | null = null
    if (d) next = (i + d + hosts.length) % hosts.length
    else if (e.key === 'Home') next = 0
    else if (e.key === 'End') next = hosts.length - 1
    if (next === null) return
    e.preventDefault()
    const target = hosts[next]
    if (!target) return
    onSelect(target.id)
    refs.current[next]?.focus()
  }
  return (
    <div role="tablist" aria-label={lazy.connect.hosts.tablistAria} className="mt-5 flex flex-wrap gap-1.5">
      {hosts.map((h, i) => {
        const on = h.id === activeId
        return (
          <button
            key={h.id}
            ref={(el) => {
              refs.current[i] = el
            }}
            id={`host-tab-${h.id}`}
            type="button"
            role="tab"
            aria-selected={on}
            aria-controls={`host-panel-${h.id}`}
            tabIndex={on ? 0 : -1}
            onClick={() => onSelect(h.id)}
            onKeyDown={(e) => onKey(e, i)}
            className={cx(
              'inline-flex min-h-10 items-center rounded-full border px-3 t-mono transition-colors',
              on ? 'border-brand/50 bg-brand text-on-brand' : 'border-line-strong bg-raised text-muted hover:text-fg',
            )}
          >
            {h.label}
          </button>
        )
      })}
    </div>
  )
}
