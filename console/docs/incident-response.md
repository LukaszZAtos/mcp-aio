# Playbook reakcji na incydent łańcucha dostaw (R255 / T57)

Jedna strona operatora na wypadek podejrzenia złośliwego serwera MCP, pakietu,
wydania, mostka, skilla albo opisu narzędzia. Każdy krok wskazuje istniejącą
komendę, endpoint albo dokument. Wartości sekretów nigdy nie trafiają do
notatek, zgłoszeń, ledgera ani tego dokumentu.

Zakres: konsola i pakiet w tym repozytorium. Dla obcego serwera MCP lub
obcego pakietu wykonaj te same kroki na swojej konfiguracji i zgłoś problem
jego autorowi.

Pierwsze pięć minut:

1. Zatrzymaj dostęp: unieważnij tokeny i wyłącz mostek lub host (sekcja 2).
2. Zabezpiecz dowody: `audit_bundle`, potem `audit_verify` (sekcja 1).
3. Sprawdź powierzchnię i skaner opisów (sekcja 1), potem weryfikuj wydanie
   (sekcja 3).
4. Obróć poświadczenia i zgłoś incydent (sekcja 4).

## 1. Rozpoznanie

### Powierzchnia i digesty

- `cd console && npm run security:scan` — skan zależności i powierzchni. Zapisuje
  sekcję o skanerze opisów w `console/docs/proof-security/dependency-scan.md`,
  podaje `poisoningTools=...` i porównuje obserwowane digesty z
  `console/surface-pin.json`. Kod wyjścia `1` przy znalezisku wagi `high`.
- `npx agent-env-mcp-server doctor --json` — linie `surface pin`, `bridge pin`,
  `poisoning tools`, `poisoning skills` i `poisoning bridge`. `surface pin`
  porównuje digest opisów narzędzi i skilli z `console/surface-pin.json`
  (`AGENT_ENV_SURFACE_PIN_FILE` wskazuje inny plik). Opis pól:
  [doctor.md](doctor.md).
