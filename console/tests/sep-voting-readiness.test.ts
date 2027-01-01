/**
 * R603: SEP-3676 / SEP-2598 vote readiness test.
 *
 * The test generates the real tools/list catalogue, probes the real result
 * helpers and checks that every readiness requirement reports the measured
 * state, backing file and test. It also checks the console route wiring and
 * that the readiness section is mounted in the Quality view.
 *
 * Run from console/:
 *   npx tsx tests/sep-voting-readiness.test.ts
 */
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

import { generateToolCatalog } from '../scripts/generate-tool-catalog.mts'
import {
  buildSepVotingReadiness,
  inventoryFromCatalog,
  probeResultContract,
  SEP_2598_SOURCES,
  SEP_3676_SOURCES,
  SEP_VOTING_DATE,
  SHIPPED_TRANSPORTS,
  type SepVotingReadinessReport,
} from '../agent-env-mcp-server/src/lib/sep-voting-readiness.js'
import { failCode, okJson } from '../agent-env-mcp-server/src/lib/result.js'
import { register as registerReadinessRoutes } from '../src/server/routes/r603-routes.js'

const consoleRoot = join(dirname(fileURLToPath(import.meta.url)), '..')
const repoRoot = join(consoleRoot, '..')

const catalog = await generateToolCatalog()
const inventory = inventoryFromCatalog(catalog, 'generated-tool-catalog')
const probe = probeResultContract()
const report = buildSepVotingReadiness(inventory, probe, '2027-01-01T00:00:00.000Z')
const sep3676 = report.seps.find((sep) => sep.id === 'SEP-3676')!
const sep2598 = report.seps.find((sep) => sep.id === 'SEP-2598')!

function requirement(id: string) {
  const found = [...sep3676.requirements, ...sep2598.requirements].find((item) => item.id === id)
  assert.ok(found, `missing requirement ${id}`)
  return found
}

// 1. Real catalogue inventory: every count comes from tools/list, not a guess.
assert.ok(catalog.tools.length > 0, 'the generated tool catalogue must not be empty')
assert.equal(inventory.available, true)
assert.equal(inventory.totalTools, catalog.tools.length)
assert.equal(inventory.withOutputSchema, catalog.tools.filter((tool) => tool.outputModern).length)
assert.equal(inventory.missingOutputSchema, inventory.totalTools - inventory.withOutputSchema)
assert.equal(inventory.withOutputSchema + inventory.missingOutputSchema, inventory.totalTools)
assert.ok(inventory.withOutputSchema > 0, 'some tools must expose outputSchema')
assert.equal(inventory.schemasWithAudience, 0, 'SEP-3676 forbids annotations.audience in schemas/results')
assert.equal(inventory.toolsWithAudienceAnnotation, 0, 'no tool annotations carry audience')
assert.equal(inventory.schemasWithExternalRef, 0, 'output schemas must be self-contained without external $ref')
assert.equal(inventory.nonObjectRoots, 0, 'every declared output schema is an object root today')
assert.equal(report.catalog.totalTools, catalog.tools.length)

// 2. Real result helper probe: current wire shape is content + structuredContent.
assert.equal(probe.successHasContent, true)
assert.equal(probe.successHasStructuredContent, true)
assert.equal(probe.successHasResult, false)
assert.equal(probe.successHasResultSchema, false)
assert.equal(probe.errorIsError, true)
assert.equal(probe.errorHasContent, true)
assert.equal(probe.errorHasStructuredContent, false)
assert.equal(probe.errorHasResult, false)
assert.equal(probe.errorHasResultSchema, false)
const success = okJson({ ok: true })
assert.ok(Array.isArray(success.content) && success.content.length > 0)
assert.ok(success.structuredContent && typeof success.structuredContent === 'object')
assert.equal('result' in success, false)
const error = failCode('R603_TEST', 'probe error')
assert.equal(error.isError, true)
assert.equal(error.structuredContent, undefined)
assert.equal('result' in error, false)

// 3. SEP-3676 requirements map to measured states, sources and files.
assert.equal(report.voteDate, SEP_VOTING_DATE)
assert.equal(SEP_VOTING_DATE, '2027-01-06')
assert.ok(SEP_3676_SOURCES.some((url) => url.includes('pull/3676')))
assert.ok(SEP_3676_SOURCES.some((url) => url.includes('voting.modelcontextprotocol.io/p/seps/3676')))
assert.ok(SEP_2598_SOURCES.some((url) => url.includes('pull/2598')))
assert.ok(SEP_2598_SOURCES.some((url) => url.includes('voting.modelcontextprotocol.io/p/seps/2598')))

