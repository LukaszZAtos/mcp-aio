/*
  R40: server speed numbers for the #speed section.

  Reads the measured figures from console/docs/proof/r417b-p95-steady.md and
  cross-checks the version and product counts against src/facts.ts and
  console/package.json. Writes src/speed.generated.json. With --check it fails
  when the proof loses a figure, the artifact is stale, or a version or
  tool-count claim drifts. The docs link target is verified to exist.

  Run from the repository root:
    node scripts/speed-data.mjs
    node scripts/speed-data.mjs --check
*/
import { readFile, writeFile } from 'node:fs/promises'
import { join } from 'node:path'

const ROOT = process.env.MCP_AIO_DIR || '.'
const PROOF = 'console/docs/proof/r417b-p95-steady.md'
const FACTS = 'src/facts.ts'
const PKG = 'console/package.json'
const DOCS = 'console/docs/timing-gates.md'
const TARGET = 'src/speed.generated.json'
const CHECK = process.argv.includes('--check')

function fail(message) {
  throw new Error(`speed-data: ${message}`)
}

const read = async (path, label) => {
  try {
    return await readFile(join(ROOT, path), 'utf8')
  } catch {
    fail(`${label} is missing: ${path}`)
  }
}

const [proof, factsSource, pkgSource, docs] = await Promise.all([
  read(PROOF, 'proof'),
  read(FACTS, 'facts file'),
  read(PKG, 'console package'),
  read(DOCS, 'timing docs'),
])
if (!docs.trim()) fail(`${DOCS}: timing docs are empty`)

const flat = (text) => text.replace(/\s+/g, ' ').trim()

function mustMatch(text, regex, label) {
  const match = text.match(regex)
  if (!match) fail(`${label}: expected figure is missing: ${regex}`)
  return match
}

function section(raw, heading, nextHeading, label) {
  const start = raw.indexOf(heading)
  if (start < 0) fail(`${label}: heading is missing: ${heading}`)
  const rest = raw.slice(start + heading.length)
  if (!nextHeading) return flat(rest)
  const end = rest.indexOf(nextHeading)
  if (end < 0) fail(`${label}: next heading is missing: ${nextHeading}`)
  return flat(rest.slice(0, end))
}

const round2 = (value) => Math.round(value * 100) / 100
const proofFlat = flat(proof)

/* ---------------------------------------------------- version and claims */

let facts
try {
  facts = JSON.parse(pkgSource).version
} catch {
  fail(`${PKG}: cannot parse JSON`)
}
const pkgVersion = facts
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

