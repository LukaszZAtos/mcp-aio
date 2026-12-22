# R248 — Bug hunt in R225 context optimizer and R240/R242/R246 release code

Date: 2026-12-19. Base: `main` at `9f1be7a6` (pulled and rebased before the
push; conflict in `console/CHANGELOG.md` resolved by keeping upstream entries
plus this one, and the generated scan proof was refreshed after rebase).
Version stays 0.1.72 with 385 tools in 52 groups, 88 suites, 7 profiles
and 20 hosts. No threshold, ranking, limit, tool surface, eval set, version,
`src/` file or `console/p3/` change. R243, R245, R251 and R252 in-progress
areas were not edited.

## Confirmed defects fixed (each with a regression test)

1. **Inherited object keys read as learned weights (NaN relevance)**
   - File: `console/agent-env-mcp-server/src/lib/context-optimizer.ts`,
     `console/agent-env-mcp-server/src/store/context-optimizer.ts`.
   - A query term such as `constructor` or `__proto__` made
     `termWeights[term]` read `Object.prototype`, so `clamp` returned `NaN`.
     The item was ranked with `relevance NaN` and the package printed `NaN`.
     The store also read inherited values when applying feedback and could
     not persist a `__proto__` weight.
   - Fix: read only own finite numeric weights (`hasOwnProperty`), and skip
     reserved keys (`__proto__`, `constructor`, `prototype`) in normalized
     and learned weights.
   - Test: `console/tests/context-optimizer.test.ts` section 8 checks finite
     relevance and no `NaN` in the package for that query.

2. **Damaged context optimizer state crashed feedback and snapshot**
   - File: `console/agent-env-mcp-server/src/store/context-optimizer.ts`.
   - `normalizeState` only checked `pack.id` and `feedback.id`. A pack without
     an `items` array or a feedback record without `usedItemIds` made
     `applyFeedback` and `experimentSnapshot` throw, and invalid source types
     or query terms could break weight updates.
   - Fix: normalize every stored pack (fields, items, source type, relevance
     clamped to 0-1, safe integers, query terms), every feedback record and
     every weight entry; invalid entries are dropped.
   - Test: section 9 writes a corrupted state file and checks that snapshot
     and feedback succeed with valid packs/feedback only and finite weights.

3. **Prompt history `contentHash` hashed the full prompt, not the snippet**
   - File: `console/agent-env-mcp-server/src/store/prompt-history.ts`.
   - The docs define `contentHash` as SHA-256 of the redacted snippet, but the
     code hashed the full redacted prompt before slicing to 200 characters.
   - Fix: slice the redacted snippet first, then hash it.
   - Test: section 5 of `console/tests/context-optimizer.test.ts` compares
     `contentHash` with SHA-256 of the stored snippet.

4. **History query only searched the newest `limit` entries**
   - File: `console/agent-env-mcp-server/src/tools/context-optimizer.ts`.
   - `action: "history"` with `query` called `list({ limit })` first and then
     filtered, so a match older than the newest `limit` entries was never
     found (for example with `limit: 5` and 25 stored prompts).
   - Fix: when `query` is set, read up to the store cap (500), filter, and
     then apply `limit` to the result.
   - Test: section 10 records 25 prompts with the match oldest and checks
     `limit: 5, query: "needle"` returns that one entry.

5. **Smoke script compared sorted remote names with an unsorted list**
   - File: `agent-env-mcp-server/scripts/clean-install-smoke.mjs`.
   - The remote gateway probe sorts `tools/list` names before comparing with
     `EXPECTED.gatewayTools`, but `gatewayTools` was not sorted
     (`tool_describe`, `tool_dispatch`, `code_mode_exec`, ...), so a public
     endpoint with the five expected tools would always warn.
   - Fix: sort `gatewayTools` alphabetically.
   - Test: `console/tests/release-manifest.test.ts` checks that the declared
     expected gateway names are sorted and match the five gateway tools.

## Reviewed, confirmed no defect (left unchanged)

- R225 ranking, deduplication, citation and hard budget on valid input; frozen
  measurement still reports `beforeTokens=2084 afterTokens=415 hits 4/4`.
- Prompt history whitelist, 200-character cap, redaction, disable switch and
  locked append rotation; concurrent writes use the shared `withLock` path.
- Feedback weight direction, unknown outcome (unchanged weights), state cap
  (50 packs, 200 feedback records) and outcome ledger fields.
- R240 `release-manifest.mjs` canonical JSON, SHA-256/size entries,
  `treeDigest`, Ed25519 key id and signature, no-key failure with no manifest
  written; `publish:registry --dry-run` offline preview; `release.yml` order
  (manifest before presence check).
- R242 dashboard panels, template variables, three alert rules, metric names
  and allowed low-cardinality labels against `/metrics`.
- R246 clean install script temporary directory, cleanup, exit codes (0, 1, 2)
  and WARN-only remote behavior; `distribution.yml` step path.

## Suspected without confirmation (not changed, reported)

- `ContextOptimizerStore.getPack` and `applyFeedback` fall back to the latest
  pack overall when no pack matches `sessionId`. The guide explicitly documents
  "latest pack for the session, then latest pack", so this is intended
  behavior, not a defect.
- `release-manifest.mjs` writes the manifest and signature with two separate
  writes, not one atomic pair. A crash between them leaves a manifest without
  signature; the workflow presence check then fails and no publish happens.
  Left unchanged because no data corruption or release bypass was shown.

## Gates run

- `cd console && npm run lint` — exit 0.
- `cd console && npm run build` — exit 0 (client and server bundles written).
- `cd console && npm run security:scan` — exit 0: `high=0 medium=82 files=316
  packages=391 poisoningTools=382 poisoningSkills=6 poisoningBridge=0
  poisoningBlocking=0 poisoningWarnings=0 surfacePin=match
  surfaceManifest=match` (rerun after the rebase; the report file is in the
  commit).
- `MCP_AIO_DIR="$PWD" npm run check:facts` — exit 0: 0.1.72, 385 tools in 52
  groups, 88 test suites, 7 client profiles (local checkout).
- `cd agent-env-mcp-server && npm test` — exit 0: 557 passed, 0 failed.
- `cd agent-env-mcp-server && npm run verify:docs` — exit 0: every link, anchor
  and number matches the registry.
- Console tests: all 60 entries in the `console/package.json` test script ran in
  four staged chunks (`tests/task-queue.test.ts` plus 59 `tsx` files); every
  file passed (including `context-optimizer`, `release-manifest`,
  `observability-dashboard`, `context-ci-hook` and the site data suites).
