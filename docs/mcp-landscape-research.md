# Research: rynek MCP, agenci, sandboxy, koszty, rejestry

Data: 2026-12-11. Autor: agent (research przez oficjalną dokumentację), dla właściciela MCP-AIO.

Ten dokument jest **częścią 1** zadania „all in one". Część 2 (luki) i część 3 (plan rozwoju) leżą w [`all-in-one-plan.md`](all-in-one-plan.md).

## 0. Jak czytać ten dokument

Każda pozycja ma pięć pól, w tej samej kolejności:

| Pole | Znaczenie |
| --- | --- |
| **Co robi** | Zakres, który produkt sam opisuje w swojej dokumentacji. |
| **Czego nie robi** | Granica zakresu, nie lista życzeń. |
| **Lepiej od nas** | Konkretna rzecz, w której są dojrzalsi. |
| **Odtwarzalne u nas** | Co da się zbudować w MCP-AIO bez zmiany architektury. |
| **Nasza przewaga** | Przewaga, która zostaje po odtworzeniu tamtej funkcji. |

Zasady dowodowe:

- Każde twierdzenie o produkcie ma link do strony pierwszej strony (vendor docs lub repozytorium).
- Liczby (ceny, limity, rozmiary katalogów) są takie, jakie podała strona w dniu sprawdzenia. Zmieniają się.
- Gdy czegoś **nie udało się potwierdzić** w oficjalnym źródle, jest to napisane wprost („nie potwierdzone"), a nie zgadywane.
- Zdania o naszym produkcie pochodzą z kodu i dokumentacji tego repozytorium: `console/README.md`, `agent-env-mcp-server/docs/tools.md`, `console/agent-env-mcp-server/src/tools/env.ts`.

Nasz stan wejściowy do porównań:

- **298 narzędzi MCP w 34 grupach** (`tools/list` na żywej instancji, profil `full`; rejestr w `console/agent-env-mcp-server/src/tools/env.ts`).
- **36 widoków** operatorskich (`console/src/App.tsx`, lista nawigacji), SSE, REST, SQLite, pliki na dysku.
- Pamięć, graf wiedzy, RAG, skarbiec wiedzy, skille wersjonowane z diffem i rollbackiem, refleksje, ewaluacje, snapshoty Ed25519.
- Koszty: `cost_attribution_*`, `cost_predictor_*`, `roi_cache_*`, `agent_efficiency_model_tier_route`.
- Bezpieczeństwo: bramka zgód z wiązaniem SHA-256, AES-256-GCM, tokeny `aenv_*`, sandbox `shell: false`, redakcja sekretów.
- Hosting: Docker (`app_*`), Cloudflare Pages + DNS, mostek do zewnętrznych serwerów MCP (`mcp_bridge_*`), federacja (`mcp_fleet_*`).
- 555 testów E2E w pakiecie, 59 suit w konsoli.

Kontekst protokołu: bieżąca wersja specyfikacji to **2026-07-28**; ten rewizja czyni protokół bezstanowym — usuwa sesje i handshake, dodaje `server/discover` i zmienia zachowanie Streamable HTTP ([changelog](https://modelcontextprotocol.io/specification/2026-07-28/changelog), [versioning](https://modelcontextprotocol.io/specification/versioning)). To wpływa na nas bezpośrednio: nasz `/mcp` i `mcp_bridge_*` muszą obsłużyć oba tryby.

---

## 1. Agenci i klienci

Wszystkie siedem produktów to dziś **klienci MCP**, nie serwery. To najważniejszy fakt w tej sekcji: rynek klientów jest już ustandaryzowany, więc walka o „bycie klientem" jest przegrana z góry. Nasze miejsce to serwer, do którego te klienty się podłączają.

| Produkt | Pętla agenta | Terminal / pliki | Przeglądarka | MCP | Gdzie działa |
| --- | --- | --- | --- | --- | --- |
| Claude Code | tak | tak | web search/fetch (sterowanie przeglądarką nie potwierdzone) | klient (`stdio`, HTTP) | lokalnie, także chmura |
| Codex CLI | tak | tak | w kontekstach app/cloud | **klient i serwer** (`codex mcp-server`) | lokalnie i chmura |
| Cursor | tak | tak | tak (Agent) | klient | edytor lokalnie, Cloud Agents zdalnie |
| Cline | tak | tak | tak | klient | lokalnie, opcjonalnie chmura |
| Windsurf (Cascade) | tak | tak | web search (sterowanie nie potwierdzone) | klient | lokalnie |
| GitHub Copilot (CLI + coding agent) | tak | CLI lokalnie, agent zdalnie | Playwright MCP w cloud agent | klient | lokalnie i sandbox GitHub |
| Gemini CLI | tak | tak | web search (sterowanie nie potwierdzone) | klient | lokalnie, Cloud Shell |

### 1.1 Claude Code (Anthropic)

- **Co robi.** Agent terminalowy/IDE/desktop, czyta i zmienia pliki, uruchamia testy i powłokę, ma web search/fetch, koordynuje subagentów ([overview](https://code.claude.com/docs/en/overview), [how it works](https://code.claude.com/docs/en/how-claude-code-works)).
- **Czego nie robi.** Nie jest serwerem MCP (brak takiego trybu w dokumentacji). Brak potwierdzonego sterowania interaktywną przeglądarką w CLI. Zużycie zależy od planu/API ([cennik](https://www.anthropic.com/pricing)).
- **Lepiej od nas.** Jakość pętli edycji kodu i wbudowana znajomość repozytorium; subagenci uruchamiani jedną komendą.
- **Odtwarzalne u nas.** Subagenci jako `orchestrator_autonomous_swarm` / `agent_swarm_*` (już są), edycja plików przez `fs_*` + brakujący `patch_apply`.
- **Nasza przewaga.** Pamięć i skille trwałe między sesjami, koszt per zadanie z atrybucją, widok operatorski 36 ekranów, praca bez chmury i bez konta. Claude Code zapomina wszystko po sesji poza plikami `CLAUDE.md`.

### 1.2 OpenAI Codex CLI

- **Co robi.** Otwarty agent terminalowy, czyta/zmienia kod w katalogu, uruchamia testy; Codex Cloud robi to w osobnych workspace'ach; **może działać jako serwer MCP** (`codex mcp-server`) ([CLI](https://developers.openai.com/codex/cli), [MCP](https://developers.openai.com/codex/mcp)).
- **Czego nie robi.** Domyślnie blokuje sieć w fazie agenta (konfigurowalne), chmura ma limity planu ([network](https://platform.openai.com/docs/codex/agent-network), [cennik](https://developers.openai.com/codex/pricing)).
- **Lepiej od nas.** Jest jednocześnie klientem i serwerem MCP — czyli może być *naszym* narzędziem, ale też konkurencyjnym serwerem.
- **Odtwarzalne u nas.** Tryb serwera MCP dla pojedynczego narzędzia — mamy `gateway` z `tool_dispatch`, ale nie mamy „wystaw siebie jako jedno narzędzie dla innego agenta".
- **Nasza przewaga.** Codex nie ma trwałej pamięci, kosztów, dashboardu ani polityk. My mamy.

### 1.3 Cursor

- **Co robi.** Edytor z Agentem: eksploracja projektu, edycja, terminal, narzędzia przeglądarki; Cloud Agents w równoległych VM ([agent](https://cursor.com/docs/agent/overview), [cloud](https://cursor.com/docs/cloud-agent)).
- **Czego nie robi.** Cloud Agents zawsze w Max Mode, bez przełącznika; brak trybu serwera MCP ([cloud](https://cursor.com/docs/cloud-agent)).
- **Lepiej od nas.** Doświadczenie edytora i jakość podpowiedzi w kontekście pliku; limity narzędzi (40) wymuszają dyscyplinę, którą my dopiero dodajemy profilami.
- **Odtwarzalne u nas.** Profile narzędzi pod limit 40 już mamy (`MCP_CLIENT_PROFILES.coding`).
- **Nasza przewaga.** Cursor jest klientem — nie może być „tym jednym narzędziem", bo nie ma pamięci, kosztów, hostingu ani audytu między sesjami.

### 1.4 Cline

- **Co robi.** Otwarty agent w edytorze/terminalu/desktopie, przeglądarka, zatwierdzanie akcji przez człowieka, chmurowe Cloud Agents ([docs](https://docs.cline.bot/getting-started/what-is-cline)).
- **Czego nie robi.** Brak potwierdzonego trybu serwera MCP; zatwierdzanie jest częścią modelu pracy, nie polityką serwera ([MCP](https://docs.cline.bot/mcp/mcp-overview)).
- **Lepiej od nas.** Human-in-the-loop jest domyślny, nie opcjonalny — u nas bramka zgód jest, ale nie jest domyślnie włączona dla wszystkich akcji.
- **Odtwarzalne u nas.** Bramka zgód + `policy_simulate` już istnieją; brakuje domyślnej polityki „wymagaj zgody".
- **Nasza przewaga.** Trwały stan, koszty, wiele agentów na jednym środowisku.

### 1.5 Windsurf (Cascade)

- **Co robi.** Agent IDE z trybami code/chat, terminalem, auto-wykonywaniem komend i listami allow/deny; MCP przez `stdio`, Streamable HTTP, SSE, z OAuth ([Cascade](https://docs.windsurf.com/windsurf/cascade), [MCP](https://docs.windsurf.com/windsurf/cascade/mcp)).
- **Czego nie robi.** Rozliczanie kwotowe/ACU, brak trybu serwera MCP; dokumentacja miesza nazwy Windsurf i Devin ([quota](https://docs.windsurf.com/windsurf/accounts/quota)).
- **Lepiej od nas.** Proste, widoczne reguły allow/deny dla komend w UI.
- **Odtwarzalne u nas.** `policy_*` + `sandbox_*` już to pokrywają; brakuje jednego ekranu „allow/deny dla komend" w konsoli.
- **Nasza przewaga.** Polityki powiązane z kosztem i śladem; Windsurf nie ma atrybucji kosztu do zadania.

### 1.6 GitHub Copilot (CLI i coding agent)

- **Co robi.** CLI to iteracyjny agent terminalowy; coding agent pracuje na issue w zdalnym sandboxie i otwiera PR; MCP skonfigurowany w `~/.copilot/mcp-config.json`, GitHub MCP wbudowany ([CLI](https://docs.github.com/en/copilot/concepts/copilot-surfaces/copilot-cli), [MCP](https://docs.github.com/en/copilot/how-tos/copilot-cli/customize-copilot/add-mcp-servers)).
- **Czego nie robi.** Sandbox chmury bez własnego compute i self-hosted runnerów; MCP nie działa w sesjach GitHub Actions ([sandbox](https://docs.github.com/en/copilot/concepts/security-governance-and-network-settings/about-cloud-sandboxes)).
- **Lepiej od nas.** Gotowy most do GitHuba i workflow issue → PR bez konfiguracji.
- **Odtwarzalne u nas.** Most GitHub (issue, PR, Actions) przez `mcp_bridge` + connector (plan 0.8).
- **Nasza przewaga.** Praca lokalna, pełny audyt, koszty, pamięć; Copilot nie działa poza ekosystemem GitHub.

### 1.7 Gemini CLI

- **Co robi.** Otwarty agent terminalowy z pętlą reason-and-act, pliki, komendy, web search, konfiguracja MCP w `~/.gemini/settings.json` ([tools](https://geminicli.com/docs/reference/tools), [MCP](https://geminicli.com/docs/cli/tutorials/mcp-setup)).
- **Czego nie robi.** Limity dzienne zależne od planu; brak potwierdzonego sterowania przeglądarką ([quota](https://geminicli.com/docs/resources/quota-and-pricing)).
- **Lepiej od nas.** Darmowy dostęp i duży kontekst modelu Gemini.
- **Odtwarzalne u nas.** Router modeli (`ai_provider_*`, `ai_complete`) już obsługuje Gemini; brakuje automatycznego wyboru taniego modelu per zadanie (plan 0.9).
- **Nasza przewaga.** Nie zależeć od jednego dostawcy: my routujemy, oni nie.

**Wniosek z sekcji 1.** Wszyscy oni są klientami. Każdy z nich ma dziś ograniczenie, które jest naszą szansą: brak pamięci między sesjami, brak kosztu per zadanie, brak audytu, brak polityk, brak wielu agentów na jednym środowisku. Nie wygrywamy „lepszym agentem", tylko „środowiskiem, do którego każdy agent się podłącza".

---

## 2. Hostowane sandboxy dla agentów

| Produkt | Izolacja | Maks. czas | Cena wejścia | API / MCP | Trwałość |
| --- | --- | --- | --- | --- | --- |
| E2B | microVM, własne jądro | 1 h Hobby, 24 h Pro | $0 + $100 kredytu / $150 mc Pro | SDK + MCP gateway | pause/resume z pamięcią, snapshoty |
| Daytona | kontener lub VM | nie potwierdzone | zużycie (vCPU/h, RAM/h) | REST + Daytona MCP | pliki trwałe, snapshoty FS/VM |
| Modal | gVisor lub microVM | 5 min domyślnie, do 24 h | za sekundę | SDK; MCP tylko jako przykład deploymentu | snapshoty FS 30 dni, pamięci 7 dni (preview) |
| Cloudflare Sandbox | kontener = microVM | brak twardego limitu; nieaktywny do 6 h | Workers Paid $5/mc | SDK | snapshot FS 30 dni, bez pamięci |
| GitHub Codespaces | VM + sieć na codespace | 12 h | 120 h/mc Free, $0.18/h za 2 rdzenie | REST; brak MCP | pliki po stopie, kasowanie po 30 dniach |
| Vercel Sandbox | Firecracker microVM | 45 min Hobby, 24 h Pro | 5 h CPU/mc Hobby, $0.128/h CPU | SDK + CLI; brak MCP | snapshot FS automatyczny, 30 dni |

### 2.1 E2B

- **Co robi.** Hostowane sandboxy Linux dla agentów: kod, komendy, pliki; każdy w microVM z własnym jądrem; SDK Python/JS, MCP gateway w sandboxie ([e2b.dev](https://e2b.dev/), [MCP gateway](https://docs.e2b.dev/mcp-gateway)).
- **Czego nie robi.** Nie daje pamięci, skilli, kosztów ani orkiestracji — to goły komputer.
- **Lepiej od nas.** Prawdziwa izolacja jądra i twarde limity czasu; nasz sandbox to katalog i procesy.
- **Odtwarzalne u nas.** Warstwa „sandbox zdalny" jako opcjonalny backend (`sandbox_create` już istnieje lokalnie); reszta to integracja.
- **Nasza przewaga.** Wszystko wokół sandboxa: pamięć, skille, koszty, zgody, dashboard. E2B to jedna cegła, my jesteśmy budynkiem.

### 2.2 Daytona

- **Co robi.** Sandboxy kontenerowe i VM, REST API, **własny serwer MCP**, snapshoty ([isolation](https://www.daytona.io/docs/en/isolation), [MCP](https://www.daytona.io/docs/en/mcp)).
- **Czego nie robi.** Brak potwierdzonego maksymalnego czasu życia; brak pamięci/skilli/kosztów.
- **Lepiej od nas.** Dojrzały model izolacji VM i snapshoty pamięci.
- **Odtwarzalne u nas.** Adapter backendu sandboxa; nasz `sandbox_*` zachowuje interfejs.
- **Nasza przewaga.** Polityki i audyt nad sandboxem; oni dają maszynę bez reguł.

### 2.3 Modal

- **Co robi.** Sandboxy do dowolnego kodu, wybór gVisor/microVM, 5 min domyślnie do 24 h, snapshoty FS i pamięci ([sandboxes](https://modal.com/docs/guide/sandboxes), [security](https://modal.com/docs/guide/sandbox-security-and-isolation)).
- **Czego nie robi.** Brak wbudowanego serwera MCP dla sandboxa (tylko przykład wdrożenia), brak trwałego stanu aplikacji.
- **Lepiej od nas.** Wydajność zimnego startu i elastyczność obrazów.
- **Odtwarzalne u nas.** Backend sandboxa; nie ma sensu konkurować z ich infrastrukturą.
- **Nasza przewaga.** Modal nie wie, kto co zrobił i ile to kosztowało. My wiemy.

### 2.4 Cloudflare Sandbox SDK

- **Co robi.** Izolowane kontenery za Workers, SDK, interpreter (Python/JS/TS), snapshoty FS ([sandbox](https://developers.cloudflare.com/sandbox/), [snapshots](https://developers.cloudflare.com/containers/guides/snapshots/)).
- **Czego nie robi.** Brak pierwszorzędnego MCP, brak snapshotów pamięci, limit nieaktywności.
- **Lepiej od nas.** Globalna sieć i wdrożenie bez serwera.
- **Odtwarzalne u nas.** Jesteśmy już na Cloudflare (Pages + DNS), więc to naturalny drugi backend.
- **Nasza przewaga.** Cloudflare daje wykonanie; my dajemy pamięć, plan i rozliczenie.

### 2.5 GitHub Codespaces

- **Co robi.** Środowiska dev z devcontainerem, własna VM i sieć, REST API, 12 h maksimum ([lifecycle](https://docs.github.com/en/codespaces/about-codespaces/understanding-the-codespace-lifecycle)).
- **Czego nie robi.** Brak MCP, brak snapshotu maszyny, kasowanie po 30 dniach.
- **Lepiej od nas.** Repozytorium i devcontainer są gotowe od razu; integracja z PR.
- **Odtwarzalne u nas.** `env_repair` + `dependency_install` w naszym sandboxie dają podobny efekt lokalnie.
- **Nasza przewaga.** Lokalnie, bez limitu godzin i bez kosztu za godzinę.

### 2.6 Vercel Sandbox

- **Co robi.** Firecracker microVM, SDK JS/Python, CLI, 45 min Hobby / 24 h Pro, snapshot FS automatyczny ([pricing](https://vercel.com/docs/sandbox/pricing)).
- **Czego nie robi.** Brak MCP, brak pamięci.
- **Lepiej od nas.** Proste wdrożenie deploya w ich ekosystemie.
- **Odtwarzalne u nas.** Backend sandboxa + `deploy_verify`.
- **Nasza przewaga.** Nie zamykamy użytkownika w jednym hostingu — mamy Docker, Cloudflare i lokalny sandbox.

**Wniosek z sekcji 2.** Izolacja to towar. Wszyscy sprzedają „miejsce do uruchomienia kodu", nikt nie sprzedaje „środowiska, które pamięta, uczy się i rozlicza". Nasz sandbox jest słabszy izolacyjnie, więc plan 1.0 musi dodać opcjonalny backend kontenerowy, ale nie musi budować własnej infrastruktury.

---

## 3. Serwery MCP, które robią jedną rzecz dobrze

| Serwer | Narzędzia (przybliżenie) | Transport / auth | Czego nie robi | Kustosz |
| --- | --- | --- | --- | --- |
| GitHub | zestawy: repos, issues, PR, actions, code_security | stdio lub HTTP, OAuth/PAT/App | nie jest klientem git ani zamiennikiem GitHuba | GitHub |
| Linear | issue, projekt, komentarz, inicjatywa, label | HTTP + OAuth 2.1 | tylko dane Linear | Linear |
| Notion | search/fetch/create/edit, bazy, komentarze | HTTP + OAuth PKCE | tylko treść Notion | Notion |
| Slack | wyszukiwanie, historia, wysyłka, kanały, canvasy | HTTP + OAuth | tylko Slack, wg scope'ów | Slack |
| Sentry | błędy, eventy, trace, debug, Seer | HTTP + OAuth lub stdio | nie wystawia całego Sentry | Sentry |
| Playwright | ~24 narzędzia: nawigacja, snapshot, klik, sieć, zrzut | stdio lub HTTP | nie jest hostowaną przeglądarką | Microsoft |
| Browserbase | 6 narzędzi: start, end, navigate, act, observe, extract | HTTP lub stdio, API key | tylko chmurowe sesje przeglądarki | Browserbase |
| Context7 | `resolve-library-id`, `query-docs` | HTTP lub stdio, API key | nie jest wyszukiwarką internetu | Upstash |
| Supabase | 20+, baza, migracje, logi, Edge Functions | HTTP + OAuth | nie jest uniwersalnym Postgresem | Supabase |
| Postgres (referencyjny) | 1 narzędzie `query` | stdio | **zarchiwizowany**, nieutrzymywany | MCP project (archiwum) |
| Filesystem | ~15 operacji na plikach | stdio/HTTP, katalogi dozwolone | tylko dozwolone katalogi | MCP project |
| Memory (graf) | 9 operacji: encje, relacje, obserwacje, search | stdio, lokalny plik | nie jest wektorową bazą ani usługą | MCP project |

### 3.1 GitHub MCP

- **Co robi.** Duży, konfigurowalny katalog narzędzi pogrupowany w toolsety (repozytoria, issues, PR, Actions, dyskusje, bezpieczeństwo kodu); lokalnie stdio, hostowany pod `https://api.githubcopilot.com/mcp/` ([repo](https://github.com/github/github-mcp-server), [konfiguracja](https://github.com/github/github-mcp-server/blob/main/docs/server-configuration.md)).
- **Czego nie robi.** Działa przez API GitHuba; nie jest lokalnym klientem git i nie obsługuje innych forów.
- **Lepiej od nas.** Pełnia API GitHuba, OAuth bez naszej pracy, utrzymanie przez właściciela platformy.
- **Odtwarzalne u nas.** Przez `mcp_bridge` (już działa) lub connector w 0.8; nie ma sensu pisać własnego klienta API.
- **Nasza przewaga.** My mamy lokalny git, testy, deploy i koszty w jednym śladzie. GitHub MCP nie wie, czy testy przeszły.

### 3.2 Linear MCP

- **Co robi.** Szukanie, tworzenie i aktualizacja issues, projektów, komentarzy; hostowany `https://mcp.linear.app/mcp`, OAuth 2.1 lub API key ([docs](https://linear.app/docs/mcp)).
- **Czego nie robi.** Tylko dane Linear; brak pracy na kodzie.
- **Lepiej od nas.** Natywny model projektu i cykli; zespół już tam pracuje.
- **Odtwarzalne u nas.** Dwukierunkowa synchronizacja z `tasks` (plan 0.8-B2).
- **Nasza przewaga.** U nas zadanie ma wykonanie: ślad, koszt, diff, testy. W Linear jest tylko status.

### 3.3 Notion MCP

- **Co robi.** Wyszukiwanie i edycja stron, baz, komentarzy, plików; hostowany `https://mcp.notion.com/mcp`, OAuth PKCE ([overview](https://developers.notion.com/guides/mcp/overview)).
- **Czego nie robi.** Tylko treść Notion; stary `makenotion/notion-mcp-server` nie jest już utrzymywany.
- **Lepiej od nas.** Struktura dokumentów i współpraca ludzi.
- **Odtwarzalne u nas.** Eksport naszych dokumentów (plan, raporty) do Notion jednym connector toollem.
- **Nasza przewaga.** Notion nie uruchomi testów ani deploya; my możemy wysłać do Notion wynik, który sami zmierzyliśmy.

### 3.4 Slack MCP

- **Co robi.** Wyszukiwanie, historia, wysyłka wiadomości, kanały, canvasy, pliki; `https://mcp.slack.com/mcp`, OAuth użytkownika ([docs](https://docs.slack.dev/ai/slack-mcp-server)).
- **Czego nie robi.** Zakres wyznaczają scope'y i polityki workspace'u.
- **Lepiej od nas.** Ludzie już są w Slacku; dostarczenie tam jest naturalne.
- **Odtwarzalne u nas.** `notify_send` (plan 0.8-B3) z szablonem i limitem wysyłek.
- **Nasza przewaga.** Slack nie ma pojęcia zadania, kosztu ani testu. My wysyłamy podsumowanie z dowodami.

### 3.5 Sentry MCP

- **Co robi.** Błędy, eventy, trace, debug, zarządzanie projektami, analiza z Seer; `https://mcp.sentry.dev/mcp` lub lokalnie ([docs](https://docs.sentry.io/product/sentry-mcp)).
- **Czego nie robi.** Priorytet to debug z człowiekiem w pętli, nie pełne API Sentry.
- **Lepiej od nas.** Dane produkcyjne: stack trace z prawdziwego ruchu.
- **Odtwarzalne u nas.** Connector read-only + `explain_error` (już jest lokalnie) na danych z Sentry.
- **Nasza przewaga.** Mamy pętlę naprawy: błąd → patch → test → deploy. Sentry widzi tylko błąd.

### 3.6 Playwright MCP

- **Co robi.** Około 24 narzędzi przeglądarki: nawigacja, snapshot dostępności, klik, wpisywanie, karty, zrzuty, dialogi, upload, konsola, sieć, ewaluacja kodu ([tools](https://playwright.dev/mcp/introduction)).
- **Czego nie robi.** Nie jest hostowaną usługą przeglądarki; `browser_run_code_unsafe` to dowolne wykonanie kodu — tylko dla zaufanych klientów.
- **Lepiej od nas.** Głębia interakcji: snapshot dostępności, obsługa dialogów, sieć.
- **Odtwarzalne u nas.** Mamy `browser_*` (9 narzędzi, CDP). Brakuje snapshotu dostępności, diffu obrazu i audytu a11y (plan 0.7-A8).
- **Nasza przewaga.** Nasza przeglądarka jest częścią pętli z pamięcią i zgodami; Playwright to osobne narzędzie bez kontekstu projektu.

### 3.7 Browserbase MCP

- **Co robi.** Sześć narzędzi: `start`, `end`, `navigate`, `act`, `observe`, `extract`; chmurowe sesje, `https://mcp.browserbase.com/mcp` ([tools](https://docs.browserbase.com/integrations/mcp/tools)).
- **Czego nie robi.** Tylko chmura; brak pracy lokalnej.
- **Lepiej od nas.** Anty-bot, skalowanie sesji, gotowe „act/observe/extract".
- **Odtwarzalne u nas.** Nasz `browser_*` + `web_fetch` pokrywają 80% przypadków lokalnie.
- **Nasza przewaga.** Lokalnie, bez klucza i bez wysyłania danych strony do trzeciej firmy.

### 3.8 Context7

- **Co robi.** Dwa narzędzia: `resolve-library-id` i `query-docs` (plus preview `query-code`); aktualna dokumentacja bibliotek, `https://mcp.context7.com/mcp` ([repo](https://github.com/upstash/context7)).
- **Czego nie robi.** Nie uruchamia kodu w bibliotece; nie jest wyszukiwarką internetu.
- **Lepiej od nas.** Świeża dokumentacja tysięcy bibliotek bez indeksowania u nas.
- **Odtwarzalne u nas.** Nasz `rag_*` indeksuje workspace, ale nie dokumentację zewnętrzną — to luka (plan 0.8-B7).
- **Nasza przewaga.** RAG po *naszym* kodzie i pamięci; Context7 nie zna projektu użytkownika.

### 3.9 Supabase MCP i Postgres

- **Co robi.** Supabase: 20+ operacji (tabele, migracje, SQL, logi, advisors, Edge Functions), `https://mcp.supabase.com/mcp` z OAuth ([docs](https://supabase.com/docs/guides/ai-tools/mcp)). Postgres referencyjny: jedno narzędzie `query`, **zarchiwizowany** ([archiwum](https://github.com/modelcontextprotocol/servers-archived/tree/main/src/postgres)).
- **Czego nie robi.** Supabase nie jest uniwersalnym Postgresem; stary serwer Postgres nie jest granicą bezpieczeństwa — Datadog opisał obejście trybu read-only ([analiza](https://securitylabs.datadoghq.com/articles/mcp-vulnerability-case-study-SQL-injection-in-the-postgresql-mcp-server)).
- **Lepiej od nas.** Zarządzanie projektem Supabase i migracje w chmurze.
- **Odtwarzalne u nas.** Mamy `sqlite` i `http_request`; brakuje connectora Postgresa z prawdziwym read-only na poziomie roli DB.
- **Nasza przewaga.** Nasza SQLite jest lokalna i darmowa; baza w MCP to część jednego środowiska, nie osobna usługa.

### 3.10 Filesystem i Memory (referencyjne)

- **Co robi.** Filesystem: ~15 operacji na plikach w dozwolonych katalogach ([README](https://github.com/modelcontextprotocol/servers/blob/main/src/filesystem/README.md)). Memory: 9 operacji na grafie encji i relacji ([README](https://github.com/modelcontextprotocol/servers/blob/main/src/memory/README.md)).
- **Czego nie robi.** Filesystem nie wychodzi poza katalogi; Memory to prosty graf, nie baza wektorowa ani pamięć wielu użytkowników.
- **Lepiej od nas.** Prostota i zerowa konfiguracja.
- **Odtwarzalne u nas.** Już odtworzone i rozszerzone: `fs_*`, `memory_*`, `graph_*`, `knowledge_vault_*`.
- **Nasza przewaga.** Ranking, wersjonowanie, przypisanie autora, eksport/import, graf + RAG + skarbiec w jednym miejscu. Referencyjny Memory nie ma żadnego z tego.

**Wniosek z sekcji 3.** Serwery „jedna rzecz dobrze" są dobre i nie warto ich przepisywać. Wartość MCP-AIO to **orkiestracja nimi**: jeden ślad, jedna pamięć, jedna polityka, jeden rachunek. Dlatego mostki (`mcp_bridge_*`, już są) są strategią, a nie obejściem.

---

## 4. Warstwy kosztowe i obserwowalności

| Produkt | Co robi | Cena / wdrożenie | Czego nie robi |
| --- | --- | --- | --- |
| LiteLLM | brama do 100+ dostawców: routing, fallback, cache, klucze wirtualne, budżety | open source self-host; Enterprise na wycenę | nie jest pełnym środowiskiem ewaluacji ani zarządzania promptami |
| OpenRouter | hostowany router modeli i dostawców, wybór po cenie/opóźnieniu | hostowany, opłata 5.5% (business 8%) | brak self-hostu, brak trace'ingu aplikacji |
| Portkey | brama: routing warunkowy, fallback, cache prosty i semantyczny, budżety, logi | open source lub SaaS, Pro $49/mc | pełna suite ewaluacji nie potwierdzona |
| Helicone | obserwowalność + brama, cache, limity, prompty | Free, Pro $79/mc, Team $799/mc | suite ewaluacji nie potwierdzona |
| Langfuse | tracing, ewaluacje, datasety, prompty; brama w becie | Hobby free, Core $29/mc; self-host OSS | brama to beta, nie rdzeń produktu |
| Braintrust | ewaluacje, datasety, eksperymenty, scorery; brama z cache i fallbackiem | Starter free, Pro $249/mc | zaawansowany routing nie potwierdzony |
| LangSmith | tracing, ewaluacje, Prompt Hub, wdrożenia; brama LLM w becie | Developer free, Plus $39/stanowisko/mc | brama beta; self-host tylko Enterprise |
| Arize Phoenix | obserwowalność OTel, ewaluacje, datasety, eksperymenty | darmowy self-host, Phoenix Cloud | **nie jest bramą**: brak routingu, cache, budżetów |

### 4.1 LiteLLM

- **Co robi.** Wspólne API do 100+ dostawców, load balancing, fallbacki, retry, cache odpowiedzi, klucze wirtualne, budżety i limity tempa, eksport logów do obserwowalności ([gateway](https://docs.litellm.ai/docs/simple_proxy), [budżety](https://docs.litellm.ai/docs/proxy/rate_limits)).
- **Czego nie robi.** Sam w sobie nie jest środowiskiem ewaluacji ani zarządzania promptami.
- **Lepiej od nas.** Dojrzałość bramy: klucze wirtualne, limity per klucz, 100+ dostawców.
- **Odtwarzalne u nas.** Mamy router (`ai_provider_*`) i budżety (`roi_budget_guard`); brakuje cache odpowiedzi i fallbacku per żądanie (plan 0.9-C6).
- **Nasza przewaga.** U nas koszt jest przypisany do **zadania i agenta**, nie do klucza API. LiteLLM nie wie, co agent robił.

### 4.2 OpenRouter

- **Co robi.** Hostowany router: automatyczny wybór dostawcy po cenie/opóźnieniu/niezawodności, limity wydatków, cache promptów ([routing](https://openrouter.ai/docs/features/model-routing)).
- **Czego nie robi.** Brak potwierdzonego self-hostu i brak trace'ingu aplikacji ([cennik](https://openrouter.ai/pricing?show=all)).
- **Lepiej od nas.** Jeden klucz do wielu modeli i realne ceny rynkowe.
- **Odtwarzalne u nas.** Już jesteśmy klientem OpenRouter (`OPENROUTER_API_KEY`). Możemy dodać porównywanie cen modeli w `cost_predictor_*`.
- **Nasza przewaga.** My decydujemy *na podstawie własnych pomiarów sukcesu*, nie tylko ceny z cennika.

### 4.3 Portkey

- **Co robi.** Brama: routing warunkowy, fallback, load balancing, cache prosty i semantyczny, budżety, logi i trace, szablony promptów ([gateway](https://docs.portkey.ai/docs/product/ai-gateway)).
- **Czego nie robi.** Pełna suite ewaluacji nie potwierdzona ([porównanie](https://docs.portkey.ai/docs/product/product-feature-comparison)).
- **Lepiej od nas.** Cache semantyczny w bramie i gotowe polityki per zespół.
- **Odtwarzalne u nas.** `roi_cache_*` już jest; brakuje semantycznego dopasowania i TTL per zadanie.
- **Nasza przewaga.** Polityka u nas wiąże się z narzędziami i zgodami, nie tylko z ruchem HTTP.

### 4.4 Helicone

- **Co robi.** Obserwowalność + brama: routing, fallback, cache, limity, wersjonowanie promptów ([gateway](https://docs.helicone.ai/gateway/overview)).
- **Czego nie robi.** Ewaluacje nie potwierdzone; produkt przechodzi zmianę właściciela ([cennik](https://www.helicone.ai/pricing)).
- **Lepiej od nas.** Gotowe dashboardy kosztu per klucz i użytkownik.
- **Odtwarzalne u nas.** Nasza konsola już ma atrybucję kosztów; brakuje wykresów per model i per connector.
- **Nasza przewaga.** Koszt w kontekście pracy (testy, deploy), nie tylko tokenów.

### 4.5 Langfuse

- **Co robi.** Tracing, ewaluacje, datasety, zarządzanie promptami; brama AI w becie z budżetami ([platforma](https://langfuse.com/), [brama](https://langfuse.com/docs/gateway/overview)).
- **Czego nie robi.** Brama jest nowa; rdzeń to obserwowalność.
- **Lepiej od nas.** Dojrzałe UI trace'ów, scoring i porównywanie eksperymentów.
- **Odtwarzalne u nas.** Mamy `trace_*`, `reflection_*`, `eval_suite_*`; brakuje porównywania eksperymentów w jednym widoku (plan 0.9-C5).
- **Nasza przewaga.** U nas trace jest jednocześnie wejściem do akcji (rollback, patch, blokada), nie tylko obrazkiem.

### 4.6 Braintrust

- **Co robi.** Ewaluacje, datasety, eksperymenty, scorery; brama z cache i fallbackiem ([observe](https://www.braintrust.dev/docs/observe)).
- **Czego nie robi.** Zaawansowany routing nie potwierdzony ([cennik](https://www.braintrust.dev/pricing)).
- **Lepiej od nas.** Dyscyplina eksperymentów: dataset, scorer, porównanie wersji.
- **Odtwarzalne u nas.** `eval_suite_*` + `skills_eval_benchmark_suite` już istnieją; brakuje reguły promocji opartej na statystyce (plan 0.9-C3).
- **Nasza przewaga.** Nasze ewaluacje dotyczą **narzędzi i skilli**, nie tylko promptu — a to jest to, co naprawdę zawodzi.

### 4.7 LangSmith

- **Co robi.** Tracing, ewaluacje online/offline, Prompt Hub, wdrożenia; brama LLM w becie ([observability](https://docs.langchain.com/langsmith/observability)).
- **Czego nie robi.** Brama beta i opcjonalna; self-host tylko Enterprise ([plany](https://docs.langchain.com/langsmith/pricing-plans)).
- **Lepiej od nas.** Integracja z ekosystemem LangChain i gotowe scorery.
- **Odtwarzalne u nas.** Nie warto wiązać się z jednym frameworkiem; nasze trace są niezależne od modelu.
- **Nasza przewaga.** Nie wymagamy frameworka. To jest przewaga dla użytkownika, który nie chce przepisywać aplikacji.

### 4.8 Arize Phoenix

- **Co robi.** Otwarta obserwowalność OTel, ewaluacje, datasety, eksperymenty ([Phoenix](https://arize.com/docs/phoenix)).
- **Czego nie robi.** **Nie jest bramą** — brak routingu, cache i budżetów.
- **Lepiej od nas.** Standard OTel i dojrzałe UI analizy.
- **Odtwarzalne u nas.** Eksport naszych trace'ów do OTLP (plan 0.9-C1) — tanie i wartościowe.
- **Nasza przewaga.** U nas obserwowalność jest wbudowana w pętlę; Phoenix wymaga osobnego wdrożenia i klienta.

**Wniosek z sekcji 4.** Rynek dzieli się na dwie rodziny: **bramy** (LiteLLM, OpenRouter, Portkey, Helicone) i **obserwowalność** (Langfuse, Braintrust, LangSmith, Phoenix). Nikt nie robi obu rzeczy naraz z pełną jakością. My mamy oba zalążki w jednym procesie — to jest nasza najtańsza przewaga do wykorzystania.

---

## 5. Rejestry i dystrybucja MCP

| Kanał | Co to jest | Jak publikować | Rozmiar (dzień sprawdzenia) | Ograniczenia |
| --- | --- | --- | --- | --- |
| Oficjalny MCP Registry | rejestr metadanych + API wyszukiwania | `server.json` + `mcp-publisher` | brak potwierdzonej liczby | preview, wersje niezmienne, tylko publiczne serwery |
| Smithery | katalog + hosting URL | submit przez `smithery.ai/new` | 215 widoczne / „27 365+" na stronie głównej | tylko Streamable HTTP, OAuth; ogłoszenie o wyłączeniu proxy |
| Glama | duży katalog z filtrami | „Add Server" | 141 755 (2026-12-11) | brak jasnych zasad weryfikacji własności |
| mcp.so | katalog społecznościowy | repo lub URL | 21 159 (2026-12-10) | płatny wpis $39 z badge „verified" |
| npm | hosting pakietów, nie katalog MCP | `npm publish` + `mcpName` | nie dotyczy | sam publish nie rejestruje w rejestrze |
| Docker MCP Catalog | kuratorowany katalog obrazów | PR do `docker/mcp-registry` | 300+ serwerów | beta, kuratorowany |
| GitHub Actions | automatyzacja wydania | OIDC + `mcp-publisher` | nie dotyczy | wymaga konfiguracji workflow |

### 5.1 Oficjalny MCP Registry

- **Co robi.** Rejestr metadanych i API wyszukiwania; publikacja przez `server.json` i `mcp-publisher`; logowanie GitHub daje namespace `io.github.<user>/*`, domena daje reverse-DNS ([publishing](https://modelcontextprotocol.io/registry/quickstart), [auth](https://modelcontextprotocol.io/registry/authentication)).
- **Czego nie robi.** Nie hostuje kodu; tylko publiczne serwery i publiczny npm.
- **Lepiej od nas.** Oficjalna rozpoznawalność i wyszukiwanie w klientach.
- **Odtwarzalne u nas.** Mamy `server.json`-owe odpowiedniki w `docs/releasing.md`; brakuje wpisu i namespace proof.
- **Nasza przewaga.** Rejestr to katalog; wartość produktu jest po instalacji.

### 5.2 Smithery

- **Co robi.** Katalog z publikacją dla hostowanych URL i lokalnych bundle'i MCPB; skanuje metadane ([publish](https://smithery.ai/docs/build/publish)).
- **Czego nie robi.** Brak jasnego procesu dowodu własności w publicznych instrukcjach; serwery wymagające auth muszą mieć OAuth.
- **Lepiej od nas.** Ruch i widoczność wśród osób szukających serwerów.
- **Odtwarzalne u nas.** Nasz `/mcp` jest Streamable HTTP, więc technicznie gotowy.
- **Nasza przewaga.** Nasz serwer działa też lokalnie bez żadnej chmury — Smithery tego nie pokaże.

### 5.3 Glama

- **Co robi.** Duży katalog z filtrami po języku, hostingu, użyciu ([katalog](https://glama.ai/mcp/servers)).
- **Czego nie robi.** Nie potwierdza, że wpis jest utrzymywany i bezpieczny.
- **Lepiej od nas.** Skala (141 tys. wpisów) i wyszukiwanie.
- **Odtwarzalne u nas.** Wpis + dobre README z instalacją jedną komendą.
- **Nasza przewaga.** W tłumie 141 tys. serwerów wygrywa ten, kto ma dowód działania (555 testów), a nie opis.

### 5.4 mcp.so

- **Co robi.** Katalog społecznościowy, zgłoszenie repo lub URL ([submit](https://mcp.so/submit?type=server)).
- **Czego nie robi.** Nie weryfikuje własności; płatny wpis daje badge „verified", co jest funkcją katalogu, nie audytu.
- **Lepiej od nas.** Szybki ruch przy niskim koszcie.
- **Odtwarzalne u nas.** Zgłoszenie w 10 minut.
- **Nasza przewaga.** Nasza weryfikacja jest w repozytorium, nie w badge'u.

### 5.5 npm

- **Co robi.** Hosting pakietów; dla rejestru MCP wymagane `mcpName` w `package.json` zgodne z nazwą w rejestrze ([package types](https://modelcontextprotocol.io/registry/package-types)).
- **Czego nie robi.** Publikacja w npm **nie** rejestruje serwera w żadnym katalogu.
- **Lepiej od nas.** Nic — my mamy już wszystko przygotowane poza tokenem.
- **Odtwarzalne u nas.** `npm publish` + `mcpName`. Blokada to brak `NPM_TOKEN`.
- **Nasza przewaga.** Instalacja `npx` bez klona repozytorium to warunek wejścia; mamy go w `docs/releasing.md`.

### 5.6 Docker MCP Catalog, GitHub Actions

- **Co robi.** Docker: kuratorowany katalog obrazów, Toolkit do uruchamiania w izolacji, 300+ serwerów, wymagany PR ([catalog](https://docs.docker.com/ai/mcp-catalog-and-toolkit/catalog)). GitHub Actions: oficjalny przepis na wydanie z OIDC ([workflow](https://modelcontextprotocol.io/registry/github-actions)).
- **Czego nie robi.** Docker nie przyjmuje każdego zgłoszenia; Actions to przepis, nie usługa.
- **Lepiej od nas.** Zasięg Docker Desktop i CI.
- **Odtwarzalne u nas.** Obraz OCI z `AGENT_ENV_HOME` jako wolumenem (plan 0.8-B5) i workflow wydania.
- **Nasza przewaga.** Nasz obraz może nieść dashboard, czego większość serwerów w katalogu nie ma.

---

## 6. Trzy wnioski

1. **Rynek klientów jest zamknięty, rynek „środowiska" jest otwarty.** Claude Code, Codex, Cursor, Cline, Windsurf, Copilot i Gemini CLI są klientami MCP. Żaden nie ma trwałej pamięci, atrybucji kosztu do zadania, audytu między sesjami i polityk. To jest nasze miejsce i nie trzeba z nim konkurować.
2. **Serwery „jedna rzecz dobrze" są surowcem, nie rywalem.** GitHub, Linear, Notion, Slack, Sentry, Playwright, Context7, Supabase i referencyjne filesystem/memory robią swoje dobrze, ale każde z osobna. Wartość all-in-one to jeden ślad, jedna pamięć, jedna polityka i jeden rachunek nad nimi — czyli mostek i orkiestracja, nie kolejny serwer.
3. **Koszt i uczenie to jedyne dwie rzeczy, których nikt nie łączy.** Bramy (LiteLLM, OpenRouter, Portkey, Helicone) liczą ruch; platformy (Langfuse, Braintrust, LangSmith, Phoenix) liczą jakość; nikt nie zamyka pętli „zmierzono jakość → wybrano tańszą drogę → sprawdzono, że nie spadła". My mamy oba kawałki w jednym procesie i to jest najtańsza przewaga do zbudowania.

Czego **nie** z researchu nie da się wywnioskować: czy użytkownicy zapłacą za „all in one". To pytanie do właściciela, nie do dokumentacji. Plan w `all-in-one-plan.md` zakłada, że miarą jest **odsetek zadań wykonanych bez wyjścia z MCP**, a nie liczba funkcji.
