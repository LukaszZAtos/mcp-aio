import { Check, CheckCircle2, Copy, Stethoscope, Terminal, XCircle } from 'lucide-react'
import { type FormEvent, useCallback, useEffect, useState } from 'react'

import { apiRequest, copyTextSafe } from '../lib/api'
import { __t } from '../lib/i18n'

interface HostSummary {
  host: string
  name: string
  verifiedVersion: string | null
  recommendedProfile: string
  configPathHint: string
  capabilities: {
    apps: string
    skills: string
    tasks: string
    events: string
  }
  knownBugsCount: number
}

interface HostSetupSnippet {
  host: string
  name: string
  verifiedVersion: string | null
  recommendedProfile: string
  selectedProfile: string
  transport: 'http' | 'stdio'
  configPathHint: string
  format: 'json' | 'toml' | 'cli'
  snippet: string
  placeholderTokenVar: string
  capabilities: {
    apps: string
    skills: string
    tasks: string
    events: string
  }
  knownBugsCount: number
  notes: string[]
}

interface HostConfigFinding {
  severity: 'error' | 'warning' | 'info'
  code: string
  message: string
  remediation: string
}

interface HostConfigValidationResult {
  ok: boolean
  host: string
  errorCount: number
  warningCount: number
  findings: HostConfigFinding[]
}

interface HostSetupDoctorPanelProps {
  refreshSignal: number
}

