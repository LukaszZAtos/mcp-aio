import {
  Check,
  Copy,
  ExternalLink,
  FileText,
  FolderUp,
  Globe,
  KeyRound,
  Plus,
  RefreshCw,
  Search,
  ShieldCheck,
  Trash2,
  X,
} from 'lucide-react'
import { type FormEvent, useCallback, useEffect, useMemo, useState } from 'react'

import { apiRequest, copyTextSafe, formatTimestamp } from '../lib/api'
import type {
  CloudflareCredentialSource,
  CloudflareDeploymentLogsView,
  CloudflareDeploymentSummary,
  CloudflareProjectSummary,
  CloudflareStatusView,
  NavSection,
  PagesLocalDeploymentRecord,
} from '../types'

interface CloudflarePagesViewProps {
  refreshSignal: number
  onNavigate: (section: NavSection, entityId?: string) => void
}

function safeHttpsHref(raw: string | null | undefined): string | null {
  if (!raw) return null
  try {
    const parsed = new URL(raw)
    return parsed.protocol === 'https:' ? parsed.toString() : null
  } catch {
    return null
  }
}

function sourceLabel(src: CloudflareCredentialSource): string {
  if (src === 'env') return 'zmienna serwera'
  if (src === 'secret_store') return 'skarbiec AES-256-GCM'
  return 'brak'
}

