import assert from 'node:assert/strict'
import { createServer } from 'node:http'
import { mkdir, mkdtemp, readFile as readFsFile, rm, stat, writeFile } from 'node:fs/promises'
import { deflateRawSync, gzipSync } from 'node:zlib'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { config } from '../agent-env-mcp-server/src/config.js'
import { defaultSources, SourceStore } from '../agent-env-mcp-server/src/store/sources.js'
import { catalogSchedule, diffCatalogEntries, loadCatalog, skillSyncEnabled } from '../agent-env-mcp-server/src/sources/catalog.js'
import { SkillSyncService } from '../agent-env-mcp-server/src/sources/sync.js'
import { AUTO_DOWNLOAD_REASON_PREFIX, buildPublishedSkills, createSkillsSource } from '../agent-env-mcp-server/src/lib/skills-extension.js'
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
    const slowResult = await slow
    assert.deepEqual({ id: slowResult.id, count: slowResult.count, ok: slowResult.ok }, { id: manual.id, count: 1, ok: true })
    assert.ok(slowResult.diff.addedSkills.includes(winner), 'manual skill_sync returns the catalog diff for the accepted catalog')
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


// R528: catalog diff, diff event callback, redacted/bounded sync state and
// hardened state parsing (audit finding: sync error/state secrets and growth).
{
  const r528Dir = await mkdtemp(join(tmpdir(), 'skill-sync-r528-'))
  const r528BigDir = await mkdtemp(join(tmpdir(), 'skill-sync-r528-big-'))
  try {
    globalThis.fetch = async () => Response.json({ message: 'unused' })
    const baseEntries = [
      { name: 'alpha', description: 'v1', path: 'skills/alpha', url: 'https://example.org/alpha/SKILL.md' },
      { name: 'beta', description: 'v1', path: 'skills/beta', url: 'https://example.org/beta/SKILL.md' },
    ]
    type DiffEntry = Parameters<typeof diffCatalogEntries>[1][number]
    const baseForDiff = baseEntries as unknown as DiffEntry[]
    const baseline = diffCatalogEntries(null, baseForDiff)
    assert.equal(baseline.baseline, true, 'first catalog snapshot is a baseline')
    assert.equal(baseline.added + baseline.removed + baseline.changed, 0)
    const edited: DiffEntry[] = [
      { ...baseForDiff[0]!, description: 'changed description' },
      { ...baseForDiff[1]!, name: 'brand-new-skill', path: 'skills/brand-new-skill' },
    ]
    const direct = diffCatalogEntries(baseForDiff, edited)
    assert.equal(direct.baseline, false)
    assert.equal(direct.changed, 1)
    assert.equal(direct.added, 1)
    assert.equal(direct.removed, 1)
    assert.deepEqual(direct.addedSkills, ['brand-new-skill (skills/brand-new-skill)'])
    assert.deepEqual(direct.removedSkills, ['beta (skills/beta)'])
    assert.deepEqual(direct.changedSkills, ['alpha (skills/alpha)'])

    let catalogRows: Array<{ name: string; description?: string }> = [
      { name: 'alpha', description: 'v1' },
      { name: 'beta', description: 'v1' },
    ]
    const r528Cfg = { ...config, home: r528Dir, skillSyncMaxSources: 1, skillSyncIntervalMs: 60_000, skillSyncBackoffMs: 5000 }
    const diffStore = new SourceStore(join(r528Dir, 'sources.json'), join(r528Dir, 'cache'), [])
    await diffStore.init()
    await diffStore.add({ kind: 'url', label: 'Diff source', target: 'https://example.org/catalog-diff.json' } as never)
    const diffEvents: Array<{ runId: string; sourceId: string; added: number; removed: number; changed: number; addedSkills: string[]; removedSkills: string[]; changedSkills: string[]; baseline: boolean }> = []
    globalThis.fetch = async () => Response.json(catalogRows)
    const diffService = new SkillSyncService(diffStore, r528Cfg, { onDiff: async (event) => { diffEvents.push(event) } })
    const firstRun = await diffService.runOnce('manual')
    assert.deepEqual(firstRun.diff, { added: 0, removed: 0, changed: 0 }, 'baseline sync reports zero diff')
    assert.equal(firstRun.sources[0]?.diff?.baseline, true)
    assert.equal(diffEvents.length, 0, 'baseline sync does not emit a diff event')
    catalogRows = [
      { name: 'alpha', description: 'v2' },
      { name: 'gamma', description: 'v1' },
    ]
    const secondRun = await diffService.runOnce('manual')
    assert.deepEqual(secondRun.diff, { added: 1, removed: 1, changed: 1 }, 'second sync reports added/removed/changed skills')
    assert.deepEqual(secondRun.sources[0]?.diff?.addedSkills, ['gamma'])
    assert.deepEqual(secondRun.sources[0]?.diff?.removedSkills, ['beta'])
    assert.deepEqual(secondRun.sources[0]?.diff?.changedSkills, ['alpha'])
    assert.equal(diffEvents.length, 1, 'changed sync emits one diff event')
    assert.equal(diffEvents[0]!.runId, secondRun.id)
    assert.equal(diffEvents[0]!.sourceId, (await diffStore.list())[0]!.id)
    assert.deepEqual(diffEvents[0]!.addedSkills, ['gamma'])
    assert.deepEqual(diffEvents[0]!.changedSkills, ['alpha'])
    const unchangedRun = await diffService.runOnce('manual')
    assert.deepEqual(unchangedRun.diff, { added: 0, removed: 0, changed: 0 })
    assert.equal(diffEvents.length, 1, 'unchanged sync does not emit again')

    // Audit: sync errors and persisted state must redact secrets and stay bounded.
    const leakDir = join(r528Dir, 'leak')
    await mkdir(leakDir, { recursive: true })
    const leakStore = new SourceStore(join(leakDir, 'sources.json'), join(leakDir, 'cache'), [])
    await leakStore.init()
    await leakStore.add({ kind: 'url', label: 'Leaky', target: 'https://example.org/leak.json' } as never)
    globalThis.fetch = async () => {
      throw new Error('sync failed sk-R528SECRET1234567890 https://user:pass@example.org/x?token=TOPSECRET1234567890 ' + 'x'.repeat(400))
    }
    const leakService = new SkillSyncService(leakStore, { ...r528Cfg, home: leakDir })
    const leaked = await leakService.runOnce('manual')
    const leakError = leaked.sources[0]?.error ?? ''
    assert.equal(leaked.errors, 1)
    assert.equal(leakError.includes('sk-R528SECRET1234567890'), false, 'sync source error must not keep API keys')
    assert.equal(leakError.includes('TOPSECRET1234567890'), false, 'sync source error must not keep query tokens')
    assert.equal(leakError.includes('pass@example.org'), false, 'sync source error must not keep URL passwords')
    assert.ok(leakError.length <= 240, 'sync source error is capped at 240 chars')
    const leakStatePath = join(leakDir, 'skill-sync-state.json')
    const leakState = await readFsFile(leakStatePath, 'utf8')
    assert.equal(leakState.includes('sk-R528SECRET1234567890'), false, 'persisted state must not keep API keys')
    assert.equal(leakState.includes('TOPSECRET1234567890'), false, 'persisted state must not keep query tokens')
    if (process.platform !== 'win32') {
      const leakMode = (await stat(leakStatePath)).mode & 0o777
      assert.equal(leakMode & 0o077, 0, 'sync state file is not group/world readable')
    }

    // Audit: oversized/crafted state cannot exhaust memory or bypass caps.
    const bigStore = new SourceStore(join(r528BigDir, 'sources.json'), join(r528BigDir, 'cache'), [])
    await bigStore.init()
    await writeFile(join(r528BigDir, 'skill-sync-state.json'), ' '.repeat(2 * 1024 * 1024 + 64))
    const bigService = new SkillSyncService(bigStore, { ...r528Cfg, home: r528BigDir })
    const bigRun = await bigService.runOnce('manual')
    assert.equal(bigRun.errors, 0, 'oversized state is ignored instead of parsed')
    assert.equal(bigService.status().runs.length, 1)
    const craftedBackoffs: Record<string, { failures: number; until: string; lastError: string }> = {}
    for (let i = 0; i < 300; i += 1) craftedBackoffs[`source-${i}`] = { failures: 1, until: '2099-01-01T00:00:00.000Z', lastError: 'x' }
    await writeFile(join(r528BigDir, 'skill-sync-state.json'), JSON.stringify({ version: 1, runs: [], backoffs: craftedBackoffs }))
    const cappedService = new SkillSyncService(bigStore, { ...r528Cfg, home: r528BigDir })
    const cappedRun = await cappedService.runOnce('manual')
    assert.equal(cappedRun.errors, 0)
    assert.equal(cappedRun.skipped, 0, 'source list is empty; only crafted backoffs exist')
    assert.equal(cappedService.status().backoffCount, 200, 'persisted backoff map is capped at 200 entries')
    assert.ok(cappedService.status().runs.length <= 20, 'run history is capped at 20 entries')
  } finally {
    await rm(r528Dir, { recursive: true, force: true })
    await rm(r528BigDir, { recursive: true, force: true })
  }
}

