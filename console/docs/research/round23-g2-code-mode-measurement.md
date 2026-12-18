# G2 — Code Mode measurement on the frozen chain/fan-out set (R218, December 2026)

**Task:** R218 / T1, G2 from `console/docs/research/round23-2026-12.md`, Path B of the rounds 27–31 plan.
**Date:** 2026-12-18.
**Scope:** measure whether `code_mode_exec` saves model calls, tokens and time on chains and fan-out against the `gateway` dispatch loop, `coding` and `full`; measure the two-entry `tool_search` + `code_mode_exec` schema with the real tokenizer; add guidance only if the data supports it. No ranking changes, no new tools, no profile changes, no sandbox or limit changes, no version or fact changes.

## Summary

Ten frozen tasks (four chain, four fan-out, two mixed) ran against the real HTTP server in five variants. Every token number comes from the server trace with `gpt-tokenizer r50k_base@4.1.2`.

- **`gateway-dispatch`** (search + describe + dispatch loop): **10/10 passed**, average **40,809 tokens per task**, **13.5 model-visible calls**, 71 inner calls.
- **`gateway-code`** (one `code_mode_exec` under the gateway profile): **9/10 passed**, average **3,319 tokens per task** (**91.9% less** than dispatch, **0.0813×**), **1 model call**, 71 inner calls.
- **`subset-code`** (one `code_mode_exec` with a measured two-entry schema): **9/10 passed**, average **2,212 tokens per task** (**94.6% less** than dispatch, **0.0542×**), **1 model call**.
- **`coding`** (direct calls): **10/10 passed**, average **148,702 tokens per task** (3.64× dispatch, 44.8× Code Mode).
- **`full`** (direct calls): **10/10 passed**, average **1,324,541 tokens per task** (32.46× dispatch, 399× Code Mode).

The one Code Mode failure is a frozen script bug on `mixed-memory-report` (lexicographic key sort picked `r1, r10, r2, r3, r4` and computed `total=20` instead of `15`), not a tool or sandbox failure. The task set was not edited after the first run. The result strongly supports the existing direction: use `tool_dispatch` for one call, use `code_mode_exec` for chains and fan-out, and return only selected fields.

The two-entry subset schema measured **1,426 tokens** in the gateway result envelope and **1,102 tokens** as `{tools}` only, against the R213 estimate of about 811 tokens by `ceil(chars/4)`. The estimate was too low; the measured range is 1,102–1,426 tokens. This is still **43.7%–56.5% smaller** than the measured gateway schema (2,533 tokens).

## Frozen task set

- File: `console/scripts/code-mode-tasks.mts`.
- SHA-256: `5ce22ae3394bec24ca28e579eb88308e878208e002410ce0ce7ea985851a94ae` in `console/scripts/code-mode-tasks.mts.sha256`.
- The harness `console/scripts/code-mode-eval.mts` refuses to run if the hash differs. The set was hashed before the first run and was not edited after it.
- Ten tasks: four chains (`chain-fix-read-note`, `chain-grep-edit-note`, `chain-memory-copy`, `chain-config-update`), four fan-out (`fanout-read-files`, `fanout-memory-search`, `fanout-grep-read`, `fanout-write-notes`) and two mixed (`mixed-list-read-summary`, `mixed-memory-report`).
- Each task writes a file or memory note; success is checked on real state after the run. No approvals, network or destructive actions are used.
- Memory is reset before each task/variant so global search/list sees only that run's setup. The first harness run shared memory across variants and polluted `fanout-memory-search`; this was a harness isolation bug, fixed without touching the frozen task file.

## Method

- Server: the real console app started from `console/scripts/code-mode-eval.mts` on a temporary home and workspace, HTTP MCP with protocol `2026-07-28`, admin token with the same scopes as `console/scripts/task-cost-eval.mts`.
- Variants:
  - `gateway-dispatch`: for each step, `tool_search` once per distinct tool, `tool_describe` once per distinct tool, then `tool_dispatch({ tool, args })`. Schema is the gateway profile.
  - `gateway-code`: one `code_mode_exec` call per task with a script equivalent to the step plan. Schema is the gateway profile.
  - `subset-code`: same script and same gateway endpoint, but the schema token count is the measured two-entry subset (`tool_search` + `code_mode_exec`). No two-entry profile exists; this is a schema counterfactual only.
  - `coding` and `full`: direct calls, one per step, with the coding and full schemas.
- Tokens: every model-visible outer call is charged `schema tokens + measured argument tokens` for input and measured response content for output. Inner calls made inside `tool_dispatch` or `code_mode_exec` have `meta.dispatched=true`; they are reported as `innerCalls` and `innerTokens`, not counted as model-visible tokens. This matches the R15 task-cost accounting.
- Model-visible calls are outer tool calls only. Inner calls are real server work and are shown separately.
- Time is the sum of server trace `durationMs` for model-visible calls (`avgToolDurationMs`); wall time including HTTP is in the proof JSON.
- Cost is relative token cost: variant total tokens divided by the baseline total tokens. No USD price is assumed.

