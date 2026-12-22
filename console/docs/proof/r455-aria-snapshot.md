# R455 / T180 accessibility snapshot mode — proof

Date: 2026-12-22. Repository: `mcp-aio`, branch `main`, console version `0.1.75`.
Round 40 task **T180 / R455** adds `mode: "aria"` to `browser_inspect`. It adds
no MCP tools and changes the `tools/list` bytes, snapshot and prefix hashes on
purpose. Memory, site copy, version, thresholds, budgets, publish steps and tags
are unchanged.

## 1. Deliverables

- `console/agent-env-mcp-server/src/browser/accessibility.ts`:
  - `ariaSnapshotExpression` page collector: walks visible DOM, skips
    `hidden`/`aria-hidden`/`inert` subtrees, derives roles and names, states,
    depth and assigns `@e1..@eN` through the existing `data-mcp-ref` attribute;
  - `finalizeAriaSnapshot` pure finalizer: applies `maxNodes` and `maxChars`,
    counts omitted nodes and writes an explicit truncation note.
- `console/agent-env-mcp-server/src/browser/cdp.ts`: new `inspectAria()` on
  `InteractiveBrowserManager`; the existing `inspect()` method is untouched.
- `console/agent-env-mcp-server/src/tools/browser.ts`: both `browser_inspect`
  registrations (base and extended browser mode) gain `mode` (`text` default or
  `aria`), `maxNodes` (1..400, default 200) and the updated description:
  pick aria for structured element refs without a vision model and without raw
  text; keep text mode when raw visible text or Markdown is needed. Aria mode
  honors `maxNodes`/`maxChars` and states any truncation.
- `console/tests/fixtures/r455-aria-fixture.html`: local fixture page used by
  the offline jsdom checks and the real Chromium run.
- `console/tests/browser-probe.test.ts`: offline checks (still one existing
  suite, 88 suites total): role/name/state/ref extraction, hidden subtree
  exclusion, selector scoping, ref attributes resolvable by the existing
  lookup, node cap, `maxChars`, combined caps and notes, default text response
  shape and aria/text tool routing.
- `console/docs/browser.md` and `console/docs/README.md`: document text mode,
  aria mode inputs/outputs, roles/states, refs, truncation and the honest
  DOM-derived tree limits.
- `console/CHANGELOG.md`: one entry under `Unreleased`.
- `console/docs/continuous-improvement-tasks.json`: T180 marked `landed` and
  round 40 `landed` raised from 3 to 4; older rows unchanged.
- Regenerated/refreshed artifacts:
  - `console/docs/proof-agent-ux/tools-snapshot.json` (384 tools; full
    `tools/list` prefix 659,970 bytes, 188,973 r50k tokens, estimate 134,531);
  - `src/profile-token-cost.generated.json` and
    `console/docs/profile-token-cost.md` (full: 384 tools, 659,954 chars,
    164,989 estimated tokens; gateway unchanged);
  - `console/scripts/context-cost-prefix-hashes.json`,
    `console/docs/context-cost-model.md`, `console/docs/tool-discovery.md`,
    `README.md` profile table and the `context-cost-check.mts` full-schema
    constant (full: 659,970 bytes, 188,973 tokens; gateway 5 / 2,554);
  - `console/docs/proof-agent-ux/eval.json`, `eval.md` and `tasks.json`
    (discovery full 134,531 schema / 134,543 average / 134,557 max tokens,
    ratio 59.29x; full task schema 188,973), plus
    `src/cost-data.ts`, `src/facts.ts`,
    `src/calculator-evidence.generated.ts` and
    `console/agent-env-mcp-server/src/lib/schema-tokens.generated.ts`;
  - `console/docs/capability-map.md`, `console/docs/host-schema-scan.md`,
    `console/docs/profile-token-cost.md`, `console/docs/self-setup.md`,
    `console/docs/hosts/README.md`, `src/tools-catalog.generated.json`,
    `src/build-id.ts` and `console/docs/proof-security/dependency-scan.md`;
  - pinned fixture digests in `console/tests/execution-security.test.ts`,
    `console/tests/site-calculator-data.test.ts` and
    `console/tests/site-start-data.test.ts` updated to the regenerated
    values.

## 2. Behaviour and limits

- **Default unchanged.** `mode` defaults to `text`; omitting `mode` calls the
  existing `inspect()` path and returns the same fields and shape. `maxChars`
  continues to cap `text` and `markdown`.
- **Aria response.** Adds `mode: "aria"`, `truncated`, `truncation` and
  `aria: { nodeCap, maxChars, totalNodes, returnedNodes, nodes }`. Each node
  has `ref` (`@eN` for actionable roles, `null` otherwise), `role`, `name`,
  `state` and `depth`.
