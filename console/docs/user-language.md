# Per-request user language preference (R548/R588/R601, SEP-2792)

The server honors the SEP-2792 per-request user language preference for tool,
prompt and resource titles and descriptions (R588) and for shared human-facing
text (R548). Language negotiation is **on by default** since R588 (owner
decision); `MCP_USER_LANGUAGE=off` restores the old behavior byte for byte.

| Value | Behavior |
| --- | --- |
| unset, `on`, `1`, `true` | R588/R548 negotiation: the request language is resolved, localized titles/descriptions are returned, `contentLanguage` metadata/header and trace language are written. |
| `off` | Old behavior, byte for byte: always English, no `contentLanguage` metadata or header, no trace language, no localized errors or descriptions. |

No version, tool count, schema, threshold or route changes. Tool names,
prompt names, resource URIs/names, methods, schema keys, enum values, error
codes and opaque identifiers never change with the language.

## How a request language is chosen

1. `params._meta["io.modelcontextprotocol/acceptLanguage"]` on the JSON-RPC
   request (for a batch, the first message that carries it) is canonical.
2. If that metadata is absent, the HTTP `Accept-Language` header is the
   fallback.
3. If neither is present, the language is `en`.

The value uses the HTTP `Accept-Language` grammar: comma-separated language
ranges, optional `;q=` weights, `q=0` excluded, subtags such as `pl-PL` or
`de-AT` matched by primary language, and `*` matching the default `en`. The
supported languages are exactly `en`, `pl`, `de`, `es`, `fr`, `uk`.

An unknown language (for example `pt-BR`) does not fail the request: the server
uses `en` and writes one structured warning line with method `mcp`:
`Unknown user language "<requested>"; using "en".` The warning goes through the
same redacting logger as other server logs.

The preference is request-scoped. It is resolved per request, is never stored
on a session or connection, and cannot be changed for one request by another.
Direct in-process and stdio calls without a request context get `en`.

## What the selected language affects

- **Result metadata:** `tools/list`, `prompts/list`, `resources/list`,
  `resources/templates/list`, `prompts/get`, `resources/read` and `tools/call`
  results carry `_meta["io.modelcontextprotocol/contentLanguage"]` with the
  language actually used (also when the default `en` is used). The HTTP `/mcp`
  response carries `Content-Language: <lang>` and `Vary: Accept-Language`.
- **Tool titles and descriptions (R588):** `tools/list` returns each tool with
  `title` and `description` in the selected language. Names, `inputSchema`,
  `outputSchema`, annotations, icons and enum values stay identical.
- **Prompt titles and descriptions (R588):** `prompts/list` localizes `title`,
  `description` and prompt argument descriptions; argument `name`/`required`
  stay unchanged. `prompts/get` localizes the prompt `description`.
- **Resource and template titles and descriptions (R588):** `resources/list`
  localizes `title` and `description` by exact resource URI; dynamic
  user-authored entries (memory notes, skills, custom prompts) keep their own
  text. `resources/templates/list` localizes templates by URI template; names
  and URIs stay unchanged.
- **Catalogue:** `console/agent-env-mcp-server/src/lib/tool-language-catalog.json`
  has 400 tools, 5 prompts (with argument descriptions), 41 resources and 8
  resource templates, each field in all six languages (914 source strings,
  5,484 translated values, 0 gaps). Existing shared texts from the
  user-language and product-i18n catalogues are reused; missing
  tool/prompt/resource texts are short translations. The test checks that no
  key or language is missing.
- **Human-facing short text:** shared error envelopes (`ok: false, code,
  message, hint`) localize their `message` and `hint` for the shared catalog:
  invalid arguments, file not found, Orchestrator project not found, read-only
  refusal, and the standard default hints. `capability_lookup` returns
  localized `statusLabel` values and a localized no-match hint. Tool-specific
  data and arbitrary tool-authored text stay as the tool returns them.
- **Call logs and console:** a tool call trace event gets `meta.language`, plus
  `meta.languageSource` (`meta`, `accept-language` or `none`) and
  `meta.languageRequested` when a preference was sent. The console traces view
  shows the language badge next to the tool (`[data-trace-language]`).
  `tools/list` trace events record the same fields and measure the localized
  listing.
- **Console preview (R588):** the Access view's `ToolLanguagePreviewPanel`
  (`components/ToolLanguagePreviewPanel.tsx`) shows the detected browser
  language (`navigator.language`), a six-language description selector, four
  sample tools and the JSON an agent receives (`title`, `description`,
  `_meta.contentLanguage`). It calls `GET /api/tool-language?lang=<lang>&tool=<name>`
  (`memory:read`), which uses the same matcher and catalogue as the MCP server.

## R601 fail-closed routing headers and cache keys

R601 closes the SEP-2792 leftovers that had waited for Final on explicit owner
request:

