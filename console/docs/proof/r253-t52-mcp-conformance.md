# R253 / T52 — official MCP conformance audit proof

Date: 2026-12-19
Base commit: `c7a7c7f4` (`main` after R243; rebased onto `79e308e0` before commit, no `/mcp` code changed by the rebase)
Suite: `@modelcontextprotocol/conformance@0.2.0`, package gitHead `42652fa94e5797dab97380c765564ecb2d4ccbbe`
Requirements: `2026-07-28` and `2025-11-25`

## Command

From `console/`:

```sh
./node_modules/.bin/tsx scripts/mcp-conformance-audit.mts \
  --output-dir /tmp/mcp-conformance-audit
```

The helper started the local console with a temporary `AGENT_ENV_HOME` and
`AGENT_ENV_UI_TOKEN`, then ran the suite through a loopback proxy that only adds
the Bearer header. Product `/mcp` auth was not bypassed.

## Results

Server requirement runs:

- `2026-07-28`: 37 required server scenarios — 11 pass, 26 fail; 13 not-scored
  server scenarios — 3 pass, 10 fail. Suite check totals: 119 passed, 57 failed.
- `2025-11-25`: 30 required server scenarios — 8 pass, 22 fail; 3 not-scored
  server scenarios — 2 pass, 1 fail. Suite check totals: 45 passed, 23 failed.
- Authorization metadata scenario: passed on both revisions, 2/2 checks each.

Scenario totals across both requirement runs plus auth and skipped client
scenarios: 25 pass, 59 fail, 52 skip, 136 total. Required server failures all
stop on missing official fixture names (`test_simple_text`, `test://static-text`,
`test_simple_prompt`, MRTR `test_input_required_result_*` tools, and diagnostic
tools in `server-stateless`); see the failure tables in
`console/docs/mcp-conformance.md`.

The full failure list, per-scenario `checks.json` files and raw output were
written under `/tmp/mcp-conformance-audit` and are summarized in the new audit
document.

## Changes

- `console/scripts/mcp-conformance-audit.mts` — optional local audit wrapper
  (starts console + Bearer proxy, runs pinned suite for both revisions and auth
  metadata).
- `console/docs/mcp-conformance.md` — dated pass/fail/skip table, skip reasons,
  failures and follow-up work.
- `console/docs/transport-conformance.md` — link to the new audit document.
- No production source, tool count, version, workflow, threshold or ranking
  change. No CHANGELOG entry because nothing was fixed.

## Gates

- Helper run: exit 0; server suite runs completed with expected fixture failures
  and both authorization metadata runs passed.
- `cd agent-env-mcp-server && npm run verify:docs`: pass.
- `cd agent-env-mcp-server && npm run check:facts`: pass; 387 tools, 52 groups,
  88 suites, 7 profiles, version 0.1.72 unchanged.
