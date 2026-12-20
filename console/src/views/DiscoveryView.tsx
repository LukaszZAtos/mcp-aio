import { BookMarked, Check, Copy, RefreshCw, ShieldCheck } from 'lucide-react'
import { useEffect, useMemo, useState } from 'react'

import { apiRequest, copyTextSafe } from '../lib/api'
import { __t } from '../lib/i18n'
import {
  classifyDiscoveryError,
  discoveryRawJson,
  DISCOVERY_PATH,
  isDiscoveryEmpty,
  parseDiscovery,
  type DiscoveryErrorState,
  type DiscoveryExtensionView,
  type DiscoveryProbeView,
  type DiscoveryView,
} from '../lib/discovery'

const ERROR_KEYS: Record<DiscoveryErrorState, { title: string; help: string }> = {
  forbidden: {
    title: 'discovery.error.forbidden.title',
    help: 'discovery.error.forbidden.help',
  },
  missing: {
    title: 'discovery.error.missing.title',
    help: 'discovery.error.missing.help',
  },
  invalid: {
    title: 'discovery.error.invalid.title',
    help: 'discovery.error.invalid.help',
  },
  failed: {
    title: 'discovery.error.failed.title',
    help: 'discovery.error.failed.help',
  },
}

const EXTENSION_KEYS: Record<string, string> = {
  'io.modelcontextprotocol/tasks': 'discovery.extension.tasks',
  'io.modelcontextprotocol/skills': 'discovery.extension.skills',
  'io.modelcontextprotocol/events': 'discovery.extension.events',
}

function extensionLabel(id: string): string {
  const key = EXTENSION_KEYS[id]
  return key ? __t(key) : id
}

function valueOrUnknown(value: string): string {
  return value || __t('discovery.probe.unknown')
}

function listOrNone(values: string[]): string {
  return values.length > 0 ? values.join(', ') : __t('discovery.extensions.none')
}

function flagText(value: boolean, status: number | null): string {
  const answer = value ? __t('discovery.probe.yes') : __t('discovery.probe.no')
  return status === null ? answer : `${answer} (${status})`
}

function ProbeCard({
  titleKey,
  probe,
}: {
  titleKey: string
  probe: DiscoveryProbeView
}) {
  return (
    <li className="min-w-0 border border-line bg-raised p-3">
      <h4 className="text-sm font-semibold text-ink">{__t(titleKey)}</h4>
      <dl className="mt-2 grid gap-x-3 gap-y-1.5 text-xs sm:grid-cols-[minmax(0,11rem)_minmax(0,1fr)]">
        <dt className="text-muted-ink">{__t('discovery.probe.path')}</dt>
        <dd className="min-w-0 break-all font-mono text-ink">{probe.path}</dd>
        <dt className="text-muted-ink">{__t('discovery.probe.status')}</dt>
        <dd className="min-w-0 font-mono text-ink">{probe.status}</dd>
        <dt className="text-muted-ink">{__t('discovery.probe.contentType')}</dt>
        <dd className="min-w-0 break-all font-mono text-ink">
          {valueOrUnknown(probe.contentType)}
        </dd>
        <dt className="text-muted-ink">{__t('discovery.probe.etag')}</dt>
        <dd className="min-w-0 break-all font-mono text-ink">
          {valueOrUnknown(probe.etag)}
        </dd>
        <dt className="text-muted-ink">{__t('discovery.probe.notModified')}</dt>
        <dd className="min-w-0 font-mono text-ink">
          {flagText(probe.notModified, probe.notModifiedStatus)}
        </dd>
        <dt className="text-muted-ink">{__t('discovery.probe.badAccept')}</dt>
        <dd className="min-w-0 font-mono text-ink">
          {flagText(probe.badAccept, probe.badAcceptStatus)}
        </dd>
      </dl>
    </li>
  )
}

