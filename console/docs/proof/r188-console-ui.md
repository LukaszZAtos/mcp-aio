# R188 — audyt i dopracowanie UI konsoli MCP (8 motywów, 6 języków, 391/1024/1440 px)

Data: 2026-12-18. Repo: `LukaszZAtos/mcp-aio`, `main`. Wersja 0.1.72,
382 narzędzia w 53 grupach, 88 suit bez zmian; bez zmian API, rankingu, progów,
bramek, `#quality`, bez `npm publish`, tagów i force push.

## Środowisko

- Zbudowany serwer produkcyjny: `npm run build` (exit 0), uruchomiony lokalnie
  `NODE_ENV=production PORT=48188 AGENT_ENV_HOME=/tmp/r188-home-final
  AGENT_ENV_UI_TOKEN=<lokalny token testowy> AGENT_ENV_DEMO=1 node
  dist-server/server.mjs` w katalogu `console/`.
- Headless Chromium (Playwright) 1440×950, 1024×900 i 391×844; logowanie przez
  `POST /api/auth/login` (ekran `#auth-credential`).
- Demo home `/tmp/r188-home-final` (żadnych danych produkcyjnych).
- Stan API po testach: `GET /api/overview` → `totalTools=378`,
  `toolGroups.length=52`; `GET /api/tools/catalog` → 382 narzędzia w 53 grupach;
  `GET /api/feedback?limit=5` → 200.

## Macierz widoków

Wszystkie 50 tras z nawigacji (`aside [data-nav-id]`) × szerokości
391/1024/1440 px × motywy. Każdy stan: błędy konsoli/pageerror/HTTP ≥400,
poziomy overflow (`scrollWidth - innerWidth`), obcięty tekst bez `title`/
`aria-label`/`aria-labelledby`, widoczne surowe klucze i18n, polskie pozostałości
(`narz.`, `z certyfikatem`, `Kodowanie i Sandbox`), axe-core (EN).

| Macierz | Stanów | Czas | Błędy | Overflow | Obcięte bez title | Surowe klucze | PL leftovers | Axe |
|---|---:|---:|---:|---:|---:|---:|---:|---:|
| EN: 3 motywy (phosphor/paper/graphite) × 3 szerokości × 50 tras | 450 | 217 s | 0 | 0 | 0 | 0 | 0 | 0 |
| PL/DE/ES/FR/UK: phosphor × 3 szerokości × 50 tras | 750 | 279 s | 0 | 0 | 0 | 0* | 6** | — (EN axe objął wszystkie motywy) |

\* Skaner flagował w 15 stanach (5 języków × 3 szerokości) token
`feedback.jsonl` w widoku Feedback — to nazwa pliku w zdaniu opisu
(`submit_feedback` zapisuje do `feedback.jsonl`), a nie klucz katalogu i18n.
Prawdziwych surowych kluczy: 0.
\*\* Wszystkie 6 stanów to język polski (`overview` × 3, `agent-setup` × 3),
gdzie `narz.` jest poprawnym polskim skrótem w przetłumaczonym interfejsie
(np. „5 narz. MCP”, „46 narz.”). W pozostałych 5 językach: 0.
Skaner zgłosił też 1 stan `tiny` (`uk`, `cloudflare`, 391 px, 0 znaków w
momencie pomiaru po 530 ms). Bezpośrednie sprawdzenie tej trasy na 391 px
w `uk`: 938 znaków treści (nagłówek „Хостинг і публікація на Cloudflare
Pages”), 0 błędów konsoli — to opóźnienie lazy chunka pod obciążeniem macierzy,
nie błąd widoku.

Dodatkowo axe-core na otwartym dialogu ustawień: 1440 px i 391 px (po otwarciu
drawera) → `violations: []`, `overflow: 0`, `errors: []`.

## Interakcje operatora (nowy build)

Skrypt `/tmp/r188-final-check.mjs` (wynik `/tmp/r188-final-check.json`) oraz
`/tmp/r188-focus-return.mjs`, `/tmp/r188-axe-settings.mjs`:

- **Języki (6/6)**: w ustawieniach kliknięto kolejno `de, es, fr, uk, pl, en`.
  Za każdym razem: `<html lang>` = wybrany, `localStorage['console.lang']` =
  wybrany, `?lang=` w URL = wybrany, modal pozostał otwarty, brak ekranu
  logowania (`#auth-credential`), tytuł modala i pierwsza pozycja nav w nowym
  języku (`Einstellungen`/`Übersicht`, `Ajustes`/`Resumen`,
  `Paramètres`/`Vue d’ensemble`, `Налаштування`/`Огляд`,
  `Ustawienia`/`Przegląd`, `Settings`/`Overview`). Brak błędów konsoli/HTTP.
