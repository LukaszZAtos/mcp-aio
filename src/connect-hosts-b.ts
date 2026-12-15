import type { HostConfig } from './connect-types'

export const HOSTS_B: HostConfig[] = [
  {
    id: 'codex',
    label: 'Codex',
    doc: 'codex.md',
    note: 'Codex sends the variable named in bearer_token_env_var as Authorization: Bearer <value>.',
    options: [
      {
        label: 'Config · ~/.codex/config.toml or .codex/config.toml',
        code: [
          '[mcp_servers.mcp-aio]',
          'url = "https://mcp.zielu.uk/mcp?profile=gateway"',
          'bearer_token_env_var = "AENV_TOKEN"',
        ].join('\n'),
      },
    ],
  },
  {
    id: 'windsurf',
    label: 'Windsurf',
    doc: 'windsurf.md',
    note: 'Uses serverUrl and headers. Windsurf interpolates ${env:AENV_TOKEN}; restart it after changing the variable.',
    options: [
      {
        label: 'Config · mcp_config.json',
        code: [
          '{',
          '  "mcpServers": {',
          '    "mcp-aio": {',
          '      "serverUrl": "https://mcp.zielu.uk/mcp?profile=gateway",',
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
