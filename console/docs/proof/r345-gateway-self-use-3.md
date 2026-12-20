# R345 — Gateway self-use, third pass (T106)

On 2026-12-20 the official `@modelcontextprotocol/client` connected to a local
console at `/mcp?profile=gateway` through Streamable HTTP. Each run used a
fresh temporary home, a loopback listener and a disposable credential.
The client checked that the profile listed five tools, then called
`code_mode_exec`. All inner tool requests were local list reads.

## Before and after

The same four inputs ran on base `2c90fef9` and the patched tree. The first
three cases exercise log handling. The fourth compares both the client
result and the number of dispatched calls.

| Input | Base | Patched |
| --- | --- | --- |
| A line of 500 ASCII characters | 500 characters | 500 characters, no loss field |
| 499 ASCII characters followed by an emoji, then 52 warnings | 50 lines, unmatched surrogate at the end of the first line, no loss counts | 50 lines, first line has 499 characters, 1 clipped and 3 dropped |
| One circular object and one BigInt logged separately | No lines and no explanation | No lines, 2 unserializable entries reported |
| Concurrent task and handover reads with a one-call budget | Two successes, two inner calls | One success, one limit rejection, one inner call |

The gateway reserves each slot before awaiting the handler. Completed
entries retain their start order and an outstanding entry has `pending: true`.
The budget applies to both `call` and `callProjected`. The client also tested
three mixed requests against two slots, with exactly two successful results.
This bounds admissions. It does not roll back an already started operation.

The optional `logLoss` field counts clipped lines, lines dropped after 50
and entries that failed JSON serialization. Content is redacted before
clipping. The error-path check throws after a 501-character error log
and verifies the clipped line and counters in the existing JSON hint.
No failed object or serialization exception is copied into the log.

## Repeat

From `console/`, run `node --import tsx tests/gateway-observability.test.ts`
and `node --import tsx tests/agent-ux-gateway.test.ts`. The first test uses
assertions for the fixed behavior, so the baseline fails those assertions.
The before/after numbers cover the synthetic cases above only.
