#!/usr/bin/env node
/**
 * Starts the built server over stdio, exercises every tool group, the
 * resources, the prompt and the dashboard HTTP API. Exits non-zero on the
 * first category of failure.
 */
import { execFileSync, spawn, spawnSync } from 'node:child_process'
import { mkdir, mkdtemp, readdir, readFile, rm, stat, writeFile } from 'node:fs/promises'
import { createServer } from 'node:http'
import { tmpdir } from 'node:os'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

import { Client } from '@modelcontextprotocol/client'
import { StdioClientTransport } from '@modelcontextprotocol/client/stdio'

const here = fileURLToPath(new URL('..', import.meta.url))
// AGENT_ENV_MCP_BIN points the same suite at an installed package, so a tarball
// install is tested by exactly the checks the repo build is tested by.
const serverEntry = process.env.AGENT_ENV_MCP_BIN ? resolve(process.env.AGENT_ENV_MCP_BIN) : join(here, 'dist', 'index.js')
const failures = []
const notes = []

async function waitUntil(predicate, timeoutMs) {
  const deadline = Date.now() + timeoutMs
  while (Date.now() < deadline) {
    if (await predicate()) return true
    await new Promise((resolve) => setTimeout(resolve, 100))
  }
  return false
}

function check(label, condition, detail) {
  if (condition) {
    notes.push(`ok   ${label}`)
  } else {
    failures.push(`FAIL ${label}${detail ? ` -> ${detail}` : ''}`)
  }
}

const home = await mkdtemp(join(tmpdir(), 'agent-env-smoke-'))
const workspace = join(home, 'project')
const sandbox = join(home, 'sandbox')
const serverLog = []
const adminToken = 'smoke-admin-token'
let uiProcess = null
let liveChecksRan = false

/**
 * Docker cannot run in every CI box, so the hosting tests drive a stand-in CLI
 * that keeps its containers in a JSON file and records every argv it receives.
 * It proves the orchestration (build, run, labels, ports, env file, compose,
 * stop/start/remove) without needing a daemon.
 */
const FAKE_DOCKER = String.raw`import { appendFileSync, existsSync, readFileSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

const dir = dirname(fileURLToPath(import.meta.url))
const stateFile = join(dir, 'state.json')
const args = process.argv.slice(2)
appendFileSync(join(dir, 'calls.log'), JSON.stringify(args) + '\n')

if (existsSync(join(dir, 'daemon-down'))) {
  process.stderr.write('Cannot connect to the Docker daemon at unix:///var/run/docker.sock. Is the docker daemon running?\n')
  process.exit(1)
}

const load = () => {
  try { return JSON.parse(readFileSync(stateFile, 'utf8')) } catch { return { containers: {}, compose: {} } }
}
const state = load()
state.containers ||= {}
state.compose ||= {}
state.ports ||= {}
const save = () => writeFileSync(stateFile, JSON.stringify(state, null, 2))
const valueAfter = (flag) => args[args.indexOf(flag) + 1]

const command = args[0]
if (command === 'version') {
  process.stdout.write(JSON.stringify({ Client: { Version: '27.4.0' }, Server: { Version: '27.4.0' } }) + '\n')
  process.exit(0)
}
if (command === 'build' || command === 'pull') {
  process.exit(0)
}
if (command === 'run') {
  const name = valueAfter('--name')
  state.containers[name] = 'running'
  const publish = valueAfter('--publish')
  if (publish) {
    // "127.0.0.1::3000" lets Docker pick the host port; "127.0.0.1:8080:80" pins it.
    const parts = publish.split(':')
    const pinned = parts.length === 3 ? parts[1] : ''
    const host = pinned || String(49153 + Object.keys(state.ports).length)
    state.ports[name] = { container: Number(parts[parts.length - 1]), host: Number(host) }
  }
  save()
  process.stdout.write('fake-container-id\n')
  process.exit(0)
}
if (command === 'inspect') {
  const name = args[args.length - 1]
  const status = state.containers[name]
  if (!status) {
    process.stderr.write('Error: No such object: ' + name + '\n')
    process.exit(1)
  }
  const format = valueAfter('--format') ?? ''
  if (format.includes('.NetworkSettings.Ports')) {
    // One inspect answers both halves of the app_list refresh, as Docker's does.
    const entry = state.ports[name]
    const ports = entry ? { [entry.container + '/tcp']: [{ HostIp: '127.0.0.1', HostPort: String(entry.host) }] } : {}
    process.stdout.write((status === 'running' ? 'running' : 'stopped') + '\t' + JSON.stringify(ports) + '\n')
    process.exit(0)
  }
  process.stdout.write((status === 'running' ? 'running' : 'stopped') + '\n')
  process.exit(0)
}
if (command === 'port') {
  const entry = state.ports[args[1]]
  if (entry && entry.container === Number(args[2])) {
    process.stdout.write('127.0.0.1:' + entry.host + '\n')
    process.exit(0)
  }
  process.stdout.write('127.0.0.1:49153\n')
  process.exit(0)
}
if (command === 'logs') {
  process.stdout.write('fake app listening on 0.0.0.0:3000\nGET / 200\n')
  process.exit(0)
}
if (command === 'start' || command === 'stop' || command === 'restart') {
  const name = args[1]
  state.containers[name] = command === 'stop' ? 'exited' : 'running'
  save()
  process.exit(0)
}
if (command === 'rm') {
  delete state.containers[args[args.length - 1]]
  delete state.ports[args[args.length - 1]]
  save()
  process.exit(0)
}
if (command === 'compose') {
  const project = valueAfter('--project-name')
  const action = args.find((arg) => ['up', 'ps', 'logs', 'start', 'stop', 'restart', 'down'].includes(arg))
  if (action === 'up') { state.compose[project] = 'running'; save(); process.exit(0) }
  if (action === 'down') { delete state.compose[project]; save(); process.exit(0) }
  if (action === 'start' || action === 'restart') { state.compose[project] = 'running'; save(); process.exit(0) }
  if (action === 'stop') { state.compose[project] = 'stopped'; save(); process.exit(0) }
  if (action === 'logs') { process.stdout.write('compose-web-1 | listening on 80\n'); process.exit(0) }
  if (action === 'ps') {
    const running = state.compose[project] === 'running'
    process.stdout.write(JSON.stringify(running ? [{ Service: 'web', State: 'running', Publishers: [{ PublishedPort: 5173, TargetPort: 80, Protocol: 'tcp' }] }] : []) + '\n')
    process.exit(0)
  }
}
process.exit(0)
`

/**
 * A browser cannot be installed in every CI box either. This stand-in answers
 * `--version`, prints a small DOM for `--dump-dom` and writes a PNG for
 * `--screenshot`, so the tests prove the launch flags, the text extraction,
 * link resolution and the file handling without a real engine.
 */
const FAKE_BROWSER = String.raw`import { appendFileSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

const dir = dirname(fileURLToPath(import.meta.url))
const args = process.argv.slice(2)
appendFileSync(join(dir, 'calls.log'), JSON.stringify(args) + ' ld=' + (process.env.LD_LIBRARY_PATH || '') + '\n')

if (args.includes('--version')) {
  process.stdout.write('Chromium 131.0.6778.85\n')
  process.exit(0)
}

const shot = args.find((arg) => arg.startsWith('--screenshot='))
if (shot) {
  writeFileSync(shot.slice('--screenshot='.length), Buffer.from('89504e470d0a1a0a', 'hex'))
  process.exit(0)
}

const target = args[args.length - 1] || ''
if (target.includes('hang')) {
  const profileArg = args.find((arg) => arg.startsWith('--user-data-dir='))
  const profile = profileArg ? profileArg.slice('--user-data-dir='.length) : dir
  writeFileSync(join(profile, 'pid.txt'), String(process.pid))
  setInterval(() => {}, 1000)
  await new Promise(() => {})
}

if (args.includes('--dump-dom')) {
  process.stdout.write('<!doctype html><html><head><title>Fake page</title><style>body{color:red}</style><script>console.log(\"noise\")</script></head><body><h1>Hello smoke</h1><p>Rendered by a stand-in browser &amp; friends.</p><a href=\"/next\">Next page</a><a href=\"javascript:void(0)\">Skip</a></body></html>')
  process.exit(0)
}

process.exit(0)
`

async function setupFakeDocker() {
  const dir = await mkdtemp(join(tmpdir(), 'agent-env-docker-'))
  const script = join(dir, 'docker.mjs')
  await writeFile(script, FAKE_DOCKER, 'utf8')
  return { dir, script, command: `${process.execPath} "${script}"` }
}

async function setupFakeBrowser() {
  const dir = await mkdtemp(join(tmpdir(), 'agent-env-browser-'))
  const script = join(dir, 'chrome.mjs')
  await writeFile(script, FAKE_BROWSER, 'utf8')
  return { dir, script, command: `${process.execPath} "${script}"` }
}

const fakeDocker = await setupFakeDocker()
const fakeBrowser = await setupFakeBrowser()
// The stand-in keeps the suite runnable on a machine with no browser at all.
// AGENT_ENV_BROWSER names a real binary instead — the CI job that installs
// Chromium sets it — and the browser group then answers against that engine.
const liveBrowser = process.env.AGENT_ENV_BROWSER?.trim() || ''
const browserCommand = liveBrowser || fakeBrowser.command
// SMOKE_REQUIRE_REAL_BROWSER turns that offer into a gate: a run that was meant
// to exercise a real engine fails instead of falling back to the stand-in.
const requireRealBrowser = /^(1|true|yes)$/i.test(process.env.SMOKE_REQUIRE_REAL_BROWSER?.trim() ?? '')
if (requireRealBrowser && !liveBrowser) {
  console.error(
    'FAIL SMOKE_REQUIRE_REAL_BROWSER is set but AGENT_ENV_BROWSER is empty: this run would drive the stand-in browser, not a real one.',
  )
  await rm(fakeDocker.dir, { recursive: true, force: true })
  await rm(fakeBrowser.dir, { recursive: true, force: true })
  process.exit(1)
}
const { extractLinks } = await import(new URL('../dist/browser/engine.js', import.meta.url).href)

const client = new Client({ name: 'agent-env-smoke', version: '0.1.0' })
const transport = new StdioClientTransport({
  command: process.execPath,
  args: [serverEntry],
  cwd: dirname(serverEntry),
  stderr: 'pipe',
  env: {
    ...process.env,
    AGENT_ENV_HOME: home,
    APP_URL: 'https://smoke.example',
    AGENT_ENV_WORKSPACE_DIR: workspace,
    AGENT_ENV_SANDBOX_DIR: sandbox,
    AGENT_ENV_ALLOW_UNSAFE_COMMANDS: '',
    AGENT_ENV_AGENT_LABEL: 'smoke',
    AGENT_ENV_DOCKER: fakeDocker.command,
    AGENT_ENV_BROWSER: browserCommand,
    // The stand-in proves that hostEnv() forwards the loader path. A real
    // browser needs whatever the machine already exports, untouched.
    LD_LIBRARY_PATH: liveBrowser ? (process.env.LD_LIBRARY_PATH ?? '') : '/agent-env-smoke-libs',
  },
})
transport.stderr?.on('data', (chunk) => serverLog.push(chunk.toString('utf8')))

async function call(name, args = {}) {
  const result = await client.callTool({ name, arguments: args })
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

/** Collects a child's stdout and stderr into one growing buffer. */
function collectOutput(proc) {
  const state = { text: '' }
  const append = (chunk) => {
    state.text += chunk.toString('utf8')
  }
  proc.stdout?.on('data', append)
  proc.stderr?.on('data', append)
  return state
}

/** Waits until the collected output matches `pattern`, and returns the match. */
async function waitForMatch(state, pattern, timeoutMs = 20_000) {
  const deadline = Date.now() + timeoutMs
  for (;;) {
    const match = pattern.exec(state.text)
    if (match) return match
    if (Date.now() > deadline) throw new Error(`timed out waiting for ${pattern} in:\n${state.text.trim()}`)
    await new Promise((resolve) => setTimeout(resolve, 100))
  }
}

function stopChild(proc) {
  return new Promise((resolve) => {
    if (proc.exitCode !== null) {
      resolve()
      return
    }
    proc.once('exit', resolve)
    proc.kill('SIGTERM')
  })
}

/** `agent-env-mcp --help | head` closes stdout early; that must not crash. */
async function cliPipeChecks() {
  const proc = spawn(process.execPath, [serverEntry, '--help'], { stdio: ['ignore', 'pipe', 'pipe'] })
  let stderr = ''
  proc.stderr.on('data', (chunk) => {
    stderr += chunk.toString('utf8')
  })
  proc.stdout.once('data', () => proc.stdout.destroy())
  const code = await new Promise((resolve) => proc.once('close', resolve))
  check('a closed stdout pipe does not crash the CLI', code === 0 && !stderr.includes('EPIPE'), `exit ${code}: ${stderr.slice(0, 160)}`)
}

/**
 * The path a new user walks: a home with no tokens at all. Start the console,
 * read the token it prints, and prove it works — without AGENT_ENV_UI_TOKEN.
 */
async function firstRunChecks() {
  const freshHome = await mkdtemp(join(tmpdir(), 'agent-env-first-run-'))
  const env = { ...process.env, AGENT_ENV_HOME: freshHome, AGENT_ENV_WORKSPACE_DIR: workspace, AGENT_ENV_SANDBOX_DIR: sandbox }
  delete env.AGENT_ENV_UI_TOKEN

  const start = () =>
    spawn(process.execPath, [serverEntry, '--ui', '--port', '0'], { cwd: dirname(serverEntry), env, stdio: ['ignore', 'pipe', 'pipe'] })

  const first = start()
  const firstOutput = collectOutput(first)
  try {
    const urlMatch = await waitForMatch(firstOutput, /(http:\/\/127\.0\.0\.1:\d+)/)
    const tokenMatch = await waitForMatch(firstOutput, /(aenv_[0-9a-f]{8}_[0-9a-f]{32})/)
    const base = urlMatch[1]
    const token = tokenMatch[1]

    check(
      'first start prints an admin token once',
      /admin\s+created now/.test(firstOutput.text) && /^aenv_[0-9a-f]{8}_[0-9a-f]{32}$/.test(token),
      firstOutput.text.trim().slice(0, 300),
    )

    const meResponse = await fetch(`${base}/api/me`, { headers: { authorization: `Bearer ${token}` } })
    const me = await meResponse.json()
    check('the printed token logs in as admin', meResponse.status === 200 && me.role === 'admin', JSON.stringify(me))

    const overview = await (await fetch(`${base}/api/overview`, { headers: { authorization: `Bearer ${token}` } })).json()
    check(
      'a fresh home reports zero sessions, notes and handovers',
      overview.counts?.memory === 0 && overview.counts?.handovers === 0 && overview.counts?.toolCalls === 0 && overview.counts?.tokens === 1,
      JSON.stringify(overview.counts),
    )

    const stored = await readFile(join(freshHome, 'tokens.json'), 'utf8')
    check('the bootstrap token is stored hashed', !stored.includes(token) && stored.includes('"hash"'), stored.slice(0, 120))

    await stopChild(first)

    const second = start()
    const secondOutput = collectOutput(second)
    try {
      await waitForMatch(secondOutput, /(http:\/\/127\.0\.0\.1:\d+)/)
      await waitForMatch(secondOutput, /already stored/)
      check('a later start never prints a secret again', !/aenv_[0-9a-f]{8}_[0-9a-f]{32}/.test(secondOutput.text), secondOutput.text.trim().slice(0, 300))
    } finally {
      await stopChild(second)
    }
  } finally {
    await stopChild(first)
    await rm(freshHome, { recursive: true, force: true })
  }
}

/**
 * `docs/first-session.md` is the page a new user follows from nothing to a
 * working session, and a page like that is only worth having if it is true.
 * This walks its path over real stdio against a home that does not exist yet —
 * initialize, tools/list, briefing, memory_set, memory_get, handover_save —
 * and then holds the page to its own words: every line it prints in a ```text
 * block has to appear in what this run actually produced, so an invented
 * fragment fails the suite instead of confusing a reader.
 *
 * The two failure stories belong to the path as well, because "the server never
 * registered" and "a tool refused" look nothing alike to someone who has never
 * seen this repository: the first is a process that exits before a tool exists,
 * the second is a server that answers, with a hint.
 */
async function firstSessionChecks() {
  const root = await mkdtemp(join(tmpdir(), 'agent-env-first-session-doc-'))
  const freshHome = join(root, 'data')
  const project = join(root, 'project')
  const transcript = { text: '' }
  const session = new Client({ name: 'first-session', version: '1.0.0' })
  const sessionTransport = new StdioClientTransport({
    command: process.execPath,
    args: [serverEntry],
    cwd: dirname(serverEntry),
    stderr: 'pipe',
    env: { ...process.env, AGENT_ENV_HOME: freshHome, AGENT_ENV_WORKSPACE_DIR: project, AGENT_ENV_AGENT_LABEL: 'claude-code' },
  })
  sessionTransport.stderr?.on('data', (chunk) => {
    transcript.text += chunk.toString('utf8')
  })

  const tool = async (name, args) => {
    const result = await session.callTool({ name, arguments: args })
    const text = (result.content ?? [])
      .filter((block) => block.type === 'text')
      .map((block) => block.text)
      .join('\n')
    transcript.text += `\n${text}\n`
    let json = null
    try {
      json = JSON.parse(text)
    } catch {
      json = null
    }
    return { isError: Boolean(result.isError), text, json }
  }

  const version = JSON.parse(await readFile(join(here, 'package.json'), 'utf8')).version
  let sessionId = ''
  let handoverId = ''

  try {
    const absent = await stat(freshHome).then(
      () => false,
      () => true,
    )
    check('the first session begins with no home directory at all', absent, freshHome)

    await session.connect(sessionTransport)

    const announced = await waitUntil(() => transcript.text.includes(`agent-env ${version} ready`), 15_000)
    check(
      'the server announces itself on stderr before the first tool call',
      announced && transcript.text.includes('agent=claude-code'),
      transcript.text.slice(0, 300),
    )

    const info = session.getServerVersion()
    check('initialize names the server and its version', info?.name === 'agent-env' && info?.version === version, JSON.stringify(info))

    const { tools } = await session.listTools()
    const names = tools.map((entry) => entry.name)
    check(
      'tools/list lists the 88 tools, including the four the page uses',
      tools.length === 88 && ['briefing', 'memory_set', 'memory_get', 'handover_save'].every((name) => name === 'briefing' || names.includes(name)),
      `${tools.length} tools`,
    )
    check(
      'the page\'s tools are described, not only named',
      tools.every((entry) => typeof entry.description === 'string' && entry.description.length > 20) && names.includes('memory_set'),
      names.slice(0, 5).join(', '),
    )

    const prompt = await session.getPrompt({ name: 'briefing', arguments: { goal: 'remember the stack of this project' } })
    const briefing = prompt.messages.map((message) => (message.content?.type === 'text' ? message.content.text : '')).join('\n')
    transcript.text += `\n${briefing}\n`
    check(
      'the briefing opens the session with the empty state spelled out',
      briefing.startsWith('# Briefing') &&
        briefing.includes('## Handovers') &&
        briefing.includes('- none yet; write one with handover_save before this session ends') &&
        briefing.includes('## Memory') &&
        briefing.includes('- nothing saved yet'),
      briefing.slice(0, 300),
    )

    const saved = await tool('memory_set', { key: 'first-session/stack', value: 'Bun + Vite, deployed to Workers.', tags: ['project'] })
    sessionId = saved.json?.sessionId ?? ''
    check(
      'memory_set saves the note and attributes it to this agent',
      !saved.isError && saved.json?.status === 'saved' && saved.json?.key === 'first-session/stack' && saved.json?.author === 'claude-code' && sessionId.startsWith('s_'),
      saved.text.slice(0, 300),
    )
    check(
      'the note is one JSON file on disk, named after its key',
      await stat(join(freshHome, 'memory', 'first-session-stack.json')).then(
        () => true,
        () => false,
      ),
      join(freshHome, 'memory', 'first-session-stack.json'),
    )

    const read = await tool('memory_get', { key: 'first-session/stack' })
    check(
      'memory_get reads the note back, word for word',
      !read.isError && read.json?.value === 'Bun + Vite, deployed to Workers.' && read.json?.tags?.[0] === 'project',
      read.text.slice(0, 300),
    )

    const missing = await tool('memory_get', { key: 'first-session/missing' })
    check(
      'a missing key is a tool error that says what to run instead',
      missing.isError &&
        missing.text.includes('No memory stored under "first-session/missing".') &&
        missing.text.includes('Run memory_list to see every stored key, or memory_search with a word from the note.'),
      missing.text.slice(0, 300),
    )
    const afterRefusal = await session.listTools()
    check(
      'a refused call leaves the same server answering',
      afterRefusal.tools.length === 88,
      `${afterRefusal.tools.length} tools after the error`,
    )

    const handover = await tool('handover_save', {
      title: 'First session on this project',
      summary: 'Registered the server and saved the stack.',
      done: ['memory_set'],
      next: ['read the plan'],
      artifacts: ['first-session/stack'],
    })
    handoverId = handover.json?.id ?? ''
    check(
      'handover_save creates the handover and counts what it holds',
      !handover.isError &&
        handover.json?.status === 'created' &&
        handover.json?.sessionId === sessionId &&
        handover.json?.counts?.done === 1 &&
        handover.json?.counts?.next === 1 &&
        handover.json?.counts?.artifacts === 1,
      handover.text.slice(0, 300),
    )
    const handoverFile = join(freshHome, 'handovers', `${handoverId}.json`)
    check(
      'the handover lands beside the traces, named after the session',
      handoverId === sessionId &&
        (await stat(handoverFile).then(
          () => true,
          () => false,
        )) &&
        (await stat(join(freshHome, 'traces', 'events.jsonl')).then(
          () => true,
          () => false,
        )),
      handoverFile,
    )

    // The registration line the page tells the reader to paste, and the entry
    // point in it, are the same file this session is running.
    const snippet = spawnSync(process.execPath, [serverEntry, '--print-host-config', 'claude-code'], { encoding: 'utf8' })
    const registration = /^\s*claude mcp add mcp-aio -- node "(.+)"$/m.exec(snippet.stdout ?? '')
    const entryPoint = registration?.[1] ?? ''
    check(
      '--print-host-config claude-code prints a registration whose entry point exists',
      snippet.status === 0 && entryPoint !== '' && resolve(entryPoint) === resolve(serverEntry),
      `exit ${snippet.status}: ${entryPoint || snippet.stdout?.slice(0, 160)}`,
    )
    check(
      'the same snippet offers the form that names the roots',
      (snippet.stdout ?? '').includes('--env AGENT_ENV_HOME=') && (snippet.stdout ?? '').includes('--env AGENT_ENV_WORKSPACE_DIR='),
      (snippet.stdout ?? '').slice(0, 300),
    )
    const versionRun = spawnSync(process.execPath, [entryPoint || serverEntry, '--version'], { encoding: 'utf8' })
    transcript.text += `\n${versionRun.stdout ?? ''}${versionRun.stderr ?? ''}\n`
    check(
      'the entry point the registration names runs on its own',
      versionRun.status === 0 && versionRun.stdout?.trim() === `agent-env ${version}`,
      `exit ${versionRun.status}: ${versionRun.stdout?.trim()} ${versionRun.stderr?.slice(0, 160)}`,
    )

    // The other failure: a host that points at a path which is gone never starts
    // a server, so the host shows a failed server instead of a tool error.
    const goneEntry = join(root, 'gone', 'dist', 'index.js')
    const gone = spawnSync(process.execPath, [goneEntry], { encoding: 'utf8' })
    transcript.text += `\n${gone.stderr ?? ''}\n`
    check(
      'a registration pointing at a path that is gone exits before any tool exists',
      gone.status === 1 && (gone.stderr ?? '').includes(`Cannot find module '${goneEntry}'`),
      `exit ${gone.status}: ${(gone.stderr ?? '').split('\n').slice(0, 5).join(' | ')}`,
    )

    const doc = await readFile(join(here, 'docs', 'first-session.md'), 'utf8').catch(() => null)
    check('docs/first-session.md exists', doc !== null, join(here, 'docs', 'first-session.md'))
    const readme = await readFile(join(here, 'README.md'), 'utf8')
    check(
      'the package README links the page from the npx quickstart',
      /first-session\.md\)/.test(readme) && readme.includes('agent-env-mcp-server/docs/first-session.md'),
      'no docs/first-session.md link in README.md',
    )

    if (doc !== null) {
      // Every line the page prints inside a ```text fence has to be something
      // this run produced. Placeholders are written as `…`, so each fragment
      // around them still has to match exactly.
      const blocks = [...doc.matchAll(/^```text\n([\s\S]*?)^```$/gm)].map((match) => match[1])
      const invented = []
      for (const block of blocks) {
        for (const line of block.split('\n')) {
          for (const part of line.split('…')) {
            const wanted = part.trim()
            if (wanted.length < 3) continue
            if (!transcript.text.includes(wanted)) invented.push(wanted)
          }
        }
      }
      check(
        'every output line the page quotes came out of this run',
        blocks.length >= 4 && invented.length === 0,
        invented.length > 0 ? `not produced: ${invented.slice(0, 6).map((line) => JSON.stringify(line)).join(', ')}` : `${blocks.length} quoted blocks`,
      )
    }
  } finally {
    try {
      await session.close()
    } catch {
      /* already closed */
    }
    await rm(root, { recursive: true, force: true })
  }
}

/**
 * Every tool definition is context the model pays for before it reads the task,
 * so `AGENT_ENV_TOOL_GROUPS` is worth having only if a narrowed process really
 * is narrower: fewer tools over the protocol, the remaining ones still working,
 * a hidden tool answering the protocol's own error, and a typo stopping the
 * process instead of starting a server that silently lacks tools. The numbers
 * `docs/context-budget.md` quotes are checked here too, against a real
 * `tools/list`, so the page cannot claim a saving the server does not produce.
 */
async function toolFilterChecks() {
  const filteredHome = await mkdtemp(join(tmpdir(), 'agent-env-tool-groups-'))
  const open = async (groups) => {
    const session = new Client({ name: 'tool-groups-smoke', version: '1.0.0' })
    const sessionTransport = new StdioClientTransport({
      command: process.execPath,
      args: [serverEntry],
      cwd: dirname(serverEntry),
      stderr: 'pipe',
      env: { ...process.env, AGENT_ENV_HOME: filteredHome, AGENT_ENV_WORKSPACE_DIR: filteredHome, AGENT_ENV_TOOL_GROUPS: groups },
    })
    const stderr = { text: '' }
    sessionTransport.stderr?.on('data', (chunk) => {
      stderr.text += chunk.toString('utf8')
    })
    await session.connect(sessionTransport)
    const tool = async (name, args = {}) => {
      const result = await session.callTool({ name, arguments: args })
      const text = (result.content ?? [])
        .filter((block) => block.type === 'text')
        .map((block) => block.text)
        .join('\n')
      return { isError: Boolean(result.isError), text }
    }
    return { session, stderr, tool }
  }

  // The environment group stays exposed on purpose: a narrowed session still
  // needs one call that explains what it cannot see.
  const narrowed = await open('memory,handovers,environment')
  try {
    const { tools } = await narrowed.session.listTools()
    const names = tools.map((entry) => entry.name)
    check(
      'a narrowed process lists only the groups it was given',
      tools.length === 12 && names.includes('memory_set') && names.includes('handover_save') && names.includes('env_overview') && !names.includes('fs_read') && !names.includes('git_status'),
      `${tools.length} tools: ${names.join(', ')}`,
    )

    const saved = await narrowed.tool('memory_set', { key: 'filter/probe', value: 'narrowed registries still work' })
    const read = await narrowed.tool('memory_get', { key: 'filter/probe' })
    check(
      'the tools that remain are fully functional',
      !saved.isError && !read.isError && read.text.includes('narrowed registries still work'),
      read.text.slice(0, 200),
    )

    let hidden = { isError: false, text: '' }
    try {
      hidden = await narrowed.tool('fs_read', { path: 'package.json' })
    } catch (error) {
      hidden = { isError: true, text: error instanceof Error ? error.message : String(error) }
    }
    check(
      'a hidden tool answers the protocol error instead of running',
      hidden.isError && /unknown tool|not found|fs_read/i.test(hidden.text),
      hidden.text.slice(0, 200),
    )

    const overview = await narrowed.tool('env_overview')
    const parsed = (() => {
      try {
        return JSON.parse(overview.text)
      } catch {
        return null
      }
    })()
    check(
      'env_overview says which groups are exposed and which are hidden',
      Boolean(
        parsed?.tools &&
          parsed.tools.exposed === 12 &&
          parsed.tools.total === 88 &&
          Array.isArray(parsed.tools.groups) &&
          parsed.tools.groups.includes('memory') &&
          parsed.tools.hidden_groups.includes('files'),
      ),
      overview.text.slice(0, 300),
    )
  } finally {
    await narrowed.session.close()
  }

  // A typo must stop the process: a server missing the tools someone asked for
  // is worse than one that refuses to start and says which names are real.
  const typo = spawnSync(process.execPath, [serverEntry], {
    encoding: 'utf8',
    cwd: dirname(serverEntry),
    env: { ...process.env, AGENT_ENV_HOME: filteredHome, AGENT_ENV_WORKSPACE_DIR: filteredHome, AGENT_ENV_TOOL_GROUPS: 'memory,files,typo' },
    input: '',
    timeout: 20_000,
  })
  check(
    'an unknown group stops the server and lists the real ones',
    typo.status === 1 && /unknown group\(s\) in AGENT_ENV_TOOL_GROUPS: typo/.test(typo.stderr ?? '') && /Known groups: .*memory/.test(typo.stderr ?? ''),
    `exit ${typo.status}: ${(typo.stderr ?? '').slice(0, 240)}`,
  )

  // The measured manifest, against the number the context-budget page states.
  const { tools: allTools } = await client.listTools()
  const chars = JSON.stringify(allTools).length
  const measuredTokens = Math.ceil(chars / 4)
  const page = await readFile(join(here, 'docs', 'context-budget.md'), 'utf8')
  const quoted = /All 88 tools[^.]*?~([\d\s]+) estimated tokens/.exec(page)
  const stated = quoted ? Number(quoted[1].replace(/\s+/g, '')) : null
  check(
    'the context-budget page quotes the manifest this build produces',
    stated !== null && Math.abs(stated - measuredTokens) <= measuredTokens * 0.15,
    `page says ${stated}, this build measures ~${measuredTokens} tokens (${chars} chars) for ${allTools.length} tools`,
  )

  await rm(filteredHome, { recursive: true, force: true })
}

async function appsChecks() {
  await call('fs_write', { path: 'webapp/Dockerfile', content: 'FROM nginx:alpine\nCOPY index.html /usr/share/nginx/html/\n' })
  await call('fs_write', { path: 'webapp/index.html', content: '<h1>hosted</h1>\n' })
  await call('fs_write', { path: 'compose.yaml', content: 'services:\n  web:\n    image: nginx:alpine\n    ports:\n      - "80"\n' })

  const listed = await call('app_list')
  check(
    'app_list reports the Docker engine',
    !listed.isError && listed.json?.engine?.available === true && listed.json?.engine?.serverVersion === '27.4.0',
    listed.text.slice(0, 300),
  )
  check('app_list starts empty', Array.isArray(listed.json?.apps) && listed.json.apps.length === 0, listed.text.slice(0, 200))

  const deployed = await call('app_deploy', {
    name: 'preview',
    project: 'webapp',
    port: '3000',
    env: { PORT: '3000', SESSION_SECRET: 'shh-do-not-store' },
    binds: [{ source: 'webapp', target: '/app', readonly: true }],
    memory: '256m',
  })
  check(
    'app_deploy builds and runs a container',
    !deployed.isError && deployed.json?.app?.name === 'preview' && deployed.json?.app?.status === 'running' && deployed.json?.built === true,
    deployed.text.slice(0, 400),
  )
  check('app_deploy returns the URL it answers on', /^http:\/\/127\.0\.0\.1:\d+$/.test(deployed.json?.url ?? ''), JSON.stringify(deployed.json?.url))

  // `redeploy: false` means "do not replace what is already running". The option
  // used to be accepted and ignored, so this call replaced the app above.
  const callsBeforeRefusal = (await readFile(join(fakeDocker.dir, 'calls.log'), 'utf8')).split('\n').filter(Boolean).length
  const refused = await call('app_deploy', { name: 'preview', project: 'webapp', redeploy: false })
  const refusalCalls = (await readFile(join(fakeDocker.dir, 'calls.log'), 'utf8'))
    .split('\n')
    .filter(Boolean)
    .slice(callsBeforeRefusal)
  const kept = (await call('app_list')).json?.apps?.find((app) => app.name === 'preview')
  check(
    'app_deploy with redeploy: false is refused and leaves the running app alone',
    refused.isError &&
      /redeploy is false/.test(refused.text) &&
      !refusalCalls.some((line) => /"(build|run|rm|pull)"/.test(line)) &&
      kept?.status === 'running' &&
      kept?.url === deployed.json?.url,
    `${refused.text.slice(0, 200)} | calls ${refusalCalls.join(' ')} | ${JSON.stringify(kept ?? {})}`.slice(0, 400),
  )

  const calls = await readFile(join(fakeDocker.dir, 'calls.log'), 'utf8')
  check(
    'app_deploy publishes on loopback, labels the container and pins the restart policy',
    calls.includes('127.0.0.1::3000') && calls.includes('agent-env.app=preview') && calls.includes('agent-env.managed=1') && calls.includes('unless-stopped') && calls.includes('"--env-file"'),
    calls.split('\n').filter(Boolean).slice(-3).join('\n'),
  )

  const registry = await readFile(join(home, 'apps.json'), 'utf8')
  check(
    'the registry records env names but never their values',
    registry.includes('SESSION_SECRET') && !registry.includes('shh-do-not-store'),
    registry.slice(0, 300),
  )
  const envMode = (await stat(join(home, 'apps', 'preview.env'))).mode & 0o777
  check('the app env file is private to the user', envMode === 0o600, envMode.toString(8))

  const logs = await call('app_logs', { name: 'preview', tail: 50 })
  check('app_logs returns the container output', !logs.isError && /listening/.test(logs.json?.logs ?? ''), logs.text.slice(0, 200))

  const stopped = await call('app_control', { name: 'preview', action: 'stop' })
  check('app_control stops the app', !stopped.isError && stopped.json?.app?.status === 'stopped', stopped.text.slice(0, 250))
  const started = await call('app_control', { name: 'preview', action: 'start' })
  check('app_control starts it again', !started.isError && started.json?.app?.status === 'running', started.text.slice(0, 250))

  const composed = await call('app_deploy', { name: 'stack', compose: 'compose.yaml' })
  check(
    'app_deploy brings up a compose project and finds its published port',
    !composed.isError && composed.json?.app?.mode === 'compose' && /:5173$/.test(composed.json?.url ?? ''),
    composed.text.slice(0, 400),
  )

  const badPort = await call('app_deploy', { name: 'badport', project: 'webapp', port: '99999' })
  check('a port outside 1-65535 is refused', badPort.isError && badPort.text.includes('outside'), badPort.text.slice(0, 200))
  const escape = await call('app_deploy', { name: 'escape', project: '../..' })
  check('an app cannot be built from outside the workspace', escape.isError, escape.text.slice(0, 200))
  const nofile = await call('app_deploy', { name: 'nofile', project: 'notes' })
  check('a project without a Dockerfile says so', nofile.isError && nofile.text.includes('Dockerfile'), nofile.text.slice(0, 200))

  const noConfirm = await call('app_remove', { name: 'preview', confirm: false })
  check('app_remove needs confirm', noConfirm.isError, noConfirm.text.slice(0, 160))
  const removed = await call('app_remove', { name: 'preview', confirm: true })
  check('app_remove deletes the app', !removed.isError && removed.json?.removed === true, removed.text.slice(0, 250))
  const gone = await call('app_logs', { name: 'preview' })
  check('a removed app is forgotten', gone.isError && gone.text.includes('Known apps'), gone.text.slice(0, 200))

  const dashApp = await call('app_deploy', { name: 'dashboard-app', image: 'nginx:alpine', port: '8080:80' })
  check(
    'app_deploy runs an existing image with a pinned host port',
    !dashApp.isError && dashApp.json?.app?.status === 'running' && dashApp.json?.app?.image === 'nginx:alpine' && dashApp.json?.url === 'http://127.0.0.1:8080',
    dashApp.text.slice(0, 400),
  )

  await writeFile(join(fakeDocker.dir, 'daemon-down'), '1')
  const offline = await call('app_list')
  check(
    'app_list explains an unreachable daemon and says what to do',
    !offline.isError && offline.json?.engine?.available === false && /Cannot connect/.test(offline.json?.engine?.error ?? '') && Boolean(offline.json?.engine?.hint),
    offline.text.slice(0, 300),
  )
  const offlineDeploy = await call('app_deploy', { name: 'offline', image: 'nginx:alpine' })
  check('app_deploy refuses to start without an engine', offlineDeploy.isError && /not reachable/.test(offlineDeploy.text), offlineDeploy.text.slice(0, 200))
  await rm(join(fakeDocker.dir, 'daemon-down'), { force: true })

  // A CLI that is not on PATH at all: the dashboard must say so, not crash.
  const missingCli = spawn(process.execPath, [serverEntry, '--ui', '--port', '0'], {
    cwd: dirname(serverEntry),
    env: { ...process.env, AGENT_ENV_HOME: home, AGENT_ENV_UI_TOKEN: 'missing-cli-token', AGENT_ENV_DOCKER: 'agent-env-no-such-docker' },
    stdio: ['ignore', 'pipe', 'pipe'],
  })
  const missingOutput = collectOutput(missingCli)
  try {
    const base = (await waitForMatch(missingOutput, /(http:\/\/127\.0\.0\.1:\d+)/))[1]
    const response = await fetch(`${base}/api/apps`, { headers: { authorization: 'Bearer missing-cli-token' } })
    const body = await response.json()
    check(
      'the apps API names a missing Docker CLI instead of failing',
      response.status === 200 && body.engine?.available === false && /not found/.test(body.engine?.error ?? ''),
      JSON.stringify(body.engine ?? body).slice(0, 300),
    )
  } finally {
    await stopChild(missingCli)
  }
}

