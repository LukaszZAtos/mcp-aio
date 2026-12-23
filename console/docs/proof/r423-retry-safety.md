# R423 (T151): retry-safety annotation consistency for @ai-sdk/mcp 2.0.120

Date: 2026-12-21. Repository: `mcp-aio`, branch `main`, console version `0.1.75` (not bumped). No publish, tag or force push. Round-38 item T151 maps to R423 in the task table. The audit checked all 397 tools in 53 groups against `@ai-sdk/mcp` 2.0.120 and the MCP annotation fields; one retry side effect was fixed in product code (`MemoryStore.save` repeated append), exact annotation keys and generated retry-safety text are pinned offline, and six manifest-frozen annotation exceptions are recorded for the next release decision. 397 tools in 53 groups, 88 suites, 20 hosts, 7 profiles, setup defaults, thresholds and prefix hashes stay unchanged.

## 1. Client rule and field names checked

`@ai-sdk/mcp` 2.0.120 (release 2026-12-20) uses this exact rule in its dist:

```js
function isRepeatableTool(annotations) {
  return annotations?.readOnlyHint === true || annotations?.idempotentHint === true;
}
```

`callToolWithRetry` retries retryable MCP tool-call errors when `repeatable || isRequestNotSentError(error)`. The tool schema accepts exactly `title`, `readOnlyHint`, `destructiveHint`, `idempotentHint` and `openWorldHint`; `title` is not a boolean hint. Our `tools/list` annotations carry exactly the four camelCase boolean keys `readOnlyHint`, `destructiveHint`, `idempotentHint`, `openWorldHint`. Internal `retrySafetyFor` and the generated `Retry safety:` text use the same pair (`readOnlyHint === true` -> `safe_read_only`; else `idempotentHint === true` -> `safe_idempotent`; else `never_retry`).

Counts on this tree match `console/docs/agent-ux.md`: 174 `safe_read_only`, 108 `safe_idempotent`, 100 `never_retry` (382 total). `console/docs/failure-recovery.md` was stale at 171/108/97 and was corrected to 174/108/100.

## 2. Audit result: mismatches found

| Tool | Annotation pair | Real retry behavior | Decision |
| --- | --- | --- | --- |
| `memory_set` (`mode: "append"`) | readOnly false, idempotent true -> `safe_idempotent` | Before: retrying the same append appended the same chunk again (`\n\n<value>` twice) and bumped `updatedAt`. | **Fixed in product code**: `MemoryStore.save` detects a repeated append (`existing.value === value` or the trimmed note already ends with `\n\n<value trimmedEnd>`) and returns `action: "duplicate"`, `duplicate: true`, `duplicateOf: existing.key` without writing or bumping `updatedAt`. A different append still appends; the annotation is now true. |
| `workflow_dojo_routing_flowchart` | readOnly false, idempotent true -> `safe_idempotent` | `start_live_dojo_trace` creates a new `RunStore` run and trace every call; `advance_step` increments the routing cursor and appends a run step; only `inspect`, `jump_to_step` and `reset_trace` are repeat-safe. | Real mismatch, **not changed**: tools/list annotations cannot change while prefix hashes are frozen without a release version bump. Pinned as a manifest-frozen exception; `start_live_dojo_trace` / `advance_step` need `idempotentHint: false` at the next release. |
| `mcp_fleet_health_probe` | readOnly false, idempotent true -> `safe_idempotent` | Each call creates a new probe receipt/trace and updates telemetry counters; repeated calls append measurements. | Real mismatch, **not changed** for the same frozen tools/list reason; pinned as an exception. |
| `mcp_fleet_heartbeat_poll` | readOnly false, idempotent true -> `safe_idempotent` | Each call creates a new poll id, appends heartbeat samples, increments total poll cycles and may raise disconnect alerts. | Real mismatch, **not changed** for the same frozen tools/list reason; pinned as an exception. |
| `ai_provider_test` | readOnly true, idempotent true -> `safe_read_only` | Sends a billable ping to the provider and writes `lastTestOk`/test outcome (`recordTestOutcome`). | Real mismatch with `readOnlyHint`; **not changed** because tools/list is frozen. Pinned as an exception; note that retry of the same provider writes the same outcome but sends a second billable ping. |
| `ai_complete` | readOnly true, idempotent false -> `safe_read_only` | Sends a billable model completion to an external provider. No local state change, but a retry pays for another completion; `idempotentHint: false` records that the response is not repeatable while `@ai-sdk/mcp` still retries because `readOnlyHint: true`. | Retry cost risk, **not changed** because tools/list is frozen. Pinned as an exception for the next release annotation decision. |
| `mcp_apps_status` | readOnly true, idempotent true -> `safe_read_only` | Optional admin `approvalId` + `decision` decides one pending OOB approval and writes it; a retry returns `CONSENT_ALREADY_DECIDED` with no second state change. | Reviewed conditional exception already documented in `UI_CONDITIONAL_SIDE_EFFECT_ARGS`; kept and pinned so it cannot widen without a test update. |
| `browser_open` | readOnly true, idempotent false -> `safe_read_only` | Loads a remote page in headless browser; no local state change, page contents/time are not repeatable. | Reviewed read-only page view exception (same class as `web_fetch`, with `idempotentHint: false`); kept and covered by the rule-parity test. |

