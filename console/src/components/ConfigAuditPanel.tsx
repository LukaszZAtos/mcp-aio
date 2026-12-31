import { AlertTriangle, CheckCircle2, RotateCcw, FileClock, RefreshCw, ShieldAlert, Trash2 } from 'lucide-react'
import { useCallback, useEffect, useState } from 'react'

import { apiRequest, formatTimestamp, getMemoryBearerToken } from '../lib/api'
import DescriptionDiff from './DescriptionDiff'
import { __t } from '../lib/i18n'

interface Finding {
  class: string
  severity: string
  reason: string
  field?: string | null
}

interface MetadataScanSummary {
  toolsScanned: number
  toolsWithFindings: number
  findingCount: number
  classes: Record<string, number>
  findings: Array<{
    subject: string
    subjectKind: 'tool' | 'resource' | 'prompt' | 'skill'
    field: string | null
    class: string
    severity: string
    reason: string
  }>
}

interface PendingDescription {
  tool: string
  subject?: string
  subjectKind?: 'tool' | 'resource' | 'prompt' | 'skill'
  kind: 'new' | 'changed' | 'suspicious'
  hash: string
  previousHash: string | null
  descriptionHash?: string
  metadataHash?: string
  definitionHash?: string
  changedFields?: string[]
  metadataScan?: {
    findings: Finding[]
    fieldsScanned: number
    classes: string[]
    suspicious: boolean
  }
  description: string
  previousDescription: string | null
  findings: Finding[]
  detectedAt: string
  expiresAt?: string | null
  invocation: {
    arguments: unknown
    at: string
    sessionId: string | null
    tokenId: string | null
    agent: string | null
    tool: string
  } | null
}

interface GateAlert {
  id: string
  at: string
  kind: string
  tool: string | null
  message: string
}

interface GateStatus {
  ok: boolean
  bootstrapped: boolean
  mode: 'enforce' | 'log-only'
  effectiveMode: 'enforce' | 'log-only'
  defaultExpiryDays?: number | null
  expiryTemplates?: number[]
  expiryNoticeLeadMs?: number
  approvedCount: number
  metadataHashEnabled?: boolean
  metadataScan?: MetadataScanSummary
  surfacePin?: {
    configured: boolean
    ok: boolean
    digest: string | null
    toolCount: number | null
    checkedAt: string
  }
  pending: PendingDescription[]
  alerts: GateAlert[]
}

interface AuditStats {
  count: number
  oldest: string | null
  newest: string | null
  ttlMs: number
  expiredCount: number
}

interface ApprovedDescription {
  tool: string
  subject?: string
  subjectKind?: 'tool' | 'resource' | 'prompt' | 'skill'
  hash: string
  metadataHash?: string
  descriptionHash?: string
  changedFields?: string[]
  metadataScan?: {
    findings: Finding[]
    fieldsScanned: number
    classes: string[]
    suspicious: boolean
  }
  description: string
  approvedAt: string
  approvedBy: string
  expiresAt?: string | null
  source: 'baseline' | 'approval' | 'restore'
}

interface ConfigAuditEntry {
  id: string
  at: string
  actor: string
  actorRole: string | null
  category: string
  action: string
  target: string
  before: unknown
  after: unknown
  note: string | null
}

interface AnchorHistoryEntry {
  anchor: { version: number; count: number; head: string | null; at: string; prevAnchorHash?: string | null }
  signature: string
  keyId: string | null
  algorithm?: string
}

interface AnchorVerification {
  status: 'ok' | 'mismatch' | string
  verified?: boolean
  reason: string | null
  failedIndex?: number | null
  checkedAt?: string
}

interface AnchorManifestPreview {
  ok: boolean
  manifest: {
    version: number
    generatedAt: string
    anchorCount: number
    anchorsDigest: string
    anchors: Array<{ anchor: { count: number; head: string | null; at: string; prevAnchorHash?: string | null }; signature: string; keyId: string | null }>
    chain: { valid: boolean; count: number; head: string | null; reason: string | null }
    verification?: AnchorVerification
  }
  signature: string
  keyId: string | null
  algorithm?: string
  verification?: AnchorVerification
  alert?: { active: boolean; reason: string | null; auditRecorded?: boolean }
}

