import assert from 'node:assert/strict'
import { mkdtemp, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { config } from '../agent-env-mcp-server/src/config.js'
import { defaultSources, SourceStore } from '../agent-env-mcp-server/src/store/sources.js'
import { catalogSchedule, loadCatalog } from '../agent-env-mcp-server/src/sources/catalog.js'
import { registerSourceTools } from '../agent-env-mcp-server/src/tools/sources.js'
import { SkillStore } from '../agent-env-mcp-server/src/store/skills.js'
import { entryFor, importSkillEntry } from '../agent-env-mcp-server/src/sources/import.js'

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
  assert.equal(catalogSchedule(manual), 'custom')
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

await import('./skill-repo-import.test.js')
