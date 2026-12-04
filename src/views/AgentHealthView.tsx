import { Activity, AlertTriangle, ArrowUpRight, RefreshCw, Sparkles, Timer, Users } from 'lucide-react'
import { useCallback, useEffect, useMemo, useState } from 'react'

import { D3LineChart, type D3LineSeries } from '../components/D3LineChart'
import { apiRequest, formatTimestamp } from '../lib/api'
import type { AgentHealthProfile, AgentHealthResponse, NavSection } from '../types'

interface AgentHealthViewProps {
  refreshSignal: number
  onNavigate: (section: NavSection, entityId?: string) => void
}

const TIMEFRAMES: Array<{ days: number; label: string }> = [
  { days: 7, label: '7d' },
  { days: 14, label: '14d' },
  { days: 30, label: '30d' },
]

const SKILL_PALETTE = ['#8b5cf6', '#06b6d4', '#f59e0b', '#ec4899']

function statusMeta(status: AgentHealthProfile['status']): {
  label: string
  dotClass: string
  textClass: string
} {
  switch (status) {
    case 'healthy':
      return {
        label: 'Nominalny',
        dotClass: 'bg-emerald-500',
        textClass: 'text-emerald-600 dark:text-emerald-400',
      }
    case 'degraded':
      return {
        label: 'Ostrzeżenie',
        dotClass: 'bg-amber-500',
        textClass: 'text-amber-600 dark:text-amber-400',
      }
    case 'critical':
      return {
        label: 'Krytyczny',
        dotClass: 'bg-red-500',
        textClass: 'text-red-600 dark:text-red-400',
      }
    default:
      return {
        label: 'Bezczynny',
        dotClass: 'bg-slate-400 dark:bg-slate-500',
        textClass: 'text-slate-500 dark:text-slate-400',
      }
  }
}

function formatNumber(n: number): string {
  return new Intl.NumberFormat('pl-PL').format(n)
}