function expiryLocalInput(iso: string | null | undefined): string {
  if (!iso) return ''
  const ms = Date.parse(iso)
  if (!Number.isFinite(ms)) return ''
  const date = new Date(ms)
  const pad = (value: number): string => String(value).padStart(2, '0')
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}T${pad(date.getHours())}:${pad(date.getMinutes())}`
}

export default function ConfigAuditPanel({ refreshSignal }: { refreshSignal?: number }) {
  const [gate, setGate] = useState<GateStatus | null>(null)
  const [audit, setAudit] = useState<ConfigAuditEntry[]>([])
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [feedback, setFeedback] = useState<string | null>(null)
  const [note, setNote] = useState('')
  const [expiryInput, setExpiryInput] = useState('')
  const [restoreSelected, setRestoreSelected] = useState<Record<string, { tool: string; kind?: PendingDescription['subjectKind'] }>>({})
  const [restoringBulk, setRestoringBulk] = useState(false)
  const [restoreFeedback, setRestoreFeedback] = useState<string | null>(null)
  const [approvedExpiryDrafts, setApprovedExpiryDrafts] = useState<Record<string, string>>({})
  const [savingExpiryKey, setSavingExpiryKey] = useState<string | null>(null)
  const [expiringOnly, setExpiringOnly] = useState(false)
  const [expiryDays, setExpiryDays] = useState('7')
  const [expiryTemplate, setExpiryTemplate] = useState('default')
  const [busyTool, setBusyTool] = useState<string | null>(null)
  const [confirmedDiffs, setConfirmedDiffs] = useState<Record<string, boolean>>({})
  const [changingMode, setChangingMode] = useState(false)
  const [kindFilter, setKindFilter] = useState<'all' | 'tool' | 'resource' | 'prompt' | 'skill'>('all')
  const [approvingAll, setApprovingAll] = useState(false)
  const [auditStats, setAuditStats] = useState<AuditStats | null>(null)
  const [confirmPrune, setConfirmPrune] = useState(false)
  const [pruning, setPruning] = useState(false)
  const [previewOpen, setPreviewOpen] = useState(false)
  const [reviewedPreview, setReviewedPreview] = useState(false)
  const [approved, setApproved] = useState<ApprovedDescription[]>([])
  const [selectedApproved, setSelectedApproved] = useState<Record<string, { tool: string; kind: string }>>({})
  const [bulkConfirmOpen, setBulkConfirmOpen] = useState(false)
  const [bulkBusy, setBulkBusy] = useState(false)
  const [gateHistory, setGateHistory] = useState<ConfigAuditEntry[]>([])
  const [historyKind, setHistoryKind] = useState<'all' | 'tool' | 'resource' | 'prompt' | 'skill'>('all')
  const [historyAction, setHistoryAction] = useState<'all' | 'approve' | 'reject' | 'approve_all' | 'unapprove' | 'unapprove_batch' | 'expire' | 'restore' | 'restore_batch'>('all')
  const [anchors, setAnchors] = useState<AnchorHistoryEntry[]>([])
  const [manifestPreview, setManifestPreview] = useState<AnchorManifestPreview | null>(null)
  const [manifestLoading, setManifestLoading] = useState(false)
  const [manifestError, setManifestError] = useState<string | null>(null)
  const [anchorVerifyResult, setAnchorVerifyResult] = useState<{
    status: string
    reason: string | null
    chainCount: number
    anchorCount: number
    checkedAt?: string
  } | null>(null)
  const [anchorAutoVerification, setAnchorAutoVerification] = useState<AnchorVerification | null>(null)
  const [anchorVerifyLoading, setAnchorVerifyLoading] = useState(false)
  const [anchorVerifyError, setAnchorVerifyError] = useState<string | null>(null)
  const [anchorAlertsOnly, setAnchorAlertsOnly] = useState(false)
  const [anchorExportBusy, setAnchorExportBusy] = useState(false)
  const [anchorExportError, setAnchorExportError] = useState<string | null>(null)

  const loadData = useCallback(async () => {
    setLoading(true)
    setError(null)
    try {
      const [gateRes, auditRes, approvedRes, historyRes, anchorsRes] = await Promise.all([
        apiRequest<GateStatus>('/api/tool-description-gate'),
        apiRequest<{
          ok: boolean
          entries: ConfigAuditEntry[]
          stats?: AuditStats
          retentionTtlMs?: number
          count?: number
          oldest?: string | null
          newest?: string | null
        }>(
          anchorAlertsOnly
            ? '/api/config-audit?category=other&action=anchor_mismatch_alert&limit=100'
            : '/api/config-audit?limit=100',
        ),
        apiRequest<{ ok: boolean; approved: ApprovedDescription[] }>('/api/tool-description-gate/approved'),
        apiRequest<{ ok: boolean; entries: ConfigAuditEntry[] }>('/api/config-audit?category=trusted_description&limit=200'),
        apiRequest<{ ok: boolean; count: number; anchors: AnchorHistoryEntry[]; verification?: AnchorVerification }>('/api/config-audit/anchors'),
      ])
      setGate(gateRes)
      setAudit(Array.isArray(auditRes.entries) ? auditRes.entries : [])
      setApproved(Array.isArray(approvedRes.approved) ? approvedRes.approved : [])
      setGateHistory(Array.isArray(historyRes.entries) ? historyRes.entries : [])
      setAnchors(Array.isArray(anchorsRes.anchors) ? anchorsRes.anchors : [])
      setAnchorAutoVerification(anchorsRes.verification ?? null)
      setAuditStats(
        auditRes.stats ?? {
          count: auditRes.count ?? 0,
          oldest: auditRes.oldest ?? null,
          newest: auditRes.newest ?? null,
          ttlMs: auditRes.retentionTtlMs ?? 0,
          expiredCount: 0,
        },
      )
    } catch (err) {
      setError(err instanceof Error ? err.message : __t('r550.guard.errorLoad'))
    } finally {
      setLoading(false)
    }
  }, [anchorAlertsOnly])

  async function exportAnchorAlertsCsv(): Promise<void> {
    setAnchorExportBusy(true)
    setAnchorExportError(null)
    try {
      const token = getMemoryBearerToken()
      const response = await fetch('/api/config-audit?category=other&action=anchor_mismatch_alert&format=csv', {
        headers: token ? { Authorization: `Bearer ${token}` } : {},
      })
      if (!response.ok) throw new Error(`HTTP ${response.status}`)
      const blob = await response.blob()
      const disposition = response.headers.get('content-disposition') ?? ''
      const filename = /filename="([^"]+)"/.exec(disposition)?.[1] ?? 'config-audit-anchor-alerts.csv'
      const url = URL.createObjectURL(blob)
      const anchor = document.createElement('a')
      anchor.href = url
      anchor.download = filename
      document.body.appendChild(anchor)
      anchor.click()
      anchor.remove()
      URL.revokeObjectURL(url)
    } catch (err) {
      setAnchorExportError(err instanceof Error ? err.message : __t('r561.audit.alertsExportError'))
    } finally {
      setAnchorExportBusy(false)
    }
  }

  async function verifyAnchorChain(): Promise<void> {
    setAnchorVerifyLoading(true)
    setAnchorVerifyError(null)
    try {
      const result = await apiRequest<{
        status: string
        reason: string | null
        chainCount: number
        anchorCount: number
        checkedAt?: string
      }>('/api/config-audit/anchor/verify', { method: 'POST', body: JSON.stringify({}) })
      setAnchorVerifyResult(result)
      await loadData()
    } catch (err) {
      setAnchorVerifyError(err instanceof Error ? err.message : __t('r559.audit.verifyError'))
    } finally {
      setAnchorVerifyLoading(false)
    }
  }

  async function loadAnchorManifest(): Promise<void> {
    setManifestLoading(true)
    setManifestError(null)
    try {
      const result = await apiRequest<AnchorManifestPreview>('/api/config-audit/anchor/manifest')
      setManifestPreview(result)
      if (result.verification) setAnchorAutoVerification(result.verification)
      if (result.verification?.status === 'mismatch') void loadData()
    } catch (err) {
      setManifestError(err instanceof Error ? err.message : __t('r558.audit.manifestUnavailable'))
    } finally {
      setManifestLoading(false)
    }
  }

  useEffect(() => {
    void loadData()
  }, [loadData, refreshSignal])

  async function decide(tool: string, decision: 'approve' | 'reject', kind?: PendingDescription['subjectKind']) {
    setBusyTool(tool)
    setError(null)
    setFeedback(null)
    try {
      const pendingItem = (gate?.pending ?? []).find(
        (entry) => entry.tool === tool && (entry.subjectKind ?? 'tool') === (kind ?? 'tool'),
      )
      const confirmKey = `${kind ?? 'tool'}:${tool}`
      const needsConfirmation =
        Boolean(pendingItem) &&
        pendingItem!.previousDescription !== null &&
        (pendingItem!.description !== pendingItem!.previousDescription ||
          Boolean(pendingItem!.changedFields?.includes('description')))
      if (decision === 'approve' && needsConfirmation && !confirmedDiffs[confirmKey]) {
        setError(__t('r589.gate.confirmRequired'))
        return
      }
      let expiresField: { expiresAt?: string | null } = {}
      if (decision === 'approve') {
        if (expiryTemplate === 'none') {
          expiresField = { expiresAt: null }
        } else if (expiryInput.trim()) {
          const ms = Date.parse(expiryInput)
          if (!Number.isFinite(ms)) {
            setError(__t('r555.gate.invalidExpiry'))
            return
          }
          expiresField = { expiresAt: new Date(ms).toISOString() }
        } else {
          const templateDays = /^(\d+)d$/.exec(expiryTemplate)
          if (templateDays) {
            expiresField = { expiresAt: new Date(Date.now() + Number(templateDays[1]) * 24 * 60 * 60 * 1000).toISOString() }
          } else if (expiryTemplate === 'default') {
            expiresField = {}
          }
        }
      }
      const confirmationField =
        decision === 'approve' && needsConfirmation
          ? { confirm: true, confirmHash: pendingItem?.hash }
          : {}
      await apiRequest(`/api/tool-description-gate/${decision}`, {
        method: 'POST',
        body: JSON.stringify({ tool, kind, note: note.trim() || null, ...expiresField, ...confirmationField }),
      })
      if (decision === 'approve') {
        setConfirmedDiffs((current) => {
          const next = { ...current }
          delete next[confirmKey]
          return next
        })
      }
      setFeedback(
        decision === 'approve'
          ? __t('r550.guard.approved', { 0: tool })
          : __t('r550.guard.rejected', { 0: tool }),
      )
      setNote('')
      setExpiryInput('')
      setExpiryTemplate('default')
      await loadData()
    } catch (err) {
      setError(err instanceof Error ? err.message : __t('r550.guard.errorDecision'))
    } finally {
      setBusyTool(null)
    }
  }

  async function restorePending(tool: string, kind?: PendingDescription['subjectKind']) {
    setBusyTool(tool)
    setError(null)
    setFeedback(null)
    try {
      await apiRequest('/api/tool-description-gate/restore', {
        method: 'POST',
        body: JSON.stringify({ tool, kind, note: note.trim() || null }),
      })
      setFeedback(__t('r555.gate.restored', { 0: tool }))
      setNote('')
      await loadData()
    } catch (err) {
      setError(err instanceof Error ? err.message : __t('r550.guard.errorDecision'))
    } finally {
      setBusyTool(null)
    }
  }

  function toggleRestoreSelected(item: PendingDescription): void {
    const key = `${item.subjectKind ?? 'tool'}:${item.tool}`
    setRestoreSelected((current) => {
      const next = { ...current }
      if (next[key]) delete next[key]
      else next[key] = { tool: item.tool, kind: item.subjectKind }
      return next
    })
  }

  async function restoreSelectedBulk(): Promise<void> {
    const items = Object.values(restoreSelected)
    if (items.length === 0) return
    setRestoringBulk(true)
    setError(null)
    setRestoreFeedback(null)
    try {
      const result = await apiRequest<{ ok: boolean; restoredCount: number; failedCount: number; failed: Array<{ tool: string; error: string }> }>(
        '/api/tool-description-gate/restore-batch',
        { method: 'POST', body: JSON.stringify({ items, note: note.trim() || null }) },
      )
      setRestoreFeedback(
        __t('r556.gate.bulkRestored', { 0: String(result.restoredCount ?? 0), 1: String(result.failedCount ?? 0) }) +
          (result.failed?.length ? ` (${result.failed.map((entry) => `${entry.tool}: ${entry.error}`).join(', ')})` : ''),
      )
      setRestoreSelected({})
      setNote('')
      await loadData()
    } catch (err) {
      setError(err instanceof Error ? err.message : __t('r550.guard.errorDecision'))
    } finally {
      setRestoringBulk(false)
    }
  }

  async function restoreExpiringFiltered(): Promise<void> {
    setRestoringBulk(true)
    setError(null)
    setRestoreFeedback(null)
    try {
      const result = await apiRequest<{ ok: boolean; restoredCount: number; failedCount: number; failed: Array<{ tool: string; error: string }> }>(
        '/api/tool-description-gate/restore-batch',
        {
          method: 'POST',
          body: JSON.stringify({ filter: 'expiringSoon', days: expiryWindowDays, note: note.trim() || null }),
        },
      )
      setRestoreFeedback(
        __t('r556.gate.bulkRestored', { 0: String(result.restoredCount ?? 0), 1: String(result.failedCount ?? 0) }) +
          (result.failed?.length ? ` (${result.failed.map((entry) => `${entry.tool}: ${entry.error}`).join(', ')})` : ''),
      )
      setNote('')
      await loadData()
    } catch (err) {
      setError(err instanceof Error ? err.message : __t('r550.guard.errorDecision'))
    } finally {
      setRestoringBulk(false)
    }
  }

  async function saveApprovedExpiry(item: ApprovedDescription): Promise<void> {
    const key = approvedKey(item)
    const raw = approvedExpiryDrafts[key] ?? expiryLocalInput(item.expiresAt)
    let expiresAt: string | null = null
    if (raw.trim()) {
      const ms = Date.parse(raw.trim())
      if (!Number.isFinite(ms)) {
        setError(__t('r556.gate.invalidExpiryEdit'))
        return
      }
      expiresAt = new Date(ms).toISOString()
    }
    setSavingExpiryKey(key)
    setError(null)
    setFeedback(null)
    try {
      await apiRequest('/api/tool-description-gate/approved/expiry', {
        method: 'PATCH',
        body: JSON.stringify({ tool: item.subject ?? item.tool, kind: item.subjectKind ?? 'tool', expiresAt }),
      })
      setFeedback(__t('r556.gate.expiryUpdated', { 0: item.subject ?? item.tool }))
      setApprovedExpiryDrafts((current) => {
        const next = { ...current }
        delete next[key]
        return next
      })
      await loadData()
    } catch (err) {
      setError(err instanceof Error ? err.message : __t('r550.guard.errorDecision'))
    } finally {
      setSavingExpiryKey(null)
    }
  }

  async function changeMode(mode: 'enforce' | 'log-only') {
    setChangingMode(true)
    setError(null)
    setFeedback(null)
    try {
      await apiRequest('/api/tool-description-gate/config', {
        method: 'PUT',
        body: JSON.stringify({ mode }),
      })
      setFeedback(__t('r550.guard.modeChanged', { 0: mode }))
      await loadData()
    } catch (err) {
      setError(err instanceof Error ? err.message : __t('r550.guard.errorMode'))
    } finally {
      setChangingMode(false)
    }
  }

  async function approveAll() {
    setApprovingAll(true)
    setError(null)
    setFeedback(null)
    try {
      const result = await apiRequest<{ ok: boolean; approvedCount: number }>('/api/tool-description-gate/approve-all', {
        method: 'POST',
        body: JSON.stringify({ ...(kindFilter === 'all' ? {} : { kind: kindFilter }), note: note.trim() || null }),
      })
      setFeedback(__t('r552.gate.approvedAll', { 0: String(result.approvedCount ?? 0) }))
      setNote('')
      setPreviewOpen(false)
      setReviewedPreview(false)
      await loadData()
    } catch (err) {
      setError(err instanceof Error ? err.message : __t('r550.guard.errorDecision'))
    } finally {
      setApprovingAll(false)
    }
  }

  async function pruneAudit() {
    setPruning(true)
    setError(null)
    setFeedback(null)
    try {
      const result = await apiRequest<{ ok: boolean; removed: number }>('/api/config-audit/prune', {
        method: 'POST',
        body: JSON.stringify({ confirm: true }),
      })
      setFeedback(__t('r552.audit.pruned', { 0: String(result.removed ?? 0) }))
      setConfirmPrune(false)
      await loadData()
    } catch (err) {
      setError(err instanceof Error ? err.message : __t('r550.guard.errorDecision'))
    } finally {
      setPruning(false)
    }
  }

  function approvedKey(item: ApprovedDescription): string {
    return `${item.subjectKind ?? 'tool'}:${item.subject ?? item.tool}`
  }

  function toggleApproved(item: ApprovedDescription): void {
    const key = approvedKey(item)
    setSelectedApproved((current) => {
      const next = { ...current }
      if (next[key]) delete next[key]
      else next[key] = { tool: item.subject ?? item.tool, kind: item.subjectKind ?? 'tool' }
      return next
    })
  }

  async function confirmBulkUnapprove(): Promise<void> {
    const items = Object.values(selectedApproved)
    if (items.length === 0) return
    setBulkBusy(true)
    setError(null)
    setFeedback(null)
    try {
      const result = await apiRequest<{ ok: boolean; unapprovedCount: number; skippedCount: number }>(
        '/api/tool-description-gate/unapprove-batch',
        {
          method: 'POST',
          body: JSON.stringify({ items, note: note.trim() || null }),
        },
      )
      setFeedback(__t('r554.gate.bulkResult', {
        0: String(result.unapprovedCount ?? 0),
        1: String(result.skippedCount ?? 0),
      }))
      setSelectedApproved({})
      setBulkConfirmOpen(false)
      setNote('')
      await loadData()
    } catch (err) {
      setError(err instanceof Error ? err.message : __t('r550.guard.errorDecision'))
    } finally {
      setBulkBusy(false)
    }
  }

  function entrySubjectKind(entry: ConfigAuditEntry): string {
    const before = entry.before && typeof entry.before === 'object' ? (entry.before as Record<string, unknown>) : null
    const after = entry.after && typeof entry.after === 'object' ? (entry.after as Record<string, unknown>) : null
    const raw = after?.subjectKind ?? before?.subjectKind ?? after?.kind ?? before?.kind
    if (typeof raw === 'string' && ['tool', 'resource', 'prompt', 'skill'].includes(raw)) return raw
    if (entry.target.startsWith('resource:')) return 'resource'
    if (entry.target.startsWith('prompt:')) return 'prompt'
    if (entry.target.startsWith('skill:')) return 'skill'
    return 'tool'
  }

  const parsedExpiryDays = Number.parseInt(expiryDays, 10)
  const expiryWindowDays = Number.isFinite(parsedExpiryDays) && parsedExpiryDays >= 1 ? Math.min(parsedExpiryDays, 3650) : 7
  const expiryHorizon = Date.now() + expiryWindowDays * 24 * 60 * 60 * 1000
  const approvedEntries = expiringOnly
    ? approved.filter((item) => {
        if (!item.expiresAt) return false
        const ms = Date.parse(item.expiresAt)
        return Number.isFinite(ms) && ms <= expiryHorizon
      })
    : approved
  const selectedApprovedCount = Object.keys(selectedApproved).length
  const selectedRestoreCount = Object.keys(restoreSelected).length
  const filteredHistory = gateHistory.filter((entry) => {
    if (historyAction !== 'all' && entry.action !== historyAction) return false
    if (historyKind !== 'all' && entrySubjectKind(entry) !== historyKind) return false
    return true
  })

  const anchorAlertReason =
    manifestPreview?.verification?.status === 'mismatch'
      ? manifestPreview.verification.reason
      : anchorAutoVerification?.status === 'mismatch'
        ? anchorAutoVerification.reason
        : anchorVerifyResult?.status === 'mismatch'
          ? anchorVerifyResult.reason
          : null
  const gateSurfacePin = gate?.surfacePin ?? null
  const pending = gate?.pending ?? []
  const filteredPending = kindFilter === 'all'
    ? pending
    : pending.filter((item) => (item.subjectKind ?? 'tool') === kindFilter)

  return (
    <section className="bg-surface border border-line rounded-lg p-5 space-y-4 min-w-0">
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-line pb-3">
        <div className="min-w-0">
          <div className="flex items-center gap-2">
            <ShieldAlert className="w-4 h-4 text-accent shrink-0" />
            <h2 className="text-sm font-semibold text-ink">{__t('r550.guard.title')}</h2>
          </div>
          <p className="text-xs text-muted-ink mt-0.5">{__t('r550.guard.subtitle')}</p>
        </div>
        <button
          type="button"
          onClick={() => void loadData()}
          disabled={loading}
          className="inline-flex items-center gap-1.5 px-2.5 py-1.5 text-xs rounded-md border border-line bg-raised text-ink hover:bg-surface disabled:opacity-50 cursor-pointer"
        >
          <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
          <span>{__t('r550.guard.refresh')}</span>
        </button>
      </div>

      {error && <div className="rounded-md border border-danger/50 bg-danger/10 p-2.5 text-xs text-ink break-words">{error}</div>}
      {feedback && <div className="rounded-md border border-ok/50 bg-ok/10 p-2.5 text-xs text-ink break-words" data-bulk-unapprove-feedback>{feedback}</div>}

      <div className="flex flex-wrap items-center gap-2 text-xs">
        <span className="text-muted-ink">{__t('r550.guard.modeLabel')}</span>
        <button
          type="button"
          disabled={changingMode || gate?.mode === 'enforce'}
          onClick={() => void changeMode('enforce')}
          className={`px-2.5 py-1 rounded border cursor-pointer disabled:opacity-50 ${
            gate?.mode === 'enforce' ? 'border-accent/50 bg-accent/10 text-ink' : 'border-line bg-raised text-muted-ink'
          }`}
        >
          {__t('r550.guard.modeEnforce')}
        </button>
        <button
          type="button"
          disabled={changingMode || gate?.mode === 'log-only'}
          onClick={() => void changeMode('log-only')}
          className={`px-2.5 py-1 rounded border cursor-pointer disabled:opacity-50 ${
            gate?.mode === 'log-only' ? 'border-warn/50 bg-warn/10 text-ink' : 'border-line bg-raised text-muted-ink'
          }`}
        >
          {__t('r550.guard.modeLogOnly')}
        </button>
        <span className="font-mono text-muted-ink">
          {__t('r550.guard.approvedCount', { 0: String(gate?.approvedCount ?? 0) })}
        </span>
      </div>

      <div className="space-y-2 min-w-0">
        <div className="flex flex-wrap items-end justify-between gap-2">
          <h3 className="text-xs font-semibold text-ink">{__t('r550.guard.pendingTitle')}</h3>
          <div className="flex flex-wrap items-end gap-2">
            <label className="block space-y-1 text-xs">
              <span className="text-muted-ink">{__t('r552.gate.kindFilter')}</span>
              <select
                value={kindFilter}
                onChange={(e) => setKindFilter(e.target.value as typeof kindFilter)}
                className="rounded border border-line bg-canvas px-2 py-1 text-ink"
              >
                <option value="all">{__t('r552.gate.kindAll')}</option>
                <option value="tool">{__t('r552.gate.kindTool')}</option>
                <option value="resource">{__t('r552.gate.kindResource')}</option>
                <option value="prompt">{__t('r552.gate.kindPrompt')}</option>
                <option value="skill">{__t('r552.gate.kindSkill')}</option>
              </select>
            </label>
            <button
              type="button"
              data-approve-all-open
              disabled={approvingAll || filteredPending.length === 0}
              onClick={() => {
                setReviewedPreview(false)
                setPreviewOpen(true)
              }}
              className="inline-flex items-center gap-1 rounded bg-accent px-2.5 py-1.5 text-xs text-on-accent disabled:opacity-50 cursor-pointer"
            >
              <CheckCircle2 className="h-3 w-3" />
              {__t('r552.gate.approveAll')}
              {filteredPending.length > 0 ? ` (${filteredPending.length})` : ''}
            </button>
          </div>
        </div>
        <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
          <label className="block space-y-1">
            <span className="text-xs text-muted-ink">{__t('r550.guard.noteLabel')}</span>
            <input
              type="text"
              value={note}
              onChange={(e) => setNote(e.target.value)}
              placeholder={__t('r550.guard.notePlaceholder')}
              className="w-full rounded border border-line bg-canvas px-2.5 py-1.5 text-xs text-ink"
            />
          </label>
          <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
            <label className="block space-y-1">
              <span className="text-xs text-muted-ink">{__t('r557.gate.templateLabel')}</span>
              <select
                data-gate-expiry-template
                value={expiryTemplate}
                onChange={(event) => {
                  const value = event.target.value
                  setExpiryTemplate(value)
                  if (value === 'default' || value === 'none') {
                    setExpiryInput('')
                  } else {
                    const match = /^(\d+)d$/.exec(value)
                    if (match) setExpiryInput(expiryLocalInput(new Date(Date.now() + Number(match[1]) * 24 * 60 * 60 * 1000).toISOString()))
                  }
                }}
                className="w-full rounded border border-line bg-canvas px-2 py-1.5 text-xs text-ink"
              >
                <option value="default">
                  {gate?.defaultExpiryDays
                    ? __t('r557.gate.templateDefaultDays', { 0: String(gate.defaultExpiryDays) })
                    : __t('r557.gate.templateDefaultNone')}
                </option>
                <option value="none">{__t('r557.gate.templateNoExpiry')}</option>
                {(gate?.expiryTemplates ?? [7, 30]).map((days) => (
                  <option key={days} value={`${days}d`}>
                    {__t('r557.gate.templateDays', { 0: String(days) })}
                  </option>
                ))}
              </select>
            </label>
            <label className="block space-y-1">
              <span className="text-xs text-muted-ink">{__t('r555.gate.expiryLabel')}</span>
              <input
                type="datetime-local"
                data-gate-expiry
                value={expiryInput}
                onChange={(e) => setExpiryInput(e.target.value)}
                className="w-full rounded border border-line bg-canvas px-2.5 py-1.5 font-mono text-xs text-ink"
              />
              <span className="block text-micro text-muted-ink">{__t('r555.gate.expiryHint')}</span>
            </label>
          </div>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            data-restore-selected
            disabled={restoringBulk || selectedRestoreCount === 0}
            onClick={() => void restoreSelectedBulk()}
            className="inline-flex items-center gap-1 rounded border border-line bg-raised px-2.5 py-1 text-xs text-ink hover:bg-surface disabled:opacity-50 cursor-pointer"
          >
            <RotateCcw className="h-3 w-3" />
            {__t('r556.gate.restoreSelected', { 0: String(selectedRestoreCount) })}
          </button>
          {restoreFeedback && (
            <span className="text-xs text-ok" role="status" data-restore-batch-feedback>
              {restoreFeedback}
            </span>
          )}
        </div>
        {pending.length === 0 ? (
          <p className="text-xs text-muted-ink">{__t('r550.guard.pendingEmpty')}</p>
        ) : filteredPending.length === 0 ? (
          <p className="text-xs text-muted-ink">{__t('r552.gate.filterEmpty')}</p>
        ) : (
          <div className="space-y-3">
            {filteredPending.map((item) => (
              <article key={`${item.subjectKind ?? 'tool'}-${item.tool}`} className="rounded-md border border-warn/50 bg-canvas/50 p-3 space-y-2 text-xs min-w-0">
                <div className="flex flex-wrap items-start justify-between gap-2">
                  <div className="min-w-0">
                    <p className="font-mono font-semibold text-ink break-words">
                      {item.tool} <span className="font-normal text-warn">({item.subjectKind ?? 'tool'} / {item.kind})</span>
                    </p>
                    <p className="font-mono text-muted-ink break-all" data-pending-hash={item.hash} title={item.hash}>
                      <span className="text-ink">{__t('r589.gate.hashLabel')}: {item.hash.slice(0, 12)}…</span>
                      {item.previousHash ? ` <- ${item.previousHash.slice(0, 12)}…` : ''} · {formatTimestamp(item.detectedAt)}
                      {item.expiresAt ? ` · ${__t('r557.gate.previousExpiry')}: ${formatTimestamp(item.expiresAt)}` : ''}
                    </p>
                  </div>
                  <div className="flex flex-wrap items-center gap-1.5 shrink-0">
                    <input
                      type="checkbox"
                      data-pending-restore-checkbox={`${item.subjectKind ?? 'tool'}:${item.tool}`}
                      checked={Boolean(restoreSelected[`${item.subjectKind ?? 'tool'}:${item.tool}`])}
                      onChange={() => toggleRestoreSelected(item)}
                      aria-label={`${item.subjectKind ?? 'tool'}:${item.tool}`}
                    />
                    {item.previousDescription && (
                      <button
                        type="button"
                        data-gate-restore={`${item.subjectKind ?? 'tool'}:${item.tool}`}
                        disabled={busyTool === item.tool}
                        onClick={() => void restorePending(item.tool, item.subjectKind)}
                        className="inline-flex items-center gap-1 px-2 py-1 rounded border border-line bg-raised text-ink disabled:opacity-50 cursor-pointer"
                      >
                        <RotateCcw className="w-3 h-3" />
                        {__t('r555.gate.restore')}
                      </button>
                    )}
                    <button
                      type="button"
                      data-gate-approve={item.tool}
                      disabled={
                        busyTool === item.tool ||
                        (item.previousDescription !== null &&
                          (item.description !== item.previousDescription || Boolean(item.changedFields?.includes('description'))) &&
                          !confirmedDiffs[`${item.subjectKind ?? 'tool'}:${item.tool}`])
                      }
                      onClick={() => void decide(item.tool, 'approve', item.subjectKind)}
                      className="inline-flex items-center gap-1 px-2 py-1 rounded bg-accent text-on-accent disabled:opacity-50 cursor-pointer"
                    >
                      <CheckCircle2 className="w-3 h-3" />
                      {__t('r550.guard.approve')}
                    </button>
                    <button
                      type="button"
                      disabled={busyTool === item.tool}
                      onClick={() => void decide(item.tool, 'reject', item.subjectKind)}
                      className="inline-flex items-center gap-1 px-2 py-1 rounded border border-line bg-raised text-ink hover:text-danger disabled:opacity-50 cursor-pointer"
                    >
                      <Trash2 className="w-3 h-3" />
                      {__t('r550.guard.reject')}
                    </button>
                  </div>
                </div>
                {item.findings.length > 0 && (
                  <ul className="space-y-1 text-danger">
                    {item.findings.map((finding) => (
                      <li key={`${finding.class}-${finding.reason}`} className="flex items-start gap-1 break-words">
                        <AlertTriangle className="w-3 h-3 mt-0.5 shrink-0" />
                        <span>
                          [{finding.severity}] {finding.class}
                          {finding.field ? ` (${finding.field})` : ''}: {finding.reason}
                        </span>
                      </li>
                    ))}
                  </ul>
                )}
                <div className="grid grid-cols-1 gap-1 rounded border border-line bg-canvas/70 p-2 font-mono text-micro sm:grid-cols-2" data-definition-scan={item.tool}>
                  <div>
                    <span className="text-muted-ink">{__t('r589.gate.changedFields')}: </span>
                    {item.changedFields && item.changedFields.length > 0 ? (
                      <span className="flex flex-wrap gap-1" data-changed-fields={item.changedFields.join(',')}>
                        {item.changedFields.map((field) => (
                          <span key={field} className="rounded border border-warn/60 bg-warn/10 px-1 text-ink">
                            {field}
                          </span>
                        ))}
                      </span>
                    ) : (
                      <span className="text-muted-ink">{__t('r589.gate.noChangedFields')}</span>
                    )}
                  </div>
                  <div className="space-y-0.5 break-words">
                    <p>
                      <span className="text-muted-ink">{__t('r589.gate.poisoningScan')}: </span>
                      {item.metadataScan?.suspicious || item.findings.some((finding) => finding.severity === 'high') ? (
                        <span className="text-danger" data-poisoning-result="suspicious">
                          {__t('r589.gate.scanSuspicious')}
                          {item.metadataScan?.classes?.length ? ` (${item.metadataScan.classes.join(', ')})` : ''}
                        </span>
                      ) : (
                        <span className="text-ok" data-poisoning-result="clean">
                          {__t('r589.gate.scanClean')}
                        </span>
                      )}
                    </p>
                    <p title={gateSurfacePin?.digest ?? ''}>
                      <span className="text-muted-ink">{__t('r589.gate.surfacePinScan')}: </span>
                      {gateSurfacePin?.configured && gateSurfacePin.ok ? (
                        <span className="text-ok" data-surface-pin-result="ok">
                          {__t('r589.gate.surfacePinOk')}
                          {gateSurfacePin.digest ? ` ${gateSurfacePin.digest.slice(0, 10)}…` : ''}
                        </span>
                      ) : (
                        <span className="text-danger" data-surface-pin-result="missing">
                          {gateSurfacePin?.configured ? __t('r589.gate.surfacePinMismatch') : __t('r589.gate.surfacePinMissing')}
                        </span>
                      )}
                    </p>
                  </div>
                </div>
                <DescriptionDiff previous={item.previousDescription} current={item.description} />
                {item.previousDescription !== null &&
                  (item.description !== item.previousDescription || Boolean(item.changedFields?.includes('description'))) && (
                    <label className="flex items-start gap-2 rounded border border-warn/50 bg-warn/5 p-2 font-mono text-micro text-ink">
                      <input
                        type="checkbox"
                        data-gate-confirm-diff={`${item.subjectKind ?? 'tool'}:${item.tool}`}
                        checked={Boolean(confirmedDiffs[`${item.subjectKind ?? 'tool'}:${item.tool}`])}
                        onChange={(event) =>
                          setConfirmedDiffs((current) => ({
                            ...current,
                            [`${item.subjectKind ?? 'tool'}:${item.tool}`]: event.target.checked,
                          }))
                        }
                      />
                      <span>{__t('r589.gate.confirmDiff')}</span>
                    </label>
                  )}
                <div>
                  <p className="font-semibold text-ink">{__t('r550.guard.invocationTitle')}</p>
                  {item.invocation ? (
                    <>
                      <p className="font-mono text-muted-ink break-all">
                        {item.invocation.tool} · {item.invocation.agent ?? '-'} · {formatTimestamp(item.invocation.at)}
                      </p>
                      <pre className="mt-1 text-ink bg-canvas border border-line rounded p-2 overflow-auto max-h-48 whitespace-pre-wrap break-words">
                        {JSON.stringify(item.invocation.arguments, null, 2)}
                      </pre>
                    </>
                  ) : (
                    <p className="text-muted-ink">{__t('r550.guard.invocationEmpty')}</p>
                  )}
                </div>
              </article>
            ))}
          </div>
        )}
      </div>

      {gate?.metadataScan && (
        <div className="space-y-2 min-w-0" data-gate-metadata-scan>
          <h3 className="text-xs font-semibold text-ink">{__t('r582.gate.metadataScanTitle')}</h3>
          <p className="font-mono text-xs text-muted-ink">
            {__t('r582.gate.metadataScanSummary', {
              scanned: String(gate.metadataScan.toolsScanned),
              withFindings: String(gate.metadataScan.toolsWithFindings),
              findings: String(gate.metadataScan.findingCount),
            })}
          </p>
          {gate.metadataScan.findings.length === 0 ? (
            <p className="text-xs text-muted-ink">{__t('r582.gate.metadataScanClear')}</p>
          ) : (
            <ul className="space-y-1 text-xs max-h-48 overflow-auto divide-y divide-line border border-line rounded-md">
              {gate.metadataScan.findings.map((finding, index) => (
                <li key={`${finding.subject}-${finding.class}-${finding.field ?? ''}-${index}`} className="p-2 min-w-0 break-words">
                  <p className="font-mono text-ink">
                    {finding.subject} · {finding.subjectKind} · {finding.severity} · {finding.class}
                    {finding.field ? ` · ${finding.field}` : ''}
                  </p>
                  <p className="text-muted-ink">{finding.reason}</p>
                </li>
              ))}
            </ul>
          )}
        </div>
      )}

      <div className="rounded border border-line bg-canvas/60 p-2 font-mono text-micro" data-gate-surface-pin>
        <span className="text-muted-ink">{__t('r589.gate.surfacePinScan')}: </span>
        {gateSurfacePin?.configured && gateSurfacePin.ok ? (
          <span className="text-ok" title={gateSurfacePin.digest ?? ''}>
            {__t('r589.gate.surfacePinOk')} · {gateSurfacePin.digest?.slice(0, 16) ?? '-'}… · {gateSurfacePin.toolCount ?? '-'} {__t('r589.gate.tools')}
          </span>
        ) : (
          <span className="text-danger">
            {gateSurfacePin?.configured ? __t('r589.gate.surfacePinMismatch') : __t('r589.gate.surfacePinMissing')}
          </span>
        )}
      </div>

      {(gate?.alerts?.length ?? 0) > 0 && (
        <div className="space-y-2 min-w-0">
          <h3 className="text-xs font-semibold text-ink">{__t('r550.guard.alertsTitle')}</h3>
          <div className="divide-y divide-line border border-line rounded-md max-h-48 overflow-auto">
            {gate!.alerts.slice(0, 20).map((alert) => (
              <div key={alert.id} className="p-2 text-xs min-w-0">
                <p className="font-mono text-ink break-words">
                  [{alert.kind}] {alert.tool ?? '-'} · {formatTimestamp(alert.at)}
                </p>
                <p className="text-muted-ink break-words">{alert.message}</p>
              </div>
            ))}
          </div>
        </div>
      )}

      <div className="space-y-2 min-w-0" data-approved-descriptions>
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h3 className="text-xs font-semibold text-ink">{__t('r554.gate.approvedTitle')}</h3>
            <p className="text-xs text-muted-ink">{__t('r554.gate.approvedHint', { 0: String(approvedEntries.length) })}</p>
          </div>
          <div className="flex flex-wrap items-end gap-2">
            <label className="inline-flex items-center gap-1.5 text-xs text-muted-ink">
              <input
                type="checkbox"
                data-approved-expiring-filter
                checked={expiringOnly}
                onChange={(event) => setExpiringOnly(event.target.checked)}
              />
              {__t('r556.gate.expiringFilter')}
            </label>
            <label className="block space-y-1 text-xs">
              <input
                type="number"
                min={1}
                max={3650}
                data-approved-expiring-days
                value={expiryDays}
                onChange={(event) => setExpiryDays(event.target.value)}
                disabled={!expiringOnly}
                aria-label={__t('r556.gate.expiringDays')}
                className="w-20 rounded border border-line bg-canvas px-2 py-1 font-mono text-ink disabled:opacity-50"
              />
            </label>
            <button
              type="button"
              data-restore-expiring
              disabled={restoringBulk || !expiringOnly}
              onClick={() => void restoreExpiringFiltered()}
              className="inline-flex items-center gap-1 rounded border border-line bg-raised px-2.5 py-1 text-xs text-ink hover:bg-surface disabled:opacity-50 cursor-pointer"
            >
              <RotateCcw className="h-3 w-3" />
              {__t('r557.gate.restoreExpiring')}
            </button>
            <button
              type="button"
              data-unapprove-selected
              disabled={selectedApprovedCount === 0}
              onClick={() => setBulkConfirmOpen(true)}
              className="inline-flex items-center gap-1 rounded border border-danger/60 px-2.5 py-1 text-xs text-danger hover:bg-danger/10 disabled:opacity-50 cursor-pointer"
            >
              <Trash2 className="h-3 w-3" />
              {__t('r554.gate.unapproveSelected', { 0: String(selectedApprovedCount) })}
            </button>
          </div>
        </div>
        <div className="max-h-56 divide-y divide-line overflow-auto rounded-md border border-line">
          {approvedEntries.length === 0 ? (
            <p className="p-2 text-xs text-muted-ink">{__t('r554.gate.approvedEmpty')}</p>
          ) : (
            approvedEntries.map((item) => {
              const key = approvedKey(item)
              return (
                <div key={key} className="flex flex-wrap items-center gap-2 p-2 text-xs" data-approved-item={key}>
                  <input
                    type="checkbox"
                    data-approved-checkbox={key}
                    checked={Boolean(selectedApproved[key])}
                    onChange={() => toggleApproved(item)}
                  />
                  <span className="min-w-0 flex-1 break-words font-mono text-ink">
                    {item.subject ?? item.tool}
                    <span className="ml-2 text-micro text-muted-ink" data-approved-hash={item.hash} title={item.hash}>
                      {item.hash.slice(0, 12)}…
                    </span>
                  </span>
                  <span className="shrink-0 font-mono text-muted-ink">
                    {item.subjectKind ?? 'tool'} · {item.source}
                    {item.expiresAt ? ` · ${formatTimestamp(item.expiresAt)}` : ''}
                  </span>
                  <input
                    type="datetime-local"
                    data-approved-expiry-input={key}
                    value={approvedExpiryDrafts[key] ?? expiryLocalInput(item.expiresAt)}
                    onChange={(event) => setApprovedExpiryDrafts((current) => ({ ...current, [key]: event.target.value }))}
                    aria-label={`${__t('r556.gate.editExpiry')}: ${item.subject ?? item.tool}`}
                    className="rounded border border-line bg-canvas px-1.5 py-0.5 font-mono text-micro text-ink"
                  />
                  <button
                    type="button"
                    data-approved-expiry-save={key}
                    disabled={savingExpiryKey === key}
                    onClick={() => void saveApprovedExpiry(item)}
                    className="rounded border border-line bg-raised px-2 py-0.5 text-micro text-ink hover:bg-surface disabled:opacity-50 cursor-pointer"
                  >
                    {__t('r556.gate.saveExpiry')}
                  </button>
                </div>
              )
            })
          )}
        </div>
      </div>

      <div className="space-y-2 min-w-0" data-gate-history>
        <div className="flex flex-wrap items-end justify-between gap-2">
          <div>
            <h3 className="text-xs font-semibold text-ink">{__t('r554.gate.historyTitle')}</h3>
            <p className="text-xs text-muted-ink">{__t('r554.gate.historyHint')}</p>
          </div>
          <div className="flex flex-wrap gap-2">
            <label className="block space-y-1 text-xs">
              <span className="text-muted-ink">{__t('r552.gate.kindFilter')}</span>
              <select
                data-history-kind
                value={historyKind}
                onChange={(event) => setHistoryKind(event.target.value as typeof historyKind)}
                className="rounded border border-line bg-canvas px-2 py-1 text-ink"
              >
                <option value="all">{__t('r552.gate.kindAll')}</option>
                <option value="tool">{__t('r552.gate.kindTool')}</option>
                <option value="resource">{__t('r552.gate.kindResource')}</option>
                <option value="prompt">{__t('r552.gate.kindPrompt')}</option>
                <option value="skill">{__t('r552.gate.kindSkill')}</option>
              </select>
            </label>
            <label className="block space-y-1 text-xs">
              <span className="text-muted-ink">{__t('r554.gate.historyAction')}</span>
              <select
                data-history-action
                value={historyAction}
                onChange={(event) => setHistoryAction(event.target.value as typeof historyAction)}
                className="rounded border border-line bg-canvas px-2 py-1 text-ink"
              >
                <option value="all">{__t('r554.gate.actionAll')}</option>
                <option value="approve">{__t('r554.gate.actionApprove')}</option>
                <option value="reject">{__t('r554.gate.actionReject')}</option>
                <option value="approve_all">{__t('r554.gate.actionApproveAll')}</option>
                <option value="unapprove">{__t('r554.gate.actionUnapprove')}</option>
                <option value="unapprove_batch">{__t('r554.gate.actionUnapproveBatch')}</option>
                <option value="expire">{__t('r555.gate.actionExpire')}</option>
                <option value="restore">{__t('r555.gate.actionRestore')}</option>
                <option value="restore_batch">{__t('r556.gate.actionRestoreBatch')}</option>
              </select>
            </label>
          </div>
        </div>
        {filteredHistory.length === 0 ? (
          <p className="text-xs text-muted-ink">{__t('r554.gate.historyEmpty')}</p>
        ) : (
          <div className="max-h-48 divide-y divide-line overflow-auto rounded-md border border-line">
            {filteredHistory.map((entry) => (
              <div
                key={entry.id}
                className="p-2 text-xs"
                data-gate-history-entry
                data-history-action={entry.action}
                data-history-kind={entrySubjectKind(entry)}
              >
                <p className="font-mono text-ink break-words">
                  [{entry.action}] {entry.target} · {entrySubjectKind(entry)} · {formatTimestamp(entry.at)}
                </p>
                <p className="font-mono text-muted-ink break-words">
                  {__t('r550.audit.actorLabel')}: {entry.actor}
                  {entry.note ? ` · ${entry.note}` : ''}
                </p>
              </div>
            ))}
          </div>
        )}
      </div>

      <div className="space-y-2 min-w-0">
        <div className="flex items-center gap-2">
          <FileClock className="w-4 h-4 text-accent shrink-0" />
          <h3 className="text-xs font-semibold text-ink">{__t('r550.audit.title')}</h3>
        </div>
        <p className="text-xs text-muted-ink">{__t('r550.audit.subtitle')}</p>
        <div className="flex flex-wrap items-center gap-2 text-xs">
          <button
            type="button"
            data-audit-alert-filter
            aria-pressed={anchorAlertsOnly}
            onClick={() => setAnchorAlertsOnly((value) => !value)}
            className={`rounded border px-2.5 py-1 cursor-pointer ${
              anchorAlertsOnly
                ? 'border-accent bg-accent/10 text-accent'
                : 'border-line bg-raised text-ink hover:bg-surface'
            }`}
          >
            {anchorAlertsOnly ? __t('r561.audit.alertsFilterActive') : __t('r561.audit.alertsFilter')}
          </button>
          <button
            type="button"
            data-audit-alert-export
            disabled={anchorExportBusy}
            onClick={() => void exportAnchorAlertsCsv()}
            className="rounded border border-line bg-raised px-2.5 py-1 text-ink hover:bg-surface disabled:opacity-50 cursor-pointer"
          >
            {anchorExportBusy ? __t('r561.audit.alertsExporting') : __t('r561.audit.alertsExport')}
          </button>
        </div>
        {anchorExportError && (
          <p className="text-micro text-danger" role="alert" data-audit-alert-export-error>{anchorExportError}</p>
        )}
        <div className="rounded-md border border-line bg-canvas/50 p-3 text-xs space-y-2" data-audit-retention-panel>
          <div className="flex flex-wrap items-start justify-between gap-2">
            <div className="space-y-1">
              <p className="font-semibold text-ink">{__t('r552.audit.retentionTitle')}</p>
              <p className="font-mono text-muted-ink">
                {__t('r552.audit.count', { 0: String(auditStats?.count ?? 0) })} ·{' '}
                {__t('r552.audit.expired', { 0: String(auditStats?.expiredCount ?? 0) })}
              </p>
              <p className="font-mono text-muted-ink">
                {__t('r552.audit.ttl', { 0: String(Math.round((auditStats?.ttlMs ?? 0) / 3600000)) })}
              </p>
              <p className="font-mono text-muted-ink">
                {__t('r552.audit.oldest', { 0: auditStats?.oldest ? formatTimestamp(auditStats.oldest) : '-' })}
              </p>
              <p className="font-mono text-muted-ink">
                {__t('r552.audit.newest', { 0: auditStats?.newest ? formatTimestamp(auditStats.newest) : '-' })}
              </p>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              {!confirmPrune ? (
                <button
                  type="button"
                  onClick={() => setConfirmPrune(true)}
                  disabled={pruning}
                  className="inline-flex items-center gap-1 rounded border border-danger/60 px-2.5 py-1 text-danger hover:bg-danger/10 disabled:opacity-50 cursor-pointer"
                >
                  <Trash2 className="h-3 w-3" />
                  {__t('r552.audit.clean')}
                </button>
              ) : (
                <>
                  <span className="text-danger">{__t('r552.audit.confirmPrompt')}</span>
                  <button
                    type="button"
                    onClick={() => void pruneAudit()}
                    disabled={pruning}
                    className="rounded bg-danger px-2.5 py-1 text-on-accent disabled:opacity-50 cursor-pointer"
                  >
                    {__t('r552.audit.confirmClean')}
                  </button>
                  <button
                    type="button"
                    onClick={() => setConfirmPrune(false)}
                    disabled={pruning}
                    className="rounded border border-line px-2.5 py-1 text-ink disabled:opacity-50 cursor-pointer"
                  >
                    {__t('r552.gate.cancel')}
                  </button>
                </>
              )}
            </div>
          </div>
        </div>
        <div className="rounded-md border border-line bg-canvas/50 p-3 text-xs space-y-2" data-audit-anchor-panel>
          <div className="flex flex-wrap items-start justify-between gap-2">
            <div className="space-y-1">
              <p className="font-semibold text-ink">{__t('r558.audit.anchorsTitle')}</p>
              <p className="text-muted-ink">{__t('r558.audit.anchorsHint')}</p>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                data-audit-anchor-verify
                disabled={anchorVerifyLoading}
                onClick={() => void verifyAnchorChain()}
                className="rounded border border-line bg-raised px-2.5 py-1 text-ink hover:bg-surface disabled:opacity-50 cursor-pointer"
              >
                {anchorVerifyLoading ? __t('r559.audit.verifying') : __t('r559.audit.verifyButton')}
              </button>
              <button
                type="button"
                data-audit-anchor-manifest-load
                disabled={manifestLoading || anchors.length === 0}
                onClick={() => void loadAnchorManifest()}
                className="rounded border border-line bg-raised px-2.5 py-1 text-ink hover:bg-surface disabled:opacity-50 cursor-pointer"
              >
                {manifestLoading ? __t('r558.audit.manifestLoading') : __t('r558.audit.manifestPreview')}
              </button>
            </div>
          </div>
          {anchorAlertReason !== null && (
            <div
              role="alert"
              data-audit-anchor-alert
              data-anchor-alert-status="mismatch"
              className="rounded border border-danger/60 bg-danger/10 px-2 py-1.5 font-semibold text-danger"
            >
              {__t('r560.audit.mismatchAlert', { 0: anchorAlertReason ?? 'mismatch' })}
            </div>
          )}
          {anchorVerifyError && (
            <p className="text-danger" data-audit-anchor-verify-error>{anchorVerifyError}</p>
          )}
          {anchorVerifyResult && (
            <div
              data-audit-anchor-verify-result
              data-anchor-verify-status={anchorVerifyResult.status}
              className={`rounded border px-2 py-1.5 font-mono ${
                anchorVerifyResult.status === 'ok'
                  ? 'border-ok/60 bg-ok/10 text-ok'
                  : 'border-danger/60 bg-danger/10 text-danger'
              }`}
            >
              <p className="font-semibold">
                {anchorVerifyResult.status === 'ok'
                  ? __t('r559.audit.verifyOk')
                  : __t('r559.audit.verifyMismatch', { 0: anchorVerifyResult.reason ?? 'mismatch' })}
              </p>
              <p className="text-muted-ink">
                {__t('r559.audit.verifyDetail', {
                  0: String(anchorVerifyResult.anchorCount),
                  1: String(anchorVerifyResult.chainCount),
                })}
              </p>
            </div>
          )}
          {anchors.length === 0 ? (
            <p className="text-muted-ink" data-audit-anchor-empty>{__t('r558.audit.anchorsEmpty')}</p>
          ) : (
            <div className="space-y-2" data-audit-anchor-list>
              {anchors.map((entry, index) => {
                const previousCount = index === 0 ? 0 : Number(anchors[index - 1]?.anchor?.count ?? 0)
                const from = previousCount + 1
                const to = Number(entry.anchor?.count ?? 0)
                const prevHash = entry.anchor?.prevAnchorHash ?? null
                return (
                  <div
                    key={`${entry.anchor?.count}-${entry.anchor?.at}-${index}`}
                    data-audit-anchor-item={`${index}`}
                    data-anchor-prev-hash={prevHash ?? 'null'}
                    className="rounded border border-line bg-surface p-2 space-y-1 font-mono"
                  >
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <span className="text-ink">
                        #{index + 1} · count={entry.anchor?.count ?? 0} · keyId={entry.keyId ?? 'none'}
                      </span>
                      <span className="text-muted-ink">{entry.anchor?.at ? formatTimestamp(entry.anchor.at) : '-'}</span>
                    </div>
                    <p className="break-all text-muted-ink">
                      head: {entry.anchor?.head ?? 'none'}
                    </p>
                    <p className="break-all text-muted-ink" data-anchor-prev-hash-line>
                      prevAnchorHash: {prevHash ?? 'null'}
                    </p>
                    <p className="text-muted-ink" data-anchor-coverage>
                      {__t('r558.audit.anchorCovers', { 0: String(from), 1: String(to) })}
                    </p>
                  </div>
                )
              })}
            </div>
          )}
          {manifestError && (
            <p className="text-danger" data-audit-anchor-manifest-error>{manifestError}</p>
          )}
          {manifestPreview && (
            <div className="rounded border border-line bg-surface p-2 space-y-1" data-audit-anchor-manifest-preview>
              <p className="font-semibold text-ink">
                {__t('r558.audit.manifestSummary', {
                  0: String(manifestPreview.manifest?.anchorCount ?? 0),
                  1: String(manifestPreview.manifest?.chain?.count ?? 0),
                })}
              </p>
              <p className="break-all font-mono text-muted-ink" data-anchor-manifest-digest>
                anchorsDigest: {manifestPreview.manifest?.anchorsDigest}
              </p>
              <p className="font-mono text-muted-ink">
                chain: {manifestPreview.manifest?.chain?.valid ? 'valid' : 'invalid'} · head:{' '}
                {manifestPreview.manifest?.chain?.head ?? 'none'} · keyId={manifestPreview.keyId ?? 'none'}
              </p>
              <p
                className={`font-mono ${
                  (manifestPreview.verification ?? manifestPreview.manifest?.verification)?.status === 'ok'
                    ? 'text-ok'
                    : 'text-danger'
                }`}
                data-anchor-manifest-verify-status={
                  (manifestPreview.verification ?? manifestPreview.manifest?.verification)?.status ?? 'unknown'
                }
              >
                {(manifestPreview.verification ?? manifestPreview.manifest?.verification)?.status === 'ok'
                  ? __t('r560.audit.manifestVerifyOk')
                  : __t('r560.audit.manifestVerifyMismatch', {
                      0: (manifestPreview.verification ?? manifestPreview.manifest?.verification)?.reason ?? 'mismatch',
                    })}
              </p>
              <p className="text-muted-ink" data-anchor-manifest-coverage>
                {__t('r558.audit.manifestCovers', {
                  0: String(manifestPreview.manifest?.chain?.count ?? 0),
                })}
              </p>
              <div className="space-y-1">
                {(manifestPreview.manifest?.anchors ?? []).map((entry, index) => {
                  const previousCount = index === 0 ? 0 : Number(manifestPreview.manifest.anchors[index - 1]?.anchor?.count ?? 0)
                  const from = previousCount + 1
                  const to = Number(entry.anchor?.count ?? 0)
                  return (
                    <p
                      key={`manifest-${index}`}
                      className="break-all font-mono text-muted-ink"
                      data-anchor-manifest-item={`${index}`}
                    >
                      #{index + 1} count={to} keyId={entry.keyId ?? 'none'} prev={entry.anchor?.prevAnchorHash ?? 'null'} ·{' '}
                      {__t('r558.audit.anchorCovers', { 0: String(from), 1: String(to) })}
                    </p>
                  )
                })}
              </div>
            </div>
          )}
        </div>
        {audit.length === 0 ? (
          <p className="text-xs text-muted-ink">{anchorAlertsOnly ? __t('r561.audit.alertsEmpty') : __t('r550.audit.empty')}</p>
        ) : (
          <div className="divide-y divide-line border border-line rounded-md">
            {audit.map((entry) => (
              <div key={entry.id} data-config-audit-entry={entry.action} className="p-2.5 text-xs space-y-1 min-w-0">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <p className="font-mono text-ink break-words">
                    [{entry.category}] {entry.action} · {entry.target}
                  </p>
                  <p className="font-mono text-muted-ink shrink-0">{formatTimestamp(entry.at)}</p>
                </div>
                <p className="font-mono text-muted-ink break-words">
                  {__t('r550.audit.actorLabel')}: {entry.actor}
                  {entry.actorRole ? ` (${entry.actorRole})` : ''}
                </p>
                <div className="grid grid-cols-1 md:grid-cols-2 gap-2">
                  <pre className="text-muted-ink bg-canvas border border-line rounded p-2 overflow-auto max-h-32 whitespace-pre-wrap break-words">
                    {__t('r550.audit.beforeLabel')}: {JSON.stringify(entry.before, null, 2)}
                  </pre>
                  <pre className="text-ink bg-canvas border border-line rounded p-2 overflow-auto max-h-32 whitespace-pre-wrap break-words">
                    {__t('r550.audit.afterLabel')}: {JSON.stringify(entry.after, null, 2)}
                  </pre>
                </div>
                {entry.note && <p className="text-muted-ink break-words">{entry.note}</p>}
              </div>
            ))}
          </div>
        )}
      </div>

      {bulkConfirmOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-canvas/80 p-4" role="dialog" aria-modal="true" aria-labelledby="bulk-unapprove-confirm-title">
          <div className="w-full max-w-lg space-y-3 rounded-lg border border-line bg-surface p-4 text-xs shadow-xl" data-bulk-unapprove-confirm>
            <h3 id="bulk-unapprove-confirm-title" className="text-sm font-semibold text-ink">
              {__t('r554.gate.bulkConfirmTitle')}
            </h3>
            <p className="text-muted-ink">{__t('r554.gate.bulkConfirmIntro', { 0: String(selectedApprovedCount) })}</p>
            <ul className="max-h-48 space-y-1 overflow-auto rounded border border-line bg-canvas p-2 font-mono text-ink">
              {Object.entries(selectedApproved).map(([key, item]) => (
                <li key={key} className="break-words">{item.kind}:{item.tool}</li>
              ))}
            </ul>
            <div className="flex justify-end gap-2">
              <button
                type="button"
                disabled={bulkBusy}
                onClick={() => setBulkConfirmOpen(false)}
                className="rounded border border-line px-2.5 py-1 text-ink disabled:opacity-50 cursor-pointer"
              >
                {__t('r552.gate.cancel')}
              </button>
              <button
                type="button"
                data-bulk-unapprove-confirm-button
                disabled={bulkBusy || selectedApprovedCount === 0}
                onClick={() => void confirmBulkUnapprove()}
                className="rounded bg-danger px-2.5 py-1 text-on-accent disabled:opacity-50 cursor-pointer"
              >
                {__t('r554.gate.bulkConfirmButton')}
              </button>
            </div>
          </div>
        </div>
      )}

      {previewOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-canvas/80 p-4" role="dialog" aria-modal="true" aria-labelledby="approve-all-preview-title">
          <div className="max-h-[88vh] w-full max-w-4xl overflow-auto rounded-lg border border-line bg-surface p-4 text-xs shadow-xl" data-approve-all-modal>
            <div className="mb-3 flex flex-wrap items-start justify-between gap-2">
              <div>
                <h3 id="approve-all-preview-title" className="text-sm font-semibold text-ink">
                  {__t('r553.gate.previewTitle')}
                </h3>
                <p className="text-muted-ink">{__t('r553.gate.previewIntro', { 0: String(filteredPending.length), 1: kindFilter })}</p>
              </div>
              <button
                type="button"
                onClick={() => setPreviewOpen(false)}
                disabled={approvingAll}
                className="rounded border border-line px-2.5 py-1 text-ink disabled:opacity-50 cursor-pointer"
              >
                {__t('r552.gate.cancel')}
              </button>
            </div>
            <div className="space-y-3">
              {filteredPending.map((item) => (
                <article key={`preview-${item.subjectKind ?? 'tool'}-${item.tool}`} className="space-y-2 rounded-md border border-line p-3">
                  <p className="break-words font-mono font-semibold text-ink">
                    {item.tool} <span className="font-normal text-warn">({item.subjectKind ?? 'tool'} / {item.kind})</span>
                  </p>
                  <DescriptionDiff previous={item.previousDescription} current={item.description} />
                </article>
              ))}
            </div>
            <label className="mt-4 flex items-center gap-2 rounded border border-line bg-canvas p-2.5 text-ink">
              <input
                type="checkbox"
                data-approve-all-reviewed
                checked={reviewedPreview}
                onChange={(event) => setReviewedPreview(event.target.checked)}
                disabled={approvingAll}
              />
              <span>{__t('r553.gate.reviewed')}</span>
            </label>
            <div className="mt-3 flex flex-wrap items-center justify-end gap-2">
              <button
                type="button"
                onClick={() => setPreviewOpen(false)}
                disabled={approvingAll}
                className="rounded border border-line px-2.5 py-1 text-ink disabled:opacity-50 cursor-pointer"
              >
                {__t('r552.gate.cancel')}
              </button>
              <button
                type="button"
                data-approve-all-confirm
                disabled={!reviewedPreview || approvingAll}
                onClick={() => void approveAll()}
                className="inline-flex items-center gap-1 rounded bg-accent px-2.5 py-1 text-on-accent disabled:opacity-50 cursor-pointer"
              >
                <CheckCircle2 className="h-3 w-3" />
                {__t('r553.gate.confirmApproveAll')}
              </button>
            </div>
          </div>
        </div>
      )}
    </section>
  )
}
