/*
  One generated install-chooser catalogue for the root site.

  Host ids, order, names, configs, doc paths and the remote endpoint come from
  the host registry through scripts/lib/hosts-catalog.mjs (HOST_CONFIGS,
  SETUP_HOSTS, config-snippets and hostconfig). Installation paths come from
  the installer's candidatePaths function in
  console/agent-env-mcp-server/src/setup-installer.ts, checked against the
  registry configPath and the host docs. Host CLI commands come from the host
  docs (the same source the command reference uses) and are checked against
  the registry endpoint and the installer notes. The local stdio command comes
  from console/scripts/install-matrix.mjs, the source the docs install matrix
  is checked against.

  Hosts with no verified config file path are left out with a recorded reason;
  no fallback path is guessed. The generated file is imported only by
  src/install-chooser-data.ts.
*/
import * as nodeModule from 'node:module'

import {
  CONFIG_HOSTS_PATH,
  HOST_CONFIGS_PATH,
  LEGACY_HOSTS_PATH,
  SETUP_HOSTS_PATH,
  buildHostsCatalog,
} from './hosts-catalog.mjs'

export const INSTALL_CHOOSER_PATH = 'src/install-chooser.generated.json'
export const HOST_DOCS_README_PATH = 'console/docs/hosts/README.md'
export const INSTALL_MATRIX_PATH = 'console/scripts/install-matrix.mjs'
export const HOST_DOCS_DIR = 'console/docs/hosts'

const moduleCache = new Map()

/* Current reader-facing card order. New verified hosts are appended in registry order. */
const SITE_HOST_ORDER = [
  'claude-desktop',
  'claude-code',
  'cursor',
  'vscode',
  'windsurf',
  'kiro',
  'hermes',
  'codex',
  'gemini-cli',
  'copilot-cli',
  'goose',
  'zed',
  'continue',
  'opencode',
  'antigravity',
  'grok-build',
]

/*
  Which verified installer candidate paths the chooser publishes for each host.
  The paths themselves are always read from candidatePaths; this only says
  which scope/platform variants are public and in what order.
*/
const PATH_POLICY = {
  'claude-desktop': [{ scope: 'user', platforms: ['linux', 'darwin', 'win32'] }],
  'claude-code': [{ scope: 'project', platforms: ['linux'] }],
  cursor: [
    { scope: 'project', platforms: ['linux'] },
    { scope: 'user', platforms: ['linux'] },
  ],
  vscode: [{ scope: 'project', platforms: ['linux'] }],
  windsurf: [
    { scope: 'user', platforms: ['linux'] },
    { scope: 'project', platforms: ['linux'], excludeBasenames: ['mcp_config.local.json'] },
  ],
  kiro: [
    { scope: 'user', platforms: ['linux'] },
    { scope: 'project', platforms: ['linux'] },
  ],
  hermes: [{ scope: 'user', platforms: ['linux'] }],
  codex: [
    { scope: 'user', platforms: ['linux'] },
    { scope: 'project', platforms: ['linux'] },
  ],
  'gemini-cli': [
    { scope: 'project', platforms: ['linux'] },
    { scope: 'user', platforms: ['linux'] },
  ],
  'copilot-cli': [
    { scope: 'user', platforms: ['linux'] },
    { scope: 'project', platforms: ['linux'], take: 1 },
  ],
  goose: [
    { scope: 'user', platforms: ['linux'] },
    { scope: 'user', platforms: ['win32'] },
  ],
  zed: [
    { scope: 'user', platforms: ['linux'] },
    { scope: 'user', platforms: ['win32'] },
  ],
  continue: [{ scope: 'user', platforms: ['linux'] }],
  opencode: [
    { scope: 'project', platforms: ['linux'], suffix: '.jsonc', take: 1 },
    { scope: 'user', platforms: ['linux'], suffix: '.jsonc', take: 1 },
  ],
  antigravity: [{ scope: 'user', platforms: ['linux'] }],
  'grok-build': [
    { scope: 'user', platforms: ['linux'] },
    { scope: 'project', platforms: ['linux'] },
  ],
}

