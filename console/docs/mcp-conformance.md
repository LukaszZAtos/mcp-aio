# Official MCP conformance audit (R253 / T52; refreshed R263, fixture adapter R264, baseline R274, summary R396, informational CI job R611)

**Date:** 2026-12-19 (R253 initial run on `c7a7c7f4`; R263 refresh on `259acedb`; R264 fixture adapter run on `aaec374f`; R274 baseline on `c841a1b9`)
**Base commit:** `c841a1b9` (`main` after R271/T62, R275 and R272/T67; the R264 audit run on `aaec374f` gave the same results)
**Previous run:** R253/R263 — 25 pass / 59 fail / 52 skip (136 total)
**Suite:** `@modelcontextprotocol/conformance@0.2.0` (published 2026-12-17, package gitHead `42652fa94e5797dab97380c765564ecb2d4ccbbe`)
**Requirements sets:** frozen `2026-07-28` and `2025-11-25` from the package
**Target:** locally started console `/mcp` (version 0.1.72, temporary `AGENT_ENV_HOME`, production build mode, default profile)

The dated audit and pinned summary remain the source of the numbers. Decision
D15 (whether the conformance CI job stays informational or becomes blocking)
is still open and belongs to the owner. R611 adds the informational job
described below; it runs for one week (until 2027-01-08) and does not block
merges while D15 is open. No threshold, ranking, frozen set, tool, profile,
version or fact changed.

Extension, pending and draft scenarios are recorded separately in
[`mcp-conformance-extensions.md`](mcp-conformance-extensions.md) (R271 / T62):
6 pass / 10 fail / 3 skip across 19 extension and draft scenarios, with 81
passed / 28 failed / 10 skipped checks (`@modelcontextprotocol/conformance@0.2.0`).
Those results do not change the audit numbers on this page (R264: 75 pass /
9 fail / 52 skip).

## How the run was made

The official `server` command has no `--header` option, while `/mcp` requires a
Bearer token. The helper `console/scripts/mcp-conformance-audit.mts` starts the
local console with a temporary home and `AGENT_ENV_UI_TOKEN`, listens on
`127.0.0.1:4321`, and puts a loopback proxy on `127.0.0.1:4322` in front of
`/mcp`. The proxy only adds `Authorization: Bearer <AGENT_ENV_UI_TOKEN>` and
forwards every method, path, header (including `Host` and `Origin`) and body
unchanged. There is no auth bypass in product code and no change to `/mcp`.

R264 adds a local fixture adapter. The helper passes three variables only to
the spawned console child process:

- `AGENT_ENV_CONFORMANCE_FIXTURES=1` enables the adapter;
- `NODE_OPTIONS=--import=file://<console>/scripts/mcp-conformance-fixtures.mjs`
  preloads `console/scripts/mcp-conformance-fixtures.mjs`;
- `AGENT_ENV_MRTR_STATE_KEY=<random per-run hex>` gives the fixture MRTR tools
  the same HMAC key that the runtime uses to verify `requestState`, so the real
  runtime codec checks the fixture state.

Normal console startup does not load the adapter. The adapter registers the
official suite's fixture tools, resources, templates and prompts on `McpServer`
instances, and adjusts the advertised completions capability for those
fixtures. The tested endpoint is still the real `/mcp` runtime with its real
SDK transports, validation, protocol versions, auth and MRTR state codec. No
audit result is manufactured: fixture handlers only provide the input data and
the exact fixture responses that the official scenario documentation asks the
server under test to implement (text/image/audio/embedded/mixed content,
logging, progress, errors, sampling/elicitation, MRTR input requests and signed
state, JSON Schema 2020-12 tool, resources, prompts and completion). The adapter
is not part of the 397-tool product catalogue.

From `console/`:

```sh
./node_modules/.bin/tsx scripts/mcp-conformance-audit.mts \
  --output-dir /tmp/mcp-conformance-audit-r264
```

