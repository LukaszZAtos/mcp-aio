#!/usr/bin/env node
/**
 * R400: zero-config clean-machine proof.
 *
 * Runs the whole first-run promise in a throwaway root:
 *   1. a fresh empty HOME with every inherited AGENT_ENV_* variable stripped;
 *   2. the console runtime packed from the built dist-server/ output into a
 *      local tarball (the same runtime layout as console/Dockerfile) and
 *      installed into a clean directory from that tarball (no new dependency);
 *      both the tarball and the installed package contain
 *      `dist-server/skills/mcp-aio/SKILL.md` matching the repository skill;
 *   3. with no host config present, `setup --print --json` detects no host and
 *      the installed MCP server still starts, completes `initialize`, returns
 *      385 tools in 52 groups, serves the Agent Skill over MCP (`skills/list`
 *      lists `mcp-aio`, `skills/get` returns its manifest with the repository
 *      SHA-256 and `resources/read` returns the exact repository bytes), saves
 *      a memory note and finds it with search, and creates `.agent-env` in the
 *      new home without a manual step;
 *   4. after fake host config folders are placed in that home, detection
 *      reports every config-file host with one reason per host, and
 *      `setup --host <host> --scope user --json` reports whether setup has a
 *      write plan for each of the 20 matrix hosts (no host CLI is required).
 *
 * Text mode prints OK/FAIL lines and a SUMMARY line. `--json` sends the OK
 * lines to stderr and prints one JSON summary object to stdout. Any failed
 * step exits non-zero. All work happens under one temporary folder, removed at
 * the end unless --keep is passed.
 *
 * Usage:
 *   node console/scripts/clean-machine.mjs [--json] [--keep]
 */
