# R204 — ograniczone odczyty pozostałych dzienników, plików workspace i pobierania skilla (L3 rundy 22)

Data: 2026-12-18. Punkt wyjścia: `11a3649f` (R201, zawiera R199) na `main`.
Zakres: luka L3 (P2) z `console/docs/research/round22-2026-12.md`. Wersja
0.1.72, 382 narzędzia / 53 grupy / 88 suit, bez nowej zależności, bez zmian
rankingu, progów ani zestawów pomiarowych.

## Co było niezgodne

- `budgets.ts` (`events()`), `consents.ts` (`readAll()`), `routing.ts`
  (`PriceStore.read()`, `RouteStore.parseAll()`, `ReceiptStore.parseAll()`),
  `outcomes.ts` (`scanCorruption()`, `parseAll()`), `grounded-reflections.ts`
  (`parseAll()`) i `usage-learning.ts` (`init()`, `initCallerSpaces()`) czytały
  cały plik przez `readFile` bez limitu rozmiaru.
- `rag.indexWorkspace` sprawdzał `entry.size > 256_000` tylko dla wpisów
  katalogu; pojedynczy plik (`st.isFile()`) trafiał do `candidateFiles` bez
  sprawdzenia rozmiaru i był czytany w całości.
- `agent-efficiency-hub.ts` (`fuzzyPatchFile`, `extractSymbolSkeleton`) i
  `sandboxes.ts` (`readFileInSandbox`, `listFiles`) czytały pliki workspace /
  sandboxa bez wspólnego limitu (`listFiles` dodatkowo liczył SHA-256 z
  wczytanego bufora).
- `console/agent-env-mcp-server/src/sources/import.ts` robił `instructions = await res.text()` bez limitu
  rozmiaru odpowiedzi.

## Co zmieniłem

- `console/agent-env-mcp-server/src/lib/bounded-read.ts`: dodany
  `readBufferCapped(path, maxBytes, hintEnv?)` (stat + limit przed `readFile`,
  `null` dla braku/nie-pliku, `FileTooLargeError` z limitem i env-hintem przed
  lub po odczycie); `readTextFileCapped` bez zmian.
- Dzienniki przez `readTextFileCapped` z limitem z env i `FileTooLargeError`
  przepuszczanym do wywołującego (brak pliku lub inny błąd nadal daje pusty
  wynik jak dotąd):
  - `budgets.ts`: `AGENT_ENV_BUDGET_JOURNAL_MAX_BYTES`, domyślnie 16 MiB.
  - `consents.ts`: `AGENT_ENV_CONSENT_JOURNAL_MAX_BYTES`, domyślnie 16 MiB.
  - `routing.ts`: `AGENT_ENV_PRICE_CATALOG_MAX_BYTES` (1 MiB) dla katalogu i
    seeda, `AGENT_ENV_ROUTE_JOURNAL_MAX_BYTES` (16 MiB) i
    `AGENT_ENV_RECEIPT_JOURNAL_MAX_BYTES` (32 MiB); zbyt duży katalog nie jest
    po cichu zastępowany seedem.
  - `outcomes.ts`: `AGENT_ENV_OUTCOME_JOURNAL_MAX_BYTES` (16 MiB) w
    `scanCorruption()` i `parseAll()`.
  - `grounded-reflections.ts`: `AGENT_ENV_GROUNDED_JOURNAL_MAX_BYTES` (16 MiB).
- `usage-learning.ts`: `init()` czyta `usage-learning.json` przez
  `readTextFileCapped` z `Math.max(1024, settings.maxBytes)` (domyślnie
  256 KiB, ten sam limit co zapis; env `AGENT_ENV_USAGE_LEARNING_MAX_BYTES`);
  `initCallerSpaces()` czyta plik callerów z
  `AGENT_ENV_USAGE_LEARNING_CALLER_MAX_BYTES` (domyślnie 32 × cap stanu, czyli
  8 MiB). `FileTooLargeError` jest rzucany dalej (po resecie `loaded`), zamiast
  być połykany; uszkodzony/brakujący plik nadal startuje pusty.
- `rag.ts`: stała `RAG_MAX_FILE_BYTES = 256_000`; pojedynczy plik jest
  sprawdzany przez `st.size` (i `st.size > 0`) tak samo jak wpis katalogu, a po
  `readFile` bufor jest sprawdzany ponownie (`buf.byteLength > limit` →
  pominięty, `skippedFiles += 1`).
