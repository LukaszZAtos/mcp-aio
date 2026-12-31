/**
 * Zero-config MCP host setup generator and offline client config validator (G1).
 * Pure ASCII English, zero external dependencies, zero hardcoded secrets.
 */
import { HOST_MATRIX, type HostMatrixEntry } from './host-matrix.js'
import {
  CURSOR_TOOL_LIMIT,
  MCP_PROFILE_IDS,
  type McpProfileId,
} from '../tools/env.js'

export type HostSetupFormat = 'json' | 'toml' | 'cli'

export interface HostSetupSummary {
  host: string
  name: string
  verifiedVersion: string | null
  recommendedProfile: McpProfileId
  configPathHint: string
  capabilities: {
    apps: string
    skills: string
    tasks: string
    events: string
  }
  knownBugsCount: number
}

export interface HostSetupSnippet {
  host: string
  name: string
  verifiedVersion: string | null
  recommendedProfile: McpProfileId
  selectedProfile: McpProfileId
  transport: 'http' | 'stdio'
  configPathHint: string
  format: HostSetupFormat
  snippet: string
  placeholderTokenVar: 'MCP_AIO_TOKEN'
  capabilities: {
    apps: string
    skills: string
    tasks: string
    events: string
  }
  knownBugsCount: number
  notes: string[]
}

export interface HostConfigFinding {
  severity: 'error' | 'warning' | 'info'
  code:
    | 'hardcoded_secret'
    | 'invalid_json'
    | 'missing_mcp_path'
    | 'insecure_http_remote'
    | 'cursor_tool_limit_risk'
    | 'stale_vscode_config_path'
    | 'unknown_profile'
  message: string
  remediation: string
}

export interface HostConfigValidationResult {
  ok: boolean
  host: string
  errorCount: number
  warningCount: number
  findings: HostConfigFinding[]
}

const DEFAULT_BASE_URL = 'https://your-server.example'
const HIGH_TOOL_PROFILES = new Set<string>(['orchestrator', 'research', 'ops', 'full'])
const PROFILE_ID_SET = new Set<string>(MCP_PROFILE_IDS)

const HOST_CONFIG_PATHS: Record<string, string> = {
  'claude-code': '~/.claude.json (or claude mcp add)',
  codex: '~/.codex/config.toml',
  cursor: '.cursor/mcp.json',
  vscode: '.mcp.json (workspace root)',
  windsurf: '~/.codeium/windsurf/mcp_config.json',
  'gemini-cli': '~/.gemini/settings.json',
  'copilot-cli': '~/.copilot/mcp-config.json',
  goose: '~/.config/goose/config.yaml',
  inspector: 'MCP Inspector UI',
  'claude-desktop': '~/Library/Application Support/Claude/claude_desktop_config.json',
  zed: '~/.config/zed/settings.json',
  continue: '~/.continue/config.json',
  hermes: '~/.hermes/config.json',
  kiro: '~/.kiro/settings/mcp.json',
  openclaw: '~/.openclaw/mcp.json',
  opencode: '~/.config/opencode/opencode.json',
  antigravity: '~/.gemini/antigravity/mcp_config.json',
  'grok-build': '~/.grok/mcp.json',
  postman: 'Postman MCP workspace',
  'microsoft-365-copilot': 'Microsoft 365 Copilot plugin manifest',
}

const HARDCODED_SECRET_PATTERNS: Array<{ label: string; pattern: RegExp }> = [
  { label: 'aenv token', pattern: /\baenv_[A-Za-z0-9_-]{12,}/ },
  { label: 'GitHub PAT', pattern: /\bghp_[A-Za-z0-9]{20,}/ },
  { label: 'API secret key', pattern: /\bsk-[A-Za-z0-9_-]{16,}/ },
  { label: 'Bearer literal token', pattern: /Bearer\s+(?!\$|<|input:|env:)[A-Za-z0-9._-]{17,}/i },
]

function normalizeBaseUrl(raw?: string): string {
  const clean = (raw ?? DEFAULT_BASE_URL).trim().replace(/\/+$/, '')
  return clean || DEFAULT_BASE_URL
}

function normalizeHostId(raw: string): string {
  return raw.trim().toLowerCase()
}

function getMatrixEntry(hostId: string): HostMatrixEntry | null {
  const map = HOST_MATRIX as Record<string, HostMatrixEntry>
  return Object.prototype.hasOwnProperty.call(map, hostId) ? map[hostId]! : null
}

function configPathHintFor(hostId: string): string {
  return HOST_CONFIG_PATHS[hostId] ?? `${hostId} MCP configuration file`
}

export function recommendProfileForHost(hostId: string): McpProfileId {
  const clean = normalizeHostId(hostId)
  if (clean === 'cursor') return 'coding'
  return 'gateway'
}

