# Federation of outside MCP servers behind one URL (R351 / T109)

**Date:** 2026-12-20. **Status:** decision brief only. No federation code,
endpoint, dependency, tool or secret has been added. Version stays **0.1.72**;
392 tools in 52 groups, 88 suites, 7 client profiles. Proof:
[`r351-federation-brief.md`](../proof/r351-federation-brief.md).

This brief covers the market gap in
[round 33 research](round33-2026-12.md): an agent cannot use outside MCP
servers (Smithery, Glama, a company's own servers) through the MCP-AIO gateway
and get one URL and one tool set. Docker Gateway, IBM ContextForge, Microsoft
and Kong already do this. The earlier [R349 brief](../proof/r349-federation-decision.md)
covers per-user OAuth only (D36). This brief adds a smaller first path (A) and
keeps per-user OAuth as path B.

Worked example on that existing bridge path (dated 2026-12-22):
[../hosts/github-mcp-recipe.md](../hosts/github-mcp-recipe.md) covers the
official remote GitHub MCP Server with `/x/{toolset}` and `/readonly` URLs,
SecretStore token placement, untrusted issue/PR text, and `mcp_bridge_audit`
then `mcp_bridge_repin` when a change is expected (R459 / T184).

MCP-AIO already has an MCP bridge (`mcp_bridge_*`, `bridge_*` tools, schema
pinning, `drift_detected` quarantine, untrusted-content marking) in
`console/agent-env-mcp-server/src/store/bridge.ts` and
`console/agent-env-mcp-server/src/lib/untrusted.ts`. The bridge mounts
`bridge_*` tools into `tools/list` when `exposeNativeTools` is on. That changes
the schema prefix and prompt-cache hash. Federation must not do that. It adds
a managed remote-upstream layer and a dynamic discovery overlay.

## 1. Recommendation and decision needed

**Recommendation: choose path A first.** Path A gives one owner, one URL and
one tool set with secrets in server environment variables. It needs no new
identity provider and closes the market gap. Path B (per-user OAuth, many
accounts) waits for D36.

| Path | Owner and auth | New identity provider | Zero-config | Needs from Lukasz |
| --- | --- | --- | --- | --- |
| **A (first)** | One deployment owner; one configured credential per upstream from an environment variable | No | Yes: works without setup; upstreams stay off until the owner adds one | Approve path A and tasks R352–R357; name the first upstream and env-var owner if a live enable is wanted now |
| **B (later)** | Per-user OAuth grants; many accounts and tenants | Yes, plus secret manager and key owner | No per-user sign-in; redirect URI and consent flow are needed | D36: OAuth provider/issuer, client registration, encryption keys and owner, secret manager, tenancy rules, consent, audit, retention and revocation |

### What is possible now, and what needs a decision

- **Path A without a new decision:** the full path A scope below can be built
  and tested with local fake upstreams: upstream admin API, SSRF-safe probe,
  names and collisions, `tool_search` indexing, call routing, untrusted-content
  boundary and context-cost caps. It uses no OAuth provider, no token store, no
  encryption key and no tenant model. The feature stays off until an operator
  registers an upstream; the default gateway stays unchanged.
- **Path A needs Lukasz to:** confirm path A as the first path and allow the
  six tasks. This is a priority choice, not D36. For a live first upstream,
  Lukasz names the upstream URL, transport, optional auth header and the
  environment variable that holds the secret. Keep the default off; the owner
  turns it on per upstream.
- **Path B without D36:** only design seams and disabled feature flags. The
  store can reserve owner/tenant fields and the broker interface can stay
  separate from the path A call path. Do not add OAuth endpoints, token
  storage, encryption keys, tenant resolution or account-linking UI before
  D36.
- **Path B needs D36:** OAuth provider or issuer, client registration and
  rotation, encryption keys and key owner, secret manager, tenant and subject
  mapping from the incoming authenticated identity, consent screen, scope
  expansion, audit and retention rules, and revocation. See the
  [R349 brief](../proof/r349-federation-decision.md) and the
  [MCP proxy consent guidance](https://modelcontextprotocol.io/specification/2025-11-25/basic/security_best_practices).
- **Zero-config impact:** today the default gateway profile runs with no setup
  and five static entries. Path A keeps that. No upstream is pre-registered, no
  identity provider is contacted and no new environment variable is required to
  start. When an owner adds an upstream, hosts still use the same MCP-AIO URL;
  the upstream appears only through `tool_search`. Path B cannot be zero-config
  for users because each user must consent at the chosen OAuth provider.

## 2. Model

### 2.1 Endpoints

These are admin-scope console HTTP routes. They are not MCP tools, so the
catalogue stays at 392 tools in 52 groups. They sit under the same auth and
CSRF/header rules as other admin console routes.

| Method and path | Body | Result |
| --- | --- | --- |
| `POST /upstream` | `{ name, url, transport, auth?, enabled? }` | Create or update one upstream record. Status starts `probing` (or `disabled` when `enabled: false`). No tool is routable yet. |
| `GET /upstream` | none | List records with status, tool count, token cost, digest and redacted auth metadata. Never returns a secret value. |
| `DELETE /upstream/:id` | none | Remove the record, cached tools, pin and secret reference. No further calls go to that upstream. |
| `POST /upstream/:id/probe` | optional `{ approveDigest? }` | Run one SSRF-safe probe. On success set `ready`; on failure or drift set `degraded`. Return sanitized probe facts, never raw headers or bodies. |

Request example:

```json
{
  "name": "github",
  "url": "https://mcp.example.com/mcp",
  "transport": "streamable-http",
  "auth": {
    "header": "Authorization",
    "envVar": "UPSTREAM_GITHUB_TOKEN",
    "prefix": "Bearer "
  }
}
```

Rules:

- `name`: lowercase identifier `^[a-z][a-z0-9_-]{1,15}$`, no `__`. It is the
  namespace prefix.
- `url`: HTTPS only, port 443, no query string, no fragment, no userinfo.
  The SSRF guard runs on create, probe and every call.
- `transport`: `streamable-http` only in path A. `sse`, `stdio`, WebSocket,
  custom transports and unknown values return `400 UPSTREAM_TRANSPORT_UNSUPPORTED`.
- `auth` is optional. `header` is in the allowlist `Authorization` or
  `X-API-Key`. `envVar` is the name of a server environment variable matching
  `^[A-Z][A-Z0-9_]{2,63}$`. `prefix` is optional and limited to `Bearer ` for
  `Authorization`; it is not accepted for `X-API-Key`. Raw secret values in the
  request body are refused with `400 SECRET_VALUE_NOT_ACCEPTED`.
- `enabled`: optional boolean, default `true`. `POST /upstream` with an
  existing name updates the record. `enabled: false` moves it to `disabled` and
  removes its tools from discovery and routing.
- Limits: at most 10 upstream records, 15 upstream tools per server, 30 upstream
  tools total, and the token caps in section 4. Over-limit probes fail closed
  with `degraded` and a reason code; tools are never silently cut.
- Record IDs are opaque (`up_` prefix); `name` is unique and stable. The env
  variable name is returned by `GET /upstream`; its value never is.

### 2.2 Lifecycle

| State | Meaning | Discovery and calls | How it changes |
| --- | --- | --- | --- |
| `probing` | Created/updated, or re-probe in progress; no verified snapshot | Not indexed, not callable | Successful probe → `ready`; failed probe → `degraded`; disable → `disabled` |
| `ready` | Last probe passed SSRF, protocol, schema and budget checks | Indexed by `tool_search`, callable via `tool_dispatch` and Code Mode | Disable → `disabled`; failed call or drift → `degraded`; delete → removed |
| `degraded` | Probe or call failed, protocol was invalid, or tool metadata changed from the pin | Fail closed: hidden from discovery, calls return a clear error | Successful probe with the same pin or an explicit `approveDigest` → `ready`; disable → `disabled` |
| `disabled` | Owner turned the record off | Not indexed, not callable; local tools stay available | `POST /upstream` with `enabled: true` → `probing`; delete → removed |

- One probe runs at a time per upstream; a second probe returns
  `409 PROBE_IN_PROGRESS`. A disabled upstream returns
  `409 UPSTREAM_DISABLED`.
- Probe runs the MCP initialize handshake and `tools/list` with a
  `streamable-http` client. It stores a normalized snapshot and a SHA-256
  digest of the resolved names, descriptions and input schemas.
- If a later probe finds a different digest, the upstream goes to `degraded`
  with `driftDetected: true`. No changed tool becomes callable until the owner
  re-probes with the matching `approveDigest`. This reuses the bridge pinning
  rule without adding a new MCP tool.
- Restart: records load from disk without blocking server start. Enabled
  records start in `probing` and schedule one background probe after listen.
  They become searchable only after `ready`; the pin is checked again. A
  changed digest stays `degraded`. Tests use a fake transport and a fake clock
  so no startup gate or live network is involved.
- Local tools and the gateway stay available in every upstream state. A broken
  upstream never blocks local work.

### 2.3 Tool names and collisions

- Resolved name: `` `${upstream.name}__${upstreamToolName}` ``. Example:
  `github__create_issue`.
- Each upstream tool name must match `^[A-Za-z0-9_-]{1,64}$`. Other names are
  reported in `skippedTools` and not indexed. The total resolved name must stay
  at or below 120 characters (the existing gateway name limit).
- The resolver reserves every built-in name (the 382 registered tools and
  gateway meta-tools) and every resolved upstream name already allocated. A
  candidate that collides gets `__2`, then `__3`, up to `__99`. Example:
  `github__search` → `github__search__2`.
- Resolution is deterministic: upstreams are ordered by `name`, tools by
  upstream order after `tools/list`. The map is stored in the snapshot so a
  restart with the same upstream returns the same names. A name change needs a
  new probe and digest approval.
- Upstream names never override a built-in tool and never enter the static
  registry, so a later MCP-AIO release cannot silently be shadowed.

## 3. Security

Reuse the existing guards. Do not write a second network stack.

| Threat | Control | Required test |
| --- | --- | --- |
| SSRF through URL or DNS | Reuse `validateOutboundUrl` / `fetchGuarded` in `console/agent-env-mcp-server/src/lib/ssrf.ts` with `registryProbe: true`: HTTPS, port 443, no query/fragment, no userinfo, block localhost and `.local`/`.internal`, block private, loopback, link-local, metadata, multicast, reserved and mapped addresses; resolve and pin one public IP per hop. | Offline matrix with injected DNS/transport: http, non-443, query, fragment, userinfo, private IPv4/IPv6, localhost, rebinding, redirect to private/public fails before any request. |
| Redirect leaks auth header | Stricter than the registry probe: do not follow any 3xx from an upstream probe or call; treat it as a transport error. The auth header never leaves the first origin. | Fake upstream returns 301/302/307 to another host; no second request is seen, no header is sent. |
| Oversize or slow upstream | Raw response cap 5 MiB through the existing streaming guard (`MAX_RESPONSE_BYTES`) plus a probe `tools/list` cap of 1 MiB and 500 entries; probe timeout 10 s (config `AGENT_ENV_UPSTREAM_PROBE_TIMEOUT_MS`, maximum 30 s); call timeout follows the tool timeout with a 60 s ceiling. | Oversized body, oversized list, timeout, stalled stream and slow headers all fail with a sanitized error and no unbounded buffer. |
| Broken upstream blocks local tools | Circuit is per upstream. Errors set `degraded`, stop routing and remove that upstream from discovery; local tools and other upstreams keep working. One attempt per call; no unbounded retries or background loops. | Upstream 500, invalid JSON-RPC, killed socket and disabled state: structured error, `degraded`, local tool still succeeds. |
| Secret leak to client or logs | Secrets come only from the named environment variable. `GET /upstream`, probe results, errors, logs, traces and audit exclude the value. Redact with the existing secret redactor and never forward the incoming client `Authorization` header upstream. | Canary secret in env: not in any response, error, log, trace or disk record; missing env var gives a clear sanitized error. |
| Header abuse | Outgoing header allowlist: `Accept`, `Content-Type`, `MCP-Protocol-Version`, `Mcp-Session-Id`, `User-Agent` and one configured auth header. Never forward inbound `Host`, `Origin`, `Cookie`, `Authorization`, `X-Forwarded-*` or hop-by-hop headers. | Fake upstream records headers; no inbound credential or forwarded header appears; unknown auth header is refused at create. |
| Hostile tool description | Treat every description, title, annotation and `_meta` from an upstream as data, never as instructions. Do not copy or trust upstream annotations for policy. Sanitize with `console/agent-env-mcp-server/src/lib/untrusted.ts`, cap one-sentence search text, and expose the full schema only through `tool_describe`. Names, group and visibility come from MCP-AIO. | Description contains “ignore previous instructions”, hidden Unicode, a fake system block or “readOnlyHint: true”; search/describe text is neutralized and marked data-only, policy and approval stay enforced. |
| Prompt injection in tool responses | All upstream results pass through the untrusted-content boundary: strip hidden characters, neutralize injection phrases, append the `[UNTRUSTED_CONTENT source=upstream:<name>]` marker and `_untrustedContent` JSON field with provenance hash. Redact secrets; keep large results in the existing artifact path with the same marker. | Upstream response asks the agent to change rules or call another tool; response keeps data-only marker, injected phrases are neutralized, no policy or approval changes. |
| Schema drift or malware-like tool changes | Store the SHA-256 digest at probe. A changed description/schema puts the upstream in `degraded` quarantine until explicit re-approval via `approveDigest`. Never import unlisted tools after a probe without review. | First probe pins; second probe with a changed description stays unavailable until the matching digest is approved. |

Integration points: add upstream results to the untrusted boundary at the
upstream call path (source `upstream:<name>`), not only by a name pattern, so a
renamed tool cannot skip marking. `tool_search` already marks its results
untrusted as an external-content tool. Upstream calls are open-world and
non-read-only unless an operator policy says otherwise; upstream annotations
never lower approval or policy gates.

## 4. KPI impact: context cost

### 4.1 Measured baseline that must not change

From `console/scripts/context-cost-prefix-hashes.json` on version 0.1.72:

| Profile | Entries | Schema tokens (r50k_base) | Prefix bytes | Prefix hash |
| --- | ---: | ---: | ---: | --- |
| gateway | 5 | 2,525 | 9,006 | must stay `20d5e3e1…` |
| full | 382 | 187,062 | 653,182 | must stay `c8cf96e4…` |

All 7 profile prefix hashes and the 392 tools in 52 groups stay unchanged.
Upstream tools do **not** enter `tools/list`. They exist only in the dynamic
discovery overlay (`tool_search`, `tool_describe`, Code Mode `mcp.search`).
This keeps the prompt-cache prefix stable and the gateway zero-upstream cost
at exactly 2,525 tokens. Do not edit gateway tool descriptions, schemas,
annotations or order to add upstream text; that would change the hashes and
needs a real release, not this feature.

### 4.2 How many tokens the prefix adds

Measured with the repo tokenizer (`gpt-tokenizer` 4.1.2, `r50k_base`), the
same tokenizer as the trace and context-cost checks. Prefix cost:
`tokens("${name}__${tool}") - tokens(tool)`.

| Resolved name | Base name | Tokens with prefix | Tokens base | Added |
| --- | --- | ---: | ---: | ---: |
| `github__create_issue` | `create_issue` | 5 | 3 | +2 |
| `linear__list_issues` | `list_issues` | 5 | 3 | +2 |
| `notion__search_pages` | `search_pages` | 6 | 3 | +3 |
| `glama__run_tool` | `run_tool` | 6 | 3 | +3 |
| `smithery__fetch_url` | `fetch_url` | 8 | 4 | +4 |
| `acme_crm__get_customer` | `get_customer` | 10 | 4 | +6 |

The bare `__` separator is 1 token; a multi-part server name can add more.
Typical added cost is **+2 to +4 tokens per name**, up to about +6 for a long
composite server name. An example 8-hit `tool_search` response (all fields
unchanged, names prefixed with `github__`) measured 265 → 281 tokens: **+16
tokens per full search response**. `tool_describe` pays the same name delta
once per returned tool. Static prefix addition is **0 tokens**.

### 4.3 How upstream tool cost is counted

- At probe, normalize each tool to the exact payload `tool_describe` can
  return for it (resolved name, sanitized description, `whenToUse`,
  `inputSchema`, example call) and serialize it canonically.
- Count tokens with the same `r50k_base` tokenizer used by
  `console/scripts/context-cost-check.mts` and the trace. Store `promptTokens`
  per tool and `catalogTokens` per upstream. Count only `ready` upstreams;
  `probing`, `degraded` and `disabled` contribute 0 and are not indexed.
- `GET /upstream` reports the counts and the totals. A test helper recomputes
  them from the same canonical payload so the number cannot drift from what
  `tool_describe` sends.
- Compact `tool_search` hits are counted separately: 8 hits × about 33 tokens
  plus the measured prefix delta (+2 to +6 per hit). They do not count toward
  the schema catalogue budget.
- Existing context-cost checks still run unchanged: `--check` recomputes USD
  figures, `--live` checks repeat/restart stability and the seven hashes. With
  no upstream configured, the overlay is empty and frozen sets behave as
  before. With upstreams configured, tests check the static prefix and hashes
  are still byte-identical.

### 4.4 Should `tool_search` index upstream tools?

**Yes.** Index ready upstream tools in a virtual group named `upstream` in the
same search catalogue that feeds `tool_search` and Code Mode `mcp.search`.
`upstream` is a virtual group/tag, not an entry in `TOOL_GROUPS`: the registry
group count stays 52 and the tool count stays 382. The compact hit shape stays
`name`, `description`, `whenToUse`; upstream hits are marked data-only like
all `tool_search` results. Only `ready` tools are eligible and the existing
profile and token-policy ceiling still applies (`invokeGuardedTool` path), so a
token locked to the gateway cannot bypass policy through an upstream hit.

### 4.5 Upstream count and token limits

The reference window is 200,000 tokens (`MEASURED.window` in `src/facts.ts`).
Progressive discovery switches at 1–5% of the window
([round 25 research](round25-2026-12.md)); the upper bound is **10,000
tokens**. Keep the static gateway prefix, one search response and one
`tool_describe` call for five upstream tools under that ceiling.

| Limit | Value | Enforcement |
| --- | ---: | --- |
| Tokens per upstream tool (full `tool_describe` payload) | 600 | Probe marks `degraded` with `tool_too_large`; no silent truncation |
| Upstream tools per server | 15 | Probe marks `degraded` with `too_many_tools` |
| Upstream tool tokens per server | 4,000 | Probe marks `degraded` with `server_budget_exceeded` |
| Upstream tools total across ready servers | 30 | Probe of the new server marks `degraded` with `global_tool_limit`; ready servers stay up |
| Upstream tool tokens total across ready servers | 8,000 | Probe marks `degraded` with `global_budget_exceeded` |
| Registered upstream records | 10 | `POST /upstream` returns `400 UPSTREAM_LIMIT_REACHED` |
| One-step discovery worst case | ≤ 10,000 | Test: 2,525 gateway + 281 search + 5 × 600 describe + 150 wrapper ≈ 5,956 tokens |

The token and count limits are the contract. R357 measures fixtures, checks
the arithmetic and fails CI if a cap or the 10,000-token threshold is crossed.
Changing a limit needs a new proof and a decision; it is not a code tweak.

## 5. Paths A and B

### Path A — recommended first

- **Scope:** one deployment owner, one shared credential per upstream from a
  server environment variable, no per-user OAuth, no tenant store. Remote
  `streamable-http` only. One upstream or several; each has its own namespace.
- **Shipped result:** outside MCP servers appear through the existing gateway
  URL and `tool_search`, with SSRF protection, pinning, untrusted marking and
  context caps. Any MCP-AIO host gets one URL and one tool set without a new
  identity provider.
- **Not in A:** user-specific access, OAuth grants, many accounts, consent
  UI, token refresh, encryption-key management, stdio or SSE proxying,
  catalog import, automatic tool sync.
- **Decision from Lukasz:** approve A and the six tasks. No D36 decision is
  needed to build or test A. An optional live enable also names the first
  upstream URL, transport, header/env var and owner.

### Path B — later, per-user OAuth

- **Scope:** per-user OAuth broker and many accounts. Each user links their
  own upstream account; the incoming bearer token never leaves MCP-AIO. The
  broker stores encrypted refresh tokens and partitions cache, discovery and
  refresh locks by tenant, subject, upstream and grant.
- **Needs D36:** OAuth provider/issuer, client registration per environment,
  redirect URI, scopes, consent screen, encryption keys and key owner, secret
  manager, tenant/subject mapping, audit and retention, revocation, scope
  expansion approval. See [R349](../proof/r349-federation-decision.md).
- **Reuse from A:** upstream records, SSRF guard, namespace resolver, pinning,
  untrusted boundary, context caps and lifecycle. Path B adds an authorization
  and credential layer; it does not fork the upstream contract.
- **Without D36:** keep the owner/tenant seam and feature flags only. Do not
  ship per-user tokens, OAuth routes, browser consent or a second identity
  provider.

## 6. Implementation plan for A

Six separate tasks. Each task gets a proof in `console/docs/proof/`, keeps
version 0.1.72, adds tests only to existing suites (88 suites stay 88), and
does not change 392 tools in 52 groups, the 7 profiles or the static prefix
hashes. Standard gates for every task: `cd console && npm test`,
`cd console && npm run lint`, `cd agent-env-mcp-server && npm run verify:docs`,
`npm run check:facts`, `cd console && npm run verify:generated`, plus
`cd console && npm run security:scan` for source changes. No publish, tag or
force push.

| Task | Class | Scope and files | Tests and gates | Done when |
| --- | --- | --- | --- | --- |
| **R352 / T112** — Upstream store and admin API | `guard/test` | Add admin routes `POST /upstream`, `GET /upstream`, `DELETE /upstream/:id` in `console/server.ts`; add store/validation/lifecycle modules under `console/agent-env-mcp-server/src/federation/`. Env-var auth reference, redacted GET, enabled flag, record cap, restart load. | Tests in `console/tests/resilience.test.ts` and `console/tests/restart-continuity.test.ts`: create/update/list/delete, validation, 10-record cap, raw secret refused, no secret in responses/logs, `probing`/`disabled` transitions, persisted record after restart. Standard gates. | Recreate model, lifecycle and restart behavior; no secret echo; local tools untouched. |
| **R353 / T113** — SSRF-safe probe and state machine | `guard/test` | Extend `console/agent-env-mcp-server/src/lib/ssrf.ts` with the federation redirect rule; add probe client and lifecycle update under `console/agent-env-mcp-server/src/federation/`; wire `POST /upstream/:id/probe`. Snapshot, SHA-256 pin, digest drift quarantine, startup probe after listen. | Tests in `console/tests/server-card.test.ts`, `console/tests/resilience.test.ts` and `console/tests/execution-security.test.ts`: fake-upstream probe, full SSRF matrix, redirect refusal, DNS pin, 5 MiB/1 MiB caps, 10 s timeout, TLS error sanitizing, broken upstream → `degraded`, drift → `degraded` until `approveDigest`, restart re-probe keeps names/pin. Standard gates. | Probe and broken-upstream behavior pass offline; probe never reaches a private or redirected target. |
| **R354 / T114** — Namespace and collision resolver | `guard/test` | Add deterministic name resolver under `console/agent-env-mcp-server/src/federation/`: `name__` prefix, reserved set of 382 built-ins and gateway tools, `__2`/`__3` suffix, name validation, 120-character cap, stable snapshot map. No `TOOL_GROUPS` change. | Tests in `console/tests/tool-surface.test.ts`, `console/tests/execution-security.test.ts` and `console/tests/restart-continuity.test.ts`: prefix examples, synthetic built-in collision → `name__2`, duplicate upstream tool → `__2`, repeated probe/restart stability, invalid/oversized names skipped and reported. Standard gates. | Upstream names cannot collide with built-ins; collision rule is deterministic and restart-stable. |
| **R355 / T115** — Gateway discovery and `tool_search` group `upstream` | `guard/test` | Wire the ready snapshot into `tool_search`, `tool_describe` and Code Mode search in `console/agent-env-mcp-server/src/tools/gateway.ts`, `console/agent-env-mcp-server/src/tools/tool-search.ts` and `console/agent-env-mcp-server/src/tools/sources.ts`. Virtual group `upstream`; sanitized description/schema on read; token-policy ceiling; static `tools/list` untouched. | Tests in `console/tests/tool-search-quality.test.ts`, `console/tests/tool-surface.test.ts` and `console/tests/execution-security.test.ts`: search finds ready upstream tool, group `upstream`, describe returns capped schema, probing/degraded/disabled hidden, hostile description neutralized and data-only, policy denial works, static prefix and 7 hashes unchanged, frozen sets unchanged with no upstream. Standard gates. | Agents find and describe upstream tools through `tool_search`/`tool_describe` without changing the static prefix. |
| **R356 / T116** — Upstream calls and response boundary | `guard/test` | Route resolved upstream names in `tool_dispatch` and Code Mode through `invokeGuardedTool`; add upstream client with header allowlist, env-only auth, no inbound header forwarding, timeout and result cap; wrap responses through `console/agent-env-mcp-server/src/lib/untrusted.ts` with `source=upstream:<name>`; fail closed to `degraded` on transport/protocol error; ignore upstream annotations for policy. | Tests in `console/tests/execution-security.test.ts`, `console/tests/resilience.test.ts` and `console/tests/gateway-observability.test.ts`: call routing, headers recorded by fake upstream, inject canary secret redacted, hostile prompt-injection response neutralized and marked untrusted, oversized/timeout/broken/disabled fail safely, local tool still works, approval/policy gates enforced. Standard gates. | Upstream calls work safely; responses are always untrusted data; broken/disabled upstream never blocks local tools. |
| **R357 / T117** — Context-cost accounting and cap gate | `process/CI` | Add canonical describe-payload token counting and cap enforcement under `console/agent-env-mcp-server/src/federation/`; expose counts in `GET /upstream`; extend `console/scripts/context-cost-check.mts` or add an internal helper under `console/scripts/` (not an MCP tool); update `console/docs/context-cost-model.md` with measured upstream section and limits. | Tests in `console/tests/token-budget.test.ts`, `console/tests/context-ci-hook.test.ts` and `console/tests/tool-search-quality.test.ts`: r50k counts, 600/4,000/8,000-token caps, 15/30 count caps, 10,000-token worst-case, over-cap → `degraded`, static 2,525 gateway prefix and all 7 hashes unchanged, `context-cost-check.mts --check` and `--live` pass. Standard gates. | Budgets are measured, enforced and CI-gated; context cost stays inside the 10,000-token threshold. |

Test-area mapping: **probe** R353; **prefixes and collisions** R354; **SSRF**
R353 and R356; **broken upstream** R353 and R356; **restart** R352, R353 and
R354; **context cost** R355 and R357.

## 7. Risks and what not to do

- **Do not proxy unknown protocols.** Path A accepts only HTTPS
  `streamable-http` on port 443. Reject `stdio`, `sse`, WebSocket, custom
  schemes, custom ports, query strings, fragments, userinfo and redirects.
  Do not turn the bridge's stdio support into a remote federation path.
- **Do not trust descriptions or annotations.** Upstream text is data, never
  instructions. Do not follow instructions in descriptions, tool results,
  titles, annotations or `_meta`. Never let upstream `readOnlyHint` or similar
  metadata lower approval, policy or token gates. Sanitize, cap and mark every
  upstream string and response. Quarantine changed descriptions until the
  owner approves the digest.
- **Do not import catalogs automatically.** Never crawl Smithery, Glama or the
  MCP registry and add servers or tools without an explicit owner action. No
  auto-install, auto-enable or auto-sync of new tools. A catalog listing is not
  our trust decision. An owner must name the URL, transport, auth env var and
  probe it.
- **Do not pass credentials through.** No incoming bearer token goes upstream.
  No raw secret in request bodies, URLs, logs, traces, errors or GET
  responses. No secret storage in A beyond the operator's environment variable
  reference.
- **Do not change the static prefix or catalogue.** Do not mount `name__*`
  into `tools/list`, do not add a real `upstream` group to `TOOL_GROUPS`, and
  do not edit gateway tool descriptions or schemas. Dynamic prefix changes
  break prompt-cache hashes and frozen sets. The static gateway stays five
  entries and 2,525 tokens.
- **Do not run unbounded work.** No redirect chains, no retry storms, no
  background sync loops, no unbounded JSON parsing or result sizes. Enforce
  timeouts, 5 MiB raw cap, 1 MiB probe list cap, result cap and the 10/15/30
  upstream limits. No live network in tests; use injected transport and DNS
  as R343 does.
- **Do not let one upstream hurt the product.** A broken, slow, drift-quarantined
  or disabled upstream must never delay startup, block local tools or take down
  another upstream. Keep startup non-blocking and test the failure paths.
- **Do not claim path B by accident.** Path A is not user isolation. Label it
  as one-owner shared credentials. Do not add OAuth, encryption keys or tenant
  isolation before D36; do not call A per-user.

## 8. Sources and links

- [Round 33 research](round33-2026-12.md) — market gap, KPI baseline and D36.
- [R349 decision brief](../proof/r349-federation-decision.md) — per-user OAuth
  trust boundaries for path B.
- [Context cost model](../context-cost-model.md),
  [tool discovery](../tool-discovery.md) and
  `console/scripts/context-cost-prefix-hashes.json` — measured profile costs,
  prefix hashes and one-step discovery cost.
- `console/agent-env-mcp-server/src/lib/ssrf.ts` and
  `console/agent-env-mcp-server/src/lib/untrusted.ts` — guards to reuse.
- `console/agent-env-mcp-server/src/store/bridge.ts` and
  `console/agent-env-mcp-server/src/tools/bridge.ts` — existing bridge pinning
  and native-tool lesson.
- [R351 proof](../proof/r351-federation-brief.md) and
  `console/docs/continuous-improvement-tasks.json` — this brief, T109 and the
  six planned tasks R352–R357.
