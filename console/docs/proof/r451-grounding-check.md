# R451 / T176 — grounded draft citations

**Date:** 2026-12-22. **Version:** 0.1.75; 386 tools in 52 groups, 88 suites,
20 hosts, 7 profiles. **Adds no tools.** No version bump, publish, tag, gate or
budget change. Base includes the earlier R448 / R450 changes on `main`.

## What changed

- Extended `agent_efficiency_verify_grounding` in place in
  `console/agent-env-mcp-server/src/store/agent-efficiency-hub.ts` and
  `console/agent-env-mcp-server/src/tools/optimization-journal.ts`:
  - `path:line` and `path:start-end` citations are resolved in the workspace and
    checked against the real line count. A missing file or out-of-range line is
    reported in `unsupportedReferences` with its reason.
  - Cited URLs are checked against URLs actually available to the turn:
    `explicitSourceUrls` (web results or prompt sources), recent artifact
    contents/args/previews, and recent `http_request`/`web_fetch` trace events.
    A matched URL passes; a URL outside the turn sources fails; missing source
    stores are reported in `unverifiableReferences` and `sourceCoverage` instead
    of silently passing.
  - `out_...` outcome ids and `trun_...` test-run ids are checked against the
    outcome ledger; `art_...` artifact ids are checked against the artifact
    store. Missing ids fail; missing stores are reported as unverifiable.
  - Sentences with no verified reference in the turn sources are quoted in
    `unsupportedSentences` with `status: "unsupported"` and a reason.
  - Existing file path, MCP tool name and memory/vault key checks and their
    legacy summaries remain unchanged.
  - Lists are capped (50 references per list, 20 sentences, 240 characters per
    quoted sentence); `truncated` and a bounded summary report the cap.
- Added `explicitSourceUrls` (max 50 URLs x 2000 characters) to the tool schema
  and the REST route `POST /api/agent-efficiency/verify-grounding`; wired the
  outcome ledger, artifact store and trace store through `runtime.ts` and
  `console/server.ts`.
- Added offline coverage in existing `console/tests/efficiency-integrity.test.ts`
  (88 suites stay 88): legacy checks and messages, `path:line` pass/fail and
  missing file, URL pass from explicit/artifact/trace sources and fake URL fail,
  outcome/test-run/artifact id pass/fail, unavailable source honesty, unsupported
  sentence quoting, and bounded output.
- Updated `console/agent-env-mcp-server/src/lib/capabilities.ts` and regenerated
  `console/docs/capability-map.md`; added one Unreleased entry in
  `console/CHANGELOG.md`.
- Re-pinned on purpose: `console/docs/proof-agent-ux/tools-snapshot.json`,
  `console/scripts/context-cost-prefix-hashes.json` (the changed
  research/ops/full prefixes; 7 profiles recorded), `console/surface-pin.json`,
  `README.md` profile table (`full` measured schema tokens 188,841),
  `console/README.md`, `docs/distribution.md`, `console/docs/hosts/README.md`,
  `console/docs/self-setup.md`, `console/docs/profile-token-cost.md`,
  `console/docs/context-cost-model.md` (current measured table and USD figures),
  `console/docs/host-schema-scan.md`, `console/docs/tool-discovery.md`,
  `console/docs/proof-agent-ux/eval.json`/`eval.md`,
  `console/docs/proof-security/dependency-scan.md`,
  `console/scripts/context-cost-check.mts` (`T55_FULL_SCHEMA = 188_841`),
  `console/tests/execution-security.test.ts` (pinned prefix-file digest
  updated), `console/scripts/docker-parity.sh` and `console/scripts/clean-machine.mjs`
  (stale expected tool count 382 -> 384 from the base R448 addition),
  `console/tests/failure-recovery.test.ts` (stale retry-safety count
  174 -> 176 safe_read_only tools after R448), `console/tests/site-start-data.test.ts` and
  `console/tests/site-calculator-data.test.ts` (measured value refresh), plus
  the generated site data files required by the existing gates:
  `src/catalog-data.ts`, `src/calculator-evidence.generated.ts`,
  `src/profile-token-cost.generated.json`, `src/tools-catalog.generated.json`
  and `src/build-id.ts`. No site section, page, translation, memory count or
  tool count was edited; only generated data refreshed by existing gates
  changed.

## Checks seen

- `cd console && npx tsx tests/efficiency-integrity.test.ts` — PASS
  (`R451 grounding checks` included).
- `cd console && npm run lint` — PASS (exit 0).
- `cd agent-env-mcp-server && npm run verify:docs` — PASS (29 files, 88
  registered tools).
- `MCP_AIO_DIR=. npm run check:facts` — PASS (`0.1.75`, 386 tools in 52 groups,
  20 hosts, 88 suites, 7 profiles; local checkout mode used by
  `verify:generated`; plain `npm run check:facts` reads GitHub `main` and only
  sees these files after push).
- `cd console && npm run verify:generated` — PASS (17/17 artifacts fresh).
- `cd console && npx tsx scripts/context-cost-check.mts --live --write-hashes`
  — PASS (7 profiles byte-identical across repeat and restart; 2,554 / 11,655 /
  20,759 / 33,113 / 87,745 / 111,262 / 188,841 tokens; hashes recorded).
- `cd console && npx tsx scripts/context-cost-ci.mts --recorded` — PASS
  (prefix hashes, README, tool-discovery, 116 USD figures against 59 recomputed
  values, and site cost data match).
- `cd console && npx tsx tests/execution-security.test.ts` — PASS (`ALL
  EXECUTION SECURITY TESTS PASSED`; pinned prefix digest updated).
- `cd console && npx tsx tests/site-start-data.test.ts` — PASS (refreshed
  profile token values and date match the regenerated artifact).
- `cd console && npx tsx tests/site-calculator-data.test.ts` — PASS (refreshed
  discovery estimates 1,876 / 134,392 and average 2,269 / 134,404 match
  evidence).
- `cd console && npx tsx tests/tool-surface.test.ts` — PASS (`tools=384
  descriptions=120-350 chars maxParams=8 promptCache=stable hostSchemaDepth=9
  hostSchemaMaxBytes=4616`).
- `cd console && npm run security:scan` — PASS (`high=0 medium=114 files=398
  packages=391 poisoningTools=384 poisoningSkills=7 poisoningBlocking=0
  poisoningWarnings=0 surfacePin=match surfaceManifest=match`).
- `cd console && npm test` — PASS (`ALL 88 ALL-IN-ONE MCP PLATFORM TEST SUITES
  PASSED`, exit 0).
- `git diff --check` — PASS.

**What the website should say:** extend the Accuracy ("quality") section with
one draft that cites a bad `path:line` and one that passes, show the
`unsupported` / `unsupportedSentences` output with the quoted sentence, and link
this proof.