- **Roles and names.** Explicit `role` plus implicit HTML semantics for
  landmarks, headings, links, buttons, fields, lists, tables, images, status
  and progress. Names use `aria-labelledby`, `aria-label`, labels, button/link
  text, alt text, `title`, `placeholder`, field name or heading/list text.
  States cover `disabled`, `checked`, `expanded`, `selected`, `pressed`,
  `required`, `readonly`, `focused` and heading `level`.
- **Refs.** Actionable nodes get `@e1..@eN` in tree order and the matching
  `data-mcp-ref` attribute on the DOM element. The existing click, type and
  select path resolves `document.querySelector('[data-mcp-ref="@eN"]')`; the
  real run below verifies both click and type with returned refs. Any later
  `browser_inspect` or action clears and reassigns refs, as text mode already
  does.
- **Caps and honest truncation.** `maxNodes` defaults to 200 and is bounded to
  400. `maxChars` defaults to 8000 and is bounded to 50000; the aria finalizer
  trims nodes until the serialized result fits. When a limit is hit the result
  sets `truncated: true`, `truncation.reason` (`node_cap`, `max_chars` or
  `node_cap_and_max_chars`), `omittedNodes` and a plain `note`; nothing is cut
  silently.
- **Honest limits.** This is a DOM-derived semantic tree, not Chromium's full
  internal accessibility-object tree (the CDP `Accessibility` domain is not
  used). Static paragraphs and non-semantic layout containers are omitted;
  names come from the documented heuristics; refs exist only on actionables.
  Raw visible text and full Markdown remain available in text mode.

## 3. Real run on the local fixture page

Method: a local HTTP server on `127.0.0.1` served
`console/tests/fixtures/r455-aria-fixture.html` to an `InteractiveBrowserManager`
session backed by Playwright's **Chromium Headless Shell 141.0.7390.37** (Linux,
local cache, loopback allowed for the fixture). The run called the same
`inspect()`, `inspectAria()`, `click()`, `type()` and `extract()` methods that
the MCP tools call. Token counts use `countTokens` from
`gpt-tokenizer/encoding/r50k_base` on the JSON response string.

### First aria snapshot and cost versus default text mode

Page title: `R455 accessibility fixture`. Real sample nodes returned:

| Role | Name | Ref | State | Depth |
| --- | --- | --- | --- | ---: |
| `heading` | Checkout accessibility fixture | `null` | `level: 1` | 1 |
| `link` | Cart | `@e1` | `disabled: false` | 2 |
| `link` | Help | `@e2` | `disabled: false` | 2 |
| `main` | Checkout | `null` | `{}` | 0 |
| `heading` | Delivery details | `null` | `level: 2` | 1 |
| `textbox` | Email address | `@e3` | `disabled: false, required: true, readonly: false` | 2 |
| `combobox` | Plan | `@e5` | `disabled: false, required: false` | 2 |
| `checkbox` | Accept the terms | `@e6` | `disabled: false, checked: false, required: false, readonly: false` | 2 |
| `button` | Save draft | `@e7` | `disabled: true` | 2 |
| `button` | Place order | `@e8` | `disabled: false` | 2 |
| `tab` | Overview | `@e10` | `disabled: false, selected: true` | 2 |

The hidden and `aria-hidden="true"` buttons are absent. Node count: **23 total,
23 returned** under the default `maxNodes: 200`; no truncation.

| Mode | Response chars | Estimated r50k tokens | Notes |
| --- | ---: | ---: | --- |
| Default text mode | 5,042 | 1,514 | `textChars: 721`, `markdownChars: 792`, 11 interactive elements |
| Aria snapshot mode | 2,364 | 704 | 23 nodes, no truncation |

Aria mode used 2,678 fewer characters (53.1%) and 810 fewer tokens (53.5%) on
this fixture than the default text-mode response.

### Refs are usable by the existing click and type path

- Click with the returned `button` ref `@e8` (`Place order`):
  `clicked: true` through the existing `browser_click` manager path.
- Re-inspect in aria mode gave the email field ref `@e3`; type into `@e3`
  (`Email address`) with `buyer@example.test`: `typed: true` through the
  existing `browser_type` manager path. A forms extract then returned
  `emailValueAfterType: "buyer@example.test"`.

So refs returned by aria mode work with the existing click/type path today; no
claim is borrowed from another engine.

### Truncation runs

| Limits | Returned / total | Response chars | Tokens | Reason | Note |
| --- | ---: | ---: | ---: | --- | --- |
| `maxNodes: 6`, `maxChars: 8000` | 6 / 23 | 953 | 299 | `node_cap` | `Truncated: node cap of 6 reached; 17 of 23 accessibility nodes omitted (6 returned).` |
| `maxNodes: 200`, `maxChars: 1200` | 8 / 23 | 1,122 | 346 | `max_chars` | `Truncated: maxChars limit of 1200 reached; 15 of 23 accessibility nodes omitted (8 returned).` |
| `maxNodes: 5`, `maxChars: 900` | 5 / 23 | 886 | 278 | `node_cap` | `Truncated: node cap of 5 reached; 18 of 23 accessibility nodes omitted (5 returned).` |

