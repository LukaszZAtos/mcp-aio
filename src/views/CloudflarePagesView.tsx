import {
  Check,
  Copy,
  Download,
  ExternalLink,
  FileSpreadsheet,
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
  CloudflareDeploymentStatusFilter,
  CloudflareDeploymentSummary,
  CloudflareEnvironmentFilter,
  CloudflareProjectSummary,
  CloudflareReportExportResult,
  CloudflareStatusView,
  NavSection,
  NormalizedCloudflareDeploymentStatus,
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

function classifyDeploymentStatus(rawStatus: string | null | undefined): NormalizedCloudflareDeploymentStatus {
  const s = (rawStatus ?? '').trim().toLowerCase()
  if (s === 'success' || s === 'succeeded' || s === 'ok') return 'succeeded'
  if (s === 'failure' || s === 'failed' || s === 'error') return 'failed'
  if (s === 'canceled' || s === 'cancelled' || s === 'skipped' || s === 'aborted') return 'canceled'
  return 'in_progress'
}

function statusLabelPl(status: NormalizedCloudflareDeploymentStatus): string {
  switch (status) {
    case 'succeeded':
      return 'Udane'
    case 'in_progress':
      return 'W toku'
    case 'failed':
      return 'Nieudane'
    case 'canceled':
      return 'Anulowane'
  }
}

function statusTextColorClass(status: NormalizedCloudflareDeploymentStatus): string {
  switch (status) {
    case 'succeeded':
      return 'text-emerald-600 dark:text-emerald-400'
    case 'failed':
      return 'text-red-600 dark:text-red-400'
    case 'canceled':
      return 'text-slate-500 dark:text-slate-400'
    case 'in_progress':
      return 'text-amber-600 dark:text-amber-400'
  }
}

function formatBytesCompact(bytes: number | null | undefined): string {
  if (bytes === null || bytes === undefined || !Number.isFinite(bytes) || bytes <= 0) return '0 B'
  if (bytes < 1024) return `${Math.round(bytes)} B`
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`
}

function decodeBase64ToArrayBuffer(base64: string): ArrayBuffer {
  const binary = window.atob(base64)
  const buffer = new ArrayBuffer(binary.length)
  const bytes = new Uint8Array(buffer)
  for (let i = 0; i < binary.length; i++) {
    bytes[i] = binary.charCodeAt(i)
  }
  return buffer
}

function triggerBrowserFileDownload(blob: Blob, fileName: string): void {
  const url = URL.createObjectURL(blob)
  const link = document.createElement('a')
  link.href = url
  link.download = fileName
  link.rel = 'noopener'
  document.body.appendChild(link)
  link.click()
  document.body.removeChild(link)
  window.setTimeout(() => URL.revokeObjectURL(url), 1500)
}

interface UnifiedStatsItem {
  key: string
  projectName: string
  id: string
  shortId: string
  environment: 'production' | 'preview'
  branch: string
  rawStatus: string
  normalizedStatus: NormalizedCloudflareDeploymentStatus
  url: string | null
  searchBlob: string
  buildRan: boolean
  filesUploaded: number
  totalBytes: number
}

const DEPLOYMENT_STATUS_OPTIONS: Array<{
  value: CloudflareDeploymentStatusFilter
  label: string
}> = [
  { value: 'all', label: 'Wszystkie' },
  { value: 'succeeded', label: 'Udane' },
  { value: 'in_progress', label: 'W toku' },
  { value: 'failed', label: 'Nieudane' },
  { value: 'canceled', label: 'Anulowane' },
]

const ENVIRONMENT_FILTER_OPTIONS: Array<{
  value: CloudflareEnvironmentFilter
  label: string
}> = [
  { value: 'all', label: 'Wszystkie środowiska' },
  { value: 'production', label: 'Production' },
  { value: 'preview', label: 'Preview' },
]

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

  // Real-time search & status filters (Projects sidebar + Deployments table/history)
  const [searchQuery, setSearchQuery] = useState('')
  const [projectStatusFilter, setProjectStatusFilter] = useState<'all' | 'succeeded' | 'in_progress' | 'failed'>('all')
  const [deploymentSearchQuery, setDeploymentSearchQuery] = useState('')
  const [deploymentStatusFilter, setDeploymentStatusFilter] = useState<CloudflareDeploymentStatusFilter>('all')
  const [deploymentEnvFilter, setDeploymentEnvFilter] = useState<CloudflareEnvironmentFilter>('all')
  const [exportingFormat, setExportingFormat] = useState<'pdf' | 'csv' | null>(null)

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
    return projects.filter((p) => {
      if (projectStatusFilter !== 'all') {
        if (!p.latestDeploymentStatus) return false
        if (classifyDeploymentStatus(p.latestDeploymentStatus) !== projectStatusFilter) return false
      }
      if (!q) return true
      return (
        p.name.toLowerCase().includes(q) ||
        p.productionBranch.toLowerCase().includes(q) ||
        (p.productionUrl ?? '').toLowerCase().includes(q) ||
        (p.latestDeploymentStatus ?? '').toLowerCase().includes(q) ||
        p.domains.some((d) => d.toLowerCase().includes(q))
      )
    })
  }, [projects, searchQuery, projectStatusFilter])

  const selectedProject = useMemo(
    () => projects.find((p) => p.name === selectedProjectName) ?? null,
    [projects, selectedProjectName],
  )

  const matchesDeploymentQueryAndEnv = useCallback(
    (params: {
      normalizedStatus: NormalizedCloudflareDeploymentStatus
      environment: 'production' | 'preview'
      haystack: string
      ignoreStatusFilter?: boolean
    }) => {
      if (!params.ignoreStatusFilter && deploymentStatusFilter !== 'all' && params.normalizedStatus !== deploymentStatusFilter) {
        return false
      }
      if (deploymentEnvFilter !== 'all' && params.environment !== deploymentEnvFilter) {
        return false
      }
      const q = deploymentSearchQuery.trim().toLowerCase()
      if (!q) return true
      return params.haystack.includes(q)
    },
    [deploymentStatusFilter, deploymentEnvFilter, deploymentSearchQuery],
  )

  const filteredProjectDeployments = useMemo(() => {
    return projectDeployments.filter((dep) => {
      const normalizedStatus = classifyDeploymentStatus(dep.status)
      const haystack = [
        dep.id,
        dep.shortId,
        dep.projectName,
        dep.environment,
        dep.branch ?? '',
        dep.status,
        statusLabelPl(normalizedStatus),
        dep.url ?? '',
        dep.aliases.join(' '),
        dep.commitMessage ?? '',
      ]
        .join(' ')
        .toLowerCase()
      return matchesDeploymentQueryAndEnv({
        normalizedStatus,
        environment: dep.environment,
        haystack,
      })
    })
  }, [projectDeployments, matchesDeploymentQueryAndEnv])

  const filteredLocalHistory = useMemo(() => {
    return localHistory.filter((item) => {
      const normalizedStatus = classifyDeploymentStatus(item.status)
      const haystack = [
        item.id,
        item.cloudflareId ?? '',
        item.projectName,
        item.environment,
        item.branch ?? '',
        item.status,
        statusLabelPl(normalizedStatus),
        item.url ?? '',
        item.productionUrl ?? '',
        item.sourceScope,
        item.sourcePath,
        item.outputPath,
        item.author,
        item.error ?? '',
      ]
        .join(' ')
        .toLowerCase()
      return matchesDeploymentQueryAndEnv({
        normalizedStatus,
        environment: item.environment,
        haystack,
      })
    })
  }, [localHistory, matchesDeploymentQueryAndEnv])

  // Unified dataset for live statistics & status filter counters (merges active remote project deployments with local MCP records)
  const unifiedActiveItems = useMemo<UnifiedStatsItem[]>(() => {
    if (selectedProject) {
      const localByCfId = new Map<string, PagesLocalDeploymentRecord>()
      const usedLocalIds = new Set<string>()
      for (const loc of projectLocalHistory) {
        if (loc.cloudflareId) localByCfId.set(loc.cloudflareId, loc)
      }
      const items: UnifiedStatsItem[] = []
      for (const dep of projectDeployments) {
        const linked =
          localByCfId.get(dep.id) ??
          (dep.localRecordId ? projectLocalHistory.find((l) => l.id === dep.localRecordId) : undefined)
        if (linked) usedLocalIds.add(linked.id)
        const normalizedStatus = classifyDeploymentStatus(dep.status)
        items.push({
          key: `rem:${dep.id}`,
          projectName: dep.projectName,
          id: dep.id,
          shortId: dep.shortId,
          environment: dep.environment,
          branch: dep.branch ?? linked?.branch ?? '—',
          rawStatus: dep.status,
          normalizedStatus,
          url: dep.url ?? linked?.url ?? null,
          searchBlob: [
            dep.id,
            dep.shortId,
            dep.projectName,
            dep.environment,
            dep.branch ?? '',
            dep.status,
            statusLabelPl(normalizedStatus),
            dep.url ?? '',
            dep.aliases.join(' '),
            dep.commitMessage ?? '',
          ]
            .join(' ')
            .toLowerCase(),
          buildRan: dep.buildRan || Boolean(linked?.buildRan),
          filesUploaded: linked?.filesUploaded ?? 0,
          totalBytes: linked?.totalBytes ?? 0,
        })
      }
      for (const loc of projectLocalHistory) {
        if (usedLocalIds.has(loc.id)) continue
        const normalizedStatus = classifyDeploymentStatus(loc.status)
        items.push({
          key: `loc:${loc.id}`,
          projectName: loc.projectName,
          id: loc.cloudflareId ?? loc.id,
          shortId: (loc.cloudflareId ?? loc.id).slice(0, 8),
          environment: loc.environment,
          branch: loc.branch ?? '—',
          rawStatus: loc.status,
          normalizedStatus,
          url: loc.url ?? loc.productionUrl ?? null,
          searchBlob: [
            loc.id,
            loc.cloudflareId ?? '',
            loc.projectName,
            loc.environment,
            loc.branch ?? '',
            loc.status,
            statusLabelPl(normalizedStatus),
            loc.url ?? '',
            loc.sourcePath,
            loc.outputPath,
            loc.author,
          ]
            .join(' ')
            .toLowerCase(),
          buildRan: loc.buildRan,
          filesUploaded: loc.filesUploaded,
          totalBytes: loc.totalBytes,
        })
      }
      return items
    }

    return localHistory.map((loc) => {
      const normalizedStatus = classifyDeploymentStatus(loc.status)
      return {
        key: `loc:${loc.id}`,
        projectName: loc.projectName,
        id: loc.cloudflareId ?? loc.id,
        shortId: (loc.cloudflareId ?? loc.id).slice(0, 8),
        environment: loc.environment,
        branch: loc.branch ?? '—',
        rawStatus: loc.status,
        normalizedStatus,
        url: loc.url ?? loc.productionUrl ?? null,
        searchBlob: [
          loc.id,
          loc.cloudflareId ?? '',
          loc.projectName,
          loc.environment,
          loc.branch ?? '',
          loc.status,
          statusLabelPl(normalizedStatus),
          loc.url ?? '',
          loc.productionUrl ?? '',
          loc.sourceScope,
          loc.sourcePath,
          loc.outputPath,
          loc.author,
          loc.error ?? '',
        ]
          .join(' ')
          .toLowerCase(),
        buildRan: loc.buildRan,
        filesUploaded: loc.filesUploaded,
        totalBytes: loc.totalBytes,
      }
    })
  }, [selectedProject, projectDeployments, projectLocalHistory, localHistory])

  // Counts per status (respecting current search query & environment filter so segmented tabs show exact counts)
  const statusCounts = useMemo(() => {
    const counts: Record<CloudflareDeploymentStatusFilter, number> = {
      all: 0,
      succeeded: 0,
      in_progress: 0,
      failed: 0,
      canceled: 0,
    }
    const sourceList = selectedProject
      ? projectDeployments.map((dep) => {
          const normalizedStatus = classifyDeploymentStatus(dep.status)
          return {
            normalizedStatus,
            environment: dep.environment,
            haystack: [
              dep.id,
              dep.shortId,
              dep.projectName,
              dep.environment,
              dep.branch ?? '',
              dep.status,
              statusLabelPl(normalizedStatus),
              dep.url ?? '',
              dep.aliases.join(' '),
              dep.commitMessage ?? '',
            ]
              .join(' ')
              .toLowerCase(),
          }
        })
      : localHistory.map((item) => {
          const normalizedStatus = classifyDeploymentStatus(item.status)
          return {
            normalizedStatus,
            environment: item.environment,
            haystack: [
              item.id,
              item.cloudflareId ?? '',
              item.projectName,
              item.environment,
              item.branch ?? '',
              item.status,
              statusLabelPl(normalizedStatus),
              item.url ?? '',
              item.productionUrl ?? '',
              item.sourceScope,
              item.sourcePath,
              item.outputPath,
              item.author,
              item.error ?? '',
            ]
              .join(' ')
              .toLowerCase(),
          }
        })

    for (const entry of sourceList) {
      if (
        matchesDeploymentQueryAndEnv({
          normalizedStatus: entry.normalizedStatus,
          environment: entry.environment,
          haystack: entry.haystack,
          ignoreStatusFilter: true,
        })
      ) {
        counts.all += 1
        counts[entry.normalizedStatus] += 1
      }
    }
    return counts
  }, [selectedProject, projectDeployments, localHistory, matchesDeploymentQueryAndEnv])

  const liveStats = useMemo(() => {
    const matched = unifiedActiveItems.filter((item) =>
      matchesDeploymentQueryAndEnv({
        normalizedStatus: item.normalizedStatus,
        environment: item.environment,
        haystack: item.searchBlob,
      }),
    )
    let succeeded = 0
    let failed = 0
    let inProgress = 0
    let canceled = 0
    let production = 0
    let preview = 0
    let buildsRan = 0
    let totalFiles = 0
    let totalBytes = 0

    for (const item of matched) {
      if (item.normalizedStatus === 'succeeded') succeeded += 1
      else if (item.normalizedStatus === 'failed') failed += 1
      else if (item.normalizedStatus === 'canceled') canceled += 1
      else inProgress += 1

      if (item.environment === 'production') production += 1
      else preview += 1

      if (item.buildRan) buildsRan += 1
      totalFiles += item.filesUploaded
      totalBytes += item.totalBytes
    }

    const finished = succeeded + failed
    const successRatePct =
      finished > 0 ? Number(((succeeded / finished) * 100).toFixed(1)) : matched.length > 0 ? 100 : 0
    const customDomains = projects.reduce((acc, p) => acc + p.domains.length, 0)

    return {
      totalCount: unifiedActiveItems.length,
      matchedCount: matched.length,
      succeeded,
      failed,
      inProgress,
      canceled,
      successRatePct,
      production,
      preview,
      buildsRan,
      totalFiles,
      totalBytes,
      customDomains,
    }
  }, [unifiedActiveItems, matchesDeploymentQueryAndEnv, projects])

  const hasActiveDeploymentFilters =
    deploymentStatusFilter !== 'all' ||
    deploymentEnvFilter !== 'all' ||
    deploymentSearchQuery.trim().length > 0

  const hasActiveProjectFilters = projectStatusFilter !== 'all' || searchQuery.trim().length > 0

  function resetDeploymentFilters() {
    setDeploymentStatusFilter('all')
    setDeploymentEnvFilter('all')
    setDeploymentSearchQuery('')
  }

  async function handleExportReport(format: 'pdf' | 'csv') {
    setExportingFormat(format)
    setError(null)
    setFeedback(null)
    try {
      const res = await apiRequest<{ report: CloudflareReportExportResult }>('/api/cloudflare/export-report', {
        method: 'POST',
        body: {
          format,
          projectName: selectedProjectName ?? null,
          statusFilter: deploymentStatusFilter,
          environmentFilter: deploymentEnvFilter,
          searchQuery: deploymentSearchQuery.trim(),
        },
      })

      const { report } = res
      if (format === 'pdf') {
        if (!report.pdf) {
          throw new Error('Serwer nie zwrócił strumienia PDF w odpowiedzi eksportu.')
        }
        const pdfBuffer = decodeBase64ToArrayBuffer(report.pdf.base64)
        const blob = new Blob([pdfBuffer], { type: 'application/pdf' })
        triggerBrowserFileDownload(blob, report.pdf.fileName)
        setFeedback(
          `Wyeksportowano raport PDF "${report.pdf.fileName}" (${formatBytesCompact(report.pdf.byteSize)}, stron: ${report.pdf.pageCount}, wdrożeń: ${report.statistics.matchedDeployments}, SHA-256: ${report.reportSha256.slice(0, 16)}…).`,
        )
      } else {
        if (!report.csv) {
          throw new Error('Serwer nie zwrócił zawartości CSV w odpowiedzi eksportu.')
        }
        const blob = new Blob([report.csv.content], { type: 'text/csv;charset=utf-8' })
        triggerBrowserFileDownload(blob, report.csv.fileName)
        setFeedback(
          `Wyeksportowano raport CSV "${report.csv.fileName}" (${formatBytesCompact(report.csv.byteSize)}, wierszy wdrożeń: ${report.csv.rowCount}, SHA-256: ${report.reportSha256.slice(0, 16)}…).`,
        )
      }
    } catch (err) {
      setError(
        err instanceof Error
          ? err.message
          : `Nie udało się wyeksportować raportu statystyk Cloudflare Pages do formatu ${format.toUpperCase()}.`,
      )
    } finally {
      setExportingFormat(null)
    }
  }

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

  const deploymentFilterToolbar = (
    <div className="px-5 py-3 border-b border-slate-200 dark:border-slate-800 bg-slate-50/60 dark:bg-[#0B0F17]/60 space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="relative flex-1 min-w-[220px]">
          <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-2.5 pointer-events-none" />
          <input
            type="search"
            value={deploymentSearchQuery}
            onChange={(e) => setDeploymentSearchQuery(e.target.value)}
            aria-label="Wyszukaj wdrożenie w czasie rzeczywistym"
            placeholder="Szukaj wdrożenia (ID, gałąź, URL, status, ścieżka, commit)…"
            className="w-full pl-8 pr-8 py-1.5 text-xs rounded-md bg-white dark:bg-[#111827] border border-slate-300 dark:border-slate-700"
          />
          {deploymentSearchQuery && (
            <button
              type="button"
              onClick={() => setDeploymentSearchQuery('')}
              aria-label="Wyczyść wyszukiwanie wdrożeń"
              className="p-1 text-slate-400 hover:text-slate-700 dark:hover:text-slate-200 absolute right-1.5 top-1 cursor-pointer"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          )}
        </div>

        <div className="flex items-center gap-1 p-1 rounded-md bg-slate-200/70 dark:bg-slate-800/80">
          {ENVIRONMENT_FILTER_OPTIONS.map((opt) => {
            const active = deploymentEnvFilter === opt.value
            return (
              <button
                key={opt.value}
                type="button"
                aria-pressed={active}
                onClick={() => setDeploymentEnvFilter(opt.value)}
                className={`px-2.5 py-1 text-xs font-medium rounded transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                  active
                    ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 shadow-xs'
                    : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-100'
                }`}
              >
                {opt.label}
              </button>
            )
          })}
        </div>
      </div>

      <div className="flex flex-wrap items-center justify-between gap-2">
        <div
          role="group"
          aria-label="Filtr statusu wdrożeń"
          className="flex flex-wrap items-center gap-1 p-1 rounded-md bg-slate-200/70 dark:bg-slate-800/80"
        >
          {DEPLOYMENT_STATUS_OPTIONS.map((opt) => {
            const active = deploymentStatusFilter === opt.value
            const count = statusCounts[opt.value]
            return (
              <button
                key={opt.value}
                type="button"
                aria-pressed={active}
                onClick={() => setDeploymentStatusFilter(opt.value)}
                className={`px-2.5 py-1 text-xs font-medium rounded transition-colors whitespace-nowrap shrink-0 tabular-nums cursor-pointer ${
                  active
                    ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 shadow-xs'
                    : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-100'
                }`}
              >
                {opt.label} ({count})
              </button>
            )
          })}
        </div>

        {hasActiveDeploymentFilters && (
          <button
            type="button"
            onClick={resetDeploymentFilters}
            className="text-xs font-medium text-blue-600 dark:text-blue-400 hover:underline whitespace-nowrap shrink-0 cursor-pointer"
          >
            Wyczyść filtry wdrożeń
          </button>
        )}
      </div>
    </div>
  )

  if (loading && !status) {
    return (
      <div className="space-y-4">
        <div className="h-20 rounded-lg bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800 animate-pulse" />
        <div className="h-28 rounded-lg bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800 animate-pulse" />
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

      {/* Live Statistics Summary & PDF / CSV Report Export Strip */}
      <section className="bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800 rounded-lg p-4 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="space-y-0.5">
            <h3 className="text-sm font-semibold">Statystyki wdrożeń i eksport raportu Cloudflare Pages</h3>
            <p className="text-xs text-slate-500 dark:text-slate-400 tabular-nums">
              <span>
                Zakres: <strong className="font-mono text-slate-700 dark:text-slate-200">{selectedProjectName ?? 'wszystkie projekty (rejestr MCP)'}</strong>
              </span>
              <span aria-hidden="true"> · </span>
              <span>
                Uwzględnione wdrożenia: <strong className="text-slate-700 dark:text-slate-200">{liveStats.matchedCount}</strong> z {liveStats.totalCount}
              </span>
              {hasActiveDeploymentFilters && (
                <>
                  <span aria-hidden="true"> · </span>
                  <span className="text-blue-600 dark:text-blue-400">eksport uwzględnia aktywne filtry widoku</span>
                </>
              )}
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              disabled={exportingFormat !== null}
              onClick={() => void handleExportReport('pdf')}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-md border border-slate-300 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800 whitespace-nowrap shrink-0 cursor-pointer disabled:opacity-50"
            >
              <Download className="w-3.5 h-3.5" />
              {exportingFormat === 'pdf' ? 'Generowanie PDF…' : 'Eksportuj PDF'}
            </button>

            <button
              type="button"
              disabled={exportingFormat !== null}
              onClick={() => void handleExportReport('csv')}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-md border border-slate-300 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800 whitespace-nowrap shrink-0 cursor-pointer disabled:opacity-50"
            >
              <FileSpreadsheet className="w-3.5 h-3.5" />
              {exportingFormat === 'csv' ? 'Generowanie CSV…' : 'Eksportuj CSV'}
            </button>
          </div>
        </div>

        <div className="grid grid-cols-2 lg:grid-cols-4 gap-4 pt-3 border-t border-slate-200 dark:border-slate-800 text-xs tabular-nums">
          <div className="space-y-0.5">
            <p className="text-slate-500 dark:text-slate-400">Skuteczność wdrożeń</p>
            <p className="text-base font-semibold font-mono text-slate-900 dark:text-slate-100">
              {liveStats.successRatePct}%
            </p>
            <p className="text-slate-500 dark:text-slate-400">
              Udane: <span className="text-emerald-600 dark:text-emerald-400 font-medium">{liveStats.succeeded}</span>
              <span aria-hidden="true"> · </span>
              Nieudane: <span className="text-red-600 dark:text-red-400 font-medium">{liveStats.failed}</span>
            </p>
          </div>

          <div className="space-y-0.5">
            <p className="text-slate-500 dark:text-slate-400">Aktywne i zakończone</p>
            <p className="text-base font-semibold font-mono text-slate-900 dark:text-slate-100">
              {liveStats.matchedCount}
            </p>
            <p className="text-slate-500 dark:text-slate-400">
              W toku: {liveStats.inProgress}
              <span aria-hidden="true"> · </span>
              Anulowane: {liveStats.canceled}
            </p>
          </div>

          <div className="space-y-0.5">
            <p className="text-slate-500 dark:text-slate-400">Podział środowisk</p>
            <p className="text-base font-semibold font-mono text-slate-900 dark:text-slate-100">
              {liveStats.production} prod / {liveStats.preview} preview
            </p>
            <p className="text-slate-500 dark:text-slate-400">
              Z automatycznym buildem: {liveStats.buildsRan}
            </p>
          </div>

          <div className="space-y-0.5">
            <p className="text-slate-500 dark:text-slate-400">Zasoby Direct Upload</p>
            <p className="text-base font-semibold font-mono text-slate-900 dark:text-slate-100">
              {liveStats.totalFiles} plików
            </p>
            <p className="text-slate-500 dark:text-slate-400">
              {formatBytesCompact(liveStats.totalBytes)}
              <span aria-hidden="true"> · </span>
              Projekty: {projects.length} ({liveStats.customDomains} domen)
            </p>
          </div>
        </div>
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
              <h3 className="text-sm font-semibold tabular-nums">
                Projekty Cloudflare ({filteredProjects.length}/{projects.length})
              </h3>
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
                aria-label="Wyszukaj projekt Cloudflare Pages"
                placeholder="Szukaj projektu, gałęzi lub domeny…"
                className="w-full pl-9 pr-8 py-1.5 text-xs rounded-md bg-slate-50 dark:bg-[#0B0F17] border border-slate-300 dark:border-slate-700"
              />
              {searchQuery && (
                <button
                  type="button"
                  onClick={() => setSearchQuery('')}
                  aria-label="Wyczyść wyszukiwanie projektów"
                  className="p-1 text-slate-400 hover:text-slate-700 dark:hover:text-slate-200 absolute right-1.5 top-1 cursor-pointer"
                >
                  <X className="w-3.5 h-3.5" />
                </button>
              )}
            </div>

            {projects.length > 0 && (
              <div
                role="group"
                aria-label="Filtr ostatniego statusu projektu"
                className="flex flex-wrap items-center gap-1 p-1 rounded-md bg-slate-100 dark:bg-slate-800/80"
              >
                {(
                  [
                    { value: 'all', label: 'Wszystkie' },
                    { value: 'succeeded', label: 'Udane' },
                    { value: 'in_progress', label: 'W toku' },
                    { value: 'failed', label: 'Nieudane' },
                  ] as const
                ).map((opt) => {
                  const active = projectStatusFilter === opt.value
                  return (
                    <button
                      key={opt.value}
                      type="button"
                      aria-pressed={active}
                      onClick={() => setProjectStatusFilter(opt.value)}
                      className={`px-2 py-1 text-[11px] font-medium rounded transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                        active
                          ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 shadow-xs'
                          : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-100'
                      }`}
                    >
                      {opt.label}
                    </button>
                  )
                })}
              </div>
            )}
          </div>

          {filteredProjects.length === 0 ? (
            <div className="p-6 text-xs text-slate-500 dark:text-slate-400 space-y-2.5">
              <p>
                {!status?.configured
                  ? 'Lista projektów pojawi się po skonfigurowaniu poświadczeń Cloudflare.'
                  : projects.length === 0
                    ? 'Brak projektów na koncie Cloudflare Pages. Uruchom pierwsze wdrożenie, aby utworzyć projekt automatycznie.'
                    : 'Brak projektów Cloudflare Pages pasujących do wybranych filtrów.'}
              </p>
              {projects.length > 0 && hasActiveProjectFilters && (
                <button
                  type="button"
                  onClick={() => {
                    setSearchQuery('')
                    setProjectStatusFilter('all')
                  }}
                  className="text-xs font-medium text-blue-600 dark:text-blue-400 hover:underline cursor-pointer"
                >
                  Wyczyść filtry projektów
                </button>
              )}
            </div>
          ) : (
            <div className="divide-y divide-slate-200 dark:divide-slate-800 max-h-[560px] overflow-y-auto">
              {filteredProjects.map((proj) => {
                const active = proj.name === selectedProjectName
                const normLatest = proj.latestDeploymentStatus
                  ? classifyDeploymentStatus(proj.latestDeploymentStatus)
                  : null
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
                      <span>gałąź: {proj.productionBranch}</span>
                      {normLatest && (
                        <>
                          <span aria-hidden="true"> · </span>
                          <span className={statusTextColorClass(normLatest)}>
                            ostatnie: {statusLabelPl(normLatest)}
                          </span>
                        </>
                      )}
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

              {/* Deployments History Table with Real-Time Search & Status Filter */}
              <section className="bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800 rounded-lg overflow-hidden">
                <div className="px-5 py-3.5 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between gap-4">
                  <h3 className="text-sm font-semibold tabular-nums">
                    Historia wdrożeń ({filteredProjectDeployments.length}
                    {filteredProjectDeployments.length !== projectDeployments.length
                      ? ` z ${projectDeployments.length}`
                      : ''})
                  </h3>
                  <button
                    type="button"
                    onClick={() => void loadProjectDeployments(selectedProject.name)}
                    disabled={deploymentsLoading}
                    className="inline-flex items-center gap-1 text-xs text-slate-600 dark:text-slate-300 hover:underline whitespace-nowrap shrink-0 cursor-pointer"
                  >
                    <RefreshCw className={`w-3.5 h-3.5 ${deploymentsLoading ? 'animate-spin' : ''}`} /> Odśwież
                  </button>
                </div>

                {deploymentFilterToolbar}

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
                ) : filteredProjectDeployments.length === 0 ? (
                  <div className="p-6 text-xs text-slate-500 dark:text-slate-400 space-y-2">
                    <p>Brak wdrożeń projektu „{selectedProject.name}” spełniających aktywne kryteria statusu lub wyszukiwania.</p>
                    <button
                      type="button"
                      onClick={resetDeploymentFilters}
                      className="font-medium text-blue-600 dark:text-blue-400 hover:underline cursor-pointer"
                    >
                      Wyczyść filtry wdrożeń
                    </button>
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
                        {filteredProjectDeployments.map((dep) => {
                          const depHref = safeHttpsHref(dep.url)
                          const normStatus = classifyDeploymentStatus(dep.status)
                          const statusColor = statusTextColorClass(normStatus)
                          return (
                            <tr key={dep.id} className="hover:bg-slate-50 dark:hover:bg-slate-800/30">
                              <td className="py-2.5 px-4 whitespace-nowrap">
                                <span className="font-semibold text-slate-900 dark:text-slate-100" title={dep.id}>
                                  {dep.shortId}
                                </span>
                                <span className="block text-[11px] text-slate-500">
                                  {dep.environment}{dep.buildRan ? ' · build' : ''}
                                </span>
                              </td>
                              <td className="py-2.5 px-3 whitespace-nowrap">
                                <span className="block">{dep.branch ?? '—'}</span>
                                <span className={`text-[11px] ${statusColor}`}>
                                  {statusLabelPl(normStatus)} ({dep.status})
                                </span>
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
                                {dep.commitMessage && (
                                  <span className="block text-[11px] font-sans text-slate-500 truncate" title={dep.commitMessage}>
                                    {dep.commitMessage}
                                  </span>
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
                                    className="inline-flex items-center gap-1 px-2 py-1 text-xs rounded border border-slate-300 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800 whitespace-nowrap shrink-0 cursor-pointer"
                                  >
                                    <FileText className="w-3 h-3" /> Logi
                                  </button>

                                  {confirmDeleteDeploymentId === dep.id ? (
                                    <>
                                      <button
                                        type="button"
                                        disabled={deletingKey === `dep:${dep.id}`}
                                        onClick={() => void handleDeleteDeployment(selectedProject.name, dep.id)}
                                        className="px-2 py-1 text-xs rounded bg-red-600 hover:bg-red-500 text-white whitespace-nowrap shrink-0 cursor-pointer disabled:opacity-50"
                                      >
                                        Potwierdź
                                      </button>
                                      <button
                                        type="button"
                                        onClick={() => setConfirmDeleteDeploymentId(null)}
                                        className="px-2 py-1 text-xs rounded border border-slate-300 dark:border-slate-700 whitespace-nowrap shrink-0 cursor-pointer"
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
            <section className="bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800 rounded-lg overflow-hidden">
              <div className="px-5 py-3.5 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between gap-3">
                <h3 className="text-sm font-semibold tabular-nums">
                  Ostatnie wdrożenia zarejestrowane w MCP-AIO ({filteredLocalHistory.length}
                  {filteredLocalHistory.length !== localHistory.length ? ` z ${localHistory.length}` : ''})
                </h3>
              </div>

              {deploymentFilterToolbar}

              {localHistory.length === 0 ? (
                <p className="p-6 text-xs text-slate-500 dark:text-slate-400">
                  Wybierz projekt z listy po lewej stronie lub uruchom publikację przez agenta (<code className="font-mono">pages_deploy</code>), aby zobaczyć linki, historię i logi.
                </p>
              ) : filteredLocalHistory.length === 0 ? (
                <div className="p-6 text-xs text-slate-500 dark:text-slate-400 space-y-2">
                  <p>Brak lokalnych wdrożeń spełniających wybrane kryteria wyszukiwania lub statusu.</p>
                  <button
                    type="button"
                    onClick={resetDeploymentFilters}
                    className="font-medium text-blue-600 dark:text-blue-400 hover:underline cursor-pointer"
                  >
                    Wyczyść filtry wdrożeń
                  </button>
                </div>
              ) : (
                <div className="divide-y divide-slate-200 dark:divide-slate-800 text-xs px-5">
                  {filteredLocalHistory.slice(0, 30).map((item) => {
                    const href = safeHttpsHref(item.url)
                    const normStatus = classifyDeploymentStatus(item.status)
                    return (
                      <div key={item.id} className="py-3 flex flex-wrap items-center justify-between gap-3">
                        <div className="space-y-0.5 min-w-0">
                          <p className="font-mono font-medium tabular-nums">
                            <span>{item.projectName}</span>
                            <span aria-hidden="true"> · </span>
                            <span>{item.environment}</span>
                            {item.branch && (
                              <>
                                <span aria-hidden="true"> · </span>
                                <span>gałąź: {item.branch}</span>
                              </>
                            )}
                            <span aria-hidden="true"> · </span>
                            <span className={statusTextColorClass(normStatus)}>
                              {statusLabelPl(normStatus)} ({item.status})
                            </span>
                          </p>
                          <p className="text-slate-500 font-mono truncate tabular-nums">
                            źródło: {item.sourceScope}:{item.sourcePath} → {item.outputPath} · pliki: {item.filesUploaded} ({formatBytesCompact(item.totalBytes)}) · {formatTimestamp(item.createdAt)}
                          </p>
                          {item.error && <p className="text-red-600 dark:text-red-400 break-words">{item.error}</p>}
                        </div>
                        {href && (
                          <a
                            href={href}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="inline-flex items-center gap-1 font-mono text-blue-600 dark:text-blue-400 hover:underline whitespace-nowrap shrink-0"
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