- **Motywy (8/8)**: `PHOSPHOR, PAPER, GRAPHITE, SAND, NORD, CONTRAST, SOLARIZED,
  PASTEL` — każdy ustawia `document.documentElement.dataset.theme` i zapisuje
  `localStorage['theme.name'] = <id>`; zrzuty Phosphor, Paper i Graphite
  w 391/1024/1440 px w `console/docs/proof/r188/`.
- **Skip-link i fokus**: pierwszy Tab na świeżo zalogowanej stronie trafia w
  `a.skip-link` („Skip to main content”, obrys `solid 2px rgb(255,176,58)`);
  Enter ustawia `#main` i fokus na `MAIN#main`. Otwarcie ustawień: fokus na
  przycisku `Close settings` wewnątrz `role="dialog"`; 60× Tab i 20× Shift+Tab
  nie wychodzą z dialogu (15 widzianych elementów); Escape oraz kliknięcie
  Close zamykają dialog i przywracają fokus na przycisk otwierający
  (`BUTTON[aria-haspopup="dialog"]`). Wcześniej brak trap fokusa i fokus
  wracał do `BODY`.
- **Agenci / limit**: rejestracja agenta przez UI przechodzi; wiersz pokazuje
  „Within daily limit · Today: $0.00 cost · 0 tasks”, bez alertów.
- **Persona (Dojo)**: zapis i kompilacja YAML; komunikat
  „Saved and compiled the YAML archetype "Conservative Debugger"
  (conservative-debugger, SHA-256: 1c7c9a4cbbc2) Automatic injection into new
  Dojo sessions is enabled.” (jest spacja między `)` i `Automatic`).
- **Wyszukiwarka / Discovery / Deliveries / Workspace**: submit Search bez
  błędów; Refresh w Discovery bez błędów; Deliveries pokazuje „Webhooks are
  disabled” + „Try again” bez błędów (na demo webhooki są wyłączone);
  Workspace pokazuje „Tasks and handovers (2)”.
- **Provider bez zewnętrznego klucza**: formularz dodawania ma
  `aria-label="Display name"` na `#inf-name`; zapis bez klucza pokazuje
  „Added provider "R188 No-Key Provider" (r188-nokey-model).” — bez fałszywego
  „The key was encrypted in the MCP-AIO vault” (`falseEncrypted: false`),
  `alerts: []`.
- **Feedback (submit → review → quarantine → restore)**:
  `POST /api/tools/invoke` z `submit_feedback` (typ `bug`, `tool_search`)
  zwrócił 200 i `isError: false`; wpis widoczny w konsoli („R188 operator audit:
  feedback flow check…”). Klik „Mark as reviewed” → komunikat „Review status
  updated” / „Feedback status is now: Reviewed.”; „Move to quarantine” →
  dialog potwierdzenia → „Feedback status is now: Quarantined.”; „Restore as
  new” → „Feedback status is now: New.”; `alerts: []` w każdym kroku.
- **Mobile 391**: przyciski w nagłówku `Close menu`, `Sync`, `Open navigation`;
  po otwarciu menu `aside` ma `x=0`; po kliknięciu `search` URL to
  `?lang=en&view=search`, `aside` ma `x=-232` (drawer się zamyka), overflow 0.

## Naprawione błędy (u źródła)

1. **Brakujące/rozbite i18n** (R173–R178):
   - `console/src/components/AgentPersonaModelerPanel.tsx`: dodana spacja przed
     kluczem `aktywne-automatyczne-wstrzykiwanie-do-nowych-zzh7kq` (tekst się
     sklejał z `)`); klucz dodany do 6 katalogów.
   - Przywrócone 4 klucze z R155 (`agent-limit-available-r155`,
     `agent-limit-blocked-r155`, `agent-limit-usage-r155`,
     `agent-limit-resets-r155`) w 6 katalogach z oryginalnymi tłumaczeniami.
   - Dodane klucze `r130.toolCallCount`, `r130.skillMdCertified`,
     `r130.providerAdded` w 6 katalogach; usunięta allowlista
     `z certyfikatem` z `console/scripts/i18n-allow-hardcoded.json`.
   - Twarde polskie fragmenty zastąpione kluczami: `narz.` w
     `AccessSecretsView.tsx`, `AgentSetupAssistantView.tsx`, `OverviewView.tsx`,
     `McpPluginScaffolderPanel.tsx`; `z certyfikatem` w `SkillBuilderModal.tsx`.
   - `console/agent-env-mcp-server/src/tools/env.ts`: nazwa profilu `coding`
     `Kodowanie i Sandbox (Cursor ≤40)` → `Coding and Sandbox (Cursor ≤40)`
     (widoczna w dropdownach EN; brak referencji w testach/docs).
   - Zmiany katalogów przez JSON (`i18n-base.json`, `i18n-catalog.json`,
     `i18n-en.json`, `scripts/i18n-*/part-114-r130.json`) i
     `npx tsx scripts/i18n-build.mts` → 7618 kluczy, 0 gaps.
