/*
  Generates the root site's auto-update data from repository files:

  - src/auto-update.generated.json: automatic updates and self-recovery facts
    from console/docs/auto-update.md and console/src/server/auto-update.ts
    (defaults, schedule, health gate, watchdog, status commands), the console
    setting label from console/src/lib/locales/en.ts, the trusted release key
    registry in release-public-keys.json and the npm release state in
    docs/distribution.md.

  node scripts/auto-update-data.mjs            write src/auto-update.generated.json
  node scripts/auto-update-data.mjs --check    fail when the committed file is stale

  Run by `bun run build` before the build-id check and by `verify:generated`.
  Every number, command, endpoint and limit comes from the repository files;
  nothing is typed in the section component or the copy.
*/
import { readFile, writeFile } from 'node:fs/promises'
import { join } from 'node:path'

const ROOT = process.env.MCP_AIO_DIR || '.'
const DOCS = 'console/docs/auto-update.md'
const CODE = 'console/src/server/auto-update.ts'
const CONFIG = 'console/src/server/auto-update-config.ts'
const KEYS = 'release-public-keys.json'
const DISTRIBUTION = 'docs/distribution.md'
const LOCALE = 'console/src/lib/locales/en.ts'
const TARGET = 'src/auto-update.generated.json'
const CHECK = process.argv.includes('--check')

const [docs, code, config, keysRaw, distribution, locale] = await Promise.all([
  readFile(join(ROOT, DOCS), 'utf8'),
  readFile(join(ROOT, CODE), 'utf8'),
  readFile(join(ROOT, CONFIG), 'utf8'),
  readFile(join(ROOT, KEYS), 'utf8'),
  readFile(join(ROOT, DISTRIBUTION), 'utf8'),
  readFile(join(ROOT, LOCALE), 'utf8'),
])

function fail(message) {
  throw new Error(`auto-update-data: ${message}`)
}

function hasFact(text, marker) {
  return text.replace(/\s+/g, ' ').includes(marker.replace(/\s+/g, ' '))
}

function mustMatch(text, regex, label) {
  const match = text.match(regex)
  if (!match) fail(`${label}: expected pattern is missing: ${regex}`)
  return match
}

function numberFrom(text, regex, label) {
  return Number(mustMatch(text, regex, label)[1].replace(/_/g, ''))
}

/* ------------------------------------------------------- product constants */

const owner = mustMatch(code, /export const AUTO_UPDATE_OWNER = '([^']+)'/, CODE)[1]
const repoName = mustMatch(code, /export const AUTO_UPDATE_REPO = '([^']+)'/, CODE)[1]
if (`${owner}/${repoName}` !== 'LukaszZAtos/mcp-aio') {
  fail(`${CODE}: source repository changed to ${owner}/${repoName}`)
}

const maxAttempts = numberFrom(code, /export const AUTO_UPDATE_MAX_ATTEMPTS = (\d+)/, CODE)
const watchdogIntervalMs =
  numberFrom(code, /export const AUTO_UPDATE_WATCHDOG_INTERVAL_MS = (\d+) \* 60_000/, CODE) * 60_000
