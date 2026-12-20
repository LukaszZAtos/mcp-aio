# R407: host capability addendum refresh

Date: 2026-12-20. Repository: `mcp-aio`, branch `main`, console version
`0.1.75` (measured by `check:facts`; not bumped). No publish, tag or force
push. Round-36 item T135 maps to R407 in the task table. Documentation and
checks only: 382 tools in 52 groups, 88 suites, 20 hosts, host ids, setup
defaults and all gates/thresholds stay unchanged. Sampling stays off by
default (`AGENT_ENV_SAMPLING_ENABLED=0`, decisions D7/D22).

## 1. Sources checked (all read 2026-12-20)

| Source | Date | What it documents |
| --- | --- | --- |
| [Claude Code 2.1.353](https://github.com/anthropics/claude-code/releases/tag/v2.1.353) | 2026-12-18 | App-only tools marked `_meta.ui.visibility: ["app"]` stay hidden from the model and the local Mods `$.mcp.call` API takes `{ asApp: true }`; fixes missed tool-list changes during calls. |
| [Claude Code MCP docs](https://code.claude.com/docs/en/mcp) | read 2026-12-20 | Form and URL elicitation, resources, prompts, interactive `list_changed` refresh; Events opt-in public beta (`CLAUDE_CODE_EXPERIMENTAL_MCP_EVENTS=1`, v2.1.349+, 2026-07-28 HTTP/stdio only). |
| [Inspector advisory GHSA-6977-jcvm-w66h](https://github.com/modelcontextprotocol/inspector/security/advisories/GHSA-6977-jcvm-w66h) | published 2026-12-11, patched 2.19.0 / 1.0.9 | App host must reject app `tools/call` when visibility excludes `"app"`; absent defaults to `["model", "app"]`; explicit `["model"]` or `[]` refused. |
| [Inspector configuration docs](https://modelcontextprotocol.io/docs/2026-07-28/tools/inspector/configuration) | read 2026-12-20 | `elicitCapability`, `autoRefreshOnListChanged` (default false), resources and prompts lists and flags. |
| [Goose v1.64.0](https://github.com/aaif-goose/goose/releases/tag/v1.64.0) | 2026-12-17 | Preserves `CallToolResult._meta` over ACP (#14150), sanitizes Unicode tags in tool definitions (#14059), retries legacy stdio handshake (#13956); no `subscriptions/listen` change. |
| [mcpclients.dev Goose probe](https://mcpclients.dev/clients/goose/) | checked 2026-12-08 | Live tool lists partial (2025-11-25 fallback only), elicitation form-only, Apps Desktop-only, Sampling untracked. |
| [VS Code issue #349603](https://github.com/microsoft/vscode/issues/349603) | opened 2026-11-21, open 2026-12-20 | Open Configure Tools picker keeps a stale tool list after `tools/list_changed`; closing and reopening shows current rows; server side cleared. |
| [VS Code MCP docs](https://code.visualstudio.com/docs/copilot/customization/mcp-servers) | read 2026-12-20 | MCP input requests; MCP Apps interactive results experimental; resources and prompts. |
| [Cursor IDE 3.31 release notes](https://cursor.com/docs/release-notes/ide) | 2026-11-20 | Tool search matches description words; MCP Apps in agent chat call tools on their own server without approval; "tools their server hides from apps stay off-limits". |
| [mcpclients.dev Cursor probe](https://mcpclients.dev/clients/cursor/) | checked 2026-12-08 | Prompts, resources, roots, elicitation (form only) and Apps supported; live tool lists partial (2025-11-25 only). |
| [Codex changelog](https://developers.openai.com/codex/changelog) | 2026-12-17 | Lazy stdio MCP startup with cached lists, shared MCP connections, transient HTTP startup retry (#67948); live lists still behind `mcp_tool_list_changed`. |
| [ext-apps issue #738](https://github.com/modelcontextprotocol/ext-apps/issues/738) | open 2026-12-20 | Proposed host-attested app-origin marker `_meta["io.modelcontextprotocol/ui"] = { "initiator": "app" }`; no host documents it. |
| [Postman MCP docs](https://learning.postman.com/docs/use/send-requests/protocols/mcp-requests/create/) | read 2026-12-20 | Text and `structuredContent` result works; Apps partial because Postman does not declare `io.modelcontextprotocol/ui`. |
| Gemini CLI host page (`console/docs/hosts/gemini-cli.md`) | 2026-12-18 | 0.74.1 (2026-12-17): tools, resources and prompts only; open issues #30500, #30522, #30745. |
| [mcpclients.dev board](https://mcpclients.dev/) | board 2026-12-14 | Baseline for the 8-column capability table. |

The app-origin marker is `undocumented` for all 20 hosts. Claude Code's
`{ asApp: true }` is a local Mods API option, not a documented wire marker.

## 2. Changes shipped

- `console/docs/host-capabilities.md`:
  - adds `Source date: **2026-12-20**.` as the staleness marker;
  - keeps the main capability table at exactly 20 hosts × 8 columns;
  - updates VS Code Live tool lists to `partial` with issue #349603, Inspector
    Elicitation and Live tool lists to `partial` with dated docs, and attaches
    dated December sources to Claude Code, Codex, Cursor, Goose and Inspector;
  - adds a "December 2026 host changes" section and a 20-host × 10-column
    detail table with columns for `_meta.ui.visibility` / `["app"]`,
    app-origin marker, structured output, elicitation, sampling, resources,
    prompts, not supported / limits and dated source; unknown cells are
    `undocumented`;
  - keeps Sampling `unknown` in the 8-column table and states sampling stays
    off by default with D7/D22 and SEP-2577.
- `console/tests/host-smoke.test.ts` (existing suite, 88 suites stay 88):
  - parses `Source date` and collects explicit dated supporting sources from
    `round36-2026-12.md`, `mcp-apps.md`, `host-matrix.md`, host pages,
    `host-matrix.ts` (`HOST_MATRIX_CHECKED`, `checkedAt`); fails when the
    document date is older than the newest supporting source;
  - asserts the 20-host detail table, its 10 columns, allowed values, dated
    sources, and citations for Goose v1.64.0, VS Code #349603, Cursor IDE 3.31
    and ext-apps issue #738.
- `console/docs/events.md`: adds a short "Host Events coverage (R407)" section
  in the existing style, pointing to `host-matrix.md` and
  `host-capabilities.md` and noting the Claude Code opt-in beta.
- `console/CHANGELOG.md`: adds the R407 / T135 Unreleased entry.

No host count, host id, setup default, tool, group or threshold changed.

## 3. Local checks

Focused check: `cd console && npx tsx tests/host-smoke.test.ts` passed
(`PASS R103 host smoke...`, exit 0; 4461 ms after rebase).

All gates passed locally on 2026-12-20. They were run before the pull and
rerun after rebasing onto `origin/main` (`f2b4c1bf`, which brought the R406
T134 changes); the final results are:

| Gate | Result |
| --- | --- |
| `cd console && npm test` | exit 0 in both runs (88 suites; host smoke `PASS R103 host smoke...`) |
| `cd console && npm run lint` | exit 0 |
| `cd console && npm run build` | exit 0 |
| `cd console && npm run i18n:gate` | exit 0 |
| `cd agent-env-mcp-server && npm run verify:docs` | exit 0; 29 files, every link/anchor/number matches, proof heading maps to R407 |
| `MCP_AIO_DIR=. npm run check:facts` | exit 0; version 0.1.75, 382 tools / 52 groups, 20 hosts, 88 suites, 7 profiles |
| `cd console && npm run verify:generated` | exit 0 |
| `cd console && npm run security:scan` | exit 0; high=0 medium=113 files=381 packages=391 poisoningTools=382 surfacePin=match surfaceManifest=match |
| `cd console && npx tsx scripts/bench-server.mts --startup-gate --no-write --json` | exit 0; coldStartMs=455.52 (limit 675), rssAfterStartMb=103.57 (limit 218), rssAfter100CallsMb=133.68 (limit 270) |
| `cd console && npx tsx scripts/memory-load.mts --calls=300 --sessions=50 --step=50 --no-write --json` | exit 0; 3/3 checks ok (rssAfter100Mb=133.39/450, growthFinalVs100Pct=3.85/15, rssAfterGcVsStartPct=15.38/20) |
| `cd console && npx tsx scripts/memory-recall-eval.mts --gate --no-json` | exit 0; 4/4 thresholds met (recall@1=0.75, recall@5=0.925, median=28.075 ms, p95=35.553 ms) |

The startup run wrote one untracked timing JSON file in the agent UX proof
folder despite `--no-write`; it was removed. No version bump, publish, tag or
push force.

## 4. CI

- Push `e0d138d8` started `ci.yml` push run
  [50669950013](https://github.com/LukaszZAtos/mcp-aio/actions/runs/50669950013):
  completed with conclusion `success`, 23/23 jobs successful.
- A manual `workflow_dispatch` run 50669990663 was queued before the push run
  appeared; it was cancelled as a duplicate after the push run passed.
- Check-runs for `e0d138d8` include the three known site failures (`Page against
  the repository`, `Scores against the budget`, `Deploy production site`); the
  CI workflow jobs are all successful. The site failures are the existing
  missing Freebuff Sites deploy credential recorded in R337/R409.
