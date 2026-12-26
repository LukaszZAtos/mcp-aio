# R516: localized cap refusals keep the hardcoded text gate green

## Problem

R514 (`ELEVATION_LIMIT`) and R515 (`SSE_TICKET_LIMIT`) added English error
strings directly in `console/server.ts` without catalog keys. The
`Hardcoded text gate` step in `ci.yml` (`npm run i18n:gate`) failed on `main`,
which skipped the client bundle build and the end-to-end suite in the
Operator console job.

## Fix

- `console/server.ts` sends both messages through
  `localizeServerText(..., resolveServerLang(req.query, req.header('accept-language')))`.
- Added keys `elevation-limit` and `sse-ticket-limit` to
  `console/scripts/i18n-base.json`, `console/scripts/i18n-en.json`, the four
  translation parts under `console/scripts/i18n-{de,es,fr,uk}/part-r515.json`,
  and mapped the English source strings in `console/src/server/error-sources.json`.
- Rebuilt all six catalogs with `npx tsx scripts/i18n-build.mts`.

## Verification

- `npx tsx scripts/i18n-build.mts`: 8111 keys, 0 gaps.
- `npm run i18n:gate`: OK (122 UI files + server files, 109 allowlisted texts,
  4 allowlisted paths).
- `npx tsc --noEmit`: PASS.
- `node scripts/check-facts.mjs`: PASS.
