# R499: surface pin covers the published title and icons

## Finding

`computeToolDescriptionsDigest()` was extended in R498 to hash the whole tool
definition, but two gaps remained:

1. `collectRepoSurface()` in `console/scripts/lib/surface-corpus.mts` called
   `scanSurface()` with `{ name, description, inputSchema }` only. The digest
   therefore never saw `title`, `outputSchema`, `annotations` or `icons`, and
   `console/surface-pin.json` (`00ace3747d96…`) was a hash of three fields.
2. The wire collector (`collectWireFullTools`) dropped `title` and `icons`,
   which the server publishes on all 397 tools in the 2026-07-28 protocol era.

Consequence: `doctor` compares the pin with the live `tools/list` payload,
which carries the wrapped schema, annotations, title and icons, so its
`surface pin` check always warned while `security:scan` said `surfacePin=match`
(both sides of that comparison used the stripped input).

## Fix

- `ToolDescriptionEntry` and `SurfaceToolInput` and `DoctorListedTool` carry
  `icons`; `computeToolDescriptionsDigest()` hashes `title` and `icons` as well.
- `collectWireFullTools()` reads `title` and `icons` from `tools/list`.
- `collectRepoSurface()` passes the whole tool objects to `scanSurface()`, so
  the stored pin matches what a client and `doctor` observe.
- Regenerated `console/surface-pin.json`:
  `toolDescriptionsDigest=c167b114095b233a208b7ce8f33ca6931da9b454e2370d3fcde42bb5f2ef3b4d`,
  `skillsDigest=295c4cfec308f936be4eaa5840d16e24f550117008e8bdc1d3ea9f1130ebdaa2`,
  397 tools, 7 skills.
- Site security copy (6 languages) names title and icons; build-id
  `4d328831970f68cd`.

## Verification

- `npx tsx tests/poisoning-scanner.test.ts`: pass (renamed title, swapped icon
  URL and `scanSurface` full-definition digest asserted).
- `npx tsc --noEmit -p tsconfig.json`: pass.
- `npm run security:scan`: `high=0 medium=123 surfacePin=match surfaceManifest=match`.
- Live wire probe: `computeToolDescriptionsDigest(tools/list)` equals the
  regenerated pin (`MATCH`).
- `node scripts/build-id.mjs --check`: pass. `node scripts/check-facts.mjs`: match.
