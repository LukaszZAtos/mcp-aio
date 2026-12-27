import { z } from 'zod'

import { MCP_APPS_OUTPUT_SHAPES } from '../mcp-apps/schemas.js'

/**
 * R2 tool-surface rules: one description pattern for every tool, an eight-field
 * top-level parameter limit with `options` folding, documented sibling pairs,
 * and a second set of concise output schemas for frequently used tools.
 *
 * Every rule here is applied at registration time in `runtime.ts`, so the live
 * `tools/list` and `tool_search` catalogue show the same surface an agent sees.
 */
export const MAX_TOP_LEVEL_PARAMS = 8
export const MIN_DESCRIPTION_CHARS = 120
export const MAX_DESCRIPTION_CHARS = 350
/** An opening shorter than this takes the next sentence along when it fits. */
export const DESCRIPTION_CORE_CHARS = 40

export interface DuplicatePairDecision {
  id: string
  a: string
  b: string
  aRole: string
  bRole: string
  decision: 'distinct'
  difference: string
}

/**
 * The 27 name-similar pairs from the R0 audit. Each pair is two different
 * operations (single call vs history, record vs report, read vs write, ...),
 * so none is merged. The descriptions name the sibling so an agent can choose
 * without reading both schemas.
 */
export const DUPLICATE_PAIR_DECISIONS: DuplicatePairDecision[] = [
  { id: 'workflow_run|workflow_runs', a: 'workflow_run', b: 'workflow_runs', aRole: 'execute one workflow', bRole: 'list past runs', decision: 'distinct', difference: 'workflow_run executes one saved workflow; workflow_runs lists past executions.' },
  { id: 'cost_attribution_record|cost_attribution_report', a: 'cost_attribution_record', b: 'cost_attribution_report', aRole: 'record one cost entry', bRole: 'build the cost report', decision: 'distinct', difference: 'cost_attribution_record logs one usage entry; cost_attribution_report aggregates all entries.' },
  { id: 'agent_state|agent_stats', a: 'agent_state', b: 'agent_stats', aRole: 'read the state vocabulary', bRole: 'read fleet statistics', decision: 'distinct', difference: 'agent_state explains state names; agent_stats returns fleet metrics and timelines.' },
  { id: 'memory_get|memory_set', a: 'memory_get', b: 'memory_set', aRole: 'read one note', bRole: 'save or append a note', decision: 'distinct', difference: 'memory_get reads a note; memory_set writes or appends one.' },
  { id: 'ai_provider_list|ai_provider_test', a: 'ai_provider_list', b: 'ai_provider_test', aRole: 'list configured providers', bRole: 'test one provider', decision: 'distinct', difference: 'ai_provider_list lists configured providers; ai_provider_test sends a live ping to one provider.' },
  { id: 'auto_compliance_auditor_scan|auto_compliance_auditor_status', a: 'auto_compliance_auditor_scan', b: 'auto_compliance_auditor_status', aRole: 'run a compliance scan', bRole: 'read the daemon report', decision: 'distinct', difference: 'auto_compliance_auditor_scan runs a new scan; auto_compliance_auditor_status returns the current report and daemon state.' },
  { id: 'ephemeral_memory_sweeper_scan|ephemeral_memory_sweeper_sweep', a: 'ephemeral_memory_sweeper_scan', b: 'ephemeral_memory_sweeper_sweep', aRole: 'score archive candidates', bRole: 'archive low-utility nodes', decision: 'distinct', difference: 'ephemeral_memory_sweeper_scan scores candidates only; ephemeral_memory_sweeper_sweep archives them.' },
  { id: 'dojo_skill_suggestion_analyze|dojo_skill_suggestion_apply', a: 'dojo_skill_suggestion_analyze', b: 'dojo_skill_suggestion_apply', aRole: 'analyze and suggest skills', bRole: 'apply suggestions', decision: 'distinct', difference: 'dojo_skill_suggestion_analyze suggests skills and tools; dojo_skill_suggestion_apply pulls and installs them.' },
  { id: 'mcp_universal_registry_query|mcp_universal_registry_verify', a: 'mcp_universal_registry_query', b: 'mcp_universal_registry_verify', aRole: 'search the registry', bRole: 'verify or promote an entry', decision: 'distinct', difference: 'mcp_universal_registry_query searches and ranks entries; mcp_universal_registry_verify audits or promotes one entry.' },
  { id: 'mcp_universal_registry_pull|mcp_universal_registry_query', a: 'mcp_universal_registry_pull', b: 'mcp_universal_registry_query', aRole: 'pull entries locally', bRole: 'search the registry', decision: 'distinct', difference: 'mcp_universal_registry_pull imports entries with dependencies; mcp_universal_registry_query only searches and ranks them.' },
  { id: 'knowledge_vault_get|knowledge_vault_list', a: 'knowledge_vault_get', b: 'knowledge_vault_list', aRole: 'read one vault entry', bRole: 'list vault entries', decision: 'distinct', difference: 'knowledge_vault_get reads one entry; knowledge_vault_list returns summaries of all entries.' },
  { id: 'agent_health_guardian_logs|agent_health_guardian_scan', a: 'agent_health_guardian_logs', b: 'agent_health_guardian_scan', aRole: 'read guardian logs', bRole: 'run a guardian scan', decision: 'distinct', difference: 'agent_health_guardian_logs returns stored logs; agent_health_guardian_scan runs a fresh health check.' },
  { id: 'agent_brainstorming_list_boards|agent_brainstorming_upsert_board', a: 'agent_brainstorming_list_boards', b: 'agent_brainstorming_upsert_board', aRole: 'list boards', bRole: 'create or update a board', decision: 'distinct', difference: 'agent_brainstorming_list_boards lists boards; agent_brainstorming_upsert_board writes one board.' },
  { id: 'reflection_grounded_list|reflection_grounded_save', a: 'reflection_grounded_list', b: 'reflection_grounded_save', aRole: 'list grounded reflections', bRole: 'save a grounded reflection', decision: 'distinct', difference: 'reflection_grounded_list reads reflections; reflection_grounded_save stores one.' },
  { id: 'skill_delete|skill_demote', a: 'skill_delete', b: 'skill_demote', aRole: 'delete a skill', bRole: 'demote a skill', decision: 'distinct', difference: 'skill_delete removes the skill and snapshots; skill_demote lowers its status but keeps it.' },
  { id: 'mcp_plugin_scaffold_generate|mcp_plugin_scaffold_templates', a: 'mcp_plugin_scaffold_generate', b: 'mcp_plugin_scaffold_templates', aRole: 'generate a plugin scaffold', bRole: 'list scaffold templates', decision: 'distinct', difference: 'mcp_plugin_scaffold_generate creates files; mcp_plugin_scaffold_templates lists available templates.' },
  { id: 'agent_blackboard_query|agent_blackboard_upsert', a: 'agent_blackboard_query', b: 'agent_blackboard_upsert', aRole: 'query the blackboard', bRole: 'write a blackboard entry', decision: 'distinct', difference: 'agent_blackboard_query reads entries; agent_blackboard_upsert writes one entry.' },
  { id: 'dojo_drift_detector_reanchor|dojo_drift_detector_report', a: 'dojo_drift_detector_reanchor', b: 'dojo_drift_detector_report', aRole: 'reanchor drifted context', bRole: 'report drift findings', decision: 'distinct', difference: 'dojo_drift_detector_reanchor changes the anchor; dojo_drift_detector_report only reports drift.' },
  { id: 'dojo_intake_grounder_commit|dojo_intake_grounder_inject', a: 'dojo_intake_grounder_commit', b: 'dojo_intake_grounder_inject', aRole: 'commit a grounder', bRole: 'inject grounders into a prompt', decision: 'distinct', difference: 'dojo_intake_grounder_commit stores an artifact; dojo_intake_grounder_inject compiles stored artifacts into a prompt.' },
  { id: 'dojo_intake_grounder_commit|dojo_intake_grounder_list', a: 'dojo_intake_grounder_commit', b: 'dojo_intake_grounder_list', aRole: 'commit a grounder', bRole: 'list grounders', decision: 'distinct', difference: 'dojo_intake_grounder_commit stores an artifact; dojo_intake_grounder_list returns stored grounders.' },
  { id: 'dojo_intake_grounder_inject|dojo_intake_grounder_list', a: 'dojo_intake_grounder_inject', b: 'dojo_intake_grounder_list', aRole: 'inject grounders into a prompt', bRole: 'list grounders', decision: 'distinct', difference: 'dojo_intake_grounder_inject compiles a prompt block; dojo_intake_grounder_list lists artifacts and pin state.' },
  { id: 'ephemeral_memory_sweeper_restore|ephemeral_memory_sweeper_scan', a: 'ephemeral_memory_sweeper_restore', b: 'ephemeral_memory_sweeper_scan', aRole: 'restore an archived node', bRole: 'score archive candidates', decision: 'distinct', difference: 'ephemeral_memory_sweeper_restore brings one node back; ephemeral_memory_sweeper_scan only scores candidates.' },
  { id: 'ephemeral_memory_sweeper_restore|ephemeral_memory_sweeper_sweep', a: 'ephemeral_memory_sweeper_restore', b: 'ephemeral_memory_sweeper_sweep', aRole: 'restore an archived node', bRole: 'archive low-utility nodes', decision: 'distinct', difference: 'ephemeral_memory_sweeper_restore restores one node; ephemeral_memory_sweeper_sweep archives nodes.' },
  { id: 'browser_session_close|browser_sessions_list', a: 'browser_session_close', b: 'browser_sessions_list', aRole: 'close a browser session', bRole: 'list browser sessions', decision: 'distinct', difference: 'browser_session_close terminates one session; browser_sessions_list lists open sessions.' },
  { id: 'mcp_universal_registry_register|mcp_universal_registry_verify', a: 'mcp_universal_registry_register', b: 'mcp_universal_registry_verify', aRole: 'register a new entry', bRole: 'verify an existing entry', decision: 'distinct', difference: 'mcp_universal_registry_register publishes a new entry; mcp_universal_registry_verify audits or promotes an existing one.' },
  { id: 'dojo_schedule_create|dojo_schedule_delete', a: 'dojo_schedule_create', b: 'dojo_schedule_delete', aRole: 'create a schedule', bRole: 'delete a schedule', decision: 'distinct', difference: 'dojo_schedule_create adds a background schedule; dojo_schedule_delete removes one.' },
  { id: 'mcp_bridge_add|mcp_bridge_call', a: 'mcp_bridge_add', b: 'mcp_bridge_call', aRole: 'register a bridge server', bRole: 'call a bridged tool', decision: 'distinct', difference: 'mcp_bridge_add registers an external server; mcp_bridge_call invokes a tool on a registered server.' },
]

