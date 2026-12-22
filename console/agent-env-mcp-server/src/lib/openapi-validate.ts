import { readFile, stat } from 'node:fs/promises'
import { extname } from 'node:path'

import { PathError, resolveInsideReal } from './fsx.js'

const MAX_SPEC_BYTES = 512 * 1024
const MAX_MISMATCHES = 50
const MAX_UNSUPPORTED = 50
const MAX_WARNINGS = 20
const HTTP_METHODS = ['get', 'put', 'post', 'delete', 'options', 'head', 'patch', 'trace'] as const

type Obj = Record<string, unknown>

export class OpenApiError extends Error {
  code: string
  hint: string

  constructor(code: string, message: string, hint: string) {
    super(message)
    this.name = 'OpenApiError'
    this.code = code
    this.hint = hint
  }
}

export interface OpenApiMismatch {
  location: string
  path: string
  keyword: string
  message: string
}

export interface OpenApiUnsupported {
  location: string
  path: string
  keyword: string
}

export interface OpenApiContractCheck {
  status: 'valid' | 'invalid' | 'unsupported'
  valid: boolean
  mismatches: OpenApiMismatch[]
  unsupported: OpenApiUnsupported[]
  warnings: string[]
}

export interface LoadedOpenApi {
  path: string
  version: string
  bytes: number
  document: Obj
}

export interface SelectedOperation {
  document: Obj
  pathTemplate: string
  method: string
  operationId: string | null
  operation: Obj
  pathItem: Obj
}

export interface OpenApiRequestInput {
  method: string
  url: URL
  headers: Record<string, string>
  bodyText?: string
}

export interface OpenApiResponseInput {
  status: number
  headers: Record<string, string>
  bodyText: string
}

interface CheckContext {
  document: Obj
  mismatches: OpenApiMismatch[]
  unsupported: OpenApiUnsupported[]
  warnings: string[]
}

interface PathMatch {
  params: Map<string, string>
  paramCount: number
}

const SUPPORTED_SCHEMA_KEYS = new Set([
  '$ref', 'type', 'nullable', 'enum', 'const', 'properties', 'required',
  'additionalProperties', 'items', 'minItems', 'maxItems', 'uniqueItems',
  'minLength', 'maxLength', 'pattern', 'minimum', 'maximum',
  'exclusiveMinimum', 'exclusiveMaximum', 'multipleOf', 'minProperties',
  'maxProperties', 'allOf', 'anyOf', 'oneOf',
])
const IGNORED_SCHEMA_KEYS = new Set([
  '$schema', '$id', '$defs', 'definitions', '$comment', 'title', 'description',
  'default', 'example', 'examples', 'deprecated', 'readOnly', 'writeOnly',
  'xml', 'externalDocs', 'discriminator',
])

function isObj(value: unknown): value is Obj {
  return Boolean(value) && typeof value === 'object' && !Array.isArray(value)
}

function errorText(error: unknown): string {
  return error instanceof Error ? error.message : String(error)
}

function newContext(document: Obj): CheckContext {
  return { document, mismatches: [], unsupported: [], warnings: [] }
}

function addMismatch(
  ctx: CheckContext,
  location: string,
  path: string,
  keyword: string,
  message: string,
): void {
  if (ctx.mismatches.length < MAX_MISMATCHES) {
    ctx.mismatches.push({ location, path, keyword, message })
  }
}

function addUnsupported(
  ctx: CheckContext,
  location: string,
  path: string,
  keyword: string,
): void {
  if (ctx.unsupported.length >= MAX_UNSUPPORTED) return
  if (ctx.unsupported.some((item) => item.location === location && item.path === path && item.keyword === keyword)) return
  ctx.unsupported.push({ location, path, keyword })
}

function addWarning(ctx: CheckContext, message: string): void {
  if (ctx.warnings.length < MAX_WARNINGS && !ctx.warnings.includes(message)) ctx.warnings.push(message)
}

function finish(ctx: CheckContext): OpenApiContractCheck {
  const status = ctx.mismatches.length > 0
    ? 'invalid'
    : ctx.unsupported.length > 0
      ? 'unsupported'
      : 'valid'
  return {
    status,
    valid: status === 'valid',
    mismatches: ctx.mismatches,
    unsupported: ctx.unsupported,
    warnings: ctx.warnings,
  }
}

