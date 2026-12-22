# R467 collaboration token budget guard — proof

Date: 2026-12-22. Repository: `mcp-aio`, branch `main`, base `4c97328d`,
console version `0.1.75`. Bug fix only: no tool, schema, description, profile,
host, version, generated artifact or prefix-hash change.

## 1. Failed session analysed

Session `col_mxt70ot59c86b2` ("Enhance look of the mcp-aio UI", 2026-12-18,
demo 0.1.72) ended `failed` after Alpha's first subturn with
`tokensUsed 37443 / maxTokenBudget 36000`; Beta had 0 turns (round 1/2).

Evidence from `/var/lib/mcp-aio/.agent-env/collaborations.json`:

- 16 turns, all `speaker: alpha`.
- reasoning: two model calls, 7 744 + 15 798 = 23 542 tokens (63%).
- tool results: 13 841 tokens (`env_overview` 5 724, `skill_list` 2 873,
  `skill_read` 2 544, `memory_list` 2 195, `env_check` 349, `fs_list` 60+156).
- `fs_list("/root/mcp-aio")` returned `TOOL_ERROR: Path escapes allowed root
  "/var/lib/mcp-aio"` and `fs_list(".")` returned `count: 0` because the
  collaboration workspace root held only hidden `.agent-env` — the task
  pointed at `/root/mcp-aio`, outside the allowed root.

Root causes fixed here:

1. **Double counting.** `appendTurn` added the `ceil(text.length/4)` estimate
   of every tool result to `tokensUsed`, while provider `usageTokens`
   (`total_tokens`) for the next call already counted those tool results in
   its prompt. The same tokens were counted twice.
2. **Uncounted tool-call-only responses.** A model response with tool calls
   and no text never reached `appendTurn`, so its provider usage was not
   recorded at all.
3. **Late enforcement.** Budget was checked only at the top of a hop, before a
   model call. A model call could overshoot the budget and its tool calls still
   executed before the next check threw.
4. **No pre-call projection.** A follow-up call in the same turn was sent even
   when the previous call's usage already proved it could not fit the remaining
   budget.

## 2. Changes

- `console/agent-env-mcp-server/src/store/collaborations.ts`:
  - `appendTurn` accepts `countTowardBudget?: boolean` (default true); the
    stored turn schema is unchanged and `tokens` is still saved for display.
  - new `addTokenUsage(id, tokens)` increments `tokensUsed` under the existing
    lock for responses that have no text turn to attach usage to.
- `console/src/server/collab-runner.ts`:
  - reasoning/synthesis turns keep recording provider `usageTokens`;
    tool-call-only responses call `addTokenUsage(usageTokens)`;
  - `tool_result`/`error` turns pass `countTowardBudget: false` (their token
    estimate stays visible on the turn);
  - after every model response, `tokensUsed >= maxTokenBudget` throws before
    any tool call runs (`... exceeded after a model call (X/Y).`);
  - before a follow-up hop in the same turn, if
    `tokensUsed + lastHopUsageTokens > maxTokenBudget`, the call is refused
    with `The next model call would exceed the shared token budget of the
    session (X used + Y estimated, limit Z).`
- `console/tests/self-improvement.test.ts`: mock provider branches on
  `BUDGET_GUARD_2500` and `BUDGET_GUARD_PREFLIGHT`; new top-level
  `runCollabBudgetGuardSuite` keeps the giant `runTests` body under the
  TypeScript control-flow limit. Existing collaboration success assertions now
  require `tokensUsed === 304` (70+82 per agent) while `tool_result` turns still
  carry display tokens; the target collaboration lookup picks the completed
  session instead of the newest failed guard probe.

## 3. Verification

```text
cd console && npx tsc --noEmit
(no output, exit 0)

cd console && npx tsx tests/self-improvement.test.ts
...
ALL 88 ALL-IN-ONE MCP PLATFORM TEST SUITES PASSED
EXIT:0
```

The new checks prove:

- successful session: `tokensUsed 304` = model usage only, tool result
  estimates present on turns but excluded from the budget;
- over-budget model response (provider 2500, limit 2000): session `failed`,
  `tokensUsed 2500`, error matches `2500/2000`, zero tool calls executed;
- preflight guard (provider 1500, limit 2000): first tool call runs, second
  model call is never sent (`mockCalls + 1`), `tokensUsed 1500`, error matches
  `would exceed ... 1500 used + 1500 estimated, limit 2000`.

## 4. Unchanged

- Default `maxTokenBudget` (36 000 in UI/API) is not changed; operators should
  raise it for repo-exploration tasks and point the MCP workspace at the repo
  (the demo session could not read `/root/mcp-aio`).
- No tool surface, generated snapshots, prefix hashes, version or dependency
  change.
