/**
 * R197 (F2): versioned host support matrix for doctor, setup and docs.
 *
 * Every value comes from the official MCP extension client matrix, its pull
 * requests and the host release notes listed in `sources`. Do not guess a
 * version or a capability: hosts that are not in the matrix stay `unknown`
 * until a source is added here.
 */
import type { SetupHost } from '../setup-installer.js'

export const HOST_MATRIX_CHECKED = '2026-12-18'

export type HostSupport = 'yes' | 'partial' | 'no' | 'unknown'
export type HostProtocolEra = 'auto' | 'legacy' | 'modern' | 'unknown'

export interface HostKnownBug {
  id: string
  versions: string
  summary: string
  recommendation: string
  source: string
}

export interface HostMatrixEntry {
  host: SetupHost
  name: string
  minVersion: string | null
  verifiedVersion: string | null
  apps: HostSupport
  clientCredentials: HostSupport
  enterpriseAuth: HostSupport
  skills: HostSupport
  tasks: HostSupport
  events: HostSupport
  eventsDelivery?: string
  defaultProtocolEra: HostProtocolEra
  protocolNote: string
  listedInClientMatrix: boolean
  knownBugs: HostKnownBug[]
  sources: string[]
}

const CLIENT_MATRIX = 'https://modelcontextprotocol.io/extensions/client-matrix'
const INSPECTOR_ERAS = 'https://modelcontextprotocol.io/docs/2026-07-28/tools/inspector/protocol-eras'

