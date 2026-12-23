import {
  approvalsTasksHtml as renderApprovalsTasksHtml,
  budgetHtml as renderBudgetHtml,
  codeHealthHtml as renderCodeHealthHtml,
  diffHtml as renderDiffHtml,
  memoryExplorerHtml as renderMemoryExplorerHtml,
  oobApprovalsHtml as renderOobApprovalsHtml,
  securityScanHtml as renderSecurityScanHtml,
  serverStatusHtml,
  testInspectorHtml as renderTestInspectorHtml,
  tokenBudgetHtml as renderTokenBudgetHtml,
} from '../console/agent-env-mcp-server/src/mcp-apps/views'
import {
  SAMPLE_APPROVALS,
  SAMPLE_APPROVALS_TASKS,
  SAMPLE_BUDGET,
  SAMPLE_CODE_HEALTH,
  SAMPLE_DIFF,
  SAMPLE_MEMORY_EXPLORER,
  SAMPLE_SECURITY_SCAN,
  SAMPLE_STATUS,
  SAMPLE_TEST_INSPECTOR,
  SAMPLE_TOKEN_BUDGET,
} from './mcp-apps-data'

/*
  The HTML comes from the canonical generators in console/agent-env-mcp-server
  at build time, so the page embeds the exact same document the server returns
  for each ui://mcp-aio/ resource. Titles, captions and sources live in the
  i18n catalogs.
*/
export const MCP_APPS_REF = '61a7b23'

/* The canonical view documents have no landmark around their body content.
   Wrap them in a main landmark for the embedded preview only; the server
   still serves the exact original document from console/agent-env-mcp-server. */
const embedInMain = (html: string) =>
  html.replace(/<body([^>]*)>/i, '<body$1><main>').replace(/<\/body>/i, '</main></body>')

export type McpApp = {
  id:
    | 'status'
    | 'diff'
    | 'budget'
    | 'tokenBudget'
    | 'oobApprovals'
    | 'approvalsTasks'
    | 'memoryExplorer'
    | 'testInspector'
    | 'codeHealth'
    | 'secretScan'
  tool: string
  uri: string
  html: string
  data: unknown
  height: number
  heightWide: number
}

export const MCP_APPS: McpApp[] = [
  {
    id: 'status',
    tool: 'mcp_apps_status',
    uri: 'ui://mcp-aio/server-status',
    html: embedInMain(serverStatusHtml()),
    data: SAMPLE_STATUS,
    height: 760,
    heightWide: 700,
  },
  {
    id: 'diff',
    tool: 'mcp_apps_diff',
    uri: 'ui://mcp-aio/diff',
    html: embedInMain(renderDiffHtml()),
    data: SAMPLE_DIFF,
    height: 642,
    heightWide: 608,
  },
  {
    id: 'budget',
    tool: 'mcp_apps_budget',
    uri: 'ui://mcp-aio/budget',
    html: embedInMain(renderBudgetHtml()),
    data: SAMPLE_BUDGET,
    height: 880,
    heightWide: 800,
  },
  {
    id: 'tokenBudget',
    tool: 'mcp_apps_budget',
    uri: 'ui://mcp-aio/token-budget',
    html: embedInMain(renderTokenBudgetHtml()),
    data: SAMPLE_TOKEN_BUDGET,
    height: 480,
    heightWide: 440,
  },
  {
    id: 'oobApprovals',
    tool: 'mcp_apps_status',
    uri: 'ui://mcp-aio/oob-approvals',
    html: embedInMain(renderOobApprovalsHtml()),
    data: SAMPLE_APPROVALS,
    height: 440,
    heightWide: 400,
  },
  {
    id: 'approvalsTasks',
    tool: 'task_list',
    uri: 'ui://mcp-aio/approvals-tasks',
    html: embedInMain(renderApprovalsTasksHtml()),
    data: SAMPLE_APPROVALS_TASKS,
    height: 560,
    heightWide: 520,
  },
  {
    id: 'memoryExplorer',
    tool: 'knowledge_context',
    uri: 'ui://mcp-aio/memory-explorer',
    html: embedInMain(renderMemoryExplorerHtml()),
    data: SAMPLE_MEMORY_EXPLORER,
    height: 820,
    heightWide: 760,
  },
  {
    id: 'testInspector',
    tool: 'test_failures',
    uri: 'ui://mcp-aio/test-inspector',
    html: embedInMain(renderTestInspectorHtml()),
    data: SAMPLE_TEST_INSPECTOR,
    height: 780,
    heightWide: 720,
  },
  {
    id: 'codeHealth',
    tool: 'code_health',
    uri: 'ui://mcp-aio/code-health',
    html: embedInMain(renderCodeHealthHtml()),
    data: SAMPLE_CODE_HEALTH,
    height: 620,
    heightWide: 580,
  },
  {
    id: 'secretScan',
    tool: 'secret_scan',
    uri: 'ui://mcp-aio/security-scan',
    html: embedInMain(renderSecurityScanHtml()),
    data: SAMPLE_SECURITY_SCAN,
    height: 760,
    heightWide: 700,
  },
]
