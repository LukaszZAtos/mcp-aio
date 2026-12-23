# R194 — właściciel w trace/run i filtr per token na trasach `traces:read`

Data: 2026-12-18. Repo: `LukaszZAtos/mcp-aio`, `main`. Wersja 0.1.72,
382 narzędzia w 53 grupach, 88 suit bez zmian; bez zmian bramek i progów, bez
`npm publish`, tagów i force push.

## Problem

`TraceEvent` (`console/agent-env-mcp-server/src/store/traces.ts`) i
`AgentRunRecord` (`console/agent-env-mcp-server/src/store/runs.ts`) nie miały
właściciela. Trasy REST wymagające tylko `traces:read` czytały oba magazyny
globalnie: `/api/overview` zwracało cudze runy (`prompt`, `steps`,
`finalOutput`), zgody i refleksje, a `/api/runs`, `/api/traces`, `/api/costs`,
`/api/audit` i trasy operatorowe udostępniały dane innych tokenów.

## Co zmieniłem

### Magazyny i wspólny dostęp

- Nowy `console/agent-env-mcp-server/src/store/access.ts`: `OwnerAccess`
  (`{ ownerId?, operator? }`) i `canAccessOwner(ownerTokenId, access)`:
  - brak `access` lub `operator: true` → widok operatora (zgodność wewnętrznych
    wywołań),
  - token: tylko rekord z `tokenId === ownerId`; wpisy `null`/bez pola nie są
    widoczne dla tokenu,
  - stary wpis bez `tokenId` jest traktowany jak `null` (tylko admin/operator).
- `TraceEvent.tokenId?: string | null`. `TraceStore.record` zapisuje pole, gdy
  zostało przekazane. `TraceReadFilter.access` filtruje `read` i `analyze`;
  `summary(access)`, `sessionTokenUsage(sessionId, access)` i
  `tokenSavingsReport({ access })` filtrują z tym samym helperem.
  `tokenBudgetStatus` przyjmuje opcjonalny `access`.
- `AgentRunRecord.tokenId?: string | null`. `RunStore.list(limit, access)` i
  `RunStore.get(id, access)` filtrują przez `canAccessOwner`; `RunStore.create`
  przyjmuje `tokenId` i deduplikuje `idempotencyKey` tylko w obrębie tego
  samego właściciela.

### Zapis tożsamości wywołania

- `console/agent-env-mcp-server/src/lib/tracing.ts`: opcjonalny
  `tokenId?: string | null | (() => string | null)` w
  `wrapToolHandlerWithTracing`, `installToolTracing` i `installToolsListTracing`;
  wszystkie wpisy trace (odmowa budżetu, sukces, błąd, `tools/list`) dostają
  `tokenId` bieżącego wywołania.
- `console/agent-env-mcp-server/src/runtime.ts`: `traceTokenId()` czyta
  `mcpRequestStateStorage.getStore()?.tokenId ?? options?.mrtr?.tokenId ?? null`
  (dla serwera z cache per żądanie), przekazuje getter do `tracing` i do
  dwóch wpisów odmów rate-limit/agent-limit; hook `agentRunHook` dla workflow
  dostaje `tokenId` wywołania.
- `console/server.ts` / `console/src/server/ai-engine.ts`: `startRun` przyjmuje
  `tokenId` i przekazuje do `RunStore.create`; sesyjne trace'y start/end i
  serwer MCP uruchomionego runu dostają `mrtr.tokenId` właściciela runu.
  `/api/tools/invoke` i explorer MCP przekazują `mrtr` z tokenem callera;
  wpisy trace w `/api/cloudflare/deploy` i bramce MCP-bridge zapisują
  `caller.tokenId ?? null`.

### Trasy `console/server.ts`

Nowy helper `ownerAccessFor(req)` (ten sam co `artifactAccessFor`): admin/rola
operatora → `{ operator: true }`, token → `{ ownerId: tokenId ?? hash bearer,
operator: false }`.

Filtrowane przez `access`:

- `GET /api/overview` — `traces.summary(access)`, `runs.list(20, access)`, a dla
  nie-admina `pendingApprovals` i `recentReflections` tylko dla sesji własnych
  runów/trace'ów (i `defaultSessionId`), liczniki własne.
