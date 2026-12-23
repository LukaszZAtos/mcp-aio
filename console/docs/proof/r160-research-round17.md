# Proof — R160 research round 17 (2026-12)

Data: 2026-12-18. Baza: `main` na `e3bf4b83` (0.1.72). Zmiana wyłącznie
dokumentacyjna: `console/docs/research/round17-2026-12.md`,
`console/docs/proof/r160-research-round17.md` (force-added, katalog proof jest
w `.gitignore`) i wpis R160 w `console/CHANGELOG.md`. Bez zmian w kodzie
produktu, testach, narzędziach (378/52), suitach (88), zależnościach i wersji.

## Zakres i korekta po rebase

Prace zaczęły się na `4629789a`; w trakcie `origin/main` dostał R161
(`8b95ae5a`, `state restore` + `excludedDirs`) i R159 (`e3bf4b83`, sampling,
roots, subskrypcje zasobów). Po `git pull --rebase origin main` rozwiązano
konflikt w `console/CHANGELOG.md` (zachowano wpisy R161, R159 i R160) i
przepisano research/proof/CHANGELOG pod `e3bf4b83`:

- Usunięto nieaktualne twierdzenia, że brakuje subskrypcji zasobów i
  `state restore`; R159/R161 są opisane w sekcji „Co sprawdziłem i co jest
  zgodne”.
- L3 to teraz rezidualna luka R159: ack `resourcesListChanged`, brak
  `notifications/resources/list_changed`.
- L4 to teraz rezidualna luka R161: backup bez manifestu/checksum, retencji i
  sprzątania częściowego katalogu (sam `state restore` działa).
- L1 (regresja R158), L2 (kwarantanna pozostałych magazynów) i L5 (CIMD) bez
  zmian merytorycznych; zaktualizowano numery linii w `runtime.ts`.
- Opcje decyzji Node w bramce pamięci/startu (L5 rundy 16) zostawiono bez zmian
  progów i testów.

## Próbki na `e3bf4b83` (poza repo, pliki usunięte)

1. Nowoczesny `subscriptions/listen` (`2026-07-28`) z
   `notifications: { resourcesListChanged: true, resourceSubscriptions:
   ["agentenv://memory/r17probe"] }`: ack
   `notifications/subscriptions/acknowledged` zawiera oba pola i
   `_meta.subscriptionId: 11`; `memory_set` zwrócił 200 i na strumieniu było
   `notifications/resources/updated` z `uri` i tym samym `subscriptionId`;
   `notifications/resources/list_changed` nie przyszło (`GOT_LIST_CHANGED
   false`). `server/discover`: `resources: {"listChanged":true,
   "subscribe":true}`. Nowoczesny `resources/subscribe`: HTTP 404, błąd
   `-32601`.
2. Na wcześniejszej bazie `4629789a` (przed R159/R161), te same sprawdzenia
   subskrypcji dały ack tylko z `resourcesListChanged` i brak powiadomienia po
   `memory_set`; to zostało naprawione przez R159 i nie jest już luką.
3. `PolicyStore`/`BudgetStore` na uszkodzonych plikach (kod bez zmian od
   `4629789a`): `policies.json` `{broken policies` → `init()` zapisał domyślne
   reguły, brak kopii kwarantanny; `budgets.json` `{broken budgets` →
   `read()` zwróciło pusty katalog, a `set()` zapisał tylko nową kopertę bez
   kopii starej treści. `rg -l readJsonStateFile` w `store/` nadal pokazuje
   tylko 6 plików (`tokens`, `agent-control`, `sources`, `sandboxes`,
   `dojo-schedules`, `runs`).
4. Nowoczesny transport na `4629789a` (kod bez zmian w R159/R161): nagłówki
   `Mcp-Method`/`Mcp-Name`/`MCP-Protocol-Version`, `server/discover`, `GET /mcp`,
   legacy `initialize` — wyniki opisane w research; na `e3bf4b83` potwierdzone
   `server/discover` (pkt 1).
5. Przegląd R161 `state-archive.ts`: `loadRestoreSource` dla katalogu backupu
   waliduje JSON/schema, zwraca `checksum: null`; `copyTree` do
   `state-backup-*` nie zapisuje manifestu; brak retencji i sprzątania
   częściowego backupu. R159: `runtime.ts` i `server.ts` publikują tylko
   `resource_updated`; SDK obsługuje `resources_list_changed`, ale nikt go nie
   publikuje.

## Bramki na `e3bf4b83` (dokumentacja + zweryfikowana baza)

Uruchomione po korekcie plików, w `console/`:

- `npm run lint` — pass (exit 0).
- `npm run i18n:gate` — pass: 103 UI files + server files, 96 allowlisted
  texts, 3 allowlisted paths.
- `npm run build` — pass: klient Vite OK; `dist-server/`:
  `server.mjs=3583.1KiB`, `server.mjs.map=3767.8KiB`, `stdio.mjs=5020.3KiB`,
  `stdio.mjs.map=5269.9KiB`.
- `npm run security:scan` — pass: `high=0 medium=74 files=285 packages=394
  report=docs/proof-security/dependency-scan.md`; raport
  `console/docs/proof-security/dependency-scan.md` bez zmian w git.
- `npm run verify:docs` (w `agent-env-mcp-server`) — pass: 29 files, 170
  linków, 88 narzędzi, 378/52, wersje niepublikowane nadal niepublikowane.
- `npm run check:facts` — pass: 382 narzędzia, 53 grupy, 88 suit, 7 profili,
  0.1.72; dane świeże.
- `npm test` (w `console/`) — pass, exit 0 (pełny przebieg na `e3bf4b83`, log `/tmp/r160-test4.log`, status `/tmp/r160-test4.exit`); ostatnia linia `PASS R103 host smoke`, plik `console/p3/` usunięty po teście.

Wcześniejszy pełny `npm test` na `4629789a` (przed rebase) miał jeden
przebieg exit 1 przez istniejący wyścig cleanup w `tests/capabilities.test.ts`
(`ENOENT .../capabilities-.../home/traces/events.jsonl`), pojedynczy test
przeszedł, a pełny rerun był exit 0 (`/tmp/r160-test3.exit`). To nie jest
zmiana z tej rundy; na `e3bf4b83` test uruchomiono ponownie.

`console/p3/` (tworzone przez `tests/self-improvement.test.ts`) usunięto przed
commitem; working tree zawiera tylko trzy pliki dokumentacyjne.

## Wynik

Research round 17 gotowy na bazie `e3bf4b83`: 5 luk (L1 P1, L2 P1, L3 P2,
L4 P2, L5 P3) + opcje decyzji Node bez zmian progów/testów. Bez zmian kodu,
narzędzi, suit, zależności i wersji.