/** Compatibility aliases for merged duplicates. R2 has no obvious duplicate, so this stays empty. */
export const DEPRECATED_ALIASES: Record<string, { canonical: string; reason: string }> = {}

const PAIR_RELATED = new Map<string, string[]>()
for (const pair of DUPLICATE_PAIR_DECISIONS) {
  const fromA = PAIR_RELATED.get(pair.a) ?? []
  if (!fromA.includes(pair.b)) fromA.push(pair.b)
  PAIR_RELATED.set(pair.a, fromA)
  const fromB = PAIR_RELATED.get(pair.b) ?? []
  if (!fromB.includes(pair.a)) fromB.push(pair.a)
  PAIR_RELATED.set(pair.b, fromB)
}

const CORE_OVERRIDES: Record<string, string> = {
  agent_rotate_token: 'Rotate an agent token: revoke the old token and mint a new one.',
  agent_revoke_token: 'Revoke an agent token so the agent cannot call the server.',
  time_convert: 'Get the current time or convert an instant or local time between IANA time zones.',
  doc_to_markdown: 'Convert a local PDF, DOCX, XLSX, PPTX, HTML, CSV, TSV, JSON or text file into Markdown.',
  archive_read: 'List or read entries inside a local zip, tar, tar.gz or gz archive without extracting it.',
  capability_lookup: 'Answer whether the server can do a task, which tools do it, and what is missing.',
  planning_notebook: 'Keep short planning notes linked to a task, a state and an optional hypothesis.',
  symbol_search: 'Find definitions and usages of symbols in TypeScript, JavaScript and Python project files.',
  eval_judge: 'Grade a draft output against a caller rubric with a configured inference provider and record an advisory receipt.',
  symbol_trace: 'Find definitions, imports, exports and references of a symbol in TypeScript, JavaScript and Python files with bounded maxResults and a partial flag.',
  code_impact: 'Rank files and exported symbols that likely depend on a symbol, file or working-tree change, with a reason, confidence and deterministic order.',
  tool_search: 'Find up to 8 tools by natural-language query without loading their schemas.',
  tool_describe: 'Get the full input schema and an example call for up to 5 tools.',
  tool_dispatch: 'Invoke one permitted tool by name with validated arguments.',
  code_mode_exec: 'Run several MCP tool calls in one code-mode turn and return selected fields.',
  submit_feedback: 'Report a blocked task, missing capability, bug or unclear documentation.',
  mcp_bridge_audit: 'Audit bridged upstreams read-only: pinned hashes, fresh or stale cached tools/list, poisoning risks and changed, added or removed tools.',
  package_verify: 'Verify package names via fixed npm or PyPI registry metadata; reports only, never installs, writes or refuses (policy gate decides).',
  secret_scan: 'Scan text, files or the staged Git diff for credentials and return redacted matches.',
  code_health: 'Find dead code, duplication, import cycles and complexity hotspots as read-only hints.',
  git_status: 'Return Git status plus repoConfigRisk, a read-only report of risky Git config keys; it reports only and does not fix or run them.',
}

