# R384 — next round-35 task (upstream probe failure taxonomy guard)

**Task number:** **T123** (research row T123 / R370; requested delivery number R384).

**Date:** 2026-12-20
**Repo:** `LukaszZAtos/mcp-aio`, `main`
**Task shipped:** **T123** (research row `T123 / R370`; delivered as R384 per this request) — documented sanitized probe failure taxonomy with exact-code guards.
**Why this task:** T123 is the next task in the round-35 recommended order after T122; it makes each probe failure code stable, sanitized and documented, and it needs no owner decision.

## 1. What was done

- `console/docs/upstream-probes.md`: added the probe failure code table for `redirect_rejected:<status>`, `timeout`, `payload_too_large`, `list_limit`, `tls_failed`, `invalid_jsonrpc`, `probe_failed`, `blocked_target:<reason>`, `auth_unavailable`, `env_var_missing:<VAR>`, `disabled`, `tools_unavailable`, `invalid_catalog` and `context_budget`. Corrected the auth binding text from the stale `auth_not_bound` name to the actual `auth_unavailable` and `env_var_missing:<VAR>` codes.
- `console/tests/execution-security.test.ts`: added `testR384ProbeFailureTaxonomy()` in the existing suite. It checks:
  - each redirect status returns `redirect_rejected:<status>`, makes one request to the first origin and zero requests to the second origin, and keeps the auth header on the first origin;
  - default 10 s and max 30 s timeout stay fixed and return `timeout`;
  - oversize raw body and `tools/list` body return `payload_too_large` with the 5 MiB and 1 MiB caps unchanged; more than 500 entries returns `list_limit`;
  - TLS, invalid JSON, JSON-RPC error and bad `tools/list` shape return `tls_failed` / `invalid_jsonrpc`; HTTP 503 returns `probe_failed`;
  - missing, malformed and mismatched auth bindings return `auth_unavailable`, and a bound variable with no value returns `env_var_missing:<VAR>`; no request is sent;
  - every result stays sanitized: no canary secret, response body or certificate path appears.
- R361/R365 probe code already returned these codes through `classifyProbeError` and the auth guard. No runtime code change was needed; R384 adds exact-code guards and the documented table.

**Research entry:** added `console/docs/research/r384-upstream-probe-taxonomy.md`.

**Unchanged:** version `0.1.73`, tool names and count `382/52`, thresholds, prefix hashes, workflow files, gates and all 88 suites. No new suite file, no new MCP tool, route or dependency. No redirect following; caps and federation limits stay unchanged. No new UI string or catalogue key was added. Untracked local directories were left untouched.

## 2. Gates and test evidence

All commands were run locally on the tree based on `3ded4721`. Before commit, `main` advanced to `84d3ae32`; our commit rebased cleanly. On the final rebased tree, lint, the targeted execution-security suite, `verify:generated`, `verify:docs` and `check:facts` were rerun and passed; the full `npm test` below ran on `3ded4721`, and CI runs it on the final tree.

| Gate | Result | Evidence |
| --- | --- | --- |
| `npx tsx tests/execution-security.test.ts` | PASS | `PASS R384 probe failure taxonomy: redirect_rejected, timeout, payload_too_large, list_limit, tls_failed, invalid_jsonrpc, probe_failed, auth_unavailable and env_var_missing codes; no redirect follow, caps unchanged and no secret echo`; `ALL EXECUTION SECURITY TESTS PASSED`; exit 0 |
| `npm run lint` | PASS | `tsc --noEmit`; exit 0 |
| `npm run build` | PASS | client and server build; exit 0 |
| `npm run i18n:gate` | PASS | hardcoded gate OK; no new UI string or catalogue key added |
| `npm run security:scan` | PASS | `high=0 medium=106 files=368 packages=391 poisoningTools=382 poisoningSkills=6 poisoningBridge=0 poisoningBlocking=0 poisoningWarnings=0 surfacePin=match surfaceManifest=match`; exit 0 |
| `npm run verify:generated` | PASS | `PASS verify:generated: 7/7 artifacts fresh`; exit 0 |
| `npx tsx scripts/context-cost-ci.mts --recorded` | PASS | `PASS context-cost CI (recorded)`; exit 0 |
| `npm run check:facts` | PASS | `facts match: 0.1.73 with 388 tools in 52 groups, 88 test suites, 7 client profiles`; exit 0 |
| `cd agent-env-mcp-server && npm run verify:docs` | PASS | exit 0; every link, anchor and number matches the registry |
| `npx tsx scripts/memory-load.mts --calls=300 --sessions=50 --step=50 --no-write --json` | PASS | rssAfter100Mb=132.86 (limit 450), growthFinalVs100Pct=3.69 (limit 15), rssAfterGcVsStartPct=15.71 (limit 20); exit 0 |
| `npx tsx scripts/bench-server.mts --startup-gate --no-write --json` | PASS | coldStartMs=328.58 (limit 675), rssAfterStartMb=103.41 (limit 218), rssAfter100CallsMb=131.92 (limit 270); exit 0 |
| `npm test` | FAIL (other chat's file) | exit 1; stops in `console/tests/self-improvement.test.ts` blocker suite: `console/agent-env-mcp-server/src/store/rag-lexicon.ts:126` contains `się` in agent-facing server sources. That file is from another chat's R359 work and was not edited. The user-reported unused catalogue keys in `Operator console` are another chat's class of failure; no such key was fixed or skipped here. R384's own targeted suite passed. |

No tracked generated report changed in this round (`security:scan` matched the committed report). No threshold or limit changed.

## 3. Proposal / left open

No owner-decision task was encountered, so no owner-decision item was skipped or left as a proposal. T124–T128 remain the later round-35 tasks.

## 4. Final CI after push

**Commit:** `c0b46468` (`R384 T123 document and guard upstream probe failure codes`), pushed to `main` at 2026-12-20 11:00 UTC.

- **CI push run `50616088616`:** **success** — all 21 jobs passed, including `Operator console` and `Console widths` (other chats fixed their catalogue keys before this run). URL: https://github.com/LukaszZAtos/mcp-aio/actions/runs/50616088616
- **Other push workflows:** Server startup and memory gate `50616088614` success; Distribution `50616088625` success; Lighthouse `50616088658` success.
- **Known blocked check-runs:** `Page against the repository` and `Deploy production site` failed in the Site version workflow `50616088683`. They wait on the deploy credential and were not touched.
- **Check-runs for `c0b46468`:** 28 total — 26 success, 2 failures (`Page against the repository`, `Deploy production site`).
- No duplicate CI run was dispatched; the push run started on its own.
- **This proof update** is committed with `[skip ci]`.
