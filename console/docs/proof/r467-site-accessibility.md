# R467 site accessibility audit

Built site only. No console or MCP behaviour change, no version bump, no publish, no tag, and no change to thresholds or budgets.

## Method

- Tool: axe-core 4.14.1 (the copy already used by the console), run in Chromium headless shell 1194 through Playwright 1.56.1, with JavaScript on.
- Matrix: 6 languages (`en`, `de`, `es`, `fr`, `uk`, `pl`) × 3 widths (`1440`, `768`, `390`) = 18 runs.
- Every run loaded the built `dist/client`, scrolled through the whole page until all lazy chunks finished (`aria-busy="true"` = 0), opened the catalogue search panel so its controls were included, returned to the top, and audited all 42 `<section>` elements (40 with ids plus the hero and the console-gallery new-views section).
- Each run also audited the 8 embedded MCP Apps iframes separately with the same axe build. The host pass disables `frame-tested` so it does not report "frame untested"; the iframe documents are audited and stored under `frames[]` in each result file.
- Results are raw axe `violations` and `incomplete` arrays per language and width, one file per run.

## Violation counts before and after

Baseline was the built site at `4fa31fa7` (before the edits); after is the final build at this commit. Counts are per run unless stated.

| Scope | Critical | Serious | Moderate | Minor |
| --- | --- | --- | --- | --- |
| Host page, before (18 runs) | 0 | 0 | 0 | 0 |
| Embedded frames, before (8 frames per run) | 0 | 0 | 16 (48 nodes) | 0 |
| **Total before, per run** | **0** | **0** | **16 (48 nodes)** | **0** |
| **Total before, all 18 runs** | **0** | **0** | **288 (864 nodes)** | **0** |
| **Total after, per run** | **0** | **0** | **0** | **0** |
| **Total after, all 18 runs** | **0** | **0** | **0** | **0** |

The before frame violations were 8 × `landmark-one-main` and 8 × `region` (moderate), one of each in every embedded document.

### Needs-review (incomplete) results

| Rule / impact | Before, per run | After, per run |
| --- | --- | --- |
| `aria-prohibited-attr` serious | 12 nodes | 0 |
| `frame-tested` critical | 8 nodes | 0 (frames audited separately, see above) |
| `color-contrast` serious (incomplete) | 172–249 nodes | 142–199 nodes |

The remaining `color-contrast` incomplete nodes are SVG chart/diagram text where axe cannot resolve the painted background. A DOM contrast pass over visible HTML and SVG text in the built page found 0 failures before and after; the lowest token pair is `--color-faint` on `--color-raised` at 4.70:1. The final files therefore contain zero serious and zero critical **violations**, and no serious or critical needs-review findings remain after the frame re-test.

## Changes

- **Landmarks / prohibited aria attributes:** added `role="region"` to the labelled `pre`/`div` blocks in `Hero`, `Console`, `Install`, `DockerCommands`, `HostConfigPanel`, `CodeBlock`, `Accuracy` (2), `Learning` and `Pricing`. The serious axe `aria-prohibited-attr` needs-review findings are now 0.
- **Embedded frame landmarks:** `src/mcp-apps-content.ts` wraps the body of each embedded preview document in `<main>` (`embedInMain`). This is site-side only; the canonical console generators and MCP app server output are unchanged. All 8 frames now pass with 0 violations.
- **Copy controls:** `HostConfigPanel` copy buttons have contextual `aria-label`s (built from the existing localized `copyAria`), `CopyButton`'s live span has `aria-atomic="true"` on its existing `aria-live="polite"`, and the Hosts copy status remains a live `role="status"` region. Install copy, Hosts copy and the copy-confirmation text were exercised in the browser.
- **Focus ring:** every interactive control now uses the existing `--color-brand-text` (`#ffb865`) outline, 2 px solid with 2 px offset. Low-alpha `ring-brand/20|30|40` overrides and `outline-none` focus overrides were removed or replaced; `InstallChooser` and `Calculator` draw the outline on the radio label with `focus-within`. The ring is 11.60:1 against `--color-page`, 11.01:1 against `--color-panel` and 9.38:1 against `--color-raised`.
- **Keyboard controls:**
  - `ConsoleGallery` route and theme button groups use roving `tabIndex`; ArrowLeft/Right/Up/Down/Home/End change the selection and move focus; Enter activates the focused native button.
  - `LanguageSwitch` uses roving `tabIndex`; ArrowLeft/Right/Up/Down/Home/End switch language and keep focus on the selected button. All 6 languages were reached by arrow keys.
  - `HostTabs` now supports Home/End in addition to the existing arrow keys; `InstallChooser` and `Calculator` radios support native arrow selection plus Enter and update their content panel; focus rings stay on the labels.
  - Escape closes the catalogue detail and returns focus to the result link; a second Escape closes the search panel and returns focus to its opener. Escape closes the mobile menu and returns focus to its toggle. The skip link moves focus to `<main id="main">`.
