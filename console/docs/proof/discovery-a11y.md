# Discovery view: axe, widths and states

Checked on the production build (`npm run build`, local console server with a
fresh `AGENT_ENV_HOME`) on 2026-12-17.

- **axe-core 4.14.1**: 0 violations and 0 failing nodes on `?view=discovery` in
  all 8 themes (`phosphor`, `paper`, `graphite`, `sand`, `nord`, `contrast`,
  `solarized`, `pastel`) × 6 languages (`en`, `pl`, `de`, `es`, `fr`, `uk`) =
  **48 scans**.
- **Widths**: 0 px document overflow at 375, 768, 1024 and 1440 px in all six
  languages = **24 measurements**. The `Console widths` CI job repeats the full
  route walk with `discovery` in `scripts/i18n-widths.mts`.
- **Console errors**: 0 console errors, 0 page errors and 0 failed API requests
  during the scans, width checks and screenshots. Live `/api/events` SSE streams
  close with `net::ERR_ABORTED` on navigation (9 expected aborts).
- **Rendered content (English)**: server info
  `io.github.LukaszZAtos/agent-env`, card version `0.1.72`, catalog
  `specVersion` `0.9`, transport `streamable-http`, remotes protocol
  `2026-07-28`, `extensionsInfo` with Tasks, Skills and Events (Events delivery
  `poll, stream`, methods `events/list, events/poll, events/stream`), Agent
  Feedback media type `application/json`, and endpoint probe cards:
  `/server-card` (`application/mcp-server-card+json; charset=utf-8`),
  `/.well-known/ai-catalog.json` (`application/ai-catalog+json; charset=utf-8`)
  and `/.well-known/agent-feedback` (`application/json; charset=utf-8`), each
  with status `200`, a strong ETag, `yes (304)` after `If-None-Match` and
  `yes (406)` for `Accept: text/html`.
- **Raw JSON**: the `<details id="discovery-raw">` block is collapsed by default
  (`open` absent) and the view keeps a single `aria-live` status region. The
  jsdom test exercises **Copy JSON** and checks that the copied sanitized JSON
  includes the safe fields and no secrets, no tool list and no tool names.
- **API and view tests**:
  - `console/tests/discovery.test.ts` proves `GET /api/discovery` requires
    `traces:read` (401 without auth, 403 without scope), probes the loopback
    documents, returns status/content type/ETag/304/406 and parsed fields, and
    contains no tokens, secrets, `aenv_`, `Bearer`, `Cookie`, `Authorization`,
    `tools` array, `tool` field or any name from the full tool registry.
  - `console/tests/discovery-view.test.ts` covers the defensive parser (full
    response, false 304/406 flags, bad shapes, empty fields, dropped secrets
    and tool names), sidebar/palette/width/axe route registration, all six
    catalogs, and the real view: full view, 304/406 labels, raw JSON copy,
    404 missing state with retry, 403 forbidden state, invalid data and empty
    state.
- **Screenshots**:
  - [`discovery-pl-1440.png`](discovery-pl-1440.png)
  - [`discovery-en-1440.png`](discovery-en-1440.png)
  - [`discovery-pl-375.png`](discovery-pl-375.png)
