# R173 — izolacja per token w konsoli: eksplorator zasobów/promptów i `GET /api/tasks` (L1 i L4)

Data: 2026-12-18. Zakres: luki L1 (P1) i L4 (P2) z
`console/docs/research/round19-2026-12.md`. Wersja 0.1.72, 382 narzędzia w 52
grupach, 88 suit, bez nowej zależności, bez zmian `resources/read` na `/mcp`,
rankingu narzędzi, progów ani zestawów pomiarowych.

## Co było niezgodne

- L1: `withInMemoryMcpClient` w `console/server.ts` budował serwer MCP bez
  tożsamości wywołującego, więc `artifactAccess.ownerId` było `null`, a
  `operator` było `false`. `canAccessArtifact` w
  `console/agent-env-mcp-server/src/store/artifacts.ts` traktuje `ownerId: null`
  jak pełny dostęp. Endpointy `GET /api/mcp/resources`,
  `POST /api/mcp/resources/read`, `GET /api/mcp/prompts` i
  `POST /api/mcp/prompts/get` mają tylko `traces:read`, więc wąski token mógł
  wylistować planszę `agentenv://artifacts` i odczytać pełną treść
  `agentenv://artifacts/<id>/content` innego tokenu.
- L4: `GET /api/tasks` w `console/server.ts` wołał
  `stores.taskJobs.page(...)` bez filtra właściciela. Token z `traces:read`
  widział `taskJobs`, `taskSummary` i `taskPage` wszystkich tokenów.

## Co zmieniono

- `console/server.ts`: `withInMemoryMcpClient(fn, caller?, req?)` wylicza
  `artifactOperator = caller?.role === 'admin'` i `callerId = caller.tokenId ??
(tok_<hash> dla nie-admina)` i przekazuje oba do `buildMcpServerInstance`.
  Endpointy `GET /api/mcp/resources`, `POST /api/mcp/resources/read`,
  `GET /api/mcp/prompts` i `POST /api/mcp/prompts/get` przekazują `caller` z
  `req` i `req`. `enforcePolicyGates: false` i wywołanie z
  `POST /api/tool-search-probe` bez tożsamości zostały bez zmian.
- `console/server.ts`: `GET /api/tasks` dla `caller.role !== 'admin'` przekazuje
  `ownerTokenId = caller.tokenId ?? ''` do `stores.taskJobs.page(...)`; dla
  admina `null` (bez filtra). Filtr działa przed licznikami i paginacją, więc
  `taskSummary` i `taskPage.matched` liczą tylko widoczne wiersze. Kształt
  odpowiedzi bez zmian.
- `console/agent-env-mcp-server/src/store/task-jobs.ts`: `TaskJobStore.page()`
  przyjmuje opcjonalny `ownerTokenId: string | null = null`; gdy nie jest
  `null`, rekordy innego właściciela są pomijane przed licznikami i dopasowaniem.
  `tokenId` jest w wewnętrznym wierszu tylko do filtra i nie trafia do
  `page().items`.
- `console/tests/large-results.test.ts`: token `agent` z samym `traces:read`
  nie widzi artefaktu tokenu A na liście `GET /api/mcp/resources` ani na
  planszy `agentenv://artifacts`, a `POST /api/mcp/resources/read` na
  `agentenv://artifacts/<id>/content` zwraca 404; token `admin` nadal widzi
  artefakt na liście (test R86 operatora bez zmian).
- `console/tests/self-improvement.test.ts` (sekcja P5/R168): token A z
  `traces:read`/`traces:write` tworzy zadanie; token B z samym `traces:read`
  nie widzi go w `GET /api/tasks` (`taskJobs`, `taskSummary.total = 0`,
  `taskPage.matched = 0`); token A widzi swoje (`total = 1`, `matched = 1`);
  admin widzi wszystkie; `POST /api/tasks/:taskId/cancel` dla B nadal 403.
- Docs: `console/docs/operator-runbook.md` sekcja 33 (filtr właściciela w
  `GET /api/tasks`) i nowa sekcja 51 (eksplorator zasobów/promptów z
  tożsamością wywołującego) oraz wpis w `console/CHANGELOG.md` pod 0.1.72.

## Bramki lokalne

Stan na 2026-12-18 (katalog `console/`):

- `npm run lint` — exit 0.
- `npm run build` — exit 0 (`build:client` i `build:server`).
- `npm run i18n:gate` — exit 0.
- `npx tsx tests/large-results.test.ts` — exit 0.
- `npm test` — exit 0 (`TEST_EXIT=0`, wszystkie 88 suit).
- `npm run security:scan` — exit 0 (`high=0 medium=74 files=285 packages=394`);
  `console/docs/proof-security/dependency-scan.md` odświeżony przez skan i w
  commicie.
- `npm test` w `agent-env-mcp-server/` — exit 0 (build, testy gate,
  verify:registry, verify:docs, smoke).
- `npm run check:facts` (katalog główny repo) — exit 0 (382 narzędzia, 53 grupy,
  88 suit, 0.1.72).

Bez nowej suity (88), bez nowego narzędzia (378/52), bez nowej zależności,
bez zmian progów i zestawów pomiarowych, bez `npm publish`, tagu i force push.

## CI

Commit R173 i stan CI opisane w raporcie końcowym po pushu na `main`.
