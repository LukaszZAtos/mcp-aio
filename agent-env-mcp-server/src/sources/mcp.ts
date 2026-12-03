import type { Config } from '../config.js'
import { fetchJson } from '../lib/http.js'
import { serverSlug } from './index-catalog.js'
import type { McpPackage, McpRemote, McpServerHit, SourceRecord } from './types.js'

interface RawServer {
  name?: string
  title?: string
  description?: string
  version?: string
  websiteUrl?: string
  repository?: { url?: string }
  packages?: {
    registryType?: string
    identifier?: string
    version?: string
    runtimeHint?: string
    transport?: { type?: string }
    environmentVariables?: { name?: string; isRequired?: boolean; isSecret?: boolean }[]
  }[]
  remotes?: { type?: string; url?: string }[]
}

function normalize(raw: RawServer): McpServerHit | null {
  if (!raw.name) return null
  const packages: McpPackage[] = (raw.packages ?? [])
    .filter((pkg) => pkg.identifier)
    .map((pkg) => ({
      registryType: pkg.registryType ?? 'npm',
      identifier: pkg.identifier!,
      version: pkg.version ?? '',
      transport: pkg.transport?.type ?? 'stdio',
      env: (pkg.environmentVariables ?? [])
        .filter((variable) => variable.name)
        .map((variable) => ({
          name: variable.name!,
          required: Boolean(variable.isRequired),
          secret: Boolean(variable.isSecret),
        })),
    }))
  const remotes: McpRemote[] = (raw.remotes ?? [])
    .filter((remote) => remote.url)
    .map((remote) => ({ type: remote.type ?? 'streamable-http', url: remote.url! }))
  return {
    name: raw.name,
    title: raw.title ?? raw.name,
    description: (raw.description ?? '').replace(/\s+/g, ' ').trim(),
    version: raw.version ?? '',
    repository: raw.repository?.url ?? null,
    homepage: raw.websiteUrl ?? null,
    packages,
    remotes,
  }
}

export async function searchMcp(source: SourceRecord, config: Config, query: string, limit: number): Promise<McpServerHit[]> {
  const base = source.target.replace(/\/+$/, '')
  const url = `${base}/v0/servers?limit=${Math.min(50, limit)}${query.trim() ? `&search=${encodeURIComponent(query.trim())}` : ''}`
  const response = await fetchJson(url, { timeoutMs: config.fetchTimeoutMs })
  const data = (response.data ?? {}) as { servers?: { server?: RawServer }[] }
  const servers = Array.isArray(data.servers) ? data.servers : []
  const hits = servers.map((entry) => normalize(entry.server ?? {})).filter((hit): hit is McpServerHit => hit !== null)
  // A registry lists every published version; the first entry for a name is the
  // newest, and repeating it would only pad the result.
  const seen = new Set<string>()
  return hits.filter((hit) => {
    if (seen.has(hit.name)) return false
    seen.add(hit.name)
    return true
  })
}

export interface Registration {
  transport: string
  /** One line a human can run to check the server by hand. */
  install: string | null
  /** Ready-to-paste host configuration. */
  config: Record<string, unknown>
  requiredEnv: string[]
  optionalEnv: string[]
  note: string
}

/**
 * Turns one registry entry into the block a host understands. A hosted remote
 * wins when the registry offers one: no install, no local process, no API key in
 * a command line. Otherwise the first package is mapped to its runner.
 */
export function registrationFor(hit: McpServerHit): Registration {
  const slug = serverSlug(hit.name)
  const remote = hit.remotes[0]
  if (remote) {
    return {
      transport: remote.type,
      install: null,
      config: { mcpServers: { [slug]: { type: remote.type === 'sse' ? 'sse' : 'http', url: remote.url } } },
      requiredEnv: [],
      optionalEnv: [],
      note: 'A hosted server: register the URL, no local process and no install step.',
    }
  }

  const pkg = hit.packages[0]
  if (!pkg) {
    return {
      transport: 'unknown',
      install: null,
      config: {},
      requiredEnv: [],
      optionalEnv: [],
      note: 'This entry names no package and no remote; open its repository and follow its README.',
    }
  }

  const env: Record<string, string> = {}
  for (const variable of pkg.env) env[variable.name] = ''
  const args: string[] =
    pkg.registryType === 'npm'
      ? ['-y', pkg.identifier]
      : pkg.registryType === 'pypi'
        ? [pkg.identifier]
        : ['run', '-i', '--rm', pkg.identifier]
  const command = pkg.registryType === 'npm' ? 'npx' : pkg.registryType === 'pypi' ? 'uvx' : 'docker'
  const install = `${command} ${args.join(' ')}`

  return {
    transport: pkg.transport,
    install,
    config: {
      mcpServers: {
        [slug]: {
          command,
          args,
          ...(Object.keys(env).length > 0 ? { env } : {}),
        },
      },
    },
    requiredEnv: pkg.env.filter((variable) => variable.required).map((variable) => variable.name),
    optionalEnv: pkg.env.filter((variable) => !variable.required && !variable.secret).map((variable) => variable.name),
    note:
      Object.keys(env).length > 0
        ? 'Fill the env values in your host config (never in a committed file) before starting the server.'
        : 'Register the command in your host config; no environment is required.',
  }
}
