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
    <div className="min-h-screen bg-slate-50 dark:bg-[#0B0F17] text-slate-900 dark:text-slate-100 flex flex-col justify-center items-center px-4 py-12">
      <div className="w-full max-w-md bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800 rounded-lg p-8">
        <div className="flex items-center gap-3 mb-6">
          <div className="w-10 h-10 rounded-md bg-blue-600/10 text-blue-600 dark:text-blue-400 flex items-center justify-center shrink-0">
            {isFirstRunClaim ? <ShieldCheck className="w-5 h-5" /> : <Lock className="w-5 h-5" />}
          </div>
          <div>
            <h1 className="text-lg font-bold tracking-tight">MCP-AIO</h1>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              Środowisko pracy, narzędzi i ewolucji agentów AI
            </p>
          </div>
        </div>

        <h2 className="text-base font-semibold mb-2">
          {isFirstRunClaim ? 'Pierwsze uruchomienie — utwórz hasło operatora' : 'Autoryzacja konsoli operatora'}
        </h2>
        <p className="text-sm text-slate-600 dark:text-slate-400 mb-6">
          {isFirstRunClaim
            ? 'Ustaw hasło administratora dla lokalnego środowiska MCP-AIO. Zostanie ono bezpiecznie zahaszowane po stronie serwera (scrypt), a token sesji pozostanie wyłącznie w pamięci przeglądarki.'
            : status.envTokenConfigured
              ? 'Środowisko wymaga podania skonfigurowanego tokenu AGENT_ENV_UI_TOKEN lub wydanego tokenu agentowego (aenv_...).'
              : 'Zaloguj się hasłem operatora lub tokenem o ograniczonych uprawnieniach (aenv_...).'}
        </p>

        <form onSubmit={handleSubmit} className="space-y-4">
          <div>
            <label htmlFor="auth-credential" className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1.5">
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
                className="w-full px-3.5 py-2.5 text-sm rounded-md bg-slate-50 dark:bg-[#0B0F17] border border-slate-300 dark:border-slate-700 text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-blue-500"
              />
              <KeyRound className="w-4 h-4 text-slate-400 absolute right-3 top-3 pointer-events-none" />
            </div>
          </div>

          {isFirstRunClaim && (
            <div>
              <label htmlFor="auth-confirm" className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1.5">
                Potwierdź hasło operatora
              </label>
              <input
                id="auth-confirm"
                type="password"
                autoComplete="new-password"
                value={confirmPasscode}
                onChange={(e) => setConfirmPasscode(e.target.value)}
                placeholder="Powtórz hasło…"
                className="w-full px-3.5 py-2.5 text-sm rounded-md bg-slate-50 dark:bg-[#0B0F17] border border-slate-300 dark:border-slate-700 text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-blue-500"
              />
            </div>
          )}

          {error && (
            <div role="alert" className="p-3 rounded-md bg-red-50 dark:bg-red-950/40 border border-red-200 dark:border-red-900 text-xs text-red-700 dark:text-red-300">
              {error}
            </div>
          )}

          <button
            type="submit"
            disabled={submitting}
            className="w-full py-2.5 px-4 rounded-md text-sm font-medium text-white bg-blue-600 hover:bg-blue-500 disabled:opacity-50 transition-colors cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-500"
          >
            {submitting
              ? 'Weryfikacja…'
              : isFirstRunClaim
                ? 'Zapisz hasło i otwórz środowisko'
                : 'Otwórz konsolę operatora'}
          </button>
        </form>

        <div className="mt-6 pt-4 border-t border-slate-200 dark:border-slate-800 text-xs text-slate-500 dark:text-slate-400 space-y-1">
          <p>Zabezpieczenia aktywne: brak zapisu tokenów w localStorage · weryfikacja po stronie serwera · redakcja sekretów.</p>
        </div>
      </div>
    </div>
  )
}
