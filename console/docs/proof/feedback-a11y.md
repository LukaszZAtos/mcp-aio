# Feedback view: axe, widths and states (R117)

Checked on the production build (`npm run build`, local console server with a
fresh seeded `AGENT_ENV_HOME` holding 4 reports: 2 `new` including a
`suspicious` one, 1 `reviewed`, 1 `quarantined`) on 2026-12-17.

- **axe-core 4.14.1**: 0 violations and 0 failing nodes on `?view=feedback` in
  all 8 themes (`phosphor`, `paper`, `graphite`, `sand`, `nord`, `contrast`,
  `solarized`, `pastel`) × 6 languages (`en`, `pl`, `de`, `es`, `fr`, `uk`) ×
  3 states = 144 scans (R117). The states were the full list with review status
  badges, the `suspicious` marker, status counts and review actions; the
  read-only status filter (`?view=feedback&status=quarantined`, quarantined
  scope note and one row); and the quarantine confirmation dialog opened from
  the first `new` entry (modal with Cancel/Confirm and visible focus).
- **Widths**: 0 px document overflow at 375, 768, 1024 and 1440 px in all six
  languages × 4 states (full list, `status=quarantined`, filtered-empty
  `status=quarantined&type=missing_capability`, quarantine dialog) = 96
  measurements. The `Console widths` CI job repeats the same check over all
  routes.
- **Console errors**: 0 console errors and 0 page errors during the 144 axe
  scans and 96 width checks.
- **Review UI**: every entry shows its localized `new`/`reviewed`/`quarantined`
  label; the suspicious entry shows a visible `suspicious` badge; the summary
  shows counts per review status (New 2, Reviewed 1, Quarantined 1 in the seeded
  state). Actions call `POST /api/feedback/:id/review` with `{ status }`, only
  the status filter uses `GET /api/feedback?limit=50&status=quarantined`, and
  the view keeps one `role="status" aria-live="polite"` region.
- **Accessible names**: action buttons use visible text plus the entry id
  (`Mark as reviewed: <id>`, `Move to quarantine: <id>`,
  `Restore as new: <id>`) so the visible label is part of the accessible name
  (the initial R117 proof found 8 `label-content-name-mismatch` nodes across
  all 3 states × 8 themes × 6 languages; the names were corrected and the
  rerun above is 0/144).
- **States in jsdom**: `console/tests/feedback-view.test.ts` covers status
  labels and suspicious marker, status filter/counts, mark reviewed /
  quarantine (dialog with Escape, focus on confirm, focus return) / restore as
  new, POST URL and body, entry refresh, success notice and `aria-live`, 403 /
  400 / 404 / 500 readable errors, filtered-empty with status counts, no
  secrets/reviewer/envelope fields in the DOM, existing filters, popstate,
  cursor paging, loading, empty, error and retry states.
- **Screenshots** (phosphor, fresh seeded data):
  - [`feedback-review-en-1440.png`](feedback-review-en-1440.png)
  - [`feedback-review-pl-1440.png`](feedback-review-pl-1440.png)
  - [`feedback-review-pl-375.png`](feedback-review-pl-375.png)
- **Earlier R99 baseline** remains in the repository:
  [`feedback-en-1440.png`](feedback-en-1440.png),
  [`feedback-pl-1440.png`](feedback-pl-1440.png),
  [`feedback-pl-375.png`](feedback-pl-375.png),
  [`feedback-filtered-en-1440.png`](feedback-filtered-en-1440.png),
  [`feedback-filtered-empty-pl-375.png`](feedback-filtered-empty-pl-375.png),
  [`feedback-popstate-pl-1440.png`](feedback-popstate-pl-1440.png).
