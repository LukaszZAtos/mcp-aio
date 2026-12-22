# R209 — host matrix without `unknown` (Z1 round 23, G1)

**Date:** 2026-12-18
**Scope:** fill the eight host rows that had `unknown` in
`console/agent-env-mcp-server/src/lib/host-matrix.ts` (mirrored in
`agent-env-mcp-server/src/lib/host-matrix.ts`), update
`console/docs/host-matrix.md`, `console/docs/hosts/*.md`, `doctor --host` and
`setup --host` advice, and extend the consistency test in
`console/tests/host-smoke.test.ts`.

No new MCP tool, no dependency change, no version bump: 0.1.72, 385 tools in 52
groups, 88 suites, 7 profiles.

## Matrix after R209

| Host | Min / verified | Apps | CC | EMA | Skills | Tasks | Events | Era | Main sources |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| Claude Desktop (`claude-desktop`) | 18.35363.2 / 18.35363.2 | yes | no | yes | partial | yes | no | auto | mcpclients.dev/clients/claude-app, Claude connector authentication and EMA docs, Desktop changelog, Skills over MCP changelog, claude-ai-mcp#45 |
| Goose (`goose`) | 1.62.0 / 1.62.0 | partial | no | no | no | no | no | auto | mcpclients.dev/clients/goose, Goose 1.62.0 and 1.63.0 releases, issue #12068 |
| Hermes Agent (`hermes`) | 1.0.0 / 1.0.0 | no | no | no | no | no | partial (webhook) | auto | mcpclients.dev/clients/hermes-agent, Hermes MCP docs and config reference, v1.0.7 release, PR #172057 |
| Windsurf (`windsurf`) | 3.16.16 / 3.16.16 | no | unknown | no | no | no | no | auto | mcpclients.dev/clients/windsurf, Cascade MCP docs |
| Gemini CLI (`gemini-cli`) | 0.74.0 / 0.74.1 | no | unknown | unknown | no | unknown | unknown | legacy | Gemini CLI MCP docs and changelog, v0.74.0/v0.74.1 releases, issues #30500, #30522, #30745 |
| Copilot CLI (`copilot-cli`) | 1.0.124 / 1.0.128 | no | yes | no | partial | partial | no | modern | mcpclients.dev/clients/copilot-cli, 1.0.128 release, GitHub Copilot CLI MCP docs, repo Copilot docs (1.0.124+ for `oauthScopes`) |
| Zed (`zed`) | 1.31.0 / 1.31.0 | no | unknown | no | no | no | no | legacy | mcpclients.dev/clients/zed, Zed MCP docs, v1.31.0 `context_server` |
| Continue (`continue`) | 2.0.0 / 2.0.0 | partial | unknown | no | no | no | no | legacy | mcpclients.dev/clients/continue, `MCPService.ts` at the final commit |

### Cells that stayed `unknown` and why

- **Windsurf Client Credentials:** the 3000.16.16 binary has no
  `client_id_metadata` or client-credentials handling; the docs describe
  dynamic registration or a pre-registered `oauthClientId` only. No source
  found for the grant.
- **Zed Client Credentials:** OAuth uses CIMD with a DCR fallback; no source
  found for the `client_credentials` grant.
- **Continue Client Credentials:** `MCPOauth.ts` registers with DCR only; no
  source for the grant.
- **Gemini CLI Client Credentials, EMA, Tasks, Events:** the MCP docs and
  changelog through 0.74.1 describe `dynamic_discovery` (DCR) and
  `google_credentials` only, with no `tasks/*`, `events/*`, ID-JAG or
  enterprise-managed authorization material.

Every reason is stored in the host's `protocolNote` and printed by
`doctor --host <id>` on the `host protocol` line and summarized in `host
advice`; the consistency test asserts that a row with any `unknown` cell has
an `unknown` reason in its protocol note.

### Known bugs added

- `claude-desktop-skills-connectors`: Desktop connectors do not deliver Skills
  over MCP (the Code tab with Claude Code 2.1.331+ does).
