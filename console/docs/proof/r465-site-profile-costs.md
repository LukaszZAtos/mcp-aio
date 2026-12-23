# R465 — site profile picker with real tools/list cost numbers

Date: 23 December 2026. Branch: `main`, started from `6d1a14d6` after
`git pull --rebase origin main` (before starting and again before the commit).
Scope: site only. No console or MCP behaviour change, no version bump, no
publish, no tags, and no threshold or budget change.

## What changed and why the existing section was rebuilt

The site already had a lazy `#profiles` section that asked which profile to
choose, but it was driven by the older `MEASURED.manifest` tokenizer figures in
`src/facts.ts` (a different tokenizer and an older snapshot), not by the
generated profile cost report. Adding a second profile table would have put two
different answers on the same page. R465 therefore rebuilds that lazy section
in place around `src/profile-token-cost.generated.json`: same `#profiles` id,
same `table` / `mid` layout rhythm, same heading and `Container` shell, with all
six language copies updated. The section remains lazy-loaded through the
existing `deferred('profiles', ...)` entry in `Home.tsx`.

`src/sections/ProfileGuide.tsx` now:

- imports `src/profile-token-cost.generated.json` directly and sorts its seven
  rows by `estimatedTokens`; no cost figure is typed into the component;
- renders a compact table with profile, tools, estimated tokens and what each
  profile is for. On a phone the table becomes stacked rows (`sm:hidden`), with
  the tool count and estimated tokens in a wrapping flex row, so the main
  numbers never need sideways scrolling; on desktop the same seven rows render
  as a table (`hidden max-w-full sm:block`);
- marks the starting points with badges on the rows and two summary cards:
  `gateway` for a small always-on agent, and `coding` or `orchestrator` for
  code work;
- states in one line when `research`, `ops` or `full` is worth the cost:
  research for web, RAG and sources; ops for hosting, operations and
  governance; full only when one session needs every group;
- compares the smallest profile with `full` in a small bar chart using the
  shared `Bars` component (`src/components/charts/Bars.tsx`) and its Retro
  palette tokens (`--color-proof` for gateway, `--color-amber` for full). The
  chart prints both real values and the saving line is calculated from the two
  numbers at render time; no percentage is hardcoded or invented;
- carries the trade-off line and a source line with links to the generated
  report and the generated Markdown report.

## Source file and commit for the numbers

The published numbers come from:

- **Source file:** `src/profile-token-cost.generated.json` (repository root of
  the mcp-aio site/console tree)
- **Generated at:** `2026-12-23T00:52:52.339Z`, protocol `2026-07-28`
- **Generator:** `console/scripts/profile-token-cost.mts` (also refreshed by
  `console/scripts/agent-ux-bench.mts`) via
  `cd console && npx tsx scripts/profile-token-cost.mts --write`
- **Method in the report:** real `/mcp` `tools/list` on a local ephemeral
  server with a temporary home, every page of each profile, no external
  network; estimated tokens = `ceil(jsonChars / 4)`
- **Last commit touching the source file:**
  `5c065853d4a74115a94b30bec8fe89ca4ab3bb5a` (`5c065853`,
  `2026-12-23T02:13:34+00:00`, `feat(tools): reshape symbol_trace and code_impact
  for reference and impact hints`). The diff at that commit records the current
  `generatedAt` and the current `orchestrator` and `full` rows; `git
  merge-base --is-ancestor 5c065853 HEAD` returns 0 on the R465 base.
- `cd console && npm run verify:generated` re-measures the real `tools/list`
  and confirms the JSON and Markdown artifacts are fresh.

## Published numbers

All values are copied from the generated report; the test reads the JSON file
and compares every rendered row against it.

| Profile | Tools | JSON chars | Estimated tokens | Starting point |
| --- | ---: | ---: | ---: | --- |
| `gateway` | 5 | 9,080 | 2,270 | Start here: small always-on agent |
| `minimal` | 22 | 43,688 | 10,922 | |
| `coding` | 40 | 73,743 | 18,436 | Start here: code work |
| `orchestrator` | 62 | 136,413 | 34,104 | Start here: code work |
| `research` | 181 | 312,521 | 78,131 | Worth the cost for web, RAG and sources |
| `ops` | 229 | 395,465 | 98,867 | Worth the cost for hosting, operations and governance |
| `full` | 392 | 689,824 | 172,456 | Only when one session needs every group |

**Saving shown on the chart:** `gateway` 2,270 vs `full` 172,456 estimated
tokens. The difference is 170,186 fewer estimated tokens per `tools/list`;
172,456 ÷ 2,270 = 75.9718, shown as "about 76× less". Both figures are
calculated from the generated report at render time. No percentage is shown or
claimed.

