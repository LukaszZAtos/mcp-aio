import hostsCatalog from './hosts.generated.json'
import troubleshooting from './troubleshooting.generated.json'

/*
  Host install chooser data. Every config block, doc link and config path base
  comes from src/hosts.generated.json, built by scripts/hosts-catalog.mjs from
  console/src/lib/agent-panel.ts (HOST_CONFIGS) and the installer host list.
  Extra paths, commands and the local stdio line come from console/docs/hosts
  and console/docs/hosts/README.md. Hosts whose registry configPath is not a
  real file path (CLI only, portal only, or no verified path) are not listed.
*/
type GeneratedHost = {
  id: string
  name: string
  configPath: string
  docPath: string
  config: string
}

type Catalog = { endpoint: string; hosts: GeneratedHost[] }
type Troubleshooting = { gateway: { url: string; tools: string[]; toolCount: number } }

const CATALOG = hostsCatalog as Catalog
const GATEWAY = (troubleshooting as Troubleshooting).gateway
const GENERATED = new Map(CATALOG.hosts.map((host) => [host.id, host]))

export const INSTALL_ENDPOINT = CATALOG.endpoint
export const INSTALL_GATEWAY_TOOLS = GATEWAY.tools
export const INSTALL_GATEWAY_TOOL_COUNT = GATEWAY.toolCount
export const INSTALL_LOCAL_STDIO = 'node console/dist-server/stdio.mjs --profile gateway'

export type InstallHostId =
  | 'claude-desktop'
  | 'claude-code'
  | 'cursor'
  | 'vscode'
  | 'windsurf'
  | 'kiro'
  | 'hermes'
  | 'codex'
  | 'gemini-cli'
  | 'copilot-cli'
  | 'goose'
  | 'zed'
  | 'continue'
  | 'opencode'
  | 'antigravity'
  | 'grok-build'

export type InstallCommand = {
  id: string
  file: string
  code: string
}

export type InstallHost = {
  id: InstallHostId
  label: string
  docPath: string
  paths: string[]
  config: string
  commands: InstallCommand[]
}

type HostSpec = {
  id: InstallHostId
  label: string
  paths: string[]
  commands?: Array<{ id: string; file: string; code: string }>
}

const SPECS: HostSpec[] = [
  {
    id: 'claude-desktop',
    label: 'Claude Desktop',
    paths: [
      '~/.config/Claude/claude_desktop_config.json',
      '~/Library/Application Support/Claude/claude_desktop_config.json',
      '%APPDATA%\\Claude\\claude_desktop_config.json',
    ],
  },
  {
    id: 'claude-code',
    label: 'Claude Code',
    paths: ['.mcp.json'],
    commands: [
      {
        id: 'cli',
        file: 'claude mcp add',
        code: `claude mcp add --transport http mcp-aio "${INSTALL_ENDPOINT}" --scope project`,
      },
    ],
  },
  {
    id: 'cursor',
    label: 'Cursor',
    paths: ['.cursor/mcp.json', '~/.cursor/mcp.json'],
  },
  {
    id: 'vscode',
    label: 'VS Code',
    paths: ['.vscode/mcp.json', '.mcp.json'],
    commands: [
      {
        id: 'cli',
        file: 'code --add-mcp',
        code: `code --add-mcp '{"name":"mcp-aio","type":"http","url":"${INSTALL_ENDPOINT}"}'`,
      },
    ],
  },
  {
    id: 'windsurf',
    label: 'Windsurf (Devin Desktop)',
    paths: ['~/.config/devin/mcp_config.json', '.devin/mcp_config.json'],
  },
  {
    id: 'kiro',
    label: 'Kiro',
    paths: ['~/.kiro/settings/mcp.json', '.kiro/settings/mcp.json'],
    commands: [
      {
        id: 'cli',
        file: 'kiro-cli mcp add',
        code: `kiro-cli mcp add --name mcp-aio --url ${INSTALL_ENDPOINT} --scope global`,
      },
    ],
  },
  {
    id: 'hermes',
    label: 'Hermes Agent',
    paths: ['~/.hermes/config.yaml'],
    commands: [
      {
        id: 'cli',
        file: 'hermes mcp',
        code: [
          `hermes mcp add mcp-aio --url ${INSTALL_ENDPOINT} --auth oauth`,
          'hermes mcp login mcp-aio',
          'hermes mcp test mcp-aio',
          'hermes mcp list',
        ].join('\n'),
      },
    ],
  },
  {
    id: 'codex',
    label: 'Codex',
    paths: ['~/.codex/config.toml', '.codex/config.toml'],
    commands: [
      {
        id: 'cli',
        file: 'codex mcp add',
        code: [`codex mcp add mcp-aio --url "${INSTALL_ENDPOINT}"`, 'codex mcp login mcp-aio'].join('\n'),
      },
    ],
  },
  {
    id: 'gemini-cli',
    label: 'Gemini CLI',
    paths: ['.gemini/settings.json', '~/.gemini/settings.json'],
    commands: [
      {
        id: 'cli',
        file: 'gemini mcp add',
        code: `gemini mcp add --transport http mcp-aio "${INSTALL_ENDPOINT}"`,
      },
    ],
  },
  {
    id: 'copilot-cli',
    label: 'GitHub Copilot CLI',
    paths: ['~/.copilot/mcp-config.json', '.github/mcp.json'],
    commands: [
      {
        id: 'cli',
        file: 'copilot mcp add',
        code: `copilot mcp add --transport http mcp-aio "${INSTALL_ENDPOINT}"`,
      },
    ],
  },
  {
    id: 'goose',
    label: 'Goose',
    paths: ['~/.config/goose/config.yaml', '%APPDATA%\\Block\\goose\\config\\config.yaml'],
  },
  {
    id: 'zed',
    label: 'Zed',
    paths: ['~/.config/zed/settings.json', '%APPDATA%\\Zed\\settings.json'],
  },
  {
    id: 'continue',
    label: 'Continue',
    paths: ['~/.continue/config.json'],
  },
  {
    id: 'opencode',
    label: 'OpenCode',
    paths: ['opencode.jsonc', '~/.config/opencode/opencode.jsonc'],
  },
  {
    id: 'antigravity',
    label: 'Google Antigravity',
    paths: ['~/.gemini/config/mcp_config.json'],
  },
  {
    id: 'grok-build',
    label: 'Grok Build',
    paths: ['~/.grok/config.toml', '.grok/config.toml'],
  },
]

function build(spec: HostSpec): InstallHost {
  const host = GENERATED.get(spec.id)
  if (!host) throw new Error(`install chooser: ${spec.id} is not in src/hosts.generated.json`)
  return {
    id: spec.id,
    label: spec.label,
    docPath: host.docPath,
    paths: spec.paths,
    config: host.config,
    commands: spec.commands ?? [],
  }
}

export const INSTALL_HOSTS: InstallHost[] = SPECS.map(build)
