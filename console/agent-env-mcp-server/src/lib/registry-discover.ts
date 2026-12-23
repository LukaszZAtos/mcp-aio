/**
 * Official MCP Registry discovery (`web_fetch` `mcp-registry:` mode and `/api/mcp-bridge/discover`).
 *
 * Read-only query against `https://registry.modelcontextprotocol.io/v0.1/servers`.
 * Returns normalized metadata plus suggested `mcp_bridge_add` arguments without
 * installing or registering anything automatically.
 */
import { fetchGuarded, SsrfBlockedError, type SsrfOptions } from './ssrf.js'
import { runWithSsrfLocalTest } from './ssrf-test-hook.js'

export interface DiscoveredMcpServer {
  name: string
  description: string
  version: string | null
  repositoryUrl: string | null
  remotes: Array<{ type: string; url: string }>
  packages: Array<{ registryType: string; identifier: string; version: string | null }>
  suggestedBridgeAddArgs: Record<string, unknown> | null
}

export interface McpRegistryDiscoverResult {
  ok: boolean
  mode: 'mcp_bridge_discover'
  registry: string
  query: string
  count: number
  nextCursor: string | null
  servers: DiscoveredMcpServer[]
  note: string | null
}

export interface McpRegistryDiscoverInput {
  query: string
  limit?: number
  cursor?: string
}

export interface McpRegistryDiscoverOptions {
  registryBaseUrl?: string
  timeoutMs: number
  userAgent: string
  allowLocal?: boolean
  transport?: SsrfOptions['transport']
  resolveHost?: SsrfOptions['resolveHost']
}

const DEFAULT_REGISTRY = 'https://registry.modelcontextprotocol.io'
const MAX_REGISTRY_BYTES = 2 * 1024 * 1024

function buildSuggestedBridgeAddArgs(entry: {
  name: string
  remotes: Array<{ type: string; url: string }>
  packages: Array<{ registryType: string; identifier: string; version: string | null }>
}): Record<string, unknown> | null {
  const shortName = entry.name.split('/').pop()?.slice(0, 60) || entry.name.slice(0, 60)
  const httpRemote = entry.remotes.find(
    (r) =>
      r.url &&
      /^https:\/\//i.test(r.url) &&
      (r.type.includes('streamable') || r.type.includes('http') || r.type.includes('sse')),
  )
  if (httpRemote) {
    return {
      name: shortName,
      transport: httpRemote.type.includes('sse') ? 'sse' : 'streamable-http',
      url: httpRemote.url,
      syncNow: true,
    }
  }
  const npmPkg = entry.packages.find((p) => p.registryType === 'npm' && p.identifier)
  if (npmPkg) {
    return {
      name: shortName,
      transport: 'stdio',
      command: 'npx',
      args: ['-y', npmPkg.identifier],
      syncNow: true,
    }
  }
  const pypiPkg = entry.packages.find((p) => p.registryType === 'pypi' && p.identifier)
  if (pypiPkg) {
    return {
      name: shortName,
      transport: 'stdio',
      command: 'uvx',
      args: [pypiPkg.identifier],
      syncNow: true,
    }
  }
  return null
}

