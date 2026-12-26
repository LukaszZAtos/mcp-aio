# R498 — Surface pin covers the full tool definition

## Finding

`computeToolDescriptionsDigest()` in `console/agent-env-mcp-server/src/lib/surface-pin.ts`
hashed only each tool's `name`, `title` and `description`. A changed
`inputSchema`, `outputSchema` or a flipped annotation such as `destructiveHint`
or `readOnlyHint` left the pinned digest unchanged, so `console/surface-pin.json`,
the release manifest surface entry and `doctor` could not see it. OWASP MCP
Security Cheat Sheet section 2 asks to pin the complete tool definition,
including schemas and annotations.

## Change

- `ToolDescriptionEntry` now carries `inputSchema`, `outputSchema` and
  `annotations`; the canonical digest includes them (missing values hash as
  `null` or `{}` so older description-only callers keep a stable shape).
- `SurfaceToolInput`, `SurfaceCorpusTool`, the wire corpus collector and
  `doctor` keep those fields from `tools/list`.
- `npm run surface:pin` and `dependency-scan` collect wire schemas, so the
  saved pin matches what a client receives over HTTP.
- `console/surface-pin.json` regenerated:
  `toolDescriptionsDigest=00ace3747d960c2420af4e6e77e26822ebe49ef92a43635c047db8c95bb7012f`,
  `toolCount=397`, `skillCount=7`.
- Regression in `console/tests/poisoning-scanner.test.ts` (section 5): a flipped
  `destructiveHint` or a changed `inputSchema` must fail verification.
- Security section of the site names full-definition pinning in all 6 languages,
  and `src/build-id.ts` was regenerated (`e2c0c4d82fd327a8`).

## Verification

- `npx tsc --noEmit -p tsconfig.json` passed.
- `npx tsx tests/poisoning-scanner.test.ts` passed
  (`tools=397 skills=7 blocking=0 warnings=0`).
- `node scripts/build-id.mjs --check` matches `e2c0c4d82fd327a8`.
