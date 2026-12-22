# R202 — trasy analityczne wymagają `admin` (L1 rundy 22)

Data: 2026-12-18. Repo: `LukaszZAtos/mcp-aio`, `main`. Wersja 0.1.72,
382 narzędzia w 52 grupach, 88 suit bez zmian; bez zmian bramek i progów, bez
`npm publish`, tagów i force push.

## Problem

Luka L1 z rundy 22 (`console/docs/research/round22-2026-12.md`): trasy
analityczne z `requireScope('traces:read')` zwracały globalne agregaty z
trace'ów, runów i innych magazynów operatora:

- `GET /api/pattern-analyzer` — sekwencje narzędzi, `sessionId`, błędy i wnioski
  o makrach z trace'ów i runów wszystkich tokenów.
- `GET /api/roi/business-case` — raport ROI z `traces.summary()`, runów,
  artefaktów, dziennika optymalizacji, makr i celów.
- `GET /api/product/metrics` — metryki produktu z trace'ów, outcomes, receipts,
  zgód, refleksji i promocji.
- `GET /api/skill-matrix` — macierz umiejętności z runów, orchestratora, goals
  i skilli.
- `GET /api/usage-learning` — globalny raport użycia narzędzi.

## Co zmieniłem

### `console/server.ts`

Do pięciu tras dodano `requireAdminScope` (z R198) po
`requireScope('traces:read')`:

- `GET /api/pattern-analyzer`,
- `GET /api/roi/business-case`,
- `GET /api/product/metrics`,
- `GET /api/skill-matrix`,
- `GET /api/usage-learning`.

Token z samym `traces:read` dostaje 403 `AUTH_SCOPE_REQUIRED` z
`requiredScopes: ['admin']` i hintem `Use an operator session or a token with
the "admin" scope.`; dotyczy to także tokenu z rolą `admin` bez scope `admin`
(tak jak w R198). Token z `admin` i sesja operatora (`sess_*`) działają bez
zmian, z tym samym raportem co dotąd.

Wybrano wariant z R198 (403 przez `requireAdminScope`), a nie opcjonalny
`access` w metodach agregujących, ponieważ część źródeł tych raportów nie ma
właściciela per token: usage learning ma jeden globalny stan, outcomes,
receipts, approvals, promocje, team skill matrix, makra i goals są wspólne dla
operatora. Filtr `access` tylko na trace'ach/runach nadal ujawniałby globalne
agregaty operatora. Panel tych widoków jest operatorski i korzysta z sesji
operatora lub tokenu z `admin` (jak w R198). `requireScope` globalnie, role,
MCP tools i trasy publiczne (`/api/toolchain`, `/api/tools/catalog`) bez zmian.
`POST /api/roi/config` już miał `requireScope('admin')`.

### Testy

- `console/tests/large-results.test.ts` (sekwencja R202): zapisuje w
  `TraceStore` odrębne sekwencje narzędzi dla tokenu A (`r202-agg-a`,
  `fs_list`/`fs_grep`) i tokenu B (`r202-agg-b`, `git_status`/`git_diff`) z
  `tokenId` oraz run tokenu B w sesji B. Token A, token B i
  `readOnlyAdminToken` (rola `admin`, tylko `traces:read`) dostają 403
  `AUTH_SCOPE_REQUIRED` z `requiredScopes` zawierającym `admin`, hintem z
  `admin`, niepustym `error` i bez ciągów `r202-agg-a`/`r202-agg-b` w treści.
  `adminToken` i sesja operatora dostają 200 na wszystkich pięciu trasach.
  Raport admina `/api/pattern-analyzer` zawiera obie sesje, `/api/runs`
  zawiera run tokenu B, `/api/roi/business-case` widzi co najmniej dwa runy,
  `/api/product/metrics` liczy co najmniej 12 zdarzeń trace, `/api/skill-matrix`
  ma pełną macierz, a `/api/usage-learning` ma `ok: true`.
- `console/tests/usage-learning.test.ts`: odczyt `GET /api/usage-learning`
  używa sesji operatora (`sessionToken`, scope `admin`) zamiast wąskiego
  tokenu testowego; test narzędzia MCP i raportu bez zmian.

### Dokumentacja

- `console/docs/research/round22-2026-12.md` — L1 oznaczone jako ✅ zamknięte w
  R202 (status, tabela, podsumowanie, rekomendacja, decyzje).
- `console/docs/operator-runbook.md` — `GET /api/product/metrics` wymaga
  `traces:read` i `admin` (sesja operatora lub token z `admin`).
- `console/docs/usage-learning.md` — `GET /api/usage-learning` wymaga
  `traces:read` i `admin`; token bez `admin` dostaje 403.
- `console/CHANGELOG.md` — wpis R202 pod 0.1.72.

## Bramki lokalne

Uruchomione na końcowym drzewie (2026-12-18):

- `console`: `npm run lint` — exit 0.
- `console`: `npm run build` — exit 0.
- `console`: `npm run i18n:gate` — exit 0 (104 UI files + server files, 98
  allowlisted texts, 3 allowlisted paths).
- `console`: pełne `npm test` (88 suit, w tym `self-improvement.test.ts` z
  produktem i ROI, `large-results.test.ts` i `usage-learning.test.ts`) — exit 0.
- `console`: `npm run security:scan` — exit 0, `high=0 medium=74 files=288
  packages=394`.
- `agent-env-mcp-server`: `PORT=39876 npm test` — exit 0 (557 passed,
  0 failed, w tym `verify:docs`).
- `agent-env-mcp-server`: `npm run verify:docs` — exit 0 (29 files).
- root: `npm run check:facts` — exit 0 (0.1.72, 382 narzędzia / 52 grupy /
  88 suit / 7 profili).
