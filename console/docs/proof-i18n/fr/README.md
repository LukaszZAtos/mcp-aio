# Dowody francuskiego

Katalog, trasy, bramki i zrzuty dla piątego języka konsoli (forma grzecznościowa
„vous”). Wszystko w tym
katalogu powstało z poleceń, które są tu zapisane — żadna liczba nie jest
przepisana ręcznie.

| Plik | Co zawiera | Skąd |
| --- | --- | --- |
| `audit.md` | 38 tras po francusku: klucze widoczne, nieużyte, angielskie, polskie, niemieckie i hiszpańskie pozostałości, overflow | `npx tsx scripts/i18n-fr-audit.mts` |
| `audit-observed.json` | te same pomiary w JSON, z `htmlLang` i znacznikiem czasu | j.w. |
| `shots/` | trzy zrzuty: Overview, Dojo, Cost Attribution, 1440×950, `?lang=fr` | j.w. |
| `english-terms.md` | terminy zostawione po angielsku i uzasadnienie każdej grupy | ręcznie, na podstawie allowlisty i audytu |

## Katalog

```
$ npx tsx scripts/i18n-fr-parts.mts
fr parts: 25 file(s), 6030 / 6030 keys translated, 0 pending
$ npx tsx scripts/i18n-build.mts
i18n build: 6030 keys (378 hand-written, 5652 extracted), de 6030/6030, es 6030/6030, uk 6030/6030, fr 6030/6030, 0 gaps
```

- PL 6 030, EN 6 030, DE 6 030, ES 6 030, FR 6 030 — ten sam zbiór, zero
  pustych wartości, zero zmienionych slotów `{n}`.
- Partie `scripts/i18n-fr/part-01.json` … `part-25.json`: 25 plików w
  kolejności katalogu niemieckiego (6 026 kluczy katalogu + cztery klucze
  interfejsu: `language.fr`, `settings.languageFrNote` po stronie FR oraz
  `language.uk`, `settings.languageUkNote` scalone z `uk`).
- `scripts/i18n-fr-allow-english.json`: 119 kluczy, w których francuski string
  jest identyczny z angielskim (nazwy języków i motywów, terminy techniczne,
  słowa o tej samej pisowni, literały). Allowlisty DE/ES/UK dostały `language.fr`.
- `scripts/i18n-fr-audit-allow-english.json`: frazy, które mogą się pokazać na
  ekranie francuskim bez tłumaczenia (`MCP tool call` i etykiety parametrów,
  które serwer buduje po angielsku w `src/server/training-sessions.ts`).
- `src/lib/locales/fr.ts` jest generowany przez `i18n-build.mts`; build pada na
  brakującym kluczu, nadmiarowym kluczu, pustej wartości, przesuniętym slocie
  `{n}`, duplikacie i angielskim stringu poza allowlistą.
- `fr` jest w `Lang`, `LANGS`, `CATALOGS`, `localeId` (`fr-FR`), w
  `ServerLang` i `SeedLang` (rekordy demo po angielsku, jak `de`/`es`), w
  `public/theme-boot.js` (język, tytuł i opis przed pierwszym malowaniem) oraz w
  selektorze ustawień (`settings.languageFrNote`).

## Bramki

| Bramka | Wynik |
| --- | --- |
| `npx tsx scripts/i18n-fr-parts.mts` | 25 plików, 6030/6030 kluczy, 0 błędów |
| `npx tsx scripts/i18n-build.mts` | 6030 kluczy, `fr 6030/6030`, 0 gaps |
| `npx tsc --noEmit` | 0 błędów |
| `npm test` | 87/87 (`ALL 87 ALL-IN-ONE MCP PLATFORM TEST SUITES PASSED`) |
| `npm run verify:docs` (`agent-env-mcp-server/`) | wszystkie linki, kotwice i liczby zgodne z rejestrem (29 plików) |
| `npx tsx scripts/i18n-fr-audit.mts` | 38 tras: 0 english, 0 polish, 0 german, 0 spanish, 0 overflow — `audit.md` |
| `npx tsx scripts/i18n-widths.mts` | 38 tras × 4 szerokości (375/768/1024/1440) × 6 języków = 912 przypadków, 0 overflow, 0 polskich słów i liter w EN, 0 ustaleń Layout QA — `../widths.md` |
| `AXE_LANG=fr AXE_THEME=all npx tsx scripts/axe-scan.mts` | 0 naruszeń, 38 tras × 8 motywów, FR — `docs/proof-ui/axe-report-fr.md` |
| `AXE_THEME=all npx tsx scripts/axe-scan.mts` | 0 naruszeń, 38 tras × 8 motywów, EN — `docs/proof-ui/axe-report.md` |
| `npx tsx scripts/ui-density.mts` | 8 kart na pierwszym ekranie, 0 przyciętych etykiet nawigacji, 0 naruszeń axe — `docs/proof-ui/density-first-screen.md` |

## Odtworzenie z opublikowanego stanu

```sh
git clone --branch main https://github.com/LukaszZAtos/mcp-aio.git /tmp/check
cd /tmp/check/console && npm ci
npx tsx scripts/i18n-fr-parts.mts              # 25 plików, 6030/6030, 0 pending
npx tsx scripts/i18n-build.mts                 # 6030 keys, de/es/uk/fr 6030/6030, 0 gaps
npx tsc --noEmit && npm test                   # 87/87
npm run build
npx tsx scripts/i18n-fr-audit.mts              # 38 tras fr, 0 EN/PL/DE/ES, 0 overflow
npx tsx scripts/i18n-widths.mts                # 6 języków, 912 przypadków, 0 overflow
AXE_LANG=fr AXE_THEME=all npx tsx scripts/axe-scan.mts   # FR, 0 naruszeń
AXE_THEME=all npx tsx scripts/axe-scan.mts               # EN, 0 naruszeń
npx tsx scripts/ui-density.mts
cd ../agent-env-mcp-server && npm ci && npm run verify:docs
```

Skrypty przeglądarkowe (`i18n-fr-audit`, `i18n-widths`, `axe-scan`,
`ui-density`) potrzebują Chromium (workflow CI instaluje je w kroku
`Install Chromium with the libraries it needs`). Na maszynie bez bibliotek
systemowych ustaw `I18N_WIDTHS_BROWSER`/`UI_PROOF_BROWSER` na plik
przeglądarki; w kontenerze z użytkownikiem bez uprawnień dodaj
`I18N_WIDTHS_ARGS=--no-sandbox` dla `i18n-widths` i `i18n-fr-audit`.
`npm test` to jedna suita `tests/self-improvement.test.ts` (87 suit), która
kilka sekund czeka na wynik partii zadań mocka; na zimno może wrócić jako
`failed`, a kolejne uruchomienie daje 87/87.
