# R402 — round 36 research and first delivery (approval Events, T130)

**Task number:** **T130** (round 36 research row R402 / T130; shipped in the same turn).

- **Round 36 opened** with fresh research in `console/docs/research/round36-2026-12.md` (20 December 2026 sources). Ten tasks T130–T139 / R402–R411: seven in the build queue (T130–T136) and three owner decisions kept out of the build queue (T137 publish D4/D10/D29/D30/D33, T138 file uploads D6, T139 per-user OAuth/app connectors D36/D37). The next three items in order: T130 (approval Events, shipped), T131 (upstream Unicode-tag neutralization guard), T132 (MCP Apps app-only visibility contract).
- **Top item shipped:** T130 / R402 adds out-of-band approval lifecycle events to the existing Events extension. The highest-rated task without an owner decision is T130; no owner decision was needed.
  - `console/agent-env-mcp-server/src/store/events.ts`: `approval.requested` and `approval.decided` event names, tool/status argument filters, safe descriptions.
  - `console/agent-env-mcp-server/src/lib/events-extension.ts`: both types in `events/list` with `delivery`, `inputSchema` and `payloadSchema`, so poll, stream and opt-in webhook delivery use the same contract.
  - `console/agent-env-mcp-server/src/irreversible/oob-approvals.ts`: optional `onEvent` sink on `OobApprovalStore`; emits `approval.requested` only when a new request is written (not on duplicate pending) and `approval.decided` after a committed approve/reject. Event failures never change an approval result.
  - Event data is limited to `approvalId`, `tool`, `status`, `requestedBy`/`expiresAt` or `decidedAt`; arguments, parameter digest, decision note and secrets never enter an event. The requester token and operators see the event; another token does not.
  - Wired through the real runtime tool-call path, the console approval API, the HTTP bridge approval path, MCP Apps decisions and the CLI consent command.
  - `console/tests/execution-security.test.ts`: real `memory_delete` OOB request and console decide flow checks `approval.requested` and `approval.decided` (approved and rejected), owner isolation and absence of secret/args/digest/note. `console/tests/events-extension.test.ts` and `console/tests/host-smoke.test.ts` check the 12-type `events/list` contract. No new suite (88 stays 88).
  - `console/docs/events.md`: type table, filters, privacy note and test notes updated.
- No version bump, publish, tag, force push, threshold, frozen recall hash, prefix hash, release key, deploy workflow or site change. 390 tools in 52 groups and all existing tool schemas stay unchanged. Other chats' commits were not reverted.
- Gates PASS: `npm test` (88 suites, exit 0), targeted
  `events-extension.test.ts`, `execution-security.test.ts`, `host-smoke.test.ts`,
  lint, build, `i18n:gate` (115 UI files, 101 allowlisted texts, 4 allowlisted
  paths), `security:scan` (`high=0 medium=112
  files=377 packages=393`, surface pin and manifest match), `verify:docs` (29
  files, all links and numbers), `check:facts` (0.1.75, 390 tools in 52 groups,
  20 hosts, 88 test suites, 7 client profiles), `verify:generated` (10/10
  fresh after the rebase).
- Memory load: `rssAfter100Mb=133.08`, `growth=3.09%`, `gc=15.61%`.
- Startup gate: `coldStartMs=350.63`, `rssAfterStartMb=103.3`,
  `rssAfter100CallsMb=131.5`; thresholds unchanged.
- CI URL: https://github.com/LukaszZAtos/mcp-aio/actions/runs/50649964179 (manual
  `workflow_dispatch` on main at `3859621b`, 23/23 jobs success). The push CI
  run on the same commit (https://github.com/LukaszZAtos/mcp-aio/actions/runs/50649952913)
  is also 23/23 success. Check-runs on `3859621b`: 53 total, 51 success, 2 expected
  failures in the site workflow (run 50649952981): `Deploy production site` and
  `Page against the repository` need the deploy credential.
