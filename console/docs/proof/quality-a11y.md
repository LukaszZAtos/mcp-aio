# Tool-search quality route: axe, widths and controls

Checked on the production build with the repository demo data on 2026-12-16.

- **axe-core 4.14.1**: 0 violations on `?view=quality` in all 8 themes
  (`phosphor`, `paper`, `graphite`, `sand`, `nord`, `contrast`, `solarized`,
  `pastel`) × 6 languages (`en`, `pl`, `de`, `es`, `fr`, `uk`) = 48 combinations.
- **1024 px width**: 0 px document overflow in every language; no clipped label
  in the new view. The only clipped element is the existing sidebar tagline,
  which is clipped in English too.
- **Ctrl/Cmd+K palette**: typing `quality` shows the route option
  `Search quality — Tool search quality`.
- **Theme and language switch**: the Settings dialog switches the theme
  (`phosphor` → `paper`) and the language (`en` → `pl`); the Polish screen shows
  `Jakość wyszukiwania narzędzi`.
- **Screenshots**: [`quality-pl-1440.png`](quality-pl-1440.png) and
  [`quality-en-1440.png`](quality-en-1440.png).
- **Console widths**: the full gate covers the new route in all 6 languages and
  all 4 widths; see `docs/proof-i18n/widths.md`.
