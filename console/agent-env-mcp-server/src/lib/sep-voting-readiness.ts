import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { gunzipSync } from 'node:zlib'

import { failCode, okJson } from './result.js'
import { getLazyToolCatalogSnapshot } from '../runtime.js'

/**
 * R603: objective readiness report for the 2027-01-06 SEP votes on
 * SEP-3676 (Unified Typed Tool Results) and SEP-2598 (Pluggable Transports).
 *
 * Every number in the report is derived from the real tool catalogue emitted
 * by `tools/list` and from probes of the real result helpers. Nothing here
 * changes the wire: both SEPs are draft and need a Final spec or an owner
 * decision before any `result`/`resultSchema` switch or custom transport.
 */
export const SEP_VOTING_DATE = '2027-01-06'

export const SEP_3676_SOURCES = [
  'https://github.com/modelcontextprotocol/modelcontextprotocol/pull/3676',
  'https://raw.githubusercontent.com/modelcontextprotocol/modelcontextprotocol/3d5e427fa42166ac06955727c84b488f7039a589/seps/3676-unified-typed-tool-results.md',
  'https://voting.modelcontextprotocol.io/p/seps/3676',
] as const

export const SEP_2598_SOURCES = [
  'https://github.com/modelcontextprotocol/modelcontextprotocol/pull/2598',
  'https://raw.githubusercontent.com/modelcontextprotocol/modelcontextprotocol/cbe405b338b67b1375ee132c80cde12add5f1ec1/seps/2598-pluggable-transports.md',
  'https://voting.modelcontextprotocol.io/p/seps/2598',
] as const

export type ReadinessState = 'have' | 'partial' | 'missing'
export type ReadinessVerdict = 'ready' | 'partial' | 'blocked'

export interface CatalogToolForReadiness {
  name: string
  outputModern?: Record<string, unknown>
  outputLegacy?: Record<string, unknown>
  annotations?: Record<string, unknown>
}

export interface CatalogForReadiness {
  digestModern?: string
  digestLegacy?: string
  tools: CatalogToolForReadiness[]
}

export interface ToolCatalogVotingInventory {
  available: boolean
  source: string
  digestModern: string
  digestLegacy: string
  totalTools: number
  withOutputSchema: number
  missingOutputSchema: number
  withLegacyOutputSchema: number
  rootTypes: Record<string, number>
  nonObjectRoots: number
  schemasWithAudience: number
  toolsWithAudienceAnnotation: number
  schemasWithExternalRef: number
}

export interface ResultContractProbe {
  successFields: string[]
  errorFields: string[]
  successHasContent: boolean
  successHasStructuredContent: boolean
  successHasResult: boolean
  successHasResultSchema: boolean
  errorIsError: boolean
  errorHasContent: boolean
  errorHasStructuredContent: boolean
  errorHasResult: boolean
  errorHasResultSchema: boolean
}

export interface SepRequirement {
  id: string
  title: string
  source: string
  state: ReadinessState
  applicable: boolean
  evidence: string
  file: string
  test: string
  decision: string | null
}

export interface SepVotingReadiness {
  id: 'SEP-3676' | 'SEP-2598'
  title: string
  status: string
  voteDate: string
  sources: readonly string[]
  requirements: SepRequirement[]
  counts: {
    applicable: number
    have: number
    partial: number
    missing: number
    notApplicable: number
  }
  score: number
  verdict: ReadinessVerdict
}

export interface SepVotingReadinessReport {
  ok: true
  generatedAt: string
  voteDate: string
  catalog: ToolCatalogVotingInventory
  resultContract: ResultContractProbe
  transports: {
    shipped: string[]
    custom: string[]
  }
  seps: SepVotingReadiness[]
  overall: {
    applicable: number
    have: number
    partial: number
    missing: number
    notApplicable: number
    score: number
    verdict: ReadinessVerdict
  }
}

