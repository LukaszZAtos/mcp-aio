# Plan rozwoju MCP-AIO — etap po rundzie 22 (grudzień 2026)

**Data:** 2026-12-18 (R207)
**Punkt wyjścia:** `0ee55f4f` na `main` — R202–R206 domknęły w rundzie 22 wszystkie luki L1–L7 (L4 w R205, `console/docs/proof/r205-append-logs.md`). Wersja 0.1.72, 382 narzędzia w 53 grupach, 88 suit, 7 profili, 6 języków konsoli i strony, 8 motywów. `/api/health` na żywo zwraca 0.1.72, strona główna i konsola działają.
**Zakres:** świeży research (MCP 2026-07-28, rozszerzenia, rejestr, release'y hostów, gatewaye, bezpieczeństwo 2026), stan produktu w repo i na żywo oraz duży plan na kolejny etap. To wyłącznie dokument: bez zmian kodu, testów, strony, progów i bez publikacji.

## Podsumowanie

Runda 22 zamknęła bezpieczeństwo tras (`admin` na agregatach i konfiguracji operatora), limity odczytów i higienę logów. Nowy research wskazuje **7 głównych luk i szans: 3 × P1, 3 × P2, 1 × P3**. Największa wartość leży w trzech miejscach: **zero-config dla wszystkich 14 hostów** (8 z 14 hostów ma w macierzy `unknown`), **kontrola kosztu per token** (raport z R199 jest, brak twardych budżetów i trwałych limitów per token) oraz **dystrybucja** (pakiet npm i wpis w rejestrze MCP czekają na decyzję). Potem: agent panel w konsoli, zdarzenia Events dla zgód OOB i zadań, MCP Apps i File Uploads oraz integralność auto-update.

| # | Luka / szansa | Wartość | Koszt | Ryzyko | Priorytet | Kolejność | Decyzja |
| --- | --- | --- | --- | --- | --- | --- | --- |
| G1 | Macierz hostów: 8 z 14 hostów ma `unknown` (zero-config na wszystkich hostach) | mniej błędnych konfiguracji, mniej pytań do supportu | M | niskie | **P1** | 1 | nie |
| G2 | Budżety i trwałe limity per token (F1 + F5; raport R199 jest, egzekwowania brak) | bezpośrednia oszczędność kosztu i ochrona przed pętlą jednego hosta | M/L | średnie | **P1** | 2 | tak (część) |
| G3 | Dystrybucja: npm, rejestr MCP, AI Catalog (wpis przygotowany, ale niepublikowany) | instalacja `npx`, odkrywalność w rejestrze z 87 938 serwerami | S/M | niskie/średnie | **P1** | 3 | tak |
| G4 | Agent panel w konsoli: jeden widok na token/host (koszt, budżet, zgody, zadania, błędy) | profesjonalny UI dla wielu hostów, widoczny koszt | M | niskie | **P2** | 4 | nie |
| G5 | Zdarzenia Events dla zgód OOB i zadań (F3) | human-in-the-loop bez pollingu | M | średnie | **P2** | 5 | tak |
| G6 | MCP Apps (więcej widoków) i File Uploads/Downloads (F4) | tańsze pliki i zgodność z hostami; Apps jako stały standard | S/M + L | niskie / wysokie | **P2** | 6 | tak (F4) |
| G7 | Integralność wydań i auto-update (podpis, suma, tagi wydań) | zaufanie do samo-aktualizacji i łańcucha dostaw | M | średnie | **P3** | 7 | tak |

Kolejność rekomendowana: **G1 → G2 → G4** (bez decyzji), równolegle przygotować **G3 → G5 → G6 → G7** po decyzjach.

## Co sprawdziłem (dostęp 2026-12-18)

### Repo i produkt

- **Runda 22 domknięta.** R202 (`acfb0c3f`, L1), R203 (`55818d53`, L2), R204 (`e1986b78`, L3), R205 (`0ee55f4f`, L4), R206 (`b78036a1`, L5–L7) są na `main`. Podsumowanie i statusy w `console/docs/research/round22-2026-12.md`; proofy `console/docs/proof/r202-aggregate-routes.md`, `console/docs/proof/r203-operator-config-routes.md`, `console/docs/proof/r204-bounded-reads.md`, `console/docs/proof/r205-append-logs.md`, `console/docs/proof/r206-l5-l6-l7.md`.
- **Dzienniki append-only (L4):** R205 dodał wspólny `appendJsonlLine` (`console/agent-env-mcp-server/src/lib/append-log.ts`) z blokadą `withLock` z `console/agent-env-mcp-server/src/lib/lock.ts`, limitem rozmiaru i rotacją najstarszych linii w `budgets`, `consents`, `routing`, `outcomes` i `grounded-reflections`.
- **Koszty i limity:** R199 daje raport kosztu per token (`console/docs/proof/r199-cost-attribution.md`). Budżet tokenów działa per wywołanie i per sesja (`console/agent-env-mcp-server/src/lib/token-budget.ts`), a limit tempa to token bucket w pamięci procesu per token i per narzędzie (`console/agent-env-mcp-server/src/lib/tool-rate-limit.ts`). Brak trwałego budżetu per token (tokeny albo USD na okres), brak stanu w `_meta` dla tokenu i brak przetrwania restartu dla limitera.
- **Gateway i Code Mode:** profil `gateway` ma pięć meta-narzędzi, w tym `code_mode_exec` (`console/agent-env-mcp-server/src/tools/gateway.ts`): piaskownica `node:vm`, zero-I/O, limit kodu 24 000 znaków, 8 s domyślnie (maks. 15 s) i 12 wywołań `mcp.call` (maks. 20). To fundament pod programmatic tool calling; brak pomiaru oszczędności Code Mode wobec `gateway` i `full`.
- **Hosty:** `console/docs/host-matrix.md` z 2026-12-18 ma wiersze z `unknown` dla 8 z 14 hostów (Claude Desktop, Goose, Hermes, Windsurf, Gemini CLI, Copilot CLI, Zed, Continue). Kopie `console/agent-env-mcp-server/src/lib/host-matrix.ts` i `agent-env-mcp-server/src/lib/host-matrix.ts` są zgodne (test z R206).
- **Events:** sześć typów zdarzeń (`feedback.created`, `task.finished`, `artifact.created`, `artifact.deleted`, `file.changed`, `skill.promoted`) w `console/docs/events.md`; brak zdarzeń zgód OOB i brak przejść statusów zadania (`working`, `input_required`, `completed`, `failed`, `cancelled`).
- **MCP Apps:** trzy narzędzia read-only z widokiem `ui://` (`mcp_apps_status`, `mcp_apps_diff`, `mcp_apps_budget`) w `console/docs/mcp-apps.md`; rozszerzenie `io.modelcontextprotocol/ui` jest stabilne.
- **File transfers:** brak obsługi `io.modelcontextprotocol/files`; uploady w serwerze to własne narzędzia i artefakty, nie draft MCP.
- **Dystrybucja:** `agent-env-mcp-server/server.json` deklaruje zdalny remote `https://your-server.example/mcp?profile=gateway`; wg `console/docs/discovery.md` katalog rejestru pokaże kartę Server Card dopiero po publikacji wpisu. Wersje pakietów: `console/package.json` 0.1.72, `agent-env-mcp-server/package.json` 0.2.0. Publikacja npm i rejestru nie jest zrobiona.
- **Auto-update:** `console/docs/auto-update.md` — pobiera tarball `main` po HTTPS, buduje, testuje zdrowie i przełącza `current`; brak podpisu i przypiętej sumy wydania, brak tagów wydań w tym procesie.
- **Płatności:** `console/docs/paid-tools.md` — preflight cen, limity, jednorazowa zgoda i `payment_required` bez portfela i automatycznej płatności. To stan docelowy do decyzji o rozliczeniach.
- **Na żywo:** `https://your-server.example/api/health` → `{"ok":true,"name":"io.github.LukaszZAtos/agent-env","version":"0.1.72",...}`; strona `https://mcp-aio.freebuff.site/` odpowiada i pokazuje te same liczby (382 narzędzia, `gateway` 2 443 tokeny).

### Protokół, hosty, rynek i bezpieczeństwo (research)

- **Specyfikacja i cykl:** MCP 2026-07-28; następna specyfikacja wg SEP-3398 to 2027-03-30. **Tasks** (SEP-2663) Beta, SEP-3570 przenosi je do core z celem wrzesień 2027. **Events** (SEP-3415) Final/Beta: poll, push, webhook. **Skills** (SEP-2640) Beta. **Apps** (SEP-1865) Stable. **OAuth Client Credentials** i **Enterprise-Managed Authorization** Stable. **File Uploads and Downloads** (draft 2026-11-10, `io.modelcontextprotocol/files`) eksperymentalny; Claude ma go w becie.
- **Hosty (grudzień 2026):** Claude Code 2.1.351 (MCP Tasks w forkach i subagentach, Skills na Bedrock/Vertex/Fedory, Events w becie), Codex CLI 0.178.0, Gemini CLI 0.74.0, Goose 1.63.0, Kiro CLI 3.10.3, Cursor 3.x (MCP Apps). Macierz klientów MCP: Apps pełne wsparcie u 14 z 41 klientów, Tasks u 3 z 46 (+3 częściowo), Events u 5 klientów (ChatGPT webhook, opencode push, LobeHub, Hermes, OpenClaw — żaden nie używa poll).
- **Rynek:** gatewaye (IBM ContextForge, Bifrost, Docker MCP Gateway, agentgateway, ToolHive, Obot, MintMCP, Speakeasy, Runlayer, Willow, Cloudflare) mają RBAC, per-user OAuth i polityki per narzędzie. MCP-AIO wygrywa szerokością (całe środowisko pracy agenta: pamięć, skille, pliki, piaskownica, przeglądarka, RAG, orkiestracja, koszty, konsola). Słabe strony wobec gatewayów: dystrybucja, twarde budżety/limity i widoczność per host w konsoli.
- **Bezpieczeństwo 2026:** ok. 87 938 serwerów w rejestrze MCP (10 grudnia 2026), 39% zdalnych serwerów bez uwierzytelnienia, 910 żywych repozytoriów z trojanizowanym loaderem MCP (4 grudnia 2026), 18,5% przesłanych skilli oznaczonych jako złośliwe; 776 advisory MCP do września 2026. Nasze mocne strony (zakresy tokenów, zgody, granica niezaufanej treści, SSRF, redakcja) trzeba pokazywać w dokumentacji i wydaniach.

## Luki i szanse

### G1 — Zero-config na wszystkich 14 hostach (macierz ma `unknown`)

**Priorytet: P1. Koszt: M. Ryzyko: niskie. Decyzja: nie.**

**Dowód (dostęp 2026-12-18):** `console/docs/host-matrix.md` — `unknown` w wierszach Claude Desktop, Goose, Hermes, Windsurf, Gemini CLI, Copilot CLI, Zed i Continue (min. wersja, weryfikacja albo całe rozszerzenia). Release'y hostów z grudnia: Gemini CLI 0.74.0, Goose 1.63.0, Copilot CLI 1.0.128, Claude Code 2.1.347–2.1.351, Codex 0.178.0. Kod: `console/agent-env-mcp-server/src/lib/host-matrix.ts`, kopia `agent-env-mcp-server/src/lib/host-matrix.ts`, `doctor --host --json` i `setup --host`.

**Wpływ:** Obietnica „zero konfiguracji dla wielu hostów" nie działa, gdy `doctor --host gemini-cli` czy `setup --host zed` nie ma zweryfikowanych wersji ani wsparcia rozszerzeń. Użytkownik nie wie, czy włączyć `AGENT_ENV_OAUTH_CLIENT_CREDENTIALS_ENABLED`, czy wybrać erę `legacy` i czy Tasks/Skills/Apps działają.

**Propozycja:** Dla każdego z 8 hostów ustalić: wersję minimalną i sprawdzoną, wsparcie Apps/CC/EMA/Skills/Tasks/Events (albo jawne `no`), domyślną erę protokołu i znane błędy — na podstawie release'ów, macierzy klientów MCP i dokumentacji hosta; wpisać do obu kopii macierzy (albo jednej przy okazji L6), zaktualizować `console/docs/host-matrix.md` i `console/docs/hosts/*.md`, dodać test zgodności i sprawdzić `doctor`/`setup`.

**Ryzyko:** Niskie: dane i dokumentacja. Trzeba nie zgadywać: brak źródła = `unknown` z jawnym powodem, nie fałszywe `yes`.

**Kryteria akceptacji:** Każdy z 14 hostów ma w macierzy wersję (albo `unknown` z powodem) i pełny wiersz rozszerzeń; `console/docs/host-matrix.md` i `console/docs/hosts/` zgodne z kodem; `doctor --host <id> --json` zwraca ten sam wiersz; test porównuje kopie; 382 narzędzia w 53 grupach, 88 suit, 7 profili bez zmian.

### G2 — Budżety i trwałe limity per token (F1 + F5)

**Priorytet: P1. Koszt: M/L. Ryzyko: średnie. Decyzja: tak (część).**

**Dowód (dostęp 2026-12-18):** Raport kosztu per token: R199 i `console/docs/proof/r199-cost-attribution.md` (`byToken`/`byTokenScope` w `token_savings_report` i `/api/costs`). Budżet tokenów: `console/agent-env-mcp-server/src/lib/token-budget.ts` — per wywołanie (25 000) i per sesja (2 000 000), nie per token. Limit tempa: `console/agent-env-mcp-server/src/lib/tool-rate-limit.ts` — bucket w pamięci procesu, domyślnie 600 burst i 1 200/min na token, 300/min na narzędzie; znika po restarcie i nie ma budżetu kwotowego. Trasy kosztów: `console/server.ts` (`/api/costs`); widok `console/src/views/CostsView.tsx`.

**Wpływ:** Agent w pętli (błąd hosta, ponowienia, zbyt szeroki profil) potrafi spalić budżet bez ostrzeżenia; operator widzi koszt dopiero po fakcie. „Optymalizuje koszty" dla wielu hostów wymaga twardego limitu per token i widocznego zużycia.

**Propozycja (wariant bezpieczny, bez zmiany ról):** Opcjonalny budżet per token w `tokens.json` (albo osobny plik), z okresem (dzień/tydzień/miesiąc), limitem tokenów i kwoty USD oraz progiem ostrzeżenia; egzekwowanie w `/mcp` i bramce przed wywołaniem, z `TOKEN_BUDGET_EXCEEDED`, `Retry-After` i stanem w `_meta`; limiter tempa dzielony z trwałym licznikiem okresu; operator (sesja) zawsze bez limitu; domyślnie tylko raport (zero-config). Panel kosztów pokazuje budżet, zużycie i pozostałą kwotę per token. Trwałość: liczniki per okno w stanie z blokadą (wzorzec `console/agent-env-mcp-server/src/lib/lock.ts`).

**Ryzyko:** Średnie: fałszywe blokady przy zbyt niskim limicie, koszt agregacji, kompatybilność starych trace'ów bez `tokenId`, wyścig dwóch procesów. Domyślnie włączony tylko raport; limity tylko po skonfigurowaniu.

**Kryteria akceptacji:** Token po przekroczeniu budżetu dostaje kontrolowany błąd z kodem, `Retry-After` i hintem; drugi token i operator działają; licznik przeżywa restart; wpisy bez `tokenId` nie są przypisywane tokenowi; test dwóch tokenów; dokumentacja w `console/docs/operator-runbook.md`; 382 narzędzia w 53 grupach, 88 suit, 7 profili bez zmian.

**Zależność od decyzji D1:** czy token `traces:read` widzi własny budżet i własne koszty, a konfiguracja budżetu jest tylko dla `admin`. Wariant bezpieczny (konfiguracja i widok per token tylko dla `admin`) można zrobić od razu.

### G3 — Dystrybucja: npm, rejestr MCP, AI Catalog

**Priorytet: P1. Koszt: S/M. Ryzyko: niskie/średnie. Decyzja: tak.**

**Dowód (dostęp 2026-12-18):** `console/docs/discovery.md` — rejestr pokaże Server Card dopiero po publikacji wpisu z `agent-env-mcp-server/server.json`; `agent-env-mcp-server/docs/releasing.md`; wersje: `console/package.json` 0.1.72 i `agent-env-mcp-server/package.json` 0.2.0; rejestr MCP ma ok. 87 938 serwerów (10 grudnia 2026), więc brak wpisu oznacza brak odkrywalności. Na żywo health check działa (`https://your-server.example/api/health`), więc produkt jest gotowy do instalacji jednym zdaniem.

**Wpływ:** Największa dźwignia dla „najlepszy all-in-one MCP": `npx agent-env-mcp-server` i wpis w rejestrze dają instalację bez klonowania repo i widoczność tam, gdzie szukają użytkownicy. Dziś instalacja to git clone albo Docker.

**Propozycja:** Uzgodnić politykę wersji (wersja pakietu i konsoli albo relacja), przygotować i wykonać publikację npm (po decyzji D4), opublikować wpis `server.json` w rejestrze MCP i sprawdzić AI Catalog (`/server-card`, `/.well-known/ai-catalog.json`), dodać sekcję „install w 1 linii" w `README.md` i `agent-env-mcp-server/README.md`, sprawdzić `verify:registry` i CI. Bez tagów i `npm publish` przed decyzją.

**Ryzyko:** Niskie/średnie: publikacja jest nieodwracalna w sensie wersji (nie da się nadpisać tej samej wersji w npm), rejestr jest w preview i może resetować dane. Potrzebny klucz npm w sekretach i decyzja Lukasza.

**Kryteria akceptacji:** `agent-env-mcp-server` instalowalny z npm i uruchamialny przez `npx`; wpis w rejestrze widoczny z remote `gateway`; karta w katalogu rejestru zgodna z `https://your-server.example/server-card`; README z jedną komendą instalacji; `verify:registry` i `verify:docs` exit 0; brak tagów bez decyzji.

### G4 — Agent panel w konsoli (jeden widok na token/host)

**Priorytet: P2. Koszt: M. Ryzyko: niskie. Decyzja: nie.**

**Dowód (dostęp 2026-12-18):** Konsola ma ponad 50 widoków (`console/src/views/`), w tym osobne `console/src/views/CostsView.tsx`, `console/src/views/ApprovalsPoliciesView.tsx`, `console/src/views/McpFleetOverviewView.tsx`, `console/src/views/AgentHealthView.tsx`, `console/src/views/DeliveriesView.tsx`; dane o tokenach, kosztach per token (R199), zgodach OOB, zadaniach i strumieniach są rozproszone. Brak jednego widoku „agent panel" dla tokenu/hosta.

**Wpływ:** Przy wielu hostach (Claude Code, Cursor, VS Code, Codex, Kiro, Gemini CLI) operator potrzebuje jednego ekranu: który host/token jest podłączony, ile wydał, ile mu zostało (po G2), jakie zgody czekają, jakie zadania i strumienie działają, jakie są ostatnie błędy i jak włączyć/wyłączyć host. To czyni obietnicę „profesjonalne UI" i „wiele hostów" widoczną.

**Propozycja:** Nowy widok `AgentPanelView` (albo rozszerzenie `OverviewView`) z wyborem tokenu/hosta: karta tożsamości (nazwa, rola, zakresy, profil, ostatnia aktywność), zużycie i budżet (R199, po G2), oczekujące zgody OOB z akcją, aktywne zadania i strumienie Events, ostatnie błędy z kodem, przycisk „skopiuj konfigurację hosta" (z `console/docs/hosts/`) i „utwórz/odwól token". Tylko dla `admin`; dane z istniejących tras (bez nowych narzędzi MCP); teksty przez klucze i18n w 6 językach; 8 motywów; dostępność klawiaturowa.

**Ryzyko:** Niskie: tylko odczyt i istniejące akcje; nie ujawniać surowych tokenów ani sekretów; przestrzegać `requireAdminScope`.

**Kryteria akceptacji:** Widok działa dla admina, token bez `admin` dostaje 403 na trasach; pokazuje wyłącznie dane widoczne dla operatora; 0 naruszeń axe i 0 overflow na 1024/1440/391 px w 6 językach; brak nowych narzędzi (382 narzędzia w 53 grupach, 88 suit); proof w `console/docs/proof/`.

### G5 — Zdarzenia Events dla zgód OOB i zadań (F3)

**Priorytet: P2. Koszt: M. Ryzyko: średnie. Decyzja: tak (D1).**

**Dowód (dostęp 2026-12-18):** `console/docs/events.md` — sześć typów zdarzeń, w tym `task.finished`; brak źródeł zgód OOB i brak przejść `input_required`/`working`/`failed` w trakcie zadania. Zgody OOB i zadania są dziś sprawdzane pollingiem (`tasks/get`, trasy zgód). Macierz klientów: Events ma 5 klientów (ChatGPT webhook, opencode push, LobeHub, Hermes, OpenClaw), Tasks 3 pełne + 3 częściowo (Claude Code, VS Code, Claude app); Tasks i Events są w becie.

**Wpływ:** Human-in-the-loop („agent czeka na zgodę operatora") bez pętli pollingu i bez marnowania tokenów na sprawdzanie statusu; host może zareagować na zdarzenie webhookiem albo push. To także oszczędność kosztu, bo polling to wywołania narzędzi.

**Propozycja:** Dodać typy zdarzeń z istniejących magazynów: `approval.requested`, `approval.decided`, `approval.expired`, `approval.consumed` oraz `task.working`, `task.input_required` (albo jedno `task.status_changed` z polem statusu), obok istniejącego `task.finished`. Izolacja właściciel/operator jak w Events; dane tylko triage (id, typ, narzędzie, status, czas), bez treści argumentów i pytań; respektować limity TTL, cap, rate limit i SSRF webhooków; test izolacji dwóch tokenów i braku podwójnej dostawy.

**Ryzyko:** Średnie: wyciek szczegółów zgód w webhooku, wolumen i pętle zdarzeń. Domyślnie webhooki pozostają wyłączone (`AGENT_ENV_EVENTS_WEBHOOK_ENABLED`), poll i stream bez zmian.

**Kryteria akceptacji:** Zdarzenia zgód i zadań widoczne tylko właścicielowi/operatorowi; brak treści zgód i argumentów w zdarzeniu; test izolacji dwóch tokenów; brak pętli i podwójnej dostawy; dokumentacja w `console/docs/events.md`; 382 narzędzia w 53 grupach, 88 suit, 7 profili bez zmian.

**Zależność od decyzji D1:** kto widzi zdarzenia zgód i zadań innego tokenu (tylko operator czy także token z pewnym zakresem).

### G6 — MCP Apps (więcej widoków) i File Uploads/Downloads (F4)

**Priorytet: P2. Koszt: S/M (Apps) + L (pliki). Ryzyko: niskie (Apps) / wysokie (pliki). Decyzja: tak dla F4.**

**Dowód (dostęp 2026-12-18):** `console/docs/mcp-apps.md` — trzy narzędzia z widokiem (`mcp_apps_status`, `mcp_apps_diff`, `mcp_apps_budget`), stały standard `io.modelcontextprotocol/ui` (SEP-1865). Macierz klientów: Apps pełne wsparcie u 14 z 41 klientów (m.in. VS Code, Claude app, Copilot app, Cursor). File transfers: draft `io.modelcontextprotocol/files` z 2026-11-10 jest eksperymentalny; Claude ma go w becie; brak obsługi w serwerze.

**Wpływ:** Apps dają operatorowi i agentowi interaktywny widok bez budowania osobnego UI; nowe widoki dla kosztu per token, zgód OOB i sesji zadań są tanie, bo wzorzec i testy już są. File transfers usuwają ~33% narzutu base64 na dużych plikach i otwierają zgodność z hostami, ale draft może się zmienić.

**Propozycja:** (a) dodać widoki MCP Apps dla kosztu per token i oczekujących zgód (read-only, ten sam fallback text + `structuredContent`, pełny przełącznik `AGENT_ENV_MCP_APPS=off`); (b) F4 dopiero po ustabilizowaniu draftu i decyzji Lukasza: feature flag domyślnie off, upload/download bez base64, limity rozmiaru i path jail, pomiar tokenów, test roundtrip z hostem. Nie dodawać nowych narzędzi MCP; widoki podpinamy pod istniejące narzędzia albo nowe tylko po decyzji o liczniku narzędzi.

**Ryzyko:** Niskie dla Apps (dodatek, nie wymóg); wysokie dla plików (zmiana draftu, streaming, bezpieczeństwo ścieżek, rozmiary).

**Kryteria akceptacji:** Apps: nowe widoki z testami fallbacku i `ui://` (bez CDN, CSP, `prefers-reduced-motion`), `AGENT_ENV_MCP_APPS=off` działa, brak nowych narzędzi bez decyzji. Pliki: feature flag off domyślnie; upload i download bez base64; limity i sandbox; roundtrip z hostem; pomiar tokenów; 382 narzędzia w 53 grupach, 88 suit, 7 profili bez zmian.

### G7 — Integralność wydań i auto-update (podpis, suma, tagi)

**Priorytet: P3. Koszt: M. Ryzyko: średnie. Decyzja: tak.**

**Dowód (dostęp 2026-12-18):** `console/docs/auto-update.md` — cykl pobiera tarball `main` po HTTPS, buduje i uruchamia test zdrowia, potem przełącza `current`; brak podpisu manifestu i brak sumy SHA-256 porównywanej z niezależnym źródłem; brak tagów wydań w tym procesie. `console/docs/upgrade.md` — `upgrade` porównuje wersję z rejestrem npm. Bezpieczeństwo 2026: 910 repozytoriów z trojanizowanym loaderem MCP, 87 938 serwerów w rejestrze.

**Wpływ:** Samo-aktualizacja z `main` ufa temu, co zwróci GitHub; kompromis gałęzi albo złośliwy commit wykonuje się na produkcji. Podpisany manifest (albo suma w wydaniu) i tagi dają weryfikowalny łańcuch dostaw.

**Propozycja:** Po decyzji D3: publikować wydania jako podpisany manifest (SHA-256 plików, wersja, data, podpis Ed25519), auto-update i `upgrade` weryfikują manifest przed budową i przełączeniem; klucz tylko w sekretach CI; możliwość wyłączenia weryfikacji jawnym env tylko w testach. Bez decyzji można przygotować dokument i test z podpisanym manifestem na atrapie (bez klucza produkcyjnego).

**Ryzyko:** Średnie: zarządzanie kluczem, zgodność starych wersji, różne środowiska (Docker/Fly/systemd).

**Kryteria akceptacji:** Podpisany manifest buduje i weryfikuje CI; auto-update odrzuca manifest z błędnym podpisem albo zmienioną sumą; test z podpisanym i zmanipulowanym manifestem; dokumentacja w `console/docs/auto-update.md` i `console/docs/upgrade.md`.

## Plan etapu: rundy 23–27 (kamienie milowe M1–M3)

Każde zadanie to jeden czat. Brief do wysłania jest pod listą. Kolejność: zadania bez decyzji idą najpierw (M1–M2), zadania z decyzją czekają na odpowiedź Lukasza i nie blokują reszty.

| Kamień milowy | Rundy | Cel | Zadań |
| --- | --- | --- | --- |
| **M1 — Zero-config i kontrola kosztu** | R23–R24 | każdy host skonfigurowany poprawnie, każdy token z widocznym kosztem i opcjonalnym limitem | Z1, Z2 |
| **M2 — Agenci w konsoli i zdarzenia** | R25–R26 | jeden panel na agenta/host, zdarzenia zgód i zadań, widoki MCP Apps | Z3, Z4, Z5 |
| **M3 — Wydanie i dystrybucja** | R27 | npm, rejestr MCP, podpisane wydania i auto-update | Z6, Z7 |

| # | Runda | Zadanie | Luka | Koszt | Zależy od decyzji |
| --- | --- | --- | --- | --- | --- |
| Z1 | R23 | Macierz hostów bez `unknown` + `doctor`/`setup` + test zgodności | G1 | M | nie |
| Z2 | R24 | Budżety i trwałe limity per token (F1 + F5), wariant `admin` | G2 | M/L | D1 (część) |
| Z3 | R25 | Zdarzenia Events: zgody OOB i statusy zadań (F3) | G5 | M | D1 |
| Z4 | R26 | Agent panel w konsoli (token/host: koszt, budżet, zgody, zadania, błędy) | G4 | M | nie |
| Z5 | R26 | MCP Apps: widoki kosztu per token i zgód + aktualizacja strony i dokumentacji | G6 | S/M | nie |
| Z6 | R27 | Dystrybucja: wersje, npm, wpis w rejestrze MCP, AI Catalog | G3 | S/M | D4 |
| Z7 | R27 | Integralność wydań: podpisany manifest, auto-update i `upgrade` | G7 | M | D3 |

### Briefy do wysłania (jeden czat = jedno zadanie)

**Z1 (R23) — Hosty bez `unknown` (G1).** „Uzupełnij macierz hostów dla 8 hostów z `unknown` (Claude Desktop, Goose, Hermes, Windsurf, Gemini CLI, Copilot CLI, Zed, Continue) na podstawie release'ów z grudnia 2026, macierzy klientów MCP i dokumentacji hostów. Wersja minimalna i sprawdzona, wsparcie Apps/CC/EMA/Skills/Tasks/Events (albo jawne `no`), domyślna era protokołu, znane błędy; brak źródła = `unknown` z powodem, nie zgaduj. Zaktualizuj obie kopie `host-matrix.ts`, `console/docs/host-matrix.md` i `console/docs/hosts/*.md`; sprawdź `doctor --host` i `setup --host`; dodaj/rozszerz test zgodności. Proof w `console/docs/proof/`, wpis w `console/CHANGELOG.md`. Bramki jak w Z1; commit i push `main`."

**Z2 (R24) — Budżety per token (G2, F1 + F5).** „Dodaj opcjonalny budżet per token (tokeny i USD na dzień/tydzień/miesiąc, próg ostrzeżenia) w `tokens.json` lub osobnym pliku, egzekwowany w `/mcp` i bramce przed wywołaniem: `TOKEN_BUDGET_EXCEEDED`, `Retry-After`, stan budżetu w `_meta`, operator (sesja) bez limitu, domyślnie tylko raport. Trwały licznik okresu pod blokadą (licznik przeżywa restart); limiter tempa z `tool-rate-limit.ts` spójny z budżetem. Panel kosztów `console/src/views/CostsView.tsx` pokazuje budżet, zużycie i pozostałą kwotę per token (admin); token widzi tylko swoje. Test dwóch tokenów i restartu; dokumentacja w `console/docs/operator-runbook.md`; proof i `console/CHANGELOG.md`. Zanim ruszysz widok tokenu: sprawdź decyzję D1; wariant bezpieczny (tylko `admin`) rób od razu. Bez nowych narzędzi; bramki jak w Z1; commit i push `main`."

**Z3 (R25) — Zdarzenia zgód i zadań (G5, F3).** „Dodaj do Events źródła `approval.requested`, `approval.decided`, `approval.expired`, `approval.consumed` oraz `task.working`, `task.input_required` (albo `task.status_changed` ze statusem) obok `task.finished`. Izolacja właściciel/operator jak w Events; dane tylko triage (id, typ, narzędzie, status, czas), bez treści argumentów i pytań; respektuj TTL, cap, limity strumieni, rate limit i SSRF webhooków (webhooki nadal domyślnie off). Zaktualizuj `console/docs/events.md`, testy w `console/tests/events-extension.test.ts`, proof i `console/CHANGELOG.md`. Wymaga decyzji D1; bez niej nie ruszaj widoczności między tokenami. Bez nowych narzędzi; bramki jak w Z1; commit i push `main`."

**Z4 (R26) — Agent panel (G4).** „Dodaj widok `AgentPanelView` (albo rozszerz `OverviewView`) w `console/src/views/`: wybór tokenu/hosta, tożsamość (nazwa, rola, zakresy, profil, ostatnia aktywność), zużycie i budżet (R199, po Z2), oczekujące zgody OOB z akcją, aktywne zadania i strumienie Events, ostatnie błędy z kodem, przycisk kopiowania konfiguracji hosta z `console/docs/hosts/` i tworzenia/odwołania tokenu. Tylko `admin`; dane z istniejących tras; teksty przez i18n w 6 językach; 8 motywów; dostępność klawiaturowa; 0 naruszeń axe i 0 overflow na 1024/1440/391 px. Proof w `console/docs/proof/`, wpis w `console/CHANGELOG.md`. Bez nowych narzędzi MCP; bramki jak w Z1 plus `npm run i18n:gate` w `console/`; commit i push `main`."

**Z5 (R26) — MCP Apps i strona (G6 początek).** „Dodaj widoki MCP Apps (`io.modelcontextprotocol/ui`) dla kosztu per token i oczekujących zgód, podpięte pod istniejące narzędzia read-only, z tym samym fallbackiem text + `structuredContent`, CSP bez CDN, `prefers-reduced-motion` i przełącznikiem `AGENT_ENV_MCP_APPS=off`. Zaktualizuj `console/docs/mcp-apps.md`, stronę (`src/` i `src/i18n/` w 6 językach) oraz `README.md` o nowe widoki i liczbę narzędzi (bez zmian: 382 narzędzia w 53 grupach). Testy w `console/tests/mcp-apps.test.ts`; proof i `console/CHANGELOG.md`. Bramki jak w Z1; commit i push `main`."

**Z6 (R27) — Dystrybucja (G3).** „Wyrównaj wersje pakietów, przygotuj i wykonaj publikację npm (po decyzji D4), opublikuj wpis `agent-env-mcp-server/server.json` w rejestrze MCP i sprawdź kartę w AI Catalog (`https://your-server.example/server-card`, `https://your-server.example/.well-known/ai-catalog.json`), dodaj instalację `npx` do `README.md` i `agent-env-mcp-server/README.md`, sprawdź `verify:registry` i CI. Bez tagów i `npm publish` bez decyzji; bez `force push`. Dowód w `console/docs/proof/`, wpis w `console/CHANGELOG.md`; bramki jak w Z1; commit i push `main`."

**Z7 (R27) — Integralność wydań (G7).** „Po decyzji D3 dodaj podpisany manifest wydania (SHA-256 plików, wersja, data, podpis Ed25519; klucz tylko w sekretach CI) i weryfikację w auto-update (`console/docs/auto-update.md`) oraz `upgrade` (`console/docs/upgrade.md`) przed budową i przełączeniem `current`. Test na podpisanym i zmanipulowanym manifeście; wyłączenie weryfikacji tylko jawnym env w testach. Bez decyzji można przygotować sam projekt dokumentu i test na atrapie. Proof i `console/CHANGELOG.md`; bramki jak w Z1; commit i push `main`."

### Poza rundami 23–27 (backlog, bez zobowiązania)

- **F4 — MCP File Uploads/Downloads (G6):** dopiero po ustabilizowaniu draftu `io.modelcontextprotocol/files` i decyzji D6; feature flag domyślnie off, limity rozmiaru i path jail, pomiar tokenów, roundtrip z hostem.
- **Code Mode v2:** pomiar oszczędności `code_mode_exec` wobec `gateway` i `full` na zamrożonym zestawie; ewentualne podniesienie limitów (24 000 znaków, 8 s, 12 wywołań) tylko po pomiarze; bez zmiany piaskownicy `node:vm`.
- **Płatności:** rozliczanie i portfel dopiero po decyzji D5; dziś `paid-tools.md` ma preflight, limity, zgodę i `payment_required` bez automatycznej płatności.
- **Prompty dynamiczne i `completion/complete`:** bez zmian (R176 wybrał wariant A); wrócić tylko po decyzji D7.
- **Więcej źródeł Events i Skills:** tylko gdy magazyn może wyemitować bezpieczny rekord triage i klient tego potrzebuje.

## Decyzje potrzebne od Lukasza

| # | Decyzja | Opcje | Rekomendacja | Blokuje |
| --- | --- | --- | --- | --- |
| D1 | Model uprawnień `traces:read`: operator vs token | A: token widzi tylko własne dane, panel = `admin`; B: token z `traces:read` widzi agregaty, jak dziś (R202/R203 zamykają operatora) | A | widoczność budżetu w Z2 i zdarzeń zgód/zadań w Z3 |
| D2 | Node w bramce pamięci/startu | A: gate na 24.22.1; B: Node 22 + rekalibracja; C: najpierw instrument (więcej próbek, min/median/max, RSS po GC) | C | stabilność CI, nie blokuje rund 23–26 |
| D3 | Auto-update i podpis manifestu | A: podpisany manifest obowiązkowy; B: podpis opcjonalny env; C: zostań przy HTTPS i health check | A (klucz w sekretach CI) | Z7 |
| D4 | Publikacja npm i rejestru MCP | A: publikuj pakiet i wpis rejestru teraz; B: tylko npm, rejestr później; C: nie publikuj | A | Z6 |
| D5 | Płatności i rozliczenia | A: zostań przy preflight + `payment_required`; B: dodać rozliczenie (wybór dostawcy, x402/MPP, portfel) | A do czasu zapytań użytkowników | backlog płatności |
| D6 | File Uploads/Downloads (F4) | A: czekaj na beta i wsparcie hostów; B: implementuj teraz za flagą | A | backlog F4 |
| D7 | Sampling i prompty dynamiczne | A: bez zmian (sampling off, prompty statyczne); B: włącz sampling i `completion/complete`. Uwaga: sampling jest przestarzały w specyfikacji od 2026-07-28 (SEP-2577) i pozostaje domyślnie wyłączony (D7/D22); deprecacja nie zmienia zachowania | A | nic w tym etapie |

**Co można zrobić bez decyzji:** Z1 (hosty), Z4 (agent panel), Z5 (MCP Apps i strona), bezpieczny wariant Z2 (budżet widoczny tylko dla `admin`), dokument i test atrapy Z7, pomiar Code Mode. To pozwala zamknąć M1 (poza pełnym D1) i M2 bez czekania.

## Czego nie robimy

- **Nie zmieniamy wersji 0.1.72 ani licznika 382 narzędzia w 53 grupach, 88 suit, 7 profili** bez osobnej decyzji; nowe funkcje idą w istniejących narzędziach, metodach JSON-RPC albo widokach.
- **Nie publikujemy npm, nie tworzymy tagów i nie robimy `force push`** przed decyzją Lukasza.
- **Nie dodajemy portfela, automatycznych płatności ani rozliczeń** poza `paid-tools.md` bez decyzji D5.
- **Nie implementujemy File Uploads/Downloads** przed betą i decyzją D6; draft jest eksperymentalny.
- **Nie włączamy sampling ani `completion/complete`** domyślnie (decyzja D7, wariant A).
- **Nie zmieniamy progów ewaluacji, zamrożonych zestawów, rankingu profilu ani bramek CI** po to, by przejść test.
- **Nie podnosimy zależności** (w tym `@modelcontextprotocol/server` z `^2.4.0`) i nie ruszamy `console/p3/`.
- **Nie robimy z tego gatewaya per-user z RBAC** na wzór ContextForge/Bifrost; MCP-AIO zostaje środowiskiem pracy agenta z kontrolą kosztu i zgodami.
- **Nie przepisujemy starych rund i proofów**; nowe ustalenia trafiają do nowych plików.

## Źródła (dostęp 2026-12-18)

### Zewnętrzne

- MCP specyfikacja i rozszerzenia: <https://modelcontextprotocol.io/extensions/overview>, <https://modelcontextprotocol.io/extensions/events/overview>, <https://modelcontextprotocol.io/extensions/tasks/overview>, <https://modelcontextprotocol.io/extensions/skills/overview>, <https://modelcontextprotocol.io/extensions/apps/overview>, <https://modelcontextprotocol.io/seps/3415-events-extension>, <https://modelcontextprotocol.io/development/roadmap>, <http://mcpspecyet.org/>
- File Uploads and Downloads: <https://blog.modelcontextprotocol.io/posts/exploring-file-uploads-and-downloads-in-mcp/>, <https://claude.com/docs/connectors/building/files>
- Programmatic tool calling / Code Mode: <https://modelcontextprotocol.io/docs/develop/clients/client-best-practices>, <https://blog.cloudflare.com/code-mode-mcp>, <https://developers.openai.com/api/docs/guides/tools-programmatic-tool-calling>
- Hosty i macierz klientów: <https://modelcontextprotocol.io/extensions/client-matrix>, <https://mcpclients.dev/features/apps>, <https://mcpclients.dev/features/tasks/>, <https://mcpclients.dev/features/cimd/index.md>, <https://www.stackone.com/blog/best-mcp-clients-for-mcp-events/>, <https://github.com/anthropics/claude-code/releases>, <https://cursor.com/docs/mcp>, <https://agentvera.dev/en/agent-changelog/>
- Gatewaye i rynek: <https://www.permit.io/blog/open-source-mcp-gateways-compared-2026>, <https://aiengineeringreview.com/platforms/mcp-gateways>, <https://geekflare.com/open-source/mcp-gateway>, <https://www.toolmesh.io/en/mcp-gateway-comparison/>
- Bezpieczeństwo 2026: <https://echelon-advisory.adminace.org/blog/posts/mcp-agent-supply-chain-security-2026>, <https://host0.ai/blog/mcp-security-2026>, <https://cheatsheetseries.owasp.org/cheatsheets/MCP_Security_Cheat_Sheet.html>, <https://labs.cloudsecurityalliance.org/wp-content/uploads/2026/12/CSA_research_note_aws_madpot_ai_infrastructure_attack_surge_20261206-csa-styled.pdf>
- Podgląd na żywo: <https://your-server.example/api/health>, <https://mcp-aio.freebuff.site/>

### Pliki w repo

- `console/docs/research/round22-2026-12.md`; `console/docs/state.md`; `console/docs/host-matrix.md`; `console/docs/events.md`; `console/docs/mcp-apps.md`; `console/docs/paid-tools.md`; `console/docs/auto-update.md`; `console/docs/discovery.md`; `console/docs/upgrade.md`; `console/docs/operator-runbook.md`; `console/docs/large-results.md`; `console/docs/client-compatibility.md`; `console/CHANGELOG.md`; `README.md`; `agent-env-mcp-server/server.json`; `agent-env-mcp-server/docs/releasing.md`; `agent-env-mcp-server/package.json`; `console/package.json`
- `console/docs/proof/r199-cost-attribution.md`; `console/docs/proof/r202-aggregate-routes.md`; `console/docs/proof/r203-operator-config-routes.md`; `console/docs/proof/r204-bounded-reads.md`; `console/docs/proof/r206-l5-l6-l7.md`
- `console/server.ts`; `console/agent-env-mcp-server/src/lib/token-budget.ts`; `console/agent-env-mcp-server/src/lib/tool-rate-limit.ts`; `console/agent-env-mcp-server/src/lib/host-matrix.ts`; `agent-env-mcp-server/src/lib/host-matrix.ts`; `console/agent-env-mcp-server/src/tools/gateway.ts`; `console/agent-env-mcp-server/src/lib/lock.ts`; `console/agent-env-mcp-server/src/store/budgets.ts`; `console/agent-env-mcp-server/src/store/consents.ts`; `console/agent-env-mcp-server/src/store/routing.ts`; `console/agent-env-mcp-server/src/store/outcomes.ts`; `console/agent-env-mcp-server/src/store/grounded-reflections.ts`
- `console/src/views/CostsView.tsx`; `console/src/views/ApprovalsPoliciesView.tsx`; `console/src/views/McpFleetOverviewView.tsx`; `console/src/views/AgentHealthView.tsx`; `console/src/views/DeliveriesView.tsx`; `console/src/views/OverviewView.tsx`

---

# Next stage plan — rounds 28+ (R224, December 2026)

**Date:** 2026-12-18 (R224). **Baseline:** `main` at `55abb43e` (R218); R219–R223 run in parallel chats (description scanner, MCP Apps, frozen blind set, bug review, alerts/OTel) and are assumed merged before round 28. Full research, proofs, sources, acceptance criteria and KPI table: `console/docs/research/round24-2026-12.md`. This section continues the Polish plan above (rounds 23–27) with the next stage in English.

## Summary

What we have: version 0.1.72, 399 tools in 53 groups, 88 suites, 7 profiles, 8 themes, 6 languages, 14 hosts, per-token budgets, agent panel, Events, Tasks, Skills over MCP, MCP Apps, OAuth 2.1 (CIMD/CC/DPoP/EMA), signed audit/snapshots, bridge schema pinning, Code Mode measured at 91.9% fewer tokens than the gateway dispatch loop on chains and fan-out. Still missing: public distribution, enforced release integrity, new 2026 hosts, forecast/Prometheus metrics, typed Code Mode projections, a real-model task-success KPI and x402 v2 shape.

| # | Gap / opportunity | Priority | Decision | Round |
| --- | --- | --- | --- | --- |
| G1 | Distribution: npm, MCP Registry, AI Catalog, version line, install smoke, OCI/MCPB | P1 | D4, D10 | 30 |
| G2 | Code Mode v2: projection helper, two-entry profile, single-call guidance | P2/P3 | D11 for profile | 32 |
| G3 | Supply-chain trust: enforced signed manifest, SBOM, RFC 8707 check, digest pin | P1/P2 | D3 for enforcement | 29 |
| G4 | Cost observability: budget forecast, Prometheus `/metrics`, optional alert forwarder | P2 | D8 optional | 31 |
| G5 | MCP Apps third wave after R220: approvals/tasks, memory explorer, test inspector | P3 | no | 34+ |
| G6 | Hosts: 7 `unknown` cells + 6 new 2026 hosts + refresh rows | P1/P2 | D9 optional | 28 |
| G7 | Evaluation realism: real-model task-success KPI, per-stage blind set rule | P2 | no | 33 |
| G8 | Payments: x402 v2 tool-result challenge/retry shape, MPP quote shape | P3 | D5, D12 | 34+ |

## Rounds and tasks

| Round | Goal | Tasks | Decision | Site + deploy | Changelog |
| --- | --- | --- | --- | --- | --- |
| 28 | Hosts complete and current for December 2026 | T8 fill 7 `unknown` cells; T9 add OpenClaw, OpenCode, Antigravity, Grok Build, Postman, Microsoft 365 Copilot and refresh versions (Devin Desktop rename, Claude Code 2.1.352, Codex 0.178, Gemini 0.74.1, Zed 1.33, Kiro 3.10.x); T10 host pages, site connect section, `doctor`/`setup` + host-smoke test | D9 scope only | yes | yes |
| 29 | Enforced release trust | T11 enforce signed release manifest in auto-update/upgrade + CI gate; T12 CycloneDX SBOM; T13 RFC 8707 audience negative test; T14 description/skill digest pin and warning | D3 for T11 | no | yes |
| 30 | One-line install and discoverability | T15 version line 0.2.0 (D4/D10); T16 first npm publish (`NPM_TOKEN`) then OIDC; T17 MCP Registry + AI Catalog verify; T18 install smoke in `distribution.yml`; T19 OCI/MCPB only if tested | D4, D10 | yes | yes |
| 31 | Operator sees cost before overspend | T20 budget forecast in status, warning and `_meta`; T21 Prometheus `/metrics` (calls, errors, duration, tokens, cost, budget state; no content); T22 optional generic alert forwarder; T23 runbook + tests | D8 for T22 | no | yes |
| 32 | Code Mode usable projections | T24 `mcp.callProjected(tool, args, fields)` + manual example; T25 `profile=code` two-entry profile (7→8); T26 guidance test | D11 for T25 | only if T25 | yes |
| 33 | Honest new-user quality signal | T27 real-model task-success harness with pinned model/settings; T28 per-stage frozen-set rule and first-run KPI | no | yes (metrics) | yes |
| 34+ | Backlog after decisions | T29 x402 v2/MPP shape; T30 MCP Apps third wave (approvals/tasks, memory, test inspector) | D5/D12 for T29 | yes | yes |
| Release | Public 0.2.0 cut | T31 version bump in all packages, fact snapshot, site rebuild + deploy, release notes; tag only when asked | D4/D10 (+D11) | yes (deploy) | yes |

Order: **R28 → R29 (T12–T14 first, T11 when D3 is yes) → R31/R32 can run in parallel → R33 → R34**. With D3 and D4 yes early: **T11 → R30 distribution** first, then R28, R31, R32, R33. No ranking tuning, no gate threshold changes, no version/fact changes before the release decision, no npm publish/tag/force push without D4.

## Decisions needed from Lukasz

| # | Decision | Recommended | Blocks |
| --- | --- | --- | --- |
| D3 | Signed release manifest enforcement in auto-update/upgrade and CI | Yes, after T11 tests | T11, public release |
| D4 | Publish npm, MCP Registry, AI Catalog, OCI/MCPB | Yes, with D10; first publish `NPM_TOKEN`, then OIDC | T15–T19 |
| D5 | Payments and settlement | Stay preflight or x402 v2 shape only (D12); no wallet until demand | T29 |
| D6 | MCP File Uploads/Downloads | Wait for beta (SEP-3635 draft, 2026-12-08) | none near-term |
| D8 | Email/Slack alert delivery | Events webhook only; optional generic forwarder if asked | T22 |
| D9 | Host scope | 6 new hosts + fill unknown cells | T9 |
| D10 | Version policy (new) | One line 0.2.0 for server package and console; site reports it | T15, T31 |
| D11 | Code Mode two-entry profile (new) | Add `profile=code` after T24 if the projection helper shows value | T25 |
| D12 | x402/MPP rail (new) | x402 v2 challenge/retry shape only | T29 |

Carried: D1 (`traces:read` — close at the next security review; R202/R203 restrict operator routes), D2 (Node in start/memory gate — R215 recommends B: Node 22 + recalibration after a separate decision; threshold 675 ms unchanged), D7 (sampling — stay off).

## Kolejne testy zgodności stronicowania MCP

Punktem odniesienia są [zasady stronicowania MCP](https://modelcontextprotocol.io/specification/2025-11-25/server/utilities/pagination).

1. Wdrożone w kodzie i testach SDK. Cztery metody listowania odrzucają uszkodzone kursory kodem `-32602`. Klient może ponowić odczyt bez kursora.
2. Następny test transportu powinien przejść po 501 zasobach przez HTTP i stdio. Oba wyniki mają zawierać te same identyfikatory, każdy dokładnie raz, także gdy dwa zasoby mają tę samą nazwę.
3. Następnie sprawdzimy zmianę profilu pomiędzy stronami. Każdy zwrócony element musi należeć do aktualnego profilu, a klient rozpoczynający nową sesję powinien odrzucić poprzedni kursor.
