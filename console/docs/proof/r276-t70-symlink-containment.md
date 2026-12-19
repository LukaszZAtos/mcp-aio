# R276 / T70 — workspace symlink and TOCTOU containment

**Date:** 2026-12-19 (R276 / round 28, T70)
**Base commit:** `d65e6eb0` (`main` after R273 and R274/T66)
**Facts:** console 0.1.72; 382 tools / 52 groups / 88 suites / 7 profiles / 20
hosts / 6 languages; `agent-env-mcp-server` 0.2.0 = 88 tools / 22 groups. No
version bump, no new tool, no limit change, no ranking/frozen-set/eval change.

## Bug found

`resolveInside` in `console/agent-env-mcp-server/src/lib/fsx.ts` checked only
the lexical path (`resolve` + `relative`). A symlink inside the workspace or
sandbox that pointed outside passed that check, and every caller then opened
the outside target. The reproduction confirmed that before the fix:

- `fs_read { "path": "read-link.txt" }` (a symlink to an outside secret file)
  returned the outside content instead of an error;
- the same escape worked for `fs_list`, `fs_grep`, `fs_edit`, `fs_write`,
  `fs_delete`, workspace and sandbox scope, `doc_to_markdown`, `archive_read`,
  `symbol_search`, `browser_screenshot`, RAG indexing, goal `file_exists`
  criteria, `SandboxStore` file reads/writes, and every other public
  `resolveInside` caller that reads or writes user paths.

The mirror copy `agent-env-mcp-server/src/lib/fsx.ts` had the same lexical
check and the same callers. The console copy under
`console/agent-env-mcp-server/` is the source that the console tests and
`console/scripts/build-server.mts` import; both copies were fixed.

The second issue was a check-to-open gap (TOCTOU): a directory inside the root
could be checked as a real directory and then replaced by a symlink before the
open call. Node has no portable `openat` per path component, so the fix adds a
second containment check after an optional `afterCheck` hook and documents the
remaining local multi-user race.

## Fix

`console/agent-env-mcp-server/src/lib/fsx.ts` and
`agent-env-mcp-server/src/lib/fsx.ts`:

- New async `resolveInsideReal(rootDir, targetPath, options?)`:
  - keeps the lexical `resolveInside` validation (null byte, absolute-path rule
    in the mirror, `..` escape);
  - canonicalises the root with `realpath`;
  - walks every component under the root with `lstat` and refuses any symbolic
    link with `PathError('Path "<x>" uses a symbolic link, which is not allowed
    inside "<root>".')`;
  - returns a path under the canonical root and re-checks that it stays inside;
  - runs an optional `afterCheck(resolved, realRoot)` hook and then runs the
    whole check again, so a directory swapped after the first check is refused.
- The existing synchronous `resolveInside` stays for internal non-user-path
  callers.

Callers switched to `resolveInsideReal` in the console copy:

- `console/agent-env-mcp-server/src/tools/workspace.ts` (`fs_list`, `fs_read`,
  `fs_write`, `fs_edit`, `fs_grep`, `fs_delete`; workspace, sandbox and
  client-root selection);
- `console/agent-env-mcp-server/src/tools/documents.ts` (`doc_to_markdown`,
  `archive_read`);
- `console/agent-env-mcp-server/src/tools/symbols.ts` (`symbol_search` path and
  every walked file);
- `console/agent-env-mcp-server/src/tools/browser.ts` (path checked before the
  browser binary probe) and
  `console/agent-env-mcp-server/src/browser/cdp.ts` (`captureSessionScreenshot`);
- `console/agent-env-mcp-server/src/tools/sandbox.ts` (`sandbox_exec` cwd);
- `console/agent-env-mcp-server/src/store/rag.ts` (index target and each
  workspace file);
- `console/agent-env-mcp-server/src/store/goals.ts` (`file_exists` criterion; a
  `PathError` now marks the criterion failed with the refusal text, not pending
  and not passed);
- `console/agent-env-mcp-server/src/store/sandboxes.ts` (`create`, `listFiles`,
  `writeFileInSandbox`, `readFileInSandbox`, `execute` cwd);
- `console/agent-env-mcp-server/src/store/skills.ts` (attachment path
  validation);
- `console/agent-env-mcp-server/src/store/sqlite.ts` (`resolveDbPath`);
- `console/agent-env-mcp-server/src/tools/audit.ts`,
  `console/agent-env-mcp-server/src/tools/test.ts`,
  `console/agent-env-mcp-server/src/tools/verification.ts`;
- `console/agent-env-mcp-server/src/git/service.ts`,
  `console/agent-env-mcp-server/src/apps/manager.ts`,
  `console/agent-env-mcp-server/src/cloudflare/pages.ts`,
  `console/agent-env-mcp-server/src/runtime/processes.ts`;
- `console/agent-env-mcp-server/src/store/mcp-value-booster.ts`,
  `console/agent-env-mcp-server/src/store/agent-coordination-hub.ts`;
- console `console/src/server/ai-engine.ts` and
  `console/src/server/consolidated-routes.ts`.

Mirror copy `agent-env-mcp-server/src/`: the same helper and the same caller
changes in `agent-env-mcp-server/src/tools/workspace.ts`,
`agent-env-mcp-server/src/tools/browser.ts`,
`agent-env-mcp-server/src/tools/git.ts`,
`agent-env-mcp-server/src/tools/memory.ts`,
`agent-env-mcp-server/src/tools/sandbox.ts`,
`agent-env-mcp-server/src/store/skills.ts`,
`agent-env-mcp-server/src/apps/manager.ts`,
`agent-env-mcp-server/src/proc/manager.ts`,
`agent-env-mcp-server/src/pages/cloudflare.ts`,
`agent-env-mcp-server/src/ai/assist-runner.ts` (typecheck passes).

