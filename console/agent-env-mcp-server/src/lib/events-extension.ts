/**
 * R89: Events over MCP (SEP-3415, extension `io.modelcontextprotocol/events`).
 *
 * The extension adds two MCP methods, never tools:
 * - `events/list` lists the event types with their subscription input schema,
 *   payload schema and delivery modes (`poll` and `stream`);
 * - `events/poll` returns lightweight occurrences for one event type, with
 *   `cursor: null` to start from now, or a saved cursor to resume. `since` and
 *   the subscription arguments filter by time and by event fields; `maxEvents`
 *   paginates and sets `hasMore`.
 * - `events/stream` (R92) keeps one subscription open and pushes
 *   `notifications/events/active`, `event`, `heartbeat` and `end` over the
 *   request's SSE stream (or stdio notifications). It replays from `cursor`,
 *   `Last-Event-ID` or `since`, then follows live events, with a per-token
 *   stream limit and a TTL.
 *
 * Real sources feed the durable log: new feedback reports, finished background
 * tasks, stored or deleted artifacts, changes in a watched workspace or sandbox
 * file, and newly promoted skills. Events carry a type, time, id, short
 * description and a small triage data object: no secrets, no feedback message,
 * no file content and no artifact content. A token sees its own events and the
 * shared system events; the operator sees all.
 *
 * - Webhook (`events/subscribe`, R94) is opt-in behind
 *   `AGENT_ENV_EVENTS_WEBHOOK_ENABLED=1`. It stores a subscription with a
 *   one-time secret, signs deliveries with Standard Webhooks and keeps
 *   subscriptions in the same events directory. When disabled the methods
 *   return a clear error and no delivery mode advertises `webhook`.
 * - `events/deliveries` (R97) lists the light delivery-attempt log per
 *   subscription (time, webhook-id, attempt, outcome/HTTP status, duration)
 *   with cursor, limit and outcome filter and token isolation.
 * - `events/replay` (R97) resends one event by webhook-id or a cursor range
 *   with a new webhook-id, the same light body, retry/timeout/SSRF limits and
 *   a per-token rate limit; replay attempts are logged with replay: true.
 * - `notifications/events/list_changed` (R97) is sent on open `events/stream`
 *   (SSE or stdio) of the same token when a webhook subscription is created,
 *   expires or is removed.
 */
import { createHash, randomBytes } from 'node:crypto'
import { lstat, readFile } from 'node:fs/promises'
import { resolveInsideReal } from './fsx.js'

import { ProtocolError, type ServerContext, type ServerExtension } from '@modelcontextprotocol/server'
import { z } from 'zod'

import { isModernRequest } from '../irreversible/mrtr.js'
import {
  EVENT_NAMES,
  decodeEventCursor,
  encodeEventCursor,
  eventArgumentsFilter,
  type EventAccess,
  type EventName,
  type EventRecord,
  type EventStore,
  type WatchSnapshot,
} from '../store/events.js'
import { EVENTS_EXTENSION_ID, eventsCapability, webhookDeliveryEnabled } from './server-identity.js'
import { WebhookError, type WebhookService } from '../store/webhooks.js'

export { EVENTS_EXTENSION_ID }
export const EVENTS_POLL_INTERVAL_MS = 5_000
export const EVENTS_STREAM_POLL_MS = 200
export const EVENTS_STREAM_HEARTBEAT_MS = 15_000
export const EVENTS_STREAM_TTL_MS = 300_000
export const EVENTS_MAX_STREAMS_PER_TOKEN = 3
export const EVENTS_MAX_STREAMS_TOTAL = 50
const EVENT_TYPE_PAGE_SIZE = 25

const emptyInputSchema = { type: 'object', properties: {}, additionalProperties: false } as const

export interface EventsExtensionDeps {
  access: () => EventAccess
  roots: { workspaceDir: string; sandboxDir: string }
  webhooks?: WebhookService
}