export function CloudflarePagesView({ refreshSignal, onNavigate }: CloudflarePagesViewProps) {
  const [status, setStatus] = useState<CloudflareStatusView | null>(null)
  const [projects, setProjects] = useState<CloudflareProjectSummary[]>([])
  const [localHistory, setLocalHistory] = useState<PagesLocalDeploymentRecord[]>([])
  const [remoteError, setRemoteError] = useState<string | null>(null)

  const [selectedProjectName, setSelectedProjectName] = useState<string | null>(null)
  const [projectDeployments, setProjectDeployments] = useState<CloudflareDeploymentSummary[]>([])
  const [projectLocalHistory, setProjectLocalHistory] = useState<PagesLocalDeploymentRecord[]>([])
  const [deploymentsLoading, setDeploymentsLoading] = useState(false)

  const [selectedLogs, setSelectedLogs] = useState<CloudflareDeploymentLogsView | null>(null)
  const [logsLoading, setLogsLoading] = useState(false)

  const [searchQuery, setSearchQuery] = useState('')
  const [loading, setLoading] = useState(true)
  const [verifying, setVerifying] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [feedback, setFeedback] = useState<string | null>(null)
  const [copiedKey, setCopiedKey] = useState<string | null>(null)

  // Quick credentials form (saves directly to SecretStore AES-256-GCM)
  const [showCredForm, setShowCredForm] = useState(false)
  const [cfTokenInput, setCfTokenInput] = useState('')
  const [cfAccountInput, setCfAccountInput] = useState('')
  const [savingCreds, setSavingCreds] = useState(false)

  // Deploy / Create project form
  const [showDeployForm, setShowDeployForm] = useState(false)
  const [deployProjectName, setDeployProjectName] = useState('')
  const [deployScope, setDeployScope] = useState<'workspace' | 'sandbox'>('workspace')
  const [deploySourcePath, setDeploySourcePath] = useState('.')
  const [deployBuild, setDeployBuild] = useState(true)
  const [deployBuildScript, setDeployBuildScript] = useState('build')
  const [deployOutputDir, setDeployOutputDir] = useState('dist')
  const [deployBranch, setDeployBranch] = useState('main')
  const [deploying, setDeploying] = useState(false)

  // Inline confirmation state (never uses window.confirm)
  const [confirmDeleteProject, setConfirmDeleteProject] = useState<string | null>(null)
  const [confirmDeleteDeploymentId, setConfirmDeleteDeploymentId] = useState<string | null>(null)
  const [deletingKey, setDeletingKey] = useState<string | null>(null)

  const loadProjects = useCallback(async (verify = false) => {
    if (verify) setVerifying(true)
    try {
      const res = await apiRequest<{
        status: CloudflareStatusView
        projects: CloudflareProjectSummary[]
        localDeployments: PagesLocalDeploymentRecord[]
        remoteError: string | null
      }>(`/api/cloudflare/projects${verify ? '?verify=1' : ''}`)

      setStatus(res.status)
      setProjects(res.projects)
      setLocalHistory(res.localDeployments)
      setRemoteError(res.remoteError)
      setError(null)
      setSelectedProjectName((prev) => {
        if (prev && res.projects.some((p) => p.name === prev)) return prev
        return res.projects[0]?.name ?? null
      })
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Nie udało się pobrać listy projektów Cloudflare Pages.')
    } finally {
      setLoading(false)
      setVerifying(false)
    }
  }, [])

  const loadProjectDeployments = useCallback(async (projectName: string) => {
    setDeploymentsLoading(true)
    try {
      const res = await apiRequest<{
        deployments: CloudflareDeploymentSummary[]
        localDeployments: PagesLocalDeploymentRecord[]
      }>(`/api/cloudflare/projects/${encodeURIComponent(projectName)}/deployments`)
      setProjectDeployments(res.deployments)
      setProjectLocalHistory(res.localDeployments)
    } catch (err) {
      setError(err instanceof Error ? err.message : `Nie udało się pobrać wdrożeń projektu ${projectName}.`)
    } finally {
      setDeploymentsLoading(false)
    }
  }, [])

  useEffect(() => {
    void loadProjects(false)
  }, [loadProjects, refreshSignal])

  useEffect(() => {
    if (!selectedProjectName || !status?.configured) {
      setProjectDeployments([])
      setProjectLocalHistory([])
      return
    }
    setSelectedLogs(null)
    setConfirmDeleteProject(null)
    setConfirmDeleteDeploymentId(null)
    void loadProjectDeployments(selectedProjectName)
  }, [selectedProjectName, status?.configured, loadProjectDeployments])

  const filteredProjects = useMemo(() => {
    const q = searchQuery.trim().toLowerCase()
    if (!q) return projects
    return projects.filter(
      (p) =>
        p.name.toLowerCase().includes(q) ||
        (p.productionUrl ?? '').toLowerCase().includes(q) ||
        p.domains.some((d) => d.toLowerCase().includes(q)),
    )
  }, [projects, searchQuery])

  const selectedProject = useMemo(
    () => projects.find((p) => p.name === selectedProjectName) ?? null,
    [projects, selectedProjectName],
  )

  async function handleCopy(key: string, text: string) {
    if (await copyTextSafe(text)) {
      setCopiedKey(key)
      setTimeout(() => setCopiedKey((prev) => (prev === key ? null : prev)), 2000)
    }
  }

  async function handleSaveCredentials(e: FormEvent) {
    e.preventDefault()
    if (!cfTokenInput.trim() && !cfAccountInput.trim()) return
    setSavingCreds(true)
    setError(null)
    setFeedback(null)
    try {
      if (cfTokenInput.trim()) {
        await apiRequest('/api/secrets', {
          method: 'POST',
          body: {
            name: 'cloudflare-api-token',
            value: cfTokenInput.trim(),
            description: 'Cloudflare API Token (Pages Edit)',
            overwrite: true,
          },
        })
      }
      if (cfAccountInput.trim()) {
        await apiRequest('/api/secrets', {
          method: 'POST',
          body: {
            name: 'cloudflare-account-id',
            value: cfAccountInput.trim(),
            description: 'Cloudflare Account ID',
            overwrite: true,
          },
        })
      }
      setCfTokenInput('')
      setCfAccountInput('')
      setShowCredForm(false)
      await loadProjects(true)
      setFeedback('Poświadczenia Cloudflare zostały zaszyfrowane w skarbcu (AES-256-GCM) i zweryfikowane.')
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Nie udało się zapisać poświadczeń Cloudflare.')
    } finally {
      setSavingCreds(false)
    }
  }

  async function handleDeploy(e: FormEvent) {
    e.preventDefault()
    if (!deployProjectName.trim()) {
      setError('Podaj nazwę projektu Cloudflare Pages (np. demo-app).')
      return
    }
    setDeploying(true)
    setError(null)
    setFeedback(null)
    try {
      const res = await apiRequest<{
        result: {
          projectName: string
          projectCreated: boolean
          environment: 'production' | 'preview'
          url: string | null
          productionUrl: string | null
          filesUploaded: number
          totalFiles: number
        }
      }>('/api/cloudflare/deploy', {
        method: 'POST',
        body: {
          projectName: deployProjectName.trim(),
          sourceScope: deployScope,
          sourcePath: deploySourcePath.trim() || '.',
          build: deployBuild,
          buildScript: deployBuildScript.trim() || 'build',
          outputDir: deployOutputDir.trim() || undefined,
          branch: deployBranch.trim() || 'main',
        },
      })
      setShowDeployForm(false)
      await loadProjects(false)
      setSelectedProjectName(res.result.projectName)
      await loadProjectDeployments(res.result.projectName)
      const liveUrl = res.result.url ?? res.result.productionUrl
      setFeedback(
        `Wdrożono "${res.result.projectName}" (${res.result.environment}, wysłano ${res.result.filesUploaded}/${res.result.totalFiles} plików)${liveUrl ? ` — link: ${liveUrl}` : '.'}`,
      )
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Wdrożenie na Cloudflare Pages nie powiodło się.')
    } finally {
      setDeploying(false)
    }
  }

  async function handleOpenLogs(projectName: string, deploymentId: string) {
    setLogsLoading(true)
    setError(null)
    try {
      const res = await apiRequest<{ logs: CloudflareDeploymentLogsView }>(
        `/api/cloudflare/projects/${encodeURIComponent(projectName)}/deployments/${encodeURIComponent(deploymentId)}/logs`,
      )
      setSelectedLogs(res.logs)
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Nie udało się pobrać logów wdrożenia.')
    } finally {
      setLogsLoading(false)
    }
  }

  async function handleDeleteDeployment(projectName: string, deploymentId: string) {
    setDeletingKey(`dep:${deploymentId}`)
    setError(null)
    try {
      await apiRequest(
        `/api/cloudflare/projects/${encodeURIComponent(projectName)}/deployments/${encodeURIComponent(deploymentId)}`,
        { method: 'DELETE' },
      )
      setConfirmDeleteDeploymentId(null)
      if (selectedLogs?.deploymentId === deploymentId) setSelectedLogs(null)
      await loadProjectDeployments(projectName)
      await loadProjects(false)
      setFeedback(`Usunięto wdrożenie ${deploymentId.slice(0, 8)} projektu "${projectName}".`)
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Nie udało się usunąć wdrożenia.')
    } finally {
      setDeletingKey(null)
    }
  }

  async function handleDeleteProject(projectName: string) {
    setDeletingKey(`proj:${projectName}`)
    setError(null)
    try {
      await apiRequest(`/api/cloudflare/projects/${encodeURIComponent(projectName)}`, { method: 'DELETE' })
      setConfirmDeleteProject(null)
      setSelectedLogs(null)
      setSelectedProjectName(null)
      await loadProjects(false)
      setFeedback(`Usunięto projekt Cloudflare Pages "${projectName}".`)
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Nie udało się usunąć projektu.')
    } finally {
      setDeletingKey(null)
    }
  }

  if (loading && !status) {
    return (
      <div className="space-y-4">
        <div className="h-20 rounded-lg bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800 animate-pulse" />
        <div className="h-80 rounded-lg bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800 animate-pulse" />
      </div>
    )
  }

  return (
    <div className="space-y-5">
      {/* Top Credential & Action Status Strip */}
      <section className="bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800 rounded-lg p-4 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div className="space-y-1">
            <div className="flex items-center gap-2">
              <Globe className="w-4 h-4 text-blue-600 dark:text-blue-400 shrink-0" />
              <h2 className="text-sm font-semibold">Hosting i publikacja Cloudflare Pages</h2>
            </div>
            <p className="text-xs text-slate-500 dark:text-slate-400 font-mono tabular-nums">
              <span>
                API Token:{' '}
                <strong className={status?.tokenConfigured ? 'text-emerald-600 dark:text-emerald-400' : 'text-amber-600 dark:text-amber-400'}>
                  {status ? sourceLabel(status.tokenSource) : '…'}
                </strong>
              </span>
              <span aria-hidden="true"> · </span>
              <span>
                Account ID:{' '}
                <strong className={status?.accountConfigured ? 'text-emerald-600 dark:text-emerald-400' : 'text-amber-600 dark:text-amber-400'}>
                  {status ? sourceLabel(status.accountSource) : '…'}
                </strong>
              </span>
              <span aria-hidden="true"> · </span>
              <span>
                Bramka Zgód MCP: <strong className="text-slate-700 dark:text-slate-200">require_approval (deploy/delete)</strong>
              </span>
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => void loadProjects(true)}
              disabled={verifying}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-md border border-slate-300 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800 whitespace-nowrap shrink-0 cursor-pointer disabled:opacity-50"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${verifying ? 'animate-spin' : ''}`} />
              {verifying ? 'Weryfikacja…' : 'Sprawdź połączenie'}
            </button>

            <button
              type="button"
              onClick={() => setShowCredForm((v) => !v)}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-md border border-slate-300 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800 whitespace-nowrap shrink-0 cursor-pointer"
            >
              <KeyRound className="w-3.5 h-3.5" />
              {showCredForm ? 'Ukryj klucze' : status?.configured ? 'Zmień klucze' : 'Skonfiguruj klucze'}
            </button>

            <button
              type="button"
              disabled={!status?.configured}
              onClick={() => {
                if (selectedProjectName && !deployProjectName) setDeployProjectName(selectedProjectName)
                setShowDeployForm((v) => !v)
              }}
              className="inline-flex items-center gap-1.5 px-3.5 py-1.5 text-xs font-medium rounded-md bg-blue-600 hover:bg-blue-500 text-white disabled:opacity-50 whitespace-nowrap shrink-0 cursor-pointer"
            >
              <FolderUp className="w-3.5 h-3.5" />
              {showDeployForm ? 'Zamknij formularz' : 'Nowe wdrożenie'}
            </button>
          </div>
        </div>

        {/* Inline AES-256-GCM Secret Configuration Form */}
        {showCredForm && (
          <form
            onSubmit={handleSaveCredentials}
            className="pt-4 border-t border-slate-200 dark:border-slate-800 space-y-3"
          >
            <p className="text-xs text-slate-600 dark:text-slate-400">
              Wartości są szyfrowane w lokalnym skarbcu <code className="font-mono">secrets.json</code> (AES-256-GCM) i automatycznie redagowane ze śladów oraz logów. Alternatywnie możesz ustawić zmienne serwera <code className="font-mono">CLOUDFLARE_API_TOKEN</code> oraz <code className="font-mono">CLOUDFLARE_ACCOUNT_ID</code>.
            </p>
            <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
              <div>
                <label htmlFor="cf-account-id" className="block text-xs font-medium mb-1">
                  Cloudflare Account ID (<code className="font-mono">cloudflare-account-id</code>)
                </label>
                <input
                  id="cf-account-id"
                  type="text"
                  value={cfAccountInput}
                  onChange={(e) => setCfAccountInput(e.target.value)}
                  placeholder="32-znakowy ID konta Cloudflare…"
                  className="w-full px-3 py-2 text-xs font-mono rounded-md bg-slate-50 dark:bg-[#0B0F17] border border-slate-300 dark:border-slate-700"
                />
              </div>
              <div>
                <label htmlFor="cf-api-token" className="block text-xs font-medium mb-1">
                  Cloudflare API Token — Pages Edit (<code className="font-mono">cloudflare-api-token</code>)
                </label>
                <input
                  id="cf-api-token"
                  type="password"
                  value={cfTokenInput}
                  onChange={(e) => setCfTokenInput(e.target.value)}
                  placeholder="Token z uprawnieniem Account → Cloudflare Pages → Edit…"
                  className="w-full px-3 py-2 text-xs rounded-md bg-slate-50 dark:bg-[#0B0F17] border border-slate-300 dark:border-slate-700"
                />
              </div>
            </div>
            <div className="flex flex-wrap items-center justify-between gap-2">
              <button
                type="button"
                onClick={() => onNavigate('access')}
                className="text-xs text-blue-600 dark:text-blue-400 hover:underline cursor-pointer"
              >
                Zarządzaj wszystkimi sekretami w Dostęp i Sekrety →
              </button>
              <button
                type="submit"
                disabled={savingCreds || (!cfTokenInput.trim() && !cfAccountInput.trim())}
                className="px-4 py-2 text-xs font-medium rounded-md bg-emerald-600 hover:bg-emerald-500 text-white disabled:opacity-50 whitespace-nowrap shrink-0 cursor-pointer"
              >
                {savingCreds ? 'Zapisywanie…' : 'Zapisz w skarbcu i zweryfikuj'}
              </button>
            </div>
          </form>
        )}

        {/* Deploy / Build & Push Form */}
        {showDeployForm && (
          <form
            onSubmit={handleDeploy}
            className="pt-4 border-t border-slate-200 dark:border-slate-800 space-y-4"
          >
            <div className="flex items-center justify-between gap-2">
              <h3 className="text-xs font-semibold">Wdróż aplikację statyczną lub z automatycznym buildem</h3>
              <button
                type="button"
                onClick={() => setShowDeployForm(false)}
                className="p-1 text-slate-500 hover:text-slate-800 dark:hover:text-slate-200 cursor-pointer"
                aria-label="Zamknij formularz wdrożenia"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
              <div>
                <label htmlFor="dep-project" className="block text-xs font-medium mb-1">
                  Nazwa projektu Pages
                </label>
                <input
                  id="dep-project"
                  type="text"
                  required
                  value={deployProjectName}
                  onChange={(e) => setDeployProjectName(e.target.value)}
                  placeholder="np. moja-apka-ai"
                  className="w-full px-3 py-2 text-xs font-mono rounded-md bg-slate-50 dark:bg-[#0B0F17] border border-slate-300 dark:border-slate-700"
                />
              </div>

              <div>
                <label htmlFor="dep-scope" className="block text-xs font-medium mb-1">
                  Obszar źródłowy
                </label>
                <select
                  id="dep-scope"
                  value={deployScope}
                  onChange={(e) => setDeployScope(e.target.value === 'sandbox' ? 'sandbox' : 'workspace')}
                  className="w-full px-3 py-2 text-xs rounded-md bg-slate-50 dark:bg-[#0B0F17] border border-slate-300 dark:border-slate-700"
                >
                  <option value="workspace">workspace (główne repozytorium)</option>
                  <option value="sandbox">sandbox (piaskownica agenta)</option>
                </select>
              </div>

              <div>
                <label htmlFor="dep-source" className="block text-xs font-medium mb-1">
                  Katalog projektu / statyczny
                </label>
                <input
                  id="dep-source"
                  type="text"
                  value={deploySourcePath}
                  onChange={(e) => setDeploySourcePath(e.target.value)}
                  placeholder="np. . lub apps/web"
                  className="w-full px-3 py-2 text-xs font-mono rounded-md bg-slate-50 dark:bg-[#0B0F17] border border-slate-300 dark:border-slate-700"
                />
              </div>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-4 gap-3 items-end">
              <label className="flex items-center gap-2 text-xs py-2 cursor-pointer">
                <input
                  type="checkbox"
                  checked={deployBuild}
                  onChange={(e) => setDeployBuild(e.target.checked)}
                  className="rounded border-slate-300 dark:border-slate-700"
                />
                <span>Uruchom build przed wysyłką</span>
              </label>

              <div>
                <label htmlFor="dep-script" className="block text-xs font-medium mb-1">
                  Skrypt npm (gdy build aktywny)
                </label>
                <input
                  id="dep-script"
                  type="text"
                  disabled={!deployBuild}
                  value={deployBuildScript}
                  onChange={(e) => setDeployBuildScript(e.target.value)}
                  className="w-full px-3 py-2 text-xs font-mono rounded-md bg-slate-50 dark:bg-[#0B0F17] border border-slate-300 dark:border-slate-700 disabled:opacity-50"
                />
              </div>

              <div>
                <label htmlFor="dep-output" className="block text-xs font-medium mb-1">
                  Katalog wynikowy (opcjonalnie)
                </label>
                <input
                  id="dep-output"
                  type="text"
                  value={deployOutputDir}
                  onChange={(e) => setDeployOutputDir(e.target.value)}
                  placeholder="dist / build / ."
                  className="w-full px-3 py-2 text-xs font-mono rounded-md bg-slate-50 dark:bg-[#0B0F17] border border-slate-300 dark:border-slate-700"
                />
              </div>

              <div>
                <label htmlFor="dep-branch" className="block text-xs font-medium mb-1">
                  Gałąź (main = produkcja)
                </label>
                <input
                  id="dep-branch"
                  type="text"
                  value={deployBranch}
                  onChange={(e) => setDeployBranch(e.target.value)}
                  className="w-full px-3 py-2 text-xs font-mono rounded-md bg-slate-50 dark:bg-[#0B0F17] border border-slate-300 dark:border-slate-700"
                />
              </div>
            </div>

            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setShowDeployForm(false)}
                className="px-3.5 py-2 text-xs font-medium rounded-md border border-slate-300 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800 whitespace-nowrap shrink-0 cursor-pointer"
              >
                Anuluj
              </button>
              <button
                type="submit"
                disabled={deploying}
                className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-medium rounded-md bg-blue-600 hover:bg-blue-500 text-white disabled:opacity-50 whitespace-nowrap shrink-0 cursor-pointer"
              >
                <FolderUp className="w-3.5 h-3.5" />
                {deploying ? 'Budowanie i wysyłanie…' : 'Wdróż na Cloudflare Pages'}
              </button>
            </div>
          </form>
        )}
      </section>

      {error && (
        <div role="alert" className="p-3.5 rounded-lg bg-red-50 dark:bg-red-950/40 border border-red-300 dark:border-red-900 text-xs text-red-700 dark:text-red-300 whitespace-pre-wrap">
          {error}
        </div>
      )}

      {remoteError && (
        <div role="alert" className="p-3.5 rounded-lg bg-amber-50 dark:bg-amber-950/30 border border-amber-300 dark:border-amber-800 text-xs text-amber-800 dark:text-amber-300">
          Ostrzeżenie API Cloudflare: {remoteError}
        </div>
      )}

      {feedback && (
        <div className="p-3.5 rounded-lg bg-emerald-50 dark:bg-emerald-950/30 border border-emerald-300 dark:border-emerald-900 text-xs text-emerald-800 dark:text-emerald-300">
          {feedback}
        </div>
      )}

      {/* Unconfigured onboarding callout */}
      {status && !status.configured && (
        <div className="p-6 rounded-lg bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800 space-y-3">
          <div className="flex items-start gap-3">
            <ShieldCheck className="w-5 h-5 text-blue-600 dark:text-blue-400 shrink-0 mt-0.5" />
            <div className="space-y-1.5">
              <h3 className="text-sm font-semibold">Połącz konto Cloudflare Pages, aby agenci mogli publikować aplikacje</h3>
              <p className="text-xs text-slate-600 dark:text-slate-400 leading-relaxed max-w-3xl">
                Użyj przycisku <strong>Skonfiguruj klucze</strong> powyżej, aby zapisać <code className="font-mono">cloudflare-api-token</code> (uprawnienie Account → Cloudflare Pages → Edit) oraz <code className="font-mono">cloudflare-account-id</code> w zaszyfrowanym skarbcu, albo skonfiguruj zmienne środowiskowe <code className="font-mono">CLOUDFLARE_API_TOKEN</code> i <code className="font-mono">CLOUDFLARE_ACCOUNT_ID</code> na serwerze. Gdy klucze będą aktywne, narzędzia <code className="font-mono">pages_deploy</code>, <code className="font-mono">pages_status</code>, <code className="font-mono">pages_deployments</code> oraz <code className="font-mono">pages_delete</code> staną się gotowe dla wszystkich agentów MCP.
              </p>
            </div>
          </div>
        </div>
      )}

      {/* Master-Detail: Projects List (Left 4 cols) + Deployments & Logs (Right 8 cols) */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        <aside className="lg:col-span-4 bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800 rounded-lg overflow-hidden">
          <div className="p-4 border-b border-slate-200 dark:border-slate-800 space-y-3">
            <div className="flex items-center justify-between gap-2">
              <h3 className="text-sm font-semibold">Projekty Cloudflare ({projects.length})</h3>
              {status?.configured && (
                <button
                  type="button"
                  onClick={() => setShowDeployForm(true)}
                  className="inline-flex items-center gap-1 text-xs font-medium text-blue-600 dark:text-blue-400 hover:underline whitespace-nowrap shrink-0 cursor-pointer"
                >
                  <Plus className="w-3.5 h-3.5" /> Wdróż
                </button>
              )}
            </div>
            <div className="relative">
              <Search className="w-4 h-4 text-slate-400 absolute left-3 top-2 pointer-events-none" />
              <input
                type="search"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Szukaj projektu lub domeny…"
                className="w-full pl-9 pr-3 py-1.5 text-xs rounded-md bg-slate-50 dark:bg-[#0B0F17] border border-slate-300 dark:border-slate-700"
              />
            </div>
          </div>

          {filteredProjects.length === 0 ? (
            <div className="p-6 text-xs text-slate-500 dark:text-slate-400 space-y-2">
              <p>
                {status?.configured
                  ? 'Brak projektów Cloudflare Pages pasujących do filtra. Uruchom pierwsze wdrożenie, aby utworzyć projekt automatycznie.'
                  : 'Lista projektów pojawi się po skonfigurowaniu poświadczeń Cloudflare.'}
              </p>
            </div>
          ) : (
            <div className="divide-y divide-slate-200 dark:divide-slate-800 max-h-[560px] overflow-y-auto">
              {filteredProjects.map((proj) => {
                const active = proj.name === selectedProjectName
                return (
                  <button
                    key={proj.name}
                    type="button"
                    onClick={() => setSelectedProjectName(proj.name)}
                    className={`w-full px-4 py-3.5 text-left transition-colors cursor-pointer ${
                      active ? 'bg-blue-50/70 dark:bg-blue-950/30' : 'hover:bg-slate-50 dark:hover:bg-slate-800/40'
                    }`}
                  >
                    <p className="text-xs font-mono font-semibold truncate">{proj.name}</p>
                    <p className="text-[11px] font-mono text-slate-500 dark:text-slate-400 truncate mt-0.5">
                      {proj.productionUrl ?? `${proj.name}.pages.dev`}
                    </p>
                    <p className="text-[11px] text-slate-500 dark:text-slate-400 mt-1 font-mono tabular-nums">
                      gałąź: {proj.productionBranch}
                      {proj.latestDeploymentStatus ? ` · ostatnie: ${proj.latestDeploymentStatus}` : ''}
                    </p>
                  </button>
                )
              })}
            </div>
          )}
        </aside>

        {/* Right Detail Panel */}
        <div className="lg:col-span-8 space-y-5">
          {selectedProject ? (
            <>
              <section className="bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800 rounded-lg p-5 space-y-4">
                <div className="flex flex-wrap items-start justify-between gap-4">
                  <div className="space-y-1 min-w-0">
                    <h3 className="text-base font-mono font-semibold break-all">{selectedProject.name}</h3>
                    {safeHttpsHref(selectedProject.productionUrl) && (
                      <div className="flex flex-wrap items-center gap-3 text-xs">
                        <a
                          href={safeHttpsHref(selectedProject.productionUrl)!}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="inline-flex items-center gap-1 font-mono text-blue-600 dark:text-blue-400 hover:underline break-all"
                        >
                          {selectedProject.productionUrl}
                          <ExternalLink className="w-3.5 h-3.5 shrink-0" />
                        </a>
                        <button
                          type="button"
                          onClick={() => void handleCopy(`prod:${selectedProject.name}`, selectedProject.productionUrl!)}
                          className="inline-flex items-center gap-1 text-slate-600 dark:text-slate-300 hover:underline whitespace-nowrap shrink-0 cursor-pointer"
                        >
                          {copiedKey === `prod:${selectedProject.name}` ? <Check className="w-3.5 h-3.5" /> : <Copy className="w-3.5 h-3.5" />}
                          {copiedKey === `prod:${selectedProject.name}` ? 'Skopiowano' : 'Kopiuj link'}
                        </button>
                      </div>
                    )}
                    <p className="text-xs font-mono tabular-nums text-slate-500 dark:text-slate-400">
                      Gałąź produkcyjna: {selectedProject.productionBranch}
                      {selectedProject.domains.length > 0 ? ` · Domeny: ${selectedProject.domains.join(', ')}` : ''}
                    </p>
                  </div>

                  <div className="flex items-center gap-2 shrink-0">
                    <button
                      type="button"
                      onClick={() => {
                        setDeployProjectName(selectedProject.name)
                        setShowDeployForm(true)
                      }}
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-md bg-blue-600 hover:bg-blue-500 text-white whitespace-nowrap shrink-0 cursor-pointer"
                    >
                      <FolderUp className="w-3.5 h-3.5" /> Wdróż nową wersję
                    </button>

                    {confirmDeleteProject === selectedProject.name ? (
                      <div className="flex items-center gap-1.5">
                        <button
                          type="button"
                          disabled={deletingKey === `proj:${selectedProject.name}`}
                          onClick={() => void handleDeleteProject(selectedProject.name)}
                          className="px-2.5 py-1.5 text-xs font-medium rounded-md bg-red-600 hover:bg-red-500 text-white whitespace-nowrap shrink-0 cursor-pointer disabled:opacity-50"
                        >
                          {deletingKey === `proj:${selectedProject.name}` ? 'Usuwanie…' : 'Potwierdź usunięcie'}
                        </button>
                        <button
                          type="button"
                          onClick={() => setConfirmDeleteProject(null)}
                          className="px-2.5 py-1.5 text-xs rounded-md border border-slate-300 dark:border-slate-700 cursor-pointer"
                        >
                          Anuluj
                        </button>
                      </div>
                    ) : (
                      <button
                        type="button"
                        onClick={() => setConfirmDeleteProject(selectedProject.name)}
                        className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-medium rounded-md border border-red-300 dark:border-red-900 text-red-700 dark:text-red-300 hover:bg-red-50 dark:hover:bg-red-950/40 whitespace-nowrap shrink-0 cursor-pointer"
                      >
                        <Trash2 className="w-3.5 h-3.5" /> Usuń projekt
                      </button>
                    )}
                  </div>
                </div>
              </section>

              {/* Deployments History Table */}
              <section className="bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800 rounded-lg overflow-hidden">
                <div className="px-5 py-3.5 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between gap-4">
                  <h3 className="text-sm font-semibold">Historia wdrożeń ({projectDeployments.length})</h3>
                  <button
                    type="button"
                    onClick={() => void loadProjectDeployments(selectedProject.name)}
                    disabled={deploymentsLoading}
                    className="inline-flex items-center gap-1 text-xs text-slate-600 dark:text-slate-300 hover:underline cursor-pointer"
                  >
                    <RefreshCw className={`w-3.5 h-3.5 ${deploymentsLoading ? 'animate-spin' : ''}`} /> Odśwież
                  </button>
                </div>

                {deploymentsLoading && projectDeployments.length === 0 ? (
                  <div className="p-5 space-y-2">
                    {[1, 2, 3].map((n) => (
                      <div key={n} className="h-10 rounded bg-slate-100 dark:bg-slate-800 animate-pulse" />
                    ))}
                  </div>
                ) : projectDeployments.length === 0 ? (
                  <div className="p-6 text-xs text-slate-500 dark:text-slate-400">
                    Ten projekt nie ma jeszcze żadnych wdrożeń na Cloudflare Pages.
                  </div>
                ) : (
                  <div className="overflow-x-auto">
                    <table className="w-full text-left border-collapse text-xs">
                      <thead className="bg-slate-50 dark:bg-[#0B0F17] border-b border-slate-200 dark:border-slate-800 text-slate-500">
                        <tr>
                          <th className="py-2.5 px-4 font-medium">ID / Środowisko</th>
                          <th className="py-2.5 px-3 font-medium">Gałąź / Status</th>
                          <th className="py-2.5 px-3 font-medium">Publiczny Link</th>
                          <th className="py-2.5 px-3 font-medium">Data</th>
                          <th className="py-2.5 px-4 font-medium text-right">Akcje</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-200 dark:divide-slate-800 font-mono">
                        {projectDeployments.map((dep) => {
                          const depHref = safeHttpsHref(dep.url)
                          const statusColor =
                            dep.status === 'success'
                              ? 'text-emerald-600 dark:text-emerald-400'
                              : dep.status === 'failure'
                                ? 'text-red-600 dark:text-red-400'
                                : 'text-amber-600 dark:text-amber-400'
                          return (
                            <tr key={dep.id} className="hover:bg-slate-50 dark:hover:bg-slate-800/30">
                              <td className="py-2.5 px-4 whitespace-nowrap">
                                <span className="font-semibold text-slate-900 dark:text-slate-100">{dep.shortId}</span>
                                <span className="block text-[11px] text-slate-500">
                                  {dep.environment}{dep.buildRan ? ' · build' : ''}
                                </span>
                              </td>
                              <td className="py-2.5 px-3 whitespace-nowrap">
                                <span className="block">{dep.branch ?? '—'}</span>
                                <span className={`text-[11px] ${statusColor}`}>{dep.status}</span>
                              </td>
                              <td className="py-2.5 px-3 max-w-xs">
                                {depHref ? (
                                  <div className="flex items-center gap-2">
                                    <a
                                      href={depHref}
                                      target="_blank"
                                      rel="noopener noreferrer"
                                      className="text-blue-600 dark:text-blue-400 hover:underline truncate"
                                    >
                                      {depHref}
                                    </a>
                                    <button
                                      type="button"
                                      onClick={() => void handleCopy(`dep:${dep.id}`, depHref)}
                                      className="p-1 text-slate-500 hover:text-slate-900 dark:hover:text-slate-100 shrink-0 cursor-pointer"
                                      aria-label="Kopiuj link wdrożenia"
                                    >
                                      {copiedKey === `dep:${dep.id}` ? <Check className="w-3.5 h-3.5" /> : <Copy className="w-3.5 h-3.5" />}
                                    </button>
                                  </div>
                                ) : (
                                  <span className="text-slate-500">—</span>
                                )}
                              </td>
                              <td className="py-2.5 px-3 whitespace-nowrap tabular-nums text-slate-500">
                                {dep.createdOn ? formatTimestamp(dep.createdOn) : '—'}
                              </td>
                              <td className="py-2.5 px-4 text-right whitespace-nowrap font-sans">
                                <div className="inline-flex items-center gap-2">
                                  <button
                                    type="button"
                                    onClick={() => void handleOpenLogs(selectedProject.name, dep.id)}
                                    className="inline-flex items-center gap-1 px-2 py-1 text-xs rounded border border-slate-300 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
                                  >
                                    <FileText className="w-3 h-3" /> Logi
                                  </button>

                                  {confirmDeleteDeploymentId === dep.id ? (
                                    <>
                                      <button
                                        type="button"
                                        disabled={deletingKey === `dep:${dep.id}`}
                                        onClick={() => void handleDeleteDeployment(selectedProject.name, dep.id)}
                                        className="px-2 py-1 text-xs rounded bg-red-600 hover:bg-red-500 text-white cursor-pointer disabled:opacity-50"
                                      >
                                        Potwierdź
                                      </button>
                                      <button
                                        type="button"
                                        onClick={() => setConfirmDeleteDeploymentId(null)}
                                        className="px-2 py-1 text-xs rounded border border-slate-300 dark:border-slate-700 cursor-pointer"
                                      >
                                        Nie
                                      </button>
                                    </>
                                  ) : (
                                    <button
                                      type="button"
                                      onClick={() => setConfirmDeleteDeploymentId(dep.id)}
                                      className="p-1.5 rounded text-slate-500 hover:text-red-600 dark:hover:text-red-400 cursor-pointer"
                                      aria-label={`Usuń wdrożenie ${dep.shortId}`}
                                    >
                                      <Trash2 className="w-3.5 h-3.5" />
                                    </button>
                                  )}
                                </div>
                              </td>
                            </tr>
                          )
                        })}
                      </tbody>
                    </table>
                  </div>
                )}
              </section>

              {/* Deployment & Build Logs Panel */}
              {(logsLoading || selectedLogs) && (
                <section className="bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800 rounded-lg p-5 space-y-3">
                  <div className="flex items-center justify-between gap-2">
                    <h3 className="text-sm font-semibold">
                      Logi wdrożenia {selectedLogs ? `(${selectedLogs.deploymentId.slice(0, 10)})` : ''}
                    </h3>
                    {selectedLogs && (
                      <button
                        type="button"
                        onClick={() => setSelectedLogs(null)}
                        className="text-xs text-slate-500 hover:underline cursor-pointer"
                      >
                        Zamknij logi
                      </button>
                    )}
                  </div>

                  {logsLoading ? (
                    <div className="h-32 rounded bg-slate-100 dark:bg-slate-800 animate-pulse" />
                  ) : selectedLogs ? (
                    <div className="space-y-3">
                      {selectedLogs.localBuildLogs && (
                        <div className="space-y-1">
                          <p className="text-xs font-medium text-slate-600 dark:text-slate-300">
                            Log lokalnego budowania ({selectedLogs.localRecord?.buildScript ?? 'build'}):
                          </p>
                          <pre className="p-3.5 rounded-md bg-slate-900 text-slate-100 text-xs font-mono overflow-auto max-h-56 whitespace-pre-wrap">
                            {selectedLogs.localBuildLogs}
                          </pre>
                        </div>
                      )}

                      <div className="space-y-1">
                        <p className="text-xs font-medium text-slate-600 dark:text-slate-300">
                          Dziennik Cloudflare Pages ({selectedLogs.lines.length} linii):
                        </p>
                        {selectedLogs.lines.length === 0 ? (
                          <p className="text-xs text-slate-500">
                            Brak zdalnych linii logów dla tego wdrożenia (Direct Upload rejestruje logi builda lokalnie powyżej).
                          </p>
                        ) : (
                          <pre className="p-3.5 rounded-md bg-slate-900 text-slate-100 text-xs font-mono overflow-auto max-h-64 whitespace-pre-wrap">
                            {selectedLogs.lines
                              .map((l) => `${l.ts ? `[${l.ts}] ` : ''}${l.line}`)
                              .join('\n')}
                          </pre>
                        )}
                      </div>
                    </div>
                  ) : null}
                </section>
              )}
            </>
          ) : (
            <section className="bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800 rounded-lg p-6 space-y-3">
              <h3 className="text-sm font-semibold">Ostatnie wdrożenia zarejestrowane w MCP-AIO ({localHistory.length})</h3>
              {localHistory.length === 0 ? (
                <p className="text-xs text-slate-500 dark:text-slate-400">
                  Wybierz projekt z listy po lewej stronie lub uruchom publikację przez agenta (<code className="font-mono">pages_deploy</code>), aby zobaczyć linki, historię i logi.
                </p>
              ) : (
                <div className="divide-y divide-slate-200 dark:divide-slate-800 text-xs">
                  {localHistory.slice(0, 15).map((item) => {
                    const href = safeHttpsHref(item.url)
                    return (
                      <div key={item.id} className="py-3 flex flex-wrap items-center justify-between gap-3">
                        <div className="space-y-0.5 min-w-0">
                          <p className="font-mono font-medium">
                            {item.projectName} · {item.environment} ·{' '}
                            <span className={item.status === 'succeeded' ? 'text-emerald-600 dark:text-emerald-400' : 'text-red-600 dark:text-red-400'}>
                              {item.status}
                            </span>
                          </p>
                          <p className="text-slate-500 font-mono truncate">
                            źródło: {item.sourceScope}:{item.sourcePath} → {item.outputPath} · {formatTimestamp(item.createdAt)}
                          </p>
                          {item.error && <p className="text-red-600 dark:text-red-400 break-words">{item.error}</p>}
                        </div>
                        {href && (
                          <a
                            href={href}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="inline-flex items-center gap-1 font-mono text-blue-600 dark:text-blue-400 hover:underline shrink-0"
                          >
                            Otwórz <ExternalLink className="w-3.5 h-3.5" />
                          </a>
                        )}
                      </div>
                    )
                  })}
                </div>
              )}
            </section>
          )}

          {/* Local build logs history for selected project */}
          {selectedProject && projectLocalHistory.some((h) => h.buildLogs) && !selectedLogs && (
            <section className="bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800 rounded-lg p-5 space-y-2">
              <h3 className="text-xs font-semibold text-slate-700 dark:text-slate-300">
                Ostatni lokalny log budowania ({projectLocalHistory.find((h) => h.buildLogs)?.outputPath})
              </h3>
              <pre className="p-3 rounded-md bg-slate-900 text-slate-100 text-xs font-mono overflow-auto max-h-48 whitespace-pre-wrap">
                {projectLocalHistory.find((h) => h.buildLogs)?.buildLogs}
              </pre>
            </section>
          )}
        </div>
      </div>
    </div>
  )
}
