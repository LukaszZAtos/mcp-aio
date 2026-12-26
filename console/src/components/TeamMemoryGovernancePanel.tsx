import { Check, Eye, RefreshCw, Shield, X } from 'lucide-react'
import { useCallback, useEffect, useState } from 'react'

import { apiRequest } from '../lib/api'
import { __t } from '../lib/i18n'

type TeamMemoryRole = 'viewer' | 'contributor' | 'maintainer' | 'admin'

interface TeamMemoryRule {
  prefix: string
  visibility: 'public' | 'team' | 'restricted'
  readableRoles: TeamMemoryRole[]
  writableRoles: TeamMemoryRole[]
  requireReviewForRoles: TeamMemoryRole[]
  reviewerRoles: TeamMemoryRole[]
  allowSelfApproval: boolean
}

interface TeamMemoryProposal {
  id: string
  key: string
  value: string
  author: string
  authorRole: TeamMemoryRole
  reason: string
  status: 'pending' | 'approved' | 'rejected' | 'auto_approved'
  beforeSha256: string | null
  afterSha256: string
  createdAt: string
  decidedBy: string | null
  decisionComment: string | null
}

interface GovernanceSnapshot {
  ok: boolean
  rules: TeamMemoryRule[]
  counts: {
    total: number
    pending: number
    approved: number
    rejected: number
    autoApproved: number
  }
  proposals: TeamMemoryProposal[]
}

interface VisiblePreviewResponse {
  ok: boolean
  role: TeamMemoryRole
  total: number
  items: Array<{ key: string }>
}

const ROLES: readonly TeamMemoryRole[] = ['viewer', 'contributor', 'maintainer', 'admin']

