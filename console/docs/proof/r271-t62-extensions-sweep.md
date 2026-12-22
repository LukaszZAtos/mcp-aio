# R271 / T62 — conformance extension and draft scenario sweep (proof)

Date: 2026-12-19. Base commit: `45259575` (`main` after R270). Version stays
0.1.72; 384 tools in 52 groups, 88 test suites, 7 client profiles, 20 hosts;
standalone package facts unchanged (0.2.0, 88 tools, 22 groups). Docs only: no
code, test, helper, workflow, threshold, frozen set, profile, tool or version
changed. Files added: `console/docs/mcp-conformance-extensions.md`, this
proof; CHANGELOG entry under `## 0.1.72`. Not touched: R264 files
(`console/scripts/mcp-conformance-audit.mts`, `console/docs/mcp-conformance.md`,
any fixture file); `console/p3/` stays untracked and untouched.

## Suite and commit

- `@modelcontextprotocol/conformance@0.2.0`, `npm view` gitHead
  `42652fa94e5797dab97380c765564ecb2d4ccbbe`, integrity
  `sha512-Z9uY8+/QmyzxQ48gC5dof0gsg3GVwbyOVF2AHe2GmHFzFLaRpz926sPqRkhjAJ9V6rMkqn76U/cnhgHSFKeXGg==`
  (same package as R263).
- Run command: temporary `/tmp/r271-run.mjs` (not committed) started the
  console from `console/` with `AGENT_ENV_HOME` temp dir, random
  `AGENT_ENV_UI_TOKEN`, `PORT=4341`, `NODE_ENV=production`, loopback proxy
  `127.0.0.1:4342/mcp` adding only the Bearer header, then ran `npx --yes
  @modelcontextprotocol/conformance@0.2.0`:
  - `server --url http://127.0.0.1:4342/mcp --suite all --timeout 15000 --output-dir /tmp/mcp-conformance-ext-r271/server-all`
  - `server --url http://127.0.0.1:4342/mcp --suite draft --timeout 15000 --output-dir /tmp/mcp-conformance-ext-r271/server-draft`
  - `authorization --url http://127.0.0.1:4341 --scenario authorization-server-metadata-endpoint --spec-version draft --output-dir /tmp/mcp-conformance-ext-r271/auth-meta-draft`
  - `authorization --url http://127.0.0.1:4341 --scenario dpop --spec-version draft --port 3900 --output-dir /tmp/mcp-conformance-ext-r271/auth-dpop-draft`
- Raw artifacts (temporary): `/tmp/mcp-conformance-ext-r271/` and
  `/tmp/r271-run.log`.

## Server `--suite all` totals

53 scenarios: 16 pass, 36 fail, 1 skip; checks 158 passed, 57 failed, 8
skipped, 1 info. `--suite draft`: 0 scenarios (suite message: empty draft
suite). Authorization metadata draft: 2/2 pass. Authorization `dpop` draft: 0
passed, 0 failed, 3 skipped.

Extension + draft/pending scope (19 scenarios: 3 skills, 10 tasks, 3
pending/draft server, 3 authorization draft):

| Scope | Pass | Fail | Skip | Total | Checks P/F/S |
| --- | ---: | ---: | ---: | ---: | --- |
| Skills (SEP-2640) | 3 | 0 | 0 | 3 | 39 / 0 / 6 |
| Tasks (SEP-2663) | 0 | 9 | 1 | 10 | 15 / 27 / 1 |
| Pending/draft server | 2 | 1 | 0 | 3 | 25 / 1 / 0 |
| Authorization draft | 1 | 0 | 2 | 3 | 2 / 0 / 3 |
| **Total** | **6** | **10** | **3** | **19** | **81 / 28 / 10** |

Per-scenario check counts (from each `checks.json`):

- `sep-2640-skills-enumeration`: 32 SUCCESS.
- `sep-2640-skills-manifest`: 6 SUCCESS.
- `sep-2640-skills-directory`: 1 SUCCESS (`wire-schema-valid`), 6 SKIPPED
  (optional `directoryRead` not declared).
