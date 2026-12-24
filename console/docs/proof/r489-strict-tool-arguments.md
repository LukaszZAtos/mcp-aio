# R489: reject undeclared tool arguments

## Problem

The advertised tool schemas mark objects with `additionalProperties: false`,
but runtime validation used the source Zod object, which strips unknown keys.
Callers could pass undeclared fields and get a normal result with those fields
silently dropped, contrary to the OWASP MCP guidance on strict parameter
schemas.

## Fix

- New `console/agent-env-mcp-server/src/lib/strict-arguments.ts` walks the
  generated strict JSON Schema (including local `$ref`, `allOf`, nested
  properties and array items) and returns the first undeclared key path.
- `runtime.ts` builds that schema once per tool registration and checks the
  normalized arguments before Zod parsing. Folded `options` are normalized
  first, so both folded and legacy flat calls stay valid. An unknown key gets
  the standard invalid-arguments error.

## Verification

```
cd console
npx tsx tests/multi-workspace.test.ts
npx tsx tests/capabilities.test.ts
npx tsx tests/tool-surface.test.ts
npx tsx tests/mcp-apps.test.ts
npx tsx tests/execution-security.test.ts
npx tsc --noEmit -p tsconfig.json
npm run security:scan
```

All pass. `fs_read` with `unexpectedField` is now refused and names the field.
