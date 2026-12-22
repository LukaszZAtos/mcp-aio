# R350 — Console widths Polish detector fix

Date: 2026-12-20. Base `main`: `d11c7f40` (includes R348, `0f788721`, `9a84e5c6`,
R344/T111, R351/T109, snapshot/skill recovery and the earlier R346/d52/eb7 work).
Version stays **0.1.72**. No threshold, check name, version, publish, tag or
workflow was changed. No other chat's commit was reverted.

## What failed

CI on `73ebd1cc` (`Console widths`, job 155996464019) reported:

```text
en  375 discovery            overflow    0px  pl-letters    0  pl-words   2
en  768 discovery            overflow    0px  pl-letters    0  pl-words   2
en 1024 discovery            overflow    0px  pl-letters    0  pl-words   2
en 1440 discovery            overflow    0px  pl-letters    0  pl-words   2

Width proof failed:
- Polish in English at discovery 375px: 2 words, 0 letters
- Polish in English at discovery 768px: 2 words, 0 letters
- Polish in English at discovery 1024px: 2 words, 0 letters
- Polish in English at discovery 1440px: 2 words, 0 letters
```

`/discovery` was the only route that failed in English; the other 49 English
routes read `0` words and `0` letters.

## Local reproduction (before the fix)

The CI screenshot `discovery-en-375.png` shows the worker port `45769`. The page
ETag changes with the port, so random local ports mostly did not hit the bad
token (12 random-port runs of the single route were green). For a deterministic
reproduction I temporarily bound the same port with `I18N_WIDTHS_TEST_PORT=45769`
(not committed) and ran:

```text
npx tsx scripts/i18n-widths.mts --widths=375 --langs=en --routes=discovery
```

Raw row before the fix, now printing `polishSample`:

```text
en  375 discovery            overflow    0px  pl-letters    0  pl-words   2  pl-sample "Sa, Sa"

Width proof failed:
- Polish in English at discovery 375px: 2 words, 0 letters — Sa, Sa
```

The same page text showed why:

```text
line 127: "3-Sa-cD198U2_Sl-6ki2ujrRuNCvrF5gQTOcNm0hDc8"
line 273:       "etag": "\\"3-Sa-cD198U2_Sl-6ki2ujrRuNCvrF5gQTOcNm0hDc8\\"",
```

The ETag appears twice on the discovery page: once in the endpoint probe and
once in the visible raw JSON. Its base64url token `Sa` sits between `-`
characters, and the hardcoded Polish word list contains `sa`. Both occurrences
matched `\b(sa)\b`; no Polish diacritics were present; the old `polishSample`
only searched the catalog word list, so CI printed no sample. This was a false
alarm on a technical identifier, not Polish UI copy. Because the ETag depends on
the random port, the old detector could fail intermittently on discovery.

## Fix

- Extracted the detector to `console/scripts/i18n-widths-detect.mts` (shared by
  the width proof and tests). It still counts Polish letters and both word lists
  (`POLISH_WORDS` and `scripts/i18n-pl-words.json`).
- Before word matching, it masks non-UI tokens: quoted JSON keys, URLs, paths,
  dotted/underscored/camelCase keys, route names supplied from `ROUTES`,
  ETags/hashes/versions, hyphenated identifiers and endonym language names.
  Real Polish words in ordinary text remain unchanged and are still counted.
- `polishSample` now covers both word lists, so every failure names the counted
  text; the stdout row prints `pl-sample` for every measurement.
- Tests were added to the existing `console/tests/discovery-view.test.ts`
  (no new test file; suites stay 88). Red before the fix:

```text
AssertionError [ERR_ASSERTION]: ETag tokens are not Polish words
2 !== 0
```

- Green after the fix (`npx tsx tests/discovery-view.test.ts`):

```text
discovery-view: parser, secrets/tools, empty/error/retry, 304/406, raw copy, route and i18n catalog OK
```

- Deterministic port `45769` after the fix:

```text
en  375 discovery            overflow    0px  pl-letters    0  pl-words   0  pl-sample -
Width proof passed: no overflow, no new Polish in English, no layout QA findings.
```

## The check still catches real Polish

Direct detector output (same module, same catalog word list):

```text
real Polish {"polishLetters":4,"polishWords":7,"polishSample":"Brak, danych, Wybierz, Brak, danych, Wybierz"}
ASCII Polish {"polishLetters":0,"polishWords":9,"polishSample":"toku, brak, danych, lista, zadan, toku"}
ETag {"polishLetters":0,"polishWords":0,"polishSample":""}
route {"polishLetters":0,"polishWords":0,"polishSample":""}
keys {"polishLetters":0,"polishWords":0,"polishSample":""}
identifier {"polishLetters":0,"polishWords":0,"polishSample":""}
language {"polishLetters":0,"polishWords":0,"polishSample":""}
mixed {"polishLetters":0,"polishWords":4,"polishSample":"Brak, danych, Brak, danych"}
```

The existing test also checks that `Brak danych` next to the same ETag still
counts the Polish words and never includes `Sa` in the sample.

## Further d52fd7c / eb7c444 checks

- **Operator console locally:** `npm run lint` exit 0; `npm run i18n:gate` exit 0
  (`109 UI files + server files, 101 allowlisted texts, 4 allowlisted paths`);
  `npm run build` exit 0; `npm test` exit 0 (88 suites, including the new
  `previous-assets.test.ts` and `skill-routing.test.ts`); memory recall gate
  exit 0 (4/4 thresholds: recall@1 0.675, recall@5 0.875; corpus 412 files /
  5,646 chunks).
- **Console widths locally:** full run on the same console view tree
  (`d83e35e8`; the later commits to `d11c7f40` change server/store/scripts only,
  no console view files) — 50 routes x 4 widths x 6 languages = 1,200
  measurements, Chromium 141.0.7390.37 — exit 0:
  - Overflow: 0 of 1,200 measurements read over 0 px.
  - Polish in English: 0 words and 0 letters on 0 routes (50 routes read clean).
  - Layout QA: 0 findings on 0 of 1,200 views (3,600 checks).
  - The run still notes `52` sidebar sections vs `50` listed routes (pre-existing
    warning, not a failure; both new views are sidebar entries).
- **i18n keys in the six languages:** all six catalogs have the same **7,829**
  keys and 0 missing keys; `app.viewFailed` and `app.reloadPage` from `eb7c444`
  exist in pl/en/de/es/fr/uk.
- **Source-input observation (not changed in R350):** `eb7c444` added those two
  keys directly to the generated `src/lib/locales/*.ts` files, not to
  `scripts/i18n-base.json` or the translation part files. A later
  `scripts/i18n-build.mts` run would drop them. This is outside the width fix;
  no catalog build input was modified here.

## Gates on the final tree

- `npm test` — exit 0 (88 suites; new tests in existing `discovery-view.test.ts`).
- `npm run lint` — exit 0.
- `npm run build` — exit 0.
- `cd agent-env-mcp-server && npm run verify:docs` — exit 0.
- `npm run check:facts` — exit 0 (0.1.72, 387 tools / 52 groups, 88 suites, 7 profiles).
- `cd console && npm run verify:generated` — exit 0 (6/6 fresh after refreshing
  `src/build-id.ts` to `136805e042303ce4` on the rebased tree).
- `cd console && npm run security:scan` — exit 0 (high=0, medium=102, files=348,
  packages=391; `dependency-scan.md` refreshed for the rebased tree; source
  lines 182,536).
- `npm run i18n:gate` — exit 0; memory recall gate — exit 0.
- Full `npx tsx scripts/i18n-widths.mts` — exit 0 (result above).
