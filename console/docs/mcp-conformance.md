# Official MCP conformance audit (R253 / T52; refreshed R263)

**Date:** 2026-12-19 (R253 initial run on `c7a7c7f4`; R263 refresh on `259acedb`)
**Base commit:** `259acedb` (`main` after R260; tracked tree clean, audit helper unchanged from R253)
**Previous run:** `c7a7c7f4` (2026-12-19, R253) — same suite version and same scenario results
**Suite:** `@modelcontextprotocol/conformance@0.2.0` (published 2026-12-17, package gitHead `42652fa94e5797dab97380c765564ecb2d4ccbbe`)
**Requirements sets:** frozen `2026-07-28` and `2025-11-25` from the package
**Target:** locally started console `/mcp` (version 0.1.72, temporary `AGENT_ENV_HOME`, production build mode, default profile)

This is a one-time audit, not a CI gate. Decision D15 (whether to add an
informational or blocking conformance job) is still open; this round changes no
workflow, threshold, gate, ranking, frozen set or tool. R263 reran the same
pinned suite and command on commit `259acedb` after R251, R252 and R260. No
scenario result changed: the pass/fail/skip counts, failed checks and fixture
reasons below are identical to the R253 run, and no new pass or fail was caused
by those rounds.

## How the run was made

The official `server` command has no `--header` option, while `/mcp` requires a
Bearer token. The helper `console/scripts/mcp-conformance-audit.mts` starts the
local console with a temporary home and `AGENT_ENV_UI_TOKEN`, listens on
`127.0.0.1:4321`, and puts a loopback proxy on `127.0.0.1:4322` in front of
`/mcp`. The proxy only adds `Authorization: Bearer <AGENT_ENV_UI_TOKEN>` and
forwards every method, path, header (including `Host` and `Origin`) and body
unchanged. There is no auth bypass in product code and no change to `/mcp`.

From `console/` (R263 refresh command; R253 used `--output-dir /tmp/mcp-conformance-audit` with the same helper and arguments):

```sh
./node_modules/.bin/tsx scripts/mcp-conformance-audit.mts \
  --output-dir /tmp/mcp-conformance-audit-r263
```

The helper runs the equivalents of:

```sh
npx --yes @modelcontextprotocol/conformance@0.2.0 server \
  --url http://127.0.0.1:4322/mcp --requirements 2026-07-28 \
  --timeout 20000 --output-dir /tmp/mcp-conformance-audit-r263/server-2026-07-28
npx --yes @modelcontextprotocol/conformance@0.2.0 server \
  --url http://127.0.0.1:4322/mcp --requirements 2025-11-25 \
  --timeout 20000 --output-dir /tmp/mcp-conformance-audit-r263/server-2025-11-25
npx --yes @modelcontextprotocol/conformance@0.2.0 authorization \
  --url http://127.0.0.1:4321 --scenario authorization-server-metadata-endpoint \
  --spec-version 2026-07-28 --output-dir /tmp/mcp-conformance-audit-r263/auth-metadata-2026-07-28
npx --yes @modelcontextprotocol/conformance@0.2.0 authorization \
  --url http://127.0.0.1:4321 --scenario authorization-server-metadata-endpoint \
  --spec-version 2025-11-25 --output-dir /tmp/mcp-conformance-audit-r263/auth-metadata-2025-11-25
```

`--requirements` also runs the revision's `not_scored` server scenarios
(optional extensions, scenarios added after release and pending scenarios) and
reports them separately. The scenario tables below count a scenario as **pass**
only when every check in that scenario passed; **fail** means at least one
check failed. Skip means the scenario was not run.

## Summary

| Scope | Pass | Fail | Skip | Total |
| --- | ---: | ---: | ---: | ---: |
| Server `2026-07-28`, required | 11 | 26 | 0 | 37 |
| Server `2026-07-28`, not scored | 3 | 10 | 0 | 13 |
| Server `2025-11-25`, required | 8 | 22 | 0 | 30 |
| Server `2025-11-25`, not scored | 2 | 1 | 0 | 3 |
| Authorization server scenarios | 1 | 0 | 2 | 3 |
| MCP client scenarios (required) | 0 | 0 | 50 | 50 |
| **Total** | **25** | **59** | **52** | **136** |

Check-level totals printed by the suite:

