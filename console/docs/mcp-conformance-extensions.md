# MCP conformance extension and draft scenario sweep (R291 baseline refresh; R278 / T71 refresh of R271 / T62)

> **R582:** this extension/pending/draft sweep is recorded separately and is not part of the required A-F score. The score lists it as `notMeasured: ["optional-extensions"]` until a separate extension artifact is added; see [mcp-conformance.md](mcp-conformance.md#r582-deterministic-a-f-score-from-the-pinned-summary).

**Date:** 2026-12-19 (R271 initial sweep; R278 / T71 Tasks fixture refresh; R291 baseline refresh after R285)
**Base commit:** `ace4cd34` (`main` before R291; R291 updates only docs, baseline and proof)
**Suite:** `@modelcontextprotocol/conformance@0.2.0` (published 2026-12-17, package gitHead `42652fa94e5797dab97380c765564ecb2d4ccbbe`, same package as the R263 audit and R271 sweep)
**Target:** locally started console `/mcp` (version 0.1.72, temporary `AGENT_ENV_HOME`, default profile, Bearer token through a loopback proxy) with the local R264 fixture adapter (`AGENT_ENV_CONFORMANCE_FIXTURES=1`, preloaded `console/scripts/mcp-conformance-fixtures.mjs`)
**Scope:** extension and draft/pending scenarios only. Required `2026-07-28` and `2025-11-25` results are recorded in [`mcp-conformance.md`](mcp-conformance.md); this page records the extension, pending and draft sweep. The tested endpoint stays the real `/mcp` runtime and the real tasks extension.

This is a one-time sweep, not a CI gate. Decision D15 (whether a conformance
job runs in CI, and whether it blocks) stays open. No workflow, threshold,
gate, ranking, frozen set, product tool, profile or version changed. No
fixture tool was added to the 397-tool catalogue. R278 did not edit the audit
helper `console/scripts/mcp-conformance-audit.mts` or the T66
expected-failures baseline. R291 reran the pinned suite on current `main` and
refreshed the baseline to the one remaining failure; the helper format,
parser and exit semantics are unchanged. See
[Expected-failures baseline impact](#expected-failures-baseline-impact).
This page is cross-linked with [`mcp-conformance.md`](mcp-conformance.md).

## How the run was made

From `console/` with the pinned suite and the local fixture adapter:

```sh
node /tmp/r278-suite.mjs
```

The temporary script (not committed; kept under `/tmp`) started the console on
`127.0.0.1:4341` with a temporary `AGENT_ENV_HOME`, `AGENT_ENV_UI_TOKEN`,
`AGENT_ENV_CONFORMANCE_FIXTURES=1`, a random `AGENT_ENV_MRTR_STATE_KEY` and
`NODE_OPTIONS=--import=file://<console>/scripts/mcp-conformance-fixtures.mjs`,
put a loopback proxy on `127.0.0.1:4342` that only adds
`Authorization: Bearer <token>` to `/mcp`, and ran:

```sh
npx --yes @modelcontextprotocol/conformance@0.2.0 server \
  --url http://127.0.0.1:4342/mcp --suite all --timeout 30000 \
  --output-dir /tmp/mcp-conformance-ext-r278/server-all
npx --yes @modelcontextprotocol/conformance@0.2.0 server \
  --url http://127.0.0.1:4342/mcp --suite draft --timeout 30000 \
  --output-dir /tmp/mcp-conformance-ext-r278/server-draft
npx --yes @modelcontextprotocol/conformance@0.2.0 authorization \
  --url http://127.0.0.1:4341 --scenario authorization-server-metadata-endpoint \
  --spec-version draft --output-dir /tmp/mcp-conformance-ext-r278/auth-meta-draft
npx --yes @modelcontextprotocol/conformance@0.2.0 authorization \
  --url http://127.0.0.1:4341 --scenario dpop --spec-version draft --port 3900 \
  --output-dir /tmp/mcp-conformance-ext-r278/auth-dpop-draft
```

R271 used `--timeout 15000`. R278 uses `--timeout 30000` because the real
product `tasks-mrtr-input` failure waits on two 10-second `waitForTerminal`
loops after `tasks/update`; a 30-second scenario timeout gives per-check
verdicts instead of a single scenario timeout. Raw artifacts are temporary
and not committed: `/tmp/mcp-conformance-ext-r278/` (per-scenario
`checks.json`) and the log `/tmp/r278-suite.log`.

R278 `--suite all` ran 53 server scenarios: **229 passed checks, 3 failed
checks, 8 skipped checks, 1 info check**. `--suite draft` reported `the draft
suite is empty — no scenario targets a requirement newer than 2026-07-28 yet`
and ran 0 scenarios.

R291 reran the standard helper on current `main` (`ace4cd34`) with
`--output-dir /tmp/mcp-conformance-audit-r291-nobase` (no baseline). It exits
0 and reports **192 passed / 1 failed** checks on `2026-07-28` (the one
failure is the not-scored task semantic difference below), **82 passed / 0
failed** on `2025-11-25`, and authorization metadata **2/2** on both revisions.
The helper log is `/tmp/r291-audit-nobase.log`; the R291 baseline run is
`/tmp/r291-audit-new.log`.

## Summary of the extension and draft sweep

A scenario counts as **pass** when it has at least one passing check and no
failing check; **skip** when all its checks were skipped (or it ran 0 checks);
**fail** when at least one check failed. Skips inside a passing scenario are
noted in the table.

| Scope | Pass | Fail | Skip | Total |
| --- | ---: | ---: | ---: | ---: |
| Skills extension (SEP-2640, `io.modelcontextprotocol/skills`) | 3 | 0 | 0 | 3 |
| Tasks extension (SEP-2663, `io.modelcontextprotocol/tasks`) | 8 | 1 | 1 | 10 |
| Pending / draft server scenarios (`json-schema-2020-12`, `http-header-validation`, `http-custom-header-server-validation`) | 3 | 0 | 0 | 3 |
| Authorization server draft (`authorization-server-metadata-endpoint`, `dpop`, plus `authorization-code-grant` recorded as skip) | 1 | 0 | 2 | 3 |
| **Total** | **15** | **1** | **3** | **19** |

The 13 extension scenarios (Skills + Tasks) changed from **3 pass / 9 fail / 1
skip** in R271 to **10 pass / 2 fail / 1 skip** in R278, and now **11 pass /
1 fail / 1 skip** after R285/R291. Skills and draft auth rows are from R278;
Tasks and pending server rows are from the R291 helper rerun.

Check-level totals for the 19-scenario scope: **115 passed, 1 failed, 10
skipped** (R271: 81 passed, 28 failed, 10 skipped; R278: 113 passed, 3 failed,
10 skipped).

| Scope | Passed checks | Failed checks | Skipped checks |
| --- | ---: | ---: | ---: |
| Skills (SEP-2640) | 39 | 0 | 6 |
| Tasks (SEP-2663) | 42 | 1 | 1 |
| Pending/draft server | 32 | 0 | 0 |
| Authorization draft | 2 | 0 | 3 |
| **Total** | **115** | **1** | **10** |

For context only: with the R264 + R278 fixture adapter on current `main`, the
R291 helper passes all required `2026-07-28` scenarios and all required
`2025-11-25` scenarios (192 passed / 1 failed and 82 passed / 0 failed at
check level, with the only failure in the optional not-scored task scenario
below). R278 `--suite all` was not rerun in R291.

## Not in suite 0.2.0 (no scenario to run)

These topics from the T62 brief have no scenario in the pinned 0.2.0 package
(the bundled `dist/index.js` and the two requirements YAML files shipped in
that package were checked; scenario list from `conformance list`):

| Topic | Status in 0.2.0 | Result / reason |
| --- | --- | --- |
| SEP-3371 extension points (PR #632) | Not in 0.2.0 | Skip: no scenario in the package. Track the open PR and rerun after a release that includes it. |
| Call statements (PR #640) | Not in 0.2.0 | Skip: no scenario in the package. |
| Agent discovery (PR #556) | Not in 0.2.0 | Skip: no scenario in the package. |
| File uploads (SEP-3635, PR #635) | Not in 0.2.0 | Skip: no scenario in the package; File Uploads is experimental and D6 stays open. |
| Workload Identity Federation (SEP-1933) | Only a client-leg extension scenario `auth/wif-jwt-bearer` in the package's 2026-07-28 requirements file (`not_scored`, leg `client`) | Skip: tests an MCP client, not the `/mcp` server endpoint; WIF is not implemented (D19) and the server advertises no WIF support. |
| DPoP (SEP-1932) | Draft authorization-server scenario `dpop`; client-leg `auth/dpop` and `auth/dpop-nonce` | Run as authorization draft (see below); 3 checks skipped because DPoP is off by default (`AGENT_ENV_OAUTH_DPOP_ENABLED=0`, D20). |

## Skills extension (SEP-2640)

The console declares `io.modelcontextprotocol/skills` and serves the playbook
and promoted skills from `console/agent-env-mcp-server/src/lib/skills-extension.ts`.
All mandatory SEP-2640 scenarios pass (unchanged from R271):

| Scenario | Result | Checks | Notes |
| --- | --- | --- | --- |
| `sep-2640-skills-enumeration` | **Pass** | 32 pass, 0 fail, 0 skip | Capability declaration, `skills/list` response shape, cursor pagination, atomic entries, `skills/get`, URI rules, digest/manifest fields, wire schema. |
| `sep-2640-skills-manifest` | **Pass** | 6 pass, 0 fail, 0 skip | `SKILL.md` resource served with `text/markdown`, name and description match frontmatter, final segment equals the skill name, `_meta` prefix, wire schema. |
| `sep-2640-skills-directory` | **Pass** | 7 pass, 0 fail, 0 skip | R476 declares `directoryRead: true` and serves `resources/directory/read` for the published skill namespace and skill folders; capability flag, method, result shape, `inode/directory` subdirectory, `-32602` invalid params, pagination and wire schema all pass. |

R476 closed the optional `directoryRead` gap with a real server run of the
pinned 0.2.0 `sep-2640-skills-directory` scenario: **7/7 checks passed**
(`console/docs/proof/r476-skills-directory.md`). The sweep totals above are
the historical R291 run and predate R476; the Skills scenario itself now has
no skipped checks. The repository skill also publishes its supporting
`.agents/skills/mcp-aio/references/protocol-quick-reference.md` file so a served skill has a real
subdirectory to browse.

## Tasks extension (SEP-2663)

R278 extends the audit-only adapter
`console/scripts/mcp-conformance-fixtures.mjs` with the suite's Tasks fixture
tools: `greet` (sync-only), `slow_compute`, `failing_job`,
`protocol_error_job`, `confirm_delete`, `multi_input` and
`test_tool_with_task`. The tools are registered only when
`AGENT_ENV_CONFORMANCE_FIXTURES=1` and are not in the 397-tool product
catalogue.

How the fixtures use the real product surface:

- Each fixture task creates its record through the product `TaskJobStore` on
  the same `<AGENT_ENV_HOME>/tasks` directory. The real product tasks
  extension (`createTasksExtension` in
  `console/agent-env-mcp-server/src/lib/tasks-extension.ts`) serves
  `tasks/get`, `tasks/update` and `tasks/cancel` unchanged, with the real
  ownership check, TTL, status transitions and JSON wire shape.
- Task fixture handlers run through the running server's `registerTool`
  wrapper so the product handler registry knows their names; `tasks/update`
  can attempt to resume them through the product path. They check the same
  `io.modelcontextprotocol/tasks` capability opt-in as the product, so a
  client that did not declare the extension gets the synchronous tool result
  (this keeps `sep-2663-server-rejects-undeclared-client` green).
- `test_tool_with_task` asks for `user_name` through MRTR first and escalates
  to a task only on the retry; the task record uses the same product store and
  the final inlined result contains the gathered name.
- The adapter does not mutate `TASK_TOOLS` and does not add product tools,
  profiles, limits or gates.

Result after R285/R291: **8 pass, 1 fail, 1 skip** across 10 scenarios; **42
passed, 1 failed, 1 skipped checks** (R278: 7 pass, 2 fail, 1 skip; 40 passed,
3 failed, 1 skipped checks; R271: 0 pass, 9 fail, 1 skip; 15 passed, 27
failed, 1 skipped checks).

| Scenario | Result | Passed / failed / skipped checks | Outcome and reason |
| --- | --- | --- | --- |
| `tasks-status-notifications` | Skip | 0 / 0 / 1 | Suite-side skip unchanged: "SEP-2663 delivers notifications/tasks via the SEP-2575 subscriptions/listen stream, not via the tools/call POST SSE response that the prior harness observed. The harness needs a rewrite against the new channel; tracked as a follow-up." Not a product result. |
| `tasks-lifecycle` | **Pass** | 9 / 0 / 0 | Sync `greet` has no task; `slow_compute` creates a flat `CreateTaskResult`; working and completed `tasks/get` shapes; `failing_job` completes with `result.isError: true`; `protocol_error_job` fails with inlined error; cancel ack is empty `{resultType:"complete"}` and terminal cancel is idempotent. |
| `tasks-capability-negotiation` | **Pass** | 5 / 0 / 0 | Extension advertised under `capabilities.extensions`; `tasks/*` gated with `-32021` when not declared; `slow_compute` returns sync `ToolResult` without the extension; per-request `_meta` opt-in creates a task. |
| `tasks-wire-fields` | **Pass** | 4 / 0 / 0 | `ttlMs` / `pollIntervalMs` wire shape (no legacy `ttl` / `pollInterval`), no early TTL expiry, no `io.modelcontextprotocol/related-task` meta on the inlined result. |
| `tasks-request-state-removal` | **Pass** | 3 / 0 / 0 | `CreateTaskResult` and `tasks/get` DetailedTask carry no `requestState`. |
| `tasks-mrtr-input` | **Pass** | 4 / 0 / 0 | R285 fixed the input flow: `tasks/update` reads the SDK-lifted `context.mcpReq.inputResponses` (with params fallback), the runtime passes stored answers to the resumed handler, and `TaskJobStore.answer` clears only answered keys and keeps the task `input_required` until no keys remain. `sep-2663-tasks-get-status-input-required`, `tasks-mrtr-tasks-update-resumes`, `tasks-mrtr-partial-fulfillment` and `wire-schema-valid` all pass. The old helper `tasks-mrtr-input:scenario-timeout` no longer appears. |
| `tasks-request-headers` | **Pass** | 5 / 0 / 0 | Matched `Mcp-Method` / `Mcp-Name` accepted on `tools/call` and `tasks/get`; mismatched method and mismatched `Mcp-Name` rejected with `-32020` HeaderMismatch. |
| `tasks-dispatch-and-envelope` | **Pass** | 9 / 0 / 0 | Removed `tasks/result` and `tasks/list` return `-32601`; server-directed creation works without a client hint; legacy `task` param is ignored on sync `greet`; immediate shortcut, `resultType:"complete"` on non-task responses, strong-consistency immediate `tasks/get` and unknown taskId `-32602` all pass. |
| `tasks-required-task-error` | **Fail** | 1 / 1 / 0 | Product semantic difference. The suite expects `-32021` (Missing Required Client Capability) when `failing_job` is registered as task-required and the client did not declare Tasks. MCP-AIO's Tasks extension is opt-in per request; no product tool requires Tasks, so `failing_job` returns its synchronous tool result (`isError: true`) instead. `wire-schema-valid` passes. |
| `tasks-mrtr-composition` | **Pass** | 2 / 0 / 0 | `test_tool_with_task` returns `InputRequiredResult` on round 1 (no `taskId`), then a flat `CreateTaskResult` on round 2; the final inlined task result contains the gathered `user_name` (`Alice`). |

## Product bug vs semantic difference

R278 recorded two different causes after the fixtures replaced the missing
task tools. R285 fixed the product bug; one semantic difference remains.

1. **Resolved in R285 — task input resume lost answers and partial input was
   not preserved.** R285 made the `tasks/update` handler read
   `context.mcpReq.inputResponses` (the SDK lifts the reserved field off
   params) with `params.inputResponses` as fallback. The runtime task runner
   and fallback runner now pass stored answers to the resumed handler through
   a copied `mcpReq.inputResponses` context. `TaskJobStore.answer` now accepts
   only pending keys, ignores unknown and duplicate answers with no state
   change, removes only answered keys, keeps the task `input_required` while
   keys remain, and resumes only when none remain. Cancel while waiting uses
   the existing contract (`cancelled`, continuation released, later answers do
   not resume). The R291 rerun confirms `tasks-mrtr-input` is 4/4 pass and no
   `tasks-mrtr-input:scenario-timeout` remains.
2. **Known semantic difference — `tasks-required-task-error`.** The suite
   expects a server that registers a tool with task support `required` and
   rejects calls from a client without the Tasks capability with `-32021`.
   MCP-AIO's Tasks extension is opt-in per request and product tools never
   require Tasks; the fixture tool follows that same product contract, so the
   check stays failed as the documented difference. It is not a fixture bug
   and not a protocol regression. No "task required" mode is added.

No other product bug remains in the Tasks scenarios: 8 of the 10 Tasks
scenarios pass, 1 skips for a suite-side harness limit (`tasks-status-notifications`),
and only `tasks-required-task-error` fails on the documented semantic
difference.

## Pending / draft server scenarios

| Scenario | Result | Checks | Reason |
| --- | --- | --- | --- |
| `http-header-validation` (pending, SEP-2243) | **Pass** | 14 pass, 0 fail | Missing/mismatched `Mcp-Method` and `Mcp-Name` rejected with `-32020`, case-insensitive header names, case-sensitive method value, whitespace tolerance, wire schema valid. |
| `http-custom-header-server-validation` (pending, SEP-2243) | **Pass** | 10 pass, 0 fail | Base64 param header decoding, invalid padding and non-alphabet rejection, omission/mismatch rejection, literal values, wire schema valid. |
| `json-schema-2020-12` (pending) | **Pass** | 8 pass, 0 fail | The adapter supplies `json_schema_2020_12_tool`; `tools/list`, tool call and wire schema checks all pass (R271: 1 pass / 1 fail missing fixture tool). |
| `--suite draft` | 0 scenarios | — | Suite reports the draft suite is empty; nothing targets a requirement newer than 2026-07-28 yet. |

## Authorization server draft scenarios

| Scenario | Result | Checks | Reason |
| --- | --- | --- | --- |
| `authorization-server-metadata-endpoint` (draft, wire 2026-07-28) | **Pass** | 2 pass, 0 fail | Valid metadata and `client_id_metadata_document_supported=true`. Same as R263/R271. |
| `dpop` (draft, SEP-1932) | Skip | 0 pass, 0 fail, 3 skip | Metadata does not advertise `dpop_signing_alg_values_supported` because DPoP is off by default (`AGENT_ENV_OAUTH_DPOP_ENABLED=0`); DPoP stays opt-in (D20). Check `sep-1932-as-metadata-alg-values` and the two dependent checks are skipped by the suite. |
| `authorization-code-grant` | Skip | — | Not rerun in R278; the non-interactive reason from R263 still applies (needs a registered client and a human to approve consent in a browser). |

## Expected-failures baseline impact

R291 reran the pinned suite and refreshed the R274 / T66 baseline
`console/scripts/mcp-conformance-expected-failures.yaml`. With the old 27-entry
baseline on current `main` (`ace4cd34`), the helper exited 1 and reported:

- `baseline entries=27 matched=1 unexpected=0 stale=26`;
- the 26 stale entries were the old task failures that now pass or are no
  longer emitted;
- no `NEW` failure appeared. The pre-R285 `tasks-mrtr-input:scenario-timeout`
  is gone after R285;
- the only matched entry was
  `tasks-required-task-error:sep-2663-server-returns-missing-capability-when-required`.

The rewritten baseline has **1 entry**, exactly the failure that remains:

| Scenario | Check id | Reason |
| --- | --- | --- |
| `tasks-required-task-error` | `sep-2663-server-returns-missing-capability-when-required` | Product semantic difference: the Tasks extension is opt-in and no product tool requires Tasks, so `failing_job` returns its synchronous tool result instead of `-32021`. No "task required" mode is added. |

With the new baseline the helper exits 0 and reports `baseline entries=1
matched=1 unexpected=0 stale=0` (`baseline OK`). Without a baseline the helper
also exits 0 and reports 192 passed / 1 failed on `2026-07-28`, 82 passed / 0
failed on `2025-11-25`, and authorization metadata 2/2 on both revisions. The
file format, parser, per-check keys and exit semantics are unchanged; there is
no wildcard or ignore-all entry. No failure was unknown or left out of the
baseline.

## Follow-ups

1. **Task input resume and partial fulfillment:** done in R285; verified again
   in R291 (`tasks-mrtr-input` 4/4 pass).
2. **`tasks-required-task-error` semantics:** kept as the one documented
   semantic difference in the baseline. The scenario expects `-32021` when a
   tool requires the Tasks extension and the client did not declare it.
   MCP-AIO's Tasks extension is opt-in per request; tools always answer
   synchronously without the extension. Decide only if a "task required" mode
   is wanted; none is added.
3. **T66 baseline refresh:** done in R291; the baseline now has 1 entry and the
   helper exits 0 on a clean run.
4. **Skills `directoryRead` (optional):** done in R476; `resources/directory/read`
   serves published skill directories and the pinned scenario passes 7/7 checks.
5. **Not in 0.2.0:** SEP-3371 extension points, call statements, agent
   discovery and file uploads have open suite PRs (#632, #640, #556, #635);
   sweep again after a suite release that includes them.
6. **Suite-side skip:** `tasks-status-notifications` needs a harness rewrite
   to the SEP-2575 subscription stream; it cannot be judged on `/mcp` yet.

## Gates

- R291 pinned helper rerun on current `main` (`ace4cd34`) with
  `@modelcontextprotocol/conformance@0.2.0` (gitHead
  `42652fa94e5797dab97380c765564ecb2d4ccbbe`) and local adapter:
  - with `--expected-failures scripts/mcp-conformance-expected-failures.yaml`:
    exit 0; `baseline entries=1 matched=1 unexpected=0 stale=0`; baseline OK;
    log `/tmp/r291-audit-new.log`, artifacts
    `/tmp/mcp-conformance-audit-r291-new/`.
  - without baseline: exit 0; `2026-07-28` 192 passed / 1 failed checks,
    `2025-11-25` 82 passed / 0 failed, auth metadata 2/2 on both revisions;
    log `/tmp/r291-audit-nobase.log`.
- R278 historical extension sweep (not rerun in R291): `server --suite all
  --timeout 30000` gave 53 scenarios, 229 passed / 3 failed / 8 skipped / 1
  info checks; `server --suite draft` gave 0 scenarios; auth metadata draft
  2/2; auth dpop draft 0/0 with 3 skips. Artifacts under
  `/tmp/mcp-conformance-ext-r278/`.
- `cd agent-env-mcp-server && npm run verify:docs`: exit 0.
- `MCP_AIO_DIR=. node scripts/check-facts.mjs`: exit 0 (0.1.72, 400 tools in 53
  groups, 88 test suites, 7 profiles; npm package remains 0.2.0 = 88/22).
- `cd console && npm run lint` (`tsc --noEmit`): exit 0.

Proof: `console/docs/proof/r291-t66-baseline-refresh.md`; earlier fixture
proof: `console/docs/proof/r278-t71-tasks-fixtures.md`.