function resolvePointer(document: Obj, ref: string): unknown {
  if (ref === '#') return document
  if (!ref.startsWith('#/')) return undefined
  const parts = ref.slice(2).split('/').map((part) => part.replace(/~1/g, '/').replace(/~0/g, '~'))
  let current: unknown = document
  for (const part of parts) {
    if (Array.isArray(current)) {
      const index = Number(part)
      if (!Number.isInteger(index) || index < 0 || index >= current.length) return undefined
      current = current[index]
    } else if (isObj(current) && Object.prototype.hasOwnProperty.call(current, part)) {
      current = current[part]
    } else {
      return undefined
    }
  }
  return current
}

function deref(
  document: Obj,
  node: unknown,
  ctx: CheckContext,
  location: string,
  path: string,
): Obj | undefined {
  let current = node
  const seen = new Set<string>()
  while (isObj(current) && typeof current.$ref === 'string') {
    const ref = current.$ref
    if (!ref.startsWith('#')) {
      addUnsupported(ctx, location, path, `$ref:${ref}`)
      return undefined
    }
    if (seen.has(ref)) {
      addUnsupported(ctx, location, path, '$ref-cycle')
      return undefined
    }
    seen.add(ref)
    const resolved = resolvePointer(document, ref)
    if (resolved === undefined) {
      addUnsupported(ctx, location, path, '$ref-missing')
      return undefined
    }
    current = resolved
  }
  return isObj(current) ? current : undefined
}

export async function loadOpenApiSpec(workspaceDir: string, requestedPath: string): Promise<LoadedOpenApi> {
  let resolvedPath: string
  try {
    resolvedPath = await resolveInsideReal(workspaceDir, requestedPath)
  } catch (error) {
    if (error instanceof PathError) {
      throw new OpenApiError(
        'OPENAPI_PATH_INVALID',
        `OpenAPI path "${requestedPath}" is not allowed: ${error.message}`,
        'Use a workspace-relative JSON file inside the workspace root without symlinks.',
      )
    }
    throw error
  }

  let info
  try {
    info = await stat(resolvedPath)
  } catch {
    throw new OpenApiError(
      'OPENAPI_PATH_INVALID',
      `OpenAPI file "${requestedPath}" was not found in the workspace.`,
      'Put a JSON OpenAPI 3.0/3.1 file inside the workspace and pass its relative path.',
    )
  }
  if (!info.isFile()) {
    throw new OpenApiError(
      'OPENAPI_PATH_INVALID',
      `OpenAPI path "${requestedPath}" is not a file.`,
      'Pass a workspace-relative path to a JSON OpenAPI file.',
    )
  }
  if (info.size > MAX_SPEC_BYTES) {
    throw new OpenApiError(
      'OPENAPI_INVALID',
      `OpenAPI file "${requestedPath}" is ${info.size} bytes; the limit is ${MAX_SPEC_BYTES} bytes.`,
      'Use a smaller local OpenAPI JSON file or split the specification.',
    )
  }
  if (extname(resolvedPath).toLowerCase() !== '.json') {
    throw new OpenApiError(
      'OPENAPI_INVALID',
      `OpenAPI file "${requestedPath}" must be JSON in phase 1; YAML is not supported.`,
      'Convert the local specification to JSON and pass its path again.',
    )
  }

  const text = await readFile(resolvedPath, 'utf8')
  let parsed: unknown
  try {
    parsed = JSON.parse(text)
  } catch (error) {
    throw new OpenApiError(
      'OPENAPI_INVALID',
      `OpenAPI file "${requestedPath}" is not valid JSON: ${errorText(error)}`,
      'Fix the JSON syntax and retry the local validation.',
    )
  }
  if (!isObj(parsed)) {
    throw new OpenApiError(
      'OPENAPI_INVALID',
      `OpenAPI file "${requestedPath}" must contain a JSON object.`,
      'Use an OpenAPI 3.0 or 3.1 JSON document with a paths object.',
    )
  }
  const version = typeof parsed.openapi === 'string' ? parsed.openapi : ''
  if (!/^3\.(0|1)\.\d+$/.test(version)) {
    throw new OpenApiError(
      'OPENAPI_INVALID',
      `OpenAPI file "${requestedPath}" must declare openapi 3.0.x or 3.1.x (received "${version || 'none'}").`,
      'Use an OpenAPI 3.0.x or 3.1.x JSON document; Swagger 2 is not supported.',
    )
  }
  if (!isObj(parsed.paths)) {
    throw new OpenApiError(
      'OPENAPI_INVALID',
      `OpenAPI file "${requestedPath}" has no paths object.`,
      'Add a paths object with the operations to validate.',
    )
  }
  return {
    path: requestedPath,
    version,
    bytes: Buffer.byteLength(text, 'utf8'),
    document: parsed,
  }
}

