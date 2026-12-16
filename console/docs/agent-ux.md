# Agent UX: tool ranking, result budget and catalog scale

This page describes the `tool_search` retrieval model and the regression gates that
protect it. The evaluation harness lives in `console/scripts/agent-ux-eval.mts`, its
thresholds and scenarios in `console/scripts/agent-ux-eval-config.json`, and the
committed numbers in `console/docs/proof-agent-ux/eval.md` and `eval.json`.

## How `tool_search` ranks

The search runs in process over the catalog available to the active profile, so a
tool outside the profile or token ceiling can never be returned. Every query is
normalised (diacritics and the Polish `ł` are folded, Cyrillic letters are kept) and
expanded through the synonym table in `console/agent-env-mcp-server/src/tools/tool-search.ts`.
The table covers English, Polish, German, French, Spanish and Ukrainian command words.

Each query term contributes its best field match, multiplied by inverse document
frequency (rare words matter more):

| Field | Weight |
| --- | ---: |
| Tool name | 16 |
| Title (one-line purpose) | 7 |
| Description | 5 |
| Group | 3.5 + 6 additive group hint |
| Input parameter names | 1 |

A term that names the tool's group adds a separate group bonus. A literal tool name
in the query (with spaces or underscores) adds the strongest bonus, so an explicit
ask for `tool_search` or `memory_get` is not lost among tools that merely mention
the same words.

### Action intent and similar siblings

Queries often name a domain and an action (`pr status`, `memory get`, `task add`).
The ranker detects the primary action intent in all six console languages
(`read`, `list`, `get`, `search`, `status`, `check`, `set`, `update`, `delete`,
`run`, `deploy`, `test`). Tools in the same name family (`pr_*`, `memory_*`,
`task_*`) get a boost when their action verb matches the intent and a penalty for
sibling verbs that do not. For example:

- `sprawdź stan pull requesta approvals conflicts` prefers `pr_status` over
  `pr_checks`.
- `odczytaj notatkę z pamięci po kluczu` prefers `memory_get` over `memory_list`
  and `memory_set`.
- `add a task to the task list` prefers `task_add` over `task_list`.

An explicit status noun in the query wins over a generic check verb. A generic
"show/pokaż" verb accepts any read action (list, get, search, status).

### Compact result budget

The default `detail="compact"` answer gives one hit per matching tool with:

- `name` (the exact tool name),
- `title` (one line whose purpose is the tool's goal),
- `group`,
- `relevance` (score mapped to 0..1).

`detail="names"` adds a short description, `detail="summary"` adds required
parameters and a call hint, and `detail="full"` adds complete `inputSchema`,
`outputSchema`, `source` and bridge metadata (the `tool` alias is kept in these
larger modes). Compact removed the duplicate `tool` field and the `source` field,
which pays for the new `relevance` field.

Measured token cost (estimate `ceil(chars / 4)`):

| Measurement | Before R8b | After R8b |
| --- | ---: | ---: |
| Search-only scenario payload, average tokens/query (scale harness) | 228 | 221 |
| Search-only scenario payload, max tokens/query (scale harness) | 332 | 251 |
| Search-only benchmark payload, average tokens/query (scale harness) | 240 | 224 |

In the full CI evaluation the 20 `tool_search` calls use 7,431 tokens in total
(average 372, max 402 per query); all scenario calls together use 9,357 tokens
(max 707 in one scenario). The scale harness is the like-for-like before/after
measurement because it calls the same payload shape on the same catalog.

## Catalog scale test

`console/scripts/agent-ux-scale.mts` and `scripts/lib/agent-ux-scale.mts` replay the
same 20 evaluation scenarios and the 60-query R1 benchmark against catalogs
artificially enlarged by x3 and x5. The base catalog is the checked full-profile
`tools-snapshot.json` (369 tools). Extra entries are near-duplicate siblings in the
same group with the same title and description and a rotated action verb in the
name (`*_list` vs `*_get`), which simulates new tools competing for the same words.

Results (worst value highlighted in the gate; raw tables in `scale.md` and `scale.json`):

| Catalog | Tools | Catalog est. tokens | Scenarios top-1 / top-3 / MRR | Benchmark top-1 / top-3 / MRR | Avg search tokens |
| --- | ---: | ---: | --- | --- | ---: |
| x1 | 369 | 89,780 | 1.000 / 1.000 / 1.000 | 0.833 / 0.967 / 0.894 | 221 |
| x3 | 1,101 | 270,494 | 0.950 / 1.000 / 0.967 | 0.683 / 0.933 / 0.792 | 199 |
| x5 | 1,835 | 451,411 | 1.000 / 1.000 / 1.000 | 0.683 / 0.883 / 0.776 | 199 |

Before R8b the same harness measured, on the 20 scenarios, x1 0.850 / 1.000 / 0.925,
x3 0.650 / 0.850 / 0.788 and x5 0.600 / 0.850 / 0.692; on the 60-query benchmark,
x1 0.817 / 0.950 / 0.876, x3 0.583 / 0.750 / 0.689 and x5 0.550 / 0.750 / 0.646.
The search payload did not grow with catalog size: the same compact limit of five
hits is returned, at about the same token cost.

## Regression gate in CI

`console/scripts/agent-ux-eval.mts` runs in the CI job **Agent UX evaluation** and
fails the job if any threshold in `agent-ux-eval-config.json` is missed. R8b raised
the quality thresholds from the R4 baseline to the new measured result:

| Metric | R4 threshold | R8b threshold | R8b actual |
| --- | ---: | ---: | ---: |
| top-1 accuracy (20 scenarios) | >= 0.85 | >= 1.0 | 1.000 |
| top-3 accuracy (20 scenarios) | >= 1.0 | >= 1.0 | 1.000 |
| MRR (20 scenarios) | >= 0.925 | >= 1.0 | 1.000 |
| scale top-1, worst of x3/x5 | — | >= 0.9 | 0.950 |
| scale top-3, worst of x3/x5 | — | >= 1.0 | 1.000 |
| scale MRR, worst of x3/x5 | — | >= 0.95 | 0.967 |

Safety thresholds remain strict at zero violations. The report is written to
`console/docs/proof-agent-ux/eval.md` and `eval.json` on every run and uploaded as a
CI artifact. To reproduce locally from `console/`:

```sh
npx tsx scripts/agent-ux-eval.mts
npx tsx scripts/agent-ux-scale.mts
npx tsx scripts/agent-ux-snapshot.mts
```

# Kształt wyników narzędzi MCP-AIO (R8d)

Ten dokument opisuje kontrakt wyniku, który widzi agent i operator. Szczegóły
schematów są w `console/agent-env-mcp-server/src/lib/output-schemas.ts`, a
etykiety treści zewnętrznej w `console/agent-env-mcp-server/src/lib/untrusted.ts`.

## Tekst i `structuredContent`

Narzędzia zwracają treść w bloku `content` typu `text` (fallback dla klientów,
którzy nie czytają struktury). Gdy wynik jest obiektem JSON, `okJson` dodaje
`structuredContent` z tym samym obiektem, a tekst pozostaje jego czytelną
serializacją. Jeśli narzędzie czytające zwróci samo JSON w tekście, wrapper
serwera przenosi ten obiekt do `structuredContent`; zwykły tekst dostaje
kopertę `{ "text": "..." }`, a tekst nadal zostaje w `content`.

Błędy mają jeden kształt: `isError: true` i tekst
`{ "ok": false, "code": "...", "message": "...", "hint": "..." }`; wynik błędu
nie niesie `structuredContent`.

## `outputSchema`

Każde narzędzie tylko czytające (`annotations.readOnlyHint: true`) deklaruje
`outputSchema`. Narzędzia z ręcznie opisanymi rekordami korzystają z shape'ów w
`console/agent-env-mcp-server/src/lib/output-schemas.ts` i
`console/agent-env-mcp-server/src/lib/tool-surface.ts`. Pozostałe narzędzia
czytające dostają prawdziwy schemat otwartego obiektu: wymienia tylko
wspólne klucze koperty (`ok`, `count`, `trimmed`, `_untrustedContent`) jako
opcjonalne i pozwala na dowolne pola wyniku narzędzia, więc nie wymyśla pól,
których narzędzie nie zwraca. SDK MCP waliduje `structuredContent` względem
`outputSchema` przy każdym wywołaniu, a test
`console/tests/r8d-output-otel.test.ts` sprawdza pokrycie i zgodność wyników.
Narzędzia zapisujące mogą nie mieć `outputSchema`; te, które mają, walidują się
tak samo.

## Obcięty wynik (`trimNotice`)

Gdy odpowiedź nie mieści się w budżecie inline, Context Guard podmienia
`structuredContent` na `trimNotice`: `trimmed: true`, `reason`, `artifactId`,
`resourceUri`, `totalChars`, `inlineBudgetChars` i `nextActions` (`readLines`,
`search`). Pełna treść jest w artefakcie, a tekst wskazuje, jak go doczytać.

## Treść zewnętrzna (`_untrustedContent`)

Wyniki z plików, sieci, poczty, przeglądarki, wyszukiwarki i mostków MCP są
czyszczone z ukrytych znaków i neutralizowane, a następnie dostają znacznik
`_untrustedContent` (w JSON tekstu i w `structuredContent`):

- `dataOnly: true`, `source`, `notice` — bez zmian z R5 części 2,
- `hash` i `contentHash` (ten sam skrót SHA-256 treści źródłowej),
  `hashAlgorithm: "sha256"`,
- `fetchedAt` — czas pobrania w ISO 8601.

Dzięki temu dwa wyniki tego samego źródła można porównać po `hash`, a czas
pobrania pokazuje, kiedy dane przyszły. Pola istniejące zachowują swoje nazwy i
znaczenie; nowe są tylko dodawane.

## Obserwowalność

Każde wywołanie narzędzia zapisuje zdarzenie w `TraceStore` (`tool`, `status`,
`durationMs`, `outputChars`, `outputBytes`, `traceId`) i może wysłać jeden span
OTLP/HTTP, gdy włączysz `AGENT_ENV_OTEL=1`. Konfigurację i atrybuty spana opisuje
sekcja „OpenTelemetry (R8d)” w `console/docs/operator-runbook.md`.

## Skill promotion gate (R10)

A new skill starts as `candidate` in the trace-driven promotion registry. It becomes `promoted` only after at least 5 successful runs, a success rate of at least 90%, an upper 95% Wilson bound of at least 80%, an average token cost no higher than the earlier trace baseline, and while younger than 168 hours. Three failures in a row reject a candidate; two bad runs in a row demote a promoted skill. `skill_gate_report` lists candidates, promoted, demoted and rejected skills with runs, cost, duration, success rate, confidence bound and the exact missing checks. Record a run with `trace_record` (`skillName`, `runId`, `tokens`, `calls`, `status`, `cancelledByUser`); the same run id is counted once, and every promotion or demotion is written to the trace as a `skill_gate` event. Thresholds and the full table are in [skills.md](skills.md).

## Token cost control (R9)

Every tool result now has a visible cost. `TraceStore` records `resultTokens` (output chars / 4) next to the tool name and the session profile (`full`, `gateway`, `coding`, `stdio`, ...), so a profile can be quoted as tokens per task: `topProfiles[].averageTokensPerTask` in `token_savings_report` is exactly that number.

The read-only tool `token_savings_report` reads the real trace in `AGENT_ENV_HOME`, lists the most expensive tools and profiles, and projects the same `full` tasks on the 3-tool `gateway` profile (full vs gateway schema tokens, minus the dispatch overhead observed in gateway sessions). It returns one recommendation at a time: when `full` is used for work `gateway` can do, the recommendation is `switch_full_to_gateway` with tasks, calls, schema tokens and the net saving; otherwise it may name the single tool that dominates output. No wall of suggestions.

Budgets stay out of the agent's way until they matter. Defaults: 25,000 tokens per call (`AGENT_ENV_TOKEN_BUDGET_PER_CALL`), 2,000,000 tokens per session (`AGENT_ENV_TOKEN_BUDGET_PER_SESSION`), warning at 80% (`AGENT_ENV_TOKEN_BUDGET_WARNING_PCT`), hard stop at 100% (`AGENT_ENV_TOKEN_BUDGET_HARD_STOP_PCT`). At 80% the result carries `tokenBudgetWarning` in the JSON body, `structuredContent` and `_meta` with `usedTokens`, `usedPct` and a hint. At 100% the call is refused before it runs with `TOKEN_BUDGET_EXCEEDED` and a hint (new session or higher limit, then `token_savings_report`). One oversized result is withheld with `TOOL_TOKEN_BUDGET_EXCEEDED` and a hint to narrow the request. `usage_report` shows the current session's `tokenBudget` status. Full operator details are in `operator-runbook.md` section 44.