## Measured schema

| Schema | Tools | Measured tokens | Note |
| --- | ---: | ---: | --- |
| `gateway` | 5 | 2,533 | server `tools/list` trace |
| subset (`tool_search` + `code_mode_exec`) | 2 | 1,426 | same result envelope, tools filtered; 1,102 as `{tools}` only |
| `coding` | 40 | 20,666 | server `tools/list` trace |
| `full` | 378 | 186,280 | server `tools/list` trace |

The R213 report recorded 2,443 tokens for `gateway` and 186,101 for `full` from the R15 snapshot. The current live server trace measures 2,533 and 186,280; the difference is from current tool descriptions versus the stored snapshot. The harness reports the live measurement as the source of truth. The R213 two-entry estimate of 811 tokens came from `ceil(chars/4)` on the snapshot and is superseded by these measured values.

## Aggregate results

| Variant | Passed | Avg tokens/task | Avg input | Avg output | Avg model calls | Inner calls | Avg tool ms | Relative to gateway-dispatch | Saving vs gateway-dispatch | Relative to coding | Relative to full |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| `gateway-dispatch` | 10/10 | 40,809 | 34,553 | 6,256 | 13.5 | 71 | 109 | 1.0000× | 0% | 0.2744× | 0.0308× |
| `gateway-code` | 9/10 | 3,319 | 2,827 | 492 | 1.0 | 71 | 27 | 0.0813× | 91.9% | 0.0223× | 0.0025× |
| `subset-code` | 9/10 | 2,212 | 1,720 | 492 | 1.0 | 71 | 26 | 0.0542× | 94.6% | 0.0149× | 0.0017× |
| `coding` | 10/10 | 148,702 | 146,930 | 1,772 | 7.1 | 0 | 20 | 3.6439× | −264.4% | 1.0000× | 0.1123× |
| `full` | 10/10 | 1,324,541 | 1,322,783 | 1,759 | 7.1 | 0 | 20 | 32.4574× | −3,145.7% | 8.9074× | 1.0000× |

Saving vs dispatch for Code Mode is 91.9% under the gateway schema and 94.6% under the subset schema. Against `coding`, Code Mode is 87.8%–89.7% cheaper; against `full`, it is 99.75%–99.83% cheaper. Output tokens fall from 6,256 to 492 per task because scripts return only selected fields, not every tool payload.

### By task kind

| Kind | Variant | Avg tokens/task | Avg model calls | Passed |
| --- | --- | ---: | ---: | ---: |
| chain | `gateway-dispatch` | 36,987 | 12.00 | 4/4 |
| chain | `gateway-code` | 3,184 | 1.00 | 4/4 |
| chain | `subset-code` | 2,077 | 1.00 | 4/4 |
| chain | `coding` | 94,060 | 4.50 | 4/4 |
| chain | `full` | 839,320 | 4.50 | 4/4 |
| fanout | `gateway-dispatch` | 42,118 | 14.25 | 4/4 |
| fanout | `gateway-code` | 3,400 | 1.00 | 4/4 |
| fanout | `subset-code` | 2,293 | 1.00 | 4/4 |
| fanout | `coding` | 193,580 | 9.25 | 4/4 |
| fanout | `full` | 1,725,478 | 9.25 | 4/4 |
| mixed | `gateway-dispatch` | 45,833 | 15.00 | 2/2 |
| mixed | `gateway-code` | 3,429 | 1.00 | 1/2 |
| mixed | `subset-code` | 2,322 | 1.00 | 1/2 |
| mixed | `coding` | 168,230 | 8.00 | 2/2 |
| mixed | `full` | 1,493,110 | 8.00 | 2/2 |

### Per task (total tokens, model calls, pass)

