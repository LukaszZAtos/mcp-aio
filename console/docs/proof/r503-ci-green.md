# R503: make CI green after R502

## Finding

The CI run on `1b23af9e` (run 51876320526) failed in three jobs, all from the
same two R502 leftovers:

- **Documentation claims**: `console/docs/proof/r502-tool-argument-limit.md`
  shortened `console/agent-env-mcp-server/src/lib/request-limits.ts` to a relative path, so `verify:docs` reported
  "cited file does not exist". The same check runs inside `npm test` on
  Node 20, 22 and 24.
- **Dependency and surface scan**: `console/docs/proof-security/dependency-scan.md`
  still said 474 source files and 240630 lines, while R502 added
  `tool-argument-limit.ts`, so `git diff --exit-code` on the report failed.

## Fix

- The proof pointer now reads
  `console/agent-env-mcp-server/src/lib/request-limits.ts`.
- The dependency scan report was regenerated with `npm run security:scan`
  (475 files, 240678 lines, `surfacePin=match`, `surfaceManifest=match`,
  high=0, medium=123, no blocking poisoning finding).

## Verification

- `node scripts/verify-docs.mjs` in `agent-env-mcp-server`: PASS (29 files,
  171 links, 397 tools in 53 groups).
- `npm run security:scan` in `console/`: report matches the tree.
- `npm run build` and `npm run test:gate` in `agent-env-mcp-server`: PASS
  (46 tests, 45 pass, 1 skipped).
- `node scripts/build-id.mjs --check` and `node scripts/check-facts.mjs`:
  unchanged, no site source touched.
