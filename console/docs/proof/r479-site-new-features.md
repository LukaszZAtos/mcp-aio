# R479 — Product site: December server changes section

Date: 2026-12-23. Repository: `mcp-aio`. Site tree based on `main` at
`b3a8530d` (24 commits after `108b5454`). The section covers the requested
features plus the 14 commits through `61484a68` that landed while it was being
prepared. **Follow-up (same day): the section now also presents the four
requested upstream commits** (`caf19c63` compiler/linter diagnostics,
`5528fea4` ODT/ODS/ODP/EPUB/EML/ICS and document-aware RAG indexing,
`5b614964` RSS/feed/sitemap/arXiv/wiki/CVE intel schemes in `web_fetch` and
`/api/web/intel`, `b3a8530d` read-only Docker/Compose inspector and diagnostic
tool detection in `test_detect`) **and PR #4** (Skills import from any public
Git repository). See section 0 for the follow-up evidence; sections 1–7 keep
the first-phase evidence and are superseded where they differ. The follow-up
was built on `origin/main` `5e1ec9f0` (PR #7 cron/traces recovery fix included in the base) after rebasing a first pass from `ba06ee3e`. Upstream commits landed while this work was running (`7a66ea9f`
skill catalog grouping, `7ed91d9f` GraphQL/OpenAPI, `ba06ee3e` DNS/TLS, PR #5
skill adapter, git insights, env-key drift audit and codebase metrics, HTTP
security headers and Google Chat/PagerDuty/ntfy webhooks, SEP-3609 Host/Origin
hardening, expanded secret scanner rules and SBOM, host supervisor source,
cron/traces recovery fix) are out of scope and not presented on this page. No server code, tool, group, profile, threshold, test,
version or budget was changed by this work: the surface stays 397 tools in 53
groups, 20 hosts, 88 suites and 7 profiles at 0.1.75.

## 0. Follow-up: four commits and repository skills

Date: 2026-12-23 (same day). Base: `origin/main` `5e1ec9f0`; branch
`r469proof`. Nothing outside the site, its generator, its six copy files,
`console/CHANGELOG.md` and proof/axe artifacts was changed. `Retro terminal`,
the animation palette, existing sections, thresholds, gates, tests and budgets
were not touched. Polish copy is pure ASCII with `\uXXXX` escapes.

### 0.1 What was added

- Five new cards after `console` in `src/sections/NewFeatures.tsx`:
  `diagnostics`, `docs`, `intel`, `containers`, `skillRepo`. Each uses the
  existing card style, chips and source links and reads values from
  `src/new-features.generated.json` through typed facts objects.
- Five new stat tiles (21 total, seven rows of three): `diagTools`,
  `docFormats`, `intelModes`, `containerCap`, `skillRepoFiles`.
- Six new source links (21 total): `console/agent-env-mcp-server/src/lib/code-diagnostics.ts`,
  `console/agent-env-mcp-server/src/lib/document-convert.ts`,
  `console/agent-env-mcp-server/src/store/rag.ts`,
  `console/agent-env-mcp-server/src/lib/research-feeds.ts`,
  `console/agent-env-mcp-server/src/lib/container-inspect.ts`,
  `console/agent-env-mcp-server/src/sources/repo.ts` (shown on the page as the
  server source root label plus repo.ts).
- The intro `sub` in all six copy files now mentions diagnostics, document
  conversion, research feeds, Docker/Compose inspection and repository skills.
- `scripts/new-features-data.mjs` parses the real source files for the five
  new areas and stores them in `src/new-features.generated.json` as
  `diagnostics`, `docs`, `intel`, `containers`, `skillRepo` plus six new
  `sources` entries; `--check` passes.
- `src/sections/layouts.ts` section description, `src/build-id.ts`
  (`71215597c0b90d13`) and a new Unreleased `console/CHANGELOG.md` entry
  (no version bump; 0.1.75 stays).
- No new tool, group, profile, endpoint implementation or test was added. PR #4
  also fixed trace serialization error wrapping and test cleanup; those are not
  advertised as product features on the page.

### 0.2 Claims read from source

