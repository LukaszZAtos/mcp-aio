import type { SlaChannel } from './sla-routing.js'
import type { SlaDeliveryEvent } from './sla-delivery.js'

export const SLA_DELIVERY_MAX_RECORDS = 200
export const SLA_DELIVERY_DEDUPE_TTL_MS = 24 * 60 * 60_000
export const SLA_DELIVERY_TIMEOUT_MS = 5_000
export const SLA_DELIVERY_MAX_REQUEST_BYTES = 16 * 1024
export const SLA_DELIVERY_MAX_RESPONSE_BYTES = 16 * 1024
export const SLA_TEMPLATE_MAX_CHARS = 4_000
export const SLA_QUEUE_MAX_JOBS = 200
export const SLA_DEAD_LETTER_MAX = 50
export const SLA_DELIVERY_MAX_ATTEMPTS = 5
export const SLA_RETRY_BASE_MS = 60_000
export const SLA_RETRY_MAX_MS = 60 * 60_000
export const SLA_QUEUE_BATCH_LIMIT = 10
export const SLA_DEAD_LETTER_MAX_AGE_MS = 7 * 24 * 60 * 60_000
export const SLA_QUEUE_HISTORY_MAX = 100
export const SLA_DELIVERY_RECORD_MAX_AGE_MS = 365 * 24 * 60 * 60_000
export const SLA_QUEUE_HISTORY_MAX_AGE_MS = 365 * 24 * 60 * 60_000

export function defaultSlaTemplate(type: SlaChannel['type'], event: SlaDeliveryEvent): string {
  if (event === 'sla_digest') {
    return '[MCP-AIO][SLA digest] {{date}}: {{openRegressions}} open regression(s), {{breached}} breached, {{secondLevel}} at second level.'
  }
  const kind = type === 'paging' ? '[MCP-AIO][PAGE]' : '[MCP-AIO][SLA]'
  if (event === 'escalated_level2') {
    return `${kind} Level 2 escalation for {{taskId}} ({{subject}}) to {{target}} after {{ageMinutes}} min; second-level target {{secondLevelTarget}}. ${'{{link}}'}`
  }
  if (event === 'osiris_stalled') {
    return `${kind} osiris task {{taskId}} ({{subject}}) is stalled after {{ageMinutes}} min without verification; target {{target}}, assignee {{assignee}}, team {{team}}. {{link}}`
  }
  if (event === 'osiris_stalled_reminder') {
    return `${kind} daily reminder: osiris task {{taskId}} ({{subject}}) is still stalled after {{ageMinutes}} min without verification; target {{target}}. {{link}}`
  }
  if (event === 'osiris_stalled_level2') {
    return `${kind} Level 2 osiris stall escalation for {{taskId}} ({{subject}}) to {{target}} after {{ageMinutes}} min; second-level target {{secondLevelTarget}}. ${'{{link}}'}`
  }
  if (event === 'retention_schedule_alarm' || event === 'retention_schedule_alarm_level2' || event === 'retention_schedule_alarm_level3') {
    const level = event === 'retention_schedule_alarm_level3' ? 'LEVEL 3 ' : event === 'retention_schedule_alarm_level2' ? 'LEVEL 2 ' : ''
    const channelKind = type === 'paging' ? '[MCP-AIO][PAGE]' : '[MCP-AIO][WEBHOOK]'
    return `${channelKind} ${level}Retention prune schedule alarm ({{alarmCodes}}; {{alarmReasons}}): last status {{lastStatus}}, last run {{lastRunAt}}, threshold {{thresholdIntervals}} interval(s), missed {{missedIntervals}}; audit {{auditLink}}`
  }
  return `${kind} SLA breached for {{taskId}} ({{subject}}) after {{ageMinutes}} min (target {{targetMinutes}} min); on-call {{onCall}}, team {{team}}, target {{target}}. {{link}}`
}

