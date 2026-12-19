import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { mkdtemp, readFile, rm, truncate, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { config } from '../agent-env-mcp-server/src/config.js'
import { RagStore, type RagChunk } from '../agent-env-mcp-server/src/store/rag.js'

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