2. **Obcinanie tekstów** — dodane `title` (lub dostępny pełny tekst) w:
   `CostAttributionVaultView.tsx`, `PerformanceHeatmapView.tsx`,
   `InferenceProvidersView.tsx` (presety, model domyślny, najszybszy endpoint),
   `OverviewView.tsx` (podtytuły grup), `PromptsProcessesView.tsx`,
   `ReflectionsTracesView.tsx`, `SecureSandboxesView.tsx`,
   `SkillsEvalsView.tsx`, `AutomatedBenchmarkingSuitePanel.tsx`,
   `TeamSkillMatrixView.tsx`, `TrainingSessionsView.tsx`,
   `DojoTaskPrioritizerPanel.tsx`, `McpCatalogBridgeView.tsx`.
3. **InferenceProvidersView.tsx**:
   - kontener tabeli telemetrii `overflow-x-auto` dostał `tabIndex={0}` —
     naprawia axe `scrollable-region-focusable` na 1024 px we wszystkich
     motywach (wcześniej 1 naruszenie na `inference`/1024),
   - `#inf-name` ma `aria-label={__t('nazwa-wyswietlana-toehsw')}` zamiast
     klucza wykresu D3,
   - po dodaniu providera bez klucza feedback używa `r130.providerAdded`
     (zamiast `dodano-dostawce-0-1-klucz-04i3op`, który zawsze twierdził, że
     klucz zaszyfrowano).
4. **Przełączanie języka** (`console/src/App.tsx`): zamiast
   `window.location.reload()` (który wylogowywał operatora, bo token sesji jest
   tylko w pamięci, i przy przypiętym `?lang=` wracał do starego języka) zmiana
   działa w miejscu: `saveLang`, `setLang`, `setLangState`, aktualizacja
   `?lang=` przez `history.replaceState`, odświeżenie overview po zmianie
   języka. Sesja zostaje, `document.documentElement.lang` i UI zmieniają się
   natychmiast.
5. **Fokus w ustawieniach** (`console/src/components/SettingsModal.tsx`):
   pułapka Tab/Shift+Tab w `role="dialog"`, `Escape` przez stabilny ref,
   zapamiętanie przycisku otwierającego przed `autoFocus` i przywrócenie na
   niego fokusu po Escape/Close.
6. **Testy** (`console/tests/feedback-view.test.ts`, sekcja R188): obecność
   nowych kluczy w 6 katalogach, skan wszystkich literalnych `t('…')`/`__t('…')`
   w `src` (z wyjątkiem `locales`), brak twardych `narz.`/`z certyfikatem`,
   aktualizacja `?lang=` bez `window.location.reload()`, pułapka fokusa w
   `SettingsModal`.

## Bramki (katalog `console/`, 2026-12-18)

| Komenda | Wynik |
|---|---|
| `npm run lint` (`tsc --noEmit`) | exit 0 |
| `npm run build` (`build:client` + `build:server`) | exit 0 |
| `npm run i18n:gate` | exit 0: `103 UI files + server files, 95 allowlisted texts, 3 allowlisted paths` |
| `npx tsx tests/feedback-view.test.ts` | exit 0 (sekcja R188 OK) |
| `npm test` (pełne, 45 plików testowych / 88 suit) | exit 0: `ALL 88 ALL-IN-ONE MCP PLATFORM TEST SUITES PASSED`, ostatni `host-smoke` PASS, 0 błędów |
| `npm run security:scan` | exit 0: `high=0 medium=74 files=285 packages=394` |

## Czego nie sprawdzono bez logowania na `your-server.example`

- Żywej konsoli produkcyjnej `your-server.example`: prawdziwych danych (agentów,
  feedbacku, trace’ów, kosztów), produkcyjnego auth/OAuth i sesji, nagłówków
  Caddy, realnych SSE/eventów i włączonych webhooków Deliveries (lokalnie
  demo ma webhooki wyłączone i pokazuje „Webhooks are disabled”).
- Prawdziwych zewnętrznych providerów AI z kluczami i realnych pomiarów
  latencji (lokalnie testowano wyłącznie dodanie providera bez klucza i
  wbudowany Gemini bez klucza).
- Efektów długotrwałego użytkowania (retencja logów, duże wolumeny) i
  zachowania po restarcie produkcyjnego procesu; lokalny serwer działał na
  osobnym demo home.
- Strony ani tabeli w `#quality` — świadomie nietknięte zgodnie z briefem.

## Zrzuty

Podczas audytu wykonano lokalne zrzuty ekranu (16 plików PNG: overview w
motywach Phosphor/Paper/Graphite dla 391/1024/1440 px, ustawienia Phosphor/Paper
i ustawienia w języku DE, Agenci, Persona, wyszukiwarka, Inference po dodaniu
providera bez klucza, Feedback, menu i wyszukiwarka w drawerze 391 px).
Katalog `console/docs/proof/` jest w `.gitignore`, więc pliki PNG zostają poza
repozytorium; pełne pomiary i wyniki są w sekcjach powyżej.
