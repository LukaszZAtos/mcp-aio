# R474 — Events survive restart with an append-only log

Date: 2026-12-23. Repository: `mcp-aio`, branch `main`, console version
`0.1.75`.

Events stay off by default behind `AGENT_ENV_EVENTS_ENABLED=1`. This change
adds no tool, group, profile, version bump, publish or tag; the surface stays
397 tools in 53 groups and 88 suites. The JSON-RPC surface, `GET /mcp = 405`
and the existing transport behaviour are unchanged.

## 1. What changed

- `console/agent-env-mcp-server/src/store/events.ts`: the event log is an
  append-only JSON Lines file under the server data directory
  (`$AGENT_ENV_HOME/events/events.jsonl`, one `EventRecord` per line), with a
  small `events.meta.json` sidecar for the monotonic next sequence and
  retention drop totals. Normal records use `appendFile`, so earlier lines stay
  byte-identical; the log is atomically compacted only when TTL/count/byte
  retention drops old events. Existing `events.json` snapshots are read once
  as a legacy source when the append-only file does not exist.
- **Flag gating**: `AGENT_ENV_EVENTS_ENABLED=1` gates storage. With the flag
  off `init`, `record`, `list`, `getWatch` and `setWatch` write no files and
  create no events directory; an in-memory fallback keeps internal callers
  working. No new env switch was added.
- **Restart and cursors**: event sequence numbers are persisted and remain
  monotonic across restart. `events/poll` with `since` or a saved `cursor`
  returns events written before the restart. The poll result keeps its old
  fields and adds:
  - `droppedEvents`, `droppedBytes`, `dropped` — retention drops;
  - `truncated` and `gap` — true / non-null when a cursor or `since` is older
    than retained data, or storage degraded; `gap` states `reason`, `count`,
    `bytes` and sequence bounds when known;
  - `warning`, `warnings` — clear storage warnings;
  - `retention` — `maxEntries`, `maxBytes`, `ttlMs`, retained counts/bytes.
  `events/list` also reports `maxBytes`.
- **Retention set**: same limits as today, capped by both count and bytes and
  dropping the oldest first: TTL **24 h** default
  (`AGENT_ENV_EVENTS_TTL_MS`), **500 entries** maximum
  (`AGENT_ENV_EVENTS_MAX_ENTRIES`), **512 KiB** maximum
  (`AGENT_ENV_EVENTS_MAX_BYTES`). The byte cap is measured on JSONL line bytes.
- **Payload shape**: unchanged. `memory.changed` carries `profile`, `key` and
  `action` only; no note value is logged. `sanitizeEventData` also strips
  `note` and `value` keys in addition to the existing forbidden keys. Warning
  text contains counts/reasons only, never record content.
- **Ugly cases**: a half-written trailing line is skipped while valid earlier
  lines stay readable and new events append after a newline separator; a
  corrupt log produces a warning and gap and keeps working; a read-only data
  directory (detected by mode bits and write access) keeps retained events
  readable, refuses new writes with a warning and gap, and leaves every other
  tool working; two server processes share the events lock, so sequence
  numbers stay unique and no event is lost. All storage failures are caught:
  no `EventStore` operation or Events method takes down the server.
- `console/agent-env-mcp-server/src/lib/events-extension.ts`: poll (and stream
  `active` notifications, plus the initial `file.changed` baseline reply)
  propagate the new dropped/gap/warning fields.
- `console/tests/events-extension.test.ts`: new R474 tests cover flag-off no
  files, append-only restart with `since` and cursor, count and byte retention
  with dropped/gap reporting after reopen, truncated last line, corrupt file,
  read-only directory, two real child processes on one store, payload shape,
  and a scan of all store files for secrets and note text. Existing tests and
  thresholds are unchanged.

## 2. Real run: normal restart

A real console process was started from `console/server.ts` with a fresh
`AGENT_ENV_HOME` and `AGENT_ENV_EVENTS_ENABLED=1` (also webhook enabled for a
real `events/subscribe` call). The fixture used only synthetic values; the
memory note value was `R474-PROOF-PRIVATE-NOTE-DO-NOT-STORE-A`.

1. Started server on port `41761`.
2. `events/subscribe` for `memory.changed` succeeded: subscription
   `wsub_f92b283846a57983`, name `memory.changed`, one-time `whsec_...` secret
   returned (not printed here).
3. Baseline `events/poll` with `cursor: null` returned cursor
   `eyJ2IjoxLCJzZXEiOjB9`.
