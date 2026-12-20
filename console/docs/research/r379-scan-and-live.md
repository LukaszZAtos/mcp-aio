# R379 — tracked `.gitattributes`, LFS bytes and the PR live upstream check

**Date:** 2026-12-20
**Scope:** close three gaps without changing version 0.1.73, thresholds,
baselines, tool counts, the 382/52 surface, the 7 prefix hashes or timing gates.
No new test suite file, so the total stays 88.

## What changed

1. **`.gitattributes` scan boundary.** `scanWorkspaceAttributes` in
   `console/agent-env-mcp-server/src/git/service.ts` reads tracked paths from
   `git ls-files -z` with the local safety flags and `GIT_NO_LAZY_FETCH=1`.
   Only tracked `.gitattributes` paths, the root file and
   `.git/info/attributes` are read; there is no directory walk and no symlink
   follow. The old 10,000-directory walk is gone. A named cap
   `MAX_TRACKED_ATTRIBUTE_PATHS = 1_000_000` protects a very large repository
   from unbounded work; the result carries `capHit` and `cap`, also under
   `RepoHygieneAuditReport.gitAttributesScan`. A fixture with 10,001
   directories showed the old walk stopping at `capHit: true` with no filters;
   the new scan found the tracked rule in the last directory with
   `capHit: false`.
2. **Git LFS raw bytes.** `parseLfsPointer` recognises the Git LFS pointer
   header, `oid sha256:<64 hex>` and `size`. `resolveLfsObjectText` runs
   `git cat-file blob <oid>` with `GIT_NO_LAZY_FETCH=1` from the local store
   only, with a byte limit. Both the repo hygiene audit and the static security
   scan read the resolved bytes for secret patterns; the finding uses source
   `lfs_object`. If the local object is missing or too large, the path is added
   to `skippedFiles` with a reason such as
   `lfs_object_missing_local: git cat-file failed without network`, counted as
   a warning so the verdict is not `CLEAN`, with a recommendation to fetch the
   LFS objects.
3. **Bounded PR live upstream check.** `console/agent-env-mcp-server/src/federation/live-check.ts`
   holds the pure tool/error contract validators, cache read/write, network
   miss classification and `runLiveUpstreamPrCheck`. `console/tests/live-upstream.test.ts`
   keeps the full nightly mode and adds `AGENT_ENV_LIVE_UPSTREAM_PR=1`: one
   public upstream attempt, 5 s probe timeout, hard timeout wrapper and a 12 h
   cached successful probe. `ci.yml` runs it only on pull requests in the
   `security-scan` job with `timeout 20s` (exit 124 maps to SKIP/exit 0) and
   `actions/cache@v6` for `console/.cache/live-upstream`. A network miss or
   timeout exits 0 with a clear SKIP reason; only a tool-shape or error-shape
   contract break exits 1. `.github/workflows/live-upstream.yml` is unchanged.

## Tests and proof

- `execution-security.test.ts`: `testR379TrackedAttributesAndLfsAfter` covers
  the tracked nested `.gitattributes`, untracked tree not walked, `capHit`
  report, local LFS object secret scan in a SHA-256 repository, and missing
  local LFS object skipped with reason and non-clean verdict.
- `resilience.test.ts`: `testR379PrLiveUpstreamCheck` covers contract validators,
  network miss and hard timeout skipping, contract break failing, cache reuse
  and stale cache fallback.
- Proof: `console/docs/proof/r379-scan-and-live.md`.
