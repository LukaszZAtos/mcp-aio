# Context cost model with prompt cache (R270 / T65)

**Date:** 2026-12-22. **Version:** 0.1.75; 388 tools in 52 groups, 88 test
suites, 7 client profiles, 20 hosts. **Scope:** a dated cost addendum only. It
does not change any measured table, threshold, frozen set, ranking, harness
number, tool or code. The T55 table in
`console/docs/proof/r258-t55-prompt-cache.md` and the T56 fields in
`console/docs/tool-search-quality.md` stay exactly as measured; this page
re-prices their token counts under stated cache assumptions and shows the
multi-step task view from the R14 task-cost evaluation.

## 1. Assumptions

Every USD number on this page is a product of a token count and a price below.
None is a provider quote or a bill.

| Assumption | Value | Note |
| --- | ---: | --- |
| Base input price | $2.00 per 1M input tokens | Same input basis as the T55 table (linear view). |
| Output price | $8.00 per 1M output tokens | Assumed 4x input; not part of the T55 table, which has no output tokens. |
| Cache write price | $2.50 per 1M tokens (1.25 x input) | Assumed write multiplier. |
| Cache read price | $0.20 per 1M tokens (0.10 x input) | Assumed read multiplier. |
| Cache scope | One schema prefix per session | The `tools/list` payload is written on the first model call and read on later calls of the same session. |
| Cache lifetime | All calls of the task inside one cache window | No eviction and no TTL expiry inside the session; a real provider may expire the prefix. |
| Prefix stability | Byte-identical `tools/list` and tie order | Precondition proved by R258 / T55 (`console/docs/proof/r258-t55-prompt-cache.md`); a changed prefix turns a read into a write. |
| Non-schema input | Priced uncached at $2.00 per 1M | Tool arguments and any other input tokens. |
| Output tokens | Priced at $8.00 per 1M, never cached | Every model call pays full output price. |

Formulas used everywhere below (`tokens` per 1M, `USD`):

- `usd(tokens, price) = tokens / 1,000,000 x price`
- Schema in a session with `N` model calls and a stable prefix:
  `schema_cost_linear = schema x N x $2.00 / 1M`
  `schema_cost_cache = schema x (1.25 + 0.10 x (N - 1)) x $2.00 / 1M`
  `schema_cost_no_hit = schema x N x 1.25 x $2.00 / 1M` (every call rewrites the prefix)
- Saving: `1 - (1.15 + 0.10 x N) / N` when every call after the first hits.
- Break-even hit rate `h` for the calls after the first (schema cost equal to
  linear): `h = 0.25 x N / (1.15 x (N - 1))`.

## 2. T55 schema table re-priced with cache

Token counts are the measured current values (`full = 191,482`, `gateway = 2,554`).
The first row re-prices one schema load without cache. Per 1,000 sessions:

| View | Assumption | full schema USD | gateway schema USD |
| --- | --- | ---: | ---: |
| Linear (one schema load) | One schema load, no cache, $2.00/M | $382.96 | $5.11 |
| Write once | One call, schema written at $2.50/M | $478.71 | $6.39 |
| Cached, N = 10 calls | Write first call, read 9 calls | $823.37 | $10.98 |
| Cached, N = 20 calls | Write first call, read 19 calls | $1,206.34 | $16.09 |
| Cached, N = 50 calls | Write first call, read 49 calls | $2,355.23 | $31.41 |
| No cache hit, N = 10 calls | Every call writes at 1.25 x | $4,787.05 | $63.85 |

Worked examples:

- Linear, full: `191,482 x 2.00 / 1,000,000 x 1,000 = $382.964 -> $382.96`; gateway:
  `2,554 x 2.00 / 1,000,000 x 1,000 = $5.108 -> $5.11`. Same as T55.
- Write once, full: `191,482 x 2.50 / 1,000,000 x 1,000 = $478.705 -> $478.71`;
  gateway: `2,554 x 2.50 / 1,000,000 x 1,000 = $6.3850 -> $6.39`.
- Cached N = 10, full: factor `1.25 + 0.10 x 9 = 2.15`;
  `191,482 x 2.15 x 2.00 / 1,000,000 x 1,000 = $823.3726 -> $823.37`.
  Linear N = 10 full is `191,482 x 10 x 2.00 / 1,000,000 x 1,000 = $3,829.64`;
  saving `1 - 2.15 / 10 = 78.50%`. Gateway N = 10:
  `2,554 x 2.15 x 2.00 / 1,000,000 x 1,000 = $10.9822 -> $10.98` (linear
  $51.08, same 78.50%).
