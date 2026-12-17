import { __t } from '../lib/i18n'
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

const SKILL_PALETTE = ['var(--chart-2)', 'var(--chart-2)', 'var(--chart-4)', 'var(--chart-6)']

function statusMeta(status: AgentHealthProfile['status']): {
  label: string
  dotClass: string
  textClass: string
} {
  switch (status) {
    case 'healthy':
      return {
        label: __t('nominalny-38rone'),
        dotClass: 'bg-ok',
        textClass: 'text-ok',
      }
    case 'degraded':
      return {
        label: __t('ostrzezenie-siq869'),
        dotClass: 'bg-warn',
        textClass: 'text-warn',
      }
    case 'critical':
      return {
        label: __t('krytyczny-w0haow'),
        dotClass: 'bg-danger',
        textClass: 'text-danger',
      }
    default:
      return {
        label: __t('bezczynny-iatqh9'),
        dotClass: 'bg-raised',
        textClass: 'text-muted-ink',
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
      setError(err instanceof Error ? err.message : __t('nie-udalo-sie-pobrac-danych-aip7v9'))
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
        label: __t('skutecznosc-ryd0mn'),
        color: 'var(--chart-3)',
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
        label: __t('bledy-dzien-67sjtq'),
        color: 'var(--chart-5)',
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
        label: __t('wszystkie-skille-3hkbgc'),
        color: 'var(--chart-1)',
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
          <h2 className="text-lg font-semibold tracking-tight text-ink">
            {__t('health-dashboard-agentow-qfl9ak')}</h2>
          <p className="mt-1 text-xs text-muted-ink">
            {__t('skutecznosc-czestotliwosc-bledow-i-statystyki-j7x6gh')}{' '}{days} {__t('dni-jk5euk')}{' '}</p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <div
            className="inline-flex rounded-md border border-line bg-surface p-0.5"
            role="group"
            aria-label={__t('zakres-czasu-hsytrx')}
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
                      ? 'bg-accent font-medium text-on-accent'
                      : 'text-ink hover:text-ink'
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
            className="inline-flex items-center gap-1.5 rounded-md border border-line bg-surface px-3 py-1.5 text-xs font-medium text-ink hover:bg-raised disabled:grayscale disabled:cursor-not-allowed cursor-pointer"
          >
            <RefreshCw className={`h-3.5 w-3.5 ${loading ? 'animate-spin' : ''}`} />
            {__t('odswiez-rx68qi')}{' '}</button>
        </div>
      </div>

      {/* Individual Agent Selector Strip */}
      <section className="rounded-lg border border-line bg-surface p-4">
        <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2 text-xs font-medium text-ink">
            <Users className="h-3.5 w-3.5 text-muted-ink" />
            <span>{__t('wybierz-agenta-6nu8m1')}</span>
            <span className="font-mono tabular-nums text-muted-ink">
              · {data?.agents.length ?? 0} {__t('wykrytych-7y7rnj')}{' '}</span>
          </div>
          {profile && (
            <div className="flex items-center gap-2 text-xs">
              <span className={`inline-block h-2 w-2 rounded-full ${statusInfo.dotClass}`} />
              <span className={`font-medium ${statusInfo.textClass}`}>{__t('status-k6dje7')}{' '}{statusInfo.label}</span>
              <span className="text-muted-ink">·</span>
              <span className="font-mono text-xs tabular-nums text-muted-ink">
                {__t('aktywne-dni-ep9osv')}{' '}{activeDaysCount}/{days}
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
                ? 'border-accent bg-accent/10 text-accent'
                : 'border-line bg-raised/60 text-ink hover:border-line'
            }`}
          >
            <div className="text-xs font-semibold">{__t('wszyscy-agenci-ycxwk6')}</div>
            <div className="mt-0.5 font-mono text-xs tabular-nums text-muted-ink">
              {__t('r130.aggregate', { days })}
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
                    ? 'border-accent bg-accent/10 text-accent'
                    : 'border-line bg-raised/60 text-ink hover:border-line'
                }`}
              >
                <div className="flex items-center gap-1.5 text-xs font-semibold">
                  <span className={`inline-block h-1.5 w-1.5 rounded-full ${st.dotClass}`} />
                  <span className="max-w-[160px] truncate">{ag.agent}</span>
                </div>
                <div className="mt-0.5 font-mono text-xs tabular-nums text-muted-ink">
                  {ag.totalCalls} {__t('wyw-ws384l')}{' '}{ag.successRate !== null ? `${ag.successRate}%` : '—'} · {ag.errorCount} {__t('bled-npjz7e')}{' '}</div>
              </button>
            )
          })}
        </div>
      </section>

      {error && (
        <div className="flex items-center justify-between gap-3 rounded-lg border border-danger-soft bg-danger-soft/70 px-4 py-3 text-xs text-ink">
          <span>{error}</span>
          <button
            type="button"
            onClick={() => void fetchHealth()}
            className="rounded border border-danger px-2.5 py-1 font-medium hover:bg-danger-soft cursor-pointer"
          >
            {__t('ponow-2u6en8')}</button>
        </div>
      )}

      {/* Loading Skeleton */}
      {loading && !profile && (
        <div className="space-y-4">
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4">
            {[0, 1, 2, 3].map((i) => (
              <div
                key={i}
                className="h-28 animate-pulse rounded-lg border border-line bg-surface p-4"
              />
            ))}
          </div>
          <div className="grid grid-cols-1 gap-4 xl:grid-cols-2">
            <div className="h-72 animate-pulse rounded-lg border border-line bg-surface" />
            <div className="h-72 animate-pulse rounded-lg border border-line bg-surface" />
          </div>
        </div>
      )}

      {profile && (
        <>
          {/* 4-Column KPI Strip */}
          <section className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4">
            <div className="rounded-lg border border-line bg-surface p-4">
              <div className="flex items-center justify-between text-xs text-muted-ink">
                <span>{__t('skutecznosc-jh4pn5')}{days}d)</span>
                <Activity className="h-3.5 w-3.5 text-ok" />
              </div>
              <div className="mt-2 flex items-baseline justify-between gap-2">
                <span className="font-mono text-2xl font-semibold tracking-tight tabular-nums text-ink">
                  {profile.successRate !== null ? `${profile.successRate.toFixed(1)}%` : '—'}
                </span>
                <span className={`text-xs font-medium ${statusInfo.textClass}`}>{statusInfo.label}</span>
              </div>
              <p className="mt-2 font-mono text-xs tabular-nums text-muted-ink">
                {formatNumber(profile.okCalls)} {__t('r130.ok')} · {formatNumber(profile.totalCalls)} {__t('wywolan-wojuxi')}{' '}</p>
            </div>

            <div className="rounded-lg border border-line bg-surface p-4">
              <div className="flex items-center justify-between text-xs text-muted-ink">
                <span>{__t('czestotliwosc-bledow-0pd537')}</span>
                <AlertTriangle className="h-3.5 w-3.5 text-danger" />
              </div>
              <div className="mt-2 flex items-baseline justify-between gap-2">
                <span className="font-mono text-2xl font-semibold tracking-tight tabular-nums text-ink">
                  {profile.errorsPerDay.toFixed(2)}
                  <span className="ml-1 text-xs font-normal text-muted-ink">{__t('dzien-7irqoa')}</span>
                </span>
                <span
                  className={`font-mono text-xs font-medium tabular-nums ${
                    profile.errorCount > 0
                      ? 'text-danger'
                      : 'text-ok'
                  }`}
                >
                  {profile.errorRate.toFixed(1)}%
                </span>
              </div>
              <p className="mt-2 font-mono text-xs tabular-nums text-muted-ink">
                {formatNumber(profile.errorCount)} {__t('bledow-lacznie-mcdr3f')}{' '}{profile.topErrors.length} {__t('unikalnych-wzorcow-2te5ty')}{' '}</p>
            </div>

            <div className="rounded-lg border border-line bg-surface p-4">
              <div className="flex items-center justify-between text-xs text-muted-ink">
                <span>{__t('uzycie-skilli-ay8h7a')}</span>
                <Sparkles className="h-3.5 w-3.5 text-accent" />
              </div>
              <div className="mt-2 flex items-baseline justify-between gap-2">
                <span className="font-mono text-2xl font-semibold tracking-tight tabular-nums text-ink">
                  {formatNumber(profile.skillUsageTotal)}
                </span>
                <span className="font-mono text-xs tabular-nums text-muted-ink">
                  {profile.uniqueSkillsUsed} {__t('unikalnych-v8xedt')}{' '}</span>
              </div>
              <p className="mt-2 break-words font-mono text-xs tabular-nums text-muted-ink">
                {profile.skillUsage[0]
                  ? __t('r130.topModel', { model: profile.skillUsage[0].skill, count: profile.skillUsage[0].count })
                  : __t('brak-zarejestrowanych-uzyc-skilli-87h683')}
              </p>
            </div>

            <div className="rounded-lg border border-line bg-surface p-4">
              <div className="flex items-center justify-between text-xs text-muted-ink">
                <span>{__t('latencja-i-aktywnosc-l34ts1')}</span>
                <Timer className="h-3.5 w-3.5 text-muted-ink" />
              </div>
              <div className="mt-2 flex items-baseline justify-between gap-2">
                <span className="font-mono text-2xl font-semibold tracking-tight tabular-nums text-ink">
                  {formatNumber(profile.avgLatencyMs)}
                  <span className="ml-1 text-xs font-normal text-muted-ink">ms</span>
                </span>
                <span className="font-mono text-xs tabular-nums text-muted-ink">
                  P95 {formatNumber(profile.p95LatencyMs)}ms
                </span>
              </div>
              <p className="mt-2 font-mono text-xs tabular-nums text-muted-ink">
                {formatNumber(profile.totalTokens)} tok · {profile.sessionsCount} {__t('sesji-2yrnii')}{' '}{profile.runsCount} runs
              </p>
            </div>
          </section>

          {/* Primary D3 Line Charts: Success Rate & Error Frequency */}
          <section className="grid grid-cols-1 gap-4 xl:grid-cols-2">
            <div className="rounded-lg border border-line bg-surface p-5">
              <div className="mb-4 flex flex-wrap items-start justify-between gap-2">
                <div>
                  <h3 className="text-sm font-semibold text-ink">
                    {__t('skutecznosc-agenta-success-rate-c9v2nn')}</h3>
                  <p className="mt-0.5 text-xs text-muted-ink">
                    {__t('dzienny-procent-wywolan-zakonczonych-statusem-ymmi5d')}{' '}{days} {__t('ui.daysSuffix')}
                  </p>
                </div>
                <span className="font-mono text-xs tabular-nums text-muted-ink">
                  {__t('cel-slo-95-dog4ae')}</span>
              </div>
              <D3LineChart
                series={successRateSeries}
                yDomain={[0, 100]}
                formatValue={(v) => `${v.toFixed(1)}%`}
                formatYAxis={(v) => `${Math.round(v)}%`}
                referenceLine={{ value: 95, label: __t('cel-95-tpd43q'), color: 'var(--muted)' }}
                emptyLabel={__t('brak-zarejestrowanych-wywolan-w-wybranym-3wr8fz')}
                ariaLabel={__t('wykres-skutecznosci-agenta-0-z-9munbg', { 0: profile.agent, 1: days })}
              />
            </div>

            <div className="rounded-lg border border-line bg-surface p-5">
              <div className="mb-4 flex flex-wrap items-start justify-between gap-2">
                <div>
                  <h3 className="text-sm font-semibold text-ink">
                    {__t('czestotliwosc-bledow-error-frequency-lk21ng')}</h3>
                  <p className="mt-0.5 text-xs text-muted-ink">
                    {__t('dzienna-liczba-bledow-narzedzi-i-har84y')}{' '}{days} {__t('ui.daysSuffix')}
                  </p>
                </div>
                <span className="font-mono text-xs tabular-nums text-muted-ink">
                  {__t('lacznie-yr1ad4')}{' '}{formatNumber(profile.errorCount)}
                </span>
              </div>
              <D3LineChart
                series={errorFrequencySeries}
                yIntegerOnly
                formatValue={(v) => __t('0-bled-l96g7s', { 0: Math.round(v) })}
                formatYAxis={(v) => String(Math.round(v))}
                emptyLabel={__t('brak-bledow-w-wybranym-okresie-5wna5w')}
                ariaLabel={__t('wykres-czestotliwosci-bledow-agenta-0-o9k6g4', { 0: profile.agent, 1: days })}
              />
            </div>
          </section>

          {/* Full-width Multi-Series D3 Line Chart: Skill Usage Statistics */}
          <section className="rounded-lg border border-line bg-surface p-5">
            <div className="mb-4 flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
              <div>
                <h3 className="text-sm font-semibold text-ink">
                  {__t('statystyki-uzycia-skilli-skill-usage-4dsguv')}</h3>
                <p className="mt-0.5 text-xs text-muted-ink">
                  {__t('dzienna-liczba-wywolan-wszystkich-skilli-b9lgma')}{days} {__t('dni-7kw445')}{' '}</p>
              </div>
              <div className="flex flex-wrap items-center gap-x-4 gap-y-1.5 text-xs text-ink">
                {skillUsageSeries.map((s) => (
                  <span key={s.id} className="inline-flex items-center gap-1.5">
                    <span
                      className="inline-block h-2 w-2 rounded-full"
                      style={{ backgroundColor: s.color }}
                    />
                    <span title={s.label} className="max-w-[200px] truncate font-mono">{s.label}</span>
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
              emptyLabel={__t('brak-zarejestrowanych-wywolan-skilli-w-la1l7d')}
              ariaLabel={__t('wykres-statystyk-uzycia-skilli-agenta-sqyl2m', { 0: profile.agent, 1: days })}
            />
          </section>

          {/* Detail Tables: Skill Usage Breakdown & Top Error Signatures */}
          <section className="grid grid-cols-1 gap-4 lg:grid-cols-2">
            <div className="rounded-lg border border-line bg-surface">
              <div className="flex items-center justify-between border-b border-line px-5 py-3.5">
                <div>
                  <h3 className="text-sm font-semibold text-ink">
                    {__t('zestawienie-skilli-41iidx')}</h3>
                  <p className="text-xs text-muted-ink">
                    {__t('udzial-i-niezawodnosc-poszczegolnych-skilli-9uyy19')}</p>
                </div>
                <button
                  type="button"
                  onClick={() => onNavigate('skills')}
                  className="inline-flex items-center gap-1 text-xs font-medium text-accent hover:text-accent cursor-pointer"
                >
                  <span>{__t('skille-fg2dhl')}</span>
                  <ArrowUpRight className="h-3.5 w-3.5" />
                </button>
              </div>

              {profile.skillUsage.length === 0 ? (
                <div className="px-5 py-10 text-center">
                  <p className="text-xs text-muted-ink">
                    {__t('ten-agent-nie-wywolal-jeszcze-l1rx4w')}{' '}{days} {__t('ui.daysSuffix')}
                  </p>
                  <button
                    type="button"
                    onClick={() => onNavigate('dojo')}
                    className="mt-3 rounded-md border border-line px-3 py-1.5 text-xs font-medium text-ink hover:bg-raised cursor-pointer"
                  >
                    {__t('uruchom-zadanie-w-poligonie-o307dp')}</button>
                </div>
              ) : (
                <div tabIndex={0} className="overflow-x-auto">
                  <table className="w-full text-left text-xs">
                    <thead>
                      <tr className="border-b border-line text-xs font-medium text-muted-ink">
                        <th className="px-5 py-2.5">{__t('skills.table.skill')}</th>
                        <th className="px-3 py-2.5 text-right">{__t('uzycia-daw6ii')}</th>
                        <th className="px-3 py-2.5 text-right">{__t('ok-blad-ttts87')}</th>
                        <th className="px-3 py-2.5 text-right">{__t('skutecznosc-4xhu35')}</th>
                        <th className="px-5 py-2.5 text-right">{__t('ostatnio-vbuwny')}</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-line">
                      {profile.skillUsage.map((sk) => {
                        const rate = sk.count > 0 ? Math.round((sk.successCount / sk.count) * 1000) / 10 : 100
                        return (
                          <tr key={sk.skill} className="hover:bg-raised/70">
                            <td className="max-w-[200px] truncate px-5 py-2.5 font-mono font-medium text-ink">
                              {sk.skill}
                            </td>
                            <td className="px-3 py-2.5 text-right font-mono tabular-nums text-ink">
                              {sk.count}
                            </td>
                            <td className="px-3 py-2.5 text-right font-mono tabular-nums text-muted-ink">
                              <span className="text-ok">{sk.successCount}</span>
                              {' / '}
                              <span className={sk.errorCount > 0 ? 'text-danger' : ''}>
                                {sk.errorCount}
                              </span>
                            </td>
                            <td className="px-3 py-2.5 text-right font-mono tabular-nums text-ink">
                              {rate.toFixed(1)}%
                            </td>
                            <td className="px-5 py-2.5 text-right font-mono text-xs tabular-nums text-muted-ink">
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

            <div className="rounded-lg border border-line bg-surface">
              <div className="flex items-center justify-between border-b border-line px-5 py-3.5">
                <div>
                  <h3 className="text-sm font-semibold text-ink">
                    {__t('najczestsze-bledy-narzedzi-3zgdbo')}</h3>
                  <p className="text-xs text-muted-ink">
                    {__t('zgrupowane-sygnatury-bledow-z-okresu-w77hfl')}{' '}{days} {__t('dni-mxs1fu')}{' '}</p>
                </div>
                <button
                  type="button"
                  onClick={() => onNavigate('reflections')}
                  className="inline-flex items-center gap-1 text-xs font-medium text-accent hover:text-accent cursor-pointer"
                >
                  <span>{__t('refleksja-i-slady-qiei8b')}</span>
                  <ArrowUpRight className="h-3.5 w-3.5" />
                </button>
              </div>

              {profile.topErrors.length === 0 ? (
                <div className="px-5 py-10 text-center">
                  <p className="text-xs text-muted-ink">
                    {__t('brak-bledow-dla-wybranego-agenta-i09tyl')}{' '}{days} {__t('ui.daysSuffix')}
                  </p>
                  {profile.lastActiveAt && (
                    <p className="mt-1 font-mono text-xs tabular-nums text-muted-ink">
                      {__t('ostatnia-aktywnosc-c3vm59')}{' '}{formatTimestamp(profile.lastActiveAt)}
                    </p>
                  )}
                </div>
              ) : (
                <div tabIndex={0} className="overflow-x-auto">
                  <table className="w-full text-left text-xs">
                    <thead>
                      <tr className="border-b border-line text-xs font-medium text-muted-ink">
                        <th className="px-5 py-2.5">{__t('narzedzie-i-komunikat-ddsulj')}</th>
                        <th className="px-3 py-2.5 text-right">{__t('liczba-apl0j6')}</th>
                        <th className="px-5 py-2.5 text-right">{__t('ostatnio-vbuwny')}</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-line">
                      {profile.topErrors.map((errItem, idx) => (
                        <tr
                          key={`${errItem.tool}-${idx}`}
                          className="hover:bg-raised/70"
                        >
                          <td className="px-5 py-2.5">
                            <div className="font-mono font-medium text-ink">
                              {errItem.tool}
                            </div>
                            <div className="mt-0.5 line-clamp-2 text-xs text-muted-ink">
                              {errItem.message}
                            </div>
                          </td>
                          <td className="px-3 py-2.5 text-right font-mono font-semibold tabular-nums text-danger">
                            {errItem.count}
                          </td>
                          <td className="whitespace-nowrap px-5 py-2.5 text-right font-mono text-xs tabular-nums text-muted-ink">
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
