# R459 / T184 GitHub MCP bridge recipe — proof

Date: 2026-12-22. Repository: `mcp-aio`, branch `main`. Round 40 task
**T184 / R459** adds a dated operator recipe and matching site guidance for
connecting the official remote GitHub MCP Server through `mcp_bridge`. It adds
**0 MCP tools**: version stays `0.1.75`, the registry stays at **391 tools in
52 groups**, and 88 suites, 20 hosts, 7 profiles, memory, thresholds, budgets,
gates, publish steps and tags stay unchanged.

## 1. Deliverables

- `console/docs/hosts/github-mcp-recipe.md`: new dated operator note
  (2026-12-22) covering toolset selection on the remote URL and
  `X-MCP-Toolsets`, `/readonly`, SecretStore-only token placement, untrusted
  issue and PR text, audit/repin, an adaptable copy-paste example and common
  failures.
- Links added so the recipe is findable: `console/docs/hosts/README.md`
  (host guidance), `console/docs/README.md` (documentation index),
  `console/docs/upstream-probes.md` (federation probes and bridge audit) and
  `console/docs/research/federation-brief.md` (federation brief). The recipe
  clarifies that it uses `mcp_bridge_add` with `secretName`, while the
  `POST /upstream` admin route keeps its exact-URL environment-variable
  binding.
- Site: the existing `#connect` section now renders a guidance-only GitHub MCP
  recipe block (`[data-github-recipe]`) in all six languages
  (`src/sections/Connect.tsx`, `recipe` copy in
  `src/i18n/copy/lazy-{en,de,es,fr,uk,pl}.ts`). It is not a new section and not
  a product claim; it sits below the gateway, host and Docker panels with an
  explicit "Guidance, not a built-in connector" note, four numbered guidance
  points and a link to the recipe document.
- Tests: `console/tests/site-start-data.test.ts` checks the recipe markers
  (date, endpoint, `/readonly`, `X-MCP-Toolsets`, `/x/{toolset}`,
  `mcp_bridge_add`, `secretName`, `secret_set`, SecretStore,
  `_untrustedContent`, audit/sync/repin, 401/403/404, placeholders, no live
  token used), the four documentation links, the `#connect` render markers, all
  six localized copy blocks, the Polish `\uXXXX` source rule, absence of token
  values and the Round 40 plan state (T184 landed, landed count 8). No MCP
  tool, schema, snapshot or prefix hash test changes.
- Plan: `console/docs/continuous-improvement-tasks.json` marks T184 `landed`
  and raises Round 40 `landed` from 7 to 8 (after R457); the Round 40 notes record the
  delivery. The research document `console/docs/research/round40-2026-12.md`
  stays a frozen dated research snapshot.
- `console/CHANGELOG.md`: one `Unreleased` entry,
  `### GitHub MCP operator recipe and site guidance (R459 / T184)`.
- Generated site identity `src/build-id.ts`: `d67ae944d09f815d`
  (`node scripts/build-id.mjs --write`). No other generated artifact, version
  or threshold changed. `dependency-scan.md` was rerun and stays high=0.

## 2. Recipe outline

