import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { mkdir, mkdtemp, readFile, rm, truncate, utimes, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { config } from '../agent-env-mcp-server/src/config.js'
import {
  InvalidRagCollectionError,
  RagIndexFullError,
  RagStore,
  RAG_INDEX_MAX_BYTES,
  RAG_INDEX_MAX_CHUNKS,
  RAG_FUSION_LEXICAL_COSINE_WEIGHT,
  RAG_FUSION_LEXICAL_SCALE,
  RAG_FUSION_OVERTAKE_COSINE_MARGIN,
  RAG_FUSION_OVERTAKE_RAW_RATIO,
  RAG_FUSION_VECTOR_WEIGHT,
  RAG_MIN_SCORE,
  RAG_VECTOR_MAX_BYTES,
  RAG_VECTOR_MAX_ENTRIES,
  isRagScoreAccepted,
  type RagChunk,
} from '../agent-env-mcp-server/src/store/rag.js'
import {
  LocalRagEmbedder,
  RAG_EMBED_VERSION,
  RAG_LOCAL_EMBED_DIM,
  RAG_LOCAL_EMBED_DIM_V2,
  ragBilingualExpansions,
  type RagEmbedder,
} from '../agent-env-mcp-server/src/store/rag-embed.js'

const dir = await mkdtemp(join(tmpdir(), 'rag-integrity-'))
try {
  const file = join(dir, 'index.json')
  // R408: these R392/R398/R359 checks cover the lexical-only path; hybrid
  // vector ranking has its own R406/R408 checks below.
  const store = new RagStore(file, { ...config, workspaceDir: dir }, { embedder: null })
  await store.init()
  const chunks = async (): Promise<RagChunk[]> => JSON.parse(await readFile(file, 'utf8')).chunks
  const lines = ['a'.repeat(100), 'b'.repeat(100), 'c'.repeat(240), 'd'.repeat(180)]
  const doc = { title: 'sample', content: lines.join('\n'), chunkSize: 300 }
  {
    const path = join(dir, 'batch.json')
    const batch = new RagStore(path, { ...config, workspaceDir: dir }, { embedder: null, maxChunks: 4 })
    await batch.init()
    const other = { title: 'other', content: 'searchable kiwi' }
    assert.deepEqual(await batch.ingestTextBatch([]), [])
    const results = await batch.ingestTextBatch([doc, other, doc])
    assert.deepEqual(results.map(r => r.chunksAdded), [3, 1, 0])
    assert.equal((await batch.search({ query: 'kiwi' })).hits[0]?.title, 'other')
    const saved = await readFile(path, 'utf8')
    await assert.rejects(batch.ingestTextBatch([{ ...other, content: 'replaced' }, { ...doc, content: '' }]), /empty/)
    await assert.rejects(batch.ingestTextBatch([{ ...other, title: 'extra' }]), RagIndexFullError)
    await assert.rejects(batch.ingestTextBatch(Array(65).fill(doc)), RangeError)
    assert.equal(await readFile(path, 'utf8'), saved)
    const [replacement] = await batch.ingestTextBatch([{ ...other, content: 'pear' }])
    assert.equal(replacement?.replaced, true)
    assert.equal((await batch.search({ query: 'kiwi' })).hits.length, 0)
  }
  const first = await store.ingestText(doc)
  assert.equal(first.chunksAdded, 3)
  assert.deepEqual((await chunks()).map(c => c.endLine), [2, 3, 4])
  assert.equal((await store.ingestText(doc)).chunksAdded, 0)
  assert.deepEqual((await store.ingestText({ ...doc, tags: ['updated'] })).document.tags, ['updated'])
  const large = 'a'.repeat(299) + '😀' + 'x'.repeat(800) + 'needle'
  const result = await store.ingestText({ ...doc, content: large })
  assert.deepEqual(result.document.tags, ['updated'])
  const parts = await chunks()
  assert.equal(parts.map(c => c.text).join(''), large)
  assert(parts.every(c => c.text.length <= 300 && c.startLine === 1 && c.endLine === 1 && !/[\uD800-\uDBFF]$/.test(c.text)))
  await store.ingestText({ ...doc, content: large, chunkSize: 2000 })
  assert.equal((await chunks()).length, 1)
  assert.match((await store.search({ query: 'needle' })).hits[0]!.excerpt, /needle/)
  await writeFile(join(dir, 'test.txt'), 'workspace test data')
  const opts = { path: 'test.txt', collection: 'workspace' }
  assert.equal((await store.indexWorkspace(opts)).totalChunksAdded, 1)
  assert.equal((await store.indexWorkspace(opts)).totalChunksAdded, 0)
  await store.ingestText({ collection: 'workspace', title: 'test.txt', content: 'manual text' })
  assert.equal((await store.listCollections()).documents.length, 3)
  // R204: a single workspace file over 256 KiB is skipped, not read into memory.
  const bigFile = join(dir, 'big.txt')
  await writeFile(bigFile, 'x', 'utf8')
  await truncate(bigFile, 300_000)
  const bigResult = await store.indexWorkspace({ path: 'big.txt', collection: 'workspace' })
  assert.equal(bigResult.indexedFiles, 0)
  assert.equal(bigResult.totalChunksAdded, 0)
  assert.deepEqual(bigResult.files, [])

  // R332 / T101: natural-language queries must find snake_case constants and
  // code identifiers without typing the identifier exactly.
  for (const index of [1, 2, 3]) {
    await store.ingestText({
      collection: 'retry',
      title: `retry-guide-${index}.md`,
      sourcePath: `retry-guide-${index}.md`,
      content: `Retry guide ${index}. A short retry guide about retry attempts and backoff.`,
    })
  }
  const retryDoc = await store.ingestText({
    collection: 'retry',
    title: 'retry-policy.ts',
    sourcePath: 'retry-policy.ts',
    content: 'export function runWithRetry() {\n  return MAX_RETRY_ATTEMPTS\n}\nexport const MAX_RETRY_ATTEMPTS = 3\n',
  })
  assert.ok(retryDoc.document.id)
  const natural = await store.search({ query: 'Where is the maximum number of retry attempts defined?', collection: 'retry', limit: 5 })
  assert.equal(natural.hits[0]?.sourcePath, 'retry-policy.ts', 'a natural-language query must rank the constant document first')

  // The citation must actually contain the evidence, even for a paraphrase.
  const source = ['// retry guide', ...Array(32).fill('// general implementation notes'),
    'export const MAX_RETRY_ATTEMPTS = 7', 'class Worker { constructor() {} }'].join('\n')
  await store.ingestText({ collection: 'evidence', title: 'policy.ts', sourcePath: 'policy.ts',
    content: source, chunkSize: 2000 })
  const evidence = await store.search({ collection: 'evidence', query: 'What is the maximum number of retry attempts?' })
  const hit = evidence.hits[0]!
  assert.equal(hit.sourcePath, 'policy.ts')
  assert.ok(hit.excerpt.includes('MAX_RETRY_ATTEMPTS = 7'), 'excerpt must include the answer')
  assert.ok(hit.excerpt.length <= 700)
  assert.ok(source.split('\n').slice(hit.startLine - 1, hit.endLine).join('\n').includes(hit.excerpt))
  assert.equal((await store.search({ collection: 'evidence', query: 'Where is the constructor?' })).hits.length, 1)
  assert.deepEqual((await store.search({ collection: 'evidence', query: 'What is the lunar orbital velocity?' })).hits, [])

  const policy = '📘'.repeat(460) + '\nTermin archiwizacji raportów wynosi 21 dni.\n' + '📗'.repeat(350)
  await store.ingestText({ collection: 'evidence', title: 'raporty', sourcePath: 'raporty.md',
    content: policy, chunkSize: 2000 })
  const polish = await store.search({ collection: 'evidence', query: 'Jaki jest termin archiwizacji raportów?' })
  assert.equal(polish.hits[0]?.sourcePath, 'raporty.md')
  const excerpt = polish.hits[0]!.excerpt
  assert.ok(excerpt.includes('21 dni') && policy.includes(excerpt))
  assert.doesNotMatch(excerpt, /^[\uDC00-\uDFFF]|[\uD800-\uDBFF]$/)
  assert.deepEqual((await store.search({ collection: 'retry', query: 'archiwizacji raportów' })).hits, [])
  await store.ingestText({ collection: 'questions', title: 'policy.md',
    content: 'Jaka jest procedura archiwizacji? This guide explains what this does. Jest runs the tests.' })
  const questions = (query: string) => store.search({ collection: 'questions', query })
  for (const query of ['Jaka jest temperatura Neptuna?', 'Does this telescope detect quasars?', 'Czy jest tam krater?']) {
    assert.deepEqual((await questions(query)).hits, [], query)
  }
  for (const query of ['Jaka jest procedura archiwizacji?', 'Jest', 'Jak uruchomić Jest?', 'How does Jest work?', 'What does this guide explain?']) {
    assert.equal((await questions(query)).hits[0]?.title, 'policy.md', query)
  }
  console.log('PASS RAG bilingual evidence excerpts, collection boundaries and unsupported question')

  // R332 / T101: the cached index must refresh after a workspace file changes.
  const refreshPath = join(dir, 'refresh.txt')
  await writeFile(refreshPath, 'alpha policy for the old release gate')
  await store.indexWorkspace({ path: 'refresh.txt', collection: 'refresh' })
  const beforeChange = await store.search({ query: 'old release gate', collection: 'refresh', limit: 5 })
  assert.match(beforeChange.hits[0]?.excerpt ?? '', /old release gate/)
  await writeFile(refreshPath, 'omega policy for the new deploy gate')
  const refreshed = await store.indexWorkspace({ path: 'refresh.txt', collection: 'refresh' })
  assert.equal(refreshed.indexedFiles, 1)
  const afterChange = await store.search({ query: 'new deploy gate', collection: 'refresh', limit: 5 })
  assert.match(afterChange.hits[0]?.excerpt ?? '', /new deploy gate/)
  const gone = await store.search({ query: 'old release gate', collection: 'refresh', limit: 5 })
  assert.equal(gone.hits.some((hit) => /old release gate/.test(hit.excerpt)), false, 'stale text must not stay after a refresh')

  // The text stays identical, but adding blank lines moves its citation.
  const movedText = 'omega policy for the new deploy gate'
  await writeFile(refreshPath, '\r\n  \r\n' + movedText + '\r\n\r\n')
  await store.indexWorkspace({ path: 'refresh.txt', collection: 'refresh' })
  const moved = (await store.search({ query: 'new deploy gate', collection: 'refresh' })).hits[0]!
  assert.deepEqual([moved.startLine, moved.endLine, moved.excerpt], [3, 3, movedText])
  await store.ingestText({ collection: 'offset', title: 'lines', content: '\n\n' + large, chunkSize: 300 })
  const longHit = (await store.search({ collection: 'offset', query: 'needle' })).hits[0]!
  assert.deepEqual([longHit.startLine, longHit.endLine], [3, 3])

  // An explicit path must obey the same extension filter as a directory walk.
  const filtered = await store.indexWorkspace({ path: 'refresh.txt', collection: 'filtered', extensions: ['md'] })
  assert.equal(filtered.indexedFiles, 0)
  assert.equal((await store.search({ collection: 'filtered', query: 'omega' })).totalCandidates, 0)
  const allowed = await store.indexWorkspace({ path: 'refresh.txt', collection: 'filtered', extensions: ['TXT'] })
  assert.deepEqual(allowed.files, ['refresh.txt'])

  // Invalid identifiers must not silently read, write or delete another collection.
  await store.ingestText({ collection: 'team-one', title: 'sentinel', content: 'sentinel' })
  const snapshot = await readFile(file, 'utf8')
  for (const collection of ['', ' ', '!!!', '-oops', 'x'.repeat(50)]) {
    await assert.rejects(store.deleteCollection(collection), InvalidRagCollectionError)
    await assert.rejects(store.search({ query: 'needle', collection }), InvalidRagCollectionError)
    await assert.rejects(store.ingestText({ ...doc, collection }), InvalidRagCollectionError)
    await assert.rejects(store.indexWorkspace({ ...opts, collection }), InvalidRagCollectionError)
  }
  await assert.rejects(store.deleteCollection('team one'), InvalidRagCollectionError)
  assert.equal(await readFile(file, 'utf8'), snapshot)
  assert.equal(await store.deleteCollection('team-one'), 1)
  assert.equal(await store.deleteCollection('team-one'), 0)

  // Another worker can atomically replace an index with the same size and timestamp.
  const workerFile = join(dir, 'shared-index.json')
  const writer = new RagStore(workerFile, { ...config, workspaceDir: dir })
  const reader = new RagStore(workerFile, { ...config, workspaceDir: dir })
  await writer.init()
  const timestamp = new Date('2026-01-01T00:00:00Z')
  for (const word of ['alpha', 'bravo']) {
    await writer.ingestText({ title: 'shared', content: word })
    await utimes(workerFile, timestamp, timestamp)
    assert.equal((await reader.search({ query: word })).hits[0]?.excerpt, word)
  }
  assert.deepEqual((await reader.search({ query: 'alpha' })).hits, [])

  // The shared cache must not mix BM25 statistics between collections.
  const scoped = { collection: 'default', query: 'bravo' }
  const isolated = await reader.search(scoped)
  await writer.ingestText({ collection: 'other', title: 'other', content: 'bravo '.repeat(60) })
  assert.equal((await reader.search({ query: 'bravo' })).hits.length, 2)
  assert.deepEqual(await reader.search(scoped), isolated)
  assert.equal(await writer.deleteCollection('default'), 1)
  assert.deepEqual((await reader.search(scoped)).hits, [])

  // Count index reads, independent of CPU speed. A failed build must not
  // poison the cache even when the file stamp remains unchanged.
  const cold = new RagStore(workerFile, { ...config, workspaceDir: dir })
  const load = cold['readFile'].bind(cold)
  let reads = 0
  cold['readFile'] = async () => {
    if (++reads === 1) throw new Error('transient read failure')
    return load()
  }
  await assert.rejects(cold.search(scoped), /transient read failure/)
  const mixed = await Promise.all([
    cold.search(scoped),
    cold.search({ query: 'bravo', collection: 'other' }),
    cold.search({ query: 'alpha' }),
  ])
  assert.equal(reads, 2)
  assert.deepEqual(mixed.map(result => result.hits.length), [0, 1, 0])

  // R339 / T105: the fixed regression gate uses artificial reports, so the
  // exit codes never depend on wall-clock timing or on the current corpus.
  const consoleRoot = join(dirname(fileURLToPath(import.meta.url)), '..')
  const frozenHash = (
    await readFile(join(consoleRoot, 'docs', 'eval', 'memory-recall', 'memory-recall-questions.json.sha256'), 'utf8')
  ).trim().split(/\s+/)[0]!
  const tsxCli = join(consoleRoot, 'node_modules', 'tsx', 'dist', 'cli.mjs')
  let gateReportSeq = 0
  const runGate = async (rag: Record<string, number>) => {
    gateReportSeq += 1
    const reportPath = join(dir, `gate-report-${gateReportSeq}.json`)
    await writeFile(
      reportPath,
      JSON.stringify({ frozenSet: { sha256: frozenHash }, rag }),
      'utf8',
    )
    return spawnSync(
      process.execPath,
      [tsxCli, join(consoleRoot, 'scripts', 'memory-recall-eval.mts'), '--gate', '--report', reportPath],
      { cwd: consoleRoot, encoding: 'utf8' },
    )
  }
  const exact = await runGate({ recallAt1: 0.65, recallAt5: 0.85, medianMs: 250, p95Ms: 400 })
  assert.equal(exact.status, 0, `exact thresholds must exit 0: ${exact.stdout}${exact.stderr}`)
  assert.match(exact.stdout, /GATE PASS: 4\/4 thresholds met/)
  const safe = { recallAt1: 0.9, recallAt5: 0.9, medianMs: 100, p95Ms: 150 }
  const brokenCases: Array<[string, Record<string, number>, string]> = [
    ['recall@1 below minimum', { ...safe, recallAt1: 0.64 }, 'rag recall@1'],
    ['recall@5 below minimum', { ...safe, recallAt5: 0.84 }, 'rag recall@5'],
    ['median latency above maximum', { ...safe, medianMs: 251 }, 'rag median latency'],
    ['p95 latency above maximum', { ...safe, p95Ms: 401 }, 'rag p95 latency'],
  ]
  for (const [name, rag, metric] of brokenCases) {
    const result = await runGate(rag)
    const output = `${result.stdout}${result.stderr}`
    assert.equal(result.status, 1, `${name} must exit 1: ${output}`)
    assert.match(result.stdout, /GATE FAIL:/, `${name} must print a gate failure: ${output}`)
    assert.ok(output.includes(metric), `${name} must name ${metric}: ${output}`)
  }

  // R359: stable ranking gives the same order for the same data, also after a
  // cache rebuild from disk.
  await store.ingestText({ collection: 'stable', title: 'stable-a.md', sourcePath: 'stable-a.md',
    content: 'The release window policy keeps a stable release review window of seven days.' })
  await store.ingestText({ collection: 'stable', title: 'stable-b.md', sourcePath: 'stable-b.md',
    content: 'A release review policy describes the release window and the review steps.' })
  await store.ingestText({ collection: 'stable', title: 'stable-c.md', sourcePath: 'stable-c.md',
    content: 'Unrelated notes about cafeterias and office plants.' })
  const stableQuery = { query: 'release window policy review', collection: 'stable', limit: 5 }
  const stableFirst = await store.search(stableQuery)
  const stableSecond = await store.search(stableQuery)
  const stableShape = (hits: typeof stableFirst.hits) =>
    hits.map((item) => [item.sourcePath, item.chunkIndex, item.score])
  assert.ok(stableFirst.hits.length >= 2)
  assert.deepEqual(stableShape(stableSecond.hits), stableShape(stableFirst.hits), 'same data must give the same ranked hits')
  const reopened = new RagStore(file, { ...config, workspaceDir: dir }, { embedder: null })
  await reopened.init()
  const stableReopened = await reopened.search(stableQuery)
  assert.deepEqual(stableShape(stableReopened.hits), stableShape(stableFirst.hits), 'a rebuilt cache must give the same ranked hits')

  // R359: section-boundary trimming keeps a markdown section intact. A chunk
  // that would overflow stops before the next heading, and the next chunk
  // starts exactly at that heading line.
  const introLine = 'intro '.repeat(35).trimEnd()
  const alphaLine = 'alpha '.repeat(40).trimEnd()
  const betaLine = 'beta '.repeat(40).trimEnd()
  const sectionContent = ['# Title', '', introLine, '', '## Alpha', '', alphaLine, '', '## Beta', '', betaLine].join('\n')
  const sectionDoc = await store.ingestText({ collection: 'sections', title: 'guide.md', sourcePath: 'guide.md',
    content: sectionContent, chunkSize: 300 })
  const sectionChunks = (await chunks()).filter((chunk) => chunk.docId === sectionDoc.document.id)
  const introChunk = sectionChunks.find((chunk) => chunk.text.includes(introLine))
  const alphaChunk = sectionChunks.find((chunk) => chunk.text.includes('## Alpha'))
  assert.ok(introChunk && alphaChunk)
  assert.equal(alphaChunk.text.startsWith('## Alpha'), true, 'the section chunk must start at its heading')
  assert.equal(alphaChunk.startLine, 5, 'the section chunk must start on the heading line')
  assert.equal(introChunk.text.includes('## Alpha'), false, 'the previous chunk must stop before the next heading')

  // R359: Polish query words map to English and general synonyms expand the
  // query offline; both helpers are deterministic and need no network or model.
  await store.ingestText({ collection: 'plen', title: 'slow.md', sourcePath: 'slow.md',
    content: 'Save a memory note about repository commits and recent changes in the project.' })
  await store.ingestText({ collection: 'plen', title: 'other.md', sourcePath: 'other.md',
    content: 'Release notes for the repository list the commit history of the project.' })
  const polishToEnglish = await store.search({ collection: 'plen', query: 'zapisz notatkę o repozytorium commitów', limit: 5 })
  assert.equal(polishToEnglish.hits[0]?.sourcePath, 'slow.md', 'a Polish question must match the English document')

  await store.ingestText({ collection: 'synonyms', title: 'recent.md', sourcePath: 'recent.md',
    content: 'Recent commits in the repository.' })
  await store.ingestText({ collection: 'synonyms', title: 'unrelated.md', sourcePath: 'unrelated.md',
    content: 'Office cafeteria opening hours for visitors.' })
  const synonymQuery = await store.search({ collection: 'synonyms', query: 'latest commits', limit: 5 })
  assert.equal(synonymQuery.hits[0]?.sourcePath, 'recent.md', 'the latest/recent synonym group must match')

  await store.ingestText({ collection: 'constsyn', title: 'limits.ts', sourcePath: 'limits.ts',
    content: 'export const PAGE_LIMIT = 5\n' })
  await store.ingestText({ collection: 'constsyn', title: 'prose.md', sourcePath: 'prose.md',
    content: 'This page explains common limits in prose, and says nothing about a code constant.\n' })
  const constQuery = await store.search({ collection: 'constsyn', query: 'page limit constant', limit: 5 })
  assert.equal(constQuery.hits[0]?.sourcePath, 'limits.ts', 'the constant/const synonym group must match')

  // R359: minimum score boundary: a hit just above the threshold stays, a hit
  // just below (and the exact threshold) drops.
  assert.equal(isRagScoreAccepted(RAG_MIN_SCORE), false)
  assert.equal(isRagScoreAccepted(RAG_MIN_SCORE - 0.0001), false)
  assert.equal(isRagScoreAccepted(RAG_MIN_SCORE + 0.0001), true)
  console.log('PASS R359 stable ranking, section-boundary trimming, PL/EN and synonym matching, minimum score boundary')

  // R392: the answer lives only in a late short section whose heading is its
  // only match (heading weight 0.3), so BM25F scores that section low next to
  // the long intro. The section chunk must still be returned in the top hits.
  const noisyIntro = Array.from({ length: 4 }, (_, i) =>
    `Quota note ${i}: ${'quota '.repeat(30).trimEnd()}`).join('\n')
  const lowSection = await store.ingestText({ collection: 'lowsection', title: 'runbook.md', sourcePath: 'runbook.md',
    content: ['# Runbook', '', noisyIntro, '', '## Recovery', '', 'Follow these steps after an outage.'].join('\n'),
    chunkSize: 300 })
  const lowQuery = await store.search({ collection: 'lowsection', query: 'quota recovery', limit: 5 })
  const answerChunk = (await chunks()).find((chunk) =>
    chunk.docId === lowSection.document.id && chunk.text.includes('## Recovery'))
  assert.ok(answerChunk, 'the Recovery section must have its own chunk')
  const answerHit = lowQuery.hits.find((hit) =>
    hit.docId === lowSection.document.id && hit.excerpt.includes('## Recovery'))
  assert.ok(answerHit, 'a query answered only in the low-scoring Recovery section must return that section chunk')
  assert.ok(answerHit.score > RAG_MIN_SCORE, 'the low-scoring section hit must still clear the minimum score')

  // R392: rag-lexicon.ts is agent-facing source and must stay ASCII. Polish
  // diacritics belong in \\uXXXX escapes so no raw non-ASCII byte returns.
  const lexiconBytes = await readFile(join(dirname(fileURLToPath(import.meta.url)), '..', 'agent-env-mcp-server', 'src', 'store', 'rag-lexicon.ts'))
  const nonAsciiAt = [...lexiconBytes].findIndex((byte) => byte > 0x7f)
  assert.equal(nonAsciiAt, -1, `rag-lexicon.ts must contain no non-ASCII byte (first at offset ${nonAsciiAt})`)
  console.log('PASS R392 low-scoring section answer and ASCII-only rag-lexicon.ts')

  // R398: the index has a real budget, derived from the document set. Tests
  // use a small budget override so the caps can be reached exactly.
  assert.equal(RAG_INDEX_MAX_CHUNKS, 8192)
  assert.equal(RAG_INDEX_MAX_BYTES, 16 * 1024 * 1024)
  const budgetConfig = { ...config, workspaceDir: dir }
  const chunkTextBytes = (list: RagChunk[]) =>
    list.reduce((sum, chunk) => sum + Buffer.byteLength(chunk.text, 'utf8'), 0)

  // Chunk cap: exactly at the limit adds nothing; one chunk over drops the
  // lowest-value chunk, records it, and the same inputs give the same drops.
  const runEviction = async (name: string) => {
    const storePath = join(dir, `budget-${name}.json`)
    const budgetStore = new RagStore(storePath, budgetConfig, { maxChunks: 4, maxBytes: 1_000_000 })
    await budgetStore.init()
    const docA = await budgetStore.ingestText({ collection: 'budget', title: 'a.txt', sourcePath: 'a.txt', content: lines.join('\n'), chunkSize: 300 })
    await budgetStore.ingestText({ collection: 'budget', title: 'b.txt', sourcePath: 'b.txt', content: 'bravo one chunk', chunkSize: 300 })
    let state = JSON.parse(await readFile(storePath, 'utf8')) as {
      chunks: RagChunk[]
      evictionLog?: Array<{ chunkId: string; docId: string; reason: string; sourcePath: string; startLine: number; endLine: number }>
    }
    assert.equal(state.chunks.length, 4, 'exactly the chunk limit must be accepted')
    assert.equal(state.evictionLog?.length ?? 0, 0, 'exactly at the limit must not evict')
    await budgetStore.ingestText({ collection: 'budget', title: 'c.txt', sourcePath: 'c.txt', content: 'charlie one chunk', chunkSize: 300 })
    state = JSON.parse(await readFile(storePath, 'utf8'))
    assert.equal(state.chunks.length, 4, 'one chunk over must stay at the cap')
    assert.equal(state.evictionLog?.length, 1, 'one drop must be recorded')
    assert.equal(state.evictionLog?.[0]?.chunkId, `${docA.document.id}_c0`)
    assert.equal(state.evictionLog?.[0]?.reason, 'lowest-value')
    assert.equal(state.evictionLog?.[0]?.docId, docA.document.id)
    return {
      chunkRefs: state.chunks.map((chunk) => `${chunk.sourcePath}:${chunk.chunkIndex}`),
      droppedRefs: state.evictionLog!.map((entry) => `${entry.sourcePath}:${entry.startLine}-${entry.endLine}`),
    }
  }
  const evictionOne = await runEviction('one')
  const evictionTwo = await runEviction('two')
  assert.deepEqual(evictionTwo, evictionOne, 'eviction must be deterministic')

  // Byte cap: exactly at the limit adds nothing; one chunk over stays under.
  const previewPath = join(dir, 'budget-bytes-preview.json')
  const previewStore = new RagStore(previewPath, budgetConfig, { maxChunks: 1000, maxBytes: 1_000_000 })
  await previewStore.init()
  await previewStore.ingestText({ collection: 'bytes', title: 'two.txt', sourcePath: 'two.txt', content: lines.join('\n'), chunkSize: 300 })
  const previewChunks = (JSON.parse(await readFile(previewPath, 'utf8')).chunks as RagChunk[])
  const exactBytes = chunkTextBytes(previewChunks)
  const bytePath = join(dir, 'budget-bytes-exact.json')
  const byteStore = new RagStore(bytePath, budgetConfig, { maxChunks: 1000, maxBytes: exactBytes })
  await byteStore.init()
  await byteStore.ingestText({ collection: 'bytes', title: 'two.txt', sourcePath: 'two.txt', content: lines.join('\n'), chunkSize: 300 })
  let byteState = JSON.parse(await readFile(bytePath, 'utf8')) as { chunks: RagChunk[]; evictionLog?: unknown[] }
  assert.equal(byteState.chunks.length, 3, 'exactly the byte limit must be accepted')
  assert.equal(byteState.evictionLog?.length ?? 0, 0)
  await byteStore.ingestText({ collection: 'bytes', title: 'extra.txt', sourcePath: 'extra.txt', content: 'extra bytes make the index go over the byte cap' })
  byteState = JSON.parse(await readFile(bytePath, 'utf8'))
  assert.ok(chunkTextBytes(byteState.chunks) <= exactBytes, 'the byte cap must hold after eviction')
  assert.equal(byteState.evictionLog?.length, 1, 'the byte cap drop must be recorded')

  // Consolidation merges near-duplicates before eviction; the kept chunk has
  // the strongest text and the source path and span of every merged part.
  const mergePath = join(dir, 'budget-merge.json')
  const mergeStore = new RagStore(mergePath, budgetConfig, { maxChunks: 2, maxBytes: 1_000_000 })
  await mergeStore.init()
  const sharedContent = 'database recovery checklist for backup restore and replay validation steps'
  await mergeStore.ingestText({ collection: 'merge', title: 'old.md', sourcePath: 'old.md', content: sharedContent })
  await mergeStore.ingestText({ collection: 'merge', title: 'new.md', sourcePath: 'new.md', content: `${sharedContent} with zanzibarcode marker` })
  // Force a same-millisecond write with IDs that sort the weaker source first.
  const tied = JSON.parse(await readFile(mergePath, 'utf8')) as {
    documents: { updatedAt: string }[]
    chunks: RagChunk[]
  }
  tied.documents[0]!.updatedAt = tied.documents[1]!.updatedAt
  tied.chunks[0]!.id = 'a-old'
  tied.chunks[1]!.id = 'z-new'
  await writeFile(mergePath, JSON.stringify(tied))
  const reloadedMerge = new RagStore(mergePath, budgetConfig, { maxChunks: 2, maxBytes: 1_000_000 })
  await reloadedMerge.init()
  await reloadedMerge.ingestText({ collection: 'merge', title: 'other.md', sourcePath: 'other.md', content: 'cafeteria opening hours for visitors' })
  const mergeState = JSON.parse(await readFile(mergePath, 'utf8')) as { chunks: RagChunk[] }
  assert.equal(mergeState.chunks.length, 2, 'consolidation must bring one chunk over back to the cap')
  const mergedChunk = mergeState.chunks.find((chunk) => chunk.text.includes('zanzibarcode'))
  assert.ok(mergedChunk, 'the merged chunk must keep the strongest text')
  assert.deepEqual(mergedChunk.sources?.map((source) => source.sourcePath).sort(), ['new.md', 'old.md'])
  const mergedHit = await reloadedMerge.search({ collection: 'merge', query: 'zanzibarcode', limit: 5 })
  assert.equal(mergedHit.hits[0]?.sourcePath, 'new.md')
  assert.ok(mergedHit.hits[0]?.excerpt.includes('zanzibarcode'))

  // Same file and section: the answer sits in the weaker part; the merge
  // keeps its line, and a query for that merged part still finds it.
  const sectionMergePath = join(dir, 'budget-section-merge.json')
  const sectionMergeStore = new RagStore(sectionMergePath, budgetConfig, { maxChunks: 2, maxBytes: 1_000_000 })
  await sectionMergeStore.init()
  const mergeBase = 'general notes about release windows and review steps repeated for length '
  const mergePartA = `## Notes\n${mergeBase}${'alpha beta gamma delta epsilon zeta '.repeat(4).trim()}`
  const mergePartB = `## Notes\n${mergeBase}${'omega '.repeat(10).trim()} quokkamarker`
  await sectionMergeStore.ingestText({ collection: 'sectionmerge', title: 'notes.md', sourcePath: 'notes.md',
    content: `${mergePartA}\n\n${mergePartB}`, chunkSize: 300 })
  const beforeFill = JSON.parse(await readFile(sectionMergePath, 'utf8')) as { chunks: RagChunk[] }
  assert.equal(beforeFill.chunks.length, 2, 'the two sections must start as two chunks')
  assert.ok(beforeFill.chunks.every((chunk) => chunk.text.startsWith('## Notes')))
  await sectionMergeStore.ingestText({ collection: 'sectionmerge', title: 'fill.txt', sourcePath: 'fill.txt', content: 'unrelated filler file' })
  const sectionMergeState = JSON.parse(await readFile(sectionMergePath, 'utf8')) as { chunks: RagChunk[] }
  assert.equal(sectionMergeState.chunks.length, 2, 'the same-section pair must merge before eviction')
  const sectionMerged = sectionMergeState.chunks.find((chunk) => chunk.text.includes('quokkamarker'))
  assert.ok(sectionMerged, 'the merged chunk must keep the answer line from the weaker part')
  assert.equal(sectionMerged.sources?.length, 2, 'every merged part keeps its source span')
  assert.notEqual(sectionMerged.sources?.[0]?.startLine, sectionMerged.sources?.[1]?.startLine)
  const sectionHit = await sectionMergeStore.search({ collection: 'sectionmerge', query: 'quokkamarker', limit: 5 })
  assert.equal(sectionHit.hits[0]?.sourcePath, 'notes.md')
  assert.ok(sectionHit.hits[0]?.excerpt.includes('quokkamarker'))

  // A file whose last chunk is evicted still answers through one short summary.
  const summaryPreviewPath = join(dir, 'budget-summary-preview.json')
  const summaryPreview = new RagStore(summaryPreviewPath, budgetConfig, { maxChunks: 10, maxBytes: 1_000_000 })
  await summaryPreview.init()
  const atlasContent = `## Atlas\natlasneedle ${'atlas detail '.repeat(40)}`
  const bravoContent = `## Bravo\nbravodetail ${'bravo detail '.repeat(40)}`
  await summaryPreview.ingestText({ collection: 'summary', title: 'atlas.txt', sourcePath: 'atlas.txt', content: atlasContent, chunkSize: 2000 })
  await summaryPreview.ingestText({ collection: 'summary', title: 'bravo.txt', sourcePath: 'bravo.txt', content: bravoContent, chunkSize: 2000 })
  const previewSummaryChunks = (JSON.parse(await readFile(summaryPreviewPath, 'utf8')).chunks as RagChunk[])
  const bravoBytes = Buffer.byteLength(previewSummaryChunks.find((chunk) => chunk.sourcePath === 'bravo.txt')!.text, 'utf8')
  const summaryPath = join(dir, 'budget-summary.json')
  const summaryStore = new RagStore(summaryPath, budgetConfig, { maxChunks: 10, maxBytes: bravoBytes + 400 })
  await summaryStore.init()
  await summaryStore.ingestText({ collection: 'summary', title: 'atlas.txt', sourcePath: 'atlas.txt', content: atlasContent, chunkSize: 2000 })
  await summaryStore.ingestText({ collection: 'summary', title: 'bravo.txt', sourcePath: 'bravo.txt', content: bravoContent, chunkSize: 2000 })
  const summaryState = JSON.parse(await readFile(summaryPath, 'utf8')) as {
    chunks: RagChunk[]
    evictionLog?: Array<{ chunkId: string; replacedBySummaryChunkId?: string }>
  }
  assert.equal(summaryState.evictionLog?.length, 1, 'the byte drop must be recorded')
  const summaryChunk = summaryState.chunks.find((chunk) => chunk.sourcePath === 'atlas.txt')
  assert.ok(summaryChunk?.isSummary, 'the file with all chunks dropped must keep one summary chunk')
  assert.ok(summaryChunk.text.length <= 280, 'the summary chunk must stay short')
  assert.equal(summaryState.evictionLog?.[0]?.replacedBySummaryChunkId, summaryChunk.id)
  assert.ok(chunkTextBytes(summaryState.chunks) <= bravoBytes + 400)
  const summaryHit = await summaryStore.search({ collection: 'summary', query: 'atlasneedle', limit: 5 })
  assert.equal(summaryHit.hits[0]?.sourcePath, 'atlas.txt', 'the file must still answer through its summary chunk')

  // A full index refuses with one clear reason code and does not grow or change.
  const fullPath = join(dir, 'budget-full.json')
  const fullStore = new RagStore(fullPath, budgetConfig, { maxChunks: 1, maxBytes: 1_000_000 })
  await fullStore.init()
  await fullStore.ingestText({ collection: 'full', title: 'one.txt', sourcePath: 'one.txt', content: 'alpha copper lantern' })
  const beforeFull = await readFile(fullPath, 'utf8')
  await assert.rejects(
    fullStore.ingestText({ collection: 'full', title: 'two.txt', sourcePath: 'two.txt', content: 'zulu marble thunder' }),
    (error: unknown) =>
      error instanceof RagIndexFullError &&
      error.code === 'RAG_INDEX_FULL' &&
      error.message.startsWith('RAG_INDEX_FULL:'),
    'a full index must refuse with the RAG_INDEX_FULL reason code',
  )
  assert.equal(await readFile(fullPath, 'utf8'), beforeFull, 'a refused write must not change the index')
  // Large index guard: a common term in thousands of chunks must not build a
  // multi-million-entry pair Map (RangeError: Map maximum size exceeded).
  const scaleStore = new RagStore(join(dir, 'consolidation-scale.json'), budgetConfig)
  const scaleChunks = Array.from({ length: 6000 }, (_, index) => ({
    id: `scale-${index}`,
    docId: `doc-${index}`,
    collection: 'scale',
    sourcePath: `scale-${index}.md`,
    title: 'scale',
    chunkIndex: 0,
    startLine: 1,
    endLine: 2,
    text: `alpha beta gamma delta epsilon common token ${index % 7}`,
    tokenCount: 8,
  })) as unknown as RagChunk[]
  const scalePair = (
    scaleStore as unknown as { findConsolidationPair(data: unknown): [number, number] | null }
  ).findConsolidationPair({ chunks: scaleChunks, documents: [] })
  assert.ok(Array.isArray(scalePair) && scalePair.length === 2, 'a large common-term index must not overrun the pair Map')
  console.log('PASS R398 memory budget caps, consolidation, deterministic eviction, summary chunk and full-index refusal')

  // R406: hybrid vector memory. Local embedder is deterministic and works
  // with no key and no network; the remote embedder is off by default.
  assert.equal(RAG_LOCAL_EMBED_DIM, 64)
  assert.equal(RAG_VECTOR_MAX_ENTRIES, RAG_INDEX_MAX_CHUNKS)
  assert.equal(RAG_VECTOR_MAX_BYTES, 12 * 1024 * 1024)
  const fixedEmbedder = (
    dimension: number,
    pick: (text: string) => number[],
    model = 'test/fixed',
  ): RagEmbedder => ({
    model,
    dimension,
    algorithm: 'fixed-test',
    version: RAG_EMBED_VERSION,
    embed: async (texts: string[]) => texts.map(pick),
  })
  const oneHot = (dimension: number) => (text: string) => {
    const vector = new Array<number>(dimension).fill(0)
    vector[0] = 1
    return vector
  }

  // R408 fusion order: lexical/(lexical + 5) + 1.5 * cosine, and the returned
  // order is the order of the fused scores.
  const fusionDocs = [
    { title: 'f1.md', content: 'retry budget backoff policy governs worker queue limits' },
    { title: 'f2.md', content: 'retry budget backoff policy governs worker queue limits extra marker' },
  ]
  const fusionQuery = 'retry budget backoff policy worker queue'
  const fusionLex = new RagStore(join(dir, 'fusion-lex.json'), budgetConfig, { embedder: null })
  await fusionLex.init()
  for (const doc of fusionDocs) {
    await fusionLex.ingestText({ collection: 'fusion', title: doc.title, sourcePath: doc.title, content: doc.content })
  }
  const fusionEmbedder = fixedEmbedder(4, (text) => {
    if (text === fusionQuery) return [1, 0, 0, 0]
    if (text.includes('extra marker')) return [1, 0, 0, 0]
    return [0, 1, 0, 0]
  })
  const fusionHyb = new RagStore(join(dir, 'fusion-hyb.json'), budgetConfig, { embedder: fusionEmbedder })
  await fusionHyb.init()
  for (const doc of fusionDocs) {
    await fusionHyb.ingestText({ collection: 'fusion', title: doc.title, sourcePath: doc.title, content: doc.content })
  }
  const lexOnly = await fusionLex.search({ collection: 'fusion', query: fusionQuery, limit: 5 })
  const hybridFusion = await fusionHyb.search({ collection: 'fusion', query: fusionQuery, limit: 5 })
  const cosByTitle: Record<string, number> = { 'f1.md': 0, 'f2.md': 1 }
  const topLex = lexOnly.hits.reduce((best, hit) => (hit.score > best.score ? hit : best))
  const scoredFusion = lexOnly.hits.map((hit) => ({
    ...hit,
    score: Number((
      hit.score / (hit.score + RAG_FUSION_LEXICAL_SCALE) +
      RAG_FUSION_LEXICAL_COSINE_WEIGHT * (cosByTitle[hit.title] ?? 0)
    ).toFixed(4)),
  }))
  const topFused = scoredFusion.find((hit) => hit.title === topLex.title)!.score
  const topCos = cosByTitle[topLex.title] ?? 0
  const expectedFusion = scoredFusion
    .map((hit) => {
      if (hit.title === topLex.title || hit.score < topFused) return hit
      const nearTie = hit.score >= topLex.score * (1 - RAG_FUSION_OVERTAKE_RAW_RATIO)
      const strongCosine = (cosByTitle[hit.title] ?? 0) >= topCos + RAG_FUSION_OVERTAKE_COSINE_MARGIN
      return nearTie && strongCosine ? hit : { ...hit, score: Number((topFused - 0.0001).toFixed(4)) }
    })
    .sort((a, b) =>
      b.score - a.score ||
      (a.sourcePath ?? a.title).localeCompare(b.sourcePath ?? b.title) ||
      a.chunkIndex - b.chunkIndex ||
      a.docId.localeCompare(b.docId))
  assert.deepEqual(
    hybridFusion.hits.map((hit) => [hit.title, hit.score]),
    expectedFusion.map((hit) => [hit.title, hit.score]),
    'fusion must order hits by normalized lexical score plus 0.2 times cosine and keep the top lexical hit first unless a near-tie has a strong cosine lead',
  )
  const f2Lex = lexOnly.hits.find((hit) => hit.title === 'f2.md')!
  const f2Hyb = hybridFusion.hits.find((hit) => hit.title === 'f2.md')!
  assert.equal(
    f2Hyb.score,
    expectedFusion.find((hit) => hit.title === 'f2.md')!.score,
  )
  assert.ok(
    f2Hyb.score > Number((f2Lex.score / (f2Lex.score + RAG_FUSION_LEXICAL_SCALE)).toFixed(4)),
    'the aligned vector must raise the fused score',
  )
  console.log('PASS R406 hybrid fusion order')

  // Byte-identical fallback: the lexical-only path returns the exact old
  // ranking JSON, with no vector file and with a vector file present.
  const goldenDocs = [
    ['alpha.md', 'maximum retry attempts policy controls worker retry backoff and timeout'],
    ['beta.md', 'deployment workflow checks the release gate before publishing'],
    ['gamma.md', 'memory index ranking keeps lexical and vector scores separate'],
  ]
  const goldenQuery = 'maximum retry attempts'
  const goldenExpected = '{"query":"maximum retry attempts","collection":"golden","totalCandidates":3,"hits":[{"score":5.9471,"docId":"doc_c0cfd6a412","collection":"golden","title":"alpha.md","sourcePath":"alpha.md","chunkIndex":0,"startLine":1,"endLine":1,"excerpt":"maximum retry attempts policy controls worker retry backoff and timeout","tags":[]}]}'
  const goldenLexPath = join(dir, 'golden-lex.json')
  const goldenLex = new RagStore(goldenLexPath, budgetConfig, { embedder: null })
  await goldenLex.init()
  for (const [title, content] of goldenDocs) {
    await goldenLex.ingestText({ collection: 'golden', title, sourcePath: title, content })
  }
  assert.equal(
    JSON.stringify(await goldenLex.search({ collection: 'golden', query: goldenQuery, limit: 3 })),
    goldenExpected,
    'lexical-only fallback must be byte-identical to the old ranking',
  )
  const goldenHybPath = join(dir, 'golden-hyb.json')
  const goldenHyb = new RagStore(goldenHybPath, budgetConfig)
  await goldenHyb.init()
  for (const [title, content] of goldenDocs) {
    await goldenHyb.ingestText({ collection: 'golden', title, sourcePath: title, content })
  }
  const goldenHybResult = JSON.stringify(await goldenHyb.search({ collection: 'golden', query: goldenQuery, limit: 3 }))
  assert.notEqual(goldenHybResult, goldenExpected, 'the local embedder must change the fused score')
  const goldenNoEmbedder = new RagStore(goldenHybPath, budgetConfig, { embedder: null })
  assert.equal(
    JSON.stringify(await goldenNoEmbedder.search({ collection: 'golden', query: goldenQuery, limit: 3 })),
    goldenExpected,
    'no embedder must ignore the vector index and return the old ranking bytes',
  )
  await rm(`${goldenHybPath}.vectors.json`)
  const goldenMissingVectors = new RagStore(goldenHybPath, budgetConfig)
  assert.equal(
    JSON.stringify(await goldenMissingVectors.search({ collection: 'golden', query: goldenQuery, limit: 3 })),
    goldenExpected,
    'a missing vector index must fall back to the old ranking bytes',
  )
  console.log('PASS R406 byte-identical lexical fallback')

  // Index bytes are stable: the same corpus and embedder give the same bytes.
  const stablePaths = [join(dir, 'stable-a.json'), join(dir, 'stable-b.json')]
  for (const stablePath of stablePaths) {
    const stableStore = new RagStore(stablePath, budgetConfig)
    await stableStore.init()
    for (const [title, content] of goldenDocs) {
      await stableStore.ingestText({ collection: 'stable', title, sourcePath: title, content })
    }
  }
  const stableBytes = await Promise.all(stablePaths.map((stablePath) => readFile(`${stablePath}.vectors.json`)))
  assert.ok(stableBytes[0]!.equals(stableBytes[1]!), 'the same corpus and embedder must give the same vector index bytes')
  const stableMeta = JSON.parse(stableBytes[0]!.toString('utf8')) as {
    version: number; model: string; dimension: number; algorithm: string; entries: unknown[]
  }
  assert.equal(stableMeta.version, RAG_EMBED_VERSION)
  assert.equal(stableMeta.model, 'mcp-aio/local-hash-v2-d128')
  assert.equal(stableMeta.dimension, 128)
  assert.equal(stableMeta.algorithm, 'hashed-char3-word-bigram-glossary-v2')
  assert.equal((stableMeta as { quantization?: string }).quantization, 'int8')
  assert.equal(stableMeta.entries.length, 3)
  const stableVectors = (stableMeta.entries as Array<{ vector: number[] }>).map((entry) => entry.vector)
  assert.ok(stableVectors.every((vector) => vector.length === 128 && vector.every((v) => Number.isInteger(v) && v >= -127 && v <= 127)))
  console.log('PASS R406 deterministic vector index bytes and metadata')

  // A dimension change triggers a rebuild; an interrupted rebuild resumes.
  const rebuildPath = join(dir, 'rebuild.json')
  const dim4 = fixedEmbedder(4, oneHot(4))
  const rebuildStore = new RagStore(rebuildPath, budgetConfig, { embedder: dim4 })
  await rebuildStore.init()
  await rebuildStore.ingestText({ collection: 'rebuild', title: 'one.md', sourcePath: 'one.md', content: 'alpha note one' })
  await rebuildStore.ingestText({ collection: 'rebuild', title: 'two.md', sourcePath: 'two.md', content: 'bravo note two' })
  let rebuildMeta = JSON.parse(await readFile(`${rebuildPath}.vectors.json`, 'utf8')) as {
    dimension: number; entries: Array<{ vector: number[] }>
  }
  assert.equal(rebuildMeta.dimension, 4)
  assert.equal(rebuildMeta.entries[0]!.vector.length, 4)
  const dim6 = fixedEmbedder(6, oneHot(6))
  const rebuildStore2 = new RagStore(rebuildPath, budgetConfig, { embedder: dim6 })
  await rebuildStore2.init()
  rebuildMeta = JSON.parse(await readFile(`${rebuildPath}.vectors.json`, 'utf8')) as {
    dimension: number; entries: Array<{ vector: number[] }>
  }
  assert.equal(rebuildMeta.dimension, 6, 'a dimension change must rebuild the vector index')
  assert.equal(rebuildMeta.entries.length, 2)
  assert.ok(rebuildMeta.entries.every((entry) => entry.vector.length === 6))

  const resumePath = join(dir, 'resume.json')
  let resumeCalls = 0
  const failing = fixedEmbedder(4, oneHot(4))
  const flaky: RagEmbedder = {
    ...failing,
    embed: async (texts: string[]) => {
      resumeCalls += 1
      if (resumeCalls === 2) throw new Error('simulated interruption')
      return texts.map(oneHot(4))
    },
  }
  const resumeStore = new RagStore(resumePath, budgetConfig, { embedder: flaky })
  await resumeStore.init()
  const manyLines = Array.from({ length: 70 }, (_, i) => `line${i} ${'a'.repeat(250)}`).join('\n')
  await resumeStore.ingestText({
    collection: 'resume',
    title: 'many.txt',
    sourcePath: 'many.txt',
    content: manyLines,
    chunkSize: 300,
  })
  const partialMeta = JSON.parse(await readFile(`${resumePath}.vectors.json`, 'utf8')) as {
    dimension: number; entries: unknown[]
  }
  assert.equal(partialMeta.dimension, 4)
  assert.equal(partialMeta.entries.length, 64, 'the first batch must be saved before the interruption')
  let received = 0
  const resumeEmbedder: RagEmbedder = {
    ...failing,
    embed: async (texts: string[]) => {
      received += texts.length
      return texts.map(oneHot(4))
    },
  }
  const resumeStore2 = new RagStore(resumePath, budgetConfig, { embedder: resumeEmbedder })
  await resumeStore2.ensureVectorIndex()
  const finalMeta = JSON.parse(await readFile(`${resumePath}.vectors.json`, 'utf8')) as {
    entries: unknown[]
  }
  assert.equal(finalMeta.entries.length, 70, 'the resumed rebuild must finish all chunks')
  assert.equal(received, 6, 'resume must embed only the missing chunks')
  console.log('PASS R406 rebuild after dimension change and resumable rebuild')

  // Vector data has its own budget: dropping vectors never drops text chunks.
  const vectorBudgetPath = join(dir, 'vector-budget.json')
  const vectorBudgetStore = new RagStore(vectorBudgetPath, budgetConfig, {
    embedder: new LocalRagEmbedder(),
    vectorMaxEntries: 2,
  })
  await vectorBudgetStore.init()
  for (const [title, content] of goldenDocs) {
    await vectorBudgetStore.ingestText({ collection: 'vb', title, sourcePath: title, content })
  }
  const vectorBudgetLex = JSON.parse(await readFile(vectorBudgetPath, 'utf8')) as { chunks: RagChunk[] }
  const vectorBudgetVec = JSON.parse(await readFile(`${vectorBudgetPath}.vectors.json`, 'utf8')) as {
    entries: Array<{ chunkId: string; vector: number[] }>
  }
  assert.equal(vectorBudgetLex.chunks.length, 3, 'the vector budget must not evict text chunks')
  assert.equal(vectorBudgetVec.entries.length, 2, 'the vector entry cap must hold')
  const vbSearch = await vectorBudgetStore.search({ collection: 'vb', query: 'memory index ranking', limit: 3 })
  assert.ok(vbSearch.hits.some((hit) => hit.sourcePath === 'gamma.md'), 'text search still finds every chunk')
  const bytesBudgetPath = join(dir, 'vector-bytes.json')
  const bytesBudgetStore = new RagStore(bytesBudgetPath, budgetConfig, {
    embedder: new LocalRagEmbedder(),
    vectorMaxBytes: 600,
  })
  await bytesBudgetStore.init()
  await bytesBudgetStore.ingestText({ collection: 'vb2', title: 'long.md', sourcePath: 'long.md', content: 'alpha beta gamma delta '.repeat(40) })
  const bytesLex = JSON.parse(await readFile(bytesBudgetPath, 'utf8')) as { chunks: RagChunk[] }
  const bytesVec = JSON.parse(await readFile(`${bytesBudgetPath}.vectors.json`, 'utf8')) as {
    entries: Array<{ chunkId: string; textHash: string; vector: number[] }>
  }
  const entryBytes = bytesVec.entries.reduce((sum, entry) => sum + Buffer.byteLength(JSON.stringify(entry), 'utf8'), 0)
  assert.equal(bytesLex.chunks.length, 1, 'the byte budget must not evict text chunks')
  assert.ok(entryBytes <= 600, 'the vector byte cap must hold')
  console.log('PASS R406 vector budget keeps text chunks')

  // A paraphrase with no exact word match finds the note through the vector
  // side of the hybrid score.
  const paraDocs = [
    ['auth.md', 'Authenticating verifies permission tokens during connection setup.'],
    ['deploy.md', 'Deployment workflow runs the release gate before publishing.'],
    ['menu.md', 'Cafeteria menu lists soup and bread today.'],
  ]
  const paraQuery = 'How are authenticated verification results produced on connecting clients?'
  const paraLex = new RagStore(join(dir, 'para-lex.json'), budgetConfig, { embedder: null })
  await paraLex.init()
  for (const [title, content] of paraDocs) {
    await paraLex.ingestText({ collection: 'para', title, sourcePath: title, content })
  }
  const paraLexHits = await paraLex.search({ collection: 'para', query: paraQuery, limit: 5 })
  assert.ok(!paraLexHits.hits.some((hit) => hit.sourcePath === 'auth.md'), 'exact words must miss the note')
  const paraHyb = new RagStore(join(dir, 'para-hyb.json'), budgetConfig)
  await paraHyb.init()
  for (const [title, content] of paraDocs) {
    await paraHyb.ingestText({ collection: 'para', title, sourcePath: title, content })
  }
  const paraHybHits = await paraHyb.search({ collection: 'para', query: paraQuery, limit: 5 })
  assert.equal(paraHybHits.hits[0]?.sourcePath, 'auth.md', 'the vector side must surface the paraphrased note')
  console.log('PASS R406 paraphrase finds the note that exact words miss')

  // R408: dev set integrity, bilingual asymmetry, int8 storage, one-note
  // embedding, visibility status and the refined fusion path.
  const devText = await readFile(join(consoleRoot, 'docs', 'eval', 'memory-recall', 'memory-recall-dev-questions.json'), 'utf8')
  const devSidecar = (await readFile(join(consoleRoot, 'docs', 'eval', 'memory-recall', 'memory-recall-dev-questions.json.sha256'), 'utf8')).trim().split(/\s+/)[0]
  assert.equal(createHash('sha256').update(devText).digest('hex'), devSidecar, 'the dev set hash must match its sidecar')
  const devQuestions = (JSON.parse(devText) as { questions: Array<{ id: string; pair: string }> }).questions
  assert.equal(devQuestions.length, 24)
  assert.equal(devQuestions.filter((q) => q.pair === 'pl-en').length, 8)
  assert.equal(devQuestions.filter((q) => q.pair === 'en-pl').length, 8)
  assert.equal(devQuestions.filter((q) => q.pair === 'en-en').length, 8)
  assert.equal(new Set(devQuestions.map((q) => q.id)).size, 24)
  assert.equal(RAG_LOCAL_EMBED_DIM_V2, 128)
  assert.ok(ragBilingualExpansions('aktualizacje').includes('update'), 'Polish query terms expand to English')
  assert.ok(ragBilingualExpansions('updates').includes('aktualizacje'), 'English query terms expand to Polish')
  const asymmetric = new LocalRagEmbedder()
  const queryVector = asymmetric.embedQuerySync('wylaczyc automatyczne aktualizacje interwal')
  const docVector = asymmetric.embedSync(['wylaczyc automatyczne aktualizacje interwal'])[0]!
  assert.notDeepEqual(queryVector, docVector, 'query embedding must use bilingual expansion asymmetry')
  assert.ok(queryVector.length === 128 && docVector.length === 128)

  const asymDir = join(dir, 'r408-asym')
  await mkdir(asymDir, { recursive: true })
  const asymFile = join(asymDir, 'asym.json')
  const asymStore = new RagStore(asymFile, budgetConfig, { embedder: new LocalRagEmbedder() })
  await asymStore.init()
  await asymStore.ingestText({ collection: 'asym', title: 'updates.md', sourcePath: 'updates.md', content: 'Disable automatic updates and set the check interval.' })
  await asymStore.ingestText({ collection: 'asym', title: 'menu.md', sourcePath: 'menu.md', content: 'Cafeteria menu lists soup and bread today.' })
  const crossQuery = 'wylaczyc automatyczne aktualizacje interwal'
  const asymLex = new RagStore(join(asymDir, 'asym-lex.json'), budgetConfig, { embedder: null })
  await asymLex.init()
  await asymLex.ingestText({ collection: 'asym', title: 'updates.md', sourcePath: 'updates.md', content: 'Disable automatic updates and set the check interval.' })
  await asymLex.ingestText({ collection: 'asym', title: 'menu.md', sourcePath: 'menu.md', content: 'Cafeteria menu lists soup and bread today.' })
  const lexCross = await asymLex.search({ collection: 'asym', query: crossQuery, limit: 2 })
  assert.ok(!lexCross.hits.some((hit) => hit.sourcePath === 'updates.md'), 'Polish words alone must not match the English note')
  const hybCross = await asymStore.search({ collection: 'asym', query: crossQuery, limit: 2 })
  assert.equal(hybCross.hits[0]?.sourcePath, 'updates.md', 'the vector side must find the English note from a Polish query')
  console.log('PASS R408 dev set hash, bilingual query asymmetry and cross-language vector hit')

  // One-note update embeds only that note, never unchanged notes.
  const countDir = join(dir, 'r408-count')
  await mkdir(countDir, { recursive: true })
  let embedded = 0
  const countBase = new LocalRagEmbedder()
  const countEmbedder: RagEmbedder = {
    model: countBase.model,
    dimension: countBase.dimension,
    algorithm: countBase.algorithm,
    version: countBase.version,
    quantization: countBase.quantization,
    embedSync: (texts) => countBase.embedSync(texts),
    embed: async (texts) => {
      embedded += texts.length
      return countBase.embed(texts)
    },
  }
  const countStore = new RagStore(join(countDir, 'count.json'), budgetConfig, { embedder: countEmbedder })
  await countStore.init()
  await countStore.ingestText({ collection: 'count', title: 'one.md', sourcePath: 'one.md', content: 'alpha note one' })
  await countStore.ingestText({ collection: 'count', title: 'two.md', sourcePath: 'two.md', content: 'bravo note two' })
  embedded = 0
  await countStore.ingestText({ collection: 'count', title: 'three.md', sourcePath: 'three.md', content: 'charlie note three' })
  assert.equal(embedded, 1, 'adding one note must embed only that note')
  embedded = 0
  await countStore.ingestText({ collection: 'count', title: 'three.md', sourcePath: 'three.md', content: 'charlie note three' })
  assert.equal(embedded, 0, 'an unchanged note must not be embedded again')
  console.log('PASS R408 one-note embedding and unchanged-note cache')

  // Visibility status reports embedder, dimension, counts, bytes, state, mode.
  const status = await asymStore.vectorStatus()
  assert.equal(status.searchMode, 'hybrid')
  assert.equal(status.embedder?.name, 'mcp-aio/local-hash-v2-d128')
  assert.equal(status.embedder?.profile, 'combined')
  assert.equal(status.embedder?.dimension, 128)
  assert.equal(status.embedder?.quantization, 'int8')
  assert.equal(status.vectors.count, 2)
  assert.equal(status.vectors.usableCount, 2)
  assert.ok(status.vectors.bytes > 0 && status.vectors.bytes <= status.vectors.maxBytes)
  assert.ok(status.vectors.fileBytes > 0)
  assert.equal(status.vectors.maxEntries, RAG_VECTOR_MAX_ENTRIES)
  assert.equal(status.vectors.rebuildState, 'current')
  assert.equal(status.vectors.pendingChunks, 0)
  const statusLex = await new RagStore(asymFile, budgetConfig, { embedder: null }).vectorStatus()
  assert.equal(statusLex.searchMode, 'lexical')
  assert.equal(statusLex.embedder, null)
  const statusStale = await new RagStore(asymFile, budgetConfig, { embedder: new LocalRagEmbedder({ profile: 'v1', quantization: 'float' }) }).vectorStatus()
  assert.equal(statusStale.searchMode, 'lexical')
  assert.equal(statusStale.vectors.rebuildState, 'needs-rebuild')
  assert.equal(statusStale.vectors.pendingChunks, 2)
  console.log('PASS R408 vector status visibility report')

  // int8 storage cuts the file size without changing the reported counts.
  const sizeDir = join(dir, 'r408-size')
  await mkdir(sizeDir, { recursive: true })
  const floatPath = join(sizeDir, 'float.json')
  const int8Path = join(sizeDir, 'int8.json')
  for (const [path, quantization] of [[floatPath, 'float'], [int8Path, 'int8']] as const) {
    const s = new RagStore(path, budgetConfig, { embedder: new LocalRagEmbedder({ profile: 'combined', quantization }) })
    await s.init()
    for (const [title, content] of goldenDocs) {
      await s.ingestText({ collection: 'size', title, sourcePath: title, content })
    }
  }
  const floatBytes = Buffer.byteLength(await readFile(`${floatPath}.vectors.json`, 'utf8'))
  const int8Bytes = Buffer.byteLength(await readFile(`${int8Path}.vectors.json`, 'utf8'))
  assert.ok(int8Bytes < floatBytes, 'int8 storage must be smaller than the float file size')
  const int8Meta = JSON.parse(await readFile(`${int8Path}.vectors.json`, 'utf8')) as { quantization?: string; entries: Array<{ vector: number[] }> }
  assert.equal(int8Meta.quantization, 'int8')
  assert.ok(int8Meta.entries.every((entry) => entry.vector.every((value) => Number.isInteger(value) && value >= -127 && value <= 127)))
  console.log('PASS R408 int8 vector storage size')

  console.log('PASS RAG overlap, long lines, exact excerpts, tags, repeated indexing, distinct sources and single-file size limit')
  console.log('PASS R332 RAG natural-language identifier query and refresh after a workspace file change')
  console.log('PASS R339 memory recall gate: exact thresholds exit 0, each broken threshold prints its metric and exits 1')
} finally {
  await rm(dir, { recursive: true, force: true })
}

await import('./rag-search-view.js')
