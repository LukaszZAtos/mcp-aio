# Frozen-set verification refuses workspace symlinks — proof

Date: 2026-12-22. Repository: `mcp-aio`, branch `main`, based on `28775927`.
Version stays `0.1.75`; tools stay 392 in 53 groups, 88 suites stay 88, no
profile, dependency or tool-surface change.

## 1. Bug proved before the fix

`ContinuousImprovementStore.verifyFrozenSet` in
`console/agent-env-mcp-server/src/store/continuous-improvement.ts` checked
`measurement.frozenSetPath` with lexical
`resolve(this.workspaceDir, frozenSetPath)` plus `relative` / `..` segment
checks, then called `readFile`. A workspace symlink `ws/link.txt -> ../outside-frozen.txt`
passes the lexical segment check; `readFile` follows it. Consequences:

- supplying the outside file's digest made `verifyFrozenSet` return true and
  recorded the experiment with `frozenSetVerified: true` for a file outside the
  workspace;
- supplying another 64-hex digest threw a mismatch error containing
  `got <actual outside SHA-256>`, leaking the outside file digest.

Regression added to existing `console/tests/continuous-improvement.test.ts` in
the R239 boundary block:

```text
continuous-improvement.test.ts: failed AssertionError [ERR_ASSERTION]: a workspace symlink pointing outside must not verify a frozen set
  actual: true,
  expected: false,
```

## 2. Fix

- Replace the lexical `resolve` + `relative` check in `verifyFrozenSet` with
  `full = await resolveInsideReal(this.workspaceDir, measurement.frozenSetPath)`
  (`resolveInsideReal` comes from `console/agent-env-mcp-server/src/lib/fsx.ts`).
  A `PathError` (any symlink component, traversal or outside root) returns
  `false` before `readFile`; no bytes are read and no digest is computed or
  returned.
- Keep the workspace-relative path comparison semantics for ordinary files,
  the checksum mismatch error for real workspace files, and `frozenSetVerified`
  behavior.
- Remove the now-unused `isAbsolute`, `relative` and `sep` imports; keep the
  constructor `resolve` for store paths.

## 3. Verification

- Pre-fix `npx tsx tests/continuous-improvement.test.ts` — RED with
  `a workspace symlink pointing outside must not verify a frozen set`
  (`actual: true`, `expected: false`).
- Post-fix `cd console && npx tsc --noEmit` — exit 0.
- Post-fix `npx tsx tests/continuous-improvement.test.ts` — EXIT 0:
  `continuous-improvement.test.ts: ok (ledger, frozen set, cycle, adopt/revert, KPI trend, R225 context, redaction)`.
- `npm run lint` — exit 0.
- `node scripts/build-id.mjs --write` — refreshed if needed;
  `npx tsx scripts/verify-generated.mts` — 18/18 fresh.
- `agent-env-mcp-server`: `npm run verify:docs` — PASS.
- `bun run check:facts` — 0.1.75 with 397 tools, 88 suites.

## 4. Limits

- The identifier gate in `console/docs/proof/lexical-path-gate.md` covers
  `resolveInside`; this site used hand-rolled `resolve` + `relative`, so it was
  found by audit and pinned by the behavioral regression rather than the static
  gate. Other hand-rolled `resolve` call sites need their own review.
- An experiment with an invalid or symlinked `frozenSetPath` is still recorded
  with `frozenSetVerified: false` (matching the existing sibling-path boundary
  behavior); the fix only refuses the file read, not recording the metadata.
