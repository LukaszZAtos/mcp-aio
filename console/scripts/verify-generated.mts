/**
 * R319 (T94): one local pre-push check for the committed generated artifacts.
 *
 * Each entry runs the same freshness check CI runs for that artifact, in a
 * read-only check mode. It never rewrites a tracked file. It prints one line
 * per artifact: `fresh` or `stale`, with the command that fixes a stale one.
 *
 * Artifacts covered:
 * - console/docs/proof-security/dependency-scan.md  (security scan report)
 * - console/docs/capability-map.md                  (capability map)
 * - src/*.ts generated site facts and schema tokens (facts files)
 * - console/docs/proof-agent-ux/tools-snapshot.json (tools/list snapshot)
 * - src/profile-token-cost.generated.json, console/docs/profile-token-cost.md
 *   (R447 real tools/list token-cost report per profile)
 * - src/hosts.generated.json                      (root site host catalogue)
 * - src/install-chooser.generated.json            (root site install chooser data)
 * - src/verified.generated.json                   (root site install matrix data)
 * - src/features.generated.json                   (root site R409/R402/T136 feature data)
 * - src/agent-skill.generated.json                (root site agent skill data)
 * - src/auto-update.generated.json                (root site auto-update data)
 * - src/troubleshooting.generated.json            (root site troubleshooting data)
 * - src/speed.generated.json                      (root site speed data)
 * - src/round40.generated.json                    (root site Round 40 browser and trust data)
 * - context-cost report (prefix hashes, README table, tool-discovery,
 *   context-cost-model.md and the site cost data)
 * - src/build-id.ts (root site build identity)
 *
 * Run from console/:
 *   npm run verify:generated
 */