// R545: R527 automatic sync downloads new/changed skills into the store and
// Skills over MCP publishes them; a local edit is never overwritten.
{
  const dir = await mkdtemp(join(tmpdir(), 'skill-sync-r545-'))
  try {
    const cfg = { ...config, home: dir, skillSyncMaxSources: 1, skillSyncIntervalMs: 60_000, skillSyncBackoffMs: 5000 }
    const sourceStore = new SourceStore(join(dir, 'sources.json'), join(dir, 'cache'), [])
    await sourceStore.init()
    await sourceStore.add({ kind: 'url', label: 'Auto source', target: 'https://example.org/r545-catalog.json' } as never)
    const skills = new SkillStore(join(dir, 'skills'))
    let description = 'Auto description v1'
    let instructions = 'Do the automated task, version one.'
    globalThis.fetch = async (input) => {
      const url = String(input)
      if (url.includes('r545-catalog')) {
        return Response.json([{ name: 'auto-skill', description, url: 'https://example.org/auto-skill/SKILL.md' }])
      }
      return new Response(instructions)
    }
    const service = new SkillSyncService(sourceStore, cfg, { skills })
    const first = await service.runOnce('manual')
    assert.equal(first.errors, 0)
    const saved = await skills.read('auto-skill')
    assert.ok(saved, 'R527 sync must download a new catalog skill')
    assert.equal(saved!.instructions.trim(), instructions)
    assert.equal(saved!.source, (await sourceStore.list())[0]!.id)
    const versions = await skills.listVersions('auto-skill')
    assert.ok(versions.at(-1)?.reason?.startsWith(AUTO_DOWNLOAD_REASON_PREFIX), 'auto-download carries the sync reason')
    const built = await buildPublishedSkills(
      { skills, skillGate: { report: async () => ({ promoted: [] }) } as never },
      { includePlaybooks: false },
    )
    assert.ok(built.entries.some((entry) => entry.uri === 'skill://mcp-aio/auto-skill/SKILL.md'), 'auto-downloaded skill is published through Skills over MCP')
    // Changed catalog entry updates the auto-managed skill.
    description = 'Auto description v2'
    instructions = 'Do the automated task, version two.'
    await service.runOnce('manual')
    assert.equal((await skills.read('auto-skill'))!.instructions.trim(), instructions, 'changed auto-managed skill is refreshed')
    // A local edit stops automatic publication and is never overwritten by the next sync.
    await skills.save({ name: 'auto-skill', description: 'Local edit', instructions: 'My local instructions.', overwrite: true, reason: 'Local edit' })
    description = 'Auto description v3'
    instructions = 'Do the automated task, version three.'
    const thirdRun = await service.runOnce('manual')
    assert.equal(thirdRun.downloaded, 0, 'a protected local edit is not downloaded')
    assert.equal(thirdRun.rejected, 1, 'a protected local edit is counted as rejected')
    assert.match(String(thirdRun.sources[0]?.rejectedSkills?.[0]?.reason ?? ''), /local edit is protected/)
    const edited = await skills.read('auto-skill')
    assert.equal(edited!.instructions.trim(), 'My local instructions.', 'local edit is preserved')
    const builtAfterEdit = await buildPublishedSkills(
      { skills, skillGate: { report: async () => ({ promoted: [] }) } as never },
      { includePlaybooks: false },
    )
    assert.equal(builtAfterEdit.entries.some((entry) => entry.uri === 'skill://mcp-aio/auto-skill/SKILL.md'), false, 'local edit requires gate promotion before publication')
  } finally {
    globalThis.fetch = originalFetch
    await rm(dir, { recursive: true, force: true })
  }
}