4. Wrote two notes with real `memory_set` calls:
   `profiles/r474-proof/note-a` and `profiles/r474-proof/note-b`.
5. Live poll with `since = 2026-12-23T05:28:09.533Z` returned both events; the
   two webhook deliveries reached the local receiver (`receiverHits: 2`).
6. **SIGKILL** stopped the server process. Store before kill: 2 JSONL lines,
   no note secret.
7. Started a new server process on port `43341` against the same home.
8. `events/poll` with the same `since` returned the pre-restart events:

```json
{
  "resultType": "complete",
  "events": [
    {
      "name": "memory.changed",
      "key": "profiles/r474-proof/note-a",
      "action": "created",
      "cursor": "eyJ2IjoxLCJzZXEiOjF9"
    },
    {
      "name": "memory.changed",
      "key": "profiles/r474-proof/note-b",
      "action": "created",
      "cursor": "eyJ2IjoxLCJzZXEiOjJ9"
    }
  ],
  "cursor": "eyJ2IjoxLCJzZXEiOjJ9",
  "truncated": false,
  "droppedEvents": 0,
  "droppedBytes": 0,
  "gap": null,
  "warnings": []
}
```

`storeUnchanged: true`, `storeHasNoteSecret: false`, `hasNoteSecret: false`,
and `/api/health` returned `200` after restart.

Raw write input (synthetic note value) versus the persisted append-only line:

```text
RAW BEFORE (memory_set):
key = profiles/r474-proof/note-a
value = R474-PROOF-PRIVATE-NOTE-DO-NOT-STORE-A
```

```json
{"name":"memory.changed","ts":"2026-12-23T05:28:10.555Z","ownerId":null,"data":{"profile":"profiles/r474-proof","key":"profiles/r474-proof/note-a","action":"created"},"description":"Memory note profiles/r474-proof/note-a in profile profiles/r474-proof was created.","seq":1,"id":"evt_1_9612630d"}
{"name":"memory.changed","ts":"2026-12-23T05:28:10.637Z","ownerId":null,"data":{"profile":"profiles/r474-proof","key":"profiles/r474-proof/note-b","action":"created"},"description":"Memory note profiles/r474-proof/note-b in profile profiles/r474-proof was created.","seq":2,"id":"evt_2_2fcbeb0d"}
```

The store contains `profile`, `key` and `action` only; the note value is
absent. `events.meta.json` after the run was:

```json
{"version":1,"nextSeq":3,"droppedEvents":0,"droppedBytes":0}
```

## 3. Real run: truncated last line

Same real server flow on a fresh home: started server, `events/subscribe`
succeeded (`wsub_c5f235c1b5815dad`), wrote two `memory_set` events, killed the
process, then appended a **92-byte** half-written JSON line to the end of the
append-only log:

```json
{"id":"evt_partial","seq":99,"name":"memory.changed","data":{"profile":"profiles/r474-proof"
```

Started a new server process against the same home and polled with `since`:

```json
{
  "events": [
    { "name": "memory.changed", "key": "profiles/r474-proof/trunc-a", "action": "created" },
    { "name": "memory.changed", "key": "profiles/r474-proof/trunc-b", "action": "created" }
  ],
  "truncated": true,
  "gap": {
    "detected": true,
    "reason": "events_log_incomplete_tail",
    "count": 1,
    "bytes": 92
  },
  "warning": "events log has an incomplete/truncated trailing record (92 bytes); it was skipped and a gap may exist."
}
```

Server stderr (actual line):

```text
[agent-env-mcp] events store warning: events log has an incomplete/truncated trailing record (92 bytes); it was skipped and a gap may exist.
```

A new real `memory_set` (`profiles/r474-proof/trunc-c`) succeeded
(`toolIsError: false`) and the next poll returned all three events
(`trunc-a`, `trunc-b`, `trunc-c`) while still reporting the warning/gap.
`/api/health` returned `200`.

## 4. Real run: read-only data directory

On a fresh home the server started, subscribed (`wsub_48a957c5fdb28c1c`),
wrote two events, and was stopped. The events data directory was changed to
mode `0555`, then a new server process started against the same home.

- A real `memory_set` for `profiles/r474-proof/ro-c` returned **not an error**
  (`writeTool.isError: false`), so the tool stayed available.
- `events/poll` with `since` returned the two retained pre-restart events and
  reported the degradation:

