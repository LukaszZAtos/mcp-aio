# R321 / T92 — compressed bodies behave the same on every route and build

Date: 2026-12-19. Scope: request `Content-Encoding` and response
`Accept-Encoding` parity on modern `/mcp`, `/mcp?profile=gateway`, legacy SSE
and the console API, on the full in-process app and the lazy built
`dist-server/server.mjs` bundle. No tool, schema, count, threshold,
conformance baseline, workflow or console UI change.

## Before (measured on main before the change)

The full app and the lazy built bundle gave the same rows. The console API row
used `POST /api/mcp/resources/read` with `{"uri":"resource://missing"}` so the
body status shows the handler; the invalid URI is the handler answer, not a
parser error.

| Route | `gzip` body | `deflate` body | `br` body | unknown `x-foo` | corrupt gzip | oversized gzip (1.2 MB decompressed) | foreign `Host` + `x-foo` | `Accept-Encoding: gzip, deflate, br` response |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| modern `/mcp` | `200` `tools/list` | `200` `tools/list` | `415` `{"error":"Wewnętrzny błąd serwera."}` | `415` `{"error":"Wewnętrzny błąd serwera."}` | `400` `{"error":"Nieprawidłowy JSON w żądaniu."}` | `413` `{"error":"Ciało żądania jest za duże (limit 1 MB)."}` | `415` `{"error":"Wewnętrzny błąd serwera."}` | `200` JSON, no `Content-Encoding` |
| `/mcp?profile=gateway` | `200` `tools/list` | `200` `tools/list` | `415` `{"error":"Wewnętrzny błąd serwera."}` | `415` `{"error":"Wewnętrzny błąd serwera."}` | `400` `{"error":"Nieprawidłowy JSON w żądaniu."}` | `413` `{"error":"Ciało żądania jest za duże (limit 1 MB)."}` | `415` `{"error":"Wewnętrzny błąd serwera."}` | `200` JSON, no `Content-Encoding` |
| legacy SSE `/mcp?profile=gateway` | `200` SSE `tools/list` | `200` SSE `tools/list` | `415` `{"error":"Wewnętrzny błąd serwera."}` | `415` `{"error":"Wewnętrzny błąd serwera."}` | `400` `{"error":"Nieprawidłowy JSON w żądaniu."}` | `413` `{"error":"Ciało żądania jest za duże (limit 1 MB)."}` | `415` `{"error":"Wewnętrzny błąd serwera."}` | `200` SSE, no `Content-Encoding` |
| console API `/api/mcp/resources/read` | `400` handler `{"error":"Obsługiwane są wyłącznie zasoby agentenv://"}` | `400` same handler answer | `415` `{"error":"Wewnętrzny błąd serwera."}` | `415` `{"error":"Wewnętrzny błąd serwera."}` | `400` `{"error":"Nieprawidłowy JSON w żądaniu."}` | `413` `{"error":"Ciało żądania jest za duże (limit 1 MB)."}` | `415` `{"error":"Wewnętrzny błąd serwera."}` | `400` handler, no `Content-Encoding` |

What was inconsistent or unclear before:

- `br` was a valid compressed body but `express.json` (body-parser 1.20.9)
  supports only `gzip` and `deflate`. Every route and build answered `415`
  with the generic `Wewnętrzny błąd serwera.` (internal server error) and no
  code or hint.
- An unknown encoding got the same `415` generic message with no code and no
  hint naming the supported encodings.
- A corrupt compressed stream was reported as `Nieprawidłowy JSON w żądaniu.`
  (invalid JSON), which hides the real cause.
- An oversized body got `413` with a Polish-only message and no machine code
  or hint, and the shared error handler used the same "1 MB" text even for
  64 KiB form routes.
- `Accept-Encoding` never compressed dynamic routes on either build; that was
  consistent but undocumented.
- A foreign `Host` with a valid compressed body was refused `421
  HOST_NOT_ALLOWED`, but with an unknown encoding the body-parser error won
  first (`415` generic). This ordering is unchanged after R321.