const coverage = requirement('sep3676.output-schema-every-tool')
assert.equal(coverage.state, inventory.withOutputSchema === inventory.totalTools ? 'have' : 'partial')
assert.ok(coverage.evidence.includes(`${inventory.withOutputSchema}/${inventory.totalTools}`))
assert.ok(coverage.evidence.includes(`${inventory.missingOutputSchema} without`))
assert.match(coverage.decision ?? '', /Final/)

const resultSwitch = requirement('sep3676.result-and-result-schema')
assert.equal(resultSwitch.state, 'missing')
assert.ok(resultSwitch.evidence.includes('content'))
assert.ok(resultSwitch.evidence.includes('result=false'))
assert.match(resultSwitch.decision ?? '', /Final/)

const selfContained = requirement('sep3676.self-contained-output-schemas')
assert.equal(selfContained.state, inventory.withOutputSchema === inventory.totalTools ? 'have' : 'partial')
assert.ok(selfContained.evidence.includes(`${inventory.schemasWithExternalRef} with external $ref`))

const errorShape = requirement('sep3676.error-shape')
assert.equal(errorShape.state, 'partial')
assert.ok(errorShape.evidence.includes('isError=true'))
assert.ok(errorShape.evidence.includes('structuredContent=false'))
assert.match(errorShape.decision ?? '', /Final/)

const unknownTool = requirement('sep3676.unknown-tool-32602')
assert.equal(unknownTool.state, 'have')
assert.ok(unknownTool.evidence.includes('-32602'))
assert.ok(unknownTool.test.includes('transport-conformance'))

const audience = requirement('sep3676.no-annotations-audience')
assert.equal(audience.state, inventory.schemasWithAudience === 0 && inventory.toolsWithAudienceAnnotation === 0 ? 'have' : 'missing')
assert.ok(audience.evidence.includes(`${inventory.schemasWithAudience} outputSchema`))

const clientUrns = requirement('sep3676.client-offline-builtin-urns')
assert.equal(clientUrns.state, 'missing')
assert.equal(clientUrns.applicable, false)
assert.match(clientUrns.decision ?? '', /Not applicable/)

const adoptionSwitch = requirement('sep3676.adoption-revision-switch')
assert.equal(adoptionSwitch.state, 'missing')
assert.equal(adoptionSwitch.applicable, true)
assert.match(adoptionSwitch.decision ?? '', /Final/)

// 4. SEP-2598 requirements: standard transports only, custom/SDK points marked not applicable.
assert.deepEqual([...SHIPPED_TRANSPORTS], ['stdio', 'streamable-http'])
assert.equal(report.transports.custom.length, 0)
const indexSource = readFileSync(join(consoleRoot, 'agent-env-mcp-server', 'src', 'index.ts'), 'utf8')
const serverCoreSource = readFileSync(join(consoleRoot, 'server-core.ts'), 'utf8')
assert.match(indexSource, /StdioServerTransport/, 'the shipped stdio entry uses the standard stdio transport')
assert.match(serverCoreSource, /\/mcp/, 'the console server exposes the Streamable HTTP /mcp endpoint')

const standard = requirement('sep2598.standard-transports-unchanged')
assert.equal(standard.state, 'have')
assert.ok(standard.evidence.includes('stdio'))
assert.ok(standard.evidence.includes('streamable-http'))

const standardOnly = requirement('sep2598.standard-only-no-new-requirements')
assert.equal(standardOnly.state, 'have')
assert.ok(standardOnly.evidence.includes('none'))

const publicHttp = requirement('sep2598.public-streamable-http')
assert.equal(publicHttp.state, 'have')
assert.ok(publicHttp.evidence.includes('/mcp'))

const customModel = requirement('sep2598.custom-transport-data-model')
assert.equal(customModel.state, 'missing')
assert.equal(customModel.applicable, false)
assert.match(customModel.decision ?? '', /Not applicable/)
assert.match(customModel.decision ?? '', /SEP-3498/)

const sdkInterface = requirement('sep2598.tier1-sdk-interface')
assert.equal(sdkInterface.applicable, false)
assert.match(sdkInterface.decision ?? '', /Not applicable/)
assert.match(sdkInterface.evidence, /MCP SDK/)

const customConformance = requirement('sep2598.custom-wire-conformance')
assert.equal(customConformance.applicable, false)

