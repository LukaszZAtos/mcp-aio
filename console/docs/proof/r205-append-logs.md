# R205 — locked, bounded append-only journals (L4, round 22)

Data: 2026-12-18. Wersja 0.1.72, 382 narzędzia w 52 grupach, 88 suit bez zmian.
Brak nowych narzędzi MCP, brak `npm publish`, tagów i force push.

## Co było (luka L4 z rundy 22)

`budgets.ts` (`appendEvent`), `consents.ts` (`grant`/`revoke`), `routing.ts`
(decyzje i pokwitowania), `outcomes.ts` i `grounded-reflections.ts` dopisywały
linie przez `appendFile` bez blokady międzyprocesowej, bez limitu rozmiaru i bez
przycinania; odczyty (`readFile`) wczytywały cały plik.

## Co zmienione

- Nowy wspólny moduł `console/agent-env-mcp-server/src/lib/append-log.ts`:
  - `journalMaxBytes(limit, override)` — limit z opcjonalnego nadpisania
    (testy), potem ze zmiennej środowiskowej, potem domyślny (min. 256 B).
  - `appendJsonlLine(filePath, line, { lockName, envName, defaultBytes, maxBytes })`:
    jedna linia pod `withLock` (nazwa blokady w katalogu dziennika; blokada
    `mkdir` + heartbeat z `console/agent-env-mcp-server/src/lib/lock.ts`);
    dopóki linia mieści się w limicie, zapis to jeden `appendFile`; gdy limit
    zostałby przekroczony, odczyt ogona (`readTail`, maks. `maxBytes`),
    usunięcie najstarszych linii i atomowy zapis `writeFileAtomic`. Linia
    większa niż cały limit → `FileTooLargeError` z nazwą env, nic nie zapisane.
  - `readJsonlCapped(filePath, limit, maxBytes)` — odczyt przez
    `readTextFileCapped` z `console/agent-env-mcp-server/src/lib/bounded-read.ts`.
- Magazyny (format linii, ścieżki i zgodność plików bez zmian):
  - `console/agent-env-mcp-server/src/store/budgets.ts` — `appendEvent` pod
    blokadą `budgets`; limit `AGENT_ENV_BUDGET_JOURNAL_MAX_BYTES`, domyślnie 16 MiB;
    `events()` czyta przez limit (`FileTooLargeError` przekazywany dalej).
  - `console/agent-env-mcp-server/src/store/consents.ts` — `grant`/`revoke` pod
    blokadą `consents`; limit `AGENT_ENV_CONSENT_JOURNAL_MAX_BYTES`, domyślnie 16 MiB
    (hojna retencja dla audytu: najnowsze linie i najnowszy stan każdego id
    zostają); `readAll()` czyta przez limit.
  - `console/agent-env-mcp-server/src/store/routing.ts` — `RouteStore.append`
    pod blokadą `routing-routes`, limit `AGENT_ENV_ROUTE_JOURNAL_MAX_BYTES`
    (16 MiB); `ReceiptStore.append` pod blokadą `routing-receipts`, limit
    `AGENT_ENV_RECEIPT_JOURNAL_MAX_BYTES` (32 MiB); `parseAll()` obu czyta
    przez limit.
  - `console/agent-env-mcp-server/src/store/outcomes.ts` — zapis pod blokadą
    `outcomes`, limit `AGENT_ENV_OUTCOME_JOURNAL_MAX_BYTES` (16 MiB); `parseAll()`
    czyta przez limit; `scanCorruption()` przy pliku ponad limit nie wczytuje
    go i nie blokuje startu (odczyty zwracają kontrolowany błąd).
  - `console/agent-env-mcp-server/src/store/grounded-reflections.ts` — zapis
    pod blokadą `grounded-reflections`, limit
    `AGENT_ENV_GROUNDED_JOURNAL_MAX_BYTES` (16 MiB); `parseAll()` czyta
    przez limit.
- Testy: `console/tests/state.test.ts` (blok R205 na końcu) +
  `console/tests/fixtures/consent-append-child.ts`:
  - dwa procesy (`tsx`) przyznają równolegle po 15 zgód do jednego pliku →
    30 linii, każda parsuje się jako JSON, 30 różnych operatorów w `list`;
  - dwa wystąpienia `BudgetStore` dopisują równolegle 24 zdarzenia → brak
    utraconych linii;
  - `AGENT_ENV_CONSENT_JOURNAL_MAX_BYTES=700` na pliku sparse (`truncate` 8192 B):
    `list()` odrzuca z `too large to read` i nazwą env, a kolejne `grant`
    przycina plik ≤ 700 B (najnowsza zgoda zostaje, najstarsza usunięta);
  - `RouteStore` i `ReceiptStore` (limit 1200 B) przycinają najstarsze linie,
    najnowsza decyzja/pokwitowanie są pierwsze;
  - `OutcomeStore` (limit 1100 B) przycina; plik sparse 4096 B z limitem 500 B
    → kontrolowany błąd odczytu z `AGENT_ENV_OUTCOME_JOURNAL_MAX_BYTES`, a następny
    `record` przycina plik ≤ 500 B;
  - `GroundedReflectionStore` (limit 1600 B) przycina; plik sparse z limitem
    500 B → kontrolowany błąd z `AGENT_ENV_GROUNDED_JOURNAL_MAX_BYTES`.
- Dokumentacja: `console/docs/state.md` (sekcja R205), `console/docs/large-results.md`
  (tabela limitów + sekcja „Locked, bounded journals (R205)”), wpis w
  `console/CHANGELOG.md` pod 0.1.72, odhaczone L4 w
  `console/docs/research/round22-2026-12.md`.

## Bramki (uruchomione lokalnie)

- `npx tsx tests/state.test.ts` → exit 0 (`state.test.ts: all checks passed`).
- `npm run lint` (`console/`) → exit 0.
- `npm run lint` (`console/`) → exit 0.
- `npm run build` (`console/`) → exit 0 (`server.mjs=3613.2KiB`, `stdio.mjs=5066.3KiB`).
- `npm run i18n:gate` (`console/`) → exit 0.
- pełne `npm test` (`console/`, 88 suit) → exit 0 (`PASS R103 host smoke`, `state.test.ts: all checks passed`).
- `npm run security:scan` (`console/`) → exit 0 (`high=0 medium=74 files=290 packages=394`).
- `npm test` w `agent-env-mcp-server/` → exit 0 (`557 passed, 0 failed`, build + test:gate + verify:registry + verify:docs + smoke).
- `npm run check:facts` (root) → exit 0 (0.1.72, 382 narzędzia / 52 grupy, 88 suit).
- `npm run verify:docs` (`agent-env-mcp-server/`) → exit 0.

## Czego nie sprawdzono

- Rzeczywistego przeciążenia blokady na NFS ani dwóch hostów — test używa
  dwóch procesów lokalnych.
- R204 (limity odczytów tych samych dzienników) wylądowało na `main` w trakcie
  pracy (`e1986b78`); przy rebase zachowano obie strony: odczyty i nazwy zmiennych
  R204 (`AGENT_ENV_*_JOURNAL_MAX_BYTES`) są wspólne dla odczytu i zapisu, zapis
  pod blokadą i przycinanie są z R205, a `PriceStore` z R204 zostaje bez zmian.
