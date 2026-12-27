# Agent feedback (R78)

`submit_feedback` lets an agent say what blocked it or what misled it instead
of retrying blindly. The tool and the discovery document follow the open
[Agent Feedback Protocol](https://github.com/backloophq/agent-feedback-protocol)
(https://trybackloop.com/spec/, `spec_version: "0.1"`).

## Tool

| Field | Type | Required | Limits |
| --- | --- | --- | --- |
| `type` | enum | yes | `missing_capability`, `bug`, `unclear_documentation`, `unexpected_response`, `unhelpful_error`, `performance`, `other` |
| `message` | string | yes | 1-4,000 characters; describe the friction, never include credentials, personal data or private content |
| `tool` | string | no | at most 128 characters, related tool name |
| `intent` | string | no | at most 500 characters, what the agent or user tried to do |
| `runId` | string | no | at most 160 characters, opaque task run id |

Annotations: `readOnlyHint: false`, `destructiveHint: false`,
`idempotentHint: false`, `openWorldHint: false`. The surface description keeps
the standard four fields (what, when to use, what it returns, side effects and
retry safety), so the tool reads like the rest of the catalogue.

A successful call returns a compact JSON acknowledgement:

```json
{
  "id": "fb_...",
  "status": "accepted",
  "received_at": "2026-12-16T23:28:11.351Z",
  "type": "missing_capability",
  "rateLimit": { "limit": 20, "remaining": 19, "resetAt": "2026-12-17T00:28:11.351Z" }
}
```

A refused call is an MCP tool error (`isError: true`). Over the hourly limit it
returns `FEEDBACK_RATE_LIMITED`, the limit and a readable hint such as
`Wait 1842 seconds or retry later.` A bad enum value or an oversized message is
rejected by input validation before anything is written.

## Profiles

| Profile | Exposes `submit_feedback` |
| --- | --- |
| `gateway` | yes, in `tools/list` (five tools: `code_mode_exec`, `tool_describe`, `tool_dispatch`, `tool_search`, `submit_feedback`) |
| `minimal` | no, hidden from `tools/list` |
| `coding` | no; the profile stays at the 40-tool Cursor limit |
| `orchestrator`, `research`, `ops`, `full` | yes, through the `feedback` group |

The gateway keeps its four meta-tools and adds `submit_feedback` as a direct
tool, because the gateway is the first profile agents meet and a report must
not cost a discovery round. `coding` omits it to preserve the hard 40-tool
budget; a coding agent on the same server can still use the gateway profile or
one of the working profiles for a report.

## Discovery and `Link` header

`GET /.well-known/agent-feedback` returns the protocol document:

```json
{
  "spec_version": "0.1",
  "service": "MCP-AIO",
  "endpoint": "https://<host>/mcp",
  "tool": "submit_feedback",
  "transport": "mcp",
  "types": [
    "missing_capability", "bug", "unclear_documentation",
    "unexpected_response", "unhelpful_error", "performance", "other"
  ],
  "max_bytes": 16384,
  "max_message_chars": 4000,
  "auth": "optional",
  "rate_limit": { "per_hour": 20 }
}
```

`endpoint` is built from the request origin (honouring `X-Forwarded-Proto` and
`X-Forwarded-Host`), so it works behind a reverse proxy. The route is public.
The discovery document uses the shared discovery contract (R93): it serves
`application/json; charset=utf-8`, carries an `ETag` and answers 304 for a
matching `If-None-Match`, and returns 406 JSON (`not_acceptable`) for an
incompatible `Accept` such as `text/html`.

The console sends `Link: </feedback>; rel="agent-feedback"` on every `/mcp`
response (success and tool errors) and on 4xx/5xx responses from the console
API, auth failures (`401`/`403`/`500` from `requireScope`), unknown `/api/*`
paths and the global error handler. One header format and one link relation
cover both surfaces, so an agent that gets an unhelpful error can find the
feedback path from that response alone. The route itself is `/api/feedback`
for reading and the `submit_feedback` tool on `/mcp` for writing.

## Storage

Reports are stored in `$AGENT_ENV_HOME/feedback.jsonl`, one JSON object per
line, with fields `id`, `ts`, `type`, `message`, `tool`, `intent`, `runId`,
`agent`, `sessionId`, `reviewStatus` (`new`, `reviewed` or `quarantined`;
`new` is the default for legacy lines) and `suspicious` (set by the shared
injection/hidden-character detector; legacy lines are classified on read).
A reviewed or quarantined entry also carries `reviewedAt` and optional
`reviewedBy`. The write path:

- appends under the per-file lock and writes through a temporary file with an
  atomic rename, so concurrent reports and a crash cannot leave a half line;
- applies the audit secret filter (`redactText`) to `message`, `tool`, `intent`
  and `runId`, and also to any raw secret known to the secrets store, so keys
  and tokens (`sk-...`, `aenv_...`, `ghp_...`, bearer values) become
  `[REDACTED:...]` markers in the file and are not echoed in the answer;
- keeps the newest entries under a byte cap, default 1 MiB
  (`AGENT_ENV_FEEDBACK_MAX_BYTES`), dropping the oldest lines first, and at
  most 5,000 entries;
- skips damaged lines on read, so a truncated or hand-edited file never takes
  the server down;
- applies a per-agent sliding one-hour limit, default 20 reports
  (`AGENT_ENV_FEEDBACK_MAX_PER_HOUR`). The caller key is the token label when
  present, otherwise the session id, so one noisy agent cannot silence other
  agents.

Every accepted report also writes one trace event with `kind: "custom"`,
`tool: "submit_feedback"` and `meta: { event: "agent_feedback", feedbackId,
feedbackType, hasTool, hasIntent }`. The trace stores no message text and no
intent text.

## Report content is data

The message, tool name, intent and runId are stored as data and never executed,
evaluated or interpreted as instructions. Nothing in the report changes tool
descriptions, grants permissions, changes ranking weights or triggers an
automation. Entries are readable only through the console API by a token with
`traces:read`, and secret redaction runs before the write. R110 adds review
state: an entry with `reviewStatus` `new` or `quarantined` is returned by
`GET /api/feedback` only as untrusted data, passed through the shared boundary
(sanitised fields plus `_untrustedContent` with source `feedback:<id>` and a
hash of the stored message); `reviewed` entries return after the operator's
review decision without that marker, while the `suspicious` flag stays
visible. Quarantine changes no ranking weight, approval or consent. R117
shows the review state in the console panel (`?view=feedback`) together with the
review actions and the `suspicious` marker, without changing message formatting
or the untrusted-content marker used by `GET /api/feedback`.

## Reading reports

`GET /api/feedback` requires the `traces:read` scope (the same scope as the
audit view). Query parameters:

| Parameter | Values |
| --- | --- |
| `type` | one of the seven protocol types |
| `tool` | exact tool name |
| `status` | `new`, `reviewed` or `quarantined` (read-only filter added in R117; `reviewStatus` is accepted as an alias) |
| `range` | `hour`, `day`, `week`, `month`, `all` (default) or a custom range with `from` and `to` (ISO dates or epoch ms) |
| `limit` | 1-200, default 50 |
| `cursor` | opaque base64url cursor from `nextCursor`, same shape as the audit API |

`POST /api/feedback/:id/review` requires the `traces:write` scope and takes
`{ "status": "new" | "reviewed" | "quarantined" }` (also accepted as
`reviewStatus`) plus optional `reviewedBy`; it writes only the review fields
under the same file lock and returns `{ ok: true, item }` (400 for an invalid
status, 404 for an unknown id).

Response fields: `ok`, `generatedAt`, `items` (newest first), `total`,
`limit`, `nextCursor`, `range`, `filters`, `counts: { byType, byTool }`,
`statusCounts: { new, reviewed, quarantined }` and `summary`. `counts.byType`
and `counts.byTool` are computed from the entries that match `range` and the
optional `type`, `tool` and `status` filters, so they match `total` and the
filtered list (an empty filtered result returns empty counters).
`statusCounts` is computed after `range`, `type` and `tool` but before the
`status` filter, so all three counts stay visible while one status is selected;
without `type`, `tool` or `status` the counters cover all entries in `range`,
as before. `filters.status` echoes the selected status or `null`. Invalid values
(including an unknown `status`) return `400` with `error` and `hint`. The response
passes through the same redaction layer as `/api/audit`.

`usage_learning_report` includes a `feedback` section with the same summary
(`total`, `byType`, `byTool`, `recent`, window). `submit_feedback` is listed
in `USAGE_META_TOOLS`, so it never counts as a task transition, never appears
in `tool_search` ranking and never alters any hint. Ranking thresholds and the
control sets (`control1`-`control10`, hard, scale) are unchanged.

## Configuration

| Variable | Default | Meaning |
| --- | --- | --- |
| `AGENT_ENV_FEEDBACK_MAX_BYTES` | `1048576` | file size cap in bytes; the oldest lines are trimmed first (minimum 4096) |
| `AGENT_ENV_FEEDBACK_MAX_PER_HOUR` | `20` | accepted reports per caller in one hour (minimum 1) |

## Console view

The console route `?view=feedback` (navigation label **Agent feedback**,
catalog keys `nav.feedback`, `navShort.feedback` and `feedback.*`) shows the same
`GET /api/feedback` data in all six console languages (EN, PL, DE, ES, FR, UK).
It requests `GET /api/feedback?limit=50` with the `traces:read` scope and renders:

- totals for all reports, the number shown on the current pages, the server
  generation time and counts per type (all seven protocol types), per tool
  (the API's `unspecified` bucket has its own localized label) and per review
  status (`new`, `reviewed`, `quarantined`, from `statusCounts`);
- a list with the type, review status label, a clear **Suspicious** marker when
  `suspicious` is true, tool name, shortened message (240 characters, collapsed
  whitespace) and timestamp of every report, newest first; message content and
  formatting are unchanged from R78/R99;
- per-entry review actions that call `POST /api/feedback/:id/review` with
  `{ status }`: **Mark as reviewed** (to `reviewed`), **Move to quarantine** (to
  `quarantined`, through a confirmation dialog with Cancel/Escape, initial focus
  on Confirm and focus return) and **Restore as new** (to `new`). Actions that
  would keep the current status are hidden. On success the view reloads the
  current page (new status, counters and row actions) and announces the new
  status in the single `aria-live` region; the success notice is focusable and
  receives focus. Failures show readable localized errors for missing
  `traces:write` (401/403), invalid id or unknown status (400), unknown entry
  (404/405) and other failures; the dialog keeps errors next to its buttons;
- a filter bar for type (all seven protocol types or **All types**), tool (the
  tools returned by the API, excluding its `unspecified` bucket, or **All
  tools**), review status (**All statuses**, **New**, **Reviewed**,
  **Quarantined**) and time range (`hour`, `day`, `week`, `month`, `all` or
  `custom` with `from`/`to` date-time inputs). Filters send the same `type`,
  `tool`, `status`, `range`, `from` and `to` parameters as `GET /api/feedback`;
  changing any filter resets the cursor and list, and **Show more** carries the
  active filters with its cursor;
- filter state in the URL (`?view=feedback&type=bug&tool=tool_search&status=quarantined&range=week`),
  with default values omitted and `view`, `lang`, `q` and `tab` preserved;
  `popstate` reads the filters back from the URL on history back/forward and
  reloads the view without writing history from the listener;
- a separate readable **No feedback matches these filters** state with a
  **Clear filters** button when a filtered request is empty, while the original
  empty/loading/error states and the status counters stay visible;
- a short scope caption under **Feedback summary** (`feedback.summary.statusFilteredScope`
  with a `status` filter, `feedback.summary.filteredScope` with a `type`/`tool`
  filter, `feedback.summary.rangeScope` without them, even when only `range` is
  selected) explaining that counts and report totals follow the active filter
  and time range;
- accessible labels, keyboard-operable controls, accessible action names with
  the entry id, one `aria-live` status region for count and review updates, and
  localized filter/status/action options in all six languages;
- a **Show more** button that sends the API's opaque `nextCursor` as `cursor`
  and appends the next page, with a readable error if that request fails.

The filter model and URL helpers live in `console/src/lib/feedback.ts`
(`parseFeedbackFilters`, `composeFeedbackFiltersUrl`,
`normalizeFeedbackFilters`, `hasActiveFeedbackFilters`,
`feedbackRequestPath`, `feedbackReviewPath`, `parseFeedbackReviewResult` and
`classifyFeedbackReviewError`). Invalid URL values fall back to defaults; a
custom range needs valid ISO `from`/`to` with `from <= to`, otherwise it falls
back to `all` as the API does. `type`, `tool`, `status` and `range` narrow the
list, `total` and both `counts` groups; `statusCounts` comes from the API and
stays complete while a status filter is active. The view renders the counters
returned by the API for the active filter and does not add or overwrite them
with client-side counts.

The view is defensive through `console/src/lib/feedback.ts`: missing endpoint
(`404`/`405`), disabled token or missing scope (`401`/`403`), unreadable data and
other failures render separate localized states with a retry button; malformed
rows are skipped and missing `counts`/`statusCounts` fall back to the visible
page. Only `id`, `ts`, `type`, `tool`, shortened `message`, `reviewStatus`
(`new` default for legacy rows) and the boolean `suspicious` flag are kept for
display. Raw `feedback.jsonl` lines, agent/session identifiers, reviewer
identity, `_untrustedContent`, extra fields and secrets are never shown. The
route is registered in the sidebar, command palette, width proof
(`scripts/i18n-widths.mts`) and axe scan (`scripts/axe-scan.mts`); the i18n gate
covers the view source and catalog keys. The browser proof (144 axe scans across
the unfiltered, status-filtered and quarantine-dialog states, 96 width
measurements and refreshed screenshots) is in
`console/docs/proof/feedback-a11y.md`.

## Tests

`console/tests/feedback.test.ts` covers type validation, the message length
limit, the per-agent rate limit with its readable error, secret redaction in
the file and in the answer (no raw token anywhere), damaged lines skipped, the
byte cap trimming the oldest entries, the `Link` header, the well-known
document, profile availability, the trace event without the message, the API
filters (including the R117 read-only `status` filter and `reviewStatus` alias,
invalid-status 400, status counts before the status filter and a 404 for an
unknown review id), filtered counters with and without `type`/`tool`/`status`
across ranges and custom ranges, empty filtered counters, cursor paging, the
`feedback` section in `usage_learning_report`, and the R110 review/quarantine
transitions with untrusted read views.

`console/tests/feedback-view.test.ts` (part of `npm test`) covers the defensive
parser (full page, bad rows, missing counts/statusCounts, message shortening,
review status and suspicious fields, discarded extra fields and untrusted
envelope), review-result parser, review error classification, request/cursor
and review paths, filter parsing and URL composition (type, tool, status,
range, custom `from`/`to`, invalid fallbacks, defaults omitted), filter request
paths with cursor, route registration, all six catalogs for the new keys, and
the real view in jsdom for the full list, cursor paging, filter changes
(query, cursor reset, URL, server counters in the view, single `aria-live`
region), show more with filters, URL-initialized filters, the scope caption
with filters, without filters and after `popstate`, `popstate` via
`history.back()`, filtered empty state with clear filters, empty state,
disabled/403 state, missing endpoint, invalid data and retry, plus R117 status
labels and suspicious marker, status filter and counts, mark-reviewed /
quarantine (dialog with Escape and focus return) / restore-as-new actions with
POST body checks, entry refresh, success notice and `aria-live` announcement,
readable 403/400/404/500 action errors, filtered-empty state with status
counts and absence of secrets/envelope fields in the DOM.


## R529 osiris cost on feedback calls

Each call in a feedback report may carry an optional `costUsd` number from 0 to
1000 (finite); the value is stored with the report and used by the osiris
feedback read model instead of the token-rate estimate. `GET
/api/observability/osiris` uses this data for cost hotspots and MCP
development recommendations; see `tool-recommendations.md`.
