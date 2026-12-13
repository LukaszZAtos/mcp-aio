# i18n proof — 0.1.34

What was measured, with which numbers, and what is still open.

## 1. Catalogs and the guard

```
I18N keys pl=242 en=242 missing_en=0 missing_pl=0
I18N source files=88 with_polish=70 polish_letters=10196 backlog=10196 grew=0
I18N SOURCE SCAN PASSED
```

`npm test` prints, from suite 83:

```
ok   i18n: 242 keys in both catalogs, 0 gaps, 0 dead keys, 0 Polish words in English
ok   i18n: Polish left in 70 of 88 source files, 10196 letters (backlog 10196)
ALL 83 ALL-IN-ONE MCP PLATFORM TEST SUITES PASSED
```

- 242 keys in `pl.ts`, 242 in `en.ts`, 0 keys on one side only.
- 0 English values that still carry a Polish letter.
- 0 dead keys, 0 `t()` calls naming a key the catalog does not have.
- Plural forms picked by `Intl.PluralRules`: Polish `1 wstrzymane` / `5 wstrzymanych`,
  English `5 paused`; both catalogs keep `one`, `few`, `many`, `other`.
- Numbers by `Intl` with the language's own separators: `12,345.5` (en-GB) and
  `12 345,5` (pl-PL).
- 10 196 Polish letters still sit in 70 files of `src`, which is the recorded
  backlog; no file may take on more.

The command is `npx tsx scripts/lang-audit.mts --source`, and the same numbers come
out of `scripts/lang-audit.mts` against a live server.

## 2. Live walk, English selected

The console ran on `AGENT_ENV_HOME=/tmp/b5-live`, port 3000, behind the chat
preview URL. The language was switched with the PL/EN pair on the login screen,
then with `Settings → Language`.

- The switch changes the screen with no reload: after the click,
  `document.documentElement.lang` is `en`, `document.title` is
  `MCP-AIO — AI Agent Workspace and Evolution`, and the same React instance keeps
  rendering (the session stays open).
- The saved choice survives a hard reload: the login screen comes back in English
  before React mounts, because `public/theme-boot.js` reads `console.lang` first.
- Login screen: PL and EN pairs, every word from the catalog (see
  `login-en-1440.png`).
- Settings: `SETTINGS`, `LANGUAGE`, `THEME`, ten radios (two languages, eight
  themes), all English, at 1440 px and at 375 px, no horizontal scroll
  (`settings-en-1440.png`, `settings-en-375.png`).
- All 38 routes were opened in English at 1440 px and at 375 px:
  `document.documentElement.scrollWidth <= window.innerWidth` on every one, zero
  horizontal overflow, so the longer English labels still fit.

Screenshots of the eight most important routes, plus the modal and the login
screen, are in this folder. `overview-pl-1440.png` and `overview-en-1440.png` are
the same screen in the two languages at 1440 px; `overview-en-375.png` is the
narrow English view.

## 3. What is still open — the honest part

**The route views are not migrated.** With English selected, the shell is English
(navigation, header, footer, settings, login, toasts, state-sync panel) and the
body of a view still renders its own Polish text. Measured on the live console in
English, Polish letters inside `<main>` per route:

| Route | Polish letters | Overflow 1440 | Overflow 375 |
| --- | ---: | --- | --- |
| Overview | 129 | none | none |
| Product metrics | 50 | none | none |
| Audit and the 10 Pillars | 99 | none | none |
| Agent Setup Assistant | 61 | none | none |
| Agent Control Center | 0 | none | none |
| AI providers | 43 | none | none |
| Workflows and RAG | 57 | none | none |
| Prompts and processes | 4 | none | none |
| MCP catalog and bridge | 33 | none | none |
| MCP server fleet | 204 | none | none |
| Arena and Runner | 78 | none | none |
| Agent brainstorming | 104 | none | none |
| Coordination and shared environment | 158 | none | none |
| Project orchestrator | 105 | none | none |
| Agent collaboration | 42 | none | none |
| Agent interaction log | 56 | none | none |
| Arena schedule | 22 | none | none |
| Timeline debugger | 23 | none | none |
| Batch Runner | 20 | none | none |
| Approval gate | 71 | none | none |
| Secure sandboxes | 42 | none | none |
| Git and repository | 0 | none | none |
| SQLite database | 12 | none | none |
| Automations and CDP | 12 | none | none |
| Skills and evaluations | 59 | none | none |
| Team skill matrix | 60 | none | none |
| Training sessions | 24 | none | none |
| Heat map (D3) | 63 | none | none |
| Health dashboard | 81 | none | none |
| Reflection and traces | 17 | none | none |
| Memory graph | 37 | none | none |
| Memory Fusion (D3) | 87 | none | none |
| Workspace and tasks | 25 | none | none |
| Cloudflare Pages | 26 | none | none |
| Access and secrets | 54 | none | none |
| Optimization journal | 44 | none | none |
| AI cost attribution | 161 | none | none |
| Knowledge vault | 49 | none | none |

