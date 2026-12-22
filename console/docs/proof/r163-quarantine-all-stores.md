# Proof — R163 whole-file store quarantine (L2, round 17)

Data: 2026-12-18. Baza: `main` na `5867202e` (0.1.72, po R159/R160/R161),
po `git pull --rebase origin main` na `722cd244` (doszła R162 L1:
elicitation/mrtr/paid — poza zakresem R163, pliki L1 nietknięte).
Zakres: luka L2 z `console/docs/research/round17-2026-12.md` — kwarantanna R155
obejmowała tylko 6 plików w `store/`; reszta cało-plikowych magazynów JSON
resetowała uszkodzony plik do domyślnego stanu. Bez zmian rankingu, wersji
(0.1.72), narzędzi (378/52), suit (88) i zależności.

## Co zmieniono

- `console/agent-env-mcp-server/src/lib/json-store.ts`: `readJsonStateFile`
  przyjmuje opcjonalny `validate(value)`; zły kształt trafia do tej samej
  kwarantanny (`*.corrupt-<ts>` tryb 0600, wpis w `corruptionRegistry`, log bez
  treści) co niepoprawny JSON. `CorruptStateFileError` nadal nazywa kopię.
- Wszystkie cało-plikowe magazyny w `console/agent-env-mcp-server/src/store/`
  używają `readJsonStateFile` z walidatorem kształtu:
  - wymagane w L2 i testach: `policies.ts` (`policies.json`, `approvals.json`),
    `budgets.ts` (`init()` + `read()`/`set()`), `workflows.ts`
    (`workflows.json`), `apps.ts`, `goals.ts`, `events.ts` (`events.json`,
    watches), `automations.ts`;
  - pozostałe: `tasks.ts`, `secrets.ts`, `prompts.ts`, `rag.ts`, `graph.ts`
    (edges + embeddings), `reflections.ts`, `orchestrator.ts`, `evals.ts`,
    `inference.ts`, `collaborations.ts`, `bridge.ts`, `webhooks.ts` (webhooks +
    deliveries), `planning-notebook.ts`, `optimization-journal.ts`,
    `roi-engine.ts`, `interaction-log.ts`, `compliance-brainstorming.ts`,
    `resource-notifications-setup.ts` (resource-notifications, agent-setup),
    `cloudflare.ts`, `resume.ts`, `dojo-comparison-guardian.ts`,
    `dojo-multimodal-drift.ts`, `sweeper-prioritizer.ts`,
    `dojo-templates-executive.ts`, `team-skill-matrix.ts`,
    `resource-governor.ts`, `pattern-analyzer.ts`, `mcp-value-booster.ts`,
    `agent-efficiency-hub.ts`, `agent-coordination-hub.ts`, `context-guard.ts`.
  - `memory.ts`, `handovers.ts`, `snapshots.ts`, `artifacts.ts`, `outcomes.ts`
    zostają na dotychczasowym przenoszeniu per-record do `.quarantine/<store>/`
    (ten sam rejestr); `tokens.ts`, `sources.ts`, `agent-control.ts`,
    `sandboxes.ts`, `dojo-scheduler.ts`, `runs.ts` bez zmian zachowania R155.
- `init()` po uszkodzonym pliku kończy się bez wyjątku (kopia i wpis już
  istnieją), więc jeden plik nie blokuje startu konsoli; odczyt/zapis przez
  magazyn zwraca `CorruptStateFileError` z nazwą kopii. Brak pliku = pierwszy
  start z domyślnymi, jak wcześniej. `policies.json`/`approvals.json` nie
  dostają domyślnych reguł nad uszkodzonym plikiem, a `budgets.json`/
  `workflows.json` nie dostają domyślnego katalogu/workflow.
- `state export`/backup nie zmieniono: nadal pomija `*.corrupt-*` i
  `.quarantine/`.
- Dokumentacja: `console/docs/state.md` (sekcja kwarantanny: lista magazynów,
  zachowanie `init`, R155/R163), `console/docs/operator-runbook.md`
  (sekcja R155/R163 i sprawdzenie), wpis `R163` w `console/CHANGELOG.md` pod
  0.1.72.

## Testy i próbki