function matchPathTemplate(template: string, pathname: string): PathMatch | null {
  const names: string[] = []
  let regex = '^'
  for (let index = 0; index < template.length;) {
    const char = template[index]
    if (char === '{') {
      const end = template.indexOf('}', index + 1)
      if (end === -1) {
        regex += '\\{'
        index += 1
        continue
      }
      const name = template.slice(index + 1, end)
      if (!name) {
        regex += '\\{\\}'
      } else {
        names.push(name)
        regex += '([^/]+)'
      }
      index = end + 1
      continue
    }
    regex += char.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
    index += 1
  }
  regex += '$'
  let match: RegExpExecArray | null
  try {
    match = new RegExp(regex).exec(pathname)
  } catch {
    return null
  }
  if (!match) return null
  const params = new Map<string, string>()
  names.forEach((name, index) => {
    const raw = match?.[index + 1] ?? ''
    try {
      params.set(name, decodeURIComponent(raw))
    } catch {
      params.set(name, raw)
    }
  })
  return { params, paramCount: names.length }
}

function operationCatalog(document: Obj): string[] {
  const entries: string[] = []
  const paths = document.paths
  if (!isObj(paths)) return entries
  for (const [pathTemplate, pathItem] of Object.entries(paths)) {
    if (!isObj(pathItem)) continue
    for (const method of HTTP_METHODS) {
      const operation = pathItem[method]
      if (!isObj(operation)) continue
      const id = typeof operation.operationId === 'string' ? ` (${operation.operationId})` : ''
      entries.push(`${method.toUpperCase()} ${pathTemplate}${id}`)
      if (entries.length >= 12) return entries
    }
  }
  return entries
}

export function selectOpenApiOperation(
  loaded: LoadedOpenApi,
  method: string,
  url: URL,
  requestedOperationId?: string,
): SelectedOperation {
  const document = loaded.document
  const paths = document.paths
  if (!isObj(paths)) {
    throw new OpenApiError('OPENAPI_INVALID', 'The OpenAPI document has no paths object.', 'Add paths to the local OpenAPI JSON file.')
  }
  const methodLower = (method || 'GET').toLowerCase()

  if (requestedOperationId) {
    for (const [pathTemplate, rawPathItem] of Object.entries(paths)) {
      if (!isObj(rawPathItem)) continue
      const pathItemCtx = newContext(document)
      const pathItem = deref(document, rawPathItem, pathItemCtx, 'spec', `paths.${pathTemplate}`) ?? rawPathItem
      for (const candidateMethod of HTTP_METHODS) {
        const operation = pathItem[candidateMethod]
        if (isObj(operation) && operation.operationId === requestedOperationId) {
          return {
            document,
            pathTemplate,
            method: candidateMethod,
            operationId: requestedOperationId,
            operation,
            pathItem,
          }
        }
      }
    }
    const available = operationCatalog(document)
    throw new OpenApiError(
      'OPENAPI_OPERATION_NOT_FOUND',
      `OpenAPI operationId "${requestedOperationId}" was not found.${available.length ? ` Available: ${available.join(', ')}.` : ''}`,
      'Pass an operationId that exists in the local OpenAPI file, or omit operationId to match method and path.',
    )
  }

  const matches: Array<{ pathTemplate: string; pathItem: Obj; operation: Obj; pathMatch: PathMatch }> = []
  const pathMethods = new Map<string, string[]>()
  for (const [pathTemplate, rawPathItem] of Object.entries(paths)) {
    if (!isObj(rawPathItem)) continue
    const pathItemCtx = newContext(document)
    const pathItem = deref(document, rawPathItem, pathItemCtx, 'spec', `paths.${pathTemplate}`) ?? rawPathItem
    const pathMatch = matchPathTemplate(pathTemplate, url.pathname)
    if (!pathMatch) continue
    const methods = HTTP_METHODS.filter((candidate) => isObj(pathItem[candidate]))
    pathMethods.set(pathTemplate, methods)
    const operation = pathItem[methodLower]
    if (isObj(operation)) matches.push({ pathTemplate, pathItem, operation, pathMatch })
  }
  if (matches.length === 0) {
    const available = operationCatalog(document)
    const matchedPath = pathMethods.size > 0
      ? ` Path matched, but method ${methodLower.toUpperCase()} is not defined.`
      : ''
    throw new OpenApiError(
      'OPENAPI_OPERATION_NOT_FOUND',
      `OpenAPI operation for ${methodLower.toUpperCase()} ${url.pathname} was not found.${matchedPath}${available.length ? ` Available: ${available.join(', ')}.` : ''}`,
      'Check the method and URL path, pass operationId, or update the local OpenAPI file.',
    )
  }
  matches.sort((a, b) => a.pathMatch.paramCount - b.pathMatch.paramCount || b.pathTemplate.length - a.pathTemplate.length)
  const selected = matches[0]!
  return {
    document,
    pathTemplate: selected.pathTemplate,
    method: methodLower,
    operationId: typeof selected.operation.operationId === 'string' ? selected.operation.operationId : null,
    operation: selected.operation,
    pathItem: selected.pathItem,
  }
}