The helper runs the equivalents of:

```sh
npx --yes @modelcontextprotocol/conformance@0.2.0 server \
  --url http://127.0.0.1:4322/mcp --requirements 2026-07-28 \
  --timeout 20000 --output-dir /tmp/mcp-conformance-audit-r264/server-2026-07-28
npx --yes @modelcontextprotocol/conformance@0.2.0 server \
  --url http://127.0.0.1:4322/mcp --requirements 2025-11-25 \
  --timeout 20000 --output-dir /tmp/mcp-conformance-audit-r264/server-2025-11-25
npx --yes @modelcontextprotocol/conformance@0.2.0 authorization \
  --url http://127.0.0.1:4321 --scenario authorization-server-metadata-endpoint \
  --spec-version 2026-07-28 --output-dir /tmp/mcp-conformance-audit-r264/auth-metadata-2026-07-28
npx --yes @modelcontextprotocol/conformance@0.2.0 authorization \
  --url http://127.0.0.1:4321 --scenario authorization-server-metadata-endpoint \
  --spec-version 2025-11-25 --output-dir /tmp/mcp-conformance-audit-r264/auth-metadata-2025-11-25
```

`--requirements` also runs the revision's `not_scored` server scenarios
(optional extensions, scenarios added after release and pending scenarios) and
reports them separately. The scenario tables below count a scenario as **pass**
only when every check in that scenario passed; **fail** means at least one
check failed. Skip means the scenario was not run.

## Summary — before (R253/R263) and after (R264)

| Scope | Before: pass / fail / skip | After: pass / fail / skip | Total |
| --- | ---: | ---: | ---: |
| Server `2026-07-28`, required | 11 / 26 / 0 | **37 / 0 / 0** | 37 |
| Server `2026-07-28`, not scored | 3 / 10 / 0 | **4 / 9 / 0** | 13 |
| Server `2025-11-25`, required | 8 / 22 / 0 | **30 / 0 / 0** | 30 |
| Server `2025-11-25`, not scored | 2 / 1 / 0 | **3 / 0 / 0** | 3 |
| Authorization server scenarios | 1 / 0 / 2 | 1 / 0 / 2 | 3 |
| MCP client scenarios (required) | 0 / 0 / 50 | 0 / 0 / 50 | 50 |
| **Total** | **25 / 59 / 52** | **75 / 9 / 52** | **136** |

Check-level totals printed by the suite:

| Revision / scope | Before | After (2026-12-19, R264) |
| --- | ---: | ---: |
| Server `2026-07-28` | 119 passed, 57 failed | **165 passed, 27 failed** (192 checks) |
| Server `2025-11-25` | 45 passed, 23 failed | **82 passed, 0 failed** (82 checks) |
| Authorization metadata | 2/2 on each revision | **2/2 on each revision** |

The fixture adapter clears **50 of the 59 baseline failures**: all 48 required
server failures across the two revisions plus the 2 pending `json-schema-2020-12`
failures. The only remaining 9 failing scenarios are the optional
`io.modelcontextprotocol/tasks` (SEP-2663) extension scenarios, all marked
not scored for `2026-07-28`. There is no open failure in any required scenario
of either revision; no server behavior was changed.

## What passed

Required server scenarios — **all pass**:

- **2026-07-28 (37/37):** `server-stateless`, `completion-complete`,
  `tools-list`, `tools-call-simple-text`, `tools-call-image`,
  `tools-call-audio`, `tools-call-embedded-resource`,
  `tools-call-mixed-content`, `tools-call-error`, `tools-call-with-progress`,
  `server-sse-multiple-streams`, `resources-list`, `resources-read-text`,
  `resources-read-binary`, `resources-templates-read`,
  `sep-2164-resource-not-found`, `prompts-list`, `prompts-get-simple`,
  `prompts-get-with-args`, `prompts-get-embedded-resource`,
  `prompts-get-with-image`, `dns-rebinding-protection`, `caching`,
  `input-required-result-basic-elicitation`,
  `input-required-result-basic-sampling`,
  `input-required-result-basic-list-roots`,
  `input-required-result-request-state`,
  `input-required-result-multiple-input-requests`,
  `input-required-result-multi-round`,
  `input-required-result-missing-input-response`,
  `input-required-result-non-tool-request`,
  `input-required-result-result-type`,
  `input-required-result-unsupported-methods`,
  `input-required-result-tampered-state`,
  `input-required-result-capability-check`,
  `input-required-result-ignore-extra-params`,
  `input-required-result-validate-input`.
