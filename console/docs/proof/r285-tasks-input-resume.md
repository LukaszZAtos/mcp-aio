# R285 — task input resume (answer delivery and partial fulfillment) proof

Date: 2026-12-19
Base commit: `ac957a34` (`main` after `git pull --rebase origin main`; R283).
Version stays 0.1.72; 391 tools in 52 groups, 88 suites, 7 client profiles,
20 hosts, 6 languages; standalone package `agent-env-mcp-server` stays 0.2.0
= 88 tools / 22 groups. Pinned suite:
`@modelcontextprotocol/conformance@0.2.0` (gitHead
`42652fa94e5797dab97380c765564ecb2d4ccbbe`).

## What changed

- `console/agent-env-mcp-server/src/store/task-jobs.ts`
  - `TaskJobStore.answer` now accepts only response keys that are currently
    pending in `record.inputRequests` (SEP-2663). Unknown keys and duplicate
    answers for already answered requests are ignored with no state change.
  - Accepted answers merge into `record.inputResponses`; answered keys leave
    `inputRequests`; the task stays `input_required` and the runner is not
    dispatched while any key remains pending.
  - When no `inputRequests` remain, the stored owner answer resumes the task
    once (`working`, `inputRequests: null`) as before.
  - Legacy paused records with an empty `inputRequests` map keep the old
    path: all supplied keys are accepted and the runner resumes.
  - Cancel while waiting for input uses the existing contract: `tasks/cancel`
    sets `cancelled` and releases the continuation; a later `tasks/update`
    answer returns the cancelled view and does not resume the handler.
- `console/agent-env-mcp-server/src/lib/tasks-extension.ts`
  - The `tasks/update` handler now reads
    `context.mcpReq.inputResponses` first, with `params.inputResponses` as a
    fallback. The SDK lifts the reserved `inputResponses` field off the params
    object onto `context.mcpReq` before dispatch, so the old
    `params.inputResponses` read always passed an empty map to the store. This
    was the remaining wire-delivery part of the bug.
- `console/agent-env-mcp-server/src/runtime.ts`
  - The task runner created for `TASK_TOOLS` now accepts `answers` and calls
    the handler with a copied context whose `mcpReq.inputResponses` holds the
    answers (`taskResumeCallArgs`). Normal synchronous calls keep the original
    arguments and handler signatures.
  - `setFallbackRunner` now receives `answers` and calls the registered
    handler with a minimal resumed context
    `{ mcpReq: { inputResponses: answers } }`; it no longer calls the handler
    with args only.
- `console/tests/task-queue.test.ts`
  - Added tests for: runtime fallback handler seeing `inputResponses`; a
    paused task resuming with answers visible to the live handler; partial
    answers keeping the task waiting with only the unanswered key; duplicate
    answer ignored without resuming; unknown request id ignored with no state
    change; cancel while waiting for input cancelling and blocking later
    resumption.
  - Two older tests used a mismatched response key (`prompt` vs `yes`,
    `choose` vs `continue`). Their inputs now use matching request ids; their
    assertions are unchanged.

Both copies check: the repository has one runtime (`console/agent-env-mcp-server/src/runtime.ts`)
and one task store (`console/agent-env-mcp-server/src/store/task-jobs.ts`);
there is no second mirror under `console/agent-env-mcp-server/` to edit.

No fixture tools were added to the 391-tool catalogue. `TASK_TOOLS` membership
and every tool name are unchanged; no "task required" mode was added; the T66
baseline (`mcp-conformance-expected-failures.yaml`) was not edited. The
fixture adapter, `console/docs/mcp-conformance-extensions.md` and
`console/docs/spec-2027-03-30.md` were not edited. `console/p3/` stays
untracked.

## Tests first (focused suite)

Command (from `console/`):

```sh
npx tsx --test tests/task-queue.test.ts
```

