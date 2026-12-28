# Configuration audit trail (R550)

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
| `trusted_description` | Operator approval or rejection of a pending tool description (`POST /api/tool-description-gate/approve|reject`). |

Other server setting routes can call the same `recordConfigAudit` helper from
`server.ts` as they are added.

## API and console

`GET /api/config-audit` (admin scope) returns newest-first entries with optional
`limit` (default 200, max 1000), `category`, `target` and `actor` filters.

The lazy panel `console/src/components/ConfigAuditPanel.tsx` in the Approvals
and policies view shows the audit entries with time, actor, category, target
and before/after JSON next to the tool description approval queue.

Test: `tests/config-audit.test.ts`; trusted-description audit is asserted in
`tests/tool-description-gate.test.ts`. Proof:
`console/docs/proof/r550-audit.md`.
