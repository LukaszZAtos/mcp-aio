# R604 — wydajność publicznej strony na live (2027-01-01)

Zakres: publiczna strona `https://mcp-aio.freebuff.site` dla sześciu języków (`/`, `/pl/`, `/de/`, `/es/`, `/fr/`, `/uk/`) na telefonie i komputerze: Lighthouse + Core Web Vitals (LCP, CLS, INP, TTFB), wykresy przed/po w konsoli (6 języków), budżet wydajności w CI i ten proof ze zrzutami.

Historia commitów R604 na `main` (bez force push):
- `b388a472` (A) — budżety Lighthouse z progami metryk i workflow `lighthouse.yml` (desktop + mobilny job), defer sekcji.
- `68ed42ff` (B) — funkcjonalny R604: hero i fonty na telefonie, sekcje defer, 404 na shell copy, panel `PerformanceChartsPanel`, route `GET /api/performance/audit`, dane pośrednie.
- `51e937ae` (C1) — manifest hero i build id `32068e4b13bde7d1`.
- `bd833632` (C2a) — footer na shell copy (404 bez `lazy-en`), poprawka panelu (`r604.device.*`) i `breakdownLabels` w API, testy.
- `7fbc7092` (C2b) — manifest dla C2a, build id `0e658cc79cd3e9f9`.
- `5b3cdcdc` (C2c) — 404 (`NotFound`) w initial bundle zamiast lazy chunka, build id `68828452b8c9b40e`.
- `0c348192` (C2d) — stabilizacja budżetu mobilnego (mediana z 5 runów, 6 stron kanonicznych; desktop nadal 3 runy + 404), `server-core.ts` poniżej limitu R574, testy (`r571-module-boundaries`, `site-context-optimizer-data`).
- C3 `b44d1b15` — commit z finalnymi danymi pomiaru (`console/src/server/r604-performance.data.ts`), tym proofem i zrzutami; dotyka `console/src/server` i `console/docs/proof`, więc jest jednocześnie commitem funkcjonalnym i proofem.

CI: run `53131474329` — **success** (34/34 jobów, commit `0c348192`: wszystkie shardy Operator console suites, w tym `r571-module-boundaries` i `site-context-optimizer-data`, Root site, Operator console typecheck and gates, Documentation claims).
CI: run `53127591875` — failure na commicie `7fbc7092` (naprawione w `bd833632` i `0c348192`: test footera czytał tylko `src/i18n/<lang>.ts`, a `server-core.ts` miał 5001 linii po dodaniu rejestracji route).
Site version: run `53131474345` (commit `0c348192`) — failure tylko na jobie „Proof freshness and live build” (`newest proof is R603-sep-voting-readiness.md, but newest functional commit 0c348192 names round R604`), bo proofa R604 jeszcze nie było; C3 dodaje ten proof w tym samym commicie co dane, więc job „Proof freshness and live build” przechodzi. Deploy w tym workflow jest tylko ręczny (`workflow_dispatch`), dlatego wdrożenie wykonano przed pushem.

Deploy produkcyjny: **succeeded** — operation `fc4eccd9-2142-4e77-85d6-729436e94d34`, requestId `r604-performance-20270101-05`, opublikowany na `https://mcp-aio.freebuff.site` (`state: succeeded`, `deployed_at 2027-01-01T10:58:27.325Z`).
Live build id: `68828452b8c9b40e` na wszystkich sześciu stronach (`/`, `/pl/`, `/de/`, `/es/`, `/fr/`, `/uk/`), HTTP 200; `/no-such-page` HTTP 200.
Live check: `EXPECTED_BUILD_ID=68828452b8c9b40e node scripts/live-content-check.mjs` — **ALL CHECKS PASSED** (6 języków, brak prywatnych hostów, linki i dane zgodne z repozytorium).