/**
 * Cloudflare Pages is reached over HTTP, so the tests put a small API in front
 * of the server and read what the request bodies actually contain. That proves
 * the upload shapes (BLAKE3 keys, upload token, manifest) without a Cloudflare
 * account; nothing leaves this machine.
 */
async function setupFakeCloudflareApi() {
  const calls = []
  const projects = new Map()
  const deployments = new Map()
  const domains = new Map()
  const zones = new Map([
    [
      'a1b2c3d4e5f60718293a4b5c6d7e8f90',
      {
        id: 'a1b2c3d4e5f60718293a4b5c6d7e8f90',
        name: 'example.com',
        status: 'active',
        type: 'full',
        paused: false,
        plan: { id: 'free', name: 'Free Website' },
        account: { id: 'acct_smoke', name: 'Smoke Account' },
        name_servers: ['ada.ns.cloudflare.com', 'bob.ns.cloudflare.com'],
        created_on: '2026-01-02T00:00:00Z',
        modified_on: '2026-01-02T00:00:00Z',
      },
    ],
    [
      '0f1e2d3c4b5a69788796a5b4c3d2e1f0',
      {
        id: '0f1e2d3c4b5a69788796a5b4c3d2e1f0',
        name: 'other.test',
        status: 'pending',
        type: 'full',
        paused: false,
        plan: { id: 'free', name: 'Free Website' },
        account: { id: 'acct_smoke', name: 'Smoke Account' },
        name_servers: ['carl.ns.cloudflare.com', 'dora.ns.cloudflare.com'],
        created_on: '2026-02-02T00:00:00Z',
      },
    ],
  ])
  const records = new Map([
    [
      'a1b2c3d4e5f60718293a4b5c6d7e8f90/ffeeddccbbaa99887766554433221100',
      {
        id: 'ffeeddccbbaa99887766554433221100',
        type: 'CNAME',
        name: 'www.example.com',
        content: 'example.com',
        proxied: false,
        proxiable: true,
        ttl: 1,
        comment: null,
        tags: [],
        created_on: '2026-01-02T00:00:00Z',
        modified_on: '2026-01-02T00:00:00Z',
      },
    ],
  ])
  let sequence = 0
  let delayMs = 0
  projects.set('git-site', { name: 'git-site', subdomain: 'git-site.pages.dev', production_branch: 'main', source: { type: 'github' } })

  const reply = (res, status, result) => {
    res.writeHead(status, { 'content-type': 'application/json' })
    res.end(JSON.stringify(result === undefined ? { success: true, result: null, errors: [], messages: [] } : { success: true, result, errors: [], messages: [] }))
  }
  const fail = (res, status, code, message) => {
    res.writeHead(status, { 'content-type': 'application/json' })
    res.end(JSON.stringify({ success: false, result: null, errors: [{ code, message }], messages: [] }))
  }

  const server = createServer(async (req, res) => {
    const chunks = []
    for await (const chunk of req) chunks.push(chunk)
    const raw = Buffer.concat(chunks).toString('utf8')
    const url = new URL(req.url ?? '/', 'http://localhost')
    const path = url.pathname
    calls.push({ method: req.method, path, search: url.search, auth: req.headers.authorization ?? '', contentType: String(req.headers['content-type'] ?? ''), raw })
    if (delayMs > 0) await new Promise((resolve) => setTimeout(resolve, delayMs))

    if (path === '/client/v4/accounts/acct_smoke/pages/projects' && req.method === 'GET') {
      return reply(res, 200, [...projects.values()])
    }
    if (path === '/client/v4/accounts/acct_smoke/pages/projects' && req.method === 'POST') {
      const body = JSON.parse(raw)
      const project = { name: body.name, subdomain: `${body.name}.pages.dev`, production_branch: body.production_branch, created_on: '2026-12-03T00:00:00Z' }
      projects.set(body.name, project)
      return reply(res, 200, project)
    }
    if (path === '/client/v4/pages/assets/check-missing' && req.method === 'POST') {
      if (req.headers.authorization !== 'Bearer fake-upload-jwt') return fail(res, 401, 10000, 'Invalid upload token')
      const body = JSON.parse(raw)
      return reply(res, 200, body.hashes)
    }
    if (path === '/client/v4/pages/assets/upload' && req.method === 'POST') {
      if (req.headers.authorization !== 'Bearer fake-upload-jwt') return fail(res, 401, 10000, 'Invalid upload token')
      if (!String(req.headers['content-type'] ?? '').startsWith('application/json')) return fail(res, 400, 10000, 'Assets must be JSON')
      const body = JSON.parse(raw)
      if (!Array.isArray(body) || body.some((entry) => typeof entry?.key !== 'string' || typeof entry?.value !== 'string' || entry?.base64 !== true)) {
        return fail(res, 400, 10000, 'Asset payload must be [{key, value, metadata, base64: true}]')
      }
      return reply(res, 200)
    }
    if (path === '/client/v4/pages/assets/upsert-hashes' && req.method === 'POST') {
      if (req.headers.authorization !== 'Bearer fake-upload-jwt') return fail(res, 401, 10000, 'Invalid upload token')
      return reply(res, 200)
    }

    const projectPath = /^\/client\/v4\/accounts\/acct_smoke\/pages\/projects\/([^/]+)$/.exec(path)
    if (projectPath) {
      const name = decodeURIComponent(projectPath[1])
      const project = projects.get(name)
      if (req.method === 'GET') {
        if (!project) return fail(res, 404, 8000007, 'Project not found')
        return reply(res, 200, project)
      }
      if (req.method === 'DELETE') {
        if (!project) return fail(res, 404, 8000007, 'Project not found')
        projects.delete(name)
        return reply(res, 200, { id: `proj_${name}` })
      }
    }

    const tokenPath = /^\/client\/v4\/accounts\/acct_smoke\/pages\/projects\/([^/]+)\/upload-token$/.exec(path)
    if (tokenPath && req.method === 'GET') {
      return reply(res, 200, { jwt: 'fake-upload-jwt' })
    }

    const deploymentsPath = /^\/client\/v4\/accounts\/acct_smoke\/pages\/projects\/([^/]+)\/deployments$/.exec(path)
    if (deploymentsPath && req.method === 'GET') {
      const name = decodeURIComponent(deploymentsPath[1])
      if (!projects.has(name)) return fail(res, 404, 8000007, 'Project not found')
      const environment = url.searchParams.get('env')
      const rows = [...deployments.entries()]
        .filter(([key]) => key.startsWith(`${name}/`))
        .map(([, deployment]) => deployment)
        .filter((deployment) => !environment || deployment.environment === environment)
        .sort((a, b) => String(b.created_on).localeCompare(String(a.created_on)))
      return reply(res, 200, rows)
    }
    if (deploymentsPath && req.method === 'POST') {
      const name = decodeURIComponent(deploymentsPath[1])
      if (name === 'broken') return fail(res, 400, 8000000, 'Invalid manifest')
      if (!projects.has(name)) return fail(res, 404, 8000007, 'Project not found')
      sequence += 1
      const manifestText = /name="manifest"\r\n\r\n([\s\S]*?)\r\n--/.exec(raw)?.[1] ?? '{}'
      const manifest = JSON.parse(manifestText)
      const deployment = {
        id: `dep_${sequence}`,
        short_id: `dep${String(sequence).padStart(5, '0')}`,
        url: `https://abcdef${sequence}.${name}.pages.dev`,
        environment: 'production',
        aliases: [`https://${name}.pages.dev`],
        latest_stage: { name: 'deploy', status: 'success' },
        project_name: name,
        production_branch: projects.get(name)?.production_branch ?? 'main',
        created_on: `2026-12-03T00:0${Math.min(sequence, 9)}:00Z`,
        is_skipped: false,
        deployment_trigger: {
          type: 'ad_hoc',
          metadata: { branch: 'main', commit_hash: '', commit_message: multipartField(raw, 'commit_message') ?? '', commit_dirty: false },
        },
      }
      deployments.set(`${name}/${deployment.id}`, deployment)
      projects.set(name, { ...projects.get(name), latest_deployment: deployment })
      return reply(res, 200, deployment)
    }

    const domainsPath = /^\/client\/v4\/accounts\/acct_smoke\/pages\/projects\/([^/]+)\/domains$/.exec(path)
    if (domainsPath) {
      const name = decodeURIComponent(domainsPath[1])
      if (!projects.has(name)) return fail(res, 404, 8000007, 'Project not found')
      if (req.method === 'GET') {
        const rows = [...domains.entries()]
          .filter(([key]) => key.startsWith(`${name}/`))
          .map(([, domain]) => domain)
        return reply(res, 200, rows)
      }
      if (req.method === 'POST') {
        const body = JSON.parse(raw)
        const hostname = String(body.name ?? '').toLowerCase()
        if (!hostname) return fail(res, 400, 8000000, 'A domain name is required')
        if (domains.has(`${name}/${hostname}`)) return fail(res, 409, 8000017, `Domain ${hostname} is already attached to this project`)
        sequence += 1
        const domain = {
          id: `dom_${sequence}`,
          domain_id: `dom_${sequence}`,
          name: hostname,
          status: 'pending',
          created_on: '2026-12-03T00:00:00Z',
          validation_data: {
            status: 'pending',
            method: 'txt',
            txt_name: `_cf-custom-hostname.${hostname}`,
            txt_value: 'verify-me',
          },
          verification_data: { status: 'pending' },
        }
        domains.set(`${name}/${hostname}`, domain)
        return reply(res, 200, domain)
      }
    }

    const domainPath = /^\/client\/v4\/accounts\/acct_smoke\/pages\/projects\/([^/]+)\/domains\/([^/]+)$/.exec(path)
    if (domainPath && req.method === 'DELETE') {
      const name = decodeURIComponent(domainPath[1])
      const hostname = decodeURIComponent(domainPath[2])
      if (!projects.has(name)) return fail(res, 404, 8000007, 'Project not found')
      if (!domains.delete(`${name}/${hostname}`)) return fail(res, 404, 8000017, 'Domain not found on this project')
      return reply(res, 200)
    }

    const rollbackPath = /^\/client\/v4\/accounts\/acct_smoke\/pages\/projects\/([^/]+)\/deployments\/([^/]+)\/rollback$/.exec(path)
    if (rollbackPath && req.method === 'POST') {
      const name = decodeURIComponent(rollbackPath[1])
      const targetId = rollbackPath[2]
      if (!projects.has(name)) return fail(res, 404, 8000007, 'Project not found')
      const target = deployments.get(`${name}/${targetId}`)
      if (!target) return fail(res, 404, 8000009, 'Deployment not found')
      sequence += 1
      const deployment = {
        id: `dep_${sequence}`,
        short_id: `dep${String(sequence).padStart(5, '0')}`,
        url: `https://rolled${sequence}.${name}.pages.dev`,
        environment: 'production',
        aliases: [`https://${name}.pages.dev`],
        latest_stage: { name: 'deploy', status: 'success' },
        project_name: name,
        created_on: `2026-12-03T00:1${Math.min(sequence, 9)}:00Z`,
        is_skipped: false,
        deployment_trigger: { type: 'ad_hoc', metadata: { branch: 'main', commit_hash: '', commit_message: `Rollback to ${targetId}`, commit_dirty: false } },
      }
      deployments.set(`${name}/${deployment.id}`, deployment)
      projects.set(name, { ...projects.get(name), latest_deployment: deployment })
      return reply(res, 200, deployment)
    }

    const deploymentPath = /^\/client\/v4\/accounts\/acct_smoke\/pages\/projects\/([^/]+)\/deployments\/([^/]+)$/.exec(path)
    if (deploymentPath && req.method === 'GET') {
      const deployment = deployments.get(`${decodeURIComponent(deploymentPath[1])}/${deploymentPath[2]}`)
      if (!deployment) return fail(res, 404, 8000009, 'Deployment not found')
      return reply(res, 200, deployment)
    }

    if (path === '/client/v4/zones' && req.method === 'GET') {
      const name = url.searchParams.get('name')
      const rows = [...zones.values()].filter((zone) => !name || zone.name === name)
      return reply(res, 200, rows)
    }

    const zoneDetail = /^\/client\/v4\/zones\/([0-9a-z]+)$/.exec(path)
    if (zoneDetail && req.method === 'GET') {
      const zone = zones.get(zoneDetail[1])
      if (!zone) return fail(res, 404, 1049, 'Zone not found')
      return reply(res, 200, zone)
    }

    const zoneRecords = /^\/client\/v4\/zones\/([0-9a-z]+)\/dns_records$/.exec(path)
    if (zoneRecords) {
      const zone = zones.get(zoneRecords[1])
      if (!zone) return fail(res, 404, 1049, 'Zone not found')
      if (req.method === 'GET') {
        const name = url.searchParams.get('name')
        const type = url.searchParams.get('type')
        const rows = [...records.entries()]
          .filter(([key]) => key.startsWith(`${zone.id}/`))
          .map(([, record]) => record)
          .filter((record) => (!name || record.name === name) && (!type || record.type === type))
        return reply(res, 200, rows)
      }
      if (req.method === 'POST') {
        const body = JSON.parse(raw)
        sequence += 1
        const record = {
          id: `rec_${sequence}`,
          type: body.type,
          name: body.name,
          content: body.content,
          proxied: body.proxied === true,
          proxiable: true,
          ttl: body.ttl ?? 1,
          priority: body.priority,
          comment: body.comment ?? null,
          tags: [],
          created_on: '2026-12-03T00:00:00Z',
          modified_on: '2026-12-03T00:00:00Z',
        }
        records.set(`${zone.id}/${record.id}`, record)
        return reply(res, 200, record)
      }
    }

    const zoneRecord = /^\/client\/v4\/zones\/([0-9a-z]+)\/dns_records\/([^/]+)$/.exec(path)
    if (zoneRecord) {
      const zone = zones.get(zoneRecord[1])
      if (!zone) return fail(res, 404, 1049, 'Zone not found')
      const recordId = decodeURIComponent(zoneRecord[2])
      const key = `${zone.id}/${recordId}`
      if (req.method === 'GET') {
        const record = records.get(key)
        if (!record) return fail(res, 404, 81044, 'Record not found')
        return reply(res, 200, record)
      }
      if (req.method === 'PATCH') {
        const record = records.get(key)
        if (!record) return fail(res, 404, 81044, 'Record not found')
        const body = JSON.parse(raw)
        const updated = { ...record, ...body, modified_on: '2026-12-03T00:10:00Z' }
        records.set(key, updated)
        return reply(res, 200, updated)
      }
      if (req.method === 'DELETE') {
        if (!records.delete(key)) return fail(res, 404, 81044, 'Record not found')
        return reply(res, 200, { id: recordId })
      }
    }

    return fail(res, 404, 7000, `No route for ${req.method} ${path}`)
  })
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve))
  const base = `http://127.0.0.1:${server.address().port}`
  return { base, calls, close: () => new Promise((resolve) => server.close(resolve)), setDelay: (ms) => { delayMs = ms } }
}

/** One form-data field of a raw multipart body, as a string; file parts carry their own headers. */
function multipartField(raw, name) {
  const match = new RegExp(`name="${name}"[^\\r\\n]*\\r\\n(?:[^\\r\\n]+\\r\\n)*\\r\\n([\\s\\S]*?)\\r\\n--`).exec(raw)
  return match ? match[1] : null
}

/**
 * What a Cloudflare Pages deploy must get right: the asset key, the three
 * request kinds, the manifest, the files it refuses, and a token that never
 * appears in an answer.
 */
async function pagesChecks() {
  const fake = await setupFakeCloudflareApi()
  const token = 'cf-smoke-token-0123456789abcdef'
  const site = join(workspace, 'site')
  await mkdir(join(site, 'assets'), { recursive: true })
  await writeFile(join(site, 'index.html'), '<h1>Hello Pages</h1>\n')
  await writeFile(join(site, 'assets', 'app.js'), 'console.log("pages")\n')
  await writeFile(join(site, 'copy-a.txt'), 'identical content\n')
  await writeFile(join(site, 'copy-b.txt'), 'identical content\n')
  await writeFile(join(site, '_redirects'), '/old /new 301\n')
  await writeFile(join(site, '_headers'), '/*\n  X-Frame-Options: DENY\n')
  await writeFile(join(site, '_routes.json'), '{"version":1,"include":["/*"]}\n')
  await mkdir(join(site, 'node_modules'), { recursive: true })
  await writeFile(join(site, 'node_modules', 'skip.js'), 'ignored\n')
  await writeFile(join(site, '.DS_Store'), 'junk\n')
  await mkdir(join(workspace, 'empty-site'), { recursive: true })
  await mkdir(join(workspace, 'function-site'), { recursive: true })
  await writeFile(join(workspace, 'function-site', 'index.html'), 'hi\n')
  await writeFile(join(workspace, 'function-site', '_worker.js'), 'export default { fetch() {} }\n')

  const env = {
    AGENT_ENV_CLOUDFLARE_API: `${fake.base}/client/v4`,
    AGENT_ENV_CLOUDFLARE_ACCOUNT_ID: 'acct_smoke',
    AGENT_ENV_CLOUDFLARE_TOKEN: token,
  }

  try {
    const { assetHash, blake3Hex } = await import(new URL('../dist/pages/cloudflare.js', import.meta.url).href)
    check(
      'the Pages asset key is BLAKE3 of base64 + extension, 32 hex characters',
      blake3Hex('') === 'af1349b9f5f9a1a6a0404dea36dcc9499bcb25c9adc112b7cc9a93cae41f3262' &&
        assetHash(Buffer.from('x'), 'index.html') === blake3Hex(`${Buffer.from('x').toString('base64')}html`).slice(0, 32),
      blake3Hex(''),
    )

    const noCredentials = await callWithEnv(
      { AGENT_ENV_CLOUDFLARE_API: `${fake.base}/client/v4`, AGENT_ENV_CLOUDFLARE_TOKEN: '', AGENT_ENV_CLOUDFLARE_ACCOUNT_ID: '' },
      'pages_deploy',
      { directory: 'site' },
    )
    check(
      'pages_deploy names the missing Cloudflare token and how to set it',
      noCredentials.isError && noCredentials.text.includes('AGENT_ENV_CLOUDFLARE_TOKEN') && noCredentials.text.includes('secret_set'),
      noCredentials.text.slice(0, 240),
    )

    const alt = await openAlt(env)
    try {
      const deployed = await alt.call('pages_deploy', { directory: 'site', project: 'Smoke Site', commit_message: 'smoke deploy' })
      check(
        'pages_deploy uploads a folder and returns the pages.dev URL',
        !deployed.isError &&
          deployed.json?.project === 'smoke-site' &&
          deployed.json?.url === 'https://smoke-site.pages.dev' &&
          deployed.json?.deploymentUrl === 'https://abcdef1.smoke-site.pages.dev' &&
          deployed.json?.projectCreated === true &&
          deployed.json?.environment === 'production' &&
          deployed.json?.alias === 'https://smoke-site.pages.dev' &&
          deployed.json?.files === 4 &&
          deployed.json?.uploaded === 3 &&
          deployed.json?.cached === 0 &&
          deployed.json?.stage === 'deploy' &&
          deployed.json?.stageStatus === 'success' &&
          deployed.json?.warning === null,
        deployed.text.slice(0, 400),
      )
      check(
        'a Pages deploy never echoes the API token',
        !deployed.text.includes(token) && !serverLog.join('').includes(token),
        deployed.text.slice(0, 200),
      )
      check(
        'build leftovers and skipped files are reported, not uploaded',
        (deployed.json?.skipped ?? []).includes('node_modules/') &&
          (deployed.json?.skipped ?? []).includes('.DS_Store') &&
          (deployed.json?.skipped ?? []).some((entry) => String(entry).startsWith('_routes.json')) &&
          !(deployed.json?.skipped ?? []).includes('index.html'),
        JSON.stringify(deployed.json?.skipped),
      )

      const created = fake.calls.find((call) => call.method === 'POST' && call.path.endsWith('/pages/projects'))
      check(
        'a missing project is created on the branch that was asked for',
        Boolean(created) && JSON.parse(created.raw).name === 'smoke-site' && JSON.parse(created.raw).production_branch === 'main',
        created?.raw?.slice(0, 200),
      )

      const tokenCall = fake.calls.find((call) => call.method === 'GET' && call.path.endsWith('/upload-token'))
      const uploads = fake.calls.filter((call) => call.path === '/client/v4/pages/assets/upload')
      const hashes = fake.calls.find((call) => call.path === '/client/v4/pages/assets/upsert-hashes')
      const missingCall = fake.calls.find((call) => call.path === '/client/v4/pages/assets/check-missing')
      check(
        'assets go up with the short-lived upload token, as JSON, after a cache check',
        Boolean(tokenCall) &&
          tokenCall.auth === `Bearer ${token}` &&
          uploads.length === 1 &&
          uploads.every((call) => call.auth === 'Bearer fake-upload-jwt') &&
          uploads.every((call) => call.contentType.startsWith('application/json')) &&
          fake.calls.indexOf(missingCall) < fake.calls.indexOf(uploads[0] ?? missingCall) &&
          JSON.parse(missingCall?.raw ?? '{}').hashes?.length === 3,
        `${uploads.length} upload(s), auth ${uploads[0]?.auth ?? 'none'}, cache check ${missingCall ? 'yes' : 'no'}`,
      )
      const uploadedAssets = JSON.parse(uploads[0]?.raw ?? '[]')
      check(
        'the asset batch carries base64 bytes and a content type per key, and identical files go up once',
        uploadedAssets.length === 3 &&
          uploadedAssets.every((asset) => asset.base64 === true && typeof asset.metadata?.contentType === 'string') &&
          uploadedAssets.find((asset) => asset.key === assetHash(Buffer.from('<h1>Hello Pages</h1>\n'), 'index.html'))?.value ===
            Buffer.from('<h1>Hello Pages</h1>\n').toString('base64') &&
          uploadedAssets.find((asset) => asset.key === assetHash(Buffer.from('<h1>Hello Pages</h1>\n'), 'index.html'))?.metadata?.contentType === 'text/html' &&
          !uploadedAssets.some((asset) => asset.key === assetHash(Buffer.from('/old /new 301\n'), '_redirects')) &&
          JSON.parse(hashes?.raw ?? '{}').hashes?.length === 4,
        uploads[0]?.raw?.slice(0, 400),
      )

      const deploymentCall = fake.calls.find((call) => call.method === 'POST' && call.path.endsWith('/deployments'))
      const manifest = JSON.parse(multipartField(deploymentCall?.raw ?? '', 'manifest') ?? '{}')
      check(
        'the deployment manifest maps absolute paths to their asset keys',
        manifest['/index.html'] === assetHash(Buffer.from('<h1>Hello Pages</h1>\n'), 'index.html') &&
          Boolean(manifest['/assets/app.js']) &&
          Boolean(manifest['/copy-a.txt']) &&
          Boolean(manifest['/copy-b.txt']) &&
          !('/_redirects' in manifest) &&
          !('/node_modules/skip.js' in manifest),
        JSON.stringify(manifest).slice(0, 300),
      )
      check(
        'the deployment carries the branch, _headers and _redirects, and drops _routes.json without a worker',
        multipartField(deploymentCall?.raw ?? '', 'branch') === 'main' &&
          multipartField(deploymentCall?.raw ?? '', 'commit_message') === 'smoke deploy' &&
          (multipartField(deploymentCall?.raw ?? '', '_redirects') ?? '').includes('/old /new 301') &&
          (multipartField(deploymentCall?.raw ?? '', '_headers') ?? '').includes('X-Frame-Options') &&
          multipartField(deploymentCall?.raw ?? '', '_routes.json') === null &&
          !deploymentCall?.raw.includes('_worker'),
        (deploymentCall?.raw ?? '').slice(0, 400),
      )

      const listed = await alt.call('pages_list')
      const listCall = fake.calls.find((call) => call.method === 'GET' && call.path.endsWith('/pages/projects'))
      check(
        'the project list asks for the page size Cloudflare allows',
        listCall?.search === '?page=1&per_page=10',
        listCall?.search,
      )
      check(
        'pages_list reads the account and marks the folder this home deployed',
        !listed.isError &&
          listed.json?.count === 2 &&
          listed.json?.projects?.find((project) => project.project === 'smoke-site')?.url === 'https://smoke-site.pages.dev' &&
          listed.json?.projects?.find((project) => project.project === 'smoke-site')?.latestDeployment?.id === 'dep_1' &&
          listed.json?.projects?.find((project) => project.project === 'smoke-site')?.latestDeployment?.stage === 'deploy' &&
          listed.json?.projects?.find((project) => project.project === 'smoke-site')?.latestDeployment?.status === 'success' &&
          listed.json?.projects?.find((project) => project.project === 'smoke-site')?.deployedFrom?.directory === site,
        listed.text.slice(0, 300),
      )

      const again = await alt.call('pages_deploy', { directory: 'site', project: 'smoke-site' })
      const creates = fake.calls.filter((call) => call.method === 'POST' && call.path.endsWith('/pages/projects')).length
      check(
        'a second deploy reuses the project instead of creating it again',
        !again.isError && again.json?.projectCreated === false && again.json?.deploymentId === 'dep_2' && creates === 1,
        again.text.slice(0, 240),
      )

      const outside = await alt.call('pages_deploy', { directory: '../outside' })
      check('a folder outside the workspace is refused', outside.isError && /escapes/.test(outside.text), outside.text.slice(0, 180))

      const empty = await alt.call('pages_deploy', { directory: 'empty-site' })
      check('an empty folder is refused with what to do', empty.isError && /no files to upload/.test(empty.text), empty.text.slice(0, 220))

      const worker = await alt.call('pages_deploy', { directory: 'function-site' })
      check('a Pages Function is refused instead of silently dropped', worker.isError && /Pages Function/.test(worker.text), worker.text.slice(0, 220))

      const gitProject = await alt.call('pages_deploy', { directory: 'site', project: 'git-site' })
      check(
        'a Git-connected project is refused with the reason Cloudflare gives',
        gitProject.isError && /Git repository/.test(gitProject.text),
        gitProject.text.slice(0, 240),
      )

      const broken = await alt.call('pages_deploy', { directory: 'site', project: 'broken' })
      check(
        'a Cloudflare error carries its status, code and message',
        broken.isError && broken.text.includes('400') && broken.text.includes('8000000') && broken.text.includes('Invalid manifest'),
        broken.text.slice(0, 240),
      )

      const tooMany = await callWithEnv({ ...env, AGENT_ENV_PAGES_MAX_FILES: '2' }, 'pages_deploy', { directory: 'site', project: 'smoke-site' })
      check(
        'the file ceiling names AGENT_ENV_PAGES_MAX_FILES',
        tooMany.isError && tooMany.text.includes('AGENT_ENV_PAGES_MAX_FILES'),
        tooMany.text.slice(0, 220),
      )

      const history = await alt.call('pages_deployments', { project: 'smoke-site' })
      const historyCall = fake.calls.find((call) => call.method === 'GET' && call.path.endsWith('/deployments'))
      check(
        'pages_deployments reads the newest deployments with their commit labels',
        !history.isError &&
          history.json?.project === 'smoke-site' &&
          history.json?.count === 2 &&
          history.json?.deployments?.[0]?.id === 'dep_2' &&
          history.json?.deployments?.[0]?.shortId === 'dep00002' &&
          history.json?.deployments?.[1]?.commitMessage === 'smoke deploy' &&
          history.json?.deployments?.every((entry) => entry.environment === 'production' && entry.status === 'success' && entry.isSkipped === false) &&
          historyCall?.search === '?page=1&per_page=10',
        history.text.slice(0, 400),
      )

      const unconfirmedRollback = await alt.call('pages_rollback', { project: 'smoke-site', confirm: false })
      check(
        'pages_rollback needs confirm: true before it touches production',
        unconfirmedRollback.isError && /confirm/.test(unconfirmedRollback.text) && !fake.calls.some((call) => call.path.endsWith('/rollback')),
        unconfirmedRollback.text.slice(0, 200),
      )

      const rolled = await alt.call('pages_rollback', { project: 'smoke-site', confirm: true })
      const rollbackCall = fake.calls.find((call) => call.method === 'POST' && call.path.endsWith('/rollback'))
      check(
        'pages_rollback restores the previous successful deployment',
        !rolled.isError &&
          rolled.json?.rolledBackTo === 'dep_1' &&
          rolled.json?.deploymentId === 'dep_3' &&
          rolled.json?.url === 'https://smoke-site.pages.dev' &&
          rolled.json?.stage === 'deploy' &&
          rolled.json?.stageStatus === 'success' &&
          rolled.json?.warning === null &&
          rollbackCall?.path === '/client/v4/accounts/acct_smoke/pages/projects/smoke-site/deployments/dep_1/rollback',
        rolled.text.slice(0, 300),
      )
      check('a rollback never echoes the API token', !rolled.text.includes(token), rolled.text.slice(0, 200))

      const explicitRollback = await alt.call('pages_rollback', { project: 'smoke-site', deployment_id: 'dep_2', confirm: true })
      check(
        'pages_rollback restores an explicit deployment id',
        !explicitRollback.isError && explicitRollback.json?.rolledBackTo === 'dep_2' && explicitRollback.json?.deploymentId === 'dep_4',
        explicitRollback.text.slice(0, 240),
      )

      const unknownDeployment = await alt.call('pages_rollback', { project: 'smoke-site', deployment_id: 'dep_missing', confirm: true })
      check(
        'an unknown deployment id carries Cloudflare’s 404 and code',
        unknownDeployment.isError && unknownDeployment.text.includes('404') && unknownDeployment.text.includes('8000009'),
        unknownDeployment.text.slice(0, 240),
      )

      const nothingToRollBack = await alt.call('pages_rollback', { project: 'git-site', confirm: true })
      check(
        'a project with no earlier deployment is refused instead of guessing',
        nothingToRollBack.isError && /No earlier successful production deployment/.test(nothingToRollBack.text),
        nothingToRollBack.text.slice(0, 260),
      )

      const noDomains = await alt.call('pages_domains', { project: 'smoke-site' })
      check(
        'pages_domains starts empty for a fresh project',
        !noDomains.isError && noDomains.json?.count === 0 && Array.isArray(noDomains.json?.domains),
        noDomains.text.slice(0, 200),
      )

      const attached = await alt.call('pages_domain_add', { project: 'smoke-site', domain: 'https://WWW.Example.com/' })
      check(
        'pages_domain_add normalizes the hostname, attaches it and names the CNAME to create',
        !attached.isError &&
          attached.json?.added === true &&
          attached.json?.domain?.name === 'www.example.com' &&
          attached.json?.domain?.status === 'pending' &&
          attached.json?.dnsSetup?.type === 'CNAME' &&
          attached.json?.dnsSetup?.name === 'www.example.com' &&
          attached.json?.dnsSetup?.target === 'smoke-site.pages.dev' &&
          /CNAME www\.example\.com/.test(String(attached.json?.warning ?? '')),
        attached.text.slice(0, 400),
      )
      check('a domain add never echoes the API token', !attached.text.includes(token), attached.text.slice(0, 200))

      const badDomain = await alt.call('pages_domain_add', { project: 'smoke-site', domain: 'not a host' })
      const domainPosts = () => fake.calls.filter((call) => call.method === 'POST' && /\/domains$/.test(call.path)).length
      check(
        'an invalid hostname is refused before any request',
        badDomain.isError && /not a hostname/.test(badDomain.text) && domainPosts() === 1,
        badDomain.text.slice(0, 240),
      )

      const listedDomains = await alt.call('pages_domains', { project: 'smoke-site' })
      check(
        'pages_domains reports the attached domain with its validation record',
        !listedDomains.isError &&
          listedDomains.json?.count === 1 &&
          listedDomains.json?.domains?.[0]?.name === 'www.example.com' &&
          listedDomains.json?.domains?.[0]?.validation?.method === 'txt' &&
          listedDomains.json?.domains?.[0]?.validation?.txtName === '_cf-custom-hostname.www.example.com' &&
          listedDomains.json?.domains?.[0]?.zoneTag === null,
        listedDomains.text.slice(0, 300),
      )

      const unconfirmedDetach = await alt.call('pages_domain_remove', { project: 'smoke-site', domain: 'www.example.com', confirm: false })
      check(
        'pages_domain_remove needs confirm: true before any request',
        unconfirmedDetach.isError &&
          /confirm/.test(unconfirmedDetach.text) &&
          !fake.calls.some((call) => call.method === 'DELETE' && call.path.includes('/domains/')),
        unconfirmedDetach.text.slice(0, 200),
      )

      const detached = await alt.call('pages_domain_remove', { project: 'smoke-site', domain: 'www.example.com', confirm: true })
      check(
        'pages_domain_remove detaches the domain without touching the project',
        !detached.isError && detached.json?.removed === true && detached.json?.alreadyGone === false && detached.json?.domain === 'www.example.com',
        detached.text.slice(0, 200),
      )
      const detachedAgain = await alt.call('pages_domain_remove', { project: 'smoke-site', domain: 'www.example.com', confirm: true })
      check(
        'removing an already-gone domain succeeds with alreadyGone',
        !detachedAgain.isError && detachedAgain.json?.alreadyGone === true,
        detachedAgain.text.slice(0, 200),
      )
      const afterDetach = await alt.call('pages_domains', { project: 'smoke-site' })
      check('a detached domain is gone from the project', !afterDetach.isError && afterDetach.json?.count === 0, afterDetach.text.slice(0, 200))

      const unconfirmed = await alt.call('pages_remove', { project: 'smoke-site', confirm: false })
      check('pages_remove needs confirm: true', unconfirmed.isError && /confirm/.test(unconfirmed.text), unconfirmed.text.slice(0, 160))

      const removed = await alt.call('pages_remove', { project: 'smoke-site', confirm: true })
      check(
        'pages_remove deletes the project and clears the local record',
        !removed.isError && removed.json?.removed === true && removed.json?.alreadyGone === false,
        removed.text.slice(0, 200),
      )
      const afterRemove = await alt.call('pages_list')
      check(
        'a removed project is gone from both the account and the registry',
        !afterRemove.isError &&
          !(afterRemove.json?.projects ?? []).some((project) => project.project === 'smoke-site') &&
          (afterRemove.json?.projects ?? []).every((project) => project.deployedFrom === null),
        afterRemove.text.slice(0, 240),
      )

      // A host cancels a deploy mid-upload: the call must end quickly, say what
      // may remain remotely, and stop asking Cloudflare for more.
      fake.setDelay(600)
      const abortDeploy = new AbortController()
      const deployStarted = Date.now()
      const pendingDeploy = alt.client
        .callTool({ name: 'pages_deploy', arguments: { directory: 'site', project: 'cancel-site', wait_ms: 0 } }, { signal: abortDeploy.signal })
        .then((result) => ({ result }))
        .catch((error) => ({ error }))
      setTimeout(() => abortDeploy.abort(), 900)
      const settledDeploy = await pendingDeploy
      const deployElapsed = Date.now() - deployStarted
      const deployText = (settledDeploy.result?.content ?? [])
        .filter((block) => block.type === 'text')
        .map((block) => block.text)
        .join('\n')
      let deployJson = null
      try {
        deployJson = JSON.parse(deployText)
      } catch {
        deployJson = null
      }
      fake.setDelay(0)
      const callsAtCancel = fake.calls.length
      await new Promise((resolve) => setTimeout(resolve, 1_500))
      // The SDK aborts the caller locally, so the server-side result is read
      // from the trace it wrote: the error text carries the hint.
      const cancelTrace = await alt.call('trace_query', { tool: 'pages_deploy', limit: 5 })
      const cancelledEvent = (cancelTrace.json?.events ?? []).find((event) => event.tool === 'pages_deploy' && /cancelled/i.test(String(event.error ?? '')))
      check(
        'a cancelled pages_deploy returns quickly, records what may remain, and stops calling Cloudflare',
        (('error' in settledDeploy || deployJson?.cancelled === true) && deployElapsed < 10_000 && fake.calls.length === callsAtCancel) &&
          /pages_deployments/i.test(String(cancelledEvent?.error ?? '')),
        `elapsed=${deployElapsed} calls=${fake.calls.length - callsAtCancel} trace=${String(cancelledEvent?.error ?? '').slice(0, 160)} ${deployText.slice(0, 140)}`,
      )
    } finally {
      await alt.close()
    }

    // The same deploy with the token and account id in the encrypted store:
    // the environment is empty, so this proves the secret path and that the
    // value stays out of the answer.
    await call('secret_set', { name: 'cloudflare-api-token', value: token, description: 'Cloudflare Pages token' })
    await call('secret_set', { name: 'cloudflare-account-id', value: 'acct_smoke', description: 'Cloudflare account' })
    const secretEnv = { AGENT_ENV_CLOUDFLARE_API: `${fake.base}/client/v4`, AGENT_ENV_CLOUDFLARE_TOKEN: '', AGENT_ENV_CLOUDFLARE_ACCOUNT_ID: '' }
    const secretDeploy = await callWithEnv(secretEnv, 'pages_deploy', { directory: 'site', project: 'secret-site' })
    check(
      'pages_deploy reads the token and account id from the encrypted store',
      !secretDeploy.isError && secretDeploy.json?.url === 'https://secret-site.pages.dev' && !secretDeploy.text.includes(token),
      secretDeploy.text.slice(0, 260),
    )
    await call('secret_remove', { name: 'cloudflare-api-token' })
    await call('secret_remove', { name: 'cloudflare-account-id' })

    // The dashboard's Pages tab goes through the same client over HTTP: a
    // console deploy, the list with its source folder, and a delete.
    const uiToken = 'pages-ui-token'
    const ui = spawn(process.execPath, [serverEntry, '--ui', '--port', '0'], {
      cwd: dirname(serverEntry),
      env: {
        ...process.env,
        AGENT_ENV_HOME: home,
        AGENT_ENV_WORKSPACE_DIR: workspace,
        AGENT_ENV_UI_TOKEN: uiToken,
        AGENT_ENV_CLOUDFLARE_API: `${fake.base}/client/v4`,
        AGENT_ENV_CLOUDFLARE_ACCOUNT_ID: 'acct_smoke',
        AGENT_ENV_CLOUDFLARE_TOKEN: token,
      },
      stdio: ['ignore', 'pipe', 'pipe'],
    })
    const uiOut = collectOutput(ui)
    try {
      const base = (await waitForMatch(uiOut, /(http:\/\/127\.0\.0\.1:\d+)/))[1]
      const headers = { authorization: `Bearer ${uiToken}`, 'content-type': 'application/json' }

      const unauthenticated = await fetch(`${base}/api/pages`)
      check('the dashboard Pages API refuses a request without a token', unauthenticated.status === 401, String(unauthenticated.status))

      const dashboard = await (await fetch(base)).text()
      check(
        'the dashboard ships a Pages tab with the deploy form',
        dashboard.includes('data-view="pages"') && dashboard.includes('Publish a built folder') && dashboard.includes('pages-deploy'),
        'the tab or its form is missing',
      )

      const consoleDeploy = await fetch(`${base}/api/pages/deploy`, {
        method: 'POST',
        headers,
        body: JSON.stringify({ directory: 'site', project: 'ui-site', commit_message: 'from the console' }),
      })
      const consoleBody = await consoleDeploy.json()
      const consoleText = JSON.stringify(consoleBody)
      check(
        'a deploy from the dashboard uses the same client and returns the URL',
        consoleDeploy.status === 200 && consoleBody.url === 'https://ui-site.pages.dev' && consoleBody.stageStatus === 'success',
        consoleText.slice(0, 300),
      )
      check('a dashboard deploy never returns the API token', !consoleText.includes(token), consoleText.slice(0, 200))

      const secondConsoleDeploy = await fetch(`${base}/api/pages/deploy`, {
        method: 'POST',
        headers,
        body: JSON.stringify({ directory: 'site', project: 'ui-site', commit_message: 'console rollback target' }),
      })
      check('a second console deploy lands in the same project', secondConsoleDeploy.status === 200, String(secondConsoleDeploy.status))

      const consoleHistory = await (await fetch(`${base}/api/pages/ui-site/deployments`, { headers })).json()
      check(
        'the dashboard reads a project\'s deployment history',
        consoleHistory.count === 2 && Array.isArray(consoleHistory.deployments) && consoleHistory.deployments[0].id !== consoleHistory.deployments[1].id,
        JSON.stringify(consoleHistory).slice(0, 300),
      )
      const olderDeployment = consoleHistory.deployments[1].id

      const consoleRollbackRefused = await fetch(`${base}/api/pages/ui-site/rollback`, { method: 'POST', headers, body: JSON.stringify({ deployment_id: olderDeployment }) })
      check('the dashboard refuses a rollback without confirm: true', consoleRollbackRefused.status === 400, String(consoleRollbackRefused.status))

      const consoleRollback = await fetch(`${base}/api/pages/ui-site/rollback`, {
        method: 'POST',
        headers,
        body: JSON.stringify({ deployment_id: olderDeployment, confirm: true }),
      })
      const consoleRollbackBody = await consoleRollback.json()
      const consoleRollbackText = JSON.stringify(consoleRollbackBody)
      check(
        'the dashboard rolls production back to a chosen deployment',
        consoleRollback.status === 200 && consoleRollbackBody.rolledBackTo === olderDeployment && consoleRollbackBody.stageStatus === 'success',
        consoleRollbackText.slice(0, 300),
      )
      check('a dashboard rollback never returns the API token', !consoleRollbackText.includes(token), consoleRollbackText.slice(0, 200))

      const consoleDomains = await (await fetch(`${base}/api/pages/ui-site/domains`, { headers })).json()
      check('the dashboard reads a project\'s custom domains', consoleDomains.count === 0 && Array.isArray(consoleDomains.domains), JSON.stringify(consoleDomains).slice(0, 200))

      const consoleDomainAdd = await fetch(`${base}/api/pages/ui-site/domains`, {
        method: 'POST',
        headers,
        body: JSON.stringify({ domain: 'www.ui-example.com' }),
      })
      const consoleDomainBody = await consoleDomainAdd.json()
      const consoleDomainText = JSON.stringify(consoleDomainBody)
      check(
        'the dashboard attaches a custom domain through the same client',
        consoleDomainAdd.status === 200 && consoleDomainBody.domain?.name === 'www.ui-example.com' && consoleDomainBody.dnsSetup?.target === 'ui-site.pages.dev',
        consoleDomainText.slice(0, 300),
      )
      check('a dashboard domain add never returns the API token', !consoleDomainText.includes(token), consoleDomainText.slice(0, 200))

      const refusedDetach = await fetch(`${base}/api/pages/ui-site/domains/www.ui-example.com`, { method: 'DELETE', headers })
      check('the dashboard refuses a detach without ?confirm=true', refusedDetach.status === 400, String(refusedDetach.status))

      const consoleDetach = await fetch(`${base}/api/pages/ui-site/domains/www.ui-example.com?confirm=true`, { method: 'DELETE', headers })
      const consoleDetachBody = await consoleDetach.json()
      check(
        'the dashboard detaches a custom domain',
        consoleDetach.status === 200 && consoleDetachBody.removed === true && consoleDetachBody.domain === 'www.ui-example.com',
        JSON.stringify(consoleDetachBody).slice(0, 200),
      )
      const afterConsoleDetach = await (await fetch(`${base}/api/pages/ui-site/domains`, { headers })).json()
      check('the detached domain is gone from the dashboard list', afterConsoleDetach.count === 0, JSON.stringify(afterConsoleDetach).slice(0, 200))

      const consoleList = await (await fetch(`${base}/api/pages`, { headers })).json()
      const consoleListText = JSON.stringify(consoleList)
      check(
        'the dashboard lists the project with the folder it came from',
        consoleList.projects.some((project) => project.project === 'ui-site' && project.deployedFrom && project.deployedFrom.directory === site),
        consoleListText.slice(0, 300),
      )
      check('the dashboard list never returns the API token', !consoleListText.includes(token), consoleListText.slice(0, 200))

      const dashboardTrace = await (await fetch(`${base}/api/traces?limit=200`, { headers })).text()
      check('the API token is absent from the dashboard trace log', !dashboardTrace.includes(token), dashboardTrace.slice(0, 200))

      const missingDirectory = await fetch(`${base}/api/pages/deploy`, { method: 'POST', headers, body: JSON.stringify({ project: 'no-directory' }) })
      const missingBody = await missingDirectory.json()
      check(
        'the dashboard refuses a deploy without a directory and names the field',
        missingDirectory.status === 400 && String(missingBody.error ?? '').includes('directory'),
        String(missingDirectory.status),
      )

      const consoleDelete = await fetch(`${base}/api/pages/ui-site`, { method: 'DELETE', headers })
      check('the dashboard deletes a Pages project', consoleDelete.status === 200 && (await consoleDelete.json()).removed === true, String(consoleDelete.status))
      const afterConsoleDelete = await (await fetch(`${base}/api/pages`, { headers })).json()
      check('the deleted project is gone from the dashboard list', !afterConsoleDelete.projects.some((project) => project.project === 'ui-site'), JSON.stringify(afterConsoleDelete).slice(0, 200))
    } finally {
      await stopChild(ui)
    }
  } finally {
    await fake.close()
  }
}

