import { createHash } from 'node:crypto'

/**
 * R5 part 2: one SHA-256 digest over the whole registered tool surface.
 *
 * The hash covers, for every tool sorted by name: the advertised description,
 * input schema, output schema and annotations. Any change to any of those
 * fields changes the digest, so a client can see that the tool set changed.
 * The digest and the tool count are advertised in `capabilities.experimental`
 * of `server/discover` and `initialize`.
 */
export interface ToolDefinitionForDigest {
  name: string
  /** R499: optional fields read by the surface pin; not part of computeToolsDigest. */
  title?: string
  description: string
  inputSchema: unknown
  outputSchema?: unknown
  annotations?: Record<string, unknown>
  icons?: unknown
}

export const TOOLS_DIGEST_EXTENSION_ID = 'io.github.LukaszZAtos/mcp-aio'

function canonicalize(value: unknown): unknown {
  if (value === null || typeof value !== 'object') return value
  if (Array.isArray(value)) return value.map(canonicalize)
  const sorted: Record<string, unknown> = {}
  for (const key of Object.keys(value as Record<string, unknown>).sort()) {
    sorted[key] = canonicalize((value as Record<string, unknown>)[key])
  }
  return sorted
}

export function computeToolsDigest(definitions: ToolDefinitionForDigest[]): string {
  const canonical = definitions
    .map((entry) => ({
      name: entry.name,
      description: entry.description,
      inputSchema: entry.inputSchema ?? null,
      outputSchema: entry.outputSchema ?? null,
      annotations: entry.annotations ?? {},
    }))
    .sort((a, b) => a.name.localeCompare(b.name))
  const hash = createHash('sha256')
  hash.update(JSON.stringify(canonicalize(canonical)), 'utf8')
  return hash.digest('hex')
}
