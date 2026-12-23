/**
 * Read-only live API schema discovery (`web_fetch` `graphql:` and `openapi:`
 * schemes, dispatched via `research-feeds.ts` and `GET /api/web/intel`).
 *
 * Every outbound HTTP call flows through `fetchGuarded` (SSRF pinned, size
 * capped, timeout bounded). Zero external npm dependencies.
 */
import { fetchGuarded, SsrfBlockedError, type SsrfOptions } from './ssrf.js'
import { runWithSsrfLocalTest } from './ssrf-test-hook.js'

export interface ApiSchemaOptions {
  timeoutMs: number
  userAgent: string
  allowLocal?: boolean
  transport?: SsrfOptions['transport']
  resolveHost?: SsrfOptions['resolveHost']
}

export interface GraphqlArgSummary {
  name: string
  type: string
}

export interface GraphqlFieldSummary {
  name: string
  description: string | null
  args: GraphqlArgSummary[]
  type: string
}

export interface GraphqlTypeSummary {
  name: string
  kind: string
  description: string | null
  fields: string[]
}

export interface GraphqlSchemaFailure {
  ok: false
  mode: 'graphql_schema'
  sourceUrl?: string
  error: string
}

export interface GraphqlSchemaSuccess {
  ok: true
  mode: 'graphql_schema'
  sourceUrl: string
  queryType: string | null
  mutationType: string | null
  subscriptionType: string | null
  queries: GraphqlFieldSummary[]
  mutations: GraphqlFieldSummary[]
  subscriptions: GraphqlFieldSummary[]
  customTypes: GraphqlTypeSummary[]
  truncated: boolean
}

export type GraphqlSchemaResult = GraphqlSchemaFailure | GraphqlSchemaSuccess

export interface OpenApiOperationSummary {
  method: string
  path: string
  operationId: string | null
  summary: string | null
  tags: string[]
}

export interface OpenApiSpecFailure {
  ok: false
  mode: 'openapi_spec'
  sourceUrl?: string
  error: string
}

export interface OpenApiSpecSuccess {
  ok: true
  mode: 'openapi_spec'
  sourceUrl: string
  specVersion: string | null
  title: string | null
  version: string | null
  description: string | null
  servers: string[]
  operationCount: number
  truncated: boolean
  operations: OpenApiOperationSummary[]
}

export type OpenApiSpecResult = OpenApiSpecFailure | OpenApiSpecSuccess

interface RawGqlTypeRef {
  name?: string | null
  kind?: string
  ofType?: RawGqlTypeRef | null
}

interface RawGqlField {
  name?: string
  description?: string | null
  args?: Array<{ name?: string; type?: RawGqlTypeRef | null }>
  type?: RawGqlTypeRef | null
}

interface RawGqlType {
  name?: string
  kind?: string
  description?: string | null
  fields?: RawGqlField[] | null
}

const MAX_GRAPHQL_BYTES = 3 * 1024 * 1024
const MAX_OPENAPI_BYTES = 4 * 1024 * 1024
const MAX_ROOT_FIELDS = 100
const MAX_CUSTOM_TYPES = 100
const MAX_OPERATIONS = 150
const HTTP_METHODS = new Set(['get', 'post', 'put', 'patch', 'delete', 'head', 'options'])

const INTROSPECTION_QUERY = `query McpAioIntrospection {
  __schema {
    queryType { name }
    mutationType { name }
    subscriptionType { name }
    types {
      name
      kind
      description
      fields(includeDeprecated: false) {
        name
        description
        args {
          name
          type { name kind ofType { name kind ofType { name kind ofType { name kind } } } }
        }
        type { name kind ofType { name kind ofType { name kind ofType { name kind } } } }
      }
    }
  }
}`

function validateHttpUrl(raw: string): string | null {
  try {
    const u = new URL(raw.trim())
    if (u.protocol !== 'http:' && u.protocol !== 'https:') return null
    return u.toString()
  } catch {
    return null
  }
}

function formatError(err: unknown): string {
  if (err instanceof SsrfBlockedError) return `SSRF blocked: ${err.message}`
  return err instanceof Error ? err.message : String(err)
}

function formatGqlType(ref: RawGqlTypeRef | null | undefined, depth = 0): string {
  if (!ref || depth > 6) return 'Unknown'
  if (ref.kind === 'NON_NULL') return `${formatGqlType(ref.ofType, depth + 1)}!`
  if (ref.kind === 'LIST') return `[${formatGqlType(ref.ofType, depth + 1)}]`
  return ref.name ?? ref.kind ?? 'Unknown'
}

