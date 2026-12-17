import { RefreshCw, GraduationCap } from 'lucide-react'
import { useCallback, useEffect, useState } from 'react'

import { apiRequest, formatTimestamp } from '../lib/api'
import { __t, formatNumber, formatPercent } from '../lib/i18n'
import {
  USAGE_LEARNING_REPORT,
  USAGE_LEARNING_REPORT_GENERATED_AT,
  type UsageLearningControlRow,
} from '../lib/usage-learning-report'
import {
  summarizeLiveUsage,
  type UsageFailureKind,
  type UsageLearningApiResponse,
  type UsageLearningLiveSummary,
} from '../lib/usage-learning'

function roleLabel(role: UsageLearningControlRow['role']): string {
  if (role === 'measurement') return __t('learning.role.measurement')
  if (role === 'tuning') return __t('learning.role.tuning')
  return __t('learning.role.other')
}

function chunkLabel(chunk: number, queries: number): string {
  return __t('learning.sim.chunk', { chunk, queries: formatNumber(queries) })
}

function chunkHits(chunk: number, hits: number, queries: number): string {
  return __t('learning.sim.chunkHits', {
    hits: formatNumber(hits),
    queries: formatNumber(queries),
    chunk,
  })
}

function LiveSwitch({ summary }: { summary: UsageLearningLiveSummary }) {
  return (
    <div className="border border-line bg-surface p-4">
      <div className="flex flex-wrap items-center gap-3">
        <span id="learning-switch-label" className="text-sm font-semibold text-ink">
          {__t('learning.live.switchLabel')}
        </span>
        <button
          type="button"
          role="switch"
          aria-checked={summary.enabled}
          aria-labelledby="learning-switch-label"
          disabled
          className={`inline-flex h-6 w-11 shrink-0 items-center rounded-full border p-0.5 ${
            summary.enabled ? 'justify-end border-accent bg-accent' : 'justify-start border-line bg-raised'
          }`}
        >
          <span
            className={`block h-4 w-4 rounded-full ${summary.enabled ? 'bg-void' : 'bg-muted-ink'}`}
            aria-hidden="true"
          />
        </button>
        <span className="font-mono text-xs font-semibold text-ink">
          {summary.enabled ? __t('learning.live.switchOn') : __t('learning.live.switchOff')}
        </span>
      </div>
      <p className="mt-2 text-xs text-muted-ink">{__t('learning.live.switchReadOnly')}</p>
      <p className="mt-1 text-xs text-muted-ink">
        {summary.rankingEnabled ? __t('learning.live.rankingOn') : __t('learning.live.rankingOff')}
      </p>
    </div>
  )
}

function failureKindLabel(kind: UsageFailureKind): string {
  if (kind === 'unknown_tool') return __t('learning.failures.kind.unknown_tool')
  if (kind === 'invalid_arguments') return __t('learning.failures.kind.invalid_arguments')
  if (kind === 'missing_field') return __t('learning.failures.kind.missing_field')
  return __t('learning.failures.kind.wrong_type')
}

function ServerBadge() {
  return (
    <span className="border border-line bg-raised px-1.5 py-0.5 font-mono text-[11px] font-semibold uppercase tracking-wide text-ink">
      {__t('learning.server.badge')}
    </span>
  )
}