export function parseRegistryServersResponse(json: unknown, limit: number): {
  servers: DiscoveredMcpServer[]
  nextCursor: string | null
} {
  const root = (json && typeof json === 'object' ? json : {}) as Record<string, unknown>
  const rawList = Array.isArray(root.servers) ? root.servers : []
  const servers: DiscoveredMcpServer[] = []
  for (const rawItem of rawList) {
    if (!rawItem || typeof rawItem !== 'object') continue
    const wrapper = rawItem as Record<string, unknown>
    const srv = (wrapper.server && typeof wrapper.server === 'object' ? wrapper.server : wrapper) as Record<string, unknown>
    const name = typeof srv.name === 'string' ? srv.name.trim() : ''
    if (!name) continue
    const description = typeof srv.description === 'string' ? srv.description.trim().slice(0, 300) : ''
    const version = typeof srv.version === 'string' ? srv.version.trim() : null
    const repoObj = srv.repository as Record<string, unknown> | undefined
    const repositoryUrl = typeof repoObj?.url === 'string' ? repoObj.url.trim() : null
    const remotesRaw = Array.isArray(srv.remotes) ? srv.remotes : []
    const remotes = remotesRaw
      .map((r) => {
        if (!r || typeof r !== 'object') return null
        const rec = r as Record<string, unknown>
        const url = typeof rec.url === 'string' ? rec.url.trim() : ''
        const type = typeof rec.type === 'string' ? rec.type.trim().toLowerCase() : 'streamable-http'
        return url ? { type, url } : null
      })
      .filter((x): x is { type: string; url: string } => x !== null)
      .slice(0, 5)
    const pkgsRaw = Array.isArray(srv.packages) ? srv.packages : []
    const packages = pkgsRaw
      .map((p) => {
        if (!p || typeof p !== 'object') return null
        const rec = p as Record<string, unknown>
        const identifier = typeof rec.identifier === 'string' ? rec.identifier.trim() : typeof rec.name === 'string' ? rec.name.trim() : ''
        const registryType = typeof rec.registryType === 'string' ? rec.registryType.trim().toLowerCase() : typeof rec.registry_name === 'string' ? rec.registry_name.trim().toLowerCase() : 'unknown'
        const pkgVer = typeof rec.version === 'string' ? rec.version.trim() : null
        return identifier ? { registryType, identifier, version: pkgVer } : null
      })
      .filter((x): x is { registryType: string; identifier: string; version: string | null } => x !== null)
      .slice(0, 5)
    servers.push({
      name,
      description,
      version,
      repositoryUrl,
      remotes,
      packages,
      suggestedBridgeAddArgs: buildSuggestedBridgeAddArgs({ name, remotes, packages }),
    })
    if (servers.length >= limit) break
  }
  const meta = root.metadata as Record<string, unknown> | undefined
  const nextCursor = typeof meta?.nextCursor === 'string' ? meta.nextCursor : null
  return { servers, nextCursor }
}

export async function discoverMcpRegistryServers(
  input: McpRegistryDiscoverInput,
  options: McpRegistryDiscoverOptions,
): Promise<McpRegistryDiscoverResult> {
  const registry = (options.registryBaseUrl?.trim() || DEFAULT_REGISTRY).replace(/\/+$/, '')
  const query = input.query.trim()
  const limit = Math.min(Math.max(Math.floor(input.limit ?? 8), 1), 20)
  if (!query || query.length < 2) {
    return {
      ok: false,
      mode: 'mcp_bridge_discover',
      registry,
      query,
      count: 0,
      nextCursor: null,
      servers: [],
      note: 'Search query must be at least 2 characters.',
    }
  }
  try {
    const url = new URL('/v0.1/servers', registry)
    url.searchParams.set('search', query)
    url.searchParams.set('limit', String(limit))
    url.searchParams.set('version', 'latest')
    if (input.cursor?.trim()) url.searchParams.set('cursor', input.cursor.trim())

    const run = () =>
      fetchGuarded(
        url.toString(),
        {
          method: 'GET',
          headers: { accept: 'application/json', 'user-agent': options.userAgent },
          timeoutMs: options.timeoutMs,
          maxBytes: MAX_REGISTRY_BYTES,
        },
        {
          ...(options.transport ? { transport: options.transport } : {}),
          ...(options.resolveHost ? { resolveHost: options.resolveHost } : {}),
        },
      )
    const res = options.allowLocal ? await runWithSsrfLocalTest(run) : await run()
    if (!res.response.ok) {
      return {
        ok: false,
        mode: 'mcp_bridge_discover',
        registry,
        query,
        count: 0,
        nextCursor: null,
        servers: [],
        note: `MCP Registry returned HTTP ${res.response.status}.`,
      }
    }
    const parsed = JSON.parse(res.body.toString('utf8')) as unknown
    const { servers, nextCursor } = parseRegistryServersResponse(parsed, limit)
    return {
      ok: true,
      mode: 'mcp_bridge_discover',
      registry,
      query,
      count: servers.length,
      nextCursor,
      servers,
      note: 'Read-only discovery. Pass suggestedBridgeAddArgs to mcp_bridge_add after reviewing the server.',
    }
  } catch (error) {
    if (error instanceof SsrfBlockedError) {
      return {
        ok: false,
        mode: 'mcp_bridge_discover',
        registry,
        query,
        count: 0,
        nextCursor: null,
        servers: [],
        note: error.message,
      }
    }
    return {
      ok: false,
      mode: 'mcp_bridge_discover',
      registry,
      query,
      count: 0,
      nextCursor: null,
      servers: [],
      note: `MCP Registry discovery failed: ${error instanceof Error ? error.message : String(error)}`,
    }
  }
}