function ExtensionsList({ extensions }: { extensions: DiscoveryExtensionView[] }) {
  if (extensions.length === 0) {
    return <p className="mt-2 text-xs text-muted-ink">{__t('discovery.extensions.empty')}</p>
  }
  return (
    <ul className="mt-3 space-y-2">
      {extensions.map((extension) => (
        <li key={extension.id} className="min-w-0 border border-line bg-raised p-3">
          <div className="flex min-w-0 flex-wrap items-baseline gap-2">
            <span className="text-sm font-semibold text-ink">{extensionLabel(extension.id)}</span>
            <code className="min-w-0 break-all font-mono text-[11px] text-muted-ink">
              {extension.id}
            </code>
          </div>
          <dl className="mt-2 grid gap-x-3 gap-y-1 text-xs sm:grid-cols-[minmax(0,10rem)_minmax(0,1fr)]">
            <dt className="text-muted-ink">{__t('discovery.extensions.delivery')}</dt>
            <dd className="min-w-0 break-words font-mono text-ink">
              {listOrNone(extension.delivery)}
            </dd>
            <dt className="text-muted-ink">{__t('discovery.extensions.methods')}</dt>
            <dd className="min-w-0 break-words font-mono text-ink">
              {listOrNone(extension.methods)}
            </dd>
          </dl>
        </li>
      ))}
    </ul>
  )
}

