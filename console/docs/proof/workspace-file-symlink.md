# Workspace explorer symlink refusal — proof

Date: 2026-12-22. Repository: `mcp-aio`, branch `main`, based on `0dfeefb4`.
Version stays `0.1.75`; tools stay 392 in 53 groups, 88 suites stay 88, no
profile, dependency or tool-surface change.

## 1. Bug proved before the fix

`GET /api/workspace/file?path=...` called `resolveInside(workspaceDir, relPath)`
and then `readTextFile(fullPath)`. `resolveInside` is lexical only, so a
workspace symlink to a file outside the root passed containment and `readFile`
followed it. The existing `secrets.json`/`.env` filter also checked only the raw
request string.

In the new `testWorkspaceFileSymlink` regression the temporary home had
`workspace/normal.txt` and `workspace/leak.txt -> ../outside-secret.txt` with
the content `TOP-SECRET-OUTSIDE-WORKSPACE`. Calling
`/api/workspace/file?path=leak.txt` as the claimed admin returned:

```text
AssertionError [ERR_ASSERTION]: workspace symlink pointing outside must be refused
  actual: 200,
  expected: 403,
```

A direct read-only reproduction (no write) confirmed the response body carried
the outside file content.

## 2. Fix

In `console/server.ts`:

- import `resolveInsideReal` instead of `resolveInside` from `console/agent-env-mcp-server/src/lib/fsx.ts` and
  `basename` from `node:path`;
- `/api/workspace/file` resolves with
  `await resolveInsideReal(stores.config.workspaceDir, relPath)`, which refuses
  any symlink component below the workspace and canonicalizes the root;
- after resolution it checks the canonical basename against `secrets.json` and
  `.env` (in addition to the existing raw request check), so a target reached
  through another spelling still cannot be read;
- `PathError` remains mapped to 403; normal workspace files still return 200.

No other server route used `resolveInside`; the shared workspace walker lists
regular files/directories only (symlink entries are not listed as files).

## 3. Verification

- Pre-fix `npx tsx tests/execution-security.test.ts` — FAIL for the new
  regression with `actual: 200, expected: 403`.
- Post-fix `cd console && npx tsc --noEmit` — exit 0.
- Post-fix `npx tsx tests/execution-security.test.ts` — PASS:
  `PASS workspace file symlink: outside target refused with 403 and no content leak`
  followed by `ALL EXECUTION SECURITY TESTS PASSED`.
- `npm run lint` — exit 0.
- `node scripts/build-id.mjs --write` and `verify:generated` — fresh (18/18).
- `bun run check:facts` and `agent-env-mcp-server` `npm run verify:docs` — PASS.

## 4. Limits

- The route still opens the canonical path with ordinary `readFile`; a local
  concurrent swap between the check and open remains the same platform-level
  caveat documented for `resolveInsideReal` (R276 / T70).
- The filter blocks basenames `*.secrets.json`-style matches via
  `includes('secrets.json')` and `.env*` by prefix, preserving the previous
  policy on the canonical path; it does not add a general content-secret scan
  to this route (`secret_scan` remains the explicit scanner).
