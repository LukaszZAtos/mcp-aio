# Events watch refuses directory symlinks — proof

Date: 2026-12-22. Repository: `mcp-aio`, branch `main`, based on `b17d7b5a`.
Version stays `0.1.75`; tools stay 392 in 52 groups, 88 suites stay 88, no
profile, dependency or tool-surface change.

## 1. Bug proved before the fix

`events/poll` with `name: "file.changed"` called `snapshotFile(root, relPath)`
in `console/agent-env-mcp-server/src/lib/events-extension.ts`. `snapshotFile`
used the lexical `inside(root, resolve(root, relPath))` check and then
`lstat(target)` + `readFile(target)`. `lstat` follows parent directory symlinks,
so a workspace directory symlink `linked -> /outside/dir` with requested path
`linked/secret.txt` passed the check, `lstat` reported a regular file, and the
watch read outside bytes and returned `exists`, `sizeBytes` and a 16-hex
`sha256Prefix` baseline.

Regression added to existing `console/tests/events-extension.test.ts` after the
existing `../outside.txt` check:

```text
events-extension.test.ts: failed AssertionError [ERR_ASSERTION]: a workspace path through a directory symlink must be refused
  actual: undefined,
  expected: true,
```

(`rpc` returned no error for `linked/secret.txt` before the fix.)

## 2. Fix

- In `events-extension.ts`, replace the lexical `inside()` helper and
  `resolve(root, relPath)` with `await resolveInsideReal(root, relPath)` from
  `./fsx.js`; a `PathError` (any symlink component, traversal or outside root)
  makes `snapshotFile` return `null`, which the `events/poll` handler turns into
  the existing `-32602` `file.changed path must name a regular file inside the
  workspace or sandbox` error.
- Keep the existing `lstat` regular-file check and size/content-hash logic on
  the canonical path; missing files still return the existing
  `{ exists: false, sizeBytes: 0, sha256Prefix: '' }` baseline.
- Remove the now-unused `inside` helper and `node:path` import.

## 3. Verification

- Pre-fix `npx tsx tests/events-extension.test.ts` — FAIL with
  `a workspace path through a directory symlink must be refused` (no error was
  returned).
- Post-fix `cd console && npx tsc --noEmit` — exit 0.
- Post-fix `npx tsx tests/events-extension.test.ts` — EXIT 0:
  `events-extension.test.ts: ok` (includes the new symlink refusal assertion).
- `npm run lint` — exit 0.
- `node scripts/build-id.mjs --write` — refreshed if sources changed;
  `npx tsx scripts/verify-generated.mts` — 18/18 fresh.
- `agent-env-mcp-server`: `npm run verify:docs` — PASS.
- `bun run check:facts` — 0.1.75 with 392 tools, 88 suites.

## 4. Limits

- The same lexical `inside` pattern still exists in `skills-extension.ts` for
  published skill files; those paths come from `SkillStore` records rather than
  a direct request argument, and this delivery scopes the fix to the directly
  request-controlled `file.changed` watch path. The identifier gate in
  `console/docs/proof/lexical-path-gate.md` covers `resolveInside`, not
  hand-rolled `resolve` helpers.
- `file.changed` still reports only metadata (`exists`, `sizeBytes`,
  `sha256Prefix`), never file contents, for legitimate workspace/sandbox files.
