# MCP-AIO: plan „all in one" (0.7 → 1.0 i dalej)

Data: 2026-12-11. Część 2 (luki) i część 3 (plan) zadania „all in one".
Research z linkami: [`mcp-landscape-research.md`](mcp-landscape-research.md).

Zdanie, które ten plan ma uczynić prawdziwym:

> Agent dostaje jedno połączenie MCP i kończy pracę — kod, pliki, terminal, przeglądarka, git, testy, deploy, dokumentacja, komunikacja, zadania — a produkt mierzy koszt i uczy się na własnych śladach.

Dziś to zdanie jest prawdziwe w około 60%. Reszta to ten plan.

---

## 0. Punkt wyjścia (stan, który mierzymy)

| Obszar | Co jest | Dowód |
| --- | --- | --- |
| Narzędzia | 391 w 52 grupach, profile `gateway`/`minimal`/`coding`/`orchestrator`/`research`/`ops`/`full` | `console/agent-env-mcp-server/src/tools/env.ts`, `tools/list` |
| Konsola | 36 widoków, SSE, REST, SQLite, pliki | `console/src/App.tsx`, `console/README.md` |
| Pamięć | notatki, graf, RAG, skarbiec wiedzy, Memory Fusion | `memory_*`, `graph_*`, `rag_*`, `knowledge_vault_*` |
| Skille | wersje, diff, rollback, wyszukiwanie semantyczne, import | `skill_*`, `evolution` |
| Uczenie | refleksje, ewaluacje, profiler, prompt optimizer, training sessions | `reflection_*`, `eval_suite_*`, `profiler_*`, `trace_optimize_prompt` |
| Koszty | atrybucja, prognoza, budżet, ROI cache, routing tierów | `cost_attribution_*`, `cost_predictor_*`, `roi_*`, `agent_efficiency_model_tier_route` |
| Bezpieczeństwo | bramka zgód z SHA-256, AES-256-GCM, tokeny `aenv_*`, sandbox `shell: false`, redakcja | `policy_*`, `secret_*`, `sandbox_*`, `console/agent-env-mcp-server/src/lib/redact.ts` |
| Wykonanie | pliki, git (odczyt + commit), sandbox, procesy, SQLite, workflow, automatyzacje | `fs_*`, `git_*`, `sandbox_*`, `process_*`, `db_*`, `workflow_*`, `cron_*` |
| Świat | `web_fetch`, `http_request`, przeglądarka CDP (9 narzędzi), mostek MCP, flota | `web_*`, `http_request`, `browser_*`, `mcp_bridge_*`, `mcp_fleet_*` |
| Dostawa | Docker (`app_*`), Cloudflare Pages + DNS, npm (pakiet gotowy), tarball | `app_*`, `pages_*`, `dns_*`, `agent-env-mcp-server/docs/releasing.md` |
| Jakość | 555 testów E2E pakietu, 60 suit konsoli, `verify:docs`, `verify:hosting` | `npm test`, `npm run verify:docs` |

Liczby są przepisane z kodu, nie z pamięci. `console/README.md` podawał „140+ narzędzi w 30 grupach", gdy rejestr miał 298 w 34; A1 poprawił ten dokument ręcznie i dopisał grupę `test`, ale ręczna poprawka to nie mechanizm. Punkt A7 (`docs_check`) i D7 (kontrakt dokumentacji) mają od tej chwili wyliczać te liczby ze źródła, bo inaczej rozjazd wróci przy następnej grupie.

### 0.1 Domknięte: jeden język odpowiedzi narzędzi (0.1.25)

Punkt „język komunikatów narzędzi" jest zamknięty i ma mechanizm, nie ręczną
poprawkę. Katalog 338 narzędzi mówi po angielsku od 0.1.24; proza raportów w
`console/agent-env-mcp-server/src/store/` (Dojo, rój, koszty, koordynacja) — od
0.1.25. Sweep 76i w `console/tests/self-improvement.test.ts` skanuje oba drzewa
serwera i pada na polskich znakach diakrytycznych oraz na polskich słowach
funkcyjnych w każdym literale, który może trafić do odpowiedzi. Wyjątki są dwa i
wąskie: regex-y i regiony `// i18n-data:` … `// i18n-data-end` (stopwordy i
rdzenie intencji dopasowywane do wejścia). Próbka kontrolna w teście pilnuje, by
sweep nie został rozluźniony. Dowód end-to-end: `console/scripts/lang-audit.mts`
— prawdziwy klient MCP na żywej instancji, który po zasianiu danych dostaje
niepuste raporty Dojo, roju, kosztów i efektywności bez polskich znaków.
Teksty UI konsoli (`console/src`) zostają po polsku: to osobna warstwa.

### 0.2 Zrobione: Agent Control Center (0.1.26)

Największa zaległa pozycja produktu jest domknięta: właściciel ma jedno miejsce,
w którym widzi i kontroluje wszystkie agenty korzystające z serwera MCP.

- **Rejestr** — `agents.json` (`$AGENT_ENV_HOME`) z wersją i migracją (adopt,
migrate, refuse newer). Agenci mają stałe `agt_…`, unikalną nazwę i pełną
historię zmian. Narzędzia: `agent_create`, `agent_list`, `agent_get`,
`agent_update`, `agent_disable`, `agent_enable`.
- **Token per agent** — wydawany w `agent_create` istniejącą ścieżką
`token_create` (rola, zakresy, profil MCP, grupy, sesja przypięta do `id`).
Sekret pokazany raz, na dysku tylko SHA-256; lista tokenów niesie `agentId`, a
widok „Dostęp i Sekrety” linkuje do agenta. Rotacja i unieważnienie w jednym
miejscu.
- **Aktywność** — `agent_activity` i `agent_stats` czytają istniejące `traces`,
`runs`, `outcomes` i ledger kosztów. Bez drugiego licznika: wywołania, błędy,
tokeny, koszt, odsetek sukcesu, mediana, top 5 narzędzi, oś 14 dni, ostatnie
zadanie, stan (`idle` / `working` / `waiting` / `blocked` / `error`).
- **Skrzynka poleceń** — `agent_command_send`, `agent_inbox`,
`agent_command_ack`, `agent_command_result`; statusy `queued` → `sent` → `ack`
→ `done` / `failed`.
- **Roje** — `swarm_create`, `swarm_list`, `swarm_run`, `swarm_status`;
tryby `parallel`, `sequential`, `lead_decides`; tablica pokazuje, kto co zrobił,
i pisze do tego samego magazynu co skrzynka.
- **Widok** — nowy Agent Control Center: kafelki floty, słupki wywołań, kosztu
i sukcesu per agent, pierścień statusów, oś czasu, rejestr, szczegół z historią,
formularz polecenia i tablica rojów. Cztery szerokości, tabele w
`overflow-x-auto`, teksty produktowe po angielsku w jednym module.
- **Bezpieczeństwo** — zakresy `agents:read`, `agents:write`, `agents:command`;
akcje `agent_disable`, `agent_token_revoke`, `agent_privileged_command` w
rejestrze akcji nieodwracalnych za Bramką Zgód (REST: `428` z akcją i skrótem
parametrów).
- **Dowód** — suity 77-80 w `console/tests/agent-control-suite.ts`: magazyn i
migracja, narzędzia MCP z prawdziwym klientem i bramką zgód, REST oraz widok
(układ, aria, angielski, wersja, dokumentacja). Każdy blok pada bez funkcji.

---

## Część 2 — luki

### 2.1 Co dziś wymusza wyjście z MCP

Legenda: **W** = trzeba wyjść z MCP i użyć innego narzędzia; **O** = da się obejść w MCP, ale brzydko.

| # | Zadanie użytkownika | Dziś | Dlaczego | Gdzie w planie |
| --- | --- | --- | --- | --- |
| 1 | „Uruchom testy i powiedz, co padło" | **W** | brak `test_run`; agent parsuje stdout z `sandbox_exec` i sam zgaduje format raportu | 0.7-A1 |
| 2 | „Zastosuj ten diff / zrób refaktor w 40 miejscach" | **O** | `fs_edit` robi jedną podmianę; duży diff wymaga wielu wywołań i psuje się w połowie | 0.7-A2 |
| 3 | „Znajdź definicję i wszystkie użycia symbolu" | **O** | `fs_grep` + `rag_search` działają tekstowo; brak symboli i referencji | 0.7-A3 |
| 4 | „Wypchnij gałąź i otwórz PR" | **W** | `git_commit` jest, `push`/`PR` wymagają shella lub GitHuba w przeglądarce | 0.7-A4, 0.7-A5 |
| 5 | „Wdróż to na mój serwer / VPS" | **O** | `app_deploy` (Docker) i `pages_deploy` (Cloudflare) są; brak preflight, health gate i auto-rollbacku | 0.7-A6 |
| 6 | „Sprawdź, czy UI wygląda dobrze po zmianie" | **O** | `browser_screenshot` jest; brak diffu obrazu, progu i audytu dostępności | 0.7-A8 |
| 7 | „Zaktualizuj dokumentację do kodu" | **W** | brak generatora; liczby i tabele pisze człowiek i się rozjeżdżają | 0.7-A7 |
| 8 | „Dokończ po restarcie maszyny" | **O** | `goal_resume_brief` i ślady są; stan runu Dojo żyje w pamięci procesu | 0.7-A9 |
| 9 | „Zainstaluj zależności i napraw środowisko" | **O** | `agent_env_dependency_doctor` diagnozuje; nie naprawia | 0.7-A10 |
| 10 | „Wystaw issue w Linear / wyślij maila / powiadom Slacka" | **W** | brak connectorów; jest `mcp_bridge` i `http_request`, czyli praca ręczna | 0.8-B1…B3 |
| 11 | „Zsynchronizuj plan z issues" | **W** | `tasks` żyje tylko lokalnie | 0.8-B2 |
| 12 | „Sprawdź najnowszą dokumentację biblioteki X" | **W** | RAG indeksuje workspace, nie dokumentację zewnętrzną | 0.8-B7 |
| 13 | „Zapytaj Postgresa w chmurze" | **W** | jest `sqlite`; brak connectora Postgresa/Supabase | 0.8-B8 |
| 14 | „Czy produkt się poprawia?" | **O** | refleksje i ewaluacje są; brak dziennika wyników i reguły promocji | 0.9-C1…C4 |
| 15 | „Zejdź z kosztem, nie tracąc jakości" | **O** | routing i budżety są; brak cache odpowiedzi i decyzji opartej na pomiarze | 0.9-C6…C8 |
| 16 | „Pokaż mi, kto co zrobił i ile to kosztowało" | **O** | atrybucja jest; brak jednego raportu produktowego z pięcioma metrykami | 1.0-D6 |
| 17 | „Zainstaluj to na Windowsie / Macu / w CI" | **W** | CI tylko Ubuntu, brak obrazu i Action | 0.8-B5 |
| 18 | „Czy mogę to bezpiecznie dać agentowi?" | **O** | polityki i zgody są; brak spisanego przeglądu bezpieczeństwa i threat modelu mostków | 1.0-D1…D5 |

### 2.2 Czego brakuje konstrukcyjnie (nie „funkcji", a zdolności)

