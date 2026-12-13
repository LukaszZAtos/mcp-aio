import { KeyRound, Lock, ShieldCheck } from 'lucide-react'
import { type FormEvent, useState } from 'react'

import { apiRequest } from '../lib/api'
import { LANGS, t, type Lang } from '../lib/i18n'
import type { AuthStatusResponse, SessionInfo } from '../types'

interface AuthGateProps {
  status: AuthStatusResponse
  lang: Lang
  onSelectLang: (lang: Lang) => void
  onAuthenticated: (session: SessionInfo) => void
}

export function AuthGate({ status, lang, onSelectLang, onAuthenticated }: AuthGateProps) {
  const isFirstRunClaim = !status.configured
  const [passcode, setPasscode] = useState('')
  const [confirmPasscode, setConfirmPasscode] = useState('')
  const [submitting, setSubmitting] = useState(false)
  const [error, setError] = useState<string | null>(null)

  async function handleSubmit(e: FormEvent) {
    e.preventDefault()
    setError(null)

    if (isFirstRunClaim) {
      if (passcode.trim().length < 6) {
        setError(t('auth.errorShortPassword'))
        return
      }
      if (passcode !== confirmPasscode) {
        setError(t('auth.errorMismatch'))
        return
      }
    } else if (!passcode.trim()) {
      setError(t('auth.errorEmpty'))
      return
    }

    setSubmitting(true)
    try {
      if (isFirstRunClaim) {
        const res = await apiRequest<SessionInfo>('/api/auth/claim', {
          method: 'POST',
          body: { passcode },
          skipAuth: true,
        })
        onAuthenticated(res)
      } else {
        const res = await apiRequest<SessionInfo>('/api/auth/login', {
          method: 'POST',
          body: { credential: passcode },
          skipAuth: true,
        })
        onAuthenticated(res)
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : t('auth.errorGeneric'))
    } finally {
      setSubmitting(false)
    }
  }

  return (
    <main className="flex min-h-screen flex-col items-center justify-center bg-void px-4 py-12 text-ph">
      {/* The switch works here too: the login screen is part of the product. */}
      <div className="mb-3 flex w-full max-w-md justify-end gap-1" role="group" aria-label={t('settings.languageGroup')}>
        {LANGS.map((entry) => (
          <button
            key={entry.id}
            type="button"
            lang={entry.id}
            aria-pressed={entry.id === lang}
            onClick={() => onSelectLang(entry.id)}
            className={`min-h-9 cursor-pointer border-2 px-2.5 text-micro uppercase ${
              entry.id === lang
                ? 'border-ph bg-ph text-ph-ink [text-shadow:none]'
                : 'border-ph-faint text-ph-dim hover:border-ph hover:text-ph'
            }`}
          >
            {entry.id.toUpperCase()}
          </button>
        ))}
      </div>
      <div className="tube phosphor w-full max-w-md">
        <div className="tube-content flex flex-col gap-3 p-8">
        <div className="mb-1 flex items-center gap-2 text-body text-ph-dim">
          <span>{isFirstRunClaim ? t('auth.firstRun') : t('auth.login')}</span>
          <span className="leader" aria-hidden="true" />
          <span className="inline-flex items-center text-ph">
            {isFirstRunClaim ? <ShieldCheck className="h-5 w-5" /> : <Lock className="h-5 w-5" />}
          </span>
        </div>

        <h1 className="m-0 text-title uppercase tracking-wide">MCP-AIO</h1>
        <p className="m-0 text-body text-ph-dim">{t('auth.subtitle')}</p>

        <h2 className="m-0 mt-3 text-lead">
          {isFirstRunClaim ? t('auth.firstRunTitle') : t('auth.loginTitle')}
        </h2>
        <p className="m-0 mb-2 text-body text-ph-dim">
          {isFirstRunClaim
            ? t('auth.firstRunHelp')
            : status.envTokenConfigured
              ? t('auth.envTokenHelp')
              : t('auth.loginHelp')}
        </p>

        <form onSubmit={handleSubmit} className="space-y-4">
          <div>
            <label htmlFor="auth-credential" className="mb-1.5 block text-body text-ph">
              {isFirstRunClaim ? t('auth.newPasswordLabel') : t('auth.credentialLabel')}
            </label>
            <div className="relative">
              <input
                id="auth-credential"
                type="password"
                autoComplete={isFirstRunClaim ? 'new-password' : 'current-password'}
                value={passcode}
                onChange={(e) => setPasscode(e.target.value)}
                placeholder={
                  isFirstRunClaim ? t('auth.newPasswordPlaceholder') : t('auth.credentialPlaceholder')
                }
                className="w-full border-2 border-ph-faint bg-void px-3 py-2 text-body text-ph placeholder:text-ph-faint focus:border-ph focus:outline-none"
              />
              <KeyRound className="pointer-events-none absolute right-3 top-2.5 h-4 w-4 text-ph-faint" />
            </div>
          </div>

          {isFirstRunClaim && (
            <div>
              <label htmlFor="auth-confirm" className="mb-1.5 block text-body text-ph">
                {t('auth.confirmLabel')}
              </label>
              <input
                id="auth-confirm"
                type="password"
                autoComplete="new-password"
                value={confirmPasscode}
                onChange={(e) => setConfirmPasscode(e.target.value)}
                placeholder={t('auth.confirmPlaceholder')}
                className="w-full border-2 border-ph-faint bg-void px-3 py-2 text-body text-ph placeholder:text-ph-faint focus:border-ph focus:outline-none"
              />
            </div>
          )}

          {error && (
            <div role="alert" className="border-2 border-danger bg-danger/40 p-3 text-body text-ink">
              {error}
            </div>
          )}

          <button
            type="submit"
            disabled={submitting}
            className="focus-ring w-full cursor-pointer bg-ph px-4 py-2 text-lead uppercase text-ph-ink [text-shadow:none] transition-colors hover:brightness-110 disabled:cursor-not-allowed disabled:grayscale disabled:cursor-not-allowed"
          >
            {submitting
              ? t('auth.submitting')
              : isFirstRunClaim
                ? t('auth.submitFirstRun')
                : t('auth.submitLogin')}
          </button>
        </form>

        <div className="mt-4 space-y-1 border-t-2 border-ph-faint pt-3 text-micro text-ph-dim">
          <p>{t('auth.securityNote')}</p>
        </div>
        </div>
        <div className="tube-layer tube-scanlines" aria-hidden="true" />
        <div className="tube-layer tube-vignette" aria-hidden="true" />
      </div>
    </main>
  )
}
