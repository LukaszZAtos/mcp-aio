# MCP-AIO — All-in-One Workspace, Tooling & Agent Evolution Platform

**MCP-AIO** to zunifikowane środowisko wykonawcze, serwer **Model Context Protocol (MCP)** oraz konsola operacyjna do uruchamiania, profilowania, debugowania, orkiestracji i samodoskonalenia agentów AI.

Platforma łączy trzy ścieżki dostępu na jednym wspólnym, atomowym magazynie dyskowym (`.agent-env`):
1. **Lokalny transport `stdio` MCP** — dla klientów CLI i IDE (Claude Code, Cursor, Windsurf, Cline, Zed).
2. **Zdalny transport `Streamable HTTP /mcp`** — dla zewnętrznych orkiestratorów i mostków MCP uwierzytelnianych tokenami z zakresami uprawnień (`scopes`).
3. **Wbudowany silnik wieloagentowy i Konsola Operatora (Web UI + SSE)** — Poligon AI (Dojo), Współpraca Agentów na Żywo, Batch Runner DAG, Timeline Debugger, Mapa Ciepła Wydajności (D3.js), kryptograficzne Auto-Snapshoty Ed25519, Agent Profiler z Estymatorem Kosztów oraz Bramka Zgód z Symulatorem Reguł What-If.

---

## Spis treści