/**
 * R147: the five gateway meta-tools are not ordinary CRUD tools. The generic
 * "read data / modify state" guidance sent an agent from tool_search to
 * source_list, and from submit_feedback to tool_search, which made the first
 * contact harder. Each meta-tool names its real next step instead; the shape
 * (When to use / Returns / Side effects) stays the same for the surface gate.
 */
const META_GUIDANCE: Record<string, { when: string; alt: string }> = {
  tool_search: {
    when: 'you need a tool name or a shortlist for the task',
    alt: 'not other tasks (use tool_describe for the schema next)',
  },
  tool_describe: {
    when: 'you have a tool name from tool_search and need its schema and example call',
    alt: 'not other tasks (use tool_dispatch after this)',
  },
  tool_dispatch: {
    when: 'you know the exact tool name and arguments for one call',
    alt: 'not other tasks (use tool_search first to find them)',
  },
  code_mode_exec: {
    when: 'you need to chain several tool calls in one turn',
    alt: 'not other tasks (use tool_dispatch for one call)',
  },
  submit_feedback: {
    when: 'a task was blocked or made harder and no other tool fixes it',
    alt: 'not other tasks (use tool_search for a missing capability)',
  },
  mcp_bridge_audit: {
    when: 'you need drift or injection review of bridged upstreams',
    alt: 'not to repin or remove them (use mcp_bridge_repin after review)',
  },
  package_verify: {
    when: 'you need to check package names before installing',
    alt: 'not other tasks (use web_fetch for a known URL)',
  },
  secret_scan: {
    when: 'you need to check proposed text, files or a staged diff for credentials before writing or committing',
    alt: 'not for storing or rotating secrets (use secret_set or secret_list)',
  },
  code_health: {
    when: 'you need static dead-code, clone, cycle or complexity hints before refactoring',
    alt: 'not for diff impact or definitions (use code_impact or symbol_search)',
  },
}