function TransitionsSection({ summary }: { summary: UsageLearningLiveSummary }) {
  const transitions = summary.transitions
  const hasPairs = Boolean(transitions && transitions.pairs.length > 0)
  return (
    <section className="border border-line bg-surface p-4" aria-labelledby="learning-transitions-heading">
      <div className="flex flex-wrap items-center gap-2">
        <h3 id="learning-transitions-heading" className="min-w-0 text-sm font-semibold text-ink">
          {__t('learning.transitions.title')}
        </h3>
        <ServerBadge />
      </div>
      <p className="mt-1 text-xs text-muted-ink">{__t('learning.transitions.help')}</p>

      {!summary.enabled ? (
        <div className="mt-3 border border-line bg-raised p-3">
          <p className="text-xs text-ink">{__t('learning.transitions.disabled')}</p>
        </div>
      ) : !hasPairs || !transitions ? (
        <div className="mt-3 border border-line bg-raised p-3">
          <h4 className="text-sm font-semibold text-ink">{__t('learning.transitions.emptyTitle')}</h4>
          <p className="mt-1 text-xs text-ink">{__t('learning.transitions.emptyHelp')}</p>
        </div>
      ) : (
        <div className="mt-3 space-y-4">
          {!transitions.hint.enabled && (
            <p className="text-xs text-muted-ink">{__t('learning.transitions.hintsOff')}</p>
          )}

          <div>
            <h4 className="text-sm font-semibold text-ink">{__t('learning.transitions.hintTitle')}</h4>
            <p className="mt-1 text-xs text-muted-ink">{__t('learning.transitions.hintHelp')}</p>
            <dl className="mt-3 grid grid-cols-2 gap-2 sm:grid-cols-3 lg:grid-cols-6">
              <div className="min-w-0 border border-line bg-raised p-2.5">
                <dt className="text-[11px] text-muted-ink">{__t('learning.transitions.shown')}</dt>
                <dd className="mt-1 font-mono text-lg font-semibold tabular-nums text-ink">
                  {formatNumber(transitions.hint.shown)}
                </dd>
              </div>
              <div className="min-w-0 border border-line bg-raised p-2.5">
                <dt className="text-[11px] text-muted-ink">{__t('learning.transitions.followed')}</dt>
                <dd className="mt-1 font-mono text-lg font-semibold tabular-nums text-ink">
                  {formatNumber(transitions.hint.followed)}
                </dd>
              </div>
              <div className="min-w-0 border border-line bg-raised p-2.5">
                <dt className="text-[11px] text-muted-ink">{__t('learning.transitions.missed')}</dt>
                <dd className="mt-1 font-mono text-lg font-semibold tabular-nums text-ink">
                  {formatNumber(transitions.hint.missed)}
                </dd>
              </div>
              <div className="min-w-0 border border-line bg-raised p-2.5">
                <dt className="text-[11px] text-muted-ink">{__t('learning.transitions.expired')}</dt>
                <dd className="mt-1 font-mono text-lg font-semibold tabular-nums text-ink">
                  {formatNumber(transitions.hint.expired)}
                </dd>
              </div>
              <div className="min-w-0 border border-line bg-raised p-2.5">
                <dt className="text-[11px] text-muted-ink">{__t('learning.transitions.followedRate')}</dt>
                <dd className="mt-1 font-mono text-lg font-semibold tabular-nums text-ink">
                  {formatPercent(transitions.hint.followedRate, 1)}
                </dd>
              </div>
              <div className="min-w-0 border border-line bg-raised p-2.5">
                <dt className="text-[11px] text-muted-ink">{__t('learning.transitions.stepsSaved')}</dt>
                <dd className="mt-1 font-mono text-lg font-semibold tabular-nums text-ink">
                  {formatNumber(transitions.hint.estimatedStepsSaved)}
                </dd>
              </div>
            </dl>
            <p className="mt-1 text-[11px] text-muted-ink">{__t('learning.transitions.stepsSavedHelp')}</p>
          </div>

          <div>
            <div className="flex flex-wrap items-baseline justify-between gap-2">
              <h4 className="text-sm font-semibold text-ink">{__t('learning.transitions.pairsTitle')}</h4>
              {transitions.totalPairs > transitions.pairs.length && (
                <p className="font-mono text-[11px] text-muted-ink">
                  {__t('learning.transitions.pairsShown', {
                    shown: formatNumber(transitions.pairs.length),
                    total: formatNumber(transitions.totalPairs),
                  })}
                </p>
              )}
            </div>
            <p className="mt-1 text-xs text-muted-ink">{__t('learning.transitions.pairsHelp')}</p>
            <ul className="mt-2 space-y-2">
              {transitions.pairs.map((pair, index) => (
                <li
                  key={`${pair.from}-${pair.to}-${index}`}
                  className="min-w-0 border border-line bg-raised p-2.5"
                >
                  <div className="flex min-w-0 flex-wrap items-baseline justify-between gap-x-3 gap-y-1">
                    <div className="flex min-w-0 flex-wrap items-center gap-1.5">
                      <span className="min-w-0 break-all font-mono text-xs font-semibold text-ink">
                        {pair.from}
                      </span>
                      <span className="text-muted-ink" aria-hidden="true">
                        →
                      </span>
                      <span className="min-w-0 break-all font-mono text-xs font-semibold text-ink">
                        {pair.to}
                      </span>
                    </div>
                    <span className="shrink-0 font-mono text-[11px] tabular-nums text-muted-ink">
                      {__t('learning.transitions.observations', { count: formatNumber(pair.count) })}
                    </span>
                  </div>
                </li>
              ))}
            </ul>
          </div>
        </div>
      )}
    </section>
  )
}

