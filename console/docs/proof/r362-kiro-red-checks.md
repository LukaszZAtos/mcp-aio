# R362: Kiro red-check audit and dependency report refresh

Date: 2026-12-20. Base: `main` at `59316a21` after `git pull --rebase origin
main` and before the commit (including parallel commits through `82277836` and
`59316a21`). Version stays `0.1.72`; 386 tools in 52 groups, 88 suites,
7 profiles, prefix hashes and all thresholds are unchanged. No new MCP tool, no
publish, no tag and no force push.

## Result

On the current `main` all three named checks are green. No new Kiro-support
commit landed on `origin/main` during this task: the Kiro host support on `main`
is the older R178/R187/R189 set (`c3526592`, `7db8dfac`, `81086da9`). The only
historical red check after Kiro support landed was `Packed tarball` at R183
(`ab12e72d`), fixed by `81086da9` (R189). `Operator console` and
`Agent UX evaluation` were green on the Kiro commits (R178 proof and CI
check-runs) and are green on the current tree. No test, threshold, baseline or
tool count was changed to make a check pass. The dependency report and all six
generated artifacts are fresh on the current tree.

## Gate table

| Gate | Before | After | Limit | Cause / fix |
| --- | --- | --- | --- | --- |
| `Packed tarball` (CI: `npm pack`, install elsewhere, `npx file:<tarball> --version`, `npm run verify:install`, `npm run smoke`) | Historical R183 (`ab12e72d`, after Kiro R178): `verify:install` exit 1, `1 failed` on `setup --print --json without a host lists candidates` (expected 13, Kiro made 14); `npm run smoke` exit 0 (`557 passed, 0 failed`). Current tree before this task: already green. | `packed agent-env-mcp-server-0.2.0.tgz`; installed copy `agent-env 0.2.0`; `verify:install`: `all checks passed against the installed tarball`; `smoke`: `557 passed, 0 failed` | exit 0; `verify:install` checks all 14 setup candidates including `kiro`; smoke 557/0 | R178 added `kiro` to `SETUP_HOSTS` and updated doctor tests, but `agent-env-mcp-server/scripts/verify-install.mjs` still asserted 13 candidates and only checked the older hosts. `81086da9` (R189) updated the check to 14 and required `kiro`. No package change was needed in R362: `package.json` `files` and the packed docs are unchanged and valid. |
| `Operator console` (CI: `npm run lint`, `npm run i18n:gate`, `npm run build`, `npm test`, `memory-recall-eval --gate --no-json`) | No failing test on the Kiro commits or current `main`; Kiro host list and 6-language tests are already updated (R178: `console/tests/site-start-data.test.ts`, Kiro card/blocks, host list, docs). | `lint` exit 0; `i18n:gate`: `OK (111 UI files + server files, 101 allowlisted texts, 4 allowlisted paths)`; `build`: exit 0 (`server.mjs=2284.8KiB`, `stdio.mjs=5207.0KiB`); `npm test` exit 0 (88 suites; Kiro site-start-data test passed: 5 host cards, 8 blocks, 6 languages); focused suites changed by parallel main commits (`restart-continuity`, `skill-gate`, `skill-routing`, `skills-extension`, `external-catalog`, `language-intent`) exit 0 | exit 0; suite count stays 88 | No Kiro host list/count/translation/snapshot regression exists on `main`. `console/src/lib/agent-panel.ts` has the `kiro` host, `src/start-data.ts` has `kiro-config` and `kiro-cli`, and `console/tests/site-start-data.test.ts` checks the Kiro data in en/pl/de/es/fr/uk. No test or translation was edited. |
| `Agent UX evaluation` (CI: `npx tsc --noEmit`, `agent-ux-snapshot.mts`, `agent-ux-eval.mts`, `agent-ux-control.mts`) | No score drop on the Kiro commits or current `main`; no tool/host description change was required. | `PASS tools snapshot: 7 profiles, 912 tool entries, hashes match`; `PASS agent UX evaluation: 20 scenarios, all thresholds met`; `EVAL discovery: gateway top1=0.917 top3=1.000 mrr=0.951 invocations=38/42 avgTokens=2445 fullAvgTokens=133011 ratio=54.39x`; `PASS blind control gate (tuning sets; all passing sets have margin >= 0.03)`; `CONTROL combined: queries=755 top1=0.985 top3=0.999 mrr=0.991 noTool=97/97` | All 20 scenario thresholds and the blind control gate unchanged; 7 profiles / 912 entries; hashes unchanged | No new Kiro host or description entered the evaluation set. Descriptions and thresholds were left unchanged. Running the eval locally rewrites the five report files under `console/docs/proof-agent-ux/`; they were restored with `git checkout -- console/docs/proof-agent-ux/` so the committed baseline and hashes stay intact. |
| `Dependency report` (CI: `npm run security:scan`; `git diff --exit-code -- docs/proof-security/dependency-scan.md`) | Historical R183 (`ab12e72d`): report stale by one field, `Source lines scanned \| 156697` vs scan count `156843` (R189 proof). Current tree before this task: already fresh (parallel commits refresh it). | `security:scan high=0 medium=104 files=360 packages=391 poisoningTools=382 poisoningSkills=6 poisoningBridge=0 poisoningBlocking=0 poisoningWarnings=0 surfacePin=match surfaceManifest=match report=docs/proof-security/dependency-scan.md`; no diff after the scan | exit 0; high=0; report must match generated output | R189 refreshed the stale report and later main commits regenerate it on each source change; the current scan writes the same bytes as the committed report, so no report edit is needed in R362. |
| `verify:generated` (CI: `cd console && npm run verify:generated`) | First local check after `agent-ux-eval.mts` failed `1/6 artifact(s) stale: facts-files` because the local eval run rewrote `console/docs/proof-agent-ux/eval.json` and the control reports. | After restoring the eval-run report files: `PASS verify:generated: 6/6 artifacts fresh (4.2s)` (site-build-id, facts-files, tools-snapshot, scan report, capability map, context-cost) | exit 0; 6/6 fresh | Normal local eval side effect on generated proof-agent-ux files; restoring those files restores facts-files freshness. No generator or threshold changed. |
| `npm test` (console, 88 suites) | Green on current main; one full local run before the final pull and one on the final tree | PASS (88 suites unchanged; parallel `main` changes since the first run rechecked with their focused suites, all exit 0) | exit 0; 88 suites | No production or test change by R362. |
| `npm run lint` (console `tsc --noEmit`) | Green | PASS (exit 0) | exit 0 | — |
| `npm run build` (console) | Green | PASS (exit 0; `server.mjs=2284.8KiB`, `stdio.mjs=5207.0KiB`) | exit 0 | — |
| `verify:docs` (`agent-env-mcp-server`) | Green | PASS: every link resolves, every anchor exists, every number matches the registry, the console catalogue agrees with its registry, unpublished versions stay unpublished | exit 0 | — |
| `check:facts` (`MCP_AIO_DIR=. node scripts/check-facts.mjs`) | Green | PASS: `facts match: 0.1.72 with 386 tools in 52 groups, 88 test suites, 7 client profiles (local checkout)`; `catalog 386 tools in 52 groups`; `output cap 24000` | exit 0 | — |
| `security:scan` (console) | Green | PASS (exit 0; `high=0 medium=104 files=360 packages=391`, surface pin/manifest match, report unchanged) | exit 0; high=0; report matches | — |
| context `--check` (`cd console && npx tsx scripts/context-cost-check.mts --check`) | Green | PASS: `116 USD figures in console/docs/context-cost-model.md match 59 recomputed values within $0.01` | exit 0 | — |

