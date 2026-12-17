# Search probe console route (R65)

The `?view=search` route (sidebar **Search probe**) lets a person type a
plain-language query in Polish, English, German, Spanish, French or Ukrainian and
see what `tool_search` would do with it.

## What it shows

- A query field, a query-language selector for the six languages, and a
  **Search** button.
- Up to 8 matching results from the full catalog, each with its group, score in points and
  short reasons:
  - whether the tool action matches the query intent,
  - words that matched the tool name, title, description, group or parameters
    with their points,
  - scoring bonuses and penalties such as the action-match bonus, multi-word
    bonus, action-name binding, capability category bonus, unmatched name parts
    penalty and versioned-copy penalty.
- A separate **Outside the tool domain** state when the scorer returns no hit.
  It explains that `tool_search` would reject the query, shows nearest catalog
  tools only as hints, and is not an error alert.

The query language choice describes the query. The scorer already recognizes all
six languages and typos itself, so the choice does not change the ranking.

## Same scorer, no learning write

`POST /api/tool-search-probe` accepts `{ "query": string, "lang": "en" | "pl" |
"de" | "es" | "fr" | "uk" }` (requires `traces:read`) and reads the live tool
catalog from the in-memory MCP server (`client.listTools()`), maps groups from
`TOOL_GROUPS`, and calls the server's existing
`searchToolCatalog(entries, { query, limit: 8, explain: true })`.

- The ranking logic and weights are not changed or copied. `explain: true` only
  attaches a read-only trace (`score`, `actionIntent`, `actionMatched`, matched
  terms, score events) to the returned hits; default `tool_search` output is
  byte-for-byte unchanged.
- The probe passes no `usage` provider and never reads or writes
  `usage-learning.json`, so a probe query cannot change the ranking or pollute
  learning. In a live check with a fresh `AGENT_ENV_HOME`, two probe calls left
  no `usage-learning.json` file.
- `tests/search-probe-view.test.ts` (part of `npm test`) checks the real scorer
  against the full snapshot, the example query, the off-domain query, route
  registration, absence of any usage-learning write in the helper and route, and
  renders the initial empty state, a result and the off-domain state.

## Example

| Query | Result |
| --- | --- |
| `zapisz notatke w pamieci` | 8 hits; top `memory_set` (`memory`), 207.7 pts. Reasons: action `set` matches (×1.35), words `zapisz`, `notatke`, `pamieci` match the tool name, multi-word bonus ×1.22, action-name binding ×1.8, capability bonus +6. |
| `zamow pizze z ananasem` | Rejected: outside the tool domain, 0 hits. Nearest hints: `capability_lookup`, `tool_search`, `env_overview`, `env_check`, `tool_dispatch`. |

## Six-language UI

All UI text uses the catalog in `scripts/i18n-base.json` and
`scripts/i18n-{de,es,fr,uk}/part-106-search.json`: 66 new keys, catalog
7 025 -> 7 091. `i18n:gate` is green. The route is read-only, has no animation
and therefore respects `prefers-reduced-motion` through the existing shell.

## Proof

- Screenshots: `docs/proof/search-probe-pl-1440.png`,
  `docs/proof/search-probe-en-1440.png`,
  `docs/proof/search-probe-offdomain-pl-1440.png`,
  `docs/proof/search-probe-offdomain-en-1440.png`.
- Axe, width and console checks: `docs/proof/search-probe-a11y.md`.