- `agent-efficiency-hub.ts`: `fuzzyPatchFile` i `extractSymbolSkeleton` czytają
  plik workspace przez `readTextFileCapped` z
  `AGENT_ENV_EFFICIENCY_HUB_FILE_MAX_BYTES` (domyślnie 1 MiB); za duży plik
  zwraca `FileTooLargeError` z podpowiedzią env.
- `sandboxes.ts`: `readFileInSandbox` używa `readBufferCapped` z
  `AGENT_ENV_SANDBOX_FILE_MAX_BYTES` (domyślnie 2 MiB = limit zapisu); za duży
  plik rzuca `FileTooLargeError` z hintem, a brak/nie-plik daje czytelny błąd.
  `listFiles` liczy SHA-256 strumieniowo (`hashFileStream`) dla dowolnego
  rozmiaru, bez wczytywania pliku do pamięci.
- `console/agent-env-mcp-server/src/sources/import.ts`: `readDownloadText()` najpierw sprawdza `Content-Length`
  (jeśli jest liczbą całkowitą), potem czyta `res.body` przez `getReader()` z
  licznikiem bajtów; przekroczenie `AGENT_ENV_SKILL_IMPORT_MAX_BYTES`
  (domyślnie 256 KiB) anuluje strumień i rzuca błąd `too large to download`
  z limitem i env-hintem, zanim skill zostanie zapisany.
- Testy: `console/tests/state.test.ts` — sparse pliki ponad limit dla
  wszystkich wymienionych dzienników i `usage-learning` (stan i caller file),
  sandbox `readFileInSandbox` oraz strumieniowy `listFiles`;
  `console/tests/efficiency-integrity.test.ts` — `fuzzyPatchFile` i
  `extractSymbolSkeleton` na pliku ponad limit; `console/tests/rag-index-integrity.test.ts`
  — pojedynczy plik 300 000 B pominięty; `console/tests/skill-routing.test.ts` —
  odpowiedź ponad limit po `Content-Length` i bez niego (licznik streamu), bez
  zapisu skilla.
- Dokumentacja: `console/docs/state.md` (nowe env i limity), tabela w
  `console/docs/large-results.md`, status L3 w
  `console/docs/research/round22-2026-12.md`, wpis w `console/CHANGELOG.md`
  pod 0.1.72.

## Testy i bramki lokalne

Stan na 2026-12-18:

- `npx tsx tests/state.test.ts` (console) — exit 0 (`state.test.ts: all checks passed`).
- `npx tsx tests/self-improvement.test.ts` (console) — exit 0 (`ALL 88 ALL-IN-ONE MCP PLATFORM TEST SUITES PASSED`).
- `npx tsx tests/rag-index-integrity.test.ts`, `tests/external-catalog.test.ts`,
  `tests/efficiency-integrity.test.ts`, `tests/skill-routing.test.ts`,
  `tests/execution-security.test.ts`, `tests/token-budget.test.ts` (console) — exit 0.
- `npm run lint` (console) — exit 0 (`tsc --noEmit`).
- `npm run build` (console) — exit 0.
- `npm run i18n:gate` (console) — exit 0.
- `npm run security:scan` (console) — exit 0; `docs/proof-security/dependency-scan.md` odświeżony.
- Pełne `npm test` w `console/` (88 suit) — exit 0 (`CONSOLE_TEST_EXIT=0`).
- `npm test` w `agent-env-mcp-server/` — exit 0 (`557 passed, 0 failed`).
- `npm run check:facts` w katalogu głównym repo — exit 0 (0.1.72, 382 narzędzia, 53 grupy, 88 suit, 7 profili).
- `npm run verify:docs` w `agent-env-mcp-server/` — exit 0.

## Uwagi

- Limity są hojne dla istniejących home'ów i konfigurowalne przez env (poza
  stałym limitem 256 000 B w `rag.indexWorkspace`, zgodnym z limitem katalogu z
  R195). Plik ponad limit nie jest traktowany jako uszkodzony ani
  kwarantannowany; błąd mówi, który limit podnieść.
- L3 rundy 22 jest zamknięte w tym wariancie; L1, L2, L4–L7 zostają otwarte w
  `console/docs/research/round22-2026-12.md`.
