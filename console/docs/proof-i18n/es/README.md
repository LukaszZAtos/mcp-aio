# Dowody hiszpańskiego (0.1.62)

Katalog, trasy i bramki dla czwartego języka konsoli. Wszystko w tym katalogu
powstało z poleceń, które są tu zapisane — żadna liczba nie jest przepisana ręcznie.

| Plik | Co zawiera | Skąd |
| --- | --- | --- |
| `audit.md` | 38 tras po hiszpańsku: klucze widoczne, nieużyte, angielskie, polskie i niemieckie pozostałości, overflow | `npx tsx scripts/i18n-es-audit.mts` |
| `audit-observed.json` | te same pomiary w JSON, z `htmlLang` i znacznikiem czasu | j.w. |
| `shots/` | trzy zrzuty: Overview, Dojo, Cost Attribution, 1440×950, `?lang=es` | j.w. |
| `english-terms.md` | terminy zostawione po angielsku i uzasadnienie każdej grupy | ręcznie, na podstawie allowlisty i audytu |

## Katalog

```
$ npx tsx scripts/i18n-build.mts
i18n build: 6026 keys (374 hand-written, 5652 extracted), de 6026/6026, es 6026/6026, 0 gaps
```

- PL 6 026 kluczy, EN 6 026, DE 6 026, ES 6 026 — ten sam zbiór, zero pustych
  wartości, zero zmienionych slotów `{n}`.
- Partie `scripts/i18n-es/part-01.json` … `part-18.json` (6 025 kluczy) są w tej
  samej kolejności co `scripts/i18n-de/*.json`; `npx tsx scripts/i18n-es-parts.mts`
  wypisuje `18 file(s), 6026 / 6026 keys translated, 0 pending`.
- Dwa klucze interfejsu (`language.es`, `settings.languageEsNote`) doszły do
  `scripts/i18n-base.json` i wszystkich katalogów. Klucz `role-4fsdg9` zniknął z
  katalogu: to była nazwa atrybutu DOM `role`, którą hiszpański tłumaczył na
  `rol`, więc axe zgłaszał `aria-allowed-attr` na `memory-fusion` tylko w `es`.
  `MemoryFusionView` i `AgentDependencyGraph` zapisują teraz `.attr('role',
  'button')` wprost; to naprawa u źródła, bez zmiany reguł axe. Drugi błąd,
  który wyszedł w `es` w siedmiu motywach innych niż `phosphor`, to
  `scrollable-region-focusable` na trasie `training`: dłuższa hiszpańska tabela
  przewijała się w kontenerze bez fokusowalnego węzła, więc `TrainingSessionsView`
  ma teraz `tabIndex={0}` na opakowaniu tabeli, jak pozostałe przewijane tabele.
- `scripts/i18n-es-allow-english.json`: 37 kluczy, w których hiszpański string
  jest identyczny z angielskim (nazwy języków i motywów, terminy techniczne,
  literały i przykłady). `scripts/i18n-de-allow-english.json`: 75 kluczy (doszedł
  `language.es`, zniknął `role-4fsdg9`).
- Build pada na brakującym kluczu, nadmiarowym kluczu, pustej wartości,
  przesuniętym slocie `{n}`, duplikacie i angielskim stringu poza allowlistą.

## Bramki

| Bramka | Wynik |
| --- | --- |
| `npx tsc --noEmit` | 0 błędów |
| `npm test` | 87/87 (`ALL 87 ALL-IN-ONE MCP PLATFORM TEST SUITES PASSED`) |
| `npm run verify:docs` (`agent-env-mcp-server/`) | wszystkie linki, kotwice i liczby zgodne z rejestrem |
| `npx tsx scripts/i18n-es-parts.mts` | 18 plików, 6026/6026 kluczy, 0 błędów |
| `npx tsx scripts/i18n-es-audit.mts` | 38 tras, 0 angielskich, 0 polskich, 0 niemieckich, 0 overflow — `audit.md` |
| `npx tsx scripts/i18n-widths.mts` | 38 tras × 4 szerokości × 4 języki = 608 przypadków, 0 overflow, 0 polskich słów i liter w EN — `../widths.md` |
| `AXE_THEME=all npx tsx scripts/axe-scan.mts` | 0 naruszeń, 38 tras × 8 motywów, EN — `docs/proof-ui/axe-report.md` |
| `AXE_LANG=es AXE_THEME=all npx tsx scripts/axe-scan.mts` | 0 naruszeń, 38 tras × 8 motywów, ES — `docs/proof-ui/axe-report-es.md` |
| `npx tsx scripts/ui-density.mts` | 8 kart, 38 etykiet nawigacji bez przycięcia, 387 stopów Tab z pierścieniem, 0 naruszeń axe |

## Odtworzenie z opublikowanego stanu

```sh
git clone --branch main https://github.com/LukaszZAtos/mcp-aio.git /tmp/check
cd /tmp/check/console && npm ci
npx tsc --noEmit && npm test                    # 87/87
npx tsx scripts/i18n-build.mts                  # 6026 keys, de 6026/6026, es 6026/6026, 0 gaps
npm run build
npx tsx scripts/i18n-widths.mts                 # 4 języki, 608 przypadków, 0 overflow
npx tsx scripts/i18n-es-audit.mts               # 38 tras es, 0 EN, 0 PL, 0 DE, 0 overflow
AXE_THEME=all npx tsx scripts/axe-scan.mts      # EN, 0 naruszeń
AXE_LANG=es AXE_THEME=all npx tsx scripts/axe-scan.mts   # ES, 0 naruszeń
npx tsx scripts/ui-density.mts
cd ../agent-env-mcp-server && npm ci && npm run verify:docs
```

Skrypty przeglądarkowe (`i18n-widths`, `i18n-es-audit`, `axe-scan`, `ui-density`)
potrzebują Chromium (workflow CI instaluje je w kroku `Install Chromium with the
libraries it needs`). Na maszynie bez bibliotek systemowych skrypty uruchamia się
z `I18N_WIDTHS_BROWSER`/`UI_PROOF_BROWSER` wskazującym na przeglądarkę.
`npm test` to jedna suita `tests/self-improvement.test.ts` (87 suit), która kilka
sekund czeka na wynik partii zadań mocka; na zimno może wrócić jako `failed`, a
kolejne uruchomienie daje 87/87.
