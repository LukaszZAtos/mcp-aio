# R450 / T175 read-once and compact fs_read — proof

Date: 2026-12-22. Repository: `mcp-aio`, branch `main`, starting commit
`8d2cff19`, rebased onto upstream `3efbe6d4` (R40 site sections) before commit.
Console version stays `0.1.75`; 385 tools in 52 groups, 20 hosts, 7 profiles and
88 suites stay unchanged. Adds 0 MCP tools (schema and description change only
on the existing `fs_read`). No publish, tag, force push, deploy, gate, budget or
threshold change.

## 1. What changed

- `console/agent-env-mcp-server/src/tools/workspace.ts`:
  - `fs_read` gains two optional arguments: `sha256` (64 hex or
    `sha256:<hex>`, ≤80 chars) and `compact` (boolean, default `false`).
  - Every successful read now returns `sha256` (SHA-256 of the full UTF-8 file
    content) and `contentId` (`sha256:<hex>`); an explicit range returns the
    slice and the full-file hash. The default response keeps the full body
    with the same `scope`, `path`, `totalLines`, `startLine`, `endLine`,
    `truncated` and `content` fields.
  - With `sha256`, the server stats the file, reads the current bytes and
    hashes the full content on every call. If this session already served the
    same shape (full file, the same line range, or compact) and the mtime,
    size and SHA-256 still match, it returns `unchanged: true`,
    `bodyOmitted: true`, the same `sha256`/`contentId` and a short `message`,
    with no `content`. A compact repeat also returns the existing
    `artifactId`/`artifactUri`/`artifactRead`/`artifactGrep`.
  - A changed file (even with the same byte size and a restored mtime), a
    different range or mode, another session, or an evicted/missing cache entry
    returns a normal body with the new hash. Omitting `sha256` always returns
    the full requested body, so unchanged files remain readable in full on
    request.
  - With `compact: true`, the response keeps the first 20 and last 10 lines of
    the requested slice (the full file when no range is given), adds an
    explicit omitted-lines note, and stores the complete file (redacted with
    stored secrets) in `ArtifactSpillStore` under a deterministic owner-scoped
    artifact. The response names `artifactId`, `artifactUri`, `artifactRead`,
    `artifactGrep`, `omittedLines`, `totalBytes`, `savedChars` and
    `savedEstimatedTokens`; `artifact_read` and `artifact_grep` read/grep the
    complete original.
- `console/agent-env-mcp-server/src/store/file-read-cache.ts` (new):
  `FileReadSessionCache`, an in-memory per-session metadata cache. It stores
  only hash/mtime/size/line metadata and the last compact artifact id, never
  file bodies. Bounds: 128 sessions, 200 entries per session, LRU eviction.
  `sessionId` comes from the runtime request context, so entries do not cross
  sessions.
- `console/agent-env-mcp-server/src/store/context-guard.ts`: `fs_read` joins
  `CACHE_EXEMPT_TOOLS`, so Context Guard's 30-second generic result cache
  cannot return stale file bytes; `fs_read` uses the honest mtime + SHA-256
  guard above. Existing memory_get duplicate-read behavior is unchanged.
- `console/agent-env-mcp-server/src/runtime.ts`: create one
  `FileReadSessionCache` per store set (`UnifiedStores.fileReadCache`) and pass
  `context`, `artifacts`, `secrets` and `readCache` to
  `registerWorkspaceTools` for the existing `fs_read` registration.
- `console/agent-env-mcp-server/src/lib/tool-surface.ts`: document the new
  optional `fs_read` output fields in `SURFACE_OUTPUT_SHAPES.fs_read`
  (`content` optional for unchanged reads; `sha256`, `contentId`, `unchanged`,
  `bodyOmitted`, `message`, `compact`, `omittedLines`, `artifactId`,
  `artifactUri`, `artifactRead`, `artifactGrep`, `totalBytes`, `savedChars`,
  `savedEstimatedTokens`).
- `console/tests/large-results.test.ts`: offline HTTP tests in the existing
  suite (88 suites stay 88) cover the full read + hash, unchanged repeat with
  no body and a much smaller note, per-session isolation, same-size/mtime-
  restored file change caught by SHA-256, full read without `sha256`, compact
  head/tail preview with omitted lines, complete original read through
  `artifact_read`, needle found at line 58 through `artifact_grep`, unchanged
  compact repeat naming the same artifact, and a full request after compact
  still returning the body.
- `console/docs/large-results.md`: new “Read-once and compact fs_read (R450 /
  T175)” section with the arguments, cache and hash rules, artifact behavior,
  measured token table and proof link; R86 note updated because `fs_read`
  schema/description now changes deliberately.
- `console/CHANGELOG.md`: one R450 / T175 entry under `Unreleased`.
- `console/docs/continuous-improvement-tasks.json`: round 40 `landed` 0 → 1
  and T175 `status` planned → landed with the delivered summary; other rows
  unchanged.
