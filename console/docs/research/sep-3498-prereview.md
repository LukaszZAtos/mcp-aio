# SEP-3498 pre-review — Separating Data Model from Transport Representation (R308 / T85)

Review date: **2026-12-19**. Status: **proposal, not a final specification; do not implement it yet.**
This review changes no code, tool, threshold, baseline or version. It records what the
proposal would change, which of our surfaces it would touch, and what remains to do
when the proposal becomes final.

## 1. Source, status and version read

| Item | Value |
| --- | --- |
| Proposal | **SEP-3498 — Separating Data Model from Transport Representation** |
| Type / track | Standards Track; sponsor: Transports Working Group |
| Author | Kurtis Van Gent (@kurtisvg) |
| Proposal text status (frontmatter) | **Draft** |
| Created / added | Frontmatter `Created: 2026-09-30`; voting page `Added: November 2, 2026`; PR opened 2026-11-02T23:41:11Z |
| Governance state | Voting page: **State Voted**, poll closed **2026-12-11**, outcome **Accept** (PR comment: 6/6 Accepts; round 30 recorded 6 Accept of 8 eligible, 75% turnout) |
| PR state (GitHub API, 2026-12-19) | **Open, not merged**; head branch `sep/separate-data-model`; head commit `6e973e9b03d1a01a4687f068aacfbfcce6fddcfc`; labels `SEP draft transport-wg`; last PR update 2026-12-11T17:40:39Z |
| Version of text read | PR head commit **`6e973e9b03d1a01a4687f068aacfbfcce6fddcfc`** (3 commits, last commit 2026-11-02T23:53:35Z), fetched 2026-12-19 from the raw SEP file; also checked the voting page and PR metadata on 2026-12-19 |
| Links | <https://github.com/modelcontextprotocol/modelcontextprotocol/pull/3498> · <https://voting.modelcontextprotocol.io/p/seps/3498> · <https://voting.modelcontextprotocol.io/p/zzdtdkmbep> · raw file <https://raw.githubusercontent.com/modelcontextprotocol/modelcontextprotocol/6e973e9b03d1a01a4687f068aacfbfcce6fddcfc/seps/3498-separating-data-model-from-transport-representation.md> |
| Official draft state | The proposal is not merged into the MCP draft; the proposal itself says "This draft does not modify the published schema or transports" and that specification integration and required conformance coverage remain work for finalization |

The PR has an acceptance poll but is still an open draft. The round 30 rule applies:
review early, implement nothing before the final accepted specification.

## 2. What the proposal changes

The proposal separates MCP data types from their transport representation. The
common message shape is `protocolVersion`, `method`, `metadata` (with
`metadata.meta`) and `payload`. Requests add an optional `name`, required for
three methods:

| Method | Meaning of `name` | Field removed from the request payload |
| --- | --- | --- |
| `tools/call` | Tool name | `name` |
| `prompts/get` | Prompt name | `name` |
| `resources/read` | Resource URI, not its display name | `uri` |

Other payload fields keep their names. Message-level `_meta` moves to
`metadata.meta`; nested metadata such as `Tool._meta` stays in place. Request IDs
and routing state stay in the transport, not the data model. Cancellation and
subscription messages use that transport state; a cancellation payload has only
the optional reason. Requests, notifications and successful responses require a
version and method; errors may omit them when the original request is unknown.
Implementations must identify the message type from the API operation, not guess
it from the method or payload.

### For a server

- Server code uses the data-model request/response types instead of JSON-RPC-shaped
  `params`, `result`, `error` and `_meta` fields.
- The transport adapter encodes the data model to the existing JSON-RPC wire:
  adds `jsonrpc: "2.0"`, copies the payload, adds the target (`params.name` or
  `params.uri`) and metadata (`params._meta` / `result._meta`), and restores IDs,
  cancellation targets and subscription IDs from transport state.