const SUFFIX_SIBLINGS: Array<[RegExp, string[]]> = [
  [/_list$/, ['_get', '_read', '_status']],
  [/_get$/, ['_list', '_read']],
  [/_read$/, ['_list', '_get']],
  [/_search$/, ['_list', '_get']],
  [/_grep$/, ['_list', '_read']],
  [/_set$/, ['_get', '_list']],
  [/_save$/, ['_get', '_list']],
  [/_create$/, ['_list', '_get']],
  [/_add$/, ['_list', '_get']],
  [/_update$/, ['_get', '_list']],
  [/_delete$|_remove$|_close$/, ['_get', '_list']],
  [/_run$/, ['_runs', '_list']],
  [/_judge$/, ['_run', '_compare']],
  [/_plan$/, ['_run', '_status']],
  [/_exec$|_execute$/, ['_status', '_info']],
  [/_status$/, ['_list', '_scan']],
  [/_scan$/, ['_status', '_list']],
  [/_stats$/, ['_list', '_get']],
]

function suggestAlternative(name: string, siblings: string[]): string {
  for (const [pattern, endings] of SUFFIX_SIBLINGS) {
    if (!pattern.test(name)) continue
    const stem = name.replace(pattern, '')
    for (const ending of endings) {
      const candidate = `${stem}${ending}`
      if (siblings.includes(candidate) && candidate !== name) return candidate
    }
  }
  const generic = siblings.find(
    (candidate) =>
      candidate !== name &&
      (/(_list|_get|_read|_status|_overview|_search)$/.test(candidate) || candidate.endsWith('_info')),
  )
  return generic ?? 'tool_search'
}

