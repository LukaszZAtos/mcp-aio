# Discovery console view (R101)

The read-only route `?view=discovery` (**Server card & catalog**, nav keys
`nav.discovery` / `navShort.discovery`) shows the local server's discovery
documents without leaving the console. It appears in the sidebar and in the
Ctrl/Cmd+K command palette, uses the same visual shell as `?view=feedback`, and
has no write actions.

## API: `GET /api/discovery`

The console route requires the `traces:read` scope (same as `GET /api/feedback`).
It probes the **local loopback server** on its own port:

| Document | Path | Accept |
| --- | --- | --- |
| Server Card | `/server-card` | `application/mcp-server-card+json` |
| AI Catalog | `/.well-known/ai-catalog.json` | `application/ai-catalog+json` |
| Agent Feedback | `/.well-known/agent-feedback` | `application/json` |

For each document it performs:

1. a normal `GET` with the proper `Accept` and records status, response
   `Content-Type` and `ETag`;
2. a second `GET` with `If-None-Match: <ETag>` and proves it answers `304`;
3. a `GET` with `Accept: text/html` and proves it answers `406`.

The response has this shape (fields are whitelisted and length-capped):

```json
{
  "ok": true,
  "generatedAt": "2026-12-17T12:00:00.000Z",
  "endpoints": {
    "serverCard": {
      "path": "/server-card",
      "accept": "application/mcp-server-card+json",
      "status": 200,
      "contentType": "application/mcp-server-card+json; charset=utf-8",
      "etag": "\"…\"",
      "notModifiedStatus": 304,
      "badAcceptStatus": 406,
      "notModified": true,
      "badAccept": true,
      "parsed": {
        "name": "io.github.LukaszZAtos/agent-env",
        "title": "MCP-AIO agent-env",
        "version": "0.1.72",
        "resourceUrl": "http://127.0.0.1:PORT/mcp",
        "websiteUrl": "https://github.com/LukaszZAtos/mcp-aio",
        "remotes": [
          {
            "type": "streamable-http",
            "url": "http://127.0.0.1:PORT/mcp",
            "supportedProtocolVersions": ["2026-07-28"],
            "extensionsInfo": {
              "io.modelcontextprotocol/tasks": { "delivery": [], "methods": [] },
              "io.modelcontextprotocol/skills": { "delivery": [], "methods": [] },
              "io.modelcontextprotocol/events": {
                "delivery": ["poll", "stream"],
                "methods": ["events/list", "events/poll", "events/stream"]
              }
            }
          }
        ]
      }
    },
    "aiCatalog": {
      "path": "/.well-known/ai-catalog.json",
      "accept": "application/ai-catalog+json",
      "status": 200,
      "contentType": "application/ai-catalog+json; charset=utf-8",
      "etag": "\"…\"",
      "notModifiedStatus": 304,
      "badAcceptStatus": 406,
      "notModified": true,
      "badAccept": true,
      "parsed": {
        "specVersion": "0.9",
        "entries": []
      }
    },
    "agentFeedback": {
      "path": "/.well-known/agent-feedback",
      "accept": "application/json",
      "status": 200,
      "contentType": "application/json; charset=utf-8",
      "etag": "\"…\"",
      "notModifiedStatus": 304,
      "badAcceptStatus": 406,
      "notModified": true,
      "badAccept": true,
      "parsed": {
        "specVersion": "0.1",
        "service": "agent-env",
        "endpoint": "http://127.0.0.1:PORT/mcp",
        "transport": "streamable-http",
        "auth": "optional",
        "types": ["missing_capability", "bug", "unclear_documentation", "unexpected_response", "unhelpful_error", "performance", "other"],
        "maxBytes": 16384,
        "maxMessageChars": 4000,
        "rateLimitPerHour": 20
      }
    }
  }
}
```

### No secrets and no tool list

`console/src/server/discovery.ts` never echoes request headers, cookies or
credentials. Only whitelisted fields are returned: endpoint card identity,
version, URL, remote transports and `extensionsInfo`; catalog `specVersion` and
entries; feedback protocol fields. The Agent Feedback `tool` field is omitted
and no `tools` array is ever copied. Errors return the generic redacted JSON
shape from the console API. The test flattens the full tool registry and checks
that no tool name, token, `aenv_`, `Bearer`, `Authorization` or `Cookie` marker
appears in the response.

## View `?view=discovery`

The view requests `GET /api/discovery` through `apiRequest` and renders:

- overview cards: server info (`io.github.LukaszZAtos/agent-env`), card version,
  catalog `specVersion`, Agent Feedback media type, and resource URL;
- remotes (`remotes`): type, URL and supported protocol versions;
- extensions from `extensionsInfo` (localized labels for Skills, Tasks and
  Events plus the extension id, delivery modes and methods);
- catalog entries: identifier, media type and URL;
- endpoint probe cards for `/server-card`, `/.well-known/ai-catalog.json` and
  `/.well-known/agent-feedback`: path, status, content type, ETag, "304 after
  If-None-Match" and "406 on bad Accept" with the observed statuses;
- Agent Feedback protocol fields: spec version, service, endpoint, transport,
  types, auth, max bytes, max message characters and hourly rate limit;
