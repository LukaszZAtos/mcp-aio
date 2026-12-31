#!/usr/bin/env node
/**
 * R246 / T35: clean install smoke from a packed tarball, outside the checkout.
 *
 * The Rust/shell-style "does it work for a user" check: install the tgz into
 * an empty temporary directory (not the repository), start the package's own
 * bin over stdio, and compare tools/list with the installed registry:
 *
 *   - the installed package version (package.json) matches serverInfo.version;
 *   - TOOL_GROUPS in the installed dist has the documented count and the
 *     stdio tools/list exposes exactly the same tool names;
 *   - the standalone package exposes 88 tools in 22 groups (see
 *     agent-env-mcp-server/docs/tools.md and the root README). The full
 *     console server has 387 tools in 52 groups; it is not this tarball.
 *
 * The remote gateway check is optional and never fails the job: the public
 * endpoint currently needs OAuth/Bearer, and a deployed version may lag the
 * tarball. No secret is added or read for that check.
 *
 * Usage:
 *   node scripts/clean-install-smoke.mjs --tarball /abs/path/agent-env-mcp-server-0.2.0.tgz
 *   node scripts/clean-install-smoke.mjs /abs/path/agent-env-mcp-server-0.2.0.tgz --keep
 */
import { spawn, spawnSync } from 'node:child_process'
import { existsSync } from 'node:fs'
import { mkdtemp, readFile, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'

const EXPECTED = {
  tools: 88,
  groups: 22,
  gatewayTools: ['code_mode_exec', 'submit_feedback', 'tool_describe', 'tool_dispatch', 'tool_search'],
  remoteUrl: 'https://your-server.example/mcp?profile=gateway',
}

const args = process.argv.slice(2)
const keep = args.includes('--keep')
const tarballArg = args.find((arg) => !arg.startsWith('--'))
if (!tarballArg) {
  console.error('usage: node scripts/clean-install-smoke.mjs <tarball.tgz> [--keep]')
  process.exit(2)
}
const tarball = resolve(process.cwd(), tarballArg)
if (!existsSync(tarball)) {
  console.error(`tarball not found: ${tarball}`)
  process.exit(2)
}

const tempRoot = process.env.RUNNER_TEMP || tmpdir()
const workDir = await mkdtemp(join(tempRoot, 'install-smoke-'))
const failures = []
const warnings = []

function say(line = '') {
  console.log(line)
}
function ok(label, detail = '') {
  say(`ok   ${label}${detail ? ` -> ${detail}` : ''}`)
}
function fail(label, detail = '') {
  failures.push(`${label}${detail ? ` -> ${detail}` : ''}`)
  say(`FAIL ${label}${detail ? ` -> ${detail}` : ''}`)
}
function warn(label) {
  warnings.push(label)
  say(`WARN ${label}`)
}
function check(label, condition, detail = '') {
  if (condition) ok(label, detail)
  else fail(label, detail)
}
function cleanEnv(extra = {}) {
  const env = {}
  for (const [key, value] of Object.entries(process.env)) {
    if (!key.startsWith('AGENT_ENV_')) env[key] = value
  }
  return { ...env, ...extra }
}
function run(command, commandArgs, options = {}) {
  const result = spawnSync(command, commandArgs, { encoding: 'utf8', ...options })
  return { status: result.status, out: result.stdout ?? '', err: result.stderr ?? '' }
}

function parseMcpBody(body, contentType = '') {
  const trimmed = body.trim()
  if (!trimmed) return null
  if (contentType.includes('text/event-stream') || trimmed.startsWith('event:') || trimmed.startsWith('data:')) {
    for (const line of trimmed.split('\n')) {
      const value = line.startsWith('data:') ? line.slice(5).trim() : ''
      if (!value || value === '[DONE]') continue
      try {
        return JSON.parse(value)
      } catch {
        // try the next SSE data line
      }
    }
    return null
  }
  try {
    return JSON.parse(trimmed)
  } catch {
    return null
  }
}

async function stdioProbe(serverEntry, env) {
  const child = spawn(process.execPath, [serverEntry], { cwd: workDir, env, stdio: ['pipe', 'pipe', 'pipe'] })
  let buffer = ''
  let stderr = ''
  const replies = new Map()
  child.stderr.on('data', (chunk) => { stderr += String(chunk) })
  child.stdout.on('data', (chunk) => {
    buffer += String(chunk)
    let newline = buffer.indexOf('\n')
    while (newline !== -1) {
      const line = buffer.slice(0, newline).trim()
      buffer = buffer.slice(newline + 1)
      if (line.startsWith('{')) {
        try {
          const message = JSON.parse(line)
          if (message.id !== undefined) replies.set(message.id, message)
        } catch {
          // not a protocol message
        }
      }
      newline = buffer.indexOf('\n')
    }
  })
  const send = (message) => child.stdin.write(`${JSON.stringify(message)}\n`)
  const waitFor = async (id, timeoutMs = 25000) => {
    const deadline = Date.now() + timeoutMs
    while (!replies.has(id)) {
      if (Date.now() > deadline) throw new Error(`no reply to request ${id}; stderr: ${stderr.slice(-800)}`)
      await new Promise((done) => setTimeout(done, 50))
    }
    return replies.get(id)
  }
  try {
    send({
      jsonrpc: '2.0',
      id: 1,
      method: 'initialize',
      params: { protocolVersion: '2026-07-28', capabilities: {}, clientInfo: { name: 'clean-install-smoke', version: '1.0.0' } },
    })
    const init = await waitFor(1)
    send({ jsonrpc: '2.0', method: 'notifications/initialized' })
    send({ jsonrpc: '2.0', id: 2, method: 'tools/list', params: {} })
    const listed = await waitFor(2)
    return { init, tools: listed.result?.tools ?? [] }
  } finally {
    child.stdin.end()
    child.kill('SIGTERM')
  }
}

async function remoteProbe(localVersion) {
  const headers = { 'Content-Type': 'application/json', Accept: 'application/json, text/event-stream' }
  let initResponse
  try {
    initResponse = await fetch(EXPECTED.remoteUrl, {
      method: 'POST',
      headers,
      signal: AbortSignal.timeout(12000),
      body: JSON.stringify({
        jsonrpc: '2.0',
        id: 1,
        method: 'initialize',
        params: { protocolVersion: '2026-07-28', capabilities: {}, clientInfo: { name: 'clean-install-smoke', version: '1.0.0' } },
      }),
    })
  } catch (error) {
    warn(`remote gateway ${EXPECTED.remoteUrl} is not reachable without auth: ${error instanceof Error ? error.message : String(error)}`)
    return
  }
  if (initResponse.status === 401 || initResponse.status === 403) {
    warn(`remote gateway ${EXPECTED.remoteUrl} answers HTTP ${initResponse.status} without credentials; skipped (no secret used)`)
    return
  }
  if (!initResponse.ok) {
    warn(`remote gateway ${EXPECTED.remoteUrl} answers HTTP ${initResponse.status}; skipped`)
    return
  }
  const contentType = initResponse.headers.get('content-type') ?? ''
  const initMessage = parseMcpBody(await initResponse.text(), contentType)
  const remoteVersion = initMessage?.result?.serverInfo?.version
  if (remoteVersion === localVersion) {
    say(`info remote gateway version ${remoteVersion} matches the tarball`)
  } else {
    warn(`remote gateway version ${remoteVersion ?? 'unknown'} differs from the tarball ${localVersion}; external deployment may be older`)
  }
  const sessionId = initResponse.headers.get('mcp-session-id')
  const toolHeaders = { ...headers, ...(sessionId ? { 'Mcp-Session-Id': sessionId } : {}) }
  try {
    const listResponse = await fetch(EXPECTED.remoteUrl, {
      method: 'POST',
      headers: toolHeaders,
      signal: AbortSignal.timeout(12000),
      body: JSON.stringify({ jsonrpc: '2.0', id: 2, method: 'tools/list', params: {} }),
    })
    if (!listResponse.ok) {
      warn(`remote gateway tools/list answers HTTP ${listResponse.status}; skipped`)
      return
    }
    const message = parseMcpBody(await listResponse.text(), listResponse.headers.get('content-type') ?? '')
    const names = (message?.result?.tools ?? []).map((tool) => tool.name).sort()
    if (names.length === 5 && JSON.stringify(names) === JSON.stringify(EXPECTED.gatewayTools)) {
      say(`info remote gateway profile=gateway lists 5 entries: ${names.join(', ')}`)
    } else {
      warn(`remote gateway profile=gateway returned ${names.length} entries (${names.join(', ') || 'none'}); expected 5 gateway entries`)
    }
  } catch (error) {
    warn(`remote gateway tools/list failed: ${error instanceof Error ? error.message : String(error)}`)
  }
}

try {
  say(`tarball: ${tarball}`)
  say(`workdir: ${workDir} (outside the checkout)`)
  const env = cleanEnv()

  // 1. Install into the empty working directory; npm only sees the tgz.
  const install = run('npm', ['install', '--no-audit', '--no-fund', '--no-save', tarball], { cwd: workDir, env })
  check('npm install of the tarball exits 0 outside the checkout', install.status === 0, install.status === 0 ? '' : install.err.slice(-800))
  if (install.status !== 0) throw new Error('install failed')

  const packageDir = join(workDir, 'node_modules', 'agent-env-mcp-server')
  const installedPkg = JSON.parse(await readFile(join(packageDir, 'package.json'), 'utf8'))
  const version = String(installedPkg.version ?? '')
  check('installed package.json has a version', /^\d+\.\d+\.\d+/.test(version), version)
  const binRelative = installedPkg.bin?.['agent-env-mcp'] ?? 'dist/index.js'
  const serverEntry = join(packageDir, binRelative)
  check('installed bin exists', existsSync(serverEntry), serverEntry)

  // 2. Expected counts come from the installed registry (dist/tools/env.js).
  const registryModule = await import(pathToFileURL(join(packageDir, 'dist', 'tools', 'env.js')).href)
  const registryGroups = registryModule.TOOL_GROUPS ?? []
  const registryNames = [...new Set(registryGroups.flatMap((entry) => entry.tools))].sort()
  check('installed registry group count is the documented standalone count', registryGroups.length === EXPECTED.groups, `${registryGroups.length} groups (expected ${EXPECTED.groups})`)
  check('installed registry tool count is the documented standalone count', registryNames.length === EXPECTED.tools, `${registryNames.length} tools (expected ${EXPECTED.tools})`)

  // 3. Real stdio client against the installed copy, clean home.
  const stdio = await stdioProbe(serverEntry, cleanEnv({ AGENT_ENV_HOME: join(workDir, 'home') }))
  const serverInfo = stdio.init?.result?.serverInfo ?? {}
  const listedNames = (stdio.tools ?? []).map((tool) => tool.name).sort()
  check('serverInfo.version matches the tarball package.json', serverInfo.version === version, `${serverInfo.version ?? 'missing'} vs ${version}`)
  check('tools/list returns the full installed registry', listedNames.length === EXPECTED.tools, `${listedNames.length} tools (expected ${EXPECTED.tools})`)
  check('tools/list tool names equal the installed registry names', JSON.stringify(listedNames) === JSON.stringify(registryNames), listedNames.length === registryNames.length ? 'names match' : `listed ${listedNames.length} vs registry ${registryNames.length}`)
  check('serverInfo.name is agent-env', serverInfo.name === 'agent-env', String(serverInfo.name ?? 'missing'))

  // 4. Remote gateway: optional warning only; no secret.
  await remoteProbe(version)

  if (failures.length > 0) {
    say(`\nclean install smoke FAILED (${failures.length} failure(s))`)
    for (const item of failures) say(`  - ${item}`)
    process.exitCode = 1
  } else {
    say(`\nclean install smoke OK: ${EXPECTED.tools} tools in ${EXPECTED.groups} groups, version ${version}, outside the checkout`)
  }
  if (warnings.length > 0) say(`warnings: ${warnings.length} (remote checks do not fail the job)`)
} catch (error) {
  fail('clean install smoke threw', error instanceof Error ? error.message : String(error))
  process.exitCode = 1
} finally {
  if (keep) say(`kept: ${workDir}`)
  else await rm(workDir, { recursive: true, force: true })
}
