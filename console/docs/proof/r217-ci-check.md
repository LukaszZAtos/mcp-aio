# R217 — sprawdzenie CI na `main` po R209–R216

Data: 2026-12-18. Repo: `LukaszZAtos/mcp-aio`, `main`. Stan lokalny i zdalny
na koniec sprawdzenia: `ab3db62c` (R212). Wersja 0.1.72, 382 narzędzia w 52
grupach, 88 suit, 7 profili bez zmian. Bez zmian progów, bramek, wersji,
`npm publish`, tagów i force push.

## Metoda

Check-runy pobrane z
`https://api.github.com/repos/LukaszZAtos/mcp-aio/commits/<sha>/check-runs?per_page=50`
dla każdego commita z zakresu R209–R216 oraz dla commitów, które doszły na
`main` w trakcie sprawdzania (`e2cc4de6`, `b6af1cc8`, `540603df`, `ab3db62c`).
Dla każdych czerwonych jobów przeczytane logi z
`/actions/jobs/<id>/logs`. Równoległe pushe powodują `cancelled` — to nie
porażka (nowszy push ma własny run).

## Wynik po commitach

| Commit | Opis | Check-runy | Wynik |
| --- | --- | ---: | --- |
| `711ce260` | R209, host matrix | 24 | 24 success |
| `9cec7c03` | R211, manifest wydania (docs + test) | 23 | 20 success, 1 failure, 2 cancelled |
| `deb8a167` | R210, budżety per token | 0 | brak check-runów (push przez tymczasowy workflow z `GITHUB_TOKEN`; GitHub nie startuje workflow z takiego pusha) |
| `4cfa1328` | R215, instrumentacja bramki startu/pamięci | 23 | 23 success |
| `7bf9a705` | R214, wdrożenie strony | 23 | 22 success, 1 cancelled |
| `e2cc4de6` | R213, research rundy 23 | 6 | 1 success, 5 cancelled |
| `b6af1cc8` | auto-update: deadline i serializacja | 23 | 18 success, 5 failure (sieć) |
| `540603df` | R216, dokumentacja/README | 23 | 10 success, 11 failure (9 sieć + 2 prawdziwe), 2 skipped |
| `ab3db62c` | R212, panel agenta | 0 | brak check-runów (push przez tymczasowy workflow z `GITHUB_TOKEN`) |

### `4cfa1328` (R215): 23/23 zielone

Wszystkie check-runy mają `success`: MCP Registry entry, Console container
image, Node 20, Real Docker, Server speed and memory, Operator console, Node 22,
Official client interoperability, Node 24, Dependency and surface scan, Root
site, Real Chromium, Packed tarball, Agent UX evaluation, Console widths, Server
memory load, Documentation claims, Container image, Composite action, Scores
against the budget, Page against the repository, Server startup and memory gate,
npm tarball. Bramka `Server startup and memory gate` przeszła z instrumentacją
R215.

### `b6af1cc8`: 5 failure, wszystkie infrastrukturalne

| Check | Przyczyna z logu |
| --- | --- |
| Node 24 | `git ls-remote --tags origin`: `Failed to connect to github.com port 443` |
| Console container image | checkout: `fatal: unable to access ... github.com`, `Connection timed out` |
| Server memory load | checkout: `RPC failed; curl 56`, `early EOF`, potem `Failed to connect to github.com` |
| MCP Registry entry | `curl: (7) Failed to connect to github.com port 443` przy pobieraniu `mcp-publisher` |
| Dependency and surface scan | checkout: `RPC failed; curl 92`, `early EOF`, `Failed to connect to github.com` |

To awaria sieci na runnerach GitHub w trakcie runu `50375719641`, nie błąd
kodu. Reszta 18 check-runów (w tym `Server startup and memory gate`, `Operator
console`, `Server speed and memory`, `Node 20`, `Node 22`) przeszła.

### `540603df` (R216): 2 prawdziwe błędy i 9 infrastrukturalnych

Prawdziwe błędy (smoke w jobach `Packed tarball` i `Real Chromium`):

