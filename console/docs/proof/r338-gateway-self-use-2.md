# R338 — Gateway self-use, second round (proof)

Date: 2026-12-19. Base: `main` at `2f3a0909` before this change. Version stays
0.1.72; 385 tools in 52 groups, 88 suites and 7 client profiles are unchanged.
No tool name, tool count, tool description, threshold, startup gate,
conformance baseline, workflow, past proof or dependency changed.

## 1. Measurement setup

The same 12 calls ran before and after the change against a local console with
`/mcp?profile=gateway` and the official `@modelcontextprotocol/client`. The
workspace file was `r338-measure-17b.txt` with 17 bytes
(`r338 gateway-ok!\n`). The missing path was `r338-measure-missing.txt`.
The client used the modern protocol (`2026-07-28`). Response sizes are UTF-8
bytes of the text block returned to the client.

| # | Call | Before bytes | After bytes | Saved | Note |
| ---: | --- | ---: | ---: | ---: | --- |
| 1 | `tool_search` "read a file", limit 3 | 767 | 563 | 204 | 3 duplicate `whenToUse` dropped |
| 2 | `tool_search` "git status", limit 3 | 741 | 549 | 192 | 3 duplicate `whenToUse` dropped |
| 3 | `tool_search` "write a file", limit 3 | 812 | 597 | 215 | 3 duplicate `whenToUse` dropped |
| 4 | `tool_describe` `fs_read`, `fs_write`, `fs_list` | 3,987 | 3,775 | 212 | 3 duplicate `whenToUse` dropped |
| 5 | `tool_dispatch` `fs_list` sandbox | 531 | 531 | 0 | unchanged |
| 6 | `tool_dispatch` `fs_write` 17 bytes | 75 | 75 | 0 | unchanged |
| 7 | `tool_dispatch` `fs_read` 17 bytes | 326 | 326 | 0 | line fields fixed, bytes equal |
| 8 | `code_mode_exec` `mcp.call("fs_read", …)` | 1,023 | 635 | 388 | `text` mirror (326 chars) dropped; markers 2 -> 1 |
| 9 | `code_mode_exec` two `mcp.call("fs_read", …)` | 2,045 | 1,265 | 780 | two `text` mirrors (652 chars) dropped; markers 4 -> 2 |
| 10 | `code_mode_exec` `mcp.call("fs_read", missing)` | 817 | 517 | 300 | `text` mirror (251 chars) dropped |
| 11 | `tool_dispatch` `fs_read` missing | 251 | 241 | 10 | path hint replaces id hint |
| 12 | `submit_feedback` | 222 | 222 | 0 | unchanged |
| **Total** | **12 calls** | **11,597** | **9,296** | **2,301** | **-19.84%** |

Duplicated output across the 12 calls before the change:
**2,291 bytes** were repeated text: 4 code-mode `text` mirrors (1,229 text chars;
1,468 response bytes including JSON framing and escaping), 9 `tool_search`
`whenToUse` strings (611 bytes) and 3 `tool_describe` `whenToUse` strings
(212 bytes). The remaining 10 bytes saved are the shorter path hint.

## 2. `code_mode_exec` returned each structured result twice

Cause: `runCall` always returned `{ ok, isError, data, text }`, where `text` was
the pretty-printed JSON string and `data` was the parsed copy. `_untrustedContent`
was inside both, so each result carried two markers.

Change: new `shapeCodeModeCallResult` keeps `ok`, `isError` and `data` when the
text parses as JSON object or array. It keeps `text` only when there is no
structured data. `isError` stays in both cases. A structured tool error keeps
`data.code`, `data.message` and `data.hint`.

Across the three code-mode calls (8-10), output fell from 3,885 to 2,417 bytes
(-1,468, -37.8%). The 4 `text` mirrors (326 + 326 + 326 + 251 = 1,229 chars)
are gone, and `_untrustedContent` count fell from 6 to 3 (one per structured
result instead of one in `data` and one in `text`). Call 8 keys changed from
`["ok","isError","data","text"]` to `["ok","isError","data"]`. The test also
checks the plain-text form returns `["isError","ok","text"]` with no `data`.

## 3. `fs_read` missing path hint

Before (call 11):

```text
message: File "r338-measure-missing.txt" not found.
hint: Check the id with the matching list tool (for example memory_list, task_list, goal_list or agent_list), then retry with an existing id.
```

After (call 11):

```text
message: File "r338-measure-missing.txt" not found.
hint: Check the path: list the directory with fs_list and check the scope (workspace or sandbox), then retry with an existing path.
```

`defaultHintFor` now matches a quoted file, path, directory or folder in a
not-found message before the generic id branch. The id hint stays for id
lookups: the test checks a missing `memory_get` key still returns
`Check the id with the matching list tool …`.

## 4. `tool_search` repeated the description in `whenToUse`