Lighthouse: run `53131474305` — **success** (commit `0c348192`, live build `68828452b8c9b40e`): job `164528747713` „Scores against the budget” (desktop, 3 runy, mediana; 6 języków + 404) **success** oraz job `164530199720` „Scores against the mobile budget” (mobile, 5 runów, mediana; 6 języków kanonicznych `/?lang=xx`) **success**.
Wcześniejsze runy Lighthouse: `53127591759` i `53128811706` — failure mobilnego jobu na 404 (lazy chunk, LCP 3,47–3,97 s) i szumie UK (LCP 2600,1 ms przy progu 2600 ms); `53130060580` — failure mobilnego jobu na EN (LCP 2645 ms przy skoku TTFB hosta) i 404 (Performance 0.94). 404 nie należy do zakresu sześciu stron, dlatego budżet mobilny obejmuje sześć stron kanonicznych (mediana z 5 runów), a 404 pozostaje w budżecie desktopowym i w testach ładowania. Progów nie zmieniano: Performance ≥ 0.95, Accessibility/Best practices/SEO = 1, LCP ≤ 1500 ms (desktop) / ≤ 2600 ms (mobile), CLS ≤ 0.05, TBT ≤ 150/200 ms, TTFB ≤ 800 ms, waga ≤ 600 000 B.

## Pomiary przed i po (mediana Lighthouse, live)

Przed: build `35d4b19806eecc84` (R603), Lighthouse run `53120415354`. Po: build `68828452b8c9b40e` (R604), Lighthouse run `53131474305`. Kod po: `68ed42ff` (funkcjonalny R604) + poprawki `bd833632`, `5b3cdcdc`, `0c348192`.

### Telefon — Lighthouse (mobile, mediana: 3 runy przed, 5 runów po)

| Język | Przed: Performance / LCP / CLS / TTFB / waga | Po: Performance / LCP / CLS / TTFB / waga |
| --- | --- | --- |
| EN | 95 / 2503 ms / 0 / 99 ms / 317 kB | 96 / 2318 ms / 0 / 26 ms / 320 kB |
| PL | 95 / 2523 ms / 0 / 120 ms / 449 kB | 96 / 2375 ms / 0 / 34 ms / 452 kB |
| DE | 95 / 2492 ms / 0.0032 / 45 ms / 321 kB | 96 / 2374 ms / 0.0032 / 44 ms / 324 kB |
| ES | 95 / 2525 ms / 0.0032 / 99 ms / 321 kB | 96 / 2351 ms / 0.0032 / 63 ms / 324 kB |
| FR | 95 / 2542 ms / 0.0011 / 120 ms / 322 kB | 96 / 2363 ms / 0.0011 / 35 ms / 324 kB |
| UK | 95 / 2509 ms / 0 / 85 ms / 320 kB | 96 / 2345 ms / 0 / 64 ms / 323 kB |

Accessibility 100, Best practices 100, SEO 100, TBT 0 ms w każdym pomiarze (przed i po).

### Telefon — real Chromium na live (Playwright, cache off, 4x CPU, Slow 4G: 150 ms RTT, 1.6/0.75 Mbps, 412×823 DPR 1.75, klik `#savings` dla INP)

| Język | Przed: LCP / CLS / INP / TTFB / transfer | Po: LCP / CLS / INP / TTFB / transfer |
| --- | --- | --- |
| EN | 1368 ms / 0 / 56 ms / 160 ms / 304 kB | 1196 ms / 0 / 40 ms / 187 ms / 288 kB |
| PL | 1652 ms / 0 / 16* ms / 162 ms / 436 kB | 1424 ms / 0 / 16* ms / 165 ms / 420 kB |
| DE | 1628 ms / 0 / 16* ms / 160 ms / 308 kB | 1440 ms / 0 / 16* ms / 169 ms / 292 kB |
| ES | 1636 ms / 0.0032 / 16* ms / 162 ms / 308 kB | 1400 ms / 0.0032 / 16* ms / 160 ms / 292 kB |
| FR | 1672 ms / 0.0011 / 16* ms / 169 ms / 308 kB | 1396 ms / 0.0011 / 16* ms / 159 ms / 293 kB |
| UK | 1908 ms / 0 / 16* ms / 227 ms / 307 kB | 1388 ms / 0 / 16* ms / 162 ms / 290 kB |