function actualType(value: unknown): string {
  if (value === null) return 'null'
  if (Array.isArray(value)) return 'array'
  if (typeof value === 'number') return Number.isInteger(value) ? 'integer' : 'number'
  return typeof value
}

function matchesType(value: unknown, type: string): boolean {
  if (type === 'null') return value === null
  if (type === 'array') return Array.isArray(value)
  if (type === 'object') return isObj(value)
  if (type === 'integer') return typeof value === 'number' && Number.isInteger(value)
  if (type === 'number') return typeof value === 'number' && Number.isFinite(value)
  if (type === 'string') return typeof value === 'string'
  if (type === 'boolean') return typeof value === 'boolean'
  return false
}

function deepEqual(left: unknown, right: unknown): boolean {
  if (Object.is(left, right)) return true
  if (Array.isArray(left) && Array.isArray(right)) {
    return left.length === right.length && left.every((item, index) => deepEqual(item, right[index]))
  }
  if (isObj(left) && isObj(right)) {
    const leftKeys = Object.keys(left)
    const rightKeys = Object.keys(right)
    return leftKeys.length === rightKeys.length && leftKeys.every((key) => Object.prototype.hasOwnProperty.call(right, key) && deepEqual(left[key], right[key]))
  }
  return false
}

function joinPath(base: string, key: string): string {
  if (!base) return key
  if (/^[A-Za-z_$][A-Za-z0-9_$]*$/.test(key)) return `${base}.${key}`
  return `${base}[${JSON.stringify(key)}]`
}