const proofVersion = mustMatch(
  proofFlat,
  /console version `([^`]+)` \(measured by `check:facts`; not bumped\)/,
  `${PROOF} version claim`,
)[1]
if (proofVersion !== factVersion) {
  fail(`${PROOF}: version claim ${proofVersion} drifted from ${FACTS} version ${factVersion}`)
}
if (proofVersion !== pkgVersion) {
  fail(`${PKG}: version ${pkgVersion} drifted from the proof version ${proofVersion}`)
}

const claimMatch = mustMatch(
  proofFlat,
  / (\d+) tools in (\d+) groups, (\d+) suites, (\d+) hosts, (\d+) profiles, setup defaults/,
  `${PROOF} tool-count claim`,
)
const proofClaims = {
  tools: Number(claimMatch[1]),
  groups: Number(claimMatch[2]),
  suites: Number(claimMatch[3]),
  hosts: Number(claimMatch[4]),
  profiles: Number(claimMatch[5]),
}
for (const key of Object.keys(claims)) {
  if (proofClaims[key] !== claims[key]) {
    fail(`${PROOF}: ${key} claim ${proofClaims[key]} drifted from ${FACTS} ${key} ${claims[key]}`)
  }
}

/* --------------------------------------------------------- baseline/method */

const baselineMs = Number(
  mustMatch(
    proofFlat,
    /startup-baseline\.json` \(([\d.]+) ms\) is untouched/,
    `${PROOF} baseline`,
  )[1],
)
const trials = Number(
  mustMatch(proofFlat, /`trialsPerLevel` 15 -> \*\*(\d+)\*\*/, `${PROOF} trialsPerLevel`)[1],
)
const processes = Number(
  mustMatch(proofFlat, /`latencyProcesses: (\d+)`/, `${PROOF} latencyProcesses`)[1],
)
const warmupCalls = Number(
  mustMatch(proofFlat, /`warmupCalls` 300 -> \*\*(\d+)\*\*/, `${PROOF} warmupCalls`)[1],
)
const callsPerTrial = Number(
  mustMatch(proofFlat, /`callsPerLevel` stays (\d+)/, `${PROOF} callsPerLevel`)[1],
)
const limitPct = Number(
  mustMatch(proofFlat, /`maxP95RegressionPct` (\d+)/, `${PROOF} maxP95RegressionPct`)[1],
)
const split = mustMatch(
  proofFlat,
  /split (\d+) each across (\d+) fresh short-lived latency server processes, each with `--expose-gc` and (\d+) excluded warm-up calls per level; every trial still runs (\d+) calls/,
  `${PROOF} method sentence`,
)
if (Number(split[1]) * Number(split[2]) !== trials) {
  fail(`${PROOF}: trials split ${split[1]} x ${split[2]} does not equal ${trials}`)
}
if (Number(split[2]) !== processes) fail(`${PROOF}: process count in method sentence drifted`)
if (Number(split[3]) !== warmupCalls) fail(`${PROOF}: warm-up count in method sentence drifted`)
if (Number(split[4]) !== callsPerTrial) fail(`${PROOF}: calls per trial in method sentence drifted`)

const allowedMs = round2(baselineMs * (1 + limitPct / 100))

/* -------------------------------------------------------------- CI figures */

const ciSection = section(proof, '## 7. CI', '## 8. Owner', 'CI section')
const sharedSection = section(proof, '## 2. Verdict', '## 3. What changed', 'shared runner section')
const sharedRunner = mustMatch(
  sharedSection,
  /shared `([^`]+)` Azure runner \((\d+) CPUs, (\d+) MB\)/,
  `${PROOF} shared runner`,
)
const runner = sharedRunner[1]
const runnerCpus = Number(sharedRunner[2])
const runnerMemoryMb = Number(sharedRunner[3])

const ciRun = mustMatch(
  ciSection,
  /started CI run \[(\d+)\]\(https:\/\/github\.com\/LukaszZAtos\/mcp-aio\/actions\/runs\/(\d+)\)/,
  `${PROOF} CI run link`,
)
if (ciRun[1] !== ciRun[2]) fail(`${PROOF}: CI run link text and URL differ`)
const commit = mustMatch(ciSection, /Push commit `([0-9a-f]{8})`/, `${PROOF} CI commit`)[1]
const ciJobId = Number(
  mustMatch(ciSection, /`Server speed and memory` job (\d+): success\./, `${PROOF} CI job`)[1],
)
const environment = mustMatch(
  ciSection,
  /Node `(v[\d.]+)`, ([^,`]+), (\d+) CPUs, (\d+) MB/,
  `${PROOF} CI environment`,
)
const node = environment[1]
const os = environment[2].trim()
const cpus = Number(environment[3])
const memoryMb = Number(environment[4])
if (cpus !== runnerCpus || memoryMb !== runnerMemoryMb) {
  fail(`${PROOF}: CI environment ${cpus} CPUs / ${memoryMb} MB drifted from shared runner ${runnerCpus} / ${runnerMemoryMb}`)
}

