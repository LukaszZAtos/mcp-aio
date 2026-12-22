# R382 research — the 12-hour auto-update path and its dry run

**Date:** 2026-12-20
**Repo state:** `main` on `47f6121a`, console `0.1.73`, 386 tools in 52 groups,
88 suites, 6 languages. No version bump, publish, tag or force push.

## What exists today

Before this round the console had an in-process auto-update from R148, with no
GitHub Actions scheduled workflow and no manifest check:

- `AutoUpdateManager.start()` schedules a check after 60 s, then every 12 h,
  using `nextCheckAt` from `$AGENT_ENV_HOME/auto-update/state.json`.
- The flag `AGENT_ENV_AUTO_UPDATE` defaulted to off. `intervalHours` defaulted
  to 12, branch to `main`, directory to `$AGENT_ENV_HOME/auto-update`.
- One cycle asked `api.github.com` for the tip SHA of `main`, compared it with
  `currentSha` / `lastSuccessSha`, downloaded the codeload tarball, extracted it
  to `versions/<sha>/`, ran `npm ci` and `npm run build` in root and `console/`,
  checked `/api/health` on a temporary port, swapped the `current` symlink and
  asked the process to restart with exit code 75. `bin/entrypoint.mjs` starts
  from `current` and rolls back a pending version that exits before boot.
- Failures kept the old version, wrote `state.json` through a temporary file
  and `rename`, logged a redacted reason, backed off, and stopped after three
  failures for one SHA.
- The signed release manifest generator and fixture verifier existed from
  R211/R240, but auto-update never fetched or checked a manifest. The documented
  trusted key file was not in the repo. There was no half-download size check.

## What did not hold for R382, and what changed

| Finding | Change |
| --- | --- |
| Default was off, so a plain install did not stay current | `AGENT_ENV_AUTO_UPDATE` now defaults to on; explicit `0`/`false`/`off`/`no` opts out. No new environment variable. |
| No manifest or signature check | Added `console/src/server/release-manifest.ts` and fetch/verify in `auto-update.ts`: canonical JSON, `treeDigest`, trusted key status and fingerprint, Ed25519 signature, commit SHA, package versions, file sizes/digests and unlisted files. Checked after extraction before npm and again before the switch. |
| No trusted key anchor in the install | Added root `release-public-keys.json` (empty registry until D3 key is added) and copied it to `/app/release-public-keys.json` in `console/Dockerfile`. A manifest present without a trusted key is refused with `MANIFEST_KEY_UNKNOWN`; a missing manifest keeps the HTTPS + health-check path and logs that fact. |
| Truncated transfer could fail as a raw `terminated` error | Fetch and body read now catch interrupted transfer, check `Content-Length` and produce `download failed: tarball download was incomplete...; old version kept`. `tar` failures produce `tarball archive is incomplete or unreadable`. |
| Refusal reasons and state needed to be user-readable and complete | Every failure reason is one line ending in `old version kept`, logged and saved without a stack trace. Temporary state files are removed on a failed write; `state.json` is always written then renamed. |
| Settings text and operator docs said "off by default" and "manifest not checked" | Updated six-language settings help, `console/docs/auto-update.md`, operator runbook section 48, `console/docs/release-manifest.md` and the README section. |

## Dry run

Script: `console/scripts/r382-auto-update-dry-run.mts`.
Run: `cd console && npx tsx scripts/r382-auto-update-dry-run.mts`.

It starts one manager with `env: {}` (installed defaults: enabled, 12 h,
`main`), a loopback HTTP server that serves the commit JSON, a real `.tgz`, a
manifest generated and signed by `agent-env-mcp-server/scripts/release-manifest.mjs`,
and its `.sig`. The run uses real tar extraction, the real verifier, real state
and symlink writes, and the real `/api/health` child process. Only the `npm`
build commands and the restart call are stubbed.

| Run | Setup | Observed result |
| --- | --- | --- |
| 1 newer build | Commit A, valid signed manifest, healthy new server | `success`, `currentSha=A`, `current -> versions/A`, 2 builds, 1 restart |
| 2 nothing new | Same commit A | `idle`, `up_to_date`, 0 new builds, 0 new restarts |
| 3 bad signature | Commit B, signature signed by another key | refused `manifest failed: MANIFEST_SIGNATURE_INVALID: the Ed25519 signature does not verify; old version kept`, `current` stays A, no build, no restart |
| 4 half-downloaded file | Commit C, loopback closes the tarball after half the bytes | refused `download failed: tarball download was incomplete or interrupted: fetch failed (other side closed); old version kept`, `current` stays A, no build, no restart |
| 5 failed health check | Commit D, new server answers `/api/health` with 500 | refused `health failed: new server did not answer /api/health in time; old version kept`, `current` stays A, no restart; builds ran for D |

The full captured output is in `console/docs/proof/r382-auto-update-dry-run.md`.

## Still open

- No production release signing key is configured (decision D3). The registry
  is empty, so signature enforcement is active only once a manifest and a
  matching public key are installed. Today `main` publishes no manifest for its
  commit, so the default path still relies on HTTPS, archive checks, the build,
  the health check and rollback.
- Auto-update still tracks the `main` tip SHA, not a semantic version number.
  A branch moving to an older SHA would be treated as a new build; the existing
  deploy process does not move `main` backwards.
- `upgrade` in `agent-env-mcp-server` still does not verify the manifest.
- No GitHub Actions scheduled workflow exists for auto-update; scheduling stays
  inside the running console and `/mcp` process.
