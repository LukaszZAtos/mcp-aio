# Configuration audit trail (R550, R551 export and retention)

`console/agent-env-mcp-server/src/store/config-audit.ts` keeps an append-only
JSONL log at `$AGENT_ENV_HOME/config-audit.jsonl`. Every entry has:

- `id`, `at` (ISO time), `actor` and `actorRole`;
- `category`: `key`, `policy`, `flag`, `limit`, `trusted_description` or
  `other`;
- `action` (`create`, `update`, `delete`, `revoke`, `approve`, `reject`, ...),
  `target`;
- `before` and `after` values (plaintext secrets and tokens are never stored);
- optional `note`.

## What is recorded

| Category | Recorded changes |
| --- | --- |
| `key` | Token creation (`POST /api/tokens`) and revocation (`DELETE /api/tokens/:id`), with id/label/role/scopes/active and no plaintext token. |
| `policy` | Policy rule create/update (`PUT /api/policies/:id`) with the full rule before and after. |
| `limit` | Per-key budget create/update/delete (`PUT /api/token-budgets/:tokenId`, `PUT /api/tokens/:id/budget`, `DELETE /api/tokens/:id/budget`). |
| `flag` | Tool description guard mode change (`PUT /api/tool-description-gate/config`). |
| `trusted_description` | Operator approval or rejection of a pending description (`POST /api/tool-description-gate/approve|reject`), including `kind` and `subjectKind`. |
| `key` | Skill provenance trusted key create/revoke (`POST /api/skills/provenance/keys`, `DELETE /api/skills/provenance/keys/:keyId`), target `provenance-key/<keyId>`. |
| `policy` | MCP guards config, compliance auditor config, behavior audit config, loop-guard policy and reset, output guardrail policy, hooks upsert/delete, snapshots config and observability retention schedule config (R551). |
| `limit` | Resource governor config, ROI config, memory sweeper config, fleet heartbeat config, resource notifications config, cost attribution budget allocation, token budget scoped/group/model limits and tool-description gate `pendingTtlMs` (R551). |

R551 wires every remaining configuration mutation route through
`recordConfigAudit` with before/after values (see the table below).

## API and console

`GET /api/config-audit` (admin scope) returns newest-first entries with optional
`limit` (default 200, max 1000), `category`, `target` and `actor` filters, plus
`retentionTtlMs` and `prunedAtStartup`.

### R551 JSONL export and retention

- `GET /api/config-audit?format=jsonl` (also `ndjson`) returns chronological
  JSONL with `Content-Type: application/x-ndjson; charset=utf-8` and
  `Content-Disposition: attachment; filename="config-audit-YYYY-MM-DD.jsonl"`.
  The `category`, `target`, `actor` and `limit` filters apply; each line is
  passed through the shared redactor before sending.
- Retention default is 90 days. Set `AGENT_ENV_CONFIG_AUDIT_TTL_MS` (>= 1000 ms)
  or `AGENT_ENV_CONFIG_AUDIT_TTL_DAYS` to override it.
- `init()` prunes expired entries under the file lock and logs
  `config audit: pruned N expired entries during startup ttlMs=... remaining=...`
  (or `config audit: startup cleanup removed 0 expired entries ttlMs=...` when
  nothing matched). `record()` also prunes before append and logs the removed
  count. The log line names the count.

### R551 route coverage and intentionally skipped routes

Wired in R551: `PATCH /api/mcp/guards/config`,
`PATCH /api/roi/config`,
`PATCH /api/batches/resource-governor/config`,
`PATCH /api/workspace/memory-sweeper/config`,
`PATCH /api/dojo/compliance-auditor/config`,
`PATCH /api/behavior-audit/config`,
`PATCH /api/mcp/fleet-overview/heartbeat-config`,
`PATCH /api/resource-notifications/config`,
`PATCH /api/cost-attribution/budgets`,
`PUT /api/operator/loop-guard/:tokenId` and its `reset`,
`POST|DELETE /api/skills/provenance/keys`,
`PUT /api/operator/output-guardrail`,
`PUT /api/snapshots/config`, `PUT|DELETE /api/hooks` and
`PUT|PATCH /api/observability/retention/schedule/config`.

Routes intentionally not sent to `recordConfigAudit` are operations, runtime
state or read-only checks, not configuration changes: guards reset (session
counters), ROI cache store/delete and budget-guard, provenance verify/install,
cost attribution record, predictor tasks and alert acknowledgement, resource
notification simulate/pause/dismiss, memory sweeper sweep/restore/toggle-pin
(memory content state), compliance/behavior scan and remediate, fleet probe,
heartbeat-poll, simulate-fault and alert actions, loop-guard evaluate, output
inspector inspect, checkpoint creation, hooks evaluate/runtime dispatch, fleet
coordinator machine/task runtime updates, and all GET/read-only routes.

The lazy panel `console/src/components/ConfigAuditPanel.tsx` in the Approvals
and policies view shows the audit entries with time, actor, category, target
and before/after JSON next to the tool description approval queue.

Tests: `tests/config-audit.test.ts` (R550), `tests/tool-description-gate.test.ts`
(trusted-description audit), `tests/r551-config-audit.test.ts` (TTL cleanup,
JSONL export and remaining route hooks). Proof:
`console/docs/proof/r550-audit.md` and `console/docs/proof/r551-audit.md`.
