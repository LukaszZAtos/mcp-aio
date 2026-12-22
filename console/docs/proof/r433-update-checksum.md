# R433 — auto-update download checksum integrity

Date: 2026-12-21. Scope: auto-update download path, its CLI status, release
workflow checksum producer, offline tests, `console/docs/auto-update.md`,
`console/CHANGELOG.md` and this proof. No publish, tag, force push, version
bump, budget/gate change, tool/host/profile/suite count change or setup default
change. Version stays 0.1.75; 386 tools in 52 groups, 20 hosts, 7 profiles and
88 suites stay unchanged; the update cadence stays 12 h and on by default.

## What was found

- The updater downloads the GitHub codeload source archive
  `https://codeload.github.com/LukaszZAtos/mcp-aio/tar.gz/<sha>`. It does not
  download the npm release tarball built by `.github/workflows/release.yml`
  (`npm pack` into `release/`).
- `.github/workflows/release.yml` wrote only `release/npm-tarball.sha256` for the
  npm tarball and uploaded it in the `release-sbom` artifact. It did not publish
  a checksum for the codeload source archive the updater actually downloads.
- There are no GitHub Releases or release assets on the repository today
  (`GET /releases` returns an empty list), so the updater cannot find a
  published checksum from GitHub Releases API yet.
- `release-public-keys.json` is still empty (D3), so signed-manifest
  verification cannot protect the download yet.

## What changed

- `console/src/server/auto-update.ts`:
  - Enforce size before hashing: declared `Content-Length` is checked against
    `AUTO_UPDATE_MAX_ARCHIVE_BYTES` (256 MiB) before reading the body, and the
    streamed body uses a bounded reader that refuses more than the limit. The
    real codeload archive for `32570007` measured 204,640,979 bytes, below the
    limit. Empty and truncated downloads are refused before hashing or unpacking.
  - Compute SHA-256 of the downloaded bytes after download and before unpacking.
    Fetch the expected checksum through the GitHub Releases API
    (`https://api.github.com/repos/LukaszZAtos/mcp-aio/releases?per_page=100`):
    use asset `mcp-aio-<sha>.tar.gz` field `digest` (`sha256:<64 hex>`) when
    present, otherwise download release asset `SHA256SUMS` (or
    `mcp-aio-<sha>.tar.gz.sha256`) and parse the line for
    `mcp-aio-<sha>.tar.gz` or `<sha>.tar.gz`.
  - Validate every checksum string from the network as exactly 64 hex
    characters (case-insensitive input, lowercase compare) before comparing;
    malformed values are refused as invalid.
  - On mismatch, delete `tmp/<sha>.tgz`, keep the running version and `current`
    link untouched, write one plain log line
    `[auto-update] download failed: tarball sha256 mismatch (expected <expected>, got <actual>); old version kept`
    and record the reason for `update --status`.
  - Record `lastSourceUrl`, `lastExpectedSha256`, `lastActualSha256` and
    `lastChecksumStatus` (`matched|missing|mismatch|invalid|not_checked`) in
    `state.json` and expose them in the manager snapshot.
- `console/agent-env-mcp-server/src/update-cli.ts`: `update --status` and
  `--status --json` show the last attempt source URL, expected and actual
  SHA-256 (text shows `none published` when the release has no checksum; JSON
  uses `null`), checksum status and result, while keeping the existing fields
  and lines compatible.
- `.github/workflows/release.yml`: the package step that builds the release
  tarball writes `release/SHA256SUMS` next to `release/npm-tarball.sha256`. It
  contains the npm tarball digest and the SHA-256 of the exact codeload source
  archive for `$GITHUB_SHA` (`mcp-aio-<sha>.tar.gz`), and the file is uploaded
  in the `release-sbom` artifact. The workflow does not create a GitHub Release
  or publish assets (D3 owner decision), so the updater's compat mode applies
  until release assets are published.
- `console/docs/auto-update.md`: documents the size-first and SHA-256 checks,
  how the checksum is produced and fetched, status fields, the strict flag, the
  default compat mode and the limitation that a checksum from the same server
  catches corruption and a swapped/truncated asset but a signature is still
  needed against a malicious mirror (waiting for the key, D3). All markers read
  by `scripts/auto-update-data.mjs` were preserved; `node
  scripts/auto-update-data.mjs --check` exits 0.
