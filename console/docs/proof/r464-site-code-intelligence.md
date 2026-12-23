# R464 — site code-intelligence section with real symbol_trace and code_impact output

Date: 23 December 2026. Branch: `main`, started from `94f04514` after
`git pull --rebase origin main`. Scope: site only. No console or MCP source or
behaviour change, no version bump, no publish, no tags, and no threshold or
budget change.

## What changed

- New lazy section `#code-intelligence`, placed after `#trust-checks` and before
  `#whats-new` in the page narrative. `src/sections/CodeIntelligence.tsx` uses
  the existing `band-panel rhythm-tall` section shell, `Container`,
  `SectionHeading`, the same rounded `card` surfaces as the other duo sections
  and the site's existing terminal block colours (`bg-page`, `ring-line`,
  monospace type, amber input line, soft output text). On desktop it is a
  two-column `duo` layout (examples left, read-only facts, limits and sources
  right); on a phone it stacks into one column. The two long output blocks use
  `whitespace-pre-wrap break-words` so the JSON wraps inside the card instead of
  widening the page.
- `src/code-intelligence-data.ts` holds the repository-backed data: tool names,
  `files` group, `orchestrator` and `full` profiles, doc and proof paths, the
  two real inputs, and shortened excerpts of the real outputs. The source lines
  were checked against this checkout:
  - `console/agent-env-mcp-server/src/lib/code-health.ts:417` defines
    `export async function analyzeCodeHealth(`;
  - `console/agent-env-mcp-server/src/tools/symbols.ts:10` imports
    `analyzeCodeHealth,`;
  - `console/agent-env-mcp-server/src/tools/symbols.ts:326` defines
    `registerSymbolTools`;
  - `console/agent-env-mcp-server/src/tools/symbols.ts:640` calls
    `const data = await analyzeCodeHealth(`.
- Each example card shows the tool name, a `Real run · shortened` badge, the
  plain question it answers, the input command, the shortened output with a
  `CopyButton`, and a one-line summary of that run. Both output blocks are
  copyable and the button copies the exact shortened text shown.
- New copy files `src/i18n/copy/code-intelligence-{en,pl,de,es,fr,uk}.ts` are
  wired into `src/i18n/copy/lazy-{en,pl,de,es,fr,uk}.ts` as
  `codeIntelligence`. The new Polish file uses `\uXXXX` escapes for every
  non-ASCII character (including the middle dot) and has zero raw non-ASCII
  bytes. The new en/de/es/fr/uk copy files and the other lazy edits contain no
  Polish-only diacritics where they should not.
- The section states the requested facts plainly:
  - `symbol_trace`: where a symbol is defined, imported and called, with file,
    line and kind;
  - `code_impact`: which files depend on a symbol or a changed file, ranked
    with a reason for each hit;
  - limits, one short line each: a hit is a hint, not proof; dynamic imports
    and string-built paths are not seen; the result says when it is partial
    with `partial: true` and a warning;
  - both tools are read-only, need no setup, sit in the `files` group, and come
    in the standard `orchestrator` and `full` profiles an agent already uses.

## Real run and the example data

The server bundle was rebuilt from this tree with `cd console && npm run
build:server` (build output only; `console/dist-server` is ignored). The real
stdio server was then called over JSON-RPC with protocol `2025-06-18`:

```sh
AGENT_ENV_WORKSPACE_DIR=<repository root> node console/dist-server/stdio.mjs --profile full
# id 2: symbol_trace {"symbol":"analyzeCodeHealth","path":"console/agent-env-mcp-server/src","maxResults":5}
# id 3: code_impact  {"symbol":"analyzeCodeHealth","maxResults":5}
```

Both responses were JSON-RPC `result` values with no `isError`. The canonical
record remains `console/docs/proof/r472-symbol-trace-code-impact.md`; the rerun
on this tree reproduced the same hits and the same first-ranked file, with
`filesScanned` 414 for `code_impact` on this slightly grown tree (R472 recorded
413) and 295 for `symbol_trace`.