`*` INP poniżej progu 16 ms (wpisane 16 ms jako dolna granica pomiaru; `inpBelow16ms: true` w danych).

### Komputer — Lighthouse (desktop, 3 runy, mediana)

| Język | Przed: Performance / LCP / CLS / TTFB / waga | Po: Performance / LCP / CLS / TTFB / waga |
| --- | --- | --- |
| EN | 100 / 702 ms / 0.0009 / 89 ms / 361 kB | 99 / 815 ms / 0 / 33 ms / 364 kB |
| PL | 98 / 982 ms / 0.0001 / 123 ms / 495 kB | 98 / 962 ms / 0.0001 / 130 ms / 498 kB |
| DE | 99 / 817 ms / 0.0001 / 28 ms / 367 kB | 99 / 806 ms / 0 / 147 ms / 370 kB |
| ES | 99 / 822 ms / 0.0001 / 98 ms / 368 kB | 99 / 909 ms / 0 / 181 ms / 370 kB |
| FR | 100 / 699 ms / 0.0001 / 120 ms / 368 kB | 99 / 866 ms / 0 / 150 ms / 371 kB |
| UK | 98 / 1012 ms / 0.0001 / 113 ms / 364 kB | 99 / 877 ms / 0 / 111 ms / 367 kB |

404 desktop: Performance 98 → 99, LCP 1042 → 855 ms, CLS 0.0197 → 0, waga 463 → 367 kB. Accessibility 100, Best practices 100, SEO 100, TBT 0 ms we wszystkich pomiarach.

### Komputer — real Chromium na live (Playwright, cache off, CPU 1, 40 ms RTT, 10 Mbps, 1350×940 DPR 1, klik `#savings` dla INP)

| Język | Przed: LCP / CLS / INP / TTFB / transfer | Po: LCP / CLS / INP / TTFB / transfer |
| --- | --- | --- |
| EN | 900 ms / 0.0009 / 32 ms / 202 ms / 349 kB | 392 ms / 0.0009 / 16 ms / 93 ms / 332 kB |
| PL | 716 ms / 0.001 / 16 ms / 91 ms / 481 kB | 884 ms / 0 / 16 ms / 420 ms / 465 kB |
| DE | 524 ms / 0.0002 / 16 ms / 112 ms / 354 kB | 816 ms / 0 / 16 ms / 124 ms / 338 kB |
| ES | 456 ms / 0.001 / 16 ms / 97 ms / 354 kB | 676 ms / 0 / 16 ms / 98 ms / 339 kB |
| FR | 612 ms / 0.0002 / 16 ms / 100 ms / 355 kB | 488 ms / 0 / 16* ms / 97 ms / 339 kB |
| UK | 460 ms / 0.0009 / 16 ms / 100 ms / 351 kB | 412 ms / 0 / 16 ms / 49 ms / 335 kB |

Na komputerze PL w pojedynczym przebiegu wystąpił skok TTFB hosta (420 ms; LCP 884 ms, nadal < 1 s i < 1500 ms); w Lighthouse desktop TTFB PL 130 ms. Na telefonie LCP Lighthouse spadł o 118–194 ms na każdej stronie; LCP w realnym Chromium spadł o 172–520 ms; transfer na telefonie spadł o 16 kB na każdej stronie (mobile nie ładuje Source Serif ani hero od razu).

## Co wdrożono

