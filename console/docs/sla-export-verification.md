# Offline SLA export verification and retention

R534 adds an offline verifier for signed SLA metrics exports and an operator
endpoint that returns the complete audit chain. It also documents the state
retention limits applied to long-running console files.

## Verify a downloaded export

1. Download a signed export from
   `GET /api/observability/sla/queue/metrics/exports/:id/download` (or keep the
   file from `sla-metrics-exports/<id>.json`).
2. Download the complete chain from
   `GET /api/observability/sla/queue/metrics/exports/chain?format=json` (or
   `format=ndjson`, or copy `sla-metrics-audit-chain.json`).
3. Run the verifier from `console/`:

```sh
npm run verify:sla-export -- /path/to/slaexp_<id>.json --chain /path/to/chain.json
npm run verify:sla-export -- /path/to/slaexp_<id>.json --chain /path/to/chain.ndjson --json
```

The command exits `0` when verification passes, `1` on a verification failure
and `2` on usage or file read errors. The text output reports the export id,
index and format, the Ed25519/content/chain-entry checks of the file, the chain
walk (`checked`, `firstIndex`, `trimmedStart`, `reason`, `brokenAt`) and whether
the chain entry for the file matches its index, `prevHash`, `entryHash`,
`contentSha256`, format, timestamps, key id and signature.

The implementation lives in `console/scripts/verify-sla-export.mts` and
`console/agent-env-mcp-server/src/lib/sla-export-verifier.ts`. The verifier
reuses `verifySlaMetricsExport` and `verifySlaMetricsChain` and accepts a JSON
chain object (`{ version, entries, trimmedStart, firstIndex, trimmedAt }`), a
plain JSON array of entries, or the NDJSON chain export (first line is
`{ kind: "meta", ... }`, later lines are chain entries).

## Operator chain export

`GET /api/observability/sla/queue/metrics/exports/chain?format=json|ndjson`
requires `traces:read` and the operator role. JSON returns:

- `chainFile`, `generatedAt`, `totalEntries`, `format: "json"`;
- `chain`: `ok`, `checked`, `brokenAt`, `reason`, `trimmedStart`, `firstIndex`,
  `lastEntryHash`;
- `chainState`: persisted `trimmedStart`, `firstIndex`, `trimmedAt`;
- `entries`: the full retained chain (each entry keeps its `signature`).

NDJSON streams a `meta` line first and then one entry per line. Both formats
set `X-Total-Count` and `X-Chain-Trimmed`. Invalid formats answer 400
`INVALID_SLA_CHAIN_FORMAT`; a tampered or oversized chain reports `ok: false`
with a reason instead of silently looking empty.

## Retention limits

All state files keep mode 0600 and schema `version: 1`. Trimming records
`trimmedStart: true` and `trimmedAt` without bumping the schema version.

| State | Limits | Trimming and verifiability |
| --- | --- | --- |
| `sla-metrics-audit-chain.json` and `sla-metrics-exports/` | 200 chain entries, 90 days, 200 export files, 20 MiB directory, 24 h orphan files | Oldest entries and their files are removed together; `trimmedStart`, `firstIndex` and `trimmedAt` are persisted. `verifySlaMetricsChain` accepts a retained first index > 1 and reports `trimmedStart: true`. A chain file larger than 1,000,000 B or unreadable is reported as an error, not reset. |
| `osiris-stall-alerts.json` | 100 alerts, 30 days alert age, 500 keys (daily keys 2 days, level-2 keys kept for active tasks), 200 tasks | Active stalled task state is preserved; old alerts, inactive task state and old daily keys are pruned and `trimmedStart`/`trimmedAt` are persisted; `GET /api/observability/osiris` and `/api/observability/export` expose `stallHistoryTrimmed`/`stallHistoryTrimmedAt`. |
| `sla-deliveries.json` | 200 delivery records and 100 history entries, 365 days, 200 queued jobs, 50 dead letters (7 days), dedupe 24 h | Age and count limits run in the queue/delivery prune and persist changed state. |
| `skill-sync-state.json` | 20 runs, 30-day run age, 200 backoffs, 7-day expired backoff age, 2 MiB state cap | Runs and backoffs are pruned on load and before save; oversized payloads drop oldest runs/backoffs until under the cap. |
| Stall watcher | 100 stalled tasks per watch pass (raised from 20) | `osirisStalled` returns `watched`, `watchLimit` and `truncated`; the batch is still emitted through the bounded SLA queue. |
