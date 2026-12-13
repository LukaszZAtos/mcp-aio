import { Check, Palette, X } from 'lucide-react'
import { useEffect } from 'react'

import { THEMES, type ThemeId, themeName } from '../lib/theme'

interface SettingsModalProps {
  open: boolean
  theme: ThemeId
  onSelect: (theme: ThemeId) => void
  onClose: () => void
}

/**
 * Ustawienia → Motyw. Eight choices, each a set of colour tokens in
 * `src/index.css`; the choice is saved by `App` and applied to <html>, so it
 * covers every route, the login screen and the error screens.
 */
export function SettingsModal({ open, theme, onSelect, onClose }: SettingsModalProps) {
  useEffect(() => {
    if (!open) return
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') onClose()
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [open, onClose])

  if (!open) return null

  return (
    <div className="fixed inset-0 z-[60] flex items-start justify-center overflow-y-auto bg-black/60 p-4 sm:p-8">
      <div
        role="dialog"
        aria-modal="true"
        aria-label="Ustawienia"
        className="w-full max-w-3xl border-2 border-ph bg-glass-2 shadow-glow"
      >
        <div className="flex items-center justify-between gap-3 border-b-2 border-ph-faint px-4 py-3">
          <h2 className="flex items-center gap-2 text-lead uppercase tracking-wide text-ph">
            <Palette className="h-4 w-4" aria-hidden="true" />
            Ustawienia — motyw
          </h2>
          <button
            type="button"
            autoFocus
            onClick={onClose}
            aria-label="Zamknij ustawienia"
            className="cursor-pointer border-2 border-ph-faint p-1.5 text-ph-dim hover:border-ph hover:text-ph"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="space-y-3 p-4">
          <p className="text-body text-ph-dim">
            Wybrany motyw działa na każdej trasie i po odświeżeniu. Zapisany jest w tej przeglądarce.
          </p>
          <div className="grid grid-cols-1 gap-2 sm:grid-cols-2 lg:grid-cols-4" role="radiogroup" aria-label="Motyw konsoli">
            {THEMES.map((entry) => {
              const active = entry.id === theme
              return (
                <button
                  key={entry.id}
                  type="button"
                  role="radio"
                  aria-checked={active}
                  onClick={() => onSelect(entry.id)}
                  className={`flex cursor-pointer flex-col gap-2 border-2 p-3 text-left ${
                    active ? 'border-ph bg-ph/10' : 'border-ph-faint hover:border-ph'
                  }`}
                >
                  <span className="flex items-center justify-between gap-2">
                    <span className="text-body uppercase tracking-wide text-ph">{entry.name}</span>
                    {active && <Check className="h-4 w-4 text-ph" aria-hidden="true" />}
                  </span>
                  <span className="flex overflow-hidden border border-ph-faint" aria-hidden="true">
                    {entry.swatches.map((colour) => (
                      <span key={colour} className="h-6 flex-1" style={{ backgroundColor: colour }} />
                    ))}
                  </span>
                  <span className="text-micro text-ph-dim">{entry.description}</span>
                </button>
              )
            })}
          </div>
          <p className="text-micro text-ph-dim">
            Aktualny motyw: <span className="text-ph">{themeName(theme)}</span>. Każdy motyw utrzymuje tekst i akcent
            na tle na poziomie co najmniej 4,5:1 (kontrast WCAG AA).
          </p>
        </div>
      </div>
    </div>
  )
}
