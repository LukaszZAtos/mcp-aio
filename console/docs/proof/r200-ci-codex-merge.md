# R200 — CI on `main` after the Codex merge `c63f958c`

Date: 2026-12-18. Base: `c63f958c` ("Merge fix/external-skills into main and
disambiguate webhook deliveries in tests") on top of the earlier R180–R197 work.
Version stays 0.1.72, 390 tools in 52 groups, 88 suites, no new dependency.

## What the three red jobs do

From `.github/workflows/ci.yml`:

- **Agent UX evaluation** (`console/`): `gate-integrity`, `npm ci`,
  `npx tsc --noEmit`, `npx tsx scripts/agent-ux-snapshot.mts`,
  `npx tsx scripts/agent-ux-eval.mts`, `npx tsx scripts/agent-ux-control.mts`.
- **Operator console** (`console/`): `gate-integrity`, `npm ci`,
  `npm run lint`, `npm run i18n:gate`, `npm run build`, `npm test`.
- **Dependency and surface scan** (`console/`): `gate-integrity`,
  `npm ci --ignore-scripts`, `npm run security:scan`, then
  `git diff --exit-code -- docs/proof-security/dependency-scan.md`.

## Causes and fixes

All three causes came from `c63f958c`; R192 (`ef3ff4c3`) already carries the
repairs, and R200 verifies them on the current `main` and records the evidence.

1. **Agent UX evaluation** — the merge added `path` and `query` to the
   `skill_import` input schema, but `docs/proof-agent-ux/tools-snapshot.json`
   still had the old hash for the `minimal`, `research` and `full` profiles
   (`minimal: e6077080… -> 3c2f0d3f…`, `research: 4be179f0… -> 985408c9…`,
   `full: 9ecb65ee… -> 3413d815…`). `scripts/agent-ux-snapshot.mts` failed with
   `FAIL tools snapshot differs: +0 -0 ~3`. R192 refreshed the snapshot with
   `--write`; tool counts stay 378. Local check now:
   `PASS tools snapshot: 7 profiles, 900 tool entries, hashes match`.
   `scripts/agent-ux-eval.mts` and `scripts/agent-ux-control.mts` both exit 0.
2. **Operator console** — `npm run i18n:gate` failed on three server-side
   strings introduced by the merge/related commits:
   `src/lib/api.ts:86` (`Session changed`, a `DOMException` abort reason) and
   `src/server/ai-engine.ts:550,552` (`Requested skill version is unavailable`,
   `Requested skill is unavailable`). R192 added narrow, justified entries to
   `scripts/i18n-allow-hardcoded.json`. The merge also left the stale
   `skill_import` snapshot, so `npm test` later stopped at
   `tests/lazy-tools.test.ts:194` (`minimal tools/list hash changed`). With the
   snapshot refreshed, `tests/lazy-tools.test.ts` passes and full `npm test`
   exits 0. `npm run lint`, `npm run build` and `npm run i18n:gate` exit 0.
3. **Dependency and surface scan** — the committed report had
   `Source lines scanned | 157179`, while the scanner on the merged tree
   generated `157073`; `git diff --exit-code` failed. R192 refreshed
   `docs/proof-security/dependency-scan.md` with `npm run security:scan`
   (`high=0 medium=74 files=285 packages=393`). Re-running the scanner now
   leaves the report unchanged, so the diff check passes. No high finding.

## Regression check after R180–R197

- `events-extension.test.ts` (owner filters, per-token events limits, draft
  webhooks) passes inside full `npm test`.
- `npm run i18n:gate` passes with the six catalogs (`104 UI files + server
  files, 98 allowlisted texts, 3 allowlisted paths`).
- `npm run check:facts` passes: `0.1.72 with 390 tools in 52 groups, 88 test
  suites, 7 client profiles`.
- `npm test` in `agent-env-mcp-server/` passes: `557 passed, 0 failed`.

## Local gate results (current `main`)

| Gate | Result |
| --- | --- |
| `npm run lint` (`console/`) | exit 0 |
| `npm run build` (`console/`) | exit 0 |
| `npm run i18n:gate` (`console/`) | exit 0 |
| `npx tsx scripts/agent-ux-snapshot.mts` | PASS, 7 profiles / 900 entries |
| `npx tsx scripts/agent-ux-eval.mts` | PASS, 20 scenarios, thresholds met |
| `npx tsx scripts/agent-ux-control.mts` | PASS, blind control gate |
| full `npm test` (`console/`, 88 suites) | exit 0 |
| `npm run security:scan` (`console/`) | exit 0, `high=0` |
| `npm test` (`agent-env-mcp-server/`) | exit 0, 557 passed |
| `npm run check:facts` (repo root) | exit 0 |
| `npm run verify:docs` (`agent-env-mcp-server/`) | exit 0 |

No thresholds, tests or workflows were relaxed. No force push, tag or publish.
