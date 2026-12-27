/**
 * R549 skill and template marketplace.
 *
 * Boots the real console server and proves:
 * - the marketplace lists installed skills, playbooks, the local catalog
 *   directory and cached repo/URL source entries with versions, signature state
 *   and a deterministic 0-100 quality score;
 * - preview content and version history come from the detail endpoint;
 * - install and uninstall change the real skill store;
 * - repo and URL sources can be added and removed, and their cached entries are
 *   installable.
 *
 * Run from console/:
 *   npx tsx tests/skill-marketplace.test.ts
 */
import assert from 'node:assert/strict'
import { spawn, type ChildProcess } from 'node:child_process'
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises'
import { createServer as createNetServer } from 'node:net'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

import { SkillProvenanceStore } from '../agent-env-mcp-server/src/lib/skill-provenance.js'

type Json = Record<string, unknown>
type Entry = {
  id: string
  slug: string
  name: string
  description: string
  version: string
  source: { kind: string; id: string; label: string; url: string | null }
  sourceUrl: string | null
  installed: boolean
  installable: boolean
  uninstallable: boolean
  signature: { signed: boolean; status: string; keyId: string | null; publisher: string | null }
  score: { total: number; max: number; grade: string; breakdown: Record<string, number> }
  versions: Array<{ version: string; createdAt: string | null; digest: string | null; chars: number | null; notes: string | null }>
  files: string[]
  preview: string
  instructionsLength: number
  instructions?: string
}
type Catalog = {
  ok: boolean
  entries: Entry[]
  sources: Array<{ id: string; kind: string; label: string; target: string; builtin: boolean; entryCount: number }>
  counts: { total: number; installed: number; templates: number; local: number; repo: number; url: number; signed: number }
  scoreMax: number
}

async function freePort(): Promise<number> {
  return await new Promise((resolve, reject) => {
    const probe = createNetServer()
    probe.once('error', reject)
    probe.listen(0, '127.0.0.1', () => {
      const address = probe.address()
      const port = address && typeof address === 'object' ? address.port : 0
      probe.close(() => resolve(port))
    })
  })
}

const port = await freePort()
const home = await mkdtemp(join(tmpdir(), 'mcp-marketplace-'))
const workspace = await mkdtemp(join(tmpdir(), 'mcp-marketplace-ws-'))
const localDir = join(home, 'local-marketplace')
await mkdir(join(localDir, 'folder-skill'), { recursive: true })
await writeFile(
  join(localDir, 'catalog.json'),
  JSON.stringify({
    skills: [
      {
        slug: 'local-alpha',
        name: 'Local Alpha',
        description: 'A local catalog skill with a description long enough to score points.',
        instructions: '# Local Alpha\n\nFollow these steps:\n- first step\n- second step\n\n' + 'Details. '.repeat(80),
        version: 'v2',
        versions: ['v1', 'v2'],
        sourceUrl: 'https://example.invalid/local-alpha',
        signature: { signed: true, status: 'verified', keyId: 'local-key', publisher: 'Local Publisher' },
      },
    ],
  }),
)
await writeFile(
  join(localDir, 'folder-skill', 'SKILL.md'),
  '---\nname: Folder Skill\ndescription: A folder skill from the local catalog.\n---\n\n# Folder Skill\n\nDo the folder work.\n',
)

