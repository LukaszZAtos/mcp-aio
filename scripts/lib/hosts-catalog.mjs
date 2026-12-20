/*
  One generated host catalogue for the root site.

  The host order and ids come from SETUP_HOSTS in the installer
  (console/agent-env-mcp-server/src/setup-installer.ts), the same list
  scripts/check-facts.mjs counts. The generator checks that list against
  CONFIG_HOSTS, the legacy HOSTS table (minus the json alias), and the console's
  HOST_CONFIGS in console/src/lib/agent-panel.ts. Each config block is built by
  the console's own HOST_CONFIGS.build with the console buildMcpEndpoint and the
  installer's default remote URL and profile. The generated file is imported
  only by the lazy Hosts section, so it cannot drift from those sources without
  the generator and the Site release sync gate noticing.
*/
import * as nodeModule from 'node:module'

export const HOST_CONFIGS_PATH = 'console/src/lib/agent-panel.ts'
export const SETUP_HOSTS_PATH = 'console/agent-env-mcp-server/src/setup-installer.ts'
export const CONFIG_HOSTS_PATH = 'console/agent-env-mcp-server/src/config-snippets.ts'
export const LEGACY_HOSTS_PATH = 'console/agent-env-mcp-server/src/hostconfig.ts'
export const HOSTS_CATALOG_PATH = 'src/hosts.generated.json'

const moduleCache = new Map()

function stripTypes(source) {
  if (typeof nodeModule.stripTypeScriptTypes === 'function') {
    return nodeModule.stripTypeScriptTypes(source, { mode: 'strip' })
  }
  /* Older Node in the root build has the TypeScript devDependency installed. */
  const require = nodeModule.createRequire(import.meta.url)
  const ts = require('typescript')
  return ts.transpileModule(source, {
    compilerOptions: { module: ts.ModuleKind.ESNext, target: ts.ScriptTarget.ES2022 },
    fileName: 'agent-panel.ts',
  }).outputText
}

function loadConsoleModule(source) {
  let cached = moduleCache.get(source)
  if (!cached) {
    const js = stripTypes(source)
    const url = `data:text/javascript;base64,${Buffer.from(js, 'utf8').toString('base64')}`
    cached = import(url)
    moduleCache.set(source, cached)
  }
  return cached
}

export function parseSetupHosts(source) {
  const block = source.match(/export const SETUP_HOSTS = \[([\s\S]*?)\] as const/)?.[1]
  if (!block) throw new Error(`SETUP_HOSTS not found in ${SETUP_HOSTS_PATH}`)
  const hosts = [...block.matchAll(/'([^']+)'/g)].map((match) => match[1])
  if (hosts.length === 0) throw new Error(`SETUP_HOSTS in ${SETUP_HOSTS_PATH} contains no hosts`)
  if (new Set(hosts).size !== hosts.length) throw new Error(`SETUP_HOSTS in ${SETUP_HOSTS_PATH} contains duplicate hosts`)
  return hosts
}

function parseHostTable(source, name, file) {
  const pattern = new RegExp(`export const ${name} = \\[([\\s\\S]*?)\\] as const`)
  const block = source.match(pattern)?.[1]
  if (!block) throw new Error(`${name} not found in ${file}`)
  const hosts = [...block.matchAll(/'([^']+)'/g)].map((match) => match[1])
  if (hosts.length === 0) throw new Error(`${name} in ${file} contains no hosts`)
  return hosts
}

function parseSetupDefaults(setupSource, snippetsSource) {
  const setupUrl = setupSource.match(/export const DEFAULT_SETUP_URL = '([^']+)'/)?.[1]
  const setupProfile = setupSource.match(/export const DEFAULT_SETUP_PROFILE = '([^']+)'/)?.[1]
  const remoteUrl = snippetsSource.match(/export const DEFAULT_REMOTE_URL = '([^']+)'/)?.[1]
  if (!setupUrl) throw new Error(`DEFAULT_SETUP_URL not found in ${SETUP_HOSTS_PATH}`)
  if (!setupProfile) throw new Error(`DEFAULT_SETUP_PROFILE not found in ${SETUP_HOSTS_PATH}`)
  if (!remoteUrl) throw new Error(`DEFAULT_REMOTE_URL not found in ${CONFIG_HOSTS_PATH}`)
  if (setupUrl !== remoteUrl) {
    throw new Error(`installer DEFAULT_SETUP_URL (${setupUrl}) differs from CONFIG_HOSTS DEFAULT_REMOTE_URL (${remoteUrl})`)
  }
  return { baseUrl: setupUrl, profile: setupProfile }
}

