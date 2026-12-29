/**
 * R568: date-fixture audit script detects wall-clock date dependence and
 * honours reviewed inline allow markers. Run from console/:
 *   npx tsx tests/date-audit.test.ts
 */
import assert from 'node:assert/strict'
import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { auditDateFixtures, fixDateFixtures } from '../scripts/date-audit.mts'

const root = await mkdtemp(join(tmpdir(), 'date-audit-'))
const readFileSyncSafe = (path: string) => readFile(path, 'utf8')
try {
  await mkdir(join(root, 'tests'), { recursive: true })
  await writeFile(join(root, 'tests', 'dirty.test.ts'), "const day = new Date().getUTCDay()\nconst stamp = Date.now()\n") // date-audit: allow fixture source text
  const dirty = auditDateFixtures(root)
  assert.equal(dirty.clean, false)
  assert.equal(dirty.scannedFiles, 1)
  assert.equal(dirty.findings.length, 1, 'the calendar-sensitive wall-clock read is reported')
  assert.equal(dirty.findings[0]!.line, 1)
  assert.match(dirty.findings[0]!.reason, /fixed date|date-audit: allow/)

  const dry = fixDateFixtures(root, 'tests', { apply: false })
  assert.equal(dry.applied, false)
  assert.equal(dry.fixes.length, 1)
  assert.match(dry.fixes[0]!.proposed, /date-audit: allow/)
  assert.equal(auditDateFixtures(root).clean, false, 'dry-run leaves the file unchanged')
  const fixed = fixDateFixtures(root, 'tests', { apply: true })
  assert.equal(fixed.applied, true)
  assert.equal(fixed.result.clean, true, '--fix adds an allow marker that makes the fixture clean')
  assert.match(await readFileSyncSafe(join(root, 'tests', 'dirty.test.ts')), /date-audit: allow/)
  await rm(join(root, 'tests', 'dirty.test.ts'))
  await writeFile(
    join(root, 'tests', 'allowed.test.ts'),
    "const day = new Date().getUTCDay() // date-audit: allow expectation uses the same UTC day\n" +
      'const today = new Date() // date-audit: allow daily key fixture\n' +
      'const started = Date.now()\n',
  )
  const allowed = auditDateFixtures(root)
  assert.equal(allowed.clean, true, 'reviewed allow markers suppress the finding')
  assert.equal(allowed.findings.length, 0)
  assert.equal(allowed.allowed, 2)
} finally {
  await rm(root, { recursive: true, force: true })
}

const repo = auditDateFixtures(join(import.meta.dirname, '..'))
assert.equal(repo.clean, true, `repository tests must pass date audit: ${JSON.stringify(repo.findings.slice(0, 5))}`)
assert.ok(repo.scannedFiles >= 200, 'date audit scans the test tree')
assert.ok(repo.allowed >= 7, 'reviewed allow markers are counted')
console.log(`PASS R568 date audit: repo scanned=${repo.scannedFiles} findings=${repo.findings.length} allowed=${repo.allowed}; fixture detects wall-clock date use and honours allow markers`)