export function listSupportedSetupHosts(): HostSetupSummary[] {
  return Object.values(HOST_MATRIX)
    .map((entry) => ({
      host: entry.host,
      name: entry.name,
      verifiedVersion: entry.verifiedVersion,
      recommendedProfile: recommendProfileForHost(entry.host),
      configPathHint: configPathHintFor(entry.host),
      capabilities: {
        apps: entry.apps,
        skills: entry.skills,
        tasks: entry.tasks,
        events: entry.events,
      },
      knownBugsCount: entry.knownBugs.length,
    }))
    .sort((a, b) => a.host.localeCompare(b.host))
}

function buildStdioSnippet(hostId: string, selectedProfile: McpProfileId): { format: HostSetupFormat; snippet: string } {
  if (hostId === 'codex') {
    return {
      format: 'toml',
      snippet: [
        '[mcp_servers.mcp_aio]',
        'command = "npx"',
        `args = ["-y", "agent-env-mcp-server", "--profile", "${selectedProfile}"]`,
      ].join('\n'),
    }
  }
  if (hostId === 'claude-code') {
    return {
      format: 'cli',
      snippet: `claude mcp add mcp-aio -- npx -y agent-env-mcp-server --profile ${selectedProfile}`,
    }
  }
  if (hostId === 'vscode') {
    return {
      format: 'json',
      snippet: JSON.stringify(
        {
          servers: {
            'mcp-aio': {
              type: 'stdio',
              command: 'npx',
              args: ['-y', 'agent-env-mcp-server', '--profile', selectedProfile],
            },
          },
        },
        null,
        2,
      ),
    }
  }
  return {
    format: 'json',
    snippet: JSON.stringify(
      {
        mcpServers: {
          'mcp-aio': {
            command: 'npx',
            args: ['-y', 'agent-env-mcp-server', '--profile', selectedProfile],
          },
        },
      },
      null,
      2,
    ),
  }
}

function buildHttpSnippet(
  hostId: string,
  baseUrl: string,
  selectedProfile: McpProfileId,
): { format: HostSetupFormat; snippet: string } {
  const endpoint = `${baseUrl}/mcp?profile=${selectedProfile}`
  if (hostId === 'codex') {
    return {
      format: 'toml',
      snippet: [
        '[mcp_servers.mcp_aio]',
        `url = "${endpoint}"`,
        'bearer_token_env_var = "MCP_AIO_TOKEN"',
      ].join('\n'),
    }
  }
  if (hostId === 'claude-code') {
    return {
      format: 'cli',
      snippet: `claude mcp add --transport http mcp-aio "${endpoint}" --header "Authorization: Bearer \${MCP_AIO_TOKEN}"`,
    }
  }
  if (hostId === 'vscode') {
    return {
      format: 'json',
      snippet: JSON.stringify(
        {
          inputs: [
            {
              id: 'mcpAioToken',
              type: 'promptString',
              description: 'MCP-AIO Bearer token',
              password: true,
            },
          ],
          servers: {
            'mcp-aio': {
              type: 'http',
              url: endpoint,
              headers: {
                Authorization: 'Bearer ${input:mcpAioToken}',
              },
            },
          },
        },
        null,
        2,
      ),
    }
  }
  return {
    format: 'json',
    snippet: JSON.stringify(
      {
        mcpServers: {
          'mcp-aio': {
            url: endpoint,
            headers: {
              Authorization: 'Bearer ${MCP_AIO_TOKEN}',
            },
          },
        },
      },
      null,
      2,
    ),
  }
}

export function generateHostSetupSnippet(input: {
  host: string
  baseUrl?: string
  profile?: McpProfileId
  transport?: 'http' | 'stdio'
}): HostSetupSnippet | null {
  const hostId = normalizeHostId(input.host)
  const entry = getMatrixEntry(hostId)
  if (!entry) return null

  const recommendedProfile = recommendProfileForHost(hostId)
  const selectedProfile =
    input.profile && PROFILE_ID_SET.has(input.profile) ? input.profile : recommendedProfile
  const transport = input.transport === 'stdio' ? 'stdio' : 'http'
  const baseUrl = normalizeBaseUrl(input.baseUrl)

  const rendered =
    transport === 'stdio'
      ? buildStdioSnippet(hostId, selectedProfile)
      : buildHttpSnippet(hostId, baseUrl, selectedProfile)

  const notes: string[] = [
    `Store the Bearer token in environment variable MCP_AIO_TOKEN; never commit raw tokens to config files.`,
  ]
  if (hostId === 'vscode') {
    notes.push('Use workspace-root .mcp.json instead of the legacy .vscode/mcp.json path.')
  }
  if (hostId === 'cursor') {
    notes.push(
      `Cursor enforces a ${CURSOR_TOOL_LIMIT}-tool cap; the "coding" profile fits cleanly within the limit.`,
    )
  }
  if (hostId === 'claude-code') {
    notes.push('JSON equivalent uses mcpServers["mcp-aio"] with type: "http" and Authorization: Bearer ${MCP_AIO_TOKEN}.')
  }
  for (const bug of entry.knownBugs.slice(0, 3)) {
    notes.push(`Known host issue (${bug.id}): ${bug.summary}`)
  }

  return {
    host: entry.host,
    name: entry.name,
    verifiedVersion: entry.verifiedVersion,
    recommendedProfile,
    selectedProfile,
    transport,
    configPathHint: configPathHintFor(hostId),
    format: rendered.format,
    snippet: rendered.snippet,
    placeholderTokenVar: 'MCP_AIO_TOKEN',
    capabilities: {
      apps: entry.apps,
      skills: entry.skills,
      tasks: entry.tasks,
      events: entry.events,
    },
    knownBugsCount: entry.knownBugs.length,
    notes,
  }
}