function eventTypes(): Array<Record<string, unknown>> {
  return [
    {
      name: 'feedback.created',
      title: 'Feedback report created',
      description: 'Fires when submit_feedback accepts a new report. The event has the report id, type and tool only; read the report with the console or the existing feedback query API.',
      delivery: webhookDeliveryEnabled() ? ['poll', 'stream', 'webhook'] : ['poll', 'stream'],
      inputSchema: {
        type: 'object',
        properties: {
          type: { type: 'string', description: 'Only reports of this feedback type.' },
          tool: { type: 'string', description: 'Only reports about this tool.' },
        },
        additionalProperties: false,
      },
      payloadSchema: {
        type: 'object',
        properties: {
          feedbackId: { type: 'string' },
          feedbackType: { type: 'string' },
          tool: { type: 'string' },
        },
        required: ['feedbackId', 'feedbackType'],
        additionalProperties: false,
      },
    },
    {
      name: 'task.finished',
      title: 'Background task finished',
      description: 'Fires when a durable task in the Tasks extension completes, fails or is cancelled. Read the full task with tasks/get.',
      delivery: webhookDeliveryEnabled() ? ['poll', 'stream', 'webhook'] : ['poll', 'stream'],
      inputSchema: {
        type: 'object',
        properties: {
          tool: { type: 'string', description: 'Only tasks of this tool.' },
          status: { type: 'string', enum: ['completed', 'failed', 'cancelled'], description: 'Only tasks with this final status.' },
        },
        additionalProperties: false,
      },
      payloadSchema: {
        type: 'object',
        properties: {
          taskId: { type: 'string' },
          tool: { type: 'string' },
          status: { type: 'string', enum: ['completed', 'failed', 'cancelled'] },
        },
        required: ['taskId', 'tool', 'status'],
        additionalProperties: false,
      },
    },
    {
      name: 'artifact.created',
      title: 'Large result artifact created',
      description: 'Fires when a large tool result is stored as an artifact (R86). Read it with resources/read on agentenv://artifacts/<id>/content or artifact_read.',
      delivery: webhookDeliveryEnabled() ? ['poll', 'stream', 'webhook'] : ['poll', 'stream'],
      inputSchema: {
        type: 'object',
        properties: {
          tool: { type: 'string', description: 'Only artifacts created by this tool.' },
        },
        additionalProperties: false,
      },
      payloadSchema: {
        type: 'object',
        properties: {
          artifactId: { type: 'string' },
          tool: { type: 'string' },
          totalBytes: { type: 'number' },
        },
        required: ['artifactId', 'tool'],
        additionalProperties: false,
      },
    },
    {
      name: 'artifact.deleted',
      title: 'Artifact deleted',
      description: 'Fires when an artifact is removed. Read the list with artifact_list.',
      delivery: webhookDeliveryEnabled() ? ['poll', 'stream', 'webhook'] : ['poll', 'stream'],
      inputSchema: {
        type: 'object',
        properties: {
          tool: { type: 'string', description: 'Only artifacts created by this tool.' },
        },
        additionalProperties: false,
      },
      payloadSchema: {
        type: 'object',
        properties: { artifactId: { type: 'string' } },
        required: ['artifactId'],
        additionalProperties: false,
      },
    },
    {
      name: 'file.changed',
      title: 'Watched file changed',
      description: 'Fires when a workspace or sandbox file changes between two polls of this event type with the same path and scope. The event has the path, change kind, size and a hash prefix only; read the file with fs_read.',
      delivery: webhookDeliveryEnabled() ? ['poll', 'stream', 'webhook'] : ['poll', 'stream'],
      inputSchema: {
        type: 'object',
        properties: {
          path: { type: 'string', description: 'Relative path inside the workspace or sandbox.' },
          scope: { type: 'string', enum: ['workspace', 'sandbox'], default: 'workspace' },
        },
        required: ['path'],
        additionalProperties: false,
      },
      payloadSchema: {
        type: 'object',
        properties: {
          path: { type: 'string' },
          scope: { type: 'string', enum: ['workspace', 'sandbox'] },
          change: { type: 'string', enum: ['created', 'modified', 'deleted'] },
          sizeBytes: { type: 'number' },
          sha256Prefix: { type: 'string' },
        },
        required: ['path', 'scope', 'change'],
        additionalProperties: false,
      },
    },
    {
      name: 'skill.promoted',
      title: 'Skill promoted',
      description: 'Fires when the skill gate promotes a skill. List published skills with skills/list and read one with resources/read on its skill:// URI.',
      delivery: webhookDeliveryEnabled() ? ['poll', 'stream', 'webhook'] : ['poll', 'stream'],
      inputSchema: emptyInputSchema,
      payloadSchema: {
        type: 'object',
        properties: { slug: { type: 'string' } },
        required: ['slug'],
        additionalProperties: false,
      },
    },
    // R402: out-of-band approval lifecycle. Events carry only ids, tool, status
    // and timestamps; arguments, digests, notes and secrets never enter them.
    {
      name: 'approval.requested',
      title: 'Out-of-band approval requested',
      description: 'Fires when an irreversible action asks for out-of-band operator approval. The event has the approval id, tool, status, requestedBy and expiry only; approve or reject it through the console API or the CLI.',
      delivery: webhookDeliveryEnabled() ? ['poll', 'stream', 'webhook'] : ['poll', 'stream'],
      inputSchema: {
        type: 'object',
        properties: {
          tool: { type: 'string', description: 'Only approvals for this tool.' },
          status: { type: 'string', enum: ['pending'], description: 'Only pending requests.' },
        },
        additionalProperties: false,
      },
      payloadSchema: {
        type: 'object',
        properties: {
          approvalId: { type: 'string' },
          tool: { type: 'string' },
          status: { type: 'string', enum: ['pending'] },
          requestedBy: { type: 'string' },
          expiresAt: { type: 'string' },
        },
        required: ['approvalId', 'tool', 'status'],
        additionalProperties: false,
      },
    },
    {
      name: 'approval.decided',
      title: 'Out-of-band approval decided',
      description: 'Fires when an operator approves or rejects an out-of-band approval request. The event has the approval id, tool, status and decidedAt only; arguments, digests, notes and secrets never enter it.',
      delivery: webhookDeliveryEnabled() ? ['poll', 'stream', 'webhook'] : ['poll', 'stream'],
      inputSchema: {
        type: 'object',
        properties: {
          tool: { type: 'string', description: 'Only approvals for this tool.' },
          status: { type: 'string', enum: ['approved', 'rejected'], description: 'Only approvals with this decision.' },
        },
        additionalProperties: false,
      },
      payloadSchema: {
        type: 'object',
        properties: {
          approvalId: { type: 'string' },
          tool: { type: 'string' },
          status: { type: 'string', enum: ['approved', 'rejected'] },
          decidedAt: { type: 'string' },
        },
        required: ['approvalId', 'tool', 'status'],
        additionalProperties: false,
      },
    },
    {
      name: 'approval.expired',
      title: 'Out-of-band approval expired',
      description: 'Fires when a pending out-of-band approval request expires without an operator decision. The event carries only the approval id, tool, status and expiry timestamp.',
      delivery: webhookDeliveryEnabled() ? ['poll', 'stream', 'webhook'] : ['poll', 'stream'],
      inputSchema: {
        type: 'object',
        properties: {
          tool: { type: 'string', description: 'Only approvals for this tool.' },
        },
        additionalProperties: false,
      },
      payloadSchema: {
        type: 'object',
        properties: {
          approvalId: { type: 'string' },
          tool: { type: 'string' },
          status: { type: 'string', enum: ['expired'] },
          expiresAt: { type: 'string' },
        },
        required: ['approvalId', 'tool', 'status'],
        additionalProperties: false,
      },
    },
    // R223 (G4): optional operator alert types, delivered through the same
    // signed webhook path and resource notifications. One event per threshold
    // crossing per budget window; SLO changes are aggregated into one event.
    {
      name: 'budget.warning',
      title: 'Per-token budget warning threshold crossed',
      description: 'Fires once per budget window when a token crosses the configured warning percentage. The data holds a short token label, period, usage, limits and the forecast at the current rate; never prompts, arguments or secrets.',
      delivery: webhookDeliveryEnabled() ? ['poll', 'stream', 'webhook'] : ['poll', 'stream'],
      inputSchema: {
        type: 'object',
        properties: {
          tokenRef: { type: 'string', description: 'Short derived token label (tok_<8 hex>).' },
          period: { type: 'string', enum: ['day', 'week', 'month'], description: 'Only budgets of this period.' },
        },
        additionalProperties: false,
      },
      payloadSchema: {
        type: 'object',
        properties: {
          tokenRef: { type: 'string' },
          period: { type: 'string', enum: ['day', 'week', 'month'] },
          mode: { type: 'string', enum: ['report', 'enforce'] },
          threshold: { type: 'string', enum: ['warning'] },
          state: { type: 'string' },
          usedTokens: { type: 'number' },
          limitTokens: { type: ['number', 'null'] },
          usedTokensPct: { type: ['number', 'null'] },
          usedUsd: { type: 'number' },
          limitUsd: { type: ['number', 'null'] },
          usedUsdPct: { type: ['number', 'null'] },
          warningPct: { type: 'number' },
          calls: { type: 'number' },
          windowStart: { type: 'string' },
          windowEnd: { type: 'string' },
          resetsAt: { type: 'string' },
          forecast: { type: 'object' },
        },
        required: ['tokenRef', 'period', 'threshold', 'state', 'forecast'],
        additionalProperties: false,
      },
    },
    {
      name: 'budget.exceeded',
      title: 'Per-token budget limit exceeded',
      description: 'Fires once per budget window when a token reaches or passes a configured limit. The data holds a short token label, period, usage, limits and the forecast; never prompts, arguments or secrets.',
      delivery: webhookDeliveryEnabled() ? ['poll', 'stream', 'webhook'] : ['poll', 'stream'],
      inputSchema: {
        type: 'object',
        properties: {
          tokenRef: { type: 'string', description: 'Short derived token label (tok_<8 hex>).' },
          period: { type: 'string', enum: ['day', 'week', 'month'], description: 'Only budgets of this period.' },
        },
        additionalProperties: false,
      },
      payloadSchema: {
        type: 'object',
        properties: {
          tokenRef: { type: 'string' },
          period: { type: 'string', enum: ['day', 'week', 'month'] },
          mode: { type: 'string', enum: ['report', 'enforce'] },
          threshold: { type: 'string', enum: ['exceeded'] },
          state: { type: 'string' },
          usedTokens: { type: 'number' },
          limitTokens: { type: ['number', 'null'] },
          usedTokensPct: { type: ['number', 'null'] },
          usedUsd: { type: 'number' },
          limitUsd: { type: ['number', 'null'] },
          usedUsdPct: { type: ['number', 'null'] },
          warningPct: { type: 'number' },
          calls: { type: 'number' },
          windowStart: { type: 'string' },
          windowEnd: { type: 'string' },
          resetsAt: { type: 'string' },
          forecast: { type: 'object' },
        },
        required: ['tokenRef', 'period', 'threshold', 'state', 'forecast'],
        additionalProperties: false,
      },
    },
    {
      name: 'slo.warning',
      title: 'SLO alert change (warning)',
      description: 'Fires when product SLO alerts change and the worst changed severity is warning. Changes are aggregated into one event with stable SLO_<METRIC>_<SEVERITY> codes and monitored values only.',
      delivery: webhookDeliveryEnabled() ? ['poll', 'stream', 'webhook'] : ['poll', 'stream'],
      inputSchema: {
        type: 'object',
        properties: {
          metric: { type: 'string', description: 'Only changes touching this metric id.' },
          code: { type: 'string', description: 'Only changes touching this alert code.' },
        },
        additionalProperties: false,
      },
      payloadSchema: {
        type: 'object',
        properties: {
          windowDays: { type: 'number' },
          changed: { type: 'number' },
          severity: { type: 'string', enum: ['warning'] },
          codes: { type: 'array', items: { type: 'string' } },
          metrics: { type: 'array', items: { type: 'string' } },
          details: { type: 'array', items: { type: 'string' } },
          active: { type: 'array', items: { type: 'string' } },
        },
        required: ['windowDays', 'changed', 'severity', 'codes', 'metrics'],
        additionalProperties: false,
      },
    },
    {
      name: 'slo.critical',
      title: 'SLO alert change (critical)',
      description: 'Fires when product SLO alerts change and at least one change is critical. Changes are aggregated into one event with stable SLO_<METRIC>_<SEVERITY> codes and monitored values only.',
      delivery: webhookDeliveryEnabled() ? ['poll', 'stream', 'webhook'] : ['poll', 'stream'],
      inputSchema: {
        type: 'object',
        properties: {
          metric: { type: 'string', description: 'Only changes touching this metric id.' },
          code: { type: 'string', description: 'Only changes touching this alert code.' },
        },
        additionalProperties: false,
      },
      payloadSchema: {
        type: 'object',
        properties: {
          windowDays: { type: 'number' },
          changed: { type: 'number' },
          severity: { type: 'string', enum: ['critical'] },
          codes: { type: 'array', items: { type: 'string' } },
          metrics: { type: 'array', items: { type: 'string' } },
          details: { type: 'array', items: { type: 'string' } },
          active: { type: 'array', items: { type: 'string' } },
        },
        required: ['windowDays', 'changed', 'severity', 'codes', 'metrics'],
        additionalProperties: false,
      },
    },
    {
      name: 'tool.alert',
      title: 'Per-tool anomaly alert',
      description: 'Fires when a tool crosses a per-tool anomaly rule (P99 latency regression, payload growth, timeout surge, call spike, error rate or P95 latency) and the rule is outside its cooldown or escalated in severity. Carries the tool name, rule, severity and monitored numbers only; never prompts, arguments, file paths or tokens.',
      delivery: webhookDeliveryEnabled() ? ['poll', 'stream', 'webhook'] : ['poll', 'stream'],
      inputSchema: {
        type: 'object',
        properties: {
          tool: { type: 'string', description: 'Only alerts for this tool name.' },
          rule: { type: 'string', description: 'Only alerts for this rule kind.' },
          severity: { type: 'string', enum: ['high', 'medium', 'low'], description: 'Only alerts of this severity.' },
        },
        additionalProperties: false,
      },
      payloadSchema: {
        type: 'object',
        properties: {
          tool: { type: 'string' },
          rule: { type: 'string' },
          severity: { type: 'string', enum: ['high', 'medium', 'low'] },
          windowMinutes: { type: 'number' },
          recent: { type: 'object' },
          baseline: { type: 'object' },
          ratio: { type: ['number', 'null'] },
          threshold: { type: ['number', 'null'] },
          firedAt: { type: 'string' },
        },
        required: ['tool', 'rule', 'severity', 'windowMinutes', 'firedAt'],
        additionalProperties: false,
      },
    },
    {
      name: 'tool.alert.resolved',
      title: 'Per-tool anomaly alert resolved',
      description: 'Fires once when a previously active per-tool anomaly rule stops crossing its threshold. Carries the tool name, rule and timestamps only.',
      delivery: webhookDeliveryEnabled() ? ['poll', 'stream', 'webhook'] : ['poll', 'stream'],
      inputSchema: {
        type: 'object',
        properties: {
          tool: { type: 'string', description: 'Only resolutions for this tool name.' },
          rule: { type: 'string', description: 'Only resolutions for this rule kind.' },
        },
        additionalProperties: false,
      },
      payloadSchema: {
        type: 'object',
        properties: {
          tool: { type: 'string' },
          rule: { type: 'string' },
          since: { type: 'string' },
          resolvedAt: { type: 'string' },
        },
        required: ['tool', 'rule', 'since', 'resolvedAt'],
        additionalProperties: false,
      },
    },
    {
      name: 'memory.changed',
      title: 'Memory note changed',
      description: 'Fires when memory_set creates or updates a note, memory_delete deletes one, or memory_consolidate applies a merge. The payload carries the memory key namespace profile, key and action only; the note value never enters an event.',
      delivery: webhookDeliveryEnabled() ? ['poll', 'stream', 'webhook'] : ['poll', 'stream'],
      inputSchema: {
        type: 'object',
        properties: {
          profile: { type: 'string', description: 'Only notes whose key namespace (parent path, or root) equals this profile.' },
          key: { type: 'string', description: 'Only changes to this exact memory key.' },
          action: { type: 'string', enum: ['created', 'updated', 'deleted', 'consolidated'], description: 'Only this kind of memory change.' },
        },
        additionalProperties: false,
      },
      payloadSchema: {
        type: 'object',
        properties: {
          profile: { type: 'string' },
          key: { type: 'string' },
          action: { type: 'string', enum: ['created', 'updated', 'deleted', 'consolidated'] },
          supersededCount: { type: 'number' },
        },
        required: ['profile', 'key', 'action'],
        additionalProperties: false,
      },
    },
    {
      name: 'observability.regression.opened',
      title: 'Regression reopened a task',
      description: 'Fires when the effect watch reopens a resolved or verified recommendation task because its post-evidence window is WORSE, the error pattern returned, or P95 latency regressed. Carries the task id, subject, trigger, window, counts and surface pin digest only.',
      delivery: webhookDeliveryEnabled() ? ['poll', 'stream', 'webhook'] : ['poll', 'stream'],
      inputSchema: {
        type: 'object',
        properties: {
          trigger: { type: 'string', enum: ['error_rate', 'pattern_recurrence', 'p95_latency'], description: 'Only regressions with this primary trigger.' },
          taskId: { type: 'string', description: 'Only regressions of this task.' },
        },
        additionalProperties: false,
      },
      payloadSchema: {
        type: 'object',
        properties: {
          taskId: { type: 'string' },
          subject: { type: 'string' },
          trigger: { type: 'string', enum: ['error_rate', 'pattern_recurrence', 'p95_latency'] },
          triggers: { type: 'string' },
          windowLabel: { type: ['string', 'null'] },
          calls: { type: 'number' },
          errors: { type: 'number' },
          surfaceDigest: { type: ['string', 'null'] },
          surfaceChanged: { type: ['boolean', 'null'] },
          measurementId: { type: 'string' },
          link: { type: 'string' },
        },
        required: ['taskId', 'subject', 'trigger', 'windowLabel', 'calls', 'errors', 'measurementId', 'link'],
        additionalProperties: false,
      },
    },
    {
      name: 'observability.sla.breached',
      title: 'Regression task breached SLA',
      description: 'Fires once per regression cycle when an open regressed recommendation task passes its queue SLA target without resolution. Carries task id, subject, trigger, due time, age, assignee, team and on-call label only.',
      delivery: webhookDeliveryEnabled() ? ['poll', 'stream', 'webhook'] : ['poll', 'stream'],
      inputSchema: {
        type: 'object',
        properties: {
          trigger: { type: 'string', enum: ['error_rate', 'pattern_recurrence', 'p95_latency'], description: 'Only tasks with this regression trigger.' },
          taskId: { type: 'string', description: 'Only the task with this id.' },
        },
        additionalProperties: false,
      },
      payloadSchema: {
        type: 'object',
        properties: {
          taskId: { type: 'string' },
          subject: { type: 'string' },
          subjectType: { type: 'string' },
          group: { type: 'string' },
          trigger: { type: ['string', 'null'] },
          regressedAt: { type: ['string', 'null'] },
          dueAt: { type: ['string', 'null'] },
          ageMinutes: { type: 'number' },
          targetMinutes: { type: 'number' },
          assignee: { type: ['string', 'null'] },
          team: { type: ['string', 'null'] },
          onCall: { type: ['string', 'null'] },
          escalationLevel: { type: 'number', enum: [1, 2] },
          escalationTarget: { type: ['string', 'null'] },
          secondLevelTarget: { type: ['string', 'null'] },
          routedBy: { type: ['string', 'null'] },
          link: { type: 'string' },
        },
        required: ['taskId', 'subject', 'ageMinutes', 'targetMinutes', 'link'],
        additionalProperties: false,
      },
    },
    {
      name: 'skills.sync.diff',
      title: 'Skill catalog changed after sync',
      description: 'Fires after an automatic or manual skill source refresh when listed skills were added, removed or changed against the previous cached catalog. The first sync is a baseline and does not emit. Carries source id, run id and bounded skill names only.',
      delivery: webhookDeliveryEnabled() ? ['poll', 'stream', 'webhook'] : ['poll', 'stream'],
      inputSchema: {
        type: 'object',
        properties: {
          sourceId: { type: 'string', description: 'Only diffs for this source.' },
          change: { type: 'string', enum: ['added', 'removed', 'changed'], description: 'Only diffs with at least one change of this kind.' },
        },
        additionalProperties: false,
      },
      payloadSchema: {
        type: 'object',
        properties: {
          runId: { type: 'string' },
          trigger: { type: 'string', enum: ['startup', 'interval', 'manual'] },
          sourceId: { type: 'string' },
          sourceKind: { type: 'string' },
          sourceLabel: { type: 'string' },
          baseline: { type: 'boolean' },
          added: { type: 'number' },
          removed: { type: 'number' },
          changed: { type: 'number' },
          addedSkills: { type: 'array', items: { type: 'string' } },
          removedSkills: { type: 'array', items: { type: 'string' } },
          changedSkills: { type: 'array', items: { type: 'string' } },
        },
        required: ['runId', 'trigger', 'sourceId', 'sourceKind', 'added', 'removed', 'changed'],
        additionalProperties: false,
      },
    },
    {
      name: 'observability.sla.escalated',
      title: 'Regression task escalated to second SLA level',
      description: 'Fires once per regression cycle after the configured delay past an SLA breach when the task is still open. Carries task id, subject, trigger, routed targets, team, on-call and age only.',
      delivery: webhookDeliveryEnabled() ? ['poll', 'stream', 'webhook'] : ['poll', 'stream'],
      inputSchema: {
        type: 'object',
        properties: {
          trigger: { type: 'string', enum: ['error_rate', 'pattern_recurrence', 'p95_latency'], description: 'Only tasks with this regression trigger.' },
          taskId: { type: 'string', description: 'Only the task with this id.' },
        },
        additionalProperties: false,
      },
      payloadSchema: {
        type: 'object',
        properties: {
          taskId: { type: 'string' },
          subject: { type: 'string' },
          subjectType: { type: 'string' },
          group: { type: 'string' },
          trigger: { type: ['string', 'null'] },
          level: { type: 'number', enum: [2] },
          target: { type: 'string' },
          escalationTarget: { type: 'string' },
          secondLevelTarget: { type: 'string' },
          routedBy: { type: 'string', enum: ['team', 'on-call', 'default', 'fallback'] },
          ageMinutes: { type: 'number' },
          secondLevelMinutes: { type: 'number' },
          assignee: { type: ['string', 'null'] },
          team: { type: ['string', 'null'] },
          onCall: { type: ['string', 'null'] },
          link: { type: 'string' },
        },
        required: ['taskId', 'subject', 'level', 'target', 'secondLevelMinutes', 'link'],
        additionalProperties: false,
      },
    },
    {
      name: 'observability.sla.digest',
      title: 'Daily SLA digest',
      description: 'Fires once per UTC day at the configured digest hour when at least one regression task is open, grouped by team/on-call route with counts and targets. Contains no free-form text.',
      delivery: webhookDeliveryEnabled() ? ['poll', 'stream', 'webhook'] : ['poll', 'stream'],
      inputSchema: {
        type: 'object',
        properties: {
          date: { type: 'string', description: 'Only the digest for this UTC date (YYYY-MM-DD).' },
          team: { type: 'string', description: 'Only digests with this team in a group.' },
        },
        additionalProperties: false,
      },
      payloadSchema: {
        type: 'object',
        properties: {
          date: { type: 'string' },
          generatedAt: { type: 'string' },
          targetMinutes: { type: 'number' },
          openRegressions: { type: 'number' },
          breached: { type: 'number' },
          secondLevel: { type: 'number' },
          groups: {
            type: 'array',
            items: {
              type: 'object',
              properties: {
                key: { type: 'string' },
                team: { type: ['string', 'null'] },
                onCall: { type: ['string', 'null'] },
                level1Target: { type: 'string' },
                level2Target: { type: 'string' },
                routedBy: { type: 'string' },
                open: { type: 'number' },
                breached: { type: 'number' },
                atRisk: { type: 'number' },
                secondLevel: { type: 'number' },
                oldestAgeMinutes: { type: 'number' },
              },
              required: ['key', 'level1Target', 'level2Target', 'routedBy', 'open', 'breached', 'atRisk', 'secondLevel', 'oldestAgeMinutes'],
              additionalProperties: false,
            },
          },
        },
        required: ['date', 'generatedAt', 'targetMinutes', 'openRegressions', 'breached', 'secondLevel', 'groups'],
        additionalProperties: false,
      },
    },
    {
      name: 'observability.effectiveness.decline',
      title: 'Recommendation effectiveness declined',
      description: 'Fires once per UTC day when the recommendation effectiveness alert is active: recent 7 days are at least 15 points below the previous 7 days with at least 5 recommendations in each window and 3 consecutive declining days. The event carries aggregate percentages, counts and the reason only.',
      delivery: webhookDeliveryEnabled() ? ['poll', 'stream', 'webhook'] : ['poll', 'stream'],
      inputSchema: {
        type: 'object',
        properties: {
          reason: { type: 'string', description: 'Only decline alerts with this reason.' },
          date: { type: 'string', description: 'Only the alert for this UTC date (YYYY-MM-DD).' },
        },
        additionalProperties: false,
      },
      payloadSchema: {
        type: 'object',
        properties: {
          date: { type: 'string' },
          reason: { type: 'string', enum: ['sustained_decline'] },
          recentEffectiveRatePct: { type: 'number' },
          previousEffectiveRatePct: { type: 'number' },
          dropPct: { type: 'number' },
          consecutiveDecliningDays: { type: 'number' },
          recentRecommendations: { type: 'number' },
          previousRecommendations: { type: 'number' },
          detail: { type: 'string' },
        },
        required: ['date', 'reason', 'dropPct'],
        additionalProperties: false,
      },
    },
    {
      name: 'observability.osiris.task.stalled',
      title: 'osiris task stalled before verification',
      description: 'Fires when an accepted or resolved osiris_* task stays without verification past AGENT_ENV_OSIRIS_STALL_MS. At most one event per task, status and UTC day is recorded.',
      delivery: webhookDeliveryEnabled() ? ['poll', 'stream', 'webhook'] : ['poll', 'stream'],
      inputSchema: {
        type: 'object',
        properties: {
          taskId: { type: 'string', description: 'Only events for this task id.' },
          status: { type: 'string', description: 'Only events for this task status.' },
          date: { type: 'string', description: 'Only events for this UTC date (YYYY-MM-DD).' },
        },
        additionalProperties: false,
      },
      payloadSchema: {
        type: 'object',
        properties: {
          date: { type: 'string' },
          taskId: { type: 'string' },
          recommendationId: { type: 'string' },
          kind: { type: 'string' },
          subject: { type: 'string' },
          status: { type: 'string' },
          ageMinutes: { type: 'number' },
          stalledForMinutes: { type: 'number' },
          thresholdMinutes: { type: 'number' },
          link: { type: 'string' },
        },
        required: ['date', 'taskId', 'status', 'ageMinutes', 'thresholdMinutes'],
        additionalProperties: false,
      },
    }
  ]
}