// R545 regression: a built-in source baseline must not download its whole
// catalog at fresh-home boot; a later added entry still downloads.
{
  const dir = await mkdtemp(join(tmpdir(), 'skill-sync-r545-builtin-'))
  try {
    const cfg = { ...config, home: dir, skillSyncMaxSources: 1, skillSyncIntervalMs: 60_000, skillSyncBackoffMs: 5000 }
    const sourceStore = new SourceStore(join(dir, 'sources.json'), join(dir, 'cache'), [{
      id: 'builtin-source', kind: 'url', label: 'Builtin source',
      target: 'https://example.org/r545-builtin-catalog.json', path: '', ref: 'main',
      builtin: true, lastSyncAt: null, lastError: null,
    }])
    await sourceStore.init()
    const skills = new SkillStore(join(dir, 'skills'))
    let entries = [{ name: 'builtin-one', description: 'First', url: 'https://example.org/builtin-one/SKILL.md' }]
    globalThis.fetch = async (input) => {
      const url = String(input)
      if (url.includes('r545-builtin-catalog')) return Response.json(entries)
      return new Response('Built-in skill instructions.')
    }
    const service = new SkillSyncService(sourceStore, cfg, { skills })
    await service.runOnce('manual')
    assert.equal(await skills.read('builtin-one'), null, 'built-in baseline does not auto-download existing entries')
    entries = [...entries, { name: 'builtin-two', description: 'Second', url: 'https://example.org/builtin-two/SKILL.md' }]
    await service.runOnce('manual')
    assert.equal(await skills.read('builtin-one'), null, 'existing built-in baseline entry stays untouched')
    assert.ok(await skills.read('builtin-two'), 'new entry of a built-in source downloads on a later run')
  } finally {
    globalThis.fetch = originalFetch
    await rm(dir, { recursive: true, force: true })
  }
}

