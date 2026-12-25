/**
 * Stage 24 tests: workspace Markdown link validator (`workspace-links.ts`) and
 * local module import graph analyzer (`import-graph.ts`).
 *
 * Run from console/:
 *   npx tsx tests/links-and-import-graph.test.ts
 */
import assert from 'node:assert/strict'
import { mkdtemp, rm, symlink, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

import { config, type Config } from '../agent-env-mcp-server/src/config.js'
import { buildWorkspaceImportGraph } from '../agent-env-mcp-server/src/lib/import-graph.js'
import { validateWorkspaceLinks } from '../agent-env-mcp-server/src/lib/workspace-links.js'

async function run(): Promise<void> {
  const dir = await mkdtemp(join(tmpdir(), 'mcp-aio-stage24-'))
  try {
    // 1. Markdown links
    await writeFile(
      join(dir, 'README.md'),
      `# Project Overview

See [Guide](guide.md#getting-started), [LineRef](guide.md#L1), and [External](https://example.com).
Broken: [Missing](nope.md), [BadAnchor](guide.md#missing-sec), [Escape](../../etc/passwd), [BadEncoding](#%E0%A4%A).

\`\`\`md
[Ignored](missing-in-fence.md)
\`\`\`
`,
      'utf8',
    )
    await writeFile(join(dir, 'guide.md'), '# Getting Started\n\nHello.\n', 'utf8')

    // 2. Import graph (hub + cycle + orphan + entrypoint)
    await writeFile(join(dir, 'utils.ts'), 'export const add = (a: number, b: number) => a + b\n', 'utf8')
    await writeFile(join(dir, 'a.ts'), "import { b } from './b.js'\nimport { add } from './utils.js'\nexport const a = () => b() + add(1, 2)\n", 'utf8')
    await writeFile(join(dir, 'b.ts'), "import { a } from './a.js'\nimport { add } from './utils.js'\nexport const b = () => a() + add(3, 4)\n", 'utf8')
    await writeFile(join(dir, 'index.ts'), "import { a } from './a.js'\nexport const main = a\n", 'utf8')
    await writeFile(join(dir, 'unused.ts'), 'export const orphan = true\n', 'utf8')

    const testCfg: Config = { ...config, workspaceDir: dir, extraWorkspaceRoots: [] }

    const linksRes = await validateWorkspaceLinks(testCfg, { path: '.' })
    assert.equal(linksRes.ok, true)
    assert.equal(linksRes.filesChecked, 2)
    assert.equal(linksRes.brokenCount, 4)
    const reasons = new Set(linksRes.broken.map((b) => b.reason))
    assert.ok(reasons.has('missing_file'))
    assert.ok(reasons.has('missing_anchor'))
    assert.ok(reasons.has('escapes_workspace'))
    assert.ok(linksRes.broken.some((b) => b.target === '#%E0%A4%A' && b.reason === 'missing_anchor'))

    const graphRes = await buildWorkspaceImportGraph(testCfg, { path: '.' })
    assert.equal(graphRes.ok, true)
    assert.equal(graphRes.nodeCount, 5)
    const utilsHub = graphRes.topHubs.find((h) => h.file === 'utils.ts')
    assert.equal(utilsHub?.count, 2)
    const aHub = graphRes.topHubs.find((h) => h.file === 'a.ts')
    assert.equal(aHub?.count, 2)
    assert.ok(graphRes.orphanFiles.includes('unused.ts'))
    assert.ok(!graphRes.orphanFiles.includes('index.ts'))
    assert.equal(graphRes.cycles.length, 1)
    assert.ok(graphRes.cycles[0]!.includes('a.ts') && graphRes.cycles[0]!.includes('b.ts'))

    // A Markdown link through a workspace symlink must not read outside files.
    const outsideDir = await mkdtemp(join(tmpdir(), 'mcp-aio-stage24-outside-'))
    try {
      const outsideMarkdown = join(outsideDir, 'outside.md')
      await writeFile(outsideMarkdown, '# Top\n\n## Secret Top\n', 'utf8')
      await writeFile(join(dir, 'sym.md'), '# Sym\n\nSee [Leak](leak.md#secret-top).\n', 'utf8')
      await symlink(outsideMarkdown, join(dir, 'leak.md'))
      const symLinks = await validateWorkspaceLinks(testCfg, { path: '.' })
      const leak = symLinks.broken.find((item) => item.target === 'leak.md#secret-top')
      assert.equal(leak?.reason, 'escapes_workspace')
      assert.equal(symLinks.broken.some((item) => item.target === 'leak.md#secret-top' && item.reason === 'missing_anchor'), false)
    } finally {
      await rm(outsideDir, { recursive: true, force: true })
    }

    // Traversal guards
    await assert.rejects(() => validateWorkspaceLinks(testCfg, { path: '../etc' }))
    await assert.rejects(() => buildWorkspaceImportGraph(testCfg, { path: '../etc' }))
  } finally {
    await rm(dir, { recursive: true, force: true })
  }

  console.log('PASS links-and-import-graph tests (broken file/anchor/escape, malformed anchor encoding, fenced ignore, hubs, orphans, cycles)')
}

await run()