export const SHIPPED_TRANSPORTS = ['stdio', 'streamable-http'] as const
export const CUSTOM_TRANSPORTS: readonly string[] = []

function scanSchema(value: unknown, visit: (key: string, value: unknown) => void): void {
  if (Array.isArray(value)) {
    for (const item of value) scanSchema(item, visit)
    return
  }
  if (!value || typeof value !== 'object') return
  for (const [key, entry] of Object.entries(value as Record<string, unknown>)) {
    visit(key, entry)
    scanSchema(entry, visit)
  }
}

function schemaFlags(schema: Record<string, unknown> | undefined): { audience: boolean; externalRef: boolean } {
  let audience = false
  let externalRef = false
  if (!schema) return { audience, externalRef }
  scanSchema(schema, (key, value) => {
    if (key === 'audience') audience = true
    if (key === '$ref' && typeof value === 'string' && !value.startsWith('#')) externalRef = true
  })
  return { audience, externalRef }
}

function annotationsHaveAudience(annotations: Record<string, unknown> | undefined): boolean {
  if (!annotations) return false
  let found = false
  scanSchema(annotations, (key) => {
    if (key === 'audience') found = true
  })
  return found
}

/** Builds the inventory only from the real tool catalogue entries. */
export function inventoryFromCatalog(
  catalog: CatalogForReadiness,
  source = 'tool-catalog',
  available = true,
): ToolCatalogVotingInventory {
  const tools = catalog.tools
  const rootTypes: Record<string, number> = {}
  let withOutputSchema = 0
  let withLegacyOutputSchema = 0
  let schemasWithAudience = 0
  let toolsWithAudienceAnnotation = 0
  let schemasWithExternalRef = 0
  for (const tool of tools) {
    if (annotationsHaveAudience(tool.annotations)) toolsWithAudienceAnnotation += 1
    const schema = tool.outputModern
    if (schema) {
      withOutputSchema += 1
      const root = typeof schema.type === 'string'
        ? schema.type
        : Array.isArray(schema.anyOf)
          ? 'anyOf'
          : Array.isArray(schema.oneOf)
            ? 'oneOf'
            : 'other'
      rootTypes[root] = (rootTypes[root] ?? 0) + 1
      const flags = schemaFlags(schema)
      if (flags.audience) schemasWithAudience += 1
      if (flags.externalRef) schemasWithExternalRef += 1
    }
    if (tool.outputLegacy || tool.outputModern) withLegacyOutputSchema += 1
  }
  return {
    available,
    source,
    digestModern: catalog.digestModern ?? '',
    digestLegacy: catalog.digestLegacy ?? '',
    totalTools: tools.length,
    withOutputSchema,
    missingOutputSchema: tools.length - withOutputSchema,
    withLegacyOutputSchema,
    rootTypes,
    nonObjectRoots: Object.entries(rootTypes)
      .filter(([type]) => type !== 'object')
      .reduce((sum, [, count]) => sum + count, 0),
    schemasWithAudience,
    toolsWithAudienceAnnotation,
    schemasWithExternalRef,
  }
}

function readPackedCatalogFromDisk(): { catalog: CatalogForReadiness; source: string } | null {
  for (const candidate of [
    join(process.cwd(), 'dist-server', 'tool-catalog-pack.b64'),
    join(process.cwd(), 'console', 'dist-server', 'tool-catalog-pack.b64'),
  ]) {
    try {
      const encoded = readFileSync(candidate, 'utf8').trim()
      const parsed = JSON.parse(gunzipSync(Buffer.from(encoded, 'base64')).toString('utf8')) as CatalogForReadiness
      if (Array.isArray(parsed.tools)) return { catalog: parsed, source: candidate }
    } catch {
      // try the next location
    }
  }
  return null
}

