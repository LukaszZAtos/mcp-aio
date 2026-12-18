# Podpisany manifest wydania (`release-manifest.json`) — projekt R211

Projekt formatu i weryfikacji podpisanego manifestu wydania dla `mcp-aio`
(pozycja G7 z `console/docs/roadmap-2026-12-next.md`, część bez decyzji D3).
**Ten dokument niczego jeszcze nie wymusza**: auto-update i `upgrade` działają
jak dotąd, a włączenie weryfikacji jest osobnym krokiem po decyzji D3.
Test na atrapie: `console/tests/release-manifest.test.ts`.

## Cel

Dziś auto-update pobiera tarball gałęzi `main` i ufa temu, co zwróci GitHub,
a `upgrade` porównuje wersję z rejestrem npm. Podpisany manifest daje
weryfikowalny łańcuch dostaw:

- lista plików wydania z SHA-256 i rozmiarem,
- wersja, data, commit i tag,
- podpis Ed25519 nad kanoniczną postacią manifestu,
- identyfikator klucza, którym podpisano, i zestaw zaufanych kluczy publicznych.

Klucz prywatny nigdy nie trafia do repozytorium ani do obrazu. Leży wyłącznie
w sekretach CI (na przykład `RELEASE_SIGNING_KEY_PEM` w GitHub Actions), a
workflow publikuje manifest i podpis razem z wydaniem.

## Pliki wydania

Wydanie (tag `v<wersja>`, na przykład `v0.1.72`) publikuje trzy artefakty:

| Plik | Postać | Znaczenie |
| --- | --- | --- |
| `release-manifest.json` | kanoniczny JSON (bez BOM i bez końcowego `\n`) | lista plików, wersja, data, algorytm, `keyId` |
| `release-manifest.json.sig` | base64url, 64 bajty | podpis Ed25519 nad bajtami `release-manifest.json` |
| `release-public-keys.json` | kanoniczny JSON | rejestr zaufanych kluczy publicznych (aktywny i przejściowe) |

Podpis jest **odłączony** od manifestu. Dzięki temu manifest nie zawiera pola
podpisanego przez samego siebie, a każdy bajt manifestu jest tym, co zostało
podpisane — tak jak w istniejącym audycie (`console/agent-env-mcp-server/src/store/audit-bundle.ts`)
i w snapshotach (`console/agent-env-mcp-server/src/store/snapshots.ts`).

## Format `release-manifest.json`

| Pole | Typ | Wymagane | Opis |
| --- | --- | --- | --- |
| `schemaVersion` | liczba całkowita | tak | `1` dla tej wersji formatu. Inna wartość jest odrzucana. |
| `product` | string | tak | Zawsze `mcp-aio`. |
| `version` | string | tak | Wersja wydania (semver, zgodna z `package.json` i `console/package.json`), np. `0.1.72`. |
| `tag` | string | tak | `v` + wersja, np. `v0.1.72`. |
| `commit` | string | tak | Pełny 40-znakowy SHA-1 commita, z którego zbudowano wydanie. |
| `createdAt` | string | tak | Data utworzenia manifestu, UTC, RFC 3339 (`2026-12-18T12:00:00Z`). |
| `algorithm` | string | tak | Zawsze `Ed25519`. |
| `hashAlgorithm` | string | tak | Zawsze `SHA-256`. |
| `keyId` | string | tak | Identyfikator klucza podpisującego: `ed25519:` + pierwsze 24 znaki hex SHA-256 klucza publicznego w DER SPKI (ten sam odcisk co `publicKeyFingerprint` w snapshotach). |
| `files` | tablica obiektów | tak | Lista plików wydania, posortowana rosnąco po `path` (kod punktu Unicode). Pusta lista jest błędem. |
| `files[].path` | string | tak | Ścieżka względna w archiwum, separator `/`, bez wiodącego `/` i bez `..`; unikalna. |
| `files[].sha256` | string | tak | 64 małe znaki hex SHA-256 z zawartości pliku. |
| `files[].size` | liczba całkowita | tak | Rozmiar pliku w bajtach (>= 0). |
| `treeDigest` | string | tak | SHA-256 z `canonicalJson(files)` — skrót całej listy plików. |

Zakres listy: wszystkie pliki źródłowe wydania publikowane w tagu i w tarballu
(na przykład `console/package.json`, `console/agent-env-mcp-server/src/config.ts`,
`package.json`), **bez** `node_modules/`, `.git/`, katalogów budowy i bez samego
manifestu oraz pliku podpisu. `package.json` w katalogu głównym i
`console/package.json` muszą być na liście. W archiwum nie może być plików
spoza listy (poza manifestem i podpisem) — dodatkowy plik to błąd, nie ostrzeżenie.

