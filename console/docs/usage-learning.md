# Local usage learning (R54, R63, R69, R72, R127, R152)

The console MCP server learns from its own use and reports where tokens are
wasted. Everything stays local in `AGENT_ENV_HOME`: nothing is sent to an
external service. R54 counts calls, search outcomes and a ranking bonus; R63 adds
tool-to-tool transitions and small next-step hints; R69 counts failed calls and
adds short corrections for unknown names and invalid arguments; R72 keeps pairs,
boundary state and hint counters across process restarts.

## Counting

Every tool call is counted per tool: calls, errors, total and average result
tokens, and the last used timestamp. Every `tool_search` query is counted per
query class: whether the called tool was the top-1 result, another top-3 result,
a later hit, or was never called. A shown hit that is never called is recorded as
rejected. When the next search starts, an unresolved earlier search closes as
"never settled" instead of staying open forever.

Counters live in `$AGENT_ENV_HOME/usage-learning.json`, written atomically
(temp file + rename). The store is bounded: at most 400 tool rows, 200 query classes,
40 pending searches, 30 zero-hit queries and 50 recent queries, a TTL of 30 days
by default (older rows are dropped on read or write), and a 256 KB byte cap that
drops the least used rows first.

## Per-caller scope and ranking stability (R127)

`AGENT_ENV_USAGE_LEARNING_SCOPE=caller` keeps a separate ranking, pinned list and
`next_likely` transition state per caller token; the default `global` keeps the
single shared `usage-learning.json` and behaves exactly as before. Caller spaces
are stored in `usage-learning-callers.json` next to the base file (or
`<base>-callers.json` when `AGENT_ENV_USAGE_LEARNING_FILE` is set). The space key
is `sha256(tokenId)` (or `sha256(callerId)` when a token has no record id); the
raw token is never written to either file. The global file is still updated, so
a cold caller can fall back to the aggregate ranking.

Personal ranking requires 5 successful calls per tool by default
(`AGENT_ENV_USAGE_LEARNING_WARMUP_OBSERVATIONS`). Tools below that threshold
use the global boost. Until one eligible tool reaches the threshold, the caller
also sees the global pins. After that, only tools that independently reached
the threshold can occupy the caller's five personal pin slots. Failed calls
do not count toward the threshold. `AGENT_ENV_USAGE_LEARNING_MAX_CALLERS` caps the number of
spaces (default 32); adding a new space evicts the least recently used one. Each
space keeps the same 30-day TTL and 256 KB byte cap as the global file. The
gateway `tools/list` (five tools: four meta-tools plus `submit_feedback`, 2,533
measured tokens) and the prompt prefix are unchanged; only
`tool_search` ranking and `_meta.next_likely` use the caller state. Callers
without a token (for example local stdio) use the global state.

## Ranking from usage

`tool_search` adds a small decaying bonus to tools that were chosen after queries
of the same class, and a small penalty to tools that were shown in that class but
never called. The class comes from the action intent and the synonym clusters of
the content words, so paraphrases and languages share a class; no query id, exact
query string or tool name is part of the rule. With no usage data the bonus is
zero and the ranking is byte-for-byte the baseline.

The weight, decay half-life and TTL are configuration values (see the table
below); the learned weights are stored in the same local JSON file. The weight
is small (default 4 relative to relevance scores in the tens) and decays with a
7-day half-life. `AGENT_ENV_USAGE_RANKING=0` keeps counters and the report but
turns the ranking bonus off.

## Auto-pinning in the gateway profile

On the `gateway` profile, up to 5 pinned entries with the highest decayed usage
(`AGENT_ENV_USAGE_PIN_LIMIT`). A pinned tool that is a strong match (its score is
at least 70% of the best score) moves to the front of `tool_search` results in
usage order. Weak keyword overlap never displaces a clearly better tool. The
`tools/list` of the gateway profile stays unchanged: five tools (four
meta-tools plus `submit_feedback`, 2,533 measured tokens).

## Next-step hints from tool pairs (R63)

The same store counts transitions `previous tool -> next tool` in one task.
Nothing is a rule about a concrete tool name or query id: the pairs are learned
from successful calls only.

**Task boundary.** A pair is two consecutive successful calls at most 5 minutes
apart (default; `AGENT_ENV_USAGE_TASK_GAP_MS`), also across a process restart
(R72). An error clears the previous call and breaks the pair. Gateway meta-tools
(`tool_search`, `tool_describe`, `tool_dispatch`, `code_mode_exec`) are skipped
because nested dispatch calls are recorded as the real tools. Pair counts live
in the same `usage-learning.json` (same 30-day TTL, 7-day decay half-life, 256 KB
cap, at most 400 pair rows).

