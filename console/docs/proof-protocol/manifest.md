# Manifest: przed i po

Pytanie: czy przejście na `createMcpHandler` zmieniło to, co widzi klient —
nazwy narzędzi, ich schematy wejścia, grupy i `serverInfo`?

Pomiar: ten sam skrypt, dwa buildy, ten sam profil `full`:

```sh
# „przed” = server.ts z 0.1.49 (git stash), „po” = 0.1.50
npx tsx scripts/protocol-proof.mts --manifest-out=/tmp/manifest-before.json
npx tsx scripts/protocol-proof.mts --manifest-out=/tmp/manifest-after.json
diff /tmp/manifest-before.json /tmp/manifest-after.json
```

Wynik: **brak różnic**. `diff` nie wypisał ani jednej linii.

- `serverInfo`: `mcp-aio` `0.6.0` — bez zmian (to wersja serwera produktu, nie
  wersja paczki konsoli `0.1.50`; podbicie paczki nie rusza tożsamości serwera).
- Narzędzia: **357** w obu buildach, ta sama lista nazw.
- Schematy wejścia: 16-znakowy skrót SHA-256 każdego `inputSchema` — identyczny
  dla każdego narzędzia w obu buildach.
- Grupy: **47**, te same nazwy i liczby narzędzi w każdej.

Pliki z pomiarem: `manifest-before-0.1.49.json` i `manifest-after-0.1.50.json`
w tym katalogu — można je porównać bez uruchamiania czegokolwiek.