- `claude-ai-mcp-45-live-tools`: stale cached tool list after
  `notifications/tools/list_changed` (claude-ai-mcp#45).
- `goose-live-tool-lists-modern`: no `subscriptions/listen` on a 2026-07-28
  connection; only the 2025-11-25 fallback re-lists tools.
- `hermes-url-elicitation`: URL-mode elicitation is declined.
- `hermes-events-draft-webhook`: Events is the experimental draft sketch,
  webhook only, opt-in (`events: true`), no poll/push.
- `windsurf-manual-mcp-refresh`: the tool list refreshes only with the manual
  refresh button.
- `gemini-cli-30500-protocol-header`, `gemini-cli-30522-instructions`,
  `gemini-cli-30745-oauth-scope`: protocol header omitted after `initialize`,
  `initialize.instructions` dropped in interactive mode, OAuth asks for
  `scopes_supported` instead of the challenge scope.
- `continue-unmaintained`, `continue-live-tool-lists`: read-only unmaintained
  repository (2026-12-14); tools are listed only on connect.

## Advice changes (`doctor --host` and `setup --host`)

- Hosts outside the official client matrix no longer say that all support is
  unknown; the advice names the audit basis (host docs, release notes,
  mcpclients.dev, 2026-12-18) and reports the cells kept `unknown`.
- The unsupported-features line now applies to every host with a `no` cell,
  not only to hosts listed in the client matrix.
- Client Credentials advice covers Copilot CLI 1.0.124+ alongside Kiro.
- Host-specific advice added: Claude Desktop (keep the remote OAuth connector;
  Tasks and Apps need 2026-07-28; Skills is not delivered to connectors), Goose
  (use Goose Desktop for Apps; start a new session after a tool-list change),
  Hermes (`events: true` with a public HTTPS webhook listener; set `protocol:
  stateless` for 2026-07-28 features), Gemini CLI (legacy handshake, check
  requested OAuth scopes), Copilot CLI (`--experimental` for Skills/Tasks;
  1.0.124+ and 1.0.125+ notes), Windsurf (refresh after a change), Zed
  (legacy 2025-11-25 era), Continue (unmaintained; gateway profile).

## Test coverage

`console/tests/host-smoke.test.ts` (start of `main`, before the server boots):

1. both `host-matrix.ts` copies are byte-identical;
2. `Object.keys(HOST_MATRIX)` equals `SETUP_HOSTS` (14 hosts);
3. every entry has `host` = key, at least one source, a report with at least
   one recommendation, valid support values, a min and verified version;
4. every row with an `unknown` cell has an `unknown` reason in `protocolNote`;
5. the table row in `console/docs/host-matrix.md` matches the code
   (min/verified versions, Apps, CC, EMA, Skills, Tasks, Events with delivery,
   default era prefix);
6. every host has a page in `console/docs/hosts/<host>.md` with a
   `## Host support (2026-12-18)` section.

## Commands run (2026-12-18, all exit 0)

- `npm run build` (console): exit 0.
- `npm run lint` (console): exit 0.
- `npm run i18n:gate` (console): exit 0 (105 UI files + server files, 98 allowlisted texts, 4 allowlisted paths).
- `npm test` (console): exit 0, final line `PASS R103 host smoke: real SDK client over Streamable HTTP, R96 surfaces, sources and webhooks, 5284 ms` (88 suites).
- `npm run security:scan` (console): exit 0, `high=0 medium=74 files=290 packages=391`, report refreshed in `console/docs/proof-security/dependency-scan.md`.
- `npm test` (agent-env-mcp-server): exit 0; gate tests 40 pass / 0 fail, `verify:registry` ok, `verify:docs 29 files`, smoke `557 passed, 0 failed`.
- `npm run check:facts` (root): exit 0, `facts match: 0.1.72 with 385 tools in 52 groups, 88 test suites, 7 client profiles (github main)`.
- Manual check for the 8 hosts with `doctor --host <id> --json`: all exit 0 with `ok: true`, the expected `hostMatrix.support`, `defaultProtocolEra` and 4–7 recommendations each (claude-desktop 5, goose 4, hermes 5, windsurf 5, gemini-cli 7, copilot-cli 4, zed 4, continue 6).
- Manual check for the 8 hosts with `setup --host <id> --dry-run --json`: all exit 0, no error, 6–9 notes each; windsurf with WINDSURF_CONFIG pointing to a temporary file plans to that path (6–7 notes) without guessing a path.
- Focused check: `npx tsx tests/host-smoke.test.ts` exit 0 with the new R209 consistency assertions.