function FailuresSection({ summary }: { summary: UsageLearningLiveSummary }) {
  const failures = summary.failures
  const hasFailures = Boolean(
    failures &&
      (failures.total > 0 ||
        failures.inTtl > 0 ||
        failures.withHint > 0 ||
        failures.withHintTotal > 0 ||
        failures.byTool.length > 0 ||
        failures.pairs.length > 0 ||
        failures.example),
  )
  const hintShare = failures && failures.inTtl > 0 ? failures.withHint / failures.inTtl : 0
  const hintsOff = summary.transitions?.hint.enabled === false
  return (
    <section className="border border-line bg-surface p-4" aria-labelledby="learning-failures-heading">
      <div className="flex flex-wrap items-center gap-2">
        <h3 id="learning-failures-heading" className="min-w-0 text-sm font-semibold text-ink">
          {__t('learning.failures.title')}
        </h3>
        <ServerBadge />
      </div>
      <p className="mt-1 text-xs text-muted-ink">{__t('learning.failures.help')}</p>

      {!summary.enabled ? (
        <div className="mt-3 border border-line bg-raised p-3">
          <p className="text-xs text-ink">{__t('learning.failures.disabled')}</p>
        </div>
      ) : !hasFailures || !failures ? (
        <div className="mt-3 border border-line bg-raised p-3">
          <h4 className="text-sm font-semibold text-ink">{__t('learning.failures.emptyTitle')}</h4>
          <p className="mt-1 text-xs text-ink">{__t('learning.failures.emptyHelp')}</p>
        </div>
      ) : (
        <div className="mt-3 space-y-4">
          {hintsOff && <p className="text-xs text-muted-ink">{__t('learning.failures.hintsOff')}</p>}

          <dl className="grid grid-cols-2 gap-2 sm:grid-cols-3 lg:grid-cols-5">
            <div className="min-w-0 border border-line bg-raised p-2.5">
              <dt className="text-[11px] text-muted-ink">{__t('learning.failures.total')}</dt>
              <dd className="mt-1 font-mono text-lg font-semibold tabular-nums text-ink">
                {formatNumber(failures.total)}
              </dd>
            </div>
            <div className="min-w-0 border border-line bg-raised p-2.5">
              <dt className="text-[11px] text-muted-ink">{__t('learning.failures.inTtl')}</dt>
              <dd className="mt-1 font-mono text-lg font-semibold tabular-nums text-ink">
                {formatNumber(failures.inTtl)}
              </dd>
            </div>
            <div className="min-w-0 border border-line bg-raised p-2.5">
              <dt className="text-[11px] text-muted-ink">{__t('learning.failures.withHint')}</dt>
              <dd className="mt-1 font-mono text-lg font-semibold tabular-nums text-ink">
                {formatNumber(failures.withHint)}
              </dd>
            </div>
            <div className="min-w-0 border border-line bg-raised p-2.5">
              <dt className="text-[11px] text-muted-ink">{__t('learning.failures.withHintTotal')}</dt>
              <dd className="mt-1 font-mono text-lg font-semibold tabular-nums text-ink">
                {formatNumber(failures.withHintTotal)}
              </dd>
            </div>
            <div className="min-w-0 border border-line bg-raised p-2.5">
              <dt className="text-[11px] text-muted-ink">{__t('learning.failures.hintShare')}</dt>
              <dd className="mt-1 font-mono text-lg font-semibold tabular-nums text-ink">
                {formatPercent(hintShare, 1)}
              </dd>
            </div>
          </dl>
          <p className="text-[11px] text-muted-ink">{__t('learning.failures.hintShareHelp')}</p>

          <div>
            <h4 className="text-sm font-semibold text-ink">{__t('learning.failures.byKindTitle')}</h4>
            <dl className="mt-2 grid grid-cols-2 gap-2 lg:grid-cols-4">
              {(['unknown_tool', 'invalid_arguments', 'missing_field', 'wrong_type'] as const).map((kind) => (
                <div key={kind} className="min-w-0 border border-line bg-raised p-2.5">
                  <dt className="text-[11px] text-muted-ink">{failureKindLabel(kind)}</dt>
                  <dd className="mt-1 font-mono text-lg font-semibold tabular-nums text-ink">
                    {formatNumber(failures.byKind[kind])}
                  </dd>
                </div>
              ))}
            </dl>
          </div>

          <div>
            <h4 className="text-sm font-semibold text-ink">{__t('learning.failures.byToolTitle')}</h4>
            {failures.byTool.length === 0 ? (
              <p className="mt-2 text-xs text-muted-ink">{__t('learning.failures.byToolEmpty')}</p>
            ) : (
              <ul className="mt-2 grid gap-2 sm:grid-cols-2 lg:grid-cols-3">
                {failures.byTool.map((row, index) => (
                  <li key={`${row.tool}-${index}`} className="min-w-0 border border-line bg-raised p-2.5">
                    <div className="min-w-0 break-all font-mono text-xs font-semibold text-ink">{row.tool}</div>
                    <div className="mt-1 font-mono text-[11px] tabular-nums text-muted-ink">
                      {__t('learning.failures.pairHinted', {
                        hinted: formatNumber(row.hinted),
                        count: formatNumber(row.count),
                      })}
                    </div>
                  </li>
                ))}
              </ul>
            )}
          </div>

          <div>
            <h4 className="text-sm font-semibold text-ink">{__t('learning.failures.pairsTitle')}</h4>
            <p className="mt-1 text-xs text-muted-ink">{__t('learning.failures.pairsHelp')}</p>
            {failures.pairs.length === 0 ? (
              <p className="mt-2 text-xs text-muted-ink">{__t('learning.failures.pairsEmpty')}</p>
            ) : (
              <ul className="mt-2 space-y-2">
                {failures.pairs.map((pair, index) => (
                  <li
                    key={`${pair.kind}-${pair.tool}-${pair.queryClass ?? ''}-${index}`}
                    className="min-w-0 border border-line bg-raised p-2.5"
                  >
                    <div className="flex min-w-0 flex-wrap items-baseline justify-between gap-x-3 gap-y-1">
                      <div className="flex min-w-0 flex-wrap items-center gap-1.5">
                        <span className="border border-line bg-surface px-1.5 py-0.5 font-mono text-[11px] text-ink">
                          {failureKindLabel(pair.kind)}
                        </span>
                        <span className="min-w-0 break-all font-mono text-xs font-semibold text-ink">
                          {pair.tool}
                        </span>
                      </div>
                      <span className="shrink-0 font-mono text-[11px] tabular-nums text-muted-ink">
                        {__t('learning.failures.pairHinted', {
                          hinted: formatNumber(pair.hinted),
                          count: formatNumber(pair.count),
                        })}
                      </span>
                    </div>
                    {pair.queryClass && (
                      <p className="mt-1 min-w-0 break-all text-[11px] text-muted-ink">
                        <span className="font-semibold text-ink">{__t('learning.failures.queryClass')}:</span>{' '}
                        {pair.queryClass}
                      </p>
                    )}
                  </li>
                ))}
              </ul>
            )}
          </div>

          {failures.example && (
            <div>
              <h4 className="text-sm font-semibold text-ink">{__t('learning.failures.exampleTitle')}</h4>
              <p className="mt-1 text-xs text-muted-ink">{__t('learning.failures.exampleHelp')}</p>
              <div className="mt-2 min-w-0 border border-line bg-raised p-3">
                <div className="flex min-w-0 flex-wrap items-center gap-2">
                  <span className="border border-line bg-surface px-1.5 py-0.5 font-mono text-[11px] text-ink">
                    {failureKindLabel(failures.example.kind)}
                  </span>
                  <span className="min-w-0 break-all font-mono text-xs font-semibold text-ink">
                    {failures.example.tool}
                  </span>
                  <span className="font-mono text-[11px] tabular-nums text-muted-ink">
                    {__t('learning.failures.calls')}: {formatNumber(failures.example.count)}
                  </span>
                </div>
                {failures.example.queryClass && (
                  <p className="mt-1 min-w-0 break-all text-[11px] text-muted-ink">
                    <span className="font-semibold text-ink">{__t('learning.failures.queryClass')}:</span>{' '}
                    {failures.example.queryClass}
                  </p>
                )}
                <p lang="en" dir="ltr" className="mt-2 min-w-0 break-words text-xs text-ink">
                  {failures.example.description}
                </p>
              </div>
            </div>
          )}
        </div>
      )}
    </section>
  )
}

