# R427 (T155): MCP Apps opt-in view state and real tool entrypoints

Date: 2026-12-21. Repository: `mcp-aio`, branch `main`, console version `0.1.75` (not bumped). No publish, tag or force push. Round-38 item T155 maps to R427 in the task table. The eight MCP Apps views now save small versioned UI state through `ui/set-view-state` when the host advertises `hostCapabilities.viewState`, restore it from `hostContext.viewState`, and ignore corrupt or foreign state; nine real tools callable with `{}` declare `_meta.ui.entrypoints`. 392 tools in 52 groups, 20 hosts, 7 profiles, 8 views, 88 suites, setup defaults and capability defaults stay unchanged.

## 1. ext-apps v2.2.0 protocol checked

Sources read on 2026-12-21:

- ext-apps v2.2.0 release (published 2026-12-16):
  <https://github.com/modelcontextprotocol/ext-apps/releases/tag/v2.2.0>
- view-state PR #844 (merged 2026-12-16):
  <https://github.com/modelcontextprotocol/ext-apps/pull/844>
- entrypoints PR #847 (merged 2026-12-16):
  <https://github.com/modelcontextprotocol/ext-apps/pull/847>
- draft specification:
  <https://github.com/modelcontextprotocol/ext-apps/blob/main/specification/draft/apps.mdx>
- generated schema:
  <https://github.com/modelcontextprotocol/ext-apps/blob/main/src/generated/schema.ts>

Wire shapes used:

- `HostCapabilities.viewState?: { maxBytes: number; readOnly?: boolean }`; `HostContext.viewState?: Record<string, unknown> | null`.
- View -> host request `ui/set-view-state` with `params: { state: Record<string, unknown> | null }`; success result is `{}` and unknown result fields must be ignored; errors are `-32602` (state cannot or will not be stored) or `-32603` (cannot be stored now). The view MUST NOT send unless the host advertised `hostCapabilities.viewState`, and SHOULD NOT send when `readOnly: true`.
- `_meta.ui.entrypoints` is a list of typed objects (`{ type: string, ... }`), with `global` and `thread` defined by the spec. It has an effect only on a tool with a UI resource. The host calls the tool with `{}` when the user opens the entry.

## 2. Changes shipped

- `console/agent-env-mcp-server/src/mcp-apps/views.ts`: shared `COMMON_JS` for all eight views adds opt-in view state. The state is `{ version: 1, scrollY }`, JSON-safe, with `scrollY` clamped to `0..10000000` and a local 2048-byte cap limited by the host's `maxBytes` (UTF-8 JSON length). A scroll event schedules a save after 180 ms through `ui/set-view-state` only when `hostCapabilities.viewState` is advertised and not read-only; oversized state is rejected locally without a request; save errors are swallowed and never break the view. On reopen, `hostContext.viewState` is validated as untrusted input (plain object, `version === 1`, finite non-negative numeric `scrollY`), unknown fields are dropped, corrupt or foreign-version state is ignored, and the scroll position is reapplied after the tool result renders. Hosts without view-state support receive no request and keep today's behaviour.
- `console/agent-env-mcp-server/src/mcp-apps/spec.ts`: added `MCP_APPS_GLOBAL_ENTRYPOINT`, `MCP_APPS_TOOL_ENTRYPOINTS` and `mcpAppsEntrypointsFor()`; `mcpAppsUiMeta()` accepts validated entrypoints and only includes them when non-empty; `mcpAppsAttachedMeta()` passes the real entrypoint for each attached tool. `MCP_APPS_TOOL_ENTRYPOINTS` has the nine real tools whose view opens with `{}`: `mcp_apps_status`, `mcp_apps_budget`, `task_list`, `memory_list`, `skill_list`, `knowledge_vault_list`, `rag_collections`, `test_failures`, `sandbox_list`. `mcp_apps_diff` (requires `path`) and `knowledge_context` (requires `query`) declare none. `installMcpAppsToolMeta` still strips all `_meta.ui` (including entrypoints) for hosts without MCP Apps and with `AGENT_ENV_MCP_APPS=off`.
- `console/agent-env-mcp-server/src/mcp-apps/tools.ts`: the three MCP Apps tools pass their real entrypoint mapping through `mcpAppsToolMeta()`.
- `console/tests/mcp-apps.test.ts`: existing entrypoint assertions replaced with real-entrypoint checks; added offline R427 checks over all eight views for save/restore round-trip, read-only restore/no-save, oversized rejection and scroll clamping, corrupt/foreign-version ignored with normal render, host without state support fallback, and entrypoint names matching real tools callable with `{}`. Existing eight-view, CSP, no-network, no-download/no-navigation, third-party and off-switch guards stay green. No network is added.
- `console/docs/mcp-apps.md`: new "View state and entrypoints (R427 / T155)" section, updated display-mode tool-metadata note and tests list.
- `console/CHANGELOG.md`: one Unreleased entry for R427.
- `console/docs/continuous-improvement-tasks.json`: T155/R427 marked landed, round 38 landed count 4, tests and notes updated.

## 3. Tests

Focused offline suite on 2026-12-21 (before the full gates):