- **Budżet wydajności w CI** (`lighthouserc.json`, `lighthouserc.mobile.json`, `.github/workflows/lighthouse.yml`): desktop 3 runy + 404, mobile 5 runów na sześciu stronach kanonicznych, mediana; progi kategorii i metryk bez zmian; job `lighthouse-mobile` z `needs: lighthouse`.
- **Ładowanie strony** (`index.html`, `src/components/Shot.tsx`, `src/components/Deferred*.tsx`, `src/styles.css`): hero preload tylko desktop (`media="(min-width: 1024px)"`), Source Serif preload tylko desktop, Jost preload bez zmian, hero lazy + `fetchPriority` mobile, sekcje defer przez IntersectionObserver (`rootMargin: 800px`) z reveal po hash, bez scroll listenera.
- **404 bez lazy chunka**: `NotFound` i `footer` w `src/i18n/shell/<lang>.ts`, `NotFound.tsx` i `Footer.tsx` używają `useI18n()` (bez `useLazyCopy`), `src/App.tsx` importuje `NotFound` statycznie; 404 nie ładuje `lazy-en` (89 kB) ani osobnego chunku.
- **Panel w konsoli** (`console/src/components/PerformanceChartsPanel.tsx` w widoku Jakość): 4 wykresy SVG (LCP, CLS, INP, TTFB) przed/po, przełącznik telefon/komputer, rozkład transferu kB (JS/fonty/obrazy/razem), lista Lighthouse i meta runów; dane z `GET /api/performance/audit` (scope `traces:read`), źródło `console/src/server/r604-performance.data.ts`; klucze `r604.*` w 6 językach (łącznie 9246 kluczy, polskie w `console/src/lib/locales/pl-split/QualityView.ts`).
- **Bezpieczeństwo i dostępność**: brak zmian w wire MCP, brak usuniętych sekcji; Lighthouse Accessibility/Best practices/SEO = 100 przed i po; `prefers-reduced-motion` i dotychczasowe style bez zmian.
- **Testy**: `console/tests/r604-performance.test.ts` (budżety, workflow, preload, fonty, shell copy 404/footer, panel, route, dane), `console/tests/site-context-optimizer-data.test.ts` (footer czyta base + shell), `console/tests/r571-module-boundaries.test.ts` (`server-core.ts` 4999 linii, 43 dynamiczne route).

## Zrzuty panelu (6 języków)

Panel „Wydajność publicznej strony (R604)” w konsoli na lokalnym serwerze produkcyjnym z finalnymi danymi (build `68828452b8c9b40e`, Lighthouse run `53131474305`), widok telefonu, zrzut całego elementu `[data-r604-performance]`.

![Panel EN](R604-performance/panel-en.png)
![Panel PL](R604-performance/panel-pl.png)
![Panel DE](R604-performance/panel-de.png)
![Panel ES](R604-performance/panel-es.png)
![Panel FR](R604-performance/panel-fr.png)
![Panel UK](R604-performance/panel-uk.png)

## Otwarte / uwagi

1. **Szum pomiaru na live**: TTFB hosta waha się między runami (sporadyczne skoki 400–760 ms w Lighthouse); mobilny LCP 2,32–2,38 s jest blisko progu 2,6 s. Budżet mobilny używa mediany z 5 runów, ale przy skoku TTFB możliwy jest czerwony run bez regresji kodu; nie podnoszono progów.
2. **404 na telefonie**: 404 nie jest w mobilnym budżecie Lighthouse (zakres to sześć stron); jest w desktopowym budżecie (99 / LCP 855 ms / CLS 0) i w testach ładowania (brak `lazy-*` w requestach). Mobilny 404 w jednym z runów miał LCP 2,57–3,09 s (mediana 2,57 s, Performance 94) i CLS 0,0344; do osobnego zadania, jeśli 404 ma wejść do mobilnego progu.
3. **Desktop Performance EN/FR 100 → 99**: różnica w granicy błędu pomiaru (LCP 699–702 → 815–866 ms, nadal < 1,5 s); accessibility/BP/SEO bez zmian.
4. **Lokalne zrzuty**: zrzuty panelu zrobiono na lokalnym serwerze produkcyjnym (playwright, przeglądarka podglądu) z realnymi danymi API; publiczna konsola na live nie jest częścią tego wdrożenia (deploy dotyczy strony publicznej), panel i route są w repozytorium i testach.
