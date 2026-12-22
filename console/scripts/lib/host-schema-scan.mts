/**
 * R436 / T163: read-only host-schema scan.
 *
 * Measures the real input schemas from the existing surface corpus. It changes
 * no tool, schema, description, snapshot or prefix hash. The report is pinned
 * by console/tests/tool-surface.test.ts; refresh it on purpose with:
 *   cd console && npx tsx scripts/host-schema-scan.mts --write
 */
import { createHash } from 'node:crypto'

export const HOST_SCHEMA_SCAN_DATE = '2026-12-22'

export interface HostSchemaToolInput {
  name: string
  description?: string
  inputSchema?: unknown
}

export interface PatternMetrics {
  count: number
  maxLength: number
  maxComplexity: number
  alternations: number
  groups: number
  quantifiers: number
  characterClasses: number
  lookarounds: number
  backreferences: number
}

export interface HostSchemaRow {
  name: string
  bytes: number
  depth: number
  propertyNames: number
  anyOf: number
  oneOf: number
  allOf: number
  refs: number
  patterns: PatternMetrics
  openObjects: number
  additionalPropertiesFalse: number
  additionalPropertiesSchema: number
  additionalPropertiesOther: number
  schemaDescriptions: number
  bounds: number
  schemaDialects: string[]
  nestedObjectProperties: number
  anyOfIntegerNull: number
  anyOfStringObject: number
}

export interface HostSchemaSummary {
  tools: number
  totalBytes: number
  schemaDeclaredTools: number
  schemaDialect2020_12Tools: number
  schemaDialectOtherTools: number
  propertyNamesTools: number
  propertyNamesOccurrences: number
  anyOfTools: number
  anyOfOccurrences: number
  oneOfTools: number
  oneOfOccurrences: number
  allOfTools: number
  allOfOccurrences: number
  refTools: number
  refOccurrences: number
  openObjectTools: number
  openObjectNodes: number
  additionalPropertiesFalse: number
  additionalPropertiesSchema: number
  additionalPropertiesOther: number
  schemaDescriptions: number
  constraintTools: number
  patternTools: number
  patternOccurrences: number
  patternMaxLength: number
  patternMaxComplexity: number
  nestedObjectPropertyTools: number
  nestedObjectPropertyCount: number
  anyOfIntegerNullTools: number
  anyOfStringObjectTools: number
  maxDepth: number
  maxDepthTools: string[]
  maxBytes: number
  maxBytesTool: string
  metricsDigest: string
}

export interface HostSchemaScan {
  date: string
  rows: HostSchemaRow[]
  summary: HostSchemaSummary
  topBySize: HostSchemaRow[]
  topByDepth: HostSchemaRow[]
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return Boolean(value) && typeof value === 'object' && !Array.isArray(value)
}

function emptyPatternMetrics(): PatternMetrics {
  return {
    count: 0,
    maxLength: 0,
    maxComplexity: 0,
    alternations: 0,
    groups: 0,
    quantifiers: 0,
    characterClasses: 0,
    lookarounds: 0,
    backreferences: 0,
  }
}

