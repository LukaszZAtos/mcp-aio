# R379: tracked `.gitattributes`, LFS bytes and the PR live upstream check — proof

Date: 2026-12-20. Repository: `mcp-aio`, branch `main`, console version
`0.1.73` (no version bump in R379). Thresholds, baselines, tool counts, the
382/52 surface, the 7 prefix hashes, timing gates and the 88-suite count are
unchanged. No publish, tag or force push.

## 1. `.gitattributes` scan boundary

Changed: `console/agent-env-mcp-server/src/git/service.ts`.
`scanWorkspaceAttributes()` replaces the 10,000-directory walk with
`git ls-files -z` (local safety args, `GIT_NO_LAZY_FETCH=1`). Only tracked
`.gitattributes` paths, the root `.gitattributes` and `.git/info/attributes`
are read; symlinks are not followed. The result is

```json
{ "source": "git-ls-files", "filterNames": [], "trackedPaths": 0,
  "scannedAttributeFiles": 0, "capHit": false, "cap": 1000000 }
```

`MAX_TRACKED_ATTRIBUTE_PATHS = 1_000_000` is a named constant with a reason
comment. When reached, `capHit` is `true` and `cap` reports the value; the same
object is in `RepoHygieneAuditReport.gitAttributesScan`. A test also calls
`scanWorkspaceAttributes(repo, { maxTrackedPaths: 1 })` and gets
`capHit: true, cap: 1`.

### Fixture before and after (10,001 directories)

Fixture: a Git repository with 10,000 empty directories under `d/`, plus
`z-last/.gitattributes` (`*.txt filter=r379-deep`) tracked with
`z-last/note.txt`. The "before" column is the old directory-walk algorithm
(same 10,000 directory cap); "after" is the new tracked-path scan.

```text
ATTR_BEFORE {"filters":[],"capHit":true,"dirsVisited":10000}
ATTR_AFTER {"source":"git-ls-files","filterNames":["r379-deep"],"scannedAttributeFiles":2,"trackedPaths":2,"capHit":false,"cap":1000000}
```

Before: the walk hit the cap and missed the rule. After: the tracked rule is
read from its path with no directory walk and no cap hit. The test
`testR379TrackedAttributesAndLfsAfter` also checks that a tracked nested
`.gitattributes` is read, an untracked nested `.gitattributes` is not walked,
and a small cap reports `capHit`.

## 2. Git LFS raw bytes

Changed: `service.ts` (`parseLfsPointer`, `resolveLfsObjectText`) and
`verification.ts` (repo hygiene audit and static security scan). A tracked file
whose first line is `version https://git-lfs.github.com/spec/v1` is resolved
with `git cat-file blob <oid>` from the local object store only
(`GIT_NO_LAZY_FETCH=1`, no network). Missing/oversized/invalid objects go to
`skippedFiles` with a reason and count as a warning, not as clean.

### Fixture before and after

Fixture: a SHA-256 Git repository with a tracked file data/config.json that is a
Git LFS pointer; its local blob contains
`sk-R379FixtureSecret0123456789abcdef` and is stored by `git hash-object -w`
under the pointer's `oid sha256:...`.

```text
LFS_BEFORE {"scannedRawPointer":true,"secretFoundInPointer":false}
LFS_AFTER {"resolvedOk":true,"finding":[{"location":"data/config.json","source":"lfs_object","severity":"critical","kind":"OpenAI / Provider Secret Key"}],"skippedFiles":[]}
```

Before: the scanner read only the pointer, so it found no secret. After: it
scanned the local object bytes and reported the critical finding with
`source: "lfs_object"`.

Missing local object fixture (file data/missing.json, pointer oid not in the
local store):

```text
LFS_MISSING {"skippedFiles":[{"path":"data/missing.json","reason":"lfs_object_missing_local: git cat-file failed without network"}],"verdict":"WARNINGS","recommendations":[...,"Fetch the missing local Git LFS objects and rerun the audit; skipped LFS paths are not clean.",...]}
```

The path is skipped with its reason, `verdict` is `WARNINGS` (not `CLEAN`),
`skippedFiles` is present on both the hygiene and static security reports, and
the recommendation names LFS. The focused `execution-security.test.ts` run
passed both fixtures.