## Test first: `console/tests/capability-gaps.test.ts` (existing suite, 88 stays 88)

The new section `runR276Tests` is part of the existing capability-gaps suite.
Before the fix, the focused run failed at the first symlink assertion:

```
AssertionError [ERR_ASSERTION]: fs_read symlink must be refused
false !== true
    at assertRefused (...capability-gaps.test.ts:550:12)
    at runR276Tests (...capability-gaps.test.ts:572:5)
```

After the fix:

```
PASS capability gaps: time_convert, doc_to_markdown, archive_read, R159 client
protocol, R164 resources list_changed, R170 tools list_changed/descriptions/capabilities,
R276 symlink and TOCTOU containment
```

The R276 section sets up a workspace and sandbox with symlinks that point to an
outside directory and checks that every covered call returns an explicit error
and never leaks the outside marker:

| Area | Cases |
| --- | --- |
| `fs_read` / `fs_list` / `fs_grep` / `fs_edit` / `fs_write` / `fs_delete` (workspace) | Symlinked file and symlinked directory are refused; `fs_grep` from the root skips symlinked content; outside file/secret unchanged; `..` traversal still refused. |
| `fs_read` / `fs_list` / `fs_grep` / `fs_edit` / `fs_write` / `fs_delete` (`scope: "sandbox"`) | Same symlink cases in the sandbox root; outside write target unchanged. |
| Documents | `doc_to_markdown` and `archive_read` refuse a symlinked document and archive. |
| Symbols | `symbol_search` refuses a symlinked `.ts` file and leaks no outside text. |
| Browser | `browser_screenshot` refuses a symlinked `.png` path before any browser work; outside image unchanged. |
| RAG | `stores.rag.indexWorkspace` rejects a symlinked file and a symlinked directory. |
| Goals | A `file_exists` criterion with `expectedText` on a symlinked outside file is `failed`, never `passed`, and evidence contains no outside content. |
| Sandbox store | `readFileInSandbox` and `writeFileInSandbox` reject symlinked files; outside write target unchanged. |
| TOCTOU | A directory is swapped for an outside symlink in the `afterCheck` hook between the first check and the open check; `resolveInsideReal` rejects and the following `fs_read` refuses with no outside content. |
| Regression | Normal relative `fs_read`/`fs_write`/`fs_edit`/`fs_delete` in workspace and sandbox succeed; `../outside/secret.txt` is refused (R159 client-root coverage remains in the same suite). |

## Gates

Run from `console/` unless shown otherwise:

- Focused test before fix: `npx tsx tests/capability-gaps.test.ts` — exit 1
  (`fs_read symlink must be refused`).
- Focused test after fix: `npx tsx tests/capability-gaps.test.ts` — exit 0.
- `npm test` — exit 0, all existing suites including capability-gaps.
- `npm run lint` (`tsc --noEmit`) — exit 0.
- `cd ../agent-env-mcp-server && npm run typecheck` (mirror copy) — exit 0.
- `cd agent-env-mcp-server && npm run verify:docs` — exit 0 (171 links, 29
  files).
- `MCP_AIO_DIR=. node scripts/check-facts.mjs` — exit 0 (0.1.72, 382 tools / 52
  groups / 88 suites / 7 profiles; npm package 88 tools / 22 groups).
- `npm run security:scan` — exit 0; report refreshed:
  `high=0 medium=84 files=318 packages=391 poisoningTools=382 poisoningSkills=6
  poisoningBridge=0 poisoningBlocking=0 poisoningWarnings=0 surfacePin=match
  surfaceManifest=match`.

## Documentation

- `console/docs/untrusted-content.md`: new section "Workspace paths refuse
  symbolic links and swaps (R276 / T70)" with guarantees and open limits.
- `console/CHANGELOG.md`: entry under `## 0.1.72`.

## Open limits

- Check-then-open containment on Node without portable `openat` /
  `O_NOFOLLOW` per path component: a local user who can modify the same
  workspace in the small window after the last containment check and before the
  file open can still race the process. A single-user workspace or one not
  writable by other local users is not exposed to that race. No dependency was
  added.
- All symbolic links below the workspace or sandbox root are refused, including
  links that point to another place inside the same root.
- No auth default, route, tool, profile, suite count or version changed.

## Rebase and CI

Rebased onto `dafb69a8` (R279/T68 and R277/T69 landed while this work ran).
The only conflict was `console/CHANGELOG.md`; both sides' entries were kept
(R279, R277, R276 in order) and the R275 entry below them is unchanged. All
gates above were re-run after the rebase: `verify:docs` exit 0, `check:facts`
exit 0, focused `capability-gaps.test.ts` exit 0, `npm run lint` exit 0.

Pushed to `main` as `4ed2eb53`. CI check-runs at the first read (about 45 s
after push): 23 runs total; 9 completed with conclusion success
(`Composite action` was in progress at read, along with Node 20/22/24,
Operator console, Real Chromium, Real Docker, Packed tarball, Official client
interoperability, Root site, Console widths, Scores against the budget, Server
speed and memory, and others); 0 failures. Completed success runs include
`Documentation claims`, `Dependency and surface scan`, `Console container
image`, `MCP Registry entry`, `Agent UX evaluation`, `Server memory load`,
`Server startup and memory gate`, `npm tarball` and
`Page against the repository`. The runs still in progress at that snapshot
include Node 20/22/24, `Operator console`, `Real Chromium`, `Real Docker`,
`Official client interoperability` and `Packed tarball`; no failure was shown.
This proof update is docs-only.