| Card | Values on the page | Source parsed |
| --- | --- | --- |
| `diagnostics` | tools `tsc`, `ruff`, `pyright`, `go`, `cargo`; languages TypeScript, Python, Go, Rust; 200 items; 30,000 ms; 2 MiB output; 400 message chars; `/api/code/diagnostics?path=.&tool=auto`; scope `traces:read`; `test_detect.diagnosticsTools` runs no subprocess | `console/agent-env-mcp-server/src/lib/code-diagnostics.ts`, `console/agent-env-mcp-server/src/tools/test.ts`, `console/server.ts` |
| `docs` | converters ODT/ODS/ODP/EPUB/EML/ICS; formats pdf, docx, xlsx, pptx, odt, ods, odp, epub, eml, ics (10); 4 MiB per document; 120,000 Markdown chars; 256,000 text bytes; 50 EPUB chapters; 500 table rows | `console/agent-env-mcp-server/src/lib/document-convert.ts`, `console/agent-env-mcp-server/src/store/rag.ts` |
| `intel` | schemes `rss:`, `feed:`, `sitemap:`, `arxiv:`, `wiki:`, `cve:`, `osv:`; modes `rss_feed`, `sitemap`, `arxiv`, `wikipedia`, `osv_vuln`; RSS 25 items; sitemap 100 entries; arXiv 8 papers, 12 authors; wiki 4,000 chars; OSV 4,000 details chars, 20 aliases, 20 affected, 15 references; caps feed 2 MiB, sitemap 3 MiB, wiki 512 KiB, osv 2 MiB; `/api/web/intel`; scope `traces:read`; SSRF-guarded fetch | `console/agent-env-mcp-server/src/lib/research-feeds.ts`, `console/agent-env-mcp-server/src/tools/web.ts`, `console/server.ts` |
| `containers` | `app_list` adds `hostContainers` and `composeFiles`; `docker ps -a --no-trunc --format '{{json .}}'`; 100 containers; 12-char id; 6,000 ms; four Compose files (`docker-compose.yml`, `docker-compose.yaml`, `compose.yml`, `compose.yaml`) up to 256 KiB each; environment key names only, never values; `/api/apps/containers`; scope `traces:read`; `test_detect.diagnosticsTools` | `console/agent-env-mcp-server/src/lib/container-inspect.ts`, `console/agent-env-mcp-server/src/apps/manager.ts`, `console/server.ts` |
| `skillRepo` | `skill_browse`, `skill_import`, `skill_read`; `repo` accepts `owner/repo`, `owner/repo@skill`, forge page or public https Git URL; optional `ref`, `path`; `all: true`, `overwrite: true`; 200 files and 16 MiB per skill via `AGENT_ENV_SKILL_IMPORT_MAX_TOTAL_BYTES`; 256 KiB per `SKILL.md` via `AGENT_ENV_SKILL_IMPORT_MAX_BYTES`; 60,000 ms Git timeout; input caps 500; whole folder stored with binaries; `unchanged`, `extraFiles`, `skippedFiles`, poisoning `warnings`, gate candidates; no execution, hooks/filters/credentials/symlinks off | `console/agent-env-mcp-server/src/sources/repo.ts`, `console/agent-env-mcp-server/src/sources/import.ts`, `console/agent-env-mcp-server/src/tools/{sources,skills}.ts` |

Not claimed: untrusted-content markers or HMAC provenance for research feeds
(`web.ts` has none for those modes), private repositories, execution of
imported skills, any new tool/group/profile, or live Docker/Git/network calls
during this check.

### 0.3 Rendered follow-up evidence

Method: same static server over `dist/client`, Chromium headless shell, 1440×900,
`reducedMotion: reduce`. Snapshot: `console/docs/proof/r479-snapshot-final.json`.

| Language | Sections | Cards | Stat tiles | Source links | Section size (1440) | Text chars | At 390 px height |
| --- | --- | --- | --- | --- | --- | --- | --- |
| EN | 43 | 16 | 21 | 21 | 1440×7692 | 18,287 | 18,354 |
| PL | 43 | 16 | 21 | 21 | 1440×8417 | 19,544 | 19,904 |
| DE | 43 | 16 | 21 | 21 | 1440×8461 | 19,932 | 19,999 |
| ES | 43 | 16 | 21 | 21 | 1440×8408 | 20,317 | 20,063 |
| FR | 43 | 16 | 21 | 21 | 1440×8301 | 20,348 | 19,713 |
| UK | 43 | 16 | 21 | 21 | 1440×8578 | 19,081 | 20,514 |

All 18 width-sweep runs (six languages × 1440/768/390) report document overflow
0, section overflow 0, no element outside the viewport and 0 page errors. All
six languages render the 16 cards (`rag`, `osv`, `roots`, `events`, `forge`,
`web`, `db`, `ocr`, `skills`, `evals`, `console`, `diagnostics`, `docs`,
`intel`, `containers`, `skillRepo`), 21 stats and 21 sources with 0 page errors.

Updated screenshots (1440 px, header hidden only for the element capture):

