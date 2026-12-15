import type { HostConfig } from './connect-types'

export const HOSTS_A: HostConfig[] = [
  {
    id: 'claude-code',
    label: 'Claude Code',
    doc: 'claude-code.md',
    note: 'Requires "type": "http". Claude Code expands ${AENV_TOKEN} from the environment; keep the token out of the file.',
    options: [
      {
        label: 'Project config · .mcp.json',
        code: [
          '{',
          '  "mcpServers": {',
          '    "mcp-aio": {',
          '      "type": "http",',
          '      "url": "https://mcp.zielu.uk/mcp?profile=gateway",',
          '      "headers": {',
          '        "Authorization": "Bearer ${AENV_TOKEN}"',
          '      }',
          '    }',
          '  }',
          '}',
        ].join('\n'),
      },
    ],
  },
]
