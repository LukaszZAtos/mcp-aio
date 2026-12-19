# MCP conformance extension and draft scenario sweep (R271 / T62)

**Date:** 2026-12-19 (R271)
**Base commit:** `45259575` (`main` after R270; tracked tree clean)
**Suite:** `@modelcontextprotocol/conformance@0.2.0` (published 2026-12-17, package gitHead `42652fa94e5797dab97380c765564ecb2d4ccbbe`, same package as the R263 audit)
**Target:** locally started console `/mcp` (version 0.1.72, temporary `AGENT_ENV_HOME`, default profile, Bearer token through a loopback proxy)
**Scope:** extension and draft/pending scenarios only. Required `2026-07-28` and `2025-11-25` results are in [`mcp-conformance.md`](mcp-conformance.md) (R253 / R263, refreshed by R264: 75 pass / 9 fail / 52 skip) and are not repeated or changed here.

This is a one-time sweep, not a CI gate. Decision D15 (whether a conformance
job runs in CI, and whether it blocks) stays open. No workflow, threshold,
gate, ranking, frozen set, tool, profile or version changed. No fixture tool
was added to the 382-tool catalogue. The audit helper and
`console/docs/mcp-conformance.md` were not edited by R271; this page is now
linked from [`mcp-conformance.md`](mcp-conformance.md).

## How the run was made

From `console/` with the pinned suite (no change to the audit helper):

```sh
node /tmp/r271-run.mjs
```

The temporary script (not committed; kept under `/tmp`) started the console on
`127.0.0.1:4341` with a temporary `AGENT_ENV_HOME` and `AGENT_ENV_UI_TOKEN`,
put a loopback proxy on `127.0.0.1:4342` that only adds
`Authorization: Bearer <token>` to `/mcp`, and ran the equivalents of:

```sh
npx --yes @modelcontextprotocol/conformance@0.2.0 server \
  --url http://127.0.0.1:4342/mcp --suite all --timeout 15000 \
  --output-dir /tmp/mcp-conformance-ext-r271/server-all
npx --yes @modelcontextprotocol/conformance@0.2.0 server \
  --url http://127.0.0.1:4342/mcp --suite draft --timeout 15000 \
  --output-dir /tmp/mcp-conformance-ext-r271/server-draft
npx --yes @modelcontextprotocol/conformance@0.2.0 authorization \
  --url http://127.0.0.1:4341 --scenario authorization-server-metadata-endpoint \
  --spec-version draft --output-dir /tmp/mcp-conformance-ext-r271/auth-meta-draft
npx --yes @modelcontextprotocol/conformance@0.2.0 authorization \
  --url http://127.0.0.1:4341 --scenario dpop --spec-version draft --port 3900 \
  --output-dir /tmp/mcp-conformance-ext-r271/auth-dpop-draft
```

Raw artifacts are temporary and not committed:
`/tmp/mcp-conformance-ext-r271/` (per-scenario `checks.json`) and the logs
`/tmp/r271-run.log`, `/tmp/mcp-conformance-ext-r271/*.log`. `--suite all` ran
53 server scenarios (158 passed checks, 57 failed checks). `--suite draft`
reported `the draft suite is empty — no scenario targets a requirement newer
than 2026-07-28 yet` and ran 0 scenarios. `--requirements` also runs the
revision's not-scored scenarios; R263 already recorded those results.

## Summary of the extension and draft sweep

A scenario counts as **pass** when it has at least one passing check and no
failing check; **skip** when all its checks were skipped (or it ran 0 checks);
**fail** when at least one check failed. Skips inside a passing scenario are
noted in the table.

| Scope | Pass | Fail | Skip | Total |
| --- | ---: | ---: | ---: | ---: |
| Skills extension (SEP-2640, `io.modelcontextprotocol/skills`) | 3 | 0 | 0 | 3 |
| Tasks extension (SEP-2663, `io.modelcontextprotocol/tasks`) | 0 | 9 | 1 | 10 |
| Pending / draft server scenarios (`json-schema-2020-12`, `http-header-validation`, `http-custom-header-server-validation`) | 2 | 1 | 0 | 3 |
| Authorization server draft (`authorization-server-metadata-endpoint`, `dpop`, plus `authorization-code-grant` recorded as skip) | 1 | 0 | 2 | 3 |
| **Total** | **6** | **10** | **3** | **19** |