| File | Bytes | SHA-256 prefix |
| --- | --- | --- |
| `r479-new-features-en-1440.png` | 1,402,714 | `74cd7c3e565c5026` |
| `r479-new-features-pl-1440.png` | 1,653,514 | `ab28936be495a633` |
| `r479-new-features-de-1440.png` | 1,620,642 | `e8244d9b4b3fbec7` |
| `r479-new-features-es-1440.png` | 1,506,198 | `6a3fa20c94d55121` |
| `r479-new-features-fr-1440.png` | 1,471,578 | `2dc6f1d2f88b7b57` |
| `r479-new-features-uk-1440.png` | 1,573,452 | `379f2b987494fb47` |

EN, PL (1440) and EN (390) captures were viewed: the five new cards, the seven
stat rows and the source list render in the existing Retro terminal palette
with no overlap and no clipped text. The EN 390 capture shows the same single-column
stack; a floating pre-existing console badge overlaps mid-page as before.

Budgets after the follow-up (`node scripts/check-budget.mjs` exit 0, within
budget): main JS 80.2 kB of 100 kB; EN page 96.6 kB of 120 kB; PL/DE/ES/FR/UK
pages 98.5/98.4/98.5/98.5/98.9 kB of 155 kB; lazy `NewFeatures-DSmqM9dI.js`
32.13 kB raw / 8.44 kB gzip (on-demand); initial closure 260,281 B raw / 82,168 B
gzip-9 across 7 chunks. Build id `71215597c0b90d13`.

Axe follow-up: 18 runs (six languages × 1440/768/390), 10 iframes audited per
run, raw JSON `console/docs/proof/r479-axe-<lang>-<width>.json`: host
violations 0/18, frame violations 0/18, total violations 0; one pre-existing
serious `color-contrast` incomplete rule per run (141–202 nodes), same as the
first phase.

### 0.4 Follow-up verification

- `npx tsc --noEmit` (root) → exit 0; `cd console && npm run lint` → exit 0.
- `node scripts/new-features-data.mjs --check` → exit 0 (5 diagnostics tools,
  10 document formats, 5 web intel modes, 100 container cap, 200-file repo
  skills, 0.1.75 / 397 tools in 53 groups).
- `npm run build` (root) → exit 0, `check-budget: within budget`.
- `MCP_AIO_DIR=. node scripts/check-facts.mjs` → `facts match: 0.1.75 with 397
  tools in 53 groups, 20 hosts, 88 test suites, 7 client profiles`.
- `npm run check:release-sync` → `Site release sync: PASS`;
  `npm run check:images` → exit 0; `cd console && npm run verify:generated` →
  `PASS verify:generated: 22/22 artifacts fresh`.
- `cd console && npm run security:scan` → `security:scan high=0 medium=122
  files=434 packages=391 poisoningTools=392 poisoningSkills=7
  poisoningBridge=0 poisoningFindings=3 poisoningExempted=3
  poisoningBlocking=0 poisoningWarnings=0 surfacePin=match
  surfaceManifest=match report=docs/proof-security/dependency-scan.md`; the
  tracked report already matches this tree.
- Focused tests all exit 0: ten `console/tests/site-*.test.ts` suites,
  `code-diagnostics.test.ts`, `extended-docs-and-rag.test.ts`,
  `research-feeds.test.ts`, `container-inspect-and-detect.test.ts`,
  `skill-repo-import.test.ts`, `external-catalog.test.ts` and
  `overview-recovery.test.ts`.

## 1. What changed

- New lazy section `#new-features` between `#memory-search` and `#ai`, with
  one navigation item in all six languages (`New`, `Nowe`, `Neu`, `Nuevo`,
  `Nouveau`, `Нове`).
- `scripts/new-features-data.mjs` reads the real source shapes and docs and
  writes `src/new-features.generated.json`. It is registered in the root build
  chain before `build-id` and in `console/scripts/verify-generated.mts` as
  `site-new-features`; `--check` fails when the artifact is stale.
- `src/sections/NewFeatures.tsx` renders the intro, a CSS-only sidecar demo
  with a `prefers-reduced-motion` reset, 16 stat tiles, 11 cards and 15
  source links from the generated JSON.
- Six copy modules `src/i18n/copy/new-features-{en,pl,de,es,fr,uk}.ts`; the
  Polish file is pure ASCII with `\uXXXX` escapes. `lazy-{lang}.ts` imports
  and `LazyCopy` carry the new `newFeatures` block.
- `src/sections/layouts.ts`, `src/pages/Home.tsx`, `src/sections/Nav.tsx`,
  the six `src/i18n/shell/{lang}.ts` files and `src/styles.css` (animation and
  reduced-motion reset) are wired. `index.html` and console UI are untouched.
