#!/usr/bin/env node
/**
 * R388: clean-machine install matrix.
 *
 * In a throwaway directory with an empty npm cache this script:
 *   1. runs `npx -y mcp-aio@0.1.73 --help` (and, when that package is not on
 *      npm yet, the same clean npx flow against the packed local server
 *      tarball so the executable path is still proved);
 *   2. runs `docker run --rm <image> --help`, checks that the image contains
 *      `/app/dist-server/skills/mcp-aio/SKILL.md` matching the repository skill,
 *      a real container start with `tools/list`, and the container/local build
 *      parity check when Docker is present; a runner without a Docker daemon
 *      prints SKIP with that reason;
 *   3. generates the local and remote `config <host>` block for each of the 20
 *      hosts, parses the result with strict JSON/TOML parsers where the host
 *      format is JSON/TOML and with exact host-syntax checks for YAML and CLI
 *      blocks, and verifies the real entry command and remote URL.
 *
 * It prints one OK/FAIL/SKIP line per row and the markdown install-matrix
 * table. The table in `console/docs/hosts/README.md` between the
 * `install-matrix` markers must match the generated table exactly. Host ids,
 * config formats and the public row names come from
 * `console/scripts/install-matrix-spec.json`; the site data generator reads
 * the same file.
 *
 * Usage:
 *   node console/scripts/install-matrix.mjs [--image <image>] [--keep]
 *   node console/scripts/install-matrix.mjs --emit-table
 */
import { spawnSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { existsSync, realpathSync } from 'node:fs'
import { mkdir, mkdtemp, readdir, readFile, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

const REPO_ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..', '..')
const CONSOLE_DIR = join(REPO_ROOT, 'console')
const SERVER_DIR = join(REPO_ROOT, 'agent-env-mcp-server')
const SKILL_REPO_PATH = join(REPO_ROOT, '.agents', 'skills', 'mcp-aio', 'SKILL.md')
const SKILL_CONTAINER_PATH = '/app/dist-server/skills/mcp-aio/SKILL.md'
const HOSTS_DOC = join(CONSOLE_DIR, 'docs', 'hosts', 'README.md')
const SPEC = JSON.parse(await readFile(new URL('./install-matrix-spec.json', import.meta.url), 'utf8'))
const PUBLIC_NPX_SPEC = SPEC.publicNpxSpec
const REMOTE_URL = 'https://your-server.example/mcp?profile=gateway'
const LOCAL_ENTRY_DISPLAY = 'console/dist-server/stdio.mjs'
const LOCAL_COMMAND_DISPLAY = 'node console/dist-server/stdio.mjs --profile gateway'
const DEFAULT_IMAGE = SPEC.image
const INSPECTOR_COMMAND = `npx @modelcontextprotocol/inspector --cli --transport http --server-url ${REMOTE_URL} --method tools/list`
const DOC_START = '<!-- install-matrix:start -->'
const DOC_END = '<!-- install-matrix:end -->'

const HOSTS = SPEC.hosts
const FORMATS = SPEC.formats
const formatOf = (host) => FORMATS[host] ?? 'JSON'

// Hosts whose local (no --oauth) generator output names the node entry command.
const LOCAL_COMMAND_HOSTS = new Set([
  'claude-code',
  'codex',
  'cursor',
  'vscode',
  'windsurf',
  'gemini-cli',
  'copilot-cli',
  'goose',
  'claude-desktop',
  'zed',
  'continue',
  'openclaw',
  'opencode',
  'antigravity',
  'grok-build',
])

const argv = process.argv.slice(2)
const keep = argv.includes('--keep')
const emitTableOnly = argv.includes('--emit-table')
const imageFlagIndex = argv.indexOf('--image')
const requestedImage = imageFlagIndex >= 0 ? argv[imageFlagIndex + 1] : undefined
const IMAGE = requestedImage || process.env.INSTALL_MATRIX_IMAGE || DEFAULT_IMAGE

function localCommandDisplay(host) {
  if (host === 'inspector') return INSPECTOR_COMMAND
  if (LOCAL_COMMAND_HOSTS.has(host)) return LOCAL_COMMAND_DISPLAY
  return '-'
}

function markdownTable() {
  const rows = [
    ['npx', `npx -y ${PUBLIC_NPX_SPEC} --help`, '-', 'npm/npx'],
    ['docker', `docker run --rm ${DEFAULT_IMAGE} --help`, '-', 'docker'],
    ...HOSTS.map((host) => [host, localCommandDisplay(host), REMOTE_URL, formatOf(host)]),
  ]
  return [
    '| Target | Local command | Remote URL | Config format |',
    '| --- | --- | --- | --- |',
    ...rows.map((row) => `| ${row.join(' | ')} |`),
  ].join('\n')
}

if (emitTableOnly) {
  console.log(markdownTable())
  process.exit(0)
}

const failures = []
const lines = []
function line(text) {
  lines.push(text)
  console.log(text)
}
function fail(scope, reason) {
  failures.push(`${scope}: ${reason}`)
  line(`FAIL ${scope}: ${reason.replace(/\s+/g, ' ').trim()}`)
}
function stripAnsi(text) {
  return String(text ?? '').replace(/\x1b\[[0-9;]*[A-Za-z]/g, '')
}
function run(command, args, options = {}) {
  const result = spawnSync(command, args, {
    encoding: 'utf8',
    timeout: options.timeout ?? 120_000,
    maxBuffer: 16 * 1024 * 1024,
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
    combined.find((item) => /E404|404 Not Found|not in this registry|ERR!/i.test(item)) ??
    combined.find((item) => /error|failed|unknown/i.test(item)) ??
    combined[0] ??
    `exit ${result.status}`
  ).slice(0, 240)
}

function findMcpEntry(value, seen = new Set()) {
  if (!value || typeof value !== 'object' || seen.has(value)) return null
  seen.add(value)
  if (Object.prototype.hasOwnProperty.call(value, 'mcp-aio')) {
    const entry = value['mcp-aio']
    if (entry && typeof entry === 'object') return entry
  }
  for (const child of Object.values(value)) {
    const found = findMcpEntry(child, seen)
    if (found) return found
  }
  return null
}
function entryUrl(entry) {
  return entry?.url ?? entry?.serverUrl ?? entry?.httpUrl
}
function assertEntryCommand(entry, ctx, label) {
  const commandObject = entry?.command && typeof entry.command === 'object' ? entry.command : null
  const command = commandObject?.path ?? (typeof entry?.command === 'string' ? entry.command : undefined)
  const args = commandObject?.args ?? entry?.args
  const env = commandObject?.env ?? entry?.env
  if (command !== 'node') throw new Error(`${label}: generated command is ${JSON.stringify(command)}, expected "node"`)
  if (!Array.isArray(args) || typeof args[0] !== 'string') throw new Error(`${label}: generated args do not name an entry file`)
  if (!existsSync(args[0])) throw new Error(`${label}: generated entry does not exist: ${args[0]}`)
  if (resolve(args[0]) !== resolve(ctx.entryPath) && realpathSync(args[0]) !== realpathSync(ctx.entryPath)) {
    throw new Error(`${label}: generated entry ${args[0]} is not the built CLI ${ctx.entryPath}`)
  }
  if (args[args.indexOf('--profile') + 1] !== 'gateway') throw new Error(`${label}: generated args do not set --profile gateway`)
  if (!env || env.AGENT_ENV_HOME !== resolve(ctx.envHome)) throw new Error(`${label}: AGENT_ENV_HOME is not the isolated temporary home`)
  if (env.AGENT_ENV_WORKSPACE_DIR !== resolve(ctx.workspace)) throw new Error(`${label}: AGENT_ENV_WORKSPACE_DIR is not the isolated workspace`)
}

function stripLeadingComments(text) {
  return String(text)
    .split(/\r?\n/)
    .filter((item) => !item.trimStart().startsWith('#'))
  .join('\n')
    .trim()
}

// Strict TOML subset: comments, [a.b] tables, quoted strings, arrays and inline
// tables. It rejects unknown syntax instead of guessing, so a broken generated
// block cannot pass as TOML.
function stripTomlComment(line) {
  let quote = null
  let escaped = false
  for (let index = 0; index < line.length; index += 1) {
    const char = line[index]
    if (quote) {
      if (quote === '"' && escaped) escaped = false
      else if (quote === '"' && char === '\\') escaped = true
      else if (char === quote) quote = null
      continue
    }
    if (char === '"' || char === "'") quote = char
    else if (char === '#') return line.slice(0, index)
  }
  return line
}
function splitTopLevel(text, separator) {
  const parts = []
  let start = 0
  let quote = null
  let escaped = false
  let depth = 0
  for (let index = 0; index < text.length; index += 1) {
    const char = text[index]
    if (quote) {
      if (quote === '"' && escaped) escaped = false
      else if (quote === '"' && char === '\\') escaped = true
      else if (char === quote) quote = null
      continue
    }
    if (char === '"' || char === "'") quote = char
    else if (char === '[' || char === '{') depth += 1
    else if (char === ']' || char === '}') depth -= 1
    else if (char === separator && depth === 0) {
      parts.push(text.slice(start, index))
      start = index + 1
    }
    if (depth < 0 || (quote && index === text.length - 1)) throw new Error('unterminated TOML value')
  }
  parts.push(text.slice(start))
  return parts
}
function parseTomlValue(raw) {
  const value = raw.trim()
  if (!value) throw new Error('empty TOML value')
  if (value.startsWith('"')) {
    if (!value.endsWith('"')) throw new Error('unterminated TOML string')
    const parsed = JSON.parse(value)
    if (typeof parsed !== 'string') throw new Error('invalid TOML string')
    return parsed
  }
  if (value.startsWith("'")) {
    if (!value.endsWith("'") || value.length < 2) throw new Error('unterminated TOML literal string')
    return value.slice(1, -1)
  }
  if (value.startsWith('[')) {
    if (!value.endsWith(']')) throw new Error('unterminated TOML array')
    const inner = value.slice(1, -1).trim()
    if (!inner) return []
    return splitTopLevel(inner, ',').map((part) => parseTomlValue(part))
  }
  if (value.startsWith('{')) {
    if (!value.endsWith('}')) throw new Error('unterminated TOML inline table')
    const inner = value.slice(1, -1).trim()
    const table = {}
    if (!inner) return table
    for (const pair of splitTopLevel(inner, ',')) {
      const eq = pair.indexOf('=')
      if (eq <= 0) throw new Error('invalid TOML inline table entry')
      const key = pair.slice(0, eq).trim()
      if (!/^[A-Za-z0-9_-]+$/.test(key)) throw new Error(`invalid TOML key ${key}`)
      if (Object.prototype.hasOwnProperty.call(table, key)) throw new Error(`duplicate TOML key ${key}`)
      table[key] = parseTomlValue(pair.slice(eq + 1))
    }
    return table
  }
  if (value === 'true') return true
  if (value === 'false') return false
  if (/^[+-]?\d+(?:\.\d+)?$/.test(value)) return Number(value)
  throw new Error(`unsupported TOML value ${value.slice(0, 40)}`)
}
function parseTomlStrict(text) {
  const root = {}
  let current = root
  const declared = new Set()
  for (const rawLine of String(text).split(/\r?\n/)) {
    const item = stripTomlComment(rawLine).trim()
    if (!item) continue
    if (item.startsWith('[')) {
      if (!item.endsWith(']')) throw new Error('unterminated TOML table header')
      const name = item.slice(1, -1).trim()
      const parts = name.split('.').map((part) => part.trim())
      if (!parts.length || parts.some((part) => !/^[A-Za-z0-9_-]+$/.test(part))) throw new Error(`invalid TOML table ${name}`)
      if (declared.has(name)) throw new Error(`duplicate TOML table ${name}`)
      declared.add(name)
      let target = root
      for (const part of parts) {
        if (!Object.prototype.hasOwnProperty.call(target, part)) target[part] = {}
        if (!target[part] || typeof target[part] !== 'object' || Array.isArray(target[part])) throw new Error(`TOML table conflict at ${part}`)
        target = target[part]
      }
      current = target
      continue
    }
    let quote = null
    let escaped = false
    let eq = -1
    for (let index = 0; index < item.length; index += 1) {
      const char = item[index]
      if (quote) {
        if (quote === '"' && escaped) escaped = false
        else if (quote === '"' && char === '\\') escaped = true
        else if (char === quote) quote = null
        continue
      }
      if (char === '"' || char === "'") quote = char
      else if (char === '=') { eq = index; break }
    }
    if (eq <= 0) throw new Error(`invalid TOML line ${item.slice(0, 60)}`)
    const key = item.slice(0, eq).trim()
    if (!/^[A-Za-z0-9_-]+$/.test(key)) throw new Error(`invalid TOML key ${key}`)
    if (Object.prototype.hasOwnProperty.call(current, key)) throw new Error(`duplicate TOML key ${key}`)
    current[key] = parseTomlValue(item.slice(eq + 1))
  }
  return root
}

function validateJsonVariant(host, variant, text, ctx) {
  let parsed
  try {
    parsed = JSON.parse(text)
  } catch (error) {
    throw new Error(`${variant}: strict JSON parser rejected the block (${error.message})`)
  }
  const entry = findMcpEntry(parsed)
  if (!entry) throw new Error(`${variant}: JSON block has no mcp-aio entry`)
  if (variant === 'remote') {
    const url = entryUrl(entry)
    if (url !== REMOTE_URL) throw new Error(`remote: JSON entry URL is ${JSON.stringify(url)}, expected ${REMOTE_URL}`)
    return { url, command: null }
  }
  const commandObject = entry?.command && typeof entry.command === 'object' ? entry.command : null
  const command = commandObject?.path ?? (typeof entry?.command === 'string' ? entry.command : undefined)
  if (command) {
    assertEntryCommand(entry, ctx, 'local JSON')
    return { url: entryUrl(entry) ?? null, command: LOCAL_COMMAND_DISPLAY }
  }
  const url = entryUrl(entry)
  if (url === REMOTE_URL) return { url, command: null }
  throw new Error(`local: JSON entry names neither a node command nor ${REMOTE_URL}`)
}

function validateTomlVariant(host, variant, text, ctx) {
  let parsed
  try {
    parsed = parseTomlStrict(text)
  } catch (error) {
    throw new Error(`${variant}: strict TOML parser rejected the block (${error.message})`)
  }
  const entry = parsed?.mcp_servers?.['mcp-aio']
  if (!entry || typeof entry !== 'object') throw new Error(`${variant}: TOML block has no [mcp_servers.mcp-aio] table`)
  if (variant === 'remote') {
    if (entry.url !== REMOTE_URL) throw new Error(`remote: TOML url is ${JSON.stringify(entry.url)}, expected ${REMOTE_URL}`)
    return { url: entry.url, command: null }
  }
  assertEntryCommand(entry, ctx, 'local TOML')
  return { url: entry.url ?? null, command: LOCAL_COMMAND_DISPLAY }
}

function validateYamlVariant(host, variant, text, ctx) {
  const body = stripLeadingComments(text)
  const urlMatch = /^\s+url:\s+"([^"]+)"\s*$/m.exec(body) ?? /^\s+uri:\s+"([^"]+)"\s*$/m.exec(body)
  if (host === 'hermes') {
    if (!/^mcp_servers:\s*$/m.test(body)) throw new Error(`${variant}: Hermes YAML has no mcp_servers block`)
    if (!/^\s{2}mcp-aio:\s*$/m.test(body)) throw new Error(`${variant}: Hermes YAML has no mcp-aio entry`)
    if (!urlMatch || urlMatch[1] !== REMOTE_URL) throw new Error(`${variant}: Hermes YAML URL is ${JSON.stringify(urlMatch?.[1])}`)
    if (!/^\s+auth:\s*oauth\s*$/m.test(body)) throw new Error(`${variant}: Hermes YAML does not set auth: oauth`)
    return { url: REMOTE_URL, command: null }
  }
  if (host === 'goose') {
    if (!/^extensions:\s*$/m.test(body)) throw new Error(`${variant}: Goose YAML has no extensions block`)
    if (!/^\s{2}mcp-aio:\s*$/m.test(body)) throw new Error(`${variant}: Goose YAML has no mcp-aio entry`)
    if (variant === 'remote') {
      if (!/^\s+type:\s*streamable_http\s*$/m.test(body)) throw new Error('remote: Goose YAML is not streamable_http')
      if (!urlMatch || urlMatch[1] !== REMOTE_URL) throw new Error(`remote: Goose YAML URL is ${JSON.stringify(urlMatch?.[1])}`)
      return { url: REMOTE_URL, command: null }
    }
    if (!/^\s+type:\s*stdio\s*$/m.test(body)) throw new Error('local: Goose YAML is not stdio')
    if (!/^\s+cmd:\s*node\s*$/m.test(body)) throw new Error('local: Goose YAML command is not node')
    const argsLine = /^\s+args:\s+(\[.*\])\s*$/m.exec(body)
    if (!argsLine) throw new Error('local: Goose YAML has no args array')
    let args
    try {
      args = JSON.parse(argsLine[1])
    } catch {
      throw new Error('local: Goose YAML args are not a strict JSON-style array')
    }
    assertEntryCommand({ command: 'node', args, env: {
      AGENT_ENV_HOME: /^\s+AGENT_ENV_HOME:\s+"([^"]+)"\s*$/m.exec(body)?.[1],
      AGENT_ENV_WORKSPACE_DIR: /^\s+AGENT_ENV_WORKSPACE_DIR:\s+"([^"]+)"\s*$/m.exec(body)?.[1],
    } }, ctx, 'local Goose YAML')
    return { url: null, command: LOCAL_COMMAND_DISPLAY }
  }
  throw new Error(`unsupported YAML host ${host}`)
}