// 5. Scores are arithmetic over the measured states, not stored guesses.
function expectedScore(requirements: Array<{ state: string; applicable: boolean }>): number {
  const applicable = requirements.filter((item) => item.applicable)
  const points = applicable.reduce((sum, item) => sum + (item.state === 'have' ? 1 : item.state === 'partial' ? 0.5 : 0), 0)
  return applicable.length > 0 ? Math.round((points / applicable.length) * 100) : 0
}
assert.equal(sep3676.score, expectedScore(sep3676.requirements))
assert.equal(sep2598.score, expectedScore(sep2598.requirements))
assert.equal(report.overall.score, expectedScore([...sep3676.requirements, ...sep2598.requirements]))
assert.equal(sep3676.counts.applicable, sep3676.requirements.filter((item) => item.applicable).length)
assert.equal(sep2598.counts.applicable, sep2598.requirements.filter((item) => item.applicable).length)
assert.equal(sep2598.counts.missing, 0, 'no applicable SEP-2598 requirement is missing')
assert.equal(sep2598.verdict, 'ready')
assert.equal(report.overall.verdict, 'partial')
assert.equal(report.generatedAt, '2027-01-01T00:00:00.000Z')

// 6. Endpoint wiring: GET /api/sep/readiness uses scope traces:read and returns the report.
const routes = new Map<string, { scope: unknown; handler: (req: unknown, res: unknown) => Promise<void> }>()
const fakeApp = {
  get(path: string, scope: unknown, handler: (req: unknown, res: unknown) => Promise<void>) {
    routes.set(path, { scope, handler })
  },
}
let sentStatus = 0
let sentBody: SepVotingReadinessReport | { ok: false; error: string } | null = null
registerReadinessRoutes(fakeApp as never, {
  describeError: (e: unknown) => (e instanceof Error ? e.message : String(e)),
  requireScope: (scope: string) => ({ scope }),
  sendRedactedJson: (_res: unknown, status: number, body: never) => {
    sentStatus = status
    sentBody = body
  },
  buildReport: () => report,
})
const route = routes.get('/api/sep/readiness')
assert.ok(route, 'the readiness endpoint must be registered')
assert.deepEqual(route!.scope, { scope: 'traces:read' })
await route!.handler({}, {})
assert.equal(sentStatus, 200)
const okBody = sentBody as unknown as SepVotingReadinessReport
assert.equal(okBody.ok, true)
assert.equal(okBody.catalog.totalTools, catalog.tools.length)

const failingRoutes = new Map<string, { handler: (req: unknown, res: unknown) => Promise<void> }>()
registerReadinessRoutes(
  {
    get(_path: string, _scope: unknown, handler: (req: unknown, res: unknown) => Promise<void>) {
      failingRoutes.set('route', { handler })
    },
  } as never,
  {
    describeError: () => 'boom',
    requireScope: () => ({}),
    sendRedactedJson: (_res: unknown, status: number, body: never) => {
      sentStatus = status
      sentBody = body
    },
    buildReport: () => {
      throw new Error('boom')
    },
  },
)
await failingRoutes.get('route')!.handler({}, {})
assert.equal(sentStatus, 500)
assert.deepEqual(sentBody, { ok: false, error: 'boom' })

// 7. Console section: the panel reads the endpoint and is mounted in QualityView.
const panelSource = readFileSync(join(consoleRoot, 'src', 'components', 'SepVotingReadinessPanel.tsx'), 'utf8')
const qualitySource = readFileSync(join(consoleRoot, 'src', 'views', 'QualityView.tsx'), 'utf8')
assert.match(panelSource, /data-sep-voting-readiness/)
assert.match(panelSource, /\/api\/sep\/readiness/)
assert.match(panelSource, /r603\.overall/)
assert.match(qualitySource, /<SepVotingReadinessPanel \/>/)

// 8. Proof watchlist row exists in both spec docs (keeps sources and status visible in the repo).
const watchlist = readFileSync(join(consoleRoot, 'docs', 'spec-2027-03-30.md'), 'utf8')
assert.match(watchlist, /SEP-3676/)
assert.match(watchlist, /SEP-2598/)
assert.ok(repoRoot.length > 0)

console.log(
  `PASS sep voting readiness: tools=${inventory.totalTools} withOutputSchema=${inventory.withOutputSchema} ` +
    `missing=${inventory.missingOutputSchema} SEP-3676=${sep3676.score}% (${sep3676.verdict}) ` +
    `SEP-2598=${sep2598.score}% (${sep2598.verdict}) overall=${report.overall.score}% (${report.overall.verdict})`,
)
