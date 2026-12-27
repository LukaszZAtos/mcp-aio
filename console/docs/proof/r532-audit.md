# R532 osiris stall escalation, signed SLA metrics export and dynamic flagged-route authz — proof

Round R532 on top of R531 (`d0a0b010`). No npm publish, tag, force push,
version bump or threshold/budget change.

## 1. Findings, fixes and regression tests

| # | Finding | Fix | Regression test |
| --- | --- | --- | --- |
| 1 | Stalled `osiris_*` tasks emitted an event but did not use SLA route channels, had no daily reminder, no second-level escalation and Call health showed only the current stalled count. | `sla-delivery.ts` adds events `osiris_stalled`, `osiris_stalled_reminder` and `osiris_stalled_level2` with templates, dedupe keys (reminders keyed by UTC date) and existing webhook quiet hours while paging bypasses them. `server.ts` `maybeEmitOsirisStalled` resolves the task route (`team`/`onCall`/`assignee`/`default`), enqueues each alert through the guarded SLA queue, sends one reminder per new UTC day, fires one level-2 escalation after `AGENT_ENV_OSIRIS_STALL_LEVEL2_MS` (default 60 min, clamp 1 s–30 d), stores bounded history (`version: 1` with optional `tasks` and `alerts`) and exposes `osirisStalled` (`reminders`, `escalated`, `queued`, `level2Minutes`). `GET /api/observability/osiris` returns `stallHistory`; Call health shows `[data-osiris-stall-history]` rows. `buildOsirisTaskLoop` exposes `stallThresholdMinutes` (R531 gap closure). | `trace-anomaly.test.ts` R532: quiet-hour webhook suppressed while paging queues, daily reminder deduped per date and allowed on the next UTC day, level-2 template/title, all 7 queued jobs delivered by mocked transport. `console-views.test.ts` R532: initial stall routed through SLA channels, simulated next UTC day plus elapsed level-2 delay yields reminder + escalation once, history returned by `/api/observability/osiris` and routed delivery outcomes recorded. Browser E2E checks stall history rows in six languages. |
| 2 | SLA queue metrics could be seen only as an operator JSON preview; there was no Prometheus format and no signed export file in an audit chain. | New `agent-env-mcp-server/src/lib/sla-metrics-export.ts` renders Prometheus 0.0.4 text and JSON, signs a canonical export payload with the snapshot Ed25519 signer, computes `contentSha256`, `entryHash` and `prevHash`, and verifies file content, signature and chain entry (`verifySlaMetricsExport`). New operator endpoints `GET /api/observability/sla/queue/metrics?format=prometheus\\|json` and `POST /api/observability/sla/queue/metrics/export` (201) write `sla-metrics-exports/<id>.json` (mode 0600) and append one entry to `sla-metrics-audit-chain.json`. | `trace-anomaly.test.ts` R532: Prometheus text, JSON export, signed file verifies, tampered content fails (`content_changed`), second entry links to first `entryHash`. `console-views.test.ts` R532: Prometheus/JSON responses, 400 `INVALID_SLA_METRICS_FORMAT`, 403 for agent, signed export 201, disk file verifies, chain length 2 with matching `prevHash`, tamper check fails. |
| 3 | The dynamic authz test probed only routes registered by default; routes behind `AGENT_ENV_EXTENDED_*` flags could be missed dynamically even though the static scan sees them. | `console-views.test.ts` starts the test console with all four extended flags on, scans `src/server/consolidated-routes.ts` and probes every operator-gated mutating route with an agent token, requiring 403 for each. Static audit now covers 380 mutating routes (306 operator-gated, 74 exemptions). | Dynamic flagged-route loop in `console-views.test.ts`; `route-authz-audit.test.ts` static PASS. |
| 4 | R531 gap closure: the Call health stalled label hard-coded 1440 minutes instead of showing the configured threshold. | `buildOsirisTaskLoop` returns `stallThresholdMinutes`; Call health uses it with a 1440 fallback. | Covered by R531/R532 loop tests and browser render. |
| 5 | Next audit area chosen from console data: recommendation volume/noise. | Seeded demo console (`GET /api/observability/tools?windowMinutes=43200`, `GET /api/observability/recommendations?windowMinutes=43200`, `GET /api/costs`) showed 3 calls, 0 errors, worst p95 18 ms (`env_overview`; then `fs_list` 11 ms, `fs_read` 9 ms), 760 tokens and 0 cost hotspots, but 404 recommendations total; the first page of 25 held 15 `never_used` and 10 `large_schema_low_usage`. Chosen R533 area: rank/group recommendations, collapse low-value `never_used` noise and add actionable filtering/export in Call health, then re-check once production telemetry is available. | Recorded here; no feature built beyond the R532 scope. |

Conscious limits: local console data is the small seeded demo home, so p95 and
cost numbers are a sanity sample, not production statistics. No `MCP_AIO_TOKEN`
and no live external delivery; delivery tests use the mocked SSRF transport
while console-views proves routes enter the guarded queue and record blocked
outcomes for loopback URLs. No local Chromium; browser E2E runs in CI. Signed
export files use the local snapshot Ed25519 key; verification is offline with
the public key in the file. The audit chain is capped at 200 entries; older
files remain on disk. Level-2 timing is measured from the first alert recorded
inside `$AGENT_ENV_HOME`, so clearing that state resets the timer.

## 2. Implementation notes

- `AGENT_ENV_OSIRIS_STALL_LEVEL2_MS` defaults to 60 minutes and is clamped to
  1 second–30 days. `osirisStalled` keeps `detected`/`emitted`/`taskIds` and
  `thresholdMinutes` for R531 compatibility and adds `reminders`, `escalated`,
  `queued` and `level2Minutes`.
- `observability.osiris.task.stalled` data adds `alertKind`
  (`initial`/`reminder`/`level2`), `level` (1/2) and `level2Minutes`; existing
  filters (`taskId`, `status`, `date`) still apply.
- Export chain: `sla-metrics-audit-chain.json` keeps `{version: 1, entries}`;
  each entry stores `index`, `id`, `createdAt`, `format`, `contentSha256`,
  `prevHash`, `entryHash`, `file`, `keyId`, `publicKeyFingerprint`, `signedAt`.
  First entry `prevHash` is 64 zeros.
- Prometheus metrics: `mcp_aio_sla_queue_jobs{state="queued|due|dead_letter"}`,
  limit gauges (`max_jobs`, `max_dead_letters`, `max_attempts`,
  `batch_limit`, `dead_letter_oldest_age_seconds`,
  `dead_letter_max_age_seconds`) and counters (`enqueued`, `attempts`,
  `retries`, `delivered`, `dead_lettered`, `manual_retries`, `bulk_requeues`,
  `requeued_jobs`, `expired`, `queue_full` with `_total` suffix).

## 3. Verification

- `trace-anomaly.test.ts`, `console-views.test.ts`,
  `route-authz-audit.test.ts`, `events-extension.test.ts` PASS.
- `i18n-build --check`, `i18n:gate`, `security:scan`, console/root `tsc`,
  console build and per-route chunk budget, `check-facts`, `verify:docs`,
  `build-id --write/--check` and `check-screenshots` after the hero refresh.
