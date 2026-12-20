/**
 * R13: shared compact formatting and example generation for tool_search and
 * tool_describe. Both tools return a fixed, small shape so an agent on the
 * gateway profile can discover and call any tool without the full catalogue.
 */

export interface DiscoveryToolEntry {
  name: string
  title?: string
  description?: string
  inputSchema?: Record<string, unknown>
  /** Optional real condition; omitted from hits when it only repeats the description. */
  whenToUse?: string
}

export interface DescribedTool {
  name: string
  description: string
  whenToUse?: string
  inputSchema: Record<string, unknown>
  exampleCall: {
    tool: string
    args: Record<string, unknown>
  }
}

export function oneSentence(value: string, maxChars = 160): string {
  const clean = (value || '').replace(/\s+/g, ' ').trim()
  if (!clean) return ''
  const first = clean.split(/(?<=[.!?])\s+/)[0]?.trim() ?? clean
  if (first.length <= maxChars) return /[.!?]$/.test(first) ? first : `${first}.`
  return `${first.slice(0, maxChars - 3).trim()}...`
}

function addsCondition(description: string, whenToUse: string): boolean {
  const body = whenToUse
    .replace(/^Use when:\s*/i, '')
    .replace(/[.!?]+$/, '')
    .replace(/\.\.\.$/, '')
    .trim()
    .toLowerCase()
  const plain = description.replace(/[.!?]+$/, '').replace(/\.\.\.$/, '').trim().toLowerCase()
  if (!body) return false
  return !(body === plain || body.startsWith(plain) || plain.startsWith(body))
}

// R338: return a whenToUse only when it adds a real condition beyond the
// one-sentence description. A generated "Use when: <description>" is dropped.
export function whenToUseFor(tool: {
  title?: string
  description?: string
  name: string
  whenToUse?: string
}): string | undefined {
  const description = oneSentence(tool.title || tool.description || tool.name)
  const explicit = typeof tool.whenToUse === 'string' ? tool.whenToUse.replace(/\s+/g, ' ').trim() : ''
  if (explicit) {
    const candidate = /^Use when:/i.test(explicit) ? explicit : `Use when: ${explicit}`
    const sentence = oneSentence(/[.!?]$/.test(candidate) ? candidate : `${candidate}.`, 180)
    return addsCondition(description, sentence) ? sentence : undefined
  }
  const purpose = (tool.title || tool.description || tool.name).replace(/\s+/g, ' ').trim().replace(/[.!?]+$/, '')
  const derived = oneSentence(`Use when: ${purpose}.`, 180)
  return addsCondition(description, derived) ? derived : undefined
}

const LIMIT_SENTENCE_KEYS: Array<[string, (value: number) => string]> = [
  ['minLength', (value) => `Minimum length: ${value}.`],
  ['maxLength', (value) => `Maximum length: ${value}.`],
  ['minItems', (value) => `Minimum items: ${value}.`],
  ['maxItems', (value) => `Maximum items: ${value}.`],
  ['minimum', (value) => `Minimum value: ${value}.`],
  ['maximum', (value) => `Maximum value: ${value}.`],
]

function stripLimitDescriptions(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(stripLimitDescriptions)
  if (!value || typeof value !== 'object') return value
  const source = value as Record<string, unknown>
  const out: Record<string, unknown> = {}
  for (const [key, child] of Object.entries(source)) out[key] = stripLimitDescriptions(child)
  if (typeof out.description === 'string') {
    let text = out.description
    for (const [key, sentence] of LIMIT_SENTENCE_KEYS) {
      if (typeof out[key] === 'number') text = text.split(sentence(out[key] as number)).join(' ')
    }
    text = text.replace(/\s+/g, ' ').trim()
    if (text) out.description = text
    else delete out.description
  }
  return out
}

