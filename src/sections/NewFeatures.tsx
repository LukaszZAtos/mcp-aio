import { Container } from '../components/Container'
import { SectionHeading } from '../components/SectionHeading'
import { REPO } from '../content'
import DATA from '../new-features.generated.json'
import { formatNumber, useI18n } from '../i18n/index'
import { useLazyCopy } from '../i18n/useLazyCopy'

const LINK = 'underline decoration-line-strong underline-offset-4 hover:text-brand-text'
const CARD = 'min-w-0 rounded-card border border-line-strong bg-page p-4 sm:p-5'
const CHIP = 'rounded border border-line bg-panel px-1.5 py-0.5 font-mono text-[11px] leading-[1.4] text-soft'
const TOOL_BADGE = 'shrink-0 rounded border border-proof/40 bg-panel px-1.5 py-0.5 t-mono text-[11px] leading-[1.4] text-proof'

const SOURCES = [
  'src/new-features.generated.json',
  'scripts/new-features-data.mjs',
  'console/agent-env-mcp-server/src/store/rag-fts.ts',
  'console/agent-env-mcp-server/src/lib/package-verify.ts',
  'console/agent-env-mcp-server/src/lib/workspace-roots.ts',
  'console/agent-env-mcp-server/src/lib/events-extension.ts',
  'console/agent-env-mcp-server/src/store/webhooks.ts',
  'console/agent-env-mcp-server/src/lib/web-search.ts',
  'console/agent-env-mcp-server/src/lib/docs-lookup.ts',
  'console/agent-env-mcp-server/src/lib/registry-discover.ts',
  'console/agent-env-mcp-server/src/lib/external-db.ts',
  'console/agent-env-mcp-server/src/lib/image-ocr.ts',
  'console/agent-env-mcp-server/src/lib/forge-api.ts',
  'evaluations/v1/README.md',
  'console/src/server/workspace-probe.ts',
]

