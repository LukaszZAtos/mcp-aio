# Lexical path-guard regression gate — proof

Date: 2026-12-22. Repository: `mcp-aio`, branch `main`, based on `5d705b58`.
Version stays `0.1.75`; tools stay 392 in 53 groups, 88 suites stay 88, no
profile, dependency or tool-surface change.

## 1. Why a gate

The "lexical path containment is used for user-controlled filesystem paths"
defect class was fixed by hand twice on the same day: first for
`AgentEfficiencyHubStore` in the bug hunt (`console/docs/proof/bug-hunt-2026-12-22.md`),
then for `GET /api/workspace/file` in `console/docs/proof/workspace-file-symlink.md`.
Both fixes use `resolveInsideReal` (canonical root plus no-symlink-component
check) from `console/agent-env-mcp-server/src/lib/fsx.ts`. A permanent gate is
needed so a new route, store or tool cannot quietly call the lexical
`resolveInside` helper (or introduce a direct equivalent reference) again.

## 2. Gate design

`testLexicalPathGuardGate` in existing `console/tests/execution-security.test.ts`
is called from the suite's `main()` and runs in `npm test` / CI.

- A small offset-preserving TypeScript masker blanks:
  - line (`//`) and block (`/* ... */`) comments,
  - single- and double-quoted strings with escapes,
  - template literal text while leaving `${...}` expression code visible,
  - regex literals including character classes and flags (decided by the
    preceding token, so division is not misread).
- On the masked text the gate searches for the identifier `resolveInside`
  (word-boundary match; `resolveInsideReal` does not match).
- Synthetic controls in the test assert:
  - `const p = resolveInside(root, 'a')` -> 1 finding,
  - a single/double-quoted string containing `resolveInside` -> 0,
  - line and block comments containing it -> 0,
  - `resolveInsideReal(root, path)` -> 0,
  - template literal text and regex literal containing it -> 0,
  - code inside a template `${resolveInside(root, x)}` -> 1.
- The live scan walks `console/server.ts`, `console/src` and
  `console/agent-env-mcp-server/src` (`.ts`/`.mts`, skipping `node_modules` and
  dot directories). It permits only two sites in
  `console/agent-env-mcp-server/src/lib/fsx.ts`: the exported definition line and
  the internal `const candidate = resolveInside(rootDir, targetPath)` call inside
  `resolveInsideReal`. Every other hit fails with `file:line: source`.

## 3. RED and GREEN proof

- Synthetic RED: the test would fail if the bad-call control returned 0 findings;
  the controls are run on every test execution.
- Real-tree RED: a temporary probe file in the lib directory (removed after the run;
  its filename appears in the RED log) containing
  `export const gateProbe = (root: string, target: string): string => resolveInside(root, target)`
  was created, the suite was run, and it failed:
  `AssertionError [ERR_ASSERTION]: lexical resolveInside must not be used for user paths; use resolveInsideReal: console/agent-env-mcp-server/src/lib/__gate_probe.ts:1: ...`
  (`EXIT:1`, log `/tmp/es-gate-red.log`).
- GREEN: the probe was removed and the suite passed:
  `PASS lexical path guard gate: 0 direct resolveInside uses outside fsx internal definition/call`
  and `ALL EXECUTION SECURITY TESTS PASSED` (`EXIT:0`).

## 4. Verification

- `cd console && npx tsc --noEmit` — exit 0.
- `npx tsx tests/execution-security.test.ts` — EXIT 0 (includes the new gate).
- `npm run lint` — exit 0.
- `npx tsx scripts/verify-generated.mts` — 18/18 fresh.
- `agent-env-mcp-server`: `npm run verify:docs` — PASS.
- `bun run check:facts` from repo root — 0.1.75 with 397 tools, 88 suites.

## 5. Limits

- The gate catches references to the `resolveInside` helper. A future site that
  hand-rolls `resolve(...)` + `relative(...)` instead of calling either helper
  is not matched by this identifier gate; the behavioral symlink tests
  (`testWorkspaceFileSymlink`, `testR329SymlinkTraversal`,
  `testR469ClientConfigCheck`, `testR471CoverageSummary`) remain the guard for
  those code paths, and a future hand-rolled violation should be migrated to
  `resolveInsideReal` and, if a second instance appears, covered by a wider
  static predicate.
- The masker is intentionally a small lexer for the constructs used in this
  repository; regex-vs-division is decided from the preceding token rather than
  a full parser.
