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
  /** Optional per-row check date (YYYY-MM-DD); falls back to HOST_MATRIX_CHECKED. */
  checkedAt?: string
  /** Optional per-row coverage date (YYYY-MM-DD): the newest host release date this row claims to cover. The effective check date must not be older (R410). */
  coversThrough?: string
  /** Optional reason when a claimed version or change could not be verified on the check date (R410). */
  unverifiedReason?: string
  /** Optional reason for an `unknown` cell or era; protocolNote stays the fallback. */
  unknownReason?: string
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
    verifiedVersion: '2.1.353',
    apps: 'no',
    clientCredentials: 'no',
    enterpriseAuth: 'yes',
    skills: 'yes',
    tasks: 'yes',
    events: 'partial',
    eventsDelivery: 'beta',
    defaultProtocolEra: 'auto',
    checkedAt: '2026-12-21',
    coversThrough: '2026-12-18',
    protocolNote: 'Negotiates 2026-07-28 through server/discover; Tasks need a 2026-07-28 connection. Latest verified build 2.1.353 (2026-12-18); Skills from MCP servers are generally available since 2.1.353 (public beta since 2.1.332, 2026-11-24). Events is partial (beta): 2.1.349 (2026-12-16) adds opt-in MCP event subscriptions for Pro, Max and Ultra in interactive terminal sessions. 2.1.352 (2026-12-17) adds deny and ask rules on one parameter of an MCP tool in settings files (for example mcp__github__create_pull_request(repo:acme*)) and a pluginRedirects managed setting. 2.1.353 changes two defaults that touch MCP connections: mcp_tool hooks disconnect by default: when the server connection or session is lost they block the guarded action in some cases; set "onFailure": "continue" on the hook as the opt-out to let the action go ahead. MCP sign-in from a link now asks for confirmation after the browser step with No selected by default; sessions that cannot ask are sent to /mcp. 2.1.353 also changes x-api-key on requests that use ANTHROPIC_AUTH_TOKEN with a custom ANTHROPIC_BASE_URL: only ANTHROPIC_API_KEY, apiKeyHelper or a custom header sets it; that is proxy model auth, not the MCP Authorization header, which stays OAuth or Authorization: Bearer. 2.1.353 also reconnects HTTP MCP servers after "Invalid session ID" and fixes duplicate MCP tool calls after an HTTP credential rejection. App-only tools: 2.1.353 adds an { asApp: true } option to the local Mods $.mcp.call API to call MCP tools marked app-only (_meta.ui.visibility: ["app"]), which stay hidden from the model; the release note documents a local API option, not a wire marker. 2.1.353 also fixes MCP tool list changes missed while a tool call started just after the server connected was running, and HTTP MCP calls that failed when only the notification stream dropped.',
    listedInClientMatrix: true,
    knownBugs: [],
    sources: [
      CLIENT_MATRIX,
      'https://code.claude.com/docs/en/mcp',
      'https://mcpclients.dev/clients/claude-code/',
      'https://github.com/anthropics/claude-code/releases/tag/v2.1.349',
      'https://github.com/anthropics/claude-code/releases/tag/v2.1.352',
      'https://github.com/anthropics/claude-code/releases/tag/v2.1.353',
    ],
  },
  codex: {
    host: 'codex',
    name: 'Codex',
    minVersion: '0.174.0',
    verifiedVersion: '0.179.0',
    apps: 'no',
    clientCredentials: 'no',
    enterpriseAuth: 'partial',
    skills: 'no',
    tasks: 'no',
    events: 'no',
    checkedAt: '2026-12-21',
    coversThrough: '2026-12-17',
    defaultProtocolEra: 'auto',
    protocolNote: 'stdio asks server/discover for 2026-07-28 with a legacy fallback; Streamable HTTP stays on 2025-06-18 in 0.174.0 and no source shows the 2026-07-28 flag changed through 0.179.0. 0.179.0 (published 2026-12-17) restores MCP tools on later turns after a temporary HTTP startup failure (#67948), adds server-name completion for /mcp login (#67641), honors loopback IPs and explicit ports in MCP OAuth callbacks (#68346), reuses unaffected MCP status catalogs when the OAuth store changes (#67978), and handles oversized or malformed MCP responses with rmcp 3.14.0 (#68335). 0.178.0 (2026-12-15) added a custom MCP footer and skills from plugins, with no MCP protocol change. Lazy stdio start: since 0.172.0 (2026-11-24, #62366) optional stdio MCP servers with a cached tool list start on their first tool call, not with the thread; mcp_lazy_stdio_startup is stable and on by default (set mcp_lazy_stdio_startup = false under [features] to start them at thread start). Without a cached list Codex starts the server with the thread; the first lazy call pays the startup cost and startup errors surface mid-session. Latest stable remains 0.179.0; 0.180.0 builds published on 2026-12-21 are alpha only and not verified.',
    listedInClientMatrix: false,
    knownBugs: [],
    sources: [
      'https://mcpclients.dev/clients/codex/',
      'https://developers.openai.com/codex/mcp',
      'https://developers.openai.com/codex/changelog',
      'https://github.com/openai/codex/releases/tag/rust-v0.172.0',
      'https://github.com/openai/codex/releases/tag/rust-v0.174.0',
      'https://github.com/openai/codex/releases/tag/rust-v0.178.0',
      'https://github.com/openai/codex/releases/tag/rust-v0.179.0',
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
    verifiedVersion: '1.151.1',
    apps: 'yes',
    clientCredentials: 'no',
    enterpriseAuth: 'yes',
    skills: 'partial',
    tasks: 'yes',
    events: 'no',
    checkedAt: '2026-12-21',
    coversThrough: '2026-12-19',
    defaultProtocolEra: 'legacy',
    protocolNote: '1.151.1 (2026-12-19) is the latest stable patch; the 1.151.0 release notes (2026-12-15) add Agent Host features and a programmatic tool calling preview (chat.copilot.programmaticToolCalling.enabled, off by default) with no MCP protocol change, so VS Code still sends 2025-11-25 first (legacy era); our server answers that era and 2026-07-28. Skills over MCP is partial: Skills from MCP servers is experimental and off by default (chat.agentHost.mcpSkills.enabled, Copilot harness only), while local Agent Skills load from project and user skill folders (Agent Skills docs read 2026-12-21).',
    listedInClientMatrix: true,
    knownBugs: [],
    sources: [CLIENT_MATRIX, 'https://mcpclients.dev/clients/vs-code/', 'https://code.visualstudio.com/updates/v1_151'],
  },
  windsurf: {
    host: 'windsurf',
    name: 'Devin Desktop',
    minVersion: '3.16.16',
    verifiedVersion: '3.17.16',
    apps: 'no',
    clientCredentials: 'no',
    enterpriseAuth: 'no',
    skills: 'no',
    tasks: 'no',
    events: 'no',
    checkedAt: '2026-12-19',
    coversThrough: '2026-12-17',
    defaultProtocolEra: 'auto',
    protocolNote: 'Windsurf is now Devin Desktop (renamed 2026-06-02; host id windsurf is kept for existing configs). Devin Desktop 3.17.16 (2026-12-09) adds local MCP sign-in and registry enforcement; 3.16.16 / Devin CLI 3000.16.16 (2026-12-03) open with server/discover on 2026-07-28, and a legacy fallback is not documented. MCP Apps was declared in 3000.11.234 and removed in 3000.16.16. Client Credentials no: the binary has no client_id_metadata handling and the docs show dynamic registration or a pre-registered oauthClientId only; no source for the client_credentials grant (marked not supported). Devin cloud-agent release note (2026-12-17; separate from Devin Desktop 3.17.16): organization and enterprise admins can opt in to Send Devin identity headers on HTTP and SSE MCP server installations, which sends X-Devin-Session-Id, X-Devin-Bot-Id and X-Devin-Automation-Id on outgoing MCP requests for gateway logging and attribution; the setting is off by default. These headers are client-supplied metadata for logging, not authentication; keep OAuth or a Bearer token. Config: ~/.config/devin/mcp_config.json ($XDG_CONFIG_HOME/devin/mcp_config.json), .devin/mcp_config.json or .devin/mcp_config.local.json, mcpServers (legacy ~/.codeium/windsurf/mcp_config.json is an editor discovery import source; docs.devin.ai/windsurf/plugins/cascade/mcp).',
    listedInClientMatrix: false,
    knownBugs: [
      {
        id: 'devin-manual-mcp-refresh',
        versions: '3.16.16',
        summary: 'Devin Desktop (formerly Windsurf) refreshes its MCP tool list only with the manual refresh button; the docs and changelog do not describe notifications/tools/list_changed support.',
        recommendation: 'After a catalog or bridge change, press the refresh button in Cascade > MCP or restart Devin Desktop; tool search helps the model find new tool names.',
        source: 'https://docs.devin.ai/windsurf/plugins/cascade/mcp',
      },
    ],
    sources: [
      CLIENT_MATRIX,
      'https://mcpclients.dev/clients/windsurf/',
      'https://docs.devin.ai/desktop/changelog',
      'https://docs.devin.ai/release-notes/overview',
      'https://docs.devin.ai/cli/reference/configuration/config-file',
      'https://docs.devin.ai/cli/extensibility/mcp/configuration',
      'https://docs.devin.ai/windsurf/plugins/cascade/mcp',
    ],
  },
  'gemini-cli': {
    host: 'gemini-cli',
    name: 'Gemini CLI',
    minVersion: '0.74.0',
    verifiedVersion: '0.74.1',
    apps: 'no',
    clientCredentials: 'no',
    enterpriseAuth: 'no',
    skills: 'no',
    tasks: 'no',
    events: 'no',
    checkedAt: '2026-12-21',
    coversThrough: '2026-12-17',
    defaultProtocolEra: 'legacy',
    protocolNote: 'Gemini CLI connects with initialize (legacy era); issue #30500 reports a negotiated 2025-11-25 connection, and no server/discover or 2026-07-28 probe was found in the docs or changelog through 0.74.1 (2026-12-17). 0.75.0-preview.1 and nightly builds after 2026-12-18 are prereleases and not verified; verified stable stays 0.74.1. MCP Apps is not offered (no ui extension; tools, resources and prompts only). Skills are local Agent Skills or extension bundles; no skills/list or skill:// in released Gemini CLI (the SEP-2640 prototype is a community fork). Client Credentials no: the OAuth docs describe dynamic_discovery (DCR) and google_credentials only; no client_credentials source. EMA no: no ID-JAG or enterprise-managed authorization in the docs or changelog through 0.74.1. Tasks no and Events no: no tasks/* or events/* support in the MCP docs, changelog through 0.74.1 or client trackers. Unknown cells are closed as not supported with this reason (2026-12-18).',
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
    verifiedVersion: '1.0.129',
    apps: 'no',
    clientCredentials: 'yes',
    enterpriseAuth: 'no',
    skills: 'partial',
    tasks: 'partial',
    events: 'no',
    checkedAt: '2026-12-21',
    coversThrough: '2026-12-18',
    defaultProtocolEra: 'modern',
    protocolNote: 'Copilot CLI 1.0.123 negotiates server/discover on 2026-07-28 with no downgrade accepted (1.0.81 added 2026-07-28). Client Credentials fields (oauthGrantType, oauthScopes, oauthClientId) need 1.0.124+ and 1.0.125+ keeps the connection on token refresh. Skills over MCP and MCP Tasks are opt-in experimental features: both load only with --experimental or /settings experimental on, and each served skill needs user consent. MCP Apps is not offered: no io.modelcontextprotocol/ui extension. 1.0.128 (2026-12-16) adds Agent Plugins 1.1 and no MCP protocol change. 1.0.129 (2026-12-18) loads project skills from .copilot/skills/ and MCP servers from .copilot/mcp-config.json in trusted workspaces, supports custom OAuth callback paths via auth.redirectPath for remote MCP servers, makes tool search recognize loaded MCP tools and report servers still starting, shows when MCP tools await sign-in, and recovers from an interrupted managed MCP policy refresh without restart. 1.0.130-0 and 1.0.130-1 on 2026-12-21 are prereleases and not verified.',
    listedInClientMatrix: false,
    knownBugs: [],
    sources: [
      CLIENT_MATRIX,
      'https://mcpclients.dev/clients/copilot-cli/',
      'https://github.com/github/copilot-cli/releases/tag/v1.0.128',
      'https://github.com/github/copilot-cli/releases/tag/v1.0.129',
      'https://docs.github.com/en/copilot/how-tos/provide-context/use-mcp-in-your-github-copilot-environment',
      'https://docs.github.com/en/copilot/how-tos/copilot-cli/customize-copilot/add-mcp-servers',
    ],
  },
  goose: {
    host: 'goose',
    name: 'Goose',
    minVersion: '1.62.0',
    verifiedVersion: '1.64.0',
    apps: 'partial',
    clientCredentials: 'no',
    enterpriseAuth: 'no',
    skills: 'no',
    tasks: 'no',
    events: 'no',
    checkedAt: '2026-12-21',
    coversThrough: '2026-12-17',
    defaultProtocolEra: 'auto',
    protocolNote: 'Goose 1.62.0 asks server/discover for 2026-07-28 first and falls back to initialize 2025-11-25; the 1.63.0 (2026-12-10) and 1.64.0 (2026-12-17) release notes list no discovery change. Goose 1.64.0 retries the legacy stdio handshake after disconnect (#13956), preserves CallToolResult._meta for MCP App tool results over ACP (#14150), and sanitizes Unicode tags in MCP tool definitions at discovery (#14059). MCP Apps render in Goose Desktop only: the CLI probe declared no io.modelcontextprotocol/ui extension. Goose uses OAuth with CIMD/DCR; Client Credentials is not listed in the client matrix.',
    listedInClientMatrix: true,
    knownBugs: [
      {
        id: 'goose-live-tool-lists-modern',
        versions: '1.62.0-1.64.0',
        summary: 'On a 2026-07-28 connection Goose never opens subscriptions/listen, so it does not re-list tools after a change notice; only the 2025-11-25 fallback re-lists after notifications/tools/list_changed. v1.64.0 does not add subscriptions/listen.',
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
      'https://github.com/aaif-goose/goose/releases/tag/v1.64.0',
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
    checkedAt: '2026-12-21',
    coversThrough: '2026-12-18',
    defaultProtocolEra: 'legacy',
    protocolNote: 'The default era is legacy (plain initialize, no probing). Use --protocol-era auto or --protocol-era modern for server/discover, Tasks, Events and Skills. Inspector 2.20.0 was published 2026-12-18; no newer release was listed on 2026-12-21. Catalog: ~/.mcp-inspector/mcp.json (or MCP_CATALOG_PATH), mcpServers with type "streamable-http" and url; --config <path> is read-only.',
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
      'https://modelcontextprotocol.io/docs/2026-07-28/tools/inspector/configuration',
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
    checkedAt: '2026-12-21',
    coversThrough: '2026-12-18',
    unverifiedReason: 'Latest release 19.39161.4 (2026-12-18, bundles Claude Code 2.1.353) was not probed; verified build stays 18.35363.2.',
    defaultProtocolEra: 'auto',
    protocolNote: 'Remote connectors try server/discover on 2026-07-28 and fall back to initialize on 2025-11-25 (Claude Desktop 18.35363.2); local stdio servers start on 2025-11-25. Latest release 19.39161.4 (2026-12-18, bundles Claude Code 2.1.353) was not probed; 18.35363.2 is the verified build, so 19.39161.4 stays unverified. Client Credentials: a machine-to-machine client_credentials grant is not supported for connectors.',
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
    verifiedVersion: '1.33.0',
    apps: 'no',
    clientCredentials: 'no',
    enterpriseAuth: 'no',
    skills: 'no',
    tasks: 'no',
    events: 'no',
    checkedAt: '2026-12-21',
    coversThrough: '2026-12-16',
    defaultProtocolEra: 'legacy',
    protocolNote: 'Zed 1.33.0 (2026-12-16, MCP timeout notification fix) sends initialize with protocolVersion 2025-11-25 (2025-06-18 also accepted; measured at v1.31.0, no source shows a change) and has no server/discover, tasks, events, skills or ui extension. 1.34.0-pre is a prerelease and not verified. OAuth uses CIMD (https://zed.dev/oauth/client-metadata.json) with a DCR fallback; Client Credentials no: no source for the client_credentials grant in Zed OAuth (marked not supported).',
    listedInClientMatrix: false,
    knownBugs: [],
    sources: [
      CLIENT_MATRIX,
      'https://mcpclients.dev/clients/zed/',
      'https://zed.dev/docs/ai/mcp',
      'https://github.com/zed-industries/zed/releases/tag/v1.33.0',
    ],
  },
  continue: {
    host: 'continue',
    name: 'Continue',
    minVersion: '2.0.0',
    verifiedVersion: '2.0.0',
    apps: 'partial',
    clientCredentials: 'no',
    enterpriseAuth: 'no',
    skills: 'no',
    tasks: 'no',
    events: 'no',
    defaultProtocolEra: 'legacy',
    protocolNote: 'Continue 2.0.0 is the final release; the repository is read-only and no longer maintained (checked 2026-12-14). It sends initialize with protocolVersion 2025-11-25 (cn 1.5.47 probe) and has no server/discover. The IDE GUI renders MCP App UI from _meta.ui.resourceUri, but the client declares capabilities {} and never advertises io.modelcontextprotocol/ui. Config: .continue/mcpServers/*.yaml (JSON also accepted). Client Credentials no: MCPOauth registers with DCR only and no source mentions the client_credentials grant (marked not supported).',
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
    checkedAt: '2026-12-21',
    coversThrough: '2026-12-20',
    unverifiedReason: 'Latest release v1.0.8 (release 2026-12-19, published 2026-12-20) was not probed and the release page lists no MCP changes; verified MCP build stays 1.0.0.',
    defaultProtocolEra: 'auto',
    protocolNote: 'Default protocol auto (Hermes 1.0.0 code) tries server/discover on 2026-07-28 first and falls back to initialize on 2025-11-25; the config reference still says the legacy handshake comes first, so code and docs disagree. MCP Apps is proposed in open PR #172057 (2026-12-17) and is not in v1.0.7 or v1.0.8. Latest release v1.0.8 (release 2026-12-19, published 2026-12-20) was not probed for MCP changes and its release page lists no MCP entries; verified MCP build stays 1.0.0. v1.0.7 (2026-12-17) was not probed either.',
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
      'https://github.com/NousResearch/hermes-agent/releases/tag/v1.0.8',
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

  openclaw: {
    host: 'openclaw',
    name: 'OpenClaw',
    minVersion: '2026.12.5',
    verifiedVersion: '2026.12.17',
    apps: 'yes',
    clientCredentials: 'no',
    enterpriseAuth: 'no',
    skills: 'no',
    tasks: 'no',
    events: 'partial',
    eventsDelivery: 'webhook',
    checkedAt: '2026-12-21',
    coversThrough: '2026-12-21',
    defaultProtocolEra: 'legacy',
    protocolNote: 'OpenClaw 2026.12.17 (published 2026-12-21; its changelog lists no MCP entries) and 2026.12.16 (2026-12-19) embed @modelcontextprotocol/client 2.4.0 in legacy mode (initialize 2025-11-25); only the native Codex harness bridge tries 2026-07-28. 2026.12.16 lets you review complete MCP App messages and file paths before approval, stops a replacement page from using an MCP App connection after navigation, and fixes paused or removed MCP automation webhooks after a Gateway restart. MCP Apps is in the Control UI behind mcp.apps.enabled (2026.7.2-beta.1). Events is the opt-in bundled mcp-events plugin with the OpenAI webhook profile only (2026.10.10-beta.1). CIMD is partial (only with a self-hosted metadata document); Tasks, Skills over MCP, EMA and Client Credentials have no source and are marked not supported. Config: ~/.openclaw/openclaw.json (or OPENCLAW_CONFIG_PATH; JSON5) with mcp.servers.<name>; setup plans the documented CLI command openclaw mcp add mcp-aio --url ... --transport streamable-http --auth oauth.',
    listedInClientMatrix: false,
    knownBugs: [
      {
        id: 'openclaw-apps-flag',
        versions: '2026.12.5-2026.12.17',
        summary: 'MCP Apps render in the Control UI only when mcp.apps.enabled is on; the embedded agent runtime still connects in the legacy 2025-11-25 era, so Tasks, Skills and Events poll/stream on 2026-07-28 are not available.',
        recommendation: 'Enable mcp.apps.enabled in the Control UI and keep the gateway profile; use the native Codex bridge if you need 2026-07-28 discovery.',
        source: 'https://docs.openclaw.ai/cli/mcp/apps',
      },
      {
        id: 'openclaw-events-webhook',
        versions: '2026.12.5-2026.12.17',
        summary: 'Events are an opt-in bundled plugin (mcp-events) that delivers through the OpenAI webhook profile only; poll and stream are not offered.',
        recommendation: 'Use a public HTTPS webhook listener and the draft ChatGPT webhook contract if you enable Events for OpenClaw.',
        source: 'https://docs.openclaw.ai/automation/mcp-events',
      },
    ],
    sources: [
      'https://mcpclients.dev/clients/openclaw/',
      'https://docs.openclaw.ai/cli/mcp',
      'https://docs.openclaw.ai/tools/mcp',
      'https://docs.openclaw.ai/cli/mcp/registry',
      'https://docs.openclaw.ai/help/faq/config-basics',
      'https://docs.openclaw.ai/cli/mcp/apps',
      'https://docs.openclaw.ai/automation/mcp-events',
      'https://github.com/openclaw/openclaw/releases/tag/v2026.12.15',
      'https://github.com/openclaw/openclaw/releases/tag/v2026.12.16',
      'https://github.com/openclaw/openclaw/releases/tag/v2026.12.17',
    ],
  },
  opencode: {
    host: 'opencode',
    name: 'OpenCode',
    minVersion: '2.4.0',
    verifiedVersion: '2.6.4',
    apps: 'no',
    clientCredentials: 'no',
    enterpriseAuth: 'no',
    skills: 'yes',
    tasks: 'no',
    events: 'yes',
    checkedAt: '2026-12-21',
    coversThrough: '2026-12-18',
    defaultProtocolEra: 'auto',
    protocolNote: 'OpenCode 2.6.4 (2026-12-18) sends server/discover on 2026-07-28 first and falls back to initialize on 2025-11-25 (protocol auto since 2.4.0). 2.6.0 (2026-12-17) exposes skills from connected MCP servers as <server>:<skill> without a flag, so Skills over MCP is yes; it also keeps experimental MCP Apps off in the Rune desktop unless the mcp_apps plugin is ported. 2.6.4 accepts Microsoft Entra multi-tenant {tenantid} issuer templates during MCP OAuth discovery and keeps recent workspace MCP connections for a 10 s grace window. Events is supported since 2.4.0 (2026-11-23). MCP Apps is no: the CLI declares no ui extension and the experimental desktop plugin is not ported to Rune. OAuth uses CIMD; Tasks, EMA and Client Credentials have no source and are marked not supported. Config: ~/.config/opencode/opencode.json(c) or project opencode.json(c) / .opencode/opencode.json(c), V2 key mcp.servers; setup plans the documented CLI command opencode mcp add (--global for user config) and does not rewrite JSONC.',
    listedInClientMatrix: false,
    knownBugs: [],
    sources: [
      'https://mcpclients.dev/clients/opencode/',
      'https://opencode.ai/changelog',
      'https://opencode.ai/changelog/v2.6.4',
      'https://opencode.ai/changelog/v2.6.0',
      'https://opencode.ai/docs/mcp-servers',
      'https://opencode.ai/docs/cli/commands',
      'https://opencode.ai/docs/config',
    ],
  },
  antigravity: {
    host: 'antigravity',
    name: 'Google Antigravity',
    minVersion: 'App 2.34.0 / CLI 1.5.26',
    verifiedVersion: 'App 2.39.0 / CLI 1.6.1',
    apps: 'partial',
    clientCredentials: 'no',
    enterpriseAuth: 'no',
    skills: 'no',
    tasks: 'no',
    events: 'no',
    checkedAt: '2026-12-21',
    coversThrough: '2026-12-18',
    defaultProtocolEra: 'auto',
    protocolNote: 'Google Antigravity App 2.39.0 (2026-12-08) and CLI 1.6.1 (2026-12-18) send server/discover on 2026-07-28 with a legacy fallback. CLI 1.6.1 adds Agent Plugins 1.1, validates local plugin and MCP OAuth URLs before opening a browser, and adds HTTP/2 keepalive and bounded Streamable HTTP session teardown; the 1.6.0 and 1.6.1 notes list no capability change. MCP Apps is partial: App 2.34.0+ (2026-11-20) declares io.modelcontextprotocol/ui; the CLI renders plain text and leaves McpAppsEnabled off. Auth uses CIMD (https://antigravity.google/oauth/client-metadata.json) or manual oauth.clientId/secret; EMA, Tasks, Events, Skills over MCP and the Client Credentials extension have no source and are marked not supported. Config: mcp_config.json (shared ~/.gemini/config/mcp_config.json; serverUrl or url).',
    listedInClientMatrix: false,
    knownBugs: [],
    sources: [
      'https://mcpclients.dev/clients/antigravity/',
      'https://antigravity.google/docs/mcp',
      'https://github.com/google-antigravity/antigravity-cli/releases/tag/1.5.29',
      'https://github.com/google-antigravity/antigravity-cli/releases/tag/1.6.1',
    ],
  },
  'grok-build': {
    host: 'grok-build',
    name: 'Grok Build',
    minVersion: '2.0.9',
    verifiedVersion: '2.0.15',
    apps: 'no',
    clientCredentials: 'no',
    enterpriseAuth: 'no',
    skills: 'no',
    tasks: 'no',
    events: 'no',
    unverifiedReason: 'The Grok Build changelog https://x.ai/build/changelog (read 2026-12-21) is updated 2026-12-09 and lists 2.0.13 (2026-12-05), not the claimed 2.0.15; 2.0.15 stays unverified.',
    defaultProtocolEra: 'legacy',
    protocolNote: 'Grok Build 2.0.15 (checked 2026-12-08) sends initialize on 2025-11-25 (grok mcp doctor probe) and has no app bridge even though it declares the ui extension. Unverified on 2026-12-21: https://x.ai/build/changelog (updated 2026-12-09) lists 2.0.13 (2026-12-05), not 2.0.15. CIMD arrived in 2.0.9 (2026-12-03); 2.0.7 and earlier do not support metadata documents. Skills use the x.ai/skills/list protocol, not SEP-2640. Tasks, Events, EMA and Client Credentials have no source and are marked not supported. Config: TOML .grok/config.toml (project) or ~/.grok/config.toml (or $GROK_HOME/config.toml), section [mcp_servers.mcp-aio].',
    listedInClientMatrix: false,
    knownBugs: [
      {
        id: 'grok-cimd-min-version',
        versions: '2.0.5-2.0.8',
        summary: 'MCP sign-in with servers that only support client metadata documents arrived in Grok Build 2.0.9 (2026-12-03); older builds lack client_id_metadata_document_supported.',
        recommendation: 'Use Grok Build 2.0.9 or newer, or use OAuth with DCR or a Bearer token on older builds.',
        source: 'https://x.ai/build/changelog',
      },
    ],
    sources: [
      'https://mcpclients.dev/clients/grok-build/',
      'https://x.ai/build/changelog',
      'https://add-mcp.com/docs/agents',
    ],
  },
  postman: {
    host: 'postman',
    name: 'Postman',
    minVersion: '12.39.0',
    verifiedVersion: '12.40.2',
    apps: 'partial',
    clientCredentials: 'no',
    enterpriseAuth: 'no',
    skills: 'partial',
    tasks: 'no',
    events: 'yes',
    defaultProtocolEra: 'auto',
    protocolNote: 'Postman 12.40.2 (2026-12-09) defaults to protocol Auto: server/discover on 2026-07-28 first with a legacy fallback. Events is supported since 12.39.0 (2026-11-30) with push, poll and webhook delivery on 2026-07-28; Postman CLI 1.95.0 adds the same. MCP Apps is partial (renders server UI in Preview since 11.79.5 but does not declare io.modelcontextprotocol/ui). Skills over MCP is partial (declares io.modelcontextprotocol/skills, calls skills/list and skills/get). Auth uses CIMD in the app (CLI uses DCR). Tasks, EMA and Client Credentials have no source and are marked not supported. Config: no local MCP config file; add an MCP request in the Postman app (https://learning.postman.com/docs/use/send-requests/protocols/mcp-requests/create/) or use postman mcp CLI (inspect/login only).',
    listedInClientMatrix: false,
    knownBugs: [],
    sources: [
      'https://mcpclients.dev/clients/postman/',
      'https://blog.postman.com/whats-new-in-postman-mcp-events-and-cli-testing/',
      'https://learning.postman.com/docs/use/send-requests/protocols/mcp-requests/create/',
      'https://learning.postman.com/docs/postman-cli/postman-cli-mcp/postman-cli-mcp-overview',
    ],
  },
  'microsoft-365-copilot': {
    host: 'microsoft-365-copilot',
    name: 'Microsoft 365 Copilot',
    minVersion: '2026-12-09',
    verifiedVersion: '2026-12-09',
    apps: 'yes',
    clientCredentials: 'no',
    enterpriseAuth: 'no',
    skills: 'no',
    tasks: 'no',
    events: 'no',
    defaultProtocolEra: 'unknown',
    protocolNote: 'Microsoft 365 Copilot / Copilot Studio MCP Apps in preview (2026-12-09; declarative agent plugins since 2026-11-16), Streamable transport only. Auth is OAuth 2.1 or Microsoft Entra ID SSO (not the EMA extension). Protocol era is unknown: no source states 2025-11-25 versus 2026-07-28 / server/discover. Client Credentials, EMA, Skills, Tasks and Events have no source (the official matrix row is empty) and are marked not supported. Config: no local mcpServers file; add the server by hand in Copilot Studio (Tools > Add a tool > New tool > Model Context Protocol) per https://learn.microsoft.com/en-us/microsoft-copilot-studio/mcp-add-existing-server-to-agent or in an agent/plugin manifest in Microsoft 365 Agents Toolkit 6.12.0+.',
    unknownReason: 'Protocol era is unknown: no source states 2025-11-25 versus 2026-07-28 / server/discover.',
    listedInClientMatrix: false,
    knownBugs: [],
    sources: [
      'https://learn.microsoft.com/en-us/microsoft-365-copilot/extensibility/plugin-mcp-apps',
      'https://learn.microsoft.com/en-us/microsoft-copilot-studio/agents-experience/mcp-apps',
      'https://learn.microsoft.com/en-us/microsoft-copilot-studio/mcp-add-existing-server-to-agent',
      'https://learn.microsoft.com/en-us/microsoft-365/copilot/extensibility/configure-plugin-mcp-servers',
      'https://www.microsoft.com/en-us/copilot/blog/copilot-studio/new-and-improved-mcp-apps-msagent-cli-and-other-powerful-agent-capabilities-in-microsoft-copilot-studio/',
    ],
  },
}

export function hostMatrixEntry(host: SetupHost): HostMatrixEntry {
  return HOST_MATRIX[host]
}

export function hostMatrixCheckedAt(entry: HostMatrixEntry): string {
  return entry.checkedAt ?? HOST_MATRIX_CHECKED
}

/** R410: one clear failure when a dated row is older than the release date it claims to cover. */
export function hostMatrixCoverageError(entry: HostMatrixEntry): string | null {
  if (!entry.coversThrough) return null
  const checked = hostMatrixCheckedAt(entry)
  if (checked >= entry.coversThrough) return null
  return `R410: ${entry.name} (${entry.host}) is dated ${checked} but claims to cover host releases through ${entry.coversThrough}; re-read the row sources or lower coversThrough`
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
  return `${entry.name} (${hostMatrixCheckedAt(entry)})${versions}: ${support}; default protocol era ${entry.defaultProtocolEra}`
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
  if (entry.host === 'claude-code') {
    notes.push('Claude Code 2.1.353 calls app-only MCP tools (_meta.ui.visibility ["app"], hidden from the model) through the local Mods API $.mcp.call with { asApp: true }; a host or session without that app context does not see or call them.')
    notes.push('Claude Code 2.1.353 defaults (https://github.com/anthropics/claude-code/releases/tag/v2.1.353, read 2026-12-21): mcp_tool hooks disconnect by default - when the server connection or session is lost they block the guarded action in some cases, and "onFailure": "continue" on the hook is the opt-out. MCP sign-in from a link now asks for confirmation after the browser step with No selected by default; sessions that cannot ask are sent to /mcp.')
  }
  if (entry.host === 'codex') {
    notes.push('Codex 0.172.0+ enables lazy startup for optional stdio MCP servers with a cached tool list: the server starts on the first tool call (set mcp_lazy_stdio_startup = false under [features] to start it with the thread), so a first-call failure appears mid-session. Streamable HTTP stays on the 2025-06-18 legacy era.')
  }
  if (entry.host === 'vscode') {
    notes.push('VS Code 1.151.1 negotiates 2025-11-25 (legacy era); Skills over MCP is partial (experimental and off by default: chat.agentHost.mcpSkills.enabled in the Copilot harness; docs read 2026-12-21); Client Credentials, EMA and Events are not supported in the current matrix.')
  }
  if (entry.host === 'claude-desktop') {
    notes.push('Keep the remote OAuth connector entry: remote connectors negotiate 2026-07-28 (Tasks and MCP Apps need it); local stdio servers start on 2025-11-25. Skills over MCP is not delivered to Desktop connectors.')
  }
  if (entry.host === 'goose') {
    notes.push('Use Goose Desktop for MCP Apps; the Goose CLI declares no ui extension. Goose 1.64.0 sanitizes Unicode tags in MCP tool definitions at discovery. On a modern connection, start a new session after a tool-list change because v1.64.0 still does not open subscriptions/listen.')
  }
  if (entry.host === 'hermes') {
    notes.push('Keep auth: oauth; enable Events only with events: true and a public HTTPS webhook listener (poll and push are not implemented). If you need 2026-07-28 features, set protocol: stateless explicitly.')
  }
  if (entry.host === 'gemini-cli') {
    notes.push('Keep the browser OAuth flow (DCR) or the token fallback; Gemini CLI uses the legacy initialize handshake, so Tasks, Events and Skills over MCP are not available. Check requested scopes on the consent screen.')
  }
  if (entry.host === 'copilot-cli') {
    notes.push('Pass --experimental (or /settings experimental on) to load Skills over MCP and MCP Tasks; each skill needs user consent. Client Credentials fields need Copilot CLI 1.0.124+ (1.0.125+ keeps the connection on token refresh). 1.0.129+ also loads MCP servers from .copilot/mcp-config.json in trusted workspaces and supports custom OAuth callback paths via auth.redirectPath.')
  }
  if (entry.host === 'windsurf') {
    notes.push('Devin Desktop (formerly Windsurf) uses ~/.config/devin/mcp_config.json, .devin/mcp_config.json or .devin/mcp_config.local.json (mcpServers; legacy ~/.codeium/windsurf/mcp_config.json is an editor discovery import source); setup merges it directly. Use interactive OAuth or the token fallback; after a catalog or bridge change, press the MCP refresh button or restart the app.')
  }
  if (entry.host === 'openclaw') {
    notes.push('OpenClaw uses ~/.openclaw/openclaw.json (or OPENCLAW_CONFIG_PATH; JSON5) with mcp.servers.<name> and the documented CLI openclaw mcp add mcp-aio --url ... --transport streamable-http --auth oauth; setup plans that CLI command. Enable mcp.apps.enabled in the Control UI for MCP Apps; the embedded runtime connects in the legacy era.')
  }
  if (entry.host === 'opencode') {
    notes.push('OpenCode uses ~/.config/opencode/opencode.json(c) or project opencode.json(c) / .opencode/opencode.json(c) with V2 key mcp.servers and the documented CLI opencode mcp add (--global for user config); setup plans that CLI command and does not rewrite JSONC. Keep the gateway profile and OAuth (CIMD). OpenCode 2.6+ exposes skills from connected MCP servers by default (<server>:<skill>).')
  }
  if (entry.host === 'antigravity') {
    notes.push('Use the Antigravity App for MCP Apps; the CLI renders plain text. Config is mcp_config.json (shared ~/.gemini/config/mcp_config.json, serverUrl) and Auth uses CIMD; pass --config to override the path.')
  }
  if (entry.host === 'grok-build') {
    notes.push('Grok Build uses TOML (.grok/config.toml or ~/.grok/config.toml) and connects in the legacy era; CIMD needs 2.0.9+. Keep the gateway profile.')
  }
  if (entry.host === 'postman') {
    notes.push('Postman has no local MCP config file: add the remote URL as an MCP request in the Postman app (https://learning.postman.com/docs/use/send-requests/protocols/mcp-requests/create/); postman mcp CLI only inspects a server and stores OAuth sign-ins. Events work on 2026-07-28; MCP Apps renders in Preview only and Postman does not declare the ui extension.')
  }
  if (entry.host === 'microsoft-365-copilot') {
    notes.push('Microsoft 365 Copilot / Copilot Studio has no local mcpServers file: add the server by hand in Copilot Studio (Tools > Add a tool > New tool > Model Context Protocol; https://learn.microsoft.com/en-us/microsoft-copilot-studio/mcp-add-existing-server-to-agent) or in an agent manifest (Microsoft 365 Agents Toolkit 6.12.0+). MCP Apps is in preview; Streamable HTTP only; protocol era is unknown, so keep the gateway profile.')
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
  if (entry.unverifiedReason) {
    notes.push(`${entry.name}: unverified claim - ${entry.unverifiedReason}`)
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
  coversThrough?: string
  unverifiedReason?: string
  unknownReason?: string
  listedInClientMatrix: boolean
  knownBugs: HostKnownBug[]
  sources: string[]
  recommendations: string[]
}

export function hostMatrixReport(entry: HostMatrixEntry): HostMatrixReport {
  return {
    checkedAt: hostMatrixCheckedAt(entry),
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
    ...(entry.coversThrough ? { coversThrough: entry.coversThrough } : {}),
    ...(entry.unverifiedReason ? { unverifiedReason: entry.unverifiedReason } : {}),
    ...(entry.unknownReason ? { unknownReason: entry.unknownReason } : {}),
    listedInClientMatrix: entry.listedInClientMatrix,
    knownBugs: entry.knownBugs,
    sources: entry.sources,
    recommendations: hostMatrixRecommendations(entry),
  }
}

export function hostMatrixSetupNotes(host: SetupHost): string[] {
  const entry = hostMatrixEntry(host)
  return [`Host support (${hostMatrixCheckedAt(entry)}): ${formatHostSupport(entry)}.`, ...hostMatrixRecommendations(entry)]
}