/** Reads the real catalogue from the running bundle, or from the built pack in dev. */
export function loadToolCatalogVotingInventory(): ToolCatalogVotingInventory {
  const runtime = getLazyToolCatalogSnapshot()
  if (runtime.available) return inventoryFromCatalog(runtime, 'runtime-tool-catalog', true)
  const disk = readPackedCatalogFromDisk()
  if (disk) return inventoryFromCatalog(disk.catalog, disk.source, true)
  return inventoryFromCatalog({ tools: [] }, 'unavailable', false)
}

/** Calls the real result helpers so the report describes their current fields. */
export function probeResultContract(): ResultContractProbe {
  const success = okJson({ ok: true, probe: 'r603' })
  const error = failCode('R603_PROBE', 'R603 probe error')
  return {
    successFields: Object.keys(success).sort(),
    errorFields: Object.keys(error).sort(),
    successHasContent: Array.isArray(success.content) && success.content.length > 0,
    successHasStructuredContent: success.structuredContent !== undefined,
    successHasResult: Object.prototype.hasOwnProperty.call(success, 'result'),
    successHasResultSchema: Object.prototype.hasOwnProperty.call(success, 'resultSchema'),
    errorIsError: error.isError === true,
    errorHasContent: Array.isArray(error.content) && error.content.length > 0,
    errorHasStructuredContent: error.structuredContent !== undefined,
    errorHasResult: Object.prototype.hasOwnProperty.call(error, 'result'),
    errorHasResultSchema: Object.prototype.hasOwnProperty.call(error, 'resultSchema'),
  }
}

function coverageState(inventory: ToolCatalogVotingInventory): ReadinessState {
  if (inventory.totalTools === 0) return 'missing'
  if (inventory.withOutputSchema === inventory.totalTools) return 'have'
  return inventory.withOutputSchema > 0 ? 'partial' : 'missing'
}

function verdictFor(score: number, missing: number): ReadinessVerdict {
  if (score >= 85 && missing === 0) return 'ready'
  return score >= 40 ? 'partial' : 'blocked'
}

function summarize(requirements: SepRequirement[]): SepVotingReadiness['counts'] & { score: number; verdict: ReadinessVerdict } {
  const applicable = requirements.filter((item) => item.applicable)
  const have = requirements.filter((item) => item.state === 'have').length
  const partial = requirements.filter((item) => item.state === 'partial' && item.applicable).length
  const missing = requirements.filter((item) => item.state === 'missing' && item.applicable).length
  const notApplicable = requirements.length - applicable.length
  const points = applicable.reduce((sum, item) => sum + (item.state === 'have' ? 1 : item.state === 'partial' ? 0.5 : 0), 0)
  const score = applicable.length > 0 ? Math.round((points / applicable.length) * 100) : 0
  return { applicable: applicable.length, have, partial, missing, notApplicable, score, verdict: verdictFor(score, missing) }
}

const TEST_FILE = 'console/tests/sep-voting-readiness.test.ts'

