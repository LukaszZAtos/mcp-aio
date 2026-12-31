/**
 * Guard: the private console address (zielu.uk) must never appear in the
 * public site text or documentation. It was replaced with the generic
 * placeholder "your-server.example" in R593.
 *
 * Run from console/:
 *   npx tsx tests/no-private-address.test.ts
 */
import assert from 'node:assert/strict'
import { execSync } from 'node:child_process'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

const root = join(dirname(fileURLToPath(import.meta.url)), '..', '..')

// Search all tracked files for the private address (excluding node_modules and .git).
let output = ''
try {
  output = execSync(
    `git -C "${root}" grep -Il "zielu\\.uk" -- . ':!node_modules' ':!.git' ':!console/tests/no-private-address.test.ts' 2>/dev/null`,
    { encoding: 'utf8' },
  )
} catch (error: any) {
  // git grep returns exit code 1 when no matches found.
  if (error.status !== 1) throw error
  output = ''
}

const offenders = output.trim().split('\n').filter(Boolean)
assert.equal(
  offenders.length,
  0,
  `Private address "zielu.uk" found in:\n${offenders.join('\n')}`,
)

console.log('no-private-address tests passed: no zielu.uk references in site or documentation')
