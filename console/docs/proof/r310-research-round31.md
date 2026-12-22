# R310 research round 31 proof

Date: **2026-12-19**. Research and KPI review only. Started at `80c01f72` and fast-forwarded during the work to **`97091a13`** after `git pull --rebase origin main`; all other chats' commits were kept (R306/T86, R309 error-shape parity, R312 site protections and the catalog/ranking fixes). Added `console/docs/research/round31-2026-12.md` and this proof. No application code, tool, view, translation, version, gate threshold, ranking, frozen set, baseline, workflow, `context-cost-check.mts`, `runtime.ts`, git tool, console route or conformance baseline changed by R310. No CHANGELOG entry: no documented number changed.

## Facts checked

- Console 0.1.72; standalone `agent-env-mcp-server` 0.2.0; 390 tools in 52 groups; 88 test suites; 7 client profiles; 20 hosts; 6 languages; standalone package 88 tools in 22 groups. No new tool, suite, group, profile or host.
- Round 30 delivery is now **7 of 7**: T81/R302, T82/R305, T83/R303, T84/R304, T85/R308, T86/R306 (profiler + proof; scan/proof follow-up `402aee66`), T87/R307; plus R301 lock fix, R309 error-shape fix and R312 site work. R309 labels itself T85 in its proof, colliding with round 30's T85/R308; the report uses R-numbers as primary keys.

## KPI readings

- Cold start on the last full CI (`402aee66`, job 155831513084, 15:13 UTC): median **460.20 ms** (samples [477.09, 460.20, 476.47, 459.60, 458.82]; spread 18.27, stdev 9.46), limit 675 ms, PASS, **214.80 ms headroom**. RSS after start 126.10 MB (limit 218), after first tool call 143.57 MB, after 100 calls 180.30 MB (limit 270). Earlier `80c01f72` run was 506.75 ms. Round 30 entry was 477.86 ms median; verdict **better** (−17.66 ms), and R306 confirms at least 150 ms CI headroom.
- R306/T86 profile: module load 618.90 ms (68.9% of 897.80 ms cold full), storage open 178.05 ms (19.8%), first initialize 75.04 ms (8.4%); `compileSourceTextModule` self time 250.48 ms (27.9%); persistent V8 compile cache estimated at 100–180 ms saving (not measured); no published number changed. Local gate on the slower VM failed cold only at 1,213.98 ms; CI gate passed.
- p95 at 50 clients on `402aee66`: startup gate **150.73 ms**, regression **−39.03%** (limit 5%); speed bench 186.39 ms median (trials min 181.72, max 200.43, spread 18.71, stdev 7.18), regression **−24.60%**; absolute limit 1000 ms, baseline 247.21 ms (allowed 259.57 ms), all PASS. Round 30 entry was 131.17 ms / −46.94%; earlier `80c01f72` run was 118.00 ms / −52.27%. Verdict **worse** than the round 30 entry (+19.56 ms) but comfortably passing; `80c01f72` shows runner variance.
- Context cost: 7 profiles byte-identical on repeat and restart; 7 prefix hashes match `console/scripts/context-cost-prefix-hashes.json` version 0.1.72; gateway 2,533 measured tokens / 9,030 bytes / `405cf328...`; minimal 11,485 / 40,458 / `79d39769...`; coding 20,601 / 72,201 / `357ccfe9...`; orchestrator 32,544 / 115,479 / `aded917e...`; research 89,267 / 315,053 / `7b2726e7...`; ops 113,448 / 399,562 / `6c81bc20...`; full 190,610 / 669,625 / `d75fae29...`. Verdict **same**; both CI context jobs passed.
- `console/docs/proof-agent-ux/eval.json`: gateway 1,861 schema tokens, full 137,109, ratio 52.51× on 48 queries; scenario totals 2,611 vs 137,121 average, 3,302 vs 137,135 max, 125,341 vs 6,581,809 total; 20/20 control scenarios pass, 0 budget/duration violations, max scenario tokens 796. Verdict **same**.
- Conformance: required 37/37 on 2026-07-28 and 30/30 on 2025-11-25; fixture-adapter checks 192 passed / 1 failed on 2026-07-28 and 82/0 on 2025-11-25; extension sweep 15 pass / 1 fail / 3 skip (19 scenarios; 115/1/10 checks); baseline 1 entry `tasks-required-task-error`. Verdict **same**.
- Security (`console/docs/proof-security/dependency-scan.md` on current main): high 0, medium 90 (+5 reviewed), 18 direct + 13 dev dependencies, 393 lockfile packages (385 integrity), 325 source files (+5), 177,292 lines (+2,594 vs round 30); 266 `registerTool`, 106 `fetch`, 12 `shell: false`, 39 `node:child_process` files; poisoning 390 tools / 6 skills / 0 blocking and 0 warnings; surface pin matches. Verdict **same gate (high 0)**.

