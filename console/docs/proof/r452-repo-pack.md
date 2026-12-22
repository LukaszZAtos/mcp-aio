# R452 / T177: compressed repository pack (`repo_pack`)

Date: 2026-12-22. Branch `main`. Base after `git pull --rebase origin main`:
`504b9625` (includes R448 browser tools, R455 `browser_inspect` aria
snapshot mode, R453 compaction guard, R451 T176 grounding check and the
docker-parity 384 fix).
Version stays `0.1.75` (no bump, publish, tags or deploy). Registry grows from
384 entries to **385 tools in 52 groups**; 20 hosts, 88 suites and 7 profiles
stay. `repo_pack` is added to the `files` group. `coding` excludes it and stays
at its 40-entry Cursor cap; `orchestrator` has 58 entries, `full` has 385
entries, `gateway` stays at 5 entries. No gate or budget changed.

## 1. What changed

- `console/agent-env-mcp-server/src/lib/repo-pack.ts` (new): bounded directory
  walker, default ignore rules (`node_modules`, `.git`, `dist`, `dist-server`,
  `build`, `coverage`, `out`, `.next`, `.nuxt`, `.wrangler`, `__pycache__`,
  `.venv`, `venv`, `.agent-env`, `.cache`, `.turbo`, `.parcel-cache`), hidden
  and symlink skipping, extra glob ignore patterns, binary/oversize/unreadable
  skips, discovery limit 5,000 entries, `maxFiles` 200 default / 500 cap,
  `maxBytes` 256,000 default / 2,000,000 cap, `maxFileBytes` 128,000,
  `maxDepth` 12, `skipped`/`ignored` lists with `skippedTruncated`/
  `ignoredTruncated`, honest `partial`, `partialReasons` and `boundsHit`.
  TypeScript/JavaScript/Python analyzers emit exported interfaces, types,
  classes, functions and consts plus public class methods with signatures,
  line ranges and one-line purpose from leading comments/docstrings; Markdown
  files carry their first heading. The skeleton text is capped at 48,000 chars
  with `skeletonTruncated`; the response file manifest is compact (path,
  language, bytes, lines, `symbolCount`, purpose). The helper also builds the
  complete redacted artifact content (metadata header, full skeleton, every
  packed file) and redacts with `redactText` and `okJson(payload,
  secretValues)` before storage.
- `console/agent-env-mcp-server/src/tools/workspace.ts`: registers read-only,
  idempotent `repo_pack` (`readOnlyHint: true`, `idempotentHint: true`,
  `destructiveHint: false`, `openWorldHint: false`), resolves `workspace` or
  `sandbox` roots, rejects paths outside the allowed root with a clear
  `TOOL_ERROR` and allowed-root hint, fails clearly on missing paths, and
  returns the compact skeleton response with `artifactId`, `artifactUri`,
  `artifactRead` and `artifactGrep` pointers. Full content stays in the
  existing artifact store and works with `artifact_read` / `artifact_grep`.
- `console/agent-env-mcp-server/src/tools/env.ts`: adds `repo_pack` to
  `files`; adds it to `coding.excludeTools` so `coding` stays at 40 entries.
- `console/agent-env-mcp-server/src/lib/tool-surface.ts` and
  `console/agent-env-mcp-server/src/lib/capabilities.ts`: output shape and
  `files` capability description for `repo_pack`.
- `console/tests/large-results.test.ts` section 10c adds offline R452 tests:
  skeleton symbols/signatures/purpose, compact response smaller than raw
  concatenation, complete artifact readable with `artifact_read`, secret
  redaction, default ignored directories, `artifact_grep` needle, `maxFiles`
  partial flag/skipped list, `maxBytes` partial flag, binary skip, outside-path
  error, missing-path error and sandbox scope. `console/tests/failure-recovery.test.ts`
  updates the read-only retry count to 177 (177/108/100) and
  `console/agent-env-mcp-server/src/tools/tool-search.ts` keeps "project"/
  "repo" synonyms from routing README queries to `repo_pack` (a regression
  caught by `npm run eval:outcomes`, now 6/6 completed).