function stripStructured(base: string): string {
  const cleaned = base.replace(/\s+/g, ' ').trim()
  const cut = cleaned.search(/\bWhen to use:\s/i)
  return (cut >= 0 ? cleaned.slice(0, cut) : cleaned).trim()
}

/** Sentences of a description. A dot in "e.g.", "SKILL.md" or an open bracket does not end one. */
function sentencesOf(text: string): string[] {
  const out: string[] = []
  let start = 0
  for (const end of text.matchAll(/[.!?](?=\s|$)/g)) {
    const sentence = text.slice(start, end.index + 1)
    if (/\b(?:e\.g|i\.e|etc|vs|approx|incl)\.$/i.test(sentence) && end.index + 1 < text.length) continue
    if (sentence.split('(').length > sentence.split(')').length) continue
    out.push(sentence.trim())
    start = end.index + 1
  }
  const rest = text.slice(start).trim()
  if (rest) out.push(rest)
  return out
}

/**
 * What the tool does, in whole sentences. A purpose cut in the middle ("Store or
 * append a durable.") tells an agent nothing, so a short opening takes the next
 * sentence along, and one that is too long ends at a clause, never at a loose word.
 */
export function describeCore(text: string, maxChars: number): string {
  const closed = (value: string) => (/[.!?]$/.test(value) ? value : `${value}.`)
  const [first = '', ...rest] = sentencesOf(text.replace(/\s+/g, ' ').trim())
  let core = closed(first)
  if (core.length <= maxChars) {
    for (const sentence of rest) {
      const longer = `${core} ${closed(sentence)}`
      if (core.length >= DESCRIPTION_CORE_CHARS || longer.length > maxChars) break
      core = longer
    }
    return core
  }
  const window = first.slice(0, maxChars - 1)
  const open = (value: string) => value.split('(').length > value.split(')').length
  // Only a clause end outside brackets counts, so no list in brackets stays open.
  const clause = [...window.matchAll(/, |; |: | — | - /g)]
    .map((mark) => mark.index)
    .filter((index) => index >= DESCRIPTION_CORE_CHARS && !open(window.slice(0, index)))
    .at(-1)
  let cut = window.slice(0, clause ?? window.lastIndexOf(' '))
  if (open(cut)) cut = cut.slice(0, cut.lastIndexOf('('))
  const loose = /(?:[\s,;:—-]+|\s(?:a|an|the|of|to|for|with|and|or|in|on|by|from|into|as|that|which|its|their|your))$/i
  while (loose.test(cut)) cut = cut.replace(loose, '')
  return closed(cut)
}

export type RetrySafety = 'safe_read_only' | 'safe_idempotent' | 'never_retry'

/**
 * What an agent may do after a broken stream or timeout, derived from the
 * existing MCP annotations. A read-only tool is always safe to repeat. A
 * tool with idempotentHint=true is safe to repeat with the same arguments
 * (no extra side effect). Every other write is never retried without an
 * Idempotency-Key.
 */
export function retrySafetyFor(readOnlyHint?: boolean, idempotentHint?: boolean): RetrySafety {
  if (readOnlyHint === true) return 'safe_read_only'
  if (idempotentHint === true) return 'safe_idempotent'
  return 'never_retry'
}

/**
 * R423 / T151: reviewed manifest annotations that still allow automatic retry
 * even though a repeated call can do extra work. Changing tools/list annotations
 * changes all profile prefix hashes and needs the next release version bump, so
 * the exact pairs stay pinned and are checked by the offline retry-safety tests.
 */
export const RETRY_SAFETY_FROZEN_EXCEPTIONS: Readonly<Record<string, {
  readOnlyHint: boolean
  destructiveHint: boolean
  idempotentHint: boolean
  openWorldHint: boolean
}>> = {
  workflow_dojo_routing_flowchart: {
    readOnlyHint: false,
    destructiveHint: false,
    idempotentHint: true,
    openWorldHint: false,
  },
  mcp_fleet_health_probe: {
    readOnlyHint: false,
    destructiveHint: false,
    idempotentHint: true,
    openWorldHint: false,
  },
  mcp_fleet_heartbeat_poll: {
    readOnlyHint: false,
    destructiveHint: false,
    idempotentHint: true,
    openWorldHint: false,
  },
  ai_complete: {
    readOnlyHint: true,
    destructiveHint: false,
    idempotentHint: false,
    openWorldHint: true,
  },
  ai_provider_test: {
    readOnlyHint: true,
    destructiveHint: false,
    idempotentHint: true,
    openWorldHint: true,
  },
  mcp_apps_status: {
    readOnlyHint: true,
    destructiveHint: false,
    idempotentHint: true,
    openWorldHint: false,
  },
}