export const HOST_MATRIX: Record<SetupHost, HostMatrixEntry> = {
  'claude-code': {
    host: 'claude-code',
    name: 'Claude Code',
    minVersion: '2.1.332',
    verifiedVersion: '2.1.339',
    apps: 'no',
    clientCredentials: 'no',
    enterpriseAuth: 'yes',
    skills: 'yes',
    tasks: 'yes',
    events: 'no',
    defaultProtocolEra: 'auto',
    protocolNote: 'Negotiates 2026-07-28 through server/discover; Tasks need a 2026-07-28 connection.',
    listedInClientMatrix: true,
    knownBugs: [],
    sources: [
      CLIENT_MATRIX,
      'https://code.claude.com/docs/en/mcp',
      'https://mcpclients.dev/clients/claude-code/',
    ],
  },
  codex: {
    host: 'codex',
    name: 'Codex',
    minVersion: '0.174.0',
    verifiedVersion: '0.174.0',
    apps: 'no',
    clientCredentials: 'no',
    enterpriseAuth: 'partial',
    skills: 'no',
    tasks: 'no',
    events: 'no',
    defaultProtocolEra: 'auto',
    protocolNote: 'stdio asks server/discover for 2026-07-28 with a legacy fallback; Streamable HTTP stays on 2025-06-18 in 0.174.0.',
    listedInClientMatrix: false,
    knownBugs: [],
    sources: [
      'https://mcpclients.dev/clients/codex/',
      'https://developers.openai.com/codex/mcp',
      'https://github.com/openai/codex/releases/tag/rust-v0.174.0',
    ],
  },
  cursor: {
    host: 'cursor',
    name: 'Cursor',
    minVersion: '3.33.23',
    verifiedVersion: '3.33.23',
    apps: 'yes',
    clientCredentials: 'no',
    enterpriseAuth: 'no',
    skills: 'no',
    tasks: 'no',
    events: 'no',
    defaultProtocolEra: 'auto',
    protocolNote: 'Streamable HTTP starts at 2025-11-25 and moves to 2026-07-28 through server/discover after a version refusal; stdio stays on 2025-11-25.',
    listedInClientMatrix: true,
    knownBugs: [],
    sources: [CLIENT_MATRIX, 'https://cursor.com/docs/mcp', 'https://mcpclients.dev/clients/cursor/'],
  },
  vscode: {
    host: 'vscode',
    name: 'VS Code GitHub Copilot',
    minVersion: '1.147.0',
    verifiedVersion: '1.149.0',
    apps: 'yes',
    clientCredentials: 'no',
    enterpriseAuth: 'yes',
    skills: 'yes',
    tasks: 'yes',
    events: 'no',
    defaultProtocolEra: 'legacy',
    protocolNote: '1.149.0 sends 2025-11-25 first (legacy era); our server answers that era and 2026-07-28.',
    listedInClientMatrix: true,
    knownBugs: [],
    sources: [CLIENT_MATRIX, 'https://mcpclients.dev/clients/vs-code/'],
  },
  windsurf: {
    host: 'windsurf',
    name: 'Windsurf',
    minVersion: '3.16.16',
    verifiedVersion: '3.16.16',
    apps: 'no',
    clientCredentials: 'unknown',
    enterpriseAuth: 'no',
    skills: 'no',
    tasks: 'no',
    events: 'no',
    defaultProtocolEra: 'auto',
    protocolNote: 'Windsurf Desktop 3.16.16 / Devin CLI 3000.16.16 (2026-12-03) open with server/discover on 2026-07-28; Desktop 3.10.67 added 2026-07-28 support, and a legacy fallback is not documented. Client Credentials unknown: the 3000.16.16 binary has no client_id_metadata handling and the docs show dynamic registration or a pre-registered oauthClientId only; no source for the client_credentials grant.',
    listedInClientMatrix: false,
    knownBugs: [
      {
        id: 'windsurf-manual-mcp-refresh',
        versions: '3.16.16',
        summary: 'Windsurf refreshes its MCP tool list only with the manual refresh button; the docs and changelog do not describe notifications/tools/list_changed support.',
        recommendation: 'After a catalog or bridge change, press the refresh button in Cascade > MCP or restart Windsurf; Tool search helps the model find new tool names.',
        source: 'https://docs.devin.ai/windsurf/plugins/cascade/mcp',
      },
    ],
    sources: [
      CLIENT_MATRIX,
      'https://mcpclients.dev/clients/windsurf/',
      'https://docs.windsurf.com/plugins/cascade/mcp',
      'https://docs.devin.ai/windsurf/plugins/cascade/mcp',
    ],
  },
  'gemini-cli': {
    host: 'gemini-cli',
    name: 'Gemini CLI',
    minVersion: '0.74.0',
    verifiedVersion: '0.74.1',
    apps: 'no',
    clientCredentials: 'unknown',
    enterpriseAuth: 'unknown',
    skills: 'no',
    tasks: 'unknown',
    events: 'unknown',
    defaultProtocolEra: 'legacy',
    protocolNote: 'Gemini CLI connects with initialize (legacy era); issue #30500 reports a negotiated 2025-11-25 connection, and no server/discover or 2026-07-28 probe was found in the docs or changelog through 0.74.1. MCP Apps is not offered (no ui extension; tools, resources and prompts only). Skills are local Agent Skills or extension bundles; no skills/list or skill://. Client Credentials unknown: the OAuth docs describe dynamic_discovery (DCR) and google_credentials only. EMA unknown: no ID-JAG or enterprise-managed authorization in the docs or changelog through 0.74.1. Tasks unknown and Events unknown: no tasks/* or events/* support in the MCP docs, changelog through 0.74.1 or client trackers.',
    listedInClientMatrix: false,
    knownBugs: [
      {
        id: 'gemini-cli-30500-protocol-header',
        versions: '0.73.0 and earlier (open on 2026-12-14)',
        summary: 'McpComplianceTransport does not forward setProtocolVersion, so requests after initialize over Streamable HTTP omit the MCP-Protocol-Version header (issue #30500).',
        recommendation: 'Keep a sessionful legacy connection (initialize 2025-11-25) and check tools/list after /mcp; if the server answers -32022, reconnect or upgrade when the fix ships.',
        source: 'https://github.com/google-gemini/gemini-cli/issues/30500',
      },
      {
        id: 'gemini-cli-30522-instructions',
        versions: '0.73.0 and earlier (open on 2026-12-14)',
        summary: 'MCP server initialize.instructions are dropped in interactive mode and after a mid-session MCP refresh (issue #30522).',
        recommendation: 'Put critical guidance in tool descriptions or prompts; do not rely on initialize.instructions in interactive Gemini CLI sessions.',
        source: 'https://github.com/google-gemini/gemini-cli/issues/30522',
      },
      {
        id: 'gemini-cli-30745-oauth-scope',
        versions: '0.73.0 and earlier (open on 2026-12-14)',
        summary: 'The automatic MCP OAuth flow ignores the scope from the 401 challenge and protected-resource metadata and asks for the authorization server scopes_supported instead (issue #30745).',
        recommendation: 'Check the requested scopes on the consent screen and deny any admin or mcp:write scope you did not intend for Gemini CLI.',
        source: 'https://github.com/google-gemini/gemini-cli/issues/30745',
      },
    ],
    sources: [
      CLIENT_MATRIX,
      'https://mcpclients.dev/features/apps',
      'https://geminicli.com/docs/tools/mcp-server/',
      'https://github.com/google-gemini/gemini-cli/releases/tag/v0.74.0',
      'https://github.com/google-gemini/gemini-cli/releases/tag/v0.74.1',
      'https://github.com/google-gemini/gemini-cli/blob/main/docs/changelogs/index.md',
      'https://github.com/google-gemini/gemini-cli/issues/30500',
      'https://github.com/google-gemini/gemini-cli/issues/30522',
      'https://github.com/google-gemini/gemini-cli/issues/30745',
    ],
  },
  'copilot-cli': {
    host: 'copilot-cli',
    name: 'Copilot CLI',
    minVersion: '1.0.124',
    verifiedVersion: '1.0.128',
    apps: 'no',
    clientCredentials: 'yes',
    enterpriseAuth: 'no',
    skills: 'partial',
    tasks: 'partial',
    events: 'no',
    defaultProtocolEra: 'modern',
    protocolNote: 'Copilot CLI 1.0.123 negotiates server/discover on 2026-07-28 with no downgrade accepted (1.0.81 added 2026-07-28). Client Credentials fields (oauthGrantType, oauthScopes, oauthClientId) need 1.0.124+ and 1.0.125+ keeps the connection on token refresh. Skills over MCP and MCP Tasks are opt-in experimental features: both load only with --experimental or /settings experimental on, and each served skill needs user consent. MCP Apps is not offered: no io.modelcontextprotocol/ui extension. Latest release 1.0.128 (2026-12-16) adds Agent Plugins 1.1 and no MCP protocol change.',
    listedInClientMatrix: false,
    knownBugs: [],
    sources: [
      CLIENT_MATRIX,
      'https://mcpclients.dev/clients/copilot-cli/',
      'https://github.com/github/copilot-cli/releases/tag/v1.0.128',
      'https://docs.github.com/en/copilot/how-tos/provide-context/use-mcp-in-your-github-copilot-environment',
      'https://docs.github.com/en/copilot/how-tos/copilot-cli/customize-copilot/add-mcp-servers',
    ],
  },
  goose: {
    host: 'goose',
    name: 'Goose',
    minVersion: '1.62.0',
    verifiedVersion: '1.62.0',
    apps: 'partial',
    clientCredentials: 'no',
    enterpriseAuth: 'no',
    skills: 'no',
    tasks: 'no',
    events: 'no',
    defaultProtocolEra: 'auto',
    protocolNote: 'Goose 1.62.0 asks server/discover for 2026-07-28 first and falls back to initialize 2025-11-25; Goose 1.63.0 (2026-12-10) does not change MCP discovery. MCP Apps render in Goose Desktop only: the CLI probe declared no io.modelcontextprotocol/ui extension. Goose uses OAuth with CIMD/DCR; Client Credentials is not listed in the client matrix.',
    listedInClientMatrix: true,
    knownBugs: [
      {
        id: 'goose-live-tool-lists-modern',
        versions: '1.62.0',
        summary: 'On a 2026-07-28 connection Goose never opens subscriptions/listen, so it does not re-list tools after a change notice; only the 2025-11-25 fallback re-lists after notifications/tools/list_changed.',
        recommendation: 'After a catalog or bridge change on a modern connection, start a new Goose session or reconnect the extension.',
        source: 'https://mcpclients.dev/clients/goose/',
      },
    ],
    sources: [
      CLIENT_MATRIX,
      'https://mcpclients.dev/clients/goose/',
      'https://goose-docs.ai/docs/guides/config-files',
      'https://github.com/aaif-goose/goose/releases/tag/v1.62.0',
      'https://github.com/aaif-goose/goose/releases/tag/v1.63.0',
      'https://github.com/aaif-goose/goose/issues/12068',
    ],
  },
  inspector: {
    host: 'inspector',
    name: 'MCP Inspector',
    minVersion: '2.19.0',
    verifiedVersion: '2.20.0',
    apps: 'yes',
    clientCredentials: 'no',
    enterpriseAuth: 'yes',
    skills: 'yes',
    tasks: 'yes',
    events: 'yes',
    defaultProtocolEra: 'legacy',
    protocolNote: 'The default era is legacy (plain initialize, no probing). Use --protocol-era auto or --protocol-era modern for server/discover, Tasks, Events and Skills.',
    listedInClientMatrix: true,
    knownBugs: [
      {
        id: 'inspector-no-client-credentials',
        versions: '2.19.0, 2.20.0',
        summary: 'MCP Inspector has no OAuth Client Credentials grant; the client matrix column is blank and release notes 2.19.0/2.20.0 add no client_credentials support.',
        recommendation: 'Use Inspector OAuth (DPoP --dpop, EMA/private_key_jwt) or a Bearer token; do not enable AGENT_ENV_OAUTH_CLIENT_CREDENTIALS_ENABLED=1 for Inspector.',
        source: 'https://github.com/modelcontextprotocol/modelcontextprotocol/pull/3655',
      },
      {
        id: 'inspector-default-legacy-era',
        versions: '2.19.0, 2.20.0',
        summary: 'Inspector connects in the legacy protocol era by default, so server/discover and the 2026-07-28 extensions are off.',
        recommendation: 'Pass --protocol-era auto to probe server/discover with a legacy fallback, or --protocol-era modern to pin 2026-07-28.',
        source: INSPECTOR_ERAS,
      },
    ],
    sources: [
      CLIENT_MATRIX,
      'https://github.com/modelcontextprotocol/modelcontextprotocol/pull/3655',
      'https://github.com/modelcontextprotocol/modelcontextprotocol/pull/3656',
      'https://github.com/modelcontextprotocol/inspector/releases/tag/2.19.0',
      'https://github.com/modelcontextprotocol/inspector/releases/tag/2.20.0',
      INSPECTOR_ERAS,
    ],
  },
  'claude-desktop': {
    host: 'claude-desktop',
    name: 'Claude Desktop',
    minVersion: '18.35363.2',
    verifiedVersion: '18.35363.2',
    apps: 'yes',
    clientCredentials: 'no',
    enterpriseAuth: 'yes',
    skills: 'partial',
    tasks: 'yes',
    events: 'no',
    defaultProtocolEra: 'auto',
    protocolNote: 'Remote connectors try server/discover on 2026-07-28 and fall back to initialize on 2025-11-25 (Claude Desktop 18.35363.2); local stdio servers start on 2025-11-25. Latest release 19.39161.1 (2026-12-17) was not probed; 18.35363.2 is the verified build. Client Credentials: a machine-to-machine client_credentials grant is not supported for connectors.',
    listedInClientMatrix: true,
    knownBugs: [
      {
        id: 'claude-desktop-skills-connectors',
        versions: '18.35363.2 / 19.39161.1',
        summary: 'Claude Desktop connectors do not deliver Skills over MCP; Skills over MCP works in the Desktop app Code tab through Claude Code 2.1.331+ and in Claude on the web and mobile.',
        recommendation: 'Do not promise Skills for the mcpServers connector entry in Claude Desktop; use Claude Code or the Code tab for skills/list and skill:// resources.',
        source: 'https://claude.com/changelog/mcp-servers-now-deliver-skills',
      },
      {
        id: 'claude-ai-mcp-45-live-tools',
        versions: '18.35363.2',
        summary: 'Claude Desktop keeps a stale cached tool list after notifications/tools/list_changed (open issue claude-ai-mcp#45); 18.19841.1 refuses a call to a tool the server did not list at connect.',
        recommendation: 'After a catalog or bridge change, reconnect or restart the connector; do not rely on notifications/tools/list_changed for live tool lists in Claude Desktop.',
        source: 'https://github.com/anthropics/claude-ai-mcp/issues/45',
      },
    ],
    sources: [
      CLIENT_MATRIX,
      'https://mcpclients.dev/clients/claude-app/',
      'https://claude.com/docs/connectors/building/authentication',
      'https://claude.com/docs/connectors/building/enterprise-managed-auth',
      'https://claude.com/changelog/mcp-servers-now-deliver-skills',
      'https://claude.com/docs/cowork/changelog',
      'https://github.com/anthropics/claude-ai-mcp/issues/45',
    ],
  },
  zed: {
    host: 'zed',
    name: 'Zed',
    minVersion: '1.31.0',
    verifiedVersion: '1.31.0',
    apps: 'no',
    clientCredentials: 'unknown',
    enterpriseAuth: 'no',
    skills: 'no',
    tasks: 'no',
    events: 'no',
    defaultProtocolEra: 'legacy',
    protocolNote: 'Zed 1.31.0 sends initialize with protocolVersion 2025-11-25 (2025-06-18 also accepted) and has no server/discover, tasks, events, skills or ui extension. OAuth uses CIMD with a DCR fallback; Client Credentials unknown: no source for the client_credentials grant in Zed OAuth.',
    listedInClientMatrix: false,
    knownBugs: [],
    sources: [
      CLIENT_MATRIX,
      'https://mcpclients.dev/clients/zed/',
      'https://zed.dev/docs/ai/mcp',
      'https://github.com/zed-industries/zed/tree/v1.31.0/crates/context_server',
    ],
  },
  continue: {
    host: 'continue',
    name: 'Continue',
    minVersion: '2.0.0',
    verifiedVersion: '2.0.0',
    apps: 'partial',
    clientCredentials: 'unknown',
    enterpriseAuth: 'no',
    skills: 'no',
    tasks: 'no',
    events: 'no',
    defaultProtocolEra: 'legacy',
    protocolNote: 'Continue sends initialize with protocolVersion 2025-11-25 (cn 1.5.47 probe; final commit) and has no server/discover. The IDE GUI renders MCP App UI from _meta.ui.resourceUri, but the client declares capabilities {} and never advertises io.modelcontextprotocol/ui. Client Credentials unknown: MCPOauth registers with DCR only and no source mentions the client_credentials grant. The repository is read-only and no longer maintained (checked 2026-12-14).',
    listedInClientMatrix: false,
    knownBugs: [
      {
        id: 'continue-unmaintained',
        versions: '2.0.0',
        summary: 'The Continue repository is read-only and no longer maintained (checked 2026-12-14); no new MCP extension support is expected.',
        recommendation: 'For Skills, Tasks, Events or strict Apps support, use another host; keep Continue on the gateway profile with OAuth or a token.',
        source: 'https://mcpclients.dev/clients/continue/',
      },
      {
        id: 'continue-live-tool-lists',
        versions: '2.0.0',
        summary: 'Continue lists MCP tools only on connect and registers no notifications/tools/list_changed handler.',
        recommendation: 'After a catalog or bridge change, restart the Continue session or reload the IDE window.',
        source: 'https://github.com/continuedev/continue/blob/5522c6f44ca0ac3528b37244818fbfa39b5af470/extensions/cli/src/services/MCPService.ts',
      },
    ],
    sources: [
      CLIENT_MATRIX,
      'https://mcpclients.dev/clients/continue/',
      'https://docs.continue.dev/customize/deep-dives/mcp',
    ],
  },
  hermes: {
    host: 'hermes',
    name: 'Hermes Agent',
    minVersion: '1.0.0',
    verifiedVersion: '1.0.0',
    apps: 'no',
    clientCredentials: 'no',
    enterpriseAuth: 'no',
    skills: 'no',
    tasks: 'no',
    events: 'partial',
    eventsDelivery: 'webhook',
    defaultProtocolEra: 'auto',
    protocolNote: 'Default protocol auto (Hermes 1.0.0 code) tries server/discover on 2026-07-28 first and falls back to initialize on 2025-11-25; the config reference still says the legacy handshake comes first, so code and docs disagree. MCP Apps is proposed in open PR #172057 (2026-12-17) and is not in v1.0.7. Latest release v1.0.7 (2026-12-17) was not probed for MCP changes.',
    listedInClientMatrix: true,
    knownBugs: [
      {
        id: 'hermes-url-elicitation',
        versions: '1.0.0',
        summary: 'Hermes declines URL-mode elicitation as unsupported; form-mode elicitation works.',
        recommendation: 'Use the form-mode or text/URL fallback in MCP-AIO for out-of-band steps; do not expect Hermes to open or approve URL-mode elicitation.',
        source: 'https://hermes-agent.nousresearch.com/docs/reference/mcp-config-reference',
      },
      {
        id: 'hermes-events-draft-webhook',
        versions: '1.0.0',
        summary: 'Hermes implements the experimental MCP Events draft design sketch with webhook delivery only; poll and push are not implemented, and events are opt-in per server (events: true).',
        recommendation: 'Enable events: true only with a public HTTPS webhook listener (platforms.webhook.extra.public_url); do not expect poll or stream delivery from Hermes.',
        source: 'https://hermes-agent.nousresearch.com/docs/user-guide/features/mcp',
      },
    ],
    sources: [
      CLIENT_MATRIX,
      'https://mcpclients.dev/clients/hermes-agent/',
      'https://hermes-agent.nousresearch.com/docs/user-guide/features/mcp',
      'https://hermes-agent.nousresearch.com/docs/reference/mcp-config-reference',
      'https://github.com/NousResearch/hermes-agent/releases/tag/v1.0.7',
      'https://github.com/NousResearch/hermes-agent/pull/172057',
    ],
  },
  kiro: {
    host: 'kiro',
    name: 'Kiro',
    minVersion: 'Kiro CLI 3.10.1 / Kiro IDE 1.7.2',
    verifiedVersion: 'Kiro CLI 3.10.3',
    apps: 'partial',
    clientCredentials: 'yes',
    enterpriseAuth: 'yes',
    skills: 'yes',
    tasks: 'yes',
    events: 'no',
    defaultProtocolEra: 'auto',
    protocolNote: 'Negotiates 2026-07-28 with a legacy fallback; MCP Apps is partial (Kiro Crew only).',
    listedInClientMatrix: true,
    knownBugs: [
      {
        id: 'kiro-12852',
        versions: 'Kiro CLI 3.10.3 (v3 engine)',
        summary: 'Kiro CLI v3 ignores notifications/tools/list_changed and never re-queries tools/list without restarting the ACP process (issue #12852, regression of #6553).',
        recommendation: 'After a catalog or bridge change, reconnect MCP (/mcp) or restart the Kiro CLI session; hot reload of mcp.json still works.',
        source: 'https://github.com/kirodotdev/Kiro/issues/12852',
      },
    ],
    sources: [
      CLIENT_MATRIX,
      'https://github.com/modelcontextprotocol/modelcontextprotocol/pull/3642',
      'https://github.com/kirodotdev/Kiro/issues/12852',
      'https://kiro.dev/docs/cli/mcp',
    ],
  },
}

