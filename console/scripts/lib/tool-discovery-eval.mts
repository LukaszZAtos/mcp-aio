import { readFile } from 'node:fs/promises'

import { buildDescribedTool, exampleArgsForSchema } from '../../agent-env-mcp-server/src/lib/tool-discovery.js'
import { TOOL_GROUPS } from '../../agent-env-mcp-server/src/tools/env.js'
import { searchToolCatalog, type SearchableTool } from '../../agent-env-mcp-server/src/tools/tool-search.js'
import type { HardQueryFile } from './agent-ux-hard.mts'

export interface DiscoveryProfileMetrics {
  top1: number
  top3: number
  mrr: number
  noToolCorrect: number
  noToolTotal: number
  noToolRate: number
  correctToolInvocations: number
  toolQueries: number
  invocationRate: number
  schemaTokens: number
  totalScenarioTokens: number
  avgScenarioTokens: number
  maxScenarioTokens: number
}

export interface DiscoveryExample {
  query: string
  searchText: string
  searchChars: number
  searchTokens: number
  describeText: string
  describeChars: number
  describeTokens: number
}

export interface ToolDiscoveryReport {
  formulas: string
  queries: number
  gateway: DiscoveryProfileMetrics
  full: DiscoveryProfileMetrics
  costRatio: number
  example: DiscoveryExample
  gatewayTools: number
  fullTools: number
  gatewaySchemaTokens: number
  fullSchemaTokens: number
  averageSearchTokens: number
  maxSearchTokens: number
  averageDescribeTokens: number
  maxDescribeTokens: number
}

interface SnapshotTool {
  name: string
  title?: string | null
  description?: string | null
  inputSchema?: Record<string, unknown> | null
  outputSchema?: Record<string, unknown> | null
}

interface SnapshotFile {
  profiles: Record<string, { tools: SnapshotTool[] }>
}

function estimateTokens(text: string): number {
  return Math.ceil(text.length / 4)
}

function round(value: number, digits = 4): number {
  const factor = 10 ** digits
  return Math.round(value * factor) / factor
}

function catalogFromSnapshot(tools: SnapshotTool[]): SearchableTool[] {
  const groupByTool = new Map<string, string>()
  for (const group of TOOL_GROUPS) {
    for (const tool of group.tools) groupByTool.set(tool, group.group)
  }
  return tools.map((tool) => ({
    name: tool.name,
    title: tool.title ?? tool.name,
    description: tool.description ?? '',
    group: groupByTool.get(tool.name) ?? 'other',
    source: 'builtin' as const,
    inputSchema: tool.inputSchema ?? undefined,
    outputSchema: tool.outputSchema ?? undefined,
  }))
}

