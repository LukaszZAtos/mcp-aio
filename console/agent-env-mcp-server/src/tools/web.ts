import type { McpServer } from '@modelcontextprotocol/server'
import { z } from 'zod'

import { extractLinks, extractTitle, htmlToText, normalizeUrl } from '../browser/engine.js'
import type { Config } from '../config.js'
import { lookupLibraryDocs, parseDocsSpec } from '../lib/docs-lookup.js'
import { queryForgeApi } from '../lib/forge-api.js'
import { inspectNetworkTarget, isNetInspectTarget } from '../lib/net-inspect.js'
import { verifyPackages } from '../lib/package-verify.js'
import { discoverMcpRegistryServers } from '../lib/registry-discover.js'
import { fetchWebIntel, isWebIntelTarget } from '../lib/research-feeds.js'
import { describeError, fail, failCode, okJson, withResultLimit } from '../lib/result.js'
import { fetchGuarded, ResponseTooLargeError, SsrfBlockedError } from '../lib/ssrf.js'
import { decodeUtf8Capped } from '../lib/text-safety.js'
import { runWithSsrfLocalTest } from '../lib/ssrf-test-hook.js'
import { runWebSearch, type WebSearchProvider } from '../lib/web-search.js'
import type { SecretStore } from '../store/secrets.js'

