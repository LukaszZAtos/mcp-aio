# Proof — R171 read guards for in-memory store caches (follow-up R163)

Data: 2026-12-18. Baza: `main` na `fde91826` (0.1.72, po R166–R170).
Zakres: follow-up R163 z `console/docs/research/round18-2026-12.md`, sekcja 3 —
gettery czterech magazynów z cache w pamięci zwracały stan domyślny po
uszkodzonym pliku, mimo że R163 kwarantuje plik i blokuje zapis.
Bez zmian wersji (0.1.72), narzędzi (378/52), suit (88), zależności, rankingu
ani kwarantanny R163. Kwarantanna i pliki R166–R170 bez zmian.

## Co zmieniono

- `console/agent-env-mcp-server/src/lib/json-store.ts`: nowy wspólny pomocnik
  `assertStateReadable(corruptError)` rzuca zapisany `CorruptStateFileError`
  (nazwa pliku i kopia `.corrupt-*`), gdy błąd istnieje. Wzorzec jak w
  `context-guard.getConfig` / `updateConfig`.
- `console/agent-env-mcp-server/src/store/sweeper-prioritizer.ts`:
  `getSweeperOverview` woła `assertStateReadable(this.corruptError)` przed
  oceną pamięci i grafem; `persist()` nadal rzuca `corruptError`.
- `console/agent-env-mcp-server/src/store/dojo-multimodal-drift.ts`:
  `listGrounders`, `buildCompiledGrounderPromptBlock` i `getOverview` wołają
  `assertStateReadable(this.corruptError)`; `getOverview` nie tworzy już
  domyślnego raportu driftu po uszkodzonym pliku.
- `console/agent-env-mcp-server/src/store/agent-efficiency-hub.ts`: dodano pole
  `corruptError`; `init()` przy `!read.ok` zapisuje `read.error` i wraca;
  `persist()` sprawdza `corruptError` przed odczytem pliku; `getHypothesis`
  i `getOverviewReport` wołają `assertStateReadable`.
- `console/agent-env-mcp-server/src/store/dojo-templates-executive.ts`:
  `listTemplates` i `getTemplate` wołają `assertStateReadable`; `persist()`
  nadal rzuca `corruptError`.
- Testy: `console/tests/state.test.ts` blok 14 R171:
  - dla każdego z czterech magazynów uszkodzony plik JSON: `init()` go nie
    nadpisuje, kopia `.corrupt-*` ma 0600 i te same bajty, a każdy getter
    rzuca `CorruptStateFileError` z `store`, `file`, ścieżką kopii kwarantanny
    i komunikatem z nazwą pliku — `getSweeperOverview`,
    `listGrounders`/`buildCompiledGrounderPromptBlock`/`getOverview`,
    `getHypothesis`/`getOverviewReport`, `listTemplates`/`getTemplate`;
  - zapis w `sweeper-prioritizer` (`updateSweeperConfig`) i
    `agent-efficiency-hub` (`manageHypothesisLedger`) nadal jest blokowany, a
    plik zostaje bez zmian;
  - zdrowe pliki działają bez zmian: `sweeper-prioritizer.json` z własną
    konfiguracją (`utilityThreshold: 42`) wraca z `getSweeperOverview`,
    `dojo-multimodal-drift.json` zwraca groundery i raport z `getOverview`,
    `agent-efficiency-hub.json` (plik utworzony przez `init()`) zwraca
    hipotezę i raport 10 filarów, `dojo-templates.json` zwraca wbudowane
    szablony z `listTemplates`/`getTemplate`.
- Dokumentacja: ten proof i wpis R171 w `console/CHANGELOG.md` pod 0.1.72.
  `console/docs/state.md` i `console/docs/operator-runbook.md` bez zmian
  (R163 opisuje już kwarantannę i blokadę zapisu; R171 tylko wyrównuje odczyt).

## Testy i bramki lokalne

Stan na 2026-12-18 (katalog `console/`, o ile nie podano inaczej):

- `npx tsx tests/state.test.ts` — exit 0, `all checks passed` (bloki R163, R165
  i R171).
- `npm run lint` — pass (exit 0).
- `npm run build` — pass (`server.mjs=3590.0KiB`, `stdio.mjs=5034.6KiB`).
- `npm run i18n:gate` — pass (103 UI files + server files, 96 allowlisted
  texts, 3 allowlisted paths).
- `npm test` — exit 0, pełne 88 suit, ostatnia linia `PASS R103 host smoke`.
- `npm run security:scan` — pass (`high=0 medium=74 files=285 packages=394`);
  `console/docs/proof-security/dependency-scan.md` odświeżony (156559 linii).
- `npm test` w `agent-env-mcp-server/` (katalog główny repo) — exit 0, build +
  `test:gate` + `verify:registry` + `verify:docs` + smoke: `557 passed, 0 failed`.
- `npm run check:facts` (katalog główny repo) — pass (382 narzędzia, 52 grupy,
  88 suit, 7 profili, 0.1.72).
- `npm run verify:docs` (katalog główny repo, `agent-env-mcp-server/`) — pass:
  29 plików, 170 linków (59 z anchorami), 88 udokumentowanych narzędzi,
  382 narzędzia w 52 grupach.

Bez nowej suity (88), bez nowego narzędzia (378/52), bez nowej zależności,
bez zmian progów i zestawów pomiarowych, bez `npm publish`, tagu i force push.

## Ryzyko i co zostaje

- Guard obejmuje gettery i odczytowe wejścia wymienione w briefie; metody
  zapisujące nadal kończą się błędem `corruptError` z `persist()` (bez zapisu
  pliku), a plik pozostaje nietknięty.
- `console/docs/research/round18-2026-12.md` nadal opisuje ten follow-up jako
  otwarty; research jest historycznym dokumentem rundy i nie był zmieniany.
