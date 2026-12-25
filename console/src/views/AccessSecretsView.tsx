import { __t } from '../lib/i18n'
import { ListState, safeErrorMessage } from '../components/ListState'
import { Activity, ArrowRight, Check, Container, Copy, Key, Lock, Plus, RefreshCw, ShieldOff, Trash2 } from 'lucide-react'
import { lazy, Suspense, type FormEvent, useCallback, useEffect, useState } from 'react'

import { apiRequest, copyTextSafe, formatRelativeSeconds, formatTimestamp } from '../lib/api'

const TokenLoopGuardPanel = lazy(() => import('../components/TokenLoopGuardPanel'))
import type {
  ExternalMcpSessionsResponse,
  HostedAppsResponse,
  NavSection,
  SecretMetaRecord,
  TokenPublicRecord,
} from '../types'

interface AccessSecretsViewProps {
  refreshSignal: number
  onNavigate?: (section: NavSection, entityId?: string) => void
}

export function AccessSecretsView({ refreshSignal, onNavigate }: AccessSecretsViewProps) {
  const [tokens, setTokens] = useState<TokenPublicRecord[]>([])
  const [secrets, setSecrets] = useState<SecretMetaRecord[]>([])
  const [availableScopes, setAvailableScopes] = useState<string[]>([])
  const [mcpProfiles, setMcpProfiles] = useState<Array<{ id: string; name: string; groups: string[] }>>([])
  const [mcpHttpBaseUrl, setMcpHttpBaseUrl] = useState<string>('')
  const [mcpSessions, setMcpSessions] = useState<ExternalMcpSessionsResponse | null>(null)
  const [appsData, setAppsData] = useState<HostedAppsResponse | null>(null)

  // New Token form
  const [tokenLabel, setTokenLabel] = useState('')
  const [tokenRole, setTokenRole] = useState<'agent' | 'admin'>('agent')
  const [selectedScopes, setSelectedScopes] = useState<string[]>(['mcp:call', 'traces:read', 'traces:write', 'memory:read'])
  const [tokenMcpProfile, setTokenMcpProfile] = useState<string>('')
  const [tokenDefaultSession, setTokenDefaultSession] = useState<string>('')
  const [mintedResult, setMintedResult] = useState<{ token: string; record: TokenPublicRecord } | null>(null)
  const [copiedKey, setCopiedKey] = useState<string | null>(null)

  // New Secret form
  const [secretName, setSecretName] = useState('')
  const [secretValue, setSecretValue] = useState('')
  const [secretDesc, setSecretDesc] = useState('')

  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)
  const [feedback, setFeedback] = useState<string | null>(null)

  const loadData = useCallback(async () => {
    try {
      const [res, sessRes] = await Promise.all([
        apiRequest<{
          tokens: TokenPublicRecord[]
          secrets: SecretMetaRecord[]
          scopes: string[]
          apps: HostedAppsResponse
          mcpProfiles?: Array<{ id: string; name: string; groups: string[] }>
          mcpHttpBaseUrl?: string
        }>('/api/access'),
        apiRequest<ExternalMcpSessionsResponse>('/api/mcp/sessions').catch(() => null),
      ])
      setTokens(res.tokens)
      setSecrets(res.secrets)
      setAvailableScopes(res.scopes)
      setAppsData(res.apps)
      if (Array.isArray(res.mcpProfiles)) setMcpProfiles(res.mcpProfiles)
      if (res.mcpHttpBaseUrl) setMcpHttpBaseUrl(res.mcpHttpBaseUrl)
      if (sessRes) setMcpSessions(sessRes)
      setError(null)
    } catch (err) {
      setError(err instanceof Error ? err.message : __t('nie-udalo-sie-pobrac-danych-0gs0ro'))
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
          mcpProfile: tokenMcpProfile || null,
          defaultSessionId: tokenDefaultSession.trim() || null,
        },
      })
      setMintedResult(res)
      setTokenLabel('')
      setTokenDefaultSession('')
      await loadData()
      setFeedback(__t('wydano-token-dla-0-zostanie-y26bmi', { 0: res.record.label }))
    } catch (err) {
      setError(err instanceof Error ? err.message : __t('nie-udalo-sie-wygenerowac-tokenu-u03jn2'))
    }
  }

  async function handleRevokeToken(id: string) {
    setError(null)
    try {
      await apiRequest(`/api/tokens/${encodeURIComponent(id)}`, { method: 'DELETE' })
      await loadData()
    } catch (err) {
      setError(err instanceof Error ? err.message : __t('nie-udalo-sie-uniewaznic-tokenu-72kj9w'))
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
      setFeedback(__t('sekret-zostal-zaszyfrowany-aes-256-vo3sho'))
    } catch (err) {
      setError(err instanceof Error ? err.message : __t('nie-udalo-sie-zapisac-sekretu-ks3cvv'))
    }
  }

  async function handleDeleteSecret(name: string) {
    setError(null)
    try {
      await apiRequest(`/api/secrets/${encodeURIComponent(name)}`, { method: 'DELETE' })
      await loadData()
    } catch (err) {
      setError(err instanceof Error ? err.message : __t('nie-udalo-sie-usunac-sekretu-2eylg9'))
    }
  }

  async function handleCopyText(key: string, text: string) {
    if (await copyTextSafe(text)) {
      setCopiedKey(key)
      setTimeout(() => setCopiedKey((prev) => (prev === key ? null : prev)), 2000)
    }
  }

  function buildMintedClientJson(minted: { token: string; record: TokenPublicRecord }): string {
    const base = mcpHttpBaseUrl || `${window.location.origin}/mcp`
    const params = new URLSearchParams()
    if (minted.record.mcpProfile && minted.record.mcpProfile !== 'full') {
      params.set('profile', minted.record.mcpProfile)
    }
    const headers: Record<string, string> = {
      Authorization: `Bearer ${minted.token}`,
    }
    if (minted.record.defaultSessionId) {
      headers['X-MCP-Session-Id'] = minted.record.defaultSessionId
    }
    return JSON.stringify(
      {
        mcpServers: {
          'mcp-aio-remote': {
            url: params.toString() ? `${base}?${params.toString()}` : base,
            headers,
          },
        },
      },
      null,
      2,
    )
  }

  if (loading && tokens.length === 0 && secrets.length === 0) {
    return <div className="h-64 rounded-lg bg-surface border border-line animate-pulse" />
  }

  return (
    <div className="space-y-6">
      {error && (
        <ListState
          kind="error"
          message={safeErrorMessage(error, __t('r352.error.none'))}
          onAction={() => void loadData()}
        />
      )}
      {feedback && (
        <div className="p-3 rounded-md bg-ok-soft border border-ok text-xs text-ink">
          {feedback}
        </div>
      )}

      {/* Newly minted token one-time banner */}
      {mintedResult && (
        <div className="p-4 rounded-lg bg-accent-soft border border-accent space-y-2.5">
          <div className="flex items-center justify-between gap-2">
            <p className="text-xs font-semibold text-accent">
              {__t('nowy-token-bearer-dla-ldquo-y9qnih')}{mintedResult.record.label}{__t('rdquo-zapisz-teraz-klucz-nie-nttiep')}{' '}</p>
            <button
              type="button"
              onClick={() => setMintedResult(null)}
              className="text-xs text-muted-ink hover:underline cursor-pointer"
            >
              {__t('zamknij-0pdbt5')}</button>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <code className="flex-1 min-w-[200px] p-2.5 rounded bg-raised text-ok text-xs font-mono overflow-x-auto">
              {mintedResult.token}
            </code>
            <button
              type="button"
              onClick={() => void handleCopyText('token', mintedResult.token)}
              className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium rounded-md bg-accent text-on-accent hover:bg-accent whitespace-nowrap shrink-0 cursor-pointer"
            >
              {copiedKey === 'token' ? <Check className="w-3.5 h-3.5" /> : <Copy className="w-3.5 h-3.5" />}
              {copiedKey === 'token' ? __t('skopiowano-qkqmur') : __t('kopiuj-token-2bivdq')}
            </button>
            <button
              type="button"
              onClick={() => void handleCopyText('mcp-json', buildMintedClientJson(mintedResult))}
              className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium rounded-md border border-accent text-ink hover:bg-accent-soft whitespace-nowrap shrink-0 cursor-pointer"
            >
              {copiedKey === 'mcp-json' ? <Check className="w-3.5 h-3.5" /> : <Copy className="w-3.5 h-3.5" />}
              {copiedKey === 'mcp-json' ? __t('skopiowano-json-mhzl7b') : __t('kopiuj-gotowy-json-mcp-nun57q')}
            </button>
          </div>
        </div>
      )}

      {/* Live External MCP Client Sessions Monitor */}
      <section className="bg-surface border border-line rounded-lg p-5 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2">
            <Activity className="w-4 h-4 text-accent shrink-0" />
            <div>
              <h2 className="text-sm font-semibold">{__t('aktywne-i-ostatnie-sesje-klientow-x0oegw')}</h2>
              <p className="text-xs text-muted-ink">
                {__t('telemetria-polaczen-streamable-http-profil-gvig2f')}</p>
            </div>
          </div>
          <div className="flex items-center gap-3 text-xs font-mono tabular-nums text-ink">
            <span>
              {__t('sesje-eavl9j')}{' '}{mcpSessions?.summary.totalSessions ?? 0} {__t('aktywne-5-min-qpzl3r')}{' '}{mcpSessions?.summary.activeLast5m ?? 0})
            </span>
            <span>{__t('wywolania-narzedzi-7vgor7')}{' '}{mcpSessions?.summary.totalToolCalls ?? 0}</span>
            <button
              type="button"
              onClick={() => void loadData()}
              className="inline-flex items-center gap-1 px-2.5 py-1 text-xs font-sans font-medium rounded border border-line hover:bg-raised cursor-pointer"
            >
              <RefreshCw className="w-3 h-3" /> {__t('odswiez-rx68qi')}{' '}</button>
          </div>
        </div>

        {!mcpSessions || mcpSessions.sessions.length === 0 ? (
          <p className="text-xs text-muted-ink">
            {__t('brak-zarejestrowanych-wywolan-zewnetrznych-na-ppd70y')}{' '}<code className="font-mono">/mcp</code> {__t('od-startu-serwera-wygeneruj-token-sk7szd')}{' '}<code className="font-mono">mcp:call</code> {__t('ponizej-aby-podlaczyc-cursor-claude-jl78r9')}{' '}</p>
        ) : (
          <div tabIndex={0} className="overflow-x-auto">
            <table className="w-full text-left border-collapse text-xs">
              <thead>
                <tr className="border-b border-line text-muted-ink">
                  <th className="py-2 pr-3 font-medium">{__t('sesja-agent-mcij2j')}</th>
                  <th className="py-2 pr-3 font-medium">{__t('token-g5fefm')}</th>
                  <th className="py-2 pr-3 font-medium">{__t('profil-mcp-l6zvhn')}</th>
                  <th className="py-2 pr-3 font-medium text-right">{__t('wywolania-w5kfx2')}</th>
                  <th className="py-2 pr-3 font-medium">{__t('ostatnie-narzedzie-oze3ks')}</th>
                  <th className="py-2 font-medium text-right">{__t('aktywnosc-7qqf4i')}</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-line">
                {mcpSessions.sessions.slice(0, 12).map((sess) => (
                  <tr key={sess.sessionId} className="hover:bg-raised">
                    <td className="py-2.5 pr-3">
                      <div className="font-mono font-medium text-ink">{sess.sessionId}</div>
                      <div className="text-muted-ink">{sess.agent}</div>
                    </td>
                    <td className="py-2.5 pr-3 font-mono text-ink">{sess.tokenLabel}</td>
                    <td className="py-2.5 pr-3">
                      <div className="font-mono tabular-nums">
                        {sess.profileId} ({__t('r130.mcpToolCount', { count: sess.toolCount })})
                      </div>
                      {sess.clampedByToken && (
                        <div className="text-warn">{__t('ograniczony-polityka-tokenu-y3pshd')}</div>
                      )}
                    </td>
                    <td className="py-2.5 pr-3 text-right font-mono tabular-nums">
                      <div>
                        {__t('r130.toolCallCount', { count: sess.toolCallCount })} / {sess.requestCount} {__t('zadan-70mssf')}{' '}</div>
                      {(sess.errorCount > 0 || sess.approvalWaitCount > 0) && (
                        <div className="text-warn">
                          {__t('bledy-1ohlfn')}{' '}{sess.errorCount} {__t('zgody-omlsx1')}{' '}{sess.approvalWaitCount}
                        </div>
                      )}
                    </td>
                    <td className="py-2.5 pr-3 font-mono text-ink">
                      {sess.lastTool ?? sess.lastMethod ?? '—'}
                    </td>
                    <td className="py-2.5 text-right whitespace-nowrap">
                      <div className="font-mono tabular-nums text-muted-ink">
                        {formatRelativeSeconds(sess.lastSeenAt)}
                      </div>
                      {onNavigate && (
                        <button
                          type="button"
                          onClick={() => onNavigate('timeline', sess.sessionId)}
                          className="inline-flex items-center gap-0.5 text-accent hover:underline mt-0.5 cursor-pointer"
                        >
                          {__t('os-czasu-d66yrj')}{' '}<ArrowRight className="w-3 h-3" />
                        </button>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        {/* Left: Agent & MCP HTTP Scoped Tokens */}
        <section className="lg:col-span-6 bg-surface border border-line rounded-lg p-5 space-y-5">
          <div className="flex items-center gap-2">
            <Key className="w-4 h-4 text-accent" />
            <div>
              <h2 className="text-sm font-semibold">{__t('tokeny-dostepowe-dla-klientow-mcp-j0bl73')}</h2>
              <p className="text-xs text-muted-ink">
                {__t('przechowywane-wylacznie-jako-skroty-sha-kbqimv')}{' '}<code className="font-mono">Authorization: Bearer aenv_...</code>
              </p>
            </div>
          </div>

          <form onSubmit={handleCreateToken} className="space-y-3 pb-4 border-b border-line">
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
              <input aria-label={__t('wydano-token-dla-0-zostanie-y26bmi')}
                type="text"
                value={tokenLabel}
                onChange={(e) => setTokenLabel(e.target.value)}
                placeholder={__t('etykieta-np-cursor-local-k3ebeu')}
                className="sm:col-span-2 px-3 py-2 text-xs rounded-md bg-raised border border-line"
              />
              <select
                aria-label={__t('ui.tokenRole')}
                value={tokenRole}
                onChange={(e) => setTokenRole(e.target.value as 'agent' | 'admin')}
                className="px-3 py-2 text-xs rounded-md bg-raised border border-line"
              >
                <option value="agent">{__t('rola-agent-zakresy-9hbidi')}</option>
                <option value="admin">{__t('rola-admin-pelna-kpu1cz')}</option>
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
                          ? 'bg-accent/15 border-accent text-accent'
                          : 'border-line text-muted-ink'
                      }`}
                    >
                      {sc}
                    </button>
                  )
                })}
              </div>
            )}

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
              <label className="block space-y-1">
                <span className="text-xs font-medium text-ink">
                  {__t('blokada-profilu-mcp-maks-uprawnienia-zatjvw')}</span>
                <select
                  aria-label={__t('ui.tokenProfile')}
                  value={tokenMcpProfile}
                  onChange={(e) => setTokenMcpProfile(e.target.value)}
                  className="w-full px-2.5 py-1.5 text-xs rounded-md bg-raised border border-line"
                >
                  <option value="">{__t('bez-blokady-wg-zadania-klienta-obwb41')}</option>
                  {mcpProfiles.map((prof) => (
                    <option key={prof.id} value={prof.id}>
                      {prof.name}
                    </option>
                  ))}
                </select>
              </label>

              <label className="block space-y-1">
                <span className="text-xs font-medium text-ink">
                  {__t('domyslne-id-sesji-mcp-opcjonalne-whzxth')}</span>
                <input
                  type="text"
                  value={tokenDefaultSession}
                  onChange={(e) => setTokenDefaultSession(e.target.value)}
                  placeholder={__t('r130.example', { example: 'cursor-ci-bot' })}
                  maxLength={64}
                  className="w-full px-2.5 py-1.5 text-xs font-mono rounded-md bg-raised border border-line"
                />
              </label>
            </div>

            <button
              type="submit"
              disabled={!tokenLabel.trim()}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium rounded-md bg-accent hover:bg-accent text-on-accent disabled:grayscale disabled:cursor-not-allowed cursor-pointer"
            >
              <Plus className="w-3.5 h-3.5" /> {__t('wydaj-nowy-token-bearer-5leq1n')}{' '}</button>
          </form>

          {tokens.length === 0 ? (
            <p className="text-xs text-muted-ink">
              {__t('brak-wydanych-tokenow-zewnetrznych-utworz-m6fh2z')}</p>
          ) : (
            <div className="divide-y divide-line">
              {tokens.map((tok) => (
                <div key={tok.id} className="py-3 flex items-start justify-between gap-3">
                  <div className="min-w-0 space-y-1">
                    <div className="flex items-center gap-2">
                      <span className="text-sm font-medium">{tok.label}</span>
                      <span className={`text-xs font-mono ${tok.active ? 'text-ok' : 'text-danger'}`}>
                        {tok.active ? __t('aktywny-tu7p0i') : tok.revokedAt ? __t('uniewazniony-v2st6r') : __t('wygasl-ol8h5k')}
                      </span>
                    </div>
                    <p className="text-xs font-mono tabular-nums text-muted-ink">
                      {__t('prefiks-jaewmh')}{' '}{tok.prefix} {__t('rola-cubh38')}{' '}{tok.role} {__t('uzyc-h208fv')}{' '}{tok.uses}
                    </p>
                    <p className="text-xs font-mono text-muted-ink truncate">
                      {__t('zakresy-v9nwc6')}{' '}{tok.scopes.join(', ')}
                    </p>
                    {tok.agentId && (
                      <button
                        type="button"
                        onClick={() => onNavigate?.('agents', tok.agentId ?? undefined)}
                        className="text-xs font-mono text-accent hover:underline cursor-pointer"
                      >
                        {__t('agent-w-rejestrze-wzj4th')}{' '}{tok.agentId} →
                      </button>
                    )}
                    {(tok.mcpProfile || tok.mcpAllowedGroups || tok.defaultSessionId) && (
                      <p className="text-xs font-mono text-accent">
                        {tok.mcpProfile ? __t('limit-profilu-mcp-0-wpc0rb', { 0: tok.mcpProfile }) : ''}
                        {tok.mcpAllowedGroups ? __t('0-grupy-1-kiy251', { 0: tok.mcpProfile ? ' · ' : '', 1: tok.mcpAllowedGroups.join(',') }) : ''}
                        {tok.defaultSessionId
                          ? __t('0-domyslna-sesja-1-93rwqt', { 0: tok.mcpProfile || tok.mcpAllowedGroups ? ' · ' : '', 1: tok.defaultSessionId })
                          : ''}
                      </p>
                    )}
                  </div>
                  {tok.active && (
                    <button
                      type="button"
                      onClick={() => void handleRevokeToken(tok.id)}
                      className="inline-flex items-center gap-1 px-2.5 py-1 text-xs font-medium rounded border border-danger text-ink hover:bg-danger-soft shrink-0 cursor-pointer"
                    >
                      <ShieldOff className="w-3.5 h-3.5" /> {__t('uniewaznij-4zspzp')}{' '}</button>
                  )}
                </div>
              ))}
            </div>
          )}
        </section>

        {/* Right: AES-256-GCM Encrypted Secrets & Hosted Docker Apps */}
        <div className="lg:col-span-6 space-y-6">
          <section className="bg-surface border border-line rounded-lg p-5 space-y-5">
            <div className="flex items-center gap-2">
              <Lock className="w-4 h-4 text-ok" />
              <div>
                <h2 className="text-sm font-semibold">{__t('zaszyfrowany-skarbiec-sekretow-aes-256-5oooxo')}</h2>
                <p className="text-xs text-muted-ink">
                  {__t('agenci-uzywaja-w-wywolaniach-ho6nd4')}{' '}<code className="font-mono">http_request</code> {__t('zapisu-35ch77')}{' '}<code className="font-mono">{__t('ui.secretPlaceholder')}</code>{__t('wartosci-nigdy-nie-wracaja-do-uv3tyb')}{' '}</p>
              </div>
            </div>

            <form onSubmit={handleSaveSecret} className="space-y-2.5 pb-4 border-b border-line">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                <input
                  type="text"
                  value={secretName}
                  onChange={(e) => setSecretName(e.target.value)}
                  placeholder={__t('nazwa-np-github-token-4cy0b2')}
                  className="px-3 py-2 text-xs font-mono rounded-md bg-raised border border-line"
                />
                <input
                  type="password"
                  value={secretValue}
                  onChange={(e) => setSecretValue(e.target.value)}
                  placeholder={__t('wartosc-min-8-znakow-x0emgh')}
                  className="px-3 py-2 text-xs rounded-md bg-raised border border-line"
                />
              </div>
              <input
                type="text"
                value={secretDesc}
                onChange={(e) => setSecretDesc(e.target.value)}
                placeholder={__t('opis-przeznaczenia-sekretu-opcjonalnie-oksih4')}
                className="w-full px-3 py-2 text-xs rounded-md bg-raised border border-line"
              />
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex flex-wrap items-center gap-2 text-xs">
                  <span className="text-muted-ink">{__t('szablony-cloudflare-yjdci0')}</span>
                  <button
                    type="button"
                    onClick={() => {
                      setSecretName('cloudflare-api-token')
                      setSecretDesc('Cloudflare API Token (Account → Cloudflare Pages → Edit)')
                    }}
                    className="font-mono text-accent hover:underline cursor-pointer"
                  >
                    cloudflare-api-token
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setSecretName('cloudflare-account-id')
                      setSecretDesc(__t('cloudflare-account-id-dla-publikacji-72hvhr'))
                    }}
                    className="font-mono text-accent hover:underline cursor-pointer"
                  >
                    cloudflare-account-id
                  </button>
                </div>
                <button
                  type="submit"
                  disabled={!secretName.trim() || secretValue.length < 8}
                  className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium rounded-md bg-ok hover:bg-ok text-on-accent disabled:grayscale disabled:cursor-not-allowed cursor-pointer"
                >
                  <Plus className="w-3.5 h-3.5" /> {__t('zapisz-zaszyfrowany-sekret-8cfs0t')}{' '}</button>
              </div>
            </form>

            {secrets.length === 0 ? (
              <p className="text-xs text-muted-ink">
                {__t('brak-zapisanych-sekretow-w-magazynie-1exxor')}{' '}<code className="font-mono">secrets.json</code>.
              </p>
            ) : (
              <div className="divide-y divide-line">
                {secrets.map((sec) => (
                  <div key={sec.name} className="py-3 flex items-start justify-between gap-3">
                    <div className="min-w-0">
                      <p className="text-sm font-mono font-medium">{sec.name}</p>
                      {sec.description && <p className="text-xs text-ink">{sec.description}</p>}
                      <p className="text-xs font-mono tabular-nums text-muted-ink mt-0.5">
                        {__t('dlugosc-0a8rpk')}{' '}{sec.length} {__t('zn-autor-94nm93')}{' '}{sec.author} · {formatTimestamp(sec.updatedAt)}
                      </p>
                    </div>
                    <button
                      type="button"
                      onClick={() => void handleDeleteSecret(sec.name)}
                      aria-label={__t('usun-sekret-0-vh0jhy', { 0: sec.name })}
                      className="p-1.5 rounded text-muted-ink hover:text-danger cursor-pointer"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </div>
                ))}
              </div>
            )}
          </section>

          {/* Hosted Docker Apps honest status */}
          <section className="bg-surface border border-line rounded-lg p-5 space-y-3">
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <Container className="w-4 h-4 text-ink" />
                <h2 className="text-sm font-semibold">{__t('uslugi-i-kontenery-docker-app-ho4l7q')}</h2>
              </div>
              <span
                className={`text-xs font-mono ${
                  appsData?.engine.available ? 'text-ok' : 'text-warn'
                }`}
              >
                {appsData?.engine.available
                  ? __t('silnik-aktywny-0-vkw867', { 0: appsData.engine.serverVersion ?? __t('docker-x5p1pp') })
                  : __t('brak-demona-docker-na-hoscie-miwxhd')}
              </span>
            </div>

            {!appsData?.engine.available && (
              <p className="text-xs text-ink">
                {appsData?.engine.error || __t('kontenery-nie-moga-byc-uruchamiane-816ins')}
              </p>
            )}

            {appsData && appsData.apps.length > 0 ? (
              <div className="divide-y divide-line pt-2">
                {appsData.apps.map((app) => (
                  <div key={app.name} className="py-2.5 flex items-center justify-between gap-3 text-xs">
                    <div>
                      <p className="font-mono font-medium">{app.name}</p>
                      <p className="text-muted-ink font-mono">{app.image}</p>
                    </div>
                    <span className="font-mono">{app.status}</span>
                  </div>
                ))}
              </div>
            ) : (
              <p className="text-xs text-muted-ink">{__t('brak-zarejestrowanych-kontenerow-aplikacji-yu199y')}</p>
            )}
          </section>
        </div>
      </div>

      <Suspense fallback={null}>
        <TokenLoopGuardPanel
          refreshSignal={refreshSignal}
          tokenOptions={tokens.map((t) => ({ id: t.id, label: t.label }))}
        />
      </Suspense>
    </div>
  )
}
