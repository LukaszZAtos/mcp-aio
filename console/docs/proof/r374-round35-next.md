# R374 — next round-35 task (offline federation end-to-end guard)

**Task number:** **T120** (research row T120 / R367; requested delivery number R374).

**Date:** 2026-12-20
**Repo:** `LukaszZAtos/mcp-aio`, `main`
**Task shipped:** **T120** (research row `T120 / R367`; delivered as R374 per this request) — deterministic offline end-to-end federation test across steps 3–6.
**Why this task:** T120 is the highest-rated round-35 task not shipped yet; T118 was shipped in R367 and T119 in R372, and T120 closes the cross-upstream federation integration gap before the later federation hardening tasks.

## 1. What was done

Added `testR374FederationEndToEnd()` to the existing `console/tests/execution-security.test.ts` suite. The test extends the test-only `startApp` helper to accept `upstreams?: UpstreamStoreOptions` and returns `stores` for test policy setup; no product code changed.

The deterministic offline flow uses injected DNS resolver and transport (no network) and two ready fake upstreams plus one over-cap fake upstream:

- `alpha` returns two tools named `lookup`; name resolution produces `alpha__lookup` and `alpha__lookup__2`. `beta` returns `beta__echo` and uses an env-bound credential canary. `gamma` returns a list of sixteen entries, so its probe is rejected as degraded `context_budget` by the 15-tool server cap.
- Probing records, the degraded gamma record, disabled beta and suspect/degraded beta stay hidden from `tool_search`, `tool_describe`, `tool_dispatch` and Code Mode `mcp.search`/`mcp.call`; ready alpha and beta tools appear in all four paths.
- `tool_dispatch` calls `alpha__lookup__2` once and returns `alpha-answer-1`; Code Mode calls `beta__echo`; both results carry the `upstream:<namespace>` untrusted marker (`UNTRUSTED_CONTENT` / `_untrustedContent`).
- The beta canary is absent from all RPC responses, captured logs and files under the isolated test home; the prompt-injection phrase is neutralised and remote `_meta` keys are removed.
- Ready budget accounting equals the two ready upstreams (`toolCount=3`); the measured federation context cost stays inside 600/4,000/8,000/10,000. Direct budget guards verify the 600/4,000/8,000/15/30 caps (`too_many_tools`, `tool_too_large`, `server_budget_exceeded`, `global_tool_limit`, `global_budget_exceeded`).
- The static full and gateway `tools/list` payloads stay byte-equivalent before and after federation (`382` tools in `52` groups; gateway `5`), and all `7` recorded context prefix hashes stay unchanged.

**Research entry:** added `console/docs/research/r374-federation-e2e.md`.

**Unchanged:** version `0.1.73`, tool names and count `382/52`, thresholds, prefix hashes, workflow files, gates and all 88 suites. No new suite file, no new MCP tool, endpoint or dependency. `console/.venv-interop/` and `console/p3/` were left untouched.

**Site version check:** the `Site version` workflow fails at `Deploy production site` because the job has no Freebuff Sites deploy credential (`FREEBUFF_SITES_TOKEN` is missing); `scripts/deploy-site.mjs` stops with `BLOCKED` and `Page against the repository` waits on that live deploy, so the workflow was left unchanged as instructed.

## 2. Gates and test evidence

Final gate results:

- `cd console && npx tsx tests/execution-security.test.ts` — PASS, exit 0 (`PASS R374 federation end to end ...` and `ALL EXECUTION SECURITY TESTS PASSED`)
- `cd console && npm run lint` — PASS (`tsc --noEmit`, exit 0)
- `cd console && npm run build` — PASS (client Vite build + server bundle, exit 0)
- `cd console && npm run i18n:gate` — PASS (`113 UI files + server files, 101 allowlisted texts, 4 allowlisted paths`)
- `cd console && npm run verify:generated` — PASS (`6/6 artifacts fresh`)
- `cd console && npm run security:scan` — PASS (`high=0 medium=106 files=367 packages=393 poisoningTools=382 poisoningSkills=6 ... surfacePin=match surfaceManifest=match`)
- `cd console && npx tsx scripts/context-cost-ci.mts --recorded` — PASS (exit 0; `7` prefix hashes and token totals, `116` USD figures and site cost data match; static prefix hashes unchanged)
- `npm run check:facts` — PASS (`0.1.73`, `382` tools in `52` groups, `88` test suites, `7` profiles)
- `cd agent-env-mcp-server && npm run verify:docs` — PASS (`29 files`, links, claims, reference, console, meta and status checks OK)
- `cd console && npm test` — PASS, exit 0 (`NPMTEST_RC=0`); all 88 suites passed, including the new R374 check in `execution-security.test.ts`
- Memory load gate (`npx tsx scripts/memory-load.mts --calls=300 --sessions=50 --step=50 --no-write --json`) — PASS, exit 0; `rssAfter100Mb=133.50` (limit 450), `growthFinalVs100Pct=3.92%` (limit 15), `rssAfterGcVsStartPct=16.28%` (limit 20), 5 samples
- Startup gate (`npx tsx scripts/bench-server.mts --startup-gate --no-write --json` after `npm run build`) — PASS, exit 0; `coldStartMs=334.12` (limit 675/3000), `rssAfterStartMb=102.82MB` (limit 218/450), `rssAfter100CallsMb=132.01MB` (limit 270/700), all checks `ok:true`
- `git diff --check` — PASS

## 3. Proposal / left open

No owner-decision task was encountered, so no owner-decision item was skipped or left as a proposal. T121–T128 remain the later round-35 tasks.

## 4. Final CI after push

Commit **`fc578e61`** (proof path fix on top of code commit **`eda79458`**, "Add offline federation end-to-end guard (R374 / T120)") was pushed to `main` after rebasing onto `54572f4f`.

The first CI run on `eda79458` failed only on the proof text path (`verify:docs` treated the untracked local timing file path as a cited repository file); the path was removed in `fc578e61`, and local `verify:docs` passed before the push.

CI started automatically (`ci.yml`, run `50605180263`) on `fc578e61`; no manual dispatch was needed. Check-runs for `fc578e61` were queried after all 27 completed:

- **25 succeeded.** This includes `Operator console`, `Root site`, `Console widths`, `Console container image`, `Node 20/22/24`, `Documentation claims`, `Server start-up and memory gate`, `Server memory load`, `Real Chromium`, `Real Docker`, `Agent UX evaluation`, `Context cost claims`, `Context cost live measurement`, `Dependency and surface scan`, `Packed tarball`, `npm tarball`, `MCP Registry entry`, `Scores against the budget` and all other CI jobs.
- **2 failed, both unrelated to R374:** `Page against the repository` and `Deploy production site` failed in the Site version run on the same commit. These are the same two site-workflow failures seen on earlier pushes; they wait for the Freebuff Sites deploy credential and were left alone.
- **No R374-related failure.** The proof file is updated in a follow-up docs commit after this CI result.