- Generated re-pins (deliberate because `fs_read` schema and description
  changed):
  - `console/docs/proof-agent-ux/tools-snapshot.json`:
    `npx tsx scripts/agent-ux-snapshot.mts --write`; profile hashes now
    gateway `42a69383ec7bb00d`, minimal `eafae70d623f764e`, coding
    `74d31e62af6f7697`, orchestrator `29c99c87f5fd74e3`, research
    `f039d3002d24f897`, ops `c933b631e19cb69e`, full `deb639a7be008fb0`.
  - `console/scripts/context-cost-prefix-hashes.json`: all 7 prefix hashes
    regenerated with `npx tsx scripts/context-cost-check.mts --live
    --write-hashes`; gateway `41e0a0a4dc4879cb`, minimal `cd54b065c788a041`,
    coding `c8e528f1b1d8f695`, orchestrator `cb56af08263833b5`, research
    `0467a85b576ca480`, ops `88866905384b06c6`, full `3302340f9d534aef`.
  - `console/docs/host-schema-scan.md`: regenerated; digest
    `095270d61d17`, 382 schemas, max depth 9, max bytes 4,616 unchanged.
  - `console/docs/profile-token-cost.md` and
    `src/profile-token-cost.generated.json`: regenerated; full profile
    654,842 JSON chars / 163,711 estimated tokens, coding 72,742 / 18,186,
    orchestrator 116,674 / 29,169.
  - `console/docs/tool-discovery.md`, `console/docs/proof-agent-ux/eval.json`,
    `console/docs/proof-agent-ux/eval.md`: regenerated by
    `npx tsx scripts/agent-ux-eval.mts` (discovery full schema estimate
    133,221 → 133,418, average scenario tokens 133,233 → 133,430, ratio
    58.72x → 58.8x; all thresholds pass).
  - `README.md` profile table: coding 20,559 → 20,759, orchestrator
    32,913 → 33,113, full 187,409 → 187,609 tokens (all other profiles
    unchanged).
  - `console/scripts/context-cost-check.mts`,
    `console/docs/context-cost-model.md`: measured schema constants updated to
    coding 20,759 and full 187,609, and every recomputed USD figure refreshed;
    live prefix check passes on all 7 profiles.
  - `src/calculator-evidence.generated.ts` and
    `console/tests/site-calculator-data.test.ts`: site calculator evidence and
    pins refreshed to 133,418 / 133,430; suite count stays 88.
  - `console/docs/proof-security/dependency-scan.md`: regenerated by
    `npm run security:scan`; high stays 0 (medium 114, files 395, packages 391).
  - `console/tests/execution-security.test.ts`: the deliberate prefix-hash
    re-pin updates the R403 pin of the whole `context-cost-prefix-hashes.json`
    file to `b7ec0dad6eaaaa087e2d91d03b024ade90cd0efaf743cbd3017c4e4a78b7c033`;
    the frozen recall hash is unchanged.
  - After the rebase onto `3efbe6d4`: the R40 site context-cost section reads
    `src/profile-token-cost.generated.json` directly, so its hard-coded test
    pins in `console/tests/site-start-data.test.ts` and the stale comment in
    `src/sections/ContextCost.tsx` were refreshed to the R450 measurement (full
    163,711; coding 18,186; orchestrator 29,169; `generatedAt`
    `2026-12-21T23:45:11.629Z`; gateway 2,270 is unchanged). The current
    profile tables in `console/docs/hosts/README.md` and
    `console/docs/self-setup.md` were refreshed to the same values.
  - `src/build-id.ts` was regenerated after the rebase and the site edits:
    `69fa9c5e0799a433`.

## 2. Measured token saving (small example)

Method: one temporary offline console app (temp home, removed after the run)
with the real `/mcp?profile=full&session=r450-measure` modern `2026-07-28`
endpoint, one 120-line TypeScript fixture of 11,784 bytes, and the server's
own `measureTokens` (`gpt-tokenizer` `r50k_base@4.1.2`, measured true, not the
`ceil(chars/4)` estimate). The measured text is the actual tool-result text
block returned to the client.

| Call | Response bytes | Measured tokens | Saving vs first read |
| --- | ---: | ---: | ---: |
| First full `fs_read` | 12,616 | 2,881 | — |
| Repeat with matching `sha256` | 601 | 283 | 2,598 tokens (90.2%) |
| `compact: true` | 4,022 | 1,107 | 1,774 tokens (61.6%) |

Observed outputs: the unchanged repeat had `unchanged: true` and no
`content`; compact had `compact: true`, `omittedLines: 90` and artifact
`art_6bd6bf36028fec7f` (reads/greps in the offline test). The tokenizer is the
lightweight `r50k_base` encoding used by server traces, not `o200k_base`, and
the numbers are response tokens for this fixture, not a model bill or a
benchmark claim. Exact saving depends on file size, line lengths and host
tokenizer.

## 3. Checks observed

Focused and gate results are recorded after running them on the merged tree:

| Check | Command | Result |
| --- | --- | --- |
| Lint / typecheck | `cd console && npm run lint` | PASS (exit 0) |
| Focused large-results tests | `cd console && npx tsx tests/large-results.test.ts` | PASS (`large-results.test.ts: ok`) |
| Tool surface + host-schema pin | `cd console && npx tsx tests/tool-surface.test.ts` | PASS (385 tools, descriptions 120–350, maxParams 8, outputSchemas 194, hostSchemaDepth 9, hostSchemaMaxBytes 4616) |
| Context cost live | `cd console && npx tsx scripts/context-cost-check.mts --live` | PASS: 7 profiles byte-identical across repeat/restart, tokens match README table within 1, hashes match |
| Context cost recorded | `cd console && npx tsx scripts/context-cost-ci.mts --recorded` | PASS: 7 profile hashes/tokens, 116 USD figures, site cost data match |
| Site calculator data | `cd console && npx tsx tests/site-calculator-data.test.ts` | PASS: 7 profiles, arithmetic, 6 languages, refreshed 133,418 / 133,430 pins |
| Site start data (after rebase) | root `node_modules` link then `cd console && npx tsx tests/site-start-data.test.ts` | PASS: six languages render the R40 site sections and refreshed context-cost pins 163,711 / 18,186 / 29,169 |
| Docs contract | `cd agent-env-mcp-server && npm run verify:docs` | PASS: 29 files, 171 links, 59 anchors, 27 numbers, 88/88 tools, 385 tools in 52 groups |
| Facts | `MCP_AIO_DIR=. npm run check:facts` | PASS: 0.1.75, 385 tools in 52 groups, 20 hosts, 88 suites, 7 profiles; all generated data fresh |
| Full test suite | `cd console && npm test` | PASS on rebased tree: exit 0, full 88-suite chain, 0 failures (with the deliberate R403 prefix-hash pin and R40 site pins updated) |
| Generated artifacts | `cd console && npm run verify:generated` | PASS: 17/17 artifacts fresh after rebase (includes regenerated `src/build-id.ts` `69fa9c5e0799a433` and new upstream `site-speed`) |
| Security scan | `cd console && npm run security:scan` | PASS: `high=0 medium=114 files=395 packages=391`, surface pin/manifest match, report fresh |
| Whitespace | `git diff --check` | PASS (exit 0) |
| CI on pushed head `a1d340fa` | [CI run 50935058181](https://github.com/LukaszZAtos/mcp-aio/actions/runs/50935058181) | PASS: all 23 CI jobs green (Node 20/22/24, Documentation claims, Context cost live/claims, Agent UX evaluation, Dependency and surface scan, Operator console, Root site, Docker, Chromium, Registry, tarball, matrix, speed/memory). `Distribution`, `Server startup and memory gate` and `Lighthouse` also success; `Site version` failure is only the known deploy-token pair (`Deploy production site` / `Live site build matches main (blocking)`), same as before R450. First CI run on `5ca7406d` failed the docs claim count in the proof website note; fixed in `a1d340fa` before this green run. |

## 4. What the website should say

The website is owned by another chat; these are content notes, not site edits:

- Cost / “savings” section: add a “Read once, pay once” example for `fs_read`
  with the two measured numbers and the method: repeated unchanged read
  2,881 → 283 tokens (−2,598, 90.2%; 12,616 → 601 response bytes), compact
  read 2,881 → 1,107 tokens (−1,774, 61.6%; 4,022 bytes) while the full file
  stays in the artifact store; link `console/docs/proof/r450-fs-read-once.md`.
  State the fixture (120 lines, 11,784 bytes), tokenizer (`r50k_base`), and
  that this is a measured example, not a model bill.
- Files / tools copy: `fs_read` now accepts optional `sha256` to skip a body
  when the same read is unchanged in this session, and optional `compact` to
  get head/tail key lines while `artifact_read` and `artifact_grep` keep the
  complete original. Default `fs_read` is still the full file; omitting
  `sha256` always returns the body. No new tool: 385 tools in 52 groups stay
  unchanged.
- Host / setup guidance: recommend passing back the `sha256`/`contentId` from
  the first read on repeat reads, and using `compact: true` before reading a
  large file that the agent may only need to sample; the cache is per session,
  checks mtime + size + full SHA-256 on every guarded call, and never returns
  stale bytes.
- The R40 site context-cost section (`src/sections/ContextCost.tsx`) already
  reads `src/profile-token-cost.generated.json` directly. After R450 it shows
  the refreshed real values without editing the component: gateway (5 entries)
  / 2,270 tokens, minimal 21 / 10,289, coding 40 / 18,186, orchestrator 57 /
  29,169, research 180 / 76,989, ops 227 / 97,381, full (385 entries) / 164,793;
  gateway is still 98.6% smaller than full and ~8.6x smaller than the 46-tool
  GitHub MCP comparison. Refresh any static copies of the old full figure
  (163,514) or old coding/orchestrator figures; the generated report and
  `src/profile-token-cost.generated.json` are the source of truth.
- Do not claim a percentage speedup or dollar saving beyond the measured
  example; no version, tool-count, host-count, profile-count or suite-count
  change.
