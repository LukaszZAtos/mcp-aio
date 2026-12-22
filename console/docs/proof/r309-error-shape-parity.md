# R309 / T85 — one error shape for unknown names (proof)

Date: 2026-12-19. Started from `main` at `0c5b5eef` after
`git pull --rebase origin main`; rebased onto `d04e42b2` before push (upstream
R306, R307, R308 and two catalog/ranking commits, all kept). Version stays 0.1.72;
385 tools in 52 groups, 88 test suites, 7 client profiles. No version bump, no
threshold, `tools/list` shape, conformance baseline, git tool, console route
path, workflow, `context-cost-check.mts` or context-cost hash changed. No
decision from Lukasz was needed.

## Before: today's answers

Measured with a temporary probe against the imported app (`in-process`, full
registration) and the built lazy bundle (`built`, `dist-server/server.mjs`),
both after `git pull --rebase origin main`. `modern` is `/mcp` with
`MCP-Protocol-Version: 2026-07-28`; `legacy` is `/mcp` with
`MCP-Protocol-Version: 2025-11-25` (SSE response, parsed to its JSON-RPC event).

| Case | Transport | Full app | Lazy bundle |
| --- | --- | --- | --- |
| Unknown tool (`tools/call` name `r303_unknown_tool_xyz`) | modern `/mcp` | `200`, `-32602`, `Tool r303_unknown_tool_xyz not found`, no `data` | `404`, `-32601`, `Method not found`, no `data` |
| Unknown tool | legacy SSE | `200`, `-32602`, `Tool r303_unknown_tool_xyz not found`, no `data` | `200`, `-32601`, `Method not found`, no `data` |
| Unknown profile (`?profile=r303-unknown-profile`, `tools/list`) | modern `/mcp` | `400`, `-32602`, `Unknown profile: use gateway or another valid profile id.`, `data.authorizationDenial` (`code: PROFILE_UNKNOWN`, `reason: unknown_profile`, `next_step`) plus the same fields duplicated at top level | same |
| Unknown profile | legacy SSE | same `400`, `-32602`, same message and `data` | same |
| Unknown resource (`resources/read` `agentenv://r309-unknown`) | modern `/mcp` | `200`, `-32602`, `Resource not found: agentenv://r309-unknown`, `data: { "uri": "agentenv://r309-unknown" }` | same |
| Unknown resource | legacy SSE | same | same |
| Unknown prompt (`prompts/get` `r309_unknown_prompt`) | modern `/mcp` | `200`, `-32602`, `Prompt r309_unknown_prompt not found`, no `data` | same |
| Unknown prompt | legacy SSE | same | same |
| Bad method (`r309/unknownMethod`) | modern `/mcp` | `404`, `-32601`, `Method not found`, no `data` | same |
| Bad method | legacy SSE | `200`, `-32601`, `Method not found`, no `data` | same |
| Unknown tool (`POST /api/tools/invoke`) | console API | `500`, `{ "error": "Tool <name> not found" }` (no JSON-RPC code) | same |
| Unknown resource (`POST /api/mcp/resources/read`) | console API | `404`, `{ "error": "Resource not found: agentenv://r309-unknown" }` | same |
| Unknown prompt (`POST /api/mcp/prompts/get`) | console API | `400`, `{ "error": "Prompt r309_unknown_prompt not found" }` | same |
| Unknown profile | console API | not applicable: no console API route takes `?profile=` | not applicable |
| Bad method (`POST /api/r309-unknown`) | console API | `404`, `{ "error": "Nieznany endpoint API." }` (REST unknown route, not a JSON-RPC method) | same |

The only mismatch between builds was the unknown tool name. The full app had
the SDK `tools/call` handler installed (all tools registered), so it answered
`-32602`. The lazy bundle registered only the tool named by the request
(`onlyTool`) or the exposed placeholders; an unknown name registered nothing.
The SDK installs its `tools/call` and `tools/list` handlers only when the first
tool registers, so the lazy server had no `tools/call` handler at all and fell
through to the transport's `-32601 Method not found` (mapped to HTTP `404` on
the modern transport by the SDK's ladder table).

## Chosen answer per case

