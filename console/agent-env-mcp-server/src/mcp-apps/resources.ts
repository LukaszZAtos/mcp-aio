import type { McpServer } from '@modelcontextprotocol/server'

import { budgetHtml, diffHtml, oobApprovalsHtml, serverStatusHtml, tokenBudgetHtml } from './views.js'
import { MCP_APPS_MIME_TYPE, MCP_APPS_RESOURCES } from './spec.js'

interface UiResourceDefinition {
  name: string
  uri: string
  title: string
  description: string
  html: () => string
}

const UI_RESOURCES: UiResourceDefinition[] = [
  {
    name: 'mcp-apps-server-status',
    uri: MCP_APPS_RESOURCES.serverStatus,
    title: 'MCP-AIO server status and OOB approvals view',
    description:
      'Interactive MCP Apps view of the server version, profiles, tool count, last eval, last trace and pending out-of-band approvals with admin Approve/Reject actions. Read by the host after mcp_apps_status.',
    html: serverStatusHtml,
  },
  {
    name: 'mcp-apps-diff',
    uri: MCP_APPS_RESOURCES.diff,
    title: 'MCP-AIO diff view',
    description:
      'Interactive MCP Apps view of a unified workspace diff with additions, deletions and coloured hunks. Read by the host after mcp_apps_diff.',
    html: diffHtml,
  },
  {
    name: 'mcp-apps-budget',
    uri: MCP_APPS_RESOURCES.budget,
    title: 'MCP-AIO budget, token cost and forecast view',
    description:
      'Interactive MCP Apps view of budget envelopes, spend, remaining limits, state, recent journal events and admin-only R210 per-token period budgets with a linear forecast. Read by the host after mcp_apps_budget.',
    html: budgetHtml,
  },
  {
    name: 'mcp-apps-token-budget',
    uri: MCP_APPS_RESOURCES.tokenBudget,
    title: 'MCP-AIO token cost and budget view',
    description:
      'Focused MCP Apps view of per-token day, week and month budgets: limitTokens, limitUsd, warningPct, state and forecast. Admin scope is required for token data; non-admin results show a restricted notice.',
    html: tokenBudgetHtml,
  },
  {
    name: 'mcp-apps-oob-approvals',
    uri: MCP_APPS_RESOURCES.oobApprovals,
    title: 'MCP-AIO OOB approvals view',
    description:
      'Focused MCP Apps view of pending out-of-band approvals with safe fields and Approve/Reject actions. Admin scope is required; arguments, digests, secrets and raw tokens are never included.',
    html: oobApprovalsHtml,
  },
]

/**
 * Registers the five `ui://` resources with `mimeType: text/html;profile=mcp-app`.
 *
 * The documents load nothing from the network, so `_meta.ui.csp` declares no
 * external origins and the host applies its restrictive default policy. The
 * same metadata goes on the listing entry and on the `resources/read` content,
 * because hosts read it from the read result and fall back to the listing.
 */
export function registerMcpAppsResources(server: McpServer): void {
  for (const resource of UI_RESOURCES) {
    const uiMeta = { ui: { prefersBorder: true } }
    server.registerResource(
      resource.name,
      resource.uri,
      {
        title: resource.title,
        description: resource.description,
        mimeType: MCP_APPS_MIME_TYPE,
        _meta: uiMeta,
      },
      async (uri) => ({
        contents: [
          {
            uri: uri.href,
            mimeType: MCP_APPS_MIME_TYPE,
            text: resource.html(),
            _meta: uiMeta,
          },
        ],
      }),
    )
  }
}
