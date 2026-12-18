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

const UNKNOWN_SUPPORT = {
  apps: 'unknown',
  clientCredentials: 'unknown',
  enterpriseAuth: 'unknown',
  skills: 'unknown',
  tasks: 'unknown',
  events: 'unknown',
} as const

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
    minVersion: null,
    verifiedVersion: null,
    ...UNKNOWN_SUPPORT,
    defaultProtocolEra: 'unknown',
    protocolNote: 'Not listed in the official extension client matrix.',
    listedInClientMatrix: false,
    knownBugs: [],
    sources: [CLIENT_MATRIX],
  },
  'gemini-cli': {
    host: 'gemini-cli',
    name: 'Gemini CLI',
    minVersion: null,
    verifiedVersion: null,
    ...UNKNOWN_SUPPORT,
    defaultProtocolEra: 'unknown',
    protocolNote: 'Not listed in the official extension client matrix.',
    listedInClientMatrix: false,
    knownBugs: [],
    sources: [CLIENT_MATRIX],
  },
  'copilot-cli': {
    host: 'copilot-cli',
    name: 'Copilot CLI',
    minVersion: null,
    verifiedVersion: null,
    ...UNKNOWN_SUPPORT,
    defaultProtocolEra: 'unknown',
    protocolNote: 'Not listed in the official extension client matrix; client_credentials needs Copilot CLI 1.0.124+ (1.0.125+ keeps the connection on refresh).',
    listedInClientMatrix: false,
    knownBugs: [],
    sources: [CLIENT_MATRIX, 'https://docs.github.com/en/copilot/how-tos/provide-context/use-mcp-in-your-github-copilot-environment'],
  },
  goose: {
    host: 'goose',
    name: 'Goose',
    minVersion: null,
    verifiedVersion: null,
    apps: 'yes',
    clientCredentials: 'no',
    enterpriseAuth: 'no',
    skills: 'no',
    tasks: 'no',
    events: 'no',
    defaultProtocolEra: 'unknown',
    protocolNote: 'Not listed with a protocol era in the client matrix.',
    listedInClientMatrix: true,
    knownBugs: [],
    sources: [CLIENT_MATRIX],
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
    minVersion: null,
    verifiedVersion: null,
    apps: 'yes',
    clientCredentials: 'no',
    enterpriseAuth: 'no',
    skills: 'no',
    tasks: 'no',
    events: 'no',
    defaultProtocolEra: 'unknown',
    protocolNote: 'Not listed with a protocol era in the client matrix.',
    listedInClientMatrix: true,
    knownBugs: [],
    sources: [CLIENT_MATRIX],
  },
  zed: {
    host: 'zed',
    name: 'Zed',
    minVersion: null,
    verifiedVersion: null,
    ...UNKNOWN_SUPPORT,
    defaultProtocolEra: 'unknown',
    protocolNote: 'Not listed in the official extension client matrix.',
    listedInClientMatrix: false,
    knownBugs: [],
    sources: [CLIENT_MATRIX],
  },
  continue: {
    host: 'continue',
    name: 'Continue',
    minVersion: null,
    verifiedVersion: null,
    ...UNKNOWN_SUPPORT,
    defaultProtocolEra: 'unknown',
    protocolNote: 'Not listed in the official extension client matrix.',
    listedInClientMatrix: false,
    knownBugs: [],
    sources: [CLIENT_MATRIX],
  },
  hermes: {
    host: 'hermes',
    name: 'Hermes Agent',
    minVersion: null,
    verifiedVersion: null,
    apps: 'no',
    clientCredentials: 'no',
    enterpriseAuth: 'no',
    skills: 'no',
    tasks: 'no',
    events: 'partial',
    eventsDelivery: 'webhook',
    defaultProtocolEra: 'unknown',
    protocolNote: 'Not listed with a protocol era in the client matrix.',
    listedInClientMatrix: true,
    knownBugs: [],
    sources: [CLIENT_MATRIX, 'https://hermes-agent.nousresearch.com/docs/user-guide/features/mcp'],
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

export function hostMatrixRecommendations(entry: HostMatrixEntry): string[] {
  const notes: string[] = []
  if (!entry.listedInClientMatrix) {
    notes.push(
      `${entry.name} is not listed in the official MCP extension client matrix; support for Apps, Client Credentials, EMA, Skills, Tasks and Events is unknown. Only the config and endpoint checks apply.`,
    )
  }
  if (entry.clientCredentials === 'yes') {
    notes.push(
      `Enable AGENT_ENV_OAUTH_CLIENT_CREDENTIALS_ENABLED=1 on the server and add the machine client to oauth-clients.json (client_id, scopes ["mcp:call"], client_secret_hash or jwks) for ${entry.name} ${entry.minVersion ?? ''} client credentials.`.replace(/\s+\.$/, '.'),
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
  const unsupported = (
    [
      ['MCP Apps', entry.apps],
      ['Enterprise Auth (EMA)', entry.enterpriseAuth],
      ['Skills', entry.skills],
      ['Tasks', entry.tasks],
      ['Events', entry.events],
    ] as const
  )
    .filter(([, value]) => value === 'no')
    .map(([label]) => label)
  if (unsupported.length > 0 && entry.listedInClientMatrix) {
    notes.push(`${entry.name} does not support: ${unsupported.join(', ')}. Keep the gateway profile and OAuth/token auth; do not promise those features for this host.`)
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