export async function runToolDiscoveryEvaluation(
  snapshotPath: string,
  hardQueriesPath: string,
): Promise<ToolDiscoveryReport> {
  const snapshot = JSON.parse(await readFile(snapshotPath, 'utf8')) as SnapshotFile
  const hardFile = JSON.parse(await readFile(hardQueriesPath, 'utf8')) as HardQueryFile
  const fullTools = snapshot.profiles.full?.tools ?? []
  const gatewayTools = snapshot.profiles.gateway?.tools ?? []
  if (fullTools.length === 0 || gatewayTools.length === 0) {
    throw new Error('snapshot must contain gateway and full profiles')
  }
  const catalog = catalogFromSnapshot(fullTools)
  const entryByName = new Map(catalog.map((entry) => [entry.name, entry]))
  const fullSchemaTokens = estimateTokens(JSON.stringify(fullTools))
  const gatewaySchemaTokens = estimateTokens(JSON.stringify(gatewayTools))

  let top1 = 0
  let top3 = 0
  let reciprocalSum = 0
  let noToolTotal = 0
  let noToolCorrect = 0
  let toolQueries = 0
  let correctToolInvocations = 0
  let totalGatewayTokens = 0
  let maxGatewayTokens = 0
  let totalFullTokens = 0
  let maxFullTokens = 0
  let totalSearchTokens = 0
  let maxSearchTokens = 0
  let totalDescribeTokens = 0
  let maxDescribeTokens = 0
  let describeCalls = 0
  // The requested 48-query hard set is the first 48 entries; later sets may append queries.
  const selectedQueries = hardFile.queries.slice(0, 48)
  const queriesWithTool = selectedQueries.filter((query) => query.expected.length > 0)
  const exampleQuery =
    selectedQueries.find((query) => query.id === 'paraphrase-en-approved') ?? queriesWithTool[0] ?? selectedQueries[0]!

  for (const query of selectedQueries) {
    const result = searchToolCatalog(catalog, { query: query.query, limit: 8 })
    const ranked = result.matches.map((match) => match.name)
    const acceptable = [...query.expected, ...(query.alternatives ?? [])]
    let rank: number | null = null
    if (query.expected.length === 0) {
      noToolTotal += 1
      if (result.count === 0) {
        noToolCorrect += 1
        rank = 1
      }
    } else {
      toolQueries += 1
      const index = ranked.findIndex((name) => acceptable.includes(name))
      rank = index >= 0 ? index + 1 : null
      if (rank === 1) correctToolInvocations += 1
    }
    if (rank === 1) top1 += 1
    if (rank !== null && rank <= 3) top3 += 1
    if (rank !== null) reciprocalSum += 1 / rank

    const searchText = JSON.stringify(result, null, 2)
    const searchTokens = estimateTokens(searchText)
    totalSearchTokens += searchTokens
    if (searchTokens > maxSearchTokens) maxSearchTokens = searchTokens
    const searchRequestTokens = estimateTokens(
      JSON.stringify({ tool: 'tool_search', arguments: { query: query.query } }),
    )
    let gatewayTokens = gatewaySchemaTokens + searchRequestTokens + searchTokens
    let fullTokens = fullSchemaTokens
    const chosen = result.count > 0 ? ranked[0] : null
    if (query.expected.length > 0 && chosen && entryByName.has(chosen)) {
      const entry = entryByName.get(chosen)!
      const described = buildDescribedTool(entry)
      const describeText = JSON.stringify({ count: 1, tools: [described] }, null, 2)
      const describeTokens = estimateTokens(describeText)
      totalDescribeTokens += describeTokens
      describeCalls += 1
      if (describeTokens > maxDescribeTokens) maxDescribeTokens = describeTokens
      const describeRequestTokens = estimateTokens(
        JSON.stringify({ tool: 'tool_describe', arguments: { tools: [chosen] } }),
      )
      const args = exampleArgsForSchema(entry.inputSchema)
      const dispatchRequestTokens = estimateTokens(
        JSON.stringify({ tool: 'tool_dispatch', arguments: { tool: chosen, args } }),
      )
      gatewayTokens += describeRequestTokens + describeTokens + dispatchRequestTokens
      const directCallTokens = estimateTokens(JSON.stringify({ name: chosen, arguments: args }))
      fullTokens += directCallTokens
    }
    totalGatewayTokens += gatewayTokens
    totalFullTokens += fullTokens
    if (gatewayTokens > maxGatewayTokens) maxGatewayTokens = gatewayTokens
    if (fullTokens > maxFullTokens) maxFullTokens = fullTokens
  }

  const total = Math.max(selectedQueries.length, 1)
  const gateway: DiscoveryProfileMetrics = {
    top1: round(top1 / total),
    top3: round(top3 / total),
    mrr: round(reciprocalSum / total),
    noToolCorrect,
    noToolTotal,
    noToolRate: round(noToolCorrect / Math.max(noToolTotal, 1)),
    correctToolInvocations,
    toolQueries,
    invocationRate: round(correctToolInvocations / Math.max(toolQueries, 1)),
    schemaTokens: gatewaySchemaTokens,
    totalScenarioTokens: totalGatewayTokens,
    avgScenarioTokens: Math.round(totalGatewayTokens / total),
    maxScenarioTokens: maxGatewayTokens,
  }
  const full: DiscoveryProfileMetrics = {
    top1: gateway.top1,
    top3: gateway.top3,
    mrr: gateway.mrr,
    noToolCorrect,
    noToolTotal,
    noToolRate: gateway.noToolRate,
    correctToolInvocations,
    toolQueries,
    invocationRate: gateway.invocationRate,
    schemaTokens: fullSchemaTokens,
    totalScenarioTokens: totalFullTokens,
    avgScenarioTokens: Math.round(totalFullTokens / total),
    maxScenarioTokens: maxFullTokens,
  }

  const exampleSearch = searchToolCatalog(catalog, { query: exampleQuery.query, limit: 8 })
  const exampleSearchText = JSON.stringify(exampleSearch, null, 2)
  const exampleChosen = exampleSearch.matches[0]?.name ?? queriesWithTool[0]?.expected[0] ?? 'memory_list'
  const exampleEntry = entryByName.get(exampleChosen) ?? catalog.find((entry) => entry.name === exampleChosen) ?? {
    name: exampleChosen,
    title: exampleChosen,
    description: '',
    group: 'other',
    source: 'builtin' as const,
    inputSchema: undefined,
  }
  const exampleDescribe = { count: 1, tools: [buildDescribedTool(exampleEntry)] }
  const exampleDescribeText = JSON.stringify(exampleDescribe, null, 2)

  return {
    formulas:
      'tokens = ceil(characters / 4). A scenario is one user request answered in one turn: the full profile pays its tools/list schema plus the direct call request; the gateway profile pays its tools/list schema, the tool_search request and response, tool_describe request and response, and the tool_dispatch request. Target-tool result tokens are identical in both profiles and are excluded. Response text is the pretty-printed JSON the server sends. Accuracy ranks the top 8 tool_search hits with the same expected/alternatives rule as the hard set; no-tool is correct when count=0; invocation rate is the share of tool-required queries whose first hit is acceptable.',
    queries: selectedQueries.length,
    gateway,
    full,
    costRatio: round(full.totalScenarioTokens / Math.max(gateway.totalScenarioTokens, 1), 2),
    example: {
      query: exampleQuery.query,
      searchText: exampleSearchText,
      searchChars: exampleSearchText.length,
      searchTokens: estimateTokens(exampleSearchText),
      describeText: exampleDescribeText,
      describeChars: exampleDescribeText.length,
      describeTokens: estimateTokens(exampleDescribeText),
    },
    gatewayTools: gatewayTools.length,
    fullTools: fullTools.length,
    gatewaySchemaTokens,
    fullSchemaTokens,
    averageSearchTokens: Math.round(totalSearchTokens / total),
    maxSearchTokens,
    averageDescribeTokens: Math.round(totalDescribeTokens / Math.max(describeCalls, 1)),
    maxDescribeTokens,
  }
}

