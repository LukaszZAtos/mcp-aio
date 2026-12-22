# Memory path fingerprints refuse workspace symlinks — proof

Date: 2026-12-22. Repository: `mcp-aio`, branch `main`, based on `4f1b7a8d`.
Version stays `0.1.75`; tools stay 392 in 52 groups, 88 suites stay 88, no
profile, dependency or tool-surface change.

## 1. Bug proved before the fix

`pathRefsForValue` and `analyzeMemoryPaths` in
`console/agent-env-mcp-server/src/lib/memory-paths.ts` used `resolve(workspaceDir, relPath)`
in `pathExists` and `fingerprintForPath`, then `stat`/`readFile`. A note value
containing a workspace symlink to an outside file therefore read that outside
file and stored its byte size and SHA-256 in the internal `pathRefs` record; the
same lexical check treated the symlink target as a live path for stale hints.

Direct repro on the pre-fix tree: temp workspace with `normal.txt` and symlink
`leak.txt -> ../outside.txt` (content length 22) produced:

```json
{"normal":[{"path":"normal.txt","size":14,"sha256":"125711bf64ffcf039ad8bb6c751ace401e5e3dd275b5b1ca6624e6fada933e0f"}],"leak":[{"path":"leak.txt","size":22,"sha256":"b797f6c41db7fd148088e7ae597411e8e36d48022df0dd8cd8b085d825efd4e5"}]}
```

The new `testMemoryPathSymlink` regression failed before the fix with
`AssertionError: memory path fingerprints must ignore workspace symlinks`
(actual array had the `leak.txt` fingerprint; expected `[]`).

## 2. Fix

- Import `resolveInsideReal` from `./fsx.js` in `memory-paths.ts`.
- `pathExists(workspaceDir, relPath)` and `fingerprintForPath(workspaceDir, relPath)`
  now call `await resolveInsideReal(workspaceDir, relPath)` before `stat`/`readFile`;
  a `PathError` (symlink component, lexical escape, outside root) is caught and
  returns `false` / `null` as the existing "not found" path.
- `normalizeWorkspacePath` remains lexical for parsing note text only; no
  filesystem open happens there.
- Normal workspace files keep identical fingerprints, stale/moved hints and
  `R428` behavior.

## 3. Verification

- Pre-fix `npx tsx tests/execution-security.test.ts` — RED:
  `AssertionError [ERR_ASSERTION]: memory path fingerprints must ignore workspace symlinks`
  (actual included `leak.txt`, expected `[]`).
- Post-fix `cd console && npx tsc --noEmit` — exit 0.
- Post-fix `npx tsx tests/execution-security.test.ts` — EXIT 0:
  `PASS memory path symlink: outside target not fingerprinted; normal workspace path still recorded`,
  `PASS lexical path guard gate: 0 direct resolveInside uses outside fsx internal definition/call`,
  `ALL EXECUTION SECURITY TESTS PASSED`.
- `npx tsx tests/state.test.ts` — EXIT 0; R428 stale memory path hints
  (moved, gone, fresh, re-save refresh, different-content same-name, git
  rename) and snapshot round trip pass.
- `npm run lint` — exit 0.
- `npx tsx scripts/verify-generated.mts` — 18/18 fresh.
- `agent-env-mcp-server`: `npm run verify:docs` — PASS.
- `bun run check:facts` — 0.1.75 with 392 tools, 88 suites.

## 4. Limits

- This fixes the two functions that open workspace paths in `memory-paths.ts`.
  The identifier gate from `console/docs/proof/lexical-path-gate.md` still only
  matches `resolveInside`; this hand-rolled `resolve(...)` site was found by
  audit after the gate, and a future hand-rolled path check is not rejected by
  the gate. Behavioral symlink tests remain the backstop.
- Fingerprints still store size and SHA-256 for legitimate workspace files as
  before; only the symlink/escape path is refused.
