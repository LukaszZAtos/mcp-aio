#!/usr/bin/env node
/**
 * The Docker half of verification. `npm test` drives a stand-in CLI that keeps
 * containers in a JSON file; this script needs a real daemon and does the part
 * that stand-in cannot: build an image, publish a port, answer over HTTP, read
 * logs, stop and start, bring a compose project up and down.
 *
 * Every check names the sentence in docs/ that promises it, so a result is
 * either "the docs are right on this machine" or a named mismatch. The doc
 * anchors and phrases are re-read on each run: if a paragraph moves or is
 * reworded, this fails instead of passing a stale claim (`--docs-only` does
 * that half alone, without Docker).
 *
 *   npm run verify:hosting                  real Docker
 *   npm run verify:hosting -- --docs-only   docs only, no engine needed
 *   npm run verify:hosting -- --keep        keep the temporary home, print its path
 *
 * Exit codes: 0 every check passed, 1 a check failed, 2 Docker is not reachable
 * (nothing was pulled, started or changed). See docs/hosting.md.
 */
import { execSync } from 'node:child_process'
import { mkdir, mkdtemp, readFile, rm, stat, writeFile } from 'node:fs/promises'
import { createServer } from 'node:net'
import { tmpdir } from 'node:os'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

import { Client } from '@modelcontextprotocol/client'
import { StdioClientTransport } from '@modelcontextprotocol/client/stdio'

const here = fileURLToPath(new URL('..', import.meta.url))
const docsDir = join(here, 'docs')
const serverEntry = process.env.AGENT_ENV_MCP_BIN ? resolve(process.env.AGENT_ENV_MCP_BIN) : join(here, 'dist', 'index.js')
const dockerBin = process.env.AGENT_ENV_DOCKER?.trim() || 'docker'
const argv = process.argv.slice(2)
const options = {
  docsOnly: argv.includes('--docs-only'),
  keep: argv.includes('--keep'),
  help: argv.includes('--help') || argv.includes('-h'),
}

/**
 * One entry per claim the checks below rely on: the heading it lives under and
 * the words that carry the promise. Anchors are the GitHub slugs of the
 * headings in that file.
 */
const DOC_CLAIMS = [
  { doc: 'apps.md#requirements', phrases: ['Docker installed and the daemon running'] },
  { doc: 'apps.md#quick-start', phrases: ['`project` is resolved inside `AGENT_ENV_WORKSPACE_DIR`', 'needs a `Dockerfile`'] },
  {
    doc: 'apps.md#ports-and-the-url',
    phrases: ['Docker picks a free host port', 'AGENT_ENV_PUBLIC_HOST', 'nothing is published', 'does not delete a running container', 'can change after', 'report the URL that answers now'],
  },
  {
    doc: 'apps.md#environment-data-and-mounts',
    phrases: ['mode `0600`', 'Only the variable *names*', '`unless-stopped` by default'],
  },
  {
    doc: 'apps.md#managing',
    phrases: ['the container is gone', '`start`, `stop`, `restart` without rebuilding', '`redeploy: false`', 'is refused before the build or the pull', 'keeps answering on its URL'],
  },
  { doc: 'apps.md#compose', phrases: ['The project name is fixed', 'first published TCP port'] },
  { doc: 'apps.md#the-registry', phrases: ['agent-env.managed=1', 'agent-env.app=<name>'] },
  {
    doc: 'tools.md#app_deploy',
    phrases: ['`health_path`', '`restart_policy`', '`env` | object: name → value', '`redeploy`', '`redeploy: false` asks to deploy only when the name is free', 'nothing was touched'],
  },
  {
    doc: 'tools.md#cancellation-and-progress',
    phrases: ['cancelled: true', '`app_deploy`', '`pages_deploy`', '`browser_open`', 'process group'],
  },
  {
    doc: 'pages.md#credentials',
    phrases: ['Cloudflare Pages: Edit', 'cloudflare-api-token', 'cloudflare-account-id'],
  },
  {
    doc: 'pages.md#what-is-uploaded',
    phrases: ['`_worker.js` at the root', '25 MiB', 'node_modules/'],
  },
  {
    doc: 'pages.md#the-upload-itself',
    phrases: ['pages/assets/upload', 'pages/assets/upsert-hashes', 'blake3( base64(file bytes) + extension-without-the-dot ).hex().slice(0, 32)'],
  },
  {
    doc: 'pages.md#managing-projects',
    phrases: ["The dashboard's **Pages** tab", 'POST /api/pages/deploy', 'apps:write'],
  },
  {
    doc: 'pages.md#deployments-and-rollback',
    phrases: ['pages-deployment-get-deployments', 'POST …/deployments/{deployment_id}/rollback', 'rolled_back_to'],
  },
  {
    doc: 'pages.md#custom-domains',
    phrases: ['pages-domains-get-domains', 'pages-domains-add-domain', 'pages-domains-delete-domain'],
  },
  {
    doc: 'dns.md#creating-a-record',
    phrases: ['dns-records-for-a-zone-create-dns-record', 'CNAME', 'pages.dev'],
  },
  {
    doc: 'dns.md#what-was-tested',
    phrases: ['zones-get', 'dns-records-for-a-zone-delete-dns-record', 'before any request'],
  },
  {
    doc: 'dns.md#updating-a-record',
    phrases: ['dns-records-for-a-zone-patch-dns-record', 'dns-records-for-a-zone-dns-record-details', 'only the fields you named'],
  },
  { doc: 'tools.md#dns_record_update', phrases: ['`record_id`', '`confirm`'] },
  { doc: 'tools.md#dns_record_delete', phrases: ['`record_id`', '`confirm`'] },
  {
    doc: 'pages.md#what-was-tested',
    phrases: ['BLAKE3 empty-input vector', 'stand-in for the API', 'GET /api/pages'],
  },
  { doc: 'tools.md#pages_deploy', phrases: ['`directory`', 'Cloudflare Pages: Edit', 'pages.dev'] },
  {
    doc: 'hosting.md',
    phrases: ['scripts/verify-hosting.mjs', '--docs-only', 'Docker is not reachable, so nothing ran', '`redeploy: false` is refused'],
  },
]

