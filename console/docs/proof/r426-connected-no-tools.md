# R426 (T154): "Connected but no tools" troubleshooting checklist

Date: 2026-12-21. Repository: `mcp-aio`, branch `main`, console version
`0.1.75` (measured by `check:facts`; not bumped). No publish, tag or force push.
Round-38 item T154 maps to R426 in the task table. The change adds dated
documentation and an offline doc check; no product code changed. 399 tools in
53 groups, 88 suites, 20 hosts, 7 profiles, setup defaults, thresholds and
prefix hashes stay unchanged.

## 1. Sources checked (read 2026-12-21)

| Source | Date | What it documents |
| --- | --- | --- |
| [connectorvet: MCP server connected but no tools](https://connectorvet.ai/guides/mcp-server-connected-no-tools) | 2026-12-19 | Causes of a host that says connected but shows no tools: lazy auth needs a `401` with `WWW-Authenticate`, `notifications/initialized` must return `202` with an empty body, clients cache or drop a tool list, and schemas can fail client rules. |
| [datamcp.app: MCP server tools not showing](https://datamcp.app/blog/mcp-server-tools-not-showing) | 2026-12-20 | Cached or dropped tool lists after `list_changed`, schema failures and deferred loading that can hide listed tools. |
| [AutoGPT PR #18419](https://github.com/Significant-Gravitas/AutoGPT/pull/18419) | 2026-12-20 | A host saw only the first 100 entries of a server's 275-entry list. |
| Repo `console/docs/self-setup.md`, `console/docs/doctor.md` | read 2026-12-21 | Existing setup docs had no single troubleshooting checklist for this case; `doctor` checks config, token, endpoint reachability and one `tools/list` count. |

## 2. What the checklist says

New section in `console/docs/self-setup.md`: "Connected but no tools:
troubleshooting checklist (R426, read 2026-12-21)". It lists five causes, each
with one thing to check and one fix:

1. **Lazy auth:** the client never saw a `401` with `WWW-Authenticate`, so it
   never started sign-in. Check the first `/mcp` request in the host log for
   `401` with a `WWW-Authenticate: Bearer` challenge pointing at
   `/.well-known/oauth-protected-resource`. Fix: re-add the server with the
   OAuth URL `https://your-server.example/mcp?profile=gateway`, or set a valid
   `Authorization: Bearer <token>` and reconnect. Our resource metadata and
   `401` path already exist.
2. **`notifications/initialized` not answered with `202`:** the client stops
   before `tools/list`. Check the server or proxy log after `initialize` for
   HTTP `202` with an empty body. Fix: remove or update a proxy or middleware
   that rejects or rewrites the notification, then reconnect.
3. **Cached list after `notifications/tools/list_changed`:** check whether a
   fresh reconnect or host restart shows tools, and whether the client log
   notes a cached list or an ignored list-change notice. Fix: use the host's
   refresh or reload tool list action, or restart the host or reconnect MCP.
4. **Tool schema rejected by the client:** check the client log for schema or
   validation errors that name a tool. Fix: update the host or client; if it
   still rejects a schema, use the `gateway` profile so it loads the short
   list of discovery tools.
5. **Host truncates or hides a long list (some hosts stop around 100
   entries):** the full profile lists 399 tools. Check how many tools the host
   shows and whether it stops at a fixed limit or has a hidden-tools or
   load-more setting. Fix: connect with the `gateway` profile
   (`?profile=gateway`). It keeps `tools/list` short: the discovery path is
   `tool_search`, then `tool_describe`, then `tool_dispatch` (with
   `code_mode_exec` for chains and `submit_feedback` as the fifth tool).

The section also says plainly that `doctor` already covers config and
reachability: Node, home, state files, host config entry with `--host`, token,
and one `tools/list` call to `/mcp` with its tool count. It cannot see
host-side caching, the host's own schema validation, or host truncation or
hiding. If `doctor` reports the endpoint reachable and `tools/list` with a
count but the host shows none, use the checklist.

A dated sources block in the same section lists the three sources above with
their dates and says "read 2026-12-21".

## 3. What the doc check pins

`console/tests/site-start-data.test.ts` (existing suite, 88 suites stay 88)
reads `console/docs/self-setup.md` offline and checks:

- the heading `Connected but no tools` exists;
- the section names all five causes and their check/fix markers:
  `WWW-Authenticate`, `401`, `/.well-known/oauth-protected-resource`,
  `notifications/initialized`, `202`, `list_changed`, `cached list`, `schema`,
  `100`;
- the gateway pointer is present: "connect with the `gateway` profile",
  `?profile=gateway`, `tool_search`, `tool_describe`, `tool_dispatch`;
- the `doctor` note is present with `host-side caching`;
- the dated sources block has `read 2026-12-21`, all three source URLs and the
  dates `2026-12-19` and `2026-12-20`.

Two negative self-checks replace the heading (`## Connected but no tools`) or
the gateway pointer phrase with different text and expect the helper to throw.
If the helper stopped checking the checklist or the gateway pointer, these
`assert.throws` calls fail. No network, server or temp state is used.

## 4. Local gates

All commands ran locally from the repository checkout on 2026-12-21 (Node
`v24.22.1`, Linux). No gate, test, threshold or budget was changed.

| Check | Result | Measured values |
| --- | --- | --- |
| `cd console && npx tsx tests/site-start-data.test.ts` | exit 0 | `site start data tests passed`; checklist and negative self-checks pass |
| `cd console && npm test` | exit 0 | full suite passed (background run), exit code 0, 88 suites unchanged |
| `cd console && npm run lint` | exit 0 | `tsc --noEmit` clean |
| `cd agent-env-mcp-server && npm run verify:docs` | exit 0 | 29 files, 171 relative/repository links, 59 anchors, every link resolves, every number matches the registry |
| `MCP_AIO_DIR=. npm run check:facts` | exit 0 | 0.1.75 with 399 tools in 53 groups, 20 hosts, 88 test suites, 7 client profiles |
| `cd console && npm run verify:generated` | exit 0 | `PASS verify:generated: 13/13 artifacts fresh` |
| `cd console && npm run security:scan` | exit 0 | high=0 medium=113 files=391 packages=394 poisoningBlocking=0 surfacePin=match surfaceManifest=match; generated report unchanged |
| `git diff --check` | exit 0 | clean |

## 5. CI

Push run [50835329689](https://github.com/LukaszZAtos/mcp-aio/actions/runs/50835329689)
on `f8da0fa0` (event `push`, created 2026-12-21T15:33:55Z): **failure**, 22/23
jobs passed. The only failed job is `Operator console`, after `npm test`
passed, at the separate `npx tsx scripts/memory-recall-eval.mts --gate --json`
step: `rag recall@1=0.525` against limit `>=0.65` (`recall@5=0.875` and
latency passed). This is not caused by this docs change: with
`console/docs/self-setup.md` reverted to `1873ce78` and this proof removed,
the same eval on the parent tree still reports `rag recall@1=0.525`
(`corpus_files=505`). The failure is a pre-existing upstream memory recall
gate regression on main; no threshold or gate was changed here.

Companion runs on `f8da0fa0`: `Distribution`
[50835329681](https://github.com/LukaszZAtos/mcp-aio/actions/runs/50835329681)
success, `Lighthouse`
[50835329764](https://github.com/LukaszZAtos/mcp-aio/actions/runs/50835329764)
success, `Server startup and memory gate`
[50835329656](https://github.com/LukaszZAtos/mcp-aio/actions/runs/50835329656)
success, and `Site version`
[50835329867](https://github.com/LukaszZAtos/mcp-aio/actions/runs/50835329867)
failure only in the two known deploy-token jobs (`Deploy production site`
and `Page against the repository`). No manual `workflow_dispatch` was needed.
