# Dowód: konsola pokazuje nowy kontrakt odpowiedzi (0.1.22)

Żywa instancja: `console/` uruchomiona z `AGENT_ENV_HOME=/tmp/c77-live` (świeży
home, bez `AGENT_ENV_DEMO`), port 3000, przez preview tej sesji.
Przechwycone przez Playwright na tej samej instancji, po zalogowaniu hasłem
operatora. Każdy zrzut ma cztery szerokości: **375, 768, 1440, 2560 px**.

| Plik | Co pokazuje | Czego dowodzi |
| --- | --- | --- |
| `01-memory-{w}.png` | `memory_set` z `proof/memory` → `Wynik: sukces` | pierwsza obietnica produktu działa na świeżym home bez zgody |
| `02-memory-search-{w}.png` | `memory_search` → `total: 1`, trafienie `proof/memory` | notatka naprawdę się zapisała i wraca z pamięci |
| `03-receipt-sonnet-{w}.png` | `route_receipt` dla `claude-sonnet-5-5` → `costUsd: 0.0105` | cennik zna model używany dziś, brak `unknown_model` |
| `04-receipt-haiku-{w}.png` | `route_receipt` dla `claude-haiku-5-5` → `costUsd: 0.0035` | to samo dla mniejszego modelu |
| `05-empty-test-failures-{w}.png` | `test_failures` → `ok: true`, `failures: []`, `next` | pusty stan to nie błąd i ma krok dalej |
| `06-error-consent-{w}.png` | `secret_set` → karta `IRREVERSIBLE_CONSENT_REQUIRED` | błąd pokazuje `code`, `message`, `hint` (komenda z bezwzględną ścieżką CLI) |
| `07-error-invalid-args-{w}.png` | `memory_set {key: 123}` → karta `INVALID_ARGUMENTS` | walidacja mówi, które pole poprawić; brak `Input validation error` |
| `08-state-sync-empty-{w}.png` | panel synchronizacji → „Brak zdarzeń synchronizacji" + krok dalej | świeży home nie udaje historii, puste miejsce ma podpowiedź |
| `09-memory-fusion-empty-{w}.png` | Memory Fusion → brak transferów, brak wierszy `_seed_` | trasa nie sieje już próbek bez flagi demo |
| `10-latency-empty-{w}.png` | Dostawcy AI → „Brak widocznych serii" | wykres latencji nie pokazuje `lat_seed_*` jako historii |
| `11-training-empty-{w}.png` | Sesje Treningowe → „Brak zarejestrowanych sesji treningowych" | punkty kontrolne nie pokazują `run_seed_*` |
| `12-overview-fresh-{w}.png` | Przegląd na świeżym home: skille 0, zadania 0, refleksje 0, brak banera demo | bootstrap nie pisze już historii przy pierwszym starcie |
| `13-skills-empty-{w}.png` | Skille i Ewaluacje → „Brak zapisanych skilli…" | nie ma `workspace-audit-protocol` z seeda; ekran podaje krok dalej |
| `14-tasks-empty-{w}.png` | Przestrzeń i Zadania → „Brak zadań spełniających wybrane kryterium statusu" | nie ma zadań `bootstrap_seed_01` |
| `15-reflections-empty-{w}.png` | Refleksja i Ślady → „Brak wygenerowanych raportów refleksji…" | nie ma refleksji `ses_bootstrap_seed_01` |
| `16-overview-demo-badge-{w}.png` | Przegląd z `AGENT_ENV_DEMO=1` → fioletowy baner „Dane demo — nie Twoja historia pracy" | próbki bootstrapu wychodzą tylko z flagą i są oznaczone |

Sprawdzone programowo na tej samej instancji: na żadnej z czterech szerokości
`document.documentElement.scrollWidth` nie przekracza `clientWidth`
(375, 768, 1440, 2560 px), a w treści widoków nie ma ciągu `_seed_`.

Zrzuty 12–16 pochodzą z trzech instancji tej samej wersji: świeży home bez
flagi (12–15), świeży home z `AGENT_ENV_DEMO=1` (16). Każda instancja dostała
własne hasło operatora przez `POST /api/auth/claim`.

Regresja znaleziona i naprawiona w poprzedniej rundzie: tabela „Hot-Synced Sessions"
w panelu synchronizacji miała 497 px i rozpychała stronę o 21 px na 375 px.
Teraz przewija się we własnym boksie; pilnuje tego suita 76f.