/**
 * Cloudflare DNS: the zone lookup, the record shapes, the guards that run
 * before a request, and the console routes over the same client. The fake API
 * above records every call, so a refusal can be proved to have sent nothing.
 */
async function dnsChecks() {
  const fake = await setupFakeCloudflareApi()
  const token = 'cf-dns-token-0123456789abcdef'
  const zoneId = 'a1b2c3d4e5f60718293a4b5c6d7e8f90'
  const env = {
    AGENT_ENV_CLOUDFLARE_API: `${fake.base}/client/v4`,
    AGENT_ENV_CLOUDFLARE_ACCOUNT_ID: 'acct_smoke',
    AGENT_ENV_CLOUDFLARE_TOKEN: token,
  }
  const recordPosts = () => fake.calls.filter((entry) => entry.method === 'POST' && entry.path.endsWith('/dns_records')).length
  const recordDeletes = () => fake.calls.filter((entry) => entry.method === 'DELETE' && entry.path.includes('/dns_records/')).length

  try {
    const missing = await callWithEnv({ ...env, AGENT_ENV_CLOUDFLARE_TOKEN: '' }, 'dns_zones', {})
    check(
      'dns_zones names the missing token and the DNS permissions it needs',
      missing.isError && missing.text.includes('AGENT_ENV_CLOUDFLARE_TOKEN') && /Zone: Read/.test(missing.text) && /DNS: Edit/.test(missing.text),
      missing.text.slice(0, 260),
    )

    const alt = await openAlt(env)
    try {
      const zones = await alt.call('dns_zones', {})
      const zonesCall = fake.calls.find((entry) => entry.method === 'GET' && entry.path === '/client/v4/zones')
      check(
        'dns_zones lists the account zones with their ids, state and nameservers',
        !zones.isError &&
          zones.json?.count === 2 &&
          zones.json?.zones?.[0]?.id === zoneId &&
          zones.json?.zones?.[0]?.name === 'example.com' &&
          zones.json?.zones?.[0]?.status === 'active' &&
          zones.json?.zones?.[0]?.plan === 'Free Website' &&
          zones.json?.zones?.[0]?.nameServers?.length === 2 &&
          zonesCall?.search.includes('account.id=acct_smoke'),
        zones.text.slice(0, 400),
      )
      check('a zone list never echoes the API token', !zones.text.includes(token), zones.text.slice(0, 200))

      const listed = await alt.call('dns_records', { zone: 'https://Example.com/' })
      check(
        'dns_records resolves a zone name and returns its records',
        !listed.isError &&
          listed.json?.zone?.name === 'example.com' &&
          listed.json?.count === 1 &&
          listed.json?.records?.[0]?.id === 'ffeeddccbbaa99887766554433221100' &&
          listed.json?.records?.[0]?.type === 'CNAME' &&
          listed.json?.records?.[0]?.name === 'www.example.com' &&
          listed.json?.records?.[0]?.ttl === 1 &&
          listed.json?.truncated === false,
        listed.text.slice(0, 400),
      )
      check('a record list never echoes the API token', !listed.text.includes(token), listed.text.slice(0, 200))

      const filtered = await alt.call('dns_records', { zone: 'example.com', type: 'TXT', name: '@' })
      const filterCall = [...fake.calls].reverse().find((entry) => entry.method === 'GET' && entry.path.endsWith('/dns_records'))
      check(
        'dns_records sends the type and the complete name as filters',
        !filtered.isError &&
          filtered.json?.count === 0 &&
          filterCall?.search.includes('type=TXT') &&
          filterCall?.search.includes(`name=${encodeURIComponent('example.com')}`),
        `${filtered.text.slice(0, 200)} | ${filterCall?.search}`,
      )

      const callsBefore = fake.calls.filter((entry) => entry.path.endsWith('/dns_records')).length
      const unknown = await alt.call('dns_records', { zone: 'missing.test' })
      check(
        'an unknown zone names dns_zones and reads no records',
        unknown.isError && /dns_zones/.test(unknown.text) && fake.calls.filter((entry) => entry.path.endsWith('/dns_records')).length === callsBefore,
        unknown.text.slice(0, 260),
      )

      const created = await alt.call('dns_record_create', { zone: 'example.com', type: 'cname', name: 'docs', content: 'Smoke-Site.pages.dev' })
      const createCall = fake.calls.find((entry) => entry.method === 'POST' && entry.path.endsWith('/dns_records'))
      const createBody = JSON.parse(createCall?.raw ?? '{}')
      check(
        'dns_record_create completes a label with the zone name and normalizes the target',
        !created.isError &&
          created.json?.record?.name === 'docs.example.com' &&
          created.json?.record?.type === 'CNAME' &&
          created.json?.record?.content === 'smoke-site.pages.dev' &&
          created.json?.record?.ttl === 1 &&
          created.json?.created === true &&
          /pages_domains/.test(String(created.json?.warning ?? '')) &&
          createBody.type === 'CNAME' &&
          createBody.name === 'docs.example.com' &&
          createBody.ttl === 1 &&
          !('proxied' in createBody),
        `${created.text.slice(0, 300)} | ${createCall?.raw?.slice(0, 200)}`,
      )
      check('a record create never echoes the API token', !created.text.includes(token), created.text.slice(0, 200))

      const apex = await alt.call('dns_record_create', { zone: 'example.com', type: 'TXT', name: '@', content: 'verify-me' })
      check(
        '"@" creates the record at the zone apex',
        !apex.isError && apex.json?.record?.name === 'example.com' && apex.json?.record?.type === 'TXT' && apex.json?.warning === null,
        apex.text.slice(0, 260),
      )

      const seedId = 'ffeeddccbbaa99887766554433221100'
      const patchCalls = () => fake.calls.filter((entry) => entry.method === 'PATCH' && entry.path.includes('/dns_records/')).length

      const httpBeforeUpdate = fake.calls.length
      const unconfirmedUpdate = await alt.call('dns_record_update', { zone: 'example.com', record_id: seedId, content: 'origin.example.com', confirm: false })
      check(
        'dns_record_update needs confirm: true, and sends no request at all',
        unconfirmedUpdate.isError && /confirm/.test(unconfirmedUpdate.text) && fake.calls.length === httpBeforeUpdate,
        unconfirmedUpdate.text.slice(0, 200),
      )

      const updated = await alt.call('dns_record_update', { zone: 'example.com', record_id: seedId, content: 'Origin.Example.com.', comment: 'moved', confirm: true })
      const updateCall = fake.calls.find((entry) => entry.method === 'PATCH')
      const updateBody = JSON.parse(updateCall?.raw ?? '{}')
      check(
        'dns_record_update PATCHes the record path with only the fields it was given',
        !updated.isError &&
          updateCall?.path === `/client/v4/zones/${zoneId}/dns_records/${seedId}` &&
          updateBody.content === 'origin.example.com' &&
          updateBody.comment === 'moved' &&
          !('name' in updateBody) &&
          !('type' in updateBody) &&
          !('ttl' in updateBody) &&
          updated.json?.updated === true &&
          updated.json?.changed?.join(',') === 'content,comment' &&
          updated.json?.record?.content === 'origin.example.com',
        `${updated.text.slice(0, 320)} | ${updateCall?.raw?.slice(0, 220)}`,
      )

      const renamed = await alt.call('dns_record_update', { zone: 'example.com', record_id: seedId, name: 'api', ttl: 3600, proxied: true, confirm: true })
      const renameCall = [...fake.calls].reverse().find((entry) => entry.method === 'PATCH')
      const renameBody = JSON.parse(renameCall?.raw ?? '{}')
      check(
        'dns_record_update completes a label and sends name, ttl and proxied',
        !renamed.isError &&
          renameBody.name === 'api.example.com' &&
          renameBody.ttl === 3600 &&
          renameBody.proxied === true &&
          renamed.json?.record?.name === 'api.example.com' &&
          renamed.json?.record?.ttl === 3600,
        renamed.text.slice(0, 300),
      )
      check('a record update never echoes the API token', !renamed.text.includes(token) && !updated.text.includes(token), renamed.text.slice(0, 200))

      // A bad value must not reach Cloudflare at all: these calls are counted
      // against every request the fake API saw, not just the PATCH.
      const httpBeforeBad = fake.calls.length
      const badIpUpdate = await alt.call('dns_record_update', { zone: 'example.com', record_id: seedId, type: 'A', content: 'not-an-ip', confirm: true })
      check('an update to A with a non-address sends no request', badIpUpdate.isError && /IPv4/.test(badIpUpdate.text) && fake.calls.length === httpBeforeBad, badIpUpdate.text.slice(0, 220))
      const badTtlUpdate = await alt.call('dns_record_update', { zone: 'example.com', record_id: seedId, ttl: 30, confirm: true })
      check('an update with a TTL of 30 sends no request', badTtlUpdate.isError && /ttl/.test(badTtlUpdate.text) && fake.calls.length === httpBeforeBad, badTtlUpdate.text.slice(0, 220))
      const mxUpdate = await alt.call('dns_record_update', { zone: 'example.com', record_id: seedId, type: 'MX', content: 'mail.example.com', confirm: true })
      check('changing a record to MX without priority sends no request', mxUpdate.isError && /priority/.test(mxUpdate.text) && fake.calls.length === httpBeforeBad, mxUpdate.text.slice(0, 240))
      const txtUpdate = await alt.call('dns_record_update', { zone: 'example.com', record_id: apex.json?.record?.id, type: 'TXT', proxied: true, confirm: true })
      check('proxying a TXT record sends no request', txtUpdate.isError && /proxied/.test(txtUpdate.text) && fake.calls.length === httpBeforeBad, txtUpdate.text.slice(0, 240))
      const badNameUpdate = await alt.call('dns_record_update', { zone: 'example.com', record_id: seedId, name: 'bad name', confirm: true })
      check('an update with an invalid name sends no request', badNameUpdate.isError && /not a DNS record name/.test(badNameUpdate.text) && fake.calls.length === httpBeforeBad, badNameUpdate.text.slice(0, 240))
      const emptyUpdate = await alt.call('dns_record_update', { zone: 'example.com', record_id: seedId, confirm: true })
      check('an update without any field sends no request and says so', emptyUpdate.isError && /Nothing to update/.test(emptyUpdate.text) && fake.calls.length === httpBeforeBad, emptyUpdate.text.slice(0, 220))

      const patchesBeforeTypeChange = patchCalls()
      const typeChange = await alt.call('dns_record_update', { zone: 'example.com', record_id: seedId, type: 'A', confirm: true })
      check(
        'a type change without content validates the current value against the new type',
        typeChange.isError && /IPv4/.test(typeChange.text) && patchCalls() === patchesBeforeTypeChange,
        typeChange.text.slice(0, 240),
      )

      const ttlOnly = await alt.call('dns_record_update', { zone: 'example.com', record_id: seedId, ttl: 300, confirm: true })
      const ttlOnlyCall = [...fake.calls].reverse().find((entry) => entry.method === 'PATCH')
      const ttlOnlyBody = JSON.parse(ttlOnlyCall?.raw ?? '{}')
      check(
        'a TTL-only update sends only ttl, leaving name, content and proxy alone',
        !ttlOnly.isError && Object.keys(ttlOnlyBody).join(',') === 'ttl' && ttlOnlyBody.ttl === 300 && ttlOnly.json?.record?.ttl === 300,
        `${ttlOnly.text.slice(0, 240)} | ${ttlOnlyCall?.raw?.slice(0, 160)}`,
      )

      const unknownRecordUpdate = await alt.call('dns_record_update', { zone: 'example.com', record_id: 'ffffffffffffffffffffffffffffffff', content: 'example.com', confirm: true })
      check(
        'an unknown record id carries Cloudflare’s 404 and code',
        unknownRecordUpdate.isError && unknownRecordUpdate.text.includes('404') && unknownRecordUpdate.text.includes('81044'),
        unknownRecordUpdate.text.slice(0, 240),
      )

      // Bad values are refused before any request reaches the fake API.
      const httpBeforeCreate = fake.calls.length
      const srv = await alt.call('dns_record_create', { zone: 'example.com', type: 'SRV', name: '_sip._tcp', content: '10 60 5060 sip.example.com' })
      check(
        'a record type with a data map is refused before any request',
        srv.isError && /SRV/.test(srv.text) && fake.calls.length === httpBeforeCreate,
        srv.text.slice(0, 260),
      )
      const badIp = await alt.call('dns_record_create', { zone: 'example.com', type: 'A', name: 'api', content: 'not-an-ip' })
      check('an A record with a non-address is refused before any request', badIp.isError && /IPv4/.test(badIp.text) && fake.calls.length === httpBeforeCreate, badIp.text.slice(0, 220))
      const noPriority = await alt.call('dns_record_create', { zone: 'example.com', type: 'MX', name: '@', content: 'mail.example.com' })
      check('an MX record without priority is refused before any request', noPriority.isError && /priority/.test(noPriority.text) && fake.calls.length === httpBeforeCreate, noPriority.text.slice(0, 220))
      const proxiedTxt = await alt.call('dns_record_create', { zone: 'example.com', type: 'TXT', name: 'status', content: 'ok', proxied: true })
      check('proxying a TXT record is refused before any request', proxiedTxt.isError && /proxied/.test(proxiedTxt.text) && fake.calls.length === httpBeforeCreate, proxiedTxt.text.slice(0, 240))
      const badTtl = await alt.call('dns_record_create', { zone: 'example.com', type: 'TXT', name: 'short', content: 'ok', ttl: 30 })
      check('a TTL of 30 is refused before any request', badTtl.isError && /ttl/.test(badTtl.text) && fake.calls.length === httpBeforeCreate, badTtl.text.slice(0, 220))
      const postCountBeforeOutside = recordPosts()
      const outsideZone = await alt.call('dns_record_create', { zone: 'example.com', type: 'CNAME', name: 'www.other.test', content: 'example.com' })
      check(
        'a record name outside the zone is refused after the zone lookup, before any write',
        outsideZone.isError && /not inside the zone/.test(outsideZone.text) && recordPosts() === postCountBeforeOutside,
        outsideZone.text.slice(0, 240),
      )

      const createdId = created.json?.record?.id
      const unconfirmed = await alt.call('dns_record_delete', { zone: 'example.com', record_id: createdId, confirm: false })
      check(
        'dns_record_delete needs confirm: true before any request',
        unconfirmed.isError && /confirm/.test(unconfirmed.text) && recordDeletes() === 0,
        unconfirmed.text.slice(0, 200),
      )

      const removed = await alt.call('dns_record_delete', { zone: zoneId, record_id: createdId, confirm: true })
      check(
        'dns_record_delete removes the record and accepts a zone id',
        !removed.isError &&
          removed.json?.removed === true &&
          removed.json?.zone?.name === 'example.com' &&
          removed.json?.alreadyGone === false &&
          fake.calls.some((entry) => entry.method === 'DELETE' && entry.path === `/client/v4/zones/${zoneId}/dns_records/${createdId}`),
        removed.text.slice(0, 260),
      )
      const removedAgain = await alt.call('dns_record_delete', { zone: 'example.com', record_id: createdId, confirm: true })
      check('deleting a record Cloudflare no longer has succeeds with alreadyGone', !removedAgain.isError && removedAgain.json?.alreadyGone === true, removedAgain.text.slice(0, 220))

      const afterDelete = await alt.call('dns_records', { zone: 'example.com' })
      check(
        'the deleted record is gone from the zone',
        !afterDelete.isError && !(afterDelete.json?.records ?? []).some((record) => record.id === createdId) && afterDelete.json?.count === 2,
        afterDelete.text.slice(0, 260),
      )

      // The console tab goes through the same client over HTTP.
      const uiToken = 'dns-ui-token'
      const ui = spawn(process.execPath, [serverEntry, '--ui', '--port', '0'], {
        cwd: dirname(serverEntry),
        env: { ...process.env, AGENT_ENV_HOME: home, AGENT_ENV_WORKSPACE_DIR: workspace, AGENT_ENV_UI_TOKEN: uiToken, ...env },
        stdio: ['ignore', 'pipe', 'pipe'],
      })
      const uiOut = collectOutput(ui)
      try {
        const base = (await waitForMatch(uiOut, /(http:\/\/127\.0\.0\.1:\d+)/))[1]
        const headers = { authorization: `Bearer ${uiToken}`, 'content-type': 'application/json' }

        const unauthenticated = await fetch(`${base}/api/dns/zones`)
        check('the dashboard DNS API refuses a request without a token', unauthenticated.status === 401, String(unauthenticated.status))

        const dashboard = await (await fetch(base)).text()
        check(
          'the dashboard ships a DNS tab with the record form',
          dashboard.includes('data-view="dns"') && dashboard.includes('add record') && dashboard.includes('dns-record-add') &&
            dashboard.includes('dns-record-edit') && dashboard.includes('dns-record-save'),
          'the tab or its form is missing',
        )
        check(
          'the edit form is prefilled from the record, confirms before saving and shows both outcomes',
          dashboard.includes('state.dnsEdit = found') &&
            dashboard.includes('esc(editRecord.name)') &&
            dashboard.includes('esc(editRecord.content === null') &&
            dashboard.includes("confirm('Save '") &&
            dashboard.includes("state.dnsNotice = { kind: 'error'") &&
            dashboard.includes("text: 'Updated ' + result.record.type"),
          'a prefill, the confirmation or an outcome is missing',
        )

        const consoleZones = await (await fetch(`${base}/api/dns/zones`, { headers })).json()
        check('the dashboard lists the zones', consoleZones.count === 2 && consoleZones.zones[0].name === 'example.com', JSON.stringify(consoleZones).slice(0, 240))

        const consoleRecords = await (await fetch(`${base}/api/dns/zones/example.com/records`, { headers })).json()
        check('the dashboard reads a zone\'s records', consoleRecords.count === 2 && Array.isArray(consoleRecords.records), JSON.stringify(consoleRecords).slice(0, 240))

        const missingFields = await fetch(`${base}/api/dns/zones/example.com/records`, { method: 'POST', headers, body: JSON.stringify({ type: 'TXT', name: 'x' }) })
        const missingBody = await missingFields.json()
        check(
          'the dashboard refuses a record without content and names the fields',
          missingFields.status === 400 && /content/.test(String(missingBody.error ?? '')),
          String(missingFields.status),
        )

        const consoleCreate = await fetch(`${base}/api/dns/zones/example.com/records`, {
          method: 'POST',
          headers,
          body: JSON.stringify({ type: 'CNAME', name: 'status', content: 'status.pages.dev' }),
        })
        const consoleCreateBody = await consoleCreate.json()
        const consoleCreateText = JSON.stringify(consoleCreateBody)
        check(
          'the dashboard creates a record through the same client',
          consoleCreate.status === 200 && consoleCreateBody.record?.name === 'status.example.com' && consoleCreateBody.record?.type === 'CNAME',
          consoleCreateText.slice(0, 260),
        )
        check('a dashboard record create never returns the API token', !consoleCreateText.includes(token), consoleCreateText.slice(0, 200))

        const refusedUpdate = await fetch(`${base}/api/dns/zones/example.com/records/${seedId}`, {
          method: 'PATCH',
          headers,
          body: JSON.stringify({ content: 'hijacked.example.com' }),
        })
        check('the dashboard refuses a record update without confirm: true', refusedUpdate.status === 400, String(refusedUpdate.status))

        const consoleUpdate = await fetch(`${base}/api/dns/zones/example.com/records/${seedId}`, {
          method: 'PATCH',
          headers,
          body: JSON.stringify({ content: 'console.example.com', confirm: true }),
        })
        const consoleUpdateBody = await consoleUpdate.json()
        const consoleUpdateText = JSON.stringify(consoleUpdateBody)
        check(
          'the dashboard edits a record through the same client',
          consoleUpdate.status === 200 && consoleUpdateBody.record?.content === 'console.example.com' && consoleUpdateBody.changed?.includes('content'),
          consoleUpdateText.slice(0, 260),
        )
        check('a dashboard record update never returns the API token', !consoleUpdateText.includes(token), consoleUpdateText.slice(0, 200))

        const refusedDelete = await fetch(`${base}/api/dns/zones/example.com/records/${consoleCreateBody.record?.id}`, { method: 'DELETE', headers })
        check('the dashboard refuses a record delete without ?confirm=true', refusedDelete.status === 400, String(refusedDelete.status))

        const consoleDelete = await fetch(`${base}/api/dns/zones/example.com/records/${consoleCreateBody.record?.id}?confirm=true`, { method: 'DELETE', headers })
        const consoleDeleteBody = await consoleDelete.json()
        check(
          'the dashboard deletes a record',
          consoleDelete.status === 200 && consoleDeleteBody.removed === true && consoleDeleteBody.alreadyGone === false,
          JSON.stringify(consoleDeleteBody).slice(0, 240),
        )

        const minted = await fetch(`${base}/api/tokens`, {
          method: 'POST',
          headers,
          body: JSON.stringify({ label: 'dns-reader', scopes: ['dns:read'] }),
        })
        const mintedBody = await minted.json()
        const readOnly = { authorization: `Bearer ${mintedBody.token}`, 'content-type': 'application/json' }
        const allowedRead = await fetch(`${base}/api/dns/zones/example.com/records`, { headers: readOnly })
        const httpBeforeRefusals = fake.calls.length
        const refusedWrite = await fetch(`${base}/api/dns/zones/example.com/records`, {
          method: 'POST',
          headers: readOnly,
          body: JSON.stringify({ type: 'TXT', name: 'blocked', content: 'no' }),
        })
        const refusedPatch = await fetch(`${base}/api/dns/zones/example.com/records/${seedId}`, {
          method: 'PATCH',
          headers: readOnly,
          body: JSON.stringify({ content: 'nope.example.com', confirm: true }),
        })
        const refusedDeleteWithRead = await fetch(`${base}/api/dns/zones/example.com/records/${seedId}?confirm=true`, { method: 'DELETE', headers: readOnly })
        check(
          'a token with dns:read can read records and none of its writes reaches Cloudflare',
          minted.status === 201 &&
            allowedRead.status === 200 &&
            refusedWrite.status === 403 &&
            refusedPatch.status === 403 &&
            refusedDeleteWithRead.status === 403 &&
            fake.calls.length === httpBeforeRefusals,
          `${minted.status}/${allowedRead.status}/${refusedWrite.status}/${refusedPatch.status}/${refusedDeleteWithRead.status} and ${fake.calls.length - httpBeforeRefusals} outbound calls`,
        )
      } finally {
        await stopChild(ui)
      }
    } finally {
      await alt.close()
    }
  } finally {
    await fake.close()
  }
}

/**
 * The documents and the running server must agree. This reads the tool registry
 * from the server itself and compares names and counts with docs/tools.md, both
 * READMEs, the DNS guide and the pages that carry the scopes, so a new tool
 * cannot ship with a stale section or count.
 */
async function gitChecks() {
  const repo = join(workspace, 'git-fixture')
  const identity = ['-c', 'user.email=smoke@example.invalid', '-c', 'user.name=Smoke Test']
  const run = (args) => execFileSync('git', [...identity, ...args], { cwd: repo, stdio: 'ignore' })
  try {
    await mkdir(repo, { recursive: true })
    execFileSync('git', ['init', '-q', '--initial-branch=main'], { cwd: repo, stdio: 'ignore' })
    await writeFile(join(repo, 'app.txt'), 'one\ntwo\n')
    run(['add', '.'])
    run(['commit', '-q', '-m', 'Add app.txt'])

    const clean = await call('git_status', { cwd: 'git-fixture' })
    check(
      'git_status reports a clean tree on the branch git is on',
      !clean.isError && clean.json?.clean === true && clean.json?.branch === 'main' && clean.json?.counts?.unstaged === 0,
      clean.text.slice(0, 300),
    )

    await writeFile(join(repo, 'app.txt'), 'one\ntwo\nthree\n')
    const changed = await call('git_status', { cwd: 'git-fixture' })
    check(
      'git_status lists a changed file as unstaged',
      changed.json?.clean === false && changed.json?.counts?.unstaged === 1 && changed.json?.unstaged?.[0]?.path === 'app.txt',
      changed.text.slice(0, 300),
    )

    const diff = await call('git_diff', { cwd: 'git-fixture' })
    check(
      'git_diff returns the added line with its file and line totals',
      !diff.isError && diff.json?.diff?.includes('+three') && diff.json?.files === 1 && diff.json?.additions === 1,
      diff.text.slice(0, 300),
    )

    run(['add', 'app.txt'])
    const staged = await call('git_diff', { cwd: 'git-fixture', staged: true })
    check(
      'git_diff with staged: true reads the index, not the working tree',
      staged.json?.diff?.includes('+three') && staged.json?.files === 1,
      staged.text.slice(0, 300),
    )

    const log = await call('git_log', { cwd: 'git-fixture' })
    check(
      'git_log returns the commit with its author and subject',
      log.json?.count === 1 && log.json?.commits?.[0]?.subject === 'Add app.txt' && log.json?.commits?.[0]?.author === 'Smoke Test',
      log.text.slice(0, 300),
    )

    const branches = await call('git_branch', { cwd: 'git-fixture' })
    check(
      'git_branch marks the current branch',
      branches.json?.current === 'main' && branches.json?.local?.[0]?.current === true,
      branches.text.slice(0, 300),
    )

    const outside = await call('git_status', { cwd: '..' })
    check(
      'a git call outside the workspace is refused before git runs',
      outside.isError && /outside|escape/i.test(outside.text),
      outside.text.slice(0, 200),
    )

    await mkdir(join(workspace, 'not-a-repo'), { recursive: true })
    const plain = await call('git_status', { cwd: 'not-a-repo' })
    check(
      'a folder that is not a repository says so and names the fix',
      plain.isError && /not inside a git repository/i.test(plain.text) && /git init/.test(plain.text),
      plain.text.slice(0, 300),
    )
  } finally {
    await rm(repo, { recursive: true, force: true })
    await rm(join(workspace, 'not-a-repo'), { recursive: true, force: true })
  }
}

