import { formatNumber, plural, __t, type CatalogKey } from '../lib/i18n'
import { formatTimestamp } from '../lib/api'

export interface KeyBudgetRowLike {
  tokenId: string
  label?: string | null
  role?: string | null
  configured?: boolean
  budget?: {
    period?: string
    limitTokens?: number | null
    limitUsd?: number | null
    limitCalls?: number | null
    warningPct?: number | null
    mode?: string
  } | null
  snapshot?: {
    period?: string
    mode?: string
    state?: 'ok' | 'warning' | 'stop' | string | null
    warningPct?: number | null
    usedTokens?: number | null
    limitTokens?: number | null
    remainingTokens?: number | null
    usedTokensPct?: number | null
    usedUsd?: number | null
    limitUsd?: number | null
    remainingUsd?: number | null
    usedUsdPct?: number | null
    calls?: number | null
    limitCalls?: number | null
    remainingCalls?: number | null
    usedCallsPct?: number | null
    usedPct?: number | null
    resetsAt?: string | null
    windowEnd?: string | null
    exceeded?: boolean | null
    exceededBy?: string | null
    blocked?: boolean | null
  } | null
}

export interface BudgetRejectionEntry {
  id?: string
  at?: string
  actor?: string
  actorRole?: string | null
  category?: string
  action?: string
  target?: string
  before?: unknown
  after?: unknown
  note?: string | null
}

interface Props {
  rows: KeyBudgetRowLike[]
  rejections?: BudgetRejectionEntry[] | null
  heading?: string
}

const STATE_STYLE: Record<string, { box: string; fill: string; labelKey: CatalogKey }> = {
  ok: { box: 'border-ok/60 bg-ok/20 text-ink', fill: 'bg-ph', labelKey: 'costs.budget.stateOk' },
  warning: { box: 'border-warn/60 bg-warn/20 text-ink', fill: 'bg-warn', labelKey: 'costs.budget.stateWarning' },
  stop: { box: 'border-danger/70 bg-danger/20 text-ink', fill: 'bg-danger', labelKey: 'costs.budget.stateStop' },
}

function formatUsd(value: number | null | undefined): string {
  if (typeof value !== 'number' || !Number.isFinite(value)) return '—'
  const rounded = Math.abs(value) >= 1 ? value.toFixed(2) : value.toFixed(6).replace(/0+$/, '').replace(/\.$/, '')
  return `$${rounded}`
}

function clampPct(value: number | null | undefined): number {
  if (typeof value !== 'number' || !Number.isFinite(value)) return 0
  return Math.max(0, Math.min(100, value))
}

function stateOf(row: KeyBudgetRowLike): string {
  const state = row.snapshot?.state
  if (state === 'stop' || row.snapshot?.blocked) return 'stop'
  if (state === 'warning') return 'warning'
  return 'ok'
}

interface DimensionView {
  key: 'tokens' | 'usd' | 'calls'
  labelKey: CatalogKey
  used: number | null | undefined
  limit: number | null | undefined
  remaining: number | null | undefined
  pct: number | null | undefined
  format: (value: number | null | undefined) => string
}

function dimensions(row: KeyBudgetRowLike): DimensionView[] {
  const snapshot = row.snapshot
  const budget = row.budget
  if (!snapshot) return []
  const list: DimensionView[] = []
  const limitTokens = snapshot.limitTokens ?? budget?.limitTokens ?? null
  const limitUsd = snapshot.limitUsd ?? budget?.limitUsd ?? null
  const limitCalls = snapshot.limitCalls ?? budget?.limitCalls ?? null
  if (limitTokens !== null) {
    list.push({
      key: 'tokens',
      labelKey: 'r591.budget.tokens',
      used: snapshot.usedTokens,
      limit: limitTokens,
      remaining: snapshot.remainingTokens,
      pct: snapshot.usedTokensPct,
      format: (value) => (typeof value === 'number' && Number.isFinite(value) ? formatNumber(value) : '—'),
    })
  }
  if (limitUsd !== null) {
    list.push({
      key: 'usd',
      labelKey: 'r591.budget.usd',
      used: snapshot.usedUsd,
      limit: limitUsd,
      remaining: snapshot.remainingUsd,
      pct: snapshot.usedUsdPct,
      format: formatUsd,
    })
  }
  if (limitCalls !== null) {
    list.push({
      key: 'calls',
      labelKey: 'r591.budget.calls',
      used: snapshot.calls,
      limit: limitCalls,
      remaining: snapshot.remainingCalls,
      pct: snapshot.usedCallsPct,
      format: (value) => (typeof value === 'number' && Number.isFinite(value) ? formatNumber(value) : '—'),
    })
  }
  return list
}

