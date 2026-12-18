/**
 * R228 / T12: fail the release job when the signed release manifest or its
 * detached signature is missing. This only checks that the artifacts exist and
 * are not empty; it does not verify the signature or change auto-update.
 *
 * Usage: node scripts/require-release-artifacts.mjs [release-dir]
 */
import { stat } from 'node:fs/promises'
import { join, resolve } from 'node:path'

const dir = resolve(process.argv[2] ?? 'release')
const required = ['release-manifest.json', 'release-manifest.json.sig']
const missing = []

for (const name of required) {
  try {
    const info = await stat(join(dir, name))
    if (!info.isFile() || info.size === 0) missing.push(`${name} is empty or not a file`)
  } catch {
    missing.push(`${name} is missing`)
  }
}

if (missing.length > 0) {
  console.error(`release-artifacts: ${missing.join('; ')} in ${dir}`)
  console.error('release-artifacts: add both release-manifest.json and release-manifest.json.sig before publishing; see console/docs/release-manifest.md')
  process.exitCode = 1
} else {
  console.log(`release-artifacts: found ${required.join(' and ')} in ${dir}`)
}
