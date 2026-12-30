/**
 * R315: light check for the contributor guide.
 *
 * Reads `console/docs/contributing.md` and asserts that every `npm run <name>`
 * or `bun run <name>` it names is a script in one of the three package.json
 * files, and that every `npx tsx <path>` or `npx tsc --noEmit` it names is a
 * real file or command used by a package.json script or a workflow.
 *
 * Run from console/:
 *   npx tsx scripts/check-contributing-guide.mts
 */
import { readFile, readdir, stat } from 'node:fs/promises'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

const consoleRoot = join(dirname(fileURLToPath(import.meta.url)), '..')
const repoRoot = join(consoleRoot, '..')
const guidePath = join(consoleRoot, 'docs', 'contributing.md')

const packages = {
  console: JSON.parse(await readFile(join(consoleRoot, 'package.json'), 'utf8')) as {
    scripts?: Record<string, string>
  },
  server: JSON.parse(await readFile(join(repoRoot, 'agent-env-mcp-server', 'package.json'), 'utf8')) as {
    scripts?: Record<string, string>
  },
  site: JSON.parse(await readFile(join(repoRoot, 'package.json'), 'utf8')) as {
    scripts?: Record<string, string>
  },
}

const scripts = new Map<string, string[]>()
for (const [label, pkg] of Object.entries(packages)) {
  for (const [name, command] of Object.entries(pkg.scripts ?? {})) {
    scripts.set(name, [...(scripts.get(name) ?? []), command])
    if (label === 'console' || label === 'server') scripts.get(name)!.push(command)
  }
}

async function workflowText(): Promise<string> {
  const dir = join(repoRoot, '.github', 'workflows')
  const names = await readdir(dir)
  const parts: string[] = []
  for (const name of names) {
    if (name.endsWith('.yml') || name.endsWith('.yaml')) {
      parts.push(await readFile(join(dir, name), 'utf8'))
    }
  }
  return parts.join('\n')
}

const workflows = await workflowText()
const allScriptText = [...scripts.values()].flat().join('\n')
// Commands in the console test plan run in CI through `npm test`; accept them
// as automated even when the workflow does not repeat every test file name.
const testPlanText = await readFile(join(consoleRoot, 'scripts', 'test-plan.mjs'), 'utf8')
const guide = await readFile(guidePath, 'utf8')

function cleanCommand(value: string): string {
  return value.replace(/[`'".,;:)（）]+$/g, '').replace(/^[`'"（(]+/g, '')
}

const runScripts = new Set<string>()
for (const match of guide.matchAll(/\b(?:npm|bun)\s+run\s+([A-Za-z0-9:_-]+)/g)) {
  runScripts.add(match[1]!)
}

const tsxPaths = new Set<string>()
for (const match of guide.matchAll(/npx\s+tsx\s+([A-Za-z0-9_./-]+\.m?ts)/g)) {
  tsxPaths.add(cleanCommand(match[1]!))
}

const usesTsc = /npx\s+tsc\s+--noEmit/.test(guide)

const problems: string[] = []

for (const name of [...runScripts].sort()) {
  if (!scripts.has(name)) {
    problems.push(`script "npm/bun run ${name}" is not in console/, agent-env-mcp-server/ or root package.json`)
  }
}

for (const rel of [...tsxPaths].sort()) {
  const candidates = [
    join(consoleRoot, rel),
    join(repoRoot, 'agent-env-mcp-server', rel),
    join(repoRoot, rel),
  ]
  let exists = false
  for (const candidate of candidates) {
    try {
      if ((await stat(candidate)).isFile()) {
        exists = true
        break
      }
    } catch {
      // try the next root
    }
  }
  if (!exists) {
    problems.push(`script file "${rel}" named by npx tsx does not exist in console/, agent-env-mcp-server/ or the repository root`)
    continue
  }
  const base = rel.split('/').pop()!
  const inAutomation = workflows.includes(rel) || allScriptText.includes(rel) || allScriptText.includes(base) || workflows.includes(base) || testPlanText.includes(rel) || testPlanText.includes(base)
  let referenced = false
  if (!inAutomation) {
    // A script run by a package.json script or workflow may import a helper
    // script; accept the helper when the automation names the caller.
    const scriptDir = join(consoleRoot, dirname(rel))
    for (const name of await readdir(scriptDir)) {
      if (!name.endsWith('.mts') && !name.endsWith('.js') && !name.endsWith('.mjs')) continue
      if (!allScriptText.includes(name) && !workflows.includes(name)) continue
      const text = await readFile(join(scriptDir, name), 'utf8')
      if (text.includes(base) || text.includes(`./${base}`)) {
        referenced = true
        break
      }
    }
  }
  if (!inAutomation && !referenced) {
    problems.push(`npx tsx ${rel} is not named in a package.json script or a workflow`)
  }
}

if (usesTsc && !/npx\s+tsc\s+--noEmit/.test(workflows)) {
  problems.push('npx tsc --noEmit is not named in a workflow')
}

if (problems.length > 0) {
  for (const problem of problems) console.error(`FAIL contributing guide: ${problem}`)
  process.exit(1)
}

console.log(
  `PASS contributing guide: commands=${runScripts.size + tsxPaths.size + (usesTsc ? 1 : 0)} scripts=${runScripts.size} tsx=${tsxPaths.size} tsc=${usesTsc ? 1 : 0} all named in package.json or a workflow`,
)
