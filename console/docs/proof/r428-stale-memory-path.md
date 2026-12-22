# R428: stale workspace path hints for memory notes — proof

Date: 2026-12-21. Repository: `mcp-aio`, branch `main`, console version
`0.1.75` (not bumped). Round 38 task T156 / R428 (`metadata/adopt`). No npm
publish, tag or force push. No new tool, no ranking change, no change to the
frozen recall set or its thresholds, and no change to vector index, embedder or
corpus files. 386 tools in 52 groups, 20 hosts, 7 profiles and 88 suites stay
unchanged.

## 1. Problem and change

A memory note that cites a workspace file kept returning the old path after the
file moved or was deleted. The read-only tools now check cited workspace paths
and report stale references without modifying the note or its snippet.

- **Path references**: `console/agent-env-mcp-server/src/lib/memory-paths.ts`
  extracts workspace paths written inside backticks and plain relative paths
  with a file extension, resolves them inside
  `config.workspaceDir`, and ignores URLs, commands, versions and paths outside
  the workspace. A `:line` or `#L` suffix is accepted and preserved.
- **Read-only result fields**: `memory_get` adds `stale: boolean` and
  `staleHint: string | null` at the top level; every compact and full
  `memory_search` hit adds the same two fields. Existing fields (`record`,
  `key`, `id`, `score`, `title`, `excerpt`, `supersededBy`, etc.) keep their
  names, types and values. Internal path fingerprints are stored in the memory
  record on disk and are stripped from tool results.
- **One plain sentence**: an existing path gives `stale: false` and
  `staleHint: null`. A missing path gives `stale: true` and one sentence in
  `staleHint`:
  - when the move is obvious, it names the nearest current path:
    `The stored path "old/path.ts" moved to "new/path.ts".` The match is either
    a same-name file under the workspace whose size and SHA-256 content
    fingerprint equal the fingerprint stored when the note was saved, or a
    rename recorded by local `git` (`git diff -M HEAD` or recent `git log -M
    --diff-filter=R`). A same-name file with different content is never called
    the same file.
  - when nothing matches, it says:
    `The stored path "old/path.ts" is gone and no current path matched it.`
    No path is invented, and the stored value and search excerpt stay intact.
- **No network**: lookup uses only local filesystem metadata/content and local
  `git` when the workspace is a repository. `memory_get` and `memory_search`
  never write the note, change ranking or touch the frozen recall set.
- **Save refresh**: `memory_set` recomputes path fingerprints and refreshes the
  stored path when the same note is saved again from the new location (either
  a value with the new path or the same note text after the path is found to
  have moved). The note keeps its key and does not create a duplicate entry.
- **Docs**: the existing memory documentation is
  `agent-env-mcp-server/docs/memory.md` (the repo has no memory.md under
  console/docs; that file is also the one cited by the frozen recall set). A new
  "Stale workspace path hints (R428)" section documents the fields, the
  same-size/SHA-256 freshness check, the git rename rule and the offline
  read-only behavior. The pre-existing conflict markers in the storage
  benchmark note of that document were resolved by keeping both sides. The
  changelog entry is under `Unreleased`, and round 38 T156 is marked `landed`
  in `console/docs/continuous-improvement-tasks.json` (round 38 `landed` 7,
  upstream R427 and Round 39 research kept).

## 2. Tests and observed results

Offline temp-workspace tests were added to the existing memory suite
`console/tests/state.test.ts` (88 suites stay 88). `agent-ux-results.test.ts`
was updated to expect the two new compact hit fields while still checking the
existing compact fields.

Run from `console/`:

```sh
npx tsx tests/state.test.ts
npx tsx tests/agent-ux-results.test.ts
```

Observed output:

- `state.test.ts`: exit 0, existing checks pass and the new line is
  `PASS R428 stale memory path hints: moved, gone, fresh, re-save refresh, different-content same-name and git rename`.
- `agent-ux-results.test.ts`: exit 0, `ALL AGENT UX RESULTS TESTS PASSED`.
- `npm run lint` (`tsc --noEmit`): exit 0.

Cases covered by the new block:

1. Fresh file: `memory_get` returns `stale: false`, `staleHint: null`, the
   stored value and existing record fields; full `memory_search` keeps its
   excerpt and score with the flag off; internal `pathRefs` is absent from the
   tool result.
2. Moved file (same name, same content, different directory): read returns
   `stale: true`, names the new path in the sentence, and keeps the stored
   old-path value read-only; full and compact `memory_search` hits carry the
   flag and the new path and keep the excerpt.
3. Re-save from the new path updates the stored value to the new path, returns
   `stale: false`; saving the same old text after a move also refreshes the
   path; `memory.list()` still has the same number of notes.
