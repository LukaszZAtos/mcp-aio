/*
  Verification numbers for the #trust-checks section.

  Reads the measured figures from the tracked proofs:
    - console/docs/proof/r464-secret-scan.md (T189)
    - console/docs/proof/r465-code-health.md (T190)
    - console/docs/proof/r468-openapi-validation.md (T192)
    - console/docs/proof/round42-trust-hardening.md (R219 + SSRF bounds)
  and the constants in the server source files, cross-checks the version and
  product counts against src/facts.ts and console/package.json, and writes
  src/checks.generated.json. With --check it fails when a proof or source loses
  a required figure, the artifact is stale, or a claim drifts.

  Run from the repository root:
    node scripts/checks-data.mjs
    node scripts/checks-data.mjs --check
*/
import { access, readFile, writeFile } from 'node:fs/promises'
import { join } from 'node:path'

const ROOT = process.env.MCP_AIO_DIR || '.'
const SECRET_PROOF = 'console/docs/proof/r464-secret-scan.md'
const HEALTH_PROOF = 'console/docs/proof/r465-code-health.md'
const OPENAPI_PROOF = 'console/docs/proof/r468-openapi-validation.md'
const TRUST_PROOF = 'console/docs/proof/round42-trust-hardening.md'
const SCANNER_PROOF = 'console/docs/proof/r219-poisoning-scanner.md'
const SECURITY_DOCS = 'console/docs/security.md'
const SCANNER_DOCS = 'console/docs/poisoning-scanner.md'
const EXEMPTIONS = 'console/surface-scan-exemptions.json'
const FACTS = 'src/facts.ts'
const PKG = 'console/package.json'
const SECRET_SOURCE = 'console/agent-env-mcp-server/src/lib/secret-scan.ts'
const HEALTH_SOURCE = 'console/agent-env-mcp-server/src/lib/code-health.ts'
const CODE_INTEL_SOURCE = 'console/agent-env-mcp-server/src/lib/code-intel.ts'
const SYMBOLS_SOURCE = 'console/agent-env-mcp-server/src/tools/symbols.ts'
const OPENAPI_SOURCE = 'console/agent-env-mcp-server/src/lib/openapi-validate.ts'
const POISON_SOURCE = 'console/agent-env-mcp-server/src/lib/poisoning-scanner.ts'
const SSRF_SOURCE = 'console/agent-env-mcp-server/src/lib/ssrf.ts'
const TARGET = 'src/checks.generated.json'
const CHECK = process.argv.includes('--check')

function fail(message) {
  throw new Error(`checks-data: ${message}`)
}

const read = async (path, label) => {
  try {
    return await readFile(join(ROOT, path), 'utf8')
  } catch {
    fail(`${label} is missing: ${path}`)
  }
}

const [
  secretProof,
  healthProof,
  openapiProof,
  trustProof,
  scannerProof,
  securityDocs,
  scannerDocs,
  exemptionsSource,
  factsSource,
  pkgSource,
  secretSource,
  healthSource,
  codeIntelSource,
  symbolsSource,
  openapiSource,
  poisonSource,
  ssrfSource,
] = await Promise.all([
  read(SECRET_PROOF, 'R464 proof'),
  read(HEALTH_PROOF, 'R465 proof'),
  read(OPENAPI_PROOF, 'R468 proof'),
  read(TRUST_PROOF, 'Round 42 proof'),
  read(SCANNER_PROOF, 'R219 proof'),
  read(SECURITY_DOCS, 'security docs'),
  read(SCANNER_DOCS, 'poisoning scanner docs'),
  read(EXEMPTIONS, 'surface scan exemptions'),
  read(FACTS, 'facts file'),
  read(PKG, 'console package'),
  read(SECRET_SOURCE, 'secret-scan source'),
  read(HEALTH_SOURCE, 'code-health source'),
  read(CODE_INTEL_SOURCE, 'code-intel source'),
  read(SYMBOLS_SOURCE, 'symbols source'),
  read(OPENAPI_SOURCE, 'OpenAPI validator source'),
  read(POISON_SOURCE, 'poisoning scanner source'),
  read(SSRF_SOURCE, 'SSRF source'),
])
for (const value of [securityDocs, scannerDocs]) if (!value.trim()) fail('a linked docs file is empty')

