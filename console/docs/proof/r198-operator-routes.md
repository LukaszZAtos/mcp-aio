# R198 — trasy operatorowe wymagają `admin`, `/api/overview` bez danych operatora dla non-admina

Data: 2026-12-18. Repo: `LukaszZAtos/mcp-aio`, `main`. Wersja 0.1.72,
382 narzędzia w 52 grupach, 88 suit bez zmian; bez zmian bramek i progów, bez
`npm publish`, tagów i force push.

## Problem

Luka L3 z rundy 21: trasy z metadanymi operatora i innych tokenów wymagały
tylko `traces:read`:

- `GET /api/mcp/elevations` — aktywne `scopeElevations` (`tokenId`, `label`,
  `role`, `scope`, daty) i cały `elevationLog`.
- `GET /api/consents/oob` (także `?all=1` i `?status=`) — wszystkie zgody OOB
  z `tokenId`, `sessionId`, `agent`, `tool`, `action`, `requestedBy`,
  `decidedBy`, `decisionNote`.
- `GET /api/mcp/profiles` — konfiguracje hostów i ścieżki plików.
- `GET /api/mcp/sessions` — wszystkie aktywne sesje MCP.
- `GET /api/mcp/resilience` — ustawienia i agregaty globalne operatora.
- `GET /api/overview` — mimo filtrów właściciela z R194 zostały liczniki
  `secrets`/`tokens`/`sources`/`evalSuites`/`handovers`, `evalPassRate`,
  `activeInferenceProvider`, ścieżka `endpoints.stdioSnippet` oraz globalne
  `openTasks` i liczniki zadań.

## Co zmieniłem

### `console/server.ts`

- Nowy helper `requireAdminScope(req, res, next)` (obok `requireOperatorRole`):
  czyta `caller` ustawiony przez `requireScope('traces:read')` i sprawdza
  `hasScope(caller, 'admin')`. Brak scope `admin` → 403
  `{ error: 'Brak wymaganego uprawnienia (admin) dla tego zasobu.',
  denial: authDenial({ code: 'AUTH_SCOPE_REQUIRED', requiredScopes: ['admin'],
  remediationHint: 'Use an operator session or a token with the "admin" scope.' }) }`.
  Token z samym `traces:read` (nawet z rolą `admin`) dostaje 403; token z
  `admin` i sesja operatora (`sess_*`, scope `admin`) przechodzą.
- Po `requireScope('traces:read')` dodano `requireAdminScope` na trasach:
  - `GET /api/mcp/elevations`,
  - `GET /api/mcp/resilience`,
  - `GET /api/mcp/sessions`,
  - `GET /api/mcp/profiles`,
  - `GET /api/consents/oob`,
  dzięki czemu źródłowy string testu `site-start-data.test.ts` dla
  `/api/consents/oob` (`requireScope('traces:read')`) zostaje bez zmian.
  `POST /api/consents/oob/:id/decide` nadal ma `requireScope('admin')`.
  `requireScope` globalnie, MCP tools i trasy publiczne (`/api/toolchain`,
  `/api/tools/catalog`) bez zmian.
