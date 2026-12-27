# R533 recommendation ranking, SLA export history and R530–R532 bug fixes — proof

Round R533 on top of R532 (`78ea1dee`). No npm publish, tag, force push,
version bump or threshold/budget change.

## 1. Findings, fixes and regression tests

| # | Finding | Fix | Regression test |
| --- | --- | --- | --- |
| 1 | R532 data audit: 404 recommendations, first 25 held 15 `never_used` and 10 `large_schema_low_usage`; no rank/impact, no grouping, no data-only/severity filter and no console export. | `tool-learning.ts` adds deterministic `impact` (0–100 by kind + severity) and contiguous 1-based `rank`, stable sort (impact desc, severity high>medium>low, calls desc, kind/subject/id), `summary.groups`, folded `summary.neverUsed`, `expand=never_used` / `kind=never_used`, `dataOnly=1` (drops `never_used` and zero-call `large_schema_low_usage`), `severity=` and `buildRecommendationsCsv`. `GET /api/observability/recommendations` exposes filters/rank/impact/groups; `GET /api/observability/recommendations/export?format=csv\|json` exports the full filtered ranking with 400 `INVALID_RECOMMENDATION_*` validation. Call health loads the lazy `RecommendationPanel` with rank/impact columns, groups, never_used counter/toggle, filters and export links; `call-health` chunk stays 138,072 B ≤ 139,799 B. | `trace-anomaly.test.ts` R533: fold/expand, dataOnly, severity, rank/impact ordering, group summary, CSV header/order; `console-views.test.ts` R533: default fold, expand tools, dataOnly/severity, 400 validation, CSV/JSON ranking parity, export auth; `call-health-browser.mjs` six-language UI assertions. |
| 2 | SLA metrics exports had no history or audit-chain preview in the console; chain entries did not store the signature, so `entryHash` could not be recomputed from the chain alone. | `sla-metrics-export.ts` stores `signature` in chain entries and adds `verifySlaMetricsChain` (genesis zero hash, sequential `prevHash`, contiguous index, recomputed `entryHash`, `trimmedStart` for the 200-entry cap). New operator endpoints `GET /api/observability/sla/queue/metrics/exports?limit=1..100` (chain verification + per-file offline verification) and `GET /api/observability/sla/queue/metrics/exports/:id/download` (signed file download; strict id, 404 missing). Call health shows chain status, export rows, verification, create button and download links. | `trace-anomaly.test.ts` R532/R533: chain signature, valid link, tampered `prevHash`/`entryHash`, trimmed chain; `console-views.test.ts` R533: history 200, chain ok, per-file verification, 403 for agent, 400 limit/id, 404 missing, downloaded file verifies offline with `verifySlaMetricsExport`, tampered chain reports `brokenAt=1`/`prev_hash_mismatch`. |
| 3 | R532 gap closure: JSON `/api/observability/export` did not carry `stallHistory`; `osirisStalled` exposed only `thresholdMinutes` while loop/UI used `stallThresholdMinutes`. | JSON export adds `stallHistory` (last 100) and `stallThresholdMinutes`; `osirisStalled` returns `stallThresholdMinutes` mirroring `thresholdMinutes`. | `console-views.test.ts` R533: export has `stallHistory` and threshold equal to both `osirisStalled` and `osiris.loop.stallThresholdMinutes`. |
| 4 | R530–R532 logic review: `SlaDeliveryService.processQueue` pruned expired dead letters in memory but wrote the state only when due jobs existed, so prune-only expiry was lost; `maybeEmitOsirisStalled` kept `tasks`/`keys` for tasks that were no longer stalled, so a later regression could inherit an old `firstAlertAt`/`lastAlertDate`/level-2 state. | `prune` returns `changed`; `queueStatus` and `processQueue` persist whenever pruning changed state (even with zero due jobs). `maybeEmitOsirisStalled` keeps alert state/keys only for currently stalled `task:status` bases before trimming. UTC dates, lock coverage and bounded queues were checked; remaining bounds are listed below. | `trace-anomaly.test.ts` R533 regression: `processQueue` with only an expired dead letter writes `deadLetters=0` and `metrics.expired=1`; `console-views.test.ts` R533 regression: injected ghost task/key state is removed by the next SLA watch. |
| 5 | Next plan item: the referenced best-in-class plan file is absent from this checkout; time went to R530–R532 review and R533 closure. | Candidate for R534: recommendation export pagination/streaming cap review, per-group drill-down filter in Call health, and SLA chain export/verification CLI from downloaded file. | Recorded here; no extra feature built. |

Conscious limits: the recommendation export collector caps at 5,000 rows
(100-row pages) and exports the visible list, so `never_used` rows are exported
only with `expand=never_used`; CSV uses rendered/redacted reason/action text.
The audit chain is capped at 200 entries: `verifySlaMetricsChain` reports
`trimmedStart=true` for a retained slice whose first entry has index > 1 and
cannot prove the dropped prefix. History verifies on-disk files for the latest
`limit` rows (max 100); older files stay on disk. Signed files use the local
snapshot Ed25519 key and verify offline with the public key embedded in the
file. The stall watcher processes at most 20 stalled tasks per watch, and stale
state pruning keeps state for all currently stalled tasks (not only the first
20). Browser E2E needs Chromium and runs in CI; no local Chromium here. Demo
numbers remain a small seeded sample, not production traffic.

## 2. Implementation notes

- `ToolRecommendationsReport.filters` now carries `{ name, group, kind, dataOnly, severity, expand }`;
  `summary` adds `neverUsed: { count, groups, tools? }` and `groups[]`;
  `summary.byKind` keeps folded `never_used` counts for compatibility while
  `paging.total`, `high/medium/low` and `byEffect` describe the visible list.
- Recommendation export CSV columns: `rank,id,kind,severity,impact,subject_type,subject,group,calls,effect_status,reason,action`.
- `sla-metrics-audit-chain.json` keeps `version: 1`; entries now include
  `signature` alongside `index,id,createdAt,format,contentSha256,prevHash,entryHash,file,keyId,publicKeyFingerprint,signedAt`.
- `GET /api/observability/sla/queue/metrics/exports` returns `chainFile`,
  `totalEntries`, `chain` (`ok`, `checked`, `brokenAt`, `reason`, `trimmedStart`,
  `firstIndex`, `lastEntryHash`) and `exports[]` with `downloadUrl` and
  `verification` (`ok`, `contentValid`, `signatureValid`, `chainEntryValid`,
  `reason`).
- `call-health-browser.mjs` seeds one signed export before the six-language loop
  and checks `[data-sla-chain-status="ok"]`, export row/verification/download,
  `[data-rec-groups]`, `[data-rec-never-used-count]`, toggle and export links.

## 3. Verification

- `trace-anomaly.test.ts`, `console-views.test.ts`,
  `route-authz-audit.test.ts`, `mcp-surface-docs.test.ts`,
  `tool-descriptions-scan.test.ts` PASS.
- Console `tsc --noEmit`, root `tsc --noEmit`, console build and
  `chunk-report.mjs --check-budget` (53/53 budgets, call-health 138,072 B ≤
  139,799 B) PASS.
- `i18n:gate`, `i18n-build.mts --check` (8,312 keys, 0 gaps), `security:scan`,
  `check:facts`, `verify:docs`, root build, `build-id --write/--check` PASS.
- `check-screenshots` and `ci.yml` are verified after the hero refresh and
  helper workflow push (see final report).
