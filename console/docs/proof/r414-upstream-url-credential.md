# R414 (T142): upstream federation URL and credential confinement guard

Date: 2026-12-21. Repository: `mcp-aio`, branch `main`, console version
`0.1.75` (measured by `check:facts`; not bumped). Round-37 item T142 maps to
R414 in the task table. No publish, tag or force push. No product code changed:
the four offline tests pin behavior that already held. 384 tools in 52 groups,
88 suites, 20 hosts, 7 profiles, setup defaults, thresholds and prefix hashes
stay unchanged. No upstream OAuth client, credential storage or discovery was
added (D38 stays out).

## 1. Sources checked (all read 2026-12-21)

| Source | Date | What it documents |
| --- | --- | --- |
| [Round 37 research](../research/round37-2026-12.md) | 2026-12-20 | Task T142 / R414 asks for offline checks that credential headers never follow a redirect or reach a second URL, and for the OAuth discovery non-applicability. |
| [Federation brief](../research/federation-brief.md) | 2026-12-20 | Path A uses static env-var credentials bound to one exact URL, refuses redirects, has no OAuth discovery, and never forwards credentials. |
| [R386 auth URL binding](../research/r386-auth-url-binding.md) | 2026-12-20 | `AGENT_ENV_UPSTREAM_AUTH_URLS` maps an env-var name to one exact normalized URL; mismatches return `auth_unavailable` and send no request. |
| [Upstream probes guide](../upstream-probes.md) | 2026-12-21 | Documents redirect refusal (`maxRedirects: 0`), exact URL binding, static Bearer or `X-API-Key` auth and hidden `failure` codes. |
| [client.ts](../../agent-env-mcp-server/src/federation/client.ts) | 2026-12-21 | `withUpstream` checks exact URL equality, validates `request.url === record.url`, allows only POST JSON-RPC methods, sends only allowlisted headers plus one configured auth header, and calls `fetchGuarded` with `maxRedirects: 0`. |
| [call.ts](../../agent-env-mcp-server/src/federation/call.ts) and [ssrf.ts](../../agent-env-mcp-server/src/lib/ssrf.ts) | 2026-12-21 | Calls reuse `withUpstream`; `fetchGuarded` refuses any 3xx when `maxRedirects: 0`; response links and cursors are data only. |
| [LiteLLM GHSA-p8hg-wgxh-3m7x](https://github.com/BerriAI/litellm/security/advisories/GHSA-p8hg-wgxh-3m7x) and [fastmcp-ts GHSA-c5f5-r5g6-7g35](https://github.com/PrefectHQ/fastmcp/security/advisories/GHSA-c5f5-r5g6-7g35) | 2026-12-18 / 2026-12-15 | The failure modes this guard pins against: trusting discovery endpoints or sending a client secret to an advertised authorization server. |

## 2. Changes shipped

- `console/tests/execution-security.test.ts` (existing suite, 88 suites stay
  88): adds four deterministic offline tests and calls them from `main()`:
  `testR414ExactUrlBinding`, `testR414RedirectRefusal`,
  `testR414NoOAuthDiscovery` and `testR414NoCredentialForwarding`. They use the
  existing injected transport and resolver only; no live network, no sleeps,
  no new suite or dependency.
- `console/docs/continuous-improvement-tasks.json`: marks T142 / R414
  `landed`, raises round 37 `landed` from 2 to 3, and records the test list.
- `console/CHANGELOG.md`: adds the R414 / T142 Unreleased entry.
- No product source file changed. The federation path already held all four
  properties; the tests now fail if a later change weakens any of them.

## 3. Tests: what each pins, what it would catch, and code status

| Test | What it asserts | A change that would make it fail | Code status |
| --- | --- | --- | --- |
| `testR414ExactUrlBinding` | A bound `Authorization` header is sent to `https://mcp.r414.test/mcp` on every probe request. Records for a different host, port (including explicit `:443`), scheme, path prefix, trailing slash, query string or userinfo return `{ status: "degraded", reason: "auth_unavailable" }` with zero transport calls. A binding that names any such variant also returns `auth_unavailable` with zero calls for the canonical URL, and no result contains the canary. | Removing the `urls[envVar] === record.url` equality check, comparing only host/origin, accepting a path prefix or normalized URL as equal, or sending a request before the binding check would leak the credential to a non-bound URL or at least make a request. | Already held; no fix needed. The exact string check in `withUpstream` rejects every variant before any transport call. |
| `testR414RedirectRefusal` | For 301, 302, 303, 307 and 308, with `Location` pointing to another host or another path on the same host, both probe and call make exactly one request total. That request goes only to the bound URL and carries the static `Authorization` header once; the redirect target gets zero requests and no second request has a credential header. Probe returns `redirect_rejected:<status>`; call returns `call_failed`; results contain no canary. | Allowing redirects (`maxRedirects > 0`), re-sending the auth header on a redirect hop, retrying after a 3xx, or following a same-origin path redirect would show a second transport call or a credential-bearing request to the target. | Already held; no fix needed. `fetchGuarded` is called with `maxRedirects: 0` and throws on any 3xx before a second hop. |
| `testR414NoOAuthDiscovery` | With a fake upstream that answers 401 with `WWW-Authenticate: Bearer resource_metadata="https://auth.r414.test/.well-known/oauth-protected-resource"` plus a `Link` header and JSON body naming authorization-server and token endpoints, both public and authenticated probe/call make one POST to the bound URL only. No GET, no `/.well-known`, no OAuth metadata URL, no global `fetch` call, and no invented auth header appear. With no configured auth, no auth header is sent even when a secret is present in the environment. With configured auth, only the static `Authorization: Bearer <value>` or `X-API-Key: <value>` header is sent, on probe and call; no other credential header is added. | Adding OAuth discovery, protected-resource or authorization-server metadata fetch, a token endpoint call, an OAuth auth provider, a 401-triggered retry, a global `fetch` path, or a second auth header would add a request, a forbidden URL or method, or an extra auth header. | Already held; no fix needed. The transport accepts only POST `initialize`, `notifications/initialized`, `tools/list` or `tools/call` and builds auth only from the configured env-var header. |
| `testR414NoCredentialForwarding` | Three records share one transport: `alpha` with `Authorization` canary A, public `beta` with no auth, and `gamma` with `X-API-Key` canary B. Each probe and call stays on its own URL; beta gets no credential header and no canary; gamma gets only its own `X-API-Key` and never A. An alpha `nextCursor` equal to `https://evil.r414.test/follow-up` is sent back only as a JSON-RPC `params.cursor` POST to the alpha bound URL (one cursor request, zero evil requests), and `tools/call` content/structuredContent links, cursors and `resource_link` URIs cause zero follow-up fetches. | Sharing or falling back to another upstream's env var or header, keeping a first upstream's credential in a shared client, or turning a cursor or link from a response into a URL fetch would put canary A in another upstream's headers or send a request to the evil URL. | Already held; no fix needed. `withUpstream` resolves one credential per record from its own env-var reference; cursors are JSON-RPC parameters and response links are data only. |

Red/green check: the four tests pass against the unchanged product code
(`npx tsx tests/execution-security.test.ts`, exit 0). No hole was found, so
there was no product fix and no narrowing change.

## 4. Local gates

All commands ran locally from the repository checkout on 2026-12-21 (Node
`v24.22.1`, Linux). No gate, test, threshold or budget was changed.

| Check | Result | Measured values |
| --- | --- | --- |
| `cd console && npx tsx tests/execution-security.test.ts` | exit 0 | four `PASS R414` lines and `ALL EXECUTION SECURITY TESTS PASSED` |
| `cd console && npm test` | exit 0 | `NPMTEST_RC:0`; full suite passed, including the four `PASS R414` lines; 88 suites unchanged |
| `cd console && npm run lint` | exit 0 | `tsc --noEmit` clean |
| `cd console && npm run build` | exit 0 | client and server builds completed; `server.mjs=2326.7KiB` |
| `cd console && npm run i18n:gate` | exit 0 | 115 UI files + server files, 101 allowlisted texts, 4 allowlisted paths |
| `cd console && npm run security:scan` | exit 0 | high=0 medium=113 files=385 packages=391 poisoningTools=382 poisoningSkills=6 poisoningBridge=0 poisoningBlocking=0 poisoningWarnings=0 surfacePin=match surfaceManifest=match |
| `cd console && npm run verify:generated` | exit 0 | 11/11 artifacts fresh |
| `cd agent-env-mcp-server && npm run verify:docs` | exit 0 | 29 files, 171 links, 27 numbers, 88/88 documented tools, 384 tools in 52 groups |
| `MCP_AIO_DIR=. npm run check:facts` | exit 0 | 384 tools, 52 groups, 20 hosts, 88 suites, 7 profiles, version 0.1.75 |
| `git diff --check` | exit 0 | clean |

The known three site checks that need a missing deploy credential were not
touched.

## 5. CI

- Commit `e2dd974a` was pushed to `main` after `git pull --rebase origin main`.
- Manual dispatch run [50802375201](https://github.com/LukaszZAtos/mcp-aio/actions/runs/50802375201)
on `e2dd974a` (`workflow_dispatch`): completed `success`, 23/23 jobs
passed, including `Documentation claims`, Node 20/22/24,
`Dependency and surface scan`, `Operator console`, `Root site`, `Console
widths` and `Site release sync`.
- Push run [50802363412](https://github.com/LukaszZAtos/mcp-aio/actions/runs/50802363412)
on `e2dd974a`: completed `success`, 23/23 jobs passed.
- Check-runs for `e2dd974aa479080c733dd327b2bb652cecabc798`: 53 total,
51 `completed:success`, 2 `completed:failure`. The two failures are the
known Site version jobs `Page against the repository` and
`Deploy production site` in run
[50802363471](https://github.com/LukaszZAtos/mcp-aio/actions/runs/50802363471),
which stay red on the missing deploy credential; they were not touched.