## Raw output at the final tree

Packed tarball (CI commands, local):

```
packed agent-env-mcp-server-0.2.0.tgz
agent-env 0.2.0
all checks passed against the installed tarball
557 passed, 0 failed
```

Agent UX evaluation:

```
PASS tools snapshot: 7 profiles, 912 tool entries, hashes match
EVAL discovery: gateway top1=0.917 top3=1.000 mrr=0.951 invocations=38/42 avgTokens=2445 fullAvgTokens=133011 ratio=54.39x
PASS agent UX evaluation: 20 scenarios, all thresholds met
CONTROL combined: queries=755 top1=0.985 top3=0.999 mrr=0.991 noTool=97/97
PASS blind control gate (tuning sets; all passing sets have margin >= 0.03)
```

Dependency scan and generated artifacts:

```
security:scan high=0 medium=104 files=360 packages=391 poisoningTools=382 poisoningSkills=6 poisoningBridge=0 poisoningBlocking=0 poisoningWarnings=0 surfacePin=match surfaceManifest=match report=docs/proof-security/dependency-scan.md
PASS verify:generated: 6/6 artifacts fresh (5.0s)
```

Operator console Kiro and language checks at the final tree:

```
site start data tests passed: ... 5 host cards, 8 blocks matching docs, Hermes Agent YAML + CLI and Kiro JSON + CLI in 6 languages ...
PASS language requests, specialist discovery and explicit operations
```

Docs, facts and context:

```
Every link resolves, every anchor exists, every number matches the registry, the console catalogue agrees with its own registry and every unpublished version is still unpublished.
facts match: 0.1.72 with 386 tools in 52 groups, 88 test suites, 7 client profiles (local checkout)
PASS context cost check: 116 USD figures in .../console/docs/context-cost-model.md match 59 recomputed values within $0.01
```

## Raw failure before the historical R189 fix

From R183 (`ab12e72d`, Kiro support present from R178), reproduced in
`console/docs/proof/r189-ci-red.md`:

```
npm run verify:install   -> exit 1, 1 failed
  setup --print --json without a host lists candidates
npm run smoke            -> exit 0, 557 passed, 0 failed
```

The local fix in `81086da9` changed only
`agent-env-mcp-server/scripts/verify-install.mjs` to expect 14 setup
candidates and to require `kiro`; R362 made no code change.

## Notes

- The task description expected a new Kiro support commit with red
  `Packed tarball`, `Operator console` and `Agent UX evaluation` checks.
  Polling `origin/main` during this task showed only R352/R355/R356/R357/R358/
  R360/R361 and parallel follow-up commits (head `59316a21`); no new Kiro
  commit appeared. The Kiro support on `main` is the older R178/R187/R189
  support and its red check was already fixed by R189.
- No test, threshold, baseline, tool name/count (382/52), suite count (88),
  profile count (7) or prefix hash was changed.
- The proof file is ignored by normal git rules and must be staged with
  `git add -f console/docs/proof/r362-kiro-red-checks.md`.
