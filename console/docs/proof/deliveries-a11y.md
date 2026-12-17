# Event deliveries view: axe, widths and replay proof

Checked on the production build (`npm run build`, local console server on
2026-12-17) with a fresh `AGENT_ENV_HOME` seeded through the real
`/api/auth/login` + `/api/tokens` flow so the seeded subscriptions belonged to
an active token. The server ran with
`AGENT_ENV_EVENTS_WEBHOOK_ENABLED=1`, `AGENT_ENV_EVENTS_WEBHOOK_ALLOW_HTTP=1`
and `AGENT_ENV_EVENTS_WEBHOOK_ALLOW_PRIVATE=1`; the delivery log had four
attempts (two delivered, one `http_error`, one `timeout`) across two
subscriptions, and the retained event buffer held the event for the oldest
delivery.

- **axe-core 4.14.1**: **0 violations and 0 failing nodes** on
  `?view=deliveries` in all 8 themes (`phosphor`, `paper`, `graphite`, `sand`,
  `nord`, `contrast`, `solarized`, `pastel`) × 6 languages (`en`, `pl`, `de`,
  `es`, `fr`, `uk`) = **48 scans**.
- **Widths**: **0 px document overflow** at 375, 768, 1024 and 1440 px in all
  six languages = **24 measurements** on the seeded, full delivery view
  (summary, filters, 4-row table, pagination). The `Console widths` CI job
  repeats the route walk with `deliveries` in `scripts/i18n-widths.mts`.
- **Console errors**: 0 console errors, 0 page errors and 0 failed API
  responses (`/api/*` status ≥ 400) during the axe scans, width checks,
  screenshots and replay flow.
- **States seen in the browser**: English default view shows attempts 4,
  delivered 2, failed 2, `byResult` `delivered 2`, `http_error 1`, `timeout 1`,
  “Loaded 4 of 4 attempts; subscriptions: 2.”, the six-column table (time,
  outcome, attempt, subscription, event type, ID), four replay buttons and the
  single `aria-live` count “Showing 4 of 4 attempts.”; the Polish 1440 and 375
  screenshots show the same data with localized headings, filters, summary,
  table headers and **Odtwórz ponownie** buttons. No secret/URL/header/content
  marker (`SECRET_URL`, `WEBHOOK_SECRET`, `HEADER_SECRET`,
  `EVENT_BODY_SECRET`, `owner-…`, `hook.example`) appeared in the table text.
- **Replay proof (real loopback receiver)**:
  - Clicking **Replay** on the first row opened the modal dialog; no browser
    `window.confirm` dialog was triggered (`confirmCalled: false`), and the
    initial focus was on the confirm button (`aria-busy="false"` before the
    request). Dialog text: `Confirm manual replay` / `Replay event tool.called
    for subscription tool.called? A new webhook-id is created and the attempt
    is logged with replay: true.` / `Webhook ID msg_wsub_second_1`.
  - Confirming `POST /api/events/replay` resulted in one delivery to the local
    HTTP receiver: `webhook-id` `msg_replay_wsub_second_1_15348529`,
    `webhook-timestamp` `1797498340`, `webhook-signature` prefix `v1,`
    (HMAC-SHA256), POST, 175-byte light body; the receiver returned 200.
  - The dialog closed, the list reloaded from 4 to 5 rows, summary refreshed to
    attempts 5 / delivered 3 / failed 2, focus moved to the success notice
    heading (`deliveries-replay-notice-heading`), and the notice read:
    `Replay complete: 1 events, delivered 1, failed 0. New webhook-id:
    msg_replay_wsub_second_1_15348529 (replay: true).` The live region read
    `Replay complete: new webhook-id
    msg_replay_wsub_second_1_15348529.` The refreshed table contained the new
    `msg_replay_…` webhook-id and no secret/URL markers.
- **Automated tests**:
  - `console/tests/deliveries.test.ts` covers the parser/whitelist/filters and
    a real console app route test (401/403 scopes, disabled GET 200
    `enabled:false`, replay 503 `webhooks_disabled`, invalid body 400, seeded
    list + summary + `byResult`, outcome/subscription/limit filters, event-name
    join, subscriptions without URL/secret, invalid cursor 400, unknown
    subscription 404, replay unknown subscription/webhook 404, and no
    URL/secret/header/content/error/owner text in responses).
  - `console/tests/deliveries-view.test.ts` covers sidebar/palette/width/axe
    registration, all six catalogs (87 new keys, catalog 7356), summary,
    six-column table semantics, privacy, filter query/URL/summary changes,
    exact outcome, subscription and limit selects, cursor pagination keeping
    the filtered summary, loading, empty, filtered-empty, disabled + retry,
    403/404/500/invalid errors + retry, replay dialog focus/Escape/Cancel/no
    `window.confirm`, replay success with refresh + `msg_replay_…` + `replay:
    true` + live region, readable rate-limit and disabled replay errors.
- **Screenshots**:
  - [`deliveries-en-1440.png`](deliveries-en-1440.png) — 1440×1152 full page, English, phosphor
  - [`deliveries-pl-1440.png`](deliveries-pl-1440.png) — 1440×1152 full page, Polish, phosphor
  - [`deliveries-pl-375.png`](deliveries-pl-375.png) — 375×2107 full page, Polish, phosphor
