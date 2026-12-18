import assert from 'node:assert/strict'
import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { config } from '../agent-env-mcp-server/src/config.js'
import { defaultSources, SourceStore } from '../agent-env-mcp-server/src/store/sources.js'
import { loadCatalog } from '../agent-env-mcp-server/src/sources/catalog.js'
import { entryFor } from '../agent-env-mcp-server/src/sources/import.js'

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
  console.log('PASS external catalog, identity, cache isolation and offline fallback')
} finally {
  globalThis.fetch = originalFetch
  await rm(dir, { recursive: true, force: true })
}
