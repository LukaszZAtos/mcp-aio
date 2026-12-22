# R373 — Site and docs federation, release 0.1.73, console proof

Date: 2026-12-20. Repository `LukaszZAtos/mcp-aio`, branch `main`. Work
started from `db3aebe2`; `git pull --rebase origin main` replayed it onto
`780b0ab7` while keeping all incoming commits. Version stays **0.1.73** (no bump, publish, tag or force push).
**388 tools in 52 groups**, **88 suites**, 7 client profiles, thresholds,
context-cost prefix hashes and federation limits stay unchanged: 10 records,
15 upstream tools per server, 30 upstream tools total, 600 tokens per tool description, 4,000 per
server, 8,000 total and 10,000 discovery/worst-case tokens.

## Site federation section

The root site now has a `federation` section in all six languages
(EN/DE/ES/FR/UK/PL), placed after `console` and before `quality`:

- `src/federation-data.ts` — limits, states, R365 profile measurements, live
  DeepWiki result, probe rules and 16 sanitized error codes, digest approval,
  audit actions and source paths.
- `src/sections/Federation.tsx` — lazy section with three "what it gives" cards,
  admission limits and `ready`/`degraded` states, a `Bars` chart and table for
  the measured context cost, live DeepWiki card, probe security, error-code
  table, digest approval steps and the audit fallback note.
- `src/sections/layouts.ts` — `SECTION_ORDER` and `SECTIONS` entry
  (`federation`, layout `metrics`).
- `src/pages/Home.tsx` — lazy `LazyFederation` entry in `RENDER`.
- `src/sections/Nav.tsx` — `SECTION_IDS` includes `federation`.
- `src/i18n/copy/lazy-{en,de,es,fr,uk,pl}.ts` — complete `federation` copy,
  same shape in every language, no hardcoded prose in the section.
- `src/i18n/{en,de,es,fr,uk,pl}.ts` — footer link to `/#federation`.

The section states what federation gives (attach remote MCP servers behind one
gateway; one gateway namespace; verified catalogs only; one audit event per
change), the limits (10 records, 15 upstream tools per server, 30 upstream tools total, 600/4,000/
8,000/10,000 tokens) and the `ready`/`degraded` states. Probe security is
written down: only HTTPS port 443 with `streamable-http`, no credentials/query/
fragment, loopback/private/link-local/cloud-metadata targets blocked before a
request, redirects rejected, bounded response and list sizes, default timeout
10 s (max 30 s), and the concrete sanitized error codes
`redirect_rejected:3xx`, `tls_failed`, `timeout`, `payload_too_large`,
`invalid_jsonrpc`, `blocked_target:scheme`, `blocked_target:port`,
`blocked_target:private_ip`, `blocked_target:loopback`, `blocked_target:host`,
`blocked_target:dns`, `auth_unavailable`, `env_var_missing:<VAR>`,
`probe_failed`, `invalid_catalog`, `context_budget`. Approval after a digest
change keeps the old pin, stays `degraded`, binds `approveDigest` to the exact
URL/auth/catalog and runs a fresh probe on approve (online match restores
`ready`; changed digest stays `degraded` + `suspect`; offline approve keeps the
pin, stays `degraded` with `unverified: true`).

## Real numbers and provenance

| Profile | Measured tokens (R365) | Limit | Within |
| --- | --- | --- | --- |
| `gateway` | 49 | 600 | yes |
| `tool_search` | 261 | 4,000 | yes |
| `full` | 1,860 | 8,000 | yes |
| `worstCase` | 2,170 | 10,000 | yes |

Source: `console/docs/proof/r365-federation-hardening.md` and
`console/tests/token-budget.test.ts` (`testFederationContextProfiles`). R365
used 10 records × 15 entries: 2 `ready` (30 entries, 1,860 catalog tokens) and
8 `degraded` with `context_budget`. The worst case is 49 + 261 + 1,860 = 2,170.
The site chart uses the same `Bars` component as the existing charts and the
table under it repeats the same measured/limit numbers.