1. [Architektura systemu](#1-architektura-systemu)
2. [Kluczowe moduły platformy (25 sekcji operacyjnych)](#2-kluczowe-moduły-platformy-25-sekcji-operacyjnych)
3. [Katalog narzędzi MCP (ponad 135 narzędzi w 29 grupach)](#3-katalog-narzędzi-mcp-ponad-135-narzędzi-w-29-grupach)
4. [Wielodostawcowy Router AI (Multi-Provider Inference)](#4-wielodostawcowy-router-ai-multi-provider-inference)
5. [Model bezpieczeństwa i separacja decyzji AI od wykonania](#5-model-bezpieczeństwa-i-separacja-decyzji-ai-od-wykonania)
6. [Szybki start i instalacja](#6-szybki-start-i-instalacja)
7. [Konfiguracja klientów MCP (`stdio` oraz `Streamable HTTP`)](#7-konfiguracja-klientów-mcp-stdio-oraz-streamable-http)
8. [Zmienne środowiskowe](#8-zmienne-środowiskowe)
9. [Przegląd REST API i strumieniowania SSE](#9-przegląd-rest-api-i-strumieniowania-sse)
10. [Struktura katalogów repozytorium](#10-struktura-katalogów-repozytorium)
11. [Testy automatyczne i weryfikacja](#11-testy-automatyczne-i-weryfikacja)

---

## 1. Architektura systemu

```text
┌──────────────────────────────────────────────────────────────────────────────┐
│                        Klienci i Operatorzy MCP-AIO                          │
│  ┌──────────────────────┐  ┌──────────────────────┐  ┌────────────────────┐  │
│  │ Konsola Web (React)  │  │ Zdalni klienci HTTP  │  │ Lokalni hostowie   │  │
│  │ REST /api/* + SSE    │  │ POST/GET /mcp        │  │ CLI stdio MCP      │  │
│  └──────────┬───────────┘  └──────────┬───────────┘  └─────────┬──────────┘  │
└─────────────┼─────────────────────────┼────────────────────────┼─────────────┘
              │                         │                        │
              ▼                         ▼                        ▼
┌──────────────────────────────────────────────────────────────────────────────┐
│                 Warstwa Serwerowa i Orkiestracja (Node.js / TS)              │
│  • Express API + Redaction Filter + Auth Scopes (admin / agent)              │
│  • AgentRunnerManager (Dojo) + BatchRunnerManager (fale równoległe DAG)      │
│  • CollaborationRunnerManager (współdzielona sesja Alpha + Beta)             │
│  • Agent Profiler, Cost Estimator, Timeline Debugger, Reflection Generator   │
│  • Niezależny Strażnik Polityk (allow / require_approval / deny + SHA-256)   │
└───────────────────────────────────────┬──────────────────────────────────────┘
                                        │
                                        ▼
┌──────────────────────────────────────────────────────────────────────────────┐
│               Wspólny Magazyn Dyskowy `.agent-env` (File Locks)              │
│  memory/ · skills/ (v1..vN) · traces/ (JSONL) · graph.json · embeddings.json │
│  policies.json · approvals.json · runs.json · batches.json · collaborations  │
│  secrets.json (AES-256-GCM) · tokens.json (SHA-256) · databases/*.sqlite     │
│  rag-index.json · workflows.json · prompts.json · automations.json           │
└──────────────────────────────────────────────────────────────────────────────┘
```

### Główne założenia architektoniczne
- **Jedno źródło prawdy na dysku** — zapis odbywa się przez atomowe operacje tymczasowego pliku i `rename` z blokadami plikowymi (`withLock`), dzięki czemu procesy `stdio` oraz serwer HTTP mogą bezpiecznie współdzielić katalog `.agent-env`.
- **Serwer jako autorytatywne źródło stanu** — długotrwałe operacje (uruchomienia Dojo, fale Batch Runnera, sesje Współpracy Agentów, procesy tła) mają jawne maszyny stanów (`queued`, `running`, `awaiting_approval`, `cancelling`, `succeeded`, `failed`, `cancelled`, `timed_out`) i strumieniują zdarzenia przez SSE (`/api/events`).
- ** Brak symulacji brakujących integracji** — integracje z silnikiem kontenerów Docker (`app_*`), przeglądarką Chromium CDP (`browser_*`) czy zewnętrznymi dostawcami AI raportują rzeczywisty stan środowiska i weryfikowalne błędy połączenia.

---

### 2. Kluczowe moduły platformy (25 sekcji operacyjnych)

1. **Przegląd (`OverviewView`)** — metryki środowiska w czasie rzeczywistym, aktywne procesy, oczekujące wnioski o zatwierdzenie, otwarte zadania i gotowe snippety podłączenia MCP.
2. **Poligon i Runner (`DojoRunsView`)** — uruchamianie jednoagentowych zadań z przypiętą wersją skilla (`v1`, `v2`…), wyborem grup narzędzi MCP, limitem kroków i budżetem tokenów, ochroną przed duplikatami (`idempotencyKey`), banerem automatycznych punktów kontrolnych Ed25519 oraz bezpośrednim Testerem Narzędzi MCP.
3. **Orkiestrator Projektów, Global Resource Governor & Graf Zależności (`ProjectOrchestratorView`)** — podział misji projektowej na równoległe workstreamy różnych agentów z wyłącznymi wzorcami ścieżek zapisu (`ownedPaths`) i czytelną izolacją (`readOnlyPaths`), automatycznym wykrywaniem i rozwiązywaniem kolizji ścieżek (`Auto-izoluj ścieżki`), egzekwowaniem blokad zapisu w runtime MCP (`COLLISION_PREVENTED`), modułem **Global Resource Governor** monitorującym zużycie pamięci MCP i tokenów per projekt (z przełącznikiem automatycznego obniżania priorytetu lub wstrzymywania mniej krytycznych zadań dla ochrony sesji kooperacyjnych), interaktywną wizualizacją **Agent Dependency Graph (D3.js)** wykrywającą cykle i wąskie gardła z jednokolikowym przerywaniem zakleszczeń, rejestrem wspólnych kontraktów zapisywanych w `MemoryStore`, magistralą handoffów oraz bezpośrednim uruchamianiem powiązanych sesji w Poligonie Dojo.
4. **Agent Profiler i Estymator Kosztów (`AgentProfiler`)**:
   - wykrywanie duplikatów wywołań z identycznymi argumentami, pętli błędów (`retry_loop`), wąskich gardeł latencji oraz powtarzalnych n-gramów wywołań narzędzi między sesjami;
   - jednoklikowe wydzielanie powtarzalnych sekwencji do nowego lub zrefaktoryzowanego pliku `SKILL.md` z automatycznym powiązaniem w Grafie Pamięci;
   - nakładka **Estymatora Kosztów Zadania** wyliczająca przed uruchomieniem zapotrzebowanie na tokeny i koszt USD w trzech wariantach (`Oczekiwany p50`, `Konserwatywny p90`, `Sufit maxSteps`) oraz porównująca stawki 6 modeli AI.
5. **Współpraca Agentów na Żywo (`AgentCollaborationView`)** — współdzielona sesja serwerowa dwóch wyspecjalizowanych agentów (**Agent Alpha** i **Agent Beta**), wymieniających rozumowanie, wywołania narzędzi MCP oraz wpisy w pamięci roboczej, z obsługą Bramki Zgód i wskazówkami operatora wstrzykiwanymi w trakcie trwania sesji.
6. **Agent Timeline Debugger & Dojo Replay (`AgentTimelineDebuggerView`)** — poklatkowy debugger osi czasu dowolnej sesji lub uruchomienia; pozwala przewijać klatki wykonania (`<input type="range">` oraz auto-odtwarzanie), rekonstruując dokładny stan pamięci roboczej (`memorySnapshot` z oznaczeniem kluczy dodanych/usuniętych w danym kroku), historię wyjść narzędzi oraz powiązane raporty refleksji. Wbudowany tryb **Dojo Replay** umożliwia rozwidlenie (`fork`) historycznej gałęzi w dowolnym kroku, modyfikację promptu, kontekstu, przypiętego skilla, grup narzędzi i limitów (`maxSteps`, `maxTokenBudget`), uruchomienie nowej symulacji z weryfikacją w `sandbox_vm_eval` oraz porównanie wyniku przed i po rozwidleniu.
7. **Memory Fusion D3.js (`MemoryFusionView`)** — interaktywna wizualizacja **D3.js** współdzielonych grafów wiedzy pomiędzy wyspecjalizowanymi przestrzeniami pamięci agentów (`architect/*`, `security-auditor/*`, `dojo-runner/*`, `mcp-dogfood/*`, `shared-core/*`), obsługująca przeciąganie i upuszczanie węzłów między strefami (`cross-pollination`), tryby fuzji (`clone_and_link`, `synthesize_rule`, `move`), automatyczną fuzję do `shared-core` oraz pełny dziennik audytowy zapylania wiedzy.
8. **Mapa Ciepła Wydajności D3.js (`PerformanceHeatmapView`)** — macierzowa wizualizacja **D3.js** (`scaleBand`, `scaleLinear`, ciągłe interpolatory barw) agregująca latencje (`avg`, `p50`, `p95`, `max`), wskaźniki błędów oraz złożony **Indeks Hotspotu** w przekroju skilli agentowych i 5 etapów przepływu logiki (`Orientacja`, `Pamięć i Graf`, `Eksploracja I/O`, `Wykonanie i Mutacje`, `Nadzór i Ewolucja`) lub konkretnych narzędzi MCP, z bocznym inspektorem dowodowym śladów.
9. **Batch Runner (`BatchRunnerView`)** — kolejkowanie wielu zadań agentowych powiązanych acyklicznym grafem zależności (DAG), walidacja cykli (algorytm Kahna), równoległe wykonywanie fal (`waves`) z kontrolą współbieżności oraz przekazywanie wyników zadań nadrzędnych przez szablony `{{task.<key>.output}}`.
10. **Bramka Zgód i Symulator Reguł What-If (`ApprovalsPoliciesView`)**:
    - kolejka wniosków o jednorazowe zatwierdzenie operacji wysokiego ryzyka z weryfikacją kryptograficzną parametrów;
    - **Symulator Reguł (What-If)** pozwalający testować hipotetyczne zmiany reguł (`allow`, `require_approval`, `deny`) na scenariuszach testowych oraz przeprowadzać backtest na historycznych śladach MCP bez modyfikowania aktywnej polityki produkcyjnej, z opcją wdrożenia przetestowanego draftu jednym kliknięciem.
11. **Bezpieczne Sandboxy Wykonawcze (`SecureSandboxesView`)** — izolowane klatki wykonawcze (`strict` / `standard`, polityka sieciowa `isolated` / `loopback-only`) z separacją programu od tablicy argumentów (`shell: false`), bezstanowym silnikiem JavaScript **V8 `node:vm` Zero-I/O**, automatycznym czyszczeniem sekretów ze zmiennych środowiskowych (`scrubHostEnv`), inspektorem plików kwarantanny ze skrótami SHA-256 oraz pełnym rejestrem audytowym wykonań.
12. **Skille i Ewaluacje + Wyszukiwanie Wektorowe (`SkillsEvalsView`)**:
    - wersjonowane procedury `SKILL.md` z porównywarką zmian linii (LCS diff), audytowalnym rollbackiem oraz importem z zewnętrznych repozytoriów;
    - **Semantyczna wyszukiwarka skilli** oparta na podobieństwie cosinusowym wektorów (`gemini-embedding-2` lub deterministyczny lokalny silnik wektorowy z analizą pojęć i n-gramów znakowych);
    - deterministyczne zestawy ewaluacyjne (`EvalSuite`) weryfikujące asercje (`tool_called`, `no_tool_errors`, `output_contains`, `file_exists`, `max_tokens`).
13. **Sesje Treningowe i Punkty Kontrolne Ewolucji (`TrainingSessionsView`)** — śledzenie historycznych punktów kontrolnych `skill-evolution-checkpoints`, dokumentujących jak konkretne parametry agenta (`maxSteps`, `maxTokenBudget`, `maxDurationMs`, `allowedToolGroups`, `skillVersion`, `model`, `providerId`) oraz instrukcje `SKILL.md` były dostrajane po nieudanych przebiegach Dojo, z wykresem trajektorii D3.js pokazującym wzrost skuteczności (`+%`) oraz redukcję zużycia tokenów (`-%`).
14. **Health Dashboard (`AgentHealthView`)** — 30-dniowa analityka kondycji poszczególnych agentów: współczynnik powodzenia, częstotliwość błędów, latencja p95 oraz statystyki wykorzystania skilli.
15. **Refleksja, Ślady i Optymalizator Promptów (`ReflectionsTracesView`)** — analiza strukturalna sesji z rygorystycznym rozdzieleniem surowych dowodów (`evidence`), obserwacji i hipotezy przyczynowej (`rootCauseHypothesis`), zatwierdzaniem proponowanych łatek skilli oraz wbudowanym **Optymalizatorem Promptów ze Śladów** (`TracePromptOptimizer`), który analizuje zebrane ślady (`events.jsonl`), wykrywa duplikaty i pętle błędów, a następnie przepisuje przyszłe prompty z pre-iniekcją kotwic pamięci, przycięciem schematów narzędzi oraz dyrektywami ograniczającymi zużycie tokenów i latencję.
16. **Graf Pamięci z Trybem Osi Czasu (`GraphMemoryView`)** — relacyjny graf wiedzy D3.js łączący notatki pamięci, skille, ślady wykonania, sesje, zadania i ewaluacje wraz z wyszukiwarką pełnotekstową oraz przełącznikiem **Timeline Mode** zintegrowanym z `AgentTimelineDebuggerView` (umożliwiającym poklatkowe filtrowanie węzłów i krawędzi grafu według wybranej sesji debuggera lub globalnej osi czasu).
17. **Dostawcy AI i Monitor Latencji D3.js (`InferenceProvidersView`)** — konfiguracja i testowanie połączeń z modelami Gemini, OpenAI, Anthropic, OpenRouter, Nous Research, UnoRouter, Mistral, DeepSeek, Groq, xAI oraz lokalnym Ollama / vLLM, wzbogacona o działający w czasie rzeczywistym **Monitor Latencji i Przepustowości D3.js** (wykresy liniowe `tok/s`, `latencyMs` p50/p95 oraz `ttftMs` dla wszystkich skonfigurowanych endpointów modeli wraz z aktywną sondą benchmarkową).
18. **Workflows i RAG (`WorkflowsRagView`)** — lokalny hybrydowy indeks RAG po kodzie projektu (z wykluczeniem plików `.env` i sekretów, zwracający cytowania z numerami linii) oraz wielokrokowe przepływy łączące narzędzia MCP, prompty AI i uruchomienia agentowe.
19. **Prompty i Procesy (`PromptsProcessesView`)** — studio szablonów promptów udostępnianych natywnie przez protokół MCP (`prompts/list`, `prompts/get`) oraz menedżer nadzorowanych procesów tła z buforem logów.
20. **Katalog i Mostek MCP (`McpCatalogBridgeView`)** — pełny rejestr narzędzi i zasobów MCP (`resources/list`) oraz mostek federacyjny łączący zewnętrzne serwery MCP (`Streamable HTTP`, `SSE`, `stdio`) z wstrzykiwaniem poświadczeń z zaszyfrowanego magazynu sekretów.
21. **Git i Repozytorium (`GitControlView`)** — inspekcja statusu, diffów, historii commitów oraz zarządzanie gałęziami z poziomu UI i narzędzi `git_*`.
22. **Baza SQLite (`SqliteDatabaseView`)** — wbudowany silnik relacyjnych baz SQLite (`node:sqlite`) z inspektorem schematów, parametryzowanymi zapytaniami i blokadą niebezpiecznych poleceń (`ATTACH DATABASE`, wielokrotne instrukcje).
23. **Automatyzacje i CDP (`AutomationsBrowserView`)** — harmonogram zadań cyklicznych (`cron_*`), przychodzące webhooki uwierzytelniane tokenem `X-Webhook-Token` oraz interaktywne sesje przeglądarki Chromium przez protokół Chrome DevTools Protocol (`browser_*`).
24. **Przestrzeń, Zadania i Auto-Snapshoty Ed25519 (`WorkspaceTasksView`)** — bezpieczny eksplorator plików projektu, tablica zadań, dokumenty przekazania zmiany (`handovers`) oraz zakładka **Auto-Snapshotów Ed25519** zapisująca podpisane kryptograficznie punkty kontrolne Grafu Pamięci i Skilli po osiągnięciu kamieni milowych w Dojo (`dojo_run_succeeded`, `eval_suite_passed`, `skill_evolved`, `collab_resolved`), z weryfikacją integralności i bezpiecznym przywracaniem stanu.
25. **Cloudflare Pages oraz Dostęp i Sekrety (`CloudflarePagesView`, `AccessSecretsView`)** — bezpośrednie wdrożenia Direct Upload na Cloudflare Pages, zarządzanie tokenami dostępowymi `aenv_*` oraz szyfrowany sejf sekretów.

---

## 3. Katalog narzędzi MCP (ponad 135 narzędzi w 29 grupach)

Serwer rejestruje kompletny zestaw narzędzi MCP pogrupowanych domenowo:

| Grupa | Przykładowe narzędzia | Przeznaczenie |
| :--- | :--- | :--- |
| `orchestrator` | `orchestrator_sync`, `orchestrator_claim_paths`, `orchestrator_publish_contract`, `orchestrator_handoff`, `orchestrator_checkpoint_workstream`, `orchestrator_status`, `orchestrator_resource_status` | Koordynacja projektów wieloagentowych, rezerwacja wyłącznych ścieżek zapisu, kontrakty, handoffy i monitoring zasobów/zależności |
| `environment` | `env_overview`, `env_manual`, `profiler_analyze`, `profiler_estimate_cost` | Mapa środowiska, instrukcja operacyjna, profilowanie redundancji i estymacja kosztów |
| `evolution` | `policy_list`, `policy_simulate`, `snapshot_create`, `snapshot_verify`, `snapshot_restore`, `trace_optimize_prompt`, `memory_cross_pollinate`, `reflection_list`, `eval_list` | Polityki bezpieczeństwa, What-If, Auto-Snapshoty Ed25519, optymalizacja promptów ze śladów, Memory Fusion, refleksje i ewaluacje |
| `memory` | `memory_set`, `memory_get`, `memory_list`, `memory_search`, `memory_delete` | Trwała pamięć klucz-wartość z tagami, autorstwem i wyszukiwaniem |
| `graph` | `graph_link`, `graph_unlink`, `graph_neighbors`, `graph_Export`, `knowledge_context` | Graf powiązań między artefaktami wiedzy i śladami wykonania |
| `skills` | `skill_list`, `skill_read`, `skill_save`, `skill_diff`, `skill_rollback`, `skill_semantic_search` | Wersjonowane procedury `SKILL.md` oraz wyszukiwanie wektorowe po intencji |
| `files` | `workspace_list`, `workspace_read`, `workspace_write`, `workspace_search`, `workspace_replace` | Operacje na plikach projektu z ochroną przed wyjściem poza katalog (`PathError`) |
| `sandbox` | `sandbox_create`, `sandbox_list`, `sandbox_run`, `sandbox_vm_eval`, `sandbox_destroy`, `sandbox_exec`, `sandbox_info`, `sandbox_reset` | Izolowane klatki wykonawcze (`shell: false` argv, V8 `node:vm` Zero-I/O, czyszczenie env i blokada sieci) |
| `git` | `git_status`, `git_diff`, `git_log`, `git_branch`, `git_commit`, `git_init` | Kontrola wersji repozytorium bez podatności na wstrzyknięcia powłoki (`execFile`) |
| `database` | `db_list`, `db_schema`, `db_query`, `db_execute` | Parametryzowane zapytania i migracje na lokalnych bazach SQLite |
| `rag` | `rag_index_workspace`, `rag_index_text`, `rag_search`, `rag_list_collections` | Hybrydowe indeksowanie i wyszukiwanie fragmentów kodu z numerami linii |
| `workflows` | `workflow_list`, `workflow_save`, `workflow_run`, `workflow_runs` | Deterministyczne potoki wielokrokowe z interpolacją wyników `{{steps.*.output}}` |
| `prompts` | `prompt_list`, `prompt_get`, `prompt_save`, `prompt_render` | Szablony promptów z walidacją wymaganych argumentów |
| `processes` | `process_start`, `process_list`, `process_logs`, `process_stop` | Nadzorowane procesy długo działające z buforem pierścieniowym logów |
| `inference` | `ai_provider_list`, `ai_provider_models`, `ai_provider_test`, `ai_complete` | Wywołania modeli AI przez zunifikowany router wielodostawcowy |
| `bridge` | `mcp_bridge_list`, `mcp_bridge_add`, `mcp_bridge_sync`, `mcp_bridge_call` | Federacja zewnętrznych serwerów MCP z ochroną SSRF |
| `automations` | `cron_list`, `cron_create`, `cron_run_now`, `webhook_list`, `webhook_create` | Harmonogram zadań cyklicznych i wyzwalacze HTTP |
| `browser` | `browser_open`, `browser_inspect`, `browser_click`, `browser_type`, `browser_screenshot` | Automatyzacja bezgłowej przeglądarki Chromium przez CDP |
| `http` / `web` | `http_request`, `web_fetch_readable`, `web_extract_links` | Klient HTTP ze wstrzykiwaniem sekretów po stronie serwera i ekstrakcją treści |
| `tasks` / `handovers` | `task_add`, `task_update`, `task_list`, `handover_create`, `handover_latest` | Koordynacja zadań i przekazywanie kontekstu między kolejnymi sesjami |
| `secrets` / `tokens` | `secret_set`, `secret_list`, `token_create`, `token_list`, `token_revoke` | Szyfrowany magazyn poświadczeń i zarządzanie tokenami dostępowymi |
| `apps` / `cloudflare` | `app_deploy`, `app_logs`, `pages_list_projects`, `pages_deploy` | Kontenery Docker / Compose oraz publikacja na Cloudflare Pages |
| `traces` | `trace_list`, `trace_analyze`, `trace_record` | Telemetria wywołań narzędzi, latencji p50/p95 i zużycia tokenów |

Oprócz narzędzi serwer publikuje także natywne **zasoby MCP (`resources/list`)** w schemacie `agentenv://...` (m.in. `agentenv://overview`, `agentenv://memory`, `agentenv://skills`, `agentenv://rag/collections`, `agentenv://workflows`, `agentenv://providers`) oraz **prompty MCP (`prompts/list`)**.

---

## 4. Wielodostawcowy Router AI (Multi-Provider Inference)

Warstwa wnioskowania wspiera trzy natywne protokoły API oraz dowolną liczbę skonfigurowanych profili dostawców:

- **Google Gemini (`@google/genai`)** — obsługa wywołań narzędzi (function calling), odpowiedzi strukturalnych JSON (schematy refleksji) oraz osadzeń wektorowych (`gemini-embedding-2`).
- **OpenAI-Compatible (`/v1/chat/completions`, `/v1/models`)** — gotowe presety dla OpenAI, OpenRouter, Nous Research (Hermes 4), UnoRouter, Mistral AI, DeepSeek, Groq, Together AI, Fireworks, xAI oraz lokalnych serwerów Ollama i vLLM.
- **Anthropic Messages API (`/v1/messages`)** — natywna obsługa modeli Claude wraz z konwersją schematów narzędzi MCP.

Klucze API dostawców są przechowywane wyłącznie po stronie serwera (w zaszyfrowanym `SecretStore` lub wskazanej zmiennej środowiskowej z białej listy) i nigdy nie trafiają do odpowiedzi HTTP ani do przeglądarki.

---

## 5. Model bezpieczeństwa i separacja decyzji AI od wykonania

1. **Niezależny Strażnik Polityk (`PolicyStore`)** — model AI jedynie proponuje wywołanie narzędzia. Warstwa wykonawcza sprawdza wzorzec narzędzia i warunek dopasowania (`always`, `http_mutating`, `workspace_write`, `git_mutating`), egzekwując tryb `allow`, `require_approval` lub `deny`.
2. **Kryptograficzne wiązanie zgód (`paramsHash`)** — zatwierdzenie operacji w Bramce Zgód jest powiązane kanonicznym skrótem **SHA-256** argumentów, nazwą narzędzia, identyfikatorem sesji oraz czasem wygaśnięcia (TTL). Jakakolwiek modyfikacja argumentów przez model unieważnia wcześniejszą zgodę.
3. **Szyfrowanie i globalna redakcja sekretów** — sekrety w `secrets.json` są szyfrowane algorytmem **AES-256-GCM**. Wszystkie odpowiedzi API przechodzą przez filtr redakcji (`sendRedactedJson`), który maskuje wartości zarejestrowanych sekretów, a indeks RAG automatycznie pomija pliki `.env*` oraz katalog sekretów.
4. **Uwierzytelnianie i izolacja sesji** — hasło operatora jest hashowane za pomocą `scrypt`, tokeny agentów (`aenv_*`) są przechowywane wyłącznie jako skróty SHA-256 z przypisanymi zakresami (`memory:read`, `traces:read`, `mcp:invoke`, `admin`), a token sesji UI rezyduje wyłącznie w pamięci RAM karty przeglądarki (brak zapisu w `localStorage`).
5. **Ochrona granic systemowych i sieciowych** — operacje plikowe blokują wyjście poza dozwolony katalog (`resolveInside`), integracja Git i procesów używa tablic argumentów (`execFile`) i walidacji poleceń, baza SQLite blokuje wielokrotne instrukcje i `ATTACH DATABASE`, a mostki zewnętrzne i dostawcy AI posiadają ochronę przed atakami SSRF na adresy metadanych chmurowych i pętlę zwrotną.

---

## 6. Szybki start i instalacja

### Wymagania
- **Node.js** `>= 22.6` (wymagany dla wbudowanego modułu `node:sqlite`)
- **npm** `>= 10`
- Opcjonalnie: **Git** (dla modułu repozytorium), **Docker** (dla narzędzi `app_*`), **Chromium / Chrome** (dla narzędzi `browser_*`).

### Instalacja i uruchomienie w trybie deweloperskim

```bash
git clone https://github.com/LukaszZAtos/mcp-aio.git
cd mcp-aio
npm install
cp .env.example .env
npm run dev
```

Serwer uruchomi się pod adresem `http://localhost:3000`:
- Konsola Operatora Web UI: `http://localhost:3000`
- Endpoint Streamable HTTP MCP: `http://localhost:3000/mcp`
- Endpoint diagnostyczny: `http://localhost:3000/api/health`

Przy pierwszym wejściu do konsoli Web UI (gdy nie ustawiono zmiennej `AGENT_ENV_TOKEN`) kreator inicjalizacji pozwoli utworzyć hasło operatora dla bieżącej instancji.

### Budowanie wersji produkcyjnej

```bash
npm run build
npm start
```

---

## 7. Konfiguracja klientów MCP (`stdio` oraz `Streamable HTTP`)

### Wariant A: Lokalny serwer `stdio` (Claude Code, Cursor, Windsurf, Desktop)

Dodaj wpis do pliku konfiguracyjnego klienta MCP (np. `mcp.json` lub `claude_desktop_config.json`):

```json
{
  "mcpServers": {
    "mcp-aio": {
      "command": "npx",
      "args": ["tsx", "/pelna/sciezka/do/mcp-aio/agent-env-mcp-server/src/index.ts"],
      "env": {
        "AGENT_ENV_HOME": "/pelna/sciezka/do/mcp-aio/.agent-env",
        "AGENT_ENV_WORKSPACE": "/pelna/sciezka/do/projektu"
      }
    }
  }
}
```

Narzędzie CLI obsługuje również flagi diagnostyczne:
```bash
npx tsx agent-env-mcp-server/src/index.ts --check
npx tsx agent-env-mcp-server/src/index.ts --config
```

### Wariant B: Zdalny serwer `Streamable HTTP` (`/mcp`)

1. W Konsoli Operatora przejdź do sekcji **Dostęp i Sekrety** i wygeneruj nowy token z odpowiednimi zakresami (np. `memory:read`, `traces:read`, `mcp:invoke`).
2. Skonfiguruj klienta HTTP MCP:

```json
{
  "mcpServers": {
    "mcp-aio-remote": {
      "type": "streamable-http",
      "url": "http://localhost:3000/mcp",
      "headers": {
        "Authorization": "Bearer aenv_twoj_wygenerowany_token"
      }
    }
  }
}
```

---

## 8. Zmienne środowiskowe

Wszystkie zmienne są opcjonalne przy starcie lokalnym (wartości domyślne znajdują się w `.env.example`):

| Zmienna | Opis | Domyślnie |
| :--- | :--- | :--- |
| `PORT` | Port serwera HTTP i konsoli Web UI | `3000` |
| `AGENT_ENV_HOME` | Ścieżka do trwałego magazynu stanu i baz danych | `./.agent-env` |
| `AGENT_ENV_WORKSPACE` | Domyślny katalog roboczy projektu udostępniany narzędziom `workspace_*` i `git_*` | bieżący katalog roboczy |
| `AGENT_ENV_TOKEN` | Opcjonalny główny klucz operatora (pomija ekran pierwszego ustawiania hasła) | *(brak — claim w UI)* |
| `AGENT_ENV_SECRET_KEY` | Klucz główny szyfrowania AES-256-GCM dla `SecretStore` | generowany lokalnie w `.agent-env` |
| `GEMINI_API_KEY` | Klucz API dla wbudowanego dostawcy Gemini i osadzeń wektorowych | *(opcjonalny)* |
| `OPENAI_API_KEY` / `ANTHROPIC_API_KEY` / `OPENROUTER_API_KEY` / `NOUS_API_KEY` / `MISTRAL_API_KEY` | Opcjonalne klucze środowiskowe dla dodatkowych dostawców AI (można też dodać w zaszyfrowanym Sejfie w UI) | *(opcjonalne)* |
| `CLOUDFLARE_API_TOKEN` / `CLOUDFLARE_ACCOUNT_ID` | Poświadczenia do wdrożeń Cloudflare Pages | *(opcjonalne)* |

---

## 9. Przegląd REST API i strumieniowania SSE

Wszystkie endpointy administracyjne i operacyjne (poza `/api/health`, `/api/auth/status`, `/api/auth/claim`, `/api/auth/login` oraz webhookami `/api/hooks/:slug`) wymagają nagłówka `Authorization: Bearer <token>`.

- **Uwierzytelnianie i strumień zdarzeń**:
  - `GET /api/auth/status`, `POST /api/auth/claim`, `POST /api/auth/login`, `POST /api/auth/logout`
  - `POST /api/events/ticket` + `GET /api/events?ticket=...` (jednorazowy bilet SSE o krótkim czasie życia)
- **Poligon AI, Orkiestrator Projektów, Batch Runner i Współpraca Agentów**:
  - `GET /api/runs`, `POST /api/runs`, `GET /api/runs/:id`, `POST /api/runs/:id/cancel`
  - `GET /api/orchestrator/projects`, `POST /api/orchestrator/projects`, `PATCH /api/orchestrator/projects/:id`, `DELETE /api/orchestrator/projects/:id`, `POST /api/orchestrator/projects/:id/workstreams`, `POST /api/orchestrator/projects/:id/auto-partition`, `POST /api/orchestrator/projects/:id/contracts`, `POST /api/orchestrator/projects/:id/messages`, `POST /api/orchestrator/projects/:id/messages/:msgId/resolve`, `POST /api/orchestrator/projects/:id/workstreams/:wsId/launch-dojo`, `GET /api/orchestrator/governor`, `PATCH /api/orchestrator/projects/:id/governor`, `POST /api/orchestrator/projects/:id/governor/enforce`, `POST /api/orchestrator/projects/:id/governor/restore`
  - `GET /api/batches`, `POST /api/batches`, `GET /api/batches/:id`, `POST /api/batches/:id/cancel`
  - `GET /api/collaborations`, `POST /api/collaborations`, `GET /api/collaborations/:id`, `POST /api/collaborations/:id/message`, `POST /api/collaborations/:id/cancel`
- **Profilowanie, Koszty, Sesje Treningowe, Monitor Latencji, Mapa Ciepła, Oś Czasu, Snapshoty i Zdrowie Agentów**:
  - `GET /api/profiler/report`, `POST /api/profiler/apply`, `POST /api/profiler/estimate-cost`
  - `GET /api/training/sessions`, `GET /api/training/checkpoints/:id/diff`, `POST /api/training/checkpoints`
  - `GET /api/inference/latency-monitor`, `POST /api/inference/latency-monitor/probe`
  - `GET /api/analytics/performance-heatmap`
  - `GET /api/snapshots`, `POST /api/snapshots`, `PUT /api/snapshots/config`, `GET /api/snapshots/:id`, `POST /api/snapshots/:id/verify`, `POST /api/snapshots/:id/restore`
  - `GET /api/timeline/sessions`, `GET /api/timeline/sessions/:id`, `GET /api/timeline/replays`, `GET /api/timeline/sessions/:id/replays`, `POST /api/timeline/sessions/:id/replay`
  - `GET /api/memory-fusion/graph`, `POST /api/memory-fusion/cross-pollinate`, `POST /api/memory-fusion/auto-fuse`
  - `GET /api/agents/health`, `GET /api/traces`, `GET /api/traces/prompt-optimizer`, `POST /api/traces/prompt-optimizer/optimize`, `GET /api/reflections`, `POST /api/reflections/generate`
- **Polityki Bezpieczeństwa, Symulator What-If i Izolowane Sandboxy**:
  - `GET /api/policies`, `PUT /api/policies/:id`, `POST /api/policies/simulate`, `POST /api/approvals/:id/decide`
  - `GET /api/sandboxes`, `POST /api/sandboxes`, `GET /api/sandboxes/:id`, `POST /api/sandboxes/:id/run`, `POST /api/sandboxes/:id/files`, `GET /api/sandboxes/:id/files/read`
- **Wiedza, Skille, Ewaluacje, RAG i Workflows**:
  - `GET /api/skills`, `POST /api/skills`, `GET /api/skills/:slug/diff`, `POST /api/skills/:slug/rollback`, `POST /api/skills/semantic-search`, `POST /api/skills/reindex-vectors`
  - `GET /api/evals`, `POST /api/evals/suites`, `POST /api/evals/suites/:id/run`
  - `GET /api/graph`, `POST /api/graph/edges`, `POST /api/graph/search`, `GET /api/memory`, `POST /api/memory`
  - `POST /api/rag/index-workspace`, `POST /api/rag/search`, `GET /api/workflows`, `POST /api/workflows/:id/run`
- **Narzędzia Infrastrukturalne**:
  - `GET /api/tools/catalog`, `POST /api/tools/invoke`, `GET /api/mcp-bridge/servers`, `POST /api/mcp-bridge/servers/:id/call`
  - `GET /api/git/status`, `GET /api/git/diff`, `POST /api/git/commit`, `POST /api/git/branch`
  - `GET /api/sqlite/databases`, `POST /api/sqlite/databases/:name/query`, `POST /api/sqlite/databases/:name/execute`
  - `GET /api/automations`, `POST /api/automations/cron`, `POST /api/automations/webhooks`, `POST /api/hooks/:slug`
  - `GET /api/processes`, `POST /api/processes/start`, `GET /api/browser/sessions`

---

## 10. Struktura katalogów repozytorium

```text
mcp-aio/
├── server.ts                          # Główny serwer HTTP Express, brama /mcp, SSE oraz REST API
├── src/
│   ├── App.tsx                        # Powłoka nawigacyjna Konsoli Operatora (25 sekcji, Light/Dark)
│   ├── types.ts                       # Kontrakty TypeScript współdzielone przez UI i warstwę API
│   ├── components/
│   │   ├── AuthGate.tsx               # Logowanie i inicjalizacja hasła operatora
│   │   ├── AgentProfiler.tsx          # Profiler wzorców wykonania + nakładka Estymatora Kosztów
│   │   └── AgentDependencyGraph.tsx   # Interaktywny graf zależności D3.js z detekcją cykli i wąskich gardeł
│   ├── views/                         # Widoki domenowe (Orkiestrator + Governor, Poligon, Memory Fusion D3, Timeline/Dojo Replay itd.)
│   └── server/
│       ├── ai-engine.ts               # AgentRunnerManager, ewaluator asercji, refleksje i hub SSE
│       ├── resource-governor.ts       # Global Resource Governor (monitoring pamięci/tokenów i throttling zadań)
│       ├── training-sessions.ts       # Magazyn i korelator punktów kontrolnych skill-evolution-checkpoints
│       ├── latency-monitor.ts         # Telemetria przepustowości tok/s, TTFT i latencji p50/p95 endpointów AI
│       ├── memory-fusion.ts           # Silnik wieloagentowych przestrzeni pamięci D3.js i cross-pollination
│       ├── trace-prompt-optimizer.ts  # Analizator śladów wykonania i optymalizator przyszłych promptów MCP
│       ├── batch-runner.ts            # Orkiestrator równoległych fal DAG w Poligonie
│       ├── collab-runner.ts           # Orkiestrator współdzielonych sesji dwóch agentów (Alpha + Beta)
│       ├── timeline-debugger.ts       # Rekonstrukcja osi czasu, migawek pamięci oraz symulator rozwidleń Dojo Replay
│       ├── inference-router.ts        # Wielodostawcowy klient Gemini / OpenAI-compatible / Anthropic
│       ├── skill-semantic.ts          # Serwis semantycznego wyszukiwania wektorowego skilli
│       ├── agent-health.ts            # Agregacja 30-dniowych metryk kondycji agentów
│       └── seed.ts                    # Dane startowe dla nowego katalogu .agent-env
├── agent-env-mcp-server/
│   └── src/
│       ├── index.ts                   # Punkt wejścia CLI serwera MCP (stdio / --check / --config)
│       ├── runtime.ts                 # Fabryka magazynów UnifiedStores i instancji McpServer
│       ├── prompts.ts / resources.ts  # Natywne prompty i zasoby protokołu MCP
│       ├── lib/                       # Blokady plikowe, kryptografia, profiler, wektory skilli, ślady
│       ├── store/                     # Atomowe magazyny danych (policies, skills, memory, graph, sqlite...)
│       └── tools/                     # Definicje 26 grup narzędzi MCP z walidacją Zod
└── tests/
    └── self-improvement.test.ts       # Kompleksowy zestaw testów jednostkowych, bezpieczeństwa i E2E API
```

---

## 11. Testy automatyczne i weryfikacja

Zestaw testowy uruchamia pełną platformę w izolowanych katalogach tymczasowych (wraz z lokalnymi serwerami mockującymi zewnętrzne API dostawców AI oraz Cloudflare), weryfikując reguły domenowe, kryptografię, ochronę ścieżek, SQLite, RAG, Batch Runner DAG, Profiler, Estymator Kosztów, Symulator Polityk What-If, Timeline Debugger oraz Współpracę Agentów:

```bash
# Pełny zestaw testów integracyjnych i bezpieczeństwa
npm test

# Sprawdzenie typów TypeScript w całym projekcie
npm run lint

# Budowanie produkcyjnego bundla frontendowego
npm run build
```