- Cached N = 20, full: factor `1.25 + 0.10 x 19 = 3.15`;
  `191,482 x 3.15 x 2.00 / 1,000,000 x 1,000 = $1,206.3366 -> $1,206.34`
  (linear $7,659.28, saving 84.25%); gateway
  `2,554 x 3.15 x 2.00 / 1,000,000 x 1,000 = $16.0902 -> $16.09` (linear
  $102.16).
- Cached N = 50, full: factor `1.25 + 0.10 x 49 = 6.15`;
  `191,482 x 6.15 x 2.00 / 1,000,000 x 1,000 = $2,355.2286 -> $2,355.23`
  (linear $19,148.20, saving 87.70%); gateway
  `2,554 x 6.15 x 2.00 / 1,000,000 x 1,000 = $31.4142 -> $31.41` (linear
  $255.40).
- No cache hit, N = 10, full: `191,482 x 10 x 2.50 / 1,000,000 x 1,000 =
  $4,787.05 -> $4,787.05`; gateway `2,554 x 10 x 2.50 / 1,000,000 x 1,000 = $63.85 ->
  $63.85`.
- Break-even hit rate after the first call: `h = 0.25 x N / (1.15 x (N - 1))`
  gives 43.5% for 2 calls, 24.8% for 8 calls and 22.9% for 20 calls. When the
  hit rate is lower than that, the cache write premium costs more than the
  cache saves.

The gap between gateway and full stays the schema difference of T55; the cache
multipliers rescale both sides and do not change which profile is cheaper.

## 3. Multi-step session view (R14 task-cost eval: gateway / coding / full)

The R14 script `console/scripts/task-cost-eval.mts` runs five realistic tasks
(6-12 logical steps each) under the real server in three profiles. The original
R14 measurement (`o200k_base` on raw HTTP/JSON-RPC bodies) published only the
average total tokens per task, quoted here unchanged from
`console/docs/proof-agent-ux/tasks.md`: **gateway 58,355; coding 159,118; full
1,353,728**. R14 did not store a per-call schema/argument/output split, so the
priced view below uses the current measured re-run of the same five tasks with
the same session ids (`r14-*`) and the server trace tokenizer (`r50k_base`):
per-task average total tokens gateway 62,031.4, coding 173,040.2, full
1,587,704.4. No table, set or harness value is changed; the R14 and R15
numbers are cited as measured. The R15 table below quotes the measured run
recorded before R461. Since the R461 namespace fix in `memory_set`, the task-cost
eval passes all 15 profile/task rows on the same shared server store: its
profile-prefixed keys isolate duplicate and contradiction checks, and the check
still fails when a profile's own key is not created. The current passing run is
recorded in `console/docs/proof/task-cost-memory-profiles.md`.

Inputs per task, averaged over the five tasks (current trace run; schema tokens
per call: gateway 2,554, coding 20,759, full 191,482):

| Profile | Model calls (per task) | Avg calls | Avg input tokens | of which schema | of which arguments | Avg output tokens |
| --- | --- | ---: | ---: | ---: | ---: | ---: |
| gateway | 22, 22, 18, 20, 17 | 19.8 | 50,569.0 | 50,569.2 | -0.2 | 11,462.4 |
| coding | 8, 8, 8, 8, 9 | 8.2 | 169,142.8 | 170,223.8 | -1,081.0 | 3,897.4 |
| full | 8, 8, 8, 8, 9 | 8.2 | 1,583,709.4 | 1,570,152.4 | 13,557.0 | 3,995.0 |

Per task `i` with `N_i` calls, schema `S`, arguments `A_i = input_i - N_i x S`
and output `O_i` (USD):

- `linear_i = input_i / 1M x 2.00 + O_i / 1M x 8.00`
- `cache_i(h) = S x (1.25 + (N_i - 1) x (1.25 x (1 - h) + 0.10 x h)) / 1M x 2.00
  + A_i / 1M x 2.00 + O_i / 1M x 8.00`

Average USD per task (mean of the five tasks):

| Profile | Linear, no cache | Cache, 100% hits | Cache, 50% hits | Cache, 0% hits (all writes) |
| --- | ---: | ---: | ---: | ---: |
| gateway | $0.1928 | $0.1077 | $0.1629 | $0.2181 |
| coding | $0.3695 | $0.1108 | $0.2827 | $0.4546 |
| full | $3.1994 | $0.8135 | $2.3990 | $3.9845 |

`h` is the share of calls after the first that read the cached prefix. Saving
at 100% hits against linear, average per task: gateway 44.16%, coding 70.01%,
full 74.57%. Per 1,000 tasks: gateway $192.84 linear vs $107.69 cached; coding
$369.46 vs $110.81; full $3,199.38 vs $813.51.

