# R215 — instrumentacja bramki startu i pamięci (D2, wariant C)

Data: 2026-12-18. Repo: `LukaszZAtos/mcp-aio`, `main`. Wersja 0.1.72,
382 narzędzia w 52 grupach, 88 suit, 7 profili bez zmian; bez zmian progów
(675 ms / 218 MB / 270 MB), bez osłabiania bramki, bez ponawiania i bez zmian
`gate-integrity`.

## Co zmieniłem

| Plik | Zmiana |
| --- | --- |
| `console/scripts/bench-server.mts` | W trybie `--startup-gate` domyślnie 5 świeżych procesów (bez jawnego `--runs`), statystyki min / mediana / maks / odchylenie standardowe z próby (n−1) dla czasu startu, RSS po starcie, RSS po pierwszym `tools/call` i RSS po GC; wiersze logu `STARTUP_GATE_NODE`, `STARTUP_GATE_STATS`, `STARTUP_GATE_RSS_AFTER_GC`; `startupGateDiagnostics` w wyniku JSON. Progi i logika PASS/WARN/FAIL bez zmian. |
| `console/scripts/startup-gate-gc-preload.cjs` | Nowy preload tylko dla bramki: przy `SIGUSR2` uruchamia dwukrotnie `global.gc()` i zapisuje raport z `process.memoryUsage()`; produkcja go nie ładuje. |
| `.github/workflows/startup-memory-gate.yml` | Krok „Add startup gate diagnostics to the job summary” dopisuje wiersze diagnostyczne i `node -v` do podsumowania joba; `workflow_dispatch` ma opcjonalne pole `node_version` (domyślnie `'22'`). Domyślny runtime joba i `node-version` bez zmian (Node 22). |
| `console/docs/operator-runbook.md` | Krótka notatka o metodzie i wierszach diagnostycznych. |
| `console/docs/proof/r215-memory-gate-instrument.md` | Ten raport. |
| `console/CHANGELOG.md` | Wpis R215 pod 0.1.72. |

Bez zmian: `console/scripts/startup-gate-config.json` (progi 675 / 218 / 270),
`console/scripts/bench-server-config.json`, `SERVER_NODE_FLAGS`, `gate-integrity`,
`first-failure.mjs`, wersja, liczniki, testy, `console/p3/`, `_unused-keys.mjs`.

## Metoda instrumentu

- Bramka uruchamia 5 świeżych procesów `node --enable-source-maps
  --max-old-space-size=192 --max-semi-space-size=4 --expose-gc --require
  scripts/startup-gate-gc-preload.cjs dist-server/server.mjs` (5 zamiast 3;
  liczba próbek jest w `STARTUP_GATE_NODE ... samples=5`).
- Po `initialize` skrypt czyta RSS z `/proc/<pid>/status` (jak wcześniej), potem
  wysyła `SIGUSR2`, preload robi GC i zapisuje raport, a skrypt czyta RSS po GC
  z tego samego źródła. Potem jest pierwsze `tools/call` (jak wcześniej).
- Statystyki: min, mediana, maks, odchylenie standardowe z próby (n−1) i pełna
  lista wartości w logu. `rssAfter100CallsMb` zostaje pojedynczą próbką z metody
  bramki (pierwszy trial 1 klienta po rozgrzewce). Wartości sprawdzane przez
  bramkę i progi są bez zmian.
- Node w jobie: log ma `STARTUP_GATE_NODE version=<process.version>`, a krok
  podsumowania dopisuje `node -v` z joba. Domyślnie job działa na Node 22
  (`node-version: '22'`); `workflow_dispatch` z `node_version: '24'` pozwala
  zrobić przebieg diagnostyczny na Node 24 bez zmiany domyślnej bramki.

## Pomiar lokalny: Node 24 i Node 22

Środowisko: linux x64, 4 CPU (ta sama maszyna dla obu wersji), 2026-12-18.
Polecenia z `console/` po `npm run build:server`:

```bash
npx tsx scripts/bench-server.mts --startup-gate --no-write
npx -y node@22 node_modules/tsx/dist/cli.mjs scripts/bench-server.mts --startup-gate --no-write
```

### Node v24.22.1 (5 przebiegów)

| Metryka | Min | Mediana | Maks | Odchylenie (n−1) | Próbki |
| --- | ---: | ---: | ---: | ---: | --- |
| Zimny start (ms) | 675.86 | 718.78 | 801.05 | 47.81 | 801.05, 750.74, 705.31, 718.78, 675.86 |
| RSS po starcie (MB) | 130.23 | 130.46 | 132.82 | 1.08 | 130.23, 130.46, 132.82, 130.42, 130.62 |
| RSS po GC (MB) | 130.23 | 130.60 | 132.82 | 1.04 | 130.23, 130.60, 132.82, 130.59, 130.63 |
| RSS po pierwszym `tools/call` (MB) | 147.17 | 147.29 | 147.67 | 0.21 | 147.17, 147.29, 147.27, 147.67, 147.56 |
| RSS po 100 wywołaniach (MB) | 179.21 | 179.21 | 179.21 | 0 (1 próbka) | 179.21 |

