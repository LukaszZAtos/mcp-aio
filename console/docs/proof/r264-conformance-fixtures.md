# R264 — local fixture adapter for the official MCP conformance audit

Date: 2026-12-19
Base commit: `aaec374f` (`main` after R263 and the remote R261-R270 updates) plus the R264 helper/adapter changes
Previous audit: R263 (`259acedb`, 2026-12-19) and R253 (`c7a7c7f4`, 2026-12-19): 25 pass / 59 fail / 52 skip (136 total)
Suite: `@modelcontextprotocol/conformance@0.2.0`, package gitHead `42652fa94e5797dab97380c765564ecb2d4ccbbe`
Requirements sets: `2026-07-28` and `2025-11-25`
Target console: `/mcp`, version 0.1.72, temporary `AGENT_ENV_HOME`, production mode, default profile

## Command

From `console/`:

```sh
./node_modules/.bin/tsx scripts/mcp-conformance-audit.mts \
  --output-dir /tmp/mcp-conformance-audit-r264
```

The helper exited 0. Raw artifacts (temporary, not committed):
`/tmp/mcp-conformance-audit-r264` with per-scenario `checks.json` files and
log `/tmp/mcp-conformance-audit-r264.log`.

## R264 adapter implementation

- `console/scripts/mcp-conformance-audit.mts`: generates a random per-run
  `AGENT_ENV_MRTR_STATE_KEY`, sets
  `NODE_OPTIONS=--import=file://<console>/scripts/mcp-conformance-fixtures.mjs`
  and `AGENT_ENV_CONFORMANCE_FIXTURES=1` only in the spawned console child
  environment. The auth proxy and `/mcp` target are unchanged.
- `console/scripts/mcp-conformance-fixtures.mjs` (new, 900+ lines): preload
  module enabled only by `AGENT_ENV_CONFORMANCE_FIXTURES=1`. It monkeypatches
  SDK registration during import to register the official fixture surface on
  real `McpServer` instances:
  - tools for simple text/image/audio/embedded resource/mixed content, error,
    logging, progress, sampling, elicitation, SEP-1034 defaults, SEP-1330
    enums, JSON Schema 2020-12, all MRTR input-required tools (elicitation,
    sampling, roots, request state, multiple inputs, multi-round, missing
    input, result type, unsupported methods, tampered state, capability check,
    ignore extra params, validate input) and server-stateless diagnostics
    (`test_missing_capability`, `test_streaming_elicitation`,
    `test_logging_tool`);
  - resources `test://static-text`, `test://static-binary`,
    `test://watched-resource`, template `test://template/{id}/data`, plus
    subscribe/unsubscribe overrides;
  - prompts for simple/arguments/embedded resource/image/MRTR prompt and
    `completion/complete` support;
  - fixture `requestState` signed with the real `createRequestStateCodec` and
    the per-run key shared with the runtime; no result files or suite output
    are faked.
- The tested server remains the real `/mcp` runtime and SDK transport. No
  production server code, tool list, profile, threshold, gate, version or fact
  changed (388 tools, 52 groups, 88 suites, 7 profiles, 20 hosts; version
  0.1.72).
- One fixture timing adjustment: `elicitation-sep1330-enums` waits 100 ms
  before its legacy server-to-client push elicitation request. When the
  official suite reuses one process after `server-sse-multiple-streams`, the
  push request otherwise raced ahead of the legacy standalone GET SSE stream
  and timed out; the same scenario passed standalone. This is in the fixture
  adapter only; server behavior is unchanged.

## Baseline grouping of the 59 failures (R253/R263)

Before R264, 50 of 59 failing scenarios failed because the official suite calls
fixed fixture names that were absent from the production 388-tool catalogue:

- **2026-07-28 required, 26 fail:** `server-stateless` 4 not-testable
  diagnostic checks (`test_missing_capability`,
  `test_streaming_elicitation`, `test_logging_tool`); 6 tool-content calls
  (simple text/image/audio/embedded/mixed/error/progress); 3 resource
  reads/template; 4 prompt gets; 12 MRTR input-required tools/prompt. Missing
  fixture tools/resources/prompts caused every failure; none was a server
  protocol failure.
- **2026-07-28 not scored, 10 fail:** 9 optional tasks extension scenarios
  missing task-enabled fixture tools (`greet`, `slow_compute`, `failing_job`,
  `protocol_error_job`, `confirm_delete`, `multi_input`,
  `test_tool_with_task`); 1 pending `json-schema-2020-12` missing
  `json_schema_2020_12_tool`.
- **2025-11-25 required, 22 fail:** completion prompt fixture; tool content,
  logging, progress, sampling, elicitation and SEP-1034/SEP-1330 fixtures;
  resources reads/templates/subscriptions; 4 prompt gets; JSON Schema 2020-12
  fixture. All required failures were missing fixtures.
- **2025-11-25 not scored, 1 fail:** pending `json-schema-2020-12` missing its
  fixture tool.
- Authorization metadata passed 2/2 before and after; client scenarios are out
  of scope and skipped.

## After R264 — comparison