Two routes already read as English end to end (Agent Control Center, Git and
repository) because their content is data, not labels. The other 36 need their
strings moved into the catalog.

Two more gaps that belong to the same follow-up:

- Text the **server** writes is still Polish: generated reports, tool result
  messages, seeded demo content. The console renders it as data. It needs
  either a language field on the request or an English renderer on the server.
- `docs/i18n-backlog.json` is the work list. Each migrated view lowers its
  number in the same commit; suite 83 refuses to let a number grow.

## Batch 1 - six views, 0.1.35

Measured on the live instance with **English** selected, in a 1440 px browser
and again at 375 px:

| Route | Polish letters on screen | Horizontal overflow |
| ----- | ------------------------ | ------------------- |
| Product metrics | 2 server notes (not UI strings) | none (1430 of 1440) |
| Git and repository | 0 | none (1430 of 1440) |
| SQLite database | 0 | none (1440 of 1440) |
| Prompts and processes | 0 | none (1430 of 1440) |
| Arena schedule | 0 | none (1440 of 1440) |
| Cloudflare Pages | 0 | none (1440 of 1440) |

At 375 px the same six routes report no overflow and no Polish text.

Scan of the source tree in the same build:

```
I18N keys pl=527 en=527 missing 0
I18N dead keys=0
I18N polish_words_in_english=0
I18N backlog=9785 letters in 64 of 88 files
```

