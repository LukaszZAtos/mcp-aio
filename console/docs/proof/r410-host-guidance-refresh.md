# R410: host guidance refresh

Date: 2026-12-21. Repository: `mcp-aio`, branch `main`, console version
`0.1.75` (measured by `check:facts`; not bumped). No publish, tag or force
push. No deploy workflow, release keys, site, console UI, auto-update or
federation code was changed. 382 tools in 52 groups, 88 suites, 7 client
profiles, 20 hosts and all gates/thresholds stay unchanged. The request calls
this round-36 item T133; the task table records T133 as R405, so this proof
uses the requested R410 number without changing the task table id.

## 1. Sources checked (all read 2026-12-21)

| Host row | Claim checked | Source URL read | Release / changelog date | Result |
| --- | --- | --- | --- | --- |
| Claude Code (`claude-code`) | 2.1.353 | https://github.com/anthropics/claude-code/releases/tag/v2.1.353 | 2026-12-18 | verified |
| Codex (`codex`) | 0.179.0; lazy stdio start | https://github.com/openai/codex/releases/tag/rust-v0.179.0 and https://developers.openai.com/codex/changelog | 2026-12-17 | verified |
| Codex (`codex`) | lazy stdio start since 0.172.0 | https://github.com/openai/codex/releases/tag/rust-v0.172.0 | 2026-11-24 | verified (not 0.179.0) |
| Goose (`goose`) | 1.64.0 | https://github.com/aaif-goose/goose/releases/tag/v1.64.0 | 2026-12-17 | verified |
| VS Code (`vscode`) | 1.151.1; 1.151.0 notes | https://code.visualstudio.com/updates/v1_151 | 1.151.0 on 2026-12-15; patch 1.151.1 on 2026-12-19 | verified |
| Copilot CLI (`copilot-cli`) | 1.0.129 | https://github.com/github/copilot-cli/releases/tag/v1.0.129 | 2026-12-18 | verified; 1.0.130-0/-1 prereleases not verified |
| OpenClaw (`openclaw`) | 2026.12.17 | https://github.com/openclaw/openclaw/releases/tag/v2026.12.17 | 2026-12-21 | verified; changelog lists no MCP entries |
| OpenClaw (`openclaw`) | 2026.12.16 MCP changes | https://github.com/openclaw/openclaw/releases/tag/v2026.12.16 | 2026-12-19 | verified |
| OpenCode (`opencode`) | 2.6.4; skills by default | https://opencode.ai/changelog | 2.6.4 on 2026-12-18; 2.6.0 on 2026-12-17 | verified |
| Antigravity (`antigravity`) | App 2.39.0 / CLI 1.6.1 | https://github.com/google-antigravity/antigravity-cli/releases/tag/1.6.1 | 2026-12-18 | verified |
| Claude Desktop (`claude-desktop`) | latest 19.39161.4; verified build 18.35363.2 | https://claude.com/docs/cowork/changelog | 2026-12-18 | latest release verified; 19.39161.4 not probed, marked unverified |
| Hermes Agent (`hermes`) | latest v1.0.8; verified MCP build 1.0.0 | https://github.com/NousResearch/hermes-agent/releases/tag/v1.0.8 | release 2026-12-19, published 2026-12-20 | latest release verified; v1.0.8 not probed, marked unverified |
| MCP Inspector (`inspector`) | 2.20.0 | https://github.com/modelcontextprotocol/inspector/releases/tag/2.20.0 | 2026-12-18 | verified; no newer release listed |
| Gemini CLI (`gemini-cli`) | stable 0.74.1 | https://github.com/google-gemini/gemini-cli/releases/tag/v0.74.1 | 2026-12-17 | stable verified; 0.75.0-preview.1/nightlies prerelease, not verified |
| Devin Desktop (`windsurf`) | 3.17.16 | https://docs.devin.ai/release-notes/overview | 2026-12-17 | verified row retained; no newer Desktop release shown |
| Zed (`zed`) | 1.33.0 | https://github.com/zed-industries/zed/releases/tag/v1.33.0 | 2026-12-16 | verified; 1.34.0-pre prerelease, not verified |
| Grok Build (`grok-build`) | 2.0.15 | https://x.ai/build/changelog | page updated 2026-12-09; lists 2.0.13 (2026-12-05) | unverified: 2.0.15 not shown on its changelog |
| Cursor (`cursor`) | 3.33.23 | https://mcpclients.dev/clients/cursor/ | checked 2026-12-08 | unverified on 2026-12-21: cursor release notes did not confirm 3.33.23; prior source retained |
| Kiro (`kiro`) | Kiro CLI 3.10.3 | https://kiro.dev/docs/cli/mcp | not a release page | unverified: no public release page reachable; 3.10.3 retained from 2026-12-18 |
| Continue (`continue`) | 2.0.0 final | https://mcpclients.dev/clients/continue/ | 2026-12-14 | unverified: final 2.0.0, repository read-only; no newer release page |
| Postman (`postman`) | 12.40.2 | https://mcpclients.dev/clients/postman/ | 2026-12-09 | unverified: no public versioned release page read; prior claim retained |
| Microsoft 365 Copilot (`microsoft-365-copilot`) | 2026-12-09 docs date | https://learn.microsoft.com/en-us/microsoft-365-copilot/extensibility/plugin-mcp-apps | 2026-12-09 | unverified date-based docs claim, no product version; retained |

