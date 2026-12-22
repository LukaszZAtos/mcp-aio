# R382 proof — 12-hour auto-update dry run

**Date:** 2026-12-20
**Repo:** `LukaszZAtos/mcp-aio`, `main` at `47f6121a` before this round, rebased
onto `57a4cd0b` (which keeps upstream's retry of transient npm install errors),
then fast-forwarded to `ef8c93d9`. The full `npm test` passed on `57a4cd0b`;
after the final rebase the affected upstream tests (`execution-security`,
`site-start-data`, `token-budget`) and all local gates were rerun and passed.
**Version:** console `0.1.73` (unchanged), 385 tools in 52 groups, 88 suites,
6 languages. No publish, tag, force push, tool or threshold change.

## Current path before this round

1. In-process scheduler `AutoUpdateManager.start()` loaded
   `$AGENT_ENV_HOME/auto-update/state.json`, waited 60 s, then checked every
   12 hours. There was **no GitHub Actions scheduled workflow** for auto-update.
2. `GET https://api.github.com/repos/LukaszZAtos/mcp-aio/commits/main` returned
   the branch SHA. The code compared that SHA with `currentSha` and
   `lastSuccessSha`; a match ended in `idle` / `up_to_date`. It did not compare
   semantic versions.
3. The flag `AGENT_ENV_AUTO_UPDATE` defaulted to **off**, so a plain install
   did nothing. The other defaults were 12 h, branch `main`, directory
   `$AGENT_ENV_HOME/auto-update`.
4. On a different SHA it downloaded
   `https://codeload.github.com/LukaszZAtos/mcp-aio/tar.gz/<sha>`, wrote
   `tmp/<sha>.tgz`, ran `tar -xzf` into `tmp/<sha>-src`, checked for root and
   `console/package.json`, ran `npm ci` and `npm run build` in root and
   `console/` (the merged R382 code also keeps upstream `7d609aa3`: one retry of
   `npm ci` on a transport reset, DNS error or timeout), required
   `console/dist-server/server.mjs`, started it on a free
   port and polled `GET /api/health` for `{"ok": true}`.
5. On success it swapped the `current` symlink through a temporary symlink and
   `rename`, saved `pendingSha`, asked the process to restart with exit code 75
   and marked the update booted after listen. `bin/entrypoint.mjs` starts from
   `current` and rolls back a pending version that exits before boot.
6. Failures kept the previous version, wrote `state.json` through a temporary
   file and `rename`, logged a redacted reason, backed off one interval and
   stopped after three failures for the same SHA.
7. The signed release manifest generator and fixture verifier existed, but
   auto-update **never fetched a manifest or checked a signature**. The trusted
   key file was not in the repo. There was no declared-size check for a
   truncated transfer.

## What changed in R382

- `console/src/server/release-manifest.ts`: verifies canonical JSON,
  `treeDigest`, trusted key status, key id fingerprint, Ed25519 signature,
  expected commit and version, package versions, file size/SHA-256 and
  unlisted files.
- `console/src/server/auto-update.ts`: default on; fetches
  `release-manifest.json` and `.sig` for the exact SHA when present; refuses
  before npm and again before the switch on any manifest error; refuses
  incomplete or interrupted downloads and unreadable archives; adds one-line
  `...; old version kept` reasons and refusal logs; keeps atomic state write
  with temporary-file cleanup.
- `release-public-keys.json` at repo root and `/app/release-public-keys.json`
  in the console image: empty registry until the production key is added.
- Tests in existing suite `console/tests/restart-continuity.test.ts` (88 suites
  unchanged): default on, valid signature, bad signature, missing trusted key,
  half-downloaded transfer, unreadable archive, failed health check with old
  build kept, valid state and no temporary state file.
- Docs: README automatic-update section, `console/docs/auto-update.md`,
  `console/docs/operator-runbook.md` section 48,
  `console/docs/release-manifest.md`, six-language settings help and
  `console/docs/research/r382-auto-update-dry-run.md`.
- Dry-run script: `console/scripts/r382-auto-update-dry-run.mts`.
- Rebase gate repair: upstream `69ebf146` removed the only use of the key
  `konsensus-1-rundy-0-8nd3f` but left its catalog entry, so the existing
  dead-key assertion failed. Removed that unused entry from the i18n catalog
  inputs and rebuilt the six locales. No displayed text changed.

## Dry run: five runs on loopback with installed defaults

Command:

```text
cd console && npx tsx scripts/r382-auto-update-dry-run.mts
```

Setup: one `AutoUpdateManager` with `env: {}` (so defaults apply: enabled,
12 h, `main`, `$AGENT_ENV_HOME/auto-update`), a loopback HTTP server serving
the commit JSON, real `.tgz` archives, real manifests signed by the existing
`agent-env-mcp-server/scripts/release-manifest.mjs` generator and `.sig` files,
real tar extraction, real verifier, real state/symlink writes, and the real
`/api/health` child process. Only the `npm` build commands and the restart call
are stubbed. A test Ed25519 key was passed as the trust anchor because the
production registry is empty (D3). Run output:

```json
{
  "defaults": {
    "enabled": true,
    "intervalHours": 12,
    "branch": "main"
  },
  "results": [
    {
      "label": "1 newer build updates",
      "advertisedSha": "5ccfd4312d5d995550c1793454c88ee6ec6ae42f",
      "lastResult": "success",
      "reason": "updated",
      "currentSha": "5ccfd4312d5d995550c1793454c88ee6ec6ae42f",
      "link": "versions/5ccfd4312d5d995550c1793454c88ee6ec6ae42f",
      "nextCheckAt": "2026-12-21T00:00:00.000Z",
      "buildsRun": 2,
      "restarts": 1,
      "log": [
        "[auto-update] updated to 5ccfd4312d5d995550c1793454c88ee6ec6ae42f"
      ]
    },
    {
      "label": "2 nothing new does nothing",
      "advertisedSha": "5ccfd4312d5d995550c1793454c88ee6ec6ae42f",
      "lastResult": "idle",
      "reason": "up_to_date",
      "currentSha": "5ccfd4312d5d995550c1793454c88ee6ec6ae42f",
      "link": "versions/5ccfd4312d5d995550c1793454c88ee6ec6ae42f",
      "nextCheckAt": "2026-12-21T12:00:00.000Z",
      "buildsRun": 2,
      "restarts": 1,
      "log": []
    },
    {
      "label": "3 bad signature refuses",
      "advertisedSha": "8c968012fe9db8a37597563b7aee9dc5b9e7ec60",
      "lastResult": "rollback",
      "reason": "manifest failed: MANIFEST_SIGNATURE_INVALID: the Ed25519 signature does not verify; old version kept",
      "currentSha": "5ccfd4312d5d995550c1793454c88ee6ec6ae42f",
      "link": "versions/5ccfd4312d5d995550c1793454c88ee6ec6ae42f",
      "nextCheckAt": "2026-12-22T00:00:00.000Z",
      "buildsRun": 2,
      "restarts": 1,
      "log": [
        "[auto-update] manifest failed: MANIFEST_SIGNATURE_INVALID: the Ed25519 signature does not verify; old version kept"
      ]
    },
    {
      "label": "4 half-downloaded file refuses",
      "advertisedSha": "4a7fdeea94aeb47cd446c3c6a86493a4a61cdc96",
      "lastResult": "rollback",
      "reason": "download failed: tarball download was incomplete or interrupted: fetch failed (other side closed); old version kept",
      "currentSha": "5ccfd4312d5d995550c1793454c88ee6ec6ae42f",
      "link": "versions/5ccfd4312d5d995550c1793454c88ee6ec6ae42f",
      "nextCheckAt": "2026-12-22T12:00:00.000Z",
      "buildsRun": 2,
      "restarts": 1,
      "log": [
        "[auto-update] download failed: tarball download was incomplete or interrupted: fetch failed (other side closed); old version kept"
      ]
    },
    {
      "label": "5 failing health check keeps old build",
      "advertisedSha": "f9a035e00e2563c4c6c740034b7c2a0936ca9fc5",
      "lastResult": "rollback",
      "reason": "health failed: new server did not answer /api/health in time; old version kept",
      "currentSha": "5ccfd4312d5d995550c1793454c88ee6ec6ae42f",
      "link": "versions/5ccfd4312d5d995550c1793454c88ee6ec6ae42f",
      "nextCheckAt": "2026-12-23T00:00:00.000Z",
      "buildsRun": 4,
      "restarts": 1,
      "log": [
        "[auto-update] health failed: new server did not answer /api/health in time; old version kept"
      ]
    }
  ]
}
```

Summary of the five runs:

| Run | Result | Old build | Build / restart |
| --- | --- | --- | --- |
| 1 newer build updates | pass, `success` | replaced by A | 2 builds, 1 restart |
| 2 nothing new does nothing | pass, `idle` / `up_to_date` | A stays | 0 new builds, 0 new restarts |
| 3 bad signature refuses | pass, refused with `MANIFEST_SIGNATURE_INVALID` | A stays | 0 new builds, 0 new restarts |
| 4 half-downloaded file refuses | pass, refused with incomplete download reason | A stays | 0 new builds, 0 new restarts |
| 5 health check fails | pass, refused with `health failed: ...; old version kept` | A stays | builds ran for D, 0 new restarts |

Every run also asserted: `state.json` parses as complete JSON, no `.tmp` file
is left in the auto-update directory, and state plus logs contain no stack
trace. `pendingSha` is `null` at the end.

## Checks observed locally

| Check | Result |
| --- | --- |
| `cd console && npm run lint` | pass (`tsc --noEmit`) |
| `cd console && npx tsx tests/restart-continuity.test.ts` | pass (`RESTART CONTINUITY SUITE PASSED`) |
| `cd console && npx tsx scripts/r382-auto-update-dry-run.mts` | pass, five runs as above |
| `cd console && npm run build` | pass |
| `cd console && npm run i18n:gate` | pass, 0 gaps |
| `cd console && npm run security:scan` | pass, high=0, fresh report |
| `cd console && npm run verify:generated` | pass, 7/7 fresh |
| `npm run check:facts` (repo root) | pass, 0.1.73 / 385 tools / 52 groups / 88 suites |
| `cd agent-env-mcp-server && npm run verify:docs` | pass; initial run before this proof file existed failed only on the three missing-proof links |
| `cd console && npm test` | pass, exit 0, all 88 suites (after rebase onto `57a4cd0b`) |
| CI check-runs on the pushed commit | reported in the final message after push |
