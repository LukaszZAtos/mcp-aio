# R164 — `notifications/resources/list_changed` po zmianie dynamicznego zasobu (L3)

Data: 2026-12-18. Zakres: luka L3 (P2) z
`console/docs/research/round17-2026-12.md`. Wersja 0.1.72, 382 narzędzia w 52
grupach, 88 suit, bez nowej zależności, bez zmian rankingu, `tools/list`,
`ttlMs` listy i `eval:agent-ux`.

## Co było niezgodne

R159 dodało `resources.subscribe: true`, `resources/subscribe`/`unsubscribe`
(legacy) i `notifications/resources/updated` (modern przez
`InMemoryServerEventBus` per token). Ack `subscriptions/listen` potwierdzał
też `resourcesListChanged: true`, ale serwer nigdy nie publikował
`notifications/resources/list_changed`, gdy nowy notatka pamięci, skill,
zadanie, cel, handover, prompt lub workflow pojawiał się, zmieniał nazwę albo
znikał. Klient nowoczesny musiał zgadywać URI albo czekać na `ttlMs` listy.

## Co zmieniono

- `console/agent-env-mcp-server/src/lib/resource-subscriptions.ts`:
  `toolCallChangesResourceList(tool, args, result)` rozróżnia zmianę listy od
  aktualizacji treści: `memory_set` tylko dla nowego klucza
  (`createdAt === updatedAt`), `memory_delete`, `skill_create` gdy
  `skill.created`, `skill_delete` gdy `deleted`, `task_add`/`task_remove`,
  `goal_create`/`goal_delete`, `handover_save`, `prompt_save` tylko dla
  nowego sluga, `prompt_delete`, `workflow_save` tylko dla nowego,
  `workflow_delete`. Aktualizacja samej treści zwraca `false`.
- `console/agent-env-mcp-server/src/runtime.ts`: w `McpRequestState` i
  opcjach `buildMcpServerInstance` dodano `onResourceListChanged`. Po udanym
  zapisie (obok pętli `onResourceUpdated(uri)`) runtime woła callback; modern
  woła callback (publikacja na busie), legacy używa callbacku sesji albo
  `server.server.sendResourceListChanged()`. Błąd powiadomienia jest
  best-effort i nie zmienia wyniku narzędzia. Jeden zapis może wysłać
  `resources/updated` i `resources/list_changed`.
- `console/server.ts`: `LegacyMcpSession` ma `sendResourceListChanged` (przez
  `server.sendResourceListChanged()`); `requestScopedBase` i `buildServer`
  przekazują `onResourceListChanged`: modern publikuje
  `{ kind: 'resources_list_changed' }` na `modernBusFor(ownerKey)` (ten sam
  bus per token co `resource_updated`), legacy wysyła tylko do swojej sesji.
  SDK `listenRouter` filtruje po `resourcesListChanged`, więc klient bez tej
  flagi i inny token nic nie dostają. `ttlMs` listy bez zmian.
- Test w istniejącej suicie `console/tests/capability-gaps.test.ts` (88 suit):
  nowoczesny `subscriptions/listen` z `resourcesListChanged: true` i
  `resourceSubscriptions` dostaje `notifications/resources/list_changed` z
  tym samym `subscriptionId` w `_meta` po nowej notatce `memory_set`, bez
  treści zasobu; aktualizacja tego samego klucza daje `updated` bez
  `list_changed`; klient bez flagi nie dostaje nic; inny token nie dostaje
  nic; legacy sesja dostaje `sendResourceListChanged` dla nowej notatki i
  nie dostaje go przy aktualizacji treści.
- Docs: `console/docs/client-compatibility.md`,
  `console/docs/operator-runbook.md` sekcja 50, wpis w
  `console/CHANGELOG.md` pod 0.1.72.

## Bramki lokalne

Stan na 2026-12-18 (katalog `console/`):

- `npm run lint` — exit 0.
- `npm run build` — exit 0 (`build:client` i `build:server`).
- `npm run i18n:gate` — exit 0.
- `npm test` — exit 0 (`TEST_EXIT:0`, wszystkie 88 suit;
  `capability-gaps.test.ts` i `transport-conformance.test.ts` przechodzą).
- `npm run verify:docs` (z `agent-env-mcp-server/`) — exit 0 (29 plików,
  170 linków, 382 narzędzia w 52 grupach, 88 suit).
- `npm run check:facts` — exit 0.
- `npm run security:scan` — exit 0 (`high=0 medium=74 files=285 packages=394`);
  `console/docs/proof-security/dependency-scan.md` odświeżony przez skan i w
  commicie.

Bez nowej suity (88), bez nowego narzędzia (378/52), bez nowej zależności,
bez `npm publish`, tagu i force push.

## CI

Commit R164 i stan CI opisane w raporcie końcowym po pushu na `main`.