- **2025-11-25 (30/30):** `server-initialize`, `logging-set-level`, `ping`,
  `tools-list`, `completion-complete`, `tools-call-simple-text`,
  `tools-call-image`, `tools-call-audio`, `tools-call-embedded-resource`,
  `tools-call-mixed-content`, `tools-call-error`, `tools-call-with-progress`,
  `tools-call-with-logging`, `tools-call-sampling`,
  `tools-call-elicitation`, `elicitation-sep1034-defaults`,
  `elicitation-sep1330-enums`, `server-sse-multiple-streams`, `resources-list`,
  `resources-read-text`, `resources-read-binary`, `resources-templates-read`,
  `resources-subscribe`, `resources-unsubscribe`, `prompts-list`,
  `prompts-get-simple`, `prompts-get-with-args`,
  `prompts-get-embedded-resource`, `prompts-get-with-image`,
  `dns-rebinding-protection`.

Not-scored server scenarios that passed:

- **2026-07-28:** `tasks-status-notifications` (extension),
  `json-schema-2020-12` (pending), `http-header-validation` (pending),
  `http-custom-header-server-validation` (pending).
- **2025-11-25:** `server-session-lifecycle` (added after release),
  `json-schema-2020-12` (pending), `server-sse-polling` (pending).

Authorization server:

- `authorization-server-metadata-endpoint` passed on both `2026-07-28` and
  `2025-11-25` (2/2 checks each): valid metadata and
  `client_id_metadata_document_supported=true`.

## Remaining failures (all optional tasks extension, not scored)

All remaining failures are in nine `not_scored` scenarios for the optional
`io.modelcontextprotocol/tasks` extension on `2026-07-28` (`reason: extension`;
the requirements file notes they are pending against the official reference
fixture). The product runtime advertises the tasks extension and enables it
only for the product's own long-running tools (`TASK_TOOLS`), not for the
suite's fixture tool names. The R264 adapter deliberately leaves those task
flows failing rather than simulating task state outside the real product task
extension. This is a fixture/extension coverage gap, not a required protocol
failure.

| Scenario | Checks | Failed check / cause |
| --- | ---: | --- |
| `tasks-lifecycle` | 1 pass, 8 fail | Missing task-enabled fixture tools `greet`, `slow_compute`, `failing_job`, `protocol_error_job`; `tasks-get-status-working` and `tasks-get-status-completed` are not testable because no task was created. |
| `tasks-capability-negotiation` | 3 pass, 2 fail | `separate server rejects undeclared client` and `per-request meta opt-in` call missing fixture tool `slow_compute`. |
| `tasks-wire-fields` | 1 pass, 3 fail | `slow_compute` missing for wire-field renames and related-task metadata; early-TTL check not testable without a created task. |
| `tasks-request-state-removal` | 1 pass, 1 fail | Setup calls missing fixture tool `slow_compute`. |
| `tasks-mrtr-input` | 1 pass, 3 fail | Missing task/MRTR fixture tools `confirm_delete` and `multi_input`. |
| `tasks-request-headers` | 2 pass, 3 fail | Missing fixture tools `greet` and `slow_compute`; mismatched `Mcp-Name` probe has no routing task from the preceding step. |
| `tasks-dispatch-and-envelope` | 4 pass, 5 fail | Missing fixture tools `failing_job`, `greet`, `slow_compute`. |
| `tasks-required-task-error` | 1 pass, 1 fail | `failing_job` is unknown, so `tools/call` returns `-32602` instead of `-32021` (`MissingRequiredClientCapability`). |
| `tasks-mrtr-composition` | 1 pass, 1 fail | Missing fixture tool `test_tool_with_task`. |