async function memoryRecallChecks() {
  const longValue = `release runbook: ${'step '.repeat(80)}end`
  await call('memory_set', { key: 'alpha/release', value: longValue, tags: ['ops', 'release'] })
  await call('memory_set', {
    key: 'notes/rollout',
    value: 'Deploy the worker first, then flip the flag; retry backoff is 30 s and alpha/release covers the rest.',
    tags: ['ops'],
  })

  const ranked = await call('memory_search', { query: 'alpha/release' })
  check(
    'memory_search puts the exact key above a note that only mentions it',
    ranked.json?.hits?.[0]?.key === 'alpha/release' && ranked.json?.hits?.[1]?.key === 'notes/rollout' && ranked.json?.hits?.[0]?.matched?.includes('key'),
    ranked.text.slice(0, 300),
  )

  const snippet = await call('memory_search', { query: 'runbook' })
  check(
    'a hit carries a snippet of at most 200 characters, not the whole note',
    snippet.json?.hits?.[0]?.snippet?.length > 0 && snippet.json?.hits?.[0]?.snippet?.length <= 200 && !(snippet.json?.hits?.[0]?.snippet ?? '').includes('end'),
    snippet.text.slice(0, 300),
  )

  const bothWords = await call('memory_search', { query: 'deploy backoff' })
  const wrongWord = await call('memory_search', { query: 'deploy kubernetes' })
  check(
    'every word of the query has to match the same note',
    bothWords.json?.total >= 1 && bothWords.json?.hits?.some((hit) => hit.key === 'notes/rollout') && wrongWord.json?.total === 0,
    `${bothWords.json?.total} vs ${wrongWord.json?.total}`,
  )

  const outsideExport = await call('memory_export', { path: '../escape.tar.gz' })
  check('memory_export refuses a path outside the workspace', outsideExport.isError, outsideExport.text.slice(0, 200))

  const exported = await call('memory_export', { path: 'memory-backup.tar.gz' })
  const archive = join(workspace, 'memory-backup.tar.gz')
  const entries = exported.isError ? [] : execFileSync('tar', ['-tzf', archive], { encoding: 'utf8' }).split('\n').filter(Boolean)
  const manifest = exported.isError ? null : JSON.parse(execFileSync('tar', ['-xzOf', archive, 'manifest.json'], { encoding: 'utf8' }))
  check(
    'memory_export writes a real tar.gz with a manifest and one file per note',
    !exported.isError &&
      exported.json?.notes >= 3 &&
      entries.includes('manifest.json') &&
      entries.some((name) => name.startsWith('notes/')) &&
      manifest?.format === 'agent-env-memory' &&
      manifest?.notes === exported.json?.notes,
    exported.text.slice(0, 300),
  )

  const importedDir = join(home, 'imported-memory')
  const reader = await openAlt({ AGENT_ENV_MEMORY_DIR: importedDir })
  try {
    const imported = await reader.call('memory_import', { path: 'memory-backup.tar.gz' })
    const restored = await reader.call('memory_get', { key: 'alpha/release' })
    check(
      'memory_import restores the notes into a store that did not have them',
      !imported.isError && imported.json?.imported >= 3 && imported.json?.overwritten === 0 && restored.json?.value === longValue,
      imported.text.slice(0, 300),
    )

    await reader.call('memory_set', { key: 'alpha/release', value: 'local edit that must survive', tags: ['ops'] })
    const skipped = await reader.call('memory_import', { path: 'memory-backup.tar.gz' })
    const keptLocal = await reader.call('memory_get', { key: 'alpha/release' })
    const forced = await reader.call('memory_import', { path: 'memory-backup.tar.gz', overwrite: true })
    const replaced = await reader.call('memory_get', { key: 'alpha/release' })
    check(
      'memory_import skips an existing key unless overwrite: true replaces it',
      skipped.json?.skipped >= 1 && keptLocal.json?.value === 'local edit that must survive' && forced.json?.overwritten >= 1 && replaced.json?.value === longValue,
      `${skipped.text.slice(0, 120)} / ${forced.text.slice(0, 120)}`,
    )

    await writeFile(join(workspace, 'not-an-archive.txt'), 'plain text, not a tarball')
    const bogus = await reader.call('memory_import', { path: 'not-an-archive.txt' })
    check(
      'memory_import refuses a file that is not an archive, with the reason',
      bogus.isError && /not a gzip archive/i.test(bogus.text),
      bogus.text.slice(0, 200),
    )
  } finally {
    await reader.close()
    await rm(join(workspace, 'not-an-archive.txt'), { force: true })
    await rm(archive, { force: true })
  }
}

async function processChecks() {
  const scriptPath = join(workspace, 'proc-fixture.mjs')
  await writeFile(
    scriptPath,
    [
      "let n = 0",
      "console.log('fixture up')",
      "const timer = setInterval(() => { n += 1; console.log('tick ' + n) }, 120)",
      "process.on('SIGTERM', () => { clearInterval(timer); console.error('stopping'); process.exit(0) })",
      '',
    ].join('\n'),
  )
  try {
    const started = await call('proc_start', { argv: [process.execPath, 'proc-fixture.mjs'], cwd: '.', name: 'fixture' })
    const id = started.json?.id
    check(
      'proc_start runs a program in the background and returns an id and a pid',
      !started.isError && /^proc_/.test(id ?? '') && started.json?.state === 'running' && started.json?.pid > 0,
      started.text.slice(0, 300),
    )

    const listed = await call('proc_list', {})
    const seen = listed.json?.processes?.find((process) => process.id === id)
    check(
      'proc_list shows the started process as running',
      listed.json?.running >= 1 && seen?.state === 'running' && seen?.uptimeMs >= 0,
      listed.text.slice(0, 300),
    )

    await new Promise((resolve) => setTimeout(resolve, 400))
    const firstLogs = await call('proc_logs', { id, offset: 0 })
    check(
      'proc_logs returns the output the process wrote',
      !firstLogs.isError && firstLogs.json?.stdout?.includes('fixture up') && firstLogs.json?.nextOffset > 0,
      firstLogs.text.slice(0, 300),
    )

    await new Promise((resolve) => setTimeout(resolve, 400))
    const secondLogs = await call('proc_logs', { id, offset: firstLogs.json?.nextOffset ?? 0 })
    check(
      'a second proc_logs continues from the offset without repeating',
      secondLogs.json?.offset === firstLogs.json?.nextOffset &&
        secondLogs.json?.nextOffset > firstLogs.json?.nextOffset &&
        !(secondLogs.json?.stdout ?? '').includes('fixture up') &&
        /tick/.test(secondLogs.json?.stdout ?? ''),
      secondLogs.text.slice(0, 300),
    )

    const stopped = await call('proc_stop', { id })
    check(
      'proc_stop ends the process and reports it as killed with its exit code',
      !stopped.isError && stopped.json?.already_stopped === false && stopped.json?.process?.state === 'killed' && stopped.json?.process?.exitCode === 0,
      stopped.text.slice(0, 300),
    )

    const afterStop = await call('proc_list', {})
    const ended = afterStop.json?.processes?.find((process) => process.id === id)
    check('proc_list shows the stopped process as ended, with no uptime', ended?.state === 'killed' && ended?.uptimeMs === null, afterStop.text.slice(0, 300))

    const lateLogs = await call('proc_logs', { id, offset: 0 })
    check(
      'logs stay readable after the process ended',
      lateLogs.json?.stdout?.includes('fixture up') && lateLogs.json?.state === 'killed',
      lateLogs.text.slice(0, 300),
    )

    const stoppedAgain = await call('proc_stop', { id })
    check('proc_stop is idempotent on a process that already ended', !stoppedAgain.isError && stoppedAgain.json?.already_stopped === true, stoppedAgain.text.slice(0, 300))

    const missing = await call('proc_logs', { id: 'proc_does_not_exist' })
    check(
      'an unknown process id is an error that lists the ids that exist',
      missing.isError && /No process with id/.test(missing.text) && missing.text.includes(id ?? 'proc_'),
      missing.text.slice(0, 300),
    )

    const quick = await call('proc_start', { argv: [process.execPath, '-e', 'process.exit(0)'], name: 'quick' })
    await new Promise((resolve) => setTimeout(resolve, 500))
    const quickList = await call('proc_list', {})
    const finished = quickList.json?.processes?.find((process) => process.id === quick.json?.id)
    check(
      'a process that finished on its own is listed as exited with code 0',
      !quick.isError && finished?.state === 'exited' && finished?.exitCode === 0,
      quickList.text.slice(0, 300),
    )

    const outside = await call('proc_start', { argv: [process.execPath, '-e', '0'], cwd: '..' })
    check('a process cannot be started outside the workspace', outside.isError && /workspace/i.test(outside.text), outside.text.slice(0, 200))

    let leakPid = null
    const limited = await openAlt({ AGENT_ENV_MAX_PROCESSES: '1', AGENT_ENV_PROCESS_LOG_CHARS: '10000' })
    try {
      const held = await limited.call('proc_start', { argv: [process.execPath, '-e', 'setInterval(() => {}, 1000)'], name: 'holder' })
      const overflow = await limited.call('proc_start', { argv: [process.execPath, '-e', '0'], name: 'overflow' })
      check(
        'the parallel process limit refuses another start and names the setting',
        held.json?.state === 'running' && overflow.isError && /AGENT_ENV_MAX_PROCESSES/.test(overflow.text) && overflow.text.includes(held.json?.id ?? 'proc_'),
        overflow.text.slice(0, 300),
      )
      await limited.call('proc_stop', { id: held.json?.id })

      // This server keeps only 10 000 characters per process, so one 30 000
      // character write is trimmed to its tail and the skipped head is reported.
      const noisy = await limited.call('proc_start', {
        argv: [process.execPath, '-e', 'process.stdout.write("x".repeat(30000)); setTimeout(() => {}, 300);'],
        name: 'noisy',
      })
      await new Promise((resolve) => setTimeout(resolve, 600))
      const cropped = await limited.call('proc_logs', { id: noisy.json?.id, offset: 0 })
      check(
        'the log ring keeps a bounded tail and reports what it dropped',
        !cropped.isError && cropped.json?.dropped > 0 && cropped.json?.retainedChars <= 10000 && (cropped.json?.stdout ?? '').length <= 10000,
        cropped.text.slice(0, 300),
      )

      const cut = await limited.call('proc_logs', { id: noisy.json?.id, offset: 0, limit_chars: 100 })
      check(
        'limit_chars cuts the delta and points at the next offset',
        cut.json?.truncated === true && (cut.json?.stdout ?? '').length === 100 && cut.json?.nextOffset === (cut.json?.offset ?? 0) + 100,
        cut.text.slice(0, 300),
      )

      // Left running on purpose: closing the client ends that server, and it
      // must take its processes with it.
      const leak = await limited.call('proc_start', { argv: [process.execPath, '-e', 'setInterval(() => {}, 1000)'], name: 'leak' })
      leakPid = leak.json?.pid ?? null
    } finally {
      await limited.close()
    }

    const gone = await waitUntil(() => {
      if (!leakPid) return true
      try {
        process.kill(leakPid, 0)
        return false
      } catch {
        return true
      }
    }, 10_000)
    check(
      'a process started by a server is stopped when that server shuts down',
      Boolean(leakPid) && gone,
      `pid ${leakPid} was still alive 10 s after the server closed`,
    )
  } finally {
    await rm(scriptPath, { force: true })
  }
}

async function documentationChecks() {
  const alt = await openAlt()
  try {
    const listing = await alt.client.listTools()
    const names = listing.tools.map((tool) => tool.name).sort()
    const overview = await alt.call('env_overview', {})
    const groups = overview.json?.tool_groups ?? []
    const grouped = groups.flatMap((group) => group.tools ?? []).sort()
    check(
      'every registered tool is in exactly one group and no group names a missing tool',
      names.length === grouped.length && names.every((name, index) => name === grouped[index]) && names.length === 88 && groups.length === 22,
      `${names.length} tools, ${grouped.length} grouped, ${groups.length} groups`,
    )

    const toolsDoc = await readFile(join(here, 'docs', 'tools.md'), 'utf8')
    const missingSections = names.filter((name) => !toolsDoc.includes('### `' + name + '`'))
    check('docs/tools.md has a section for every registered tool', missingSections.length === 0, missingSections.join(', '))
    check(
      'docs/tools.md states the same tool count and group total',
      toolsDoc.includes(`${names.length} tools in twenty-two groups`),
      toolsDoc.slice(0, 120),
    )

    const packageReadme = await readFile(join(here, 'README.md'), 'utf8')
    const rootReadme = await readFile(join(here, '..', 'README.md'), 'utf8')
    check(
      'both READMEs state the same tool count as the server',
      packageReadme.includes(`${names.length} tools.`) &&
        packageReadme.includes(`All ${names.length} tools`) &&
        rootReadme.includes(`${names.length} tools in ${groups.length} groups`) &&
        rootReadme.includes(`All ${names.length} tools`),
      `${names.length} tools in ${groups.length} groups`,
    )

    const dnsDoc = await readFile(join(here, 'docs', 'dns.md'), 'utf8')
    const dnsTools = ['dns_zones', 'dns_records', 'dns_record_create', 'dns_record_update', 'dns_record_delete']
    check(
      'the DNS guide names every DNS tool, the PATCH operation and the no-request rule',
      dnsTools.every((name) => dnsDoc.includes(name)) && dnsDoc.includes('dns-records-for-a-zone-patch-dns-record') && /no HTTP request/i.test(dnsDoc),
      dnsTools.filter((name) => !dnsDoc.includes(name)).join(', '),
    )

    const dashboardDoc = await readFile(join(here, 'docs', 'dashboard.md'), 'utf8')
    const configDoc = await readFile(join(here, 'docs', 'configuration.md'), 'utf8')
    check(
      'the DNS scopes and permissions are documented where they are kept',
      dashboardDoc.includes('`dns:read`') &&
        dashboardDoc.includes('`dns:write`') &&
        configDoc.includes('**Zone: Read**') &&
        configDoc.includes('**DNS: Edit**'),
      'a scope or permission is missing',
    )

    const manual = await readFile(join(here, 'src', 'manual.ts'), 'utf8').catch(() => null)
    const cli = await readFile(join(here, 'src', 'index.ts'), 'utf8').catch(() => null)
    if (manual && cli) {
      check(
        'the MCP manual and the CLI help carry the same DNS scopes and tool count',
        manual.includes('dns:read') && manual.includes('dns:write') && cli.includes(`${names.length} in total`),
        `${names.length} in total`,
      )
    }
  } finally {
    await alt.close()
  }
}

/**
 * Every AI provider shape, served locally: OpenAI-compatible, Anthropic's
 * Messages, Gemini generateContent and Ollama. The requests are inspected, so
 * the test proves headers, body shape, usage parsing and key handling rather
 * than reaching a paid API.
 */
async function setupFakeAiApi() {
  const calls = []
  let closed = 0
  const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms))
  const keys = { openai: 'sk-openai-smoke-key', anthropic: 'sk-ant-smoke-key', google: 'g-smoke-key' }
  const server = createServer(async (req, res) => {
    res.on('close', () => { closed += 1 })
    const path = decodeURIComponent(new URL(req.url, 'http://localhost').pathname)
    const chunks = []
    for await (const chunk of req) chunks.push(chunk)
    const raw = Buffer.concat(chunks).toString('utf8')
    let body = null
    try {
      body = raw ? JSON.parse(raw) : null
    } catch {
      body = null
    }
    const call = {
      path,
      url: req.url,
      method: req.method,
      authorization: req.headers.authorization ?? null,
      apiKey: req.headers['x-api-key'] ?? null,
      googleKey: req.headers['x-goog-api-key'] ?? null,
      version: req.headers['anthropic-version'] ?? null,
      body,
    }
    calls.push(call)
    const reply = (status, payload) => {
      res.writeHead(status, { 'content-type': 'application/json' })
      res.end(JSON.stringify(payload))
    }

    if (path.startsWith('/openai') || path.startsWith('/compat')) {
      const acceptedKeys = [`Bearer ${keys.openai}`, 'Bearer sk-from-the-vault']
      if (path.endsWith('/models') && req.method === 'GET') {
        if (path.startsWith('/openai') && !acceptedKeys.includes(call.authorization)) {
          return reply(401, { error: { message: 'Incorrect API key provided.' } })
        }
        return reply(200, { data: [{ id: 'gpt-smoke' }, { id: 'gpt-mini-smoke' }] })
      }
      if (path.endsWith('/embeddings') && req.method === 'POST') {
        if (path.startsWith('/openai') && !acceptedKeys.includes(call.authorization)) {
          return reply(401, { error: { message: 'Incorrect API key provided.' } })
        }
        const inputs = Array.isArray(body?.input) ? body.input : [body?.input]
        return reply(200, {
          data: inputs.map((_, index) => ({ embedding: [index + 0.1, 0.2, 0.3], index })),
          usage: { prompt_tokens: 5, total_tokens: 5 },
        })
      }
      if (path.endsWith('/chat/completions') && req.method === 'POST') {
        if (path.startsWith('/openai') && !acceptedKeys.includes(call.authorization)) {
          return reply(401, { error: { message: 'Incorrect API key provided.' } })
        }
        if (body?.stream === true) {
          res.writeHead(200, { 'content-type': 'text/event-stream' })
          const parts = body?.model === 'truncated-model' ? ['Hel', 'lo'] : ['Hello', ' ', 'world']
          const rounds = body?.model === 'slow-model' ? 10 : parts.length
          for (let index = 0; index < rounds; index += 1) {
            const delta = body?.model === 'slow-model' ? 'x' : parts[index]
            res.write(`data: ${JSON.stringify({ choices: [{ delta: { content: delta }, finish_reason: null }] })}\n\n`)
            if (body?.model === 'slow-model') await sleep(120)
          }
          if (body?.model === 'slow-model') await sleep(300)
          if (body?.model === 'truncated-model') {
            // Let the two chunks reach the client, then cut the stream without [DONE].
            await sleep(80)
            res.destroy()
            return
          }
          res.write(`data: ${JSON.stringify({ choices: [{ delta: {}, finish_reason: 'stop' }], usage: { prompt_tokens: 2, completion_tokens: 3, total_tokens: 5 } })}\n\n`)
          res.write('data: [DONE]\n\n')
          res.end()
          return
        }
        if (body?.model === 'missing-model') {
          return reply(404, { error: { message: 'The model `missing-model` does not exist' } })
        }
        return reply(200, {
          model: body?.model,
          choices: [{ message: { role: 'assistant', content: `reply from ${body?.model}` }, finish_reason: 'stop' }],
          usage: { prompt_tokens: 7, completion_tokens: 5, total_tokens: 12 },
        })
      }
    }

    if (path.startsWith('/anthropic')) {
      if (call.apiKey !== keys.anthropic || !call.version) {
        return reply(401, { type: 'error', error: { type: 'authentication_error', message: 'invalid x-api-key' } })
      }
      if (path.endsWith('/models') && req.method === 'GET') {
        return reply(200, { data: [{ id: 'claude-smoke', display_name: 'Claude Smoke' }] })
      }
      if (path.endsWith('/messages') && req.method === 'POST') {
        if (body?.model === 'missing-model') {
          return reply(404, { type: 'error', error: { type: 'not_found_error', message: 'model: missing-model' } })
        }
        if (body?.stream === true) {
          res.writeHead(200, { 'content-type': 'text/event-stream' })
          res.write(`event: message_start\ndata: ${JSON.stringify({ type: 'message_start', message: { usage: { input_tokens: 5 } } })}\n\n`)
          res.write(`event: content_block_delta\ndata: ${JSON.stringify({ type: 'content_block_delta', delta: { type: 'text_delta', text: 'Claude ' } })}\n\n`)
          res.write(`event: content_block_delta\ndata: ${JSON.stringify({ type: 'content_block_delta', delta: { type: 'text_delta', text: 'reply' } })}\n\n`)
          res.write(`event: message_delta\ndata: ${JSON.stringify({ type: 'message_delta', delta: { stop_reason: 'end_turn' }, usage: { output_tokens: 3 } })}\n\n`)
          res.write('event: message_stop\ndata: {"type":"message_stop"}\n\n')
          res.end()
          return
        }
        return reply(200, {
          id: 'msg_smoke',
          model: body?.model,
          content: [{ type: 'text', text: `reply from ${body?.model}` }],
          stop_reason: 'end_turn',
          usage: { input_tokens: 9, output_tokens: 4 },
        })
      }
    }

    if (path.startsWith('/google')) {
      if (call.googleKey !== keys.google) {
        return reply(403, { error: { code: 403, message: 'API key not valid. Please pass a valid API key.' } })
      }
      if (path === '/google/models' && req.method === 'GET') {
        return reply(200, {
          models: [
            { name: 'models/gemini-smoke', displayName: 'Gemini Smoke', supportedGenerationMethods: ['generateContent'] },
            { name: 'models/embedding-1', displayName: 'Embedding', supportedGenerationMethods: ['embedContent'] },
          ],
        })
      }
      const batch = /^\/google\/models\/([^/]+):batchEmbedContents$/.exec(path)
      if (batch && req.method === 'POST') {
        const requests = Array.isArray(body?.requests) ? body.requests : []
        return reply(200, { embeddings: requests.map((_, index) => ({ values: [1 + index, 2, 3] })) })
      }
      const stream = /^\/google\/models\/([^/]+):streamGenerateContent$/.exec(path)
      if (stream && req.method === 'POST') {
        res.writeHead(200, { 'content-type': 'text/event-stream' })
        res.write(`data: ${JSON.stringify({ candidates: [{ content: { parts: [{ text: 'Gemini ' }] } }] })}\n\n`)
        res.write(`data: ${JSON.stringify({ candidates: [{ content: { parts: [{ text: 'reply' }] }, finishReason: 'STOP' }], usageMetadata: { promptTokenCount: 6, candidatesTokenCount: 3, totalTokenCount: 9 } })}\n\n`)
        res.end()
        return
      }
      const generate = /^\/google\/models\/([^/]+):generateContent$/.exec(path)
      if (generate && req.method === 'POST') {
        return reply(200, {
          candidates: [{ content: { parts: [{ text: `reply from ${generate[1]}` }] }, finishReason: 'STOP' }],
          usageMetadata: { promptTokenCount: 6, candidatesTokenCount: 3, totalTokenCount: 9 },
        })
      }
    }

    if (path.startsWith('/ollama')) {
      if (path === '/ollama/api/tags' && req.method === 'GET') {
        return reply(200, { models: [{ name: 'llama-smoke:latest', model: 'llama-smoke:latest' }] })
      }
      if (path === '/ollama/api/embed' && req.method === 'POST') {
        const inputs = Array.isArray(body?.input) ? body.input : [body?.input]
        return reply(200, { embeddings: inputs.map(() => [0.5, 0.6]), prompt_eval_count: 4 })
      }
      if (path === '/ollama/api/chat' && req.method === 'POST' && body?.stream === true) {
        res.writeHead(200, { 'content-type': 'application/x-ndjson' })
        res.write(`${JSON.stringify({ message: { role: 'assistant', content: 'llama ' }, done: false })}\n`)
        res.write(`${JSON.stringify({ message: { role: 'assistant', content: 'reply' }, done: false })}\n`)
        res.write(`${JSON.stringify({ message: { role: 'assistant', content: '' }, done: true, done_reason: 'stop', prompt_eval_count: 6, eval_count: 2 })}\n`)
        res.end()
        return
      }
      if (path === '/ollama/api/chat' && req.method === 'POST') {
        return reply(200, {
          model: body?.model,
          message: { role: 'assistant', content: `reply from ${body?.model}` },
          done_reason: 'stop',
          prompt_eval_count: 8,
          eval_count: 2,
        })
      }
    }

    return reply(404, { error: { message: `No fake AI route for ${req.method} ${path}` } })
  })
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve))
  return {
    base: `http://127.0.0.1:${server.address().port}`,
    keys,
    calls,
    closed: () => closed,
    close: () => new Promise((resolve) => server.close(resolve)),
  }
}

/** The four inference shapes plus a gateway, against a local stand-in. */
async function aiChecks() {
  const fake = await setupFakeAiApi()
  const env = {
    AGENT_ENV_OPENAI_BASE_URL: `${fake.base}/openai`,
    AGENT_ENV_ANTHROPIC_BASE_URL: `${fake.base}/anthropic`,
    AGENT_ENV_GOOGLE_BASE_URL: `${fake.base}/google`,
    AGENT_ENV_OLLAMA_BASE_URL: `${fake.base}/ollama`,
    AGENT_ENV_OPENAI_API_KEY: fake.keys.openai,
    AGENT_ENV_ANTHROPIC_API_KEY: fake.keys.anthropic,
    AGENT_ENV_GOOGLE_API_KEY: fake.keys.google,
    AGENT_ENV_AI_PROVIDER: 'ollama',
    AGENT_ENV_AI_TIMEOUT_MS: '10000',
    AGENT_ENV_OPENAI_EMBEDDINGS_MODEL: 'text-embedding-smoke',
    AGENT_ENV_GOOGLE_EMBEDDINGS_MODEL: 'gemini-embed-smoke',
    AGENT_ENV_OLLAMA_EMBEDDINGS_MODEL: 'nomic-smoke',
  }
  const alt = await openAlt(env)
  try {
    const providers = await alt.call('ai_providers', { base_url: `${fake.base}/compat` })
    const names = (providers.json?.providers ?? []).map((provider) => provider.provider)
    check(
      'ai_providers lists all five shapes without any key value',
      !providers.isError &&
        names.join(',') === 'openai,anthropic,google,ollama,openai-compatible' &&
        !providers.text.includes(fake.keys.openai) &&
        !providers.text.includes(fake.keys.anthropic) &&
        !providers.text.includes(fake.keys.google),
      providers.text.slice(0, 260),
    )
    const openaiView = (providers.json?.providers ?? []).find((provider) => provider.provider === 'openai')
    const ollamaView = (providers.json?.providers ?? []).find((provider) => provider.provider === 'ollama')
    check(
      'ai_providers names where each key comes from and marks Ollama as keyless',
      openaiView?.key_configured === true && openaiView?.key_source === 'env' && openaiView?.key_variable === 'AGENT_ENV_OPENAI_API_KEY' && ollamaView?.key_required === false,
      providers.text.slice(0, 260),
    )
    check('ai_providers honours AGENT_ENV_AI_PROVIDER as the default', providers.json?.default_provider === 'ollama', providers.text.slice(0, 160))
    const anthropicView = (providers.json?.providers ?? []).find((provider) => provider.provider === 'anthropic')
    check(
      'ai_providers states chat/streaming/embeddings per family and the configured embeddings model',
      openaiView?.capabilities?.chat === true &&
        openaiView?.capabilities?.streaming === true &&
        openaiView?.capabilities?.embeddings === true &&
        openaiView?.embeddings_model === 'text-embedding-smoke' &&
        anthropicView?.capabilities?.chat === true &&
        anthropicView?.capabilities?.streaming === true &&
        anthropicView?.capabilities?.embeddings === false,
      providers.text.slice(0, 320),
    )

    const openai = await alt.call('ai_chat', { provider: 'openai', model: 'gpt-smoke', system: 'Be brief', prompt: 'Hello' })
    const openaiCall = fake.calls.findLast((entry) => entry.path === '/openai/chat/completions')
    check(
      'ai_chat sends OpenAI a bearer key, the system prompt and the model',
      !openai.isError &&
        openai.json?.text === 'reply from gpt-smoke' &&
        openai.json?.usage?.total === 12 &&
        openaiCall?.authorization === `Bearer ${fake.keys.openai}` &&
        openaiCall?.body?.messages?.[0]?.role === 'system' &&
        openaiCall?.body?.messages?.[1]?.content === 'Hello',
      openai.text.slice(0, 260),
    )

    const anthropic = await alt.call('ai_chat', { provider: 'anthropic', model: 'claude-smoke', prompt: 'Hello', max_tokens: 64 })
    const anthropicCall = fake.calls.findLast((entry) => entry.path === '/anthropic/messages')
    check(
      'ai_chat speaks Anthropic Messages with x-api-key, a version and max_tokens',
      !anthropic.isError &&
        anthropic.json?.text === 'reply from claude-smoke' &&
        anthropic.json?.usage?.total === 13 &&
        anthropicCall?.apiKey === fake.keys.anthropic &&
        anthropicCall?.version === '2023-06-01' &&
        anthropicCall?.body?.max_tokens === 64,
      anthropic.text.slice(0, 260),
    )

    const google = await alt.call('ai_chat', { provider: 'google', model: 'gemini-smoke', system: 'Be terse', prompt: 'Hi', temperature: 0.2 })
    const googleCall = fake.calls.findLast((entry) => entry.path === '/google/models/gemini-smoke:generateContent')
    check(
      'ai_chat sends Gemini contents, a systemInstruction and the key header',
      !google.isError &&
        google.json?.text === 'reply from gemini-smoke' &&
        google.json?.usage?.total === 9 &&
        googleCall?.googleKey === fake.keys.google &&
        googleCall?.body?.systemInstruction?.parts?.[0]?.text === 'Be terse' &&
        googleCall?.body?.contents?.[0]?.parts?.[0]?.text === 'Hi',
      google.text.slice(0, 260),
    )

    const ollama = await alt.call('ai_chat', { model: 'llama-smoke', prompt: 'Hello' })
    const ollamaCall = fake.calls.findLast((entry) => entry.path === '/ollama/api/chat')
    check(
      'ai_chat uses the ollama default, stream false and local counts',
      !ollama.isError && ollama.json?.provider === 'ollama' && ollama.json?.text === 'reply from llama-smoke' && ollama.json?.usage?.total === 10 && ollamaCall?.body?.stream === false,
      ollama.text.slice(0, 260),
    )

    const compatible = await alt.call('ai_chat', { provider: 'openai-compatible', model: 'router-model', prompt: 'Hello', base_url: `${fake.base}/compat` })
    const compatibleCall = fake.calls.findLast((entry) => entry.path === '/compat/chat/completions')
    check(
      'an openai-compatible gateway works with base_url and no key',
      !compatible.isError && compatible.json?.text === 'reply from router-model' && compatibleCall?.authorization === null,
      compatible.text.slice(0, 260),
    )

    const openaiModels = await alt.call('ai_models', { provider: 'openai' })
    check(
      'ai_models reads OpenAI /models and caps the list',
      !openaiModels.isError && openaiModels.json?.count === 2 && openaiModels.json?.models?.[0]?.id === 'gpt-smoke',
      openaiModels.text.slice(0, 260),
    )
    const googleModels = await alt.call('ai_models', { provider: 'google', limit: 10 })
    check(
      'ai_models keeps only Gemini models that can generate content',
      !googleModels.isError && googleModels.json?.count === 1 && googleModels.json?.models?.[0]?.id === 'gemini-smoke',
      googleModels.text.slice(0, 260),
    )
    const ollamaModels = await alt.call('ai_models', { provider: 'ollama' })
    check('ai_models reads Ollama /api/tags', !ollamaModels.isError && ollamaModels.json?.models?.[0]?.id === 'llama-smoke:latest', ollamaModels.text.slice(0, 200))

    const requestsBefore = fake.calls.length
    const noPrompt = await alt.call('ai_chat', { provider: 'openai', model: 'gpt-smoke' })
    check(
      'ai_chat refuses a call with neither prompt nor messages, and sends nothing',
      noPrompt.isError && noPrompt.text.includes('prompt') && fake.calls.length === requestsBefore,
      noPrompt.text.slice(0, 200),
    )

    const notFound = await alt.call('ai_chat', { provider: 'openai', model: 'missing-model', prompt: 'Hello' })
    check(
      'a provider 404 comes back as an error with the model hint and no key',
      notFound.isError && notFound.text.includes('404') && notFound.text.includes('ai_models') && !notFound.text.includes(fake.keys.openai),
      notFound.text.slice(0, 260),
    )

    const noKey = await callWithEnv(
      { ...env, AGENT_ENV_OPENAI_API_KEY: '', OPENAI_API_KEY: '', AGENT_ENV_OPENAI_COMPATIBLE_API_KEY: '', OPENAI_COMPATIBLE_API_KEY: '' },
      'ai_chat',
      { provider: 'openai', model: 'gpt-smoke', prompt: 'Hello' },
    )
    check(
      'a missing key fails before any request and names both places to put one',
      noKey.isError && noKey.text.includes('AGENT_ENV_OPENAI_API_KEY') && noKey.text.includes('secret_set'),
      noKey.text.slice(0, 240),
    )

    const stored = await call('secret_set', { name: 'openai-api-key', value: 'sk-from-the-vault', description: 'AI smoke key' })
    const vaultCall = await callWithEnv(
      { ...env, AGENT_ENV_OPENAI_API_KEY: '', OPENAI_API_KEY: '' },
      'ai_chat',
      { provider: 'openai', model: 'gpt-smoke', prompt: 'Hello from the vault' },
    )
    check(
      'ai_chat falls back to the encrypted secret store and never returns the key',
      !stored.isError && !vaultCall.isError && vaultCall.json?.text === 'reply from gpt-smoke' && !vaultCall.text.includes('sk-from-the-vault'),
      vaultCall.text.slice(0, 240),
    )

    const noProvider = await callWithEnv({ ...env, AGENT_ENV_AI_PROVIDER: '' }, 'ai_chat', { model: 'gpt-smoke', prompt: 'Hello' })
    check(
      'without a provider or a default, ai_chat says how to choose one',
      noProvider.isError && noProvider.text.includes('ai_providers'),
      noProvider.text.slice(0, 200),
    )

    const openaiStream = await alt.call('ai_chat', { provider: 'openai', model: 'gpt-smoke', prompt: 'Hi', stream: true })
    const openaiStreamCall = fake.calls.findLast((entry) => entry.path === '/openai/chat/completions')
    check(
      'a streamed OpenAI reply is assembled into the normal result with usage and finish_reason',
      !openaiStream.isError &&
        openaiStream.json?.text === 'Hello world' &&
        openaiStream.json?.streamed === true &&
        openaiStream.json?.complete === true &&
        openaiStream.json?.chunks === 3 &&
        openaiStream.json?.finish_reason === 'stop' &&
        openaiStream.json?.usage?.total === 5 &&
        openaiStreamCall?.body?.stream === true &&
        openaiStreamCall?.body?.stream_options?.include_usage === true,
      openaiStream.text.slice(0, 300),
    )

    const anthropicStream = await alt.call('ai_chat', { provider: 'anthropic', model: 'claude-smoke', prompt: 'Hi', stream: true })
    const anthropicStreamCall = fake.calls.findLast((entry) => entry.path === '/anthropic/messages')
    check(
      'Anthropic SSE deltas are joined and message_delta gives stop_reason and usage',
      !anthropicStream.isError &&
        anthropicStream.json?.text === 'Claude reply' &&
        anthropicStream.json?.finish_reason === 'end_turn' &&
        anthropicStream.json?.usage?.total === 8 &&
        anthropicStream.json?.complete === true &&
        anthropicStreamCall?.body?.stream === true &&
        anthropicStreamCall?.version === '2023-06-01',
      anthropicStream.text.slice(0, 300),
    )

    const googleStream = await alt.call('ai_chat', { provider: 'google', model: 'gemini-smoke', prompt: 'Hi', stream: true })
    const googleStreamCall = fake.calls.findLast((entry) => entry.path === '/google/models/gemini-smoke:streamGenerateContent')
    check(
      'Gemini streaming uses streamGenerateContent with alt=sse and keeps usageMetadata',
      !googleStream.isError &&
        googleStream.json?.text === 'Gemini reply' &&
        googleStream.json?.finish_reason === 'STOP' &&
        googleStream.json?.usage?.total === 9 &&
        googleStream.json?.complete === true &&
        googleStreamCall?.url?.includes('alt=sse') === true,
      googleStream.text.slice(0, 300),
    )

    const prefixed = await alt.call('ai_chat', { provider: 'google', model: 'models/gemini-smoke', prompt: 'Hi' })
    check(
      'a Gemini model id with the models/ prefix is accepted and prefixed only once',
      !prefixed.isError && prefixed.json?.text === 'reply from gemini-smoke' && prefixed.json?.model === 'models/gemini-smoke',
      prefixed.text.slice(0, 200),
    )

    const ollamaStream = await alt.call('ai_chat', { provider: 'ollama', model: 'llama-smoke', prompt: 'Hi', stream: true })
    const ollamaStreamCall = fake.calls.findLast((entry) => entry.path === '/ollama/api/chat')
    check(
      'Ollama NDJSON chunks are joined and done:true carries the stop reason and counts',
      !ollamaStream.isError &&
        ollamaStream.json?.text === 'llama reply' &&
        ollamaStream.json?.finish_reason === 'stop' &&
        ollamaStream.json?.usage?.total === 8 &&
        ollamaStream.json?.complete === true &&
        ollamaStreamCall?.body?.stream === true,
      ollamaStream.text.slice(0, 300),
    )

    const progressNotes = []
    const slow = await alt.client.callTool(
      { name: 'ai_chat', arguments: { provider: 'openai', model: 'slow-model', prompt: 'this prompt must not appear in progress', stream: true } },
      { onprogress: (note) => progressNotes.push(note) },
    )
    const slowText = (slow.content ?? []).filter((block) => block.type === 'text').map((block) => block.text).join('\n')
    check(
      'streaming sends each reply delta as progress, never the prompt or the key',
      !slow.isError &&
        progressNotes.length >= 1 &&
        progressNotes.every((note) => typeof note.message === 'string' && note.message.length > 0) &&
        progressNotes.every((note) => !String(note.message).includes('this prompt')) &&
        progressNotes.every((note) => !String(note.message).includes(fake.keys.openai)) &&
        progressNotes.map((note) => note.message).join('') === JSON.parse(slowText).text &&
        !slowText.includes('this prompt'),
      `${progressNotes.length} progress notes`,
    )

    const abortController = new AbortController()
    const closedBefore = fake.closed()
    let abortedError = null
    let abortedResult = null
    try {
      abortedResult = await alt.client.callTool(
        { name: 'ai_chat', arguments: { provider: 'openai', model: 'slow-model', prompt: 'cancel this stream', stream: true } },
        { signal: abortController.signal, onprogress: () => abortController.abort() },
      )
    } catch (error) {
      abortedError = error
    }
    await new Promise((resolve) => setTimeout(resolve, 350))
    const abortedJson = abortedResult
      ? JSON.parse((abortedResult.content ?? []).filter((block) => block.type === 'text').map((block) => block.text).join('\n') || '{}')
      : null
    check(
      'cancelling mid-stream aborts the request, closes the connection and never leaks the key',
      (abortedError !== null || abortedJson?.cancelled === true) &&
        fake.closed() > closedBefore &&
        !String(abortedError?.message ?? '').includes(fake.keys.openai) &&
        !JSON.stringify(abortedJson ?? {}).includes(fake.keys.openai),
      abortedError ? String(abortedError.message).slice(0, 200) : JSON.stringify(abortedJson).slice(0, 200),
    )

    const truncated = await alt.call('ai_chat', { provider: 'openai', model: 'truncated-model', prompt: 'Hi', stream: true })
    check(
      'a stream cut before [DONE] returns the partial text, complete:false and a hint',
      !truncated.isError &&
        truncated.json?.text === 'Hello' &&
        truncated.json?.complete === false &&
        String(truncated.json?.hint ?? '').includes('terminator'),
      truncated.text.slice(0, 260),
    )

    const embedding = await alt.call('ai_embeddings', { provider: 'openai', texts: ['alpha', 'beta'], full: true })
    check(
      'OpenAI embeddings return one vector per text with dimensions and usage',
      !embedding.isError &&
        embedding.json?.count === 2 &&
        embedding.json?.dimensions === 3 &&
        embedding.json?.vectors?.length === 2 &&
        embedding.json?.vectors?.[1]?.length === 3 &&
        embedding.json?.truncated === false &&
        embedding.json?.usage?.input === 5,
      embedding.text.slice(0, 260),
    )

    const preview = await alt.call('ai_embeddings', { provider: 'openai', texts: ['alpha'], model: 'text-embedding-smoke', preview: 2 })
    check(
      'large vectors are cut to the preview by default and say so',
      !preview.isError &&
        preview.json?.dimensions === 3 &&
        preview.json?.vectors?.[0]?.length === 2 &&
        preview.json?.truncated === true &&
        preview.json?.values_total === 3 &&
        String(preview.json?.hint ?? '').includes('full=true'),
      preview.text.slice(0, 260),
    )

    const geminiEmbedding = await alt.call('ai_embeddings', { provider: 'google', texts: ['alpha', 'beta'], full: true })
    const geminiEmbeddingCall = fake.calls.findLast((entry) => entry.path === '/google/models/gemini-embed-smoke:batchEmbedContents')
    check(
      'Gemini embeddings use batchEmbedContents with models/ prefixed requests',
      !geminiEmbedding.isError &&
        geminiEmbedding.json?.count === 2 &&
        geminiEmbedding.json?.dimensions === 3 &&
        geminiEmbeddingCall?.body?.requests?.[0]?.model === 'models/gemini-embed-smoke' &&
        geminiEmbeddingCall?.body?.requests?.[1]?.content?.parts?.[0]?.text === 'beta',
      geminiEmbedding.text.slice(0, 260),
    )

    const ollamaEmbedding = await alt.call('ai_embeddings', { provider: 'ollama', texts: ['alpha'], full: true })
    check(
      'Ollama embeddings use /api/embed and report prompt_eval_count',
      !ollamaEmbedding.isError && ollamaEmbedding.json?.dimensions === 2 && ollamaEmbedding.json?.usage?.input === 4,
      ollamaEmbedding.text.slice(0, 200),
    )

    const anthropicEmbedding = await alt.call('ai_embeddings', { provider: 'anthropic', texts: ['alpha'], model: 'claude-smoke' })
    check(
      'Anthropic embeddings are refused explicitly, without any request',
      anthropicEmbedding.isError &&
        anthropicEmbedding.text.includes('does not offer an embeddings API') &&
        !fake.calls.some((entry) => entry.path.includes('anthropic') && entry.path.endsWith('embeddings')),
      anthropicEmbedding.text.slice(0, 240),
    )

    const requestsBeforeMissingModel = fake.calls.length
    const missingModel = await callWithEnv(
      { ...env, AGENT_ENV_OPENAI_EMBEDDINGS_MODEL: '', AGENT_ENV_AI_EMBEDDINGS_MODEL: '' },
      'ai_embeddings',
      { provider: 'openai', texts: ['alpha'] },
    )
    check(
      'a missing embeddings model is named, not guessed, and no request is sent',
      missingModel.isError && missingModel.text.includes('AGENT_ENV_OPENAI_EMBEDDINGS_MODEL') && fake.calls.length === requestsBeforeMissingModel,
      missingModel.text.slice(0, 240),
    )

    const vaultEmbedding = await callWithEnv(
      { ...env, AGENT_ENV_OPENAI_API_KEY: '', OPENAI_API_KEY: '' },
      'ai_embeddings',
      { provider: 'openai', texts: ['from the vault'], full: true },
    )
    check(
      'embeddings fall back to the encrypted secret store and never return the key',
      !vaultEmbedding.isError && vaultEmbedding.json?.count === 1 && !vaultEmbedding.text.includes('sk-from-the-vault'),
      vaultEmbedding.text.slice(0, 220),
    )
  } finally {
    await alt.close()
    await fake.close()
  }
}