export function hostMatrixEntry(host: SetupHost): HostMatrixEntry {
  return HOST_MATRIX[host]
}

function supportLabel(value: HostSupport, delivery?: string): string {
  if (value === 'partial' && delivery) return `partial (${delivery})`
  return value
}

export function formatHostSupport(entry: HostMatrixEntry): string {
  const support = [
    `Apps ${supportLabel(entry.apps)}`,
    `Client Credentials ${supportLabel(entry.clientCredentials)}`,
    `EMA ${supportLabel(entry.enterpriseAuth)}`,
    `Skills ${supportLabel(entry.skills)}`,
    `Tasks ${supportLabel(entry.tasks)}`,
    `Events ${supportLabel(entry.events, entry.eventsDelivery)}`,
  ].join(', ')
  const versions =
    entry.minVersion && entry.verifiedVersion
      ? `; min ${entry.minVersion}; checked ${entry.verifiedVersion}`
      : entry.minVersion
        ? `; min ${entry.minVersion}`
        : entry.verifiedVersion
          ? `; checked ${entry.verifiedVersion}`
          : '; no verified version in the matrix'
  return `${entry.name} (${HOST_MATRIX_CHECKED})${versions}: ${support}; default protocol era ${entry.defaultProtocolEra}`
}

const SUPPORT_FIELDS = [
  ['apps', 'MCP Apps'],
  ['clientCredentials', 'Client Credentials'],
  ['enterpriseAuth', 'Enterprise Auth (EMA)'],
  ['skills', 'Skills'],
  ['tasks', 'Tasks'],
  ['events', 'Events'],
] as const

