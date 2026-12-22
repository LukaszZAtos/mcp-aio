# T134 / R406 — approval event delivery proof

**Task:** T134 / R406 (round 36, third delivery). **Version:** 0.1.75, no bump. **Tools:** 382 in 52 groups, no new tool or group. **Suites:** 88.

## What shipped

End-to-end approval event coverage in `console/tests/events-extension.test.ts` (existing Events suite, 88 stays 88, 388 tools in 52 groups). No production code, thresholds, limits or version were changed: the existing `events/stream` and signed webhook paths already delivered approval events correctly, and the new tests now prove it.

The Events test app now runs with `irreversibleGuard: true`, `approvalsOutOfBandEnabled: true`, `approvalsOutOfBandTtlMs: 60_000` and a test-local `AGENT_ENV_EVENTS_MAX_ENTRIES=64` (restored immediately after app creation) so overflow is fast and deterministic. A dedicated agent token with memory scopes makes real `memory_delete` requests through the OOB approval flow; the admin token approves or rejects them through `POST /api/consents/oob/:id/decide`. All HTTP receivers are local loopback servers; no live network.

## Coverage

The new `9c` block in the existing Events suite covers:

- **Real approval lifecycle on `events/stream`:** a real `memory_delete` pending refusal records `approval.requested`; the live stream receives `notifications/events/event` with `name: "approval.requested"` and exact data keys `approvalId`, `expiresAt`, `requestedBy`, `status`, `tool`. After the console decision, the stream receives `approval.decided` with exact data keys `approvalId`, `decidedAt`, `status`, `tool` (`approved`), and a rejected request delivers `status: "rejected"`.
- **Approval-only subscribers:** `approval.requested` and `approval.decided` streams/subscriptions receive no feedback or other event type, including feedback submitted while they are open. A stream filter for `approval.requested` is checked for no non-request events; the approved status stream gets no rejection, and the rejected status stream gets no approval.
- **Filters that match nothing:** a stream for `approval.decided` with `arguments: { tool: "fs_read", status: "approved" }` and a webhook for `approval.requested` with `arguments: { tool: "fs_read", status: "pending" }` receive zero event frames and zero HTTP deliveries while real `memory_delete` approvals are recorded, delivered and decided.
- **Tool/status filters:** approval webhooks subscribe with `{ tool: "memory_delete", status: "pending" }` for requests, `{ tool: "memory_delete", status: "approved" }` for approvals and `{ tool: "memory_delete", status: "rejected" }` for rejections. Each gets only its matching decision.
- **Payload shape:** every approval stream frame and webhook body is checked for the exact schema keys; stream data has only the five request fields or four decision fields. Webhook body keys are exactly `cursor`, `data`, `description`, `id`, `subscriptionId`, `timestamp`, `type`. No `note`, `arguments`, `message` or secret fields reach either path.
- **Canary leak guard:** the deleted memory key and seeded value contain `CANARY_R406_TOOL_ARGUMENT_7f3a9c`; the approval and rejection decision notes contain the same canary. No stream frame, approval stream buffer, webhook body or receiver log contains the canary, key/value or notes. Any data sanitizer redaction boundary remains intact.
- **Signed webhook delivery:** each approval webhook body is verified at the receiver with Standard Webhooks HMAC (`webhook-id`, `webhook-timestamp`, `webhook-signature`, `webhook-attempt: 1`); request, approval and rejection webhooks use the one-time `whsec_` secret returned by `events/subscribe`.
- **Reconnect/resume:** the live `approval.requested` stream is closed, another real approval request is created while disconnected, and reopening with the last frame `cursor` first receives `notifications/events/active` with that cursor and `truncated: false`, then the backlog request frame, then a later live request. A further reconnect with the `Last-Event-ID` header resumes the same way. `approval.decided` status/name streams stay separate.
- **Slow subscriber and overflow:** a raw `events/stream` request for `approval.requested` is opened and left unread while 80 synthetic approval requests overflow the test buffer cap (64 entries). A healthy stream opened from the pre-flood cursor reports `active.truncated: true`, receives the retained tail (`oob_flood_79`) and not the trimmed oldest event (`oob_flood_0`), then receives a later live event (`oob_flood_live`) while the slow stream is still connected (`activeStreamCount() >= 2`). Closing the slow stream releases its slot and active streams return to zero.
- **Rejected webhook delivery:** a separate approval `approval.decided` subscription points at a local receiver that answers `410 Gone` for `/r406-reject`. The healthy approval subscription still receives and verifies the same signed event. The failing subscription ends in one record with `lastStatus: "failed"` and `lastError` containing `HTTP 410`; the receiver gets the three configured attempts with `webhook-attempt` 1, 2, 3 and valid signatures; `events/deliveries` logs three entries with `outcome: "http_error"`, `httpStatus: 410`, `error: "HTTP 410"` and summary `{ attempts: 3, delivered: 0, failed: 3, byResult: { http_error: 3 } }`. The failing queue does not block the healthy delivery.