## Checks on main

- Last full CI on `402aee66` (15:13 UTC): **26 total, 24 success, 2 failure**. Failure 1: `Identity and sweep preflight` (job 155831513433, `continue-on-error: true`), exit 1 with the 6 known D29/D30 disagreements. Failure 2: `Page against the repository` (job 155831513293), live-site deploy lag while other chats pushed; R306 recorded it as unrelated, and it passes on latest `97091a13`.
- Latest main `97091a13` at 15:34 UTC: **6 check-runs completed, all success** (`Composite action`, `Container image`, `Fetch the five captures`, `Page against the repository`, `Scores against the budget`, `npm tarball`); the rest of CI had not started at that read.
- On `80c01f72` (14:52 UTC): 26 completed, 25 success, 1 failure (the same non-blocking identity preflight).

## Outside-world sources checked

- MCP spec still 2026-07-28; SEP-3498 Voted 2026-12-11, PR open; SEP-3609 and SEP-3646 In review, PRs open; SEP-3570 draft, not queued; SEP-2663 Tasks Final; SEP-3415 Events Final.
- Registry v1.8.40 published 2026-12-19 14:07 UTC (after the round 30 commit), promoting v1.8.39 with explicit sweep approvals and adding the `websiteUrl` website-setup review path before broken-package holds.
- Latest SDK/Inspector/ext-apps releases: TS SDK 2.6.0 / 1.32.3 (2026-12-17), Python SDK 2.4.0 (2026-12-18 23:33 UTC), Inspector 2.20.0 (2026-12-18 07:43 UTC), ext-apps v2.2.0 (2026-12-16). No newer release in these projects by 14:52 UTC.
- GitHub global advisories published 2026-12-19: 9, none mentioning MCP; no new MCP CVE or attack write-up between 12:54 and 14:52 UTC. The 2026-12-18 MemPalace/JetBrains/CircleCI items were already in round 30.
- Watched comparables had no release after round 30: ContextForge v1.1.3, Bifrost HTTP v2.9.2, Obot v0.30.0, mcp-use 2.14.0 / inspector 20.5.0, Cloudflare agents 0.37.1 remain latest.

## Gates run for this report

- `cd agent-env-mcp-server && npm run verify:docs` — exit 0 on the final tree (29 files, 171 links, 59 anchors, every number matches; run after the report and proof were finalized).
- `MCP_AIO_DIR=. node scripts/check-facts.mjs` from the repo root — exit 0 (facts match 0.1.72 with 390 tools in 52 groups, 88 test suites, 7 client profiles).
- No `npm run lint` or `npm test`: R310 changed no code, test or runtime file.

## Decisions for round 31

- New: **D32** known-decision preflight policy (recommend A: known six warnings exit 0, new mismatches exit 1, keep job non-blocking until D29/D30; default A) and **D33** registry `websiteUrl` setup fallback before npm publish (recommend A: no listing before npm/identity alignment; default A).
- Blocking: D29/D30 block T88 and blocking preflight; D4/D10 block publish; D13 blocks the real-model KPI; D31 blocks T89; D3 blocks enforced manifest; D21 blocks SDK upgrade; D33 blocks pre-npm registry listing.
