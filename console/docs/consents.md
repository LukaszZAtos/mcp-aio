# Zgody poza pasmem w konsoli (R123)

Widok `?view=consents` („Zgody poza pasmem” / „Out-of-band approvals”) pozwala
operatorowi przejrzeć żądania zatwierdzenia akcji nieodwracalnych z R114 i
zatwierdzić lub odrzucić oczekujące żądanie bez wchodzenia w terminal. Korzysta
z istniejącego magazynu `$AGENT_ENV_HOME/consents/approvals.jsonl` i nie zmienia
działania tras ani zapisu zgód.

## Trasy

| Trasa | Zakres | Działanie |
| --- | --- | --- |
| `GET /api/consents/oob` | `traces:read` | Domyślnie zwraca tylko oczekujące zgody. `?status=pending\|approved\|rejected\|expired\|consumed` filtruje po statusie (z pierwszeństwem nad domyślnym pending), a `?all=1` (lub `?all=true`, odpowiednik CLI `--consent list --all`) zwraca pełny rejestr. |
| `POST /api/consents/oob/:id/decide` | `admin` | Przyjmuje `{ "decision": "approved" \| "rejected", "note"?: string }`. Zwraca `200 { ok: true, approval }`, `400 INVALID_ARGUMENTS`, `404 APPROVAL_NOT_FOUND` albo `409 CONSENT_EXPIRED` / `CONSENT_ALREADY_DECIDED` z `{ ok: false, code, reason, approval, denial }`. |

### Pola tylko do odczytu dodane w R123

`GET /api/consents/oob` zwraca teraz obok dotychczasowego `approvals` dwa
bezpieczne pola odczytu:

- `enabled: boolean` — wynik `approvalsOutOfBandEnabled(config)`, czyli czy na
  serwerze włączono `AGENT_ENV_APPROVALS_OUT_OF_BAND_ENABLED=1`. Widok używa
  tego pola, aby pokazać stan „wyłączone” zamiast udawać pustą listę.
- `statusCounts: { pending, approved, rejected, expired, consumed }` — liczba
  zgód w każdym statusie w całym rejestrze (włącznie z wygasłymi i zużytymi),
  niezależnie od aktywnego filtra. Dzięki temu liczby przy statusach zostają
  pełne również przy filtrze `?status=...` i w widoku tylko oczekujących.

Filtrowanie i sortowanie pozostały bez zmian: `list({ includeInactive: true })`
zwraca rekordy, a trasa wybiera z nich `status` albo pending/all tak jak
wcześniej. Pola `enabled` i `statusCounts` nie zawierają identyfikatorów,
tokenów ani treści. Test
`console/tests/execution-security.test.ts` sprawdza oba pola, w tym
`enabled: false` przy wyłączonym przełączniku.

## Bezpieczne pola w widoku

`console/src/lib/consents.ts` czyta odpowiedź defensywnie i zostawia wyłącznie:
`id`, `tool`, `action`, `profileId`, `status`, `createdAt`, `expiresAt`,
`decidedAt`. Odrzuca `digest`, `tokenId`, `sessionId`, `agent`, `requestedBy`,
`decidedBy`, `decisionNote`, surowe argumenty, `_meta` i nieznane pola. DOM
nigdy nie zawiera sekretów, treści argumentów ani danych z `_meta`; widok
pokazuje też stałą notę o tym, czego nie wyświetla.

## Widok `?view=consents`

- Nagłówek z ikoną, tytułem, plakietką `traces:read / admin`, opisem i
  przyciskiem odświeżenia.
- Filtr statusu (wszystkie + pięć statusów), liczba zgód w każdym statusie oraz
  przełącznik zakresu „Tylko oczekujące” / „Wszystkie” (`aria-pressed`,
  `all=1` w API). Wybór statusu innego niż `pending` automatycznie włącza zakres
  „Wszystkie”; powrót do „Tylko oczekujące” czyści taki filtr.
- Wiersz zgody: status, `oob_...`, narzędzie, akcja i profil (jeśli bezpieczne),
  czas wygaśnięcia, utworzenia i rozstrzygnięcia oraz informacja, gdy żądanie
  wygasło. Przyciski „Zatwierdź” i „Odrzuć” są tylko dla statusu `pending`.
- Oba przyciski otwierają modalny dialog potwierdzenia (`role="dialog"`,
  `aria-modal="true"`, opis z identyfikatorem i narzędziem). Fokus wchodzi na
  przycisk potwierdzenia, Escape i „Anuluj” zamykają dialog i wracają fokusem do
  przycisku w wierszu. Po sukcesie wysyłany jest `POST`, lista odświeża bieżące
  zapytanie, komunikat pojawia się w `aria-live="polite"`, a nagłówek komunikatu
  dostaje fokus.
- Stany: ładowanie, pusty (osobny tytuł dla pending i dla „Wszystkie”), pusty po
  filtrze z przyciskiem „Wyczyść filtry”, błąd z przyciskiem „Spróbuj ponownie”
  oraz stan wyłączony z komunikatem i nazwą zmiennej
  `AGENT_ENV_APPROVALS_OUT_OF_BAND_ENABLED=1` (bez filtrów i listy).
- Czytelne błędy: lista — 401/403 (brak `traces:read` lub zakresu `console:*`),
  404/405 (brak endpointu), 400, sieć, błąd serwera; decyzja — 401/403 (brak
  `admin`/`console:*`), 404, 409 (już rozstrzygnięte lub wygasłe), 400, 405,
  sieć, błąd serwera. Dialog po błędzie decyzji zostaje otwarty.
- Wszystkie teksty są w katalogu i18n w sześciu językach (EN, PL, DE, ES, FR,
  UK), widok korzysta z ośmiu motywów konsoli (Retro terminal bez zmian) i
  układu istniejących widoków. Link w nawigacji jest tylko w miejscu linków
  feedback/deliveries.

## Testy i dowód

- `console/tests/feedback-view.test.ts` (rozszerzenie istniejącej suity, bez
  nowego pliku testowego): parser, ścieżki, klasyfikacja błędów, katalog i18n,
  render JSDOM, filtr i liczby statusów, przełącznik all/pending, dialogi
  zatwierdzenia i odrzucenia, Escape i powrót fokusu, POST i odświeżenie,
  `aria-live`, błędy decyzji (403/404/409/400/405/sieć/500), błędy listy, stan
  wyłączony, puste stany i brak sekretów w DOM.
- `console/tests/execution-security.test.ts`: `enabled` i `statusCounts` w
  odpowiedzi GET, filtr statusu i `enabled: false` przy wyłączonym przełączniku.
- `console/scripts/i18n-widths.mts` i `console/scripts/axe-scan.mts` obejmują
  trasę `consents`; wyniki axe (0 naruszeń) i szerokości (0 przepełnień) dla
  8 motywów × 6 języków × stanów i 4 szerokości są w
  `console/docs/proof/consents-a11y.md`, a zrzuty w
  `console/docs/proof/consents-{en,pl}-1440.png` i
  `console/docs/proof/consents-pl-375.png`.