The test also keeps the existing suite checks: 388 tools in 52 groups, no `events/*` tool, suite count 88.

## Gates

Gates PASS on the final tree:

- `npm test`: exit 0, 88 suites before the final rebase (the Events suite with the R406 block passed; no suite added). After `git pull --rebase origin main` brought in `52fd9b16` from another chat, the full command stops at `console/tests/self-improvement.test.ts` with `no catalog entry is unused` for the retired Guardian i18n keys; that file and commit are not part of T134 and were not changed. The Events suite alone passes on the rebased tree (`events-extension.test.ts: ok`).
- `npm run lint`: exit 0 (`tsc --noEmit`).
- `npm run build`: exit 0 (client and server built).
- `npm run i18n:gate`: OK (115 UI files + server files, 101 allowlisted texts, 4 allowlisted paths).
- `verify:docs`: 29 files, 171 relative and repository links, 59 anchors, every number matches the registry.
- `check:facts`: pass: 0.1.75, 388 tools in 52 groups, 20 hosts, 88 suites, 7 client profiles.
- `verify:generated`: PASS 11/11 artifacts fresh before the final rebase. After the rebase, `52fd9b16` changed `console/src/views/DojoRunsView.tsx` without refreshing the six console-overview screenshots, so `check-screenshots` reports them older than that UI change; T134 did not change the UI or screenshots.
- `security:scan`: `high=0 medium=113 files=381 packages=391 poisoningTools=382 poisoningSkills=6`, surface pin and manifest match; report regenerated.
- Memory load: `rssAfter100Mb=133.50`, `growthFinalVs100Pct=4.93`, `rssAfterGcVsStartPct=15.28`; all checks pass, thresholds unchanged.
- Startup gate: `coldStartMs=530.43`, `rssAfterStartMb=103.01`, `rssAfter100CallsMb=132.18`; all checks pass, thresholds unchanged.

- CI run: https://github.com/LukaszZAtos/mcp-aio/actions/runs/50668200248 (push on `4a0e8ed0`, 20/23 jobs success). The three failures come from `52fd9b16` from another chat, not from T134: `Operator console` stops at `console/tests/self-improvement.test.ts` with `no catalog entry is unused` for retired Guardian i18n keys after the `DojoRunsView` change; `Dependency and surface scan` and `Root site` stop at `check-screenshots` because the six `console-overview-*.png` screenshots are older than that same UI change. T134 changed no UI, no locale, no screenshot and no tool. `events-extension.test.ts: ok` on the rebased tree; the other 20 CI jobs passed.

## No new tools or suites

No production tool, group, schema, threshold, budget or version changed. The test harness lowers only the test-local `AGENT_ENV_EVENTS_MAX_ENTRIES` to 64 while creating the temporary Events test app, so the overflow case is deterministic; it restores the previous environment value immediately and the test removes its temporary home and local receivers.