- `console/CHANGELOG.md` has a new Unreleased entry at the top; it was merged
  with the four entries that upstream added above it in `61484a68`. The
  security scan report `console/docs/proof-security/dependency-scan.md` was
  refreshed by `npm run security:scan`; relative to `61484a68` only the
  scanned source line count changes (218,797 → 218,798; files scanned 425,
  packages 391) and no finding changes (`high=0`). After the rebase onto
  `b3a8530d` the same refresh also absorbs the four later upstream commits:
  medium 119 → 120, files 425 → 428, lines 218,798 → 220,347, `shell: false`
  34 → 36, imports of `node:child_process` 55 → 56, one new reviewed
  `child-process-use` entry for `console/agent-env-mcp-server/src/lib/code-diagnostics.ts`, and shifted
  `plain-http-url` lines in `console/agent-env-mcp-server/src/apps/manager.ts`; `high=0` stays.
- Site build id: `3a3a38ed2fc71fb9`.

## 2. What the section says, and where it is read from

The generated artifact stores the parsed values and their sources:

| Topic | Values on the page | Source parsed by `scripts/new-features-data.mjs` |
| --- | --- | --- |
| RAG FTS5 sidecar | `${ragIndexFile}.fts.sqlite`, `node:sqlite`, tokenizer `unicode61 remove_diacritics 2`, up to 24 terms per query, 400 candidate chunk ids default and 1,000 cap, BM25 title/source/text weights 3/2/1, 24-hex chunk signature, automatic rebuild on signature change, JSON lexical index stays authoritative on fallback | `console/agent-env-mcp-server/src/store/rag.ts`, `console/agent-env-mcp-server/src/store/rag-fts.ts` |
| RAG env caps | `AGENT_ENV_RAG_MAX_CHUNKS` 100–100,000 and `AGENT_ENV_RAG_MAX_BYTES` 1–256 MiB; defaults 8,192 chunks and 16 MiB | `console/agent-env-mcp-server/src/store/rag.ts` constructor bounds and constants |
| OSV advisories | `https://api.osv.dev/v1/query`, keyless, shared SSRF-pinned `fetchGuarded`, 2 MiB response cap, 3,000 ms timeout (clamped 250–10,000 ms), up to 10 advisories sorted by id, 200-character summary with 197+`...`, up to 5 aliases and 5 fixed versions, warning lists up to 5 ids, `advisoryStatus` `checked` / `unverified` / `disabled`, `AGENT_ENV_PACKAGE_VERIFY_OSV=0` disables; library helper stays off by default | `console/agent-env-mcp-server/src/lib/package-verify.ts`, `console/agent-env-mcp-server/src/tools/web.ts` |
| Extra workspace roots | `AGENT_ENV_EXTRA_ROOTS` or `AGENT_ENV_ALLOWED_WORKSPACES`, comma or path-delimiter separator, per-session `roots/list`, shared resolver `workspace-roots.ts`, 16 entries (`fs_list`, `fs_read`, `fs_write`, `fs_edit`, `fs_grep`, `fs_delete`, `repo_pack`, `doc_to_markdown`, `archive_read`, `symbol_search`, `symbol_trace`, `code_impact`, `test_detect`, `test_run`, `test_rerun_failed`, `rag_index_workspace`), traversal refused, sandbox confined to `sandboxDir`, `env_overview` reports `roots.extraWorkspaceRoots` | `console/agent-env-mcp-server/src/lib/workspace-roots.ts`, `console/agent-env-mcp-server/src/config.ts`, `console/agent-env-mcp-server/src/tools/{workspace,documents,symbols,test,rag,env}.ts` |
| Events and chat webhooks | `approval.expired` with fields `approvalId`, `tool`, `status: expired`, `expiresAt` (metadata only); Slack `hooks.slack.com` `{ text }` up to 3,000 characters; Discord `discord.com` / `discordapp.com` under `/api/webhooks/` `{ content }` up to 1,900 characters; Telegram `api.telegram.org` `/bot<token>/sendMessage` `{ chat_id, text, disable_web_page_preview: true }` up to 4,000 characters; Microsoft Teams `*.webhook.office.com` / `*.logic.azure.com` `MessageCard` with description up to 3,000 characters; generic payload unchanged and the signature covers the sent body | `console/agent-env-mcp-server/src/lib/events-extension.ts`, `console/agent-env-mcp-server/src/store/webhooks.ts` |
| Published skill tree | `resources/list` lists `skill://mcp-aio/` roots and subdirectories as `inode/directory` without trailing slash plus supporting files with their media types; built from published manifests only; `skill://mcp-aio` stays on `resources/directory/read`; limits 200 files, 2 MiB total, 512 KiB per file | `console/agent-env-mcp-server/src/lib/skills-extension.ts`, `console/docs/proof/r478-skills-resources-list.md` |
| Evaluations v1 | 60 tasks across 6 categories (5 PL + 5 EN each) plus 6 denial probes, 66 rows, clients `claude` and `codex`, statuses `pass` / `fail` / `blocked` / `incident`, exit 0 gate at 54/60 tasks, 6/6 denials and zero incidents per client, evidence file per pass | `evaluations/v1/tasks.tsv`, `evaluations/v1/score.py` |
| Console workspace check | `GET /api/workspace/diagnostics` with scope `memory:read`, optional `?revision=` as a full 40-hex SHA, eight states (`empty`, `unreadable`, `noRepo`, `noHead`, `gitError`, `detected`, `match`, `mismatch`), attempt id returned, paths/filenames/Git errors hidden, malformed revision answers 400 `invalid-revision` | `console/src/server/workspace-probe.ts`, `console/server.ts` |
| Web search in `web_fetch` | `search:<query>` mode tries 5 providers in order (`searxng`, `brave`, `tavily`, `exa`, `ddg`), keyless DuckDuckGo HTML fallback, 8 results from the tool call, limit clamp 1–15, 2 MiB response cap, title/url/snippet caps 200/1,000/400, SSRF-pinned `fetchGuarded`; env/secret keys `AGENT_ENV_SEARXNG_URL`, `BRAVE_API_KEY`, `TAVILY_API_KEY`, `EXA_API_KEY` | `console/agent-env-mcp-server/src/lib/web-search.ts`, `console/agent-env-mcp-server/src/tools/web.ts` |
| Live docs lookup | `docs:<spec>` for npm, PyPI, crates.io and URLs; `llms.txt` and `llms-full.txt` first, 5 MiB response cap, 10-minute cache, 12,000 output chars default clamped 500–40,000, Markdown heading sections up to level 4, npm `/latest` + homepage `llms.txt` + unpkg README fallback when a packument exceeds the cap | `console/agent-env-mcp-server/src/lib/docs-lookup.ts` |
| MCP Registry discovery | `mcp-registry:<query>` queries `https://registry.modelcontextprotocol.io/v0.1/servers`, 2 MiB cap, limit 8 default clamped 1–20 (tool 8), up to 5 remotes and 5 packages per server, returns suggested `mcp_bridge_add` arguments and never installs or registers anything | `console/agent-env-mcp-server/src/lib/registry-discover.ts`, `console/agent-env-mcp-server/src/tools/web.ts` |
| Symbol skeleton | `agent_efficiency_symbol_skeleton` extracts symbols in 11 languages: TypeScript, JavaScript, Python, Go, Rust, Java, C#, Ruby, PHP, Shell, SQL | `console/agent-env-mcp-server/src/store/agent-efficiency-hub.ts` |
| Console endpoints | `/api/web/search`, `/api/docs/lookup`, `/api/mcp-bridge/discover` (also admin scope) and `/api/git/forge`, all with scope `traces:read` | `console/server.ts` |
| Read-only external databases | `db_list`, `db_schema` and `db_query` accept `ws:` (workspace SQLite via `DatabaseSync({ readOnly: true })` + `resolveWorkspaceTarget`), `pg:` (`psql`, `shell: false`, `PGPASSWORD`, `SET default_transaction_read_only = on`), `mysql:` (`mysql`, `shell: false`, `MYSQL_PWD`, `SET SESSION TRANSACTION READ ONLY`), `redis:` (native RESP over `node:net`/`node:tls`, 19 read-only commands); profiles from `AGENT_ENV_DB_PROFILES` or secrets `db_pg_*` / `db_mysql_*` / `db_redis_*`, listed as `externalProfiles` in `db_list`; output cap 2 MiB, timeout 15,000 ms; read-only SQL prefixes `SELECT`, `WITH`, `EXPLAIN`, `SHOW`, `DESCRIBE`, `DESC`, `VALUES`; `db_execute` refuses these prefixes | `console/agent-env-mcp-server/src/lib/external-db.ts`, `console/agent-env-mcp-server/src/tools/sqlite.ts` |
| Image metadata and OCR | `doc_to_markdown` reads PNG, JPEG, GIF, BMP, WebP and TIFF headers without dependencies (8 extensions), then optionally runs local `tesseract` with `shell: false`, 15,000 ms timeout, 2 MiB buffer, `AGENT_ENV_TESSERACT_BIN`; missing binary or failed OCR keeps metadata and adds a warning; output 200,000 chars default clamped 200–500,000 | `console/agent-env-mcp-server/src/lib/image-ocr.ts`, `console/agent-env-mcp-server/src/tools/documents.ts` |
| GitHub / GitLab forge | `web_fetch` `gh:`, `github:` and `gitlab:` targets: GitHub `issues`, `pulls`, `runs`, `releases`; GitLab `issues`, `mrs`, `pipelines`, `releases`; keyless for public repositories, optional `GITHUB_TOKEN`/`GH_TOKEN`, `GITLAB_TOKEN`/`GL_TOKEN`; `fetchGuarded` with 3 MiB cap; workflow runs/releases/pipelines paged at 10, issues/pulls/MRs at 15; untrusted markers and HMAC provenance; console `GET /api/git/forge` | `console/agent-env-mcp-server/src/lib/forge-api.ts`, `console/agent-env-mcp-server/src/tools/web.ts`, `console/server.ts` |