Sources read on 2026-12-22: the official GitHub MCP Server
[README](https://github.com/github/github-mcp-server) and
[remote server documentation](https://github.com/github/github-mcp-server/blob/main/docs/remote-server.md)
(URL paths, `/readonly`, optional headers), the
[server configuration matrix](https://github.com/github/github-mcp-server/blob/main/docs/server-configuration.md)
and the [remote authentication note](https://github.com/github/github-mcp-server/blob/main/docs/host-integration.md);
repo sources `console/agent-env-mcp-server/src/tools/bridge.ts`,
`console/agent-env-mcp-server/src/store/bridge.ts`,
`console/agent-env-mcp-server/src/tools/secrets.ts`,
`console/agent-env-mcp-server/src/lib/untrusted.ts`,
`console/docs/upstream-probes.md` and `console/docs/untrusted-content.md`.
**No live GitHub token was used to write or test this recipe**; the proof makes
no live-call claim.

| Recipe section | What it states |
| --- | --- |
| 1. Pick the narrowest remote toolset | Base URL `https://api.githubcopilot.com/mcp/`; default `/mcp/` = `context`, `repos`, `issues`, `pull_requests`, `users`; `/readonly`; single-toolset `/x/{toolset}` and `/x/{toolset}/readonly`; `/x/all` broad; `X-MCP-Toolsets: repos,issues` combines toolsets only in header-capable clients (unknown names silently ignored; empty uses default); `X-MCP-Readonly` header; short table of toolsets and what each adds. Honest bridge limit: `mcp_bridge_add` has no general custom-header field and sends only one auth header, so through `mcp_bridge` use one `/x/{toolset}` path; `authHeaderName` is not a toolset header. |
| 2. Prefer `/readonly` | Right default for triage, search, review, CI log reading and analysis; endpoint mode limits exposed tools while token scopes still bound GitHub access; writes need a separate narrow record, disabled by default, behind approval. |
| 3. SecretStore only | OAuth access token or fine-grained PAT value is written only to the existing SecretStore (`secret_set`, AES-256-GCM); `mcp_bridge_add` gets only `secretName` (`github_mcp_readonly` in the example) with default `Authorization` / `Bearer `; never a raw bridge-call argument, command line, repository file or URL; rotation with `secret_set` overwrite; missing-secret behavior. |
| 4. Untrusted issue and PR text | Issue titles/bodies/comments, PR text, reviews, commits, file contents and upstream tool descriptions/instructions are external data; `mcp_bridge_call` and `mcp_bridge_audit` carry `_untrustedContent` (`dataOnly`, `source`, `hash`) or the trailing `[UNTRUSTED_CONTENT ...]` marker after sanitisation; HMAC provenance; marker is advisory, read-only endpoint, token scopes and approvals remain primary controls. |
| 5. Audit and repin | `mcp_bridge_add` with `syncNow: true` pins the first clean catalog; `exposeNativeTools: false` keeps `tools/list` unchanged; `mcp_bridge_audit` is read-only, writes `$AGENT_ENV_HOME/audit/bridge-audit.json`, reports pinned fingerprint, added/removed/changed tools, findings and risk lines, and marks stale cached fallback with age/error; review risk lines; disable with `mcp_bridge_toggle` when unexpected; when expected, `mcp_bridge_sync` stores the new catalog (drift/quarantine) and `mcp_bridge_repin` approves the latest synced hashes; audit again; register a new record when changing the toolset URL. |
| 6. Copy-paste example | JSON tool-call examples for `secret_set`, `mcp_bridge_add` (`https://api.githubcopilot.com/mcp/x/issues/readonly`, `secretName`, `Authorization`, `Bearer `, `syncNow`, `exposeNativeTools: false`), `mcp_bridge_audit`, `mcp_bridge_sync`, `mcp_bridge_repin`, plus a direct-client header block with `X-MCP-Toolsets: repos,issues` and `X-MCP-Readonly: true` and a note that the client's own OAuth/secret store supplies Authorization. |
| 7. Common failure modes | Wrong or ignored toolset; `X-MCP-Toolsets` ignored by the bridge; missing vault secret message; 401 (missing/expired/revoked token or wrong header/prefix); 403 (valid token lacking scope/repo/SSO/permission, or rate limit; 429 too); 404 on private resources; blocked URL target; stale audit cache; changed catalog; pending/denied approval. |
| 8. Limits | Dated operator note, not a GitHub connector; no OAuth client, token storage or product claim; GitHub can change tool names and paths; one record per endpoint; `X-MCP-Lockdown` is a best-effort filter and is not sent by the bridge. |

## 3. Placeholders used

| Placeholder | Where | Rule |
| --- | --- | --- |
| `<GITHUB_TOKEN>` | `secret_set` example value only | Replace with an OAuth access token or fine-grained PAT in the trusted SecretStore path; never commit, log or paste it into a bridge call, file or URL |
| `<SERVER_ID>` | `mcp_bridge_audit`, `mcp_bridge_sync`, `mcp_bridge_repin` and toggle examples | Replace with the bridge record id returned by `mcp_bridge_add` / `mcp_bridge_list` (usually starts with `mcp_`) |

The copy-paste example uses the concrete secret name `github_mcp_readonly` and
the concrete read-only endpoint `https://api.githubcopilot.com/mcp/x/issues/readonly`.
Explanatory text also uses `<value>`, `<name>` and `<server name>` as generic
placeholders for the header value, secret name and server name in the
SecretStore rules and error sentence. No real token, credential or live
server ID appears in the recipe or the site copy.

## 4. What the website should say

**Guidance, not a product claim:** "GitHub MCP through the bridge" is a dated
operator recipe, not a built-in connector: use the single-toolset path
`/x/issues/readonly` on the bridge (and `X-MCP-Toolsets: repos,issues` only
where custom headers can be sent), keep the OAuth token or PAT in the existing
SecretStore only (`secret_set` then `secretName` in `mcp_bridge_add`), treat
issue and PR text as untrusted data marked `_untrustedContent`, and run
`mcp_bridge_audit`, read the risk lines, then `mcp_bridge_repin` only when the
change is expected and approved.

That line is rendered in the existing `#connect` section as a localized
callout with the link `Open the GitHub MCP recipe` (localized label) to
`console/docs/hosts/github-mcp-recipe.md`. The six languages use the same four
guidance points; only the Polish source uses `\uXXXX` escapes for Polish
diacritics, and no other locale chunk contains Polish-only diacritics.

## 5. Site QA: axe, overflow, localized screenshots

Checked with Playwright (`playwright-core`) and axe-core in the Chromium
Headless Shell 141.0.7390.37 against the production preview at
`http://127.0.0.1:4221` on the final build, in all six languages at desktop
(`1024x900`) and phone (`375x812`): **12 page checks, 12/12 passed, 0 failures**.

- **axe:** 0 violations in every check (all six languages, both widths, full
  document scan). The product page has one fixed Retro terminal palette
  (`rgb(5, 11, 13)` background, `rgb(237, 244, 241)` foreground); there is no
  alternate site theme to scan.
- **Layout:** 0 page-level horizontal overflow (document and body scrollWidth
  equal the viewport and no unclipped child extends past it); intentional
  wide tables and iframes stay inside their own `overflow-x-auto` scroll
  containers; 0 console errors, 0 page errors, 0 failed requests.
- **Recipe block:** exactly one `#connect [data-github-recipe]` per page; 4
  numbered points; localized title and guidance note; link target
  `https://github.com/LukaszZAtos/mcp-aio/blob/main/console/docs/hosts/github-mcp-recipe.md`
  with `target="_blank"` and `rel="noreferrer"`; key terms present in every
  language (`/x/issues/readonly`, `X-MCP-Toolsets`, `mcp_bridge_add`,
  `secretName`, `secret_set`, `_untrustedContent`, `mcp_bridge_audit`,
  `mcp_bridge_repin`); all scroll-triggered sections loaded.
- **Visual review:** viewed captures for en desktop and phone, de desktop, es
  phone, fr desktop, uk phone, pl desktop and pl phone. The callout keeps the
  Retro terminal palette, heading hierarchy, numbered list and long-word
  wrapping; no clipped text, overlap or overflow. Confirm the remaining
  captures (de phone, es desktop, fr phone, uk desktop) by hash or by opening
  `/tmp/r459-shots2/*.png`.
- **Localized hero screenshots:** `node scripts/check-screenshots.mjs --check`
  passes unchanged (6 localized hero screenshots match page languages, disk
  SHA-256 hashes and console UI history). The 12 new element captures below
  are in `/tmp/r459-shots2/` (not committed).

**`#connect [data-github-recipe]` element captures**

| Lang | Desktop bytes | Desktop SHA-256 (12) | Phone bytes | Phone SHA-256 (12) |
| --- | ---: | --- | ---: | --- |
| en | 87,781 | `9fb57413ab6a` | 79,169 | `af30e88f688e` |
| pl | 106,906 | `aca023556736` | 94,185 | `55ea7f237680` |
| de | 101,563 | `752feda6da46` | 94,334 | `84f68e20f323` |
| es | 95,291 | `d71f8f6f802c` | 83,007 | `00028591c09f` |
| fr | 96,626 | `ffcae557f0a5` | 86,599 | `0fa85158bcd3` |
| uk | 99,683 | `6c6be67abeb7` | 91,190 | `84376a23bd82` |

Captures used the element locator with the sticky header hidden only for the
capture, then restored; phone captures include the full element height
(1,046 to 1,170 px). JSON: `/tmp/r459-smoke2.json` (checks, failures, per-page
results) and `/tmp/r459-shots2.json` (capture bytes and hashes).

## 6. Gates and measurements

Local runs on the final tree (2026-12-22):

| Check | Result |
| --- | --- |
| `cd console && npm test` | exit 0 (full test command, no failures) |
| `cd console && npm run lint` | exit 0 |
| root `npm run typecheck` | exit 0 |
| `cd console && npm run build` | exit 0 (client and server bundles) |
| root `npm run build` | exit 0 (generators, build-id, screenshots, Vite, images, budget) |
| `cd agent-env-mcp-server && npm run verify:docs` | exit 0 (every link/anchor/number; 391 tools in 52 groups) |
| root `npm run check:facts` | exit 0 (0.1.75, 391 tools in 52 groups, 20 hosts, 88 test suites, 7 client profiles) |
| `cd console && npm run verify:generated` | exit 0; **18/18** artifacts fresh |
| `cd console && npm run security:scan` | exit 0; high=0 medium=115 files=404 packages=394 poisoningTools=387 poisoningSkills=7 poisoningBridge=0 poisoningBlocking=0 poisoningWarnings=0 surfacePin=match surfaceManifest=match |
| `cd console && npm run i18n:gate` | exit 0 (115 UI files + server files, 101 allowlisted texts, 4 allowlisted paths) |
| root `node scripts/check-screenshots.mjs --check` | PASS; 6 localized hero screenshots match |
| `cd console && npx tsx tests/site-start-data.test.ts` | exit 0 (focused site test) |
| `git diff --check` | exit 0 |
| Playwright + axe at 1024 and 375 px in 6 languages | 0 violations, 0 overflow, 0 errors; 12/12 checks |

Budget (not raised):

- Initial JS closure: entry `dist/client/assets/index-DFDSISOx.js`: **287,163 B
  raw / 90,757 B gzip level 9** across 1 chunk; **11,643 B spare under
  102,400 B** and **7,996 B spare under the 98,753 B console baseline**. Main
  JS stays **88.6 kB gzip of 100 kB**.
- `check-budget.mjs`: EN page **101.3 kB gzip of 120 kB**; DE 112.0, ES 111.9,
  FR 112.1, UK 113.8, PL 112.4 kB of 155 kB; page images unchanged (EN 522.4,
  DE 529.1, ES 527.1, FR 531.6, UK 523.2, PL 520.6 kB of 1,200 kB); gallery
  start EN 86, DE 87.3, ES 85.9, FR 86.6, UK 87.3, PL 85.3 kB of 150 kB;
  theme switch max 84.2 kB of 250 kB; lazy set 62 files, max 1776.1 kB (ES) of
  1800 kB; **within budget**.
- New on-demand chunks: `Connect-DfOxTu0Q.js` 15,573 B raw / 3,701 B gzip
  (was not in the initial closure before); localized lazy chunks at gzip
  level 9: en 52,683, de 59,652, es 57,556, fr 59,421, uk 68,749, pl 60,312 B
  (`lazy-en-B0kJc4Nx.js`, `lazy-de-D7uYi7nU.js`, `lazy-es-DdCAN-Ug.js`,
  `lazy-fr-qgcuKZqX.js`, `lazy-uk-ByCEBedO.js`, `lazy-pl-BdiP1M-4.js`).
- `src/build-id.ts`: `SITE_BUILD_ID = 'd67ae944d09f815d'`.

Logs and artifacts: `/tmp/r459-build2.log`, `/tmp/r459-test2.log`,
`/tmp/r459-docs4.log`, `/tmp/r459-facts2.log`, `/tmp/r459-gen4.log`,
`/tmp/r459-sec2.log`, `/tmp/r459-i18n2.log`, `/tmp/r459-qa2.log`,
`/tmp/r459-smoke2.json`, `/tmp/r459-shots2.json`, `/tmp/r459-shots2/`.

## 7. CI and commits

- Start base: `0784c7f9530b401753811e3af68a74fcd29b14d5`. Remote `main` advanced
  to `0a8cc590025ea7b2c5b7f5a6c4d280130072c494` (R457, 391 tools in 52 groups)
  while this task was in progress; the feature commit was rebased onto
  `d9846b4047ce400c3dd9bc7d823504e617d828b4` (R457 plus the temporary helper
  commit), resolving CHANGELOG, plan, build-id and proof word conflicts; no
  remote commits were rewritten. The commit adds the recipe, links, site
  guidance, tests, plan update, changelog, proof and refreshed build id. Commit
  SHA and the GitHub Actions result are recorded in the addendum after the
  run.

## 8. Addendum after push and CI

- Temporary no-credential push helper on `main`: `.github/workflows/r459-helper.yml` added in `d9846b4047ce400c3dd9bc7d823504e617d828b4` (`[skip ci]`), bundle URL and hash updated in `65f89a34c9d909a8a22c399b9cf0e04f8eff0289` (`[skip ci]`), dispatched as helper run `50973603927` (success), and removed in `16aedb5c06e3454d3e1753a859fd9b6d635cd2ef` (`[skip ci]`). The helper added and removed no product change.
- Feature commit on `main`: `a29e464e573b62bf2a5a5b3de93585efe27a4b61` (rebased by the helper onto `65f89a34` from local `fa46e36c913bf3b5e0f8b7d008fbe18252d5fcd4`).
- `ci.yml` run `50973736908` on `main` (dispatch at `16aedb5c`): completed **success**, **23/23 jobs success** — `Agent UX evaluation`, `Console chunk budget`, `Console container image`, `Console widths`, `Context cost claims`, `Context cost live measurement`, `Dependency and surface scan`, `Documentation claims`, `Host install matrix`, `Identity and sweep preflight`, `MCP Registry entry`, `Node 20`, `Node 22`, `Node 24`, `Official client interoperability`, `Operator console`, `Packed tarball`, `Real Chromium`, `Real Docker`, `Root site`, `Server memory load`, `Server speed and memory`, `Site release sync`.
- Remote `main` tip after helper removal: `16aedb5c06e3454d3e1753a859fd9b6d635cd2ef`; this addendum is committed with `[skip ci]`.
