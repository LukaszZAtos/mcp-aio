import type { HostConfig } from './connect-types'

export const HOSTS_C: HostConfig[] = [
  {
    id: 'vscode',
    label: 'VS Code',
    doc: 'vscode.md',
    options: [
      {
        id: 'workspace',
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
      {
        id: 'editor',
        code: [
          '{',
          '  "inputs": [',
          '    {',
          '      "type": "promptString",',
          '      "id": "aenv-token",',
          '      "description": "MCP-AIO token (aenv_...)",',
          '      "password": true',
          '    }',
          '  ],',
          '  "servers": {',
          '    "mcp-aio": {',
          '      "type": "http",',
          '      "url": "https://your-server.example/mcp?profile=gateway",',
          '      "headers": {',
          '        "Authorization": "Bearer ${input:aenv-token}"',
          '      }',
          '    }',
          '  }',
          '}',
        ].join('\n'),
      },
    ],
  },
]