## Kanoniczna serializacja

Podpisywane są dokładne bajty pliku `release-manifest.json`. Plik musi być
zapisany w postaci kanonicznej, takiej samej jak `canonicalJson` z
`console/agent-env-mcp-server/src/lib/canonical.ts`:

- UTF-8 bez BOM, bez końcowego znaku nowej linii,
- obiekt: klucze posortowane rosnąco według kodu punktu Unicode (bez locale),
- bez zbędnych spacji i znaków nowej linii (`separator` `,` i `:`),
- `undefined` jest pomijany; `null` zostaje,
- tablice zachowują kolejność (dlatego `files` jest posortowane jawnie),
- liczby całkowite bez wykładnika, stringi w standardowej ucieczce `JSON.stringify`.

Weryfikacja porównuje `canonicalJson(JSON.parse(raw))` z `raw` bajt w bajt.
Dokument sformatowany „ładnie” (z wcięciami) albo z inną kolejnością kluczy jest
odrzucany kodem `MANIFEST_NOT_CANONICAL`, nawet gdy podpis pasuje do takich
bajtów — to zamyka różnice między parserami (np. duplikaty kluczy, kolejność
pól), tak jak robi to audyt dla swoich plików.

## Podpis Ed25519

1. Podpisujący bierze dokładne bajty `release-manifest.json`.
2. Liczy `Ed25519` (Node: `crypto.sign(null, bytes, privateKey)`) nad tymi
   bajtami; wynik koduje jako base64url (bez `=`) w `release-manifest.json.sig`.
3. Weryfikujący sprawdza: kanoniczność bajtów, potem podpis kluczem publicznym
   wskazanym przez `keyId` (Node: `crypto.verify(null, bytes, publicKey, sig)`).

`keyId` jest wiązany z kluczem: dopasowanie to `ed25519:` + pierwsze 24 znaki
hex SHA-256 z DER SPKI klucza publicznego. Niezgodność `keyId` z kluczem albo
brak klucza w zaufanym rejestrze to `MANIFEST_KEY_UNKNOWN`.

## Klucz publiczny i zaufanie

- **Kotwica zaufania:** `release-public-keys.json` jest dołączony do
  zainstalowanego pakietu (`agent-env-mcp-server` i konsola) oraz publikowany w
  katalogu głównym gałęzi `main`. Weryfikacja czyta kopię **zainstalowaną**
  (w pakiecie/obrazie), a nie kopię z pobranego tarballa — inaczej kompromis
  gałęzi podmieniłby razem kod i klucz.
- Dodatkowo auto-update może porównać klucz z kopią pobraną po HTTPS z
  `raw.githubusercontent.com` w celu wykrycia rozjazdu, ale rozstrzyga kopia z
  pakietu; różnica kończy cykl wynikiem `verification_failed` z kodem
  `MANIFEST_KEY_MISMATCH`.
- Format rejestru:

```json
{"keys":[{"keyId":"ed25519:0123456789abcdef01234567","publicKeyPem":"-----BEGIN PUBLIC KEY-----\nMCowBQYDK2VwAyEA...\n-----END PUBLIC KEY-----\n","status":"active","notBefore":"2026-12-18T00:00:00Z","notAfter":null}],"schemaVersion":1}
```

- `status` to `active` (nowy podpis), `previous` (jeszcze przyjmowany do
  weryfikacji starszych wydań) albo `retired` (odrzucany). Do podpisu wydawca
  używa zawsze jednego klucza `active`.
- Klucz prywatny (PKCS8 PEM, Ed25519) istnieje tylko jako sekret CI. Lokalny
  test generuje własną parę w pamięci i nigdy nie używa klucza produkcyjnego.

## Rotacja kluczy

1. Wygeneruj nową parę Ed25519 offline; klucz prywatny wgraj jako nowy sekret
   CI, klucz publiczny dopisz do `release-public-keys.json` jako `active`.
2. Poprzedni `active` zmień na `previous` (zostaje `notAfter` na koniec okresu
   przejściowego, np. 12 miesięcy). Wydanie z tym kluczem nadal się weryfikuje.
3. Od tego wydania workflow podpisuje nowym kluczem (`keyId` w manifeście
   wskazuje nowy klucz), a starych wydań nie podpisuje się ponownie.
4. Nowy rejestr trafia do pakietu w najbliższym wydaniu. Instalacje ze starym
   rejestrem odrzucą nowy manifest kodem `MANIFEST_KEY_UNKNOWN`, dopóki nie
   dostaną rejestru z nowym kluczem — dlatego rotację ogłasza się w CHANGELOG
   i wykonuje się ją z wyprzedzeniem co najmniej jednego wydania.
