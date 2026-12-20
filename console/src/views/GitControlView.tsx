import { __t } from '../lib/i18n'
import { ListState, safeErrorMessage } from '../components/ListState'
import { GitBranch, GitCommitHorizontal, Plus, RefreshCw } from 'lucide-react'
import { useCallback, useEffect, useState } from 'react'

import { apiRequest, formatTimestamp } from '../lib/api'
import type { GitBranchEntry, GitCommitEntry, GitStatusView } from '../types'

interface GitControlViewProps {
  refreshSignal: number
}

interface GitStatusResponse {
  status: GitStatusView
  branches: GitBranchEntry[]
  currentBranch: string | null
  commits: GitCommitEntry[]
}

export function GitControlView({ refreshSignal }: GitControlViewProps) {
  const [data, setData] = useState<GitStatusResponse | null>(null)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)
  const [feedback, setFeedback] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)

  const [diffStaged, setDiffStaged] = useState(false)
  const [diffPath, setDiffPath] = useState<string | null>(null)
  const [diffText, setDiffText] = useState('')
  const [diffLoading, setDiffLoading] = useState(false)

  const [newBranchName, setNewBranchName] = useState('')
  const [commitMessage, setCommitMessage] = useState('')
  const [stageAll, setStageAll] = useState(true)

  const loadGit = useCallback(async () => {
    try {
      const res = await apiRequest<GitStatusResponse>('/api/git/status')
      setData(res)
      setError(null)
    } catch (err) {
      setError(err instanceof Error ? err.message : __t('nie-udalo-sie-pobrac-statusu-02zqy6'))
    } finally {
      setLoading(false)
    }
  }, [])

  const loadDiff = useCallback(async (pathArg: string | null, staged: boolean) => {
    setDiffLoading(true)
    try {
      const params = new URLSearchParams()
      if (pathArg) params.set('path', pathArg)
      if (staged) params.set('staged', 'true')
      const res = await apiRequest<{ diff: string }>(`/api/git/diff?${params.toString()}`)
      setDiffText(res.diff)
    } catch (err) {
      setError(err instanceof Error ? err.message : __t('nie-udalo-sie-pobrac-roznic-esba79'))
    } finally {
      setDiffLoading(false)
    }
  }, [])

  useEffect(() => {
    void loadGit()
  }, [loadGit, refreshSignal])

  useEffect(() => {
    if (data?.status.isRepo) {
      void loadDiff(diffPath, diffStaged)
    }
  }, [data?.status.isRepo, diffPath, diffStaged, loadDiff])

  async function handleInitRepo() {
    setBusy(true)
    setError(null)
    setFeedback(null)
    try {
      const res = await apiRequest<{ branch: string }>('/api/git/init', { method: 'POST', body: { defaultBranch: 'main' } })
      await loadGit()
      setFeedback(__t('zainicjalizowano-repozytorium-git-na-galezi-bds6vx', { 0: res.branch }))
    } catch (err) {
      setError(err instanceof Error ? err.message : __t('nie-udalo-sie-zainicjalizowac-repozytorium-gpwa6o'))
    } finally {
      setBusy(false)
    }
  }

  async function handleBranchAction(action: 'create' | 'checkout', name: string) {
    if (!name.trim()) return
    setBusy(true)
    setError(null)
    setFeedback(null)
    try {
      await apiRequest('/api/git/branch', { method: 'POST', body: { action, name: name.trim() } })
      setNewBranchName('')
      await loadGit()
      setFeedback(action === 'create' ? __t('utworzono-i-przelaczono-na-galaz-nrhm6w', { 0: name.trim() }) : __t('przelaczono-na-galaz-0-vzkfis', { 0: name.trim() }))
    } catch (err) {
      setError(err instanceof Error ? err.message : __t('operacja-na-galezi-nie-powiodla-fs741p'))
    } finally {
      setBusy(false)
    }
  }

  async function handleCommit(e: React.FormEvent) {
    e.preventDefault()
    if (!commitMessage.trim()) return
    setBusy(true)
    setError(null)
    setFeedback(null)
    try {
      const res = await apiRequest<{ shortHash: string; branch: string | null }>('/api/git/commit', {
        method: 'POST',
        body: { message: commitMessage.trim(), stageAll },
      })
      setCommitMessage('')
      await loadGit()
      setFeedback(__t('utworzono-commit-0-na-galezi-79pzsf', { 0: res.shortHash, 1: res.branch ?? 'HEAD' }))
    } catch (err) {
      setError(err instanceof Error ? err.message : __t('nie-udalo-sie-utworzyc-commita-b1uc3c'))
    } finally {
      setBusy(false)
    }
  }

  const status = data?.status

  return (
    <div className="space-y-6">
      <div className="bg-surface border border-line rounded-lg px-5 py-4 flex flex-wrap items-center justify-between gap-4">
        <div>
          <h2 className="text-sm font-semibold">{__t('git-i-kontrola-wersji-repozytorium-0phx2d')}</h2>
          {status?.isRepo ? (
            <p className="text-xs font-mono tabular-nums text-muted-ink mt-0.5">
              {__t('galaz-hgvufw')}{' '}{status.branch ?? __t('r130.detached')} · {__t('r130.gitHeaderStaged')} {status.staged.length} {__t('zmienione-7nq2cy')}{' '}{status.unstaged.length} {__t('nowe-24myxp')}{' '}{status.untracked.length} {__t('stan-2um64k')}{' '}
              <span className={status.clean ? 'text-ok' : 'text-warn'}>
                {status.clean ? __t('czysty-ht74bj') : __t('niezatwierdzone-zmiany-j7cdvl')}
              </span>
            </p>
          ) : (
            <p className="text-xs text-muted-ink mt-0.5">
              {__t('katalog-roboczy-nie-jest-jeszcze-9krwed')}</p>
          )}
        </div>
        <div className="flex items-center gap-2">
          {!loading && !status?.isRepo && (
            <button
              type="button"
              disabled={busy}
              onClick={() => void handleInitRepo()}
              className="px-3.5 py-1.5 text-xs font-medium rounded-md bg-accent hover:bg-accent text-on-accent cursor-pointer"
            >
              {__t('inicjalizuj-git-main-0a4m9v')}</button>
          )}
          <button
            type="button"
            onClick={() => void loadGit()}
            className="p-2 rounded-md border border-line hover:bg-raised cursor-pointer"
            aria-label={__t('odswiez-status-git-bxce9s')}
          >
            <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
          </button>
        </div>
      </div>

      {error && (
        <ListState
          kind="error"
          message={safeErrorMessage(error, __t('r352.error.none'))}
          onAction={() => void loadGit()}
        />
      )}
      {feedback && (
        <div className="p-3.5 rounded-lg bg-ok-soft border border-ok-soft text-xs text-ink">
          {feedback}
        </div>
      )}

      {loading ? (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
          <div className="lg:col-span-5 h-64 rounded-lg bg-raised animate-pulse" />
          <div className="lg:col-span-7 h-64 rounded-lg bg-raised animate-pulse" />
        </div>
      ) : !status?.isRepo ? (
        <section className="bg-surface border border-line rounded-lg p-8 text-center space-y-3">
          <GitBranch className="w-6 h-6 mx-auto text-muted-ink" />
          <p className="text-sm font-medium">{__t('brak-repozytorium-git-w-przestrzeni-1b5ccf')}</p>
          <p className="text-xs text-muted-ink max-w-md mx-auto">
            {__t('zainicjalizuj-repozytorium-aby-agenci-mogli-wo4plz')}{' '}<code className="font-mono">git_status</code>,{' '}
            <code className="font-mono">git_diff</code>, <code className="font-mono">git_branch</code> {__t('oraz-u2s4pr')}{' '}
            <code className="font-mono">git_commit</code> {__t('pod-nadzorem-bramki-zgod-pkx788')}{' '}</p>
        </section>
      ) : (
        <>
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
            {/* Left: Changed Files + Commit Form + Branches */}
            <div className="lg:col-span-5 space-y-6">
              <section className="bg-surface border border-line rounded-lg overflow-hidden">
                <div className="px-5 py-3.5 border-b border-line flex items-center justify-between">
                  <h3 className="text-sm font-semibold">{__t('zmiany-robocze-mg6yan')}</h3>
                  <button
                    type="button"
                    onClick={() => setDiffPath(null)}
                    className="text-xs text-accent hover:underline cursor-pointer"
                  >
                    {__t('pelny-diff-lp5mdg')}</button>
                </div>
                {status.clean ? (
                  <p className="p-5 text-xs text-muted-ink">{__t('brak-zmodyfikowanych-plikow-w-katalogu-8sbmyh')}</p>
                ) : (
                  <div className="divide-y divide-line max-h-60 overflow-y-auto text-xs">
                    {status.staged.map((f) => (
                      <button
                        key={`s-${f.path}`}
                        type="button"
                        onClick={() => {
                          setDiffPath(f.path)
                          setDiffStaged(true)
                        }}
                        className="w-full px-5 py-2 text-left flex items-center justify-between hover:bg-raised cursor-pointer"
                      >
                        <span className="font-mono truncate">{f.path}</span>
                        <span className="font-mono text-ok shrink-0">{__t('r130.gitStaged')} ({f.indexStatus})</span>
                      </button>
                    ))}
                    {status.unstaged.map((f) => (
                      <button
                        key={`u-${f.path}`}
                        type="button"
                        onClick={() => {
                          setDiffPath(f.path)
                          setDiffStaged(false)
                        }}
                        className="w-full px-5 py-2 text-left flex items-center justify-between hover:bg-raised cursor-pointer"
                      >
                        <span className="font-mono truncate">{f.path}</span>
                        <span className="font-mono text-warn shrink-0">{__t('r130.gitModified')} ({f.worktreeStatus})</span>
                      </button>
                    ))}
                    {status.untracked.map((path) => (
                      <div key={`n-${path}`} className="px-5 py-2 flex items-center justify-between text-muted-ink">
                        <span className="font-mono truncate">{path}</span>
                        <span className="font-mono shrink-0">{__t('r130.gitUntracked')}</span>
                      </div>
                    ))}
                  </div>
                )}

                <form onSubmit={(e) => void handleCommit(e)} className="p-5 border-t border-line space-y-3">
                  <label htmlFor="git-commit-msg" className="block text-xs font-medium text-ink">
                    {__t('zatwierdz-zmiany-commit-etzykn')}</label>
                  <input aria-label={__t('odswiez-status-git-bxce9s')}
                    id="git-commit-msg"
                    required
                    value={commitMessage}
                    onChange={(e) => setCommitMessage(e.target.value)}
                    placeholder={__t('np-feat-dodanie-integracji-narzedzi-1nzyoa')}
                    className="w-full px-3 py-1.5 text-xs rounded-md bg-raised border border-line"
                  />
                  <div className="flex items-center justify-between gap-2">
                    <label className="inline-flex items-center gap-1.5 text-xs text-muted-ink cursor-pointer">
                      <input type="checkbox" checked={stageAll} onChange={(e) => setStageAll(e.target.checked)} />
                      <span>{__t('dodaj-wszystkie-zmiany-git-add-fujsp0')}</span>
                    </label>
                    <button
                      type="submit"
                      disabled={busy || !commitMessage.trim()}
                      className="inline-flex items-center gap-1.5 px-3.5 py-1.5 text-xs font-medium rounded-md bg-accent hover:bg-accent text-on-accent disabled:grayscale disabled:cursor-not-allowed cursor-pointer"
                    >
                      <GitCommitHorizontal className="w-3.5 h-3.5" />
                      <span>{__t('commit-xoexp8')}</span>
                    </button>
                  </div>
                </form>
              </section>

              {/* Branch Management */}
              <section className="bg-surface border border-line rounded-lg p-5 space-y-3">
                <h3 className="text-sm font-semibold">{__t('galezie-lokalne-lrehne')}{data?.branches.length ?? 0})</h3>
                <div className="space-y-1.5 max-h-44 overflow-y-auto">
                  {(data?.branches ?? []).map((br) => (
                    <div key={br.name} className="flex items-center justify-between gap-2 text-xs py-1">
                      <div className="min-w-0">
                        <span className={`font-mono ${br.current ? 'font-semibold text-accent' : ''}`}>
                          {br.name}
                        </span>
                        <span className="text-muted-ink font-mono ml-2">{br.commit}</span>
                      </div>
                      {!br.current && (
                        <button
                          type="button"
                          disabled={busy}
                          onClick={() => void handleBranchAction('checkout', br.name)}
                          className="px-2.5 py-1 text-xs rounded border border-line hover:bg-raised cursor-pointer"
                        >
                          {__t('przelacz-hrrakm')}</button>
                      )}
                    </div>
                  ))}
                </div>
                <div className="flex gap-2 pt-2 border-t border-line">
                  <input
                    type="text"
                    value={newBranchName}
                    onChange={(e) => setNewBranchName(e.target.value)}
                    placeholder={__t('nowa-galaz-np-feat-agent-6sl40e')}
                    className="flex-1 px-3 py-1.5 text-xs font-mono rounded-md bg-raised border border-line"
                  />
                  <button
                    type="button"
                    disabled={busy || !newBranchName.trim()}
                    onClick={() => void handleBranchAction('create', newBranchName)}
                    className="inline-flex items-center gap-1 px-3 py-1.5 text-xs font-medium rounded-md border border-line hover:bg-raised disabled:grayscale disabled:cursor-not-allowed cursor-pointer"
                  >
                    <Plus className="w-3.5 h-3.5" />
                    <span>{__t('utworz-jh1f6q')}</span>
                  </button>
                </div>
              </section>
            </div>

            {/* Right: Diff Viewer */}
            <section className="lg:col-span-7 bg-surface border border-line rounded-lg overflow-hidden">
              <div className="px-5 py-3.5 border-b border-line flex flex-wrap items-center justify-between gap-2">
                <div>
                  <h3 className="text-sm font-semibold">{__t('podglad-roznic-git-diff-o8grn3')}</h3>
                  <p className="text-xs font-mono text-muted-ink">
                    {__t('zakres-qyurj5')}{' '}{diffPath ?? __t('cale-repozytorium-2hyqyb')} {__t('tryb-h2bm6b')}{' '}{diffStaged ? __t('r130.stagedCached') : 'worktree'}
                  </p>
                </div>
                <div className="flex flex-wrap items-center gap-1 p-1 rounded-md bg-raised">
                  <button
                    type="button"
                    onClick={() => setDiffStaged(false)}
                    className={`px-2.5 py-1 text-xs rounded cursor-pointer ${
                      !diffStaged ? 'bg-surface font-medium shadow-sm' : 'text-muted-ink'
                    }`}
                  >
                    {__t('worktree-c6hlwo')}</button>
                  <button
                    type="button"
                    onClick={() => setDiffStaged(true)}
                    className={`px-2.5 py-1 text-xs rounded cursor-pointer ${
                      diffStaged ? 'bg-surface font-medium shadow-sm' : 'text-muted-ink'
                    }`}
                  >
                    {__t('staged-ewfthn')}</button>
                </div>
              </div>
              <div className="p-4 bg-[var(--bg)] text-ink font-mono text-xs overflow-x-auto max-h-[520px] overflow-y-auto">
                {diffLoading ? (
                  <p className="text-muted-ink">{__t('ladowanie-roznic-qsxa5n')}</p>
                ) : !diffText.trim() ? (
                  <p className="text-muted-ink">{__t('brak-roznic-w-wybranym-zakresie-bxbpdc')}</p>
                ) : (
                  diffText.split('\n').map((line, i) => (
                    <div
                      key={i}
                      className={
                        line.startsWith('+') && !line.startsWith('+++')
                          ? 'text-ok bg-ok/30 px-1'
                          : line.startsWith('-') && !line.startsWith('---')
                            ? 'text-danger bg-danger/30 px-1'
                            : line.startsWith('@@')
                              ? 'text-accent px-1'
                              : 'text-ink px-1'
                      }
                    >
                      {line || ' '}
                    </div>
                  ))
                )}
              </div>
            </section>
          </div>

          {/* Commit History Table */}
          <section className="bg-surface border border-line rounded-lg overflow-hidden">
            <div className="px-5 py-3.5 border-b border-line">
              <h3 className="text-sm font-semibold">{__t('historia-ostatnich-commitow-eknbha')}</h3>
            </div>
            {(data?.commits.length ?? 0) === 0 ? (
              <p className="p-5 text-xs text-muted-ink">{__t('repozytorium-nie-zawiera-jeszcze-zadnych-05toqr')}</p>
            ) : (
              <div tabIndex={0} className="overflow-x-auto">
                <table className="w-full text-left border-collapse text-xs">
                  <thead>
                    <tr className="border-b border-line text-muted-ink">
                      <th className="py-2.5 px-5 font-medium">SHA</th>
                      <th className="py-2.5 px-4 font-medium">{__t('komunikat-1cd6og')}</th>
                      <th className="py-2.5 px-4 font-medium">{__t('autor-icy4y4')}</th>
                      <th className="py-2.5 px-5 font-medium text-right">{__t('data-hki9qd')}</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-line">
                    {data!.commits.map((c) => (
                      <tr key={c.hash} className="hover:bg-raised">
                        <td className="py-2.5 px-5 font-mono text-accent">{c.shortHash}</td>
                        <td className="py-2.5 px-4">{c.subject}</td>
                        <td className="py-2.5 px-4 text-muted-ink">{c.authorName}</td>
                        <td className="py-2.5 px-5 font-mono tabular-nums text-right text-muted-ink">
                          {formatTimestamp(c.date)}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </section>
        </>
      )}
    </div>
  )
}
