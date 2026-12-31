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
          '      "httpUrl": "https://your-server.example/mcp?profile=gateway",',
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
          '    url: "https://your-server.example/mcp?profile=gateway"',
          '    headers:',
          '      Authorization: "Bearer ${AENV_TOKEN}"',
        ].join('\n'),
      },
      {
        id: 'cli',
        code: [
          'hermes mcp add mcp-aio --url https://your-server.example/mcp?profile=gateway',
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
        id: 'cli',
        code: [
          'kiro-cli mcp add --name mcp-aio --url https://your-server.example/mcp?profile=gateway --scope global',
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
          '      "url": "https://your-server.example/mcp?profile=gateway",',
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
          '    uri: "https://your-server.example/mcp?profile=gateway"',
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
          '  --server-url "https://your-server.example/mcp?profile=gateway" --method tools/list',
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
    id: 'openclaw',
    label: 'OpenClaw',
    doc: 'openclaw.md',
    options: [
      {
        id: 'config',
        code: [
          '{',
          '  "mcp": {',
          '    "servers": {',
          '      "mcp-aio": {',
          '        "url": "https://your-server.example/mcp?profile=gateway"',
          '      }',
          '    }',
          '  }',
          '}',
        ].join('\n'),
      },
    ],
  },
  {
    id: 'opencode',
    label: 'OpenCode',
    doc: 'opencode.md',
    options: [
      {
        id: 'config',
        code: [
          '{',
          '  "mcp": {',
          '    "servers": {',
          '      "mcp-aio": {',
          '        "type": "remote",',
          '        "url": "https://your-server.example/mcp?profile=gateway"',
          '      }',
          '    }',
          '  }',
          '}',
        ].join('\n'),
      },
    ],
  },
  {
    id: 'antigravity',
    label: 'Google Antigravity',
    doc: 'antigravity.md',
    options: [
      {
        id: 'config',
        code: [
          '{',
          '  "mcpServers": {',
          '    "mcp-aio": {',
          '      "serverUrl": "https://your-server.example/mcp?profile=gateway"',
          '    }',
          '  }',
          '}',
        ].join('\n'),
      },
    ],
  },
  {
    id: 'grok-build',
    label: 'Grok Build',
    doc: 'grok-build.md',
    options: [
      {
        id: 'config',
        code: [
          '[mcp_servers.mcp-aio]',
          'url = "https://your-server.example/mcp?profile=gateway"',
        ].join('\n'),
      },
    ],
  },
  {
    id: 'postman',
    label: 'Postman',
    doc: 'postman.md',
    options: [
      {
        id: 'config',
        code: [
          'https://your-server.example/mcp?profile=gateway',
        ].join('\n'),
      },
    ],
  },
  {
    id: 'microsoft-365-copilot',
    label: 'Microsoft 365 Copilot',
    doc: 'microsoft-365-copilot.md',
    options: [
      {
        id: 'config',
        code: [
          'https://your-server.example/mcp?profile=gateway',
        ].join('\n'),
      },
    ],
  },
]
