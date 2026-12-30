# Universal dry-run for state-changing tools (R549)

Every MCP tool whose `annotations.readOnlyHint` is not `true` has a dry-run
path. The hard rule is enforced by `console/tests/dry-run.test.ts`: it boots the
real server, calls `tools/list`, then calls **every** non-read-only tool with
`{ dryRun: true }` and fails when any tool answers without a dry-run preview.
At 0.1.76 the coverage is:

- `required=212` non-read-only tools;
- `native=3` tools that already declare `dryRun` in their input schema and keep
  their own preview (for example `memory_consolidate`, `http_request`);
- `generic=209` tools served by the universal gate;
- `uncovered=0`.

## Generic gate

`console/agent-env-mcp-server/src/lib/dry-run.ts` holds the shared helpers and
`console/agent-env-mcp-server/src/runtime.ts` applies the gate in the guarded
tool wrapper before validation, policy, approval, irreversible guard and the
handler. A call with `dryRun: true` therefore returns a plan and cannot change
state, even when the real call would need an approval or consent.

The preview is a normal JSON tool result:

```json
{
  "ok": true,
  "dryRun": true,
  "format": "mcp-aio-dry-run-v1",
  "tool": "memory_set",
  "executed": false,
  "wouldExecute": true,
  "argumentKeys": ["key", "value"],
  "argumentBytes": 42,
  "argumentsDigest": "<sha256 of canonical arguments without dryRun>",
  "annotations": {
    "readOnlyHint": false,
    "destructiveHint": false,
    "idempotentHint": true,
    "openWorldHint": false
  },
  "note": "Dry-run preview: no tool handler ran and no state changed."
}
```

`argumentsDigest` is a SHA-256 over key-sorted canonical JSON of the arguments
after removing the control field `dryRun`, so the same arguments always give
the same digest. `argumentBytes` is the UTF-8 byte length of that object.

## `dryRun: false` and native tools

- Tools that declare `dryRun` in their input schema keep their own dry-run
  semantics; the generic gate does not intercept them.
- For tools without a native field, `dryRun: false` is removed before
  validation, policy and the handler, and the call runs normally. This keeps
  callers that always send the flag compatible.
- With `dryRun` omitted, behaviour is exactly as before.

## Output schema and tool surface

A few non-read-only tools declare an `outputSchema`. Their SDK registration uses
a Standard Schema wrapper (`createDryRunOutputValidationSchema` in `runtime.ts`):
validation accepts either the normal output or the generic dry-run preview,
while JSON Schema conversion still advertises the original output schema in
`tools/list`. As a result `tools/list` bytes, the tools digest, schema tokens,
`surface-pin.json`, context-cost prefix hashes and the proof snapshot stay
unchanged.

## Tests and proof

`console/tests/dry-run.test.ts` runs in shard 4 and checks:

- every non-read-only tool answers `{ ok: true, dryRun: true, executed: false }`
  or is a native dry-run tool (uncovered list = 0);
- `memory_set` with `dryRun: true` stores nothing, while the real call stores
  the note;
- `fs_write` with `dryRun: true` creates no file, while the real call creates it;
- a real call still works after the dry-run checks.

Proof is in `console/docs/proof/r549-audit.md`.
