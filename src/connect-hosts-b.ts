import type { HostConfig } from './connect-types'

export const HOSTS_B: HostConfig[] = [
  {
    id: 'codex',
    label: 'Codex',
    doc: 'codex.md',
    options: [
      {
        id: 'config',
        code: [
          '[mcp_servers.mcp-aio]',
          'url = "https://your-server.example/mcp?profile=gateway"',
          'bearer_token_env_var = "AENV_TOKEN"',
        ].join('\n'),
      },
    ],
  },
  {
    id: 'windsurf',
    label: 'Devin Desktop',
    doc: 'windsurf.md',
    options: [
      {
        id: 'config',
        code: [
          '{',
          '  "mcpServers": {',
          '    "mcp-aio": {',
          '      "serverUrl": "https://your-server.example/mcp?profile=gateway",',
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