function summarizeRootFields(
  typeMap: Map<string, RawGqlType>,
  typeName: string | null,
): { fields: GraphqlFieldSummary[]; truncated: boolean } {
  if (!typeName) return { fields: [], truncated: false }
  const typeDef = typeMap.get(typeName)
  const rawFields = Array.isArray(typeDef?.fields) ? typeDef.fields : []
  const truncated = rawFields.length > MAX_ROOT_FIELDS
  const fields = rawFields.slice(0, MAX_ROOT_FIELDS).map((f) => ({
    name: f.name ?? '',
    description: f.description ? f.description.trim().slice(0, 200) : null,
    args: (f.args ?? []).slice(0, 20).map((a) => ({
      name: a.name ?? '',
      type: formatGqlType(a.type),
    })),
    type: formatGqlType(f.type),
  }))
  return { fields, truncated }
}

async function guardedRequest(
  url: string,
  init: { method: 'GET' | 'POST'; headers: Record<string, string>; body?: string; maxBytes: number },
  options: ApiSchemaOptions,
) {
  const run = () =>
    fetchGuarded(
      url,
      {
        method: init.method,
        headers: init.headers,
        body: init.body,
        timeoutMs: options.timeoutMs,
        maxBytes: init.maxBytes,
      },
      {
        ...(options.transport ? { transport: options.transport } : {}),
        ...(options.resolveHost ? { resolveHost: options.resolveHost } : {}),
      },
    )
  return options.allowLocal ? await runWithSsrfLocalTest(run) : await run()
}

export async function inspectGraphqlSchema(
  rawUrl: string,
  options: ApiSchemaOptions,
): Promise<GraphqlSchemaResult> {
  const url = validateHttpUrl(rawUrl)
  if (!url) {
    return { ok: false, mode: 'graphql_schema', error: 'Provide a valid http:// or https:// GraphQL endpoint URL.' }
  }
  try {
    const res = await guardedRequest(
      url,
      {
        method: 'POST',
        headers: {
          'user-agent': options.userAgent,
          'content-type': 'application/json',
          accept: 'application/json',
        },
        body: JSON.stringify({ query: INTROSPECTION_QUERY }),
        maxBytes: MAX_GRAPHQL_BYTES,
      },
      options,
    )
    if (res.response.status < 200 || res.response.status >= 300) {
      return {
        ok: false,
        mode: 'graphql_schema',
        sourceUrl: res.finalUrl,
        error: `GraphQL endpoint returned HTTP ${res.response.status}.`,
      }
    }
    const parsed = JSON.parse(res.body.toString('utf8')) as {
      data?: {
        __schema?: {
          queryType?: { name?: string | null } | null
          mutationType?: { name?: string | null } | null
          subscriptionType?: { name?: string | null } | null
          types?: RawGqlType[]
        }
      }
      errors?: Array<{ message?: string }>
    }
    const schema = parsed.data?.__schema
    if (!schema) {
      const msg = parsed.errors?.map((e) => e.message).filter(Boolean).join('; ') || 'Introspection disabled or empty schema.'
      return { ok: false, mode: 'graphql_schema', sourceUrl: res.finalUrl, error: msg.slice(0, 400) }
    }
    const types = Array.isArray(schema.types) ? schema.types : []
    const typeMap = new Map<string, RawGqlType>()
    for (const t of types) {
      if (t.name) typeMap.set(t.name, t)
    }
    const queryType = schema.queryType?.name ?? null
    const mutationType = schema.mutationType?.name ?? null
    const subscriptionType = schema.subscriptionType?.name ?? null
    const rootNames = new Set([queryType, mutationType, subscriptionType].filter((n): n is string => Boolean(n)))

    const q = summarizeRootFields(typeMap, queryType)
    const m = summarizeRootFields(typeMap, mutationType)
    const s = summarizeRootFields(typeMap, subscriptionType)

    const allCustom = types.filter(
      (t) => t.name && !t.name.startsWith('__') && !rootNames.has(t.name) && t.kind !== 'SCALAR',
    )
    const customTypes: GraphqlTypeSummary[] = allCustom.slice(0, MAX_CUSTOM_TYPES).map((t) => ({
      name: t.name!,
      kind: t.kind ?? 'OBJECT',
      description: t.description ? t.description.trim().slice(0, 160) : null,
      fields: (t.fields ?? []).map((f) => f.name ?? '').filter(Boolean).slice(0, 25),
    }))

    return {
      ok: true,
      mode: 'graphql_schema',
      sourceUrl: res.finalUrl,
      queryType,
      mutationType,
      subscriptionType,
      queries: q.fields,
      mutations: m.fields,
      subscriptions: s.fields,
      customTypes,
      truncated: q.truncated || m.truncated || s.truncated || allCustom.length > MAX_CUSTOM_TYPES,
    }
  } catch (err) {
    return { ok: false, mode: 'graphql_schema', sourceUrl: url, error: formatError(err) }
  }
}