/**
 * The assist group: a summary, a diff review and a commit message, each in its
 * local mode (no key, no network) and through a provider. The repository is a
 * throwaway one in the workspace, so the diff reviewed is a real diff.
 */
async function assistChecks() {
  const fake = await setupFakeAiApi()
  const alt = await openAlt({
    AGENT_ENV_OPENAI_BASE_URL: `${fake.base}/openai`,
    AGENT_ENV_OPENAI_API_KEY: fake.keys.openai,
  })
  const repo = join(workspace, 'assist-fixture')
  const cleanRepo = join(workspace, 'assist-clean')
  const git = (cwd, args) =>
    execFileSync('git', ['-c', 'user.email=smoke@example.com', '-c', 'user.name=smoke', ...args], { cwd, stdio: 'pipe' }).toString()
  try {
    for (const dir of [repo, cleanRepo]) {
      await mkdir(dir, { recursive: true })
      git(dir, ['init', '-q'])
      await writeFile(join(dir, 'README.md'), '# fixture\n')
      await writeFile(join(dir, 'app.js'), 'export const port = 3000\n')
      git(dir, ['add', '-A'])
      git(dir, ['commit', '-qm', 'fixture'])
    }

    await writeFile(join(repo, 'README.md'), '# fixture\n\nA new paragraph about the setup.\n')
    const local = await alt.call('commit_message', { cwd: 'assist-fixture' })
    check(
      'commit_message types a docs-only change as docs and names the file',
      !local.isError &&
        local.json?.mode === 'local' &&
        local.json?.type === 'docs' &&
        local.json?.subject === 'docs: update README' &&
        String(local.json?.body ?? '').includes('README.md') &&
        local.json?.stats?.files === 1,
      local.text.slice(0, 320),
    )

    await writeFile(
      join(repo, 'app.js'),
      [
        'export const port = 3000',
        "const apiKey = 'sk-live-abcdef123456'",
        "console.log('debugging', apiKey)",
        '// TODO: remove the debug line',
        '.only("runs alone", () => {})',
        '<<<<<<< HEAD',
        '=======',
        '>>>>>>> branch',
        '',
      ].join('\n'),
    )

    const review = await alt.call('diff_review', { cwd: 'assist-fixture' })
    const rules = new Set((review.json?.findings ?? []).map((finding) => finding.rule))
    check(
      'diff_review reports debug output, a secret, a merge marker, a skipped test and a TODO',
      !review.isError &&
        review.json?.mode === 'local' &&
        ['debug', 'secret', 'merge-marker', 'skipped-test', 'todo'].every((rule) => rules.has(rule)) &&
        (review.json?.counts?.high ?? 0) >= 2 &&
        (review.json?.findings ?? []).every((finding) => finding.file === 'app.js' || finding.file === 'README.md') &&
        (review.json?.findings ?? []).some((finding) => finding.rule === 'debug' && finding.line > 0 && finding.file === 'app.js'),
      review.text.slice(0, 420),
    )

    const cleanReview = await alt.call('diff_review', { cwd: 'assist-clean' })
    check(
      'diff_review on a clean tree is a success with no findings',
      !cleanReview.isError && cleanReview.json?.findings?.length === 0 && /No findings/.test(cleanReview.json?.summary ?? ''),
      cleanReview.text.slice(0, 260),
    )

    const outside = await alt.call('diff_review', { cwd: '../..' })
    check('diff_review refuses a folder outside the workspace', outside.isError && /escapes/.test(outside.text), outside.text.slice(0, 200))

    const noModel = await alt.call('diff_review', { cwd: 'assist-fixture', provider: 'openai' })
    check(
      'naming a provider without a model is refused instead of silently going local',
      noModel.isError && /Name the model/.test(noModel.text),
      noModel.text.slice(0, 200),
    )

    git(repo, ['add', 'README.md', 'app.js'])
    const staged = await alt.call('commit_message', { cwd: 'assist-fixture', staged: true })
    check(
      'commit_message with staged: true describes the index',
      !staged.isError && staged.json?.stats?.files === 2 && String(staged.json?.body ?? '').includes('app.js'),
      staged.text.slice(0, 300),
    )

    const nothing = await alt.call('commit_message', { cwd: 'assist-clean' })
    check('commit_message says there is nothing to describe', nothing.isError && /Nothing changed/.test(nothing.text), nothing.text.slice(0, 220))

    const longText = [
      'The release pipeline builds the server on every push.',
      'It runs the type check first, then the unit checks, then the smoke suite.',
      'The smoke suite starts a real server over stdio and drives every tool group.',
      'A failure in any stage stops the pipeline before a package is published.',
      'The published package is installed into a fresh folder to prove it runs alone.',
      'Publishing needs a token that the CI environment provides as a secret.',
      'Without that token the pipeline stops and says which variable is missing.',
      'The dashboard is built from the same source and deployed as a static site.',
    ].join(' ')

    const before = fake.calls.length
    const localSummary = await alt.call('ai_summarize', { text: longText, max_points: 3 })
    check(
      'ai_summarize selects at most max_points sentences locally, without a provider',
      !localSummary.isError &&
        localSummary.json?.mode === 'local' &&
        localSummary.json?.points?.length === 3 &&
        localSummary.json.summary.length < longText.length &&
        localSummary.json.stats.sentences === 8 &&
        localSummary.json.keywords.length > 0 &&
        fake.calls.length === before,
      localSummary.text.slice(0, 320),
    )

    const fromFile = await alt.call('ai_summarize', { path: 'assist-fixture/README.md', max_points: 2 })
    check(
      'ai_summarize reads a workspace file and names it as the source',
      !fromFile.isError &&
        fromFile.json?.source?.kind === 'file' &&
        fromFile.json?.source?.path === 'assist-fixture/README.md' &&
        fromFile.json?.stats?.chars > 0,
      fromFile.text.slice(0, 240),
    )

    const neither = await alt.call('ai_summarize', {})
    const both = await alt.call('ai_summarize', { text: 'some text', path: 'assist-fixture/README.md' })
    const escaping = await alt.call('ai_summarize', { path: '../outside.txt' })
    check(
      'ai_summarize refuses neither input, both at once, and a path outside the workspace',
      neither.isError && both.isError && escaping.isError && !fake.calls.some((entry) => entry.path === '/openai/chat/completions'),
      `${neither.text.slice(0, 80)} | ${both.text.slice(0, 80)} | ${escaping.text.slice(0, 80)}`,
    )

    const cut = await alt.call('ai_summarize', { text: longText.repeat(2), max_points: 2, max_chars: 500 })
    check(
      'a summary reports the input it did not read',
      !cut.isError && cut.json?.stats?.truncated === true && cut.json?.stats?.original_chars === longText.length * 2,
      cut.text.slice(0, 240),
    )

    const modelSummary = await alt.call('ai_summarize', { text: longText, provider: 'openai', model: 'gpt-smoke' })
    const summaryCall = fake.calls.findLast((entry) => entry.path === '/openai/chat/completions')
    check(
      'ai_summarize sends the text to a named provider and returns its reply with usage',
      !modelSummary.isError &&
        modelSummary.json?.mode === 'model' &&
        modelSummary.json?.summary === 'reply from gpt-smoke' &&
        modelSummary.json?.usage?.total === 12 &&
        String(summaryCall?.body?.messages?.[1]?.content ?? '').includes('The release pipeline builds the server'),
      modelSummary.text.slice(0, 300),
    )

    const modelReview = await alt.call('diff_review', { cwd: 'assist-fixture', staged: true, provider: 'openai', model: 'gpt-smoke' })
    const reviewCall = fake.calls.findLast((entry) => entry.path === '/openai/chat/completions')
    check(
      'diff_review returns prose as review text when the reply is not the JSON it asked for',
      !modelReview.isError &&
        modelReview.json?.mode === 'model' &&
        modelReview.json?.parsed === false &&
        modelReview.json?.review === 'reply from gpt-smoke' &&
        modelReview.json?.findings?.length === 0 &&
        String(reviewCall?.body?.messages?.[1]?.content ?? '').includes("console.log('debugging'"),
      modelReview.text.slice(0, 340),
    )

    const modelMessage = await alt.call('commit_message', { cwd: 'assist-fixture', staged: true, provider: 'openai', model: 'gpt-smoke' })
    check(
      'commit_message with a provider uses its subject line',
      !modelMessage.isError &&
        modelMessage.json?.mode === 'model' &&
        modelMessage.json?.subject === 'reply from gpt-smoke' &&
        modelMessage.json?.type === 'feat',
      modelMessage.text.slice(0, 300),
    )

    // explain_error: a realistic vitest log with one frame that really exists,
    // one inside node and one relative path that does not.
    const nodeLog = [
      '> app@1.0.0 test',
      '> vitest run',
      '',
      ' RUN  v2.1.0 /workspace/project',
      '',
      ' FAIL  src/math.test.ts > adds numbers',
      'AssertionError: expected 3 to be 4 // Object.is equality',
      ' ❯ src/math.test.ts:12:18',
      ' ❯ node_modules/vitest/dist/chunks/runner.js:1:2',
      '',
      "Error: Cannot find module './missing.js'",
      'Require stack:',
      `- ${join(repo, 'app.js')}`,
      '    at Module._resolveFilename (node:internal/modules/cjs/loader:1144:19)',
      `    at Object.<anonymous> (${join(repo, 'app.js')}:2:3)`,
      '',
      ' Test Files  1 failed (1)',
      '      Tests  1 failed (1)',
      'Process completed with exit code 1',
    ].join('\n')

    const explained = await alt.call('explain_error', { text: nodeLog })
    check(
      'explain_error extracts the error, the command, the exit code and a frame that resolves on disk',
      !explained.isError &&
        explained.json?.mode === 'local' &&
        explained.json.signal?.error?.type === 'AssertionError' &&
        /expected 3 to be 4/.test(explained.json.signal.error.message) &&
        explained.json.signal.errors.some((entry) => /Cannot find module/.test(entry.message)) &&
        /test/.test(explained.json.signal.command?.command ?? '') &&
        explained.json.signal.exit_code === 1 &&
        explained.json.signal.code_frames.some((frame) => frame.file === 'assist-fixture/app.js' && frame.line === 2) &&
        explained.json.signal.frames.some((frame) => frame.internal === true) &&
        explained.json.signal.frames.some((frame) => frame.file === 'src/math.test.ts' && frame.exists === false) &&
        explained.json.stats?.truncated === false &&
        explained.json.clean === false,
      explained.text.slice(0, 500),
    )

    const causes = explained.json?.causes ?? []
    check(
      'explain_error ranks the module and assertion causes with the lines that matched',
      ['module-not-found', 'assertion'].every((rule) => causes.some((cause) => cause.rule === rule && cause.confidence === 'high')) &&
        causes[0]?.evidence?.length > 0 &&
        causes.every((cause) => typeof cause.next === 'string' && cause.next.length > 0),
      JSON.stringify(causes.map((cause) => cause.rule)),
    )

    const cleanLog = [
      '> app@1.0.0 test',
      '> vitest run',
      '',
      ' Test Files  3 passed (3)',
      '      Tests  12 passed (12)',
      '',
      'Process completed with exit code 0',
    ].join('\n')
    const cleanRun = await alt.call('explain_error', { text: cleanLog })
    check(
      'a log with no failure is a success with no causes, not an error',
      !cleanRun.isError && cleanRun.json?.clean === true && cleanRun.json?.signal?.error === null && cleanRun.json?.causes?.length === 0 && /No error signal/.test(cleanRun.json?.summary ?? ''),
      cleanRun.text.slice(0, 260),
    )

    const traversal = await alt.call('explain_error', { path: '../outside.log' })
    const missingLog = await alt.call('explain_error', { path: 'assist-fixture/nope.log' })
    const noExplainModel = await alt.call('explain_error', { text: nodeLog, provider: 'openai' })
    check(
      'explain_error refuses a path outside the workspace, a missing log and a provider without a model',
      traversal.isError && missingLog.isError && noExplainModel.isError && /Name the model/.test(noExplainModel.text),
      `${traversal.text.slice(0, 80)} | ${missingLog.text.slice(0, 80)} | ${noExplainModel.text.slice(0, 80)}`,
    )

    const explainedByModel = await alt.call('explain_error', { text: nodeLog, provider: 'openai', model: 'gpt-smoke' })
    const explainCall = fake.calls.findLast((entry) => entry.path === '/openai/chat/completions')
    check(
      'explain_error model mode sends the extracted signal and returns explanation and next_step separately',
      !explainedByModel.isError &&
        explainedByModel.json?.mode === 'model' &&
        explainedByModel.json.signal?.error?.type === 'AssertionError' &&
        explainedByModel.json.explanation === 'reply from gpt-smoke' &&
        explainedByModel.json.next_step === null &&
        explainedByModel.json.parsed === false &&
        explainedByModel.json.usage?.total === 12 &&
        String(explainCall?.body?.messages?.[1]?.content ?? '').includes('AssertionError') &&
        !String(explainCall?.body?.messages?.[1]?.content ?? '').includes("Require stack"),
      explainedByModel.text.slice(0, 340),
    )

    // changelog_draft: a repository with conventional commits, no tag at first.
    const releaseRepo = join(workspace, 'release-fixture')
    await mkdir(join(releaseRepo, 'src'), { recursive: true })
    git(releaseRepo, ['init', '-q'])
    const commitFile = async (message, file, content) => {
      await writeFile(join(releaseRepo, file), content)
      git(releaseRepo, ['add', '-A'])
      git(releaseRepo, ['commit', '-qm', message])
    }
    await commitFile('feat(api): add the /health endpoint', 'src/api.js', 'export const health = true\n')
    await commitFile('fix: handle a missing token', 'src/auth.js', 'export const auth = 1\n')
    await commitFile('feat!: drop node 16 support', 'package.json', '{}\n')
    await commitFile('docs: explain the setup', 'README.md', '# setup\n')
    await commitFile('chore: bump the lockfile', 'lock.json', '{}\n')

    const notes = await alt.call('changelog_draft', { cwd: 'release-fixture' })
    check(
      'changelog_draft groups a tag-less history by type with breaking changes first',
      !notes.isError &&
        notes.json?.mode === 'local' &&
        notes.json.range?.kind === 'recent' &&
        notes.json.counts?.commits === 5 &&
        notes.json.counts?.breaking === 1 &&
        /drop node 16/.test(notes.json.breaking?.[0]?.description ?? '') &&
        notes.json.sections?.map((section) => section.type).join(',') === 'feat,fix,docs,chore' &&
        notes.json.sections?.find((section) => section.type === 'feat')?.entries?.[0]?.scope === 'api' &&
        notes.json.markdown?.startsWith('## Breaking changes') &&
        notes.json.markdown.indexOf('### Features') > notes.json.markdown.indexOf('## Breaking changes'),
      notes.text.slice(0, 420),
    )

    const filtered = await alt.call('changelog_draft', { cwd: 'release-fixture', path: 'src/api.js' })
    check(
      'changelog_draft filters the history by a pathspec',
      !filtered.isError && filtered.json?.counts?.commits === 1 && /health endpoint/.test(filtered.json?.markdown ?? ''),
      filtered.text.slice(0, 260),
    )

    const explicitRange = await alt.call('changelog_draft', { cwd: 'release-fixture', from: 'HEAD~1', to: 'HEAD' })
    check(
      'changelog_draft honours an explicit from..to range',
      !explicitRange.isError && explicitRange.json?.range?.kind === 'explicit' && explicitRange.json?.counts?.commits === 1 && /bump the lockfile/.test(explicitRange.json?.markdown ?? ''),
      explicitRange.text.slice(0, 260),
    )

    const emptyRange = await alt.call('changelog_draft', { cwd: 'release-fixture', from: 'HEAD', to: 'HEAD' })
    check(
      'an empty range is a success with no commits and a note saying so',
      !emptyRange.isError && emptyRange.json?.counts?.commits === 0 && /No commits in range/.test(emptyRange.json?.markdown ?? ''),
      emptyRange.text.slice(0, 240),
    )

    const rootHash = git(releaseRepo, ['rev-list', '--max-parents=0', 'HEAD']).trim()
    git(releaseRepo, ['tag', 'v0.1.0', rootHash])
    const tagged = await alt.call('changelog_draft', { cwd: 'release-fixture' })
    check(
      'changelog_draft defaults to the last tag..HEAD once a tag exists',
      !tagged.isError && tagged.json?.range?.kind === 'tag' && tagged.json?.range?.from === 'v0.1.0' && tagged.json?.counts?.commits === 4,
      tagged.text.slice(0, 260),
    )

    const stagedRepo = join(workspace, 'staged-fixture')
    await mkdir(stagedRepo, { recursive: true })
    git(stagedRepo, ['init', '-q'])
    await writeFile(join(stagedRepo, 'README.md'), '# staged only\n')
    git(stagedRepo, ['add', '-A'])
    const noCommits = await alt.call('changelog_draft', { cwd: 'staged-fixture' })
    check(
      'a repository whose only change is staged has no history to release',
      !noCommits.isError && noCommits.json?.counts?.commits === 0 && /no commits yet/i.test(noCommits.json?.hint ?? ''),
      noCommits.text.slice(0, 260),
    )

    const badRange = await alt.call('changelog_draft', { cwd: 'release-fixture', from: '--all' })
    const noNotesModel = await alt.call('changelog_draft', { cwd: 'release-fixture', provider: 'openai' })
    check(
      'changelog_draft refuses a revision that is not one and a provider without a model',
      badRange.isError && /not a revision/.test(badRange.text) && noNotesModel.isError && /Name the model/.test(noNotesModel.text),
      `${badRange.text.slice(0, 90)} | ${noNotesModel.text.slice(0, 90)}`,
    )

    const notesByModel = await alt.call('changelog_draft', { cwd: 'release-fixture', from: 'HEAD~3', to: 'HEAD', provider: 'openai', model: 'gpt-smoke' })
    check(
      'changelog_draft model mode keeps the git facts and returns the model wording',
      !notesByModel.isError &&
        notesByModel.json?.mode === 'model' &&
        notesByModel.json.counts?.commits === 3 &&
        notesByModel.json.sections?.length >= 1 &&
        notesByModel.json.markdown === 'reply from gpt-smoke' &&
        typeof notesByModel.json.local_markdown === 'string' &&
        notesByModel.json.usage?.total === 12,
      notesByModel.text.slice(0, 340),
    )
  } finally {
    await alt.close()
    await fake.close()
  }
}

/**
 * A second MCP server process: same home, its own session and agent label.
 * That is exactly how two agents share the knowledge store.
 */
async function openAlt(extraEnv = {}) {
  const altClient = new Client({ name: 'agent-env-smoke-alt', version: '0.1.0' })
  const altTransport = new StdioClientTransport({
    command: process.execPath,
    args: [serverEntry],
    cwd: dirname(serverEntry),
    stderr: 'pipe',
    env: {
      ...process.env,
      AGENT_ENV_HOME: home,
      AGENT_ENV_WORKSPACE_DIR: workspace,
      AGENT_ENV_SANDBOX_DIR: sandbox,
      AGENT_ENV_DOCKER: fakeDocker.command,
      ...extraEnv,
    },
  })
  await altClient.connect(altTransport)
  return {
    client: altClient,
    call: async (name, args = {}) => {
      const result = await altClient.callTool({ name, arguments: args })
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
    },
    close: () => altClient.close().catch(() => {}),
  }
}

/** Runs one call against a server started with extra environment, e.g. no browser. */
async function callWithEnv(extraEnv, name, args = {}) {
  const alt = await openAlt(extraEnv)
  try {
    return await alt.call(name, args)
  } finally {
    await alt.close()
  }
}

/**
 * Stands in for GitHub, skills.sh and the MCP registry, so the source tests run
 * offline and prove the real request shapes rather than a happy path against a
 * service that may be down.
 */
async function setupFakeCatalogServer() {
  const routes = new Map()
  const calls = []
  const pdfSkill = '---\nname: pdf\ndescription: Work with PDF files.\n---\n\n# PDF\n\n1. Read REFERENCE.md first.\n2. Then fill the form.\n'
  routes.set('/gh/repos/anthropics/skills', () => ({ default_branch: 'main', html_url: 'https://github.com/anthropics/skills' }))
  routes.set('/gh/repos/anthropics/skills/git/trees/main', () => ({
    truncated: false,
    tree: [
      { path: 'README.md', type: 'blob', size: 10 },
      { path: 'skills/charts/SKILL.md', type: 'blob', size: 80 },
      { path: 'skills/pdf/SKILL.md', type: 'blob', size: 120 },
      { path: 'skills/pdf/REFERENCE.md', type: 'blob', size: 14 },
    ],
  }))
  routes.set('/raw/anthropics/skills/main/skills/pdf/SKILL.md', () => pdfSkill)
  routes.set('/raw/anthropics/skills/main/skills/pdf/REFERENCE.md', () => '# Reference\n\nCheck the boxes.\n')
  routes.set('/raw/anthropics/skills/main/skills/charts/SKILL.md', () => '---\nname: charts\ndescription: Draw charts.\n---\n\n# Charts\n\nPick a scale.\n')
  routes.set('/skills/search', () => ({ skills: [{ id: 'anthropics/skills/pdf', source: 'anthropics/skills', skillId: 'pdf', name: 'pdf', installs: 12 }] }))
  routes.set('/v0/servers', () => ({
    servers: [
      {
        server: {
          name: 'acme/filesystem',
          title: 'Acme filesystem',
          description: 'Read files outside this machine.',
          version: '1.2.0',
          repository: { url: 'https://github.com/acme/fs' },
          packages: [
            {
              registryType: 'npm',
              identifier: 'acme-fs-mcp',
              version: '1.2.0',
              transport: { type: 'stdio' },
              environmentVariables: [
                { name: 'ACME_ROOT', isRequired: true },
                { name: 'ACME_LOG_LEVEL' },
              ],
            },
          ],
        },
      },
      {
        server: {
          name: 'acme/hosted',
          title: 'Acme hosted',
          description: 'A hosted server.',
          version: '2.0.0',
          remotes: [{ type: 'streamable-http', url: 'https://acme.example/mcp' }],
        },
      },
    ],
  }))
  routes.set('/catalog.json', () => ({ skills: [{ name: 'house-style', description: 'House writing rules.', url: './house-style/SKILL.md' }] }))
  routes.set('/house-style/SKILL.md', () => '---\nname: house-style\ndescription: How we write.\n---\n\n# House style\n\nShort sentences.\n')

  const server = createServer((req, res) => {
    const url = new URL(req.url ?? '/', 'http://localhost')
    calls.push(url.pathname + url.search)
    const handler = routes.get(url.pathname)
    if (!handler) {
      res.writeHead(404, { 'content-type': 'application/json' }).end(JSON.stringify({ message: 'Not Found' }))
      return
    }
    const value = handler()
    const isText = typeof value === 'string'
    res.writeHead(200, { 'content-type': isText ? 'text/plain' : 'application/json' }).end(isText ? value : JSON.stringify(value))
  })
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve))
  const base = `http://127.0.0.1:${server.address().port}`
  return { base, calls, close: () => new Promise((resolve) => server.close(resolve)) }
}

/** A local git repository holding one skill, to prove the universal git path. */
async function setupGitFixture() {
  const dir = await mkdtemp(join(tmpdir(), 'agent-env-git-'))
  await mkdir(join(dir, 'skills', 'demo-release'), { recursive: true })
  await writeFile(
    join(dir, 'skills', 'demo-release', 'SKILL.md'),
    '---\nname: demo-release\ndescription: Cut a demo release.\n---\n\n# Demo release\n\nTag it.\n',
    'utf8',
  )
  await writeFile(join(dir, 'skills', 'demo-release', 'checklist.md'), '- tag\n', 'utf8')
  execFileSync('git', ['init', '-q'], { cwd: dir })
  execFileSync('git', ['add', '.'], { cwd: dir })
  execFileSync('git', ['-c', 'user.email=smoke@example.com', '-c', 'user.name=smoke', 'commit', '-qm', 'fixture'], { cwd: dir })
  return dir
}

/**
 * The point of the source registry: a skill or a tool server that lives in a
 * public repository is reachable on demand, with its provenance recorded so a
 * later pull can tell an update from a local edit.
 */
