import { Container } from '../components/Container'
import { SectionHeading } from '../components/SectionHeading'
import { REPO } from '../content'
import DATA from '../memory.generated.json'
import { formatNumber, useI18n } from '../i18n/index'
import { useLazyCopy } from '../i18n/useLazyCopy'

const LINK = 'underline decoration-line-strong underline-offset-4 hover:text-brand-text'
const CARD = 'min-w-0 rounded-card border border-line-strong bg-page p-4 sm:p-5'
const CHIP = 'rounded border border-line bg-panel px-1.5 py-0.5 font-mono text-[11px] leading-[1.4] text-soft'
const TOOL_BADGE = 'shrink-0 rounded border border-proof/40 bg-panel px-1.5 py-0.5 t-mono text-[11px] leading-[1.4] text-proof'

const SOURCES = [
  'src/memory.generated.json',
  'scripts/memory-data.mjs',
  'console/agent-env-mcp-server/src/tools/memory.ts',
  'console/agent-env-mcp-server/src/store/memory.ts',
  'console/docs/memory-recall.md',
  'console/docs/vector-memory.md',
]

/*
  R477: memory and search. The prose in the header comes from the generated
  numbers in src/memory.generated.json: 6 memory tools in group memory, the
  profiles that list them, schema limits, store scoring, local RAG constants
  and the recall gate thresholds. The animated example uses the real note from
  the R461 namespace test in console/tests/state.test.ts; the animation is CSS
  and stops under prefers-reduced-motion.
*/
export function MemorySearch() {
  const lazy = useLazyCopy()
  const { lang } = useI18n()
  if (!lazy) return <section id="memory-search" className="scroll-mt-24 band-page rhythm-tall" aria-busy="true" />
  const c = lazy.memorySearch
  const limits = DATA.limits
  const rag = DATA.rag
  const recall = DATA.recall
  const reachTools = DATA.gateway.reachTools.join(', ')
  const ragProfiles = rag.profiles.join(', ')
  const fmt = (value: number, digits = 0) => formatNumber(value, lang, digits)

  const stats = [
    { key: 'tools', raw: `${DATA.toolCount}/${DATA.group}`, value: `${fmt(DATA.toolCount)} · ${DATA.group}`, label: c.stats.tools },
    { key: 'profiles', raw: `${DATA.profileCount}/${DATA.claims.profiles}`, value: `${fmt(DATA.profileCount)} / ${fmt(DATA.claims.profiles)}`, label: c.stats.profiles },
    { key: 'keyMax', raw: String(limits.keyMax), value: fmt(limits.keyMax), label: c.stats.keyMax },
    { key: 'valueMax', raw: String(limits.valueMax), value: fmt(limits.valueMax), label: c.stats.valueMax },
    { key: 'tags', raw: `${limits.tagsMax}/${limits.tagMax}`, value: `${fmt(limits.tagsMax)} × ${fmt(limits.tagMax)}`, label: c.stats.tags },
    { key: 'duplicate', raw: String(limits.duplicateThreshold), value: fmt(limits.duplicateThreshold, 2), label: c.stats.duplicate },
    { key: 'searchLimit', raw: `${limits.search.defaultLimit}/${limits.search.maxLimit}`, value: `${fmt(limits.search.defaultLimit)} / ${fmt(limits.search.maxLimit)}`, label: c.stats.searchLimit },
    { key: 'listLimit', raw: `${limits.list.defaultLimit}/${limits.list.maxLimit}`, value: `${fmt(limits.list.defaultLimit)} / ${fmt(limits.list.maxLimit)}`, label: c.stats.listLimit },
    { key: 'ragChunks', raw: String(rag.constants.indexMaxChunks), value: fmt(rag.constants.indexMaxChunks), label: c.stats.ragChunks },
    { key: 'ragBytes', raw: `${rag.constants.indexMaxMiB}/${rag.constants.vectorMaxMiB}`, value: `${fmt(rag.constants.indexMaxMiB)} / ${fmt(rag.constants.vectorMaxMiB)} MiB`, label: c.stats.ragBytes },
    { key: 'vectorDim', raw: String(rag.embed.dim), value: fmt(rag.embed.dim), label: c.stats.vectorDim },
    { key: 'vectorCosine', raw: String(rag.constants.vectorMinCosine), value: fmt(rag.constants.vectorMinCosine, 2), label: c.stats.vectorCosine },
    { key: 'frozenSet', raw: `${recall.questions}+${recall.paraphraseQuestions}`, value: `${fmt(recall.questions)} + ${fmt(recall.paraphraseQuestions)}`, label: c.stats.frozenSet },
    { key: 'gate', raw: `${recall.thresholds.ragRecallAt1Min}/${recall.thresholds.ragRecallAt5Min}`, value: `${fmt(recall.thresholds.ragRecallAt1Min, 2)} / ${fmt(recall.thresholds.ragRecallAt5Min, 2)}`, label: c.stats.gate },
    { key: 'latency', raw: `${recall.thresholds.ragMedianMsMax}/${recall.thresholds.ragP95MsMax}`, value: `${fmt(recall.thresholds.ragMedianMsMax)} / ${fmt(recall.thresholds.ragP95MsMax)}`, label: c.stats.latency },
  ]

  const cards = [
    {
      key: 'save',
      title: c.cards.saveTitle,
      tool: 'memory_set',
      body: c.cards.saveBody(fmt(limits.keyMax), fmt(limits.valueMax), fmt(limits.tagsMax), fmt(limits.tagMax)),
    },
    {
      key: 'search',
      title: c.cards.searchTitle,
      tool: 'memory_search',
      body: c.cards.searchBody(
        fmt(limits.search.excerptChars),
        fmt(limits.search.excerptBefore),
        fmt(limits.search.defaultLimit),
        fmt(limits.search.maxLimit),
      ),
    },
    {
      key: 'recall',
      title: c.cards.recallTitle,
      tool: 'rag_search',
      body: c.cards.recallBody(
        fmt(rag.embed.dim),
        fmt(rag.constants.vectorMinCosine, 2),
        fmt(recall.questions),
        fmt(recall.paraphraseQuestions),
        ragProfiles,
        rag.group,
      ),
      note: c.cards.recallLimit,
    },
  ]

  return (
    <section
      id="memory-search"
      className="scroll-mt-24 band-page rhythm-tall"
      aria-labelledby="memory-search-title"
      data-memory-search
    >
      <Container>
        <SectionHeading
          id="memory-search-title"
          eyebrow={c.eyebrow}
          title={c.title}
          sub={c.sub(DATA.toolCount, DATA.profileCount, DATA.claims.profiles, DATA.group)}
        />

        <div className="col-span-12 mt-10 grid min-w-0 gap-x-10 gap-y-8 border-t border-line pt-8 lg:grid-cols-12">
          <div className="min-w-0 grid content-start gap-4 lg:col-span-7">
            <figure className={CARD} data-memory-demo aria-labelledby="memory-demo-title">
              <figcaption id="memory-demo-title" className="break-words t-body font-semibold text-fg">
                {c.demo.title}
              </figcaption>
              <div className="mt-4 grid min-w-0 items-center gap-3 sm:grid-cols-[minmax(0,1fr)_auto_minmax(0,1fr)]">
                <div className="memory-demo-q min-w-0 rounded-[10px] border border-line bg-panel p-3" data-memory-demo-question>
                  <p className="t-mono text-[10px] uppercase tracking-[0.08em] text-faint">{c.demo.questionBadge}</p>
                  <p className="mt-1.5 break-words t-body-sm leading-[1.45] text-fg">{c.demo.question}</p>
                </div>
                <div className="flex min-w-0 items-center justify-center gap-2 sm:flex-col" aria-hidden="true">
                  <svg viewBox="0 0 56 16" className="memory-demo-arrow h-4 w-14 rotate-90 text-brand-text sm:rotate-0" fill="none">
                    <path className="memory-demo-arrow-line" d="M2 8h44" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" />
                    <path d="M40 3l8 5-8 5" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" />
                  </svg>
                  <p className="t-mono text-[10px] leading-[1.4] text-faint">{c.demo.queryLabel}</p>
                </div>
                <div className="memory-demo-a min-w-0 rounded-[10px] border border-proof/40 bg-panel p-3" data-memory-demo-answer>
                  <p className="break-words t-mono text-[10px] uppercase tracking-[0.08em] text-proof">{c.demo.hitBadge}</p>
                  <p className="mt-1.5 break-all t-mono text-[11px] leading-[1.4] text-faint" data-memory-demo-key>
                    {c.demo.noteKey}
                  </p>
                  <p className="mt-1.5 break-words t-body-sm leading-[1.45] text-fg">{c.demo.noteValue}</p>
                </div>
              </div>
              <div className="mt-3 flex min-w-0 flex-wrap items-center gap-2 border-t border-line pt-3">
                <span className="t-mono text-[11px] text-faint">{c.demo.queryLabel}:</span>
                <code className="min-w-0 break-all rounded border border-line bg-page px-1.5 py-0.5 t-mono text-[11px] leading-[1.4] text-amber">
                  {c.demo.query}
                </code>
              </div>
              <p className="mt-2 break-words t-body-sm leading-[1.45] text-faint">{c.demo.caption}</p>
            </figure>

            <div className="grid min-w-0 gap-4" data-memory-cards>
              {cards.map((card) => (
                <div key={card.key} className={CARD} data-memory-card={card.key}>
                  <div className="flex min-w-0 flex-wrap items-baseline justify-between gap-x-3 gap-y-1">
                    <h3 className="min-w-0 break-words t-body font-semibold text-fg">{card.title}</h3>
                    <span className={TOOL_BADGE}>{card.tool}</span>
                  </div>
                  <p className="mt-2 break-words t-body-sm leading-[1.45] text-muted">{card.body}</p>
                  {card.note && <p className="mt-2 break-words t-body-sm leading-[1.45] text-faint">{card.note}</p>}
                </div>
              ))}
            </div>
          </div>

          <div className="min-w-0 grid content-start gap-4 lg:col-span-5">
            <div className={CARD} data-memory-isolation>
              <h3 className="break-words t-body font-semibold text-fg">{c.isolation.title}</h3>
              <p className="mt-2 break-words t-body-sm leading-[1.45] text-muted">{c.isolation.body}</p>
              <div className="mt-3 grid min-w-0 gap-2 rounded-[10px] border border-line bg-panel p-3" data-memory-namespace-example>
                <p className="t-mono text-[10px] uppercase tracking-[0.08em] text-faint">{c.isolation.keysLabel}</p>
                <code className="min-w-0 break-all t-mono text-[11px] leading-[1.5] text-soft">{c.isolation.gatewayKey}</code>
                <code className="min-w-0 break-all t-mono text-[11px] leading-[1.5] text-soft">{c.isolation.codingKey}</code>
                <p className="break-words t-body-sm leading-[1.45] text-faint">{c.isolation.sameFact}</p>
              </div>
              <div className="mt-3">
                <p className="t-mono text-[10px] uppercase tracking-[0.08em] text-faint">{c.isolation.profilesLabel}</p>
                <ul className="mt-1.5 flex min-w-0 flex-wrap gap-1.5" data-memory-profiles>
                  {DATA.profiles.map((profile) => (
                    <li key={profile.id} className={CHIP} data-memory-profile={profile.id} data-memory-profile-count={profile.count}>
                      {profile.id} <span className="text-faint">{fmt(profile.count)}</span>
                    </li>
                  ))}
                </ul>
                <p className="mt-2 break-words t-body-sm leading-[1.45] text-muted" data-memory-gateway>
                  {c.isolation.gateway(reachTools)}
                </p>
              </div>
              <p className="mt-3 break-words t-body-sm leading-[1.45] text-muted" data-memory-list-prefix>
                {c.isolation.listPrefix}
              </p>
            </div>

            <div className={CARD} data-memory-stats>
              <h3 className="break-words t-body font-semibold text-fg">{c.statsTitle}</h3>
              <ul className="mt-3 flex min-w-0 flex-wrap gap-1.5" data-memory-tools>
                {DATA.tools.map((tool) => (
                  <li key={tool} className={CHIP} data-memory-tool={tool}>
                    {tool}
                  </li>
                ))}
              </ul>
              <ul className="mt-3 grid min-w-0 grid-cols-2 gap-2 sm:grid-cols-3">
                {stats.map((stat) => (
                  <li
                    key={stat.key}
                    className="min-w-0 rounded-[10px] border border-line bg-panel p-2.5"
                    data-memory-stat={stat.key}
                    data-memory-value={stat.raw}
                  >
                    <p className="break-words font-mono text-[15px] leading-[1.2] text-brand-text">{stat.value}</p>
                    <p className="mt-1 break-words text-[11px] leading-[1.35] text-faint">{stat.label}</p>
                  </li>
                ))}
              </ul>
              <p className="mt-3 break-words t-body-sm leading-[1.45] text-faint" data-memory-stats-note>
                {c.statsNote(DATA.claims.version, reachTools)}
              </p>
            </div>

            <div className={CARD} data-memory-sources>
              <h3 className="break-words t-body font-semibold text-fg">{c.sourceLabel}</h3>
              <p className="mt-2 flex min-w-0 flex-wrap items-baseline gap-x-2 gap-y-1 t-mono text-[11px] leading-[1.5] text-faint">
                {SOURCES.map((path, index) => (
                  <span key={path} className="min-w-0 break-all">
                    <a href={`${REPO}/blob/main/${path}`} target="_blank" rel="noreferrer" className={LINK} data-memory-source={path}>
                      {path}
                    </a>
                    {index < SOURCES.length - 1 && <span aria-hidden> · </span>}
                  </span>
                ))}
              </p>
            </div>
          </div>
        </div>
      </Container>
    </section>
  )
}