function isEventName(value: unknown): value is EventName {
  return typeof value === 'string' && (EVENT_NAMES as readonly string[]).includes(value)
}

const listParamsSchema = z.object({
  cursor: z.string().max(500).optional(),
  limit: z.number().int().min(1).max(EVENT_TYPE_PAGE_SIZE).optional(),
})

const pollParamsSchema = z.object({
  name: z.string().min(1).max(120),
  arguments: z.record(z.string(), z.unknown()).optional(),
  cursor: z.string().max(500).nullable().optional(),
  maxEvents: z.number().int().min(1).max(100).optional(),
  since: z.string().max(80).optional(),
})

const draftDeliverySchema = z.object({
  mode: z.literal('webhook'),
  url: z.string().min(1).max(2048),
  secret: z.string().min(1).max(256),
})

const legacySubscribeParamsSchema = z.object({
  name: z.string().min(1).max(120),
  url: z.string().min(1).max(2048),
  arguments: z.record(z.string(), z.unknown()).optional(),
  ttlMs: z.number().int().min(100).max(7 * 24 * 3600_000).optional(),
  verify: z.boolean().optional(),
})

const draftSubscribeParamsSchema = z.object({
  name: z.string().min(1).max(120),
  arguments: z.record(z.string(), z.unknown()).optional(),
  cursor: z.string().max(500).nullable().optional(),
  ttlMs: z.number().int().min(100).max(7 * 24 * 3600_000).optional(),
  delivery: draftDeliverySchema,
})