Before the fix (`/tmp/r285-task-queue-before.log`): exit 1, 4 failures:
`R285 task input resume delivers answers to the handler through the runtime
fallback`, `R285 partial inputResponses keep the task waiting...`, `R285
duplicate answer...`, and `R285 unknown request id...`. The live-handler
answer and cancel contract tests already passed, as expected from the old
store behavior.

After the fix (`/tmp/r285-task-queue-final.log`): exit 0, **19 tests, 19 pass,
0 fail**. Suite count stays 88.

## Pinned conformance scenarios with the local adapter

Temporary `/tmp/r285-run.mjs` (not committed) started the console from
`console/` on `127.0.0.1:4351` with a temporary `AGENT_ENV_HOME`, random
`AGENT_ENV_UI_TOKEN`, `AGENT_ENV_CONFORMANCE_FIXTURES=1`, a random
`AGENT_ENV_MRTR_STATE_KEY` and
`NODE_OPTIONS=--import=file://<console>/scripts/mcp-conformance-fixtures.mjs`,
with a loopback proxy on `127.0.0.1:4352` that adds only the Bearer token.
Commands:

```sh
npx --yes @modelcontextprotocol/conformance@0.2.0 server \
  --url http://127.0.0.1:4352/mcp --scenario tasks-lifecycle --timeout 30000 \
  --output-dir /tmp/mcp-conformance-r285/tasks-lifecycle
npx --yes @modelcontextprotocol/conformance@0.2.0 server \
  --url http://127.0.0.1:4352/mcp --scenario tasks-mrtr-input --timeout 30000 \
  --output-dir /tmp/mcp-conformance-r285/tasks-mrtr-input
```

Results (`/tmp/r285-run.log`; artifacts under
`/tmp/mcp-conformance-r285/*/server-*/checks.json`):

- `tasks-lifecycle`: **9/9 pass**, exit 0. All nine checks SUCCESS.
- `tasks-mrtr-input`: **4/4 pass**, exit 0:
  - `sep-2663-tasks-get-status-input-required`: SUCCESS
  - `tasks-mrtr-tasks-update-resumes`: SUCCESS
  - `tasks-mrtr-partial-fulfillment`: SUCCESS
  - `wire-schema-valid`: SUCCESS

Before R285, R278 / T71 recorded `tasks-mrtr-input` as 2/4 (both resume checks
failed); `tasks-lifecycle` was already 9/9. An intermediate R285 run also
showed that fixing only `TaskJobStore.answer` was not enough: the SDK lift
made `tasks/update` pass an empty `inputResponses` map. Fixing
`tasks-extension.ts` to read `context.mcpReq.inputResponses` made both resume
checks pass.

## Gates

| Gate | Result |
| --- | --- |
| `npx tsx --test tests/task-queue.test.ts` | before fix exit 1 (4 failures); after fix exit 0, 19/19 pass |
| Pinned 0.2.0 `tasks-lifecycle` | exit 0, 9/9 pass |
| Pinned 0.2.0 `tasks-mrtr-input` (includes `tasks-mrtr-tasks-update-resumes` and `tasks-mrtr-partial-fulfillment`) | exit 0, 4/4 pass |
| `cd console && npm test` | exit 0; full suite log `/tmp/r285-npm-test.log` |
| `cd console && npm run lint` | exit 0 (`tsc --noEmit`) |
| `cd agent-env-mcp-server && npm run verify:docs` from repo root | exit 0 |
| `MCP_AIO_DIR=. node scripts/check-facts.mjs` | exit 0 (`facts match: 0.1.72`, 391 tools in 52 groups, 88 test suites, 7 client profiles) |
| `cd console && npm run security:scan` | exit 0; `high=0 medium=84 files=320 packages=394`; generated report refreshed after the source edit |

First CI attempt on `8eefd182` failed only the "Dependency and surface scan"
job because the committed `dependency-scan.md` line count was stale. The
report was regenerated (`Source lines scanned 173617 -> 173670`, same `files=320`)
and recorded in the follow-up commit; all other check-runs from that attempt
passed or were still running when checked.
