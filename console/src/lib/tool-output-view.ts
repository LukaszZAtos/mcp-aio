/**
 * What the catalogue shows about a tool's structured answer (roadmap P3).
 *
 * The view and the test read the same three functions, so "the badge is there
 * exactly when the tool declares an output schema" is one rule in one place
 * instead of a condition copied into JSX.
 */

/** The text on the badge. A tool that answers with an object says so. */
export const STRUCTURED_BADGE_LABEL = 'structuredContent'

interface ToolWithOutput {
  outputSchema?: unknown
}

/** True only when the catalogue carried a schema for this tool. */
export function hasStructuredOutput(tool: ToolWithOutput | null | undefined): boolean {
  const schema = tool?.outputSchema
  if (!schema || typeof schema !== 'object') return false
  // An empty object would render an empty block, which is worse than no block.
  return Object.keys(schema as Record<string, unknown>).length > 0
}

/** The pretty JSON the detail panel prints, or null when there is nothing to show. */
export function outputSchemaPreview(tool: ToolWithOutput | null | undefined): string | null {
  if (!hasStructuredOutput(tool)) return null
  return JSON.stringify(tool?.outputSchema, null, 2)
}
