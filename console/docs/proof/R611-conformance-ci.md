# R611: Testability - informational conformance CI job and regression guards

**Functional commits:** `708b54c5` (informational `conformance` CI job, i18n guard, CHANGELOG proof-path guard, watchlist and docs), `15d1d3d8` (newest functional commit: keep the client `progressToken` in redacted progress notifications)
**Proof commit:** the commit that adds this proof (newer than `15d1d3d8`, so proof freshness passes)
**Version:** `0.1.76` unchanged; no publish, no deploy, no threshold or limit changed
**CI status:** the main `CI` workflow is green on `15d1d3d8` (run 53217624021, 35/35 jobs). The failures left are the live site answering HTTP 429 to the external Site version and Lighthouse checks, plus the skipped deploy (no `FREEBUFF_SITES_TOKEN`).
- Deploy: success not achieved - `Deploy production site` was skipped in run 53217623985 and in the proof-commit run 53219428908 (no `FREEBUFF_SITES_TOKEN`); no deploy success is claimed.

## 1. Conformance CI job

- `.github/workflows/ci.yml` has a new job `conformance` (display name `Official conformance audit (informational)`). It runs on every push to `main` (and pull request) that matches the existing path filter.
- The CLI is pinned: `CONFORMANCE_VERSION: '0.2.0'`, installed with `npm install --prefix .conformance-cli --no-save --no-audit --no-fund "@modelcontextprotocol/conformance@${CONFORMANCE_VERSION}"` on a cache miss. `actions/cache@v6` stores `.conformance-cli` with key `${{ runner.os }}-conformance-${{ env.CONFORMANCE_VERSION }}`. On a cache hit `MCP_CONFORMANCE_BIN` points to the cached binary; the audit helper (`console/scripts/mcp-conformance-audit.mts`) runs it directly, and falls back to the pinned `npx --yes @modelcontextprotocol/conformance@0.2.0` when the cached file is absent.
- The job runs `console/scripts/mcp-conformance-audit.mts --output-dir "$RUNNER_TEMP/mcp-conformance-audit" --expected-failures scripts/mcp-conformance-expected-failures.yaml --summary-out "$RUNNER_TEMP/mcp-conformance-summary.json"`. The baseline file has one entry (`tasks-required-task-error:sep-2663-server-returns-missing-capability-when-required`).
- It prints the summary JSON, the baseline line and the four exit codes in the job log, and uploads `mcp-conformance-summary.json` and `mcp-conformance.log` as the `mcp-conformance` artifact.
- The job has `continue-on-error: true` for one week from 2027-01-01 until 2027-01-08, so it stays informational and cannot block merge. D15 (informational vs blocking) remains the owner's decision. The watchlist checker accepts this informational job and rejects a blocking one while D15 is open; `console/docs/mcp-conformance-watchlist.json` records `workflowJobAdded: true`, `informationalJob: true`, `blockingJob: false`, `informationalUntil: 2027-01-08`, `liveSuiteManual: false`.

## 2. First run and the `progressToken` regression it found