- `FAIL both READMEs state the same tool count as the server -> 88 tools in 22 groups`.
  Root `README.md` po R216 miał małą literę: „its README documents all 88 tools”,
  a smoke sprawdza dokładną frazę `All 88 tools`.
- `FAIL the docs quote 557 end-to-end checks, this run passed 556 (...)`.
  To skutek pierwszego błędu: smoke liczy `notes.length` (zdane checki), więc
  jeden nieudany check obniżył wynik z 557 na 556 i porównanie z dokumentacją
  też się nie zgadzało.

Naprawa: commit `ab3db62c` (R212), który zmienił zdanie w root `README.md` na
„All 88 tools with arguments, returns and errors are documented in its README.”
(R212 zrobił to niezależnie w trakcie tego sprawdzania). Lokalnie na drzewie
`ab3db62c` `agent-env-mcp-server`: `npm test` → 557 passed, 0 failed, w tym
`ok both READMEs state the same tool count as the server`. R217 nie musiał
dodawać własnej poprawki kodu.

Pozostałe 9 failure w `540603df` to sieć na runnerach: `Node 20`, `Node 22`,
`Node 24` i `Documentation claims` (`git ls-remote` nie połączył się z
github.com), `Official client interoperability`, `Server speed and memory`,
`Dependency and surface scan`, `Page against the repository`, `npm tarball`
(błąd checkout/pobierania z github.com). `Composite action` i `Container image`
są `skipped`, bo zależą od nieudanego jobu `Distribution`. Checki `Operator
console`, `Console widths`, `Server memory load`, `Server startup and memory
gate` i `Scores against the budget` przeszły.

### Flaky i `cancelled`

- `9cec7c03`: `Server memory load` — failure `growthFinalVs100Pct=17.57` przy
  limicie 15 (RSS 165.4 → 194.5 MB po 300 wywołaniach). Ten commit zmienia tylko
  dokumentację, test i skrypt `test` w `console/package.json`; kod serwera jest
  ten sam co w `711ce260`, gdzie ten sam job przeszedł z growth 2.24%, a w
  `7bf9a705` z 5.85%. To wariancja krótkiego testu pamięci, nie regresja kodu;
  progu ani logiki nie zmieniałem.
- `cancelled` (równoległe pushe, nie porażki): `9cec7c03` — `Container image`,
  `Scores against the budget`; `7bf9a705` — `Scores against the budget`;
  `e2cc4de6` — `Composite action`, `Container image`, `npm tarball`, `Page
  against the repository`, `Scores against the budget`.
- `Server startup and memory gate` (znany flaky z powodu wariancji) na
  sprawdzanych commitach ma `success` (m.in. `4cfa1328`, `7bf9a705`,
  `b6af1cc8`, `540603df`). Progu 675 ms, logiki bramki ani ponawiania nie
  zmieniałem.

## Bramki lokalne na końcowym drzewie (`ab3db62c`)

- `console`: `npm run lint` — exit 0.
- `console`: `npm run build` — exit 0.
- `console`: pełne `npm test` (88 suit) — exit 0.
- `console`: `npm run security:scan` — exit 0, `high=0 medium=74 files=294 packages=391`.
- root: `npm run check:facts` — exit 0 (0.1.72, 378/52/88, 7 profili).
- `agent-env-mcp-server`: `npm run verify:docs` — exit 0.
- `agent-env-mcp-server`: `npm test` — exit 0 (557 passed, 0 failed).

## Wniosek

Nie ma otwartego prawdziwego czerwonego joba na najnowszym kodzie: jedyne dwa
prawdziwe błędy (`540603df`, README + licznik 557) naprawia `ab3db62c`.
Pozostałe czerwone check-runy w historii to awaria sieci GitHub na runnerach
(`b6af1cc8`, `540603df`) albo wariancja pomiaru pamięci (`9cec7c03`). R217 nie
zmienia kodu; `ab3db62c` nie ma własnych check-runów, więc najbliższy push
tego raportu uruchomi CI dla najnowszego drzewa.
