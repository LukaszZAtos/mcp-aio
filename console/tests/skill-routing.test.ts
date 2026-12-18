import assert from 'node:assert/strict'
import { approvedVersion, recommendSkill, searchSkillsLocalVector } from '../agent-env-mcp-server/src/lib/skill-vectors.js'
import { skillMarkerOf } from '../agent-env-mcp-server/src/lib/skill-run.js'
import type { SkillRecord } from '../agent-env-mcp-server/src/store/skills.js'
import { importSkillEntry } from '../agent-env-mcp-server/src/sources/import.js'

const make = (slug: string) => ({
  slug, name: slug, description: '', instructions: '', latestVersion: 'v1', updatedAt: '2026-01-02T00:00:00Z',
} as SkillRecord)
const skills = ['frontend-design', 'doc-coauthoring', 'sqlite-rag-schema-migration'].map(make)
assert.equal(recommendSkill(skills, 'Zbuduj landing page w React')?.skill.slug, 'frontend-design')
assert.equal(recommendSkill(skills, 'Napisz dokumentację techniczną projektu')?.skill.slug, 'doc-coauthoring')
assert.deepEqual(searchSkillsLocalVector(skills, 'Jaka jest pogoda jutro?', 3), [])
assert.equal(recommendSkill([make('frontend-design-one'), make('frontend-design-two')], 'frontend design'), null)
const approval = [{ slug: skills[0].slug, promotedAt: '2026-01-03T00:00:00Z' }]
assert.equal(approvedVersion(skills[0], []), null)
assert.equal(approvedVersion(skills[0], approval), 'v1')
assert.equal(approvedVersion({ ...skills[0], updatedAt: '2026-01-04T00:00:00Z' }, approval), null)
const event = { id: '1', ts: '', status: 'ok' as const, meta: { skillSlug: 'demo' } }
assert.equal(skillMarkerOf({ ...event, kind: 'session-start' }), null)
assert.equal(skillMarkerOf({ ...event, kind: 'session-end' })?.slug, 'demo')

const original = globalThis.fetch
try {
  const resolved = 'https://raw.githubusercontent.com/org/repo/HEAD/nested/demo/SKILL.md'
  let name = 'org-demo'
  globalThis.fetch = async url => {
    if (String(url).includes('/git/trees/')) return Response.json({ tree: [{ type: 'blob', path: 'nested/demo/SKILL.md' }] })
    if (String(url) === resolved) return new Response(`---\nname: ${name}\n---\nDo the task`)
    return new Response('', { status: 404 })
  }
  const install = () => importSkillEntry({
    source: { kind: 'skills-sh', target: 'https://skills.sh/api' },
    entry: { name: 'org-demo', path: 'org/repo/org-demo', url: 'https://example.org/missing' },
    config: { githubApi: 'https://api.github.com', githubRaw: 'https://raw.githubusercontent.com', fetchTimeoutMs: 2000 },
    skills: { save: async (record: unknown) => ({ record }) },
  } as unknown as Parameters<typeof importSkillEntry>[0])
  assert.equal((await install()).sourceUrl, resolved)
  name = 'different'
  await assert.rejects(install, /does not match/)

  // R204: the downloaded skill body is capped by Content-Length and by the stream counter.
  const prevLimit = process.env.AGENT_ENV_SKILL_IMPORT_MAX_BYTES
  process.env.AGENT_ENV_SKILL_IMPORT_MAX_BYTES = '64'
  try {
    let saved = 0
    const bigImport = () => importSkillEntry({
      source: { kind: 'github', target: 'https://example.org' },
      entry: { name: 'big-skill', url: 'https://example.org/big/SKILL.md' },
      config: { githubApi: 'https://api.github.com', githubRaw: 'https://raw.githubusercontent.com', fetchTimeoutMs: 2000 },
      skills: { save: async (record: unknown) => { saved += 1; return { record } } },
    } as unknown as Parameters<typeof importSkillEntry>[0])
    globalThis.fetch = async () => new Response('x'.repeat(100), { headers: { 'content-length': '100' } })
    await assert.rejects(bigImport, /too large to download/i)
    await assert.rejects(bigImport, /AGENT_ENV_SKILL_IMPORT_MAX_BYTES/)
    globalThis.fetch = async () => new Response(new ReadableStream({
      start(controller) {
        controller.enqueue(new TextEncoder().encode('x'.repeat(70)))
        controller.enqueue(new TextEncoder().encode('x'.repeat(70)))
        controller.close()
      },
    }))
    await assert.rejects(bigImport, /too large to download/i)
    await assert.rejects(bigImport, /AGENT_ENV_SKILL_IMPORT_MAX_BYTES/)
    assert.equal(saved, 0, 'an oversized skill is never saved')
  } finally {
    if (prevLimit === undefined) delete process.env.AGENT_ENV_SKILL_IMPORT_MAX_BYTES
    else process.env.AGENT_ENV_SKILL_IMPORT_MAX_BYTES = prevLimit
  }
} finally {
  globalThis.fetch = original
}