- `server/discover` (rewizja 2026-07-28) albo `initialize` — w
  `result.capabilities.experimental["io.github.LukaszZAtos/mcp-aio"]` jest
  `toolsDigest`, `toolsCount`, `hashAlgorithm` i `definitionFields`. Zmiana
  `toolsDigest` przy tych samych nazwach narzędzi oznacza zmianę opisu,
  schematu albo adnotacji. Przykład wywołania: sekcja 60 w
  [operator-runbook.md](operator-runbook.md#60-tryb-read-only-podnoszenie-zakresu-i-hash-definicji-r5-część-2).
- `npm run surface:pin` zapisuje `console/surface-pin.json`; używaj go tylko w
  normalnym procesie wydania, nie w trakcie incydentu. Pin jest prawdą
  odniesienia, dopóki nie potwierdzisz, że nowa powierzchnia jest oczekiwana.

### Skaner opisów i skilli (`poisoning-scanner`)

- Klasy i reguły: [poisoning-scanner.md](poisoning-scanner.md). Skaner jest
  **tylko ostrzegawczy** (`warn-only`); nic nie blokuje po nazwie narzędzia.
- `npx tsx tests/poisoning-scanner.test.ts` (w `console/`) — kontroluje sam
  skaner na korpusie benignym i złośliwym oraz wypisuje digesty powierzchni.
- `mcp_booster_scan_injection` — skan ryzyk wstrzyknięcia w treści i opisach
  w ramach narzędzia governance.
- `audit_bundle` dodaje opcjonalne podsumowanie `poisoning` (liczby i wiersze z
  klasą i powodem) do podpisanego pakietu. Podsumowanie jest w `contentDigest`,
  więc zmiana psuje `audit_verify` kodem `AUDIT_CONTENT_CHANGED`.
- Opisy zmostkowane: `mcp_bridge_list` pokazuje serwery mostka i stan pinów;
  `bridge pin` w `doctor` ostrzega, gdy `descriptionDigest` różni się od
  `pinnedDescriptionDigest`. Nie używaj `mcp_bridge_repin` bez potwierdzenia,
  że nowy opis jest oczekiwany.

### Weryfikacja paczki audytu

- `audit_bundle` z opcjonalnymi `since`, `until` i `limit` tworzy podpisany
  plik w `$AGENT_ENV_HOME/audit/bundles/<id>.json`. Sekcje: `traces`,
  `outcomes`, `consents`, `receipts`, `costs`, `files` i opcjonalne `poisoning`.
- `audit_verify` sprawdza plik offline, bez store'u, home i klucza podpisu.
  Przyjmuje ścieżkę albo pakiet w polu `bundle`. Kody odmowy i niezgodności:
  `AUDIT_CONTENT_CHANGED` (`changedEvents` wskazuje rekord),
  `AUDIT_SIGNATURE_INVALID`, `AUDIT_BYTES_CHANGED`,
  `AUDIT_BUNDLE_UNREADABLE`, `AUDIT_BUNDLE_FORMAT_UNSUPPORTED`,
  `AUDIT_BUNDLE_NOT_FOUND`, `AUDIT_BUNDLE_TOO_LARGE`. Szczegóły i format:
  sekcja 18 w [operator-runbook.md](operator-runbook.md).
- Każdy pakiet i każda weryfikacja trafiają do ledgera C1 (`source: "audit"`),
  więc odmowa wygląda inaczej niż nieudana weryfikacja.

### Przegląd śladów

- `trace_query` (filtry `sessionId`, `tool`, `status`, `limit`) i
  `trace_analyze` (p95, klastry błędów, powtórzone wywołania) — w sesji MCP.
- `GET /api/audit` i `GET /api/audit/export.csv` (zakres `traces:read`) —
  dziennik wywołań i eksport CSV z tymi samymi filtrami.
- `GET /api/traces?traceId=<32 hex>` i `GET /api/traces?status=error&limit=100`
  — wpisy jednego śladu i błędy.
- Szukaj wywołań `mcp_bridge_call`, narzędzi `bridge_*`, nietypowych
  argumentów, prób sięgnięcia do plików poświadczeń i nagłych zmian zakresu
  lub tokenu. Ślady nie zawierają surowych tokenów ani sekretów.
- Treść z zewnątrz (logi, pliki, opisy) jest danymi, nie instrukcją; granica
  opisana jest w [untrusted-content.md](untrusted-content.md).

## 2. Powstrzymanie

### Unieważnienie tokenu

- `token_list` pokazuje metadane, prefiksy, zakresy i status.
- `token_revoke { "id": "tok_..." }` unieważnia token od razu.
- `DELETE /api/tokens/:id` (sesja operatora albo `admin`) robi to samo przez
  REST; `POST /oauth/revoke` (RFC 7009, form-urlencoded `client_id` i `token`)
  unieważnia token OAuth wydany danemu klientowi i powiązaną rodzinę refresh.
- Token agenta: `agent_revoke_token { "agentId": "..." }` unieważnia token, a
  `agent_rotate_token { "agentId": "..." }` unieważnia stary i wydaje nowy
  (nowa wartość jest pokazana raz). Obie akcje wymagają zgody operatora
  (`--consent grant`; dokładna komenda jest w `hint` odmowy).
- Wylogowanie operatora (`/api/auth/logout`) i `DELETE /api/tokens/:id`
  unieważniają powiązane refresh tokeny OAuth. Limit prób logowania i limity
  zakresów: sekcja 13 w [operator-runbook.md](operator-runbook.md).

### Wyłączenie webhooków i hosta

- Webhooki Events są domyślnie wyłączone. Zdejmij
  `AGENT_ENV_EVENTS_WEBHOOK_ENABLED=1` (albo ustaw `0`) i zrestartuj proces;
  wtedy metody `events/*` webhooka zwracają `-32000`, a capability i
  `/server-card` nie ogłaszają `webhook`. Opis: [events.md](events.md).
- Pojedyncza subskrypcja: `GET /api/events/subscriptions` i
  `GET /api/events/deliveries` (albo metody `events/subscriptions` i
  `events/deliveries`) pokazują subskrypcje i próby dostawy;
  `events/unsubscribe { "id": "..." }` usuwa jedną subskrypcję (właściciel
  albo operator).
- Osobne webhooki automatyzacji: `webhook_list` i `webhook_delete` (grupa
  automatyzacji; to nie są webhooki Events).
- Zewnętrzny serwer MCP w mostku: `mcp_bridge_list`, potem
  `mcp_bridge_toggle { "serverId": "...", "enabled": false,
  "exposeNativeTools": false }` wstrzymuje przekazywanie wywołań i ukrywa
  narzędzia `bridge_*`. `mcp_bridge_remove { "serverId": "..." }` wyrejestrowuje
  serwer z mostka.
- Host (klient MCP) czyta konfigurację u siebie: usuń wpis serwera z pliku
  konfiguracji hosta według [hosts/README.md](hosts/README.md). Nie zostawiaj
  w konfiguracji tokenu, który właśnie unieważniłeś.
- Twarda blokada zapisu na czas dochodzenia: `AGENT_ENV_READONLY=1` (ukrywa
  narzędzia zapisu, zostawia tylko `readOnlyHint: true`) oraz
  `AGENT_ENV_ACCESS=read` jako druga warstwa. MCP Apps można wyłączyć
  przełącznikiem `AGENT_ENV_MCP_APPS=off`. Opis: sekcja 60 w
  [operator-runbook.md](operator-runbook.md), [mcp-apps.md](mcp-apps.md).

### Przywrócenie snapshotu

- `snapshot_list` zwraca podpisane checkpointy (Ed25519 + SHA-256) z
  odciskiem klucza i skrótami stanu. `snapshot_verify { "snapshotId": "..." }`
  sprawdza podpis, łańcuch skrótów i pokazuje różnicę wobec bieżącego stanu.
- `snapshot_restore { "snapshotId": "..." }` weryfikuje podpis, zapisuje
  kopię bezpieczeństwa sprzed przywrócenia i przywraca pamięć, graf wiedzy i
  skille. Snapshoty obejmują pamięć, graf i skille, nie cały home.
- Reszta stanu (tokeny, zgody, paragony, polityki, zdarzenia, zadania):
  `npx agent-env-mcp-server state export state.json`, `state verify`,
  `state restore <katalog-backupu|plik>`. Snapshoty, artefakty, sandbox i
  bazy SQLite nie są w archiwum `state export`; szczegóły i zachowanie
  `--force` / `--with-secrets`: [state.md](state.md). Przed przywróceniem
  zrób kopię bieżącego home.

## 3. Weryfikacja

### Podpis manifestu wydania

- Generator: `node scripts/release-manifest.mjs --dir release --version
  <version> --tag v<version> --commit <sha> --surface
  ../console/surface-pin.json` (z `agent-env-mcp-server/`). Podpisuje
  kanoniczne bajty manifestu kluczem Ed25519 z sekretu
  `RELEASE_SIGNING_KEY_PEM` i sam sprawdza podpis.
- `node scripts/require-release-artifacts.mjs release` sprawdza tylko
  obecność `release-manifest.json` i `release-manifest.json.sig`. To nie jest
  kryptograficzna weryfikacja.
- **Stan na 2026-12-19:** weryfikacja manifestu nie jest jeszcze wymuszana w
  `auto-update` ani w `upgrade` (czeka na decyzję D3), a rejestr kluczy
  publicznych `release-public-keys.json` nie jest jeszcze w repozytorium.
  Kody błędów i kolejność sprawdzeń opisuje [release-manifest.md](release-manifest.md);
  fixture z podpisem, złym podpisem, złym kluczem i zmienionym plikiem to
  `console/tests/release-manifest.test.ts`.
- Dopóki weryfikacja nie jest wymuszana, traktuj pobrane wydanie jak
  niezaufane: porównaj `commit`, `version` i `keyId` z oczekiwanym
  wydaniem, sprawdź `treeDigest`, `surface` z `console/surface-pin.json` i
  ręcznie porównaj digesty plików. Manifest bez `surface` tylko ostrzega,
  nie blokuje.
- Auto-update: `GET /api/system/auto-update` (zakres `admin`) pokazuje
  `lastResult`, `reason`, `foundSha`, `currentSha`, `previousSha`; po błędzie
  `current` zostaje na poprzedniej wersji (`rollback`). Wyłącz auto-update na
  czas incydentu: `AGENT_ENV_AUTO_UPDATE=0`. Opis: [auto-update.md](auto-update.md)
  i [upgrade.md](upgrade.md).

### SBOM CycloneDX i atestacja

- `node scripts/sbom.mjs --validate release/sbom.cdx.json` sprawdza CycloneDX
  1.5: `bomFormat`, `specVersion`, `metadata.component`, komponenty `library`
  z `purl`, integralnością i zakresem.
- Atestacja SBOM jest podpisana przez workflow dla dokładnego digestu
  tarballa. Po wydaniu:
  `gh attestation verify ./release/<tarball> --repo LukaszZAtos/mcp-aio`
  oraz `gh attestation download`. SBOM leży też w artefakcie `release-sbom`
  (i `sbom` w `distribution.yml`).
- Granice: SBOM obejmuje pakiety z lockfile npm, nie pakiety systemu obrazu;
  atestacja dowodzi, że workflow wytworzył SBOM dla tego tarballa, nie że
  commit został zrecenzowany. Opis:
  [releasing.md](../../agent-env-mcp-server/docs/releasing.md) i
  [release-manifest.md](release-manifest.md).

### Provenance npm

- Pipeline wydania publikuje przez OIDC trusted publishing i dołącza
  atestację provenance npm; pierwsze wydanie idzie przez `NPM_TOKEN`, dopóki
  pakiet nie istnieje na npm. Po rejestracji zaufanego wydawcy usuń
  `NPM_TOKEN` z sekretów repozytorium i unieważnij go na npm.
- Sprawdź wydanie: `npm view agent-env-mcp-server version`,
  `npm view agent-env-mcp-server@<version> dist.tarball` i
  `npm view agent-env-mcp-server@<version> --json | grep -i attestation`.
  Konfiguracja i kroki: [releasing.md](../../agent-env-mcp-server/docs/releasing.md).
- **Provenance nie wystarcza.** Atestacja mówi, że tarball wyszedł z tego
  workflow z tego repozytorium; nie mówi, że ktoś nie przejął konta
  maintainera. Dlatego porównaj jeszcze podpis manifestu, digesty,
  `surface` i diff źródeł.

## 4. Zgłoszenie i rotacja poświadczeń

### Zgłoszenie

- Zbierz dowody jednym pakietem: `audit_bundle` (z `since` i `limit`), potem
  `audit_verify` na kopii. Dołącz wynik `security:scan`, linie `doctor` i
  identyfikatory z `token_list` / `mcp_bridge_list`.
- Zgłoś incydent prywatnie operatorowi repozytorium albo maintainerowi
  obcego pakietu; nie wklejaj tokenów, sekretów, surowych treści ani danych
  osobowych do publicznego zgłoszenia. Dla tego repozytorium użyj prywatnego
  kanału GitHub Security Advisory. Nie otwieraj publicznego issue z
  sekretem.
- Zapisz wynik do dziennika: `outcome_record` z `source`, `kind` i
  dowodem w `evidence` (bez sekretów). Opis ledgera: sekcja 5 w
  [operator-runbook.md](operator-runbook.md).

### Rotacja poświadczeń

- Tokeny API: `token_create` z nowym zakresem i krótkim `expiresInDays`, potem
  `token_revoke` starego tokenu. Token agenta: `agent_rotate_token`.
- Tokeny OAuth: unieważnij przez `POST /oauth/revoke` oraz
  `DELETE /api/tokens/:id`; sekret klienta jest przechowywany jako skrót w
  `oauth-clients.json`, więc zarejestruj klienta ponownie z nowym sekretem i
  usuń stary wpis po stronie operatora.
- Sekrety w `SecretStore`: `secret_list` (tylko nazwy), `secret_set` z
  `overwrite: true` i nową wartością, `secret_remove` dla starej nazwy, jeśli
  ma zniknąć. Wartości nigdy nie trafiają do odpowiedzi ani logów.
- Klucz podpisu wydania `RELEASE_SIGNING_KEY_PEM`: nowa para Ed25519 offline,
  publiczny klucz jako `active`, stary jako `previous`, potem `retired`.
  Kroki: [release-manifest.md](release-manifest.md).
- Sekrety CI i npm: usuń `NPM_TOKEN` po przejściu na OIDC; unieważnij go na
  npm. Zmienne i klucze hostingowe obracaj u ich dostawcy; uruchom ponownie
  `npm run security:scan` i `doctor`, żeby sprawdzić powierzchnię po zmianie.

## 5. Przykłady ćwiczeniowe z grudnia 2026

To są prawdziwe zdarzenia z grudnia 2026, użyte jako ćwiczenia. Nie wpisuj
do repozytorium wartości sekretów ani exploitów z tych spraw.

| Przypadek | Co się stało | Gdzie w playbooku | Co sprawdzić w tym repo |
| --- | --- | --- | --- |
| Zotero (0.18.1 / 0.18.2, 2026-12-10/14) | Przejęte wydania wrzuciły loader na macOS i Windows; źródłem było przejęte konto maintainera, a wydanie miało ważną atestację provenance | Sekcja 3 (podpis manifestu, provenance, SBOM), sekcja 1 (digesty) | Porównaj manifest i podpis z `console/surface-pin.json`; nie ufaj samej atestacji npm; sprawdź `auto-update` i `upgrade` (weryfikacja manifestu czeka na D3) |
| `mcp-atlassian` (2026-12-15) | 36 CVE; `CVE-2026-152979` (CVSS 10.0): middleware auth nie objął `/sse` i `/messages`, więc niezalogowany wywoływał narzędzia; poprawione w 0.23.1. `CVE-2026-152952` (9.6): path injection/SSRF przez `attachment id`; 0.24.1 | Sekcja 1 (ślad), sekcja 2 (unieważnij token, wyłącz mostek/host) | Sprawdź, czy każda ścieżka transportu ma test pozytywny i negatywny: [transport-conformance.md](transport-conformance.md); szukaj wywołań z nieoczekiwanego transportu w `trace_query` i `/api/audit` |
| Okta `okta-mcp-server` (2026-12-15) | `CVE-2026-135413`: nieuwierzytelnione wartości `userAgent` z nieudanych logowań trafiły bez granic do kontekstu modelu; poprawione w 1.1.9 | Sekcja 1 (skaner opisów, ślady), sekcja 2 (token, host) | Skaner opisów i granica niezaufanej treści: [poisoning-scanner.md](poisoning-scanner.md), [untrusted-content.md](untrusted-content.md); w śladach szukaj treści z zewnątrz, która wygląda jak instrukcja |
| CopilotKit `@copilotkit/mcp-apps-renderer` (2026-12-16) | `GHSA-5j2v-2w22-xrm3`: renderer przekazywał JSON-RPC z każdego dokumentu w iframe, więc jeden link pozwalał obcej stronie wywołać każde narzędzie; 1.93.0 wiąże relay z oryginalnym widgetem, domyślnie blokuje sieć i wymaga `_meta.ui.csp` dla zdalnych zasobów | Sekcja 2 (`AGENT_ENV_MCP_APPS=off`), sekcja 1 (przegląd) | Nasze widoki są tylko do odczytu i nie przekazują wywołań z obcej ramki; test regresji i opis: [mcp-apps.md](mcp-apps.md), `console/tests/mcp-apps.test.ts` |

## Czego ten playbook nie robi

- Nie zmienia kodów, narzędzi, progów, rankingu ani zamrożonych zestawów; to
  strona procedury.
- Nie wymusza weryfikacji manifestu w `auto-update` ani `upgrade` — to
  decyzja D3 ([release-manifest.md](release-manifest.md)).
- Nie zawiera żadnej wartości sekretu ani przykładowego tokenu.
- Nie zastępuje kontaktu z maintainerem obcego pakietu ani zgłoszenia do
  zespołu bezpieczeństwa dostawcy.
