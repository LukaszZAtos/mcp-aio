# R283 — post-R276 regression smoke for path handling

**Date:** 2026-12-19 (R283)
**Base commit:** `163585b3` (`main` after R280/T73; R276/T70 is `4ed2eb53` and
`b4c71bd1`)
**Facts:** console 0.1.72; 392 tools / 52 groups / 88 suites / 7 profiles / 20
hosts / 6 languages. No version bump, no new MCP tool, no new suite, no limit
change, no change to `console/agent-env-mcp-server/src/lib/fsx.ts` semantics.

## Goal

Prove that the wide R276/T70 caller rewiring still allows normal work and does
not leak anything outside the allowed root. No product regression was found.

## Smoke script

New internal script: `console/scripts/r283-post-r276-smoke.mts` (not an MCP tool
and not a test suite; suite count stays 88). It uses a clean temporary
workspace under `/tmp` and the real MCP server over `InMemoryTransport`.

Command, from `console/`:

```text
npx tsx scripts/r283-post-r276-smoke.mts
```

Output:

```text
PASS R283 smoke: workspace lifecycle, nested dirs, .. refusals, sandbox cwd, document, goal, RAG, SandboxStore, symlink client root
```

Exit code: 0.

| Area | Normal-path cases checked | Result |
| --- | --- | --- |
| Workspace file lifecycle | `fs_write` create, `fs_read`, `fs_edit`, `fs_list`, `fs_grep` (one match at the edited line), `fs_delete`, then read fails | pass |
| Nested directories | `fs_write` to `nested/deep/note.txt` creates directories; `fs_list` on `nested` shows `deep` and `deep/note.txt`; `fs_edit`, `fs_read`, `fs_grep`, recursive `fs_delete` | pass |
| `..` escapes | `fs_read ../outside/secret.txt` and sandbox-scope read are refused and contain no outside secret; `fs_write ../outside/pwn.txt` is refused and creates no outside file | pass |
| Sandbox relative cwd | `fs_write` in sandbox scope, `fs_read`, and `sandbox_exec` with `scope: "sandbox"`, `cwd: "work/sub"`, `command: "cat cwd-note.txt"` returns the expected text | pass |
| Document read and write | `fs_write` an HTML file, `doc_to_markdown` returns the title and body | pass |
| Goal file read and write | `fs_write` the goal target, `goals.create` + `goals.verify` with `file_exists` and `expectedText` marks the criterion `passed` with evidence | pass |
| RAG path reads a file | `fs_write` a text file, `stores.rag.indexWorkspace` indexes 1 file / 1 chunk (offline), `stores.rag.search` returns a hit with the marker | pass |
| `SandboxStore` round trip | `sandboxes.create`, `writeFileInSandbox`, `readFileInSandbox` content matches, `listFiles` shows the file | pass |
| Client root is a symlink | A client root symlink points to an allowed directory; a session with `roots/list` returns that symlink URI; `fs_read` and `fs_list` through the symlink root succeed | pass (allowed) |

### Client-root symlink decision

The client root itself may be a symbolic link to an allowed directory. This
matches `resolveInsideReal` in `console/agent-env-mcp-server/src/lib/fsx.ts`:
it canonicalises the root with `realpath` and refuses symbolic links only
below the root. `console/agent-env-mcp-server/src/lib/client-roots.ts` keeps
the client root path as given and accepts it because it is a directory. The
decision is documented in `console/docs/untrusted-content.md` under the R276
section.

## Existing suites covering the changed callers

All run from `console/` with `npx tsx tests/<name>.test.ts`:

| Suite | Exit code |
| --- | --- |
| `console/tests/capability-gaps.test.ts` (includes R276 symlink/TOCTOU section, R159 client roots, documents) | 0 |
| `console/tests/execution-security.test.ts` (`fs_read` untrusted marker, document path safety) | 0 |
| `console/tests/rag-index-integrity.test.ts` (RAG indexing and capacity) | 0 |
| `console/tests/skills-extension.test.ts` (skills paths) | 0 |
| `console/tests/state.test.ts` (`SandboxStore` file and size limits) | 0 |
| `console/tests/self-improvement.test.ts` (goal criteria and workspace files) | 0 |
| `console/tests/capabilities.test.ts` (document and symbol tool surface) | 0 |
| `console/tests/audit.test.ts` (audit workspace paths) | 0 |

## Mirror typecheck

Command, from the repository root:

```text
cd agent-env-mcp-server && npm run typecheck
```

`tsc -p tsconfig.json --noEmit` exit code: 0.

## Gates

Run from `console/` unless shown otherwise:

- Smoke script `npx tsx scripts/r283-post-r276-smoke.mts` — exit 0 (PASS line
  above).
- `npm test` — exit 0, all existing suites including the eight focused suites
  above.
- `npm run lint` (`tsc --noEmit`) — exit 0.
- `cd agent-env-mcp-server && npm run verify:docs` — exit 0 (all links, anchors,
  numbers and versions match).
- `MCP_AIO_DIR=. node scripts/check-facts.mjs` — exit 0 (`0.1.72 with 392 tools
  in 52 groups, 88 test suites, 7 client profiles`).

## Changes

- Added `console/scripts/r283-post-r276-smoke.mts` (internal smoke script).
- Updated `console/docs/untrusted-content.md` with the client-root symlink
  decision.
- Added this proof.
- No product source change, no `fsx.ts` semantics change, no new suite, no new
  tool, no version or limit change. No file owned by T71, T72 or T74 was
  touched; `console/tests/capability-gaps.test.ts` and
  `console/tests/transport-conformance.test.ts` were not edited.

## Push and CI

First push: `ac957a34` on `main` (rebased on `13defe22`; no conflict). The
rebased tree re-ran the smoke script, `npm run lint`, `verify:docs` and
`check:facts`; all exited 0.

CI check-runs on `ac957a34` (23 runs): 8 completed with success, 2 completed
with failure, 13 in progress at the read.

- `Dependency and surface scan` failed because the new script is one more
  source file (`Source files scanned` 319 -> 320, lines 173284 -> 173617), so
  the generated `console/docs/proof-security/dependency-scan.md` no longer
  matched the working tree. `npm run security:scan` refreshed the report
  (`high=0 medium=84 files=320 packages=394`, exit 0). The refreshed report is
  in the follow-up commit.
- `Server startup and memory gate` failed on cold-start time only:
  `coldStartMs=683.20 (limit 675)` (5 samples: 717.59, 683.2, 680.78, 679,
  686.5; the other gate lines passed: `rssAfterStartMb=136.35` limit 218 and
  `rssAfter100CallsMb=187.15` limit 270). The new smoke script is not part of
  the built server, and no server code changed in R283. This is a timing
  threshold miss of 8.2 ms; no gate threshold was changed.

The follow-up commit refreshes the scan report and records this CI snapshot.
All other completed runs at that read were success (`Documentation claims`,
`Server memory load`, `Server speed and memory`, `MCP Registry entry`,
`Container image`, `Composite action`, `npm tarball` and
`Page against the repository`).

Final CI read on `8a0a3664` (23 runs): 20 completed with success, 1 completed
with failure, 2 still in progress (`Console widths`, `Operator console`).
`Dependency and surface scan` and `Server startup and memory gate` both passed
on this commit. The only failure was `Server speed and memory`:
`callP95RegressionPct=39.54 (limit 5) [median of 3 trials]`. R283 changes no
server code or build input (the smoke script is not imported by the server),
so this is a timing-benchmark miss on the shared runner; no threshold was
changed.
