# R368 — Federation loose ends proof (`allowLocal`, audit, approve, live upstream)

Date: 2026-12-20. Repository `LukaszZAtos/mcp-aio`, branch `main`. Started from
`03a9d379` after fetching `origin/main`; rebased onto latest `origin/main`
(`cfcff0bd`) before the commit. Other chats' commits are kept; another chat
advanced `main` to **0.1.73** while the work ran (the task started at 0.1.72)
and this change does not revert or bump that version. **391 tools in 52 groups**,
**88 suites**, **7 client profiles** stay unchanged. Federation limits stay
unchanged: 10 records, 15 entries per server, 30 entries total, 600 tokens per
entry, 4,000 per server, 8,000 global and 10,000 discovery/worst-case. No
publish, tag, force push, tool or OAuth/tenant change.

## Risk closure table

| Risk | What was done | Evidence |
| --- | --- | --- |
| `allowLocal` reachable from production | Removed the `allowLocal` option from the production federation and SSRF public APIs: `ProbeOptions` (`console/agent-env-mcp-server/src/federation/client.ts`), `UpstreamStoreOptions` and `approveSuspect` (`console/agent-env-mcp-server/src/federation/store.ts`), `validateUpstreamUrl`/`validateUpstreamInput` (`console/agent-env-mcp-server/src/federation/validation.ts`) and `SsrfOptions` (`console/agent-env-mcp-server/src/lib/ssrf.ts`). Local-socket tests now use the separate test factory `console/agent-env-mcp-server/src/federation/test-factory.ts` (`probeUpstreamForTest`, `fetchGuardedForTest`), which enters the test-only `console/agent-env-mcp-server/src/lib/ssrf-test-hook.ts` context for one call. The server entry point and routes never import the factory. Production loopback is refused before DNS or a socket request with `blocked_target:loopback`; admin URL validation refuses it with `UPSTREAM_INVALID_URL`. Documented in `console/docs/upstream-probes.md`. | `testR365ProbeRealSocketAndErrors` in `console/tests/execution-security.test.ts`: production `probeUpstream` of the real local socket returns `{"status":"degraded","reason":"blocked_target:loopback"}`; an attempted `{allowLocal:true}` argument returns the same; `validateUpstreamUrl` with `{allowLocal:true}` rejects with `UPSTREAM_INVALID_URL`; the socket receives 0 requests for those attempts. The test factory path still opens the real local streamable-http socket. |
| Audit write failure silent | Every federation admin change still writes one trace audit event. The helper now waits with `TraceStore.waitForPendingStrict()`; on any write error it appends the same event with `fallback: true` to `$AGENT_ENV_HOME/audit-fallback.jsonl` and keeps the audit event fields (`meta.audit`, group, action, actor, at, recordId, digest). Every admin mutation response returns `auditDegraded` and `GET /upstream` returns the sticky `auditDegraded` flag. Normal writes return `false`. | `testR368AuditFallback` in `console/tests/resilience.test.ts`: forced `traces.record` failure still completes edit and suspect changes; responses return `auditDegraded: true`; `GET /upstream` returns `auditDegraded: true`; `audit-fallback.jsonl` has 2 events with actor, valid time, record ID, digest and `fallback: true`; clean app returns `auditDegraded: false` before the failure. |
| Approve suspect trusted stale snapshot | `POST /upstream/:id/approve` (`UpstreamStore.approveSuspect`) now runs a fresh probe when the network is available and compares the returned digest with the kept snapshot/pin. Matching digest restores `ready` and verified call access. Changed digest keeps `degraded` + `suspect`, sets `failure: "digest_drift"`, `pendingDigest` and `driftDetected: true`, and stays hidden/not callable. Without network it approves from the kept snapshot and pin, clears `suspect`, sets `unverified: true`, keeps `status: "degraded"` and `toolCount: 0`, and removes the record from discovery/resolve/call until the next good probe clears `unverified`. | `testR368ApproveSuspectFreshAndOffline` in `console/tests/resilience.test.ts`: online approve performs fresh `tools/list`, matches the digest and restores call access; offline approve keeps snapshot/pin, returns `degraded`, `suspect: false`, `unverified: true`, `toolCount: 0`, hides discovery and refuses the old call; the next good probe restores `ready` and call works; online digest mismatch stays suspect, reports `driftDetected: true` and `pendingDigest`, and is not callable. Existing `testR365FederationAuditAndQuarantine` approve flow also passes. |
| Live public HTTPS upstream missing | Added optional `console/tests/live-upstream.test.ts` (not in the 88-suite `npm test` command). It runs only with `AGENT_ENV_LIVE_UPSTREAM_TEST=1` and skips when network is unavailable. Public MCP server used: DeepWiki, `https://mcp.deepwiki.com/mcp` (override with `AGENT_ENV_LIVE_UPSTREAM_URL`; optional bearer token `AGENT_ENV_LIVE_UPSTREAM_TOKEN` bound to that exact URL). The probe validates SSE and JSON responses. Added separate nightly workflow `.github/workflows/live-upstream.yml` (`schedule` at 04:00 UTC and `workflow_dispatch`); pull requests never run it and existing CI jobs are unchanged. The test prints handshake, `tools/list`, context cost and probe time. | Local run with `AGENT_ENV_LIVE_UPSTREAM_TEST=1 npx tsx tests/live-upstream.test.ts` (exit 0): `handshake: ok (initialize + notifications/initialized)`, `tools/list: 3 entries (live__ask_wiki_question, live__read_wiki_contents, live__read_wiki_structure)`, `context cost: gateway=24/600 tool_search=12/4000 full=366/8000 worstCase=402/10000`, `probe time: 268 ms`. Nightly workflow run result is reported with the handoff. |

