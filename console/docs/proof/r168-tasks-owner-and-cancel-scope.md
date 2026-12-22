# R168 — właściciel zadania Tasks i scope anulowania w konsoli (L3 i L4)

Data: 2026-12-18. Zakres: luki L3 (P1) i L4 (P2) z
`console/docs/research/round18-2026-12.md`. Wersja 0.1.72, 382 narzędzia w 52
grupach, 88 suit, bez nowej zależności, bez zmian `TASK_TOOLS`, TTL, tworzenia i
restartu zadań, `GET /api/tasks`, `task.finished`, rankingu ani zestawów
pomiarowych.

## Co było niezgodne

- L3: `tasks/get`, `tasks/update` i `tasks/cancel` w rozszerzeniu Tasks
  sprawdzały tylko erę 2026 i deklarację capability, a nie `record.tokenId`.
  Token B, znając `taskId`, mógł odczytać, wznowić albo anulować zadanie tokenu
  A, a także zadanie z `tokenId: null`.
- L4: `POST /api/tasks/:taskId/cancel` w `console/server.ts` wymagał tylko
  `traces:read` i nie sprawdzał właściciela, więc token tylko do czytania mógł
  zatrzymać cudze zadanie.

## Co zmieniono

- `console/agent-env-mcp-server/src/lib/tasks-extension.ts`:
  `createTasksExtension(store, deps?)` przyjmuje opcjonalne
  `deps.access?: () => { tokenId: string | null; operator: boolean }`
  (domyślnie `{ tokenId: null, operator: false }`, fail-closed).
  `canAccessTask` przepuszcza operatora, zadanie z `tokenId: null` tylko dla
  operatora, a zwykłemu tokenowi tylko zadanie o zgodnym `record.tokenId`.
  Handlery `tasks/get`, `tasks/update` i `tasks/cancel` sprawdzają dostęp przed
  `store.answer`/`store.cancel`; cudze i nieznane zadanie zwraca ten sam
  `-32602 Task not found` bez ujawniania rekordu. Wygaśnięcie nadal daje
  `Task has expired`.
- `console/agent-env-mcp-server/src/runtime.ts`: dodano `tasksAccess` obok
  `eventsAccess` (`tokenId` z request state albo `options.mrtr.tokenId`,
  `operator` z request state albo `options.artifactOperator`) i przekazano
  `{ access: () => tasksAccess }` do `createTasksExtension`.
- `console/server.ts`: `POST /api/tasks/:taskId/cancel` wymaga
  `requireScope('traces:write')`. Dla tokenu nie-admin z `tokenId` sprawdza
  właściciela zadania i zwraca 404 `Task not found` bez mutacji dla cudzego lub
  bez właściciela (`tokenId: null`); sesja operatora/admin (`role: admin`) jest
  bez ograniczenia. Nieznane nadal 404, wygasłe 410, odpowiedź 200 bez zmian.
  `GET /api/tasks` i pozostałe endpointy bez zmian.
- `console/tests/self-improvement.test.ts` (istniejąca suita P5, HTTP/MCP):
  obcy token dostaje `-32602` na `tasks/get`, `tasks/update` i `tasks/cancel` i
  nie widzi rekordu, a zadanie zostaje `working`; właściciel przechodzi
  `get`/`update`/`cancel`; sesja operatora widzi i anuluje cudze zadanie;
  zadanie z `tokenId: null` jest tylko dla operatora; test restartu używa
  właściciela. Dla REST: token z `traces:read` dostaje 403
  `AUTH_SCOPE_REQUIRED` z `requiredScopes: ["traces:write"]` i zadanie zostaje
  `working`; obcy token z `traces:write` dostaje 404; właściciel z
  `traces:write` i sesja operatora dostają 200; nieznane 404, wygasłe 410.
- Docs: `console/docs/operator-runbook.md` sekcja 33 (właściciel zadania,
  tabela błędów, scope i właściciel w panelu anulowania) oraz wpis w
  `console/CHANGELOG.md` pod 0.1.72.

Panel konsoli (`console/src/components/TaskQueuePanel.tsx` → `apiRequest`)
używa tokenu sesji operatora (`inMemoryBearerToken` ustawiany z `sessionToken`
w `console/src/App.tsx`), więc ma scope `admin` i przechodzi nowe sprawdzenie.

## Bramki lokalne

Stan na 2026-12-18 (katalog `console/`):

- `npm run lint` — exit 0.
- `npm run build` — exit 0 (`build:client` i `build:server`).
- `npm run i18n:gate` — exit 0.
- `npx tsx tests/self-improvement.test.ts` — exit 0 (wszystkie 88 suit).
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

Commit R168 i stan CI opisane w raporcie końcowym po pushu na `main`.
