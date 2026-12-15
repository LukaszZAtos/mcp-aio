import type { HostConfig } from './connect-types'

export const HOSTS_D: HostConfig[] = [
  {
    id: 'gemini-cli',
    label: 'Gemini CLI',
    doc: 'gemini-cli.md',
    note: 'Uses httpUrl for Streamable HTTP and an alias without underscores (mcp-aio, not mcp_aio). Gemini CLI expands $AENV_TOKEN.',
    options: [
      {
        label: 'Config · .gemini/settings.json',
        code: [
          '{',
          '  "mcpServers": {',
          '    "mcp-aio": {',
          '      "httpUrl": "https://mcp.zielu.uk/mcp?profile=gateway",',
          '      "headers": {',
          '        "Authorization": "Bearer $AENV_TOKEN"',
          '      }',
          '    }',
          '  }',
          '}',
        ].join('\n'),
      },
    ],
  },
]