function unquoteYaml(raw: string): string {
  const s = raw.trim()
  if ((s.startsWith('"') && s.endsWith('"')) || (s.startsWith("'") && s.endsWith("'"))) {
    return s.slice(1, -1)
  }
  return s
}

function parseOpenApiFromJson(
  parsed: Record<string, unknown>,
  sourceUrl: string,
): OpenApiSpecSuccess {
  const info = (parsed.info && typeof parsed.info === 'object' ? parsed.info : {}) as Record<string, unknown>
  const specVersion =
    typeof parsed.openapi === 'string'
      ? parsed.openapi
      : typeof parsed.swagger === 'string'
        ? parsed.swagger
        : null
  const servers: string[] = []
  if (Array.isArray(parsed.servers)) {
    for (const srv of parsed.servers) {
      if (srv && typeof srv === 'object' && typeof (srv as Record<string, unknown>).url === 'string') {
        servers.push(String((srv as Record<string, unknown>).url))
      }
      if (servers.length >= 10) break
    }
  } else if (typeof parsed.host === 'string') {
    const scheme = Array.isArray(parsed.schemes) && typeof parsed.schemes[0] === 'string' ? parsed.schemes[0] : 'https'
    const basePath = typeof parsed.basePath === 'string' ? parsed.basePath : ''
    servers.push(`${scheme}://${parsed.host}${basePath}`)
  }

  const operations: OpenApiOperationSummary[] = []
  let totalOps = 0
  const paths = parsed.paths && typeof parsed.paths === 'object' ? (parsed.paths as Record<string, unknown>) : {}
  for (const [pathKey, pathItem] of Object.entries(paths)) {
    if (!pathItem || typeof pathItem !== 'object') continue
    for (const [method, rawOp] of Object.entries(pathItem as Record<string, unknown>)) {
      if (!HTTP_METHODS.has(method.toLowerCase())) continue
      totalOps += 1
      if (operations.length >= MAX_OPERATIONS) continue
      const op = (rawOp && typeof rawOp === 'object' ? rawOp : {}) as Record<string, unknown>
      operations.push({
        method: method.toUpperCase(),
        path: pathKey,
        operationId: typeof op.operationId === 'string' ? op.operationId : null,
        summary: typeof op.summary === 'string' ? op.summary.slice(0, 200) : null,
        tags: Array.isArray(op.tags) ? op.tags.filter((t): t is string => typeof t === 'string').slice(0, 8) : [],
      })
    }
  }

  return {
    ok: true,
    mode: 'openapi_spec',
    sourceUrl,
    specVersion,
    title: typeof info.title === 'string' ? info.title : null,
    version: typeof info.version === 'string' ? info.version : null,
    description: typeof info.description === 'string' ? info.description.slice(0, 400) : null,
    servers,
    operationCount: totalOps,
    truncated: totalOps > MAX_OPERATIONS,
    operations,
  }
}

