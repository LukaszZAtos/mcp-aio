# R502: one bound on the size of tool call arguments

## Finding

A 20 December 2026 audit of 20,000 public MCP servers (MCP Tower) reported that
8,619 of the 11,162 servers with a readable tool list (77%) expose at least one
tool input with no upper bound. Our published schemas carry their own limits
and the HTTP `/mcp` door caps a request body at 1 MiB
(`console/agent-env-mcp-server/src/lib/request-limits.ts`),
but the stdio path, a federated or bridged tool, or a future tool that forgets a
`.max()` could still pass an arbitrarily large argument object to its handler.

## Fix

- New `console/agent-env-mcp-server/src/lib/tool-argument-limit.ts`:
  `MAX_TOOL_ARG_BYTES = 1 MiB`, `toolArgumentLimitBytes()` reads
  `AGENT_ENV_MAX_TOOL_ARG_BYTES` clamped to 4 KiB..16 MiB, and
  `measureToolArguments()` returns the UTF-8 byte length of the serialized
  arguments (`Infinity` when they cannot be serialized).
- `console/agent-env-mcp-server/src/runtime.ts`: the tool handler wrapper
  measures the normalized arguments before the strict-key check, before Zod
  validation and before any handler runs. Over the limit it returns
  `failCode('ARGUMENTS_TOO_LARGE', ...)` with the byte counts and the hint that
  names `AGENT_ENV_MAX_TOOL_ARG_BYTES`.
- The 1 MiB default matches the HTTP door cap, so a call accepted over HTTP is
  never refused here; stdio and federated callers get the same bound.
- Site hardening copy names the cap in all 6 languages; `src/build-id.ts`
  refreshed to `87cfc7cccbbbd4a0`.

## Verification

- `console/tests/capabilities.test.ts` (R502 block): with
  `AGENT_ENV_MAX_TOOL_ARG_BYTES=4096`, a `memory_set` call with an 8 KiB value
  returns `isError` and `code: ARGUMENTS_TOO_LARGE`, the hint names the env
  variable, and a following `memory_get` shows no stored value.
- `npx tsx tests/capabilities.test.ts` PASS; `npx tsc --noEmit -p
  console/tsconfig.json` OK; `node scripts/build-id.mjs --check` OK;
  `node scripts/check-facts.mjs` OK; `verify:docs` OK; `security:scan` high=0,
  surfacePin=match; `site-structured-data.test.ts` PASS.
