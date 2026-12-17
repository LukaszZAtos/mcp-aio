# Feedback view: axe, widths and states

Checked on the production build (`npm run build`, local console server with a
fresh seeded `AGENT_ENV_HOME` with 55 reports) on 2026-12-17.

- **axe-core 4.14.1**: 0 violations and 0 failing nodes on `?view=feedback` in
  all 8 themes (`phosphor`, `paper`, `graphite`, `sand`, `nord`, `contrast`,
  `solarized`, `pastel`) × 6 languages (`en`, `pl`, `de`, `es`, `fr`, `uk`) ×
  2 states = 96 scans (R95). The states were the active filter
  (`?view=feedback&type=bug&tool=tool_search&range=month`, 2 rows, live count
  "Showing 2 of 2 feedback reports.") and the same filtered view after
  `history.back()`/`history.forward()` (`popstate`) from a `range=week` entry.
- **Widths**: 0 px document overflow at 375, 768, 1024 and 1440 px in all six
  languages × 3 states (active filter, post-popstate, filtered empty) = 72
  measurements. The `Console widths` CI job repeats the same check over all
  routes.
- **Console errors**: 0 console errors, 0 page errors and 0 failed API requests
  during the scans, width checks and paging check. The live `/api/events` SSE
  streams close with `net::ERR_ABORTED` when the proof navigates to the next URL
  (expected browser EventSource abort on navigation).
- **Filtered counters**: the active-filter response returned
  `counts: { byType: { bug: 2 }, byTool: { tool_search: 2 } }`; the counts
  section showed `Bug 2` and `tool_search 2` (all other types 0), summary total
  2 and exactly one `role="status" aria-live="polite"` region.
- **Cursor paging**: the **Show more** button sent
  `GET /api/feedback?limit=50&cursor=eyJ0cyI6...` and appended the second page
  (50 -> 55 list rows) in the English view.
- **Filter query**: the active-filter URL sent
  `GET /api/feedback?limit=50&type=bug&tool=tool_search&range=month` and showed
  2 filtered rows; the filtered-empty URL rendered the separate empty state
  with the clear action.
- **popstate**: starting from `range=week`, `history.back()`/`forward()` fired
  `popstate`, read `type=bug&tool=tool_search&range=month` from the URL and sent
  `GET /api/feedback?limit=50&type=bug&tool=tool_search&range=month` without a
  `replaceState` loop; the view showed the 2 filtered rows and live count.
- **States**: the jsdom suite `console/tests/feedback-view.test.ts` covers the
  full list, filter change query/cursor reset/URL/`aria-live`, show more with
  filters, URL-initialized filters including custom range, filtered empty state
  with clear filters, empty list, disabled/403, missing endpoint (404), invalid
  data and retry; malformed rows and raw `feedback.jsonl` extra fields are not
  rendered.
- **Screenshots**:
  - [`feedback-en-1440.png`](feedback-en-1440.png)
  - [`feedback-pl-1440.png`](feedback-pl-1440.png)
  - [`feedback-pl-375.png`](feedback-pl-375.png)
  - [`feedback-filtered-en-1440.png`](feedback-filtered-en-1440.png)
  - [`feedback-filtered-empty-pl-375.png`](feedback-filtered-empty-pl-375.png)
  - [`feedback-popstate-pl-1440.png`](feedback-popstate-pl-1440.png)