const HOME_DIR = '/home/r468-chooser'
const PROJECT_DIR = '/workspace/r468-chooser-project'
const APPDATA_MARKER = '__R468_APPDATA__'
const CANDIDATE_ENV = { HOME: HOME_DIR, USERPROFILE: HOME_DIR, APPDATA: APPDATA_MARKER }
const SECRET_RE = /aenv_[A-Za-z0-9]{8,}|sk-[A-Za-z0-9]{8,}|ghp_[A-Za-z0-9]{8,}/
const REAL_CONFIG_PATH_RE =
  /(^|[\s(])(~\/|\.\/|\.(cursor|vscode|gemini|mcp|codex|devin|kiro|grok|github)|~[A-Za-z0-9_./-]*|[A-Za-z0-9_./-]+\.(json|jsonc|toml|yaml|yml))/

function stripTypes(source) {
  if (typeof nodeModule.stripTypeScriptTypes === 'function') {
    return nodeModule.stripTypeScriptTypes(source, { mode: 'strip' })
  }
  const require = nodeModule.createRequire(import.meta.url)
  const ts = require('typescript')
  return ts.transpileModule(source, {
    compilerOptions: { module: ts.ModuleKind.ESNext, target: ts.ScriptTarget.ES2022 },
    fileName: 'setup-installer.ts',
  }).outputText
}

async function loadSetupInstaller(source) {
  let cached = moduleCache.get(source)
  if (!cached) {
    const withExports = `${source}\nexport { candidatePaths, cliArgv, authNotesForHost }\n`
    let js = stripTypes(withExports)
    js = js.replace(
      /import\s*\{[^}]*\}\s*from\s*['"]\.\/lib\/host-matrix(?:\.js)?['"];?/g,
      'const hostMatrixSetupNotes = () => ({ notes: [] });',
    )
    const url = `data:text/javascript;base64,${Buffer.from(js, 'utf8').toString('base64')}`
    cached = import(url)
    moduleCache.set(source, cached)
  }
  return cached
}

function withPlatform(platform, fn) {
  const descriptor = Object.getOwnPropertyDescriptor(process, 'platform')
  Object.defineProperty(process, 'platform', { value: platform, configurable: true })
  try {
    return fn()
  } finally {
    if (descriptor) Object.defineProperty(process, 'platform', descriptor)
  }
}

function displayPath(raw) {
  if (raw === HOME_DIR) return '~'
  if (raw.startsWith(`${HOME_DIR}/`)) return `~${raw.slice(HOME_DIR.length)}`
  if (raw === PROJECT_DIR) return '.'
  if (raw.startsWith(`${PROJECT_DIR}/`)) return raw.slice(PROJECT_DIR.length + 1)
  if (raw.startsWith(`${APPDATA_MARKER}/`)) {
    return `%APPDATA%\\${raw.slice(APPDATA_MARKER.length + 1).split('/').join('\\')}`
  }
  return raw
}

function candidatePathsFor(installer, host, scope, platform) {
  const raw = withPlatform(platform, () => installer.candidatePaths(host, scope, PROJECT_DIR, CANDIDATE_ENV))
  return (Array.isArray(raw) ? raw : []).map(displayPath)
}

function applyPathRule(installer, host, rule) {
  const paths = []
  for (const platform of rule.platforms) {
    let found = candidatePathsFor(installer, host, rule.scope, platform)
    if (rule.suffix) found = found.filter((path) => path.endsWith(rule.suffix))
    if (rule.excludeBasenames) {
      found = found.filter((path) => !rule.excludeBasenames.some((name) => path.endsWith(`/${name}`) || path.endsWith(`\\${name}`)))
    }
    if (typeof rule.take === 'number') found = found.slice(0, rule.take)
    for (const path of found) if (!paths.includes(path)) paths.push(path)
  }
  return paths
}

function registryPathTokens(configPath) {
  return configPath
    .replace(/\s*\([^)]*\)/g, '')
    .split(/\s+or\s+/)
    .map((token) => token.trim())
    .filter(Boolean)
}

function isRealConfigPath(configPath) {
  return typeof configPath === 'string' && REAL_CONFIG_PATH_RE.test(configPath)
}

function tokenMatchesPath(token, path) {
  return path === token || path.endsWith(`/${token}`) || path.endsWith(`\\${token}`)
}

function pathAppearsInDocs(path, doc, readme) {
  const jsonc = path.replace(/\.jsonc$/, '.json(c)')
  return doc.includes(path) || readme.includes(path) || doc.includes(jsonc) || readme.includes(jsonc)
}