- First CI run on `708b54c5`: `CI` run [53209583480](https://github.com/LukaszZAtos/mcp-aio/actions/runs/53209583480) was green overall (35/35 jobs), but the conformance job (job 164775115859) failed inside the allowed `continue-on-error` step: `2026-07-28` 191 passed / 2 failures, `2025-11-25` 81 passed / 1 failure, baseline `entries=1 matched=1 unexpected=1 stale=0` with `NEW tools-call-with-progress:tools-call-with-progress`, server exit=1 on both revisions, auth metadata 2/2 exit=0.
- This was not a network flake and no assertion was weakened. Root cause: the shared redactor masks any `*Token` key with a long value, so the console's MCP response stream turned `params.progressToken` in `notifications/progress` into `[REDACTED]` (a numeric token also became invalid JSON). The official client could not match the notification to its call and reported `No progress notifications received` (`progressCount: 0`). The failure was deterministic locally and in CI.
- Fix in `15d1d3d8`: new `redactProgressNotificationLine(originalLine, redact)` in `console/agent-env-mcp-server/src/lib/redact.ts`. For a `data:` JSON-RPC `notifications/progress` line it masks the token with a harmless placeholder before the redactor runs and puts the original string or number back afterwards, so every other field (including the message text) stays redacted. Every other line goes through the redactor unchanged, so a tool result or another notification that merely contains the field is never unredacted. The MCP SSE forwarding path in `console/src/server/routes/r569-routes-3407.ts` calls it.
- Test coverage in `console/tests/r611-testability.test.ts`: the redactor alone still masks `progressToken`; the helper keeps a string token and a numeric token, preserves `\n` and `\r\n` line endings, still redacts a GitHub token in the message text, does not exempt a tool result line or a `notifications/message` line, passes malformed lines through, and the route source calls the helper.

## 3. CI on the newest functional commit `15d1d3d8`

| Workflow | Run | Result |
| --- | --- | --- |
| CI | [53217624021](https://github.com/LukaszZAtos/mcp-aio/actions/runs/53217624021) | success, 35/35 jobs (Operator console suites 1/4-4/4, Operator console typecheck and gates, Node 20/22/24, Root site, Root site browser E2E, Official client interoperability, Console chunk budget, Official conformance audit) |
| Distribution | [53217624172](https://github.com/LukaszZAtos/mcp-aio/actions/runs/53217624172) | success (3/3) |
| Server startup and memory gate | [53217624059](https://github.com/LukaszZAtos/mcp-aio/actions/runs/53217624059) | success |
| Site version | [53217623985](https://github.com/LukaszZAtos/mcp-aio/actions/runs/53217623985) | failure: `Page against the repository` (live site `https://mcp-aio.freebuff.site/?site-build-check=1` answered HTTP 429); `Proof freshness and live build` (this proof was older than `15d1d3d8`, refreshed by the proof commit; the live build check hits the same HTTP 429); `Deploy production site` skipped (no `FREEBUFF_SITES_TOKEN`) |
| Lighthouse | [53217624061](https://github.com/LukaszZAtos/mcp-aio/actions/runs/53217624061) | failure: `Scores against the budget` (live site HTTP 429 persists after retries); `Scores against the mobile budget` skipped |

### Conformance job on `15d1d3d8`

- Job: [Official conformance audit (informational) 164800585961](https://github.com/LukaszZAtos/mcp-aio/actions/runs/53217624021/job/164800585961) - **success**, step outcome `success`.
- Artifact: `mcp-conformance` (ID 18433071772, summary and log), https://github.com/LukaszZAtos/mcp-aio/actions/runs/53217624021/artifacts/18433071772
- Saved summary: `ok: true`, `suite: "0.2.0"`.

| Check set | Passed | Failures | Skipped | Warnings | Info | Total | Exit code |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | --- |
| Server `2026-07-28` | 192 | 1 (expected baseline) | 2 | 1 | 1 | 197 | 0 |
| Server `2025-11-25` | 82 | 0 | 0 | 1 | 7 | 90 | 0 |
| Auth metadata `2026-07-28` | 2 | 0 | - | - | - | 2 | 0 |
| Auth metadata `2025-11-25` | 2 | 0 | - | - | - | 2 | 0 |

- Baseline: `entries=1 matched=1 unexpected=0 stale=0`; matched `tasks-required-task-error:sep-2663-server-returns-missing-capability-when-required`; `[audit] baseline OK: all failures are expected and no stale entries`.
- Headline counts: **192 passed / 1 expected failure** on `2026-07-28`, **82 passed / 0 failures** on `2025-11-25`, **auth 2/2** on both revisions. The skipped, warning and info checks are the diagnostic checks the suite reports separately and do not count as failures (the same split as the A-F score: skipped/warnings/info excluded from pass/fail).
- The job still has `continue-on-error: true`; D15 is not decided in this round.

## 4. i18n guard

- `console/scripts/i18n-build.mts --check` now fails (exit 1, clear message) on duplicate raw JSON keys in `i18n-base.json`, `i18n-catalog.json`, `i18n-en.json` and every translation part file, and on missing or empty base, catalog and translation entries.
- `console/tests/r611-testability.test.ts` runs the real tree (exit 0, `i18n build: 9253 keys ... 0 gaps`) and seven temporary fixtures: duplicate translation key, duplicate base key, duplicate catalog key, duplicate English key, missing English key, missing German key, and an empty base text. Each negative fixture exits non-zero and names the duplicate or missing key.
- Local `./node_modules/.bin/tsx scripts/i18n-build.mts --check`: exit 0, `9253 keys ... de 9253/9253, es 9253/9253, uk 9253/9253, fr 9253/9253, 0 gaps`.

## 5. CHANGELOG proof-path guard

- The same test extracts every `docs/proof/...` file path named in `console/CHANGELOG.md` (382 paths) and fails when one is missing on disk. A temporary-tree negative case proves the guard reports a missing proof before a push, and the real `console/CHANGELOG.md` has no missing path.
- `console/CHANGELOG.md` was corrected to say 382 paths (the count includes the R611 proof path).

## 6. Local gates on `15d1d3d8`

- `console`: `./node_modules/.bin/tsc --noEmit` exit 0; `tests/r611-testability.test.ts` PASS (i18n 7 fixtures, 382 CHANGELOG proof paths, conformance job/watchlist, progressToken redaction); `tests/r473-secret-redaction.test.ts` PASS; `tests/transport-conformance.test.ts` PASS; `tests/r608-owner-limits-http.test.ts` PASS; `tests/test-plan.test.ts` pass; `tsx scripts/i18n-build.mts --check` exit 0; `npm run security:scan` exit 0 (`high=0 medium=130`, report unchanged).
- Local conformance audit with the same helper, fixture adapter and baseline (`--output-dir /tmp/conf-fix --expected-failures scripts/mcp-conformance-expected-failures.yaml --summary-out /tmp/conf-fix-summary.json`): exit 0; summary `ok=true`; `2026-07-28` 192 passed / 1 expected failure (2 skipped, 1 warning, 1 info, 197 checks); `2025-11-25` 82 passed / 0 failures (1 warning, 7 info, 90 checks); auth 2/2 both revisions; baseline `entries=1 matched=1 unexpected=0 stale=0`; server and auth exit codes all 0.
- `agent-env-mcp-server`: `npm run verify:docs` exit 0 (every link resolves, every anchor exists, every number matches).
- The full `npm test` chain was not run locally in this round; the CI `Operator console suites (1/4)-(4/4)` and `Operator console (typecheck and gates)` jobs passed on `15d1d3d8` in run 53217624021.

## 7. Not in this round

- No version bump, no `npm publish` of 0.1.76, no deploy.
- No change to R608 owner limits or R610 alert thresholds.
- D15 (informational vs blocking) is not decided here; the job stays `continue-on-error: true` until 2027-01-08.
- No NEXT-ROUND file and no round counter exist in the repository, so none was updated; README, CHANGELOG, conformance docs and the spec readiness doc were updated.
