# Host capability addendum (harness features)

Checked on **2026-12-19** (R279 / T68). Source data: the
[mcpclients.dev client board](https://mcpclients.dev/) — 46 clients, feature
pages last updated **2026-12-14** — and the
[official MCP extension client matrix](https://modelcontextprotocol.io/extensions/client-matrix).
This page is a dated addendum to [host-matrix.md](host-matrix.md). It does not
change `host-matrix.ts`, the 20-host list, host ids, setup defaults, the
catalogue or any decision.

## Why this page exists

`host-matrix.md` answers six extension questions for the 20 hosts: Apps, Client
Credentials, EMA, Skills, Tasks and Events. It does not answer six harness
capabilities that decide how a host handles tools and user input: Elicitation,
Tool search, Code mode, Admin policy, Live tool lists and Sampling. This page
answers those six for the same 20 host ids, with a source and a date for every
cell or an explicit reason for `unknown`.

The 20 hosts and their ids are the same as in `host-matrix.md` and the host
smoke test. The official extension client matrix has no columns for these six
capabilities, so mcpclients.dev is the only dated per-client source used here.
mcpclients.dev does not list all 20 hosts and has no Sampling feature page;
those cells are `unknown` with the reason in [Unknown cells and reasons](#unknown-cells-and-reasons).

## Values

- **yes** — full support in the dated source.
- **partial** — supported with limits (for example form-only elicitation, an
  experimental opt-in, or a list refresh that needs a restart or a manual
  reload).
- **no** — the client is on the mcpclients.dev board and the dated source lists
  it as not supporting the feature.
- **unknown** — no dated source exists for this host and capability; the reason
  is recorded below. `unknown` is not a claim that the host lacks the feature.

## Capability table (data 2026-12-14, checked 2026-12-19)

| Host | Elicitation | Tool search | Code mode | Admin policy | Live tool lists | Sampling | Source |
| --- | --- | --- | --- | --- | --- | --- | --- |
| Claude Code (`claude-code`) | yes | yes | partial | yes | yes | unknown | mcpclients.dev 2026-12-14 |
| Codex (`codex`) | yes | yes | partial | yes | partial | unknown | mcpclients.dev 2026-12-14 |
| Cursor (`cursor`) | partial | yes | no | yes | partial | unknown | mcpclients.dev 2026-12-14 |
| VS Code GitHub Copilot (`vscode`) | yes | yes | no | yes | yes | unknown | mcpclients.dev 2026-12-14 |
| MCP Inspector (`inspector`) | unknown | unknown | unknown | unknown | unknown | unknown | no source |
| Kiro (`kiro`) | yes | yes | no | yes | partial | unknown | mcpclients.dev 2026-12-14 |
| Claude Desktop (`claude-desktop`) | partial | yes | partial | yes | no | unknown | mcpclients.dev 2026-12-14 |
| Goose (`goose`) | partial | yes | yes | partial | partial | unknown | mcpclients.dev 2026-12-14 |
| Hermes Agent (`hermes`) | partial | yes | no | no | yes | unknown | mcpclients.dev 2026-12-14 |
| Devin Desktop (`windsurf`) | partial | yes | no | yes | no | unknown | mcpclients.dev 2026-12-14 |
| Gemini CLI (`gemini-cli`) | unknown | unknown | unknown | unknown | unknown | unknown | no source |
| Copilot CLI (`copilot-cli`) | yes | yes | yes | yes | yes | unknown | mcpclients.dev 2026-12-14 |
| Zed (`zed`) | no | no | no | no | yes | unknown | mcpclients.dev 2026-12-14 |
| Continue (`continue`) | no | no | no | no | no | unknown | mcpclients.dev 2026-12-14 |
| OpenClaw (`openclaw`) | partial | yes | yes | partial | yes | unknown | mcpclients.dev 2026-12-14 |
| OpenCode (`opencode`) | yes | yes | yes | yes | yes | unknown | mcpclients.dev 2026-12-14 |
| Google Antigravity (`antigravity`) | yes | yes | no | yes | yes | unknown | mcpclients.dev 2026-12-14 |
| Grok Build (`grok-build`) | yes | yes | yes | yes | no | unknown | mcpclients.dev 2026-12-14 |
| Postman (`postman`) | yes | no | no | partial | partial | unknown | mcpclients.dev 2026-12-14 |
| Microsoft 365 Copilot (`microsoft-365-copilot`) | unknown | unknown | unknown | unknown | unknown | unknown | no source |

Name mapping to the mcpclients.dev board: `vscode` is **VS Code**,
`claude-desktop` is **Claude app**, `hermes` is **Hermes Agent**, `windsurf` is
**Windsurf** (probed through Devin CLI 3000.16.16) and `antigravity` is the
**Antigravity** app row. mcpclients.dev also has a separate **Antigravity CLI**
row: Elicitation yes, Tool search yes, Code mode no, Admin policy yes, Live tool
lists partial. The host row here uses the app, because `host-matrix.md` marks
MCP Apps as App-only for Antigravity.

## What the cells mean (from the dated mcpclients.dev evidence)

- **Elicitation** — the client handles `elicitation/create` in form mode, URL
  mode or both. `partial` means one mode only or a gated/undocumented path:
  Cursor declares form mode only; Goose and Hermes Agent support form mode and
  decline URL mode; Windsurf's probe declares form mode but no doc confirms it
  is handled; OpenClaw declares both modes only when the opt-in MCP Apps host
  is on; Claude Desktop shows forms and links in chat on 2026-07-28
  connections but not in Cowork; Claude Code, Codex, VS Code, Kiro, Copilot
  CLI, OpenCode, Antigravity, Grok Build and Postman declare form and URL mode.
- **Tool search** — the client loads tool definitions on demand instead of
  sending every definition to the model. `no` for Postman (Agent Mode has no
  deferred loading), Zed and Continue; the rest of the tracked hosts support it
  fully (including Claude Desktop, Copilot CLI, Codex, Cursor, Windsurf and
  Hermes Agent).
- **Code mode** — the model writes a script that calls tools. `yes` for Goose,
  Copilot CLI, OpenClaw, OpenCode and Grok Build; `partial` for Claude Code
  (experimental, off by default), Codex (`features.code_mode` under
  development, off by default) and Claude Desktop (experimental opt-in in the
  Code tab); `no` for the other tracked hosts.
- **Admin policy** — an organization admin can allow, block or pre-approve
  servers and the client enforces it. `yes` for Claude Code, Codex, Cursor,
  VS Code, Kiro, Claude Desktop, Devin Desktop, Copilot CLI, OpenCode,
  Antigravity and Grok Build; `partial` for Goose (install allowlist only),
  OpenClaw (policy reports drift but does not block at runtime) and Postman
  (Agent Mode only); `no` for Hermes Agent, Zed and Continue.
- **Live tool lists** — the client re-lists tools after a list-changed notice
  without a restart. `yes` for Claude Code, VS Code, Hermes Agent, Copilot CLI,
  Zed, OpenClaw, OpenCode and Antigravity; `partial` for Codex (behind the
  `mcp_tool_list_changed` flag), Cursor (2025-11-25 sessions only), Kiro
  (IDE ignore issue closed for CLI 2.14.0, IDE version not confirmed), Goose
  (2025-11-25 fallback only, no `subscriptions/listen` on 2026-07-28) and
  Postman (marks lists as updated for a manual reload); `no` for Claude
  Desktop (stale cached list, open issue #45), Devin Desktop, Continue and
  Grok Build.
- **Sampling** — client-side `sampling/createMessage` support. No dated source
  exists for any host (see below).

## Sampling stays off by default

Sampling was deprecated in the MCP specification on **2026-07-28** (SEP-2577):
it stays functional for at least twelve months, but new implementations should
not adopt it. In MCP-AIO the `ai_complete` sampling fallback stays **off by
default** (`AGENT_ENV_SAMPLING_ENABLED=0`, decisions D7/D22) and the
deprecation changes no behaviour. The server advertises no sampling capability
of its own. The Sampling column is `unknown` for all 20 hosts because neither
mcpclients.dev (11 feature columns, no Sampling page; the feature path returned
404 on 2026-12-19) nor the official extension client matrix tracks per-client
sampling support. This page does not present sampling as a capability to adopt.

## Unknown cells and reasons

- **MCP Inspector (`inspector`)** — all five capability cells and Sampling are
  `unknown`: Inspector is not one of the 46 clients on the mcpclients.dev board
  (checked 2026-12-14), and the official extension client matrix has no columns
  for these capabilities. No dated source exists.
- **Gemini CLI (`gemini-cli`)** — all five capability cells and Sampling are
  `unknown`: Gemini CLI left the mcpclients.dev board on 2026-11-27 (last row
  C tier, rechecked 2026-11-23 for the older spec era), so there is no current
  dated source for these capabilities. No dated source exists.
- **Microsoft 365 Copilot (`microsoft-365-copilot`)** — all five capability
  cells and Sampling are `unknown`: the client is not on the mcpclients.dev
  board, and its official-matrix row is empty for these capabilities. No dated
  source exists.
- **Sampling (`sampling`)** — `unknown` for every host: no per-client source
  exists in mcpclients.dev or the official extension client matrix.

## Limits

- The evidence behind each cell belongs to mcpclients.dev and is dated
  2026-12-04 to 2026-12-14 per cell; the aggregate date is 2026-12-14. A new
  host release can change a cell before the next refresh. Re-check this page
  with the host matrix refresh checklist in `host-matrix.md` (rows older than 45
  days are due).
- `partial` covers different limits per host (a missing mode, an experimental
  flag, a manual reload). Read the short evidence notes above before advising a
  user; a `yes` does not mean every sub-mode of a feature is supported.
- These are client-side harness capabilities. They do not change what the MCP
  server offers or how `doctor`/`setup` behave, and they do not add host rows.

## Sources (checked 2026-12-19)

- [mcpclients.dev scorecard](https://mcpclients.dev/) (46 clients, board last
  updated 2026-12-14)
- [Elicitation](https://mcpclients.dev/features/elicitation/) (17 full / 8
  partial of 46)
- [Tool search](https://mcpclients.dev/features/tool_search/) (27 full / 7
  partial)
- [Code mode](https://mcpclients.dev/features/code_mode/) (8 full / 10 partial)
- [Admin policy](https://mcpclients.dev/features/admin_policy/) (25 full / 9
  partial)
- [Live tool lists](https://mcpclients.dev/features/list_changed/) (16 full /
  10 partial)
- [Official MCP extension client matrix](https://modelcontextprotocol.io/extensions/client-matrix)
- [Sampling deprecation, SEP-2577](https://modelcontextprotocol.io/seps/2577-deprecate-roots-sampling-and-logging)
- `host-matrix.md` and `agent-env-mcp-server/src/lib/host-matrix.ts` for the 20
  host ids
