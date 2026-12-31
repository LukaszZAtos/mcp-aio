# R299 — research round 30 and KPI review (proof)

Date: 2026-12-19
Base commit: `62373b89` on `main` (after `git pull --rebase origin main`; includes R297 `c2f09ea0`, R290 `a8287159`, R291 `a5b16d69`, R292 `e8aec9fb`, R295 `af450928`, R296 `be94f67b`, R298 `3fe01429`/`62373b89`).

## What changed

- Added `console/docs/research/round30-2026-12.md` (round 29 KPI review, outside-world research as of 2026-12-19, round 30 plan T81–T89 and decisions D29–D31).
- Added this proof file (`git add -f`; `console/docs/proof/` is ignored).

## Rules kept

- Documents only: no application code, test, tool, view, translation, version, dependency, threshold, ranking, frozen set, limit, workflow, `context-cost-check.mts`, conformance baseline or CHANGELOG change.
- No new MCP tool; 399 tools in 53 groups, 88 suites, 7 profiles, 20 hosts, 6 languages unchanged; version 0.1.72 (console) and 0.2.0 (`agent-env-mcp-server`).
- Did not touch `console/agent-env-mcp-server/src/runtime.ts`, git tools, console routes, workflows, `console/scripts/context-cost-check.mts`, `console/scripts/mcp-conformance-expected-failures.yaml`, frozen probe files, old proofs or `console/p3/`.

## KPI numbers recorded from repo measurements (2026-12-19)

- Cold start: limit 675 ms (unchanged). R297 commit `c2f09ea0` CI median **342.05 ms**, samples [340.75, 341.22, 342.05, 344.1, 373.94], spread 33.19, stdev 14.33 (job 155775848719, run 50485278089, Node v22.24.0). `62373b89` CI median **477.86 ms**, samples [497.87, 486.64, 452.89, 477.86, 457.09], spread 44.98, stdev 19.20 (job 155781422986, run 50487105023). `console/docs/proof-agent-ux/startup.md` and `startup.json` record R14 median 586.78 ms (samples 548.19, 586.78, 591.89).
- p95: limit 1000 ms, regression limit 5% against baseline 247.21 ms (`console/docs/proof-agent-ux/startup-baseline.json`). `62373b89` CI `callP95Ms=131.17` median of 5 trials (range 125.02–150.79), regression **−46.94%** (job 155781423299, run 50487105015). R14 `startup.json` p95 at 50 clients 168.11 ms (trials 175 / 168.11 / 160.48).
- Context cost: `console/docs/context-cost-model.md` §5 live run, all 7 profiles byte-identical across repeat calls and restart; tokens gateway 2,533; minimal 11,485; coding 20,601; orchestrator 32,544; research 89,267; ops 113,448; full 190,610; hashes match `console/scripts/context-cost-prefix-hashes.json`.
- Schema tokens: `console/docs/proof-agent-ux/eval.json` discovery block gateway 1,861, full 137,109, ratio 52.51×; `console/docs/tool-discovery.md` line 145 matches 1,861 / 137,109.
- Facts: 399 tools in 53 groups, 88 suites, 7 profiles, 20 hosts, 6 languages; standalone 0.2.0 = 88 / 22 (`src/facts.ts`, `console/package.json`, `agent-env-mcp-server/package.json`).
- Conformance: extension sweep 15 pass / 1 fail / 3 skip on 19 scenarios (115 passed / 1 failed / 10 skipped checks); Tasks 8/1/1; baseline 1 entry (`tasks-required-task-error`); required 2026-07-28 192 passed / 1 failed checks, 2025-11-25 82 passed / 0 failed; transport 14 requirements pass; R251 119 rows; R269/R280 81 rows; R288 11,206 route requests pass.
- Security: `console/docs/proof-security/dependency-scan.md` high 0, medium 85 (was 84 in R289), lockfile packages 394, files 320, source lines 174,698, poisoning 399 tools / 6 skills / 0 blocking, surface pin matches.
- Checks on `main` (`62373b89`, 12:38 UTC): 23 check-runs, **23 success**, 0 failed, 0 in progress (12:25 UTC read: 22 success + `Console widths` in progress). The list is in the report section 1.
- Live: `https://your-server.example/api/health` 200; `/server-card` 200; `/.well-known/ai-catalog.json` 200; `npm view agent-env-mcp-server version` 404.

