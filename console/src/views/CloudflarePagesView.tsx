import { __t } from '../lib/i18n'
import { ListState, safeErrorMessage } from '../components/ListState'
import { useViewSearchField } from '../lib/view-state'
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
  if (src === 'env') return __t('zmienna-serwera-hz27ke')
  if (src === 'secret_store') return __t('skarbiec-aes-256-gcm-grasna')
  return __t('brak-vgti7p')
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

  const [searchQuery, setSearchQuery] = useViewSearchField()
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
      setError(err instanceof Error ? err.message : __t('nie-udalo-sie-pobrac-listy-w47hof'))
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
      setError(err instanceof Error ? err.message : __t('nie-udalo-sie-pobrac-wdrozen-rvtynt', { 0: projectName }))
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
            description: __t('r130.cfAccountDescription'),
            overwrite: true,
          },
        })
      }
      setCfTokenInput('')
      setCfAccountInput('')
      setShowCredForm(false)
      await loadProjects(true)
      setFeedback(__t('poswiadczenia-cloudflare-zostaly-zaszyfrowane-w-965uw4'))
    } catch (err) {
      setError(err instanceof Error ? err.message : __t('nie-udalo-sie-zapisac-poswiadczen-iwh0jc'))
    } finally {
      setSavingCreds(false)
    }
  }

  async function handleDeploy(e: FormEvent) {
    e.preventDefault()
    if (!deployProjectName.trim()) {
      setError(__t('podaj-nazwe-projektu-cloudflare-pages-lfwnwz'))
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
        __t('wdrozono-0-1-wyslano-2-etb01u', { 0: res.result.projectName, 1: res.result.environment, 2: res.result.filesUploaded, 3: res.result.totalFiles, 4: liveUrl ? ` — link: ${liveUrl}` : '.' }),
      )
    } catch (err) {
      setError(err instanceof Error ? err.message : __t('wdrozenie-na-cloudflare-pages-nie-1uiq5q'))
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
      setError(err instanceof Error ? err.message : __t('nie-udalo-sie-pobrac-logow-4cipgp'))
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
      setFeedback(__t('usunieto-wdrozenie-0-projektu-1-inrj0j', { 0: deploymentId.slice(0, 8), 1: projectName }))
    } catch (err) {
      setError(err instanceof Error ? err.message : __t('nie-udalo-sie-usunac-wdrozenia-4b2rev'))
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
      setFeedback(__t('usunieto-projekt-cloudflare-pages-0-da4e9p', { 0: projectName }))
    } catch (err) {
      setError(err instanceof Error ? err.message : __t('nie-udalo-sie-usunac-projektu-8svvn0'))
    } finally {
      setDeletingKey(null)
    }
  }

  if (loading && !status) {
    return (
      <div className="space-y-4">
        <div className="h-20 rounded-lg bg-surface border border-line animate-pulse" />
        <div className="h-80 rounded-lg bg-surface border border-line animate-pulse" />
      </div>
    )
  }

  return (
    <div className="space-y-5">
      {/* Top Credential & Action Status Strip */}
      <section className="bg-surface border border-line rounded-lg p-4 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div className="space-y-1">
            <div className="flex items-center gap-2">
              <Globe className="w-4 h-4 text-accent shrink-0" />
              <h2 className="text-sm font-semibold">{__t('ui.cloudflareHeading')}</h2>
            </div>
            <p className="text-xs text-muted-ink font-mono tabular-nums">
              <span>
                {__t('r130.cfApiToken')}{' '}
                <strong className={status?.tokenConfigured ? 'text-ok' : 'text-warn'}>
                  {status ? sourceLabel(status.tokenSource) : '…'}
                </strong>
              </span>
              <span aria-hidden="true"> · </span>
              <span>
                {__t('r130.cfAccountId')}{' '}
                <strong className={status?.accountConfigured ? 'text-ok' : 'text-warn'}>
                  {status ? sourceLabel(status.accountSource) : '…'}
                </strong>
              </span>
              <span aria-hidden="true"> · </span>
              <span>
                {__t('bramka-zgod-mcp-kbfvyd')}{' '}<strong className="text-ink">require_approval (deploy/delete)</strong>
              </span>
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => void loadProjects(true)}
              disabled={verifying}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-md border border-line hover:bg-raised whitespace-nowrap shrink-0 cursor-pointer disabled:grayscale disabled:cursor-not-allowed"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${verifying ? 'animate-spin' : ''}`} />
              {verifying ? __t('weryfikacja-8wwdqf') : __t('sprawdz-polaczenie-tqfkia')}
            </button>

            <button
              type="button"
              onClick={() => setShowCredForm((v) => !v)}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-md border border-line hover:bg-raised whitespace-nowrap shrink-0 cursor-pointer"
            >
              <KeyRound className="w-3.5 h-3.5" />
              {showCredForm ? __t('ukryj-klucze-i4m4d8') : status?.configured ? __t('zmien-klucze-c3z6l4') : __t('skonfiguruj-klucze-l233au')}
            </button>

            <button
              type="button"
              disabled={!status?.configured}
              onClick={() => {
                if (selectedProjectName && !deployProjectName) setDeployProjectName(selectedProjectName)
                setShowDeployForm((v) => !v)
              }}
              className="inline-flex items-center gap-1.5 px-3.5 py-1.5 text-xs font-medium rounded-md bg-accent hover:bg-accent text-on-accent disabled:grayscale disabled:cursor-not-allowed whitespace-nowrap shrink-0 cursor-pointer"
            >
              <FolderUp className="w-3.5 h-3.5" />
              {showDeployForm ? __t('zamknij-formularz-u5j0zn') : __t('nowe-wdrozenie-or9bjj')}
            </button>
          </div>
        </div>

        {/* Inline AES-256-GCM Secret Configuration Form */}
        {showCredForm && (
          <form
            onSubmit={handleSaveCredentials}
            className="pt-4 border-t border-line space-y-3"
          >
            <p className="text-xs text-ink">
              {__t('wartosci-sa-szyfrowane-w-lokalnym-8zu160')}{' '}<code className="font-mono">secrets.json</code> {__t('aes-256-gcm-i-automatycznie-w8hvqt')}{' '}<code className="font-mono">CLOUDFLARE_API_TOKEN</code> {__t('oraz-u2s4pr')}{' '}<code className="font-mono">CLOUDFLARE_ACCOUNT_ID</code>.
            </p>
            <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
              <div>
                <label htmlFor="cf-account-id" className="block text-xs font-medium mb-1">
                  {__t('r130.cfAccountLabel', { id: 'cloudflare-account-id' })}
                </label>
                <input
                  id="cf-account-id"
                  type="text"
                  value={cfAccountInput}
                  onChange={(e) => setCfAccountInput(e.target.value)}
                  placeholder={__t('r130.cfAccountPlaceholder')}
                  className="w-full px-3 py-2 text-xs font-mono rounded-md bg-raised border border-line"
                />
              </div>
              <div>
                <label htmlFor="cf-api-token" className="block text-xs font-medium mb-1">
                  {__t('r130.cfTokenLabel', { id: 'cloudflare-api-token' })}
                </label>
                <input
                  id="cf-api-token"
                  type="password"
                  value={cfTokenInput}
                  onChange={(e) => setCfTokenInput(e.target.value)}
                  placeholder={__t('r130.cfTokenPlaceholder')}
                  className="w-full px-3 py-2 text-xs rounded-md bg-raised border border-line"
                />
              </div>
            </div>
            <div className="flex flex-wrap items-center justify-between gap-2">
              <button
                type="button"
                onClick={() => onNavigate('access')}
                className="text-xs text-accent hover:underline cursor-pointer"
              >
                {__t('zarzadzaj-wszystkimi-sekretami-w-dostep-n27rit')}</button>
              <button
                type="submit"
                disabled={savingCreds || (!cfTokenInput.trim() && !cfAccountInput.trim())}
                className="px-4 py-2 text-xs font-medium rounded-md bg-ok hover:bg-ok text-on-accent disabled:grayscale disabled:cursor-not-allowed whitespace-nowrap shrink-0 cursor-pointer"
              >
                {savingCreds ? __t('zapisywanie-ara9b5') : __t('zapisz-w-skarbcu-i-zweryfikuj-6tjdz3')}
              </button>
            </div>
          </form>
        )}

        {/* Deploy / Build & Push Form */}
        {showDeployForm && (
          <form
            onSubmit={handleDeploy}
            className="pt-4 border-t border-line space-y-4"
          >
            <div className="flex items-center justify-between gap-2">
              <h3 className="text-xs font-semibold">{__t('wdroz-aplikacje-statyczna-lub-z-g2dalq')}</h3>
              <button
                type="button"
                onClick={() => setShowDeployForm(false)}
                className="p-1 text-muted-ink hover:text-ink cursor-pointer"
                aria-label={__t('zamknij-formularz-wdrozenia-uxgmlm')}
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
              <div>
                <label htmlFor="dep-project" className="block text-xs font-medium mb-1">
                  {__t('nazwa-projektu-pages-dn1w1m')}</label>
                <input aria-label={__t('zamknij-formularz-wdrozenia-uxgmlm')}
                  id="dep-project"
                  type="text"
                  required
                  value={deployProjectName}
                  onChange={(e) => setDeployProjectName(e.target.value)}
                  placeholder={__t('r130.example', { example: 'moja-apka-ai' })}
                  className="w-full px-3 py-2 text-xs font-mono rounded-md bg-raised border border-line"
                />
              </div>

              <div>
                <label htmlFor="dep-scope" className="block text-xs font-medium mb-1">
                  {__t('obszar-zrodlowy-zt86bq')}</label>
                <select aria-label={__t('obszar-zrodlowy-zt86bq')}
                  id="dep-scope"
                  value={deployScope}
                  onChange={(e) => setDeployScope(e.target.value === 'sandbox' ? 'sandbox' : 'workspace')}
                  className="w-full px-3 py-2 text-xs rounded-md bg-raised border border-line"
                >
                  <option value="workspace">{__t('workspace-glowne-repozytorium-a9tp8m')}</option>
                  <option value="sandbox">{__t('sandbox-piaskownica-agenta-xsgcyo')}</option>
                </select>
              </div>

              <div>
                <label htmlFor="dep-source" className="block text-xs font-medium mb-1">
                  {__t('katalog-projektu-statyczny-b6cabk')}</label>
                <input aria-label={__t('katalog-projektu-statyczny-b6cabk')}
                  id="dep-source"
                  type="text"
                  value={deploySourcePath}
                  onChange={(e) => setDeploySourcePath(e.target.value)}
                  placeholder={__t('np-lub-apps-web-cfyqkb')}
                  className="w-full px-3 py-2 text-xs font-mono rounded-md bg-raised border border-line"
                />
              </div>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-4 gap-3 items-end">
              <label className="flex items-center gap-2 text-xs py-2 cursor-pointer">
                <input
                  type="checkbox"
                  checked={deployBuild}
                  onChange={(e) => setDeployBuild(e.target.checked)}
                  className="rounded border-line"
                />
                <span>{__t('uruchom-build-przed-wysylka-8z9zl5')}</span>
              </label>

              <div>
                <label htmlFor="dep-script" className="block text-xs font-medium mb-1">
                  {__t('skrypt-npm-gdy-build-aktywny-oxenjx')}</label>
                <input aria-label={__t('skrypt-npm-gdy-build-aktywny-oxenjx')}
                  id="dep-script"
                  type="text"
                  disabled={!deployBuild}
                  value={deployBuildScript}
                  onChange={(e) => setDeployBuildScript(e.target.value)}
                  className="w-full px-3 py-2 text-xs font-mono rounded-md bg-raised border border-line disabled:grayscale disabled:cursor-not-allowed"
                />
              </div>

              <div>
                <label htmlFor="dep-output" className="block text-xs font-medium mb-1">
                  {__t('katalog-wynikowy-opcjonalnie-ii8cdu')}</label>
                <input aria-label={__t('katalog-wynikowy-opcjonalnie-ii8cdu')}
                  id="dep-output"
                  type="text"
                  value={deployOutputDir}
                  onChange={(e) => setDeployOutputDir(e.target.value)}
                  placeholder="dist / build / ."
                  className="w-full px-3 py-2 text-xs font-mono rounded-md bg-raised border border-line"
                />
              </div>

              <div>
                <label htmlFor="dep-branch" className="block text-xs font-medium mb-1">
                  {__t('galaz-main-produkcja-1jjjey')}</label>
                <input aria-label={__t('galaz-main-produkcja-1jjjey')}
                  id="dep-branch"
                  type="text"
                  value={deployBranch}
                  onChange={(e) => setDeployBranch(e.target.value)}
                  className="w-full px-3 py-2 text-xs font-mono rounded-md bg-raised border border-line"
                />
              </div>
            </div>

            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setShowDeployForm(false)}
                className="px-3.5 py-2 text-xs font-medium rounded-md border border-line hover:bg-raised whitespace-nowrap shrink-0 cursor-pointer"
              >
                {__t('anuluj-kr93jw')}</button>
              <button
                type="submit"
                disabled={deploying}
                className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-medium rounded-md bg-accent hover:bg-accent text-on-accent disabled:grayscale disabled:cursor-not-allowed whitespace-nowrap shrink-0 cursor-pointer"
              >
                <FolderUp className="w-3.5 h-3.5" />
                {deploying ? __t('budowanie-i-wysylanie-njmevr') : __t('wdroz-na-cloudflare-pages-kgb9uv')}
              </button>
            </div>
          </form>
        )}
      </section>

      {error && (
        <ListState
          kind="error"
          message={safeErrorMessage(error, __t('r352.error.none'))}
          onAction={() => void loadProjects()}
        />
      )}

      {remoteError && (
        <div role="alert" className="p-3.5 rounded-lg bg-warn-soft border border-warn text-xs text-ink">
          {__t('ostrzezenie-api-cloudflare-xvyrxe')}{' '}{remoteError}
        </div>
      )}

      {feedback && (
        <div className="p-3.5 rounded-lg bg-ok-soft border border-ok text-xs text-ink">
          {feedback}
        </div>
      )}

      {/* Unconfigured onboarding callout */}
      {status && !status.configured && (
        <div className="p-6 rounded-lg bg-surface border border-line space-y-3">
          <div className="flex items-start gap-3">
            <ShieldCheck className="w-5 h-5 text-accent shrink-0 mt-0.5" />
            <div className="space-y-1.5">
              <h3 className="text-sm font-semibold">{__t('polacz-konto-cloudflare-pages-aby-uuoluc')}</h3>
              <p className="text-xs text-ink leading-relaxed max-w-3xl">
                {__t('uzyj-przycisku-lbtkuz')}{' '}<strong>{__t('skonfiguruj-klucze-l233au')}</strong> {__t('powyzej-aby-zapisac-2kcjvk')}{' '}<code className="font-mono">cloudflare-api-token</code> {__t('uprawnienie-account-cloudflare-pages-edit-cghz9d')}{' '}<code className="font-mono">cloudflare-account-id</code> {__t('w-zaszyfrowanym-skarbcu-albo-skonfiguruj-vvpc7u')}{' '}<code className="font-mono">CLOUDFLARE_API_TOKEN</code> i <code className="font-mono">CLOUDFLARE_ACCOUNT_ID</code> {__t('na-serwerze-gdy-klucze-beda-k6um36')}{' '}<code className="font-mono">pages_deploy</code>, <code className="font-mono">pages_status</code>, <code className="font-mono">pages_deployments</code> {__t('oraz-u2s4pr')}{' '}<code className="font-mono">pages_delete</code> {__t('stana-sie-gotowe-dla-wszystkich-3b6fgb')}{' '}</p>
            </div>
          </div>
        </div>
      )}

      {/* Master-Detail: Projects List (Left 4 cols) + Deployments & Logs (Right 8 cols) */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        <div className="lg:col-span-4 bg-surface border border-line rounded-lg overflow-hidden">
          <div className="p-4 border-b border-line space-y-3">
            <div className="flex items-center justify-between gap-2">
              <h3 className="text-sm font-semibold">{__t('projekty-cloudflare-xou3jk')}{projects.length})</h3>
              {status?.configured && (
                <button
                  type="button"
                  onClick={() => setShowDeployForm(true)}
                  className="inline-flex items-center gap-1 text-xs font-medium text-accent hover:underline whitespace-nowrap shrink-0 cursor-pointer"
                >
                  <Plus className="w-3.5 h-3.5" /> {__t('wdroz-qkd58j')}{' '}</button>
              )}
            </div>
            <div className="relative">
              <Search className="w-4 h-4 text-muted-ink absolute left-3 top-2 pointer-events-none" />
              <input
                type="search"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder={__t('szukaj-projektu-lub-domeny-jzycp2')}
                className="w-full pl-9 pr-3 py-1.5 text-xs rounded-md bg-raised border border-line"
              />
            </div>
          </div>

          {filteredProjects.length === 0 ? (
            <div className="p-6 text-xs text-muted-ink space-y-2">
              <p>
                {status?.configured
                  ? __t('brak-projektow-cloudflare-pages-pasujacych-4vcpr7')
                  : __t('lista-projektow-pojawi-sie-po-kjagjs')}
              </p>
            </div>
          ) : (
            <div className="divide-y divide-line max-h-[560px] overflow-y-auto">
              {filteredProjects.map((proj) => {
                const active = proj.name === selectedProjectName
                return (
                  <button
                    key={proj.name}
                    type="button"
                    onClick={() => setSelectedProjectName(proj.name)}
                    className={`w-full px-4 py-3.5 text-left transition-colors cursor-pointer ${
                      active ? 'bg-accent-soft/70' : 'hover:bg-raised'
                    }`}
                  >
                    <p className="text-xs font-mono font-semibold truncate">{proj.name}</p>
                    <p className="text-xs font-mono text-muted-ink truncate mt-0.5">
                      {proj.productionUrl ?? `${proj.name}.pages.dev`}
                    </p>
                    <p className="text-xs text-muted-ink mt-1 font-mono tabular-nums">
                      {__t('galaz-yuk918')}{' '}{proj.productionBranch}
                      {proj.latestDeploymentStatus ? __t('ostatnie-0-ht233b', { 0: proj.latestDeploymentStatus }) : ''}
                    </p>
                  </button>
                )
              })}
            </div>
          )}
        </div>

        {/* Right Detail Panel */}
        <div className="lg:col-span-8 space-y-5">
          {selectedProject ? (
            <>
              <section className="bg-surface border border-line rounded-lg p-5 space-y-4">
                <div className="flex flex-wrap items-start justify-between gap-4">
                  <div className="space-y-1 min-w-0">
                    <h3 className="text-base font-mono font-semibold break-all">{selectedProject.name}</h3>
                    {safeHttpsHref(selectedProject.productionUrl) && (
                      <div className="flex flex-wrap items-center gap-3 text-xs">
                        <a
                          href={safeHttpsHref(selectedProject.productionUrl)!}
                          target="_blank"
                          rel="noopener noreferrer"
                          aria-label={`${selectedProject.productionUrl} — ${__t('a11y.externalNewTab')}`}
                          className="inline-flex items-center gap-1 font-mono text-accent hover:underline break-all"
                        >
                          {selectedProject.productionUrl}
                          <ExternalLink className="w-3.5 h-3.5 shrink-0" />
                        </a>
                        <button
                          type="button"
                          onClick={() => void handleCopy(`prod:${selectedProject.name}`, selectedProject.productionUrl!)}
                          className="inline-flex items-center gap-1 text-ink hover:underline whitespace-nowrap shrink-0 cursor-pointer"
                        >
                          {copiedKey === `prod:${selectedProject.name}` ? <Check className="w-3.5 h-3.5" /> : <Copy className="w-3.5 h-3.5" />}
                          {copiedKey === `prod:${selectedProject.name}` ? __t('skopiowano-qkqmur') : __t('kopiuj-link-20kr99')}
                        </button>
                      </div>
                    )}
                    <p className="text-xs font-mono tabular-nums text-muted-ink">
                      {__t('galaz-produkcyjna-4wf3rw')}{' '}{selectedProject.productionBranch}
                      {selectedProject.domains.length > 0 ? __t('domeny-0-ue5y22', { 0: selectedProject.domains.join(', ') }) : ''}
                    </p>
                  </div>

                  <div className="flex min-w-0 flex-wrap items-center gap-2">
                    <button
                      type="button"
                      onClick={() => {
                        setDeployProjectName(selectedProject.name)
                        setShowDeployForm(true)
                      }}
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-md bg-accent hover:bg-accent text-on-accent whitespace-nowrap shrink-0 cursor-pointer"
                    >
                      <FolderUp className="w-3.5 h-3.5" /> {__t('wdroz-nowa-wersje-ez8uiw')}{' '}</button>

                    {confirmDeleteProject === selectedProject.name ? (
                      <div className="flex items-center gap-1.5">
                        <button
                          type="button"
                          disabled={deletingKey === `proj:${selectedProject.name}`}
                          onClick={() => void handleDeleteProject(selectedProject.name)}
                          className="px-2.5 py-1.5 text-xs font-medium rounded-md bg-danger hover:bg-danger text-on-accent whitespace-nowrap shrink-0 cursor-pointer disabled:grayscale disabled:cursor-not-allowed"
                        >
                          {deletingKey === `proj:${selectedProject.name}` ? __t('r130.deleting') : __t('potwierdz-usuniecie-5ag4nd')}
                        </button>
                        <button
                          type="button"
                          onClick={() => setConfirmDeleteProject(null)}
                          className="px-2.5 py-1.5 text-xs rounded-md border border-line cursor-pointer"
                        >
                          {__t('anuluj-kr93jw')}</button>
                      </div>
                    ) : (
                      <button
                        type="button"
                        onClick={() => setConfirmDeleteProject(selectedProject.name)}
                        className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-medium rounded-md border border-danger text-ink hover:bg-danger-soft whitespace-nowrap shrink-0 cursor-pointer"
                      >
                        <Trash2 className="w-3.5 h-3.5" /> {__t('usun-projekt-k256rx')}{' '}</button>
                    )}
                  </div>
                </div>
              </section>

              {/* Deployments History Table */}
              <section className="bg-surface border border-line rounded-lg overflow-hidden">
                <div className="px-5 py-3.5 border-b border-line flex items-center justify-between gap-4">
                  <h3 className="text-sm font-semibold">{__t('historia-wdrozen-ga0lb3')}{projectDeployments.length})</h3>
                  <button
                    type="button"
                    onClick={() => void loadProjectDeployments(selectedProject.name)}
                    disabled={deploymentsLoading}
                    className="inline-flex items-center gap-1 text-xs text-ink hover:underline cursor-pointer"
                  >
                    <RefreshCw className={`w-3.5 h-3.5 ${deploymentsLoading ? 'animate-spin' : ''}`} /> {__t('odswiez-rx68qi')}{' '}</button>
                </div>

                {deploymentsLoading && projectDeployments.length === 0 ? (
                  <div className="p-5 space-y-2">
                    {[1, 2, 3].map((n) => (
                      <div key={n} className="h-10 rounded bg-raised animate-pulse" />
                    ))}
                  </div>
                ) : projectDeployments.length === 0 ? (
                  <div className="p-6 text-xs text-muted-ink">
                    {__t('ten-projekt-nie-ma-jeszcze-1zkse3')}</div>
                ) : (
                  <div tabIndex={0} className="overflow-x-auto">
                    <table className="w-full text-left border-collapse text-xs">
                      <thead className="bg-raised border-b border-line text-muted-ink">
                        <tr>
                          <th className="py-2.5 px-4 font-medium">{__t('id-srodowisko-etymww')}</th>
                          <th className="py-2.5 px-3 font-medium">{__t('galaz-status-ow6f3r')}</th>
                          <th className="py-2.5 px-3 font-medium">{__t('publiczny-link-8sd3jp')}</th>
                          <th className="py-2.5 px-3 font-medium">{__t('data-hki9qd')}</th>
                          <th className="py-2.5 px-4 font-medium text-right">{__t('akcje-g30rfb')}</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-line font-mono">
                        {projectDeployments.map((dep) => {
                          const depHref = safeHttpsHref(dep.url)
                          const statusColor =
                            dep.status === 'success'
                              ? 'text-ok'
                              : dep.status === 'failure'
                                ? 'text-danger'
                                : 'text-warn'
                          return (
                            <tr key={dep.id} className="hover:bg-raised">
                              <td className="py-2.5 px-4 whitespace-nowrap">
                                <span className="font-semibold text-ink">{dep.shortId}</span>
                                <span className="block text-xs text-muted-ink">
                                  {dep.environment}{dep.buildRan ? ' · build' : ''}
                                </span>
                              </td>
                              <td className="py-2.5 px-3 whitespace-nowrap">
                                <span className="block">{dep.branch ?? '—'}</span>
                                <span className={`text-xs ${statusColor}`}>{dep.status}</span>
                              </td>
                              <td className="py-2.5 px-3 max-w-xs">
                                {depHref ? (
                                  <div className="flex items-center gap-2">
                                    <a
                                      href={depHref}
                                      target="_blank"
                                      rel="noopener noreferrer"
                                      aria-label={`${depHref} — ${__t('a11y.externalNewTab')}`}
                                      className="text-accent hover:underline truncate"
                                    >
                                      {depHref}
                                    </a>
                                    <button
                                      type="button"
                                      onClick={() => void handleCopy(`dep:${dep.id}`, depHref)}
                                      className="p-1 text-muted-ink hover:text-ink shrink-0 cursor-pointer"
                                      aria-label={__t('kopiuj-link-wdrozenia-iwnuoc')}
                                    >
                                      {copiedKey === `dep:${dep.id}` ? <Check className="w-3.5 h-3.5" /> : <Copy className="w-3.5 h-3.5" />}
                                    </button>
                                  </div>
                                ) : (
                                  <span className="text-muted-ink">—</span>
                                )}
                              </td>
                              <td className="py-2.5 px-3 whitespace-nowrap tabular-nums text-muted-ink">
                                {dep.createdOn ? formatTimestamp(dep.createdOn) : '—'}
                              </td>
                              <td className="py-2.5 px-4 text-right whitespace-nowrap font-sans">
                                <div className="inline-flex items-center gap-2">
                                  <button
                                    type="button"
                                    onClick={() => void handleOpenLogs(selectedProject.name, dep.id)}
                                    className="inline-flex items-center gap-1 px-2 py-1 text-xs rounded border border-line hover:bg-raised cursor-pointer"
                                  >
                                    <FileText className="w-3 h-3" /> {__t('logi-srgcw8')}{' '}</button>

                                  {confirmDeleteDeploymentId === dep.id ? (
                                    <>
                                      <button
                                        type="button"
                                        disabled={deletingKey === `dep:${dep.id}`}
                                        onClick={() => void handleDeleteDeployment(selectedProject.name, dep.id)}
                                        className="px-2 py-1 text-xs rounded bg-danger hover:bg-danger text-on-accent cursor-pointer disabled:grayscale disabled:cursor-not-allowed"
                                      >
                                        {__t('potwierdz-l52fep')}</button>
                                      <button
                                        type="button"
                                        onClick={() => setConfirmDeleteDeploymentId(null)}
                                        className="px-2 py-1 text-xs rounded border border-line cursor-pointer"
                                      >
                                        {__t('nie-xmgcs7')}</button>
                                    </>
                                  ) : (
                                    <button
                                      type="button"
                                      onClick={() => setConfirmDeleteDeploymentId(dep.id)}
                                      className="p-1.5 rounded text-muted-ink hover:text-danger cursor-pointer"
                                      aria-label={__t('usun-wdrozenie-0-d0q11j', { 0: dep.shortId })}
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
                <section className="bg-surface border border-line rounded-lg p-5 space-y-3">
                  <div className="flex items-center justify-between gap-2">
                    <h3 className="text-sm font-semibold">
                      {__t('logi-wdrozenia-49f1ml')}{' '}{selectedLogs ? `(${selectedLogs.deploymentId.slice(0, 10)})` : ''}
                    </h3>
                    {selectedLogs && (
                      <button
                        type="button"
                        onClick={() => setSelectedLogs(null)}
                        className="text-xs text-muted-ink hover:underline cursor-pointer"
                      >
                        {__t('zamknij-logi-3hi8fq')}</button>
                    )}
                  </div>

                  {logsLoading ? (
                    <div className="h-32 rounded bg-raised animate-pulse" />
                  ) : selectedLogs ? (
                    <div className="space-y-3">
                      {selectedLogs.localBuildLogs && (
                        <div className="space-y-1">
                          <p className="text-xs font-medium text-ink">
                            {__t('log-lokalnego-budowania-k9rx5t')}{selectedLogs.localRecord?.buildScript ?? 'build'}):
                          </p>
                          <pre tabIndex={0} className="p-3.5 rounded-md bg-raised text-ink text-xs font-mono overflow-auto max-h-56 whitespace-pre-wrap">
                            {selectedLogs.localBuildLogs}
                          </pre>
                        </div>
                      )}

                      <div className="space-y-1">
                        <p className="text-xs font-medium text-ink">
                          {__t('dziennik-cloudflare-pages-qev0ck')}{selectedLogs.lines.length} {__t('linii-v69im5')}{' '}</p>
                        {selectedLogs.lines.length === 0 ? (
                          <p className="text-xs text-muted-ink">
                            {__t('brak-zdalnych-linii-logow-dla-7qwwpl')}</p>
                        ) : (
                          <pre tabIndex={0} className="p-3.5 rounded-md bg-raised text-ink text-xs font-mono overflow-auto max-h-64 whitespace-pre-wrap">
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
            <section className="bg-surface border border-line rounded-lg p-6 space-y-3">
              <h3 className="text-sm font-semibold">{__t('ostatnie-wdrozenia-zarejestrowane-w-mcp-smqhv4')}{localHistory.length})</h3>
              {localHistory.length === 0 ? (
                <p className="text-xs text-muted-ink">
                  {__t('wybierz-projekt-z-listy-po-us28l0')}<code className="font-mono">pages_deploy</code>{__t('aby-zobaczyc-linki-historie-i-4thwvf')}{' '}</p>
              ) : (
                <div className="divide-y divide-line text-xs">
                  {localHistory.slice(0, 15).map((item) => {
                    const href = safeHttpsHref(item.url)
                    return (
                      <div key={item.id} className="py-3 flex flex-wrap items-center justify-between gap-3">
                        <div className="space-y-0.5 min-w-0">
                          <p className="font-mono font-medium">
                            {item.projectName} · {item.environment} ·{' '}
                            <span className={item.status === 'succeeded' ? 'text-ok' : 'text-danger'}>
                              {item.status}
                            </span>
                          </p>
                          <p className="text-muted-ink font-mono truncate">
                            {__t('zrodlo-b6s959')}{' '}{item.sourceScope}:{item.sourcePath} → {item.outputPath} · {formatTimestamp(item.createdAt)}
                          </p>
                          {item.error && <p className="text-danger break-words">{item.error}</p>}
                        </div>
                        {href && (
                          <a
                            href={href}
                            target="_blank"
                            rel="noopener noreferrer"
                            aria-label={`${__t('otworz-o0dqqk')} — ${__t('a11y.externalNewTab')}`}
                            className="inline-flex items-center gap-1 font-mono text-accent hover:underline shrink-0"
                          >
                            {__t('otworz-o0dqqk')}{' '}<ExternalLink className="w-3.5 h-3.5" />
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
            <section className="bg-surface border border-line rounded-lg p-5 space-y-2">
              <h3 className="text-xs font-semibold text-ink">
                {__t('ostatni-lokalny-log-budowania-av7wal')}{projectLocalHistory.find((h) => h.buildLogs)?.outputPath})
              </h3>
              <pre tabIndex={0} className="p-3 rounded-md bg-raised text-ink text-xs font-mono overflow-auto max-h-48 whitespace-pre-wrap">
                {projectLocalHistory.find((h) => h.buildLogs)?.buildLogs}
              </pre>
            </section>
          )}
        </div>
      </div>
    </div>
  )
}
