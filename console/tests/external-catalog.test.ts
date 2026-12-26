import assert from 'node:assert/strict'
import { createServer } from 'node:http'
import { mkdtemp, rm, writeFile } from 'node:fs/promises'
import { deflateRawSync, gzipSync } from 'node:zlib'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { config } from '../agent-env-mcp-server/src/config.js'
import { defaultSources, SourceStore } from '../agent-env-mcp-server/src/store/sources.js'
import { catalogSchedule, loadCatalog, skillSyncEnabled } from '../agent-env-mcp-server/src/sources/catalog.js'
import { SkillSyncService } from '../agent-env-mcp-server/src/sources/sync.js'
import { readFile } from 'node:fs/promises'
import { registerSourceTools } from '../agent-env-mcp-server/src/tools/sources.js'
import { SkillStore } from '../agent-env-mcp-server/src/store/skills.js'
import { entryFor, importSkillEntry } from '../agent-env-mcp-server/src/sources/import.js'
import { runWithSsrfLocalTest } from '../agent-env-mcp-server/src/lib/ssrf-test-hook.js'
import { MAX_RESPONSE_BYTES } from '../agent-env-mcp-server/src/lib/guarded-response.js'

const dir = await mkdtemp(join(tmpdir(), 'catalog-test-'))
const originalFetch = globalThis.fetch
try {
  const cfg = { ...config, skillsShApi: 'https://skills.sh/api', githubRaw: 'https://raw.githubusercontent.com' }
  const store = new SourceStore(join(dir, 'sources.json'), join(dir, 'cache'), defaultSources(cfg))
  await store.init()
  const source = (await store.get('skills-sh'))!
  const options = { store, source, config: cfg }
  globalThis.fetch = async input => {
    const url = new URL(String(input))
    assert.equal(url.pathname, '/api/search')
    const skillId = url.searchParams.get('q')
    return Response.json({ skills: [{ source: 'a/b', skillId }, { source: 'c/d', skillId }, { source: '../unsafe', skillId }] })
  }
  const first = await loadCatalog(options)
  const entries = first.catalog.entries
  assert.equal(entries.length, 2)
  assert.equal(entryFor(entries, 'agent', 'a/b/agent')?.url, 'https://raw.githubusercontent.com/a/b/HEAD/skills/agent/SKILL.md')
  assert.throws(() => entryFor(entries, 'agent'), /Ambiguous/)
  assert.equal(entryFor(entries, 'agen'), null)
  const search = await loadCatalog({ ...options, query: 'react' })
  assert.equal(search.catalog.entries[0]?.name, 'react')
  assert.deepEqual((await loadCatalog(options)).catalog.entries, entries)
  globalThis.fetch = async () => { throw new Error('offline') }
  await assert.rejects(loadCatalog({ ...options, query: 'react' }), /offline/)
  const offline = await loadCatalog({ ...options, refresh: true })
  assert.deepEqual(offline.catalog.entries, entries)
  assert.equal(offline.refreshFailed, true)

  const github = { store, source: (await store.get('anthropic-skills'))!, config: cfg }
  globalThis.fetch = async () => Response.json({ message: 'unexpected response' })
  await assert.rejects(loadCatalog(github), /Invalid GitHub directory/)
  assert.equal(await store.readCatalog(github.source.id), null)
  globalThis.fetch = async () => Response.json([{ type: 'dir', name: 'lint', path: 'skills/lint' }])
  const valid = await loadCatalog(github)
  assert.equal(valid.catalog.entries[0]?.name, 'lint')
  assert.equal(valid.refreshFailed, false)
  const skills = new SkillStore(join(dir, 'skills'))
  const entry = valid.catalog.entries[0]!
  const install = (overwrite?: boolean) => importSkillEntry({
    source: github.source, config: cfg, skills, entry, ...(overwrite === undefined ? {} : { overwrite }),
  })
  globalThis.fetch = async () => new Response('Do the task')
  const [installed, retry] = await Promise.all([install(), install(false)])
  assert.deepEqual(retry, installed)
  assert.deepEqual(await install(true), installed)
  assert.equal((await skills.listVersions(entry.name)).length, 1)
  await skills.save({ name: entry.name, description: entry.description, instructions: 'Local edit', overwrite: true })
  await assert.rejects(install(), /already exists/)
  for (const response of [
    new Response('offline', { status: 503 }), new Response('  '), new Response('<html>Unavailable'),
    new Response('Login', { headers: { 'Content-Type': 'text/html; charset=utf-8' } }),
  ]) {
    globalThis.fetch = async () => response
    await assert.rejects(install(true), /HTTP 503|Missing SKILL/)
    assert.equal((await skills.read(entry.name))?.instructions.trim(), 'Local edit')
    assert.equal((await skills.listVersions(entry.name)).length, 2)
  }
  globalThis.fetch = async () => new Response('Recovered')
  assert.equal((await install(true)).instructions.trim(), 'Recovered')
  assert.equal((await install()).latestVersion, 'v3')
  const hit = await loadCatalog(github)
  assert.equal(hit.fromCache, true)
  assert.equal(hit.refreshFailed, false)
  for (const payload of [{ message: 'wrong format' }, [{}], [null]]) {
    globalThis.fetch = async () => Response.json(payload)
    const fallback = await loadCatalog({ ...github, refresh: true })
    assert.equal(fallback.fromCache, true)
    assert.equal(fallback.refreshFailed, true)
    assert.deepEqual(fallback.catalog, valid.catalog)
    assert.deepEqual(await store.readCatalog(github.source.id), valid.catalog)
    assert.match((await store.get(github.source.id))!.lastError!, /Invalid GitHub directory/)
  }
  globalThis.fetch = async () => Response.json([])
  const recovered = await loadCatalog({ ...github, refresh: true })
  assert.equal(recovered.refreshFailed, false)
  assert.deepEqual(recovered.catalog.entries, [])
  assert.equal((await store.get(github.source.id))!.lastError, null)
  let fetches = 0
  globalThis.fetch = async () => { fetches++; throw new Error('offline') }
  assert.equal((await loadCatalog({ ...github, query: 'lint' })).fromCache, true)
  assert.equal(fetches, 0, 'local filtering reuses the full directory')
  const custom = { kind: 'url', label: 'Imported', target: 'https://example.org/catalog' } as const
  assert.equal(catalogSchedule(github.source, true), 'scheduled')
  assert.equal(catalogSchedule(github.source, false), 'disabled')
  assert.equal(catalogSchedule({ ...github.source, kind: 'mcp' }, true), 'registry')
  const manual = await store.add(custom)
  assert.equal(catalogSchedule(manual, false), 'custom')
  assert.equal(catalogSchedule(manual), 'scheduled')
  assert.equal(skillSyncEnabled(undefined), true)
  assert.equal(skillSyncEnabled('0'), false)
  assert.equal(skillSyncEnabled('false'), false)
  assert.equal(skillSyncEnabled('1'), true)
  const manifest = { store, source: manual, config: cfg }
  globalThis.fetch = async () => Response.json({ entries: [{ name: 'first' }] })
  const before = await loadCatalog(manifest)
  for (const bad of [{ error: 'offline' }, [null], [{ name: '  ' }]]) {
    globalThis.fetch = async () => Response.json(bad)
    const fallback = await loadCatalog({ ...manifest, refresh: true })
    assert.equal(fallback.refreshFailed, true)
    assert.deepEqual(fallback.catalog, JSON.parse(JSON.stringify(before.catalog)))
    assert.equal((await loadCatalog(manifest)).refreshFailed, true, 'cache hits retain the refresh warning')
  }

  // The timer and manual refresh can use independent store instances.
  const second = new SourceStore(join(dir, 'sources.json'), join(dir, 'cache'), defaultSources(cfg))
  type Handler = (args: { sourceId: string }) => Promise<{ content: Array<{ text: string }> }>
  let sync!: Handler
  registerSourceTools({
    registerTool(name: string, _schema: unknown, handler: Handler) {
      if (name === 'skill_sync') sync = handler
    },
  } as never, store, skills, cfg, {} as never)
  const syncManual = async () => JSON.parse((await sync({ sourceId: manual.id })).content[0]!.text).synced[0]
  globalThis.fetch = async () => { throw new Error('offline') }
  assert.equal((await syncManual()).ok, false)
  for (const lateFailure of [false, true]) {
    let notify!: () => void
    let finish!: () => void
    const inFlight = new Promise<void>(resolve => { notify = resolve })
    const delayed = new Promise<void>(resolve => { finish = resolve })
    globalThis.fetch = async () => {
      notify()
      await delayed
      if (lateFailure) throw new Error('late failure')
      return Response.json([{ name: 'obsolete' }])
    }
    const slow = syncManual()
    await inFlight
    const winner = lateFailure ? 'updated' : 'fresh'
    globalThis.fetch = async () => Response.json([{ name: winner }])
    await loadCatalog({ ...manifest, store: second, refresh: true })
    finish()
    assert.deepEqual(await slow, { id: manual.id, count: 1, ok: true })
    assert.equal((await store.readCatalog(manual.id))?.entries[0]?.name, winner)
    assert.equal((await store.get(manual.id))?.lastError, null)
  }

  const cachePath = join(dir, 'cache', manual.id + '.json')
  for (const invalid of [
    { ...before.catalog, fetchedAt: 'not-a-date' },
    { ...before.catalog, entries: [null] },
    { ...before.catalog, sourceId: 'other' },
  ]) {
    await writeFile(cachePath, JSON.stringify(invalid))
    assert.equal(await store.readCatalog(manual.id), null)
    const info = await store.catalogInfo()
    assert.equal(info.has(manual.id), false)
    assert.equal(info.has('other'), false)
  }
  await writeFile(cachePath, JSON.stringify(before.catalog))

  // A slow response must not be published under a reused source id,
  // even when the new owner registered the same URL.
  let started!: () => void
  let release!: () => void
  const waiting = new Promise<void>(resolve => { started = resolve })
  const held = new Promise<void>(resolve => { release = resolve })
  globalThis.fetch = async () => {
    started()
    await held
    return Response.json([{ name: 'late' }])
  }
  const pending = loadCatalog({ ...manifest, refresh: true })
  await waiting
  await store.remove(manual.id)
  const replacement = await store.add(custom)
  assert.equal(await store.readCatalog(replacement.id), null)
  assert.equal((await store.catalogInfo()).has(replacement.id), false)
  release()
  await assert.rejects(pending, /source changed/)
  assert.equal(await store.readCatalog(replacement.id), null)
  assert.equal((await store.get(replacement.id))?.lastSyncAt, null)
  globalThis.fetch = async () => Response.json([{ name: 'new' }])
  const latest = await loadCatalog({ ...manifest, source: replacement })
  assert.equal(latest.catalog.entries[0].name, 'new')
  for (const kind of ['mcp', 'skills-sh'] as const) {
    const source = await store.add({ ...custom, label: 'manual-' + kind, kind })
    const test = { ...manifest, source }
    globalThis.fetch = async () => Response.json(kind === 'mcp'
      ? { servers: [{ server: { name: 'test' } }] } : { skills: [{ slug: 'test' }] })
    const valid = await loadCatalog(test)
    globalThis.fetch = async () => Response.json({ error: 'unavailable' })
    assert.deepEqual((await loadCatalog({ ...test, refresh: true })).catalog, JSON.parse(JSON.stringify(valid.catalog)))
    assert.ok((await store.get(source.id))?.lastError)
  }
  const authConfig = { ...cfg, githubApi: 'https://api.example.org', githubToken: 'offline-only' }
  const direct = await store.add({ ...custom, label: 'direct', target: authConfig.githubApi + '/directory' })
  const authHeaders: Array<string | null> = []
  globalThis.fetch = async (_, init) => {
    authHeaders.push(new Headers(init?.headers).get('authorization'))
    return Response.json([])
  }
  await loadCatalog({ store, source: direct, config: authConfig })
  await loadCatalog({ ...github, config: authConfig, refresh: true })
  assert.deepEqual(authHeaders, [null, 'Bearer offline-only'])
  console.log('PASS external catalog, identity, cache isolation and offline fallback')
} finally {
  globalThis.fetch = originalFetch
  await rm(dir, { recursive: true, force: true })
}