export function hostMatrixRecommendations(entry: HostMatrixEntry): string[] {
  const notes: string[] = []
  if (!entry.listedInClientMatrix) {
    notes.push(
      `${entry.name} is not listed in the official MCP extension client matrix; its row comes from the host docs, release notes and the mcpclients.dev audit (2026-12-18). Check the unknown cells and the host protocol note before promising a capability.`,
    )
  }
  if (entry.clientCredentials === 'yes') {
    notes.push(
      `Enable AGENT_ENV_OAUTH_CLIENT_CREDENTIALS_ENABLED=1 on the server and add the machine client to oauth-clients.json (client_id, scopes ["mcp:call"], client_secret_hash or jwks) for ${entry.name}${entry.minVersion ? ` ${entry.minVersion}` : ''} client credentials.`,
    )
  } else if (entry.host === 'inspector') {
    notes.push(
      'MCP Inspector 2.19.0 and 2.20.0 do not support OAuth Client Credentials; use Inspector OAuth (DPoP --dpop, EMA/private_key_jwt) or a Bearer token and keep AGENT_ENV_OAUTH_CLIENT_CREDENTIALS_ENABLED=1 only for hosts that support the grant.',
    )
  } else if (entry.clientCredentials === 'no') {
    notes.push(
      `${entry.name} does not support OAuth Client Credentials; use interactive OAuth or a Bearer token instead. AGENT_ENV_OAUTH_CLIENT_CREDENTIALS_ENABLED=1 is not needed for this host.`,
    )
  }
  if (entry.host === 'inspector') {
    notes.push('Inspector defaults to the legacy protocol era; pass --protocol-era auto to probe server/discover and enable Tasks, Events and Skills (or --protocol-era modern to pin 2026-07-28).')
  }
  if (entry.host === 'vscode') {
    notes.push('VS Code 1.149.0 negotiates 2025-11-25 (legacy era); Client Credentials, EMA and Events are not supported in the current matrix.')
  }
  if (entry.host === 'claude-desktop') {
    notes.push('Keep the remote OAuth connector entry: remote connectors negotiate 2026-07-28 (Tasks and MCP Apps need it); local stdio servers start on 2025-11-25. Skills over MCP is not delivered to Desktop connectors.')
  }
  if (entry.host === 'goose') {
    notes.push('Use Goose Desktop for MCP Apps; the Goose CLI declares no ui extension. On a modern connection, start a new session after a tool-list change.')
  }
  if (entry.host === 'hermes') {
    notes.push('Keep auth: oauth; enable Events only with events: true and a public HTTPS webhook listener (poll and push are not implemented). If you need 2026-07-28 features, set protocol: stateless explicitly.')
  }
  if (entry.host === 'gemini-cli') {
    notes.push('Keep the browser OAuth flow (DCR) or the token fallback; Gemini CLI uses the legacy initialize handshake, so Tasks, Events and Skills over MCP are not available. Check requested scopes on the consent screen.')
  }
  if (entry.host === 'copilot-cli') {
    notes.push('Pass --experimental (or /settings experimental on) to load Skills over MCP and MCP Tasks; each skill needs user consent. Client Credentials fields need Copilot CLI 1.0.124+ (1.0.125+ keeps the connection on token refresh).')
  }
  if (entry.host === 'windsurf') {
    notes.push('Windsurf uses interactive OAuth or the token fallback; after a catalog or bridge change, press the MCP refresh button.')
  }
  if (entry.host === 'zed') {
    notes.push('Zed connects in the legacy 2025-11-25 era; MCP Apps, Skills, Tasks and Events are not supported. Use interactive OAuth (CIMD with DCR fallback) or a Bearer token.')
  }
  if (entry.host === 'continue') {
    notes.push('Use the gateway profile with OAuth or a token; Continue is unmaintained and does not declare the ui extension even though the IDE renders MCP App UI.')
  }
  const unsupported = SUPPORT_FIELDS.filter(([key]) => entry[key] === 'no').map(([, label]) => label)
  if (unsupported.length > 0) {
    notes.push(`${entry.name} does not support: ${unsupported.join(', ')}. Keep the gateway profile and OAuth/token auth; do not promise those features for this host.`)
  }
  const unknown = SUPPORT_FIELDS.filter(([key]) => entry[key] === 'unknown').map(([, label]) => label)
  if (unknown.length > 0) {
    notes.push(`${entry.name}: no source for ${unknown.join(', ')}; kept unknown (see the host protocol note).`)
  }
  for (const bug of entry.knownBugs) {
    notes.push(`${bug.summary} (${bug.id}, ${bug.source}). ${bug.recommendation}`)
  }
  if (notes.length === 0) {
    notes.push(`${entry.name}: no host-specific action needed; the matrix lists no unsupported capability that changes setup.`)
  }
  return notes
}