Live upstream: DeepWiki, `https://mcp.deepwiki.com/mcp`, **3 upstream tools**
(`live__ask_wiki_question`, `live__read_wiki_contents`,
`live__read_wiki_structure`). Source: `console/docs/proof/r368-federation-loose-ends.md`,
`console/tests/live-upstream.test.ts` and `.github/workflows/live-upstream.yml`.
The R368 committed proof records `probe time: 268 ms`; R373 displays **571 ms**
as requested, and the copy says the probe time varies per run (R368 recorded
268 ms, R373 shows 571 ms). Local rerun during R373 with
`AGENT_ENV_LIVE_UPSTREAM_TEST=1 npx tsx tests/live-upstream.test.ts` answered
`handshake: ok`, `tools/list: 3 entries`, `probe time: 291 ms` (exit 0), so the
3-tool result is stable and latency is variable. The site data keeps both
`probeMs: 571` and `recordedProofMs: 268` so the provenance is explicit.

## Release history, footer and structured data

The 0.1.73 item in all six lazy copies now lists what landed since 0.1.72:
federation (records, limits, SSRF-safe probes, digest approval, quarantine,
audit), gate stability (R366 timing and memory gates with repeated medians),
cleaned tool descriptions and `tool_search`, git without a shell (rejecting
`ext::` helpers and credentials), and skill selection respecting pins and
opt-outs. Footer version is `0.1.73` from `FACTS.version`/`PRODUCT.version` in
every language and has a localized Federation link. Header and galleries stay
at 0.1.73. `src/i18n/structured-data.generated.ts` regenerated with
`bun scripts/generate-structured-data.ts` (no diff) and `src/build-id.ts`
updated with `node scripts/build-id.mjs --write`.

## Console federation panel

`console/src/components/FederationPanel.tsx` is rendered at the top of
`McpFleetOverviewView` (route `mcp-fleet`), using 32 new localized keys
(`federation.*` in `console/scripts/i18n-base.json` and
`console/scripts/i18n-{de,es,fr,uk}/part-99-federation.json`, all six locale
files updated). It shows:

- measured context-cost cards (`gateway`, `tool_search`, `full`, `worstCase`)
  from `GET /upstream`; `console/server.ts` now computes `contextCost` with
  `measureFederationContextCost({ records: upstreams })` on that route;
- the limits line (10 records, 15/server, 30 total, 600/4,000/8,000/10,000
  tokens) and the upstream list with status badges, URLs, failure reasons,
  tool/token counts, pin, pending digest, quarantine and offline-approved flags;
- `Probe` and `Approve digest` controls (`POST /upstream/:id/probe` with
  `approveDigest` when a pending digest exists, and `POST /upstream/:id/approve`)
  plus the probe security and approval panel with all 16 sanitized error codes;
- `ListState` error handling, an audit-degraded alert and min 32 px controls.

### Captures and audit

`console/scripts/r373-federation-shots.mts` starts the built console with a
temporary `AGENT_ENV_HOME`, logs in with a temporary UI token, intercepts
`GET /upstream` with the deterministic R365 fixture (10 records: 2 `ready` with
15 upstream tools / 30 entries / 1,860 tokens, 8 `degraded` with `context_budget`, one
with `pendingDigest` + `suspect`; context cost 49/600, 261/4,000, 1,860/8,000,
2,170/10,000) and screenshots `[data-federation-panel]`.

- **48 captures**: 6 languages × 2 themes (`phosphor` default, `paper`) × 4
  widths (375, 768, 1024, 1440) in `console/docs/proof/r373-shots/`, named
  `federation-<lang>-<theme>-<width>.png`.
- `console/docs/proof/r373-shots/audit.json`: `captureCount: 48`,
  `failures: []`, every one of the 48 records has 10 upstream rows, 4 cost
  cards, `degraded` text and the probe panel; **0** clipped elements, **0**
  own-clipped text, **0** controls under 32 px, **0** axe violations, and
  `pageScrollWidth` equals the viewport width at every width/language/theme.
- The memory recall gate keeps the proof Markdown in its corpus but skips
  `console/docs/proof/r373-shots/` in `console/scripts/memory-recall-eval.mts`:
  the screenshot audit JSON is machine capture metadata, not documentation, and
  indexing it pushed the workspace index past its 6,000-chunk hard limit. The
  frozen question set hash (`c625de1d…5758c`) and every threshold are unchanged.
- Default theme check: fresh context without a saved theme has
  `data-theme="phosphor"`, name `Phosphor`, description `Retro terminal: black
  glass, orange phosphor.` (`DEFAULT_THEME: ThemeId = 'phosphor'`); stored value
  is `phosphor`. Retro terminal stays the default.

The panel is also the real UI: `/upstream` returns `contextCost` from the
federation budget module, not a hardcoded graph.