const subscribeParamsSchema = z.union([draftSubscribeParamsSchema, legacySubscribeParamsSchema])

const draftUnsubscribeDeliverySchema = z.object({
  mode: z.literal('webhook'),
  url: z.string().min(1).max(2048),
})

const unsubscribeParamsSchema = z.union([
  z.object({
    name: z.string().min(1).max(120),
    arguments: z.record(z.string(), z.unknown()).optional(),
    delivery: draftUnsubscribeDeliverySchema,
  }),
  z.object({
    id: z.string().min(1).max(120),
  }),
])

const subscriptionsParamsSchema = z.object({})

const deliveriesParamsSchema = z.object({
  subscriptionId: z.string().min(1).max(120).optional(),
  cursor: z.string().max(500).nullable().optional(),
  limit: z.number().int().min(1).max(100).optional(),
  outcome: z.string().min(1).max(80).optional(),
  result: z.string().min(1).max(80).optional(),
})

const replayParamsSchema = z.object({
  subscriptionId: z.string().min(1).max(120),
  webhookId: z.string().min(1).max(200).optional(),
  cursor: z.string().max(500).optional(),
  limit: z.number().int().min(1).max(10).optional(),
})

const streamParamsSchema = z.object({
  name: z.string().min(1).max(120),
  arguments: z.record(z.string(), z.unknown()).optional(),
  cursor: z.string().max(500).nullable().optional(),
  since: z.string().max(80).optional(),
  maxAgeMs: z.number().int().min(100).max(3_600_000).optional(),
  heartbeatMs: z.number().int().min(50).max(60_000).optional(),
})

