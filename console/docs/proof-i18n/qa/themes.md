# Motywy — sprawdzenie znalezionych problemów

Sprawdzone wszystkie 8 motywów: `phosphor` (Retro terminal), `paper`,
`graphite`, `sand`, `nord`, `contrast`, `solarized`, `pastel`.

Na każdym motywie zmierzone 6 widoków wzorcowych z największą liczbą zgłoszeń:
FR `overview` 1024, DE `product` 768, ES `optimization-journal` 1024,
FR `skill-matrix` 1024, FR `health` 1440, DE `coordination-hub` 768
(8 motywów × 6 widoków = 48 pomiarów, na finalnym buildzie).

| Motyw | Overflow dokumentu | Nakładanie przycisków w nagłówku | Wysokość przycisków stopki (FR/DE) | Wynik |
| --- | ---: | ---: | --- | --- |
| phosphor (Retro terminal) | 0 px | 0 | 32 px / 32 px | OK |
| paper | 0 px | 0 | 32 px / 32 px | OK |
| graphite | 0 px | 0 | 32 px / 32 px | OK |
| sand | 0 px | 0 | 32 px / 32 px | OK |
| nord | 0 px | 0 | 32 px / 32 px | OK |
| contrast | 0 px | 0 | 32 px / 32 px | OK |
| solarized | 0 px | 0 | 32 px / 32 px | OK |
| pastel | 0 px | 0 | 32 px / 32 px | OK |

Pomiary robiono na finalnym buildzie po poprawkach nagłówka, overflow i stopki
(`flex-wrap` + `whitespace-nowrap`, pojedyncza linia 32 px w każdym języku).
Każdy z 48 pomiarów dał 0 px overflow i 0 nakładek.

Wszystkie znalezione problemy były zależne od długości tekstu i szerokości
widoku, nie od palety — występowały w każdym motywie identycznie (paleta zmienia
tylko kolory). Zrzuty tego samego widoku w dwóch motywach:
[`themes/overview-fr-1024-phosphor.png`](themes/overview-fr-1024-phosphor.png),
[`themes/overview-fr-1024-paper.png`](themes/overview-fr-1024-paper.png).