function isLoopbackHost(hostname: string): boolean {
  const lower = hostname.toLowerCase()
  return lower === 'localhost' || lower === '127.0.0.1' || lower === '::1' || lower === '[::1]'
}

export function validateHostClientConfig(input: {
  host: string
  rawConfig: string
  configPath?: string
}): HostConfigValidationResult {
  const hostId = normalizeHostId(input.host)
  const raw = input.rawConfig ?? ''
  const findings: HostConfigFinding[] = []

  // 1. Secret detection (never echo matched secret values!).
  for (const rule of HARDCODED_SECRET_PATTERNS) {
    if (rule.pattern.test(raw)) {
      findings.push({
        severity: 'error',
        code: 'hardcoded_secret',
        message: `Detected a hardcoded ${rule.label} inside the client configuration.`,
        remediation: 'Replace the literal credential with an environment placeholder such as ${MCP_AIO_TOKEN}.',
      })
      break
    }
  }

  // 2. JSON syntax validation when content starts like JSON.
  const trimmed = raw.trim()
  if (trimmed.startsWith('{') || trimmed.startsWith('[')) {
    try {
      JSON.parse(trimmed)
    } catch {
      findings.push({
        severity: 'error',
        code: 'invalid_json',
        message: 'Client configuration is not valid JSON.',
        remediation: 'Fix trailing commas, quotes, or brackets and re-run validation.',
      })
    }
  }

  // 3. Stale VS Code config path check (Round 41 T194/R469).
  if (hostId === 'vscode' && input.configPath && input.configPath.replace(/\\/g, '/').includes('.vscode/mcp.json')) {
    findings.push({
      severity: 'warning',
      code: 'stale_vscode_config_path',
      message: 'Detected legacy .vscode/mcp.json path.',
      remediation: 'Move MCP server configuration to workspace-root .mcp.json.',
    })
  }

  // 4. URL transport, path and profile checks.
  const urlMatches = raw.match(/https?:\/\/[^\s"'`<>]+/g) ?? []
  const seenUrls = new Set<string>()
  for (const candidate of urlMatches) {
    const cleaned = candidate.replace(/[),;]+$/, '')
    if (seenUrls.has(cleaned)) continue
    seenUrls.add(cleaned)
    let parsed: URL
    try {
      parsed = new URL(cleaned)
    } catch {
      continue
    }
    if (parsed.protocol === 'http:' && !isLoopbackHost(parsed.hostname)) {
      findings.push({
        severity: 'error',
        code: 'insecure_http_remote',
        message: `Remote endpoint on host "${parsed.hostname}" uses plain http:// instead of https://.`,
        remediation: 'Switch remote MCP connections to https:// to protect Bearer tokens in transit.',
      })
    }
    const pathname = parsed.pathname.replace(/\/+$/, '') || '/'
    if (pathname !== '/mcp') {
      findings.push({
        severity: 'error',
        code: 'missing_mcp_path',
        message: `MCP endpoint path "${pathname}" must be exactly "/mcp".`,
        remediation: 'Update the server URL path to /mcp (for example https://your-server.example/mcp?profile=gateway).',
      })
    }
    const profileParam = parsed.searchParams.get('profile')
    if (profileParam) {
      if (!PROFILE_ID_SET.has(profileParam)) {
        findings.push({
          severity: 'error',
          code: 'unknown_profile',
          message: `Unknown MCP profile "${profileParam}".`,
          remediation: `Use one of: ${MCP_PROFILE_IDS.join(', ')}.`,
        })
      } else if (hostId === 'cursor' && HIGH_TOOL_PROFILES.has(profileParam)) {
        findings.push({
          severity: 'warning',
          code: 'cursor_tool_limit_risk',
          message: `Profile "${profileParam}" exceeds Cursor's ${CURSOR_TOOL_LIMIT}-tool cap.`,
          remediation: 'Use profile "coding" or "gateway" for Cursor.',
        })
      }
    }
  }

  const errorCount = findings.filter((f) => f.severity === 'error').length
  const warningCount = findings.filter((f) => f.severity === 'warning').length

  return {
    ok: errorCount === 0,
    host: hostId,
    errorCount,
    warningCount,
    findings,
  }
}