function checkSchema(
  document: Obj,
  schema: unknown,
  value: unknown,
  path: string,
  location: string,
  ctx: CheckContext,
  refSeen: Set<string>,
): void {
  if (schema === true) return
  if (schema === false) {
    addMismatch(ctx, location, path, 'false', 'Schema false does not allow any value.')
    return
  }
  if (!isObj(schema)) {
    addUnsupported(ctx, location, path, 'schema')
    return
  }

  for (const key of Object.keys(schema)) {
    if (SUPPORTED_SCHEMA_KEYS.has(key) || IGNORED_SCHEMA_KEYS.has(key) || key.startsWith('x-')) continue
    addUnsupported(ctx, location, path, key)
  }

  if (typeof schema.$ref === 'string') {
    const ref = schema.$ref
    if (!ref.startsWith('#')) {
      addUnsupported(ctx, location, path, `$ref:${ref}`)
    } else {
      const seenKey = `${ref}|${path}`
      if (refSeen.has(seenKey)) {
        addUnsupported(ctx, location, path, '$ref-cycle')
      } else {
        const target = resolvePointer(document, ref)
        if (target === undefined) {
          addMismatch(ctx, location, path, '$ref', `Unresolved $ref "${ref}".`)
        } else {
          const nextSeen = new Set(refSeen)
          nextSeen.add(seenKey)
          checkSchema(document, target, value, path, location, ctx, nextSeen)
        }
      }
    }
  }

  if (Array.isArray(schema.enum) && !schema.enum.some((item) => deepEqual(item, value))) {
    addMismatch(ctx, location, path, 'enum', 'Value does not match the allowed enum.')
  }
  if (Object.prototype.hasOwnProperty.call(schema, 'const') && !deepEqual(schema.const, value)) {
    addMismatch(ctx, location, path, 'const', 'Value does not match the required const.')
  }

  const declaredTypes = typeof schema.type === 'string'
    ? [schema.type]
    : Array.isArray(schema.type) && schema.type.every((item) => typeof item === 'string')
      ? schema.type as string[]
      : null
  if (schema.type !== undefined && !declaredTypes) {
    addUnsupported(ctx, location, path, 'type')
  }
  const nullable = schema.nullable === true || declaredTypes?.includes('null') === true
  if (value === null) {
    if (!nullable && declaredTypes !== null) {
      addMismatch(ctx, location, path, 'type', `Expected type ${declaredTypes.join(' or ')}, received null.`)
    }
    return
  }
  if (declaredTypes !== null && !declaredTypes.some((type) => matchesType(value, type))) {
    addMismatch(ctx, location, path, 'type', `Expected type ${declaredTypes.join(' or ')}, received ${actualType(value)}.`)
    return
  }

  if (typeof value === 'string') {
    if (typeof schema.minLength === 'number' && value.length < schema.minLength) {
      addMismatch(ctx, location, path, 'minLength', `String is shorter than minLength ${schema.minLength}.`)
    }
    if (typeof schema.maxLength === 'number' && value.length > schema.maxLength) {
      addMismatch(ctx, location, path, 'maxLength', `String is longer than maxLength ${schema.maxLength}.`)
    }
    if (typeof schema.pattern === 'string') {
      try {
        if (!new RegExp(schema.pattern).test(value)) {
          addMismatch(ctx, location, path, 'pattern', 'String does not match the required pattern.')
        }
      } catch {
        addUnsupported(ctx, location, path, 'pattern')
      }
    }
  }

  if (typeof value === 'number') {
    if (typeof schema.minimum === 'number' && value < schema.minimum) {
      addMismatch(ctx, location, path, 'minimum', `Number is below minimum ${schema.minimum}.`)
    }
    if (typeof schema.maximum === 'number' && value > schema.maximum) {
      addMismatch(ctx, location, path, 'maximum', `Number is above maximum ${schema.maximum}.`)
    }
    if (typeof schema.exclusiveMinimum === 'number' && value <= schema.exclusiveMinimum) {
      addMismatch(ctx, location, path, 'exclusiveMinimum', `Number must be greater than ${schema.exclusiveMinimum}.`)
    } else if (schema.exclusiveMinimum === true && typeof schema.minimum === 'number' && value <= schema.minimum) {
      addMismatch(ctx, location, path, 'exclusiveMinimum', `Number must be greater than ${schema.minimum}.`)
    }
    if (typeof schema.exclusiveMaximum === 'number' && value >= schema.exclusiveMaximum) {
      addMismatch(ctx, location, path, 'exclusiveMaximum', `Number must be less than ${schema.exclusiveMaximum}.`)
    } else if (schema.exclusiveMaximum === true && typeof schema.maximum === 'number' && value >= schema.maximum) {
      addMismatch(ctx, location, path, 'exclusiveMaximum', `Number must be less than ${schema.maximum}.`)
    }
    if (typeof schema.multipleOf === 'number' && schema.multipleOf > 0) {
      const quotient = value / schema.multipleOf
      if (Math.abs(quotient - Math.round(quotient)) > 1e-9) {
        addMismatch(ctx, location, path, 'multipleOf', `Number is not a multiple of ${schema.multipleOf}.`)
      }
    }
  }

  if (Array.isArray(value)) {
    if (typeof schema.minItems === 'number' && value.length < schema.minItems) {
      addMismatch(ctx, location, path, 'minItems', `Array has fewer than ${schema.minItems} items.`)
    }
    if (typeof schema.maxItems === 'number' && value.length > schema.maxItems) {
      addMismatch(ctx, location, path, 'maxItems', `Array has more than ${schema.maxItems} items.`)
    }
    if (schema.uniqueItems === true) {
      for (let index = 0; index < value.length; index += 1) {
        for (let other = index + 1; other < value.length; other += 1) {
          if (deepEqual(value[index], value[other])) {
            addMismatch(ctx, location, `${path}[${other}]`, 'uniqueItems', 'Array items must be unique.')
            index = value.length
            break
          }
        }
      }
    }
    if (schema.items !== undefined) {
      if (Array.isArray(schema.items)) {
        addUnsupported(ctx, location, path, 'items')
      } else {
        value.forEach((item, index) => {
          checkSchema(document, schema.items, item, `${path}[${index}]`, location, ctx, refSeen)
        })
      }
    }
  }

  if (isObj(value)) {
    const valueKeys = Object.keys(value)
    if (typeof schema.minProperties === 'number' && valueKeys.length < schema.minProperties) {
      addMismatch(ctx, location, path, 'minProperties', `Object has fewer than ${schema.minProperties} properties.`)
    }
    if (typeof schema.maxProperties === 'number' && valueKeys.length > schema.maxProperties) {
      addMismatch(ctx, location, path, 'maxProperties', `Object has more than ${schema.maxProperties} properties.`)
    }
    if (Array.isArray(schema.required)) {
      for (const required of schema.required) {
        if (typeof required !== 'string') continue
        if (!Object.prototype.hasOwnProperty.call(value, required)) {
          addMismatch(ctx, location, joinPath(path, required), 'required', `Required property "${required}" is missing.`)
        }
      }
    } else if (schema.required !== undefined) {
      addUnsupported(ctx, location, path, 'required')
    }
    const properties = isObj(schema.properties) ? schema.properties : null
    if (schema.properties !== undefined && !properties) addUnsupported(ctx, location, path, 'properties')
    if (properties) {
      for (const [key, propSchema] of Object.entries(properties)) {
        if (Object.prototype.hasOwnProperty.call(value, key)) {
          checkSchema(document, propSchema, value[key], joinPath(path, key), location, ctx, refSeen)
        }
      }
    }
    const additional = schema.additionalProperties
    if (additional !== undefined) {
      if (additional === true) {
        // Additional properties are allowed without a schema.
      } else if (additional === false) {
        for (const key of valueKeys) {
          if (!properties || !Object.prototype.hasOwnProperty.call(properties, key)) {
            addMismatch(ctx, location, joinPath(path, key), 'additionalProperties', `Additional property "${key}" is not allowed.`)
          }
        }
      } else if (isObj(additional) || typeof additional === 'boolean') {
        for (const key of valueKeys) {
          if (!properties || !Object.prototype.hasOwnProperty.call(properties, key)) {
            checkSchema(document, additional, value[key], joinPath(path, key), location, ctx, refSeen)
          }
        }
      } else {
        addUnsupported(ctx, location, path, 'additionalProperties')
      }
    }
  }

  if (Array.isArray(schema.allOf)) {
    for (const branch of schema.allOf) checkSchema(document, branch, value, path, location, ctx, refSeen)
  }
  for (const key of ['anyOf', 'oneOf'] as const) {
    const branches = schema[key]
    if (!Array.isArray(branches)) {
      if (branches !== undefined) addUnsupported(ctx, location, path, key)
      continue
    }
    const results = branches.map((branch) => {
      const branchCtx = newContext(document)
      checkSchema(document, branch, value, path, location, branchCtx, refSeen)
      return branchCtx
    })
    for (const result of results) {
      for (const item of result.unsupported) addUnsupported(ctx, item.location, item.path, item.keyword)
      for (const warning of result.warnings) addWarning(ctx, warning)
    }
    const passing = results.filter((result) => result.mismatches.length === 0 && result.unsupported.length === 0).length
    if (key === 'anyOf') {
      if (passing === 0) addMismatch(ctx, location, path, 'anyOf', 'Value does not match any allowed anyOf schema.')
    } else if (passing === 0) {
      addMismatch(ctx, location, path, 'oneOf', 'Value does not match any allowed oneOf schema.')
    } else if (passing > 1) {
      addMismatch(ctx, location, path, 'oneOf', `Value matches ${passing} oneOf schemas; exactly one is required.`)
    }
  }
}

