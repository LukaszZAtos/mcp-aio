# R551 audit proof

Round R551 on `main` after R550 (`3190de3c`), version stays 0.1.75.

## Scope

1. Description approval gate for resources, prompts and skills beside tools:
   the same scanner, baseline, `TOOL_DESCRIPTION_APPROVAL_REQUIRED` block code
   and `log-only` mode. Pending/alert records carry `subjectKind`, `objectKind`
   and `subject`. Pending TTL is configurable; startup cleanup removes expired
   pending records, keeps the approved baseline and logs the removed count.
2. Per-key budget editor in the console: calls/tokens/USD limits, warning
   threshold, `enforce`/`log-only` mode, per-group and per-model limits with
   model inheritance. Existing routes only, readable server validation, every
   change through `recordConfigAudit`.
3. Config audit JSONL export and configurable retention; remaining settings
   routes wired to `recordConfigAudit`; skipped operational routes documented.
4. `Mcp-Method` / `Mcp-Name` cross-check with the JSON-RPC body: mismatch is a
   clear `-32020` error and a warning log with both values; matching headers
   keep metering consistent with the body; headerless legacy clients still work.

## Changed files

- `agent-env-mcp-server/src/store/tool-description-gate.ts`: subject kinds,
  native pending/alert/approved fields, baseline keys, TTL env/state, startup
  cleanup with structured log, approve/reject by kind, status by kind.
- `agent-env-mcp-server/src/runtime.ts`: resource/prompt registration wrappers,
  skill description seed and `skill_read`/`skill_create` gate, pending TTL and
  subject fields in refusals; scoped group/model budget preflight and charging,
  `log-only` mode, scoped snapshots/meta/log fields.
- `agent-env-mcp-server/src/lib/token-period-budget.ts`: `log-only` mode,
  `groupLimits`/`modelLimits` parsing and validation, model/group inheritance
  resolver, scope labels in snapshots.
- `agent-env-mcp-server/src/store/token-budgets.ts`: scoped counter storage
  (`tokenId::group:<name>`, `tokenId::model:<name>`), scoped inspect/charge/
  claimAlert/readCounter, clear removes scoped counters.
- `agent-env-mcp-server/src/store/config-audit.ts`: TTL retention with startup
  and record pruning, startup log count, chronological export source.
- `server.ts`: gate routes accept `kind` and `pendingTtlMs`; config audit JSONL
  export headers and retention status; audit hooks on the remaining settings
  routes; header/body cross-check before metering or dispatch.
- `src/components/TokenBudgetEditor.tsx`, `src/views/CostsView.tsx`: lazy budget
  editor using existing `PUT /api/token-budgets/:tokenId` and
  `DELETE /api/tokens/:id/budget` routes, group/model rows, error display.
- `src/components/ConfigAuditPanel.tsx`: pending kinds shown and sent to
  approve/reject.
- `scripts/i18n-base.json`, `scripts/i18n-{de,es,fr,uk}/part-r551-budget.json`,
  generated locale files: budget editor strings in six languages.
- `tests/r551-subject-gate.test.ts`, `tests/r551-budget-editor.test.ts`,
  `tests/r551-config-audit.test.ts`, `tests/r551-header-crosscheck.test.ts`,
  `scripts/test-plan.mjs`, `tests/test-plan.test.ts`: four new regression files
  added to the plan and shard; plan comment updated to 104 commands.
- Docs: `docs/tool-description-gate.md`, `docs/key-cost-limits.md`,
  `docs/config-audit.md` (including skipped operational routes and reasons),
  `docs/mcp-headers.md`, `docs/README.md`, `CHANGELOG.md`, and the R551 release
  note in `src/i18n/copy/lazy-{en,pl,de,es,fr,uk}.ts`.

## Regression evidence

| Check | Result |
| --- | --- |
| `npx tsx tests/r551-subject-gate.test.ts` | PASS: resource/prompt/skill baseline, pending `subjectKind`/`objectKind`, log-only, TTL cleanup removed 1 and kept approved baseline, real server resource/prompt/skill blocks and approvals |
| `npx tsx tests/r551-budget-editor.test.ts` | PASS: readable group validation error, log-only allows, enforce blocks second call with `group "memory"` and `scopeType`/`scopeName`, model inherits group/key limits, scoped counters clear, audit rows carry group/model limits |
| `npx tsx tests/r551-config-audit.test.ts` | PASS: TTL cleanup log and file prune, JSONL export headers/filters/chronology/redaction, all remaining settings route hooks present in audit |
| `npx tsx tests/r551-header-crosscheck.test.ts` | PASS: method/name mismatch 400 `-32020` with both values and warning log with both values, matching headers in trace meta, legacy client without headers initializes and lists tools |
| `npx tsx tests/tool-description-gate.test.ts` (R550 regression) | PASS: `pending=1 approvedCount=434` |
| `npx tsx tests/config-audit.test.ts` (R550 regression) | PASS: entries=8 categories=key,limit,policy,flag actor=env-admin |
| `npx tsx tests/mcp-headers.test.ts` (R550 regression) | PASS: header fields in trace meta, rate-limit metering and structured logs |
| `NODE_OPTIONS=--max-old-space-size=6144 npx tsc --noEmit` | PASS (0 errors) |
| `npx tsx scripts/i18n-build.mts --check` | PASS: 8628 keys, 0 gaps |
| `npm run i18n:gate` | PASS: 129 UI files + server files, 109 allowlisted texts |
| `npm run security:scan` | PASS: high=0, surface pin and manifest match |
| `node scripts/chunk-report.mjs --check-budget` | PASS: 53/53 route budgets, default route 130885 B / 333587 B |
| `npx tsx tests/test-plan.test.ts` | PASS: 8 checks, plan and shard coverage |

## Full gates and build evidence

| Check | Result |
| --- | --- |
| `npm test` | PASS: `console shard passed: 104 command(s) in 605s`; all four R551 tests print PASS inside the full plan |
| `npm run verify:generated` (console) | PASS: 22/22 artifacts fresh |
| `node scripts/verify-docs.mjs` | PASS: 29 files, 171 links, claims and registry numbers match |
| `npm run check:facts` | PASS: 0.1.75, 400 tools in 53 groups, 20 hosts, 88 suites, 7 profiles |
| `npm run typecheck` (root) | PASS (0 errors) |
| `node scripts/build-id.mjs --check` | PASS: `8319706fb95e3bc5` matches `src/build-id.ts` |
| `npm run check:screenshots` | PASS: 6 localized screenshots match page languages, disk hashes and console UI history (`1ab7d73abe82`) |
| `npm run build` (root) | PASS: page image and gallery budgets within limits |

## Commits

- `1ab7d73a` feat(console): description gate subject kinds, budget editor, audit
  export/retention and route hooks, header cross-check, docs, changelog, release
  notes, tests and tests plan.
- `0bcf8d52` chore(site): refresh hero screenshots and build id for R551.

## CI

Pushed to `main`; CI run result is reported in the round summary. No version
bump, no npm publish and no tag in this round.