function validateCliVariant(host, variant, text) {
  const body = stripLeadingComments(text)
  if (host === 'inspector') {
    const command = body.split(/\r?\n/).map((item) => item.trim()).find(Boolean) ?? ''
    if (command !== INSPECTOR_COMMAND) throw new Error(`${variant}: inspector command is ${JSON.stringify(command)}`)
    return { url: REMOTE_URL, command }
  }
  if (host === 'postman' || host === 'microsoft-365-copilot') {
    const urlMatch = /^URL:\s*(\S+)\s*$/m.exec(body)
    if (!urlMatch || urlMatch[1] !== REMOTE_URL) throw new Error(`${variant}: portal URL is ${JSON.stringify(urlMatch?.[1])}, expected ${REMOTE_URL}`)
    return { url: REMOTE_URL, command: null }
  }
  throw new Error(`unsupported CLI/portal host ${host}`)
}

function validateVariant(host, variant, text, ctx) {
  const format = formatOf(host)
  if (format === 'JSON') return validateJsonVariant(host, variant, text, ctx)
  if (format === 'TOML') return validateTomlVariant(host, variant, text, ctx)
  if (format === 'YAML') return validateYamlVariant(host, variant, text, ctx)
  return validateCliVariant(host, variant, text)
}

async function ensureConfigCli(env) {
  const entrypoint = join(CONSOLE_DIR, 'bin', 'entrypoint.mjs')
  const stdio = join(CONSOLE_DIR, 'dist-server', 'stdio.mjs')
  if (!existsSync(stdio)) {
    if (!existsSync(join(CONSOLE_DIR, 'node_modules'))) {
      throw new Error(`missing ${stdio}; run npm ci and npm run build:server in console/ first`)
    }
    const build = run('npm', ['run', 'build:server'], { cwd: CONSOLE_DIR, env, timeout: 240_000 })
    if (build.status !== 0 || !existsSync(stdio)) {
      throw new Error(`console CLI build failed: ${reasonOf(build)}`)
    }
  }
  return { command: process.execPath, binArgs: [entrypoint], entryPath: stdio }
}