Before, every compact hit had `name`, `description` and
`whenToUse: "Use when: <same description>"`. The three `tool_search` calls
totaled 2,320 bytes (767 + 741 + 812) across 9 hits; all 9 `whenToUse` values
only repeated the description.

After, the same three calls total 1,709 bytes (563 + 549 + 597), saving 611
bytes. All 9 hits have keys `["name","description"]`; none has `whenToUse`.
`tool_describe` uses the same helper; call 4 dropped 3 duplicate values and
saved 212 bytes.

`whenToUseFor` returns a value only when it adds a real condition beyond the
one-sentence description. A generated `Use when: <description>` is dropped. An
explicit condition that does not repeat the description is kept; the test calls
`buildDescribedTool` with an explicit condition and checks it is present, and
with no condition and checks it is absent. Current catalogue tools derive
`whenToUse` only from the title or description, so all current hits omit it.
The `whenToUse` field is optional in the `tool_search` and `tool_describe`
output schemas; their tool descriptions are unchanged.

## 5. `fs_read` counted a trailing newline as a second line

Decision: a trailing newline ends the last line; it is not an extra empty line.
This matches `wc -l` for a newline-terminated file and the lines a reader sees.
An empty file has 0 lines.

Before on the 17-byte file: `totalLines: 2, startLine: 1, endLine: 2`.
After: `totalLines: 1, startLine: 1, endLine: 1`, and `content` is still the
exact 17 bytes. An explicit range `startLine: 1, endLine: 1` returns the line
text without the trailing newline (`r338 gateway-ok!`). For `a\nb\nc\n`, the
full read returns `totalLines: 3`, `endLine: 3` and the exact content; range
`2..3` returns `b\nc`. For an empty file, `totalLines: 0` and `content: ""`.
Tests cover these cases in `tests/agent-ux-gateway.test.ts`.

## 6. One failed dispatch wrote two error log records

Before, one `tool_dispatch` of a missing `fs_read` wrote two `error` records
with different trace ids:

```text
{"ts":"2026-12-19T20:51:47.280Z","level":"error","msg":"tool_call","traceId":"65a5555a7f3ccefc2b7c0e7f49648fe5","method":"tools/call","tool":"fs_read","durationMs":1,"status":"error"}
{"ts":"2026-12-19T20:51:47.280Z","level":"error","msg":"tool_call","traceId":"1277bb79733e6326c597f5c4462f0c55","method":"tools/call","tool":"tool_dispatch","durationMs":3,"status":"error"}
```

After, the inner dispatched failure is a `warning`, the outer failure is the
one `error`, and both share one trace id:

```text
{"ts":"2026-12-19T21:04:10.956Z","level":"warning","msg":"tool_call","traceId":"12e19901c003ce90e80be5d7e0595f87","method":"tools/call","tool":"fs_read","durationMs":2,"status":"error"}
{"ts":"2026-12-19T21:04:10.956Z","level":"error","msg":"tool_call","traceId":"12e19901c003ce90e80be5d7e0595f87","method":"tools/call","tool":"tool_dispatch","durationMs":3,"status":"error"}
```

Cause: a nested dispatched call resolved its own fresh trace context from the
same request. The nested trace now takes a child span under the current trace
(`childTrace`), so it keeps the outer trace id; nested failures log at
`warning` in both the result and thrown-error paths. The official-client test
checks one error record, a warning inner record, and equal trace ids. Nested
`code_mode_exec` call failures follow the same rule.

## 7. Generated artifacts and gates

The two output schemas made `whenToUse` optional, so the tool-list prefix
changed: context-cost gateway 2,533 -> 2,525 tokens and full 186,569 ->
186,561; hard-query discovery gateway 1,861 -> 1,855 and full 132,609 ->
132,603. Existing scripts refreshed the generated artifacts: tools snapshot,
`eval.json`/`eval.md`, `tool-discovery.md` (48-query gateway average 2,611 ->
2,445 tokens, ratio 54.23x), prefix hashes, README profile table
(minimal 11,360, research 87,378), `context-cost-model.md`, site calculator
evidence, security scan and build id. The site calculator test constants for
the hard-query evidence were updated to the refreshed values; R15 task evidence
(schema 2,533 gateway / 190,601 full and session arithmetic) is unchanged.
Ranking, accuracy thresholds, frozen query sets and conformance baselines are
unchanged.

All commands ran on the final tree:

- `npm test` — PASS
- `npm run lint` — PASS
- `npm run i18n:gate` — PASS
- `npm run verify:docs` — PASS (from `console/agent-env-mcp-server`)
- `MCP_AIO_DIR=. node scripts/check-facts.mjs` — PASS
- `npm run verify:generated` — PASS (6/6 artifacts fresh)
- Targeted new/failing tests before the fixes were red on the gateway suite;
  after the fixes they pass, with `agent-ux-results`, `execution-security`,
  `tool-search-quality`, `tool-surface` and `r8d-output-otel`.