// R481: GHSA-hv7x-73r7-c6pf. Skill import and catalog fetch must cap the RAW
// response bytes before decompression, while ordinary gzip and plain responses
// still decode and parse. A gzip member with a large comment is huge on the
// wire but tiny after decompression (the "small after, huge before" case).
function crc32(bytes: Buffer): number {
  let crc = 0xffffffff
  for (const byte of bytes) {
    crc ^= byte
    for (let bit = 0; bit < 8; bit += 1) crc = (crc >>> 1) ^ ((crc & 1) ? 0xedb88320 : 0)
  }
  return (crc ^ 0xffffffff) >>> 0
}

function gzipWithHugeComment(output: Buffer, commentBytes: number): Buffer {
  const header = Buffer.from([0x1f, 0x8b, 0x08, 0x10, 0, 0, 0, 0, 0, 255]) // FCOMMENT flag
  const comment = Buffer.alloc(commentBytes, 0x41)
  const compressed = deflateRawSync(output)
  const tail = Buffer.alloc(8)
  tail.writeUInt32LE(crc32(output), 0)
  tail.writeUInt32LE(output.length >>> 0, 4)
  return Buffer.concat([header, comment, Buffer.from([0]), compressed, tail])
}

const streamDir = await mkdtemp(join(tmpdir(), 'raw-stream-limit-'))
const rawBombBody = gzipWithHugeComment(Buffer.from('Do the raw limit task'), 512)
const rawBombCatalog = gzipWithHugeComment(Buffer.from('[]'), MAX_RESPONSE_BYTES + 1024)
assert.ok(rawBombBody.length > 128 && rawBombBody.length < 1024, 'raw import bomb is larger than its limit, smaller after decode')
assert.ok(rawBombCatalog.length > MAX_RESPONSE_BYTES, 'raw catalog bomb is larger than the 5 MiB raw cap')
const seenEncodings: string[] = []
const gzipServer = createServer((req, res) => {
  seenEncodings.push(String(req.headers['accept-encoding'] ?? ''))
  res.on('error', () => undefined)
  if (req.url === '/raw-bomb.md') {
    res.writeHead(200, { 'content-type': 'text/markdown', 'content-encoding': 'gzip' })
    res.end(rawBombBody)
  } else if (req.url === '/good-gzip.md') {
    res.writeHead(200, { 'content-type': 'text/markdown', 'content-encoding': 'gzip' })
    res.end(gzipSync(Buffer.from('Do the gzip task')))
  } else if (req.url === '/good-plain.md') {
    res.writeHead(200, { 'content-type': 'text/markdown' })
    res.end('Do the plain task')
  } else if (req.url === '/bomb-after.md') {
    res.writeHead(200, { 'content-type': 'text/markdown', 'content-encoding': 'gzip' })
    res.end(gzipSync(Buffer.from('A'.repeat(10_000))))
  } else if (req.url === '/raw-bomb-catalog') {
    res.writeHead(200, { 'content-type': 'application/json', 'content-encoding': 'gzip' })
    res.end(rawBombCatalog)
  } else if (req.url === '/good-gzip-catalog.json') {
    res.writeHead(200, { 'content-type': 'application/json', 'content-encoding': 'gzip' })
    res.end(gzipSync(Buffer.from(JSON.stringify([{ name: 'gzip-catalog' }]))))
  } else if (req.url === '/good-plain-catalog.json') {
    res.writeHead(200, { 'content-type': 'application/json' })
    res.end(JSON.stringify([{ name: 'plain-catalog' }]))
  } else if (req.url === '/bomb-after-catalog.json') {
    res.writeHead(200, { 'content-type': 'application/json', 'content-encoding': 'gzip' })
    res.end(gzipSync(Buffer.alloc(MAX_RESPONSE_BYTES + 1024, 0x20)))
  } else {
    res.writeHead(404, { 'content-type': 'text/plain' })
    res.end('missing')
  }
})
await new Promise<void>((resolve) => gzipServer.listen(0, '127.0.0.1', () => resolve()))
const address = gzipServer.address()
if (!address || typeof address !== 'object') throw new Error('raw limit test server did not bind')
const baseUrl = `http://127.0.0.1:${address.port}`
const prevRawLimit = process.env.AGENT_ENV_SKILL_IMPORT_MAX_BYTES
process.env.AGENT_ENV_SKILL_IMPORT_MAX_BYTES = '128'
try {
  await runWithSsrfLocalTest(async () => {
    const testConfig = { ...config, fetchTimeoutMs: 4000 }
    const savedInstructions: string[] = []
    const saveSkill = {
      save: async (record: { instructions: string }) => {
        savedInstructions.push(record.instructions)
        return { record }
      },
    }
    const importFile = (file: string, name = file.replace(/\W+/g, '-')) => importSkillEntry({
      source: { id: 'local', kind: 'github', label: 'Local', target: 'https://example.org' },
      entry: { name, url: baseUrl + '/' + file },
      config: testConfig,
      skills: saveSkill,
    } as unknown as Parameters<typeof importSkillEntry>[0])

    // Raw huge, decoded small: refused on raw bytes before decompression.
    await assert.rejects(importFile('raw-bomb.md'),
      /too large to download.*before decompression.*AGENT_ENV_SKILL_IMPORT_MAX_BYTES/is)
    assert.equal(savedInstructions.length, 0, 'a raw oversized skill is never saved')
    // Small raw gzip that expands too far is also refused after decompression.
    await assert.rejects(importFile('bomb-after.md'),
      /too large to download.*after decompression.*AGENT_ENV_SKILL_IMPORT_MAX_BYTES/is)
    assert.equal(savedInstructions.length, 0, 'a decompression bomb is never saved')
    // Ordinary compressed and plain responses still read normally.
    await importFile('good-gzip.md', 'gzip-skill')
    await importFile('good-plain.md', 'plain-skill')
    assert.deepEqual(savedInstructions, ['Do the gzip task', 'Do the plain task'])
    assert.ok(seenEncodings.some(value => value.includes('gzip')), 'native path advertises gzip decoding')
    assert.ok(seenEncodings.length >= 4)

    const store = new SourceStore(join(streamDir, 'sources.json'), join(streamDir, 'cache'), [])
    await store.init()
    const catalogFor = async (path: string) => {
      const localSource = await store.add({ kind: 'url', label: 'local ' + path, target: baseUrl + path } as never)
      return loadCatalog({ store, source: localSource, config: testConfig, refresh: true })
    }
    await assert.rejects(catalogFor('/raw-bomb-catalog'), /Catalog response is too large.*before decompression/is)
    await assert.rejects(catalogFor('/bomb-after-catalog.json'), /Catalog response is too large.*after decompression/is)
    assert.equal((await catalogFor('/good-gzip-catalog.json')).catalog.entries[0]?.name, 'gzip-catalog')
    assert.equal((await catalogFor('/good-plain-catalog.json')).catalog.entries[0]?.name, 'plain-catalog')
  })
} finally {
  if (prevRawLimit === undefined) delete process.env.AGENT_ENV_SKILL_IMPORT_MAX_BYTES
  else process.env.AGENT_ENV_SKILL_IMPORT_MAX_BYTES = prevRawLimit
  await new Promise<void>((resolve) => {
    gzipServer.closeAllConnections?.()
    gzipServer.close(() => resolve())
  })
  await rm(streamDir, { recursive: true, force: true })
}

