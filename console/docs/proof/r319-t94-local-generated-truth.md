# R319 / T94: catch generated-file drift before the push

**Date:** 2026-12-19
**Base commit:** `6086a2e3` (`main` after `git pull --rebase origin main`;
started from `dfe8479f`)
**Console version:** 0.1.72 (no version bump)
**Scope:** one local command that checks every committed generated artifact in
read-only mode and prints one line per artifact: fresh or stale, with the fix
command. The command never rewrites a tracked file. Fixed the stale artifacts
found on `main`. No tool surface, threshold, conformance baseline, version or
past proof change.

## 1. The command

```sh
cd console && npm run verify:generated
```

Script: `console/scripts/verify-generated.mts`. It runs the same check modes
CI uses, in parallel, and prints one block per artifact:

```
fresh  security-scan    console/docs/proof-security/dependency-scan.md
       check: npx tsx scripts/dependency-scan.mts --check (3.7s, exit 0)
       fix:   cd console && npm run security:scan
...
PASS verify:generated: 6/6 artifacts fresh (8.7s)
```

Exit code is 0 only when every artifact is fresh; it exits 1 when any artifact
is stale and shows the last lines of that check's output. A stale run leaves
the working tree unchanged.

## 2. Artifacts covered and the check used

| Artifact | Check (read-only) | Fix command |
| --- | --- | --- |
| `console/docs/proof-security/dependency-scan.md` | `npx tsx scripts/dependency-scan.mts --check` (new `--check` flag; same report text, no write) | `cd console && npm run security:scan` |
| `console/docs/capability-map.md` | `npx tsx scripts/generate-capability-map.mts` | `cd console && npm run capability-map -- --write` |
| Facts files: `src/chart-data.ts`, `src/profile-data.ts`, `src/catalog-data.ts`, `src/cost-data.ts`, `src/calculator-evidence.generated.ts`, `src/accuracy-data.ts`, `src/learning-data.ts`, `console/agent-env-mcp-server/src/lib/schema-tokens.generated.ts` | `MCP_AIO_DIR=. node scripts/check-facts.mjs` from the repository root | `MCP_AIO_DIR=. bun run check:facts --write` from the repository root |
| `console/docs/proof-agent-ux/tools-snapshot.json` | `npx tsx scripts/agent-ux-snapshot.mts` | `cd console && npx tsx scripts/agent-ux-snapshot.mts --write` |
| Context-cost report: `console/scripts/context-cost-prefix-hashes.json`, `console/docs/context-cost-model.md`, `console/docs/tool-discovery.md`, `README.md` profile table, site cost data | `npx tsx scripts/context-cost-ci.mts --recorded` | `cd console && npx tsx scripts/context-cost-check.mts --live --write-hashes` (hashes, only after a release) and `MCP_AIO_DIR=. bun run check:facts --write` (site data) |
| `src/build-id.ts` | `node scripts/build-id.mjs --check` | `node scripts/build-id.mjs --write` |

`src/build-id.ts` was added as a sixth artifact because the root site build
(`bun run build`) checks it and the same drift broke `Root site` and the
`site-structured-data` test in `Operator console` on `dfe8479f`. The
`site-captures` workflow has no read-only local freshness check (its script
writes the capture files), so it is not in this command.

## 3. Run time

| Run | Result | Wall time |
| --- | --- | --- |
| First run on `dfe8479f` (pre-rebase) | exit 1, 2 of 5 artifacts stale (`security-scan`, `context-cost`) | 12.7 s |
| After resolving drift, run 1 | exit 0, 6/6 fresh | 8.2 s |
| Run 2, immediately after | exit 0, 6/6 fresh | 8.6 s |
| Deliberate stale copy (`docs/capability-map.md` plus one line, restored) | exit 1, only `capability-map` stale | 8.6 s |
| Final rebased tree, run 1 | exit 0, 6/6 fresh | 10.2 s |
| Final rebased tree, run 2 | exit 0, 6/6 fresh | 8.5 s |

Per-check time in the passing run: security-scan 3.7 s, capability-map 1.2 s,
facts 0.9 s, tools-snapshot 5.6 s, context-cost 8.7 s, site-build-id 1.2 s; the
checks run in parallel, so the wall time is about 9 s including `npm` startup.
This is under the 30 s limit, so the command also runs in CI.

## 4. Stale artifacts found on `main` and fixed in this task

### 4.1 Security scan report

