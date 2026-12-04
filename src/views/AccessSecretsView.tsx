import { Check, Container, Copy, Key, Lock, Plus, ShieldOff, Trash2 } from 'lucide-react'
import { type FormEvent, useCallback, useEffect, useState } from 'react'

import { apiRequest, copyTextSafe, formatTimestamp } from '../lib/api'
import type { HostedAppsResponse, SecretMetaRecord, TokenPublicRecord } from '../types'

interface AccessSecretsViewProps {
  refreshSignal: number
}

export function AccessSecretsView({ refreshSignal }: AccessSecretsViewProps) {
  const [tokens, setTokens] = useState<TokenPublicRecord[]>([])
  const [secrets, setSecrets] = useState<SecretMetaRecord[]>([])
  const [availableScopes, setAvailableScopes] = useState<string[]>([])
  const [appsData, setAppsData] = useState<HostedAppsResponse | null>(null)

  // New Token form
  const [tokenLabel, setTokenLabel] = useState('')
  const [tokenRole, setTokenRole] = useState<'agent' | 'admin'>('agent')
  const [selectedScopes, setSelectedScopes] = useState<string[]>(['traces:read', 'traces:write', 'memory:read'])
  const [mintedPlaintext, setMintedPlaintext] = useState<string | null>(null)
  const [copiedToken, setCopiedToken] = useState(false)

  // New Secret form
  const [secretName, setSecretName] = useState('')
  const [secretValue, setSecretValue] = useState('')
  const [secretDesc, setSecretDesc] = useState('')

  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)
  const [feedback, setFeedback] = useState<string | null>(null)

  const loadData = useCallback(async () => {
    try {
      const res = await apiRequest<{
        tokens: TokenPublicRecord[]
        secrets: SecretMetaRecord[]
        scopes: string[]
        apps: HostedAppsResponse
      }>('/api/access')
      setTokens(res.tokens)
      setSecrets(res.secrets)
      setAvailableScopes(res.scopes)
      setAppsData(res.apps)
      setError(null)
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Nie udało się pobrać danych dostępu i sekretów.')
    } finally {
      setLoading(false)
    }
  }, [])

  useEffect(() => {
    void loadData()
  }, [loadData, refreshSignal])

  function toggleScope(scope: string) {
    setSelectedScopes((prev) => (prev.includes(scope) ? prev.filter((s) => s !== scope) : [...prev, scope]))
  }

  async function handleCreateToken(e: FormEvent) {
    e.preventDefault()
    if (!tokenLabel.trim()) return
    setError(null)
    setFeedback(null)
    try {
      const res = await apiRequest<{ record: TokenPublicRecord; token: string }>('/api/tokens', {
        method: 'POST',
        body: {
          label: tokenLabel.trim(),
          role: tokenRole,
          scopes: tokenRole === 'admin' ? ['admin'] : selectedScopes,
        },
      })
      setMintedPlaintext(res.token)
      setTokenLabel('')
      await loadData()
      setFeedback(`Wydano token dla "${res.record.label}". Zostanie wyświetlony tylko raz.`)
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Nie udało się wygenerować tokenu.')
    }
  }

  async function handleRevokeToken(id: string) {
    setError(null)
    try {
      await apiRequest(`/api/tokens/${encodeURIComponent(id)}`, { method: 'DELETE' })
      await loadData()
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Nie udało się unieważnić tokenu.')
    }
  }

  async function handleSaveSecret(e: FormEvent) {
    e.preventDefault()
    if (!secretName.trim() || !secretValue) return
    setError(null)
    setFeedback(null)
    try {
      await apiRequest('/api/secrets', {
        method: 'POST',
        body: {
          name: secretName.trim().toLowerCase(),
          value: secretValue,
          description: secretDesc.trim() || undefined,
          overwrite: true,
        },
      })
      setSecretName('')
      setSecretValue('')
      setSecretDesc('')
      await loadData()
      setFeedback('Sekret został zaszyfrowany (AES-256-GCM) i zarejestrowany w filtrze redakcji.')
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Nie udało się zapisać sekretu.')
    }
  }

  async function handleDeleteSecret(name: string) {
    setError(null)
    try {
      await apiRequest(`/api/secrets/${encodeURIComponent(name)}`, { method: 'DELETE' })
      await loadData()
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Nie udało się usunąć sekretu.')
    }
  }

  async function handleCopyToken() {
    if (!mintedPlaintext) return
    if (await copyTextSafe(mintedPlaintext)) {
      setCopiedToken(true)
      setTimeout(() => setCopiedToken(false), 2000)
    }
  }

  if (loading && tokens.length === 0 && secrets.length === 0) {
    return <div className="h-64 rounded-lg bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800 animate-pulse" />
  }

  return (
    <div className="space-y-6">
      {error && (
        <div role="alert" className="p-3 rounded-md bg-red-50 dark:bg-red-950/40 border border-red-300 dark:border-red-900 text-xs text-red-700 dark:text-red-300">
          {error}
        </div>
      )}
      {feedback && (
        <div className="p-3 rounded-md bg-emerald-50 dark:bg-emerald-950/30 border border-emerald-300 dark:border-emerald-900 text-xs text-emerald-700 dark:text-emerald-300">
          {feedback}
        </div>
      )}

      {/* Newly minted token one-time banner */}
      {mintedPlaintext && (
        <div className="p-4 rounded-lg bg-blue-50 dark:bg-blue-950/40 border border-blue-300 dark:border-blue-800 space-y-2">
          <div className="flex items-center justify-between gap-2">
            <p className="text-xs font-semibold text-blue-900 dark:text-blue-200">
              Nowy token Bearer (zapisz go teraz — klucz nie jest przechowywany w postaci jawnej na serwerze)
            </p>
            <button
              type="button"
              onClick={() => setMintedPlaintext(null)}
              className="text-xs text-slate-500 hover:underline cursor-pointer"
            >
              Zamknij
            </button>
          </div>
          <div className="flex items-center gap-2">
            <code className="flex-1 p-2.5 rounded bg-slate-950 text-emerald-300 text-xs font-mono overflow-x-auto">
              {mintedPlaintext}
            </code>
            <button
              type="button"
              onClick={handleCopyToken}
              className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium rounded-md bg-blue-600 text-white hover:bg-blue-500 whitespace-nowrap shrink-0 cursor-pointer"
            >
              {copiedToken ? <Check className="w-3.5 h-3.5" /> : <Copy className="w-3.5 h-3.5" />}
              {copiedToken ? 'Skopiowano' : 'Kopiuj token'}
            </button>
          </div>
        </div>
      )}

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        {/* Left: Agent & MCP HTTP Scoped Tokens */}
        <section className="lg:col-span-6 bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800 rounded-lg p-5 space-y-5">
          <div className="flex items-center gap-2">
            <Key className="w-4 h-4 text-blue-600 dark:text-blue-400" />
            <div>
              <h2 className="text-sm font-semibold">Tokeny dostępowe dla klientów MCP (/mcp)</h2>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                Przechowywane wyłącznie jako skróty SHA-256. Użyj w nagłówku <code className="font-mono">Authorization: Bearer aenv_...</code>
              </p>
            </div>
          </div>

          <form onSubmit={handleCreateToken} className="space-y-3 pb-4 border-b border-slate-200 dark:border-slate-800">
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
              <input
                type="text"
                value={tokenLabel}
                onChange={(e) => setTokenLabel(e.target.value)}
                placeholder="Etykieta (np. cursor-local)…"
                className="sm:col-span-2 px-3 py-2 text-xs rounded-md bg-slate-50 dark:bg-[#0B0F17] border border-slate-300 dark:border-slate-700"
              />
              <select
                value={tokenRole}
                onChange={(e) => setTokenRole(e.target.value as 'agent' | 'admin')}
                className="px-3 py-2 text-xs rounded-md bg-slate-50 dark:bg-[#0B0F17] border border-slate-300 dark:border-slate-700"
              >
                <option value="agent">Rola: Agent (zakresy)</option>
                <option value="admin">Rola: Admin (pełna)</option>
              </select>
            </div>

            {tokenRole === 'agent' && (
              <div className="flex flex-wrap gap-1.5">
                {availableScopes.map((sc) => {
                  const active = selectedScopes.includes(sc)
                  return (
                    <button
                      key={sc}
                      type="button"
                      onClick={() => toggleScope(sc)}
                      className={`px-2 py-1 text-xs font-mono rounded border cursor-pointer ${
                        active
                          ? 'bg-blue-600/15 border-blue-500 text-blue-700 dark:text-blue-300'
                          : 'border-slate-300 dark:border-slate-700 text-slate-500'
                      }`}
                    >
                      {sc}
                    </button>
                  )
                })}
              </div>
            )}

            <button
              type="submit"
              disabled={!tokenLabel.trim()}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium rounded-md bg-blue-600 hover:bg-blue-500 text-white disabled:opacity-50 cursor-pointer"
            >
              <Plus className="w-3.5 h-3.5" /> Wydaj nowy token Bearer
            </button>
          </form>

          {tokens.length === 0 ? (
            <p className="text-xs text-slate-500 dark:text-slate-400">
              Brak wydanych tokenów zewnętrznych. Utwórz token powyżej, aby podłączyć zewnętrznego klienta MCP.
            </p>
          ) : (
            <div className="divide-y divide-slate-200 dark:divide-slate-800">
              {tokens.map((tok) => (
                <div key={tok.id} className="py-3 flex items-start justify-between gap-3">
                  <div className="min-w-0 space-y-1">
                    <div className="flex items-center gap-2">
                      <span className="text-sm font-medium">{tok.label}</span>
                      <span className={`text-xs font-mono ${tok.active ? 'text-emerald-600 dark:text-emerald-400' : 'text-red-600 dark:text-red-400'}`}>
                        {tok.active ? 'aktywny' : tok.revokedAt ? 'unieważniony' : 'wygasł'}
                      </span>
                    </div>
                    <p className="text-xs font-mono text-slate-500">
                      prefiks: {tok.prefix} · rola: {tok.role} · użyć: {tok.uses}
                    </p>
                    <p className="text-xs font-mono text-slate-500 truncate">
                      zakresy: {tok.scopes.join(', ')}
                    </p>
                  </div>
                  {tok.active && (
                    <button
                      type="button"
                      onClick={() => void handleRevokeToken(tok.id)}
                      className="inline-flex items-center gap-1 px-2.5 py-1 text-xs font-medium rounded border border-red-300 dark:border-red-900 text-red-700 dark:text-red-300 hover:bg-red-50 dark:hover:bg-red-950/40 shrink-0 cursor-pointer"
                    >
                      <ShieldOff className="w-3.5 h-3.5" /> Unieważnij
                    </button>
                  )}
                </div>
              ))}
            </div>
          )}
        </section>

        {/* Right: AES-256-GCM Encrypted Secrets & Hosted Docker Apps */}
        <div className="lg:col-span-6 space-y-6">
          <section className="bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800 rounded-lg p-5 space-y-5">
            <div className="flex items-center gap-2">
              <Lock className="w-4 h-4 text-emerald-600 dark:text-emerald-400" />
              <div>
                <h2 className="text-sm font-semibold">Zaszyfrowany skarbiec sekretów (AES-256-GCM)</h2>
                <p className="text-xs text-slate-500 dark:text-slate-400">
                  Agenci używają w wywołaniach <code className="font-mono">http_request</code> zapisu <code className="font-mono">{'{{secret:nazwa}}'}</code>. Wartości nigdy nie wracają do kontekstu i są redagowane ze śladów.
                </p>
              </div>
            </div>

            <form onSubmit={handleSaveSecret} className="space-y-2.5 pb-4 border-b border-slate-200 dark:border-slate-800">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                <input
                  type="text"
                  value={secretName}
                  onChange={(e) => setSecretName(e.target.value)}
                  placeholder="Nazwa (np. github-token)…"
                  className="px-3 py-2 text-xs font-mono rounded-md bg-slate-50 dark:bg-[#0B0F17] border border-slate-300 dark:border-slate-700"
                />
                <input
                  type="password"
                  value={secretValue}
                  onChange={(e) => setSecretValue(e.target.value)}
                  placeholder="Wartość (min. 8 znaków)…"
                  className="px-3 py-2 text-xs rounded-md bg-slate-50 dark:bg-[#0B0F17] border border-slate-300 dark:border-slate-700"
                />
              </div>
              <input
                type="text"
                value={secretDesc}
                onChange={(e) => setSecretDesc(e.target.value)}
                placeholder="Opis przeznaczenia sekretu (opcjonalnie)…"
                className="w-full px-3 py-2 text-xs rounded-md bg-slate-50 dark:bg-[#0B0F17] border border-slate-300 dark:border-slate-700"
              />
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex flex-wrap items-center gap-2 text-[11px]">
                  <span className="text-slate-500">Szablony Cloudflare:</span>
                  <button
                    type="button"
                    onClick={() => {
                      setSecretName('cloudflare-api-token')
                      setSecretDesc('Cloudflare API Token (Account → Cloudflare Pages → Edit)')
                    }}
                    className="font-mono text-blue-600 dark:text-blue-400 hover:underline cursor-pointer"
                  >
                    cloudflare-api-token
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setSecretName('cloudflare-account-id')
                      setSecretDesc('Cloudflare Account ID dla publikacji Pages')
                    }}
                    className="font-mono text-blue-600 dark:text-blue-400 hover:underline cursor-pointer"
                  >
                    cloudflare-account-id
                  </button>
                </div>
                <button
                  type="submit"
                  disabled={!secretName.trim() || secretValue.length < 8}
                  className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium rounded-md bg-emerald-600 hover:bg-emerald-500 text-white disabled:opacity-50 cursor-pointer"
                >
                  <Plus className="w-3.5 h-3.5" /> Zapisz zaszyfrowany sekret
                </button>
              </div>
            </form>

            {secrets.length === 0 ? (
              <p className="text-xs text-slate-500 dark:text-slate-400">
                Brak zapisanych sekretów w magazynie <code className="font-mono">secrets.json</code>.
              </p>
            ) : (
              <div className="divide-y divide-slate-200 dark:divide-slate-800">
                {secrets.map((sec) => (
                  <div key={sec.name} className="py-3 flex items-start justify-between gap-3">
                    <div className="min-w-0">
                      <p className="text-sm font-mono font-medium">{sec.name}</p>
                      {sec.description && <p className="text-xs text-slate-600 dark:text-slate-400">{sec.description}</p>}
                      <p className="text-xs font-mono tabular-nums text-slate-500 mt-0.5">
                        długość: {sec.length} zn. · autor: {sec.author} · {formatTimestamp(sec.updatedAt)}
                      </p>
                    </div>
                    <button
                      type="button"
                      onClick={() => void handleDeleteSecret(sec.name)}
                      aria-label={`Usuń sekret ${sec.name}`}
                      className="p-1.5 rounded text-slate-500 hover:text-red-600 dark:hover:text-red-400 cursor-pointer"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </div>
                ))}
              </div>
            )}
          </section>

          {/* Hosted Docker Apps honest status */}
          <section className="bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800 rounded-lg p-5 space-y-3">
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <Container className="w-4 h-4 text-slate-600 dark:text-slate-300" />
                <h2 className="text-sm font-semibold">Usługi i kontenery Docker (app_deploy)</h2>
              </div>
              <span
                className={`text-xs font-mono ${
                  appsData?.engine.available ? 'text-emerald-600 dark:text-emerald-400' : 'text-amber-600 dark:text-amber-400'
                }`}
              >
                {appsData?.engine.available
                  ? `Silnik aktywny (${appsData.engine.serverVersion ?? 'Docker'})`
                  : 'Brak demona Docker na hoście'}
              </span>
            </div>

            {!appsData?.engine.available && (
              <p className="text-xs text-slate-600 dark:text-slate-400">
                {appsData?.engine.error || 'Kontenery nie mogą być uruchamiane w tym środowisku bez działającego demona Docker/Podman.'}
              </p>
            )}

            {appsData && appsData.apps.length > 0 ? (
              <div className="divide-y divide-slate-200 dark:divide-slate-800 pt-2">
                {appsData.apps.map((app) => (
                  <div key={app.name} className="py-2.5 flex items-center justify-between gap-3 text-xs">
                    <div>
                      <p className="font-mono font-medium">{app.name}</p>
                      <p className="text-slate-500 font-mono">{app.image}</p>
                    </div>
                    <span className="font-mono">{app.status}</span>
                  </div>
                ))}
              </div>
            ) : (
              <p className="text-xs text-slate-500 dark:text-slate-400">Brak zarejestrowanych kontenerów aplikacji.</p>
            )}
          </section>
        </div>
      </div>
    </div>
  )
}