4. Deleted file: `stale: true`, one "is gone" sentence with no invented path,
   stored value and search excerpt still contain the snippet.
5. Same name with different content: the old file is deleted and a same-name
   file with different bytes is created; the result stays "is gone" and does
   not name the different-content file.
6. Committed `git mv` in a temporary git workspace: the rename is recorded in
   git and the result names the new path.

## 3. Gates

Run on the R428 tree, then repeated quick gates and focused memory tests after
the final pre-push rebase onto upstream R408/R432 (all thresholds, version, tool
count, host count, profile count, suite count, recall set and vector/corpus
files unchanged; R428 code did not change in that rebase, CI runs the full
suite on the pushed tree):

| Check | Command | Result |
| --- | --- | --- |
| Full test chain | `cd console && npm test` | exit 0 on the R428 tree (same memory code as pushed); 88 suites unchanged, 0 `FAIL` / `not ok` lines, log ends `context-ci-hook.test.ts: ok` and `NPMTEST_RC:0`; `state.test.ts` contains `PASS R428 stale memory path hints` and `snapshot round trip` passes; full suite on the pushed tree is recorded under CI below |
| Lint / typecheck | `cd console && npm run lint` | exit 0 |
| Docs contract | `cd agent-env-mcp-server && npm run verify:docs` | exit 0; 29 files, 171 links, 59 anchors, 27 numbers, 88/88 documented tools, 386 tools in 52 groups. After the pre-commit rebase, one backticked non-git build-asset path in newly pulled upstream `console/docs/proof/site-auto-update.md` made this gate fail; fixed with a one-line wording change to "entry JavaScript bundle" (no R428 behavior change) |
| Facts | `MCP_AIO_DIR=. npm run check:facts` | exit 0; 0.1.75, 386 tools in 52 groups, 20 hosts, 88 suites, 7 profiles |
| Security scan | `cd console && npm run security:scan` | exit 0; high=0, medium=114, files=389, packages=391, `surfacePin=match`; refreshed `docs/proof-security/dependency-scan.md` |
| Generated artifacts | `cd console && npm run verify:generated` | exit 0; 14/14 artifacts fresh |
| Whitespace | `git diff --check` | exit 0 |
| Focused memory suite | `cd console && npx tsx tests/state.test.ts` | exit 0; all existing checks plus `PASS R428 stale memory path hints: moved, gone, fresh, re-save refresh, different-content same-name and git rename` |
| Compact result shape | `cd console && npx tsx tests/agent-ux-results.test.ts` | exit 0; `ALL AGENT UX RESULTS TESTS PASSED`; compact hit keys include `stale` and `staleHint` next to existing keys |

## 4. CI

Pushed to `main` as `c0f2705e` after `git pull --rebase` onto `origin/main`
(`a73ceabb`, including upstream R408 and R432). The push triggered all five
workflows automatically; no manual dispatch was needed:

| Workflow | Run | Result |
| --- | --- | --- |
| CI | [50848743559](https://github.com/LukaszZAtos/mcp-aio/actions/runs/50848743559) | success; all 24 jobs passed, including `Operator console`, `Node 20`, `Node 22`, `Node 24`, `Documentation claims`, `Agent UX evaluation`, `Dependency and surface scan`, `Packed tarball`, `Real Chromium`, `Real Docker`, `Site release sync` and `Console widths` |
| Server startup and memory gate | [50848743560](https://github.com/LukaszZAtos/mcp-aio/actions/runs/50848743560) | success; the memory gate is green on this run |
| Distribution | [50848743717](https://github.com/LukaszZAtos/mcp-aio/actions/runs/50848743717) | success |
| Lighthouse | [50848743577](https://github.com/LukaszZAtos/mcp-aio/actions/runs/50848743577) | success |
| Site version | [50848743375](https://github.com/LukaszZAtos/mcp-aio/actions/runs/50848743375) | failure, known missing deploy token: job `Deploy production site` failed step `Deploy with Freebuff Sites`; job `Page against the repository` failed step `Live site build matches main (blocking)`. Both are the two site checks, unrelated to R428 code; no site or deploy workflow was changed. |

The `Memory recall gate` was **not** red on this push: the server startup and
memory gate workflow and the CI `Operator console` job both passed after the
other chat's R408 vector work landed upstream. R428 changed no vector index,
embedder, corpus definition, frozen recall set or threshold.

## 5. Owner

No threshold, baseline, version, tool count, host count, profile count, suite
count, budget, workflow, release key or publish change is requested. The
existing `Memory recall gate` failure from the other chat's vector work and the
two Site version deploy-token failures are unrelated to this change; this work
does not touch vector/RAG, the frozen recall set or the corpus definition.
