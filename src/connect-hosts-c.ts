import type { HostConfig } from './connect-types'

export const HOSTS_C: HostConfig[] = [
  {
    id: 'vscode',
    label: 'VS Code',
    doc: 'vscode.md',
    note: 'Both options use "type": "http". Option A is the workspace .mcp.json for the Copilot harness; Option B is the editor-managed .vscode/mcp.json.',
    options: [
      {
        label: 'Option A · workspace .mcp.json (Copilot harness)',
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
      {
        label: 'Option B · .vscode/mcp.json (editor-managed / Local harness)',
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
          '      "url": "https://mcp.zielu.uk/mcp?profile=gateway",',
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
