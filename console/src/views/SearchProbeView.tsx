import { Search, ShieldCheck } from 'lucide-react'
import { ListState, safeErrorMessage } from '../components/ListState'
import { useState, type FormEvent } from 'react'

import { apiRequest } from '../lib/api'
import { __t, formatNumber, getLang, LANGS } from '../lib/i18n'
import {
  PROBE_LANGS,
  type ProbeExplanation,
  type ProbeLang,
  type ProbeMatch,
  type ProbeReasonField,
  type ProbeScoreEvent,
  type ToolSearchProbeResponse,
} from '../lib/tool-search-probe'

const KNOWN_INTENTS = new Set([
  'read',
  'status',
  'check',
  'list',
  'get',
  'search',
  'set',
  'update',
  'delete',
  'remember',
  'run',
  'deploy',
  'test',
  'send',
  'schedule',
])

const FIELD_KEYS: Record<ProbeReasonField, string> = {
  name: 'search.field.name',
  title: 'search.field.title',
  description: 'search.field.description',
  group: 'search.field.group',
  params: 'search.field.params',
}

const ADD_EVENT_KEYS: Record<string, string> = {
  exact_name: 'search.event.exact_name',
  capability: 'search.event.capability',
  word_bonus: 'search.event.word_bonus',
}

const MULTIPLY_EVENT_KEYS: Record<string, string> = {
  action_match: 'search.event.action_match',
  family_read: 'search.event.family_read',
  family_fallback: 'search.event.family_fallback',
  read_fallback: 'search.event.read_fallback',
  negated_action: 'search.event.negated_action',
  schedule_boost: 'search.event.schedule_boost',
  multi_content: 'search.event.multi_content',
  name_binding: 'search.event.name_binding',
  first_token: 'search.event.first_token',
  unmatched_name: 'search.event.unmatched_name',
  versioned_copy: 'search.event.versioned_copy',
  failure_read_only: 'search.event.failure_read_only',
  failure_penalty: 'search.event.failure_penalty',
}

function intentLabel(intent: string | null): string {
  if (!intent) return __t('search.intent.none')
  if (KNOWN_INTENTS.has(intent)) return __t(`search.intent.${intent}`)
  return intent
}

function fieldLabel(field: ProbeReasonField): string {
  return __t(FIELD_KEYS[field] ?? 'search.field.name')
}

function eventText(event: ProbeScoreEvent): string | null {
  if (event.op === 'add') {
    const key = ADD_EVENT_KEYS[event.kind]
    if (!key) return null
    return __t(key, { points: formatNumber(event.value, { maximumFractionDigits: 1 }) })
  }
  const key = MULTIPLY_EVENT_KEYS[event.kind]
  if (!key) return null
  return __t(key, { value: formatNumber(event.value, { maximumFractionDigits: 2 }) })
}

function reasonsFor(match: ProbeMatch): string[] {
  const explanation: ProbeExplanation | null = match.explanation
  if (!explanation) return []
  const lines: string[] = []
  if (explanation.actionIntent) {
    const intent = intentLabel(explanation.actionIntent)
    lines.push(
      explanation.actionMatched
        ? __t('search.action.matched', { intent })
        : __t('search.action.mismatch', { intent }),
    )
  } else {
    lines.push(__t('search.action.none'))
  }
  for (const term of explanation.terms.slice(0, 4)) {
    lines.push(
      __t('search.term', {
        term: term.term,
        field: fieldLabel(term.field),
        points: formatNumber(term.points, { maximumFractionDigits: 1 }),
      }),
    )
  }
  for (const event of explanation.events) {
    if (lines.length >= 7) break
    if (event.kind === 'word_bonus') continue
    const text = eventText(event)
    if (text) lines.push(text)
  }
  return lines
}