**When a hint is shown.** For the current tool, candidates are sorted by decayed
transition weight. A hint is attached only when the leading candidate has at
least 5 observations within the TTL (`AGENT_ENV_USAGE_HINT_MIN_OBSERVATIONS`) and
its decayed weight is at least 1.5x the next candidate
(`AGENT_ENV_USAGE_HINT_LEAD_RATIO`). At most two names are shown. The thresholds
are a trade-off: fewer hints on noisy pairs, and enough evidence before a hint
can steer the agent; the check is a prefix rule, so a candidate that fails stops
further names. The hint is:

```json
{ "next_likely": [{ "tool": "task_list", "p": 0.95, "n": 12 }] }
```

`p` is the decayed share from the current tool and `n` is the number of
observations. The field is returned as `_meta.next_likely` in the MCP tool
result. A first attempt put it in the JSON body and `structuredContent`, but a
client validates `structuredContent` against the declared `outputSchema` and
rejects extra properties, so the hint lives in `_meta`: the text body,
`structuredContent` and every schema stay byte-for-byte unchanged. Error
results, plain-text results, input requests and the other meta-tools keep their
shape; the gateway `tool_dispatch` forwards `_meta` from the inner tool. The
first result had to keep `tools/list` and `tool_search` ranking unchanged. The
field costs about 16 tokens per hinted result (measured in the proof below); `AGENT_ENV_USAGE_HINTS=0` keeps counters, transitions and the report but
stops attaching hints.

## Hints across process restarts (R72)

R63 already wrote pair rows to `usage-learning.json`, but the last successful
call and the pending hint lived only in process memory. R72 writes them to the
same file too: `lastSuccess`, `pendingHint`, `transitions` and `hintStats` use
only tool names, timestamps and counters. No argument text and no result is
stored. The file keeps the 30-day TTL, the 256 KB cap and the
`AGENT_ENV_USAGE_LEARNING=0` off switch.

**Time window and TTL choice.** Pair rows use the 30-day TTL, and the window
between two consecutive calls stays at 5 minutes (`AGENT_ENV_USAGE_TASK_GAP_MS`)
in the same process and across a restart. A pair is recorded after every
successful call (debounced atomic write; `close()` flushes), also when the two
calls are separated by a restart inside 5 minutes. A gap over 5 minutes starts a
new task, so distant tasks are never glued together. An error breaks the pair and
does not add a pair observation.

**Hint counters across restart.** `shown`, `followed`, `missed`, `expired` and
`estimatedStepsSaved` (derived from `followed`) are persisted in `hintStats`. A
hint shown before a restart is resolved by a call after the restart: followed,
missed or expired. Thresholds do not change: at least 5 observations within the
TTL, 1.5x decayed lead over the next candidate, and at most 2 tool names. Pairs
loaded from the file use the same hint rule as new pairs.

**Report source counts.** `transitions` has `sources` with `process`,
`persisted`, `mixed`, `processObservations` and `persistedObservations` counts.
Every pair row also has `source: "process" | "persisted" | "mixed"`,
`processCount` and `persistedCount`. Observations loaded from the file are
persisted; observations added in this process are process. A pair with both is
mixed. A new process reads everything from the file, so all old rows show as
persisted until it adds a new observation.

**Byte cap order.** When the 256 KB cap is reached, the store drops the oldest
pairs first and keeps the newest pairs.

## Learning from failed calls (R69)

The server helps fix the first failed call, without changing `tool_search` or
the ranking.

**Unknown tool name.** When `tool_dispatch` receives a name that is unknown,
unavailable or blocked, it returns at most 2 catalog names that are close by
edit distance. The distance is Damerau-Levenshtein, and the limit is
`max(1, min(3, floor(longest_name_length * 0.25)))`. A far name or a no-tool
request gets no name suggestion, so the hint does not point to a wrong tool.
The error still says to use `tool_search` and to check the profile or the Token
Policy Ceiling.

**Invalid arguments.** A validation error lists the fields to fix, the required
and missing fields, and the expected type from the schema. For a missing field,
a wrong type, or an unknown field that is close to a schema field, the hint gets
one short sentence: `Try: field_name: <type>.` The sentence names only schema
fields and types, never a caller value.

