# R195 — ograniczone odczyty plików i strumieniowy SHA-256 (L4 rundy 21)

Data: 2026-12-18. Punkt wyjścia: `6a207ffa` (R193, zawiera R190) na `main`.
Zakres: luka L4 (P2) z `console/docs/research/round21-2026-12.md`. Wersja
0.1.72, 382 narzędzia / 53 grupy / 88 suit, bez nowej zależności, bez zmian
rankingu, progów ani zestawów pomiarowych.

## Co było niezgodne

- `AdviceStore.append` dopisywał linie bez limitu i bez blokady, a `list()`
  czytał cały `advice.jsonl` przez `readFile` (`console/agent-env-mcp-server/src/store/advice.ts`).
- `goals` `file_exists` z `expectedText` czytał cały plik workspace mimo
  znanego `st.size` (`console/agent-env-mcp-server/src/store/goals.ts`).
- `state-archive` czytał całe archiwum przed `parseArchive`, cały każdy plik
  przy eksporcie i cały każdy plik do SHA-256 w `buildBackupManifest` oraz
  `verifyBackupAgainstManifest` (`console/agent-env-mcp-server/src/store/state-archive.ts`).
- `readJsonStateFile` czytał cały JSON każdego magazynu bez limitu
  (`console/agent-env-mcp-server/src/lib/json-store.ts`), a `feedback.ts`,
  `workflows.ts` i `webhooks.ts` opierały się wyłącznie na limitach zapisu.

## Co zmieniłem

- Nowy wspólny helper `console/agent-env-mcp-server/src/lib/bounded-read.ts`:
  `readTextFileCapped(path, maxBytes, hintEnv?)` robi `stat` i sprawdza limit
  przed `readFile`, zwraca `null` dla braku/nie-pliku, a przy przekroczeniu
  rzuca `FileTooLargeError` z rozmiarem, limitem i podpowiedzią env (bez
  czytania pliku). Dodatkowo `byteLimitFromEnv` i `hashFileStream`
  (`createReadStream` + `createHash('sha256')`, liczy bajty i hash bez
  wczytywania pliku do pamięci).
- `console/agent-env-mcp-server/src/lib/json-store.ts`: `readJsonStateFile`
  czyta przez `readTextFileCapped` z limitem `AGENT_ENV_STATE_MAX_BYTES`
  (domyślnie 64 MiB) lub `options.maxBytes`; plik za duży zwraca
  `{ ok: false, corrupt: false, tooLarge: true, error: FileTooLargeError }`,
  nie jest kwarantannowany ani parsowany. `console/agent-env-mcp-server/src/store/sandboxes.ts`
  przechowuje teraz `Error | null` (kontrolowany błąd do odczytu).
- `console/agent-env-mcp-server/src/store/advice.ts`: limit
  `AGENT_ENV_ADVICE_MAX_BYTES` (domyślnie 8 MiB); `append` pod blokadą
  `withLock`, czyta tylko ogon pliku, przycina najstarsze linie do limitu i
  zapisuje atomowo (`writeFileAtomic`); zbyt duży pojedynczy rekord rzuca
  `FileTooLargeError`. `list()` czyta przez `readTextFileCapped` i przy pliku
  ponad limit zwraca kontrolowany błąd z podpowiedzią.
- `console/agent-env-mcp-server/src/store/feedback.ts`: `readEntries` używa
  `readTextFileCapped` z `this.maxBytes` (`AGENT_ENV_FEEDBACK_MAX_BYTES`,
  domyślnie 1 MiB, ten sam limit co zapis).
- `console/agent-env-mcp-server/src/store/workflows.ts`: limit
  `AGENT_ENV_WORKFLOW_STATE_MAX_BYTES` (domyślnie 16 MiB) przekazany do
  `readJsonStateFile` w `init` i `readFile`.
- `console/agent-env-mcp-server/src/store/webhooks.ts`: limit
  `AGENT_ENV_WEBHOOK_STATE_MAX_BYTES` (domyślnie 1 MiB = 4× limit zapisu
  256 KiB) dla `webhooks.json` i `webhook-deliveries.json`.