No tool name/annotation spelling drift was found: every one of the 397 tools uses exactly the four camelCase fields and all values are boolean. No tool is both read-only and destructive. All 11 destructive non-idempotent tools are `never_retry`; destructive idempotent tools (for example `fs_delete`, `memory_delete`, `workflow_delete`) stay `safe_idempotent` because a repeated delete has no extra effect.

## 3. Changes shipped

- `console/agent-env-mcp-server/src/store/memory.ts`: repeated append duplicate detection in `save()` (no tools/list change; `memory_set` annotation and generated description stay byte-identical, so all 7 prefix hashes stay unchanged).
- `console/agent-env-mcp-server/src/lib/tool-surface.ts`: exported `RETRY_SAFETY_FROZEN_EXCEPTIONS` with the exact four-boolean pairs for the six manifest-frozen tools, so tests pin the reviewed exceptions.
- `console/tests/state.test.ts`: R423 append check in the existing R344 memory harness: first append creates, repeated same append returns duplicate with same value and `updatedAt`, a different append still appends, and only one note exists.
- `console/tests/tool-surface.test.ts`: new section 6b running offline against the in-process server `tools/list` (covered by `npm test`): exact four-key annotations, local `@ai-sdk/mcp` repeat rule parity with `retrySafetyFor`, exact generated `Retry safety:` text on all 397 tools, counts 174/108/100, no read-only+destructive tool, destructive non-idempotent side-effect guards and pinned frozen exceptions.
- `console/tests/failure-recovery.test.ts`: strengthened `scenarioRetrySafety` with the same exact-key, rule-parity, exact-text, count, destructive non-idempotent guard and frozen-exception checks.
- `console/docs/failure-recovery.md`: corrected counts to 174/108/100, added the dated `@ai-sdk/mcp` 2.0.120 field/rule note and documented the R423 append fix and exception list.
- `console/docs/continuous-improvement-tasks.json`: T151 / R423 marked `landed`; round 38 landed count 2, fixes `["R423"]`, accurate tests and notes.
- `console/CHANGELOG.md`: R423 / T151 entry under `## Unreleased` (version stays 0.1.75).
- No `tools/list` annotation or description changed; `verify:generated`, prefix hashes, snapshot, tool count and suite count stay unchanged.

## 4. Local checks

Focused checks on 2026-12-21:

- `cd console && ./node_modules/.bin/tsx tests/state.test.ts` -> exit 0 (`PASS R344 ...`, `state.test.ts: all checks passed`).
- `cd console && ./node_modules/.bin/tsx tests/tool-surface.test.ts` -> exit 0 (`PASS tool surface: tools=382 ...`).
- `cd console && npm run lint` -> exit 0 (`tsc --noEmit`).