export function registerWebTools(server: McpServer, config: Config, secrets?: SecretStore): void {
  server.registerTool(
    'web_fetch',
    {
      title: 'Fetch and extract readable text from a web page',
      description: 'Download an HTTP/HTTPS URL and extract title, readable text, and links.',
      inputSchema: z.object({
        url: z.string().min(1).max(2000),
        maxChars: z.number().int().min(500).max(100_000).optional().default(12_000),
        includeLinks: z.boolean().optional().default(true),
      }),
      annotations: { readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: true },
    },
    async (args) => {
      try {
        const rawTarget = args.url.trim()
        if (/^search:/i.test(rawTarget)) {
          const spec = rawTarget.slice('search:'.length).trim()
          let provider: WebSearchProvider = 'auto'
          let query = spec
          const slashProvider = /^\/\/(auto|searxng|brave|tavily|exa|ddg)\/(.+)$/i.exec(spec)
          if (slashProvider) {
            provider = slashProvider[1]!.toLowerCase() as WebSearchProvider
            query = slashProvider[2]!.trim()
          }
          const searchResult = await runWebSearch(
            { query, provider, limit: 8 },
            {
              timeoutMs: config.fetchTimeoutMs,
              userAgent: `${config.name}/${config.version} web_search`,
              secrets,
              allowLocal: config.ssrfAllowLocal,
            },
          )
          return withResultLimit(okJson(searchResult), args.maxChars)
        }
        if (/^docs:/i.test(rawTarget)) {
          const spec = parseDocsSpec(rawTarget.slice('docs:'.length))
          const docsResult = await lookupLibraryDocs(
            { ...spec, maxChars: args.maxChars },
            {
              timeoutMs: config.fetchTimeoutMs,
              userAgent: `${config.name}/${config.version} docs_lookup`,
              allowLocal: config.ssrfAllowLocal,
            },
          )
          return withResultLimit(okJson(docsResult), args.maxChars)
        }
        if (/^mcp-registry:/i.test(rawTarget)) {
          const query = rawTarget.slice('mcp-registry:'.length).trim()
          const registryResult = await discoverMcpRegistryServers(
            { query, limit: 8 },
            {
              registryBaseUrl: config.mcpRegistry,
              timeoutMs: config.fetchTimeoutMs,
              userAgent: `${config.name}/${config.version} mcp_bridge_discover`,
              allowLocal: config.ssrfAllowLocal,
            },
          )
          return withResultLimit(okJson(registryResult), args.maxChars)
        }
        if (/^(gh|github|gitlab):/i.test(rawTarget)) {
          const forgeResult = await queryForgeApi(rawTarget, {
            timeoutMs: config.fetchTimeoutMs,
            userAgent: `${config.name}/${config.version} forge_api`,
            secrets,
            allowLocal: config.ssrfAllowLocal,
          })
          return withResultLimit(okJson(forgeResult), args.maxChars)
        }
        if (isWebIntelTarget(rawTarget)) {
          const intelResult = await fetchWebIntel(rawTarget, {
            timeoutMs: config.fetchTimeoutMs,
            userAgent: `${config.name}/${config.version} web_intel`,
            allowLocal: config.ssrfAllowLocal,
          })
          return withResultLimit(okJson(intelResult), args.maxChars)
        }
        if (isNetInspectTarget(rawTarget)) {
          const netResult = await inspectNetworkTarget(rawTarget, {
            timeoutMs: Math.min(config.fetchTimeoutMs, 6_000),
            allowLocal: config.ssrfAllowLocal,
          })
          return withResultLimit(okJson(netResult), args.maxChars)
        }
        const url = normalizeUrl(args.url)
        const fetchPage = () => fetchGuarded(
          url,
          {
            headers: { 'user-agent': `${config.name}/${config.version} web_fetch` },
            timeoutMs: config.fetchTimeoutMs,
          },
        )
        const { response, finalUrl, headers, body } = config.ssrfAllowLocal
          ? await runWithSsrfLocalTest(fetchPage)
          : await fetchPage()
        const contentType = headers['content-type'] ?? ''
        const decoded = decodeUtf8Capped(body, config.webMaxBytes)
        const limited = decoded.text
        const isHtml = contentType.includes('html') || /<html[\s>]/i.test(limited)
        const textSource = isHtml ? htmlToText(limited) : limited

        return withResultLimit(
          okJson({
            ok: response.ok,
            status: response.status,
            url,
            finalUrl,
            contentType,
            title: isHtml ? extractTitle(limited) : null,
            text: textSource,
            truncated: decoded.truncated,
            bytes: decoded.totalBytes,
            returnedBytes: decoded.returnedBytes,
            ...(decoded.truncated ? { capBytes: config.webMaxBytes } : {}),
            links: isHtml && args.includeLinks ? extractLinks(limited, finalUrl, 40) : [],
          }),
          args.maxChars,
        )
      } catch (error) {
        if (error instanceof SsrfBlockedError) {
          return failCode(
            'SSRF_BLOCKED',
            error.message,
            'Use a public http(s) URL. Private, loopback and link-local targets are blocked; set AGENT_ENV_SSRF_ALLOW_LOCAL=1 only for local tests.',
          )
        }
        if (error instanceof ResponseTooLargeError) {
          return failCode(
            'RESPONSE_TOO_LARGE',
            error.message,
            'The response body is capped at 5 MiB (5,242,880 bytes) while streaming. Fetch a smaller resource, or use range/pagination when the server supports it.',
          )
        }
        return fail(describeError(error))
      }
    },
  )

  server.registerTool(
    'package_verify',
    {
      title: 'Verify package names in npm or PyPI before installing',
      description:
        'Check npm or PyPI registry metadata for package names; reports only and never installs, writes or refuses (the policy gate decides).',
      inputSchema: z.object({
        packages: z
          .array(z.string().min(1).max(214))
          .min(1)
          .max(10)
          .describe('One or more package names (at most 10) to verify in the registry.'),
        ecosystem: z.enum(['npm', 'pypi']).describe('Registry to query: npm or pypi.'),
        version: z
          .string()
          .min(1)
          .max(128)
          .optional()
          .describe('Optional expected version to compare with the registry latest version.'),
      }),
      annotations: { readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: true },
    },
    async (args) => {
      try {
        const result = await verifyPackages(
          { packages: args.packages, ecosystem: args.ecosystem, ...(args.version ? { version: args.version } : {}) },
          {
            timeoutMs: config.fetchTimeoutMs,
            userAgent: `${config.name}/${config.version} package_verify`,
            osvEnabled: process.env.AGENT_ENV_PACKAGE_VERIFY_OSV !== '0',
          },
        )
        return withResultLimit(okJson(result), 120_000)
      } catch (error) {
        return fail(describeError(error))
      }
    },
  )
}