The combined-limit reason (`node_cap_and_max_chars`) is covered by the offline
finalizer test; in the third real run the 5-node result already fit under 900
characters, so only the node cap applied. Every cap run is explicit:
`truncated: true` and a non-null note.

## 4. Gate results

| Check | Command | Observed result |
| --- | --- | --- |
| Browser accessibility test | `cd console && npx tsx tests/browser-probe.test.ts` | exit 0; `PASS browser diagnostics: probe, redaction, vitals analysis, network pagination, aria snapshot, tool registration and artifact spill` |
| Execution security test | `cd console && npx tsx tests/execution-security.test.ts` | exit 0; `ALL EXECUTION SECURITY TESTS PASSED` (pinned prefix-hash-file digest updated) |
| Site calculator data test | `cd console && npx tsx tests/site-calculator-data.test.ts` | exit 0; `site calculator data tests passed: 7 profiles match evidence...` |
| Site start data test | `cd console && npx tsx tests/site-start-data.test.ts` | exit 0; `site start data tests passed...` |
| Full tests | `cd console && npm test` | exit 0; the full npm test chain passed, including the four targeted tests above |
| Lint / typecheck | `cd console && npm run lint` | exit 0 |
| Docs contract | `cd agent-env-mcp-server && npm run verify:docs` | exit 0; 29 files, 171 links, 59 anchors, 27 numbers, 88/88 documented tools, 384 tools in 52 groups |
| Facts | `cd mcp-aio && MCP_AIO_DIR=. node scripts/check-facts.mjs` | exit 0; 0.1.75, 384 tools in 52 groups, 20 hosts, 88 test suites, 7 client profiles |
| Generated artifacts | `cd console && npm run verify:generated` | exit 0; `PASS verify:generated: 17/17 artifacts fresh` |
| Security scan | `cd console && npm run security:scan` | exit 0; `high=0 medium=114 files=399 packages=391 poisoningTools=384 poisoningSkills=7 poisoningBridge=0 poisoningBlocking=0 poisoningWarnings=0 surfacePin=match surfaceManifest=match` |
| Surface pin | `cd console && npm run surface:pin` | exit 0; `tools=384 skills=7 ... blocking=0 warnings=0` |
| Whitespace | `cd mcp-aio && git diff --check` | exit 0 (no output) |

Manual spot checks on the changed path:

- `npx tsx tests/browser-probe.test.ts` covers the aria collector, hidden
  subtree exclusion, selector scoping, existing `data-mcp-ref` lookup, caps
  and truncation notes, the default text response shape and aria/text tool
  routing entirely offline.
- `npx tsx scripts/context-cost-check.mts --live --write-hashes` reported all
  7 profiles byte-identical across repeat calls and restart; gateway stays at
  five entries / 2,554 r50k tokens, and full is 384 tools / 188,973 r50k
  tokens.
- `npm run security:scan` reports `high=0` and matching surface pin/manifest.

Generated-file note: after rebasing onto R451/T176, `tasks.json` full-profile
schema tokens and per-step/task input and total token fields were shifted by a
script for the combined +187 token schema delta from the committed pre-R451
baseline (188,786 -> 188,973; +55 from R451 and +132 from R455), then
`MCP_AIO_DIR=. node scripts/check-facts.mjs --write` regenerated the site cost,
facts and calculator evidence files. The unrelated `npm run eval:task-cost`
evaluator currently fails on cross-profile memory dedupe in this sandbox, so
its `tasks.md` was left at the committed pre-run values; no browser_inspect
code was involved in that failure.

## 5. What the website should say

**What the website should say:** "`browser_inspect` now has an optional
`mode: \"aria\"` accessibility snapshot: each actionable node carries role,
name, state and a stable `@eN` ref that works with `browser_click` and
`browser_type`, with a 200-node default cap (max 400) and `maxChars` limit that
always reports truncation; the default text mode is unchanged. It is a
DOM-derived semantic tree, not Chromium's full accessibility tree, and on the
local fixture it used 704 tokens against 1,514 for text mode."

## 6. Scope and owner decisions

- No new MCP tool; 384 tools in 52 groups, 7 profiles, 20 hosts, 88 test suites
  and version 0.1.75 stay unchanged. No memory, site copy, threshold, budget,
  publish step or tag change.
- `tools/list` changed by the updated `browser_inspect` description and schema;
  the tools snapshot, profile token cost, prefix hashes, surface pin/manifest
  and generated checks in the gate table were regenerated by their scripts, not
  hand-edited.
- **Owner decision:** publish the website wording above in the site chat; this
  chat does not hand-edit site copy.