- Regenerated surface/generated files after the deliberate surface change:
  `console/docs/proof-agent-ux/tools-snapshot.json`, `eval.json`, `eval.md`,
  `tasks.json`, `tasks.md`, `console/docs/host-schema-scan.md`,
  `console/docs/profile-token-cost.md`, `src/profile-token-cost.generated.json`,
  `console/scripts/context-cost-prefix-hashes.json` (orchestrator
  `7a94c3fc24b764ad`, full `17d57896be6a27ca`; prefix file sha256
  `ebaa99fe219e6bb7bb3135e415bd06a481b88c0f03ff438f9a83ad98097723fe`)
  (measured full: 385 tools, 662,570 JSON chars, 165,643 est. tokens; snapshot
  hash `73c3d0a0b62cffb6`; host-schema digest `7ef82e5d1bf3`),
  `console/surface-pin.json` (385 tools), `console/docs/capability-map.md`,
  `console/docs/proof-agent-ux/...`, `console/docs/proof-security/dependency-scan.md`,
  `src/facts.ts`, `src/tools-catalog.generated.json`,
  `src/calculator-evidence.generated.ts`, `src/features.generated.json`,
  `src/agent-skill.generated.json`, `src/hero.generated.json`,
  `src/build-id.ts`, root generated data (`scripts/*-data.mjs` outputs),
  README/index/host docs/skills/facts and current docs claim counts.
  `tasks.json` schema measurements and per-task `schemaTools`/`schemaTokens`
  were refreshed to the live profile values (gateway 5/2,554, coding 40/20,759,
  orchestrator 58/33,847, full 385/189,707); the R14 trace rows stay from the
  baseline because `task-cost-eval` memory-note scenarios fail identically on
  base `504b9625` in this sandbox (direct `memory_set` persistence), not from
  R452; `eval:outcomes` remains 6/6 after the tool-search fix.
- Docs: `console/docs/large-results.md` R452 section, one Unreleased
  `console/CHANGELOG.md` entry, round 40 queue landed 5 and T177 status
  `landed` in `console/docs/continuous-improvement-tasks.json`, docs count
  refresh to 385 tools in 52 groups across tracked docs/proofs for
  `verify:docs`, docker-parity and clean-machine expected tool counts 384 -> 385; merged R448/R453 plus R455 through `git pull --rebase origin main`
  and kept their browser tools, aria snapshot mode and compaction guard.

## 2. Measured size numbers (small offline directory)

Method: a temporary sample directory with 5 packed files (one TypeScript
cart module, one Python helper, one JavaScript module, one README and one
Markdown guide; 4,230 raw bytes, 112 raw lines) plus ignored node_modules and
dist subdirectories.
Called real `repo_pack` with `path: ".r452-sample"` over the full profile
modern `tools/call` (`2026-07-28`); measured tokens with `gpt-tokenizer`
`r50k_base@4.1.2`; artifact read checked with `artifact_read` (HTTP 200).

| Output | Size | Measured tokens | Result |
| --- | ---: | ---: | --- |
| Raw concatenation of the 5 files | 4,230 bytes / 4,230 chars / 112 lines | 1,366 | baseline |
| Symbol skeleton (`skeleton` text) | 1,236 chars | 398 | 70.8% chars saved; 70.9% fewer tokens |
| Complete `repo_pack` JSON response | 3,928 bytes | 1,664 | 7.1% fewer bytes than raw; wrapper metadata adds tokens on this tiny sample |
| Complete artifact (skeleton + full redacted files) | 6,196 bytes / 6,182 chars / 152 lines | 1,546 est. (`ceil(chars/4)`) | stored, not in context; read/grep on demand |

Returned fields: `fileCount: 5`, `rawBytes: 4230`, `rawChars: 4230`,
`rawLines: 112`, `skeletonChars: 1236`, `savedChars: 2994`, `savedPct: 70.8`,
`ignoredCount: 2` (both default ignored directories), `partial: false`,
`artifactBytes: 6196`, `artifactChars: 6182`, `artifactLines: 152`,
`artifactId: art_0bc9bd232fe23550`. The compact response is smaller than the
raw concatenation in bytes; symbol extraction saves 70.9% of measured tokens
on the skeleton itself.

## 3. Tests seen passing