- `2026-07-28`: **119 passed, 57 failed** checks across 50 server scenarios.
- `2025-11-25`: **45 passed, 23 failed** checks across 33 server scenarios.
- Authorization metadata: **2/2 passed** on each revision (the same scenario
  counted once in the scenario totals above).

R263 comparison: all summary and check-level totals are unchanged from R253
(25 pass, 59 fail, 52 skip, 136 total; 119/57 checks for `2026-07-28`, 45/23
checks for `2025-11-25`, 2/2 auth metadata checks on each revision). There is
no new pass and no new fail from R251, R252 or R260. Failures remain the
missing official fixture harness described below, not hidden or reclassified.

## What passed

Required server scenarios:

- **2026-07-28 (11):** `tools-list`, `server-sse-multiple-streams`,
  `resources-list`, `sep-2164-resource-not-found`, `prompts-list`,
  `dns-rebinding-protection`, `caching`,
  `input-required-result-missing-input-response`,
  `input-required-result-unsupported-methods`,
  `input-required-result-ignore-extra-params`,
  `input-required-result-validate-input`.
- **2025-11-25 (8):** `server-initialize`, `logging-set-level`, `ping`,
  `tools-list`, `server-sse-multiple-streams`, `resources-list`, `prompts-list`,
  `dns-rebinding-protection`.

The passed checks include stateless 2026-07-28 request handling, deterministic
`tools/list`, tool-name format, resource-not-found behavior, caching metadata,
origin/host validation, legacy initialize/session lifecycle and legacy
`ping`/logging.

Not-scored server scenarios that passed:

- **2026-07-28:** `tasks-status-notifications` (extension),
  `http-header-validation` (pending), `http-custom-header-server-validation`
  (pending).
- **2025-11-25:** `server-session-lifecycle` (added after release),
  `server-sse-polling` (pending).

Authorization server:

- `authorization-server-metadata-endpoint` passed on both `2026-07-28` and
  `2025-11-25` (2/2 checks each): valid metadata and
  `client_id_metadata_document_supported=true`.

## Failures and follow-up work

All required failures below happen **before** the scenario can test a protocol
requirement: the official suite calls fixed fixture names (`test_simple_text`,
`test://static-text`, `test_simple_prompt`, `slow_compute` and similar) that are
not part of the production MCP-AIO catalogue. The run does not show a protocol
regression; it shows that the suite's fixture surface does not exist on `/mcp`.
The follow-up is a **local fixture adapter** for the conformance run (enabled
only by the audit helper or an explicit test flag), not adding fixture tools to
the 382-tool product catalogue.

### Server `2026-07-28`, required (11 pass, 26 fail)

| Scenario | Failed check / cause |
| --- | --- |
| `server-stateless` | 24/28 checks pass. Four checks are "Not testable" because diagnostic tools `test_missing_capability`, `test_streaming_elicitation` and `test_logging_tool` are not listed. Follow-up: add them to the fixture adapter and rerun. |
| `completion-complete` | Prompt `test_prompt_with_arguments` not found. Fixture prompt missing. |
| `tools-call-simple-text` | Tool `test_simple_text` not found. Fixture tool missing. |
| `tools-call-image` | Tool `test_image_content` not found. Fixture tool missing. |
| `tools-call-audio` | Tool `test_audio_content` not found. Fixture tool missing. |
| `tools-call-embedded-resource` | Tool `test_embedded_resource` not found. Fixture tool missing. |
| `tools-call-mixed-content` | Tool `test_multiple_content_types` not found. Fixture tool missing. |
| `tools-call-error` | Tool `test_error_handling` not found. Fixture tool missing. |
| `tools-call-with-progress` | Tool `test_tool_with_progress` not found. Fixture tool missing. |
| `resources-read-text` | Resource `test://static-text` not found. Fixture resource missing. |
| `resources-read-binary` | Resource `test://static-binary` not found. Fixture resource missing. |
| `resources-templates-read` | Resource `test://template/123/data` not found. Fixture template missing. |
| `prompts-get-simple` | Prompt `test_simple_prompt` not found. Fixture prompt missing. |
| `prompts-get-with-args` | Prompt `test_prompt_with_arguments` not found. Fixture prompt missing. |
| `prompts-get-embedded-resource` | Prompt `test_prompt_with_embedded_resource` not found. Fixture prompt missing. |
| `prompts-get-with-image` | Prompt `test_prompt_with_image` not found. Fixture prompt missing. |
| `input-required-result-basic-elicitation` | Tool `test_input_required_result_elicitation` not found. Fixture MRTR tool missing. |
| `input-required-result-basic-sampling` | Tool `test_input_required_result_sampling` not found. Fixture MRTR tool missing. |
| `input-required-result-basic-list-roots` | Tool `test_input_required_result_list_roots` not found. Fixture MRTR tool missing. |
| `input-required-result-request-state` | Tool `test_input_required_result_request_state` not found. Fixture MRTR tool missing. |
| `input-required-result-multiple-input-requests` | Tool `test_input_required_result_multiple_inputs` not found. Fixture MRTR tool missing. |
| `input-required-result-multi-round` | Did not get the expected initial `InputRequiredResult`; prerequisite fixture MRTR tool is missing. |
| `input-required-result-non-tool-request` | Prompt `test_input_required_result_prompt` not found. Fixture MRTR prompt missing. |
| `input-required-result-result-type` | Tool `test_input_required_result_elicitation` not found. Fixture MRTR tool missing. |
| `input-required-result-tampered-state` | Prerequisite failed: could not get the initial `InputRequiredResult` with `requestState`; fixture MRTR tool missing. |
| `input-required-result-capability-check` | Tool `test_input_required_result_capabilities` not found. Fixture MRTR tool missing. |

