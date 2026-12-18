# R152 — koszt `tool_search` i numeryczny `next_step` (L6)

Data: 2026-12-17. Wersja pozostaje `0.1.72`.

## Cel

Zmierzyć w jednej lokalnej liczbie koszt wyszukiwań (`tool_search`) względem
oszacowanych tokenów schematu, które gateway oszczędza, i dać krótką podpowiedź
`_meta.next_step`, gdy liczniki przekroczą próg oparty tylko na liczbach. Bez
nowego narzędzia, bez zmian rankingu `tool_search`, bez zmian `tools/list` i bez
zmian w `eval:agent-ux`.

## Co zmieniono

- `console/agent-env-mcp-server/src/store/usage-learning.ts`:
  - `searchWindows` w `UsageLearningState`: anonimowe okna per sesja, klucz
    `sha256(sessionId).slice(0, 16)` (albo `anonymous`), bez surowego
    identyfikatora sesji i bez treści zapytania.
  - Pola okna: `searchCalls`, `describeCalls`, `dispatchCalls`,
    `dispatchSuccesses`, `searchTokens`, `schemaSavedTokens`, `hintShown`,
    `lastSeen`.
  - `schemaSavedTokens` liczone z istniejącej metryki profili/snapshotu:
    `MEASURED_SCHEMA_TOKENS.coding.tokens` minus
    `MEASURED_SCHEMA_TOKENS.gateway.tokens` (20666 - 2443 = 18223).
  - Limit 64 okien, ten sam TTL (30 dni) i cap 256 KB co reszta store.
  - `searchOverheadHint()` zwraca krótki tekst, gdy w oknie jest co najmniej
    `searchHintMinCalls` (domyślnie 3) wyszukiwań bez udanego `tool_dispatch`
    albo `searchTokens > schemaSavedTokens * searchHintTokenRatio`.
  - `report().searchOverhead` z liczbami, procentami, progiem i opisem, że to
    pomiar, a nie ranking.
- `console/agent-env-mcp-server/src/lib/tracing.ts`: przekazuje `sessionId` do
  `recordToolCall` i po udanym `tool_search` dokłada `_meta.next_step`. Treść
  odpowiedzi, `structuredContent`, kolejność wyników i `tools/list` bez zmian.
- `console/agent-env-mcp-server/src/config.ts` i `runtime.ts`: nowe zmienne
  `AGENT_ENV_USAGE_SEARCH_HINT` (domyślnie włączona), 
  `AGENT_ENV_USAGE_SEARCH_HINT_MIN_CALLS` (3) i
  `AGENT_ENV_USAGE_SEARCH_HINT_TOKEN_RATIO` (1).
- `console/agent-env-mcp-server/src/store/traces.ts` i
  `console/agent-env-mcp-server/src/tools/telemetry.ts`: `searchOverhead`
  w `token_savings_report` oraz opis w `usage_learning_report` i
  `token_savings_report`.
- Docs: `console/docs/usage-learning.md`, `console/docs/tool-discovery.md`,
  `console/docs/operator-runbook.md` (sekcja 44) i `console/CHANGELOG.md`.
- Testy: `console/tests/usage-learning.test.ts` i
  `console/tests/agent-ux-gateway.test.ts` (bez nowej suity).

## Ograniczenia i fakt, że próg jest tylko liczbowy

- Próg zależy wyłącznie od liczb: liczby wywołań i tokenów w oknie.
- Brak reguł po ID narzędzia, treści zapytania albo nazwie narzędzia.
- Brak zmian rankingu `tool_search` i `token-search`; `tools/list` gateway to
  nadal `code_mode_exec`, `submit_feedback`, `tool_describe`, `tool_dispatch`,
  `tool_search`.
- `eval:agent-ux` nie było zmieniane ani uruchamiane jako zmiana rankingu.
- Brak `npm publish`, tagów, force push i podnoszenia wersji.

## Bramki i testy (wynik lokalny)

- `npx tsc --noEmit` — OK (exit 0).
- `npm run i18n:gate` — OK (exit 0), 103 pliki UI i pliki serwera, 0 błędów.
- `npm run build` — OK (exit 0), klient i serwer zbudowane.
- `npx tsx tests/usage-learning.test.ts` — OK (exit 0), w tym nowy
  `PASS search overhead: per-session counters, numeric thresholds, no raw
  queries, off switches and TTL`.
- `npx tsx tests/agent-ux-gateway.test.ts` — OK (exit 0), `PASS gateway search
  accuracy: top1=85.0% top3=95.0% mrr=0.896` i `ALL GATEWAY 2.0 TESTS PASSED`.
- `npm run check:facts` — OK (exit 0), 382 narzędzia w 52 grupach, 88 suit,
  wersja 0.1.72.
- `cd agent-env-mcp-server && npm run verify:docs` — OK po poprawce ścieżki w
  tym dowodzie (exit 0).
- `npm run security:scan` — OK (exit 0), high=0.

Uwaga: ranking `tool_search` nadal zmienia się w czasie z powodu istniejącego
R54 (kara za pokazane, ale nieużyte wyniki), niezależnie od R152; test
jednostkowy sprawdza, że wywołanie `searchOverheadHint()` nie zmienia boostu
ani kolejności `searchToolCatalog`, a test gateway sprawdza, że `_meta.next_step`
nie trafia do treści JSON ani do `tools/list`.

## CI (stan na 2026-12-17 23:05 UTC)

Commit `8a68de8c` (R152 + odświeżony `dependency-scan.md`): checki
`Composite action`, `Container image`, `npm tarball`, `Page against the
repository` — zielone. `Server startup and memory gate` czerwony przez
`coldStartMs=678.67` przy limicie `675`; ten sam check był czerwony także na
poprzedzającym commicie `76cfbb1f` (`coldStartMs=691.86`, bez zmian R152).
`Server memory load` na `4a01fc1b`: `growthFinalVs100Pct=17.13` przy limicie
`15` (ten sam znany flake opisany w `r149-hosts-setup-doctor.md`).
`Dependency and surface scan` był czerwony tylko z powodu
`dependency-scan.md` (154474 vs 154468 linii) i został odświeżony w `8a68de8c`.
Żaden z tych błędów nie pochodzi z kodu R152; progów ani bramek nie zmieniano.

## Ryzyko i uwagi

- `schemaSavedTokens` to oszacowanie z metryki profili (nie faktura
  dostawcy); przy `searchTokens > schemaSavedTokens` podpowiedź pojawia się
  także po udanym dispatchu, jeśli koszt wyszukiwań przekroczy oszczędność
  schematu.
- `searchWindows` rośnie tylko o 64 wpisy i jest przycinane przy capie/tTL.
- Stare pliki `usage-learning.json` bez `searchWindows` ładują się jako puste
  okna.
