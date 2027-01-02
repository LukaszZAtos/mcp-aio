# R612: Rate-limit retry for the live-site CI checks

**Functional commits:** `fb56fb88` (shared 429 retry, live checks wired, tests and docs), `d771d064` (newest functional commit: bounded retry for the font download in the root site build)
**Proof commit:** the commit that updates this proof (newer than `d771d064`, so proof freshness passes)
**Version:** `0.1.76` unchanged; no publish, no deploy, no threshold or limit changed (R608 limits and R610 thresholds untouched; D15 unchanged)
**CI status:** `CI` run 53306768446 on `d771d064` is green (35/35 jobs); `Site version` run 53306768493 is **success** (both live jobs passed, deploy skipped); `Lighthouse` run 53306768434 is **success** (desktop and mobile budgets both passed).
- Deploy: success not achieved - `Deploy production site` stays skipped because `FREEBUFF_SITES_TOKEN` is not set; no deploy success is claimed.

## 1. What checks the live site

| Script | Workflow | What it does |
| --- | --- | --- |
| `scripts/check-site-build.mjs` | `site-version.yml` (`Proof freshness and live build`, `Page against the repository`, deploy wait) | Fetches the live page, stylesheets, latin-ext fonts, six language pages, preload fonts/assets and modulepreloads; checks build id, cache headers, content types, localized meta and assets |
| `scripts/live-content-check.mjs` | `live-content-check.yml` (daily schedule and dispatch) | Fetches six language pages and their JS bundles; checks build id, private host absence, SEP watchlist entries and conformance dates |
| `.github/scripts/lighthouse-ready.mjs` | `lighthouse.yml` (both jobs) | Probes the first configured URL until it answers 200 before Lighthouse collection |
| `treosh/lighthouse-ci-action@v12` + `lighthouserc*.json` | `lighthouse.yml` | Runs the Lighthouse budgets on the seven configured URLs, three runs each |

`scripts/check-facts.mjs` reads the repository itself in the workflow (`MCP_AIO_DIR: .`) and does not touch the live site.

## 2. Changes

- New `scripts/lib/http-retry.mjs` with `fetchWithRetry`, `parseRetryAfter`, `retryDelay`, `createLimiter` and `HttpRetryError`:
  - retries only HTTP 429 (other statuses, including 404, are returned unchanged and never retried);
  - growing delay: base `2 s`, doubled per attempt, capped at `30 s`;
  - `Retry-After` honored as delta-seconds or HTTP date and can only make the wait longer; a value above `120 s` fails at once with a readable message;
  - bounded attempts (`6`) and total retry budget (`240 s`); the next wait beyond the remaining budget fails at once;
  - a shared limiter caps parallel requests at `2` so the checks do not cause the limit they handle;
  - a lasting 429 throws `HttpRetryError` with the URL, status and attempt count, so the job still fails with a clear line.
- `scripts/check-site-build.mjs`: every live request (page, stylesheets, fonts, language pages, preload fonts/assets, modulepreloads) goes through `fetchWithRetry` with the shared limiter. Checks, status rules and messages are unchanged. A lasting 429 prints `site build check: FAIL: ... answered HTTP 429 after 6 attempt(s)` and exits 1.
- `scripts/live-content-check.mjs`: both page and asset fetches use `fetchWithRetry` and the limiter; `SITE_URL` from the workflow is now honored (it was set by the workflow but ignored before). Checks are unchanged; a lasting 429 exits 1 with the retry error.
- `.github/scripts/lighthouse-ready.mjs`: readiness uses the shared helper (5 attempts, 30/60/120/120 s minimum waits, `Retry-After` respected, six-minute budget, one request at a time). Non-200/non-429 responses still fail immediately.
- `scripts/fetch-fonts.mjs` (root site build): uses the same helper to retry a connection error and 429/500/502/503/504 with backoff (4 attempts, 2 s base, 60 s budget); the SHA-256 check still fails the build on a wrong or truncated file. The CI run on `fb56fb88` failed `Root site browser E2E` at `Build the root site` with `fetch failed ... connect ETIMEDOUT 142.250.73.67:443` in `fetch-fonts.mjs`, a runner network timeout to fonts.gstatic.com.
- Workflows: comments and a 15-minute step timeout on the live check steps in `site-version.yml` and `live-content-check.yml`; the Lighthouse readiness step timeout rises from 7 to 8 minutes to fit the six-minute retry budget. No `continue-on-error`, no skip, no stale cache was added. No threshold, budget, limit or D15 decision changed.
- Tests: new `console/tests/r612-http-retry.test.ts`, added to `console/scripts/test-plan.mjs` (plan and shard 4, 245 commands). The existing `.github/scripts/lighthouse-ready.test.mjs` still runs in the Lighthouse workflow.

