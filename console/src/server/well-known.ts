/**
 * Roadmap P9 and R82: metadata a client reads before it talks to `/mcp`.
 *
 * The identity lives in `agent-env-mcp-server/src/lib/server-identity.ts`, so
 * the legacy well-known routes, the Server Card, the AI Catalog and the live
 * `server/discover` all quote the same name, endpoint and version.
 */
import {
  MCP_ENDPOINT,
  MCP_SERVER_NAME,
  MCP_TRANSPORT,
} from '../../agent-env-mcp-server/src/lib/server-identity.js'

export {
  MCP_AUTH,
  MCP_ENDPOINT,
  MCP_PROTOCOL_ERAS,
  MCP_REGISTRY_NAME,
  MCP_SERVER_NAME,
  MCP_TRANSPORT,
  SERVER_CARD_NAME,
  readProductVersion,
} from '../../agent-env-mcp-server/src/lib/server-identity.js'

export function protectedResourceMetadataUrl(baseUrl: string): string {
  return `${baseUrl.replace(/\/+$/, '')}/.well-known/oauth-protected-resource`
}

export const AGENT_FEEDBACK_SPEC_VERSION = '0.1'
export const AGENT_FEEDBACK_MEDIA_TYPE = 'application/json'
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