function policyFromRejection(entry: BudgetRejectionEntry): Record<string, unknown> | null {
  if (!entry.after || typeof entry.after !== 'object') return null
  const after = entry.after as Record<string, unknown>
  const policy = after.policy
  return policy && typeof policy === 'object' ? (policy as Record<string, unknown>) : null
}

function rejectionValue(after: unknown, key: string): unknown {
  if (!after || typeof after !== 'object') return undefined
  return (after as Record<string, unknown>)[key]
}

const PERIOD_KEYS: Record<string, CatalogKey> = {
  day: 'costs.tokenBudgets.period.day',
  week: 'costs.tokenBudgets.period.week',
  month: 'costs.tokenBudgets.period.month',
}

const MODE_KEYS: Record<string, CatalogKey> = {
  enforce: 'costs.tokenBudgets.mode.enforce',
  report: 'costs.tokenBudgets.mode.report',
  'log-only': 'costs.tokenBudgets.mode.log-only',
}

const LIMIT_KEYS: Record<string, CatalogKey> = {
  calls: 'r591.budget.policy.calls',
  tokens: 'r591.budget.policy.tokens',
  usd: 'r591.budget.policy.usd',
}

function enumLabel(keys: Record<string, CatalogKey>, value: string): string {
  const key = keys[value]
  if (!key) return value
  try {
    return __t(key)
  } catch {
    return value
  }
}

function formatLimitValue(value: string): string {
  return value.replace(/\s+(?:calls?|tokens?|usd)\b\.?$/i, '').trim()
}

function formatPolicy(policy: Record<string, unknown> | null): string {
  if (!policy) return '—'
  const parts: string[] = []
  const limitCalls = policy.limitCalls
  const limitTokens = policy.limitTokens
  const limitUsd = policy.limitUsd
  if (typeof limitCalls === 'number') parts.push(`${__t('r591.budget.policy.calls')} ${formatNumber(limitCalls)}`)
  if (typeof limitTokens === 'number') parts.push(`${__t('r591.budget.policy.tokens')} ${formatNumber(limitTokens)}`)
  if (typeof limitUsd === 'number') parts.push(`${__t('r591.budget.policy.usd')} ${formatUsd(limitUsd)}`)
  const period = typeof policy.period === 'string' ? policy.period : 'day'
  const mode = typeof policy.mode === 'string' ? policy.mode : 'enforce'
  parts.push(`${__t('r591.budget.policy.period')} ${enumLabel(PERIOD_KEYS, period)}`)
  parts.push(`${__t('r591.budget.policy.mode')} ${enumLabel(MODE_KEYS, mode)}`)
  if (typeof policy.warningPct === 'number') {
    parts.push(`${__t('r591.budget.policy.warning')} ${formatNumber(policy.warningPct)}%`)
  }
  return parts.join(' · ')
}

