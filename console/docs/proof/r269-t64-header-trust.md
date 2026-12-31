# R269 / T64 — request-header trust matrix (Host, X-Forwarded-*, Forwarded, X-Devin-*, Origin, User-Agent)

Date: 2026-12-19. Version stays 0.1.72; 399 tools in 53 groups, 88 test
suites, 7 client profiles, 20 hosts, 6 languages. No new tool, route, auth
default, allowlist entry, threshold, ranking, frozen set or host count changed.

## Real bug found and fixed

In `console/server.ts`, `requestBaseUrl` built every public URL from request
headers when `APP_URL` was unset:

- `X-Forwarded-Proto` was copied into the URL without a scheme check, so a
  request could produce `javascript://...` in OAuth metadata, the `/authorize`
  page, `WWW-Authenticate resource_metadata`, the Server Card, AI Catalog,
  setup recipe and agent-feedback discovery (the Sylius Host-header SSRF
  lesson in its URL-building form).
- `X-Forwarded-Host` (or `Host`) was copied without a host check, so
  `X-Forwarded-Host: evil.example` made the public OAuth authorization-server
  metadata advertise `https://evil.example/authorize`, `https://evil.example/token`
  and `issuer: https://evil.example`, and put `evil.example` into the 401
  `resource_metadata` on `/mcp`.
- `/api/overview`, `/api/mcp/profiles` and `/api/access` built `mcpHttpUrl`,
  `mcpHttpBaseUrl` and `httpUrl` from raw `req.headers.host`.

Fix in `console/server.ts`:

- `requestBaseUrl` keeps `APP_URL` first. Without it, `X-Forwarded-Proto` is
  accepted only as `http` or `https` (first comma value, lower-cased);
  `X-Forwarded-Host` and `Host` are used only when the value passes
  `hostNameFromHeader` and its host name is in the existing `/mcp` Host
  allowlist (`allowedMcpHostsFor`: loopback, `AGENT_ENV_PUBLIC_URL`, `APP_URL`,
  `deployUrl`, `AGENT_ENV_MCP_ALLOWED_ORIGINS`, `AGENT_ENV_HTTP_ALLOWED_HOSTS`).
  Any other host falls back to the configured `deployUrl`
  (`https://your-server.example` by default), then to the request protocol on
  localhost. An allowlisted proxy host still works as documented in R145
  (`X-Forwarded-Host: your-server.example` + `X-Forwarded-Proto: https`).
- The three API URL fields above now call `requestBaseUrl(req)`.

Not changed: `/mcp` already validated `Host` before `Origin` and auth (R124),
and `X-Forwarded-Host` never widened that allowlist. `Forwarded` (RFC 7239),
`X-Devin-Session-Id`, `X-Devin-Bot-Id`, `X-Devin-Automation-Id` and
`User-Agent` are not read, stored or reflected anywhere in the console.
`Origin` validation on `/mcp` and the public OAuth/consent session rules are
unchanged. No route or auth default was removed.

## Matrix test

Section 13 of `console/tests/transport-conformance.test.ts`: **67 passing
rows (27 positive, 40 negative)**. Every header group has at least one
positive and one negative expectation (asserted in the test):

| Header | Positive | Negative | Surfaces covered |
| --- | --- | --- | --- |
| `Host` | loopback metadata/authorize, webhook with token, `/mcp` tools/list, events subscriptions admin | foreign and internal `Host` fall back to deploy URL, `/mcp` 421 `HOST_NOT_ALLOWED`, authorize 302 `invalid_target` without code, webhook 401 | OAuth protected-resource and AS metadata, `/authorize`, `/mcp`, `/api/hooks/:slug`, `/api/events/subscriptions` |
| `X-Forwarded-Host` | allowlisted proxy `your-server.example` keeps `https://your-server.example`; foreign value ignored with loopback `Host`; webhook and `/mcp` still work with valid credentials | foreign/internal value with foreign `Host` falls back to deploy URL; cannot make a foreign `/mcp` Host allowed (421); cannot poison `resource_metadata`; cannot pass a webhook token check (401) | metadata, `/authorize`, `/mcp`, webhook, events subscriptions |
| `X-Forwarded-Proto` | `https` on allowlisted host gives `https://127.0.0.1:<port>` and works for metadata, TLS authorize query, `/mcp` and webhook | `javascript` is ignored (no `javascript:` URL in metadata or authorize HTML); `https` cannot make `https://127.0.0.1:<port>` an allowed Origin (403); does not replace webhook auth (401) | metadata, `/authorize`, `/mcp`, webhook, events subscriptions |
| `Forwarded` | RFC 7239 header with `host=your-server.example` is ignored (loopback base, `/mcp` 200, webhook 200) | `host=127.0.0.1` with foreign `Host` does not make it allowed (421) or change metadata base; no auth bypass on webhook/subscriptions | metadata, `/authorize`, `/mcp`, webhook, events subscriptions |
| `X-Devin-*` | benign `X-Devin-Session-Id`, `X-Devin-Bot-Id`, `X-Devin-Automation-Id` never appear in metadata, authorize HTML, `tools/list` or webhook answers; requests still work | prompt-injection/`<script>` payload in all three headers never enters metadata, authorize HTML, modern `tools/list`, legacy `initialize` instructions, webhook responses or logs; no auth bypass | metadata, `/authorize`, `/mcp`, webhook, events subscriptions |
| `Origin` | same-origin metadata, `/mcp` tools/list and webhook with token work; same-origin consent without session is still refused | foreign `Origin` with matching `X-Forwarded-Host`/`X-Forwarded-Proto` cannot allow `/mcp` (403) or change metadata; foreign `Origin` cannot approve consent without the operator session (401, no code, no `Location`); cannot replace webhook/subscription auth | metadata, `/authorize`, `/oauth/consent`, `/mcp`, webhook, events subscriptions |
| `User-Agent` | normal user agent works on metadata, `/mcp` and webhook with token | injection payload never appears in metadata, authorize HTML, `tools/list` or webhook 401; a bad bearer token with injected headers returns 401 `AUTH_TOKEN_INVALID` and never reflects the token | metadata, `/authorize`, `/mcp`, webhook, events subscriptions |