function LiveData({ summary }: { summary: UsageLearningLiveSummary }) {
  const showNeverUsed = summary.neverUsedCount > summary.neverUsedSample.length
  return (
    <div className="space-y-4">
      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        <div className="border border-line bg-surface p-4">
          <div className="text-xs text-muted-ink">{__t('learning.live.calls')}</div>
          <div className="mt-1 font-mono text-xl font-semibold tabular-nums text-ink">
            {formatNumber(summary.totalCalls)}
          </div>
        </div>
        <div className="border border-line bg-surface p-4">
          <div className="text-xs text-muted-ink">{__t('learning.live.queries')}</div>
          <div className="mt-1 font-mono text-xl font-semibold tabular-nums text-ink">
            {formatNumber(summary.totalQueries)}
          </div>
        </div>
        <div className="border border-line bg-surface p-4">
          <div className="text-xs text-muted-ink">{__t('learning.live.toolsUsed')}</div>
          <div className="mt-1 font-mono text-xl font-semibold tabular-nums text-ink">
            {formatNumber(summary.toolsUsed)}
          </div>
        </div>
        <div className="border border-line bg-surface p-4">
          <div className="text-xs text-muted-ink">{__t('learning.live.wastedTitle')}</div>
          <div className="mt-1 font-mono text-xl font-semibold tabular-nums text-ink">
            {formatNumber(summary.wastedTokensEstimate)}
          </div>
          <p className="mt-1 text-[11px] text-muted-ink">
            {summary.avgSearchTokens > 0
              ? __t('learning.live.wastedHelp', {
                  missed: formatNumber(summary.missedTop1Queries),
                  avg: formatNumber(summary.avgSearchTokens),
                })
              : __t('learning.live.wastedNoData')}
          </p>
        </div>
      </div>

      <section className="border border-line bg-surface p-4" aria-labelledby="learning-top-tools-heading">
        <h3 id="learning-top-tools-heading" className="text-sm font-semibold text-ink">
          {__t('learning.live.topToolsTitle')}
        </h3>
        <p className="mt-1 text-xs text-muted-ink">{__t('learning.live.topToolsHelp')}</p>
        {summary.topTools.length === 0 ? (
          <p className="mt-3 text-xs text-muted-ink">{__t('learning.live.topToolsEmpty')}</p>
        ) : (
          <div className="mt-3 overflow-x-auto">
            <table className="w-full min-w-[680px] border-collapse text-left text-xs">
              <thead>
                <tr className="border-b border-line text-muted-ink">
                  <th scope="col" className="px-2 py-1.5 font-normal">{__t('learning.tools.tool')}</th>
                  <th scope="col" className="px-2 py-1.5 text-right font-normal">{__t('learning.tools.calls')}</th>
                  <th scope="col" className="px-2 py-1.5 text-right font-normal">{__t('learning.tools.errors')}</th>
                  <th scope="col" className="px-2 py-1.5 text-right font-normal">{__t('learning.tools.tokens')}</th>
                  <th scope="col" className="px-2 py-1.5 text-right font-normal">{__t('learning.tools.avg')}</th>
                  <th scope="col" className="px-2 py-1.5 text-right font-normal">{__t('learning.tools.lastUsed')}</th>
                </tr>
              </thead>
              <tbody>
                {summary.topTools.map((row) => (
                  <tr key={row.tool} className="border-b border-line/70">
                    <th scope="row" className="px-2 py-1.5 text-left font-mono font-semibold text-ink">{row.tool}</th>
                    <td className="px-2 py-1.5 text-right font-mono tabular-nums">{formatNumber(row.calls)}</td>
                    <td className="px-2 py-1.5 text-right font-mono tabular-nums">{formatNumber(row.errors)}</td>
                    <td className="px-2 py-1.5 text-right font-mono tabular-nums">{formatNumber(row.resultTokens)}</td>
                    <td className="px-2 py-1.5 text-right font-mono tabular-nums">{formatNumber(row.avgResultTokens)}</td>
                    <td className="px-2 py-1.5 text-right font-mono text-muted-ink">
                      {row.lastUsed ? formatTimestamp(row.lastUsed) : '—'}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>

      <div className="grid gap-4 lg:grid-cols-2">
        <section className="border border-line bg-surface p-4" aria-labelledby="learning-never-used-heading">
          <h3 id="learning-never-used-heading" className="text-sm font-semibold text-ink">
            {__t('learning.live.neverUsedTitle')}
          </h3>
          <p className="mt-1 text-xs text-muted-ink">{__t('learning.live.neverUsedHelp')}</p>
          {summary.neverUsedCount === 0 ? (
            <p className="mt-3 text-xs text-muted-ink">{__t('learning.live.neverUsedNone')}</p>
          ) : (
            <>
              <p className="mt-2 font-mono text-xs text-ink">
                {__t('learning.live.neverUsedCount', { count: formatNumber(summary.neverUsedCount) })}
              </p>
              {showNeverUsed && (
                <p className="mt-1 text-[11px] text-muted-ink">
                  {__t('learning.live.neverUsedShown', {
                    shown: formatNumber(summary.neverUsedSample.length),
                    total: formatNumber(summary.neverUsedCount),
                  })}
                </p>
              )}
              <ul className="mt-3 flex flex-wrap gap-1.5">
                {summary.neverUsedSample.map((tool) => (
                  <li key={tool} className="border border-line bg-raised px-1.5 py-0.5 font-mono text-[11px] text-ink">
                    {tool}
                  </li>
                ))}
              </ul>
            </>
          )}
        </section>

        <section className="border border-line bg-surface p-4" aria-labelledby="learning-zero-hits-heading">
          <h3 id="learning-zero-hits-heading" className="text-sm font-semibold text-ink">
            {__t('learning.live.zeroHitsTitle')}
          </h3>
          <p className="mt-1 text-xs text-muted-ink">{__t('learning.live.zeroHitsHelp')}</p>
          <p className="mt-2 font-mono text-xs text-ink">
            {__t('learning.live.zeroHitsCount', { count: formatNumber(summary.zeroHitCount) })}
          </p>
          {summary.zeroHitQueries.length === 0 ? (
            <p className="mt-3 text-xs text-muted-ink">{__t('learning.live.zeroHitsNone')}</p>
          ) : (
            <ul className="mt-3 space-y-1.5">
              {summary.zeroHitQueries.map((item, index) => (
                <li key={`${item.ts}-${index}`} className="flex min-w-0 flex-wrap items-baseline gap-2 text-xs">
                  <span className="min-w-0 break-words font-mono text-ink">{item.query}</span>
                  <span className="font-mono text-[11px] text-muted-ink">{formatTimestamp(item.ts)}</span>
                </li>
              ))}
            </ul>
          )}
        </section>
      </div>
    </div>
  )
}

export function LearningView({ refreshSignal = 0 }: { refreshSignal?: number }) {
  const [report, setReport] = useState<UsageLearningApiResponse | null>(null)
  const [loading, setLoading] = useState(true)
  const [failed, setFailed] = useState(false)

  const load = useCallback(async (active: () => boolean) => {
    setLoading(true)
    setFailed(false)
    try {
      const next = await apiRequest<UsageLearningApiResponse>('/api/usage-learning?limit=20')
      if (!active()) return
      if (next.ok === false) throw new Error()
      setReport(next)
    } catch {
      if (active()) setFailed(true)
    } finally {
      if (active()) setLoading(false)
    }
  }, [])

  useEffect(() => {
    let live = true
    void load(() => live)
    return () => {
      live = false
    }
  }, [load, refreshSignal])

  const summary = report ? summarizeLiveUsage(report) : null
  const reportData = USAGE_LEARNING_REPORT
  const droppedSets =
    reportData.controlSets.filter((set) => set.dropped).length + (reportData.hard.dropped ? 1 : 0)
  const totalSets = reportData.controlSets.length + 1
  const noDropOk = reportData.noDropOnExisting && droppedSets === 0

  return (
    <div className="space-y-4">
      <div className="tube phosphor">
        <div className="tube-content flex flex-col gap-3 p-5">
          <div className="flex min-w-0 items-center gap-2">
            <GraduationCap className="h-4 w-4 shrink-0" aria-hidden="true" />
            <h2 className="min-w-0 text-lead uppercase tracking-wide">{__t('learning.title')}</h2>
          </div>
          <p className="text-body text-ink">{__t('learning.subtitle')}</p>
          <p className="font-mono text-micro tabular-nums text-ink">
            {__t('learning.generated', { when: formatTimestamp(USAGE_LEARNING_REPORT_GENERATED_AT) })}
          </p>
        </div>
        <div className="tube-layer tube-scanlines" aria-hidden="true" />
        <div className="tube-layer tube-vignette" aria-hidden="true" />
      </div>

      <section className="border border-line bg-surface p-4" aria-labelledby="learning-sim-heading">
        <div className="flex flex-wrap items-center gap-2">
          <h3 id="learning-sim-heading" className="text-sm font-semibold text-ink">
            {__t('learning.sim.title')}
          </h3>
          <span className="border border-accent px-1.5 py-0.5 font-mono text-[11px] font-semibold uppercase tracking-wide text-accent">
            {__t('learning.sim.badge')}
          </span>
        </div>
        <p className="mt-2 text-xs text-ink">{__t('learning.sim.note')}</p>

        <div className="mt-4 grid gap-3 sm:grid-cols-3">
          <div className="border border-line bg-raised p-3">
            <div className="text-xs text-muted-ink">{__t('learning.sim.overallLabel')}</div>
            <div className="mt-1 font-mono text-2xl font-semibold tabular-nums text-ink">
              {formatPercent(reportData.totals.top1, 1)}
            </div>
            <p className="mt-1 text-[11px] text-muted-ink">{__t('learning.sim.overallHelp')}</p>
          </div>
          <div className="border border-line bg-raised p-3">
            <div className="text-xs text-muted-ink">{__t('learning.sim.baselineLabel')}</div>
            <div className="mt-1 font-mono text-2xl font-semibold tabular-nums text-ink">
              {formatPercent(reportData.totals.baselineTop1, 1)}
            </div>
            <p className="mt-1 text-[11px] text-muted-ink">{__t('learning.sim.baselineHelp')}</p>
          </div>
          <div className="border border-line bg-raised p-3">
            <div className="text-xs text-muted-ink">{__t('learning.sim.dropLabel')}</div>
            <div className="mt-1 font-mono text-2xl font-semibold tabular-nums text-ink">
              {__t('learning.sim.dropValue', { dropped: formatNumber(droppedSets), total: formatNumber(totalSets) })}
            </div>
            <p className="mt-1 text-[11px] text-muted-ink">{__t('learning.sim.dropHelp')}</p>
          </div>
        </div>
        <p className={`mt-3 text-xs font-semibold ${noDropOk ? 'text-ink' : 'text-accent'}`}>
          {noDropOk ? __t('learning.sim.noDrop') : __t('learning.sim.hasDrop')}
        </p>

        <div className="mt-5" role="group" aria-labelledby="learning-chart-heading">
          <h4 id="learning-chart-heading" className="text-sm font-semibold text-ink">
            {__t('learning.sim.chartTitle')}
          </h4>
          <p className="mt-1 text-xs text-muted-ink">
            {__t('learning.sim.chartHelp', {
              first: formatPercent(reportData.totals.firstChunkTop1, 1),
              last: formatPercent(reportData.totals.lastChunkTop1, 1),
            })}
          </p>
          <ol className="mt-3 space-y-2.5">
            {reportData.chunks.map((chunk) => (
              <li key={chunk.chunk} className="min-w-0 space-y-1">
                <div className="flex flex-wrap items-baseline justify-between gap-2">
                  <span className="min-w-0 text-xs text-ink">{chunkLabel(chunk.chunk, chunk.queries)}</span>
                  <span className="shrink-0 font-mono text-xs font-semibold tabular-nums text-ink">
                    {formatPercent(chunk.top1, 1)}
                    <span className="ml-2 font-normal text-muted-ink">
                      {chunkHits(chunk.chunk, chunk.top1Hits, chunk.queries)}
                    </span>
                  </span>
                </div>
                <div className="h-3 w-full overflow-hidden rounded bg-raised" aria-hidden="true">
                  <div
                    className="h-full rounded bg-accent"
                    style={{ width: `${Math.max(0, Math.min(100, chunk.top1 * 100))}%` }}
                  />
                </div>
              </li>
            ))}
          </ol>
        </div>

        <div className="mt-5" role="group" aria-labelledby="learning-sets-heading">
          <h4 id="learning-sets-heading" className="text-sm font-semibold text-ink">
            {__t('learning.sim.setsTitle')}
          </h4>
          <p className="mt-1 text-xs text-muted-ink">{__t('learning.sim.setsHelp')}</p>
          <div className="mt-3 overflow-x-auto">
            <table className="w-full min-w-[520px] border-collapse text-left text-xs">
              <thead>
                <tr className="border-b border-line text-muted-ink">
                  <th scope="col" className="px-2 py-1.5 font-normal">{__t('learning.table.set')}</th>
                  <th scope="col" className="px-2 py-1.5 font-normal">{__t('learning.table.role')}</th>
                  <th scope="col" className="px-2 py-1.5 text-right font-normal">{__t('learning.table.before')}</th>
                  <th scope="col" className="px-2 py-1.5 text-right font-normal">{__t('learning.table.after')}</th>
                  <th scope="col" className="px-2 py-1.5 text-right font-normal">{__t('learning.table.delta')}</th>
                </tr>
              </thead>
              <tbody>
                {reportData.controlSets.map((set) => (
                  <tr key={set.id} className="border-b border-line/70">
                    <th scope="row" className="px-2 py-1.5 text-left font-mono font-semibold text-ink">{set.id}</th>
                    <td className="px-2 py-1.5 text-muted-ink">{roleLabel(set.role)}</td>
                    <td className="px-2 py-1.5 text-right font-mono tabular-nums">{formatPercent(set.beforeTop1, 1)}</td>
                    <td className="px-2 py-1.5 text-right font-mono tabular-nums">{formatPercent(set.afterTop1, 1)}</td>
                    <td className="px-2 py-1.5 text-right font-mono tabular-nums">{formatPercent(set.deltaTop1, 1)}</td>
                  </tr>
                ))}
                <tr>
                  <th scope="row" className="px-2 py-1.5 text-left font-mono font-semibold text-ink">{__t('learning.set.hard')}</th>
                  <td className="px-2 py-1.5 text-muted-ink">{__t('learning.role.hard')}</td>
                  <td className="px-2 py-1.5 text-right font-mono tabular-nums">{formatPercent(reportData.hard.beforeTop1, 1)}</td>
                  <td className="px-2 py-1.5 text-right font-mono tabular-nums">{formatPercent(reportData.hard.afterTop1, 1)}</td>
                  <td className="px-2 py-1.5 text-right font-mono tabular-nums">{formatPercent(reportData.hard.deltaTop1, 1)}</td>
                </tr>
              </tbody>
            </table>
          </div>
        </div>
      </section>

      <section className="border border-line bg-surface p-4" aria-labelledby="learning-live-heading">
        <div className="flex flex-wrap items-start justify-between gap-2">
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-2">
              <h3 id="learning-live-heading" className="text-sm font-semibold text-ink">
                {__t('learning.live.title')}
              </h3>
              <ServerBadge />
            </div>
            <p className="mt-1 text-xs text-muted-ink">{__t('learning.live.help')}</p>
          </div>
          <button
            type="button"
            onClick={() => void load(() => true)}
            disabled={loading}
            className="inline-flex items-center gap-1.5 border border-line bg-raised px-2 py-1 text-xs text-ink disabled:cursor-default"
          >
            <RefreshCw className="h-3.5 w-3.5" aria-hidden="true" />
            {__t('learning.live.refresh')}
          </button>
        </div>

        {loading && !report && (
          <p className="mt-4 text-xs text-muted-ink">{__t('learning.live.loading')}</p>
        )}

        {failed && (
          <div role="alert" className="mt-4 flex flex-wrap items-center gap-2 border border-accent bg-raised p-3 text-xs text-ink">
            <span>{__t('learning.live.error')}</span>
            <button
              type="button"
              onClick={() => void load(() => true)}
              className="border border-line px-2 py-1 font-semibold text-ink"
            >
              {__t('learning.live.retry')}
            </button>
          </div>
        )}

        {summary && (
          <div className="mt-4 space-y-4">
            <LiveSwitch summary={summary} />
            <p className="font-mono text-[11px] text-muted-ink">
              {__t('learning.live.updated', { when: formatTimestamp(summary.generatedAt) })}
            </p>
            <TransitionsSection summary={summary} />
            <FailuresSection summary={summary} />
            {summary.isEmpty ? (
              <div className="border border-line bg-raised p-4">
                <h4 className="text-sm font-semibold text-ink">{__t('learning.empty.title')}</h4>
                <p className="mt-2 text-xs text-ink">{__t('learning.empty.help')}</p>
                <p className="mt-2 font-mono text-xs text-ink">{__t('learning.empty.command')}</p>
                {!summary.enabled && (
                  <p className="mt-2 text-xs text-muted-ink">{__t('learning.empty.disabled')}</p>
                )}
              </div>
            ) : (
              <LiveData summary={summary} />
            )}
          </div>
        )}
      </section>
    </div>
  )
}
