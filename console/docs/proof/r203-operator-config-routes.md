# R203 — trasy konfiguracji i stanu operatora wymagają `admin`

Data: 2026-12-18. Repo: `LukaszZAtos/mcp-aio`, `main`. Wersja 0.1.72,
382 narzędzia w 52 grupach, 88 suit bez zmian; bez zmian bramek i progów, bez
`npm publish`, tagów i force push.

## Problem

Luka L2 z rundy 22: trasy konfiguracji i stanu operatora wymagały tylko
`traces:read`:

- `GET /api/policies` — wszystkie reguły i wszystkie zgody (`listApprovals`
  bez filtra sesji: `sessionId`, `runId`, narzędzie, powód),
- `GET /api/mcp-bridge/servers` — konfiguracja mostka MCP (polecenia,
  argumenty, URL-e, `secretName`, `envVarName`),
- `GET /api/automations` — zadania cron i webhooki (prompty, narzędzia,
  argumenty),
- `GET /api/browser/sessions` — aktywne sesje przeglądarki (URL-e, snapshoty),
- `GET /api/inference/providers` — dostawcy (`baseUrl`, `extraHeaders`,
  `defaultModel`) i nazwy sekretów (`availableSecrets`),
- `GET /api/mcp/guards`, `GET /api/state-sync/status`,
  `GET /api/mcp/fleet-overview` — konfiguracja i stan operatora.

## Co zmieniłem

### `console/server.ts`

Do wymienionych ośmiu tras `GET` dodano `requireAdminScope` (z R198) po
`requireScope('traces:read')`. Brak scope `admin` → 403
`{ error: 'Brak wymaganego uprawnienia (admin) dla tego zasobu.',
denial: authDenial({ code: 'AUTH_SCOPE_REQUIRED', requiredScopes: ['admin'],
remediationHint: 'Use an operator session or a token with the "admin" scope.' }) }`.
Token z samym `traces:read` (także z rolą `admin`) dostaje 403; token z
`admin` i sesja operatora (`sess_*`, scope `admin`) przechodzą.

Dla `GET /api/inference/providers` wybrano wariant `admin` (bez wersji z
okrojonymi polami): konsola loguje się przez `/api/auth/claim` lub `/api/auth/login`
jako sesja operatora ze scope `admin` (albo token z `admin`), więc widoki
modelu działają bez zmian i nie potrzebują tej trasy z tokenem `traces:read`.
`GET /api/inference/providers/:id/models` zostaje na `traces:read` (R192).
Pozostałe podtrasy `/api/mcp/fleet-overview/*` i mutacje (`PUT`/`PATCH`/`POST`/
`DELETE`, w większości `admin`) oraz globalny `requireScope` bez zmian.

### Dokumentacja

- `console/docs/research/round22-2026-12.md` — L2 oznaczone jako ✅ zamknięte w
  R203, podsumowanie uzupełnione o status.
- `console/CHANGELOG.md` — wpis R203 pod 0.1.72.

## Test

`console/tests/large-results.test.ts` (sekcja R203 po sekcji R198):

- Tokeny `apiReaderA` i `apiReaderB` (rola `agent`, scope `mcp:call`,
  `traces:read`, bez `admin`) oraz `readOnlyAdminToken` (rola `admin`, scope
  `mcp:call`, `traces:read`, bez `admin`) dostają 403 na ośmiu trasach;
  odpowiedź ma `denial.code === 'AUTH_SCOPE_REQUIRED'`, `requiredScopes`
  zawierające `admin`, niepuste `remediation.hint` z `admin` i niepuste
  `error`.
- `adminToken` i sesja operatora `sessionToken` dostają 200 na tych samych
  trasach.

## Bramki lokalne

Uruchomione na końcowym drzewie:

- `console`: `npm run lint` — exit 0.
- `console`: `npm run build` — exit 0.
- `console`: `npm run i18n:gate` — exit 0.
- `console`: pełne `npm test` (88 suit) — exit 0.
- `console`: `npm run security:scan` — exit 0, `high=0`.
- `console/agent-env-mcp-server`: `npm test` — exit 0 (557 passed).
- `console`: `npm run check:facts` — exit 0.
- `console`: `npm run verify:docs` — exit 0.

## Ryzyko i decyzja

Zmiana jest bezpiecznym wariantem L2 bez zmiany ról/scopów i bez ruszania
`requireScope` globalnie, spójnym z R198. Token integracji z samym
`traces:read` traci dostęp do konfiguracji i stanu operatora; panel operatora
działa jak dotąd. Docelowy model uprawnień `traces:read` nadal należy do
decyzji Lukasza.
