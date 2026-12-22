# R369 — Gateway self-use, fourth pass

Date: 2026-12-20. Base at start: `main` at `03a9d379`. `main` advanced during
the round through `c1f47fde` (console 0.1.73), so the change was rebased onto
that main and keeps 0.1.73; this change makes no version bump. 392 tools in 52 groups
and 88 suites are unchanged. No tool name, dependency, workflow, publish, tag
or force push. Operator policy approvals
and the `home_delete` consent were granted for the disposable workspace; the
federation upstream used the offline test transport. `_untrustedContent` is
unchanged.

## 1. Measurement setup

A local console ran on loopback with a fresh temporary home and workspace,
`/mcp?profile=gateway`, and the official `@modelcontextprotocol/client`. The
workspace was a small Git repository with a buggy `calc.mjs`, a Node test,
`guide.md` with a `verify:docs` script, six locale JSON files, memory, and
an offline federation upstream (`https://docs.example.com/mcp`) behind the
injected transport. The same 33 calls ran before and after the fixes. Response
sizes are UTF-8 characters of the text block returned to the client.

The table records, for every call: tool, purpose, before/after characters and
whether a second call was needed to understand the result or the response
repeated anything.

| # | Scenario | Tool | Purpose | Before | After | Saved | Needed a second call? | Repeated anything |
| ---: | --- | --- | --- | ---: | ---: | ---: | --- | --- |
| 1 | 1 code bug | `tool_search` | discover code search and test tools | 433 | 433 | 0 | Yes — query returned only `symbol_search`; next call used known `fs_grep`. | No. |
| 2 | 1 code bug | `tool_dispatch` -> `fs_grep` | find the add function | 320 | 324 | -4 | No — match identified the file; next call read it. | Yes — `pattern` echoed and before the path lacked the `src` folder prefix; after it is the root-relative path `calc.mjs` inside that folder. Pattern echo stays. |
| 3 | 1 code bug | `tool_dispatch` -> `fs_read` | read the buggy implementation | 403 | 403 | 0 | No — content was clear; next call edited it. | No. |
| 4 | 1 code bug | `tool_dispatch` -> `fs_edit` | fix the subtraction bug | 73 | 73 | 0 | No. | No. |
| 5 | 1 code bug | `tool_dispatch` -> `test_run` | run the project tests | 1,099 | 684 | +415 | No — `ok: true` and summary settled it; no `test_failures` call. | Yes before — `explanation` repeated summary, TAP `output` repeated test name/counts, `displayCommand` repeated `command`. After those four repeated fields are omitted. |
| 6 | 2 git work | `tool_search` | discover git tools | 400 | 400 | 0 | Yes — returned only `git_status` and `dropped: 4`; other git actions were called by exact name. | No. |
| 7 | 2 git work | `tool_dispatch` -> `git_status` | check worktree state | 259 | 259 | 0 | No. | No. |
| 8 | 2 git work | `tool_dispatch` -> `git_diff` | review the bug-fix diff | 361 | 361 | 0 | No. | Yes — standard unified diff header repeats the `path` field (left unchanged). |
| 9 | 2 git work | `tool_dispatch` -> `git_log` | read recent history | 304 | 304 | 0 | No. | Yes — `shortHash` repeats the prefix of `hash` (left unchanged). |
| 10 | 2 git work | `tool_dispatch` -> `git_branch` | create and switch to a scratch branch | 107 | 107 | 0 | No. | Yes — `output` repeats branch name. |
| 11 | 2 git work | `tool_dispatch` -> `fs_write` | add a file for the scratch commit | 66 | 66 | 0 | No. | No. |
| 12 | 2 git work | `tool_dispatch` -> `git_commit` | commit the scratch file | 293 | 293 | 0 | No. | Yes — `output` repeats `shortHash`, branch and commit message. |
| 13 | 2 git work | `tool_dispatch` -> `git_branch` | return to main before undo | 77 | 77 | 0 | No. | No. |
| 14 | 2 git work | `tool_dispatch` -> `git_branch` | delete the scratch branch to undo | 110 | 110 | 0 | No. | Yes — `output` repeats branch name and short hash. |
| 15 | 3 docs | `tool_search` | discover file and process tools | 514 | 514 | 0 | Yes — returned `fs_grep` and `doc_to_markdown`; `fs_read`/`fs_edit`/`process_start` were called by exact name. | No. |
| 16 | 3 docs | `tool_dispatch` -> `fs_grep` | find the install section | 301 | 306 | -5 | No — match found the section; next call read it. | No; before `path` lacked the `docs` folder prefix (unusable from root), after it includes it. |
| 17 | 3 docs | `tool_dispatch` -> `fs_read` | read the guide section | 412 | 412 | 0 | No. | No. |
| 18 | 3 docs | `tool_dispatch` -> `fs_edit` | add the Verify section | 74 | 74 | 0 | No. | No. |
| 19 | 3 docs | `tool_dispatch` -> `process_start` | run verify:docs | 289 | 289 | 0 | Yes — status `running`; `process_logs` was needed for the verdict. | No. |
| 20 | 3 docs | `tool_dispatch` -> `process_logs` | read verify:docs output | 869 | 869 | 0 | No — gave exit code 0 and the verify line. | Yes — `process` repeats the `process_start` summary fields (left unchanged; the wait was 1.5 s so one poll sufficed). |
| 21 | 4 multilingual console | `tool_search` | discover translation search tools | 516 | 516 | 0 | Yes — returned `fs_grep` and `symbol_search`; other locale tools were called by exact name. | No. |
| 22 | 4 multilingual console | `tool_dispatch` -> `fs_grep` | find the translation key across six languages | 801 | 897 | -96 | No — one call showed all six languages. | No; before the six paths lacked the `console` and `locales` folder prefix (unusable from root), after they include it. |
| 23 | 4 multilingual console | `tool_dispatch` -> `fs_read` | read the English locale file | 408 | 408 | 0 | No. | No. |
| 24 | 4 multilingual console | `tool_dispatch` -> `fs_edit` | change the English string | 84 | 84 | 0 | No. | No. |
| 25 | 5 memory | `tool_search` | discover memory tools | 397 | 397 | 0 | Yes — returned only `memory_set`; `memory_search`/`memory_delete` were called by exact name. | No. |
| 26 | 5 memory | `tool_dispatch` -> `memory_set` | save the note | 586 | 586 | 0 | No. | Yes — `id` repeats `record.key`; `message` repeats action and key. |
| 27 | 5 memory | `tool_dispatch` -> `memory_search` | search for the note | 544 | 544 | 0 | No. | Yes — `id`/`key`/`title` repeat the key; `total`/`returned`/`limit`/`nextCursor` repeat inside `pagination`; zero `corrupt` carries a recovery sentence. |
| 28 | 5 memory | `tool_dispatch` -> `memory_delete` | delete the note | 47 | 47 | 0 | No. | No. |
| 29 | 6 federation | `tool_search` | discover HTTP request tool for admin API | 392 | 392 | 0 | No. | No. |
| 30 | 6 federation | `tool_dispatch` -> `http_request` | add the local test upstream | 1,661 | 786 | +875 | No — response 201 plus record body gave the id. | Yes before — full Express/CSP response headers (~875 chars) repeated on every call; after headers are omitted on a 2xx body. |
| 31 | 6 federation | `tool_dispatch` -> `http_request` | probe the upstream | 1,722 | 847 | +875 | No — response 200 plus ready record gave the pin/toolCount. | Yes before — same repeated response headers; after omitted. |
| 32 | 6 federation | `tool_search` | list the upstream tools | 382 | 382 | 0 | No — one call listed `docs__lookup`. | No. |
| 33 | 6 federation | `tool_dispatch` -> `http_request` | delete the upstream record | 1,272 | 399 | +873 | No — response 200 plus `deleted: true`. | Yes before — same repeated response headers; after omitted. |
| **Total** | **33 calls** | | | **15,576** | **12,643** | **+2,933** | | **-18.8%, 88.9 chars saved per call** |

