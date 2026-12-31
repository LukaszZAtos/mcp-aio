import type { HostConfig } from './connect-types'

export const HOSTS_A: HostConfig[] = [
  {
    id: 'claude-code',
    label: 'Claude Code',
    doc: 'claude-code.md',
    options: [
      {
        id: 'project',
        code: [
          '{',
          '  "mcpServers": {',
          '    "mcp-aio": {',
          '      "type": "http",',
          '      "url": "https://your-server.example/mcp?profile=gateway",',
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
  {
    id: 'cursor',
    label: 'Cursor',
    doc: 'cursor.md',
    options: [
      {
        id: 'config',
        code: [
          '{',
          '  "mcpServers": {',
          '    "mcp-aio": {',
          '      "url": "https://your-server.example/mcp?profile=gateway",',
          '      "headers": {',
          '        "Authorization": "Bearer ${env:AENV_TOKEN}"',
          '      }',
          '    }',
          '  }',
          '}',
        ].join('\n'),
      },
    ],
  },
]