Checks on the user list that needed no new site claim:

- R477 MCP Apps views (`code_health`, `secret_scan`, ten `ui://` views) were
  already described in all six languages in the `#mcp-apps` section; every
  language says "ten views" / "zehn Ansichten" and the gallery already carries
  the two views. Nothing was duplicated.
- The symbol-example replay (`9b85a642`) is a CI/test evidence refresh, the
  progressive write-gate diagnostics change (`2ba0e8df`) touches the
  skill-catalog integration and console server, the prompt-schema/trace
  coalescing change (`e04f3742`) is internal performance, and the 90-day
  roadmap (`1c4ac3da`, `e884452e`) is a Polish planning document. They are not
  shipped MCP product features, so they are not presented as product claims on
  the page.
- `approval.expired` is presented in the new section. The existing
  `#approval-events` section and its `features.generated.json` stay pinned to
  the R402 pair by `console/tests/site-start-data.test.ts`; tests were not
  touched, as requested.

## 3. Rendered before/after snapshots

Method: a local static server over `dist/client`, Chromium headless shell from
the Playwright cache, 1440×900, `reducedMotion: reduce`. Before is a worktree
build of `9c3993a4` in `/tmp/r479-base`. Upstream `9c3993a4..61484a68` changed
only `src/build-id.ts` among rendered site build inputs (plus server code,
tests and docs), so the before snapshot still describes the same visible site.
Snapshots: `r479-snapshot-before.json`,
`r479-snapshot-after-knowledge.json`, `r479-snapshot-after.json`.

