# R293 / T78 + T80 — discovery readiness and stale docs sentence (proof)

Date: **2026-12-19**. Base commit: `a5b16d6983517f7102f03cd0f34f835a2c25ad7e`.
Dry run only: no publish, tag, secret, registry entry or version bump. Product
stays 0.1.72 (400 tools in 53 groups, 88 test suites, 7 client profiles);
standalone package stays 0.2.0. No forbidden file was touched (`runtime.ts`,
git tools, console route guards, `context-cost-check.mts`, timing gates,
conformance baseline, fixture adapter all unchanged).

## Changes

- `console/tests/server-card.test.ts`: R293 block inside the existing suite
  (suite count stays 88). Also extended the local schema-subset validator with
  `definitions` refs, `allOf`, `const` and `format: uri` for the registry
  schema fixture.
- `console/tests/fixtures/server-json.schema.json`: exact offline copy of
  `https://static.modelcontextprotocol.io/schemas/2025-12-11/server.schema.json`
  (SHA-256 `3fba09590c99f61735d234822279f4223fab9e300c0a81e81c91ab62a4114de0`).
  `console/tests/fixtures/server-card.schema.json` was byte-identical to
  upstream and is unchanged (SHA-256
  `8d17e2236f975a55d06ec2e6ff38f888fe656d51550e0ee4714ead8c3f610128`).
- `console/docs/discovery-readiness.md`: new readiness report (what each host
  expects now, what we serve, publishing gaps, dry-run steps).
- `console/docs/server-card.md`, `console/docs/discovery.md`: checked date,
  live URLs/content types and link to the readiness report.
- `console/docs/continuous-improvement.md` (T80): replaced the stale
  "R225 hook as in progress" sentence with the current site copy (R244, six
  languages, "R225 context optimizer: on main", R243 real-flow 731 -> 350,
  separate R226 chart 1,000 -> 760 and R225 frozen set 2,084 -> 415) and added
  one sentence that R282 / T74 provides the executable cost check (59
  recomputed values) and carried-history view as the context-cost evidence.
  Docs only. The existing `site-improvement-data.test.ts` guard still passes
  without a test change because the paragraph truthfully says R238 originally
  described the hook as in progress and R244 updated it.
- `console/CHANGELOG.md`: entries under `## 0.1.72` for R293 / T78 and
  R293 / T80.
- `agent-env-mcp-server/server.json`: **unchanged**; validates against the
  published 2025-12-11 schema. The unreleased 2026-12-19 draft only widens the
  remote URL pattern for `{template}` prefixes; our URL is valid under both.
- No served discovery document field was wrong or missing; no runtime or route
  code changed. `/.well-known/mcp.json` is not defined by current schemas and
  remains 404; domain discovery is `/.well-known/ai-catalog.json`.

## Sources checked (2026-12-19)

- Registry release v1.8.38:
  <https://github.com/modelcontextprotocol/registry/releases/tag/v1.8.38>
  (published 2026-12-18T23:43:05Z, target
  `17cb1eb5a1b0685a65161cc32ed01033fe975716`).
- Promotion PR #2030 ("Promote registry v1.8.38 with hosted MCP discovery in
  preview mode", merged 2026-12-19T00:03:36Z, commit
  `27ee0429826fa1e6d4940aaa20836bff29f7cce8`):
  <https://github.com/modelcontextprotocol/registry/pull/2030>.
- Hosted sweep PR #2029:
  <https://github.com/modelcontextprotocol/registry/pull/2029>. Rules read
  from the registry repository files deploy/README.md and
  internal/malware/hosted.go on `main`:
  first four remotes per listing; HTTPS DNS names on port 443 only; no query
  strings, fragments, percent escapes, templates or redirects; no credentials
  sent; `initialize` + accepted `notifications/initialized` + non-empty
  `tools/list` with object input schemas; auth challenge or incomplete
  handshake leaves the endpoint unverified; enforcement disabled in preview.