export interface SurfaceDescriptionInput {
  name: string
  baseDescription: string
  readOnlyHint?: boolean
  destructiveHint?: boolean
  idempotentHint?: boolean
  openWorldHint?: boolean
  hasOutputSchema?: boolean
  siblings?: string[]
}

/**
 * Builds a 2-5 sentence English description: what it does, when to use it and
 * which sibling to use instead, the result shape, and the side effect class.
 */
export function surfaceDescriptionFor(input: SurfaceDescriptionInput): string {
  const base = stripStructured(input.baseDescription || '')
  const readOnly = input.readOnlyHint === true
  const destructive = input.destructiveHint === true && !readOnly
  const meta = META_GUIDANCE[input.name]
  const when =
    meta?.when ??
    (readOnly
      ? 'read data'
      : destructive
        ? 'remove state'
        : input.openWorldHint
          ? 'run action'
          : 'modify state')
  const related = PAIR_RELATED.get(input.name) ?? []
  const alt = related.length ? related : [suggestAlternative(input.name, input.siblings ?? [])]
  const altText =
    meta?.alt ??
    (alt.length === 1
      ? `not other tasks (use ${alt[0]})`
      : `related tasks use ${alt.slice(0, -1).join(', ')} or ${alt[alt.length - 1]}, not this tool`)
  const returns = input.hasOutputSchema
    ? 'outputSchema'
    : readOnly
      ? 'records and count'
      : destructive
        ? 'target and status'
        : input.openWorldHint
          ? 'status and output'
          : 'saved record or id'
  const side = readOnly
    ? 'read-only'
    : destructive
      ? 'destructive write'
      : input.openWorldHint
        ? 'write or external call'
        : 'write; changes state'
  // A healed docstring carries [WHEN]/[PARAMS]/[RECOVERY] markers that the
  // booster UI and tests look for; keep them in a compact suffix inside the
  // 350-char budget while the main pattern stays the agent-facing summary.
  const healedMarkers = /\[WHEN\]:/.test(input.baseDescription)
    ? ' [WHEN]: task matches; [PARAMS]: see schema; [RECOVERY]: fix input or use alternative.'
    : ''
  const retry = retrySafetyFor(input.readOnlyHint, input.idempotentHint)
  const retryText =
    retry === 'safe_read_only'
      ? 'Retry safety: safe_read_only.'
      : retry === 'safe_idempotent'
        ? 'Retry safety: safe_idempotent (same arguments have no extra effect).'
        : 'Retry safety: never_retry (retry only with the same Idempotency-Key).'
  const guidance = ` When to use: ${when}; ${altText}. Returns: ${returns}. Side effects: ${side}. ${retryText}${healedMarkers}`
  // The purpose gets all the room the fixed guidance leaves.
  const core = CORE_OVERRIDES[input.name]
    ?? describeCore(base || `Tool ${input.name} performs one MCP-AIO operation.`, MAX_DESCRIPTION_CHARS - guidance.length)
  return `${core}${guidance}`
}

/** Returns true when a JSON schema exposes more than the top-level parameter limit. */
export function schemaNeedsFold(schema: Record<string, unknown>): boolean {
  const props = schema.properties
  return Boolean(props && typeof props === 'object' && !Array.isArray(props) && Object.keys(props).length > MAX_TOP_LEVEL_PARAMS)
}

/**
 * Folds excess top-level parameters into an `options` object. Required fields
 * stay on top when they fit (up to seven, plus `options`); remaining required
 * fields and every optional field move into `options`. The handler still
 * validates the original flat schema after `normalizeSurfaceArgs` lifts the
 * object, so old flat calls and new `options` calls both work.
 */
