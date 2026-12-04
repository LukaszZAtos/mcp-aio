import { CheckCircle2, Shield, XCircle } from 'lucide-react'
import { useCallback, useEffect, useState } from 'react'

import { apiRequest, formatTimestamp } from '../lib/api'
import type { ApprovalRequestRecord, PolicyAction, ToolPolicyRule } from '../types'

interface ApprovalsPoliciesViewProps {
  refreshSignal: number
}

export function ApprovalsPoliciesView({ refreshSignal }: ApprovalsPoliciesViewProps) {
  const [rules, setRules] = useState<ToolPolicyRule[]>([])
  const [approvals, setApprovals] = useState<ApprovalRequestRecord[]>([])
  const [statusFilter, setStatusFilter] = useState<'all' | 'pending' | 'approved' | 'rejected' | 'expired'>('all')
  const [selectedId, setSelectedId] = useState<string | null>(null)
  const [decisionNote, setDecisionNote] = useState('')
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)
  const [feedback, setFeedback] = useState<string | null>(null)
  const [busyId, setBusyId] = useState<string | null>(null)

  const loadData = useCallback(async () => {
    try {
      const res = await apiRequest<{ rules?: ToolPolicyRule[]; approvals?: ApprovalRequestRecord[] } | null>('/api/policies')
      if (!res || typeof res !== 'object' || !Array.isArray(res.rules) || !Array.isArray(res.approvals)) {
        throw new Error('Otrzymano niepełną odpowiedź z endpointu polityk bezpieczeństwa.')
      }
      setRules(res.rules)
      setApprovals(res.approvals)
      setError(null)
      setSelectedId((prev) => prev ?? res.approvals?.[0]?.id ?? null)
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Nie udało się pobrać polityk bezpieczeństwa.')
    } finally {
      setLoading(false)
    }
  }, [])

  useEffect(() => {
    void loadData()
  }, [loadData, refreshSignal])

  const filteredApprovals = approvals.filter((a) => (statusFilter === 'all' ? true : a.status === statusFilter))
  const selectedApproval = approvals.find((a) => a.id === selectedId) ?? null

  async function handleDecide(id: string, decision: 'approved' | 'rejected') {
    setBusyId(id)
    setFeedback(null)
    setError(null)
    try {
      await apiRequest(`/api/approvals/${encodeURIComponent(id)}/decide`, {
        method: 'POST',
        body: { decision, note: decisionNote.trim() || undefined },
      })
      setDecisionNote('')
      await loadData()
      setFeedback(decision === 'approved' ? `Zatwierdzono wniosek ${id}.` : `Odrzucono wniosek ${id}.`)
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Nie udało się zapisać decyzji.')
    } finally {
      setBusyId(null)
    }
  }

  async function handleRuleActionChange(rule: ToolPolicyRule, nextAction: PolicyAction) {
    setBusyId(rule.id)
    setFeedback(null)
    setError(null)
    try {
      await apiRequest(`/api/policies/${encodeURIComponent(rule.id)}`, {
        method: 'PUT',
        body: {
          toolPattern: rule.toolPattern,
          riskLevel: rule.riskLevel,
          action: nextAction,
          description: rule.description,
          matchCondition: rule.matchCondition,
        },
      })
      await loadData()
      setFeedback(`Zaktualizowano regułę "${rule.id}" na tryb: ${nextAction}.`)
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Błąd zapisu reguły polityki.')
    } finally {
      setBusyId(null)
    }
  }

  return (
    <div className="space-y-6">
      {error && (
        <div role="alert" className="p-3.5 rounded-lg bg-red-50 dark:bg-red-950/30 border border-red-200 dark:border-red-900 text-xs text-red-700 dark:text-red-300 flex items-center justify-between gap-3">
          <span>{error}</span>
          <button
            type="button"
            onClick={() => {
              setLoading(true)
              void loadData()
            }}
            className="px-2.5 py-1 rounded border border-red-300 dark:border-red-800 hover:bg-red-100 dark:hover:bg-red-900/40 whitespace-nowrap shrink-0 cursor-pointer"
          >
            Ponów
          </button>
        </div>
      )}
      {feedback && (
        <div className="p-3.5 rounded-lg bg-emerald-50 dark:bg-emerald-950/30 border border-emerald-200 dark:border-emerald-900 text-xs text-emerald-800 dark:text-emerald-300">
          {feedback}
        </div>
      )}

      {/* Master-Detail Approvals Queue */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        <section className="lg:col-span-6 bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800 rounded-lg overflow-hidden">
          <div className="px-5 py-4 border-b border-slate-200 dark:border-slate-800 flex flex-wrap items-center justify-between gap-3">
            <div>
              <h2 className="text-sm font-semibold">Kolejka wniosków o zatwierdzenie</h2>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                Zgoda wiąże skrót SHA-256 argumentów, narzędzie, sesję oraz czas ważności
              </p>
            </div>
            <div className="flex gap-1">
              {(['all', 'pending', 'approved', 'rejected', 'expired'] as const).map((st) => (
                <button
                  key={st}
                  type="button"
                  onClick={() => setStatusFilter(st)}
                  className={`px-2 py-1 text-xs rounded-md cursor-pointer ${
                    statusFilter === st
                      ? 'bg-slate-900 text-white dark:bg-slate-100 dark:text-slate-900 font-medium'
                      : 'text-slate-600 dark:text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800'
                  }`}
                >
                  {st}
                </button>
              ))}
            </div>
          </div>

          {loading ? (
            <div className="p-5 space-y-2">
              {[1, 2].map((n) => (
                <div key={n} className="h-14 rounded bg-slate-100 dark:bg-slate-800 animate-pulse" />
              ))}
            </div>
          ) : filteredApprovals.length === 0 ? (
            <div className="p-6 text-xs text-slate-500 dark:text-slate-400">
              Brak wniosków o zatwierdzenie dla wybranego filtra ({statusFilter}). Gdy agent spróbuje wywołać operację objętą regułą <code className="font-mono">require_approval</code>, wniosek pojawi się w tym miejscu.
            </div>
          ) : (
            <div className="divide-y divide-slate-200 dark:divide-slate-800 max-h-[420px] overflow-y-auto">
              {filteredApprovals.map((item) => (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => setSelectedId(item.id)}
                  className={`w-full px-5 py-3.5 text-left transition-colors cursor-pointer ${
                    selectedId === item.id ? 'bg-blue-50/70 dark:bg-blue-950/30' : 'hover:bg-slate-50 dark:hover:bg-slate-800/40'
                  }`}
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-xs font-semibold font-mono">{item.tool}</span>
                    <span className="text-xs font-mono tabular-nums text-slate-500 dark:text-slate-400">
                      stan: {item.status} · ryzyko: {item.riskLevel}
                    </span>
                  </div>
                  <p className="text-xs text-slate-600 dark:text-slate-300 truncate mt-1">Cel: {item.target}</p>
                  <p className="text-[11px] font-mono tabular-nums text-slate-500 dark:text-slate-400 mt-0.5">
                    {item.id} · hash: {item.paramsHash.slice(0, 12)} · agent: {item.agent}
                  </p>
                </button>
              ))}
            </div>
          )}
        </section>

        {/* Selected Approval Inspector */}
        <section className="lg:col-span-6 bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800 rounded-lg p-5">
          {!selectedApproval ? (
            <p className="text-sm text-slate-500 dark:text-slate-400">
              Wybierz wniosek z listy, aby sprawdzić dokładne parametry wywołania, skrót kryptograficzny i podjąć decyzję.
            </p>
          ) : (
            <div className="space-y-4">
              <div className="pb-3 border-b border-slate-200 dark:border-slate-800">
                <h3 className="text-sm font-semibold font-mono">{selectedApproval.tool}</h3>
                <p className="text-xs text-slate-500 dark:text-slate-400 mt-1">
                  ID: <span className="font-mono">{selectedApproval.id}</span> · Sesja: <span className="font-mono">{selectedApproval.sessionId}</span> · Stan: <strong>{selectedApproval.status}</strong>
                </p>
              </div>

              <div className="space-y-2 text-xs">
                <p>
                  <span className="text-slate-500 dark:text-slate-400">Powód zatrzymania: </span>
                  <span>{selectedApproval.reason}</span>
                </p>
                <p>
                  <span className="text-slate-500 dark:text-slate-400">Skrót parametrów (SHA-256): </span>
                  <span className="font-mono break-all">{selectedApproval.paramsHash}</span>
                </p>
                <p className="font-mono tabular-nums text-slate-500 dark:text-slate-400">
                  Utworzono: {formatTimestamp(selectedApproval.createdAt)} · Wygasa: {formatTimestamp(selectedApproval.expiresAt)}
                </p>
              </div>

              <div>
                <p className="text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                  Dokładne argumenty wywołania (zmiana któregokolwiek unieważnia zgodę):
                </p>
                <pre className="p-3 rounded-md bg-slate-900 text-slate-100 text-xs font-mono overflow-x-auto whitespace-pre-wrap break-all">
                  {selectedApproval.argsSummary}
                </pre>
              </div>

              {selectedApproval.status === 'pending' ? (
                <div className="space-y-3 pt-2 border-t border-slate-200 dark:border-slate-800">
                  <div>
                    <label htmlFor="approval-note" className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                      Notatka operatora (opcjonalnie przekazywana do agenta przy odrzuceniu)
                    </label>
                    <input
                      id="approval-note"
                      type="text"
                      value={decisionNote}
                      onChange={(e) => setDecisionNote(e.target.value)}
                      placeholder="Np. zawęź polecenie do katalogu testowego…"
                      className="w-full px-3 py-2 text-xs rounded-md bg-slate-50 dark:bg-[#0B0F17] border border-slate-300 dark:border-slate-700"
                    />
                  </div>
                  <div className="flex items-center gap-3">
                    <button
                      type="button"
                      disabled={busyId === selectedApproval.id}
                      onClick={() => handleDecide(selectedApproval.id, 'approved')}
                      className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-medium rounded-md bg-emerald-600 hover:bg-emerald-500 text-white disabled:opacity-50 cursor-pointer"
                    >
                      <CheckCircle2 className="w-4 h-4" /> Zatwierdź jednorazowo
                    </button>
                    <button
                      type="button"
                      disabled={busyId === selectedApproval.id}
                      onClick={() => handleDecide(selectedApproval.id, 'rejected')}
                      className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-medium rounded-md bg-red-600 hover:bg-red-500 text-white disabled:opacity-50 cursor-pointer"
                    >
                      <XCircle className="w-4 h-4" /> Odrzuć operację
                    </button>
                  </div>
                </div>
              ) : (
                <div className="pt-2 border-t border-slate-200 dark:border-slate-800 text-xs text-slate-500 dark:text-slate-400">
                  Decyzja: <strong>{selectedApproval.status}</strong>
                  {selectedApproval.decidedBy ? ` przez ${selectedApproval.decidedBy}` : ''}
                  {selectedApproval.decidedAt ? ` (${formatTimestamp(selectedApproval.decidedAt)})` : ''}
                  {selectedApproval.consumedAt ? ` · Skonsumowano: ${formatTimestamp(selectedApproval.consumedAt)}` : ''}
                  {selectedApproval.decisionNote ? ` · Notatka: ${selectedApproval.decisionNote}` : ''}
                </div>
              )}
            </div>
          )}
        </section>
      </div>

      {/* Security Policies Table */}
      <section className="bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800 rounded-lg overflow-hidden">
        <div className="px-5 py-4 border-b border-slate-200 dark:border-slate-800 flex items-center gap-2">
          <Shield className="w-4 h-4 text-blue-600 dark:text-blue-400" />
          <div>
            <h2 className="text-sm font-semibold">Aktywne reguły polityki wykonywania narzędzi</h2>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              Niezależny strażnik wykonawczy egzekwuje poniższe reguły przed uruchomieniem każdego narzędzia przez model
            </p>
          </div>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse text-xs">
            <thead>
              <tr className="border-b border-slate-200 dark:border-slate-800 text-slate-500 dark:text-slate-400">
                <th className="py-3 px-5 font-medium">Wzorzec narzędzi</th>
                <th className="py-3 px-4 font-medium">Poziom ryzyka</th>
                <th className="py-3 px-4 font-medium">Opis reguły</th>
                <th className="py-3 px-5 font-medium text-right">Tryb egzekwowania</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-200 dark:divide-slate-800">
              {rules.map((rule) => (
                <tr key={rule.id} className="hover:bg-slate-50 dark:hover:bg-slate-800/30">
                  <td className="py-3 px-5 font-mono break-all max-w-xs">{rule.toolPattern}</td>
                  <td className="py-3 px-4 font-mono">{rule.riskLevel}</td>
                  <td className="py-3 px-4 text-slate-600 dark:text-slate-300">{rule.description}</td>
                  <td className="py-3 px-5 text-right">
                    <select
                      aria-label={`Tryb egzekwowania dla ${rule.id}`}
                      value={rule.action}
                      disabled={busyId === rule.id}
                      onChange={(e) => handleRuleActionChange(rule, e.target.value as PolicyAction)}
                      className="px-2.5 py-1.5 text-xs font-mono rounded-md bg-slate-50 dark:bg-[#0B0F17] border border-slate-300 dark:border-slate-700"
                    >
                      <option value="allow">allow (bezpośrednio)</option>
                      <option value="require_approval">require_approval (bramka zgody)</option>
                      <option value="deny">deny (zablokuj)</option>
                    </select>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>
    </div>
  )
}