function patternComplexity(pattern: string): {
  length: number
  complexity: number
  alternations: number
  groups: number
  quantifiers: number
  characterClasses: number
  lookarounds: number
  backreferences: number
} {
  const alternations = (pattern.match(/\|/g) ?? []).length
  const groups = (pattern.match(/\(/g) ?? []).length
  const quantifiers = (pattern.match(/[*+?]|\{\d+(?:,\d*)?\}/g) ?? []).length
  const characterClasses = (pattern.match(/\[/g) ?? []).length
  const lookarounds = (pattern.match(/\(\?[=!<]/g) ?? []).length
  const backreferences = (pattern.match(/\\[1-9]/g) ?? []).length
  const complexity =
    pattern.length +
    4 * (alternations + groups + quantifiers + characterClasses) +
    20 * (lookarounds + backreferences)
  return {
    length: pattern.length,
    complexity,
    alternations,
    groups,
    quantifiers,
    characterClasses,
    lookarounds,
    backreferences,
  }
}

/** JSON nesting depth below the root schema (root = 0; every nested object or array adds 1). */
export function schemaDepth(inputSchema: Record<string, unknown> | null | undefined): number {
  if (!isRecord(inputSchema)) return 0
  const containerDepth = (value: unknown): number => {
    if (Array.isArray(value)) return 1 + (value.length > 0 ? Math.max(...value.map(containerDepth)) : 0)
    if (isRecord(value)) {
      const values = Object.values(value)
      return 1 + (values.length > 0 ? Math.max(...values.map(containerDepth)) : 0)
    }
    return 0
  }
  return Math.max(0, containerDepth(inputSchema) - 1)
}

function isObjectNode(node: Record<string, unknown>): boolean {
  if (node.type === 'object') return true
  if (Array.isArray(node.type) && node.type.includes('object')) return true
  return isRecord(node.properties) || isRecord(node.patternProperties) || 'additionalProperties' in node
}

function isArrayOfObjects(node: Record<string, unknown>): boolean {
  const items = Array.isArray(node.items) ? node.items[0] : node.items
  return isRecord(items) && isObjectNode(items)
}

function anyOfShapeCounts(
  branches: unknown[],
  row: HostSchemaRow,
): void {
  const branchTypes = branches.map((branch) => {
    if (!isRecord(branch)) return null
    return { type: branch.type, enum: Array.isArray(branch.enum), items: isRecord(branch.items) }
  })
  if (
    branchTypes.length === 2 &&
    branchTypes[0]?.type === 'integer' &&
    branchTypes[1]?.type === 'null' &&
    !branchTypes[0]?.enum
  ) {
    row.anyOfIntegerNull += 1
  }
  if (
    branchTypes.length === 2 &&
    branchTypes.some((branch) => branch?.type === 'string' && !branch.enum) &&
    branchTypes.some((branch) => branch?.type === 'object')
  ) {
    row.anyOfStringObject += 1
  }
}

export function scanHostSchemas(tools: HostSchemaToolInput[]): HostSchemaScan {
  const rows: HostSchemaRow[] = tools
    .map((tool): HostSchemaRow => {
      const schema = isRecord(tool.inputSchema) ? tool.inputSchema : {}
      const row: HostSchemaRow = {
        name: tool.name,
        bytes: Buffer.byteLength(JSON.stringify(schema), 'utf8'),
        depth: schemaDepth(schema),
        propertyNames: 0,
        anyOf: 0,
        oneOf: 0,
        allOf: 0,
        refs: 0,
        patterns: emptyPatternMetrics(),
        openObjects: 0,
        additionalPropertiesFalse: 0,
        additionalPropertiesSchema: 0,
        additionalPropertiesOther: 0,
        schemaDescriptions: 0,
        bounds: 0,
        schemaDialects: [],
        nestedObjectProperties: 0,
        anyOfIntegerNull: 0,
        anyOfStringObject: 0,
      }
      const dialects = new Set<string>()

      const walk = (node: unknown, insideObjectProperty: boolean): void => {
        if (!isRecord(node)) return
        if ('propertyNames' in node) {
          row.propertyNames += 1
        }
        for (const key of ['anyOf', 'oneOf', 'allOf'] as const) {
          const branches = node[key]
          if (Array.isArray(branches)) {
            if (key === 'anyOf') {
              row.anyOf += 1
              anyOfShapeCounts(branches, row)
            } else if (key === 'oneOf') {
              row.oneOf += 1
            } else {
              row.allOf += 1
            }
            for (const branch of branches) walk(branch, insideObjectProperty)
          }
        }
        if ('$ref' in node) row.refs += 1
        if (typeof node.pattern === 'string') {
          const metric = patternComplexity(node.pattern)
          row.patterns.count += 1
          row.patterns.maxLength = Math.max(row.patterns.maxLength, metric.length)
          row.patterns.maxComplexity = Math.max(row.patterns.maxComplexity, metric.complexity)
          row.patterns.alternations += metric.alternations
          row.patterns.groups += metric.groups
          row.patterns.quantifiers += metric.quantifiers
          row.patterns.characterClasses += metric.characterClasses
          row.patterns.lookarounds += metric.lookarounds
          row.patterns.backreferences += metric.backreferences
        }
        if (typeof node.description === 'string') row.schemaDescriptions += 1
        if (
          ['minLength', 'maxLength', 'minItems', 'maxItems', 'minimum', 'maximum', 'exclusiveMinimum', 'exclusiveMaximum', 'multipleOf'].some(
            (key) => typeof node[key] === 'number',
          )
        ) {
          row.bounds += 1
        }
        if (typeof node.$schema === 'string') dialects.add(node.$schema)

        const objectNode = isObjectNode(node)
        if (objectNode) {
          if (node.additionalProperties === false) {
            row.additionalPropertiesFalse += 1
          } else if (isRecord(node.additionalProperties)) {
            row.additionalPropertiesSchema += 1
          } else {
            row.additionalPropertiesOther += 1
          }
          if (node.additionalProperties !== false) row.openObjects += 1
        }

        if (isRecord(node.properties)) {
          for (const propertySchema of Object.values(node.properties)) {
            if (isRecord(propertySchema)) {
              const childObject = isObjectNode(propertySchema)
              const childArrayOfObjects = isArrayOfObjects(propertySchema)
              if (insideObjectProperty && (childObject || childArrayOfObjects)) {
                row.nestedObjectProperties += 1
              }
              walk(propertySchema, childObject || childArrayOfObjects)
            }
          }
        }
        const childKeys = [
          'items',
          'additionalProperties',
          'propertyNames',
          'not',
          'if',
          'then',
          'else',
          'contains',
          'additionalItems',
          'unevaluatedProperties',
          'unevaluatedItems',
        ] as const
        for (const key of childKeys) {
          const child = node[key]
          if (Array.isArray(child)) {
            for (const entry of child) walk(entry, insideObjectProperty)
          } else if (isRecord(child)) {
            walk(child, insideObjectProperty)
          }
        }
        for (const key of ['prefixItems'] as const) {
          const child = node[key]
          if (Array.isArray(child)) for (const entry of child) walk(entry, insideObjectProperty)
        }
        for (const key of ['$defs', 'definitions', 'patternProperties', 'dependentSchemas'] as const) {
          const table = node[key]
          if (isRecord(table)) {
            for (const child of Object.values(table)) walk(child, insideObjectProperty)
          }
        }
      }

      walk(schema, false)
      row.schemaDialects = [...dialects].sort()
      return row
    })
    .sort((a, b) => (a.name < b.name ? -1 : a.name > b.name ? 1 : 0))

  const topBySize = [...rows]
    .sort((a, b) => b.bytes - a.bytes || b.depth - a.depth || (a.name < b.name ? -1 : a.name > b.name ? 1 : 0))
    .slice(0, 10)
  const topByDepth = [...rows]
    .sort((a, b) => b.depth - a.depth || b.bytes - a.bytes || (a.name < b.name ? -1 : a.name > b.name ? 1 : 0))
    .slice(0, 10)

  const maxDepth = rows.reduce((max, row) => Math.max(max, row.depth), 0)
  const maxBytes = rows.reduce((max, row) => Math.max(max, row.bytes), 0)
  const maxDepthTools = rows.filter((row) => row.depth === maxDepth).map((row) => row.name)
  const maxBytesTool = rows.find((row) => row.bytes === maxBytes)?.name ?? ''
  const summary: HostSchemaSummary = {
    tools: rows.length,
    totalBytes: rows.reduce((sum, row) => sum + row.bytes, 0),
    schemaDeclaredTools: rows.filter((row) => row.schemaDialects.length > 0).length,
    schemaDialect2020_12Tools: rows.filter((row) =>
      row.schemaDialects.includes('https://json-schema.org/draft/2020-12/schema'),
    ).length,
    schemaDialectOtherTools: rows.filter(
      (row) =>
        row.schemaDialects.length > 0 &&
        !row.schemaDialects.includes('https://json-schema.org/draft/2020-12/schema'),
    ).length,
    propertyNamesTools: rows.filter((row) => row.propertyNames > 0).length,
    propertyNamesOccurrences: rows.reduce((sum, row) => sum + row.propertyNames, 0),
    anyOfTools: rows.filter((row) => row.anyOf > 0).length,
    anyOfOccurrences: rows.reduce((sum, row) => sum + row.anyOf, 0),
    oneOfTools: rows.filter((row) => row.oneOf > 0).length,
    oneOfOccurrences: rows.reduce((sum, row) => sum + row.oneOf, 0),
    allOfTools: rows.filter((row) => row.allOf > 0).length,
    allOfOccurrences: rows.reduce((sum, row) => sum + row.allOf, 0),
    refTools: rows.filter((row) => row.refs > 0).length,
    refOccurrences: rows.reduce((sum, row) => sum + row.refs, 0),
    openObjectTools: rows.filter((row) => row.openObjects > 0).length,
    openObjectNodes: rows.reduce((sum, row) => sum + row.openObjects, 0),
    additionalPropertiesFalse: rows.reduce((sum, row) => sum + row.additionalPropertiesFalse, 0),
    additionalPropertiesSchema: rows.reduce((sum, row) => sum + row.additionalPropertiesSchema, 0),
    additionalPropertiesOther: rows.reduce((sum, row) => sum + row.additionalPropertiesOther, 0),
    schemaDescriptions: rows.reduce((sum, row) => sum + row.schemaDescriptions, 0),
    constraintTools: rows.filter((row) => row.bounds > 0).length,
    patternTools: rows.filter((row) => row.patterns.count > 0).length,
    patternOccurrences: rows.reduce((sum, row) => sum + row.patterns.count, 0),
    patternMaxLength: rows.reduce((max, row) => Math.max(max, row.patterns.maxLength), 0),
    patternMaxComplexity: rows.reduce((max, row) => Math.max(max, row.patterns.maxComplexity), 0),
    nestedObjectPropertyTools: rows.filter((row) => row.nestedObjectProperties > 0).length,
    nestedObjectPropertyCount: rows.reduce((sum, row) => sum + row.nestedObjectProperties, 0),
    anyOfIntegerNullTools: rows.filter((row) => row.anyOfIntegerNull > 0).length,
    anyOfStringObjectTools: rows.filter((row) => row.anyOfStringObject > 0).length,
    maxDepth,
    maxDepthTools,
    maxBytes,
    maxBytesTool,
    metricsDigest: createHash('sha256').update(JSON.stringify(rows)).digest('hex'),
  }
  return { date: HOST_SCHEMA_SCAN_DATE, rows, summary, topBySize, topByDepth }
}

function codeList(names: string[]): string {
  return names.map((name) => `\`${name}\``).join(', ')
}

function tableRow(cells: string[]): string {
  return `| ${cells.join(' | ')} |`
}

export function renderHostSchemaReport(scan: HostSchemaScan): string {
  const s = scan.summary
  const propertyNamesTools = scan.rows.filter((row) => row.propertyNames > 0).map((row) => row.name)
  const openObjectTools = scan.rows.filter((row) => row.openObjects > 0).map((row) => row.name)
  const patternTools = scan.rows.filter((row) => row.patterns.count > 0)
  const integerNullTools = scan.rows.filter((row) => row.anyOfIntegerNull > 0).map((row) => row.name)
  const stringObjectTools = scan.rows.filter((row) => row.anyOfStringObject > 0).map((row) => row.name)
  const nestedObjectTools = scan.rows.filter((row) => row.nestedObjectProperties > 0).map((row) => row.name)

  const lines: string[] = [
    '# Host schema compatibility scan (R436 / T163)',
    '',
    `Scan date: ${scan.date}. Source: the real full-profile tool surface from`,
    `\`console/scripts/lib/surface-corpus.mts\` (${s.tools} tools, version 0.1.75).`,
    'Generated by `console/scripts/host-schema-scan.mts`; do not edit by hand.',
    'Refresh with `cd console && npx tsx scripts/host-schema-scan.mts --write`.',
    '',
    'This scan is read-only. It changes no tool description, input schema,',
    'surface snapshot, prefix hash, tool count or version.',
    '',
    '## Summary',
    '',
    tableRow(['Metric', 'Value']),
    tableRow(['---', '---']),
    tableRow(['Tools scanned', String(s.tools)]),
    tableRow(['Total schema bytes', `${s.totalBytes} bytes`]),
    tableRow(['`$schema` declared', `${s.schemaDeclaredTools} tools (draft 2020-12: ${s.schemaDialect2020_12Tools}; other: ${s.schemaDialectOtherTools})`]),
    tableRow(['`propertyNames`', `${s.propertyNamesTools} schemas / ${s.propertyNamesOccurrences} occurrences`]),
    tableRow(['`anyOf`', `${s.anyOfTools} schemas / ${s.anyOfOccurrences} occurrences`]),
    tableRow(['`oneOf`', `${s.oneOfTools} schemas / ${s.oneOfOccurrences} occurrences`]),
    tableRow(['`allOf`', `${s.allOfTools} schemas / ${s.allOfOccurrences} occurrences`]),
    tableRow(['`$ref`', `${s.refTools} schemas / ${s.refOccurrences} occurrences`]),
    tableRow(['Open-ended objects (`additionalProperties` not false)', `${s.openObjectTools} schemas / ${s.openObjectNodes} object nodes`]),
    tableRow(['`additionalProperties: false`', `${s.additionalPropertiesFalse} object nodes`]),
    tableRow(['`additionalProperties: <schema>`', `${s.additionalPropertiesSchema} object nodes`]),
    tableRow(['`additionalProperties: true` or other', `${s.additionalPropertiesOther} object nodes`]),
    tableRow(['Schema `description` keywords', String(s.schemaDescriptions)]),
    tableRow(['Schemas with numeric/length/item bounds', `${s.constraintTools} schemas`]),
    tableRow(['Regex `pattern`', `${s.patternTools} schemas / ${s.patternOccurrences} occurrences; max length ${s.patternMaxLength}; max complexity ${s.patternMaxComplexity}`]),
    tableRow(['Nested object properties (object inside an object property)', `${s.nestedObjectPropertyTools} schemas / ${s.nestedObjectPropertyCount} properties`]),
    tableRow(['`anyOf` integer/null', `${s.anyOfIntegerNullTools} schemas`]),
    tableRow(['`anyOf` string/object', `${s.anyOfStringObjectTools} ${s.anyOfStringObjectTools === 1 ? 'schema' : 'schemas'}`]),
    tableRow(['Maximum schema depth', `${s.maxDepth} (${codeList(s.maxDepthTools)})`]),
    tableRow(['Largest schema', `${s.maxBytes} bytes (\`${s.maxBytesTool}\`)`]),
    tableRow(['Metrics digest (SHA-256)', `\`${s.metricsDigest}\``]),
    '',
    'Depth is the maximum JSON nesting below the root input schema (root = 0;',
    'every nested object or array, including `properties` maps and `anyOf`',
    'arrays, adds 1). This matches the round 39 measurement of 9 in `goal_create`;',
    '`goal_update` also reaches 9 on the current surface.',
    '',
    'Pattern complexity is a fixed heuristic: pattern length + 4 × (alternations +',
    'groups + quantifier symbols + character classes) + 20 × (lookarounds +',
    'backreferences). It is a sort key, not a regex safety proof.',
    '',
    '## Top 10 by schema size',
    '',
    tableRow(['Rank', 'Tool', 'Bytes', 'Depth', '`propertyNames`', '`anyOf`', 'Open objects', 'Max pattern length']),
    tableRow(['---:', '---', '---:', '---:', '---:', '---:', '---:', '---:']),
    ...scan.topBySize.map((row, index) =>
      tableRow([
        String(index + 1),
        `\`${row.name}\``,
        String(row.bytes),
        String(row.depth),
        String(row.propertyNames),
        String(row.anyOf),
        String(row.openObjects),
        String(row.patterns.maxLength),
      ]),
    ),
    '',
    '## Top 10 by schema depth',
    '',
    tableRow(['Rank', 'Tool', 'Depth', 'Bytes', '`propertyNames`', '`anyOf`', 'Open objects', 'Max pattern length']),
    tableRow(['---:', '---', '---:', '---:', '---:', '---:', '---:', '---:']),
    ...scan.topByDepth.map((row, index) =>
      tableRow([
        String(index + 1),
        `\`${row.name}\``,
        String(row.depth),
        String(row.bytes),
        String(row.propertyNames),
        String(row.anyOf),
        String(row.openObjects),
        String(row.patterns.maxLength),
      ]),
    ),
    '',
    '## Host limits and risk (read 2026-12-22)',
    '',
    'These are the dated host/validator claims found for this scan. `unknown`',
    'means no dated source states the limit or behavior; it is not a claim that',
    'the host accepts or rejects it. Hosts not named below are unknown for all',
    'three columns.',
    '',
    tableRow(['Host or validator', '`propertyNames`', 'Depth limit', 'Rejection or loss behavior', 'Source (read 2026-12-22)']),
    tableRow(['---', '---', '---', '---', '---']),
    tableRow([
      'OpenAI strict function calling',
      'Rejected: not in the supported subset; strict mode returns 400 `propertyNames is not permitted`',
      'Up to 10 levels of nesting and 5,000 object properties; 120,000 string characters; 1,000 enum values',
      'HTTP 400 invalid schema; the whole request fails when strict is on',
      '[OpenAI Structured Outputs](https://developers.openai.com/api/docs/guides/structured-outputs) ([read 2026-12-22](https://developers.openai.com/api/docs/guides/structured-outputs)); [strict-mode `propertyNames` report](https://github.com/can1357/oh-my-pi/issues/209) ([read 2026-12-22](https://github.com/can1357/oh-my-pi/issues/209))',
    ]),
    tableRow([
      'Codex CLI',
      'Dropped silently: not modeled in the internal `JsonSchema` struct',
      '5,000 compact normalized bytes and depth 3 compaction pass; compaction runs only above the byte budget; no documented hard rejection depth',
      'No error: schema is sanitized; unsupported keywords are removed; over-budget schemas get lossy compaction (descriptions, definitions, deep objects, compositions)',
      '[Codex `json_schema.rs`](https://github.com/openai/codex/blob/main/codex-rs/tools/src/json_schema.rs), [`compaction.rs`](https://github.com/openai/codex/blob/main/codex-rs/tools/src/json_schema/compaction.rs), [`types.rs`](https://github.com/openai/codex/blob/main/codex-rs/tools/src/json_schema/types.rs) (read 2026-12-22)',
    ]),
    tableRow([
      'Gemini API function declarations',
      'Not in the supported attribute list; unsupported (error or ignore: unknown)',
      'Maximum nested schema depth 32; grammar state/branching limit is unknown (complex schemas return 400)',
      'HTTP 400 `INVALID_ARGUMENT` when grammar complexity is too high; unsupported attributes are documented as not supported',
      '[Gemini API function calling](https://ai.google.dev/gemini-api/docs/function-calling), [Google Cloud function calling](https://docs.cloud.google.com/gemini/platform/models/tools/function-calling) (read 2026-12-22)',
    ]),
    tableRow([
      'Gemini CLI',
      'Passed through in current `mcp-client.ts` (not stripped); CLI docs say `$schema` and `additionalProperties` are stripped; API-side `propertyNames` outcome unknown',
      'No CLI depth limit documented; inherits Gemini API 32; local AJV validator supports draft-07 and 2020-12',
      'Schema compile failure logs a warning and skips local validation; Gemini API returns 400 on excessive grammar complexity',
      '[Gemini CLI MCP docs](https://geminicli.com/docs/tools/mcp-server), [`mcp-client.ts`](https://github.com/google-gemini/gemini-cli/blob/main/packages/core/src/tools/mcp-client.ts), [`schemaValidator.ts`](https://github.com/google-gemini/gemini-cli/blob/main/packages/core/src/utils/schemaValidator.ts) (read 2026-12-22)',
    ]),
    tableRow([
      'Claude Code / Anthropic API',
      'Unknown: no dated rejection found; schema check is the 2020-12 meta-schema plus top-level key regex; nested `anyOf` is accepted unchanged',
      'Unknown (no documented depth limit found)',
      'An invalid tool is excluded when Claude Code loads the server; root-level combinators are flattened on current versions; an API refusal can return 400 and Claude Code retries without the schema on current versions',
      '[Claude Code MCP docs](https://code.claude.com/docs/en/mcp) (read 2026-12-22)',
    ]),
    tableRow([
      'claude.ai custom connectors (reported issue)',
      'Unknown',
      'Reported bug: object-typed properties nested inside another object property (depth ≥ 2) are silently removed',
      'No error: the model sees an incomplete schema and nested arguments are stripped before `tools/call`',
      '[claude-ai-mcp issue #578](https://github.com/anthropics/claude-ai-mcp/issues/578) (open; read 2026-12-22)',
    ]),
    tableRow([
      'Cursor',
      'Unknown for argument validation; tool-list validator accepts standard JSON Schema keywords and checks root `type: object`, object property schemas and string `required` arrays',
      'Unknown (no documented depth limit found)',
      'One non-conforming tool makes the whole server tool list fail; argument validation errors reject the call; `anyOf` integer/null is a reported rejection',
      '[Cursor forum: strict tool-list validation](https://forum.cursor.com/t/issue-zod-validation-inputschema/167876), [integer/null `anyOf` bug](https://forum.cursor.com/t/mcp-parameter-validation-fails-for-integer-in-anyof-integer-null-schemas/140969) (read 2026-12-22)',
    ]),
    tableRow([
      'VS Code GitHub Copilot',
      'AJV supports `propertyNames`; however all 386 schemas declare 2020-12 `$schema` and VS Code\'s default draft-07 AJV reports `no schema with key or ref "https://json-schema.org/draft/2020-12/schema"`',
      'Unknown (no documented depth limit found)',
      'Reported compile warning with the tool silently omitted, or in a newer tested build the catch logs and passes unvalidated input; `anyOf` string/object can fail argument validation with an error and the call never reaches the server',
      '[VS Code issue #318984](https://github.com/microsoft/vscode/issues/318984), [VS Code issue #321662](https://github.com/microsoft/vscode/issues/321662), [AJV JSON Schema](https://ajv.js.org/json-schema.html) (read 2026-12-22)',
    ]),
    tableRow([
      'OpenCode (Anthropic backend)',
      'Unknown',
      'Unknown',
      'HTTP 400 when a schema has root-level `anyOf`/`oneOf`/`allOf` (nested combinators are accepted); no error for our root shape',
      '[OpenCode issue #47543](https://github.com/anomalyco/opencode/issues/47543) (read 2026-12-22)',
    ]),
    tableRow([
      'ChatGPT, Claude Desktop, Copilot CLI, Goose, Hermes Agent, Devin Desktop, Kiro, Zed, Continue, OpenClaw, Google Antigravity, Grok Build, Postman, Microsoft 365 Copilot, MCP Inspector',
      'unknown',
      'unknown',
      'unknown',
      'No dated schema-specific source found in this read (read 2026-12-22)',
    ]),
    '',
    '### What the current surface means for those limits',
    '',
    `- **OpenAI strict / Gemini API \`propertyNames\`:** ${s.propertyNamesTools} schemas (${s.propertyNamesOccurrences} occurrences) are beyond the documented accepted-keyword subset. All are the same ${s.openObjectTools} open-ended-object schemas (${s.openObjectNodes} nodes; \`additionalProperties\` schema, not false).`,
    `- **OpenAI strict depth/size:** max depth ${s.maxDepth} (limit 10) and max size ${s.maxBytes} bytes; no size/depth overflow is known for the documented OpenAI limits. Strict mode also requires all fields required and every object \`additionalProperties: false\`; the ${s.openObjectTools} open-object schemas fail those rules if a host enables strict mode.`,
    `- **Codex CLI:** largest raw schema is ${s.maxBytes} bytes, below the 5,000 compact normalized-byte budget; no compaction pass is expected at this size. Codex still silently drops \`propertyNames\` and constraints it does not model (including the ${s.patternTools} \`pattern\` schemas and length/number bounds), and preserves nested \`anyOf\`. The depth 3 compaction pass runs only when a schema exceeds the byte budget.`,
    `- **Gemini API:** max depth ${s.maxDepth} is below 32; \`anyOf\` is supported; the ${s.propertyNamesTools} \`propertyNames\` schemas are outside the supported attribute list. Grammar complexity limits are unknown; no current schema is known to exceed them.`,
    `- **VS Code GitHub Copilot:** all ${s.schemaDeclaredTools} schemas declare draft-2020-12 \`$schema\`, which hits the reported default-AJV compile problem; ${s.anyOfStringObjectTools} schema (${codeList(stringObjectTools)}) has a string/object \`anyOf\` in the reported VS Code validation shape.`,
    `- **Cursor:** all schemas pass the reported tool-list shape rules; ${s.anyOfIntegerNullTools} schemas (${codeList(integerNullTools)}) have an integer/null \`anyOf\` in the reported Cursor validation bug.`,
    `- **Claude Code:** all schemas have root \`type: object\`, no root-level composition and top-level property names that match the documented regex; nested \`anyOf\` is accepted unchanged. ${s.nestedObjectPropertyTools} schemas have nested object/array-of-object properties in the reported claude.ai connector issue shape (${codeList(nestedObjectTools)}).`,
    '',
    '## Safe rewrite candidates (not applied)',
    '',
    'These are decisions for the owner; this task changes no schema bytes. A',
    'safe rewrite keeps server-side validation unchanged while making the',
    'host-facing schema use plain object/type properties and descriptions.',
    '',
    `- **\`propertyNames\` / open-ended objects (${s.propertyNamesTools} schemas; OpenAI strict and Gemini API):** ${codeList(propertyNamesTools)}. Rewrite each free-form object to plain \`type: object\` with simple explicit properties (or \`additionalProperties: false\` with named fields) and move the key/value constraints into the description and server-side validation. If the map must stay free-form, keep \`type: object\` and validate the keys in the handler. The same list matches the open-ended-object schemas (${openObjectTools.length} schemas).`,
    `- **VS Code 2020-12 \`$schema\` (all ${s.schemaDeclaredTools} schemas):** omit the \`$schema\` declaration or emit a draft-07 equivalent for the VS Code validator, and keep server-side validation authoritative; this changes all ${s.schemaDeclaredTools} input schemas and every \`tools/list\` prefix hash, so it needs an owner-approved surface re-pin.`,
    `- **Cursor integer/null \`anyOf\` (${integerNullTools.length} schemas):** ${codeList(integerNullTools)}. Replace \`anyOf: [{type: integer}, {type: null}]\` with an optional plain \`type: integer\` and validate null/absence in the handler (or use a type array if the host version supports it).`,
    `- **VS Code string/object \`anyOf\` (${stringObjectTools.length} schema):** ${codeList(stringObjectTools)}. Choose one JSON type at the schema level (string or object), keep the union handling in the description and handler, or split the operation into two schemas.`,
    `- **claude.ai nested object properties (${nestedObjectTools.length} schemas):** ${codeList(nestedObjectTools)}. Flatten nested object or array-of-object properties to top-level scalar fields (or simple arrays of scalars) and validate the structure server-side; this is a workaround for the reported open connector issue, not a documented Claude Code limit.`,
    `- **Codex silent constraint loss (no rejection, size below budget):** ${s.propertyNamesTools} \`propertyNames\` schemas plus ${s.patternTools} \`pattern\` schemas (${codeList(patternTools.map((row) => row.name))}); move regex/key constraints into descriptions or rely on server-side validation. No schema exceeds Codex's 5,000-byte compact budget on this surface.`,
    `- **Anthropic strict tool use (if a host enables it):** the docs do not support string length, numeric bounds, complex array bounds or \`additionalProperties\` other than false. ${s.constraintTools} schemas carry min/max/minLength/maxLength/minItems/maxItems bounds and ${s.openObjectTools} schemas have open objects; flatten to basic types/enums and move bounds and open-object validation into the description and server handler. Claude Code does not require this rewrite for its documented default path.`,
    '',
    '## Reproduction',
    '',
    '```sh',
    'cd console',
    'npx tsx scripts/host-schema-scan.mts --write   # refresh this report',
    'npx tsx scripts/host-schema-scan.mts --check   # compare with this report',
    '```',
    '',
    'The offline test in `console/tests/tool-surface.test.ts` also compares this',
    `report with a fresh scan of the live ${s.tools}-tool surface, so a later schema`,
    'change fails the suite until the scan is refreshed on purpose.',
    '',
  ]
  return lines.join('\n')
}