import { spawn, spawnSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { existsSync } from 'node:fs'
import { cp, mkdir, mkdtemp, readdir, readFile, realpath, rm, stat, symlink, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { basename, dirname, join, relative, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

const REPO_ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..', '..')
const CONSOLE_DIR = join(REPO_ROOT, 'console')
const EXPECTED_TOOLS = 384
const EXPECTED_GROUPS = 52
const MEMORY_KEY = 'clean-machine/zero-config'
const MEMORY_VALUE = 'clean home zero-config memory probe'
const MEMORY_QUERY = 'clean home zero-config memory probe'
const SKILL_NAME = 'mcp-aio'
const SKILL_URI = 'skill://mcp-aio/mcp-aio/SKILL.md'
const SKILL_REL_PATH = 'dist-server/skills/mcp-aio/SKILL.md'
const SKILL_REPO_PATH = join(REPO_ROOT, '.agents', 'skills', 'mcp-aio', 'SKILL.md')
const HOSTS = [
  'claude-code',
  'codex',
  'cursor',
  'vscode',
  'windsurf',
  'gemini-cli',
  'copilot-cli',
  'goose',
  'inspector',
  'claude-desktop',
  'zed',
  'continue',
  'hermes',
  'kiro',
  'openclaw',
  'opencode',
  'antigravity',
  'grok-build',
  'postman',
  'microsoft-365-copilot',
]
// Matrix hosts that read a config file or config folder. Postman and
// Microsoft 365 Copilot have no local MCP config file and stay manual.
const CONFIG_HOSTS = [
  'claude-code',
  'codex',
  'cursor',
  'vscode',
  'windsurf',
  'gemini-cli',
  'copilot-cli',
  'goose',
  'inspector',
  'claude-desktop',
  'zed',
  'continue',
  'hermes',
  'kiro',
  'openclaw',
  'opencode',
  'antigravity',
  'grok-build',
]
const FAKE_CONFIGS = {
  'claude-code': ['.claude.json', '{}\n'],
  codex: ['.codex/config.toml', ''],
  cursor: ['.cursor/mcp.json', '{"mcpServers":{}}\n'],
  vscode: ['.config/Code/User/mcp.json', '{"servers":{}}\n'],
  windsurf: ['.config/devin/mcp_config.json', '{"mcpServers":{}}\n'],
  'gemini-cli': ['.gemini/settings.json', '{}\n'],
  'copilot-cli': ['.copilot/mcp-config.json', '{}\n'],
  goose: ['.config/goose/config.yaml', 'extensions:\n  other:\n    type: streamable_http\n    uri: "https://example.invalid/mcp"\n'],
  inspector: ['.mcp-inspector/mcp.json', '{"mcpServers":{}}\n'],
  'claude-desktop': ['.config/Claude/claude_desktop_config.json', '{}\n'],
  zed: ['.config/zed/settings.json', '{}\n'],
  continue: ['.continue/config.json', '{}\n'],
  hermes: ['.hermes/config.yaml', 'mcp_servers:\n  other:\n    url: https://example.invalid/mcp\n'],
  kiro: ['.kiro/settings/mcp.json', '{"mcpServers":{}}\n'],
  openclaw: ['.openclaw/openclaw.json', '{}\n'],
  opencode: ['.config/opencode/opencode.json', '{}\n'],
  antigravity: ['.gemini/config/mcp_config.json', '{}\n'],
  'grok-build': ['.grok/config.toml', ''],
}
// These six setup plans use the host CLI command instead of a direct file
// merge; the clean home has no host CLIs, so the plan names the missing command.
const CLI_PLAN_HOSTS = new Set(['claude-code', 'vscode', 'gemini-cli', 'copilot-cli', 'openclaw', 'opencode'])
const HOST_LOCATION_ENV = [
  'XDG_CONFIG_HOME',
  'CODEX_HOME',
  'COPILOT_HOME',
  'GROK_HOME',
  'DEVEN_CONFIG',
  'WINDSURF_CONFIG',
  'MCP_CATALOG_PATH',
  'OPENCLAW_CONFIG_PATH',
  'OPENCLAW_HOME',
  'OPENCLAW_STATE_DIR',
  'OPENCLAW_PROFILE',
  'ANTIGRAVITY_CONFIG',
  'APPDATA',
  'LOCALAPPDATA',
  'PORT',
  'NODE_OPTIONS',
  'NODE_COMPILE_CACHE',
]

const argv = process.argv.slice(2)
const jsonMode = argv.includes('--json')
const keep = argv.includes('--keep')
const inheritedAgentEnv = Object.keys(process.env).filter((key) => key.startsWith('AGENT_ENV_'))

const failures = []
const checks = []
const lines = []
function line(text) {
  lines.push(text)
  if (jsonMode) console.error(text)
  else console.log(text)
}
function pass(label, detail) {
  checks.push({ label, ok: true, detail })
  line(`OK ${label}: ${detail}`)
}
function fail(scope, reason) {
  const clean = String(reason).replace(/\s+/g, ' ').trim().slice(0, 600)
  failures.push(`${scope}: ${clean}`)
  checks.push({ label: scope, ok: false, detail: clean })
  line(`FAIL ${scope}: ${clean}`)
}
function stripAnsi(text) {
  return String(text ?? '').replace(/\x1b\[[0-9;]*[A-Za-z]/g, '')
}
function run(command, args, options = {}) {
  const result = spawnSync(command, args, {
    encoding: 'utf8',
    timeout: options.timeout ?? 120_000,
    maxBuffer: 32 * 1024 * 1024,
    ...options,
  })
  return {
    status: result.status ?? 1,
    out: result.stdout ?? '',
    err: result.stderr ?? '',
    error: result.error,
  }
}
function reasonOf(result) {
  const combined = stripAnsi(`${result.err}\n${result.out}`)
    .split(/\r?\n/)
    .map((item) => item.trim())
    .filter(Boolean)
  return (
    combined.find((item) => /ERR!|error|failed|not found|E404/i.test(item)) ??
    combined[0] ??
    `exit ${result.status}`
  ).slice(0, 300)
}
function cleanNpmEnv(home, root) {
  const env = {}
  for (const [key, value] of Object.entries(process.env)) {
    if (key.startsWith('AGENT_ENV_')) continue
    if (HOST_LOCATION_ENV.includes(key)) continue
    if (key === 'HOME' || key === 'USERPROFILE' || key === 'TMPDIR' || key === 'TEMP' || key === 'TMP') continue
    env[key] = value
  }
  const temp = join(root, 'tmp')
  return {
    ...env,
    HOME: home,
    USERPROFILE: home,
    TMPDIR: temp,
    TEMP: temp,
    TMP: temp,
    npm_config_cache: join(root, 'npm-cache'),
    npm_config_update_notifier: 'false',
    npm_config_fund: 'false',
    npm_config_audit: 'false',
    NO_COLOR: '1',
  }
}
function runtimeEnv(home, binDir, tempDir) {
  // A deliberately small environment: no AGENT_ENV_* variable and no host
  // location override can leak from the machine running the proof.
  const env = {}
  for (const [key, value] of Object.entries(process.env)) {
    if (key.startsWith('AGENT_ENV_')) continue
    if (HOST_LOCATION_ENV.includes(key)) continue
    if (['HOME', 'USERPROFILE', 'PATH', 'Path', 'TMPDIR', 'TEMP', 'TMP'].includes(key)) continue
    if (key === 'NODE_PATH' || key === 'npm_config_prefix') continue
    if (process.platform === 'win32' && !['SystemRoot', 'WINDIR', 'ComSpec', 'PATHEXT'].includes(key)) continue
    env[key] = value
  }
  return {
    ...env,
    HOME: home,
    USERPROFILE: home,
    PATH: binDir,
    Path: binDir,
    TMPDIR: tempDir,
    TEMP: tempDir,
    TMP: tempDir,
    LANG: env.LANG || 'C.UTF-8',
    NO_COLOR: '1',
  }
}
function parseJson(text, label) {
  const raw = stripAnsi(text).trim()
  const objectStart = raw.indexOf('{')
  const arrayStart = raw.indexOf('[')
  const candidates = [objectStart, arrayStart].filter((index) => index >= 0)
  if (!candidates.length) throw new Error(`${label} printed no JSON: ${raw.slice(0, 160)}`)
  const start = Math.min(...candidates)
  const open = raw[start]
  const close = open === '{' ? '}' : ']'
  let depth = 0
  let inString = false
  let escaped = false
  let end = -1
  // npm can append notices after its JSON; take the first complete JSON value.
  for (let index = start; index < raw.length; index += 1) {
    const char = raw[index]
    if (inString) {
      if (escaped) escaped = false
      else if (char === '\\') escaped = true
      else if (char === '"') inString = false
      continue
    }
    if (char === '"') inString = true
    else if (char === open) depth += 1
    else if (char === close) {
      depth -= 1
      if (depth === 0) {
        end = index
        break
      }
    }
  }
  if (end < 0) throw new Error(`${label} printed incomplete JSON: ${raw.slice(0, 160)}`)
  try {
    return JSON.parse(raw.slice(start, end + 1))
  } catch (error) {
    throw new Error(`${label} printed invalid JSON (${error.message}): ${raw.slice(0, 160)}`)
  }
}
async function listFiles(dir, base = dir, output = []) {
  for (const entry of await readdir(dir, { withFileTypes: true })) {
    const full = join(dir, entry.name)
    if (entry.isDirectory()) await listFiles(full, base, output)
    else output.push(relative(base, full))
  }
  return output
}
function textOfToolResult(result) {
  if (!result || typeof result !== 'object') return ''
  return (result.content ?? [])
    .filter((item) => item.type === 'text')
    .map((item) => item.text)
    .join('\n')
}

function startMcp(entry, home, env) {
  const child = spawn(process.execPath, [entry], { cwd: home, env, stdio: ['pipe', 'pipe', 'pipe'] })
  let buffer = ''
  let stderr = ''
  let exited = false
  let exitDetail = ''
  const pending = new Map()
  let nextId = 1
  const finishPending = (error) => {
    for (const item of pending.values()) {
      clearTimeout(item.timer)
      item.reject(error)
    }
    pending.clear()
  }
  child.stdout.setEncoding('utf8')
  child.stdout.on('data', (chunk) => {
    buffer += chunk
    let index
    while ((index = buffer.indexOf('\n')) >= 0) {
      const raw = buffer.slice(0, index).trim()
      buffer = buffer.slice(index + 1)
      if (!raw) continue
      let message
      try {
        message = JSON.parse(raw)
      } catch {
        continue
      }
      if (message.id !== undefined && pending.has(message.id)) {
        const item = pending.get(message.id)
        pending.delete(message.id)
        clearTimeout(item.timer)
        if (message.error) item.reject(new Error(`${message.error.code ?? 'error'}: ${message.error.message ?? 'MCP error'}`))
        else item.resolve(message.result)
      }
    }
  })
  child.stderr.setEncoding('utf8')
  child.stderr.on('data', (chunk) => {
    stderr = `${stderr}${chunk}`.slice(-12_000)
  })
  child.on('error', (error) => {
    exited = true
    exitDetail = error.message
    finishPending(error)
  })
  child.on('exit', (code, signal) => {
    exited = true
    exitDetail = `code ${code ?? 'none'}, signal ${signal ?? 'none'}`
    finishPending(new Error(`server exited (${exitDetail}) before answering; stderr: ${stderr.slice(-500)}`))
  })
  const write = (message) => {
    if (exited) throw new Error(`server already exited (${exitDetail})`)
    child.stdin.write(`${JSON.stringify(message)}\n`)
  }
  const request = (method, params = {}, timeout = 45_000) =>
    new Promise((resolvePromise, rejectPromise) => {
      if (exited) {
        rejectPromise(new Error(`server already exited (${exitDetail})`))
        return
      }
      const id = nextId
      nextId += 1
      const timer = setTimeout(() => {
        pending.delete(id)
        rejectPromise(new Error(`timed out waiting for ${method}`))
      }, timeout)
      timer.unref?.()
      pending.set(id, { resolve: resolvePromise, reject: rejectPromise, timer })
      try {
        write({ jsonrpc: '2.0', id, method, params })
      } catch (error) {
        clearTimeout(timer)
        pending.delete(id)
        rejectPromise(error)
      }
    })
  const notify = (method, params = {}) => write({ jsonrpc: '2.0', method, params })
  const close = async () => {
    try {
      child.stdin.end()
    } catch {
      // stdin may already be closed.
    }
    if (exited) return
    child.kill('SIGTERM')
    await new Promise((done) => {
      const timer = setTimeout(() => {
        try {
          child.kill('SIGKILL')
        } catch {
          // already gone
        }
        done()
      }, 3000)
      timer.unref?.()
      child.once('exit', () => {
        clearTimeout(timer)
        done()
      })
    })
  }
  return { request, notify, close, stderr: () => stderr, exited: () => exited, exitDetail: () => exitDetail }
}

async function main() {
  const root = await mkdtemp(join(tmpdir(), 'mcp-aio-clean-machine-'))
  const home = join(root, 'home')
  const installDir = join(root, 'install')
  const stageDir = join(root, 'package')
  const binDir = join(root, 'bin')
  const tempDir = join(root, 'tmp')
  const stateDir = join(home, '.agent-env')
  const summary = {
    ok: false,
    generatedAt: new Date().toISOString(),
    environment: {
      homeKind: 'fresh empty temporary HOME',
      inheritedAgentEnvKeysStripped: inheritedAgentEnv.length,
      runtimeAgentEnvKeys: 0,
      allPathsUnderTemp: true,
    },
    package: null,
    mcp: null,
    memory: null,
    state: null,
    skill: null,
    hosts: null,
    checks,
    failures,
    passed: 0,
    failed: 0,
    temp: null,
  }
  const npmEnv = cleanNpmEnv(home, root)
  const env = runtimeEnv(home, binDir, tempDir)
  let client = null
  let passedCount = 0
  try {
    for (const dir of [home, installDir, stageDir, binDir, tempDir, join(root, 'npm-cache')]) {
      await mkdir(dir, { recursive: true })
    }
    // A PATH with only Node: no fake host CLI can be detected from the runner.
    const nodeLink = join(binDir, basename(process.execPath))
    try {
      await symlink(process.execPath, nodeLink)
    } catch {
      await cp(process.execPath, nodeLink)
    }
    const runtimeAgentEnv = Object.keys(env).filter((key) => key.startsWith('AGENT_ENV_'))
    const initialHomeEntries = await readdir(home)
    if (inheritedAgentEnv.length) {
      pass('env', `fresh HOME; stripped ${inheritedAgentEnv.length} inherited AGENT_ENV_* variable(s) (${inheritedAgentEnv.join(', ')}); runtime env has ${runtimeAgentEnv.length} AGENT_ENV_* variables; all paths under ${root}`)
    } else {
      pass('env', `fresh HOME; no AGENT_ENV_* variables were inherited; runtime env has ${runtimeAgentEnv.length} AGENT_ENV_* variables; all paths under ${root}`)
    }
    summary.environment.inheritedAgentEnvKeysStripped = inheritedAgentEnv.length
    summary.environment.runtimeAgentEnvKeys = runtimeAgentEnv.length
    if (runtimeAgentEnv.length !== 0) fail('env', `runtime env still has AGENT_ENV_* variables: ${runtimeAgentEnv.join(', ')}`)
    if (initialHomeEntries.length !== 0) fail('env', `new HOME is not empty: ${initialHomeEntries.join(', ')}`)

    // 1. Build the console runtime if missing, then pack it as a local tarball
    // and install that tarball into the clean directory.
    const consoleManifest = JSON.parse(await readFile(join(CONSOLE_DIR, 'package.json'), 'utf8'))
    const repoStdio = join(CONSOLE_DIR, 'dist-server', 'stdio.mjs')
    if (!existsSync(repoStdio)) {
      if (!existsSync(join(CONSOLE_DIR, 'node_modules'))) {
        throw new Error(`missing ${repoStdio}; run npm ci and npm run build:server in console/ first`)
      }
      const build = run('npm', ['run', 'build:server'], { cwd: CONSOLE_DIR, env: npmEnv, timeout: 240_000 })
      if (build.status !== 0 || !existsSync(repoStdio)) {
        throw new Error(`console runtime build failed: ${reasonOf(build)}`)
      }
    }
    await cp(join(CONSOLE_DIR, 'dist-server'), join(stageDir, 'dist-server'), {
      recursive: true,
      filter: (source) => !source.endsWith('.map'),
    })
    if (existsSync(join(CONSOLE_DIR, 'bin'))) {
      await cp(join(CONSOLE_DIR, 'bin'), join(stageDir, 'bin'), { recursive: true })
    }
    if (existsSync(join(REPO_ROOT, 'release-public-keys.json'))) {
      await cp(join(REPO_ROOT, 'release-public-keys.json'), join(stageDir, 'release-public-keys.json'))
    }
    const stageManifest = {
      name: consoleManifest.name,
      version: consoleManifest.version,
      private: true,
      type: 'module',
      description: 'Runtime bundle of the MCP-AIO console, packed for the clean-machine proof.',
      bin: { 'mcp-aio-console': 'dist-server/stdio.mjs' },
      files: ['dist-server', 'bin', 'release-public-keys.json'],
      engines: consoleManifest.engines,
    }
    await writeFile(join(stageDir, 'package.json'), `${JSON.stringify(stageManifest, null, 2)}\n`)
    const pack = run('npm', ['pack', '--json', '--pack-destination', root], {
      cwd: stageDir,
      env: npmEnv,
      timeout: 240_000,
    })
    let packed
    try {
      packed = parseJson(pack.out, 'npm pack')
    } catch (error) {
      throw new Error(`could not pack the clean-machine tarball: ${error.message}; ${reasonOf(pack)}`)
    }
    const packInfo = Array.isArray(packed) ? packed[0] : packed
    const tarball = join(root, packInfo.filename)
    if (pack.status !== 0 || !packInfo?.filename || !existsSync(tarball)) {
      throw new Error(`npm pack did not produce a tarball: ${reasonOf(pack)}`)
    }
    const init = run('npm', ['init', '-y'], { cwd: installDir, env: npmEnv, timeout: 60_000 })
    if (init.status !== 0) throw new Error(`npm init failed in the clean install folder: ${reasonOf(init)}`)
    const install = run('npm', ['install', '--silent', '--no-audit', '--no-fund', tarball], {
      cwd: installDir,
      env: npmEnv,
      timeout: 240_000,
    })
    if (install.status !== 0) throw new Error(`tarball install failed: ${reasonOf(install)}`)
    const installedPackage = join(installDir, 'node_modules', consoleManifest.name)
    const installedEntry = join(installedPackage, 'dist-server', 'stdio.mjs')
    const installedManifestPath = join(installedPackage, 'package.json')
    if (!existsSync(installedEntry) || !existsSync(installedManifestPath)) {
      throw new Error(`tarball install did not create ${installedEntry}`)
    }
    const installedManifest = JSON.parse(await readFile(installedManifestPath, 'utf8'))
    const installedReal = await realpath(installedEntry)
    const installReal = await realpath(installDir)
    if (!installedReal.startsWith(`${installReal}/`) && installedReal !== installReal) {
      throw new Error(`installed entry is outside the clean install folder: ${installedReal}`)
    }
    if (installedManifest.version !== consoleManifest.version) {
      throw new Error(`installed tarball version ${installedManifest.version} differs from console ${consoleManifest.version}`)
    }
    summary.package = {
      tarball: packInfo.filename,
      files: packInfo.files?.length ?? null,
      packedBytes: packInfo.size ?? null,
      unpackedBytes: packInfo.unpackedSize ?? null,
      installedName: installedManifest.name,
      installedVersion: installedManifest.version,
      installedFromTarball: true,
    }
    pass('package', `${packInfo.filename} (${packInfo.files?.length ?? '?'} files, ${Math.round((packInfo.size ?? 0) / 1024)} kB) installed as ${installedManifest.name}@${installedManifest.version} from the tarball; entry is inside the clean install folder`)

    // The built package must contain the repository Agent Skill at the documented path.
    const repoSkillBytes = await readFile(SKILL_REPO_PATH)
    const skillSha256 = createHash('sha256').update(repoSkillBytes).digest('hex')
    const packedPaths = (Array.isArray(packInfo.files) ? packInfo.files : [])
      .map((file) => (typeof file === 'string' ? file : file?.path))
      .filter(Boolean)
    const tarballHasSkill = packedPaths.includes(SKILL_REL_PATH)
    const installedSkillPath = join(installedPackage, ...SKILL_REL_PATH.split('/'))
    const installedSkillBytes = existsSync(installedSkillPath) ? await readFile(installedSkillPath) : null
    const installedSkillMatches = Boolean(installedSkillBytes) && installedSkillBytes.equals(repoSkillBytes)
    const distSkillPath = join(CONSOLE_DIR, ...SKILL_REL_PATH.split('/'))
    const distSkillBytes = existsSync(distSkillPath) ? await readFile(distSkillPath) : null
    const distSkillMatches = Boolean(distSkillBytes) && distSkillBytes.equals(repoSkillBytes)
    summary.skill = {
      name: SKILL_NAME,
      uri: SKILL_URI,
      path: SKILL_REL_PATH,
      repoFile: '.agents/skills/mcp-aio/SKILL.md',
      sha256: skillSha256,
      bytes: repoSkillBytes.length,
      distFileMatches: distSkillMatches,
      tarballHasFile: tarballHasSkill,
      installedFileMatches: installedSkillMatches,
      listed: false,
      getMatches: false,
      readMatches: false,
      readSha256: null,
      readBytes: null,
    }
    if (tarballHasSkill && installedSkillMatches && distSkillMatches) {
      pass('skill package', `tarball and installed package contain ${SKILL_REL_PATH} (${repoSkillBytes.length} bytes, sha256=${skillSha256}) and match the repository skill`)
    } else {
      fail('skill package', `expected ${SKILL_REL_PATH} in console dist-server, tarball and installed package with sha256=${skillSha256}; dist=${distSkillMatches} tarball=${tarballHasSkill} installed=${installedSkillMatches}`)
    }

    const cli = (args, timeout = 60_000) =>
      run(process.execPath, [installedReal, ...args], { cwd: home, env, timeout })

    // 2. With no host config present: detection reports none, and the server
    // still starts and completes the full MCP/memory/state path.
    const emptyDetectResult = cli(['setup', '--print', '--json'])
    const emptyDetect = parseJson(emptyDetectResult.out, 'setup --print --json (empty home)')
    const emptyHosts = {
      status: emptyDetectResult.status,
      detected: emptyDetect.host ?? null,
      detectedHost: emptyDetect.detectedHost ?? null,
      candidates: Array.isArray(emptyDetect.candidates) ? emptyDetect.candidates.length : null,
      notes: emptyDetect.notes ?? [],
      stillStarts: false,
    }
    summary.hosts = { nonePresent: emptyHosts, fakeConfigsPresent: null }
    if (
      emptyDetectResult.status === 0 &&
      emptyHosts.detected === null &&
      emptyHosts.detectedHost === null &&
      emptyHosts.candidates === HOSTS.length &&
      emptyHosts.notes.some((note) => /No host was detected/i.test(note))
    ) {
      pass('hosts none present', `setup detected no host; listed ${emptyHosts.candidates} candidates and wrote nothing`)
    } else {
      fail('hosts none present', `expected no host and ${HOSTS.length} candidates; got host=${JSON.stringify(emptyHosts.detected)} candidates=${emptyHosts.candidates} status=${emptyDetectResult.status}: ${reasonOf(emptyDetectResult)}`)
    }
    const afterEmptyDetect = await readdir(home)
    if (afterEmptyDetect.length !== 0) fail('hosts none present', `detection wrote into the empty home: ${afterEmptyDetect.join(', ')}`)

    client = startMcp(installedReal, home, env)
    const initResult = await client.request('initialize', {
      protocolVersion: '2025-06-18',
      capabilities: {},
      clientInfo: { name: 'clean-machine-proof', version: '1.0.0' },
    })
    const serverInfo = initResult?.serverInfo ?? {}
    const protocolVersion = initResult?.protocolVersion ?? null
    if (serverInfo.name && serverInfo.version && protocolVersion) {
      pass('mcp initialize', `handshake completed: server=${serverInfo.name} version=${serverInfo.version} protocol=${protocolVersion}`)
    } else {
      fail('mcp initialize', `handshake response is missing serverInfo/protocolVersion: ${JSON.stringify(initResult).slice(0, 240)}`)
    }
    client.notify('notifications/initialized', {})
    emptyHosts.stillStarts = Boolean(serverInfo.name && serverInfo.version && protocolVersion)

    // The Agent Skill must arrive through the server path on the clean install.
    try {
      const skillList = await client.request('skills/list', {})
      const entries = Array.isArray(skillList?.skills) ? skillList.skills : []
      const listed = entries.find((item) => item?.frontmatter?.name === SKILL_NAME && item?.uri === SKILL_URI)
      summary.skill.listed = Boolean(listed)
      if (listed) {
        pass('skills/list', `skills/list lists ${SKILL_NAME} at ${SKILL_URI} (${entries.length} published skills)`)
      } else {
        fail('skills/list', `skills/list did not list ${SKILL_NAME} at ${SKILL_URI}: ${JSON.stringify(entries.map((item) => item?.frontmatter?.name ?? item?.uri)).slice(0, 240)}`)
      }
    } catch (error) {
      fail('skills/list', error instanceof Error ? error.message : String(error))
    }
    try {
      const getResult = await client.request('skills/get', { uri: SKILL_URI })
      const entry = getResult?.skill ?? null
      const resource = Array.isArray(entry?.resources)
        ? entry.resources.find((item) => item?.uri === SKILL_URI)
        : null
      const expectedDigest = `sha256:${skillSha256}`
      const getOk =
        entry?.uri === SKILL_URI &&
        entry?.frontmatter?.name === SKILL_NAME &&
        resource?.digest === expectedDigest &&
        resource?.size === repoSkillBytes.length
      summary.skill.getMatches = Boolean(getOk)
      summary.skill.getDigest = resource?.digest ?? null
      summary.skill.getSize = resource?.size ?? null
      if (getOk) {
        pass('skills/get', `skills/get returned ${SKILL_URI} with digest=${expectedDigest} size=${repoSkillBytes.length} (matches repository SHA-256)`)
      } else {
        fail('skills/get', `skills/get mismatch: uri=${entry?.uri ?? 'missing'} name=${entry?.frontmatter?.name ?? 'missing'} digest=${resource?.digest ?? 'missing'} size=${resource?.size ?? 'missing'} expected=${expectedDigest}/${repoSkillBytes.length}`)
      }
    } catch (error) {
      fail('skills/get', error instanceof Error ? error.message : String(error))
    }
    try {
      const readResult = await client.request('resources/read', { uri: SKILL_URI })
      const contents = Array.isArray(readResult?.contents) ? readResult.contents : []
      const content = contents[0] ?? null
      const readBytes = typeof content?.text === 'string' ? Buffer.from(content.text, 'utf8') : null
      const readSha = readBytes ? createHash('sha256').update(readBytes).digest('hex') : null
      const readOk =
        Boolean(readBytes) &&
        readBytes.equals(repoSkillBytes) &&
        readSha === skillSha256 &&
        contents.length === 1 &&
        content.uri === SKILL_URI &&
        content.mimeType === 'text/markdown'
      summary.skill.readMatches = readOk
      summary.skill.readSha256 = readSha
      summary.skill.readBytes = readBytes?.length ?? null
      if (readOk) {
        pass('resources/read', `resources/read returned exact bytes for ${SKILL_URI} (${readBytes.length} bytes, sha256=${skillSha256}, mime=${content.mimeType})`)
      } else {
        fail('resources/read', `resources/read mismatch: uri=${content?.uri ?? 'missing'} mime=${content?.mimeType ?? 'missing'} bytes=${readBytes?.length ?? 'missing'} sha256=${readSha ?? 'missing'} expected=${repoSkillBytes.length}/${skillSha256}`)
      }
    } catch (error) {
      fail('resources/read', error instanceof Error ? error.message : String(error))
    }

    const toolsResult = await client.request('tools/list', {})
    const tools = Array.isArray(toolsResult?.tools) ? toolsResult.tools : []
    const overviewResult = await client.request('tools/call', { name: 'env_overview', arguments: {} })
    const overviewText = textOfToolResult(overviewResult)
    let overview = null
    try {
      overview = JSON.parse(overviewText)
    } catch {
      overview = null
    }
    const toolGroups = Array.isArray(overview?.toolGroups) ? overview.toolGroups : []
    const groupedTools = toolGroups.reduce((sum, entry) => sum + (Array.isArray(entry.tools) ? entry.tools.length : 0), 0)
    const manualSetup = overview?.manualSetup && typeof overview.manualSetup === 'object' ? overview.manualSetup : {}
    const manualSetupHosts = Object.keys(manualSetup).sort()
    const rootsHome = typeof overview?.roots?.home === 'string' ? resolve(overview.roots.home) : null
    const rootsWorkspace = typeof overview?.roots?.workspace === 'string' ? resolve(overview.roots.workspace) : null
    summary.mcp = {
      server: serverInfo.name ?? null,
      version: serverInfo.version ?? null,
      protocolVersion,
      tools: tools.length,
      groups: toolGroups.length,
      groupedTools,
      fullProfileTools: tools.length,
      manualSetupHosts,
    }
    if (tools.length === EXPECTED_TOOLS) {
      pass('tools/list', `${tools.length} tools`)
    } else {
      fail('tools/list', `expected ${EXPECTED_TOOLS} tools, got ${tools.length}`)
    }
    if (toolGroups.length === EXPECTED_GROUPS) {
      pass('tool groups', `env_overview reports ${toolGroups.length} groups; tools/list returns ${EXPECTED_TOOLS} tools in ${EXPECTED_GROUPS} groups`)
    } else {
      fail('tool groups', `expected ${EXPECTED_GROUPS} groups, got ${toolGroups.length} groups`)
    }
    if (
      manualSetupHosts.join(',') === 'microsoft-365-copilot,postman' &&
      /^Postman: .*by hand/i.test(String(manualSetup.postman ?? '')) &&
      /^Microsoft 365 Copilot: .*by hand/i.test(String(manualSetup['microsoft-365-copilot'] ?? ''))
    ) {
      pass('env_overview manual setup', `env_overview lists one manual line each for hosts with no write plan (${manualSetupHosts.join(', ')}); no new tool or group`)
    } else {
      fail('env_overview manual setup', `expected one-line manual setup for postman and microsoft-365-copilot; got ${JSON.stringify(manualSetup)}`)
    }

    const setResult = await client.request('tools/call', {
      name: 'memory_set',
      arguments: { key: MEMORY_KEY, value: MEMORY_VALUE },
    })
    const setText = textOfToolResult(setResult)
    let setPayload = null
    try {
      setPayload = JSON.parse(setText)
    } catch {
      setPayload = null
    }
    const setOk = !setResult?.isError && (setPayload?.id === MEMORY_KEY || setText.includes(MEMORY_KEY))
    if (setOk) pass('memory write', `memory_set saved key=${MEMORY_KEY}`)
    else fail('memory write', `memory_set did not save ${MEMORY_KEY}: ${setText.slice(0, 240)}`)

    const searchResult = await client.request('tools/call', {
      name: 'memory_search',
      arguments: { query: MEMORY_QUERY, limit: 5 },
    })
    const searchText = textOfToolResult(searchResult)
    let searchPayload = null
    try {
      searchPayload = JSON.parse(searchText)
    } catch {
      searchPayload = null
    }
    const hits = Array.isArray(searchPayload?.hits) ? searchPayload.hits : []
    const found = !searchResult?.isError && hits.some((hit) => hit.key === MEMORY_KEY || hit.id === MEMORY_KEY)
    summary.memory = {
      key: MEMORY_KEY,
      query: MEMORY_QUERY,
      saved: setOk,
      found,
      hits: hits.length,
      hitKeys: hits.map((hit) => hit.key ?? hit.id).filter(Boolean),
    }
    if (found) pass('memory search', `memory_search found key=${MEMORY_KEY} back (hits=${hits.length})`)
    else fail('memory search', `memory_search did not find ${MEMORY_KEY}: ${searchText.slice(0, 240)}`)

    // 3. The state folder must exist in the new home without any manual step.
    const stateExists = existsSync(stateDir)
    const stateIsDir = stateExists ? (await stat(stateDir)).isDirectory() : false
    const stateFiles = stateExists && stateIsDir ? await listFiles(stateDir) : []
    const memoryFiles = stateFiles.filter((file) => file.startsWith(`memory${process.platform === 'win32' ? '\\' : '/'}`) || file.startsWith('memory/'))
    const stateInsideHome = resolve(stateDir).startsWith(`${resolve(home)}${process.platform === 'win32' ? '\\' : '/'}`)
    const stateOk = stateExists && stateIsDir && stateInsideHome && memoryFiles.length > 0 && rootsHome === resolve(stateDir)
    summary.state = {
      folder: relative(home, stateDir),
      created: stateExists && stateIsDir,
      insideNewHome: stateInsideHome,
      envOverviewRootsHome: rootsHome ? relative(home, rootsHome) : null,
      workspace: rootsWorkspace ? relative(home, rootsWorkspace) : null,
      files: stateFiles.length,
      memoryFiles: memoryFiles.length,
      topLevel: stateExists && stateIsDir ? (await readdir(stateDir)).sort() : [],
    }
    if (stateOk) {
      pass('state folder', `${relative(home, stateDir)} was created in the new HOME without a manual step (${stateFiles.length} files, ${memoryFiles.length} memory file(s); env_overview roots.home matches)`)
    } else {
      fail('state folder', `expected ${stateDir} to be created under the new home with a memory file and env_overview roots.home; exists=${stateExists} dir=${stateIsDir} files=${stateFiles.length} memoryFiles=${memoryFiles.length} rootsHome=${rootsHome ?? 'missing'}`)
    }
    if (!emptyHosts.stillStarts) fail('hosts none present', 'server did not complete the MCP handshake after reporting no host')
    await client.close()
    client = null

    // 4. Fake host config folders present: detection reports every config
    // host with one reason per host, and each matrix host gets a write report.
    for (const [host, [relativePath, content]] of Object.entries(FAKE_CONFIGS)) {
      const target = join(home, relativePath)
      await mkdir(dirname(target), { recursive: true })
      await writeFile(target, content)
      if (!target.startsWith(`${resolve(home)}${process.platform === 'win32' ? '\\' : '/'}`)) {
        throw new Error(`fake config for ${host} escaped the clean home: ${target}`)
      }
    }
    const seededDetectResult = cli(['setup', '--print', '--json'])
    const seededDetect = parseJson(seededDetectResult.out, 'setup --print --json (fake configs)')
    const seededNotes = Array.isArray(seededDetect.notes) ? seededDetect.notes : []
    const detectionReasons = new Map()
    for (const host of CONFIG_HOSTS) {
      const prefix = `${host}: `
      const note = seededNotes.find((item) => {
        if (!item.startsWith(prefix)) return false
        const reason = item.slice(prefix.length)
        return /^config( directory)? .+ exists$/.test(reason)
      })
      if (note) detectionReasons.set(host, note.slice(prefix.length))
    }
    const pathDetections = seededNotes.filter((note) => / found in PATH$/.test(note))
    const allConfigDetected = CONFIG_HOSTS.every((host) => detectionReasons.has(host))
    if (seededDetectResult.status === 0 && allConfigDetected && detectionReasons.size === CONFIG_HOSTS.length && pathDetections.length === 0) {
      pass('hosts fake configs', `detected ${detectionReasons.size}/${CONFIG_HOSTS.length} config-file hosts; selected host=${seededDetect.host}; no command-in-PATH detection`)
    } else {
      const missing = CONFIG_HOSTS.filter((host) => !detectionReasons.has(host))
      fail('hosts fake configs', `detected ${detectionReasons.size}/${CONFIG_HOSTS.length}; missing=${missing.join(',') || 'none'}; pathDetections=${pathDetections.join(' | ') || 'none'}; status=${seededDetectResult.status}: ${reasonOf(seededDetectResult)}`)
    }

    const hostEntries = []
    for (const host of HOSTS) {
      const result = cli(['setup', '--host', host, '--scope', 'user', '--json'])
      let plan
      try {
        plan = parseJson(result.out, `setup --host ${host}`)
      } catch (error) {
        fail(`host ${host}`, error.message)
        hostEntries.push({ host, detected: false, canWrite: false, error: error.message })
        continue
      }
      const detected = detectionReasons.has(host)
      const displayText = (value) => String(value).split(home).join('$HOME')
      const detectionReason = detectionReasons.has(host) ? displayText(detectionReasons.get(host)) : null
      const targetPath = typeof plan.path === 'string' ? plan.path : null
      const targetInsideHome = targetPath ? resolve(targetPath).startsWith(`${resolve(home)}${process.platform === 'win32' ? '\\' : '/'}`) : false
      const canWrite = Boolean(targetPath) && plan.action !== 'print' && plan.action !== 'error' && plan.wrote === false
      const target = targetPath ? (targetInsideHome ? relative(home, targetPath) : targetPath) : null
      const planNotes = Array.isArray(plan.notes) ? plan.notes : []
      const missingCommand = planNotes.find((note) => /command ".*" was not found in PATH/.test(note)) ?? null
      const noWriteReason =
        plan.error ??
        (plan.action === 'print' ? planNotes.at(-1) : planNotes.find((note) => /portal only|portal\/app only|no local MCP config|no writable|is not defined|no persistent host config|no config path|No config path|no documented writable|by hand/i.test(note))) ??
        planNotes.at(-1) ??
        (plan.action === 'print' ? 'setup printed a snippet only; no writable config path' : 'no write target')
      const writePlanKind = canWrite
        ? CLI_PLAN_HOSTS.has(host) || plan.method === 'cli'
          ? 'host CLI'
          : 'direct merge'
        : 'none'
      const writeReason = canWrite
        ? writePlanKind === 'host CLI'
          ? missingCommand ?? `dry-run plan for ${target} (${plan.method})`
          : `dry-run would write ${target} (${plan.method})`
        : noWriteReason
      const writePlanReason = writePlanKind === 'none' ? displayText(noWriteReason) : null
      if (result.status === 0 && plan.ok !== false) {
        if (canWrite && (!targetPath || !targetInsideHome)) {
          fail(`host ${host}`, `write target is outside the clean home: ${targetPath}`)
        } else if (CONFIG_HOSTS.includes(host) && (!detected || !canWrite)) {
          fail(`host ${host}`, `expected a detected config host with a write plan; detected=${detected} canWrite=${canWrite} target=${target ?? 'null'} reason=${writeReason}`)
        } else if (!CONFIG_HOSTS.includes(host) && (detected || canWrite)) {
          fail(`host ${host}`, `expected an undetected host with no write target; detected=${detected} canWrite=${canWrite} target=${target ?? 'null'}`)
        }
      } else {
        fail(`host ${host}`, `setup exited ${result.status}: ${plan.error ?? reasonOf(result)}`)
      }
      const reason = displayText(detectionReason ?? noWriteReason)
      const entry = {
        host,
        detected,
        detectionReason,
        canWrite,
        method: plan.method ?? null,
        writePlanKind,
        writePlanReason,
        target,
        targetInsideHome,
        action: plan.action ?? null,
        wrote: Boolean(plan.wrote),
        reason,
        writeReason: displayText(writeReason),
      }
      hostEntries.push(entry)
      const details = [
        `HOST ${host}: detected=${detected ? 'yes' : 'no'}; writePlan=${writePlanKind}`,
        `canWrite=${canWrite ? 'yes' : 'no'}`,
        ...(canWrite ? [`target=${target}`, `method=${plan.method}`, `plan=${displayText(writeReason)}`] : [`reason=${reason}`]),
      ]
      line(details.join('; '))
    }
    const fakeSummary = {
      expectedDetected: CONFIG_HOSTS.length,
      detectedCount: detectionReasons.size,
      detected: CONFIG_HOSTS.filter((host) => detectionReasons.has(host)),
      writable: hostEntries.filter((entry) => entry.canWrite).map((entry) => entry.host),
      notWritable: hostEntries.filter((entry) => !entry.canWrite).map((entry) => entry.host),
      directFileWrite: hostEntries.filter((entry) => entry.writePlanKind === 'direct merge').map((entry) => entry.host),
      cliPlanOnly: hostEntries.filter((entry) => entry.writePlanKind === 'host CLI').map((entry) => entry.host),
      writePlanKinds: {
        'direct merge': hostEntries.filter((entry) => entry.writePlanKind === 'direct merge').map((entry) => entry.host),
        'host CLI': hostEntries.filter((entry) => entry.writePlanKind === 'host CLI').map((entry) => entry.host),
        none: hostEntries.filter((entry) => entry.writePlanKind === 'none').map((entry) => entry.host),
      },
      noneReasons: Object.fromEntries(
        hostEntries.filter((entry) => entry.writePlanKind === 'none').map((entry) => [entry.host, entry.writePlanReason]),
      ),
      selectedHost: seededDetect.host ?? null,
      entries: hostEntries,
    }
    summary.hosts.fakeConfigsPresent = fakeSummary
    const writableExpected = [...CONFIG_HOSTS].sort()
    const writableActual = [...fakeSummary.writable].sort()
    const noneHosts = hostEntries.filter((entry) => entry.writePlanKind === 'none').map((entry) => entry.host).sort()
    const noneExpected = HOSTS.filter((host) => !CONFIG_HOSTS.includes(host)).sort()
    const noneReasonsOk = noneHosts.every((host) => {
      const reason = fakeSummary.noneReasons[host]
      return typeof reason === 'string' && reason.length >= 40 && /by hand|portal only|portal\/app only|no local MCP/i.test(reason)
    })
    if (
      writableActual.length === writableExpected.length &&
      writableActual.every((host, index) => host === writableExpected[index]) &&
      fakeSummary.notWritable.length === HOSTS.length - CONFIG_HOSTS.length &&
      writableActual.every((host) => {
        const entry = hostEntries.find((item) => item.host === host)
        if (!entry) return false
        if (entry.writePlanKind === 'host CLI') return CLI_PLAN_HOSTS.has(host)
        return entry.writePlanKind === 'direct merge' && !CLI_PLAN_HOSTS.has(host)
      }) &&
      noneHosts.join(',') === noneExpected.join(',') &&
      noneReasonsOk
    ) {
      pass('host write report', `${fakeSummary.writable.length} hosts have a write plan (${fakeSummary.directFileWrite.length} direct merge, ${fakeSummary.cliPlanOnly.length} host CLI); ${fakeSummary.notWritable.length} report none with a specific reason (${noneHosts.join(', ')}); full 20-host table in JSON`)
    } else {
      fail('host write report', `expected write plans for ${writableExpected.join(',')}; got ${writableActual.join(',') || 'none'}; none=${noneHosts.join(',') || 'none'}; noneReasonsOk=${noneReasonsOk}; reasons=${JSON.stringify(fakeSummary.noneReasons)}`)
    }
    summary.ok = failures.length === 0
  } catch (error) {
    fail('clean-machine', error instanceof Error ? error.message : String(error))
  } finally {
    if (client) {
      try {
        await client.close()
      } catch {
        // The process is going away with the temporary folder.
      }
    }
    if (!keep) await rm(root, { recursive: true, force: true })
    else line(`kept temporary directory: ${root}`)
  }
  passedCount = checks.filter((check) => check.ok).length
  summary.passed = passedCount
  summary.failed = failures.length
  summary.temp = keep ? 'kept' : 'removed'
  summary.ok = failures.length === 0
  if (jsonMode) {
    console.log(JSON.stringify(summary, null, 2))
  } else {
    console.log('')
    console.log(`SUMMARY passed=${passedCount} failed=${failures.length} temp=${summary.temp}`)
  }
  process.exitCode = failures.length ? 1 : 0
}

await main()