| Case | Chosen answer (every build and MCP transport) | Reason |
| --- | --- | --- |
| Unknown tool | HTTP `200`, JSON-RPC `-32602`, `Tool <name> not found`, no `data` | `tools/call` is a known method; an unknown or missing `name` is a bad parameter (`-32602`). The SDK handler error is in-band HTTP `200`. This matches the full app and the client SDK. |
| Unknown profile | HTTP `400`, JSON-RPC `-32602`, `Unknown profile: use gateway or another valid profile id.`, `data.authorizationDenial` (`PROFILE_UNKNOWN`, `reason: unknown_profile`, `next_step`) plus duplicated fields | Bad HTTP query parameter refused before JSON-RPC dispatch. All builds and transports already answered this one way; R135/R114 keeps the denial envelope and `next_step`. Not a JSON-RPC method parameter, so HTTP `400` stays. |
| Unknown resource | HTTP `200`, JSON-RPC `-32602`, `Resource not found: <uri>`, `data.uri` | Known method `resources/read` with an unknown URI. The SDK `ResourceNotFoundError` maps to `-32602` with `data.uri`; handler error is in-band HTTP `200`. Already uniform. |
| Unknown prompt | HTTP `200`, JSON-RPC `-32602`, `Prompt <name> not found`, no `data` | Known method `prompts/get` with an unknown name is a bad parameter (`-32602`), in-band HTTP `200`. Already uniform. |
| Bad method | JSON-RPC `-32601`, `Method not found`, no `data`; HTTP `404` on modern `/mcp`, HTTP `200` on legacy SSE | MCP 2026-07-28 Streamable HTTP requires HTTP `404` with `-32601` when the server does not implement the modern RPC method; the SDK ladder table does this. Legacy SSE carries the same JSON-RPC error in an HTTP `200` event stream. The code, message and data agree; the status difference is required by the transport spec. |
| Console API unknown tool, resource, prompt | HTTP `404`, `{ "error": "<same message text as MCP>" }` | REST surface, not JSON-RPC. Unknown named objects use one not-found shape in a shared helper instead of `500`/`404`/`400` per route. Unknown profile and bad method do not apply to the console REST API. |

**Which build changed:** only the lazy built bundle for the unknown tool case.
Its modern answer changed from `404 -32601 Method not found` to
`200 -32602 Tool <name> not found`, and its legacy answer changed from
`200 -32601 Method not found` to `200 -32602 Tool <name> not found`. The full
in-process app did not change for any MCP case. The console API changed on both
builds because `server.ts` is shared: unknown tool went from `500` to `404`,
unknown prompt from `400` to `404`, and unknown resource stayed `404` with the
same message text.

## Why the old R303 row was wrong

The R303 row recorded "today's shape per runtime": full app
`200 -32602 Tool <name> not found`, lazy bundle modern `404 -32601` and legacy
`200 -32601`. That was a description of an SDK registration side effect, not an
intended API: a known method (`tools/call`) with a bad parameter (`name`) must
answer `-32602`, and a handler error must stay in-band on HTTP `200`. The lazy
bundle had no `tools/call` handler only because the request named no registered
tool, so callers saw `-32601`/`404` for a different build. R303 was told not to
change it and recorded it as a limit; R309 fixes it. The old R303 proof row and
limit now carry a "Superseded by R309" note. No test case was deleted and no
case that passed before was relaxed; the only changed expectation is the
unknown tool answer, which is the mismatch being fixed.

## Changes

- `console/agent-env-mcp-server/src/runtime.ts`
  - After `installToolNameAliases` and before any tool registration, call the
    SDK's `setToolRequestHandlers()` once (`buildMcpServerInstance`). This is
    the one shared place: it installs `tools/list` and `tools/call` for every
    build, so an unknown `tools/call` name reaches the SDK's `-32602`
    `Tool <name> not found` handler on the lazy bundle and on the full app, in
    both protocol eras. The call comes after the alias hook so alias rewriting
    still wraps the installed handler.
  - No per-route patch, no new tool, no `tools/list` change.
- `console/server.ts`
  - Added `isMcpNotFoundMessage` and `sendConsoleMcpError` next to
    `withInMemoryMcpClient`; used by `/api/tools/invoke`,
    `/api/mcp/resources/read` and `/api/mcp/prompts/get`. Unknown tool,
    resource and prompt answer HTTP `404` with the same message text as MCP;
    other errors keep the previous status.
- `console/tests/transport-conformance.test.ts` (section 15)
  - Updated the R303 unknown tool assertions from build-dependent answers to
    the single `200 -32602 Tool <name> not found` answer on both builds and both
    transports; kept the `tool_dispatch` `TOOL_NOT_IN_PROFILE` checks and all
    other R303 cases.
  - Added R309 parity checks for unknown tool, unknown profile (both eras),
    unknown resource, unknown prompt, bad method and the three console API
    endpoints, on the full app and the built bundle.
  - Section 15 now prints one line per case after all runs:
    `R309 parity <case>: all transports agree — ...`.
- `console/docs/transport-conformance.md`: R303 unknown tool text replaced by
  the R309 uniform answer and a short list of the chosen answers.
- `console/docs/untrusted-content.md`: updated the unknown name section.
- `console/docs/proof/r303-t83-wire-error-parity.md`: added supersession notes.
- `console/CHANGELOG.md`: added `### One error shape for unknown tool,
  resource, prompt and profile names (R309 / T85)` under `## 0.1.72`.