- `console/tests/restart-continuity.test.ts`: offline local-file/mock tests for
  matching SHA256SUMS, release asset digest, corrupted byte (version and
  `current` untouched, temp file removed, one `; old version kept` log line,
  build/extract/restart counts unchanged, status text/JSON), empty and
  truncated download, oversized declared and streamed download refused before
  hashing and checksum lookup, missing-checksum compat default, strict refusal
  and invalid checksum format. Existing rollback and watchdog tests remain
  green; suite count stays 88.
- `console/CHANGELOG.md`: one entry under `## Unreleased`.
- `console/docs/proof-security/dependency-scan.md`: generated summary refresh
  from running `npm run security:scan` (`high=0 medium=114 files=389`), needed
  for `verify:generated`; no security rules or gates changed.

## Missing-checksum default and why

Default is **compat mode**: when no checksum is published, log one warning line
`[auto-update] no sha256 checksum published for <sha>; checksum not verified (compatible mode)`,
record `checksumStatus: missing`, `expectedSha256: null`, and continue the
update. Reason: no GitHub Releases or assets are published today, and the
updater downloads the codeload archive rather than the npm release tarball, so
refusing by default would stop existing main installs from updating. Strict mode
is available with one flag: `AGENT_ENV_AUTO_UPDATE_REQUIRE_CHECKSUM=1` (also
`true`, `on`, `yes`) refuses a missing checksum with
`download failed: no published sha256 checksum for <sha> (strict mode); old version kept`,
removes the temp file and leaves the version and `current` unchanged.

## Verification

- `cd console && npx tsc --noEmit` (`npm run lint`): exit 0.
- `cd console && npx tsx tests/restart-continuity.test.ts`: exit 0,
  `RESTART CONTINUITY SUITE PASSED`.
- `cd console && npx tsx tests/release-manifest.test.ts`: exit 0 (workflow
  markers/order preserved).
- `cd console && npm run verify:generated`: exit 0, 15/15 artifacts fresh
  (including `site-auto-update`).
- `node scripts/auto-update-data.mjs --check`: exit 0, root site data matches
  the repository; site files were not edited.
- `MCP_AIO_DIR=. npm run check:facts`: exit 0, 0.1.75, 386 tools in 52 groups,
  20 hosts, 88 test suites, 7 client profiles.
- `cd console && npm run security:scan`: exit 0, `high=0`, medium=114,
  files=389, packages=391, poisoningTools=382, poisoningSkills=7,
  surfacePin=match, surfaceManifest=match.
- `cd console && npm test`: exit 0 (ran before the final rebase onto
  `66a99a16`; after the rebase the focused restart-continuity suite, lint,
  verify:docs, verify:generated, check:facts, security scan, generator check
  and diff check were rerun green, and CI runs the full suite on the pushed
  tree).
- `cd agent-env-mcp-server && npm run verify:docs`: exit 0 (the earlier
  untracked site asset citation in `console/docs/proof/site-auto-update.md`
  was fixed upstream in `66a99a16`; no site or unrelated proof edited here).
- `cd console && npx tsx tests/restart-continuity.test.ts` after rebase: exit
  0, `RESTART CONTINUITY SUITE PASSED`.
- `git diff --check`: exit 0.
- Rebase onto `66a99a16` resolved `console/CHANGELOG.md` by keeping all
  upstream entries and adding the R433 entry, and regenerated
  `console/docs/proof-security/dependency-scan.md` with the merged tree.

## CI

Push to `main` (commit `3e7274c3`) triggered CI automatically; no manual
`workflow_dispatch` was needed. CI run `50854520645`
(https://github.com/LukaszZAtos/mcp-aio/actions/runs/50854520645) completed
`success`: all 23 jobs passed, including `Documentation claims`, `Operator
console`, `Dependency and surface scan`, `Packed tarball`, `Root site`,
`Console widths` and `Site release sync`. Other workflows on the same commit:
`Server startup and memory gate`, `Distribution` and `Lighthouse` passed;
`Site version` failed (the known deploy-token red, not touched). The unrelated
`Memory recall gate` was not touched.
