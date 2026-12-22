# R345 — Gateway self-use, third pass

## Retry: output and search cuts (R345)

Date: 2026-12-20. Base: `main` at `d83e35e8`. Version stays 0.1.72; 388 tools
in 52 groups and 88 suites are unchanged. No tool name, description that a
gate already checks, ranking weight, existing threshold, conformance baseline,
workflow or dependency changed. The earlier T106 log-loss and concurrent-call
checks in this file are kept below.

### 1. Measurement setup

The same 12 calls ran before and after the change against a local console with
`/mcp?profile=gateway` and the official `@modelcontextprotocol/client`, with a
fresh temporary home, a loopback listener and a disposable token. The
workspace file was `r345-a.txt` with 17 bytes (`r345 gateway-ok!\n`). The
missing path was `r345-b.md`. Response sizes are UTF-8 characters of the text
block returned to the client.

| # | Call | Before chars | After chars | Saved | Changed item |
| ---: | --- | ---: | ---: | ---: | --- |
| 1 | `tool_search` "write a file and run a test", limit 5 | 833 | 522 | 311 | item 3: 5 -> 2 matches, 3 dropped |
| 2 | `tool_search` "git status", limit 3 | 549 | 377 | 172 | item 3: 3 -> 1 match, 2 dropped |
| 3 | `tool_describe` `["fs_write"]` | 1,084 | 960 | 124 | item 1: limit-only property descriptions dropped |
| 4 | `tool_dispatch` `fs_write` `r345-a.txt` (17 bytes) | 65 | 65 | 0 | unchanged |
| 5 | `tool_dispatch` `fs_read` `r345-a.txt` | 316 | 316 | 0 | unchanged (`totalLines: 1`, one trailing newline) |
| 6 | `tool_dispatch` `fs_read` `r345-b.md` (missing) | 226 | 226 | 0 | unchanged (path hint keeps `fs_list` and `scope`) |
| 7 | `tool_search` "git", limit 8 | 1,068 | 752 | 316 | item 3: 8 -> 5 matches, 3 dropped (`env_check` dropped) |
| 8 | `code_mode_exec` two `mcp.call("fs_read", ...)`, returns `a.ok && b.ok` | 307 | 307 | 0 | item 2 boundary: two calls keep `calls` |
| 9 | `code_mode_exec` one `mcp.call("tool_search", { query: "read a file", limit: 2 })` | 819 | 617 | 202 | item 2: one `ok`, `data` at top level, no `result`, no `calls` |
| 10 | `tool_dispatch` `submit_feedback` | 222 | 222 | 0 | unchanged |
| 11 | `tool_search` "search for files", limit 8 | 1,098 | 496 | 602 | item 3: 8 -> 2 matches, 6 dropped |
| 12 | `tool_search` "save a memory note", limit 8 | 1,220 | 385 | 835 | item 3: 8 -> 1 match, 7 dropped |
| **Total** | **12 calls** | **7,807** | **5,245** | **2,562** | **-32.8%, 213.5 chars saved per call** |

### 2. `tool_describe` repeated limits instead of field meaning

Before, `tool_describe` returned each `fs_write` property with only the limit
sentences: `path` had `"description": "Minimum length: 1. Maximum length:
500."` while also carrying `minLength: 1` and `maxLength: 500`; `content` had
`"description": "Maximum length: 500000."` while also carrying `maxLength:
500000`. Call 3 was 1,084 characters.

Change: `buildDescribedTool` in
`console/agent-env-mcp-server/src/lib/tool-discovery.ts` copies the input
schema and removes sentences that exactly restate a numeric constraint on the
same node (`minLength`, `maxLength`, `minItems`, `maxItems`, `minimum`,
`maximum`). A description that only repeated limits is removed. A description
with real meaning keeps that meaning and loses only the repeated limit
sentence. The schema keywords stay, and the advertised tools/list schemas are
unchanged. Call 3 is now 960 characters, and the `fs_write` probe asserts
`minLength`/`maxLength` are intact and the limit-only descriptions are absent.
Tests also cover `Target note. Maximum length: 10.` -> `Target note.`, a
limit-only description -> absent and a plain meaning description unchanged.

### 3. `code_mode_exec` wrapped the answer in two `ok` flags

Before, a single `mcp.call` result repeated the envelope:
`{"ok":true,"result":{"ok":true,"isError":false,"data":{...}},"logs":[],"callsCount":1,"calls":[...],"durationMs":...}`.
The `calls` array repeated the one call, and every result had two `ok` keys.

Change: `asCodeModeCallEnvelope` in
`console/agent-env-mcp-server/src/tools/gateway.ts` detects a call envelope
with only `ok`, `isError` and `data`/`text`. That envelope is placed at the
top level: one `ok`, `isError`, and `data` (or `text`). `result` is omitted for
that shape. The `calls` array is kept only when two or more calls ran; one
call omits it. `logs`, `callsCount`, `durationMs` and optional `logLoss` stay.
A script that returns any other value keeps `ok` and `result` as before. In
call 9 the size fell from 819 to 617 characters; the test checks one `ok`,
top-level `data`, no `result`, no `calls`, one `_untrustedContent` marker, and
that a two-call run keeps `calls` with two entries. `code_mode_exec` with two
`fs_read` calls keeps the `calls` array (call 8). Structured tool errors also
use the single flat `ok`/`isError`/`data` shape.

