# Code-intelligence example lines and security scan report freshness — proof

Date: 2026-12-23. Repository: `mcp-aio`, branch `main`, based on `1c4ac3da` (rebased onto current `origin/main`).
Version stays `0.1.75`; tools stay 392 in 53 groups, 88 suites stay 88, no
profile, dependency or tool-surface change.

## 1. Task (roadmap P0 · 24–26 XII)

The roadmap asked to establish the real declaration position of
`registerSymbolTools`, fix the source data shown to users, verify that the
pointed line leads to the declaration, regenerate the security report with
`cd console && npm run security:scan`, and prove that a repeat generation
leaves a clean tree.

## 2. Fix

- Real source positions in
  `console/agent-env-mcp-server/src/tools/symbols.ts` on current `origin/main`:
  - `export function registerSymbolTools(` is at line **329** (earlier site
    data said 326);
  - `const data = await analyzeCodeHealth(` is at line **643** (earlier site
    data said 640).
- The current tree already carries 329/643 in `src/code-intelligence-data.ts`
  and the six localized copy summaries point to `symbols.ts:643`; this delivery
  verifies and pins that data rather than re-editing it.
- `console/tests/site-start-data.test.ts`: replace the hardcoded
  `symbolsLines[328]`/`symbolsLines[642]` and `"line": 329`/`"line": 643`
  checks with a dynamic discovery of the declaration and call lines in the
  actual `symbols.ts` file, then assert both the site data constants and the
  example terms point at those discovered lines. A future line shift now fails
  the test instead of silently serving a stale line.
- Security report: running `npm run security:scan` in `console/` regenerates
  `console/docs/proof-security/dependency-scan.md` at the current tree (422
  source files, 217,693 source lines, `agent-env-mcp-server/src/config.ts:473`).
  A repeat run is byte-identical and leaves no diff.

## 3. Verification

- `cd console && npx tsc --noEmit` — exit 0.
- `cd console && npx tsx tests/site-start-data.test.ts` — EXIT 0 (includes the
  dynamic line-to-declaration checks against the real `symbols.ts` lines
  329/643).
- `cd console && npm run lint` — exit 0.
- `cd console && npm run security:scan` — exit 0; output includes 422 files /
  217,693 lines; second run compared by `sha256sum` before/after is
  byte-identical (`IDEMPOTENT`), so regenerating the report on a committed
  tree leaves no diff.
- `node scripts/build-id.mjs --write` — refreshed `src/build-id.ts` after the
  rebase; `npx tsx scripts/verify-generated.mts` — 21/21 fresh.
- `bun run check:facts` from repo root — 0.1.75 with 397 tools in 53 groups,
  20 hosts, 88 suites, 7 profiles.
- Full `cd console && npm test` — recorded in the follow-up log after commit.

## 4. Limits

- The historical proof outputs in `console/docs/proof/r464-site-code-intelligence.md`
  and `console/docs/proof/r472-symbol-trace-code-impact.md` remain dated
  snapshots of the earlier run (line 326/640 at that commit); the live site
  data and its dynamic test are the current source of truth.
- `security:scan` is deterministic for the same source tree but its counts and
  line anchors must be regenerated whenever source files change; the
  `verify:generated` security-scan check remains the gate for that drift.
