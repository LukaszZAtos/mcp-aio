import assert from 'node:assert/strict'

import {
  buildSkillTriggerManifest,
  parseSkillTriggerPatterns,
  resolveSkillTriggers,
} from '../agent-env-mcp-server/src/lib/skill-triggers.js'

// 1. Parsing inline lists, bullet lists and 20-pattern cap.
const inline = parseSkillTriggerPatterns('---\nwhen: [deploy, "release notes", *.sql]\n---\nBody\n')
assert.deepEqual(inline, ['deploy', 'release notes', '*.sql'])

const bullets = parseSkillTriggerPatterns('---\ntriggers:\n  - Dockerfile\n  - container security\n---\nBody\n')
assert.deepEqual(bullets, ['Dockerfile', 'container security'])

const many = Array.from({ length: 30 }, (_, i) => `  - pat-${i}`).join('\n')
assert.equal(parseSkillTriggerPatterns(`---\nwhen:\n${many}\n---\n`).length, 20)

// 2. Build deterministic manifest with 5 triggered skills + 1 untriggered skill.
const skills = [
  {
    slug: 'sql-migrations',
    name: 'SQL Migrations',
    description: 'Database migrations helper',
    instructions: '---\nwhen: ["*.sql", "database migration", "migracja bazy"]\n---\n',
  },
  {
    slug: 'docker-audit',
    name: 'Docker Audit',
    description: 'Container hardening',
    instructions: '---\nwhen: ["Dockerfile", "docker compose", "container security"]\n---\n',
  },
  {
    slug: 'gha-ci',
    name: 'GitHub Actions CI',
    description: 'Workflow lint',
    instructions: '---\ntriggers: [".github/workflows/*", "github actions", "workflow ci"]\n---\n',
  },
  {
    slug: 'pdf-export',
    name: 'PDF Export',
    description: 'Generate PDF',
    instructions: '---\nwhen: ["export pdf", "eksport pdf", "*.pdf"]\n---\n',
  },
  {
    slug: 'react-tests',
    name: 'React Tests',
    description: 'Component testing',
    instructions: '---\nwhen: ["react component test", "vitest", "*.tsx"]\n---\n',
  },
  {
    slug: 'no-triggers',
    name: 'Untriggered',
    description: 'Should never match deterministically',
    instructions: '# Just plain text about databases and docker\n',
  },
]

const manifestA = buildSkillTriggerManifest(skills)
const manifestB = buildSkillTriggerManifest([...skills].reverse())
assert.equal(manifestA.manifestSha256, manifestB.manifestSha256)
assert.equal(manifestA.skillCount, 6)
assert.equal(manifestA.triggeredSkillCount, 5)

// 3. 10 benchmark tasks (EN + PL + file globs).
const cases: Array<[string, string]> = [
  ['Review schema.sql before applying', 'sql-migrations'],
  ['Prepare a safe database migration plan', 'sql-migrations'],
  ['Przygotuj plan migracja bazy danych', 'sql-migrations'],
  ['Audit our Dockerfile for root user', 'docker-audit'],
  ['Check docker compose hardening', 'docker-audit'],
  ['Fix workflow in .github/workflows/ci.yml', 'gha-ci'],
  ['Debug GitHub Actions pipeline failure', 'gha-ci'],
  ['Add export pdf button to invoice view', 'pdf-export'],
  ['Zrób eksport pdf dla raportu', 'pdf-export'],
  ['Write a test for Button.tsx component', 'react-tests'],
]

for (const [task, expectedSlug] of cases) {
  const res = resolveSkillTriggers(task, manifestA)
  assert.equal(res.matched, true, `Expected match for "${task}"`)
  assert.equal(res.matches[0]?.slug, expectedSlug, `Expected ${expectedSlug} first for "${task}", got ${res.matches[0]?.slug}`)
  assert.equal(res.hint, null)
}

// 4. Honest empty result on unrelated task.
const miss = resolveSkillTriggers('completely unrelated xyzzy weather poem', manifestA)
assert.equal(miss.matched, false)
assert.deepEqual(miss.matches, [])
assert.ok(miss.hint && miss.hint.length > 0)

console.log('PASS skill-triggers tests (frontmatter parse, deterministic sha256, 10/10 benchmark tasks, honest miss)')