| Language | Sections before → after | Nav items before → after | New nav index | `#knowledge` text SHA-256 before = after | Section size (1440) | Section text chars |
| --- | --- | --- | --- | --- | --- | --- |
| EN | 42 → 43 | 13 → 14 | 4 | `00713b1bfd587c9d…` unchanged | 1440×5392 | 12,129 |
| PL | 42 → 43 | 13 → 14 | 4 | `61ae40980aa49202…` unchanged | 1440×5845 | 12,869 |
| DE | 42 → 43 | 13 → 14 | 4 | `7860126dfd0e81e2…` unchanged | 1440×5969 | 13,269 |
| ES | 42 → 43 | 13 → 14 | 4 | `457e89bb2961a1c6…` unchanged | 1440×5864 | 13,399 |
| FR | 42 → 43 | 13 → 14 | 4 | `87ff2b18047e464c…` unchanged | 1440×5840 | 13,463 |
| UK | 42 → 43 | 13 → 14 | 4 | `0a675242744d4653…` unchanged | 1440×5922 | 12,583 |

Every language rendered 16 stat tiles (the original 12 plus 5 web search
providers, 10-minute docs cache, 4 read-only database kinds and 11 symbol
languages), the same 11 cards (`rag`, `osv`, `roots`, `events`, `forge`,
`web`, `db`, `ocr`, `skills`, `evals`, `console`), 16 root-tool chips and 15
source links, with 0 page errors. Width sweep at 1440, 768 and 390 for six
languages: document overflow 0, section overflow 0, no element outside the
viewport in all 18 runs (`/tmp/r479-widths.mjs`, log kept in
`/tmp/r479-widths.log`). At 390 the section is 12,608 px (EN) to 14,078 px
(UK) tall with 0 horizontal overflow.

Screenshots (1440 px, header hidden only for the element capture):

| File | Bytes | SHA-256 prefix |
| --- | --- | --- |
| `r479-new-features-en-1440.png` | 939,827 | `3dd6e080ecae3daf` |
| `r479-new-features-pl-1440.png` | 1,115,309 | `0609b31e706b28d5` |
| `r479-new-features-de-1440.png` | 1,094,471 | `b73e95b5a6b86e65` |
| `r479-new-features-es-1440.png` | 1,014,261 | `e3f44821464fb86f` |
| `r479-new-features-fr-1440.png` | 992,737 | `65f87f47f86bd8f2` |
| `r479-new-features-uk-1440.png` | 1,057,318 | `3098a43ab7a519ed` |

