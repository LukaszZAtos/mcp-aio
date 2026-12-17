# Out-of-band approvals view: axe, widths and states (R123)

Checked on the production build (`npm run build`, local console server on
2026-12-17) with a fresh seeded `AGENT_ENV_HOME` holding five approvals: 2
`pending` (one with an expiry later in the run), 1 `approved`, 1 `expired` and
1 `consumed`; `rejected` stayed at 0 so the status filter could show the
filtered-empty state. The second server started with
`AGENT_ENV_APPROVALS_OUT_OF_BAND_ENABLED=0` for the disabled state.

- **axe-core 4.14.1**: 0 violations and 0 failing nodes on `?view=consents` in
  all 8 themes (`phosphor`, `paper`, `graphite`, `sand`, `nord`, `contrast`,
  `solarized`, `pastel`) × 6 languages (`en`, `pl`, `de`, `es`, `fr`, `uk`) ×
  5 states = 240 scans. The states were: the pending-only list with counts and
  approve/reject actions; the `all=1` list with every status and the expired
  notice; the filtered-empty state after selecting `rejected` (all scope plus
  status filter, counts kept visible, “Clear filters”); the approve
  confirmation dialog opened from the first pending row (`role="dialog"`,
  `aria-modal="true"`, focus on the confirm button); and the disabled state
  from the server with `AGENT_ENV_APPROVALS_OUT_OF_BAND_ENABLED=0` (message
  naming `AGENT_ENV_APPROVALS_OUT_OF_BAND_ENABLED=1`, no filters, no list and
  no empty-list title).
- **Widths**: 0 px document overflow at 375, 768, 1024 and 1440 px in all six
  languages × the same 5 states = 120 measurements (`maxOverflow = 0`).
- **Console errors**: 0 console errors and 0 page errors during the 240 axe
  scans and 120 width checks.
- **Read fields**: the console uses `GET /api/consents/oob` with the existing
  `status` and `all=1` query parameters and reads the new safe `enabled` and
  `statusCounts` fields (documented in `console/docs/consents.md`). The view
  keeps one `role="status" aria-live="polite"` region; action buttons use
  visible text plus the approval id in their accessible name.
- **States and actions in jsdom** (`console/tests/feedback-view.test.ts`):
  parser keeps only `id`/`tool`/`action`/`profileId`/`status`/times and drops
  digest, tokenId, sessionId, agent, requestedBy/decidedBy, decisionNote, raw
  arguments and `_meta`; default pending-only request, filter switch to all +
  selected status, counts, all/pending toggle, filtered-empty with clear
  filters, approve and reject dialogs (Escape, focus on confirm, focus return,
  cancel/confirm), POST body, list refresh, notice focus and `aria-live`,
  decision errors 403/404/409/400/405/network/500 readable in the open dialog,
  list errors 403/404/400/500/network with retry, disabled state, empty states,
  six-language catalog and route registration. No secrets reach the DOM.
- **API tests** (`console/tests/execution-security.test.ts`): `enabled: true`
  and full `statusCounts` on GET, pending-only default unchanged, status
  filter unchanged, and `enabled: false` with empty approvals/counts when the
  feature is off.
- **Screenshots** (phosphor, fresh seed, all scope, 1440×900 / 375×812):
  - [`consents-en-1440.png`](consents-en-1440.png)
  - [`consents-pl-1440.png`](consents-pl-1440.png)
  - [`consents-pl-375.png`](consents-pl-375.png)
