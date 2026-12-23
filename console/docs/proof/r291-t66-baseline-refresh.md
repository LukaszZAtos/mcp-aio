# R291 / T66: refresh the expected-failures baseline after R285

**Date:** 2026-12-19
**Base commit:** `ace4cd34` (`main` before R291; includes R285 `8eefd182` + `ace4cd34`)
**Console version:** 0.1.72 (no version bump)
**Pinned suite:** `@modelcontextprotocol/conformance@0.2.0`, package gitHead `42652fa94e5797dab97380c765564ecb2d4ccbbe`
**Target:** real `/mcp` from the local console `server.ts` with the local R264 fixture adapter (`AGENT_ENV_CONFORMANCE_FIXTURES=1`, preloaded `console/scripts/mcp-conformance-fixtures.mjs`, temporary `AGENT_ENV_HOME`, random `AGENT_ENV_MRTR_STATE_KEY`, loopback auth proxy). The helper `console/scripts/mcp-conformance-audit.mts` starts the server and proxy itself.
**Scope:** refresh `console/scripts/mcp-conformance-expected-failures.yaml`; no product code, fixture adapter, helper parser, git tools, console routes or `context-cost-check.mts` changed.

## Command

From `console/`:

```sh
./node_modules/.bin/tsx scripts/mcp-conformance-audit.mts \
  --output-dir /tmp/mcp-conformance-audit-r291-old \
  --expected-failures scripts/mcp-conformance-expected-failures.yaml

./node_modules/.bin/tsx scripts/mcp-conformance-audit.mts \
  --output-dir /tmp/mcp-conformance-audit-r291-new \
  --expected-failures scripts/mcp-conformance-expected-failures.yaml

./node_modules/.bin/tsx scripts/mcp-conformance-audit.mts \
  --output-dir /tmp/mcp-conformance-audit-r291-nobase
```

Logs: `/tmp/r291-audit-old.log`, `/tmp/r291-audit-new.log`,
`/tmp/r291-audit-nobase.log`. Raw artifacts:
`/tmp/mcp-conformance-audit-r291-old/`,
`/tmp/mcp-conformance-audit-r291-new/`,
`/tmp/mcp-conformance-audit-r291-nobase/`.

## Old baseline on current main

Run with the R274 / T66 27-entry baseline on `ace4cd34`:

- exit **1**
- `baseline entries=27 matched=1 unexpected=0 stale=26`
- 26 `STALE` entries: all old task failures that now pass or are no longer emitted.
- 0 `NEW` entries. The earlier R278 `tasks-mrtr-input:scenario-timeout` no longer appears after R285.
- 1 matched entry:
  `tasks-required-task-error:sep-2663-server-returns-missing-capability-when-required`.

## Remaining per-check failure

Across the pinned helper run (both revisions, including not-scored scenarios),
exactly **one** check failed:

| Scenario | Check id | Reason (one line) |
| --- | --- | --- |
| `tasks-required-task-error` | `sep-2663-server-returns-missing-capability-when-required` | Product semantic difference: our Tasks extension is opt-in and no product tool requires Tasks, so `failing_job` returns its synchronous tool result (`isError: true`) instead of rejecting with `-32021` Missing Required Client Capability when the client did not declare Tasks. No "task required" mode is added. |

Exact suite error text from
`/tmp/mcp-conformance-audit-r291-old/server-2026-07-28/server-tasks-required-task-error-2026-12-19T10-23-25-315Z/checks.json`:

```text
tools/call for failing_job returned a successful response from a client that did not declare io.modelcontextprotocol/tasks; spec requires -32021 rejection in this case.
```

The other check in that scenario, `wire-schema-valid`, passes. There were no
unknown failures, no unavailable-fixture failures, and no draft check missing
from 0.2.0 in this run.

## New baseline

`console/scripts/mcp-conformance-expected-failures.yaml` now has **1 entry**,
with its reason kept as YAML comments:

```yaml
server:
  # product semantic difference: our Tasks extension is opt-in and no product
  # tool requires Tasks, so failing_job returns its synchronous tool result
  # instead of rejecting with -32021 Missing Required Client Capability.
  - tasks-required-task-error:sep-2663-server-returns-missing-capability-when-required
```

The file format (`server:` list of `<scenario>:<check-id>` entries), the
helper parser and the exit semantics are unchanged. There is no wildcard or
ignore-all entry. The baseline was rewritten, not weakened.

Clean runs on `ace4cd34`:

- **With the new baseline:** exit **0**;
  `baseline entries=1 matched=1 unexpected=0 stale=0`;
  `baseline OK: all failures are expected and no stale entries`.
- **Without a baseline:** exit **0**;
  `2026-07-28`: **192 passed, 1 failed** (the optional not-scored
  `tasks-required-task-error` semantic difference);
  `2025-11-25`: **82 passed, 0 failed**;
  authorization metadata: **2/2 passed** on both revisions;
  not-scored scenarios: 13 run / 1 failing on `2026-07-28`, 3 run / 0 failing
  on `2025-11-25`.

The R285 results also held in this rerun: `tasks-mrtr-input` was 4/4 pass
(`sep-2663-tasks-get-status-input-required`,
`tasks-mrtr-tasks-update-resumes`, `tasks-mrtr-partial-fulfillment`,
`wire-schema-valid`), and `tasks-lifecycle` was 9/9 pass. Old baseline entries
for those scenarios were removed as stale.

## Files changed

- `console/scripts/mcp-conformance-expected-failures.yaml`: 27 entries -> 1 entry; reasons added as comments.
- `console/docs/mcp-conformance-extensions.md`: refreshed task results and reasons, baseline impact, follow-ups and gates.
- `console/CHANGELOG.md`: R291 entry under `## 0.1.72`.
- `console/docs/proof/r291-t66-baseline-refresh.md`: this proof (`git add -f`).

No change to `runtime.ts`, `task-jobs.ts`, `tasks-extension.ts`, the fixture
adapter, `mcp-conformance-audit.mts`, conformance docs/spec, git tools, console
routes or `context-cost-check.mts`. The untracked `console/p3/` was not touched.
No new tool, `TASK_TOOLS` change or version bump; 397 tools / 53 groups / 88
suites / 7 profiles / 20 hosts / 6 languages unchanged.

## Gates

- Helper with `--expected-failures`: exit 0; `baseline entries=1 matched=1 unexpected=0 stale=0`; baseline OK.
- Helper without baseline: exit 0; 192 passed / 1 failed (`2026-07-28`) and 82 passed / 0 failed (`2025-11-25`), auth metadata 2/2 both revisions.
- `npm test`: exit 0.
- `npm run lint`: exit 0.
- `verify:docs`: exit 0.
- `check:facts`: exit 0.