## 3. Local tests

- `npx tsx tests/r612-http-retry.test.ts`: PASS - 429 with `Retry-After` seconds (7 s) and HTTP date (12 s) honored; 429 without header backs off 2/4/5 s with the cap; 200 after two 429s succeeds on the third request; exhaustion throws `HttpRetryError` after exactly 6 attempts and 5 waits; 404/403/500/503 are asked once and never retried; over-budget `Retry-After` (9999 s) and exhausted total budget fail fast without sleeping; limiter peak is 2 of 8 tasks; end-to-end `check-site-build.mjs` against a local server passes after two 429s and fails with `site build check: FAIL: ... HTTP 429` on a lasting 429.
- `node --test .github/scripts/lighthouse-ready.test.mjs`: 5/5 pass (no retry on 200, `Retry-After` seconds and malformed header backoff, never retry early on a later date or exhausted budget, persistent 429 fails after five attempts, 301/403/503 fail immediately).
- `npx tsx tests/r571-site-check.test.ts`: PASS.
- `npx tsx tests/r574-site-version-mock-live.test.ts`: PASS.
- `npx tsx tests/test-plan.test.ts`: 8/8 pass.
- `node console/scripts/workflow-lint.mjs`: PASS.
- `npx tsx tests/ci-concurrency-groups.test.ts`: 7/7 pass.
- `tsc --noEmit`: exit 0.

## 4. CI results

- First push `fb56fb88` (functional commit): `CI` run 53303856091 was 34/35 green; `Root site browser E2E` failed at `Build the root site` because `scripts/fetch-fonts.mjs` could not connect to fonts.gstatic.com (`ETIMEDOUT 142.250.73.67:443`). `Site version` run 53303855923: `Page against the repository` **success** (live build check printed `STALE` and exited 0; no 429); `Proof freshness and live build` failed only on the proof's missing CI result line (fixed by the follow-up proof commit); `Deploy production site` skipped (no `FREEBUFF_SITES_TOKEN`). `Lighthouse` run 53303856016: desktop job **success** (readiness passed, all assertions passed); mobile job passed readiness and collection (all 21 LHRs show HTTP 200/204, no 429) and failed the mobile performance score on `/`: median 0.88 against 0.95 (runs 0.83, 0.88, 0.95; one run on a slow runner with benchmarkIndex 1881 and 824 ms bootup, one run with simulated FCP 3.0 s against observed 281 ms). That is the R604/R605 mobile budget noise, not a 429.
- Second push `d771d064` (font-download retry): `CI` run 53306768446 **success** (35/35 jobs, including `Root site browser E2E`), `Site version` run 53306768493 **success** (`Proof freshness and live build` and `Page against the repository` both pass; live build check printed `STALE` and exited 0; `Deploy production site` skipped), `Lighthouse` run 53306768434 **success** (desktop `Scores against the budget` and mobile `Scores against the mobile budget` both pass after the readiness retry), `Site images` 53306768466 success, `Distribution` 53306768435 success, `Server startup and memory gate` 53306768490 success.

## 5. Open items

- `FREEBUFF_SITES_TOKEN` is still not set, so `Deploy production site` stays skipped and the live build id remains stale; the deploy step is unchanged and no deploy success is claimed.
- A lasting 429 still fails the job after the bounded retries; the site-side rate limit is not changed in this round.