- `GET /api/runs` (`runs.list(60, access)`), `GET /api/runs/:id`
  (`runs.get(id, access)` + `traces.read({ access })`; obcy run → 404; artefakty
  z R193 bez zmian).
- `GET /api/traces` (`read` i `analyze` z `access`), `GET /api/traces/:id`
  (`read` z `access`; obcy trace → 404; artefakty z R193 bez zmian).
- `GET /api/costs` — `read(2000, access)`, `tokenSavingsReport(access)`,
  `buildUsageBudget(..., access)` (wspólny helper `sessionTokenUsage` + `read`);
  nie-admin nie odczyta cudzej sesji przez `?sessionId`.
- `GET /api/audit` i `GET /api/audit/export.csv` — `read(5000, access)`.
- `GET /api/timeline/sessions` i `/:id` — `listTimelineSessions` /
  `buildAgentTimelineDetail` z `access`; refleksje w podsumowaniu tylko z
  widocznych sesji.
- `GET /api/agents/health`, `GET /api/analytics/performance-heatmap` —
  `read`/`runs.list` z `access`, evalResults/handover filtrowane do widocznych
  sesji.
- `GET /api/mcp/resilience`, `GET /api/tools/catalog`,
  `POST /api/policies/simulate`, `GET /api/profiler/report`,
  `POST /api/profiler/estimate-cost` — `access` przekazane do store'ów/funkcji
  (profiler i `estimateTaskCost` dostały opcjonalny `access`).

Trasy bez naturalnego właściciela — `requireOperatorRole` po
`requireScope('traces:read')` (rola admin/operatora; zwykły token dostaje 403,
dotychczasowy scope i źródłowy string testu `/api/feedback` bez zmian):

- `/api/batches`, `/api/batches/resource-governor`,
  `/api/batches/load-balancer/evaluate`, `/api/batches/:id`,
  `/api/dojo/auto-scale`, `/api/dojo/auto-scale/simulate`,
  `/api/dojo/compare`, `/api/dojo/health-guardian`, `/api/dojo/health-guardian/logs`,
  `/api/dojo-scheduler/tasks`, `/api/dojo/session-report/history`,
  `/api/dojo/session-report/export`, `/api/dojo/session-report/download/:runId`,
  `/api/collaborations`, `/api/collaborations/:id`, `/api/interaction-logs`,
  `/api/feedback`, `/api/reflections`, `/api/goals`, `/api/goals/:id`,
  `/api/goals/:id/brief`, `/api/timeline/replays`,
  `/api/timeline/sessions/:id/replays`, `/api/traces/prompt-optimizer`,
  `/api/traces/prompt-optimizer/optimize`, `/api/orchestrator/projects`,
  `/api/orchestrator/projects/:id/peer-reviews`, `/api/orchestrator/governor`,
  `/api/orchestrator/projects/:id/autonomous-swarm`,
  `/api/orchestrator/autonomous-swarm/analytics`, `/api/coordination-hub`,
  `/api/coordination-hub/bundles/match-task`, `/api/coordination-hub/playbooks`,
  `/api/coordination-hub/universal-registry`, `/api/coordination-hub/env-packs`,
  `/api/behavior-audit`, `/api/overview/executive-summary`.

Nie zmieniono MCP tooli ani ról/scopów; `requireScope` bez zmian. Decyzja o
docelowym modelu uprawnień `traces:read` należy do Lukasza — to wariant
bezpieczny (właściciel + admin widzi wszystko, trasy bez właściciela tylko dla
operatora).

## Test

`console/tests/large-results.test.ts`:

- `mintDetails` zwraca teraz także `record.id` tokenu (użyte jako `tokenId` runu
  A); dotychczasowy `mint` bez zmian dla reszty testu.
- Sekcja R193: run A ma `tokenId` tokenu A; token B dostaje 404 na
  `/api/runs/:id` i `/api/traces/:id` (zamiast 200 z pustymi artefaktami), admin
  i właściciel widzą 200 + artefakt.