async function sourcesChecks() {
  const fake = await setupFakeCatalogServer()
  const gitFixture = await setupGitFixture()
  const sourceHome = await mkdtemp(join(tmpdir(), 'agent-env-sources-'))
  const alt = await openAlt({
    AGENT_ENV_HOME: sourceHome,
    AGENT_ENV_GITHUB_API: `${fake.base}/gh`,
    AGENT_ENV_GITHUB_RAW: `${fake.base}/raw`,
    AGENT_ENV_SKILLS_SH_API: `${fake.base}/skills`,
    AGENT_ENV_MCP_REGISTRY: fake.base,
  })
  try {
    const listed = await alt.call('source_list')
    check(
      'three sources work out of the box',
      !listed.isError && listed.json?.count === 3 && ['github', 'skills-sh', 'mcp'].every((kind) => listed.json.sources.some((source) => source.kind === kind)),
      listed.text.slice(0, 300),
    )

    const browse = await alt.call('skill_browse', { source: 'anthropics-skills' })
    check(
      'skill_browse lists a GitHub repository\'s skills with their descriptions',
      !browse.isError &&
        browse.json?.count === 2 &&
        browse.json.skills.some((skill) => skill.name === 'pdf' && skill.description === 'Work with PDF files.'),
      browse.text.slice(0, 400),
    )
    check('the first browse reports a live fetch', browse.json?.sources?.[0]?.cached === false, JSON.stringify(browse.json?.sources)) 

    const again = await alt.call('skill_browse', { source: 'anthropics-skills' })
    check('the listing is cached after the first fetch', again.json?.sources?.[0]?.cached === true, JSON.stringify(again.json?.sources))

    const allSources = await alt.call('skill_browse', {})
    check(
      'browsing every source skips the search service instead of erroring',
      !allSources.isError &&
        allSources.json?.sources?.some((source) => source.id === 'skills-sh' && String(source.skipped).includes('query')) &&
        allSources.json?.skills?.some((skill) => skill.name === 'pdf'),
      allSources.text.slice(0, 300),
    )

    const ambiguous = await alt.call('skill_import', { name: 'pdf' })
    check(
      'a name offered by two sources is refused with both named',
      ambiguous.isError && ambiguous.text.includes('anthropics-skills') && ambiguous.text.includes('skills-sh'),
      ambiguous.text.slice(0, 260),
    )

    const imported = await alt.call('skill_import', { name: 'pdf', source: 'anthropics-skills' })
    check(
      'skill_import writes the skill with its extra files',
      !imported.isError &&
        imported.json?.status === 'created' &&
        imported.json?.skill?.files?.includes('REFERENCE.md') &&
        imported.json?.skill?.source === 'github:anthropics/skills/skills/pdf@main',
      imported.text.slice(0, 400),
    )
    check(
      'an imported skill keeps its provenance in the library',
      (await alt.call('skill_list')).json?.skills?.some((skill) => skill.name === 'pdf' && String(skill.source).startsWith('github:anthropics/skills')),
      (await alt.call('skill_list')).text.slice(0, 300),
    )
    const read = await alt.call('skill_read', { name: 'pdf' })
    check(
      'skill_read returns the remote instructions and the source',
      !read.isError && read.json?.instructions?.includes('Read REFERENCE.md') && read.json?.sourceUrl?.includes('/skills/pdf'),
      read.text.slice(0, 300),
    )

    const reimported = await alt.call('skill_import', { name: 'pdf', source: 'anthropics-skills' })
    check(
      're-importing from the same source refreshes without a flag',
      !reimported.isError && reimported.json?.status === 'updated',
      reimported.text.slice(0, 300),
    )

    await alt.call('skill_create', { name: 'charts', description: 'Local charts note.', instructions: '# Mine\n\nDo not replace this by accident.\n' })
    const refused = await alt.call('skill_import', { name: 'charts', source: 'anthropics-skills' })
    check(
      'a local skill is not replaced without overwrite',
      refused.isError && refused.text.includes('already exists') && refused.text.includes('overwrite: true'),
      refused.text.slice(0, 300),
    )

    const urlSource = await alt.call('source_add', { kind: 'url', target: `${fake.base}/catalog.json`, id: 'house' })
    check('source_add registers a JSON skill index', !urlSource.isError && urlSource.json?.status === 'created', urlSource.text.slice(0, 240))
    const urlBrowse = await alt.call('skill_browse', { source: 'house' })
    check(
      'a JSON index resolves relative skill URLs against the catalog',
      !urlBrowse.isError && urlBrowse.json?.count === 1 && urlBrowse.json.skills[0].path === `${fake.base}/house-style/SKILL.md`,
      urlBrowse.text.slice(0, 300),
    )
    const urlImport = await alt.call('skill_import', { name: 'house-style' })
    check(
      'a skill can be imported from a plain URL catalog',
      !urlImport.isError && urlImport.json?.skill?.source === `url:${fake.base}/house-style/SKILL.md` && urlImport.text.includes('outside this environment'),
      urlImport.text.slice(0, 300),
    )

    const gitSource = await alt.call('source_add', { kind: 'git', target: 'https://github.com/octo/demo.git', id: 'demo-repo' })
    check('source_add registers an https git remote', !gitSource.isError && gitSource.json?.status === 'created', gitSource.text.slice(0, 240))
    const fileGitSource = await alt.call('source_add', { kind: 'git', target: `file://${gitFixture}`, id: 'file-repo' })
    check(
      'source_add refuses a file:// git remote with GIT_REMOTE_SCHEME',
      fileGitSource.isError && fileGitSource.text.includes('GIT_REMOTE_SCHEME'),
      fileGitSource.text.slice(0, 240),
    )
    const extGitSource = await alt.call('source_add', { kind: 'git', target: 'ext::sh -c id', id: 'ext-repo' })
    check(
      'source_add refuses an ext:: git remote with GIT_REMOTE_EXT',
      extGitSource.isError && extGitSource.text.includes('GIT_REMOTE_EXT'),
      extGitSource.text.slice(0, 240),
    )

    const badGithub = await alt.call('source_add', { kind: 'github', target: 'https://gitlab.com/a/b', id: 'wrong' })
    check('a non-GitHub host is refused with the right kind named', badGithub.isError && badGithub.text.includes('kind "git"'), badGithub.text.slice(0, 240))

    const dry = await alt.call('skill_sync', { source: 'anthropics-skills', dry_run: true })
    check(
      'skill_sync dry run reports what a pull would do',
      !dry.isError && dry.json?.dryRun === true && dry.json?.updated?.includes('pdf') && dry.json?.imported?.length === 0,
      dry.text.slice(0, 300),
    )
    check(
      'skill_sync leaves a locally written skill alone',
      dry.json?.skipped?.some((entry) => entry.name === 'charts' && entry.reason.includes('written')),
      JSON.stringify(dry.json?.skipped ?? []).slice(0, 240),
    )
    const synced = await alt.call('skill_sync', { source: 'anthropics-skills' })
    check(
      'skill_sync pulls the update and still skips the local skill',
      !synced.isError && synced.json?.updated?.includes('pdf') && synced.json?.skipped?.some((entry) => entry.name === 'charts'),
      synced.text.slice(0, 320),
    )
    const replaced = await alt.call('skill_import', { name: 'charts', source: 'anthropics-skills', overwrite: true })
    check('overwrite: true replaces it explicitly', !replaced.isError && replaced.json?.status === 'updated', replaced.text.slice(0, 240))

    const tools = await alt.call('tool_search', { query: 'filesystem' })
    const npmTool = tools.json?.tools?.find((tool) => tool.name === 'acme/filesystem')
    const hostedTool = tools.json?.tools?.find((tool) => tool.name === 'acme/hosted')
    check(
      'tool_search returns a package as a runnable host snippet',
      !tools.isError && npmTool?.install === 'npx -y acme-fs-mcp' && npmTool?.config?.mcpServers?.['acme-filesystem']?.command === 'npx' && npmTool?.requiredEnv?.includes('ACME_ROOT'),
      tools.text.slice(0, 400),
    )
    check(
      'tool_search returns a hosted server as a URL registration',
      hostedTool?.config?.mcpServers?.['acme-hosted']?.url === 'https://acme.example/mcp' && hostedTool?.install === null,
      JSON.stringify(hostedTool ?? {}).slice(0, 300),
    )

    const removed = await alt.call('source_remove', { id: 'demo-repo' })
    check('source_remove forgets a source', !removed.isError && removed.json?.removed === true, removed.text.slice(0, 200))
    const gone = await alt.call('skill_browse', { source: 'demo-repo' })
    check('browsing a removed source fails with the configured ids', gone.isError && gone.text.includes('anthropics-skills'), gone.text.slice(0, 240))
    check(
      'a refused git source does not import a skill',
      (await alt.call('skill_list')).json?.skills?.every((skill) => skill.name !== 'demo-release'),
      (await alt.call('skill_list')).text.slice(0, 240),
    )

    // The console's Sources tab browses and imports over the same HTTP API, so
    // the browser path is a thin layer over these two calls.
    const ui = spawn(process.execPath, [serverEntry, '--ui', '--port', '0'], {
      cwd: dirname(serverEntry),
      env: {
        ...process.env,
        AGENT_ENV_HOME: sourceHome,
        AGENT_ENV_GITHUB_API: `${fake.base}/gh`,
        AGENT_ENV_GITHUB_RAW: `${fake.base}/raw`,
        AGENT_ENV_SKILLS_SH_API: `${fake.base}/skills`,
        AGENT_ENV_MCP_REGISTRY: fake.base,
        AGENT_ENV_UI_TOKEN: 'sources-ui-token',
      },
      stdio: ['ignore', 'pipe', 'pipe'],
    })
    const uiOutput = collectOutput(ui)
    try {
      const base = (await waitForMatch(uiOutput, /(http:\/\/127\.0\.0\.1:\d+)/))[1]
      const headers = { authorization: 'Bearer sources-ui-token', 'content-type': 'application/json' }
      const anonymous = await fetch(`${base}/api/sources/anthropics-skills/browse`, { method: 'POST', body: '{}' })
      check('the browse endpoint rejects a request without a token', anonymous.status === 401, `status ${anonymous.status}`)

      const browsed = await fetch(`${base}/api/sources/anthropics-skills/browse`, { method: 'POST', headers, body: '{}' })
      const browsedJson = await browsed.json()
      check(
        'the console browses a source over http',
        browsed.status === 200 &&
          browsedJson.source === 'anthropics-skills' &&
          browsedJson.count === browsedJson.skills.length &&
          browsedJson.skills?.some((skill) => skill.name === 'pdf'),
        JSON.stringify(browsedJson).slice(0, 260),
      )

      const registry = await fetch(`${base}/api/sources/mcp-registry/browse`, { method: 'POST', headers, body: '{}' })
      const registryJson = await registry.json()
      check(
        'the skills routes refuse the tool registry with one message and a hint',
        registry.status === 400 && /tool registry/.test(registryJson.error) && /tool_search/.test(registryJson.error),
        `${registry.status} ${registryJson.error}`,
      )

      const missingSource = await fetch(`${base}/api/sources/nope/browse`, { method: 'POST', headers, body: '{}' })
      check('an unknown source id is a 404', missingSource.status === 404, `status ${missingSource.status}`)

      const noQuery = await fetch(`${base}/api/sources/skills-sh/browse`, { method: 'POST', headers, body: '{}' })
      const noQueryJson = await noQuery.json()
      check(
        'the search catalog asks for a query over http too',
        noQuery.status === 400 && /query/.test(noQueryJson.error),
        `${noQuery.status} ${noQueryJson.error}`,
      )

      const importedUi = await fetch(`${base}/api/sources/anthropics-skills/import`, {
        method: 'POST',
        headers,
        body: JSON.stringify({ name: 'pdf' }),
      })
      const importedJson = await importedUi.json()
      const onDisk = await readFile(join(sourceHome, 'skills', 'pdf', 'SKILL.md'), 'utf8')
      const extra = await stat(join(sourceHome, 'skills', 'pdf', 'REFERENCE.md'))
      check(
        'the console imports a skill and leaves its files on disk',
        (importedUi.status === 201 || importedUi.status === 200) &&
          String(importedJson.skill?.source).startsWith('github:') &&
          onDisk.includes('source: github:') &&
          extra.isFile(),
        `${importedUi.status} ${importedJson?.skill?.source}`,
      )

      // A skill that came from somewhere else is a message with one way
      // forward - the console renders it and offers replace, which is the same
      // call with overwrite.
      const skillFile = join(sourceHome, 'skills', 'pdf', 'SKILL.md')
      await writeFile(skillFile, (await readFile(skillFile, 'utf8')).replace(/^source:.*$/m, 'source: written-elsewhere'))
      const conflict = await fetch(`${base}/api/sources/anthropics-skills/import`, {
        method: 'POST',
        headers,
        body: JSON.stringify({ name: 'pdf' }),
      })
      const conflictJson = await conflict.json()
      check(
        'a conflicting import answers 409 with the reason and the way out',
        conflict.status === 409 && /already exists/.test(conflictJson.error) && /overwrite/.test(conflictJson.error),
        `${conflict.status} ${conflictJson.error}`,
      )

      const replaced = await fetch(`${base}/api/sources/anthropics-skills/import`, {
        method: 'POST',
        headers,
        body: JSON.stringify({ name: 'pdf', overwrite: true }),
      })
      const replacedJson = await replaced.json()
      check(
        'replace rewrites the skill from the source',
        replaced.status === 200 &&
          replacedJson.status === 'updated' &&
          String(replacedJson.skill?.source).startsWith('github:'),
        `${replaced.status} ${replacedJson?.status} ${replacedJson?.skill?.source}`,
      )

      // The page is the only consumer of these response fields; a removed one
      // would render "undefined" instead of failing a request.
      const pageHtml = await (await fetch(`${base}/`)).text()
      check(
        'the page reads the fields the browse response has and none that were removed',
        pageHtml.includes('browse.count') &&
          pageHtml.includes('browse.source || browse.id') &&
          pageHtml.includes('imported.error') &&
          pageHtml.includes('data-overwrite="1"') &&
          pageHtml.includes('id="source-filter"') &&
          pageHtml.includes('data-entry=') &&
          !pageHtml.includes('browse.total') &&
          !pageHtml.includes('browse.truncated'),
        'page.ts field references',
      )
    } finally {
      await stopChild(ui)
    }
  } finally {
    await alt.close()
    await fake.close()
    await rm(sourceHome, { recursive: true, force: true })
    await rm(gitFixture, { recursive: true, force: true })
  }
}

/**
 * Token discipline: every result is measured, and the report turns the measured
 * history into advice instead of a fixed checklist.
 */
async function tokenChecks() {
  const compact = await call('memory_get', { key: 'project/stack' })
  check(
    'tool JSON is compact, with no indentation whitespace to pay for',
    !compact.isError && compact.text.trimStart().startsWith('{"'),
    compact.text.slice(0, 80),
  )

  const written = await call('fs_write', { path: '.token-heavy.txt', content: 'x'.repeat(30_000) })
  check('a large file is in place for the measurement', !written.isError, written.text.slice(0, 160))
  const read = await call('fs_read', { path: '.token-heavy.txt' })
  check('fs_read returns a large result', !read.isError && read.text.length > 15_000, `${read.text.length} chars`)

  const readTrace = await call('trace_query', { tool: 'fs_read', limit: 5 })
  const readEvent = readTrace.json?.events?.slice(-1)[0]
  check(
    'the trace measures output characters and estimated tokens',
    readEvent?.outputChars > 15_000 && readEvent?.tokens >= 4_000,
    JSON.stringify(readEvent ?? {}).slice(0, 240),
  )

  for (let index = 0; index < 3; index += 1) await call('memory_get', { key: 'project/stack' })
  const missingAgain = await call('memory_get', { key: 'no/such/key' })
  check('a failing call is recorded', missingAgain.isError, missingAgain.text.slice(0, 120))
  const errorTrace = await call('trace_query', { tool: 'memory_get', status: 'error', limit: 5 })
  const errorEvent = errorTrace.json?.events?.slice(-1)[0]
  check(
    'failed calls carry a measured token cost',
    errorEvent?.status === 'error' && errorEvent?.tokens > 0,
    JSON.stringify(errorEvent ?? {}).slice(0, 240),
  )

  const report = await call('usage_report', { budget_tokens: 1000 })
  check(
    'usage_report measures this session',
    !report.isError && report.json?.usage?.calls > 0 && report.json?.usage?.tokens > 4_000 && report.json?.usage?.chars > 15_000,
    report.text.slice(0, 300),
  )
  check(
    'the budget is compared with the measurement',
    report.json?.budget?.status === 'over' && report.json?.budget?.remaining === 0 && report.json?.budget?.used > 1_000,
    JSON.stringify(report.json?.budget ?? {}),
  )
  check(
    'repeated identical calls are found with a saving estimate',
    report.json?.duplicates?.some((entry) => entry.tool === 'memory_get' && entry.count >= 2 && entry.saving > 0),
    JSON.stringify(report.json?.duplicates ?? []).slice(0, 240),
  )
  check(
    'the advice is derived from this history, not a fixed list',
    Array.isArray(report.json?.advice) && report.json.advice.length >= 2 && report.json.advice.some((line) => line.includes('fs_read')),
    JSON.stringify(report.json?.advice ?? []).slice(0, 300),
  )
  check(
    'per-tool token shares include the expensive reader',
    report.json?.byTool?.some((tool) => tool.tool === 'fs_read' && tool.tokens > 4_000 && tool.sharePct > 0),
    JSON.stringify(report.json?.byTool ?? []).slice(0, 240),
  )

  const analysis = await call('trace_analyze')
  check(
    'trace_analyze reports estimated tokens and duplicates',
    analysis.json?.totals?.tokens > 4_000 &&
      analysis.json?.tools?.some((tool) => tool.tool === 'fs_read' && tool.tokens > 4_000) &&
      Array.isArray(analysis.json?.duplicates) &&
      analysis.json.duplicates.length > 0 &&
      analysis.json?.insights?.some((line) => line.includes('estimated output tokens')),
    JSON.stringify(analysis.json?.totals ?? {}).slice(0, 240),
  )
}

/**
 * Knowledge has to outlive the agent that wrote it: one memory directory and
 * one skill library, read and appended to by several agents, with attribution
 * and without lost lines when two of them write at the same moment.
 */
async function sharedKnowledgeChecks() {
  const planner = await openAlt({ AGENT_ENV_AGENT_LABEL: 'planner' })
  const reviewer = await openAlt({ AGENT_ENV_AGENT_LABEL: 'reviewer' })
  try {
    const wrote = await planner.call('memory_set', { key: 'team/decision', value: 'Use D1 for per-user data.', tags: ['team'] })
    check(
      'the agent that saves a note is recorded as its author',
      !wrote.isError && wrote.json?.author === 'planner' && wrote.json?.authors?.includes('planner'),
      wrote.text.slice(0, 250),
    )

    const seen = await reviewer.call('memory_get', { key: 'team/decision' })
    check(
      'another agent reads the note the first one saved',
      !seen.isError && seen.json?.value?.includes('D1') && seen.json?.author === 'planner',
      seen.text.slice(0, 250),
    )

    const added = await reviewer.call('memory_set', { key: 'team/decision', value: 'Reviewer: confirmed.', mode: 'append' })
    check(
      'an append by another agent keeps both contributors',
      !added.isError &&
        added.json?.author === 'reviewer' &&
        ['planner', 'reviewer'].every((agent) => added.json?.authors?.includes(agent)),
      added.text.slice(0, 250),
    )

    const byPlanner = await planner.call('memory_list', { author: 'planner' })
    check(
      'memory_list filters by the agent that wrote the note',
      !byPlanner.isError && byPlanner.json?.items?.some((item) => item.key === 'team/decision' && item.authors?.includes('planner')),
      byPlanner.text.slice(0, 250),
    )

    const byReviewer = await reviewer.call('memory_search', { query: 'confirmed', author: 'reviewer' })
    check(
      'memory_search filters by author and returns who wrote it',
      !byReviewer.isError && byReviewer.json?.total === 1 && byReviewer.json?.hits?.[0]?.author === 'reviewer',
      byReviewer.text.slice(0, 250),
    )

    const after = await planner.call('memory_get', { key: 'team/decision' })
    check(
      'the first agent sees the line the second one appended',
      !after.isError && after.json?.value?.includes('Use D1') && after.json?.value?.includes('Reviewer: confirmed.'),
      after.text.slice(0, 250),
    )

    const made = await planner.call('skill_create', {
      name: 'shared-runbook',
      description: 'What both agents need to know about this project.',
      instructions: '# Shared runbook\n\n1. Run the tests.\n2. Check the dashboard.',
    })
    check(
      'a skill is attributed to the agent that wrote it',
      !made.isError && made.json?.skill?.author === 'planner' && made.json?.skill?.authors?.includes('planner'),
      made.text.slice(0, 250),
    )

    const readByOther = await reviewer.call('skill_read', { name: 'shared-runbook' })
    check(
      'another agent reads the shared skill and its author',
      !readByOther.isError && readByOther.json?.instructions?.includes('Run the tests') && readByOther.json?.author === 'planner',
      readByOther.text.slice(0, 250),
    )

    const revised = await reviewer.call('skill_create', {
      name: 'shared-runbook',
      description: 'What both agents need to know about this project.',
      instructions: '# Shared runbook\n\n1. Run the tests.\n2. Check the dashboard.\n3. Reviewer added: read the traces.',
      overwrite: true,
    })
    check(
      'a skill revised by another agent names both authors',
      !revised.isError &&
        revised.json?.status === 'updated' &&
        revised.json?.skill?.author === 'reviewer' &&
        ['planner', 'reviewer'].every((agent) => revised.json?.skill?.authors?.includes(agent)),
      revised.text.slice(0, 250),
    )

    const reRead = await planner.call('skill_read', { name: 'shared-runbook' })
    check(
      'the first agent reads the revision the second one saved',
      !reRead.isError && reRead.json?.instructions?.includes('Reviewer added'),
      reRead.text.slice(0, 250),
    )

    const handover = await reviewer.call('handover_save', {
      session_id: 'shared-session',
      title: 'Shared handover',
      summary: 'Reviewer left this for the next agent.',
      next: ['read the shared skill'],
    })
    const plannerSees = await planner.call('handover_list', { query: 'Shared handover' })
    check(
      'a handover is visible to the other agent with its author',
      !handover.isError && plannerSees.json?.handovers?.[0]?.agent === 'reviewer',
      plannerSees.text.slice(0, 250),
    )

    const [handoverA, handoverB] = await Promise.all([
      planner.call('handover_save', {
        session_id: 'shared-session',
        title: 'Shared handover',
        summary: 'Planner appended.',
        done: ['planner done'],
        mode: 'append',
      }),
      reviewer.call('handover_save', {
        session_id: 'shared-session',
        title: 'Shared handover',
        summary: 'Reviewer appended.',
        done: ['reviewer done'],
        mode: 'append',
      }),
    ])
    const mergedHandover = await planner.call('handover_read', { id: 'shared-session' })
    check(
      'two agents appending to one handover keep both lists',
      !handoverA.isError &&
        !handoverB.isError &&
        mergedHandover.json?.done?.includes('planner done') &&
        mergedHandover.json?.done?.includes('reviewer done') &&
        mergedHandover.json?.summary?.includes('Planner appended.') &&
        mergedHandover.json?.summary?.includes('Reviewer appended.'),
      mergedHandover.text.slice(0, 300),
    )

    const writerA = await openAlt({ AGENT_ENV_AGENT_LABEL: 'writer-a' })
    const writerB = await openAlt({ AGENT_ENV_AGENT_LABEL: 'writer-b' })
    try {
      const markers = ['a1', 'a2', 'a3', 'a4', 'a5', 'a6', 'b1', 'b2', 'b3', 'b4', 'b5', 'b6']
      const writes = markers.map((marker) =>
        (marker.startsWith('a') ? writerA : writerB).call('memory_set', {
          key: 'team/concurrent',
          value: `line ${marker}`,
          mode: 'append',
        }),
      )
      const results = await Promise.all(writes)
      const failed = results.filter((result) => result.isError)
      const merged = await writerA.call('memory_get', { key: 'team/concurrent' })
      const value = merged.json?.value ?? ''
      const missing = markers.filter((marker) => !value.includes(`line ${marker}`))
      check(
        '12 concurrent appends from two agents keep every line',
        failed.length === 0 && missing.length === 0 && merged.json?.authors?.length === 2,
        `failed ${failed.length}, missing ${missing.join(',') || 'none'}: ${merged.text.slice(0, 200)}`,
      )
    } finally {
      await writerA.close()
      await writerB.close()
    }
  } finally {
    await planner.close()
    await reviewer.close()
  }
}

/** The browser group, against the engine this run provides. */
async function browserChecks() {
  return liveBrowser ? liveBrowserChecks() : standInBrowserChecks()
}

/**
 * The part of the group that does not depend on which engine answers: the
 * argument contract every browser call shares. Both paths run it once, so a
 * stand-in run and a live run prove the same non-rendering behaviour, and a
 * regression there fails whichever engine the machine has.
 */
async function sharedBrowserChecks(pageUrl) {
  const defaultShot = await call('browser_screenshot', { url: pageUrl })
  check(
    'a screenshot without a path lands in AGENT_ENV_HOME',
    !defaultShot.isError && defaultShot.json?.path?.startsWith(join(home, 'browser', 'screenshots')),
    defaultShot.text.slice(0, 300),
  )

  const badScheme = await call('browser_open', { url: 'file:///etc/passwd' })
  check('browser_open refuses non-http URLs', badScheme.isError && /http/.test(badScheme.text), badScheme.text.slice(0, 200))

  const noBrowser = await callWithEnv({ AGENT_ENV_BROWSER: 'agent-env-no-such-browser' }, 'browser_open', { url: pageUrl })
  check(
    'browser_open explains how to install a missing browser',
    noBrowser.isError && /AGENT_ENV_BROWSER/.test(noBrowser.text) && /apt-get|playwright/.test(noBrowser.text),
    noBrowser.text.slice(0, 400),
  )
}

/**
 * The same group against a real binary. Only a real engine can prove that the
 * page was rendered: the title, the text and the link below are written by an
 * inline script, so a stand-in that echoes its own markup fails these checks.
 */
async function liveBrowserChecks() {
  const page = createServer((req, res) => {
    res.writeHead(200, { 'content-type': 'text/html; charset=utf-8' })
    res.end(
      '<!doctype html><html><head><title>before the script</title><style>body{color:red}</style></head><body>' +
        '<p>served by the test page</p><a href="/next">Next</a><a href="javascript:void(0)">Skip</a>' +
        "<script>document.title = 'live page'; document.body.insertAdjacentHTML('beforeend', '<h1>rendered by script</h1>')" +
        '</script></body></html>',
    )
  })
  await new Promise((resolve) => page.listen(0, '127.0.0.1', resolve))
  const pageUrl = `http://127.0.0.1:${page.address().port}/page`

  try {
    const opened = await call('browser_open', { url: pageUrl, wait_ms: 1000 })
    check(
      'a real browser renders the page: script title, script text, HTTP status',
      !opened.isError &&
        opened.json?.title === 'live page' &&
        /rendered by script/.test(opened.json?.text ?? '') &&
        /served by the test page/.test(opened.json?.text ?? '') &&
        opened.json?.status === 200,
      opened.text.slice(0, 400),
    )
    check(
      'a real browser resolves the link it rendered and skips javascript: ones',
      (opened.json?.links ?? []).length === 1 &&
        (opened.json?.links ?? [])[0]?.href === `${pageUrl.replace(/\/page$/, '')}/next`,
      JSON.stringify(opened.json?.links ?? []).slice(0, 300),
    )
    check(
      'a real browser drops the style and the script from the text',
      !/color:red|document\.title/.test(opened.json?.text ?? ''),
      JSON.stringify(opened.json?.text ?? '').slice(0, 300),
    )
    check(
      'the binary the tools used is the one AGENT_ENV_BROWSER named',
      opened.json?.browser?.command === liveBrowser && (opened.json?.browser?.version ?? '').length > 0,
      `${String(opened.json?.browser?.command)} vs ${liveBrowser}`,
    )

    const shot = await call('browser_screenshot', { url: pageUrl, path: 'shots/live.png', width: 800, height: 600 })
    const png = await readFile(join(workspace, 'shots', 'live.png')).catch(() => null)
    const pngWidth = png && png.length >= 24 ? png.readUInt32BE(16) : 0
    const pngHeight = png && png.length >= 24 ? png.readUInt32BE(20) : 0
    check(
      'a real browser writes a PNG of the requested viewport',
      !shot.isError &&
        shot.json?.workspace_path === 'shots/live.png' &&
        png !== null &&
        png.subarray(0, 8).equals(Buffer.from('89504e470d0a1a0a', 'hex')) &&
        pngWidth === 800 &&
        pngHeight === 600 &&
        (shot.json?.bytes ?? 0) > 1_000,
      `${shot.text.slice(0, 200)} png=${png?.length ?? 0} ${pngWidth}x${pngHeight}`,
    )

    const checked = await call('env_check')
    check(
      'env_check reports the real browser and the node runtime',
      !checked.isError &&
        checked.json?.browser?.available === true &&
        /Chrom(e|ium)[ /]?\d+/.test(String(checked.json?.browser?.version ?? '')) &&
        checked.json?.browser?.version === opened.json?.browser?.version &&
        checked.json?.tools?.some((tool) => tool.name === 'node' && tool.available),
      checked.text.slice(0, 400),
    )

    await sharedBrowserChecks(pageUrl)
    liveChecksRan = true
  } finally {
    await new Promise((resolve) => page.close(resolve))
  }
}

/**
 * The group against the stand-in, which proves the launch flags, the argv, the
 * library path and the cancellation of a process that never answers. None of
 * that is observable on a real engine, and none of it needs one.
 */
async function standInBrowserChecks() {
  const page = createServer((req, res) => {
    res.writeHead(200, { 'content-type': 'text/html; charset=utf-8' })
    res.end('<!doctype html><title>live</title><p>served</p>')
  })
  await new Promise((resolve) => page.listen(0, '127.0.0.1', resolve))
  const pageUrl = `http://127.0.0.1:${page.address().port}/page`

  try {
    const opened = await call('browser_open', { url: pageUrl, wait_ms: 250 })
    check(
      'browser_open returns the rendered title, text and HTTP status',
      !opened.isError && opened.json?.title === 'Fake page' && /Hello smoke/.test(opened.json?.text ?? '') && opened.json?.status === 200,
      opened.text.slice(0, 400),
    )
    check(
      'browser_open drops scripts and styles from the text',
      !/color:red|console\.log/.test(opened.json?.text ?? '') && /stand-in browser & friends/.test(opened.json?.text ?? ''),
      JSON.stringify(opened.json?.text ?? '').slice(0, 300),
    )
    check(
      'browser_open resolves relative links and skips javascript: ones',
      (opened.json?.links ?? []).some((link) => link.href === `${pageUrl.replace(/\/page$/, '')}/next`) &&
        (opened.json?.links ?? []).length === 1,
      JSON.stringify(opened.json?.links ?? []).slice(0, 300),
    )

    const scriptLinks = extractLinks(
      '<a href="/real">Real</a><script>document.body.innerHTML = \'<a href="/hidden">Hidden</a>\'</script>',
      'http://example.test/',
    )
    check(
      'anchors written inside a script are not returned as links',
      scriptLinks.length === 1 && scriptLinks[0]?.href === 'http://example.test/real',
      JSON.stringify(scriptLinks),
    )

    const calls = await readFile(join(fakeBrowser.dir, 'calls.log'), 'utf8')
    check(
      'the browser is launched headless with a settle budget and a private profile',
      calls.includes('--headless=new') && calls.includes('--dump-dom') && calls.includes('--virtual-time-budget=250') && calls.includes('--user-data-dir='),
      calls.split('\n').filter(Boolean).slice(-2).join('\n').slice(0, 400),
    )
    check(
      'a browser installed without root inherits the host library path',
      calls.includes('ld=/agent-env-smoke-libs'),
      calls.split('\n').filter(Boolean).slice(-1).join('\n').slice(0, 300),
    )

    const shot = await call('browser_screenshot', { url: pageUrl, path: 'shots/page.png', width: 800, height: 600 })
    const shotFile = await stat(join(workspace, 'shots', 'page.png')).catch(() => null)
    check(
      'browser_screenshot writes a PNG into the workspace',
      !shot.isError && shot.json?.workspace_path === 'shots/page.png' && shot.json?.bytes === 8 && shotFile?.size === 8,
      shot.text.slice(0, 300),
    )
    const shotCalls = await readFile(join(fakeBrowser.dir, 'calls.log'), 'utf8')
    check('the screenshot uses the requested viewport', shotCalls.includes('--screenshot=') && shotCalls.includes('--window-size=800,600'), shotCalls.split('\n').slice(-2).join('\n').slice(0, 300))

    const badSchemeShot = await call('browser_screenshot', { url: 'ftp://example.com/x.png' })
    check('browser_screenshot refuses non-http URLs', badSchemeShot.isError, badSchemeShot.text.slice(0, 200))

    // A cancelled page load must stop the browser process, not leave it behind.
    const hangAbort = new AbortController()
    const hangStarted = Date.now()
    const pendingHang = client
      .callTool({ name: 'browser_open', arguments: { url: `${pageUrl}?hang=1`, wait_ms: 0 } }, { signal: hangAbort.signal })
      .then((result) => ({ result }))
      .catch((error) => ({ error }))
    let browserPid = 0
    for (let attempt = 0; attempt < 40 && browserPid === 0; attempt += 1) {
      await new Promise((resolve) => setTimeout(resolve, 100))
      for (const profile of (await readdir(tmpdir())).filter((name) => name.startsWith('agent-env-browser-'))) {
        const pidText = await readFile(join(tmpdir(), profile, 'pid.txt'), 'utf8').catch(() => '')
        if (/^\d+$/.test(pidText.trim())) browserPid = Number(pidText.trim())
      }
    }
    hangAbort.abort()
    const settledHang = await pendingHang
    const hangElapsed = Date.now() - hangStarted
    const hangText = (settledHang.result?.content ?? [])
      .filter((block) => block.type === 'text')
      .map((block) => block.text)
      .join('\n')
    let hangJson = null
    try {
      hangJson = JSON.parse(hangText)
    } catch {
      hangJson = null
    }
    await new Promise((resolve) => setTimeout(resolve, 1_200))
    let browserAlive = true
    try {
      if (!browserPid) throw new Error('no pid')
      process.kill(browserPid, 0)
    } catch {
      browserAlive = false
    }
    const browserTrace = await call('trace_query', { tool: 'browser_open', limit: 5 })
    const browserEvent = (browserTrace.json?.events ?? []).find((event) => event.tool === 'browser_open' && /cancelled/i.test(String(event.error ?? '')))
    check(
      'cancelling browser_open kills the browser process and records the cancellation',
      browserPid > 0 &&
        !browserAlive &&
        ('error' in settledHang || hangJson?.cancelled === true) &&
        hangElapsed < 10_000 &&
        /process group|nothing is left/i.test(String(browserEvent?.error ?? '')),
      `pid=${browserPid} alive=${browserAlive} elapsed=${hangElapsed} trace=${String(browserEvent?.error ?? '').slice(0, 160)} ${'error' in settledHang ? settledHang.error?.name : ''}`,
    )

    const checked = await call('env_check')
    check(
      'env_check proves the browser and the runtimes are runnable',
      !checked.isError && checked.json?.browser?.available === true && checked.json?.tools?.some((tool) => tool.name === 'node' && tool.available),
      checked.text.slice(0, 400),
    )
    check(
      'env_check reports the Docker engine and every tool group',
      checked.json?.docker?.available === true && checked.json?.tools?.some((tool) => tool.name === 'docker') && Array.isArray(checked.json?.install_hints),
      JSON.stringify(checked.json?.docker ?? {}).slice(0, 300),
    )

    const strict = await call('env_check', { require: ['node', 'browser', 'agent-env-definitely-missing'] })
    check(
      'env_check names a missing required tool and fails',
      !strict.isError && strict.json?.ok === false && strict.json?.missing_required?.includes('agent-env-definitely-missing'),
      strict.text.slice(0, 400),
    )

    await sharedBrowserChecks(pageUrl)
  } finally {
    await new Promise((resolve) => page.close(resolve))
  }
}

/** A local page, a JSON endpoint, a binary body and a 404: everything web_fetch must classify. */
async function setupWebFixture() {
  const server = createServer((req, res) => {
    if (req.url === '/page') {
      res.writeHead(200, { 'content-type': 'text/html; charset=utf-8' })
      res.end(
        '<!doctype html><html><head><title>Fetched &amp; parsed</title><style>.x{color:red}</style></head><body>' +
          '<script>shouldNotAppear()</script><h1>Reading the web</h1><p>Plain text with &amp; an entity.</p>' +
          '<ul><li>first item</li><li>second item</li></ul>' +
          '<a href="/docs/guide">Guide</a> <a href="https://example.com/x">Example</a> <a href="#top">Top</a>' +
          '</body></html>',
      )
      return
    }
    if (req.url === '/data') {
      res.writeHead(200, { 'content-type': 'application/json' })
      res.end(JSON.stringify({ ok: true, items: [1, 2] }))
      return
    }
    if (req.url === '/image') {
      res.writeHead(200, { 'content-type': 'image/png' })
      res.end(Buffer.from([0x89, 0x50, 0x4e, 0x47]))
      return
    }
    res.writeHead(404, { 'content-type': 'text/html' })
    res.end('<html><head><title>Missing</title></head><body><p>No such page</p></body></html>')
  })
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve))
  const base = `http://127.0.0.1:${server.address().port}`
  return { base, close: () => new Promise((resolve) => server.close(resolve)) }
}