- The transport adapter decodes incoming JSON-RPC into the data model: validates
  the envelope, extracts `protocolVersion`, target `name`/`uri`, metadata and
  payload, and keeps request IDs and routing state out of the application layer.
- On Streamable HTTP, each request is a separate POST with one JSON-RPC object.
  Headers are set from the data model (`MCP-Protocol-Version`, `Mcp-Method`,
  `Mcp-Name`, and `Mcp-Param-{Name}` from `x-mcp-header` in a tool input schema).
  Missing, malformed or mismatched required MCP headers are rejected with HTTP
  400 and `HeaderMismatch` (`-32020`); headers must not override body values.
- Duplicate target fields, conflicting moved fields and missing or mismatched
  routing state must be rejected. Absent versus empty parameters and metadata must
  be preserved, not replaced by `null`. Error `code`, `message`, `data`, tool
  failures with `isError`, capabilities, client identity, progress tokens and
  nested MRTR input requests keep their current meaning.
- The wire format does not change: stdio and Streamable HTTP keep JSON-RPC. Frame
  rules, the 2025-era session behavior and version negotiation are not changed by
  this proposal.

### For a host

- A host using the new data-model API gets one representation of version, method,
  target, metadata and payload regardless of transport; its transport adapter owns
  headers, JSON-RPC framing, response/notification association with the HTTP
  exchange, SSE parsing and route/state tracking.
- The host translates outgoing data-model messages to the wire and incoming wire
  messages back to the data model. It must validate MCP headers against the body
  before dispatch and reject missing or conflicting routing state.
- Streamable HTTP response rules stay: one JSON or SSE response; `subscriptions/listen`
  keeps its SSE response open; closing a request's SSE stream signals cancellation
  without also sending `notifications/cancelled`; this revision has no core
  client-to-server HTTP notifications and no server-initiated wire requests.
- A host that keeps wire-shaped types is **not required** to adopt the new data
  model to communicate. Existing hosts negotiate the same versions and send the
  same JSON-RPC wire format.

### For a client

- Client code can use `MCPRequest`, `MCPNotification`, `MCPResponse` and
  `MCPErrorResponse` and let the transport translate to and from JSON-RPC. The
  transport assigns request IDs, extracts subscription IDs and handles SSE
  responses/notifications in the same HTTP exchange.
- Outgoing requests set `params.name` for `tools/call` and `prompts/get`, `params.uri`
  for `resources/read`, `params._meta["io.modelcontextprotocol/protocolVersion"]`,
  and the HTTP headers (`MCP-Protocol-Version`, `Mcp-Method`, `Mcp-Name`, optional
  `Mcp-Param-*`).
- Existing wire-shaped clients keep working; the proposal adds no SDK tier
  requirements and no wire envelope.

## 3. Our surfaces and what would be touched