**Failure counters.** Failed calls are counted in the same
`$AGENT_ENV_HOME/usage-learning.json` file with the same 30-day TTL, 256 KB cap
and `AGENT_ENV_USAGE_LEARNING=0` off switch. Each failed call has one kind:
`unknown_tool`, `invalid_arguments`, `missing_field` or `wrong_type`, and a pair
of that kind with the tool name (or `tool_search` plus its keyword query class
for a `tool_search` error). No argument text, no raw query and no user value is
stored. The store keeps counters per kind (`failureByKind`), per tool
(`failureByTool`) and per pair (`failurePairs`), plus all-time totals
(`failureTotal`, `failureHintedTotal`). Pair rows follow the TTL; the all-time
totals do not expire.

**Report.** `usage_learning_report` and `GET /api/usage-learning` include a
`failures` section:

- `total` - all failed calls ever counted.
- `inTtl` - failed calls whose pair row is inside the 30-day TTL.
- `withHint` - failures in the TTL that got a correction hint; `withHintTotal`
  is the all-time count.
- `byKind` - counts for `unknown_tool`, `invalid_arguments`, `missing_field`
  and `wrong_type`.
- `byTool` - counters per tool (top `limit` rows, with counts and hint counts).
- `pairs` - top pairs `{ kind, tool, queryClass, count, hinted, lastSeen }`.
- `example` - the most frequent pair with a short English `description`.

The report has no user names, no raw arguments and no raw queries.

## Search cost measurement and `next_step` (R152)

The gateway profile saves schemas, but an agent that calls `tool_search` several
times without `tool_dispatch` pays for each query and each result. R152 measures
that cost in the same local store, without a new tool and without storing query
text in the new counters.

**Anonymous per-session/window counters.** `usage-learning.json` has a bounded
`searchWindows` map (at most 64 windows, same 30-day TTL and 256 KB byte cap as
the rest of the store). The key is `sha256(sessionId).slice(0, 16)` (or
`anonymous` when no session id is available); the raw session id is never
stored. Each window keeps only numbers:

- `searchCalls`, `describeCalls`, `dispatchCalls` and `dispatchSuccesses`,
- `searchTokens` (result tokens of `tool_search` calls),
- `schemaSavedTokens` (estimated schema tokens saved by the gateway profile over
the fixed `coding` profile, from the measured profile snapshot
`MEASURED_SCHEMA_TOKENS.coding - MEASURED_SCHEMA_TOKENS.gateway`),
- `hintShown` and `lastSeen`.

No query text, no tool-name rule and no result content is stored in
`searchWindows`. The existing R54 query outcome fields are unchanged.

**Numeric `next_step` hint.** After a successful `tool_search`, the server adds
one short string in the MCP result metadata `_meta.next_step` when the numbers
cross the threshold in that session window:

- at least 3 `tool_search` calls and no successful `tool_dispatch`
  (`AGENT_ENV_USAGE_SEARCH_HINT_MIN_CALLS`, default `3`), or
- `searchTokens > schemaSavedTokens * ratio`
  (`AGENT_ENV_USAGE_SEARCH_HINT_TOKEN_RATIO`, default `1`).

The string names the numeric reason and suggests a fixed profile
(`?profile=coding` or `?profile=minimal`) or `tool_describe` instead of another
`tool_search`. The threshold depends only on numbers: there are no rules based
on tool id, query text or tool name. The text body, `structuredContent`,
result order and `tools/list` stay unchanged. `AGENT_ENV_USAGE_SEARCH_HINT=0`
keeps the counters but stops the hint; `AGENT_ENV_USAGE_LEARNING=0` turns both
the measurement and the hint off.

**Reports.** `usage_learning_report` and `GET /api/usage-learning` include a
`searchOverhead` block with aggregate and per-window numbers: `searchCalls`,
`describeCalls`, `dispatchCalls`, `dispatchSuccesses`, `searchTokens`,
`schemaSavedTokens`, `overheadRatio`, `searchTokensPctOfSaved`,
`dispatchSuccessPct`, `hintShown` and the `threshold` values. The block has
`measurementOnly: true` and a `note` that says it is a measurement, not ranking
input. `token_savings_report` includes the same measurement computed from the
trace (`searchOverhead`), with counts, tokens, ratios and percentages. Neither
report block changes `tool_search` ranking or `tools/list`.

## Where tokens are wasted

The read-only tool `usage_learning_report` (group `traces`, profile `ops` and
`full`) and `GET /api/usage-learning` return the same report:

- the most expensive tools by result tokens, with calls, errors, average result
  tokens and last use,
- per-tool usage rows,
- `tool_search` queries with zero hits,
- catalog tools never called (gateway meta-tools excluded),
- search outcome totals and recent per-query outcomes,
- the learned ranking weight, decay half-life and pinned list,
- the top `tool -> next tool` transitions with observations, weight and share,
- hint statistics: shown, followed, missed, expired, followed rate and
  `estimatedStepsSaved` (upper bound: one followed hint is assumed to replace one
  wrong step; the controlled simulation measures the actual difference).