`tasks-status-notifications` has no scored checks and passes (0 pass / 0 fail).

## Fixtures supplied by the R264 adapter

- **Tools:** simple text, image, audio, embedded resource, mixed content,
  error, logging, progress, sampling, elicitation, SEP-1034 defaults, SEP-1330
  enums, JSON Schema 2020-12, MRTR input-required tools (elicitation, sampling,
  roots, request state, multiple inputs, multi-round, missing input, non-tool
  prompt, result type, unsupported methods, tampered state, capability check,
  ignore extra params, validate input, multi-round prompt) and server-stateless
  diagnostic tools (`test_missing_capability`, `test_streaming_elicitation`,
  `test_logging_tool`).
- **Resources:** `test://static-text`, `test://static-binary`,
  `test://watched-resource`, template `test://template/{id}/data`; subscribe and
  unsubscribe overrides for the watched resource.
- **Prompts:** simple, with arguments, embedded resource, image, and MRTR
  prompt; completion capability and `completion/complete` support for the
  fixture prompt arguments.
- **Protocol behavior:** real SDK handlers and transports handle initialize,
  sessions, stateless `_meta` envelope, headers, SSE, progress/logging
  notifications, MRTR `resultType`/`inputRequests`/`inputResponses` and HMAC
  `requestState` verification. For the legacy `elicitation-sep1330-enums`
  fixture only, the handler waits 100 ms before sending the server-to-client
  elicitation request so the legacy standalone GET SSE stream is open when the
  official suite reuses one process after `server-sse-multiple-streams`; this
  is a fixture timing adjustment, not a product protocol change.

## Expected-failures baseline (R274 / T66; refreshed R291; summary R396 / T127)

The pinned baseline is `console/scripts/mcp-conformance-expected-failures.yaml`.
It is tied to `@modelcontextprotocol/conformance@0.2.0` (gitHead
`42652fa94e5797dab97380c765564ecb2d4ccbbe`) and lists the **1 failing check**
in the optional, not-scored `tasks-required-task-error` scenario
(`tasks-required-task-error:sep-2663-server-returns-missing-capability-when-required`).
R291 removed the 26 earlier tasks entries after R285 made those checks pass.
Every entry is keyed per check as `<scenario>:<check-id>`; no whole-scenario
entry is allowed.

From `console/`:

```sh
./node_modules/.bin/tsx scripts/mcp-conformance-audit.mts \
  --output-dir /tmp/mcp-conformance-audit-r291-new \
  --expected-failures scripts/mcp-conformance-expected-failures.yaml
```

Without `--expected-failures` the helper behaves as before: it runs the audit
and treats a non-zero server run as informational while known fixture/tasks
failures remain. With the flag it reads the saved `checks.json` files from both
requirements runs, including the not-scored tasks scenarios (the suite's own
requirements baseline ignores `not_scored` scenarios), and compares every check
whose status is `FAILURE` against the baseline:

- **New failure (regression):** a `FAILURE` check `<scenario>:<check-id>` that
  is not in the baseline is reported under
  `[audit] unexpected failures (regressions, not in baseline):` as
  `NEW <scenario>:<check-id>`. The helper exits 1.
- **Stale entry:** a baseline entry for which no run reports `FAILURE` is
  reported under
  `[audit] stale baseline entries (now passing, skipped, or absent):` as
  `STALE <scenario>:<check-id>`. This covers a check that now passes, is
  skipped, or disappears/renames. The helper exits 1.
