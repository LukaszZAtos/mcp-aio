# R424 (T152): Events `Mcp-Name` minimum client SDK 2.6.0 compatibility note

Date: 2026-12-21. Repository: `mcp-aio`, branch `main`, console version
`0.1.75` (measured by `check:facts`; not bumped). No publish, tag or force push.
Round-38 item T152 maps to R424 in the task table. The change adds dated
documentation and an offline doc check; no product code changed. 384 tools in
52 groups, 88 suites, 20 hosts, 7 profiles, setup defaults, thresholds and
prefix hashes stay unchanged.

## 1. Sources checked (read 2026-12-21)

| Source | Date | What it documents |
| --- | --- | --- |
| [SEP-3415 Events extension](https://modelcontextprotocol.io/seps/3415-events-extension) | specification 2026-07-28 | Streamable HTTP routing headers: the client MUST set `Mcp-Name` to `params.name` (the event name) on `events/poll`, `events/stream`, `events/subscribe` and `events/unsubscribe`. It lets intermediaries and load balancers route and rate-limit by event type without parsing the body. `events/list` has no `params.name` and carries no `Mcp-Name`. Non-ASCII event names use the Base64 sentinel. A request with a missing or mismatched `Mcp-Name` is rejected with HTTP `400 Bad Request` and `HeaderMismatch` (`-32020`). |
| [MCP specification 2026-07-28, Streamable HTTP](https://modelcontextprotocol.io/specification/2026-07-28/basic/transports/streamable-http) | 2026-07-28 | Standard request header `Mcp-Name` mirrors `params.name` or `params.uri`; missing or mismatching required headers are `HeaderMismatchError` `-32020` with HTTP `400`. |
| [TypeScript SDK 2.6.0 release](https://github.com/modelcontextprotocol/typescript-sdk/releases/tag/v2.6.0) | published 2026-12-17 | Release that adds the Events extension and the `Mcp-Name` client/server behavior. |
| [TypeScript SDK client CHANGELOG 2.6.0](https://github.com/modelcontextprotocol/typescript-sdk/blob/v2.6.0/packages/client/CHANGELOG.md) | v2.6.0 | "Clients now send `Mcp-Name` on `events/poll`, `events/stream`, `events/subscribe` and `events/unsubscribe`", and `createMcpHandler` requires it on 2026-07-28 (`400` / `-32020` when missing or not matching `params.name`), whether or not the server serves Events. "SDK clients up to 2.5.0 do not send it, so if you serve these methods with your own handlers, upgrade your clients before the server." |
| [Reference servers PR #6009](https://github.com/modelcontextprotocol/servers/pull/6009) | merged 2026-12-20 | Upgrades the reference servers to SDK 2.6.0 and adds `events-http.test.ts`; before (2.5.0) a header-less `events/poll` returned 200, after (2.6.0) a missing or mismatched `Mcp-Name` is `400` / `-32020` on all four methods. |
| [Inspector PR #3352](https://github.com/modelcontextprotocol/inspector/pull/3352) | merged 2026-12-20 | Upgrades Inspector to SDK 2.6.0 and removes its local `Mcp-Name` fetch wrapper (`createEventsMcpNameFetch`) because the 2.6.0 transport sends the header itself; a request without the header still gets `400` / `-32020`. |
| Repo `console/docs/events.md`, `console/docs/client-compatibility.md` | read 2026-12-21 | Existing Events and client compatibility docs; neither named the minimum client SDK version for `events/*` or the `Mcp-Name` requirement. |

## 2. What the note says

- **What `Mcp-Name` is for:** on Streamable HTTP it is the routing header that
  carries `params.name` (the event type) on `events/poll`, `events/stream`,
  `events/subscribe` and `events/unsubscribe`, so transport intermediaries and
  load balancers can route and rate-limit by event type without parsing the
  request body. `events/list` carries no `Mcp-Name`. A non-ASCII event name
  uses the transport Base64 sentinel encoding.
- **Since which client SDK version:** `@modelcontextprotocol/client` 2.6.0
  (released 2026-12-17) sends `Mcp-Name` on all four methods. **Client SDK
  2.6.0 or newer is the minimum client version.**
- **Older SDK behavior:** clients built on SDK 2.5.0 or older do not send it.
  On protocol 2026-07-28 our SDK 2.6.0 handler requires it whether or not the
  server serves Events, so an older client gets HTTP `400 Bad Request` with
  `-32020` (`HeaderMismatch`). The 2025-11-25 era is not affected because
  Events requires 2026-07-28.
- **What a server should do:** validate `Mcp-Name` against the request body
  and reject a missing or mismatched header with HTTP `400` and `-32020`; do
  not weaken the check for older clients. Upgrade clients before servers when
  you serve these methods with your own handlers. Inspector 2.20.0 (PR #3352)
  and reference servers (PR #6009) rely on the SDK 2.6.0 transport.

## 3. Where the note lives and what the check pins

- `console/docs/events.md`: new section "Client compatibility: `Mcp-Name` on
  `events/*` (read 2026-12-21)" after the intro, with the routing purpose, the
  minimum client SDK 2.6.0, the `400` / `-32020` result for older clients, the
  server rule, Inspector 2.20.0 / PR #3352, reference servers PR #6009, and
  the dated source list.
- `console/docs/client-compatibility.md`: new section "Events and the
  `Mcp-Name` header (read 2026-12-21)" that clarifies the earlier client run
  covers core methods, not `events/*`, then states the same minimum version,
  older-client result, server rule and dated source list.
- `console/tests/events-extension.test.ts` (existing suite, 88 suites stay 88):
  offline document check at the start of `main()`, before any server or temp
  home setup. Pure file-read text checks; no network.
- `console/docs/continuous-improvement-tasks.json`: marks T152 / R424
  `landed`, raises round 38 `landed` from 1 to 2 and records the test list.
- `console/CHANGELOG.md`: adds the R424 / T152 Unreleased entry (version stays
  0.1.75).
- Added this proof file (`git add -f`; `console/docs/proof/` is ignored).

| Check | What it asserts | A change that would make it fail |
| --- | --- | --- |
| Note content in both docs | `client SDK 2.6.0 or newer is the minimum client version`, `400`, `-32020`, all four methods (`events/poll`, `events/stream`, `events/subscribe`, `events/unsubscribe`), six dated source URLs and `read 2026-12-21`. | Removing or changing the 2.6.0 minimum, the error shape, a method name, a source URL or the read date in either doc fails the assertion. |
| Negative removal checks | Replacing every `2.6.0` with `2.5.0` in `events.md` throws `minimum client version`; replacing `read 2026-12-21` with `read 2026-12-01` throws `2026-12-21`; replacing a source URL throws `must cite the dated source`. | If the helper stops checking the SDK version, the read date or the source URL, these `assert.throws` calls fail. |
| Existing server refusal test | The R341 block in the same suite still proves `events/poll` without `Mcp-Name` and with a mismatched `Mcp-Name` returns HTTP `400` / `-32020`. | Weakening the server header check or the test fails the suite. |
| Counts and defaults | `check:facts` reports 0.1.75, 384 tools in 52 groups, 20 hosts, 88 suites, 7 profiles; no host row, setup default or tool changed. | Changing any count, host, default or version fails `check:facts` or the existing host/tool checks. |

## 4. Local gates

All commands ran locally from the repository checkout on 2026-12-21 (Node
`v24.22.1`, Linux). No gate, test, threshold or budget was changed.

| Check | Result | Measured values |
| --- | --- | --- |
| `cd console && npx tsx tests/events-extension.test.ts` | exit 0 | `events-extension.test.ts: ok`; the new doc check and negative self-checks pass, R341 header refusal stays green; rerun after rebase also exit 0 |
| `cd console && npm test` | exit 0 | full suite passed in background, exit code 0, 88 suites unchanged |
| `cd console && npm run lint` | exit 0 | `tsc --noEmit` clean (rerun after rebase exit 0) |
| `cd agent-env-mcp-server && npm run verify:docs` | exit 0 | 29 files, 171 relative/repository links, 59 anchors, every link resolves, every number matches the registry (rerun after rebase exit 0) |
| `MCP_AIO_DIR=. npm run check:facts` | exit 0 | 0.1.75 with 384 tools in 52 groups, 20 hosts, 88 test suites, 7 client profiles (rerun after rebase exit 0) |
| `cd console && npm run verify:generated` | exit 0 | `PASS verify:generated: 13/13 artifacts fresh` after rebase |
| `cd console && npm run security:scan` | exit 0 | high=0 medium=113 files=386 packages=391 poisoningSkills=7 poisoningBlocking=0 surfacePin=match surfaceManifest=match; generated report unchanged |

Rebase: `git pull --rebase --autostash origin main` moved the base from
`5ebe84b9` to `0acfa7d8` (upstream site agent-skill section and proof). On the
rebased tree I reran the focused Events suite, `lint`, `verify:generated`
(13/13 fresh), `check:facts` and `security:scan`; all passed. `verify:docs`
initially failed on the upstream file `console/docs/proof/site-agent-skill.md`
(lines 26 and 63 wrote the numeral 5 directly before `tools`, which the docs
contract reads as a wrong tool count). I changed those two phrases to `five
tools`, matching the registry; `verify:docs` then passed. No product code or
count changed.

## 5. CI

First push run [50828241667](https://github.com/LukaszZAtos/mcp-aio/actions/runs/50828241667)
on `e9ec4a1c` (event `push`, created 2026-12-21T14:58:48Z) failed: Node 20,
Node 22, Node 24 and Documentation claims failed only because this proof file
line 91 wrote the numeral 5 directly before `tools`, which `verify:docs` reads
as a wrong tool count. Server memory load failed with `EADDRINUSE` on port
43685 (a port collision in that job). The test and doc behavior passed. Fixed
the proof wording and pushed a fresh commit for a new first-attempt run.

Fresh run [50829155094](https://github.com/LukaszZAtos/mcp-aio/actions/runs/50829155094)
on `79a41baf` (event `push`, created 2026-12-21T15:03:21Z): **success**, all
**23/23 jobs completed with success**, 0 failed. No manual
`workflow_dispatch` was needed. No deploy workflow or site was changed.
