# R224 proof — Round 24 product research and next-stage plan

**Date:** 2026-12-18
**Baseline:** `main` at `55abb43e` (R218); checked after `git pull --rebase origin main`.
**Scope:** research and plan only. No code, tests, ranking, thresholds, version, publication or site change.

## What was done

- Read `console/docs/research/round23-2026-12.md`, `console/docs/research/round23-g2-code-mode-measurement.md`, `console/docs/roadmap-2026-12-next.md`, `console/CHANGELOG.md` (R209-R218), `README.md`, `console/README.md`, `console/docs/capability-map.md`, `console/docs/host-matrix.md`, `console/docs/mcp-apps.md`, `console/docs/events.md`, `console/docs/release-manifest.md`, `console/docs/auto-update.md`, `console/docs/paid-tools.md`, `console/docs/state.md`, `console/docs/operator-runbook.md` (sections 55-56) and key server sources (`oauth.ts`, `gateway.ts`, `token-period-budget.ts`, `otel.ts`, `metrics.ts`, `console/agent-env-mcp-server/src/paid/guard.ts`, `trace-context.ts`).
- Checked live state: `https://your-server.example/api/health` returns `{"ok":true,"name":"io.github.LukaszZAtos/agent-env","version":"0.1.72",...}`; `https://mcp-aio.freebuff.site/` returns HTTP 200; `npm view agent-env-mcp-server version` returns 404; MCP Registry search returns `{"servers":[],"metadata":{"count":0}}`; `agent-env-mcp-server/server.json` has npm 0.2.0 and remote `https://your-server.example/mcp?profile=gateway`.
- Online research with dates and sources: MCP spec 2026-07-28 and next release 2027-03-30; extension statuses; December 2026 hosts (Claude, Codex, Cursor, Gemini CLI, Antigravity, Kiro, Devin Desktop, Zed, Postman, Microsoft 365 Copilot, GitHub Copilot app, OpenClaw, OpenCode, Grok Build); registry counts and AI Catalog; zotero-mcp compromise (2026-12-10) and December advisories; gateways and observability; x402 v2 and MPP; Code Mode benchmarks.
- Wrote `console/docs/research/round24-2026-12.md` (full report, gaps G1-G8, tasks T8-T31, KPI table, decisions D3/D4/D5/D6/D8/D9 and new D10-D12).
- Appended the "Next stage plan — rounds 28+ (R224)" section to `console/docs/roadmap-2026-12-next.md`.
- Added the R224 entry to `console/CHANGELOG.md` under 0.1.72 (top of the 0.1.72 block).

## Gaps and rounds (summary)

| Gap | Priority | Round | Main tasks |
| --- | --- | --- | --- |
| G6 hosts (7 unknown + 6 new 2026 hosts) | P1/P2 | 28 | T8-T10 |
| G3 supply-chain trust (enforced manifest, SBOM, RFC 8707, digest pin) | P1/P2 | 29 | T11-T14 |
| G1 distribution (npm, registry, AI Catalog, install smoke) | P1 | 30 | T15-T19 |
| G4 cost observability (forecast, Prometheus, optional forwarder) | P2 | 31 | T20-T23 |
| G2 Code Mode v2 (projection helper, two-entry profile) | P2/P3 | 32 | T24-T26 |
| G7 evaluation realism (real-model task success, per-stage set) | P2 | 33 | T27-T28 |
| G8 payments (x402 v2/MPP shape) and G5 Apps third wave | P3 | 34+ | T29-T30 |
| Release 0.2.0 cut | — | release | T31 |

## Gates run for this round

- `npm run check:facts` (root, `MCP_AIO_DIR=$(pwd)`): exit 0 — `facts match: 0.1.72 with 399 tools in 53 groups, 88 test suites, 7 client profiles (local checkout)`.
- `npm run verify:docs` (`agent-env-mcp-server/`): exit 0 after fixing one cited-path typo in this proof.
- `npm run security:scan` (`console/`): exit 0 — `high=0 medium=76 files=296 packages=394`; report in `console/docs/proof-security/dependency-scan.md`.

## Result

Gates: check:facts 0, verify:docs 0, security:scan 0. Commit hash recorded in the final round message. Version stays 0.1.72, 399 tools in 53 groups, 88 suites, 7 profiles.