## Trade-off check against the repository

The site says: a bigger profile puts more tool schemas in context on every
turn, and the `gateway` profile reaches the same permitted tools through
`tool_search`, `tool_describe` and `tool_dispatch`, at the cost of extra round
trips. This is supported by the code, with the wording kept to `gateway` rather
than every smaller profile:

- `console/agent-env-mcp-server/src/tools/env.ts`: the `gateway` group holds
  `tool_dispatch`, `code_mode_exec` and `tool_describe`; the `gateway` profile
  has `groups: ['gateway']` and `extraTools: ['tool_search', 'submit_feedback']`.
  The other small profiles (`minimal`, `coding`) do not have `tool_dispatch`,
  so the section does not claim they can dispatch every tool.
- `console/agent-env-mcp-server/src/runtime.ts`: `enableHiddenDispatch =
  !options?.allowedGroups || options.allowedGroups.includes('gateway')`; the
  dispatch catalogue is exposed with `getToolCatalog: () => dispatchCatalogRegistry`
  and `listDispatchableCatalog: () => dispatchCatalogRegistry`, and
  `isToolDispatchable: (tool) => handlerRegistry.has(tool)`; with hidden
  dispatch enabled, every registered tool is added to both catalogues even when
  only the gateway group is listed.
- `console/agent-env-mcp-server/src/tools/sources.ts`: `tool_search` searches
  the live catalogue returned by `extra?.getToolCatalog`, and
  `console/agent-env-mcp-server/src/tools/gateway.ts`: `tool_dispatch` resolves
  through `isToolDispatchable` and `listDispatchableCatalog`.
- `console/server.ts:2669` passes `enforcedProfile.dispatchCeilingGroups` as
  `dispatchableGroups`; without a token policy ceiling it is `undefined`, and a
  token ceiling still limits the same permitted tools. Approval and policy
  gates remain in force, which is why the copy says "same permitted tools".
- `console/docs/profile-token-cost.md` records the paid-before-first-question
  rule and the gateway downside: "it needs `tool_search` called first, so it
  costs one extra round trip per unfamiliar tool." `console/docs/tool-discovery.md`
  describes gateway discovery as finding and describing any tool without
  loading the full `tools/list` catalogue.

## Console cost view link

No link to the console cost view exists on the site today: `src/sections/Console.tsx`
links only the console documentation, `src/components/ConsoleGallery.tsx` renders
the health-and-cost screenshot tile without an `href`, and a search of `src`,
`index.html` and `scripts` finds no `health-cost`, `healthCost` or `/health-cost`
link. There was therefore no existing site link to repoint at `/health-cost`.
The new section does not add a broken link; its source line links to
`src/profile-token-cost.generated.json` and `console/docs/profile-token-cost.md`
on GitHub. (The console's own route is `?view=health-cost` per
`console/docs/proof/r461-console-health-cost-view.md`.)

## Six-language copy

All six languages carry the same `profileGuide` shape in their lazy copy files
(`src/i18n/copy/lazy-{en,pl,de,es,fr,uk}.ts`): English, Polish, German, Spanish,
French and Ukrainian titles, starting cards, seven `use` descriptions, table
labels, worth line, saving line, chart labels, trade-off line and source links.
The Polish `profileGuide` block is `\uXXXX` escape-only: 0 raw non-ASCII bytes
in the block. The component and test additions contain no Polish diacritics.

## Browser QA and screenshots

Built `dist/client` served by `vite preview`; Chromium headless shell through
`playwright-core`, reduced motion, English and Polish at desktop 1440×900 and
phone 390×844 with device scale factor 2; a separate 390 px audit covered all
six languages. The harness reveals only `#profiles` and the chart SVG (the
headless shell in this container crashes when all deferred sections load at
once); the section code, copy and layout are the built site's own.

Observed:

- desktop EN and PL: the seven-row table and the saving chart sit side by side
  (`sideBySide true`), all seven desktop rows are visible and the phone cards
  are hidden;
- phone EN and PL: seven stacked cards are visible, the desktop table is hidden,
  the saving chart is visible, and the page overflow is 0 px; all six languages
  at 390 px have 0 px page overflow, every card fits its box (`scrollWidth <= clientWidth`),
  and no card number needs sideways scrolling;
- every language shows three start badges (`gateway`, `coding`, `orchestrator`),
  the two start cards (`gateway`, `code`), all seven real tools and token values
  (gateway 2,270 and full 172,456), the saving figures 170,186 and 76, the
  gateway trade-off tools, and both source links;
- zero page errors in every capture and audit run;
- all four screenshots were opened and checked: localized headings, real
  numbers, chart bars, starting cards, trade-off and source line are readable.

