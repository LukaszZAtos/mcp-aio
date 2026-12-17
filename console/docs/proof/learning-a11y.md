# Usage learning route: axe, widths and controls

Checked on the production build with a seeded local `usage-learning.json` on
2026-12-16.

- **axe-core 4.14.1**: 0 violations on `?view=learning` in all 8 themes
  (`phosphor`, `paper`, `graphite`, `sand`, `nord`, `contrast`, `solarized`,
  `pastel`) × 6 languages (`en`, `pl`, `de`, `es`, `fr`, `uk`) = 48 combinations.
- **R63 next-tool hint section**: the seeded live store shows 10 pairs and hint
  statistics (565 shown, 508 followed, 0 missed, 57 expired, 100%, 508 saved
  steps) under the separate **Server data** badge, next to the **Report
  simulation** badge on the report section.
- **R69 failed-calls section**: the same seeded store shows 297 all failed
  calls, 214 within TTL, 200 with a hint, 218 with a hint all time, 93.5% hint
  share, four error kinds, five tools, six failure pairs (for example 56 of 60
  hinted) and the English example description, under the **Server data** badge.
  Empty, disabled and hints-off states are covered by the unit tests.
- **375 px width**: 0 px document overflow in all 8 themes × 6 languages = 48
  checks; the transition and failure pair cards wrap tool names and do not
  scroll sideways.
- **1024 px width**: 0 px document overflow in every language; the tables use
  horizontal scroll wrappers and no view text is clipped.
- **Ctrl/Cmd+K palette**: typing `learning` shows the route option
  `Usage learning — Usage learning`.
- **Theme and language switch**: the Settings dialog switches the theme
  (`phosphor` → `paper`) and the language (`en` → `pl`); the Polish screen shows
  `Nauka z użycia`.
- **Read-only switch**: with default settings the switch shows `aria-checked=true`
  and `Learning on`; with `AGENT_ENV_USAGE_LEARNING=0` it shows `aria-checked=false`,
  `Learning off` and the disabled-state note.
- **Empty state**: a fresh `AGENT_ENV_HOME` shows the localized usage-learning
  instructions and the simulation command with no error alert.
- **Screenshots**: [`learning-route-pl-1440.png`](learning-route-pl-1440.png) and
  [`learning-route-en-1440.png`](learning-route-en-1440.png).
- **Console widths**: the full gate covers the new route in all 6 languages and
  all 4 widths; see `docs/proof-i18n/widths.md`.