- `console/tests/state.test.ts`: blok 9b (R163) dla `policies.json`,
  `approvals.json`, `budgets.json`, `workflows.json` — uszkodzony plik zostaje
  nietknięty, jedna kopia `.corrupt-*` ma tryb 0600 i równe bajty, wpis jest w
  `corruptionSummary().byStore`, `listRules`/`upsertRule`/`listApprovals`/
  `createApprovalRequest`/`BudgetStore.read`/`set`/`WorkflowStore.list`/`save`
  rzucają błąd z nazwą kopii, `exportState` nie zawiera kopii ani
  `.quarantine/`. Blok 9 (R155) dla `tokens.json`/`agents.json` bez zmian.
  Uruchomione: `npx tsx tests/state.test.ts` → exit 0, `all checks passed`.
- `console/tests/execution-security.test.ts`: `testR163QuarantineAllStores` —
  cztery magazyny w jednym home, próba zapisu przez `PolicyStore`
  (`createApprovalRequest`), `BudgetStore.set`, `WorkflowStore.delete`,
  nietknięte bajty, kopie 0600, rejestr i eksport bez kopii. Uruchomione:
  `npx tsx tests/execution-security.test.ts` → exit 0, `ALL EXECUTION SECURITY
  TESTS PASSED`.
- `console/tests/self-improvement.test.ts` 9a: dawny test „PolicyStore
  resilience when policies.json / approvals.json contain literal null”
  oczekiwał domyślnych reguł z uszkodzonego pliku; zgodnie z L2 zmieniono go na
  start z brakujących plików (domyślne reguły), a zachowanie uszkodzonych
  plików pokrywa `state.test.ts`/`execution-security.test.ts`.
- Próbka stanu: log testów pokazuje
  `corrupt state file quarantined: store=policies|approvals|budgets|workflows
  file=... copy=...` bez treści plików.
- Bez nowej suity (88), bez nowych narzędzi (378/52) i zależności.

## Bramki

Uruchomione w `console/` (po zmianach kodu i testów):

- `npm run lint` — pass (exit 0).
- `npm run i18n:gate` — pass: 103 UI files + server files, 96 allowlisted
  texts, 3 allowlisted paths.
- `npm run build` — pass: klient Vite OK; `dist-server/`:
  `server.mjs=3585.4KiB`, `server.mjs.map=3769.4KiB`, `stdio.mjs=5027.4KiB`,
  `stdio.mjs.map=5279.0KiB`.
- `npm run security:scan` — pass: `high=0 medium=74 files=285 packages=394
  report=docs/proof-security/dependency-scan.md`; raport odświeżony (3 linie:
  liczba linii źródeł 156135 → 156206 i przesunięte numery linii w dwóch
  wpisach `plain-http-url`).
- `npm run verify:docs` (w `agent-env-mcp-server`) — pass: 29 files, 170
  linków, 88 narzędzi, 378/52; po usunięciu czterech nieistniejących ścieżek
  `events/...` z backticków w `state.md`.
- `npm run check:facts` — pass: 382 narzędzia, 52 grupy, 88 suit, 7 profili,
  0.1.72; dane świeże.
- `npm test` (w `console/`) — pass, exit 0 na `5867202e` przed rebase (pełny
  przebieg, log `/tmp/r163-test.log`, status `/tmp/r163-test.exit`); ostatnia
  linia `PASS R103 host smoke`, `console/p3/` usunięty po teście. Po rebase na
  `722cd244` ponownie: `npm run lint`, `tests/state.test.ts`,
  `tests/execution-security.test.ts` (R162 dotyczy innych plików L1).

## Ryzyko i co zostaje

- Magazyny z cache w pamięci (`sweeper-prioritizer`, `dojo-multimodal-drift`,
  `context-guard`, `agent-efficiency-hub`, `dojo-templates`) po uszkodzeniu w
  `init()` nie nadpisują pliku (strażnik `corruptError` w `persist`), ale część
  getterów może zwrócić stan domyślny z pamięci do pierwszego zapisu; pełny
  test regresji i ewentualne dopięcie strażnika do wszystkich getterów zostaje
  jako drobne follow-up.
- Pozostałe luki z rundy 17: L1 (R158 elicitation, osobny czat), L3
  (`resources/list_changed`), L4 (manifest/checksum backupu), L5 (CIMD).
- Decyzja o Node w bramce pamięci/startu (L5 rundy 16) nadal otwarta.
