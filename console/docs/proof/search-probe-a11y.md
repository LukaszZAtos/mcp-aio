# Search probe route: axe, widths and states

Checked on the production build (`npm run build`, local console server, fresh
`AGENT_ENV_HOME`) on 2026-12-16.

- **axe-core 4.14.1**: 0 violations on `?view=search` in all 8 themes
  (`phosphor`, `paper`, `graphite`, `sand`, `nord`, `contrast`, `solarized`,
  `pastel`) × 6 languages (`en`, `pl`, `de`, `es`, `fr`, `uk`), for both the
  result state and the off-domain state: 48 combinations × 2 states = 96 scans,
  0 failing nodes.
- **1024 px width**: 0 px document overflow in every language in the result and
  off-domain states. The browser check also measured 0 px overflow at 768 px and
  375 px in all 6 languages (36 measurements).
- **Console errors**: 0 console errors, 0 page errors and 0 failed requests
  during all 96 state scans and width checks.
- **Result state**: `zapisz notatkę w pamięci` -> 8 hits, top `memory_set`
  (`memory`, 207.7 pts) with action-match, word-match and bonus/penalty reasons.
  The same example finds `memory_set` in English, German, Spanish, French and
  Ukrainian.
- **Off-domain state**: `zamów pizzę z ananasem` -> explicit **Poza domeną
  narzędzi** state with 0 hits and nearest catalog tools as hints, not an empty
  list and not an error alert. Equivalent off-domain queries in all six
  languages show the same state.
- **No learning write**: in a live server check two probe requests left no
  `usage-learning.json` in the fresh home; the endpoint reads the in-memory tool
  catalog and passes no usage provider to `searchToolCatalog`.
- **Screenshots**:
  - [`search-probe-pl-1440.png`](search-probe-pl-1440.png)
  - [`search-probe-offdomain-pl-1440.png`](search-probe-offdomain-pl-1440.png)
  - [`search-probe-en-1440.png`](search-probe-en-1440.png)
  - [`search-probe-offdomain-en-1440.png`](search-probe-offdomain-en-1440.png)
- **Console widths**: see `docs/proof-i18n/widths.md` for the full gate covering
  the new route in all 6 languages and all 4 widths.
