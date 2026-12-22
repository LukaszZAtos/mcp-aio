# R148 proof — automatic update from GitHub every 12 h

Date: 2026-12-17. Version stays 0.1.72, 390 tools in 52 groups, 88 suites, no
new dependency, no new tool, no site change. No tokens or env values appear
below.

## What changed

- `console/src/server/auto-update.ts`: opt-in `AutoUpdateManager`. Reads
  `AGENT_ENV_AUTO_UPDATE` (off by default), interval (12 h), directory and
  branch. Checks `https://api.github.com/repos/LukaszZAtos/mcp-aio/commits/<branch>`,
  downloads the exact SHA tarball from HTTPS codeload, extracts to
  `versions/<sha>/`, runs `npm ci` and `npm run build` in the root and in
  `console/`, verifies `/api/health` on a temporary port, atomically switches
  the `current` symlink and restarts. Failures keep the previous version,
  record a redacted reason, back off by one interval and stop after three failed
  attempts for the same SHA. State is `state.json` inside the auto-update
  directory only; data in `AGENT_ENV_HOME` is untouched.
- `console/server.ts`: creates the manager (disabled unless enabled), exposes
  admin-only `GET /api/system/auto-update`, passes a graceful restart handler
  (close listener, wait for in-flight requests, stop background work, exit 75
  under the entrypoint or re-exec the new version), marks a pending update as
  booted after listen and starts the scheduler.
- `console/bin/entrypoint.mjs`: starts the server from the `current` symlink
  when present, loops on exit code 75, and rolls `current` back to
  `previousSha` when a pending version exits before boot, recording the
  rollback in `state.json`.
- `console/src/components/SettingsModal.tsx`: status section (enabled, last
  check, result, found/current SHA, next check, reason, attempts) from the
  admin endpoint. New strings in all six languages via
  `i18n-base.json` and `part-112-auto-update.json`.
- Docs: `console/docs/auto-update.md`, `console/docs/operator-runbook.md`
  section 48, `console/CHANGELOG.md` under 0.1.72.
- Tests: extended existing `console/tests/restart-continuity.test.ts` (suite
  count stays 88): disabled does nothing and writes no state; new SHA builds,
  health-checks, switches `current` and restarts once; same SHA does no work;
  build and health failures roll back and never restart onto the bad code;
  backoff before retry, limit after three failures and reset on a new SHA;
  GitHub tokens and env secrets are absent from state and logs.

## Local run

Environment: Node 22, `console/node_modules` installed from `package-lock.json`,
no network used by the tests (mocked `fetch` returns fixed 40-character SHAs
and a stub tarball).

```text
$ cd console && npx tsx tests/restart-continuity.test.ts
...
RESTART CONTINUITY SUITE PASSED
exit 0
```

The local run used a temporary auto-update directory with fixed SHAs
(`aaa…`, `bbb…`, `ccc…`, `ddd…`, `eee…`, `fff…`), a mocked GitHub commit
endpoint, mocked tarball extraction that writes `package.json`,
`console/package.json` and `console/dist-server/server.mjs`, and mocked
`npm`/test-health/restart handlers. It verified the `current` symlink target
`versions/<sha>` after the successful update and verified that it does not
exist after a failed build or health check. The proof run also checked that the
word `[REDACTED]` replaces a raw GitHub token and `AGENT_ENV_UI_TOKEN` value
in both `state.json` and the log lines.

## Checks observed

| Check | Result |
| --- | --- |
| `cd console && npx tsc --noEmit` | pass |
| `cd console && npx tsx tests/restart-continuity.test.ts` | pass (includes R148) |
| `cd console && npm run i18n:gate` | pass, OK (103 UI files + server files, 3 allowlisted paths) |
| `cd console && npm run build` | pass |
| root `npm run check:facts` | pass, 390 tools / 52 groups / 88 suites / 0.1.72 |
| `cd console && npm run security:scan` | pass, high=0 medium=74 files=281 packages=393, fresh `docs/proof-security/dependency-scan.md` |
| CI on the pushed commit | reported in the agent message after push |