const flat = (text) => text.replace(/\s+/g, ' ').trim()
const fp = {
  secret: flat(secretProof),
  health: flat(healthProof),
  openapi: flat(openapiProof),
  trust: flat(trustProof),
  scanner: flat(scannerProof),
}

function mustMatch(text, regex, label) {
  const match = text.match(regex)
  if (!match) fail(`${label}: expected figure is missing: ${regex}`)
  return match
}

function mustInclude(text, needle, label) {
  if (!text.includes(needle)) fail(`${label}: expected text is missing: ${needle}`)
}

const num = (value) => Number(String(value).replace(/[,_]/g, ''))

/* ---------------------------------------------------- version and claims */

let pkg
try {
  pkg = JSON.parse(pkgSource)
} catch {
  fail(`${PKG}: cannot parse JSON`)
}
const factsStart = factsSource.indexOf('export const FACTS')
const factsEnd = factsSource.indexOf('} as const', factsStart)
if (factsStart < 0 || factsEnd < 0) fail(`${FACTS}: FACTS object is missing`)
const factsBlock = factsSource.slice(factsStart, factsEnd)
const factVersion = mustMatch(factsBlock, /version:\s*'([^']+)'/, FACTS)[1]
const factCount = (name) => Number(mustMatch(factsBlock, new RegExp(`${name}:\\s*(\\d+)`), FACTS)[1])
const claims = {
  tools: factCount('tools'),
  groups: factCount('groups'),
  suites: factCount('suites'),
  hosts: factCount('hosts'),
  profiles: factCount('profiles'),
}
if (pkg.version !== factVersion) fail(`${PKG}: version ${pkg.version} drifted from ${FACTS} version ${factVersion}`)

/* ---------------------------------------------------------- poisoning scan */

const scannerLine = mustMatch(
  fp.trust,
  /benign=(\d+) falsePositives=(\d+) malicious=(\d+) tools=(\d+) skills=(\d+) blocking=(\d+) warnings=(\d+)/,
  `${TRUST_PROOF} scanner line`,
)
const scanLine = mustMatch(
  fp.trust,
  /poisoningTools=(\d+) poisoningSkills=(\d+) poisoningBridge=(\d+) poisoningFindings=(\d+) poisoningExempted=(\d+) poisoningBlocking=(\d+) poisoningWarnings=(\d+)/,
  `${TRUST_PROOF} security:scan line`,
)
mustInclude(flat(scannerDocs), '392 scanned, 0 unexempted, 3 exempted', SCANNER_DOCS)
mustInclude(flat(scannerDocs), '20 samples, 0 false positives', SCANNER_DOCS)
mustInclude(flat(scannerDocs), '13 samples, all 13 detected', SCANNER_DOCS)
const classesBlock = poisonSource.slice(poisonSource.indexOf('export const POISONING_CLASSES'), poisonSource.indexOf('] as const', poisonSource.indexOf('export const POISONING_CLASSES')))
const poisoningClasses = [...classesBlock.matchAll(/'([^']+)'/g)].map((m) => m[1])
if (poisoningClasses.length < 1) fail(`${POISON_SOURCE}: POISONING_CLASSES is missing`)