function fallbackPaths(installer, host, configPath, doc, readme) {
  const tokens = registryPathTokens(configPath).filter((token) => isRealConfigPath(token))
  if (tokens.length === 0) return []
  const candidates = [
    ...candidatePathsFor(installer, host, 'project', 'linux'),
    ...candidatePathsFor(installer, host, 'user', 'linux'),
  ]
  const paths = []
  for (const token of tokens) {
    const matched = candidates.find((path) => tokenMatchesPath(token, path)) ?? token
    if (pathAppearsInDocs(matched, doc, readme) && !paths.includes(matched)) paths.push(matched)
  }
  return paths
}

function firstMatchingLine(doc, pattern, label) {
  const match = pattern.exec(doc)
  if (!match) throw new Error(`install-chooser-data: could not find ${label} in the host docs`)
  return match[0].trim()
}

function extractCommands(hostId, { doc, endpoint, installer }) {
  if (hostId === 'claude-code') {
    const line = firstMatchingLine(doc, /^claude mcp add --transport http mcp-aio .+ --scope project$/m, 'the Claude Code command')
    return [{ id: 'cli', file: commandFile(line), code: line }]
  }
  if (hostId === 'codex') {
    const add = firstMatchingLine(doc, /^codex mcp add mcp-aio --url .+$/m, 'the Codex add command')
    const login = firstMatchingLine(doc, /^codex mcp login mcp-aio$/m, 'the Codex login command')
    return [{ id: 'cli', file: commandFile(add), code: [add, login].join('\n') }]
  }
  if (hostId === 'vscode') {
    const line = firstMatchingLine(doc, /^code --add-mcp '.+'$/m, 'the VS Code command')
    return [{ id: 'cli', file: commandFile(line), code: line }]
  }
  if (hostId === 'kiro') {
    const line = firstMatchingLine(doc, /^kiro-cli mcp add --name mcp-aio --url \S+ --scope global$/m, 'the Kiro command')
    const notes = installer.authNotesForHost('kiro', { url: endpoint, auth: 'oauth' }).join('\n')
    if (!notes.includes(line)) throw new Error('install-chooser-data: Kiro command differs from the installer notes')
    return [{ id: 'cli', file: commandFile(line), code: line }]
  }
  if (hostId === 'hermes') {
    const notes = installer.authNotesForHost('hermes', { url: endpoint, auth: 'oauth' }).join('\n')
    const add = notes.match(/hermes mcp add mcp-aio --url \S+ --auth oauth/)?.[0]
    const login = notes.match(/hermes mcp login mcp-aio/)?.[0]
    if (!add || !login) throw new Error('install-chooser-data: Hermes commands are missing from the installer notes')
    const test = firstMatchingLine(doc, /^hermes mcp test mcp-aio$/m, 'the Hermes test command')
    const list = firstMatchingLine(doc, /^hermes mcp list$/m, 'the Hermes list command')
    const code = [add, login, test, list].join('\n')
    return [{ id: 'cli', file: commandFile(code), code }]
  }
  if (hostId === 'gemini-cli') {
    const line = firstMatchingLine(doc, /^gemini mcp add --transport http mcp-aio .+$/m, 'the Gemini CLI command')
    return [{ id: 'cli', file: commandFile(line), code: line }]
  }
  if (hostId === 'copilot-cli') {
    const line = firstMatchingLine(doc, /^copilot mcp add --transport http mcp-aio .+$/m, 'the Copilot CLI command')
    return [{ id: 'cli', file: commandFile(line), code: line }]
  }
  return []
}

function commandFile(line) {
  const tokens = line.split(/\s+/).filter(Boolean)
  if (tokens[1] === '--add-mcp') return tokens.slice(0, 2).join(' ')
  if (line.includes('\n')) return tokens.slice(0, 2).join(' ')
  return tokens.slice(0, 3).join(' ')
}

function commandFlags(line) {
  return [...line.matchAll(/(?:^|\s)(--[A-Za-z0-9-]+)/g)].map((match) => match[1])
}

