# R211 — podpisany manifest wydania: projekt i test na atrapie (Z7, część bez decyzji D3)

**Date:** 2026-12-18
**Scope:** projekt formatu `release-manifest.json` (pola, kanoniczna
serializacja, podpis Ed25519, klucz publiczny, rotacja), test na atrapie
`console/tests/release-manifest.test.ts`, linki w `console/docs/auto-update.md`
i `console/docs/upgrade.md`. Bez wymuszania podpisu w auto-update i `upgrade`
(decyzja D3 jeszcze nie zapadła). Bez nowych paczek npm, bez zmian wersji:
0.1.72, 382 narzędzia w 52 grupach, 88 suit, 7 profili.

## Co powstało

| Plik | Zmiana |
| --- | --- |
| `console/docs/release-manifest.md` | Projekt: pliki wydania, schemat manifestu, kanoniczna serializacja, podpis Ed25519, kotwica zaufania i rotacja kluczy, przykładowy manifest, 11 kodów weryfikacji, plan wdrożenia po D3. |
| `console/tests/release-manifest.test.ts` | Test atrapy: para kluczy Ed25519 w pamięci, podpisany manifest i 9 przypadków (1 dobry + 8 odrzuceń). Używa `canonicalJson` z `console/agent-env-mcp-server/src/lib/canonical.ts` i `node:crypto`. |
| `console/package.json` | Nowy test dopisany na końcu skryptu `test` (bez zmiany licznika 88 suit w `self-improvement.test.ts`). |
| `console/docs/auto-update.md`, `console/docs/upgrade.md` | Link do projektu i jasne zastrzeżenie, że weryfikacja nie jest jeszcze wymuszana. |

## Format w skrócie

- `release-manifest.json` — kanoniczny JSON (`canonicalJson`: posortowane klucze,
  bez spacji, UTF-8, bez BOM i końcowego `\n`), pola: `schemaVersion` (`1`),
  `product` (`mcp-aio`), `version`, `tag` (`v` + wersja), `commit`, `createdAt`
  (RFC 3339 UTC), `algorithm` (`Ed25519`), `hashAlgorithm` (`SHA-256`),
  `keyId` (`ed25519:` + 24 hex SHA-256 SPKI DER), `treeDigest` (SHA-256 z
  `canonicalJson(files)`) i `files[]` (`path`, `sha256`, `size`), posortowane po
  `path`, bez `node_modules/`, `.git/`, manifestu i podpisu.
- `release-manifest.json.sig` — odłączony podpis Ed25519 (base64url, 64 bajty)
  nad dokładnymi bajtami manifestu.
- `release-public-keys.json` — rejestr `keys[]` z `keyId`, `publicKeyPem`,
  `status` (`active`/`previous`/`retired`), `notBefore`, `notAfter`; kotwicą
  zaufania jest kopia w zainstalowanym pakiecie, nie kopia z tarballa.
- Kolejność weryfikacji: parsowanie i kształt → kanoniczność → `treeDigest` →
  `keyId` i podpis → wersja/tag → pliki (brak, rozmiar, SHA-256) → pliki spoza
  listy. Pierwszy błąd kończy weryfikację.

Kody: `OK`, `MANIFEST_PARSE`, `MANIFEST_NOT_CANONICAL`,
`MANIFEST_SIGNATURE_INVALID`, `MANIFEST_KEY_UNKNOWN`,
`MANIFEST_VERSION_MISMATCH`, `MANIFEST_FILE_MISSING`,
`MANIFEST_FILE_SIZE_MISMATCH`, `MANIFEST_FILE_DIGEST_MISMATCH`,
`MANIFEST_FILE_UNLISTED`, `MANIFEST_TREE_DIGEST_MISMATCH`.

## Co sprawdza test

`npx tsx tests/release-manifest.test.ts` w `console/` buduje katalog wydania w
`/tmp` (dwa pliki: `package.json` i `console/package.json`), generuje parę kluczy
`generateKeyPairSync('ed25519')`, liczy SHA-256 i rozmiary, tworzy kanoniczny
manifest i podpis, a potem asertuje:

1. poprawny manifest → `OK` (bajty pliku równe `canonicalJson` i podpis zgodny);
2. zmanipulowany plik → `MANIFEST_FILE_DIGEST_MISMATCH`;
3. zła wersja → `MANIFEST_VERSION_MISMATCH`;
4. brakujący plik → `MANIFEST_FILE_MISSING`;
5. zły podpis (inny klucz) → `MANIFEST_SIGNATURE_INVALID`;
6. nieznany klucz (rejestr bez `keyId` manifestu) → `MANIFEST_KEY_UNKNOWN`;
7. plik spoza listy → `MANIFEST_FILE_UNLISTED`;
8. ładnie sformatowany manifest z podpisem nad takimi bajtami →
   `MANIFEST_NOT_CANONICAL`;
9. zmieniony rozmiar pliku → `MANIFEST_FILE_SIZE_MISMATCH`.

Test nie importuje `console/src/server/auto-update.ts` ani
`agent-env-mcp-server/src/upgrade.ts` i nie wymusza niczego w produkcji.

## Plan wdrożenia po decyzji D3 (opisany w dokumentacji, nie wykonany)

1. Wspólny weryfikator `release-manifest.ts` w
   `console/agent-env-mcp-server/src/lib/` (eksport dla konsoli) z kodami jak
   wyżej.
2. Workflow wydania (tag `v*`): manifest, podpis kluczem z sekretu CI
   `RELEASE_SIGNING_KEY_PEM` (tylko sekrety CI), publikacja w GitHub Release i
   dołączenie `release-public-keys.json` do pakietu.
3. Auto-update przed budową: weryfikacja manifestu po pobraniu tarballa, przed
   `npm ci`/`npm run build`; błąd → `verification_failed`, bez zmiany `current`.
4. Auto-update przed przełączeniem `current`: ponowne sprawdzenie plików w
   `versions/<sha>/` po budowie i teście zdrowia, przed atomową podmianą
   symlinku.
5. `upgrade`: weryfikacja manifestu wersji `latest` przed `npm install -g` i
   plików po instalacji, przed `doctor`; brak lub błąd → wyjście `1`/`2` bez
   zmian stanu.
6. Jawny przełącznik tylko do testów: `AGENT_ENV_RELEASE_VERIFY=off` (dokładnie
   ta wartość) z ostrzeżeniem w logu; każda inna wartość wymaga weryfikacji.
7. Testy auto-update/`upgrade` z zamockowanym GitHubem i stubem, aktualizacja
   `console/docs/auto-update.md` i `console/docs/upgrade.md`, wpis w CHANGELOG,
   proof z rundy wdrażającej.

## Czym to nie jest

- To nie jest włączenie wymuszania podpisu: auto-update i `upgrade` działają
  bez zmian.
- To nie jest publikacja klucza produkcyjnego ani manifestu żadnego wydania.
- To nie jest podniesienie wersji ani zmiana liczby narzędzi, grup i suit.

## Bramki

Wyniki bramek tej rundy są w raporcie końcowym commita; bramki nie były
zmieniane.