## Web state checked on 2026-12-19

- Spec: current 2026-07-28; next 2027-03-30 in Core Maintainer review; soft freeze 2027-01-15; SDK beta 2027-02-13; hard freeze 2027-02-28. No SEP merged; SEP-3498 poll Accept 2026-12-11 but PR open/draft; SEP-3609 and SEP-3646 still Scheduled/open after the 2026-12-16 meeting; SEP-3602, SEP-3149, SEP-3635, SEP-2792 open/unmerged; SEP-3570 draft.
- Extension stages: MCP Apps Stable; Tasks Beta to Core; Skills Beta; Events Beta (SEP-3415 Final); Server Cards Beta in the overview (SEP-2127 Final). ext-apps v2.2.0 (2026-12-16): view state, entrypoints, resource `_meta.ui` display modes, `appCapabilities.availableDisplayModes` deprecated.
- Conformance: latest release still 0.2.0 (2026-12-17, `42652fa94e5797dab97380c765564ecb2d4ccbbe`); no 0.2.1; open PRs #632, #633, #635, #638, #640, #556.
- SDKs: TypeScript SDK 2.6.0 and 1.32.3 (2026-12-17); Python SDK 2.4.0 (2026-12-18 23:33 UTC). Our dependencies remain `@modelcontextprotocol/server` `^2.4.0` and `@modelcontextprotocol/client` `^2.4.0` (D21 open).
- Registry: v1.8.38 (2026-12-18 23:43 UTC, promoted 2026-12-19 00:03 UTC with hosted MCP discovery preview); v1.8.39 (2026-12-19 09:20 UTC, promoted 09:32 UTC, explicit sweep approvals, enforcement disabled); hosted sweep PR #2029 sends no credentials and invokes no tools.
- Inspector: 2.20.0 (2026-12-18) fixes GHSA-pm8r-w6jq-59hg; 2.19.0 (2026-12-11) fixes GHSA-6977-jcvm-w66h, GHSA-29xf-gpc8-j9v3, GHSA-77rc-j3p4-jpf5, GHSA-3jj9-6p6m-3m96; v1 EOL 2027-01-01.
- Servers: v2.9.0 (2026-12-18) fixes GHSA-rppc-7pwm-qf4p and GHSA-3vc8-qc33-7g2j; v2.8.0 removed mcp-server-git hostile-repo hardening.
- Attack write-ups and advisories: CircleCI MCP server three critical CVEs (CVE-2026-95855/95856/95858, fixed 0.16.1); MemPalace CVE-2026-155676; JetBrains CVE-2026-154229 and CVE-2026-152692; Okta CVE-2026-135413 (fixed 1.1.9); Sylius GHSA-qgc5-x2ww-hfwf; malicious npm tencent-pcmgr-mcp 1.0.9; zotero-mcp-server 0.18.1 hijacked; Harness Security Labs "When Trusted Channels Lie" (2026-12-18).

## Round 30 plan summary

Do now (no decision): T81 MCP Apps read-only guard (D28-A); T82 ext-apps 2.2.0 display-mode metadata; T83 wire/error parity checks from Python SDK 2.4.0; T84 context-cost checks in CI; T85 SEP-3498/soft-freeze pre-review; T86 post-R297 cold-start second profile (measure only); T87 registry hosted-sweep and identity preflight (offline test, no publish).

Blocked tasks: T88 publish identity/remote policy (D4, D10, D29, D30); T89 Tasks "required" mode (D31 option B only).

New decisions: D29 public identity/version alignment (recommend A, default A); D30 hosted sweep verification versus `/mcp` auth (recommend A, default A); D31 Tasks "required" mode (recommend A, default A).

## Gates

- `cd agent-env-mcp-server && npm run verify:docs` — see the task report; exit 0 expected with this proof and report present.
- `MCP_AIO_DIR=. node scripts/check-facts.mjs` — see the task report; exit 0 expected.
- No code changed, so no lint or test gate is required for R299.

## Commit and CI

The report and this proof are committed together and pushed to `main`. CI check-runs for the pushed commit are reported in the task report after the push.