function findHeader(headers: Record<string, string>, name: string): string | undefined {
  const needle = name.toLowerCase()
  for (const [key, value] of Object.entries(headers)) {
    if (key.toLowerCase() === needle) return value
  }
  return undefined
}

function coerceForSchema(document: Obj, raw: unknown, schema: unknown): unknown {
  if (typeof raw !== 'string') return raw
  let resolved = schema
  if (isObj(resolved) && typeof resolved.$ref === 'string' && resolved.$ref.startsWith('#')) {
    resolved = resolvePointer(document, resolved.$ref)
  }
  if (isObj(resolved)) {
    const types = typeof resolved.type === 'string'
      ? [resolved.type]
      : Array.isArray(resolved.type) ? resolved.type.filter((item): item is string => typeof item === 'string') : []
    if (types.includes('integer') || types.includes('number')) {
      const trimmed = raw.trim()
      if (trimmed !== '' && Number.isFinite(Number(trimmed))) return Number(trimmed)
    }
    if (types.includes('boolean')) {
      if (raw === 'true') return true
      if (raw === 'false') return false
    }
  }
  return raw
}

function collectParameters(selected: SelectedOperation, ctx: CheckContext): Obj[] {
  const ordered: Obj[] = []
  const addList = (list: unknown, path: string): void => {
    if (!Array.isArray(list)) return
    list.forEach((item, index) => {
      const resolved = deref(selected.document, item, ctx, 'request.parameters', `${path}[${index}]`)
      if (!resolved) return
      if (typeof resolved.name !== 'string' || typeof resolved.in !== 'string') return
      ordered.push(resolved)
    })
  }
  addList(selected.pathItem.parameters, '$.pathParameters')
  addList(selected.operation.parameters, '$.parameters')
  const merged = new Map<string, Obj>()
  for (const parameter of ordered) merged.set(`${String(parameter.in)}:${String(parameter.name)}`, parameter)
  return [...merged.values()]
}

