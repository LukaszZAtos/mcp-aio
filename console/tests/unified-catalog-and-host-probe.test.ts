import assert from 'node:assert/strict'

import {
  buildCanonicalVersionKey,
  parseSkillFrontmatterMeta,
  previewSkillUpdateDiff,
  searchUnifiedCatalog,
} from '../agent-env-mcp-server/src/lib/unified-catalog.js'
import { probeHostCli } from '../agent-env-mcp-server/src/lib/host-cli-probe.js'

// 1. Canonical version key normalization.
assert.equal(
  buildCanonicalVersionKey({
    provider: 'GitHub',
    repository: 'Acme/Skills',
    path: './skills/deploy//SKILL.md',
    revision: 'abc123',
  }),
  'github:acme/skills:skills/deploy/SKILL.md@abc123',
)

// 2. Frontmatter metadata parsing (license, language, publisher, inline/bullet tools).
const fm = parseSkillFrontmatterMeta(
  `---\nname: pdf-tool\nlicense: MIT\nlanguage: pl\npublisher: acme\nversion: 1.2.3\nrequired_tools:\n  - fs_read\n  - doc_to_markdown\n---\n# Body\n`,
)
assert.equal(fm.license, 'MIT')
assert.equal(fm.language, 'pl')
assert.equal(fm.publisher, 'acme')
assert.equal(fm.version, '1.2.3')
assert.deepEqual(fm.requiredTools, ['fs_read', 'doc_to_markdown'])

// 3. Unified catalog search: deduplication, name collisions, missingLicense, partial coverage.
const res = await searchUnifiedCatalog({
  query: 'deploy',
  hubSkills: async () => [
    {
      name: 'deploy',
      provider: 'hub',
      sourceId: 'hub',
      publisher: 'acme',
      repository: 'acme/skills',
      path: 'deploy/SKILL.md',
      revision: 'v1',
      license: 'MIT',
      requiredTools: ['git_status'],
      language: 'en',
      description: 'Hub deploy guide',
    },
    {
      name: 'deploy',
      provider: 'hub',
      sourceId: 'hub',
      publisher: 'acme',
      repository: 'acme/skills',
      path: 'deploy/SKILL.md',
      revision: 'v1',
      license: 'MIT',
      description: 'Exact duplicate versionKey should merge as mirror',
    },
  ],
  localSkills: async () => [
    {
      name: 'deploy',
      provider: 'local',
      sourceId: 'workspace',
      publisher: 'other-pub',
      repository: 'workspace',
      path: '.claude/skills/deploy/SKILL.md',
      revision: 'working-tree',
      description: 'Local deploy guide without license',
    },
  ],
  registrySources: async () => {
    throw new Error('registry offline')
  },
})

assert.equal(res.coverage, 'partial')
assert.equal(res.unavailable.length, 1)
assert.equal(res.unavailable[0]!.provider, 'registry')
assert.equal(res.total, 2)
assert.equal(res.items[0]!.mirrors?.length, 1)
assert.equal(res.items[1]!.missingLicense, true)
assert.equal(res.nameCollisions.length, 1)
assert.deepEqual(res.nameCollisions[0]!.publishers.sort(), ['acme', 'other-pub'])

// 4. Filter by license: 'unknown' returns only missing-license items.
const licRes = await searchUnifiedCatalog({
  license: 'unknown',
  localSkills: async () => [
    { name: 'a', provider: 'local', sourceId: 'ws', description: 'no lic' },
    { name: 'b', provider: 'local', sourceId: 'ws', license: 'Apache-2.0', description: 'has lic' },
  ],
})
assert.equal(licRes.coverage, 'complete')
assert.deepEqual(licRes.items.map((i) => i.name), ['a'])

// 5. Pre-update skill diff preview.
const diff = previewSkillUpdateDiff(
  '---\nlicense: MIT\npublisher: acme\nrequired_tools: [fs_read]\n---\nline 1\nline 2\n',
  '---\nlicense: Apache-2.0\npublisher: acme-new\nrequired_tools: [fs_read, sandbox_exec]\n---\nline 1\nline 2\nline 3\n',
)
assert.equal(diff.changed, true)
assert.ok(diff.addedLines >= 3)
assert.equal(diff.metadataDelta.licenseBefore, 'MIT')
assert.equal(diff.metadataDelta.licenseAfter, 'Apache-2.0')
assert.equal(diff.metadataDelta.publisherChanged, true)
assert.deepEqual(diff.metadataDelta.toolsAdded, ['sandbox_exec'])
assert.deepEqual(diff.metadataDelta.toolsRemoved, [])

// 6. Read-only host CLI probe: allowlist enforcement, node/git detection, update check + offline fallback.
const probe = await probeHostCli({
  tools: ['node', 'git', 'rm', 'claude'],
  checkUpdates: true,
  fetchFn: async () => ({
    response: new Response(null, { status: 200 }),
    finalUrl: 'https://registry.npmjs.org/@anthropic-ai/claude-code/latest',
    headers: {},
    body: Buffer.from(JSON.stringify({ version: '99.0.0' }), 'utf8'),
  }),
})
assert.equal(probe.readOnly, true)
assert.deepEqual(probe.rejected, ['rm'])
const nodeEntry = probe.tools.find((t) => t.tool === 'node')!
const gitEntry = probe.tools.find((t) => t.tool === 'git')!
const claudeEntry = probe.tools.find((t) => t.tool === 'claude')!
assert.equal(nodeEntry.installed, true)
assert.ok(nodeEntry.installedVersion)
assert.equal(gitEntry.installed, true)
assert.equal(claudeEntry.latestVersion, '99.0.0')
assert.equal(claudeEntry.updateCheckStatus, 'checked')

const offlineProbe = await probeHostCli({
  tools: ['codex'],
  checkUpdates: true,
  fetchFn: async () => {
    throw new Error('network down')
  },
})
assert.equal(offlineProbe.tools[0]!.updateCheckStatus, 'offline')

console.log('PASS unified-catalog-and-host-probe tests (versionKey, collisions, partial coverage, diff preview, CLI probe)')
