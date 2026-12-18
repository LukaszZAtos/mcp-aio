import assert from 'node:assert/strict'
import { mkdtemp, readFile, rm, truncate, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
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
  console.log('PASS RAG overlap, long lines, exact excerpts, tags, repeated indexing, distinct sources and single-file size limit')
} finally {
  await rm(dir, { recursive: true, force: true })
}