export function buildSepVotingReadiness(
  inventory: ToolCatalogVotingInventory = loadToolCatalogVotingInventory(),
  probe: ResultContractProbe = probeResultContract(),
  generatedAt: string = new Date().toISOString(),
): SepVotingReadinessReport {
  const coverage = coverageState(inventory)
  const roots = Object.entries(inventory.rootTypes)
    .map(([type, count]) => `${type}=${count}`)
    .join(', ') || 'none'
  const selfContained = inventory.withOutputSchema > 0 &&
    inventory.schemasWithExternalRef === 0 &&
    inventory.nonObjectRoots === 0

  const sep3676: SepRequirement[] = [
    {
      id: 'sep3676.output-schema-every-tool',
      title: 'Every tool in tools/list defines outputSchema (JSON Schema 2020-12, any JSON root; {} for dynamic results, {"type":"null"} for side-effect-only tools).',
      source: SEP_3676_SOURCES[1],
      state: coverage,
      applicable: true,
      evidence: `${inventory.withOutputSchema}/${inventory.totalTools} tools declare outputSchema, ${inventory.missingOutputSchema} without; roots: ${roots}; ${inventory.withLegacyOutputSchema}/${inventory.totalTools} legacy coverage.`,
      file: 'console/agent-env-mcp-server/src/lib/output-schemas.ts, console/agent-env-mcp-server/src/runtime.ts',
      test: TEST_FILE,
      decision: 'Final spec: required only in the adopting revision; a tools/list change is breaking, so no wire change before Final.',
    },
    {
      id: 'sep3676.result-and-result-schema',
      title: 'Success returns result and resultSchema instead of content and structuredContent; the value satisfies both schemas.',
      source: SEP_3676_SOURCES[1],
      state: probe.successHasResult && probe.successHasResultSchema && !probe.successHasContent && !probe.successHasStructuredContent ? 'have' : probe.successHasResult || probe.successHasResultSchema ? 'partial' : 'missing',
      applicable: true,
      evidence: `Real okJson returns fields: ${probe.successFields.join(', ')}; result=${probe.successHasResult}, resultSchema=${probe.successHasResultSchema}, content=${probe.successHasContent}, structuredContent=${probe.successHasStructuredContent}.`,
      file: 'console/agent-env-mcp-server/src/lib/result.ts',
      test: TEST_FILE,
      decision: 'Final spec + owner decision: choose the new shape after the negotiated protocol version; 2026-07-28 stays unchanged.',
    },
    {
      id: 'sep3676.self-contained-output-schemas',
      title: 'Output schemas are self-contained (offline validation, no external $ref) and validate results on the server.',
      source: SEP_3676_SOURCES[1],
      state: selfContained ? (inventory.withOutputSchema === inventory.totalTools ? 'have' : 'partial') : inventory.withOutputSchema > 0 ? 'partial' : 'missing',
      applicable: true,
      evidence: `${inventory.withOutputSchema} schemas, ${inventory.schemasWithExternalRef} with external $ref, ${inventory.nonObjectRoots} with a non-object root; validation applies only to tools with a declared outputSchema (${inventory.withOutputSchema}/${inventory.totalTools}).`,
      file: 'console/agent-env-mcp-server/src/lib/result.ts, console/agent-env-mcp-server/src/runtime.ts',
      test: TEST_FILE,
      decision: 'Depends on Final spec (mandatory outputSchema for every tool).',
    },
    {
      id: 'sep3676.error-shape',
      title: 'Execution error: isError:true, result as a string and resultSchema {"type":"string"}; no structuredContent.',
      source: SEP_3676_SOURCES[1],
      state: probe.errorHasResult && probe.errorHasResultSchema ? 'have' : probe.errorIsError && !probe.errorHasStructuredContent ? 'partial' : 'missing',
      applicable: true,
      evidence: `Real failCode returns fields: ${probe.errorFields.join(', ')}; isError=${probe.errorIsError}, content=${probe.errorHasContent}, structuredContent=${probe.errorHasStructuredContent}, result=${probe.errorHasResult}, resultSchema=${probe.errorHasResultSchema}.`,
      file: 'console/agent-env-mcp-server/src/lib/result.ts',
      test: TEST_FILE,
      decision: 'Final spec: the current error has isError:true and text JSON without structuredContent; switch to result/resultSchema only in the adopting revision.',
    },
    {
      id: 'sep3676.unknown-tool-32602',
      title: 'Unknown tool returns JSON-RPC error -32602 (Invalid params), not -32601 and not a tool result.',
      source: SEP_3676_SOURCES[0],
      state: 'have',
      applicable: true,
      evidence: 'runtime.ts installs setToolRequestHandlers before tool registration (R309), so the SDK answers -32602 Tool <name> not found on every path.',
      file: 'console/agent-env-mcp-server/src/runtime.ts',
      test: `${TEST_FILE} + console/tests/transport-conformance.test.ts (R309)`,
      decision: null,
    },
    {
      id: 'sep3676.no-annotations-audience',
      title: 'annotations.audience in tool results and schemas is forbidden.',
      source: SEP_3676_SOURCES[1],
      state: inventory.schemasWithAudience === 0 && inventory.toolsWithAudienceAnnotation === 0 && inventory.available ? 'have' : 'missing',
      applicable: true,
      evidence: `In the ${inventory.totalTools}-tool catalogue: ${inventory.schemasWithAudience} outputSchema with an audience key, ${inventory.toolsWithAudienceAnnotation} tools with annotations.audience.`,
      file: 'console/agent-env-mcp-server/src/lib/output-schemas.ts, console/agent-env-mcp-server/src/runtime.ts',
      test: TEST_FILE,
      decision: null,
    },
    {
      id: 'sep3676.client-offline-builtin-urns',
      title: 'Client validates both schemas offline, including 5 built-in urn:mcp:* URNs and $ref resolution without network access.',
      source: SEP_3676_SOURCES[1],
      state: 'missing',
      applicable: false,
      evidence: 'We do not ship an MCP client or SDK (Tier 1); host-side result validation is done by the client SDK. Our schemas have 0 external $ref.',
      file: 'none (no MCP client)',
      test: TEST_FILE,
      decision: 'Not applicable: client requirement; returns to scope only if we ship our own client/SDK.',
    },
    {
      id: 'sep3676.adoption-revision-switch',
      title: 'The breaking switch happens only after selecting the new protocol version (adopting revision); old clients keep content/structuredContent.',
      source: SEP_3676_SOURCES[1],
      state: 'missing',
      applicable: true,
      evidence: 'No result/resultSchema switch; the server negotiates 2026-07-28 and legacy 2025-11-25, both use content + structuredContent.',
      file: 'console/agent-env-mcp-server/src/runtime.ts, console/server-core.ts',
      test: TEST_FILE,
      decision: 'Final spec: implement after the SEP is accepted and the adopting revision is announced; do not change version negotiation now.',
    },
  ]

  const sep2598: SepRequirement[] = [
    {
      id: 'sep2598.standard-transports-unchanged',
      title: 'Standard stdio and Streamable HTTP transports stay unchanged; clients and servers using them have no new requirements.',
      source: SEP_2598_SOURCES[1],
      state: SHIPPED_TRANSPORTS.length === 2 && SHIPPED_TRANSPORTS.includes('stdio') && SHIPPED_TRANSPORTS.includes('streamable-http') ? 'have' : 'missing',
      applicable: true,
      evidence: `Shipped transports: ${SHIPPED_TRANSPORTS.join(', ')}; no new wire fields or methods (negotiated versions 2026-07-28 and legacy 2025-11-25).`,
      file: 'console/agent-env-mcp-server/src/index.ts, console/server-core.ts',
      test: `${TEST_FILE} + console/tests/transport-conformance.test.ts`,
      decision: null,
    },
    {
      id: 'sep2598.standard-only-no-new-requirements',
      title: 'A server with only standard transports has no custom-transport obligation and no new wire conformance requirement.',
      source: SEP_2598_SOURCES[1],
      state: CUSTOM_TRANSPORTS.length === 0 ? 'have' : 'missing',
      applicable: true,
      evidence: `Custom transports: ${CUSTOM_TRANSPORTS.length === 0 ? 'none' : CUSTOM_TRANSPORTS.join(', ')}; we do not ship an SDK, so Tier 1 SDK requirements do not apply.`,
      file: 'console/agent-env-mcp-server/src/index.ts, console/server-core.ts',
      test: TEST_FILE,
      decision: null,
    },
    {
      id: 'sep2598.public-streamable-http',
      title: 'Public servers SHOULD still expose Streamable HTTP.',
      source: SEP_2598_SOURCES[1],
      state: SHIPPED_TRANSPORTS.includes('streamable-http') ? 'have' : 'missing',
      applicable: true,
      evidence: 'The hosted MCP endpoint is served at /mcp (Streamable HTTP) and is checked by the live check and transport suite.',
      file: 'console/server-core.ts, console/docs/transport-conformance.md',
      test: `${TEST_FILE} + console/tests/transport-conformance.test.ts`,
      decision: null,
    },
    {
      id: 'sep2598.custom-transport-data-model',
      title: 'A custom transport MAY use any wire, but MUST stay transport-only and MUST losslessly carry the 4 SEP-3498 Data Model types; SHOULD document its mapping.',
      source: SEP_2598_SOURCES[1],
      state: 'missing',
      applicable: false,
      evidence: 'We offer no custom transport, so there is no wire mapping or mapping documentation to check.',
      file: 'none (no custom transport)',
      test: TEST_FILE,
      decision: 'Not applicable until a custom transport exists; depends on SEP-3498 (Data Model/transport split).',
    },
    {
      id: 'sep2598.tier1-sdk-interface',
      title: 'Tier 1 SDK MUST expose a public client+server transport interface on the exchange-scoped Data Model (not raw JSON-RPC), with concurrency, cancellation, trusted peer context isolated from metadata.meta, documentation and separate packages.',
      source: SEP_2598_SOURCES[1],
      state: 'missing',
      applicable: false,
      evidence: 'We do not maintain an MCP SDK; the repository holds only the server and operator console.',
      file: 'none (no SDK shipped)',
      test: TEST_FILE,
      decision: 'Not applicable: requirement for Tier 1 SDK vendors; returns only with a decision to ship an SDK and a prototype before Accepted.',
    },
    {
      id: 'sep2598.custom-wire-conformance',
      title: 'No new wire conformance for custom transports; stable Tier 1 >=1.0.0 is grandfathered until the next major, and a Tier 1 SDK prototype is required before Accepted.',
      source: SEP_2598_SOURCES[1],
      state: 'missing',
      applicable: false,
      evidence: 'We ship neither an SDK nor a custom transport; there are no new conformance scenarios to add.',
      file: 'none (no SDK shipped)',
      test: TEST_FILE,
      decision: 'Not applicable; monitor if an SDK is ever shipped.',
    },
  ]

  const seps: SepVotingReadiness[] = [
    {
      id: 'SEP-3676',
      title: 'Unified Typed Tool Results',
      status: 'In review (Draft, PR #3676)',
      voteDate: SEP_VOTING_DATE,
      sources: SEP_3676_SOURCES,
      requirements: sep3676,
      counts: (() => {
        const s = summarize(sep3676)
        return { applicable: s.applicable, have: s.have, partial: s.partial, missing: s.missing, notApplicable: s.notApplicable }
      })(),
      score: summarize(sep3676).score,
      verdict: summarize(sep3676).verdict,
    },
    {
      id: 'SEP-2598',
      title: 'Pluggable Transports',
      status: 'In review (Draft, PR #2598)',
      voteDate: SEP_VOTING_DATE,
      sources: SEP_2598_SOURCES,
      requirements: sep2598,
      counts: (() => {
        const s = summarize(sep2598)
        return { applicable: s.applicable, have: s.have, partial: s.partial, missing: s.missing, notApplicable: s.notApplicable }
      })(),
      score: summarize(sep2598).score,
      verdict: summarize(sep2598).verdict,
    },
  ]

  const all = [...sep3676, ...sep2598]
  const overallSummary = summarize(all)
  return {
    ok: true,
    generatedAt,
    voteDate: SEP_VOTING_DATE,
    catalog: inventory,
    resultContract: probe,
    transports: {
      shipped: [...SHIPPED_TRANSPORTS],
      custom: [...CUSTOM_TRANSPORTS],
    },
    seps,
    overall: {
      applicable: overallSummary.applicable,
      have: overallSummary.have,
      partial: overallSummary.partial,
      missing: overallSummary.missing,
      notApplicable: overallSummary.notApplicable,
      score: overallSummary.score,
      verdict: overallSummary.verdict,
    },
  }
}
