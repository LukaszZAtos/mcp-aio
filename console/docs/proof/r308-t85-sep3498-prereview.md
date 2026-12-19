# R308 / T85 — SEP-3498 pre-review (proof)

Date: 2026-12-19. Base commit: `96c22c3b` (`main`). Version stays 0.1.72; 382 tools in 52 groups, 88 test suites, 7 client profiles, 20 hosts, 6 languages. Docs only: no code, tool, threshold, startup gate, p95 limit, conformance baseline, git tool, console route or dependency changed. `console/p3/` was not touched.

## Source checked (2026-12-19)

- Proposal: **SEP-3498 — Separating Data Model from Transport Representation**.
- Frontmatter status: **Draft** (Standards Track; sponsor Transports Working Group; author Kurtis Van Gent; frontmatter `Created: 2026-09-30`).
- Voting page <https://voting.modelcontextprotocol.io/p/seps/3498>: **State Voted**, **PR status Open**, labels `SEP draft transport-wg`, added 2026-11-02, poll closed **2026-12-11**, outcome **Accept**; poll <https://voting.modelcontextprotocol.io/p/zzdtdkmbep>.
- GitHub PR <https://github.com/modelcontextprotocol/modelcontextprotocol/pull/3498>: opened 2026-11-02T23:41:11Z, last updated 2026-12-11T17:40:39Z, 3 commits; GitHub API on 2026-12-19: `state=open`, `merged=false`, head branch `sep/separate-data-model`, head commit **`6e973e9b03d1a01a4687f068aacfbfcce6fddcfc`**. The acceptance comment says 6/6 Accepts; round 30 recorded 6 Accept of 8 eligible (75% turnout).
- Version of text read: PR head commit **`6e973e9b03d1a01a4687f068aacfbfcce6fddcfc`**, raw SEP file at that commit, fetched 2026-12-19: <https://raw.githubusercontent.com/modelcontextprotocol/modelcontextprotocol/6e973e9b03d1a01a4687f068aacfbfcce6fddcfc/seps/3498-separating-data-model-from-transport-representation.md>. The text says it does not modify the published schema or transports and leaves specification integration and conformance coverage to finalization.
- Result: the proposal has an acceptance poll but is **not merged** and is still a draft. No implementation was done, as required by the round 30 rule.

## Output

1. New readiness review: `console/docs/research/sep-3498-prereview.md`.
   - Records status, dates, the exact text version read and links.
   - Describes changes for a server, a host and a client.
   - Maps surfaces: transports (stdio, Streamable HTTP, legacy 2025-11-25, SSE/sessions), server card/discovery, `tools/list`, context prefix hashes, conformance baseline, docs and related code/tests.
   - Answers the published-promise question plainly: implementing now puts the 7 prefix hashes, the 675 ms startup gate and the 1-entry conformance baseline at risk; it does not change 382 tools, 6 languages or 20 hosts. Nothing published breaks today because nothing is implemented.
   - Gap list: **9 gaps**, ordered by effort, total about **23.5 engineer-hours**; 1 gap (0.5 h) closed now, 8 open (about 23 h).
2. The one no-cost action taken: one dated watch note added to `console/docs/spec-2027-03-30.md` (item 1 under "What needs work before 2027-03-30") linking to `console/docs/research/sep-3498-prereview.md` and recording the 2027-01-08 re-check: verify PR #3498 merge state and the final schema before any code.
3. No code, test fixture, protocol-layer change, tool, dependency, threshold, baseline or version bump was made.

## Gap list summary

| # | Gap | Hours | Status |
| --- | --- | ---: | --- |
| 1 | Dated watch note and 2027-01-08 re-check steps | 0.5 | Closed in R308 |
| 2 | Pin final/merged text and schema delta | 1 | Open |
| 3 | Add wire/data-model fixture cases to transport suite | 2 | Open |
| 4 | Run conformance audit on released suite and review baseline | 2 | Open |
| 5 | Update host/client adapters, bridge, scripts and test harnesses | 3 | Open |
| 6 | Re-run all published-surface gates and update docs | 3 | Open |
| 7 | Upgrade both SDK packages and lockfiles | 4 | Open |
| 8 | Migrate server handlers/middleware to data-model fields | 4 | Open |
| 9 | Align transport adapters, header validation and error redaction | 4 | Open |
| | **Total** | **23.5** | **1 closed, 8 open** |

## No-cost action and constraints

- The one no-cost thing: a documentation note in `console/docs/spec-2027-03-30.md` (0.5 h gap), done. No test fixture or code was added.
- Not implemented: the proposal; no protocol-layer change, no new tool, no `tools/list` change, no prefix-hash change, no conformance baseline edit, no threshold or startup gate change.
- Why: SEP-3498 is a draft (PR #3498 open, not merged); the project rule is not to implement proposals before they are accepted and final.

## Gates

- `cd console/agent-env-mcp-server && npm run verify:docs`: exit 0 (`verify:docs 29 files`; links, claims, console catalogue and unpublished-version checks pass).
- `MCP_AIO_DIR=. node scripts/check-facts.mjs`: exit 0 (`facts match: 0.1.72 with 382 tools in 52 groups, 88 test suites, 7 client profiles (local checkout)`).
- `npm test` and `npm run lint`: not run because no code changed.
- `git diff --check`: clean.
- CI check-runs for the pushed commit are reported in the final message.
