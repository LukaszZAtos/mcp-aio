# Release note — mcp-aio 0.1.76

Date: 2026-12-31. Status: **release materials prepared, not published** — no
`npm publish`, no GitHub release and no tag were created; publishing is an
owner decision.

## Highlights

- **Per-key hard cost limit (R591)**: every tool call checks the key budget (calls, tokens, USD) in the current UTC policy period; `enforce` mode blocks over-limit calls with HTTP 429, `TOKEN_BUDGET_EXCEEDED`, `Retry-After`, a message naming the limiting dimension and renewal timestamp, and `_meta.tokenBudget`. Keys without a budget pass as before and other keys stay available. One `callId` per request prevents double charging of failed or partially measured calls; renewal follows the policy period start, not key creation. Costs and Access show retro-terminal per-key usage bars with limit, remaining amount, renewal date and warning threshold plus recent rejections from config audit; non-admins get 403 and no panel. Every budget change and rejection is recorded in `config-audit` with author, date and resulting policy. 32 new keys in six languages (9,082 keys, 0 gaps), Polish plural forms and NBSP. Tests: `console/tests/r591-key-cost-limit.test.ts` (plan 169 commands); proof: `console/docs/proof/R591-key-cost-limit.md`.
- **SEP-2792 localized tool, prompt and resource descriptions (R588)**: the MCP server localizes tool, prompt and resource `title` and `description` for the first supported language in the client preference (`params._meta["io.modelcontextprotocol/acceptLanguage"]`, HTTP `Accept-Language` fallback) among `en`, `pl`, `de`, `es`, `fr`, `uk`, and reports the language actually sent in `result._meta["io.modelcontextprotocol/contentLanguage"]`. Unknown languages, missing preferences and no match fall back to English; names, URIs, schemas and enum values never change. The catalogue covers 399 tools, 5 prompts (with argument descriptions), 41 resources and 8 templates with 0 gaps in six languages. `MCP_USER_LANGUAGE` now defaults to on (`off` keeps old behavior); the Access view adds a compact retro-terminal preview with detected browser language, language selector, sample tools and agent JSON view. Tests: `console/tests/r588-tool-language.test.ts`; screenshots: `console/docs/proof/r588-tool-language-{pl,en,de}.png`; proof: `console/docs/proof/R588-audit.md`.
- **Compact site header with More dropdown (R586)**: the product-page header now uses a narrower 1280 px row with at most five inline section links beside the logo, tighter gaps and 13 px monospace labels. The remaining nine sections move into a localized "More" dropdown (`Więcej`, `More`, `Mehr`, `Más`, `Plus`, `Ще`) with `aria-expanded`/`aria-controls`, ArrowDown opening and focusing the first link, Escape returning focus to the button, outside-click close and active-section highlighting; the narrow-screen hamburger menu is unchanged. The header has no horizontal scroll at 1280, 1366, 1440, 1536 and 1920 px in all six languages, and `SECTION_IDS` plus the section list/order are unchanged. Tests: `console/tests/r586-header-nav.test.ts`; proof: `console/docs/proof/R586-audit.md` with PL and DE screenshots at 1536 px.
- **Tool definition hash gate (R589)**: the approval gate now hashes the complete tool definition (name, description, title, input/output schema, annotations) with the same key-order/whitespace-insensitive SHA-256 in the server and the console. A call whose definition hash differs from the approved hash is rejected fail-closed with a readable mismatch reason (both hashes and changed fields) and a `call_blocked` entry in config audit; unchanged tools pass without a prompt and limits/tool count are unchanged. The console approval panel shows the short hash with the full hash in the tooltip, changed-field chips, poisoning scan result, surface-pin result and the description diff; approving a changed description needs an explicit confirmation checkbox (server also requires `confirm: true` or `confirmHash`). 13 new keys in six languages (9,050 keys, 0 gaps). Tests: `console/tests/r589-tool-definition-hash.test.ts`; proof: `console/docs/proof/R589-gate-audit.md` (PL/EN/DE screenshots).
- **Default budget policy in the Access view (R587)**: the new-key form in Access shows the active default policy (limits and period) with a link to the Costs view, a `Use default budget` checkbox checked by default, and its own budget fields (period, calls, tokens, USD, warning %, mode) when unchecked. Checked posts no own budget and the key receives the default policy; unchecked sends `useDefaultBudget:false` and sends a custom budget only when at least one limit is filled. The minted-key banner names the budget the key received and its source (default, own or none), and a compact retro-terminal panel lists policy changes from config audit with date, author and resulting policy; non-admins do not see the history. 36 new keys in six languages (9,029 keys, 0 gaps), Polish typography/NBSP and plural forms. Tests: `console/tests/r586-access-default-budget.test.ts`; proof: `console/docs/proof/R587-budget-audit.md`.
- **Public demo metadata diff preview (R585)**: the product page `#demo` gate panel now shows a field-level metadata diff before approval: field name, value before and value after for every changed definition field (`description`, `annotations`, `inputSchema` for `memory_list`; `title`/`outputSchema` when changed), long values wrapped in a compact monospace list, and a localized counter with Polish plural forms (`1 zmienione pole`, `2 zmienione pola`, `5 zmienionych pól`). The gate status is computed from the diff (`gateFromDiff`), not from a whole response; clean tools show an empty-diff state. The dry-run envelope carries the same `diff`. No network, account, storage or new dependency; copy in six languages. Tests: `console/tests/r585-demo-metadata-diff.test.ts`; docs: `console/docs/public-demo.md`.
- **Public site demo of dry-run and description/metadata gate (R584)**: the product page `#demo` section lets a visitor pick a tool, edit JSON arguments, see schema validation, run a dry-run preview (`executed: false`, no network, no cost, no side effects) and read the R581/R582 gate result: changed fields (`description`, `annotations`, `inputSchema`), definition hash, metadata scan findings and a simulated approval button that unblocks the changed definition only in the current tab. Works without an account; copy in English, Polish, German, Spanish, French and Ukrainian with Polish typography and number inflection. Tests: `console/tests/r584-public-demo.test.ts`; docs: `console/docs/public-demo.md`.
- **Header-keyed metering and export (R583)**: every call is attributed to `Mcp-Method`/`Mcp-Name` with body fallback and a separate header/body mismatch counter; existing token budgets add bounded `byMethod`/`byName` buckets without changing limits or blocking; `GET /api/metering/headers` (and `/api/mcp/headers/metering`) exports filtered JSON/CSV with row limit and export version `1`; Costs view adds Method/Tool name columns, filters, exports, mismatch indicator and Polish plural forms; 29 new keys (8,993 keys, 0 gaps). Tests: `console/tests/r583-header-metering.test.ts`.
- **MCP conformance A-F score (R582)**: deterministic score from the pinned conformance summary (suite 0.2.0, SHA-256 `4c126d…e1b6`): current grade **A / 99.7**; named weights (50/25/15/10), grade thresholds (A >= 95 ... F < 60) and baseline penalties in code; every gap carries requirement, code location and action; CLI/JSON, `GET /api/conformance/score` and Quality view panel; no CI job (D15 open). Tests: `console/tests/r582-conformance-score.test.ts`.
- **Tool metadata poisoning scan (R582)**: bounded scan of description/title/annotations/schema metadata for hidden chars, prompt injection/obfuscation and title/description/annotation contradictions, with field-level findings in the gate UI (`data-gate-metadata-scan`) and metering (trace meta, structured log, `/api/observability/tools`); advisory only, no new blocking outside the existing gate; 0 suspicious on the 399-tool baseline. Tests: `console/tests/r582-metadata-scan.test.ts`.
- **Tool definition gate v2 (R581)**: `MCP_TOOL_GATE_METADATA=on` (default off) covers description, title, annotations and input/output schemas with a canonical digest; any field change blocks with `changedFields` until approval; legacy description hashes migrate once and idempotently without blocking startup; flag off is unchanged. Tests: `console/tests/r581-gate-metadata.test.ts`.
- **Default per-key budget policy (R581)**: new keys receive a hard-cutoff default budget (`day`, 1,000 calls, 1,000,000 tokens, USD 10, warning 80%, enforce) unless they opt out (`budget: null` or `useDefaultBudget: false`); admins can read/change/disable/restore it via `/api/token-budgets/defaults`; existing keys are unchanged; visible in `/api/token-budgets`, `keyCostLimits`, `_meta.tokenBudget` and the Costs `Default key budget` panel. Tests: `console/tests/r581-default-budget-policy.test.ts`.
- **Queue R590-R592**: updated after R589 in `console/docs/research/round43-task-queue.md` (R581-R589 delivered: R586 compact header fix, R587 Access budget, R588 tool description languages follow-up, R589 tool definition hash gate; next R590 header metering follow-up, R592 context pack in token limit, R593 token savings and quality measurement).
- **2027-03-30 readiness research (R580)**: fresh 2026-12-30 sources in `console/docs/research/round43-2026-12-30.md`, the compliance plan in `docs/architecture/SPEC-2027-03-30-READINESS.md`, and the selected R581-R586 queue in `console/docs/research/round43-task-queue.md`. All six named SEPs are still open/unmerged; SEP-3498, SEP-2792 and SEP-3371 are on the 2027-03-30 targeted list (soft freeze 2027-01-15, SDK beta 2027-02-13, hard freeze 2027-02-28). SEP-2792 stays opt-in behind `MCP_USER_LANGUAGE=on`; no draft SEP is implemented and no code, version or dependency changed in R580.
- **osiris next-round brief history**: `osiris_round_results` in `brief` mode
  now saves each round as `osiris-round-brief-R<round>.json`, updates
  `osiris-round-brief.json` and writes `osiris-round-brief-index.json`
  (`mcp.osiris-round-brief-index/v1`). Every brief includes a comparison with
  the previous round: new items (`added`), disappeared items (`removed`),
  changed items with `changed_fields`/`before`/`after`, and
  `unchanged_count`. History keeps the newest 20 round files and removes older
  files; the 50-item, 4 MiB, schema, loopback and no-secret rules stay.