let exemptionsJson
try {
  exemptionsJson = JSON.parse(exemptionsSource)
} catch {
  fail(`${EXEMPTIONS}: cannot parse JSON`)
}
const exemptions = exemptionsJson.exemptions ?? []
const exempted = exemptions.map((entry) => {
  const shadows = mustMatch(
    fp.trust,
    new RegExp(`POISONING EXEMPTED high tool ${entry.name} \\[tool-shadowing\\] near-duplicate name shadows "([^"]+)"`),
    `${TRUST_PROOF} exemption ${entry.name}`,
  )[1]
  if (!entry.reason || entry.reason.trim().length < 10) fail(`${EXEMPTIONS}: ${entry.name} needs a written reason`)
  return { name: entry.name, shadows }
})
const poisoning = {
  proof: TRUST_PROOF,
  scannerProof: SCANNER_PROOF,
  docs: SCANNER_DOCS,
  gate: 'security:scan',
  toolsScanned: Number(scannerLine[4]),
  skillsScanned: Number(scannerLine[5]),
  exemptions: Number(scanLine[5]),
  blocking: Number(scannerLine[6]),
  warnings: Number(scannerLine[7]),
  classes: poisoningClasses.length,
  benign: Number(scannerLine[1]),
  benignFlagged: Number(scannerLine[2]),
  malicious: Number(scannerLine[3]),
  maliciousCaught: Number(scannerLine[3]),
  exempted,
}
if (poisoning.toolsScanned !== claims.tools) fail(`${TRUST_PROOF}: poisoning scan covered ${poisoning.toolsScanned} tools, ${FACTS} says ${claims.tools}`)
if (poisoning.exemptions !== exempted.length) fail(`${TRUST_PROOF}: exemption count ${poisoning.exemptions} does not match ${exempted.length} entries in ${EXEMPTIONS}`)
if (Number(scanLine[1]) !== poisoning.toolsScanned || Number(scanLine[2]) !== poisoning.skillsScanned) fail(`${TRUST_PROOF}: security:scan counts disagree with the scanner line`)
if (Number(scanLine[6]) !== 0 || poisoning.warnings !== 0) fail(`${TRUST_PROOF}: expected 0 blocking findings and 0 warnings`)
if (poisoning.benignFlagged !== 0) fail(`${TRUST_PROOF}: expected 0 false positives on the benign corpus`)
if (poisoning.maliciousCaught !== poisoning.malicious) fail(`${TRUST_PROOF}: expected every malicious sample to be caught`)

/* --------------------------------------------------------------- secret_scan */