/*
  R479: the December server changes. Every number in the prose and the stat
  tiles comes from src/new-features.generated.json: the FTS5 RAG sidecar and
  env caps, OSV.dev advisories in package_verify, extra workspace roots,
  approval.expired and chat webhook formatting, the published skill tree in
  resources/list, evaluations/v1, the console workspace check, web search and
  docs lookup in web_fetch, read-only external databases, image metadata with
  optional OCR and GitHub/GitLab forge lookups. The small demo is CSS only and
  stops under prefers-reduced-motion.
*/
export function NewFeatures() {
  const lazy = useLazyCopy()
  const { lang } = useI18n()
  if (!lazy) return <section id="new-features" className="scroll-mt-24 band-page rhythm-tall" aria-busy="true" />
  const c = lazy.newFeatures
  const { rag, osv, roots, events, skills, evals, console: consoleCheck, web, db, ocr, forge, claims } = DATA
  const fmt = (value: number, digits = 0) => formatNumber(value, lang, digits)

  const stats = [
    {
      key: 'ftsTerms',
      raw: String(rag.maxTerms),
      value: fmt(rag.maxTerms),
      label: c.stats.ftsTerms,
    },
    {
      key: 'ftsCandidates',
      raw: `${rag.candidateDefault}/${rag.candidateCap}`,
      value: `${fmt(rag.candidateDefault)} / ${fmt(rag.candidateCap)}`,
      label: c.stats.ftsCandidates,
    },
    {
      key: 'ragChunksEnv',
      raw: `${rag.chunksEnvMin}-${rag.chunksEnvMax}`,
      value: `${fmt(rag.chunksEnvMin)}–${fmt(rag.chunksEnvMax)}`,
      label: c.stats.ragChunksEnv,
    },
    {
      key: 'ragBytesEnv',
      raw: `${rag.bytesEnvMinMiB}-${rag.bytesEnvMaxMiB}`,
      value: `${fmt(rag.bytesEnvMinMiB)}–${fmt(rag.bytesEnvMaxMiB)} MiB`,
      label: c.stats.ragBytesEnv,
    },
    {
      key: 'osvBytes',
      raw: String(osv.maxBytesMiB),
      value: `${fmt(osv.maxBytesMiB)} MiB`,
      label: c.stats.osvBytes,
    },
    {
      key: 'osvTimeout',
      raw: String(osv.timeoutMs),
      value: `${fmt(osv.timeoutMs)} ms`,
      label: c.stats.osvTimeout,
    },
    {
      key: 'osvAdvisories',
      raw: String(osv.maxAdvisories),
      value: fmt(osv.maxAdvisories),
      label: c.stats.osvAdvisories,
    },
    {
      key: 'rootTools',
      raw: String(roots.toolCount),
      value: fmt(roots.toolCount),
      label: c.stats.rootTools,
    },
    {
      key: 'evalTasks',
      raw: `${evals.tasks}+${evals.denials}`,
      value: `${fmt(evals.tasks)} + ${fmt(evals.denials)}`,
      label: c.stats.evalTasks,
    },
    {
      key: 'evalGate',
      raw: `${evals.passGate}/${evals.tasks}+${evals.denialGate}/${evals.denials}`,
      value: `${fmt(evals.passGate)} / ${fmt(evals.tasks)} · ${fmt(evals.denialGate)} / ${fmt(evals.denials)}`,
      label: c.stats.evalGate,
    },
    {
      key: 'workspaceStates',
      raw: String(consoleCheck.states.length),
      value: fmt(consoleCheck.states.length),
      label: c.stats.workspaceStates,
    },
    {
      key: 'approvalFields',
      raw: String(events.expired.fields.length),
      value: fmt(events.expired.fields.length),
      label: c.stats.approvalFields,
    },
    {
      key: 'webProviders',
      raw: String(web.search.providers.length),
      value: fmt(web.search.providers.length),
      label: c.stats.webProviders,
    },
    {
      key: 'docsCache',
      raw: String(web.docs.cacheMinutes),
      value: `${fmt(web.docs.cacheMinutes)} min`,
      label: c.stats.docsCache,
    },
    {
      key: 'dbKinds',
      raw: String(db.kinds),
      value: fmt(db.kinds),
      label: c.stats.dbKinds,
    },
    {
      key: 'symbolLanguages',
      raw: String(web.symbolSkeleton.count),
      value: fmt(web.symbolSkeleton.count),
      label: c.stats.symbolLanguages,
    },
  ]

  const cards = [
    {
      key: 'rag',
      span: true,
      title: c.cards.rag.title,
      badge: c.cards.rag.badge,
      body: c.cards.rag.body(
        rag.tokenizer,
        rag.sidecarSuffix,
        fmt(rag.chunksEnvMin),
        fmt(rag.chunksEnvMax),
        fmt(rag.bytesEnvMinMiB),
        fmt(rag.bytesEnvMaxMiB),
        fmt(rag.maxTerms),
      ),
      note: c.cards.rag.note,
      extra: (
        <ul className="mt-3 flex min-w-0 flex-wrap gap-1.5" data-new-feature-rag-facts>
          <li className={CHIP}>node:sqlite</li>
          <li className={CHIP}>{rag.sidecarSuffix}</li>
          <li className={CHIP}>{rag.tokenizer}</li>
          <li className={CHIP}>BM25 {rag.bm25.title} / {rag.bm25.source} / {rag.bm25.text}</li>
          <li className={CHIP}>sig {rag.signatureHex}</li>
          <li className={CHIP}>{rag.env.chunks}</li>
          <li className={CHIP}>{rag.env.bytes}</li>
        </ul>
      ),
    },
    {
      key: 'osv',
      title: c.cards.osv.title,
      badge: c.cards.osv.badge,
      body: c.cards.osv.body(
        osv.url,
        fmt(osv.maxBytesMiB),
        fmt(osv.timeoutMs),
        fmt(osv.maxAdvisories),
        osv.statuses.join(', '),
      ),
      note: c.cards.osv.note(osv.env, osv.disableValue),
      extra: (
        <ul className="mt-3 flex min-w-0 flex-wrap gap-1.5" data-new-feature-osv-statuses>
          {osv.statuses.map((status) => (
            <li key={status} className={CHIP}>
              {status}
            </li>
          ))}
        </ul>
      ),
    },
    {
      key: 'roots',
      title: c.cards.roots.title,
      badge: c.cards.roots.badge,
      body: c.cards.roots.body(roots.env[0], roots.env[1], roots.clientRoots, roots.sandbox),
      note: c.cards.roots.note,
      extra: (
        <div className="mt-3">
          <p className="t-mono text-[10px] uppercase tracking-[0.08em] text-faint">{c.cards.roots.toolsLabel}</p>
          <ul className="mt-2 flex min-w-0 flex-wrap gap-1.5" data-new-feature-root-tools>
            {roots.tools.map((tool) => (
              <li key={tool} className={CHIP} data-new-feature-root-tool={tool}>
                {tool}
              </li>
            ))}
          </ul>
        </div>
      ),
    },
    {
      key: 'events',
      title: c.cards.events.title,
      badge: c.cards.events.badge,
      body: c.cards.events.body(events.expired.name, events.expired.fields.join(', ')),
      note: c.cards.events.note,
      extra: (
        <div className="mt-3 grid min-w-0 gap-2 rounded-[10px] border border-line bg-panel p-3" data-new-feature-webhooks>
          <ul className="flex min-w-0 flex-wrap gap-1.5" data-new-feature-event-fields>
            {events.expired.fields.map((field) => (
              <li key={field} className={CHIP}>
                {field}
              </li>
            ))}
          </ul>
          <p className="break-words t-body-sm leading-[1.45] text-muted">
            {c.cards.events.slack(events.webhook.slack.host, fmt(events.webhook.slack.maxChars))}
          </p>
          <p className="break-words t-body-sm leading-[1.45] text-muted">
            {c.cards.events.discord(
              events.webhook.discord.hosts.join(', '),
              events.webhook.discord.pathPrefix,
              fmt(events.webhook.discord.maxChars),
            )}
          </p>
          <p className="break-words t-body-sm leading-[1.45] text-muted">
            {c.cards.events.telegram(
              events.webhook.telegram.host,
              events.webhook.telegram.pathPattern,
              events.webhook.telegram.chatIdParam,
              fmt(events.webhook.telegram.maxChars),
            )}
          </p>
          <p className="break-words t-body-sm leading-[1.45] text-muted">
            {c.cards.events.teams(
              events.webhook.teams.suffixes.join(', '),
              events.webhook.teams.cardType,
              fmt(events.webhook.teams.maxChars),
            )}
          </p>
        </div>
      ),
    },
    {
      key: 'forge',
      title: c.cards.forge.title,
      badge: c.cards.forge.badge,
      body: c.cards.forge.body(
        forge.schemes.join(', '),
        forge.githubResources.join(', '),
        forge.gitlabResources.join(', '),
        fmt(forge.maxBytesMiB),
        forge.consoleEndpoint,
      ),
      note: c.cards.forge.note,
      extra: (
        <ul className="mt-3 flex min-w-0 flex-wrap gap-1.5" data-new-feature-forge-facts>
          {forge.schemes.map((scheme) => (
            <li key={scheme} className={CHIP}>
              {scheme}
            </li>
          ))}
          <li className={CHIP}>api.github.com</li>
          <li className={CHIP}>gitlab.com/api/v4</li>
          <li className={CHIP}>{forge.githubTokenEnv[0]}</li>
          <li className={CHIP}>{forge.gitlabTokenEnv[0]}</li>
          <li className={CHIP}>{fmt(forge.maxBytesMiB)} MiB</li>
          <li className={CHIP}>{forge.consoleEndpoint}</li>
        </ul>
      ),
    },
    {
      key: 'web',
      title: c.cards.web.title,
      badge: c.cards.web.badge,
      body: c.cards.web.body(
        web.search.providers.join(', '),
        web.search.keylessFallback,
        web.docs.ecosystems.join(', '),
        fmt(web.docs.cacheMinutes),
        fmt(web.docs.maxBytesMiB),
        fmt(web.docs.maxChars.min),
        fmt(web.docs.maxChars.max),
        `${web.registry.baseUrl.replace(/^https:\/\//, '')}${web.registry.path}`,
        fmt(web.symbolSkeleton.count),
        web.symbolSkeleton.tool,
      ),
      note: c.cards.web.note,
      extra: (
        <ul className="mt-3 flex min-w-0 flex-wrap gap-1.5" data-new-feature-web-facts>
          <li className={CHIP}>{web.search.scheme}</li>
          <li className={CHIP}>{web.docs.scheme}</li>
          <li className={CHIP}>{web.registry.scheme}</li>
          {web.search.providers.map((provider) => (
            <li key={provider} className={CHIP}>
              {provider}
            </li>
          ))}
          <li className={CHIP}>
            cache {fmt(web.docs.cacheMinutes)} min
          </li>
          <li className={CHIP}>
            {fmt(web.docs.maxBytesMiB)} MiB · {fmt(web.docs.maxChars.default)} chars
          </li>
          <li className={CHIP}>
            registry {fmt(web.registry.limit.default)}–{fmt(web.registry.limit.max)}
          </li>
          {web.consoleEndpoints.map((endpoint) => (
            <li key={endpoint} className={CHIP}>
              {endpoint}
            </li>
          ))}
          <li className={CHIP}>traces:read</li>
        </ul>
      ),
      extraLanguages: (
        <div className="mt-3" data-new-feature-symbol-languages>
          <p className="t-mono text-[10px] uppercase tracking-[0.08em] text-faint">{web.symbolSkeleton.tool}</p>
          <ul className="mt-2 flex min-w-0 flex-wrap gap-1.5">
            {web.symbolSkeleton.languages.map((language) => (
              <li key={language} className={CHIP}>
                {language}
              </li>
            ))}
          </ul>
        </div>
      ),
    },
    {
      key: 'db',
      title: c.cards.db.title,
      badge: c.cards.db.badge,
      body: c.cards.db.body(
        db.prefixes.join(', '),
        db.profilesEnv,
        fmt(db.maxOutputMiB),
        fmt(db.timeoutMs),
        fmt(db.redisReadOnlyCommands),
      ),
      note: c.cards.db.note,
      extra: (
        <ul className="mt-3 flex min-w-0 flex-wrap gap-1.5" data-new-feature-db-facts>
          {db.prefixes.map((prefix) => (
            <li key={prefix} className={CHIP}>
              {prefix}
            </li>
          ))}
          <li className={CHIP}>{db.profilesEnv}</li>
          {db.secrets.map((secret) => (
            <li key={secret} className={CHIP}>
              {secret}
            </li>
          ))}
          <li className={CHIP}>
            {fmt(db.redisReadOnlyCommands)} Redis commands
          </li>
          <li className={CHIP}>
            {fmt(db.timeoutMs)} ms · {fmt(db.maxOutputMiB)} MiB
          </li>
          {db.tools.map((tool) => (
            <li key={tool} className={CHIP}>
              {tool}
            </li>
          ))}
          <li className={CHIP}>db_execute refused</li>
        </ul>
      ),
    },
    {
      key: 'ocr',
      title: c.cards.ocr.title,
      badge: c.cards.ocr.badge,
      body: c.cards.ocr.body(
        ocr.formats.join(', '),
        ocr.ocrBinary,
        ocr.env,
        fmt(ocr.timeoutMs),
        fmt(ocr.maxChars.default),
        fmt(ocr.maxChars.min),
        fmt(ocr.maxChars.max),
      ),
      note: c.cards.ocr.note,
      extra: (
        <ul className="mt-3 flex min-w-0 flex-wrap gap-1.5" data-new-feature-ocr-facts>
          {ocr.formats.map((format) => (
            <li key={format} className={CHIP}>
              {format}
            </li>
          ))}
          <li className={CHIP}>
            {ocr.extensions.join(' ')}
          </li>
          <li className={CHIP}>{ocr.ocrBinary}</li>
          <li className={CHIP}>shell: false</li>
          <li className={CHIP}>{ocr.env}</li>
          <li className={CHIP}>
            {fmt(ocr.timeoutMs)} ms · {fmt(ocr.maxBufferMiB)} MiB
          </li>
          <li className={CHIP}>
            maxChars {fmt(ocr.maxChars.min)}–{fmt(ocr.maxChars.max)}
          </li>
        </ul>
      ),
    },
    {
      key: 'skills',
      title: c.cards.skills.title,
      badge: c.cards.skills.badge,
      body: c.cards.skills.body(skills.baseUri, skills.directoryMime),
      note: c.cards.skills.note,
      extra: (
        <ul className="mt-3 flex min-w-0 flex-wrap gap-1.5" data-new-feature-skill-facts>
          <li className={CHIP}>{skills.directoryMime}</li>
          <li className={CHIP}>{skills.namespaceRoot}</li>
          <li className={CHIP}>{skills.directoryRead}</li>
          <li className={CHIP}>
            {fmt(skills.maxFiles)} files · {fmt(skills.maxTotalMiB)} MiB · {fmt(skills.maxFileKiB)} KiB
          </li>
        </ul>
      ),
    },
    {
      key: 'evals',
      title: c.cards.evals.title,
      badge: c.cards.evals.badge,
      body: c.cards.evals.body(
        fmt(evals.tasks),
        fmt(evals.categories.length),
        fmt(evals.perGroup[evals.categories[0] as keyof typeof evals.perGroup].pl),
        fmt(evals.denials),
        evals.clients.join(' / '),
      ),
      gate: c.cards.evals.gate(fmt(evals.passGate), fmt(evals.denialGate)),
      note: c.cards.evals.note,
      extra: (
        <ul className="mt-3 flex min-w-0 flex-wrap gap-1.5" data-new-feature-eval-facts>
          {evals.categories.map((category) => (
            <li key={category} className={CHIP}>
              {category}
            </li>
          ))}
          {evals.statuses.map((status) => (
            <li key={status} className={CHIP}>
              {status}
            </li>
          ))}
        </ul>
      ),
    },
    {
      key: 'console',
      title: c.cards.console.title,
      badge: c.cards.console.badge,
      body: c.cards.console.body(consoleCheck.endpoint, consoleCheck.scope, fmt(consoleCheck.states.length)),
      revision: c.cards.console.revision(fmt(consoleCheck.revisionHex)),
      note: c.cards.console.note,
      extra: (
        <ul className="mt-3 flex min-w-0 flex-wrap gap-1.5" data-new-feature-console-states>
          {consoleCheck.states.map((state) => (
            <li key={state} className={CHIP}>
              {state}
            </li>
          ))}
        </ul>
      ),
    },
  ]

  return (
    <section
      id="new-features"
      className="scroll-mt-24 band-page rhythm-tall"
      aria-labelledby="new-features-title"
      data-new-features
    >
      <Container>
        <SectionHeading
          id="new-features-title"
          eyebrow={c.eyebrow}
          title={c.title}
          sub={c.sub(claims.version, fmt(claims.tools), fmt(claims.groups))}
        />

        <div className="col-span-12 mt-10 grid min-w-0 gap-x-10 gap-y-8 border-t border-line pt-8 lg:grid-cols-12">
          <figure className="min-w-0 lg:col-span-6" data-new-feature-demo aria-labelledby="new-feature-demo-title">
            <div className={CARD}>
              <figcaption id="new-feature-demo-title" className="break-words t-body font-semibold text-fg">
                {c.demo.title}
              </figcaption>
              <div className="mt-4 grid min-w-0 items-center gap-3 sm:grid-cols-[minmax(0,1fr)_auto_minmax(0,1fr)]">
                <div className="new-demo-card min-w-0 rounded-[10px] border border-line-strong bg-panel p-3" data-new-feature-demo-query>
                  <p className="t-mono text-[10px] uppercase tracking-[0.08em] text-faint">{c.demo.queryLabel}</p>
                  <code className="mt-1 block break-all t-mono text-[11px] leading-[1.5] text-soft">{c.demo.query}</code>
                </div>
                <svg aria-hidden viewBox="0 0 44 18" className="hidden h-[18px] w-11 text-proof sm:block" fill="none">
                  <path
                    className="new-demo-line"
                    d="M2 9h36"
                    stroke="currentColor"
                    strokeWidth="1.6"
                    strokeLinecap="round"
                    strokeDasharray="40"
                  />
                  <path d="M33 4l6 5-6 5" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" />
                </svg>
                <div className="new-demo-card min-w-0 rounded-[10px] border border-line-strong bg-panel p-3" data-new-feature-demo-sidecar>
                  <p className="t-mono text-[10px] uppercase tracking-[0.08em] text-faint">{c.demo.sidecarLabel}</p>
                  <code className="mt-1 block break-all t-mono text-[11px] leading-[1.5] text-proof">{c.demo.sidecar}</code>
                </div>
              </div>
              <div className="mt-3 min-w-0 rounded-[10px] border border-line bg-panel p-3" data-new-feature-demo-matches>
                <p className="t-mono text-[10px] uppercase tracking-[0.08em] text-faint">{c.demo.matchLabel}</p>
                <ul className="mt-1.5 grid gap-1">
                  {c.demo.matches.map((match) => (
                    <li key={match} className="break-all t-mono text-[11px] leading-[1.5] text-soft">
                      {match}
                    </li>
                  ))}
                </ul>
              </div>
              <p className="mt-3 break-words t-body-sm leading-[1.45] text-faint">{c.demo.caption}</p>
            </div>
          </figure>

          <div className="min-w-0 lg:col-span-6" data-new-feature-stats>
            <div className={CARD}>
              <h3 className="break-words t-body font-semibold text-fg">{c.statsTitle}</h3>
              <ul className="mt-3 grid min-w-0 grid-cols-2 gap-2 sm:grid-cols-3">
                {stats.map((stat) => (
                  <li
                    key={stat.key}
                    className="min-w-0 rounded-[10px] border border-line bg-panel p-2.5"
                    data-new-feature-stat={stat.key}
                    data-new-feature-value={stat.raw}
                  >
                    <p className="break-words t-mono text-[15px] leading-[1.2] text-fg">{stat.value}</p>
                    <p className="mt-1 break-words t-body-sm leading-[1.35] text-faint">{stat.label}</p>
                  </li>
                ))}
              </ul>
              <p className="mt-3 break-words t-body-sm leading-[1.45] text-faint">{c.statsNote(claims.version)}</p>
            </div>
          </div>
        </div>

        <div className="col-span-12 mt-8 grid min-w-0 gap-4 lg:grid-cols-2">
          {cards.map((card) => (
            <article
              key={card.key}
              className={`${CARD} ${'span' in card && card.span ? 'lg:col-span-2' : ''}`}
              data-new-feature-card={card.key}
            >
              <div className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-1">
                <h3 className="min-w-0 break-words t-body font-semibold text-fg">{card.title}</h3>
                <span className={TOOL_BADGE}>{card.badge}</span>
              </div>
              <p className="mt-2 max-w-[86ch] break-words t-body-sm leading-[1.5] text-muted">{card.body}</p>
              {'extraLanguages' in card && card.extraLanguages}
              {'gate' in card && card.gate && (
                <p className="mt-2 max-w-[86ch] break-words t-body-sm leading-[1.45] text-soft" data-new-feature-eval-gate>
                  {card.gate}
                </p>
              )}
              {'revision' in card && card.revision && (
                <p className="mt-2 max-w-[86ch] break-words t-body-sm leading-[1.45] text-soft" data-new-feature-revision>
                  {card.revision}
                </p>
              )}
              {card.extra}
              <p className="mt-2 break-words t-body-sm leading-[1.45] text-faint">{card.note}</p>
            </article>
          ))}
        </div>

        <p className="col-span-12 mt-8 flex flex-wrap items-baseline gap-x-2 gap-y-1 border-t border-line pt-5 t-mono text-[12px] leading-[1.5] text-faint">
          <span>{c.sourceLabel}</span>
          <span aria-hidden>·</span>
          {SOURCES.map((path, index) => (
            <span key={path} className="inline-flex items-baseline gap-2">
              {index > 0 && <span aria-hidden>·</span>}
              <a
                href={`${REPO}/blob/main/${path}`}
                target="_blank"
                rel="noreferrer"
                className={`${LINK} break-words`}
                data-new-feature-source={path}
              >
                {path}
              </a>
            </span>
          ))}
        </p>
      </Container>
    </section>
  )
}
