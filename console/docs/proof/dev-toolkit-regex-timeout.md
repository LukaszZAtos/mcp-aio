# Bounded worker timeout for `/api/utils/run` `regex_test` (ReDoS) — proof

Date: 2026-12-23. Repository: `mcp-aio`, branch `main`, based on `39a3fa95`.
Console version unchanged (`0.1.75`); tool surface unchanged (397 tools in 53
groups).

## 1. Reproduction (RED)

`POST /api/utils/run` accepts user-supplied `pattern` and `text` for
`op: "regex_test"` (pattern up to 300 bytes, text up to 32 KiB) and evaluated
them synchronously on the server event loop. A catastrophic-backtracking
pattern blocks the process with no possible interruption.

Before the fix:

```bash
cd /tmp/mcp-aio-next
timeout 8s console/node_modules/.bin/tsx -e "import { runDevUtility } from './console/agent-env-mcp-server/src/lib/dev-toolkit.ts'; console.log(runDevUtility({op:'regex_test',pattern:'^(a+)+$',text:'a'.repeat(8000)+'b',flags:'g'}).count)"
# exit 124 (killed after 8 s, still running)
```

## 2. Fix

- `console/agent-env-mcp-server/src/lib/dev-toolkit.ts`: extracted input
  validation into `parseRegexTest`, added `runDevUtilityAsync(input)` which
  keeps all non-regex operations synchronous and runs `regex_test` in a
  short-lived `worker_threads.Worker` (`eval: true`, same matching semantics
  and 50-match cap as before). The worker is terminated and a structured
  `{ ok: false, error: 'Regular expression evaluation exceeded 250 ms.' }`
  result is returned if evaluation takes longer than 250 ms; worker `error`
  and non-zero `exit` are also surfaced as structured failures. Existing sync
  `runDevUtility` stays available for direct callers/tests.
- `console/server.ts`: `POST /api/utils/run` now awaits `runDevUtilityAsync`.
  Express async route errors are already forwarded to the JSON error handler
  by `installAsyncRouteErrorForwarding`.
- `console/tests/rdap-and-data-utils.test.ts`: regression runs
  `^(a+)+$` on `'a'.repeat(12000) + 'b'` through `runDevUtilityAsync`, asserts
  `ok === false` and `/exceeded 250 ms/` within 2 s wall time, then verifies a
  normal `mcp-[0-9]+` pattern still returns 2 matches.

## 3. Verification

```text
$ cd console && npx tsc --noEmit
(exit 0)
$ cd console && npx tsx tests/rdap-and-data-utils.test.ts
PASS rdap-and-data-utils tests (RDAP domain/IP/SSRF, csv_to_json, json_to_csv, yaml_to_json, ip_cidr, regex timeout)
(exit 0)
$ cd console && npx tsx tests/dev-toolkit.test.ts
PASS dev-toolkit tests (hash, uuid, jwt_decode, cron_explain, regex_test, base64, url, json_query, text_diff, semver_compare)
(exit 0)
```

The catastrophic pattern that previously ran past 8 s now fails in about
250-350 ms (worker startup + timeout) and leaves the HTTP event loop free.
The pattern/text byte limits and utility output shape are unchanged.

## 4. Scope / limits

- This fixes the HTTP route exposed to authenticated callers. Other operations
  in the toolkit are already bounded by input size/line limits; `regex_test`
  was the only unbounded CPU path.
- No threshold, tool count, profile, suite count or version changed.
