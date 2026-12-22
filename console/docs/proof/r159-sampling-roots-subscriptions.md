# R159 — client sampling, roots and resource subscriptions (L7)

Round 16, gap L7 from `console/docs/research/round16-2026-12.md`.
Version stays 0.1.72, tool count stays 384 tools in 52 groups, dependencies are
unchanged, no new tool or test suite was added.

## What was done

### Roots (`roots/list` + `notifications/roots/list_changed`)

- `console/agent-env-mcp-server/src/lib/client-roots.ts`:
  `normalizeClientRootUris` keeps only absolute `file://` directories
  (max 20, de-duplicated, rejects null bytes, non-file URIs, relative paths and
  overlong URIs), `existingDirectories` keeps only existing directories,
  `ClientRootsRegistry` caches one snapshot per session and `refreshClientRoots`
  asks the client once. A client without the `roots` capability, a failed
  request or an empty list records an empty snapshot and keeps the configured
  workspace.
- `console/agent-env-mcp-server/src/runtime.ts`: on the 2025 era the server
  asks for roots after `initialize` (`oninitialized`) and on
  `notifications/roots/list_changed`; the registry is per MCP session.
- `console/agent-env-mcp-server/src/tools/workspace.ts`:
  `resolveWorkspaceTarget` tries `AGENT_ENV_WORKSPACE_DIR` first and then the
  client roots; `sandbox` stays sandbox-only. `fs_list`, `fs_read`, `fs_write`,
  `fs_edit`, `fs_grep` and `fs_delete` use it; deleting a client root itself is
  still refused.
- `console/server.ts`: one shared `ClientRootsRegistry` for legacy sessions;
  the entry is deleted in `closeLegacySession`. The 2026-07-28 era has no
  server-to-client `roots/list`, so it keeps the configured workspace.

### Resource subscriptions (`resources/subscribe` / `resources/unsubscribe`)

- `console/agent-env-mcp-server/src/lib/resource-subscriptions.ts`:
  `isSubscribableResourceUri` rejects stable resources (`agentenv://setup`,
  `agentenv://manual`, `agentenv://playbooks*`, `agentenv://profiles`,
  `ui://*`) and allows dynamic ones (memory, skills, tasks, goals, handovers,
  prompts, workflows, providers, RAG collections, orchestrator projects,
  governance policies, resume, artifacts). `resourceUrisForToolCall` maps a
  successful write tool to the changed URIs.
- `console/agent-env-mcp-server/src/runtime.ts`: registers
  `resources/subscribe` and `resources/unsubscribe` handlers, rejects stable
  URIs with `ProtocolError(-32602)`, advertises
  `resources: { subscribe: true, listChanged: true }`, keeps a per-session
  `Set` on the legacy path and sends `notifications/resources/updated` after a
  successful write only to subscribed sessions; the notification carries only
  the URI. On the modern path it publishes the URI to the shared event bus.
- `console/server.ts`: legacy sessions own `subscribedResourceUris` and a
  `sendResourceUpdated` callback bound to that session's server; modern
  `createMcpHandler` receives an `InMemoryServerEventBus` shared by all
  requests with the same caller token (bounded to 200 tokens), so a POST tool
  call notifies a GET `subscriptions/listen` stream of the same token and no
  other token or session.

### Sampling (`sampling/createMessage`)

- `console/agent-env-mcp-server/src/config.ts`:
  `samplingEnabled` from `AGENT_ENV_SAMPLING_ENABLED` (default off).
- `console/agent-env-mcp-server/src/lib/client-sampling.ts`:
  `buildSamplingParams` redacts prompt and system text (`redactText`), caps
  them at 24k/4k characters, sets `maxTokens: 1024`, `includeContext: 'none'`
  and never sends `tools` (no loop). `extractSamplingText` redacts the answer.
  The legacy path checks `getClientCapabilities()?.sampling` and calls
  `createMessage` once with a 30 s timeout; the modern path checks the request
  envelope, returns `inputRequired` with `sampling/createMessage`, and reads
  the retry's `inputResponses` via `inputResponse` (`kind: 'sampling'`).
- `console/agent-env-mcp-server/src/tools/inference.ts`: `ai_complete` tries
  the configured provider first; only when no provider is resolved, the flag
  is on and the client supports sampling does it use the client model. Without
  the capability, with the flag off, or on failure the existing provider error
  is returned. Sampling is a client capability; the server advertises no
  sampling capability of its own.

## Tests

`console/tests/capability-gaps.test.ts` (existing suite, no new suite, still 88)
now exercises, over `InMemoryTransport` with the official SDK client:

- roots normalization (file root kept, `https://` and relative paths rejected);
- initial `roots/list` and refresh after `notifications/roots/list_changed`;
  reading from a client root succeeds, reading a path outside all roots fails,
  and the configured workspace still works;
- `resources/subscribe` on `agentenv://tasks` then `task_add` produces
  `notifications/resources/updated` with only the URI; `unsubscribe` stops
  further notifications; subscribing to `agentenv://setup` rejects with
  "not subscribable"; a write in another session does not notify this session;
- sampling with the flag on: `ai_complete` returns `client-sampling`, the host
  receives one `sampling/createMessage` with no `tools`, `maxTokens <= 1024`,
  and `sk-...` in the prompt is replaced by `[REDACTED:api_key]`;
- sampling without the client capability returns the existing error; with the
  flag off a capable client receives no sampling request.

Focused run:

```
cd console && npx tsx tests/capability-gaps.test.ts
PASS capability gaps: time_convert, doc_to_markdown, archive_read, R159 client protocol
```

## Gates

- `cd console && npm run lint` — pass.
- `cd console && npm run build` — pass (client + `dist-server/server.mjs` and
  `dist-server/stdio.mjs`).
- `cd console && npm run i18n:gate` — pass.
- `cd console && npm test` — pass (full 88-suite run; see log).
- `cd agent-env-mcp-server && npm run verify:docs` — pass after citing full
  repository paths in `console/docs/operator-runbook.md`.
- `npm run check:facts` — pass (384 tools / 52 groups / 88 suites / 0.1.72).
- `cd console && npm run security:scan` — high 0, medium 74, 285 source files;
  `console/docs/proof-security/dependency-scan.md` refreshed (source file count
  from 282 to 285, no new dependency or package).

## Docs

- `console/docs/client-compatibility.md` — new "Client-side MCP features" section.
- `console/README.md` — feature bullet with the sampling flag and limits.
- `console/docs/operator-runbook.md` — section 50.
- `console/CHANGELOG.md` — entry under 0.1.72.
- `console/docs/proof-security/dependency-scan.md` — refreshed by the scan.
