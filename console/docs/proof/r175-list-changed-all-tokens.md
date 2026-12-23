# R175 — `tools/list_changed` do wszystkich tokenów/sesji legacy i dla zmian mostka (L2 i L3)

Data: 2026-12-18. Zakres: luki L2 (P2) i L3 (P2) z
`console/docs/research/round19-2026-12.md`. Wersja 0.1.72, 382 narzędzia w 52
grupach, 88 suit, bez nowej zależności, bez zmian kontraktu REST mostka,
odpowiedzi mostka, `LIST_CACHE_HINTS`, reguły wyboru narzędzi, `resources/read`
ani rankingu.

## Co było niezgodne

- L2: `notifyToolsListChanged(ownerKey)` w `console/server.ts` publikował
  `{ kind: 'tools_list_changed' }` tylko na busie zapisującego tokenu i wołał
  `sendToolListChanged()` tylko na sesjach legacy z tym samym `ownerKey`.
  Per-request `onToolsListChanged` w `requestScopedBase` i w opcjach
  `buildServer` robił to samo dla bieżącego tokenu/sesji. Makra i mostek są
  wspólne dla wszystkich tokenów z profilem zawierającym grupę
  `optimization_journal`/`mcp_bridge`, więc inny token trzymał starą listę.
- L3: `changesToolList` w `console/agent-env-mcp-server/src/runtime.ts` pomijał
  `mcp_bridge_add` i `mcp_bridge_repin`, a endpointy REST mostka w
  `console/server.ts` (`POST /api/mcp-bridge/servers`, `PATCH .../:id`,
  `POST .../sync`, `POST .../repin`, `DELETE .../:id`) nie wołały
  `notifyToolsListChanged`.

## Co zmieniono

- `console/server.ts`: `notifyToolsListChanged()` nie przyjmuje już `ownerKey`;
  publikuje `{ kind: 'tools_list_changed' }` na wszystkich podłączonych busach
  (`modernBuses.values()`) i woła `sendToolListChanged()` na wszystkich aktywnych
  sesjach legacy (`legacySessions.values()`). Wybrana reguła: rozgłoszenie do
  wszystkich busów i wszystkich aktywnych sesji legacy (bez filtra profilu), bo
  powiadomienie nie zawiera nazw ani danych narzędzi, a filtr subskrypcji SDK
  (`toolsListChanged: true`) nadal odrzuca klientów bez flagi. Usunięto
  nieużywane `ownerKeyForRequest`; `requestScopedBase` i opcje `buildServer`
  wołają ten sam helper.
- `console/server.ts`: wywołania `notifyToolsListChanged()` po udanych
  endpointach REST mostka: `POST /api/mcp-bridge/servers` tylko gdy
  `finalServer.exposeNativeTools`, `PATCH .../:id`, `POST .../sync`,
  `POST .../repin` i `DELETE .../:id`. Przy błędzie walidacji (400) i nieznanym
  id (błąd z `stores.bridge.*`) wywołanie nie następuje. Kontrakt REST i
  odpowiedzi bez zmian.
- `console/agent-env-mcp-server/src/runtime.ts`: `changesToolList` obejmuje
  teraz `mcp_bridge_repin` oraz `mcp_bridge_add` z `exposeNativeTools: true`
  (argumenty narzędzia), obok istniejących `pattern_analyzer_promote_macro`,
  `mcp_bridge_sync`, `mcp_bridge_toggle` i `mcp_bridge_remove`. Add bez
  `exposeNativeTools` nie wysyła powiadomienia; repin (zdjęcie
  `pinStatus: 'drift_detected'`, powrót narzędzi `bridge_*`) wysyła.
- `console/tests/capability-gaps.test.ts` (suita R170/R175):
  - token B z profilem `full` i flagą `toolsListChanged: true` dostaje po
    zapisie makra przez A `notifications/tools/list_changed` z
    `_meta.subscriptionId` i bez nazwy narzędzia; świeży klient B widzi nowe
    `macro_r170_third_macro` w `tools/list`; ten sam token B bez flagi nie
    dostaje nic; `memory_set` i odczyty nadal nic nie wysyłają;
  - druga sesja legacy z profilem `full` dostaje `notifications/tools/list_changed`
    po zmianie wspólnego katalogu;
  - `mcp_bridge_add` z `exposeNativeTools: true` i `syncNow: true` (mostek do
    lokalnego stubu MCP) wysyła powiadomienie; `POST .../sync` po drifcie i
    `mcp_bridge_repin` wysyłają powiadomienie; REST `PATCH` i `DELETE` wysyłają
    powiadomienie do tokenu z filtrem; `PATCH` z błędem walidacji (`{}`) i
    `DELETE` nieznanego id nie wysyłają nic.
- Docs: `console/docs/operator-runbook.md` (sekcja 50, zmiany listy narzędzi),
  `console/docs/client-compatibility.md` (Tool list changes) i wpis w
  `console/CHANGELOG.md` pod 0.1.72.

## Bramki lokalne

Stan na 2026-12-18 (katalog `console/`):

- `npm run lint` — exit 0.
- `npm run build` — exit 0 (`build:client` i `build:server`).
- `npm run i18n:gate` — exit 0.
- `npx tsx tests/capability-gaps.test.ts` — exit 0.
- `npm test` — exit 0 (`TEST_EXIT=0`, wszystkie 88 suit).
- `npm run security:scan` — exit 0 (`high=0`).
- `npm test` w `agent-env-mcp-server/` — exit 0 (build, testy gate,
  verify:registry, verify:docs, smoke).
- `npm run check:facts` (katalog główny repo) — exit 0 (382 narzędzia, 53 grupy,
  88 suit, 0.1.72).
- `npm run verify:docs` w `agent-env-mcp-server/` — exit 0.

Bez nowej suity (88), bez nowego narzędzia (378/52), bez nowej zależności,
bez zmian progów i zestawów pomiarowych, bez `npm publish`, tagu i force push.

## CI

Commit R175 i stan CI opisane w raporcie końcowym po pushu na `main`.