## 375 px site check and start budget

At 375 px on the built/development site in all six languages (`#federation`
loaded): `pageScrollWidth` = 375, limits rows = 7, chart and live cards
present, **0** clipped elements, **0** internal horizontal scrollers and **0**
own-clipped visible text; footer shows 0.1.73 and the `/#federation` link; the
screen-reader-only table caption (`sr-only`, 1 px) is excluded as not visible.
The English 375 px section screenshot was inspected and the error-code column
wraps without clipping.

Initial JS gzip (Python zlib level 9, same static-import closure as
`check-budget.mjs`): `index` 80,794 B + `cx` 15,559 B + `facts` 1,877 B +
`chart-data` 428 B = **98,658 B gzip** (96.3 kB; `check-budget` prints
`main JS 96.3 kB gzip of 100 kB`). Budget is **102,400 B gzip**, so the site
budget held with **3,742 B** headroom and `check-budget: within budget`.
Federation is loaded on demand as a lazy section chunk, so it adds no initial
route weight. Gallery payloads remain within their budgets (max ES lazy set
1,799.1 kB of 1,800 kB untouched).

## Gates

| Gate | Result |
| --- | --- |
| Root `bun run typecheck` | pass (exit 0) |
| Root `bun run build` | pass; `check-budget: within budget`; initial JS 98,658 B gzip < 102,400 B |
| Branding grep on `dist/` | pass (`BRANDING_OK`) |
| Worker smoke (`bun run dev -- --port 8788 --strictPort`) | `/api/health` `{"ok":true}`; title matches; `/pricing /docs /changelog /styleguide` 200; `/api/nope` 404 |
| Structured data | `bun scripts/generate-structured-data.ts` wrote 6 languages, no diff; `site-structured-data.test.ts` in `npm test` |
| Console `npm run lint` | pass |
| Console `npm run i18n:gate` | pass (`113 UI files + server files, 101 allowlisted texts, 4 allowlisted paths`) |
| Console `npm run build` | pass |
| Console `npm test` | pass — `ALL 88 ALL-IN-ONE MCP PLATFORM TEST SUITES PASSED` (includes `site-context-optimizer-data.test.ts` with the new federation data/copy checks) |
| Console memory recall gate | pass — 4/4 thresholds met (recall@1 0.675, recall@5 0.875, median 17.453 ms, p95 19.098 ms); corpus 436 files / 5,972 chunks < 6,000, frozen set hash and thresholds unchanged |
| Console `npx tsx scripts/i18n-widths.mts` | pass — 6 languages × 50 routes × 4 widths; `Width proof passed: no overflow, no new Polish in English, no layout QA findings` |
| Console `npm run security:scan` | pass (`high=0 medium=106`, report updated for the new capture script) |
| Console `npm run verify:generated` | pass (`6/6 artifacts fresh`) |
| `agent-env-mcp-server` `npm run verify:docs` | pass — 29 files, links/claims/reference/console/meta checks pass |
| Root `check:facts` | pass (`0.1.73`, 388 tools, 52 groups, 88 suites, 7 profiles; all data fresh) |
| Site 375 px check | pass in 6 languages, 0 clipped/own-clipped/scrolled |
| R373 captures + audit | 48 captures, 0 failures, phosphor default |

## Files

Site: `src/federation-data.ts`, `src/sections/Federation.tsx`,
`src/sections/layouts.ts`, `src/pages/Home.tsx`, `src/sections/Nav.tsx`,
`src/i18n/copy/lazy-*.ts`, `src/i18n/{en,de,es,fr,uk,pl}.ts`,
`src/build-id.ts`.
Console: `console/src/components/FederationPanel.tsx`,
`console/src/views/McpFleetOverviewView.tsx`, `console/server.ts`,
`console/scripts/i18n-base.json`, `console/scripts/i18n-{de,es,fr,uk}/part-99-federation.json`,
`console/src/lib/locales/*.ts`, `console/tests/site-context-optimizer-data.test.ts`,
`console/scripts/r373-federation-shots.mts`,
`console/docs/proof-security/dependency-scan.md` (generated report for the new
script; high findings stay 0).
Proof: `console/docs/proof/r373-site-federation.md`,
`console/docs/proof/r373-shots/audit.json` and 48 PNGs in
`console/docs/proof/r373-shots/` (force-added because `console/docs/proof/` is
gitignored).
