# R170 — `notifications/tools/list_changed`, opisy promptów i `completions` (L1/L5/L6, wariant A)

Data: 2026-12-18. Zakres: luki L1 (P2), L5 (P3, wariant A) i L6 (P3, wariant A)
z `console/docs/research/round18-2026-12.md`. Wersja 0.1.72, 382 narzędzia w 52
grupach, 88 suit, bez nowej zależności, bez zmian rankingu, nazw/argumentów
narzędzi, `TASK_TOOLS`, TTL, `tools/list` i zestawów pomiarowych.

## L1 — powiadomienie o zmianie listy narzędzi

**Co było niezgodne.** `tools.listChanged` i ack `subscriptions/listen` z
`toolsListChanged: true` istniały, ale serwer nigdy nie publikował
`notifications/tools/list_changed` po zmianie dynamicznego katalogu (makra
`macro_*` i natywne narzędzia bridge’a).

**Co zmieniono.**

- `src/runtime.ts`: w `McpRequestState`, opcjach `buildMcpServerInstance` i
  przekazaniu do rejestracji dodano `onToolsListChanged` (obok R164
  `onResourceListChanged`). Po udanym `tools/call` dla
  `pattern_analyzer_promote_macro`, `mcp_bridge_sync`, `mcp_bridge_toggle` lub
  `mcp_bridge_remove` runtime woła callback: modern przekazuje publikację na
  bus, legacy używa callbacku sesji albo `server.server.sendToolListChanged()`.
  Błąd powiadomienia jest best-effort i nie zmienia wyniku narzędzia. Odczyt,
  `memory_set` i inne narzędzia nie wysyłają powiadomienia.
- `console/server.ts`: `LegacyMcpSession` ma `sendToolListChanged` (przez
  `server.sendToolListChanged()`). `requestScopedBase` i `buildServer`
  przekazują `onToolsListChanged`: modern publikuje
  `{ kind: 'tools_list_changed' }` na `modernBusFor(ownerKey)` (ten sam bus per
  token co R164), legacy wysyła tylko do swojej sesji. REST
  `POST /api/pattern-analyzer/macros` i `DELETE /api/pattern-analyzer/macros/:id`
  po realnej zmianie wołają pomocnik `notifyToolsListChanged` (publikacja na
  busie tokenu i `sendToolListChanged` dla sesji legacy tego tokenu).
- SDK `InMemoryServerEventBus` i filtr `subscriptions/listen` obsługują
  `tools_list_changed` bez nowych zależności; dostaje je tylko strumień z
  `toolsListChanged: true` i ten sam token.

## L5 — opisy zgodne z zachowaniem (wariant A)

- `src/tools/prompts.ts`: opis `prompt_list` nie obiecuje już ekspozycji w
  natywnym `prompts/list`; mówi o `prompt_get`, `prompt_render` i natywnym
  prompcie `template` oraz o tym, że `prompts/list` pokazuje tylko stałe
  wbudowane prompty. Opis `prompt_save` nie obiecuje już zmiennych „exposed to
  MCP clients”: zmienne są auto-wykrywane i zwracane w zapisanym rekordzie,
  można je odczytać przez `prompt_get` albo przekazać `variables_json` do
  natywnego promptu `template`.
- `../docs/operator-runbook.md` (sekcja 30 i 50) oraz
  `../docs/client-compatibility.md` opisują stałą listę 5 promptów, brak
  `promptsListChanged` i ścieżkę szablonów przez `prompt_list`/`prompt_get` i
  `template`. Nie zmieniono rankingu ani opisów innych narzędzi.

## L6 — brak reklamowanego `completions` (wariant A)

SDK dodaje `completions: {}` (i handler `completion/complete`), bo szablony
zasobów mają callbacki uzupełniania; próbka dla promptu `briefing` zwracała
pustą listę. Po ostatniej rejestracji `src/runtime.ts` usuwa klucz
`completions` z obiektu zwracanego przez `server.server.getCapabilities()`
(ten sam obiekt trafia do `server/discover` i `initialize`). Nie dodano nowego
handlera; bez reklamowanej capability klient nie woła `completion/complete`, a
bezpośrednie wywołanie kończy się błędem capability z SDK. Jeśli przyszła
wersja SDK zacznie wymuszać `completions`, wariant A trzeba będzie zastąpić
wariantem B (handler uzupełniania).

## Testy

`../tests/capability-gaps.test.ts` (`runR170Tests`, istniejąca suita 88)
sprawdza na poziomie HTTP/MCP:

- modern `subscriptions/listen` z `toolsListChanged: true` i
  `promptsListChanged: true` dostaje `notifications/tools/list_changed` z
  `_meta.subscriptionId` i bez treści narzędzi po zapisie i usunięciu makra
  przez REST, po `pattern_analyzer_promote_macro` oraz po
  `mcp_bridge_toggle` i `mcp_bridge_remove`;
- `memory_set`, `prompt_save` i odczyty nie wysyłają `tools/list_changed`;
  `promptsListChanged` nie wysyła pustego `prompts/list_changed`, a zapisany
  szablon nie pojawia się w natywnym `prompts/list`;
- strumień `listen` bez `toolsListChanged` i drugi token nie dostają nic;
- legacy sesja (InMemoryTransport) dostaje `notifications/tools/list_changed`
  po zapisie makra i nie dostaje go po `memory_set` ani `prompts/list_changed`
  po `prompt_save`;
- opisy `prompt_list`/`prompt_save` nie obiecują `prompts/list` ani zmiennych
  „exposed to MCP clients”;
- `server/discover` i `initialize` nie zawierają `completions`, a
  `capabilities.tools.listChanged` pozostaje `true`.

Test `console/tests/interop.test.ts` nadal przechodzi bez zmian.

## Bramki lokalne

Stan na 2026-12-18 (katalog `console/`):

- `npm run lint` — exit 0.
- `npm run build` — exit 0 (`build:client` i `build:server`).
- `npm run i18n:gate` — exit 0.
- `npm test` — exit 0 (`TEST_EXIT=0`, wszystkie 88 suit).
- `npm run security:scan` — exit 0 (`high=0 medium=74 files=285 packages=393`);
  `console/docs/proof-security/dependency-scan.md` odświeżony przez skan i w
  commicie.
- `npm test` w `agent-env-mcp-server/` — exit 0 (build, 38 testów gate,
  verify:registry, verify:docs: 29 plików/170 linków, smoke: 557/557).
- `npm run check:facts` — exit 0 (382 narzędzia, 52 grupy, 88 suit, 0.1.72).

Bez nowej suity (88), bez nowego narzędzia (378/52), bez nowej zależności,
bez zmian progów i zestawów pomiarowych, bez `npm publish`, tagu i force push.

## CI

Commit R170 i stan CI opisane w raporcie końcowym po pushu na `main`.