## Red before the change

The new tests were written first on the unchanged tree before implementation
(both commands from `console/`, exit 1 each):

| Test command (from `console/`) | Failure before implementation |
| --- | --- |
| `npx tsx tests/execution-security.test.ts` | `ERR_MODULE_NOT_FOUND` for `console/agent-env-mcp-server/src/federation/test-factory.ts`; production still exposed `allowLocal`, and `blocked_target:loopback` classification was absent. |
| `npx tsx tests/resilience.test.ts` | `ERR_MODULE_NOT_FOUND` for `console/agent-env-mcp-server/src/federation/test-factory.ts`; no `auditDegraded` response/GET field, no `audit-fallback.jsonl`, and approve still restored `ready` from the kept snapshot without a probe or `unverified` state. |

## Gates

| Gate | Result |
| --- | --- |
| `npm test` (existing 88-suite command) | Passed on base `03a9d379` with this change; log ended `ALL 88 ALL-IN-ONE MCP PLATFORM TEST SUITES PASSED` (exit 0). Targeted execution-security, resilience and token-budget suites were rerun after the final rebase (see CI on the pushed commit for the full suite on the final tree). |
| `npm run lint` | Exit 0. |
| `npm run build` | Exit 0; `server.mjs=2274.8KiB` on the rebased 0.1.73 tree. |
| `Server memory load` (`scripts/memory-load.mts --calls=300 --sessions=50 --step=50 --no-write`) | Exit 0: `rss100=132.7MB`, `growth=4.76%` (limit 15), `rssAfterGcVsStartPct=16.48%` (limit 20), `rssAfter100Mb=132.70` (limit 450). |
| `Official client interoperability` | Exit 0 with local `mcp==2.3.0`: TypeScript SDK 2.6.0 + Python SDK 2.3.0, 6/6 scenarios; nginx 1.24.0 + Caddy 2.10.2 proxies; failure recovery 8/8 in 16,486 ms. |
| `verify:docs` | Exit 0 (`391 tools in 52 groups`, `88 suites`, links, anchors, claims). |
| `check:facts` | Exit 0: `0.1.73 with 391 tools in 52 groups, 88 test suites, 7 client profiles`. |
| `verify:generated` | Exit 0 after regenerating the scan report: `6/6 artifacts fresh`. |
| `security:scan` | Exit 0: `high=0 medium=104 files=364 packages=394 poisoningTools=382 poisoningSkills=6 poisoningBridge=0 poisoningBlocking=0 poisoningWarnings=0 surfacePin=match surfaceManifest=match`; committed report refreshed. |
| Context cost `--check` | Exit 0: 7 profile prefix hashes and token totals, 116 USD figures / 59 recomputed values, site data match. |
| Context cost `--live` | Exit 0: in-process measurement (no `CONTEXT_COST_LIVE_URL` set); 7 profile hashes match. |
| Optional live upstream test | Exit 0 as detailed in the table above; answered with 3 entries in 268 ms. |

## Notes

- The pre-existing `AGENT_ENV_SSRF_ALLOW_LOCAL` setting for `web_fetch` and
  `http_request` stays as a test-only setting for those tools; the federation
  API no longer has any such setting, environment variable or argument, and
  the federation production probe rejects loopback before any request.
- The SSE parser in `console/agent-env-mcp-server/src/federation/client.ts` is required by the live public
  server, which answers valid JSON-RPC messages as `text/event-stream`.
- `console/tests/live-upstream.test.ts` is optional and outside the 88-suite
  command; the new nightly job is in its own workflow file so pull request CI
  is unchanged.
