/**
 * Root site "Start in 2 minutes" suite: the host configs in src/start-data.ts
 * must match console/docs/hosts/*.md byte for byte, contain environment
 * placeholders only (no token or secret values), and be rendered in all six
 * languages with copy buttons, aria-live feedback and keyboard-focusable
 * code regions.
 *
 * Run from console/:
 *   npx tsx tests/site-start-data.test.ts
 */
import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { access, copyFile, mkdir, mkdtemp, readdir, readFile, rm, symlink, writeFile } from 'node:fs/promises'
import { unlinkSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { createRequire } from 'node:module'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

import { APPROVAL_ENV, APPROVAL_FACTS, AUTHORIZATION_DENIALS } from '../../src/approvals-data.ts'
import { CONTEXT_COST } from '../../src/context-cost-data.ts'
import { formatNumber } from '../../src/i18n/index.tsx'
import { HOSTS } from '../../src/connect-content.ts'
import { OAUTH_CIMD_ENV, OAUTH_DCR_ENV, OAUTH_ENV, OAUTH_FACTS } from '../../src/oauth-data.ts'
import { INSTALL_ENDPOINT, INSTALL_GATEWAY_TOOL_COUNT, INSTALL_GATEWAY_TOOLS, INSTALL_HOSTS, INSTALL_LOCAL_STDIO } from '../../src/install-chooser-data.ts'
import {
  CODE_INTELLIGENCE_COMMANDS,
  CODE_INTELLIGENCE_DOC,
  CODE_INTELLIGENCE_GROUP,
  CODE_INTELLIGENCE_IMPACT_OUTPUT,
  CODE_INTELLIGENCE_PROFILES,
  CODE_INTELLIGENCE_PROOF,
  CODE_INTELLIGENCE_SYMBOL_OUTPUT,
  CODE_INTELLIGENCE_TOOLS,
} from '../../src/code-intelligence-data.ts'
import { START_ENDPOINT, START_HOSTS, ZERO_CONFIG_BLOCKS } from '../../src/start-data.ts'
import { DPOP_ENV, TRANSPORT_ERRORS, TRANSPORT_FACTS } from '../../src/transport-data.ts'
import { readServerSource } from './server-source.js'

const root = join(dirname(fileURLToPath(import.meta.url)), '..', '..')

// CI installs dependencies only under console/, while this suite renders the
// root site modules. Link console/node_modules at the repository root when a
// root install is not present so React resolves for the root site imports.
const rootNodeModules = join(root, 'node_modules')
let linkedNodeModules = false
try {
  await access(rootNodeModules)
} catch {
  await symlink(join(root, 'console', 'node_modules'), rootNodeModules, process.platform === 'win32' ? 'junction' : 'dir')
  linkedNodeModules = true
  process.once('exit', () => {
    try {
      unlinkSync(rootNodeModules)
    } catch {
      // The link is already gone; nothing to clean up.
    }
  })
}

const LANGS = ['en', 'pl', 'de', 'es', 'fr', 'uk'] as const
const POLISH_ONLY = /[\u0105\u0107\u0119\u0142\u0144\u015b\u017a\u017c\u0104\u0106\u0118\u0141\u0143\u015a\u0179\u017b]/
const POLISH_RAW = /[\u0105\u0107\u0119\u0142\u0144\u00f3\u015b\u017a\u017c\u0104\u0106\u0118\u0141\u0143\u00d3\u015a\u0179\u017b]/

const EYEBROWS: Record<string, string> = {
  en: 'Start in 2 minutes',
  pl: 'Zacznij w 2 minuty',
  de: 'Start in 2 Minuten',
  es: 'Empieza en 2 minutos',
  fr: 'Démarrer en 2 minutes',
  uk: 'Почніть за 2 хвилини',
}
const COPIED: Record<string, string> = {
  en: 'Copied',
  pl: 'Skopiowano',
  de: 'Kopiert',
  es: 'Copiado',
  fr: 'Copié',
  uk: 'Скопійовано',
}
const HERMES_NOTES: Record<string, string> = {
  en: 'Uses mcp_servers in ~/.hermes/config.yaml with the default Streamable HTTP transport. Put AENV_TOKEN in ~/.hermes/.env; Hermes expands ${AENV_TOKEN} and ${env:AENV_TOKEN}. The CLI asks about auth; --auth header stores the token as MCP_<NAME>_API_KEY.',
  pl: 'Używa mcp_servers w ~/.hermes/config.yaml z domyślnym transportem Streamable HTTP. Umieść AENV_TOKEN w ~/.hermes/.env; Hermes rozwija ${AENV_TOKEN} i ${env:AENV_TOKEN}. CLI pyta o uwierzytelnianie; --auth header zapisuje token jako MCP_<NAME>_API_KEY.',
  de: 'Nutzt mcp_servers in ~/.hermes/config.yaml mit dem Standardtransport Streamable HTTP. Legen Sie AENV_TOKEN in ~/.hermes/.env ab; Hermes expandiert ${AENV_TOKEN} und ${env:AENV_TOKEN}. Die CLI fragt nach der Anmeldung; --auth header speichert das Token als MCP_<NAME>_API_KEY.',
  es: 'Usa mcp_servers en ~/.hermes/config.yaml con el transporte Streamable HTTP predeterminado. Pon AENV_TOKEN en ~/.hermes/.env; Hermes expande ${AENV_TOKEN} y ${env:AENV_TOKEN}. La CLI pregunta por la autenticación; --auth header guarda el token como MCP_<NAME>_API_KEY.',
  fr: 'Utilise mcp_servers dans ~/.hermes/config.yaml avec le transport Streamable HTTP par défaut. Placez AENV_TOKEN dans ~/.hermes/.env ; Hermes développe ${AENV_TOKEN} et ${env:AENV_TOKEN}. La CLI demande l’authentification ; --auth header enregistre le jeton comme MCP_<NAME>_API_KEY.',
  uk: 'Використовує mcp_servers у ~/.hermes/config.yaml із типовим транспортом Streamable HTTP. Покладіть AENV_TOKEN у ~/.hermes/.env; Hermes розгортає ${AENV_TOKEN} і ${env:AENV_TOKEN}. CLI запитує автентифікацію; --auth header зберігає токен як MCP_<NAME>_API_KEY.',
}
const HERMES_OPTIONS: Record<string, [string, string]> = {
  en: ['Config · ~/.hermes/config.yaml', 'CLI · hermes mcp add'],
  pl: ['Konfiguracja · ~/.hermes/config.yaml', 'CLI · hermes mcp add'],
  de: ['Konfiguration · ~/.hermes/config.yaml', 'CLI · hermes mcp add'],
  es: ['Configuración · ~/.hermes/config.yaml', 'CLI · hermes mcp add'],
  fr: ['Configuration · ~/.hermes/config.yaml', 'CLI · hermes mcp add'],
  uk: ['Конфігурація · ~/.hermes/config.yaml', 'CLI · hermes mcp add'],
}
const KIRO_NOTES: Record<string, string> = {
  en: 'Uses mcpServers in ~/.kiro/settings/mcp.json (user) or .kiro/settings/mcp.json (workspace; workspace wins). Kiro handles browser OAuth by itself; keep AENV_TOKEN in the environment, approve it in the Kiro Mcp Approved Env Vars setting, and never put the token in the file.',
  pl: 'Używa mcpServers w ~/.kiro/settings/mcp.json (user) albo .kiro/settings/mcp.json (workspace; workspace wygrywa). Kiro sam obsługuje OAuth w przeglądarce; trzymaj AENV_TOKEN w środowisku, zatwierdź go w Mcp Approved Env Vars w Kiro i nigdy nie wpisuj tokenu do pliku.',
  de: 'Nutzt mcpServers in ~/.kiro/settings/mcp.json (Benutzer) oder .kiro/settings/mcp.json (Workspace; Workspace gewinnt). Kiro übernimmt die Browser-OAuth selbst; halten Sie AENV_TOKEN in der Umgebung, genehmigen Sie es in Kiros Mcp Approved Env Vars und schreiben Sie das Token nie in die Datei.',
  es: 'Usa mcpServers en ~/.kiro/settings/mcp.json (usuario) o .kiro/settings/mcp.json (workspace; gana el workspace). Kiro gestiona solo OAuth en el navegador; manten AENV_TOKEN en el entorno, apruébalo en Mcp Approved Env Vars de Kiro y nunca pongas el token en el archivo.',
  fr: 'Utilise mcpServers dans ~/.kiro/settings/mcp.json (utilisateur) ou .kiro/settings/mcp.json (espace de travail ; l’espace de travail gagne). Kiro gère seul OAuth dans le navigateur ; gardez AENV_TOKEN dans l’environnement, approuvez-le dans Mcp Approved Env Vars de Kiro et ne mettez jamais le jeton dans le fichier.',
  uk: 'Використовує mcpServers у ~/.kiro/settings/mcp.json (користувач) або .kiro/settings/mcp.json (робочий простір; простір має пріоритет). Kiro сам керує OAuth у браузері; тримайте AENV_TOKEN у середовищі, підтвердьте його в Mcp Approved Env Vars у Kiro й ніколи не записуйте токен у файл.',
}
const KIRO_OPTIONS: Record<string, [string, string]> = {
  en: ['Config · ~/.kiro/settings/mcp.json', 'CLI · kiro-cli mcp add'],
  pl: ['Konfiguracja · ~/.kiro/settings/mcp.json', 'CLI · kiro-cli mcp add'],
  de: ['Konfiguration · ~/.kiro/settings/mcp.json', 'CLI · kiro-cli mcp add'],
  es: ['Configuración · ~/.kiro/settings/mcp.json', 'CLI · kiro-cli mcp add'],
  fr: ['Configuration · ~/.kiro/settings/mcp.json', 'CLI · kiro-cli mcp add'],
  uk: ['Конфігурація · ~/.kiro/settings/mcp.json', 'CLI · kiro-cli mcp add'],
}
const ZERO_CONFIG_TITLES: Record<string, string> = {
  en: 'Zero configuration: the agent connects itself',
  pl: 'Zero konfiguracji: agent łączy się sam',
  de: 'Ohne Konfiguration: Der Agent verbindet sich selbst',
  es: 'Sin configuración: el agente se conecta solo',
  fr: 'Zéro configuration : l’agent se connecte seul',
  uk: 'Без налаштування: агент підключається сам',
}
const ZERO_CONFIG_EXPECTED: Array<[string, string, string, string[]]> = [
  [
    'installer',
    'agent-env-mcp-server/',
    'console/docs/hosts/README.md',
    [
      'node dist/index.js setup --print --json',
      'node dist/index.js setup --host cursor --apply --json',
      'node dist/index.js doctor --host cursor',
    ],
  ],
  [
    'console',
    'console/bin/entrypoint.mjs · Docker',
    'console/docs/hosts/README.md',
    [
      'node console/bin/entrypoint.mjs setup --print --json',
      'docker run --rm -v "$PWD:/work" -w /work mcp-aio-console:ci setup --host cursor --apply --json',
    ],
  ],
  [
    'hermes',
    'hermes mcp add',
    'console/docs/hosts/hermes.md',
    [
      'hermes mcp add mcp-aio --url https://your-server.example/mcp?profile=gateway',
      'hermes mcp test mcp-aio',
    ],
  ],
  [
    'setup-json',
    '.well-known/mcp-setup.json',
    'console/docs/self-setup.md',
    ['curl -s https://your-server.example/.well-known/mcp-setup.json'],
  ],
]
const OAUTH_TITLES: Record<string, string> = {
  en: 'OAuth 2.1 login: DCR and CIMD',
  pl: 'Logowanie OAuth 2.1: DCR i CIMD',
  de: 'OAuth-2.1-Anmeldung: DCR und CIMD',
  es: 'Inicio de sesión OAuth 2.1: DCR y CIMD',
  fr: 'Connexion OAuth 2.1 : DCR et CIMD',
  uk: 'Вхід OAuth 2.1: DCR і CIMD',
}
const APPROVAL_TITLES: Record<string, string> = {
  en: 'Readable refusals and out-of-band approval',
  pl: 'Czytelne odmowy i zatwierdzanie poza pasmem',
  de: 'Lesbare Ablehnungen und Freigabe außerhalb des Bandes',
  es: 'Denegaciones legibles y aprobación fuera de banda',
  fr: 'Refus lisibles et approbation hors bande',
  uk: 'Зрозумілі відмови й затвердження поза смугою',
}
const TRANSPORT_TITLES: Record<string, string> = {
  en: 'Connection hardening and token binding',
  pl: 'Twardnienie połączenia i wiązanie tokenów',
  de: 'Verbindungshärtung und Token-Bindung',
  es: 'Endurecimiento de la conexión y vinculación de tokens',
  fr: 'Durcissement de la connexion et liaison des jetons',
  uk: 'Зміцнення з’єднання та прив’язка токенів',
}
const DPOP_ENV_EXPECTED: Array<[string, string]> = [
  ['AGENT_ENV_OAUTH_DPOP_ENABLED', '0'],
  ['AGENT_ENV_OAUTH_DPOP_REQUIRED', '0'],
  ['AGENT_ENV_OAUTH_DPOP_PROOF_MAX_AGE_SECONDS', '300'],
  ['AGENT_ENV_OAUTH_DPOP_CLOCK_SKEW_SECONDS', '30'],
  ['AGENT_ENV_OAUTH_DPOP_JTI_TTL_SECONDS', '300'],
  ['AGENT_ENV_OAUTH_DPOP_MAX_JWK_BYTES', '4096'],
]
const TRANSPORT_ERROR_EXPECTED: Array<[string, string, string]> = [
  ['hostRequired', '421', 'HOST_REQUIRED'],
  ['hostNotAllowed', '421', 'HOST_NOT_ALLOWED'],
  ['unsupportedMediaType', '415', 'UNSUPPORTED_MEDIA_TYPE'],
  ['invalidDpopProof', '400 / 401', 'invalid_dpop_proof'],
  ['invalidToken', '401', 'invalid_token'],
]
const APPROVAL_DENIAL_KEYS = [
  'authTokenMissing',
  'authTokenInvalid',
  'authScopeRequired',
  'scopeElevation',
  'readOnly',
  'consentRequired',
  'consentExpired',
  'consentRevoked',
  'paramsMismatch',
  'secondEye',
  'consentRejected',
  'alreadyUsed',
  'approvalPending',
  'approvalNotFound',
  'policyDenied',
  'policyApprovalRequired',
]
const CIMD_ENV_EXPECTED: Array<[string, string]> = [
  ['AGENT_ENV_OAUTH_CIMD_ENABLED', '1'],
  ['AGENT_ENV_OAUTH_CIMD_ALLOW_HTTP', '0'],
  ['AGENT_ENV_OAUTH_CIMD_ALLOW_PRIVATE', '0'],
  ['AGENT_ENV_OAUTH_CIMD_TIMEOUT_MS', '3000'],
  ['AGENT_ENV_OAUTH_CIMD_MAX_BYTES', '5120'],
  ['AGENT_ENV_OAUTH_CIMD_CACHE_TTL_MS', '300000'],
  ['AGENT_ENV_OAUTH_CIMD_CACHE_MAX_ENTRIES', '100'],
]

async function main(): Promise<void> {
  assert.equal(START_ENDPOINT, 'https://your-server.example/mcp?profile=gateway')
  assert.deepEqual(
    START_HOSTS.map((host) => host.id),
    ['claude-code', 'cursor-vscode', 'codex', 'hermes-agent', 'kiro'],
  )
  const blocks = START_HOSTS.flatMap((host) => host.blocks.map((block) => ({ host, block })))
  assert.equal(blocks.length, 8, 'five host cards and eight config blocks')
  assert.deepEqual(blocks.map(({ block }) => block.file), ['.mcp.json', '.cursor/mcp.json', '.mcp.json', '~/.codex/config.toml', '~/.hermes/config.yaml', 'hermes mcp add', '~/.kiro/settings/mcp.json', 'kiro-cli mcp add'])

  // Every block matches a fenced block in the documented host file.
  const docs: Record<string, string> = {
    'claude-code.md': await readFile(join(root, 'console', 'docs', 'hosts', 'claude-code.md'), 'utf8'),
    'cursor.md': await readFile(join(root, 'console', 'docs', 'hosts', 'cursor.md'), 'utf8'),
    'vscode.md': await readFile(join(root, 'console', 'docs', 'hosts', 'vscode.md'), 'utf8'),
    'codex.md': await readFile(join(root, 'console', 'docs', 'hosts', 'codex.md'), 'utf8'),
    'hermes.md': await readFile(join(root, 'console', 'docs', 'hosts', 'hermes.md'), 'utf8'),
    'kiro.md': await readFile(join(root, 'console', 'docs', 'hosts', 'kiro.md'), 'utf8'),
  }
  for (const { host, block } of blocks) {
    const doc = block.doc ? docs[block.doc] : undefined
    assert.ok(doc, `${host.id} ${block.id} has a host doc`)
    assert.ok(doc.includes('```') && doc.includes(block.code), `${host.id} ${block.id} matches console/docs/hosts/${block.doc}`)
    assert.ok(block.code.includes(START_ENDPOINT), `${block.id} uses the documented endpoint`)
    if (block.id !== 'hermes-cli' && block.id !== 'kiro-cli') assert.match(block.code, /AENV_TOKEN/, `${block.id} uses the environment variable placeholder`)
    assert.ok(!/aenv_[A-Za-z0-9]{8,}/.test(block.code), `${block.id} has no token value`)
    assert.ok(!/Bearer\s+(?!\$\{)/.test(block.code), `${block.id} has no literal bearer token`)
    assert.ok(!/sk-[A-Za-z0-9]{8,}|ghp_[A-Za-z0-9]{8,}/.test(block.code), `${block.id} has no secret`)
  }
  assert.ok(blocks[0]!.block.code.includes('"type": "http"'), 'Claude Code declares http')
  assert.ok(blocks[1]!.block.code.includes('${env:AENV_TOKEN}'), 'Cursor uses its env interpolation')
  assert.ok(!blocks[1]!.block.code.includes('"type"'), 'Cursor has no type field')
  assert.ok(blocks[2]!.block.code.includes('"type": "http"'), 'VS Code declares http')
  assert.ok(blocks[3]!.block.code.includes('bearer_token_env_var = "AENV_TOKEN"'), 'Codex reads the env variable')

  // R134: Hermes Agent uses mcp_servers in ~/.hermes/config.yaml and the CLI.
  assert.equal(blocks[4]!.host.id, 'hermes-agent')
  assert.equal(blocks[4]!.block.id, 'hermes-config')
  assert.equal(blocks[4]!.block.code, [
    'mcp_servers:',
    '  mcp-aio:',
    '    url: "https://your-server.example/mcp?profile=gateway"',
    '    headers:',
    '      Authorization: "Bearer ${AENV_TOKEN}"',
  ].join('\n'), 'Hermes YAML matches the remote HTTP example')
  assert.equal(blocks[5]!.host.id, 'hermes-agent')
  assert.equal(blocks[5]!.block.id, 'hermes-cli')
  assert.equal(blocks[5]!.block.code, [
    'hermes mcp add mcp-aio --url https://your-server.example/mcp?profile=gateway',
    'hermes mcp test mcp-aio',
    'hermes mcp list',
    'hermes mcp configure mcp-aio',
  ].join('\n'), 'Hermes CLI add/test/list/configure steps')
  const hermesHost = HOSTS.find((host) => host.id === 'hermes-agent')
  assert.ok(hermesHost, 'connect host list includes Hermes Agent')
  assert.equal(hermesHost!.label, 'Hermes Agent')
  assert.equal(hermesHost!.doc, 'hermes.md')
  assert.deepEqual(hermesHost!.options.map((option) => option.id), ['config', 'cli'])
  assert.equal(hermesHost!.options[0]!.code, blocks[4]!.block.code, 'connect YAML equals the start block')
  assert.equal(hermesHost!.options[1]!.code, blocks[5]!.block.code, 'connect CLI equals the start block')
  assert.ok(hermesHost!.options[0]!.code.includes('Authorization: "Bearer ${AENV_TOKEN}"'), 'Hermes YAML uses the env placeholder')
  assert.ok(!hermesHost!.options[0]!.code.includes('aenv_'), 'Hermes YAML has no raw token')
  assert.equal(blocks[4]!.block.code.includes('https://your-server.example/mcp?profile=gateway'), true, 'Hermes URL is exact')

  // R178: Kiro uses mcpServers JSON in ~/.kiro/settings/mcp.json and the CLI.
  assert.equal(blocks[6]!.host.id, 'kiro')
  assert.equal(blocks[6]!.block.id, 'kiro-config')
  assert.equal(blocks[6]!.block.code, [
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
  ].join('\n'), 'Kiro JSON matches the remote HTTP example')
  assert.ok(!("type" in JSON.parse(blocks[6]!.block.code).mcpServers['mcp-aio']), 'Kiro remote entry has no type field')
  assert.equal(blocks[7]!.host.id, 'kiro')
  assert.equal(blocks[7]!.block.id, 'kiro-cli')
  assert.equal(blocks[7]!.block.code, 'kiro-cli mcp add --name mcp-aio --url https://your-server.example/mcp?profile=gateway --scope global', 'Kiro CLI add step')
  const kiroHost = HOSTS.find((host) => host.id === 'kiro')
  assert.ok(kiroHost, 'connect host list includes Kiro')
  assert.equal(kiroHost!.label, 'Kiro')
  assert.equal(kiroHost!.doc, 'kiro.md')
  assert.deepEqual(kiroHost!.options.map((option) => option.id), ['config', 'cli'])
  assert.equal(kiroHost!.options[0]!.code, blocks[6]!.block.code, 'connect JSON equals the start block')
  assert.equal(kiroHost!.options[1]!.code, blocks[7]!.block.code, 'connect CLI equals the start block')
  assert.ok(kiroHost!.options[0]!.code.includes('"Authorization": "Bearer ${AENV_TOKEN}"'), 'Kiro JSON uses the env placeholder')
  assert.ok(!kiroHost!.options[0]!.code.includes('aenv_'), 'Kiro JSON has no raw token')
  const kiroDoc = docs['kiro.md']!
  for (const marker of [
    'https://kiro.dev/docs/mcp/configuration/',
    'https://kiro.dev/docs/configuration/',
    'https://kiro.dev/docs/cli/mcp',
    '~/.kiro/settings/mcp.json',
    '.kiro/settings/mcp.json',
    'mcpServers',
    'AENV_TOKEN',
    'Mcp Approved Env Vars',
    'kiro-cli mcp add --name mcp-aio --url https://your-server.example/mcp?profile=gateway --scope global',
    'kiro-cli mcp list',
    'kiro-cli mcp remove --name mcp-aio',
    '--oauth-mode client-credentials',
    'oauth-clients.json',
    'hot-reload',
    'disabledTools',
    'autoApprove',
    'the workspace entry wins on the same',
  ]) {
    assert.ok(kiroDoc.includes(marker), `kiro.md mentions ${marker}`)
  }
  const hermesDoc = docs['hermes.md']!
  for (const marker of [
    'https://hermes-agent.nousresearch.com/docs/user-guide/features/mcp',
    'https://hermes-agent.nousresearch.com/docs/reference/mcp-config-reference',
    'https://hermes-agent.nousresearch.com/docs/reference/cli-commands',
    'https://hermes-agent.nousresearch.com/docs/user-guide/configuration',
    'AENV_TOKEN',
    '~/.hermes/.env',
    '${env:AENV_TOKEN}',
    'transport: sse',
    '--auth header',
    '--auth oauth',
    'hermes mcp login',
    'hermes mcp remove mcp-aio',
    'tools.include',
    'tools.exclude',
    'enabled',
    'timeout',
    'connect_timeout',
  ]) {
    assert.ok(hermesDoc.includes(marker), `hermes.md mentions ${marker}`)
  }

  // R141: zero-config commands come from the current docs; no npx, no unshipped endpoint, no R140.
  assert.deepEqual(
    ZERO_CONFIG_BLOCKS.map((block) => [block.id, block.file, block.doc, block.code.split('\n')]),
    ZERO_CONFIG_EXPECTED,
    'zero-config blocks match the documented checkout and CLI paths',
  )
  const zeroDocs: Record<string, string> = {
    'console/docs/hosts/README.md': await readFile(join(root, 'console', 'docs', 'hosts', 'README.md'), 'utf8'),
    'console/docs/hosts/hermes.md': hermesDoc,
    'console/docs/self-setup.md': await readFile(join(root, 'console', 'docs', 'self-setup.md'), 'utf8'),
  }
  for (const block of ZERO_CONFIG_BLOCKS) {
    const doc = zeroDocs[block.doc]!
    assert.ok(doc, `R141 ${block.id} has a source doc`)
    for (const line of block.code.split('\n')) {
      assert.ok(doc.includes(line), `R141 ${block.id} command comes from ${block.doc}: ${line}`)
      assert.ok(!/\bnpx\b/.test(line), `R141 ${block.id} does not promise npx before the npm release`)
    }
    assert.ok(!/aenv_[A-Za-z0-9]{8,}/.test(block.code), `R141 ${block.id} has no token value`)
  }
  const selfSetupDoc = zeroDocs['console/docs/self-setup.md']!
  for (const marker of [
    'instructions',
    'server/discover',
    '/server-card',
    '/.well-known/ai-catalog.json',
    'recommendedProfile',
    'next_step',
    '/.well-known/oauth-protected-resource',
    'PROFILE_UNKNOWN',
    'TOOL_NOT_IN_PROFILE',
  ]) {
    assert.ok(selfSetupDoc.includes(marker), `self-setup.md documents ${marker}`)
  }
  // R426 (T154): the "Connected but no tools" checklist covers all five
  // causes, points truncating hosts to the gateway profile, says what doctor
  // covers and cannot see, and keeps the three dated sources. Offline text
  // check only; no host row, tool or setup default change.
  const assertConnectedNoToolsChecklist = (text: string, label: string): void => {
    assert.ok(text.includes('Connected but no tools'), `${label} must keep the Connected but no tools checklist (R426)`)
    for (const marker of [
      'WWW-Authenticate',
      '401',
      '/.well-known/oauth-protected-resource',
      'notifications/initialized',
      '202',
      'list_changed',
      'cached list',
      'schema',
      '100',
      'connect with the `gateway` profile',
      '?profile=gateway',
      'tool_search',
      'tool_describe',
      'tool_dispatch',
      'doctor',
      'host-side caching',
      'read 2026-12-21',
      'https://connectorvet.ai/guides/mcp-server-connected-no-tools',
      'https://datamcp.app/blog/mcp-server-tools-not-showing',
      'https://github.com/Significant-Gravitas/AutoGPT/pull/18419',
      '2026-12-19',
      '2026-12-20',
    ]) {
      assert.ok(text.includes(marker), `${label} checklist must include ${marker} (R426)`)
    }
  }
  assertConnectedNoToolsChecklist(selfSetupDoc, 'self-setup.md')
  assert.throws(
    () => assertConnectedNoToolsChecklist(selfSetupDoc.replace('## Connected but no tools', '## Other'), 'removed checklist'),
    /Connected but no tools/,
    'R426: the doc check must fail if the checklist heading disappears',
  )
  assert.throws(
    () => assertConnectedNoToolsChecklist(
      selfSetupDoc.replace('connect with the `gateway` profile', 'connect with the full profile'),
      'removed gateway pointer',
    ),
    /gateway/,
    'R426: the doc check must fail if the gateway profile pointer disappears',
  )
  // R154: the public setup recipe (R144) is now promised and shown as a fourth block.
  const recipeBlock = ZERO_CONFIG_BLOCKS.find((block) => block.id === 'setup-json')
  assert.ok(recipeBlock, 'R154 zero-config has a copyable setup recipe block')
  assert.equal(recipeBlock!.code, 'curl -s https://your-server.example/.well-known/mcp-setup.json')
  assert.ok(!/Authorization|aenv_|token=/i.test(recipeBlock!.code), 'R154 recipe fetch needs no token')
  // R156: the canonical recipe lives in the standalone package; the console
  // mirror re-exports it.
  const recipeSource = await readFile(
    join(root, 'agent-env-mcp-server', 'src', 'lib', 'setup-recipe.ts'),
    'utf8',
  )
  for (const marker of [
    'no timestamps, no secrets',
    'tool list and no host names',
    'version: 1',
    'scope: \'mcp:call\'',
    'adminByDefault: false',
    'resources:',
    'next:',
    'OAuth 2.1',
  ]) {
    assert.ok(recipeSource.includes(marker), `R154 setup-recipe.ts contains ${marker}`)
  }

  // OAuth 2.1 / CIMD facts come from the repository docs and server source.
  const oauthDocs = {
    runbook: await readFile(join(root, 'console', 'docs', 'operator-runbook.md'), 'utf8'),
    hosts: await readFile(join(root, 'console', 'docs', 'hosts', 'README.md'), 'utf8'),
    console: await readFile(join(root, 'console', 'README.md'), 'utf8'),
    changelog: await readFile(join(root, 'console', 'CHANGELOG.md'), 'utf8'),
    cimd: await readFile(join(root, 'console', 'src', 'server', 'oauth-cimd.ts'), 'utf8'),
    oauth: await readFile(join(root, 'console', 'src', 'server', 'oauth.ts'), 'utf8'),
    config: await readFile(join(root, 'console', 'agent-env-mcp-server', 'src', 'config.ts'), 'utf8'),
  }
  assert.equal(OAUTH_FACTS.dcrEndpoint, 'POST /oauth/register')
  assert.equal(OAUTH_FACTS.discoveryPath, '/.well-known/oauth-authorization-server')
  assert.equal(OAUTH_FACTS.discoveryFlag, 'client_id_metadata_document_supported')
  assert.equal(OAUTH_FACTS.discoveryValue, true)
  assert.equal(OAUTH_FACTS.minRedirectUris, 1)
  assert.equal(OAUTH_FACTS.maxRedirectUris, 10)
  assert.equal(OAUTH_FACTS.maxBytes, 5120)
  assert.equal(OAUTH_FACTS.timeoutMs, 3000)
  assert.equal(OAUTH_FACTS.cacheTtlMs, 300000)
  assert.equal(OAUTH_FACTS.cacheMaxEntries, 100)
  assert.equal(OAUTH_DCR_ENV.name, 'AGENT_ENV_OAUTH_MAX_CLIENTS')
  assert.equal(OAUTH_DCR_ENV.default, '50')
  assert.deepEqual(OAUTH_CIMD_ENV.map((row) => [row.name, row.default]), CIMD_ENV_EXPECTED)
  assert.equal(OAUTH_ENV.length, 8, 'DCR cap plus seven CIMD variables')
  assert.deepEqual(OAUTH_ENV.map((row) => row.id), [
    'dcrMaxClients',
    'cimdEnabled',
    'allowHttp',
    'allowPrivate',
    'timeout',
    'maxBytes',
    'cacheTtl',
    'cacheEntries',
  ])
  for (const [name, value] of CIMD_ENV_EXPECTED) {
    assert.ok(oauthDocs.runbook.includes(`| \`${name}\` | \`${value}\` |`), `runbook CIMD table has ${name}=${value}`)
    const consoleRow = oauthDocs.console.split('\n').find((line) => line.startsWith(`| \`${name}\` |`))
    assert.ok(consoleRow?.endsWith(`| \`${value}\` |`), `console README table has ${name}=${value}`)
    assert.ok(oauthDocs.cimd.includes(name), `oauth-cimd.ts reads ${name}`)
  }
  assert.ok(oauthDocs.runbook.includes('`AGENT_ENV_OAUTH_MAX_CLIENTS` (domyślnie 50)'), 'runbook documents the DCR cap')
  assert.ok(oauthDocs.config.includes("intEnv('AGENT_ENV_OAUTH_MAX_CLIENTS', 50)"), 'config.ts defines the DCR cap default 50')
  for (const [name, value] of [
    ['AGENT_ENV_OAUTH_MAX_CLIENTS', '50'],
    ...CIMD_ENV_EXPECTED,
  ] as Array<[string, string]>) {
    assert.ok(
      oauthDocs.hosts.includes(`| \`${name}\` | \`${value}\` |`),
      `hosts README table has ${name}=${value}`,
    )
  }
  for (const marker of [
    'POST /oauth/register',
    'client_id_metadata_document_supported',
    '3xx',
    '5120',
    '3000',
    '300000',
    '100',
    'localhost',
    '*.local',
    '169.254.169.254',
    'fd00:ec2::254',
    'invalid_client',
    'invalid_request',
    'client_secret',
    'authorization_code',
    'LRU',
  ]) {
    assert.ok(oauthDocs.runbook.includes(marker), `runbook documents ${marker}`)
  }
  assert.ok(oauthDocs.runbook.includes('client_id_metadata_document_supported: true'))
  assert.ok(oauthDocs.runbook.includes('5 minut') && oauthDocs.runbook.includes('100 wpisów'))
  assert.ok(oauthDocs.runbook.includes('#start') && oauthDocs.runbook.includes('R113'), 'runbook points to the #start card')
  for (const marker of [
    'client_id_metadata_document_supported: true',
    'AGENT_ENV_OAUTH_CIMD_ENABLED=0',
    'POST /oauth/register',
    'HTTPS only',
    'no redirects',
    'private/metadata',
    'default 50',
  ]) {
    assert.ok(oauthDocs.hosts.includes(marker), `hosts README documents ${marker}`)
  }
  for (const marker of [
    'client_id_metadata_document_supported: cimdEnabled()',
    'isPrivateCimdAddress',
    'redirect refused',
    'non-JSON content type',
    'document too large',
    'timeout',
    'client_secret',
    'metadata client_id does not match',
  ]) {
    assert.ok(oauthDocs.oauth.includes(marker) || oauthDocs.cimd.includes(marker), `server source contains ${marker}`)
  }
  for (const marker of ['5 * 60_000', '5 * 1024', '3_000', 'length > 10', 'authorization_code']) {
    assert.ok(oauthDocs.cimd.includes(marker), `oauth-cimd.ts contains ${marker}`)
  }
  const r113 = oauthDocs.changelog.split('### OAuth 2.1 login card on the product page: DCR and CIMD (R113)')[1]
  assert.ok(r113, 'R113 changelog section exists')
  for (const marker of ['site-start-data.test.ts', 'client_id_metadata_document_supported: true', 'AGENT_ENV_OAUTH_CIMD_ENABLED=0', '5120', '3000', '300000']) {
    assert.ok(r113!.includes(marker), `R113 changelog mentions ${marker}`)
  }

  // R114 authorization denials and out-of-band approvals come from the docs and server source.
  const r114 = {
    runbook: await readFile(join(root, 'console', 'docs', 'operator-runbook.md'), 'utf8'),
    readme: await readFile(join(root, 'console', 'README.md'), 'utf8'),
    changelog: await readFile(join(root, 'console', 'CHANGELOG.md'), 'utf8'),
    denial: await readFile(join(root, 'console', 'agent-env-mcp-server', 'src', 'lib', 'authorization-denial.ts'), 'utf8'),
    oob: await readFile(join(root, 'console', 'agent-env-mcp-server', 'src', 'irreversible', 'oob-approvals.ts'), 'utf8'),
    config: await readFile(join(root, 'console', 'agent-env-mcp-server', 'src', 'config.ts'), 'utf8'),
    server: readServerSource(join(root, 'console', 'server.ts')),
  }
  const expectedDenials: Array<[string, string, boolean, boolean, boolean]> = [
    ['AUTH_TOKEN_MISSING', 'missing_token', false, false, true],
    ['AUTH_TOKEN_INVALID', 'invalid_token', false, false, true],
    ['AUTH_SCOPE_REQUIRED', 'missing_scope', false, false, true],
    ['MCP_SCOPE_ELEVATION_REQUIRED', 'missing_scope', true, false, true],
    ['READ_ONLY_MODE', 'read_only_access', false, false, false],
    ['CONSENT_REQUIRED', 'no_consent', true, true, true],
    ['CONSENT_EXPIRED', 'expired', true, true, true],
    ['CONSENT_REVOKED', 'revoked', false, false, false],
    ['CONSENT_PARAMS_MISMATCH', 'params_mismatch', true, true, true],
    ['CONSENT_SECOND_EYE_REQUIRED', 'second_eye_required', true, true, true],
    ['CONSENT_REJECTED', 'consent_rejected', true, false, false],
    ['CONSENT_ALREADY_USED', 'approval_used', true, false, false],
    ['APPROVAL_PENDING', 'approval_pending', true, true, true],
    ['APPROVAL_NOT_FOUND', 'approval_not_found', true, false, false],
    ['POLICY_DENIED', 'policy_denied', false, false, false],
    ['POLICY_APPROVAL_REQUIRED', 'policy_approval_required', true, true, true],
  ]
  assert.deepEqual(
    AUTHORIZATION_DENIALS.map((row) => [row.code, row.reason, row.requestable, row.approvable, row.retryable]),
    expectedDenials,
    'denial rows match the runbook table',
  )
  assert.deepEqual(AUTHORIZATION_DENIALS.map((row) => row.id), APPROVAL_DENIAL_KEYS)
  for (const row of AUTHORIZATION_DENIALS) {
    assert.ok(r114.denial.includes(`'${row.code}'`), `authorization-denial.ts declares ${row.code}`)
    const tableRow = '`' + row.code + '` | `' + row.reason + '` | `' + String(row.requestable) + '` / `' + String(row.approvable) + '` / `' + String(row.retryable) + '`'
    assert.ok(r114.runbook.includes(tableRow), `runbook table has ${row.code} with ${row.reason}`)
  }
  assert.equal(APPROVAL_FACTS.envelopeVersion, 1)
  assert.equal(APPROVAL_FACTS.defaultEnabled, '0')
  assert.equal(APPROVAL_FACTS.defaultTtlMs, 900000)
  assert.equal(APPROVAL_FACTS.minTtlMs, 1000)
  assert.equal(APPROVAL_FACTS.maxTtlMs, 86400000)
  assert.equal(APPROVAL_FACTS.denialMetaKey, 'io.github.LukaszZAtos/agent-env/authorizationDenial')
  assert.equal(APPROVAL_FACTS.approvalIdMetaKey, 'io.github.LukaszZAtos/agent-env/approvalId')
  assert.equal(APPROVAL_FACTS.approvalIdHeader, 'X-MCP-Approval-Id')
  assert.equal(APPROVAL_FACTS.approvalsFile, '$AGENT_ENV_HOME/consents/approvals.jsonl')
  assert.equal(APPROVAL_FACTS.restStatus, 428)
  assert.deepEqual(APPROVAL_ENV.map((row) => [row.name, row.default]), [
    ['AGENT_ENV_APPROVALS_OUT_OF_BAND_ENABLED', '0'],
    ['AGENT_ENV_APPROVALS_OUT_OF_BAND_TTL_MS', '900000'],
  ])
  assert.deepEqual(APPROVAL_ENV.map((row) => row.id), ['enabled', 'ttl'])
  for (const row of APPROVAL_ENV) {
    const consoleRow = r114.readme.split('\n').find((line) => line.startsWith(`| \`${row.name}\` |`))
    assert.ok(consoleRow?.endsWith(`| \`${row.default}\` |`), `console README env table has ${row.name}=${row.default}`)
  }
  assert.ok(r114.config.includes("boolEnv('AGENT_ENV_APPROVALS_OUT_OF_BAND_ENABLED', false)"), 'config.ts defaults OOB to off')
  assert.ok(r114.config.includes("intEnv('AGENT_ENV_APPROVALS_OUT_OF_BAND_TTL_MS', 900_000)"), 'config.ts defaults the TTL to 900000')
  assert.ok(r114.oob.includes('OOB_DEFAULT_TTL_MS = 15 * 60_000'), 'oob-approvals.ts defines the 15 minute TTL')
  assert.ok(r114.oob.includes('OOB_MIN_TTL_MS = 1_000'), 'oob-approvals.ts defines the minimum TTL')
  assert.ok(r114.oob.includes('OOB_MAX_TTL_MS = 24 * 60 * 60_000'), 'oob-approvals.ts defines the maximum TTL')
  assert.ok(r114.oob.includes("OOB_APPROVALS_FILE = 'approvals.jsonl'"), 'oob-approvals.ts names the ledger file')
  assert.ok(r114.readme.includes('AGENT_ENV_APPROVALS_OUT_OF_BAND_ENABLED'), 'console README documents the OOB switch')
  for (const marker of [
    'AGENT_ENV_APPROVALS_OUT_OF_BAND_ENABLED=1',
    'AGENT_ENV_APPROVALS_OUT_OF_BAND_TTL_MS',
    '900000 ms',
    '1000–86400000',
    '--consent approve --id oob_... --by operator',
    '--consent reject --id oob_... --by operator --note',
    '--consent list --all',
    '/api/consents/oob',
    '/api/consents/oob/oob_.../decide',
    '{"decision":"approved"}',
    'X-MCP-Approval-Id',
    'io.github.LukaszZAtos/agent-env/approvalId',
    'io.github.LukaszZAtos/agent-env/authorizationDenial',
    '$AGENT_ENV_HOME/consents/approvals.jsonl',
    '428',
    'fourEyes',
    'revoked',
    'consents.jsonl',
    'traces:read',
    'admin',
    'APPROVAL_PENDING',
    'CONSENT_PARAMS_MISMATCH',
    'CONSENT_ALREADY_USED',
    'CONSENT_REJECTED',
    'CONSENT_EXPIRED',
    'APPROVAL_NOT_FOUND',
  ]) {
    assert.ok(r114.runbook.includes(marker), `runbook documents ${marker}`)
  }
  for (const marker of [
    'AUTHORIZATION_DENIAL_META_KEY',
    'APPROVAL_ID_META_KEY',
    'APPROVAL_ID_HEADER',
    'legacyCode',
    'paramsDigest',
    'requestable',
    'approvable',
    'retryable',
  ]) {
    assert.ok(r114.denial.includes(marker), `authorization-denial.ts has ${marker}`)
  }
  for (const marker of [
    'approvalsOutOfBandEnabled',
    'approvalsOutOfBandTtlMs',
    'verifyAndConsume',
    'approval_not_found',
    'params_mismatch',
    'approval_pending',
    'consent_rejected',
    'approval_used',
  ]) {
    assert.ok(r114.oob.includes(marker), `oob-approvals.ts has ${marker}`)
  }
  for (const marker of [
    "app.get('/api/consents/oob', requireScope('traces:read')",
    "app.post('/api/consents/oob/:id/decide', requireScope('admin')",
    "decision: z.enum(['approved', 'rejected'])",
  ]) {
    assert.ok(r114.server.includes(marker), `console server has ${marker}`)
  }
  const r114Entry = r114.changelog.split('### Structured authorization denials and out-of-band approvals (R114)')[1]
  assert.ok(r114Entry, 'R114 changelog section exists')
  for (const marker of ['AGENT_ENV_APPROVALS_OUT_OF_BAND_ENABLED', 'AGENT_ENV_APPROVALS_OUT_OF_BAND_TTL_MS', '900000', '1000–86400000', 'approvals.jsonl', 'GET /api/consents/oob', 'POST /api/consents/oob/:id/decide', 'CONSENT_PARAMS_MISMATCH', 'CONSENT_ALREADY_USED']) {
    assert.ok(r114Entry!.includes(marker), `R114 changelog mentions ${marker}`)
  }

  // R114 card lives once, in #security (Control.tsx), not in #start or #learning.
  const control = await readFile(join(root, 'src', 'sections', 'Control.tsx'), 'utf8')
  for (const marker of [
    'id="security"',
    'data-auth-denials',
    'data-auth-denial=',
    'data-denial-code',
    'data-denial-reason',
    'data-denial-flag',
    'data-denial-next',
    'data-approval-env',
    'AUTHORIZATION_DENIALS.map',
    'APPROVAL_ENV.map',
    'APPROVAL_FACTS',
    'approvals.nextSteps[row.id]',
    'tabIndex={0}',
    'role="region"',
    'overflow-x-auto',
    'overflow-auto',
    'whitespace-pre-wrap',
    'break-words',
    'data-transport-security',
    'TRANSPORT_ERRORS.map',
    'DPOP_ENV.map',
    'transport.errorNotes[row.id]',
    'transport.envNotes[row.id]',
    'TRANSPORT_FACTS.docs.dpopSource',
    'TRANSPORT_FACTS.docs.serverSource',
  ]) {
    assert.ok(control.includes(marker), `Control.tsx has ${marker}`)
  }
  const startSection = await readFile(join(root, 'src', 'sections', 'Start.tsx'), 'utf8')
  const learningSection = await readFile(join(root, 'src', 'sections', 'Learning.tsx'), 'utf8')
  assert.ok(!startSection.includes('data-auth-denials'), 'Start.tsx does not duplicate the R114 card')
  assert.ok(!startSection.includes('data-transport-security'), 'Start.tsx does not duplicate the R129 card')
  assert.ok(!learningSection.includes('data-auth-denials'), 'Learning.tsx does not duplicate the R114 card')
  assert.ok(!learningSection.includes('data-transport-security'), 'Learning.tsx does not duplicate the R129 card')
  const approvalsData = await readFile(join(root, 'src', 'approvals-data.ts'), 'utf8')
  for (const marker of ['AUTHORIZATION_DENIALS', 'APPROVAL_ENV', 'APPROVAL_FACTS', 'oob_...', 'apr_...', '--consent list --all', 'GET /api/consents/oob']) {
    assert.ok(approvalsData.includes(marker), `approvals-data.ts has ${marker}`)
  }

  // R129 transport hardening and DPoP facts come from the docs and server source.
  const r129 = {
    runbook: await readFile(join(root, 'console', 'docs', 'operator-runbook.md'), 'utf8'),
    hosts: await readFile(join(root, 'console', 'docs', 'hosts', 'README.md'), 'utf8'),
    readme: await readFile(join(root, 'console', 'README.md'), 'utf8'),
    changelog: await readFile(join(root, 'console', 'CHANGELOG.md'), 'utf8'),
    dpopSource: await readFile(join(root, 'console', 'src', 'server', 'oauth-dpop.ts'), 'utf8'),
    oauth: await readFile(join(root, 'console', 'src', 'server', 'oauth.ts'), 'utf8'),
    server: readServerSource(join(root, 'console', 'server.ts')),
    data: await readFile(join(root, 'src', 'transport-data.ts'), 'utf8'),
  }
  assert.equal(TRANSPORT_FACTS.allowedHostsEnv, 'AGENT_ENV_HTTP_ALLOWED_HOSTS')
  assert.equal(TRANSPORT_FACTS.hostStatus, 421)
  assert.equal(TRANSPORT_FACTS.mediaTypeStatus, 415)
  assert.equal(TRANSPORT_FACTS.dpopTokenErrorStatus, 400)
  assert.equal(TRANSPORT_FACTS.dpopResourceErrorStatus, 401)
  assert.deepEqual([...TRANSPORT_FACTS.dpopAlgorithms], ['ES256', 'RS256', 'PS256', 'EdDSA'])
  assert.equal(TRANSPORT_FACTS.dpopProofType, 'dpop+jwt')
  assert.equal(TRANSPORT_FACTS.dpopReplayCategory, 'dpopReplay')
  assert.equal(TRANSPORT_FACTS.dpopReplayCap, 2000)
  assert.equal(TRANSPORT_FACTS.dpopAuditEvent, 'oauth_dpop')
  assert.equal(TRANSPORT_FACTS.jktHashLength, 16)
  assert.deepEqual(DPOP_ENV.map((row) => [row.name, row.default]), DPOP_ENV_EXPECTED, 'DPoP env rows match the docs')
  assert.deepEqual(DPOP_ENV.map((row) => row.id), ['enabled', 'required', 'proofMaxAge', 'clockSkew', 'jtiTtl', 'maxJwkBytes'])
  assert.deepEqual(TRANSPORT_ERRORS.map((row) => [row.id, row.status, row.code]), TRANSPORT_ERROR_EXPECTED, 'transport error rows match the docs')
  for (const [name, value] of DPOP_ENV_EXPECTED) {
    assert.ok(r129.runbook.includes(`| \`${name}\` | \`${value}\` |`), `runbook DPoP table has ${name}=${value}`)
    assert.ok(r129.hosts.includes(`| \`${name}\` | \`${value}\` |`), `hosts README table has ${name}=${value}`)
    const readmeRow = r129.readme.split('\n').find((line) => line.startsWith(`| \`${name}\` |`))
    assert.ok(readmeRow?.endsWith(`| \`${value}\` |`), `console README table has ${name}=${value}`)
    assert.ok(r129.dpopSource.includes(name), `oauth-dpop.ts reads ${name}`)
  }
  assert.ok(r129.runbook.includes('`AGENT_ENV_HTTP_ALLOWED_HOSTS`') && r129.server.includes('AGENT_ENV_HTTP_ALLOWED_HOSTS'), 'runbook and server name the allowed hosts variable')
  assert.ok(r129.runbook.includes('X-Forwarded-Host') && r129.runbook.includes('nie rozszerza listy'), 'runbook says X-Forwarded-Host does not extend the allowlist')
  assert.ok(r129.runbook.includes('HOST_REQUIRED') && r129.server.includes("'HOST_REQUIRED'"), 'server emits HOST_REQUIRED')
  assert.ok(r129.runbook.includes('HOST_NOT_ALLOWED') && r129.server.includes("'HOST_NOT_ALLOWED'"), 'server emits HOST_NOT_ALLOWED')
  assert.ok(r129.runbook.includes('UNSUPPORTED_MEDIA_TYPE') && r129.server.includes("'UNSUPPORTED_MEDIA_TYPE'"), 'server emits UNSUPPORTED_MEDIA_TYPE')
  assert.ok(r129.runbook.includes('invalid_dpop_proof') && r129.oauth.includes("'invalid_dpop_proof'"), 'oauth emits invalid_dpop_proof')
  assert.ok(r129.runbook.includes('invalid_token') && r129.oauth.includes("'invalid_token'") && r129.server.includes('invalid_token'), 'oauth and server emit invalid_token')
  assert.ok(r129.runbook.includes('WWW-Authenticate: DPoP') || r129.runbook.includes('WWW-Authenticate` z DPoP'), 'runbook documents the DPoP challenge')
  assert.ok(r129.runbook.includes('cnf.jkt') && r129.runbook.includes('token_type: "DPoP"'), 'runbook documents cnf.jkt and token_type DPoP')
  assert.ok(r129.runbook.includes('dpopReplay') && r129.oauth.includes('dpopReplay') && r129.oauth.includes('MAX_DPOP_REPLAY = 2_000'), 'oauth keeps a capped dpopReplay store')
  assert.ok(r129.dpopSource.includes("DPOP_SIGNING_ALGORITHMS = ['ES256', 'RS256', 'PS256', 'EdDSA']"), 'oauth-dpop.ts limits the algorithms')
  assert.ok(r129.dpopSource.includes('AGENT_ENV_OAUTH_DPOP_ENABLED') && r129.dpopSource.includes('envFlag'), 'DPoP is behind a flag')
  assert.ok(r129.server.includes("tool: 'oauth_dpop'") && r129.server.includes('slice(0, 16)'), 'server records oauth_dpop with a 16-hex jkt hash')
  assert.ok(r129.oauth.includes('dpop_signing_alg_values_supported') && r129.oauth.includes('DPOP_SIGNING_ALGORITHMS'), 'discovery advertises DPoP only through the guarded metadata')
  const r124Entry = r129.changelog.split('### Host header and JSON Content-Type validation on `/mcp` (R124)')[1]
  assert.ok(r124Entry, 'R124 changelog section exists')
  for (const marker of ['HOST_REQUIRED', 'HOST_NOT_ALLOWED', 'UNSUPPORTED_MEDIA_TYPE', 'AGENT_ENV_HTTP_ALLOWED_HOSTS', 'X-Forwarded-Host']) {
    assert.ok(r124Entry!.includes(marker), `R124 changelog mentions ${marker}`)
  }
  const r122Entry = r129.changelog.split('### DPoP-bound ID-JAG tokens (R122, L1 phase 3)')[1]
  assert.ok(r122Entry, 'R122 changelog section exists')
  for (const marker of ['AGENT_ENV_OAUTH_DPOP_ENABLED', 'AGENT_ENV_OAUTH_DPOP_REQUIRED', 'invalid_dpop_proof', 'invalid_token', 'WWW-Authenticate: DPoP', 'oauth_dpop', 'dpopReplay', 'cnf.jkt']) {
    assert.ok(r122Entry!.includes(marker), `R122 changelog mentions ${marker}`)
  }
  for (const marker of ['TRANSPORT_ERRORS', 'DPOP_ENV', 'TRANSPORT_FACTS', 'AGENT_ENV_HTTP_ALLOWED_HOSTS', 'HOST_REQUIRED', 'HOST_NOT_ALLOWED', 'UNSUPPORTED_MEDIA_TYPE', 'invalid_dpop_proof', 'invalid_token']) {
    assert.ok(r129.data.includes(marker), `transport-data.ts has ${marker}`)
  }
  for (const lang of LANGS) {
    const copy = await readFile(join(root, 'src', 'i18n', 'copy', `lazy-${lang}.ts`), 'utf8')
    const start = copy.indexOf('    approvals: {')
    const end = copy.indexOf('  },\n  control: {', start)
    assert.ok(start >= 0 && end > start, `${lang} lazy copy has the approvals block`)
    const block = copy.slice(start, end)
    assert.ok(block.includes(`title: '${APPROVAL_TITLES[lang]}'`), `${lang} approvals title is localized`)
    const transportStart = copy.indexOf('    transport: {', start)
    const transportEnd = copy.indexOf('\n    },\n  },\n  control: {', transportStart)
    assert.ok(transportStart >= 0 && transportEnd > transportStart, `${lang} lazy copy has the transport block`)
    const transportBlock = copy.slice(transportStart, transportEnd)
    assert.ok(transportBlock.includes(`title: '${TRANSPORT_TITLES[lang]}'`), `${lang} transport title is localized`)
    for (const key of DPOP_ENV.map((row) => row.id)) assert.ok(transportBlock.includes(`${key}:`), `${lang} transport env note has ${key}`)
    for (const key of TRANSPORT_ERRORS.map((row) => row.id)) assert.ok(transportBlock.includes(`${key}:`), `${lang} transport error note has ${key}`)
    for (const marker of [
      'HOST_REQUIRED',
      'HOST_NOT_ALLOWED',
      'UNSUPPORTED_MEDIA_TYPE',
      '421',
      '415',
      '400',
      '401',
      'AGENT_ENV_HTTP_ALLOWED_HOSTS',
      'AGENT_ENV_OAUTH_DPOP_ENABLED=0',
      'AGENT_ENV_OAUTH_DPOP_REQUIRED=0',
      'WWW-Authenticate: DPoP',
      'cnf.jkt',
      'token_type: "DPoP"',
      'dpopReplay',
      'oauth_dpop',
      '2000',
      'invalid_dpop_proof',
      'invalid_token',
      'X-Forwarded-Host',
      'dpop_signing_alg_values_supported',
      'ES256',
      'RS256',
      'PS256',
      'EdDSA',
      'RFC 9449',
      'RFC 7638',
    ]) {
      assert.ok(transportBlock.includes(marker), `${lang} transport copy mentions ${marker}`)
    }
    for (const key of APPROVAL_DENIAL_KEYS) assert.ok(block.includes(`${key}:`), `${lang} approvals next step has ${key}`)
    for (const marker of [
      'AGENT_ENV_APPROVALS_OUT_OF_BAND_ENABLED=0',
      'AGENT_ENV_APPROVALS_OUT_OF_BAND_ENABLED=1',
      'io.github.LukaszZAtos/agent-env/authorizationDenial',
      'io.github.LukaszZAtos/agent-env/approvalId',
      'X-MCP-Approval-Id',
      'oob_...',
      'apr_...',
      'GET /api/consents/oob',
      'POST /api/consents/oob/:id/decide',
      '$AGENT_ENV_HOME/consents/approvals.jsonl',
      'consents.jsonl',
      'traces:read',
      'admin',
      '428',
      'fourEyes',
      'revoked',
      'isError: true',
      'CONSENT_PARAMS_MISMATCH',
      'CONSENT_ALREADY_USED',
      'CONSENT_REJECTED',
      'CONSENT_EXPIRED',
      'APPROVAL_NOT_FOUND',
      'APPROVAL_PENDING',
      'no_consent',
      'params_mismatch',
      'IRREVERSIBLE_CONSENT_REQUIRED',
      '--consent grant',
    ]) {
      assert.ok(block.includes(marker), `${lang} approvals copy mentions ${marker}`)
    }
    if (lang !== 'pl') {
      assert.ok(!/[ąćęłńśźżĄĆĘŁŃŚŹŻ]/.test(block), `${lang} approvals copy has no Polish diacritics`)
      assert.ok(!block.includes(APPROVAL_TITLES.pl), `${lang} approvals copy has no Polish title`)
      assert.ok(!/[ąćęłńśźżĄĆĘŁŃŚŹŻ]/.test(transportBlock), `${lang} transport copy has no Polish diacritics`)
      assert.ok(!transportBlock.includes(TRANSPORT_TITLES.pl), `${lang} transport copy has no Polish title`)
    }
  }

  // Section, copy button and keyboard/focus contract in source.
  const section = await readFile(join(root, 'src', 'sections', 'Start.tsx'), 'utf8')
  for (const marker of [
    'id="start"',
    'id="zero-config"',
    'data-start-zero-config',
    'data-zero-config-step',
    'data-zero-config-recipe',
    'z.recipe',
    'data-zero-config-human',
    'data-zero-config-block=',
    'ZERO_CONFIG_BLOCKS.map',
    'z.copyAria',
    'z.blockAria',
    'console/docs/self-setup.md',
    'data-start-steps',
    'data-start-step',
    'data-start-oauth',
    'data-oauth-env',
    'OAUTH_ENV.map',
    'OAUTH_FACTS',
    'data-start-hosts',
    'data-start-host=',
    'data-start-block=',
    'tabIndex={0}',
    'role="region"',
    'aria-label={s.blockAria',
    'overflow-x-auto',
    'CopyButton',
    'ariaLabel={s.copyAria',
  ]) {
    assert.ok(section.includes(marker), `Start.tsx has ${marker}`)
  }
  const copyButton = await readFile(join(root, 'src', 'components', 'CopyButton.tsx'), 'utf8')
  assert.ok(copyButton.includes('type="button"'), 'CopyButton is a native button')
  assert.ok(copyButton.includes('onClick={copy}'), 'CopyButton handles click and keyboard activation')
  assert.ok(copyButton.includes('aria-live="polite"'), 'CopyButton announces through aria-live')
  assert.ok(copyButton.includes('aria-label={ariaLabel ?'), 'CopyButton names its block')
  assert.ok(copyButton.includes('${visible} — ${ariaLabel}'), 'accessible name keeps the visible label')
  const nav = await readFile(join(root, 'src', 'sections', 'Nav.tsx'), 'utf8')
  assert.ok(nav.includes("'start'"), 'Nav tracks the start section')

  // All twenty documented hosts render on the Connect section: each card
  // snippet comes from its console/docs/hosts file and has localized notes.
  const hostLabels: Record<string, string> = {
    'claude-code': 'Claude Code', cursor: 'Cursor', codex: 'Codex', windsurf: 'Devin Desktop', vscode: 'VS Code',
    'gemini-cli': 'Gemini CLI', 'hermes-agent': 'Hermes Agent', kiro: 'Kiro', 'copilot-cli': 'GitHub Copilot CLI',
    goose: 'Goose', inspector: 'MCP Inspector', 'claude-desktop': 'Claude Desktop', zed: 'Zed', continue: 'Continue',
    openclaw: 'OpenClaw', opencode: 'OpenCode', antigravity: 'Google Antigravity', 'grok-build': 'Grok Build',
    postman: 'Postman', 'microsoft-365-copilot': 'Microsoft 365 Copilot',
  }
  assert.deepEqual(HOSTS.map((host) => host.id), [
    'claude-code', 'cursor', 'codex', 'windsurf', 'vscode', 'gemini-cli', 'hermes-agent', 'kiro',
    'copilot-cli', 'goose', 'inspector', 'claude-desktop', 'zed', 'continue',
    'openclaw', 'opencode', 'antigravity', 'grok-build', 'postman', 'microsoft-365-copilot',
  ], 'Connect section has all twenty documented hosts')
  const hostDocs = new Map<string, string>()
  for (const host of HOSTS) {
    const doc = await readFile(join(root, 'console', 'docs', 'hosts', host.doc), 'utf8')
    hostDocs.set(host.id, doc)
    assert.equal(host.label, hostLabels[host.id], `${host.id} has the documented label`)
  }

  for (const lang of LANGS) {
    const baseText = await readFile(join(root, 'src', 'i18n', `${lang}.ts`), 'utf8')
    const faqLine = baseText.split('\n').find((line) => line.includes('Claude Code') && line.includes('Kiro'))
    assert.ok(faqLine, `${lang} FAQ answer names the host range`)
    assert.ok(faqLine!.includes('console/docs/hosts'), `${lang} FAQ answer points at the host docs`)
    assert.match(faqLine!, /(twenty|dwadzieścia|zwanzig|veinte|vingt|двадцять)/i, `${lang} FAQ answer gives the host count`)

    const lazyCopy = await readFile(join(root, 'src', 'i18n', 'copy', `lazy-${lang}.ts`), 'utf8')
    for (const host of HOSTS) {
      const quotedStart = lazyCopy.indexOf(`'${host.id}': {`)
      const bareStart = lazyCopy.indexOf(`        ${host.id}: {`)
      const start = quotedStart >= 0 ? quotedStart : bareStart
      assert.ok(start >= 0, `${lang} connect copy has the ${host.id} item`)
      const end = lazyCopy.indexOf('\n        },', start)
      const block = lazyCopy.slice(start, end + 10)
      assert.ok(block.includes('note:') && block.includes('options:'), `${host.id} ${lang} item has note and options`)
      for (const option of host.options) {
        assert.ok(block.includes(`${option.id}:`), `${host.id} ${lang} item offers option ${option.id}`)
        assert.ok(hostDocs.get(host.id)!.includes(option.code), `${host.id} ${option.id} snippet matches its docs file`)
      }
    }
    assert.match(lazyCopy, /eyebrow:[^\n]*\n      title: [^\n]*MEASURED\.manifest\.gateway\.tools/, `${lang} gateway title uses measured tool count`)
    assert.ok(!/\b(Eight hosts|Eight ready|Osiem hostów|Osiem gotowych|Acht Hosts|Acht fertige|Ocho hosts|Ocho configuraciones|Huit hôtes|Huit configurations|Вісім хостів|Вісім готових)\b/.test(lazyCopy), `${lang} copy has no stale eight-host count`)
    const commandsNoteLine = lazyCopy.split('\n').find((line) => line.includes('commandsNote:'))
    assert.ok(commandsNoteLine, `${lang} copy has commandsNote`)
    for (const host of HOSTS) {
      const cliHost = host.id === 'hermes-agent' ? 'hermes' : host.id
      assert.ok(new RegExp(`\\b${cliHost}\\b`).test(commandsNoteLine!), `${lang} commandsNote lists ${cliHost}`)
    }
    assert.ok(!commandsNoteLine!.includes('Hermes Agent uses its own CLI'), `${lang} commandsNote does not claim Hermes uses another CLI`)

    const base = await readFile(join(root, 'src', 'i18n', `${lang}.ts`), 'utf8')
    assert.ok(base.includes("{ id: 'start', label:"), `${lang} nav has the start link`)
    const copy = await readFile(join(root, 'src', 'i18n', 'copy', `lazy-${lang}.ts`), 'utf8')
    assert.ok(copy.includes('start: {'), `${lang} lazy copy has the start block`)
    assert.ok(copy.includes(`eyebrow: '${EYEBROWS[lang]}'`), `${lang} has a localized eyebrow`)
    const hermesStart = copy.indexOf("'hermes-agent': {")
    assert.ok(hermesStart >= 0, `${lang} connect copy has the hermes-agent item`)
    const hermesEnd = copy.indexOf('\n        },', hermesStart)
    const hermesBlock = copy.slice(hermesStart, hermesEnd + 10)
    assert.ok(hermesBlock.includes(HERMES_NOTES[lang]!), `${lang} has the localized Hermes note`)
    assert.ok(hermesBlock.includes(HERMES_OPTIONS[lang]![0]), `${lang} has the localized Hermes YAML label`)
    assert.ok(hermesBlock.includes(HERMES_OPTIONS[lang]![1]), `${lang} has the localized Hermes CLI label`)
    assert.ok(copy.includes('~/.hermes/.env'), `${lang} hostsNote mentions ~/.hermes/.env`)
    if (lang === 'pl') {
      assert.match(hermesBlock, /[ąćęłńśźżĄĆĘŁŃŚŹŻ]/, 'pl Hermes copy has Polish text')
    } else {
      assert.ok(!/[ąćęłńśźżĄĆĘŁŃŚŹŻ]/.test(hermesBlock), `${lang} Hermes copy has no Polish diacritics`)
    }
    const kiroStart = copy.indexOf("'kiro': {")
    assert.ok(kiroStart >= 0, `${lang} connect copy has the kiro item`)
    const kiroEnd = copy.indexOf('\n        },', kiroStart)
    const kiroBlock = copy.slice(kiroStart, kiroEnd + 10)
    assert.ok(kiroBlock.includes(KIRO_NOTES[lang]!), `${lang} has the localized Kiro note`)
    assert.ok(kiroBlock.includes(KIRO_OPTIONS[lang]![0]), `${lang} has the localized Kiro config label`)
    assert.ok(kiroBlock.includes(KIRO_OPTIONS[lang]![1]), `${lang} has the localized Kiro CLI label`)
    if (lang === 'pl') {
      assert.match(kiroBlock, /[ąćęłńśźżĄĆĘŁŃŚŹŻ]/, 'pl Kiro copy has Polish text')
    } else {
      assert.ok(!/[ąćęłńśźżĄĆĘŁŃŚŹŻ]/.test(kiroBlock), `${lang} Kiro copy has no Polish diacritics`)
    }
    for (const marker of [
      'stepsTitle:',
      'steps: [',
      'oauth: {',
      'checksTitle:',
      'envTitle:',
      'envNotes: {',
      'dcrMaxClients:',
      'cimdEnabled:',
      'allowHttp:',
      'allowPrivate:',
      'timeout:',
      'maxBytes:',
      'cacheTtl:',
      'cacheEntries:',
      'hostsTitle:',
      'hostsNote:',
      'copyAria:',
      'blockAria:',
      'readmeLabel:',
      'https://your-server.example/mcp?profile=gateway',
      '/.well-known/mcp-setup.json',
      'mcp:call',
      'POST /api/tokens',
      'POST /oauth/register',
      'client_id_metadata_document_supported: true',
      'AGENT_ENV_OAUTH_CIMD_ENABLED=0',
      'AGENT_ENV_OAUTH_CIMD_ALLOW_HTTP',
      '3xx',
      '5120',
      '3000',
      '300000',
      'localhost',
      '*.local',
      '169.254.169.254',
      'fd00:ec2::254',
      'invalid_client',
      'invalid_request',
      'client_secret',
      'authorization_code',
      '?profile=gateway',
      'coding',
      'full',
      'tools/list',
      'X-MCP-Profile',
      'X-MCP-Tool-Count',
      'AENV_TOKEN',
    ]) {
      assert.ok(copy.includes(marker), `${lang} start copy mentions ${marker}`)
    }
    const zeroStart = copy.indexOf('    zeroConfig: {')
    const zeroEnd = copy.indexOf('\n    },\n    oauth: {', zeroStart)
    assert.ok(zeroStart >= 0 && zeroEnd > zeroStart, `${lang} lazy copy has the zeroConfig block`)
    const zeroBlock = copy.slice(zeroStart, zeroEnd)
    assert.ok(zeroBlock.includes(`title: '${ZERO_CONFIG_TITLES[lang]}'`), `${lang} zero-config title is localized`)
    for (const marker of [
      'recipe:',
      'agentTitle:',
      'agentSteps: [',
      'humanTitle:',
      'humanBody:',
      'fallback:',
      'commandsTitle:',
      'commandsNote:',
      'copyAria:',
      'blockAria:',
      'setup',
      'doctor',
      'instructions',
      '/server-card',
      '/.well-known/ai-catalog.json',
      'next_step',
      'tool_search',
      'submit_feedback',
      'mcp:call',
      'AENV_TOKEN',
      '~/.hermes/.env',
      'gateway',
      'npm run build',
      'Docker',
    ]) {
      assert.ok(zeroBlock.includes(marker), `${lang} zero-config copy mentions ${marker}`)
    }
    assert.ok(!zeroBlock.includes('npx'), `${lang} zero-config copy does not promise npx`)
    assert.ok(!zeroBlock.includes('scope="mcp:call"'), `${lang} zero-config copy leaves R140 out`)
    assert.ok(zeroBlock.includes('/.well-known/mcp-setup.json'), `${lang} zero-config copy names the R144 setup recipe`)
    const recipeLine = zeroBlock.slice(zeroBlock.indexOf('recipe:'), zeroBlock.indexOf('humanTitle:'))
    assert.ok(recipeLine.includes('/.well-known/mcp-setup.json'), `${lang} recipe sentence names the endpoint`)
    assert.ok(!/admin/i.test(recipeLine), `${lang} recipe sentence does not promise admin access`)
    if (lang !== 'pl') {
      assert.ok(!/[ąćęłńśźżĄĆĘŁŃŚŹŻ]/.test(zeroBlock), `${lang} zero-config copy has no Polish diacritics`)
      assert.ok(!copy.includes(OAUTH_TITLES.pl), `${lang} start copy has no Polish OAuth title`)
      assert.ok(!copy.includes('Co sprawdza i blokuje CIMD'), `${lang} start copy has no Polish CIMD heading`)
    } else {
      assert.match(zeroBlock, /[ąćęłńśźżĄĆĘŁŃŚŹŻ]/, 'pl zero-config copy has Polish text')
    }
  }
  const home = await readFile(join(root, 'src', 'pages', 'Home.tsx'), 'utf8')
  assert.ok(home.includes("deferred('start'"), 'Home loads Start lazily')
  assert.ok(home.includes("import('../sections/Start')"), 'Home imports Start on demand')
  assert.ok(!home.includes("import { Start }"), 'Start is not a static import')

  // Real render of Start in all six languages with a copy click and focus checks.
  const { JSDOM } = await import('jsdom')
  const requireRoot = createRequire(join(root, 'package.json'))
  const reactRoot = requireRoot('react') as typeof import('react')
  const { act, createElement } = reactRoot
  Object.defineProperty(globalThis, 'React', { value: reactRoot, configurable: true, writable: true })
  const dom = new JSDOM('<!doctype html><html lang="en"><body><div id="root"></div></body></html>', {
    url: 'http://127.0.0.1:3000/?lang=en',
    pretendToBeVisual: true,
  })
  const win = dom.window as unknown as Window & typeof globalThis
  const globals = [
    'window',
    'document',
    'navigator',
    'HTMLElement',
    'Element',
    'Node',
    'Event',
    'MouseEvent',
    'KeyboardEvent',
    'requestAnimationFrame',
    'cancelAnimationFrame',
  ]
  for (const key of globals) {
    Object.defineProperty(globalThis, key, { value: (win as unknown as Record<string, unknown>)[key], configurable: true, writable: true })
  }
  ;(globalThis as Record<string, unknown>).IS_REACT_ACT_ENVIRONMENT = true
  let clipboardText = ''
  Object.defineProperty(win.navigator, 'clipboard', {
    value: { writeText: async (text: string) => { clipboardText = text } },
    configurable: true,
  })
  const { createRoot } = requireRoot('react-dom/client') as typeof import('react-dom/client')
  const { I18nProvider } = await import('../../src/i18n/index.tsx')
  const { Start } = await import('../../src/sections/Start.tsx')
  const baseCopy = {
    en: (await import('../../src/i18n/en.ts')).en,
    pl: (await import('../../src/i18n/pl.ts')).pl,
    de: (await import('../../src/i18n/de.ts')).de,
    es: (await import('../../src/i18n/es.ts')).es,
    fr: (await import('../../src/i18n/fr.ts')).fr,
    uk: (await import('../../src/i18n/uk.ts')).uk,
  }
  for (const lang of LANGS) {
    const container = win.document.createElement('div')
    win.document.body.appendChild(container)
    const rootEl = createRoot(container)
    await act(async () => {
      rootEl.render(createElement(I18nProvider, { initial: { lang, t: baseCopy[lang] }, children: createElement(Start) }))
      await new Promise((resolve) => setTimeout(resolve, 60))
    })
    assert.ok(container.querySelector('#start'), `${lang}: start section renders`)
    assert.equal(container.querySelector('[data-auth-denials]'), null, `${lang}: R114 card is not in #start`)
    assert.equal(container.querySelector('[data-transport-security]'), null, `${lang}: R129 card is not in #start`)
    assert.ok(container.textContent?.includes(EYEBROWS[lang]), `${lang}: localized eyebrow renders`)
    assert.equal(container.querySelectorAll('[data-start-step]').length, 3, `${lang}: three steps`)
    const zeroSection = container.querySelector('[data-start-zero-config]') as HTMLElement | null
    assert.ok(zeroSection, `${lang}: zero-config block renders in #start`)
    assert.equal(zeroSection!.getAttribute('id'), 'zero-config', `${lang}: zero-config anchor exists`)
    const zeroText = zeroSection!.textContent ?? ''
    assert.ok(zeroText.includes(ZERO_CONFIG_TITLES[lang]!), `${lang}: zero-config title is localized`)
    const recipeNote = zeroSection!.querySelector('[data-zero-config-recipe]') as HTMLElement | null
    assert.ok(recipeNote, `${lang}: zero-config setup recipe sentence renders`)
    assert.ok((recipeNote!.textContent ?? '').includes('/.well-known/mcp-setup.json'), `${lang}: recipe sentence names the endpoint`)
    assert.ok(!/admin/i.test(recipeNote!.textContent ?? ''), `${lang}: recipe sentence does not promise admin access`)
    for (const marker of [
      'setup',
      'doctor',
      'instructions',
      '/server-card',
      '/.well-known/ai-catalog.json',
      '/.well-known/mcp-setup.json',
      'curl -s https://your-server.example/.well-known/mcp-setup.json',
      'next_step',
      'tool_search',
      'submit_feedback',
      'mcp:call',
      'AENV_TOKEN',
      '~/.hermes/.env',
      'console/docs/self-setup.md',
      'console/docs/hosts/README.md',
    ]) {
      assert.ok(zeroText.includes(marker), `${lang}: zero-config block mentions ${marker}`)
    }
    assert.ok(!/aenv_[A-Za-z0-9]{8,}/.test(zeroText), `${lang}: zero-config block has no raw token`)
    assert.ok(!zeroText.includes('npx'), `${lang}: zero-config block does not promise npx`)
    if (lang !== 'pl') assert.ok(!/[ąćęłńśźżĄĆĘŁŃŚŹŻ]/.test(zeroText), `${lang}: zero-config block has no Polish diacritics`)
    assert.equal(zeroSection!.querySelectorAll('[data-zero-config-step]').length, 3, `${lang}: three agent steps`)
    assert.ok(zeroSection!.querySelector('[data-zero-config-human]'), `${lang}: human approval note renders`)
    const zeroPres = Array.from(zeroSection!.querySelectorAll('[data-zero-config-block] pre')) as HTMLPreElement[]
    assert.equal(zeroPres.length, ZERO_CONFIG_BLOCKS.length, `${lang}: four zero-config command blocks`)
    for (const [index, pre] of zeroPres.entries()) {
      const expected = ZERO_CONFIG_BLOCKS[index]!
      assert.equal(pre.textContent, expected.code, `${lang}: zero-config ${expected.id} renders exact command`)
      assert.equal(pre.getAttribute('tabindex'), '0', `${lang}: zero-config ${expected.id} is keyboard reachable`)
      assert.equal(pre.getAttribute('role'), 'region', `${lang}: zero-config ${expected.id} is a region`)
      assert.ok((pre.getAttribute('aria-label') ?? '').trim().length > 0, `${lang}: zero-config ${expected.id} has an accessible label`)
      assert.ok(pre.className.includes('overflow-x-auto'), `${lang}: zero-config ${expected.id} scrolls horizontally inside`)
      assert.ok(pre.className.includes('whitespace-pre-wrap'), `${lang}: zero-config ${expected.id} wraps long commands`)
    }
    const zeroButtons = Array.from(zeroSection!.querySelectorAll('[data-zero-config-block] button')) as HTMLButtonElement[]
    assert.equal(zeroButtons.length, ZERO_CONFIG_BLOCKS.length, `${lang}: one zero-config copy button per block`)
    for (const button of zeroButtons) {
      assert.equal(button.tagName, 'BUTTON', `${lang}: zero-config copy control is a button`)
      assert.equal(button.getAttribute('type'), 'button', `${lang}: zero-config copy control is type button`)
      assert.ok((button.getAttribute('aria-label') ?? '').length > 0, `${lang}: zero-config copy button names its block`)
      assert.ok(button.querySelector('[aria-live="polite"]'), `${lang}: zero-config copy button announces through aria-live`)
    }
    clipboardText = ''
    await act(async () => {
      zeroButtons[0]!.click()
      await new Promise((resolve) => setTimeout(resolve, 10))
    })
    assert.equal(clipboardText, ZERO_CONFIG_BLOCKS[0]!.code, `${lang}: zero-config copy writes the exact command block`)
    const oauth = container.querySelector('[data-start-oauth]') as HTMLElement | null
    assert.ok(oauth, `${lang}: OAuth card renders`)
    const oauthText = oauth.textContent ?? ''
    assert.ok(oauthText.includes(OAUTH_TITLES[lang]), `${lang}: OAuth title is localized`)
    for (const marker of [
      'POST /oauth/register',
      '/.well-known/oauth-authorization-server',
      'client_id_metadata_document_supported: true',
      '3xx',
      '5120',
      '3000',
      '300000',
      'localhost',
      '*.local',
      '169.254.169.254',
      'fd00:ec2::254',
      'invalid_client',
      'invalid_request',
      'client_secret',
      'authorization_code',
    ]) {
      assert.ok(oauthText.includes(marker), `${lang}: OAuth card mentions ${marker}`)
    }
    const envRows = Array.from(oauth.querySelectorAll('[data-oauth-env]')) as HTMLElement[]
    assert.equal(envRows.length, OAUTH_ENV.length, `${lang}: OAuth card lists all environment variables`)
    for (const row of OAUTH_ENV) {
      const el = oauth.querySelector(`[data-oauth-env="${row.id}"]`) as HTMLElement | null
      assert.ok(el, `${lang}: OAuth env row ${row.id} renders`)
      assert.equal(el.querySelector('[data-oauth-name]')?.textContent?.trim(), row.name, `${lang}: ${row.id} name`)
      assert.equal(el.querySelector('[data-oauth-default]')?.textContent?.trim(), row.default, `${lang}: ${row.id} default`)
      assert.ok((el.textContent ?? '').trim().length > row.name.length + row.default.length, `${lang}: ${row.id} has a description`)
    }
    if (lang === 'pl') {
      assert.match(oauthText, /[ąćęłńśźżĄĆĘŁŃŚŹŻ]/, 'pl: OAuth card has Polish text')
    } else {
      assert.ok(!/[ąćęłńśźżĄĆĘŁŃŚŹŻ]/.test(oauthText), `${lang}: OAuth card has no Polish text`)
      assert.ok(!oauthText.includes(OAUTH_TITLES.pl), `${lang}: OAuth card has no Polish title`)
    }
    assert.equal(container.querySelectorAll('[data-start-host]').length, 5, `${lang}: five host cards`)
    const hermesCard = container.querySelector('[data-start-host="hermes-agent"]') as HTMLElement | null
    assert.ok(hermesCard, `${lang}: Hermes Agent card renders`)
    const hermesText = hermesCard.textContent ?? ''
    for (const marker of [
      'Hermes Agent',
      '~/.hermes/config.yaml',
      'mcp_servers:',
      'mcp-aio:',
      'https://your-server.example/mcp?profile=gateway',
      'Authorization: "Bearer ${AENV_TOKEN}"',
      'hermes mcp add mcp-aio --url https://your-server.example/mcp?profile=gateway',
      'hermes mcp test mcp-aio',
    ]) {
      assert.ok(hermesText.includes(marker), `${lang}: Hermes card shows ${marker}`)
    }
    assert.ok(!/aenv_[A-Za-z0-9]{8,}/.test(hermesText), `${lang}: Hermes card has no raw token`)
    if (lang !== 'pl') {
      assert.ok(!/[ąćęłńśźżĄĆĘŁŃŚŹŻ]/.test(hermesText), `${lang}: Hermes card has no Polish diacritics`)
    }
    const kiroCard = container.querySelector('[data-start-host="kiro"]') as HTMLElement | null
    assert.ok(kiroCard, `${lang}: Kiro card renders`)
    const kiroText = kiroCard.textContent ?? ''
    for (const marker of [
      'Kiro',
      '~/.kiro/settings/mcp.json',
      '"mcpServers": {',
      'https://your-server.example/mcp?profile=gateway',
      '"Authorization": "Bearer ${AENV_TOKEN}"',
      'kiro-cli mcp add --name mcp-aio --url https://your-server.example/mcp?profile=gateway --scope global',
    ]) {
      assert.ok(kiroText.includes(marker), `${lang}: Kiro card shows ${marker}`)
    }
    assert.ok(!/aenv_[A-Za-z0-9]{8,}/.test(kiroText), `${lang}: Kiro card has no raw token`)
    if (lang !== 'pl') {
      assert.ok(!/[ąćęłńśźżĄĆĘŁŃŚŹŻ]/.test(kiroText), `${lang}: Kiro card has no Polish diacritics`)
    }
    const pres = Array.from(container.querySelectorAll('[data-start-block] pre')) as HTMLPreElement[]
    assert.equal(pres.length, 8, `${lang}: eight config blocks`)
    for (const [index, pre] of pres.entries()) {
      const expected = blocks[index]!.block
      assert.equal(pre.textContent, expected.code, `${lang}: ${expected.id} renders exact code`)
      assert.equal(pre.getAttribute('tabindex'), '0', `${lang}: ${expected.id} is keyboard reachable`)
      assert.equal(pre.getAttribute('role'), 'region', `${lang}: ${expected.id} is a region`)
      assert.ok((pre.getAttribute('aria-label') ?? '').trim().length > 0, `${lang}: ${expected.id} has an accessible label`)
      assert.ok(pre.className.includes('overflow-x-auto'), `${lang}: ${expected.id} scrolls horizontally inside`)
    }
    const buttons = Array.from(container.querySelectorAll('[data-start-block] button')) as HTMLButtonElement[]
    assert.equal(buttons.length, 8, `${lang}: one copy button per block`)
    for (const [index, button] of buttons.entries()) {
      assert.equal(button.tagName, 'BUTTON', `${lang}: copy control ${index} is a button`)
      assert.equal(button.getAttribute('type'), 'button')
      assert.ok((button.getAttribute('aria-label') ?? '').length > 0, `${lang}: copy button names its block`)
      const live = button.querySelector('[aria-live="polite"]')
      assert.ok(live, `${lang}: copy button announces through aria-live`)
    }
    clipboardText = ''
    const first = buttons[0]!
    await act(async () => {
      first.click()
      await new Promise((resolve) => setTimeout(resolve, 10))
    })
    assert.equal(clipboardText, blocks[0]!.block.code, `${lang}: copy writes the exact config block`)
    assert.equal(first.querySelector('[aria-live="polite"]')?.textContent, COPIED[lang], `${lang}: aria-live reports copied`)
    first.focus()
    assert.equal(win.document.activeElement, first, `${lang}: copy button takes keyboard focus`)
    await act(async () => { rootEl.unmount() })
    container.remove()
  }

  // Real render of the R114 card in Control (#security) in all six languages.
  Object.defineProperty(win, 'matchMedia', {
    value: (query: string) => ({
      matches: true,
      media: query,
      onchange: null,
      addListener() {},
      removeListener() {},
      addEventListener() {},
      removeEventListener() {},
      dispatchEvent: () => false,
    }),
    configurable: true,
  })
  const { Control } = await import('../../src/sections/Control.tsx')
  for (const lang of LANGS) {
    const container = win.document.createElement('div')
    win.document.body.appendChild(container)
    const rootEl = createRoot(container)
    await act(async () => {
      rootEl.render(createElement(I18nProvider, { initial: { lang, t: baseCopy[lang] }, children: createElement(Control) }))
      await new Promise((resolve) => setTimeout(resolve, 80))
    })
    assert.ok(container.querySelector('#security'), `${lang}: security section renders`)
    assert.equal(container.querySelector('[data-start-oauth]'), null, `${lang}: R114 card is not in #start`)
    const card = container.querySelector('[data-auth-denials]') as HTMLElement | null
    assert.ok(card, `${lang}: R114 card renders`)
    const cardText = card.textContent ?? ''
    assert.ok(cardText.includes(APPROVAL_TITLES[lang]), `${lang}: R114 card title is localized`)
    for (const marker of [
      'structuredContent',
      APPROVAL_FACTS.denialMetaKey,
      APPROVAL_FACTS.approvalIdMetaKey,
      APPROVAL_FACTS.approvalIdHeader,
      'AGENT_ENV_APPROVALS_OUT_OF_BAND_ENABLED=0',
      'AGENT_ENV_APPROVALS_OUT_OF_BAND_ENABLED=1',
      '$AGENT_ENV_HOME/consents/approvals.jsonl',
      'GET /api/consents/oob',
      'POST /api/consents/oob/:id/decide',
      'traces:read',
      'admin',
      '428',
      'fourEyes',
      'revoked',
      'CONSENT_PARAMS_MISMATCH',
      'CONSENT_ALREADY_USED',
      'CONSENT_REJECTED',
      'CONSENT_EXPIRED',
      'APPROVAL_NOT_FOUND',
      'APPROVAL_PENDING',
      'IRREVERSIBLE_CONSENT_REQUIRED',
      'APPROVAL_REQUIRED',
      'READ_ONLY_MODE',
      'MCP_SCOPE_ELEVATION_REQUIRED',
    ]) {
      assert.ok(cardText.includes(marker), `${lang}: R114 card mentions ${marker}`)
    }
    const rows = Array.from(card.querySelectorAll('[data-auth-denial]')) as HTMLElement[]
    assert.equal(rows.length, AUTHORIZATION_DENIALS.length, `${lang}: R114 card lists all denial codes`)
    for (const row of AUTHORIZATION_DENIALS) {
      const el = card.querySelector(`[data-auth-denial="${row.id}"]`) as HTMLElement | null
      assert.ok(el, `${lang}: denial row ${row.id} renders`)
      assert.equal(el.querySelector('[data-denial-code]')?.textContent?.trim(), row.code, `${lang}: ${row.id} code`)
      assert.equal(el.querySelector('[data-denial-reason]')?.textContent?.trim(), row.reason, `${lang}: ${row.id} reason`)
      for (const flag of ['requestable', 'approvable', 'retryable'] as const) {
        const badge = el.querySelector(`[data-denial-flag="${flag}"]`) as HTMLElement | null
        assert.ok(badge, `${lang}: ${row.id} has the ${flag} flag`)
        assert.equal(badge.getAttribute('data-denial-value'), String(row[flag]), `${lang}: ${row.id} ${flag} value`)
      }
      assert.ok((el.querySelector('[data-denial-next]')?.textContent ?? '').trim().length > 12, `${lang}: ${row.id} has a next step`)
    }
    const envRows = Array.from(card.querySelectorAll('[data-approval-env]')) as HTMLElement[]
    assert.equal(envRows.length, APPROVAL_ENV.length, `${lang}: R114 card lists both environment variables`)
    for (const row of APPROVAL_ENV) {
      const el = card.querySelector(`[data-approval-env="${row.id}"]`) as HTMLElement | null
      assert.ok(el, `${lang}: approval env row ${row.id} renders`)
      assert.equal(el.querySelector('[data-approval-name]')?.textContent?.trim(), row.name, `${lang}: ${row.id} name`)
      assert.equal(el.querySelector('[data-approval-default]')?.textContent?.trim(), row.default, `${lang}: ${row.id} default`)
      assert.ok((el.textContent ?? '').trim().length > row.name.length + row.default.length, `${lang}: ${row.id} has a description`)
    }
    const cli = card.querySelector('[data-approval-cli]') as HTMLElement | null
    const api = card.querySelector('[data-approval-api]') as HTMLElement | null
    const retry = card.querySelector('[data-approval-retry]') as HTMLElement | null
    assert.ok(cli && api && retry, `${lang}: CLI, API and retry blocks render`)
    for (const pre of [cli, api, retry]) {
      assert.equal(pre.tagName, 'PRE', `${lang}: code block is a pre`)
      assert.equal(pre.getAttribute('tabindex'), '0', `${lang}: code block is keyboard reachable`)
      assert.equal(pre.getAttribute('role'), 'region', `${lang}: code block is a region`)
      assert.ok((pre.getAttribute('aria-label') ?? '').trim().length > 0, `${lang}: code block has an accessible label`)
      assert.ok(pre.className.includes('whitespace-pre-wrap'), `${lang}: code block wraps`)
      assert.ok(pre.className.includes('break-words'), `${lang}: code block breaks long words`)
    }
    assert.ok(cli.className.includes('overflow-x-auto') && api.className.includes('overflow-x-auto'), `${lang}: CLI and API blocks scroll horizontally`)
    assert.ok(retry.className.includes('overflow-auto'), `${lang}: retry block scrolls inside`)
    const cliText = cli.textContent ?? ''
    const apiText = api.textContent ?? ''
    const retryText = retry.textContent ?? ''
    for (const marker of [
      '--consent approve --id oob_... --by operator',
      '--consent reject --id oob_... --by operator --note "later"',
      '--consent list --all',
    ]) {
      assert.ok(cliText.includes(marker), `${lang}: CLI block mentions ${marker}`)
    }
    for (const marker of ['GET /api/consents/oob', 'POST /api/consents/oob/:id/decide', '/api/consents/oob/oob_.../decide', '"decision":"approved"']) {
      assert.ok(apiText.includes(marker), `${lang}: API block mentions ${marker}`)
    }
    for (const marker of ['"method": "tools/call"', '"memory_delete"', '"key": "notes/old"', '"io.github.LukaszZAtos/agent-env/approvalId": "oob_..."']) {
      assert.ok(retryText.includes(marker), `${lang}: retry block mentions ${marker}`)
    }
    assert.ok(!/aenv_[A-Za-z0-9]{8,}|sk-[A-Za-z0-9]{8,}|ghp_[A-Za-z0-9]{8,}/.test(cardText), `${lang}: R114 card has no secret values`)
    if (lang === 'pl') {
      assert.match(cardText, /[ąćęłńśźżĄĆĘŁŃŚŹŻ]/, 'pl: R114 card has Polish text')
    } else {
      assert.ok(!/[ąćęłńśźżĄĆĘŁŃŚŹŻ]/.test(cardText), `${lang}: R114 card has no Polish text`)
      assert.ok(!cardText.includes(APPROVAL_TITLES.pl), `${lang}: R114 card has no Polish title`)
    }
    assert.equal(card.querySelector('[data-transport-security]'), null, `${lang}: R129 card is not nested in R114 card`)
    assert.equal(container.querySelectorAll('[data-transport-security]').length, 1, `${lang}: R129 card renders once`)
    const transportCard = container.querySelector('[data-transport-security]') as HTMLElement | null
    assert.ok(transportCard, `${lang}: R129 transport card renders`)
    const transportText = transportCard.textContent ?? ''
    assert.ok(transportText.includes(TRANSPORT_TITLES[lang]), `${lang}: R129 card title is localized`)
    for (const marker of [
      'HOST_REQUIRED',
      'HOST_NOT_ALLOWED',
      'UNSUPPORTED_MEDIA_TYPE',
      'invalid_dpop_proof',
      'invalid_token',
      'AGENT_ENV_HTTP_ALLOWED_HOSTS',
      'AGENT_ENV_OAUTH_DPOP_ENABLED=0',
      'AGENT_ENV_OAUTH_DPOP_REQUIRED=0',
      'WWW-Authenticate: DPoP',
      'cnf.jkt',
      'token_type: "DPoP"',
      'dpopReplay',
      '2000',
      'oauth_dpop',
      '16',
      'dpop_signing_alg_values_supported',
      'ES256',
      'RS256',
      'PS256',
      'EdDSA',
      'X-Forwarded-Host',
      'application/json',
      '421',
      '415',
      '400',
      '401',
      'RFC 9449',
      'RFC 7638',
    ]) {
      assert.ok(transportText.includes(marker), `${lang}: R129 card mentions ${marker}`)
    }
    const transportErrors = Array.from(transportCard.querySelectorAll('[data-transport-error]')) as HTMLElement[]
    assert.equal(transportErrors.length, TRANSPORT_ERRORS.length, `${lang}: R129 card lists all error codes`)
    for (const row of TRANSPORT_ERRORS) {
      const el = transportCard.querySelector(`[data-transport-error="${row.id}"]`) as HTMLElement | null
      assert.ok(el, `${lang}: transport error row ${row.id} renders`)
      assert.equal(el.querySelector('[data-transport-error-code]')?.textContent?.trim(), row.code, `${lang}: ${row.id} code`)
      assert.equal(el.querySelector('[data-transport-error-status]')?.textContent?.trim(), row.status, `${lang}: ${row.id} status`)
      assert.ok((el.textContent ?? '').trim().length > row.code.length + row.status.length, `${lang}: ${row.id} has a description`)
    }
    const transportEnv = Array.from(transportCard.querySelectorAll('[data-transport-env]')) as HTMLElement[]
    assert.equal(transportEnv.length, DPOP_ENV.length, `${lang}: R129 card lists all DPoP environment variables`)
    for (const row of DPOP_ENV) {
      const el = transportCard.querySelector(`[data-transport-env="${row.id}"]`) as HTMLElement | null
      assert.ok(el, `${lang}: transport env row ${row.id} renders`)
      assert.equal(el.querySelector('[data-transport-env-name]')?.textContent?.trim(), row.name, `${lang}: ${row.id} name`)
      assert.equal(el.querySelector('[data-transport-env-default]')?.textContent?.trim(), row.default, `${lang}: ${row.id} default`)
      assert.ok((el.textContent ?? '').trim().length > row.name.length + row.default.length, `${lang}: ${row.id} has a description`)
    }
    assert.ok(!/aenv_[A-Za-z0-9]{8,}|sk-[A-Za-z0-9]{8,}|ghp_[A-Za-z0-9]{8,}/.test(transportText), `${lang}: R129 card has no secret values`)
    if (lang === 'pl') {
      assert.match(transportText, /[ąćęłńśźżĄĆĘŁŃŚŹŻ]/, 'pl: R129 card has Polish text')
    } else {
      assert.ok(!/[ąćęłńśźżĄĆĘŁŃŚŹŻ]/.test(transportText), `${lang}: R129 card has no Polish text`)
      assert.ok(!transportText.includes(TRANSPORT_TITLES.pl), `${lang}: R129 card has no Polish title`)
    }
    await act(async () => { rootEl.unmount() })
    container.remove()
  }
  // Round 36 site features: R409 app-only tools, R402/R406 approval events and
  // T136 SEP-3371 conformance watchlist. Data comes from src/features.generated.json
  // generated from repository docs; copy is complete in six languages and the
  // three sections render lazy, accessible content.
  const featureData = JSON.parse(await readFile(join(root, 'src', 'features.generated.json'), 'utf8'))
  assert.equal(featureData.generatedBy, 'scripts/features-data.mjs')
  assert.deepEqual(featureData.sources, {
    appOnly: 'console/docs/proof/r409-app-only-tools.md',
    hostCapabilities: 'console/docs/host-capabilities.md',
    events: 'console/docs/events.md',
    watchlistMarkdown: 'console/docs/mcp-conformance-watchlist.md',
    watchlistJson: 'console/docs/mcp-conformance-watchlist.json',
  })
  assert.deepEqual(featureData.appOnly.visibility, ['app'])
  assert.deepEqual(featureData.appOnly.defaultVisibility, ['model', 'app'])
  assert.equal(featureData.appOnly.optIn, true)
  assert.equal(featureData.appOnly.productionToolsOptIn, 0)
  assert.equal(featureData.appOnly.existingTools, 400)
  assert.equal(featureData.appOnly.existingMcpAppsTools, 11)
  assert.equal(featureData.appOnly.refusal.code, 'APP_ONLY_TOOL')
  assert.ok(featureData.appOnly.refusal.message.length > 0 && featureData.appOnly.refusal.hint.length > 0)
  assert.equal(featureData.appOnly.originMarker, '_meta["io.modelcontextprotocol/ui"].initiator = "app"')
  assert.equal(featureData.appOnly.readOnlyCode, 'UI_HOST_READ_ONLY')
  assert.deepEqual(featureData.appOnly.safeguards, ['policy permission', 'approvals', 'trace/audit log', 'read-only floor'])
  assert.match(featureData.appOnly.markerStatus, /#738 open/)
  assert.deepEqual(featureData.appOnly.hosts.map((host: any) => host.id), ['claude-code', 'inspector', 'other-hosts'])
  assert.deepEqual(featureData.appOnly.hosts.map((host: any) => host.date), ['2026-12-18', '2026-12-11', '2026-12-20'])
  assert.deepEqual(featureData.appOnly.hosts.map((host: any) => host.version), ['2.1.353', '2.19.0 / 1.0.9', '20-host matrix'])
  assert.ok(featureData.appOnly.hosts[0].metadata.includes('_meta.ui.visibility'))
  assert.ok(featureData.appOnly.hosts[1].appCall.includes('app'))
  assert.equal(featureData.appOnly.hostMatrix.total, 20)
  assert.equal(featureData.appOnly.hostMatrix.rows.length, 20)
  assert.deepEqual(featureData.appOnly.hostMatrix.visibilitySummary, { yes: 1, partial: 2, undocumented: 17 })
  assert.equal(featureData.appOnly.hostMatrix.markerDocumented, 0)
  assert.ok(featureData.appOnly.hostMatrix.rows.some((row: any) => row.id === 'claude-code' && row.visibility === 'yes'))
  assert.ok(featureData.appOnly.hostMatrix.rows.some((row: any) => row.id === 'inspector' && row.visibility === 'partial'))

  assert.equal(featureData.approvalEvents.totalEventTypes, 12)
  assert.equal(featureData.approvalEvents.types.length, 2)
  assert.deepEqual(featureData.approvalEvents.types.map((item: any) => item.name), ['approval.requested', 'approval.decided'])
  assert.deepEqual(
    featureData.approvalEvents.types[0].fields.map((field: any) => field.name),
    ['approvalId', 'tool', 'status', 'requestedBy', 'expiresAt'],
  )
  assert.deepEqual(
    featureData.approvalEvents.types[1].fields.map((field: any) => field.name),
    ['approvalId', 'tool', 'status', 'decidedAt'],
  )
  assert.deepEqual(featureData.approvalEvents.types[0].statuses, ['pending'])
  assert.deepEqual(featureData.approvalEvents.types[1].statuses, ['approved', 'rejected'])
  assert.deepEqual(featureData.approvalEvents.filters, ['tool', 'status'])
  assert.deepEqual(featureData.approvalEvents.deliveryModes, ['poll', 'stream', 'webhook'])
  assert.deepEqual(featureData.approvalEvents.methods, { poll: 'events/poll', stream: 'events/stream', webhook: 'events/subscribe' })
  assert.equal(featureData.approvalEvents.webhookDefaultEnabled, false)
  assert.equal(featureData.approvalEvents.webhookEnv, 'AGENT_ENV_EVENTS_WEBHOOK_ENABLED=1')
  assert.deepEqual(featureData.approvalEvents.privacy.omitted, ['arguments', 'parameters digests', 'decision notes', 'secrets'])
  assert.equal(featureData.approvalEvents.privacy.requesterTokenSees, true)
  assert.equal(featureData.approvalEvents.privacy.operatorsSee, true)
  assert.equal(featureData.approvalEvents.privacy.otherTokensSee, false)

  const watch = featureData.watchlist
  assert.deepEqual(watch.counts, { total: 36, tested: 19, notTestable: 11, excludedByChoice: 6, watched: 36, resolved: 0 })
  assert.deepEqual(watch.classificationCounts, { tested: 19, not_testable: 11, excluded_by_choice: 6 })
  assert.equal(watch.sep, 3371)
  assert.equal(watch.sepAccepted, '2026-11-28')
  assert.equal(watch.sepPr.state, 'open')
  assert.equal(watch.sepPr.merged, false)
  assert.equal(watch.conformancePr.number, 632)
  assert.equal(watch.conformancePr.state, 'open')
  assert.equal(watch.conformancePr.mergeableState, 'blocked')
  assert.equal(watch.conformancePr.merged, false)
  assert.equal(watch.baseline.package, '@modelcontextprotocol/conformance')
  assert.equal(watch.baseline.version, '0.2.0')
  assert.equal(watch.baseline.containsSep3371, false)
  assert.equal(watch.earliestBinding, '2027-03-30')
  assert.equal(watch.nextReview, '2027-01-08')
  assert.deepEqual(watch.timeline, { softFreeze: '2027-01-15', sdkBeta: '2027-02-13', hardFreeze: '2027-02-28', targetRelease: '2027-03-30' })
  assert.equal(watch.d15Open, true)
  assert.equal(watch.liveSuiteManual, false)
  assert.equal(watch.workflowJobAdded, true)
  assert.equal(watch.workflowJob, 'conformance')
  assert.equal(watch.informationalJob, true)
  assert.equal(watch.informationalUntil, '2027-01-08')
  assert.equal(watch.blockingJob, false)
  assert.equal(watch.requirements.length, 36)
  assert.deepEqual(watch.areaCounts, { tools: 21, resources: 15, prompts: 12, events: 21, auth: 9, discovery: 19 })
  const areaTally: Record<string, number> = { tools: 0, resources: 0, prompts: 0, events: 0, auth: 0, discovery: 0 }
  for (const row of watch.requirements) {
    assert.ok(row.index >= 1 && row.index <= 36 && row.id && row.text.length > 0 && row.serverImpact.length > 0, `requirement ${row.index} is complete`)
    assert.equal(row.earliestBinding, watch.earliestBinding, `requirement ${row.index} carries the earliest binding date`)
    assert.ok(row.classification in watch.classificationCounts, `requirement ${row.index} has a known classification`)
    for (const area of row.areas) {
      assert.ok(area in areaTally, `requirement ${row.index} has a known area ${area}`)
      areaTally[area]!++
    }
  }
  assert.deepEqual(areaTally, watch.areaCounts, 'area counts equal the requirement rows')
  assert.equal(watch.requirements.filter((row: any) => row.areas.length === 0).length, 4)
  assert.equal(watch.requirements[0].classification, 'tested')
  assert.equal(watch.requirements[0].earliestBinding, '2027-03-30')

  // The generator matches the repository and fails when a source document drifts.
  const generator = join(root, 'scripts', 'features-data.mjs')
  const fresh = spawnSync(process.execPath, [generator, '--check'], { cwd: root, encoding: 'utf8' })
  assert.equal(fresh.status, 0, `features-data --check passes: ${fresh.stderr}`)
  assert.match(fresh.stdout, /features-data: .*matches the repository \(400 tools, 20 hosts, 2 approval events of 12, 36 watchlist requirements\)/)
  const driftDir = await mkdtemp(join(tmpdir(), 'r36-features-drift-'))
  try {
    const inputs = [
      'console/docs/proof/r409-app-only-tools.md',
      'console/docs/host-capabilities.md',
      'console/docs/events.md',
      'console/docs/mcp-conformance-watchlist.md',
      'console/docs/mcp-conformance-watchlist.json',
      'src/tools-catalog.generated.json',
      'src/features.generated.json',
    ]
    for (const rel of inputs) {
      await mkdir(dirname(join(driftDir, rel)), { recursive: true })
      await copyFile(join(root, rel), join(driftDir, rel))
    }
    const driftFresh = spawnSync(process.execPath, [generator, '--check'], {
      cwd: root,
      encoding: 'utf8',
      env: { ...process.env, MCP_AIO_DIR: driftDir },
    })
    assert.equal(driftFresh.status, 0, `generator --check passes in the temporary tree: ${driftFresh.stderr}`)
    const proofPath = join(driftDir, 'console/docs/proof/r409-app-only-tools.md')
    const proof = await readFile(proofPath, 'utf8')
    await writeFile(proofPath, proof.replace('"code": "APP_ONLY_TOOL"', '"code": "APP_ONLY_TOOL_DRIFTED"'))
    const driftRun = spawnSync(process.execPath, [generator, '--check'], {
      cwd: root,
      encoding: 'utf8',
      env: { ...process.env, MCP_AIO_DIR: driftDir },
    })
    assert.notEqual(driftRun.status, 0, 'generator --check fails when the R409 refusal changes')
    assert.match(driftRun.stderr, /APP_ONLY_TOOL|refusal/, 'generator names the drifted refusal')
  } finally {
    await rm(driftDir, { recursive: true, force: true })
  }

  const packageJson = JSON.parse(await readFile(join(root, 'package.json'), 'utf8'))
  assert.ok(packageJson.scripts.build.includes('node scripts/features-data.mjs'), 'site build regenerates feature data before build-id')
  assert.ok(packageJson.scripts.build.indexOf('features-data.mjs') < packageJson.scripts.build.indexOf('build-id.mjs'), 'feature data runs before the build-id check')
  const verifyGenerated = await readFile(join(root, 'console', 'scripts', 'verify-generated.mts'), 'utf8')
  assert.ok(verifyGenerated.includes("id: 'site-round36-features'"), 'verify:generated includes the Round 36 feature gate')
  assert.ok(verifyGenerated.includes("artifact: 'src/features.generated.json'"), 'verify:generated names features.generated.json')
  assert.ok(verifyGenerated.includes("command: 'node scripts/features-data.mjs --check'"), 'verify:generated runs the generator check')
  const homeSource = await readFile(join(root, 'src', 'pages', 'Home.tsx'), 'utf8')
  const layoutsSource = await readFile(join(root, 'src', 'sections', 'layouts.ts'), 'utf8')
  for (const [id, component, loaderSource] of [
    ['app-only', 'AppOnlyTools', '../sections/AppOnlyTools'],
    ['approval-events', 'ApprovalEvents', '../sections/ApprovalEvents'],
    ['conformance-watchlist', 'ConformanceWatchlist', '../sections/ConformanceWatchlist'],
  ] as const) {
    assert.ok(homeSource.includes(`deferred('${id}'`), `Home lazy-loads ${id}`)
    assert.ok(homeSource.includes(`import('${loaderSource}')`), `Home imports ${component} on demand`)
    assert.ok(homeSource.includes(`'${id}': `), `Home renders ${id}`)
    assert.ok(layoutsSource.includes(`s('${id}', '${component}'`), `layouts metadata includes ${id}`)
    assert.ok(!homeSource.includes(`import { ${component} }`), `${component} is not a static import`)
  }
  const order = layoutsSource.slice(layoutsSource.indexOf('export const SECTION_ORDER'), layoutsSource.indexOf('] as const'))
  const pos = (id: string) => order.indexOf(`'${id}'`)
  assert.ok(pos('app-only') > pos('mcp-apps') && pos('app-only') < pos('whats-new'), 'app-only follows mcp-apps before whats-new')
  assert.ok(pos('approval-events') > pos('protections') && pos('approval-events') < pos('console'), 'approval-events sits after protections before console')
  assert.ok(pos('conformance-watchlist') > pos('proof') && pos('conformance-watchlist') < pos('verified'), 'conformance-watchlist sits after proof before verified')

  const sectionSources: Record<string, string> = {
    appOnly: await readFile(join(root, 'src', 'sections', 'AppOnlyTools.tsx'), 'utf8'),
    approvalEvents: await readFile(join(root, 'src', 'sections', 'ApprovalEvents.tsx'), 'utf8'),
    watchlist: await readFile(join(root, 'src', 'sections', 'ConformanceWatchlist.tsx'), 'utf8'),
  }
  for (const [name, source] of Object.entries(sectionSources)) {
    assert.equal(POLISH_RAW.test(source), false, `${name} section source has no Polish diacritics`)
    assert.ok(source.includes("from '../features.generated.json'"), `${name} reads the generated feature data`)
    assert.ok(source.includes('useLazyCopy'), `${name} uses six-language lazy copy`)
    assert.ok(source.includes('aria-labelledby='), `${name} has an accessible section heading`)
  }
  assert.ok(sectionSources.appOnly.includes('data-app-only-host=') && sectionSources.appOnly.includes('data-app-only-matrix-row='))
  assert.ok(sectionSources.appOnly.includes('DATA.sources.proof') && sectionSources.appOnly.includes('DATA.sources.hostCapabilities'))
  assert.ok(sectionSources.approvalEvents.includes('data-approval-event=') && sectionSources.approvalEvents.includes('data-approval-field='))
  assert.ok(sectionSources.approvalEvents.includes('data-approval-filter=') && sectionSources.approvalEvents.includes('data-approval-delivery='))
  assert.ok(sectionSources.watchlist.includes('data-watchlist-requirement=') && sectionSources.watchlist.includes('<Bars'))
  assert.equal(POLISH_RAW.test(await readFile(join(root, 'src', 'features.generated.json'), 'utf8')), false, 'generated feature data has no Polish diacritics')
  const lazyEnSource = await readFile(join(root, 'src', 'i18n', 'copy', 'lazy-en.ts'), 'utf8')
  assert.ok(lazyEnSource.includes('Hybrid ranking blends lexical score with a 0.1 vector weight from a small local embedder that works offline without a network call'), 'the memory sentence describes the local hybrid embedder')
  assert.ok(lazyEnSource.includes('optional remote embedder goes through the owner’s provider and is off by default'), 'the memory sentence describes the optional remote embedder')
  assert.ok(lazyEnSource.includes('8,192 entries and 12 MiB of serialized entries'), 'the memory sentence states the vector budget')
  assert.equal(lazyEnSource.includes('No vector index'), false, 'the old no-vector-index sentence is gone')
  const lazyPlSource = await readFile(join(root, 'src', 'i18n', 'copy', 'lazy-pl.ts'), 'utf8')
  const plNewStart = lazyPlSource.indexOf('  appOnly: {')
  assert.ok(plNewStart > 0, 'Polish lazy copy has the new feature blocks')
  const plNewTail = lazyPlSource.slice(plNewStart)
  assert.equal(POLISH_RAW.test(plNewTail), false, 'new Polish copy uses \\u escapes and no raw diacritics')
  assert.ok(plNewTail.includes(String.fromCharCode(92) + 'u0119'), 'new Polish copy contains escaped Polish letters')
  assert.ok(lazyEnSource.includes("appOnly: (typeof lazyEn)['appOnly']") && lazyEnSource.includes("approvalEvents: (typeof lazyEn)['approvalEvents']") && lazyEnSource.includes("watchlist: (typeof lazyEn)['watchlist']"), 'LazyCopy type includes the three new blocks')

  const featureShape = (value: unknown): unknown => {
    if (Array.isArray(value)) return ['array', value.length, value.length ? featureShape(value[0]) : null]
    if (value && typeof value === 'object') {
      return Object.fromEntries(
        Object.entries(value as Record<string, unknown>)
          .sort(([a], [b]) => a.localeCompare(b))
          .map(([key, item]) => [key, featureShape(item)]),
      )
    }
    return typeof value
  }
  const lazyFor = async (code: string) => {
    const mod = (await import(`../../src/i18n/copy/lazy-${code}.ts`)) as Record<string, any>
    return mod[`lazy${code[0]!.toUpperCase()}${code.slice(1)}`]
  }
  const featureCopies: Record<string, any> = {}
  for (const code of LANGS) featureCopies[code] = await lazyFor(code)
  for (const block of ['appOnly', 'approvalEvents', 'watchlist'] as const) {
    assert.ok(featureCopies.en[block], `English lazy copy has ${block}`)
    const englishShape = featureShape(featureCopies.en[block])
    for (const code of LANGS) {
      const copy = featureCopies[code][block]
      assert.ok(copy, `${code} lazy copy has ${block}`)
      assert.deepEqual(featureShape(copy), englishShape, `${code} ${block} copy has the same shape as EN`)
      assert.ok(typeof copy.title === 'string' && copy.title.trim().length > 0, `${code} ${block} title is present`)
      assert.ok(typeof copy.eyebrow === 'string' && copy.eyebrow.trim().length > 0, `${code} ${block} eyebrow is present`)
      if (code !== 'en') assert.notEqual(copy.title, featureCopies.en[block].title, `${code} ${block} title is translated`)
    }
  }
  for (const code of LANGS) {
    const a = featureCopies[code].appOnly
    const appText = [
      JSON.stringify(a),
      a.sub(400, 11),
      a.optInBody(400),
      a.refusalBody('APP_ONLY_TOOL'),
      a.stats.matrixNote(20, 1, 2),
      a.hostsIntro(2, 20),
      a.detailsTitle(20),
      a.markerBody(featureData.appOnly.originMarker),
    ].join(' ')
    for (const term of ['_meta.ui.visibility', 'APP_ONLY_TOOL', 'UI_HOST_READ_ONLY', 'Claude Code', 'MCP Inspector', '$.mcp.call', 'asApp', '#738', '400', '11', '20']) {
      assert.ok(appText.includes(term), `${code} app-only copy keeps ${term}`)
    }
    const e = featureCopies[code].approvalEvents
    const eventsText = [
      JSON.stringify(e),
      e.sub(12, 2),
      e.webhookNote(featureData.approvalEvents.webhookEnv),
    ].join(' ')
    for (const term of [
      'approval.requested', 'approval.decided', 'events/poll', 'events/stream', 'events/subscribe',
      'AGENT_ENV_EVENTS_WEBHOOK_ENABLED=1', '-32000',
    ]) {
      assert.ok(eventsText.includes(term), `${code} approval events copy keeps ${term}`)
    }
    const wcopy = featureCopies[code].watchlist
    const watchText = [
      JSON.stringify(wcopy),
      wcopy.sub(36, 36, 0),
      wcopy.stateBody(watch.sep, watch.sepAccepted, watch.sepPr.state),
      wcopy.trackingBody(watch.conformancePr.number, watch.conformancePr.state, watch.conformancePr.mergeableState, 36, 19, 11, 6),
      wcopy.baselineBody(watch.baseline.package, watch.baseline.version, watch.baseline.releasedAt),
      wcopy.bindingBody(watch.earliestBinding, watch.timeline.softFreeze, watch.timeline.sdkBeta, watch.timeline.hardFreeze),
      wcopy.reviewBody(watch.nextReview),
      wcopy.areaChartTitle(36),
      wcopy.areaChartDesc('tools 21'),
      wcopy.requirementsTitle(36),
      wcopy.reviewed(watch.reviewDate),
    ].join(' ')
    for (const term of ['SEP-3371', '2026-11-28', '2027-03-30', '2027-01-08', '0.2.0', '36', '#632', 'D15', '2026-07-28']) {
      assert.ok(watchText.includes(term), `${code} watchlist copy keeps ${term}`)
    }
    if (code !== 'pl') {
      assert.equal(POLISH_ONLY.test(appText + eventsText + watchText), false, `${code} new feature copy has no Polish diacritics`)
    }
  }

  if (!win.matchMedia) {
    Object.defineProperty(win, 'matchMedia', {
      value: () => ({ matches: false, addListener() {}, removeListener() {}, addEventListener() {}, removeEventListener() {} }),
      configurable: true,
    })
  }
  const { AppOnlyTools } = await import('../../src/sections/AppOnlyTools.tsx')
  const { ApprovalEvents } = await import('../../src/sections/ApprovalEvents.tsx')
  const { ConformanceWatchlist } = await import('../../src/sections/ConformanceWatchlist.tsx')
  const { Fragment } = reactRoot
  for (const lang of LANGS) {
    const container = win.document.createElement('div')
    win.document.body.appendChild(container)
    const rootEl = createRoot(container)
    await act(async () => {
      rootEl.render(
        createElement(I18nProvider, {
          initial: { lang, t: baseCopy[lang] },
          children: createElement(
            Fragment,
            null,
            createElement(AppOnlyTools),
            createElement(ApprovalEvents),
            createElement(ConformanceWatchlist),
          ),
        }),
      )
      await new Promise((resolve) => setTimeout(resolve, 80))
    })
    for (
      let attempt = 0;
      attempt < 40 &&
      (container.querySelectorAll('[data-watchlist-requirement]').length !== 36 ||
        !container.querySelector('[data-app-only-rule]') ||
        container.querySelectorAll('[data-approval-event]').length !== 2);
      attempt++
    ) {
      await act(async () => {
        await new Promise((resolve) => setTimeout(resolve, 30))
      })
    }
    assert.ok(container.querySelector('#app-only[data-app-only]'), `${lang}: app-only section renders`)
    assert.ok(container.querySelector('#approval-events[data-approval-events]'), `${lang}: approval-events section renders`)
    assert.ok(container.querySelector('#conformance-watchlist[data-conformance-watchlist]'), `${lang}: watchlist section renders`)
    assert.equal(container.querySelectorAll('[data-app-only-host]').length, 3, `${lang}: three app-only host cards`)
    assert.equal(container.querySelectorAll('[data-app-only-matrix-row]').length, 20, `${lang}: 20 host matrix rows`)
    assert.equal(container.querySelectorAll('[data-app-only-refusal]').length, 1, `${lang}: refusal card renders`)
    assert.deepEqual(
      Array.from(container.querySelectorAll('[data-approval-event]')).map((el) => el.getAttribute('data-approval-event')),
      ['approval.requested', 'approval.decided'],
      `${lang}: both approval events render`,
    )
    assert.equal(container.querySelectorAll('[data-approval-field]').length, 9, `${lang}: all 9 approval fields render`)
    assert.equal(container.querySelectorAll('[data-approval-delivery]').length, 3, `${lang}: all three delivery modes render`)
    assert.equal(container.querySelectorAll('[data-approval-filter]').length, 2, `${lang}: both approval filters render`)
    assert.equal(container.querySelectorAll('[data-watchlist-requirement]').length, 36, `${lang}: all 36 watchlist requirements render`)
    assert.equal(container.querySelectorAll('[data-watchlist-stats] li').length, 6, `${lang}: six watchlist stats render`)
    assert.ok(container.querySelectorAll('[data-watchlist-area]').length > 0, `${lang}: watchlist area chips render`)
    assert.ok(container.querySelector('#conformance-watchlist svg'), `${lang}: watchlist bar chart renders`)
    const firstRequirement = container.querySelector('[data-watchlist-requirement="1"]') as HTMLElement | null
    assert.ok(firstRequirement, `${lang}: requirement 1 renders`)
    const firstText = firstRequirement!.textContent ?? ''
    assert.ok(firstText.includes(watch.requirements[0].text), `${lang}: requirement 1 text is quoted`)
    assert.ok(firstText.includes(watch.requirements[0].serverImpact), `${lang}: requirement 1 impact is quoted`)
    assert.ok(firstText.includes(watch.earliestBinding), `${lang}: requirement 1 shows the earliest binding date`)
    const rendered = container.textContent ?? ''
    for (const term of [
      '_meta.ui.visibility', 'APP_ONLY_TOOL', 'UI_HOST_READ_ONLY', 'Claude Code', 'MCP Inspector',
      'approval.requested', 'approval.decided', 'approvalId', 'requestedBy', 'expiresAt', 'decidedAt',
      'events/poll', 'events/stream', 'events/subscribe', 'AGENT_ENV_EVENTS_WEBHOOK_ENABLED=1',
      'SEP-3371', '2027-03-30', '2027-01-08', '36', 'D15',
    ]) {
      assert.ok(rendered.includes(term), `${lang}: rendered feature sections mention ${term}`)
    }
    assert.ok(rendered.includes(featureCopies[lang].appOnly.title), `${lang}: rendered app-only title is localized`)
    assert.ok(rendered.includes(featureCopies[lang].approvalEvents.title), `${lang}: rendered approval events title is localized`)
    assert.ok(rendered.includes(featureCopies[lang].watchlist.title), `${lang}: rendered watchlist title is localized`)
    if (lang !== 'pl') assert.equal(POLISH_ONLY.test(rendered), false, `${lang}: rendered feature sections have no Polish diacritics`)
    await act(async () => { rootEl.unmount() })
    container.remove()
  }

  // Round 37 site: agent skill section. Data comes from
  // src/agent-skill.generated.json generated from the shipped skill files and
  // console/docs/agent-skill.md; copy is complete in six languages and the
  // section renders lazy, accessible content with the real pickup paths.
  const skillData = JSON.parse(await readFile(join(root, 'src', 'agent-skill.generated.json'), 'utf8'))
  assert.equal(skillData.generatedBy, 'scripts/agent-skill-data.mjs')
  assert.deepEqual(skillData.sources, {
    skill: '.agents/skills/mcp-aio/SKILL.md',
    claudeSkill: '.claude/skills/mcp-aio/SKILL.md',
    docs: 'console/docs/agent-skill.md',
    toolsCatalog: 'src/tools-catalog.generated.json',
    profileData: 'src/profile-data.ts',
  })
  assert.equal(skillData.skill.name, 'mcp-aio')
  assert.equal(skillData.skill.identical, true)
  assert.equal(skillData.skill.canonical, '.agents/skills/mcp-aio/SKILL.md')
  assert.equal(skillData.skill.mirror, '.claude/skills/mcp-aio/SKILL.md')
  assert.ok(skillData.skill.lineCount > 0 && skillData.skill.lineCount < skillData.skill.maxLines, 'skill line count stays under the limit')
  assert.equal(skillData.skill.maxLines, 500)
  assert.match(skillData.skill.sha256, /^[0-9a-f]{64}$/)
  assert.equal(skillData.skill.packagePath, 'dist-server/skills/mcp-aio/SKILL.md')
  assert.equal(skillData.server.tools, 400)
  assert.equal(skillData.server.groups, 53)
  assert.equal(skillData.server.profiles, 7)
  assert.equal(skillData.server.defaultProfile, 'gateway')
  assert.equal(skillData.server.gatewayTools, 5)
  assert.deepEqual(skillData.server.profileCounts, { gateway: 5, minimal: 22, coding: 40, orchestrator: 62, research: 181, ops: 232, full: 400 })
  assert.equal(skillData.server.searchTool, 'tool_search')
  assert.equal(skillData.server.describeTool, 'tool_describe')
  assert.equal(skillData.server.dispatchTool, 'tool_dispatch')
  assert.equal(skillData.server.codeModeTool, 'code_mode_exec')
  assert.equal(skillData.server.endpoint, 'https://your-server.example/mcp?profile=gateway')
  assert.equal(skillData.server.stdioCommand, 'node console/dist-server/stdio.mjs --profile gateway')
  assert.deepEqual(skillData.pickup.map((item: any) => item.id), ['agents-folder', 'claude-folder', 'server-resource'])
  assert.deepEqual(skillData.pickup[0], {
    id: 'agents-folder',
    kind: 'folder',
    path: '.agents/skills/mcp-aio/SKILL.md',
    hosts: ['Codex', 'Cursor', 'GitHub Copilot', 'VS Code', 'Gemini CLI', 'OpenCode'],
  })
  assert.deepEqual(skillData.pickup[1], {
    id: 'claude-folder',
    kind: 'folder',
    path: '.claude/skills/mcp-aio/SKILL.md',
    hosts: ['Claude Code'],
    alsoReadBy: ['Cursor'],
  })
  assert.deepEqual(skillData.pickup[2], {
    id: 'server-resource',
    kind: 'resource',
    path: 'skill://mcp-aio/mcp-aio/SKILL.md',
    methods: ['skills/list', 'resources/read'],
  })
  assert.equal(skillData.docs, 'console/docs/agent-skill.md')
  assert.equal(POLISH_RAW.test(JSON.stringify(skillData)), false, 'generated agent skill data has no Polish diacritics')

  const skillGenerator = join(root, 'scripts', 'agent-skill-data.mjs')
  const skillFresh = spawnSync(process.execPath, [skillGenerator, '--check'], { cwd: root, encoding: 'utf8' })
  assert.equal(skillFresh.status, 0, `agent-skill-data --check passes: ${skillFresh.stderr}`)
  assert.match(skillFresh.stdout, /agent-skill-data: .*matches the repository \(mcp-aio skill \d+ lines, 400 tools in 53 groups across 7 profiles, 3 pickup paths\)/)
  const skillDriftDir = await mkdtemp(join(tmpdir(), 'r37-agent-skill-drift-'))
  try {
    const skillInputs = [
      '.agents/skills/mcp-aio/SKILL.md',
      '.claude/skills/mcp-aio/SKILL.md',
      'console/docs/agent-skill.md',
      'src/tools-catalog.generated.json',
      'src/profile-data.ts',
      'src/agent-skill.generated.json',
    ]
    for (const rel of skillInputs) {
      await mkdir(dirname(join(skillDriftDir, rel)), { recursive: true })
      await copyFile(join(root, rel), join(skillDriftDir, rel))
    }
    const skillDriftFresh = spawnSync(process.execPath, [skillGenerator, '--check'], {
      cwd: root,
      encoding: 'utf8',
      env: { ...process.env, MCP_AIO_DIR: skillDriftDir },
    })
    assert.equal(skillDriftFresh.status, 0, `agent-skill generator --check passes in the temporary tree: ${skillDriftFresh.stderr}`)
    const skillDocsPath = join(skillDriftDir, 'console/docs/agent-skill.md')
    const skillDocs = await readFile(skillDocsPath, 'utf8')
    await writeFile(
      skillDocsPath,
      skillDocs.replace('on launch (Codex, Cursor, GitHub Copilot, VS Code, Gemini CLI, OpenCode)', 'on launch (Codex, Cursor)'),
    )
    const docsDriftRun = spawnSync(process.execPath, [skillGenerator, '--check'], {
      cwd: root,
      encoding: 'utf8',
      env: { ...process.env, MCP_AIO_DIR: skillDriftDir },
    })
    assert.notEqual(docsDriftRun.status, 0, 'agent-skill generator --check fails when the pickup hosts change')
    assert.match(docsDriftRun.stderr, /agent-skill-data: .*console\/docs\/agent-skill\.md/, 'generator names the drifted docs page')
    await writeFile(skillDocsPath, skillDocs)
    const skillMirrorPath = join(skillDriftDir, '.claude/skills/mcp-aio/SKILL.md')
    await writeFile(skillMirrorPath, `${await readFile(skillMirrorPath, 'utf8')}\n`)
    const mirrorDriftRun = spawnSync(process.execPath, [skillGenerator, '--check'], {
      cwd: root,
      encoding: 'utf8',
      env: { ...process.env, MCP_AIO_DIR: skillDriftDir },
    })
    assert.notEqual(mirrorDriftRun.status, 0, 'agent-skill generator --check fails when the two skill copies differ')
    assert.match(mirrorDriftRun.stderr, /agent-skill-data: .*\.claude\/skills\/mcp-aio\/SKILL\.md differs/, 'generator names the drifted mirror')
  } finally {
    await rm(skillDriftDir, { recursive: true, force: true })
  }

  assert.ok(packageJson.scripts.build.includes('node scripts/agent-skill-data.mjs'), 'site build regenerates agent skill data before build-id')
  assert.ok(packageJson.scripts.build.indexOf('agent-skill-data.mjs') < packageJson.scripts.build.indexOf('build-id.mjs'), 'agent skill data runs before the build-id check')
  assert.ok(verifyGenerated.includes("id: 'site-agent-skill'"), 'verify:generated includes the agent skill gate')
  assert.ok(verifyGenerated.includes("artifact: 'src/agent-skill.generated.json'"), 'verify:generated names agent-skill.generated.json')
  assert.ok(verifyGenerated.includes("command: 'node scripts/agent-skill-data.mjs --check'"), 'verify:generated runs the agent skill generator check')
  assert.ok(homeSource.includes("deferred('agent-skill'"), 'Home lazy-loads agent-skill')
  assert.ok(homeSource.includes("import('../sections/AgentSkill')"), 'Home imports AgentSkill on demand')
  assert.ok(homeSource.includes("'agent-skill': LazyAgentSkill"), 'Home renders agent-skill')
  assert.ok(layoutsSource.includes("s('agent-skill', 'AgentSkill'"), 'layouts metadata includes agent-skill')
  assert.ok(!homeSource.includes('import { AgentSkill }'), 'AgentSkill is not a static import')
  assert.ok(pos('agent-skill') > pos('app-only') && pos('agent-skill') < pos('whats-new'), 'agent-skill sits after app-only before whats-new')
  const agentSkillSource = await readFile(join(root, 'src', 'sections', 'AgentSkill.tsx'), 'utf8')
  assert.equal(POLISH_RAW.test(agentSkillSource), false, 'agent skill section source has no Polish diacritics')
  assert.ok(agentSkillSource.includes("from '../agent-skill.generated.json'"), 'AgentSkill reads the generated skill data')
  assert.ok(agentSkillSource.includes('useLazyCopy'), 'AgentSkill uses six-language lazy copy')
  assert.ok(agentSkillSource.includes('aria-labelledby='), 'AgentSkill has an accessible section heading')
  assert.ok(agentSkillSource.includes('data-agent-skill-pickup=') && agentSkillSource.includes('data-agent-skill-path='))
  assert.ok(agentSkillSource.includes('data-agent-skill-host=') && agentSkillSource.includes('data-agent-skill-method='))
  assert.ok(agentSkillSource.includes('data-agent-skill-docs') && agentSkillSource.includes('DATA.docs'), 'AgentSkill links the docs page')
  assert.ok(agentSkillSource.includes('DATA.skill.packagePath') && agentSkillSource.includes('DATA.server.endpoint'))
  assert.ok(lazyEnSource.includes("agentSkill: (typeof lazyEn)['agentSkill']"), 'LazyCopy type includes agentSkill')

  const skillCopies: Record<string, any> = {}
  for (const code of LANGS) skillCopies[code] = (await lazyFor(code)).agentSkill
  assert.ok(skillCopies.en, 'English lazy copy has agentSkill')
  const skillShape = featureShape(skillCopies.en)
  for (const code of LANGS) {
    const copy = skillCopies[code]
    assert.ok(copy, `${code} lazy copy has agentSkill`)
    assert.deepEqual(featureShape(copy), skillShape, `${code} agentSkill copy has the same shape as EN`)
    assert.ok(typeof copy.title === 'string' && copy.title.trim().length > 0, `${code} agentSkill title is present`)
    assert.ok(typeof copy.eyebrow === 'string' && copy.eyebrow.trim().length > 0, `${code} agentSkill eyebrow is present`)
    if (code !== 'en') assert.notEqual(copy.title, skillCopies.en.title, `${code} agentSkill title is translated`)
    const skillText = [
      JSON.stringify(copy),
      copy.sub(skillData.server.tools, skillData.server.groups, skillData.server.profiles, skillData.server.gatewayTools, skillData.server.defaultProfile),
      copy.pathsIntro(skillData.pickup.length, 7),
      copy.packageNote(skillData.skill.packagePath),
    ].join(' ')
    for (const term of [
      'tool_search', 'tool_describe', 'tool_dispatch', 'code_mode_exec', 'gateway', 'AENV_TOKEN',
      'skills/list', 'resources/read', 'Skills over MCP', '400', '53', '7', '5',
      'dist-server/skills/mcp-aio/SKILL.md',
    ]) {
      assert.ok(skillText.includes(term), `${code} agent skill copy keeps ${term}`)
    }
    if (code !== 'pl') {
      assert.equal(POLISH_ONLY.test(skillText), false, `${code} agent skill copy has no Polish-only diacritics`)
    }
  }

  const { AgentSkill } = await import('../../src/sections/AgentSkill.tsx')
  for (const lang of LANGS) {
    const container = win.document.createElement('div')
    win.document.body.appendChild(container)
    const rootEl = createRoot(container)
    await act(async () => {
      rootEl.render(
        createElement(I18nProvider, {
          initial: { lang, t: baseCopy[lang] },
          children: createElement(AgentSkill),
        }),
      )
      await new Promise((resolve) => setTimeout(resolve, 80))
    })
    for (
      let attempt = 0;
      attempt < 40 &&
      (container.querySelectorAll('[data-agent-skill-pickup]').length !== 3 ||
        !container.querySelector('[data-agent-skill-point]'));
      attempt++
    ) {
      await act(async () => {
        await new Promise((resolve) => setTimeout(resolve, 30))
      })
    }
    assert.ok(container.querySelector('#agent-skill[data-agent-skill]'), `${lang}: agent-skill section renders`)
    assert.equal(container.querySelectorAll('[data-agent-skill-point]').length, 3, `${lang}: three learn points render`)
    assert.equal(container.querySelectorAll('[data-agent-skill-pickup]').length, 3, `${lang}: three pickup paths render`)
    assert.deepEqual(
      Array.from(container.querySelectorAll('[data-agent-skill-path]')).map((el) => el.getAttribute('data-agent-skill-path')),
      ['.agents/skills/mcp-aio/SKILL.md', '.claude/skills/mcp-aio/SKILL.md', 'skill://mcp-aio/mcp-aio/SKILL.md'],
      `${lang}: real pickup paths render in order`,
    )
    assert.equal(container.querySelectorAll('[data-agent-skill-host]').length, 7, `${lang}: seven host chips render`)
    assert.equal(container.querySelectorAll('[data-agent-skill-method]').length, 2, `${lang}: both server methods render`)
    assert.equal(container.querySelector('[data-agent-skill-default-profile]')?.textContent, 'gateway', `${lang}: default profile renders`)
    assert.equal(container.querySelector('[data-agent-skill-endpoint]')?.textContent, skillData.server.endpoint, `${lang}: hosted endpoint renders`)
    assert.equal(container.querySelector('[data-agent-skill-stdio]')?.textContent, skillData.server.stdioCommand, `${lang}: local stdio command renders`)
    assert.equal(
      container.querySelector('[data-agent-skill-docs]')?.getAttribute('href'),
      'https://github.com/LukaszZAtos/mcp-aio/blob/main/console/docs/agent-skill.md',
      `${lang}: docs page link renders`,
    )
    const skillRendered = container.textContent ?? ''
    for (const term of [
      'tool_search', 'tool_describe', 'tool_dispatch', 'code_mode_exec', 'gateway', 'AENV_TOKEN',
      'skills/list', 'resources/read', '.agents/skills/mcp-aio/SKILL.md', '.claude/skills/mcp-aio/SKILL.md',
      'skill://mcp-aio/mcp-aio/SKILL.md', 'Codex', 'Claude Code', 'Cursor', 'dist-server/skills/mcp-aio/SKILL.md',
      'console/docs/agent-skill.md', '400', '53', '7',
    ]) {
      assert.ok(skillRendered.includes(term), `${lang}: rendered agent skill section mentions ${term}`)
    }
    assert.ok(skillRendered.includes(skillCopies[lang].title), `${lang}: rendered agent skill title is localized`)
    assert.ok(skillRendered.includes(skillCopies[lang].honestTitle), `${lang}: rendered agent skill honesty title is localized`)
    if (lang !== 'pl') assert.equal(POLISH_ONLY.test(skillRendered), false, `${lang}: rendered agent skill section has no Polish-only diacritics`)
    await act(async () => { rootEl.unmount() })
    container.remove()
  }

  // Round 38 site: automatic updates and self-recovery section. Data comes from
  // src/auto-update.generated.json generated from console/docs/auto-update.md and
  // console/src/server/auto-update.ts; copy is complete in six languages and the
  // section renders lazy, accessible content with real limits.
  const updateData = JSON.parse(await readFile(join(root, 'src', 'auto-update.generated.json'), 'utf8'))
  assert.equal(updateData.generatedBy, 'scripts/auto-update-data.mjs')
  assert.deepEqual(updateData.sources, {
    docs: 'console/docs/auto-update.md',
    code: 'console/src/server/auto-update.ts',
    keys: 'release-public-keys.json',
    distribution: 'docs/distribution.md',
    locale: 'console/src/lib/locales/en.ts',
  })
  assert.deepEqual(updateData.repo, { owner: 'LukaszZAtos', name: 'mcp-aio', full: 'LukaszZAtos/mcp-aio', branch: 'main' })
  assert.deepEqual(updateData.defaults, {
    enabled: true,
    env: 'AGENT_ENV_AUTO_UPDATE',
    enabledValue: '1',
    disabledValues: ['0', 'false', 'off', 'no'],
    intervalHours: 12,
    intervalEnv: 'AGENT_ENV_AUTO_UPDATE_INTERVAL_HOURS',
    maxIntervalHours: 720,
    firstCheckSeconds: 60,
    dir: '$AGENT_ENV_HOME/auto-update',
    dirEnv: 'AGENT_ENV_AUTO_UPDATE_DIR',
    branchEnv: 'AGENT_ENV_AUTO_UPDATE_BRANCH',
  })
  assert.deepEqual(updateData.cycle, {
    maxAttempts: 3,
    download: { protocol: 'HTTPS', tarballUrl: 'https://codeload.github.com/LukaszZAtos/mcp-aio/tar.gz/<sha>' },
    buildCommands: ['npm ci --include=dev --no-audit --no-fund', 'npm run build'],
    healthPath: '/api/health',
    healthBody: '{"ok": true}',
    watchTool: 'task_list',
    watchProfile: 'full',
    postSwitchWindowSeconds: 10,
    restartExitCode: 75,
  })
  assert.deepEqual(updateData.recovery, { refusalSuffix: '; old version kept' })
  assert.deepEqual(updateData.watchdog, {
    intervalMs: 120000,
    intervalMinutes: 2,
    maxRestarts: 2,
    backoffSeconds: 15,
    probeTimeoutSeconds: 10,
    constants: [
      'AUTO_UPDATE_WATCHDOG_INTERVAL_MS',
      'AUTO_UPDATE_WATCHDOG_MAX_RESTARTS',
      'AUTO_UPDATE_WATCHDOG_BACKOFF_MS',
      'AUTO_UPDATE_WATCHDOG_PROBE_TIMEOUT_MS',
    ],
  })
  assert.deepEqual(updateData.commands, {
    status: 'mcp-aio update --status',
    rollback: 'mcp-aio update --rollback',
    statusPath: '/api/system/auto-update',
    statusScope: 'admin',
  })
  assert.deepEqual(updateData.console, { settings: 'Settings', section: 'Automatic updates' })
  assert.deepEqual(updateData.security, {
    keysSource: 'release-public-keys.json',
    trustedKeys: 0,
    signedManifestActive: false,
    unknownKeyCode: 'MANIFEST_KEY_UNKNOWN',
    manifestOnMain: false,
  })
  assert.deepEqual(updateData.npm, { published: false, source: 'docs/distribution.md' })
  assert.deepEqual(updateData.scope, { appliesTo: ['console', '/mcp'] })
  assert.equal(updateData.docs, 'console/docs/auto-update.md')
  assert.equal(POLISH_RAW.test(JSON.stringify(updateData)), false, 'generated auto-update data has no Polish diacritics')

  const updateGenerator = join(root, 'scripts', 'auto-update-data.mjs')
  const updateFresh = spawnSync(process.execPath, [updateGenerator, '--check'], { cwd: root, encoding: 'utf8' })
  assert.equal(updateFresh.status, 0, `auto-update-data --check passes: ${updateFresh.stderr}`)
  assert.match(updateFresh.stdout, /auto-update-data: .*matches the repository \(12 h interval, 3 attempts, 2 min watchdog with 2 restarts, 0 trusted keys, npm published=false\)/)
  const updateDriftDir = await mkdtemp(join(tmpdir(), 'r38-auto-update-drift-'))
  try {
    const updateInputs = [
      'console/docs/auto-update.md',
      'console/src/server/auto-update.ts',
      'console/src/server/auto-update-config.ts',
      'release-public-keys.json',
      'docs/distribution.md',
      'console/src/lib/locales/en.ts',
      'src/auto-update.generated.json',
    ]
    for (const rel of updateInputs) {
      await mkdir(dirname(join(updateDriftDir, rel)), { recursive: true })
      await copyFile(join(root, rel), join(updateDriftDir, rel))
    }
    const updateDriftFresh = spawnSync(process.execPath, [updateGenerator, '--check'], {
      cwd: root,
      encoding: 'utf8',
      env: { ...process.env, MCP_AIO_DIR: updateDriftDir },
    })
    assert.equal(updateDriftFresh.status, 0, `auto-update generator --check passes in the temporary tree: ${updateDriftFresh.stderr}`)
    const updateCodePath = join(updateDriftDir, 'console/src/server/auto-update.ts')
    const updateCode = await readFile(updateCodePath, 'utf8')
    await writeFile(updateCodePath, updateCode.replace('export const AUTO_UPDATE_WATCHDOG_MAX_RESTARTS = 2', 'export const AUTO_UPDATE_WATCHDOG_MAX_RESTARTS = 3'))
    const restartsDriftRun = spawnSync(process.execPath, [updateGenerator, '--check'], {
      cwd: root,
      encoding: 'utf8',
      env: { ...process.env, MCP_AIO_DIR: updateDriftDir },
    })
    assert.notEqual(restartsDriftRun.status, 0, 'auto-update generator --check fails when the watchdog restart limit changes')
    assert.match(restartsDriftRun.stderr, /auto-update-data: .*console\/src\/server\/auto-update\.ts/, 'generator names the drifted code file')
    await writeFile(updateCodePath, updateCode)
    const updateKeysPath = join(updateDriftDir, 'release-public-keys.json')
    await writeFile(updateKeysPath, JSON.stringify({ keys: [{ keyId: 'prod-1', status: 'active' }], schemaVersion: 1 }))
    const keysDriftRun = spawnSync(process.execPath, [updateGenerator, '--check'], {
      cwd: root,
      encoding: 'utf8',
      env: { ...process.env, MCP_AIO_DIR: updateDriftDir },
    })
    assert.notEqual(keysDriftRun.status, 0, 'auto-update generator --check fails when a trusted release key is added')
    assert.match(keysDriftRun.stderr, /auto-update-data: .*release-public-keys\.json: now has 1 trusted key/, 'generator names the filled key registry')
  } finally {
    await rm(updateDriftDir, { recursive: true, force: true })
  }

  assert.ok(packageJson.scripts.build.includes('node scripts/auto-update-data.mjs'), 'site build regenerates auto-update data before build-id')
  assert.ok(packageJson.scripts.build.indexOf('auto-update-data.mjs') < packageJson.scripts.build.indexOf('build-id.mjs'), 'auto-update data runs before the build-id check')
  assert.ok(verifyGenerated.includes("id: 'site-auto-update'"), 'verify:generated includes the auto-update gate')
  assert.ok(verifyGenerated.includes("artifact: 'src/auto-update.generated.json'"), 'verify:generated names auto-update.generated.json')
  assert.ok(verifyGenerated.includes("command: 'node scripts/auto-update-data.mjs --check'"), 'verify:generated runs the auto-update generator check')
  assert.ok(homeSource.includes("deferred('auto-update'"), 'Home lazy-loads auto-update')
  assert.ok(homeSource.includes("import('../sections/AutoUpdate')"), 'Home imports AutoUpdate on demand')
  assert.ok(homeSource.includes("'auto-update': LazyAutoUpdate"), 'Home renders auto-update')
  assert.ok(layoutsSource.includes("s('auto-update', 'AutoUpdate', 'duo', 'tall'"), 'layouts metadata includes auto-update as a duo tall section')
  assert.ok(!homeSource.includes('import { AutoUpdate }'), 'AutoUpdate is not a static import')
  assert.ok(pos('auto-update') > pos('agent-skill') && pos('auto-update') < pos('whats-new'), 'auto-update sits after agent-skill before whats-new')
  const navSource = await readFile(join(root, 'src', 'sections', 'Nav.tsx'), 'utf8')
  assert.ok(navSource.includes('const SECTION_IDS = [') && navSource.includes("'auto-update'"), 'Nav tracks the auto-update section')
  const autoUpdateSource = await readFile(join(root, 'src', 'sections', 'AutoUpdate.tsx'), 'utf8')
  assert.equal(POLISH_RAW.test(autoUpdateSource), false, 'auto-update section source has no Polish diacritics')
  assert.ok(autoUpdateSource.includes("from '../auto-update.generated.json'"), 'AutoUpdate reads the generated update data')
  assert.ok(autoUpdateSource.includes('useLazyCopy'), 'AutoUpdate uses six-language lazy copy')
  assert.ok(autoUpdateSource.includes('aria-labelledby='), 'AutoUpdate has an accessible section heading')
  assert.ok(autoUpdateSource.includes('data-auto-update-step=') && autoUpdateSource.includes('data-auto-update-env='))
  assert.ok(autoUpdateSource.includes('data-auto-update-refusal') && autoUpdateSource.includes('DATA.recovery.refusalSuffix'))
  assert.ok(autoUpdateSource.includes('data-auto-update-watchdog') && autoUpdateSource.includes('data-auto-update-commands'))
  assert.ok(autoUpdateSource.includes('data-auto-update-command=') && autoUpdateSource.includes('data-auto-update-endpoint'))
  assert.ok(autoUpdateSource.includes('data-auto-update-limit=') && autoUpdateSource.includes('DATA.security.keysSource'))
  assert.ok(autoUpdateSource.includes('data-auto-update-docs') && autoUpdateSource.includes('DATA.docs'), 'AutoUpdate links the docs page')
  assert.ok(lazyEnSource.includes("autoUpdate: (typeof lazyEn)['autoUpdate']"), 'LazyCopy type includes autoUpdate')

  const updateCopies: Record<string, any> = {}
  for (const code of LANGS) updateCopies[code] = (await lazyFor(code)).autoUpdate
  assert.ok(updateCopies.en, 'English lazy copy has autoUpdate')
  const updateShape = featureShape(updateCopies.en)
  for (const code of LANGS) {
    const copy = updateCopies[code]
    assert.ok(copy, `${code} lazy copy has autoUpdate`)
    assert.deepEqual(featureShape(copy), updateShape, `${code} autoUpdate copy has the same shape as EN`)
    assert.ok(typeof copy.title === 'string' && copy.title.trim().length > 0, `${code} autoUpdate title is present`)
    assert.ok(typeof copy.eyebrow === 'string' && copy.eyebrow.trim().length > 0, `${code} autoUpdate eyebrow is present`)
    assert.equal(copy.steps.length, 5, `${code} autoUpdate has five cycle steps`)
    assert.deepEqual(copy.limits.map((limit: any) => limit.id), ['signing', 'npm', 'scope'], `${code} autoUpdate lists all three limits`)
    if (code !== 'en') assert.notEqual(copy.title, updateCopies.en.title, `${code} autoUpdate title is translated`)
    const updateText = [
      JSON.stringify(copy),
      copy.sub(updateData.repo.full, updateData.repo.branch, updateData.defaults.intervalHours, updateData.defaults.firstCheckSeconds),
      copy.cycleIntro(updateData.cycle.maxAttempts),
      copy.watchdogBody(updateData.watchdog.intervalMinutes, updateData.watchdog.backoffSeconds, updateData.watchdog.probeTimeoutSeconds, updateData.watchdog.maxRestarts),
      copy.consoleNote(updateData.commands.statusPath, updateData.commands.statusScope),
      copy.limits[0].body(updateData.security.keysSource, updateData.security.unknownKeyCode),
    ].join(' ')
    for (const term of [
      'HTTPS', 'task_list', '/api/health', 'MCP', '/mcp', '/api/system/auto-update',
      'MANIFEST_KEY_UNKNOWN', 'release-public-keys.json', 'npm', '12', '60', '3', '2', '15', '10',
    ]) {
      assert.ok(updateText.includes(term), `${code} auto-update copy keeps ${term}`)
    }
    if (code !== 'pl') {
      assert.equal(POLISH_ONLY.test(updateText), false, `${code} auto-update copy has no Polish-only diacritics`)
    }
  }
  const navCopy: Record<string, any> = {}
  for (const code of LANGS) {
    const mod = (await import(`../../src/i18n/${code}.ts`)) as Record<string, any>
    navCopy[code] = mod[code].nav.items
    const ids = navCopy[code].map((item: any) => item.id)
    assert.ok(ids.includes('auto-update'), `${code} nav includes auto-update`)
    assert.ok(ids.indexOf('auto-update') < ids.indexOf('whats-new'), `${code} nav places auto-update before whats-new`)
    if (code !== 'en') {
      const label = navCopy[code].find((item: any) => item.id === 'auto-update').label
      assert.notEqual(label, navCopy.en.find((item: any) => item.id === 'auto-update').label, `${code} nav label is translated`)
    }
  }

  const { AutoUpdate } = await import('../../src/sections/AutoUpdate.tsx')
  for (const lang of LANGS) {
    const container = win.document.createElement('div')
    win.document.body.appendChild(container)
    const rootEl = createRoot(container)
    await act(async () => {
      rootEl.render(
        createElement(I18nProvider, {
          initial: { lang, t: baseCopy[lang] },
          children: createElement(AutoUpdate),
        }),
      )
      await new Promise((resolve) => setTimeout(resolve, 80))
    })
    for (
      let attempt = 0;
      attempt < 40 &&
      (container.querySelectorAll('[data-auto-update-step]').length !== 5 || !container.querySelector('[data-auto-update-limit]'));
      attempt++
    ) {
      await act(async () => {
        await new Promise((resolve) => setTimeout(resolve, 30))
      })
    }
    assert.ok(container.querySelector('#auto-update[data-auto-update]'), `${lang}: auto-update section renders`)
    assert.equal(container.querySelectorAll('[data-auto-update-step]').length, 5, `${lang}: five cycle steps render`)
    assert.equal(container.querySelectorAll('[data-auto-update-env]').length, 4, `${lang}: four default env rows render`)
    assert.deepEqual(
      Array.from(container.querySelectorAll('[data-auto-update-env]')).map((el) => el.getAttribute('data-auto-update-env')),
      [
        'AGENT_ENV_AUTO_UPDATE=1',
        'AGENT_ENV_AUTO_UPDATE_INTERVAL_HOURS=12',
        'AGENT_ENV_AUTO_UPDATE_DIR=$AGENT_ENV_HOME/auto-update',
        'AGENT_ENV_AUTO_UPDATE_BRANCH=main',
      ],
      `${lang}: default config rows render in order`,
    )
    assert.equal(container.querySelector('[data-auto-update-refusal]')?.textContent, '<reason>; old version kept', `${lang}: refusal line renders`)
    assert.equal(container.querySelectorAll('[data-auto-update-command]').length, 2, `${lang}: both update commands render`)
    assert.deepEqual(
      Array.from(container.querySelectorAll('[data-auto-update-command]')).map((el) => el.getAttribute('data-auto-update-command')),
      ['mcp-aio update --status', 'mcp-aio update --rollback'],
      `${lang}: status and rollback commands render`,
    )
    assert.equal(container.querySelector('[data-auto-update-endpoint]')?.textContent, 'GET /api/system/auto-update', `${lang}: status endpoint renders`)
    assert.deepEqual(
      Array.from(container.querySelectorAll('[data-auto-update-limit]')).map((el) => el.getAttribute('data-auto-update-limit')),
      ['signing', 'npm', 'scope'],
      `${lang}: all three limits render`,
    )
    assert.equal(
      container.querySelector('[data-auto-update-docs]')?.getAttribute('href'),
      'https://github.com/LukaszZAtos/mcp-aio/blob/main/console/docs/auto-update.md',
      `${lang}: docs page link renders`,
    )
    const updateRendered = container.textContent ?? ''
    for (const term of [
      'LukaszZAtos/mcp-aio', 'main', '12 h', '60 s', 'AGENT_ENV_AUTO_UPDATE=1',
      'npm ci --include=dev --no-audit --no-fund', 'npm run build', '/api/health', '{"ok": true}',
      'task_list', '/mcp?profile=full', '10 s', '75', '<reason>; old version kept',
      'GET /api/system/auto-update', 'mcp-aio update --status', 'mcp-aio update --rollback',
      'release-public-keys.json', 'MANIFEST_KEY_UNKNOWN', 'console/docs/auto-update.md',
    ]) {
      assert.ok(updateRendered.includes(term), `${lang}: rendered auto-update section mentions ${term}`)
    }
    assert.ok(updateRendered.includes(updateCopies[lang].title), `${lang}: rendered auto-update title is localized`)
    assert.ok(updateRendered.includes(updateCopies[lang].limitsTitle), `${lang}: rendered auto-update limits title is localized`)
    assert.ok(updateRendered.includes(updateCopies[lang].limits[0].title), `${lang}: rendered signing limit is visible`)
    assert.ok(updateRendered.includes(updateCopies[lang].limits[1].title), `${lang}: rendered npm limit is visible`)
    assert.ok(updateRendered.includes(`${updateCopies[lang].exitLabel} 75`), `${lang}: localized exit code chip renders`)
    if (lang !== 'pl') assert.equal(POLISH_ONLY.test(updateRendered), false, `${lang}: rendered auto-update section has no Polish-only diacritics`)
    await act(async () => { rootEl.unmount() })
    container.remove()
  }

  // Round 39 site: "Connected but no tools" troubleshooting section. Data comes
  // from src/troubleshooting.generated.json generated from the R426 checklist in
  // console/docs/self-setup.md and the gateway profile tools in
  // console/agent-env-mcp-server/src/tools/env.ts; copy is complete in six
  // languages and the section renders lazy, accessible content.
  const troubleshootingData = JSON.parse(await readFile(join(root, 'src', 'troubleshooting.generated.json'), 'utf8'))
  assert.equal(troubleshootingData.generatedBy, 'scripts/troubleshooting-data.mjs')
  assert.deepEqual(troubleshootingData.sources, {
    docs: 'console/docs/self-setup.md',
    code: 'console/agent-env-mcp-server/src/tools/env.ts',
  })
  assert.equal(troubleshootingData.docs, 'console/docs/self-setup.md')
  assert.equal(troubleshootingData.heading, 'Connected but no tools: troubleshooting checklist (R426, read 2026-12-21)')
  assert.deepEqual(troubleshootingData.causes.map((cause: any) => cause.id), [
    'lazy-auth',
    'initialized-202',
    'cached-list',
    'schema',
    'long-list',
  ])
  assert.equal(troubleshootingData.causes.length, 5)
  assert.ok(troubleshootingData.causes.every((cause: any) => typeof cause.docLead === 'string' && cause.docLead.length > 0))
  assert.deepEqual(troubleshootingData.gateway, {
    profile: 'gateway',
    url: 'https://your-server.example/mcp?profile=gateway',
    tools: ['tool_search', 'tool_describe', 'tool_dispatch', 'code_mode_exec', 'submit_feedback'],
    toolCount: 5,
    fullProfileTools: 400,
  })
  assert.deepEqual(troubleshootingData.doctor, {
    checks: ['config', 'token', 'reachability', 'tools/list count'],
    cannotSee: ['host-side caching', 'schema validation', 'truncation'],
  })
  assert.equal(POLISH_RAW.test(JSON.stringify(troubleshootingData)), false, 'generated troubleshooting data has no Polish diacritics')

  const troubleshootingGenerator = join(root, 'scripts', 'troubleshooting-data.mjs')
  const troubleshootingFresh = spawnSync(process.execPath, [troubleshootingGenerator, '--check'], { cwd: root, encoding: 'utf8' })
  assert.equal(troubleshootingFresh.status, 0, `troubleshooting-data --check passes: ${troubleshootingFresh.stderr}`)
  assert.match(troubleshootingFresh.stdout, /troubleshooting-data: .*matches the repository \(5 causes, 5 gateway tools \(tool_search, tool_describe, tool_dispatch, code_mode_exec, submit_feedback\), 400 full-profile tools\)/)
  const troubleshootingDriftDir = await mkdtemp(join(tmpdir(), 'r39-troubleshooting-drift-'))
  try {
    const troubleshootingInputs = [
      'console/docs/self-setup.md',
      'console/agent-env-mcp-server/src/tools/env.ts',
      'src/troubleshooting.generated.json',
    ]
    for (const rel of troubleshootingInputs) {
      await mkdir(dirname(join(troubleshootingDriftDir, rel)), { recursive: true })
      await copyFile(join(root, rel), join(troubleshootingDriftDir, rel))
    }
    const troubleshootingDriftFresh = spawnSync(process.execPath, [troubleshootingGenerator, '--check'], {
      cwd: root,
      encoding: 'utf8',
      env: { ...process.env, MCP_AIO_DIR: troubleshootingDriftDir },
    })
    assert.equal(troubleshootingDriftFresh.status, 0, `troubleshooting generator --check passes in the temporary tree: ${troubleshootingDriftFresh.stderr}`)
    const selfSetupPath = join(troubleshootingDriftDir, 'console/docs/self-setup.md')
    const selfSetupOriginal = await readFile(selfSetupPath, 'utf8')
    const withoutCause = selfSetupOriginal.replace(/4\. \*\*A tool schema the client rejects\.\*\*[\s\S]*?(?=5\. \*\*A host that truncates)/, '')
    assert.notEqual(withoutCause, selfSetupOriginal, 'the negative test removes cause 4 from the copied checklist')
    await writeFile(selfSetupPath, withoutCause)
    const missingCauseRun = spawnSync(process.execPath, [troubleshootingGenerator, '--check'], {
      cwd: root,
      encoding: 'utf8',
      env: { ...process.env, MCP_AIO_DIR: troubleshootingDriftDir },
    })
    assert.notEqual(missingCauseRun.status, 0, 'troubleshooting generator --check fails when a cause is removed from the doc')
    assert.match(missingCauseRun.stderr, /troubleshooting-data: .*expected 5 numbered causes in the checklist, found 4/, 'generator names the missing cause')
    const withoutGatewayTool = selfSetupOriginal.replace(/\s+and `submit_feedback` as the fifth tool/, '')
    assert.notEqual(withoutGatewayTool, selfSetupOriginal, 'the negative test removes a gateway tool from the copied checklist')
    await writeFile(selfSetupPath, withoutGatewayTool)
    const missingToolRun = spawnSync(process.execPath, [troubleshootingGenerator, '--check'], {
      cwd: root,
      encoding: 'utf8',
      env: { ...process.env, MCP_AIO_DIR: troubleshootingDriftDir },
    })
    assert.notEqual(missingToolRun.status, 0, 'troubleshooting generator --check fails when a gateway tool is removed from the doc')
    assert.match(missingToolRun.stderr, /troubleshooting-data: .*checklist gateway tool list has 4 tool\(s\)/, 'generator names the missing gateway tool list')
  } finally {
    await rm(troubleshootingDriftDir, { recursive: true, force: true })
  }

  assert.ok(packageJson.scripts.build.includes('node scripts/troubleshooting-data.mjs'), 'site build regenerates troubleshooting data before build-id')
  assert.ok(packageJson.scripts.build.indexOf('troubleshooting-data.mjs') > packageJson.scripts.build.indexOf('auto-update-data.mjs'), 'troubleshooting data runs after auto-update data')
  assert.ok(packageJson.scripts.build.indexOf('troubleshooting-data.mjs') < packageJson.scripts.build.indexOf('build-id.mjs'), 'troubleshooting data runs before the build-id check')
  assert.ok(verifyGenerated.includes("id: 'site-troubleshooting'"), 'verify:generated includes the troubleshooting gate')
  assert.ok(verifyGenerated.includes("artifact: 'src/troubleshooting.generated.json'"), 'verify:generated names troubleshooting.generated.json')
  assert.ok(verifyGenerated.includes("command: 'node scripts/troubleshooting-data.mjs --check'"), 'verify:generated runs the troubleshooting generator check')
  assert.ok(homeSource.includes("deferred('troubleshooting'"), 'Home lazy-loads troubleshooting')
  assert.ok(homeSource.includes("import('../sections/Troubleshooting')"), 'Home imports Troubleshooting on demand')
  assert.ok(homeSource.includes('troubleshooting: LazyTroubleshooting'), 'Home renders troubleshooting')
  assert.ok(layoutsSource.includes("s('troubleshooting', 'Troubleshooting', 'duo', 'tall'"), 'layouts metadata includes troubleshooting as a duo tall section')
  assert.ok(!homeSource.includes('import { Troubleshooting }'), 'Troubleshooting is not a static import')
  assert.ok(pos('troubleshooting') > pos('auto-update') && pos('troubleshooting') < pos('whats-new'), 'troubleshooting sits after auto-update before whats-new')
  const troubleshootingNavSource = await readFile(join(root, 'src', 'sections', 'Nav.tsx'), 'utf8')
  assert.ok(troubleshootingNavSource.includes('const SECTION_IDS = [') && troubleshootingNavSource.includes("'troubleshooting'"), 'Nav tracks the troubleshooting section')
  const troubleshootingSource = await readFile(join(root, 'src', 'sections', 'Troubleshooting.tsx'), 'utf8')
  assert.equal(POLISH_RAW.test(troubleshootingSource), false, 'troubleshooting section source has no Polish diacritics')
  assert.ok(troubleshootingSource.includes("from '../troubleshooting.generated.json'"), 'Troubleshooting reads the generated troubleshooting data')
  assert.ok(troubleshootingSource.includes('useLazyCopy'), 'Troubleshooting uses six-language lazy copy')
  assert.ok(troubleshootingSource.includes('aria-labelledby='), 'Troubleshooting has an accessible section heading')
  assert.ok(troubleshootingSource.includes('data-troubleshooting-cause=') && troubleshootingSource.includes('data-troubleshooting-tool='))
  assert.ok(troubleshootingSource.includes('data-troubleshooting-profile-url') && troubleshootingSource.includes('DATA.gateway.url'))
  assert.ok(troubleshootingSource.includes('data-troubleshooting-doctor') && troubleshootingSource.includes('data-troubleshooting-gateway'))
  assert.ok(troubleshootingSource.includes('data-troubleshooting-docs') && troubleshootingSource.includes('DATA.docs'), 'Troubleshooting links the setup docs')
  assert.ok(lazyEnSource.includes("troubleshooting: (typeof lazyEn)['troubleshooting']"), 'LazyCopy type includes troubleshooting')

  const troubleshootingCopies: Record<string, any> = {}
  for (const code of LANGS) troubleshootingCopies[code] = (await lazyFor(code)).troubleshooting
  assert.ok(troubleshootingCopies.en, 'English lazy copy has troubleshooting')
  const troubleshootingShape = featureShape(troubleshootingCopies.en)
  for (const code of LANGS) {
    const copy = troubleshootingCopies[code]
    assert.ok(copy, `${code} lazy copy has troubleshooting`)
    assert.deepEqual(featureShape(copy), troubleshootingShape, `${code} troubleshooting copy has the same shape as EN`)
    assert.ok(typeof copy.title === 'string' && copy.title.trim().length > 0, `${code} troubleshooting title is present`)
    assert.ok(typeof copy.eyebrow === 'string' && copy.eyebrow.trim().length > 0, `${code} troubleshooting eyebrow is present`)
    assert.equal(copy.causes.length, 5, `${code} troubleshooting has five causes`)
    assert.deepEqual(copy.causes.map((cause: any) => cause.id), troubleshootingData.causes.map((cause: any) => cause.id), `${code} troubleshooting cause ids match the data`)
    assert.deepEqual(copy.causes.map((cause: any) => cause.title), copy.causes.map((cause: any) => cause.title), `${code} troubleshooting cause titles are present`)
    assert.ok(copy.causes.every((cause: any) => typeof cause.title === 'string' && cause.title.trim().length > 0 && typeof cause.check === 'string' && cause.check.trim().length > 0 && typeof cause.fix === 'string' && cause.fix.trim().length > 0), `${code} every cause has a title, a check and a fix`)
    if (code !== 'en') assert.notEqual(copy.title, troubleshootingCopies.en.title, `${code} troubleshooting title is translated`)
    const troubleshootingText = [
      JSON.stringify(copy),
      copy.sub(troubleshootingData.gateway.toolCount),
      copy.gatewayBody(troubleshootingData.gateway.fullProfileTools, troubleshootingData.gateway.toolCount),
    ].join(' ')
    for (const term of [
      '401', '202', 'WWW-Authenticate', '/.well-known/oauth-protected-resource', 'Authorization: Bearer <token>',
      'initialize', 'notifications/initialized', 'notifications/tools/list_changed', 'gateway', '?profile=gateway',
      'tools/list', '400', '5', 'doctor',
    ]) {
      assert.ok(troubleshootingText.includes(term), `${code} troubleshooting copy keeps ${term}`)
    }
    assert.equal(/\bthree tools?\b|\b3 tools?\b/i.test(troubleshootingText), false, `${code} troubleshooting copy never says three tools`)
    if (code !== 'pl') {
      assert.equal(POLISH_ONLY.test(troubleshootingText), false, `${code} troubleshooting copy has no Polish-only diacritics`)
    }
  }
  const r39LazyPlSource = await readFile(join(root, 'src', 'i18n', 'copy', 'lazy-pl.ts'), 'utf8')
  const r39PlTroubleshootingSource = r39LazyPlSource.slice(r39LazyPlSource.indexOf('  troubleshooting: {'))
  assert.ok(r39PlTroubleshootingSource.length > 0, 'Polish lazy copy source has the troubleshooting block')
  assert.equal(POLISH_RAW.test(r39PlTroubleshootingSource), false, 'Polish troubleshooting copy source uses only \\uXXXX escapes')
  assert.ok(/\\u[0-9a-f]{4}/.test(r39PlTroubleshootingSource), 'Polish troubleshooting copy source carries unicode escapes')
  const { Troubleshooting } = await import('../../src/sections/Troubleshooting.tsx')
  for (const lang of LANGS) {
    const container = win.document.createElement('div')
    win.document.body.appendChild(container)
    const rootEl = createRoot(container)
    await act(async () => {
      rootEl.render(
        createElement(I18nProvider, {
          initial: { lang, t: baseCopy[lang] },
          children: createElement(Troubleshooting),
        }),
      )
      await new Promise((resolve) => setTimeout(resolve, 80))
    })
    for (
      let attempt = 0;
      attempt < 40 &&
      (container.querySelectorAll('[data-troubleshooting-cause]').length !== 5 || container.querySelectorAll('[data-troubleshooting-tool]').length !== 5);
      attempt++
    ) {
      await act(async () => {
        await new Promise((resolve) => setTimeout(resolve, 30))
      })
    }
    assert.ok(container.querySelector('#troubleshooting[data-troubleshooting]'), `${lang}: troubleshooting section renders`)
    assert.equal(container.querySelectorAll('[data-troubleshooting-cause]').length, 5, `${lang}: five causes render`)
    assert.deepEqual(
      Array.from(container.querySelectorAll('[data-troubleshooting-cause]')).map((el) => el.getAttribute('data-troubleshooting-cause')),
      ['lazy-auth', 'initialized-202', 'cached-list', 'schema', 'long-list'],
      `${lang}: causes render in checklist order`,
    )
    assert.deepEqual(
      Array.from(container.querySelectorAll('[data-troubleshooting-tool]')).map((el) => el.getAttribute('data-troubleshooting-tool')),
      ['tool_search', 'tool_describe', 'tool_dispatch', 'code_mode_exec', 'submit_feedback'],
      `${lang}: five real gateway tools render in order`,
    )
    assert.equal(container.querySelector('[data-troubleshooting-profile-url]')?.textContent, 'https://your-server.example/mcp?profile=gateway', `${lang}: gateway connect URL renders`)
    assert.equal(
      container.querySelector('[data-troubleshooting-docs]')?.getAttribute('href'),
      'https://github.com/LukaszZAtos/mcp-aio/blob/main/console/docs/self-setup.md',
      `${lang}: setup docs link renders`,
    )
    const troubleshootingRendered = container.textContent ?? ''
    for (const term of [
      '401', '202', 'WWW-Authenticate', '/.well-known/oauth-protected-resource', 'Authorization: Bearer <token>',
      'initialize', 'notifications/initialized', 'notifications/tools/list_changed', 'gateway', '?profile=gateway',
      'tools/list', 'tool_search', 'tool_describe', 'tool_dispatch', 'code_mode_exec', 'submit_feedback',
      'https://your-server.example/mcp?profile=gateway', '400', '5', 'doctor', 'console/docs/self-setup.md',
    ]) {
      assert.ok(troubleshootingRendered.includes(term), `${lang}: rendered troubleshooting section mentions ${term}`)
    }
    const copy = troubleshootingCopies[lang]
    assert.ok(troubleshootingRendered.includes(copy.title), `${lang}: rendered troubleshooting title is localized`)
    assert.ok(troubleshootingRendered.includes(copy.gatewayTitle), `${lang}: rendered gateway card title is localized`)
    assert.ok(troubleshootingRendered.includes(copy.doctorCan), `${lang}: doctor can line renders`)
    assert.ok(troubleshootingRendered.includes(copy.doctorCannot), `${lang}: doctor cannot line renders`)
    assert.ok(copy.causes.every((cause: any) => troubleshootingRendered.includes(cause.check) && troubleshootingRendered.includes(cause.fix)), `${lang}: every check and fix line renders`)
    assert.equal(/\bthree tools?\b|\b3 tools?\b/i.test(troubleshootingRendered), false, `${lang}: rendered troubleshooting section never says three tools`)
    if (lang !== 'pl') assert.equal(POLISH_ONLY.test(troubleshootingRendered), false, `${lang}: rendered troubleshooting section has no Polish-only diacritics`)
    await act(async () => { rootEl.unmount() })
    container.remove()
  }

  // Round 40 site: measured server speed. Data comes from
  // src/speed.generated.json generated from console/docs/proof/r417b-p95-steady.md
  // and cross-checked against src/facts.ts and console/package.json; copy is
  // complete in six languages and the section renders lazy, accessible content.
  const speedData = JSON.parse(await readFile(join(root, 'src', 'speed.generated.json'), 'utf8'))
  assert.equal(speedData.generatedBy, 'scripts/speed-data.mjs')
  assert.deepEqual(speedData.sources, {
    proof: 'console/docs/proof/r417b-p95-steady.md',
    facts: 'src/facts.ts',
    package: 'console/package.json',
  })
  assert.equal(speedData.proof, 'console/docs/proof/r417b-p95-steady.md')
  assert.equal(speedData.docs, 'console/docs/timing-gates.md')
  assert.equal(speedData.version, '0.1.76')
  assert.deepEqual(speedData.claims, { tools: 400, groups: 53, suites: 88, hosts: 20, profiles: 7 })
  assert.equal(speedData.baselineMs, 247.21)
  assert.equal(speedData.limitPct, 5)
  assert.equal(speedData.allowedMs, 259.57)
  assert.deepEqual(speedData.method, { trials: 45, processes: 3, trialsPerProcess: 15, warmupCalls: 600, callsPerTrial: 300 })
  assert.deepEqual(speedData.ci, {
    runId: 50834657827,
    commit: '1873ce78',
    jobId: 156890647281,
    runner: 'ubuntu-latest',
    os: 'linux 7.0.0-1024-azure',
    node: 'v22.24.0',
    cpus: 4,
    memoryMb: 15983,
    p95Ms: 180.62,
    p95LimitMs: 1000,
    regressionPct: -26.94,
    allowedMs: 259.57,
    trialMinMs: 168.82,
    trialMaxMs: 208.2,
    trialSpreadMs: 39.38,
    trialStdevMs: 8.09,
    coldStartMs: 362.34,
    coldStartLimitMs: 3000,
    rssAfterStartMb: 104.34,
    rssAfterFirstCallMb: 117.69,
    rssAfter100CallsMb: 140.1,
    rssAfterStartLimitMb: 450,
    rssAfterFirstCallLimitMb: 700,
    rssAfter100CallsLimitMb: 700,
    rssProcessAfterAllCallsMb: 226.9,
    belowAllowedMs: 78.95,
  })
  assert.deepEqual(speedData.slowdown, {
    delayMs: 3,
    p95Ms: 423.77,
    p95LimitMs: 1000,
    regressionPct: 71.42,
    allowedMs: 259.57,
    trialMinMs: 367.73,
    trialMaxMs: 604.48,
    exitCode: 1,
    failedMetric: 'callP95RegressionPct',
  })
  assert.equal(POLISH_RAW.test(JSON.stringify(speedData)), false, 'generated speed data has no Polish diacritics')

  const speedGenerator = join(root, 'scripts', 'speed-data.mjs')
  const speedFresh = spawnSync(process.execPath, [speedGenerator, '--check'], { cwd: root, encoding: 'utf8' })
  assert.equal(speedFresh.status, 0, `speed-data --check passes: ${speedFresh.stderr}`)
  assert.match(speedFresh.stdout, /speed-data: .*matches the repository \(CI p95 180\.62 ms vs baseline 247\.21 ms, cold start 362\.34 ms, RSS 104\.34\/117\.69\/140\.10 MB, 45 trials in 3 processes, slowdown 423\.77 ms, 0\.1\.76 \/ 400 tools in 53 groups\)/)
  const speedDriftDir = await mkdtemp(join(tmpdir(), 'r40-speed-drift-'))
  try {
    const speedInputs = [
      'console/docs/proof/r417b-p95-steady.md',
      'console/docs/timing-gates.md',
      'src/facts.ts',
      'console/package.json',
      'src/speed.generated.json',
    ]
    for (const rel of speedInputs) {
      await mkdir(dirname(join(speedDriftDir, rel)), { recursive: true })
      await copyFile(join(root, rel), join(speedDriftDir, rel))
    }
    const runSpeedCheck = () => spawnSync(process.execPath, [speedGenerator, '--check'], {
      cwd: root,
      encoding: 'utf8',
      env: { ...process.env, MCP_AIO_DIR: speedDriftDir },
    })
    const speedDriftFresh = runSpeedCheck()
    assert.equal(speedDriftFresh.status, 0, `speed generator --check passes in the temporary tree: ${speedDriftFresh.stderr}`)
    const speedProofPath = join(speedDriftDir, 'console/docs/proof/r417b-p95-steady.md')
    const speedProofOriginal = await readFile(speedProofPath, 'utf8')

    const missingP95 = speedProofOriginal.replace('| 180.62 ms |', '| - |')
    assert.notEqual(missingP95, speedProofOriginal, 'the negative test removes the CI p95 figure')
    await writeFile(speedProofPath, missingP95)
    const missingP95Run = runSpeedCheck()
    assert.notEqual(missingP95Run.status, 0, 'speed generator --check fails when the proof loses the p95 figure')
    assert.match(missingP95Run.stderr, /speed-data: .*CI p95: expected figure is missing/, 'generator names the missing p95 figure')

    const missingBaseline = speedProofOriginal.replace('startup-baseline.json`\n(247.21 ms) is untouched', 'startup-baseline.json`\nis untouched')
    assert.notEqual(missingBaseline, speedProofOriginal, 'the negative test removes the baseline figure')
    await writeFile(speedProofPath, missingBaseline)
    const missingBaselineRun = runSpeedCheck()
    assert.notEqual(missingBaselineRun.status, 0, 'speed generator --check fails when the proof loses the baseline figure')
    assert.match(missingBaselineRun.stderr, /speed-data: .*baseline: expected figure is missing/, 'generator names the missing baseline figure')

    const versionDrift = speedProofOriginal.replace('console version\n`0.1.76`', 'console version\n`0.1.77`')
    assert.notEqual(versionDrift, speedProofOriginal, 'the negative test changes the proof version claim')
    await writeFile(speedProofPath, versionDrift)
    const versionDriftRun = runSpeedCheck()
    assert.notEqual(versionDriftRun.status, 0, 'speed generator --check fails when the proof version claim drifts')
    assert.match(versionDriftRun.stderr, /speed-data: .*version claim 0\.1\.77 drifted from src\/facts\.ts version 0\.1\.76/, 'generator names the version drift')

    const toolDrift = speedProofOriginal.replace('400 tools in 53 groups', '387 tools in 53 groups')
    assert.notEqual(toolDrift, speedProofOriginal, 'the negative test changes the proof tool-count claim')
    await writeFile(speedProofPath, toolDrift)
    const toolDriftRun = runSpeedCheck()
    assert.notEqual(toolDriftRun.status, 0, 'speed generator --check fails when the proof tool-count claim drifts')
    assert.match(toolDriftRun.stderr, /speed-data: .*tools claim 387 drifted from src\/facts\.ts tools 400/, 'generator names the tool-count drift')
  } finally {
    await rm(speedDriftDir, { recursive: true, force: true })
  }

  assert.ok(packageJson.scripts.build.includes('node scripts/speed-data.mjs'), 'site build regenerates speed data before build-id')
  assert.ok(packageJson.scripts.build.indexOf('speed-data.mjs') > packageJson.scripts.build.indexOf('troubleshooting-data.mjs'), 'speed data runs after troubleshooting data')
  assert.ok(packageJson.scripts.build.indexOf('speed-data.mjs') < packageJson.scripts.build.indexOf('build-id.mjs'), 'speed data runs before the build-id check')
  assert.ok(verifyGenerated.includes("id: 'site-speed'"), 'verify:generated includes the speed gate')
  assert.ok(verifyGenerated.includes("artifact: 'src/speed.generated.json'"), 'verify:generated names speed.generated.json')
  assert.ok(verifyGenerated.includes("command: 'node scripts/speed-data.mjs --check'"), 'verify:generated runs the speed generator check')
  assert.ok(homeSource.includes("deferred('speed'"), 'Home lazy-loads speed')
  assert.ok(homeSource.includes("import('../sections/Speed')"), 'Home imports Speed on demand')
  assert.ok(homeSource.includes('speed: LazySpeed'), 'Home renders speed')
  assert.ok(layoutsSource.includes("s('speed', 'Speed', 'duo', 'tall'"), 'layouts metadata includes speed as a duo tall section')
  assert.ok(!homeSource.includes('import { Speed }'), 'Speed is not a static import')
  assert.ok(pos('speed') > pos('troubleshooting') && pos('speed') < pos('whats-new'), 'speed sits after troubleshooting before whats-new')
  const speedNavSource = await readFile(join(root, 'src', 'sections', 'Nav.tsx'), 'utf8')
  assert.ok(speedNavSource.includes('const SECTION_IDS = [') && speedNavSource.includes("'speed'"), 'Nav tracks the speed section')
  const speedSource = await readFile(join(root, 'src', 'sections', 'Speed.tsx'), 'utf8')
  assert.equal(POLISH_RAW.test(speedSource), false, 'speed section source has no Polish diacritics')
  assert.ok(speedSource.includes("from '../speed.generated.json'"), 'Speed reads the generated speed data')
  assert.ok(speedSource.includes('useLazyCopy'), 'Speed uses six-language lazy copy')
  assert.ok(speedSource.includes('useDraw'), 'Speed uses the shared draw animation hook')
  assert.ok(speedSource.includes('aria-labelledby='), 'Speed has an accessible section heading')
  for (const marker of [
    'data-speed-bar=',
    'data-speed-method-line=',
    'data-speed-slowdown',
    'data-speed-p95',
    'data-speed-cold',
    'data-speed-memory',
    'data-speed-trial-range',
    'data-speed-docs',
    'data-speed-proof',
    'DATA.docs',
    'DATA.proof',
  ]) {
    assert.ok(speedSource.includes(marker), `Speed.tsx has ${marker}`)
  }
  assert.ok(lazyEnSource.includes("speed: (typeof lazyEn)['speed']"), 'LazyCopy type includes speed')

  const speedCopies: Record<string, any> = {}
  for (const code of LANGS) speedCopies[code] = (await lazyFor(code)).speed
  assert.ok(speedCopies.en, 'English lazy copy has speed')
  const speedShape = featureShape(speedCopies.en)
  for (const code of LANGS) {
    const copy = speedCopies[code]
    assert.ok(copy, `${code} lazy copy has speed`)
    assert.deepEqual(featureShape(copy), speedShape, `${code} speed copy has the same shape as EN`)
    assert.ok(typeof copy.title === 'string' && copy.title.trim().length > 0, `${code} speed title is present`)
    assert.ok(typeof copy.eyebrow === 'string' && copy.eyebrow.trim().length > 0, `${code} speed eyebrow is present`)
    if (code !== 'en') assert.notEqual(copy.title, speedCopies.en.title, `${code} speed title is translated`)
    const speedText = [
      JSON.stringify(copy),
      copy.sub('0.1.76', 400, 53),
      copy.headlineNote(50834657827, '1873ce78', 'ubuntu-latest', 'v22.24.0'),
      copy.p95Compare('-26.94%', '247.21 ms'),
      copy.trialRange('168.82 ms', '208.20 ms'),
      copy.belowAllowed('78.95 ms'),
      copy.coldNote('3000 ms'),
      copy.memoryNote('104.34 MB', '117.69 MB', '140.10 MB'),
      copy.memoryLimits('450 MB', '700 MB', '700 MB'),
      copy.processRss('226.9 MB'),
      copy.methodLine1(45, 3, 15, 600),
      copy.methodLine2(300, '247.21 ms', 5, '259.57 ms'),
      copy.slowdownFailed('callP95RegressionPct', 1),
      copy.slowdownBody(3, '423.77 ms', '+71.42%'),
      copy.slowdownRange('367.73 ms', '604.48 ms'),
      copy.snapshot('0.1.76', 400, 53, 88, 20, 7),
    ].join(' ')
    for (const term of [
      '45', '600', '300', '247.21', '259.57', '423.77', '+71.42%', 'callP95RegressionPct',
      '0.1.76', '400', '53', '88', '20', '7', '50834657827', '1873ce78', 'ubuntu-latest', 'v22.24.0', '226.9',
    ]) {
      assert.ok(speedText.includes(term), `${code} speed copy keeps ${term}`)
    }
    assert.ok(speedText.includes('5%') || speedText.includes('5 %'), `${code} speed copy keeps the 5 percent limit`)
    if (code !== 'pl') assert.equal(POLISH_ONLY.test(speedText), false, `${code} speed copy has no Polish-only diacritics`)
  }
  const r40LazyPlSource = await readFile(join(root, 'src', 'i18n', 'copy', 'lazy-pl.ts'), 'utf8')
  const r40PlSpeedSource = r40LazyPlSource.slice(r40LazyPlSource.indexOf('  speed: {'))
  assert.ok(r40PlSpeedSource.length > 0, 'Polish lazy copy source has the speed block')
  assert.equal(POLISH_RAW.test(r40PlSpeedSource), false, 'Polish speed copy source uses only \\uXXXX escapes')
  assert.ok(/\\u[0-9a-f]{4}/.test(r40PlSpeedSource), 'Polish speed copy source carries unicode escapes')

  const { Speed } = await import('../../src/sections/Speed.tsx')
  for (const lang of LANGS) {
    const container = win.document.createElement('div')
    win.document.body.appendChild(container)
    const rootEl = createRoot(container)
    await act(async () => {
      rootEl.render(
        createElement(I18nProvider, {
          initial: { lang, t: baseCopy[lang] },
          children: createElement(Speed),
        }),
      )
      await new Promise((resolve) => setTimeout(resolve, 80))
    })
    for (
      let attempt = 0;
      attempt < 40 &&
      (container.querySelectorAll('[data-speed-method-line]').length !== 2 || container.querySelectorAll('[data-speed-bar]').length !== 3);
      attempt++
    ) {
      await act(async () => {
        await new Promise((resolve) => setTimeout(resolve, 30))
      })
    }
    assert.ok(container.querySelector('#speed[data-speed]'), `${lang}: speed section renders`)
    assert.deepEqual(
      Array.from(container.querySelectorAll('[data-speed-bar]')).map((el) => el.getAttribute('data-speed-bar')),
      ['baseline', 'allowed', 'measured'],
      `${lang}: baseline, limit and measured bars render in order`,
    )
    assert.equal(container.querySelectorAll('[data-speed-method-line]').length, 2, `${lang}: two method lines render`)
    assert.ok(container.querySelector('[data-speed-method-line="1"]')?.textContent?.includes('45 trials') || lang !== 'en', `${lang}: method line 1 is present`)
    assert.equal(
      container.querySelector('[data-speed-docs]')?.getAttribute('href'),
      'https://github.com/LukaszZAtos/mcp-aio/blob/main/console/docs/timing-gates.md',
      `${lang}: timing docs link renders`,
    )
    assert.equal(
      container.querySelector('[data-speed-proof]')?.getAttribute('href'),
      'https://github.com/LukaszZAtos/mcp-aio/blob/main/console/docs/proof/r417b-p95-steady.md',
      `${lang}: proof link renders`,
    )
    const chart = container.querySelector('[data-speed-chart] [role="img"]')
    assert.ok(chart, `${lang}: chart has an accessible label`)
    const chartLabel = chart?.getAttribute('aria-label') ?? ''
    for (const term of ['247.21 ms', '259.57 ms', '180.62 ms']) {
      assert.ok(chartLabel.includes(term), `${lang}: chart label includes ${term}`)
    }
    const speedRendered = container.textContent ?? ''
    for (const term of [
      '180.62 ms', '247.21 ms', '259.57 ms', '-26.94%', '168.82 ms–208.20 ms', '78.95 ms',
      '362.34 ms', '3000 ms', '104.34 MB', '117.69 MB', '140.10 MB', '450 MB', '700 MB', '226.9 MB',
      '3 ms', '423.77 ms', '+71.42%', '367.73 ms–604.48 ms', 'callP95RegressionPct',
      '50834657827', '1873ce78', 'ubuntu-latest', 'v22.24.0', 'console/docs/timing-gates.md',
      'console/docs/proof/r417b-p95-steady.md', '0.1.76', '400', '53', '88', '20', '7',
    ]) {
      assert.ok(speedRendered.includes(term), `${lang}: rendered speed section mentions ${term}`)
    }
    const copy = speedCopies[lang]
    assert.ok(speedRendered.includes(copy.title), `${lang}: rendered speed title is localized`)
    assert.ok(speedRendered.includes(copy.methodTitle), `${lang}: rendered method title is localized`)
    assert.ok(speedRendered.includes(copy.slowdownTitle), `${lang}: rendered slowdown title is localized`)
    assert.ok(speedRendered.includes(copy.slowdownFailed('callP95RegressionPct', 1)), `${lang}: rendered slowdown failure matches copy`)
    assert.ok(speedRendered.includes(copy.docsLink), `${lang}: rendered docs link is localized`)
    assert.ok(speedRendered.includes(copy.headlineNote(50834657827, '1873ce78', 'ubuntu-latest', 'v22.24.0')), `${lang}: rendered shared-machine note matches copy`)
    assert.ok(speedRendered.includes(copy.methodLine1(45, 3, 15, 600)), `${lang}: rendered method line 1 matches copy`)
    assert.ok(speedRendered.includes(copy.methodLine2(300, '247.21 ms', 5, '259.57 ms')), `${lang}: rendered method line 2 matches copy`)
    assert.ok(speedRendered.includes(copy.slowdownBody(3, '423.77 ms', '+71.42%')), `${lang}: rendered slowdown proof matches copy`)
    assert.ok(speedRendered.includes(copy.snapshot('0.1.76', 400, 53, 88, 20, 7)), `${lang}: rendered snapshot matches copy`)
    assert.equal(container.querySelectorAll('[data-speed-bar]').length, 3, `${lang}: three bars render`)
    if (lang !== 'pl') assert.equal(POLISH_ONLY.test(speedRendered), false, `${lang}: rendered speed section has no Polish-only diacritics`)
    await act(async () => { rootEl.unmount() })
    container.remove()
  }

  // Context-cost site: real tools/list token cost from
  // src/profile-token-cost.generated.json (R447) in all six languages, with the
  // public GitHub MCP comparison labelled as a different measurement.
  const tokenCostData = JSON.parse(await readFile(join(root, 'src', 'profile-token-cost.generated.json'), 'utf8'))
  assert.equal(tokenCostData.script, 'console/scripts/profile-token-cost.mts')
  assert.equal(tokenCostData.tokenEstimate, 'ceil(jsonChars / 4)')
  assert.match(tokenCostData.generatedAt, /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/, 'profile cost artifact carries an ISO generation timestamp')
  assert.equal(tokenCostData.profiles.length, 7)
  assert.deepEqual(
    tokenCostData.profiles.map((row: any) => [row.id, row.tools, row.estimatedTokens]),
    [
      ['gateway', 5, 2270],
      ['minimal', 22, 11459],
      ['coding', 40, 19420],
      ['orchestrator', 62, 35187],
      ['research', 181, 82669],
      ['ops', 232, 107118],
      ['full', 400, 186202],
    ],
    'profile token cost artifact has all seven profiles in order',
  )
  for (const row of tokenCostData.profiles) {
    assert.equal(row.estimatedTokens, Math.ceil(row.jsonChars / 4), `${row.id}: estimated tokens use ceil(jsonChars / 4)`)
  }
  assert.equal(CONTEXT_COST.compare.id, 'github-mcp')
  assert.equal(CONTEXT_COST.compare.tools, 46)
  assert.equal(CONTEXT_COST.compare.tokens, 19426)
  assert.equal(CONTEXT_COST.compare.measured, 'Corsair · 2026-12-18')
  assert.equal(CONTEXT_COST.docs, 'console/docs/profile-token-cost.md')
  assert.equal(CONTEXT_COST.proof, 'console/docs/proof/r447-profile-token-cost.md')
  assert.equal(CONTEXT_COST.script, 'console/scripts/profile-token-cost.mts')
  assert.equal(CONTEXT_COST.research, 'console/docs/research/round20-2026-12.md')
  const round20 = await readFile(join(root, 'console', 'docs', 'research', 'round20-2026-12.md'), 'utf8')
  assert.ok(round20.includes('GitHub MCP 46 narz\u0119dzi / 19 426 token\u00f3w'), 'GitHub MCP comparison comes from the round-20 public measurement')
  assert.ok(round20.includes('Corsair') && round20.includes('2026-12-18'), 'GitHub MCP comparison keeps its source and date')

  assert.ok(layoutsSource.includes("s('context-cost', 'ContextCost', 'duo', 'tall'"), 'layouts metadata includes context-cost as a duo tall section')
  assert.ok(homeSource.includes("deferred('context-cost'"), 'Home lazy-loads context-cost')
  assert.ok(homeSource.includes("import('../sections/ContextCost')"), 'Home imports ContextCost on demand')
  assert.ok(homeSource.includes("'context-cost': LazyContextCost"), 'Home renders context-cost')
  assert.ok(!homeSource.includes('import { ContextCost }'), 'ContextCost is not a static import')
  assert.ok(pos('context-cost') > pos('profiles') && pos('context-cost') < pos('pricing'), 'context-cost sits after profiles before pricing')
  const contextCostNavSource = await readFile(join(root, 'src', 'sections', 'Nav.tsx'), 'utf8')
  assert.ok(contextCostNavSource.includes('const SECTION_IDS = [') && contextCostNavSource.includes("'context-cost'"), 'Nav tracks the context-cost section')
  const contextCostSource = await readFile(join(root, 'src', 'sections', 'ContextCost.tsx'), 'utf8')
  assert.equal(POLISH_RAW.test(contextCostSource), false, 'context-cost section source has no Polish diacritics')
  assert.ok(contextCostSource.includes("from '../profile-token-cost.generated.json'"), 'ContextCost reads the generated profile token cost artifact')
  assert.ok(contextCostSource.includes('useLazyCopy'), 'ContextCost uses six-language lazy copy')
  assert.ok(contextCostSource.includes('useDraw'), 'ContextCost uses the shared draw animation hook')
  assert.ok(contextCostSource.includes('aria-labelledby='), 'ContextCost has an accessible section heading')
  for (const marker of [
    'data-context-cost-row=',
    'data-context-cost-compare-row=',
    'data-context-cost-chart',
    'data-context-cost-method-line=',
    'data-context-cost-gateway',
    'data-context-cost-full',
    'data-context-cost-compare',
    'data-context-cost-docs',
    'data-context-cost-proof',
    'CONTEXT_COST.docs',
    'CONTEXT_COST.proof',
    'DATA.profiles.length',
  ]) {
    assert.ok(contextCostSource.includes(marker), `ContextCost.tsx has ${marker}`)
  }
  assert.ok(lazyEnSource.includes("contextCost: (typeof lazyEn)['contextCost']"), 'LazyCopy type includes contextCost')

  const contextCopies: Record<string, any> = {}
  for (const code of LANGS) contextCopies[code] = (await lazyFor(code)).contextCost
  assert.ok(contextCopies.en, 'English lazy copy has contextCost')
  const contextShape = featureShape(contextCopies.en)
  for (const code of LANGS) {
    const copy = contextCopies[code]
    assert.ok(copy, `${code} lazy copy has contextCost`)
    assert.deepEqual(featureShape(copy), contextShape, `${code} contextCost copy has the same shape as EN`)
    assert.ok(typeof copy.title === 'string' && copy.title.trim().length > 0, `${code} contextCost title is present`)
    assert.ok(typeof copy.eyebrow === 'string' && copy.eyebrow.trim().length > 0, `${code} contextCost eyebrow is present`)
    if (code !== 'en') assert.notEqual(copy.title, contextCopies.en.title, `${code} contextCost title is translated`)
    const contextText = [
      JSON.stringify(copy),
      copy.sub('5 tools', '2,270', '400 tools', '186,202'),
      copy.chartNote('ceil(jsonChars / 4)'),
      copy.rowTools('5'),
      copy.compareNote('Corsair · 2026-12-18'),
      copy.gatewayBody('98.8%', '186,202'),
      copy.githubBody('8.6'),
      copy.methodLine1(7),
      copy.methodLine2('ceil(jsonChars / 4)'),
      copy.generated(tokenCostData.generatedAt.slice(0, 10)),
    ].join(' ')
    for (const term of [
      '2,270', '186,202', 'ceil(jsonChars / 4)', 'GitHub MCP', '46', 'tool_search', 'Corsair',
      '2026-12-18', tokenCostData.generatedAt.slice(0, 10), '98.8%', '8.6',
    ]) {
      assert.ok(contextText.includes(term), `${code} contextCost copy keeps ${term}`)
    }
    assert.ok(contextText.includes('19') && contextText.includes('426'), `${code} contextCost copy keeps the GitHub MCP token figure`)
    if (code !== 'pl') assert.equal(POLISH_ONLY.test(contextText), false, `${code} contextCost copy has no Polish-only diacritics`)
  }
  const r41LazyPlSource = await readFile(join(root, 'src', 'i18n', 'copy', 'lazy-pl.ts'), 'utf8')
  const r41PlContextSource = r41LazyPlSource.slice(r41LazyPlSource.indexOf('  contextCost: {'))
  assert.ok(r41PlContextSource.length > 0, 'Polish lazy copy source has the contextCost block')
  assert.equal(POLISH_RAW.test(r41PlContextSource), false, 'Polish contextCost copy source uses only \\uXXXX escapes')
  assert.ok(/\\u[0-9a-f]{4}/.test(r41PlContextSource), 'Polish contextCost copy source carries unicode escapes')

  const { ContextCost } = await import('../../src/sections/ContextCost.tsx')
  for (const lang of LANGS) {
    const container = win.document.createElement('div')
    win.document.body.appendChild(container)
    const rootEl = createRoot(container)
    await act(async () => {
      rootEl.render(
        createElement(I18nProvider, {
          initial: { lang, t: baseCopy[lang] },
          children: createElement(ContextCost),
        }),
      )
      await new Promise((resolve) => setTimeout(resolve, 80))
    })
    for (
      let attempt = 0;
      attempt < 40 &&
      (container.querySelectorAll('[data-context-cost-row]').length !== 7 || container.querySelectorAll('[data-context-cost-method-line]').length !== 2);
      attempt++
    ) {
      await act(async () => {
        await new Promise((resolve) => setTimeout(resolve, 30))
      })
    }
    assert.ok(container.querySelector('#context-cost[data-context-cost]'), `${lang}: context-cost section renders`)
    assert.deepEqual(
      Array.from(container.querySelectorAll('[data-context-cost-row]')).map((el) => el.getAttribute('data-context-cost-row')),
      ['gateway', 'minimal', 'coding', 'orchestrator', 'research', 'ops', 'full'],
      `${lang}: all seven profiles render cheapest first`,
    )
    assert.equal(container.querySelectorAll('[data-context-cost-method-line]').length, 2, `${lang}: two method lines render`)
    assert.equal(
      container.querySelector('[data-context-cost-compare-row]')?.getAttribute('data-context-cost-compare-row'),
      'github-mcp',
      `${lang}: GitHub MCP comparison row renders`,
    )
    assert.equal(
      container.querySelector('[data-context-cost-docs]')?.getAttribute('href'),
      'https://github.com/LukaszZAtos/mcp-aio/blob/main/console/docs/profile-token-cost.md',
      `${lang}: profile token cost docs link renders`,
    )
    assert.equal(
      container.querySelector('[data-context-cost-proof]')?.getAttribute('href'),
      'https://github.com/LukaszZAtos/mcp-aio/blob/main/console/docs/proof/r447-profile-token-cost.md',
      `${lang}: token cost proof link renders`,
    )
    const chart = container.querySelector('[data-context-cost-chart] [role="img"]')
    assert.ok(chart, `${lang}: context-cost chart has an accessible label`)
    const chartLabel = chart?.getAttribute('aria-label') ?? ''
    const fmt = (value: number, digits = 0) => formatNumber(value, lang, digits)
    const savingPct = `${fmt((1 - 2270 / 186202) * 100, 1)}%`
    const timesSmaller = fmt(19426 / 2270, 1)
    for (const term of [fmt(2270), fmt(186202), fmt(19426), fmt(400), fmt(46)]) {
      assert.ok(chartLabel.includes(term), `${lang}: context-cost chart label includes ${term}`)
    }
    const contextRendered = container.textContent ?? ''
    for (const term of [
      fmt(5), fmt(2270), fmt(400), fmt(186202), fmt(46), fmt(19426), 'ceil(jsonChars / 4)', 'GitHub MCP',
      'console/docs/profile-token-cost.md', 'console/docs/proof/r447-profile-token-cost.md',
      'console/scripts/profile-token-cost.mts', 'console/docs/research/round20-2026-12.md',
      'Corsair · 2026-12-18', tokenCostData.generatedAt.slice(0, 10),
    ]) {
      assert.ok(contextRendered.includes(term), `${lang}: rendered context-cost section mentions ${term}`)
    }
    const copy = contextCopies[lang]
    assert.ok(contextRendered.includes(copy.title), `${lang}: rendered context-cost title is localized`)
    assert.ok(contextRendered.includes(copy.chartTitle), `${lang}: rendered context-cost chart title is localized`)
    assert.ok(contextRendered.includes(copy.gatewayTitle), `${lang}: rendered gateway card title is localized`)
    assert.ok(contextRendered.includes(copy.fullTitle), `${lang}: rendered full card title is localized`)
    assert.ok(contextRendered.includes(copy.githubTitle), `${lang}: rendered GitHub MCP card title is localized`)
    assert.ok(contextRendered.includes(copy.docsLink), `${lang}: rendered context-cost docs link is localized`)
    assert.ok(contextRendered.includes(copy.compareNote('Corsair · 2026-12-18')), `${lang}: rendered GitHub MCP note matches copy`)
    assert.ok(contextRendered.includes(copy.compareCaveat), `${lang}: rendered comparison caveat matches copy`)
    assert.ok(contextRendered.includes(copy.gatewayBody(savingPct, fmt(186202))), `${lang}: rendered gateway body matches copy`)
    assert.ok(contextRendered.includes(copy.githubBody(timesSmaller)), `${lang}: rendered GitHub MCP body matches copy`)
    assert.ok(contextRendered.includes(copy.methodLine1(7)), `${lang}: rendered context-cost method line 1 matches copy`)
    assert.ok(contextRendered.includes(copy.methodLine2('ceil(jsonChars / 4)')), `${lang}: rendered context-cost method line 2 matches copy`)
    assert.ok(contextRendered.includes(copy.generated(tokenCostData.generatedAt.slice(0, 10))), `${lang}: rendered measurement date matches copy`)
    if (lang !== 'pl') assert.equal(POLISH_ONLY.test(contextRendered), false, `${lang}: rendered context-cost section has no Polish-only diacritics`)
    await act(async () => { rootEl.unmount() })
    container.remove()
  }

  // Round 40 site: browser intelligence (R448/T173 + R455/T180) in a new lazy
  // section and trust/honesty (R453/T178 + R451/T176) inside Accuracy. Every
  // figure comes from src/round40.generated.json, generated from the four
  // proofs and the R451 fixture test by scripts/round40-data.mjs.
  const round40 = JSON.parse(await readFile(join(root, 'src', 'round40.generated.json'), 'utf8'))
  assert.equal(round40.generatedBy, 'scripts/round40-data.mjs')
  assert.deepEqual(round40.sources, {
    browser: 'console/docs/proof/r448-browser-tools.md',
    aria: 'console/docs/proof/r455-aria-snapshot.md',
    compaction: 'console/docs/proof/r453-compaction-faithfulness.md',
    grounding: 'console/docs/proof/r451-grounding-check.md',
    groundingTests: 'console/tests/efficiency-integrity.test.ts',
    facts: 'src/facts.ts',
    package: 'console/package.json',
  })
  assert.equal(round40.version, '0.1.76')
  assert.deepEqual(round40.claims, { tools: 400, groups: 53, suites: 88, hosts: 20, profiles: 7 })
  assert.deepEqual(round40.browser.tools, ['browser_performance', 'browser_network'])
  assert.equal(round40.browser.docs, 'console/docs/browser.md')
  assert.deepEqual(round40.browser.performance, {
    tool: 'browser_performance',
    vitals: ['LCP', 'INP', 'CLS', 'TTFB'],
    reloadDefault: false,
    waitMinMs: 0,
    waitMaxMs: 15000,
    waitDefaultMs: 800,
    detailModes: ['compact', 'full'],
  })
  assert.deepEqual(round40.browser.network, {
    tool: 'browser_network',
    kinds: ['requests', 'console'],
    defaultLimit: 50,
    maxLimit: 200,
    filterMaxChars: 200,
  })
  assert.deepEqual(round40.browser.annotations, {
    readOnlyHint: true,
    idempotentHint: true,
    destructiveHint: false,
    openWorldHint: false,
  })
  assert.equal(round40.browser.noSession, 'No browser session is attached.')
  assert.equal(round40.browser.offlineOnly, true)
  assert.equal(round40.browser.liveScoreClaimed, false)
  assert.equal(round40.aria.browser, 'Chromium Headless Shell 141.0.7390.37')
  assert.equal(round40.aria.fixtureTitle, 'R455 accessibility fixture')
  assert.equal(round40.aria.tool, 'browser_inspect')
  assert.equal(round40.aria.ariaMode, 'aria')
  assert.equal(round40.aria.defaultMaxNodes, 200)
  assert.equal(round40.aria.maxNodes, 400)
  assert.equal(round40.aria.defaultMaxChars, 8000)
  assert.equal(round40.aria.maxChars, 50000)
  assert.deepEqual(round40.aria.text, { chars: 5042, tokens: 1514, textChars: 721, markdownChars: 792, interactiveElements: 11 })
  assert.deepEqual(round40.aria.aria, { chars: 2364, tokens: 704 })
  assert.equal(round40.aria.totalNodes, 23)
  assert.equal(round40.aria.returnedNodes, 23)
  assert.equal(round40.aria.truncated, false)
  assert.equal(round40.aria.fewerChars, 2678)
  assert.equal(round40.aria.fewerCharsPct, 53.1)
  assert.equal(round40.aria.fewerTokens, 810)
  assert.equal(round40.aria.fewerTokensPct, 53.5)
  assert.deepEqual(round40.aria.refs, {
    clickRef: '@e8',
    clickName: 'Place order',
    typeRef: '@e3',
    typeName: 'Email address',
    typedValue: 'buyer@example.test',
  })
  assert.deepEqual(round40.aria.truncation, [
    { id: 'node-cap', maxNodes: 6, maxChars: 8000, returned: 6, total: 23, chars: 953, tokens: 299, reason: 'node_cap' },
    { id: 'max-chars', maxNodes: 200, maxChars: 1200, returned: 8, total: 23, chars: 1122, tokens: 346, reason: 'max_chars' },
    { id: 'combined', maxNodes: 5, maxChars: 900, returned: 5, total: 23, chars: 886, tokens: 278, reason: 'node_cap' },
  ])
  assert.equal(round40.compaction.proof, 'console/docs/proof/r453-compaction-faithfulness.md')
  assert.equal(round40.compaction.reportJson, 'console/docs/proof-agent-ux/compaction-faithfulness.json')
  assert.equal(round40.compaction.reportMd, 'console/docs/proof-agent-ux/compaction-faithfulness.md')
  assert.equal(round40.compaction.frozenSet, 'console/scripts/compaction-faithfulness-tasks.json')
  assert.equal(round40.compaction.frozenAt, '2026-12-22')
  assert.equal(round40.compaction.firstRunAt, '2026-12-22T00:54:32.883Z')
  assert.equal(round40.compaction.setSha256, '81f94c242d2b9234c6305f3001272907664c87ccb88856bdf94748956540822e')
  assert.equal(round40.compaction.tasks, 12)
  assert.equal(round40.compaction.deterministicPassed, 12)
  assert.equal(round40.compaction.deterministicTotal, 12)
  assert.equal(round40.compaction.charsFull, 19208)
  assert.equal(round40.compaction.charsCompacted, 2527)
  assert.equal(round40.compaction.charsReductionPct, 86.84)
  assert.equal(round40.compaction.perTaskMinReductionPct, 41.79)
  assert.equal(round40.compaction.perTaskMaxReductionPct, 92.93)
  assert.equal(round40.compaction.tokensFull, 4807)
  assert.equal(round40.compaction.tokensCompacted, 636)
  assert.equal(round40.compaction.modelStatus, 'not_run')
  assert.deepEqual(round40.compaction.modelKeyVars, ['EVAL_MODEL_API_KEY', 'OPENAI_API_KEY'])
  assert.equal(round40.grounding.proof, 'console/docs/proof/r451-grounding-check.md')
  assert.equal(round40.grounding.tests, 'console/tests/efficiency-integrity.test.ts')
  assert.equal(round40.grounding.tool, 'agent_efficiency_verify_grounding')
  assert.deepEqual(round40.grounding.caps, {
    referencesPerList: 50,
    sentences: 20,
    sentenceChars: 240,
    explicitSourceUrls: 50,
    explicitSourceUrlChars: 2000,
  })
  assert.deepEqual(round40.grounding.example, {
    passRefs: ['src/demo.ts:2', 'src/demo.ts:1-3'],
    badLine: 'src/demo.ts:99',
    badLineReason: 'line_out_of_range',
    lineCount: 3,
    badRange: 'src/demo.ts:2-8',
    missingFile: 'src/missing.ts:1',
    missingReason: 'file_missing',
    quotedSentence: 'Broken line src/demo.ts:99.',
    plainSentence: 'This plain claim has no matching source in the turn.',
    badUrlReason: 'url_not_in_turn_sources',
    unavailableUrlReason: 'url_sources_unavailable',
    unavailableOutcomeReason: 'outcome_ledger_unavailable',
  })
  assert.equal(POLISH_RAW.test(JSON.stringify(round40)), false, 'generated Round 40 data has no Polish diacritics')

  const round40Generator = join(root, 'scripts', 'round40-data.mjs')
  const round40Fresh = spawnSync(process.execPath, [round40Generator, '--check'], { cwd: root, encoding: 'utf8' })
  assert.equal(round40Fresh.status, 0, `round40-data --check passes: ${round40Fresh.stderr}`)
  assert.match(round40Fresh.stdout, /round40-data: .*matches the repository \(aria 704 vs 1514 tokens on 23 nodes, compaction 12\/12 deterministic, model not_run, grounding caps 50\/20\/240, 0\.1\.76 \/ 400 tools in 53 groups\)/)
  const round40DriftDir = await mkdtemp(join(tmpdir(), 'r40-round40-drift-'))
  try {
    const round40Inputs = [
      'console/docs/proof/r448-browser-tools.md',
      'console/docs/proof/r455-aria-snapshot.md',
      'console/docs/proof/r453-compaction-faithfulness.md',
      'console/docs/proof/r451-grounding-check.md',
      'console/tests/efficiency-integrity.test.ts',
      'console/docs/browser.md',
      'console/docs/proof-agent-ux/compaction-faithfulness.json',
      'console/docs/proof-agent-ux/compaction-faithfulness.md',
      'console/scripts/compaction-faithfulness-tasks.json',
      'src/facts.ts',
      'console/package.json',
      'src/round40.generated.json',
    ]
    for (const rel of round40Inputs) {
      await mkdir(dirname(join(round40DriftDir, rel)), { recursive: true })
      await copyFile(join(root, rel), join(round40DriftDir, rel))
    }
    const runRound40Check = () => spawnSync(process.execPath, [round40Generator, '--check'], {
      cwd: root,
      encoding: 'utf8',
      env: { ...process.env, MCP_AIO_DIR: round40DriftDir },
    })
    assert.equal(runRound40Check().status, 0, 'round40 generator --check passes in the temporary tree')
    const ariaProofPath = join(round40DriftDir, 'console/docs/proof/r455-aria-snapshot.md')
    const ariaProofOriginal = await readFile(ariaProofPath, 'utf8')
    const ariaTokenDrift = ariaProofOriginal.replace('| 5,042 | 1,514 |', '| 5,042 | 1,515 |')
    assert.notEqual(ariaTokenDrift, ariaProofOriginal, 'the negative test changes the text-mode token figure')
    await writeFile(ariaProofPath, ariaTokenDrift)
    const ariaTokenRun = runRound40Check()
    assert.notEqual(ariaTokenRun.status, 0, 'round40 generator --check fails when aria tokens drift')
    assert.match(ariaTokenRun.stderr, /round40-data: .*fewer tokens does not match response tokens/, 'generator names the aria token drift')
    await writeFile(ariaProofPath, ariaProofOriginal)

    const compactionProofPath = join(round40DriftDir, 'console/docs/proof/r453-compaction-faithfulness.md')
    const compactionProofOriginal = await readFile(compactionProofPath, 'utf8')
    const reductionDrift = compactionProofOriginal.replace('19,208 to 2,527 (86.84% reduction', '19,208 to 2,527 (86.85% reduction')
    assert.notEqual(reductionDrift, compactionProofOriginal, 'the negative test changes the character reduction')
    await writeFile(compactionProofPath, reductionDrift)
    const reductionRun = runRound40Check()
    assert.notEqual(reductionRun.status, 0, 'round40 generator --check fails when character reduction drifts')
    assert.match(reductionRun.stderr, /round40-data: .*character reduction does not match/, 'generator names the reduction drift')
    await writeFile(compactionProofPath, compactionProofOriginal)

    const groundingProofPath = join(round40DriftDir, 'console/docs/proof/r451-grounding-check.md')
    const groundingProofOriginal = await readFile(groundingProofPath, 'utf8')
    const capsDrift = groundingProofOriginal.replace('20 sentences, 240 characters per', '20 sentences, per')
    assert.notEqual(capsDrift, groundingProofOriginal, 'the negative test removes a grounding cap')
    await writeFile(groundingProofPath, capsDrift)
    const capsRun = runRound40Check()
    assert.notEqual(capsRun.status, 0, 'round40 generator --check fails when a grounding cap is lost')
    assert.match(capsRun.stderr, /round40-data: .*R451 list caps: expected figure is missing/, 'generator names the missing grounding cap')
    await writeFile(groundingProofPath, groundingProofOriginal)

    const browserProofPath = join(round40DriftDir, 'console/docs/proof/r448-browser-tools.md')
    const browserProofOriginal = await readFile(browserProofPath, 'utf8')
    const versionDrift = browserProofOriginal.replace('console version `0.1.76`', 'console version `0.1.77`')
    assert.notEqual(versionDrift, browserProofOriginal, 'the negative test changes the version claim')
    await writeFile(browserProofPath, versionDrift)
    const versionRun = runRound40Check()
    assert.notEqual(versionRun.status, 0, 'round40 generator --check fails on a version drift')
    assert.match(versionRun.stderr, /round40-data: .*version claim 0\.1\.77 drifted from src\/facts\.ts version 0\.1\.76/, 'generator names the version drift')
  } finally {
    await rm(round40DriftDir, { recursive: true, force: true })
  }

  assert.ok(packageJson.scripts.build.includes('node scripts/round40-data.mjs'), 'site build regenerates Round 40 data')
  assert.ok(packageJson.scripts.build.indexOf('round40-data.mjs') > packageJson.scripts.build.indexOf('speed-data.mjs'), 'Round 40 data runs after speed data')
  assert.ok(packageJson.scripts.build.indexOf('round40-data.mjs') < packageJson.scripts.build.indexOf('agent-skill-data.mjs'), 'Round 40 data runs before agent-skill data')
  assert.ok(verifyGenerated.includes("id: 'site-round40'"), 'verify:generated includes the Round 40 gate')
  assert.ok(verifyGenerated.includes("artifact: 'src/round40.generated.json'"), 'verify:generated names round40.generated.json')
  assert.ok(verifyGenerated.includes("command: 'node scripts/round40-data.mjs --check'"), 'verify:generated runs the Round 40 generator check')
  assert.ok(layoutsSource.includes("s('browser-intelligence', 'BrowserIntelligence', 'duo', 'tall'"), 'layouts metadata includes browser-intelligence as a duo tall section')
  assert.ok(homeSource.includes("deferred('browser-intelligence'"), 'Home lazy-loads browser-intelligence')
  assert.ok(homeSource.includes("import('../sections/BrowserIntelligence')"), 'Home imports BrowserIntelligence on demand')
  assert.ok(homeSource.includes("'browser-intelligence': LazyBrowserIntelligence"), 'Home renders browser-intelligence')
  assert.ok(!homeSource.includes('import { BrowserIntelligence }'), 'BrowserIntelligence is not a static import')
  assert.ok(pos('browser-intelligence') > pos('speed') && pos('browser-intelligence') < pos('whats-new'), 'browser-intelligence sits after speed before whats-new')
  const browserNavSource = await readFile(join(root, 'src', 'sections', 'Nav.tsx'), 'utf8')
  assert.ok(browserNavSource.includes('const SECTION_IDS = [') && browserNavSource.includes("'browser-intelligence'"), 'Nav tracks the browser-intelligence section')
  const browserSource = await readFile(join(root, 'src', 'sections', 'BrowserIntelligence.tsx'), 'utf8')
  assert.equal(POLISH_RAW.test(browserSource), false, 'browser-intelligence section source has no Polish diacritics')
  assert.ok(browserSource.includes("from '../round40.generated.json'"), 'BrowserIntelligence reads the generated Round 40 data')
  assert.ok(browserSource.includes('useLazyCopy'), 'BrowserIntelligence uses six-language lazy copy')
  assert.ok(browserSource.includes('useDraw'), 'BrowserIntelligence uses the shared draw animation hook')
  assert.ok(browserSource.includes('aria-labelledby='), 'BrowserIntelligence has an accessible section heading')
  for (const marker of [
    'data-browser-aria-bar=',
    'data-browser-aria-chart',
    'data-browser-aria-cost',
    'data-browser-aria-sample',
    'data-browser-truncation-row=',
    'data-browser-performance',
    'data-browser-network',
    'data-browser-aria',
    'data-browser-limits',
    'data-browser-docs',
    'data-browser-proof-perf',
    'data-browser-proof-aria',
    'data-browser-snapshot',
    'b.proof',
    'a.proof',
  ]) {
    assert.ok(browserSource.includes(marker), `BrowserIntelligence.tsx has ${marker}`)
  }
  const accuracySource = await readFile(join(root, 'src', 'sections', 'Accuracy.tsx'), 'utf8')
  for (const marker of [
    "from '../round40.generated.json'",
    'data-quality-trust',
    'data-trust-compaction',
    'data-trust-compaction-chart',
    'data-trust-compaction-bar=',
    'data-trust-compaction-model',
    'data-trust-compaction-model',
    'data-trust-grounding',
    'data-trust-grounding-pass',
    'data-trust-grounding-fail',
    'data-trust-grounding-output',
    'data-trust-grounding-caps',
    'data-trust-proof-grounding',
    'useDraw',
    'lazy.trust',
  ]) {
    assert.ok(accuracySource.includes(marker), `Accuracy.tsx trust block has ${marker}`)
  }
  assert.ok(lazyEnSource.includes("browserIntelligence: (typeof lazyEn)['browserIntelligence']"), 'LazyCopy type includes browserIntelligence')
  assert.ok(lazyEnSource.includes("trust: (typeof lazyEn)['trust']"), 'LazyCopy type includes trust')

  const browserCopies: Record<string, any> = {}
  const trustCopies: Record<string, any> = {}
  for (const code of LANGS) {
    browserCopies[code] = (await lazyFor(code)).browserIntelligence
    trustCopies[code] = (await lazyFor(code)).trust
  }
  assert.ok(browserCopies.en && trustCopies.en, 'English lazy copy has browserIntelligence and trust')
  const browserShape = featureShape(browserCopies.en)
  const trustShape = featureShape(trustCopies.en)
  for (const code of LANGS) {
    const copy = browserCopies[code]
    assert.ok(copy, `${code} lazy copy has browserIntelligence`)
    assert.deepEqual(featureShape(copy), browserShape, `${code} browserIntelligence copy has the same shape as EN`)
    assert.ok(typeof copy.title === 'string' && copy.title.trim().length > 0, `${code} browserIntelligence title is present`)
    assert.ok(typeof copy.eyebrow === 'string' && copy.eyebrow.trim().length > 0, `${code} browserIntelligence eyebrow is present`)
    if (code !== 'en') assert.notEqual(copy.title, browserCopies.en.title, `${code} browserIntelligence title is translated`)
    const browserText = [
      JSON.stringify(copy),
      copy.sub('0.1.76', 400, 53),
      copy.ariaChartNote('Chromium Headless Shell 141.0.7390.37', 23),
      copy.ariaSaving('53.5%', '53.1%'),
      copy.ariaCharsStat('5,042', '2,364', '2,678'),
      copy.ariaTokensStat('1,514', '704', '810'),
      copy.ariaRefsBody('@e8', '@e3', 'buyer@example.test'),
      copy.perfBody('LCP, INP, CLS, TTFB', 800, 15000),
      copy.networkBody(50, 200, 200),
      copy.ariaBody(200, 400, '8000', '50000'),
      copy.ariaCapsBody(23, 23),
      copy.ariaTruncationRow('maxNodes 6', 6, 23, '953', '299', 'node_cap'),
      copy.limitsBody('Chromium Headless Shell 141.0.7390.37'),
      copy.snapshot('0.1.76', 400, 53, 88, 20, 7),
    ].join(' ')
    for (const term of [
      'browser_performance', 'browser_network', 'browser_inspect', '@eN', 'LCP, INP, CLS, TTFB', '@e8', '@e3',
      'buyer@example.test', 'Core Web Vitals', 'maxNodes', 'maxChars', '200', '400', '8000', '50000',
      'truncated: true', 'omittedNodes', 'nextCursor',
      'Chromium Headless Shell 141.0.7390.37', '0.1.76', '400', '53', '88', '20', '7',
    ]) {
      assert.ok(browserText.includes(term), `${code} browserIntelligence copy keeps ${term}`)
    }

    const trCopy = trustCopies[code]
    assert.ok(trCopy, `${code} lazy copy has trust`)
    assert.deepEqual(featureShape(trCopy), trustShape, `${code} trust copy has the same shape as EN`)
    assert.ok(typeof trCopy.title === 'string' && trCopy.title.trim().length > 0, `${code} trust title is present`)
    assert.ok(typeof trCopy.eyebrow === 'string' && trCopy.eyebrow.trim().length > 0, `${code} trust eyebrow is present`)
    if (code !== 'en') assert.notEqual(trCopy.title, trustCopies.en.title, `${code} trust title is translated`)
    const trustText = [
      JSON.stringify(trCopy),
      trCopy.compactionBody(12, '2026-12-22'),
      trCopy.compactionChartNote('41.8%', '92.9%'),
      trCopy.compactionSaving('86.84%'),
      trCopy.compactionDeterministic(12, 12),
      trCopy.compactionTokens('4,807', '636'),
      trCopy.compactionPerTask('41.8%', '92.9%'),
      trCopy.compactionFrozen('2026-12-22', '81f94c242d2b'),
      trCopy.compactionModelBody('EVAL_MODEL_API_KEY', 'OPENAI_API_KEY'),
      trCopy.groundingCaps('50', '20', '240', '50', '2000'),
    ].join(' ')
    for (const term of [
      'R453 · T178', 'R451 · T176', 'agent_efficiency_verify_grounding', 'path:line', 'path:start-end', 'explicitSourceUrls',
      'out_...', 'trun_...', 'art_...', 'unverifiableReferences', 'sourceCoverage', 'available: false', 'truncated',
      '12', 'EVAL_MODEL_API_KEY', 'OPENAI_API_KEY', 'pending key', '50', '20', '240', '2000', '2026-12-22',
    ]) {
      assert.ok(trustText.includes(term), `${code} trust copy keeps ${term}`)
    }
    if (code !== 'pl') {
      assert.equal(POLISH_ONLY.test(browserText), false, `${code} browserIntelligence copy has no Polish-only diacritics`)
      assert.equal(POLISH_ONLY.test(trustText), false, `${code} trust copy has no Polish-only diacritics`)
    }
  }
  const round40PlSource = await readFile(join(root, 'src', 'i18n', 'copy', 'lazy-pl.ts'), 'utf8')
  const round40PlBlock = round40PlSource.slice(round40PlSource.indexOf('  browserIntelligence: {'))
  assert.ok(round40PlBlock.length > 0 && round40PlBlock.includes('  trust: {'), 'Polish lazy copy source has browserIntelligence and trust blocks')
  assert.equal(POLISH_RAW.test(round40PlBlock), false, 'Polish Round 40 copy source uses only \\uXXXX escapes')
  assert.ok(/\\u[0-9a-f]{4}/.test(round40PlBlock), 'Polish Round 40 copy source carries unicode escapes')

  const { BrowserIntelligence } = await import('../../src/sections/BrowserIntelligence.tsx')
  for (const lang of LANGS) {
    const container = win.document.createElement('div')
    win.document.body.appendChild(container)
    const rootEl = createRoot(container)
    await act(async () => {
      rootEl.render(
        createElement(I18nProvider, {
          initial: { lang, t: baseCopy[lang] },
          children: createElement(BrowserIntelligence),
        }),
      )
      await new Promise((resolve) => setTimeout(resolve, 80))
    })
    for (
      let attempt = 0;
      attempt < 40 &&
      (container.querySelectorAll('[data-browser-aria-bar]').length !== 2 || container.querySelectorAll('[data-browser-truncation-row]').length !== 3);
      attempt++
    ) {
      await act(async () => {
        await new Promise((resolve) => setTimeout(resolve, 30))
      })
    }
    assert.ok(container.querySelector('#browser-intelligence[data-browser-intelligence]'), `${lang}: browser-intelligence section renders`)
    assert.deepEqual(
      Array.from(container.querySelectorAll('[data-browser-aria-bar]')).map((el) => el.getAttribute('data-browser-aria-bar')),
      ['text', 'aria'],
      `${lang}: text and aria token bars render in order`,
    )
    assert.deepEqual(
      Array.from(container.querySelectorAll('[data-browser-truncation-row]')).map((el) => el.getAttribute('data-browser-truncation-row')),
      ['node-cap', 'max-chars', 'combined'],
      `${lang}: three truncation runs render`,
    )
    const fmt = (value: number, digits = 0) => formatNumber(value, lang, digits)
    const chart = container.querySelector('[data-browser-aria-chart] [role="img"]')
    assert.ok(chart, `${lang}: browser-intelligence chart has an accessible label`)
    const chartLabel = chart?.getAttribute('aria-label') ?? ''
    for (const term of [fmt(1514), fmt(704), browserCopies[lang].ariaTextLabel, browserCopies[lang].ariaAriaLabel]) {
      assert.ok(chartLabel.includes(term), `${lang}: browser chart label includes ${term}`)
    }
    const sample = container.querySelector('[data-browser-aria-sample]')
    assert.equal(sample?.getAttribute('role'), 'region', `${lang}: aria sample is a keyboard-focusable region`)
    assert.equal(sample?.getAttribute('tabindex'), '0', `${lang}: aria sample is focusable`)
    const sampleText = sample?.textContent ?? ''
    for (const term of ['heading', 'Checkout accessibility fixture', 'textbox', '@e3', 'Email address', 'checkbox', '@e6', 'button', '@e8', 'Place order']) {
      assert.ok(sampleText.includes(term), `${lang}: aria sample includes ${term}`)
    }
    assert.equal(container.querySelector('[data-browser-docs]')?.getAttribute('href'), 'https://github.com/LukaszZAtos/mcp-aio/blob/main/console/docs/browser.md')
    assert.equal(container.querySelector('[data-browser-proof-perf]')?.getAttribute('href'), 'https://github.com/LukaszZAtos/mcp-aio/blob/main/console/docs/proof/r448-browser-tools.md')
    assert.equal(container.querySelector('[data-browser-proof-aria]')?.getAttribute('href'), 'https://github.com/LukaszZAtos/mcp-aio/blob/main/console/docs/proof/r455-aria-snapshot.md')
    const rendered = container.textContent ?? ''
    for (const term of [
      fmt(1514), fmt(704), fmt(5042), fmt(2364), fmt(2678), fmt(810), `${fmt(53.5, 1)}%`, `${fmt(53.1, 1)}%`,
      fmt(23), fmt(200), fmt(400), fmt(8000), fmt(50000), fmt(953), fmt(299), fmt(1122), fmt(346), fmt(886), fmt(278),
      'node_cap', 'max_chars', 'browser_performance', 'browser_network', 'browser_inspect', '@e8', '@e3',
      'buyer@example.test', 'No browser session is attached.', 'Chromium Headless Shell 141.0.7390.37',
      'console/docs/browser.md', 'console/docs/proof/r448-browser-tools.md', 'console/docs/proof/r455-aria-snapshot.md',
      'LCP, INP, CLS, TTFB', 'maxNodes', 'maxChars', 'truncated: true', 'omittedNodes', 'nextCursor',
    ]) {
      assert.ok(rendered.includes(term), `${lang}: rendered browser-intelligence section mentions ${term}`)
    }
    const copy = browserCopies[lang]
    assert.ok(rendered.includes(copy.title), `${lang}: rendered browser-intelligence title is localized`)
    assert.ok(rendered.includes(copy.ariaChartTitle), `${lang}: rendered browser chart title is localized`)
    assert.ok(rendered.includes(copy.perfTitle) && rendered.includes(copy.networkTitle), `${lang}: tool headings are present`)
    assert.ok(rendered.includes(copy.limitsTitle) && rendered.includes(copy.limitsBody(round40.aria.browser)), `${lang}: limits copy matches`)
    assert.ok(rendered.includes(copy.snapshot('0.1.76', 400, 53, 88, 20, 7)), `${lang}: snapshot copy matches`)
    assert.ok(rendered.includes(copy.ariaTruncationRow(copy.ariaTruncNodeLabel, 6, 23, fmt(953), fmt(299), 'node_cap')), `${lang}: node-cap truncation row matches`)
    if (lang !== 'pl') assert.equal(POLISH_ONLY.test(rendered), false, `${lang}: rendered browser section has no Polish-only diacritics`)
    await act(async () => { rootEl.unmount() })
    container.remove()
  }

  // R459 / T184: dated GitHub MCP bridge recipe, operator guidance only. The
  // Connect section carries a localized callout; the docs recipe keeps the
  // toolset, /readonly, SecretStore, untrusted text, audit and failure notes.
  const recipeDoc = await readFile(join(root, 'console', 'docs', 'hosts', 'github-mcp-recipe.md'), 'utf8')
  for (const marker of [
    '2026-12-22', 'T184 / R459', 'https://api.githubcopilot.com/mcp/', '/readonly',
    'X-MCP-Toolsets', '/x/{toolset}', 'mcp_bridge_add', 'secretName', 'secret_set',
    'SecretStore', 'untrusted', '_untrustedContent', 'mcp_bridge_audit', 'mcp_bridge_sync',
    'mcp_bridge_repin', '401', '403', '404', '<GITHUB_TOKEN>', '<SERVER_ID>',
    'No live GitHub', 'no general custom-header',
  ]) {
    assert.ok(recipeDoc.includes(marker), `R459 recipe doc mentions ${marker}`)
  }
  for (const [file, link] of [
    ['hosts/README.md', 'github-mcp-recipe.md'],
    ['upstream-probes.md', 'hosts/github-mcp-recipe.md'],
    ['README.md', 'hosts/github-mcp-recipe.md'],
    ['research/federation-brief.md', '../hosts/github-mcp-recipe.md'],
  ]) {
    const doc = await readFile(join(root, 'console', 'docs', file), 'utf8')
    assert.ok(doc.includes(link), `${file} links the GitHub MCP recipe`)
  }
  const connectSource = await readFile(join(root, 'src', 'sections', 'Connect.tsx'), 'utf8')
  for (const marker of [
    'data-github-recipe', 'lazy.connect.recipe', 'recipe.points.map', 'recipe.linkLabel',
    'recipe.href', 'target="_blank"', 'rel="noreferrer"',
  ]) {
    assert.ok(connectSource.includes(marker), `Connect section renders GitHub recipe with ${marker}`)
  }
  assert.ok(!/built-in GitHub connector/.test(recipeDoc), 'recipe doc does not claim a built-in GitHub connector')
  const recipeNotes: Record<string, string> = {
    en: 'Guidance, not a built-in connector',
    pl: 'Wskaz\\u00f3wki, a nie wbudowany konektor',
    de: 'Hinweis, kein eingebauter Konnektor',
    es: 'Guía, no un conector integrado',
    fr: 'Guide, pas un connecteur intégré',
    uk: 'Настанова, не вбудований конектор',
  }
  for (const lang of LANGS) {
    const copySource = await readFile(join(root, 'src', 'i18n', 'copy', `lazy-${lang}.ts`), 'utf8')
    const recipeStart = copySource.indexOf('    recipe: {')
    assert.ok(recipeStart >= 0, `${lang} connect copy has the GitHub recipe`)
    const recipeEnd = copySource.indexOf('\n    gateway: {', recipeStart)
    assert.ok(recipeEnd > recipeStart, `${lang} GitHub recipe sits before the gateway copy`)
    const block = copySource.slice(recipeStart, recipeEnd)
    for (const marker of [
      'GitHub MCP', '/x/issues/readonly', 'X-MCP-Toolsets', 'mcp_bridge_add', 'secret_set',
      'secretName', '_untrustedContent', 'mcp_bridge_audit', 'mcp_bridge_repin',
      'console/docs/hosts/github-mcp-recipe.md', 'note:', 'linkLabel:', 'href:',
    ]) {
      assert.ok(block.includes(marker), `${lang} GitHub recipe copy mentions ${marker}`)
    }
    assert.ok(block.includes(recipeNotes[lang]!), `${lang} GitHub recipe has its localized guidance note`)
    assert.ok(!/gh[pousr]_[A-Za-z0-9]{20,}|github_pat_[A-Za-z0-9_]{20,}/.test(block), `${lang} GitHub recipe has no token value`)
    if (lang === 'pl') {
      assert.match(block, /\\u00f3/, 'pl GitHub recipe uses \\uXXXX escapes')
      assert.equal(POLISH_RAW.test(block), false, 'pl GitHub recipe source has no raw Polish characters')
    } else {
      assert.equal(POLISH_ONLY.test(block), false, `${lang} GitHub recipe source has no Polish-only diacritics`)
    }
  }
  const taskPlan = JSON.parse(await readFile(join(root, 'console', 'docs', 'continuous-improvement-tasks.json'), 'utf8'))
  const planRound40 = taskPlan.rounds.find((entry: any) => entry.round === 40)
  assert.equal(planRound40.landed, 10, 'Round 40 plan landed count includes T174, T183 and T184')
  assert.equal(planRound40.tasks.find((task: any) => task.taskIds.includes('T184')).status, 'landed', 'T184 is marked landed in the plan')
  assert.equal(planRound40.tasks.find((task: any) => task.taskIds.includes('T174')).status, 'landed', 'T174 is marked landed in the plan')

  const { Accuracy } = await import('../../src/sections/Accuracy.tsx')
  for (const lang of LANGS) {
    const container = win.document.createElement('div')
    win.document.body.appendChild(container)
    const rootEl = createRoot(container)
    await act(async () => {
      rootEl.render(
        createElement(I18nProvider, {
          initial: { lang, t: baseCopy[lang] },
          children: createElement(Accuracy),
        }),
      )
      await new Promise((resolve) => setTimeout(resolve, 80))
    })
    for (
      let attempt = 0;
      attempt < 40 && container.querySelectorAll('[data-trust-compaction-bar]').length !== 2;
      attempt++
    ) {
      await act(async () => {
        await new Promise((resolve) => setTimeout(resolve, 30))
      })
    }
    assert.ok(container.querySelector('#quality'), `${lang}: quality section renders`)
    assert.ok(container.querySelector('#quality [data-quality-trust]'), `${lang}: trust block renders inside quality`)
    assert.deepEqual(
      Array.from(container.querySelectorAll('[data-trust-compaction-bar]')).map((el) => el.getAttribute('data-trust-compaction-bar')),
      ['full', 'compacted'],
      `${lang}: compaction bars render in order`,
    )
    const fmt = (value: number, digits = 0) => formatNumber(value, lang, digits)
    const trustDate = new Date('2026-12-22T00:00:00Z').toLocaleDateString(
      { en: 'en-US', pl: 'pl-PL', de: 'de-DE', es: 'es-ES', fr: 'fr-FR', uk: 'uk-UA' }[lang],
      { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' },
    )
    const chart = container.querySelector('[data-trust-compaction-chart] [role="img"]')
    assert.ok(chart, `${lang}: trust chart has an accessible label`)
    const chartLabel = chart?.getAttribute('aria-label') ?? ''
    for (const term of [fmt(19208), fmt(2527), trustCopies[lang].compactionOriginalLabel, trustCopies[lang].compactionCompactedLabel]) {
      assert.ok(chartLabel.includes(term), `${lang}: compaction chart label includes ${term}`)
    }
    const failOutput = container.querySelector('[data-trust-grounding-output]')?.textContent ?? ''
    for (const term of [
      'Broken line src/demo.ts:99.', 'src/demo.ts:99', 'line_out_of_range', 'lineCount', '3',
      'unsupportedSentences', 'status', 'unsupported', 'This plain claim has no matching source in the turn.',
    ]) {
      assert.ok(failOutput.includes(term), `${lang}: grounding failure output includes ${term}`)
    }
    const passOutput = container.querySelector('[data-trust-grounding-pass]')?.textContent ?? ''
    for (const term of ['src/demo.ts:2', 'src/demo.ts:1-3', 'verifiedReferences']) {
      assert.ok(passOutput.includes(term), `${lang}: grounding pass output includes ${term}`)
    }
    assert.equal(
      container.querySelector('[data-trust-proof-grounding]')?.getAttribute('href'),
      'https://github.com/LukaszZAtos/mcp-aio/blob/main/console/docs/proof/r451-grounding-check.md',
      `${lang}: grounding proof link renders`,
    )
    const rendered = container.textContent ?? ''
    for (const term of [
      fmt(19208), fmt(2527), fmt(4807), fmt(636), `${fmt(86.84, 2)}%`, `${fmt(41.79, 1)}%`, `${fmt(92.93, 1)}%`,
      '12/12', trustDate, 'EVAL_MODEL_API_KEY', 'OPENAI_API_KEY', 'pending key', '81f94c242d2b',
      'src/demo.ts:99', 'line_out_of_range', 'lineCount', 'Broken line src/demo.ts:99.', 'unsupportedSentences',
      'status', 'unsupported', 'unverifiableReferences', 'sourceCoverage', 'available: false',
      'explicitSourceUrls', 'console/docs/proof/r453-compaction-faithfulness.md',
      'console/docs/proof-agent-ux/compaction-faithfulness.md', 'console/docs/proof/r451-grounding-check.md',
      fmt(50), fmt(20), fmt(240), fmt(2000),
    ]) {
      assert.ok(rendered.includes(term), `${lang}: rendered trust block mentions ${term}`)
    }
    const trCopy = trustCopies[lang]
    assert.ok(rendered.includes(trCopy.title), `${lang}: rendered trust title is localized`)
    assert.ok(rendered.includes(trCopy.compactionModelTitle), `${lang}: rendered model-half title is localized`)
    assert.ok(rendered.includes(trCopy.compactionModelStatus), `${lang}: rendered model-half status is localized`)
    assert.ok(rendered.includes(trCopy.compactionModelPending), `${lang}: rendered model-half honesty note matches`)
    assert.ok(rendered.includes(trCopy.groundingTitle), `${lang}: rendered grounding title is localized`)
    assert.ok(rendered.includes(trCopy.groundingCaps(fmt(50), fmt(20), fmt(240), fmt(50), fmt(2000))), `${lang}: rendered grounding caps match`)
    if (lang !== 'pl') assert.equal(POLISH_ONLY.test(rendered), false, `${lang}: rendered trust block has no Polish-only diacritics`)
    await act(async () => { rootEl.unmount() })
    container.remove()
  }

  // R463: install chooser for the agent the reader already uses.
  assert.equal(INSTALL_ENDPOINT, START_ENDPOINT, 'R463 chooser uses the documented remote endpoint')
  assert.equal(INSTALL_GATEWAY_TOOL_COUNT, 5, 'R463 gateway profile exposes five tools')
  assert.deepEqual(INSTALL_GATEWAY_TOOLS, ['tool_search', 'tool_describe', 'tool_dispatch', 'code_mode_exec', 'submit_feedback'], 'R463 gateway tool names come from generated troubleshooting data')
  const installIds = [
    'claude-desktop', 'claude-code', 'cursor', 'vscode', 'windsurf', 'kiro', 'hermes', 'codex',
    'gemini-cli', 'copilot-cli', 'goose', 'zed', 'continue', 'opencode', 'antigravity', 'grok-build',
  ]
  assert.deepEqual(INSTALL_HOSTS.map((host) => host.id), installIds, 'R463 chooser covers the documented hosts in order')
  const catalog = JSON.parse(await readFile(join(root, 'src', 'hosts.generated.json'), 'utf8')) as {
    endpoint: string
    hosts: Array<{ id: string; configPath: string; docPath: string; config: string }>
  }
  assert.equal(catalog.endpoint, INSTALL_ENDPOINT, 'R463 generated catalog endpoint matches')
  const generatedById = new Map(catalog.hosts.map((host) => [host.id, host]))
  const realConfigPath = /(^|[\s(])(~\/|\.\/|\.(cursor|vscode|gemini|mcp|codex|devin|kiro|grok|github)|~[A-Za-z0-9_./-]*|[A-Za-z0-9_./-]+\.(json|jsonc|toml|yaml|yml))/;
  const hostReadme = await readFile(join(root, 'console', 'docs', 'hosts', 'README.md'), 'utf8')
  for (const host of INSTALL_HOSTS) {
    const generated = generatedById.get(host.id)
    assert.ok(generated, `R463 ${host.id} exists in src/hosts.generated.json`)
    assert.ok(realConfigPath.test(generated!.configPath), `R463 ${host.id} has a real checked config path in the host registry`)
    assert.equal(host.config, generated!.config, `R463 ${host.id} config equals the generated host registry config`)
    assert.equal(host.docPath, generated!.docPath, `R463 ${host.id} doc path equals the generated host registry doc path`)
    assert.ok(host.config.includes(INSTALL_ENDPOINT), `R463 ${host.id} config uses the documented remote endpoint`)
    const doc = await readFile(join(root, host.docPath), 'utf8')
    for (const path of host.paths) {
      const jsonc = path.replace(/\.jsonc$/, '.json(c)')
      assert.ok(doc.includes(path) || hostReadme.includes(path) || doc.includes(jsonc) || hostReadme.includes(jsonc), `R463 ${host.id} path comes from the host docs: ${path}`)
    }
    for (const command of host.commands) {
      assert.ok(command.code.includes(INSTALL_ENDPOINT), `R463 ${host.id} command uses the documented endpoint`)
      for (const line of command.code.split('\n')) {
        const hermesAdd = host.id === 'hermes' && line === `hermes mcp add mcp-aio --url ${INSTALL_ENDPOINT} --auth oauth`
        if (hermesAdd) {
          assert.ok(doc.includes(`hermes mcp add mcp-aio --url ${INSTALL_ENDPOINT}`), 'R463 Hermes add command comes from hermes.md')
          assert.ok(doc.includes('--auth oauth') && hostReadme.includes('--auth oauth'), 'R463 Hermes add --auth oauth comes from the docs')
        } else {
          assert.ok(doc.includes(line) || hostReadme.includes(line), `R463 ${host.id} command comes from the host docs: ${line}`)
        }
        assert.ok(!/aenv_[A-Za-z0-9]{8,}|sk-[A-Za-z0-9]{8,}|ghp_[A-Za-z0-9]{8,}/.test(line), `R463 ${host.id} command has no secret value`)
      }
    }
  }
  for (const excluded of ['inspector', 'openclaw', 'postman', 'microsoft-365-copilot']) {
    assert.ok(!INSTALL_HOSTS.some((host) => host.id === excluded), `R463 ${excluded} is left out for lack of a verified config path`)
    const generated = generatedById.get(excluded)
    assert.ok(generated, `R463 ${excluded} is still in the generated host catalog`)
    assert.equal(realConfigPath.test(generated!.configPath), false, `R463 ${excluded} registry configPath is not a real file path`)
  }
  assert.ok(!INSTALL_HOSTS.some((host) => /openclaw|postman|microsoft-365|inspector/i.test(`${host.id} ${host.label}`)), 'R463 excluded hosts are not listed in the chooser')
  const hermes = INSTALL_HOSTS.find((host) => host.id === 'hermes')!
  assert.equal(hermes.label, 'Hermes Agent', 'R463 Hermes Agent is labelled as its users expect')
  assert.ok(hermes.config.includes('mcp_servers:') && hermes.config.includes('auth: oauth'), 'R463 Hermes config uses mcp_servers and auth: oauth')
  assert.ok(hermes.commands.some((command) => command.code.includes('hermes mcp add') && command.code.includes('hermes mcp login') && command.code.includes('hermes mcp test') && command.code.includes('hermes mcp list')), 'R463 Hermes commands cover add, login, test and list')

  const chooserEn = await readFile(join(root, 'src', 'i18n', 'copy', 'install-chooser-en.ts'), 'utf8')
  const chooserPl = await readFile(join(root, 'src', 'i18n', 'copy', 'install-chooser-pl.ts'), 'utf8')
  assert.equal(POLISH_RAW.test(chooserPl), false, 'R463 Polish chooser copy source uses only \\uXXXX escapes')
  assert.ok(chooserPl.includes('\\u') && chooserPl.includes('u0142'), 'R463 Polish chooser copy is escaped')
  for (const lang of ['en', 'pl', 'de', 'es', 'fr', 'uk']) {
    const source = await readFile(join(root, 'src', 'i18n', 'copy', `install-chooser-${lang}.ts`), 'utf8')
    for (const id of installIds) {
      assert.ok(
        source.includes(`'${id}': {`) || source.includes(`\n    ${id}: {`),
        `R463 ${lang} chooser has a copy block for ${id}`,
      )
    }
    assert.ok(source.includes('panelAria:') && source.includes('copyAria:') && source.includes('success:'), `R463 ${lang} chooser has localized labels and success line`)
    if (lang !== 'pl') assert.equal(POLISH_ONLY.test(source), false, `R463 ${lang} chooser has no Polish-only diacritics`)
    const lazySource = await readFile(join(root, 'src', 'i18n', 'copy', `lazy-${lang}.ts`), 'utf8')
    const cap = { en: 'En', pl: 'Pl', de: 'De', es: 'Es', fr: 'Fr', uk: 'Uk' }[lang]
    assert.ok(lazySource.includes(`import { installChooser${cap} } from './install-chooser-${lang}'`), `R463 ${lang} lazy copy imports its chooser copy`)
    assert.ok(lazySource.includes(`chooser: installChooser${cap},`), `R463 ${lang} lazy install copy exposes the chooser`)
  }
  assert.ok(chooserEn.includes('five tools'), 'R463 EN chooser success copy names the five tools in words')
  const chooserComponent = await readFile(join(root, 'src', 'components', 'InstallChooser.tsx'), 'utf8')
  for (const marker of [
    'data-install-chooser', 'type="radio"', 'name="install-host"', 'grid-cols-1', 'sm:grid-cols-2', 'lg:grid-cols-4',
    'data-install-host-list', 'data-install-panel', 'overflow-x-auto', 'whitespace-pre', 'CopyButton',
    'role="region"', 'aria-label={c.panelAria', 'ariaLabel={c.copyAria', 'c.success(active.label, tools)',
    'INSTALL_ENDPOINT', 'INSTALL_LOCAL_STDIO', 'INSTALL_GATEWAY_TOOLS', 'INSTALL_HOSTS.map',
  ]) {
    assert.ok(chooserComponent.includes(marker), `R463 InstallChooser.tsx has ${marker}`)
  }
  assert.ok(!/https:\/\/mcp\.zielu\.uk/.test(chooserComponent), 'R463 chooser takes the endpoint from generated data, not a literal')
  const installSection = await readFile(join(root, 'src', 'sections', 'Install.tsx'), 'utf8')
  assert.ok(installSection.includes('<InstallChooser />'), 'R463 Install section renders the chooser')
  const installData = await readFile(join(root, 'src', 'install-chooser-data.ts'), 'utf8')
  for (const marker of ['install-chooser.generated.json', 'INSTALL_LOCAL_STDIO', 'INSTALL_GATEWAY_TOOLS', 'GENERATED_HOSTS', 'HOST_LABEL_OVERRIDES', 'console/docs/hosts']) {
    assert.ok(installData.includes(marker), `R463 install-chooser-data.ts has ${marker}`)
  }
  const html = await readFile(join(root, 'index.html'), 'utf8')
  const noscript = html.slice(html.indexOf('<noscript>'), html.indexOf('</noscript>'))
  assert.ok(noscript.includes('Install for the agent you already use'), 'R463 noscript has the install chooser heading')
  assert.ok(noscript.includes(INSTALL_ENDPOINT), 'R463 noscript names the remote endpoint')
  assert.ok(noscript.includes('node console/dist-server/stdio.mjs --profile gateway'), 'R463 noscript names the local stdio command')
  for (const host of INSTALL_HOSTS) {
    assert.ok(noscript.includes(host.label), `R463 noscript lists ${host.label}`)
    assert.ok(noscript.includes(host.paths[0]!), `R463 noscript gives ${host.id} config path`)
    const configLines = host.config.split('\n').filter((line) => line.trim().length > 0)
    for (const line of configLines) {
      assert.ok(noscript.includes(line.replaceAll('&', '&amp;').replaceAll('<', '&lt;')), `R463 noscript shows ${host.id} config line: ${line}`)
    }
    assert.ok(noscript.includes(`${host.label}: mcp-aio connected with five tools:`), `R463 noscript gives ${host.id} success line`)
  }
  assert.ok(!/aenv_[A-Za-z0-9]{8,}|sk-[A-Za-z0-9]{8,}|ghp_[A-Za-z0-9]{8,}/.test(html), 'R463 index.html noscript has no secret value')

  // R468: generated install chooser data from the host registry, installer paths and docs.
  const chooserGeneratedPath = join(root, 'src', 'install-chooser.generated.json')
  const chooserGeneratedText = await readFile(chooserGeneratedPath, 'utf8')
  const chooserGenerated = JSON.parse(chooserGeneratedText) as {
    generatedBy: string
    sources: Record<string, string>
    endpoint: string
    localStdio: string
    counts: { registry: number; included: number; excluded: number }
    hosts: Record<string, { name: string; docPath: string; paths: string[]; config: string; commands: Array<{ id: string; file: string; code: string }> }>
    excluded: Array<{ id: string; reason: string; registryConfigPath: string }>
  }
  assert.equal(chooserGenerated.generatedBy, 'scripts/install-chooser-data.mjs', 'R468 chooser data names its generator')
  assert.equal(chooserGenerated.sources.hostConfigs, 'console/src/lib/agent-panel.ts', 'R468 chooser data records the host registry source')
  assert.equal(chooserGenerated.sources.setupHosts, 'console/agent-env-mcp-server/src/setup-installer.ts', 'R468 chooser data records the installer host and path source')
  assert.equal(chooserGenerated.sources.hostDocs, 'console/docs/hosts', 'R468 chooser data records the host docs source')
  assert.equal(chooserGenerated.sources.installMatrix, 'console/scripts/install-matrix.mjs', 'R468 chooser data records the install matrix source')
  assert.deepEqual(chooserGenerated.counts, { registry: 20, included: 16, excluded: 4 }, 'R468 chooser counts cover the full host registry')
  assert.equal(chooserGenerated.endpoint, INSTALL_ENDPOINT, 'R468 chooser endpoint matches the generated registry endpoint')
  assert.equal(chooserGenerated.endpoint, catalog.endpoint, 'R468 chooser endpoint matches src/hosts.generated.json')
  assert.equal(chooserGenerated.localStdio, INSTALL_LOCAL_STDIO, 'R468 local stdio line comes from generated data')
  assert.equal(POLISH_RAW.test(chooserGeneratedText), false, 'R468 generated chooser data contains no Polish diacritics')
  assert.deepEqual(Object.keys(chooserGenerated.hosts), installIds, 'R468 generated chooser has the sixteen hosts in order')
  for (const host of INSTALL_HOSTS) {
    const generatedHost = chooserGenerated.hosts[host.id]
    assert.ok(generatedHost, `R468 ${host.id} exists in the generated chooser data`)
    assert.equal(host.docPath, generatedHost!.docPath, `R468 ${host.id} doc path comes from generated data`)
    assert.deepEqual(host.paths, generatedHost!.paths, `R468 ${host.id} paths come from generated data`)
    assert.equal(host.config, generatedHost!.config, `R468 ${host.id} config comes from generated data`)
    assert.deepEqual(host.commands, generatedHost!.commands, `R468 ${host.id} commands come from generated data`)
    assert.equal(host.label, host.id === 'windsurf' ? 'Windsurf (Devin Desktop)' : generatedHost!.name, `R468 ${host.id} label stays reader-facing prose`)
    for (const command of host.commands) {
      for (const line of command.code.split('\n')) {
        const urls = [...line.matchAll(/https?:\/\/[^\s"'`]+/g)].map((match) => match[0])
        for (const url of urls) {
          assert.equal(url, chooserGenerated.endpoint, `R468 ${host.id} remote command URL matches the registry endpoint`)
        }
        const flags = [...line.matchAll(/(?:^|\s)(--[A-Za-z0-9-]+)/g)].map((match) => match[1]!)
        for (const flag of flags) {
          const hostDoc = await readFile(join(root, host.docPath), 'utf8')
          assert.ok(hostDoc.includes(flag) || hostReadme.includes(flag), `R468 ${host.id} command flag ${flag} is documented in repository docs`)
        }
      }
    }
  }
  assert.deepEqual(
    chooserGenerated.excluded.map((entry) => entry.id),
    ['inspector', 'openclaw', 'postman', 'microsoft-365-copilot'],
    'R468 four registry hosts without a verified config path are recorded as excluded',
  )
  for (const excluded of chooserGenerated.excluded) {
    assert.ok(excluded.reason.includes(excluded.registryConfigPath), `R468 excluded ${excluded.id} records the registry reason`)
    assert.ok(excluded.reason.includes('no verified config file path'), `R468 excluded ${excluded.id} reason explains the exclusion`)
    assert.ok(!chooserGenerated.hosts[excluded.id], `R468 excluded ${excluded.id} is absent from generated hosts`)
    assert.ok(!INSTALL_HOSTS.some((host) => host.id === excluded.id), `R468 excluded ${excluded.id} is absent from the chooser`)
  }
  assert.equal(INSTALL_LOCAL_STDIO, 'node console/dist-server/stdio.mjs --profile gateway', 'R468 local stdio line stays unchanged')
  const localStdioTokens = INSTALL_LOCAL_STDIO.split(/\s+/)
  assert.equal(localStdioTokens[0], 'node', 'R468 local stdio names the node runtime')
  await access(join(root, localStdioTokens[1]!))
  assert.ok(hostReadme.includes(localStdioTokens[1]!), 'R468 local stdio entry is named in console/docs/hosts/README.md')
  assert.ok(hostReadme.includes(localStdioTokens[2]!) && hostReadme.includes(localStdioTokens[3]!), 'R468 local stdio flags exist in repository docs')
  const setupInstallerSource = await readFile(join(root, 'console', 'agent-env-mcp-server', 'src', 'setup-installer.ts'), 'utf8')
  assert.ok(setupInstallerSource.includes(localStdioTokens[2]!) && setupInstallerSource.includes(`'${localStdioTokens[3]}'`), 'R468 local stdio flags exist in the installer')
  assert.equal(new URL(INSTALL_ENDPOINT).searchParams.get('profile'), localStdioTokens[3], 'R468 local stdio profile matches the registry endpoint profile')

  const {
    buildInstallChooserData,
    installChooserDataSource,
  } = await import('../../scripts/lib/install-chooser-data.mjs')
  const chooserDocs: Record<string, string> = {}
  for (const name of (await readdir(join(root, 'console', 'docs', 'hosts'))).filter((item) => item.endsWith('.md'))) {
    chooserDocs[`console/docs/hosts/${name}`] = await readFile(join(root, 'console', 'docs', 'hosts', name), 'utf8')
  }
  const rebuiltChooser = await buildInstallChooserData({
    hostConfigsSource: await readFile(join(root, 'console', 'src', 'lib', 'agent-panel.ts'), 'utf8'),
    setupInstallerSource,
    configSnippetsSource: await readFile(join(root, 'console', 'agent-env-mcp-server', 'src', 'config-snippets.ts'), 'utf8'),
    legacyHostsSource: await readFile(join(root, 'console', 'agent-env-mcp-server', 'src', 'hostconfig.ts'), 'utf8'),
    installMatrixSource: await readFile(join(root, 'console', 'scripts', 'install-matrix.mjs'), 'utf8'),
    docs: chooserDocs,
    localStdioEntryExists: true,
  })
  assert.equal(
    installChooserDataSource(rebuiltChooser),
    chooserGeneratedText,
    'R468 src/install-chooser.generated.json is fresh from the host registry, installer paths and host docs',
  )
  const chooserCheck = spawnSync(process.execPath, [join(root, 'scripts', 'install-chooser-data.mjs'), '--check'], {
    cwd: root,
    encoding: 'utf8',
  })
  assert.equal(chooserCheck.status, 0, `R468 generator --check passes: ${chooserCheck.stderr}`)
  assert.match(chooserCheck.stdout, /install-chooser-data: src\/install-chooser\.generated\.json matches the host registry/, 'R468 generator --check reports freshness')

  const chooserDriftDir = await mkdtemp(join(tmpdir(), 'r468-chooser-drift-'))
  try {
    const driftInputs = [
      'console/src/lib/agent-panel.ts',
      'console/agent-env-mcp-server/src/setup-installer.ts',
      'console/agent-env-mcp-server/src/config-snippets.ts',
      'console/agent-env-mcp-server/src/hostconfig.ts',
      'console/scripts/install-matrix.mjs',
      'src/install-chooser.generated.json',
      ...Object.keys(chooserDocs),
    ]
    for (const relative of driftInputs) {
      await mkdir(dirname(join(chooserDriftDir, relative)), { recursive: true })
      await copyFile(join(root, relative), join(chooserDriftDir, relative))
    }
    await mkdir(join(chooserDriftDir, 'console', 'dist-server'), { recursive: true })
    await writeFile(join(chooserDriftDir, 'console', 'dist-server', 'stdio.mjs'), '// local stdio entry placeholder for the drift check\n')
    const runChooserCheck = () => spawnSync(process.execPath, [join(root, 'scripts', 'install-chooser-data.mjs'), '--check'], {
      cwd: root,
      encoding: 'utf8',
      env: { ...process.env, MCP_AIO_DIR: chooserDriftDir },
    })
    const driftFresh = runChooserCheck()
    assert.equal(driftFresh.status, 0, `R468 generator --check passes in the temporary tree: ${driftFresh.stderr}`)
    const panelDriftPath = join(chooserDriftDir, 'console', 'src', 'lib', 'agent-panel.ts')
    const panelDriftSource = await readFile(panelDriftPath, 'utf8')
    assert.ok(panelDriftSource.includes("configPath: '.cursor/mcp.json'"), 'R468 drift test finds the cursor registry path')
    await writeFile(panelDriftPath, panelDriftSource.replace("configPath: '.cursor/mcp.json'", "configPath: '.cursor/mcp.drift.json'"))
    const driftRun = runChooserCheck()
    assert.notEqual(driftRun.status, 0, 'R468 generator --check fails when a registry path drifts')
    assert.match(driftRun.stderr, /install-chooser-data: .*stale/, 'R468 generator names the stale chooser data')
  } finally {
    await rm(chooserDriftDir, { recursive: true, force: true })
  }

  const chooserPackage = JSON.parse(await readFile(join(root, 'package.json'), 'utf8')) as { scripts: { build: string } }
  const buildScript = chooserPackage.scripts.build
  assert.ok(buildScript.includes('node scripts/install-chooser-data.mjs'), 'R468 site build regenerates install chooser data')
  assert.ok(buildScript.indexOf('install-chooser-data.mjs') > buildScript.indexOf('hosts-catalog.mjs'), 'R468 chooser data runs after the host catalogue')
  assert.ok(buildScript.indexOf('install-chooser-data.mjs') < buildScript.indexOf('build-id.mjs'), 'R468 chooser data runs before the build-id check')
  const chooserVerifyGenerated = await readFile(join(root, 'console', 'scripts', 'verify-generated.mts'), 'utf8')
  assert.ok(chooserVerifyGenerated.includes("id: 'site-install-chooser'"), 'R468 verify:generated includes the install chooser gate')
  assert.ok(chooserVerifyGenerated.includes("artifact: 'src/install-chooser.generated.json'"), 'R468 verify:generated names install-chooser.generated.json')
  assert.ok(chooserVerifyGenerated.includes("command: 'node scripts/install-chooser-data.mjs --check'"), 'R468 verify:generated runs the chooser generator check')

  // R464: code-intelligence section with real symbol_trace and code_impact examples.
  assert.deepEqual([...CODE_INTELLIGENCE_TOOLS], ['symbol_trace', 'code_impact'], 'R464 names both code-intelligence tools')
  assert.equal(CODE_INTELLIGENCE_GROUP, 'files', 'R464 group matches the tool registry')
  assert.deepEqual([...CODE_INTELLIGENCE_PROFILES], ['orchestrator', 'full'], 'R464 standard profiles match the registry')
  const catalogData = await readFile(join(root, 'src', 'catalog-data.ts'), 'utf8')
  for (const tool of CODE_INTELLIGENCE_TOOLS) {
    const toolLine = catalogData.split('\n').find((line) => line.includes(`name: "${tool}"`))
    assert.ok(toolLine, `R464 ${tool} exists in src/catalog-data.ts`)
    assert.ok(toolLine.includes('groups: ["files"]'), `R464 ${tool} is in the files group`)
    assert.ok(toolLine.includes('profiles: ["orchestrator","full"]'), `R464 ${tool} is in the standard orchestrator and full profiles`)
    assert.ok(toolLine.includes('Side effects: read-only.'), `R464 ${tool} is read-only`)
  }
  for (const path of [CODE_INTELLIGENCE_DOC, CODE_INTELLIGENCE_PROOF]) {
    await access(join(root, path))
  }
  const r472Proof = await readFile(join(root, CODE_INTELLIGENCE_PROOF), 'utf8')
  for (const term of [
    'console/agent-env-mcp-server/src/lib/code-health.ts:417',
    'console/agent-env-mcp-server/src/tools/symbols.ts:10',
    'symbols.ts:643',
    '298 files scanned',
    'direct_import',
    'score 50',
  ]) {
    assert.ok(r472Proof.includes(term), `R464 r472 proof backs ${term}`)
  }
  const codeHealthLines = (await readFile(join(root, 'console', 'agent-env-mcp-server', 'src', 'lib', 'code-health.ts'), 'utf8')).split('\n')
  assert.ok(codeHealthLines[416]?.includes('export async function analyzeCodeHealth('), 'R464 analyzeCodeHealth is defined at code-health.ts:417')
  const symbolsLines = (await readFile(join(root, 'console', 'agent-env-mcp-server', 'src', 'tools', 'symbols.ts'), 'utf8')).split('\n')
  assert.ok(symbolsLines[9]?.includes('analyzeCodeHealth,'), 'R464 analyzeCodeHealth is imported at symbols.ts:10')
  const registerSymbolLine = symbolsLines.findIndex((line) => line.includes('export function registerSymbolTools(')) + 1
  const analyzeCodeHealthCallLine = symbolsLines.findIndex((line) => line.includes('const data = await analyzeCodeHealth(')) + 1
  assert.ok(registerSymbolLine > 0 && symbolsLines[registerSymbolLine - 1]?.includes('export function registerSymbolTools('), 'R464 registerSymbolTools declaration line is discoverable in symbols.ts')
  assert.ok(analyzeCodeHealthCallLine > 0 && symbolsLines[analyzeCodeHealthCallLine - 1]?.includes('const data = await analyzeCodeHealth('), 'R464 analyzeCodeHealth call line is discoverable in symbols.ts')
  assert.ok(CODE_INTELLIGENCE_IMPACT_OUTPUT.includes(`"line": ${registerSymbolLine}`), `R464 code_impact example points at the real registerSymbolTools declaration line (${registerSymbolLine})`)
  assert.ok(CODE_INTELLIGENCE_SYMBOL_OUTPUT.includes(`"line": ${analyzeCodeHealthCallLine}`), `R464 symbol_trace example points at the real analyzeCodeHealth call line (${analyzeCodeHealthCallLine})`)
  assert.equal(CODE_INTELLIGENCE_COMMANDS.symbol_trace, 'symbol_trace {"symbol":"analyzeCodeHealth","path":"console/agent-env-mcp-server/src","maxResults":5}', 'R464 trace command matches the real run input')
  assert.equal(CODE_INTELLIGENCE_COMMANDS.code_impact, 'code_impact {"symbol":"analyzeCodeHealth","maxResults":5}', 'R464 impact command matches the real run input')
  for (const term of [
    '"file": "console/agent-env-mcp-server/src/lib/code-health.ts"',
    '"line": 417',
    '"kind": "definition"',
    '"file": "console/agent-env-mcp-server/src/tools/symbols.ts"',
    '"line": 10',
    '"kind": "import"',
    `"line": ${analyzeCodeHealthCallLine}`,
    '"kind": "reference"',
    '"filesScanned": 298',
    '"partial": true',
    'result is partial.',
  ]) {
    assert.ok(CODE_INTELLIGENCE_SYMBOL_OUTPUT.includes(term), `R464 symbol_trace example shows ${term}`)
  }
  assert.ok(CODE_INTELLIGENCE_SYMBOL_OUTPUT.includes('\n  ...\n'), 'R464 symbol_trace example is marked shortened')
  for (const term of [
    '"file": "console/agent-env-mcp-server/src/tools/symbols.ts"',
    '"reason": "direct_import"',
    '"name": "registerSymbolTools"',
    `"line": ${registerSymbolLine}`,
    '"score": 50',
    '"rank": 1',
    '"filesScanned": 417',
    '"partial": true',
    '"truncated": true',
    'result is partial.',
  ]) {
    assert.ok(CODE_INTELLIGENCE_IMPACT_OUTPUT.includes(term), `R464 code_impact example shows ${term}`)
  }
  assert.ok(CODE_INTELLIGENCE_IMPACT_OUTPUT.includes('\n  ...\n'), 'R464 code_impact example is marked shortened')
  const ciCopies: Record<string, string> = {}
  for (const lang of LANGS) {
    const copy = await readFile(join(root, 'src', 'i18n', 'copy', `code-intelligence-${lang}.ts`), 'utf8')
    ciCopies[lang] = copy
    assert.ok(copy.includes('symbols.ts:643'), lang + ' summary points to the current analyzeCodeHealth call')
    if (lang === 'en') {
      assert.ok(copy.includes('export type CodeIntelligenceCopy = {'), 'en code-intelligence copy exports the shared type')
    } else {
      assert.ok(copy.includes("import type { CodeIntelligenceCopy } from './code-intelligence-en'"), `${lang} code-intelligence copy uses the shared type`)
    }
    for (const marker of [
      'eyebrow:', 'title:', 'sub:', 'realBadge:', 'realNote:', 'excerptLabel:', 'inputLabel:',
      'symbolAsk:', 'impactAsk:', 'symbolSummary:', 'impactSummary:', 'copyAria:', 'outputAria:',
      'readOnlyTitle:', 'readOnlyBody:', 'groupLabel:', 'profilesLabel:', 'limitsTitle:', 'limits: [', 'sourceLabel:',
    ]) {
      assert.ok(copy.includes(marker), `${lang} code-intelligence copy has ${marker}`)
    }
    if (lang === 'pl') {
      assert.equal(POLISH_RAW.test(copy), false, 'pl code-intelligence copy has no raw Polish diacritics')
      assert.ok(copy.includes('\\u017c'), 'pl code-intelligence copy uses \\uXXXX escapes')
    } else {
      assert.equal(POLISH_ONLY.test(copy), false, `${lang} code-intelligence copy has no Polish-only diacritics`)
    }
    const lazy = await readFile(join(root, 'src', 'i18n', 'copy', `lazy-${lang}.ts`), 'utf8')
    const cap = `${lang[0]!.toUpperCase()}${lang.slice(1)}`
    assert.ok(lazy.includes(`import { codeIntelligence${cap} } from './code-intelligence-${lang}'`), `${lang} lazy copy imports code intelligence`)
    assert.ok(lazy.includes(`codeIntelligence: codeIntelligence${cap},`), `${lang} lazy copy exposes code intelligence`)
  }
  assert.ok(ciCopies.pl.includes('\\u00b7'), 'pl code-intelligence copy escapes the middle dot')
  assert.ok(ciCopies.en.includes('orchestrator and full'), 'en copy names the standard profiles')
  assert.ok(ciCopies.en.includes('read-only'), 'en copy states read-only')
  assert.ok(ciCopies.en.includes('need no setup'), 'en copy states no setup')
  assert.ok(ciCopies.en.includes('A hit is a hint, not proof'), 'en copy states the hint limit')
  assert.ok(ciCopies.en.includes('Dynamic imports and string-built paths are not seen'), 'en copy states the dynamic limit')
  assert.ok(ciCopies.en.includes('partial: true'), 'en copy states the partial limit')
  const ciSection = await readFile(join(root, 'src', 'sections', 'CodeIntelligence.tsx'), 'utf8')
  for (const marker of [
    'data-code-intelligence', 'SectionHeading', 'CopyButton', 'data-code-intelligence-output={example.tool}',
    'ariaLabel={c.copyAria(example.tool)}', 'role="region"', 'tabIndex={0}', 'whitespace-pre-wrap', 'break-words',
    'CODE_INTELLIGENCE_SYMBOL_OUTPUT', 'CODE_INTELLIGENCE_IMPACT_OUTPUT', 'CODE_INTELLIGENCE_PROFILES.map',
    'CODE_INTELLIGENCE_DOC', 'CODE_INTELLIGENCE_PROOF', 'data-code-intelligence-note', 'data-code-intelligence-limits',
  ]) {
    assert.ok(ciSection.includes(marker), `R464 CodeIntelligence.tsx has ${marker}`)
  }
  const ciLayouts = await readFile(join(root, 'src', 'sections', 'layouts.ts'), 'utf8')
  assert.ok(ciLayouts.includes("'code-intelligence'"), 'R464 section order includes code-intelligence')
  assert.ok(ciLayouts.includes("s('code-intelligence', 'CodeIntelligence', 'duo', 'tall'"), 'R464 layout spec matches the section rhythm')
  const ciHome = await readFile(join(root, 'src', 'pages', 'Home.tsx'), 'utf8')
  for (const marker of ["deferred('code-intelligence'", "import('../sections/CodeIntelligence')", "'code-intelligence': LazyCodeIntelligence"]) {
    assert.ok(ciHome.includes(marker), `R464 Home.tsx has ${marker}`)
  }
  const ciData = await readFile(join(root, 'src', 'code-intelligence-data.ts'), 'utf8')
  for (const marker of [
    'String.raw', 'r472-symbol-trace-code-impact.md', 'console/docs/code-intelligence.md',
    'CODE_INTELLIGENCE_GROUP', 'CODE_INTELLIGENCE_PROFILES', 'CODE_INTELLIGENCE_COMMANDS',
  ]) {
    assert.ok(ciData.includes(marker), `R464 code-intelligence-data.ts has ${marker}`)
  }

  // R465: profile picker with real tools/list cost numbers from the generated report.
  const profileCost = JSON.parse(await readFile(join(root, 'src', 'profile-token-cost.generated.json'), 'utf8'))
  const expectedProfileCosts = [
    ['gateway', 5, 2270],
    ['minimal', 22, 11459],
    ['coding', 40, 19420],
    ['orchestrator', 62, 35187],
    ['research', 181, 82669],
    ['ops', 232, 107118],
    ['full', 400, 186202],
  ]
  assert.equal(profileCost.profiles.length, 7, 'R465 generated profile report has seven profiles')
  assert.equal(profileCost.tokenEstimate, 'ceil(jsonChars / 4)', 'R465 generated report states the token estimate rule')
  assert.equal(profileCost.generatedAt, tokenCostData.generatedAt, 'R465 generated report has the same recorded generation time')
  assert.deepEqual(
    profileCost.profiles.map((row: any) => [row.id, row.tools, row.estimatedTokens]),
    expectedProfileCosts,
    'R465 profile cost rows match the generated report',
  )
  const r465ProofPath = join(root, 'console', 'docs', 'proof', 'r465-site-profile-costs.md')
  await access(r465ProofPath)
  const r465Proof = await readFile(r465ProofPath, 'utf8')
  for (const term of [
    'src/profile-token-cost.generated.json',
    '5c065853d4a74115a94b30bec8fe89ca4ab3bb5a',
    '2026-12-23T00:52:52.339Z',
    '170,186',
    '2,270',
    '172,456',
    'gateway', 'minimal', 'coding', 'orchestrator', 'research', 'ops', 'full',
  ]) {
    assert.ok(r465Proof.includes(term), `R465 proof records ${term}`)
  }
  const gatewayGatewaySource = await readFile(join(root, 'console', 'agent-env-mcp-server', 'src', 'tools', 'env.ts'), 'utf8')
  const gatewayProfileBlock = gatewayGatewaySource.slice(gatewayGatewaySource.indexOf("id: 'gateway'"), gatewayGatewaySource.indexOf("id: 'minimal'"))
  assert.ok(gatewayProfileBlock.includes("extraTools: ['tool_search', 'submit_feedback']"), 'R465 gateway profile carries tool_search')
  assert.ok(gatewayGatewaySource.includes("tools: ['tool_dispatch', 'code_mode_exec', 'tool_describe']"), 'R465 gateway group carries tool_dispatch and tool_describe')
  const runtimeSource = await readFile(join(root, 'console', 'agent-env-mcp-server', 'src', 'runtime.ts'), 'utf8')
  assert.ok(runtimeSource.includes('getToolCatalog: () => dispatchCatalogRegistry'), 'R465 tool_search reads the dispatchable catalogue')
  assert.ok(runtimeSource.includes('listDispatchableCatalog: () => dispatchCatalogRegistry'), 'R465 gateway dispatch reads the dispatchable catalogue')
  assert.ok(runtimeSource.includes('isToolDispatchable: (tool) => handlerRegistry.has(tool)'), 'R465 gateway dispatch checks the handler registry')
  assert.ok(runtimeSource.includes('enableHiddenDispatch = !options?.allowedGroups || options.allowedGroups.includes(\'gateway\')'), 'R465 gateway enables hidden dispatch for the whole catalogue')
  const gatewayToolsSource = await readFile(join(root, 'console', 'agent-env-mcp-server', 'src', 'tools', 'gateway.ts'), 'utf8')
  assert.ok(gatewayToolsSource.includes("'tool_search'") || gatewayToolsSource.includes('tool_dispatch'), 'R465 gateway implementation exists')
  const sourcesToolsSource = await readFile(join(root, 'console', 'agent-env-mcp-server', 'src', 'tools', 'sources.ts'), 'utf8')
  assert.ok(sourcesToolsSource.includes("extra?.getToolCatalog") && sourcesToolsSource.includes("const liveCatalog = extra?.getToolCatalog"), 'R465 tool_search searches the live dispatchable catalogue')
  const profileGuideSource = await readFile(join(root, 'src', 'sections', 'ProfileGuide.tsx'), 'utf8')
  for (const marker of [
    'from \'../profile-token-cost.generated.json\'',
    'import { Bars }',
    'data-profile-guide',
    'data-profile-guide-start="gateway"',
    'data-profile-guide-start="code"',
    'g.codeOr',
    'data-profile-guide-worth',
    'data-profile-guide-chart',
    'data-profile-guide-saving',
    'data-profile-guide-tradeoff',
    'data-profile-guide-source',
    'data-profile-guide-row={row.id}',
    'data-profile-guide-card={row.id}',
    'data-profile-guide-badge={row.id}',
    'data-profile-guide-tools={row.id}',
    'data-profile-guide-tokens={row.id}',
    'sm:hidden',
    'hidden max-w-full sm:block',
    'whitespace-nowrap',
    'tone: \'proof\'',
    'tone: \'amber\'',
    'max={full.estimatedTokens}',
  ]) {
    assert.ok(profileGuideSource.includes(marker), `R465 ProfileGuide.tsx has ${marker}`)
  }
  assert.equal(profileGuideSource.includes('MEASURED'), false, 'R465 profile section does not use the old hand-measured manifest')
  assert.equal(POLISH_RAW.test(profileGuideSource), false, 'R465 profile section source has no Polish diacritics')
  const homeSource465 = await readFile(join(root, 'src', 'pages', 'Home.tsx'), 'utf8')
  assert.ok(homeSource465.includes("deferred('profiles'") && homeSource465.includes("import('../sections/ProfileGuide')"), 'R465 profile section stays lazy-loaded')
  const layoutsSource465 = await readFile(join(root, 'src', 'sections', 'layouts.ts'), 'utf8')
  assert.ok(layoutsSource465.includes("s('profiles', 'ProfileGuide', 'table', 'mid'"), 'R465 profile section keeps its layout and rhythm')
  assert.ok(layoutsSource465.includes('real tools/list token costs'), 'R465 layout metadata names the real cost source')
  const profileGuideCopies: Record<string, any> = {}
  for (const code of LANGS) profileGuideCopies[code] = (await lazyFor(code)).profileGuide
  const profileGuideShape = featureShape(profileGuideCopies.en)
  for (const code of LANGS) {
    const copy = profileGuideCopies[code]
    assert.ok(copy, `${code} lazy copy has profileGuide`)
    assert.deepEqual(featureShape(copy), profileGuideShape, `${code} profileGuide copy has the same shape as EN`)
    assert.ok(copy.head.sub('2026-12-23', '2,270', '186,202').includes('2,270'), `${code} profileGuide sub includes gateway cost`)
    assert.ok(copy.head.sub('2026-12-23', '2,270', '186,202').includes('186,202'), `${code} profileGuide sub includes full cost`)
    assert.ok(copy.worthLine.includes('research') && copy.worthLine.includes('ops') && copy.worthLine.includes('full'), `${code} profileGuide worth line names research, ops and full`)
    assert.ok(copy.tradeoffLine.includes('tool_search') && copy.tradeoffLine.includes('tool_describe') && copy.tradeoffLine.includes('tool_dispatch'), `${code} profileGuide trade-off names the gateway tools`)
    assert.ok(copy.tradeoffLine.includes('gateway'), `${code} profileGuide trade-off names gateway`)
    assert.ok(typeof copy.codeOr === 'string' && copy.codeOr.trim().length > 0, `${code} profileGuide separates coding and orchestrator with a word`)
    assert.equal(copy.source.links.length, 2, `${code} profileGuide source lists the generated report and report doc`)
    assert.ok(copy.source.links.some((link: any) => link.label === 'profile-token-cost.generated.json'), `${code} profileGuide links the generated report`)
    assert.ok(copy.source.links.some((link: any) => link.label === 'profile-token-cost.md'), `${code} profileGuide links the report doc`)
    assert.equal(copy.use.gateway.length > 0 && copy.use.minimal.length > 0 && copy.use.coding.length > 0 && copy.use.orchestrator.length > 0 && copy.use.research.length > 0 && copy.use.ops.length > 0 && copy.use.full.length > 0, true, `${code} profileGuide describes all seven profiles`)
    if (code !== 'en') assert.notEqual(copy.head.title, profileGuideCopies.en.head.title, `${code} profileGuide title is translated`)
    if (code !== 'pl') assert.equal(POLISH_ONLY.test(JSON.stringify(copy)), false, `${code} profileGuide copy has no Polish-only diacritics`)
  }
  const pgEn = profileGuideCopies.en
  assert.ok(pgEn.head.title.includes('Which profile should I use'), 'R465 EN title answers which profile to use')
  assert.ok(pgEn.head.sub('2026-12-23', '2,270', '186,202').includes('gateway') && pgEn.head.sub('2026-12-23', '2,270', '186,202').includes('coding or orchestrator'), 'R465 EN sub names gateway and coding/orchestrator starting points')
  assert.ok(pgEn.startGateway.includes('always-on') && pgEn.startCode.includes('Code work'), 'R465 EN start badges name always-on and code work')
  assert.ok(pgEn.worthLine.includes('worth the cost'), 'R465 EN worth line states when to go bigger')
  assert.ok(pgEn.tradeoffLine.includes('every turn'), 'R465 EN trade-off states the per-turn context cost')
  assert.ok(pgEn.tradeoffLine.includes('same permitted tools'), 'R465 EN trade-off states the same permitted tools remain reachable')
  assert.ok(pgEn.tradeoffLine.includes('extra round trips'), 'R465 EN trade-off states the extra round-trip cost')
  assert.ok(pgEn.savingLine('183,932', '82', '2,270', '186,202').includes('183,932'), 'R465 EN saving line includes the real token difference')
  assert.ok(pgEn.chartNote('ceil(jsonChars / 4)').includes('ceil(jsonChars / 4)'), 'R465 EN chart note states the token rule')
  const lazyPlSource465 = await readFile(join(root, 'src', 'i18n', 'copy', 'lazy-pl.ts'), 'utf8')
  const plProfileGuideBlock = lazyPlSource465.slice(lazyPlSource465.indexOf('  profileGuide: {'), lazyPlSource465.indexOf('  pricing: {', lazyPlSource465.indexOf('  profileGuide: {')))
  assert.ok(plProfileGuideBlock.length > 0, 'R465 polish lazy copy has the profileGuide block')
  assert.equal(POLISH_RAW.test(plProfileGuideBlock), false, 'R465 polish profileGuide copy has no raw Polish diacritics')
  assert.equal(/[^\x00-\x7F]/.test(plProfileGuideBlock), false, 'R465 polish profileGuide copy is escape-only')
  assert.ok(/\\u[0-9a-f]{4}/.test(plProfileGuideBlock), 'R465 polish profileGuide copy carries unicode escapes')

  const { ProfileGuide } = await import('../../src/sections/ProfileGuide.tsx')
  const expectedIds = expectedProfileCosts.map(([id]) => String(id))
  for (const lang of LANGS) {
    const container = win.document.createElement('div')
    win.document.body.appendChild(container)
    const rootEl = createRoot(container)
    await act(async () => {
      rootEl.render(
        createElement(I18nProvider, {
          initial: { lang, t: baseCopy[lang] },
          children: createElement(ProfileGuide),
        }),
      )
      await new Promise((resolve) => setTimeout(resolve, 80))
    })
    for (let attempt = 0; attempt < 40 && container.querySelectorAll('[data-profile-guide-row]').length !== 7; attempt++) {
      await act(async () => {
        await new Promise((resolve) => setTimeout(resolve, 30))
      })
    }
    assert.ok(container.querySelector('#profiles[data-profile-guide]'), `${lang}: profile picker renders`)
    assert.deepEqual(
      Array.from(container.querySelectorAll('[data-profile-guide-row]')).map((el) => el.getAttribute('data-profile-guide-row')),
      expectedIds,
      `${lang}: seven desktop profile rows render cheapest first`,
    )
    assert.deepEqual(
      Array.from(container.querySelectorAll('[data-profile-guide-card]')).map((el) => el.getAttribute('data-profile-guide-card')),
      expectedIds,
      `${lang}: seven phone profile cards render cheapest first`,
    )
    const digits = (value: string | null | undefined) => (value ?? '').replace(/[^0-9]/g, '')
    for (const [id, tools, tokens] of expectedProfileCosts) {
      assert.equal(digits(container.querySelector(`[data-profile-guide-tools="${id}"]`)?.textContent), String(tools), `${lang}: ${id} tools match the generated report`)
      assert.equal(digits(container.querySelector(`[data-profile-guide-tokens="${id}"]`)?.textContent), String(tokens), `${lang}: ${id} tokens match the generated report`)
    }
    assert.deepEqual(
      Array.from(container.querySelectorAll('[data-profile-guide-badge]')).map((el) => el.getAttribute('data-profile-guide-badge')),
      ['gateway', 'coding', 'orchestrator'],
      `${lang}: start badges mark gateway, coding and orchestrator`,
    )
    assert.deepEqual(
      Array.from(container.querySelectorAll('[data-profile-guide-card-badge]')).map((el) => el.getAttribute('data-profile-guide-card-badge')),
      ['gateway', 'coding', 'orchestrator'],
      `${lang}: phone start badges mark gateway, coding and orchestrator`,
    )
    assert.ok(container.querySelector('[data-profile-guide-start="gateway"]')?.textContent?.includes('tool_search'), `${lang}: gateway start card names tool_search`)
    assert.ok(container.querySelector('[data-profile-guide-start="code"]')?.textContent?.includes('orchestrator'), `${lang}: code start card names orchestrator`)
    const worth = container.querySelector('[data-profile-guide-worth]')?.textContent ?? ''
    assert.ok(worth.includes('research') && worth.includes('ops') && worth.includes('full'), `${lang}: worth line names research, ops and full`)
    const savingText = digits(container.querySelector('[data-profile-guide-saving]')?.textContent)
    assert.ok(savingText.includes('183932') && savingText.includes('82'), `${lang}: saving line shows the real difference and ratio`)
    const chartSvg = container.querySelector('[data-profile-guide-chart] svg')
    assert.ok(chartSvg, `${lang}: saving chart uses the shared Bars SVG`)
    const chartDesc = digits(chartSvg?.querySelector('desc')?.textContent)
    assert.ok(chartDesc.includes('2270') && chartDesc.includes('186202'), `${lang}: chart desc carries gateway and full token values`)
    const tradeoff = container.querySelector('[data-profile-guide-tradeoff]')?.textContent ?? ''
    assert.ok(tradeoff.includes('tool_search') && tradeoff.includes('tool_describe') && tradeoff.includes('tool_dispatch'), `${lang}: trade-off names the gateway reach tools`)
    const sourceLinks = Array.from(container.querySelectorAll('[data-profile-guide-source] a')).map((el) => el.getAttribute('href') ?? '')
    assert.ok(sourceLinks.some((href) => href.endsWith('/src/profile-token-cost.generated.json')), `${lang}: source links the generated report`)
    assert.ok(sourceLinks.some((href) => href.endsWith('/console/docs/profile-token-cost.md')), `${lang}: source links the report doc`)
    await act(async () => {
      rootEl.unmount()
    })
    container.remove()
  }

  /* R477: memory and search section, data drift, six-language copy and render. */
  const memorySectionSource = await readFile(join(root, 'src', 'sections', 'MemorySearch.tsx'), 'utf8')
  const memoryGenSource = await readFile(join(root, 'scripts', 'memory-data.mjs'), 'utf8')
  const memoryData = JSON.parse(await readFile(join(root, 'src', 'memory.generated.json'), 'utf8'))
  assert.equal(POLISH_RAW.test(memorySectionSource), false, 'R477 memory section source has no Polish diacritics')
  assert.equal(POLISH_RAW.test(memoryGenSource), false, 'R477 memory generator source has no Polish diacritics')
  assert.equal(POLISH_RAW.test(JSON.stringify(memoryData)), false, 'R477 generated memory data has no Polish diacritics')
  assert.ok(memorySectionSource.includes("from '../memory.generated.json'"), 'R477 memory section reads the generated memory data')
  assert.ok(memorySectionSource.includes('useLazyCopy'), 'R477 memory section uses six-language lazy copy')
  assert.ok(memorySectionSource.includes('aria-labelledby='), 'R477 memory section has an accessible heading')
  for (const marker of [
    'data-memory-search',
    'data-memory-demo',
    'data-memory-demo-question',
    'data-memory-demo-answer',
    'data-memory-card',
    'data-memory-isolation',
    'data-memory-profiles',
    'data-memory-stats',
    'data-memory-stat=',
    'data-memory-source',
    'memory-demo-q',
    'memory-demo-a',
    'memory-demo-arrow-line',
  ]) {
    assert.ok(memorySectionSource.includes(marker), `R477 MemorySearch.tsx has ${marker}`)
  }
  const memoryCss = await readFile(join(root, 'src', 'styles.css'), 'utf8')
  assert.ok(memoryCss.includes('@keyframes memory-demo-q') && memoryCss.includes('@keyframes memory-demo-a'), 'R477 memory demo uses CSS keyframes')
  assert.ok(memoryCss.includes('@keyframes memory-demo-line'), 'R477 memory arrow draws with CSS')
  const memoryMotion = memoryCss.slice(memoryCss.indexOf('.memory-demo-q {'))
  assert.ok(memoryMotion.includes('@media (prefers-reduced-motion: reduce)'), 'R477 memory demo has a reduced-motion rule')
  assert.ok(memoryMotion.includes('animation: none !important') && memoryMotion.includes('opacity: 1 !important'), 'R477 reduced motion leaves both cards visible')
  assert.ok(!memoryCss.includes('motion/react'), 'R477 memory demo adds no animation library')

  const memoryPkg = JSON.parse(await readFile(join(root, 'package.json'), 'utf8'))
  assert.ok(String(memoryPkg.scripts?.build ?? '').includes('node scripts/memory-data.mjs'), 'R477 root build runs the memory generator')
  const memoryVerify = await readFile(join(root, 'console', 'scripts', 'verify-generated.mts'), 'utf8')
  assert.ok(memoryVerify.includes("id: 'site-memory'"), 'R477 verify:generated includes the memory gate')
  assert.ok(memoryVerify.includes("artifact: 'src/memory.generated.json'"), 'R477 verify:generated names memory.generated.json')
  assert.ok(memoryVerify.includes("command: 'node scripts/memory-data.mjs --check'"), 'R477 verify:generated runs the memory generator check')
  const memoryCheck = spawnSync(process.execPath, [join(root, 'scripts', 'memory-data.mjs'), '--check'], { cwd: root, encoding: 'utf8' })
  assert.equal(memoryCheck.status, 0, `R477 memory-data --check passes: ${memoryCheck.stderr || memoryCheck.stdout}`)

  assert.equal(memoryData.group, 'memory', 'R477 memory group is memory')
  assert.equal(memoryData.toolCount, 6, 'R477 memory group has 6 tools')
  assert.deepEqual(memoryData.tools, ['memory_set', 'memory_get', 'memory_search', 'memory_list', 'memory_delete', 'memory_consolidate'], 'R477 memory tool names match the registry')
  assert.equal(memoryData.profileCount, 6, 'R477 six profiles list memory tools directly')
  assert.deepEqual(memoryData.profiles.map((p: any) => `${p.id}:${p.count}`), ['minimal:6', 'coding:5', 'orchestrator:6', 'research:6', 'ops:6', 'full:6'], 'R477 per-profile memory tool counts')
  assert.deepEqual(memoryData.profiles.find((p: any) => p.id === 'coding').tools, ['memory_set', 'memory_get', 'memory_search', 'memory_list', 'memory_delete'], 'R477 coding profile leaves out memory_consolidate')
  assert.equal(memoryData.gateway.directTools, 0, 'R477 gateway lists no direct memory tool')
  assert.deepEqual(memoryData.gateway.reachTools, ['tool_search', 'tool_describe', 'tool_dispatch'], 'R477 gateway reach tools')
  const memorySource = await readFile(join(root, 'console', 'agent-env-mcp-server', 'src', 'tools', 'memory.ts'), 'utf8')
  for (const tool of memoryData.tools) assert.ok(memorySource.includes(`'${tool}',`), `R477 source registers ${tool}`)
  assert.equal(memoryData.limits.keyMax, 200, 'R477 key max')
  assert.equal(memoryData.limits.valueMax, 100000, 'R477 value max')
  assert.equal(memoryData.limits.tagMax, 40, 'R477 tag chars max')
  assert.equal(memoryData.limits.tagsMax, 20, 'R477 tags max')
  assert.equal(memoryData.limits.search.queryMax, 400, 'R477 search query max')
  assert.equal(memoryData.limits.search.tagMax, 60, 'R477 search tag max')
  assert.equal(memoryData.limits.search.excerptChars, 220, 'R477 search excerpt chars')
  assert.equal(memoryData.limits.search.excerptBefore, 40, 'R477 search excerpt context')
  assert.equal(memoryData.limits.search.defaultLimit, 20, 'R477 search default limit')
  assert.equal(memoryData.limits.search.maxLimit, 100, 'R477 search max limit')
  assert.equal(memoryData.limits.search.includeSupersededDefault, false, 'R477 superseded notes hidden by default')
  assert.deepEqual(memoryData.limits.search.scoring, { fullQueryKey: 10, fullQueryTags: 6, fullQueryValue: 5, termKey: 4, termTags: 3, termValue: 2 }, 'R477 search scoring matches the store')
  assert.equal(memoryData.limits.list.prefixMax, 200, 'R477 list prefix max')
  assert.equal(memoryData.limits.list.defaultLimit, 50, 'R477 list default limit')
  assert.equal(memoryData.limits.list.maxLimit, 500, 'R477 list max limit')
  assert.equal(memoryData.limits.list.prefixFilter, true, 'R477 list has a prefix filter')
  assert.equal(memoryData.limits.duplicateThreshold, 0.85, 'R477 near-duplicate Jaccard threshold')
  assert.equal(memoryData.limits.consolidate.keysMin, 2, 'R477 consolidate keys min')
  assert.equal(memoryData.limits.consolidate.keysMax, 50, 'R477 consolidate keys max')
  assert.equal(memoryData.limits.consolidate.limitDefault, 20, 'R477 consolidate limit default')
  assert.equal(memoryData.limits.consolidate.limitMax, 50, 'R477 consolidate limit max')
  assert.equal(memoryData.limits.consolidate.staleDaysDefault, 90, 'R477 consolidate stale default')
  assert.equal(memoryData.limits.consolidate.staleDaysMax, 3650, 'R477 consolidate stale max')
  assert.equal(memoryData.limits.consolidate.compareNotesMax, 500, 'R477 consolidate compare cap')
  assert.equal(memoryData.isolation.namespace, 'parent path before the last slash', 'R477 namespace is the parent path')
  assert.equal(memoryData.isolation.dedupeScoped, true, 'R477 dedupe is scoped to a namespace')
  assert.equal(memoryData.isolation.supersedeScoped, true, 'R477 supersession is scoped to a namespace')
  assert.equal(memoryData.rag.tool, 'rag_search', 'R477 recall tool is rag_search')
  assert.equal(memoryData.rag.group, 'rag', 'R477 rag_search lives in group rag')
  assert.deepEqual(memoryData.rag.profiles, ['research', 'full'], 'R477 rag_search profiles are research and full')
  assert.equal(memoryData.rag.queryMax, 1000, 'R477 rag_search query max')
  assert.equal(memoryData.rag.limitDefault, 8, 'R477 rag_search default limit')
  assert.equal(memoryData.rag.limitMax, 25, 'R477 rag_search max limit')
  assert.equal(memoryData.rag.constants.indexMaxChunks, 8192, 'R477 RAG chunk cap')
  assert.equal(memoryData.rag.constants.vectorMaxEntries, 8192, 'R477 RAG vector entry cap')
  assert.equal(memoryData.rag.constants.indexMaxBytes, 16 * 1024 * 1024, 'R477 RAG text byte cap')
  assert.equal(memoryData.rag.constants.vectorMaxBytes, 12 * 1024 * 1024, 'R477 RAG vector byte cap')
  assert.equal(memoryData.rag.constants.vectorMinCosine, 0.25, 'R477 vector-only minimum cosine')
  assert.equal(memoryData.rag.constants.vectorCandidateLimit, 60, 'R477 vector candidate limit')
  assert.equal(memoryData.rag.constants.fusionLexicalScale, 5, 'R477 fusion lexical scale')
  assert.equal(memoryData.rag.constants.fusionLexicalCosineWeight, 0.2, 'R477 ASCII cosine weight')
  assert.equal(memoryData.rag.constants.fusionBilingualCosineWeight, 1, 'R477 bilingual cosine weight')
  assert.equal(memoryData.rag.embed.dim, 128, 'R477 embedder dimension')
  assert.equal(memoryData.rag.embed.model, 'mcp-aio/local-hash-v2-d128', 'R477 embedder model')
  assert.equal(memoryData.rag.embed.algorithm, 'hashed-char3-word-bigram-glossary-v2', 'R477 embedder algorithm')
  assert.equal(memoryData.rag.embed.quantization, 'int8', 'R477 embedder stores int8')
  assert.equal(memoryData.recall.questions, 40, 'R477 frozen recall set has 40 questions')
  assert.equal(memoryData.recall.paraphraseQuestions, 20, 'R477 paraphrase set has 20 questions')
  assert.equal(memoryData.recall.categories.memory, 6, 'R477 frozen set has 6 memory questions')
  assert.deepEqual(memoryData.recall.categories, { tool: 10, doc: 10, constant: 8, proof: 6, memory: 6 }, 'R477 frozen categories')
  assert.deepEqual(memoryData.recall.paraphraseCategories, { tool: 4, doc: 4, constant: 4, proof: 4, memory: 4 }, 'R477 paraphrase categories')
  assert.deepEqual(memoryData.recall.thresholds, { ragRecallAt1Min: 0.65, ragRecallAt5Min: 0.85, ragMedianMsMax: 250, ragP95MsMax: 400 }, 'R477 recall gate thresholds')
  assert.ok(memoryData.sources.docs.includes('console/docs/memory-recall.md') && memoryData.sources.docs.includes('console/docs/vector-memory.md'), 'R477 data records both memory docs')

  // The generator catches drift in the real source files used by the temp tree.
  const memoryTemp = await mkdtemp(join(tmpdir(), 'r477-memory-'))
  try {
    const memoryFiles = [
      memoryData.sources.registry,
      memoryData.sources.memoryTools,
      memoryData.sources.memoryStore,
      memoryData.sources.memoryFacts,
      memoryData.sources.memoryConsolidate,
      memoryData.sources.ragTools,
      memoryData.sources.ragStore,
      memoryData.sources.ragEmbed,
      memoryData.sources.toolsSnapshot,
      memoryData.sources.recallGate,
      memoryData.sources.frozenQuestions,
      `${memoryData.sources.frozenQuestions}.sha256`,
      memoryData.sources.paraphraseQuestions,
      `${memoryData.sources.paraphraseQuestions}.sha256`,
      ...memoryData.sources.docs,
      'src/facts.ts',
      'console/package.json',
    ]
    for (const file of memoryFiles) {
      await mkdir(dirname(join(memoryTemp, file)), { recursive: true })
      await copyFile(join(root, file), join(memoryTemp, file))
    }
    await mkdir(join(memoryTemp, 'src'), { recursive: true })
    await copyFile(join(root, 'src', 'memory.generated.json'), join(memoryTemp, 'src', 'memory.generated.json'))
    const freshTemp = spawnSync(process.execPath, [join(root, 'scripts', 'memory-data.mjs'), '--check'], { cwd: root, encoding: 'utf8', env: { ...process.env, MCP_AIO_DIR: memoryTemp } })
    assert.equal(freshTemp.status, 0, `R477 generator passes on a copied tree: ${freshTemp.stderr || freshTemp.stdout}`)
    const memoryToolsTemp = join(memoryTemp, memoryData.sources.memoryTools)
    const memoryToolsText = await readFile(memoryToolsTemp, 'utf8')
    assert.ok(memoryToolsText.includes(".max(100_000)"), 'R477 temp memory schema has the real value cap')
    await writeFile(memoryToolsTemp, memoryToolsText.replace('.max(100_000)', '.max(99_999)'))
    const driftTemp = spawnSync(process.execPath, [join(root, 'scripts', 'memory-data.mjs'), '--check'], { cwd: root, encoding: 'utf8', env: { ...process.env, MCP_AIO_DIR: memoryTemp } })
    assert.notEqual(driftTemp.status, 0, 'R477 generator fails when a memory schema cap drifts')
    assert.ok(String(driftTemp.stderr).includes('stale'), 'R477 drift failure says the artifact is stale')
  } finally {
    await rm(memoryTemp, { recursive: true, force: true })
  }

  const memoryLayouts = await readFile(join(root, 'src', 'sections', 'layouts.ts'), 'utf8')
  const memoryHome = await readFile(join(root, 'src', 'pages', 'Home.tsx'), 'utf8')
  const memoryNav = await readFile(join(root, 'src', 'sections', 'Nav.tsx'), 'utf8')
  const memoryOrder = memoryLayouts.slice(memoryLayouts.indexOf('export const SECTION_ORDER'), memoryLayouts.indexOf('] as const'))
  const memoryPos = (id: string) => memoryOrder.indexOf(`'${id}'`)
  assert.ok(memoryPos('memory-search') > memoryPos('knowledge') && memoryPos('memory-search') < memoryPos('ai'), 'R477 memory-search sits after knowledge before ai')
  assert.ok(memoryLayouts.includes("s('memory-search', 'MemorySearch', 'duo', 'tall'"), 'R477 layouts metadata includes memory-search')
  assert.ok(memoryHome.includes("deferred('memory-search'"), 'R477 Home lazy-loads memory-search')
  assert.ok(memoryHome.includes("import('../sections/MemorySearch')"), 'R477 Home imports MemorySearch on demand')
  assert.ok(memoryHome.includes("'memory-search': LazyMemorySearch"), 'R477 Home renders memory-search')
  assert.ok(!memoryHome.includes('import { MemorySearch }'), 'R477 MemorySearch is not a static import')
  assert.ok(memoryNav.includes("'memory-search'"), 'R477 Nav tracks the memory-search section')

  const memoryNavLabels: Record<string, string> = {}
  for (const code of LANGS) {
    const shellSource = await readFile(join(root, 'src', 'i18n', 'shell', `${code}.ts`), 'utf8')
    const line = shellSource.split('\n').find((entry) => entry.includes("{ id: 'memory-search'")) ?? ''
    assert.ok(line.length > 0, `${code} shell nav has a memory-search item`)
    const label = (line.match(/label: '([^']+)'/) ?? [])[1] ?? ''
    assert.ok(label.length > 0, `${code} shell nav memory-search has a label`)
    memoryNavLabels[code] = label
    const lazySource = await readFile(join(root, 'src', 'i18n', 'copy', `lazy-${code}.ts`), 'utf8')
    assert.ok(lazySource.includes(`import { memorySearch${code[0]!.toUpperCase()}${code.slice(1)} } from './memory-search-${code}'`), `${code} lazy copy imports memory search copy`)
    assert.ok(lazySource.includes(`memorySearch: memorySearch${code[0]!.toUpperCase()}${code.slice(1)},`), `${code} lazy copy exposes memory search copy`)
  }
  assert.equal(memoryNavLabels.en, 'Memory', 'R477 EN nav label')
  const bs = String.fromCharCode(92)
  const plNavLine = (await readFile(join(root, 'src', 'i18n', 'shell', 'pl.ts'), 'utf8')).split('\n').find((entry) => entry.includes("{ id: 'memory-search'")) ?? ''
  assert.equal(/[^\x00-\x7f]/.test(plNavLine), false, 'R477 PL nav label source has no raw non-ASCII')
  assert.ok(plNavLine.includes(`${bs}u0119`) && plNavLine.includes(`${bs}u0107`), 'R477 PL nav label uses unicode escapes')
  assert.ok(!plNavLine.includes('wyszukiwanie'), 'R477 PL nav label stays short')
  const lazyEnMemory = await readFile(join(root, 'src', 'i18n', 'copy', 'lazy-en.ts'), 'utf8')
  assert.ok(lazyEnMemory.includes("memorySearch: (typeof lazyEn)['memorySearch']"), 'R477 LazyCopy type includes memorySearch')

  const memoryCopyEnSource = await readFile(join(root, 'src', 'i18n', 'copy', 'memory-search-en.ts'), 'utf8')
  const memoryCopyPlSource = await readFile(join(root, 'src', 'i18n', 'copy', 'memory-search-pl.ts'), 'utf8')
  assert.equal(POLISH_RAW.test(memoryCopyEnSource), false, 'R477 EN memory copy source has no Polish diacritics')
  assert.equal(/[^\x00-\x7f]/.test(memoryCopyPlSource), false, 'R477 PL memory copy source is escape-only')
  assert.ok(/\\u[0-9a-f]{4}/.test(memoryCopyPlSource), 'R477 PL memory copy source carries unicode escapes')
  assert.ok(memoryCopyPlSource.includes(`${bs}u0119`), 'R477 PL memory copy uses escaped Polish letters')
  const memoryCopies: Record<string, any> = {}
  for (const code of LANGS) memoryCopies[code] = (await lazyFor(code)).memorySearch
  const memoryShape = featureShape(memoryCopies.en)
  for (const code of LANGS) {
    const copy = memoryCopies[code]
    assert.ok(copy, `${code} lazy copy has memorySearch`)
    assert.deepEqual(featureShape(copy), memoryShape, `${code} memorySearch copy has the same shape as EN`)
    if (code !== 'en') assert.notEqual(copy.title, memoryCopies.en.title, `${code} memorySearch title is translated`)
    if (code !== 'pl') assert.equal(POLISH_ONLY.test(JSON.stringify(copy)), false, `${code} memorySearch copy has no Polish-only diacritics`)
    const copyText = [
      JSON.stringify(copy),
      copy.sub(6, 6, 7, 'memory'),
      copy.cards.saveBody('200', '100,000', '20', '40'),
      copy.cards.searchBody('220', '40', '20', '100'),
      copy.cards.recallBody('128', '0.25', '40', '20', 'research, full', 'rag'),
      copy.isolation.gateway('tool_search, tool_describe, tool_dispatch'),
      copy.statsNote('0.1.76', 'tool_search, tool_describe, tool_dispatch'),
    ].join(' ')
    for (const term of ['memory_set', 'memory_get', 'memory_search', 'memory_list', 'rag_search', 'r344/profile-coding/notes/runbook', 'r344/profile-gateway/notes/runbook', 'tool_search', 'tool_dispatch']) {
      assert.ok(copyText.includes(term), `${code} memorySearch copy keeps ${term}`)
    }
    assert.ok(copyText.includes('100,000'), `${code} memorySearch copy keeps the real value cap`)
    assert.ok(copyText.includes('0.25') || copyText.includes('0,25'), `${code} memorySearch copy keeps the vector cosine threshold`)
  }
  assert.ok(memoryCopies.pl.eyebrow.includes('Pami') && memoryCopies.pl.eyebrow.includes(String.fromCharCode(0x119)), 'R477 PL memory eyebrow decodes the escaped Polish text')
  const plShell = (await import('../../src/i18n/shell/pl.ts')).shellPl
  const plNavItem = plShell.nav.items.find((item) => item.id === 'memory-search')
  assert.equal(plNavItem?.label, `Pami${String.fromCharCode(0x119)}${String.fromCharCode(0x107)}`, 'R477 PL nav label decodes to the short Memory label')
  assert.equal(memoryCopies.en.demo.noteValue, 'The backup runbook lives in docs/runbook.md and restores from the nightly archive.', 'R477 demo uses the real R461 fixture note')
  assert.equal(memoryCopies.en.demo.noteKey, 'r344/profile-coding/notes/runbook', 'R477 demo uses a real R461 fixture key')

  const { MemorySearch } = await import('../../src/sections/MemorySearch.tsx')
  for (const lang of LANGS) {
    const container = win.document.createElement('div')
    win.document.body.appendChild(container)
    const rootEl = createRoot(container)
    await act(async () => {
      rootEl.render(
        createElement(I18nProvider, {
          initial: { lang, t: baseCopy[lang] },
          children: createElement(MemorySearch),
        }),
      )
      await new Promise((resolve) => setTimeout(resolve, 80))
    })
    for (let attempt = 0; attempt < 60 && container.querySelectorAll('[data-memory-stat]').length !== 15; attempt++) {
      await act(async () => {
        await new Promise((resolve) => setTimeout(resolve, 30))
      })
    }
    const section = container.querySelector('#memory-search[data-memory-search]')
    assert.ok(section, `${lang}: memory-search section renders`)
    assert.equal(section!.getAttribute('aria-labelledby'), 'memory-search-title', `${lang}: memory section is labelled by its heading`)
    assert.ok(container.querySelector('#memory-search-title')?.textContent?.trim(), `${lang}: memory section heading renders`)
    assert.equal(container.querySelectorAll('[data-memory-tool]').length, 6, `${lang}: six memory tool chips`)
    assert.deepEqual(Array.from(container.querySelectorAll('[data-memory-tool]')).map((el) => el.getAttribute('data-memory-tool')), memoryData.tools, `${lang}: memory tool chips match the registry`)
    assert.equal(container.querySelectorAll('[data-memory-profile]').length, 6, `${lang}: six profile chips`)
    const codingProfile = container.querySelector('[data-memory-profile="coding"]')
    assert.equal(codingProfile?.getAttribute('data-memory-profile-count'), '5', `${lang}: coding profile shows five memory tools`)
    assert.ok(codingProfile?.textContent?.includes('memory') === false && codingProfile?.textContent?.includes('coding'), `${lang}: coding profile chip names the profile`)
    const demo = container.querySelector('[data-memory-demo]')
    assert.ok(demo, `${lang}: animated demo renders`)
    assert.ok(demo?.querySelector('[data-memory-demo-question]')?.className?.includes('memory-demo-q'), `${lang}: question uses the CSS enter animation`)
    assert.ok(demo?.querySelector('[data-memory-demo-answer]')?.className?.includes('memory-demo-a'), `${lang}: answer uses the CSS return animation`)
    assert.ok(demo?.querySelector('.memory-demo-arrow-line'), `${lang}: arrow uses the CSS draw animation`)
    assert.ok(demo?.querySelector('[data-memory-demo-question]')?.textContent?.includes(memoryCopies[lang].demo.question), `${lang}: demo shows the localized question`)
    const answerText = demo?.querySelector('[data-memory-demo-answer]')?.textContent ?? ''
    assert.ok(answerText.includes('r344/profile-coding/notes/runbook'), `${lang}: demo answer shows the note key`)
    assert.ok(answerText.includes('The backup runbook lives in docs/runbook.md and restores from the nightly archive.'), `${lang}: demo answer shows the remembered fact`)
    assert.ok(container.querySelectorAll('[data-memory-card]').length === 3, `${lang}: save, search and recall cards render`)
    const isolation = container.querySelector('[data-memory-isolation]')?.textContent ?? ''
    assert.ok(isolation.includes('r344/profile-gateway/notes/runbook') && isolation.includes('r344/profile-coding/notes/runbook'), `${lang}: isolation card shows both profile keys`)
    assert.ok(isolation.includes('tool_search') && isolation.includes('tool_describe') && isolation.includes('tool_dispatch'), `${lang}: isolation card names the gateway reach tools`)
    assert.equal(container.querySelectorAll('[data-memory-stat]').length, 15, `${lang}: fifteen generated stat tiles render`)
    const statValues = Object.fromEntries(Array.from(container.querySelectorAll('[data-memory-stat]')).map((el) => [el.getAttribute('data-memory-stat'), el.getAttribute('data-memory-value')]))
    assert.equal(statValues.tools, '6/memory', `${lang}: generated tool stat`)
    assert.equal(statValues.profiles, '6/7', `${lang}: generated profile stat`)
    assert.equal(statValues.keyMax, '200', `${lang}: generated key stat`)
    assert.equal(statValues.valueMax, '100000', `${lang}: generated value stat`)
    assert.equal(statValues.tags, '20/40', `${lang}: generated tag stat`)
    assert.equal(statValues.duplicate, '0.85', `${lang}: generated duplicate stat`)
    assert.equal(statValues.searchLimit, '20/100', `${lang}: generated search limit stat`)
    assert.equal(statValues.listLimit, '50/500', `${lang}: generated list limit stat`)
    assert.equal(statValues.ragChunks, '8192', `${lang}: generated RAG chunks stat`)
    assert.equal(statValues.ragBytes, '16/12', `${lang}: generated RAG bytes stat`)
    assert.equal(statValues.vectorDim, '128', `${lang}: generated vector dimension stat`)
    assert.equal(statValues.vectorCosine, '0.25', `${lang}: generated vector cosine stat`)
    assert.equal(statValues.frozenSet, '40+20', `${lang}: generated frozen set stat`)
    assert.equal(statValues.gate, '0.65/0.85', `${lang}: generated recall gate stat`)
    assert.equal(statValues.latency, '250/400', `${lang}: generated recall latency stat`)
    const sourceLinks = Array.from(container.querySelectorAll('[data-memory-source]')).map((el) => el.getAttribute('href') ?? '')
    assert.equal(sourceLinks.length, 6, `${lang}: six source links render`)
    for (const suffix of ['/src/memory.generated.json', '/scripts/memory-data.mjs', '/console/agent-env-mcp-server/src/tools/memory.ts', '/console/docs/memory-recall.md', '/console/docs/vector-memory.md']) {
      assert.ok(sourceLinks.some((href) => href.endsWith(suffix)), `${lang}: source links ${suffix}`)
    }
    if (lang === 'pl') assert.ok((section?.textContent ?? '').includes('Pami' + String.fromCharCode(0x119) + String.fromCharCode(0x107)), 'pl: rendered memory text uses decoded Polish letters')
    await act(async () => {
      rootEl.unmount()
    })
    container.remove()
  }


  // R526: Hermes install guide in six languages with own text and own screenshot,
  // three real-data charts and the R526 feature point in every locale.
  const r526Data = await readFile(join(root, 'src', 'round526-data.ts'), 'utf8')
  assert.ok(r526Data.includes('166.1') && r526Data.includes('200.5') && r526Data.includes('66.7'), 'R526 charts read the real latency and recommendation effect numbers')
  const r364 = await readFile(join(root, 'console', 'docs', 'proof', 'r364-round34-kpi.md'), 'utf8')
  assert.ok(r364.includes('166.1') && r364.includes('200.5'), 'R526 latency rows match the R364 proof')
  const r526ChartSource = await readFile(join(root, 'src', 'components', 'charts', 'Round526Charts.tsx'), 'utf8')
  for (const token of ['GROUP_COUNTS', 'ROUND526_LATENCY', 'ROUND526_EFFECT', 'useDraw', '--color-brand', '--color-amber', '--color-proof', '--color-warn', 'data-r526-chart="groups"', 'data-r526-chart="latency"', 'data-r526-chart="effect"']) {
    assert.ok(r526ChartSource.includes(token), `R526 chart source includes ${token}`)
  }
  assert.ok(r526ChartSource.includes("transform: drawn ? 'scaleX(1)' : 'scaleX(0)'"), 'R526 chart animation uses the draw gate (reduced motion stays still)')
  const r526SpeedSource = await readFile(join(root, 'src', 'sections', 'Speed.tsx'), 'utf8')
  assert.ok(r526SpeedSource.includes('Round526Charts'), 'Speed section renders the R526 charts in its lazy chunk')
  const r526InstallSource = await readFile(join(root, 'src', 'sections', 'Install.tsx'), 'utf8')
  for (const token of ['hermes', 'data-hermes-install', 'data-hermes-lang={lang}', 'data-hermes-shot={overview?.file}', 'data-hermes-step', 'key={`hermes-${lang}`}', 'CONSOLE_SHOTS', 'SHOT_LANGS.indexOf(lang)']) {
    assert.ok(r526InstallSource.includes(token), `Hermes install section includes ${token}`)
  }
  const seenSteps = new Set<string>()
  const seenShots = new Set<string>()
  for (const code of LANGS) {
    const copy = featureCopies[code] as Record<string, any>
    const point = (copy.security.hardening as string[]).find((item) => item.startsWith('R526 '))
    assert.ok(point, `${code}: R526 point exists in the hardening list`)
    assert.equal((copy.security.hardening as string[]).filter((item) => item.startsWith('R526 ')).length, 1, `${code}: one R526 point`)
    const hermes = copy.install.chooser.hosts.hermes
    assert.ok(hermes.steps.length === 3 && hermes.steps.every((step: string) => step.length > 20), `${code}: Hermes has three localized steps`)
    seenSteps.add(hermes.steps.join('|'))
    const speedCopy = copy.speed
    for (const key of ['round526Title', 'round526Groups', 'round526Latency', 'round526Effect', 'round526Note']) {
      assert.ok(typeof speedCopy[key] === 'string' && speedCopy[key].length > 5, `${code}: speed copy has ${key}`)
    }
    const langIndex = ['en', 'pl', 'de', 'es', 'fr', 'uk'].indexOf(code)
    const shot = `console-overview-${code}.png`
    assert.ok(shot.endsWith(`-${['en', 'pl', 'de', 'es', 'fr', 'uk'][langIndex]}.png`), `${code}: Hermes screenshot is language specific`)
    seenShots.add(shot)
    await access(join(root, 'public', 'images', 'hero', shot))
  }
  assert.equal(seenSteps.size, 6, 'each language has its own Hermes step text')
  assert.equal(seenShots.size, 6, 'each language has its own Hermes screenshot')
  assert.ok((await readFile(join(root, 'src', 'i18n', 'copy', 'lazy-pl.ts'), 'utf8')).includes('R526 domyka'), 'Polish R526 text is present')

  const { Install: Round526Install } = await import('../../src/sections/Install.tsx')
  const { Speed: Round526Speed } = await import('../../src/sections/Speed.tsx')
  for (const lang of LANGS) {
    const installContainer = win.document.createElement('div')
    win.document.body.appendChild(installContainer)
    const installRoot = createRoot(installContainer)
    await act(async () => {
      installRoot.render(
        createElement(I18nProvider, {
          initial: { lang, t: baseCopy[lang] },
          children: createElement(Round526Install),
        }),
      )
      await new Promise((resolve) => setTimeout(resolve, 80))
    })
    for (let attempt = 0; attempt < 60 && installContainer.querySelectorAll('[data-hermes-step]').length !== 3; attempt++) {
      await act(async () => {
        await new Promise((resolve) => setTimeout(resolve, 30))
      })
    }
    const hermesBox = installContainer.querySelector('[data-hermes-install]')
    assert.ok(hermesBox, `${lang}: Hermes install block renders`)
    assert.equal(hermesBox!.getAttribute('data-hermes-lang'), lang, `${lang}: Hermes block is marked with the active language`)
    assert.equal(hermesBox!.getAttribute('data-hermes-shot'), `console-overview-${lang}.png`, `${lang}: Hermes block uses its own language screenshot`)
    const hermesSteps = Array.from(hermesBox!.querySelectorAll('[data-hermes-step]')).map((el) => el.textContent ?? '')
    assert.equal(hermesSteps.length, 3, `${lang}: Hermes block renders three steps`)
    assert.ok(hermesSteps[0]!.includes((featureCopies[lang] as any).install.chooser.hosts.hermes.steps[0]), `${lang}: Hermes step text is localized`)
    assert.ok(hermesSteps[0]!.includes('hermes mcp add') || hermesSteps[0]!.toLowerCase().includes('hermes mcp add'), `${lang}: Hermes step names the command`)
    const hermesImages = Array.from(hermesBox!.querySelectorAll('[data-hermes-screenshot] img'))
    assert.equal(hermesImages.length, 1, `${lang}: Hermes block renders one screenshot`)
    const img = hermesImages[0]!
    assert.ok((img.getAttribute('src') ?? '').includes(`console-overview-${lang}-`), `${lang}: Hermes image file belongs to the active language`)
    assert.ok((img.getAttribute('srcset') ?? '').split(',').every((part) => part.includes(`console-overview-${lang}-`)), `${lang}: every Hermes image srcset entry belongs to the active language`)
    for (const other of LANGS) {
      if (other !== lang) assert.equal((img.getAttribute('src') ?? '').includes(`console-overview-${other}-`), false, `${lang}: Hermes image does not use ${other}`)
    }
    await act(async () => {
      installRoot.unmount()
    })
    installContainer.remove()

    const speedContainer = win.document.createElement('div')
    win.document.body.appendChild(speedContainer)
    const speedRoot = createRoot(speedContainer)
    await act(async () => {
      speedRoot.render(
        createElement(I18nProvider, {
          initial: { lang, t: baseCopy[lang] },
          children: createElement(Round526Speed),
        }),
      )
      await new Promise((resolve) => setTimeout(resolve, 80))
    })
    for (let attempt = 0; attempt < 60 && speedContainer.querySelectorAll('[data-r526-chart]').length !== 3; attempt++) {
      await act(async () => {
        await new Promise((resolve) => setTimeout(resolve, 30))
      })
    }
    const charts = speedContainer.querySelectorAll('[data-r526-chart]')
    assert.equal(charts.length, 3, `${lang}: three R526 charts render`)
    assert.ok(speedContainer.querySelector('[data-r526-chart="groups"]')?.querySelectorAll('[data-r526-group]').length === 10, `${lang}: tool group chart has ten groups`)
    assert.equal(speedContainer.querySelector('[data-r526-chart="latency"]')?.querySelectorAll('[data-r526-latency]').length, 3, `${lang}: latency chart has three concurrency rows`)
    assert.equal(speedContainer.querySelector('[data-r526-chart="effect"]')?.querySelectorAll('[data-r526-effect]').length, 2, `${lang}: effect chart has baseline and 4x bars`)
    const sourceNote = speedContainer.querySelector('[data-r526-source]')?.textContent ?? ''
    assert.ok(sourceNote.includes((featureCopies[lang] as any).speed.round526Note), `${lang}: chart source note is localized`)
    await act(async () => {
      speedRoot.unmount()
    })
    speedContainer.remove()
  }

  console.log('site start data tests passed: R141/R154 zero-config block with 4 documented command blocks in 6 languages plus 5 host cards, 8 blocks matching docs, Hermes Agent YAML + CLI and Kiro JSON + CLI in 6 languages, OAuth/CIMD docs map + 8 env rows in 6 languages, R114 denials + OOB card and R129 transport/DPoP card in #security with 16 denial codes, 5 transport codes and 6 DPoP env rows in 6 languages, Round 40 browser-intelligence and quality trust blocks in 6 languages, R463 install chooser for 16 hosts with docs/generated drift checks and noscript steps, copy and keyboard checks, R464 code-intelligence examples from the real symbol_trace and code_impact run with six-language copy, limits, read-only profiles and shortened output checks, R465 profile picker from the generated profile-token-cost report with seven rows, start badges, trade-off, gateway vs full chart and six-language copy checks, R477 memory and search section from generated memory/RAG data with six memory tools, profile isolation, CSS demo, reduced motion, drift and six-language render checks')
}

main().catch((error) => {
  console.error(error)
  process.exit(1)
})