### Server `2026-07-28`, not scored (3 pass, 10 fail)

These do not affect the 2026-07-28 pass rate.

| Scenario | Result | Reason / follow-up |
| --- | --- | --- |
| `tasks-lifecycle` | Fail (extension) | Optional `io.modelcontextprotocol/tasks` (SEP-2663) fixture tools `greet`, `slow_compute`, `failing_job`, `protocol_error_job`, `test_tool_with_task` are missing; two checks are not testable without a created task. Follow-up: tasks extension fixture only if tasks are promoted. |
| `tasks-capability-negotiation` | Fail (extension) | Fixture tool `slow_compute` missing. Optional extension. |
| `tasks-wire-fields` | Fail (extension) | Fixture tool `slow_compute` missing; dependent checks not testable. Optional extension. |
| `tasks-request-state-removal` | Fail (extension) | Fixture tool `slow_compute` missing. Optional extension. |
| `tasks-mrtr-input` | Fail (extension) | Fixture tools `confirm_delete`, `multi_input` missing. Optional extension. |
| `tasks-request-headers` | Fail (extension) | Fixture tools `greet` and `slow_compute` missing; dependent negative probe unavailable. Optional extension. |
| `tasks-dispatch-and-envelope` | Fail (extension) | Fixture tools `failing_job`, `greet`, `slow_compute` missing. Optional extension. |
| `tasks-status-notifications` | Pass (extension) | No failure. Optional extension. |
| `tasks-required-task-error` | Fail (extension) | `failing_job` missing, so `tools/call` returned `-32602` instead of `-32021`. Optional extension; recheck with fixture tool. |
| `tasks-mrtr-composition` | Fail (extension) | Fixture tool `test_tool_with_task` missing. Optional extension. |
| `json-schema-2020-12` | Fail (pending) | Pending scenario calls `json_schema_2020_12_tool`, which is missing. Not scored; follow-up: fixture tool, then rerun. |
| `http-header-validation` | Pass (pending) | No failure. |
| `http-custom-header-server-validation` | Pass (pending) | No failure. |

### Server `2025-11-25`, required (8 pass, 22 fail)