import { spawn } from 'node:child_process'
import { existsSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

const consoleRoot = join(dirname(fileURLToPath(import.meta.url)), '..')
const repoRoot = join(consoleRoot, '..')
const tsxCli = join(consoleRoot, 'node_modules', 'tsx', 'dist', 'cli.mjs')
interface ArtifactCheck {
  id: string
  artifact: string
  fix: string
  command: string
  args: string[]
  cwd: string
  env?: Record<string, string>
}

interface CheckResult {
  check: ArtifactCheck
  ok: boolean
  exitCode: number | null
  output: string
  ms: number
}

const checks: ArtifactCheck[] = [
  {
    id: 'security-scan',
    artifact: 'console/docs/proof-security/dependency-scan.md',
    fix: 'cd console && npm run security:scan',
    command: 'npx tsx scripts/dependency-scan.mts --check',
    args: [tsxCli, 'scripts/dependency-scan.mts', '--check'],
    cwd: consoleRoot,
  },
  {
    id: 'capability-map',
    artifact: 'console/docs/capability-map.md',
    fix: 'cd console && npm run capability-map -- --write',
    command: 'npx tsx scripts/generate-capability-map.mts',
    args: [tsxCli, 'scripts/generate-capability-map.mts'],
    cwd: consoleRoot,
  },
  {
    id: 'facts-files',
    artifact:
      'src/chart-data.ts, src/profile-data.ts, src/catalog-data.ts, src/cost-data.ts, src/calculator-evidence.generated.ts, src/accuracy-data.ts, src/learning-data.ts, console/agent-env-mcp-server/src/lib/schema-tokens.generated.ts',
    fix: 'MCP_AIO_DIR=. bun run check:facts --write',
    command: 'MCP_AIO_DIR=. node scripts/check-facts.mjs',
    args: [join(repoRoot, 'scripts', 'check-facts.mjs')],
    cwd: repoRoot,
    env: { MCP_AIO_DIR: repoRoot },
  },
  {
    id: 'tools-snapshot',
    artifact: 'console/docs/proof-agent-ux/tools-snapshot.json',
    fix: 'cd console && npx tsx scripts/agent-ux-snapshot.mts --write',
    command: 'npx tsx scripts/agent-ux-snapshot.mts',
    args: [tsxCli, 'scripts/agent-ux-snapshot.mts'],
    cwd: consoleRoot,
  },
  {
    id: 'profile-token-cost',
    artifact: 'src/profile-token-cost.generated.json, console/docs/profile-token-cost.md',
    fix: 'cd console && npx tsx scripts/profile-token-cost.mts --write',
    command: 'npx tsx scripts/profile-token-cost.mts --check',
    args: [tsxCli, 'scripts/profile-token-cost.mts', '--check'],
    cwd: consoleRoot,
  },
  {
    id: 'context-cost',
    artifact:
      'console/scripts/context-cost-prefix-hashes.json, console/docs/context-cost-model.md, console/docs/tool-discovery.md, README.md profile table, site cost data',
    fix: 'cd console && npx tsx scripts/context-cost-check.mts --live --write-hashes (hashes, only after a release) and MCP_AIO_DIR=. bun run check:facts --write (site data)',
    command: 'npx tsx scripts/context-cost-ci.mts --recorded',
    args: [tsxCli, 'scripts/context-cost-ci.mts', '--recorded'],
    cwd: consoleRoot,
  },
  { id: 'site-release-history', artifact: 'src/release-history.generated.json', fix: 'node scripts/release-history.mjs', command: 'node scripts/release-history.mjs --check', args: [join(repoRoot, 'scripts', 'release-history.mjs'), '--check'], cwd: repoRoot },
  { id: 'site-tools-catalog', artifact: 'src/tools-catalog.generated.json', fix: 'node scripts/tools-catalog.mjs', command: 'node scripts/tools-catalog.mjs --check', args: [join(repoRoot, 'scripts', 'tools-catalog.mjs'), '--check'], cwd: repoRoot },
  { id: 'site-hosts-catalog', artifact: 'src/hosts.generated.json', fix: 'node scripts/hosts-catalog.mjs', command: 'node scripts/hosts-catalog.mjs --check', args: [join(repoRoot, 'scripts', 'hosts-catalog.mjs'), '--check'], cwd: repoRoot },
  { id: 'site-install-chooser', artifact: 'src/install-chooser.generated.json', fix: 'node scripts/install-chooser-data.mjs', command: 'node scripts/install-chooser-data.mjs --check', args: [join(repoRoot, 'scripts', 'install-chooser-data.mjs'), '--check'], cwd: repoRoot },
  { id: 'site-install-matrix', artifact: 'src/verified.generated.json', fix: 'node scripts/install-matrix-data.mjs', command: 'node scripts/install-matrix-data.mjs --check', args: [join(repoRoot, 'scripts', 'install-matrix-data.mjs'), '--check'], cwd: repoRoot },
  { id: 'site-round36-features', artifact: 'src/features.generated.json', fix: 'node scripts/features-data.mjs', command: 'node scripts/features-data.mjs --check', args: [join(repoRoot, 'scripts', 'features-data.mjs'), '--check'], cwd: repoRoot },
  { id: 'site-agent-skill', artifact: 'src/agent-skill.generated.json', fix: 'node scripts/agent-skill-data.mjs', command: 'node scripts/agent-skill-data.mjs --check', args: [join(repoRoot, 'scripts', 'agent-skill-data.mjs'), '--check'], cwd: repoRoot },
  { id: 'site-auto-update', artifact: 'src/auto-update.generated.json', fix: 'node scripts/auto-update-data.mjs', command: 'node scripts/auto-update-data.mjs --check', args: [join(repoRoot, 'scripts', 'auto-update-data.mjs'), '--check'], cwd: repoRoot },
  { id: 'site-troubleshooting', artifact: 'src/troubleshooting.generated.json', fix: 'node scripts/troubleshooting-data.mjs', command: 'node scripts/troubleshooting-data.mjs --check', args: [join(repoRoot, 'scripts', 'troubleshooting-data.mjs'), '--check'], cwd: repoRoot },
  { id: 'site-speed', artifact: 'src/speed.generated.json', fix: 'node scripts/speed-data.mjs', command: 'node scripts/speed-data.mjs --check', args: [join(repoRoot, 'scripts', 'speed-data.mjs'), '--check'], cwd: repoRoot },
  { id: 'site-round40', artifact: 'src/round40.generated.json', fix: 'node scripts/round40-data.mjs', command: 'node scripts/round40-data.mjs --check', args: [join(repoRoot, 'scripts', 'round40-data.mjs'), '--check'], cwd: repoRoot },
  { id: 'site-memory', artifact: 'src/memory.generated.json', fix: 'node scripts/memory-data.mjs', command: 'node scripts/memory-data.mjs --check', args: [join(repoRoot, 'scripts', 'memory-data.mjs'), '--check'], cwd: repoRoot },
  { id: 'site-new-features', artifact: 'src/new-features.generated.json', fix: 'node scripts/new-features-data.mjs', command: 'node scripts/new-features-data.mjs --check', args: [join(repoRoot, 'scripts', 'new-features-data.mjs'), '--check'], cwd: repoRoot },
  { id: 'site-checks', artifact: 'src/checks.generated.json', fix: 'node scripts/checks-data.mjs', command: 'node scripts/checks-data.mjs --check', args: [join(repoRoot, 'scripts', 'checks-data.mjs'), '--check'], cwd: repoRoot },
  { id: 'site-screenshots', artifact: 'src/hero.generated.json, public/images/hero/console-overview-<lang>.png', fix: 'node scripts/capture-hero.mjs', command: 'node scripts/check-screenshots.mjs --check', args: [join(repoRoot, 'scripts', 'check-screenshots.mjs'), '--check'], cwd: repoRoot },
  {
    id: 'site-build-id',
    artifact: 'src/build-id.ts',
    fix: 'node scripts/build-id.mjs --write',
    command: 'node scripts/build-id.mjs --check',
    args: [join(repoRoot, 'scripts', 'build-id.mjs'), '--check'],
    cwd: repoRoot,
  },
]

function runCheck(check: ArtifactCheck): Promise<CheckResult> {
  const started = Date.now()
  return new Promise((resolve) => {
    const child = spawn(process.execPath, check.args, {
      cwd: check.cwd,
      env: { ...process.env, NO_UPDATE_NOTIFIER: '1', ...check.env },
      stdio: ['ignore', 'pipe', 'pipe'],
    })
    let output = ''
    child.stdout.on('data', (chunk: Buffer) => {
      output += chunk.toString('utf8')
    })
    child.stderr.on('data', (chunk: Buffer) => {
      output += chunk.toString('utf8')
    })
    const timer = setTimeout(() => {
      child.kill('SIGKILL')
      output += '\nverify-generated: check timed out after 240s\n'
    }, 240_000)
    child.on('error', (error) => {
      clearTimeout(timer)
      output += `\nverify-generated: could not start check: ${String(error)}\n`
      resolve({ check, ok: false, exitCode: null, output, ms: Date.now() - started })
    })
    child.on('close', (code) => {
      clearTimeout(timer)
      resolve({ check, ok: code === 0, exitCode: code, output, ms: Date.now() - started })
    })
  })
}

async function main(): Promise<number> {
  if (!existsSync(tsxCli)) {
    console.error(`FAIL verify:generated: tsx not found at ${tsxCli}; run npm ci from console/ first.`)
    return 1
  }
  const started = Date.now()
  const results = await Promise.all(checks.map((check) => runCheck(check)))
  const stale = results.filter((result) => !result.ok)

  for (const result of results) {
    const status = result.ok ? 'fresh' : 'stale'
    console.log(`${status.padEnd(5)}  ${result.check.id.padEnd(15)}  ${result.check.artifact}`)
    console.log(`       check: ${result.check.command} (${(result.ms / 1000).toFixed(1)}s, exit ${result.exitCode ?? 'null'})`)
    console.log(`       fix:   ${result.check.fix}`)
    if (!result.ok) {
      const lines = result.output.trim().split('\n').filter(Boolean)
      const shown = lines.slice(-15)
      for (const line of shown) console.error(`       | ${line}`)
    }
  }

  const seconds = ((Date.now() - started) / 1000).toFixed(1)
  if (stale.length > 0) {
    console.error(
      `FAIL verify:generated: ${stale.length}/${results.length} artifact(s) stale: ${stale.map((result) => result.check.id).join(', ')} (${seconds}s)`,
    )
    return 1
  }
  console.log(`PASS verify:generated: ${results.length}/${results.length} artifacts fresh (${seconds}s)`)
  return 0
}

process.exit(await main())