function commandUrls(line) {
  return [...line.matchAll(/https?:\/\/[^\s"'`]+/g)].map((match) => match[0])
}

function validateCommands(hostId, commands, { doc, readme, endpoint }) {
  const corpus = `${doc}\n${readme}`
  for (const command of commands) {
    for (const line of command.code.split('\n')) {
      if (SECRET_RE.test(line)) throw new Error(`install-chooser-data: ${hostId} command contains a secret-like value`)
      const tokens = line.split(/\s+/).filter(Boolean)
      if (!tokens[0] || !corpus.includes(tokens[0])) {
        throw new Error(`install-chooser-data: ${hostId} command binary is not documented: ${tokens[0] ?? line}`)
      }
      for (const flag of commandFlags(line)) {
        if (!corpus.includes(flag)) throw new Error(`install-chooser-data: ${hostId} command flag ${flag} is not documented`)
      }
      const urls = commandUrls(line)
      for (const url of urls) {
        if (url !== endpoint) {
          throw new Error(`install-chooser-data: ${hostId} command URL ${url} differs from the registry endpoint ${endpoint}`)
        }
      }
      const exact = doc.includes(line) || readme.includes(line)
      const hermesAdd =
        hostId === 'hermes' &&
        line === `hermes mcp add mcp-aio --url ${endpoint} --auth oauth` &&
        doc.includes(`hermes mcp add mcp-aio --url ${endpoint}`) &&
        corpus.includes('--auth oauth')
      if (!exact && !hermesAdd) {
        throw new Error(`install-chooser-data: ${hostId} command is not present in the host docs: ${line}`)
      }
    }
  }
}

function validateLocalStdio(localStdio, { readme, installMatrixSource, configSnippetsSource, setupInstallerSource, localStdioEntryExists, endpoint }) {
  const tokens = localStdio.split(/\s+/).filter(Boolean)
  if (tokens.length < 4 || tokens[0] !== 'node') {
    throw new Error(`install-chooser-data: local stdio command must be a node entry with flags: ${localStdio}`)
  }
  const entry = tokens[1]
  const corpus = `${readme}\n${installMatrixSource}\n${configSnippetsSource}`
  if (!localStdioEntryExists) throw new Error(`install-chooser-data: local stdio entry ${entry} does not exist in the repository`)
  if (!readme.includes(entry)) throw new Error(`install-chooser-data: local stdio entry ${entry} is not named in ${HOST_DOCS_README_PATH}`)
  if (!installMatrixSource.includes(entry)) throw new Error(`install-chooser-data: local stdio entry ${entry} is not in ${INSTALL_MATRIX_PATH}`)
  let profile = null
  for (let index = 2; index < tokens.length; index += 1) {
    const token = tokens[index]
    if (!token.startsWith('--')) throw new Error(`install-chooser-data: local stdio command has an unexpected argument: ${token}`)
    if (!corpus.includes(token) || !setupInstallerSource.includes(token)) {
      throw new Error(`install-chooser-data: local stdio flag ${token} is not documented in the repository`)
    }
    const value = tokens[index + 1]
    if (!value || value.startsWith('--')) throw new Error(`install-chooser-data: local stdio flag ${token} has no value`)
    if (token === '--profile') {
      profile = value
      if (!corpus.includes(value)) throw new Error(`install-chooser-data: local stdio profile ${value} is not documented`)
      if (!new RegExp(`['"]${value}['"]`).test(setupInstallerSource) || !setupInstallerSource.includes('SETUP_PROFILES')) {
        throw new Error(`install-chooser-data: local stdio profile ${value} is not a setup profile`)
      }
    }
    index += 1
  }
  const endpointProfile = new URL(endpoint).searchParams.get('profile')
  if (!profile || profile !== endpointProfile) {
    throw new Error(`install-chooser-data: local stdio profile ${profile ?? 'missing'} differs from the registry endpoint profile ${endpointProfile ?? 'missing'}`)
  }
}

export async function buildInstallChooserData({
  hostConfigsSource,
  setupInstallerSource,
  configSnippetsSource,
  legacyHostsSource,
  installMatrixSource,
  docs,
  localStdioEntryExists = true,
}) {
  if (typeof installMatrixSource !== 'string' || !installMatrixSource.trim()) throw new Error(`missing ${INSTALL_MATRIX_PATH}`)
  if (!docs || typeof docs !== 'object') throw new Error(`missing ${HOST_DOCS_DIR} host docs`)
  const readme = docs[HOST_DOCS_README_PATH]
  if (typeof readme !== 'string' || !readme.trim()) throw new Error(`missing ${HOST_DOCS_README_PATH}`)
  const localStdio = installMatrixSource.match(/const LOCAL_COMMAND_DISPLAY = '([^']+)'/)?.[1]
  if (!localStdio) throw new Error(`LOCAL_COMMAND_DISPLAY not found in ${INSTALL_MATRIX_PATH}`)

  const catalog = await buildHostsCatalog({
    hostConfigsSource,
    setupInstallerSource,
    configSnippetsSource,
    legacyHostsSource,
  })
  const installer = await loadSetupInstaller(setupInstallerSource)
  const endpoint = catalog.endpoint

  validateLocalStdio(localStdio, {
    readme,
    installMatrixSource,
    configSnippetsSource,
    setupInstallerSource,
    localStdioEntryExists,
    endpoint,
  })

  const includedById = new Map()
  const excluded = []
  for (const host of catalog.hosts) {
    const doc = docs[host.docPath]
    if (!doc) {
      excluded.push({
        id: host.id,
        reason: `host doc is missing: ${host.docPath}`,
        registryConfigPath: host.configPath,
      })
      continue
    }
    if (!isRealConfigPath(host.configPath)) {
      excluded.push({
        id: host.id,
        reason: `no verified config file path in host registry: ${host.configPath}`,
        registryConfigPath: host.configPath,
      })
      continue
    }
    const policy = PATH_POLICY[host.id]
    let paths = []
    if (policy) {
      for (const rule of policy) {
        for (const path of applyPathRule(installer, host.id, rule)) {
          if (!paths.includes(path)) paths.push(path)
        }
      }
      const tokens = registryPathTokens(host.configPath)
      const unverified = tokens.filter((token) => !paths.some((path) => tokenMatchesPath(token, path)))
      if (paths.length === 0 || unverified.length > 0) {
        excluded.push({
          id: host.id,
          reason: `registry configPath is not verified by the installer candidate paths: ${unverified.join(', ') || host.configPath}`,
          registryConfigPath: host.configPath,
        })
        continue
      }
    } else {
      paths = fallbackPaths(installer, host.id, host.configPath, doc, readme)
      if (paths.length === 0) {
        excluded.push({
          id: host.id,
          reason: `no verified documented config file path: ${host.configPath}`,
          registryConfigPath: host.configPath,
        })
        continue
      }
    }
    const undocumented = paths.filter((path) => !pathAppearsInDocs(path, doc, readme))
    if (undocumented.length > 0) {
      excluded.push({
        id: host.id,
        reason: `config path is not documented in the host docs: ${undocumented.join(', ')}`,
        registryConfigPath: host.configPath,
      })
      continue
    }
    if (!host.config.includes(endpoint)) {
      throw new Error(`install-chooser-data: ${host.id} registry config does not contain the registry endpoint`)
    }
    const commands = extractCommands(host.id, { doc, endpoint, installer })
    validateCommands(host.id, commands, { doc, readme, endpoint })
    includedById.set(host.id, {
      name: host.name,
      docPath: host.docPath,
      paths,
      config: host.config,
      commands,
    })
  }

  const orderedIds = [
    ...SITE_HOST_ORDER.filter((id) => includedById.has(id)),
    ...catalog.hosts.map((host) => host.id).filter((id) => includedById.has(id) && !SITE_HOST_ORDER.includes(id)),
  ]
  const hosts = {}
  for (const id of orderedIds) hosts[id] = includedById.get(id)

  return {
    generatedBy: 'scripts/install-chooser-data.mjs',
    sources: {
      hostConfigs: HOST_CONFIGS_PATH,
      setupHosts: SETUP_HOSTS_PATH,
      configHosts: CONFIG_HOSTS_PATH,
      legacyHosts: LEGACY_HOSTS_PATH,
      hostDocs: HOST_DOCS_DIR,
      hostDocsReadme: HOST_DOCS_README_PATH,
      installMatrix: INSTALL_MATRIX_PATH,
    },
    endpoint,
    localStdio,
    counts: {
      registry: catalog.hosts.length,
      included: orderedIds.length,
      excluded: excluded.length,
    },
    hosts,
    excluded,
  }
}

export function installChooserDataSource(data) {
  return `${JSON.stringify(data, null, 2)}\n`
}
