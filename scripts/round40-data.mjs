/*
  R40: Round 40 browser intelligence and trust numbers for the #browser-intelligence
  section and the Accuracy (#quality) trust extension.

  Reads the measured figures from the four landed proof files:
    - console/docs/proof/r448-browser-tools.md (T173)
    - console/docs/proof/r455-aria-snapshot.md (T180)
    - console/docs/proof/r453-compaction-faithfulness.md (T178)
    - console/docs/proof/r451-grounding-check.md (T176)
  and the R451 fixture values from console/tests/efficiency-integrity.test.ts.
  Cross-checks the version and product counts against src/facts.ts and
  console/package.json. Writes src/round40.generated.json. With --check it fails
  when a proof loses a required figure, the artifact is stale, or a claim drifts.

  Run from the repository root:
    node scripts/round40-data.mjs
    node scripts/round40-data.mjs --check
*/
import { access, readFile, writeFile } from 'node:fs/promises'
import { join } from 'node:path'

const ROOT = process.env.MCP_AIO_DIR || '.'
const BROWSER_PROOF = 'console/docs/proof/r448-browser-tools.md'
const ARIA_PROOF = 'console/docs/proof/r455-aria-snapshot.md'
const COMPACTION_PROOF = 'console/docs/proof/r453-compaction-faithfulness.md'
const GROUNDING_PROOF = 'console/docs/proof/r451-grounding-check.md'
const GROUNDING_TESTS = 'console/tests/efficiency-integrity.test.ts'
const FACTS = 'src/facts.ts'
const PKG = 'console/package.json'
const BROWSER_DOCS = 'console/docs/browser.md'
const COMPACTION_REPORT_JSON = 'console/docs/proof-agent-ux/compaction-faithfulness.json'
const COMPACTION_REPORT_MD = 'console/docs/proof-agent-ux/compaction-faithfulness.md'
const COMPACTION_SET = 'console/scripts/compaction-faithfulness-tasks.json'
const TARGET = 'src/round40.generated.json'
const CHECK = process.argv.includes('--check')

function fail(message) {
  throw new Error(`round40-data: ${message}`)
}

const read = async (path, label) => {
  try {
    return await readFile(join(ROOT, path), 'utf8')
  } catch {
    fail(`${label} is missing: ${path}`)
  }
}

const [browserProof, ariaProof, compactionProof, groundingProof, groundingTests, factsSource, pkgSource, docs] = await Promise.all([
  read(BROWSER_PROOF, 'R448 proof'),
  read(ARIA_PROOF, 'R455 proof'),
  read(COMPACTION_PROOF, 'R453 proof'),
  read(GROUNDING_PROOF, 'R451 proof'),
  read(GROUNDING_TESTS, 'R451 grounding tests'),
  read(FACTS, 'facts file'),
  read(PKG, 'console package'),
  read(BROWSER_DOCS, 'browser docs'),
])
for (const path of [COMPACTION_REPORT_JSON, COMPACTION_REPORT_MD, COMPACTION_SET]) {
  await access(join(ROOT, path)).catch(() => fail(`linked file is missing: ${path}`))
}
if (!docs.trim()) fail(`${BROWSER_DOCS}: browser docs are empty`)

const flat = (text) => text.replace(/\s+/g, ' ').trim()
const fp = {
  browser: flat(browserProof),
  aria: flat(ariaProof),
  compaction: flat(compactionProof),
  grounding: flat(groundingProof),
  tests: flat(groundingTests),
}

function mustMatch(text, regex, label) {
  const match = text.match(regex)
  if (!match) fail(`${label}: expected figure is missing: ${regex}`)
  return match
}

function mustInclude(text, needle, label) {
  if (!text.includes(needle)) fail(`${label}: expected text is missing: ${needle}`)
}

/* ---------------------------------------------------- version and claims */