function generateConfig(cli, host, extraArgs, env, cwd) {
  const result = run(cli.command, [...cli.binArgs, 'config', host, ...extraArgs], {
    cwd,
    env,
    timeout: 30_000,
  })
  if (result.status !== 0) throw new Error(`config ${host} ${extraArgs.join(' ')} exited ${result.status}: ${reasonOf(result)}`)
  if (!result.out.trim()) throw new Error(`config ${host} ${extraArgs.join(' ')} printed nothing`)
  return result.out
}

async function main() {
  const root = await mkdtemp(join(tmpdir(), 'mcp-aio-install-matrix-'))
  const work = join(root, 'work')
  const home = join(root, 'home')
  const workspace = join(root, 'workspace')
  const envHome = join(root, 'agent-env-home')
  const npmCache = join(root, 'npm-cache')
  for (const dir of [work, home, workspace, envHome]) await mkdir(dir, { recursive: true })
  const cleanEnv = { ...process.env, HOME: home, USERPROFILE: home, npm_config_cache: npmCache, npm_config_update_notifier: 'false', npm_config_fund: 'false', npm_config_audit: 'false', AGENT_ENV_HOME: envHome, AGENT_ENV_WORKSPACE_DIR: workspace, NO_COLOR: '1' }
  let exitCode = 0
  try {
    // 1. Clean npx row: throwaway directory, isolated HOME and empty npm cache.
    const npxResult = run('npx', ['-y', PUBLIC_NPX_SPEC, '--help'], { cwd: work, env: cleanEnv, timeout: 180_000 })
    if (npxResult.status === 0 && npxResult.out.trim()) {
      line(`OK npx -y ${PUBLIC_NPX_SPEC} --help: clean npx printed help`)
    } else if (/E404|404 Not Found|not in this registry/i.test(`${npxResult.err}\n${npxResult.out}`)) {
      line(`SKIP npx -y ${PUBLIC_NPX_SPEC} --help: public npm answered E404 (package is not published)`)
      // Repo convention before publication: run the same npx machinery on the
      // packed local standalone tarball, in its own clean directory/cache.
      const pack = run('npm', ['pack', '--silent', '--pack-destination', root], { cwd: SERVER_DIR, env: cleanEnv, timeout: 240_000 })
      const tarballs = existsSync(root) ? (await readdir(root)).filter((name) => name.endsWith('.tgz')) : []
      const tarball = tarballs.map((name) => join(root, name))[0]
      if (pack.status !== 0 || !tarball) {
        fail('npx local tarball', `could not pack the local server tarball: ${reasonOf(pack)}`)
      } else {
        const fallbackDir = join(root, 'npx-fallback')
        await mkdir(fallbackDir, { recursive: true })
        const fallback = run('npx', ['-y', `file:${tarball}`, '--help'], { cwd: fallbackDir, env: cleanEnv, timeout: 180_000 })
        const output = `${fallback.out}\n${fallback.err}`
        if (fallback.status === 0 && /Usage:|agent-env-mcp|agent-env \d/i.test(output)) {
          line(`OK npx -y file:${tarball} --help: local tarball printed help (public ${PUBLIC_NPX_SPEC} is unavailable)`)
        } else {
          fail('npx local tarball', `npx file:${tarball} --help exited ${fallback.status}: ${reasonOf(fallback)}`)
        }
      }
    } else {
      fail(`npx -y ${PUBLIC_NPX_SPEC} --help`, reasonOf(npxResult))
    }

    // 2. Docker rows: with a Docker daemon the image must be built and run;
    // only a runner without a daemon may skip these rows.
    const dockerPresent = run('docker', ['version', '--format', '{{.Server.Version}}'], { env: cleanEnv, timeout: 15_000 }).status === 0
    if (!dockerPresent) {
      line('SKIP docker rows: no Docker daemon on this runner; container rows cannot run')
    } else {
      const inspect = run('docker', ['image', 'inspect', IMAGE], { env: cleanEnv, timeout: 30_000 })
      if (inspect.status !== 0) {
        fail('docker rows', `image ${IMAGE} is missing while Docker is present; build console/Dockerfile first (no skip when Docker is present)`)
      } else {
        const dockerRun = run('docker', ['run', '--rm', IMAGE, '--help'], { env: cleanEnv, timeout: 120_000 })
        const output = `${dockerRun.out}\n${dockerRun.err}`
        if (dockerRun.status === 0 && /Usage:|mcp-aio|agent-env/i.test(output)) {
          line(`OK docker run --rm ${IMAGE} --help: container printed help`)
        } else {
          fail(`docker run --rm ${IMAGE} --help`, `exit ${dockerRun.status}: ${reasonOf(dockerRun)}`)
        }
        try {
          const repoSkillBytes = await readFile(SKILL_REPO_PATH)
          const repoSkillSha = createHash('sha256').update(repoSkillBytes).digest('hex')
          const probeScript = [
            "import { readFileSync } from 'node:fs'",
            "import { createHash } from 'node:crypto'",
            `const bytes = readFileSync(${JSON.stringify(SKILL_CONTAINER_PATH)})`,
            "process.stdout.write(JSON.stringify({ sha256: createHash('sha256').update(bytes).digest('hex'), bytes: bytes.length }))",
          ].join('; ')
          const skillRun = run(
            'docker',
            ['run', '--rm', '--entrypoint', 'node', IMAGE, '--input-type=module', '-e', probeScript],
            { env: cleanEnv, timeout: 60_000 },
          )
          let parsedSkill = null
          try {
            parsedSkill = JSON.parse(skillRun.out.trim())
          } catch {
            parsedSkill = null
          }
          if (skillRun.status === 0 && parsedSkill?.sha256 === repoSkillSha && parsedSkill?.bytes === repoSkillBytes.length) {
            line(`OK docker skill: image contains ${SKILL_CONTAINER_PATH} (${repoSkillBytes.length} bytes, sha256=${repoSkillSha}) and it matches the repository skill`)
          } else {
            fail(
              'docker skill',
              `expected ${SKILL_CONTAINER_PATH} sha256=${repoSkillSha} bytes=${repoSkillBytes.length}; got status=${skillRun.status} out=${skillRun.out.trim().slice(0, 180)} err=${skillRun.err.trim().slice(0, 180)}`,
            )
          }
        } catch (error) {
          fail('docker skill', error instanceof Error ? error.message : String(error))
        }
        const parityScript = join(CONSOLE_DIR, 'scripts', 'docker-parity.sh')
        const parity = run('bash', [parityScript, '--image', IMAGE, '--no-build', '--skip-help'], {
          cwd: REPO_ROOT,
          env: cleanEnv,
          timeout: 360_000,
        })
        const parityOutput = stripAnsi(`${parity.out}\n${parity.err}`).trim()
        for (const parityLine of parityOutput.split(/\r?\n/).filter(Boolean)) console.log(parityLine)
        if (parity.status === 0 && /PASS docker parity/.test(parityOutput)) {
          const passLine = parityOutput.split(/\r?\n/).find((item) => item.startsWith('PASS docker parity')) ?? 'image matches local build'
          line(`OK docker parity: ${passLine}`)
        } else {
          const last = parityOutput.split(/\r?\n/).filter(Boolean).at(-1) ?? `exit ${parity.status}`
          fail('docker parity', `docker-parity.sh exited ${parity.status}: ${last}`)
        }
      }
    }

    // 3. Config rows for all 20 hosts.
    const cli = await ensureConfigCli(cleanEnv)
    const ctx = { entryPath: cli.entryPath, envHome, workspace }
    for (const host of HOSTS) {
      try {
        const remoteText = generateConfig(cli, host, ['--oauth'], cleanEnv, work)
        const localText = generateConfig(cli, host, [], cleanEnv, work)
        const remote = validateVariant(host, 'remote', remoteText, ctx)
        const local = validateVariant(host, 'local', localText, ctx)
        if (!remote.url && !local.url) throw new Error('generated config does not name the remote URL')
        if (LOCAL_COMMAND_HOSTS.has(host) && !local.command) throw new Error('local config does not name the real node command')
        if (host === 'inspector' && !local.command) throw new Error('inspector config does not name the inspector command')
        const part = local.command ? 'local command + remote URL' : 'remote URL'
        line(`OK ${host}: ${formatOf(host)} config parsed; ${part}`)
      } catch (error) {
        fail(host, error instanceof Error ? error.message : String(error))
      }
    }

    // 4. Docs claim matches the generated table exactly.
    const table = markdownTable()
    try {
      const doc = await readFile(HOSTS_DOC, 'utf8')
      const start = doc.indexOf(DOC_START)
      const end = doc.indexOf(DOC_END)
      if (start < 0 || end < 0 || end <= start) throw new Error(`missing ${DOC_START}/${DOC_END} markers in console/docs/hosts/README.md`)
      const documented = doc.slice(start + DOC_START.length, end).trim()
      if (documented !== table.trim()) throw new Error('install matrix table in console/docs/hosts/README.md differs from the generated table')
      line('OK docs table: console/docs/hosts/README.md matches the generated install matrix table')
    } catch (error) {
      fail('docs table', error instanceof Error ? error.message : String(error))
    }

    console.log('')
    console.log(table)
  } finally {
    if (!keep) await rm(root, { recursive: true, force: true })
    else console.log(`kept temporary directory: ${root}`)
  }
  const passed = lines.filter((item) => item.startsWith('OK ')).length
  console.log('')
  console.log(`SUMMARY passed=${passed} failed=${failures.length} temp=${keep ? root : 'removed'}`)
  if (failures.length) exitCode = 1
  process.exitCode = exitCode
}

await main()