- `console/tests/large-results.test.ts`: PASS including all R452 checks above.
- `console/tests/tool-surface.test.ts`, `execution-security.test.ts`,
  `capabilities.test.ts`, `agent-skill.test.ts`, `poisoning-scanner.test.ts`,
  `skills-extension.test.ts`, `context-ci-hook.test.ts`, `mcp-apps.test.ts`,
  `context-optimizer.test.ts`, `events-extension.test.ts`,
  `release-manifest.test.ts`, `server-card.test.ts`, `site-*-data.test.ts`,
  `site-structured-data.test.ts`, `language-intent.test.ts`,
  `agent-ux-gateway.test.ts`: PASS on the final tree.
- `npm run eval:outcomes`: PASS 6/6 tasks completed after the tool-search
  fix (pl-read again selects `fs_read` first).
- `cd console && npx tsx scripts/task-cost-eval.mts`: exits 1 in this sandbox
  with the same 11 `memory_set`-not-saved FAIL rows seen on base `002b4e47`
  in this sandbox; kept
  out of the committed trace rows and not caused by R452.
- `failure-recovery.test.ts` retry-safety label scenario: PASS
  (`read_only=177, idempotent=108, never_retry=100`). The proxy scenarios in
  that suite need `nginx`/`caddy` binaries that are not present in this
  sandbox, so they were not run; the suite is not part of `npm test`.
- Full `npm test`: see gate table.

## 4. Gates

Results recorded after running on the final tree (2026-12-22):

| Gate | Command | Result |
| --- | --- | --- |
| Full console test suite | `cd console && npm test` | PASS (exit 0, 4,217 log lines, all suites; see final CI row for pushed head) |
| Lint / typecheck | `cd console && npm run lint` | PASS (`tsc --noEmit`, exit 0) |
| Docs contract | `cd agent-env-mcp-server && npm run verify:docs` | PASS: 29 files, 171 links, 59 anchors, 27 numbers, 88/88 tools, 385 tools in 52 groups, 88 suites |
| Facts | `MCP_AIO_DIR=. node scripts/check-facts.mjs` | PASS: `facts match: 0.1.75 with 385 tools in 52 groups, 20 hosts, 88 test suites, 7 client profiles (local checkout)` |
| Generated artifacts | `cd console && npm run verify:generated` | PASS: 17/17 artifacts fresh |
| Security scan | `cd console && npm run security:scan` | PASS: `high=0 medium=114 files=400 packages=391`, `surfacePin=match`, `surfaceManifest=match`, report fresh |
| Whitespace | `git diff --check` | PASS (exit 0) |
| CI on pushed code head | GitHub Actions `67ea3680` (run 50959634442) | PASS: CI success (all jobs, including Host install matrix, Root site, Dependency and surface scan, Operator console, Console widths); Distribution, Lighthouse and Site images success; Site version failure is the known deploy-token job. Current `main` `17006251` contains `67ea3680`; this proof update is `[skip ci]`. |

## 5. What the website should say

- Add `repo_pack` to the files/source navigation feature copy and the tool
  catalog: **one read-only, idempotent call** packs a repository or directory
  into a compact symbol skeleton (files, exported symbols, signatures, line
  ranges, one-line purpose) and keeps the full redacted content in the
  artifact store for `artifact_read` and `artifact_grep`.
- Say it is available in the `orchestrator` and `full` profiles (in the
  `files` group); `coding` stays at 40 entries and `gateway` stays at 5
  entries. The catalogue now has **385 tools in 52 groups**; version stays
  `0.1.75` and no budget or gate changed.
- Mention the strict limits: `maxFiles` 200 default (500 cap), `maxBytes`
  256,000 default (2,000,000 cap), default ignores for `node_modules`, `.git`
  and build/cache output, hidden entries and symlinks skipped, honest
  `partial` flags with `partialReasons`, `boundsHit`, `skipped` list and
  truncation flags, and a clear `TOOL_ERROR` for paths outside the workspace
  or sandbox.
- Cite the measured small-directory sample: 5 files, 4,230 bytes -> 1,236-char
  skeleton, 398 tokens vs 1,366 raw tokens (70.9% fewer tokens; 70.8% fewer
  chars), compact response 3,928 bytes (7.1% smaller than raw), complete
  redacted artifact 6,196 bytes / 152 lines (1,546 estimated tokens) kept out
  of context for on-demand `artifact_read` / `artifact_grep`.
- Link `console/docs/large-results.md` (repository pack section) and proof
  `console/docs/proof/r452-repo-pack.md`; do not claim a version bump, publish,
  tag or deploy.