Worked example (gateway task average): schema across calls
`2,554 x (1.25 + 0.10 x 18.8) = 2,554 x 3.13 = 7,994.02` tokens at $2.00/M =
`$0.015988`; arguments `-0.2` tokens at $2.00/M = `$0.000000`; output
`11,462.4` tokens at $8.00/M = `$0.091699`; total `$0.107687 -> $0.1077`.
Linear: `50,569 x 2.00 / 1M = $0.101138` plus `$0.091699` = `$0.192837 ->
$0.1928`. Full task average, 100% hits: schema
`191,482 x (1.25 + 0.10 x 7.2) = 191,482 x 1.97 = 377,219.54` tokens at
$2.00/M = `$0.754439`; arguments `13,557.0` tokens = `$0.027114`; output
`3,995.0` tokens at $8.00/M = `$0.031960`; total `$0.813513 -> $0.8135`.
Linear: `1,583,709.4 x 2.00 / 1M = $3.167419` plus `$0.031960` =
`$3.199379 -> $3.1994`.

The multi-step view is dominated by the schema: the per-call schema is
81.5% of all gateway tokens, 98.4% of coding tokens and 98.9% of full tokens
in this run. That is why caching changes a full-profile session much more than
a gateway session in absolute dollars, and why a gateway session already
starts 16.5x cheaper per task than full even at linear prices
(`$0.1928` vs `$3.1994`).

## 4. Carried history sensitivity (R282 / T74)

The T65 numbers above count the schema, tool arguments and output only. A real
host also resends the conversation history on each call. This section adds
that term under stated assumptions. It does not change T55, T56 or the T65
numbers above.

Assumptions:

- Full profile, one session with `N = 10` model calls, schema `191,482`
  tokens, cache multipliers 1.25x write and 0.10x read, $2.00/M input.
- History is a cacheable prefix: a block is written once (1.25x) when it first
  appears and read (0.10x) on each later call that reuses it.
- Growing history: every call adds `g` tokens; call `i` carries `(i - 1) x g`
  tokens of earlier history. With `g = 42,800` (Field Logic median starting
  context) the average carried history is `9 x 42,800 / 2 = 192,600` tokens,
  close to the Field Logic average carried context of 193,300 tokens. History
  cost per session is
  `g x 2.00 / 1M x sum over i = 2..N of (1.25 + 0.10 x (N - i))`; for `N = 10`
  the sum is `9 x 1.25 + 36 x 0.10 = 14.85`.
- Flat history: every call resends the same `H` tokens; the cache factor is
  then the schema factor `1.25 + 0.10 x 9 = 2.15`.

Per 1,000 sessions, full profile, N = 10 calls:

| History assumption | Schema USD | History USD (cached) | Total cached USD | Linear total USD (no cache) |
| --- | ---: | ---: | ---: | ---: |
| None (T65 section 2) | $823.37 | $0.00 | $823.37 | $3,829.64 |
| Growing, g = 42,800 per call | $823.37 | $1,271.16 | $2,094.53 | $7,681.64 |
| Flat 150,000 tokens per call | $823.37 | $645.00 | $1,468.37 | $6,829.64 |
| Flat 193,300 tokens per call | $823.37 | $831.19 | $1,654.56 | $7,695.64 |

The schema USD stays `$823.37` in every row: the T65 schema cost does not
change when history grows. What changes is its share of the cached session:
100% with no history, 39.3% with growing history, 56.1% with flat 150,000 and
49.8% with flat 193,300. Cache saving against the linear total is 78.5% with
no history and 72.7% with growing history (history adds more uncached-prefix
writes relative to the model calls). A schema-only view therefore overstates
the relative weight of the schema in a long session, while the absolute
dollars above are a lower bound because they still omit system prompts,
retrieval, user messages and tool-response text.

Evidence cited:

- **Field Logic (2026-12-17)**: 916 transcripts, 711 sessions, 57,451 requests
  and 11.6B tokens; 11.1B tokens were re-read context; median starting context
  42,800 tokens, average carried context 193,300 tokens, and 37% of sessions
  above 150K tokens. The 150,000 and 193,300 rows are anchored on these
  numbers.
- **TokenBill (2026-12-18)**: eight official servers measured 489-17,161 tokens
  per request (Notion 17,161); prompt caching cut the assumed monthly cost by
  about 89%. Request payloads can exceed the schema alone, so the cache terms
  matter even for small servers.