export interface HostMatrixReport {
  checkedAt: string
  host: SetupHost
  name: string
  minVersion: string | null
  verifiedVersion: string | null
  support: {
    apps: HostSupport
    clientCredentials: HostSupport
    enterpriseAuth: HostSupport
    skills: HostSupport
    tasks: HostSupport
    events: HostSupport
  }
  eventsDelivery?: string
  defaultProtocolEra: HostProtocolEra
  protocolNote: string
  listedInClientMatrix: boolean
  knownBugs: HostKnownBug[]
  sources: string[]
  recommendations: string[]
}

export function hostMatrixReport(entry: HostMatrixEntry): HostMatrixReport {
  return {
    checkedAt: HOST_MATRIX_CHECKED,
    host: entry.host,
    name: entry.name,
    minVersion: entry.minVersion,
    verifiedVersion: entry.verifiedVersion,
    support: {
      apps: entry.apps,
      clientCredentials: entry.clientCredentials,
      enterpriseAuth: entry.enterpriseAuth,
      skills: entry.skills,
      tasks: entry.tasks,
      events: entry.events,
    },
    ...(entry.eventsDelivery ? { eventsDelivery: entry.eventsDelivery } : {}),
    defaultProtocolEra: entry.defaultProtocolEra,
    protocolNote: entry.protocolNote,
    listedInClientMatrix: entry.listedInClientMatrix,
    knownBugs: entry.knownBugs,
    sources: entry.sources,
    recommendations: hostMatrixRecommendations(entry),
  }
}

export function hostMatrixSetupNotes(host: SetupHost): string[] {
  const entry = hostMatrixEntry(host)
  return [`Host support (${HOST_MATRIX_CHECKED}): ${formatHostSupport(entry)}.`, ...hostMatrixRecommendations(entry)]
}