Focused failure-recovery scenario check: `npm run build:server` exited 0, then `./node_modules/.bin/tsx tests/failure-recovery.test.ts` printed `[failure] PASS retry-safety-labels (198 ms) ... read_only=174, idempotent=108, never_retry=100`; the suite then stopped at `nginx binary not found` because this container has no nginx/Caddy (the suite does not skip by design). CI runs the full `client-interop` job with those proxy binaries.

Full gates on 2026-12-21 on the tree after all edits (before the final rebase):

- `cd console && npm test` -> exit 0 (`NPM_TEST_EXIT:0`; all suites passed, including the new R423 section in `tool-surface.test.ts` and the R423 append case in `state.test.ts`).
- `cd console && npm run lint` -> exit 0 (`tsc --noEmit`).
- `cd agent-env-mcp-server && npm run verify:docs` -> exit 0 (29 files, 171 relative and repository links, 59 anchors, all numbers match).
- `npm run check:facts` -> exit 0 (`facts match: 0.1.75 with 397 tools in 53 groups, 20 hosts, 88 test suites, 7 client profiles`).
- `cd console && npm run verify:generated` -> exit 0 (`PASS verify:generated: 12/12 artifacts fresh`).
- `cd console && npm run security:scan` -> exit 0 (`security:scan high=0 medium=113 files=386 packages=394 ... surfacePin=match surfaceManifest=match`); it refreshed `console/docs/proof-security/dependency-scan.md` source lines, committed with this change.

Final rebase: `git pull --rebase --autostash origin main` moved the base from `5ebe84b9` to `b2495f4a` (upstream R424 Events `Mcp-Name` note, R408 vector memory, agent-skill site section and proof commits). Upstream changes were kept; the only conflicts were in `console/CHANGELOG.md` (both R423 and R424 entries kept), `console/docs/continuous-improvement-tasks.json` (T150, T151 and T152 landed; round 38 landed count 3; R423 in fixes; combined notes) and `console/docs/proof-security/dependency-scan.md` (regenerated by the scan). On the rebased tree: `npm run lint` exit 0; focused `state.test.ts` and `tool-surface.test.ts` exit 0; `verify:docs` exit 0; `check:facts` exit 0; `security:scan` exit 0 (`high=0 medium=113 files=391 packages=394`, source lines 196260 in the refreshed report); `verify:generated` exit 0 (`PASS verify:generated: 13/13 artifacts fresh`; the upstream agent-skill site artifact accounts for 13 after the rebase). CI runs the full suite on the pushed tree.

## 5. CI

Push to `main` started [ci.yml run 50830772040](https://github.com/LukaszZAtos/mcp-aio/actions/runs/50830772040)
for commit `496a0a27` (event `push`, created 2026-12-21T15:11:14Z).
Result: **failure**, **22/23 jobs completed with success**. The only failed job is
`Operator console`, step `Memory recall gate` (job `156877101429`):
`GATE rag recall@1: actual=0.525 limit>=0.65 FAIL`; recall@5 0.875 passed,
median latency 21.724 ms and p95 24.386 ms passed, `corpus_files=504`.

This failure is inherited from the upstream commit `b2495f4a` (R408 vector
memory): [ci.yml run 50829676133](https://github.com/LukaszZAtos/mcp-aio/actions/runs/50829676133)
for `b2495f4a` already failed the same job `156873351405` with the identical
`rag recall@1 actual=0.525 limit>=0.65 FAIL` and `corpus_files=503`; that run
also failed `Server speed and memory`, which passed in run 50830772040. R423
does not change RAG ranking, the frozen recall set or any threshold; the one
added proof file changed the corpus file count only, with recall@1 unchanged.
The `client-interop` job (including the strengthened `failure-recovery.test.ts`
retry-safety scenario) succeeded. No manual `workflow_dispatch` was needed and
no deploy workflow or site was changed.
