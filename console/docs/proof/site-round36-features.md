# Round 36 site features: app-only tools, approval events and SEP-3371 watchlist

Date: 2026-12-21. Repository: `LukaszZAtos/mcp-aio`, branch `main`. Work started on
`40c495e04357249f2ee0494c5f3db4795f8b1ee0`, was rebased onto
`72d988c8e470b0c99a57a45328706857024a1f19` (R410, after R414); the rebase conflicts
in `console/CHANGELOG.md` and `console/docs/proof-security/dependency-scan.md`
were resolved and the scan was regenerated. Feature commit:
`c4d438efc5d6e27314ff53ff7821bd0aaa7ab3cb`. Console version stays `0.1.75`
(not bumped; `check:facts` reports it). No publish, tag, force push, deploy,
release key, tool count or gate threshold changed. `.github/workflows/site-version.yml`
was not touched; the known site checks stay red on the missing deploy
credential.

## What shipped

Three new lazy-loaded sections on the Retro terminal site, written in all six
languages (English, Polish, German, Spanish, French, Ukrainian), with real
data generated from the repository:

1. **App-only MCP Apps tools** (`#app-only`, `src/sections/AppOnlyTools.tsx`)
   - What it is for: an app view can call a tool directly without the model
     reasoning about it.
   - Opt-in only: `_meta.ui.visibility: ["app"]`; 0 of 382 production tools
     opt in, so all 385 tools keep their previous visibility. All 11 existing
     MCP Apps tools stay dual-visible `["model", "app"]`.
   - The model never sees an app-only tool in model-facing `tools/list` and a
     model `tools/call` is refused with `APP_ONLY_TOOL` before policy,
     approval or the handler. App-context calls still go through policy
     permissions, approvals, the trace/audit log and the read-only floor
     (`UI_HOST_READ_ONLY` for write or side-effect tools).
   - Hosts today: Claude Code 2.1.353 (2026-12-18, `$.mcp.call` with
     `{ asApp: true }`) and MCP Inspector 2.19.0 / 1.0.9 (advisory
     2026-12-11, enforces the spec visibility shape). The other 20 hosts in the
     dated host matrix (2026-12-20) have no documented app-only support. The
     proposed app-origin marker (ext-apps issue #738) is still open.
   - Sources: `console/docs/proof/r409-app-only-tools.md` and
     `console/docs/host-capabilities.md`.

2. **Approval events** (`#approval-events`, `src/sections/ApprovalEvents.tsx`)
   - Two of the 12 event types: `approval.requested` when an irreversible
     action asks for out-of-band operator approval, and `approval.decided`
     when an operator approves or rejects it.
   - Fields a subscriber can watch: `approval.requested` has 5
     (`approvalId`, `tool`, `status: "pending"`, `requestedBy`, `expiresAt`);
     `approval.decided` has 4 (`approvalId`, `tool`, `status` as `approved`
     or `rejected`, `decidedAt`).
   - Filters: `arguments: { tool, status }`; modes: poll (`events/poll`),
     stream (`events/stream`) and opt-in webhook delivery
     (`events/subscribe`) only with `AGENT_ENV_EVENTS_WEBHOOK_ENABLED=1`
     (webhooks are off by default and answer `-32000` without the switch).
   - Privacy: arguments, parameter digests, decision notes and secrets never
     enter an approval event; the requester token and operators see it, other
     tokens do not.
   - Source: `console/docs/events.md`.

3. **SEP-3371 conformance watchlist** (`#conformance-watchlist`,
   `src/sections/ConformanceWatchlist.tsx`)
   - 36 requirements in motion in conformance PR #632 (open and blocked, not
     merged; not in the pinned conformance 0.2.0 baseline): 19 tested, 11 not
     testable over the wire, 6 excluded by choice; 36 watched, 0 resolved.
   - Areas touched in this server: tools 21, resources 15, prompts 12,
     events 21, auth 9, discovery 19 (a requirement can touch more than one).
   - Earliest binding date: **2027-03-30** (next specification release, only
     if SEP-3371 is Final and included before the 2027-01-15 soft freeze);
     next review **2027-01-08**. SEP PR #3371 and conformance PR #632 are
     open; D15 stays open, so no live conformance job runs in CI.
   - Every row is rendered in plain words with its earliest binding date and
     impact on this server, linked to the watchlist document.
   - Sources: `console/docs/mcp-conformance-watchlist.md` and
     `console/docs/mcp-conformance-watchlist.json`.