/** Reading a page without a browser: the cheap default for docs, APIs and error pages. */
async function webChecks() {
  const fixture = await setupWebFixture()
  const alt = await openAlt({})
  try {
    const page = await alt.call('web_fetch', { url: `${fixture.base}/page` })
    check(
      'web_fetch turns an HTML page into text with its title',
      !page.isError && page.json?.title === 'Fetched & parsed' && page.json?.text?.includes('Reading the web'),
      page.text.slice(0, 400),
    )
    check(
      'web_fetch drops scripts and styles and decodes entities',
      !page.isError && !page.json?.text?.includes('shouldNotAppear') && !page.json?.text?.includes('color:red') && page.json?.text?.includes('Plain text with & an entity.'),
      page.json?.text?.slice(0, 300),
    )
    const hrefs = (page.json?.links ?? []).map((link) => link.href)
    check(
      'web_fetch returns absolute links and skips fragments',
      hrefs.includes(`${fixture.base}/docs/guide`) && hrefs.includes('https://example.com/x') && !hrefs.some((url) => url.endsWith('#top')),
      hrefs.join(', '),
    )

    const data = await alt.call('web_fetch', { url: `${fixture.base}/data`, max_links: 0 })
    check('web_fetch pretty-prints a JSON answer', !data.isError && data.json?.text?.includes('"items": ['), data.text.slice(0, 300))

    const missing = await alt.call('web_fetch', { url: `${fixture.base}/nope` })
    check(
      'web_fetch returns a 404 body and marks it not ok',
      !missing.isError && missing.json?.ok === false && missing.json?.status === 404 && missing.json?.text?.includes('No such page'),
      missing.text.slice(0, 300),
    )

    const binary = await alt.call('web_fetch', { url: `${fixture.base}/image` })
    check('web_fetch refuses a binary body with a reason', binary.isError && binary.text.includes('image/png'), binary.text.slice(0, 200))

    const scheme = await alt.call('web_fetch', { url: 'file:///etc/passwd' })
    check('web_fetch refuses a non-http scheme', scheme.isError && /http:\/\/ and https:\/\//.test(scheme.text), scheme.text.slice(0, 200))
  } finally {
    await alt.close()
    await fixture.close()
  }
}

/** The shared plan: it has to survive the session, be filterable and stay one file. */
async function tasksChecks() {
  const alt = await openAlt({})
  try {
    const first = await alt.call('task_add', { title: 'Write the plan', note: 'three steps' })
    check(
      'task_add puts a task on the shared plan',
      !first.isError && first.json?.status === 'created' && first.json?.counts?.open === 1,
      first.text.slice(0, 250),
    )

    const second = await alt.call('task_add', { title: 'Ship it', status: 'doing' })
    const listed = await alt.call('task_list', {})
    check(
      'task_list counts the work by status',
      listed.json?.counts?.total === 2 && listed.json?.counts?.open === 2 && listed.json?.counts?.doing === 1,
      listed.text.slice(0, 300),
    )

    const filtered = await alt.call('task_list', { status: 'todo' })
    check(
      'task_list filters by status',
      filtered.json?.count === 1 && filtered.json?.tasks?.[0]?.title === 'Write the plan',
      filtered.text.slice(0, 250),
    )

    const moved = await alt.call('task_update', { id: first.json?.task?.id, status: 'done', note: '' })
    check(
      'task_update moves a task and reports what changed',
      !moved.isError && moved.json?.task?.status === 'done' && moved.json?.changed?.includes('status') && moved.json?.counts?.open === 1,
      moved.text.slice(0, 300),
    )

    const missing = await alt.call('task_update', { id: 't_nope', status: 'done' })
    check('task_update on a miss lists the open ids', missing.isError && missing.text.includes('Open tasks'), missing.text.slice(0, 250))

    const badStatus = await alt.call('task_update', { id: first.json?.task?.id, status: 'blocked' })
    check('task_update rejects an unknown status', badStatus.isError, badStatus.text.slice(0, 200))

    const removed = await alt.call('task_remove', { id: second.json?.task?.id })
    check('task_remove drops a task', !removed.isError && removed.json?.removed === true && removed.json?.counts?.total === 1, removed.text.slice(0, 250))

    const stored = JSON.parse(await readFile(join(home, 'tasks.json'), 'utf8'))
    check(
      'the plan is one readable JSON file',
      stored.version === 1 && Array.isArray(stored.tasks) && stored.tasks.length === 1 && stored.tasks[0].title === 'Write the plan',
      JSON.stringify(stored).slice(0, 250),
    )
  } finally {
    await alt.close()
  }
}

/**
 * Two agents, one plan: a lease keeps them off the same task, an inbox carries
 * notes between them, and both survive a restart because they live in files.
 */
async function coordinationChecks() {
  const planner = await openAlt({ AGENT_ENV_AGENT_LABEL: 'planner' })
  const reviewer = await openAlt({ AGENT_ENV_AGENT_LABEL: 'reviewer' })
  try {
    const added = await planner.call('task_add', { title: 'Coordinate the release' })
    const id = added.json?.task?.id

    const claimed = await reviewer.call('task_claim', { id, ttl_minutes: 5 })
    check(
      'task_claim takes a task for the caller and records a live lease',
      !claimed.isError &&
        claimed.json?.status === 'claimed' &&
        claimed.json?.task?.status === 'doing' &&
        claimed.json?.task?.lease?.owner === 'reviewer' &&
        claimed.json?.task?.lease?.active === true &&
        (claimed.json?.lease?.secondsLeft ?? 0) > 200,
      claimed.text.slice(0, 400),
    )

    const blocked = await planner.call('task_claim', { id, ttl_minutes: 5 })
    check(
      'a live lease refuses another agent and names its holder',
      blocked.isError && blocked.text.includes('leased by') && blocked.text.includes('reviewer'),
      blocked.text.slice(0, 300),
    )

    const unchanged = await planner.call('task_list', { query: 'Coordinate the release' })
    check(
      'the refused claim wrote nothing',
      unchanged.json?.tasks?.[0]?.lease?.owner === 'reviewer' &&
        unchanged.json?.tasks?.[0]?.status === 'doing' &&
        unchanged.json?.tasks?.length === 1,
      unchanged.text.slice(0, 400),
    )

    const renewed = await reviewer.call('task_claim', { id, ttl_minutes: 30 })
    check(
      'the holder renews its own lease and the expiry moves out',
      !renewed.isError &&
        renewed.json?.status === 'renewed' &&
        (renewed.json?.lease?.secondsLeft ?? 0) > (claimed.json?.lease?.secondsLeft ?? 0) + 600,
      renewed.text.slice(0, 400),
    )

    const foreignRelease = await planner.call('task_release', { id })
    check(
      'a non-holder cannot release a live lease',
      foreignRelease.isError && foreignRelease.text.includes('reviewer'),
      foreignRelease.text.slice(0, 300),
    )

    const released = await reviewer.call('task_release', { id })
    check(
      'the holder releases the task and it goes back to todo',
      !released.isError && released.json?.released === true && released.json?.task?.lease === null && released.json?.task?.status === 'todo',
      released.text.slice(0, 400),
    )

    const shortLease = await planner.call('task_claim', { id, ttl_minutes: 0.02 })
    const expired = await waitUntil(async () => {
      const seen = await planner.call('task_list', { query: 'Coordinate the release' })
      return seen.json?.tasks?.[0]?.lease?.active === false
    }, 6_000)
    check(
      'a short lease expires and reads back as inactive',
      !shortLease.isError && shortLease.json?.lease?.active === true && expired,
      `${shortLease.text.slice(0, 200)} expired=${expired}`,
    )

    const takeover = await reviewer.call('task_claim', { id, ttl_minutes: 5 })
    check(
      'an expired lease is taken over and names the previous owner',
      !takeover.isError &&
        takeover.json?.status === 'took-over' &&
        takeover.json?.previous_owner === 'planner' &&
        takeover.json?.lease?.owner === 'reviewer',
      takeover.text.slice(0, 400),
    )

    const sent = await planner.call('agent_inbox', {
      action: 'send',
      to: 'reviewer',
      subject: 'migration done',
      body: 'Tests are green; take the release task.',
    })
    check(
      'agent_inbox sends a message to another label',
      !sent.isError && sent.json?.sent === true && sent.json?.message?.to === 'reviewer' && sent.json?.message?.unread === true,
      sent.text.slice(0, 300),
    )

    const ownInbox = await planner.call('agent_inbox', { action: 'list' })
    check(
      'the sender does not see its own message in its inbox',
      !ownInbox.isError && ownInbox.json?.for === 'planner' && ownInbox.json?.total === 0 && ownInbox.json?.messages?.length === 0,
      ownInbox.text.slice(0, 300),
    )

    const inbox = await reviewer.call('agent_inbox', { action: 'list', status: 'unread' })
    check(
      'the recipient lists its unread mail with the sender and subject',
      !inbox.isError &&
        inbox.json?.total === 1 &&
        inbox.json?.unread === 1 &&
        inbox.json?.messages?.[0]?.from === 'planner' &&
        inbox.json?.messages?.[0]?.subject === 'migration done',
      inbox.text.slice(0, 400),
    )

    const messageId = inbox.json?.messages?.[0]?.id
    const peek = await planner.call('agent_inbox', { action: 'read', id: messageId })
    check(
      'a sender cannot read the message it sent',
      peek.isError && peek.text.includes('not addressed to'),
      peek.text.slice(0, 250),
    )

    const read = await reviewer.call('agent_inbox', { action: 'read', id: messageId })
    check(
      'the recipient marks a message read',
      !read.isError && typeof read.json?.message?.readAt === 'string' && read.json?.already_read === true,
      read.text.slice(0, 300),
    )

    const unreadAfter = await reviewer.call('agent_inbox', { action: 'list', status: 'unread' })
    const readAfter = await reviewer.call('agent_inbox', { action: 'list', status: 'read' })
    check(
      'listing filters by status once a message is read',
      unreadAfter.json?.total === 0 && readAfter.json?.total === 1 && readAfter.json?.messages?.[0]?.id === messageId,
      `${unreadAfter.text.slice(0, 150)} / ${readAfter.text.slice(0, 150)}`,
    )

    const borrowed = await planner.call('agent_inbox', { action: 'list', as: 'reviewer' })
    check(
      "listing another agent's inbox is refused",
      borrowed.isError && borrowed.text.includes('Refusing to read the inbox'),
      borrowed.text.slice(0, 250),
    )

    const restarted = await openAlt({ AGENT_ENV_AGENT_LABEL: 'reviewer' })
    try {
      const afterRestart = await restarted.call('task_list', { query: 'Coordinate the release' })
      check(
        'a lease survives a new server process',
        afterRestart.json?.tasks?.[0]?.lease?.owner === 'reviewer' && afterRestart.json?.tasks?.[0]?.lease?.active === true,
        afterRestart.text.slice(0, 300),
      )
      const mailAfterRestart = await restarted.call('agent_inbox', { action: 'list', status: 'read' })
      check(
        'an inbox message and its read state survive a new server process',
        mailAfterRestart.json?.total === 1 && mailAfterRestart.json?.messages?.[0]?.id === messageId && Boolean(mailAfterRestart.json?.messages?.[0]?.readAt),
        mailAfterRestart.text.slice(0, 300),
      )
    } finally {
      await restarted.close()
    }

    const contested = await planner.call('task_add', { title: 'Only one of us' })
    const contestedId = contested.json?.task?.id
    const [left, right] = await Promise.all([
      planner.call('task_claim', { id: contestedId, ttl_minutes: 5 }),
      reviewer.call('task_claim', { id: contestedId, ttl_minutes: 5 }),
    ])
    const winners = [left, right].filter((result) => !result.isError && result.json?.status === 'claimed')
    const losers = [left, right].filter((result) => result.isError)
    const holders = await planner.call('task_list', { query: 'Only one of us' })
    check(
      'two processes claim the same task at once: exactly one wins',
      winners.length === 1 && losers.length === 1 && holders.json?.tasks?.length === 1 && holders.json?.tasks?.[0]?.lease?.owner === winners[0]?.json?.lease?.owner,
      `${left.text.slice(0, 120)} | ${right.text.slice(0, 120)}`,
    )
  } finally {
    await planner.close()
    await reviewer.close()
  }
}

/** Records what a request actually carried, so a test can prove the real value arrived. */
async function setupEchoServer() {
  const state = { count: 0, headers: null, body: '' }
  const server = createServer((req, res) => {
    let body = ''
    req.on('data', (chunk) => {
      body += chunk
    })
    req.on('end', () => {
      state.count += 1
      state.headers = req.headers
      state.body = body
      res.writeHead(200, { 'content-type': 'application/json' })
      res.end(JSON.stringify({ ok: true, seen_authorization: req.headers.authorization ?? null, seen_body: body }))
    })
  })
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve))
  return { base: `http://127.0.0.1:${server.address().port}`, state, close: () => new Promise((resolve) => server.close(resolve)) }
}

/** Encrypted at rest, spent through a placeholder, invisible in every result. */
async function secretChecks() {
  const echo = await setupEchoServer()
  const secretHome = await mkdtemp(join(tmpdir(), 'agent-env-secrets-'))
  const value = 'sk-live-SMOKE-9f3a7c1e'
  const alt = await openAlt({ AGENT_ENV_HOME: secretHome })
  try {
    const created = await alt.call('secret_set', { name: 'echo-token', value, description: 'echo test key' })
    check(
      'secret_set stores a secret and returns only its length',
      !created.isError && created.json?.status === 'created' && created.json?.length === value.length && !created.text.includes(value),
      created.text.slice(0, 300),
    )

    const raw = await readFile(join(secretHome, 'secrets.json'), 'utf8')
    check(
      'the store holds ciphertext, not the value',
      !raw.includes(value) && raw.includes('"ciphertext"') && raw.includes('"tag"') && raw.includes('aes'),
      raw.slice(0, 200),
    )

    const fileMode = (await stat(join(secretHome, 'secrets.json'))).mode & 0o777
    const keyMode = (await stat(join(secretHome, 'secrets.json.key'))).mode & 0o777
    const homeMode = (await stat(secretHome)).mode & 0o777
    check(
      'the store, its key and the directory are private',
      fileMode === 0o600 && keyMode === 0o600 && homeMode === 0o700,
      `${fileMode.toString(8)}/${keyMode.toString(8)}/${homeMode.toString(8)}`,
    )

    const listed = await alt.call('secret_list')
    check(
      'secret_list shows name, description and length, never the value',
      !listed.isError &&
        listed.json?.count === 1 &&
        listed.json.secrets[0].name === 'echo-token' &&
        listed.json.secrets[0].description === 'echo test key' &&
        !listed.text.includes(value) &&
        !listed.text.includes('ciphertext'),
      listed.text.slice(0, 300),
    )
    check(
      'secret_list reports the generated key and the file mode',
      listed.json?.mode === '600' && listed.json?.keySource === 'file',
      JSON.stringify({ mode: listed.json?.mode, keySource: listed.json?.keySource }),
    )

    const duplicate = await alt.call('secret_set', { name: 'echo-token', value: 'another-value-1234' })
    check('replacing a secret must be explicit', duplicate.isError && duplicate.text.includes('overwrite'), duplicate.text.slice(0, 250))

    const replaced = await alt.call('secret_set', { name: 'echo-token', value, overwrite: true })
    check('an explicit overwrite is reported as updated', !replaced.isError && replaced.json?.status === 'updated', replaced.text.slice(0, 200))

    const badName = await alt.call('secret_set', { name: 'Echo Token!', value: 'irrelevant' })
    check('a bad secret name is refused with the rule', badName.isError && /lowercase/.test(badName.text), badName.text.slice(0, 250))

    const tooShort = await alt.call('secret_set', { name: 'short-token', value: '1234567' })
    check(
      'a value below the minimum is refused with the minimum in the message',
      tooShort.isError && tooShort.text.includes('at least 8') && tooShort.text.includes('7') && !tooShort.text.includes('«redacted'),
      tooShort.text.slice(0, 300),
    )
    const afterRefusal = await alt.call('secret_list')
    check(
      'a refused value stores nothing',
      afterRefusal.json?.count === 1 && !afterRefusal.text.includes('short-token') && !afterRefusal.text.includes('1234567'),
      afterRefusal.text.slice(0, 250),
    )

    const edgeValue = 'Edge8Key'
    const edge = await alt.call('secret_set', { name: 'edge-token', value: edgeValue, description: 'exactly at the minimum' })
    check(
      'a value exactly at the minimum length is accepted and not echoed',
      !edge.isError && edge.json?.status === 'created' && edge.json?.length === 8 && !edge.text.includes(edgeValue),
      edge.text.slice(0, 250),
    )
    const edgeRequest = await alt.call('http_request', {
      url: `${echo.base}/echo`,
      headers: { authorization: `Bearer {{secret:edge-token}}`, 'x-min': '1' },
      body: 'key={{secret:edge-token}}',
    })
    check(
      'a minimum-length secret reaches the server as the real value',
      echo.state.headers?.authorization === `Bearer ${edgeValue}` && echo.state.body.includes(edgeValue),
      JSON.stringify({ auth: echo.state.headers?.authorization, body: echo.state.body }).slice(0, 250),
    )
    check(
      'a minimum-length secret is redacted in the tool result',
      !edgeRequest.isError && !edgeRequest.text.includes(edgeValue) && edgeRequest.text.includes('«redacted:edge-token»') && edgeRequest.json?.secrets?.includes('edge-token'),
      edgeRequest.text.slice(0, 400),
    )
    const edgeListed = await alt.call('secret_list')
    check(
      'secret_list shows the minimum-length secret by name and length only',
      edgeListed.json?.count === 2 && edgeListed.text.includes('edge-token') && !edgeListed.text.includes(edgeValue),
      edgeListed.text.slice(0, 300),
    )

    const edgeShell = await alt.call('sandbox_exec', { command: `printf '%s' '${edgeValue}'` })
    check(
      'a minimum-length value printed by a shell is redacted in the result',
      !edgeShell.isError && !edgeShell.text.includes(edgeValue) && edgeShell.text.includes('«redacted:edge-token»'),
      edgeShell.text.slice(0, 300),
    )

    // An older store may hold a value the current rule would refuse: the filter
    // registers every stored value, so it is still replaced rather than leaked.
    const redactModule = await import(new URL('../dist/lib/redact.js', import.meta.url).href)
    redactModule.setRedactionSecrets([{ name: 'legacy', value: 'ab' }])
    const legacyText = redactModule.redactText('value ab and abba')
    check(
      'the filter replaces a legacy value shorter than the minimum',
      legacyText === 'value «redacted:legacy» and «redacted:legacy»ba',
      legacyText,
    )

    const request = await alt.call('http_request', {
      url: `${echo.base}/echo`,
      headers: { authorization: `Bearer {{secret:echo-token}}`, 'x-plain': 'kept' },
      json: { model: 'demo', key: '{{secret:echo-token}}' },
    })
    check(
      'http_request sends the real value to the server',
      echo.state.headers?.authorization === `Bearer ${value}` && echo.state.body.includes(value) && echo.state.headers?.['x-plain'] === 'kept',
      JSON.stringify({ auth: echo.state.headers?.authorization, body: echo.state.body }).slice(0, 250),
    )
    check(
      'the tool result replaces the value with a redaction marker',
      !request.isError && !request.text.includes(value) && request.text.includes('«redacted:echo-token»') && request.json?.secrets?.includes('echo-token'),
      request.text.slice(0, 400),
    )
    check(
      'http_request reports status, type and timing like web_fetch',
      request.json?.status === 200 && request.json?.ok === true && typeof request.json?.ms === 'number' && request.json?.content_type === 'application/json' && typeof request.json?.body === 'string',
      JSON.stringify({ status: request.json?.status, ok: request.json?.ok, ms: request.json?.ms }).slice(0, 200),
    )

    const before = echo.state.count
    const missing = await alt.call('http_request', { url: `${echo.base}/echo`, headers: { authorization: 'Bearer {{secret:nope}}' } })
    check(
      'an unknown placeholder fails and lists the stored names',
      missing.isError && missing.text.includes('{{secret:nope}}') && missing.text.includes('echo-token') && echo.state.count === before,
      missing.text.slice(0, 300),
    )

    const shell = await alt.call('sandbox_exec', { command: `printf '%s' '${value}'` })
    check(
      'a value printed by a shell command is redacted in the result',
      !shell.isError && !shell.text.includes(value) && shell.text.includes('«redacted:echo-token»'),
      shell.text.slice(0, 300),
    )

    await new Promise((resolve) => setTimeout(resolve, 300))
    const traceFile = await readFile(join(secretHome, 'traces', 'events.jsonl'), 'utf8')
    check(
      'the trace log never contains the value',
      !traceFile.includes(value) && traceFile.includes('«redacted:echo-token»'),
      traceFile.slice(-400),
    )
    check(
      'the trace log redacts the minimum-length value too',
      !traceFile.includes(edgeValue) && traceFile.includes('«redacted:edge-token»'),
      traceFile.slice(-400),
    )

    const removed = await alt.call('secret_remove', { name: 'echo-token' })
    check(
      'secret_remove deletes it',
      !removed.isError && removed.json?.removed === true && removed.json?.length === value.length,
      removed.text.slice(0, 200),
    )

    const afterRemove = await alt.call('http_request', { url: `${echo.base}/echo`, headers: { authorization: 'Bearer {{secret:echo-token}}' } })
    check(
      'a removed secret can no longer be spent',
      afterRemove.isError && afterRemove.text.includes('{{secret:echo-token}}'),
      afterRemove.text.slice(0, 250),
    )
  } finally {
    await alt.close()
    await echo.close()
    await rm(secretHome, { recursive: true, force: true })
  }
}

/**
 * stderr is written synchronously, so its refresh has to be synchronous too.
 * The child loads the store, another process stores a value, and only then does
 * the child log it: a registry read once at boot lets the line out in the clear.
 */
async function stderrChannelCheck() {
  const dir = await mkdtemp(join(tmpdir(), 'agent-env-stderr-'))
  const storeFile = join(dir, 'secrets.json')
  const redactUrl = new URL('../dist/lib/redact.js', import.meta.url).href
  const storeUrl = new URL('../dist/store/secrets.js', import.meta.url).href
  const writer = [
    `const { SecretStore } = await import(${JSON.stringify(storeUrl)})`,
    `const store = new SecretStore(${JSON.stringify(storeFile)}, '')`,
    'await store.init()',
    `await store.set({ name: 'stderr-key', value: 'Stderr9X', agent: 'other' })`,
  ].join('\n')
  const probe = join(dir, 'probe.mjs')
  await writeFile(
    probe,
    [
      `const { SecretStore } = await import(${JSON.stringify(storeUrl)})`,
      `const { installStderrRedaction } = await import(${JSON.stringify(redactUrl)})`,
      `import { spawnSync } from 'node:child_process'`,
      `const store = new SecretStore(${JSON.stringify(storeFile)}, '')`,
      'await store.init()',
      `spawnSync(process.execPath, ['--input-type=module', '-e', ${JSON.stringify(writer)}], { stdio: 'ignore' })`,
      'installStderrRedaction()',
      'process.stderr.write(`log line with Stderr9X inside\\n`)',
    ].join('\n'),
    'utf8',
  )
  const run = spawnSync(process.execPath, [probe], { encoding: 'utf8' })
  check(
    'stderr is filtered with a registry refreshed after another process wrote',
    String(run.stderr ?? '').includes('«redacted:stderr-key»') && !String(run.stderr ?? '').includes('Stderr9X'),
    String(run.stderr ?? run.stdout ?? '').slice(0, 300),
  )
  await rm(dir, { recursive: true, force: true })
}

/**
 * Every surface the server answers on: a tool result, stderr, the trace log,
 * the dashboard API, a resource read, a prompt, and the metadata of both
 * listings. Each is filtered by the same registry, including a value a second
 * process stored after this one booted.
 */
async function channelChecks() {
  const value = 'Chan9KeyZ'
  const stored = await call('secret_set', { name: 'channel-key', value, description: 'channel probe' })
  check(
    'the channel probe secret is stored without its value',
    !stored.isError && stored.json?.length === value.length && !stored.text.includes(value),
    stored.text.slice(0, 250),
  )

  await call('memory_set', { key: 'channels/note', value: `the key is ${value} here` })
  const noteRead = await client.readResource({ uri: `agentenv://memory/${encodeURIComponent('channels/note')}` })
  const noteText = noteRead.contents.map((part) => String(part.text ?? '')).join('\n')
  check(
    'resources/read redacts a stored secret',
    noteText.includes('«redacted:channel-key»') && !noteText.includes(value),
    noteText.slice(0, 300),
  )

  const skill = await call('skill_create', {
    name: 'Channel probe',
    description: `uses ${value} before the call`,
    instructions: `Step one: use ${value}, never print it.`,
  })
  const slug = skill.json?.skill?.slug ?? 'channel-probe'
  const skillRead = await client.readResource({ uri: `agentenv://skills/${encodeURIComponent(slug)}` })
  const skillText = skillRead.contents.map((part) => String(part.text ?? '')).join('\n')
  check(
    'resources/read redacts a stored secret inside a skill',
    !skill.isError && skillText.includes('«redacted:channel-key»') && !skillText.includes(value),
    skillText.slice(0, 300),
  )

  const listed = JSON.stringify(await client.listResources())
  check(
    'resources/list redacts a secret in a description',
    listed.includes('«redacted:channel-key»') && !listed.includes(value),
    listed.slice(0, 400),
  )

  const briefing = JSON.stringify(await client.getPrompt({ name: 'briefing', arguments: { focus: 'channels' } }))
  check(
    'prompts/get redacts a stored secret',
    briefing.includes('«redacted:channel-key»') && !briefing.includes(value),
    briefing.slice(0, 400),
  )

  const traceWrite = await call('trace_record', { name: 'channel-check', status: 'ok', note: `note ${value}` })
  const traceRead = await call('trace_query', { limit: 50 })
  check(
    'the trace log redacts a stored secret',
    !traceWrite.isError && traceRead.text.includes('«redacted:channel-key»') && !traceRead.text.includes(value),
    traceRead.text.slice(0, 300),
  )

  // The listings carry metadata this server writes itself. A secret that
  // collides with that text proves the listing is filtered rather than trusted.
  const collide = await call('secret_set', { name: 'collide', value: 'briefing', description: 'collides with the prompt name' })
  const promptList = JSON.stringify(await client.listPrompts())
  check(
    'prompts/list metadata is filtered like every other channel',
    !collide.isError && promptList.includes('«redacted:collide»') && !promptList.includes('briefing'),
    promptList.slice(0, 300),
  )
  await call('secret_remove', { name: 'collide' })
  const promptListAgain = JSON.stringify(await client.listPrompts())
  check('removing the colliding secret restores the prompt metadata', promptListAgain.includes('briefing'), promptListAgain.slice(0, 200))

  // A second process stores the value and the note after this one booted, so
  // only a refreshed registry can stop the reads below from returning it.
  const other = await openAlt()
  // Distinct from the dashboard's own external probe: two names for one value
  // would make the marker below ambiguous.
  const externalValue = 'Outs1deK'
  const externalSecret = await other.call('secret_set', { name: 'external-key', value: externalValue, description: 'another process' })
  const externalNote = await other.call('memory_set', { key: 'channels/external', value: `the key is ${externalValue} here` })
  const externalSkill = await other.call('skill_create', {
    name: 'External probe',
    description: `uses ${externalValue} before the call`,
    instructions: `Step one: use ${externalValue}, never print it.`,
  })
  await other.close()

  const externalRead = await client.readResource({ uri: `agentenv://memory/${encodeURIComponent('channels/external')}` })
  const externalText = externalRead.contents.map((part) => String(part.text ?? '')).join('\n')
  check(
    'resources/read picks up a secret another process stored',
    !externalSecret.isError && !externalNote.isError && externalText.includes('«redacted:external-key»') && !externalText.includes(externalValue),
    externalText.slice(0, 300),
  )

  const externalList = JSON.stringify(await client.listResources())
  check(
    'resources/list picks up a secret another process stored',
    !externalSkill.isError && externalList.includes('«redacted:external-key»') && !externalList.includes(externalValue),
    externalList.slice(0, 400),
  )

  const externalBriefing = JSON.stringify(await client.getPrompt({ name: 'briefing', arguments: { focus: 'external' } }))
  check(
    'prompts/get picks up a secret another process stored',
    externalBriefing.includes('«redacted:external-key»') && !externalBriefing.includes(externalValue),
    externalBriefing.slice(0, 400),
  )

  const externalTool = await call('memory_get', { key: 'channels/external' })
  check(
    'a tool result picks up a secret another process stored',
    externalTool.text.includes('«redacted:external-key»') && !externalTool.text.includes(externalValue),
    externalTool.text.slice(0, 300),
  )

  const externalTraceWrite = await call('trace_record', { name: 'external-check', status: 'ok', note: `note ${externalValue}` })
  const externalTraceRead = await call('trace_query', { limit: 50 })
  check(
    'the trace log picks up a secret another process stored',
    !externalTraceWrite.isError &&
      externalTraceRead.text.includes('«redacted:external-key»') &&
      !externalTraceRead.text.includes(externalValue),
    externalTraceRead.text.slice(0, 300),
  )

  const stderrText = serverLog.join('')
  check(
    'nothing reaches the server stderr in the clear',
    stderrText.includes('ready |') && !stderrText.includes(value) && !stderrText.includes(externalValue),
    stderrText.slice(0, 300),
  )

  await stderrChannelCheck()
}