- `tasks-lifecycle`: 1 SUCCESS, 8 FAILURE (`greet`, `slow_compute`,
  `failing_job`, `protocol_error_job` missing).
- `tasks-capability-negotiation`: 3 SUCCESS, 2 FAILURE (`slow_compute`).
- `tasks-wire-fields`: 1 SUCCESS, 3 FAILURE (`slow_compute`).
- `tasks-request-state-removal`: 1 SUCCESS, 1 FAILURE (`slow_compute`).
- `tasks-mrtr-input`: 1 SUCCESS, 3 FAILURE (`confirm_delete`, `multi_input`).
- `tasks-request-headers`: 2 SUCCESS, 3 FAILURE (`greet`, `slow_compute`;
  negative probe needs fixture task).
- `tasks-dispatch-and-envelope`: 4 SUCCESS, 5 FAILURE (`greet`, `slow_compute`,
  `failing_job`).
- `tasks-required-task-error`: 1 SUCCESS, 1 FAILURE (`failing_job` missing ->
  `-32602` instead of `-32021`; scenario expects a server that requires the
  Tasks extension).
- `tasks-mrtr-composition`: 1 SUCCESS, 1 FAILURE (`test_tool_with_task`).
- `tasks-status-notifications`: 1 SKIPPED (suite harness skip; 0 checks ran).
- `http-header-validation`: 14 SUCCESS.
- `http-custom-header-server-validation`: 10 SUCCESS.
- `json-schema-2020-12`: 1 SUCCESS, 1 FAILURE (`json_schema_2020_12_tool`
  missing).
- `authorization-server-metadata-endpoint` (draft): 2 SUCCESS.
- `dpop` (draft): 3 SKIPPED (metadata has no
  `dpop_signing_alg_values_supported`; DPoP off by default).
- `authorization-code-grant`: not rerun; skip reason from R263 (needs
  interactive consent).

## Not in 0.2.0 (checked in the package)

`conformance list --server/--client/--authorization` and grep of the bundled
`dist/index.js` plus the two requirements YAML files shipped in that package
(2026-07-28 and 2025-11-25): no scenario for SEP-3371 extension points, call statements, agent discovery
or file uploads (open PRs #632, #640, #556, #635). WIF exists only as client
leg `auth/wif-jwt-bearer` (`not_scored`, leg `client`); there is no server WIF
scenario. DPoP has the draft authorization `dpop` scenario and client-leg
`auth/dpop` / `auth/dpop-nonce`.

## Classification

- Missing suite fixture: all 27 failed Tasks checks and the
  `json-schema-2020-12` check (fixed fixture tool names absent from the
  384-tool product catalogue; no fixture tools were added).
- Product bug found by this sweep: none. Mandatory Skills scenarios pass
  (32/32 and 6/6 checks); pending header-validation scenarios pass (14/14 and
  10/10); authorization metadata passes 2/2.
- Follow-ups recorded in the page: rerun Tasks after R264 fixture adapter;
  decide `tasks-required-task-error` semantics only if a "task required" mode
  is wanted; optional Skills `directoryRead`; resweep when suite PRs #632,
  #640, #556, #635 ship; suite-side skip for `tasks-status-notifications`.

## Gates

| Gate | Result |
| --- | --- |
| Pinned suite run | exit 0 for the runner; server `--suite all` 53 scenarios, 158 passed / 57 failed checks; `--suite draft` 0 scenarios; auth metadata 2/2; auth dpop 0/0 with 3 skips |
| `cd agent-env-mcp-server && npm run verify:docs` | exit 0 |
| `MCP_AIO_DIR=. node scripts/check-facts.mjs` | exit 0 (`facts match: 0.1.72`, 384 tools in 52 groups, 88 test suites, 7 client profiles) |
| `cd console && npm run lint` | exit 0 (`tsc --noEmit`) |

No test or code changed; `npm test` was not run.
