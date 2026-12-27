# R534 streaming export, offline SLA verifier, retention and R533 review — proof

Round R534 on top of R533 (`7c794857`). No npm publish, tag, force push,
version bump or threshold/budget change.

## 1. Findings, fixes and regression tests

| # | Finding | Fix | Regression test |
| --- | --- | --- | --- |
| 1 | R533 recommendation export built at most 50 pages (5,000 rows), supported only CSV/JSON, had no paging or total header, and the list/export silently ignored unknown `kind` values. Call health `summary.groups` were not clickable, export links dropped a group filter, and fast filter changes could apply stale responses. | `GET /api/observability/recommendations/export` supports `format=json\|csv\|ndjson`; CSV and NDJSON stream page by page with no row cap and JSON returns all rows or a strict `page`/`pageSize` slice (1–100, 400 `INVALID_RECOMMENDATION_PAGE`/`INVALID_RECOMMENDATION_PAGE_SIZE`). Every response sets `X-Total-Count`, `X-Returned-Count`, `X-Recommendation-Ranking` (and `X-Page`/`X-Page-Size`); NDJSON begins with a `meta` line (`total`, `returned`, `page`, `pageSize`, `filters`, `ranking`). `never_used` stays folded unless `expand=never_used` (or `kind=never_used`) is requested. Unknown `kind` answers 400 `INVALID_RECOMMENDATION_KIND` in list and export. `RecommendationPanel` group rows are buttons (`[data-rec-group]`, active state, `[data-rec-group-clear]`), carry `group` into list/export links, add `[data-rec-export="ndjson"]`, and use a `requestSeq` guard for stale responses. | `trace-anomaly.test.ts` R534: streamed CSV rows equal buffered CSV; `console-views.test.ts` R534: NDJSON meta/order parity, CSV/JSON totals, page slice parity, group-filtered export, `never_used` on demand, 400 validation codes; `call-health-browser.mjs`: group click/active/export link/clear and NDJSON link in six languages. |
| 2 | No offline CLI verified a downloaded signed export against the chain; only a single-file endpoint existed and the full chain could not be exported. | `sla-export-verifier.ts` verifies the export file (content digest, Ed25519 signature, chain entry) and chain (`prevHash`/`entryHash`, recomputed `entryHash`), matches the file to its chain entry (index, hashes, content digest, format, timestamps, key id, signature), and parses JSON object/array or NDJSON chains. `console/scripts/verify-sla-export.mts` (`npm run verify:sla-export -- <file> --chain <file> [--json]`) exits 0/1/2. New operator route `GET /api/observability/sla/queue/metrics/exports/chain?format=json\|ndjson` returns `chain`, `chainState` (`trimmedStart`, `firstIndex`, `trimmedAt`) and `entries`; NDJSON starts with `meta`; 400 `INVALID_SLA_CHAIN_FORMAT`; non-operators get 403. Usage: `console/docs/sla-export-verification.md`. | `trace-anomaly.test.ts` R534: valid pair, missing entry, tampered file, JSON and NDJSON chain parsing; `console-views.test.ts` R534: JSON/NDJSON chain export parity, authz, invalid format, persisted `trimmedStart` reported on trimmed chain and history. |
| 3 | Long-running states grew without age/size limits: chain capped only by `.slice(-200)` with no persisted `trimmedStart` and old export files were never deleted; a chain file over 1,000,000 B was silently read as an empty chain; `osiris-stall-alerts.json` kept alerts forever and the watcher processed only 20 stalled tasks; `sla-deliveries.json`, `skill-sync-state.json` and `sla-metrics-exports/` lacked age/size retention. | Chain/export retention keeps 200 entries / 90 days / 200 files / 20 MiB, removes dropped entries together with their files, removes orphan files older than 24 h, and persists `trimmedStart`, `firstIndex`, `trimmedAt` (schema still `version: 1`); corrupt or oversized chain files report an error instead of resetting. `osiris-stall-alerts.json` keeps 100 alerts / 30 days / 500 keys (daily keys 2 days, level-2 keys for active tasks) and persists `trimmedStart`/`trimmedAt`, exposed as `stallHistoryTrimmed`/`stallHistoryTrimmedAt`; schema stays `version: 1`. Stall watcher limit raised from 20 to 100 tasks and returns `watched`/`watchLimit`/`truncated`. `sla-deliveries.json` keeps 200 delivery records and 100 history entries for 365 days. `skill-sync-state.json` keeps 20 runs / 30 days, 200 backoffs / 7-day expired backoff age and a 2 MiB save cap. | `trace-anomaly.test.ts` R534: `trimSlaMetricsChain` count/age, skill sync prune, SLA delivery/history age prune; `console-views.test.ts` R534: 25 stalled tasks watched in one pass, old stall alert dropped, persisted `trimmedStart`, `stallHistoryTrimmed` in osiris and JSON export, trimmed chain state. |
| 4 | R533 logic review: export and lookup pagination loops were capped by `page < 50`; `parseRecommendationFilterQuery` accepted any `kind`; recommendation UI could show a stale response; chain read treated unreadable/oversized files as empty. | Removed the 50-page caps in `collectRecommendationsForExport` and `findRecommendationById` (progress guard prevents loops); validated `kind`; added UI request sequence guard; chain read distinguishes missing (empty/ok) from unreadable/invalid/too-large (reported error, export refuses to overwrite). | Covered by the R534 blocks above (`kind` 400, streamed totals, chain state, UI source check). |
| 5 | Next plan item: the best-in-class plan file is absent from this checkout. | Candidate for R535: stream recommendation pages over an explicit cursor/`after` token, add CLI verification for multiple export files in one run, and expose retention status in operator health UI. | Recorded here; no extra feature built. |

Limits: recommendation export reads traces with the existing 5,000-event read
window and `buildToolRecommendations` still accepts up to 100 rows per page;
the stream loops until `hasMore` is false, so there is no artificial row cap
inside the recommendation builder. `never_used` rows are folded by default and
only listed with `expand=never_used` or `kind=never_used`. Chain retention is
200 entries / 90 days / 20 MiB; a trimmed chain proves only the retained suffix
(`trimmedStart: true`, first index > 1), not the dropped prefix. Chain files
over 1,000,000 B are rejected rather than parsed. `sla-deliveries.json` history
is trimmed in `prune` and persists only when the service runs a queue or
delivery operation. Stall watcher processes at most 100 stalled tasks per
pass; remaining tasks are reported via `detected > watched`/`truncated` and
processed on the next pass. Browser E2E needs Chromium and runs in CI; no local
Chromium here.

## 2. Verification

- `trace-anomaly.test.ts`, `console-views.test.ts`,
  `route-authz-audit.test.ts`, `mcp-surface-docs.test.ts`,
  `tool-descriptions-scan.test.ts` PASS.
- Console `tsc --noEmit`, root `tsc --noEmit`, console build and chunk budget
  PASS (53/53 budgets, `call-health` 138,045 B ≤ 139,799 B).
- `i18n:gate`, `i18n-build.mts --check` (8,314 keys, 0 gaps), `security:scan`,
  `check:facts`, `verify:docs` (29 files), root build,
  `build-id --write/--check` PASS.
- CLI smoke: signed fixture + JSON and NDJSON chain verify with exit 0;
  tampered export fails with exit 1 and `export_file:content_changed`.
- `check-screenshots` and `ci.yml` are verified after the hero refresh and
  helper workflow push (see final report).
