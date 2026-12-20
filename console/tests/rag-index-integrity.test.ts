import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { mkdtemp, readFile, rm, truncate, utimes, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { config } from '../agent-env-mcp-server/src/config.js'
import { InvalidRagCollectionError, RagStore, type RagChunk } from '../agent-env-mcp-server/src/store/rag.js'

const dir = await mkdtemp(join(tmpdir(), 'rag-integrity-'))
try {
  const file = join(dir, 'index.json')
  const store = new RagStore(file, { ...config, workspaceDir: dir })
  await store.init()
  const chunks = async (): Promise<RagChunk[]> => JSON.parse(await readFile(file, 'utf8')).chunks
  const lines = ['a'.repeat(100), 'b'.repeat(100), 'c'.repeat(240), 'd'.repeat(180)]
  const doc = { title: 'sample', content: lines.join('\n'), chunkSize: 300 }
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

  console.log('PASS RAG overlap, long lines, exact excerpts, tags, repeated indexing, distinct sources and single-file size limit')
  console.log('PASS R332 RAG natural-language identifier query and refresh after a workspace file change')
  console.log('PASS R339 memory recall gate: exact thresholds exit 0, each broken threshold prints its metric and exits 1')
} finally {
  await rm(dir, { recursive: true, force: true })
}

await import('./rag-search-view.js')