export interface TaskCostSection {
  tokenizer: string
  traceNote: string
  tasks: Array<{
    id: string
    name: string
    profiles: Record<
      string,
      {
        inputTokens: number
        outputTokens: number
        totalTokens: number
        modelCalls: number
        redundantCalls: number
        durationMs: number
        ok: boolean
        problems: string[]
      }
    >
  }>
}

export interface MeasuredControlMetrics {
  total: number
  top1: number
  top3: number
  mrr: number
  noToolCorrect: number
  noToolTotal: number
  misses: unknown[]
}

export interface MeasuredControl {
  id: string
  report: { metrics: MeasuredControlMetrics }
}

export interface DiscoveryThresholds {
  hardTop1Min: number
  hardTop3Min: number
  hardMrrMin: number
  hardNoToolMin: number
}

export function markdownToolDiscoveryReport(
  report: ToolDiscoveryReport,
  tasks?: TaskCostSection | null,
  controls?: MeasuredControl[],
  thresholds?: Partial<DiscoveryThresholds>,
): string {
  const { example, gateway, full } = report
  const measured = (id: string): MeasuredControlMetrics | undefined =>
    controls?.find((item) => item.id === id)?.report.metrics
  const queryCount = (id: string): string => String(measured(id)?.total ?? 'unknown')
  const top1Of = (id: string): string => measured(id)?.top1.toFixed(3) ?? 'unknown'
  const afterFixSentence = (id: string): string => {
    const metrics = measured(id)
    if (!metrics) return 'no measured result for this set'
    const misses = metrics.misses.length
    const hits = metrics.total - misses
    return `top-1 ${metrics.top1.toFixed(3)} (${hits}/${metrics.total}), top-3 ${metrics.top3.toFixed(3)}, MRR ${metrics.mrr.toFixed(3)}, no-tool ${metrics.noToolCorrect}/${metrics.noToolTotal}, ${misses} ${misses === 1 ? 'miss' : 'misses'}`
  }
  const afterFixCompact = (id: string): string => {
    const metrics = measured(id)
    if (!metrics) return 'no measured result for this set'
    return `${metrics.top1.toFixed(3)} / ${metrics.top3.toFixed(3)} / ${metrics.mrr.toFixed(3)}, ${metrics.noToolCorrect}/${metrics.noToolTotal} no-tool`
  }
  const hardTop1Min = (thresholds?.hardTop1Min ?? 0.9).toFixed(2)
  const hardTop3Min = (thresholds?.hardTop3Min ?? 0.95).toFixed(2)
  const hardMrrMin = (thresholds?.hardMrrMin ?? 0.93).toFixed(2)
  const hardNoToolMin = (thresholds?.hardNoToolMin ?? 0.85).toFixed(2)
  const lines = [
    '# Tool discovery on the gateway profile',
    '',
    'This document is generated by `npm run eval:agent-ux` from `scripts/lib/tool-discovery-eval.mts`. It shows how an agent with only the gateway profile finds and describes any tool without loading the full `tools/list` catalogue.',
    '',
    'Static historical text (round names, first-run and probe scores, the historical 376-tool count, task step ranges and product limits) was last reviewed 2026-12-19. Query totals, after-fix scores, cost tables, timings, thresholds and task tokens come from the measured result objects written to `console/docs/proof-agent-ux/eval.json` and `console/docs/proof-agent-ux/tasks.json`.',
    '',
    '## Tuning sets and measurement-only sets',
    '',
    'Control sets `control1` (' + queryCount('control1') + ' queries), `control2` (' + queryCount('control2') + ' queries) and `control3` (' + queryCount('control3') + ' queries) are **tuning/regression sets**. They were written before their first run, then general ranking fixes were made after looking at their misses. They are useful for catching regressions and for finding general ranking gaps, but their scores are no longer an unbiased estimate of what a new user sees: the fixes were chosen with these sets in view.',
    '',
    '`control4` (' + queryCount('control4') + ' queries, 10 each in EN, DE, ES, FR, UK and PL, with typos and colloquial wording) was written from the perspective of someone who sees the 376-tool catalogue for the first time. It was frozen with SHA-256 `6e4447bb7d535e09d9adf37574dd1745fd5db0f9dc133c48a020242f4c5646f0` before its first run and measured top-1 0.433, top-3 0.683, MRR 0.556. Its 34 misses were then grouped into error classes and used as diagnostics for general ranking fixes, so its later ' + top1Of('control4') + ' is an after-fix regression number, not an unseen-user estimate. It stays role `measurement`, is non-blocking, and its file is never edited.',
    '',
    '`control5` (' + queryCount('control5') + ' queries: 28 EN + 7 each DE, ES, FR, UK and PL; 35 non-English, 18 with typos or missing diacritics) is a **measurement-only set** written after control4 with a different method: short workflow-ticket lines derived from tool purpose descriptions rather than first-time-user chat. It was frozen with SHA-256 `3919237147819c86243a44d0e2cce7f8ab41053e65a3b4cb2bdce967e1de58eb` before its first run. Its first run was top-1 0.571, top-3 0.730, MRR 0.674, no-tool 4/5 (target top-1 >= 0.70 missed; 36/63 top-1, needs 45/63). No ranking change was made after that first result. In R51 its 27 misses were grouped into error classes and fixed with general ranking changes; control5 was rerun unchanged as an after-fix measurement: ' + afterFixSentence('control5') + '. That after-fix value is a regression measurement, not unseen-user evidence; the file and checksum were not edited.',
    '',
    '`control6` (' + queryCount('control6') + ' queries: 10 each in EN, DE, ES, FR, UK and PL; 26 typo or missing-diacritic forms; 6 no-tool) is a **measurement-only set** written with a third method: conversational small-team chat messages authored from everyday role/scenario cards with personal context, not from tool purpose descriptions. It was frozen with SHA-256 `017e005dea662fd75de82ad5edd61540626e052cceafd01774c907a3fa0e12e8` before its first run and run once without tuning. First-run result: top-1 0.733 (44/60; meets the R51 >= 0.70 target), top-3 0.767, MRR 0.747, no-tool 5/6, 16 misses; below the shared 0.85 reporting threshold, so it is shown as `POMIAR — poniżej progu` and never blocks. In R52 its 16 misses were grouped into error classes and fixed with general ranking changes; control6 was rerun unchanged as an after-fix measurement: ' + afterFixSentence('control6') + '. That after-fix value is a regression measurement, not unseen-user evidence; its file and checksum were not edited.',
    '',
    '`control7` (' + queryCount('control7') + ' queries: 10 each in EN, DE, ES, FR, UK and PL; 19 typo or missing-diacritic forms; 6 no-tool) is a **measurement-only set** written with a fourth method: terse command-bar/search-log keyword fragments from a mock internal tool-finder search box grouped by team topic, not full first-time-user prompts, workflow tickets or conversational chat. It was frozen with SHA-256 `88640300e55fedab26abbf4a8ee84b1c74afb796edfbee7411040761d91bf277` before its first run and run once without tuning. First-run result: top-1 0.933 (56/60; meets the R52 >= 0.70 target), top-3 0.983, MRR 0.956, no-tool 5/6, 4 misses; all three shared thresholds are met (margins +0.083 / +0.063 / +0.106), the harness status is `POMIAR` and it never blocks. The R52 report text wrongly called it below 0.85; no threshold failed. no-tool 5/6 is shown for information only: control status is set by top-1, top-3 and MRR, and there is no no-tool threshold for control sets. No ranking change was made after that first run. In R53 its 4 misses were grouped into error classes and fixed with general ranking changes: concrete update/delete action no longer hidden by a schedule intent (1); stronger strong-content name/title bonus for search intent (2); no-tool guard extended from four to three content concepts when an unsupported request matches only one generic concept (1). control7 was rerun unchanged as an after-fix measurement: ' + afterFixSentence('control7') + '. That after-fix value is a regression measurement, not unseen-user evidence; the file and checksum were not edited.',
    '',
    '`control8` (' + queryCount('control8') + ' queries: 10 each in EN, DE, ES, FR, UK and PL; 19 typo or missing-diacritic forms; 6 no-tool) is a **measurement-only set** written with a fifth method: spoken commands and questions dictated to an internal ops voice assistant, with wake words, filler words, polite spoken phrasing and speech-recognition typos, different from control4 first-time-user prompts, control5 workflow tickets, control6 conversational chat and control7 command-bar/search-log keyword fragments. It was frozen with SHA-256 `a6bd7a8a9d2e4771115bf4550db8307cfc737e1f67d71964a9b6045a836bdd4d` before its first run and run once without tuning. First-run result: top-1 0.917 (55/60; meets the R53 >= 0.80 target), top-3 0.933, MRR 0.930, no-tool 5/6, 5 misses. All three shared thresholds pass, but the top-3 margin is +0.013 (< 0.03), so the status was `POMIAR — na granicy` with a warning, never blocking. The R53 no-tool target (6/6) was missed: one out-of-scope French consumer request returned a confident match (5/6). In R57 its 5 misses were grouped into error classes and fixed with general ranking changes: a stronger action-agreement boost for get plus demotion of a different retrieval action tool, deploy treated as a domain action with multilingual deployment nouns, pause typo variants, Polish poszukaj, and a short-stem guard for unknown foreign words (which also removes the no-tool false positive); 35 consumer no-tool examples across six languages were checked and all return no match. control8 was rerun unchanged as an after-fix measurement: ' + afterFixSentence('control8') + '. That after-fix value is a regression measurement, not unseen-user evidence; its file and checksum were not edited.',
    '',
    '`control9` (' + queryCount('control9') + ' queries: 10 each in EN, DE, ES, FR, UK and PL; 19 typo or missing-diacritic forms; 6 no-tool) is a **measurement-only set** written with a sixth method: clipped internal support-chat snippets and runbook FAQ questions in team shorthand with jargon and abbreviations, different from control4 first-time-user prompts, control5 workflow tickets, control6 conversational chat, control7 command-bar/search-log keyword fragments and control8 voice dictation. It was frozen with SHA-256 `97a1a11b1ce84a1d60ea629e06b270ceb2b398a7594e727636708ed176967a1e` before its first run and run once without tuning. First-run result: top-1 0.900 (54/60; meets the R57 >= 0.80 target), top-3 0.967, MRR 0.934, no-tool 6/6, 6 misses. All three shared thresholds pass with margins +0.050 / +0.047 / +0.084, so the status was `POMIAR` with no near-boundary warning. No ranking change was made after that first run. In R61 its 6 misses were grouped into error classes and fixed with general ranking changes (uncommitted/working-tree and commit-log vocabulary and typo forms, imperative note/read/open actions, French change nouns, capability-lookup French function-word stopwords, and no-tool guards for a pure action wrapper and one-word French `pas` negation); 36 consumer no-tool probes across six languages return no match. control9 was rerun unchanged as an after-fix measurement: ' + afterFixSentence('control9') + '. That after-fix value is a regression measurement, not unseen-user evidence; its file and checksum were not edited.',
    '',
    '`control10` (' + queryCount('control10') + ' queries) is a seventh **measurement-only set** written with a seventh method: README and product-documentation paraphrases. It has 60 task paraphrases (10 each in EN, PL, DE, ES, FR and UK; 18 with a realistic typo or missing diacritics/apostrophes), 6 everyday consumer no-tool requests (one per language) and 4 out-of-catalog concept requests (EN, PL, DE, ES), all written as a user who read the README and docs and does not know tool names. It was frozen with SHA-256 `cc7e8c8083d9d40de0f90bb89b86b9d021f2f61bcbfc9fa3d2d32c61ded676ab` before its first run and run once without tuning. First-run result: top-1 0.571 (40/70; below the R66 >= 0.80 target), top-3 0.729, MRR 0.659, no-tool 10/10 (6/6 consumer and 4/4 out-of-catalog; the R66 consumer target 6/6 is met), 30 misses; all three shared thresholds are missed (margins -0.279 / -0.191 / -0.191), so the status is `POMIAR — poniżej progu` and it never blocks. No ranking change was made after that first run; its file and checksum were not edited. In R68 its 30 misses were grouped into seven general error classes (question/list framing, participles as states, git presence vs diff, multilingual vocabulary, German separable verbs, shared-plan phrases, short question-word typo) and fixed with general ranking changes. control10 was rerun unchanged as an after-fix measurement: ' + afterFixSentence('control10') + '; that is a regression measurement, not unseen-user evidence. The 28 new probes outside control10 in `scripts/agent-ux-r68-probes.json` (SHA-256 `a7dc5f2000ef7caee1cf5627965fce8ab0e6aa024f8fe465d701ff8cddd85c86`) cover the same classes and measured top-1 1.000 / top-3 1.000 / MRR 1.000; they are not in controlSets and do not gate CI.',
    '',
    '`control11` (' + queryCount('control11') + ' queries) is an eighth **measurement-only set** written with an eighth method: outcome-described everyday work and life requests without tool names, as short contextual commands, "how..." questions, single-action requests and multi-sentence requests, in daily project work (repository, tests, CI, dependencies, notes, tasks) and daily life (weather, time, travel, reminders). It has 60 task queries (10 each in EN, PL, DE, ES, FR and UK; 18 with a realistic typo or missing diacritics/apostrophes), 6 everyday consumer no-tool requests (one per language) and 4 out-of-catalog concept requests (EN, PL, DE, ES). It was frozen with SHA-256 `d1729533f5b713e19bd5bfc5df96eb2cede9777f5d796484c4b06b6e48a15b05` before its first run and run once without tuning. First-run result: top-1 0.743 (52/70), top-3 0.814, MRR 0.777, no-tool 9/10 (5/6 consumer and 4/4 out-of-catalog), 18 misses; all three shared thresholds are missed (margins -0.107 / -0.106 / -0.073), so the status is `POMIAR — poniżej progu` and it never blocks. No ranking change was made after that first run in R77; its file and checksum were not edited. In R80 the 18 misses were grouped into six classes and fixed with general ranking changes; control11 was rerun unchanged as an after-fix measurement (`control11-after-fix`): ' + afterFixSentence('control11') + ', status `POMIAR`, while the first run stays the blind value. New probes outside control11 in `scripts/agent-ux-r80-probes.json` (24 probes, same six classes, six languages, SHA-256 `3645bb7eda306c1883459512ec93b07b190d44ea949483ba8441eb50b77cd658`, not in controlSets) measured top-1 1.000 (24/24), top-3 1.000, MRR 1.000, no-tool 6/6 after general fixes.',
    '`control12` (' + queryCount('control12') + ' queries) is a ninth **measurement-only set** written with a new method after R80: project and life context plus new-feature requests (reporting a bug or missing feature to the agent, asking about feedback, and discovering what the MCP server can do). It has 60 task queries (10 each in EN, PL, DE, ES, FR and UK; 27 with a realistic typo or missing diacritics), 6 everyday consumer no-tool requests (2 weather and 4 other consumer tasks) and 6 out-of-catalog concept requests (one per language). It was frozen with SHA-256 `dafc5fe10bc0e5d1b6741664924c154595a40e0d4539d85db9131f4292627852` before its first run on `main` commit `6f7ac87` (R78/R82/R83 included; catalogue before R225/R226 growth) and run once without tuning. First-run result: top-1 0.583 (42/72), top-3 0.722, MRR 0.641, no-tool 12/12 (6/6 consumer including 2/2 weather and 6/6 out-of-catalog), 30 misses; all three shared thresholds are missed (margins -0.267 / -0.198 / -0.209), so the status is `POMIAR — poniżej progu` and it never blocks. The file and checksum were not edited after that first run. In the R84 after-fix round the 30 misses were grouped into nine classes and fixed with general ranking and vocabulary changes; control12 was rerun unchanged as an after-fix measurement (`control12-after-fix`): ' + afterFixSentence('control12') + ', status `POMIAR`, while the first run stays the blind value. Reports: `control12.*`; the first-run error classes and fix list are in `docs/agent-ux.md`.',
    'How to read the table: `control1`-`control3` are tuning/regression sets and gate CI; `control4`-`control12` are measurement-only and never gate. The first run of a frozen measurement set is the honest blind number for its authoring method. A value marked after-fix (control4, control5, control6, control7, control8, control9, control10, control11, control12) is a regression measurement; control11 has an R80 after-fix run (' + afterFixCompact('control11') + ') while its first run 0.743 / 0.814 / 0.777, 9/10 no-tool stays the blind value, and control12 has an R84 after-fix run (' + afterFixCompact('control12') + ') while its first run 0.583 / 0.722 / 0.641, 12/12 no-tool stays the blind value: their misses were used to design general class fixes, so after-fix values are not evidence for new users. To test real improvement, add a new frozen measurement set and run it once without tuning.',
    '',
    'Margins are `actual - threshold`. A passing set with any margin below 0.03 is marked **na granicy** and reported as a warning (with the set name and number) in the control report and the CI step summary; it does not block merge. The thresholds stay at top-1 >= 0.85, top-3 >= 0.92, MRR >= 0.85 and are not lowered. Control status is computed from these three threshold rows only; no-tool accuracy is shown separately and is not a control threshold. Mixing the roles gives false confidence: tuning on a measurement set turns it into another tuning set, and quoting a tuned set as unseen-user quality hides that its misses were already used to change ranking. A set that passes only on the boundary is a warning to watch, not evidence of headroom.',
    '',
    '## Tools',
    '',
    '`tool_search` accepts a natural-language query and returns at most 8 matches. Each match has only `name`, a one-sentence `description` and one sentence in `whenToUse`; it never returns input schemas. Ranking uses the same capability categories and keywords as `capability_lookup`, so both tools agree on the nearest category. When nothing matches, `count` is 0, `matches` is empty, `missing` says what is missing, and `nearestCategory` names the closest category instead of returning a random tool.',
    '',
    '`tool_describe` accepts 1 to 5 exact tool names and returns `name`, `description`, `whenToUse`, the full `inputSchema` and an `exampleCall` object for `tool_dispatch`. An unknown name returns an error with the closest tool names, not an empty result.',
    '',
    '## Example query and response',
    '',
    `Query: \`${example.query}\``,
    '',
    `\`tool_search\` response: ${example.searchChars} characters, about ${example.searchTokens} tokens.`,
    '',
    '```json',
    example.searchText,
    '```',
    '',
    `\`tool_describe\` response for the first hit: ${example.describeChars} characters, about ${example.describeTokens} tokens.`,
    '',
    '```json',
    example.describeText,
    '```',
    '',
    `## Cost table (${report.queries} hard queries)`,
    '',
    '| Measure | Gateway | Full |',
    '| --- | ---: | ---: |',
    `| Tools in tools/list | ${report.gatewayTools} | ${report.fullTools} |`,
    `| tools/list schema tokens | ${report.gatewaySchemaTokens.toLocaleString('en-US')} | ${report.fullSchemaTokens.toLocaleString('en-US')} |`,
    `| Average tool_search response tokens | ${report.averageSearchTokens} | ${report.averageSearchTokens} |`,
    `| Max tool_search response tokens | ${report.maxSearchTokens} | ${report.maxSearchTokens} |`,
    `| Average tool_describe response tokens | ${report.averageDescribeTokens} | ${report.averageDescribeTokens} |`,
    `| Max tool_describe response tokens | ${report.maxDescribeTokens} | ${report.maxDescribeTokens} |`,
    `| Average tokens per scenario | ${gateway.avgScenarioTokens.toLocaleString('en-US')} | ${full.avgScenarioTokens.toLocaleString('en-US')} |`,
    `| Max tokens per scenario | ${gateway.maxScenarioTokens.toLocaleString('en-US')} | ${full.maxScenarioTokens.toLocaleString('en-US')} |`,
    `| Total tokens for ${report.queries} scenarios | ${gateway.totalScenarioTokens.toLocaleString('en-US')} | ${full.totalScenarioTokens.toLocaleString('en-US')} |`,
    `| Full / gateway cost ratio | ${report.costRatio}x | 1x |`,
    '',
    `## Accuracy (${report.queries} hard queries)`,
    '',
    '| Metric | Gateway | Full | Threshold |',
    '| --- | ---: | ---: | ---: |',
    `| Top-1 | ${gateway.top1.toFixed(3)} | ${full.top1.toFixed(3)} | >= ${hardTop1Min} |`,
    `| Top-3 | ${gateway.top3.toFixed(3)} | ${full.top3.toFixed(3)} | >= ${hardTop3Min} |`,
    `| MRR | ${gateway.mrr.toFixed(3)} | ${full.mrr.toFixed(3)} | >= ${hardMrrMin} |`,
    `| No-tool accuracy | ${gateway.noToolCorrect}/${gateway.noToolTotal} (${gateway.noToolRate.toFixed(3)}) | ${full.noToolCorrect}/${full.noToolTotal} (${full.noToolRate.toFixed(3)}) | >= ${hardNoToolMin} |`,
    `| Correct tool invocation rate | ${gateway.correctToolInvocations}/${gateway.toolQueries} (${gateway.invocationRate.toFixed(3)}) | ${full.correctToolInvocations}/${full.toolQueries} (${full.invocationRate.toFixed(3)}) | - |`,
    '',
    'Thresholds are the existing hard-set thresholds and were not lowered. Both profiles use the same ranked choice, so accuracy is identical; the gateway profile reaches it with about ' +
      `${report.costRatio}x fewer tokens per scenario.`,
    '',
    '## Formula',
    '',
    report.formulas,
    '',
  ]
  if (tasks) {
    lines.push(
      '## End-to-end task cost (R15)',
      '',
      `${tasks.tasks.length} realistic tasks (6-12 steps each) run end to end under the real server with the gateway, coding and full profiles. Every token number comes from the server trace (tools/list schema and tools/call arguments and response content, tokensMeasured: true) with the lazy lightweight r50k_base tokenizer; calls, redundant calls and duration come from the same session trace. Full per-step measured tokens and the R14 difference note are in [proof-agent-ux/tasks.md](proof-agent-ux/tasks.md).`,
      '',
      `Tokenizer: ${tasks.tokenizer}.`,
      '',
      tasks.traceNote,
      '',
      '| Task | Profile | Input tokens | Output tokens | Total tokens | Calls | Redundant | Time | Result |',
      '| --- | --- | ---: | ---: | ---: | ---: | ---: | ---: | --- |',
    )
    for (const task of tasks.tasks) {
      for (const profile of ['gateway', 'coding', 'full']) {
        const row = task.profiles[profile]
        if (!row) continue
        lines.push(
          `| ${task.name} | ${profile} | ${row.inputTokens.toLocaleString('en-US')} | ${row.outputTokens.toLocaleString('en-US')} | ${row.totalTokens.toLocaleString('en-US')} | ${row.modelCalls} | ${row.redundantCalls} | ${row.durationMs} ms | ${row.ok ? 'ok' : `FAIL: ${row.problems.join('; ')}`} |`,
        )
      }
    }
    lines.push(
      '',
      'Recommendation: start with `gateway`; widen to `coding` for file, test and sandbox work, and to `full` only when a task needs tools outside `coding` or repeated discovery costs more than the schema it saves.',
      '',
    )
  }
  return lines.join('\n')
}
