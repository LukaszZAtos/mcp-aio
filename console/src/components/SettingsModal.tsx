import { Check, Languages, Palette, RefreshCw, X } from 'lucide-react'
import { useEffect, useRef, useState } from 'react'

import { apiRequest, ApiRequestError } from '../lib/api'
import { formatDate, LANGS, langLabel, t, type Lang } from '../lib/i18n'
import { THEMES, type ThemeId, themeDescription, themeName } from '../lib/theme'

interface AutoUpdateStatus {
  storage?: {
    status: 'ok' | 'low' | 'critical' | 'unknown'
    availableBytes: number | null
    totalBytes: number | null
  }
  enabled: boolean
  intervalHours: number
  branch: string
  state: {
    lastCheckAt: string | null
    lastResult: 'idle' | 'success' | 'failure' | 'rollback'
    reason: string | null
    foundSha: string | null
    currentSha: string | null
    nextCheckAt: string | null
    failedAttempts: number
  }
}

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
  const [autoUpdate, setAutoUpdate] = useState<AutoUpdateStatus | null>(null)
  const [autoUpdateError, setAutoUpdateError] = useState<'forbidden' | 'unavailable' | null>(null)

  const dialogRef = useRef<HTMLDivElement>(null)
  const onCloseRef = useRef(onClose)
  onCloseRef.current = onClose
  // Capture the trigger before React's autoFocus moves focus to the Close
  // button during the open commit, so Escape/Close returns focus to the opener.
  const openerRef = useRef<HTMLElement | null>(null)
  const wasOpenRef = useRef(false)
  if (open && !wasOpenRef.current) {
    openerRef.current = document.activeElement instanceof HTMLElement ? document.activeElement : null
  }
  wasOpenRef.current = open

  useEffect(() => {
    if (!open) return
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        onCloseRef.current()
        return
      }
      if (event.key !== 'Tab') return
      const root = dialogRef.current
      if (!root) return
      const focusable = Array.from(
        root.querySelectorAll<HTMLElement>(
          'a[href], button:not([disabled]), input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])',
        ),
      ).filter((el) => el.offsetParent !== null || el === document.activeElement)
      if (focusable.length === 0) {
        event.preventDefault()
        return
      }
      const first = focusable[0]
      const last = focusable[focusable.length - 1]
      const active = document.activeElement
      if (event.shiftKey) {
        if (active === first || !root.contains(active)) {
          event.preventDefault()
          last.focus()
        }
      } else if (active === last || !root.contains(active)) {
        event.preventDefault()
        first.focus()
      }
    }
    window.addEventListener('keydown', onKey)
    return () => {
      window.removeEventListener('keydown', onKey)
      const opener = openerRef.current
      openerRef.current = null
      if (opener && document.contains(opener)) opener.focus()
    }
  }, [open])

  useEffect(() => {
    if (!open) {
      // Clear admin data while hidden, before the next dialog can receive focus.
      setAutoUpdate(null)
      setAutoUpdateError(null)
      return
    }
    const controller = new AbortController()
    apiRequest<AutoUpdateStatus>('/api/system/auto-update', { signal: controller.signal })
      .then((status) => {
        if (!controller.signal.aborted) setAutoUpdate(status)
      })
      .catch((error: unknown) => {
        if (controller.signal.aborted) return
        const denied = error instanceof ApiRequestError && (error.status === 401 || error.status === 403)
        setAutoUpdateError(denied ? 'forbidden' : 'unavailable')
      })
    return () => {
      controller.abort()
    }
  }, [open])

  if (!open) return null
  const storage = autoUpdate?.storage
  const free = storage?.availableBytes
  const total = storage?.totalBytes
  const space = storage && storage.status !== 'unknown' && free != null && total != null && total > 0
    ? [
        new Intl.NumberFormat(lang, { style: 'unit', unit: free < 1e9 ? 'megabyte' : 'gigabyte', maximumFractionDigits: 2 })
          .format(free / (free < 1e9 ? 1e6 : 1e9)),
        new Intl.NumberFormat(lang, { style: 'percent', maximumFractionDigits: 1 }).format(free / total),
      ].join(' · ')
    : t('settings.storageUnknown')
  const resultLabel = (result: AutoUpdateStatus['state']['lastResult']): string =>
    result === 'success'
      ? t('settings.autoUpdateResultSuccess')
      : result === 'failure'
        ? t('settings.autoUpdateResultFailure')
        : result === 'rollback'
          ? t('settings.autoUpdateResultRollback')
          : t('settings.autoUpdateResultIdle')
  const shortSha = (sha: string | null): string => (sha ? sha.slice(0, 12) : '—')
  const dateOrDash = (iso: string | null): string => (iso ? formatDate(iso) : '—')

  return (
    <div className="fixed inset-0 z-[60] flex items-start justify-center overflow-y-auto bg-bg/60 p-4 sm:p-8">
      <div
        ref={dialogRef}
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
            className="inline-flex h-8 w-8 cursor-pointer items-center justify-center border-2 border-ph-faint p-1.5 text-ph-dim hover:border-ph hover:text-ph"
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
                  data-lang-option={entry.id}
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

          <h3 className="flex items-center gap-2 border-t-2 border-ph-faint pt-3 text-body uppercase tracking-wide text-ph">
            <RefreshCw className="h-4 w-4" aria-hidden="true" />
            {t('settings.autoUpdateHeading')}
          </h3>
          <p className="text-body text-ph-dim">
            {t('settings.autoUpdateHelp', {
              branch: autoUpdate?.branch ?? 'main',
              hours: String(autoUpdate?.intervalHours ?? 12),
            })}
          </p>
          {autoUpdateError ? (
            <p className="text-body text-ph-dim" role="status">
              {autoUpdateError === 'forbidden' ? t('settings.autoUpdateForbidden') : t('settings.autoUpdateUnavailable')}
            </p>
          ) : !autoUpdate ? (
            <p className="text-body text-ph-dim" role="status">
              {t('settings.autoUpdateLoading')}
            </p>
          ) : (
            <dl className="grid grid-cols-1 gap-x-4 gap-y-1 text-body sm:grid-cols-2">
              {storage && (
                <>
                  <dt className="text-ph-dim">{t('settings.storageFree')}</dt>
                  <dd role="status" className={storage.status === 'critical' ? 'text-danger' : storage.status === 'low' ? 'text-warn' : 'text-ph'}>
                    {space}
                    {storage.status === 'critical' && <strong className="block">{t('settings.storageCritical')}</strong>}
                    {storage.status === 'low' && <strong className="block">{t('settings.storageLow')}</strong>}
                  </dd>
                </>
              )}
              <dt className="text-ph-dim">{t('settings.autoUpdateState')}</dt>
              <dd className="text-ph">
                {autoUpdate.enabled ? t('settings.autoUpdateEnabled') : t('settings.autoUpdateDisabled')}
              </dd>
              <dt className="text-ph-dim">{t('settings.autoUpdateLastCheck')}</dt>
              <dd className="text-ph">{dateOrDash(autoUpdate.state.lastCheckAt)}</dd>
              <dt className="text-ph-dim">{t('settings.autoUpdateResult')}</dt>
              <dd className="text-ph">{resultLabel(autoUpdate.state.lastResult)}</dd>
              <dt className="text-ph-dim">{t('settings.autoUpdateFound')}</dt>
              <dd className="font-mono text-ph">{shortSha(autoUpdate.state.foundSha)}</dd>
              <dt className="text-ph-dim">{t('settings.autoUpdateCurrent')}</dt>
              <dd className="font-mono text-ph">{shortSha(autoUpdate.state.currentSha)}</dd>
              <dt className="text-ph-dim">{t('settings.autoUpdateNext')}</dt>
              <dd className="text-ph">{dateOrDash(autoUpdate.state.nextCheckAt)}</dd>
              {autoUpdate.state.reason && (
                <>
                  <dt className="text-ph-dim">{t('settings.autoUpdateReason')}</dt>
                  <dd className="text-ph">{autoUpdate.state.reason}</dd>
                </>
              )}
              {autoUpdate.state.failedAttempts > 0 && (
                <>
                  <dt className="text-ph-dim">{t('settings.autoUpdateAttempts')}</dt>
                  <dd className="text-ph">{autoUpdate.state.failedAttempts}</dd>
                </>
              )}
            </dl>
          )}
        </div>
      </div>
    </div>
  )
}
