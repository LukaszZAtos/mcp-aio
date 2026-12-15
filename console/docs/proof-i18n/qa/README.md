# Kontrola jakości tłumaczeń w przeglądarce

Przegląd wszystkich **912 widoków**: 38 tras × 6 języków (EN, PL, DE, ES, UK, FR)
× 4 szerokości (375, 768, 1024, 1440 px), na produkcyjnym buildzie konsoli
(`npm run build`) w Chromium 141.0.7390.37.

Sprawdzone: przycięcie tekstu wielokropkiem, text nachodzący na przyciski i ikony,
przyciski zmieniające wysokość przez dłuższe słowa (DE, ES, UK, FR vs EN) i
overflow dokumentu. Zrzuty wszystkich 912 widoków leżą w
`../shots/<trasa>-<język>-<szerokość>.png`.

## Wynik

- Przed poprawkami: **5 klas problemów** (poniżej), ok. **350 zgłoszeń widoków**
  (część widoków miała po dwa zgłoszenia: np. FR Overview 1440 miał i stopkę, i
  nakładanie się nagłówka).
- Po poprawkach: bramka `npx tsx scripts/i18n-widths.mts` →
  **912 widoków, 0 overflow, 0 nakładek przycisków, 0 przycięć wielokropkiem
  względem EN, 0 zmian wysokości przycisków w stopce/nagłówku**.
- Motywy: wszystkie 8 (`phosphor`/Retro terminal, `paper`, `graphite`, `sand`,
  `nord`, `contrast`, `solarized`, `pastel`) sprawdzone na 8 widokach
  wzorcowych — **0 overflow, 0 nakładek, stopka 48 px**; wyniki w
  [`themes.md`](themes.md). Żaden problem nie był zależny od palety.

## Tabela znalezionych i naprawionych przypadków

| Język | Trasa | Szerokość | Problem (przed) | Naprawa | Przed / po |
| --- | --- | ---: | --- | --- | --- |
| FR | wszystkie (np. `overview`) | 375–1440 | Przyciski stopki „Phosphore : Orange” i „Se déconnecter” miały 64 px (3 linie) zamiast 48 px w EN; słowa łamane w środku („PHOSPHOR E”, „déconne cter”). Występowało w 152 widokach FR. | Krótszy przycisk wylogowania: `app.logout` = „Quitter” (FR); stopka: `flex-wrap` + `whitespace-nowrap`/`shrink-0` na przyciskach; etykieta motywu z `min-w-0`/`truncate`. Przyciski mają teraz 1 linię (32 px) w każdym języku. | [`before/overview-fr-1440.png`](before/overview-fr-1440.png) → [`after/overview-fr-1440.png`](after/overview-fr-1440.png) |
| FR / DE / ES / UK / PL / EN | wszystkie trasy | 1024 (także 768/1440) | Długi tytuł trasy (`h1`) i przycisk akcji przepychały pole szukania pod pasek „Synchronisation d’état / Statusabgleich” — nakładanie się przycisków w nagłówku; w 1024 px 156 widoków (38 ES, 38 FR, 36 UK, 28 DE, 10 EN, 6 PL). | `h1` ma `min-w-0 truncate` + `title` (pełny tytuł w tooltipie); lewa grupa `flex-1 min-w-0`; prefiks „MCP-AIO /” i wyszukiwarka pokazują się od `xl` (1280 px); licznik sesji/kart paska synchronizacji chowa się poniżej `xl`; przycisk akcji zostaje od `lg` (wymóg testu 75a). | [`before/product-de-768.png`](before/product-de-768.png) → [`after/product-de-768.png`](after/product-de-768.png); [`before/overview-fr-1024.png`](before/overview-fr-1024.png) → [`after/overview-fr-1024.png`](after/overview-fr-1024.png) |
| DE, ES, UK, FR | `optimization-journal` | 1024 | Poziomy overflow dokumentu: DE +3 px, UK +22 px, FR +28 px, ES +72 px — przycisk „Analizar las secuencias de macro-herramientas” wystawał z karty, a w prawym panelu tytuł łamał się po jednej literze. | Baner: `flex-col xl:flex-row` (przyciski pod tytułem poniżej 1280 px), lewa kolumna `min-w-0 flex-1`; prawy panel: `flex-wrap` + `min-w-0 flex-1` na nagłówku inspektora. | [`before/optimization-journal-es-1024.png`](before/optimization-journal-es-1024.png) → [`after/optimization-journal-es-1024.png`](after/optimization-journal-es-1024.png) |
| ES, FR | `skill-matrix` | 1024 | Overflow dokumentu: ES +4 px, FR +16 px — przyciski „Auto-Assign Training” / „Attribuer automatiquement…” z `whitespace-nowrap shrink-0` nie mieściły się w wąskiej kolumnie. | Usunięte `whitespace-nowrap shrink-0`, dodane `text-center` — tekst przycisku zawija się w kolumnie zamiast ją rozpychać. | [`before/skill-matrix-fr-1024.png`](before/skill-matrix-fr-1024.png) → [`after/skill-matrix-fr-1024.png`](after/skill-matrix-fr-1024.png) |
| FR | `health` | 375–1440 | Chip „Toutes les compétences” przycięty (`max-w-[140px]`, brakowało 8 px) oraz „Aucune utilisation de compétence enregistrée” ucięte `truncate` w kafelku (4 widoki). | `max-w-[200px]` + `title` na chipie; akapit w kafelku `break-words` zamiast `truncate`. | [`before/health-fr-1440.png`](before/health-fr-1440.png) → [`after/health-fr-1440.png`](after/health-fr-1440.png) |
| PL, DE, ES, UK | `overview` | 375, 1440 | Etykiety KPI w podsumowaniu („Wzrost skuteczności (Success Lift)”, „Zuwachs der Erfolgsquote”, „Mejora de la tasa de éxito”, „Приріст успішності”) ucięte wielokropkiem, choć EN „Success lift” się mieścił (8 widoków). | `title` z pełną etykietą na wszystkich czterech etykietach KPI; tekst nadal mieści się w układzie kafelka. | brak osobnego zrzutu — 4 etykiety w `overview`, pokryte bramką |
| PL, DE, ES, UK, FR | `agent-setup` | 768, 1024, 1440 | Kroki kreatora („3. Reguły Bezpieczeństwa”, „3. Sicherheitsregeln”, „3. Правила безпеки”, „3. Règles de sécurité”, „1. Identité et variables d’environnement”) i podtytuł „Bereit zum Speichern / Готово до збереження” przycięte `truncate` bez tooltipa (20 widoków). | `min-w-0 flex-1` na bloku tekstu przycisku kroku + `title` z pełnym tytułem i podtytułem. | [`before/agent-setup-de-1024.png`](before/agent-setup-de-1024.png) → [`after/agent-setup-de-1024.png`](after/agent-setup-de-1024.png) |
| DE, ES, UK | `mcp-catalog` | 1024 | Linia metadanych narzędzia („environment · ~55 tok · 1 Aufrufe (18 ms)”) ucięta `truncate` bez pełnej treści (3 widoki). | `title` z pełnym tekstem metadanych na wierszu. | [`before/mcp-catalog-de-1024.png`](before/mcp-catalog-de-1024.png) → [`after/mcp-catalog-de-1024.png`](after/mcp-catalog-de-1024.png) |
| DE | `coordination-hub` | 768 | Przycisk „SHA-256 kopieren” rósł z 22 px (EN „Copy SHA-256”) do 38 px (2 linie) i łamał się w nagłówku karty. | `shrink-0 whitespace-nowrap` na przycisku kopiowania odcisku. | [`before/coordination-hub-de-768.png`](before/coordination-hub-de-768.png) → [`after/coordination-hub-de-768.png`](after/coordination-hub-de-768.png) |
| FR | `overview` i inne trasy | 1024 | Po pierwszej poprawce nagłówka `h1` kurczył się do „V…” (26 px), bo pasek synchronizacji z licznikiem sesji i przycisk akcji zajmowały prawie całą szerokość. | Pasek synchronizacji pokazuje licznik sesji/kart od `xl`; tytuł dostaje 170 px i ucina się z `title` (pełna treść w tooltipie); brak nakładania, stopka 1-liniowa. | [`before/overview-fr-1024.png`](before/overview-fr-1024.png) → [`after/overview-fr-1024.png`](after/overview-fr-1024.png) |