// R527: automatic skill sync - schedule, startup run, overlap lock, limits,
// backoff, persisted summary and log line.
{
  const syncDir = await mkdtemp(join(tmpdir(), 'skill-sync-test-'))
  const previousLog = console.log
  const logs: string[] = []
  console.log = (...args: unknown[]) => { logs.push(args.map(String).join(' ')) }
  try {
    globalThis.fetch = async (input) => {
      const url = String(input)
      await new Promise((resolve) => setTimeout(resolve, 15))
      if (url.includes('skills.sh')) return Response.json({ skills: [{ source: 'a/b', skillId: 's1' }] })
      if (url.includes('/repos/')) return Response.json([{ type: 'dir', name: 'lint', path: 'skills/lint' }])
      if (url.includes('custom-a.json')) return Response.json([{ name: 'custom-a-skill' }])
      return Response.json([{ name: 'custom-b-skill' }])
    }
    const syncCfg = {
      ...config,
      home: syncDir,
      skillsShApi: 'https://skills.sh/api',
      fetchTimeoutMs: 2000,
      skillSyncEnabled: true,
      skillSyncIntervalMs: 5000,
      skillSyncMaxSources: 3,
      skillSyncBackoffMs: 500,
    }
    const syncStore = new SourceStore(join(syncDir, 'sources.json'), join(syncDir, 'cache'), defaultSources(syncCfg))
    await syncStore.init()
    await syncStore.add({ kind: 'url', label: 'Custom A', target: 'https://example.org/custom-a.json' } as never)
    await syncStore.add({ kind: 'url', label: 'Custom B', target: 'https://example.org/custom-b.json' } as never)
    const service = new SkillSyncService(syncStore, syncCfg)
    service.start()
    for (let i = 0; i < 100 && service.status().lastRun?.trigger !== 'startup'; i += 1) {
      await new Promise((resolve) => setTimeout(resolve, 10))
    }
    try {
      const first = service.status().lastRun
      assert.ok(first && first.trigger === 'startup', 'startup run executes automatically without a manual trigger')
      assert.equal(first.fetched, 3, 'two builtin catalogs and one custom catalog fetched')
      assert.equal(first.skipped, 1, 'source above maxSources is skipped')
      assert.equal(first.errors, 0, 'no errors on healthy sources')
      assert.ok(first.sources.some((item) => item.reason === 'limit'), 'limit skip reason is recorded')
      assert.ok(service.status().nextRunAt, 'interval timer is scheduled after startup')
      const [manual, overlap] = await Promise.all([
        service.runOnce('manual'),
        service.runOnce('manual'),
      ])
      assert.equal(overlap.skippedReason, 'already_running', 'overlap lock rejects second concurrent run')
      assert.equal(manual.errors, 0)
      assert.ok(logs.some((line) => line.includes('[skill-sync]') && line.includes('trigger=startup') && /fetched=\d+/.test(line) && /skipped=\d+/.test(line) && /errors=\d+/.test(line)), 'each run writes fetched/skipped/errors to the log')
      const persisted = JSON.parse(await readFile(join(syncDir, 'skill-sync-state.json'), 'utf8')) as { runs: unknown[] }
      assert.ok(persisted.runs.length >= 2, 'run history is persisted for the Sources panel')
    } finally {
      service.stop()
    }

    // Timer interval run, isolated from the startup service.
    const intervalDir = await mkdtemp(join(tmpdir(), 'skill-sync-interval-'))
    try {
      const intervalCfg = { ...syncCfg, home: intervalDir, skillSyncIntervalMs: 30 }
      const intervalStore = new SourceStore(join(intervalDir, 'sources.json'), join(intervalDir, 'cache'), defaultSources(intervalCfg))
      await intervalStore.init()
      const intervalService = new SkillSyncService(intervalStore, intervalCfg)
      intervalService.start()
      try {
        for (let i = 0; i < 120 && !intervalService.status().runs.some((run) => run.trigger === 'interval'); i += 1) {
          await new Promise((resolve) => setTimeout(resolve, 10))
        }
        assert.ok(intervalService.status().runs.some((run) => run.trigger === 'interval'), 'configured interval timer runs sync')
      } finally {
        intervalService.stop()
      }
    } finally {
      await rm(intervalDir, { recursive: true, force: true })
    }

    // Backoff on a failing source, then recovery after the backoff window.
    const backoffDir = await mkdtemp(join(tmpdir(), 'skill-sync-backoff-'))
    try {
      const backoffCfg = {
        ...syncCfg,
        home: backoffDir,
        skillSyncMaxSources: 1,
        skillSyncBackoffMs: 20,
        skillSyncIntervalMs: 5000,
      }
      const backoffStore = new SourceStore(join(backoffDir, 'sources.json'), join(backoffDir, 'cache'), [])
      await backoffStore.init()
      await backoffStore.add({ kind: 'url', label: 'Flaky', target: 'https://example.org/flaky.json' } as never)
      globalThis.fetch = async () => { throw new Error('offline') }
      const backoffService = new SkillSyncService(backoffStore, backoffCfg)
      const failed = await backoffService.runOnce('manual')
      assert.equal(failed.errors, 1, 'failing source is counted as an error')
      assert.equal(backoffService.status().backoffCount, 1, 'failing source enters backoff')
      const skipped = await backoffService.runOnce('manual')
      assert.equal(skipped.errors, 0, 'source in backoff is not called again')
      assert.equal(skipped.skipped, 1)
      assert.equal(skipped.sources[0]?.reason, 'backoff')
      await new Promise((resolve) => setTimeout(resolve, 35))
      globalThis.fetch = async () => Response.json([{ name: 'recovered-skill' }])
      const recovered = await backoffService.runOnce('manual')
      assert.equal(recovered.fetched, 1, 'source syncs again after the backoff window')
      assert.equal(recovered.errors, 0)
      assert.equal(backoffService.status().backoffCount, 0, 'successful sync clears backoff')
    } finally {
      await rm(backoffDir, { recursive: true, force: true })
    }
  } finally {
    console.log = previousLog
    globalThis.fetch = originalFetch
    await rm(syncDir, { recursive: true, force: true })
  }
}

await import('./skill-repo-import.test.js')