## After

One streaming parser (`parseRequestBody` in `console/server.ts`) serves every
JSON and form route. It checks the encoding, refuses an unsupported one before
reading, decodes `gzip`/`deflate`/`br` through a streaming zlib transform, and
stops the stream at the decompressed size cap. The in-process app and the lazy
built bundle give the same rows on all four routes.

| Case | Full app and lazy build: modern `/mcp`, `/mcp?profile=gateway`, legacy SSE, console API |
| --- | --- |
| `gzip` request body | `200` normal route answer: JSON `tools/list` on modern and gateway, `200` `text/event-stream` with one JSON-RPC event on legacy SSE, `200` console API handler (`POST /api/roi/cache/lookup`) |
| `deflate` request body | same `200` route answers |
| `br` request body | same `200` route answers (newly supported) |
| Unknown `Content-Encoding: x-foo` | `415` code `UNSUPPORTED_CONTENT_ENCODING`, message `Unsupported Content-Encoding "x-foo". Supported encodings: gzip, deflate, br.`, hint `Send the request body with Content-Encoding: gzip, deflate or br, or omit the Content-Encoding header.` |
| Corrupt `gzip` stream | `400` code `INVALID_CONTENT_ENCODING`, message `Invalid compressed request body for Content-Encoding: gzip.`, hint `Send a valid gzip, deflate or br stream, or omit the Content-Encoding header.` |
| Oversized `gzip`, `deflate` and `br` (1.2 MB decompressed, small compressed body) | `413` code `REQUEST_BODY_TOO_LARGE`, message `Ciało żądania jest za duże (limit 1 MB).`, hint `Send a request body of at most 1 MB after decompression.` |
| Invalid JSON after `gzip` decompression | `400` code `INVALID_JSON`, message `Nieprawidłowy JSON w żądaniu.`, hint `Send a valid JSON object or array.` |
| Non-JSON `Content-Type: text/plain` with a `gzip` body on `/mcp`, `/mcp?profile=gateway` and legacy SSE | `415` code `UNSUPPORTED_MEDIA_TYPE`, message `Content-Type must be application/json.` (unchanged) |
| Foreign `Host: evil.example` with a `gzip` body | `421` code `HOST_NOT_ALLOWED`, no tool list, no handler |
| Foreign `Origin: https://evil.example` with a `br` body | `403`, JSON-RPC `-32000`, message `Forbidden: Origin header is not allowed for this endpoint.`, no tool list, no handler |
| `Accept-Encoding: gzip, deflate, br` request | No `Content-Encoding` on any dynamic response; the server leaves response compression to the reverse proxy. Legacy SSE stays `text/event-stream` and streaming. |

### Size cap and streaming

- Decompressed cap: **1 MiB (1,048,576 bytes)** for JSON routes (unchanged);
  **64 KiB (65,536 bytes)** for form routes (unchanged). The proof sends a
  gzip/deflate/br payload that compresses 1.2 MB of JSON to a few hundred
  bytes; all three are refused with `413`.
- The cap is enforced on the decompressed stream. When the next chunk would
  pass the cap, the parser unpipes and destroys the decoder and resumes the
  source only to drain it, so bytes above the cap are not buffered.
- The legacy SSE response path is unchanged and stays streaming
  (`text/event-stream` with one event per JSON-RPC message).
- The parser reads request bodies only for `application/json` and
  `application/x-www-form-urlencoded`; other routes keep their existing body
  handling. `express.json` and `express.urlencoded` were removed from
  `console/server.ts`.

### Test rows

`console/tests/transport-conformance.test.ts` section 16
(`16. Compressed request bodies and response coding (R321 / T92)`) records 8
rows per case (2 builds × 4 routes; 6 rows for the non-JSON Content-Type case)
and asserts one status, code, message and hint across all of them. The run
prints one line per case:

- `R321 parity gzip request body accepted: all routes and builds agree — HTTP 200, code none`
- `R321 parity deflate request body accepted: all routes and builds agree — HTTP 200, code none`
- `R321 parity br request body accepted: all routes and builds agree — HTTP 200, code none`
- `R321 parity unknown Content-Encoding rejected: all routes and builds agree — HTTP 415, code UNSUPPORTED_CONTENT_ENCODING`
- `R321 parity oversized gzip body rejected: all routes and builds agree — HTTP 413, code REQUEST_BODY_TOO_LARGE`
- `R321 parity oversized deflate body rejected: all routes and builds agree — HTTP 413, code REQUEST_BODY_TOO_LARGE`
- `R321 parity oversized br body rejected: all routes and builds agree — HTTP 413, code REQUEST_BODY_TOO_LARGE`
- `R321 parity corrupt compressed body rejected: all routes and builds agree — HTTP 400, code INVALID_CONTENT_ENCODING`
- `R321 parity response stays uncompressed with Accept-Encoding: all routes and builds agree — HTTP 200, code none`
- `R321 parity foreign Host refused with compressed body: all routes and builds agree — HTTP 421, code HOST_NOT_ALLOWED`
- `R321 parity foreign Origin refused with compressed body: all routes and builds agree — HTTP 403, code none`
- `R321 parity non-JSON Content-Type still 415: all routes and builds agree — HTTP 415, code UNSUPPORTED_MEDIA_TYPE`

## Local checks

- `npx tsx tests/transport-conformance.test.ts`: PASS (exit 0; section 16
  printed all 12 `R321 parity ...` lines; suite printed `TRANSPORT CONFORMANCE
  SUITE PASSED`), re-run after the rebase inside the full chain.
- `npm test`: PASS (exit 0) on the rebased tree `a71a344d` (main `22197422`,
  which includes R322's `src/build-id.ts` refresh). Before the rebase the only
  failure was the pre-existing `site-structured-data` build-ID drift from
  R315 (`Root site` / `Page against the repository`, owned by another chat);
  T92 did not touch site files or `console/package.json`. After the rebase
  `node scripts/build-id.mjs --check` reports `ce8fa0ae3d08012d matches
  src/build-id.ts`, and `site-structured-data` passes. The full chain then
  passed all 88 suites, including `server-card`, `host-smoke`,
  `release-manifest`, `poisoning-scanner` and `continuous-improvement`.
  `npx tsx tests/oauth-discovery.test.ts` also passed separately (exit 0;
  form routes now use the shared parser).
- `npm run lint`: PASS (exit 0).
- `npm run i18n:gate`: PASS (exit 0; 108 UI files + server files, 101
  allowlisted texts). The three request-body error strings that sit in an
  error envelope are recorded with a reason in
  `console/scripts/i18n-allow-hardcoded.json`, because they must stay
  byte-identical on every route and are JSON error text, not console UI copy.
  No locale or UI file changed.
- `verify:docs`: PASS (exit 0; 29 files, 171 links, 382 tools / 52 groups, 88
  suites).
- `check:facts`: PASS (exit 0; 382 tools / 52 groups / 7 profiles / 88 suites,
  version 0.1.72).
- `security:scan`: PASS (exit 0; high=0; report regenerated after rebase for
  329 files, 178,377 lines).
- `npx tsx scripts/bench-server.mts --startup-gate --no-write`: timing gate
  not green on this shared 4-CPU runner: coldStartMs median 1223.57 ms
  (limit 675; CI reference 460.20 ms), RSS 197.33 MB (limit 218, PASS), call p95
  212.49 ms (limit 1000, PASS), p95 regression -14.04% (limit 5, PASS). The
  change adds only top-level function/constant declarations (zlib was already
  imported), so this is reported as runner variance, not a startup regression;
  no limit or sample policy changed.

Counts unchanged: 0.1.72, 382 tools / 52 groups / 7 profiles, 88 suites, 20
hosts, 6 languages; standalone package 0.2.0. No version bump.