| Surface | Current state | What SEP-3498 would touch | Files / tests |
| --- | --- | --- | --- |
| **Transports** | stdio in the standalone entry; Streamable HTTP `/mcp` on the modern 2026-07-28 stateless path (`createMcpHandler`) and the legacy 2025-11-25 session/SSE path (`WebStandardStreamableHTTPServerTransport`); cancellation, resource subscriptions and SSE handling | Wire format does not change, so no immediate change. A future SDK with the data model would change the handler/middleware request type and transport adapters, plus header/body validation and error redaction. The legacy 2025-11-25 path must stay byte-compatible. | `console/agent-env-mcp-server/src/index.ts` (stdio), `console/server.ts` (handler and legacy sessions), `console/src/server/legacy-mcp.ts` (event store), `console/tests/transport-conformance.test.ts` |
| **Server card / discovery** | `/server-card` remote `type: "streamable-http"`, `supportedProtocolVersions: ["2026-07-28"]`, `extensionsInfo`; AI Catalog and setup recipe share the same identity source; live `server/discover` mirrors it | No schema or transport-string change is defined by SEP-3498. The server card protocol version string changes only when a new revision is final and shipped. Discovery documents must stay byte-identical while the current revision stays in force. | `console/src/server/server-card.ts`, `console/src/server/discovery.ts`, `console/src/server/well-known.ts`, `console/agent-env-mcp-server/src/lib/server-identity.ts`, `console/tests/server-card.test.ts`, `console/tests/discovery.test.ts` |
| **`tools/list`** | 390 tools in 52 groups; wire response stays JSON-RPC `result.tools`. The MCP Apps wrapper edits only `_meta.ui` filtering. Tool input schemas carry `x-mcp-header` declarations for `Mcp-Param-*` headers. | No tool names, descriptions, schemas, order or count change. The response wire shape stays JSON-RPC. If the SDK handler signature changes, the wrapper and tool registration types need a type-level migration, not a tool change. `Mcp-Param-*` stays driven by the unchanged `x-mcp-header` annotations. | `console/agent-env-mcp-server/src/mcp-apps/spec.ts`, `console/agent-env-mcp-server/src/lib/list-order.ts`, `console/agent-env-mcp-server/src/lib/tool-metadata.ts`, `console/tests/capabilities.test.ts`, `console/tests/mcp-apps.test.ts`, `console/tests/server-card.test.ts` |
| **Context prefix hashes** | 7 SHA-256 hashes in `console/scripts/context-cost-prefix-hashes.json`; full profile 390 tools / 669,625 bytes / 190,610 tokens | The proposal does not touch tool schemas or order, so no hash change is expected. Any future SDK migration must prove byte-identical `tools/list` across repeat calls and restart with `npx tsx scripts/context-cost-check.mts --live`; hashes must not be rewritten for a migration. | `console/scripts/context-cost-check.mts`, `console/scripts/context-cost-prefix-hashes.json`, `console/docs/context-cost-model.md`, `console/tests/context-optimizer.test.ts` |
| **Conformance baseline** | `console/scripts/mcp-conformance-expected-failures.yaml` has 1 entry against `@modelcontextprotocol/conformance@0.2.0`; conformance CI gate decision D15 is open | SEP-3498 says conformance coverage remains finalization work. The pinned 0.2.0 suite has no data-model scenarios, so the baseline must stay at 1 entry until a released suite adds them. A future release may add request-level `name` mapping, duplicate target, header/body mismatch and round-trip scenarios. Do not edit the baseline to hide early failures. | `console/scripts/mcp-conformance-expected-failures.yaml`, `console/docs/mcp-conformance.md`, `console/docs/mcp-conformance-extensions.md`, `console/tests/transport-conformance.test.ts` |
| **Docs** | Watchlist row 3, transport checklist and SDK readiness docs describe 2026-07-28 and the 2027-03-30 watchlist | Watchlist row 3 and the 2027-01-08 re-check note; transport checklist section; conformance audit notes; SDK migration readiness; discovery/server-card notes if the version string changes; host/client notes when host SDKs adopt the final API. No six-language UI copy change because no UI strings are added. | `console/docs/spec-2027-03-30.md`, `console/docs/transport-conformance.md`, `console/docs/mcp-conformance.md`, `console/docs/mcp-conformance-extensions.md`, `console/docs/sdk-2.6-readiness.md`, `console/docs/discovery.md`, `console/docs/server-card.md`, `console/docs/client-compatibility.md`, `console/docs/host-capabilities.md`, `console/docs/host-matrix.md` |
| **Other code and tests** | `runtime.ts` reads `request.params.name`, `request.params.arguments` and `request.params.uri` in `tools/call`, `resources/subscribe` and `resources/unsubscribe` middleware; diagnostics and test scripts send raw headers; the bridge and console use the SDK `Client` | Future migration touches request/result field access, bridge client calls, integration harness and audit scripts. No product tool behavior changes. | `console/agent-env-mcp-server/src/runtime.ts`, `console/agent-env-mcp-server/src/irreversible/mrtr.ts`, `console/agent-env-mcp-server/src/store/bridge.ts`, `console/server.ts`, `console/tests/interop/harness.ts`, `console/scripts/agent-ux-eval.mts`, `console/scripts/bench-server.mts`, `console/scripts/memory-load.mts`, `console/scripts/protocol-proof.mts` |