function parseOpenApiFromYaml(text: string, sourceUrl: string): OpenApiSpecSuccess | null {
  const lines = text.split(/\r?\n/)
  let specVersion: string | null = null
  let title: string | null = null
  let version: string | null = null
  const servers: string[] = []
  const operations: OpenApiOperationSummary[] = []
  let totalOps = 0

  let topSection: 'info' | 'servers' | 'paths' | null = null
  let currentPath: string | null = null
  let currentPathIndent = -1
  let currentMethodIndent = -1
  let currentOp: OpenApiOperationSummary | null = null

  const flushOp = () => {
    if (currentOp) {
      totalOps += 1
      if (operations.length < MAX_OPERATIONS) operations.push(currentOp)
      currentOp = null
    }
  }

  for (const rawLine of lines) {
    const trimmed = rawLine.trim()
    if (!trimmed || trimmed.startsWith('#')) continue
    const indent = rawLine.length - rawLine.trimStart().length

    if (indent === 0) {
      flushOp()
      const openapiM = /^(openapi|swagger):\s*(.+)$/.exec(trimmed)
      if (openapiM) {
        specVersion = unquoteYaml(openapiM[2]!)
        topSection = null
        continue
      }
      if (/^info:\s*$/.test(trimmed)) { topSection = 'info'; continue }
      if (/^servers:\s*$/.test(trimmed)) { topSection = 'servers'; continue }
      if (/^paths:\s*$/.test(trimmed)) { topSection = 'paths'; continue }
      topSection = null
      continue
    }

    if (topSection === 'info') {
      const tm = /^title:\s*(.+)$/.exec(trimmed)
      if (tm && !title) title = unquoteYaml(tm[1]!)
      const vm = /^version:\s*(.+)$/.exec(trimmed)
      if (vm && !version) version = unquoteYaml(vm[1]!)
      continue
    }

    if (topSection === 'servers') {
      const um = /^-?\s*url:\s*(.+)$/.exec(trimmed)
      if (um && servers.length < 10) servers.push(unquoteYaml(um[1]!))
      continue
    }

    if (topSection === 'paths') {
      if (currentPathIndent === -1 || indent <= currentPathIndent) {
        const pm = /^['"]?(\/[^'":]*)['"]?:\s*$/.exec(trimmed)
        if (pm) {
          flushOp()
          currentPath = pm[1]!
          currentPathIndent = indent
          currentMethodIndent = -1
        }
        continue
      }
      if (currentPath && (currentMethodIndent === -1 || indent <= currentMethodIndent)) {
        const mm = /^([a-zA-Z]+):\s*$/.exec(trimmed)
        if (mm && HTTP_METHODS.has(mm[1]!.toLowerCase())) {
          flushOp()
          currentMethodIndent = indent
          currentOp = {
            method: mm[1]!.toUpperCase(),
            path: currentPath,
            operationId: null,
            summary: null,
            tags: [],
          }
        }
        continue
      }
      if (currentOp) {
        const oid = /^operationId:\s*(.+)$/.exec(trimmed)
        if (oid) currentOp.operationId = unquoteYaml(oid[1]!)
        const sum = /^summary:\s*(.+)$/.exec(trimmed)
        if (sum) currentOp.summary = unquoteYaml(sum[1]!).slice(0, 200)
      }
    }
  }
  flushOp()

  if (!specVersion && operations.length === 0) return null
  return {
    ok: true,
    mode: 'openapi_spec',
    sourceUrl,
    specVersion,
    title,
    version,
    description: null,
    servers,
    operationCount: totalOps,
    truncated: totalOps > MAX_OPERATIONS,
    operations,
  }
}

export async function inspectOpenApiSpec(
  rawUrl: string,
  options: ApiSchemaOptions,
): Promise<OpenApiSpecResult> {
  const url = validateHttpUrl(rawUrl)
  if (!url) {
    return { ok: false, mode: 'openapi_spec', error: 'Provide a valid http:// or https:// OpenAPI spec URL.' }
  }
  try {
    const res = await guardedRequest(
      url,
      {
        method: 'GET',
        headers: {
          'user-agent': options.userAgent,
          accept: 'application/json, application/yaml, text/yaml, */*;q=0.5',
        },
        maxBytes: MAX_OPENAPI_BYTES,
      },
      options,
    )
    if (res.response.status < 200 || res.response.status >= 300) {
      return {
        ok: false,
        mode: 'openapi_spec',
        sourceUrl: res.finalUrl,
        error: `OpenAPI spec returned HTTP ${res.response.status}.`,
      }
    }
    const text = res.body.toString('utf8')
    try {
      const parsed = JSON.parse(text) as unknown
      if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
        return parseOpenApiFromJson(parsed as Record<string, unknown>, res.finalUrl)
      }
    } catch {
      // Fall through to lightweight YAML parser.
    }
    const fromYaml = parseOpenApiFromYaml(text, res.finalUrl)
    if (fromYaml) return fromYaml
    return {
      ok: false,
      mode: 'openapi_spec',
      sourceUrl: res.finalUrl,
      error: 'Response could not be parsed as an OpenAPI/Swagger JSON or YAML document.',
    }
  } catch (err) {
    return { ok: false, mode: 'openapi_spec', sourceUrl: url, error: formatError(err) }
  }
}
