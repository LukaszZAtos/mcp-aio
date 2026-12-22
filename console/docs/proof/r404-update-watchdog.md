# R404 — update watchdog and readable state

Round R404 closes the gap left by R395: a good build can die between the
12-hour checks while nobody is watching. The updater process now runs a
watchdog on a short named interval, records its events in `state.json`, and the
CLI exposes machine-readable state and a foreground watchdog.

## Constants

| Constant | Value | Meaning |
| --- | --- | --- |
| `AUTO_UPDATE_WATCHDOG_INTERVAL_MS` | `120000` (2 minutes) | Delay between serving-build checks. Never the 12-hour update cycle. |
| `AUTO_UPDATE_WATCHDOG_MAX_RESTARTS` | `2` | Restart attempts before rolling back to the previous good build. |
| `AUTO_UPDATE_WATCHDOG_BACKOFF_MS` | `15000` (15 s) | Base wait before each restart, multiplied by the attempt number, plus 15 s after a restart before the next probe. |
| `AUTO_UPDATE_WATCHDOG_PROBE_TIMEOUT_MS` | `10000` (10 s) | Window for `/api/health` (`ok: true`) plus one real `task_list` call through `/mcp?profile=full`. |
| `AUTO_UPDATE_LOCK_NAME` | `auto-update` | File lock `.locks/auto-update.lock` in `AGENT_ENV_AUTO_UPDATE_DIR`, shared by the updater and the watchdog. |

No new environment variable is added. The watchdog runs from
`AutoUpdateManager.start()` when auto-update is enabled, and from
`mcp-aio update --watch` in the foreground.

## How restart and rollback decide

1. The watchdog takes the same lock as the updater with `tryWithLock`
   (non-blocking). If the lock is held, it does nothing and returns
   `lock_held`; `update --watch` exits with code 0 and prints
   `watchdog: update lock is held; exiting clean` without starting a build.
2. Under the lock it reads `state.json`. If `switching` is true (the update
   path sets it before changing `current` and clears it on success, failure,
   `markBooted` or entrypoint rollback), it records
   `lastWatchdogEvent: watchdog_skipped` with reason `update switch in progress`
   and skips the cycle.
3. It probes the serving build exactly like R395: `/api/health` must return
   `{"ok": true}`, then one real `tools/call` for `task_list` through
   `/mcp?profile=full` with a temporary `mcp:call` token must succeed inside the
   window.
4. On failure, while `watchdogRetries < AUTO_UPDATE_WATCHDOG_MAX_RESTARTS`:
   increment the retry and restart counts, save
   `lastWatchdogEvent: watchdog_restart` with
   `watchdog failed: <detail>; restarted <sha> (attempt <n>/2)`, wait the
   backoff, call the same restart handler used by the update path, wait the
   backoff again and probe again. A successful probe resets
   `watchdogRetries` to 0 and keeps the last event readable.
5. After 2 failed restarts, it rolls back through the R395 path: choose
   `previousSha` (then `lastSuccessSha`) when `versions/<sha>` exists, switch
   `current` atomically, mark the dead SHA as `failedSha` with
   `failedAttempts: 3` and `failedShas[sha] = 3`, move `nextCheckAt` by the
   12-hour interval, save `lastResult: rollback`,
   `lastWatchdogEvent: watchdog_rollback` and reason
   `watchdog failed: <detail>; restarted 2 times; rolled back to <sha>; old
   version kept`, then restart the previous build. With no previous good build
   the reason ends with `no previous good build is available`.
6. The next tick after a successful rollback sees the previous build healthy,
   returns `ok` and does not restart it.

## State JSON shape

`mcp-aio update --status --json` prints:

```json
{
  "currentVersion": "<40-hex sha or null>",
  "previousVersion": "<40-hex sha or null>",
  "lastAttempt": {
    "result": "idle | success | failure | rollback",
    "reason": "<text or null>",
    "at": "<iso time or null>"
  },
  "lastWatchdogEvent": {
    "event": "watchdog_ok | watchdog_restart | watchdog_rollback | watchdog_skipped | null",
    "reason": "<text or null>",
    "at": "<iso time or null>"
  },
  "retryCounts": {
    "failedAttempts": 0,
    "watchdogRetries": 0,
    "watchdogRestarts": 0
  },
  "failedShas": [
    { "sha": "<40-hex sha>", "attempts": 3 }
  ],
  "nextCheckAt": "<iso time or null>",
  "watchdogNextCheckAt": "<iso time or null>",
  "switching": false,
  "dir": "<AGENT_ENV_AUTO_UPDATE_DIR>"
}
```

`state.json` stores the same watchdog fields (`lastWatchdogEvent`,
`watchdogReason`, `lastWatchdogAt`, `watchdogNextCheckAt`, `watchdogRetries`,
`watchdogRestarts`, `switching`, `failedShas`) next to the existing updater
fields. The state file is still written to a temporary file and renamed. The
state shape is covered by the R404 assertions in
`console/tests/restart-continuity.test.ts` inside the existing 88-suite set.

## Scripted runs

Command, from `console/`:

```sh
npx tsx scripts/r404-update-watchdog-dry-run.mts
```

The script uses real fake build processes on free loopback ports, real
`TokenStore` tokens, the real `/api/health` and `task_list` probe, the real
state file and symlink, and the real `.locks/auto-update.lock` lock. It makes no
network call (its `fetch` override throws) and does not wait 12 hours. Output:

