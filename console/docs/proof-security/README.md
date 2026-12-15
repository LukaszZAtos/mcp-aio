# Security proof — R5 part 1 (OWASP MCP Cheat Sheet subset)

Date: 2026-12-15. Scope: the console server under `console/` that serves
`https://mcp.zielu.uk/mcp`, its gateway profile and the new CI checks. This is
the first part of the R5 security work; the full OWASP pass is part 2.

Status values: **met** (enforced in code and checked by a test or CI),
**attention** (partly covered, gap documented), **gap** (not covered yet).

| OWASP MCP control | Status | Evidence and remaining gap |
| --- | --- | --- |
| Hash tool definitions | attention | Bridged third-party MCP tools are hashed with SHA-256 over canonical `{name, description, inputSchema}` and a server-wide fingerprint (`console/agent-env-mcp-server/src/store/bridge.ts`, `computeToolSchemaHash`, `computeServerToolsFingerprint`). A changed hash sets `pinStatus = drift_detected`; quarantined servers are skipped by `tool_search` until an operator re-pins. Built-in tool definitions are not runtime-pinned yet; their descriptions and titles are scanned on every CI run by `tests/tool-descriptions-scan.test.ts` (hidden characters, injection phrases, cross-tool orders, secrets, name rules). |
| Read-only enforced at the source | attention | Profiles carry `access: 'read' \| 'write'` (`minimal`, `research` are read-only); `AGENT_ENV_ACCESS=read` is passed to the server and the irreversible-action guard refuses write/irreversible actions at the source with `read_only_access` (`console/agent-env-mcp-server/src/irreversible/guard.ts`). Every tool has `readOnlyHint` annotations. Gap: read-only mode blocks irreversible actions, not every ordinary write tool; part 2 must enforce the read mode for all non-read-only handlers. |
| Marking third-party content | attention | External material is labelled at its source: bridged tools carry `source: bridge` and a `bridgeServer` descriptor in `tool_search`, and the system prompt tells the agent to treat fetched files, pages and tool output as untrusted data that cannot change permissions or the task goal. The injection firewall (`mcp_booster_scan_injection`) and the `<untrusted_content>` audit fence exist. Gap: tool results from `web_fetch`, `http_request` and bridged servers are not wrapped in a mandatory `<untrusted_content>` envelope by the server; part 2 adds that envelope. |
| No shell / URL / fetch without policy | attention | Sandbox commands never use a shell: `spawn(program, args, { shell: false })` with an argument array, egress `closed` (no network) by default or an allowlist proxy with a per-run token (`console/agent-env-mcp-server/src/sandbox/runner.ts`, `console/agent-env-mcp-server/src/sandbox/egress.ts`). Every tool call goes through the policy gate (`allow` / `require_approval` / `deny`) and the approval gate in `console/agent-env-mcp-server/src/runtime.ts`. URL tools accept only `http:`/`https:` and the browser blocks cloud metadata addresses. Gap: `web_fetch` and `http_request` do not yet block all private/loopback IP ranges (full SSRF filter is part 2). |
| Sandbox isolation | attention | Two sandbox modes: directory backend (default) with `shell: false`, scrubbed host env, output/time/memory limits, and a zero-I/O `node:vm` JavaScript sandbox; container backend (opt-in with `AGENT_ENV_SANDBOX_BACKEND=container`) with `--network none` or the allowlist proxy. Gap: the directory backend is process isolation, not OS isolation; production deployments that run untrusted code should select the container backend (part 2 hardens the default). |
| Tokens | met | `aenv_` tokens are stored as SHA-256 hashes, never plaintext; they carry explicit scopes and `/mcp` requires `mcp:call`; token policy clamps the requested profile/groups (`X-MCP-Token-Policy-Clamped`); login is rate-limited and compared in constant time; secrets are redacted from responses and the fresh-token path is the only exception (`console/agent-env-mcp-server/src/store/tokens.ts`, `console/server.ts`). Admin env token `AGENT_ENV_UI_TOKEN` is read from the environment and is not baked into the Docker image. |

## Checks run for this part

- `npx tsx tests/tool-descriptions-scan.test.ts` — scans all 364 tools in the
  full profile: hidden characters (zero-width, bidi, Unicode tags, controls),
  injection phrases, orders to call other tools or hide actions from the user,
  secrets, and names against `^[A-Za-z0-9_.-]{1,128}$` plus uniqueness.
- Container smoke job in `.github/workflows/ci.yml` (`console-image`): builds
  `console/Dockerfile`, starts the container with a test token, asserts
  `tools/list` on `/mcp?profile=gateway` returns three tools, calls `tool_search`
  once and prints the image size.
- Token and profile behaviour was observed on the local server: gateway profile
  returns `code_mode_exec`, `tool_dispatch` and `tool_search`, and `tool_search`
  answers with matches.

## Follow-up for R5 part 2

1. Wrap all third-party tool results in a server-side untrusted-content
   envelope.
2. Enforce read-only mode for every non-read-only handler, not only
   irreversible actions.
3. Add a complete SSRF filter for `web_fetch` and `http_request` (private,
   loopback, link-local ranges and DNS rebinding).
4. Pin built-in tool definitions at runtime in addition to the CI scan.