function envPositive(name: string, fallback: number): number {
  const parsed = Number.parseInt(process.env[name] ?? '', 10)
  return Number.isFinite(parsed) && parsed > 0 ? parsed : fallback
}

function abortableSleep(ms: number, signal: AbortSignal): Promise<void> {
  if (signal.aborted) return Promise.resolve()
  return new Promise((resolveSleep) => {
    const timer = setTimeout(() => {
      signal.removeEventListener('abort', onAbort)
      resolveSleep()
    }, ms)
    const onAbort = (): void => {
      clearTimeout(timer)
      resolveSleep()
    }
    signal.addEventListener('abort', onAbort, { once: true })
  })
}

function subscriptionMeta(subscriptionId: string): Record<string, string> {
  return { 'io.modelcontextprotocol/subscriptionId': subscriptionId }
}

function argumentString(args: Record<string, unknown>, key: string): string | undefined {
  const value = args[key]
  return typeof value === 'string' && value.trim() !== '' ? value.trim() : undefined
}

function occurrence(event: EventRecord): Record<string, unknown> {
  return {
    eventId: event.id,
    name: event.name,
    timestamp: event.ts,
    description: event.description,
    data: event.data,
    cursor: encodeEventCursor(event.seq),
  }
}

async function snapshotFile(root: string, relPath: string): Promise<WatchSnapshot | null> {
  if (!relPath || relPath.includes('\0') || relPath.length > 400) return null
  let target: string
  try {
    target = await resolveInsideReal(root, relPath)
  } catch {
    return null
  }
  try {
    const stat = await lstat(target)
    if (!stat.isFile() || stat.isSymbolicLink()) return null
    const bytes = await readFile(target)
    return {
      exists: true,
      sizeBytes: bytes.byteLength,
      sha256Prefix: createHash('sha256').update(bytes).digest('hex').slice(0, 16),
    }
  } catch (error) {
    const code = (error as NodeJS.ErrnoException)?.code
    if (code === 'ENOENT' || code === 'ENOTDIR') return { exists: false, sizeBytes: 0, sha256Prefix: '' }
    return null
  }
}