function sampleString(property: string, schema: Record<string, unknown>): string {
  const format = typeof schema.format === 'string' ? schema.format : ''
  if (format === 'date-time') return '2026-01-01T00:00:00Z'
  if (format === 'date') return '2026-01-01'
  if (format === 'uri' || format === 'url') return 'https://example.com'
  if (format === 'email') return 'user@example.com'
  const lower = property.toLowerCase()
  if (lower === 'url' || lower.endsWith('url') || lower.endsWith('uri')) return 'https://example.com'
  if (lower === 'path' || lower.endsWith('path') || lower === 'file' || lower.endsWith('file')) return 'README.md'
  if (lower === 'key' || lower.endsWith('key') || lower.endsWith('prefix')) return 'example/key'
  if (lower === 'query' || lower.endsWith('query')) return 'memory note'
  if (lower === 'tool' || lower.endsWith('tool')) return 'memory_list'
  if (lower === 'text' || lower === 'content' || lower === 'value' || lower === 'message') return 'example'
  if (lower === 'name' || lower.endsWith('name')) return 'example'
  if (lower === 'id' || lower.endsWith('id')) return 'example_id'
  if (lower === 'title') return 'Example'
  if (lower === 'command') return 'pwd'
  return 'example'
}

function sampleValueForProperty(property: string, schemaRaw: unknown, depth: number): unknown {
  const schema =
    schemaRaw && typeof schemaRaw === 'object' && !Array.isArray(schemaRaw)
      ? (schemaRaw as Record<string, unknown>)
      : {}
  if (schema.default !== undefined) return schema.default
  if (schema.const !== undefined) return schema.const
  if (Array.isArray(schema.enum) && schema.enum.length > 0) return schema.enum[0]
  const variants = Array.isArray(schema.anyOf) ? schema.anyOf : Array.isArray(schema.oneOf) ? schema.oneOf : null
  if (variants && variants.length > 0) {
    const first =
      variants.find(
        (item) =>
          item &&
          typeof item === 'object' &&
          (item as Record<string, unknown>).type !== 'null',
      ) ?? variants[0]
    return sampleValueForProperty(property, first, depth)
  }
  const type =
    typeof schema.type === 'string'
      ? schema.type
      : Array.isArray(schema.type)
        ? schema.type.find((item) => item !== 'null')
        : undefined
  if (type === 'array' || schema.items) {
    return [sampleValueForProperty(property, schema.items ?? { type: 'string' }, depth + 1)]
  }
  if (type === 'object' || schema.properties) return exampleArgsForSchema(schema, depth + 1)
  if (type === 'integer' || type === 'number') {
    return typeof schema.minimum === 'number' ? schema.minimum : 1
  }
  if (type === 'boolean') return Boolean(schema.default ?? false)
  if (type === 'null') return null
  return sampleString(property, schema)
}

export function exampleArgsForSchema(
  schema: Record<string, unknown> | undefined,
  depth = 0,
): Record<string, unknown> {
  if (depth > 5 || !schema || typeof schema !== 'object') return {}
  const properties =
    schema.properties && typeof schema.properties === 'object' && !Array.isArray(schema.properties)
      ? (schema.properties as Record<string, unknown>)
      : {}
  const required = new Set(
    Array.isArray(schema.required)
      ? schema.required.filter((name): name is string => typeof name === 'string')
      : [],
  )
  const args: Record<string, unknown> = {}
  for (const [property, propertySchema] of Object.entries(properties)) {
    if (required.has(property)) args[property] = sampleValueForProperty(property, propertySchema, depth)
  }
  return args
}

export function buildDescribedTool(entry: DiscoveryToolEntry): DescribedTool {
  const inputSchema =
    entry.inputSchema && typeof entry.inputSchema === 'object'
      ? (stripLimitDescriptions(entry.inputSchema) as Record<string, unknown>)
      : { type: 'object', properties: {} }
  const whenToUse = whenToUseFor(entry)
  return {
    name: entry.name,
    description: oneSentence(entry.title || entry.description || entry.name),
    ...(whenToUse ? { whenToUse } : {}),
    inputSchema,
    exampleCall: { tool: entry.name, args: exampleArgsForSchema(inputSchema) },
  }
}
