# R182 — izolacja artefaktów per token na REST `/api/artifacts*` (L1 rundy 20)

Data: 2026-12-18. Punkt wyjścia: `c352659` (R178, zawiera R176/R177).
Zakres: luka L1 (P1) z `console/docs/research/round20-2026-12.md`. Wersja
0.1.72, 382 narzędzia w 52 grupach, 88 suit, bez nowej zależności, bez zmian
rankingu, progów ani zestawów pomiarowych.

## Co było niezgodne

- `GET /api/artifacts`, `GET /api/artifacts/:id` i
  `POST /api/artifacts/:id/grep` wymagały tylko `traces:read`, ale wołały
  `ArtifactSpillStore.list`, `stats`, `readLines` i `grep` bez `access`.
  Token z `traces:read` widział listę, statystyki, treść i wyniki `grep`
  artefaktów innych tokenów. R173 domknęło `/api/mcp/resources` i
  `/api/tasks`, ale nie te trasy.
- `ArtifactSpillStore.stats()` nie miał filtra właściciela: sumował wszystkie
  artefakty także wtedy, gdy lista była już filtrowana (`artifact_list`,
  plansza `agentenv://artifacts`, REST).
- `DELETE /api/artifacts/:id` już wymagało `admin`; pozostałe trasy
  `/api/artifacts*` w `console/server.ts` to tylko te trzy odczyty i delete,
  więc nie było innej trasy do domknięcia.

## Co zmieniono

- `console/server.ts`: nowy helper `artifactAccessFor(req)` (obok
  `bearerHash`) zwraca `{ ownerId: null, operator: true }` dla `role: admin`
  oraz `{ ownerId: caller.tokenId ?? 'tok_' + bearerHash(req), operator: false }`
  dla tokenu. `GET /api/artifacts` przekazuje `access` do `list` i
  `stats(access)`, `GET /api/artifacts/:id` do `readLines`, a
  `POST /api/artifacts/:id/grep` do `grep`. Cudzy albo nieistniejący
  identyfikator daje ten sam `404` bez treści; właściciel i admin dostają
  dotychczasowe kształty odpowiedzi. `DELETE /api/artifacts/:id` nadal wymaga
  `admin` i działa bez zmian.
- `console/agent-env-mcp-server/src/store/artifacts.ts`:
  `stats(access?: ArtifactAccess)` filtruje przez `pruneUnauthorized` przed
  sumowaniem; wywołanie bez `access` zachowuje globalny widok operatora.
- `console/agent-env-mcp-server/src/tools/artifacts.ts` i `resources.ts`:
  `artifact_list` i plansza `agentenv://artifacts` przekazują ten sam `access`
  do `stats(access)`, więc statystyki liczą tylko widoczne artefakty.
- `console/tests/large-results.test.ts`: tokeny `apiReaderA` i `apiReaderB` z
  `mcp:call` + `traces:read` tworzą po jednym artefakcie z `big.txt`. Test
  sprawdza: listę A bez artefaktu B i odwrotnie, `stats.totalArtifacts = 1` i
  `totalBytesStored` właściciela, `GET`/`grep` cudzego artefaktu = 404 bez
  `artifact`, `GET`/`grep` własnego = 200 z treścią/`totalMatches`, admin widzi
  oba na liście i czyta oba, `DELETE` artefaktu B przez A = 403. Testy R173 i
  R86 bez osłabienia.
- Dokumentacja: `console/docs/large-results.md` (własność także na REST),
  `console/docs/operator-runbook.md` sekcja 52, status L1 w
  `console/docs/research/round20-2026-12.md`, wpis w `console/CHANGELOG.md`
  pod 0.1.72. Przy okazji `verify:docs` wymusiło poprawę cytowanych ścieżek i
  pisowni liczb w rundzie 20 (`store/...` -> pełne ścieżki repozytorium,
  `webhooks.json` zamiast ścieżki katalogu stanu, „3/5 narzędzi” zamiast
  `N tools` w polskim tekście); merytoryka luk bez zmian.

## Testy i pokrycie

`npx tsx tests/large-results.test.ts` — exit 0 (`large-results.test.ts: ok`).
Nowy blok 4b obejmuje oba kierunki izolacji, listę, `GET`, `grep`, `stats`
właściciela, widok admina i `DELETE` agenta. Pozostałe bloki R86/R173 (MCP
`resources/read`, `artifact_list`, `resource_link`, TTL/limity) przeszły.

## Bramki lokalne

Stan na 2026-12-18:

- `npm run lint` (console) — exit 0.
- `npm run build` (console) — exit 0 (`server.mjs=3593.1KiB`,
  `stdio.mjs=5039.4KiB`).
- `npm run i18n:gate` (console) — exit 0 (`103 UI files`, 96 allowlisted
  texts, 3 allowlisted paths).
- `npx tsx tests/large-results.test.ts` — exit 0.
- `npm test` (console, pełne 88 suit) — exit 0 (`TEST_EXIT=0`).
- `npm run security:scan` (console) — exit 0
  (`high=0 medium=74 files=285 packages=391`); `docs/proof-security/dependency-scan.md`
  odświeżony (156 697 linii źródła).
- `npm test` w `agent-env-mcp-server/` — exit 0 (build, `test:gate`,
  `verify:registry`, `verify:docs`, smoke; 557 testów).
- `npm run check:facts` (katalog główny repo) — exit 0 (0.1.72, 382 narzędzia,
  52 grupy, 88 suit, 7 profili).
- `npm run verify:docs` w `agent-env-mcp-server/` — exit 0 (po dodaniu proof i
  korekcie cytowań w rundzie 20).

Bez nowej suity (88), bez nowego narzędzia (378/52), bez nowej zależności,
bez zmian progów, rankingu i zestawów pomiarowych, bez `npm publish`, tagu i
force push.

## CI

Commit R182 i stan CI opisane w raporcie końcowym po pushu na `main`.