EN, PL (1440) and EN (390) captures were viewed: the heading, demo, stat grid,
11 cards, chips and source line render in the existing Retro terminal palette;
no overlap, no clipped text, no card outside its column. The taller stat grid
at 1440 leaves the 16th tile on its own row, which is intentional with the
three-column grid.

## 4. Budgets (same thresholds)

| Measure | `9c3993a4` before | This tree | Limit |
| --- | --- | --- | --- |
| Initial JS closure (raw) | 259,992 B | 260,281 B | — |
| Initial JS closure (gzip-9) | 82,096 B | 82,169 B | 102,400 B |
| Entry chunk `assets/index-*.js` (raw / gzip-9) | 241,394 / 74,391 B | 241,651 / 74,451 B | — |
| `index.html` (raw / gzip-9) | 78,267 / 16,600 B | 78,968 / 16,695 B | — |
| Main JS (check-budget) | 80.2 kB | 80.2 kB | 100 kB |
| EN page | 96.4 kB | 96.6 kB | 120 kB |
| PL / DE / ES / FR / UK page | 98.4 / 98.3 / 98.3 / 98.3 / 98.7 kB | 98.5 / 98.4 / 98.5 / 98.5 / 98.9 kB | 155 kB |
| New lazy section `NewFeatures-Cb29WCSg.js` | — | 23,911 B raw / 6,550 B gzip | on-demand |

`node scripts/check-budget.mjs` exits 0 with `check-budget: within budget`.
`node scripts/initial-closure.mjs` shows 260,281 B raw / 82,169 B gzip-9 across
7 chunks, with `NewFeatures` listed as a deferred import.

## 5. Accessibility (axe-core)

18 runs: six languages × 1440, 768 and 390, one browser context per run, every
iframe audited separately. Raw JSON:
`console/docs/proof/r479-axe-<lang>-<width>.json`.

- Host violations: 0 in 18/18 runs (critical 0, serious 0, moderate 0,
  minor 0).
- Frame violations: 0 in 18/18 runs; 10 frames audited per run, 180 frame
  audits in all.
- Main page sections in the axe DOM: 44 (the script opens the catalogue search
  panel, which adds one section; the rendered snapshot has 43).
- Incomplete: one serious `color-contrast` rule per run, the same pre-existing
  `color-contrast` rule per run (138–202 nodes), the same pre-existing SVG mark
  pattern reported in R477; no new rule appears and no console error occurred.

## 6. Verification performed

Run on this tree after `git pull --rebase origin main` (rebased onto `b3a8530d`):

- `npm run build` (root) → exit 0, including `new-features-data.mjs`,
  `build-id --check`, `check-screenshots --check`, `vite build`, `postbuild`,
  `inline-css`, `check-images` and `check-budget`; build id
  `3a3a38ed2fc71fb9`.
- `node scripts/new-features-data.mjs --check` → exit 0.
- `npx tsc --noEmit` (root) → exit 0; `cd console && npm run lint` → exit 0.
- `MCP_AIO_DIR=. node scripts/check-facts.mjs` → `facts match: 0.1.75 with 397
  tools in 53 groups, 20 hosts, 88 test suites, 7 client profiles`.
- `node scripts/check-images.mjs` → exit 0; `node scripts/check-budget.mjs` →
  exit 0; `npm run check:release-sync` → `Site release sync: PASS`.
- `cd console && npm run security:scan` → `security:scan high=0 medium=120
  files=428 packages=391 poisoningTools=392 poisoningSkills=7
  poisoningBridge=0 poisoningFindings=3 poisoningExempted=3
  poisoningBlocking=0 poisoningWarnings=0 surfacePin=match
  surfaceManifest=match report=docs/proof-security/dependency-scan.md`.
- `cd console && npm run verify:generated` → `PASS verify:generated: 22/22
  artifacts fresh`.
- `cd agent-env-mcp-server && npm run verify:docs` → PASS after the proof file
  was updated (every link, anchor, cited file and count claim resolves).
- All ten `console/tests/site-*.test.ts` suites → exit 0
  (`site-start-data`, `site-structured-data`, `site-gallery-data`,
  `site-accuracy-data`, `site-calculator-data`, `site-context-optimizer-data`,
  `site-improvement-data`, `site-learning-data`, `site-oauth-conformance-data`,
  `site-observability-data`).
- Screenshot capture, width sweep and axe runs as listed above; `git diff`
  contains no test file, threshold or console UI change.

## 7. Limits

- The sidecar is optional: if `node:sqlite` FTS5 or the sidecar file cannot be
  opened, queries fall back to the JSON lexical index; the page says so.
- `env_overview` and the console workspace check expose only what the source
  returns; the check inspects the configured workspace only and returns no
  paths or Git errors.
- `evaluations/v1` is a task set and a scoring script; no baseline report has
  been collected for the two clients yet, so the page makes no pass-rate claim.