5. Po zakończeniu okresu przejściowego klucz `previous` zmienia się na
   `retired`, a klucz prywatny usuwa z sekretów CI. Klucz `retired` nie może
   wrócić jako `active` (numer wersji manifestu i `keyId` są niezmienne).

## Przykładowy manifest

Poniżej skrócony przykład (prawdziwy plik ma wszystkie pliki wydania i jest w
jednej linii bez spacji):

```json
{"algorithm":"Ed25519","commit":"0123456789abcdef0123456789abcdef01234567","createdAt":"2026-12-18T12:00:00Z","files":[{"path":"console/package.json","sha256":"2f5a6f1c0e6b0d6a6f8f1c1e9a3b7d4c5e6f7a8b9c0d1e2f3a4b5c6d7e8f9a0b","size":2148},{"path":"package.json","sha256":"9b1c2d3e4f5a6b7c8d9e0f1a2b3c4d5e6f7a8b9c0d1e2f3a4b5c6d7e8f9a0b1c","size":1320}],"hashAlgorithm":"SHA-256","keyId":"ed25519:0123456789abcdef01234567","product":"mcp-aio","schemaVersion":1,"tag":"v0.1.72","treeDigest":"7c1e2f3a4b5c6d7e8f9a0b1c2d3e4f5a6b7c8d9e0f1a2b3c4d5e6f7a8b9c0d1e","version":"0.1.72"}
```

Plik podpisu `release-manifest.json.sig` zawiera na przykład
`5Hq3...` (64 bajty base64url, bez znaku nowej linii).

## Kody weryfikacji

| Kod | Warunek |
| --- | --- |
| `OK` | manifest kanoniczny, podpis poprawny, klucz znany i zaufany, wersja zgodna, wszystkie pliki na miejscu z właściwym rozmiarem i SHA-256, brak plików spoza listy. |
| `MANIFEST_PARSE` | brak pliku, nie-UTF-8, niepoprawny JSON lub zły kształt pól. |
| `MANIFEST_NOT_CANONICAL` | bajty pliku różnią się od `canonicalJson` sparsowanego dokumentu. |
| `MANIFEST_SIGNATURE_INVALID` | podpis Ed25519 nie weryfikuje się kluczem publicznym. |
| `MANIFEST_KEY_UNKNOWN` | `keyId` spoza rejestru, klucz `retired`, niezgodność `keyId` z odciskiem klucza albo brak pliku podpisu. |
| `MANIFEST_VERSION_MISMATCH` | `version`/`tag` różni się od oczekiwanej wersji wydania (albo `tag` nie równa się `v` + `version`). |
| `MANIFEST_FILE_MISSING` | plik z listy nie istnieje w archiwum. |
| `MANIFEST_FILE_SIZE_MISMATCH` | rozmiar pliku różni się od `size`. |
| `MANIFEST_FILE_DIGEST_MISMATCH` | SHA-256 pliku różni się od `sha256`. |
| `MANIFEST_FILE_UNLISTED` | w archiwum jest plik spoza listy (poza manifestem i podpisem) lub ścieżka jest niebezpieczna (`..`, absolutna). |
| `MANIFEST_TREE_DIGEST_MISMATCH` | `treeDigest` różni się od SHA-256 z `canonicalJson(files)`. |

Kolejność sprawdzeń jest stała: parsowanie i kształt → kanoniczność →
`treeDigest` → `keyId`/podpis → wersja → pliki (najpierw brakujące, potem
rozmiar i SHA-256, na końcu pliki spoza listy). Pierwszy błąd kończy
weryfikację; komunikat podaje kod i krótki powód bez sekretów.

## Co robi test na atrapie

`console/tests/release-manifest.test.ts` to samodzielna atrapa weryfikatora
(używa `canonicalJson` i `node:crypto`, bez nowych paczek). Test:

1. generuje parę kluczy Ed25519 (`generateKeyPairSync('ed25519')`) i buduje
   katalog wydania z dwoma plikami oraz manifestem i podpisem;
2. sprawdza, że poprawny manifest przechodzi (`OK`) i że podpis jest zgodny z
   `canonicalJson`;
3. odrzuca: zmanipulowany plik (`MANIFEST_FILE_DIGEST_MISMATCH`), złą wersję
   (`MANIFEST_VERSION_MISMATCH`), brakujący plik (`MANIFEST_FILE_MISSING`),
   zły podpis (`MANIFEST_SIGNATURE_INVALID`), nieznany klucz
   (`MANIFEST_KEY_UNKNOWN`), plik spoza listy (`MANIFEST_FILE_UNLISTED`) i
   niekanoniczny zapis (`MANIFEST_NOT_CANONICAL`).

