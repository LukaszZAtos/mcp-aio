import { readFileSync } from 'node:fs'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

/**
 * Roadmap P9: the metadata a client reads before it talks to `/mcp`.
 *
 * The name and the version come from one place. `src/facts.ts` at the
 * repository root is the file the page, the registry entry and this server
 * quote; `scripts/check-facts.mjs` keeps it equal to `console/package.json`, so
 * the console version is the fallback when the console runs outside the
 * repository (a packed install, a container).
 */
export const MCP_SERVER_NAME = 'agent-env'
export const MCP_REGISTRY_NAME = 'io.github/LukaszZAtos/agent-env-mcp-server'
export const MCP_TRANSPORT = 'streamable-http'
export const MCP_ENDPOINT = '/mcp'
export const MCP_AUTH = 'bearer'

export function protectedResourceMetadataUrl(baseUrl: string): string {
  return `${baseUrl.replace(/\/+$/, '')}/.well-known/oauth-protected-resource`
}

declare const __BUILD_PRODUCT_VERSION__: string | undefined

const VERSION_PATTERN = /version:\s*'([^']+)'/

/**
 * Read the product version from `src/facts.ts`. The console runs from
 * `console/`, so the file sits one level up; a direct run from the repository
 * root finds it in place. Nothing here is typed by hand.
 */
export function readProductVersion(fallback: string): string {
  if (typeof __BUILD_PRODUCT_VERSION__ === 'string' && __BUILD_PRODUCT_VERSION__) return __BUILD_PRODUCT_VERSION__
  const here = dirname(fileURLToPath(import.meta.url))
  const candidates = [
    resolve(process.cwd(), 'src', 'facts.ts'),
    resolve(process.cwd(), '..', 'src', 'facts.ts'),
    resolve(here, '..', '..', '..', 'src', 'facts.ts'),
    join(process.cwd(), 'src', 'facts.ts'),
  ]
  for (const path of candidates) {
    try {
      const match = VERSION_PATTERN.exec(readFileSync(path, 'utf8'))
      if (match?.[1]) return match[1]
    } catch {
      // The next candidate may exist; the fallback is always there.
    }
  }
  return fallback
}

export const AGENT_FEEDBACK_SPEC_VERSION = '0.1'
export const AGENT_FEEDBACK_TOOL = 'submit_feedback'
export const AGENT_FEEDBACK_LINK = '</feedback>; rel="agent-feedback"'
export const AGENT_FEEDBACK_MAX_BYTES = 16_384

/**
 * R78: discovery document for the Agent Feedback Protocol v0.1. Our feedback
 * endpoint is the MCP tool submit_feedback, so `endpoint` points at /mcp and
 * `tool` names the tool. The fixed `max_bytes` is the protocol body limit.
 */
export function agentFeedbackDiscovery(
  baseUrl: string,
  options: { types: readonly string[]; maxMessageChars: number; maxPerHour: number },
): Record<string, unknown> {
  const base = baseUrl.replace(/\/+$/, '')
  return {
    spec_version: AGENT_FEEDBACK_SPEC_VERSION,
    service: MCP_SERVER_NAME,
    endpoint: `${base}${MCP_ENDPOINT}`,
    tool: AGENT_FEEDBACK_TOOL,
    transport: MCP_TRANSPORT,
    types: [...options.types],
    max_bytes: AGENT_FEEDBACK_MAX_BYTES,
    max_message_chars: options.maxMessageChars,
    auth: 'optional',
    rate_limit: { per_hour: options.maxPerHour },
  }
}