## 4. Would implementing now break a published promise?

| Published promise | If we implemented SEP-3498 now | Why |
| --- | --- | --- |
| **7 prefix hashes / byte-identical `tools/list`** | **Risk: yes** | The proposal preserves the JSON-RPC wire, so a careful future migration need not change bytes. But an early SDK/type migration of `tools/list`, tool metadata or serialization could change order or bytes. Do not take that risk before the schema is final. |
| **390 tools in 52 groups / 7 profiles** | **No** | SEP-3498 adds no tool and removes none. Tool count, groups and profiles can stay exactly at 382 / 52 / 7. |
| **675 ms startup gate** | **Risk: yes** | A new SDK line or a translation layer on the startup/request path can add imports, bundle size and cold-start or p95 cost. There is no reason to spend that risk on a draft. Keep the gate config unchanged and measure only after a final SDK release. |
| **Conformance baseline (1 expected-failure entry)** | **Risk: yes** | The current pinned 0.2.0 suite has no SEP-3498 scenarios, and the proposal leaves conformance work to finalization. Implementing early could fail existing pinned checks or tempt a baseline edit. The baseline stays at 1 entry. |
| **6 languages** | **No** | No console or site UI string changes. Technical docs remain English; no i18n catalog update is needed. |
| **20 hosts** | **No direct change** | The wire format and version negotiation stay unchanged, so the 20 host ids and setup defaults do not change. Host-specific SDK notes may be updated later when those SDKs adopt the final data model. |

**Plain answer:** implementing it now would put the prefix hashes, the 675 ms
startup gate and the conformance baseline at risk, and it would break our own rule
of not implementing proposals before they are accepted and final. It would not
change the 390-tool surface, the six languages or the 20 hosts. **Nothing we
publish would break today because we are not implementing it**; this round changes
docs only.

## 5. Gap list, ordered by effort

Estimates are engineer-hours for a future implementation after the proposal is
merged and final. They are planning estimates, not commitments. One gap is closed
now by the single no-cost documentation action.

