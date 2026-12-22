# R335 / T95 — Fetch response body cap at 5 MiB (proof)

Date: 2026-12-19. Base: `main` at `ae22630f` (includes the R-number reconciliation
commit `290f1dbf` and concurrent upstream commits through R333; product version
unchanged: `0.1.72`, 391 tools in 52 groups, 88 suites, 7 client profiles). No new dependency, no new MCP tool, no tool-schema change, no
version bump and no threshold moved. D35 was approved as option A: cap the
streaming response body at **5 MiB (5,242,880 bytes)**; the existing 64 KiB
request/form cap and every other published threshold stay unchanged.

## 1. What changed

- `console/agent-env-mcp-server/src/lib/ssrf.ts`:
  - `MAX_RESPONSE_BYTES = 5 * 1024 * 1024` (5,242,880 bytes) and
    `ResponseTooLargeError` with code `RESPONSE_TOO_LARGE`.
  - `requestPinned` now counts raw encoded response bytes in each `data` chunk
    before storing it. When the running total would exceed the cap, it does not
    push that chunk, destroys the response and request, and rejects with
    `ResponseTooLargeError` while the body is still streaming.
  - No decompression was added. Headers, timeouts, redirect and SSRF pinning are
    unchanged.
- `console/agent-env-mcp-server/src/tools/web.ts` and
  `console/agent-env-mcp-server/src/tools/http.ts`: catch
  `ResponseTooLargeError` and return `failCode('RESPONSE_TOO_LARGE', ...)` with
  one hint: the response body is capped at 5 MiB while streaming; fetch a
  smaller resource or use range/pagination where supported. `http_request`
  redacts any resolved secrets from the message and hint as before.
- `console/tests/resilience.test.ts`:
  - fake upstream routes `/at-cap` (exactly 5,242,880 bytes), `/large`
    (5,308,416 bytes = 5 MiB + 64 KiB) and `/stream-large` (16 MiB in 64 KiB
    chunks with a local close probe);
  - direct `fetchGuarded` checks for the exact cap, over-cap rejection and
    streaming shutdown; tool checks for `web_fetch`, `http_request` and a normal
    `/ok` pinned fetch.
- `console/docs/proof-security/dependency-scan.md` refreshed for the source-line
  counts; no new dependency or high finding.

## 2. Reproduction before the fix

From `console/`:

```
npx tsx tests/resilience.test.ts
```

Before the change, the new test failed as expected:

```
AssertionError [ERR_ASSERTION]: Missing expected rejection: a response over 5 MiB must be refused while reading, not returned in full
    at testResponseCap (.../console/tests/resilience.test.ts:479:3)
```

The local `/large` response is **5,308,416 bytes** (5 MiB + 64 KiB). The old
`requestPinned` accumulated every `data` chunk and resolved with the full body,
so the over-cap response was returned in full instead of being refused. The
streaming route was not reached before that assertion failed; without the cap it
would buffer the full 16,777,216-byte stream.

## 3. Measured effect after the fix

After the change, the same focused test passes:

```
PASS SSRF address classifier: private, loopback, link-local and metadata ranges blocked
PASS SSRF integration: web_fetch and http_request refuse private targets with hint
PASS DNS pinning: validated IP is pinned to the connection and a second lookup never happens
PASS response cap: 5242880 bytes accepted; oversized 5308416 bytes refused; 16 MiB stream stopped at 5308416 bytes; RESPONSE_TOO_LARGE + hint
...
ALL RESILIENCE TESTS PASSED
```

| Case (local fake upstream) | Before fix | After fix |
| --- | ---: | ---: |
| `/at-cap`: exactly 5 MiB (5,242,880 bytes) | accepted in full | **accepted in full (unchanged)** |
| `/large`: 5,308,416 bytes (5 MiB + 64 KiB) | **accepted and returned in full (5,308,416 bytes buffered)** | **refused: `RESPONSE_TOO_LARGE`**, over-cap chunk not stored; connection destroyed |
| `/stream-large`: 16,777,216 bytes in 64 KiB chunks | would buffer the full stream | **stopped at 5,308,416 bytes sent by the upstream** (81 chunks; server saw close); 11,468,800 bytes were not sent |
| Max buffered response chunks | full body (unbounded until the timeout) | **≤ 5,242,880 bytes** per guarded response |
| `web_fetch` and `http_request` on `/large` | returned the body | `isError: true`, `code: "RESPONSE_TOO_LARGE"`, hint names the 5 MiB cap and a smaller/range request |
| Normal pinned `/ok` fetch | 200 | **200, unchanged** |

The cap check happens in the `data` handler before `chunks.push`. The 64 KiB
chunk that crosses the cap is dropped, so the in-memory buffer never grows past
5,242,880 bytes; the local upstream sees one extra in-flight chunk (the measured
5,308,416 bytes sent) and then the connection closes. No test or production
path decompresses a response, so an encoded payload cannot expand past the cap.

## 4. Checks

- Failing-then-passing focused test: `npx tsx tests/resilience.test.ts` —
  failed before the fix with the missing-rejection assertion above; passed after
  the fix with `ALL RESILIENCE TESTS PASSED`.
- `npm test` — exit 0 (all existing suites, including the SSRF, DNS-pinning and
  resilience tests, stay green).
- `npm run lint` — exit 0 (`tsc --noEmit`).
- `verify:docs` — exit 0 (links, claims, task-loop labels and proof keys pass;
  R335/T95 is mapped in `console/docs/continuous-improvement-tasks.json`).
- `check:facts` — exit 0 (`facts match: 0.1.72 with 391 tools in 52 groups,
  88 test suites, 7 client profiles`).
- `npm run security:scan` — refreshed the scan report: high findings stay 0,
  medium 92, 332 source files / 178,856 lines, 108 `fetch(` sites, 394 lockfile
  packages, poisoning 391 tools / 6 skills / 0 blocking; no new dependency,
  no new tool.

## 5. Published guarantees

- Tool surface: **391 tools in 52 groups**; no `registerTool` added or changed;
  tool schemas, order, descriptions and the 7 prefix hashes are unchanged.
- Existing thresholds unchanged: 675 ms startup limit, p95 limit/regression,
  1 MiB JSON / 64 KiB form request caps, 512,000-byte `webMaxBytes`, 24,000
  output cap, fetch timeouts and SSRF address blocks. The only new value is the
  approved 5 MiB response cap.
- Version stays **0.1.72**; no publish, tag, deployment or dependency upgrade.
