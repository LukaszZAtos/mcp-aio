# R602 — przegląd wizualny sześciu języków i trzech paneli konsoli

Najnowszy funkcjonalny commit: `985228bbc3a367d0e71df9cefe1a670b6443386e` (`985228b`, „keep root / in English regardless of browser language”).
Poprzednie commity R602: `e80653f9b9c21051a3fc70b7667650537d8f1299` (odświeżenie zrzutów hero i build id), `8daf2da5731a2dfe0d25b6b9b21b88243d73346f` (ścieżki językowe, zwijanie wydań, poprawki paneli konsoli).

CI: run `53106953713` — **success** (34/34 zadań; także Site images, Distribution, Server startup and memory gate i Lighthouse: success).
Deploy produkcyjny: **succeeded** — operation id `155b7a65-e9cd-42ab-ad0f-8d70cf3e33c0` (`r602-visual-check-20270101-03`), środowisko production opublikowane (`published: true`).
Live build id: `6f79d4833bfeedf5` (entry `/assets/index-jD1pbEyo.js`), zgodny z main (`985228b`).
Live check: `node scripts/check-site-build.mjs --wait-for-live` — PASS; `EXPECTED_BUILD_ID=6f79d4833bfeedf5 node scripts/live-content-check.mjs` — ALL CHECKS PASSED.
Sześć stron live: `/` (en), `/pl/`, `/de/`, `/es/`, `/fr/`, `/uk/` — HTTP 200, poprawny `<html lang>`, lokalizowany tytuł, nagłówek H1, nawigacja i zrzut konsoli w hero.

## Zrzuty stron live (1440×900, przeglądarka z `locale=pl-PL`)

Każda strona przeszła przewinięcie przez wszystkie 45 sekcji (leniwe sekcje zamontowane), bez błędów konsoli, błędów strony, nieudanych żądań i zepsutych obrazków. Szerokość dokumentu nie przekracza okna (1425 px przy 1440 px).

![Strona główna EN](R602-visual-check-6-languages/live-en.png)
![Strona PL](R602-visual-check-6-languages/live-pl.png)
![Strona DE](R602-visual-check-6-languages/live-de.png)
![Strona ES](R602-visual-check-6-languages/live-es.png)
![Strona FR](R602-visual-check-6-languages/live-fr.png)
![Strona UK](R602-visual-check-6-languages/live-uk.png)

### Co było źle i co poprawiono na stronach

1. **Adresy językowe `/pl/`, `/de/`, `/es/`, `/fr/`, `/uk/` nie były prawdziwymi stronami głównymi** — renders się jako 404 albo tylko przez `?lang=`. Dodano `langFromPath`, `isHomePath`, `languageUrl` (`src/i18n/meta.ts`), routing w `App.tsx`, `Nav.tsx` i SSR w `src/worker/app.ts`; `/<lang>/` i `/en/` działają, a `?lang=xx` nadal jest zgodne.
2. **`/` pokazywał polski interfejs w przeglądarce z `pl-PL`** (wykryte w tej rundzie na live). `detectLang()` w `src/i18n/index.tsx` brał język przeglądarki dla `/`. Teraz `/` zawsze jest angielskie (chyba że jawnie podano `?lang=`), a `/<lang>/` zawsze ma swój język. Test regresyjny w `console/tests/r602-visual-check.test.ts` sprawdza `/` z zapisanym `de` i przeglądarką `pl-PL`.
3. **Sekcja wydań była ogromną kolumną (v0.1.76 ma 298 zmian)**. Dodano `src/sections/release-fold.ts`: pierwsze maks. 3 zmiany (do 4500 znaków) zostają inline, reszta trafia do zamkniętego `<details data-release-more>`, z lokalizowanym podpisem we wszystkich sześciu językach („Pokaż pozostałe 296 zmian”, „Show the other 296 changes” itd.). Wysokość sekcji `#whats-new` to teraz 5648 px zamiast ponad 250 000 px.
4. **Surowe znaczniki `**bold**` w wydaniach**. `RichText` parsuje teraz `**bold**` jako `<strong>` (widać pogrubione nagłówki typu „R582-003 tests and docs:”), a backticki nadal jako `<code>`.
5. **Lista utwardzeń w sekcji bezpieczeństwa wychodziła z kolumny**. `<ul>` ma teraz `grid-cols-1` i `min-w-0 break-words [overflow-wrap:anywhere]`; wszystkie 78 pozycji mieści się w prawej kolumnie (prawa krawędź 1272 px < 1440 px).

![Wydania — zwinięte zmiany EN](R602-visual-check-6-languages/section-releases-fold-en.png)
![Wydania — zwinięte zmiany PL](R602-visual-check-6-languages/section-releases-fold-pl.png)
![Lista utwardzeń bezpieczeństwa PL](R602-visual-check-6-languages/section-security-pl.png)

