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
  'console/agent-env-mcp-server/src/lib/code-diagnostics.ts',
  'console/agent-env-mcp-server/src/lib/document-convert.ts',
  'console/agent-env-mcp-server/src/store/rag.ts',
  'console/agent-env-mcp-server/src/lib/research-feeds.ts',
  'console/agent-env-mcp-server/src/lib/container-inspect.ts',
  'console/agent-env-mcp-server/src/sources/repo.ts',
  'console/agent-env-mcp-server/src/lib/dep-audit.ts',
  'console/agent-env-mcp-server/src/lib/config-validate.ts',
  'console/agent-env-mcp-server/src/lib/status-check.ts',
  'console/agent-env-mcp-server/src/lib/workspace-doctor.ts',
  'console/agent-env-mcp-server/src/lib/playbooks.ts',
  'console/agent-env-mcp-server/src/tools/skills.ts',
]

/*
  R479: the December server changes. Every number in the prose and the stat
  tiles comes from src/new-features.generated.json: the FTS5 RAG sidecar and
  env caps, OSV.dev advisories in package_verify, extra workspace roots,
  approval.expired and chat webhook formatting, the published skill tree in
  resources/list, evaluations/v1, the console workspace check, web search and
  docs lookup in web_fetch, read-only external databases, image metadata with
  optional OCR, GitHub/GitLab forge lookups, compiler/linter diagnostics,
  OpenDocument/EPUB/EML/ICS conversion, research feeds, a read-only
  Docker/Compose inspector, skill import from public git repositories,
  package registry lookup and dependency audit, config/CI validation with
  JSONL and SVG conversion, service status checks with a workspace doctor,
  and bundled playbooks in skill_read.
  The small demo is CSS only and stops under prefers-reduced-motion.
*/
export function NewFeatures() {
  const lazy = useLazyCopy()
  const { lang } = useI18n()
  if (!lazy) return <section id="new-features" className="scroll-mt-24 band-page rhythm-tall" aria-busy="true" />
  const c = lazy.newFeatures
  const { rag, osv, roots, events, skills, evals, console: consoleCheck, web, db, ocr, forge, diagnostics, docs, intel, containers, skillRepo, pkgAudit, configValidate, statusDoctor, builtinSkills, claims } = DATA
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
    {
      key: 'diagTools',
      raw: String(diagnostics.toolCount),
      value: fmt(diagnostics.toolCount),
      label: c.stats.diagTools,
    },
    {
      key: 'docFormats',
      raw: String(docs.formatCount),
      value: fmt(docs.formatCount),
      label: c.stats.docFormats,
    },
    {
      key: 'intelModes',
      raw: String(intel.modeCount),
      value: fmt(intel.modeCount),
      label: c.stats.intelModes,
    },
    {
      key: 'containerCap',
      raw: String(containers.maxContainers),
      value: fmt(containers.maxContainers),
      label: c.stats.containerCap,
    },
    {
      key: 'skillRepoFiles',
      raw: String(skillRepo.repoMaxFiles),
      value: fmt(skillRepo.repoMaxFiles),
      label: c.stats.skillRepoFiles,
    },
    {
      key: 'pkgEcosystems',
      raw: String(pkgAudit.ecosystemCount),
      value: fmt(pkgAudit.ecosystemCount),
      label: c.stats.pkgEcosystems,
    },
    {
      key: 'depAuditLimit',
      raw: `${pkgAudit.auditLimitDefault}/${pkgAudit.auditLimitMax}`,
      value: `${fmt(pkgAudit.auditLimitDefault)} / ${fmt(pkgAudit.auditLimitMax)}`,
      label: c.stats.depAuditLimit,
    },
    {
      key: 'configFiles',
      raw: String(configValidate.maxFiles),
      value: fmt(configValidate.maxFiles),
      label: c.stats.configFiles,
    },
    {
      key: 'configRules',
      raw: String(configValidate.ruleCount),
      value: fmt(configValidate.ruleCount),
      label: c.stats.configRules,
    },
    {
      key: 'statusAliases',
      raw: String(statusDoctor.status.aliasCount),
      value: fmt(statusDoctor.status.aliasCount),
      label: c.stats.statusAliases,
    },
    {
      key: 'playbooks',
      raw: String(builtinSkills.count),
      value: fmt(builtinSkills.count),
      label: c.stats.playbooks,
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
            registry {fmt(web.registry.limit.default)}–{fmt(web.registry.limit.max ?? 0)}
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
            maxChars {fmt(ocr.maxChars.min)}–{fmt(ocr.maxChars.max ?? 0)}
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
    {
      key: 'diagnostics',
      title: c.cards.diagnostics.title,
      badge: c.cards.diagnostics.badge,
      body: c.cards.diagnostics.body({
        tools: diagnostics.tools.join(', '),
        languages: diagnostics.languages.join(', '),
        maxItems: fmt(diagnostics.maxItems),
        timeout: `${fmt(diagnostics.timeoutMs / 1000)} s`,
        maxBytes: `${fmt(diagnostics.maxBytesMiB)} MiB`,
        endpoint: diagnostics.endpoint,
        scope: diagnostics.scope,
      }),
      note: c.cards.diagnostics.note(diagnostics.testDetectTool, diagnostics.testDetectField),
      extra: (
        <ul className="mt-3 flex min-w-0 flex-wrap gap-1.5" data-new-feature-diagnostics-facts>
          {diagnostics.tools.map((tool) => (
            <li key={tool} className={CHIP}>
              {tool}
            </li>
          ))}
          <li className={CHIP}>{diagnostics.endpoint}</li>
          <li className={CHIP}>{diagnostics.scope}</li>
          <li className={CHIP}>
            {fmt(diagnostics.timeoutMs)} ms · {fmt(diagnostics.maxBytesMiB)} MiB
          </li>
          <li className={CHIP}>{fmt(diagnostics.maxItems)} items</li>
          <li className={CHIP}>
            {diagnostics.testDetectTool} · {diagnostics.testDetectField}
          </li>
        </ul>
      ),
    },
    {
      key: 'docs',
      title: c.cards.docs.title,
      badge: c.cards.docs.badge,
      body: c.cards.docs.body({
        formats: docs.formats.join(', '),
        converters: docs.converters.join(', '),
        maxMiB: fmt(docs.maxDocFileMiB),
        maxChars: fmt(docs.maxMarkdownChars),
        maxTextBytes: fmt(docs.maxTextBytes),
        chapters: fmt(docs.epubMaxChapters),
        tableRows: fmt(docs.tableRows),
      }),
      note: c.cards.docs.note,
      extra: (
        <ul className="mt-3 flex min-w-0 flex-wrap gap-1.5" data-new-feature-docs-facts>
          {docs.formats.map((format) => (
            <li key={format} className={CHIP}>
              {format}
            </li>
          ))}
          <li className={CHIP}>
            {fmt(docs.maxDocFileMiB)} MiB · {fmt(docs.maxMarkdownChars)} chars
          </li>
          <li className={CHIP}>{fmt(docs.epubMaxChapters)} EPUB chapters</li>
          <li className={CHIP}>{fmt(docs.tableRows)} table rows</li>
        </ul>
      ),
    },
    {
      key: 'intel',
      title: c.cards.intel.title,
      badge: c.cards.intel.badge,
      body: c.cards.intel.body({
        schemes: intel.schemes.join(', '),
        rssItems: fmt(intel.rssMaxItems),
        sitemapEntries: fmt(intel.sitemapMaxEntries),
        arxivPapers: fmt(intel.arxivMaxResults),
        authors: fmt(intel.arxivMaxAuthors),
        wikiChars: fmt(intel.wikiExtractChars),
        osvDetails: fmt(intel.osvDetailsChars),
        osvAliases: fmt(intel.osvAliasesCap),
        osvAffected: fmt(intel.osvAffectedCap),
        osvRefs: fmt(intel.osvReferencesCap),
        feedMiB: fmt(intel.caps.feedMiB),
        sitemapMiB: fmt(intel.caps.sitemapMiB),
        wikiKiB: fmt(intel.caps.wikiKiB),
        osvMiB: fmt(intel.caps.osvMiB),
        endpoint: intel.endpoint,
        scope: intel.scope,
      }),
      note: c.cards.intel.note,
      extra: (
        <ul className="mt-3 flex min-w-0 flex-wrap gap-1.5" data-new-feature-intel-facts>
          {intel.schemes.map((scheme) => (
            <li key={scheme} className={CHIP}>
              {scheme}:
            </li>
          ))}
          <li className={CHIP}>{intel.endpoint}</li>
          <li className={CHIP}>{intel.scope}</li>
          <li className={CHIP}>
            {fmt(intel.caps.feedMiB)} / {fmt(intel.caps.sitemapMiB)} MiB · {fmt(intel.caps.wikiKiB)} KiB · {fmt(intel.caps.osvMiB)} MiB
          </li>
        </ul>
      ),
    },
    {
      key: 'containers',
      title: c.cards.containers.title,
      badge: c.cards.containers.badge,
      body: c.cards.containers.body({
        maxContainers: fmt(containers.maxContainers),
        idChars: fmt(containers.containerIdChars),
        composeFiles: containers.composeFiles.join(', '),
        maxComposeKiB: fmt(containers.maxComposeKiB),
        timeout: `${fmt(containers.dockerTimeoutMs / 1000)} s`,
        endpoint: containers.endpoint,
        scope: containers.scope,
        appsListFields: containers.appsListFields.join(', '),
        testField: `${containers.testDetectTool} · ${containers.testDetectField}`,
      }),
      note: c.cards.containers.note,
      extra: (
        <ul className="mt-3 flex min-w-0 flex-wrap gap-1.5" data-new-feature-container-facts>
          {containers.composeFiles.map((file) => (
            <li key={file} className={CHIP}>
              {file}
            </li>
          ))}
          <li className={CHIP}>{containers.endpoint}</li>
          <li className={CHIP}>{containers.scope}</li>
          <li className={CHIP}>
            {fmt(containers.maxContainers)} containers · {fmt(containers.maxComposeKiB)} KiB
          </li>
          <li className={CHIP}>
            {containers.testDetectTool} · {containers.testDetectField}
          </li>
        </ul>
      ),
    },
    {
      key: 'skillRepo',
      title: c.cards.skillRepo.title,
      badge: c.cards.skillRepo.badge,
      body: c.cards.skillRepo.body({
        tools: skillRepo.tools.join(', '),
        maxFiles: fmt(skillRepo.repoMaxFiles),
        maxTotalMiB: fmt(skillRepo.maxTotalMiB),
        maxSkillKiB: fmt(skillRepo.maxSkillKiB),
        gitTimeout: `${fmt(skillRepo.gitTimeoutMs / 1000)} s`,
        envTotal: skillRepo.env.maxTotalBytes,
        envSkill: skillRepo.env.maxBytes,
      }),
      note: c.cards.skillRepo.note,
      extra: (
        <ul className="mt-3 flex min-w-0 flex-wrap gap-1.5" data-new-feature-skill-repo-facts>
          {skillRepo.tools.map((tool) => (
            <li key={tool} className={CHIP}>
              {tool}
            </li>
          ))}
          <li className={CHIP}>{skillRepo.env.maxBytes}</li>
          <li className={CHIP}>{skillRepo.env.maxTotalBytes}</li>
          <li className={CHIP}>
            {fmt(skillRepo.repoMaxFiles)} files · {fmt(skillRepo.maxTotalMiB)} MiB · {fmt(skillRepo.maxSkillKiB)} KiB
          </li>
          <li className={CHIP}>overwrite</li>
          <li className={CHIP}>extraFiles</li>
          <li className={CHIP}>skippedFiles</li>
          <li className={CHIP}>unchanged</li>
        </ul>
      ),
    },
    {
      key: 'pkgAudit',
      title: c.cards.pkgAudit.title,
      badge: c.cards.pkgAudit.badge,
      body: c.cards.pkgAudit.body({
        ecosystems: pkgAudit.ecosystems.join(', '),
        maxRegistryMiB: fmt(pkgAudit.maxRegistryMiB),
        timeout: `${fmt(pkgAudit.timeoutMs / 1000)} s`,
        timeoutMin: `${fmt(pkgAudit.timeoutMinMs)} ms`,
        descriptionChars: fmt(pkgAudit.descriptionChars),
        auditLimitDefault: fmt(pkgAudit.auditLimitDefault),
        auditLimitMin: fmt(pkgAudit.auditLimitMin),
        auditLimitMax: fmt(pkgAudit.auditLimitMax),
        concurrency: fmt(pkgAudit.auditConcurrency),
        lookupTimeout: `${fmt(pkgAudit.auditLookupTimeoutMs / 1000)} s`,
        statuses: pkgAudit.statuses.join(', '),
        endpoint: pkgAudit.endpoint,
        scope: pkgAudit.scope,
        webIntelEndpoint: pkgAudit.webIntelEndpoint,
      }),
      note: c.cards.pkgAudit.note,
      extra: (
        <ul className="mt-3 flex min-w-0 flex-wrap gap-1.5" data-new-feature-pkg-facts>
          <li className={CHIP}>{pkgAudit.scheme}</li>
          {pkgAudit.ecosystems.map((ecosystem) => (
            <li key={ecosystem} className={CHIP}>
              {ecosystem}
            </li>
          ))}
          <li className={CHIP}>{pkgAudit.endpoint}</li>
          <li className={CHIP}>{pkgAudit.scope}</li>
          <li className={CHIP}>{pkgAudit.webIntelEndpoint}</li>
          <li className={CHIP}>
            {fmt(pkgAudit.auditLimitDefault)} / {fmt(pkgAudit.auditLimitMax)} · {fmt(pkgAudit.auditConcurrency)} workers
          </li>
          <li className={CHIP}>
            {fmt(pkgAudit.maxRegistryMiB)} MiB · {fmt(pkgAudit.timeoutMs / 1000)} s
          </li>
        </ul>
      ),
    },
    {
      key: 'configValidate',
      title: c.cards.configValidate.title,
      badge: c.cards.configValidate.badge,
      body: c.cards.configValidate.body({
        rules: fmt(configValidate.ruleCount),
        maxFiles: fmt(configValidate.maxFiles),
        maxFileKiB: fmt(configValidate.maxFileKiB),
        maxFindings: fmt(configValidate.maxFindings),
        depth: fmt(configValidate.walkDepth),
        ignoredDirs: fmt(configValidate.ignoredDirs),
        jsonlMaxLines: fmt(configValidate.jsonlMaxLines),
        jsonlMaxKeys: fmt(configValidate.jsonlMaxKeys),
        svgTextMaxNodes: fmt(configValidate.svgTextMaxNodes),
        endpoint: configValidate.endpoint,
        scope: configValidate.scope,
      }),
      note: c.cards.configValidate.note,
      extra: (
        <ul className="mt-3 flex min-w-0 flex-wrap gap-1.5" data-new-feature-config-facts>
          <li className={CHIP}>{fmt(configValidate.ruleCount)} rules</li>
          <li className={CHIP}>
            {fmt(configValidate.maxFiles)} files · {fmt(configValidate.maxFileKiB)} KiB · {fmt(configValidate.maxFindings)} findings
          </li>
          <li className={CHIP}>JSON</li>
          <li className={CHIP}>JSONC</li>
          <li className={CHIP}>JSONL / NDJSON</li>
          <li className={CHIP}>SVG</li>
          <li className={CHIP}>{configValidate.endpoint}</li>
          <li className={CHIP}>{configValidate.scope}</li>
        </ul>
      ),
    },
    {
      key: 'statusDoctor',
      title: c.cards.statusDoctor.title,
      badge: c.cards.statusDoctor.badge,
      body: c.cards.statusDoctor.body({
        aliases: statusDoctor.status.aliases.join(', '),
        maxBytesMiB: fmt(statusDoctor.status.maxBytesMiB),
        timeout: `${fmt(statusDoctor.status.timeoutMs / 1000)} s`,
        timeoutMin: `${fmt(statusDoctor.status.timeoutMinMs)} ms`,
        degradedMax: fmt(statusDoctor.status.degradedMax),
        incidentMax: fmt(statusDoctor.status.incidentMax),
        webIntelEndpoint: statusDoctor.status.webIntelEndpoint,
        doctorEndpoint: statusDoctor.doctor.endpoint,
        doctorScope: statusDoctor.doctor.scope,
        scoreStart: fmt(statusDoctor.doctor.scoreStart),
        scoreMin: fmt(statusDoctor.doctor.scoreMin),
        scoreMax: fmt(statusDoctor.doctor.scoreMax),
        grades: statusDoctor.doctor.grades.map((g) => `${g.grade} ≥ ${fmt(g.min)}`).join(', ') + ', F < 40',
        errorPenalty: `${fmt(statusDoctor.doctor.penaltyRules[0].max ?? 0)} (${fmt(statusDoctor.doctor.penaltyRules[0].per ?? 0)} per error)`,
        warningPenalty: `${fmt(statusDoctor.doctor.penaltyRules[1].max ?? 0)} (${fmt(statusDoctor.doctor.penaltyRules[1].per ?? 0)} per warning)`,
        envPenalty: `${fmt(statusDoctor.doctor.penaltyRules[2].max ?? 0)} (${fmt(statusDoctor.doctor.penaltyRules[2].per ?? 0)} per key)`,
        missingTestsPenalty: fmt(statusDoctor.doctor.penaltyRules[3].per ?? 0),
        maxRecommendations: fmt(statusDoctor.doctor.maxRecommendations),
        topFindings: fmt(statusDoctor.doctor.topFindings),
      }),
      note: c.cards.statusDoctor.note,
      extra: (
        <ul className="mt-3 flex min-w-0 flex-wrap gap-1.5" data-new-feature-status-doctor-facts>
          <li className={CHIP}>{statusDoctor.status.scheme}</li>
          <li className={CHIP}>{fmt(statusDoctor.status.aliasCount)} aliases</li>
          <li className={CHIP}>
            {fmt(statusDoctor.status.maxBytesMiB)} MiB · {fmt(statusDoctor.status.timeoutMs / 1000)} s
          </li>
          <li className={CHIP}>
            {fmt(statusDoctor.status.degradedMax)} components · {fmt(statusDoctor.status.incidentMax)} incidents
          </li>
          <li className={CHIP}>{statusDoctor.status.webIntelEndpoint}</li>
          <li className={CHIP}>{statusDoctor.doctor.endpoint}</li>
          <li className={CHIP}>{statusDoctor.doctor.scope}</li>
          <li className={CHIP}>
            {fmt(statusDoctor.doctor.scoreMin)}–{fmt(statusDoctor.doctor.scoreMax)} · A–F
          </li>
        </ul>
      ),
    },
    {
      key: 'builtinSkills',
      title: c.cards.builtinSkills.title,
      badge: c.cards.builtinSkills.badge,
      body: c.cards.builtinSkills.body({
        tool: builtinSkills.tool,
        playbooks: builtinSkills.playbooks.join(', '),
        count: fmt(builtinSkills.count),
        prefix: builtinSkills.prefix,
        baseUri: builtinSkills.baseUri,
        files: builtinSkills.files.join(', '),
      }),
      note: c.cards.builtinSkills.note,
      extra: (
        <ul className="mt-3 flex min-w-0 flex-wrap gap-1.5" data-new-feature-builtin-skills-facts>
          {builtinSkills.playbooks.map((playbook) => (
            <li key={playbook} className={CHIP}>
              {builtinSkills.prefix}
              {playbook}
            </li>
          ))}
          <li className={CHIP}>
            {builtinSkills.baseUri}
            {builtinSkills.prefix}
            &lt;id&gt;/{builtinSkills.files.join(', ')}
          </li>
          <li className={CHIP}>source: {builtinSkills.source}</li>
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
              <p className="mt-2 break-words t-body-sm leading-[1.45] text-faint">
                {typeof card.note === 'function' ? card.note(skillRepo.tools.join(', ')) : card.note}
              </p>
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
