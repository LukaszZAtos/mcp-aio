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
  {
    id: 'hermes-agent',
    label: 'Hermes Agent',
    doc: 'hermes.md',
    options: [
      {
        id: 'config',
        code: [
          'mcp_servers:',
          '  mcp-aio:',
          '    url: "https://mcp.zielu.uk/mcp?profile=gateway"',
          '    headers:',
          '      Authorization: "Bearer ${AENV_TOKEN}"',
        ].join('\n'),
      },
      {
        id: 'cli',
        code: [
          'hermes mcp add mcp-aio --url https://mcp.zielu.uk/mcp?profile=gateway',
          'hermes mcp test mcp-aio',
          'hermes mcp list',
          'hermes mcp configure mcp-aio',
        ].join('\n'),
      },
    ],
  },
  {
    id: 'kiro',
    label: 'Kiro',
    doc: 'kiro.md',
    options: [
      {
        id: 'config',
        code: [
          '{',
          '  "mcpServers": {',
          '    "mcp-aio": {',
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
        id: 'cli',
        code: [
          'kiro-cli mcp add --name mcp-aio --url https://mcp.zielu.uk/mcp?profile=gateway --scope global',
        ].join('\n'),
      },
    ],
  },
]