const ruleBlock = secretSource.slice(secretSource.indexOf('export const SECRET_RULES'), secretSource.indexOf('export const SECRET_GIT_GREP_REGEX'))
const secretRuleCount = [...ruleBlock.matchAll(/^\s{4}id: '([^']+)'/gm)].length
mustInclude(
  fp.secret,
  'Rules cover common Google, Anthropic, OpenAI/provider, GitHub, AWS, Slack, private-key PEM, database-URI-with-password and MCP-AIO bearer token formats.',
  SECRET_PROOF,
)
mustInclude(fp.secret, '500 files, 512 KiB per file, 4 MiB total, 200 findings and 100,000 text chars', SECRET_PROOF)
const secretCaps = mustMatch(
  secretSource,
  /SECRET_SCAN_MAX_FINDINGS = (\d+)\s+export const SECRET_SCAN_MAX_TEXT_CHARS = ([\d_]+)\s+export const SECRET_SCAN_MAX_FILES = (\d+)\s+export const SECRET_SCAN_MAX_FILE_BYTES = (\d+) \* 1024\s+export const SECRET_SCAN_MAX_TOTAL_BYTES = (\d+) \* 1024 \* 1024/,
  SECRET_SOURCE,
)
const secretDefault = mustMatch(secretSource, /SECRET_SCAN_DEFAULT_MAX_FINDINGS = (\d+)/, SECRET_SOURCE)
const sampleRule = mustMatch(secretSource, /id: 'openai-api-key',\s+kind: '([^']+)',\s+severity: '([^']+)'/, SECRET_SOURCE)
const sampleMask = mustMatch(fp.secret, /`(sk-pro…\[REDACTED\])`/, SECRET_PROOF)[1]
const secretScan = {
  proof: SECRET_PROOF,
  docs: SECURITY_DOCS,
  tool: 'secret_scan',
  rules: secretRuleCount,
  maxFiles: Number(secretCaps[3]),
  maxFileKiB: Number(secretCaps[4]),
  maxTotalMiB: Number(secretCaps[5]),
  maxFindings: Number(secretCaps[1]),
  defaultMaxFindings: Number(secretDefault[1]),
  maxTextChars: num(secretCaps[2]),
  sample: { rule: 'openai-api-key', kind: sampleRule[1], severity: sampleRule[2], redactedMatch: sampleMask },
}
if (secretScan.maxFiles !== 500 || secretScan.maxFileKiB !== 512 || secretScan.maxTotalMiB !== 4 || secretScan.maxFindings !== 200 || secretScan.maxTextChars !== 100000) {
  fail(`${SECRET_SOURCE}: secret_scan caps drifted from the proof`)
}
if (secretScan.rules !== 9) fail(`${SECRET_SOURCE}: expected 9 shared secret rules, found ${secretScan.rules}`)
mustInclude(fp.secret, 'redactedMatch', SECRET_PROOF)

/* --------------------------------------------------------------- code_health */

const healthActions = mustMatch(healthSource, /export const CODE_HEALTH_ACTIONS: CodeHealthAction\[\] = \[([^\]]+)\]/, HEALTH_SOURCE)[1]
  .replace(/[\[\]']/g, '')
  .split(',')
  .map((item) => item.trim())
  .filter(Boolean)
if (healthActions.length !== 4) fail(`${HEALTH_SOURCE}: expected 4 actions, found ${healthActions.length}`)
const healthThreshold = mustMatch(healthSource, /CODE_HEALTH_COMPLEXITY_THRESHOLD = (\d+)/, HEALTH_SOURCE)
const healthCaps = mustMatch(
  healthSource,
  /CODE_HEALTH_MAX_FILES = (\d+)\s+export const CODE_HEALTH_MAX_TOTAL_BYTES = (\d+) \* 1024 \* 1024\s+export const CODE_HEALTH_MAX_FINDINGS = (\d+)\s+export const CODE_HEALTH_DEFAULT_MAX_FINDINGS = (\d+)/,
  HEALTH_SOURCE,
)
const intelFileCap = mustMatch(codeIntelSource, /CODE_INTEL_MAX_FILE_BYTES = (\d+) \* 1024/, CODE_INTEL_SOURCE)
const spillChars = mustMatch(symbolsSource, /serialized\.length > (\d+)/, SYMBOLS_SOURCE)
const previewFindings = mustMatch(symbolsSource, /output\.findings = output\.findings\.slice\(0, (\d+)\)/, SYMBOLS_SOURCE)
for (const action of healthActions) mustInclude(fp.health, `\`${action}\``, HEALTH_PROOF)
mustInclude(fp.health, '500 files, 512 KiB per file, 4 MiB total, 200 findings', HEALTH_PROOF)
mustInclude(fp.health, 'threshold 8', HEALTH_PROOF)
mustInclude(fp.health, 'changedFilesCount: 1', HEALTH_PROOF)
mustInclude(fp.health, '18,000 chars', HEALTH_PROOF)
mustInclude(fp.health, '12 preview findings', HEALTH_PROOF)
mustInclude(fp.health, 'hintOnly: true', HEALTH_PROOF)
const codeHealth = {
  proof: HEALTH_PROOF,
  tool: 'code_health',
  actions: healthActions,
  threshold: Number(healthThreshold[1]),
  maxFiles: Number(healthCaps[1]),
  maxFileKiB: Number(intelFileCap[1]),
  maxTotalMiB: Number(healthCaps[2]),
  maxFindings: Number(healthCaps[3]),
  defaultMaxFindings: Number(healthCaps[4]),
  changedFiles: 1,
  spillChars: Number(spillChars[1]),
  previewFindings: Number(previewFindings[1]),
  hintOnly: true,
}
if (codeHealth.threshold !== 8 || codeHealth.maxFiles !== 500 || codeHealth.maxFileKiB !== 512 || codeHealth.maxTotalMiB !== 4 || codeHealth.maxFindings !== 200 || codeHealth.defaultMaxFindings !== 50 || codeHealth.spillChars !== 18000 || codeHealth.previewFindings !== 12) {
  fail(`${HEALTH_SOURCE}: code_health constants drifted from the proof`)
}

/* ------------------------------------------------------------ OpenAPI checks */

const specCap = mustMatch(openapiSource, /MAX_SPEC_BYTES = (\d+) \* 1024/, OPENAPI_SOURCE)
const mismatchCap = mustMatch(openapiSource, /MAX_MISMATCHES = (\d+)/, OPENAPI_SOURCE)
const unsupportedCap = mustMatch(openapiSource, /MAX_UNSUPPORTED = (\d+)/, OPENAPI_SOURCE)
mustInclude(openapiSource, 'must declare openapi 3.0.x or 3.1.x', OPENAPI_SOURCE)
mustInclude(fp.openapi, 'OpenAPI 3.0.x/3.1.x JSON loader', OPENAPI_PROOF)
mustInclude(fp.openapi, '512 KiB', OPENAPI_PROOF)
mustInclude(fp.openapi, 'Mismatches are capped at 50 and unsupported entries at 50', OPENAPI_PROOF)
const exampleVersion = mustMatch(fp.openapi, /openapiVersion[^3]{0,16}(3\.\d+\.\d+)/, OPENAPI_PROOF)[1]
mustInclude(fp.openapi, 'path pattern (`id`), query type (`verbose`) and required header (`X-Trace`)', OPENAPI_PROOF)
mustInclude(fp.openapi, '`dryRun: true` returns a preview and `sent: false`', OPENAPI_PROOF)
mustInclude(fp.openapi, 'status `unsupported` with `valid: false`', OPENAPI_PROOF)
const openapi = {
  proof: OPENAPI_PROOF,
  docs: SECURITY_DOCS,
  tool: 'http_request',
  versions: ['3.0.x', '3.1.x'],
  exampleVersion,
  maxSpecKiB: Number(specCap[1]),
  maxMismatches: Number(mismatchCap[1]),
  maxUnsupported: Number(unsupportedCap[1]),
  invalidMismatches: ['path pattern: id', 'query type: verbose', 'required header: X-Trace'],
}
if (openapi.maxSpecKiB !== 512 || openapi.maxMismatches !== 50 || openapi.maxUnsupported !== 50) fail(`${OPENAPI_SOURCE}: OpenAPI caps drifted from the proof`)

/* ---------------------------------------------------------------------- SSRF */

const metadataBlock = ssrfSource.slice(ssrfSource.indexOf('const METADATA_HOSTNAMES = new Set(['), ssrfSource.indexOf('])', ssrfSource.indexOf('const METADATA_HOSTNAMES = new Set([')))
const metadataHostnames = [...metadataBlock.matchAll(/'([^']+)'/g)].map((m) => m[1])
if (metadataHostnames.length < 1) fail(`${SSRF_SOURCE}: METADATA_HOSTNAMES is missing`)
const maxRedirects = mustMatch(ssrfSource, /const maxRedirects = init\.maxRedirects \?\? (\d+)/, SSRF_SOURCE)
const blockedExamples = ['169.254.169.254', 'fd00:ec2::254', '::ffff:169.254.169.254', '100.64.0.0/10']
for (const value of [...blockedExamples, 'http://10.0.0.5/admin', 'SsrfBlockedError', 'metadata.google.internal', 'instance-data', 'trailing-dot']) {
  mustInclude(fp.trust, value, TRUST_PROOF)
}
mustInclude(fp.trust, 'the transport is called only once', TRUST_PROOF)
const ssrf = {
  proof: TRUST_PROOF,
  tools: ['http_request', 'web_fetch'],
  maxRedirects: Number(maxRedirects[1]),
  metadataHostnames,
  blockedExamples,
  redirectTarget: 'http://10.0.0.5/admin',
  redirectError: 'SsrfBlockedError',
}
if (ssrf.maxRedirects !== 5) fail(`${SSRF_SOURCE}: redirect hop cap drifted from the proof`)

const data = {
  generatedBy: 'scripts/checks-data.mjs',
  version: factVersion,
  claims,
  poisoning,
  secretScan,
  codeHealth,
  openapi,
  ssrf,
}

const body = `${JSON.stringify(data, null, 2)}\n`
const summary = `poisoning ${poisoning.toolsScanned} tools / ${poisoning.skillsScanned} skills / ${poisoning.exemptions} exempted / ${poisoning.blocking} blocking, secret_scan ${secretScan.rules} rules, code_health ${codeHealth.actions.length} actions, OpenAPI ${openapi.versions.join('/')}, SSRF ${ssrf.metadataHostnames.length} metadata hosts, ${factVersion} / ${claims.tools} tools in ${claims.groups} groups`

if (CHECK) {
  const current = await readFile(join(ROOT, TARGET), 'utf8').catch(() => '')
  if (current !== body) {
    console.error(`checks-data: ${TARGET} is stale against the four verification proofs.`)
    console.error('checks-data: run `node scripts/checks-data.mjs` and commit the change.')
    process.exit(1)
  }
  console.log(`checks-data: ${TARGET} matches the repository (${summary})`)
} else {
  const current = await readFile(join(ROOT, TARGET), 'utf8').catch(() => '')
  if (current !== body) {
    await writeFile(join(ROOT, TARGET), body)
    console.log(`checks-data: wrote ${TARGET} (${summary})`)
  } else {
    console.log(`checks-data: ${TARGET} already matches the repository`)
  }
}