## Automatyczna bramka

`console/scripts/i18n-widths.mts` (ten sam skrypt co bramka szerokości, bez
drugiego narzędzia) sprawdza teraz dodatkowo na każdym z 912 widoków:

1. **Nakładanie się przycisków** — para widocznych kontrolek, których
   prostokąty (przycięte przez przewijane/ukryte przodki) nachodzą na siebie
   o więcej niż 3 px; kontrolki poza ekranem i w zamkniętym szufladowym menu
   telefonu nie są liczone.
2. **Przycięcie wielokropkiem względem EN** — element z `text-overflow: ellipsis`
   i ukrytym nadmiarem, który w EN się mieścił, a w innym języku jest ucięty;
   wyjątek to element z atrybutem `title` (pełna treść w tooltipie) i dane
   identyczne we wszystkich językach (np. nazwy narzędzi MCP).
3. **Wysokość kontrolek w stopce i nagłówku** — kontrolka w `aside` lub
   `header`, która ma więcej linii i co najmniej 8 px więcej wysokości niż ta
   sama kontrolka w EN.

Wynik zapisywany jest w `docs/proof-i18n/widths.md` (sekcja „Layout QA”) i w
`docs/proof-i18n/widths-observed.json` (`layoutFindings`, `layoutRows`,
`layout`). Bramka kończy się błędem przy pierwszym zgłoszeniu — bez budżetu i
bez wyjątków per trasa.

## Odtworzenie

```sh
cd console
npm run build
npx tsx scripts/i18n-widths.mts
```

Pełny przebieg: 38 tras × 6 języków × 4 szerokości = 912 widoków; na maszynie
bez bibliotek systemowych ustaw `I18N_WIDTHS_BROWSER`, `LD_LIBRARY_PATH`,
`FONTCONFIG_FILE` i `I18N_WIDTHS_ARGS=--no-sandbox` (jak w
`docs/proof-i18n/fr/README.md`).