const p95Match = mustMatch(
  ciSection,
  /`callP95Ms` \(median of 45 trials, 3 processes\) \| ([\d.]+) ms \| ([\d.]+) ms \| PASS/,
  `${PROOF} CI p95`,
)
const regressionMatch = mustMatch(
  ciSection,
  /`callP95RegressionPct` \| \*\*([+-]?[\d.]+)%\*\* \| 5% \(allowed <= ([\d.]+) ms\) \| \*\*PASS\*\*/,
  `${PROOF} CI regression`,
)
const trialMatch = mustMatch(
  ciSection,
  /Trial p95 min-max \(45 trials\) \| ([\d.]+)-([\d.]+) ms \(spread ([\d.]+), stdev ([\d.]+)\)/,
  `${PROOF} CI trial range`,
)
const coldMatch = mustMatch(
  ciSection,
  /`coldStartMs` \| ([\d.]+) ms \| ([\d.]+) ms \| PASS/,
  `${PROOF} CI cold start`,
)
const rssMatch = mustMatch(
  ciSection,
  /`rssAfterStartMb` \/ first call \/ 100 calls \| ([\d.]+) \/ ([\d.]+) \/ ([\d.]+) MB \| ([\d.]+) \/ ([\d.]+) \/ ([\d.]+) MB \| PASS/,
  `${PROOF} CI memory`,
)
const processRssMatch = mustMatch(
  ciSection,
  /Process RSS after all calls \| ([\d.]+) MB \|/,
  `${PROOF} CI process RSS`,
)
const belowMatch = mustMatch(
  ciSection,
  /CI p95 median is ([\d.]+) ms below the allowed ([\d.]+) ms/,
  `${PROOF} CI margin below allowed`,
)

const ci = {
  runId: Number(ciRun[1]),
  commit,
  jobId: ciJobId,
  runner,
  os,
  node,
  cpus,
  memoryMb,
  p95Ms: Number(p95Match[1]),
  p95LimitMs: Number(p95Match[2]),
  regressionPct: Number(regressionMatch[1]),
  allowedMs: Number(regressionMatch[2]),
  trialMinMs: Number(trialMatch[1]),
  trialMaxMs: Number(trialMatch[2]),
  trialSpreadMs: Number(trialMatch[3]),
  trialStdevMs: Number(trialMatch[4]),
  coldStartMs: Number(coldMatch[1]),
  coldStartLimitMs: Number(coldMatch[2]),
  rssAfterStartMb: Number(rssMatch[1]),
  rssAfterFirstCallMb: Number(rssMatch[2]),
  rssAfter100CallsMb: Number(rssMatch[3]),
  rssAfterStartLimitMb: Number(rssMatch[4]),
  rssAfterFirstCallLimitMb: Number(rssMatch[5]),
  rssAfter100CallsLimitMb: Number(rssMatch[6]),
  rssProcessAfterAllCallsMb: Number(processRssMatch[1]),
  belowAllowedMs: Number(belowMatch[1]),
}

if (ci.allowedMs !== allowedMs) fail(`${PROOF}: CI allowed median ${ci.allowedMs} drifted from ${allowedMs}`)
if (Number(belowMatch[2]) !== allowedMs) fail(`${PROOF}: margin line allowed median drifted from ${allowedMs}`)
if (round2(allowedMs - ci.p95Ms) !== ci.belowAllowedMs) fail(`${PROOF}: CI margin below allowed drifted`)
if (Math.abs(round2(((ci.p95Ms - baselineMs) / baselineMs) * 100) - ci.regressionPct) > 0.01) {
  fail(`${PROOF}: CI regression ${ci.regressionPct}% does not match p95 ${ci.p95Ms} and baseline ${baselineMs}`)
}

/* ------------------------------------------------------ slowdown evidence */