Additional leak checks in the same section:

- Responses, metadata and HTML never contain `evil.example`,
  `169.254.169.254`, `metadata.google.internal`, the admin token, the bad
  bearer token, the one-time webhook secret or `whsec_wrong_r269_token`.
- `console.warn` and `console.error` are captured around the matrix; the log
  text contains no injection marker, no admin token, no bad token and no
  webhook secret.
- `GET /api/automations` after the webhook rows contains no injection marker
  and no raw webhook secret.
- The baseline gateway `tools/list` count is compared on every successful
  `/mcp` row, so a header cannot change the tool list the model sees.

The run prints `R269 header trust matrix: 67 rows passed (27 positive, 40
negative; every header has both)` and `PASS 13. Request-header trust matrix
(R269 / T64)`.

## Documentation

- `console/docs/untrusted-content.md`: new section `Request headers are data,
  not trusted input (R269 / T64)` with the guarantees and open limits.
- `console/CHANGELOG.md`: new entry under `## 0.1.72` (no version bump).

## Open limits (also in the docs)

- API routes other than `/mcp` still do not reject a foreign `Host` (R251). A
  valid token can reach `/api/*` with any `Host`; R269 removes header-derived
  URLs from their answers, but does not add an API Host gate.
- `Host` validation stays `/mcp`-only; static files, the SPA and public OAuth
  routes accept a foreign `Host`, but the URL builders no longer echo it.
- A reverse proxy must overwrite client-supplied `X-Forwarded-*` headers:
  forwarded host/proto are trusted when the host is allowlisted so TLS
  termination keeps working.
- `Forwarded` (RFC 7239) is not supported; proxies should send
  `X-Forwarded-Proto`/`X-Forwarded-Host` or `APP_URL` should be set.
- Logs and state owned by the console are covered; logs of a third-party
  reverse proxy or access log are outside this server.

## Local results

From `console/`:

- `./node_modules/.bin/tsx tests/transport-conformance.test.ts` → exit 0;
  sections 1–12 pass, then
  `R269 header trust matrix: 67 rows passed (27 positive, 40 negative; every
  header has both)`, `PASS 13. Request-header trust matrix (R269 / T64)`,
  `TRANSPORT CONFORMANCE SUITE PASSED`.
- `npm test` → exit 0 (all console suites, including `oauth-discovery.test.ts`
  with the existing `your-server.example` proxy assertions; suite count stays 88).
- `npm run lint` (`tsc --noEmit`) → exit 0.
- `npm run security:scan` → exit 0; before the rebase `high=0 medium=82
  files=316 packages=394` (only source lines scanned changed, 171407 → 171431,
  no new finding). After the rebase onto `c8bb121b` (which includes R266, R267,
  R268 and R270) the regenerated report is `high=0 medium=84 files=317
  packages=394 poisoningTools=382 poisoningSkills=6 poisoningBridge=0
  poisoningBlocking=0 poisoningWarnings=0 surfacePin=match
  surfaceManifest=match`; the extra file and two medium findings come from the
  other rounds' code, and the fresh `console/docs/proof-security/dependency-scan.md`
  is committed with this proof.
- `cd ../agent-env-mcp-server && npm run verify:docs` → exit 0.
- `MCP_AIO_DIR=. node scripts/check-facts.mjs` from the repo root → exit 0:
  `facts match: 0.1.72 with 399 tools in 53 groups, 88 test suites, 7 client
  profiles (local checkout)`.

## Files

- Changed: `console/server.ts`, `console/tests/transport-conformance.test.ts`,
  `console/docs/untrusted-content.md`, `console/CHANGELOG.md`,
  `console/docs/proof-security/dependency-scan.md` (regenerated).
- Added (gitignored, staged with `git add -f`):
  `console/docs/proof/r269-t64-header-trust.md`.
- Not changed: auth defaults, routes, tool registry, site, package files,
  workflows, R264 files.

## Rebase note

The rebase onto `main` (`c8bb121b`, after R267/T61, R270/T65, R268/T63 and
R266/T60) conflicted in `console/CHANGELOG.md` and
`console/docs/proof-security/dependency-scan.md`. Both CHANGELOG entries were
kept (the other rounds' entries first, R269 after them); the scan report was
regenerated with `npm run security:scan` on the rebased tree. After the rebase
the focused transport suite, `oauth-discovery.test.ts`, `npm test`, `lint`,
`verify:docs` and `check-facts` all exited 0 again.

## CI after push

Pushed to `main`: `2a4f8ede` (server fix, matrix test, docs, CHANGELOG) and
`82f3e4c7` (proof and regenerated security scan report). Check runs read about
75 seconds after push for `82f3e4c7`
(`/commits/82f3e4c7/check-runs`): 6 runs, 4 success (`Composite action`, `npm
 tarball`, `Page against the repository`, `Server startup and memory gate`),
2 in progress (`Container image`, `Scores against the budget`), 0 failures at
that read. This proof update is a documentation-only commit.
