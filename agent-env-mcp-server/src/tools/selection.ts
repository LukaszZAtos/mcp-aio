import { TOOL_GROUPS } from './env.js'

/**
 * Every tool definition in `tools/list` is paid for in context before the model
 * has read a word of the task, and selection accuracy falls as the list grows.
 * `AGENT_ENV_TOOL_GROUPS` narrows what this process exposes; the registry in
 * `env.ts` stays the single source of truth for what a group contains.
 */
export interface ToolSelection {
  /** Groups named by the caller, in registry order; empty means every group. */
  groups: string[]
  /** Names that are not a group: a typo must fail at boot, not confuse an agent. */
  unknown: string[]
  /** Tools this process registers; empty only when `groups` is empty. */
  tools: string[]
}

export function resolveToolSelection(requested: string[]): ToolSelection {
  const known = TOOL_GROUPS.map((entry) => entry.group)
  const cleaned = [...new Set(requested.map((name) => name.trim().toLowerCase()).filter(Boolean))]
  const unknown = cleaned.filter((name) => !known.includes(name))
  const groups = known.filter((name) => cleaned.includes(name))
  const tools = TOOL_GROUPS.filter((entry) => groups.includes(entry.group)).flatMap((entry) => entry.tools)
  return { groups, unknown, tools }
}

export function allGroups(): string[] {
  return TOOL_GROUPS.map((entry) => entry.group)
}

/** Boot-time message for a typo, so the fix is in the error itself. */
export function unknownGroupsMessage(unknown: string[]): string {
  return `agent-env: unknown group(s) in AGENT_ENV_TOOL_GROUPS: ${unknown.join(', ')}. Known groups: ${allGroups().join(', ')}.\n`
}
