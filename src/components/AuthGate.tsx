import { KeyRound, Lock, ShieldCheck } from 'lucide-react'
import { type FormEvent, useState } from 'react'

import { apiRequest } from '../lib/api'
import type { AuthStatusResponse, SessionInfo } from '../types'

interface AuthGateProps {
  status: AuthStatusResponse
  onAuthenticated: (session: SessionInfo) => void
}

export function AuthGate({ status, onAuthenticated }: AuthGateProps) {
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
        setError('Hasło operatora musi zawierać co najmniej 6 znaków.')
        return
      }
      if (passcode !== confirmPasscode) {
        setError('Podane hasła nie są identyczne.')
        return
      }
    } else if (!passcode.trim()) {
      setError('Wprowadź hasło operatora lub aktywny token dostępowy.')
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
      setError(err instanceof Error ? err.message : 'Nie udało się uwierzytelnić sesji.')
    } finally {
      setSubmitting(false)
    }
  }

  return (
    <div className="flex min-h-screen flex-col items-center justify-center bg-void px-4 py-12 text-ph">
      <div className="tube phosphor w-full max-w-md">
        <div className="tube-content flex flex-col gap-3 p-8">
        <div className="mb-1 flex items-center gap-2 text-body text-ph-dim">
          <span>{isFirstRunClaim ? 'PIERWSZE URUCHOMIENIE' : 'AUTORYZACJA'}</span>
          <span className="leader" aria-hidden="true" />
          <span className="inline-flex items-center text-ph">
            {isFirstRunClaim ? <ShieldCheck className="h-5 w-5" /> : <Lock className="h-5 w-5" />}
          </span>
        </div>

        <h1 className="m-0 text-title uppercase tracking-wide">MCP-AIO</h1>
        <p className="m-0 text-body text-ph-dim">
          Środowisko pracy, narzędzi i ewolucji agentów AI
        </p>

        <h2 className="m-0 mt-3 text-lead">
          {isFirstRunClaim ? 'Pierwsze uruchomienie — utwórz hasło operatora' : 'Autoryzacja konsoli operatora'}
        </h2>
        <p className="m-0 mb-2 text-body text-ph-dim">
          {isFirstRunClaim
            ? 'Ustaw hasło administratora dla lokalnego środowiska MCP-AIO. Zostanie ono bezpiecznie zahaszowane po stronie serwera (scrypt), a token sesji pozostanie wyłącznie w pamięci przeglądarki.'
            : status.envTokenConfigured
              ? 'Środowisko wymaga podania skonfigurowanego tokenu AGENT_ENV_UI_TOKEN lub wydanego tokenu agentowego (aenv_...).'
              : 'Zaloguj się hasłem operatora lub tokenem o ograniczonych uprawnieniach (aenv_...).'}
        </p>

        <form onSubmit={handleSubmit} className="space-y-4">
          <div>
            <label htmlFor="auth-credential" className="mb-1.5 block text-body text-ph">
              {isFirstRunClaim ? 'Nowe hasło operatora (min. 6 znaków)' : 'Hasło operatora lub token Bearer'}
            </label>
            <div className="relative">
              <input
                id="auth-credential"
                type="password"
                autoComplete={isFirstRunClaim ? 'new-password' : 'current-password'}
                value={passcode}
                onChange={(e) => setPasscode(e.target.value)}
                placeholder={isFirstRunClaim ? 'Wprowadź silne hasło…' : 'Hasło lub aenv_…'}
                className="w-full border-2 border-ph-faint bg-void px-3 py-2 text-body text-ph placeholder:text-ph-faint focus:border-ph focus:outline-none"
              />
              <KeyRound className="pointer-events-none absolute right-3 top-2.5 h-4 w-4 text-ph-faint" />
            </div>
          </div>

          {isFirstRunClaim && (
            <div>
              <label htmlFor="auth-confirm" className="mb-1.5 block text-body text-ph">
                Potwierdź hasło operatora
              </label>
              <input
                id="auth-confirm"
                type="password"
                autoComplete="new-password"
                value={confirmPasscode}
                onChange={(e) => setConfirmPasscode(e.target.value)}
                placeholder="Powtórz hasło…"
                className="w-full border-2 border-ph-faint bg-void px-3 py-2 text-body text-ph placeholder:text-ph-faint focus:border-ph focus:outline-none"
              />
            </div>
          )}

          {error && (
            <div role="alert" className="border-2 border-red-800 bg-red-950/40 p-3 text-body text-red-400">
              {error}
            </div>
          )}

          <button
            type="submit"
            disabled={submitting}
            className="focus-ring w-full cursor-pointer bg-ph px-4 py-2 text-lead uppercase text-ph-ink [text-shadow:none] transition-colors hover:brightness-110 disabled:cursor-not-allowed disabled:opacity-50"
          >
            {submitting
              ? 'Weryfikacja…'
              : isFirstRunClaim
                ? 'Zapisz hasło i otwórz środowisko'
                : 'Otwórz konsolę operatora'}
          </button>
        </form>

        <div className="mt-4 space-y-1 border-t-2 border-ph-faint pt-3 text-micro text-ph-dim">
          <p>Zabezpieczenia aktywne: brak zapisu tokenów w localStorage · weryfikacja po stronie serwera · redakcja sekretów.</p>
        </div>
        </div>
        <div className="tube-layer tube-scanlines" aria-hidden="true" />
        <div className="tube-layer tube-vignette" aria-hidden="true" />
      </div>
    </div>
  )
}