// ListState exception: this view owns distinct loading, error, empty and raw-json sections with their own
// headings, help text and actions. ListState is a single list card and cannot preserve those separate
// states; the local role="status"/role="alert" sections keep the retry action.
export function DiscoveryView({ refreshSignal = 0 }: { refreshSignal?: number }) {
  const [view, setView] = useState<DiscoveryView | null>(null)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<DiscoveryErrorState | null>(null)
  const [reload, setReload] = useState(0)
  const [rawCopied, setRawCopied] = useState(false)

  useEffect(() => {
    let live = true
    setLoading(true)
    setError(null)
    setView(null)
    setRawCopied(false)
    void (async () => {
      try {
        const raw = await apiRequest<unknown>(DISCOVERY_PATH)
        if (!live) return
        const parsed = parseDiscovery(raw)
        if (!parsed) {
          setError('invalid')
          return
        }
        setView(parsed)
      } catch (caught) {
        if (live) setError(classifyDiscoveryError(caught))
      } finally {
        if (live) setLoading(false)
      }
    })()
    return () => {
      live = false
    }
  }, [refreshSignal, reload])

  const rawJson = useMemo(() => (view ? discoveryRawJson(view) : ''), [view])
  const triggerRefresh = () => setReload((value) => value + 1)
  const errorKeys = error ? ERROR_KEYS[error] : null
  const empty = view !== null && isDiscoveryEmpty(view)

  async function copyRaw() {
    if (!rawJson) return
    const ok = await copyTextSafe(rawJson)
    if (ok) setRawCopied(true)
  }

  return (
    <div className="space-y-4">
      <div className="tube phosphor">
        <div className="tube-content flex flex-col gap-3 p-5">
          <div className="flex min-w-0 flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
            <div className="min-w-0 space-y-3">
              <div className="flex min-w-0 flex-wrap items-center gap-2">
                <BookMarked className="h-4 w-4 shrink-0" aria-hidden="true" />
                <h2 className="min-w-0 text-lead uppercase tracking-wide">{__t('discovery.title')}</h2>
                <span className="inline-flex min-w-0 items-center gap-1 border border-line bg-raised px-2 py-0.5 font-mono text-micro text-muted-ink">
                  <ShieldCheck className="h-3 w-3 shrink-0" aria-hidden="true" />
                  {__t('discovery.badge')}
                </span>
              </div>
              <p className="text-body text-ink">{__t('discovery.subtitle')}</p>
            </div>
            <button
              type="button"
              onClick={triggerRefresh}
              disabled={loading}
              className="inline-flex min-h-[34px] shrink-0 items-center gap-2 self-start border border-line bg-raised px-3 py-1.5 text-xs font-semibold text-ink hover:bg-ph/15 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ph disabled:opacity-60"
            >
              <RefreshCw className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
              {__t('discovery.refresh')}
            </button>
          </div>
        </div>
        <div className="tube-layer tube-scanlines" aria-hidden="true" />
        <div className="tube-layer tube-vignette" aria-hidden="true" />
      </div>

      <p className="sr-only" role="status" aria-live="polite">
        {view && !errorKeys && !empty ? __t('discovery.live.loaded') : ''}
      </p>

      {loading && (
        <section className="border border-line bg-surface p-4" role="status">
          <p className="text-sm text-ink">{__t('discovery.loading')}</p>
        </section>
      )}

      {!loading && errorKeys && (
        <section className="border border-line bg-surface p-4" role="alert">
          <h3 className="text-sm font-semibold text-ink">{__t(errorKeys.title)}</h3>
          <p className="mt-1 text-xs text-ink">{__t(errorKeys.help)}</p>
          <button
            type="button"
            onClick={triggerRefresh}
            className="mt-3 inline-flex min-h-[34px] items-center border border-line bg-raised px-3 py-1.5 text-xs font-semibold text-ink hover:bg-ph/15 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ph"
          >
            {__t('discovery.error.retry')}
          </button>
        </section>
      )}

      {!loading && !errorKeys && view && empty && (
        <section className="border border-line bg-surface p-4">
          <h3 id="discovery-empty-heading" className="text-sm font-semibold text-ink">
            {__t('discovery.empty.title')}
          </h3>
          <p className="mt-1 text-xs text-muted-ink">{__t('discovery.empty.help')}</p>
          <button
            type="button"
            onClick={triggerRefresh}
            className="mt-3 inline-flex min-h-[34px] items-center border border-line bg-raised px-3 py-1.5 text-xs font-semibold text-ink hover:bg-ph/15 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ph"
          >
            {__t('discovery.error.retry')}
          </button>
        </section>
      )}

      {!loading && !errorKeys && view && !empty && (
        <>
          <section className="border border-line bg-surface p-4" aria-labelledby="discovery-overview-heading">
            <h3 id="discovery-overview-heading" className="text-sm font-semibold text-ink">
              {__t('discovery.overview.title')}
            </h3>
            <dl className="mt-3 grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
              <div className="min-w-0 border border-line bg-raised p-3">
                <dt className="text-xs text-muted-ink">{__t('discovery.overview.serverInfo')}</dt>
                <dd className="mt-1 min-w-0 break-all font-mono text-sm font-semibold text-ink">
                  {valueOrUnknown(view.serverInfo)}
                </dd>
                {view.serverTitle && (
                  <dd className="mt-1 break-words text-xs text-muted-ink">{view.serverTitle}</dd>
                )}
              </div>
              <div className="min-w-0 border border-line bg-raised p-3">
                <dt className="text-xs text-muted-ink">{__t('discovery.overview.version')}</dt>
                <dd className="mt-1 break-all font-mono text-lg font-semibold text-ink">
                  {valueOrUnknown(view.version)}
                </dd>
              </div>
              <div className="min-w-0 border border-line bg-raised p-3">
                <dt className="text-xs text-muted-ink">
                  {__t('discovery.overview.catalogSpecVersion')}
                </dt>
                <dd className="mt-1 break-all font-mono text-lg font-semibold text-ink">
                  {valueOrUnknown(view.catalogSpecVersion)}
                </dd>
              </div>
              <div className="min-w-0 border border-line bg-raised p-3">
                <dt className="text-xs text-muted-ink">
                  {__t('discovery.overview.feedbackMediaType')}
                </dt>
                <dd className="mt-1 break-all font-mono text-xs font-semibold text-ink">
                  {valueOrUnknown(view.feedbackMediaType)}
                </dd>
              </div>
            </dl>
            {view.resourceUrl && (
              <dl className="mt-3 grid gap-x-3 gap-y-1 text-xs sm:grid-cols-[minmax(0,12rem)_minmax(0,1fr)]">
                <dt className="text-muted-ink">{__t('discovery.overview.resourceUrl')}</dt>
                <dd className="min-w-0 break-all font-mono text-ink">{view.resourceUrl}</dd>
              </dl>
            )}
          </section>

          <section className="border border-line bg-surface p-4" aria-labelledby="discovery-remotes-heading">
            <h3 id="discovery-remotes-heading" className="text-sm font-semibold text-ink">
              {__t('discovery.remotes.title')}
            </h3>
            {view.remotes.length === 0 ? (
              <p className="mt-2 text-xs text-muted-ink">{__t('discovery.remotes.empty')}</p>
            ) : (
              <ul className="mt-3 space-y-2">
                {view.remotes.map((remote, index) => (
                  <li key={`${remote.type}-${index}`} className="min-w-0 border border-line bg-raised p-3">
                    <dl className="grid gap-x-3 gap-y-1 text-xs sm:grid-cols-[minmax(0,10rem)_minmax(0,1fr)]">
                      <dt className="text-muted-ink">{__t('discovery.remotes.type')}</dt>
                      <dd className="min-w-0 break-all font-mono text-ink">
                        {valueOrUnknown(remote.type)}
                      </dd>
                      <dt className="text-muted-ink">{__t('discovery.remotes.url')}</dt>
                      <dd className="min-w-0 break-all font-mono text-ink">
                        {valueOrUnknown(remote.url)}
                      </dd>
                      <dt className="text-muted-ink">{__t('discovery.remotes.protocols')}</dt>
                      <dd className="min-w-0 break-words font-mono text-ink">
                        {listOrNone(remote.supportedProtocolVersions)}
                      </dd>
                    </dl>
                  </li>
                ))}
              </ul>
            )}
          </section>

          <section className="border border-line bg-surface p-4" aria-labelledby="discovery-extensions-heading">
            <h3 id="discovery-extensions-heading" className="text-sm font-semibold text-ink">
              {__t('discovery.extensions.title')}
            </h3>
            <ExtensionsList extensions={view.extensions} />
          </section>

          <section className="border border-line bg-surface p-4" aria-labelledby="discovery-catalog-heading">
            <h3 id="discovery-catalog-heading" className="text-sm font-semibold text-ink">
              {__t('discovery.catalog.title')}
            </h3>
            {view.catalogEntries.length === 0 ? (
              <p className="mt-2 text-xs text-muted-ink">{__t('discovery.catalog.empty')}</p>
            ) : (
              <ul className="mt-3 space-y-2">
                {view.catalogEntries.map((entry, index) => (
                  <li key={`${entry.identifier}-${index}`} className="min-w-0 border border-line bg-raised p-3">
                    <dl className="grid gap-x-3 gap-y-1 text-xs sm:grid-cols-[minmax(0,10rem)_minmax(0,1fr)]">
                      <dt className="text-muted-ink">{__t('discovery.catalog.identifier')}</dt>
                      <dd className="min-w-0 break-all font-mono text-ink">
                        {valueOrUnknown(entry.identifier)}
                      </dd>
                      <dt className="text-muted-ink">{__t('discovery.catalog.type')}</dt>
                      <dd className="min-w-0 break-all font-mono text-ink">
                        {valueOrUnknown(entry.type)}
                      </dd>
                      <dt className="text-muted-ink">{__t('discovery.catalog.url')}</dt>
                      <dd className="min-w-0 break-all font-mono text-ink">
                        {valueOrUnknown(entry.url)}
                      </dd>
                    </dl>
                  </li>
                ))}
              </ul>
            )}
          </section>

          <section className="border border-line bg-surface p-4" aria-labelledby="discovery-probes-heading">
            <h3 id="discovery-probes-heading" className="text-sm font-semibold text-ink">
              {__t('discovery.probes.title')}
            </h3>
            <ul className="mt-3 grid gap-3 lg:grid-cols-3">
              <ProbeCard titleKey="discovery.probe.serverCard" probe={view.probes.serverCard} />
              <ProbeCard titleKey="discovery.probe.aiCatalog" probe={view.probes.aiCatalog} />
              <ProbeCard titleKey="discovery.probe.agentFeedback" probe={view.probes.agentFeedback} />
            </ul>
          </section>

          <section className="border border-line bg-surface p-4" aria-labelledby="discovery-feedback-heading">
            <h3 id="discovery-feedback-heading" className="text-sm font-semibold text-ink">
              {__t('discovery.feedback.title')}
            </h3>
            <dl className="mt-3 grid gap-x-3 gap-y-1.5 text-xs sm:grid-cols-[minmax(0,14rem)_minmax(0,1fr)]">
              <dt className="text-muted-ink">{__t('discovery.feedback.specVersion')}</dt>
              <dd className="min-w-0 break-all font-mono text-ink">
                {valueOrUnknown(view.feedback.specVersion)}
              </dd>
              <dt className="text-muted-ink">{__t('discovery.feedback.service')}</dt>
              <dd className="min-w-0 break-all font-mono text-ink">
                {valueOrUnknown(view.feedback.service)}
              </dd>
              <dt className="text-muted-ink">{__t('discovery.feedback.endpoint')}</dt>
              <dd className="min-w-0 break-all font-mono text-ink">
                {valueOrUnknown(view.feedback.endpoint)}
              </dd>
              <dt className="text-muted-ink">{__t('discovery.feedback.transport')}</dt>
              <dd className="min-w-0 break-all font-mono text-ink">
                {valueOrUnknown(view.feedback.transport)}
              </dd>
              <dt className="text-muted-ink">{__t('discovery.feedback.types')}</dt>
              <dd className="min-w-0 break-words font-mono text-ink">
                {listOrNone(view.feedback.types)}
              </dd>
              <dt className="text-muted-ink">{__t('discovery.feedback.auth')}</dt>
              <dd className="min-w-0 break-all font-mono text-ink">
                {valueOrUnknown(view.feedback.auth)}
              </dd>
              <dt className="text-muted-ink">{__t('discovery.feedback.maxBytes')}</dt>
              <dd className="min-w-0 font-mono text-ink">
                {view.feedback.maxBytes === null ? __t('discovery.probe.unknown') : view.feedback.maxBytes}
              </dd>
              <dt className="text-muted-ink">{__t('discovery.feedback.maxMessageChars')}</dt>
              <dd className="min-w-0 font-mono text-ink">
                {view.feedback.maxMessageChars === null
                  ? __t('discovery.probe.unknown')
                  : view.feedback.maxMessageChars}
              </dd>
              <dt className="text-muted-ink">{__t('discovery.feedback.rateLimit')}</dt>
              <dd className="min-w-0 font-mono text-ink">
                {view.feedback.rateLimitPerHour === null
                  ? __t('discovery.probe.unknown')
                  : view.feedback.rateLimitPerHour}
              </dd>
            </dl>
          </section>

          <details id="discovery-raw" className="border border-line bg-surface p-4">
            <summary className="cursor-pointer text-sm font-semibold text-ink focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ph">
              {__t('discovery.raw.title')}
            </summary>
            <div className="mt-3 flex min-w-0 flex-wrap items-center justify-between gap-2">
              <button
                type="button"
                onClick={() => void copyRaw()}
                className="inline-flex min-h-[34px] items-center gap-2 border border-line bg-raised px-3 py-1.5 text-xs font-semibold text-ink hover:bg-ph/15 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ph"
              >
                {rawCopied ? (
                  <Check className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                ) : (
                  <Copy className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                )}
                {rawCopied ? __t('discovery.raw.copied') : __t('discovery.raw.copy')}
              </button>
            </div>
            <pre className="mt-3 max-h-[28rem] overflow-auto border border-line bg-void p-3 font-mono text-[11px] leading-relaxed text-ink">
              {rawJson}
            </pre>
          </details>
        </>
      )}
    </div>
  )
}
