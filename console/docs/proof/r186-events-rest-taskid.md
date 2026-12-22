# R186 — izolacja REST Events per token i 128-bitowe `taskId` (L6 + L7 rundy 20)

Data: 2026-12-18. Wersja 0.1.72, 382 narzędzia w 52 grupach, 88 suit, bez nowej
zależności. Luki L6 i L7 z `console/docs/research/round20-2026-12.md` (P3).

## L6 — REST `/api/events/subscriptions` i `/api/events/deliveries`

**Było:** obie trasy `GET` w `console/server.ts` wymagały tylko `traces:read`,
ale wołały `stores.webhooks.list({ operator: true })` i
`stores.webhooks.listDeliveries({ access: { operator: true }, ... })`, a
`eventNameResolver(rows)` rozwiązywał nazwy eventów z `operator: true`. Token
agenta widział więc metadane subskrypcji (bez URL/sekretu) i dostaw innych
tokenów, a `summary` liczyło cudze próby.

**Zmiana w `console/server.ts`:**

- `/api/events/subscriptions`: `caller = (req as Request & { caller:
  AuthenticatedCaller }).caller`, `access = { ownerId: caller.tokenId ?? null,
  operator: caller.role === 'admin' }`, `stores.webhooks.list(access)`.
- `/api/events/deliveries`: ten sam `access` do
  `stores.webhooks.listDeliveries({ access, ...parsed.query })` oraz do
  `eventNameResolver(rawRows, access)`.
- `eventNameResolver` przyjmuje `access` i przekazuje go do
  `stores.webhooks.list(access)` i `stores.events.list({ access, ... })`.
- `/api/events/replay` jest `requireScope('admin')`, więc woła resolver z
  `{ ownerId: null, operator: true }` (pełny widok operatora bez zmian).
- `WebhookStore.list`, `listDeliveries` i `EventStore.list` już filtrowały po
  `EventAccess`; `listDeliveries` liczy `summary`, `cursor`, `hasMore` i
  `truncated` na przefiltrowanym zbiorze, a cudzy `subscriptionId` kończy się
  `404 subscription_unknown` (brak wycieku istnienia).

**Test (`console/tests/deliveries.test.ts`):** seed ma teraz drugi token
`deliveries-other`, subskrypcję `wsub_other` i dostawę `wdel_2_other` (obok
`wsub_test`/`wdel_1_abc` tokenu `reader`). Sprawdzone: token `other` widzi
tylko `wsub_other` i `wdel_2_other`, `summary` = `{ attempts: 1, delivered: 0,
failed: 1, byResult: { failed: 1 } }`, `hasMore: false`, brak `wdel_1_abc` w
odpowiedzi, `subscriptionId=wsub_test` → 404 `subscription_unknown`; sesja
admina widzi obie subskrypcje i obie dostawy oraz `summary.attempts = 2`
(`delivered: 1`, `failed: 1`). Wcześniejsze asercje `reader` (tylko własna
subskrypcja i dostawa) pozostały bez zmian.

## L7 — 128-bitowe `taskId`

**Było:** `console/agent-env-mcp-server/src/store/task-jobs.ts` generował
`task_${now.toString(36)}${randomBytes(5).toString('hex')}` — 40 bitów
losowości plus przewidywalny timestamp.

**Zmiana:** `taskId: \`task_${randomBytes(16).toString('hex')}\`` — 32 znaki
hex (128 bitów), prefiks `task_` bez zmian, bez timestampu. Odczyt ID nie
parsuje formatu: `fileOf`/`normalize` przyjmują zapisane w rekordzie `taskId`,
więc stare ID `task_<base36><10 hex>` działają dalej. TTL, `pruneExpired`,
kształt odpowiedzi `tasks/get`, `tasks/update`, `tasks/cancel` i REST
`/api/tasks` bez zmian.

**Testy:**

- `console/tests/task-queue.test.ts` (nowy test R186): 24 utworzone zadania
  mają `/^task_[0-9a-f]{32}$/`, są unikalne i żadne nie zaczyna się od
  `task_${now.toString(36)}`; stary zapis `task_mslqi5lf2bac53eed` czyta się
  przez `get` i anuluje przez `cancel`; stary przeterminowany rekord
  `task_legacy00000000deadbeef` jest usuwany przez `pruneExpired`.
- `console/tests/self-improvement.test.ts` (sekcja P5, obok R177): nowe ID ma
  32 znaki hex; legacy plik `task_mslqi5lf2bac53eed` przechodzi `tasks/get`
  (`status: working`), `tasks/update` (`inputResponses: {}`, bez błędu),
  `tasks/cancel` (rekord `cancelled`) i jest widoczny w `GET /api/tasks` razem
  z nowym ID.
- Testy R168 i R177 pozostały bez osłabienia.

## Bramki

| Bramka | Wynik |
| --- | --- |
| `npm run lint` (console) | exit 0 |
| `npm run build` (console) | exit 0 |
| `npm run i18n:gate` (console) | exit 0 |
| pełne `npm test` (console, 88 suit) | exit 0 |
| `npm run security:scan` | exit 0, `high=0` (medium=74, files=285, packages=393) |
| `npm test` (agent-env-mcp-server) | exit 0 |
| `npm run check:facts` | exit 0 |
| `npm run verify:docs` (agent-env-mcp-server) | exit 0 |

## Pliki

- `console/server.ts`
- `console/agent-env-mcp-server/src/store/task-jobs.ts`
- `console/tests/deliveries.test.ts`
- `console/tests/task-queue.test.ts`
- `console/tests/self-improvement.test.ts`
- `console/docs/events.md`, `console/docs/operator-runbook.md` (sekcja 54),
  `console/docs/research/round20-2026-12.md`, `console/CHANGELOG.md`
- `console/docs/proof/r186-events-rest-taskid.md` (ten plik)