export default function TeamMemoryGovernancePanel() {
  const [data, setData] = useState<GovernanceSnapshot | null>(null)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)
  const [feedback, setFeedback] = useState<string | null>(null)

  const [previewRole, setPreviewRole] = useState<TeamMemoryRole>('viewer')
  const [visiblePreview, setVisiblePreview] = useState<VisiblePreviewResponse | null>(null)
  const [commentMap, setCommentMap] = useState<Record<string, string>>({})
  const [busyId, setBusyId] = useState<string | null>(null)

  const loadSnapshot = useCallback(async () => {
    setLoading(true)
    try {
      const res = await apiRequest<GovernanceSnapshot>('/api/memory/governance')
      setData(res)
      setError(null)
    } catch (err) {
      setError(err instanceof Error ? err.message : __t('wave19.memgov.errorLoad'))
    } finally {
      setLoading(false)
    }
  }, [])

  const loadVisible = useCallback(async (role: TeamMemoryRole) => {
    try {
      const res = await apiRequest<VisiblePreviewResponse>(`/api/memory/governance/visible?role=${encodeURIComponent(role)}`)
      setVisiblePreview(res)
    } catch {
      setVisiblePreview(null)
    }
  }, [])

  useEffect(() => {
    void loadSnapshot()
  }, [loadSnapshot])

  useEffect(() => {
    void loadVisible(previewRole)
  }, [loadVisible, previewRole])

  async function handleReview(proposalId: string, decision: 'approve' | 'reject') {
    setBusyId(proposalId)
    setError(null)
    setFeedback(null)
    try {
      await apiRequest(`/api/memory/governance/proposals/${encodeURIComponent(proposalId)}/review`, {
        method: 'POST',
        body: { decision, comment: (commentMap[proposalId] ?? '').trim() || undefined },
      })
      setFeedback(
        decision === 'approve'
          ? __t('wave19.memgov.approvedMsg', { 0: proposalId })
          : __t('wave19.memgov.rejectedMsg', { 0: proposalId }),
      )
      await Promise.all([loadSnapshot(), loadVisible(previewRole)])
    } catch (err) {
      setError(err instanceof Error ? err.message : __t('wave19.memgov.errorReview'))
    } finally {
      setBusyId(null)
    }
  }

  const pendingProposals = (data?.proposals ?? []).filter((p) => p.status === 'pending')

  return (
    <section className="bg-surface border border-line rounded-lg p-5 space-y-4 min-w-0">
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-line pb-3">
        <div className="min-w-0">
          <div className="flex items-center gap-2">
            <Shield className="w-4 h-4 text-accent shrink-0" />
            <h2 className="text-sm font-semibold text-ink">{__t('wave19.memgov.title')}</h2>
          </div>
          <p className="text-xs text-muted-ink mt-0.5">{__t('wave19.memgov.subtitle')}</p>
        </div>
        <button
          type="button"
          onClick={() => void Promise.all([loadSnapshot(), loadVisible(previewRole)])}
          disabled={loading}
          className="inline-flex items-center gap-1.5 px-2.5 py-1.5 text-xs rounded-md border border-line bg-raised text-ink hover:bg-surface disabled:opacity-50 cursor-pointer"
        >
          <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
          <span>{__t('wave19.memgov.refresh')}</span>
        </button>
      </div>

      {error && <div className="rounded-md border border-danger/50 bg-danger/10 p-2.5 text-xs text-ink break-words">{error}</div>}
      {feedback && <div className="rounded-md border border-ok/50 bg-ok/10 p-2.5 text-xs text-ink break-words">{feedback}</div>}

      {/* Rules table */}
      <div className="overflow-x-auto border border-line rounded-md">
        <table className="w-full text-left text-xs border-collapse">
          <thead className="bg-raised/60 text-muted-ink font-mono">
            <tr>
              <th className="px-3 py-2">{__t('wave19.memgov.colPrefix')}</th>
              <th className="px-3 py-2">{__t('wave19.memgov.colVisibility')}</th>
              <th className="px-3 py-2">{__t('wave19.memgov.colRead')}</th>
              <th className="px-3 py-2">{__t('wave19.memgov.colWrite')}</th>
              <th className="px-3 py-2">{__t('wave19.memgov.colReview')}</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-line font-mono text-ink">
            {(data?.rules ?? []).map((r) => (
              <tr key={r.prefix}>
                <td className="px-3 py-2 font-semibold">{r.prefix}</td>
                <td className="px-3 py-2">{r.visibility}</td>
                <td className="px-3 py-2">{r.readableRoles.join(', ')}</td>
                <td className="px-3 py-2">{r.writableRoles.join(', ')}</td>
                <td className="px-3 py-2">{r.requireReviewForRoles.join(', ') || '—'}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      {/* Role visibility preview */}
      <div className="rounded-md border border-line bg-canvas/40 p-3.5 space-y-2.5">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-1.5 text-xs font-semibold text-ink">
            <Eye className="w-3.5 h-3.5 text-muted-ink shrink-0" />
            <span>{__t('wave19.memgov.previewTitle')}</span>
          </div>
          <select
            value={previewRole}
            onChange={(e) => setPreviewRole(e.target.value as TeamMemoryRole)}
            aria-label={__t('wave19.memgov.roleLabel')}
            className="rounded border border-line bg-canvas px-2.5 py-1 text-xs font-mono text-ink"
          >
            {ROLES.map((role) => (
              <option key={role} value={role}>
                {role}
              </option>
            ))}
          </select>
        </div>
        <p className="text-xs font-mono text-muted-ink tabular-nums">
          {__t('wave19.memgov.visibleCount', { 0: visiblePreview?.total ?? 0, 1: visiblePreview?.role ?? previewRole })}
        </p>
        {visiblePreview && visiblePreview.items.length > 0 && (
          <p className="text-xs font-mono text-ink break-words">
            {visiblePreview.items
              .slice(0, 12)
              .map((item) => item.key)
              .join(', ')}
          </p>
        )}
      </div>

      {/* Pending proposals */}
      <div className="space-y-2 border-t border-line pt-3">
        <h3 className="text-xs font-semibold text-ink">
          {__t('wave19.memgov.proposalsTitle', { 0: pendingProposals.length })}
        </h3>
        {pendingProposals.length === 0 ? (
          <p className="text-xs text-muted-ink">{__t('wave19.memgov.proposalsEmpty')}</p>
        ) : (
          <div className="space-y-2.5">
            {pendingProposals.map((p) => (
              <div key={p.id} className="rounded-md border border-warn/50 bg-canvas/50 p-3 space-y-2 text-xs min-w-0">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="font-mono font-semibold text-ink break-all">{p.key}</span>
                  <span className="font-mono text-muted-ink">
                    {p.author} ({p.authorRole}) · {p.id}
                  </span>
                </div>
                {p.reason && <p className="text-ink break-words">{p.reason}</p>}
                <pre className="rounded border border-line bg-surface p-2 text-xs font-mono overflow-x-auto max-h-36">
                  {p.value}
                </pre>
                <div className="flex flex-wrap items-center gap-2">
                  <input
                    type="text"
                    value={commentMap[p.id] ?? ''}
                    onChange={(e) => setCommentMap((prev) => ({ ...prev, [p.id]: e.target.value }))}
                    placeholder={__t('wave19.memgov.commentPlaceholder')}
                    className="flex-1 min-w-[160px] rounded border border-line bg-canvas px-2.5 py-1 text-xs text-ink"
                  />
                  <button
                    type="button"
                    disabled={busyId === p.id}
                    onClick={() => void handleReview(p.id, 'approve')}
                    className="inline-flex items-center gap-1 px-2.5 py-1 rounded bg-ok/90 text-on-accent font-medium disabled:opacity-50 cursor-pointer shrink-0"
                  >
                    <Check className="w-3.5 h-3.5" />
                    <span>{__t('wave19.memgov.approveBtn')}</span>
                  </button>
                  <button
                    type="button"
                    disabled={busyId === p.id}
                    onClick={() => void handleReview(p.id, 'reject')}
                    className="inline-flex items-center gap-1 px-2.5 py-1 rounded border border-danger/50 bg-danger/15 text-ink font-medium disabled:opacity-50 cursor-pointer shrink-0"
                  >
                    <X className="w-3.5 h-3.5" />
                    <span>{__t('wave19.memgov.rejectBtn')}</span>
                  </button>
                </div>
              </div>
            ))}
          </div>
        )}
      </div>
    </section>
  )
}