- **Audit console history in six languages**: `GET /api/audit/osiris-round-brief-history`
  serves the validated index; the Audit view renders history rows with
  added/removed/changed counts and latest comparison details in en/pl/de/es/fr/uk
  (8,993 console keys, 0 gaps, Polish diacritics checked). SSR tests cover the
  history component in all six languages plus empty and error states.
- **Bug fixes and consistency**: context-cost constants and the live-prefix
  table are derived from measured `tasks.json` data; tool snapshot, surface
  pin, capability map, host schema scan, profile cost, eval and site data were
  refreshed; stale version/count expectations in tests were aligned.
- **Vite 8.4 compatibility**: the root Vite config keeps React/motion/icon packages in a client `vendor` chunk so the built HTML retains its 6 `modulepreload` links (and the Worker stays single-file for Sites upload).
- **Root dependencies**: R578 safe patch/minor updates `lucide-react 1.97.0`,
  `@cloudflare/workers-types 5.20261227.1`, `@types/react 19.3.4`,
  `@vitejs/plugin-react 6.4.0` and `vite 8.4.6`; R579 major reviews landed
  `hono 5.0.7` (Worker `/api/health`, pages and 404 smoke test pass),
  `motion 15.0.4` (root typecheck, build and site render tests pass) and
  `typescript 7.1.2` (root `tsconfig.json` migrated to relative `paths` without
  `baseUrl`; typecheck, build and site smoke pass). `bun run security:audit`
  is green (0 advisories).
