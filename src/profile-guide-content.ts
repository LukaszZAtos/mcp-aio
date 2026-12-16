import { REPO } from './content'
import { MEASURED } from './facts'
import { CLIENT_PROFILES } from './profile-data'

export type ProfileId = keyof typeof MEASURED.manifest
export type GoalId = 'chat' | 'code' | 'research' | 'ops' | 'full'

export const PROFILE_GUIDE_HEAD = {
  eyebrow: 'Choosing a profile',
  title: 'Which profile should you choose?',
  sub: 'All seven profiles filter the same server. Pick the work you do most and see the recommended profile, its tool count and the token cost of its tools/list response.',
} as const

export const PROFILE_GOALS: ReadonlyArray<{ id: GoalId; label: string; profile: ProfileId }> = [
  { id: 'chat', label: 'I only chat and check things', profile: 'gateway' },
  { id: 'code', label: 'I write code', profile: 'coding' },
  { id: 'research', label: 'I do research', profile: 'research' },
  { id: 'ops', label: 'Operations and deploy', profile: 'ops' },
  { id: 'full', label: 'Everything, no compromises', profile: 'full' },
]

const PROFILE_USE: Record<ProfileId, string> = {
  gateway: 'The small meta-tool set with tool_search, tool_dispatch and code_mode_exec in front of the whole catalogue.',
  minimal: 'Read-only memory, skills, environment and sources for light sessions that need to keep notes.',
  coding: 'Files, git, tests, sandbox, memory, skills and artifacts for everyday coding.',
  orchestrator: 'Path leases, contracts, goals, handovers and shared tasks for several agents on one folder.',
  research: 'Read-only RAG, knowledge graph, web, HTTP, prompts and sources for gathering and synthesis.',
  ops: 'Traces, budgets, workflows, automations, SQLite, MCP bridge and inference for running the server.',
  full: 'Every group in the registry with no filter, for sessions that want the complete catalogue.',
}

export type ProfileRow = {
  id: ProfileId
  tools: number
  tokens: number
  access: 'read' | 'write'
  use: string
  isDefault: boolean
}

/* Costs and tool counts come from MEASURED.manifest, which tracks gateway.md. */
export const PROFILE_ROWS: ProfileRow[] = CLIENT_PROFILES.map((profile) => {
  const id = profile.id as ProfileId
  const measured = MEASURED.manifest[id]
  return {
    id,
    tools: measured.tools,
    tokens: measured.tokens,
    access: profile.access,
    use: PROFILE_USE[id],
    isDefault: id === 'gateway',
  }
}).sort((a, b) => a.tokens - b.tokens)

export const PROFILE_GUIDE_SOURCE = {
  measured: `${MEASURED.date} · ref ${MEASURED.ref}`,
  gateway: `${REPO}/blob/main/console/docs/proof-agent-ux/gateway.md`,
  profiles: `${REPO}/blob/main/console/agent-env-mcp-server/src/tools/env.ts`,
} as const