- a collapsed **Raw JSON** `<details>` block with a **Copy JSON** button that
  writes the sanitized view JSON through `copyTextSafe`;
- localized loading, empty, forbidden (401/403), missing (404/405), invalid and
  failed states, each with a **Try again** retry action, and one `aria-live`
  status region.

No UI text is hardcoded: all labels and sentences use catalog keys
`discovery.*`, translated in PL, EN, DE, ES, FR and UK. Technical values from
the API (paths, identifiers, URLs, ETags) are rendered as data.

The defensive parser lives in `console/src/lib/discovery.ts`
(`parseDiscovery`, `isDiscoveryEmpty`, `classifyDiscoveryError`,
`discoveryRawJson`). It applies the same whitelist again on the client: unknown
fields, secrets, tool lists and tool names are dropped; wrong field types make
the response invalid; missing endpoint sections show the invalid state; a
structurally valid response with no discovery fields shows the empty state.
Malformed values never reach the rendered DOM.

The route is registered in `NAV_ITEMS` (`src/App.tsx`, `src/types.ts`), the
command palette (it receives `NAV_ITEMS`), `scripts/i18n-widths.mts` and
`scripts/axe-scan.mts`.

## 2027-03-30 spec watchlist

The next MCP revision is **2027-03-30** and the soft freeze is mid-January
2027. [spec-2027-03-30.md](spec-2027-03-30.md) is the dated readiness map for
the open and merged drafts (including Events title, progressive-disclosure
groups and `_meta` restoration). Next review: 2027-01-08. The map changes no
discovery behavior, endpoint or tool count.

## Tests and proof

- `console/tests/discovery.test.ts` boots the real console app, signs in, and
  proves `GET /api/discovery` answers 200 with the card/catalog/feedback probes,
  exact content types, ETag/304 and 406/`not_acceptable`, scope enforcement
  (401/403), and no secrets or tool names/tool list in the response.
- `console/tests/discovery-view.test.ts` covers the parser (full response, false
  304/406 flags, bad shapes, empty fields, dropped secrets/tools), route and
  catalog registration, palette routing, and the real view in jsdom: full view,
  304/406 text, raw JSON copy, missing 404 with retry, forbidden 403, invalid
  data and empty state.
- `console/docs/proof/discovery-a11y.md` records the browser proof: axe-core 0
  violations across 8 themes × 6 languages, 0 px overflow at 375/768/1024/1440
  px in 6 languages, 0 console/page/API errors, and refreshed screenshots
  `discovery-pl-1440.png`, `discovery-en-1440.png`, `discovery-pl-375.png`.

## MCP Registry remote and AI Catalog (R142)

The official MCP Registry entry in `agent-env-mcp-server/server.json` declares
one public remote: `streamable-http` at
`https://mcp.zielu.uk/mcp?profile=gateway`. The registry's experimental AI
Catalog (`https://registry.modelcontextprotocol.io/.well-known/ai-catalog.json`)
lists Server Cards only for entries with `remotes`. This repository already
serves its own card at `https://mcp.zielu.uk/server-card` and its own catalog at
`https://mcp.zielu.uk/.well-known/ai-catalog.json`; the registry catalog will
show the same card only after the registry entry is published with this remote.

The `2025-12-11` schema has no link field for a Server Card or AI Catalog URL;
it allows `type`, `url`, `headers` and `variables` on a remote, and the registry
derives the card from that remote. The remote URL keeps the gateway query
because the schema permits a query string and the gateway profile is the
documented low-token entry. No localhost, private address, credential or secret
parameter is in `server.json`; `verify:registry` checks this offline. For a
local registry or host, see
[releasing.md](../../agent-env-mcp-server/docs/releasing.md#remote-endpoint-and-the-registry-ai-catalog-r142).
- Version stays 0.1.72; no tool, ranking or gate thresholds changed.

## Discovery readiness check (R293 / T78, 2026-12-19)

Re-checked against MCP registry v1.8.40 hosted discovery sweep and the
current schemas (dry run only; no publish or version change). v1.8.40 adds
explicit sweep approvals and the `websiteUrl` setup review path; the hosted
sweep rules are checked offline in `console/tests/server-card.test.ts` and
listed in [discovery-readiness.md](discovery-readiness.md). Live responses
from `https://mcp.zielu.uk`: `/server-card` 200 `application/mcp-server-card+json;
charset=utf-8`, `/.well-known/ai-catalog.json` 200 `application/ai-catalog+json;
charset=utf-8`, `/.well-known/mcp-setup.json` 200 `application/json;
charset=utf-8`, `/.well-known/oauth-protected-resource` and
`/.well-known/oauth-authorization-server` 200 `application/json; charset=utf-8`,
legacy `/.well-known/mcp-server` and `/.well-known/mcp-registry-auth` 200
`application/json; charset=utf-8`. `/.well-known/mcp.json` is not defined by
current MCP discovery schemas and answers 404. The Server Card v1 schema,
AI Catalog v0.9 rules, registry `server.json` 2025-12-11 schema and site
JSON-LD all pass; no served field needed a change. What each host expects,
the publishing gaps and the dry-run steps are in
[discovery-readiness.md](discovery-readiness.md). Proof:
`console/docs/proof/r293-t78-discovery.md`.
