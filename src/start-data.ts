/*
  Exact host configs for the "Start in 2 minutes" section. The endpoint,
  env variable names and file paths come from console/docs/hosts/*.md and
  console/README.md. No token value appears in any block: only placeholders
  and environment variable names.
*/
export type StartBlock = {
  id: string
  file: string
  doc: string
  code: string
}

export type StartHost = {
  id: 'claude-code' | 'cursor-vscode' | 'codex' | 'hermes-agent' | 'kiro'
  label: string
  blocks: StartBlock[]
}

export const START_ENDPOINT = 'https://your-server.example/mcp?profile=gateway'

export type ZeroConfigBlock = {
  id: string
  file: string
  doc: string
  code: string
}

/*
  Zero-config commands for the agent, copied from console/docs/hosts/README.md,
  console/docs/hosts/hermes.md, console/docs/doctor.md and
  console/docs/self-setup.md. The npm package is not published, so every block
  uses a checkout or Docker path; no npx. R154 adds the token-free setup recipe.
*/
export const ZERO_CONFIG_BLOCKS: ZeroConfigBlock[] = [
  {
    id: 'installer',
    file: 'agent-env-mcp-server/',
    doc: 'console/docs/hosts/README.md',
    code: [
      'node dist/index.js setup --print --json',
      'node dist/index.js setup --host cursor --apply --json',
      'node dist/index.js doctor --host cursor',
    ].join('\n'),
  },
  {
    id: 'console',
    file: 'console/bin/entrypoint.mjs · Docker',
    doc: 'console/docs/hosts/README.md',
    code: [
      'node console/bin/entrypoint.mjs setup --print --json',
      'docker run --rm -v "$PWD:/work" -w /work mcp-aio-console:ci setup --host cursor --apply --json',
    ].join('\n'),
  },
  {
    id: 'hermes',
    file: 'hermes mcp add',
    doc: 'console/docs/hosts/hermes.md',
    code: [
      `hermes mcp add mcp-aio --url ${START_ENDPOINT}`,
      'hermes mcp test mcp-aio',
    ].join('\n'),
  },
  {
    id: 'setup-json',
    file: '.well-known/mcp-setup.json',
    doc: 'console/docs/self-setup.md',
    code: 'curl -s https://your-server.example/.well-known/mcp-setup.json',
  },
]

export const START_HOSTS: StartHost[] = [
  {
    id: 'claude-code',
    label: 'Claude Code',
    blocks: [
      {
        id: 'claude-code-project',
        file: '.mcp.json',
        doc: 'claude-code.md',
        code: [
          '{',
          '  "mcpServers": {',
          '    "mcp-aio": {',
          '      "type": "http",',
          `      "url": "${START_ENDPOINT}",`,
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
    id: 'cursor-vscode',
    label: 'Cursor / VS Code',
    blocks: [
      {
        id: 'cursor',
        file: '.cursor/mcp.json',
        doc: 'cursor.md',
        code: [
          '{',
          '  "mcpServers": {',
          '    "mcp-aio": {',
          `      "url": "${START_ENDPOINT}",`,
          '      "headers": {',
          '        "Authorization": "Bearer ${env:AENV_TOKEN}"',
          '      }',
          '    }',
          '  }',
          '}',
        ].join('\n'),
      },
      {
        id: 'vscode',
        file: '.mcp.json',
        doc: 'vscode.md',
        code: [
          '{',
          '  "mcpServers": {',
          '    "mcp-aio": {',
          '      "type": "http",',
          `      "url": "${START_ENDPOINT}",`,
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
    id: 'codex',
    label: 'Codex',
    blocks: [
      {
        id: 'codex-config',
        file: '~/.codex/config.toml',
        doc: 'codex.md',
        code: [
          '[mcp_servers.mcp-aio]',
          `url = "${START_ENDPOINT}"`,
          'bearer_token_env_var = "AENV_TOKEN"',
        ].join('\n'),
      },
    ],
  },
  {
    id: 'hermes-agent',
    label: 'Hermes Agent',
    blocks: [
      {
        id: 'hermes-config',
        file: '~/.hermes/config.yaml',
        doc: 'hermes.md',
        code: [
          'mcp_servers:',
          '  mcp-aio:',
          `    url: "${START_ENDPOINT}"`,
          '    headers:',
          '      Authorization: "Bearer ${AENV_TOKEN}"',
        ].join('\n'),
      },
      {
        id: 'hermes-cli',
        file: 'hermes mcp add',
        doc: 'hermes.md',
        code: [
          `hermes mcp add mcp-aio --url ${START_ENDPOINT}`,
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
    blocks: [
      {
        id: 'kiro-config',
        file: '~/.kiro/settings/mcp.json',
        doc: 'kiro.md',
        code: [
          '{',
          '  "mcpServers": {',
          '    "mcp-aio": {',
          `      "url": "${START_ENDPOINT}",`,
          '      "headers": {',
          '        "Authorization": "Bearer ${AENV_TOKEN}"',
          '      }',
          '    }',
          '  }',
          '}',
        ].join('\n'),
      },
      {
        id: 'kiro-cli',
        file: 'kiro-cli mcp add',
        doc: 'kiro.md',
        code: [
          `kiro-cli mcp add --name mcp-aio --url ${START_ENDPOINT} --scope global`,
        ].join('\n'),
      },
    ],
  },
]
