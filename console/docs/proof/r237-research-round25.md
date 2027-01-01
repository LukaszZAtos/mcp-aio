# R237 — research round 25 and next-stage plan

Date: 2026-12-19. Starting base: `main` at `d7a4610c` (R230). Commit base
after rebase: `6b8dce59` (R238 site/proof work). Version stays 0.1.72;
400 tools in 53 groups, 88 suites, 7 profiles, 20 hosts, 8 themes, 6 languages.
No application code, tool, UI, version, gate threshold, ranking, frozen set,
dependency or CHANGELOG entry changed.

## What changed

- `console/docs/research/round25-2026-12.md` — new research report (the brief
  is in Polish; the report is in English like `round24-2026-12.md`):
  1. what the repo has now, with file evidence (R226–R238, and R225/R232/R235
     as in flight because they were not on `main` at `d7a4610c`);
  2. market and spec state checked on 2026-12-19: MCP 2026-07-28, next release
     2027-03-30, extension lifecycle, MCP Apps / Tasks / Skills / Events,
     auth CIMD/DPoP/ID-JAG/EMA, structured output, registry and the
     experimental AI Catalog, gateways, host support after R227, OWASP/CSA and
     2026 incidents, progressive disclosure and Code Mode evidence;
  3. gaps with P1/P2/P3 priorities and code/doc evidence;
  4. tasks T32–T36 that need no decision, then T40–T47 with D3/D4/D5/D6/D8/
     D9b/D10/D11/D12/D13 and recommendations, each with goal, files, test,
     acceptance and blocking decision;
  5. out of scope and what we will not do.
- `console/docs/proof/r237-research-round25.md` — this proof.

No CHANGELOG entry (per the R237 brief), no version bump, no `npm publish`,
no tags, no product code.

## R230 proof / CI red on `d7a4610c`

On `d7a4610c`, four GitHub checks failed: `Node 20`, `Node 22`, `Node 24` and
`Documentation claims`. The `Documentation claims` log and annotations point
to `console/docs/proof/r230-r31-prometheus.md:101`, where the proof gave an
old suite count (53) while the repository has 88. R238 fixed that line on
`main` while R237 was in progress; during the R237 rebase the conflict in
that proof was resolved by keeping the R238 text, so R237 does not edit the
R230 proof. The report records the red state on the starting commit and
treats T32 as verify-only.

## Checks

- `cd agent-env-mcp-server && npm run verify:docs` — exit 0; every link,
  anchor, numeric claim and unpublished-version check passed on the rebased
  tree with this report and proof present.
- `git diff --stat 6b8dce59..HEAD` before the proof commit — only
  `console/docs/research/round25-2026-12.md`; the proof is added with
  `git add -f` in the proof commit.
- Live checks on 2026-12-19: `https://your-server.example/api/health` → 200 with
  `{"ok":true,...,"version":"0.1.72"}`; `https://mcp-aio.freebuff.site/` → HTTP
  200; `npm view agent-env-mcp-server version` → 404.
- GitHub check-runs on `d7a4610c` before the fix: 23 runs, 4 failures, 1
  cancelled (`Scores against the budget`), 2 in progress; the four failures
  all come from the stale suite count in the R230 proof line.
- No full test suite was run for R237: only documentation changed.

## CI after push

Commit `3381d6e9` on `main` (parent `6b8dce59`; report and this proof).
Check runs read about three minutes after push (`/commits/3381d6e9/check-runs`):
23 runs, 20 success, 3 in progress, 0 failures.

- `Documentation claims` (155567174379): **success** — the R238 proof line fix
  removes the failure seen on `d7a4610c`, and the R237 report and proof pass
  the docs gate.
- `Node 20`, `Node 22`, `Node 24`: **success** (they failed on `d7a4610c` for
  the same R230 proof line).
- `Packed tarball`: **success**.
- Still in progress when read: `Operator console`, `Console widths`,
  `Scores against the budget`; no failure reported. They are not affected by
  this documentation-only commit.

After this proof update is pushed, a new CI run starts; the code/content
result is unchanged from `3381d6e9`. No gate was rerun to hide a failure.
