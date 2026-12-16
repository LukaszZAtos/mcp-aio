# Local usage learning (R54)

The console MCP server learns from its own use and reports where tokens are
wasted. Everything stays local in `AGENT_ENV_HOME`: nothing is sent to an
external service.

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
`tools/list` of the gateway profile stays unchanged: 4 meta-tools.

## Where tokens are wasted

The read-only tool `usage_learning_report` (group `traces`, profile `ops` and
`full`) and `GET /api/usage-learning` return the same report:

- the most expensive tools by result tokens, with calls, errors, average result
  tokens and last use,
- per-tool usage rows,
- `tool_search` queries with zero hits,
- catalog tools never called (gateway meta-tools excluded),
- search outcome totals and recent per-query outcomes,
- the learned ranking weight, decay half-life and pinned list.

The HTTP endpoint takes an optional `limit` query parameter (1–50, default 10)
and requires the `traces:read` scope.

## Environment variables

| Variable | Default | Meaning |
| --- | --- | --- |
| `AGENT_ENV_USAGE_LEARNING` | `1` | `0` turns counters, ranking and report off; no file is written. |
| `AGENT_ENV_USAGE_RANKING` | `1` | `0` keeps counters and the report, disables the ranking bonus and pins. |
| `AGENT_ENV_USAGE_LEARNING_FILE` | `$AGENT_ENV_HOME/usage-learning.json` | Local state file. |
| `AGENT_ENV_USAGE_LEARNING_TTL_MS` | `2592000000` (30 days) | Rows older than this are dropped. |
| `AGENT_ENV_USAGE_LEARNING_MAX_BYTES` | `262144` | Byte cap for the state file. |
| `AGENT_ENV_USAGE_RANKING_WEIGHT` | `4` | Small bonus/penalty weight; `0` disables the score change. |
| `AGENT_ENV_USAGE_RANKING_DECAY_MS` | `604800000` (7 days) | Half-life of the learned weights. |
| `AGENT_ENV_USAGE_PIN_LIMIT` | `5` | Maximum pinned tools in the gateway profile. |

## Proof

The R54 simulation (`scripts/usage-learning-sim.mts`) runs a stream of 200
`tool_search` queries in 10 chunks of 20 and 300 tool calls in a temporary
`AGENT_ENV_HOME`. Top-1 grows from 20.0% in chunk 1 to 90.0% in chunk 10 (78.5%
overall vs 0.0% without usage data), and control1–control8 and the hard set show
no drop. The report, stream construction and token estimate are in
[proof-agent-ux/usage-learning.md](proof-agent-ux/usage-learning.md) and
`proof-agent-ux/usage-learning.json`.

## Console route

The console route `?view=learning` (sidebar **Usage learning**, also found by
Ctrl/Cmd+K) shows the R54 proof report next to the live server state. The top
section is a simulation from
[proof-agent-ux/usage-learning.json](proof-agent-ux/usage-learning.json) and is
marked as report data, not live data: top-1 by 20-query chunks (20% -> 90%),
overall 78.5% vs 0% without learning, no drop on control1–control8 and hard.
The live section reads `GET /api/usage-learning` (read-only): the on/off switch
comes from `enabled`, the ranking/pinning line from `rankingEnabled`, then the
most used tools, never-used catalog tools, zero-hit queries and an estimated
wasted-token count (`missed top-1 × average tool_search result tokens`). An
empty state explains how to create the first records or run the simulation; it
is not an error. The report module is generated by
`npx tsx scripts/generate-usage-learning.mts` and guarded by
`tests/usage-learning-view.test.ts`.