`console/docs/proof-security/dependency-scan.md` still showed `files=325` and
`medium=90`; the current tree scans `files=329` and `medium=91` (scripts added
since R313, including R315/R318 helpers and this task's script). Regenerated
with `npm run security:scan` on the rebased tree: `high=0 medium=91 files=329
packages=391 poisoningTools=382 poisoningSkills=6 poisoningBridge=0
poisoningBlocking=0 poisoningWarnings=0 surfacePin=match surfaceManifest=match`.

### 4.2 Context-cost report (changed by R314; refreshed by R320 in parallel)

R314 changed the `capability_lookup` `outputSchema` from a Polish enum to a
string. Five profiles (`minimal`, `orchestrator`, `research`, `ops`, `full`)
lost 3 bytes and 9 `tools/list` tokens each; `gateway` and `coding` did not
change. On the `dfe8479f` base the first run of the new command reported 21
context-cost drifts. While this task was running, R320 (`2233c180`) landed the
same refresh on `main` (hash file, README table, `context-cost-model.md`,
`T55_FULL_SCHEMA` 190,610 -> 190,601, `tasks.json`/`tasks.md`, site cost and
calculator evidence). The rebase took R320's values and kept no duplicate
context-cost changes; on the final tree `context-cost` is fresh. The measured
table is the same:

| Profile | Bytes | Tokens |
| --- | ---: | ---: |
| minimal | 40,455 | 11,476 |
| orchestrator | 115,476 | 32,535 |
| research | 315,050 | 89,258 |
| ops | 399,559 | 113,439 |
| full | 669,622 | 190,601 |

### 4.3 Site build identity

`src/build-id.ts` was stale on `dfe8479f` (`has ddc5ec48cf60c2cd, sources
produce 973709a8fd57c371`), which made `Root site` fail the build check and
`Operator console` fail the `site-structured-data` test. R320 and R317 changed
the site inputs and moved the id again; it is regenerated here with
`node scripts/build-id.mjs --write` for the final tree and `node
scripts/build-id.mjs --check` passes.

## 5. Wiring and documentation

- `console/package.json`: new script `verify:generated`.
- `console/scripts/dependency-scan.mts`: new `--check` flag; write mode output
  is unchanged and still prints the same report.
- `.github/workflows/ci.yml`: one step `Check every generated artifact is
  fresh` in the `Dependency and surface scan` job (same `npm ci`, about 9 s).
- `console/docs/contributing.md`: section 6 now starts with
  `npm run verify:generated`; the snapshot/generated-files checklist names it.
- `console/CHANGELOG.md`: entry under `## 0.1.72`.

No generator output format, threshold, conformance baseline, host list, tool,
suite count (88), version (0.1.72) or past proof changed.

## 6. Local gates (final rebased tree)

| Gate | Command | Result |
| --- | --- | --- |
| New command, run 1 | `cd console && npm run verify:generated` | exit 0, 6/6 fresh (10.2 s) |
| New command, run 2 | `cd console && npm run verify:generated` | exit 0, 6/6 fresh (8.5 s) |
| Deliberate stale copy | `docs/capability-map.md` plus one line, restored | exit 1, 1/6 stale |
| Console typecheck | `cd console && npm run lint` | exit 0 |
| Documentation claims | `cd agent-env-mcp-server && npm run verify:docs` | exit 0 (29 files, 171 links) |
| Page facts | `MCP_AIO_DIR=. node scripts/check-facts.mjs` | exit 0 (`facts match: 0.1.72 with 386 tools in 52 groups, 88 test suites, 7 client profiles (local checkout)`) |
| Contributor guide check | `cd console && npm run check:contributing-guide` | exit 0 (`commands=28 scripts=18 tsx=10 tsc=0`) |
| Security scan | `cd console && npm run security:scan` | exit 0 (`high=0 medium=91 files=329 packages=391 ... surfacePin=match surfaceManifest=match`) |
| Console suite | `cd console && npm test` | exit 0; 60 chained entries ran to the final `context-ci-hook.test.ts: ok`, no failures |
| Site build identity | `node scripts/build-id.mjs --check` | exit 0 (`a568cdd8f29df048 matches src/build-id.ts`) |

## 7. CI

Pushed `7d1157eb` to `main`. Check-runs about 10 minutes after the push (all
completed): 27 runs, 26 success, 1 failure.

- `Dependency and surface scan` (now also runs `npm run verify:generated`):
  success.
- `Operator console`: success (the `site-structured-data` build identity test
  passes with the refreshed `src/build-id.ts`).
- `Context cost claims`, `Documentation claims`, `Root site`: success.
- `Page against the repository`: failure, external deploy lag only: `live build
  ca752ef0468682a6 does not match main build a568cdd8f29df048 ... Deploy main to
  production.` This check compares the live site with the new build identity;
  it passes after the site deploy catches up. No check failed on the new
  command or on any artifact checked here.