- `GET /api/overview` nadal wymaga `traces:read`, ale gdy `ownerAccessFor(req)`
  zwraca `operator: false`:
  - liczniki `secrets`, `tokens`, `sources`, `evalSuites` są zerowe,
    `evalPassRate` to `null`, `handovers` liczy tylko handovery własnych sesji,
  - `activeInferenceProvider` to `null`, `aiConfigured`/`geminiConfigured` to
    `false`, `endpoints.stdioSnippet` to pusty string (bez ścieżki hosta),
  - `pendingApprovals` i `recentReflections` (R194) oraz `openTasks` i
    `counts.tasks` są filtrowane po `ownSessionIds` (sesja domyślna tokenu,
    sesje własnych runów i trace'ów); zadania bez `sessionId` i cudzych sesji
    nie są widoczne,
  - `recentRuns` i `counts.traces` pozostają filtrowane przez własny `access`
    (R194).
  Operatorem w overview jest wyłącznie wywołujący z rolą `admin` **i** scope
  `admin` (token admina lub sesja operatora); token z rolą `admin` i samym
  `traces:read` też dostaje oczyszczony widok. Admin/operator widzi pełny
  overview jak dotąd.

### Dokumentacja

- `console/docs/consents.md` — `GET /api/consents/oob` ma scope `admin`.
- `console/docs/operator-runbook.md` — `GET /api/mcp/elevations` i
  `GET /api/mcp/resilience` wymagają `admin`/sesji operatora; listing zgód
  przez API jest dla `admin`.
- `console/docs/proof-security/README.md` — zaktualizowane wzmianki o scope
  `elevations`/`resilience`.
- `console/docs/research/round21-2026-12.md` — L3 oznaczone jako ✅ zamknięte w
  R198, podsumowanie, rekomendacja i decyzja #2 zaktualizowane; otwarte
  pozostają L4 i L6.
- `console/CHANGELOG.md` — wpis R198 pod 0.1.72.

## Test

`console/tests/large-results.test.ts` (sekcja R198 po sekcji R194):

- Tokeny `apiReaderA` i `apiReaderB` (rola `agent`, scope `mcp:call`,
  `traces:read`, bez `admin`) oraz `readOnlyAdminToken` (rola `admin`, scope
  `mcp:call`, `traces:read`, bez `admin`) dostają 403 na `/api/mcp/elevations`,
  `/api/mcp/resilience`, `/api/mcp/profiles`, `/api/mcp/sessions`,
  `/api/consents/oob` i `/api/consents/oob?all=1&status=approved`;
  odpowiedź ma `denial.code === 'AUTH_SCOPE_REQUIRED'`, `requiredScopes`
  zawierające `admin`, niepuste `remediation.hint` z `admin` i niepuste
  `error`.
- `adminToken` i sesja operatora `sessionToken` dostają 200 na tych samych
  trasach.
- `POST /api/secrets` (admin) tworzy sekret, `stores.policies` tworzy zgodę
  operatora, `stores.tasks` tworzy zadanie operatora.
- `/api/overview` dla `apiReaderB` ma 200 i: `counts.secrets === 0`,
  `counts.tokens === 0`, `counts.sources === 0`, `counts.evalSuites === 0`,
  `counts.evalPassRate === null`, `activeInferenceProvider === null`,
  `endpoints.stdioSnippet === ''`, brak zgody i zadania operatora na listach
  oraz brak ciągu `r198-operator` w całej odpowiedzi. To samo sprawdza
  `readOnlyAdminToken` (200, `counts.secrets`/`counts.tokens` = 0, brak
  `r198-operator`).
- `/api/overview` dla `adminToken` ma 200 i nadal pokazuje licznik sekretów
  i tokenów, niepusty `endpoints.stdioSnippet`, zgodę i zadanie operatora.

Uruchomione ręcznie:

- `npx tsx tests/large-results.test.ts` — exit 0 (`large-results.test.ts: ok`).
- `npm run lint` — exit 0.

## Bramki lokalne

Po merge'u R195/R200 z `main` rozwiązano konflikty w `round21-2026-12.md`
(obok L3 zamknięte L4 z R195) i `dependency-scan.md` (skan ponowiony na
scalonym drzewie: `files=287`), a w dowodzie R191 poprawiono dwie cytowane
ścieżki builda na `dist/client/assets/...` i `/assets/...`, żeby `verify:docs`
przechodziło na scalonym `main`. Uruchomione na końcowym drzewie:

- `console`: `npm run lint` — exit 0.
- `console`: `npm run build` — exit 0.
- `console`: `npm run i18n:gate` — exit 0.
- `console`: pełne `npm test` (łańcuch wszystkich suit, w tym `large-results.test.ts`, `self-improvement.test.ts`, `resilience.test.ts`, `execution-security.test.ts`, `site-start-data.test.ts` i `host-smoke.test.ts`) — exit 0.
- `console`: `npm run security:scan` — exit 0, `high=0`.
- `console/agent-env-mcp-server`: `PORT=39876 npm test` — exit 0.
- `console/agent-env-mcp-server`: `npm run verify:docs` — exit 0.
- root: `npm run check:facts` — exit 0.

## Ryzyko i decyzja

Zmiana jest bezpiecznym wariantem L3 bez zmiany ról/scopów i bez ruszania
`requireScope` globalnie: panel operatora korzysta z sesji operatora lub tokenu
z `admin`, więc działa jak dotąd; token integracji z samym `traces:read` traci
dostęp do metadanych operatora i widzi w `/api/overview` tylko własne dane.
Docelowy model uprawnień `traces:read` nadal należy do decyzji Lukasza (jak w
R194); pełne budżety per token (F1) pozostają odłożone.
