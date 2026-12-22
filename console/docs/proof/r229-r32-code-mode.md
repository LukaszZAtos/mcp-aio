# R229 / R32 — Code Mode usable projections (T24 + T26)

Date: 2026-12-18. Branch: `main`. Version `0.1.72`, 390 tools in 52 groups,
88 suites, 7 profiles. R226 moved the tool count from 378 to 381 during this
round; R229 adds no MCP tool.

## Scope

- **T24:** add `mcp.callProjected(tool, args, fields)` to the Code Mode sandbox
  (`code_mode_exec`) and one worked example to `manual.ts`.
- **T26:** add guidance and helper tests in
  `console/tests/agent-ux-gateway.test.ts`.
- **T25 / `profile=code`:** not implemented; it waits for decision D11. The
  profile count stays 7.

## Implementation

### Helper (T24)

File: `console/agent-env-mcp-server/src/tools/gateway.ts`.

- The existing sandbox call body was extracted into `runCall` and is used by
  both `mcp.call` and `mcp.callProjected`. `mcp.call` keeps its exact return
  envelope and behavior.
- `mcp.callProjected(tool, args, fields)` validates `fields` first, then calls
  `runCall` (same timeout, `maxCalls` counter, recursive-tool block, profile and
  token policy checks, approval gate, calibration/leases, tracing, redaction and
  budget checks).
- `fields` is a non-empty array of paths. Dot paths address nested objects;
  `[]` maps arrays (`total`, `hits[].key`, `record.tags[]`). A missing property
  or non-matching container omits that field instead of throwing.
- On success the helper returns only the projected value: unselected fields
  are absent, nested selected structure is preserved, and array elements keep
  only selected keys. An empty array stays an empty array.
- A tool error returns the same `{ ok: false, isError: true, data, text }`
  envelope as `mcp.call` so scripts can read the structured code/message/hint.
  Unknown, blocked or approval-gated tools throw the same errors as `mcp.call`.
- No new inline truncation was added: the final `code_mode_exec` result still
  uses `withResultLimit` and the existing artifact/`resource_link` path when it
  exceeds the inline output limit.
- No MCP tool, profile, tool description or schema was changed. `tools/list`
  and the surface pin are unchanged.

### Manual and docs (T24/T26)

File: `console/agent-env-mcp-server/src/manual.ts`.

- `MANUAL_SUMMARY` keeps the single-call (`tool_dispatch`) and chains/fan-out
  (`code_mode_exec`) guidance and names `mcp.callProjected` within the existing
  instruction token budget.
- The manual gateway section keeps "Use `tool_dispatch` for a single call; use
  `code_mode_exec` for chains and fan-out", documents `mcp.callProjected`, the
  dot/`[]` path syntax, missing fields, the error envelope, and one worked
  example: `mcp.callProjected("memory_search", { query: "release" }, ["total",
  "hits[].key"])`.

File: `console/docs/agent-ux.md`: added the concise English section
"Code Mode projections (R229 / T24)" with the helper contract and a worked
example.

`console/CHANGELOG.md`: entry under `0.1.72`.

## Tests (T26)

File: `console/tests/agent-ux-gateway.test.ts`.

- Guidance: `MANUAL` contains `mcp.callProjected`, the `tool_dispatch` single-call
  rule, the `code_mode_exec` chains/fan-out rule and a worked node example;
  `MANUAL_SUMMARY` keeps the same guidance and names `callProjected`.
- Helper through real `code_mode_exec`:
  - selects only requested fields (`memory_get` with `record.key`);
  - walks nested objects and arrays (`memory_search` with `total`,
    `hits[].key`, `hits[].tags[]`, with only those keys in each hit);
  - omits missing nested and top-level fields without throwing;
  - unknown tool throws and the script can catch `TOKEN_POLICY_DENIED`;
  - tool error (`memory_get` missing key) returns `ok: false`, `isError: true`,
    the error text and a structured code;
  - a large payload (`memory_get` with a 15,000-character value) projected to
    `record.key` stays small (under 2,000 characters of response);
  - a projected result above `maxOutputChars=1000` spills to an artifact
    `resource_link` (`spilledToArtifact: true`), proving the existing
    `code_mode_exec` result limit still applies.

`console/tests/playbooks.test.ts` also passes with the updated instructions
(247 tokens after, within the 400-token total and 90-token growth limits).

## T25 decision

`profile=code` is not added. It needs D11 and would change the profile fact from
7 to 8. This change only adds the projection helper.

## Gates (run on `main` with the R229 changes)

| Command | Result |
| --- | --- |
| `cd console && npm run lint` | exit 0 (`tsc --noEmit`) |
| `cd console && npm run build` | exit 0 (client and `dist-server` built) |
| `cd console && npm run i18n:gate` | exit 0: 108 UI files, 98 allowlisted texts, 4 allowlisted paths |
| `cd console && npm test` | exit 0 (full suite after rebasing onto `8c74943d`) |
| `cd agent-env-mcp-server && npm test` | exit 0: `build`, `test:gate`, `verify:registry`, `verify:docs` and `smoke` all pass; smoke 557 passed, 0 failed |
| `cd console && npm run security:scan` | exit 0: high=0 medium=80 files=310 packages=393 poisoningTools=381 poisoningSkills=6 poisoningBridge=0 poisoningBlocking=0 poisoningWarnings=0 surfacePin=match surfaceManifest=match |
| `npm run check:facts` | exit 0: 0.1.72, 390 tools in 52 groups, 88 test suites, 7 client profiles |
| `cd agent-env-mcp-server && npm run verify:docs` | exit 0: every link resolves, every anchor exists, every number matches the registry |
| `npm run build` (root site) | exit 0: `main JS 100 kB gzip of 100 kB`, `within budget` |

The docs verifier checked the new `console/docs/agent-ux.md` section and this
proof file. Earlier during this round it flagged two number phrases in the
older R222 proof; those were corrected and the R222 proof now passes. A
temporary failure on an upstream R231 proof citation was fixed by that parallel
work before the final rebase.