## Zrzuty paneli konsoli (realne dane API)

Zrzuty wykonane z lokalnej konsoli na prawdziwych danych API (11 wywołań nagłówkowych, 4 odrzucenia `-32020`, 3 skonfigurowane budżety, 1 wiersz audytu odrzucenia, 1 zbudowany pakiet kontekstu, rozliczenie 900/863/37).

![Metering nagłówków R601](R602-visual-check-6-languages/console-header-metering-r601.png)
![Limit kosztu per klucz R591](R602-visual-check-6-languages/console-key-budget-r591.png)
![Rozliczenie pakietu kontekstu R600](R602-visual-check-6-languages/console-context-pack-r600.png)

### Co było źle i co poprawiono w konsoli

1. **Metering nagłówków (R601)**: rozbicie na dwie tabele było w dwóch kolumnach (`lg:grid-cols-2`) i przy 1024 px ściskało tabelę. `HeaderMeteringPanel.tsx` układa rozbicie pionowo (`grid min-w-0 gap-3`), tabela i badge `-32020 · Odrzucone: 4` mieszczą się w całości.
2. **Limit kosztu per klucz (R591)**: polski widok pokazywał surowe angielskie wyliczenia (`calls (2 / 2 calls)`, `okres day`, `tryb enforce`). Dodano lokalizację wymiarów, jednostek, okresu, trybu i limitów (`PERIOD_KEYS`, `MODE_KEYS`, `LIMIT_KEYS`, `formatLimitValue`) oraz `console/src/lib/cost-reasons.ts`; widok pokazuje `limit: wywołania (2 / 2) · polityka: wywołania 2 · tokeny 5000 · USD $5.00 · okres dzień · tryb egzekwowany · ostrzeżenie 80% · odnowienie: 1.01.2027, 19:00:00` oraz `okres: dzień · tryb: egzekwowany`.
3. **Polska typografia w widoku Koszty**: poprawiono brakujące diakrytyki i błędne formy mnogie (m.in. `Wywołania`, `Pozostało`, `usuń budżet`, `Zapisz budżet`, `budżetu`, `mało próbek`, `egzekwowany`, `tylko raport`, `Dodaj limit narzędzia`, `Każdy zakres musi mieć nazwę`). Dodano klucz `costs.budget.reason.perTokenPeriodBudget` i podniesiono liczbę kluczy do 9194 we wszystkich miejscach.
4. **Rozliczenie pakietu kontekstu (R600)**: liczba tokenów sekcji była sklejaną formą „223 tokeny”; teraz jest etykietą `tokeny: 223`, poprawną dla każdej polskiej formy mnogiej. Widać też `uwzględniono: 2/2 · obcięto: 1`.
5. **Zrzuty hero konsoli** odświeżono po zmianach UI konsoli (`public/images/hero/console-overview-*.png`, `src/hero.generated.json`) i zaktualizowano `src/build-id.ts`; `check-screenshots --check`, `check-images` i `check-budget` przechodzą.

## Testy i bramki uruchomione lokalnie przed pushem

- `cd console && npx tsx tests/r602-visual-check.test.ts` — PASS (ścieżki językowe, `/` po angielsku, zwijanie wydań, RichText bold, lista bezpieczeństwa, panel meteringu, polskie teksty i odrzucenia budżetu).
- `cd console && npm run lint` (czyli `tsc --noEmit`) — PASS.
- `npm run typecheck` (root) — PASS.
- `node scripts/build-id.mjs --check`, `node scripts/check-screenshots.mjs --check`, `npm run build` (w tym `check-images` i `check-budget`) — PASS; build id `6f79d4833bfeedf5`.
- `node scripts/check-site-build.mjs --wait-for-live` — PASS.
- `EXPECTED_BUILD_ID=6f79d4833bfeedf5 node scripts/live-content-check.mjs` — RESULT: ALL CHECKS PASSED.
- Przeglądarka (Playwright) na live: 6 stron × 200, 45/45 sekcji, 0 błędów konsoli, 0 błędów strony, 0 nieudanych żądań, 0 zepsutych obrazków; zwinięte wydania mają 1 `<details data-release-more>` (zamknięty) z lokalizowanym podpisem; lista bezpieczeństwa bez wychodzenia poza kolumnę.

## Uwaga o konsoli przeglądarki na preview

Na hoście preview skrypt proxy Cloudflare dokłada własny komunikat CSP i ostrzeżenie formularza hasła; aplikacja nie generuje błędów, a wszystkie wywołania API konsoli zwracają 200. Na live sześć stron ma czystą konsolę (0 błędów).