export async function buildHostsCatalog({
  hostConfigsSource,
  setupInstallerSource,
  configSnippetsSource,
  legacyHostsSource,
}) {
  if (typeof hostConfigsSource !== 'string' || !hostConfigsSource.trim()) {
    throw new Error(`missing ${HOST_CONFIGS_PATH}`)
  }
  if (typeof setupInstallerSource !== 'string' || !setupInstallerSource.trim()) {
    throw new Error(`missing ${SETUP_HOSTS_PATH}`)
  }
  if (typeof configSnippetsSource !== 'string' || !configSnippetsSource.trim()) {
    throw new Error(`missing ${CONFIG_HOSTS_PATH}`)
  }
  if (typeof legacyHostsSource !== 'string' || !legacyHostsSource.trim()) {
    throw new Error(`missing ${LEGACY_HOSTS_PATH}`)
  }

  const setupHosts = parseSetupHosts(setupInstallerSource)
  const configHosts = parseHostTable(configSnippetsSource, 'CONFIG_HOSTS', CONFIG_HOSTS_PATH)
  const legacyHosts = parseHostTable(legacyHostsSource, 'HOSTS', LEGACY_HOSTS_PATH).filter((host) => host !== 'json')
  for (const [name, list] of [
    ['CONFIG_HOSTS', configHosts],
    ['HOSTS', legacyHosts],
  ]) {
    const missing = setupHosts.filter((host) => !list.includes(host))
    const extra = list.filter((host) => !setupHosts.includes(host))
    if (missing.length > 0 || extra.length > 0) {
      throw new Error(
        `${name} differs from SETUP_HOSTS` +
          (missing.length ? `; missing: ${missing.join(', ')}` : '') +
          (extra.length ? `; extra: ${extra.join(', ')}` : ''),
      )
    }
  }
  if (JSON.stringify(configHosts) !== JSON.stringify(setupHosts)) {
    throw new Error('CONFIG_HOSTS order differs from SETUP_HOSTS')
  }
  if (JSON.stringify(legacyHosts) !== JSON.stringify(setupHosts)) {
    throw new Error('HOSTS order differs from SETUP_HOSTS')
  }

  const panel = await loadConsoleModule(hostConfigsSource)
  if (!Array.isArray(panel.HOST_CONFIGS) || typeof panel.buildMcpEndpoint !== 'function') {
    throw new Error(`HOST_CONFIGS or buildMcpEndpoint not exported by ${HOST_CONFIGS_PATH}`)
  }
  const specs = panel.HOST_CONFIGS
  const specIds = specs.map((spec) => spec?.id)
  if (specIds.length !== setupHosts.length || specIds.some((id, index) => id !== setupHosts[index])) {
    throw new Error(
      `HOST_CONFIGS ids in ${HOST_CONFIGS_PATH} do not match SETUP_HOSTS in ${SETUP_HOSTS_PATH}` +
        (specIds.length ? ` (console: ${specIds.join(', ')}; installer: ${setupHosts.join(', ')})` : ''),
    )
  }

  const { baseUrl, profile } = parseSetupDefaults(setupInstallerSource, configSnippetsSource)
  const endpoint = panel.buildMcpEndpoint(baseUrl, profile)
  const hosts = specs.map((spec) => {
    if (typeof spec.name !== 'string' || !spec.name.trim()) throw new Error(`host ${spec.id} has no name in HOST_CONFIGS`)
    if (typeof spec.configPath !== 'string' || !spec.configPath.trim()) throw new Error(`host ${spec.id} has no configPath in HOST_CONFIGS`)
    if (typeof spec.docPath !== 'string' || !spec.docPath.trim()) throw new Error(`host ${spec.id} has no docPath in HOST_CONFIGS`)
    if (typeof spec.build !== 'function') throw new Error(`host ${spec.id} has no build function in HOST_CONFIGS`)
    const config = spec.build(endpoint)
    if (typeof config !== 'string' || !config.trim()) throw new Error(`host ${spec.id} built an empty config block`)
    return {
      id: spec.id,
      name: spec.name,
      configPath: spec.configPath,
      docPath: spec.docPath,
      config,
    }
  })
  return {
    generatedBy: 'scripts/hosts-catalog.mjs',
    endpoint,
    sources: {
      hostConfigs: HOST_CONFIGS_PATH,
      setupHosts: SETUP_HOSTS_PATH,
      configHosts: CONFIG_HOSTS_PATH,
      legacyHosts: LEGACY_HOSTS_PATH,
    },
    counts: { hosts: hosts.length },
    hosts,
  }
}

export function hostsCatalogSource(catalog) {
  return `${JSON.stringify(catalog, null, 2)}\n`
}