function validateParameterSchema(
  document: Obj,
  parameter: Obj,
  value: unknown,
  location: string,
  path: string,
  ctx: CheckContext,
): void {
  if (parameter.content !== undefined) {
    addUnsupported(ctx, location, path, 'parameter.content')
    return
  }
  if (parameter.schema === undefined) return
  const coerced = coerceForSchema(document, value, parameter.schema)
  checkSchema(document, parameter.schema, coerced, path, location, ctx, new Set())
}

function validateRequestBody(
  selected: SelectedOperation,
  headers: Record<string, string>,
  bodyText: string | undefined,
  ctx: CheckContext,
): void {
  const rawBody = selected.operation.requestBody
  if (rawBody === undefined) {
    if (bodyText !== undefined && bodyText.length > 0) {
      addMismatch(ctx, 'body', '$', 'body', 'Operation defines no requestBody but a body was supplied.')
    }
    return
  }
  const requestBody = deref(selected.document, rawBody, ctx, 'body', '$.requestBody')
  if (!requestBody) return
  const required = requestBody.required === true
  const content = isObj(requestBody.content) ? requestBody.content : null
  const mediaKeys = content ? Object.keys(content) : []
  if (!content || mediaKeys.length === 0) {
    if (required && (bodyText === undefined || bodyText.trim() === '')) {
      addMismatch(ctx, 'body', '$', 'required', 'Request body is required.')
    } else if (bodyText !== undefined && bodyText.length > 0) {
      addMismatch(ctx, 'body', '$', 'body', 'Operation defines no request body content schema.')
    }
    return
  }
  if (bodyText === undefined || bodyText.trim() === '') {
    if (required) addMismatch(ctx, 'body', '$', 'required', 'Request body is required.')
    return
  }

  const rawContentType = findHeader(headers, 'content-type') ?? ''
  const baseType = rawContentType.split(';')[0]?.trim().toLowerCase() ?? ''
  let mediaKey = baseType ? mediaKeys.find((key) => key.toLowerCase() === baseType) : undefined
  if (!mediaKey) mediaKey = mediaKeys.find((key) => key.toLowerCase() === 'application/json')
    ?? mediaKeys.find((key) => /\+json$/i.test(key))
  if (baseType && !mediaKeys.some((key) => key.toLowerCase() === baseType || key === '*/*') && mediaKey) {
    addMismatch(
      ctx,
      'header',
      'Content-Type',
      'contentType',
      `Request Content-Type "${baseType}" does not match OpenAPI media types: ${mediaKeys.join(', ')}.`,
    )
  }
  if (!mediaKey) {
    addUnsupported(ctx, 'body', '$', `content:${mediaKeys.join(',')}`)
    return
  }
  if (!/json/i.test(mediaKey) && !/json/i.test(baseType)) {
    addUnsupported(ctx, 'body', '$', `content:${mediaKey}`)
    return
  }
  let value: unknown
  try {
    value = JSON.parse(bodyText) as unknown
  } catch {
    addMismatch(ctx, 'body', '$', 'json', 'Request body is not valid JSON.')
    return
  }
  const media = content[mediaKey]
  if (isObj(media) && media.schema !== undefined) {
    checkSchema(selected.document, media.schema, value, '$', 'body', ctx, new Set())
  }
}