| Call | Observed result used on the site |
| --- | --- |
| `symbol_trace` | `295` files scanned; three hits: definition at `console/agent-env-mcp-server/src/lib/code-health.ts:417` (`symbolKind: function`), import at `console/agent-env-mcp-server/src/tools/symbols.ts:10`, reference at `…/tools/symbols.ts:640`; `"partial": true` with the skipped oversized-file warning; message says the result is partial. |
| `code_impact` | target `analyzeCodeHealth` at `code-health.ts:417-419`; `414` files scanned; rank 1 hit in `console/agent-env-mcp-server/src/tools/symbols.ts`, `"reason": "direct_import"`, `"score": 50`, `"confidence": "high"`, dependent symbol `registerSymbolTools` at line 326; `"partial": true`, `"truncated": true`, message says the result is partial. |

The site blocks are shortened excerpts of those exact response texts: every
shown key and value is verbatim from the real response; omitted fields are
marked by the `...` line and the `Real run · shortened` badge. The full response
texts are in the R472 proof linked from the section's Source card and in the
R464 run log. No token, secret or invented output appears in the section.

## Drift coverage

The existing `console/tests/site-start-data.test.ts` suite adds R464 checks:

- tool names, `files` group, and `orchestrator`/`full` profiles match
  `src/catalog-data.ts`, and both tools are marked read-only there;
- the doc and R472 proof files exist; the R472 proof backs the `295` scanned
  files, `score 50`, `direct_import`, and the symbol lines; the test reads
  `code-health.ts` and `symbols.ts` and checks lines 417, 10, 326 and 640, plus
  the two exact input commands;
- the shortened outputs contain the real definition/import/reference hit kinds,
  `partial: true`, the `direct_import` rank 1 hit, score 50, dependent symbol,
  `truncated: true`, and a `...` shortened marker;
- all six copy files exist, carry every required message key, and are wired
  into their lazy language file; the Polish file is escape-only and the other
  files contain no Polish-only diacritics; English copy contains the read-only,
  no-setup, hint, dynamic-import, string-built-path and partial statements;
- `CodeIntelligence.tsx` has the section marker, heading, two copy buttons,
  region/tabindex/aria markers, wrapping output styles, profile chips, note,
  limits and source links; `layouts.ts` and `Home.tsx` carry the new lazy
  section and its `duo` / `tall` spec.

## Browser QA and screenshots

Built `dist/client` served by `vite preview`; Chromium headless shell through
`playwright-core`, English and Polish, desktop 1440×900 and phone 390×844 at
device scale factor 2; a separate 390 px audit covered all six languages. The
capture harness revealed only `#code-intelligence` (the headless shell in this
container crashes when all deferred sections load at once); the section code,
copy and layout are the built site's own.

Observed:

- two example cards and two copy buttons render in every language; each card
  has the localized `Real run` badge, three limits, and the `orchestrator` and
  `full` profile chips;
- desktop puts examples and side cards side by side; phone stacks the side
  cards below the examples;
- all six languages at 390 px: document overflow 0 px, output blocks do not
  scroll sideways (they wrap inside the card), zero page errors;
- clicking either copy button changes the label to the localized copied text
  (`Copied`, `Skopiowano`, `Kopiert`, `Copiado`, `Copié`, `Скопійовано`) and
  the clipboard contains the expected `symbol_trace` definition line or
  `code_impact` direct-import/score text;
- all four screenshots were opened and checked: real localized chooser-style
  section, real output text, no fake content.

| File | Language | Viewport | Section CSS size | PNG pixels | Bytes | SHA-256 |
| --- | --- | --- | --- | --- | ---: | --- |
| `r464-code-intelligence-en-1440.png` | EN | 1440×900 | 1440×3533 | 2880×7068 | 749 889 | `8caf2ed408be65db5368de398685e98dc73bf43d2245f38500e9b4d0867e89f5` |
| `r464-code-intelligence-en-390.png` | EN | 390×844 | 390×4808 | 780×9618 | 738 408 | `36113ac5799d000e12cac63cd8198be00eee0069db311a6c0013e7761dba261a` |
| `r464-code-intelligence-pl-1440.png` | PL | 1440×900 | 1440×3560 | 2880×7122 | 817 464 | `55462aae75d6adc799938bd791a5ce8341abc7e4a4ec0dc48e566e61588d4c45` |
| `r464-code-intelligence-pl-390.png` | PL | 390×844 | 390×4965 | 780×9932 | 810 477 | `fa2b02a06653002e300eecaccdef57d4d2b42c7330eaf6f7d37fbcb7fab9a691` |

