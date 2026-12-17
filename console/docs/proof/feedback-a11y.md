# Feedback view: axe, widths and states

Checked on the production build (`npm run build`, local console server with a
fresh seeded `AGENT_ENV_HOME`) on 2026-12-17.

- **axe-core 4.14.1**: 0 violations and 0 failing nodes on `?view=feedback` in
  all 8 themes (`phosphor`, `paper`, `graphite`, `sand`, `nord`, `contrast`,
  `solarized`, `pastel`) × 6 languages (`en`, `pl`, `de`, `es`, `fr`, `uk`) =
  48 scans. The full list state with 55 seeded reports, all seven type counters,
  tool counters and the **Show more** button was scanned.
- **Widths**: 0 px document overflow at 375, 768, 1024 and 1440 px in all six
  languages = 24 measurements. The `Console widths` CI job repeats the same
  check over all routes.
- **Console errors**: 0 console errors, 0 page errors and 0 failed requests
  during the scans, width checks and paging check.
- **Cursor paging**: the **Show more** button sent `cursor` and appended the
  second page (50 -> 55 list rows) in the English view.
- **States**: the jsdom suite `console/tests/feedback-view.test.ts` covers the
  full list, empty list, disabled/403, missing endpoint (404), invalid data and
  retry; malformed rows and raw `feedback.jsonl` extra fields are not rendered.
- **Screenshots**:
  - [`feedback-en-1440.png`](feedback-en-1440.png)
  - [`feedback-pl-1440.png`](feedback-pl-1440.png)
  - [`feedback-pl-375.png`](feedback-pl-375.png)