export function validateOpenApiRequest(
  loaded: LoadedOpenApi,
  selected: SelectedOperation,
  input: OpenApiRequestInput,
): OpenApiContractCheck {
  const ctx = newContext(loaded.document)
  const methodLower = input.method.toLowerCase()
  if (methodLower !== selected.method) {
    addMismatch(
      ctx,
      'method',
      '$method',
      'method',
      `Request method ${methodLower.toUpperCase()} does not match operation method ${selected.method.toUpperCase()}.`,
    )
  }
  const pathMatch = matchPathTemplate(selected.pathTemplate, input.url.pathname)
  if (!pathMatch) {
    addMismatch(
      ctx,
      'path',
      '$path',
      'path',
      `Request path "${input.url.pathname}" does not match OpenAPI path template "${selected.pathTemplate}".`,
    )
  }

  for (const parameter of collectParameters(selected, ctx)) {
    const name = typeof parameter.name === 'string' ? parameter.name : ''
    const location = typeof parameter.in === 'string' ? parameter.in : ''
    if (!name || !location) continue
    if (location === 'cookie') {
      addUnsupported(ctx, 'request.parameters', name, 'parameter.cookie')
      continue
    }
    if (location === 'path') {
      if (!pathMatch) continue
      const value = pathMatch.params.get(name)
      if (value === undefined) {
        addMismatch(ctx, 'path', name, 'required', `Required path parameter "${name}" is missing.`)
        continue
      }
      validateParameterSchema(loaded.document, parameter, value, 'path', name, ctx)
      continue
    }
    if (location === 'query') {
      const values = input.url.searchParams.getAll(name)
      if (values.length === 0) {
        if (parameter.required === true) {
          addMismatch(ctx, 'query', name, 'required', `Required query parameter "${name}" is missing.`)
        }
        continue
      }
      const value = values.length === 1 ? values[0] : values
      validateParameterSchema(loaded.document, parameter, value, 'query', name, ctx)
      continue
    }
    if (location === 'header') {
      const value = findHeader(input.headers, name)
      if (value === undefined) {
        if (parameter.required === true) {
          addMismatch(ctx, 'header', name, 'required', `Required header "${name}" is missing.`)
        }
        continue
      }
      validateParameterSchema(loaded.document, parameter, value, 'header', name, ctx)
      continue
    }
    addUnsupported(ctx, 'request.parameters', name, `parameter.in:${location}`)
  }

  validateRequestBody(selected, input.headers, input.bodyText, ctx)
  return finish(ctx)
}

export function validateOpenApiResponse(
  selected: SelectedOperation,
  input: OpenApiResponseInput,
): OpenApiContractCheck {
  const ctx = newContext(selected.document)
  const responses = selected.operation.responses
  if (!isObj(responses)) {
    addMismatch(ctx, 'response.status', '$', 'responses', 'Operation defines no responses object.')
    return finish(ctx)
  }
  const statusKey = String(input.status)
  const rangeKey = `${Math.floor(input.status / 100)}XX`
  const responseKeys = Object.keys(responses)
  const matchedKey = responseKeys.find((key) => key === statusKey)
    ?? responseKeys.find((key) => key.toUpperCase() === rangeKey)
    ?? responseKeys.find((key) => key.toLowerCase() === 'default')
  if (!matchedKey) {
    addMismatch(
      ctx,
      'response.status',
      '$status',
      'responses',
      `Status ${input.status} is not defined in the OpenAPI operation responses.`,
    )
    return finish(ctx)
  }
  const responseObj = deref(selected.document, responses[matchedKey], ctx, 'response.status', `$responses.${matchedKey}`)
  if (!responseObj) return finish(ctx)
  const content = isObj(responseObj.content) ? responseObj.content : null
  const mediaKeys = content ? Object.keys(content) : []
  if (!content || mediaKeys.length === 0) {
    if (input.bodyText.trim().length > 0) {
      addMismatch(ctx, 'response.body', '$', 'content', 'Operation defines no response body, but the response has a body.')
    }
    return finish(ctx)
  }

  const rawContentType = findHeader(input.headers, 'content-type') ?? ''
  const baseType = rawContentType.split(';')[0]?.trim().toLowerCase() ?? ''
  let mediaKey = baseType
    ? mediaKeys.find((key) => key.toLowerCase() === baseType)
      ?? mediaKeys.find((key) => key === '*/*')
    : mediaKeys.find((key) => key.toLowerCase() === 'application/json') ?? mediaKeys.find((key) => key === '*/*')
  if (!mediaKey) {
    addMismatch(
      ctx,
      'response.contentType',
      'Content-Type',
      'content',
      `Response Content-Type "${baseType || 'missing'}" does not match OpenAPI media types: ${mediaKeys.join(', ')}.`,
    )
    return finish(ctx)
  }
  mediaKey = mediaKey as string
  const media = content[mediaKey]
  const schema = isObj(media) ? media.schema : undefined
  if (!/json/i.test(mediaKey) && !/json/i.test(baseType)) {
    if (schema !== undefined && input.bodyText.trim().length > 0) {
      addUnsupported(ctx, 'response.body', '$', `content:${mediaKey}`)
    }
    return finish(ctx)
  }
  if (input.bodyText.trim() === '') {
    if (schema !== undefined) {
      addMismatch(ctx, 'response.body', '$', 'json', 'Response body is empty; a JSON schema is defined.')
    }
    return finish(ctx)
  }
  let value: unknown
  try {
    value = JSON.parse(input.bodyText) as unknown
  } catch {
    addMismatch(ctx, 'response.body', '$', 'json', 'Response body is not valid JSON.')
    return finish(ctx)
  }
  if (schema !== undefined) checkSchema(selected.document, schema, value, '$', 'response.body', ctx, new Set())
  return finish(ctx)
}