- `console/docs/proof-security/dependency-scan.md`: regenerated by
  `npm run security:scan` after the rebase onto `d04e42b2` (325 files, 177292
  source lines, high 0, medium 90, 391 packages; the extra files, lines and
  findings come from the upstream R306/R307 scripts and proofs, and only the
  generated report changed for R309).

No site page or console view described the old build-dependent answer; root
`src/`, `docs/` and the console UI mention "unknown tool" only as a learning
failure category and tool typo hint, not the wire shape. `console/README.md`
and `console/docs/self-setup.md` keep the unknown profile `400` answer, which
did not change.

## After: answers on the final tree

Probe and parity test results on the final tree:

| Case | Full app / lazy bundle, modern and legacy | Console API |
| --- | --- | --- |
| Unknown tool | `200`, `-32602`, `Tool <name> not found`, no `data` (all four rows equal) | `404`, `{ "error": "Tool <name> not found" }` |
| Unknown profile | `400`, `-32602`, `Unknown profile: use gateway or another valid profile id.`, `data.authorizationDenial` + duplicated fields + `next_step` (all four rows equal) | not applicable |
| Unknown resource | `200`, `-32602`, `Resource not found: <uri>`, `data.uri` (all four rows equal) | `404`, `{ "error": "Resource not found: <uri>" }` |
| Unknown prompt | `200`, `-32602`, `Prompt <name> not found`, no `data` (all four rows equal) | `404`, `{ "error": "Prompt <name> not found" }` |
| Bad method | modern `404`, legacy `200`; all rows `-32601`, `Method not found`, no `data` | `404`, `{ "error": "Nieznany endpoint API." }` (unknown REST route) |

Parity output from the suite:

```text
R303 parity (in-process): 30 header cases and 15 error cases passed
R303 parity (built): 30 header cases and 15 error cases passed
R309 parity unknown tool: all transports agree — HTTP 200, JSON-RPC -32602 "Tool r303_unknown_tool_xyz not found"; console API HTTP 404 with the same message
R309 parity unknown profile: all transports agree — HTTP 400, JSON-RPC -32602 "Unknown profile: use gateway or another valid profile id."; console API not applicable
R309 parity unknown resource: all transports agree — HTTP 200, JSON-RPC -32602 "Resource not found: agentenv://r309-unknown"; console API HTTP 404 with the same message
R309 parity unknown prompt: all transports agree — HTTP 200, JSON-RPC -32602 "Prompt r309_unknown_prompt not found"; console API HTTP 404 with the same message
R309 parity bad method: all transports agree — HTTP 404 on modern (2026-07-28 spec) and HTTP 200 on legacy, JSON-RPC -32601 Method not found; console API not applicable
TRANSPORT CONFORMANCE SUITE PASSED
```

## Gates

- `cd console && npx tsx tests/transport-conformance.test.ts` -> exit 0; 5
  `R309 parity` lines printed; `TRANSPORT CONFORMANCE SUITE PASSED`.
- `cd console && npm test` -> exit 0 (88 suites stay 88, 385 tools / 52 groups).
- `cd console && npm run lint` (`tsc --noEmit`) -> exit 0.
- `cd agent-env-mcp-server && node scripts/verify-docs.mjs` -> exit 0.
- `MCP_AIO_DIR=. node scripts/check-facts.mjs` -> exit 0 (`0.1.72 with 385
  tools in 52 groups, 88 test suites, 7 client profiles`).
- `cd console && npm run security:scan` -> exit 0 after the rebase onto
  `d04e42b2` (`high=0 medium=90 files=325 packages=391`, poisoning 385 tools /
  6 skills / 0 blocking, `surfacePin=match surfaceManifest=match`).
- `cd console && npx tsx scripts/context-cost-check.mts --live` -> exit 0; 7
  profiles byte-identical across repeat and restart, tokens and prefix hashes
  unchanged.

## Limits

- The parity test uses a raw TCP socket for both `/mcp` transports because
  modern 2026-07-28 requires `Mcp-Method` / `Mcp-Name` headers and legacy uses
  SSE framing; both are parsed and compared.
- The legacy case in section 15 is the stateless legacy `/mcp` path. A legacy
  persistent session (`initialize` + `Mcp-Session-Id`) materializes all exposed
  placeholders and already had the `tools/call` handler; it was not changed and
  is covered by the existing legacy session tests.
- The console API is REST, not JSON-RPC: it has no JSON-RPC code or `data`
  field, so it repeats the MCP message with HTTP `404` rather than the MCP
  envelope. There is no console API equivalent of `?profile=` or an MCP
  unknown method.
- The modern bad method stays HTTP `404` because MCP 2026-07-28 requires it;
  "all transports agree" on the JSON-RPC code, message and data, while the HTTP
  status follows each transport's spec.