- **Root audit gate**: the root site runs `bun run security:audit`
  (`scripts/root-audit.mjs`, wrapping `bun audit --json`) in CI after
  `bun install --frozen-lockfile`.

## R580 owner decisions still open

- **Publish 0.1.76**: release materials are prepared, but no `npm publish`, tag or GitHub release was made. Publishing remains an owner decision.
- **Retire D15 or add a conformance CI job**: the official audit stays a pinned/manual summary; R582 added the deterministic A-F scorecard without a CI job. An informational or blocking job needs an owner decision.
- **SEP-2792 default**: R588 enables language negotiation by default on explicit owner request (`MCP_USER_LANGUAGE=on`, `off` keeps old behavior); remaining Final-only semantics (`400 HeaderMismatch`, cache-key rules) stay unimplemented until SEP-2792 is Final/merged.
- **R590-R592 queue**: the next rounds are in `console/docs/research/round43-task-queue.md`; R581-R589 are delivered (R586 compact header fix, R587 Access budget, R588 SEP-2792 localized descriptions, R589 tool definition hash gate) and the queue continues with R590 (header metering follow-up), R591 delivered per-key hard cost limit; the queue continues with R592 (context pack in token limit) and R593 (token savings and quality measurement).

## Larger update left with risk note and plan

| Package | Current | Available | Why not now |
| --- | --- | --- | --- |
| `@cloudflare/vite-plugin` | 1.72.4 | 2.2.3 | R579 tried it: Vite build fails in the plugin config hook because v2 no longer reads `wrangler.jsonc` and requires `cloudflare.config.ts` (`npx cf migrate --wrangler-config wrangler.jsonc`). Plan for a dedicated migration round: run the migration, verify `vite dev` (workerd), build output, Worker assets/routes and Freebuff Sites deploy manifest, then update. |

## Upgrade notes

- Existing `osiris-round-brief.json` files remain valid: a brief without
  `comparison` reads as `comparison: null`; the next save creates the history
  index and versioned file.
- Version stays `0.1.76` in root `package.json`, `console/package.json`,
  `console/package-lock.json`, runtime fallbacks, README badge and site facts.
  The standalone `agent-env-mcp-server` package keeps its separate `0.2.0`
  identity.
