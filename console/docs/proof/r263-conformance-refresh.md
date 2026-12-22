# R263 — official MCP conformance audit refresh proof

Date: 2026-12-19
Base commit: `259acedb` (`main` after R260; tracked tree clean; helper unchanged)
Previous audit: `c7a7c7f4` (R253, 2026-12-19; same suite version and results)
Suite: `@modelcontextprotocol/conformance@0.2.0`, package gitHead `42652fa94e5797dab97380c765564ecb2d4ccbbe`
Requirements sets: `2026-07-28` and `2025-11-25`

## Command

From `console/`:

```sh
./node_modules/.bin/tsx scripts/mcp-conformance-audit.mts \
  --output-dir /tmp/mcp-conformance-audit-r263
```

The helper started the local console with a temporary `AGENT_ENV_HOME` and
`AGENT_ENV_UI_TOKEN`, ran the two pinned server requirements runs through the
loopback Bearer proxy, then ran the authorization metadata scenario for both
revisions directly against the local console. The helper exited 0 after
completing all runs; the server runs returned their expected non-zero status
because fixture scenarios still fail, and both authorization metadata runs
passed.

Raw artifacts (temporary, not committed): `/tmp/mcp-conformance-audit-r263`
with per-scenario `checks.json` files and log `/tmp/r263-audit.log`.

## Results on `259acedb` and comparison with R253

No protocol result changed between R253 (`c7a7c7f4`) and R263 (`259acedb`).

| Scope | R253 | R263 | Changed? |
| --- | --- | --- | --- |
| Server `2026-07-28`, required | 11 pass / 26 fail / 0 skip (37) | 11 / 26 / 0 (37) | No |
| Server `2026-07-28`, not scored | 3 pass / 10 fail / 0 skip (13) | 3 / 10 / 0 (13) | No |
| Server `2025-11-25`, required | 8 pass / 22 fail / 0 skip (30) | 8 / 22 / 0 (30) | No |
| Server `2025-11-25`, not scored | 2 pass / 1 fail / 0 skip (3) | 2 / 1 / 0 (3) | No |
| Authorization server scenarios | 1 pass / 0 fail / 2 skip (3) | 1 / 0 / 2 (3) | No |
| MCP client scenarios (required) | 0 pass / 0 fail / 50 skip (50) | 0 / 0 / 50 (50) | No |
| **Total** | **25 / 59 / 52 (136)** | **25 / 59 / 52 (136)** | No |

Check-level totals from the suite:

- `2026-07-28`: 119 passed, 57 failed (same as R253).
- `2025-11-25`: 45 passed, 23 failed (same as R253).
- Authorization metadata: 2/2 passed on both revisions (same as R253).

This refresh shows no new pass or fail from R251, R252 or R260 because the
suite still stops on missing official fixture names (`test_simple_text`,
`test://static-text`, `test_simple_prompt`, MRTR `test_input_required_result_*`
tools, task extension fixture tools and `json_schema_2020_12_tool`) and on the
same four not-testable diagnostics in `server-stateless`. Passing scenarios,
failed checks and skip reasons match the tables in
`console/docs/mcp-conformance.md`; no failure was hidden or reclassified.
Authorization metadata (which includes CIMD support and was touched by R260)
still passes 2/2 on both revisions.

## Document changes

- `console/docs/mcp-conformance.md`: updated the dated header with the R263
  refresh on commit `259acedb`, the refresh command/output path, the
  comparison note (totals unchanged, no new pass/fail from R251/R252/R260),
  and the new proof link. Per-scenario pass/fail/skip reasons are unchanged.
- `console/CHANGELOG.md`: R263 entry under 0.1.72.
- This proof file.

No production code, helper script, test, workflow, CI gate, threshold,
profile, tool count, version or fact changed; the 382/52/88/7/20 facts and
0.1.72 version stay the same.

## Gates

- Audit helper run: exit 0; server suites completed with expected fixture
  failures (2026-07-28 119/57 checks, 2025-11-25 45/23 checks); both
  authorization metadata runs passed 2/2.
- `cd agent-env-mcp-server && npm run verify:docs`: exit 0 (all links and
  numeric claims match; 387 tools in 52 groups, 88 suites).
- `MCP_AIO_DIR=. node scripts/check-facts.mjs`: exit 0 (`facts match: 0.1.72`,
  387 tools in 52 groups, 88 test suites, 7 client profiles).