- Sekcja R194: legacy run (`runStore.create` bez `tokenId`) i legacy trace
  (`TraceStore.record` bez `tokenId`, sesja `r194-legacy-session`); token B nie
  widzi A ani legacy w `/api/runs`, `/api/traces`, `/api/overview`, `/api/costs`
  i `/api/audit`; token A widzi swój run/trace/overview/costs/audit i nie widzi
  legacy; admin widzi wszystkie rekordy; okno `?sessionId=r182-rest-a` na
  `/api/costs` dla B daje `session: null`; `/api/reflections` i `/api/goals` dla
  B dają 403, dla admina 200.

Uruchomione ręcznie przed pełną bramką:

- `npx tsx tests/large-results.test.ts` — exit 0 (`large-results.test.ts: ok`).
- `npx tsx tests/audit.test.ts` — exit 0.
- `npm run lint` — exit 0.

## Bramki lokalne

Wszystkie uruchomione po `git pull --rebase origin main` (R186 `c63f958c`
wprowadziło konflikt autostash w `runtime.ts`, `console/server.ts`,
`console/src/server/ai-engine.ts` i `dependency-scan.md`; konflikty rozwiązano
z zachowaniem zmian R186 i R194, m.in. `autoSelectSkill` w `POST /api/runs` oraz
status `session-end` z R186 obok `tokenId`). Przed commitem na `main` doszły
jeszcze R192, R191 i R196; konflikty w `console/CHANGELOG.md` i
`console/docs/research/round21-2026-12.md` rozwiązano z zachowaniem wpisów
R191/R196 oraz statusów L2 (R194), L5 i L7 (R196), a bramki poniżej uruchomiono
ponownie na końcowym drzewie:

- `console`: `npm run lint` — exit 0.
- `console`: `npm run build` — exit 0 (`dist/` i `dist-server/`).
- `console`: `npm run i18n:gate` — exit 0 (98 allowlisted texts). Po merge'u R186
  bramka zgłaszała 3 napisy wprowadzone na `main` (`Session changed` w
  `src/lib/api.ts`, `Requested skill version is unavailable` i `Requested skill
  is unavailable` w `src/server/ai-engine.ts`); dodano je do
  `scripts/i18n-allow-hardcoded.json` z powodem (błędy API/AbortError, nie tekst
  UI). R192 na `main` wniosło te same trzy wpisy, więc w końcowym commicie ten
  plik nie ma diffu względem `main`.
- `console`: pełne `npm test` (88 suit) — exit 0, `ALL 88 ALL-IN-ONE MCP
  PLATFORM TEST SUITES PASSED` (w tym R194 `large-results.test.ts`, R186
  `deliveries.test.ts`/`events-extension.test.ts`, R193 i `lazy-tools.test.ts`).
  Po merge'u R186/external-skills test `lazy-tools.test.ts` wykrył nieodświeżony
  `console/docs/proof-agent-ux/tools-snapshot.json` (nowe pola `path` i `query`
  w `skill_import` ze zmian na `main`); snapshot odświeżono zgodnie z opisem
  skryptu (`npx tsx scripts/agent-ux-snapshot.mts --write`, tylko `skill_import`
  w profilach `minimal`, `research`, `full`), bez zmian w narzędziach. R192 na
  `main` wniosło takie samo odświeżenie, więc w końcowym commicie snapshot nie
  ma diffu względem `main`.
- `console`: `npm run security:scan` — exit 0, `high=0 medium=74 files=286
  packages=394`, odświeżony `console/docs/proof-security/dependency-scan.md`.
- `agent-env-mcp-server`: `npm test` — exit 0 (`PORT=39876 npm test`; na
  współdzielonej VM port 3000 trzyma obcy statyczny serwer HTTP, więc bez
  nadpisania `PORT` dwa testy `doctor` dostają HTTP 501 zamiast ostrzeżenia;
  nadpisanie `PORT` nie zmienia kodu ani testów), 39/39 testów, 557/557 smoke,
  `verify:registry` i `verify:docs` OK.
- katalog główny: `npm run check:facts` — exit 0 po odświeżeniu snapshotu
  (0.1.72, 382 narzędzia / 53 grupy / 88 suit / 7 profili).
- `agent-env-mcp-server`: `npm run verify:docs` — exit 0 (29 plików).