### 4. `tool_search` filled the limit with weak matches

Before, query "write a file and run a test" with limit 5 returned
`test_run`, `fs_write`, `test_failures`, `test_detect`, `eval_suite_save`;
"git" with limit 8 returned five git tools plus `env_check`, `pr_checks` and
`pr_create`, and "save a memory note" returned eight memory tools.

Change: `console/agent-env-mcp-server/src/tools/tool-search.ts` applies a
general relative cutoff `RELATIVE_MATCH_CUTOFF = 0.75`. After ranking, the
leader score is the highest static relevance score among the up-to-limit
candidates. A candidate is dropped only when both its static relevance and
its final (possibly usage-boosted) score are below 75% of that leader; this
keeps a strong learned boost from hiding a useful match. `dropped` reports how
many of the up-to-limit slots were removed. There is no rule keyed on a query
string, tool name, tool id or text. `isWeakRelativeMatch` has boundary tests: a score
at 75% or just above (75.01 vs 100) stays, just below (74.99 vs 100) drops,
and a zero leader never cuts. The response includes `dropped` only when it is
nonzero; `count` is the returned matches and `_untrustedContent` stays. The
code-mode `mcp.search` path and a nested `mcp.call("tool_search", ...)` also
carry `dropped`. The `tool_search` output schema in `tool-surface.ts` and
`sources.ts` declares optional `dropped`, so the official client's structured
content validation accepts it; the generated tools snapshot, context-cost
hashes, README table, discovery/cost docs and site calculator evidence keep
the measured 2,554 / 187,091 schema tokens and the 1,876 / 133,020 estimates.

Results after the change: query 1 keeps `test_run`, `fs_write` (2 matches,
dropped 3); "git" keeps the five git tools (5 matches, dropped 3); "search for
files" keeps `fs_grep`, `symbol_search` (2, dropped 6); "save a memory note"
keeps `memory_set` (1, dropped 7). The existing search accuracy loop still
meets its thresholds, and the existing agent-ux results, search-probe and
gateway observability checks pass with the new shape.

### 5. Repeat and gates

From `console/`, run `node --import tsx tests/agent-ux-gateway.test.ts`,
`node --import tsx tests/gateway-observability.test.ts`,
`node --import tsx tests/tool-surface.test.ts` and
`node --import tsx tests/agent-ux-results.test.ts`. The new red checks failed
before each fix: limit-only `fs_write` description present at 1,084 chars,
single-call `code_mode_exec` still nested under `result` with two `ok` flags,
and weak search matches still filling the limit. After each fix they passed.
The existing `tool-surface` tie queries were updated to queries that keep tied
scores after the cutoff, the usage-learning pinned-ranking fixture uses the
equal-relevance query `read report` so no entry is a weak filler, the gateway
observability one-call check now asserts that `calls` is omitted, and the
bridged forecast discovery check queries `weather forecast for a city` so the
bridge tool ranks first instead of being a weak filler.

Gates on the final tree are listed below (full `npm test` run recorded after
the generated artifacts were refreshed):

- `npm test` — PASS
- `npm run lint` — PASS
- `npm run i18n:gate` — PASS
- `verify:docs` — PASS
- `check:facts` — PASS
- `npm run verify:generated` — PASS (6/6 fresh after `security:scan`)
- `npm run security:scan` — PASS

The proof is tracked with `git add -f`.

## Earlier R345 T106 checks (kept)

On 2026-12-20 the official `@modelcontextprotocol/client` connected to a local
console at `/mcp?profile=gateway` through Streamable HTTP. Each run used a
fresh temporary home, a loopback listener and a disposable credential.
The client checked that the profile listed five tools, then called
`code_mode_exec`. All inner tool requests were local list reads.

### Before and after

The same four inputs ran on base `2c90fef9` and the patched tree. The first
three cases exercise log handling. The fourth compares both the client
result and the number of dispatched calls.

| Input | Base | Patched |
| --- | --- | --- |
| A line of 500 ASCII characters | 500 characters | 500 characters, no loss field |
| 499 ASCII characters followed by an emoji, then 52 warnings | 50 lines, unmatched surrogate at the end of the first line, no loss counts | 50 lines, first line has 499 characters, 1 clipped and 3 dropped |
| One circular object and one BigInt logged separately | No lines and no explanation | No lines, 2 unserializable entries reported |
| Concurrent task and handover reads with a one-call budget | Two successes, two inner calls | One success, one limit rejection, one inner call |

The gateway reserves each slot before awaiting the handler. Completed
entries retain their start order and an outstanding entry has `pending: true`.
The budget applies to both `call` and `callProjected`. The client also tested
three mixed requests against two slots, with exactly two successful results.
This bounds admissions. It does not roll back an already started operation.

The optional `logLoss` field counts clipped lines, lines dropped after 50
and entries that failed JSON serialization. Content is redacted before
clipping. The error-path check throws after a 501-character error log
and verifies the clipped line and counters in the existing JSON hint.
No failed object or serialization exception is copied into the log.

### Repeat

From `console/`, run `node --import tsx tests/gateway-observability.test.ts`
and `node --import tsx tests/agent-ux-gateway.test.ts`. The first test uses
assertions for the fixed behavior, so the baseline fails those assertions.
The before/after numbers cover the synthetic cases above only.
