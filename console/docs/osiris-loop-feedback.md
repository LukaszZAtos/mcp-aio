# Osiris loop feedback envelope (R547)

The console accepts the osiris-lite loop envelope on the existing
`POST /api/observability/feedback` route, beside the old report. The contract is the osiris-lite integration document `mcp-aio-feedback.md` in the
osiris-lite repository. No new route and no new MCP tool are added.

## Request

- **Auth:** same as before, `traces:read` scope (or `admin`), owner-scoped.
- **Size:** the existing 262,144-byte report limit applies.
- **Old report:** a body without `schema` and `loop` takes the unchanged old
  path: validation, 201 response, `accepted`, `report` and `feedback` fields are
  exactly as in R520/R521.
- **Loop envelope:** a body with `schema` or `loop` takes the loop path:

```json
{
  "schema": "osiris.mcp-aio.loop-feedback/v1",
  "source": "osiris-lite",
  "generated_at": "2026-12-27T16:40:00.000Z",
  "summary": { "call_count": 1, "ok_count": 1, "error_count": 0, "error_codes": {} },
  "calls": [
    { "tool": "tools/list", "duration_ms": 42, "result": "OK", "error": null, "response_bytes": 512, "timestamp": "2026-12-27T16:40:00.000Z" }
  ],
  "loop": {
    "loop_id": "osiris-r54-contract-example",
    "round": "R54",
    "task_id": "r54-contract-example",
    "workspace_id": "default",
    "started_at": "2026-12-27T16:39:58.000Z",
    "finished_at": "2026-12-27T16:40:00.000Z",
    "duration_ms": 2000,
    "status": "DEGRADED",
    "cost_usd": null,
    "cost_status": "not_measured",
    "errors": [{ "code": "MCP_AIO_TOOL_ERROR", "phase": "tool_call", "count": 1, "fatal": false }],
    "paths": [
      { "name": "tools_list", "status": "PASS", "evidence": "src/test.ts" },
      { "name": "gateway_scan", "status": "FAIL", "evidence": "src/test.ts" }
    ]
  }
}
```

Validation mirrors the Osiris contract:

| Field | Rule |
| --- | --- |
| `schema` | must be `osiris.mcp-aio.loop-feedback/v1` |
| `source` | same 1–64 character rule as the old report |
| `generated_at`, `started_at`, `finished_at` | ISO 8601 UTC; `finished_at >= started_at` |
| `summary` | non-negative integers `call_count`, `ok_count`, `error_count`; `error_codes` maps codes to non-negative integers; `call_count === calls.length` |
| `calls` | at most 500 entries; `tool` 1–120, `duration_ms >= 0`, `result` `OK`/`ERROR`, `error` is `null` for `OK` or a 1–64 character code for `ERROR`, `response_bytes >= 0`, `timestamp` ISO 8601 UTC |
| `loop.loop_id`, `loop.task_id`, `loop.workspace_id` | 1–128 characters |
| `loop.round` | 1–16 characters |
| `loop.duration_ms` | number >= 0 |
| `loop.status` | `OK`, `DEGRADED` or `ERROR` |
| `loop.cost_status`, `loop.cost_usd` | `measured` requires a number >= 0; `not_measured` requires `null` |
| `loop.errors[]` | `{ code 1–64, phase 1–64, count int >= 0, fatal boolean }` |
| `loop.paths[]` | `{ name 1–200, status PASS|FAIL|SKIPPED, evidence 1–256 }` |

## Responses

### Bad schema

Any other `schema` value (or a body with `loop` but no `schema`) is an explicit
error:

- HTTP **400** `{ "ok": false, "code": "OSIRIS_LOOP_SCHEMA_UNSUPPORTED", "error": "..." }`.
- HTTP **413** `FEEDBACK_TOO_LARGE` when the serialized body exceeds 262,144 bytes.
- HTTP **400** `OSIRIS_LOOP_INVALID` when the envelope has no valid
  `loop.loop_id`, because a valid ack cannot be built without it.

