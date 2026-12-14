# Dowody niemieckiego (0.1.49)

Katalog, trasy i bramki dla trzeciego języka konsoli. Wszystko w tym katalogu
powstało z poleceń, które są tu zapisane — żadna liczba nie jest przepisana ręcznie.

| Plik | Co zawiera | Skąd |
| --- | --- | --- |
| `audit.md` | 38 tras po niemiecku: klucze widoczne, nieużyte, angielskie i polskie pozostałości, overflow | `npx tsx scripts/i18n-de-audit.mts` |
| `audit-observed.json` | te same pomiary w JSON, z `htmlLang` i znacznikiem czasu | j.w. |
| `shots/` | trzy zrzuty: Overview, Dojo, Cost Attribution, 1440×950, `?lang=de` | j.w. |
| `english-terms.md` | terminy zostawione po angielsku i uzasadnienie każdej grupy | ręcznie, na podstawie allowlist i audytu |

## Katalog

```
$ npx tsx scripts/i18n-build.mts
i18n build: 5987 keys (334 hand-written, 5653 extracted), de 5987/5987, 0 gaps
```

- PL 5 987 kluczy, EN 5 987, DE 5 987 — ten sam zbiór, zero brakujących.
- `scripts/i18n-de-allow-english.json`: 75 kluczy, w których niemiecki string jest
identyczny z angielskim (nazwy motywów, `Status`, `Budget`, `Skill`, `Git`…).
- Build pada na brakującym kluczu, nadmiarowym kluczu, przesuniętym slocie `{n}`,
duplikacie i angielskim stringu poza allowlistą.

## Bramki

| Bramka | Wynik |
| --- | --- |
| `npx tsc --noEmit` | 0 błędów |
| `npm test` | 83/83 (`ALL 83 ALL-IN-ONE MCP PLATFORM TEST SUITES PASSED`) |
| `npm run verify:docs` (`agent-env-mcp-server/`) | wszystkie linki, kotwice i liczby zgodne z rejestrem |
| `npx tsx scripts/i18n-de-audit.mts` | 38 tras, 0 angielskich, 0 polskich, 0 overflow |
| `npx tsx scripts/i18n-widths.mts` | 0 overflow na 38 trasach × 4 szerokości × 3 języki |
| `AXE_LANG=de AXE_THEME=all npx tsx scripts/axe-scan.mts` | 0 naruszeń, 38 tras × 8 motywów — `docs/proof-ui/axe-report-de.md` |
| `AXE_THEME=all npx tsx scripts/axe-scan.mts` | 0 naruszeń, 38 tras × 8 motywów, EN — `docs/proof-ui/axe-report.md` |
| `npx tsx scripts/ui-density.mts` | 8 kart na pierwszym ekranie, 20 wierszy tabeli, brak regresji Tab |

## Odtworzenie z opublikowanego stanu

Wszystkie liczby powyżej pochodzą z czystego klonu `origin/main`:

```sh
git clone --branch main https://github.com/LukaszZAtos/mcp-aio.git /tmp/check
cd /tmp/check/console && npm ci
npx tsc --noEmit && npm test                    # 83/83
npm run build
npx tsx scripts/i18n-widths.mts                 # 3 języki, 0 overflow
npx tsx scripts/i18n-de-audit.mts               # 38 tras de, 0 EN, 0 PL, 0 overflow
AXE_THEME=all npx tsx scripts/axe-scan.mts      # EN, 0 naruszeń
AXE_LANG=de AXE_THEME=all npx tsx scripts/axe-scan.mts
npx tsx scripts/ui-density.mts
cd ../agent-env-mcp-server && npm ci && npm run verify:docs
```

`npm test` to jedna suita `tests/self-improvement.test.ts`, która kilka sekund
czeka na wynik partii zadań mocka. Na pierwszym, zimnym uruchomieniu po `npm ci`
zdarzyło się, że ta partia wróciła jako `failed`; dwa kolejne uruchomienia dały
83/83. Jeśli bramka padnie, uruchom `npm test` ponownie przed diagnozą.