```json
{
  "events": [
    { "name": "memory.changed", "key": "profiles/r474-proof/ro-a", "action": "created" },
    { "name": "memory.changed", "key": "profiles/r474-proof/ro-b", "action": "created" }
  ],
  "truncated": true,
  "gap": {
    "detected": true,
    "reason": "write_failed",
    "count": 1,
    "bytes": 0
  },
  "warning": "events data directory \"events\" is read-only; Events can read retained events but cannot persist new ones.",
  "warnings": [
    "events data directory \"events\" is read-only; Events can read retained events but cannot persist new ones.",
    "events store cannot write to \"events\" (the events data directory is read-only); Events is degraded and a gap is possible.",
    "events store could not persist 1 event(s) (the events data directory is read-only); Events is degraded and those events are missing from the log."
  ]
}
```

- `storeUnchanged: true` (the existing append-only file was not modified),
  `otherToolWorks: true` (`memory_get` succeeded after the failed event write),
  and `/api/health` returned `200`.
- Actual server stderr:

```text
[agent-env-mcp] events store warning: events data directory "events" is read-only; Events can read retained events but cannot persist new ones.
[agent-env-mcp] events store warning: events store cannot write to "events" (the events data directory is read-only); Events is degraded and a gap is possible.
```

The directory mode was restored to `0755` after the run.

## 5. Retention, failure and security checks

- Flag off: R474 test with `AGENT_ENV_EVENTS_ENABLED=''` calls `init`,
  `record`, `list` and `setWatch`; the events directory does not exist
  (`readdir` returns `ENOENT`) and no file is written.
- Count cap: `maxEntries: 2`, three events, old cursor → retained
  `count-2`, `count-3`; `droppedEvents: 1`, `droppedBytes > 0`,
  `gap.detected: true`, `truncated: true`; same values after reopening the
  store.
- Byte cap: `maxBytes: 1024`, eight events → retained bytes ≤ 1024 and the
  append-only file is ≤ 1024 bytes; newest event kept, oldest dropped, with
  dropped events/bytes and gap reported after reopen.
- Corrupt file: garbage JSONL → poll returns no events, a `corrupt` warning,
  `gap.detected: true`, `truncated: true`; a new `record` succeeds and the next
  poll returns the new event while keeping the warning.
- Two server processes: two real `tsx` child processes each record 15 events
  into the same directory; the reopened store has 30 events with sequence
  numbers `1..30` (all unique, both worker key prefixes present), 30 complete
  JSON lines, no warnings, no lost events.
- No secret or note content: every file under the proof home's events store
  and the R474 fixture directories was scanned for the test token, feedback
  body and private memory note text. Result:
  `noneHaveNoteOrSecret: true` (checked `events.jsonl`, `events.meta.json`,
  webhook files and fixture stores). The test suite also scans the live
  `$AGENT_ENV_HOME/events` directory after the full Events flow for the same
  values.
- Proof run scan output:

```json
{
  "files": [
    { "file": "normal/events/events.jsonl", "hasNoteSecret": false, "hasToken": false },
    { "file": "normal/events/events.meta.json", "hasNoteSecret": false, "hasToken": false },
    { "file": "normal/events/webhook-deliveries.json", "hasNoteSecret": false, "hasToken": false },
    { "file": "normal/events/webhooks.json", "hasNoteSecret": false, "hasToken": false }
  ],
  "noneHaveNoteOrSecret": true
}
```

- Transport unchanged: no route or transport code changed. The full
  `npm test` includes `console/tests/transport-conformance.test.ts`, which
  asserts `GET /mcp` answers 405 for a stateless/modern caller (including with
  `Last-Event-ID`). An unauthenticated `GET /mcp` still hits the unchanged
  auth gate first; Events adds no route.

## 6. Checks

- New tests in `console/tests/events-extension.test.ts` pass
  (`events-extension.test.ts: ok`).
- Full gates on the final tree:
  - `cd console && npm test` → PASS, exit 0.
  - `cd console && npm run lint` (`tsc --noEmit`) → PASS.
  - `cd agent-env-mcp-server && npm run verify:docs` → PASS.
  - `MCP_AIO_DIR=. node scripts/check-facts.mjs` from the repository root →
    `facts match: 0.1.75 with 397 tools in 53 groups, 20 hosts, 88 test suites,
    7 client profiles (local checkout)`.
  - `cd console && npm run verify:generated` → PASS, 19/19 artifacts fresh
    after refreshing `security:scan` and `src/build-id.ts`.
  - `cd console && npm run security:scan` → `high=0`, poisoning blocking 0,
    surface pin/match.
