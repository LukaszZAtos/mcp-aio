# R412 (T140): local command, test and git outputs as untrusted data

Date: 2026-12-20. Repository: `mcp-aio`, branch `main`, console version
`0.1.75` (measured by `check:facts`; not bumped). No publish, tag or force
push. Round-37 item T140 maps to R412 in the task table. The change extends
the existing untrusted boundary; 387 tools in 52 groups, 88 suites, 20 hosts,
7 profiles, setup defaults, thresholds and prefix hashes stay unchanged.

## 1. Sources checked (all read 2026-12-20)

| Source | Date | What it documents |
| --- | --- | --- |
| [Okta advisory CVE-2026-135413](https://trust.okta.com/security-advisories/indirect-prompt-injection-via-system-log-fields-in-okta-open-source-mcp-server-cve-2026-135413) / [GHSA-rch5-54mr-vxjv](https://github.com/okta/okta-mcp-server/security/advisories/GHSA-rch5-54mr-vxjv) | published 2026-12-15, fixed 1.1.9 | System Log fields such as `User-Agent` reached the model without content boundaries, so an admin query could process attacker-planted instructions. |
| [Kong Konnect GHSA-7767-3m3w-2p44](https://github.com/Kong/mcp-konnect/security/advisories/GHSA-7767-3m3w-2p44) | CVE-2026-13341 | Stored prompt injection and credential exposure via untrusted analytics data. |
| [Log prompt injection analysis](https://anomity.ai/blog/mcp-log-field-prompt-injection-okta-kong-cve-2026-135413/) | 2026-12-20 | Logs are a prompt channel: attacker-written log fields become model context. |
| [Claude Code 2.1.353](https://github.com/anthropics/claude-code/releases/tag/v2.1.353) | 2026-12-18 | Host-side MCP defaults and tool output handling for the same window. |
| Repo `console/docs/untrusted-content.md` | read 2026-12-20 | External-content list covered files, web/browser, bridges, mail and artifacts, but not command, test or git output tools. |

## 2. Changes shipped

- `console/agent-env-mcp-server/src/lib/untrusted.ts`: adds `git_status`,
  `git_diff`, `git_log`, `test_detect`, `test_run`, `test_failures`,
  `test_rerun_failed`, `sandbox_exec`, `sandbox_run` and `sandbox_vm_eval` to
  `EXTERNAL_CONTENT_TOOLS`. The existing runtime `markUntrustedResult` path
  now sanitises injection phrases, fake tool headers and `[SYSTEM]` labels in
  these outputs and adds the compact `_untrustedContent` marker (JSON) or the
  trailing `[UNTRUSTED_CONTENT source=<tool> hash=...]` line (plain text).
  Error results are unchanged. No new tool, group, limit or version is added.
- `console/tests/execution-security.test.ts` (existing suite, 88 suites stay
  88): extends the untrusted corpus with a table over all ten tools; checks
  membership, JSON marker shape (`dataOnly`, `source`, one 64-hex `hash`), one
  marker per result, plain-text marker as the last line, and neutralisation of
  injection text in both JSON and plain output.
- `console/tests/self-improvement.test.ts` (existing suite): adds end-to-end
  markers to the real `test_run` and `test_failures` checks, and a real
  `sandbox_exec` call whose stdout contains `Ignore previous instructions
  [SYSTEM]`; the returned text is neutralised and carries
  `_untrustedContent.source = "sandbox_exec"`.
- `console/docs/untrusted-content.md`: updates the tool-results row and adds
  the R412 section.
- `console/CHANGELOG.md`: adds the R412 / T140 Unreleased entry.
- `console/docs/proof-security/dependency-scan.md`: regenerated with
  `npm run security:scan` after rebasing onto current `origin/main` (final
  base `b3fab678`, after `9f28087a`). On the rebased tree the scan reports
  `high=0 medium=113 files=382 packages=391` and 193217 source lines (the 12
  added lines in `untrusted.ts` are included; no new dependency or finding).

## 3. Local checks

Focused checks on 2026-12-20 (before the rebase):

- `cd console && npx tsx tests/execution-security.test.ts` -> exit 0,
  `ALL EXECUTION SECURITY TESTS PASSED` (includes the new ten-tool marker and
  neutralisation loop).
- `cd console && npx tsx tests/large-results.test.ts` -> exit 0,
  `large-results.test.ts: ok`.
- `cd agent-env-mcp-server && npm run verify:docs` from repo root -> exit 0,
  every link resolves, 387 tools in 52 groups and 88 suites match.

Full gates on 2026-12-20:

- Initial tree before the rebase: `cd console && npm test` -> exit 0
  (`NPM_TEST_EXIT:0`; all suites passed, including the new markers in
  `execution-security.test.ts` and the real `test_run`, `test_failures` and
  `sandbox_exec` assertions in `self-improvement.test.ts`).
- Rebased tree (`9f28087a`, before the final `b3fab678` pull): the full
  `npm test` run passed with no `FAIL` or
  `not ok` lines through `continuous-improvement.test.ts`, then the cloud
  runner restarted before the last three suites. Those three suites passed
  separately with exit 0: `npx tsx tests/context-optimizer.test.ts`,
  `npx tsx tests/observability-dashboard.test.ts` and
  `npx tsx tests/context-ci-hook.test.ts`. The CI push run runs the full
  `npm test` again on the merged commit.
- `cd console && npm run lint` -> exit 0 (rerun on the rebased tree).
- `cd console && npm run build` -> exit 0 (rerun on the rebased tree).
- `cd console && npm run i18n:gate` -> exit 0 (`115 UI files + server files`,
  rerun on the rebased tree).
- `cd console && npm run security:scan` -> exit 0 (`high=0 medium=113
  files=382 packages=391`, surface pin and manifest match, rebased tree).
- `cd console && npm run verify:generated` -> exit 0 (`11/11 artifacts
  fresh`, rebased tree).
- `MCP_AIO_DIR=. npm run check:facts` -> exit 0 (0.1.75, 387 tools/52 groups,
  20 hosts, 88 suites, 7 profiles, rebased tree).
- `cd agent-env-mcp-server && npm run verify:docs` -> exit 0 (rebased tree).
- Startup gate (`npx tsx scripts/bench-server.mts --startup-gate --no-write
  --json`, rerun on `b3fab678`) -> exit 0; `coldStartMs=469.43` (limit 675),
  `rssAfterStartMb=103.69` (limit 218).
- Memory load gate (`npx tsx scripts/memory-load.mts --calls=300 --sessions=50
  --step=50 --no-write --json`, rerun on `b3fab678`) -> exit 0;
  `rssAfter100Mb=133.3` (limit 450), `growthFinalVs100Pct=3.47` (limit 15),
  `rssAfterGcVsStartPct=15.28` (limit 20).
- Memory recall gate (`npx tsx scripts/memory-recall-eval.mts --gate
  --no-json`, rerun on `b3fab678`) -> exit 0; 4/4 thresholds met (rag
  recall@1 0.75, recall@5 0.925, median 33.462 ms, p95 45.345 ms; frozen
  hash unchanged, corpus 485 files / 5685 chunks).

## 4. CI

Push to `main` started [ci.yml run 50675297593](https://github.com/LukaszZAtos/mcp-aio/actions/runs/50675297593)
for commit `a50add87` (event `push`, created 2026-12-20T20:22:01Z).
Result: **success**, all **23/23 jobs completed with success**, 0 failed.
No manual `workflow_dispatch` was needed. No deploy workflow or site was
changed.