Check-level totals for the same scope: **81 passed, 28 failed, 10 skipped**.
Skills checks: 39 passed, 0 failed, 6 skipped. Tasks checks: 15 passed, 27
failed, 1 skipped. Pending/draft server checks: 25 passed, 1 failed, 0 skipped.
Authorization draft checks: 2 passed, 0 failed, 3 skipped.

For context only (unchanged from R263): the required `2026-07-28` run in the
same `--suite all` pass also ran 37 required server scenarios (11 pass, 26 fail,
all missing fixture names) and `server-stateless` passed 24 of 30 checks with
4 fixture-only failures and one SHOULD warning.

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
All mandatory SEP-2640 scenarios pass:

| Scenario | Result | Checks | Notes |
| --- | --- | --- | --- |
| `sep-2640-skills-enumeration` | **Pass** | 32 pass, 0 fail, 0 skip | Capability declaration, `skills/list` response shape, cursor pagination, atomic entries, `skills/get`, URI rules, digest/manifest fields, wire schema. |
| `sep-2640-skills-manifest` | **Pass** | 6 pass, 0 fail, 0 skip | `SKILL.md` resource served with `text/markdown`, name and description match frontmatter, final segment equals the skill name, `_meta` prefix, wire schema. |
| `sep-2640-skills-directory` | **Pass** (optional checks skipped) | 1 pass, 0 fail, 6 skip | The server does not declare `directoryRead: true`, so the suite skips the optional `resources/directory/read` checks (`sep-2640-capability-directory-read-flag`, `-method-registered`, `-result-resources-shape`, `-subdir-mimetype`, `-invalid-params`, `-pagination`). `wire-schema-valid` passes. |

No product bug found in the Skills extension. The skipped optional checks are a
feature gap only if a host asks for `resources/directory/read`; the server
intentionally does not advertise it. Follow-up (optional): declare
`directoryRead: true` and serve `resources/directory/read` for skill folders
if SEP-2640 keeps that flag.

## Tasks extension (SEP-2663)

The server declares `io.modelcontextprotocol/tasks` and has real task behavior
in `console/agent-env-mcp-server/src/lib/tasks-extension.ts`, but the suite's
scenarios drive it through fixed reference fixture tools (`greet`,
`slow_compute`, `failing_job`, `protocol_error_job`, `confirm_delete`,
`multi_input`, `test_tool_with_task`) that are not in the product catalogue.
No fixture tool was added. Result: 0 pass, 9 fail, 1 skip; 15 checks pass, 27
fail, 1 skip.

| Scenario | Result | Passed / failed / skipped checks | Cause |
| --- | --- | --- | --- |
| `tasks-status-notifications` | Skip | 0 / 0 / 1 | Suite-side skip: "SEP-2663 delivers notifications/tasks via the SEP-2575 subscriptions/listen stream, not via the tools/call POST SSE response that the prior harness observed. The harness needs a rewrite against the new channel; tracked as a follow-up." Not a product result. |
| `tasks-lifecycle` | Fail | 1 / 8 / 0 | Fixture tools `greet`, `slow_compute`, `failing_job`, `protocol_error_job` not found; two checks "not testable: no task was created". Only `wire-schema-valid` passed. |
| `tasks-capability-negotiation` | Fail | 3 / 2 / 0 | Fixture tool `slow_compute` not found. The three capability checks passed. |
| `tasks-wire-fields` | Fail | 1 / 3 / 0 | Fixture tool `slow_compute` not found; one check not testable without a task. |
| `tasks-request-state-removal` | Fail | 1 / 1 / 0 | Fixture tool `slow_compute` not found. |
| `tasks-mrtr-input` | Fail | 1 / 3 / 0 | Fixture tools `confirm_delete`, `multi_input` not found. |
| `tasks-request-headers` | Fail | 2 / 3 / 0 | Fixture tools `greet`, `slow_compute` not found; the negative `Mcp-Name` probe cannot run without the fixture task. The mismatch rejection (`tasks-headers-reject-mismatched-method`) passed. |
| `tasks-dispatch-and-envelope` | Fail | 4 / 5 / 0 | Fixture tools `greet`, `slow_compute`, `failing_job` not found. Four envelope checks passed. |
| `tasks-required-task-error` | Fail | 1 / 1 / 0 | Fixture tool `failing_job` missing, so `tools/call` returned `-32602` (unknown tool) instead of `-32021` (missing required capability). This scenario expects a server that requires the Tasks extension for a tool; MCP-AIO's Tasks extension is opt-in per request and never requires it for a tool (see follow-ups). |
| `tasks-mrtr-composition` | Fail | 1 / 1 / 0 | Fixture tool `test_tool_with_task` not found. |

