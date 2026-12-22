# R279 / T68 — host capability addendum and sampling deprecation note (proof)

**Date:** 2026-12-19
**Base:** `main` at `d65e6eb0` (pulled with `git pull --rebase origin main`)
**Scope:** docs, one existing test extension, proof. No version bump, no
`npm publish`, tag, force push, gate threshold, ranking, frozen set, profile,
tool surface, limit, host id, host count or setup default change.

## What changed

1. **New dated page** `console/docs/host-capabilities.md`:
   - one row for each of the 20 host ids, with columns Elicitation, Tool
     search, Code mode, Admin policy, Live tool lists and Sampling;
   - values `yes` / `partial` / `no` / `unknown` with a source and date
     (mcpclients.dev, 46 clients, feature data 2026-12-14; checked 2026-12-19);
   - explicit `unknown` reasons for the cells with no dated source (MCP
     Inspector, Gemini CLI — left the board 2026-11-27, Microsoft 365 Copilot,
     and Sampling for every host);
   - sampling deprecation note (SEP-2577, 2026-07-28): stays off by default
     (`AGENT_ENV_SAMPLING_ENABLED=0`, D7/D22), no behaviour change.
2. **Link only** from `console/docs/host-matrix.md` (scope paragraph). The page,
   `host-matrix.ts`, host count and setup are unchanged.
3. **SEP-2577 deprecation sentence** in
   - `console/docs/client-compatibility.md` (Sampling bullet),
   - `console/docs/operator-runbook.md` (section 50, Sampling bullet),
   - `console/docs/roadmap-2026-12-next.md` (D7 row).
   Each states that sampling stays off by default (D7/D22) and that the
   deprecation changes no behaviour.
4. **Test extension** in `console/tests/host-smoke.test.ts` (existing 88-suite
   count stays 88): reads `docs/host-capabilities.md` and asserts 20 rows that
   match `SETUP_HOSTS`, 8 columns per row, valid capability values, the
   `2026-12-14` source date, `mcpclients.dev`, `SEP-2577`, the
   sampling-default note (`off by default`, `AGENT_ENV_SAMPLING_ENABLED=0`,
   `D7/D22`), and a dated source or explicit `no source` per row.
5. **CHANGELOG entry** under `## 0.1.72`.

## Source data (mcpclients.dev, data 2026-12-14, checked 2026-12-19)

Board totals: 46 clients; Elicitation 17 full / 8 partial; Tool search 27 / 7;
Code mode 8 / 10; Admin policy 25 / 9; Live tool lists 16 / 10. No Sampling
feature page (the feature path returned 404 on 2026-12-19). Gemini CLI left the
board on 2026-11-27. MCP Inspector and Microsoft 365 Copilot are not on the
board. The official extension client matrix has no columns for these six
capabilities.

Counts in the addendum across the 20 hosts (Sampling is `unknown` ×20):

| Capability | yes | partial | no | unknown |
| --- | --- | --- | --- | --- |
| Elicitation | 9 | 6 | 2 | 3 |
| Tool search | 14 | 0 | 3 | 3 |
| Code mode | 5 | 3 | 9 | 3 |
| Admin policy | 11 | 3 | 3 | 3 |
| Live tool lists | 8 | 5 | 4 | 3 |

## Gates

Run from the repo root unless stated:

- `cd console && npx tsx tests/host-smoke.test.ts`
- `cd console && npm run lint`
- `cd agent-env-mcp-server && npm run verify:docs`
- `MCP_AIO_DIR=. node scripts/check-facts.mjs` (387 tools / 52 groups / 88
  suites / 7 profiles / 20 hosts / 6 languages unchanged)

Results on 2026-12-19: `host-smoke` exit 0 (`PASS R103 host smoke ... 6778 ms`),
`lint` exit 0, `verify:docs` exit 0 (29 files, 171 links, claims match),
`check:facts` exit 0 (`facts match: 0.1.72 with 387 tools in 52 groups, 88 test
suites, 7 client profiles`). One test run before the doc wording fix failed on
`host-capabilities.md must reference D7/D22`; the page then used `D7/D22` and
the rerun passed.

CI check-runs on the content commit `a0c03706` after push: 23 runs — 16
completed/success, 7 in progress, 0 failures at check time (2026-12-19).

## Limits

- Cells are a snapshot of mcpclients.dev data dated 2026-12-14; a host release
  after that date can change a cell.
- `partial` aggregates different limits per host (mode coverage, experimental
  flags, manual reload); the page names each limit in one short line.
- Sampling support per host has no dated source, so it is `unknown` everywhere,
  not `no`.
- No host binary was probed in this round; the page is a documentation addendum
  over existing dated sources.