function watchKey(access: EventAccess, scope: string, path: string): string {
  return `${access.ownerId ?? 'operator'}|${scope}|${path}`
}

function argumentsFilter(name: EventName, args: Record<string, unknown>): (event: EventRecord) => boolean {
  return eventArgumentsFilter(name, args)
}

/** The Events extension passed to `new McpServer(..., { extensions })`. */
export function createEventsExtension(store: EventStore, deps: EventsExtensionDeps): ServerExtension {
  return {
    id: EVENTS_EXTENSION_ID,
    setup(ctx) {
      const capability = eventsCapability()
      ctx.capability({ delivery: capability.delivery, methods: capability.methods })
      const guard = (context: ServerContext): void => {
        if (!isModernRequest(context)) {
          throw new ProtocolError(-32601, 'events/* belongs to the 2026-07-28 revision; this request is on the 2025 era.')
        }
      }

      ctx.setRequestHandler('events/list', { params: listParamsSchema }, async (params, context) => {
        guard(context)
        const rawCursor = (params as { cursor?: string }).cursor
        const offset = rawCursor === undefined ? 0 : Number.parseInt(rawCursor, 10)
        if (!Number.isInteger(offset) || offset < 0 || (rawCursor !== undefined && String(offset) !== rawCursor)) {
          throw new ProtocolError(-32602, 'Invalid events/list cursor. Omit cursor to start from the first page.')
        }
        const limit = (params as { limit?: number }).limit ?? EVENT_TYPE_PAGE_SIZE
        const all = eventTypes()
        const page = all.slice(offset, offset + limit)
        const next = offset + limit < all.length ? String(offset + limit) : undefined
        return {
          resultType: 'complete',
          events: page,
          ...(next ? { nextCursor: next } : {}),
          deliveryModes: webhookDeliveryEnabled() ? ['poll', 'stream', 'webhook'] : ['poll', 'stream'],
          bufferTtlMs: store.ttlMs,
          maxEvents: store.maxEntries,
          maxBytes: store.maxBytes,
        }
      })

      ctx.setRequestHandler('events/poll', { params: pollParamsSchema }, async (rawParams, context) => {
        guard(context)
        const params = rawParams as z.infer<typeof pollParamsSchema>
        if (!isEventName(params.name)) {
          throw new ProtocolError(-32602, `Unknown event type "${params.name}". Call events/list to see the event types.`, {
            available: [...EVENT_NAMES],
          })
        }
        const name = params.name
        const args = (params.arguments ?? {}) as Record<string, unknown>
        const access = deps.access()
        const cursor = params.cursor ?? null
        if (cursor !== null && decodeEventCursor(cursor) === null) {
          throw new ProtocolError(-32602, 'Invalid events/poll cursor. Pass the cursor from the last result or null to start from now.')
        }
        let since = params.since
        if (since !== undefined && !Number.isFinite(Date.parse(since))) {
          throw new ProtocolError(-32602, 'Invalid since timestamp. Use an ISO 8601 time, or omit it.')
        }
        // Observed file: the first poll with cursor null stores a baseline and
        // returns no event; a later poll records a change with only metadata.
        if (name === 'file.changed') {
          const path = argumentString(args, 'path')
          const scope = argumentString(args, 'scope') ?? 'workspace'
          if (!path) throw new ProtocolError(-32602, 'file.changed needs arguments.path: a relative path in the workspace or sandbox.')
          if (scope !== 'workspace' && scope !== 'sandbox') {
            throw new ProtocolError(-32602, 'file.changed arguments.scope must be "workspace" or "sandbox".')
          }
          const root = scope === 'sandbox' ? deps.roots.sandboxDir : deps.roots.workspaceDir
          const current = await snapshotFile(root, path)
          if (!current) throw new ProtocolError(-32602, 'file.changed path must name a regular file inside the workspace or sandbox.')
          const key = watchKey(access, scope, path)
          const previous = await store.getWatch(key)
          if (cursor === null) {
            await store.setWatch(key, current)
            const fresh = await store.latestCursor()
            const warnings = store.warnings().map((item) => item.message)
            return {
              resultType: 'complete',
              events: [],
              cursor: fresh,
              hasMore: false,
              truncated: false,
              droppedEvents: 0,
              droppedBytes: 0,
              dropped: { events: 0, bytes: 0, reason: null },
              gap: null,
              warning: warnings[0] ?? null,
              warnings,
              nextPollMs: EVENTS_POLL_INTERVAL_MS,
            }
          }
          if (previous && (previous.exists !== current.exists || previous.sha256Prefix !== current.sha256Prefix)) {
            const change = !previous.exists && current.exists ? 'created' : previous.exists && !current.exists ? 'deleted' : 'modified'
            await store.record({
              name: 'file.changed',
              ownerId: access.ownerId ?? null,
              data: {
                path,
                scope,
                change,
                sizeBytes: current.sizeBytes,
                sha256Prefix: current.sha256Prefix,
              },
            })
          }
          await store.setWatch(key, current)
          since = undefined
        }
        const limit = params.maxEvents ?? 20
        const page = await store.list({
          access,
          name,
          ...(cursor !== null ? { cursor } : {}),
          ...(cursor === null ? { cursor: null } : {}),
          ...(since !== undefined ? { since } : {}),
          limit,
          filter: name === 'file.changed'
            ? (event) => event.data.path === argumentString(args, 'path') &&
              event.data.scope === (argumentString(args, 'scope') ?? 'workspace')
            : argumentsFilter(name, args),
        })
        return {
          resultType: 'complete',
          events: page.events.map(occurrence),
          cursor: page.cursor,
          hasMore: page.hasMore,
          truncated: page.truncated,
          droppedEvents: page.droppedEvents,
          droppedBytes: page.droppedBytes,
          dropped: page.dropped,
          gap: page.gap,
          warning: page.warning,
          warnings: page.warnings,
          retention: page.retention,
          nextPollMs: page.hasMore ? 0 : EVENTS_POLL_INTERVAL_MS,
        }
      })

      const webhookReply = async <T>(operation: () => Promise<T>): Promise<T> => {
        try {
          return await operation()
        } catch (error) {
          if (error instanceof WebhookError) throw new ProtocolError(error.code, error.message, error.data)
          throw error
        }
      }

      ctx.setRequestHandler('events/subscribe', { params: subscribeParamsSchema }, async (rawParams, context) => {
        guard(context)
        const params = rawParams as z.infer<typeof subscribeParamsSchema>
        if (!isEventName(params.name)) {
          throw new ProtocolError(-32602, `Unknown event type "${params.name}". Call events/list to see the event types.`, {
            available: [...EVENT_NAMES],
          })
        }
        if (!deps.webhooks) {
          throw new ProtocolError(-32000, 'Webhook delivery is disabled. Set AGENT_ENV_EVENTS_WEBHOOK_ENABLED=1 to enable events/subscribe.', {
            hint: 'Set AGENT_ENV_EVENTS_WEBHOOK_ENABLED=1, or use events/poll or events/stream.',
          })
        }
        if ('delivery' in params) {
          const result = await webhookReply(() => deps.webhooks!.subscribeDraft({
            access: deps.access(),
            name: params.name as EventName,
            url: params.delivery.url,
            secret: params.delivery.secret,
            ...(params.arguments ? { arguments: params.arguments } : {}),
            ...(params.cursor !== undefined ? { cursor: params.cursor } : {}),
            ...(params.ttlMs !== undefined ? { ttlMs: params.ttlMs } : {}),
          }))
          return { resultType: 'complete', ...result }
        }
        const result = await webhookReply(() => deps.webhooks!.subscribe({
          access: deps.access(),
          name: params.name as EventName,
          url: params.url,
          ...(params.arguments ? { arguments: params.arguments } : {}),
          ...(params.ttlMs !== undefined ? { ttlMs: params.ttlMs } : {}),
          ...(params.verify !== undefined ? { verify: params.verify } : {}),
        }))
        return { resultType: 'complete', subscription: result.subscription, secret: result.secret }
      })

      ctx.setRequestHandler('events/unsubscribe', { params: unsubscribeParamsSchema }, async (rawParams, context) => {
        guard(context)
        const params = rawParams as z.infer<typeof unsubscribeParamsSchema>
        if (!deps.webhooks) {
          throw new ProtocolError(-32000, 'Webhook delivery is disabled. Set AGENT_ENV_EVENTS_WEBHOOK_ENABLED=1 to enable events/unsubscribe.', {
            hint: 'Set AGENT_ENV_EVENTS_WEBHOOK_ENABLED=1, or use events/poll or events/stream.',
          })
        }
        if ('delivery' in params) {
          if (!isEventName(params.name)) {
            throw new ProtocolError(-32602, `Unknown event type "${params.name}". Call events/list to see the event types.`, {
              available: [...EVENT_NAMES],
            })
          }
          const result = await webhookReply(() => deps.webhooks!.unsubscribeBySelector(deps.access(), {
            name: params.name as EventName,
            ...(params.arguments ? { arguments: params.arguments } : {}),
            url: params.delivery.url,
          }))
          return { resultType: 'complete', ...result }
        }
        const removed = await webhookReply(() => deps.webhooks!.unsubscribe(deps.access(), params.id))
        if (!removed) {
          throw new ProtocolError(-32602, `Unknown webhook subscription "${params.id}".`, {
            hint: 'Call events/subscriptions to list subscriptions visible to this token.',
          })
        }
        return { resultType: 'complete', id: params.id, removed: true }
      })

      ctx.setRequestHandler('events/subscriptions', { params: subscriptionsParamsSchema }, async (_params, context) => {
        guard(context)
        if (!deps.webhooks) {
          throw new ProtocolError(-32000, 'Webhook delivery is disabled. Set AGENT_ENV_EVENTS_WEBHOOK_ENABLED=1 to enable events/subscriptions.', {
            hint: 'Set AGENT_ENV_EVENTS_WEBHOOK_ENABLED=1, or use events/poll or events/stream.',
          })
        }
        const subscriptions = await webhookReply(() => deps.webhooks!.list(deps.access()))
        return { resultType: 'complete', subscriptions }
      })

      ctx.setRequestHandler('events/deliveries', { params: deliveriesParamsSchema }, async (rawParams, context) => {
        guard(context)
        const params = rawParams as z.infer<typeof deliveriesParamsSchema>
        if (!deps.webhooks) {
          throw new ProtocolError(-32000, 'Webhook delivery is disabled. Set AGENT_ENV_EVENTS_WEBHOOK_ENABLED=1 to enable events/deliveries.', {
            hint: 'Set AGENT_ENV_EVENTS_WEBHOOK_ENABLED=1, or use events/poll or events/stream.',
          })
        }
        const page = await webhookReply(() => deps.webhooks!.listDeliveries({
          access: deps.access(),
          ...(params.subscriptionId !== undefined ? { subscriptionId: params.subscriptionId } : {}),
          ...(params.cursor !== undefined ? { cursor: params.cursor } : {}),
          ...(params.limit !== undefined ? { limit: params.limit } : {}),
          ...(params.outcome !== undefined ? { outcome: params.outcome } : {}),
          ...(params.result !== undefined ? { result: params.result } : {}),
        }))
        return { resultType: 'complete', ...page }
      })

      ctx.setRequestHandler('events/replay', { params: replayParamsSchema }, async (rawParams, context) => {
        guard(context)
        const params = rawParams as z.infer<typeof replayParamsSchema>
        if (!deps.webhooks) {
          throw new ProtocolError(-32000, 'Webhook delivery is disabled. Set AGENT_ENV_EVENTS_WEBHOOK_ENABLED=1 to enable events/replay.', {
            hint: 'Set AGENT_ENV_EVENTS_WEBHOOK_ENABLED=1, or use events/poll or events/stream.',
          })
        }
        const result = await webhookReply(() => deps.webhooks!.replay({
          access: deps.access(),
          subscriptionId: params.subscriptionId,
          ...(params.webhookId !== undefined ? { webhookId: params.webhookId } : {}),
          ...(params.cursor !== undefined ? { cursor: params.cursor } : {}),
          ...(params.limit !== undefined ? { limit: params.limit } : {}),
        }))
        return { resultType: 'complete', ...result }
      })

      ctx.setRequestHandler('events/stream', { params: streamParamsSchema }, async (rawParams, context) => {
        guard(context)
        const params = rawParams as z.infer<typeof streamParamsSchema>
        if (!isEventName(params.name)) {
          throw new ProtocolError(-32602, `Unknown event type "${params.name}". Call events/list to see the event types.`, {
            available: [...EVENT_NAMES],
          })
        }
        const name = params.name
        const args = (params.arguments ?? {}) as Record<string, unknown>
        const access = deps.access()
        const streamOwnerId = access.ownerId ?? 'operator'
        const ownerKey = streamOwnerId
        const maxPerToken = envPositive('AGENT_ENV_EVENTS_MAX_STREAMS_PER_TOKEN', EVENTS_MAX_STREAMS_PER_TOKEN)
        const maxTotal = envPositive('AGENT_ENV_EVENTS_MAX_STREAMS', EVENTS_MAX_STREAMS_TOTAL)
        const slot = store.tryAcquireStream(ownerKey, maxPerToken, maxTotal)
        if (!slot.ok) {
          throw new ProtocolError(
            -32000,
            slot.reason === 'token'
              ? `Too many open event streams for this token (limit ${slot.limit}). Close one stream or use events/poll.`
              : `Too many open event streams on this server (limit ${slot.limit}). Close one stream or use events/poll.`,
            { limit: slot.limit, reason: slot.reason, hint: 'Close an open events/stream request, or use events/poll.' },
          )
        }
        const subscriptionId = `sub_${randomBytes(6).toString('hex')}`
        const meta = subscriptionMeta(subscriptionId)
        const heartbeatMs = Math.min(Math.max(params.heartbeatMs ?? envPositive('AGENT_ENV_EVENTS_HEARTBEAT_MS', EVENTS_STREAM_HEARTBEAT_MS), 50), 60_000)
        const maxAgeMs = Math.min(Math.max(params.maxAgeMs ?? envPositive('AGENT_ENV_EVENTS_STREAM_TTL_MS', EVENTS_STREAM_TTL_MS), 100), 3_600_000)
        const pollMs = Math.min(Math.max(envPositive('AGENT_ENV_EVENTS_STREAM_POLL_MS', EVENTS_STREAM_POLL_MS), 20), 5_000)
        const signal = context.mcpReq.signal
        let stopListChanged: (() => void) | null = null
        const notify = async (method: string, notificationParams: Record<string, unknown>): Promise<void> => {
          if (signal.aborted) return
          try {
            await context.mcpReq.notify({ method, params: notificationParams } as never)
          } catch {
            // A closed stream cannot receive more frames.
          }
        }
        try {
          const headerCursor = context.http?.req?.headers.get('last-event-id')?.trim() || null
          const requestedCursor = params.cursor !== undefined && params.cursor !== null
            ? params.cursor
            : headerCursor
          if (requestedCursor !== null && decodeEventCursor(requestedCursor) === null) {
            throw new ProtocolError(-32602, 'Invalid events/stream cursor. Pass the cursor from the last result, Last-Event-ID, or null to start from now.')
          }
          if (params.since !== undefined && !Number.isFinite(Date.parse(params.since))) {
            throw new ProtocolError(-32602, 'Invalid since timestamp. Use an ISO 8601 time, or omit it.')
          }
          let since = params.since
          let filePath: string | undefined
          let fileScope: string | undefined
          if (name === 'file.changed') {
            filePath = argumentString(args, 'path')
            fileScope = argumentString(args, 'scope') ?? 'workspace'
            if (!filePath) throw new ProtocolError(-32602, 'file.changed needs arguments.path: a relative path in the workspace or sandbox.')
            if (fileScope !== 'workspace' && fileScope !== 'sandbox') {
              throw new ProtocolError(-32602, 'file.changed arguments.scope must be "workspace" or "sandbox".')
            }
            const root = fileScope === 'sandbox' ? deps.roots.sandboxDir : deps.roots.workspaceDir
            const current = await snapshotFile(root, filePath)
            if (!current) throw new ProtocolError(-32602, 'file.changed path must name a regular file inside the workspace or sandbox.')
            const key = watchKey(access, fileScope, filePath)
            const previous = await store.getWatch(key)
            if (requestedCursor === null) {
              await store.setWatch(key, current)
            } else if (previous && (previous.exists !== current.exists || previous.sha256Prefix !== current.sha256Prefix)) {
              const change = !previous.exists && current.exists ? 'created' : previous.exists && !current.exists ? 'deleted' : 'modified'
              await store.record({
                name: 'file.changed',
                ownerId: access.ownerId ?? null,
                data: { path: filePath, scope: fileScope, change, sizeBytes: current.sizeBytes, sha256Prefix: current.sha256Prefix },
              })
            }
            await store.setWatch(key, current)
            since = undefined
          }
          const filter = name === 'file.changed'
            ? (event: EventRecord) => event.data.path === filePath && event.data.scope === fileScope
            : argumentsFilter(name, args)
          const startCursor = requestedCursor !== null
            ? requestedCursor
            : since !== undefined
              ? encodeEventCursor(0)
              : await store.latestCursor()
          let currentCursor = startCursor
          stopListChanged = store.onListChanged((ownerId, change) => {
            if (ownerId !== streamOwnerId) return
            if (signal.aborted) return
            void notify('notifications/events/list_changed', {
              reason: change.reason,
              subscriptionId: change.subscriptionId,
              name: change.name,
              cursor: currentCursor,
              _meta: meta,
            })
          })
          const firstPage = await store.list({
            access,
            name,
            cursor: startCursor,
            ...(since !== undefined ? { since } : {}),
            limit: 100,
            filter,
          })
          await notify('notifications/events/active', {
            cursor: startCursor,
            truncated: firstPage.truncated,
            droppedEvents: firstPage.droppedEvents,
            droppedBytes: firstPage.droppedBytes,
            gap: firstPage.gap,
            warnings: firstPage.warnings,
            heartbeatMs,
            _meta: meta,
          })
          let lastFrameAt = Date.now()
          const deadline = lastFrameAt + maxAgeMs
          const sendEvents = async (events: EventRecord[]): Promise<void> => {
            for (const event of events) {
              if (signal.aborted) return
              await notify('notifications/events/event', { ...occurrence(event), _meta: meta })
              lastFrameAt = Date.now()
            }
          }
          let page = firstPage
          for (;;) {
            await sendEvents(page.events)
            currentCursor = page.cursor
            if (!page.hasMore) break
            if (signal.aborted) break
            page = await store.list({ access, name, cursor: currentCursor, ...(since !== undefined ? { since } : {}), limit: 100, filter })
          }
          let endedReason: string | null = null
          while (!signal.aborted) {
            const now = Date.now()
            if (now >= deadline) {
              endedReason = 'ttl'
              break
            }
            if (name === 'file.changed' && filePath && fileScope) {
              const root = fileScope === 'sandbox' ? deps.roots.sandboxDir : deps.roots.workspaceDir
              const current = await snapshotFile(root, filePath)
              if (current) {
                const key = watchKey(access, fileScope, filePath)
                const previous = await store.getWatch(key)
                if (previous && (previous.exists !== current.exists || previous.sha256Prefix !== current.sha256Prefix)) {
                  const change = !previous.exists && current.exists ? 'created' : previous.exists && !current.exists ? 'deleted' : 'modified'
                  await store.record({
                    name: 'file.changed',
                    ownerId: access.ownerId ?? null,
                    data: { path: filePath, scope: fileScope, change, sizeBytes: current.sizeBytes, sha256Prefix: current.sha256Prefix },
                  })
                }
                await store.setWatch(key, current)
              }
            }
            const live = await store.list({
              access,
              name,
              cursor: currentCursor,
              ...(since !== undefined ? { since } : {}),
              limit: 100,
              filter,
            })
            if (live.truncated) {
              await notify('notifications/events/active', {
                cursor: currentCursor,
                truncated: true,
                droppedEvents: live.droppedEvents,
                droppedBytes: live.droppedBytes,
                gap: live.gap,
                warnings: live.warnings,
                heartbeatMs,
                _meta: meta,
              })
              lastFrameAt = Date.now()
            }
            if (live.events.length > 0) {
              await sendEvents(live.events)
              currentCursor = live.cursor
            } else if (live.cursor !== currentCursor) {
              currentCursor = live.cursor
            }
            if (Date.now() - lastFrameAt >= heartbeatMs) {
              await notify('notifications/events/heartbeat', { cursor: currentCursor, _meta: meta })
              lastFrameAt = Date.now()
            }
            // Wait one poll or heartbeat interval for the Events extension stream.
            await abortableSleep(Math.min(pollMs, Math.max(1, deadline - Date.now())), signal)
          }
          if (endedReason !== null && !signal.aborted) {
            await notify('notifications/events/end', { reason: endedReason, cursor: currentCursor, _meta: meta })
          }
          return { resultType: 'complete', cursor: currentCursor, ...(endedReason ? { reason: endedReason } : {}) }
        } finally {
          stopListChanged?.()
          store.releaseStream(ownerKey)
        }
      })
    },
  }
}