- Registry-hosted AI Catalog live
  `https://registry.modelcontextprotocol.io/.well-known/ai-catalog.json`: 200
  `application/ai-catalog+json`, `specVersion: "0.9"`, inline `data` cards
  with `$schema: https://static.modelcontextprotocol.io/schemas/v1/server-card.schema.json`.
- Server Card schema v1:
  <https://static.modelcontextprotocol.io/schemas/v1/server-card.schema.json>;
  fixture compared with
  <https://raw.githubusercontent.com/modelcontextprotocol/ext-server-card/main/schema.json>
  -> identical.
- AI Catalog v0.9 specification:
  <https://github.com/Agent-Card/ai-catalog/blob/v0.9.0/specification/ai-catalog.md>.
- Registry `server.json` schema 2025-12-11:
  <https://static.modelcontextprotocol.io/schemas/2025-12-11/server.schema.json>;
  draft diff:
  <https://raw.githubusercontent.com/modelcontextprotocol/registry/main/docs/reference/server-json/draft/server.schema.json>.

## Live checks (2026-12-19, `https://your-server.example` unless noted)

| Check | Observed |
| --- | --- |
| `GET /api/health` | 200 `application/json; charset=utf-8`; version `0.1.72` |
| `GET /server-card` with `Accept: application/mcp-server-card+json` | 200 `application/mcp-server-card+json; charset=utf-8`; `Cache-Control: public, max-age=3600`; CORS/Vary/ETag present; schema v1; body 2171 bytes |
| Card digest | SHA-256 of exact `/server-card` bytes = `1fed9a38d31dd293f915186c9458fce7df13f3864f0172cfa0c50c08b229d68d` |
| `GET /.well-known/ai-catalog.json` with `Accept: application/ai-catalog+json` | 200 `application/ai-catalog+json; charset=utf-8`; `specVersion: "0.9"`; entry `urn:air:github.com:LukaszZAtos/agent-env:mcp`, type `application/mcp-server-card+json`, url `https://your-server.example/server-card`, digest matches card digest |
| `GET /.well-known/mcp-setup.json` | 200 `application/json; charset=utf-8`; v1 recipe (gateway endpoint, OAuth 2.1 links, `mcp:call`, no secrets/tools/hosts) |
| `GET /.well-known/oauth-protected-resource` | 200 `application/json; charset=utf-8`; resource `https://your-server.example/mcp`, authorization server `https://your-server.example`, bearer header, scopes `mcp:call`, `mcp:write`, `admin` |
| `GET /.well-known/oauth-authorization-server` | 200 `application/json; charset=utf-8`; issuer `https://your-server.example`; `/authorize`, `/token`, `/oauth/revoke`, `/oauth/register`; S256; `none`; CIMD true |
| `GET /.well-known/mcp-server` | 200 `application/json; charset=utf-8`; legacy `{name:"agent-env", version:"0.1.72", transport:"streamable-http", endpoint:"/mcp", auth:"bearer"}` |
| `GET /.well-known/mcp-registry-auth` | 200 `application/json; charset=utf-8`; legacy `{serverName:"io.github/LukaszZAtos/agent-env-mcp-server", version:"0.1.72"}` |
| `GET /.well-known/mcp.json` | 404 `application/json; charset=utf-8` `{"error":"not_found"}` (not defined by current schemas) |
| `POST /mcp?profile=gateway` `initialize` without credentials (protocol 2025-11-25, client `mcp-registry`) | 401 `application/json; charset=utf-8`; `WWW-Authenticate: Bearer resource_metadata="https://your-server.example/.well-known/oauth-protected-resource", scope="mcp:call"` |
| Site `https://mcp-aio.freebuff.site/` and `/en/` | 200; four JSON-LD blocks `SoftwareApplication`, `FAQPage`, `BreadcrumbList`, `WebSite`; `/pl/` 200; six-language snapshots validated offline |
| `npm view agent-env-mcp-server version` | 404 (package not published) |
| Registry API `https://registry.modelcontextprotocol.io/v0.1/servers?search=agent-env-mcp-server` | no server entry (`[]`) |

