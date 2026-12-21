#!/usr/bin/env tsx
/**
 * R408: report the vector side of memory search.
 *
 * Prints the embedder name, dimension, quantization, vector count, vector
 * bytes against the budget, index file sizes, rebuild state and whether
 * search is hybrid or lexical. Read-only: it never embeds or writes.
 *
 * Run from console/:
 *   npx tsx scripts/rag-vector-status.mts
 *   npx tsx scripts/rag-vector-status.mts --index=/path/rag-index.json --json
 *   npx tsx scripts/rag-vector-status.mts --check --embedder=local
 *
 * --check is the environment-independent check: it builds a small temporary
 * index with the local embedder, so no provider key or environment variable
 * changes the result, and exits non-zero if any reported invariant is wrong.
 */
import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

import { config } from '../agent-env-mcp-server/src/config.js'
import { RagStore } from '../agent-env-mcp-server/src/store/rag.js'
import {
  LocalRagEmbedder,
  RAG_LOCAL_EMBED_DIM_V2,
  type LocalRagProfile,
  type RagEmbedder,
  type RagVectorQuantization,
} from '../agent-env-mcp-server/src/store/rag-embed.js'

function argValue(name: string): string | null {
  const prefix = `--${name}=`
  const hit = process.argv.find((arg) => arg.startsWith(prefix))
  if (hit) return hit.slice(prefix.length)
  const index = process.argv.indexOf(`--${name}`)
  if (index >= 0) {
    const next = process.argv[index + 1]
    return next && !next.startsWith('--') ? next : null
  }
  return null
}

function hasFlag(name: string): boolean {
  return process.argv.includes(`--${name}`)
}

function makeEmbedder(): RagEmbedder | null | undefined {
  const mode = argValue('embedder') ?? 'auto'
  if (mode === 'auto') return undefined
  if (mode === 'off') return null
  const profileRaw = argValue('profile') ?? 'combined'
  const profile = profileRaw as LocalRagProfile
  const quantizationRaw = argValue('quantization') ?? 'int8'
  const quantization = quantizationRaw as RagVectorQuantization
  return new LocalRagEmbedder({ profile, quantization })
}

function printHuman(indexFile: string, status: Awaited<ReturnType<RagStore['vectorStatus']>>): void {
  console.log(`index: ${indexFile}`)
  console.log(`search mode: ${status.searchMode}`)
  if (status.embedder) {
    console.log(
      `embedder: ${status.embedder.name} (profile ${status.embedder.profile ?? 'remote'}, ` +
      `dimension ${status.embedder.dimension}, ${status.embedder.quantization}, ` +
      `algorithm ${status.embedder.algorithm})`,
    )
  } else {
    console.log('embedder: none (lexical only)')
  }
  console.log(
    `vectors: ${status.vectors.count} stored, ${status.vectors.usableCount} usable, ` +
    `of ${status.vectors.indexChunks} chunks`,
  )
  console.log(
    `vector bytes: ${status.vectors.bytes} / ${status.vectors.maxBytes} budget ` +
    `(entries ${status.vectors.count} / ${status.vectors.maxEntries})`,
  )
  console.log(
    `vector file: ${status.vectors.file} (${status.vectors.fileBytes} bytes, exists ${status.vectors.exists})`,
  )
  console.log(
    `rebuild state: ${status.vectors.rebuildState} (${status.vectors.pendingChunks} pending chunks)`,
  )
  console.log(`lexical file: ${status.lexical.file} (${status.lexical.fileBytes} bytes)`)
}

async function runCheck(): Promise<number> {
  const dir = await mkdtemp(join(tmpdir(), 'rag-vector-check-'))
  try {
    const file = join(dir, 'rag-index.json')
    const embedder = new LocalRagEmbedder({ profile: 'combined', quantization: 'int8' })
    const store = new RagStore(file, { ...config, workspaceDir: dir }, { embedder })
    await store.init()
    await store.ingestText({
      collection: 'check',
      title: 'updates.md',
      sourcePath: 'updates.md',
      content: 'Disable automatic updates and set the check interval.',
    })
    await store.ingestText({
      collection: 'check',
      title: 'menu.md',
      sourcePath: 'menu.md',
      content: 'Cafeteria menu lists soup and bread today.',
    })
    await store.ingestText({
      collection: 'check',
      title: 'state.md',
      sourcePath: 'state.md',
      content: 'Quarantine keeps broken state files until repair is approved.',
    })
    const status = await store.vectorStatus()
    const failures: string[] = []
    if (status.searchMode !== 'hybrid') failures.push(`search mode ${status.searchMode} != hybrid`)
    if (!status.embedder) failures.push('embedder is missing')
    if (status.embedder?.dimension !== RAG_LOCAL_EMBED_DIM_V2) failures.push(`dimension ${status.embedder?.dimension} != ${RAG_LOCAL_EMBED_DIM_V2}`)
    if (status.vectors.count !== 3) failures.push(`vector count ${status.vectors.count} != 3`)
    if (status.vectors.bytes > status.vectors.maxBytes) failures.push('vector bytes exceed budget')
    if (status.vectors.fileBytes <= 0) failures.push('vector file size is not positive')
    if (status.vectors.rebuildState !== 'current') failures.push(`rebuild state ${status.vectors.rebuildState} != current`)
    if (status.vectors.header?.quantization !== 'int8') failures.push('header quantization is not int8')
    if (status.vectors.pendingChunks !== 0) failures.push(`pending chunks ${status.vectors.pendingChunks} != 0`)
    printHuman(file, status)
    if (failures.length > 0) {
      for (const failure of failures) console.error(`FAIL ${failure}`)
      return 1
    }
    console.log('PASS environment-independent vector status check')
    return 0
  } finally {
    await rm(dir, { recursive: true, force: true })
  }
}

async function main(): Promise<void> {
  if (hasFlag('check')) {
    process.exitCode = await runCheck()
    return
  }
  const indexFile = argValue('index') ?? config.ragIndexFile
  const embedder = makeEmbedder()
  const store = new RagStore(indexFile, { ...config, workspaceDir: config.workspaceDir }, { embedder })
  const status = await store.vectorStatus()
  if (hasFlag('json')) {
    process.stdout.write(`${JSON.stringify({ index: indexFile, ...status }, null, 2)}\n`)
    return
  }
  printHuman(indexFile, status)
}

main().catch((error) => {
  console.error(error instanceof Error ? error.stack ?? error.message : String(error))
  process.exitCode = 1
})