- **Expected:** a listed check still fails and matches the baseline. When every
  failure is listed and there are no stale entries, the helper prints
  `[audit] baseline OK: all failures are expected and no stale entries` and
exits 0.

`WARNING` checks (SHOULD recommendations) are not treated as `FAILURE` by this
helper, so they do not enter the baseline or trigger a regression; only
`FAILURE` counts, matching the audit pass/fail totals above. A missing,
malformed or duplicate-entry baseline file exits 1 before the suite run.
No blocking CI gate was added; D15 remains open (R611 adds the informational job above).

## Machine-checked summary (R396 / T127)

R396 adds a machine-checked JSON summary and exit check for the same pinned
0.2.0 baseline. From `console/`, with saved artifacts from an audit run:

```sh
./node_modules/.bin/tsx scripts/mcp-conformance-audit.mts \
  --output-dir /tmp/mcp-conformance-audit-r291-new \
  --expected-failures scripts/mcp-conformance-expected-failures.yaml \
  --summary-out /tmp/mcp-conformance-summary.json \
  --summary-only
```

`--summary-only` reads `server-2026-07-28`, `server-2025-11-25` and both
`auth-metadata-*` directories without starting the console or the network
suite. It writes the summary JSON and exits 0 only when both server revisions
are present, authorization metadata has no failure, and the baseline has no
unexpected or stale entries; any unexpected failure or stale entry exits 1.
The full audit run accepts `--summary-out PATH` too and writes the same summary
after the live suite. On the saved R291 artifacts the summary reports
`2026-07-28` 192 passed / 1 expected failure, `2025-11-25` 82 passed / 0
failures, auth metadata 2/2 on both revisions, baseline 1 matched, 0 unexpected,
0 stale: exit 0. No workflow job was added; D15 remains open. Research entry:
[`r396-conformance-summary.md`](research/r396-conformance-summary.md); proof:
[`r396-round35-next.md`](proof/r396-round35-next.md).

## SEP-3371 requirement watchlist (R408 / T136)

The in-motion conformance requirement set from PR #632 is tracked separately in
[`mcp-conformance-watchlist.md`](mcp-conformance-watchlist.md) and its
machine-readable data [`mcp-conformance-watchlist.json`](mcp-conformance-watchlist.json).
Review date 2026-12-20: PR #632 is open and blocked, SEP-3371 PR #3371 is open,
and neither is in pinned 0.2.0. The watchlist has 36 requirements (19 tested,
11 not testable over the wire, 6 excluded by choice), all currently `watched`,
with earliest possible binding date 2027-03-30 and next review 2027-01-08.
No workflow job was added; D15 remains open. From `console/`:

```sh
npx tsx scripts/mcp-conformance-watchlist.mts --check
```

The checker rejects a requirement marked `resolved` unless it has both
implementation and test evidence, and it rejects count/ID drift, baseline drift
from the one-entry 0.2.0 baseline, and any conformance workflow job while D15 is
open. The existing suite tests it in section 12c of
`tests/transport-conformance.test.ts`.

## Host-practice progressive discovery check (R399 / T128)

Host practice recommends a gateway schema inside the 1%–5% share of the
context window and appending newly discovered tools after the static prefix.
From `console/`:

```sh
npx tsx scripts/progressive-discovery-check.mts
```

The check starts fresh local servers with zero upstreams, asserts that the
gateway `tools/list` payload stays in the 2,000–10,000 token band of a
200,000-token window, compares `tools/list` order across two fresh processes,
checks all 7 profile prefix hashes before and after `tool_search` and
`tool_describe`, and uses a real local upstream stub to prove that a discovered
tool stays out of the static list and appends at the end without reordering the
existing tools. Proof: [`r399-progressive-discovery.md`](proof/r399-progressive-discovery.md).

## Skips and reasons

