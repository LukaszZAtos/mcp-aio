# R281 / T72 — watchlist refresh and conformance-PR map (proof)

**Date:** 2026-12-19
**Base:** `main` at `163585b3` (after `git pull --rebase origin main`; includes
R273 round 28, R274 / T66, R277 / T69, R279 / T68, R276 / T70 and R280 / T73)
**Scope:** docs and CHANGELOG only. No version bump (0.1.72), no `npm publish`,
tag, force push, gate threshold, ranking, frozen set, eval, tool, profile, host
or limit change. Did not touch files owned by T70, T71 or T73; the R280 / T73
rows are only referenced in the watchlist. The CHANGELOG rebase conflict with
R280 / T73 was resolved by keeping both entries.

## What changed

- `console/docs/spec-2027-03-30.md`:
  - refreshed the header and draft state; kept all 10 existing rows and their
    status labels;
  - added rows 11–17 for SEP-3609 (partial via R269 / T64 and R280 / T73;
    14 rows pass, 421 vs 403/401 gap recorded),
    SEP-3646 (not applicable), SEP-3602 (hosted HTTPS, local tests HTTP),
    SEP-3635 (file uploads, P1 in review, D6 stays wait), call statements
    (Agents IG #31 vote 2026-12-18, conformance #640, not implemented, D23
    open), SEP-3371 (conformance #632, no wire change) and agent discovery
    (agents-wg#22, conformance #556);
  - updated row 5 (SEP-3149 still draft; R277 / T69 at `dafb69a8` accepts
    plural-only `private_key_jwt` and the ChatGPT-shaped document, array still
    optional), row 6 (groups, conformance #638 draft, no SEP number) and row 10
    (SEP-2792 accepted, not merged; D24 open);
  - added the conformance-PR map for #632, #633, #635, #638, #640 and #556;
    none is in pinned 0.2.0 and none is run by this task (R280 / T73 rows pass
    against current code; PR #633's 403/401 check would reject our 421);
  - added the 2027-01-08 review reminder and 2027-01-15 soft-freeze reminder;
  - recorded D22 (sampling after SEP-2577), D23 (call statements) and D24
    (SEP-2792) as still open, recommendation A for each, not decided;
  - added links to `host-capabilities.md`, round 28 research, R277 / T69 proof
    and this proof. No claim of support for any unmerged proposal.
- `console/CHANGELOG.md`: R281 / T72 entry under `## 0.1.72 - 2026-12-16` only.

## Sources and dates checked on 2026-12-19

- Round 28 research report and its source list (`console/docs/research/round28-2026-12.md`).
- GitHub API PR metadata for state, draft flag, created/updated dates:
  `modelcontextprotocol/modelcontextprotocol` #3609, #3646, #3602, #3635,
  #3371, #3149, #2792; `modelcontextprotocol/conformance` #556, #632, #633,
  #635, #638, #640; `modelcontextprotocol/agents-ig` #31.
- Conformance PR #556 body: agents-wg#22 merged 2026-10-20; two scenarios with
  27 + 4 checks, 40 negative controls, `--force` needed; placeholder `sep-9998`.
- Latest conformance release remains 0.2.0 (2026-12-17, gitHead
  `42652fa94e5797dab97380c765564ecb2d4ccbbe`); no 0.2.1.

## Gates

Run from the repo root unless stated:

- `cd agent-env-mcp-server && npm run verify:docs`
- `MCP_AIO_DIR=. node scripts/check-facts.mjs`
- `git status --short` before staging

No runtime test, lint or build is needed because only Markdown changed.

Results on 2026-12-19: `verify:docs` exit 0 (`verify:docs 29 files`, 171 relative/repository links, 59 anchors, all claims match); `check:facts` exit 0 (`facts match: 0.1.72 with 392 tools in 52 groups, 88 test suites, 7 client profiles (local checkout)`). `git status --short` before staging showed `M console/CHANGELOG.md`, `M console/docs/spec-2027-03-30.md` and untouched untracked `console/p3/`; this proof is under the ignored `console/docs/proof/` directory and is added with `git add -f`.

## CI check-runs

Pending after push; the pushed commit and check-run snapshot are recorded in
the round handoff.