export function foldToolInputSchema(schema: Record<string, unknown>): Record<string, unknown> {
  if (!schemaNeedsFold(schema)) return schema
  const properties = schema.properties as Record<string, unknown>
  const originalRequired = Array.isArray(schema.required)
    ? (schema.required as unknown[]).filter((item): item is string => typeof item === 'string')
    : []
  const requiredSet = new Set(originalRequired)
  const names = Object.keys(properties)
  const requiredNames = names.filter((name) => requiredSet.has(name))
  const optionalNames = names.filter((name) => !requiredSet.has(name))
  const keptRequired = requiredNames.slice(0, MAX_TOP_LEVEL_PARAMS - 1)
  const movedRequired = requiredNames.slice(MAX_TOP_LEVEL_PARAMS - 1)
  const moved = [...movedRequired, ...optionalNames]
  const kept = [...keptRequired]
  const nextProperties: Record<string, unknown> = {}
  for (const name of kept) nextProperties[name] = properties[name]
  if (moved.length > 0) {
    const optionProperties: Record<string, unknown> = {}
    for (const name of moved) optionProperties[name] = properties[name]
    const optionSchema: Record<string, unknown> = {
      type: 'object',
      description:
        'Optional and secondary parameters grouped to keep the top level at eight fields or fewer. Legacy flat arguments are also accepted.',
      properties: optionProperties,
      ...(movedRequired.length > 0 ? { required: movedRequired } : {}),
    }
    nextProperties.options = optionSchema
  }
  const required = [...keptRequired, ...(movedRequired.length > 0 ? ['options'] : [])]
  return {
    ...schema,
    properties: nextProperties,
    ...(required.length > 0 ? { required } : {}),
  }
}

/** Lifts `options` fields back to the top level before the original schema validates. */
export function normalizeSurfaceArgs(raw: unknown, foldsOptions: boolean): Record<string, unknown> {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return {}
  const input = raw as Record<string, unknown>
  if (!foldsOptions) return input
  const nested = input.options
  if (!nested || typeof nested !== 'object' || Array.isArray(nested)) return input
  const { options: _options, ...rest } = input
  return { ...rest, ...(nested as Record<string, unknown>) }
}

/**
 * Twenty more frequently used tools get a concise output schema. The original
 * twenty stay in `output-schemas.ts`; this adds read, test, deploy, routing,
 * gateway and planning results without repeating their input schemas.
 */