![Code intelligence example section, English, desktop 1440](r464-code-intelligence-en-1440.png)
![Code intelligence example section, English, phone 390](r464-code-intelligence-en-390.png)
![Code intelligence example section, Polish, desktop 1440](r464-code-intelligence-pl-1440.png)
![Code intelligence example section, Polish, phone 390](r464-code-intelligence-pl-390.png)

## Size before and after

Baseline is the R463 build on `94f04514`; after is `npm run build` on this
change. Entry and `index.html` sizes use `stat -c%s` and `gzip -9 -c`; page sizes
are the `check-budget` lines.

| Measure | Before | After | Delta |
| --- | --- | --- | --- |
| Entry script raw | 287 650 B (`index-DQ7P7-pE.js`) | 287 915 B (`index-wHmbr1Gs.js`) | +265 B |
| Entry script gzip-9 | 90 739 B | 90 814 B | +75 B |
| `index.html` raw | 77 934 B | 77 969 B | +35 B |
| `check-budget` main JS | 88.8 kB of 100 kB | 88.9 kB of 100 kB | +0.1 kB |
| `check-budget` EN page | 104.7 kB of 120 kB | 104.8 kB of 120 kB | +0.1 kB |
| `check-budget` DE page | 115.5 kB of 155 kB | 115.6 kB of 155 kB | +0.1 kB |
| `check-budget` ES page | 115.4 kB of 155 kB | 115.5 kB of 155 kB | +0.1 kB |
| `check-budget` FR page | 115.6 kB of 155 kB | 115.7 kB of 155 kB | +0.1 kB |
| `check-budget` UK page | 117.3 kB of 155 kB | 117.4 kB of 155 kB | +0.1 kB |
| `check-budget` PL page | 116 kB of 155 kB | 116 kB of 155 kB | 0 kB |

Language chunks stay at DE 10.8 kB, ES 10.7 kB, FR 10.9 kB, UK 12.6 kB and
PL 11.3 kB gzip. The new lazy CodeIntelligence section chunk is 7 954 B raw / 2 276 B gzip and
is on-demand, not in the initial page. Entry gzip is 90 814 B, under the 102 400 B
gzip budget; `check-budget` prints `within budget`. Gallery sets, images,
thresholds and budgets are unchanged.

`src/build-id.ts` is updated to `44eff73e025fc8fd`; `src/product.ts` was restored
to its tracked value so no build timestamp is committed (version stays 0.1.75).

## Gates

All run on the final tree after the last source edit:

| Command | Result |
| --- | --- |
| `npm run build` (generated data, build-id check, screenshots check, Vite build, inline CSS, images, budget) | exit 0, `check-budget: within budget` |
| `npm run typecheck` | exit 0 |
| `npm run check:facts` | exit 0, facts match 0.1.75 with 397 tools in 53 groups, 20 hosts, 88 test suites, 7 client profiles |
| `npm run check:images` | exit 0, 6 localized hero captures, 192 gallery shots, 432 references all present and checksummed |
| `npm run check:budget` | exit 0, main JS 88.9 kB of 100 kB, EN page 104.8 kB of 120 kB |
| `cd agent-env-mcp-server && npm run verify:docs` | exit 0, every link/anchor/number matches the registry |
| `cd console && npm run verify:generated` | exit 0, 19/19 artifacts fresh |
| `cd console && npm run security:scan -- --check` | exit 0, report fresh, high=0, surfacePin=match, surfaceManifest=match |
| `cd console && npm run lint` | exit 0 |
| `cd console && npx tsx tests/site-start-data.test.ts` | exit 0, R464 checks pass |
