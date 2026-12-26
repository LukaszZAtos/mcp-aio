import { slugify } from './fsx.js'

/**
 * R159 (L7): resource subscriptions.
 *
 * Stable resources (`agentenv://setup`, `agentenv://manual`, playbooks,
 * profiles and the `ui://` views) never change, so they are not subscribable.
 * Dynamic resources get `notifications/resources/updated` after a successful
 * write tool. The notification carries only the URI, never resource content.
 */
const STABLE_RESOURCE_URIS = new Set([
  'agentenv://setup',
  'agentenv://manual',
  'agentenv://playbooks',
  'agentenv://profiles',
])

const SUBSCRIBABLE_PREFIXES = [
  'agentenv://memory/',
  'agentenv://skills/',
  'agentenv://tasks',
  'agentenv://goals',
  'agentenv://handovers/',
  'agentenv://prompts/',
  'agentenv://workflows',
  'agentenv://providers',
  'agentenv://rag/collections',
  'agentenv://orchestrator/projects',
  'agentenv://governance/policies',
  'agentenv://resume',
  'agentenv://artifacts',
]

/**
 * R518: cap on distinct resource URIs one session may subscribe to at once.
 * Every subscription holds a URI string for the life of the session; without
 * a cap a client could keep subscribing to memory, task or goal resource URIs
 * and grow that set without bound.
 */
export const MAX_RESOURCE_SUBSCRIPTIONS_PER_SESSION = 64

export function isSubscribableResourceUri(uri: string): boolean {
  if (typeof uri !== 'string' || uri.length === 0 || uri.length > 2048) return false
  // R223: operator alert resource; access is checked by the subscriber handler.
  if (uri === 'agentenv://alerts') return true
  if (STABLE_RESOURCE_URIS.has(uri)) return false
  if (uri.startsWith('agentenv://playbooks/')) return false
  if (uri.startsWith('ui://')) return false
  return SUBSCRIBABLE_PREFIXES.some((prefix) => uri === prefix || uri.startsWith(prefix))
}

function encode(value: string): string {
  return encodeURIComponent(value)
}

function resultObject(result: unknown): Record<string, unknown> {
  if (!result || typeof result !== 'object') return {}
  const record = result as Record<string, unknown>
  if (record.structuredContent && typeof record.structuredContent === 'object') {
    return record.structuredContent as Record<string, unknown>
  }
  const content = record.content
  if (Array.isArray(content)) {
    for (const block of content) {
      if (!block || typeof block !== 'object') continue
      const text = (block as { text?: unknown }).text
      if (typeof text !== 'string') continue
      try {
        const parsed = JSON.parse(text) as unknown
        if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
          return parsed as Record<string, unknown>
        }
      } catch {
        // Plain text result; no structured fields to read.
      }
    }
  }
  return {}
}

function stringField(value: unknown): string | null {
  return typeof value === 'string' && value.trim().length > 0 ? value.trim() : null
}

/**
 * Map a successful tool call to the resource URIs it changed.
 * Returns an empty list for reads, stable resources and unknown tools.
 */
export function resourceUrisForToolCall(
  tool: string,
  args: Record<string, unknown>,
  result?: unknown,
): string[] {
  const uris: string[] = []
  const add = (uri: string): void => {
    if (isSubscribableResourceUri(uri) && !uris.includes(uri)) uris.push(uri)
  }
  const parsed = resultObject(result)

  if (tool === 'memory_set' || tool === 'memory_delete') {
    const key = stringField(args.key)
    if (key) add(`agentenv://memory/${encode(key)}`)
  } else if (tool === 'skill_create' || tool === 'skill_delete') {
    const skill = parsed.skill as Record<string, unknown> | undefined
    const record = skill?.record as Record<string, unknown> | undefined
    const slug =
      stringField(record?.slug) ??
      stringField(skill?.slug) ??
      (stringField(args.name) ? slugify(String(args.name)) : null)
    if (slug) add(`agentenv://skills/${encode(slug)}`)
  } else if (tool === 'task_add' || tool === 'task_update' || tool === 'task_remove') {
    add('agentenv://tasks')
  } else if (tool.startsWith('goal_') && tool !== 'goal_get' && tool !== 'goal_list' && tool !== 'goal_verify') {
    add('agentenv://goals')
    const goal = parsed.goal as Record<string, unknown> | undefined
    const id = stringField(args.id) ?? stringField(args.goalId) ?? stringField(goal?.id)
    if (id) add(`agentenv://goals/${encode(id)}`)
  } else if (tool === 'handover_save') {
    const handover = parsed.handover as Record<string, unknown> | undefined
    const id = stringField(handover?.id)
    if (id) add(`agentenv://handovers/${encode(id)}`)
  } else if (tool === 'prompt_save' || tool === 'prompt_delete') {
    const slug = stringField(args.slug)
    if (slug) add(`agentenv://prompts/${encode(slug)}`)
  } else if (tool === 'workflow_save' || tool === 'workflow_delete') {
    add('agentenv://workflows')
  } else if (tool === 'rag_ingest_text' || tool === 'rag_index_workspace' || tool === 'rag_delete_document') {
    add('agentenv://rag/collections')
  } else if (tool.startsWith('orchestrator_') && tool !== 'orchestrator_sync') {
    add('agentenv://orchestrator/projects')
  } else if (tool.startsWith('policy_') && tool !== 'policy_status' && tool !== 'policy_simulate') {
    add('agentenv://governance/policies')
  } else if (tool === 'resume_mark' || tool === 'resume_clear') {
    add('agentenv://resume')
  } else if (tool.startsWith('artifact_') && tool !== 'artifact_list' && tool !== 'artifact_read' && tool !== 'artifact_grep') {
    add('agentenv://artifacts')
  }

  return uris
}

/**
 * R164: whether a successful write changed the list of dynamic resources
 * (a new resource appeared, was renamed or disappeared), not only its body.
 * One write may send both resources/updated and resources/list_changed.
 */
export function toolCallChangesResourceList(
  tool: string,
  args: Record<string, unknown>,
  result?: unknown,
): boolean {
  const parsed = resultObject(result)
  const createdTimestampDiffers = (record: Record<string, unknown> | undefined): boolean =>
    typeof record?.createdAt === 'string' &&
    typeof record?.updatedAt === 'string' &&
    record.createdAt !== record.updatedAt

  if (tool === 'memory_set') {
    const record = parsed.record as Record<string, unknown> | undefined
    return !createdTimestampDiffers(record)
  }
  if (tool === 'memory_delete') return true
  if (tool === 'skill_create') {
    const skill = parsed.skill as Record<string, unknown> | undefined
    return skill?.created === true
  }
  if (tool === 'skill_delete') return parsed.deleted === true
  if (tool === 'task_add') return true
  if (tool === 'task_remove') return parsed.removed === true
  if (tool === 'goal_create') return true
  if (tool === 'goal_delete') return parsed.removed === true
  if (tool === 'handover_save') return true
  if (tool === 'prompt_save') {
    if (!stringField(args.slug)) return false
    return !createdTimestampDiffers(parsed)
  }
  if (tool === 'prompt_delete') return parsed.deleted === true
  if (tool === 'workflow_save') return !createdTimestampDiffers(parsed)
  if (tool === 'workflow_delete') return parsed.deleted === true
  return false
}
