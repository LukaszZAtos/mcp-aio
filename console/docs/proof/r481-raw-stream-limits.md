# R481: Raw response byte limits before decompression (GHSA-hv7x-73r7-c6pf)

## 1. Scope

The shared SSRF transport (`fetchGuarded` / `requestPinned` in
`console/agent-env-mcp-server/src/lib/ssrf.ts`) counts raw response bytes since
R335 (5 MiB, `MAX_RESPONSE_BYTES`) and destroys the stream on overflow. Two
skill-source paths did not use it:

- `console/agent-env-mcp-server/src/sources/import.ts` (`importSkillEntry`)
  used global `fetch`, which decompresses automatically, and `readDownloadText`
  counted bytes **after** decompression.
- `console/agent-env-mcp-server/src/sources/catalog.ts` (`fetchJson`) called
  `response.json()` with no byte limit at all.

Changes:

- New `console/agent-env-mcp-server/src/lib/guarded-response.ts`
  (`downloadBoundedText`). Native requests go through `fetchGuarded` with
  `maxBytes`, so `requestPinned` counts and cuts the raw wire stream before any
  decompression. Non-2xx responses return no body so callers still handle HTTP
  status (404 fallback, 503, HTML) as before. Successful bodies are decoded for
  `content-encoding` gzip/x-gzip, deflate and br with Node `zlib`
  `maxOutputLength` equal to the same limit, so a small compressed bomb that
  expands too far is also refused. Errors report whether the raw body or the
  decoded output exceeded the limit.
- Existing tests replace `globalThis.fetch` with a stub. `downloadBoundedText`
  uses that stub only when it is not the platform fetch captured at module
  load; production always takes the guarded native path. The stub path keeps
  the previous `Content-Length` and stream byte checks and error text.
- `import.ts`: `SKILL.md` and the GitHub skill index download use
  `downloadBoundedText` with `AGENT_ENV_SKILL_IMPORT_MAX_BYTES` (256 KiB
  default; transport ceiling 5 MiB) and the existing "too large to download"
  message with the env hint. `resolveSkillPath` reads bounded text instead of
  `Response.json()`. The skill is never saved on a limit error.
- `catalog.ts`: `fetchJson` uses `downloadBoundedText` with
  `MAX_RESPONSE_BYTES` (5 MiB) and `JSON.parse` on the bounded decoded text.
  Oversized catalog responses fail before parsing and are not cached.
- Docs: `console/docs/large-results.md` table rows for skill import and skill
  catalog; `console/docs/state.md` R204/R481 limits bullet.
- No version (0.1.75), tool count (392 in 53 groups), profile, threshold (675 ms,
  p95 5%), site budget (102 400 B gzip, main JS 100 kB), gate, dependency or
  site file changed.

## 2. Regression tests

Appended to `console/tests/external-catalog.test.ts` (88 suites stay 88, no
existing assertion changed). A local HTTP server runs under the existing
test-only SSRF local hook, so the real guarded native transport is exercised.
A custom gzip member with a large comment is huge on the wire and tiny after
decompression (the "small after decompression, huge before it" case).

1. `raw-bomb.md`: raw gzip ~550 bytes, decoded `Do the raw limit task` under
   the 128-byte env limit — refused with "before decompression" and
   `AGENT_ENV_SKILL_IMPORT_MAX_BYTES`; nothing saved.
2. `bomb-after.md`: raw gzip small, decoded 10,000 bytes — refused with "after
   decompression"; nothing saved.
3. `good-gzip.md` and `good-plain.md`: ordinary gzip and plain skill bodies
   are still imported and saved with the expected instructions; the native
   request advertises gzip decoding.
4. `raw-bomb-catalog`: raw gzip over 5 MiB, decoded `[]` — refused with
   "Catalog response is too large … before decompression".
5. `bomb-after-catalog.json`: small raw gzip that expands past 5 MiB — refused
   with "after decompression".
6. `good-gzip-catalog.json` and `good-plain-catalog.json`: ordinary compressed
   and plain catalogs still parse into entries.

Existing tests `console/tests/skill-routing.test.ts` (stubbed fetch: content
length, stream overflow, 404 resolution, HTML and empty bodies) and
`console/tests/external-catalog.test.ts` (catalog, cache, auth header, offline
fallback) still pass unchanged.

## 3. Checks and results

- `cd console && npm run lint` → exit 0.
- `cd console && npx tsx tests/external-catalog.test.ts` → exit 0.
- `cd console && npx tsx tests/skill-routing.test.ts` → exit 0.
- `cd console && npm test` → exit 0 (full suite).
- `cd console && npm run verify:generated` → PASS.
- `MCP_AIO_DIR=. node scripts/check-facts.mjs` → 0.1.75 with 397 tools in 53
  groups, 20 hosts, 88 test suites, 7 profiles.
- `node agent-env-mcp-server/scripts/verify-docs.mjs` → exit 0.
- `cd console && npm run security:scan` → exit 0; generated dependency scan
  counts refreshed for the one new source file only.
- `git diff --check` → clean.

## 4. Limits

- `fetchGuarded` caps every raw download at 5 MiB (`MAX_RESPONSE_BYTES`), so a
  configured `AGENT_ENV_SKILL_IMPORT_MAX_BYTES` above 5 MiB is still limited to
  5 MiB on the wire. The default 256 KiB is unaffected.
- The stubbed-`fetch` path is only for tests that replace `globalThis.fetch`;
  it keeps its old post-decompression bound and does not represent the raw
  wire stream. The guarded native path is covered by the local HTTP tests.
- No host browser test is needed: this is server download code, and the site
  was not changed.