Live card/catalog bytes matched local generation for `https://your-server.example`;
local generation is validated offline by the R293 block. No live response
carried a credential or tool list.

## R293 test coverage

`console/tests/server-card.test.ts` R293 block validates offline:

- Server Card against the unchanged v1 schema fixture (byte-identical
  upstream), name/description/title/remote URL/type and prefixed
  `extensionsInfo` keys;
- AI Catalog v0.9: Major.Minor `specVersion`, non-empty entries,
  identifier/type, exactly one of `url`/`data`, publisher fields, versions and
  strings, `sha256:<64 lowercase hex>` digest matching the exact card bytes,
  and the catalog URL serving those exact bytes;
- legacy `/.well-known/mcp-server` and `/.well-known/mcp-registry-auth` shapes
  and versions, 404 for `/.well-known/mcp.json`, and `/.well-known/mcp-setup.json`
  v1 cross-links/types/headers;
- RFC 9728 protected-resource and RFC 8414 authorization-server metadata
  (resource, issuer, endpoints, PKCE, auth methods, scopes, cross-links);
- `agent-env-mcp-server/server.json` against the offline 2025-12-11 schema
  fixture (`console/tests/fixtures/server-json.schema.json`), including name
  pattern, semantic version, description length, npm/stdio package and
  streamable-http HTTPS remote;
- site JSON-LD snapshot for all six languages: four script ids, schema.org
  context/types, `softwareVersion` equal to package version, no `offers`,
  FAQ >= 3 questions with Question/Answer shape, breadcrumb positions/URLs and
  `WebSite` fields, script-safe JSON without raw `<`.

Existing R82/R138 checks and R82 card/AI Catalog live-route headers stay
unchanged. Separate `console/tests/site-structured-data.test.ts` remains the
copy-to-snapshot drift check.

## Gates

- Focused test `cd console && npx tsx tests/server-card.test.ts` -> **exit 0**
  (`PASS R82 ...`, `PASS R138 ...`, `PASS R293 discovery readiness ...`).
- `cd console && npm run lint` -> **exit 0** (`tsc --noEmit`).
- `cd agent-env-mcp-server && npm run verify:docs` -> **exit 0** after this
  proof file exists (see final line: 29 files, 171 links, 27 claims, 400 tools
  in 53 groups, 88 suites).
- Root `npm run check:facts` -> **exit 0** (`facts match: 0.1.72 with 400
  tools in 53 groups, 88 test suites, 7 client profiles`).
- `cd console && npm test` -> **exit 0** (full suite; log tail stored in
  `/tmp/r293-npmtest.log`; 88 suites unchanged).

## Still missing for publishing (needs Lukasz / D4 / D10)

1. Publish `agent-env-mcp-server` 0.2.0 to npm (currently 404); needs npm
   publish credential and D4/D10 approval. No preflight secret needed.
2. Publish `agent-env-mcp-server/server.json` to the registry with
   `mcp-publisher` via GitHub login for `io.github.LukaszZAtos` (interactive
   browser authorization); no DNS secret for `io.github.*`; publish npm first
   so the registry's `mcpName` tarball check passes. No publish run here.
3. Decide identity/version alignment before a listing is public: registry and
   npm use `io.github.LukaszZAtos/agent-env-mcp-server` 0.2.0, while the live
   card and `server/discover` report `io.github.LukaszZAtos/agent-env` 0.1.72.
4. Hosted sweep preview cannot verify our remote as written: the
   `?profile=gateway` query string makes it ineligible and the sweep sends no
   credentials, so the auth-protected `/mcp` returns 401. Decide at D4/D10
   whether to change the remote URL/default profile or accept an unverified
   fallback; enforcement is disabled in preview.
5. After registry publish, wait for the registry AI Catalog snapshot refresh
   (up to an hour) before checking the entry there.