- **Parasail (2026-12-16)**: 78% cache coverage, but two prefix-changing calls
  caused 52% of uncached input. A growing history changes the prefix on every
  call, so the formula above prices each new block as a 1.25x write.

T56 stays linear until D13: `console/scripts/real-model-eval.mts` prices
measured input and output at operator prices with no cache or history term.
When D13 is answered and a real-model run exists, those fields get their first
measured prices and this section can be re-evaluated.

## 5. Live prefix check (R290 / T79)

Measured 2026-12-22 on version 0.1.75 with the internal script
`console/scripts/context-cost-check.mts --live` (not an MCP tool). The script
starts the console app in-process on a local port with a temporary home, reads
`tools/list` twice per profile in one instance and once more after a fresh
restart, and requires byte-identical results. Prefix tokens are counted with
the trace tokenizer (`gpt-tokenizer` r50k_base 4.1.2) on
`JSON.stringify({tools})`, the tool-list prefix the model sees.

| Profile | Entries | Prefix bytes | Measured schema tokens | README table | Diff | Snapshot-style ceil(chars/4) estimate | tool-discovery.md estimate |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| gateway | 5 | 9,090 | 2,554 | 2,554 | 0 | 1,876 | 1,876 |
| minimal | 21 | 41,165 | 11,655 | 11,655 | 0 | 8,603 | — |
| coding | 40 | 72,752 | 20,759 | 20,759 | 0 | 14,993 | — |
| orchestrator | 58 | 119,304 | 33,847 | 33,847 | 0 | 25,187 | — |
| research | 181 | 310,335 | 88,339 | 88,339 | 0 | 63,294 | — |
| ops | 229 | 394,149 | 112,443 | 112,443 | 0 | 80,359 | — |
| full | 388 | 669,110 | 191,482 | 191,482 | 0 | 136,493 | 136,493 |

All 7 profiles returned identical bytes on repeat calls and after restart. The
measured tokens match the README profile table exactly on every profile. The
snapshot-style estimate (`ceil(chars / 4)` over the normalized, name-sorted
list) is 1,876 for gateway and 136,493 for full. The R290 run found 1,744 and
133,135 in the generated `console/docs/tool-discovery.md` cost table (+7.6%
and +1.0%); the current evaluation regenerated that file, so it now shows the
same 1,876 and 136,493 (diff 0). The script keeps the ±10% tolerance
for this estimator so a future snapshot drift is reported and a real
regression fails.

Tolerances stated by the script and enforced by its exit code:

- Measured r50k tokens against the README profile table: plus or minus 1 token,
  and the entry count must match exactly.
- Snapshot-style estimate against `console/docs/tool-discovery.md` (gateway and
  full): plus or minus 10%, so an estimator or snapshot drift is visible but a
  real regression fails.
- Prefix bytes must be identical across repeat calls and across a restart.

Prefix stability: the script hashes the ordered tool-name and schema prefix of
each profile (SHA-256 over `JSON.stringify(tools)` in server order). The
expected hashes, byte counts and token counts live in
`console/scripts/context-cost-prefix-hashes.json`. `--live` fails when a hash
changes while the version in `console/package.json` did not change. After a
real release, bump the version first and then update the file on purpose with
`npx tsx scripts/context-cost-check.mts --live --write-hashes`. The live run
also prints the T74 cache formula (write once, read N, 100% / 50% / 0% hit)
for gateway and full; proof `console/docs/proof/r290-t79-live-prefix.md`
records those USD values.

## 6. What these numbers assume and what they omit

Assumed:

- Stable prefix: byte-identical `tools/list` (R258 / T55) and unchanged tool
  order and tie order across calls.
- Cache multipliers of 1.25x write and 0.10x read, the same $2.00/M input
  basis, and a $8.00/M output price. A provider with different prices or
  multipliers rescales every USD figure linearly; the formulas above can be
  re-evaluated with its numbers.
- All calls of one task inside one cache window; one schema write per session.
- Arguments priced uncached; output never cached.

Omitted (so the numbers are lower bounds for a full session cost):

- Conversation history, system prompts, retrieval and user messages: the
  R14/R15 harness counts the profile schema plus tool arguments and tool
  response content only. Real hosts resend the growing history each turn, and
  that history can also be cached.
- Cache expiry, eviction, provider minimum token sizes (small prefixes such as
  the 2,554-token gateway list may not be cacheable on some providers) and
  cache-disabled accounts.
- Retries, failed calls, reasoning/thinking tokens, tool-result compression,
  provider rounding, batch or long-context price tiers, and model routing.
