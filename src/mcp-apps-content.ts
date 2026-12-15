import {
  budgetHtml as renderBudgetHtml,
  diffHtml as renderDiffHtml,
  serverStatusHtml,
} from '../console/agent-env-mcp-server/src/mcp-apps/views'
import { SAMPLE_BUDGET, SAMPLE_DIFF, SAMPLE_STATUS } from './mcp-apps-data'

/* Copy for the MCP Apps section: three read-only tools with self-contained views.
   The HTML comes from the canonical generators in console/agent-env-mcp-server
   at build time, so the page embeds the exact same document the server returns
   for each ui://mcp-aio/ resource. */
export const MCP_APPS_HEAD = {
  eyebrow: 'MCP Apps',
  title: 'The server that draws in your client',
  sub: 'Three read-only tools return the same result as text on every host, and a self-contained HTML view in a client that asks for MCP Apps.',
} as const

export const MCP_APPS_SOURCE = {
  docs: {
    label: 'console/docs/mcp-apps.md',
    href: 'https://github.com/LukaszZAtos/mcp-aio/blob/main/console/docs/mcp-apps.md',
  },
  views: {
    label: 'console/agent-env-mcp-server/src/mcp-apps/views.ts',
    href: 'https://github.com/LukaszZAtos/mcp-aio/blob/main/console/agent-env-mcp-server/src/mcp-apps/views.ts',
  },
  resources: {
    label: 'resources.ts',
    href: 'https://github.com/LukaszZAtos/mcp-aio/blob/main/console/agent-env-mcp-server/src/mcp-apps/resources.ts',
  },
  date: '15 Dec 2026',
  ref: '61a7b23',
} as const

export const MCP_APPS = [
  {
    id: 'status',
    tool: 'mcp_apps_status',
    uri: 'ui://mcp-aio/server-status',
    title: 'MCP-AIO server status sample view',
    html: serverStatusHtml(),
    data: SAMPLE_STATUS,
    height: 536,
    heightWide: 488,
    caption:
      'Server name and version, tool and group counts, all seven client profiles, the last eval and the last trace. Sample data: repo facts and console/docs/proof-agent-ux/eval.json.',
  },
  {
    id: 'diff',
    tool: 'mcp_apps_diff',
    uri: 'ui://mcp-aio/diff',
    title: 'MCP-AIO diff sample view',
    html: renderDiffHtml(),
    data: SAMPLE_DIFF,
    height: 642,
    heightWide: 608,
    caption:
      'Read-only unified diff for one workspace path, with additions, deletions and coloured hunks. Sample data: the README.md diff from commit 61a7b23.',
  },
  {
    id: 'budget',
    tool: 'mcp_apps_budget',
    uri: 'ui://mcp-aio/budget',
    title: 'MCP-AIO budget sample view',
    html: renderBudgetHtml(),
    data: SAMPLE_BUDGET,
    height: 570,
    heightWide: 548,
    caption:
      'Budget envelopes with limits, spend, remaining amounts, states ok, degrade and stop, plus recent journal events. Sample data: the envelope values from the repository tests.',
  },
] as const
