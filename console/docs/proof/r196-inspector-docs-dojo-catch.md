# R196 — dokumentacja Inspectora i obsługa błędów w timerze `dojo-scheduler` (L5 + L7 rundy 21)

Data: 2026-12-18. Wersja 0.1.72, 382 narzędzia w 53 grupach, 88 suit, bez nowej
zależności. Luki L5 i L7 z `console/docs/research/round21-2026-12.md`.

## L5 — Inspector: OAuth/DPoP/EMA, brak `client_credentials`, era protokołu

**Sprawdzenie na żywo (2026-12-18):** [client-matrix](https://modelcontextprotocol.io/extensions/client-matrix)
i [PR #3655](https://github.com/modelcontextprotocol/modelcontextprotocol/pull/3655)
(„Client Credentials is still blank; it isn't supported yet”), [Inspector 2.19.0](https://github.com/modelcontextprotocol/inspector/releases/tag/2.19.0)
(DPoP PR #3200, EMA, `--dpop`, `--protocol-era`), [Inspector 2.20.0](https://github.com/modelcontextprotocol/inspector/releases/tag/2.20.0)
(bez Client Credentials), [Protocol eras](https://modelcontextprotocol.io/docs/2026-07-28/tools/inspector/protocol-eras)
(domyślnie `legacy`, `auto`/`modern`). Nadal brak grantu `client_credentials`
w Inspectorze 2.19.0/2.20.0; macierz ma puste pole Client Credentials, a
wsparcie to MCP Apps ✓, Enterprise Auth ✓, Skills ✓, Tasks ✓, Events ✓.

**Zmiany w dokumentacji:**

- `console/docs/hosts/inspector.md`: nagłówek `## OAuth i DPoP (Inspector 2.19.0+)`;
  opis DPoP (`--dpop`, `oauth.dpop`, TUI `X`), EMA/`private_key_jwt`
  (`oauth.clientPrivateKey`, ES256/RS256, bez sekretu), `clientId`/`clientSecret`
  (`--client-id`/`--client-secret`), Apps/Skills/Tasks/Events; wyraźne zdanie,
  że Inspector 2.19.0/2.20.0 **nie obsługuje** grantu `client_credentials`
  (z odesłaniem do Kiro CLI 3.10.1+ / Copilot CLI 1.0.124+ lub tokenu
  operatora). Nowa sekcja `Protocol era: default legacy`: `legacy` domyślnie
  (plain `initialize`, bez `server/discover` i rozszerzeń), `--protocol-era auto`
  (sonda `server/discover` z fallbackiem) i `--protocol-era modern` (pin
  `2026-07-28`), z przykładem CLI i wzmianką o Server Settings / `protocolEra`.
- `console/docs/hosts/kiro.md`: usunięte „(and Inspector 2.19.0+)”; zostaje
  Kiro CLI 3.10.1+ jako host Client Credentials, z odesłaniem do `inspector.md`.
- `console/docs/hosts/README.md`: wiersz Inspectora bez `client_credentials`
  i z domyślną erą `legacy`; nad sekcją generatora link do client-matrix
  z datą sprawdzenia 2026-12-18.
- `console/docs/operator-runbook.md`, `console/README.md`, `README.md`:
  poprawione powtarzające się zdanie „Inspector 2.19.0+” w przykładach Client
  Credentials.
- `console/docs/research/round21-2026-12.md`: L5 odhaczone (`✅ zamknięte w R196`,
  `Status (R196)`), erratum do historycznego round20 (L3 twierdziło, że
  Inspector 2.19.0 wspiera Client Credentials); round20 bez zmian.

## L7 — timer `dojo-scheduler` bez nieobsłużonego odrzucenia

**Było:** `console/src/server/dojo-scheduler.ts` w `startBackgroundLoop()` robił
`void this.tickDueTasks(Date.now(), 'cron_tick')` bez `.catch`; `tickDueTasks()`
miał `try/finally` bez `catch`, a `executeScheduledTask()` wykonuje
`markTaskStarted`/`getProject`/`computeReport` przed wewnętrznym `try`. Błąd
magazynu dawał odrzuconą obietnicę bez obsługi.

**Zmiana w `console/src/server/dojo-scheduler.ts`:**

- timer: `void this.tickDueTasks(...).catch((error) => this.logTickFailure(error))`;
- `tickDueTasks()`: `catch (error)` loguje bezpiecznie i zwraca
  `{ checkedAt, offlineMode, triggered: [] }`; `tickBusy` nadal resetuje
  `finally`;
- `logTickFailure(error)`: loguje wyłącznie nazwę klasy błędu i stringowy kod
  (`[dojo-scheduler] tick failed (StoreError, code EIO)`), bez komunikatu,
  argumentów, ścieżek i sekretów;
- logika cron/offline/Governor i kształt sukcesu bez zmian.

**Test (`console/tests/task-queue.test.ts`):** nowy test R196 tworzy
`DojoTaskSchedulerService` z magazynem, którego `listDueTasks` rzuca błąd
z komunikatem zawierającym sekret:

- bezpośredni `tickDueTasks()` zwraca `triggered: []`, `offlineMode: false`,
  log zawiera tylko `StoreError, code EIO` (bez treści komunikatu), kolejny
  tick woła magazyn ponownie;
- pętla `startBackgroundLoop(1)`: pierwszy tick timera rzuca, pętla przechwytuje
  błąd, drugi tick działa, a listener `unhandledRejection` nie dostaje nic;
- istniejące testy `task-queue.test.ts` (w tym R177/R186) i testy
  `dojo-scheduler` w `console/tests/self-improvement.test.ts` bez zmian.

## Bramki

| Bramka | Wynik |
| --- | --- |
| `npm run lint` (console) | exit 0 |
| `npm run build` (console) | exit 0 |
| `npm run i18n:gate` (console) | exit 0 |
| pełne `npm test` (console, 88 suit) | exit 0 |
| `npm run security:scan` | exit 0, `high=0` |
| `npm test` (agent-env-mcp-server) | exit 0 |
| `npm run check:facts` | exit 0 |
| `npm run verify:docs` (agent-env-mcp-server) | exit 0 |

## Pliki

- `console/docs/hosts/inspector.md`, `console/docs/hosts/kiro.md`,
  `console/docs/hosts/README.md`
- `console/docs/operator-runbook.md`, `console/README.md`, `README.md`
- `console/src/server/dojo-scheduler.ts`, `console/tests/task-queue.test.ts`
- `console/docs/research/round21-2026-12.md`, `console/CHANGELOG.md`
- `console/docs/proof/r196-inspector-docs-dojo-catch.md` (ten plik)
