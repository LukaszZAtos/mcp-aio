# Changelog — mcp-aio-console

Notable changes to the operator console in `console/`. The format follows
[Keep a Changelog](https://keepachangelog.com/en/1.1.0/).

## 0.1.1 - 2026-12-11

### Fixed

- **Podwójne kodowanie ciał JSON (`console/src/lib/api.ts`).** Około 34 miejsc
  przekazywało do `apiRequest` ciało już zamienione przez `JSON.stringify`, a
  helper kodował je drugi raz. Serwer odpowiadał `400` i wypisywał
  `SyntaxError` z `body-parser`, a przyciski kończyły się błędem bez skutku.
  Helper przepuszcza teraz tekst JSON bez zmian i nadal podaje sparsowany obiekt
  do synchronizacji między kartami. Sprawdzone: `PATCH /api/roi/config` → 200,
  `POST /api/skill-matrix/auto-assign-training` → 201 (trzy luki naraz).
- **Brakująca trasa huba koordynacji (`console/src/views/McpCatalogBridgeView.tsx`).**
  Widok Katalog i Mostek MCP pytał `GET /api/coordination-hub/overview`, którego
  serwer nie ma; przeglądarka dostawała 404, a panel rejestru uniwersalnego był
  pusty. Widok czyta teraz `GET /api/coordination-hub`.
- **Alerty budżetu zasłaniały konsolę (`console/src/components/ResourceNotificationToasts.tsx`).**
  Zasiane alerty otwierały trzy wysokie karty nad prawą kolumną każdego widoku.
  Karty startują zwinięte, a stos przewija się w obrębie okna.
- **Tokeny z CLI pakietu nie działały w konsoli i ginęły z `tokens.json`.**
  Konsola i CLI pakietu mają własne `TokenStore` i pisały różne pola tego samego
  pliku (`tokenHash` kontra `hash`). Token z `--token-create` dawał `500` przy
  każdym żądaniu z `Authorization`, a zapis CLI usuwał tokeny konsoli. Oba magazyny
  czytają teraz oba pola, zapisują oba i porównują skrót całego tokenu, więc
  działają oba formaty (`aenv_<sekret>` i `aenv_<id>_<sekret>`). Sprawdzone:
  token z CLI → `GET /api/overview` 200 i `tools/list` 298 narzędzi; token z
  konsoli widoczny w `--token-list`; żaden token nie zniknął.

### Added

- `console/docs/operator-runbook.md`: podgląd na porcie 3000 po restarcie
  maszyny, hasło operatora, wydanie tokenu przez API i przez `--token-create`,
  klient MCP z `tools/list`, oraz trzy procedury audytu zapisane w pamięci MCP
  (`skills/preview-restart`, `skills/view-audit`, `skills/contrast-check`).

### Known limits

- Audyt widoków był wybiórczy: wszystkie 36 pozycji menu odwiedzone, ale
  kliknięto tylko akcje nazwane czasownikiem, najwyżej dwie na widok, bez akcji
  niszczących. Formularze sprawdzono punktowo.
