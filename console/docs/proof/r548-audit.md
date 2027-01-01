# R548 audit — SEP-2792 user language behind flag, 2027-03-30 watchlist refresh

Date: 2026-12-27. Base: `main` after R547 (`6cf31af6`). Version stays `0.1.75`;
no `npm publish`, tag or force push.

## 1. SEP-2792 per-request user language preference (flag `MCP_USER_LANGUAGE`)

Flag: `MCP_USER_LANGUAGE` accepts `off`/`on` (`on`, `1` or `true` enables it);
default is off. With the flag off the request path is the old one: `?lang=`
then `Accept-Language` for the existing console helper, English default, no new
metadata/header, no localized tool text and no trace language fields.

With the flag on, each `/mcp` request resolves:

1. `params._meta["io.modelcontextprotocol/acceptLanguage"]` (for a batch, the
   first message that carries it), then
2. HTTP `Accept-Language` as fallback, then
3. default `en`.

The value is parsed with the Accept-Language grammar: comma-separated ranges,
`q` weights, `q=0` excluded, primary-subtag matching for `pl-PL`/`de-AT`/`uk-UA`
and `*` wildcard; the six supported languages are `en`, `pl`, `de`, `es`, `fr`,
`uk`. An unknown language selects `en` and logs one structured warning
(`Unknown user language "<requested>"; using "en".`, method `mcp`) without
failing the request.

Changes:

- `console/agent-env-mcp-server/src/lib/user-language.ts` (new): flag helpers,
  Accept-Language matching, metadata extraction, localization lookup,
  `withContentLanguage`, trace fields. `user-language-catalog.ts` (new, marked
  `// i18n-data:`) holds the six-language human-facing string data, keeping the
  server source sweep (no Polish diacritics outside language data) green.
- `console/agent-env-mcp-server/src/lib/request-storage.ts`,
  `request-lang.ts`: request-scoped `userLanguage` storage and helpers
  (`runWithUserLanguage`, `currentUserLanguage`, `activeUserLanguage`).
- `console/agent-env-mcp-server/src/config.ts`: `mcpUserLanguage` from
  `MCP_USER_LANGUAGE` (off/on, default off).
- `console/agent-env-mcp-server/src/runtime.ts`: `McpRequestState.userLanguage`,
  nested context in `runWithMcpRequestState`, language fields on the four early
  refusal trace records (token budget, rate limit, loop guard, agent limit).
- `console/agent-env-mcp-server/src/lib/tracing.ts`: `tools/call` and
  `tools/list` results get `_meta["io.modelcontextprotocol/contentLanguage"]`
  when the flag is on; call and `tools/list` trace events get `meta.language`,
  `meta.languageSource` and `meta.languageRequested`.
- `console/agent-env-mcp-server/src/lib/result.ts`, `capabilities.ts`: shared
  error `message`/`hint` text and `capability_lookup` status labels/no-match
  hint are localized only when the flag context is active; tool names,
  descriptions, schemas and error codes stay unchanged.
- `console/server.ts`: resolves language per `/mcp` request from metadata,
  failed to header then default; logs unknown-language warnings; sets HTTP
  `Content-Language` and `Vary: Accept-Language` only when the flag is on.
- `console/src/types.ts`, `console/src/views/ReflectionsTracesView.tsx`: trace
  `meta` type and a language badge (`[data-trace-language]`) with the new
  `trace.language` key in six console languages.
- New console locale keys: `trace.language` (`scripts/i18n-base.json`,
  `scripts/i18n-{de,es,fr,uk}/part-r548-user-language.json`, regenerated
  locales).
- Docs: `console/docs/user-language.md` (new), `console/docs/tool-observability.md`,
  `console/docs/README.md`, `console/CHANGELOG.md`, root site copy in six
  languages (`src/i18n/copy/lazy-{en,pl,de,es,fr,uk}.ts`; PL escaped `\uXXXX`,
  apostrophes `’`).

Tests:

- `npx tsx tests/user-language.test.ts`: pass — `ALL USER LANGUAGE TESTS PASSED`
  (weighted matching, `q=0`, wildcard, subtags, metadata/header precedence,
  default `en`, unknown warning, flag-off no-op, localized error/hints in
  pl/de/uk, `contentLanguage`, trace fields).
- `npx tsx tests/user-language-http.test.ts`: pass — `ALL USER LANGUAGE HTTP
  TESTS PASSED` (real server with flag on/off: pl/de/uk requests, no-language
  request, header fallback, metadata precedence, unknown language `pt-BR` →
  `en` plus warning log, `Content-Language`/`Vary` and result
  `contentLanguage`, trace `meta.language`, `capability_lookup` status labels,
  identical `tools/list` schemas between flag off/on and languages).
- `npx tsx tests/test-plan.test.ts`: 8/8 pass; plan now lists 93 commands and
  both new suites run in shard 4.
- Existing regression suites: see the full `npm test` row in section 3.

## 2. MCP 2027-03-30 watchlist refresh (no draft implementation)

Updated `console/docs/spec-2027-03-30.md` with a 2026-12-27 read from the
GitHub API (`modelcontextprotocol/modelcontextprotocol`). None of the six SEPs
is merged; the released spec stays `2026-07-28`, soft freeze `2027-01-15`,
target release `2027-03-30`.

