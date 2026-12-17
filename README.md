# MCP-AIO: product page

> **Start with the gateway profile.** New host configurations use `--profile gateway`: 4 meta-tools plus `submit_feedback` instead of the full catalogue, the same accuracy on the 48-query discovery evaluation at about 53x fewer tokens, and about 20x fewer tokens on full multi-step tasks. Start with `gateway`; widen to `--profile coding` (the 40-tool coding profile) for file, test and sandbox work, and to `--profile full` only when a task needs tools outside `coding` or repeated discovery costs more than the schema it saves. See [console/docs/tool-discovery.md](console/docs/tool-discovery.md).

The marketing page for **MCP-AIO**, the MCP server and console in the
[mcp-aio](https://github.com/LukaszZAtos/mcp-aio) repository: memory, skills,
files, a sandbox, goals, an orchestrator, RAG, Docker and Cloudflare hosting,
inference and a console — 88 tools in 22 groups from one MCP server, and a
console catalogue of 378 tools in 52 groups.

Agents can report missing capabilities, bugs, unclear documentation, unexpected responses, unhelpful errors, performance problems and other friction with the `submit_feedback` tool (Agent Feedback Protocol v0.1); the console exposes `GET /.well-known/agent-feedback` and `GET /api/feedback`. See [console/docs/feedback.md](console/docs/feedback.md).

Skills over MCP (SEP-2640): `server/discover` advertises `io.modelcontextprotocol/skills`; the methods `skills/list` and `skills/get` publish repository playbooks and promoted skills with SHA-256 manifests, read through `skill://` resources. No tool is added to `tools/list`. See [console/docs/skills-over-mcp.md](console/docs/skills-over-mcp.md).

Large results (R86): a tool result is either complete or stored as a secret-redacted artifact under `$AGENT_ENV_HOME/artifacts` with a `resource_link`, exact omitted byte count, TTL/space limits and owner-only access; `?largeResults=complete` returns the full result inline; no silent previews. See [console/docs/large-results.md](console/docs/large-results.md).

Untrusted content boundary (R110): one shared helper sanitises and marks external content for tool results, `resources/read` and artifacts with `_untrustedContent` / `[UNTRUSTED_CONTENT source=...]` and a SHA-256 hash; unreviewed or quarantined feedback is returned as untrusted data with `reviewStatus` and `suspicious` fields, and reviewed only after `POST /api/feedback/:id/review`. Repository manual, playbooks and promoted skills stay unchanged. See [console/docs/untrusted-content.md](console/docs/untrusted-content.md).

Enterprise-Managed Authorization (R115): off by default (`AGENT_ENV_OAUTH_IDJAG_ENABLED=0`). When enabled for configured trusted issuers, `POST /token` exchanges an ID-JAG via RFC 8693 `grant_type=urn:ietf:params:oauth:grant-type:token-exchange` (`subject_token_type=urn:ietf:params:oauth:token-type:id-jag`) and the profile's `jwt-bearer` assertion grant; only RS256/ES256 signatures from the issuer JWKS are accepted, with `iss`/`aud`/`exp`/`nbf`/`iat`/`jti`/`sub` checks, single-use `jti` replay protection, scope mapping/narrowing to existing MCP and console scopes, TTL capped by `exp`, an `oauth_idjag` trace audit without secrets, and SSRF guards identical to CIMD. Tokens stay ordinary revocable `TokenStore` records; DCR and CIMD are unchanged, no tool is added (378 tools in 52 groups). See [console/docs/operator-runbook.md](console/docs/operator-runbook.md) section 38 and [console/docs/hosts/README.md](console/docs/hosts/README.md). Version stays 0.1.72.

Caller-scoped usage learning (R127): optional `AGENT_ENV_USAGE_LEARNING_SCOPE=caller` isolates
`tool_search` ranking, pins and `next_likely` hints per `sha256(tokenId)` in
`usage-learning-callers.json` (raw tokens never written); warmup falls back to the global
ranking below 5 calls of a tool, pins are capped at 5, LRU bounds the number of spaces and
each space keeps the 30-day TTL and 256 KB cap. Default `global` and the 4-entry gateway
`tools/list` are unchanged. See [console/docs/usage-learning.md](console/docs/usage-learning.md).

DPoP for ID-JAG tokens (R122): off by default (`AGENT_ENV_OAUTH_DPOP_ENABLED=0`). When enabled, an ID-JAG exchange with a valid `DPoP` proof JWT (ES256/RS256/PS256/EdDSA only; `typ: dpop+jwt`, `htm`, `htu`, `iat`, single-use `jti`) issues a token bound to the RFC 7638 `jkt` thumbprint of the proof's public `jwk` (`cnf.jkt`) with `token_type: "DPoP"`; without a proof it stays Bearer unless `AGENT_ENV_OAUTH_DPOP_REQUIRED=1`. A bound non-admin token must send a fresh proof with `ath` (base64url SHA-256 of the token), `htm` and `htu` on `/mcp` and console API requests, otherwise it gets 401 `WWW-Authenticate: DPoP` with `invalid_token` or `invalid_dpop_proof`. Bearer tokens from DCR, CIMD, admin and ID-JAG without DPoP keep working unchanged and revocation is unchanged; the trace records `oauth_dpop` with a short `jkt` hash, result and reason without tokens, proofs or secrets. Metadata advertises `dpop_signing_alg_values_supported` only while enabled. See [console/docs/operator-runbook.md](console/docs/operator-runbook.md) section 38 and [console/docs/hosts/README.md](console/docs/hosts/README.md). Version stays 0.1.72.

Events (R89): `io.modelcontextprotocol/events` adds the `events/list` type catalogue and `events/poll` with cursor, `since`, filters and pagination for real sources (feedback, finished tasks, artifacts, watched files, promoted skills). Poll only this round; push and webhook stay off. No new tools. See [console/docs/events.md](console/docs/events.md).

```sh
bun install
bun run dev         # http://localhost:5326 (Vite + the Worker in workerd)
bun run typecheck
bun run check:facts # page numbers vs. the registry in mcp-aio
bun run check:repo  # the same comparison as a warning, exits 0
bun run build       # dist/client (assets) + dist/agent_env/index.js (Worker)
```

## Screens

| Route | What it is |
| --- | --- |
OAuth token lifecycle (R131): `authorization_code` tokens get an explicit TTL (`AGENT_ENV_OAUTH_ACCESS_TOKEN_TTL_SECONDS`, default 3600 s) with `expires_in` and are rejected after expiry; operator tokens are unchanged. `grant_type=refresh_token` is off by default (`AGENT_ENV_OAUTH_REFRESH_ENABLED=0`); when enabled, metadata advertises `refresh_token`, exchange rotates the refresh token bound to `client_id`, `resource` and scopes, only `sha256(refresh_token)` is kept in `oauth-state.json` under a family with TTL `AGENT_ENV_OAUTH_REFRESH_TOKEN_TTL_SECONDS` (default 30 days), and replay of an old refresh token revokes the whole family. RFC 7009 `POST /oauth/revoke` (`client_id` + `token`, always 200 for unknown or mismatched tokens) and `revocation_endpoint` in metadata; TokenStore revocation and console logout revoke linked refresh families, without token values in errors or audit. The same file lock makes two replicas on one `AGENT_ENV_HOME` share rotation and replay detection. No tool is added (378 tools in 52 groups); ranking and the site are unchanged. See [console/docs/operator-runbook.md](console/docs/operator-runbook.md) section 38. Version stays 0.1.72.

| `/` | The whole page: hero with a sample session and a console capture, the four numbers, why it pays, the drawn numbers (group distribution, manifest cost, caps, suites and CI), all 47 tool groups with a search box and a client-profile filter, a measured three-profile comparison, memory and coordination, the context and cost budget, AI, Docker and Cloudflare hosting plus the audit bundle, security and the consent gate, the console and its captures, the quality section (`#quality`, alias `#accuracy`) with nine frozen measurement sets through control12, its baseline vs after-fix panel and the informational combined row, the local usage-learning section with its simulated top-1 growth, the proof and the honest limits, the release notes with the English and error-shape guarantee, a three-step quickstart, the `#start` section with three short steps, one OAuth 2.1 login card (DCR and CIMD, discovery flag and environment defaults) and copyable host configs for Claude Code, Cursor/VS Code and Codex, the interactive `#kalkulator` token cost calculator with seven profiles, session call slider/field and live savings against `full`, the questions list and the closing call to action |
| anything else | 404 |

Section links use hashes: `/#start`, `/#savings`, `/#charts`, `/#tools`, `/#compare`,
`/#budget`, `/#kalkulator`, `/#console`, `/#quality`, `/#learning`, `/#security`, `/#whats-new`, `/#install`, `/#faq`. The quality section also answers to its old anchor `/#accuracy`.
The four sections that describe the product (`/#agents`, `/#themes`,
`/#languages`, `/#distribution`) sit behind the header's **Product** menu, so
ten top-level links still fit at 1024 px.

## Where things live

- The design system: `src/styles.css` holds the type scale, the three section
  heights, the palette, the 12-column frame and the motion, as variables and as
  the classes a section uses. `docs/design.md` explains the face pairing, the
  rhythm assigned to each section, the closed palette and the timing. A section
  adds no size, colour or spacing of its own.
- The tool registry: `console/agent-env-mcp-server/src/tools/env.ts`. All 88 tools
  live there, in twenty-two groups, and the console catalogue adds the interface
  and keeps its own count of 378 tools in 52 groups over the same registry.
- Server Card and AI Catalog: `GET /server-card` (`application/mcp-server-card+json`)
  and `GET /.well-known/ai-catalog.json` (`application/ai-catalog+json`) let a host
  or catalog discover the server before connecting, without tokens or the tool list.
  Both come from the same identity as `server/discover` and `console/package.json`;
  see [console/docs/server-card.md](console/docs/server-card.md).

Tool discovery on the `gateway` profile: `tool_search` accepts a natural-language query and returns up to 8 compact hits (name, one-sentence description, when to use), `tool_describe` returns the full input schema and an example call for up to 5 names, and `tool_dispatch` runs the chosen tool. An agent can find and call any tool without loading the full catalogue. See [console/docs/tool-discovery.md](console/docs/tool-discovery.md) for an example, the cost table and the evaluation.
- The numbers the page quotes: `src/facts.ts`. `scripts/check-facts.mjs` compares
  the version with `console/package.json`, the counts with
  `console/agent-env-mcp-server/src/tools/env.ts` (tools and groups) and the
  highest documented test-suite number in the repository. It also
  reads the output cap from `src/config.ts`, and regenerates two data files
  from the registry: `src/chart-data.ts` (the group bars) and
  `src/profile-data.ts` (the client profiles behind the catalogue filter and
  the comparison table). It also checks that every profile group exists and
  that the coding profile adds up to the measured subset of the catalogue. Run it
  with `MCP_AIO_DIR=/path/to/mcp-aio bun run check:facts` against a checkout,
  or with no variable to read GitHub `main`. After the registry changes, run
  `bun run check:facts --write` to refresh the generated rows.
- The measured manifest cost and CI result: `MEASURED` in `src/facts.ts`, with
  the command and commit that produced them in the comment above it.
- Token cost calculator (R107): `src/calculator-data.ts` reads the seven profile
  schema costs from `src/cost-data.ts` and `console/docs/proof-agent-ux/tasks.json`
  (measured 2026-12-16 with `gpt-tokenizer r50k_base@4.1.2`), and the hard-query
  reference from `console/docs/tool-discovery.md` and
  `console/docs/proof-agent-ux/eval.json` (2026-12-17). The `#kalkulator` section
  renders lazily with localized copy in all six languages; `console/tests/site-calculator-data.test.ts`
  checks the numbers, arithmetic and rendered interaction.
- Every other string, command and link: `src/content.ts`. Change it first.
- Console hero capture: `public/images/hero/console-overview-<lang>.png` (EN,
  PL, DE, ES, FR, UK) are 2880×1800 PNGs of console 0.1.72 (378 tools in 52
  groups), captured by `npm run capture:hero` (`scripts/capture-hero.mjs`) from
  the built console at 1440×900 with `deviceScaleFactor: 2`, in the phosphor
  theme, with demo data and no instance token, each in its own interface
  language. The script writes checksums, bytes, dimensions and facts to
  `src/hero.generated.json`. `scripts/responsive-images.mjs` writes each
  language's WebP steps (640, 1280) and AVIF steps (640, 960, 1280, 1920)
  during the build into `public/images/resp/`; there is no shared fallback.
  `Hero` renders only the active language's set as `srcset` + `sizes`, the
  preload is swapped by the Worker and `applyMeta`, and `scripts/postbuild.mjs`
  drops the PNGs from `dist`. Alt text and captions live under `shots.overview`
  in the locale files, `scripts/copy-images.mjs` keeps the six PNGs, and
  `scripts/og-image.mjs` builds the sharing card from the English capture.
- Console gallery: `node scripts/capture-console-gallery.mjs` builds the console
  client once, starts `console/server.ts` locally in demo mode, signs in once and
  captures all 8 themes × 3 routes (Przegląd, Koszty, Dziennik) at 1440×900 with
  `deviceScaleFactor: 2` in all six console languages (`pl`, `en`, `de`, `es`,
  `fr`, `uk`), plus the seven new console views (`quality`, `learning`,
  `search`, `feedback`, `feedbackReview`, `discovery` and `deliveries`) in the
  default phosphor theme and all six languages: 186 captures and 372 WebP files
  at 640 and 1280.
  The discovery captures open the real `?view=discovery` route from
  `GET /api/discovery` and check the local server card, catalog and feedback
  probes. The deliveries captures seed the `webhooks.json` and
  `webhook-deliveries.json` files under `events/` in the temporary
  `AGENT_ENV_HOME`, open the real `?view=deliveries` route from
  `GET /api/events/deliveries` and check the
  summary (4 attempts, 2 delivered, 2 failed), the three `byResult` rows, the
  four table rows, the `msg_replay_…` replay row with `replay: true`, and that
  no URL, secret, header or content marker is rendered. The learning captures use a temporary
  `usage-learning.json` seed with transitions, hint statistics and failure
  counters, and scroll to the live server section so the R70 next-tool hint and
  R74 failed-calls sections are visible in the 1440×900 viewport. The search
  captures fill the query field with a localized example and wait for real
  scored hits from the live catalog. The quality captures show the refreshed R87
  console quality view with nine measurement sets through `control12`, the blind
  baseline vs after-fix panel and the combined row. The feedback captures seed
  `feedback.jsonl` in the temporary `AGENT_ENV_HOME` with ten reports across all
  seven protocol types, open the real `?view=feedback` route backed by
  `GET /api/feedback` (R85/R90/R95) and apply the active `type=bug` and
  `range=week` filters through the UI selects; the script checks the URL, the
  selected values, the three filtered rows, the localized labels and the API
  counters and response. The feedback-review captures (R117/R126) use the
  `type=bug` filter with `range=all` and the four seeded bug reports across the
  `new`, `reviewed` and `quarantined` review statuses (2 new, 1 reviewed,
  1 quarantined) with one `suspicious` entry; they check the three localized
  status labels, the review actions, the status counts from `statusCounts`
  before the status filter (also under an active status filter and on an empty
  filtered result), the single `aria-live` region, the quarantine confirmation
  dialog (open, focus on confirm, Escape and focus return in the Polish
  variant), and that no agent/session/reviewer identifiers, extra fields,
  `_meta` values or untrusted envelope text reach the DOM. Each shot checks
  that the rendered console really uses that language: the `html lang`, the
  localized navigation, route heading, table headers and live section headings
  must match the console locale catalogue. A missing language catalogue, a missing translation or a
  failed shot stops the script with a non-zero exit before anything is written,
  with no fallback to Polish. The script writes content-addressed files to
  `public/images/gallery/<sha256-prefix>/<lang>-<theme>-<route>-<width>.webp`,
  the canonical manifest `src/console-gallery.generated.json` (every entry has
  `lang`, `theme`, `route`, source SHA-256, 640/1280 sizes and `alt` in its own
  language; the 42 new views live in `newViews` beside the 144 theme shots) and
  one lazy slice per language
  `src/console-gallery-data/gallery-<lang>.json`. `ConsoleGallery` imports only
  the slice for the current site language; there is no language switch in the
  gallery and no fallback to another language. Only the selected theme and
  route image for that language is mounted, inside one fixed 16:10 frame, with
  `loading="lazy"`; the caption is an `aria-live` region. Below it, a **New
  views** group shows the seven new views for the current language as lazy 16:10
  tiles with localized titles and descriptions and 640/1280 `srcset`. Its six
  language labels, descriptions and caption templates live in
  `console.gallery` of `src/i18n/copy/lazy-*.ts`.
- `scripts/check-images.mjs` runs at the end of `bun run build` and in
  `.github/workflows/site-images.yml`: it reads every `/images/...` literal in
  `dist`, every `file:` in `src/content.ts`, the canonical
  `src/console-gallery.generated.json` and each
  `src/console-gallery-data/gallery-*.json` slice, then fails when a language,
  slice, file, checksum, size, capture pair, new view or localized alt text is
  missing or disagrees with the build. A missing figure or language cannot
  reach a reader. `console/tests/site-gallery-data.test.ts` checks the manifest,
  the six slices, the 372 WebP checksums, all six gallery copy blocks, the
  discovery, deliveries and feedback-review copy against the R101, R109 and
  R117 evidence, and the actual rendered gallery in six languages.
- `scripts/check-budget.mjs` measures the gallery as one page actually loads it,
  not as the whole six-language catalogue. For each language it reports: the
  initial gallery payload (selected 1280px image for the default theme and view
  plus the `Console-*.js` chunk and that language's `gallery-<lang>-*.js`
  slice; image bytes plus gzip JS, limit 150 kB); the largest 1280px image a
  theme switch can request (limit 250 kB); and the lazy set of 31 shots × 2
  widths (62 files per language: 24 theme shots plus the 7 new views, because
  each new view adds its own 640w and 1280w pair to each language; the
  original 1.8 MB limit, kept per language). To keep that limit with the extra
  pairs, `capture-console-gallery.mjs` encodes every gallery WebP at quality 32
  instead of 42; the budget was not raised. One page loads only its own
  language slice and selected image; the other five languages and the 372-file
  catalogue are never charged to that page, and the total catalogue is printed
  only as information.
- Version drift: `bun run check:repo` compares `src/facts.ts` and
  `src/product.ts` with `console/package.json` and the registry, prints what
  moved and exits 0. `.github/workflows/site-version.yml` runs it on every push
  to main as a warning; `bun run check:facts` is still the blocking check.
  `scripts/product-version.mjs` writes `src/product.ts` from
  `console/package.json` at build time when the repository is next to the site,
  and the footer shows both numbers.
- Structured data (JSON-LD): `src/i18n/seo.ts` is the single typed module
  (`StructuredDataEntry` and the four document types). It builds
  `SoftwareApplication` (localized name and description,
  `applicationCategory: DeveloperApplication`, `operatingSystem: Cloud`,
  `softwareVersion` from `PRODUCT.version` generated from `console/package.json`,
  localized canonical `url`, `license: MIT`, `sameAs` and `codeRepository` with
  the GitHub repository, `inLanguage`), `FAQPage` (the 10 visible questions and
  answers from the current language copy, never another language, `inLanguage`),
  `BreadcrumbList` (localized home and FAQ labels with canonical URLs) and
  `WebSite` (localized name, description, canonical `url`, `inLanguage`). There
  is no `offers` field because `#pricing` measures token costs only, says it has
  no dollar prices and shows no free monetary plan or currency.
  `bun scripts/generate-structured-data.ts` snapshots all six languages into the
  typed `src/i18n/structured-data.generated.ts` (run it after changing FAQ, meta
  copy or the product version). A Vite plugin injects the English snapshot into
  `<head>` at build/dev time, `src/worker/index.ts` replaces all four scripts for
  each `?lang=` SSR response, and `src/i18n/index.tsx` keeps them in sync in the
  browser. `console/tests/site-structured-data.test.ts` (part of `console`
  `npm test`) parses every script with `JSON.parse`, checks the types and fields,
  compares every FAQ question and answer with the language copy and checks the
  version against `console/package.json`, `src/product.ts` and `src/facts.ts`;
  changing FAQ text fails the test until the snapshot is rebuilt. `index.html`
  has no hand-written JSON-LD or version literal.
- Lighthouse: `lighthouserc.json` sets the budget (Performance 95,
  Accessibility 100, Best practices 100, SEO 100) for the home page, all six
  language pages (`?lang=pl`, `de`, `es`, `fr`, `uk`) and the 404 page, three
  runs per URL with median aggregation. `.github/workflows/lighthouse.yml` runs
  it against the live URL on every push to main and by hand. The site is
  deployed outside GitHub Actions, so the run after a push measures the
  deployment that is live at that moment.
- Quality section: `#quality` (`src/sections/Accuracy.tsx`; old `#accuracy` stays
  as an anchor alias; charts `src/components/charts/AccuracyChart.tsx` and
  `src/components/charts/Control12Chart.tsx`) shows `tool_search` on nine frozen
  measurement sets (`control4`–`control12`, 575 queries). The main chart and
  table show only the blind first-run baseline of each set: 0.433, 0.571, 0.733,
  0.933, 0.917, 0.900, 0.571, 0.743 and 0.583. `control12` (72 queries) is shown
  separately as blind baseline 0.583 / 0.722 / 0.641, no-tool 12/12, and after-fix
  rerun 1.000 / 1.000 / 1.000, no-tool 12/12; the copy says the first run is the
  baseline and the after-fix values are regression reruns. The informational
  combined box adds all 12 sets (755 queries): 0.987 / 0.999 / 0.992, no-tool
  97/97, current after-fix metrics including tuning sets `control1`–`control3`.
  `scripts/check-facts.mjs` regenerates `src/accuracy-data.ts` from
  `console/docs/agent-ux.md`, `console/docs/proof-agent-ux/eval.md`, `control.json`,
  `control12.json`, `control12.md` and the frozen query files. Its shared strict
  validator `scripts/lib/control12-validation.mjs` checks types, ranges, checksum,
  no-tool bounds, docs values, after-fix values and combined totals.
  `console/tests/site-accuracy-data.test.ts` guards all values, negative validator
  cases and the six language copies. Proof captures live in
  `console/docs/proof/accuracy-{pl,en}-{1440,390}.png`. The `#learning` section also
  has seven short capability cards in six languages (no new counts): agent
  feedback and the feedback console view, large results, events for the agent
  (`events/list`, `events/poll`, `events/stream`, `notifications/events/end` and
  R97 `notifications/events/list_changed`), signed webhooks with log and replay
  (R94/R97, off by default with `AGENT_ENV_EVENTS_WEBHOOK_ENABLED=1`,
  `events/deliveries`, `events/replay`, Standard Webhooks `webhook-signature`),
  `/server-card` with `/.well-known/ai-catalog.json`, and `skills/list`,
  `skills/get` (only `promoted` skills) with `resources/read`. Facts and numbers
  come from `console/docs/feedback.md`, `large-results.md`, `events.md` and
  `console/CHANGELOG.md`; `console/tests/site-accuracy-data.test.ts` checks the
  markers in all six language copies.
- Start section: `#start` (`src/sections/Start.tsx`) is a lazy chunk on `src/start-data.ts` with three short steps (add the server with the `mcp:call` scope, choose `?profile=gateway` or switch to `coding`/`full`, check `tools/list`) and copyable host configs for Claude Code (`.mcp.json`), Cursor (`.cursor/mcp.json`), VS Code (`.mcp.json`) and Codex (`~/.codex/config.toml`), copied byte-for-byte from `console/docs/hosts/*.md` with `AENV_TOKEN` placeholders only and no token values. Each `CopyButton` is keyboard reachable, names its block and announces the copied state through `aria-live`; each code block is a focusable `role="region"` with a localized label and `overflow-x: auto`. `console/tests/site-start-data.test.ts` checks the snippets against the host docs, all six language copies, the rendered markup, the copy action and focus; `qa-r105.mjs` checks   the same in the browser at 1440 and 390 px. The section also carries one OAuth 2.1 login card (R113) in six languages: RFC 7591 DCR at `POST /oauth/register` and Client ID Metadata Documents (CIMD), the server checks and blocks (HTTPS only, no redirects, public addresses only, DNS pinning, document schema, public client only, generic errors, cache), the discovery flag `client_id_metadata_document_supported: true`, and the exact environment variables and defaults from `console/docs/operator-runbook.md` and `console/docs/hosts/README.md`, rendered from `src/oauth-data.ts`. `console/tests/site-start-data.test.ts` checks the facts against the docs and server source, the six language copies and the rendered card. The nav link is present in all six base catalogues, and the `layouts.ts` tells were shortened to keep the initial main JS under its 100 kB gzip budget after adding one nav item.
- Usage-learning section: `#learning` (`src/sections/Learning.tsx`, chart
  `src/components/charts/LearningChart.tsx`) follows `#accuracy` as a lazy
  chunk and shows the R54 local usage-learning simulation: first-result
  accuracy across ten 20-query chunks (20% -> 90%), 78.5% overall against 0%
  without usage data, and no drop on `control1`–`control8` or the hard set.
  The section states plainly that this is a simulation on a local synthetic
  stream, not live user traffic. `scripts/check-facts.mjs` validates the stream
  shape, every chunk value, the overall and baseline totals, the no-drop check
  and the documented pin limit and decay half-life against
  `console/docs/proof-agent-ux/usage-learning.json`,
  `console/docs/proof-agent-ux/usage-learning.md` and
  `console/docs/usage-learning.md`, then regenerates `src/learning-data.ts`;
  `console/tests/site-learning-data.test.ts` guards the generated values and the
  six language copies. Proof captures live in
  `console/docs/proof/learning-{pl,en}-{1440,390}.png`.
  The same section carries the R63 second stage, **Next-tool hint**: two bars
  compare wrong next steps 278 -> 39, with 86.0% fewer wrong next steps and
  34.8% fewer net task tokens, the same simulation marker and one sentence on
  the hint rule (after a successful call, up to 2 likely next tools when the
  leading pair has at least 5 observations and a 1.5x lead). Chart:
  `src/components/charts/NextStepHintChart.tsx`. `scripts/check-facts.mjs`
  validates that stage against `console/docs/proof-agent-ux/next-step.json`
  and `next-step.md`, checks its arithmetic and chunk sums, and emits
  `NEXT_STEP_HINT` in `src/learning-data.ts`; the test also guards the hint
  data and the six language copies. The four proof captures above were
  refreshed with the subblock in place.
  The section also carries the R69 failure-learning stage, **Learning from
  failed calls**: two bars compare failed calls 297 -> 200, with 32.7% fewer
  failed calls and 54.0% fewer net task tokens, the same simulation marker and
  one sentence on the rule (an unknown tool name gets up to 2 close catalog
  names; a validation error names the field to fix). Chart:
  `src/components/charts/FailureLearningChart.tsx`. `scripts/check-facts.mjs`
  validates the R69 report against
  `console/docs/proof-agent-ux/failure-learning.json` and `failure-learning.md`
  (task split, failed-call/token/time arithmetic, hint and 10% misleading
  thresholds, control-set no-drop and Markdown rows) and emits
  `FAILURE_LEARNING` in `src/learning-data.ts`; the test also guards the
  failure-learning data and the six language copies. The four proof captures
  above were refreshed again with this subblock in place.
- Sections: `src/sections/`. Page: `src/pages/Home.tsx`.
- Shared components: `src/components/`.

## Worker

`src/worker/index.ts` serves the static assets and answers `GET /api/health`
with `{ ok: true }`. Everything else under `/api/` gets a JSON 404.

## Deploy with Freebuff Sites

`deploy.json` already points at the build output. After `bun run build`, deploy
it with the `sites_deploy` tool from this directory.
