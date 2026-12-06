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
      setError(err instanceof Error ? err.message : 'Nie udało się pobrać statusu repozytorium Git.')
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
      setError(err instanceof Error ? err.message : 'Nie udało się pobrać różnic Git.')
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
      setFeedback(`Zainicjalizowano repozytorium Git na gałęzi "${res.branch}".`)
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Nie udało się zainicjalizować repozytorium.')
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
      setFeedback(action === 'create' ? `Utworzono i przełączono na gałąź "${name.trim()}".` : `Przełączono na gałąź "${name.trim()}".`)
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Operacja na gałęzi nie powiodła się.')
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
      setFeedback(`Utworzono commit ${res.shortHash} na gałęzi ${res.branch ?? 'HEAD'}.`)
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Nie udało się utworzyć commita.')
    } finally {
      setBusy(false)
    }
  }

  const status = data?.status

  return (
    <div className="space-y-6">
      <div className="bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800 rounded-lg px-5 py-4 flex flex-wrap items-center justify-between gap-4">
        <div>
          <h2 className="text-sm font-semibold">Git i Kontrola Wersji Repozytorium</h2>
          {status?.isRepo ? (
            <p className="text-xs font-mono tabular-nums text-slate-500 dark:text-slate-400 mt-0.5">
              Gałąź: {status.branch ?? 'detached'} · Staged: {status.staged.length} · Zmienione: {status.unstaged.length} · Nowe: {status.untracked.length} · Stan:{' '}
              <span className={status.clean ? 'text-emerald-600 dark:text-emerald-400' : 'text-amber-600 dark:text-amber-400'}>
                {status.clean ? 'czysty' : 'niezatwierdzone zmiany'}
              </span>
            </p>
          ) : (
            <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
              Katalog roboczy nie jest jeszcze repozytorium Git.
            </p>
          )}
        </div>
        <div className="flex items-center gap-2">
          {!loading && !status?.isRepo && (
            <button
              type="button"
              disabled={busy}
              onClick={() => void handleInitRepo()}
              className="px-3.5 py-1.5 text-xs font-medium rounded-md bg-blue-600 hover:bg-blue-500 text-white cursor-pointer"
            >
              Inicjalizuj Git (main)
            </button>
          )}
          <button
            type="button"
            onClick={() => void loadGit()}
            className="p-2 rounded-md border border-slate-300 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
            aria-label="Odśwież status Git"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
          </button>
        </div>
      </div>

      {error && (
        <div role="alert" className="p-3.5 rounded-lg bg-red-50 dark:bg-red-950/30 border border-red-200 dark:border-red-900 text-xs text-red-700 dark:text-red-300">
          {error}
        </div>
      )}
      {feedback && (
        <div className="p-3.5 rounded-lg bg-emerald-50 dark:bg-emerald-950/30 border border-emerald-200 dark:border-emerald-900 text-xs text-emerald-800 dark:text-emerald-300">
          {feedback}
        </div>
      )}

      {loading ? (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
          <div className="lg:col-span-5 h-64 rounded-lg bg-slate-100 dark:bg-slate-800 animate-pulse" />
          <div className="lg:col-span-7 h-64 rounded-lg bg-slate-100 dark:bg-slate-800 animate-pulse" />
        </div>
      ) : !status?.isRepo ? (
        <section className="bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800 rounded-lg p-8 text-center space-y-3">
          <GitBranch className="w-6 h-6 mx-auto text-slate-400" />
          <p className="text-sm font-medium">Brak repozytorium Git w przestrzeni roboczej</p>
          <p className="text-xs text-slate-500 dark:text-slate-400 max-w-md mx-auto">
            Zainicjalizuj repozytorium, aby agenci mogli korzystać z narzędzi <code className="font-mono">git_status</code>,{' '}
            <code className="font-mono">git_diff</code>, <code className="font-mono">git_branch</code> oraz{' '}
            <code className="font-mono">git_commit</code> pod nadzorem Bramki Zgód.
          </p>
        </section>
      ) : (
        <>
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
            {/* Left: Changed Files + Commit Form + Branches */}
            <div className="lg:col-span-5 space-y-6">
              <section className="bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800 rounded-lg overflow-hidden">
                <div className="px-5 py-3.5 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between">
                  <h3 className="text-sm font-semibold">Zmiany robocze</h3>
                  <button
                    type="button"
                    onClick={() => setDiffPath(null)}
                    className="text-xs text-blue-600 dark:text-blue-400 hover:underline cursor-pointer"
                  >
                    Pełny diff
                  </button>
                </div>
                {status.clean ? (
                  <p className="p-5 text-xs text-slate-500 dark:text-slate-400">Brak zmodyfikowanych plików w katalogu roboczym.</p>
                ) : (
                  <div className="divide-y divide-slate-200 dark:divide-slate-800 max-h-60 overflow-y-auto text-xs">
                    {status.staged.map((f) => (
                      <button
                        key={`s-${f.path}`}
                        type="button"
                        onClick={() => {
                          setDiffPath(f.path)
                          setDiffStaged(true)
                        }}
                        className="w-full px-5 py-2 text-left flex items-center justify-between hover:bg-slate-50 dark:hover:bg-slate-800/40 cursor-pointer"
                      >
                        <span className="font-mono truncate">{f.path}</span>
                        <span className="font-mono text-emerald-600 dark:text-emerald-400 shrink-0">staged ({f.indexStatus})</span>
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
                        className="w-full px-5 py-2 text-left flex items-center justify-between hover:bg-slate-50 dark:hover:bg-slate-800/40 cursor-pointer"
                      >
                        <span className="font-mono truncate">{f.path}</span>
                        <span className="font-mono text-amber-600 dark:text-amber-400 shrink-0">modified ({f.worktreeStatus})</span>
                      </button>
                    ))}
                    {status.untracked.map((path) => (
                      <div key={`n-${path}`} className="px-5 py-2 flex items-center justify-between text-slate-500 dark:text-slate-400">
                        <span className="font-mono truncate">{path}</span>
                        <span className="font-mono shrink-0">untracked</span>
                      </div>
                    ))}
                  </div>
                )}

                <form onSubmit={(e) => void handleCommit(e)} className="p-5 border-t border-slate-200 dark:border-slate-800 space-y-3">
                  <label htmlFor="git-commit-msg" className="block text-xs font-medium text-slate-700 dark:text-slate-300">
                    Zatwierdź zmiany (Commit)
                  </label>
                  <input
                    id="git-commit-msg"
                    required
                    value={commitMessage}
                    onChange={(e) => setCommitMessage(e.target.value)}
                    placeholder="np. feat: dodanie integracji narzędzi MCP"
                    className="w-full px-3 py-1.5 text-xs rounded-md bg-slate-50 dark:bg-[#0B0F17] border border-slate-300 dark:border-slate-700"
                  />
                  <div className="flex items-center justify-between gap-2">
                    <label className="inline-flex items-center gap-1.5 text-xs text-slate-500 dark:text-slate-400 cursor-pointer">
                      <input type="checkbox" checked={stageAll} onChange={(e) => setStageAll(e.target.checked)} />
                      <span>Dodaj wszystkie zmiany (git add -A)</span>
                    </label>
                    <button
                      type="submit"
                      disabled={busy || !commitMessage.trim()}
                      className="inline-flex items-center gap-1.5 px-3.5 py-1.5 text-xs font-medium rounded-md bg-blue-600 hover:bg-blue-500 text-white disabled:opacity-50 cursor-pointer"
                    >
                      <GitCommitHorizontal className="w-3.5 h-3.5" />
                      <span>Commit</span>
                    </button>
                  </div>
                </form>
              </section>

              {/* Branch Management */}
              <section className="bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800 rounded-lg p-5 space-y-3">
                <h3 className="text-sm font-semibold">Gałęzie lokalne ({data?.branches.length ?? 0})</h3>
                <div className="space-y-1.5 max-h-44 overflow-y-auto">
                  {(data?.branches ?? []).map((br) => (
                    <div key={br.name} className="flex items-center justify-between gap-2 text-xs py-1">
                      <div className="min-w-0">
                        <span className={`font-mono ${br.current ? 'font-semibold text-blue-600 dark:text-blue-400' : ''}`}>
                          {br.name}
                        </span>
                        <span className="text-slate-500 dark:text-slate-400 font-mono ml-2">{br.commit}</span>
                      </div>
                      {!br.current && (
                        <button
                          type="button"
                          disabled={busy}
                          onClick={() => void handleBranchAction('checkout', br.name)}
                          className="px-2.5 py-1 text-[11px] rounded border border-slate-300 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
                        >
                          Przełącz
                        </button>
                      )}
                    </div>
                  ))}
                </div>
                <div className="flex gap-2 pt-2 border-t border-slate-200 dark:border-slate-800">
                  <input
                    type="text"
                    value={newBranchName}
                    onChange={(e) => setNewBranchName(e.target.value)}
                    placeholder="Nowa gałąź (np. feat/agent-tools)"
                    className="flex-1 px-3 py-1.5 text-xs font-mono rounded-md bg-slate-50 dark:bg-[#0B0F17] border border-slate-300 dark:border-slate-700"
                  />
                  <button
                    type="button"
                    disabled={busy || !newBranchName.trim()}
                    onClick={() => void handleBranchAction('create', newBranchName)}
                    className="inline-flex items-center gap-1 px-3 py-1.5 text-xs font-medium rounded-md border border-slate-300 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800 disabled:opacity-50 cursor-pointer"
                  >
                    <Plus className="w-3.5 h-3.5" />
                    <span>Utwórz</span>
                  </button>
                </div>
              </section>
            </div>

            {/* Right: Diff Viewer */}
            <section className="lg:col-span-7 bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800 rounded-lg overflow-hidden">
              <div className="px-5 py-3.5 border-b border-slate-200 dark:border-slate-800 flex flex-wrap items-center justify-between gap-2">
                <div>
                  <h3 className="text-sm font-semibold">Podgląd różnic (git diff)</h3>
                  <p className="text-xs font-mono text-slate-500 dark:text-slate-400">
                    Zakres: {diffPath ?? 'całe repozytorium'} · tryb: {diffStaged ? 'staged (--cached)' : 'worktree'}
                  </p>
                </div>
                <div className="flex items-center gap-1 p-1 rounded-md bg-slate-100 dark:bg-[#0B0F17]">
                  <button
                    type="button"
                    onClick={() => setDiffStaged(false)}
                    className={`px-2.5 py-1 text-xs rounded cursor-pointer ${
                      !diffStaged ? 'bg-white dark:bg-[#111827] font-medium shadow-sm' : 'text-slate-500'
                    }`}
                  >
                    Worktree
                  </button>
                  <button
                    type="button"
                    onClick={() => setDiffStaged(true)}
                    className={`px-2.5 py-1 text-xs rounded cursor-pointer ${
                      diffStaged ? 'bg-white dark:bg-[#111827] font-medium shadow-sm' : 'text-slate-500'
                    }`}
                  >
                    Staged
                  </button>
                </div>
              </div>
              <div className="p-4 bg-[#0B0F17] text-slate-100 font-mono text-[11px] overflow-x-auto max-h-[520px] overflow-y-auto">
                {diffLoading ? (
                  <p className="text-slate-400">Ładowanie różnic…</p>
                ) : !diffText.trim() ? (
                  <p className="text-slate-400">Brak różnic w wybranym zakresie.</p>
                ) : (
                  diffText.split('\n').map((line, i) => (
                    <div
                      key={i}
                      className={
                        line.startsWith('+') && !line.startsWith('+++')
                          ? 'text-emerald-400 bg-emerald-950/30 px-1'
                          : line.startsWith('-') && !line.startsWith('---')
                            ? 'text-red-400 bg-red-950/30 px-1'
                            : line.startsWith('@@')
                              ? 'text-blue-400 px-1'
                              : 'text-slate-300 px-1'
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
          <section className="bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800 rounded-lg overflow-hidden">
            <div className="px-5 py-3.5 border-b border-slate-200 dark:border-slate-800">
              <h3 className="text-sm font-semibold">Historia ostatnich commitów</h3>
            </div>
            {(data?.commits.length ?? 0) === 0 ? (
              <p className="p-5 text-xs text-slate-500 dark:text-slate-400">Repozytorium nie zawiera jeszcze żadnych commitów.</p>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-left border-collapse text-xs">
                  <thead>
                    <tr className="border-b border-slate-200 dark:border-slate-800 text-slate-500 dark:text-slate-400">
                      <th className="py-2.5 px-5 font-medium">SHA</th>
                      <th className="py-2.5 px-4 font-medium">Komunikat</th>
                      <th className="py-2.5 px-4 font-medium">Autor</th>
                      <th className="py-2.5 px-5 font-medium text-right">Data</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-200 dark:divide-slate-800">
                    {data!.commits.map((c) => (
                      <tr key={c.hash} className="hover:bg-slate-50 dark:hover:bg-slate-800/30">
                        <td className="py-2.5 px-5 font-mono text-blue-600 dark:text-blue-400">{c.shortHash}</td>
                        <td className="py-2.5 px-4">{c.subject}</td>
                        <td className="py-2.5 px-4 text-slate-500 dark:text-slate-400">{c.authorName}</td>
                        <td className="py-2.5 px-5 font-mono tabular-nums text-right text-slate-500 dark:text-slate-400">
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
