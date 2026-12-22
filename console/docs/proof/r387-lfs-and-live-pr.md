# R387: LFS local store fallback and forced live PR check — proof

Date: 2026-12-20. Repository: `mcp-aio`, branch `main`, console version
`0.1.73` (no version bump in R387). Thresholds, baselines, tool counts, the
382/52 surface, the 7 prefix hashes, timing gates, the 5 s probe timeout, the
20 s hard step timeout and the 88-suite count are unchanged. No publish, tag or
force push.

## 1. LFS fallback on a normal SHA-1 checkout

Changed: `console/agent-env-mcp-server/src/git/service.ts`.
`resolveLfsObjectText` still tries `git cat-file blob <oid>` first with
`GIT_NO_LAZY_FETCH=1`. If that misses, it reads the local LFS store under the
common/per-worktree git dir and the direct `.git` path, in both layouts:

- modern nested: `.git/lfs/objects/<oid[0:2]>/<oid[2:4]>/<oid>`
- legacy flat: `.git/lfs/objects/<oid>`

The local read rejects symlinks, uses the same byte limit as the Git object
path, and never fetches. If neither store has the object, the path stays in
`skippedFiles` with `lfs_object_missing_local: git cat-file failed and no local
object in .git/lfs/objects` and the audit verdict stays out of `CLEAN`.
`MAX_TRACKED_ATTRIBUTE_PATHS` and the byte limits are unchanged.

### Fixture before and after (standard SHA-1 repositories)

Fixture: two standard `git init -b main` (SHA-1) repositories with tracked
file data/config.json as a Git LFS pointer. The real object is stored only in the local
LFS store; `git cat-file -e <sha256 oid>` misses in both. "Before" is the R379
path (cat-file only); "after" is R387.

```text
LAYOUT modern-aa-bb
BEFORE {"gitCatFile":"miss","r379Result":"skipped lfs_object_missing_local (no .git/lfs/objects fallback)"}
AFTER {"resolvedOk":true,"finding":[{"location":"data/config.json","source":"lfs_object","severity":"critical","kind":"OpenAI / Provider Secret Key"}],"skippedFiles":[]}
LAYOUT legacy-flat
BEFORE {"gitCatFile":"miss","r379Result":"skipped lfs_object_missing_local (no .git/lfs/objects fallback)"}
AFTER {"resolvedOk":true,"finding":[{"location":"data/config.json","source":"lfs_object","severity":"critical","kind":"OpenAI / Provider Secret Key"}],"skippedFiles":[]}
MISSING {"skippedFiles":[{"path":"data/missing.json","reason":"lfs_object_missing_local: git cat-file failed and no local object in .git/lfs/objects"}],"verdict":"WARNINGS"}
```

The test `testR387StandardSha1LfsStore` in the existing
`tests/execution-security.test.ts` suite covers both layouts, the local byte
limit (`maxBytes: 5` gives `lfs_object_too_large` on the local store path) and
the missing case (skipped reason and non-`CLEAN` verdict). No new suite file.

## 2. Forced PR live check on manual dispatch

Changed: `.github/workflows/ci.yml`. New `workflow_dispatch` inputs:

- `force_live_upstream`: boolean, default `false`; forces the live step on a
  manual dispatch.
- `live_upstream_url`: optional string, default empty; overrides the upstream
  URL for the forced live step (empty uses the public DeepWiki URL or
  `AGENT_ENV_LIVE_UPSTREAM_URL`), so a manual run can prove the network-miss
  SKIP path.

The step name is `Probe one public upstream once (pull request or forced
dispatch)`. The cache restore step and the probe step run when
`github.event_name == 'pull_request' || inputs.force_live_upstream == true`.
Nothing else changed: 5 s probe timeout, hard 20 s step timeout (`timeout 20s`,
exit 124 maps to SKIP/exit 0), exit 0 on a network miss, exit 1 only on a
contract break, and the nightly `.github/workflows/live-upstream.yml` stays
unchanged.

### Forced public upstream PASS run

- Dispatch input: `force_live_upstream=true`, `live_upstream_url` empty.
- Run URL: https://github.com/LukaszZAtos/mcp-aio/actions/runs/50620071991
  (head `72a61e2d`, the R387 commit).
- Job `Dependency and surface scan`, step 9 `Probe one public upstream once
  (pull request or forced dispatch)`: completed success.
- Step output:

  ```text
  2026-12-20T11:45:54.5988785Z PASS R379 PR live upstream https://mcp.deepwiki.com/mcp: contract ok (3 tools, cached)
  ```

### Forced network-miss SKIP run

- Dispatch input: `force_live_upstream=true`,
  `live_upstream_url=https://nonexistent-r387.invalid/mcp`.
- Run URL: https://github.com/LukaszZAtos/mcp-aio/actions/runs/50621214346
  (head `7d609aa3d5`, main after the R387 commit).
- Job `Dependency and surface scan`, step 9 `Probe one public upstream once
  (pull request or forced dispatch)`: completed success.
- Step env showed `AGENT_ENV_LIVE_UPSTREAM_URL:
  https://nonexistent-r387.invalid/mcp`.
- Step output:

  ```text
  2026-12-20T11:52:12.2756240Z SKIP R379 PR live upstream https://nonexistent-r387.invalid/mcp: network unavailable (blocked_target:dns); last cached probe has 3 tools from 2026-12-20T11:45:54.597Z
  ```

## 3. Gates and CI

Local gates for R387:

- `npm test` (console, 88 suites): exit 0 (no new suite file)
- `npm run lint` (console): exit 0 (`tsc --noEmit`)
- `npm run build` (console): exit 0 (dist + dist-server written)
- `npm run verify:docs` (`agent-env-mcp-server`): exit 0
- `MCP_AIO_DIR=. npm run check:facts` (root): exit 0, 0.1.73 with 385 tools in 52 groups, 88 suites, 7 profiles
- `npm run verify:generated` (console): exit 0, 7/7 artifacts fresh
- `npm run security:scan` (console): exit 0, high=0 medium=106 files=369 packages=391 surfacePin=match surfaceManifest=match
- `npm run i18n:gate` (console): exit 0
- Focused `tests/execution-security.test.ts`: exit 0, including both new
  standard SHA-1 LFS store layouts and the missing case.

The known `console/agent-env-mcp-server/src/store/rag-lexicon.ts:126` Polish
diacritic failure did not occur on this rebased main; that file was not edited
in R387.

CI result after manual dispatch with the new input:

- PASS run `50620071991` (head `72a61e2d`): overall `failure`, but the forced
  live step `Probe one public upstream once (pull request or forced dispatch)`
  succeeded with the PASS output above.
- MISS run `50621214346` (head `7d609aa3d5`): overall `failure`, but the forced
  live step succeeded with the SKIP output above and exited 0.
- Check-runs for both heads: 49 total, 45 success, 4 failure. The failures are:
  `Page against the repository` (known red, deploy credential),
  `Deploy production site` (known red, deploy credential), and two
  `Operator console` entries (push run and dispatch run).
- The `Operator console` failure is step `Memory recall gate`:
  `The RAG index exceeded the limit of 6000 chunks. Remove unneeded documents
  before adding more.` It is not caused by R387: the push run `45845143`
  (R386, before R387 was committed) already failed the same step on main.
  It was left alone as outside R387 scope. The two known site checks stay red
  on the missing deploy credential and were left alone.
- The local `rag-lexicon.ts:126` Polish diacritic failure did not occur on this
  run; that file was not edited.
