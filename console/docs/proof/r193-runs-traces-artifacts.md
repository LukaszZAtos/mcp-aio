# R193 — izolacja artefaktów na `GET /api/runs/:id` i `GET /api/traces/:id` (L1 rundy 21)

Data: 2026-12-18. Punkt wyjścia: `f85c7ae8` (R190) na `main`. Zakres: luka L1
(P1) z `console/docs/research/round21-2026-12.md`. Wersja 0.1.72, 381
narzędzi / 52 grupy / 88 suit, bez nowej zależności, bez zmian rankingu,
progów ani zestawów pomiarowych.

## Co było niezgodne

- `GET /api/runs/:id` wołało `stores.artifacts.list({ sessionId: run.sessionId,
  limit: 50 })` bez `access` (`console/server.ts:2855`), a `GET /api/traces/:id`
  wołało `stores.artifacts.list({ sessionId: event.sessionId, limit: 50 })` bez
  `access` (`console/server.ts:5444`). Obie trasy wymagają tylko `traces:read`,
  więc token widział metadane artefaktów innych tokenów w swojej odpowiedzi,
  mimo że R182 domknęło `/api/artifacts*` i `stats(access)`.
- Pozostałe wywołania listujące artefakty sprawdzone: `artifact_list`
  (`console/agent-env-mcp-server/src/tools/artifacts.ts:38-44`) i plansza
  `agentenv://artifacts` przekazują `access` od R173/R182; w
  `console/agent-env-mcp-server/src/runtime.ts` nie ma wywołań `artifacts.list`
  ani `stats`; `/api/artifacts`, `/api/artifacts/:id`,
  `/api/artifacts/:id/grep` i `DELETE /api/artifacts/:id` (admin) bez zmian.

## Co zmieniłem

- `console/server.ts`: w `GET /api/runs/:id` i `GET /api/traces/:id`
  `stores.artifacts.list(...)` dostaje `access: artifactAccessFor(req)` — ten
  sam helper co w R182 (`ownerId` tokenu albo `operator: true` dla admina).
  Kształt odpowiedzi dla właściciela i admina bez zmian; obcy token nie dostaje
  cudzego artefaktu na liście (`artifacts`/`sessionArtifacts`), artefakty
  właściciela zostają widoczne.
- `console/tests/large-results.test.ts`: import `RunStore`; w sekcji 4b (R182)
  dodano run w sesji `r182-rest-a` (właściciel: token A) i sprawdzenie
  `GET /api/runs/:id` oraz `GET /api/traces/:id` (ślad pobrany z
  `GET /api/traces?sessionId=r182-rest-a`): token A widzi `restA`, token B nie
  widzi `restA` ani `restB`, admin widzi `restA`. Istniejące asercje R182 i
  R173/R86 bez osłabienia.
- Dokumentacja: `console/docs/large-results.md` (własność także w run/trace),
  `console/docs/operator-runbook.md` sekcja 52 (R193), status L1 w
  `console/docs/research/round21-2026-12.md`, wpis w `console/CHANGELOG.md`
  pod 0.1.72.

## Testy i bramki lokalne

Stan na 2026-12-18:

- `npx tsx tests/large-results.test.ts` — exit 0 (`large-results.test.ts: ok`).
- `npm run lint` (console) — exit 0.
- `npm run build` (console) — exit 0 (`server.mjs=3602.3KiB`,
  `stdio.mjs=5049.1KiB`).
- `npm run i18n:gate` (console) — exit 0 (`103 UI files`, 96 allowlisted texts,
  3 allowlisted paths).
- `npm run security:scan` (console) — exit 0 (`high=0 medium=74 files=285
  packages=394`); `docs/proof-security/dependency-scan.md` odświeżony.
- Pełne `npm test` w `console/` (88 suit) — exit 0 (`TEST_EXIT=0`).
- `npm test` w `agent-env-mcp-server/` — exit 0 (build, `test:gate`,
  `verify:registry`, `verify:docs`, smoke; 557 passed, 0 failed).
- `npm run check:facts` w katalogu głównym repo — exit 0 (0.1.72, 381
  narzędzi, 52 grupy, 88 suit, 7 profili).
- `npm run verify:docs` w `agent-env-mcp-server/` — exit 0 (29 plików, linki,
  liczby i status wersji zgodne).

## Uwagi

- To nie domyka L2 z rundy 21: runy i trace'y nadal nie mają właściciela, więc
  obcy token widzi sam run/ślad, tylko bez cudzej listy artefaktów. L2 zostaje
  otwarte w `console/docs/research/round21-2026-12.md`.
