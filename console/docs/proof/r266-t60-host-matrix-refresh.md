# R266 / T60 — host matrix refresh for 18 December releases

Date: 2026-12-19. Base: `main` at `ba86cee6` after `git pull --rebase origin
main` (R265 Round 27 plan; latest content commit `6445fed2` R261 plus R265
report). Version stays 0.1.72; 397 tools in 53 groups, 88 suites, 7 profiles,
20 hosts. No tool, ranking, threshold, limit, dependency, capability cell,
protocol era or setup default changed. No version bump, publish, tag or
force-push.

## Sources checked (dated)

- **Claude Code v2.1.353**, GitHub release published 2026-12-18T20:34:55Z
  (`https://github.com/anthropics/claude-code/releases/tag/v2.1.353`):
  - Skills from MCP servers are now generally available (public beta since
    2.1.332, 2026-11-24).
  - `mcp_tool` hooks now block the action they guard in some cases when their
    server connection or session is lost; set `"onFailure": "continue"` on the
    hook to let the action go ahead.
  - MCP sign-in from a link now asks for confirmation after the browser step,
    with No selected; sessions that cannot ask are sent to `/mcp`.
  - `x-api-key` on requests that use `ANTHROPIC_AUTH_TOKEN` with a custom
    `ANTHROPIC_BASE_URL` is now set only by `ANTHROPIC_API_KEY`,
    `apiKeyHelper` or a custom header (set one if a proxy answers 401). This is
    proxy model authentication, not the MCP `Authorization` header; our MCP
    connection stays OAuth or `Authorization: Bearer`.
  - The same release reconnects HTTP MCP servers after an `Invalid session ID`
    error and fixes duplicate MCP tool calls after an HTTP credential
    rejection.
