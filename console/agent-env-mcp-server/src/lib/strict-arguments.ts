/**
 * R489: reject arguments the advertised JSON Schema does not declare.
 *
 * Tools are validated by Zod, whose default object mode strips unknown keys.
 * The advertised schemas are closed (`additionalProperties: false`), so a
 * caller could send extra fields and get a successful result with those fields
 * silently dropped. This walks the generated strict JSON Schema and reports
 * the first undeclared key path before the handler runs.
 */
type JsonSchema = Record<string, unknown>

function isRecord(value: unknown): value is Record<string, unknown> {
  return Boolean(value) && typeof value === 'object' && !Array.isArray(value)
}

function resolveRef(node: JsonSchema, root: JsonSchema): JsonSchema {
  let current = node
  for (let depth = 0; depth < 8; depth += 1) {
    const ref = current.$ref
    if (typeof ref !== 'string' || !ref.startsWith('#/')) return current
    const parts = ref
      .slice(2)
      .split('/')
      .map((part) => part.replace(/~1/g, '/').replace(/~0/g, '~'))
    let target: unknown = root
    for (const part of parts) {
      if (!isRecord(target)) return current
      target = target[part]
    }
    if (!isRecord(target)) return current
    current = target
  }
  return current
}

function checkValue(value: unknown, node: JsonSchema, root: JsonSchema, path: string[]): string | null {
  const resolved = resolveRef(node, root)
  if (Array.isArray(resolved.allOf)) {
    for (const branch of resolved.allOf) {
      if (!isRecord(branch)) continue
      const bad = checkValue(value, branch, root, path)
      if (bad) return bad
    }
  }
  const properties = resolved.properties
  if (isRecord(value) && isRecord(properties)) {
    if (resolved.additionalProperties === false) {
      for (const key of Object.keys(value)) {
        if (!(key in properties)) return [...path, key].join('.')
      }
    }
    for (const key of Object.keys(value)) {
      const child = properties[key]
      if (isRecord(child)) {
        const bad = checkValue(value[key], child, root, [...path, key])
        if (bad) return bad
      }
    }
  }
  if (Array.isArray(value) && isRecord(resolved.items)) {
    for (let index = 0; index < value.length; index += 1) {
      const bad = checkValue(value[index], resolved.items, root, [...path, String(index)])
      if (bad) return bad
    }
  }
  return null
}

/** First undeclared key path in `value`, or null when every key is declared. */
export function findUnknownArgument(value: unknown, schema: JsonSchema): string | null {
  if (!isRecord(value)) return null
  return checkValue(value, schema, schema, [])
}
