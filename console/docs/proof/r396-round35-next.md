# R396 — next round-35 task (machine-checked conformance summary)

**Task number:** **T127** (research row T127 / R374; requested delivery number R396).

- Shipped **T127**, the higher-rated remaining round-35 task. It is not an
  owner decision; D15 stays open, so no workflow job was added.
- `console/scripts/mcp-conformance-audit.mts`: added `buildConformanceSummary()`
  and `writeConformanceSummary()`, `--summary-out PATH`, and `--summary-only`
  for saved artifacts. The parser reads both server revisions and both
  auth-metadata directories, applies the pinned 0.2.0 expected-failures
  baseline, records counts and baseline entries/matched/unexpected/stale, and
  exits non-zero on an unexpected failure or stale entry. Main is guarded so
  importing the parser for the test starts no server or network suite.
- `console/tests/transport-conformance.test.ts`: deterministic fixture test in
  the existing suite accepts the current summary (192 passed / 1 expected
  failure on 2026-07-28, 82 passed / 0 failures on 2025-11-25, auth metadata
  2/2 on both revisions, baseline 1 matched) with exit 0 and rejects a
  synthetic unexpected failure with exit 1. The suite count stays 88.
- `console/docs/mcp-conformance.md`: refreshed the baseline section to the
  current one-entry baseline and added one copyable `--summary-only` command.
  Research entry: `console/docs/research/r396-conformance-summary.md`.
- No conformance baseline entry, version, threshold, federation limit,
  workflow, deploy check, RAG/eval/recall/chunk budget or auto-update code
  changed. No new UI string. Other chats' files were not touched.
- `console/docs/proof-security/dependency-scan.md` was refreshed by
  `security:scan` for the changed source line offsets and source line count.
  The scan reports `high=0 medium=111 files=373 packages=394` with surface pin
  and manifest match.
- Gates PASS: `npm test` (88 suites, exit 0), targeted
  `transport-conformance.test.ts` (section 12b passed, exit 0), lint, build,
  `verify:docs` (29 files, all links and numbers), `check:facts` (391 tools in
  52 groups, 88 test suites, version unchanged at 0.1.74),
  `verify:generated` (9/9 fresh), `security:scan` (high=0 medium=111 files=373),
  `i18n:gate`, memory load (rssAfter100Mb=132.64, growth=4.21%, gc=15.38%),
  startup gate (coldStartMs=334.93, rssAfterStartMb=103.51,
  rssAfter100CallsMb=131.77). Other-chat commits and untracked files were not
  reverted or touched.
- No proposal; T128 remains a later task.
- CI run 50633924828 at 33fd65f9: 22/22 jobs success. Other check-runs on the same commit: 27/29 success. The separate Site version workflow failed in `Deploy production site` (Freebuff Sites deploy blocked because GitHub Actions had no production deploy credential) and `Page against the repository` (live build wait); the site workflow and deploy path were not touched.