- **Codex 0.179.0**, GitHub release published 2026-12-17T22:51:58Z
  (`https://github.com/openai/codex/releases/tag/rust-v0.179.0`): restores MCP
  tools on later turns after a temporary HTTP startup failure (#67948), adds
  server-name completion for `/mcp login` (#67641), and honors loopback IPs
  and explicit ports in MCP OAuth callbacks (#68346). 0.178.0 (2026-12-15)
  added a custom MCP footer and skills from plugins. No source shows the
  protocol era changed: stdio auto with a legacy fallback, Streamable HTTP
  legacy 2025-06-18.
- **Devin release notes, 2026-12-17**
  (`https://docs.devin.ai/release-notes/overview`): organization and
  enterprise admins can opt in to **Send Devin identity headers** on HTTP and
  SSE MCP server installations. Devin then sends `X-Devin-Session-Id`,
  `X-Devin-Bot-Id` and `X-Devin-Automation-Id` on outgoing MCP requests for
  gateway logging and attribution; the setting is off by default. This is the
  Devin cloud agent (a connection note, separate from Devin Desktop 3.17.16),
  and the headers are client-supplied logging metadata, not authentication;
  keep OAuth or a Bearer token.
- **Claude Platform release notes, 2026-12-18**
  (`https://platform.claude.com/docs/en/release-notes/overview`):
  - MCP connector images from MCP tools are in beta on the Messages API with
    the `mcp-client-2026-11-21` beta header; Claude receives the image a remote
    tool returns and the response includes it in the `mcp_tool_result` block
    (`https://platform.claude.com/docs/en/agents-and-tools/mcp-connector#mcp-tool-images`).
  - TLS certificates for the Claude API, Claude Console and claude.ai are
    changing to P-384 keys. Most clients need no changes; a client or proxy on
    TLS 1.2 without P-384 should enable TLS 1.3 (recommended) or P-384 now and
    check certificate pins. The Claude API will require TLS 1.3 in the future.
  - Auto mode changes on 2027-02-16
    (`https://claude.com/changelog/auto-mode-changes-february-16`): auto mode
    will require server-side safety checks and client-side checks stop working.
    Update to Claude Code 2.1.345+ and Claude Desktop 19.9903.1+; LLM gateways
    must pass requests and responses unchanged and route them to a Claude
    model; settings that turn off server-side checks no longer apply.
- **Claude Desktop**: 19.39161.1 is listed as latest on 2026-12-17 but was
  not probed. The verified build stays **18.35363.2** (min and verified), and
  the row is unchanged (no `checkedAt` override).

## Changes

- Both copies of `host-matrix.ts` (`agent-env-mcp-server/src/lib/host-matrix.ts`
  and `console/agent-env-mcp-server/src/lib/host-matrix.ts`) are byte-identical
  (`cmp` exit 0). `HOST_MATRIX` still has 20 hosts and matches `SETUP_HOSTS`;
  the global fallback `HOST_MATRIX_CHECKED` stays `2026-12-18`.
- Claude Code row: `verifiedVersion` 2.1.352 -> `2.1.353`; `checkedAt` stays
  `2026-12-19`; `skills` stays `yes`; `protocolNote` records MCP skills GA,
  the `mcp_tool` hook failure default, the OAuth sign-in confirmation default,
  the scoped `x-api-key` proxy-auth change and the HTTP reconnect/duplicate-call
  fixes; `sources` adds the v2.1.353 release URL. Events stays `partial (beta)`
  and protocol era stays `auto`.
- Codex row: `verifiedVersion` 0.178.0 -> `0.179.0`; `checkedAt` becomes
  `2026-12-19`; `protocolNote` records the restored MCP tools after temporary
  HTTP startup failures, `/mcp login` completion and OAuth callback fixes, with
  no protocol-era change; `sources` adds the rust-v0.179.0 release URL.
  Capability cells stay Apps no, Client Credentials no, EMA partial, Skills no,
  Tasks no, Events no.
- Devin Desktop (`windsurf`) row: verified 3.17.16, capabilities and protocol
  era stay unchanged; `checkedAt` becomes `2026-12-19`; `protocolNote` and
  `sources` add the 2026-12-17 Devin identity-header connection note and the
  release-notes URL.
- Claude Desktop row: unchanged, min and verified `18.35363.2`, global date
  fallback `2026-12-18`; 19.39161.1 remains listed as unprobed.
- No unexplained `unknown` added. The only unknown protocol era remains
  Microsoft 365 Copilot with its existing concrete reason in `unknownReason`.
- Tests: `console/tests/host-smoke.test.ts` now asserts the changed rows
  (versions, `checkedAt: '2026-12-19'`, dated sources, required note wording),
  that Claude Desktop stays at `18.35363.2`, and that the Claude platform
  notes appear in `docs/host-matrix.md` and `docs/hosts/claude.md`.
  `agent-env-mcp-server/scripts/doctor-config.test.mjs` expects `checkedAt`
  `2026-12-19` for Claude Code, Codex and Devin Desktop, and the new verified
  versions `2.1.353` and `0.179.0`.
- Docs: `console/docs/host-matrix.md` (table, per-row notes, connection notes
  and sources), `console/docs/hosts/claude-code.md`,
  `console/docs/hosts/codex.md`, `console/docs/hosts/windsurf.md`,
  `console/docs/hosts/claude.md` (Claude platform notes),
  `console/docs/hosts/README.md`. Host pages for the three refreshed rows use
  the `Host support (2026-12-19)` heading required by the smoke test.
- CHANGELOG: short R266 / T60 entry under `## 0.1.72 - 2026-12-16`.
- Fresh security report: `console/docs/proof-security/dependency-scan.md`
  refreshed by `security:scan`; `Source lines scanned` 171407 -> 171412 (+5).

## Local gates

Run from the repository root unless stated, on 2026-12-19:

- `cmp agent-env-mcp-server/src/lib/host-matrix.ts
  console/agent-env-mcp-server/src/lib/host-matrix.ts` -> exit 0
  (`MIRROR_OK`; files byte-identical).
- `cd console && npx tsx tests/host-smoke.test.ts` -> exit 0,
  `PASS R103 host smoke: real SDK client over Streamable HTTP, R96 surfaces,
  sources and webhooks, 6172 ms`.
- `cd console && npm run lint` (`tsc --noEmit`) -> exit 0.
- `cd agent-env-mcp-server && npm run verify:docs` -> exit 0, 29 files, 171
  relative and repository links (59 anchors), 27 numbers, 88 documented tools
  for 88 registered, console 397 tools in 53 groups with 88 suites, meta 397
  tools in 53 groups, unpublished status unchanged. Rerun after adding this
  proof -> exit 0.
- `npm run check:facts` at the repository root -> exit 0, `facts match: 0.1.72
  with 397 tools in 53 groups, 88 test suites, 7 client profiles (github
  main)`.
- `cd console && npm run security:scan` -> exit 0, `high=0 medium=82 files=316
  packages=394`, `poisoningTools=382 poisoningSkills=6 poisoningBridge=0
  poisoningBlocking=0 poisoningWarnings=0 surfacePin=match
  surfaceManifest=match`, report refreshed.
- `cd agent-env-mcp-server && npm run build && node --test
  scripts/doctor-config.test.mjs` -> 17 pass, 0 fail (the first local attempt
  on port 3000 hit a stale preview listener in this workspace; after stopping
  that listener the suite passes 17/17). The build refreshes the ignored
  `dist/`.
- `git diff --check` -> exit 0.

## Scope notes

- No site copy, server tool, OAuth default, setup default, dependency, version
  or host count change; no deploy or live site check is part of this round.
- Claude Desktop was not probed, so 18.35363.2 remains the verified row and
  19.39161.1 is recorded only as an unprobed listing.
- The temporary preview process on port 3000 that blocked the first
  doctor-config run was in this workspace's `.work/lh` checkout and was
  stopped; no other workspace process or untracked file (`_unused-keys.mjs`,
  `console/p3/`) was touched.