| Scope | Before | After | Changed? |
| --- | --- | --- | --- |
| Server `2026-07-28`, required | 11 pass / 26 fail / 0 skip (37) | **37 / 0 / 0 (37)** | 26 fixture failures cleared |
| Server `2026-07-28`, not scored | 3 pass / 10 fail / 0 skip (13) | **4 / 9 / 0 (13)** | `json-schema-2020-12` cleared; 9 optional tasks remain |
| Server `2025-11-25`, required | 8 pass / 22 fail / 0 skip (30) | **30 / 0 / 0 (30)** | 22 fixture failures cleared |
| Server `2025-11-25`, not scored | 2 pass / 1 fail / 0 skip (3) | **3 / 0 / 0 (3)** | `json-schema-2020-12` cleared |
| Authorization server scenarios | 1 pass / 0 fail / 2 skip (3) | **1 / 0 / 2 (3)** | No |
| MCP client scenarios (required) | 0 pass / 0 fail / 50 skip (50) | **0 / 0 / 50 (50)** | No |
| **Total** | **25 / 59 / 52 (136)** | **75 / 9 / 52 (136)** | 50 failures cleared, 9 optional remain |

Check-level totals from the suite:

- `2026-07-28`: **165 passed, 27 failed** (was 119 passed, 57 failed); all 27
  failed checks belong to the 9 not-scored tasks scenarios. Required and
  pending scenarios are green.
- `2025-11-25`: **82 passed, 0 failed** (was 45 passed, 23 failed), including
  `elicitation-sep1330-enums` 6/6.
- Authorization metadata: **2/2 passed** on both revisions (unchanged).
- 50 of 59 baseline failing scenarios are cleared (48 required + 2 pending
  JSON Schema); 9 optional tasks scenarios remain, as listed below.

## Remaining failures (all optional tasks extension, not scored)

`Not scored for 2026-07-28: 13 scenario(s) run, 9 failing. These do not affect
conformance.` All are `reason: extension` (`io.modelcontextprotocol/tasks`,
SEP-2663; requirements note: pending against the reference fixture). The
product runtime's `TASK_TOOLS` enables tasks only for product long-running
tools, not the suite's fixture tool names; the adapter does not simulate task
state outside the product extension. Per-scenario failures:

| Scenario | Checks | Remaining failed checks and cause |
| --- | ---: | --- |
| `tasks-lifecycle` | 1 / 8 | `greet`, `slow_compute`, `failing_job`, `protocol_error_job` not found; working/completed status checks not testable without a created task. |
| `tasks-capability-negotiation` | 3 / 2 | `slow_compute` not found (`sep-2663-server-rejects-undeclared-client`, `tasks-per-request-meta-opt-in`). |
| `tasks-wire-fields` | 1 / 3 | `slow_compute` not found; `tasks-no-early-ttl-expiry` not testable without a created task. |
| `tasks-request-state-removal` | 1 / 1 | `tasks-request-state-removal-setup` calls missing `slow_compute`. |
| `tasks-mrtr-input` | 1 / 3 | `confirm_delete` and `multi_input` not found. |
| `tasks-request-headers` | 2 / 3 | `greet` and `slow_compute` not found; mismatched `Mcp-Name` probe lacks a routing task from Check 2. |
| `tasks-dispatch-and-envelope` | 4 / 5 | `failing_job`, `greet`, `slow_compute` not found. |
| `tasks-required-task-error` | 1 / 1 | `failing_job` unknown returns `-32602`; scenario requires `-32021` MissingRequiredClientCapability. |
| `tasks-mrtr-composition` | 1 / 1 | `test_tool_with_task` not found. |

`tasks-status-notifications` passes (0 checks). `Not scored for 2025-11-25: 3
scenario(s) run, 0 failing` (`server-session-lifecycle`,
`json-schema-2020-12`, `server-sse-polling` all pass).

## Protocol gap assessment

No required protocol failure remains on either revision, and no real protocol
gap was left failing in the audit. The remaining 9 scenarios are optional
tasks extension fixtures, not required conformance. One timing sensitivity was
observed and handled inside the fixture adapter for legacy
`elicitation-sep1330-enums` after `server-sse-multiple-streams` (100 ms wait
for the standalone GET stream); it did not require a server change and is
documented above.

## Document changes

- `console/scripts/mcp-conformance-audit.mts`: inject fixture preload flag,
  adapter import and random MRTR state key into the console child env only.
- `console/scripts/mcp-conformance-fixtures.mjs`: new local fixture adapter.
- `console/docs/mcp-conformance.md`: dated R264 run, adapter description,
  before/after summary and check totals, full required pass lists, per-scenario
  remaining tasks reasons, protocol-gap assessment, proof link.
- `console/docs/proof/r264-conformance-fixtures.md`: this proof.
- `console/CHANGELOG.md`: R264 entry under 0.1.72.
- `console/docs/proof-security/dependency-scan.md`: refreshed only if the
  security scan changes.

No CI gate, threshold, tool, profile, ranking, version or fact changed; facts
382/52/88/7/20 and version 0.1.72 stay unchanged.

## Gates

- Audit helper run: exit 0. `2026-07-28`: 165 passed / 27 failed checks (all
  not-scored tasks); `2025-11-25`: 82 passed / 0 failed checks; authorization
  metadata 2/2 on both revisions.
- `cd console && npm run lint`: exit 0.
- `cd console/agent-env-mcp-server && npm run verify:docs`: exit 0.
- `MCP_AIO_DIR=. node scripts/check-facts.mjs`: exit 0 (`facts match: 0.1.72`,
  388 tools in 52 groups, 88 test suites, 7 client profiles).
- `cd console && npm run security:scan`: exit 0; report refreshed only if the
  generated report changed.