export default function HostSetupDoctorPanel({ refreshSignal }: HostSetupDoctorPanelProps) {
  const [hosts, setHosts] = useState<HostSummary[]>([])
  const [profiles, setProfiles] = useState<string[]>([])
  const [selectedHost, setSelectedHost] = useState('claude-code')
  const [selectedProfile, setSelectedProfile] = useState('')
  const [snippetData, setSnippetData] = useState<HostSetupSnippet | null>(null)
  const [copied, setCopied] = useState(false)
  const [error, setError] = useState<string | null>(null)

  const [rawConfig, setRawConfig] = useState('')
  const [configPath, setConfigPath] = useState('')
  const [checking, setChecking] = useState(false)
  const [validation, setValidation] = useState<HostConfigValidationResult | null>(null)

  const loadHosts = useCallback(async () => {
    try {
      const res = await apiRequest<{ ok: boolean; hosts: HostSummary[]; profiles: string[] }>(
        '/api/operator/host-setup',
      )
      setHosts(res.hosts ?? [])
      setProfiles(res.profiles ?? [])
      if (res.hosts?.[0]) {
        setSelectedHost((prev) => (res.hosts.some((h) => h.host === prev) ? prev : res.hosts[0]!.host))
      }
      setError(null)
    } catch (err) {
      setError(err instanceof Error ? err.message : __t('wave17.host.errorLoad'))
    }
  }, [])

  const loadSnippet = useCallback(async (host: string, profile: string) => {
    if (!host) return
    const qs = new URLSearchParams({ host })
    if (profile) qs.set('profile', profile)
    try {
      const res = await apiRequest<{ ok: boolean; setup: HostSetupSnippet }>(`/api/operator/host-setup?${qs}`)
      setSnippetData(res.setup)
      setError(null)
    } catch (err) {
      setError(err instanceof Error ? err.message : __t('wave17.host.errorSnippet'))
    }
  }, [])

  useEffect(() => {
    void loadHosts()
  }, [loadHosts, refreshSignal])

  useEffect(() => {
    void loadSnippet(selectedHost, selectedProfile)
  }, [loadSnippet, selectedHost, selectedProfile])

  async function handleCopy() {
    if (!snippetData?.snippet) return
    const ok = await copyTextSafe(snippetData.snippet)
    if (ok) {
      setCopied(true)
      window.setTimeout(() => setCopied(false), 1800)
    }
  }

  async function handleVerifyConfig(e: FormEvent) {
    e.preventDefault()
    if (!rawConfig.trim()) return
    setChecking(true)
    setError(null)
    setValidation(null)
    try {
      const res = await apiRequest<{ ok: boolean; validation: HostConfigValidationResult }>(
        '/api/operator/host-setup/verify',
        {
          method: 'POST',
          body: {
            host: selectedHost,
            rawConfig,
            ...(configPath.trim() ? { configPath: configPath.trim() } : {}),
          },
        },
      )
      setValidation(res.validation)
    } catch (err) {
      setError(err instanceof Error ? err.message : __t('wave17.host.errorVerify'))
    } finally {
      setChecking(false)
    }
  }

  return (
    <section className="bg-surface border border-line rounded-lg p-5 space-y-4 min-w-0">
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-line pb-3">
        <div className="min-w-0">
          <div className="flex items-center gap-2">
            <Terminal className="w-4 h-4 text-accent shrink-0" />
            <h2 className="text-sm font-semibold text-ink">{__t('wave17.host.title')}</h2>
          </div>
          <p className="text-xs text-muted-ink mt-0.5">{__t('wave17.host.subtitle')}</p>
        </div>
      </div>

      {error && <div className="rounded-md border border-danger/50 bg-danger/10 p-2.5 text-xs text-ink">{error}</div>}

      <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
        <label className="block space-y-1 min-w-0">
          <span className="text-xs font-medium text-ink">{__t('wave17.host.hostLabel')}</span>
          <select
            value={selectedHost}
            onChange={(e) => setSelectedHost(e.target.value)}
            className="w-full rounded-md border border-line bg-canvas px-3 py-1.5 text-xs font-mono text-ink"
          >
            {hosts.map((h) => (
              <option key={h.host} value={h.host}>
                {h.name} ({h.host})
              </option>
            ))}
          </select>
        </label>
        <label className="block space-y-1 min-w-0">
          <span className="text-xs font-medium text-ink">{__t('wave17.host.profileLabel')}</span>
          <select
            value={selectedProfile}
            onChange={(e) => setSelectedProfile(e.target.value)}
            className="w-full rounded-md border border-line bg-canvas px-3 py-1.5 text-xs font-mono text-ink"
          >
            <option value="">{__t('wave17.host.profileRecommended')}</option>
            {profiles.map((p) => (
              <option key={p} value={p}>
                {p}
              </option>
            ))}
          </select>
        </label>
      </div>

      {snippetData && (
        <div className="space-y-2.5 rounded-md border border-line bg-canvas/40 p-3.5 min-w-0">
          <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
            <div className="space-y-0.5 min-w-0">
              <p className="font-mono font-semibold text-ink break-words">
                {snippetData.configPathHint} · {snippetData.selectedProfile} · {snippetData.format}
              </p>
              <p className="font-mono text-muted-ink">
                {__t('wave17.host.caps', {
                  0: snippetData.capabilities.apps,
                  1: snippetData.capabilities.skills,
                  2: snippetData.capabilities.tasks,
                  3: snippetData.capabilities.events,
                })}
              </p>
            </div>
            <button
              type="button"
              onClick={() => void handleCopy()}
              className="inline-flex items-center gap-1.5 px-2.5 py-1 text-xs rounded border border-line bg-raised text-ink hover:bg-surface cursor-pointer shrink-0"
            >
              {copied ? <Check className="w-3.5 h-3.5 text-ok" /> : <Copy className="w-3.5 h-3.5" />}
              <span>{copied ? __t('wave17.host.copied') : __t('wave17.host.copy')}</span>
            </button>
          </div>

          <pre className="rounded border border-line bg-surface p-3 text-xs font-mono text-ink overflow-x-auto">
            {snippetData.snippet}
          </pre>

          {snippetData.notes.length > 0 && (
            <ul className="space-y-1 text-xs text-muted-ink list-disc pl-4">
              {snippetData.notes.map((note, idx) => (
                <li key={idx} className="break-words">
                  {note}
                </li>
              ))}
            </ul>
          )}
        </div>
      )}

      {/* Offline Config Doctor */}
      <form onSubmit={handleVerifyConfig} className="space-y-3 border-t border-line pt-3">
        <div className="flex items-center gap-2">
          <Stethoscope className="w-4 h-4 text-ink shrink-0" />
          <h3 className="text-xs font-semibold text-ink">{__t('wave17.host.doctorTitle')}</h3>
        </div>
        <label className="block space-y-1">
          <span className="text-xs text-muted-ink">{__t('wave17.host.pathLabel')}</span>
          <input
            type="text"
            value={configPath}
            onChange={(e) => setConfigPath(e.target.value)}
            placeholder={snippetData?.configPathHint ?? '.mcp.json'}
            className="w-full rounded-md border border-line bg-canvas px-3 py-1.5 text-xs font-mono text-ink"
          />
        </label>
        <label className="block space-y-1">
          <span className="text-xs text-muted-ink">{__t('wave17.host.configLabel')}</span>
          <textarea
            rows={4}
            value={rawConfig}
            onChange={(e) => setRawConfig(e.target.value)}
            placeholder={__t('wave17.host.configPlaceholder')}
            className="w-full rounded-md border border-line bg-canvas px-3 py-1.5 text-xs font-mono text-ink"
          />
        </label>
        <button
          type="submit"
          disabled={checking || !rawConfig.trim()}
          className="px-3 py-1.5 text-xs font-medium rounded-md bg-accent text-on-accent disabled:opacity-50 cursor-pointer"
        >
          {checking ? __t('wave17.host.verifying') : __t('wave17.host.verifyBtn')}
        </button>
      </form>

      {validation && (
        <div
          className={`rounded-md border p-3 space-y-2 text-xs ${
            validation.ok ? 'border-ok/50 bg-ok/10' : 'border-danger/50 bg-danger/10'
          }`}
        >
          <div className="flex items-center gap-2 font-semibold text-ink">
            {validation.ok ? (
              <CheckCircle2 className="w-4 h-4 text-ok shrink-0" />
            ) : (
              <XCircle className="w-4 h-4 text-danger shrink-0" />
            )}
            <span>
              {validation.ok
                ? __t('wave17.host.validOk', { 0: validation.warningCount })
                : __t('wave17.host.validFail', { 0: validation.errorCount, 1: validation.warningCount })}
            </span>
          </div>
          {validation.findings.map((f, idx) => (
            <div key={`${f.code}-${idx}`} className="border-t border-line/60 pt-1.5 space-y-0.5 break-words">
              <p className="font-mono font-semibold text-ink">
                [{f.severity}] {f.code}
              </p>
              <p className="text-ink">{f.message}</p>
              <p className="text-muted-ink">{f.remediation}</p>
            </div>
          ))}
        </div>
      )}
    </section>
  )
}