- **Colours moved:** none. No palette token changed, and no colour value was edited; the focus styling reuses the existing `--color-brand-text` token.

## Raw axe results

Each file contains the raw host-page `violations` and `incomplete` arrays plus the 8 separately audited frame results and a summary.

| Language | 1440 px | 768 px | 390 px |
| --- | --- | --- | --- |
| EN | [r467-axe-en-1440.json](r467-axe-en-1440.json) | [r467-axe-en-768.json](r467-axe-en-768.json) | [r467-axe-en-390.json](r467-axe-en-390.json) |
| DE | [r467-axe-de-1440.json](r467-axe-de-1440.json) | [r467-axe-de-768.json](r467-axe-de-768.json) | [r467-axe-de-390.json](r467-axe-de-390.json) |
| ES | [r467-axe-es-1440.json](r467-axe-es-1440.json) | [r467-axe-es-768.json](r467-axe-es-768.json) | [r467-axe-es-390.json](r467-axe-es-390.json) |
| FR | [r467-axe-fr-1440.json](r467-axe-fr-1440.json) | [r467-axe-fr-768.json](r467-axe-fr-768.json) | [r467-axe-fr-390.json](r467-axe-fr-390.json) |
| UK | [r467-axe-uk-1440.json](r467-axe-uk-1440.json) | [r467-axe-uk-768.json](r467-axe-uk-768.json) | [r467-axe-uk-390.json](r467-axe-uk-390.json) |
| PL | [r467-axe-pl-1440.json](r467-axe-pl-1440.json) | [r467-axe-pl-768.json](r467-axe-pl-768.json) | [r467-axe-pl-390.json](r467-axe-pl-390.json) |

Every one of the 18 files records `summary.violations.total = 0` (host + frames), `dom.sections` length 42, `dom.busy = 0`, and 8 audited frames.

## Focus-ring screenshots

All screenshots are 1440 × 900, taken after keyboard modality was established; the computed outline is `rgb(255, 184, 101) solid 2px`, offset `2px`.

EN, theme button focused (Paper in the console gallery):

![EN focus ring on a theme button](r467-focus-en-theme.png)

EN, language button focused (DE in the header):

![EN focus ring on a language button](r467-focus-en-language.png)

PL, theme button focused (Paper in the console gallery):

![PL focus ring on a theme button](r467-focus-pl-theme.png)

PL, language button focused (EN in the header):

![PL focus ring on a language button](r467-focus-pl-language.png)

## Interaction and visual checks

- Language clicks switched all 6 languages (`html[lang]`, visible heading and pressed language button all changed); no page errors.
- Keyboard: language arrow cycle visited `en → de → es → fr → uk → pl`; gallery theme ArrowDown selected Paper, End selected Pastel and Home selected Phosphor; route ArrowDown + Enter selected Costs; chooser ArrowRight ×2 + Enter selected the third host and its panel; Calculator ArrowRight + Enter selected the second option; all focus outlines computed as the brand-text 2 px ring.
- Copy: install config copy showed the live "Copied" text and changed its `aria-label` contextually; Hosts copy showed `data-copy-state="copied"` and the live status sentence.
- Catalogue: opening moved focus to the search input; opening a result moved focus to the detail heading; Escape returned focus to the result link, and a second Escape closed the panel and returned focus to its opener. Mobile menu Escape returned focus to its toggle.
- Phone layout: 390 px document `scrollWidth` equals `clientWidth` in all 6 languages (0 horizontal overflow).
- Visual regression: first-screen screenshots were pixel-identical to the earlier build for EN 1440 × 900, EN 390 × 844 and PL 390 × 844, and all 8 embedded iframe screenshots were pixel-identical with reduced motion. No visual redesign.

## Gates

Run on this tree after the final build:

| Gate | Result |
| --- | --- |
| `npm run build` (root) | passed; within budget (EN page 96.1 kB gzip of 120 kB) |
| `npm run check:images` | passed |
| `npm run check:budget` | passed; within budget |
| `npm run check:facts` | passed: 0.1.75, 392 tools in 52 groups, 20 hosts, 88 test suites, 7 client profiles |
| `npm run verify:docs` (agent-env-mcp-server) | passed: 29 files, 171 links, 59 anchors, claims and tool counts match |
| `npm run verify:generated` (console) | passed: 19/19 artifacts fresh |
| `npm run security:scan` (console) | passed: `high=0`, surface pin and manifest match, report written to `docs/proof-security/dependency-scan.md` |
| `npm run lint` (console) | passed (`tsc --noEmit`) |
| `npm run typecheck` (console) | passed (`tsc --noEmit`) |
| Site tests (`console/tests/site-*.test.ts`, 10 files) | passed: accuracy, calculator, context optimizer, gallery, improvement, learning, oauth conformance, observability, start data, structured data |