1. **Domkniętej pętli weryfikacji.** Mamy wykonanie (`sandbox_exec`, `process_*`) i ślad (`trace_*`), ale nie mamy **dowodu sukcesu** jako obiektu pierwszej klasy. Dziś „sukces" to brak błędu w odpowiedzi narzędzia. Potrzebny jest `outcome` z dowodem: testy, health URL, diff, zrzut.
2. **Prawa do nieodwracalnych akcji.** `git_commit` jest bezpieczny, ale `push`, `deploy`, `publish`, `send` — nie istnieją jako kontrolowane operacje. Dziś agent robi je przez `sandbox_exec`, gdzie widać tylko komendę, nie intencję.
3. **Pamięci wykonawczej.** Pamięć jest deklaratywna („co wiemy"). Brakuje pamięci proceduralnej z pomiarem: „ta sekwencja narzędzi dała sukces 8/10 razy, kosztowała X".
4. **Wspólnego rachunku.** Koszt jest mierzony per wywołanie i per zadanie, ale nie ma jednego raportu „co ten tydzień kosztował i co za to dostaliśmy".
5. **Granicy zaufania dla świata.** Mostek MCP przyjmuje obce narzędzia; nie ma polityki per mostek (budżet, dozwolone narzędzia, dane, które mogą wyjść).
6. **Kontraktu wersji.** Store'y nie mają `schemaVersion` w trzech miejscach; brak polityki deprecjacji; brak `--print-schema`.
7. **Dystrybucji.** Pakiet gotowy, ale niepublikowany; brak obrazu, Action, matrycy macOS/Windows.

### 2.3 Gdzie jesteśmy już mocniejsi (nie ruszać)

- Pamięć + graf + RAG + skarbiec + fuzja pamięci w jednym środowisku — żadne z badanych narzędzi tego nie łączy.
- Skille z wersjonowaniem, diffem, rollbackiem i wyszukiwaniem semantycznym — Braintrust i Langfuse mają ewaluacje promptów, nie procedur narzędziowych.
- Bramka zgód z wiązaniem parametrów po SHA-256 — Cline ma „approve", my mamy kryptograficzne powiązanie z argumentami.
- 36 widoków operatorskich z jednym źródłem prawdy na dysku — żaden badany produkt nie łączy wykonania, pamięci, kosztu i audytu w jednym UI.
- Praca lokalna bez chmury i bez konta — E2B, Daytona, Modal, Cloudflare, Codespaces i Vercel Sandbox sprzedają chmurę.

---

## Część 3 — plan rozwoju

### 3.1 Zasady planu

- **Jedna miara sukcesu produktu:** odsetek zadań wykonanych bez wyjścia z MCP („escape rate"). Liczba funkcji nie jest miarą.
- **Rozmiar pracy:** S ≤ 2 dni, M 3–5, L 6–12, XL > 12 dni inżyniera (jeden doświadczony człowiek, bez review).
- **Kryterium akceptacji** jest zawsze komendą lub liczbą, nie opisem. Jeśli nie da się go zmierzyć w CI, punkt nie jest gotowy.
- **Kolejność:** najpierw domknięcie pętli, potem mostki, potem uczenie, na końcu zaufanie i kontrakt. Uzasadnienie w 3.7.
- **Numeracja:** pakiet `agent-env-mcp-server` ma własną roadmapę (`agent-env-mcp-server/docs/roadmap.md`) z 0.8 = dystrybucja i 1.0 = stabilność. Ten plan jest planem **produktu** i te dwa punkty traktuje jako część swoich wersji 0.8 i 1.0. Nie zmieniamy numerów pakietu — zmieniamy to, co produkt obiecuje.

### 3.2 Linia wersji

| Wersja | Hasło | Efekt dla użytkownika | Punkty |
| --- | --- | --- | --- |
| **0.7** | Domknięcie pętli | Agent kończy zadanie: testuje, patchuje, commituje, deployuje, dokumentuje — bez wyjścia | A1–A11 |
| **0.8** | Mostki i dystrybucja | Świat zewnętrzny jest w środku, a produkt instaluje się wszędzie | B1–B8 |
| **0.9** | Uczenie i koszt | Produkt mierzy własne wyniki i tanieje bez utraty jakości | C1–C8 |
| **1.0** | Zaufanie i kontrakt | Można to dać agentowi i zespołowi: audyt, wersje, metryki, SLO | D1–D8 |
| **1.1+** | Skala | Wiele maszyn, rynek skilli, pamięć zespołu, opcjonalny relay | E1–E5 |

### 3.3 0.7 — Domknięcie pętli

Cel wersji: **escape rate ≤ 10%** na zestawie 30 zadań benchmarkowych (3.7).

#### A1. `test_*`: strukturalne wyniki testów — **zrobione (0.1.2)**

- **Co budujemy.** Grupa `test`: `test_detect` (wykrywa runner i komendę z `package.json`/`pyproject.toml`/`go.mod`/`Cargo.toml`), `test_run` (argv, `shell: false`, timeout, `filter`, `coverage`), `test_failures` (lista `{file, line, test, message, stack}`), `test_rerun_failed`. Parsery dla vitest/jest (`--json`), pytest (`--json-report`), `go test -json`, `cargo test --message-format json`.
- **Problem.** Dziś agent czyta stdout i sam zgaduje, co padło; to zjada kontekst i myli się przy 200 testach.
- **Akceptacja.** Zmierzona i zapisana w suicie 60: projekt z fixtures daje `summary {total: 2, passed: 2, failed: 0}`; projekt z jednym czerwonym testem daje `failed: 1` z plikiem, linią i komunikatem, a `test_failures` zwraca ten sam `runId` z dysku; `test_rerun_failed` uruchamia tylko tę jedną nazwę (`total: 1`); timeout 1 000 ms zabija runner i zwraca `timedOut: true`; katalog bez runnera kończy się błędem, który wypisuje, czego szukano. Ten projekt (`console/`) uruchamia testy własnym skryptem, więc wykrywanie zwraca runner `script`: `summary: null`, `structured: false`, werdykt z kodu wyjścia — narzędzie nie wymyśla liczb. Pięć parserów (TAP, vitest/jest JSON, pytest JUnit, `go test -json`, cargo/libtest) jest sprawdzonych na przechwyconych raportach.
- **Rozmiar.** M (wykonane). **Zależności.** brak (używa sandboxa).

#### A2. `patch_apply`: wielohunkowy diff z rollbackiem

- **Co budujemy.** `patch_preview` (co się zmieni, ile plików, ile linii, czy stosuje się czysto), `patch_apply` (unified diff, wiele plików, atomowo: albo wszystkie, albo żaden), `patch_revert` (przywraca bajt w bajt z zapisanego stanu przed patchem).
- **Problem.** `fs_edit` robi jedną podmianę. Refaktor w 40 miejscach to 40 wywołań, z których 39 może się udać.
- **Akceptacja.** Diff 200 linii w 12 plikach stosuje się jednym wywołaniem, `npm run build` przechodzi, `patch_revert` przywraca `sha256sum` wszystkich plików do wartości sprzed patcha; patch z konfliktem w środku nie zmienia **żadnego** pliku.
- **Rozmiar.** M. **Zależności.** brak.

#### A3. `code_*`: symbole i referencje

- **Co budujemy.** `code_outline` (struktura pliku: eksporty, klasy, funkcje, linie), `code_symbols` (szukanie definicji po nazwie i typie), `code_references` (użycia z `file:line`), fallback regex, gdy nie ma parsera dla języka; TS/JS/Python/Go na start.
- **Problem.** Agent robi `fs_grep` po nazwie i dostaje 80 trafień w komentarzach; płaci kontekstem za filtrowanie.
- **Akceptacja.** Na `console/` znalezienie definicji `TOOL_GROUPS` i wszystkich użyć zajmuje ≤ 2 wywołania i ≤ 2 000 tokenów; wynik zawiera plik, linię i rodzaj (definicja/użycie). Test na 3 językach.
- **Rozmiar.** L. **Zależności.** brak.

#### A4. Zapis do gita za bramką zgód

- **Co budujemy.** `git_stage` (ścieżki, jawny zakres), `git_branch_create`, `git_merge_check` (czy merge przejdzie bez konfliktu, bez wykonywania merge'a), `git_push` **tylko** przez bramkę zgód, z `dry_run` domyślnym i powiązaniem zgody z `{remote, branch, commit sha}`.
- **Problem.** Push istnieje dziś tylko przez `sandbox_exec`; w śladzie widać komendę, ale nie ma dowodu, że człowiek to zatwierdził.
- **Akceptacja.** `git_push` bez zgody zwraca `policy: require_approval` i **nie** wywołuje gita; zgoda wydana dla innego SHA jest odrzucana (test). Na repo testowym push trafia do zdalnego bare repo i `git_status` pokazuje `ahead: 0`.
- **Rozmiar.** M. **Zależności.** brak.

#### A5. PR bez wychodzenia z MCP

- **Co budujemy.** `pr_prepare` (tytuł i opis z diffu + **dowody**: wynik `test_run`, lista plików, ryzyka z `diff_review`, linki do śladów), `pr_create` (przez connector GitHub lub `http_request` z tokenem), `pr_status`, `pr_checks`.
- **Problem.** Agent kończy kod i musi wyjść do przeglądarki, żeby opisać PR; opis nie zawiera dowodów, bo nie ma ich skąd wziąć.
- **Akceptacja.** `pr_prepare` odmawia utworzenia opisu, gdy w ostatnim `test_run` są porażki, i mówi które. Utworzony opis zawiera sekcję „Dowody" z liczbą testów i czasem. Test na lokalnym atrapie API GitHuba.
- **Rozmiar.** M. **Zależności.** A1, B1 (connector).

#### A6. Deploy z preflightem i auto-rollbackiem

- **Co budujemy.** `deploy_preflight` (build, obecność Dockerfile/lockfile, wolny port, plan rollbacku), `deploy_run` (nad `app_*`/`pages_*`), `deploy_verify` (HTTP 200 + oczekiwany tekst + opcjonalny zrzut), `deploy_rollback` (poprzedni obraz/deployment).
- **Problem.** `app_deploy` mówi „uruchomione", nie „działa". `pages_rollback` jest, ale Docker nie ma odpowiednika.
- **Akceptacja.** Wdrożenie konsoli: `deploy_verify` zwraca 200 dla `/api/health`; po wstrzyknięciu błędu startu `deploy_run` sam wycofuje i zwraca `rolledBack: true` z logiem przyczyny. Sprawdzone w `verify:hosting` na prawdziwym Dockerze.
- **Rozmiar.** M. **Zależności.** A1 (dowód testów w preflight).

#### A7. `docs_generate` z kontrolą rozjazdu

- **Co budujemy.** `docs_generate` (README/API/CHANGELOG z kodu i śladów), `docs_check` (liczby, linki, tabele narzędzi — rozszerzenie `verify:docs` na `console/` i `docs/`), `docs_counts` (jedno źródło liczb: narzędzia, grupy, widoki, testy).
- **Problem.** `console/README.md` twierdzi „140+ narzędzi w 30 grupach", a rejestr ma 298 w 34. Człowiek nie utrzyma tego ręcznie.
- **Akceptacja.** `docs_check` przechodzi na całym repo; po zmianie liczby narzędzi w rejestrze bez aktualizacji dokumentu **failuje** i wypisuje plik oraz oczekiwaną liczbę. Zero liczb wpisanych ręcznie w wygenerowanych sekcjach.
- **Rozmiar.** M. **Zależności.** brak.

#### A8. Weryfikacja UI: diff obrazu i a11y

- **Co budujemy.** `ui_capture` (zrzut z ustalonego viewportu i stanu), `ui_compare` (diff pikselowy, próg %, region), `ui_a11y` (kontrast, etykiety, kolejność nagłówków, focus), `ui_flow` (klik po selektorze z `evaluate`, bez limitu locatora).
- **Problem.** „Wygląda dobrze" to twierdzenie bez dowodu; w tej sesji dwa razy trzeba było robić zrzuty ręcznie, żeby zobaczyć zwinięte alerty.
- **Akceptacja.** Przesunięcie elementu o 2 px jest wykrywane przy progu 0,1% na 20 parach zrzutów, bez fałszywych alarmów na zmianie tekstu poza regionem. `ui_a11y` znajduje celowo wstawiony kontrast 2,1:1.
- **Rozmiar.** M. **Zależności.** `browser_*` (jest).

#### A9. Trwały stan sesji i runów

- **Co budujemy.** Zapis stanu runu Dojo, batcha i workflow do `runs/<id>.json` po każdym kroku; `session_resume` (wznów od ostatniego checkpointu, bez powtórzenia wywołań — używa `idempotencyKey`), `run_recover` (po `kill -9` oznacza przerwane runy i proponuje wznowienie).
- **Problem.** Restart procesu zabija run; użytkownik traci 20 minut pracy agenta.
- **Akceptacja.** `kill -9` w środku runu, restart serwera, `session_resume` kończy run; liczba wywołań narzędzi z efektem ubocznym nie rośnie (test porównuje ślad). Run bez checkpointu jest oznaczony `interrupted`, nie `failed`.
- **Rozmiar.** L. **Zależności.** brak.

#### A10. `env_repair`

- **Co budujemy.** `dependency_install` (tylko z lockfile: `npm ci`, `bun install --frozen-lockfile`, `pip install -r`, `cargo fetch`; allowlista, bez `npm install <cokolwiek>`), `env_repair` (brak Node/Python/Docker/przeglądarki → konkretna komenda instalacji, nie wykonanie), `env_verify` (build przechodzi po naprawie).
- **Problem.** Świeża maszyna wymaga 10 ręcznych kroków; `--check` tylko diagnozuje.
- **Akceptacja.** Na czystym kontenerze: `env_repair` → `dependency_install` → `npm run build` przechodzi, w ≤ 3 wywołaniach. Instalacja pakietu spoza lockfile jest odrzucana.
- **Rozmiar.** M. **Zależności.** brak.

#### A11. `publish_dry_run`

- **Co budujemy.** `publish_dry_run` (`npm pack --dry-run`, rozmiar, liczba plików, wersja, zgodność z `CHANGELOG.md`), `publish_check` (czy `NPM_TOKEN` jest, czy wersja jest już zajęta).
- **Problem.** Roadmapa 0.2 czeka na token, a nikt nie sprawdził tarballa po ostatnich zmianach.
- **Akceptacja.** Na `agent-env-mcp-server/` raportuje wersję, rozmiar w granicach 10% od udokumentowanego i listę plików równą dokumentacji; brak tokenu daje `ready: false, reason: NPM_TOKEN` zamiast wyjątku.
- **Rozmiar.** S. **Zależności.** brak.

**Akceptacja wersji 0.7.** Wszystkie punkty zielone, `npm test` w `console/` i `agent-env-mcp-server/` przechodzi, a benchmark 30 zadań (3.7) daje escape rate ≤ 10%.

---

### 3.4 0.8 — Mostki i dystrybucja

Cel wersji: **escape rate ≤ 5%**; instalacja w ≤ 10 minut na Windows, macOS, Linux i w CI.

#### B1. Framework connectorów

- **Co budujemy.** `connector_add` / `connector_list` / `connector_test` / `connector_remove`; adaptery: GitHub, Linear, Notion, Slack, Gmail, Google Calendar. Connector to **adapter nad MCP serverem lub HTTP API**, nie reimplementacja. Każdy connector deklaruje: narzędzia, wymagane scope'y, klasę akcji (`read` / `write` / `irreversible`), mapowanie sekretów, limity tempa. Sekrety zostają w serwerze; model nigdy ich nie widzi.
- **Problem.** Dziś integracja zewnętrzna to `mcp_bridge_add` + ręczne wywołania albo `http_request` z tokenem w środku. To praca dla autora, nie dla użytkownika.
- **Akceptacja.** Sześć connectorów w trybie read-only działa w testach z atrapami; każda akcja `write` wymaga zgody (test: bez zgody żądanie nie wychodzi); token nie pojawia się w żadnym wyniku, zasobie, śladzie ani odpowiedzi API (test na wzorce). `connector_test` na zły token zwraca nazwę zmiennej, nie wartość.
- **Rozmiar.** XL (można dzielić po connectorze: każdy M). **Zależności.** A5 (dowody w PR), polityka zgód (jest).

#### B2. Dwukierunkowa synchronizacja zadań

- **Co budujemy.** `sync_link` (lokalne zadanie ↔ issue), `sync_pull`, `sync_push`, reguły konfliktu: zewnętrzny wygrywa tytuł i status, lokalny wygrywa notatki i ślady; każdy konflikt trafia do `sync_conflicts`. Mapowanie statusów: `todo/doing/done/dropped` ↔ Linear/GitHub.
- **Problem.** Plan jest w MCP, a zespół patrzy w Linear albo issues. Dwa źródła prawdy to dwa razy więcej pracy.
- **Akceptacja.** Trzy cykle synchronizacji nie tworzą duplikatów (test liczy zadania i issues); zmiana statusu po obu stronach kończy się jednym wpisem konfliktu i jednym zwycięzcą, zgodnie z regułą. Zero utraconych notatek (hash przed/po).
- **Rozmiar.** L. **Zależności.** B1.

#### B3. Komunikacja wychodząca

- **Co budujemy.** `notify_send` (Slack, e-mail, webhook) z szablonem, `notify_digest` (podsumowanie runu: co zrobiono, testy, koszt, link do śladu), limity tempa i deduplikacja.
- **Problem.** Wynik pracy zostaje w konsoli; zespół dowiaduje się o nim, gdy ktoś zajrzy.
- **Akceptacja.** Digest zawiera testy, koszt i link; wysyłka powyżej limitu jest odrzucana z podaniem limitu; ten sam digest w 5 minut nie wychodzi dwa razy. Treść przechodzi redakcję sekretów (test).
- **Rozmiar.** M. **Zależności.** B1, A7 (link do dokumentu).

#### B4. Kalendarz i czas

- **Co budujemy.** `calendar_list`, `calendar_create` (przez connector), `time_now` (jeden zegar w śladach, deterministyczny w testach), `schedule_external` (Dojo schedule ↔ kalendarz).
- **Problem.** Harmonogram Dojo jest lokalny; zespół nie widzi, kiedy agent pracuje.
- **Akceptacja.** Utworzenie wpisu w kalendarzu z harmonogramu i odczyt z powrotem; `time_now` jest jedynym źródłem czasu w śladach (test: dwa zdarzenia mają zgodny zegar). Wpis wymaga zgody.
- **Rozmiar.** S. **Zależności.** B1.

#### B5. Dystrybucja: npm, rejestr, Docker, Action, macOS/Windows

- **Co budujemy.** Publikacja npm z `mcpName`; wpis w oficjalnym MCP Registry (namespace `io.github.LukaszZAtos`); obraz OCI z `AGENT_ENV_HOME` jako wolumenem i dashboardem na loopbacku; reużywalny GitHub Action (uruchamia serwer na jeden job, wgrywa handover i ślad jako artefakty); matryca CI `ubuntu`/`macos`/`windows`.
- **Problem.** Instalacja to dziś `npx` z checkoutu albo tarball; CI dowodzi tylko Ubuntu.
- **Akceptacja.** `npm view agent-env-mcp-server version` zwraca wersję; wpis w rejestrze jest widoczny i instalowalny; obraz odpowiada na `--version`; Action wgrywa artefakty w przykładzie; job Windows przechodzi ten sam `npm test` co Linux.
- **Stan (0.1.29).** Zrobione bez kont właściciela: tarball 186 plików z typami
  (`npm publish --dry-run` przechodzi, instalacja z archiwum odpowiada na
  `--version` i na `tools/list` z 88 narzędziami), wieloetapowy `Dockerfile`
  z wolumenem `/data`, użytkownikiem `node` i healthcheckiem `/api/health`
  (lokalnie `hadolint` czysty; brak demona Dockera, więc build, `curl` i próba
  MCP są w CI na prawdziwym Dockerze), push obrazu do `ghcr.io` na `main`
  z `GITHUB_TOKEN`, akcja kompozytowa z wejściami `token`/`home`/`port`
  i workflow, który jej używa. Brakuje rzeczy właściciela: publikacji npm
  (`npm view` wciąż `E404`), wpisu w oficjalnym rejestrze MCP dla
  `io.github.LukaszZAtos/agent-env-mcp-server`, publicznego widoku pakietu
  ghcr i jobów macOS/Windows. Szczegóły: `docs/distribution.md`.
- **Rozmiar.** L. **Zależności.** A11, sekret `NPM_TOKEN` (procedura w `agent-env-mcp-server/docs/releasing.md`).

#### B6. Hartowanie mostka MCP

- **Co budujemy.** Per mostek: budżet tokenów, allowlista narzędzi, klasyfikacja ryzyka, cache schematów, health check z degradacją < 1 s, timeout i circuit breaker, „dane, które mogą wyjść" (allowlista pól).
- **Problem.** Martwy mostek blokuje run; obcy serwer widzi wszystko, co wyślemy.
- **Akceptacja.** Martwy mostek nie zatrzymuje runu (test: 100% zadań kończy się, mostek oznaczony `degraded`); narzędzie spoza allowlisty jest odrzucane; wyjście danych zawiera tylko dozwolone pola (test na kanarku).
- **Rozmiar.** L. **Zależności.** B1.

#### B7. Dokumentacja zewnętrzna (Context7-like)

- **Co budujemy.** `docs_lookup` (zapytanie do Context7 lub innego źródła dokumentacji bibliotek), `docs_pin` (zapis wersji dokumentacji w pamięci projektu), integracja z `rag_*` jako osobna kolekcja.
- **Problem.** Agent zna bibliotekę z treningu i halucynuje API. Dziś ratuje go `web_fetch`, który nie jest indeksowany.
- **Akceptacja.** Pytanie o API biblioteki zwraca fragment z linkiem i wersją; nieznana biblioteka zwraca `not found` zamiast zgadywania; zapisana dokumentacja jest dostępna offline w kolejnej sesji.
- **Rozmiar.** M. **Zależności.** brak (Context7 to zewnętrzne źródło).

#### B8. Connector bazy danych

- **Co budujemy.** `db_connect` (Postgres/Supabase, read-only na poziomie roli, nie na poziomie SQL), `db_query_remote` (parametryzowane, limit wierszy, timeout), `db_schema_remote`, jawne oznaczenie „to nie jest sandbox".
- **Problem.** Jest `sqlite`; chmurowa baza wymaga wyjścia z MCP.
- **Akceptacja.** Zapytanie `DROP`/`UPDATE` jest odrzucane przed wysłaniem, gdy rola jest read-only; wynik > limitu wierszy jest obcinany z liczbą pominiętych; łańcuch połączenia nigdy nie trafia do wyniku.
- **Rozmiar.** M. **Zależności.** B1.

**Akceptacja wersji 0.8.** Escape rate ≤ 5%; instalacja na trzech systemach i w CI; sześć connectorów read-only + trzy write za zgodą; martwy mostek nie psuje runu.

---

### 3.5 0.9 — Uczenie i koszt

Cel wersji: **koszt na zadanie −20% przy niepogorszonej jakości**; **0 niepopartych wniosków** w promowanych skillach.

#### C1. Dziennik wyników (outcome ledger) — **zrobione dla testów (0.1.3); Dojo i OTLP otwarte**

- **Co budujemy.** Każdy run dostaje `outcome`: `success` / `partial` / `failed` / `unknown`, z **dowodem**: wynik testów, health URL, diff, zrzut, ocena człowieka. `outcome_record`, `outcome_query`, eksport OTLP do obserwowalności (Langfuse/Phoenix).
- **Problem.** Dziś „sukces" to brak błędu w odpowiedzi narzędzia. Bez wyniku nie ma uczenia.
- **Akceptacja.** 100% runów Dojo ma wiersz outcome; run bez dowodu jest `unknown` i widać go w raporcie jako lukę. Eksport OTLP waliduje się w Phoenix (test integracyjny na atrapie).
- **Rozmiar.** L. **Zależności.** A1, A6.
- **Stan (0.1.3).** Zrobione: magazyn `$AGENT_ENV_HOME/outcomes/outcomes.jsonl` (append-only, poza pamięcią procesu), wpisy z `test_run` i `test_rerun_failed` (z `previousRunId` przy rerunie), narzędzia `outcome_record` / `outcome_query` / `outcome_summary` z filtrami i trendem, odporność na ucięty wiersz (`skippedLines`) i wpis bez dowodu jako `unknown`. Odczyt idzie z dysku przy każdym zapytaniu, więc restart i drugi proces widzą tę samą historię; test 61b bootuje drugi proces na tym samym home i znajduje oba przebiegi. **Otwarte:** wpisy z runów Dojo (dziś tylko ścieżka testowa), eksport OTLP, `partial` z prawdziwym dowodem częściowym. Decyzja, której plan nie precyzował: dziennik leży w `AGENT_ENV_HOME`, nie w katalogu projektu, bo domyślny home (`.agent-env/`) i tak jest w workspace, a plik stanu nie brudzi repozytorium użytkownika; ścieżkę zmienia `AGENT_ENV_OUTCOMES_FILE`.

#### C2. Refleksje z ugruntowaniem ✅ (0.1.4)

- **Co budujemy.** Każda refleksja musi cytować `trace_id` i powtarzalny dowód (test, log, diff). `reflection_verify` odrzuca twierdzenie bez dowodu; `reflection_evidence` pokazuje, co potwierdza wniosek. Model może formułować wniosek, ale nie może go wymyślić.
- **Problem.** „Agent uważa, że problemem był brak pamięci" to hipoteza, nie wiedza. Bez reguły dowodowej produkt będzie się uczył fikcji.
- **Akceptacja.** Zestaw 20 celowo niepopartych refleksji: **0** przechodzi weryfikację. Refleksja poparta trace'em przechodzi i linkuje się w grafie. Odsetek odrzuconych jest metryką produktu.
- **Rozmiar.** M. **Zależności.** C1.
- **Stan (0.1.4).** Zrobione: magazyn `$AGENT_ENV_HOME/reflections/grounded.jsonl` (append-only, jeden wiersz na refleksję, poza pamięcią procesu) i cztery narzędzia z grupy `reflections`: `reflection_grounded_save` (weryfikuje i zapisuje), `reflection_grounded_list` (filtry `status`/`kind`/`sessionId`/`runId`/`since`, `byStatus`, `skippedLines`), `reflection_verify` (ponowna weryfikacja bez zapisu, `changed`), `reflection_evidence` (dowód z fragmentem prawdziwego rekordu). Dowód jest rozwiązywany w realnym magazynie: `outcome` po `out_...` albo `trun_...` z dziennika C1, `trace` po `trc_...` z logu śladów. Brak rekordu (`evidence_not_found`), niezgodny `expectOutcome` (`evidence_mismatch`), brak dowodu (`evidence_missing`) i zbyt krótkie uzasadnienie odrzucają wpis jawnym błędem; wpis zostaje w pliku jako `rejected` z powodami, więc odsetek odrzuceń jest metryką z prawdziwych danych. Refleksja przyjęta dostaje krawędź w grafie (`reflection → run` albo `reflection → trace`). **Akceptacja:** 20 celowo niepopartych refleksji w teście 62a — 0 przyjętych; integracja 62b robi na żywej instancji zielony i czerwony `test_run`, zapisuje refleksję ugruntowaną (przyjęta) i nieugruntowaną (odrzucona z `evidence_not_found`), potem bootuje drugi proces na tym samym home i znajduje oba wpisy oraz powtarza `reflection_verify`. **Otwarte:** brak jeszcze metryki „odsetek odrzuconych” w widoku konsoli (dziś tylko w odpowiedzi narzędzia), brak wpisów refleksji spiętych z Dojo, brak promocji refleksji do skilla (to C3/C4), odwołanie `file`/`diff` jako dowodu nie jest jeszcze obsługiwane — są `outcome` i `trace`. Decyzja, której plan nie precyzował: nazwy narzędzi `reflection_grounded_save` i `reflection_grounded_list`, bo `reflection_propose` i `reflection_list` już istnieją w grupie `evolution`; nowa grupa `reflections` trafia do profilu `research` i `full`; brak flagi „zapisz bez weryfikacji” — obejścia nie ma.

#### C3. Bramka promocji skilla ✅ (0.1.5)

- **Co budujemy.** Skill promowany tylko wtedy, gdy: (a) przechodzi `eval_suite`, (b) wygrał na ≥ 5 runach, (c) dolna granica przedziału Wilsona na sukces jest wyższa niż poprzedniej wersji. `skill_promote`, `skill_demote`, `skill_compare`.
- **Problem.** Mamy wersje i rollback, ale nie mamy reguły, która mówi „ta wersja jest lepsza". Dziś decyduje wrażenie.
- **Akceptacja.** Promocja bez ewaluacji jest odrzucana; promocja przy 4 runach jest odrzucana z podaniem braku próby; rollback w jednym wywołaniu przywraca poprzednią wersję i ślad to pokazuje. Test statystyczny na danych syntetycznych: 6/6 vs 5/10 nie promuje.
- **Rozmiar.** M. **Zależności.** C1, `eval_suite_*` (jest).
- **Stan (0.1.5).** Zrobione: grupa `promotion` z trzema narzędziami. `skill_promote` rozwiązuje każdy `runId` w dzienniku C1 (`evidence_not_found`), wymaga przechodzącej ewaluacji (rekord `EvalStore` z `passed: true` albo wiersz dziennika z `source: "eval"` i `outcome: "success"` dla tego skilla i wersji — `no_evaluation`), co najmniej 5 runów z werdyktem (`insufficient_runs` z liczbą brakujących) i dolnej granicy Wilsona wyższej niż u wersji zastępowanej (`low_confidence`); runy `unknown` są liczone, ale poza próbą. Decyzja trafia do `$AGENT_ENV_HOME/promotions/promotions.jsonl` (append-only, czytana z dysku, ucięty wiersz w `skippedLines`). `skill_demote` przywraca poprzednią wersję w jednym wywołaniu, `skill_compare` pokazuje te same liczby bez zapisu plus historię decyzji. **Akceptacja:** test 63a sprawdza granice (4 runy, 5 runów, 5/5, 3/5, 5/10, 6/6, 0/5, brak próby) i to, że 5/10 (0.2363) nie zastępuje 6/6 (0.6096); test 63b robi realne `test_run` z fixture'ów, przyjmuje promocję przy 5 zielonych runach i ewaluacji, odmawia przy 4 runach, przy braku ewaluacji, przy wymyślonym `runId` i przy 0/5 przeciw 5/5, potem restartuje proces i znajduje wszystkie decyzje z powodami oraz `skippedLines`. **Otwarte:** runy nie są przypisywane do skilla automatycznie — wywołujący podaje `runIds` albo wpis w `evidence.skillSlug`/`skillVersion`; dowód ewaluacji z dziennika jest deklaracją runnera (nie ma jeszcze narzędzia, które samo uruchamia suitę ewaluacyjną); brak widoku historii promocji w konsoli (jest w `skill_compare`); `skill_demote` zapisuje przywróconą treść jako nowy snapshot, nie cofa numeru wersji; brak testu istotności między dwiema wersjami poza porównaniem dolnych granic. Decyzje, których plan nie precyzował: `z = 1.959964` (dwustronny 95%), historia promocji w `skill_compare` zamiast czwartego narzędzia, grupa `promotion` w profilach `ops` i `full`.

#### C4. Kompilator trajektorii → skill ✅ (0.1.6)

- **Co budujemy.** `trace_mine` (powtarzalne n-gramy narzędzi z `pattern_analyzer_scan`), `skill_candidate` (szkic `SKILL.md` z parametrami i warunkami), `skill_candidate_accept` (wymaga C3), pomiar użycia: ile razy skill został wybrany i z jakim wynikiem.
- **Problem.** Doświadczenie zostaje w śladach i nikt go nie zamienia w procedurę.
- **Akceptacja.** Na 200 śladach: ≥ 10 kandydatów, z tego ≥ 3 zaakceptowane i użyte w kolejnych runach (mierzone `skill_usage`), a użycie podnosi sukces o ≥ 5 pkt proc. w porównaniu z brakiem skilla.
- **Rozmiar.** L. **Zależności.** C1, C3.
- **Stan (0.1.6).** Zrobione: grupa `trajectory` z pięcioma narzędziami. `trace_mine` liczy okna 3–5 wywołań w zdarzeniach `ok` i zwraca wsparcie, sesje i identyfikatory śladów (`groupBy: "timeline"` domyślnie, bo API konsoli daje każdemu wywołaniu własny `sessionId`; `session` trzyma ścieżkę w jednej sesji). `skill_candidate` sprawdza podaną sekwencję w logu ponownie i zapisuje kandydata (nazwa, opis, numerowane kroki, warunki użycia z grupami narzędzi, treść `SKILL.md`, `traceIds`); brak sekwencji to `insufficient_evidence`. `skill_candidate_accept` zapisuje kandydata jako wersję skilla i woła `promotionGate` z C3 (ewaluacja, 5 runów, dolna granica Wilsona), odmowa wraca z `isError: true` i nowym snapshotem kandydata. `skill_usage` liczy wpisy dziennika `source: "skill"` z `evidence.skillSlug`: wywołania, sukcesy, porażki, runy bez werdyktu, dolną granicę i rozbicie na wersje. Kandydaci leżą w `$AGENT_ENV_HOME/trajectories/candidates.jsonl` (append-only, najnowszy snapshot na id wygrywa, ucięty wiersz w `skippedLines`). **Akceptacja:** test 64a (dwa sesje, jedno wystąpienie, pominięte błędy, snapshoty i uszkodzony wiersz) i 64b (realne `test_detect`→`test_run`→`test_failures` w logu, kandydat z dowodem, odmowa bez dowodu, bramka przyjęta przy 5 runach i ewaluacji, odrzucona bez, liczniki `skill_usage` 5/4/1, restart z `skippedLines: 1`). **Otwarte:** plan zakłada 200 śladów i ≥10 kandydatów przy ≥3 przyjętych — test używa krótkiego logu i jednego kandydata; miara „użycie podnosi sukces o ≥5 pkt proc.” nie jest jeszcze liczona (brak grupy kontrolnej bez skilla); `runIds` w dowodzie kandydata są puste, bo ślady narzędzi nie niosą identyfikatora runu (wpisy `source: "skill"` wiążą się z runami przez `evidence.runId`); brak widoku kandydatów w konsoli (jest `skill_candidate_list`). Decyzja, której plan nie precyzował: dodano `skill_candidate_list`, bo stan kandydatów musi być czytelny po restarcie; `groupBy: "timeline"` jako domyślne, bo inaczej ścieżka nigdy się nie powtarza.

#### C5. Ewaluacje jako produkt ✅ (0.1.7)

- **Co budujemy.** Repozytorium zadań złotych (30 startowych), uruchamianie nocne, wynik per skill/model/wersja, porównanie eksperymentów w jednym widoku, blokada promocji przy regresji.
- **Problem.** Ewaluacje są, ale nie ma z nich decyzji. Braintrust i Langfuse robią to dobrze — my musimy to mieć w pętli.
- **Akceptacja.** Nocny job publikuje wynik (sukces, koszt, p95); regresja > 3 pkt proc. blokuje promocję i tworzy wpis w dzienniku; widok pokazuje dwie wersje obok siebie.
- **Rozmiar.** L. **Zależności.** C1, C3.
- **Stan (0.1.7).** Zrobione: grupa `evaluation` z pięcioma narzędziami. Zadanie złote to plik w `$AGENT_ENV_HOME/golden/tasks` (`AGENT_ENV_GOLDEN_TASKS_DIR`): `id`, `prompt`, `command`, `expectExitCode`, opcjonalny `expectStdoutContains`, `timeoutMs` i `scope` (skill, wersja, model). 30 zadań startowych leży w repo (`console/agent-env-mcp-server/golden/tasks/`) i jest kopiowanych do home przy pierwszym odczycie, więc zadania są danymi, nie kodem; zepsuty plik trafia do `skippedFiles`. `golden_task_list` czyta repozytorium, `golden_task_save` zapisuje jedno zadanie. `eval_run` naprawdę uruchamia każdą komendę (`/bin/sh -c`, cwd zadania, timeout, porównanie kodu wyjścia i fragmentu stdout) i zwraca wynik per zadanie (`passed`, `durationMs`, `detail`) oraz zbiorczo (`total`, `passed`, `failed`, `passRate`, `durationMs`, `p95Ms`), a przebieg zapisuje w `$AGENT_ENV_HOME/golden/runs.jsonl` (`AGENT_ENV_GOLDEN_RUNS_FILE`) i w dzienniku C1 jako `source: "eval"` — to jest dowód, który czyta bramka C3; przebieg z choćby jednym niezdanym zadaniem jest `failed`. `eval_compare` pokazuje dwie wersje obok siebie: `passRate`, różnicę w punktach procentowych, p95, zadania ze zmienionym werdyktem, historię przebiegów i `skippedLines`. `eval_schedule` zapisuje harmonogram (`$AGENT_ENV_HOME/golden/schedule.json`, `AGENT_ENV_GOLDEN_SCHEDULE_FILE`), a serwerowy tick (30 s, `disableScheduler` go wyłącza) uruchamia przebieg, gdy `nextAt` minął, i przesuwa okno. Bramka promocji (`promotionGate`, wspólna dla `skill_promote` i `skill_candidate_accept`) porównuje ostatni przebieg kandydata z ostatnim przebiegiem wersji, którą zastępuje; spadek większy niż 3 pkt proc. dodaje powód `regression: …`, `isError: true` i wpis w dzienniku promocji. **Akceptacja:** test 65a (zadanie jako plik, kopia 30 zadań, zepsute pliki, kod wyjścia, fragment stdout, timeout, magazyn przebiegów z uciętym wierszem, granica 3 pkt) i 65b (realne przebiegi v3 = 2/2 i v2 = 1/2, nocny przebieg z `runNow`, `eval_compare` z `regression`, `skill_promote` odrzucone z powodem `regression` i `isError: true`, restart z tymi samymi zadaniami, przebiegami i `skippedLines: 1`).
- **Otwarte:** koszt nie jest liczony (zadanie nie ma modelu ani ceny, więc raport podaje sukces i p95, nie koszt); zadania startowe to szybkie kontrole tego repozytorium, a nie zadania domenowe użytkownika; nie ma widoku ewaluacji w UI (jest `eval_compare`); harmonogram działa w ticku serwera, więc proces musi żyć — osobny cron systemowy nie jest podłączony; `skippedLines` liczy też puste linie w pliku przebiegów.

#### C6. Router modeli z paragonem ✅ (0.1.8)

- **Co budujemy.** Decyzja o modelu na podstawie **własnych pomiarów** (klasa zadania → koszt i sukces z C1), A/B na 10% ruchu, cache odpowiedzi i cache semantyczny, kompresja kontekstu (`context_pack` jest), każde wywołanie dostaje `route_reason` i `route_id`.
- **Problem.** Mamy `agent_efficiency_model_tier_route` i `roi_cache_*`, ale decyzja nie jest sprzężona z wynikiem. Routing bez pomiaru to zgadywanie.
- **Akceptacja.** Ten sam sukces na benchmarku, koszt **−20%**; każdy wybór modelu ma w śladzie powód i identyfikator; A/B pokazuje różnicę istotną statystycznie albo eksperyment jest zamykany jako „brak efektu".
- **Rozmiar.** L. **Zależności.** C1, C5.
- **Stan (0.1.8).** Zrobione: grupa `routing` z pięcioma narzędziami. Cennik leży w `$AGENT_ENV_HOME/routing/prices.json` (`AGENT_ENV_PRICES_FILE`): cena wejścia i wyjścia za 1 mln tokenów, `tier`, notatka i model bazowy; trzy przykładowe tiery są kopiowane z paczki przy pierwszym odczycie. `model_price_list` czyta cennik, `model_price_save` zapisuje model (i flagą `baseline: true` ustawia model bazowy). `model_route` decyduje z pomiarów: przebiegi złote z C5 (model w `scope`) i paragony (model, klasa zadania, werdykt). Bierze najlepszy zmierzony odsetek sukcesu, dopuszcza modele w granicach 3 pkt proc. i wybiera najtańszy z dopuszczonych; tańszy model dalej niż 3 pkt proc. dostaje `regression_excluded`, brak pomiarów daje `no_data_fallback` z modelem bazowym, a `qualityFloorPct` podnosi próg. Każda decyzja ma `routeId` (`rte_…`), `reason`, listę `alternatives` z liczbami, `estimatedCostUsd`, `baselineCostUsd` i `savingPct`; decyzje leżą w `routing/routes.jsonl` (`AGENT_ENV_ROUTES_FILE`). `route_receipt` liczy `costUsd` z cennika, `baselineCostUsd` dla tych samych tokenów na modelu bazowym i `savingPct`, zapisuje też `durationMs`, werdykt, `routeId` i `ledgerId` wpisu C1 (`source: "model"`, `kind: "model_call"`); model bez ceny to odmowa `unknown_model`, a tańszy model ponad 3 pkt proc. poniżej bazy daje `regression: { blocked: true, reason }`. Paragony leżą w `routing/receipts.jsonl` (`AGENT_ENV_RECEIPTS_FILE`), ucięty wiersz trafia do `skippedLines`. `route_report` sumuje koszt, oszczędność w dolarach i procentach, `meetsTarget` (cel 20%, przy niższym wyniku `note` mówi „poniżej celu”), koszt i sukces per model, liczbę regresji oraz A/B (kontrola i treatment, dwuproporcjowy test z, werdykt `significant`, `no_effect` albo `no_effect_yet`). **Akceptacja:** test 66a (cennik i koszt, wybór najtańszego w granicach 3 pkt, wykluczenie regresji, próg jakości, fallback bez danych, stabilny bucket A/B, raport oszczędności z uczciwym „poniżej celu”, uszkodzone wiersze) i 66b (realne `eval_run` per model, trasa tańsza o >90% na tych samych tokenach, pięć paragonów z wpisami dziennika, odmowa bez ceny, spadek oceny w C5 i powrót do droższego modelu z `regression_excluded`, paragony z `regression.blocked`, raport A/B, restart z tymi samymi sumami i `skippedLines: 1`).
- **Otwarte:** cache odpowiedzi i cache semantyczny (`roi_cache_*`) nie są jeszcze wpięte w trasę, więc paragon nie dzieli ruchu na trafienia i chybienia; kompresja kontekstu jest osobnym narzędziem (`context_pack`) i router jej nie wymusza; cennik startowy to przykładowe ceny — przed pomiarem kosztu trzeba wpisać ceny dostawcy; A/B na 10% ruchu wymaga paragonów z obu ramion, więc werdykt pojawia się dopiero po zebraniu próby; brak widoku tras w UI (jest `route_report`).

#### C7. Budżety per zadanie i agent ✅ (0.1.9)

- **Co budujemy.** Koperta budżetu (`task`, `run`, `project`, `agent`), twardy stop, plan degradacji (tańszy tier → mniej kroków → pytanie do człowieka), prognoza przed startem (`cost_predictor_*` jest), rozliczenie po.
- **Problem.** `roi_budget_guard` istnieje, ale nie ma jednej koperty na zadanie i ścieżki „co robimy, gdy brakuje".
- **Akceptacja.** Run nie przekracza budżetu o więcej niż 5%; przy 80% budżetu uruchamia się degradacja; przy 100% run zatrzymuje się z raportem, nie z wyjątkiem. Trzy scenariusze w teście.
- **Rozmiar.** M. **Zależności.** C6.
- **Stan (0.1.9).** Zrobione: grupa `budget` z pięcioma narzędziami. Koperta leży w `$AGENT_ENV_HOME/budgets.json` (`AGENT_ENV_BUDGETS_FILE`): limit USD, limit tokenów, `degradeAtPct` (80), `hardStopPct` (100), zakres `task`, `agent`, `run` albo `project` i referencja. Każda zmiana to wiersz w `budgets.jsonl` (`AGENT_ENV_BUDGETS_JOURNAL_FILE`), a ucięty wiersz jest w `skippedLines`. Zużycie to suma paragonów C6 z tym samym `taskId` albo `agent` (paragon dostał oba pola). `budget_forecast` liczy medianę kosztu i tokenów z paragonów dla klasy zadania razy kroki; bez historii bierze jedną cenę z cennika i mówi `no_history`; gdy prognoza przekracza kopertę, zwraca `fits: false` i ostrzeżenie `over_budget` jeszcze przed pracą. `budget_check` to twardy stop na przewidywanym zużyciu: przekroczenie `hardStopPct` daje `isError: true`, powód `budget_exceeded`, wpis C1 (`source: "budget"`, `kind: "budget_refusal"`, `workStarted: false`) i zdarzenie `refusal`; między 80% a stopem zwraca `policy: "degrade"`. Degradacja to polityka budżetu: `model_route` z `budgetTaskId` albo `budgetAgent` liczy przewidywany stan koperty i wybiera najtańszy model z cennika z powodem `budget_degrade` — ta sama decyzja co w C6, bez nowego mechanizmu. `budget_report` rozlicza kopertę: koszt, procent, reszta, wywołania, podział na modele, stan i liczba odmów. **Akceptacja:** test 67a (koperta i zapis, zużycie per zadanie i agent, stany `ok`/`degrade`/`stop` liczone z przewidywanego zużycia, limit tokenów, prognoza z historii i bez niej, stop, dziennik z uciętym wierszem) i 67b (dwa realne paragony, prognoza `over_budget`, zgoda z `policy: "degrade"`, `model_route` z `budget_degrade`, odmowa z wpisem C1 `workStarted: false`, raport bez przekroczenia limitu, restart z tym samym zużyciem i `skippedLines: 1`).
- **Otwarte:** stop ocenia przewidywane zużycie, a nie przyszłą cenę dostawcy — prognoza to mediana z historii; plan degradacji zatrzymuje się na tańszym tierze i nie schodzi dalej do „mniej kroków → pytanie do człowieka”; budżety `run` i `project` dzielą pola `taskId`/`taskClass`, więc nie mają osobnego licznika; `roi_budget_guard` i `cost_predictor_*` zostają osobnymi narzędziami i nie są podłączone do koperty; brak widoku budżetów w UI (są `budget_status` i `budget_report`).

#### C8. Kiedy nie optymalizować ✅ (0.1.10)

- **Co budujemy.** Tabela decyzji: kiedy routing/cache/kompresja **nie** ma sensu (krótkie zadania, unikalny kontekst, wysoka zmienność, koszt narzutu > oszczędności). `optimization_advice` zwraca rekomendację z liczbami; automatyczne wyłączanie routingu poniżej progu tokenów.
- **Problem.** Optymalizacja może kosztować więcej, niż oszczędza — najczęstszy błąd w takich systemach.
- **Akceptacja.** Narzut routingu < 3% kosztu zadania (pomiar); dla 3 klas zadań system sam mówi „nie optymalizuj" i to uzasadnia liczbą; wyłączenie routingu daje wynik zgodny z rekomendacją.
- **Rozmiar.** M. **Zależności.** C6, C7.
- **Stan (0.1.10).** Zrobione: grupa `optimization_advice` z dwoma narzędziami. `optimization_advice` czyta paragony C6, cennik C6 i koperty C7 i zwraca `decision` (`optimize` / `do_not_optimize`), `code`, `reason` oraz `numbers` (koszt zadania, koszt najtańszego modelu, oczekiwana oszczędność, udział narzutu, wariancja, pozostały budżet). Kody „nie optymalizuj”: `short_task` (mniej tokenów niż próg routingu, domyślnie 1000), `overhead_above_limit` (narzut 0.00002 USD to 3% lub więcej kosztu zadania), `high_variance` (koszt klasy waha się ponad 100% wokół średniej), `no_data` (brak paragonu dla klasy), `budget_exhausted` (koperta na twardym stopie) i `no_saving`; „tak” dają `worth_it` i `budget_degrade`. Każda decyzja jest wpisem C1: pominięcie to `source: "optimization"`, `kind: "optimization_skip"`, `outcome: "success"`, `evidence.workPerformed: false` i `skippedOptimization: true`, a wybór to `kind: "optimization_choice"` — dzięki temu „nie opłacało się” da się odróżnić od „nie udało się”. Decyzje leżą w `$AGENT_ENV_HOME/optimization/advice.jsonl` (`AGENT_ENV_ADVICE_FILE`), a `optimization_advice_history` je czyta (ucięty wiersz w `skippedLines`). Router stosuje ten sam próg: `model_route` poniżej progu zwraca model bazowy z `routing: "disabled"` i powodem `routing_disabled: short_task`. Próg to `AGENT_ENV_MIN_ROUTING_TOKENS` (1000), a koszt narzutu `AGENT_ENV_ROUTING_OVERHEAD_USD` (0.00002). **Akceptacja:** test 68a (każdy powód z liczbą, `worth_it`, budżet `stop` i `degrade`, magazyn z uciętym wierszem) i 68b (trzy klasy zadań: `short_task`, `overhead_above_limit`, `high_variance`, wpisy C1 `optimization_skip` z `workPerformed: false`, `model_route` z `routing: "disabled"` zgodne z rekomendacją, restart z tymi samymi decyzjami i `skippedLines: 1`).
- **Otwarte:** narzut routingu to udokumentowane założenie (0.00002 USD na decyzję), a nie zmierzony rachunek dostawcy; decyzja obejmuje routing, a cache i kompresja mają własne narzędzia (`roi_cache_*`, `context_pack`) bez wspólnej tabeli; „unikalny kontekst” jest mierzony zmiennością kosztu i brakiem historii dla klasy, a nie analizą treści; `optimization_advice` zapisuje decyzję przy każdym wywołaniu (brak cache decyzji); brak widoku rekomendacji w UI.

**Akceptacja wersji 0.9.** Koszt na zadanie −20% bez spadku sukcesu > 1 pkt proc.; 0 niepopartych refleksji; każda promocja skilla ma dowód; budżet nieprzekroczony.

---

### 3.6 1.0 — Zaufanie i kontrakt

Cel wersji: produkt można dać agentowi, zespołowi i audytorowi.

#### D1. Spisany przegląd bezpieczeństwa ✅ (0.1.11)

- **Co budujemy.** Threat model po punktach wejścia: argument narzędzia, sandbox, guard komend, token dashboardu, CSP, sekret i jego klucz, containment ścieżek, importowane skille, socket Dockera, przeglądarka, `web_fetch`, **connectory i mostki**. Każdy wiersz: asset, atakujący, kontrola, ryzyko szczątkowe. Znaleziska z id, wagą, statusem i testem regresyjnym.
- **Akceptacja.** Każde znalezisko `fixed` ma test w suite; żadne nie jest „miękkie" w prozie; strona `agent-env-mcp-server/docs/security.md` ma datę i tabelę. Zero znalezisk bez statusu.
- **Rozmiar.** L. **Zależności.** B1, B6.
- **Stan (0.1.11).** Zrobione: przegląd z 2026-12-12 z tabelą S1–S6 w `agent-env-mcp-server/docs/security.md` (każde znalezisko ma wagę, status i krok testu). Naprawione: **S1 (krytyczne)** — `hasScope` dawało roli `admin` wszystkie prawa, więc token z `role: "admin"` i `scopes: ["traces:read"]` uruchamiał dowolne narzędzie przez `/api/tools/invoke`; teraz pełne prawa daje tylko zakres `admin`; **S2** — limit prób logowania (`AGENT_ENV_AUTH_MAX_FAILURES`, `AGENT_ENV_AUTH_LOCK_MS`, `429` + `Retry-After`); **S3** — nagłówki bezpieczeństwa (CSP z `script-src 'self'`, `frame-ancestors 'none'`, `nosniff`, `X-Frame-Options`, `Referrer-Policy`, `Permissions-Policy`, HSTS za HTTPS), z bootstrapem motywu w `/theme-boot.js`; **S4** — `tokens.json` i `operator-auth.json` z trybem 0600 (`writeFileAtomic` przyjmuje tryb); **S5** — błędy handlerów wracają jako JSON (413/400/500) bez stosu i bez strony HTML; **S6** — test skanujący `console/src` na `dangerouslySetInnerHTML` i `innerHTML`. Sprawdzone bez dziury: containment ścieżek, schematy wejścia, integralność JSONL, limit ciała (413), sekrety w odpowiedziach, listy tokenów i sesji, odwołanie tokenu; `npm audit --omit=dev` = 0 w obu paczkach. Testy: suita 69 (11 kroków) na żywej instancji, z restartem i zachowanym stanem. **Otwarte:** token bez `expiresInDays` nie wygasa; token wydany przez konsolę jest redagowany (`[REDACTED:aenv_token]`), więc wydaje się go przez stdio MCP; `/mcp` ufa `X-Forwarded-Proto` przy budowie URL; limit logowania nie ufa `X-Forwarded-For`, więc za proxy działa globalnie.

#### D2. Wersje store'ów i migracje ✅ (0.1.12, 2026-12-12)

- **Co budujemy.** `schemaVersion` w każdym store (w tym notatka pamięci, frontmatter skilla, handover), migracja przy starcie, `--migrate --dry-run`, odmowa dla nowszej wersji bez przepisywania pliku.
- **Akceptacja.** Home z 0.8 otwiera się w 1.0 po jednej migracji; home z 1.1 jest odrzucony z numerem wersji i plik pozostaje identyczny (hash); drugie uruchomienie nie zmienia bajtów.
- **Rozmiar.** L. **Zależności.** brak (istnieje jako zadanie 7 w roadmapie pakietu).
- **Stan (0.1.12).** Zrobione: `STORE_SCHEMA_VERSION = 1` i `migrateAgentHome` w `agent-env-mcp-server/src/store/schema.ts`, wołane przez `createUnifiedStores` przed pierwszym odczytem store'u. Wersję nosi dokument JSON (`schemaVersion`, a gdy store ma już `version`, to pole jest wersją), rekord JSONL (`version`, tylko odczyt i weryfikacja) i frontmatter `SKILL.md` (`schema_version`). Dokument bez wersji dostaje `schemaVersion: 1` z zachowaniem wszystkich pól; starsza wersja jest przenoszona; każdy zapis jest atomowy, więc po przerwaniu plik jest stary albo nowy, a następny start kończy resztę (test 70e). Plik `.schema.json` w home zapisuje listę zmigrowanych plików po udanych zapisach. Nowsza wersja (JSON, skill albo rekord JSONL) odrzuca cały home przed jakimkolwiek zapisem — komunikat ma numer wersji i plik, a hash każdego pliku zostaje ten sam. `--migrate --dry-run` i `--migrate` w CLI korzystają z tego samego planu. Uszkodzony JSON jest raportowany jako `skip` i nietknięty. Testy: suita 70 (6 bloków: 70a migracja i zachowanie rekordów, 70b dry-run, 70c przyszła wersja dla JSON/skilla/JSONL, 70d dane uszkodzone, 70e przerwany zapis, 70f żywa instancja z restartem i porównaniem hashy). Plik zapisany po ostatniej udanej migracji (mtime > `updatedAt` w `.schema.json`) jest uznawany za bieżący i nie jest stemplowany, więc store, który przy własnym zapisie gubi `schemaVersion`, nie wywołuje zapisu przy każdym starcie; starszy plik bez wersji nadal jest adoptowany. **Otwarte:** migracja jest per plik (atomowo), nie transakcyjna dla całego home — przy przerwaniu między plikami home jest częściowo nowy, a następny start dokańcza; reguła mtime zawodzi przy cofniętym zegarze albo pliku skopiowanym z zachowaniem starego mtime; brak migracji dla plików binarnych (snapshoty) i SQLite.

#### D3. Rejestr akcji nieodwracalnych ✅ (0.1.13, 2026-12-12)

- **Co budujemy.** Jedna lista akcji nieodwracalnych (`git_push`, `deploy_run`, `publish`, `notify_send` do wielu, `db_execute` na zdalnej bazie, `connector` write), każda z: wymaganą zgodą, TTL, powiązaniem hash, opcjonalną zasadą „cztery oczy", i `dry_run` tam, gdzie to możliwe.
- **Problem.** Dziś zgoda jest per narzędzie, nie per klasa ryzyka; agent może obejść ją przez `sandbox_exec`.
- **Akceptacja.** Guard obejmuje też `sandbox_exec` (komenda `git push` bez zgody jest odrzucana — test); każda akcja z listy ma test „bez zgody nic nie wyszło"; wygasła zgoda jest odrzucana.
- **Rozmiar.** M. **Zależności.** A4, A6.
- **Stan (0.1.13).** Zrobione: rejestr `IRREVERSIBLE_ACTIONS` w `agent-env-mcp-server/src/irreversible/registry.ts` jest jedynym źródłem prawdy — 12 akcji (`publish` i `secret_write` critical z czterema oczami, `git_push`, `deploy_run`, `home_delete`, `sandbox_exec`, `connector_write`, `db_execute`, `trace_wipe` high, `memory_write` i `notify_send` medium, `secret_read` low bez zgody), każda z wagą, opisem, czasem życia zgody (10–60 min) i możliwością `dry_run`. Strażnik (`src/irreversible/guard.ts`) jest wołany w `installPolicyGuardAndFilter` przed każdym handlerem, więc dodanie wiersza do listy wystarcza, żeby chronić akcję — łącznie z komendą ukrytą w `sandbox_exec` i `sandbox_run` (dopasowanie tekstu komendy bije dopasowanie narzędzia, a przy kilku akcjach naraz wygrywa najcięższa). Odmowa ma w pierwszej linii `IRREVERSIBLE_CONSENT_REQUIRED:<id>`, powód (`no_consent`, `expired`, `revoked`, `params_mismatch`, `second_eye_required`, `read_only_access`) i gotową komendę zgody; każda odmowa trafia do dziennika C1 jako `source: "irreversible"`, `kind: "irreversible_refused"`, `outcome: "failed"`, `evidence.workPerformed: false`, więc „nie mam zgody" nie wygląda jak „nie udało się". Zgody leżą w `$AGENT_ENV_HOME/consents/consents.jsonl` (`AGENT_ENV_CONSENTS_FILE`), append-only, z czasem życia i opcjonalnym powiązaniem `paramsHash`; odwołanie to nowy wiersz tego samego id, a ucięty wiersz trafia do `skippedLines`. `dryRun: true` w `sandbox_exec` (jedna z akcji z `dryRun`) zwraca podgląd akcji, skrót parametrów i to, czy zgoda jest — nic nie wykonuje; podgląd też jest wpisem C1 (`kind: "irreversible_dry_run"`). Profile mają prawo `read`/`write`: `research` i `minimal` są `read` i nie mogą uruchomić akcji nieodwracalnej nawet ze zgodą, `ops`, `full`, `coding`, `orchestrator` i `gateway` są `write`; `AGENT_ENV_ACCESS=read` zwęża każdy profil, a `AGENT_ENV_IRREVERSIBLE_GUARD=0` wyłącza strażnika (domyślnie włączony). Operator daje i odbiera zgody przez CLI: `--consent list`, `--consent grant --action <id> [--ttl 30m] [--by <nazwa>] [--params <hash>]`, `--consent revoke --id <cns_...>`. **Akceptacja:** suita 71 (4 bloki): 71a rejestr i klasyfikacja 23 wywołań, 71b czas życia, odwołanie, inna akcja, inne parametry, cztery oczy, restart i ucięty wiersz, 71c profil `read` i nowy wiersz rejestru, który sam zaczyna chronić, 71d żywa instancja: odmowa bez zgody i brak gałęzi na zdalnym repo, podgląd `dryRun`, zgoda na inną akcję bez skutku, zgoda i realne `git push`, restart z zachowaną zgodą, odwołanie i odmowa, wpisy C1 z `workPerformed: false`. **Otwarte:** zgody wydaje się tylko z CLI na tym samym `AGENT_ENV_HOME` (brak przycisku w konsoli), brak wygaszania zgodny z kalendarzem pracy zmianowej, `dryRun` obsługują dziś tylko akcje, których narzędzie ma pole `dryRun` (`sandbox_exec`), a nie każda akcja; zliczanie czterech oczu patrzy na `--by`, więc dwie zgody tej samej osoby pod dwiema nazwami przejdą.

#### D4. Twardszy sandbox ✅ (0.1.15, 2026-12-12)

- **Co budujemy.** Opcjonalny backend kontenerowy (Docker/Podman) dla `sandbox_exec`, allowlista egressu sieciowego, limity CPU/RAM/czasu, sekrety wstrzykiwane per zadanie, nie globalnie; `sandbox_policy` w konsoli.
- **Problem.** „Sandbox jest katalogiem, nie kontenerem" — to uczciwe, ale nie wystarcza, gdy agent ma dostęp do sekretów.
- **Akceptacja.** W trybie `container` próba odczytu `$HOME` poza wolumenem zawodzi; brak sieci blokuje `curl` poza allowlistą; sekret zadania A nie jest widoczny w zadaniu B (test).
- **Rozmiar.** L. **Zależności.** A10.
- **Stan (0.1.14).** Zrobione: `sandbox_exec` ma dwa backendy (`agent-env-mcp-server/src/sandbox/runner.ts`): `directory` (domyślny, proces potomny z oczyszczonym env i `ulimit`) i `container` (`docker run --rm` z `--network none` przy zamkniętym egressie, `--memory`, `--memory-swap`, `--cpus 1`, `--pids-limit 256`, `--cap-drop ALL`, `--security-opt no-new-privileges`, `--read-only`, `--tmpfs /tmp`, użytkownik nie-root (tożsamość wywołującego, a serwer działający jako root zrzeka się do `65534:65534`) i **jednym** montażem: katalog sandboxa na `/work`; `HOME=/work`, więc `$HOME` poza wolumenem nie istnieje). Wybór backendu to `AGENT_ENV_SANDBOX_BACKEND` (`directory`/`container`), obraz `AGENT_ENV_SANDBOX_IMAGE` (domyślnie `node:22-alpine`). Brak demona Docker albo obrazu to odmowa `SANDBOX_BACKEND_UNAVAILABLE` z `isError: true` i wpisem `sandbox_refused` — nic nie udaje sukcesu. Egress (`agent-env-mcp-server/src/sandbox/egress.ts`) jest domyślnie zamknięty (`AGENT_ENV_SANDBOX_EGRESS` puste); jawne wpisy (`host`, `*.domena`) włączają tryb `allowlist` z proxy HTTP/HTTPS, które przepuszcza tylko te hosty, resztę odrzuca z 403 i zapisuje w `deniedHosts`, a bieg z odmową kończy się `SANDBOX_EGRESS_DENIED`. Limity są egzekwowane, nie deklarowane: czas (`setTimeout` + zabicie całej grupy procesów), pamięć (`ulimit -v` w katalogu, `--memory` w kontenerze), CPU (`ulimit -t`, heurystyka po czasie, bo powłoka raportuje limit CPU jako `Killed`), wyjście (przekroczenie bajtów zabija proces i daje `SANDBOX_OUTPUT_LIMIT`). Każdy limit ma kod, `limitHit` i wpis C1 `sandbox_run` z `outcome: "failed"`. Sekrety: `secrets: ["NAZWA"]` czyta `SecretStore` na czas jednego biegu i wstrzykuje je tylko do env tego biegu (kontener: plik env 0600 w katalogu tymczasowym usuwany po biegu, nie argv); odpowiedź pokazuje tylko nazwy i liczbę, a wartości są redagowane w stdout/stderr i nie trafiają do ledgera. Brak nazwy to odmowa `SANDBOX_SECRET_MISSING` przed uruchomieniem. `sandbox_policy` pokazuje backend, obraz, dostępność Dockera, egress i limity. `sandbox_exec` zostaje akcją D3: bez zgody strażnik odmawia (test 72f), a `git push` w sandboxie to nadal `git_push`. **Akceptacja:** suita 72 (6 bloków): 72a polityka, 72b każdy limit (czas, wyjście, CPU, pamięć) zatrzymuje zadanie z kodem i wpisem C1, 72c sekret tylko w jednym biegu, brak sekretu to odmowa bez uruchomienia, 72d egress dozwolony, poza allowlistą odrzucony, zamknięty blokuje, 72e kontener: jeden montaż, `--network none`, limity, sekret w env-file i zredagowany w odpowiedzi, brak demona = `SANDBOX_BACKEND_UNAVAILABLE`, 72f strażnik D3 przed sandboxem. **Dowód na prawdziwym silniku (0.1.15).** `console/scripts/verify-sandbox-container.ts` (`npm run verify:sandbox-container`) idzie przez produkt (serwer MCP + `sandbox_exec`) i sprawdza na prawdziwym demonie: `HOME=/work`, użytkownik nie-root z zapisywalnym montażem, hostname kontenera inny niż hosta, brak katalogów hosta, `/root` nieczytelny, plik znacznikowy hosta niewidoczny, system plików tylko do czytania, `CapEff` 0 i `NoNewPrivs` 1, limity pamięci i PID widoczne w cgroupach i zatrzymujące zadanie, sekret w jednym biegu bez wycieku do odpowiedzi, ledgera i plików tymczasowych, sieć zamknięta bez połączenia oraz allowlista przepuszczająca nazwany host i odmawiająca innym. W CI to krok joba **Real Docker**, a wynik 2 (brak demona/obrazu) jest tam błędem, więc pominięcie nie przejdzie. Wynik na HEAD `6cf31a8`: `engine - docker 29.4.2`, `24/24 container checks passed against a real engine`, job zielony. Ten przebieg znalazł trzy błędy, których stub nie widział: katalog roboczy kontenera był ścieżką hosta doklejoną do `/work` (zapis lądował w katalogu utworzonym przez demona jako root i plik był pusty), montaż nie był zapisywalny dla `nobody`, a `ulimit -v` blokował start Node przy 512 MB cgroup. Wszystkie trzy są naprawione. Na tej maszynie prawdziwy runtime jest nieosiągalny: brak demona, brak `subuid`, cgroup v1 bez delegacji — próba rootless `dockerd` kończy się na `failed to Lchown "/etc/shadow" for UID 0, GID 42 (try increasing the number of subordinate IDs…)`, a `sandbox_exec` zwraca `SANDBOX_BACKEND_UNAVAILABLE`. **Otwarte:** allowlista egressu w trybie `container` działa przez proxy na bramie Dockera, więc proces w kontenerze może teoretycznie połączyć się bez proxy (w trybie `directory` to samo dotyczy klientów ignorujących `HTTP_PROXY`) — pełna filtracja wymaga proxy przed siecią, nie w nim; brak panelu `sandbox_policy` w UI (jest narzędzie); obrazy nie są pobierane ani weryfikowane przez digest; `--memory` liczy całą grupę kontenera, więc limit 64 MB bywa za mały dla Node i objawia się jako `SANDBOX_MEMORY_LIMIT`, nie jako błąd obrazu; lokalny VM nie udźwignie obrazu (brak `subuid`), więc izolację potwierdza krok CI na prawdziwym demonie, a stub w testach pilnuje kontraktu argumentów i env-file.

#### D5. Podpisany pakiet audytu ✅ (0.1.16, 2026-12-12)

- **Co budujemy.** `audit_bundle` (ślad + zgody + wyniki + koszty + hash plików, podpisane Ed25519 — snapshoty już są), `audit_verify` (weryfikacja offline), eksport do jednego pliku.
- **Problem.** Audyt jest w UI, ale nie da się go wynieść i pokazać komuś, kto nie ma dostępu.
- **Akceptacja.** Bundle z 100 zdarzeń weryfikuje się offline; zmiana jednego bajtu psuje weryfikację z podaniem zdarzenia; rozmiar < 5 MB na 1 000 zdarzeń.
- **Rozmiar.** M. **Zależności.** C1, D1.
- **Stan (0.1.16).** Zrobione: `agent-env-mcp-server/src/tools/audit.ts` rejestruje `audit_bundle` i `audit_verify` (grupa `audit`, w profilu `ops` i w `full` — 337 narzędzi w 44 grupach), a budowę i weryfikację trzyma `src/store/audit-bundle.ts` z kanonicznym JSON-em w `src/lib/canonical.ts`. `audit_bundle` bierze ślad (`trace_*`, C1), ledger wyników C1, zgody D3 (`consents.list({includeInactive:true})`), paragony kosztów C6 przez istniejący `ReceiptStore` — żadnego nowego mechanizmu kosztu obok C6/C7/C8 — oraz SHA-256 i rozmiar plików stanu (ślady, ledger, zgody, paragony, budżety, polityki, graf, `.schema.json`). Zakres wybiera `since`/`until`/`limit` (maks. 5000 na sekcję; ledger wyników czyta się porcjami po 500, a odpowiedź podaje tę granicę w `caps`). Podpis to ten sam klucz Ed25519 co snapshoty (`SnapshotStore.signCanonicalPayload`, nowa metoda publiczna nad istniejącym `ensureSigningKeyPair`), więc nie ma drugiego systemu kluczy; eksport to jeden plik `$AGENT_ENV_HOME/audit/bundles/<id>.json` zapisany jako kanoniczny JSON, ze ścieżkami względnymi wobec home. Integralność: SHA-256 każdego rekordu (`eventDigests`), `eventRoot` z tych skrótów, `contentDigest` z treści, podpis nad domeną `mcp-aio.audit-bundle.v1`, metadanymi, oboma skrótami i `counts`; `audit_verify` nie dotyka żadnego store'u i porównuje jeszcze bajty pliku z formą kanoniczną. Kody: `AUDIT_CONTENT_CHANGED` (z sekcją, indeksem i id zmienionego rekordu), `AUDIT_SIGNATURE_INVALID`, `AUDIT_BYTES_CHANGED`, `AUDIT_BUNDLE_UNREADABLE`, `AUDIT_BUNDLE_FORMAT_UNSUPPORTED` (nowsza wersja formatu odrzucona, jak w D2), `AUDIT_BUNDLE_NOT_FOUND`, `AUDIT_BUNDLE_TOO_LARGE` (pakiet ponad 5 MB odrzucony, nie obcięty). Ledger C1: `source: "audit"`, `kind: "audit_bundle"` z `workPerformed: true`, `kind: "audit_verify"` z `workPerformed: false` i `kind: "audit_refused"` z kodem — odmowa nie wygląda jak nieudana weryfikacja. Testy: suita 73 (5 bloków: 73a pakiet ze 107 zdarzeniami weryfikuje się offline i nie zawiera ścieżki hosta, 73b zmiana bajtu wskazuje `trace[0]`, zmiana podpisu daje `AUDIT_SIGNATURE_INVALID`, dodana spacja `AUDIT_BYTES_CHANGED`, wersja 2 `AUDIT_BUNDLE_FORMAT_UNSUPPORTED`, tekst nie-JSON `AUDIT_BUNDLE_UNREADABLE`, 73c ledger rozdziela odmowę od nieudanej weryfikacji, 73d 1 000 zdarzeń mieści się pod 2 MB (suita mierzy rozmiar pliku) i przechodzi weryfikację, 73e żywa konsola na własnym porcie i home po restarcie weryfikuje pakiet sprzed restartu i liczy ucięte wiersze dzienników). Runbook, sekcja 18. **Otwarte:** `audit_verify` nie sprawdza, czy klucz publiczny z pakietu należy do znanego keyId (nie ma osobnego rejestru zaufanych kluczy — podpis dowodzi integralności, nie tożsamości podpisującego); pakiet nie zawiera snapshotów ani plików binarnych, tylko tekstowe pliki stanu; ledger wyników jest brany porcją 500 najnowszych rekordów; brak widoku w konsoli i brak weryfikacji pakietu w CI (suita 73 jest w `npm test`), więc plik trzeba wskazać ręcznie.

#### D6. Metryki produktu z jednym źródłem ✅ (0.1.17–0.1.20, 2026-12-12)

- **Co budujemy.** Pięć metryk (3.8) liczonych z trace'ów i outcome ledger, widok „Produkt" w konsoli, SLO i alert przy przekroczeniu; żadna liczba nie jest wpisana ręcznie.
- **Akceptacja.** Widok pokazuje wartości z ostatnich 7/30 dni; po wstawieniu sztucznych danych metryki się zmieniają; `docs_check` pilnuje, żeby liczby w dokumentacji pochodziły z tego samego źródła.
- **Rozmiar.** M. **Zależności.** C1, A7.
- **Stan (0.1.17).** Zrobione: jeden moduł `console/agent-env-mcp-server/src/product/metrics.ts` liczy pięć metryk z istniejących plików — śladu, ledgera C1, paragonów C6 (`ReceiptStore`), Bramki Zgód (`PolicyStore.listApprovals`) i store'ów uczenia (refleksje C2, promocje C3) — bez nowego licznika i bez nowego pliku stanu, więc nie ma czego migrować w D2. Pięć metryk, których źródłem jest ślad i ledger: `ttfs` (minuty od pierwszego zapisu w home do pierwszego `outcome: success`), `autonomy` (odsetek sukcesów, których sesja nie ma żądania zgody; sukcesy bez `sessionId` są liczone osobno jako `unlinked`), `costPerTask` (mediana sumy kosztów zadania z sukcesem, z oszczędnością wobec ceny bazowej paragonu), `approvalTime` (mediana od żądania zgody do decyzji) i `learningQuality` (odsetek przyjętych promocji z dowodem; odsetek odrzuconych refleksji jest w `sources.rejectedShare` bez progu). Trzy metryki z tabeli 3.8, których to środowisko nie ma, są wymienione w `deferred` zamiast zastępowane liczbą: `escapeRate` (benchmark 3.9), `retention` (`home_id` w śladach), `rollbackRate` (A6). Jedno wywołanie liczy oba okna (7 i 30 dni); `ttfs` jest niezależny od okna i odpowiedź mówi to w `windowIndependent`. Progi (`PRODUCT_SLO`) są w kodzie i tylko tam: `ttfs` 15/5, `autonomy` 0,5/0,8, `approvalTime` 5/5, `learningQuality` 1/1, `costPerTask` bez progu (plan podaje −20% vs 0.6, a to wymaga linii bazowej benchmarku). Alert to `warning` przy przekroczeniu celu i `critical` przy przekroczeniu o połowę odległości (1,5× celu dla `lower_is_better`, 0,5× dla `higher_is_better`), z kodem `SLO_<METRYKA>_<WARNING|CRITICAL>`. `product_metrics` (grupa `product`, w `ops` i `full` — 338 narzędzi w 45 grupach) i `GET /api/product/metrics` wołają ten sam moduł; widok `ProductMetricsView` (konsola, motyw fosforowy, przełącznik 7/30 dni, alerty, karty metryk i tabela źródeł) działa od jednej do trzech kolumn. Odczyt, który się nie udał, to odmowa `PRODUCT_METRICS_UNAVAILABLE` z `workPerformed: false` w ledgerze. `verify:docs` porównuje tabelę progów w runbooku (sekcja 19) z `PRODUCT_SLO`, więc próg nie może się rozjechać z dokumentem. Testy: suita 74 (5 bloków: 74a pusty home daje `no_data` i zero alertów, 74b prawdziwe rekordy zmieniają wszystkie metryki i podnoszą `SLO_TTFS_CRITICAL` i `SLO_AUTONOMY_CRITICAL`, 74c okno 7 vs 30 dni daje 0 vs 0,3333 autonomii i `SLO_AUTONOMY_WARNING` tylko w 30 dniach, 74d żywa konsola: trasa REST i narzędzie zwracają te same liczby, a restart z uciętymi wierszami nie rusza wartości i liczy `skippedLines`). Runbook, sekcja 19. **Układ (0.1.18).** Widok sprawdzony w przeglądarce na żywej instancji ze świeżego klonu na 375, 768, 1440 i 2560 px w oknach 7 i 30 dni: `scrollWidth` równa się `clientWidth` (brak poziomego przewijania), pięć kart, dwa alerty, sześć tabel i przełącznik okna z `aria-pressed`, zero nachodzących kart. Jedna poprawka była potrzebna: skrót kontekstowy w nagłówku („AUDYT 10 FILARÓW EFEKTYWNOŚCI”, 262 px) nie zwijał się i przy 375 px rozpychał stronę o 24 px, a przy 768 px ucinał tytuł sekcji — teraz pojawia się od progu `lg`. Suita 75 pilnuje trzech rzeczy, które to umożliwiają: skrót ukryty poniżej `lg` (i nie na `sm`), karty w krokach jedna–dwie–trzy kolumny bez stałej szerokości, każda tabela w `overflow-x-auto`; bez poprawki 75a pada. **Nakładanie (0.1.19).** Panel „Resource Notification Service” był `fixed` w prawym dolnym rogu i przy przewijaniu przykrywał kartę metryk (pierwszą na 375 px, trzecią na 1440 px); teraz stoi w układzie strony pod treścią. Sprawdzenie nie opiera się tylko na `scrollWidth` = `clientWidth`: dla każdej karty, tabeli i alertu `document.elementFromPoint` w 16 punktach wnętrza przy górze, środku i dole przewijania musi trafić w sam cel. Osiem kombinacji (375, 768, 1440, 2560 px × 7 i 30 dni) dało 13 celów × 3 pozycje × 16 punktów i zero trafień w inny element. Suita 75d pilnuje, żeby panel nie wrócił do `fixed`/`sticky`; bez poprawki pada. **Baner synchronizacji (0.1.20).** Toast „BroadcastChannel State Sync” z `AgentStateSyncBar` też był `fixed bottom-4 left-4`; teraz renderuje się przez portal do slotu pod nagłówkiem, który należy do `App`, więc przesuwa treść w dół. Sprawdzenie powtórzono z banerem faktycznie na ekranie (rozgłoszenie zmiany w panelu synchronizacji) na tych samych ośmiu kombinacjach: 13 celów × 3 pozycje × 16 punktów, zero trafień w inny element. Suita 75e pilnuje braku elementu `fixed`/`sticky` z przesunięciem narożnym w tym pliku i obecności slotu; bez poprawki pada. **Otwarte:** widok pokazuje tylko 7 i 30 dni (nie ma dowolnego zakresu); `ttfs` liczy „instalację” jako pierwszy zapis w home, bo nie ma osobnego znacznika instalacji; `costPerTask` nie ma progu bez benchmarku 0.6; `escapeRate`, `retention` i `rollbackRate` czekają na benchmark 3.9, `home_id` i A6; alerty są liczone przy odczycie i nie mają historii ani potwierdzania.

#### D7. Kontrakt dokumentacji ✅ (0.1.28)

- **Co budujemy.** `docs_check` obejmuje całe repo (konsola, pakiet, strona, ten katalog `docs/`); każda liczba w Markdownie, która ma odpowiednik w kodzie, jest generowana albo oznaczona jako „opisowa".
- **Akceptacja.** Zmiana liczby narzędzi bez aktualizacji dokumentów failuje CI; zero ręcznych liczb w sekcjach „stan".
- **Stan (0.1.28).** `verify:docs` reads every tracked `.md` file. It fails on a
  cited file that does not exist (file, line and path in the message), a dead
  link or anchor, a tool, group, suite, profile or current-version number that
  disagrees with the registries and `console/package.json`, a changelog that is
  not descending, duplicated or undated from 0.1.0 up, a suite from 60 up with
  no row in `console/docs/suite-catalog.md`, and a registered tool group with no
  row in the console catalogue. Five deliberate exceptions carry a written
  reason in the script: two Wrangler sources, one AI SDK path, one example output
  path, and the two changelog files. Suite 76c fails one check per case on a
  temporary file, and a healthy fixture passes.
- **Rozmiar.** S. **Zależności.** A7.

#### D8. Zamrożone API i deprecjacja

- **Co budujemy.** `--print-schema` (JSON Schema narzędzi i store'ów), polityka: narzędzie `deprecated` działa jedną wersję minor, ostrzega w każdym wyniku i jest w `CHANGELOG.md`; semver dla schematów.
- **Akceptacja.** Wydrukowany dokument waliduje się jako JSON Schema 2020-12 i zgadza się z rejestrem (test); narzędzie usunięte bez deprecacji failuje CI.
- **Rozmiar.** M. **Zależności.** D2.

#### D9. Cztery blokery z oceny klienta MCP ✅ (0.1.21, 2026-12-12)

- **Co budujemy.** Naprawa tego, co prawdziwy klient MCP znalazł na commicie `8d28324`: pierwszy krok produktu (`memory_set`) nie działał bez zgody operatora, `agent_state_sync_status` pokazywał 44 wiersze `*_seed_*` jako historię, `route_receipt` nie znał modeli używanych dziś, a błędy miały trzy formaty.
- **Akceptacja.** Świeży home: `memory_set` → `memory_search` zwraca notatkę, a `secret_set`/`git_push` nadal są odmawiane; `_seed_` i `demo` nie wychodzą bez flagi; paragon dla `claude-sonnet-5-5` i `claude-haiku-5-5` liczy `costUsd`; odmowa, pusty stan i błąd walidacji mają jeden kształt. Każdy blok pada bez swojej poprawki.
- **Rozmiar.** M. **Zależności.** C1, C6, D2, D3.
- **Stan (0.1.21).** Zrobione: `memory_write` jest w rejestrze z `weight: low` i bez zgody (zapis notatki jest odwracalny przez `memory_delete`, które zgodę ma), a `hint` odmowy podaje **ścieżkę bezwzględną** do CLI bieżącego wariantu (`cliEntry()` z `import.meta.url`), więc komenda z konsoli nie wskazuje już pliku, którego tam nie ma. Seeding jest opt-in: nowy `src/lib/demo.ts` (`AGENT_ENV_DEMO`), `stripSeedEntries()` w `okJson()`, `demo: true` przy danych demo i `defaultState()`/`seedState()` w hubie — świeży home ma `stateSyncRevision: 0` i pustą listę zdarzeń, także na trasie `/api/state-sync/status`. Cennik domyślny zna `claude-sonnet-5-5`, `claude-haiku-5-5`, `claude-opus-5`, `gpt-5.2`, `gpt-5-mini`, `gemini-3-pro`, `gemini-3-flash`, `deepseek-v4`, `qwen3-max`, `llama-4-405b`, `mistral-large-3`; `unknown_model` niesie `hint` z `model_price_save`. Błędy: `fail()` zwraca `{ ok: false, code, message, hint }` (kod z prefiksu `CODE:`, inaczej `TOOL_ERROR`; istniejące kody bez zmian), walidacja schematu w `runtime.ts` daje `INVALID_ARGUMENTS` z nazwą pola zamiast `Input validation error: …` z SDK, a `goal_resume_brief`, `test_failures`, `trace_mine` i `orchestrator_claim_paths` na pustym home zwracają `ok: true`, pustą listę i `next`. Uzupełnienie 0.1.22: konsola czyta ten kontrakt (`src/lib/tool-result.ts`, karta błędu w `McpCatalogBridgeView`, pusty stan w `AgentStateSyncBar`), a trasy `/api/memory-fusion/graph`, `/api/inference/latency-monitor` i `/api/training/sessions` nie sieją już próbek bez `AGENT_ENV_DEMO=1` (suita 76e/76f, zrzuty 375–2560 px w `console/docs/proof-console/`). Uzupełnienie 0.1.23: bootstrap z `console/src/server/seed.ts` (skille, notatki, zadania, ślady, refleksja, eval, graf) też jest opt-in — `if (!demoMode()) return`, więc świeży `AGENT_ENV_HOME` ma zera w Overview i puste stany z krokiem dalej; wiersze demo mają `_seed_` w sesji i autorze, a `/api/overview` zwraca `demo: true` i ekran rysuje baner „Dane demo”. Suita 76g (czerwona bez poprawki), zrzuty 12–16. Uzupełnienie 0.1.24: katalog narzędzi i metryki po angielsku (69 opisów), wspólna warstwa tekstów w `agent-env-mcp-server/src/lib/messages.ts`, `test_rerun_failed` jako pusty stan, `NO_ACTIVE_PROJECT`/`PROJECT_NOT_FOUND` zamiast pustego id (publish_contract, handoff, autonomous_swarm), ograniczenia widoczne w schemacie i opisie pola dla wszystkich 338 narzędzi, `reflection_grounded_save` z jednym kształtem wyniku częściowego (`ok: true, accepted: false, stored: true, reasons`). Suita 76h, czerwona bez poprawki.

**Akceptacja wersji 1.0.** Przegląd bezpieczeństwa bez znalezisk bez statusu; migracja 0.8 → 1.0 przechodzi; wszystkie akcje nieodwracalne za bramką; pięć metryk z SLO; `--print-schema` stabilne.

---

### 3.7 1.1+ — dalej

| # | Co budujemy | Problem | Akceptacja | Rozmiar | Zależności |
| --- | --- | --- | --- | --- | --- |
| E1 | Flota: wiele maszyn z heartbeatem, podział pracy, work stealing | Jeden home to jedno środowisko; zespół ma kilka | 3 maszyny wykonują 10 zadań bez kolizji plików; awaria jednej nie zatrzymuje kolejki | L | A9, B6 |
| E2 | Rynek skilli i connectorów z podpisem i proweniencją | Import skilla to dziś akt zaufania | Instalacja odrzuca skill bez podpisu lub z niezgodnym hash; 10 skilli z rynku działa | M | C3, D5 |
| E3 | Pamięć zespołu z uprawnieniami i recenzją | Pamięć jest wspólna albo prywatna, bez pomiędzy | 3 role widzą różne zestawy notatek; zmiana notatki wymaga recenzji wg polityki | M | D2 |
| E4 | Opcjonalny relay dla zdalnego MCP bez VPN | Zdalny dostęp wymaga dziś tunelu | Relay wyłączony domyślnie; włączony wymaga OAuth i nie widzi sekretów | L | B1, D1 (decyzja właściciela: łamie „non-goal" braku usługi hostowanej) |
| E5 | Publiczny benchmark modeli na naszych zadaniach | Routing opiera się na naszych danych, ale nikt ich nie widzi | Ranking publikowany co miesiąc z metodą i kosztem; kod ewaluacji otwarty | M | C5, C6 |

---

### 3.8 Metryki produktu

Wszystkie liczone z `outcome` (C1) i śladów; żadna nie jest wpisana ręcznie (D6). „Escape" to zdarzenie, w którym użytkownik wykonał krok poza MCP — wykrywane w benchmarku przez obserwację, nie przez telemetrię użytkownika.

| Metryka | Definicja | Cel 0.7 | Cel 1.0 | Skąd |
| --- | --- | --- | --- | --- |
| **TTFS** (czas do pierwszego sukcesu) | Od instalacji do pierwszego zadania z `outcome: success` | ≤ 15 min | ≤ 5 min | znaczniki w śladach + kreator konfiguracji |
| **Autonomy rate** | Odsetek zadań z `success` bez zgody człowieka w środku | ≥ 50% | ≥ 80% | `outcome` + `approvals` |
| **Escape rate** | Odsetek zadań, w których trzeba było wyjść z MCP | ≤ 10% | ≤ 3% | benchmark 3.9 |
| **Koszt na zadanie** | Mediana kosztu zadania z `success` | −20% vs 0.6 | −40% vs 0.6 | `cost_attribution_*` |
| **Retencja** | Aktywne home, które w tygodniu 4 wykonały ≥ 1 zadanie | pomiar | ≥ 40% | ślady z `home_id` |
| **Jakość uczenia** | Odsetek refleksji odrzuconych przez `reflection_verify` (ma być wysoki) i promocji z dowodem (100%) | — | 100% promocji z dowodem | C2, C3 |
| **Czas zatwierdzenia** | Mediana od żądania zgody do decyzji | pomiar | ≤ 5 min | `approvals` |
| **Rollback rate** | Odsetek deployów wycofanych automatycznie | pomiar | ≤ 10% | A6 |

Uwaga o koszcie: „−20%" to cel względem zmierzonej linii bazowej z 0.6 na **tym samym** benchmarku. Bez linii bazowej liczba jest reklamą, nie pomiarem.

### 3.9 Benchmark 30 zadań

Stały zestaw, wersjonowany w repo, bez którego nie da się zmierzyć escape rate:

| Klasa | Liczba | Przykład | Dowód sukcesu |
| --- | --- | --- | --- |
| Naprawa błędu | 8 | test czerwony → zielony | `test_run` 0 porażek |
| Funkcja | 6 | nowy endpoint + test | test + build |
| Refaktor | 4 | zmiana nazwy w 20 plikach | build + testy |
| Dokumentacja | 3 | README zgodne z kodem | `docs_check` |
| Deploy | 3 | wdrożenie i health | `deploy_verify` 200 |
| Integracja | 3 | issue → PR | `pr_status` + link |
| Badanie | 3 | odpowiedź z 3 źródłami | cytowania + zapis w pamięci |

Każde zadanie ma: punkt startowy (commit), komendę sprawdzającą, limit kosztu i listę kroków, które wymagają wyjścia z MCP (to jest licznik escape).

### 3.10 Kolejność i uzasadnienie

1. **0.7 przed 0.8.** Nie można ogłosić „all in one", dopóki agent nie umie **skończyć** zadania. Mostki bez domkniętej pętli zwiększają liczbę miejsc, w których użytkownik wychodzi — czyli pogarszają główną metrykę.
2. **Testy przed PR-ami i deployem.** Bez `test_run` nie ma dowodu, a bez dowodu PR i deploy są teatrem (A5 i A6 zależą od A1).
3. **Patch przed refaktorem na skalę.** `fs_edit` jest przyczyną połowicznych zmian; A2 jest tani i odblokowuje A3.
4. **Connector przed synchronizacją.** B2 nie ma sensu bez B1; każdy connector to M, więc B1 można wydawać po jednym.
5. **Uczenie po pętli.** C1 potrzebuje `outcome`, a `outcome` potrzebuje A1 i A6. Uczenie na „braku błędu" nauczyłoby produkt złych nawyków.
6. **Koszt po jakości.** C6 routing bez C5 (pomiar jakości) to optymalizacja w ciemno. Najpierw wiemy, co jest sukcesem, potem tniemy koszt.
7. **Zaufanie na końcu.** Przegląd bezpieczeństwa ruchomej powierzchni daje znaleziska nieaktualne przed naprawą (to samo uzasadnienie jest w roadmapie pakietu). 1.0 zamyka kontrakt, gdy kształt jest stabilny.
8. **Dystrybucja w 0.8, nie później.** Bez instalacji w 10 minut reszta planu nie ma odbiorców. To jedyny punkt, który świadomie wyprzedza uczenie.

Zależności w skrócie:

```
A1 ── A5 ── B1 ── B2, B3, B4, B8
A1 ── A6 ── C1 ── C2, C3 ── C4, C5 ── C6 ── C7, C8
A2, A3 ── (nic nie blokują)
A4 ── D3;  A6 ── D3
A11 ── B5 ── E1
A7 ── D6, D7
```

### 3.11 Decyzje, które trzeba podjąć w środku (i reguła)

**Kiedy integracja w środku, a kiedy przez mostek.**

| Sytuacja | Decyzja | Dlaczego |
| --- | --- | --- |
| Narzędzie ma publiczne API i stabilny MCP (GitHub, Linear, Notion, Slack) | **Mostek / connector**, nie reimplementacja | Właściciel utrzymuje API; my nie chcemy ścigać zmian |
| Narzędzie jest częścią pętli weryfikacji (testy, deploy, diff, a11y) | **W środku, natywnie** | Musi być w śladzie, mieć dowód i podlegać polityce |
| Sekret nigdy nie może wyjść (baza, płatności) | **W środku**, z read-only na poziomie roli | Mostek oznacza, że dane idą do obcej usługi |
| Wysoka częstotliwość, niski koszt, brak API (np. parsowanie logów) | **W środku** | Narzut mostka > wartość |
| Wszystko inne | **Connector za zgodą**, z budżetem i allowlistą | Domyślnie ostrożnie, rozszerzamy po pomiarze |

**Reguła pamięci (żeby nie halucynować).** Wniosek bez `trace_id` jest hipotezą. Hipoteza nie może promować skilla ani zmieniać routingu. Promocja wymaga ewaluacji i próby (C3). To jedyna obrona przed „produkt uczy się fikcji".

**Reguła kosztu.** Optymalizacja wchodzi tylko wtedy, gdy narzut < 3% i pomiar na ≥ 20 zadaniach pokazuje oszczędność bez spadku sukcesu. Inaczej ją wyłączamy (C8).

### 3.12 Ryzyka

| Ryzyko | Skutek | Mitygacja |
| --- | --- | --- |
| 298 narzędzi w kontekście zabija tanie modele | wysoki koszt, gorsze wybory | profile + `gateway` (3 narzędzia, −98% schematu) + `tool_search`; mierzyć w C6 |
| Mostki wprowadzają wyciek danych | utrata zaufania | B6: allowlista pól, budżet, circuit breaker; D1: threat model |
| Uczenie na złych danych | produkt „doskonali" złe nawyki | C2, C3: dowód + statystyka |
| Rozjazd dokumentacji | użytkownik traci zaufanie | A7, D7: liczby generowane |
| Zbyt duży zakres 0.7 | nic nie wychodzi | A1, A2, A6 to minimum; reszta może się przesunąć |
| Sandbox słabszy niż u konkurencji | odmowa w audycie | D4: backend kontenerowy, jawnie opisany |

### 3.13 Czego nie robimy

- Nie budujemy własnej chmury sandboxów. Podłączamy backend (E2B/Daytona/Modal) tylko jako opcję, jeśli użytkownik jej chce.
- Nie piszemy własnych klientów GitHub/Linear/Notion/Slack. Adapter nad istniejącym API lub MCP.
- Nie wprowadzamy bazy danych zamiast plików. Pliki zostają czytelne i diffowalne.
- Nie uruchamiamy kodu pluginów w procesie serwera.
- Nie publikujemy telemetrii użytkownika. Metryki (3.8) liczą się lokalnie; escape rate mierzymy na benchmarku, nie na cudzej pracy.

### 3.14 Szacunek pracy

| Wersja | Punkty | Rozmiary | Dni (bez review) |
| --- | --- | --- | --- |
| 0.7 | A1–A11 | 1×S, 8×M, 1×L, 1×L | ~55 |
| 0.8 | B1–B8 | 1×S, 3×M, 3×L, 1×XL (6×M) | ~60 |
| 0.9 | C1–C8 | 5×M, 3×L | ~45 |
| 1.0 | D1–D9 | 2×S, 5×M, 2×L | ~45 |
| 1.1+ | E1–E5 | 3×M, 2×L | ~40 |

Razem około **240 dni inżyniera** do 1.0. Przy jednej osobie to 12 miesięcy; przy dwóch — 6. To jest liczba uczciwa, nie obietnica.

---

### 3.9 P2 — Store resilience to a broken record (0.1.27)

**What we build.** Every store that reads one file per record keeps a list of
unreadable records (invalid JSON, schema mismatch, unsupported record version).
The first read moves such a file to `<home>/.quarantine/<store>/` with a
timestamped name and frees the original path, so the next write cannot overwrite
data. `memory_list`, `memory_search` and `env_overview` return
`corrupt: { count, keys, firstSeenAt, quarantineDir, recover, byStore }`, and a
`memory_get` of a moved key names the quarantine folder. One startup read of
every per-record store writes a single log line with the count, the keys and the
folder.

**Problem.** A memory file cut in half made the server start without a word:
`memory_list` returned 19 notes instead of 20, the bad file stayed on disk, and
the agent could not tell that the twentieth record exists and is unreadable.

**Scope.** Memory notes, handovers, workspace snapshots, the artifact index and
the outcome ledger. A healthy record keeps its format; a legacy handover with
only an id and a title still reads. A home from a newer release is still refused
by the schema check, not quarantined.

**Acceptance.** Three notes, one cut in half, restart: `memory_list` returns
`count: 2` and `corrupt.count: 1` with the key, the file lies in quarantine,
the next `memory_set` works, and a healthy home reports `corrupt.count: 0`.
Suite 76b holds these checks and covers a broken handover and a broken outcome
line. `npm test`, `npm run lint`, `npm run build` and `verify:docs` are green.

**Size.** S–M. **Dependencies.** none.

## 4. Czego potrzebuję od właściciela

| # | Decyzja / rzecz | Blokuje | Domyślne, jeśli brak decyzji |
| --- | --- | --- | --- |
| 1 | `NPM_TOKEN` jako sekret projektu | B5, publikację 0.2.0 | pakiet zostaje niepublikowany |
| 2 | Logowanie GitHub do oficjalnego MCP Registry i dowód namespace `io.github.LukaszZAtos` | B5 | brak wpisu w rejestrze |
| 3 | Zgoda na connector write (Slack, Linear, GitHub, mail) — czy domyślnie „wymagaj zgody" | B1, B3, D3 | domyślnie zgoda wymagana |
| 4 | Czy „all in one" ma obejmować opcjonalny relay hostowany (łamie obecny non-goal) | E4 | nie budujemy |
| 5 | Który dostawca modeli jest referencyjny dla pomiaru kosztu (linia bazowa) | C6 | Gemini + OpenRouter, bo już skonfigurowane |
| 6 | Czy benchmark 30 zadań ma być publiczny | C5, E5 | wewnętrzny do 1.0 |
| 7 | Priorytet: 0.7 (pętla) czy 0.8 (instalacja) pierwszy, jeśli czasu wystarczy na jedną | cały plan | 0.7 |

Bez punktów 1 i 2 produkt działa, ale nie jest instalowalny dla kogoś spoza repozytorium — a to jest warunek „gotowy do użycia".
