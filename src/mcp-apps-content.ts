import {
  budgetHtml as renderBudgetHtml,
  diffHtml as renderDiffHtml,
  serverStatusHtml,
} from '../console/agent-env-mcp-server/src/mcp-apps/views'
import { SAMPLE_BUDGET, SAMPLE_DIFF, SAMPLE_STATUS } from './mcp-apps-data'

/*
  The HTML comes from the canonical generators in console/agent-env-mcp-server
  at build time, so the page embeds the exact same document the server returns
  for each ui://mcp-aio/ resource. Titles, captions and sources live in the
  i18n catalogs.
*/
export const MCP_APPS_REF = '61a7b23'

export type McpApp = {
  id: 'status' | 'diff' | 'budget'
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
    html: serverStatusHtml(),
    data: SAMPLE_STATUS,
    height: 536,
    heightWide: 488,
  },
  {
    id: 'diff',
    tool: 'mcp_apps_diff',
    uri: 'ui://mcp-aio/diff',
    html: renderDiffHtml(),
    data: SAMPLE_DIFF,
    height: 642,
    heightWide: 608,
  },
  {
    id: 'budget',
    tool: 'mcp_apps_budget',
    uri: 'ui://mcp-aio/budget',
    html: renderBudgetHtml(),
    data: SAMPLE_BUDGET,
    height: 570,
    heightWide: 548,
  },
]