- `cd console && ./node_modules/.bin/tsx tests/mcp-apps.test.ts` -> exit 0 (`ALL MCP APPS TESTS PASSED`).

Coverage in the existing `console/tests/mcp-apps.test.ts` suite (no new suite; 88 suites stay 88):

- save then restore round-trip for all eight views: scroll event sends `ui/set-view-state` with `{ state: { version: 1, scrollY } }`, restore comes from `hostContext.viewState`, re-applied after render, unknown fields dropped;
- read-only host state restores but the view sends no request;
- oversized serialized state rejected before any request; oversized scroll clamped to `10000000`;
- corrupt, wrong-type and foreign-version state ignored; view still renders;
- host without `hostCapabilities.viewState` sends no request, no error, normal render;
- entrypoint metadata matches the nine real tool names and excludes `mcp_apps_diff` / `knowledge_context`; each entrypoint tool is callable with `{}`; off switch strips entrypoints; non-MCP-Apps `tools/list` carries no `_meta.ui`.

## 4. Local gates

Final pull before commit: `git pull --rebase --autostash origin main` moved the base from `79fb23f3` to `327f1b27` (upstream R425 skills availability, R426 connected-no-tools checklist and CI proof, R417b proof and site auto-update). Upstream changes were kept; conflicts in `console/CHANGELOG.md` (both R426 and R427 entries kept), `console/docs/continuous-improvement-tasks.json` (round 38 landed count 6; upstream R425/R426 notes plus R427 sixth delivery) and `console/docs/proof-security/dependency-scan.md` (regenerated by the scan) were resolved. Full `npm test` was run once before the rebase and again on the final rebased tree.

Full gates on 2026-12-21 on the final rebased tree:

- `cd console && npm test` -> exit 0 (`NPM_TEST_EXIT:0`; all suites passed, including the new R427 checks in `tests/mcp-apps.test.ts`).
- `cd console && npm run lint` -> exit 0 (`tsc --noEmit`).
- `cd agent-env-mcp-server && npm run verify:docs` -> exit 0 (29 files, 171 relative and repository links, 59 with an anchor, every link and anchor resolves, numbers match).
- `npm run check:facts` -> exit 0 (`facts match: 0.1.75 with 392 tools in 52 groups, 20 hosts, 88 test suites, 7 client profiles`).
- `cd console && npm run verify:generated` -> exit 0 (`PASS verify:generated: 14/14 artifacts fresh`; upstream site auto-update accounts for the 14th artifact).
- `cd console && npm run security:scan` -> exit 0 (`security:scan high=0 medium=113 files=391 packages=394 poisoningTools=382 poisoningSkills=7 poisoningBridge=0 poisoningBlocking=0 poisoningWarnings=0 surfacePin=match surfaceManifest=match report=docs/proof-security/dependency-scan.md`); it refreshed `console/docs/proof-security/dependency-scan.md` source lines from 196301 to 196453, committed with this change.
- `git diff --check` -> exit 0.

## 5. Commit, push and CI

Commit `67f6bb23` (`R427: add opt-in MCP Apps view state and tool entrypoints`) was pushed to `main`; the push started [ci.yml run 50840161966](https://github.com/LukaszZAtos/mcp-aio/actions/runs/50840161966) automatically (event `push`, created 2026-12-21T15:58:06Z). No manual `workflow_dispatch` was needed. Result: **failure**, **19/23 jobs success**.

The four failed jobs are inherited from upstream `23765aa2` and are identical in its [ci.yml run 50837751101](https://github.com/LukaszZAtos/mcp-aio/actions/runs/50837751101):

- `Operator console`, step `Memory recall gate` (job `156909920697`): `GATE rag recall@1: actual=0.525 limit>=0.65 FAIL`; recall@5 0.875 passed, median 15.699 ms and p95 19.586 ms passed, `corpus_files=508 corpus_chunks=5981`. This is the R408 vector-memory gate inherited from the other chat's work; R427 does not change RAG ranking, the frozen recall set or any threshold. The upstream run failed the same job with the same recall@1.
- `Node 20`, `Node 22`, `Node 24`, step `Build and run the end-to-end suite` (jobs `156909921586`, `156909921401`, `156909921383`): `agent-env-mcp-server/scripts/doctor-config.test.mjs:1289` expects `vscode.hostMatrix.support.skills === 'yes'` and gets `'partial'`. Upstream R425 (`23765aa2`) changed the VS Code skills value to `partial` in `agent-env-mcp-server/src/lib/host-matrix.ts` without updating this test; the same three jobs failed in upstream run 50837751101. R427 does not touch the host matrix or this test; upstream follow-up `51e98615` (`R425: align doctor host-matrix test with VS Code skills partial`) later landed the test alignment.

The `Site version` workflow [run 50840161926](https://github.com/LukaszZAtos/mcp-aio/actions/runs/50840161926) failed its two jobs (`Deploy production site`, `Page against the repository`) because the Freebuff Sites production deploy permission/token is missing (`GITHUB_TOKEN` cannot deploy). `Distribution` (50840162091), `Server startup and memory gate` (50840162024) and `Lighthouse` (50840161910) completed with success. No failure is caused by R427; no deploy workflow or site was changed.
