/**
 * R219 (G3 part 1): write `console/surface-pin.json`.
 *
 * The pin stores the SHA-256 of the published tool descriptions and skill
 * texts. A release manifest (R211) can include this file and its digest.
 * Run from console/:
 *   npm run surface:pin
 */
import { writeFile } from 'node:fs/promises'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

import { collectRepoSurface } from './lib/surface-corpus.mts'

const consoleRoot = join(dirname(fileURLToPath(import.meta.url)), '..')
const { report, pin } = await collectRepoSurface({ wireSchemas: true })
const path = join(consoleRoot, 'surface-pin.json')
await writeFile(path, `${JSON.stringify(pin, null, 2)}\n`, 'utf8')
console.log(
  `surface:pin tools=${pin.toolCount} skills=${pin.skillCount} ` +
    `toolDescriptionsDigest=${pin.toolDescriptionsDigest} skillsDigest=${pin.skillsDigest} ` +
    `blocking=${report.counts.blocking} warnings=${report.counts.warnings} file=${path}`,
)