## 2. Fixed places

| Place | Finding | Change and boundary | Measured effect |
| --- | --- | --- | ---: |
| `fs_grep` in `console/agent-env-mcp-server/src/tools/workspace.ts` | Paths were relative to the searched subdirectory (`calc.mjs`, `guide.md`, `de.json`), so using the returned path in `fs_read` or `fs_edit` from the workspace root was wrong. | Every match path is now relative to the workspace or sandbox root: the resolved real search target is prefixed with its root-relative path, and a root search stays unchanged. Tests in `agent-ux-gateway.test.ts` cover a nested workspace search whose returned path `fs_read` accepts, parent and subdirectory searches agreeing on that path, and a sandbox search whose returned path `fs_read` accepts with `scope: "sandbox"`. | -105 chars across calls 2, 16, 22 (longer paths cost characters, but remove the wrong-path result) |
| `http_request` in `console/agent-env-mcp-server/src/tools/http.ts` | Every call returned the full response header set, including ~875 chars of Express/CSP/security headers, even when a normal JSON body already held the answer; the same headers repeated on all three federation admin calls. | Response `headers` are omitted by default only when the response is 2xx, has a non-empty body, and the method is not HEAD. They stay on errors, empty bodies and HEAD, and `includeHeaders: true` forces them. Tests cover 200 JSON body (omitted), `includeHeaders: true` (kept), 204 empty body (kept) and 404 body (kept). Response fields are unchanged; the input gains the optional `includeHeaders` flag, and the full profile catalogue grows by 23 schema tokens (README and context-cost artifacts refreshed). | +2,623 chars saved across calls 30, 31, 33 |
| `test_run` / `test_rerun_failed` in `console/agent-env-mcp-server/src/tools/test.ts` | A structured passing run repeated its result three ways (`explanation`, TAP `output`, `displayCommand`), plus `outputChars`/`truncated` for the omitted output. | `compactTestOutcome` omits `displayCommand`, `explanation`, `output`, `outputChars` and `truncated` only when `summary !== null && ok`. Failures, timeouts and unstructured script runs keep them. Tests cover a passing node run (fields absent), a failing node run (explanation/output/displayCommand kept) and a script run with `summary: null` (output kept). | +415 chars saved on call 5 |