| Scenario / group | Revision | Reason |
| --- | --- | --- |
| `authorization-code-grant` | auth (both) | Requires a registered OAuth client with redirect URI `http://127.0.0.1:3000/callback` and a human to open the authorization URL, log in and approve consent in a browser; the audit was non-interactive. Follow-up: automate DCR/CIMD client setup and consent-form submission, or run it in a browser-based check. |
| `dpop` | auth (draft only) | Draft/extension scenario, not in either required server set; DPoP is off by default (`AGENT_ENV_OAUTH_DPOP_ENABLED=0`) and the local metadata has no `dpop_signing_alg_values_supported`. It also needs an authorization-code flow. Follow-up only if DPoP moves toward the default. |
| MCP client scenarios, 32 required (`2026-07-28`) | client | These test an MCP **client** against the suite's test server, not the `/mcp` server endpoint. Client role was out of scope for this audit. |
| MCP client scenarios, 18 required (`2025-11-25`) | client | Same reason: client-side role, not the server endpoint. |
| Client extensions / added-after-release scenarios | client | Not part of the server audit; skipped with the client role. |

## What the failures mean

1. **Required protocol conformance is now fully green.** With the local fixture
   adapter, all 37 required `2026-07-28` scenarios and all 30 required
   `2025-11-25` server scenarios pass, plus authorization metadata 2/2 on both
   revisions. The prior failures were missing official fixture names, not
   hidden protocol regressions.
2. **The only remaining failures are optional tasks extension scenarios.** They
   are marked not scored (`extension`) by the frozen requirements sets and are
   documented above per scenario. They need task-enabled fixture tools in the
   product task extension if SEP-2663 is promoted; no required behavior is
   missing in this audit.
3. **No real protocol gap was left open.** The adapter resolves the fixture
   surface on the unchanged real `/mcp` runtime. No product server behavior
   was changed; one legacy fixture timing wait was added in the adapter for the
   `elicitation-sep1330-enums` push request.
4. **No blocking CI gate was added.** D15 is still a decision. R611 adds the
   informational job (one week, until 2027-01-08) described above; making it
   blocking is the owner's D15 decision.

Proof: `console/docs/proof/r253-t52-mcp-conformance.md` (initial run),
`console/docs/proof/r263-conformance-refresh.md` (R263 refresh) and
`console/docs/proof/r264-conformance-fixtures.md` (R264 fixture adapter). Raw
artifacts from the R264 run were written under `/tmp/mcp-conformance-audit-r264`;
they are temporary and not committed.

## R611 informational conformance CI job (D15 still open)

R611 runs the pinned official suite on every push to `main` in the `conformance`
job of `.github/workflows/ci.yml` (display name `Official conformance audit
(informational)`). It uses the same helper and fixture adapter as the manual
audit, not a mock:

- `@modelcontextprotocol/conformance@0.2.0` is pinned through
  `CONFORMANCE_VERSION: '0.2.0'`; the installed CLI directory `.conformance-cli`
  is cached with key `<os>-conformance-0.2.0`, so a cache hit runs the cached
  binary through `MCP_CONFORMANCE_BIN` with no npx download. A cache miss runs
  `npm install --prefix .conformance-cli --no-save @modelcontextprotocol/conformance@0.2.0`.
- The job runs `console/scripts/mcp-conformance-audit.mts` against the local
  fixture adapter with `--expected-failures scripts/mcp-conformance-expected-failures.yaml`
  (the one-entry baseline) and `--summary-out $RUNNER_TEMP/mcp-conformance-summary.json`.
- It prints the server and authorization counts, baseline result and exit codes
  in the job log and uploads `mcp-conformance-summary.json` and
  `mcp-conformance.log` as the `mcp-conformance` artifact.
- The job has `continue-on-error: true` for one week from 2027-01-01 until
  2027-01-08, so a red audit or a network flake does not block merges while D15
  is open. A network failure is recorded as a flake in the round proof; no
  assertion is weakened. When the owner decides D15, remove
  `continue-on-error: true` to make the same job blocking, or delete the job to
  keep the audit manual.

