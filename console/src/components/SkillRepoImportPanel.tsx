import { AlertTriangle, CheckCircle2, Download, GitBranch, KeyRound, RefreshCw, ShieldAlert } from 'lucide-react'
import { type FormEvent, useCallback, useEffect, useState } from 'react'

import { apiRequest } from '../lib/api'
import { __t } from '../lib/i18n'
import type { SecretMetaRecord } from '../types'

type AuthScheme = 'bearer' | 'private-token' | 'basic-x-access-token'

interface InstalledSourceItem {
  slug: string
  name: string
  latestVersion: string
  source: string | null
  sourceUrl: string | null
  updatedAt: string | null
  hasRepoSource: boolean
}

interface SkillInstructionWarning {
  severity: 'low' | 'medium' | 'high'
  code: string
  message: string
  snippet?: string
}

interface SkillDiffHunk {
  type: 'add' | 'remove' | 'context'
  line: string
}

interface RepoSkillCandidatePreview {
  name: string
  slug: string
  path: string
  description: string
  instructions?: string
  revision: string | null
  sourceUrl: string | null
  status: 'new' | 'update_available' | 'up_to_date'
  installedVersion: string | null
  installedSha256: string | null
  candidateSha256: string
  diffPreview: {
    addedLines: number
    removedLines: number
    unchangedLines: number
    hunks: SkillDiffHunk[]
    truncated: boolean
  } | null
  scan: {
    safe: boolean
    highestSeverity: 'none' | 'low' | 'medium' | 'high'
    warningCount: number
    highCount: number
    mediumCount: number
    warnings: SkillInstructionWarning[]
  }
  requiresUpdateApproval: boolean
  requiresWarningAck: boolean
}

interface RepoPreviewReport {
  repo?: string
  commit?: string
  totalCandidates: number
  newCount: number
  updatesAvailableCount: number
  upToDateCount: number
  highWarningCount: number
  candidates: RepoSkillCandidatePreview[]
}

interface AuthCheckResult {
  ok: boolean
  cleanUrl?: string
  hostname?: string
  secretName?: string | null
  secretConfigured?: boolean
  authScheme?: AuthScheme
  error?: string
}

interface SkillRepoImportPanelProps {
  refreshSignal: number
  onInstalled: (slug: string, message: string) => void
}

