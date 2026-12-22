# R222 bug hunt — proof

Date: 2026-12-18. Branch: `main`. Version unchanged: `0.1.72`, 392 tools in
52 groups, 88 suites, 7 client profiles.

## Fixed defects

| Area | Defect | Fix | Regression test | Commit |
| --- | --- | --- | --- | --- |
| `mcp-apps` test | A large uncommitted `console/README.md` pushed `mcp_apps_diff` over the 24 kB inline limit; the runtime replaced the result with an artifact link and the test failed | Test uses a temporary git repository with its own committed and changed file; asserts the fixture diff text, one file and at least one hunk | `console/tests/mcp-apps.test.ts` | `ada9d573` |
| `usage-learning` test | Parallel runs shared `usage-learning-disabled-<timestamp>` directories; 8 parallel runs failed once with `ENOENT` in `.locks` | `mkdtemp` per run, close all stores before cleanup, retry `ENOTEMPTY`/`EBUSY`/`EPERM`; 6 parallel runs pass | `console/tests/usage-learning.test.ts` | `ada9d573` |
| `self-improvement` test | Structured-output block wrote `console/p3/note.txt` into the checkout | Writes into a temporary workspace; `console/p3` removed | `console/tests/self-improvement.test.ts` | `ada9d573` |
| `doctor-config` test | Single 5 s process budget raced with Node startup on a busy runner and mixed with the doctor's own 3 s timing budget | Doctor-internal 3 s budget stays; outer process budget is 8 s; free ports already used | `agent-env-mcp-server/scripts/doctor-config.test.mjs` | `ada9d573` |
| Site connect section | Only 8 host cards were shown while `setup` and `console/docs/hosts/` cover 14 hosts | Added GitHub Copilot CLI, Goose, MCP Inspector, Claude Desktop, Zed and Continue in `src/connect-hosts-d.ts`, with notes in all six locales; every snippet matches its `console/docs/hosts/*.md` file | `console/tests/site-start-data.test.ts` | `8fb457e1` |
| Site connect copy | English summary claimed eight hosts, a three-tool gateway and 1,153 tokens; gateway title hardcoded the three-tool wording in EN/DE/ES/FR/UK; `commandsNote` listed 9 hosts and said Hermes uses its own CLI | Copy uses `Fourteen` hosts and `MEASURED.manifest.gateway.tools` / `.tokens` (measured values 5 / 2,443); `commandsNote` lists all fourteen hosts; six locales updated | `console/tests/site-start-data.test.ts` checks gateway title uses `MEASURED.manifest.gateway.tools` and command notes list all fourteen | `8fb457e1` |
| Site FAQ and README | FAQ answer listed 4 hosts; root `README.md` listed 8 | FAQ answer states all fourteen hosts, points to `console/docs/hosts`, names examples; `structured-data.generated.ts` regenerated; root README lists all fourteen | `console/tests/site-start-data.test.ts`, `console/tests/site-structured-data.test.ts` | `8fb457e1` |

## Deferred (with reason)

- `capability_lookup` returns Polish `statusLabel` values (`pełne`, `częściowe`,
  `brak`) in English output (`console/agent-env-mcp-server/src/tools/discovery.ts`,
  `src/lib/capabilities.ts`). Existing tests, `console/README.md` and the pinned
  surface digest document this contract. Changing it is a public output change
  that can break consumers and the pinned `console/surface-pin.json`, and it
  overlaps active tool/discovery work (R218–R221). Keep for a dedicated contract
  change with a migration note.
- `console/docs/tool-discovery.md` cost table (`1,744 / 133,135 / 2,494 /
  133,147`) is the frozen R2 48-query eval snapshot pinned by
  `console/tests/site-calculator-data.test.ts` against `eval.json`; R216
  documented it as historical. Current measured `tools/list` is 2,443 /
  186,101. The table and its Polish measurement labels were left unchanged:
  editing them would either break the frozen eval check or tune docs to current
  measurements without a new eval run.

## Console view/API-state check

Reviewed `src/lib/api.ts`, `src/App.tsx`, auth/error/empty-state paths in
`AuthGate`, `RouteStates` and the listed views. The 401 handler clears the
session and returns to `AuthGate`; SSE stops on 401/403; empty and filtered-empty
states exist for audit, consents, deliveries, discovery, feedback, learning and
skills; retries cover only idempotent dashboard GETs. No additional confirmed
defect was found, so no code was changed there.

## Gates (run on `main` after `8fb457e1`)

| Command | Result |
| --- | --- |
| `cd console && npm run lint` | exit 0 |
| `cd console && npm run build` | exit 0 (`dist-server` built) |
| `cd console && npm run i18n:gate` | exit 0: 108 UI files, 98 allowlisted texts, 4 allowlisted paths |
| `cd console && npm test` | exit 0 (full suite, includes R219/R220) |
| `cd agent-env-mcp-server && npm test` | exit 0: 557 passed, 0 failed |
| `cd console && npm run security:scan` | exit 0: high=0 medium=78 files=302 packages=394 poisoningTools=378 poisoningSkills=6 poisoningBridge=0 poisoningBlocking=0 poisoningWarnings=0 surfacePin=match |
| `npm run check:facts` | exit 0: 0.1.72, 392 tools in 52 groups, 88 test suites, 7 client profiles |
| `cd agent-env-mcp-server && npm run verify:docs` | exit 0: links, anchors, registry numbers, catalogue and unpublished versions agree |
| `npm run build` (root site) | exit 0: `main JS 100 kB gzip of 100 kB`, `EN page 112.1 kB of 120 kB`, `within budget` |

Root build initially failed with `main JS 100.1 kB` after the FAQ answer grew;
the FAQ answer was shortened to the fourteen-host summary pointing to
`console/docs/hosts`, which restored the gate without changing any threshold.

## Browser check

Started the root Vite dev server on the chat preview port `3002` and opened the
preview URL in the browser tab. DOM inspection after lazy loading `#connect`
showed all new host labels (GitHub Copilot CLI, Goose, MCP Inspector, Claude
Desktop, Zed, Continue, Hermes Agent, Kiro), 17 buttons in the section, and the
gateway text with measured values `5` and `2,443 tokens`. FAQ accordion contained
`Which hosts work with it?`. No screenshot was taken.