const token = 'marketplace-admin-token'
const tsx = process.platform === 'win32' ? 'tsx.cmd' : 'tsx'
let server: ChildProcess | null = null
const base = `http://127.0.0.1:${port}`
const headers = { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` }

async function api<T>(path: string, init: RequestInit = {}): Promise<{ status: number; body: T }> {
  const res = await fetch(`${base}${path}`, {
    ...init,
    headers: { ...headers, ...(init.headers ?? {}) },
  })
  const body = (await res.json()) as T
  return { status: res.status, body }
}

try {
  server = spawn(join(process.cwd(), 'node_modules', '.bin', tsx), ['server.ts'], {
    cwd: process.cwd(),
    env: {
      ...process.env,
      NODE_ENV: 'production',
      PORT: String(port),
      AGENT_ENV_HOME: home,
      AGENT_ENV_WORKSPACE_DIR: workspace,
      AGENT_ENV_UI_TOKEN: token,
      AGENT_ENV_DEMO: '',
      AGENT_ENV_SKILL_SYNC: '0',
      AGENT_ENV_SKILL_MARKETPLACE_DIR: localDir,
    },
    stdio: ['ignore', 'pipe', 'pipe'],
  })
  const deadline = Date.now() + 60_000
  let up = false
  while (Date.now() < deadline) {
    try {
      const res = await fetch(`${base}/api/health`)
      if (res.ok) {
        up = true
        break
      }
    } catch {
      // not ready
    }
    await new Promise((resolve) => setTimeout(resolve, 200))
  }
  assert.ok(up, 'server did not start')

  // 1. The catalog combines templates, local catalog items and source summaries.
  const first = await api<Catalog>('/api/skills/marketplace')
  assert.equal(first.status, 200)
  assert.equal(first.body.ok, true)
  assert.equal(first.body.scoreMax, 100)
  const template = first.body.entries.find((entry) => entry.id === 'template:first-run')
  assert.ok(template, 'playbook template entry is listed')
  assert.equal(template.source.kind, 'template')
  assert.ok(template.versions.length >= 1)
  const localAlpha = first.body.entries.find((entry) => entry.id === 'local:local-alpha')
  assert.ok(localAlpha, 'local catalog JSON entry is listed')
  assert.equal(localAlpha.source.kind, 'local')
  assert.equal(localAlpha.version, 'v2')
  assert.deepEqual(localAlpha.versions.map((version) => version.version), ['v1', 'v2'])
  assert.equal(localAlpha.signature.signed, true)
  assert.equal(localAlpha.signature.status, 'verified')
  assert.ok(localAlpha.preview.includes('Local Alpha'))
  assert.ok(localAlpha.score.total > 0 && localAlpha.score.total <= 100)
  assert.ok(['A', 'B', 'C', 'D', 'F'].includes(localAlpha.score.grade))
  const folderSkill = first.body.entries.find((entry) => entry.id === 'local:folder-skill')
  assert.ok(folderSkill, 'local catalog SKILL.md folder is listed')
  assert.equal(folderSkill.source.kind, 'local')
  assert.equal(folderSkill.instructions, undefined, 'list entries carry preview, not full instructions')
  assert.ok(first.body.sources.some((source) => source.kind === 'local' && source.entryCount === 2))
  assert.ok(first.body.sources.some((source) => source.kind === 'repo'))
  assert.ok(first.body.sources.some((source) => source.kind === 'url'))

  // The score is deterministic across calls.
  const second = await api<Catalog>('/api/skills/marketplace')
  const secondAlpha = second.body.entries.find((entry) => entry.id === 'local:local-alpha')
  assert.deepEqual(secondAlpha?.score, localAlpha.score)

  // 2. Detail endpoint returns full content and history.
  const detail = await api<{ ok: boolean; entry: Entry }>(
    `/api/skills/marketplace/entry/${encodeURIComponent('local:local-alpha')}`,
  )
  assert.equal(detail.status, 200)
  assert.ok(detail.body.entry.instructions?.includes('second step'))
  assert.equal(detail.body.entry.versions.length, 2)

  // 3. Install local entry, idempotency, signature pin, uninstall.
  const installLocal = await api<{ ok: boolean; created: boolean; alreadyInstalled: boolean; slug: string }>(
    '/api/skills/marketplace/install',
    { method: 'POST', body: JSON.stringify({ id: 'local:local-alpha' }) },
  )
  assert.ok(installLocal.status === 200 || installLocal.status === 201)
  assert.equal(installLocal.body.ok, true)
  assert.equal(installLocal.body.slug, 'local-alpha')
  const installed = await api<Catalog>('/api/skills/marketplace')
  const installedEntry = installed.body.entries.find((entry) => entry.id === 'installed:local-alpha')
  assert.ok(installedEntry, 'installed skill appears in the marketplace')
  assert.equal(installedEntry.installed, true)
  assert.ok(installedEntry.versions.length >= 1)
  const repeatInstall = await api<{ ok: boolean; alreadyInstalled: boolean }>(
    '/api/skills/marketplace/install',
    { method: 'POST', body: JSON.stringify({ id: 'local:local-alpha' }) },
  )
  assert.equal(repeatInstall.status, 200)
  assert.equal(repeatInstall.body.alreadyInstalled, true)

  const provenance = new SkillProvenanceStore(home)
  await provenance.pinSkill({
    slug: 'local-alpha',
    version: 'v1',
    publisher: 'Test Publisher',
    keyId: 'test-key',
    digestSha256: 'a'.repeat(64),
    sourceUrl: null,
    pinnedAt: new Date().toISOString(),
    pinnedBy: 'test',
  })
  const withPin = await api<Catalog>('/api/skills/marketplace')
  const pinned = withPin.body.entries.find((entry) => entry.id === 'installed:local-alpha')
  assert.equal(pinned?.signature.signed, true)
  assert.equal(pinned?.signature.status, 'drifted')
  assert.equal(pinned?.signature.publisher, 'Test Publisher')

  const uninstall = await api<{ ok: boolean; deleted: boolean }>('/api/skills/marketplace/uninstall', {
    method: 'POST',
    body: JSON.stringify({ slug: 'local-alpha' }),
  })
  assert.equal(uninstall.status, 200)
  assert.equal(uninstall.body.deleted, true)
  const afterUninstall = await api<Catalog>('/api/skills/marketplace')
  assert.equal(afterUninstall.body.entries.some((entry) => entry.id === 'installed:local-alpha'), false)
  assert.equal(afterUninstall.body.entries.find((entry) => entry.id === 'local:local-alpha')?.installed, false)

  // 4. Template install and uninstall.
  const installTemplate = await api<{ ok: boolean; created: boolean; slug: string }>(
    '/api/skills/marketplace/install',
    { method: 'POST', body: JSON.stringify({ id: 'template:first-run' }) },
  )
  assert.ok(installTemplate.status === 200 || installTemplate.status === 201)
  assert.equal(installTemplate.body.ok, true)
  assert.ok(installTemplate.body.slug.startsWith('playbook-'))
  const removeTemplate = await api<{ ok: boolean }>('/api/skills/marketplace/uninstall', {
    method: 'POST',
    body: JSON.stringify({ slug: installTemplate.body.slug }),
  })
  assert.equal(removeTemplate.status, 200)

  // 5. Repo source: add, cached catalog entry, install, remove source.
  const added = await api<{ ok: boolean; source: { id: string; kind: string } }>('/api/skills/marketplace/sources', {
    method: 'POST',
    body: JSON.stringify({ kind: 'github', label: 'Test Repo', target: 'owner/test-repo' }),
  })
  assert.equal(added.status, 201)
  assert.equal(added.body.source.kind, 'github')
  const sourceId = added.body.source.id
  await mkdir(join(home, 'sources-cache'), { recursive: true })
  await writeFile(
    join(home, 'sources-cache', `${sourceId}.json`),
    JSON.stringify({
      sourceId,
      fetchedAt: new Date().toISOString(),
      entries: [
        {
          name: 'Repo Skill',
          description: 'A skill from a cached repository source.',
          instructions: '# Repo Skill\n\nDo the repository work.\n',
          sourceId,
          url: 'https://example.invalid/repo-skill',
        },
      ],
    }),
  )
  const withRepo = await api<Catalog>('/api/skills/marketplace')
  const repoEntry = withRepo.body.entries.find((entry) => entry.id === `source:${sourceId}:repo-skill`)
  assert.ok(repoEntry, 'cached repo catalog entry is listed')
  assert.equal(repoEntry.source.kind, 'repo')
  assert.equal(repoEntry.sourceUrl, 'https://example.invalid/repo-skill')
  assert.ok(withRepo.body.counts.repo >= 1)
  const installRepo = await api<{ ok: boolean; created: boolean }>('/api/skills/marketplace/install', {
    method: 'POST',
    body: JSON.stringify({ id: `source:${sourceId}:repo-skill` }),
  })
  assert.ok(installRepo.status === 200 || installRepo.status === 201)
  assert.equal(installRepo.body.ok, true)
  const removeSource = await api<{ ok: boolean; removed: boolean }>(
    `/api/skills/marketplace/sources/${encodeURIComponent(sourceId)}`,
    { method: 'DELETE' },
  )
  assert.equal(removeSource.status, 200)
  assert.equal(removeSource.body.removed, true)

  // 6. Error paths.
  const missing = await api<{ ok: boolean; error: string }>('/api/skills/marketplace/install', {
    method: 'POST',
    body: JSON.stringify({ id: 'local:does-not-exist' }),
  })
  assert.equal(missing.status, 404)
  assert.equal(missing.body.error, 'marketplace-entry-not-found')
  const badSource = await api<{ ok: boolean; error: string }>('/api/skills/marketplace/sources', {
    method: 'POST',
    body: JSON.stringify({ kind: 'local-dir', label: 'x', target: 'y' }),
  })
  assert.equal(badSource.status, 400)
  assert.equal(badSource.body.error, 'invalid-marketplace-source-kind')
  const missingUninstall = await api<{ ok: boolean }>('/api/skills/marketplace/uninstall', {
    method: 'POST',
    body: JSON.stringify({ slug: 'not-installed-skill' }),
  })
  assert.equal(missingUninstall.status, 404)
  const unknownDetail = await api<Json>(`/api/skills/marketplace/entry/${encodeURIComponent('local:nope')}`)
  assert.equal(unknownDetail.status, 404)

  console.log(
    `PASS skill marketplace: entries=${withRepo.body.counts.total} templates=${withRepo.body.counts.templates} local=${withRepo.body.counts.local} repo=${withRepo.body.counts.repo} signed=${withRepo.body.counts.signed}`,
  )
} finally {
  if (server && server.exitCode === null) {
    await new Promise<void>((resolve) => {
      const timer = setTimeout(() => {
        server!.kill('SIGKILL')
        resolve()
      }, 5000)
      server!.once('exit', () => {
        clearTimeout(timer)
        resolve()
      })
      server!.kill('SIGTERM')
    })
  }
  await rm(home, { recursive: true, force: true })
  await rm(workspace, { recursive: true, force: true })
}