- The gateway discovery overhead in the schema column is already included in
  the measured gateway input (the gateway schema is the five meta-tools;
  `tool_search`/`tool_describe` responses are output tokens).
- T56 fields stay linear: `console/scripts/real-model-eval.mts` prices
  measured input and output tokens at operator-supplied prices and has no
  cache terms. They stay linear until a real-model run exists (D13 is open,
  `pending key`).

## 7. External evidence

- **arXiv 2612.25352 (2026-12-15, "Frames")**: across 206,753 model calls and
  14,022 sessions, 89.9% of prompt tokens came from cache, yet cache writes
  were 9.3% of prompt tokens and 54-68% of input spend. A high hit rate can
  hide a rewrite bill; this page prices the write explicitly (1.25x) so the
  same effect is visible in our numbers.
- **a2sys (2026-12-17)**: cache reached 59% of the bill on Terminal-Bench 2.1.
- **Parasail (2026-12-16)**: 78% cache coverage, but two prefix-changing calls
  caused 52% of uncached input. That is why prefix stability (R258) is a
  cost feature, not only a protocol detail.
- **SkillZip Pro MAX (arXiv 2612.28833, 2026-12-17)**: fewer tokens do not
  always mean lower billing cost when cache reuse is lost; the multi-step
  table above shows the same trade-off between a smaller schema (gateway) and
  additional discovery output tokens.

Links: <https://arxiv.org/abs/2612.25352>, <https://a2sys.ai/blog/where-does-an-agents-money-go/>,
<https://www.parasail.io/blog/prompt-caching-long-context-cost>,
<https://arxiv.org/abs/2612.28833>,
<https://theprimary.com/ai-tech/2026-12-17/interactive-coding-sessions-multiply-token-costs>,
<https://tokenbill.dev/blog/mcp-server-token-costs/>.

## 8. Reproduce

Every USD figure in this page is recomputed by the internal script
`console/scripts/context-cost-check.mts` from the token counts and multipliers
above (`npx tsx scripts/context-cost-check.mts --check`; it exits non-zero when
any figure is off by more than a cent). The script is an internal check only:
it is not an MCP tool and must not be added to the 388-tool catalogue. The
proof `console/docs/proof/r270-t65-context-cost-model.md` lists the T65 hand
arithmetic and inputs; `console/docs/proof/r282-t74-context-cost-check.md`
records the script check; `console/docs/proof/r290-t79-live-prefix.md` records
the live `--live` run (all 7 profile prefixes, measured tokens and hashes).
Source token counts: `src/facts.ts` measured schema
values and `console/docs/proof-agent-ux/tasks.md` (current trace run of the
R14 tasks). Existing T55/T56 outputs are unchanged.

CI runs these checks on every push to `main` and every pull request in
`.github/workflows/ci.yml`. The `Context cost claims` job runs
`npx tsx scripts/context-cost-ci.mts --recorded` from `console/`: it is offline
(no network, no model key), boots the app in-process on a loopback port, and
fails when a prefix hash, a profile token total, a documented USD figure, the
README profile table, `console/docs/tool-discovery.md`, `src/cost-data.ts` or
`src/calculator-evidence.generated.ts` drifts from the committed values. On
drift it prints the old value, the new value, the delta, the file to
regenerate and the command for it. The non-blocking `Context cost live
measurement` job runs `npx tsx scripts/context-cost-ci.mts --live`; it probes
`CONTEXT_COST_LIVE_URL` when that repository variable is set, warns and exits 0
when the server is unreachable, and reports drift without blocking a push.

## Federation catalog budgets (T117)

A probe resolves the upstream namespace, removes untrusted instructions,
and builds the same description, input schema and example call used for
discovery. It measures the canonical JSON with `r50k_base` and stores that
payload with its token count. A failed measurement cannot admit the catalog.

Each tool may use up to 600 tokens. A server may contribute at most 15 upstream tools
and 4,000 tokens. All ready servers combined may contribute at most 30 upstream tools
and 8,000 tokens. The store checks both totals under the write lock. The
admin endpoint `GET /upstream` reports per-server counts and `totals`.
A rejected catalog contributes zero. The server keeps already admitted
catalogs from other upstreams.

The CI fixture measures a 600-token description and rejects its 601-token
variant. The reference discovery step costs 5,956 tokens, including the
measured gateway prefix of 2,525, an allowance of 281 for search, five
600-token descriptions and 150 for wrapping. This projection stays within
the 10,000-token reference window. Search and wrapper sizes are assumptions
from the [federation brief](research/federation-brief.md), pending live
discovery integration. All seven static profile hashes remain independently
checked by `scripts/context-cost-ci.mts --recorded`.