### Accepted loop

Valid envelopes answer HTTP **200** with `osiris.mcp-aio.loop-ack/v1` only:

```json
{
  "schema": "osiris.mcp-aio.loop-ack/v1",
  "loop_id": "osiris-r54-contract-example",
  "received_at": "2026-12-27T16:40:01.000Z",
  "status": "accepted",
  "decision": "retry",
  "next_actions": [
    { "id": "osiris-r54-contract-example-retry-1", "action": "retry_failed_path", "reason": "gateway_scan failed: src/test.ts" }
  ],
  "limits": { "max_cost_usd": null, "max_duration_ms": 600000 },
  "errors": [
    { "code": "MCP_AIO_TOOL_ERROR", "message": "tool_call: 1 error(s), fatal=false" }
  ]
}
```

Decision:

- `stop` — `loop.status` is `ERROR` or any error has `fatal: true`;
  `next_actions` has one `stop_loop` action.
- `retry` — `loop.status` is `DEGRADED`, any path is `FAIL`, or `loop.errors` is
  not empty; `next_actions` has one `retry_failed_path` per failed path, or one
  `retry_loop` when no path failed.
- `continue` — otherwise; `next_actions` is empty.

`errors` in an accepted ack carries the loop's own errors as warnings.
`limits` defaults to `{ "max_cost_usd": null, "max_duration_ms": 600000 }` and
can be overridden with `AGENT_ENV_OSIRIS_LOOP_MAX_COST_USD` and
`AGENT_ENV_OSIRIS_LOOP_MAX_DURATION_MS` (non-negative numbers).

### Rejected ack

A valid schema whose envelope or `loop` fails validation, with a usable
`loop_id`, answers HTTP **200** with a valid ack and `status: "rejected"`:

```json
{
  "schema": "osiris.mcp-aio.loop-ack/v1",
  "loop_id": "osiris-r547-rejected",
  "received_at": "2026-12-27T16:40:01.000Z",
  "status": "rejected",
  "decision": "stop",
  "next_actions": [],
  "limits": { "max_cost_usd": null, "max_duration_ms": 600000 },
  "errors": [
    { "code": "OSIRIS_LOOP_INVALID", "message": "summary.call_count must equal calls.length" }
  ]
}
```

A rejected loop is not stored and adds no read-model rows.

## Storage and read model

An accepted envelope is stored as a normal owner-scoped feedback report
(`observability-feedback.json`, bounded 500 reports) with the mapped calls and
`report.loop` (the loop payload plus `decision`, `next_actions` and
`received_at`). Old reports stay valid with no `loop` field. A token sees only
its own reports and loop metrics; an operator sees all.

The loop read model (`mcp-aio-osiris-loop-read-model-v1`, `readOnly: true`) is
returned as `loops` by:

- `GET /api/observability/feedback` (owner-scoped, source filter applied);
- `GET /api/observability/tools` (owner-scoped, beside `feedback`).

`summary` carries `loops`, `byStatus` (`OK`/`DEGRADED`/`ERROR`), `byDecision`
(`continue`/`stop`/`retry`), `durationMs` (`total`, `avg`, `max`), `costUsd`
(`total` is the sum of measured loops or `null` when none is measured;
`measuredLoops`, `notMeasuredLoops`, `status`), `errorCount`, `fatalErrorCount`,
`failedPaths`, `skippedPaths`, `rounds`, `lastReceivedAt` and `lastFinishedAt`.
`loops` rows carry `loopId`, `round`, `taskId`, `workspaceId`, `status`,
`decision`, `ackStatus`, `durationMs`, `costUsd`, `costStatus`, `startedAt`,
`finishedAt`, `receivedAt`, `errors`, `fatalErrors`, `failedPaths`, `paths` and
`nextActions`, newest received first.

The Call health view shows the same read model in the `[data-osiris-loops]`
section (summary line and up to 10 recent loops) with keys in all six console
languages. No new MCP tool, route, threshold or limit is added.