The HTTP endpoint takes an optional `limit` query parameter (1–50, default 10)
and requires the `traces:read` and `admin` scopes (operator session or a token
with `admin`); a token without `admin` gets 403.

## Environment variables

| Variable | Default | Meaning |
| --- | --- | --- |
| `AGENT_ENV_USAGE_LEARNING` | `1` | `0` turns counters, ranking and report off; no file is written. |
| `AGENT_ENV_USAGE_RANKING` | `1` | `0` keeps counters and the report, disables the ranking bonus and pins. |
| `AGENT_ENV_USAGE_LEARNING_FILE` | `$AGENT_ENV_HOME/usage-learning.json` | Local state file; caller spaces use `<base>-callers.json`. |
| `AGENT_ENV_USAGE_LEARNING_SCOPE` | `global` | `global` keeps one shared ranking; `caller` isolates ranking and hints per `sha256(tokenId)`. |
| `AGENT_ENV_USAGE_LEARNING_WARMUP_OBSERVATIONS` | `5` | Calls of one tool in a caller space before it ranks on its own; below it the global ranking is used. |
| `AGENT_ENV_USAGE_LEARNING_MAX_CALLERS` | `32` | Maximum caller spaces; the least recently used space is dropped. |
| `AGENT_ENV_USAGE_LEARNING_TTL_MS` | `2592000000` (30 days) | Rows older than this are dropped. |
| `AGENT_ENV_USAGE_LEARNING_MAX_BYTES` | `262144` | Byte cap for the state file and for each caller space. |
| `AGENT_ENV_USAGE_RANKING_WEIGHT` | `4` | Small bonus/penalty weight; `0` disables the score change. |
| `AGENT_ENV_USAGE_RANKING_DECAY_MS` | `604800000` (7 days) | Half-life of the learned weights. |
| `AGENT_ENV_USAGE_PIN_LIMIT` | `5` | Maximum pinned tools in the gateway profile. |
| `AGENT_ENV_USAGE_HINTS` | `1` | `0` keeps transition counters and the report, stops attaching `next_likely`. |
| `AGENT_ENV_USAGE_HINT_MIN_OBSERVATIONS` | `5` | Minimum observations for a hinted pair. |
| `AGENT_ENV_USAGE_HINT_LEAD_RATIO` | `1.5` | The leading pair must be this many times stronger than the next one. |
| `AGENT_ENV_USAGE_TASK_GAP_MS` | `300000` (5 minutes) | Calls farther apart start a new task. |
| `AGENT_ENV_USAGE_SEARCH_HINT` | `1` | `0` keeps search-cost counters, stops `_meta.next_step`. |
| `AGENT_ENV_USAGE_SEARCH_HINT_MIN_CALLS` | `3` | `tool_search` calls without a successful `tool_dispatch` before `next_step`. |
| `AGENT_ENV_USAGE_SEARCH_HINT_TOKEN_RATIO` | `1` | Hint when `searchTokens > schemaSavedTokens * ratio`. |

## Proof

The R54 simulation (`scripts/usage-learning-sim.mts`) runs a stream of 200
`tool_search` queries in 10 chunks of 20 and 300 tool calls in a temporary
`AGENT_ENV_HOME`. Top-1 grows from 20.0% in chunk 1 to 90.0% in chunk 10 (78.5%
overall vs 0.0% without usage data), and control1–control8 and the hard set show
no drop. The report, stream construction and token estimate are in
[proof-agent-ux/usage-learning.md](proof-agent-ux/usage-learning.md) and
`proof-agent-ux/usage-learning.json`.

## R63 next-step proof

The R63 simulation (`scripts/next-step-sim.mts`) runs 200 evaluation tasks in a
temporary `AGENT_ENV_HOME`: 200 `tool_search` queries and 800 successful tool
calls in four-step workflows, after 72 warmup tasks. Both runs use the same
seeded guess model (50% correct next tool without a hint); the hint run follows
a shown hint and pays its tokens. Wrong next steps fall from 278 to 39 (-239,
86.0%). Wrong-step tokens fall from 132884 to 18642; hint overhead is 9209
tokens; total task tokens fall from 301884 to 196851, a net saving of 105033
tokens (34.8%). The report from the same store shows 47 learned pairs, 565
hints shown, 508 followed and 57 expired at task gaps, with
`estimatedStepsSaved` 508 as an upper bound. Control1-control10, the hard set and
the scale benchmark (x1/x3/x5) show no drop; the simulation records only the R63
state for that ranking check, because R63 adds no ranking input (R54 proved the
ranking bonus separately). Details are in
[proof-agent-ux/next-step.md](proof-agent-ux/next-step.md) and
`proof-agent-ux/next-step.json`.