Test nie dotyka `console/src/server/auto-update.ts` ani
`agent-env-mcp-server/src/upgrade.ts`.

## Surface pin for the release manifest (R219)

`console/surface-pin.json` stores the SHA-256 digests of the published tool
descriptions and skill texts (`toolDescriptionsDigest`, `skillsDigest`) plus
`toolCount` and `skillCount`. Generate it from `console/` with
`npm run surface:pin`. A future release step can include the file in the
manifest `files` list (so its bytes are bound by `release-manifest.json`) and
copy the two digest fields into manifest metadata; clients and bridges compare
the digests they observe and warn on a difference. This does not enforce the
manifest signature and does not change auto-update or `upgrade`; those steps
still wait for D3. Details: [poisoning-scanner.md](poisoning-scanner.md).

## Plan wdrożenia po decyzji D3

Poniższe prace są **poza zakresem R211** i nie są jeszcze wykonane.

1. **Wspólny weryfikator** — nowy moduł `release-manifest.ts` w
   `console/agent-env-mcp-server/src/lib/` (i odpowiednik w konsoli lub eksport z
   pakietu) z funkcjami `canonicalManifestBytes`, `verifyReleaseManifest`,
   `loadTrustedKeys` i kodem błędów jak wyżej; testy jednostkowe przenoszą
   przypadki z atrapy.
2. **Publikacja wydania** — workflow w `.github/workflows/` (po tagu `v*`):
   buduje tarball wydania, liczy SHA-256 i rozmiary, tworzy kanoniczny
   manifest, podpisuje kluczem z sekretu CI (`RELEASE_SIGNING_KEY_PEM`, tylko
   sekrety CI, nigdy w repozytorium), publikuje manifest, podpis i sumę w
   GitHub Release. Klucz publiczny trafia do pakietu przez zwykły commit
   (bez sekretu).
3. **Auto-update przed budową** — w `console/src/server/auto-update.ts` po
   pobraniu tarballa i przed `npm ci`/`npm run build`: pobierz manifest i
   podpis dla SHA, zweryfikuj podpis, `keyId` i wersję, sprawdź pliki i plik
   spoza listy. Błąd kończy cykl wynikiem `verification_failed`, nie zmienia
   `current`, nie buduje i nie restartuje; `state.json` i endpoint statusu
   dostają `verificationCode` (bez sekretów).
4. **Auto-update przed przełączeniem `current`** — po zbudowaniu i teście
   zdrowia, a przed podmianą symlinku `current`, jeszcze raz sprawdź, że pliki
   w `versions/<sha>/` zgadzają się z manifestem (budowa nie może podmienić
   kodu). Dopiero potem atomowa podmiana `current` i restart kodem `75`.
5. **`upgrade`** — w `agent-env-mcp-server/src/upgrade.ts` przed
   `npm install -g` pobierz manifest wydania z GitHub Release dla wersji
   `latest`, zweryfikuj podpis i wersję; po instalacji sprawdź pliki
   zainstalowanego pakietu względem manifestu przed uruchomieniem `doctor`.
   Brak manifestu, nieznany klucz lub niezgodność kończy się kodem `1` (albo
   `2` z rollbackiem po instalacji), bez zmian w stanie.
6. **Wyłączenie tylko w testach** — jawna zmienna
   `AGENT_ENV_RELEASE_VERIFY=off` (dokładnie ta wartość) pomija weryfikację
   wyłącznie w testach i pracy offline; każdy taki przebieg zapisuje w logu
   ostrzeżenie `release verification disabled by AGENT_ENV_RELEASE_VERIFY=off`.
   Każda inna wartość (w tym brak) oznacza weryfikację wymaganą. Domyślnie po
   D3 weryfikacja jest włączona.
7. **Testy i dokumentacja** — testy auto-update z zamockowanym GitHubem
   (dobry manifest przechodzi, zmanipulowany plik, zły podpis i nieznany klucz
   odrzucane przed budową i przed przełączeniem `current`), testy `upgrade` z
   lokalnym stubem, wpis w `console/CHANGELOG.md`, aktualizacja
   `console/docs/auto-update.md` i `console/docs/upgrade.md` z nową zmienną i
   kodami błędów, proof z rundy wdrażającej.

## Poza zakresem R211

- brak wymuszania weryfikacji w auto-update i `upgrade`,
- brak publikowania manifestu i klucza produkcyjnego,
- brak zmian wersji, narzędzi, grup, suit i bramek.