export function SearchProbeView() {
  const [query, setQuery] = useState('')
  const [queryLang, setQueryLang] = useState<ProbeLang>(() => getLang())
  const [result, setResult] = useState<ToolSearchProbeResponse | null>(null)
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState<'invalid' | 'failed' | null>(null)

  async function onSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const clean = query.trim()
    if (!clean) {
      setError('invalid')
      setResult(null)
      return
    }
    setLoading(true)
    setError(null)
    try {
      const response = await apiRequest<ToolSearchProbeResponse>('/api/tool-search-probe', {
        method: 'POST',
        body: { query: clean, lang: queryLang },
      })
      setResult(response)
    } catch {
      setError('failed')
      setResult(null)
    } finally {
      setLoading(false)
    }
  }

  return (
    <div className="space-y-4">
      <div className="tube phosphor">
        <div className="tube-content flex flex-col gap-3 p-5">
          <div className="flex min-w-0 flex-wrap items-center gap-2">
            <Search className="h-4 w-4 shrink-0" aria-hidden="true" />
            <h2 className="min-w-0 text-lead uppercase tracking-wide">{__t('search.title')}</h2>
            <span className="inline-flex items-center gap-1 border border-line bg-raised px-2 py-0.5 font-mono text-micro text-muted-ink">
              <ShieldCheck className="h-3 w-3 shrink-0" aria-hidden="true" />
              {__t('search.badge')}
            </span>
          </div>
          <p className="text-body text-ink">{__t('search.subtitle')}</p>
        </div>
        <div className="tube-layer tube-scanlines" aria-hidden="true" />
        <div className="tube-layer tube-vignette" aria-hidden="true" />
      </div>

      <form
        onSubmit={onSubmit}
        aria-labelledby="search-form-heading"
        aria-busy={loading}
        className="border border-line bg-surface p-4"
      >
        <h3 id="search-form-heading" className="text-sm font-semibold text-ink">
          {__t('search.form.title')}
        </h3>
        <div className="mt-3 grid gap-3 lg:grid-cols-[minmax(0,1fr)_210px_auto] lg:items-end">
          <div className="min-w-0">
            <label htmlFor="search-probe-query" className="block text-xs font-semibold text-ink">
              {__t('search.form.queryLabel')}
            </label>
            <input
              id="search-probe-query"
              name="query"
              type="text"
              autoComplete="off"
              maxLength={400}
              value={query}
              onChange={(event) => setQuery(event.target.value)}
              placeholder={__t('search.form.placeholder')}
              className="mt-1 h-9 w-full min-w-0 border border-line bg-void px-2.5 text-sm text-ink"
            />
          </div>
          <div className="min-w-0">
            <label htmlFor="search-probe-lang" className="block text-xs font-semibold text-ink">
              {__t('search.form.langLabel')}
            </label>
            <select
              id="search-probe-lang"
              name="lang"
              value={queryLang}
              onChange={(event) => {
                const next = event.target.value
                if ((PROBE_LANGS as readonly string[]).includes(next)) setQueryLang(next as ProbeLang)
              }}
              className="mt-1 h-9 w-full min-w-0 border border-line bg-void px-2.5 text-sm text-ink"
            >
              {LANGS.map((lang) => (
                <option key={lang.id} value={lang.id}>
                  {__t(`language.${lang.id}`)}
                </option>
              ))}
            </select>
          </div>
          <button
            type="submit"
            disabled={loading}
            className="inline-flex h-9 items-center justify-center gap-2 border border-accent bg-accent px-4 text-sm font-semibold text-void disabled:opacity-60"
          >
            <Search className="h-4 w-4 shrink-0" aria-hidden="true" />
            {loading ? __t('search.form.submitting') : __t('search.form.submit')}
          </button>
        </div>
        <p className="mt-2 text-xs text-muted-ink">{__t('search.form.langHelp')}</p>
        <p className="mt-1 text-xs text-muted-ink">{__t('search.form.note')}</p>
      </form>

      {error && (
        <ListState
          kind="error"
          message={error === 'invalid' ? __t('search.error.invalid') : __t('search.error.failed')}
          onAction={() => {
            const form = document.querySelector<HTMLFormElement>('form[aria-labelledby="search-form-heading"]')
            form?.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }))
          }}
        />
      )}

      {!result && !error && (
        <section className="border border-line bg-surface p-4" aria-labelledby="search-initial-heading">
          <h3 id="search-initial-heading" className="text-sm font-semibold text-ink">
            {__t('search.initial.title')}
          </h3>
          <p className="mt-1 text-xs text-ink">{__t('search.initial.help')}</p>
        </section>
      )}

      {result && result.rejected && (
        <section className="border border-line bg-surface p-4" aria-labelledby="search-offdomain-heading">
          <h3 id="search-offdomain-heading" className="text-lg font-semibold text-ink">
            {__t('search.offdomain.title')}
          </h3>
          <p className="mt-1 text-sm text-ink">{__t('search.offdomain.body')}</p>
          {result.nearestTools.length > 0 && (
            <div className="mt-3">
              <p className="text-xs text-muted-ink">{__t('search.offdomain.nearest')}</p>
              <ul className="mt-1.5 flex flex-wrap gap-1.5">
                {result.nearestTools.map((name) => (
                  <li
                    key={name}
                    className="border border-line bg-raised px-1.5 py-0.5 font-mono text-xs text-ink"
                  >
                    {name}
                  </li>
                ))}
              </ul>
            </div>
          )}
          <p className="mt-3 text-xs text-muted-ink">{__t('search.offdomain.tip')}</p>
        </section>
      )}

      {result && !result.rejected && (
        <section aria-labelledby="search-results-heading" className="space-y-3">
          <div className="flex flex-wrap items-baseline justify-between gap-2">
            <h3 id="search-results-heading" className="min-w-0 break-words text-sm font-semibold text-ink">
              {__t('search.results.title', { query: result.query })}
            </h3>
            <p className="font-mono text-xs text-muted-ink">
              {__t('search.results.count', { count: formatNumber(result.count) })}
              {' · '}
              {__t('search.results.lang', { lang: __t(`language.${result.lang}`) })}
            </p>
          </div>
          <ol className="space-y-3">
            {result.matches.map((match, index) => {
              const reasons = reasonsFor(match)
              return (
                <li key={match.name} className="border border-line bg-surface p-4">
                  <div className="flex min-w-0 flex-wrap items-center justify-between gap-2">
                    <div className="flex min-w-0 flex-wrap items-center gap-2">
                      <span className="font-mono text-xs font-semibold tabular-nums text-muted-ink">
                        #{formatNumber(index + 1)}
                      </span>
                      <span className="min-w-0 break-all font-mono text-sm font-semibold text-ink">
                        {match.name}
                      </span>
                      <span className="border border-line bg-raised px-1.5 py-0.5 font-mono text-[11px] text-muted-ink">
                        {match.group}
                      </span>
                    </div>
                    <span className="shrink-0 font-mono text-sm font-semibold tabular-nums text-ink">
                      {__t('search.results.score', {
                        score: formatNumber(match.score, { maximumFractionDigits: 1 }),
                      })}
                    </span>
                  </div>
                  {reasons.length > 0 && (
                    <ul className="mt-2 space-y-1 text-xs text-ink">
                      {reasons.map((line, reasonIndex) => (
                        <li key={`${match.name}-reason-${reasonIndex}`} className="flex min-w-0 gap-1.5">
                          <span className="shrink-0 text-muted-ink" aria-hidden="true">
                            •
                          </span>
                          <span className="min-w-0 break-words">{line}</span>
                        </li>
                      ))}
                    </ul>
                  )}
                </li>
              )
            })}
          </ol>
          {result.cutoff && (
            <details key={result.query} className="border border-line bg-surface p-3 text-sm text-ink">
              <summary className="cursor-pointer">
                {__t('search.results.filtered', {
                  count: formatNumber(result.cutoff.removed.length),
                  threshold: formatNumber(result.cutoff.threshold, { maximumFractionDigits: 3 }),
                })}
              </summary>
              <ul className="mt-2 space-y-1 font-mono text-xs">
                {result.cutoff.removed.map(item => (
                  <li key={item.name} className="flex flex-wrap justify-between gap-2">
                    <span className="min-w-0 break-all">{item.name}</span>
                    <span>{__t('search.results.score', { score: formatNumber(item.score, { maximumFractionDigits: 3 }) })}</span>
                  </li>
                ))}
              </ul>
            </details>
          )}
        </section>
      )}
    </div>
  )
}