export function AgentHealthView({ refreshSignal, onNavigate }: AgentHealthViewProps) {
  const [days, setDays] = useState<number>(30)
  const [selectedAgent, setSelectedAgent] = useState<string>('')
  const [data, setData] = useState<AgentHealthResponse | null>(null)
  const [loading, setLoading] = useState<boolean>(true)
  const [error, setError] = useState<string | null>(null)

  const fetchHealth = useCallback(async () => {
    setLoading(true)
    try {
      const params = new URLSearchParams({ days: String(days) })
      if (selectedAgent) {
        params.set('agent', selectedAgent)
      }
      const res = await apiRequest<AgentHealthResponse>(`/api/agents/health?${params.toString()}`)
      setData(res)
      if (!selectedAgent && res.selectedAgent) {
        setSelectedAgent(res.selectedAgent)
      }
      setError(null)
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Nie udało się pobrać danych kondycji agentów.')
    } finally {
      setLoading(false)
    }
  }, [days, selectedAgent])

  useEffect(() => {
    void fetchHealth()
  }, [fetchHealth, refreshSignal])

  const profile = data?.profile ?? null
  const activeAgentId = selectedAgent || data?.selectedAgent || 'all'
  const statusInfo = statusMeta(profile?.status ?? 'idle')

  const successRateSeries = useMemo<D3LineSeries[]>(() => {
    if (!profile) return []
    return [
      {
        id: 'success-rate',
        label: 'Skuteczność (%)',
        color: '#10b981',
        area: true,
        data: profile.daily.map((d) => ({
          date: d.date,
          value: d.successRate,
        })),
      },
    ]
  }, [profile])

  const errorFrequencySeries = useMemo<D3LineSeries[]>(() => {
    if (!profile) return []
    return [
      {
        id: 'error-count',
        label: 'Błędy / dzień',
        color: '#ef4444',
        area: true,
        data: profile.daily.map((d) => ({
          date: d.date,
          value: d.errorCount,
        })),
      },
    ]
  }, [profile])

  const skillUsageSeries = useMemo<D3LineSeries[]>(() => {
    if (!profile) return []
    const base: D3LineSeries[] = [
      {
        id: 'skill-total',
        label: 'Wszystkie skille',
        color: '#3b82f6',
        area: true,
        data: profile.daily.map((d) => ({
          date: d.date,
          value: d.skillUsageCount,
        })),
      },
    ]
    const topSkills = profile.topSkillNames.slice(0, 3)
    topSkills.forEach((skillName, idx) => {
      base.push({
        id: `skill-${skillName}`,
        label: skillName,
        color: SKILL_PALETTE[idx % SKILL_PALETTE.length]!,
        dashed: idx > 0,
        data: profile.daily.map((d) => ({
          date: d.date,
          value: d.skillBreakdown[skillName] ?? 0,
        })),
      })
    })
    return base
  }, [profile])

  const activeDaysCount = useMemo(() => {
    if (!profile) return 0
    return profile.daily.filter((d) => d.totalCalls > 0).length
  }, [profile])

  return (
    <div className="space-y-6">
      {/* Header & Controls */}
      <div className="flex flex-col gap-4 lg:flex-row lg:items-end lg:justify-between">
        <div>
          <h2 className="text-lg font-semibold tracking-tight text-slate-900 dark:text-slate-100">
            Health Dashboard Agentów
          </h2>
          <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
            Skuteczność, częstotliwość błędów i statystyki użycia skilli dla poszczególnych agentów w oknie {days} dni.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <div
            className="inline-flex rounded-md border border-slate-200 bg-white p-0.5 dark:border-slate-800 dark:bg-[#111827]"
            role="group"
            aria-label="Zakres czasu"
          >
            {TIMEFRAMES.map((tf) => {
              const active = days === tf.days
              return (
                <button
                  key={tf.days}
                  type="button"
                  onClick={() => setDays(tf.days)}
                  className={`rounded px-2.5 py-1 font-mono text-xs tabular-nums transition-colors cursor-pointer ${
                    active
                      ? 'bg-blue-600 font-medium text-white'
                      : 'text-slate-600 hover:text-slate-900 dark:text-slate-400 dark:hover:text-slate-100'
                  }`}
                >
                  {tf.label}
                </button>
              )
            })}
          </div>

          <button
            type="button"
            onClick={() => void fetchHealth()}
            disabled={loading}
            className="inline-flex items-center gap-1.5 rounded-md border border-slate-200 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50 disabled:opacity-50 dark:border-slate-800 dark:bg-[#111827] dark:text-slate-200 dark:hover:bg-slate-800 cursor-pointer"
          >
            <RefreshCw className={`h-3.5 w-3.5 ${loading ? 'animate-spin' : ''}`} />
            Odśwież
          </button>
        </div>
      </div>

      {/* Individual Agent Selector Strip */}
      <section className="rounded-lg border border-slate-200 bg-white p-4 dark:border-slate-800 dark:bg-[#111827]">
        <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2 text-xs font-medium text-slate-700 dark:text-slate-300">
            <Users className="h-3.5 w-3.5 text-slate-400" />
            <span>Wybierz agenta</span>
            <span className="font-mono tabular-nums text-slate-400">
              · {data?.agents.length ?? 0} wykrytych
            </span>
          </div>
          {profile && (
            <div className="flex items-center gap-2 text-xs">
              <span className={`inline-block h-2 w-2 rounded-full ${statusInfo.dotClass}`} />
              <span className={`font-medium ${statusInfo.textClass}`}>Status: {statusInfo.label}</span>
              <span className="text-slate-400">·</span>
              <span className="font-mono text-[11px] tabular-nums text-slate-500 dark:text-slate-400">
                Aktywne dni: {activeDaysCount}/{days}
              </span>
            </div>
          )}
        </div>

        <div className="flex flex-wrap gap-2">
          <button
            type="button"
            onClick={() => setSelectedAgent('all')}
            className={`rounded-md border px-3 py-2 text-left transition-colors cursor-pointer ${
              activeAgentId === 'all'
                ? 'border-blue-600 bg-blue-600/10 text-blue-700 dark:border-blue-500 dark:text-blue-300'
                : 'border-slate-200 bg-slate-50/60 text-slate-700 hover:border-slate-300 dark:border-slate-800 dark:bg-slate-900/40 dark:text-slate-300 dark:hover:border-slate-700'
            }`}
          >
            <div className="text-xs font-semibold">Wszyscy agenci</div>
            <div className="mt-0.5 font-mono text-[11px] tabular-nums text-slate-500 dark:text-slate-400">
              Agregat ({days}d)
            </div>
          </button>

          {(data?.agents ?? []).map((ag) => {
            const active = activeAgentId === ag.agent
            const st = statusMeta(ag.status)
            return (
              <button
                key={ag.agent}
                type="button"
                onClick={() => setSelectedAgent(ag.agent)}
                className={`rounded-md border px-3 py-2 text-left transition-colors cursor-pointer ${
                  active
                    ? 'border-blue-600 bg-blue-600/10 text-blue-700 dark:border-blue-500 dark:text-blue-300'
                    : 'border-slate-200 bg-slate-50/60 text-slate-700 hover:border-slate-300 dark:border-slate-800 dark:bg-slate-900/40 dark:text-slate-300 dark:hover:border-slate-700'
                }`}
              >
                <div className="flex items-center gap-1.5 text-xs font-semibold">
                  <span className={`inline-block h-1.5 w-1.5 rounded-full ${st.dotClass}`} />
                  <span className="max-w-[160px] truncate">{ag.agent}</span>
                </div>
                <div className="mt-0.5 font-mono text-[11px] tabular-nums text-slate-500 dark:text-slate-400">
                  {ag.totalCalls} wyw. · {ag.successRate !== null ? `${ag.successRate}%` : '—'} · {ag.errorCount} błęd.
                </div>
              </button>
            )
          })}
        </div>
      </section>

      {error && (
        <div className="flex items-center justify-between gap-3 rounded-lg border border-red-200 bg-red-50/70 px-4 py-3 text-xs text-red-700 dark:border-red-900/60 dark:bg-red-950/30 dark:text-red-300">
          <span>{error}</span>
          <button
            type="button"
            onClick={() => void fetchHealth()}
            className="rounded border border-red-300 px-2.5 py-1 font-medium hover:bg-red-100 dark:border-red-800 dark:hover:bg-red-900/40 cursor-pointer"
          >
            Ponów
          </button>
        </div>
      )}

      {/* Loading Skeleton */}
      {loading && !profile && (
        <div className="space-y-4">
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4">
            {[0, 1, 2, 3].map((i) => (
              <div
                key={i}
                className="h-28 animate-pulse rounded-lg border border-slate-200 bg-white p-4 dark:border-slate-800 dark:bg-[#111827]"
              />
            ))}
          </div>
          <div className="grid grid-cols-1 gap-4 xl:grid-cols-2">
            <div className="h-72 animate-pulse rounded-lg border border-slate-200 bg-white dark:border-slate-800 dark:bg-[#111827]" />
            <div className="h-72 animate-pulse rounded-lg border border-slate-200 bg-white dark:border-slate-800 dark:bg-[#111827]" />
          </div>
        </div>
      )}

      {profile && (
        <>
          {/* 4-Column KPI Strip */}
          <section className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4">
            <div className="rounded-lg border border-slate-200 bg-white p-4 dark:border-slate-800 dark:bg-[#111827]">
              <div className="flex items-center justify-between text-xs text-slate-500 dark:text-slate-400">
                <span>Skuteczność ({days}d)</span>
                <Activity className="h-3.5 w-3.5 text-emerald-500" />
              </div>
              <div className="mt-2 flex items-baseline justify-between gap-2">
                <span className="font-mono text-2xl font-semibold tracking-tight tabular-nums text-slate-900 dark:text-slate-100">
                  {profile.successRate !== null ? `${profile.successRate.toFixed(1)}%` : '—'}
                </span>
                <span className={`text-xs font-medium ${statusInfo.textClass}`}>{statusInfo.label}</span>
              </div>
              <p className="mt-2 font-mono text-[11px] tabular-nums text-slate-500 dark:text-slate-400">
                {formatNumber(profile.okCalls)} ok · {formatNumber(profile.totalCalls)} wywołań
              </p>
            </div>

            <div className="rounded-lg border border-slate-200 bg-white p-4 dark:border-slate-800 dark:bg-[#111827]">
              <div className="flex items-center justify-between text-xs text-slate-500 dark:text-slate-400">
                <span>Częstotliwość błędów</span>
                <AlertTriangle className="h-3.5 w-3.5 text-red-500" />
              </div>
              <div className="mt-2 flex items-baseline justify-between gap-2">
                <span className="font-mono text-2xl font-semibold tracking-tight tabular-nums text-slate-900 dark:text-slate-100">
                  {profile.errorsPerDay.toFixed(2)}
                  <span className="ml-1 text-xs font-normal text-slate-400">/ dzień</span>
                </span>
                <span
                  className={`font-mono text-xs font-medium tabular-nums ${
                    profile.errorCount > 0
                      ? 'text-red-600 dark:text-red-400'
                      : 'text-emerald-600 dark:text-emerald-400'
                  }`}
                >
                  {profile.errorRate.toFixed(1)}%
                </span>
              </div>
              <p className="mt-2 font-mono text-[11px] tabular-nums text-slate-500 dark:text-slate-400">
                {formatNumber(profile.errorCount)} błędów łącznie · {profile.topErrors.length} unikalnych wzorców
              </p>
            </div>

            <div className="rounded-lg border border-slate-200 bg-white p-4 dark:border-slate-800 dark:bg-[#111827]">
              <div className="flex items-center justify-between text-xs text-slate-500 dark:text-slate-400">
                <span>Użycie skilli</span>
                <Sparkles className="h-3.5 w-3.5 text-blue-500" />
              </div>
              <div className="mt-2 flex items-baseline justify-between gap-2">
                <span className="font-mono text-2xl font-semibold tracking-tight tabular-nums text-slate-900 dark:text-slate-100">
                  {formatNumber(profile.skillUsageTotal)}
                </span>
                <span className="font-mono text-xs tabular-nums text-slate-500 dark:text-slate-400">
                  {profile.uniqueSkillsUsed} unikalnych
                </span>
              </div>
              <p className="mt-2 truncate font-mono text-[11px] tabular-nums text-slate-500 dark:text-slate-400">
                {profile.skillUsage[0]
                  ? `Top: ${profile.skillUsage[0].skill} (${profile.skillUsage[0].count}×)`
                  : 'Brak zarejestrowanych użyć skilli'}
              </p>
            </div>

            <div className="rounded-lg border border-slate-200 bg-white p-4 dark:border-slate-800 dark:bg-[#111827]">
              <div className="flex items-center justify-between text-xs text-slate-500 dark:text-slate-400">
                <span>Latencja i aktywność</span>
                <Timer className="h-3.5 w-3.5 text-slate-400" />
              </div>
              <div className="mt-2 flex items-baseline justify-between gap-2">
                <span className="font-mono text-2xl font-semibold tracking-tight tabular-nums text-slate-900 dark:text-slate-100">
                  {formatNumber(profile.avgLatencyMs)}
                  <span className="ml-1 text-xs font-normal text-slate-400">ms</span>
                </span>
                <span className="font-mono text-xs tabular-nums text-slate-500 dark:text-slate-400">
                  P95 {formatNumber(profile.p95LatencyMs)}ms
                </span>
              </div>
              <p className="mt-2 font-mono text-[11px] tabular-nums text-slate-500 dark:text-slate-400">
                {formatNumber(profile.totalTokens)} tok · {profile.sessionsCount} sesji · {profile.runsCount} runs
              </p>
            </div>
          </section>

          {/* Primary D3 Line Charts: Success Rate & Error Frequency */}
          <section className="grid grid-cols-1 gap-4 xl:grid-cols-2">
            <div className="rounded-lg border border-slate-200 bg-white p-5 dark:border-slate-800 dark:bg-[#111827]">
              <div className="mb-4 flex flex-wrap items-start justify-between gap-2">
                <div>
                  <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                    Skuteczność agenta (Success Rate)
                  </h3>
                  <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
                    Dzienny procent wywołań zakończonych statusem OK w ostatnich {days} dniach.
                  </p>
                </div>
                <span className="font-mono text-xs tabular-nums text-slate-500 dark:text-slate-400">
                  Cel SLO: 95%
                </span>
              </div>
              <D3LineChart
                series={successRateSeries}
                yDomain={[0, 100]}
                formatValue={(v) => `${v.toFixed(1)}%`}
                formatYAxis={(v) => `${Math.round(v)}%`}
                referenceLine={{ value: 95, label: 'Cel 95%', color: '#94a3b8' }}
                emptyLabel="Brak zarejestrowanych wywołań w wybranym okresie"
                ariaLabel={`Wykres skuteczności agenta ${profile.agent} z ostatnich ${days} dni`}
              />
            </div>

            <div className="rounded-lg border border-slate-200 bg-white p-5 dark:border-slate-800 dark:bg-[#111827]">
              <div className="mb-4 flex flex-wrap items-start justify-between gap-2">
                <div>
                  <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                    Częstotliwość błędów (Error Frequency)
                  </h3>
                  <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
                    Dzienna liczba błędów narzędzi i wyjątków w ostatnich {days} dniach.
                  </p>
                </div>
                <span className="font-mono text-xs tabular-nums text-slate-500 dark:text-slate-400">
                  Łącznie: {formatNumber(profile.errorCount)}
                </span>
              </div>
              <D3LineChart
                series={errorFrequencySeries}
                yIntegerOnly
                formatValue={(v) => `${Math.round(v)} błęd.`}
                formatYAxis={(v) => String(Math.round(v))}
                emptyLabel="Brak błędów w wybranym okresie"
                ariaLabel={`Wykres częstotliwości błędów agenta ${profile.agent} z ostatnich ${days} dni`}
              />
            </div>
          </section>

          {/* Full-width Multi-Series D3 Line Chart: Skill Usage Statistics */}
          <section className="rounded-lg border border-slate-200 bg-white p-5 dark:border-slate-800 dark:bg-[#111827]">
            <div className="mb-4 flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
              <div>
                <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                  Statystyki użycia skilli (Skill Usage Statistics)
                </h3>
                <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
                  Dzienna liczba wywołań wszystkich skilli oraz najczęściej używanych pojedynczych procedur ({days} dni).
                </p>
              </div>
              <div className="flex flex-wrap items-center gap-x-4 gap-y-1.5 text-[11px] text-slate-600 dark:text-slate-300">
                {skillUsageSeries.map((s) => (
                  <span key={s.id} className="inline-flex items-center gap-1.5">
                    <span
                      className="inline-block h-2 w-2 rounded-full"
                      style={{ backgroundColor: s.color }}
                    />
                    <span className="max-w-[140px] truncate font-mono">{s.label}</span>
                  </span>
                ))}
              </div>
            </div>
            <D3LineChart
              series={skillUsageSeries}
              height={252}
              yIntegerOnly
              formatValue={(v) => `${Math.round(v)}×`}
              formatYAxis={(v) => String(Math.round(v))}
              emptyLabel="Brak zarejestrowanych wywołań skilli w wybranym okresie"
              ariaLabel={`Wykres statystyk użycia skilli agenta ${profile.agent} z ostatnich ${days} dni`}
            />
          </section>

          {/* Detail Tables: Skill Usage Breakdown & Top Error Signatures */}
          <section className="grid grid-cols-1 gap-4 lg:grid-cols-2">
            <div className="rounded-lg border border-slate-200 bg-white dark:border-slate-800 dark:bg-[#111827]">
              <div className="flex items-center justify-between border-b border-slate-200 px-5 py-3.5 dark:border-slate-800">
                <div>
                  <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                    Zestawienie skilli
                  </h3>
                  <p className="text-[11px] text-slate-500 dark:text-slate-400">
                    Udział i niezawodność poszczególnych skilli agenta
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => onNavigate('skills')}
                  className="inline-flex items-center gap-1 text-xs font-medium text-blue-600 hover:text-blue-500 dark:text-blue-400 cursor-pointer"
                >
                  <span>Skille</span>
                  <ArrowUpRight className="h-3.5 w-3.5" />
                </button>
              </div>

              {profile.skillUsage.length === 0 ? (
                <div className="px-5 py-10 text-center">
                  <p className="text-xs text-slate-500 dark:text-slate-400">
                    Ten agent nie wywołał jeszcze żadnego skilla w ostatnich {days} dniach.
                  </p>
                  <button
                    type="button"
                    onClick={() => onNavigate('dojo')}
                    className="mt-3 rounded-md border border-slate-300 px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:text-slate-200 dark:hover:bg-slate-800 cursor-pointer"
                  >
                    Uruchom zadanie w Poligonie
                  </button>
                </div>
              ) : (
                <div className="overflow-x-auto">
                  <table className="w-full text-left text-xs">
                    <thead>
                      <tr className="border-b border-slate-100 text-[11px] font-medium text-slate-500 dark:border-slate-800/80 dark:text-slate-400">
                        <th className="px-5 py-2.5">Skill</th>
                        <th className="px-3 py-2.5 text-right">Użycia</th>
                        <th className="px-3 py-2.5 text-right">OK / Błąd</th>
                        <th className="px-3 py-2.5 text-right">Skuteczność</th>
                        <th className="px-5 py-2.5 text-right">Ostatnio</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100 dark:divide-slate-800/70">
                      {profile.skillUsage.map((sk) => {
                        const rate = sk.count > 0 ? Math.round((sk.successCount / sk.count) * 1000) / 10 : 100
                        return (
                          <tr key={sk.skill} className="hover:bg-slate-50/70 dark:hover:bg-slate-800/30">
                            <td className="max-w-[200px] truncate px-5 py-2.5 font-mono font-medium text-slate-800 dark:text-slate-200">
                              {sk.skill}
                            </td>
                            <td className="px-3 py-2.5 text-right font-mono tabular-nums text-slate-700 dark:text-slate-300">
                              {sk.count}
                            </td>
                            <td className="px-3 py-2.5 text-right font-mono tabular-nums text-slate-500 dark:text-slate-400">
                              <span className="text-emerald-600 dark:text-emerald-400">{sk.successCount}</span>
                              {' / '}
                              <span className={sk.errorCount > 0 ? 'text-red-600 dark:text-red-400' : ''}>
                                {sk.errorCount}
                              </span>
                            </td>
                            <td className="px-3 py-2.5 text-right font-mono tabular-nums text-slate-800 dark:text-slate-200">
                              {rate.toFixed(1)}%
                            </td>
                            <td className="px-5 py-2.5 text-right font-mono text-[11px] tabular-nums text-slate-500 dark:text-slate-400">
                              {formatTimestamp(sk.lastUsedAt)}
                            </td>
                          </tr>
                        )
                      })}
                    </tbody>
                  </table>
                </div>
              )}
            </div>

            <div className="rounded-lg border border-slate-200 bg-white dark:border-slate-800 dark:bg-[#111827]">
              <div className="flex items-center justify-between border-b border-slate-200 px-5 py-3.5 dark:border-slate-800">
                <div>
                  <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                    Najczęstsze błędy narzędzi
                  </h3>
                  <p className="text-[11px] text-slate-500 dark:text-slate-400">
                    Zgrupowane sygnatury błędów z okresu {days} dni
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => onNavigate('reflections')}
                  className="inline-flex items-center gap-1 text-xs font-medium text-blue-600 hover:text-blue-500 dark:text-blue-400 cursor-pointer"
                >
                  <span>Refleksja i Ślady</span>
                  <ArrowUpRight className="h-3.5 w-3.5" />
                </button>
              </div>

              {profile.topErrors.length === 0 ? (
                <div className="px-5 py-10 text-center">
                  <p className="text-xs text-slate-500 dark:text-slate-400">
                    Brak błędów dla wybranego agenta w ostatnich {days} dniach.
                  </p>
                  {profile.lastActiveAt && (
                    <p className="mt-1 font-mono text-[11px] tabular-nums text-slate-400">
                      Ostatnia aktywność: {formatTimestamp(profile.lastActiveAt)}
                    </p>
                  )}
                </div>
              ) : (
                <div className="overflow-x-auto">
                  <table className="w-full text-left text-xs">
                    <thead>
                      <tr className="border-b border-slate-100 text-[11px] font-medium text-slate-500 dark:border-slate-800/80 dark:text-slate-400">
                        <th className="px-5 py-2.5">Narzędzie i komunikat</th>
                        <th className="px-3 py-2.5 text-right">Liczba</th>
                        <th className="px-5 py-2.5 text-right">Ostatnio</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100 dark:divide-slate-800/70">
                      {profile.topErrors.map((errItem, idx) => (
                        <tr
                          key={`${errItem.tool}-${idx}`}
                          className="hover:bg-slate-50/70 dark:hover:bg-slate-800/30"
                        >
                          <td className="px-5 py-2.5">
                            <div className="font-mono font-medium text-slate-800 dark:text-slate-200">
                              {errItem.tool}
                            </div>
                            <div className="mt-0.5 line-clamp-2 text-[11px] text-slate-500 dark:text-slate-400">
                              {errItem.message}
                            </div>
                          </td>
                          <td className="px-3 py-2.5 text-right font-mono font-semibold tabular-nums text-red-600 dark:text-red-400">
                            {errItem.count}
                          </td>
                          <td className="whitespace-nowrap px-5 py-2.5 text-right font-mono text-[11px] tabular-nums text-slate-500 dark:text-slate-400">
                            {formatTimestamp(errItem.lastAt)}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </div>
          </section>
        </>
      )}
    </div>
  )
}
