# Per-request user language preference (R548, SEP-2792, behind flag)

The server can honor the SEP-2792 per-request user language preference. The
behavior is opt-in through `MCP_USER_LANGUAGE`:

| Value | Behavior |
| --- | --- |
| unset, `off` | Old behavior, byte for byte: `?lang=` then `Accept-Language` for the existing console language helper, always English default, no `contentLanguage` metadata or header, no trace language, no localized tool errors. |
| `on` (also `1`, `true`) | The per-request language below is resolved, reported and written to call logs. |

No version, tool count, schema, threshold or route changes. Tool names,
methods, schema keys, enum values, error codes and opaque identifiers never
change with the language.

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

- **Result metadata (flag on):** `tools/call` and `tools/list` results carry
  `_meta["io.modelcontextprotocol/contentLanguage"]` with the selected language
  (also when the default `en` is used). The HTTP `/mcp` response carries
  `Content-Language: <lang>` and `Vary: Accept-Language`.
- **Human-facing short text:** shared error envelopes (`ok: false, code,
  message, hint`) localize their `message` and `hint` for the shared catalog:
  invalid arguments, file not found, Orchestrator project not found, read-only
  refusal, and the standard default hints. `capability_lookup` returns
  localized `statusLabel` values and a localized no-match hint. These texts are
  translated in all six languages. Tool-specific data and arbitrary
  tool-authored text stay as the tool returns them; tool descriptions and
  input schemas remain stable English text.
- **Call logs and console:** a tool call trace event gets `meta.language`, plus
  `meta.languageSource` (`meta`, `accept-language` or `none`) and
  `meta.languageRequested` when a preference was sent. The console traces view
  shows the language badge next to the tool (`[data-trace-language]`) in the
  Reflections and traces view. `tools/list` trace events record the same
  fields.
- **No schema change:** `tools/list` names, descriptions, input and output
  schemas are identical with the flag on or off and in every language. A test
  compares `tools/list` tool JSON between flag states.

## What is intentionally not done before SEP-2792 is Final

SEP-2792 is Accepted but not merged into the MCP draft (status check on
2026-12-30, see [spec-2027-03-30.md](spec-2027-03-30.md) and
[round 43 research](research/round43-2026-12-30.md)). It is on the 2027-03-30
targeted list (Accepted, P1). The TypeScript SDK server-side reference PR
#2158 is still open and draft, aligned to spec commit `b2813d3b`; its client
sending PR is separate and it also does not translate content or infer
locale/timezone. R580 re-ran `tests/user-language.test.ts` and
`tests/user-language-http.test.ts` on the current tree: both PASS, no code
change. The flag-gated subset above is ready for host demand; the rest waits
for the final specification:

- no `400 HeaderMismatch (-32020)` rejection when mirrored metadata and
  `Accept-Language` differ (the current code takes metadata first);
- no cache-key or shared-cache protocol change beyond the response `Vary`
  header;
- no full translation catalogue for all tool descriptions, elicitation
  messages or progress messages;
- the flag stays off by default and no host/client is required to send the
  preference.

## Code and tests

- `console/agent-env-mcp-server/src/lib/user-language.ts`: flag resolution
  helpers, Accept-Language matching, metadata extraction, shared text catalog,
  `withContentLanguage`, trace fields.
- `console/agent-env-mcp-server/src/lib/request-lang.ts`,
  `request-storage.ts`: request-scoped user language context and `lang`
  propagation to existing localized helpers (`capability_lookup`).
- `console/agent-env-mcp-server/src/lib/result.ts`,
  `capabilities.ts`: localized shared error/hint text and capability labels.
- `console/agent-env-mcp-server/src/lib/tracing.ts`,
  `runtime.ts`: `contentLanguage` metadata, `meta.language` in call traces,
  language fields on early refusal traces.
- `console/server.ts`: reads metadata/header per `/mcp` request, logs unknown
  language warnings, sets `Content-Language` and `Vary`.
- `console/src/types.ts`, `console/src/views/ReflectionsTracesView.tsx`:
  trace `meta` type and language badge with the `trace.language` key in six
  console languages.
- `console/tests/user-language.test.ts` (unit: matching, metadata/header,
  default, unknown warning, flag off, localization, trace fields) and
  `console/tests/user-language-http.test.ts` (real `/mcp` server with flag on
  and off: pl/de/uk, no language, unknown language plus warning log, header
  fallback, metadata precedence, `contentLanguage`, trace `meta.language`,
  unchanged tool schemas).
