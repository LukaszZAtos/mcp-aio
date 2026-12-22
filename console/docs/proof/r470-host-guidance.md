# T195 / R470 dated host guidance refresh — proof

Date: 2026-12-22. Repository: `mcp-aio`, branch `main`, based on `5d2b3023`
(R471 / T193 already landed). Version stays `0.1.75`, 391 tools in 52 groups,
88 suites, 7 profiles, 20 hosts.

## 1. Task

Round 41 row 8: one dated page telling the operator what changed in Claude
Code, VS Code and Copilot CLI MCP behaviour and what to do about it, with no
new tools and no product code. Sources were read 2026-12-22 and each statement
names the host version and release date.

## 2. Changes (docs + offline test only)

- `console/docs/host-capabilities.md`: header `Source date` moves to
  2026-12-22; new section **Host guidance refresh (T195 / R470, read
  2026-12-22)**:
  - **Claude Code 2.1.353 (2026-12-18)**: tool search on by default (names and
    server instructions at start; upfront descriptions 4,096 chars, deferred
    16,384; `CLAUDE_CODE_MAX_MCP_DESCRIPTION_LENGTH` override); default
    `MAX_MCP_OUTPUT_TOKENS` 25,000 tokens; foreground successful text over
    50,000 characters persisted to `~/.claude/projects/.../tool-results/` and
    replaced by a file reference (`anthropic/maxResultSizeChars` raises only
    the character ceiling to 500,000); HTTP/SSE response over 16 MiB fails and
    WebSocket message over 16 MiB closes the connection; error text keeps first
    and last 5,000 of about 11,000+ characters; MCP tasks v2.1.304+ (2-minute
    foreground move, Code Mode 10-minute wait); MCP skills v2.1.331+ (100 per
    server, scanned skill 16 MiB / 512 files); events beta v2.1.349+. MCP
    **parameter** rules work only via `--disallowedTools`; settings files skip
    any `mcp__` rule with parentheses (invalid-settings dialog / `claude
    doctor`).
  - **VS Code 1.147 (2026-11-18)**: Skills over MCP enabled by default, first
    connect asks consent, opt-out `chat.agentHost.mcpSkills.enabled`; Local
    harness deprecated and removed February 2027; use `.mcp.json` or
    `~/.copilot/mcp-config.json` with `mcpServers`, `.vscode/mcp.json` `servers`
    is legacy (`env_check` + `clientConfigPaths` reports it). The 1.151.1 row
    stays at the 2026-12-21 docs wording (experimental, off by default) until
    the installed build is checked.
  - **Copilot CLI 1.0.125 (2026-12-11)**: MCP calls no longer hang waiting for
    server start/restart/re-authorization; Entra sign-in renewal stalls time
    out after 45 seconds; plugin/project-agent MCP servers cannot read stored
    MCP secrets while user-configured servers keep access; 1.0.125+ keeps
    remote connections on OAuth token refresh and fixes Gemini HTTP 400 on
    complex parameter schemas.
- `console/docs/host-matrix.md`: same dated section with version/date labels
  and a T195 sources list (read 2026-12-22); table rows unchanged.
- `console/docs/hosts/claude-code.md`, `vscode.md`, `copilot-cli.md`: dated
  sections with the host-specific limits and migration/secret notes; existing
  `Host support (2026-12-21)` sections and matrix rows untouched.
- `console/tests/host-smoke.test.ts`: offline assertions for the dated
  headings, version dates, limits (`50,000 characters`, `25,000 tokens`,
  `16 MiB`, `45 seconds`), `--disallowedTools` and the settings-file
  parentheses caveat in the docs.
- CHANGELOG and round-41 landing notes.

## 3. Verification

```text
cd console && npx tsc --noEmit                       # exit 0
cd console && npx tsx tests/host-smoke.test.ts       # exit 0
```

No product code, tool, schema, description, profile, host, version,
dependency, generated artifact or prefix hash changed: docs and the host-smoke
test only.

## 4. Limits (stated, not fixed here)

- Host documentation changes often; each statement carries the version and
  day it was read (2026-12-22). Re-read the linked sources before relying on
  a limit after a new host release.
- The VS Code 1.147 release note and the 1.151.1 docs read 2026-12-21 disagree
  about the default state of Skills over MCP; the docs say so explicitly and
  tell the operator to check `chat.agentHost.mcpSkills.enabled` in the
  installed build instead of assuming a default.