```json
{
  "constants": {
    "intervalMs": 120000,
    "maxRestarts": 2,
    "backoffMs": 15000,
    "probeTimeoutMs": 10000
  },
  "results": [
    {
      "run": "1 fake build dies after start is restarted",
      "event": "watchdog_restart",
      "result": "restart",
      "currentSha": "11cae62d35168fc98d0dc027c8f2a8fdbf7df65d",
      "link": "versions/11cae62d35168fc98d0dc027c8f2a8fdbf7df65d",
      "restarts": 1,
      "starts": 2,
      "lastWatchdogEvent": "watchdog_restart",
      "watchdogReason": "watchdog failed: serving build did not answer /api/health in time; restarted 11cae62d35168fc98d0dc027c8f2a8fdbf7df65d (attempt 1/2)",
      "watchdogRetries": 0,
      "watchdogRestarts": 1,
      "watchdogNextCheckAt": "2026-12-20T17:28:06.314Z",
      "log": [
        "[auto-update] watchdog failed: serving build did not answer /api/health in time; restarted 11cae62d35168fc98d0dc027c8f2a8fdbf7df65d (attempt 1/2)",
        "[auto-update] watchdog restarted 11cae62d35168fc98d0dc027c8f2a8fdbf7df65d; serving build answers again"
      ]
    },
    {
      "run": "2 build that never comes back rolls back",
      "event": "watchdog_rollback",
      "result": "rollback",
      "currentSha": "11cae62d35168fc98d0dc027c8f2a8fdbf7df65d",
      "previousSha": null,
      "link": "versions/11cae62d35168fc98d0dc027c8f2a8fdbf7df65d",
      "failedSha": "143955cebe98a4545b469bb52426eca081d4685e",
      "failedAttempts": 3,
      "failedShas": {
        "143955cebe98a4545b469bb52426eca081d4685e": 3
      },
      "restarts": [
        "143955cebe98a4545b469bb52426eca081d4685e",
        "143955cebe98a4545b469bb52426eca081d4685e",
        "11cae62d35168fc98d0dc027c8f2a8fdbf7df65d"
      ],
      "startsA": 3,
      "lastResult": "rollback",
      "reason": "watchdog failed: serving build did not answer /api/health in time; restarted 2 times; rolled back to 11cae62d35168fc98d0dc027c8f2a8fdbf7df65d; old version kept",
      "lastWatchdogEvent": "watchdog_rollback",
      "watchdogReason": "watchdog failed: serving build did not answer /api/health in time; restarted 2 times; rolled back to 11cae62d35168fc98d0dc027c8f2a8fdbf7df65d; old version kept",
      "watchdogRetries": 0,
      "watchdogRestarts": 2,
      "nextCheckAt": "2026-12-21T05:26:08.095Z",
      "watchdogNextCheckAt": "2026-12-20T17:28:08.095Z",
      "log": [
        "[auto-update] watchdog failed: serving build did not answer /api/health in time; restarted 143955cebe98a4545b469bb52426eca081d4685e (attempt 1/2)",
        "[auto-update] watchdog failed: serving build did not answer /api/health in time; restarted 143955cebe98a4545b469bb52426eca081d4685e (attempt 2/2)",
        "[auto-update] watchdog failed: serving build did not answer /api/health in time; restarted 2 times; rolled back to 11cae62d35168fc98d0dc027c8f2a8fdbf7df65d; old version kept"
      ]
    },
    {
      "run": "3 held lock makes watchdog exit clean",
      "exitCode": 0,
      "stdout": "",
      "stderr": "[auto-update] watchdog: update lock is held; exiting clean\n",
      "launches": 0,
      "restarts": 0,
      "lockHeld": true,
      "log": []
    }
  ]
}
```

## Local checks

- `npm run lint` passed.
- `npm run build` passed (`server.mjs` 2312.0 KiB, `stdio.mjs` 5295.7 KiB).
- `npx tsx tests/restart-continuity.test.ts` passed, including the R404
  watchdog restart, rollback, `switching` skip, held-lock skip, `--status
  --json`, `--watch` held-lock exit and the update-path `switching` assertions.
- `npx tsx scripts/r382-auto-update-dry-run.mts` passed all six R382/R395 runs.
- `npx tsx scripts/r404-update-watchdog-dry-run.mts` passed all three R404 runs.
- `npm run i18n:gate` passed (`115 UI files + server files, 101 allowlisted
  texts, 4 allowlisted paths`).
- `npm run security:scan` passed (`high=0 medium=113 files=379 packages=393`),
  and `npm run verify:generated` passed (`11/11 artifacts fresh`).
- `npm run check:facts` passed (`0.1.75 with 390 tools in 52 groups, 20 hosts,
  88 test suites, 7 client profiles`).
- `npm run verify:docs` passed (all links, anchors, numbers and unpublished
  versions agree).
- `npm test` passed with exit code 0 and 88 suites on the rebased tree.

## CI

- R404 implementation commit: `024e94a5` (`R404: add update watchdog and
  readable auto-update state`), pushed to `main`.
- Final `main` commit with the R404 commit and the upstream test fix
  `396424b4` (`Exercise handover snapshots in partial overview recovery
  fixtures`): `396424b45126158c387b075b544e80fc009a67e5`.
- Manual `ci.yml` dispatch run: https://github.com/LukaszZAtos/mcp-aio/actions/runs/50660213413
  — completed **success**, 23/23 jobs passed.
- Push `ci.yml` run on the final commit: https://github.com/LukaszZAtos/mcp-aio/actions/runs/50659100622
  — completed **success**.
- Check-runs on `396424b4`: **76 total, 73 success, 3 failure**. The failures
  are site-side checks, not R404 code: `Page against the repository` and
  `Deploy production site` (deploy credential), and `Scores against the budget`
  (Lighthouse, site URL answered HTTP 429 / `ERRORED_DOCUMENT_REQUEST`).
- The first push run on `024e94a5` failed `Operator console` because upstream
  `env_overview` started reading handovers while the recovery test stub had no
  `overview` reader. Upstream fixed the same test in `396424b4`; the test passes
  on the final tree.