const results = { passed: 0, failed: 0, skipped: 0, failures: [] }

function short(value, limit = 320) {
  const text = String(value ?? '').replace(/\s+/g, ' ').trim()
  return text.length > limit ? `…${text.slice(-limit)}` : text
}

function check(label, doc, condition, detail) {
  if (condition) {
    results.passed += 1
    console.log(`ok   ${label}${doc ? `  [${doc}]` : ''}`)
    return
  }
  results.failed += 1
  const line = `FAIL ${label}${doc ? `  [${doc}]` : ''}${detail ? `\n       -> ${short(detail)}` : ''}`
  results.failures.push(line)
  console.log(line)
}

function skip(label, doc, reason) {
  results.skipped += 1
  console.log(`skip ${label}${doc ? `  [${doc}]` : ''}  (${reason})`)
}

function summary() {
  const total = results.passed + results.failed + results.skipped
  console.log(`\n${results.passed} passed, ${results.failed} failed, ${results.skipped} skipped — ${total} checks`)
  if (results.failed) console.log(`\n${results.failures.join('\n')}`)
}

/** Reads a docs file and the slugs GitHub would give its h2-h4 headings. */
async function headings(file) {
  const text = await readFile(join(docsDir, file), 'utf8')
  const slugs = new Set(
    [...text.matchAll(/^#{1,4}\s+(.+)$/gm)].map((match) =>
      match[1]
        .toLowerCase()
        .replace(/[`*]/g, '')
        .replace(/[^\p{L}\p{N}\s_-]/gu, '')
        .trim()
        .replace(/\s+/g, '-'),
    ),
  )
  return { text, slugs }
}

async function verifyDocClaims() {
  console.log('Documents the checks below lean on:\n')
  const cache = new Map()
  for (const claim of DOC_CLAIMS) {
    const [file, anchor] = claim.doc.split('#')
    if (!cache.has(file)) cache.set(file, await headings(file))
    const { text, slugs } = cache.get(file)
    if (anchor && !slugs.has(anchor)) {
      check(`docs/${claim.doc} still has that heading`, null, false, 'the heading was renamed or moved')
      continue
    }
    const missing = claim.phrases.filter((phrase) => !text.includes(phrase))
    check(
      `docs/${claim.doc} still promises ${claim.phrases.length} thing(s)`,
      null,
      missing.length === 0,
      missing.map((phrase) => `missing: ${JSON.stringify(phrase)}`).join('; '),
    )
  }
  console.log('')
}

function shellQuote(value) {
  return `'${String(value).replace(/'/g, `'\\''`)}'`
}

/** Runs the same CLI the server runs; a value like "sudo docker" works too. */
function dockerRun(args, timeout = 180_000) {
  const command = [dockerBin, ...args.map(shellQuote)].join(' ')
  return execSync(command, { encoding: 'utf8', timeout, stdio: ['ignore', 'pipe', 'pipe'] }).trim()
}

function dockerTry(args, timeout = 180_000) {
  try {
    return { ok: true, out: dockerRun(args, timeout) }
  } catch (error) {
    return { ok: false, out: `${error.stdout ?? ''}${error.stderr ?? ''}`.trim() || String(error.message ?? error) }
  }
}

/** A host port the OS says is free right now, so a pinned port cannot collide. */
async function freePort() {
  const server = createServer()
  await new Promise((done) => server.listen(0, '127.0.0.1', done))
  const port = server.address().port
  await new Promise((done) => server.close(done))
  return port
}

async function http(url, timeoutMs = 4_000) {
  try {
    const response = await fetch(url, { signal: AbortSignal.timeout(timeoutMs) })
    return { status: response.status, body: await response.text(), error: null }
  } catch (error) {
    return { status: null, body: '', error: String(error.message ?? error) }
  }
}

/** Polls until `done(answer)` holds; nginx needs a moment after a start. */
async function waitForHttp(url, done, timeoutMs = 20_000) {
  const deadline = Date.now() + timeoutMs
  let last = { status: null, body: '', error: 'not requested' }
  while (Date.now() < deadline) {
    last = await http(url)
    if (done(last)) return last
    await new Promise((wait) => setTimeout(wait, 400))
  }
  return last
}

const created = new Set()
let client = null
let transport = null
let home = null
const serverLog = []

async function call(name, args = {}) {
  const result = await client.callTool({ name, arguments: args }, { timeout: 300_000 })
  const text = (result.content ?? [])
    .filter((block) => block.type === 'text')
    .map((block) => block.text)
    .join('\n')
  let json = null
  try {
    json = JSON.parse(text)
  } catch {
    json = null
  }
  return { isError: Boolean(result.isError), text, json }
}

const MARKER = 'agent-env hosting check'
// The image the fixtures run. The default is the documented example; a runner
// that cannot use registry images (air-gapped, or a sandbox whose uid mapping
// cannot extract them) can point both at a small local image that serves files
// from VERIFY_WEBROOT and logs requests.
const baseImage = process.env.VERIFY_IMAGE?.trim() || 'nginx:alpine'
const webRoot = process.env.VERIFY_WEBROOT?.trim() || '/usr/share/nginx/html'

async function prepareWorkspace(workspace) {
  await mkdir(join(workspace, 'site'), { recursive: true })
  await writeFile(join(workspace, 'site', 'index.html'), `<!doctype html><title>verify</title><h1>${MARKER}</h1>\n`, 'utf8')
  await writeFile(join(workspace, 'site', 'Dockerfile'), `FROM ${baseImage}\nCOPY index.html ${webRoot}/index.html\n`, 'utf8')
  await mkdir(join(workspace, 'empty'), { recursive: true })
  await writeFile(join(workspace, 'empty', 'README.md'), 'No Dockerfile here.\n', 'utf8')
  await writeFile(
    join(workspace, 'compose.yaml'),
    `services:\n  web:\n    image: ${baseImage}\n    ports:\n      - "80"\n    volumes:\n      - ./site:${webRoot}:ro\n`,
    'utf8',
  )
}

async function readJson(file) {
  try {
    return JSON.parse(await readFile(file, 'utf8'))
  } catch {
    return null
  }
}

async function cleanup() {
  for (const name of created) {
    try {
      await call('app_remove', { name, confirm: true, volumes: true })
    } catch {
      dockerTry(['rm', '--force', `agent-env-${name}`], 30_000)
    }
  }
  try {
    await client?.close()
  } catch {
    /* the server may already be gone */
  }
  if (home) {
    if (options.keep) console.log(`\nkept ${home}`)
    else await rm(home, { recursive: true, force: true }).catch(() => undefined)
  }
}

async function main() {
  if (options.help) {
    console.log('Usage: npm run verify:hosting [-- --docs-only] [-- --keep]\n\nSee docs/hosting.md.')
    return 0
  }

  await verifyDocClaims()
  if (options.docsOnly) {
    summary()
    return results.failed ? 1 : 0
  }

  // `docker info --format` exits 0 even when no daemon answers, so the gate asks
  // for the server version, which the CLI only prints when it reached one.
  const engine = dockerTry(['version', '--format', '{{.Server.Version}}'], 30_000)
  if (!engine.ok || !engine.out) {
    console.log('skip Docker is not reachable — this check needs a daemon, so nothing was run.\n')
    console.log(`  The Docker CLI (${dockerBin}) answered:\n  ${short(engine.out, 400)}\n`)
    console.log('  Start the engine (Docker Desktop, or `sudo systemctl start docker`), make sure this user can use it,')
    console.log('  and run again. `AGENT_ENV_DOCKER` accepts "sudo docker" or "podman".')
    console.log('  Details: docs/troubleshooting.md#docker-is-not-reachable\n')
    console.log('  0 checks run — exit code 2 means skipped, not failed.')
    return 2
  }
  check('the Docker engine answers and reports its version', 'apps.md#requirements', Boolean(engine.out), engine.out)

  if (!(await stat(serverEntry).catch(() => null))) {
    console.log(`\nFAIL No built server at ${serverEntry} — run npm run build first.`)
    return 1
  }

  const compose = dockerTry(['compose', 'version'], 30_000)
  const composeAvailable = compose.ok
  if (!composeAvailable) skip('compose project checks', 'apps.md#compose', 'the docker compose plugin is not installed')

  // An image that is already on the machine is used as it is: pulling it would
  // need a registry and could replace what the runner prepared. Either path is
  // correct, so this is a note in the log, not a check that cannot fail.
  const localImage = dockerTry(['image', 'inspect', '--format', '{{.Id}}', baseImage], 30_000)
  const imagePull = !localImage.ok
  console.log(
    `note the fixture image is ${imagePull ? 'pulled from the registry' : 'already on this machine'}  [apps.md#ports-and-the-url]`,
  )

  home = await mkdtemp(join(tmpdir(), 'agent-env-hosting-'))
  const workspace = join(home, 'workspace')
  await prepareWorkspace(workspace)
  console.log(`\nTemporary home: ${home}\nDocker CLI: ${dockerBin}\nFixture image: ${baseImage} (webroot ${webRoot})\n`)

  transport = new StdioClientTransport({
    command: process.execPath,
    args: [serverEntry],
    cwd: dirname(serverEntry),
    stderr: 'pipe',
    env: {
      ...process.env,
      AGENT_ENV_HOME: home,
      AGENT_ENV_WORKSPACE_DIR: workspace,
      AGENT_ENV_PUBLIC_HOST: 'verify.local',
      AGENT_ENV_DOCKER: dockerBin,
      AGENT_ENV_AGENT_LABEL: 'verify-hosting',
    },
  })
  transport.stderr?.on('data', (chunk) => serverLog.push(chunk.toString('utf8')))
  client = new Client({ name: 'agent-env-verify-hosting', version: '0.1.0' })
  await client.connect(transport)

  // 1. The engine from the server's point of view, and an empty registry.
  const listed = await call('app_list')
  check(
    'app_list reports the engine the server will use',
    'apps.md#requirements',
    !listed.isError && listed.json?.engine?.available === true,
    listed.text,
  )
  check('a fresh home lists no apps', 'apps.md#managing', listed.json?.apps?.length === 0, listed.text)

  // 2. Build from a Dockerfile, publish a Docker-chosen port, health-check it.
  created.add('verify-site')
  const site = await call('app_deploy', {
    name: 'verify-site',
    project: 'site',
    port: '80',
    health_path: '/',
    wait_ms: 60_000,
  })
  check(
    'a folder with a Dockerfile builds and runs',
    'apps.md#quick-start',
    !site.isError &&
      site.json?.built === true &&
      site.json?.app?.status === 'running' &&
      /^agent-env\/verify-site:\d{8}-\d{6}$/.test(site.json?.app?.image ?? ''),
    site.text,
  )
  const siteUrl = site.json?.url ?? ''
  const sitePort = siteUrl ? Number(new URL(siteUrl).port) : -1
  check(
    'a container port alone puts the URL on a port Docker picked',
    'apps.md#ports-and-the-url',
    /^http:\/\/127\.0\.0\.1:\d+$/.test(siteUrl) && sitePort > 0 && sitePort !== 80 && site.json?.app?.port?.container === 80,
    `${JSON.stringify(siteUrl)} ${JSON.stringify(site.json?.app?.port)}`,
  )
  check(
    'health_path is polled and reports the real 200',
    'apps.md#ports-and-the-url',
    site.json?.health?.checked === true && site.json?.health?.ok === true && site.json?.health?.status === 200,
    JSON.stringify(site.json?.health),
  )
  check(
    'the deploy carries a hint with the logs and stop command',
    'apps.md#managing',
    /app_logs name="verify-site"/.test(site.json?.hint ?? '') && /app_control name="verify-site"/.test(site.json?.hint ?? ''),
    site.json?.hint,
  )

  // Cancelling a deploy must remove the container it started, not leave it
  // running: the health check below is slow enough to cancel mid-flight.
  {
    const abortDeploy = new AbortController()
    const startedAt = Date.now()
    const pending = client
      .callTool(
        {
          name: 'app_deploy',
          // Nothing listens on container port 81, so the health check keeps
          // polling and the cancellation lands in the middle of the deploy.
          arguments: { name: 'verify-cancel', image: baseImage, port: '81:81', health_path: '/', wait_ms: 60_000, pull: false },
        },
        { signal: abortDeploy.signal },
      )
      .then((result) => ({ result }))
      .catch((error) => ({ error }))
    setTimeout(() => abortDeploy.abort(), 2_500)
    const settled = await pending
    const elapsed = Date.now() - startedAt
    const text = (settled.result?.content ?? [])
      .filter((block) => block.type === 'text')
      .map((block) => block.text)
      .join('\n')
    let json = null
    try {
      json = JSON.parse(text)
    } catch {
      json = null
    }
    await new Promise((resolve) => setTimeout(resolve, 2_000))
    let containerGone = true
    try {
      execSync(`${dockerBin} inspect agent-env-verify-cancel`, { stdio: 'ignore' })
      containerGone = false
    } catch {
      containerGone = true
    }
    check(
      'cancelling app_deploy removes the container it started',
      'tools.md#cancellation-and-progress',
      ('error' in settled || json?.cancelled === true) && elapsed < 15_000 && containerGone,
      `elapsed=${elapsed} gone=${containerGone} ${text.slice(0, 200)} ${'error' in settled ? settled.error?.name : ''}`,
    )
  }

  const served = await waitForHttp(siteUrl, (answer) => answer.status === 200 && answer.body.includes(MARKER))
  check('the URL serves the page the image was built from', 'apps.md#quick-start', served.status === 200, `${served.status} ${served.error ?? ''}`)

  // `redeploy: false` must be refused: the option used to be accepted and
  // ignored, so a second deploy replaced the running container silently.
  const idBefore = dockerTry(['inspect', '--format', '{{.Id}}', 'agent-env-verify-site'], 30_000).out
  const refusedRedeploy = await call('app_deploy', {
    name: 'verify-site',
    project: 'site',
    port: '80',
    redeploy: false,
    pull: false,
    wait_ms: 5_000,
  })
  const idAfter = dockerTry(['inspect', '--format', '{{.Id}}', 'agent-env-verify-site'], 30_000).out
  const stillServing = await http(siteUrl)
  check(
    'app_deploy with redeploy: false is refused and the running container is kept',
    'tools.md#app_deploy',
    refusedRedeploy.isError && /redeploy is false/.test(refusedRedeploy.text) && Boolean(idBefore) && idBefore === idAfter && stillServing.status === 200,
    `${JSON.stringify(refusedRedeploy.text.slice(0, 200))} id ${idBefore.slice(0, 12)} -> ${idAfter.slice(0, 12)}, HTTP ${stillServing.status} ${stillServing.error ?? ''}`,
  )

  // 3. Logs come from the container, including the requests just made.
  const logs = await call('app_logs', { name: 'verify-site', tail: 200 })
  check(
    'app_logs returns the requests the container served',
    'apps.md#managing',
    !logs.isError && /GET \/ HTTP\/1\.1" 200/.test(logs.json?.logs ?? ''),
    logs.text,
  )

  // 4. Labels and the restart policy are on the container Docker actually has.
  const policy = dockerTry(['inspect', '--format', '{{.HostConfig.RestartPolicy.Name}}', 'agent-env-verify-site'], 30_000)
  check('the container runs with unless-stopped', 'apps.md#environment-data-and-mounts', policy.ok && policy.out === 'unless-stopped', policy.out)
  const labels = dockerTry(
    ['ps', '--filter', 'label=agent-env.managed=1', '--filter', 'label=agent-env.app=verify-site', '--format', '{{.Names}}'],
    30_000,
  )
  check('the container carries the documented labels', 'apps.md#the-registry', labels.out.split('\n').includes('agent-env-verify-site'), labels.out)

  // 5. Stop leaves it stopped and silent; start brings the same URL back.
  const stopped = await call('app_control', { name: 'verify-site', action: 'stop' })
  check('app_control stops the app', 'apps.md#managing', !stopped.isError && stopped.json?.app?.status === 'stopped', stopped.text)
  const down = await waitForHttp(siteUrl, (answer) => answer.status === null, 15_000)
  check('a stopped app stops answering on its URL', 'apps.md#managing', down.status === null, `${down.status} ${down.error ?? ''}`)
  const started = await call('app_control', { name: 'verify-site', action: 'start' })
  check('app_control starts it again', 'apps.md#managing', !started.isError && started.json?.app?.status === 'running', started.text)
  // Docker assigns an unpinned host port at start, so the URL to open is the
  // one the control result reports, not the one the deploy returned.
  const startedUrl = started.json?.app?.url ?? ''
  check(
    'app_control reports the URL the app has now',
    'apps.md#ports-and-the-url',
    /^http:\/\/127\.0\.0\.1:\d+$/.test(startedUrl),
    `${JSON.stringify(startedUrl)} ${JSON.stringify(stopped.json?.app?.url)}`,
  )
  const back = await waitForHttp(startedUrl, (answer) => answer.status === 200 && answer.body.includes(MARKER))
  check('the started app answers on the URL app_control returned', 'apps.md#managing', back.status === 200, `${back.status} ${back.error ?? ''}`)
  const listedAfterStart = await call('app_list')
  const afterStartUrl = listedAfterStart.json?.apps?.find((app) => app.name === 'verify-site')?.url
  check('app_list reports the same current URL', 'apps.md#managing', afterStartUrl === startedUrl, `${JSON.stringify(afterStartUrl)} vs ${JSON.stringify(startedUrl)}`)
  const restarted = await call('app_control', { name: 'verify-site', action: 'restart' })
  check('app_control restarts it', 'apps.md#managing', !restarted.isError && restarted.json?.app?.status === 'running', restarted.text)
  const restartedUrl = restarted.json?.app?.url ?? ''
  const afterRestart = await waitForHttp(restartedUrl, (answer) => answer.status === 200 && answer.body.includes(MARKER))
  check(
    'the restarted app answers on the URL app_control returned',
    'apps.md#managing',
    afterRestart.status === 200,
    `${JSON.stringify(restartedUrl)} ${afterRestart.status} ${afterRestart.error ?? ''}`,
  )

  // 6. The registry has the documented fields, and nothing else is required.
  const registry = await readJson(join(home, 'apps.json'))
  const siteRecord = registry?.apps?.find((app) => app.name === 'verify-site')
  const documentedFields = ['name', 'mode', 'image', 'container', 'url', 'bind', 'port', 'envFile', 'envNames', 'mounts', 'restartPolicy', 'status', 'lastError']
  check(
    'apps.json holds the documented fields for the app, with its current URL',
    'apps.md#the-registry',
    registry.version === 1 &&
      siteRecord &&
      documentedFields.every((field) => field in siteRecord) &&
      siteRecord.url === restartedUrl &&
      siteRecord.port?.host === Number(new URL(restartedUrl).port),
    registry ? JSON.stringify(siteRecord ?? {}) : `no registry at ${join(home, 'apps.json')}`,
  )

  // 6b. A restart made outside this server moves the host port Docker picked.
  // app_list must report the URL that answers now, not the deploy-time one. The
  // restart is preparation for that promise, not one of its own, so its result
  // is part of this check's detail rather than a separate line.
  const outsideRestart = dockerTry(['restart', 'agent-env-verify-site'], 60_000)
  const dockerPortLine = dockerTry(['port', 'agent-env-verify-site', '80'], 30_000).out.split('\n')[0]?.trim() ?? ''
  const reportedPort = /:(\d+)$/.exec(dockerPortLine)?.[1] ?? ''
  const expectedUrl = reportedPort ? `http://127.0.0.1:${reportedPort}` : ''
  const listedAfterOutside = await call('app_list')
  const outsideUrl = listedAfterOutside.json?.apps?.find((app) => app.name === 'verify-site')?.url ?? ''
  const outsidePage = await waitForHttp(outsideUrl, (answer) => answer.status === 200 && answer.body.includes(MARKER))
  const registryAfterOutside = await readJson(join(home, 'apps.json'))
  const storedAfterOutside = registryAfterOutside?.apps?.find((app) => app.name === 'verify-site')?.url ?? ''
  check(
    'app_list reports the URL Docker has after a restart from outside',
    'apps.md#ports-and-the-url',
    outsideRestart.ok &&
      Boolean(expectedUrl) &&
      outsideUrl === expectedUrl &&
      storedAfterOutside === expectedUrl &&
      outsidePage.status === 200,
    `docker restart ${outsideRestart.ok ? 'ok' : JSON.stringify(outsideRestart.out)}, docker port ${JSON.stringify(dockerPortLine)} -> ${JSON.stringify(expectedUrl)}, app_list -> ${JSON.stringify(outsideUrl)}, registry -> ${JSON.stringify(storedAfterOutside)}, HTTP ${outsidePage.status} ${outsidePage.error ?? ''}`,
  )

  // 7. A container deleted by hand reads `missing`, and app_remove clears it.
  dockerTry(['rm', '--force', 'agent-env-verify-site'], 60_000)
  const afterDelete = await call('app_list')
  const missing = afterDelete.json?.apps?.find((app) => app.name === 'verify-site')
  check('a container removed by hand reads missing', 'apps.md#managing', missing?.status === 'missing', JSON.stringify(missing ?? {}))
  const removed = await call('app_remove', { name: 'verify-site', confirm: true, volumes: true })
  created.delete('verify-site')
  check('app_remove forgets the app', 'apps.md#managing', !removed.isError && removed.json?.removed === true, removed.text)

  // 8. An existing image, a pinned host port, a read-only mount, env vars.
  const pinnedPort = await freePort()
  created.add('verify-mounted')
  const mounted = await call('app_deploy', {
    name: 'verify-mounted',
    image: baseImage,
    port: `${pinnedPort}:80`,
    pull: imagePull,
    env: { VERIFY_TOKEN: 'verify-env-value-not-in-registry' },
    binds: [{ source: 'site', target: webRoot, readonly: true }],
  })
  check(
    'an existing image runs with the pinned host port',
    'apps.md#ports-and-the-url',
    !mounted.isError &&
      mounted.json?.url === `http://127.0.0.1:${pinnedPort}` &&
      mounted.json?.app?.port?.host === pinnedPort &&
      mounted.json?.app?.port?.container === 80,
    mounted.text,
  )
  const mountedPage = await waitForHttp(mounted.json?.url, (answer) => answer.status === 200 && answer.body.includes(MARKER))
  check(
    'a read-only workspace mount is what the container serves',
    'apps.md#environment-data-and-mounts',
    mountedPage.status === 200 && mounted.json?.app?.mounts?.some((spec) => spec.endsWith(':ro')),
    `${mountedPage.status} ${JSON.stringify(mounted.json?.app?.mounts)}`,
  )

  const envFile = join(home, 'apps', 'verify-mounted.env')
  const envMode = (await stat(envFile).catch(() => null))?.mode ?? 0
  if (process.platform === 'win32') skip('the env file is 0600', 'apps.md#environment-data-and-mounts', 'POSIX file modes do not exist on Windows')
  else check('the env file is written 0600', 'apps.md#environment-data-and-mounts', (envMode & 0o777) === 0o600, (envMode & 0o777).toString(8))

  const envRegistry = await readJson(join(home, 'apps.json'))
  const envRecord = envRegistry?.apps?.find((app) => app.name === 'verify-mounted')
  check(
    'the registry records env names and never their values',
    'apps.md#environment-data-and-mounts',
    envRecord?.envNames?.includes('VERIFY_TOKEN') && !JSON.stringify(envRegistry).includes('verify-env-value-not-in-registry'),
    JSON.stringify(envRecord?.envNames ?? []),
  )
  const containerEnv = dockerTry(['inspect', '--format', '{{json .Config.Env}}', 'agent-env-verify-mounted'], 30_000)
  check(
    'Docker passed the variables from that env file',
    'apps.md#environment-data-and-mounts',
    containerEnv.out.includes('VERIFY_TOKEN=verify-env-value-not-in-registry'),
    containerEnv.out,
  )

  // 9. bind: "0.0.0.0" puts AGENT_ENV_PUBLIC_HOST in the URL.
  const exposed = await call('app_deploy', { name: 'verify-mounted', image: baseImage, port: '80', bind: '0.0.0.0', pull: false })
  const exposedUrl = exposed.json?.url ?? ''
  check(
    'bind 0.0.0.0 builds the URL from AGENT_ENV_PUBLIC_HOST',
    'apps.md#ports-and-the-url',
    /^http:\/\/verify\.local:\d+$/.test(exposedUrl),
    exposedUrl,
  )
  const exposedPage = await waitForHttp(exposedUrl.replace('verify.local', '127.0.0.1'), (answer) => answer.status === 200)
  check('the port published on 0.0.0.0 answers on this machine', 'apps.md#ports-and-the-url', exposedPage.status === 200, `${exposedPage.status} ${exposedPage.error ?? ''}`)

  // 10. No port: running, url null.
  created.add('verify-noport')
  const noPort = await call('app_deploy', { name: 'verify-noport', image: baseImage, pull: false })
  check(
    'no port means a running app with no URL',
    'apps.md#ports-and-the-url',
    !noPort.isError && noPort.json?.url === null && noPort.json?.app?.status === 'running',
    noPort.text,
  )

  // 11. A failing health path is reported and never deletes the container.
  created.add('verify-health')
  const badHealth = await call('app_deploy', {
    name: 'verify-health',
    image: baseImage,
    port: '80',
    health_path: '/missing',
    wait_ms: 10_000,
    pull: false,
  })
  check(
    'a health check that meets a 404 says so',
    'apps.md#ports-and-the-url',
    !badHealth.isError &&
      badHealth.json?.health?.checked === true &&
      badHealth.json?.health?.ok === false &&
      badHealth.json?.health?.status === 404,
    JSON.stringify(badHealth.json?.health),
  )
  check(
    'a failed health check leaves the container running',
    'apps.md#ports-and-the-url',
    badHealth.json?.app?.status === 'running',
    JSON.stringify(badHealth.json?.app?.status),
  )

  // 12. Compose: fixed project name, the port from the file, stop/start/remove.
  if (composeAvailable) {
    created.add('verify-stack')
    const stack = await call('app_deploy', { name: 'verify-stack', compose: 'compose.yaml' })
    check(
      'a compose file comes up as agent-env-<name>',
      'apps.md#compose',
      !stack.isError &&
        stack.json?.app?.mode === 'compose' &&
        stack.json?.app?.project === 'agent-env-verify-stack' &&
        /^http:\/\/127\.0\.0\.1:\d+$/.test(stack.json?.url ?? ''),
      stack.text,
    )
    const stackPage = await waitForHttp(stack.json?.url, (answer) => answer.status === 200 && answer.body.includes(MARKER))
    check('the URL is the port the compose file publishes', 'apps.md#compose', stackPage.status === 200, `${stackPage.status} ${stackPage.error ?? ''}`)
    const composePs = dockerTry(
      ['ps', '--filter', 'label=com.docker.compose.project=agent-env-verify-stack', '--format', '{{.Names}}'],
      30_000,
    )
    check('the project name is fixed, so later calls address the same stack', 'apps.md#compose', composePs.out.includes('agent-env-verify-stack'), composePs.out)
    const stackStopped = await call('app_control', { name: 'verify-stack', action: 'stop' })
    check('a compose project stops through the same call', 'apps.md#compose', !stackStopped.isError && stackStopped.json?.app?.status === 'stopped', stackStopped.text)
    const stackStarted = await call('app_control', { name: 'verify-stack', action: 'start' })
    check('and starts again', 'apps.md#compose', !stackStarted.isError && stackStarted.json?.app?.status === 'running', stackStarted.text)
    const stackStartedUrl = stackStarted.json?.app?.url ?? ''
    check('a compose start reports the URL it answers on now', 'apps.md#compose', /^http:\/\/127\.0\.0\.1:\d+$/.test(stackStartedUrl), stackStartedUrl)
    const stackBack = await waitForHttp(stackStartedUrl, (answer) => answer.status === 200, 25_000)
    check('the compose URL answers after the restart', 'apps.md#compose', stackBack.status === 200, `${stackBack.status} ${stackBack.error ?? ''}`)
    const stackRemoved = await call('app_remove', { name: 'verify-stack', confirm: true, volumes: true })
    created.delete('verify-stack')
    check('app_remove takes the compose project down', 'apps.md#compose', !stackRemoved.isError && stackRemoved.json?.removed === true, stackRemoved.text)
  }

  // 13. Refusals that must happen before Docker touches anything.
  const badPort = await call('app_deploy', { name: 'verify-badport', project: 'site', port: '99999' })
  check('a port outside 1-65535 is refused', 'tools.md#app_deploy', badPort.isError && /outside/.test(badPort.text), badPort.text)
  const escape = await call('app_deploy', { name: 'verify-escape', project: '../..' })
  check('a project outside the workspace is refused', 'apps.md#quick-start', escape.isError && !escape.json, escape.text)
  const nofile = await call('app_deploy', { name: 'verify-nofile', project: 'empty' })
  check('a folder without a Dockerfile names the missing file', 'apps.md#quick-start', nofile.isError && /No Dockerfile/.test(nofile.text), nofile.text)

  // 14. Everything this run created is gone.
  for (const name of ['verify-mounted', 'verify-noport', 'verify-health']) {
    const result = await call('app_remove', { name, confirm: true, volumes: true })
    check(`app_remove cleans up ${name}`, 'apps.md#managing', !result.isError && result.json?.removed === true, result.text)
    created.delete(name)
  }
  const finals = await call('app_list')
  check('the registry is empty again', 'apps.md#managing', finals.json?.apps?.length === 0, finals.text)
  const leftovers = dockerTry(['ps', '--all', '--format', '{{.Names}}'], 30_000)
    .out.split('\n')
    .filter((name) => name.startsWith('agent-env-verify-'))
  check('no verify container is left on the machine', 'apps.md#managing', leftovers.length === 0, leftovers.join(', '))

  summary()
  return results.failed ? 1 : 0
}

let exitCode = 1
try {
  exitCode = await main()
} catch (error) {
  results.failed += 1
  console.log(`\nFAIL the check stopped: ${error instanceof Error ? error.message : String(error)}`)
  if (serverLog.length) console.log(`\nserver stderr:\n${short(serverLog.join(''), 2_000)}`)
  exitCode = 1
} finally {
  await cleanup()
}
process.exit(exitCode)