The watchlist checker (`scripts/mcp-conformance-watchlist.mts --check`) now
expects this informational job while D15 is open and rejects a blocking
conformance job (one without `continue-on-error: true`). `console/tests/r611-testability.test.ts`
checks the job, the pinned version, the cache key, the expected-failures file,
the saved summary and the watchlist rule.

The first CI run on `708b54c5` (run 53209583480, job 164775115859) exposed a
redaction regression: the shared redactor masked `params.progressToken` in
`notifications/progress` to `[REDACTED]`, so the official client received no
progress notifications (`tools-call-with-progress`) and the counts were 191/2
and 81/1. Commit `15d1d3d8` adds `redactProgressNotificationLine` to keep the
client's token while every other field stays redacted. On `15d1d3d8` the job
(run 53217624021, job 164800585961) passes: 192 passed / 1 expected failure on
`2026-07-28`, 82 passed / 0 failures on `2025-11-25`, auth metadata 2/2 on both
revisions, baseline 1 matched / 0 unexpected / 0 stale, exit code 0.

## R582 deterministic A-F score from the pinned summary

The grade is computed only from the committed summary `console/docs/mcp-conformance-summary.json`
(pinned suite `0.2.0`, audit `2026-12-19`, base commit `c841a1b9`, summary SHA-256
`4c126d3c362016696bd933ff32fdb40c3061c93f4576d503282cd69028d8e1b6`). The score
never starts the live suite or a new CI job; D15 stays open.

**Formula (named constants in `console/agent-env-mcp-server/src/lib/conformance-score.ts`):**

| Component | Weight | Input |
| --- | ---: | --- |
| Server conformance `2026-07-28` | 50 | `passed / (passed + failures)`, skipped/warnings/info excluded |
| Server conformance `2025-11-25` | 25 | `passed / (passed + failures)` |
| Authorization metadata (both revisions) | 15 | auth `passed / (passed + failed)` across both revisions |
| Expected-failures baseline integrity | 10 | `100 - unexpected * 25 - stale * 15` percentage points |

Score is the sum of `weight * percentage / 100`, rounded to 1 decimal. Grade
thresholds: **A >= 95**, **B >= 85**, **C >= 70**, **D >= 60**, **F < 60**.
An expected baseline entry (currently the single optional
`tasks-required-task-error:sep-2663-...` semantic difference) is not a regression:
it stays in the gap list, lowers the server 2026 component by the same ratio as
the raw audit, and does not get penalized again. An unexpected baseline failure
costs 25 points inside the 10-point baseline component; a stale entry costs 15.
A missing revision or missing auth result is marked `measured: false` and
`notMeasured`, gives 0 component points and a "not measured" gap - never a fake A.
Skipped checks and the separate optional/extension sweep are not scored; the
missing extension sweep is listed as `notMeasured: ["optional-extensions"]`.

**Current pinned result:** grade **A**, score **99.7 / 100** (2026-07-28
192/193 -> 49.7; 2025-11-25 82/82 -> 25; authorization 4/4 -> 15; baseline 100% -> 10).
Every gap names the requirement, check ID/revision, category/severity, affected
score flag, code location (`path` + `note`) and the action that raises the grade.

**Reproduce / consume:**

```sh
cd console
npx tsx scripts/mcp-conformance-score.mts --out docs/mcp-conformance-score.json
```

- `console/scripts/mcp-conformance-score.mts` writes/prints schema-versioned `console/docs/mcp-conformance-score.json`.
- `GET /api/conformance/score` (`traces:read`) returns the same deterministic object from the shipped summary copy.
- Quality view shows the grade, pins, components and gap list (`data-conformance-score`).
- Invalid schema versions, duplicate baseline entries, wrong check counts and a
  suite/SHA-256 pin mismatch are rejected; repeated calls give identical JSON.
- Tests: `console/tests/r582-conformance-score.test.ts`; proof: `console/docs/proof/R582-audit.md`.