Total: **2,933 characters saved** (15,576 -> 12,643). The three fixed calls
saved 3,038 characters; the corrected `fs_grep` paths cost 105 characters.
Tool names and counts (382 / 52), 88 suites, and `_untrustedContent` are
unchanged. The optional `http_request.includeHeaders` input adds 23 schema
tokens to the research and full profiles; the generated README, tool snapshot,
context-cost model/hashes and site evidence were refreshed.

## 3. Left unchanged on purpose

- **`tool_search` multi-action queries** (calls 1, 6, 15, 21, 25) return one
  leader and `dropped` counts instead of every action's tool. That is the R345
  75% cutoff and ranking contract; changing it would alter search ranking and
  thresholds. The agent used exact tool names after the first lookup, and the
  table records these second calls.
- **Git command output** (`git_diff` header, `git_log` hash/shortHash,
  `git_branch` and `git_commit` output) repeats parts of adjacent fields. It is
  standard Git output and carries file-change information, so it stays.
- **Memory compact hit fields and pagination** (`id`/`key`/`title`,
  `pagination`, zero `corrupt`) repeat data. The existing `agent-ux-results`
  tests and output schema require those fields; trimming them would break the
  published result contract and existing consumers.
- **`process_logs` process summary** repeats the `process_start` fields. A
  standalone poll needs the status, exit code and log count; the per-poll
  summary is kept.
- **`fs_grep` pattern echo** and `_untrustedContent` stay unchanged.

## 4. Gates

Gates on the final rebased tree: from `console/`, `npm test`, `npm run lint`,
`npm run build`, `npm run i18n:gate`, `npm run security:scan` and
`npm run verify:generated`; from the repository root,
`MCP_AIO_DIR=. npm run check:facts`; from `agent-env-mcp-server/`,
`npm run verify:docs`. Proof is tracked with `git add -f`.