| # | Gap | Estimate | Status / notes |
| --- | --- | --- | --- |
| 1 | **Dated watch note and 2027-01-08 re-check steps.** Add a link to this pre-review and the exact re-check criteria in `console/docs/spec-2027-03-30.md`. | **0.5 h** | **Closed in R308** (the one no-cost action). On 2027-01-08 check PR #3498 state/head, voting page, 2027-03-30 release page, final schema and conformance release; if it is still open/draft, no code. |
| 2 | **Pin the final/merged text and schema delta.** When the PR merges or updates, fetch the new head/main text, record status, date, version and link, and diff the data model, stdio and Streamable HTTP tables against the version read here (`6e973e9b03d1a01a4687f068aacfbfcce6fddcfc`). | **1 h** | Update this pre-review and the watchlist row; no code. Re-check whether the final text changes `name`/`uri` mapping, headers or transport rules. |
| 3 | **Add wire/data-model fixture cases to the existing transport suite.** Table-driven cases for `tools/call`, `prompts/get`, `resources/read` target mapping; duplicate target rejection; absent vs empty fields; string vs numeric IDs; cancellation/subscription routing state; missing/mismatched headers `400 -32020`. | **2 h** | Extend `console/tests/transport-conformance.test.ts` (no new suite); keep the legacy 2025-11-25 assertions unchanged. |
| 4 | **Run the conformance audit on the released suite and review the baseline.** Rerun the pinned official suite when a release includes SEP-3498 scenarios; keep `console/scripts/mcp-conformance-expected-failures.yaml` at 1 entry unless a change is intentional. | **2 h** | Update `console/docs/mcp-conformance.md` and `console/docs/mcp-conformance-extensions.md`; do not add a conformance CI gate (D15 is open). |
| 5 | **Update host/client adapters, bridge, scripts and test harnesses.** Check `Client` usage over stdio, SSE and Streamable HTTP; raw header scripts; interop harness; host matrix protocol notes. | **3 h** | Files: `console/agent-env-mcp-server/src/store/bridge.ts`, `console/server.ts`, `console/tests/interop/harness.ts`, audit/eval scripts, `console/docs/client-compatibility.md`, `console/docs/host-matrix.md`. No host id or setup default change. |
| 6 | **Re-run every published-surface gate and update the docs.** Prove `tools/list` snapshot, all 7 prefix hashes, 390 tools / 669,625 bytes / 190,610 tokens, startup 675 ms gate and p95 limit; check 6 languages unaffected, 88 suites, 52 groups and 7 profiles; update transport, conformance, watchlist and SDK readiness docs. | **3 h** | Commands: `npx tsx scripts/context-cost-check.mts --live`, `npx tsx tests/transport-conformance.test.ts`, startup gate, conformance audit, `verify:docs`, `check:facts`. Do not change thresholds or baseline to pass. |
| 7 | **Upgrade both SDK packages and lockfiles to the release with the data-model API.** Upgrade `@modelcontextprotocol/server` and `@modelcontextprotocol/client` together in `console/package.json` and `agent-env-mcp-server/package.json`, regenerate both lockfiles, build and typecheck, and re-check lazy chunks and startup. | **4 h** | Use the `console/docs/sdk-2.6-readiness.md` migration pattern; no product version bump in the migration commit. |
| 8 | **Migrate server handlers and middleware to the data-model fields.** Replace `request.params.name` / `arguments` / `uri` and result `_meta` access with the final request/result types in `tools/call`, resources subscribe/unsubscribe, MRTR, prompts, MCP Apps `tools/list` wrapper and list ordering. | **4 h** | Files: `console/agent-env-mcp-server/src/runtime.ts`, `console/agent-env-mcp-server/src/irreversible/mrtr.ts`, `console/agent-env-mcp-server/src/mcp-apps/spec.ts`, `console/agent-env-mcp-server/src/lib/list-order.ts`, `console/server.ts`, `console/src/server/legacy-mcp.ts`, `console/agent-env-mcp-server/src/index.ts`. Tool behavior and wire results must not change. |
| 9 | **Align transport adapters, header validation and error redaction.** Implement or adopt the independent stdio and Streamable HTTP encode/decode rules; validate headers against the body before dispatch; map `Mcp-Param-*`; preserve SSE response association, subscriptions, cancellation and `-32020` redaction; keep the 2025-11-25 wire path intact. | **4 h** | Files: `console/server.ts`, `console/src/server/legacy-mcp.ts`, `console/agent-env-mcp-server/src/index.ts`, `console/agent-env-mcp-server/src/lib/tool-metadata.ts`, `console/agent-env-mcp-server/src/doctor.ts`; verify with `console/tests/transport-conformance.test.ts` and `console/tests/mcp-apps.test.ts`. |

**Total:** 9 gaps, about **23.5 engineer-hours**; 1 gap (0.5 h) is closed now, leaving
8 open gaps (about 23 h). No gap is scheduled before the proposal is merged and
final, except the documentation note done now.

## 6. The one no-cost action taken now

Added one dated watch note to `console/docs/spec-2027-03-30.md` (item 1 under
"What needs work before 2027-03-30") that links to this pre-review and gives the
2027-01-08 re-check: verify PR #3498 merge state and the final schema before any
code. No code, test fixture, protocol-layer change, threshold, tool or baseline
was changed. The same review is recorded here for public reference.