| File | Language | Viewport | Section CSS size | PNG pixels | Bytes | SHA-256 |
| --- | --- | --- | --- | --- | ---: | --- |
| `r465-profile-costs-en-1440.png` | EN | 1440×900 | 1440×1928 | 2880×3858 | 552 131 | `5bd0d2e03d80c5f794bcb5d3848b80dfc935f0640eb076414399506c6a9fe55f` |
| `r465-profile-costs-en-390.png` | EN | 390×844 | 390×3091 | 780×6182 | 568 139 | `9556ea3248426c0cbf4c7a845d6e3969ca9671fabaf461d16cb8b24a3ebfa836` |
| `r465-profile-costs-pl-1440.png` | PL | 1440×900 | 1440×2051 | 2880×4104 | 641 018 | `bab73712386f5a0bdb08136a0d4d76537d9072346d87db93a9027454db85de08` |
| `r465-profile-costs-pl-390.png` | PL | 390×844 | 390×3216 | 780×6434 | 659 235 | `0f28ba983eee448c4f282333663dac83fb06586031ccaf818c8408cec8c45d1f` |

![Profile picker, English, desktop 1440](r465-profile-costs-en-1440.png)
![Profile picker, English, phone 390](r465-profile-costs-en-390.png)
![Profile picker, Polish, desktop 1440](r465-profile-costs-pl-1440.png)
![Profile picker, Polish, phone 390](r465-profile-costs-pl-390.png)

## Size before and after

Baseline is the R464 build on `6d1a14d6`; after is `npm run build` on this
change. Entry and `index.html` sizes use `stat -c%s` and `gzip -9 -c`; page sizes
are the `check-budget` lines.

| Measure | Before | After | Delta |
| --- | --- | --- | --- |
| Entry script raw | 287 915 B (`index-wHmbr1Gs.js`) | 287 934 B (`index-hHURxc5r.js`) | +19 B |
| Entry script gzip-9 | 90 814 B | 90 813 B | -1 B |
| `index.html` raw | 77 969 B | 77 996 B | +27 B |
| `check-budget` main JS | 88.9 kB of 100 kB | 88.9 kB of 100 kB | 0 kB |
| `check-budget` EN page | 104.8 kB of 120 kB | 104.8 kB of 120 kB | 0 kB |
| `check-budget` DE page | 115.6 kB of 155 kB | 115.6 kB of 155 kB | 0 kB |
| `check-budget` ES page | 115.5 kB of 155 kB | 115.5 kB of 155 kB | 0 kB |
| `check-budget` FR page | 115.7 kB of 155 kB | 115.7 kB of 155 kB | 0 kB |
| `check-budget` UK page | 117.4 kB of 155 kB | 117.4 kB of 155 kB | 0 kB |
| `check-budget` PL page | 116 kB of 155 kB | 116.1 kB of 155 kB | +0.1 kB |

The language chunks stay at DE 10.8 kB, ES 10.7 kB, FR 10.9 kB, UK 12.6 kB and
PL 11.3 kB gzip. The lazy ProfileGuide section chunk is 9 040 B raw / 2 158 B
gzip and is on-demand, not in the initial page; the shared on-demand Bars chart
chunk stays about 1 kB gzip. Entry gzip is 90 813 B, under the 102 400 B gzip
budget; `check-budget` prints `within budget`. Thresholds, budgets and image
sets are unchanged.

`src/build-id.ts` is updated to `70ee377437920385`; `src/product.ts` is restored
to its tracked value so no build timestamp is committed (version stays 0.1.75).

## Gates

All run on the final tree after the last source edit and proof write:

| Command | Result |
| --- | --- |
| `npm run build` (generated data, build-id check, screenshots check, Vite build, inline CSS, images, budget) | exit 0, `check-budget: within budget` |
| `npm run check:images` | exit 0, all image references present and checksummed |
| `npm run check:budget` | exit 0, `within budget` |
| `npm run check:facts` | exit 0, facts match 0.1.75, 397 tools in 53 groups, 20 hosts, 88 test suites, 7 client profiles |
| `cd agent-env-mcp-server && npm run verify:docs` | exit 0, links, anchors and numbers match the registry |
| `cd console && npm run verify:generated` | exit 0, all generated artifacts fresh including the profile token cost report |
| `cd console && npm run security:scan -- --check` | exit 0, report fresh, high=0, surface pins match |
| `cd console && npm run lint` | exit 0 |
| `npm run typecheck` | exit 0 |
| `cd console && npx tsx tests/site-start-data.test.ts` | exit 0, including the R465 profile cost checks |