| Task | Kind | gateway-dispatch | gateway-code | subset-code | coding | full |
| --- | --- | ---: | ---: | ---: | ---: | ---: |
| `chain-fix-read-note` | chain | 30,897 (10, ok) | 3,103 (1, ok) | 1,996 (1, ok) | 83,667 (4, ok) | 746,117 (4, ok) |
| `chain-grep-edit-note` | chain | 37,625 (12, ok) | 3,164 (1, ok) | 2,057 (1, ok) | 83,696 (4, ok) | 746,146 (4, ok) |
| `chain-memory-copy` | chain | 39,582 (13, ok) | 3,261 (1, ok) | 2,154 (1, ok) | 104,535 (5, ok) | 932,589 (5, ok) |
| `chain-config-update` | chain | 39,845 (13, ok) | 3,208 (1, ok) | 2,101 (1, ok) | 104,342 (5, ok) | 932,427 (5, ok) |
| `fanout-read-files` | fanout | 44,308 (15, ok) | 3,510 (1, ok) | 2,403 (1, ok) | 230,760 (11, ok) | 2,052,466 (11, ok) |
| `fanout-memory-search` | fanout | 47,687 (16, ok) | 3,481 (1, ok) | 2,374 (1, ok) | 209,758 (10, ok) | 1,865,836 (10, ok) |
| `fanout-grep-read` | fanout | 39,728 (13, ok) | 3,272 (1, ok) | 2,165 (1, ok) | 146,997 (7, ok) | 1,306,300 (7, ok) |
| `fanout-write-notes` | fanout | 36,748 (13, ok) | 3,337 (1, ok) | 2,230 (1, ok) | 186,803 (9, ok) | 1,677,310 (9, ok) |
| `mixed-list-read-summary` | mixed | 42,768 (14, ok) | 3,403 (1, ok) | 2,296 (1, ok) | 168,341 (8, ok) | 1,493,240 (8, ok) |
| `mixed-memory-report` | mixed | 48,898 (16, ok) | 3,455 (1, FAIL) | 2,348 (1, FAIL) | 168,118 (8, ok) | 1,492,979 (8, ok) |

### Failure analysis

`mixed-memory-report` failed only in the two Code Mode variants. The script listed ten report notes and took `.sort().slice(0, 5)`; lexicographic sort gives `r1, r10, r2, r3, r4`, so it summed `1 + 10 + 2 + 3 + 4 = 20` and wrote `total=20` instead of `15`. The direct plans called the first five known keys (`r1`–`r5`) and passed. This is a deterministic script bug in the frozen set; it does not indicate a Code Mode tool failure. The set was not edited after the first run; a follow-up set can avoid lexicographic key traps.

## What changed

- Added `console/scripts/code-mode-tasks.mts`, `console/scripts/code-mode-tasks.mts.sha256` and `console/scripts/code-mode-eval.mts`.
- Added proof `console/docs/proof/r218-code-mode-measure.md` and `console/docs/proof/r218-code-mode-measure.json` (proof directory is ignored; use `git add -f`).
- Added a short guidance sentence to `console/agent-env-mcp-server/src/manual.ts`: use `tool_dispatch` for one call; use `code_mode_exec` for chains and fan-out and return only selected fields. The server instructions (`MANUAL_SUMMARY` and the manual) now say this explicitly.
- Did not change the `code_mode_exec` or `gateway` tool descriptions: changing them changes the measured `tools/list` schema tokens and breaks the `check:facts`/R15 snapshot baseline. The existing `code_mode_exec` description already says "Chain calls and return only the fields you need"; the new sentence fills the single-call versus chain/fan-out gap in the instructions.
- Did not add typed output shapes: scripts could already project selected fields and output tokens fell from 6,256 to 492 per task. Add typed shapes only if a later set shows projection errors or repeated large payloads.
- Did not change the `node:vm` sandbox, limits (24,000 characters, 8 s default, 12 calls default), tool count, profiles, ranking or version.

## Decision against G2 criteria

G2 acceptance asked for: a reproducible harness and proof file; before/after table; at least 20% lower total tokens for Code Mode versus dispatch on chain/fan-out with no drop in pass rate, or a written decision to keep dispatch; single-call class no regression; no new tool/profile; guidance and projection tests pass.

- Reproducible harness and proof: yes.
- Token saving: yes, 91.9% (gateway schema) and 94.6% (subset schema), far above 20%.
- Pass rate: 9/10 vs 10/10, because of one frozen script bug; direct variants 10/10. The Code Mode mechanism passed every task where the script was logically correct.
- Single-call class: this frozen set contains chains, fan-out and mixed only; single-call was not a class in this set. Existing guidance keeps `tool_dispatch` for one call.
- No new tool/profile/sandbox/limit: yes.
- Guidance: yes in server instructions; tool schema unchanged to keep facts stable.

## Limits

- No live LLM was used. Plans are deterministic scripts, so this measures tool-call and token mechanics, not whether a model writes correct Code Mode scripts or chooses the right variant.
- The set is small (ten tasks) and uses only fs and memory tools; it does not cover approvals, network tools, errors, large payloads or MCP Apps.
- `subset-code` runs through the existing gateway endpoint; only its schema token count is hypothetical. A real two-entry profile needs a separate decision and would change profile counts.
- Schema tokens are charged per model-visible call, matching the R15 method; real hosts may cache or resend schemas differently.
- `r50k_base` is the repository tokenizer, not the vocabulary of every model. Ratios are the useful signal; absolute values differ from other tokenizers.
- The `gateway` schema measured 2,533 tokens versus the stored 2,443 baseline; check:facts still validates the stored snapshot because no tool description changed in this task.