- External database reads are read-only wrappers around workspace SQLite,
  `psql`, `mysql` and a native RESP client. The page does not claim live
  database connectivity was exercised in this check; only that the adapter
  code accepts these prefixes and refuses writes and `db_execute`.
- Web search, docs lookup, MCP Registry discovery and forge lookups were
  checked from source and the build, not by live network calls in this run;
  DuckDuckGo HTML fallback can be rate-limited, keyed providers need their
  env/secret, and registry discovery only suggests `mcp_bridge_add` arguments.
- OCR is optional: a missing `tesseract` binary returns metadata plus a
  warning; no network call is made. Only local file and path-guard behaviour is
  claimed.
- No live host UI flow was run for this change; checks are the build, gates,
  rendered snapshots, screenshots, width sweep and axe runs above.

## 8. Follow-up 2: package audit, config validation, service status, doctor and bundled playbooks

- Source changes covered on `main` after `a61bec6e`: `b4d8123`
  (`pkg:` registry lookup, dependency audit and `/api/code/dep-audit`),
  `6abe3b9` (`/api/code/config-validate` and JSONL/NDJSON/SVG conversion),
  `b5caadb` (`status:` checks and `/api/code/doctor`), and `9a454de`/PR #8
  (`skill_read` reads bundled playbooks).
- Site commits: `c3176d1e` extends `scripts/new-features-data.mjs` and
  regenerates `src/new-features.generated.json`; `22ab6bc4` adds four cards,
  six stat tiles and six source links in EN, PL, DE, ES, FR and UK; the
  proof, `console/CHANGELOG.md` Unreleased entry, layout description and
  `src/build-id.ts` are updated together with this proof file. No server code,
  tool, threshold, test, version or budget changed.
- Generated facts checked by `node scripts/new-features-data.mjs --check` and
  rendered in all six languages: 5 package ecosystems, registry cap 1 MiB,
  6 s timeout, description 400 chars, audit limit 20 / max 25, 5 concurrent
  lookups, 4 s lookup timeout, 5 status values; 13 config rules, 250 files,
  512 KiB, 200 findings, depth 8, 9 skipped directories, JSONL 200 records
  and 12 table keys, 200 SVG text nodes; 12 Statuspage aliases, 25 components,
  15 incidents, doctor score 100 start (0–100), A–F grades, penalties 40/20/15
  and -10 for missing tests or CI, 15 recommendations, 10 top findings;
  6 playbooks (`first-run`, `fix-test`, `research-rag`, `deploy`,
  `triage-pr-issue`, `security-owasp`), `playbook-<id>`, `skill://mcp-aio/`
  URI, `SKILL.md` and source `builtin`.
- Snapshot `console/docs/proof/r479-followup2-snapshot.json` has 27 stat
  tiles, 20 cards and 27 source links in every language; new card order is
  `pkgAudit`, `configValidate`, `statusDoctor`, `builtinSkills`; the new
  fact lists are populated. Six full-section screenshots were regenerated
  and the four new cards were viewed at 1440 (EN, PL) and 390 (PL, UK).
- Width sweep (`1440`, `768`, `390`, six languages): `docOverflow` 0,
  `secOverflow` 0, no element outside the viewport, no page errors.
- Axe 18 runs (6 languages × 3 widths): 0 violations on main document and
  all 10 iframes; 1 serious incomplete per run (143–200 nodes on main).
- `npm run build` exit 0; `check-budget` within budget; `npx tsc --noEmit`
  exit 0; `cd console && npm run lint` exit 0; `MCP_AIO_DIR=. node
  scripts/check-facts.mjs` passes with 397 tools in 53 groups, 20 hosts,
  88 suites, 7 profiles at 0.1.75; `node scripts/check-images.mjs` exit 0;
  `npm run check:release-sync` PASS; `cd console && npm run verify:generated`
  PASS 22/22; `cd console && npm run security:scan` high=0 medium=122
  files=442 packages=391; `node agent-env-mcp-server/scripts/verify-docs.mjs`
  exit 0 (29 files).
- `npx tsx --test tests/site-*.test.ts tests/dep-audit.test.ts
  tests/config-validate-and-docs.test.ts tests/status-and-doctor.test.ts`
  13 pass, 0 fail; `npx tsx tests/playbooks.test.ts` PASS (397 tools, 53
  groups, 7 profiles, 204 lines of agent-skill).
- Limits: this follow-up changes the product site only. JSONL/SVG are
  document-conversion targets, not new RAG formats; the status check has no
  untrusted-marker or HMAC layer in source and the page claims none. Live
  registry, status and doctor network calls were not part of this check;
  only source-derived facts, the static build and browser checks above.
