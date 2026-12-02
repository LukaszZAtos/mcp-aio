# Context budget: measuring and reducing token use

A context window is the scarcest resource an agent spends. Every tool result is paid for again on every later turn, so a 20 000-token file read is not one expensive call — it is expensive for the rest of the session. This server measures what it returns, keeps the measurement in the trace log, and turns the recorded history into advice for the next calls.

Nothing is guessed about the model: the numbers describe the text the server actually sent.

## What is measured

The tracing wrapper around every tool call records two fields on the trace event:

| Field | Meaning |
| --- | --- |
| `outputChars` | characters of text in the tool result |
| `tokens` | estimated tokens: `ceil(outputChars / 4)` |

Four characters per token is a reasonable average for English, code and JSON. Dense JSON with short keys is heavier, so treat the estimate as a lower bound within roughly 10–25%. Use it to compare calls and spot waste, not for billing.

Only tool results are counted. System prompts, the conversation history, images returned as attachments and the model's own reasoning are invisible to the server.

Every tool result is already compact JSON — no indentation whitespace — which removes a few percent of tokens from every JSON response compared with pretty-printing.

## Seeing the numbers

`trace_analyze` now reports tokens alongside latency:

```json
{
  "totals": {"calls": 42, "tokens": 38600, "averageTokens": 919, "errorTokens": 310},
  "tools": [
    {"tool": "fs_read", "calls": 6, "tokens": 24100, "averageTokens": 4017, "outputChars": 96400},
    {"tool": "memory_set", "calls": 4, "tokens": 900, "averageTokens": 225}
  ],
  "expensive": [{"tool": "fs_read", "tokens": 19800, "chars": 79200, "ts": "..."}],
  "duplicates": [{"tool": "memory_get", "args": "{\"key\":\"project/stack\"}", "count": 3, "tokens": 700, "saving": 466}],
  "insights": [
    "~38600 estimated output tokens (avg 919 per call).",
    "fs_read accounts for 62% of them: 24100 tokens over 6 calls.",
    "3 calls repeated identical arguments; reusing the first answer would have saved ~466 tokens."
  ]
}
```

The dashboard's **Analysis** tab shows a token column per tool, a "Token-heavy calls" table and a token KPI; **Overview** shows the total next to the API-token count.

## `usage_report`: advice from your own history

`usage_report` aggregates one session (this one by default) and answers "what should I do differently?":

```json
{
  "session_id": "s_mx6inl_9a1b2c",
  "budget_tokens": 25000
}
```

```json
{
  "scope": {"sessionId": "s_mx6inl_9a1b2c", "agent": "planner", "windowEvents": 57},
  "usage": {"calls": 42, "tokens": 38600, "chars": 154400, "averageTokensPerCall": 919},
  "budget": {"limit": 25000, "used": 38600, "remaining": 0, "usedPct": 154.4, "status": "over"},
  "trend": {"otherSessions": 3, "medianTokens": 12400, "ratio": 3.1},
  "byTool": [{"tool": "fs_read", "calls": 6, "tokens": 24100, "averageTokens": 4017, "sharePct": 62.4}],
  "heaviest": [{"tool": "fs_read", "tokens": 19800, "chars": 79200, "ts": "..."}],
  "duplicates": [{"tool": "memory_get", "args": "{\"key\":\"project/stack\"}", "count": 3, "tokens": 700, "saving": 466}],
  "advice": [
    "Over budget by ~13600 tokens: stop broad reads, write the handover now, and continue in a fresh session from that handover.",
    "3 calls repeated identical arguments; keep the first answer (memory_set is free to read back) and reuse it instead of calling again — about 466 tokens saved.",
    "fs_read averages ~4017 tokens per call: find the section with fs_grep, then fs_read with offset/limit instead of the whole file."
  ]
}
```

The advice is computed from the measured window, not from a fixed checklist, so it changes as the agent's habits change. The rules:

| Signal | Advice |
| --- | --- |
| Repeated identical `tool` + args | Keep the first answer (a note is cheaper to re-read) or reuse it |
| `fs_read` averaging > 1200 tokens | Locate with `fs_grep`, then read with `offset`/`limit` |
| `fs_grep` averaging > 800 tokens | Narrow the path/glob and lower `max_results` |
| `trace_query` > 1200 or `trace_analyze` > 1500 | Lower `limit`; use `trace_analyze` for aggregates |
| `memory_search`/`memory_list` > 700 | Narrow the query/tags/author, lower `limit` |
| `browser_open` > 1500 | Read the page source for one value instead of the rendered text |
| Tokens spent on failed calls | Check arguments before an expensive call |
| One tool > 50% of output | Shrink that tool first |
| Over the budget | Stop broad reads, write a handover, continue in a fresh session |

A session with no waste gets a single sentence saying so rather than invented advice.

## Working with a budget

1. **Set a budget at the start of a long task** — `usage_report {budget_tokens: 40000}`. The `budget` block shows `used`, `remaining`, `usedPct` and `status`: `ok`, `watch` at 80%, `over` above the limit.
2. **Check after a burst of large reads.** One `fs_read` of a generated file can be most of the session's spend.
3. **Check before the handover.** A handover that summarises state replaces replaying the session; the next agent starts from the note, not the transcript.
4. **Act on `duplicates` and `heaviest` first** — they are the largest, most mechanical savings.

## Techniques that actually reduce tokens

- **Find, then read.** `fs_grep` for the symbol, then `fs_read` with `offset`/`limit`, instead of reading the whole file. Line numbers come back from both.
- **Use the lower limits.** `trace_query`, `memory_search`, `memory_list`, `fs_list` and `fs_grep` all take a limit; the default is generous, not minimal.
- **Write a note instead of re-reading.** A decision captured with `memory_set` costs one short read later; re-reading the file that produced it costs the file.
- **Turn procedures into skills.** `skill_read` returns the steps, not the transcript of deriving them.
- **Summarise before the context fills.** `handover_save` with done/next/blockers is the cheapest continuation mechanism the server has.
- **Do not repeat identical calls** — the model already has the answer in context; the trace now flags it when it happens anyway.
- **Prefer `trace_analyze` over `trace_query`** when the question is "what is slow/failing/expensive", not "what exactly ran".
- **Screenshots are not free either.** A PNG is billed as image tokens by the model; take one when layout matters, not to read text that `browser_open` already returns.

## Limits

- The estimate is characters divided by four; it does not run the caller's tokenizer.
- Only tool output is measured; the system prompt, history and images are outside the server's view.
- `chars` counts text blocks only; a screenshot's image tokens are not included.
- Trace retention applies: with the default 5000 events, old measurements eventually leave the window.
- The report is read-only and per-session by default; pass `session_id` to inspect another agent's session, e.g. after a handover.