const slowSection = section(proof, '## 5. Deliberately slowed build', '## 6. Gates and checks', 'slowdown section')
const delayMs = Number(
  mustMatch(slowSection, /a (\d+) ms busy loop at the start of the `memory_list` handler/, `${PROOF} slowdown delay`)[1],
)
const slowP95 = mustMatch(
  slowSection,
  /`callP95Ms` \(median of 45 trials, 3 processes\) \| ([\d.]+) ms \| ([\d.]+) ms \| PASS/,
  `${PROOF} slowdown p95`,
)
const slowRegression = mustMatch(
  slowSection,
  /`callP95RegressionPct` \| \*\*([+-]?[\d.]+)%\*\* \| 5% \(allowed (?:<= )?([\d.]+) ms\) \| \*\*FAIL\*\*/,
  `${PROOF} slowdown regression`,
)
const slowTrial = mustMatch(
  slowSection,
  /Trial p95 min-max \(45 trials\) \| ([\d.]+)-([\d.]+) ms/,
  `${PROOF} slowdown trial range`,
)
const slowExit = Number(
  mustMatch(slowSection, /same benchmark command returned \*\*exit (\d+)\*\*/, `${PROOF} slowdown exit`)[1],
)
const failedMetric = mustMatch(
  slowSection,
  /only `([A-Za-z0-9]+)` failed/,
  `${PROOF} slowdown failed metric`,
)[1]

const slowdown = {
  delayMs,
  p95Ms: Number(slowP95[1]),
  p95LimitMs: Number(slowP95[2]),
  regressionPct: Number(slowRegression[1]),
  allowedMs: Number(slowRegression[2]),
  trialMinMs: Number(slowTrial[1]),
  trialMaxMs: Number(slowTrial[2]),
  exitCode: slowExit,
  failedMetric,
}
if (slowExit === 0) fail(`${PROOF}: the deliberate slowdown proof must fail the gate`)
if (slowdown.allowedMs !== allowedMs) fail(`${PROOF}: slowdown allowed median drifted from ${allowedMs}`)
if (slowdown.regressionPct <= limitPct) fail(`${PROOF}: slowdown regression does not exceed the ${limitPct}% limit`)
if (Math.abs(round2(((slowdown.p95Ms - baselineMs) / baselineMs) * 100) - slowdown.regressionPct) > 0.01) {
  fail(`${PROOF}: slowdown regression ${slowdown.regressionPct}% does not match p95 ${slowdown.p95Ms} and baseline ${baselineMs}`)
}

/* ------------------------------------------------------------------- write */

const data = {
  generatedBy: 'scripts/speed-data.mjs',
  sources: {
    proof: PROOF,
    facts: FACTS,
    package: PKG,
  },
  proof: PROOF,
  docs: DOCS,
  version: proofVersion,
  claims,
  baselineMs,
  limitPct,
  allowedMs,
  method: {
    trials,
    processes,
    trialsPerProcess: trials / processes,
    warmupCalls,
    callsPerTrial,
  },
  ci,
  slowdown,
}
const body = `${JSON.stringify(data, null, 2)}\n`
const fixed2 = (value) => value.toFixed(2)
const summary = `CI p95 ${fixed2(ci.p95Ms)} ms vs baseline ${fixed2(baselineMs)} ms, cold start ${fixed2(ci.coldStartMs)} ms, RSS ${fixed2(ci.rssAfterStartMb)}/${fixed2(ci.rssAfterFirstCallMb)}/${fixed2(ci.rssAfter100CallsMb)} MB, ${trials} trials in ${processes} processes, slowdown ${fixed2(slowdown.p95Ms)} ms, ${proofVersion} / ${claims.tools} tools in ${claims.groups} groups`

if (CHECK) {
  const current = await readFile(join(ROOT, TARGET), 'utf8').catch(() => '')
  if (current !== body) {
    console.error(`speed-data: ${TARGET} is stale against ${PROOF}.`)
    console.error('speed-data: run `node scripts/speed-data.mjs` and commit the change.')
    process.exit(1)
  }
  console.log(`speed-data: ${TARGET} matches the repository (${summary})`)
} else {
  const current = await readFile(join(ROOT, TARGET), 'utf8').catch(() => '')
  if (current !== body) {
    await writeFile(join(ROOT, TARGET), body)
    console.log(`speed-data: wrote ${TARGET} (${summary})`)
  } else {
    console.log(`speed-data: ${TARGET} already matches the repository`)
  }
}
