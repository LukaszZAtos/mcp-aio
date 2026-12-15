import { Check, Languages, Palette, X } from 'lucide-react'
import { useEffect } from 'react'

import { LANGS, langLabel, t, type Lang } from '../lib/i18n'
import { THEMES, type ThemeId, themeDescription, themeName } from '../lib/theme'

interface SettingsModalProps {
  open: boolean
  theme: ThemeId
  lang: Lang
  onSelect: (theme: ThemeId) => void
  onSelectLang: (lang: Lang) => void
  onClose: () => void
}

/**
 * Settings → theme and language. Both choices are saved by `App` and applied to
 * <html>, so they cover every route, the login screen and the error screens.
 */
export function SettingsModal({ open, theme, lang, onSelect, onSelectLang, onClose }: SettingsModalProps) {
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
    <div className="fixed inset-0 z-[60] flex items-start justify-center overflow-y-auto bg-bg/60 p-4 sm:p-8">
      <div
        role="dialog"
        aria-modal="true"
        aria-label={t('settings.dialogLabel')}
        className="w-full max-w-3xl border-2 border-ph bg-glass-2 shadow-glow"
      >
        <div className="flex items-center justify-between gap-3 border-b-2 border-ph-faint px-4 py-3">
          <h2 className="flex items-center gap-2 text-lead uppercase tracking-wide text-ph">
            <Palette className="h-4 w-4" aria-hidden="true" />
            {t('settings.title')}
          </h2>
          <button
            type="button"
            autoFocus
            onClick={onClose}
            aria-label={t('settings.close')}
            className="cursor-pointer border-2 border-ph-faint p-1.5 text-ph-dim hover:border-ph hover:text-ph"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="space-y-3 p-4">
          <h3 className="flex items-center gap-2 text-body uppercase tracking-wide text-ph">
            <Languages className="h-4 w-4" aria-hidden="true" />
            {t('settings.languageHeading')}
          </h3>
          <p className="text-body text-ph-dim">{t('settings.languageHelp')}</p>
          <div
            className="grid grid-cols-1 gap-2 sm:grid-cols-2"
            role="radiogroup"
            aria-label={t('settings.languageGroup')}
          >
            {LANGS.map((entry) => {
              const active = entry.id === lang
              return (
                <button
                  key={entry.id}
                  type="button"
                  role="radio"
                  aria-checked={active}
                  lang={entry.id}
                  onClick={() => onSelectLang(entry.id)}
                  className={`flex cursor-pointer items-center justify-between gap-2 border-2 p-3 text-left ${
                    active ? 'border-ph bg-ph/10' : 'border-ph-faint hover:border-ph'
                  }`}
                >
                  <span className="min-w-0">
                    <span className="block text-body uppercase tracking-wide text-ph">{langLabel(entry.id)}</span>
                    <span className="block text-micro text-ph-dim">
                      {entry.id === 'pl'
                        ? t('settings.languagePlNote')
                        : entry.id === 'de'
                          ? t('settings.languageDeNote')
                          : entry.id === 'es'
                            ? t('settings.languageEsNote')
                            : entry.id === 'uk'
                              ? t('settings.languageUkNote')
                              : entry.id === 'fr'
                                ? t('settings.languageFrNote')
                                : t('settings.languageEnNote')}
                    </span>
                  </span>
                  {active && <Check className="h-4 w-4 shrink-0 text-ph" aria-hidden="true" />}
                </button>
              )
            })}
          </div>
          <p className="text-micro text-ph-dim">
            {t('settings.languageCurrent', { name: langLabel(lang) })}
          </p>

          <h3 className="flex items-center gap-2 border-t-2 border-ph-faint pt-3 text-body uppercase tracking-wide text-ph">
            <Palette className="h-4 w-4" aria-hidden="true" />
            {t('settings.themeHeading')}
          </h3>
          <p className="text-body text-ph-dim">{t('settings.themeHelp')}</p>
          <div
            className="grid grid-cols-1 gap-2 sm:grid-cols-2 lg:grid-cols-4"
            role="radiogroup"
            aria-label={t('settings.themeGroup')}
          >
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
                    <span className="text-body uppercase tracking-wide text-ph">{themeName(entry.id)}</span>
                    {active && <Check className="h-4 w-4 text-ph" aria-hidden="true" />}
                  </span>
                  <span className="flex overflow-hidden border border-ph-faint" aria-hidden="true">
                    {entry.swatches.map((colour) => (
                      <span key={colour} className="h-6 flex-1" style={{ backgroundColor: colour }} />
                    ))}
                  </span>
                  <span className="text-micro text-ph-dim">{themeDescription(entry.id)}</span>
                </button>
              )
            })}
          </div>
          <p className="text-micro text-ph-dim">
            {t('settings.themeCurrent', { name: themeName(theme) })}
          </p>
        </div>
      </div>
    </div>
  )
}
