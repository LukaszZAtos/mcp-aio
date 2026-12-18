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
  {
    id: 'copilot-cli',
    label: 'GitHub Copilot CLI',
    doc: 'copilot-cli.md',
    options: [
      {
        id: 'config',
        code: [
          '{',
          '  "mcpServers": {',
          '    "mcp-aio": {',
          '      "type": "http",',
          '      "url": "https://mcp.zielu.uk/mcp?profile=gateway",',
          '      "tools": ["*"]',
          '    }',
          '  }',
          '}',
        ].join('\n'),
      },
    ],
  },
  {
    id: 'goose',
    label: 'Goose',
    doc: 'goose.md',
    options: [
      {
        id: 'config',
        code: [
          'extensions:',
          '  mcp-aio:',
          '    type: streamable_http',
          '    uri: "https://mcp.zielu.uk/mcp?profile=gateway"',
          '    enabled: true',
          '    timeout: 300',
        ].join('\n'),
      },
    ],
  },
  {
    id: 'inspector',
    label: 'MCP Inspector',
    doc: 'inspector.md',
    options: [
      {
        id: 'cli',
        code: [
          'npx @modelcontextprotocol/inspector --cli --transport http \\',
          '  --server-url "https://mcp.zielu.uk/mcp?profile=gateway" --method tools/list',
        ].join('\n'),
      },
    ],
  },
  {
    id: 'claude-desktop',
    label: 'Claude Desktop',
    doc: 'claude-desktop.md',
    options: [
      {
        id: 'config',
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
  {
    id: 'zed',
    label: 'Zed',
    doc: 'zed.md',
    options: [
      {
        id: 'config',
        code: [
          '{',
          '  "context_servers": {',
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
    ],
  },
  {
    id: 'continue',
    label: 'Continue',
    doc: 'continue.md',
    options: [
      {
        id: 'config',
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
