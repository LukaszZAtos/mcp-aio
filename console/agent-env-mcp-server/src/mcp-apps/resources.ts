import type { McpServer } from '@modelcontextprotocol/server'

import {
  MCP_APPS_MIME_TYPE,
  MCP_APPS_RESOURCE_DISPLAY_MODE_META,
  MCP_APPS_RESOURCES,
  mcpAppsDisplayModeMeta,
} from './spec.js'

type ViewFunction =
  | 'approvalsTasksHtml'
  | 'budgetHtml'
  | 'codeHealthHtml'
  | 'diffHtml'
  | 'memoryExplorerHtml'
  | 'oobApprovalsHtml'
  | 'securityScanHtml'
  | 'serverStatusHtml'
  | 'testInspectorHtml'
  | 'tokenBudgetHtml'

interface UiResourceDefinition {
  name: string
  uri: string
  title: string
  description: string
  html: ViewFunction
}

const UI_RESOURCES: UiResourceDefinition[] = [
  {
    name: 'mcp-apps-server-status',
    uri: MCP_APPS_RESOURCES.serverStatus,
    title: 'MCP-AIO server status and OOB approvals view',
    description:
      'Interactive MCP Apps view of the server version, profiles, tool count, last eval, last trace and pending out-of-band approvals with admin Approve/Reject actions. Read by the host after mcp_apps_status.',
    html: 'serverStatusHtml',
  },
  {
    name: 'mcp-apps-diff',
    uri: MCP_APPS_RESOURCES.diff,
    title: 'MCP-AIO diff view',
    description:
      'Interactive MCP Apps view of a unified workspace diff with additions, deletions and coloured hunks. Read by the host after mcp_apps_diff.',
    html: 'diffHtml',
  },
  {
    name: 'mcp-apps-budget',
    uri: MCP_APPS_RESOURCES.budget,
    title: 'MCP-AIO budget, token cost and forecast view',
    description:
      'Interactive MCP Apps view of budget envelopes, spend, remaining limits, state, recent journal events and admin-only R210 per-token period budgets with a linear forecast. Read by the host after mcp_apps_budget.',
    html: 'budgetHtml',
  },
  {
    name: 'mcp-apps-token-budget',
    uri: MCP_APPS_RESOURCES.tokenBudget,
    title: 'MCP-AIO token cost and budget view',
    description:
      'Focused MCP Apps view of per-token day, week and month budgets: limitTokens, limitUsd, warningPct, state and forecast. Admin scope is required for token data; non-admin results show a restricted notice.',
    html: 'tokenBudgetHtml',
  },
  {
    name: 'mcp-apps-oob-approvals',
    uri: MCP_APPS_RESOURCES.oobApprovals,
    title: 'MCP-AIO OOB approvals view',
    description:
      'Focused MCP Apps view of pending out-of-band approvals with safe fields and Approve/Reject actions. Admin scope is required; arguments, digests, secrets and raw tokens are never included.',
    html: 'oobApprovalsHtml',
  },
  {
    name: 'mcp-apps-approvals-tasks',
    uri: MCP_APPS_RESOURCES.approvalsTasks,
    title: 'MCP-AIO approvals and tasks board',
    description:
      'Focused MCP Apps board of shared tasks (id, title, status, counts) and pending out-of-band approvals from the existing read-only task_list and mcp_apps_status tools. Safe fields only; approval arguments, digests, secrets and task notes are never rendered.',
    html: 'approvalsTasksHtml',
  },
  {
    name: 'mcp-apps-memory-explorer',
    uri: MCP_APPS_RESOURCES.memoryExplorer,
    title: 'MCP-AIO memory and knowledge explorer',
    description:
      'Focused MCP Apps explorer of memory keys and tags, skills, reflections, knowledge vault entries, RAG collections and graph entities returned by existing read-only memory and knowledge tools. Memory values, excerpts and raw content are never rendered.',
    html: 'memoryExplorerHtml',
  },
  {
    name: 'mcp-apps-test-inspector',
    uri: MCP_APPS_RESOURCES.testInspector,
    title: 'MCP-AIO test and sandbox inspector',
    description:
      'Focused read-only MCP Apps inspector of the last tool test run (run id, counts, failure names and locations) and sandbox cells and executions (status, exit code, duration) from test_failures and sandbox_list. Failure messages, output tails, stdout, stderr, arguments and return values are never rendered.',
    html: 'testInspectorHtml',
  },
  {
    name: 'mcp-apps-code-health',
    uri: MCP_APPS_RESOURCES.codeHealth,
    title: 'MCP-AIO code health hints view',
    description:
      'Focused read-only MCP Apps view of static code health hints from code_health: action, files and lines scanned, complexity threshold, truncated flag, warnings and findings with rule, kind, severity, file, line, end line, symbol, metric and message. Raw source lines are never shown.',
    html: 'codeHealthHtml',
  },
  {
    name: 'mcp-apps-security-scan',
    uri: MCP_APPS_RESOURCES.securityScan,
    title: 'MCP-AIO security scan findings view',
    description:
      'Focused read-only MCP Apps view of redacted secret scan findings from secret_scan: source, target kind, path, scope, staged state, scanned counts, findings with rule, kind, severity, file, line, server-redacted match and likelyTestFixture, skipped files and warnings. Full secrets and file contents are never shown.',
    html: 'securityScanHtml',
  },
]

/**
 * Registers the ten `ui://` resources with `mimeType: text/html;profile=mcp-app`.
 *
 * The documents load nothing from the network, so `_meta.ui.csp` declares no
 * external origins and the host applies its restrictive default policy. The
 * same metadata goes on the listing entry and on the `resources/read` content,
 * because hosts read it from the read result and fall back to the listing.
 */
export function registerMcpAppsResources(server: McpServer): void {
  // R305 / T82: draft ext-apps 2.2.0 fields, gated by one constant in spec.ts.
  const displayModeMeta = MCP_APPS_RESOURCE_DISPLAY_MODE_META ? mcpAppsDisplayModeMeta() : {}
  const uiMeta = { ui: { prefersBorder: true, ...displayModeMeta } }
  for (const resource of UI_RESOURCES) {
    server.registerResource(
      resource.name,
      resource.uri,
      {
        title: resource.title,
        description: resource.description,
        mimeType: MCP_APPS_MIME_TYPE,
        _meta: uiMeta,
      },
      async (uri) => {
        // R349: the HTML documents stay in a lazy chunk until a host reads one.
        const views = await import('./views.js')
        return {
          contents: [
            {
              uri: uri.href,
              mimeType: MCP_APPS_MIME_TYPE,
              text: views[resource.html](),
              _meta: uiMeta,
            },
          ],
        }
      },
    )
  }
}