const SURFACE_OUTPUT_SHAPES = {
  ...MCP_APPS_OUTPUT_SHAPES,
  tool_search: {
    query: z.string().optional(),
    count: z.number(),
    matches: z.array(z.unknown()),
    missing: z.string().nullable(),
    nearestCategory: z.unknown().nullable(),
    dropped: z.number().optional(),
  },
  tool_describe: {
    count: z.number(),
    tools: z.array(z.unknown()),
  },
  product_metrics: {
    ok: z.unknown().optional(),
    generatedAt: z.unknown().optional(),
    version: z.unknown().optional(),
    window: z.unknown().optional(),
    slo: z.unknown().optional(),
    alerts: z.unknown().optional(),
  },
  audit_bundle: {
    ok: z.unknown().optional(),
    file: z.unknown().optional(),
    bytes: z.unknown().optional(),
    digest: z.unknown().optional(),
    verified: z.unknown().optional(),
  },
  fs_read: {
    scope: z.string(),
    path: z.string(),
    totalLines: z.number(),
    startLine: z.number(),
    endLine: z.number(),
    truncated: z.boolean(),
    content: z.string().optional(),
    sha256: z.string().optional(),
    contentId: z.string().optional(),
    unchanged: z.boolean().optional(),
    bodyOmitted: z.boolean().optional(),
    message: z.string().optional(),
    compact: z.boolean().optional(),
    omittedLines: z.number().optional(),
    artifactId: z.string().optional(),
    artifactUri: z.string().optional(),
    artifactRead: z.string().optional(),
    artifactGrep: z.string().optional(),
    totalBytes: z.number().optional(),
    savedChars: z.number().optional(),
    savedEstimatedTokens: z.number().optional(),
  },
  fs_grep: {
    pattern: z.string(),
    count: z.number(),
    matches: z.array(z.unknown()),
  },
  repo_pack: {
    scope: z.string().optional(),
    path: z.string().optional(),
    fileCount: z.number().optional(),
    rawBytes: z.number().optional(),
    rawChars: z.number().optional(),
    rawLines: z.number().optional(),
    partial: z.boolean().optional(),
    partialReasons: z.array(z.unknown()).optional(),
    boundsHit: z.array(z.unknown()).optional(),
    skipped: z.array(z.unknown()).optional(),
    ignored: z.array(z.unknown()).optional(),
    files: z.array(z.unknown()).optional(),
    skeleton: z.string().optional(),
    skeletonTruncated: z.boolean().optional(),
    skeletonChars: z.number().optional(),
    skeletonEstimatedTokens: z.number().optional(),
    savedChars: z.number().optional(),
    savedEstimatedTokens: z.number().optional(),
    savedPct: z.number().optional(),
    artifactId: z.string().optional(),
    artifactUri: z.string().optional(),
    artifactRead: z.string().optional(),
    artifactGrep: z.string().optional(),
    artifactBytes: z.number().optional(),
    artifactChars: z.number().optional(),
    artifactLines: z.number().optional(),
    artifactEstimatedTokens: z.number().optional(),
  },
  env_overview: {
    home: z.unknown().optional(),
    workspaceDir: z.unknown().optional(),
    counts: z.unknown().optional(),
    toolchain: z.unknown().optional(),
  },
  pr_create: {
    ok: z.unknown().optional(),
    branch: z.unknown().optional(),
    commit: z.unknown().optional(),
    prUrl: z.unknown().optional(),
    pullRequest: z.unknown().optional(),
  },
  test_detect: {
    ok: z.boolean(),
    cwd: z.string(),
    runner: z.string().nullable(),
    command: z.array(z.string()),
    packageManager: z.string().nullable(),
  },
  test_run: {
    ok: z.boolean().optional(),
    runId: z.string().nullable().optional(),
    exitCode: z.number().nullable().optional(),
    timedOut: z.boolean().optional(),
    failureCount: z.number().optional(),
    outputTail: z.string().optional(),
  },
  test_failures: {
    runId: z.string().nullable().optional(),
    ok: z.boolean().optional(),
    failureCount: z.number().optional(),
    failures: z.array(z.unknown()).optional(),
    next: z.string().optional(),
  },
  http_request: {
    ok: z.boolean(),
    status: z.number(),
    url: z.string(),
    durationMs: z.number(),
    truncated: z.boolean().optional(),
    body: z.string().optional(),
  },
  outcome_record: {
    ok: z.boolean(),
    recorded: z.boolean().optional(),
    file: z.string().optional(),
    record: z.unknown().optional(),
    error: z.string().optional(),
  },
  outcome_query: {
    records: z.array(z.unknown()).optional(),
    count: z.number().optional(),
    total: z.unknown().optional(),
    trend: z.unknown().optional(),
  },
  route_receipt: {
    ok: z.boolean(),
    receipt: z.unknown().optional(),
    stored: z.unknown().optional(),
    routeReason: z.string().optional(),
    file: z.string().optional(),
  },
  model_route: {
    ok: z.boolean(),
    routeId: z.string().optional(),
    reason: z.string().optional(),
    model: z.string().optional(),
    savingPct: z.number().optional(),
  },
  db_execute: {
    changes: z.unknown().optional(),
    lastInsertRowid: z.unknown().optional(),
    database: z.unknown().optional(),
    ok: z.unknown().optional(),
  },
  deploy_plan: {
    ok: z.unknown().optional(),
    commit: z.unknown().optional(),
    version: z.unknown().optional(),
    blockers: z.unknown().optional(),
    recommendation: z.unknown().optional(),
  },
  deploy_run: {
    ok: z.unknown().optional(),
    blocked: z.unknown().optional(),
    deployId: z.unknown().optional(),
    url: z.unknown().optional(),
    version: z.unknown().optional(),
    blockers: z.unknown().optional(),
  },
  audit_verify: {
    ok: z.boolean().optional(),
    valid: z.boolean().optional(),
    bundleId: z.string().optional(),
    errors: z.array(z.unknown()).optional(),
  },
  skill_promote: {
    ok: z.unknown().optional(),
    promoted: z.unknown().optional(),
    name: z.unknown().optional(),
    status: z.unknown().optional(),
  },
} satisfies Record<string, z.ZodRawShape>

export type SurfaceOutputToolName = keyof typeof SURFACE_OUTPUT_SHAPES

export const SURFACE_OUTPUT_TOOLS = Object.keys(SURFACE_OUTPUT_SHAPES) as SurfaceOutputToolName[]

export function surfaceOutputSchemaFor(tool: SurfaceOutputToolName): z.ZodType {
  // Partial + catch-all documents the key fields while allowing extra result
  // fields and the context-guard spill/trim envelope that any tool can return.
  return z.object(SURFACE_OUTPUT_SHAPES[tool]).partial().catchall(z.unknown())
}
