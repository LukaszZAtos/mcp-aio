import type { HostConfig } from './connect-types'

export const HOSTS_D: HostConfig[] = [
  {
    id: 'gemini-cli',
    label: 'Gemini CLI',
    doc: 'gemini-cli.md',
    options: [
      {
        id: 'config',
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