## 3. Bounded PR live upstream check

Added: `console/agent-env-mcp-server/src/federation/live-check.ts`, PR mode in
`console/tests/live-upstream.test.ts`, and a PR-only step in the `security-scan`
job of `.github/workflows/ci.yml` with `actions/cache@v6` and `timeout 20s`.
The nightly `.github/workflows/live-upstream.yml` is unchanged.

Pull-request step behavior on this host:

- Public DeepWiki first run (5 s probe timeout, 20 s step timeout):

  ```text
  PASS R379 PR live upstream https://mcp.deepwiki.com/mcp: contract ok (3 tools, cached)
  ```

  Cache written: the PR cache file console/.cache/live-upstream/probe.json with `toolCount: 3`
  and tool names `live__ask_wiki_question`, `live__read_wiki_contents`,
  `live__read_wiki_structure`.

- Second run with the fresh cache (12 h TTL):

  ```text
  SKIP R379 PR live upstream https://mcp.deepwiki.com/mcp: cached probe is fresh (3 tools, age 1s)
  exit 0
  ```

- Network miss (`AGENT_ENV_LIVE_UPSTREAM_URL=https://nonexistent-r379.invalid/mcp`,
  empty cache):

  ```text
  SKIP R379 PR live upstream https://nonexistent-r379.invalid/mcp: network unavailable (blocked_target:dns); no cached probe
  exit 0
  ```

  No cache file was written. A hard timeout also returns exit 0 with SKIP and
  `timeout`; `timeout 20s` exit 124 in CI maps to SKIP/exit 0.

- Contract break: `validateLiveToolsContract` fails on missing/duplicate tool
  name, invalid payload JSON, non-object `inputSchema`, count mismatch or
  non-ready probe; `validateErrorShape` / `validateToolErrorResult` fail on a
  non-error result, missing/empty error text or a non-integer JSON-RPC code.
  `runLiveUpstreamPrCheck` returns exit 1 only for these contract breaks. The
  focused `resilience.test.ts` run passed network miss, hard timeout, contract
  break and cache cases.

## 4. Gates and CI

Local gates run for R379 after `git pull --rebase --autostash origin main`
(rebased onto `c4ca6471`; the autostash conflict in the refreshed dependency
report was resolved by taking main's report and rerunning `security:scan`):

- `npm test` (console, 88 suites): exit 0 (no new suite file)
- `npm run lint` (console): exit 0 (`tsc --noEmit`)
- `npm run build` (console): exit 0 (dist + dist-server written)
- `npm run verify:docs` (`agent-env-mcp-server`): exit 0, every link/anchor/number matches
- `MCP_AIO_DIR=. npm run check:facts` (root): exit 0, 0.1.73 with 390 tools in 52 groups, 88 suites, 7 profiles
- `npm run verify:generated` (console): exit 0, 7/7 artifacts fresh
- `npm run security:scan` (console): exit 0, high=0 medium=106 files=369 packages=393 surfacePin=match surfaceManifest=match (refreshed `console/docs/proof-security/dependency-scan.md`)
- `npm run i18n:gate` (console): exit 0, OK (113 UI files + server files)
- Focused suites: `tests/execution-security.test.ts` exit 0,
  `tests/resilience.test.ts` exit 0.

Rebase note: the first rebase exposed an unrelated main regression: the
self-improvement blocker check failed on a literal Polish diacritic in
rag-lexicon.ts outside the `i18n-data` block. The later main commits
(`8a9363cd` and after) moved that Polish query data into the `i18n-data`
block; the final rebase onto `84d3ae32` takes those main files unchanged. The
R379 commit therefore contains no unrelated source fix and does not revert any
other chat's commit. The gates below are rerun on the final rebased commit.

CI result after manual dispatch of `ci.yml` on `main`: dispatch returned HTTP 204;
workflow run `50617206366` on head `7076ed3f` (which contains R379 commit
`8998ac43`) completed `success` with 21/21 check-runs success, including
`Dependency and surface scan`, `Operator console`, `Documentation claims`,
`Server speed and memory`, `Root site` and `Console container image`. The two
known red checks `Page against the repository` and `Deploy production site`
were not part of this dispatch run's 21 check-runs; they stay red on the
push-triggered workflows and were left alone.
