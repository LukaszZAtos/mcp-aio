# R460 proof: `code_mode_exec` double output fix

Date: 2026-12-22. Base: `a3d7a1bc` (`R458` on main with `R457` and `R459`).

## Reproduction

Started the real console app (`createMcpAioApp`, isolated temporary home), minted an admin token with `mcp:call` and `mcp:write`, and called `code_mode_exec` over the modern MCP HTTP endpoint with `?profile=gateway` (the large-result case used `&maxOutputChars=1000`). Each case ran the same script before and after the fix. The values below are the parsed `content[0].text` payload (identical to `structuredContent`; `durationMs` is the only timing field).

### Before the fix (`a3d7a1bc`)

1. **Prints a value and also returns it** (`console.log("ALPHA-VALUE"); return "ALPHA-VALUE";`):

```json
{
  "ok": true,
  "result": "ALPHA-VALUE",
  "logs": ["ALPHA-VALUE"],
  "callsCount": 0,
  "durationMs": 2
}
```

`ALPHA-VALUE` appeared twice in one payload: once in `result` and once in `logs`.

2. **Prints twice** (`console.log("FIRST-LINE"); console.log("SECOND-LINE");`):

```json
{
  "ok": true,
  "result": null,
  "logs": ["FIRST-LINE", "SECOND-LINE"],
  "callsCount": 0,
  "durationMs": 1
}
```

Both printed lines were captured in order; there was no returned value.

3. **Large result that gets truncated** (`return "HEAD-" + "x".repeat(5000) + "-TAIL";` with `maxOutputChars=1000`):

```json
{
  "spilledToArtifact": true,
  "complete": false,
  "incomplete": true,
  "artifactId": "art_4ab9edc8ef79f0e2",
  "totalChars": 5094,
  "totalBytes": 5094,
  "inlineBudgetBytes": 1000,
  "omittedBytes": 4694,
  "resourceLink": {
    "type": "resource_link",
    "uri": "agentenv://artifacts/art_4ab9edc8ef79f0e2/content",
    "mimeType": "text/plain",
    "size": 5094
  },
  "structuredContentTrimmed": true
}
```

The complete payload was stored as an artifact with a `resource_link`; the inline envelope was marked incomplete.

4. **Returns nothing** (`const x = 1 + 1;`):

```json
{
  "ok": true,
  "result": null,
  "logs": [],
  "callsCount": 0,
  "durationMs": 1
}
```

No prints and no returned value gave `result: null` and empty `logs`.

### Cause

`code_mode_exec` builds its payload with `logs` captured from `console.log` and `result` echoed from the script's return value even when both hold the same value, so that value appears twice in the payload.

### After the fix

1. **Prints a value and also returns it**:

```json
{
  "ok": true,
  "result": "ALPHA-VALUE",
  "logs": [],
  "callsCount": 0,
  "durationMs": 2
}
```

`result` still carries the string once; the duplicate captured line is omitted before serialization. Number `42` and object `{ key: "R460-OBJ", n: 7 }` printed and returned keep their original types in `result` with `logs: []`; a distinct print (`R460-LOG`) and return (`R460-RESULT`) both stay.

2. **Prints twice**:

```json
{
  "ok": true,
  "result": null,
  "logs": ["FIRST-LINE", "SECOND-LINE"],
  "callsCount": 0,
  "durationMs": 1
}
```

Unchanged: both lines stay in order.

3. **Large result that gets truncated**:

```json
{
  "spilledToArtifact": true,
  "complete": false,
  "incomplete": true,
  "artifactId": "art_9b42e87c4087e92f",
  "totalChars": 5094,
  "totalBytes": 5094,
  "inlineBudgetBytes": 1000,
  "omittedBytes": 4694,
  "resourceLink": {
    "type": "resource_link",
    "uri": "agentenv://artifacts/art_9b42e87c4087e92f/content",
    "mimeType": "text/plain",
    "size": 5094
  },
  "structuredContentTrimmed": true
}
```

Unchanged: the same 5,094-byte payload still spills to an artifact with `inlineBudgetBytes: 1000`, `omittedBytes: 4694`, `complete: false` and a `resource_link`. The artifact ID differs between runs.

4. **Returns nothing**:

```json
{
  "ok": true,
  "result": null,
  "logs": [],
  "callsCount": 0,
  "durationMs": 1
}
```

Unchanged: `result: null`, empty `logs`. A print-only script (`console.log("R460-PRINT-ONLY")`) still gives `result: null` with `logs: ["R460-PRINT-ONLY"]`.

## Regression tests

Existing suite `console/tests/agent-ux-gateway.test.ts` (88 suites stay 88), `R460` block; the passing line is `PASS R460 code mode single output: print+return once, print-only captured, two prints, no return and large artifact path`. Test names (assertion messages):

- `R460 returned string keeps its value`; `R460 print equal to returned string is not repeated in logs`; `R460 echoed value appears once in payload`
- `R460 returned number keeps number type`; `R460 print equal to returned number is not repeated in logs`
- `R460 returned object keeps its shape and type`; `R460 print equal to returned object is not repeated in logs`
- `R460 distinct returned value is kept`; `R460 distinct printed line is kept`
- `R460 print-only script keeps null result`; `R460 print-only output is captured`
- `R460 two prints keep both lines in order`
- `R460 script that returns nothing keeps result null`; `R460 script that returns nothing keeps logs empty`
- `R460 large result still spills to artifact`; `R460 large result keeps incomplete inline envelope`; `R460 large result keeps resource_link`; `R460 large result keeps artifact message`

Existing `console/tests/gateway-observability.test.ts` still passes its log clipping, dropped-line, unserializable-log and concurrent-call checks. Existing `console/tests/large-results.test.ts` still checks the `code_mode_exec` spill artifact path.

## Change

- `console/agent-env-mcp-server/src/tools/gateway.ts`: `omitLogsDuplicatingResult` removes captured log lines that equal the returned value (using the returned value's original type; strings compare directly, other JSON values compare with their JSON text) and feeds `logs` in both payload branches before `JSON.stringify`. No tail trimming of output and no change to the result type, truncation or artifact path.
- Docs: `console/docs/agent-ux.md` (Code Mode payload and single-copy rule) and `console/docs/large-results.md` (dedupe before the inline limit; artifact path unchanged).
- `console/CHANGELOG.md`: one entry. Tool count stays 390 in 52 groups; `tools/list`, descriptions, version 0.1.75, thresholds, budgets, site, memory and generated files stay unchanged.