| SEP | Status (date) | Effect for us on 2027-03-30 | Not before Final |
| --- | --- | --- | --- |
| SEP-3498 | Accepted (poll 2026-12-11); PR open, updated 2026-12-23 | Data model/transport split; if merged, re-run the pre-review impact map and wire tests | No SDK type, wire, payload or session-state change |
| SEP-3371 | Accepted (2026-11-28); PR open, updated 2026-12-23 | SDK extension points; no wire change or server behavior | No wire/SDK/conformance-gate change (#632 not in 0.2.0) |
| SEP-2792 | Accepted (2026-10-17); PR open, updated 2026-12-24 | Opt-in subset shipped in R548 behind `MCP_USER_LANGUAGE=on`; ready for host demand if merged | No `HeaderMismatch -32020` rejection, no cache-key change, no full tool-description/elicitation/progress catalogue; flag stays off by default |
| SEP-3543 | Accepted; PR open, updated 2026-12-25 | Governance/CNA only; no protocol or server change | No CVE process, gate or workflow change |
| SEP-3676 | In review; opened 2026-12-21, updated 2026-12-26 | Would replace `content`/`structuredContent` with `result`/`resultSchema` and require `outputSchema`; audit only if merged | No result-shape change, no mandatory `outputSchema`, no tool/schema change |
| SEP-2598 | In review; opened 2026-04-17, updated 2026-12-11 | Pluggable transports and Tier 1 SDK interface built on SEP-3498/SEP-3371; no impact on stdio + Streamable HTTP unless SEP-3498 lands | No custom transport, no relaxed JSON-RPC wire, no SDK interface |

Also updated the reminders, draft-state paragraph, D24 (resolved as opt-in
flag-gated adoption in R548), item 6 and item 10 of “What needs work”, and the
links.

## 3. Local gates

| Gate | Result |
| --- | --- |
| Console `tsc --noEmit` (`npm run lint`) | exit 0 |
| Full console `npm test` | exit 0; `console shard passed: 93 command(s) in 526s` (first run failed only the server-source Polish sweep; fixed by moving translation data to `user-language-catalog.ts` with the `i18n-data` marker, then full pass) |
| `npm run i18n:gate` | OK (126 UI files + server files, 109 allowlisted texts, 4 allowlisted paths) |
| `npm run security:scan` | exit 0, `high=0 medium=124 files=512 sourceLines=270597 packages=391 surfacePin=match surfaceManifest=match` |
| `npm run verify:generated` | PASS 22/22 artifacts fresh |
| Root `npm run typecheck` | exit 0 |
| Root `npm run check:facts` | match: 0.1.75, 400 tools in 53 groups, 20 hosts, 88 test suites, 7 client profiles |
| `agent-env-mcp-server/scripts/verify-docs.mjs` | exit 0 |
| `node scripts/build-id.mjs --write/--check` | written `3d6837a7c73bce8b` before captures, then refreshed after the rebase and hero captures to `fc5e66f69f797643`; check matches |
| `node scripts/chunk-report.mjs --check-budget` | 53/53 pass; `call-health` 138,661 B ≤ 139,799 B; `reflections` 144,630 B ≤ 150,363 B |
| `git diff --check` | clean |
| Hero captures / `check-screenshots` | refreshed after the code commit; see section 4 |
| Root `npm run build` | exit 0, `check-budget: within budget` (after hero refresh) |

## 4. Hero captures

After the rebased code commit `851fa8a4`, `scripts/capture-hero.mjs` rebuilt the six
localized overview captures from the real console
(`public/images/hero/console-overview-{en,pl,de,es,fr,uk}.png`,
`src/hero.generated.json`, shots from `0703bc301d77`), and `check-screenshots`
and the root build passed. The capture helpers (Chromium headless shell and
local fontconfig) are sandbox tools, not repository files. The follow-up hero commit
also carries the refreshed `src/build-id.ts` (`fc5e66f69f797643`).

## 5. CI after push

- Run `52171281595` on `65b5e91d`: 39 of 40 check runs passed (including the
  console suites 1/4..4/4, `Console chunk budget`, `Documentation claims`,
  `Dependency and surface scan`, `Root site browser E2E`, `Console container
  image`, `Operator console (typecheck and gates)`, the Node versions and the
  other gates). `Root site` was still in progress after 12 minutes with its
  checkout step hung in "Fetching the repository" (the same GitHub checkout
  stall seen in R547); it had no timeout and the job had not run any project
  step.
- Second run on `af00faca`: 39 of 40 checks passed; `Console widths (2/4)`
  hung in its checkout step for more than 11 minutes without running a project
  step (the same GitHub runner stall). Another docs commit on `main` starts a
  fresh CI run; its result is in the R548 report.

## 6. Blockers and follow-ups

- No blockers.
- SEP-2792 is not Final/merged; the flag stays off by default. The rest of the
  SEP (HeaderMismatch rejection, cache keys, full translation catalogues)
  waits for Final.
- Proposal for R549: expand the localized human-facing catalog only after
  SEP-2792 merges or a host asks, and add a watchlist re-check on 2027-01-08
  for the six SEPs above (especially SEP-3498 and SEP-3676).
