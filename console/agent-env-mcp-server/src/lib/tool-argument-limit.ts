/**
 * R502: one bound on the size of a tool call's arguments.
 *
 * A December 2026 audit of 20,000 public MCP servers found that 77% expose at
 * least one tool input with no upper bound. Every schema we publish already
 * carries its own limits, but a stdio caller, a federated or bridged tool, or
 * a future tool that forgets a `.max()` would still pass an arbitrarily large
 * argument object to its handler. This gate measures the serialized arguments
 * once, before validation and before any handler runs, and refuses an
 * oversized call with a clear code. The 1 MiB default matches the HTTP door's
 * `/mcp` body cap, so a call accepted over HTTP is never refused here.
 */
export const MAX_TOOL_ARG_BYTES = 1024 * 1024
export const MIN_TOOL_ARG_LIMIT_BYTES = 4 * 1024
export const MAX_TOOL_ARG_LIMIT_BYTES = 16 * 1024 * 1024

/** Resolve the argument cap from `AGENT_ENV_MAX_TOOL_ARG_BYTES`, clamped. */
export function toolArgumentLimitBytes(env: NodeJS.ProcessEnv = process.env): number {
  const parsed = Number.parseInt(env.AGENT_ENV_MAX_TOOL_ARG_BYTES ?? '', 10)
  if (!Number.isFinite(parsed) || parsed <= 0) return MAX_TOOL_ARG_BYTES
  return Math.max(MIN_TOOL_ARG_LIMIT_BYTES, Math.min(parsed, MAX_TOOL_ARG_LIMIT_BYTES))
}

/**
 * Bytes of the arguments as JSON. Returns `Infinity` when the value cannot be
 * serialized, so an unserializable argument is refused by the same gate.
 */
export function measureToolArguments(args: unknown): number {
  try {
    const text = JSON.stringify(args ?? {})
    if (typeof text !== 'string') return Number.POSITIVE_INFINITY
    return Buffer.byteLength(text, 'utf8')
  } catch {
    return Number.POSITIVE_INFINITY
  }
}