| Scenario | Failed check / cause |
| --- | --- |
| `completion-complete` | Prompt `test_prompt_with_arguments` not found. Fixture prompt missing. |
| `tools-call-simple-text` | Tool `test_simple_text` not found. Fixture tool missing. |
| `tools-call-image` | Tool `test_image_content` not found. Fixture tool missing. |
| `tools-call-audio` | Tool `test_audio_content` not found. Fixture tool missing. |
| `tools-call-embedded-resource` | Tool `test_embedded_resource` not found. Fixture tool missing. |
| `tools-call-mixed-content` | Tool `test_multiple_content_types` not found. Fixture tool missing. |
| `tools-call-with-logging` | Tool `test_tool_with_logging` not found. Fixture tool missing. |
| `tools-call-error` | Tool `test_error_handling` not found. Fixture tool missing. |
| `tools-call-with-progress` | Tool `test_tool_with_progress` not found. Fixture tool missing. |
| `tools-call-sampling` | Tool `test_sampling` not found. Fixture tool missing. |
| `tools-call-elicitation` | Tool `test_elicitation` not found. Fixture tool missing. |
| `elicitation-sep1034-defaults` | Tool `test_elicitation_sep1034_defaults` not found. Fixture tool missing. |
| `elicitation-sep1330-enums` | Tool `test_elicitation_sep1330_enums` not found. Fixture tool missing. |
| `resources-read-text` | Resource `test://static-text` not found. Fixture resource missing. |
| `resources-read-binary` | Resource `test://static-binary` not found. Fixture resource missing. |
| `resources-templates-read` | Resource `test://template/123/data` not found. Fixture template missing. |
| `resources-subscribe` | Resource `test://watched-resource` is not subscribable (unknown fixture URI; the server rejects unknown/stable subscriptions). Fixture resource missing. |
| `resources-unsubscribe` | Same missing `test://watched-resource` fixture. |
| `prompts-get-simple` | Prompt `test_simple_prompt` not found. Fixture prompt missing. |
| `prompts-get-with-args` | Prompt `test_prompt_with_arguments` not found. Fixture prompt missing. |
| `prompts-get-embedded-resource` | Prompt `test_prompt_with_embedded_resource` not found. Fixture prompt missing. |
| `prompts-get-with-image` | Prompt `test_prompt_with_image` not found. Fixture prompt missing. |

### Server `2025-11-25`, not scored (2 pass, 1 fail)

| Scenario | Result | Reason / follow-up |
| --- | --- | --- |
| `server-session-lifecycle` | Pass (added after release) | No failure. |
| `json-schema-2020-12` | Fail (pending) | Pending scenario calls `json_schema_2020_12_tool`, which is missing. Not scored; same fixture follow-up as above. |
| `server-sse-polling` | Pass (pending) | No failure. |

## Skips and reasons

| Scenario / group | Revision | Reason |
| --- | --- | --- |
| `authorization-code-grant` | auth (both) | Requires a registered OAuth client with redirect URI `http://127.0.0.1:3000/callback` and a human to open the authorization URL, log in and approve consent in a browser; the audit was non-interactive. Follow-up: automate DCR/CIMD client setup and consent-form submission, or run it in a browser-based check. |
| `dpop` | auth (draft only) | Draft/extension scenario, not in either required server set; DPoP is off by default (`AGENT_ENV_OAUTH_DPOP_ENABLED=0`) and the local metadata has no `dpop_signing_alg_values_supported`. It also needs an authorization-code flow. Follow-up only if DPoP moves toward the default. |
| MCP client scenarios, 32 required (`2026-07-28`) | client | These test an MCP **client** against the suite's test server, not the `/mcp` server endpoint. Client role was out of scope for this audit. |
| MCP client scenarios, 18 required (`2025-11-25`) | client | Same reason: client-side role, not the server endpoint. |
| Client extensions / added-after-release scenarios | client | Not part of the server audit; skipped with the client role. |

## What the failures mean

1. **The core server wire behavior is healthy.** Every scenario that can run
   without the suite's fixed fixture names passed, including stateless
   `2026-07-28`, deterministic tool listing, legacy initialize/session rules,
   headers/origin checks and authorization-server metadata.
2. **The remaining required failures are a missing fixture harness, not a
   product bug shown by this run.** The suite assumes a reference test server
   with fixed tools/resources/prompts; MCP-AIO exposes real product tools
   instead. Those checks did not exercise the claimed protocol feature until a
   fixture adapter exists.
3. **Optional/pending scenarios are visible, not hidden.** Tasks extension
   failures are expected without SEP-2663 support and are not required for
   2026-07-28. The pending `json-schema-2020-12` failure is the same missing
   fixture tool.
4. **No blocking CI gate was added.** D15 is still a decision. The research
   plan suggests an informational job after T52 and blocking after two clean
   weeks; a fixture adapter should come first so a gate reports protocol
   conformance rather than missing fixture names.

Proof: `console/docs/proof/r253-t52-mcp-conformance.md` (initial run) and
`console/docs/proof/r263-conformance-refresh.md` (R263 refresh). Raw artifacts
from the refresh were written under `/tmp/mcp-conformance-audit-r263`; they
are temporary and not committed.