GC po starcie (mediana): `heapUsed` 30.66 MB, `external` 7.78 MB.

### Node v22.24.0 (5 przebiegów)

| Metryka | Min | Mediana | Maks | Odchylenie (n−1) | Próbki |
| --- | ---: | ---: | ---: | ---: | --- |
| Zimny start (ms) | 672.01 | 737.75 | 802.94 | 57.84 | 793.60, 696.20, 737.75, 672.01, 802.94 |
| RSS po starcie (MB) | 133.51 | 133.68 | 134.09 | 0.22 | 133.68, 134.09, 133.61, 133.51, 133.75 |
| RSS po GC (MB) | 133.41 | 133.61 | 134.02 | 0.25 | 133.47, 134.02, 133.77, 133.41, 133.61 |
| RSS po pierwszym `tools/call` (MB) | 148.80 | 148.96 | 148.99 | 0.09 | 148.99, 148.96, 148.80, 148.98, 148.83 |
| RSS po 100 wywołaniach (MB) | 183.98 | 183.98 | 183.98 | 0 (1 próbka) | 183.98 |

GC po starcie (mediana): `heapUsed` 37.90 MB, `external` 3.70 MB.

### Różnica Node 24 względem Node 22 (mediany)

| Metryka | Node 24 | Node 22 | Różnica (24 − 22) |
| --- | ---: | ---: | ---: |
| Zimny start (ms) | 718.78 | 737.75 | −18.97 ms (−2.6%) |
| RSS po starcie (MB) | 130.46 | 133.68 | −3.22 MB |
| RSS po GC (MB) | 130.60 | 133.61 | −3.01 MB |
| RSS po 100 wywołaniach (MB) | 179.21 | 183.98 | −4.77 MB |

### Wynik bramki na tej maszynie

Oba przebiegi: exit 1 z powodu `coldStartMs` powyżej progu 675 ms; pamięć
przechodzi z dużym zapasem. To ten sam objaw, co czerwona bramka w CI,
i nie jest skutkiem zmiany progów (progi nietknięte):

| Metryka | Próg | Node 24 | Node 22 |
| --- | ---: | ---: | ---: |
| `coldStartMs` | 675 ms | 718.78 FAIL | 737.75 FAIL |
| `rssAfterStartMb` | 218 MB | 130.46 PASS | 133.68 PASS |
| `rssAfter100CallsMb` | 270 MB | 179.21 PASS | 183.98 PASS |

Uwaga: to maszyna wirtualna z 4 CPU, nie runner GitHub; wartości bezwzględne
różnią się od pomiaru R14 (586.78 ms / 188.89 MB), ale porównanie Node 22 vs 24
i rozrzut są mierzone na tym samym sprzęcie i tym samym kodzie.

## Wniosek i rekomendacja do D2

Dane z 5 próbek pokazują, że:

1. Rozrzut zimnego startu jest duży: odchylenie 47.81 ms (Node 24) i 57.84 ms
   (Node 22), zakres min–maks 125–131 ms, maks 801–803 ms przy progu 675 ms.
2. Różnica między Node 22 a Node 24 (mediana −18.97 ms, ok. 2.6%) jest
   mniejsza niż odchylenie pojedynczego przebiegu (~48–58 ms), więc te 5 próbek
   nie pokazują istotnej przewagi Node 24 w czasie startu. Node 24 ma nieco
   niższy RSS (ok. 3–5 MB) i niższy `heapUsed` po GC, ale oba mieszczą się
   daleko pod progami pamięci.
3. Zmiana samego runtime na Node 24 (wariant A) nie daje podstaw, że mediana
   zejdzie pod 675 ms na zmiennym runnerze; oba runtime'y przekraczają ten próg
   na tej maszynie, a maks sięga ~800 ms.
4. Wariant C (najpierw instrument) jest już wykonany tym commitem.

**Rekomendacja: B — zostawić Node 22 w bramce i w osobnej decyzji/rundzie
rekalibrować próg zimnego startu na podstawie rozkładu z 5 próbek (z zapasem
ponad obserwowany maks, np. rząd 900 ms).** Progi pamięci (218 MB / 270 MB) mają
duży zapas i nie wymagają zmiany. Wariant A (Node 24 bez rekalibracji) nie
wynika z danych, a wariant C jest zamknięty. Tej rundy nie zmienia progów —
to tylko dane pod decyzję D2.

## Bramki lokalne

Uruchomione na końcowym drzewie:

- `console`: `npm run lint` — exit 0.
- `console`: `npm run build` — exit 0.
- `console`: pełne `npm test` (88 suit) — exit 0.
- `console`: `npm run security:scan` — exit 0, `high=0`.
- root: `npm run check:facts` — exit 0 (0.1.72, 378/52/88, 7 profili).
- `agent-env-mcp-server`: `npm run verify:docs` — exit 0.