async function dashboardChecks() {
  uiProcess = spawn(process.execPath, [serverEntry, '--ui', '--port', '0'], {
    cwd: dirname(serverEntry),
    env: {
      ...process.env,
      AGENT_ENV_HOME: home,
      AGENT_ENV_WORKSPACE_DIR: workspace,
      AGENT_ENV_SANDBOX_DIR: sandbox,
      AGENT_ENV_UI_TOKEN: adminToken,
      AGENT_ENV_DOCKER: fakeDocker.command,
      AGENT_ENV_BROWSER: browserCommand,
    },
    stdio: ['ignore', 'pipe', 'pipe'],
  })
  const uiOutput = collectOutput(uiProcess)
  const base = (await waitForMatch(uiOutput, /(http:\/\/127\.0\.0\.1:\d+)/))[1]
  const adminHeaders = { authorization: `Bearer ${adminToken}`, 'content-type': 'application/json' }

  const page = await fetch(`${base}/`)
  const pageHtml = await page.text()
  check(
    'dashboard serves the console page with an Apps tab',
    page.status === 200 && pageHtml.includes('agent-env console') && pageHtml.includes('data-view="apps"'),
    `status ${page.status}`,
  )

  const unauthorised = await fetch(`${base}/api/overview`)
  check('dashboard API rejects a request without a token', unauthorised.status === 401, `status ${unauthorised.status}`)

  const capsAnonymous = await fetch(`${base}/api/capabilities`)
  check('the capabilities API rejects a request without a token', capsAnonymous.status === 401, `status ${capsAnonymous.status}`)
  const capsResponse = await fetch(`${base}/api/capabilities`, { headers: adminHeaders })
  const caps = await capsResponse.json()
  check(
    'the capabilities API reports the browser, Docker and toolchain',
    capsResponse.status === 200 && caps.browser?.available === true && caps.docker?.available === true && caps.tools?.some((tool) => tool.name === 'node' && tool.available),
    JSON.stringify({ browser: caps.browser, docker: caps.docker }).slice(0, 300),
  )
  check('the Overview page names the toolchain', pageHtml.includes('Toolchain') && pageHtml.includes('/api/capabilities'), 'page does not mention capabilities')

  const overviewResponse = await fetch(`${base}/api/overview`, { headers: adminHeaders })
  const overview = await overviewResponse.json()
  check(
    'dashboard overview counts the session data',
    overviewResponse.status === 200 && overview.counts?.memory >= 1 && overview.counts?.toolCalls >= 1,
    JSON.stringify(overview.counts ?? overview),
  )

  const mintedResponse = await fetch(`${base}/api/tokens`, {
    method: 'POST',
    headers: adminHeaders,
    body: JSON.stringify({ label: 'smoke-ui', scopes: ['traces:write', 'handovers:write'], expiresInDays: 7 }),
  })
  const minted = await mintedResponse.json()
  check(
    'dashboard mints an agent token',
    mintedResponse.status === 201 && /^aenv_[0-9a-f]{8}_[0-9a-f]{32}$/.test(minted.token ?? ''),
    JSON.stringify(minted).slice(0, 200),
  )

  const agentHeaders = { authorization: `Bearer ${minted.token}`, 'content-type': 'application/json' }
  const postedTrace = await fetch(`${base}/api/traces`, {
    method: 'POST',
    headers: agentHeaders,
    body: JSON.stringify({ sessionId: 's_dashboard', name: 'ui-check', status: 'ok', durationMs: 12 }),
  })
  check('agent token can post a trace', postedTrace.status === 201, `status ${postedTrace.status}`)

  const forbidden = await fetch(`${base}/api/tokens`, { headers: agentHeaders })
  check('agent token cannot manage tokens', forbidden.status === 403, `status ${forbidden.status}`)

  const postedHandover = await fetch(`${base}/api/handovers`, {
    method: 'POST',
    headers: agentHeaders,
    body: JSON.stringify({ sessionId: 's_dashboard', title: 'Dashboard handover', summary: 'posted over http', done: ['trace'], next: ['review'] }),
  })
  check('agent token can write a handover', postedHandover.status === 201, `status ${postedHandover.status}`)

  const analysisResponse = await fetch(`${base}/api/analysis`, { headers: adminHeaders })
  const analysis = await analysisResponse.json()
  check(
    'analysis aggregates the recorded calls and explains them',
    analysisResponse.status === 200 && analysis.totals?.calls >= 1 && Array.isArray(analysis.insights) && analysis.insights.length > 0,
    JSON.stringify(analysis.totals ?? analysis).slice(0, 200),
  )
  check('analysis reports handover coverage', analysis.handovers?.covered >= 1, JSON.stringify(analysis.handovers))
  check(
    'analysis reports estimated output tokens per tool',
    analysis.totals?.tokens > 0 && analysis.tools?.some((tool) => typeof tool.tokens === 'number' && tool.tokens > 0),
    JSON.stringify(analysis.totals ?? {}).slice(0, 240),
  )

  const handoversResponse = await fetch(`${base}/api/handovers`, { headers: adminHeaders })
  const handovers = await handoversResponse.json()
  check('handovers are listed over http', handoversResponse.status === 200 && handovers.count >= 1, JSON.stringify(handovers).slice(0, 200))

  const memoryResponse = await fetch(`${base}/api/memory`, { headers: adminHeaders })
  const memoryList = await memoryResponse.json()
  check('memory is listed over http', memoryResponse.status === 200 && memoryList.count >= 1, JSON.stringify(memoryList).slice(0, 200))
  check(
    'the dashboard shows which agent wrote each shared note',
    memoryList.items?.some((item) => item.key === 'team/decision' && item.authors?.includes('planner') && item.authors?.includes('reviewer')),
    JSON.stringify(memoryList.items?.find((item) => item.key === 'team/decision') ?? memoryList).slice(0, 250),
  )

  const assistCatalogResponse = await fetch(`${base}/api/assist`, { headers: adminHeaders })
  const assistCatalog = await assistCatalogResponse.json()
  check(
    'the assist API lists all five tools and says whether a model is available',
    assistCatalogResponse.status === 200 &&
      Array.isArray(assistCatalog.tools) &&
      assistCatalog.tools.length === 5 &&
      assistCatalog.tools.every((tool) => typeof tool.name === 'string' && Array.isArray(tool.fields) && typeof tool.local === 'string') &&
      typeof assistCatalog.model_mode === 'boolean',
    JSON.stringify(assistCatalog).slice(0, 260),
  )

  const assistFilesResponse = await fetch(`${base}/api/assist/files`, { headers: adminHeaders })
  const assistFiles = await assistFilesResponse.json()
  check(
    'the assist API lists workspace files for the picker',
    assistFilesResponse.status === 200 && Array.isArray(assistFiles.files) && assistFiles.files.includes('assist-fixture/app.js') && assistFiles.root === workspace,
    JSON.stringify(assistFiles.files ?? assistFiles).slice(0, 220),
  )

  const assistRunResponse = await fetch(`${base}/api/assist/ai_summarize`, {
    method: 'POST',
    headers: adminHeaders,
    body: JSON.stringify({
      text: 'The build runs on every push. The build runs the type check first. A failure stops the build before it publishes anything.',
      max_points: 2,
    }),
  })
  const assistRun = await assistRunResponse.json()
  check(
    'the dashboard runs an assist tool in local mode through the same handler',
    assistRunResponse.status === 200 && assistRun.tool === 'ai_summarize' && assistRun.mode === 'local' && assistRun.points?.length === 2,
    JSON.stringify(assistRun).slice(0, 280),
  )

  const assistErrorResponse = await fetch(`${base}/api/assist/explain_error`, {
    method: 'POST',
    headers: adminHeaders,
    body: JSON.stringify({ text: 'TypeError: x is not a function\n    at main (src/app.js:1:1)\nProcess completed with exit code 1' }),
  })
  const assistError = await assistErrorResponse.json()
  check(
    'the dashboard explains an error locally without any provider',
    assistErrorResponse.status === 200 && assistError.mode === 'local' && assistError.signal?.error?.type === 'TypeError' && assistError.causes?.length >= 1,
    JSON.stringify(assistError).slice(0, 280),
  )

  const assistChangelogResponse = await fetch(`${base}/api/assist/changelog_draft`, {
    method: 'POST',
    headers: adminHeaders,
    body: JSON.stringify({ cwd: 'release-fixture', from: 'HEAD', to: 'HEAD' }),
  })
  const assistChangelog = await assistChangelogResponse.json()
  check(
    'the dashboard drafts release notes from the same git handler',
    assistChangelogResponse.status === 200 && assistChangelog.counts?.commits === 0 && /No commits in range/.test(assistChangelog.markdown ?? ''),
    JSON.stringify(assistChangelog).slice(0, 240),
  )

  const assistBadTool = await fetch(`${base}/api/assist/no_such_tool`, { method: 'POST', headers: adminHeaders, body: '{}' })
  const assistBadToolBody = await assistBadTool.json()
  check(
    'the assist API names an unknown tool instead of guessing',
    assistBadTool.status === 400 && /No assist tool/.test(assistBadToolBody.error ?? ''),
    `status ${assistBadTool.status}`,
  )
  check('the console page has an Assist tab', pageHtml.includes('data-view="assist"'), 'no assist tab in the page')

  const health = await fetch(`${base}/api/health`)
  check('dashboard health endpoint answers without a token', health.status === 200)

  const appsAnonymous = await fetch(`${base}/api/apps`)
  check('the apps API rejects a request without a token', appsAnonymous.status === 401, `status ${appsAnonymous.status}`)

  const appsResponse = await fetch(`${base}/api/apps`, { headers: adminHeaders })
  const apps = await appsResponse.json()
  check(
    'the apps API lists what is hosted, with live status',
    appsResponse.status === 200 && apps.engine?.available === true && apps.apps?.length >= 2 && apps.apps.every((app) => typeof app.status === 'string'),
    JSON.stringify(apps).slice(0, 300),
  )

  const appLogsResponse = await fetch(`${base}/api/apps/dashboard-app/logs?tail=20`, { headers: adminHeaders })
  const appLogs = await appLogsResponse.json()
  check('the apps API returns container logs', appLogsResponse.status === 200 && /listening/.test(appLogs.logs ?? ''), JSON.stringify(appLogs).slice(0, 200))

  const readerResponse = await fetch(`${base}/api/tokens`, {
    method: 'POST',
    headers: adminHeaders,
    body: JSON.stringify({ label: 'apps-reader', scopes: ['apps:read'] }),
  })
  const reader = await readerResponse.json()
  const readerHeaders = { authorization: `Bearer ${reader.token}`, 'content-type': 'application/json' }
  const readerList = await fetch(`${base}/api/apps`, { headers: readerHeaders })
  check('an apps:read token can list apps', readerList.status === 200, `status ${readerList.status}`)
  const readerStop = await fetch(`${base}/api/apps/dashboard-app/stop`, { method: 'POST', headers: readerHeaders })
  check('an apps:read token cannot stop an app', readerStop.status === 403, `status ${readerStop.status}`)

  const adminStop = await fetch(`${base}/api/apps/dashboard-app/stop`, { method: 'POST', headers: adminHeaders })
  const stoppedApp = await adminStop.json()
  check('the console can stop an app', adminStop.status === 200 && stoppedApp.app?.status === 'stopped', JSON.stringify(stoppedApp).slice(0, 200))
  const adminStart = await fetch(`${base}/api/apps/dashboard-app/start`, { method: 'POST', headers: adminHeaders })
  const startedApp = await adminStart.json()
  check('the console can start it again', adminStart.status === 200 && startedApp.app?.status === 'running', JSON.stringify(startedApp).slice(0, 200))

  // --- tasks over http ---
  const tasksResponse = await fetch(`${base}/api/tasks`, { headers: adminHeaders })
  const tasksJson = await tasksResponse.json()
  check(
    'the console lists the shared plan',
    tasksResponse.status === 200 && tasksJson?.counts?.total >= 1 && Array.isArray(tasksJson.tasks) && tasksJson.file?.endsWith('tasks.json'),
    JSON.stringify(tasksJson?.counts),
  )

  const planTask = tasksJson.tasks?.[0]
  const movedTask = await fetch(`${base}/api/tasks/${encodeURIComponent(planTask.id)}`, {
    method: 'POST',
    headers: adminHeaders,
    body: JSON.stringify({ status: 'done' }),
  })
  const movedTaskJson = await movedTask.json()
  check('an admin moves a task from the console', movedTask.status === 200 && movedTaskJson.task?.status === 'done', JSON.stringify(movedTaskJson).slice(0, 250))

  const anonymousTasks = await fetch(`${base}/api/tasks`)
  check('the tasks API needs a token', anonymousTasks.status === 401, String(anonymousTasks.status))

  const agentMovedTask = await fetch(`${base}/api/tasks/${encodeURIComponent(planTask.id)}`, {
    method: 'POST',
    headers: agentHeaders,
    body: JSON.stringify({ status: 'todo' }),
  })
  check('an agent token cannot move a task from the console', agentMovedTask.status === 403, String(agentMovedTask.status))

  const addedTask = await fetch(`${base}/api/tasks`, {
    method: 'POST',
    headers: adminHeaders,
    body: JSON.stringify({ title: 'Added from the console', note: 'ui check' }),
  })
  const addedTaskJson = await addedTask.json()
  check(
    'an admin adds a task from the console',
    addedTask.status === 201 && addedTaskJson.task?.title === 'Added from the console' && addedTaskJson.counts?.open >= 1,
    JSON.stringify(addedTaskJson).slice(0, 250),
  )

  const agentAddsTask = await fetch(`${base}/api/tasks`, { method: 'POST', headers: agentHeaders, body: JSON.stringify({ title: 'nope' }) })
  check('an agent token cannot add a task from the console', agentAddsTask.status === 403, String(agentAddsTask.status))

  // The lease column: who holds the task and how long is left. The claim and
  // release buttons post to the same store call the tools use, so a console
  // claim blocks an agent, and the column's data is whatever the next
  // GET /api/tasks returns — which is what the page re-reads after a click.
  check(
    'the Tasks tab renders a lease column with claim and release actions',
    pageHtml.includes('<th>lease</th>') && pageHtml.includes('data-action="claim-task"') && pageHtml.includes('data-action="release-task"'),
    'the page carries no lease column or no claim/release buttons',
  )

  const leaseTaskId = encodeURIComponent(addedTaskJson.task?.id)
  const claimedTask = await fetch(`${base}/api/tasks/${leaseTaskId}/claim`, {
    method: 'POST',
    headers: adminHeaders,
    body: JSON.stringify({ ttl_minutes: 5 }),
  })
  const claimedTaskJson = await claimedTask.json()
  check(
    'an admin claims a task from the console and the lease names the holder and the time left',
    claimedTask.status === 200 &&
      claimedTaskJson.status === 'claimed' &&
      claimedTaskJson.task?.status === 'doing' &&
      claimedTaskJson.lease?.owner === 'dashboard:AGENT_ENV_UI_TOKEN' &&
      claimedTaskJson.lease?.active === true &&
      claimedTaskJson.lease?.secondsLeft > 0 &&
      claimedTaskJson.lease?.secondsLeft <= 300,
    JSON.stringify(claimedTaskJson).slice(0, 300),
  )

  const relistedTasks = await fetch(`${base}/api/tasks`, { headers: adminHeaders }).then((response) => response.json())
  const relistedLease = relistedTasks.tasks?.find((task) => task.id === addedTaskJson.task?.id)?.lease
  check(
    'the refreshed plan lists that lease, so the column updates after the click',
    relistedLease?.owner === 'dashboard:AGENT_ENV_UI_TOKEN' && relistedLease?.active === true && relistedLease?.secondsLeft > 0,
    JSON.stringify(relistedLease).slice(0, 250),
  )

  const otherAdminResponse = await fetch(`${base}/api/tokens`, {
    method: 'POST',
    headers: adminHeaders,
    body: JSON.stringify({ label: 'smoke-admin-2', role: 'admin' }),
  })
  const otherAdmin = await otherAdminResponse.json()
  const otherAdminHeaders = { authorization: `Bearer ${otherAdmin.token}`, 'content-type': 'application/json' }
  const contestedClaim = await fetch(`${base}/api/tasks/${leaseTaskId}/claim`, {
    method: 'POST',
    headers: otherAdminHeaders,
    body: JSON.stringify({ ttl_minutes: 5 }),
  })
  const contestedClaimJson = await contestedClaim.json()
  check(
    'a second console admin cannot break a live lease and is told who holds it',
    contestedClaim.status === 409 && /leased by dashboard:AGENT_ENV_UI_TOKEN/.test(contestedClaimJson.error ?? ''),
    `status ${contestedClaim.status}: ${JSON.stringify(contestedClaimJson).slice(0, 200)}`,
  )

  const agentClaimsTask = await fetch(`${base}/api/tasks/${leaseTaskId}/claim`, {
    method: 'POST',
    headers: agentHeaders,
    body: JSON.stringify({ ttl_minutes: 5 }),
  })
  check('an agent token cannot claim a task from the console', agentClaimsTask.status === 403, String(agentClaimsTask.status))

  const releasedLease = await fetch(`${base}/api/tasks/${leaseTaskId}/release`, {
    method: 'POST',
    headers: adminHeaders,
    body: JSON.stringify({}),
  })
  const releasedLeaseJson = await releasedLease.json()
  const afterRelease = await fetch(`${base}/api/tasks`, { headers: adminHeaders }).then((response) => response.json())
  const afterReleaseTask = afterRelease.tasks?.find((task) => task.id === addedTaskJson.task?.id)
  check(
    'releasing from the console clears the lease and the refreshed column shows nobody holding it',
    releasedLease.status === 200 && releasedLeaseJson.released === true && releasedLeaseJson.task?.lease === null && afterReleaseTask?.lease === null,
    JSON.stringify(releasedLeaseJson).slice(0, 250),
  )

  const removedTask = await fetch(`${base}/api/tasks/${encodeURIComponent(addedTaskJson.task?.id)}`, { method: 'DELETE', headers: adminHeaders })
  const removedTaskJson = await removedTask.json()
  check(
    'an admin removes a task from the console',
    removedTask.status === 200 && removedTaskJson.removed === true && removedTaskJson.title === 'Added from the console',
    JSON.stringify(removedTaskJson).slice(0, 250),
  )

  // --- secrets over http ---
  const secretValue = 'sk-live-HTTP-5e1d9b73'
  const anonSecrets = await fetch(`${base}/api/secrets`)
  check('the secrets API needs a token', anonSecrets.status === 401, String(anonSecrets.status))

  const readerMinted = await fetch(`${base}/api/tokens`, {
    method: 'POST',
    headers: adminHeaders,
    body: JSON.stringify({ label: 'smoke-reader', scopes: ['memory:read'], expiresInDays: 1 }),
  }).then((response) => response.json())
  const secretReaderHeaders = { authorization: `Bearer ${readerMinted.token}`, 'content-type': 'application/json' }

  const agentCreatesSecret = await fetch(`${base}/api/secrets`, {
    method: 'POST',
    headers: agentHeaders,
    body: JSON.stringify({ name: 'ui-token', value: secretValue }),
  })
  check('an agent token cannot store a secret', agentCreatesSecret.status === 403, String(agentCreatesSecret.status))

  const createdSecret = await fetch(`${base}/api/secrets`, {
    method: 'POST',
    headers: adminHeaders,
    body: JSON.stringify({ name: 'ui-token', value: secretValue, description: 'from the console' }),
  })
  const createdSecretJson = await createdSecret.json()
  check(
    'an admin stores a secret from the console without echoing it',
    createdSecret.status === 201 && createdSecretJson.length === secretValue.length && !JSON.stringify(createdSecretJson).includes(secretValue),
    JSON.stringify(createdSecretJson).slice(0, 250),
  )

  const listedSecrets = await fetch(`${base}/api/secrets`, { headers: secretReaderHeaders })
  const listedSecretsText = await listedSecrets.text()
  check(
    'memory:read lists secret metadata, never a value',
    listedSecrets.status === 200 && listedSecretsText.includes('ui-token') && listedSecretsText.includes('from the console') && !listedSecretsText.includes(secretValue),
    listedSecretsText.slice(0, 300),
  )

  const deleteAsAgent = await fetch(`${base}/api/secrets/ui-token`, { method: 'DELETE', headers: agentHeaders })
  check('an agent token cannot delete a secret', deleteAsAgent.status === 403, String(deleteAsAgent.status))

  const postedSecretTrace = await fetch(`${base}/api/traces`, {
    method: 'POST',
    headers: agentHeaders,
    body: JSON.stringify({ sessionId: 's_secrets', name: 'leak-check', status: 'ok', note: secretValue }),
  })
  check('a trace carrying the value can be posted', postedSecretTrace.status === 201, String(postedSecretTrace.status))

  const tracesWithSecret = await fetch(`${base}/api/traces?limit=50`, { headers: adminHeaders })
  const tracesWithSecretText = await tracesWithSecret.text()
  check(
    'the traces API shows a redaction marker, not the value',
    tracesWithSecretText.includes('«redacted:ui-token»') && !tracesWithSecretText.includes(secretValue),
    tracesWithSecretText.slice(0, 300),
  )

  const minValue = 'Zx9Qw2Er'
  const minSecret = await fetch(`${base}/api/secrets`, {
    method: 'POST',
    headers: adminHeaders,
    body: JSON.stringify({ name: 'api-min', value: minValue, description: 'exactly eight characters' }),
  })
  const minSecretJson = await minSecret.json()
  check(
    'the API accepts a value at the minimum length without echoing it',
    minSecret.status === 201 && minSecretJson.length === 8 && !JSON.stringify(minSecretJson).includes(minValue),
    JSON.stringify(minSecretJson).slice(0, 250),
  )

  const tooShortApi = await fetch(`${base}/api/secrets`, {
    method: 'POST',
    headers: adminHeaders,
    body: JSON.stringify({ name: 'api-short', value: 'abc123' }),
  })
  const tooShortApiText = await tooShortApi.text()
  check(
    'the API refuses a value below the minimum with the rule',
    tooShortApi.status === 400 && /at least 8/.test(tooShortApiText) && !tooShortApiText.includes('abc123'),
    `${tooShortApi.status} ${tooShortApiText.slice(0, 250)}`,
  )

  const postedMinTrace = await fetch(`${base}/api/traces`, {
    method: 'POST',
    headers: adminHeaders,
    body: JSON.stringify({ sessionId: 's_secrets', name: 'min-check', status: 'ok', note: minValue }),
  })
  check('a trace carrying the minimum-length value can be posted', postedMinTrace.status === 201, String(postedMinTrace.status))
  const minTracesText = await (await fetch(`${base}/api/traces?limit=50`, { headers: adminHeaders })).text()
  check(
    'the traces API redacts a minimum-length value',
    minTracesText.includes('«redacted:api-min»') && !minTracesText.includes(minValue),
    minTracesText.slice(0, 300),
  )
  const minListed = await (await fetch(`${base}/api/secrets`, { headers: secretReaderHeaders })).text()
  check(
    'the secrets API lists the minimum-length secret without its value',
    minListed.includes('api-min') && minListed.includes('exactly eight characters') && !minListed.includes(minValue),
    minListed.slice(0, 300),
  )
  const deletedMin = await fetch(`${base}/api/secrets/api-min`, { method: 'DELETE', headers: adminHeaders })
  check('the minimum-length secret can be deleted from the console', deletedMin.status === 200, String(deletedMin.status))

  // A secret stored by another process after this server booted: the registry
  // has to pick it up, or the note posted below would come back in the clear.
  const externalValue = 'Ext3rnal9'
  const external = await openAlt({ AGENT_ENV_HOME: home })
  const externalCreated = await external.call('secret_set', { name: 'external-token', value: externalValue, description: 'stored by another process' })
  const externalNote = await external.call('memory_set', { key: 'channels/api', value: `the key is ${externalValue} here` })
  await external.close()
  const postedExternalTrace = await fetch(`${base}/api/traces`, {
    method: 'POST',
    headers: adminHeaders,
    body: JSON.stringify({ sessionId: 's_secrets', name: 'external-check', status: 'ok', note: externalValue }),
  })
  const externalTracesText = await (await fetch(`${base}/api/traces?limit=50`, { headers: adminHeaders })).text()
  check(
    'a secret stored by another process is redacted by the running console',
    !externalCreated.isError && postedExternalTrace.status === 201 && externalTracesText.includes('«redacted:external-token»') && !externalTracesText.includes(externalValue),
    externalTracesText.slice(0, 300),
  )

  const apiNote = await fetch(`${base}/api/memory/${encodeURIComponent('channels/api')}`, { headers: adminHeaders })
  const apiNoteText = await apiNote.text()
  check(
    'the dashboard API redacts a secret another process stored',
    !externalNote.isError && apiNote.status === 200 && apiNoteText.includes('«redacted:external-token»') && !apiNoteText.includes(externalValue),
    apiNoteText.slice(0, 300),
  )

  const deletedSecret = await fetch(`${base}/api/secrets/ui-token`, { method: 'DELETE', headers: adminHeaders })
  check('an admin deletes a secret from the console', deletedSecret.status === 200, String(deletedSecret.status))
}

try {
  await client.connect(transport)

  const { tools } = await client.listTools()
  const names = tools.map((tool) => tool.name)
  check(
    'tools listed, including the browser and the toolchain check',
    names.length >= 52 && names.includes('browser_open') && names.includes('browser_screenshot') && names.includes('env_check') && names.includes('usage_report') && names.includes('web_fetch') && names.includes('task_add'),
    `got ${names.length}: ${names.join(', ')}`,
  )
  for (const expected of [
    'memory_set',
    'skill_create',
    'fs_write',
    'sandbox_exec',
    'trace_record',
    'trace_query',
    'trace_analyze',
    'usage_report',
    'handover_save',
    'handover_list',
    'handover_read',
    'token_create',
    'token_list',
    'token_revoke',
    'app_deploy',
    'app_list',
    'app_logs',
    'app_control',
    'app_remove',
    'pages_deploy',
    'pages_list',
    'pages_remove',
    'env_overview',
    'web_fetch',
    'task_add',
    'task_update',
    'task_list',
    'task_remove',
    'task_claim',
    'task_release',
    'agent_inbox',
    'secret_set',
    'secret_list',
    'secret_remove',
    'http_request',
    'git_status',
    'git_diff',
    'git_log',
    'git_branch',
    'proc_start',
    'proc_list',
    'proc_logs',
    'proc_stop',
  ]) {
    check(`tool ${expected} present`, names.includes(expected))
  }

  const overview = await call('env_overview')
  check('env_overview works', !overview.isError && overview.json?.roots?.workspace === workspace, overview.text.slice(0, 200))
  check(
    'env_overview reports the session record',
    overview.json?.traces?.sessions >= 1 && overview.json?.handovers?.count === 0,
    JSON.stringify(overview.json?.traces ?? {}),
  )

  const saved = await call('memory_set', { key: 'project/stack', value: 'Bun + Vite + Hono; tests with vitest.', tags: ['project'] })
  check('memory_set', !saved.isError && saved.json?.key === 'project/stack', saved.text.slice(0, 200))

  const got = await call('memory_get', { key: 'project/stack' })
  check('memory_get returns the note', !got.isError && got.json?.value?.includes('vitest'), got.text.slice(0, 200))

  const appended = await call('memory_set', { key: 'project/stack', value: 'Deployed on Workers.', mode: 'append', tags: ['project'] })
  check('memory_set append keeps the old value', appended.json?.chars > 30, appended.text.slice(0, 200))

  const found = await call('memory_search', { query: 'workers' })
  check('memory_search finds it by value', !found.isError && found.json?.total === 1, found.text.slice(0, 200))

  const byTag = await call('memory_list', { tags: ['project'] })
  check('memory_list filters by tag', !byTag.isError && byTag.json?.total === 1, byTag.text.slice(0, 200))

  const missing = await call('memory_get', { key: 'does/not/exist' })
  check('memory_get on a missing key is an error with a hint', missing.isError && missing.text.includes('Error:'), missing.text.slice(0, 200))

  const skill = await call('skill_create', {
    name: 'release-checklist',
    description: 'How to cut and verify a release.',
    instructions: '# Release\n\n1. Run the tests.\n2. Tag the build.',
    files: { 'templates/notes.md': 'release notes template' },
  })
  check('skill_create', !skill.isError && skill.json?.status === 'created', skill.text.slice(0, 250))

  const skillList = await call('skill_list')
  check('skill_list', !skillList.isError && skillList.json?.count === 1, skillList.text.slice(0, 200))

  const read = await call('skill_read', { name: 'release-checklist' })
  check(
    'skill_read returns instructions and files',
    !read.isError && read.json?.instructions?.includes('Run the tests') && read.json?.files?.includes('templates/notes.md'),
    read.text.slice(0, 250),
  )

  const written = await call('fs_write', { path: 'notes/todo.md', content: 'alpha\nbeta\nGAMMA\n' })
  check('fs_write creates parent dirs', !written.isError && written.json?.bytes > 0, written.text.slice(0, 200))

  const fileRead = await call('fs_read', { path: 'notes/todo.md' })
  check('fs_read shows numbered lines', !fileRead.isError && fileRead.text.includes('3  GAMMA'), fileRead.text.slice(0, 200))

  const edited = await call('fs_edit', { path: 'notes/todo.md', find: 'beta', replace: 'beta (done)' })
  check('fs_edit replaces text', !edited.isError && edited.json?.replaced === 1, edited.text.slice(0, 200))

  const missed = await call('fs_edit', { path: 'notes/todo.md', find: 'nothing-like-this', replace: 'x' })
  check('fs_edit reports a missing anchor', missed.isError, missed.text.slice(0, 160))

  const grep = await call('fs_grep', { pattern: 'GAMMA' })
  check('fs_grep finds a line', !grep.isError && grep.json?.count === 1 && grep.json?.matches?.[0]?.line === 3, grep.text.slice(0, 200))

  const listed = await call('fs_list', { path: '.', depth: 3 })
  check('fs_list lists the tree', !listed.isError && listed.json?.count >= 2, listed.text.slice(0, 200))

  const escape = await call('fs_read', { path: '../../etc/passwd' })
  check('path escape is refused', escape.isError && escape.text.toLowerCase().includes('escapes'), escape.text.slice(0, 200))

  const exec = await call('sandbox_exec', { command: 'echo hello-from-sandbox && pwd' })
  check(
    'sandbox_exec runs and uses the sandbox as cwd',
    !exec.isError && exec.json?.exit_code === 0 && exec.json?.stdout?.includes('hello-from-sandbox') && exec.json?.cwd === sandbox,
    exec.text.slice(0, 300),
  )

  const failing = await call('sandbox_exec', { command: 'exit 7' })
  check('sandbox_exec reports exit codes', failing.json?.exit_code === 7, failing.text.slice(0, 200))

  const inWorkspace = await call('sandbox_exec', { command: 'ls', workdir: 'workspace' })
  check('sandbox_exec can run in the workspace', !inWorkspace.isError && inWorkspace.json?.stdout?.includes('notes'), inWorkspace.text.slice(0, 200))

  const blocked = await call('sandbox_exec', { command: 'sudo rm -rf /' })
  check('destructive commands are refused', blocked.isError && blocked.text.includes('Refusing'), blocked.text.slice(0, 200))

  // A host cancels a long tool call (Ctrl+C, its own timeout): the process
  // group must stop, not keep building after the agent has moved on.
  const progress = []
  client.setNotificationHandler('notifications/progress', (notification) => {
    if (notification.params?.progressToken === 'smoke-cancel') progress.push(notification.params)
  })
  const abort = new AbortController()
  const cancelStartedAt = Date.now()
  const longCall = client
    .callTool(
      { name: 'sandbox_exec', arguments: { command: 'echo $$ > cancel.pid; sleep 30' }, _meta: { progressToken: 'smoke-cancel' } },
      { signal: abort.signal },
    )
    .then((result) => ({ result }))
    .catch((error) => ({ error }))
  setTimeout(() => abort.abort(), 700)
  const cancelled = await longCall
  const cancelledMs = Date.now() - cancelStartedAt
  await new Promise((resolve) => setTimeout(resolve, 2_500))
  const cancelledPid = Number((await readFile(join(sandbox, 'cancel.pid'), 'utf8').catch(() => '')).trim())
  let cancelledAlive = true
  try {
    if (!Number.isInteger(cancelledPid) || cancelledPid <= 0) throw new Error('no pid')
    process.kill(cancelledPid, 0)
  } catch {
    cancelledAlive = false
  }
  check(
    'cancelling sandbox_exec kills the process group and reports progress',
    ('error' in cancelled || cancelled.result?.cancelled === true) &&
      !cancelledAlive &&
      cancelledMs < 15_000 &&
      progress.some((entry) => entry.message === 'started'),
    `error=${cancelled.error?.name ?? 'none'} pid=${cancelledPid} alive=${cancelledAlive} ms=${cancelledMs} progress=${JSON.stringify(progress).slice(0, 160)}`,
  )
  client.removeNotificationHandler('notifications/progress')

  const info = await call('sandbox_info')
  check('sandbox_info', !info.isError && info.json?.sandbox === sandbox, info.text.slice(0, 200))

  // --- traces ---
  const recordedStep = await call('trace_record', { name: 'smoke/external-step', status: 'ok', duration_ms: 42, note: 'recorded by the harness' })
  check('trace_record accepts a step', !recordedStep.isError && recordedStep.json?.recorded === true, recordedStep.text.slice(0, 200))

  const traced = await call('trace_query', { tool: 'memory_set' })
  check(
    'trace_query finds the calls the server recorded itself',
    !traced.isError && traced.json?.count >= 2 && traced.json?.events?.[0]?.tool === 'memory_set',
    traced.text.slice(0, 250),
  )

  const stepEvents = await call('trace_query', { kind: 'custom', limit: 5 })
  check('trace_query filters by kind', !stepEvents.isError && stepEvents.json?.count >= 1, stepEvents.text.slice(0, 200))

  const analysisTool = await call('trace_analyze', { limit: 500 })
  check(
    'trace_analyze aggregates the window',
    !analysisTool.isError &&
      analysisTool.json?.totals?.calls >= 10 &&
      analysisTool.json?.tools?.length >= 3 &&
      Array.isArray(analysisTool.json?.insights) &&
      analysisTool.json?.insights.length >= 3,
    JSON.stringify(analysisTool.json?.totals ?? analysisTool.text).slice(0, 250),
  )

  // --- handovers ---
  const handover = await call('handover_save', {
    title: 'Smoke run',
    summary: 'The harness exercised every tool group.',
    done: ['memory', 'files'],
    next: ['review the dashboard'],
    artifacts: ['scripts/smoke.mjs'],
  })
  check('handover_save creates one', !handover.isError && handover.json?.status === 'created', handover.text.slice(0, 250))

  const handoverAppend = await call('handover_save', {
    title: 'Smoke run',
    summary: 'Second pass appended.',
    next: ['ship it'],
    mode: 'append',
  })
  check(
    'handover_save append merges lists and summary',
    !handoverAppend.isError && handoverAppend.json?.status === 'updated' && handoverAppend.json?.counts?.next === 2,
    handoverAppend.text.slice(0, 250),
  )

  const handoverList = await call('handover_list')
  check('handover_list returns it', !handoverList.isError && handoverList.json?.count === 1, handoverList.text.slice(0, 200))

  const handoverRead = await call('handover_read', { id: handover.json?.id })
  check(
    'handover_read returns the merged handover',
    !handoverRead.isError && handoverRead.json?.done?.includes('memory') && handoverRead.json?.summary?.includes('Second pass'),
    handoverRead.text.slice(0, 250),
  )

  const handoverMissing = await call('handover_read', { id: 'nope' })
  check('handover_read on a miss is an error with a hint', handoverMissing.isError && handoverMissing.text.includes('Known handovers'), handoverMissing.text.slice(0, 200))

  // --- tokens ---
  const createdToken = await call('token_create', { label: 'smoke-bot', scopes: ['traces:read'] })
  check(
    'token_create returns a scoped secret once',
    !createdToken.isError && /^aenv_[0-9a-f]{8}_[0-9a-f]{32}$/.test(createdToken.json?.token ?? '') && createdToken.json?.scopes?.includes('traces:read'),
    createdToken.text.slice(0, 200),
  )

  const tokenList = await call('token_list')
  const tokenListText = tokenList.text
  check(
    'token_list never returns the secret or the hash',
    !tokenList.isError && tokenList.json?.count >= 1 && !tokenListText.includes(createdToken.json?.token ?? 'x') && !tokenListText.includes('"hash"'),
    tokenListText.slice(0, 200),
  )

  const revoked = await call('token_revoke', { id: createdToken.json?.id })
  check('token_revoke disables the token', !revoked.isError && revoked.json?.revoked === true, revoked.text.slice(0, 200))

  const revokedList = await call('token_list')
  check('revoked tokens are shown as inactive', revokedList.json?.active === 0, revokedList.text.slice(0, 200))

  const { resources } = await client.listResources()
  const uris = resources.map((resource) => resource.uri)
  check(
    'resources listed',
    uris.includes('agentenv://manual') && uris.includes('agentenv://setup') && uris.some((uri) => uri.startsWith('agentenv://memory/')),
    uris.join(', '),
  )

  const manual = await client.readResource({ uri: 'agentenv://manual' })
  check('manual resource readable', manual.contents.some((part) => String(part.text ?? '').includes('# agent-env manual')))

  const setupResource = await client.readResource({ uri: 'agentenv://setup' })
  const setupPart = setupResource.contents[0]
  const setupText = String(setupPart?.text ?? '')
  let setupRecipe = null
  try {
    setupRecipe = JSON.parse(setupText)
  } catch {
    setupRecipe = null
  }
  const setupAgain = await client.readResource({ uri: 'agentenv://setup' })
  const pkg = JSON.parse(await readFile(join(here, 'package.json'), 'utf8'))
  check(
    'agentenv://setup returns the shared recipe shape',
    setupPart?.mimeType === 'application/json' &&
      setupRecipe?.version === 1 &&
      setupRecipe?.server?.name === 'io.github.LukaszZAtos/agent-env' &&
      setupRecipe?.server?.version === pkg.version &&
      setupRecipe?.server?.endpoint === 'https://smoke.example/mcp?profile=gateway' &&
      setupRecipe?.server?.transport === 'streamable-http' &&
      setupRecipe?.auth?.type === 'oauth2' &&
      setupRecipe?.auth?.resource_metadata === 'https://smoke.example/.well-known/oauth-protected-resource' &&
      setupRecipe?.auth?.scope === 'mcp:call' &&
      setupRecipe?.auth?.adminByDefault === false &&
      setupRecipe?.profile?.recommended === 'gateway' &&
      setupRecipe?.resources?.setup === 'agentenv://setup' &&
      setupRecipe?.resources?.manual === 'agentenv://manual' &&
      Array.isArray(setupRecipe?.next) &&
      setupRecipe.next.length >= 3,
    setupText.slice(0, 300),
  )
  check(
    'agentenv://setup is deterministic and has no token',
    String(setupAgain.contents[0]?.text ?? '') === setupText &&
      !/aenv_[0-9a-f]{8}_[0-9a-f]{32}/.test(setupText) &&
      !/Bearer (?!<token>)[A-Za-z0-9._-]{8,}/.test(setupText),
    setupText.slice(0, 200),
  )

  const memoryResource = await client.readResource({ uri: `agentenv://memory/${encodeURIComponent('project/stack')}` })
  check('memory resource readable', memoryResource.contents.some((part) => String(part.text ?? '').includes('vitest')))

  const skillResource = await client.readResource({ uri: 'agentenv://skills/release-checklist' })
  check('skill resource readable', skillResource.contents.some((part) => String(part.text ?? '').includes('Run the tests')))

  const prompt = await client.getPrompt({ name: 'briefing', arguments: { goal: 'ship a release', focus: 'release' } })
  const promptText = prompt.messages.map((message) => (message.content?.type === 'text' ? message.content.text : '')).join('\n')
  check(
    'briefing prompt mentions skills, handovers and rules',
    promptText.includes('release-checklist') && promptText.includes('## Handovers') && promptText.includes('Working rules'),
    promptText.slice(0, 300),
  )

  await cliPipeChecks()
  await firstRunChecks()
  await firstSessionChecks()
  await toolFilterChecks()
  await appsChecks()
  await pagesChecks()
  await dnsChecks()
  await documentationChecks()
  await browserChecks()
  await aiChecks()
  await assistChecks()
  await sharedKnowledgeChecks()
  await sourcesChecks()
  await webChecks()
  await tasksChecks()
  await coordinationChecks()
  await gitChecks()
  await processChecks()
  await memoryRecallChecks()
  await secretChecks()
  await tokenChecks()
  await dashboardChecks()
  await channelChecks()
} catch (error) {
  failures.push(`FAIL harness threw: ${error instanceof Error ? (error.stack ?? error.message) : String(error)}`)
} finally {
  if (uiProcess) {
    uiProcess.kill('SIGTERM')
  }
  try {
    await client.close()
  } catch {
    /* already closed */
  }
  await rm(home, { recursive: true, force: true })
  await rm(fakeDocker.dir, { recursive: true, force: true })
  await rm(fakeBrowser.dir, { recursive: true, force: true })
}

/**
 * Every file that quotes the suite's own numbers back at it: the package README,
 * the pages under `docs/`, the repository README and the site's copy.
 */
async function docFiles() {
  const files = [join(here, 'README.md'), join(here, '..', 'README.md'), join(here, '..', 'src', 'content.ts')]
  for (const name of (await readdir(join(here, 'docs'))).sort()) {
    if (name.endsWith('.md')) files.push(join(here, 'docs', name))
  }
  return files
}

/**
 * The docs quote this suite's total in several places, and a hand-typed number
 * is wrong the moment a check is added. Reading it back from the files that
 * state it makes the run itself the judge: a new check the docs do not mention
 * fails here. The comparison holds for the configuration those files describe,
 * which is the one `npm test` runs; a live-engine run registers a different
 * total and says so.
 */
async function checkQuotedTotals(total) {
  const files = await docFiles()
  const quoted = []
  for (const file of files) {
    const text = await readFile(file, 'utf8')
    for (const match of text.matchAll(/(\d+)\s+end-to-end checks/gi)) {
      const line = text.slice(0, match.index).split('\n').length
      quoted.push({ value: Number(match[1]), where: `${file.replace(`${here}/`, '')}:${line}` })
    }
  }
  if (quoted.length === 0) {
    failures.push('FAIL no document quotes the end-to-end check count, so this run cannot be compared with the docs')
    return
  }
  // The quoted number describes the suite `npm test` runs, which drives the
  // stand-in browser. `AGENT_ENV_BROWSER` swaps that group for the live-engine
  // one and the two register different counts, so holding a live run to the
  // number the docs state for the other command would report the docs as wrong
  // when they are describing a command this run is not. The live path still has
  // to find a number quoted somewhere; the runs that use the documented
  // configuration are the ones that judge it.
  if (liveBrowser) {
    console.log(
      `  count      ${total} end-to-end checks against ${liveBrowser}, ${[...new Set(quoted.map((entry) => entry.value))].join(' and ')} quoted for the stand-in run`,
    )
    return
  }
  const wrong = quoted.filter((entry) => entry.value !== total)
  if (wrong.length > 0) {
    const stated = [...new Set(wrong.map((entry) => entry.value))].join(' and ')
    failures.push(
      `FAIL the docs quote ${stated} end-to-end checks, this run passed ${total} (${wrong.map((entry) => entry.where).join(', ')})`,
    )
    return
  }
  console.log(`  count      ${total} end-to-end checks, quoted the same in ${quoted.length} places`)
}

if (requireRealBrowser && !liveChecksRan) {
  failures.push(
    'FAIL SMOKE_REQUIRE_REAL_BROWSER is set but the live checks never ran, so browser_open and browser_screenshot were not proven on a real engine',
  )
}

/**
 * The docs also state what the tarball contains — its file count, its packed
 * size and its version — and those were the numbers a release could leave
 * stale without anything noticing (the root README once still named the
 * previous version's tarball). Packing here, with `--dry-run` so nothing is
 * written, compares the claim with the archive the same source produces. The
 * size is approximate in prose, so it gets a 10% band; the file count is exact.
 */
async function checkPackageFacts() {
  const version = JSON.parse(await readFile(join(here, 'package.json'), 'utf8')).version
  const files = await docFiles()
  const tarballNames = []
  const sizeClaims = []
  for (const file of files) {
    const text = await readFile(file, 'utf8')
    const short = file.replace(`${here}/`, '')
    for (const match of text.matchAll(/agent-env-mcp-server-(\d+\.\d+\.\d+)\.tgz/g)) {
      const line = text.slice(0, match.index).split('\n').length
      tarballNames.push({ stated: match[1], where: `${short}:${line}` })
    }
    for (const match of text.matchAll(/\((\d+) files, ~(\d+) kB\)/g)) {
      const line = text.slice(0, match.index).split('\n').length
      sizeClaims.push({ files: Number(match[1]), kB: Number(match[2]), where: `${short}:${line}` })
    }
  }
  for (const claim of tarballNames) {
    if (claim.stated !== version) {
      failures.push(`FAIL ${claim.where} names agent-env-mcp-server-${claim.stated}.tgz, but package.json says ${version}`)
    }
  }
  if (sizeClaims.length === 0) return
  let packed
  try {
    // `--ignore-scripts` stops prepack from running `tsc` and rewriting dist
    // while test:gate is spawning CLI processes from dist in parallel.
    const output = execFileSync('npm', ['pack', '--dry-run', '--json', '--ignore-scripts'], { cwd: here, encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] })
    const [entry] = JSON.parse(output)
    packed = { files: entry.entryCount ?? entry.files.length, bytes: entry.size }
  } catch (error) {
    failures.push(`FAIL the tarball could not be packed to check the documented package facts: ${error.message}`)
    return
  }
  for (const claim of sizeClaims) {
    const bytes = claim.kB * 1024
    if (claim.files !== packed.files) {
      failures.push(`FAIL ${claim.where} says the tarball holds ${claim.files} files; \`npm pack\` writes ${packed.files}`)
    }
    if (Math.abs(packed.bytes - bytes) > bytes * 0.1) {
      failures.push(
        `FAIL ${claim.where} says the tarball is ~${claim.kB} kB; \`npm pack\` writes ${Math.round(packed.bytes / 1024)} kB`,
      )
    }
  }
  console.log(`  package    ${packed.files} files, ${Math.round(packed.bytes / 1024)} kB packed, quoted the same in ${sizeClaims.length} place(s)`)
}

await checkQuotedTotals(notes.length)
await checkPackageFacts()

for (const line of notes) console.log(line)
for (const line of failures) console.log(line)
console.log(`\n${notes.length} passed, ${failures.length} failed`)

if (failures.length > 0) {
  if (serverLog.length > 0) {
    console.log('\n--- server stderr ---')
    console.log(serverLog.join('').trim())
  }
  process.exit(1)
}
