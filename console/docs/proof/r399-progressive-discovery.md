# R399 — host-practice progressive discovery regression

**Task number:** **T128** (research row T128 / R375; requested delivery number R399).

- Shipped **T128**, the last round-35 research item. It is a guard/test task:
  no tool name, description, schema, static order, prefix hash, threshold,
  federation limit or version changed.
- `console/scripts/progressive-discovery-check.mts`: new copyable check, built
  on the existing live-server helper. No new dependency; one existing-suite
  test in `console/tests/context-optimizer.test.ts`; suite count stays 88.
- `console/scripts/context-cost-check.mts`: exports the live-server and
  `tools/list` helpers and accepts an optional upstream store options object
  for the real upstream stub. Default `--live` behaviour is unchanged.
- `console/docs/mcp-conformance.md`: adds one copyable command:
  `npx tsx scripts/progressive-discovery-check.mts` from `console/`.

## Measured band

Command: `cd console && npx tsx scripts/progressive-discovery-check.mts`

- Gateway `tools/list` with zero upstreams: **2,554 tokens** in a
  **200,000-token** window = **1.28%**. The check asserts the exact band
  **2,000..10,000 tokens** (1%–5%), not the current number.

## Static order and 7 prefix hashes

- `tools/list` order across two fresh processes: **identical** for every
  profile that the check compares (full raw bytes identical).
- All 7 profile hashes are the same before and after `tool_search` plus
  `tool_describe`, and each matches `console/scripts/context-cost-prefix-hashes.json`:
  - `gateway`: `41e0a0a4dc4879cb5d172586c91e904d72c8bddfeed0701f43e6e1a8bd458ba8`
  - `minimal`: `cd54b065c788a041f4a809a7490ccc58d1e732006c18791ba19fb4fdc7f1992d`
  - `coding`: `ac9a4fd7e286e2d7044c8fbdf192dbbc1b08208c16aec7cc0d6a5680a964487f`
  - `orchestrator`: `6838e61194dede72bdfc304ce9cfa5d93067db74d495cb1bbf9ab461a4f4f130`
  - `research`: `0467a85b576ca48078077c39290f324cc6f4c8092d2e42eae9f59a2ef4012d8a`
  - `ops`: `88866905384b06c694b90141a862418916497b64cd99289c9a296111e658db36`
  - `full`: `17326dcb7b5a2dc4d3091038771f273f879628a54237362ae5aaad22ce700bd7`

## Append path with a real upstream stub

- The check starts a real local HTTP JSON-RPC stub for the upstream and probes
  it through the real federation store (the stub sees `initialize` and
  `tools/list`). No ordering code is mocked.
- The ready upstream tool `stub__lookup` is absent from the static gateway
  `tools/list` before and after discovery.
- `tool_search` finds `stub__lookup`; `tool_describe` returns its definition.
  Appending that definition after the existing list puts it at index 5 of 5
  (the end), leaves the prefix byte-identical and leaves the static
  `tools/list` unchanged.

## Gates

- `npm test` (88 suites, exit 0), targeted
  `context-optimizer.test.ts` (`PASS R399 progressive discovery`), lint, build,
  `verify:docs` (29 files, all links and numbers), `check:facts` (0.1.75,
  390 tools in 52 groups, 20 hosts, 88 test suites, 7 profiles),
  `verify:generated` (9/9 fresh), `security:scan` (`high=0 medium=111 files=374
  packages=393`, surface pin and manifest match), `i18n:gate`.
- Memory load: `rssAfter100Mb=133.38`, `growth=3.73%`, `gc=16.40%`.
- Startup gate: `coldStartMs=548.71`, `rssAfterStartMb=103.18`,
  `rssAfter100CallsMb=131.45` (rerun after a loaded first sample); thresholds
  unchanged.
- No new UI string; no new suite file; no threshold, baseline, site workflow or
  dependency change. Other chats' commits were not reverted.
- CI manual dispatch run 50640677321 at 7648ec84: **22/22 jobs success** —
  https://github.com/LukaszZAtos/mcp-aio/actions/runs/50640677321 .
  The push-triggered CI run 50640663997 also completed with **22/22 jobs
  success**. Check-runs on the commit: **49/51 success**. The two failures are
  the expected Site version deploy checks (`Deploy production site` blocked on
  the deploy credential and `Page against the repository`); the site workflow
  and deploy path were not touched.