- `console/agent-env-mcp-server/src/store/goals.ts`: limit
  `AGENT_ENV_GOAL_FILE_MAX_BYTES` (domyślnie 8 MiB); przy `st.size > limit`
  (oraz przy wyścigu ze wzrostem pliku) kryterium `file_exists` z
  `expectedText` dostaje `failed` z dowodem `plik "<target>" za duzy do
  sprawdzenia wzorca (<size> B > limit <limit> B): not read; raise
  AGENT_ENV_GOAL_FILE_MAX_BYTES or shrink the file.` bez wywołania `readFile`.
- `console/agent-env-mcp-server/src/store/state-archive.ts`: `readArchiveFile`
  sprawdza `stat` i limit `AGENT_ENV_STATE_ARCHIVE_MAX_BYTES` (domyślnie
  512 MiB) przed `readFile`; `exportState` czyta każdy plik przez
  `readTextFileCapped` z `AGENT_ENV_STATE_EXPORT_FILE_MAX_BYTES` (domyślnie
  64 MiB) i pilnuje sumy `AGENT_ENV_STATE_ARCHIVE_MAX_BYTES` — błąd nie
  zapisuje częściowego archiwum; odczyt źródła przywracania z katalogu backupu
  ma ten sam limit na plik i sumę; `loadBackupManifest` ma limit rozmiaru;
  `buildBackupManifest` i `verifyBackupAgainstManifest` liczą rozmiar i
  SHA-256 strumieniowo (`hashFileStream`) dla pliku i źródła; wersja schematu
  backupu jest wykrywana z pliku do `AGENT_ENV_BACKUP_SCHEMA_MAX_BYTES`
  (domyślnie 16 MiB), a większy plik ma `schemaVersion: null` (bez zgadywania
  z częściowego odczytu).
- Testy: `console/tests/state.test.ts` — sparse pliki (`truncate`) ponad limit
  dla `readJsonStateFile` (bez kwarantanny), `readTextFileCapped`,
  `WorkflowStore`, `FeedbackStore`, archiwum w `verifyState` i plik w
  `exportState` (brak częściowego archiwum); `console/tests/self-improvement.test.ts`
  — `AdviceStore` (limit, prune przy append, błąd `list` ponad limit) oraz
  `goals` `file_exists` (wzorzec obecny w pliku, ale plik ponad limit daje
  `failed` z dowodem; po podniesieniu limitu kryterium przechodzi).
- Dokumentacja: `console/docs/state.md` (sekcja limitów i streamingu backupu),
  `console/docs/large-results.md` (tabela limitów), status L4 w
  `console/docs/research/round21-2026-12.md`, wpis w `console/CHANGELOG.md`
  pod 0.1.72.

## Testy i bramki lokalne

Stan na 2026-12-18:

- `npx tsx tests/state.test.ts` (console) — exit 0 (`state.test.ts: all checks passed`).
- `npx tsx tests/self-improvement.test.ts` (console) — exit 0 (`ALL 88 ALL-IN-ONE MCP PLATFORM TEST SUITES PASSED`).
- `npm run lint` (console) — exit 0 (`tsc --noEmit`).
- `npm run build` (console) — exit 0.
- `npm run i18n:gate` (console) — exit 0 (`104 UI files + server files, 98 allowlisted texts, 3 allowlisted paths`).
- `npm run security:scan` (console) — exit 0 (`high=0 medium=74 files=287 packages=394`); `docs/proof-security/dependency-scan.md` odświeżony.
- Pełne `npm test` w `console/` (88 suit) — exit 0 (`CONSOLE_TEST_EXIT=0`).
- `npm test` w `agent-env-mcp-server/` — exit 0 (build, `test:gate`, `verify:registry`, `verify:docs`, smoke).
- `npm run check:facts` w katalogu głównym repo — exit 0 (0.1.72, 382 narzędzia, 53 grupy, 88 suit, 7 profili).
- `npm run verify:docs` w `agent-env-mcp-server/` — exit 0.

## Uwagi

- Limity są hojne dla istniejących home'ów i wszystkie konfigurowalne przez env;
  plik ponad limit nie jest traktowany jako uszkodzony (brak kwarantanny),
  a błąd mówi, który limit podnieść.
- L2, L3, L5, L6 i L7 rundy 21 zostają otwarte w
  `console/docs/research/round21-2026-12.md`.