let pkgVersion
try {
  pkgVersion = JSON.parse(pkgSource).version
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
if (factVersion !== pkgVersion) {
  fail(`${PKG}: version ${pkgVersion} drifted from ${FACTS} version ${factVersion}`)
}
for (const [label, raw] of [
  [BROWSER_PROOF, browserProof],
  [ARIA_PROOF, ariaProof],
  [COMPACTION_PROOF, compactionProof],
  [GROUNDING_PROOF, groundingProof],
]) {
  if (raw.includes('console version')) {
    const claimed = mustMatch(raw, /console version `([^`]+)`/, `${label} version claim`)[1]
    if (claimed !== factVersion) fail(`${label}: version claim ${claimed} drifted from ${FACTS} version ${factVersion}`)
  } else {
    const claimed = mustMatch(raw, /\*\*Version:\*\* ([\d.]+);/, `${label} version claim`)[1]
    if (claimed !== factVersion) fail(`${label}: version claim ${claimed} drifted from ${FACTS} version ${factVersion}`)
  }
}
for (const [label, text] of [
  [BROWSER_PROOF, fp.browser],
  [ARIA_PROOF, fp.aria],
  [COMPACTION_PROOF, fp.compaction],
  [GROUNDING_PROOF, fp.grounding],
]) {
  mustInclude(text, `${claims.tools} tools in ${claims.groups} groups`, `${label} tool-count claim`)
  const suiteForms = [
    `${claims.suites} suites`,
    `suite count stays ${claims.suites}`,
    `${claims.suites} suites total`,
  ]
  if (!suiteForms.some((form) => text.includes(form))) {
    fail(`${label}: suite-count claim ${claims.suites} is missing`)
  }
}

/* ------------------------------------------------ R448 browser diagnostics */

mustInclude(fp.browser, 'Browser diagnostics in the browser group.', 'R448 browser group')
for (const tool of ['browser_performance', 'browser_network']) {
  mustInclude(fp.browser, `\`${tool}\``, 'R448 tools')
}
const waitMatch = mustMatch(
  fp.browser,
  /`waitMs` 0\.\.(\d+) \(default (\d+)\)/,
  'R448 waitMs range',
)
const detailMatch = mustMatch(fp.browser, /`detail` `([^`]+)`\/`([^`]+)`/, 'R448 detail modes')
const networkLimit = mustMatch(
  fp.browser,
  /`limit` 1\.\.(\d+) \(default (\d+)\)/,
  'R448 network limit',
)
const filterMax = Number(mustMatch(fp.browser, /`filter` max (\d+) chars/, 'R448 filter max')[1])
mustInclude(fp.browser, 'Core Web Vitals (LCP, INP, CLS, TTFB)', 'R448 Core Web Vitals')
mustInclude(fp.browser, 'render-blocking resources, largest elements and long tasks', 'R448 diagnostics detail')
for (const annotation of [
  '`readOnlyHint: true`',
  '`idempotentHint: true`',
  '`destructiveHint: false`',
  '`openWorldHint: false`',
]) {
  mustInclude(fp.browser, annotation, 'R448 annotations')
}
mustInclude(fp.browser, 'Tokens, cookies and secret query values are redacted', 'R448 redaction')
mustInclude(fp.browser, '`No browser session is attached.` error', 'R448 no-session error')
mustInclude(fp.browser, 'artifact store', 'R448 artifact spill')
mustInclude(
  fp.browser,
  'do **not** claim a performance score from this delivery, because the tests here are offline and no live website trace was recorded',
  'R448 offline/no-score rule',
)

/* ------------------------------------------------- R455 aria snapshot run */

const browserName = mustMatch(
  fp.aria,
  /Chromium Headless Shell ([\d.]+)/,
  'R455 browser version',
)
const fixtureTitle = mustMatch(fp.aria, /Page title: `([^`]+)`/, 'R455 fixture title')[1]
const nodeCounts = mustMatch(fp.aria, /Node count: \*\*(\d+) total, (\d+) returned\*\*/, 'R455 node count')
if (Number(nodeCounts[1]) !== Number(nodeCounts[2])) fail(`${ARIA_PROOF}: the fixture run must return every node`)
const textRow = mustMatch(
  fp.aria,
  /Default text mode \| ([\d,]+) \| ([\d,]+) \| `textChars: (\d+)`, `markdownChars: (\d+)`, (\d+) interactive elements/,
  'R455 text mode row',
)
const ariaRow = mustMatch(
  fp.aria,
  /Aria snapshot mode \| ([\d,]+) \| ([\d,]+) \| (\d+) nodes, no truncation/,
  'R455 aria mode row',
)
const savings = mustMatch(
  fp.aria,
  /Aria mode used ([\d,]+) fewer characters \(([\d.]+)%\) and ([\d,]+) fewer tokens \(([\d.]+)%\)/,
  'R455 savings',
)
const nodeCaps = mustMatch(
  fp.aria,
  /`maxNodes` defaults to (\d+) and is bounded to (\d+)/,
  'R455 maxNodes',
)
const charCaps = mustMatch(
  fp.aria,
  /`maxChars` defaults to (\d+) and is bounded to (\d+)/,
  'R455 maxChars',
)
const truncRows = [...fp.aria.matchAll(/`maxNodes: (\d+)`, `maxChars: (\d+)` \| (\d+) \/ (\d+) \| ([\d,]+) \| ([\d,]+) \| `([a-z_]+)`/g)]
if (truncRows.length !== 3) fail(`${ARIA_PROOF}: expected three real truncation rows, found ${truncRows.length}`)
const truncation = truncRows.map((row, index) => ({
  id: ['node-cap', 'max-chars', 'combined'][index],
  maxNodes: Number(row[1]),
  maxChars: Number(row[2]),
  returned: Number(row[3]),
  total: Number(row[4]),
  chars: Number(row[5].replace(/,/g, '')),
  tokens: Number(row[6].replace(/,/g, '')),
  reason: row[7],
}))
for (const row of truncation) {
  if (row.returned > row.total) fail(`${ARIA_PROOF}: truncation row returns more nodes than the fixture has`)
}
mustInclude(fp.aria, 'Click with the returned `button` ref `@e8` (`Place order`)', 'R455 click ref')
mustInclude(fp.aria, 'Re-inspect in aria mode gave the email field ref `@e3`', 'R455 type ref')
mustInclude(fp.aria, '`emailValueAfterType: "buyer@example.test"`', 'R455 typed value')
mustInclude(fp.aria, 'This is a DOM-derived semantic tree, not Chromium\'s full internal accessibility-object tree', 'R455 honest tree limit')
mustInclude(fp.aria, 'Default unchanged.', 'R455 default mode')
mustInclude(fp.aria, '`mode` defaults to `text`', 'R455 default text mode')
const sampleNodes = [
  { role: 'heading', name: 'Checkout accessibility fixture', ref: null, state: 'level: 1' },
  { role: 'textbox', name: 'Email address', ref: '@e3', state: 'disabled: false, required: true, readonly: false' },
  { role: 'checkbox', name: 'Accept the terms', ref: '@e6', state: 'disabled: false, checked: false, required: false, readonly: false' },
  { role: 'button', name: 'Place order', ref: '@e8', state: 'disabled: false' },
]
for (const node of sampleNodes) {
  mustInclude(fp.aria, `| \`${node.role}\` | ${node.name} | ${node.ref ? `\`${node.ref}\`` : '`null`'} |`, `R455 sample node ${node.role}`)
}

/* --------------------------------------------- R453 compaction guard */

const setSha = mustMatch(fp.compaction, /SHA-256 `([0-9a-f]{64})`/, 'R453 frozen set hash')[1]
const taskCount = Number(mustMatch(fp.compaction, /It contains (\d+) tasks, one per category/, 'R453 task count')[1])
const firstRunAt = mustMatch(fp.compaction, /Measured at `([^`]+)`/, 'R453 first run timestamp')[1]
const det = mustMatch(
  fp.compaction,
  /Deterministic half: (\d+)\/(\d+) passed\./,
  'R453 deterministic half',
)
const chars = mustMatch(
  fp.compaction,
  /Total characters fall from ([\d,]+) to ([\d,]+) \(([\d.]+)% reduction; per task ([\d.]+)% to ([\d.]+)%\) and estimated tokens \(`ceil\(chars \/ 4\)`\) from ([\d,]+) to ([\d,]+)/,
  'R453 characters and tokens',
)
const num = (value) => Number(value.replace(/,/g, ''))
const compaction = {
  proof: COMPACTION_PROOF,
  reportJson: COMPACTION_REPORT_JSON,
  reportMd: COMPACTION_REPORT_MD,
  frozenSet: COMPACTION_SET,
  frozenAt: mustMatch(fp.compaction, /was frozen (\d{4}-\d{2}-\d{2}) before its first run/, 'R453 frozen date')[1],
  firstRunAt,
  setSha256: setSha,
  tasks: taskCount,
  deterministicPassed: Number(det[1]),
  deterministicTotal: Number(det[2]),
  charsFull: num(chars[1]),
  charsCompacted: num(chars[2]),
  charsReductionPct: Number(chars[3]),
  perTaskMinReductionPct: Number(chars[4]),
  perTaskMaxReductionPct: Number(chars[5]),
  tokensFull: num(chars[6]),
  tokensCompacted: num(chars[7]),
  modelStatus: 'not_run',
  modelKeyVars: ['EVAL_MODEL_API_KEY', 'OPENAI_API_KEY'],
}
if (compaction.deterministicPassed !== compaction.tasks || compaction.deterministicTotal !== compaction.tasks) {
  fail(`${COMPACTION_PROOF}: deterministic half must pass every task`)
}
if (Math.round(((compaction.charsFull - compaction.charsCompacted) / compaction.charsFull) * 10000) / 100 !== compaction.charsReductionPct) {
  fail(`${COMPACTION_PROOF}: character reduction does not match ${compaction.charsFull} -> ${compaction.charsCompacted}`)
}
/* Estimated tokens sum ceil(chars / 4) per task, so the total is at least ceil(total chars / 4) and at most that plus one per task. */
const tokenBounds = (chars, tokens) => {
  const base = Math.ceil(chars / 4)
  return tokens >= base && tokens < base + compaction.tasks
}
if (!tokenBounds(compaction.charsFull, compaction.tokensFull) || !tokenBounds(compaction.charsCompacted, compaction.tokensCompacted)) {
  fail(`${COMPACTION_PROOF}: estimated tokens must match ceil(chars / 4) summed over the tasks`)
}
mustInclude(fp.compaction, 'Model half: NOT RUN.', 'R453 model half')
mustInclude(fp.compaction, '`EVAL_MODEL_API_KEY` and `OPENAI_API_KEY` unset', 'R453 missing key vars')
mustInclude(fp.compaction, 'No model score, interval or token bill is invented.', 'R453 no invented model score')
mustInclude(fp.compaction, 'first result stays pending a key under the frozen-set rule', 'R453 frozen-set rule')
mustInclude(fp.compaction, 'default model setting is `gpt-4o-mini`', 'R453 model setting')

/* --------------------------------------------- R451 grounding check */

const caps = mustMatch(
  fp.grounding,
  /Lists are capped \((\d+) references per list, (\d+) sentences, (\d+) characters per quoted sentence\)/,
  'R451 list caps',
)
const urlsCap = mustMatch(
  fp.grounding,
  /`explicitSourceUrls` \(max (\d+) URLs x (\d+) characters\)/,
  'R451 explicitSourceUrls cap',
)
for (const marker of [
  '`path:line` and `path:start-end` citations are resolved in the workspace and checked against the real line count',
  '`unsupportedReferences` with its reason',
  '`explicitSourceUrls`',
  '`http_request`/`web_fetch` trace events',
  '`out_...` outcome ids and `trun_...` test-run ids',
  '`art_...` artifact ids',
  '`unverifiableReferences` and `sourceCoverage`',
  '`unsupportedSentences` with `status: "unsupported"`',
  '`truncated` and a bounded summary',
]) {
  mustInclude(fp.grounding, marker, 'R451 grounding behavior')
}
for (const marker of [
  "draftText: 'Value is in src/demo.ts:2. Guard is in src/demo.ts:1-3. Broken line src/demo.ts:99. Broken range src/demo.ts:2-8. Missing file src/missing.ts:1.'",
  "['src/demo.ts:2', 'src/demo.ts:1-3']",
  "assert.equal(badLine?.reason, 'line_out_of_range')",
  'assert.equal(badLine?.lineCount, 3)',
  "assert.equal(missingLineFile?.reason, 'file_missing')",
  "assert.ok(lineReport.unsupportedSentences.some((item) => item.sentence === 'Broken line src/demo.ts:99.'))",
  "draftText: 'See https://invented.example.com/fake for data.'",
  "assert.equal(badUrl?.reason, 'url_not_in_turn_sources')",
  "assert.equal(urlFail.unsupportedSentences[0]?.status, 'unsupported')",
  "assert.ok(bareGrounding.unverifiableReferences.some((ref) => ref.refType === 'url' && ref.reason === 'url_sources_unavailable'))",
  "assert.ok(bareGrounding.unverifiableReferences.some((ref) => ref.refType === 'outcome_id' && ref.reason === 'outcome_ledger_unavailable'))",
  "assert.equal(sentenceReport.unsupportedSentences[0]?.sentence, 'This plain claim has no matching source in the turn.')",
  "assert.equal(sentenceReport.unsupportedSentences[0]?.status, 'unsupported')",
]) {
  mustInclude(fp.tests, marker, 'R451 test fixture')
}
const grounding = {
  proof: GROUNDING_PROOF,
  tests: GROUNDING_TESTS,
  tool: 'agent_efficiency_verify_grounding',
  caps: {
    referencesPerList: Number(caps[1]),
    sentences: Number(caps[2]),
    sentenceChars: Number(caps[3]),
    explicitSourceUrls: Number(urlsCap[1]),
    explicitSourceUrlChars: Number(urlsCap[2]),
  },
  example: {
    passRefs: ['src/demo.ts:2', 'src/demo.ts:1-3'],
    badLine: 'src/demo.ts:99',
    badLineReason: 'line_out_of_range',
    lineCount: 3,
    badRange: 'src/demo.ts:2-8',
    missingFile: 'src/missing.ts:1',
    missingReason: 'file_missing',
    quotedSentence: 'Broken line src/demo.ts:99.',
    plainSentence: 'This plain claim has no matching source in the turn.',
    badUrl: 'https://invented.example.com/fake',
    badUrlReason: 'url_not_in_turn_sources',
    badUrlSentence: 'See https://invented.example.com/fake for data.',
    unavailableUrlReason: 'url_sources_unavailable',
    unavailableOutcomeReason: 'outcome_ledger_unavailable',
  },
}

/* ------------------------------------------------------------------- write */

const data = {
  generatedBy: 'scripts/round40-data.mjs',
  sources: {
    browser: BROWSER_PROOF,
    aria: ARIA_PROOF,
    compaction: COMPACTION_PROOF,
    grounding: GROUNDING_PROOF,
    groundingTests: GROUNDING_TESTS,
    facts: FACTS,
    package: PKG,
  },
  version: factVersion,
  claims,
  browser: {
    proof: BROWSER_PROOF,
    docs: BROWSER_DOCS,
    tools: ['browser_performance', 'browser_network'],
    performance: {
      tool: 'browser_performance',
      vitals: ['LCP', 'INP', 'CLS', 'TTFB'],
      reloadDefault: false,
      waitMinMs: 0,
      waitMaxMs: Number(waitMatch[1]),
      waitDefaultMs: Number(waitMatch[2]),
      detailModes: [detailMatch[1], detailMatch[2]],
    },
    network: {
      tool: 'browser_network',
      kinds: ['requests', 'console'],
      defaultLimit: Number(networkLimit[2]),
      maxLimit: Number(networkLimit[1]),
      filterMaxChars: filterMax,
    },
    annotations: {
      readOnlyHint: true,
      idempotentHint: true,
      destructiveHint: false,
      openWorldHint: false,
    },
    noSession: 'No browser session is attached.',
    offlineOnly: true,
    liveScoreClaimed: false,
  },
  aria: {
    proof: ARIA_PROOF,
    docs: BROWSER_DOCS,
    tool: 'browser_inspect',
    defaultMode: 'text',
    ariaMode: 'aria',
    browser: `Chromium Headless Shell ${browserName[1]}`,
    fixtureTitle,
    totalNodes: Number(nodeCounts[1]),
    returnedNodes: Number(nodeCounts[2]),
    truncated: false,
    defaultMaxNodes: Number(nodeCaps[1]),
    maxNodes: Number(nodeCaps[2]),
    defaultMaxChars: Number(charCaps[1]),
    maxChars: Number(charCaps[2]),
    text: {
      chars: num(textRow[1]),
      tokens: num(textRow[2]),
      textChars: Number(textRow[3]),
      markdownChars: Number(textRow[4]),
      interactiveElements: Number(textRow[5]),
    },
    aria: {
      chars: num(ariaRow[1]),
      tokens: num(ariaRow[2]),
    },
    fewerChars: num(savings[1]),
    fewerCharsPct: Number(savings[2]),
    fewerTokens: num(savings[3]),
    fewerTokensPct: Number(savings[4]),
    refs: {
      clickRef: '@e8',
      clickName: 'Place order',
      typeRef: '@e3',
      typeName: 'Email address',
      typedValue: 'buyer@example.test',
    },
    sampleNodes,
    truncation,
  },
  compaction,
  grounding,
}
if (data.aria.fewerChars !== data.aria.text.chars - data.aria.aria.chars) {
  fail(`${ARIA_PROOF}: fewer characters does not match response chars`)
}
if (data.aria.fewerTokens !== data.aria.text.tokens - data.aria.aria.tokens) {
  fail(`${ARIA_PROOF}: fewer tokens does not match response tokens`)
}
const fewerCharsPct = Math.round((data.aria.fewerChars / data.aria.text.chars) * 1000) / 10
const fewerTokensPct = Math.round((data.aria.fewerTokens / data.aria.text.tokens) * 1000) / 10
if (fewerCharsPct !== data.aria.fewerCharsPct || fewerTokensPct !== data.aria.fewerTokensPct) {
  fail(`${ARIA_PROOF}: savings percentages do not match the fixture response sizes`)
}

const body = `${JSON.stringify(data, null, 2)}\n`
const summary = `aria ${data.aria.aria.tokens} vs ${data.aria.text.tokens} tokens on ${data.aria.totalNodes} nodes, compaction ${compaction.deterministicPassed}/${compaction.deterministicTotal} deterministic, model not_run, grounding caps ${grounding.caps.referencesPerList}/${grounding.caps.sentences}/${grounding.caps.sentenceChars}, ${factVersion} / ${claims.tools} tools in ${claims.groups} groups`

if (CHECK) {
  const current = await readFile(join(ROOT, TARGET), 'utf8').catch(() => '')
  if (current !== body) {
    console.error(`round40-data: ${TARGET} is stale against the four Round 40 proofs.`)
    console.error('round40-data: run `node scripts/round40-data.mjs` and commit the change.')
    process.exit(1)
  }
  console.log(`round40-data: ${TARGET} matches the repository (${summary})`)
} else {
  const current = await readFile(join(ROOT, TARGET), 'utf8').catch(() => '')
  if (current !== body) {
    await writeFile(join(ROOT, TARGET), body)
    console.log(`round40-data: wrote ${TARGET} (${summary})`)
  } else {
    console.log(`round40-data: ${TARGET} already matches the repository`)
  }
}