## 2. Changed rows (old and new version strings)

| Host | Old version string | New version string | Other row changes |
| --- | --- | --- | --- |
| Goose (`goose`) | verified `1.62.0` | verified `1.64.0` (min `1.62.0` stays) | `checkedAt` 2026-12-18 (global) -> `2026-12-21`; `coversThrough: '2026-12-17'`; v1.64.0 notes: legacy stdio handshake retry (#13956), `CallToolResult._meta` for MCP App results over ACP (#14150), Unicode-tag sanitization of MCP tool definitions at discovery (#14059); live-tool-list known bug range `1.62.0-1.64.0` |
| Codex (`codex`) | verified `0.179.0` (unchanged) | verified `0.179.0` | `checkedAt` 2026-12-19 -> `2026-12-21`; `coversThrough: '2026-12-17'`; missing lazy stdio note added: **0.172.0** (2026-11-24, #62366), optional stdio servers with a cached tool list start on the first tool call; `mcp_lazy_stdio_startup` stable and on, `false` restores thread start; 0.179.0 additional MCP fixes |
| Claude Code (`claude-code`) | verified `2.1.353` (unchanged) | verified `2.1.353` | `checkedAt` 2026-12-19 -> `2026-12-21`; `coversThrough: '2026-12-18'`; missing app-only tools note added: `_meta.ui.visibility: ["app"]` stays hidden from the model, local Mods `$.mcp.call` takes `{ asApp: true }`; list-change and notification-stream fixes |
| VS Code (`vscode`) | verified `1.149.0` | verified `1.151.1` | `checkedAt` 2026-12-18 (global) -> `2026-12-21`; `coversThrough: '2026-12-19'`; 1.151.0 (2026-12-15) no MCP protocol change; recommendation text 1.149.0 -> 1.151.1 |
| Copilot CLI (`copilot-cli`) | verified `1.0.128` | verified `1.0.129` | `checkedAt` 2026-12-18 -> `2026-12-21`; `coversThrough: '2026-12-18'`; `.copilot/mcp-config.json`, `auth.redirectPath`, tool search for MCP, policy refresh recovery |
| OpenClaw (`openclaw`) | verified `2026.12.15` | verified `2026.12.17` | `checkedAt` 2026-12-18 -> `2026-12-21`; `coversThrough: '2026-12-21'`; 2026.12.16 MCP App approval review, app-connection teardown and webhook fixes; 2026.12.17 changelog no MCP entries |
| OpenCode (`opencode`) | verified `2.5.1`; Skills `partial` | verified `2.6.4`; Skills `yes` | `checkedAt` 2026-12-18 -> `2026-12-21`; `coversThrough: '2026-12-18'`; 2.6.0 connected MCP server skills `<server>:<skill>` by default; 2.6.4 Entra `{tenantid}` issuer templates and 10 s MCP connection grace |
| Google Antigravity (`antigravity`) | verified `App 2.39.0 / CLI 1.5.29` | verified `App 2.39.0 / CLI 1.6.1` | `checkedAt` 2026-12-18 -> `2026-12-21`; `coversThrough: '2026-12-18'`; CLI 1.6.1 Agent Plugins 1.1, OAuth URL validation, HTTP/2 keepalive and bounded Streamable HTTP teardown |
| Claude Desktop (`claude-desktop`) | verified `18.35363.2` (unchanged) | verified `18.35363.2`; latest release text `19.39161.1` -> `19.39161.4` | `checkedAt` 2026-12-18 -> `2026-12-21`; `coversThrough: '2026-12-18'`; `unverifiedReason` added for 19.39161.4 (not probed) |
| Hermes Agent (`hermes`) | verified `1.0.0` (unchanged) | verified `1.0.0`; latest release text `v1.0.7` -> `v1.0.8` | `checkedAt` 2026-12-18 -> `2026-12-21`; `coversThrough: '2026-12-20'`; `unverifiedReason` added for v1.0.8 (not probed) |
| MCP Inspector (`inspector`) | verified `2.20.0` (unchanged) | verified `2.20.0` | `checkedAt` 2026-12-18 -> `2026-12-21`; `coversThrough: '2026-12-18'`; 2.20.0 publish date note |
| Gemini CLI (`gemini-cli`) | verified `0.74.1` (unchanged) | verified `0.74.1` | `checkedAt` 2026-12-18 -> `2026-12-21`; `coversThrough: '2026-12-17'`; prerelease note (0.75.0-preview.1, nightlies) |
| Zed (`zed`) | verified `1.33.0` (unchanged) | verified `1.33.0` | `checkedAt` 2026-12-18 -> `2026-12-21`; `coversThrough: '2026-12-16'`; 1.34.0-pre not verified |
| Devin Desktop (`windsurf`) | verified `3.17.16` (unchanged) | verified `3.17.16` | `coversThrough: '2026-12-17'` added; `checkedAt` stays 2026-12-19 |
| Grok Build (`grok-build`) | verified `2.0.15` (retained as unverified) | verified `2.0.15` (unverified) | `unverifiedReason` added: changelog lists 2.0.13 (2026-12-05), not 2.0.15 |

Host count stays 20; no host was added or removed; setup defaults are
unchanged. Matrix and host pages keep the exact URLs and the read date
2026-12-21 in the new "Dated source reads" table in `console/docs/host-matrix.md`
and in the updated `Host support` sections.

## 3. Notes added

- **Codex lazy stdio start:** optional stdio MCP servers with a cached tool list
  start on their first tool call, not with the thread. This arrived in Codex
  **0.172.0** (2026-11-24, PR #62366), not in 0.179.0; the flag
  `mcp_lazy_stdio_startup` is stable and on by default (`false` under
  `[features]` restores thread start). Without a cached list the server starts
  with the thread; the first lazy call pays the startup cost and startup errors
  surface mid-session. Added to `protocolNote`, `hostMatrixRecommendations`
  (`doctor --host codex` advice) and `console/docs/hosts/codex.md`.
- **Claude Code app-only tools:** 2.1.353 adds `{ asApp: true }` to the local
  Mods API `$.mcp.call` to call MCP tools marked app-only
  (`_meta.ui.visibility: ["app"]`), which stay hidden from the model. The
  release note documents a local API option, not a wire marker. 2.1.353 also
  fixes missed MCP tool list changes during a tool call and HTTP MCP calls that
  failed when only the notification stream dropped. Added to `protocolNote`,
  `hostMatrixRecommendations` (`doctor --host claude-code` advice) and
  `console/docs/hosts/claude-code.md`.
- **Goose v1.64.0:** retries the legacy stdio handshake after disconnect
  (#13956), preserves `CallToolResult._meta` for MCP App tool results over ACP
  (#14150), sanitizes Unicode tags in MCP tool definitions at discovery
  (#14059); no discovery change and no `subscriptions/listen` on 2026-07-28.
- **Other post-18-December guidance:** Copilot CLI 1.0.129 project config
  `.copilot/mcp-config.json`, `auth.redirectPath` and MCP tool-search/status
  changes; OpenClaw 2026.12.16 MCP App approval review and webhook/app
  connection fixes; OpenCode 2.6.0 MCP server skills by default (Skills becomes
  `yes`) and 2.6.4 Entra issuer templates; Antigravity CLI 1.6.1 OAuth URL
  validation and Streamable HTTP keepalive/teardown; VS Code 1.151.1 patch
  with 1.151.0 notes; Claude Desktop 19.39161.4 (unprobed); Hermes v1.0.8
  (unprobed); Inspector 2.20.0 publish date; Gemini CLI 0.75 previews and Zed
  1.34.0-pre marked prerelease/not verified; Grok Build 2.0.15 marked
  unverified because its changelog lists 2.0.13.

## 4. Staleness check (one check, no network)

`HostMatrixEntry` now has optional `coversThrough` (the newest host release
date the row claims to cover) and `unverifiedReason`. `host-matrix.ts` exports
`hostMatrixCoverageError(entry)`, and the existing host suite
`console/tests/host-smoke.test.ts` (88 suites stay 88) runs one check for every
row that has `coversThrough`: the row's effective `checkedAt` must not be older
than `coversThrough`. It fails with one clear message:

```
R410: <name> (<host>) is dated <checkedAt> but claims to cover host releases through <coversThrough>; re-read the row sources or lower coversThrough
```

The suite also validates `coversThrough` as a real ISO date not in the future,
checks that the dated source table in `host-matrix.md` has all 20 hosts with
`read 2026-12-21`, and asserts the staleness function with a synthetic stale
row (`Goose (goose)`, `checkedAt` 2026-12-16, `coversThrough` 2026-12-17)
returns exactly:

```
R410: Goose (goose) is dated 2026-12-16 but claims to cover host releases through 2026-12-17; re-read the row sources or lower coversThrough
```

No network is used by the check. `doctor --host <id> --json` now carries
`coversThrough` and `unverifiedReason`; the text output adds an unverified
claim line through `host advice`.

## 5. Local checks

Focused check: `cd console && npx tsx tests/host-smoke.test.ts` - exit 0
(`PASS R103 host smoke...`, 5389 ms).

| Gate | Result |
| --- | --- |
| `cd console && npm run lint` | exit 0 |
| `cd console && npm run build` | exit 0 |
| `cd console && npm run i18n:gate` | exit 0 |
| `cd agent-env-mcp-server && npm run verify:docs` | exit 0 |
| `MCP_AIO_DIR=. npm run check:facts` | exit 0; 0.1.75, 382 tools / 52 groups, 20 hosts, 88 suites, 7 profiles |
| `cd console && npm run verify:generated` | exit 0, 11/11 artifacts fresh |
| `cd console && npm run security:scan` | exit 0; high=0 medium=113 files=385 packages=391 poisoningTools=382 surfacePin=match surfaceManifest=match |
| `cd console && npm test` | exit 0; 88 suites (CI result below) |
| Memory load `npx tsx scripts/memory-load.mts --calls=300 --sessions=50 --step=50 --no-write --json` | exit 0, 3/3 PASS: rssAfter100Mb=132.38 (limit 450), growthFinalVs100Pct=4.82 (limit 15), rssAfterGcVsStartPct=15.41 (limit 20) |
| Recall gate `npx tsx scripts/memory-recall-eval.mts --gate --no-json` | exit 0, 4/4 PASS: recall@1 0.75 (>=0.65), recall@5 0.9 (>=0.85), median 19.824 ms (<=250), p95 22.36 ms (<=400) |
| `cd agent-env-mcp-server && npm run build` + `doctor --host <id> --json` | exit 0; Goose checkedAt 2026-12-21 / 1.64.0 / coversThrough 2026-12-17; Codex checkedAt 2026-12-21 / coversThrough 2026-12-17 / lazy note present; Claude Code checkedAt 2026-12-21 / app-only note present; Claude Desktop unverifiedReason present |

## 6. CI

Implementation commit: `72d988c8` (first push). Its CI run
(https://github.com/LukaszZAtos/mcp-aio/actions/runs/50803995968) and manual
`ci.yml` dispatch (https://github.com/LukaszZAtos/mcp-aio/actions/runs/50804031950)
failed the three Node jobs because the existing R197 test in
`agent-env-mcp-server/scripts/doctor-config.test.mjs` expected the old
`checkedAt` dates and versions. Fix commit `987be4e7` updates those test
expectations and adds a `checkedAt >= coversThrough` assertion. Focused check
`cd agent-env-mcp-server && node --test scripts/doctor-config.test.mjs`:
exit 0, 17/17 pass.

Final commit: `987be4e7` (pushed to `main` after `git pull --rebase`).

- Push CI run: https://github.com/LukaszZAtos/mcp-aio/actions/runs/50805898610
  - result: **completed / success**, 23/23 jobs success (Node 20, Node 22, Node 24,
    Documentation claims, Dependency and surface scan, Host install matrix,
    Official client interoperability, Console container image, Real Chromium,
    Server memory load, Root site included).
- Manual `ci.yml` dispatch on `main` (requested):
  https://github.com/LukaszZAtos/mcp-aio/actions/runs/50805910592
  - result: **completed / success** (ran on `main` head `832dcf7a`, which includes
    `987be4e7`).
- Separate site deploy workflow (`Site version`) remains red on the missing
  deploy credential; no deploy workflow, key or site file was changed in R410.
