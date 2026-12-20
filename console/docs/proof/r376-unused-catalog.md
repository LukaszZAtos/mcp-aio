# R376 — Unused-catalog check reads server-side keys

Date: 2026-12-20. Base: `main` at `5e3a7770` (console 0.1.73). No version bump,
publish, tag or force push. Tool names and count (382 / 52), 88 suites,
thresholds, prefix hashes and the six-language catalog coverage are unchanged.

## Cause

Commit `c1f47fde` reads `reflections.decisionConflict` and
`reflections.targetChanged` in `console/server.ts` through the server helper
`st(lang, key)`. The unused-catalog check in
`console/tests/self-improvement.test.ts` built its source list from
`console/src` only, so the two keys looked dead even though the server returned
them. CI on `72d1962d` and its upstream run on `c1f47fde` failed the
`Operator console` job with the same error.

`5e3a7770` later added UI readers for the two keys in
`console/src/views/ReflectionsTracesView.tsx`, so the old failure no longer
reproduces on the current tip. A local worktree of `72d1962d` reproduces it
with the same test and assertion.

## Error before

From a local run of `npx tsx tests/self-improvement.test.ts` in a worktree of
`72d1962d` (the same failure as CI job `156140035510`):

```
TEST FAILURE: AssertionError [ERR_ASSERTION]: no catalog entry is unused
+ actual - expected

+ [
+   'reflections.decisionConflict',
+   'reflections.targetChanged'
+ ]
- []
```

## What changed

- `console/tests/self-improvement.test.ts`: the i18n key scan now includes
  `console/server.ts` with the UI files in `console/src`, while the Polish
  backlog sweep still reads only the UI files. Extracted `unusedCatalogKeys`
  so a fixture can prove the same matcher: `st(lang, 'reflections.decisionConflict')`
  and `st(lang, 'reflections.targetChanged')` count as used, and
  `fixture.trulyUnused` still fails. Literal key-existence checks now also read
  `__t(...)` and `st(lang, ...)` keys.
- `console/tests/feedback-view.test.ts`: the R188 missing-key sweep had the same
  blind spot: it read only `console/src` and matched only `t()`/`__t()`. It now
  includes `console/server.ts` and matches `st(lang, 'key')` keys.

## Green after

```
$ npx tsx tests/self-improvement.test.ts
...
ok   i18n: 7884 keys in both catalogs (current tip), 0 gaps, 0 dead keys, 0 Polish words in English
ok   i18n: Polish left in 1 of 150 source files, 14 letters (backlog 14)
ALL 88 ALL-IN-ONE MCP PLATFORM TEST SUITES PASSED

$ npx tsx tests/feedback-view.test.ts
feedback-view: parser, defensive states, cursor paging, filters, filtered counts, scope note, popstate, URL state, route, i18n catalog and R147 UI polish regressions OK
```

Catalog files were not edited; the final tip has 7,884 keys in all six
languages (61 more than the 7,823 in the earlier state, added by upstream
commits).

## Other checks looked at

- `console/scripts/i18n-hardcoded-gate.mts` (`i18n:gate`) already scans
  `console/server.ts` and `console/src/server/*.ts`; no blind spot.
- `console/scripts/lang-audit.mts` scans `console/src` for Polish leftovers and
  catalog key parity, not key usage; no same blind spot.
- `console/scripts/i18n-extract.mts` is a one-time extraction tool rooted at
  `console/src`; it is not a gate and does not check dead keys.

## Gates

On the final tree: `npm test`, lint, build, `i18n:gate`, `verify:docs`,
`check:facts`, `verify:generated` (6/6 fresh), `security:scan` (high=0) and the
`memory-recall-eval --gate` step from the Operator console job.
