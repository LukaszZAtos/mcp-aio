import { readFile, writeFile } from 'node:fs/promises'
import { join } from 'node:path'

import { withLock } from '../../agent-env-mcp-server/src/lib/lock.js'

// One of two processes that increment the same counter file under withLock.
// The counter is a plain read-modify-write, so any lost lock shows up as a
// missing increment.
const [lockDir, counterFile, iterationsArg, startAtArg] = process.argv.slice(2)
const iterations = Number(iterationsArg)
const startAt = Number(startAtArg)
if (!lockDir || !counterFile || !Number.isFinite(iterations) || iterations < 1) {
  process.stderr.write('usage: lock-contention-child.ts <lockDir> <counterFile> <iterations> <startAtMs>\n')
  process.exit(2)
}

while (Date.now() < startAt) {
  await new Promise((resolve) => setTimeout(resolve, 2))
}

for (let index = 0; index < iterations; index += 1) {
  await withLock(
    lockDir,
    'counter',
    async () => {
      let count = 0
      try {
        count = (JSON.parse(await readFile(counterFile, 'utf8')) as { count?: number }).count ?? 0
      } catch {
        count = 0
      }
      await new Promise((resolve) => setTimeout(resolve, 1))
      await writeFile(counterFile, JSON.stringify({ count: count + 1 }), 'utf8')
    },
    { timeoutMs: 15_000 },
  )
}
