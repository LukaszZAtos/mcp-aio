# R547 audit — green PRs, Osiris loop feedback and arm64 container healthcheck

Date: 2026-12-27. Base: `main` after R546 (`b9d5cdb6`) and the earlier merges
of #26 (`0f8aecd0`) and #29 (`ba71d862`). Version stays `0.1.75`; no `npm
publish`, tag, force push or threshold change.

## 1. Pull requests

| PR | Head | Result |
| --- | --- | --- |
| #30 `perf(ci): run the console suites and the width proof in parallel parts` | `7a9b2bf3` | Merged as `fee6d475`; CI checks on `main`: 40/40 success |
| #34 `perf(ci): a superseded main push yields its run` | `e23ae97e` | Merged as `76309b4b`; CI checks on `main`: 42/42 success |
| #20 `feat(eval): podpisane pokwitowanie runa golden (EVAL-RECEIPT-1)` | `597d0efb` | Left untouched (open, base `nightly`) |
| #22 `feat(oauth): klient OAuth dla zdalnych serwerów MCP (MCP-OAUTH-CLIENT-1)` | `325d6984` | Left untouched (open, base `feat/vibe/eval-receipts`) |

#34 was `dirty` against `main` after #30 because both changed the CI
concurrency block, `console/package.json` and `src/build-id.ts`. Resolution in
the merge commit `76309b4b`:

- `.github/workflows/ci.yml`: kept the #34 per-target concurrency rule (push
  `main` group cancels a superseded main run; PR/manual keep one group per ref).
- `console/package.json`: kept main's `test` script
  (`node scripts/test-plan.mjs --shard all`), since #30 replaced the inline
  chain before #34 landed.
- `console/tests/ci-concurrency-groups.test.ts` added to
  `console/scripts/test-plan.mjs` (PLAN and shard 3) so the new guard actually
  runs under `npm test` and CI; `tests/test-plan.test.ts` comment updated to
  the resulting plan count.
- `src/build-id.ts`: kept the value computed from the merged tree (`a5e1b52a…`
  at the time of the merge; refreshed to `f81600e43a7a9b7c` later in R547 after
  the site copy change).

Both PRs show `merged: true` on GitHub; #20 and #22 remain open with changes
unchanged.

## 2. Osiris loop feedback envelope (`osiris.mcp-aio.loop-feedback/v1`)

Contract read from the osiris-lite integration document `mcp-aio-feedback.md`
(`docs/integration`, external repository) and the osiris-lite validator
`mcpAioLoopFeedback.ts`.

Changes:

- `console/agent-env-mcp-server/src/lib/osiris-loop.ts` (new): schema
  constants, envelope/loop validation, accepted ack builder, rejected ack
  builder, stored-loop sanitizer and the read-only loop read model.
- `console/agent-env-mcp-server/src/store/observability-feedback.ts`: report
  gains optional `loop` (old reports load with no loop); `submit` accepts and
  persists the loop record with owner scoping and the existing 500-report cap.
- `console/server.ts`: `POST /api/observability/feedback` checks
  `isOsirisLoopEnvelope` before the old validator. Old reports (no `schema`,
  no `loop`) stay on the unchanged path and still answer 201 with the same
  fields. Loop envelopes answer 200 ack only.
- `GET /api/observability/feedback` and `GET /api/observability/tools` add
  `loops` (owner-scoped loop read model, format
  `mcp-aio-osiris-loop-read-model-v1`, `readOnly: true`).
- `console/src/views/CallHealthView.tsx`: the Call health view parses `loops`
  and renders the summary plus up to 10 recent loops in `[data-osiris-loops]`;
  new console keys in all six languages
  (`scripts/i18n-base.json`, `scripts/i18n-{de,es,fr,uk}/part-r547-osiris-loops.json`,
  regenerated locales).
- `console/docs/osiris-loop-feedback.md` (new), updates in
  `console/docs/tool-observability.md`, `console/docs/README.md`,
  `console/CHANGELOG.md`, and the root site copy in all six languages
  (`src/i18n/copy/lazy-{en,pl,de,es,fr,uk}.ts`; PL escaped `\uXXXX`, apostrophes
  `’`).

Behaviour:

| Case | HTTP | Body |
| --- | --- | --- |
| Old report (camelCase, no `schema`/`loop`) | 201 | unchanged `{ ok, format, accepted, report, feedback }` |
| Valid `loop-feedback/v1` envelope | 200 | `loop-ack/v1` with `status: "accepted"`, `loop_id`, `received_at`, `decision`, `next_actions`, `limits`, `errors` |
| `decision` | — | `continue` for clean `OK`; `retry` for `DEGRADED`/failed paths/loop errors; `stop` for `ERROR` or fatal error |
| Wrong or missing `schema` | 400 | `{ ok: false, code: "OSIRIS_LOOP_SCHEMA_UNSUPPORTED", error: "..." }` |
| Valid schema, invalid content, usable `loop_id` | 200 | valid `loop-ack/v1` with `status: "rejected"`, `decision: "stop"`, `errors: [{ code: "OSIRIS_LOOP_INVALID", message }]`; nothing stored |
| Valid schema, no usable `loop_id` | 400 | `OSIRIS_LOOP_INVALID` (no valid ack can be built) |
| Body over 262,144 bytes | 413 | `FEEDBACK_TOO_LARGE` |

`limits` defaults to `{ max_cost_usd: null, max_duration_ms: 600000 }` with
optional env overrides `AGENT_ENV_OSIRIS_LOOP_MAX_COST_USD` and
`AGENT_ENV_OSIRIS_LOOP_MAX_DURATION_MS`.

Tests:

- `npx tsx tests/osiris-loop-feedback.test.ts`: pass —
  `ALL OSIRIS LOOP FEEDBACK TESTS PASSED` (valid envelope/ack, continue/stop
  decisions, bad-schema cases, old report unchanged, rejected ack, bad call,
  stored-loop sanitize, read-model totals incl. measured/not-measured cost).
- `npx tsx tests/console-views.test.ts`: pass — `console views tests passed`
  (real server: accepted loop ack, `OSIRIS_LOOP_SCHEMA_UNSUPPORTED` 400,
  rejected ack, old report 201 after loop code, `loops` read model in
  `/api/observability/feedback` and `/api/observability/tools`, token B sees
  zero loops).
- `npx tsx tests/test-plan.test.ts`: 8/8 pass; plan now lists 91 commands and
  `osiris-loop-feedback.test.ts` is in shard 1.
- Full `npm test`: exit 0, `console shard passed: 91 command(s) in 490s`.

## 3. `Console container image` arm64/QEMU flake

R546 proof recorded the failure: the arm64 QEMU smoke hit the 3 s health-check
timeout because the console starts more slowly under QEMU.

Changes:

- `console/Dockerfile`: `HEALTHCHECK --interval=10s --timeout=15s
  --start-period=45s --retries=6` (was `--timeout=3s --start-period=20s
  --retries=3`).
- `console/bin/healthcheck.mjs`: each probe request allows 4 s by default (was
  1 s) and `HEALTHCHECK_TIMEOUT_MS` can raise it up to 7 s, so two requests
  stay under the 15 s Docker timeout.
- `console/docker-compose.yml`: same 15 s / 6 retries / 45 s start period.
- `console/docs/doctor.md`: healthcheck paragraph updated.

This is the "extend the healthcheck" option; the job steps, image size budget
(85,000,000 B), smoke commands and check names stay unchanged. The arm64
smoke itself still runs under QEMU on CI; local verification covers the config
diff only (no Docker/arm64 runner in this sandbox).

## 4. Local gates

| Gate | Result |
| --- | --- |
| Console `tsc --noEmit` (`npm run lint`) | exit 0 |
| `npm run i18n:gate` | OK (126 UI files + server files, 109 allowlisted texts, 4 allowlisted paths) |
| `npm run security:scan` | exit 0, `high=0 medium=124 files=510 sourceLines=270095 packages=391`, report refreshed |
| `npm run verify:generated` | PASS 22/22 artifacts fresh |
| Root `npm run typecheck` | exit 0 |
| Root `npm run check:facts` | match: 0.1.75, 399 tools in 53 groups, 20 hosts, 88 test suites, 7 client profiles |
| `agent-env-mcp-server/scripts/verify-docs.mjs` | exit 0 |
| `node scripts/build-id.mjs --write/--check` | written `f81600e43a7a9b7c` for the code commit, refreshed to `ec5efcc4769e4bea` with the hero captures, check matches |
| `node scripts/chunk-report.mjs --check-budget` | 53/53 pass; `call-health` 138,640 B ≤ 139,799 B |
| `git diff --check` | clean |
| Full console `npm test` | exit 0, 91 commands in 490 s |
| Hero captures / `check-screenshots` | 6 localized hero shots captured from `9cab0e0df06c`; `check-screenshots` PASS (languages, SHA-256, console UI history) |
| Root `npm run build` | exit 0, `check-budget: within budget` |

## 5. Hero captures

After the code commit `9cab0e0df06c`, `scripts/capture-hero.mjs` rebuilt the
six localized overview captures from the real console
(`public/images/hero/console-overview-{en,pl,de,es,fr,uk}.png`,
`src/hero.generated.json`), and `check-screenshots` passed. The captures were
made in the sandbox with a downloaded Chromium headless shell and local
fontconfig; those tools are not part of the repository. The hero commit also
carries the refreshed `src/build-id.ts` (`ec5efcc4769e4bea`).

## 6. CI after push

- Run `52154296880` on `4a6f6589`: `Documentation claims` and the Node jobs
  failed because this proof cited the osiris-lite validator as a local path
  (file name `mcpAioLoopFeedback.ts` under `src`). The reference was corrected
  to a plain file name in `955903ee`; `verify-docs` passes locally on the
  corrected proof. The CI note below repeated the path once; that line is fixed
  in the next docs commit.
- Run `52155183712` on `955903ee`: 38 of 39 checks passed, including
  `Console container image` (the arm64 QEMU smoke reported healthy),
  `Console chunk budget`, `Operator console suites (1/4..4/4)`,
  `Operator console (typecheck and gates)`, `Node 20/22/24`,
  `Documentation claims`, `Root site` and `Root site browser E2E`.
  `Identity and sweep preflight` was cancelled after its checkout step hung in
  "Fetching the repository" for the five-minute job timeout; this is a GitHub
  runner/network stall, not a code failure (no step had run yet).
- The final R547 docs commit on `main` starts a fresh CI run; its result is in
  the R547 report.

## 7. Blockers and follow-ups

- No blockers for R547.
- The arm64 QEMU smoke is verified only by the CI job after push; local
  sandbox has no Docker/arm64 emulator.
- Proposal for R548: add a CI healthcheck retry/restart guard only if a
  superseded run still shows the arm64 flake, and add an optional periodic
  osiris loop feedback consumer example (decision handling) in docs without a
  new route or tool.