export function KeyBudgetUsagePanel({ rows, rejections, heading }: Props) {
  const configuredCount = rows.filter((row) => row.configured || row.budget || row.snapshot).length
  const rejectionRows = (rejections ?? []).slice(0, 12)
  return (
    <section
      data-key-budget-panel
      aria-label={__t('r591.budget.title')}
      className="rounded-lg border border-line bg-raised/40 p-4 font-mono text-xs text-ink space-y-4"
    >
      <div className="flex flex-wrap items-baseline justify-between gap-2 border-b border-line pb-2">
        <div className="space-y-1">
          <h3 className="text-micro font-semibold uppercase tracking-widest text-accent">
            {heading ?? `> ${__t('r591.budget.title')}`}
          </h3>
          <p className="text-[11px] text-muted-ink">{__t('r591.budget.subtitle')}</p>
        </div>
        <span data-key-budget-count className="text-[11px] tabular-nums text-muted-ink">
          {plural('r591.budget.keys', configuredCount)}
        </span>
      </div>

      {rows.length === 0 ? (
        <p data-key-budget-empty className="text-muted-ink">
          {__t('r591.budget.empty')}
        </p>
      ) : (
        <div className="space-y-3">
          {rows.map((row) => {
            const snapshot = row.snapshot
            const state = stateOf(row)
            const meta = STATE_STYLE[state] ?? STATE_STYLE.ok!
            const dims = dimensions(row)
            const warningPct = snapshot?.warningPct ?? row.budget?.warningPct ?? 80
            const resetsAt = snapshot?.resetsAt ?? snapshot?.windowEnd ?? null
            const shownLabel = row.label?.trim() || row.tokenId
            const period = snapshot?.period ?? row.budget?.period ?? 'day'
            const mode = snapshot?.mode ?? row.budget?.mode ?? 'report'
            return (
              <article
                key={row.tokenId}
                data-key-budget-row={row.tokenId}
                title={
                  !row.configured && !snapshot
                    ? `${__t('costs.tokenBudgets.noBudget')}: ${__t('costs.tokenBudgets.noBudgetHint')} (${__t('costs.tokenBudgets.unlimited')})`
                    : undefined
                }
                className="rounded-md border border-line bg-surface p-3 space-y-2.5"
              >
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="min-w-0">
                    <span className="font-semibold text-ink">{shownLabel}</span>
                    <span className="ml-2 text-[10px] text-muted-ink">{row.tokenId}</span>
                  </div>
                  <span
                    data-key-budget-state={state}
                    className={`rounded border px-2 py-0.5 text-[10px] uppercase tracking-wide ${meta.box}`}
                  >
                    {row.configured || snapshot ? __t(meta.labelKey) : __t('r591.budget.noBudget')}
                  </span>
                </div>

                {!snapshot || dims.length === 0 ? (
                  <p data-key-budget-unlimited className="text-[11px] text-muted-ink">
                    {__t('r591.budget.noBudgetHint')}
                    {snapshot && snapshot.limitCalls === null && typeof snapshot.calls === 'number' && (
                      <span> · {__t('costs.tokenBudgets.usedCallsNoLimit', { used: formatNumber(snapshot.calls) })}</span>
                    )}
                  </p>
                ) : (
                  <div className="space-y-2.5">
                    {dims.map((dim) => {
                      const pct = clampPct(dim.pct)
                      return (
                        <div
                          key={dim.key}
                          data-key-budget-bar={dim.key}
                          title={
                            dim.key === 'calls'
                              ? `${__t('costs.tokenBudgets.callsLabel')}: ${__t('costs.tokenBudgets.usedCalls', { used: dim.format(dim.used), limit: dim.format(dim.limit), pct: Math.round(pct) })} · ${__t('costs.tokenBudgets.remainingCalls', { remaining: dim.format(dim.remaining) })}`
                              : undefined
                          }
                          className="space-y-1"
                        >
                          <div className="flex flex-wrap items-baseline justify-between gap-2">
                            <span className="text-[11px] uppercase tracking-wide text-muted-ink">
                              {__t(dim.labelKey)}
                            </span>
                            <span
                              data-key-budget-remaining
                              className="text-[11px] tabular-nums text-ink"
                            >
                              {__t('r591.budget.remaining', { remaining: dim.format(dim.remaining) })}
                            </span>
                          </div>
                          <div
                            role="progressbar"
                            aria-valuemin={0}
                            aria-valuemax={100}
                            aria-valuenow={Math.round(pct)}
                            aria-label={`${shownLabel} ${__t(dim.labelKey)}`}
                            className="relative h-2 w-full overflow-hidden rounded border border-line bg-raised"
                          >
                            <div
                              data-key-budget-fill={dim.key}
                              className={`h-full ${meta.fill}`}
                              style={{ width: `${pct}%` }}
                            />
                            <span
                              data-key-budget-warning-marker={clampPct(warningPct)}
                              aria-hidden="true"
                              className="absolute top-0 h-full w-px bg-ink/70"
                              style={{ left: `${clampPct(warningPct)}%` }}
                            />
                          </div>
                          <div className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-0.5 text-[10px] tabular-nums text-muted-ink">
                            <span>
                              {__t('r591.budget.used', {
                                used: dim.format(dim.used),
                                limit: dim.format(dim.limit),
                                pct: Math.round(pct),
                              })}
                            </span>
                            <span data-key-budget-warning={warningPct}>
                              {__t('r591.budget.warningAt', { pct: formatNumber(warningPct) })}
                            </span>
                          </div>
                        </div>
                      )
                    })}
                    <div className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-0.5 border-t border-line pt-1.5 text-[10px] text-muted-ink">
                      <span data-key-budget-resets={resetsAt ?? ''}>
                        {resetsAt
                          ? __t('r591.budget.renewsAt', { when: formatTimestamp(resetsAt) })
                          : __t('r591.budget.noRenewal')}
                      </span>
                      <span>
                        {__t('r591.budget.periodMode', {
                          period: enumLabel(PERIOD_KEYS, period),
                          mode: enumLabel(MODE_KEYS, mode),
                        })}
                      </span>
                    </div>
                  </div>
                )}
              </article>
            )
          })}
        </div>
      )}

      <div data-key-budget-rejections className="rounded-md border border-line bg-surface p-3 space-y-2">
        <div className="flex flex-wrap items-baseline justify-between gap-2">
          <span className="text-[10px] font-semibold uppercase tracking-widest text-muted-ink">
            {__t('r591.budget.rejections')}
          </span>
          <span data-key-budget-rejections-count className="text-[10px] tabular-nums text-muted-ink">
            {plural('r591.budget.rejections.count', rejectionRows.length)}
          </span>
        </div>
        {rejectionRows.length === 0 ? (
          <p data-key-budget-rejections-empty className="text-[11px] text-muted-ink">
            {__t('r591.budget.rejections.empty')}
          </p>
        ) : (
          <ul className="space-y-1.5">
            {rejectionRows.map((entry, index) => {
              const after = entry.after
              const policy = policyFromRejection(entry)
              const tool = String(rejectionValue(after, 'tool') ?? '—')
              const rawLimit = String(rejectionValue(after, 'limit') ?? '')
              const limit = rawLimit ? enumLabel(LIMIT_KEYS, rawLimit) : '—'
              const limitValue = formatLimitValue(String(rejectionValue(after, 'limitValue') ?? ''))
              const resetsAt = typeof rejectionValue(after, 'resetsAt') === 'string'
                ? String(rejectionValue(after, 'resetsAt'))
                : null
              return (
                <li
                  key={entry.id ?? `${entry.at ?? 'rejection'}-${index}`}
                  data-key-budget-rejection
                  className="border-l-2 border-danger/60 pl-2 text-[11px] leading-relaxed"
                >
                  <div className="flex flex-wrap items-baseline gap-x-2 gap-y-0.5">
                    <time dateTime={entry.at ?? undefined} className="tabular-nums text-muted-ink">
                      {entry.at ? formatTimestamp(entry.at) : '—'}
                    </time>
                    <span className="text-ink">{entry.actor ?? '—'}</span>
                    <span className="text-danger">[{__t('r591.budget.rejection.action')}]</span>
                    <span className="break-all text-ink">{entry.target ?? '—'}</span>
                  </div>
                  <div className="break-words text-muted-ink">
                    {__t('r591.budget.rejection.meta', {
                      tool,
                      limit: limitValue ? `${limit} (${limitValue})` : limit,
                      policy: formatPolicy(policy),
                      when: resetsAt ? formatTimestamp(resetsAt) : '—',
                    })}
                  </div>
                </li>
              )
            })}
          </ul>
        )}
      </div>
    </section>
  )
}