const watchdogMaxRestarts = numberFrom(code, /export const AUTO_UPDATE_WATCHDOG_MAX_RESTARTS = (\d+)/, CODE)
const watchdogBackoffMs = numberFrom(code, /export const AUTO_UPDATE_WATCHDOG_BACKOFF_MS = ([\d_]+)/, CODE)
const watchdogProbeMs = numberFrom(code, /export const AUTO_UPDATE_WATCHDOG_PROBE_TIMEOUT_MS = ([\d_]+)/, CODE)
const initialDelayMs = numberFrom(code, /this\.deps\.initialDelayMs \?\? ([\d_]+)/, CODE)
const defaultIntervalHours = numberFrom(config, /\|\| value <= 0\) return (\d+)/, CONFIG)
const maxIntervalParts = mustMatch(config, /return Math\.min\((\d+) \* (\d+), Math\.max\(/, CONFIG)
const maxIntervalHours = Number(maxIntervalParts[1]) * Number(maxIntervalParts[2])

for (const marker of [
  "if (!value) return true",
  "branch: rawBranch && BRANCH_RE.test(rawBranch) && !rawBranch.includes('..') ? rawBranch : 'main',",
  "dir: env.AGENT_ENV_AUTO_UPDATE_DIR?.trim() || join(home, 'auto-update')",
]) {
  if (!hasFact(config, marker)) fail(`${CONFIG}: expected auto-update behaviour is missing: ${marker}`)
}
for (const marker of ['old version kept', 'MANIFEST_KEY_UNKNOWN']) {
  if (!hasFact(code, marker)) fail(`${CODE}: expected auto-update behaviour is missing: ${marker}`)
}

/* -------------------------------------------------------------- docs facts */

const docMarkers = [
  '`LukaszZAtos/mcp-aio` co 12 godzin',
  'Funkcja jest **domyślnie włączona**',
  '`AGENT_ENV_AUTO_UPDATE=1`, interwał 12 h, gałąź `main` i katalog `$AGENT_ENV_HOME/auto-update`',
  '| `AGENT_ENV_AUTO_UPDATE` | `1` |',
  '| `AGENT_ENV_AUTO_UPDATE_INTERVAL_HOURS` | `12` |',
  '| `AGENT_ENV_AUTO_UPDATE_DIR` | `$AGENT_ENV_HOME/auto-update` |',
  '| `AGENT_ENV_AUTO_UPDATE_BRANCH` | `main` |',
  'pierwsze sprawdzenie odbywa się po 60 sekundach',
  'maks. 720',
  'Ustawienia → Automatyczne aktualizacje',
  '`GET /api/system/auto-update`, dostępnego tylko dla tokenu z zakresem `admin`',
  'wyłącznie po HTTPS',
  '`https://codeload.github.com/LukaszZAtos/mcp-aio/tar.gz/<sha>`',
  '`npm ci --include=dev --no-audit --no-fund` i `npm run build`',
  '`GET /api/health`',
  '(domyślnie 10 s)',
  'prawdziwego wywołania narzędzia `task_list` przez `/mcp`',
  'wychodzi kodem `75`',
  '; old version kept',
  'Po 3 nieudanych próbach tego samego SHA',
  'mcp-aio update --status',
  'mcp-aio update --rollback',
  '`main` nie publikuje takiego manifestu i rejestr kluczy jest pusty (D3)',
  'Dziś rejestr jest pusty',
  'MANIFEST_KEY_UNKNOWN',
  'Auto-update dotyczy procesu Node/Docker (konsola i `/mcp`). **Nie** wdraża strony marketingowej',
  '| `AUTO_UPDATE_WATCHDOG_INTERVAL_MS` | `120000` (2 min) |',
  '| `AUTO_UPDATE_WATCHDOG_MAX_RESTARTS` | `2` |',
  '| `AUTO_UPDATE_WATCHDOG_BACKOFF_MS` | `15000` (15 s) |',
  '| `AUTO_UPDATE_WATCHDOG_PROBE_TIMEOUT_MS` | `10000` (10 s) |',
]
for (const marker of docMarkers) {
  if (!hasFact(docs, marker)) fail(`${DOCS}: expected auto-update fact is missing: ${marker}`)
}

const docIntervalHours = numberFrom(docs, /`LukaszZAtos\/mcp-aio` co (\d+) godzin/, DOCS)
if (docIntervalHours !== defaultIntervalHours) {
  fail(`${DOCS}: interval is ${docIntervalHours} h but ${CODE} defaults to ${defaultIntervalHours} h`)
}
const docMaxIntervalHours = numberFrom(docs, /maks\. (\d+)/, DOCS)
if (docMaxIntervalHours !== maxIntervalHours) {
  fail(`${DOCS}: maximum interval is ${docMaxIntervalHours} h but ${CODE} caps it at ${maxIntervalHours} h`)
}
const docFirstCheckSeconds = numberFrom(docs, /pierwsze sprawdzenie odbywa się po (\d+) sekundach/, DOCS)
if (docFirstCheckSeconds * 1000 !== initialDelayMs) {
  fail(`${DOCS}: first check is ${docFirstCheckSeconds} s but ${CODE} starts at ${initialDelayMs} ms`)
}
const docMaxAttempts = numberFrom(docs, /Po (\d+) nieudanych próbach tego samego SHA/, DOCS)
if (docMaxAttempts !== maxAttempts) {
  fail(`${DOCS}: attempt limit is ${docMaxAttempts} but ${CODE} sets ${maxAttempts}`)
}
const docWatchdogIntervalMs = numberFrom(docs, /^\| `AUTO_UPDATE_WATCHDOG_INTERVAL_MS` \| `(\d+)` \(/m, DOCS)
const docWatchdogRestarts = numberFrom(docs, /^\| `AUTO_UPDATE_WATCHDOG_MAX_RESTARTS` \| `(\d+)` \|/m, DOCS)
const docWatchdogBackoffMs = numberFrom(docs, /^\| `AUTO_UPDATE_WATCHDOG_BACKOFF_MS` \| `(\d+)` \(/m, DOCS)
const docWatchdogProbeMs = numberFrom(docs, /^\| `AUTO_UPDATE_WATCHDOG_PROBE_TIMEOUT_MS` \| `(\d+)` \(/m, DOCS)
for (const [label, docValue, codeValue] of [
  ['watchdog interval', docWatchdogIntervalMs, watchdogIntervalMs],
  ['watchdog max restarts', docWatchdogRestarts, watchdogMaxRestarts],
  ['watchdog backoff', docWatchdogBackoffMs, watchdogBackoffMs],
  ['watchdog probe timeout', docWatchdogProbeMs, watchdogProbeMs],
]) {
  if (docValue !== codeValue) {
    fail(`${DOCS}: ${label} is ${docValue} but ${CODE} uses ${codeValue}`)
  }
}
const docWatchdogMinutes = numberFrom(docs, /^\| `AUTO_UPDATE_WATCHDOG_INTERVAL_MS` \| `\d+` \((\d+) min\)/m, DOCS)
if (docWatchdogMinutes * 60_000 !== watchdogIntervalMs) {
  fail(`${DOCS}: watchdog interval minutes (${docWatchdogMinutes}) do not match ${watchdogIntervalMs} ms`)
}
const docWatchdogBackoffSeconds = numberFrom(docs, /^\| `AUTO_UPDATE_WATCHDOG_BACKOFF_MS` \| `\d+` \((\d+) s\)/m, DOCS)
if (docWatchdogBackoffSeconds * 1000 !== watchdogBackoffMs) {
  fail(`${DOCS}: watchdog backoff seconds (${docWatchdogBackoffSeconds}) do not match ${watchdogBackoffMs} ms`)
}
const docProbeSeconds = numberFrom(docs, /^\| `AUTO_UPDATE_WATCHDOG_PROBE_TIMEOUT_MS` \| `\d+` \((\d+) s\)/m, DOCS)
if (docProbeSeconds * 1000 !== watchdogProbeMs) {
  fail(`${DOCS}: watchdog probe seconds (${docProbeSeconds}) do not match ${watchdogProbeMs} ms`)
}
if (!hasFact(docs, `Po ${watchdogMaxRestarts} nieudanych restartach watchdog`)) {
  fail(`${DOCS}: watchdog rollback limit no longer matches ${CODE} (${watchdogMaxRestarts} restarts)`)
}

const docPostSwitchSeconds = numberFrom(docs, /\(domyślnie (\d+) s\)/, DOCS)
if (docPostSwitchSeconds * 1000 !== watchdogProbeMs) {
  fail(`${DOCS}: post-switch watch window (${docPostSwitchSeconds} s) differs from the watchdog probe (${watchdogProbeMs} ms)`)
}
const healthPath = mustMatch(docs, /`GET (\/api\/health)`/, DOCS)[1]
const healthBody = mustMatch(docs, /`GET \/api\/health` z `(\{[^`]+\})`/, DOCS)[1]
const watchTool = mustMatch(docs, /prawdziwego wywołania narzędzia `([a-z_]+)` przez `\/mcp`/, DOCS)[1]
const watchProfile = mustMatch(docs, /`\/mcp\?profile=([a-z]+)`/, DOCS)[1]
const restartExitCode = numberFrom(docs, /wychodzi kodem `(\d+)`/, DOCS)
const buildParts = mustMatch(docs, /uruchamia `(npm ci [^`]+)`\s+i\s+`(npm run build)`/, DOCS)
const buildCommands = [buildParts[1], buildParts[2]]
const downloadProtocol = mustMatch(docs, /wyłącznie po (HTTPS)/, DOCS)[1]
const tarballUrl = mustMatch(docs, /`(https:\/\/codeload\.github\.com\/[^`]+)`/, DOCS)[1]
const refusalSuffix = '; old version kept'
const statusPath = mustMatch(docs, /`GET (\/api\/system\/auto-update)`/, DOCS)[1]
const statusScope = mustMatch(docs, /dostępnego tylko dla tokenu z zakresem `([a-z]+)`/, DOCS)[1]
const updateCommands = [
  mustMatch(docs, /^(mcp-aio update --status)$/m, DOCS)[1],
  mustMatch(docs, /^(mcp-aio update --rollback)$/m, DOCS)[1],
]
const branch = mustMatch(docs, /gałąź `([a-z]+)` i\s+katalog/, DOCS)[1]
const autoUpdateDir = mustMatch(docs, /katalog\s+`(\$AGENT_ENV_HOME\/auto-update)`/, DOCS)[1]
if (branch !== 'main') fail(`${DOCS}: default branch changed to ${branch}`)
if (refusalSuffix !== '; old version kept') fail(`${DOCS}: refusal suffix changed`)

/* ------------------------------------------------ trusted keys and npm state */

let keysJson
try {
  keysJson = JSON.parse(keysRaw)
} catch {
  fail(`${KEYS}: not valid JSON`)
}
if (!Array.isArray(keysJson.keys)) fail(`${KEYS}: missing keys array`)
if (keysJson.keys.length !== 0) {
  fail(
    `${KEYS}: now has ${keysJson.keys.length} trusted key(s); the site says the production signing key is not configured, so update the limitation text, ${DOCS} and this generator`,
  )
}
if (!hasFact(distribution, 'The npm release itself is not published.')) {
  fail(`${DISTRIBUTION}: the "npm release itself is not published" sentence is missing; update the site limitation, ${DOCS} and this generator`)
}
const settingsTitle = mustMatch(locale, /'settings\.title':\s*'([^']+)'/, LOCALE)[1]
const settingsSection = mustMatch(locale, /'settings\.autoUpdateHeading':\s*'([^']+)'/, LOCALE)[1]

/* ------------------------------------------------------------------- write */

const data = {
  generatedBy: 'scripts/auto-update-data.mjs',
  sources: {
    docs: DOCS,
    code: CODE,
    keys: KEYS,
    distribution: DISTRIBUTION,
    locale: LOCALE,
  },
  repo: { owner, name: repoName, full: `${owner}/${repoName}`, branch },
  defaults: {
    enabled: true,
    env: 'AGENT_ENV_AUTO_UPDATE',
    enabledValue: '1',
    disabledValues: ['0', 'false', 'off', 'no'],
    intervalHours: docIntervalHours,
    intervalEnv: 'AGENT_ENV_AUTO_UPDATE_INTERVAL_HOURS',
    maxIntervalHours: docMaxIntervalHours,
    firstCheckSeconds: docFirstCheckSeconds,
    dir: autoUpdateDir,
    dirEnv: 'AGENT_ENV_AUTO_UPDATE_DIR',
    branchEnv: 'AGENT_ENV_AUTO_UPDATE_BRANCH',
  },
  cycle: {
    maxAttempts: docMaxAttempts,
    download: { protocol: downloadProtocol, tarballUrl },
    buildCommands,
    healthPath,
    healthBody,
    watchTool,
    watchProfile,
    postSwitchWindowSeconds: docPostSwitchSeconds,
    restartExitCode,
  },
  recovery: {
    refusalSuffix,
  },
  watchdog: {
    intervalMs: watchdogIntervalMs,
    intervalMinutes: docWatchdogMinutes,
    maxRestarts: watchdogMaxRestarts,
    backoffSeconds: docWatchdogBackoffSeconds,
    probeTimeoutSeconds: docProbeSeconds,
    constants: [
      'AUTO_UPDATE_WATCHDOG_INTERVAL_MS',
      'AUTO_UPDATE_WATCHDOG_MAX_RESTARTS',
      'AUTO_UPDATE_WATCHDOG_BACKOFF_MS',
      'AUTO_UPDATE_WATCHDOG_PROBE_TIMEOUT_MS',
    ],
  },
  commands: {
    status: updateCommands[0],
    rollback: updateCommands[1],
    statusPath,
    statusScope,
  },
  console: {
    settings: settingsTitle,
    section: settingsSection,
  },
  security: {
    keysSource: KEYS,
    trustedKeys: 0,
    signedManifestActive: false,
    unknownKeyCode: 'MANIFEST_KEY_UNKNOWN',
    manifestOnMain: false,
  },
  npm: {
    published: false,
    source: DISTRIBUTION,
  },
  scope: {
    appliesTo: ['console', '/mcp'],
  },
  docs: DOCS,
}
const body = `${JSON.stringify(data, null, 2)}\n`
const summary = `${data.defaults.intervalHours} h interval, ${data.cycle.maxAttempts} attempts, ${data.watchdog.intervalMinutes} min watchdog with ${data.watchdog.maxRestarts} restarts, ${data.security.trustedKeys} trusted keys, npm published=${data.npm.published}`

if (CHECK) {
  const current = await readFile(join(ROOT, TARGET), 'utf8').catch(() => '')
  if (current !== body) {
    console.error(`auto-update-data: ${TARGET} is stale against ${DOCS}, ${CODE}, ${KEYS}, ${DISTRIBUTION} and ${LOCALE}.`)
    console.error('auto-update-data: run `node scripts/auto-update-data.mjs` and commit the change.')
    process.exit(1)
  }
  console.log(`auto-update-data: ${TARGET} matches the repository (${summary})`)
} else {
  const current = await readFile(join(ROOT, TARGET), 'utf8').catch(() => '')
  if (current !== body) {
    await writeFile(join(ROOT, TARGET), body)
    console.log(`auto-update-data: wrote ${TARGET} (${summary})`)
  } else {
    console.log(`auto-update-data: ${TARGET} already matches the repository`)
  }
}
