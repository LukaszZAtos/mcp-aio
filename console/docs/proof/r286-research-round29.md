# R286 — research round 29 proof

Date: 2026-12-19
Base commit: `43b2ec96` on `main` (after `git pull --rebase origin main`; latest
content commits R278 / T71 `13defe22` and R283 `ac957a34`).

## What changed

- Added `console/docs/research/round29-2026-12.md` (market review and round 29
  plan).
- Added this proof file (`git add -f`; `console/docs/proof/` is ignored).

## Rules kept

- Research only: no application code, tool, view, translation, version,
  dependency, threshold, ranking, frozen set, limit, host count or CHANGELOG
  change.
- No new MCP tool; suite count stays 88; version stays 0.1.72 (console) and
  0.2.0 (`agent-env-mcp-server`).
- Did not touch `console/agent-env-mcp-server/src/runtime.ts` task runner or
  `console/scripts/mcp-conformance-expected-failures.yaml` (R285 / T66 refresh
  in flight in another chat).
- Did not touch `console/p3/`, other chats' files, old proofs or T66 files.
- Did not decide for Lukasz: D25–D28 each have a recommendation only; D2,
  D3, D4+D10, D5+D12, D6, D7, D8, D9/D9b, D11, D13–D24 stay open.

## Web state checked on 2026-12-19

- Spec: current 2026-07-28; next 2027-03-30 in Core Maintainer review; soft
  freeze 2027-01-15; SDK beta 2027-02-13; hard freeze 2027-02-28. No SEP PR
  merged 2026-12-01 to 2026-12-19.
- SEPs: SEP-3498 poll accepted 2026-12-11, PR open/draft; SEP-3609 and
  SEP-3646 scheduled 2026-12-16 and still open/scheduled; SEP-3602 not queued;
  SEP-3635 in review (P1); SEP-3149 still draft; SEP-2792 accepted, unmerged;
  SEP-3371 accepted (python-sdk #4137 merged 2026-12-18), no wire change;
  SEP-3570 draft, target September 2027; call statements (Agents IG #31) voted
  2026-12-18, conformance #640 draft.
- Conformance: latest release 0.2.0 (2026-12-17,
  `42652fa94e5797dab97380c765564ecb2d4ccbbe`); no 0.2.1; open #632, #633,
  #635, #638, #640, #556.
- New 2026-12-18/19: TS SDK 2.6.0 + 1.32.3 (2026-12-17); Swift SDK Tier 1
  (2026-12-17); registry v1.8.38 (2026-12-18, promoted 2026-12-19 00:03) with
  hosted MCP discovery in preview mode; official extension matrix PR #3668
  (merged 2026-12-19) adds the 10 official SDKs; Inspector 2.20.0 (2026-12-18)
  fixes GHSA-pm8r-w6jq-59hg.
- Security 17–19 December: Agentica CVE-2026-154724 (nested git
  `core.fsmonitor` sandbox escape), `@agent-infra/mcp-server-filesystem`
  CVE-2026-150238 (prefix-match traversal), Agenta GHSA-mrv3-5c39-74c9 (path
  substring auth bypass), reference servers v2.9.0 (`git_remote` `ext::` leak,
  quadratic read), Sylius SSR/F + `javascript:` DCR redirect XSS, JetBrains
  CVE-2026-154229 and CVE-2026-152692, Prism Coder CVE-2026-97392, malicious
  npm `tencent-pcmgr-mcp`, Apache IoTDB CVE-2026-154815.
- Context cost: TokenBill 2026-12-18 (−89% with caching; 489–17,161 tokens),
  Last9 2026-12-16 (88,490 → 1,766 tokens), Parasail 2026-12-16 (two
  prefix-changing calls = 52% uncached input), MongoDB PR #1766 (−12.4%).

## Repo facts checked on `43b2ec96`

- Console 0.1.72; 386 tools / 52 groups / 88 suites / 7 profiles / 20 hosts /
  6 languages; standalone `agent-env-mcp-server` 0.2.0 = 88 tools / 22 groups.
- On `main`: T68 `a0c03706`, T69 `dafb69a8`, T70 `4ed2eb53` (+`b4c71bd1`),
  T71 `13defe22` (+`8a0a3664`, `43b2ec96`), T72 `ed1e7cea`, T73 `163585b3`,
  T72 link R284 `5de051ac`, T74 `5457be64`, R283 smoke `ac957a34`.
- Not on `main`: R285 task-input fix; refreshed T66 baseline.
- Git tool gap: `console/agent-env-mcp-server/src/git/service.ts`
  `buildSafeGitEnv` sets only PATH, HOME, LANG, LC_ALL,
  GIT_TERMINAL_PROMPT, GIT_ASKPASS. No `GIT_CONFIG_NOSYSTEM`,
  `GIT_CONFIG_GLOBAL`, `core.fsmonitor=false`, `--no-ext-diff` or
  `--no-textconv`. No hostile-repo test exists. `pull-request.ts` has its own
  similar env.
- Route gap: console uses Express routes with `requireScope`; no path-variant
  matrix test was found.
- Timing gates: R283 proof records `coldStartMs=683.20 (limit 675)` (5 samples)
  and `callP95RegressionPct=39.54 (limit 5)`; both passed on the next commit
  `8a0a3664`. Startup gate prints `STARTUP_GATE_STATS` (R215); the p95 job does
  not print per-trial spread.
- Discovery live checks: `/api/health` 200 version 0.1.72; `/server-card` 200
  `application/mcp-server-card+json; charset=utf-8`; `/.well-known/ai-catalog.json`
  200 `application/ai-catalog+json; charset=utf-8`; `npm view
  agent-env-mcp-server version` 404.
- Site copy check: `src/i18n/copy/lazy-*.ts` says `R225 context optimizer: on
  main`; `console/docs/continuous-improvement.md` still says the public page
  describes the R225 hook as in progress (T80 fixes the docs sentence only).

## Round 29 plan summary

Do now (no decision): T75 git workspace command-execution confinement; T76
route path-normalization authorization matrix; T77 timing-gate spread
diagnostics and evidence; T78 discovery readiness against registry v1.8.38
hosted discovery preview; T79 live schema-prefix stability and per-profile
token check; T80 (P3, docs only) fix the stale Continuous Improvement sentence.

New decisions: D25 git config isolation (recommend A), D26 timing-gate policy
updates D2 (recommend A), D27 native pinned-open helper (recommend B), D28 MCP
Apps download/navigation guard (recommend A). D22/D23/D24 keep recommendation
A; D3/D4+D10/D11/D12+D5/D13/D2/D14–D24 stay open.

## Gates

- `cd agent-env-mcp-server && npm run verify:docs` from repo root: first run failed on two cited paths in the report (a wrong facts path and a short git path); corrected to `src/facts.ts` and the full paths, then passed (29 files).
- `MCP_AIO_DIR=. node scripts/check-facts.mjs`.
- `MCP_AIO_DIR=. node scripts/check-facts.mjs`: exit 0.
- No code or tests changed, so no other gate is needed for this docs-only
  round.
