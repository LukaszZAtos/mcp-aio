/*
  R571: simulates a hanging checkout for the real retry script extracted from
  ci.yml (Real Chromium and Console container image). The timeout is shortened
  to 0.4 s and sleep is a shim that records the backoff value, so the test is
  fast and still runs the workflow shell contract verbatim.
  Run from console/: node tests/checkout-timeout-sim.mjs
*/
import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { chmodSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

const consoleRoot = dirname(dirname(fileURLToPath(import.meta.url)))
const repoRoot = join(consoleRoot, '..')
const workflow = readFileSync(join(repoRoot, '.github', 'workflows', 'ci.yml'), 'utf8')

function extractRetryScript(jobName) {
  const jobStart = workflow.indexOf(`    name: ${jobName}\n`)
  assert.ok(jobStart >= 0, `${jobName} job exists`)
  const retryStart = workflow.indexOf('- name: Retry checkout with backoff', jobStart)
  assert.ok(retryStart > jobStart, `${jobName} has a retry step`)
  const runStart = workflow.indexOf('run: |', retryStart)
  assert.ok(runStart > retryStart, `${jobName} retry step has a bash run block`)
  const lines = workflow.slice(runStart).split('\n').slice(1)
  const script = []
  for (const line of lines) {
    if (!line.startsWith('          ')) break
    script.push(line.slice(10))
  }
  return script.join('\n')
}

function prepareFixture() {
  const root = mkdtempSync(join(tmpdir(), 'r571-checkout-sim-'))
  const realGit = execFileSync('which', ['git'], { encoding: 'utf8' }).trim()
  const realSleep = execFileSync('which', ['sleep'], { encoding: 'utf8' }).trim()
  const seed = join(root, 'seed')
  const remote = join(root, 'base', 'repo.git')
  mkdirSync(seed, { recursive: true })
  mkdirSync(join(root, 'base'), { recursive: true })
  execFileSync(realGit, ['init', '-q', '-b', 'main'], { cwd: seed })
  execFileSync(realGit, ['config', 'user.email', 'r571@example.invalid'], { cwd: seed })
  execFileSync(realGit, ['config', 'user.name', 'R571'], { cwd: seed })
  writeFileSync(join(seed, 'fixture.txt'), 'checkout fixture\n')
  execFileSync(realGit, ['add', 'fixture.txt'], { cwd: seed })
  execFileSync(realGit, ['commit', '-q', '-m', 'fixture'], { cwd: seed })
  const sha = execFileSync(realGit, ['rev-parse', 'HEAD'], { cwd: seed, encoding: 'utf8' }).trim()
  execFileSync(realGit, ['clone', '-q', '--bare', seed, remote])
  const work = join(root, 'work')
  mkdirSync(work, { recursive: true })
  const bin = join(root, 'bin')
  mkdirSync(bin, { recursive: true })
  const countFile = join(root, 'fetch-count')
  const sleepFile = join(root, 'sleep-log')
  writeFileSync(countFile, '0\n')
  writeFileSync(sleepFile, '')
  const mkGit = (mode) => `REAL_SLEEP=${JSON.stringify(realSleep)}
#!/usr/bin/env bash
if [ "$1" = "fetch" ]; then
  count=$(cat ${JSON.stringify(countFile)})
  count=$((count + 1))
  printf '%s\\n' "$count" > ${JSON.stringify(countFile)}
  if [ ${JSON.stringify(mode)} = "always-hang" ] || [ "$count" -le 1 ]; then
    ${'$'}{REAL_SLEEP} 5
  fi
fi
exec ${JSON.stringify(realGit)} "$@"
`
  const sleepShim = `#!/usr/bin/env bash
printf '%s\\n' "$1" >> ${JSON.stringify(sleepFile)}
exit 0
`
  return { root, work, bin, countFile, sleepFile, sha, mkGit, sleepShim }
}

function runSim(jobName, mode) {
  const fixture = prepareFixture()
  try {
    writeFileSync(join(fixture.bin, 'git'), fixture.mkGit(mode))
    writeFileSync(join(fixture.bin, 'sleep'), fixture.sleepShim)
    chmodSync(join(fixture.bin, 'git'), 0o755)
    chmodSync(join(fixture.bin, 'sleep'), 0o755)
    const script = extractRetryScript(jobName)
      .replaceAll('timeout 120', 'timeout 0.4')
      .replaceAll('sleep $((attempt * 10))', 'sleep $((attempt * 10))')
    const scriptPath = join(fixture.root, 'retry.sh')
    writeFileSync(scriptPath, script)
    let status = 0
    let output = ''
    try {
      output = execFileSync('bash', [scriptPath], {
        cwd: fixture.work,
        encoding: 'utf8',
        env: {
          ...process.env,
          PATH: `${fixture.bin}:${process.env.PATH}`,
          GITHUB_SERVER_URL: join(fixture.root, 'base'),
          GITHUB_REPOSITORY: 'repo',
          GITHUB_SHA: fixture.sha,
        },
        stdio: ['ignore', 'pipe', 'pipe'],
      })
    } catch (error) {
      status = typeof error.status === 'number' ? error.status : 1
      output = `${error.stdout ?? ''}${error.stderr ?? ''}`
    }
    return {
      status,
      output,
      attempts: Number(readFileSync(fixture.countFile, 'utf8').trim() || '0'),
      sleeps: readFileSync(fixture.sleepFile, 'utf8').split('\n').filter(Boolean),
    }
  } finally {
    rmSync(fixture.root, { recursive: true, force: true })
  }
}

for (const jobName of ['Real Chromium', 'Console container image']) {
  const recovered = runSim(jobName, 'hang-first')
  assert.equal(recovered.status, 0, `${jobName}: retry recovered after one timed-out checkout (${recovered.output})`)
  assert.equal(recovered.attempts, 2, `${jobName}: first attempt timed out, second succeeded`)
  assert.deepEqual(recovered.sleeps, ['10'], `${jobName}: backoff after first failure is 10 s`)
  assert.ok(recovered.output.includes('checkout retry 1/4'), `${jobName}: logs retry 1/4`)
  assert.ok(recovered.output.includes('checkout retry 2/4'), `${jobName}: logs retry 2/4`)

  const failed = runSim(jobName, 'always-hang')
  assert.equal(failed.status, 1, `${jobName}: four timed-out attempts must fail the job`)
  assert.equal(failed.attempts, 4, `${jobName}: four fetch attempts before failing`)
  assert.deepEqual(failed.sleeps, ['10', '20', '30', '40'], `${jobName}: linear backoff 10/20/30/40 s`)
  assert.ok(failed.output.includes('checkout failed after 4 attempts'), `${jobName}: reports final failure`)
  console.log(`PASS ${jobName}: checkout timeout recovered with backoff and failed after 4 attempts`)
}