export default function SkillRepoImportPanel({ refreshSignal, onInstalled }: SkillRepoImportPanelProps) {
  const [sources, setSources] = useState<InstalledSourceItem[]>([])
  const [secretNames, setSecretNames] = useState<string[]>([])
  const [loadingSources, setLoadingSources] = useState(true)

  const [repo, setRepo] = useState('')
  const [ref, setRef] = useState('')
  const [path, setPath] = useState('')
  const [secretName, setSecretName] = useState('')
  const [authScheme, setAuthScheme] = useState<AuthScheme>('bearer')

  const [checkingAuth, setCheckingAuth] = useState(false)
  const [authResult, setAuthResult] = useState<AuthCheckResult | null>(null)
  const [previewing, setPreviewing] = useState(false)
  const [report, setReport] = useState<RepoPreviewReport | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [feedback, setFeedback] = useState<string | null>(null)

  const [approveMap, setApproveMap] = useState<Record<string, boolean>>({})
  const [ackMap, setAckMap] = useState<Record<string, boolean>>({})
  const [instructionsMap, setInstructionsMap] = useState<Record<string, string>>({})
  const [diffOpenMap, setDiffOpenMap] = useState<Record<string, boolean>>({})
  const [applyingSlug, setApplyingSlug] = useState<string | null>(null)

  const loadMetadata = useCallback(async () => {
    setLoadingSources(true)
    try {
      const [srcRes, accessRes] = await Promise.all([
        apiRequest<{ ok: boolean; total: number; items: InstalledSourceItem[] }>('/api/skills/installed-sources'),
        apiRequest<{ secrets?: SecretMetaRecord[] }>('/api/access').catch(() => ({ secrets: [] })),
      ])
      setSources(srcRes.items ?? [])
      setSecretNames((accessRes.secrets ?? []).map((s) => s.name))
    } catch (err) {
      setError(err instanceof Error ? err.message : __t('wave17.repo.errorLoad'))
    } finally {
      setLoadingSources(false)
    }
  }, [])

  useEffect(() => {
    void loadMetadata()
  }, [loadMetadata, refreshSignal])

  const runPreview = useCallback(
    async (targetRepo: string, targetRef = ref, targetPath = path) => {
      const cleanRepo = targetRepo.trim()
      if (!cleanRepo) return
      setPreviewing(true)
      setError(null)
      setFeedback(null)
      try {
        const res = await apiRequest<{ ok: boolean } & RepoPreviewReport>('/api/skills/repo-preview/fetch', {
          method: 'POST',
          body: {
            repo: cleanRepo,
            ...(targetRef.trim() ? { ref: targetRef.trim() } : {}),
            ...(targetPath.trim() ? { path: targetPath.trim() } : {}),
            ...(secretName.trim() ? { secretName: secretName.trim(), authScheme } : {}),
            includeInstructions: true,
          },
        })
        setReport(res)
        const nextInstructions: Record<string, string> = {}
        for (const cand of res.candidates ?? []) {
          if (typeof cand.instructions === 'string' && cand.instructions.trim()) {
            nextInstructions[cand.slug] = cand.instructions
          }
        }
        setInstructionsMap(nextInstructions)
        setApproveMap({})
        setAckMap({})
      } catch (err) {
        setError(err instanceof Error ? err.message : __t('wave17.repo.errorPreview'))
      } finally {
        setPreviewing(false)
      }
    },
    [authScheme, path, ref, secretName],
  )

  async function handlePreviewSubmit(e: FormEvent) {
    e.preventDefault()
    await runPreview(repo)
  }

  async function handleCheckAuth() {
    const cleanRepo = repo.trim()
    if (!cleanRepo) return
    setCheckingAuth(true)
    setError(null)
    setAuthResult(null)
    try {
      const res = await apiRequest<AuthCheckResult>('/api/skills/private-repo/check', {
        method: 'POST',
        body: {
          url: cleanRepo,
          ...(secretName.trim() ? { secretName: secretName.trim() } : {}),
          authScheme,
          fetchPreview: false,
        },
      })
      setAuthResult(res)
    } catch (err) {
      setAuthResult({ ok: false, error: err instanceof Error ? err.message : __t('wave17.repo.errorAuth') })
    } finally {
      setCheckingAuth(false)
    }
  }

  async function handleApplyCandidate(cand: RepoSkillCandidatePreview, dryRun: boolean) {
    const bodyText = (instructionsMap[cand.slug] ?? '').trim()
    if (!bodyText) {
      setError(__t('wave17.repo.instructionsRequired'))
      return
    }
    setApplyingSlug(cand.slug)
    setError(null)
    setFeedback(null)
    try {
      const res = await apiRequest<{
        ok: boolean
        dryRun: boolean
        action: string
        savedSlug?: string
        savedVersion?: string
      }>('/api/skills/repo-apply', {
        method: 'POST',
        body: {
          candidate: {
            name: cand.name,
            slug: cand.slug,
            path: cand.path,
            description: cand.description,
            instructions: bodyText,
            revision: cand.revision,
            sourceUrl: cand.sourceUrl,
          },
          dryRun,
          approveUpdate: Boolean(approveMap[cand.slug]),
          acknowledgeWarnings: Boolean(ackMap[cand.slug]),
          source: report?.repo ?? repo.trim(),
        },
      })
      if (res.dryRun) {
        setFeedback(__t('wave17.repo.dryRunOk', { 0: cand.slug, 1: res.action }))
      } else {
        const msg = __t('wave17.repo.applyOk', { 0: res.savedSlug ?? cand.slug, 1: res.savedVersion ?? 'v1' })
        setFeedback(msg)
        onInstalled(res.savedSlug ?? cand.slug, msg)
        await loadMetadata()
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : __t('wave17.repo.errorApply'))
    } finally {
      setApplyingSlug(null)
    }
  }

  const repoSources = sources.filter((item) => item.hasRepoSource)

  return (
    <section className="bg-surface border border-line rounded-lg p-4 space-y-4 min-w-0">
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-line pb-3">
        <div className="min-w-0">
          <div className="flex items-center gap-2">
            <GitBranch className="w-4 h-4 text-accent shrink-0" />
            <h2 className="text-sm font-semibold text-ink">{__t('wave17.repo.title')}</h2>
          </div>
          <p className="text-xs text-muted-ink mt-0.5">{__t('wave17.repo.subtitle')}</p>
        </div>
        <button
          type="button"
          onClick={() => void loadMetadata()}
          disabled={loadingSources}
          className="inline-flex items-center gap-1.5 px-2.5 py-1.5 text-xs rounded-md border border-line bg-raised text-ink hover:bg-surface cursor-pointer disabled:opacity-50"
        >
          <RefreshCw className={`w-3.5 h-3.5 ${loadingSources ? 'animate-spin' : ''}`} />
          <span>{__t('wave17.repo.refresh')}</span>
        </button>
      </div>

      {error && (
        <div className="rounded-md border border-danger/50 bg-danger/10 p-3 text-xs text-ink break-words">
          {error}
        </div>
      )}
      {feedback && (
        <div className="rounded-md border border-ok/50 bg-ok/10 p-3 text-xs text-ink break-words">
          {feedback}
        </div>
      )}

      {/* Installed repository sources */}
      <div className="space-y-2">
        <h3 className="text-xs font-semibold text-ink">{__t('wave17.repo.installedTitle')}</h3>
        {repoSources.length === 0 ? (
          <p className="text-xs text-muted-ink">{__t('wave17.repo.installedEmpty')}</p>
        ) : (
          <div className="divide-y divide-line border border-line rounded-md">
            {repoSources.map((src) => {
              const baseUrl = (src.sourceUrl ?? src.source ?? '').split('#')[0] ?? ''
              return (
                <div
                  key={src.slug}
                  className="p-2.5 flex flex-wrap items-center justify-between gap-2 text-xs min-w-0"
                >
                  <div className="min-w-0 flex-1">
                    <p className="font-mono font-medium text-ink break-words">
                      {src.slug} <span className="text-muted-ink">({src.latestVersion})</span>
                    </p>
                    <p className="font-mono text-muted-ink break-all">{baseUrl}</p>
                  </div>
                  <button
                    type="button"
                    onClick={() => {
                      setRepo(baseUrl)
                      void runPreview(baseUrl, '', '')
                    }}
                    className="inline-flex items-center gap-1 px-2.5 py-1 rounded border border-line bg-raised text-ink hover:bg-surface whitespace-nowrap shrink-0 cursor-pointer"
                  >
                    <RefreshCw className="w-3 h-3" />
                    <span>{__t('wave17.repo.checkUpdates')}</span>
                  </button>
                </div>
              )
            })}
          </div>
        )}
      </div>

      {/* Preview & vault auth form */}
      <form onSubmit={handlePreviewSubmit} className="space-y-3 border-t border-line pt-3">
        <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
          <label className="block space-y-1 min-w-0">
            <span className="text-xs font-medium text-ink">{__t('wave17.repo.urlLabel')}</span>
            <input
              type="text"
              value={repo}
              onChange={(e) => setRepo(e.target.value)}
              placeholder={__t('wave17.repo.urlPlaceholder')}
              className="w-full rounded-md border border-line bg-canvas px-3 py-1.5 text-xs font-mono text-ink"
            />
          </label>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
            <label className="block space-y-1 min-w-0">
              <span className="text-xs font-medium text-ink">{__t('wave17.repo.refLabel')}</span>
              <input
                type="text"
                value={ref}
                onChange={(e) => setRef(e.target.value)}
                placeholder="main"
                className="w-full rounded-md border border-line bg-canvas px-3 py-1.5 text-xs font-mono text-ink"
              />
            </label>
            <label className="block space-y-1 min-w-0">
              <span className="text-xs font-medium text-ink">{__t('wave17.repo.pathLabel')}</span>
              <input
                type="text"
                value={path}
                onChange={(e) => setPath(e.target.value)}
                placeholder="skills"
                className="w-full rounded-md border border-line bg-canvas px-3 py-1.5 text-xs font-mono text-ink"
              />
            </label>
          </div>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
          <label className="block space-y-1 min-w-0">
            <span className="text-xs font-medium text-ink flex items-center gap-1">
              <KeyRound className="w-3.5 h-3.5 text-muted-ink shrink-0" />
              <span>{__t('wave17.repo.secretLabel')}</span>
            </span>
            <select
              value={secretName}
              onChange={(e) => setSecretName(e.target.value)}
              className="w-full rounded-md border border-line bg-canvas px-3 py-1.5 text-xs font-mono text-ink"
            >
              <option value="">{__t('wave17.repo.secretNone')}</option>
              {secretNames.map((name) => (
                <option key={name} value={name}>
                  {name}
                </option>
              ))}
            </select>
          </label>
          <label className="block space-y-1 min-w-0">
            <span className="text-xs font-medium text-ink">{__t('wave17.repo.schemeLabel')}</span>
            <select
              value={authScheme}
              onChange={(e) => setAuthScheme(e.target.value as AuthScheme)}
              className="w-full rounded-md border border-line bg-canvas px-3 py-1.5 text-xs font-mono text-ink"
            >
              <option value="bearer">{__t('wave17.repo.schemeBearer')}</option>
              <option value="private-token">{__t('wave17.repo.schemePrivateToken')}</option>
              <option value="basic-x-access-token">{__t('wave17.repo.schemeBasic')}</option>
            </select>
          </label>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            disabled={checkingAuth || !repo.trim()}
            onClick={() => void handleCheckAuth()}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs rounded-md border border-line bg-raised text-ink hover:bg-surface disabled:opacity-50 cursor-pointer"
          >
            <KeyRound className="w-3.5 h-3.5" />
            <span>{checkingAuth ? __t('wave17.repo.checking') : __t('wave17.repo.checkAuth')}</span>
          </button>
          <button
            type="submit"
            disabled={previewing || !repo.trim()}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-md bg-accent text-on-accent disabled:opacity-50 cursor-pointer"
          >
            <Download className="w-3.5 h-3.5" />
            <span>{previewing ? __t('wave17.repo.previewing') : __t('wave17.repo.previewBtn')}</span>
          </button>
        </div>
      </form>

      {authResult && (
        <div
          className={`rounded-md border p-2.5 text-xs flex flex-wrap items-center gap-2 ${
            authResult.ok ? 'border-ok/50 bg-ok/10 text-ink' : 'border-danger/50 bg-danger/10 text-ink'
          }`}
        >
          {authResult.ok ? (
            <>
              <CheckCircle2 className="w-4 h-4 text-ok shrink-0" />
              <span className="font-mono break-all">
                {__t('wave17.repo.authOk', {
                  0: authResult.hostname ?? '',
                  1: authResult.secretConfigured ? __t('wave17.repo.vaultPresent') : __t('wave17.repo.vaultAbsent'),
                })}
              </span>
            </>
          ) : (
            <>
              <AlertTriangle className="w-4 h-4 text-danger shrink-0" />
              <span className="break-words">{authResult.error}</span>
            </>
          )}
        </div>
      )}

      {/* Preview candidates */}
      {report && (
        <div className="space-y-3 border-t border-line pt-3">
          <div className="flex flex-wrap items-center justify-between gap-2 text-xs font-mono tabular-nums">
            <span className="text-ink font-semibold break-all">
              {report.repo ?? repo}
              {report.commit ? ` @ ${report.commit.slice(0, 10)}` : ''}
            </span>
            <span className="text-muted-ink">
              {__t('wave17.repo.summary', {
                0: report.newCount,
                1: report.updatesAvailableCount,
                2: report.upToDateCount,
                3: report.highWarningCount,
              })}
            </span>
          </div>

          <div className="space-y-3">
            {report.candidates.map((cand) => {
              const needsUpdateAck = cand.requiresUpdateApproval
              const needsWarnAck = cand.requiresWarningAck
              const canInstall =
                Boolean((instructionsMap[cand.slug] ?? '').trim()) &&
                (!needsUpdateAck || Boolean(approveMap[cand.slug])) &&
                (!needsWarnAck || Boolean(ackMap[cand.slug]))
              const statusTone =
                cand.status === 'new'
                  ? 'border-ok/50 bg-ok/15'
                  : cand.status === 'update_available'
                    ? 'border-warn/50 bg-warn/15'
                    : 'border-line bg-raised'
              const statusText =
                cand.status === 'new'
                  ? __t('wave17.repo.statusNew')
                  : cand.status === 'update_available'
                    ? __t('wave17.repo.statusUpdate')
                    : __t('wave17.repo.statusUpToDate')
              return (
                <div key={cand.slug} className="border border-line rounded-md p-3 space-y-2.5 bg-canvas/50 min-w-0">
                  <div className="flex flex-wrap items-start justify-between gap-2">
                    <div className="min-w-0">
                      <p className="text-xs font-semibold text-ink font-mono break-words">{cand.name}</p>
                      <p className="text-xs text-muted-ink font-mono break-all">
                        {cand.slug} · {cand.path || '.'} · {cand.candidateSha256.slice(0, 10)}
                        {cand.installedSha256 ? ` ← ${cand.installedSha256.slice(0, 10)}` : ''}
                      </p>
                    </div>
                    <span className={`px-2 py-0.5 rounded border text-xs font-mono text-ink shrink-0 ${statusTone}`}>
                      {statusText}
                    </span>
                  </div>

                  {cand.scan.warningCount > 0 && (
                    <div className="rounded-md border border-danger/50 bg-danger/10 p-2.5 space-y-1">
                      <div className="flex items-center gap-1.5 text-xs font-semibold text-ink">
                        <ShieldAlert className="w-3.5 h-3.5 text-danger shrink-0" />
                        <span>{__t('wave17.repo.warningsTitle', { 0: cand.scan.warningCount })}</span>
                      </div>
                      {cand.scan.warnings.map((w, idx) => (
                        <p key={`${w.code}-${idx}`} className="text-xs font-mono text-ink break-words">
                          [{w.severity}] {w.code}: {w.message}
                        </p>
                      ))}
                    </div>
                  )}

                  {cand.diffPreview && (
                    <div className="space-y-1.5">
                      <button
                        type="button"
                        onClick={() => setDiffOpenMap((prev) => ({ ...prev, [cand.slug]: !prev[cand.slug] }))}
                        className="text-xs font-mono text-accent hover:underline cursor-pointer"
                      >
                        {__t('wave17.repo.diffToggle', {
                          0: cand.diffPreview.addedLines,
                          1: cand.diffPreview.removedLines,
                        })}
                      </button>
                      {diffOpenMap[cand.slug] && (
                        <pre className="rounded border border-line bg-surface p-2 text-xs font-mono overflow-x-auto max-h-48">
                          {cand.diffPreview.hunks.map((h, i) => (
                            <span
                              key={i}
                              className={`block ${
                                h.type === 'add' ? 'text-ok' : h.type === 'remove' ? 'text-danger' : 'text-muted-ink'
                              }`}
                            >
                              {h.type === 'add' ? '+ ' : h.type === 'remove' ? '- ' : '  '}
                              {h.line}
                            </span>
                          ))}
                        </pre>
                      )}
                    </div>
                  )}

                  {cand.status !== 'up_to_date' && (
                    <div className="space-y-2 border-t border-line pt-2">
                      <label className="block space-y-1">
                        <span className="text-xs text-muted-ink">{__t('wave17.repo.pasteInstructions')}</span>
                        <textarea
                          rows={2}
                          value={instructionsMap[cand.slug] ?? ''}
                          onChange={(e) =>
                            setInstructionsMap((prev) => ({ ...prev, [cand.slug]: e.target.value }))
                          }
                          placeholder="SKILL.md"
                          className="w-full rounded border border-line bg-canvas px-2.5 py-1.5 text-xs font-mono text-ink"
                        />
                      </label>

                      <div className="flex flex-wrap items-center gap-4 text-xs text-ink">
                        {needsUpdateAck && (
                          <label className="inline-flex items-center gap-1.5 cursor-pointer">
                            <input
                              type="checkbox"
                              checked={Boolean(approveMap[cand.slug])}
                              onChange={(e) =>
                                setApproveMap((prev) => ({ ...prev, [cand.slug]: e.target.checked }))
                              }
                            />
                            <span>{__t('wave17.repo.approveUpdate')}</span>
                          </label>
                        )}
                        {needsWarnAck && (
                          <label className="inline-flex items-center gap-1.5 cursor-pointer">
                            <input
                              type="checkbox"
                              checked={Boolean(ackMap[cand.slug])}
                              onChange={(e) =>
                                setAckMap((prev) => ({ ...prev, [cand.slug]: e.target.checked }))
                              }
                            />
                            <span>{__t('wave17.repo.ackWarnings')}</span>
                          </label>
                        )}
                      </div>

                      <div className="flex flex-wrap items-center gap-2">
                        <button
                          type="button"
                          disabled={applyingSlug === cand.slug || !(instructionsMap[cand.slug] ?? '').trim()}
                          onClick={() => void handleApplyCandidate(cand, true)}
                          className="px-2.5 py-1 text-xs rounded border border-line bg-raised text-ink hover:bg-surface disabled:opacity-50 cursor-pointer"
                        >
                          {__t('wave17.repo.dryRunBtn')}
                        </button>
                        <button
                          type="button"
                          disabled={applyingSlug === cand.slug || !canInstall}
                          onClick={() => void handleApplyCandidate(cand, false)}
                          className="px-2.5 py-1 text-xs font-medium rounded bg-accent text-on-accent disabled:opacity-50 cursor-pointer"
                        >
                          {__t('wave17.repo.installBtn')}
                        </button>
                      </div>
                    </div>
                  )}
                </div>
              )
            })}
          </div>
        </div>
      )}
    </section>
  )
}