Classification: every Tasks failure starts at a missing suite fixture tool.
None is shown by this run to be a product bug in the Tasks extension: the
checks that could run without fixtures (wire schema, capability negotiation
subset, header mismatch rejection, envelope subset) passed. The scenarios
still do not exercise the real task lifecycle on `/mcp` until the local
fixture adapter from R264 is rerun.

## Pending / draft server scenarios

| Scenario | Result | Checks | Reason |
| --- | --- | --- | --- |
| `http-header-validation` (pending, SEP-2243) | **Pass** | 14 pass, 0 fail | Missing/mismatched `Mcp-Method` and `Mcp-Name` rejected with `-32020`, case-insensitive header names, case-sensitive method value, whitespace tolerance, wire schema valid. |
| `http-custom-header-server-validation` (pending, SEP-2243) | **Pass** | 10 pass, 0 fail | Base64 param header decoding, invalid padding and non-alphabet rejection, omission/mismatch rejection, literal values, wire schema valid. |
| `json-schema-2020-12` (pending) | Fail | 1 pass, 1 fail | `json_schema_2020_12_tool` is not in the catalogue; `wire-schema-valid` passed. Same missing-fixture reason as R263; not scored. |
| `--suite draft` | 0 scenarios | — | Suite reports the draft suite is empty; nothing targets a requirement newer than 2026-07-28 yet. |

## Authorization server draft scenarios

| Scenario | Result | Checks | Reason |
| --- | --- | --- | --- |
| `authorization-server-metadata-endpoint` (draft, wire 2026-07-28) | **Pass** | 2 pass, 0 fail | Valid metadata and `client_id_metadata_document_supported=true`. Same as R263. |
| `dpop` (draft, SEP-1932) | Skip | 0 pass, 0 fail, 3 skip | Metadata does not advertise `dpop_signing_alg_values_supported` because DPoP is off by default (`AGENT_ENV_OAUTH_DPOP_ENABLED=0`); DPoP stays opt-in (D20). Check `sep-1932-as-metadata-alg-values` and the two dependent checks are skipped by the suite. |
| `authorization-code-grant` | Skip | — | Not rerun in R271; the non-interactive reason from R263 still applies (needs a registered client and a human to approve consent in a browser). |

## Follow-ups (no code change in R271)

1. **Tasks fixture coverage (R264 / T66):** rerun the 13 extension scenarios
   against the local fixture adapter now that R264 has landed, so the 9 Tasks
   failures become a protocol verdict instead of "fixture tool not found".
2. **`tasks-required-task-error` semantics:** the scenario expects `-32021`
   when a tool requires the Tasks extension and the client did not declare it.
   MCP-AIO's Tasks extension is opt-in per request; tools always answer
   synchronously without the extension. Recheck after the fixture adapter, and
   decide only if a "task required" mode is wanted (no decision needed now; it
   would change tool behavior and needs a brief).
3. **Skills `directoryRead` (optional):** implement `resources/directory/read`
   only if a host needs it; all mandatory SEP-2640 checks already pass.
4. **Not in 0.2.0:** SEP-3371 extension points, call statements, agent
   discovery and file uploads have open suite PRs (#632, #640, #556, #635);
   sweep again after a suite release that includes them.
5. **Suite-side skip:** `tasks-status-notifications` needs a harness rewrite
   to the SEP-2575 subscription stream; it cannot be judged on `/mcp` yet.

## Gates

- Suite run: reproducible with the pinned version and gitHead above; 53 server
  scenarios, 158 passed / 57 failed checks; `server-all.log` and JSON artifacts
  under `/tmp/mcp-conformance-ext-r271`.
- `cd agent-env-mcp-server && npm run verify:docs`: exit 0.
- `MCP_AIO_DIR=. node scripts/check-facts.mjs`: exit 0 (0.1.72, 382 tools in 52
  groups, 88 test suites, 7 profiles).
- `cd console && npm run lint` (`tsc --noEmit`): exit 0.
- No code or test changed, so `npm test` was not run.

Proof: `console/docs/proof/r271-t62-extensions-sweep.md`.
