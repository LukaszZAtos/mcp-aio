# Dowody ukraińskiego

Katalog, trasy i bramki dla piątego języka konsoli. Wszystko w tym katalogu
powstało z poleceń zapisanych niżej — żadna liczba nie jest przepisana ręcznie.

| Plik | Co zawiera | Skąd |
| --- | --- | --- |
| `audit.md` | 38 tras po ukraińsku: klucze widoczne, nieużyte, angielskie, polskie i niemieckie pozostałości, overflow | `npx tsx scripts/i18n-uk-audit.mts` |
| `audit-observed.json` | te same pomiary w JSON, z `htmlLang` i znacznikiem czasu | j.w. |
| `shots/` | trzy zrzuty: Overview, Dojo, Cost Attribution, 1440×950, `?lang=uk` | j.w. |
| `validator.txt` | wynik builda i walidatora części: 6 028 / 6 028 kluczy, 0 pending | `npx tsx scripts/i18n-build.mts` + `npx tsx scripts/i18n-uk-parts.mts` |
| `axe-uk.log` | pełny przebieg `AXE_LANG=uk AXE_THEME=all`: 0 naruszeń na 38 trasach × 8 motywach | `AXE_LANG=uk AXE_THEME=all npx tsx scripts/axe-scan.mts` |
| `english-terms.md` | terminy zostawione po angielsku i uzasadnienie każdej grupy | ręcznie, na podstawie allowlist i audytu |

## Katalog

```
$ npx tsx scripts/i18n-build.mts
i18n build: 6028 keys (376 hand-written, 5652 extracted), de 6028/6028, es 6028/6028, uk 6028/6028, 0 gaps

$ npx tsx scripts/i18n-uk-parts.mts
uk parts: 9 file(s), 6028 / 6028 keys translated, 0 pending
```

- Przed integracją UI walidator na 9 partiach `scripts/i18n-uk/part-01.json` …
  `part-09.json` dawał `6026 / 6026 keys translated, 0 pending` (commit
  `8da7f5f`). Integracja dodaje dwa klucze interfejsu — `language.uk`
  („Українська”) i `settings.languageUkNote` — do `scripts/i18n-base.json` oraz
  wszystkich katalogów i partii, więc komplet ma teraz **6 028** kluczy. Każdy
  katalog (PL, EN, DE, ES, UK) ma ten sam zbiór, zero pustych wartości, zero
  zmienionych slotów `{n}` i zero angielskich stringów poza allowlistą.
- `scripts/i18n-uk-allow-english.json`: 15 wpisów (doszedł `language.uk`; nazwy
  języków i motywów, terminy techniczne, literały i przykłady).
  `scripts/i18n-de-allow-english.json` i `scripts/i18n-es-allow-english.json`
  też dostały `language.uk`.
- Partie `scripts/i18n-uk/part-01.json` … `part-09.json` są w tej samej
  kolejności co `scripts/i18n-de/*.json`; build pada na brakującym kluczu,
  nadmiarowym kluczu, pustej wartości, przesuniętym slocie `{n}`, duplikacie i
  angielskim stringu poza allowlistą.
- `uk` jest wpięty jak `de` i `es`: `Lang`, `LANGS`, `CATALOGS`, selektor w
  `SettingsModal` (z notką `settings.languageUkNote`), `localeId` (`uk-UA`),
  `theme-boot.js` (język przed pierwszym malowaniem, tytuł i opis strony),
  `src/server/i18n-server.ts`, `seed-lang.ts`, `AXE_LANG`, `i18n-widths` i
  testy (`tests/self-improvement.test.ts`). `fr` nie został dodany do UI.

## Bramki

| Bramka | Wynik |
| --- | --- |
| `npx tsx scripts/i18n-build.mts` | 6 028 kluczy, de 6 028/6 028, es 6 028/6 028, uk 6 028/6 028, 0 gaps |
| `npx tsx scripts/i18n-uk-parts.mts` | 9 plików, 6028/6028 kluczy, 0 pending |
| `npx tsc --noEmit` | 0 błędów |
| `npm test` | 87/87 (`ALL 87 ALL-IN-ONE MCP PLATFORM TEST SUITES PASSED`) + `ALL GATEWAY 2.0 TESTS PASSED` |
| `npm run verify:docs` (`agent-env-mcp-server/`) | 29 plików, wszystkie linki, kotwice i liczby zgodne z rejestrem |
| `npx tsx scripts/i18n-uk-audit.mts` | 38 tras, 0 angielskich, 0 polskich, 0 niemieckich, 0 overflow — `audit.md` |
| `npx tsx scripts/i18n-widths.mts` | 38 tras × 4 szerokości × 5 języków = 760 przypadków, 0 overflow, 0 polskich słów i liter w EN — `../widths.md` |
| `AXE_LANG=uk AXE_THEME=all npx tsx scripts/axe-scan.mts` | 0 naruszeń, 38 tras × 8 motywów, UK — `../proof-ui/axe-report-uk.md`, log w `axe-uk.log` |
| `AXE_THEME=all npx tsx scripts/axe-scan.mts` | 0 naruszeń, 38 tras × 8 motywów, EN — `../proof-ui/axe-report.md` |
| `npx tsx scripts/ui-density.mts` | 8 kart na pierwszym ekranie, 378 stopów Tab z pierścieniem, 0 naruszeń axe |

`npm run check:facts` w katalogu głównym nie należy do tej zmiany i zgłasza
istniejącą rozbieżność `page=0.1.61 repo=0.1.62` (`src/facts.ts` vs
`console/package.json`); wersji nie ruszano zgodnie z zakresem etapu UK.

## Odtworzenie z opublikowanego stanu

```sh
git clone --branch main https://github.com/LukaszZAtos/mcp-aio.git /tmp/check
cd /tmp/check/console && npm ci
npx tsx scripts/i18n-build.mts            # 6028 keys, de/es/uk 6028/6028, 0 gaps
npx tsx scripts/i18n-uk-parts.mts         # 9 plików, 6028/6028, 0 pending
npx tsc --noEmit && npm test              # 87/87 + gateway
npm run build
npx tsx scripts/i18n-uk-audit.mts         # 38 tras uk, 0 EN/PL/DE, 0 overflow
npx tsx scripts/i18n-widths.mts           # 5 języków, 760 przypadków, 0 overflow
AXE_THEME=all npx tsx scripts/axe-scan.mts
AXE_LANG=uk AXE_THEME=all npx tsx scripts/axe-scan.mts   # UK, 0 naruszeń
npx tsx scripts/ui-density.mts
cd ../agent-env-mcp-server && npm ci && npm run verify:docs
```

Skrypty przeglądarkowe (`i18n-uk-audit`, `i18n-widths`, `axe-scan`,
`ui-density`) potrzebują Chromium (workflow CI instaluje je w kroku `Install
Chromium with the libraries it needs`). Na maszynie bez bibliotek systemowych
skrypty uruchamia się z `I18N_WIDTHS_BROWSER`/`UI_PROOF_BROWSER` wskazującym na
przeglądarkę. `npm test` to suita `tests/self-improvement.test.ts` (87 suit) i
`tests/agent-ux-gateway.test.ts`; na zimno pierwsza partia mocka może wrócić
jako `failed`, a kolejne uruchomienie daje 87/87.
