/** Compare the two catalog projections locally. No live skills or timing thresholds. */
import assert from 'node:assert/strict'
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { SkillStore } from '../agent-env-mcp-server/src/store/skills.js'

const dir = await mkdtemp(join(tmpdir(), 'skill-overview-'))
try {
  const store = new SkillStore(dir)
  for (let n = 0; n < 100; n++) {
    const slug = 'skill-' + n
    await mkdir(join(dir, slug, 'scripts'), { recursive: true })
    await mkdir(join(dir, '.versions', slug), { recursive: true })
    await writeFile(join(dir, slug, 'SKILL.md'), '---\nname: ' + slug + '\ndescription: test\n---\n' + 'a'.repeat(2048))
    for (let i = 0; i < 4; i++) {
      await writeFile(join(dir, '.versions', slug, i + '.json'), JSON.stringify({
        version: i + 1, versionId: 'v' + (i + 1), instructions: 'b'.repeat(4096),
      }))
    }
  }

  const timings = { list: [] as number[], overview: [] as number[] }
  const methods = ['list', 'overview'] as const
  for (let round = 0; round < 8; round++) {
    for (const method of round % 2 ? methods : [...methods].reverse()) {
      const start = performance.now()
      const rows = await store[method]()
      timings[method].push(performance.now() - start)
      assert.equal(rows.length, 100)
    }
  }
  for (const method of methods) {
    const samples = timings[method].sort((a, b) => a - b)
    console.log(JSON.stringify({ method, medianMs: (samples[3]! + samples[4]!) / 2, samples }))
  }
} finally {
  await rm(dir, { recursive: true, force: true })
}