The sections follow `mcp-apps`, `protections` and `proof` in `SECTION_ORDER`
(`app-only`, `approval-events`, `conformance-watchlist`), are registered in
`src/sections/layouts.ts` and `src/pages/Home.tsx` with `lazy()` imports, and
have no nav links. Copy lives in all six
`src/i18n/copy/lazy-{en,pl,de,es,fr,uk}.ts` files. The new Polish copy uses
`\uXXXX` escapes with no raw Polish diacritics; outside Polish, the new text
contains no Polish-only diacritics.

## Generated data and drift gate

- `scripts/features-data.mjs` reads the four source documents and their real
  values and writes `src/features.generated.json` (385 tools, 11 MCP Apps
  tools, 0 production opt-ins, 20 host rows; 12 event types, 2 approval types,
  5 and 4 fields, 2 filters, 3 delivery modes, webhook env switch; 36
  watchlist rows, 36/19/11/6, areas, 2027-03-30 earliest binding, 2027-01-08
  review, 0.2.0 baseline, PR #632 open/blocked). `--check` exits non-zero on
  drift; `MCP_AIO_DIR` points the generator at another repository root.
- The root `build` script runs `node scripts/features-data.mjs` before
  `build-id.mjs --check` and `check-screenshots.mjs --check`.
- `console/scripts/verify-generated.mts` now checks 12 artifacts, including
  the `site-round36-features` artifact (`scripts/features-data.mjs --check`).
- Tests were added inside the existing `console/tests/site-start-data.test.ts`
  suite (88 suites stay 88, no new suite): generator freshness, a temporary
  tree drift red-green check, source/visual checks, six-language copy shape,
  real data terms, Polish escape checks, and JSDOM renders of all three
  sections in all six languages.

## R406 memory wording update

The old limits sentence claimed memory had no vector index. The R406 vector
memory shipped on main, so all six lazy copy files now state the true
behaviour from `console/docs/proof/r406-vector-memory.md`:

> Hybrid ranking blends lexical score with a 0.1 vector weight from a small
> local embedder that works offline without a network call; an optional remote
> embedder goes through the owner’s provider and is off by default; the vector
> index keeps its own budget of 8,192 entries and 12 MiB of serialized entries.

Facts used: fusion is `1 * lexical + 0.1 * cosine`; the built-in local
embedder is deterministic, 64-dimensional hashed character 3-grams/words,
needs no key or network and is weak on meaning; the optional remote embedder
uses the owner's provider (`openai-compatible` or `gemini`) and is off by
default; the vector index has `RAG_VECTOR_MAX_ENTRIES = 8192` and
`RAG_VECTOR_MAX_BYTES = 12 * 1024 * 1024` of serialized entries, separate
from the text index. The test now rejects the old no-vector-index sentence
and checks the new English wording; Polish uses escaped source only.

## Screenshots

`node scripts/capture-hero.mjs` rebuilt the console client, ran the demo
console and captured one fresh 2880x1800 PNG per language (`1440x900` at
device scale 2, `phosphor` theme, `overview` route, version 0.1.75, 382
distinct tools in 52 groups):

- `public/images/hero/console-overview-{en,pl,de,es,fr,uk}.png`
- `src/hero.generated.json`: `capturedAt` `2026-12-21T12:27:38.157Z`, manifest
  commit `40c495e04357249f2ee0494c5f3db4795f8b1ee0`, `consoleUiCommit`
  `752ee43272814cb3e3551838e86645a69652dc03`, six distinct SHA-256 hashes.
- `node scripts/check-screenshots.mjs --check` PASS (gate runs in root build
  and `verify:generated`).

The capture also required an English UI check, Polish diacritic check outside
Polish and the real overview counts; it exited 0.

## Gates and measurements

Run on the final tree (2026-12-21):

| Check | Result |
| --- | --- |
| `cd console && npm test` | exit 0; all 88 suites passed on the rebased base before R410; the same full suite ran in CI on the final tree |
| `cd console && npm run lint` | exit 0 |
| `cd console && npm run build` | exit 0 (client and server bundles) |
| root `npm run build` | exit 0 (generators, build-id, screenshots, Vite, images, budget) |
| root `npm run typecheck` | exit 0 |
| `cd console && npm run i18n:gate` | exit 0 (115 UI files + server files, 101 allowlisted texts, 4 allowlisted paths) |
| `cd agent-env-mcp-server && npm run verify:docs` | exit 0 (385 tools in 52 groups, 88 suites, links resolve) |
| root `npm run check:facts` | exit 0 (0.1.75, 385 tools in 52 groups, 20 hosts, 88 suites, 7 client profiles) |
| `cd console && npm run verify:generated` | exit 0; 12/12 artifacts fresh (after `security:scan` refreshed its report) |
| `cd console && npm run security:scan` | exit 0; high=0 medium=113 files=385 packages=391 poisoningTools=382 poisoningSkills=6 poisoningBridge=0 poisoningBlocking=0 poisoningWarnings=0 surfacePin=match surfaceManifest=match |
| `cd console && AXE_THEME=all npx tsx scripts/axe-scan.mts` | 8 themes (phosphor, paper, graphite, sand, nord, contrast, solarized, pastel) x 50 routes = 400 theme-route checks; 0 violations, 0 nodes; `console/docs/proof-ui/axe-report.md` reports 0 violations and the tracked proof-ui files are unchanged. The Node process stayed alive after printing the final line and was stopped manually after the report was written; no browser or console server child remained. |
| Site browser smoke (Playwright, preview `http://127.0.0.1:4214/`) | 6 languages: 3 hosts, 20 matrix rows, 2 approval events, 9 fields, 2 filters, 36 watchlist rows; 0 overflow, 0 console/page errors, 0 axe violations in every language |
| Lighthouse 13.9.1 desktop, 3 runs against preview | run 1/2/3 each 99 performance, 100 accessibility, 100 best-practices, 100 SEO; median 99 / 100 / 100 / 100 |

Budget (not raised):

- Entry chunk `index-C8mWH9Mf.js`: **285,592 B raw / 90,328 B gzip level 9**.
- Headroom: **12,072 B under 102,400 B**.
- `check-budget.mjs`: main JS 88.2 kB gzip of 100 kB; EN page 100.8 kB of
  120 kB; all pages within budget.
- `scripts/initial-closure.mjs` lists `AppOnlyTools`, `ApprovalEvents` and
  `ConformanceWatchlist` as deferred imports, not in the initial closure.

Test log: `/tmp/r36-npm-test.log` (not committed); build log
`/tmp/r36-build.log`; closure `/tmp/r36-closure.txt`; axe log
`/tmp/r36-axe.log`; Lighthouse reports `/tmp/r36-lh/run{1,2,3}.json`.

## CI and remote commits

- Feature commit `c4d438efc5d6e27314ff53ff7821bd0aaa7ab3cb` on `main`; temporary
  push helper commits (no workspace git push credential) were removed in
  `5f69acc09416d419a607153f4b8f0d9ad7c45162`.
- R410's refreshed host matrix test expectation was fixed in
  `987be4e7a08e632fe43aa11705ac7efca4a1d962` (`agent-env-mcp-server/scripts/doctor-config.test.mjs`).
- `ci.yml` run `50805910592` on `832dcf7adf368fe2bb41e7f90f1dcfb09b8937a7`
  (includes this feature commit and the `987be4e7` fix): **completed success,
  23/23 jobs passed**, including Node 20, 22 and 24, Root site, Real Chromium,
  Operator console, Console widths, Console chunk budget, packed tarball,
  documentation claims and security scan. Link:
  https://github.com/LukaszZAtos/mcp-aio/actions/runs/50805910592
- `ci.yml` run `50808921544` on `89df0fb2da34ef4015fbdd6e1921b58307f8ca20`
  (feature commit plus R415 and this proof): **completed success, 23/23 jobs
  passed**. Link: https://github.com/LukaszZAtos/mcp-aio/actions/runs/50808921544
- `ci.yml` run `50810953618` on `4419c9c6d3a7c37aa0fcf3fd87baaa2b3a168759`
  (includes this feature commit, `89df0fb2`, R415 and R416): **completed
  success, 23/23 jobs passed**. Link:
  https://github.com/LukaszZAtos/mcp-aio/actions/runs/50810953618
- Push run `50805898610` on `987be4e7a08e632fe43aa11705ac7efca4a1d962` also
  completed success.
- `lighthouse.yml` run `50805898600` on `987be4e7` (`Scores against the budget`)
  completed success.
- `site-version.yml` run `50805898513` on `987be4e7` completed failure only on
  the known missing-deploy-credential checks: `Deploy production site` (step
  `Deploy with Freebuff Sites`) and `Page against the repository` (step
  `Live site build matches main (blocking)`). `.github/workflows/site-version.yml`
  was not touched.
- Post-rebase local checks on the final tree: `host-smoke` and
  `site-start-data` pass, root typecheck/build, console lint, `check:facts`,
  `verify:docs`, `verify:generated` 12/12, `features-data --check`,
  `build-id --check` and `check-screenshots --check` pass. On `e809b3bb`
  (after R415, R416 and the agent-skill commit) the same drift gates pass:
  features 385 tools / 20 hosts / 2 approval events / 36 watchlist rows,
  build-id `fecd458d618d8a53`, 12/12 generated artifacts, screenshots PASS.
  The full server `npm test` failed in CI before `987be4e7` on R410's stale
  checkedAt expectation (not this site change) and passed after that fix.