## R69 failure-learning proof

The R69 simulation (`scripts/failure-learning-sim.mts`) runs 200 tasks in a
temporary `AGENT_ENV_HOME`: 50 unknown tool-name typos, 50 missing required
fields, 50 wrong field names (a close typo that leaves a required field missing)
and 50 wrong value types. Both runs use the same seeded guess model (50% correct
when no helpful hint exists). Failed calls fall from 297 to 200 (-97, 32.7%),
including the 200 injected first failures. Total task tokens fall from 95314 to
43809: hint overhead is 3009 tokens and the net saving is 51505 tokens (54.0%).
Model step time falls from 215060 ms to 120000 ms (-95060 ms, 44.2%), average
1075 ms -> 600 ms per task. Hints are shown on all 200 tasks: 200 helpful, 0
misleading, 0 missed. 40 consumer no-tool requests get 0 false tool-name
suggestions, so the misleading share is 0.0%, below the 10% rule. Control1-control10,
the hard set and the scale benchmark match the R63 proof values with no drop.
Details are in
[proof-agent-ux/failure-learning.md](proof-agent-ux/failure-learning.md) and
`proof-agent-ux/failure-learning.json`.

## R72 next-step restart proof

The R72 simulation (`scripts/next-step-restart-sim.mts`) runs 200 evaluation
tasks in 4 processes (50 tasks per process; a new store per process on the same
`usage-learning.json`) and 72 warmup tasks in 4 processes. Wrong next steps fall
from 286 to 9 (-277, 96.9%). Wrong-step tokens fall from 136708 to 4302; hint
overhead is 10517 tokens; total task tokens fall from 304908 to 183019, a net
saving of 121889 tokens (40.0%). Hints: 644 shown, 569 followed (helpful), 0
misleading and 0 missed; misleading share 0.0%, below the 10% rule. The final
process report has 48 pairs: source process 0, persisted 1, mixed 47; the fresh
process after all restarts reads all 48 pairs as persisted and keeps the hint
counters (shown 644, followed 569, expired 75, estimatedStepsSaved 569).
Control1-control10, hard and scale match the current committed proof values
(control.json, hard.json, scale.json) with no drop.
Details are in
[proof-agent-ux/next-step-restart.md](proof-agent-ux/next-step-restart.md) and
`proof-agent-ux/next-step-restart.json`.

## Console route

The console route `?view=learning` (sidebar **Usage learning**, also found by
Ctrl/Cmd+K) shows the R54 proof report next to the live server state. The top
section is a simulation from
[proof-agent-ux/usage-learning.json](proof-agent-ux/usage-learning.json) and is
marked with the **Report simulation** badge, not live data: top-1 by 20-query
chunks (20% -> 90%), overall 78.5% vs 0% without learning, no drop on
control1–control8 and hard. The live section reads `GET /api/usage-learning`
(read-only) and is marked with the separate **Server data** badge: the on/off
switch comes from `enabled`, the ranking/pinning line from `rankingEnabled`,
then the R63 **Next-tool hint** section with the optional `transitions` block
(pair list `from → to` with observations, and hint statistics: shown, followed,
missed, expired, effectiveness as a percent and estimated steps saved), the R69
**Failed calls** section with the optional `failures` block (all-time and TTL
totals, hinted counts and share, counts by error kind and by tool, the top
failure pairs with kind, tool, query class, call count and hinted count, and
the English example description), followed by the most used tools, never-used
catalog tools, zero-hit queries and an estimated wasted-token count (`missed
top-1 × average tool_search result tokens`). Both transition and failure pair
rows are cards with wrapping tool names, so the route reads at 375 px and in
dark themes without horizontal scroll. When `transitions` or `failures` is
missing (an older API), null or zero, the section shows a human empty state
instead of an error. With `AGENT_ENV_USAGE_LEARNING=0`, both sections show the
disabled state like the rest of the view; with `AGENT_ENV_USAGE_HINTS=0` they
note that hints are off while pairs and failures are still counted. The console
types keep `transitions` and `failures` optional and read them defensively
(invalid entries are skipped, numbers are clamped, pairs and tools are limited
to 20). The report module is generated by
`npx tsx scripts/generate-usage-learning.mts` and guarded by
`tests/usage-learning-view.test.ts`.