The two remaining Polish lines on Product metrics are produced by the MCP
server (`metric.note` in the metrics payload, e.g. "Brak zadania z outcome:
success."), not by `console/src`. They are tracked as the server-side part of
the translation, below.

Screenshots: `product-metrics-en-1440.png`, `git-en-1440.png`,
`sqlite-en-1440.png`, `prompts-en-1440.png`, `arena-schedule-en-1440.png`,
`cloudflare-en-1440.png`, `sqlite-en-375.png`.

## Batch 2 - agent coordination hub, 0.1.36

Source scan in the committed build:

```
I18N keys pl=866 en=866 missing 0
I18N dead keys=0
I18N polish_words_in_english=0
I18N backlog=9097 letters in 63 of 88 files
I18N polish_letters_in_AgentCoordinationHubView=0
```

The route itself could not be walked in this session: the preview host answered
"This preview is private" for the automated browser and loopback navigation was
blocked by policy. The English for the hub is therefore committed but not yet
seen on screen, and the screenshots for batch 2 are still to be taken.

## Batch 3 - Dojo run arena and the render harness, 0.1.37

The preview host still answered "This preview is private" for the automated
browser, and navigation to loopback is blocked by policy in this sandbox. The
screen check now runs as `scripts/i18n-render.mts`: a jsdom DOM with the
language set to English, the real route component rendered into it against a
running console on `127.0.0.1:3002`, the API calls proxied through the same
login the browser uses. It writes what a reader would see into
`render-<route>-en-<width>.txt`, plus one file for an open modal.

Measured in this build:

```
I18N keys pl=1283 en=1283 missing 0
I18N dead keys=0
I18N polish_words_in_english=0
I18N backlog=8340 letters in 61 of 88 files
I18N polish_letters_in_DojoRunsView=0
I18N polish_letters_in_SessionReportExportModal=0
```

Rendered text dumps (English selected, `lang=en`, console on port 3002):

| Dump | Route | Width | Nodes | Polish letters | Polish lines | Polish words |
| --- | --- | --- | --- | --- | --- | --- |
| `render-dojo-runs-en-1440.txt` | Dojo runs | 1440 | 200 | 0 | 0 | 0 |
| `render-dojo-runs-en-375.txt` | Dojo runs | 375 | 200 | 0 | 0 | 0 |
| `render-coordination-hub-en-1440.txt` | Coordination hub | 1440 | 337 | 0 | 0 | 0 |
| `render-coordination-hub-en-375.txt` | Coordination hub | 375 | 337 | 0 | 0 | 0 |
| `render-product-metrics-en-1440.txt` | Product metrics | 1440 | 284 | 0 | 0 | 0 |
| `render-product-metrics-en-375.txt` | Product metrics | 375 | 284 | 0 | 0 | 0 |
| `render-dojo-runs-modal-en-1440.txt` | Dojo runs, export modal | 1440 | 1 dialog | 0 | - | 0 |

The modal dump is the one that found new work in this batch: the session export
modal was Polish end to end, so it is migrated too (40 keys).

The Product metrics dump also confirmed the server fix: the notes now read
"No task with outcome: success.", "No task with both a success and a receipt; the
-20% target needs a baseline." and "benchmark 3.9 (observation outside MCP)",
because `console/agent-env-mcp-server/src/product/metrics.ts` takes a language and the console sends
`Accept-Language`.

What this proof does not cover: jsdom has no layout engine, so these dumps show
text and node counts, not pixel width. Horizontal overflow at 375 px is still
unverified for every batch; it needs a real browser. No screenshot exists for
batch 2 or 3 for the same reason.

## Batch 4 - the four biggest routes, 0.1.38

Same harness, same rules: `npx tsx scripts/i18n-render.mts` with the console on
`127.0.0.1:3003`, language English. Measured in this build:

```
I18N keys pl=2064 en=2064 missing 0
I18N dead keys=0
I18N polish_words_in_english=0
I18N backlog=6670 letters in 52 of 88 files
```

| Dump | Route | Width | Nodes | Polish letters | Polish lines | Polish words |
| --- | --- | --- | --- | --- | --- | --- |
| `render-project-orchestrator-en-1440.txt` | Project orchestrator | 1440 | 128 | 0 | 0 | 0 |
| `render-project-orchestrator-en-375.txt` | Project orchestrator | 375 | 128 | 0 | 0 | 0 |
| `render-cost-attribution-en-1440.txt` | Cost attribution | 1440 | 447 | 0 | 0 | 0 |
| `render-cost-attribution-en-375.txt` | Cost attribution | 375 | 447 | 0 | 0 | 0 |
| `render-knowledge-vault-en-1440.txt` | Knowledge vault | 1440 | 122 | 0 | 0 | 0 |
| `render-knowledge-vault-en-375.txt` | Knowledge vault | 375 | 122 | 0 | 0 | 0 |
| `render-batch-runner-en-1440.txt` | Batch runner | 1440 | 104 | 0 | 0 | 0 |
| `render-batch-runner-en-375.txt` | Batch runner | 375 | 104 | 0 | 0 | 0 |
| `render-mcp-fleet-en-1440.txt` | MCP fleet overview | 1440 | 823 | 0 | 0 | 0 |
| `render-mcp-fleet-en-375.txt` | MCP fleet overview | 375 | 823 | 0 | 0 | 0 |
| `render-mcp-fleet-modal-en-1440.txt` | MCP fleet, audit export dialog | 1440 | 1 dialog | 0 | - | 0 |

The Polish-word counter matters as much as the letter counter: several leftovers in
this batch had no diacritics ("Serwer MCP", "Szablony startowe", "Konsensus 1.
rundy"), so the letter count alone reported zero while Polish text was still on
screen.

Attempt at a layout-capable check, this turn: the Playwright chromium download
succeeded (`chromium_headless_shell-1148`), but the binary cannot start here —
`error while loading shared libraries: libglib-2.0.so.0`. Installing the system
packages needs root and is outside this session, so overflow is still not measured.

Defensive change instead: `src/index.css` now sets `overflow-wrap: break-word` on
the body, and every wide table on these routes already sits in an
`overflow-x-auto` container, so a long English label wraps or scrolls sideways
inside its own box rather than pushing the page wider.

## Batch 5 - approvals, value booster, catalogue bridge, workspace tasks, 0.1.40

Same harness, same rules: `npx tsx scripts/i18n-render.mts` with the console on
`127.0.0.1:3007`, language English. Measured in this build:

```
I18N keys pl=2694 en=2694 missing 0
I18N dead keys=0
I18N polish_words_in_english=0
I18N backlog=5347 letters in 47 of 89 files
```

Every dump below reads 0 / 0 / 0, the approvals pair included. The server half
made that possible: the compliance report and the policy rules now answer in the
language of the request.

| Dump | Route | Width | Nodes | Polish letters | Polish lines | Polish words |
| --- | --- | --- | --- | --- | --- | --- |
| `render-approvals-en-1440.txt` | Approvals and policies | 1440 | 324 | 0 | 0 | 0 |
| `render-approvals-en-375.txt` | Approvals and policies | 375 | 324 | 0 | 0 | 0 |
| `render-value-booster-en-1440.txt` | MCP value booster | 1440 | 184 | 0 | 0 | 0 |
| `render-value-booster-en-375.txt` | MCP value booster | 375 | 184 | 0 | 0 | 0 |
| `render-catalog-bridge-en-1440.txt` | Catalogue and bridge | 1440 | 61 | 0 | 0 | 0 |
| `render-catalog-bridge-en-375.txt` | Catalogue and bridge | 375 | 61 | 0 | 0 | 0 |
| `render-workspace-tasks-en-1440.txt` | Workspace tasks | 1440 | 102 | 0 | 0 | 0 |
| `render-workspace-tasks-en-375.txt` | Workspace tasks | 375 | 102 | 0 | 0 | 0 |
| `render-fleet-modal-en-1440.txt` | MCP fleet, export dialog open | 1440 | 823 | 0 | 0 | 0 |

### Server text under `lang=en`

The two compliance findings on the approvals screen are seeded demo records from
`console/agent-env-mcp-server/src/store/compliance-brainstorming.ts` and
`console/agent-env-mcp-server/src/store/policies.ts`. The seeds keep their Polish text for
the Polish product. The console API asks for the language of the request and
`console/agent-env-mcp-server/src/lib/seed-lang.ts` swaps the seeded human text for
English. Measured with `curl` against the running console:

```
GET /api/dojo/compliance-auditor?lang=en  -> "Excessive \"Lethal Trifecta\" permissions in the backend-core agent workstream"
GET /api/dojo/compliance-auditor          -> "Nadmierne uprawnienia \"Lethal Trifecta\" w strumieniu roboczym agenta backend-core"
GET /api/policies (Accept-Language: en-GB) -> "... (a re-pin) needs the operator to agree."
```

`console/src/server/ai-engine.ts` follows the same pattern with
`console/src/server/i18n-server.ts`: every message is a catalog key, `startRun` takes the
request language, and the run keeps it for the steps, the tool titles, the
snapshot label, the eval evidence and the reflection report. `?lang=en` gives
English and no language gives Polish. This part is proved by the catalog parity
and the typecheck, not by a live run: a real Dojo run needs a model provider key,
and this environment has none.

Widths are measured now: `scripts/i18n-widths.mts` runs in the `Console widths`
job on a machine with Chromium and its libraries, and writes
`docs/proof-i18n/widths.md`. See "Widths, measured in Chromium" below.

## Batch 6 - the demo workspace seed, 0.1.41

The batch runs against a fresh demo home, so the seeded rows are on screen:

```
AGENT_ENV_HOME=/tmp/b7-demo AGENT_ENV_DEMO=1 AGENT_ENV_UI_TOKEN=b7-token PORT=3008 npm run dev
I18N_RENDER_BASE=http://127.0.0.1:3008 I18N_RENDER_TOKEN=b7-token npx tsx scripts/i18n-render.mts
```

Measured in this build:

```
I18N keys pl=2696 en=2696 missing 0
I18N dead keys=0
I18N polish_words_in_english=0
I18N backlog=5155 letters in 46 of 89 files
```

Every dump under `docs/proof-i18n/` reads 0 polish letters, 0 polish lines and
0 polish words, and the body is English. The workspace tasks dump shows the two
seeded tasks and the handover in English, and the approvals dump shows the seeded
compliance finding in English.

The seed half, measured with `curl` on the same demo home:

```
GET /api/skills                                       -> "Zasady uruchamiania testów ..."
GET /api/skills?lang=en                               -> "Rules for running tests ..."
GET /api/tasks?lang=en                                -> "Set up an external MCP client ..."
GET /api/memory?lang=en                               -> English note body
GET /api/reflections?lang=en                          -> English report
GET /api/evals?lang=en                                -> English suite
```

Widths for these routes are in `docs/proof-i18n/widths.md`, measured in Chromium
by `scripts/i18n-widths.mts`.

## Batch 6, part 2 - the four largest views, 0.1.42

`D3FactSkillGraph`, `DojoMultimodalAndDriftPanel`, `EphemeralMemorySweeperPanel`
and `AgentProfiler` now read the catalog. The harness renders each one from the
real component in English, next to the routes that already had dumps:

```
I18N_RENDER_BASE=http://127.0.0.1:3012 I18N_RENDER_TOKEN=b7-token npx tsx scripts/i18n-render.mts
```

```
I18N keys pl=3022 en=3022 missing 0
I18N dead keys=0
I18N polish_words_in_english=0
I18N backlog=4449 letters in 42 of 89 files
```

New dumps: `render-d3-graph-en-1440/375.txt`, `render-dojo-drift-en-1440/375.txt`,
`render-sweeper-en-1440/375.txt`, `render-profiler-en-1440/375.txt`. Every dump
reads 0 polish letters / 0 polish lines / 0 polish words with an English body.

The three `*-modal-en-1440.txt` dumps keep an older header that has no
`polish lines` field; their letters and words are 0 and the dialog text is
English. That is a header difference, not Polish text.

One limit stays: the demo seeds keep their Polish in the seed layer; the console
API translates them for an English request, and the dumps above ran with `lang=en`.
The 375 px layout is measured in Chromium now - see "Widths, measured in Chromium"
below.

## Widths, measured in Chromium, 0.1.43

`console/scripts/i18n-widths.mts` boots the built console on a free port with an
`AGENT_ENV_HOME` outside the repository, signs in with the UI token, and walks all
38 navigation sections at 375, 768, 1440 and 2560 pixels in English and Polish in a
real Chromium. Per case it records
`document.documentElement.scrollWidth - window.innerWidth`, the widest element that
crosses the right edge (with a CSS path), the Polish letters and Polish-only words
still visible in English, and a screenshot.

```
38 routes x 4 widths x 2 languages = 304 cases
overflow over 0 px: 0
Polish in English: 5840 letters summed over the four widths on 31 routes (a fresh demo home moves this by a few letters)
                   (7 routes read clean: product, agents, mcp-catalog, dojo-scheduler,
                    database, workspace, cloudflare)
screenshots: docs/proof-i18n/shots/<route>-<lang>-<width>.png (304 files)
```

The full table - route, width, language, overflow and the culprit - is
[`widths.md`](widths.md). The screenshots upload as the `console-widths-shots`
artifact of the `Console widths` CI job. The script runs with:

```
npx tsx scripts/i18n-widths.mts                    # every route, width and language
npx tsx scripts/i18n-widths.mts --widths=375 --langs=en
npx tsx scripts/i18n-widths.mts --update-budget    # record today's Polish numbers
```

`widths-budget.json` records the measured Polish total and the routes that read
clean. The step fails when any case overflows, when a clean route shows Polish
again, or when the Polish total grows. The Polish that the table still shows is
the 4 449 letters of `docs/i18n-backlog.json` that are in views this migration has
not reached yet, plus the filter labels of `DojoRunsView` and the blackboard line
of `AgentCoordinationHubView`.

Fixes this measurement forced:

- `src/index.css`: `overflow-wrap: anywhere` on the body instead of `break-word`,
  because `break-word` did not lower the min-content width of a flex child, and
  `button { max-width: 100% }` so a long label wraps inside its toolbar.
- `src/views/WorkflowsRagView.tsx`: the two action-button rows wrap and may
  shrink.
- The demo console now serves the VT323 font from `public/fonts`. A Google Fonts
  request failed in the measurement container, and a font that does not load
  renders text with a zero height, which would have made the numbers meaningless.