- **`400 HeaderMismatch (-32020)` fail closed**: on modern 2026-07-28 requests,
  a bad `Mcp-Method`/`Mcp-Name` header or a missing required one answers HTTP
  400 with JSON-RPC code `-32020`, `data.code: HEADER_MISMATCH`, a readable
  message with both header and body values, `data.mismatch` and (when missing)
  `data.missing` plus `protocolVersion: 2026-07-28`. `Mcp-Name` is required
  only when the body names a tool, resource or prompt (`tools/list` needs no
  `Mcp-Name`). A warning log line names the missing header and both values.
  Default mode fails closed; log-only mode logs and synthesizes missing modern
  headers from the body so the call continues. Legacy 2025 clients that omit
  both headers keep the body-fallback compatibility path.
- **Cache key**: `GatewayCacheKeyInput` and `computeGatewayCacheKey` include
  the resolved language from `acceptLanguage` (`language`, `acceptLanguage`)
  and the `Mcp-Method`/`Mcp-Name` header values (`mcpMethod`, `mcpName`). The
  runtime passes the request user-language context (metadata preference or
  `Accept-Language` fallback) and both routing headers, including the original
  header attribution in log-only mode, so a shared gateway cache cannot return
  a response in the wrong language or under another `Mcp-Name` identity.
- **Console panel**: the admin overview counts `-32020` rejections (both
  mismatches and fail-closed missing headers) in `policy.rejected` and
  `summary.mismatch.rejected`; `HeaderMeteringPanel` shows the `-32020`
  rejection count beside the R590 mismatch/missing badges and in the policy
  line from the real API response.
- **Tests**: `console/tests/r601-sep-2792-mismatch-cache.test.ts` covers bad and
  missing headers, real overview counts, JSDOM panel rendering and the shared
  cache with two languages and two `Mcp-Name` values; `mcp-headers.md` and
  `header-metering.md` describe the headers/metering side.

## What is intentionally not done before SEP-2792 is Final

SEP-2792 is Accepted but not merged into the MCP draft (status check on
2026-12-24, see [spec-2027-03-30.md](spec-2027-03-30.md) and
[round 43 research](research/round43-2026-12-30.md)). It is on the 2027-03-30
targeted list (Accepted, P1). The TypeScript SDK reference PR #2158 is still
open and draft. R601 implements the owner-requested fail-closed header
rejection and cache-key part; the remaining items wait for the final
specification:

- no separate mismatch rejection between mirrored `acceptLanguage` metadata
  and `Accept-Language` beyond the routing-header fail-closed rule above (the
  current code still takes metadata first);
- no broader shared-cache protocol change beyond the response `Vary` header and
  the R601 cache-key fields;
- no translation of elicitation messages, progress messages or notification
  metadata beyond the listing/get metadata above;
- `tools/call` result content is not translated wholesale; only metadata,
  shared human-facing text and the catalogue fields listed above are.

## Code and tests

- `console/agent-env-mcp-server/src/lib/user-language.ts`: flag resolution
  helpers, Accept-Language matching, metadata extraction, shared text catalog,
  `withContentLanguage`, trace fields.
- `console/agent-env-mcp-server/src/lib/tool-language.ts`,
  `tool-language-catalog.json`: six-language title/description catalogue,
  localizers, `localizedToolPreview` / `toolLanguageSamples`, and
  `installLocalizedListings(server)`.
- `console/agent-env-mcp-server/src/lib/request-lang.ts`,
  `request-storage.ts`: request-scoped user language context and `lang`
  propagation to existing localized helpers (`capability_lookup`).
- `console/agent-env-mcp-server/src/lib/result.ts`,
  `capabilities.ts`: localized shared error/hint text and capability labels.
- `console/agent-env-mcp-server/src/lib/tracing.ts`,
  `runtime.ts`: `contentLanguage` metadata, `meta.language` in call traces,
  language fields on early refusal traces, localization wrapper ordering
  (after deterministic listings, before `tools/list` tracing).
- `console/agent-env-mcp-server/src/config.ts`: `MCP_USER_LANGUAGE` default on.
- `console/server.ts`: reads metadata/header per `/mcp` request, logs unknown
  language warnings, sets `Content-Language` and `Vary`.
- `console/src/types.ts`, `console/src/views/ReflectionsTracesView.tsx`:
  trace `meta` type and language badge with the `trace.language` key in six
  console languages.
- `console/src/components/ToolLanguagePreviewPanel.tsx`,
  `console/src/views/AccessSecretsView.tsx`, `console/src/server/routes/r569-routes-20387.ts`:
  Access view preview and `GET /api/tool-language`.
- `console/tests/user-language.test.ts` (unit: matching, metadata/header,
  default, unknown warning, flag off, localization, trace fields),
  `console/tests/user-language-http.test.ts` (real `/mcp` server with flag on
  and off: pl/de/uk, no language, unknown language plus warning log, header
  fallback, metadata precedence, `contentLanguage`, trace `meta.language`,
  localized `tools/list` titles/descriptions with unchanged names/schemas),
  `console/tests/r588-tool-language.test.ts` (catalogue completeness, default
  on, `acceptLanguage: pl, en;q=0.9` -> Polish + `contentLanguage: pl`,
  unknown -> English, prompts/resources/templates, header fallback) and
  `console/tests/r601-sep-2792-mismatch-cache.test.ts` (fail-closed bad/missing
  `Mcp-Method`/`Mcp-Name`, shared-cache language/header keys and `-32020`
  overview/panel count).