// R546: sync reports downloaded and rejected counts with reasons, and built-in
// baseline auto-download needs an explicit opt-in; skills/list publishes it.
{
  const dir = await mkdtemp(join(tmpdir(), 'skill-sync-r546-'))
  try {
    const sourceStore = new SourceStore(join(dir, 'sources.json'), join(dir, 'cache'), [{
      id: 'builtin-r546', kind: 'url', label: 'Built-in R546',
      target: 'https://example.org/r546-builtin.json', path: '', ref: 'main',
      builtin: true, lastSyncAt: null, lastError: null,
    }])
    await sourceStore.init()
    let entries = [
      { name: 'builtin-alpha', description: 'Alpha', url: 'https://example.org/builtin-alpha/SKILL.md' },
      { name: 'builtin-beta', description: 'Beta', url: 'https://example.org/builtin-beta/SKILL.md' },
    ]
    let htmlFor: string | null = null
    globalThis.fetch = async (input) => {
      const url = String(input)
      if (url.includes('r546-builtin.json')) return Response.json(entries)
      if (htmlFor && url.includes(htmlFor)) return new Response('<!doctype html><html></html>')
      return new Response('Built-in R546 skill instructions.')
    }
    // Default config: built-in baseline is skipped, nothing downloaded or rejected.
    const defaultSkills = new SkillStore(join(dir, 'skills-default'))
    const defaultCfg = { ...config, home: join(dir, 'home-default'), skillSyncMaxSources: 1, skillSyncIntervalMs: 60_000, skillSyncBackoffMs: 5000 }
    assert.equal(defaultCfg.skillSyncAutoDownloadBuiltins, false, 'built-in baseline auto-download is off by default')
    const defaultService = new SkillSyncService(sourceStore, defaultCfg, { skills: defaultSkills })
    const defaultRun = await defaultService.runOnce('manual')
    assert.equal(defaultRun.downloaded, 0)
    assert.equal(defaultRun.rejected, 0)
    assert.equal(await defaultSkills.read('builtin-alpha'), null, 'default leaves the built-in baseline untouched')

    // Explicit opt-in: baseline downloads every entry; one bad entry is rejected with a reason.
    const optInStore = new SourceStore(join(dir, 'sources-optin.json'), join(dir, 'cache-optin'), [{
      id: 'builtin-r546-opt', kind: 'url', label: 'Built-in R546 opt-in',
      target: 'https://example.org/r546-optin.json', path: '', ref: 'main',
      builtin: true, lastSyncAt: null, lastError: null,
    }])
    await optInStore.init()
    let optEntries = [
      { name: 'optin-one', description: 'One', url: 'https://example.org/optin-one/SKILL.md' },
      { name: 'optin-two', description: 'Two', url: 'https://example.org/optin-two/SKILL.md' },
    ]
    globalThis.fetch = async (input) => {
      const url = String(input)
      if (url.includes('r546-optin.json')) return Response.json(optEntries)
      return new Response('Opt-in built-in instructions.')
    }
    const optSkills = new SkillStore(join(dir, 'skills-optin'))
    const optCfg = { ...config, home: join(dir, 'home-optin'), skillSyncAutoDownloadBuiltins: true, skillSyncMaxSources: 1, skillSyncIntervalMs: 60_000, skillSyncBackoffMs: 5000 }
    const optService = new SkillSyncService(optInStore, optCfg, { skills: optSkills })
    const optRun = await optService.runOnce('manual')
    assert.equal(optRun.downloaded, 2, 'opt-in downloads the whole built-in baseline')
    assert.equal(optRun.rejected, 0)
    assert.equal(optRun.sources[0]?.downloaded, 2)
    assert.equal((await optSkills.read('optin-one'))?.instructions.trim(), 'Opt-in built-in instructions.')
    const optSource = createSkillsSource(
      { skills: optSkills, skillGate: { report: async () => ({ promoted: [] }) } as never },
      { includePlaybooks: false },
    ) as unknown as { list: (params: Record<string, never>) => Promise<{ skills: Array<{ uri: string }> }> }
    const listed = await optSource.list({})
    assert.ok(listed.skills.some((entry) => entry.uri === 'skill://mcp-aio/optin-one/SKILL.md'), 'skills/list publishes the opt-in auto-downloaded skill')
    assert.ok(listed.skills.some((entry) => entry.uri === 'skill://mcp-aio/optin-two/SKILL.md'))

    // A bad catalog entry is rejected and its reason is recorded for the Sources panel.
    optEntries = [
      ...optEntries,
      { name: 'optin-bad', description: 'Bad', url: 'https://example.org/optin-bad/SKILL.md' },
    ]
    globalThis.fetch = async (input) => {
      const url = String(input)
      if (url.includes('r546-optin.json')) return Response.json(optEntries)
      if (url.includes('optin-bad')) return new Response('<!doctype html><html></html>')
      return new Response('Opt-in built-in instructions.')
    }
    const rejectedRun = await optService.runOnce('manual')
    assert.equal(rejectedRun.downloaded, 0)
    assert.equal(rejectedRun.rejected, 1)
    assert.equal(rejectedRun.sources[0]?.rejectedSkills?.[0]?.name, 'optin-bad')
    assert.match(String(rejectedRun.sources[0]?.rejectedSkills?.[0]?.reason ?? ''), /Missing SKILL\.md instructions/)
  } finally {
    globalThis.fetch = originalFetch
    await rm(dir, { recursive: true, force: true })
  }
}

await import('./skill-repo-import.test.js')
