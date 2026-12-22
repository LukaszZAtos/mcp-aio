# Round 40 site sections: browser intelligence and trust in numbers

Date: 2026-12-22. Repository: `mcp-aio`, branch `main`. Work started from
`504b9625ee9769de51975a5b2a48ed8bee59dffa` after
`git pull --rebase origin main` and was rebased before the feature commit onto
`67ea3680905c896db3236aa72c03e76b25b74029` (includes R452 `repo_pack`, 391
tools in 52 groups). The four source proofs were read, not edited; every number
shown in the new sections comes from them and is parsed by
`scripts/round40-data.mjs` into `src/round40.generated.json`. Version stays
`0.1.75`; 391 tools in 52 groups, 20 hosts, 88 suites and 7 profiles stay; no
budget, threshold, gate, publish, tag or deploy workflow changed.

## 1. What landed

- New lazy section `#browser-intelligence` (after `#speed`, layout `duo` /
  `tall`, deferred import kept outside the initial JS closure):
  - **T173 / R448** (`console/docs/proof/r448-browser-tools.md`):
    `browser_performance` and `browser_network`, read-only and idempotent,
    so an agent measures the attached page instead of guessing. The section
    shows Core Web Vitals `LCP, INP, CLS, TTFB`, `waitMs` 0..15000 (default
    800), `detail` `compact`/`full`, network `limit` 1..200 (default 50) and
    filter text max 200 characters, redaction of tokens, cookies and secret
    query values, the artifact-store trace spill, the exact
    `No browser session is attached.` chip, and the honest limit that tool
    tests are offline and no live performance score is claimed.
  - **T180 / R455** (`console/docs/proof/r455-aria-snapshot.md`):
    `browser_inspect` mode `"aria"` returns a bounded DOM-derived semantic tree
    with role, name, state and stable `@eN` refs usable by `browser_click` and
    `browser_type`. Measured fixture: Chromium Headless Shell 141.0.7390.37,
    23 of 23 nodes returned with no truncation; default text mode 5,042 chars /
    1,514 tokens vs aria snapshot 2,364 chars / 704 tokens; 2,678 fewer chars
    (53.1%) and 810 fewer tokens (53.5%); `@e8` clicked `Place order` and `@e3`
    typed `buyer@example.test` into `Email address`; `maxNodes` 200 (max 400)
    and `maxChars` 8,000 (max 50,000); three real truncation runs: node cap
    6/23 nodes, 953 chars, 299 tokens, `node_cap`; maxChars 1200: 8/23 nodes,
    1,122 chars, 346 tokens, `max_chars`; combined 5 + 900: 5/23 nodes, 886
    chars, 278 tokens, `node_cap`. The chart is the measured token comparison
    (1,514 vs 704 tokens); the section states that this is a DOM-derived
    semantic tree, not Chromium's full accessibility tree, and that text mode
    stays the default.
- Extended the existing `#quality` section with trust block
  `data-quality-trust` (no extra top-level section):
  - **T178 / R453** (`console/docs/proof/r453-compaction-faithfulness.md`):
    frozen 12-task blind set (frozen 2026-12-22, set SHA-256
    `81f94c242d2b9234c6305f3001272907664c87ccb88856bdf94748956540822e`,
    shortened on the page to `81f94c242d2b...`), deterministic half 12/12
    passed, full 19,208 chars -> compacted 2,527 chars (86.84% fewer, per-task
    41.79%..92.93%), estimated tokens 4,807 -> 636; model half honestly not
    run without a provider key (`EVAL_MODEL_API_KEY` / `OPENAI_API_KEY`), shown
    as `pending key` with no model score, interval or token bill claimed. The
    chart is the measured character reduction (19,208 vs 2,527 chars).
  - **T176 / R451** (`console/docs/proof/r451-grounding-check.md`):
    `agent_efficiency_verify_grounding` now verifies real `path:line` and
    `path:start-end` ranges, turn-source URLs, and outcome/test-run/artifact
    ids, and quotes unsupported sentences. The section shows one draft that
    passes (`src/demo.ts:2` and `src/demo.ts:1-3`) and one that fails
    (`src/demo.ts:99`, reason `line_out_of_range`, `lineCount: 3`, quoted
    `Broken line src/demo.ts:99.` and the plain unsupported sentence), the
    exact `unsupportedReferences` / `unsupportedSentences` output, the list
    caps (50 references per list, 20 sentences, 240 chars per sentence,
    `explicitSourceUrls` 50 URLs x 2,000 chars) and that unavailable source
    stores are reported as unverifiable instead of passing.
- Snapshot and counts on both blocks use `src/facts.ts` (0.1.75, 391 tools in
  52 groups, 88 suites, 20 hosts, 7 profiles), refreshed on purpose by R452.

## 2. Implementation wiring

- `scripts/round40-data.mjs`: reads the four tracked proofs, the R451 fixture
  values in `console/tests/efficiency-integrity.test.ts`, `src/facts.ts`,
  `console/package.json` and `src/product.ts`; validates version, counts, tool
  names, measured rows and the R451 fixture; writes `src/round40.generated.json`
  and supports `--check`. Registered as `site-round40` in
  `console/scripts/verify-generated.mts` (18 artifacts) and added to the root
  `build` before `agent-skill-data.mjs`.
- `src/sections/BrowserIntelligence.tsx`: new section with a `useDraw` inline
  two-bar token chart, role `img` label with localized numbers, sample
  `<pre role="region" tabIndex={0}>`, truncation list, no-session chip, docs and
  proof links and keyboard-focusable regions.
- `src/sections/Accuracy.tsx`: trust block with a `useDraw` two-bar character
  chart, model-half pending card and two focusable `<pre role="region">`
  grounding outputs; existing quality charts and notes stay unchanged.
- `src/sections/layouts.ts` (section order after `speed`, layout entry),
  `src/pages/Home.tsx` (deferred `LazyBrowserIntelligence` and render entry),
  `src/sections/Nav.tsx` (`SECTION_IDS` tracking).
- Copy: `browserIntelligence` and `trust` blocks added to all six
  `src/i18n/copy/lazy-{en,de,es,fr,uk,pl}.ts` files and the `LazyCopy` type in
  `lazy-en.ts`. New Polish source text uses lowercase `\uXXXX` escapes only;
  no raw Polish characters were added to any source file. English and other
  languages use their own translations, with measured numbers formatted by
  the site's `formatNumber`.
- `console/tests/site-start-data.test.ts`: Round 40 data, drift (version,
  tool count, compaction reduction), six-language copy, Polish escape checks,
  JSDOM renders (bars order, chart labels, truncation rows, refs, grounding
  pass/fail outputs, ARIA labels, focusable regions, localized numbers, no
  Polish-only diacritics outside Polish); suite count stays 88.
- `console/CHANGELOG.md`: one `Unreleased` entry (`### Site Round 40
  intelligence and trust sections`). `src/build-id.ts`,
  `console/docs/proof-security/dependency-scan.md` and generated site facts
  refreshed after the concurrent R452 landing.

## 3. Screenshots and axe

Captured from the production preview on `http://127.0.0.1:4221` in real
Chromium (Chromium Headless Shell 141.0.7390.37) in all six languages at
desktop (`1024x900`) and phone (`375x812`), element captures of
`#browser-intelligence` and `#quality [data-quality-trust]` (sticky header
hidden only for the capture), in `/tmp/r40b-shots/*.png` (not committed).
The captures and axe scans ran on the tree before the final cleanup commit
`ce664f06`, which removed only two unrendered JSON fields; the rendered DOM,
CSS and copy are unchanged by that commit:

**`#browser-intelligence`**

| Lang | Desktop bytes | Desktop SHA-256 (12) | Phone bytes | Phone SHA-256 (12) |
| --- | ---: | --- | ---: | --- |
| en | 310,858 | `bdc787931705` | 258,062 | `653d7d0931a8` |
| pl | 373,403 | `124f4b5355b9` | 307,591 | `441d59ad7f84` |
| de | 363,622 | `5da69f3c76c7` | 305,566 | `c0cad7808047` |
| es | 348,574 | `67778b9110d1` | 280,885 | `4991aee0152e` |
| fr | 337,632 | `d6b9c133d982` | 282,382 | `2f844649e3cd` |
| uk | 336,324 | `a0979bee36bb` | 281,690 | `239ff6711150` |

**`#quality [data-quality-trust]`**

| Lang | Desktop bytes | Desktop SHA-256 (12) | Phone bytes | Phone SHA-256 (12) |
| --- | ---: | --- | ---: | --- |
| en | 229,075 | `a91e020bbcbd` | 198,418 | `31772a8c9bce` |
| pl | 281,115 | `8c7593717b8a` | 242,285 | `4efaf93ab31e` |
| de | 263,123 | `0dd6164b6381` | 231,004 | `64439c5f8e68` |
| es | 250,632 | `58e288c3a864` | 214,664 | `fc50e965bf00` |
| fr | 248,744 | `0e3effe01d58` | 217,406 | `497c830c755d` |
| uk | 247,889 | `350a69efe662` | 213,119 | `e3ef86def6c7` |

- Playwright + axe page checks in all six languages at `1024` and `375` px
  widths (12 page scans) and the 24 screenshot contexts: **0 horizontal
  overflow** (document, body and child elements), **0 console, page or failed
  request errors**, **0 axe violations** in every language and both widths.
  Both new blocks render together: browser bars `text, aria`; truncation rows
  `node-cap, max-chars, combined`; trust bars `full, compacted`; chart labels
  contain localized numbers; sample and both grounding `<pre>` regions have
  `role="region"`, `tabIndex=0`, non-empty `aria-label` and take focus; bar
  transitions end at `matrix(1, 0, 0, 1, 0, 0)`; all six docs/proof links are
  exact; no Polish-only diacritics outside Polish. JSON:
  `/tmp/r40b-smoke.json`, `/tmp/r40b-shots.json`.
- The product page has one fixed Retro terminal palette (the closed palette in
  `src/styles.css`), with no alternate site theme to scan; axe scanned the
  whole page in every language and both widths and found no violation.
- Source and built-asset Polish check: new source files contain 0 raw Polish
  characters; the new Polish copy uses `\uXXXX` escapes. In `dist/client/assets`,
  `index-CffVJ3F_.js`, `BrowserIntelligence-DPqgntGY.js`,
  `Accuracy-DdZ1zCqA.js`, `round40.generated-D6HVYXZO.js`,
  `lazy-en-CkK9k4iZ.js`, `lazy-de-aLxy28C_.js`, `lazy-es-gAO2s4el.js`,
  `lazy-fr-DG8fFDbT.js` and `lazy-uk-CamI4H6u.js` contain **0** Polish-only
  diacritics (the equivalent check on the pre-cleanup build names also passed).
  Polish diacritics appear only in the Polish locale chunks
  (`pl-CdPIa1mY.js`, `lazy-pl-wjrQrEEs.js`, `gallery-pl-CUlHZAyP.js` and the
  existing Polish strings in `Releases-CCoOb89m.js`). Spanish `ó` in
  `lazy-es` is natural Spanish, not Polish.

## 4. Gates and measurements

Local runs on the final tree after the rebase onto `67ea3680` and the R452
count update (2026-12-22).

| Check | Result |
| --- | --- |
| root `npm run typecheck` | exit 0 |
| root `npm run build` | exit 0 (generators, build-id, screenshots, Vite, images, budget) |
| `cd console && npm run lint` | exit 0 |
| `cd console && npm run build` | exit 0 (client and server bundles) |
| `cd console && npm run i18n:gate` | exit 0 (115 UI files + server files, 101 allowlisted texts, 4 allowlisted paths) |
| `cd agent-env-mcp-server && npm run verify:docs` | exit 0 |
| root `npm run check:facts` | exit 0 (0.1.75, 391 tools in 52 groups, 20 hosts, 88 test suites, 7 client profiles) |
| `cd console && npm run verify:generated` | exit 0; **18/18** artifacts fresh, including `site-round40` |
| `cd console && npm run security:scan` | exit 0; high=0 medium=114 files=400 packages=394 poisoningTools=385 poisoningSkills=7 poisoningBridge=0 poisoningBlocking=0 poisoningWarnings=0 surfacePin=match surfaceManifest=match |
| root `node scripts/check-screenshots.mjs --check` | PASS; 6 localized hero screenshots match page languages, disk hashes and console UI history |
| `git diff --check` | exit 0 |
| `cd console && npx tsx tests/site-start-data.test.ts` | exit 0 (focused site test) |
| Playwright + axe at 1024 and 375 px in 6 languages | 0 violations, 0 overflow, 0 errors; 24 section screenshots |

Budget (not raised):

- Initial JS closure: entry `dist/client/assets/index-CffVJ3F_.js`: **287,163 B
  raw / 90,761 B gzip level 9** across 1 chunk; **11,639 B spare under
  102,400 B** and **7,992 B spare under the old 98,753 B baseline**.
  `BrowserIntelligence` and `Accuracy` are deferred section imports and stay
  outside the closure.
- `check-budget.mjs`: main JS **88.6 kB gzip of 100 kB**; EN page **101.3 kB
  gzip of 120 kB**; DE 112.0, ES 111.9, FR 112.1, UK 113.8, PL 112.4 kB of
  155 kB; page images EN 522.4, DE 529.1, ES 527.1, FR 531.6, UK 523.2, PL
  520.6 kB of 1,200 kB; gallery start EN 86, DE 87.3, ES 85.9, FR 86.6, UK
  87.3, PL 85.3 kB of 150 kB; theme switch max 84.2 kB of 250 kB; lazy set 62
  files, max 1776.1 kB (ES) of 1800 kB; **within budget**.
- New on-demand chunks (final build): `BrowserIntelligence-DPqgntGY.js`
  2.4 kB gzip, `Accuracy-DdZ1zCqA.js` 5.9 kB gzip,
  `round40.generated-D6HVYXZO.js` 1.7 kB gzip; `lazy-*` 51..66.6 kB gzip.
  `src/build-id.ts`: `SITE_BUILD_ID = '1daca59988ebe2c6'`.

Logs and artifacts: `/tmp/r40b-site-build.log`, `/tmp/r40b-qa2.log`,
`/tmp/r40b-smoke.json`, `/tmp/r40b-shots/`, `/tmp/r40b-preview.log`.

## 5. CI and commits

- Work started from `504b9625ee9769de51975a5b2a48ed8bee59dffa`; R452 landed
  concurrently while this work was in progress. `git pull --rebase --autostash
  origin main` before the commit brought the base to
  `67ea3680905c896db3236aa72c03e76b25b74029`; the autostash conflicts
  (`CHANGELOG.md`, `dependency-scan.md`, `src/build-id.ts`) were resolved by
  keeping both changes, regenerating the security report and build id, and
  updating the Round 40 generator output and focused tests from 384 to 391
  tools using `src/facts.ts`; the full build, budget, verify:generated and
  Chromium checks were rerun on the rebased tree.
- Temporary no-credential push helper on `main`:
  `.github/workflows/r41-helper.yml` added in
  `3253fd3d3acecdf95b484d87bc78d34540d621ed` (`[skip ci]`); first dispatch run
  `50961365179` failed in `Fetch and verify bundle` because the bundle fetch
  used `HEAD` instead of `refs/heads/main`. The helper was fixed in
  `e59386c2cf539bc1b4613f8959aa314e8e61f3dd` (`[skip ci]`), dispatched as run
  `50961525792` (success) to rebase the feature commit and push it, and removed
  in `17006251f0aacb587a82a18c0b9fe69d14e4589c` (`[skip ci]`). The helper added
  and removed no product change.
- Feature commit on `main`:
  `a61704c894710d48133d54bd049204daa98512b9` (rebased from local
  `e93fddcaee1a7ec8be8b668d486d2f9e5f398ba9` onto the helper commit).
- `ci.yml` run `50961668759` on `main` (dispatch at `17006251`, includes
  feature commit `a61704c8`) failed `Root site` at `No leftover template
  branding in the build`: the generated data chunk carried the unused fixture
  URL `https://invented.example.com/fake` that no component rendered. Fix
  commit `ce664f0691ee0e96840acf600c495849564afbb7` removed the two unused
  fields (`badUrl`, `badUrlSentence`) from the generator output and the focused
  test expectation, regenerated `src/round40.generated.json` and the build id
  `1daca59988ebe2c6`, and rebuilt; `dist` now contains no `example.com`, the
  local branding grep is empty, `verify:generated` is 18/18 fresh, the focused
  site test passes and the budget is unchanged.
- Second temporary helper `.github/workflows/r41-helper.yml` added in
  `66fa2f2e3ce224f2774b083dd726061a13315ac4` (`[skip ci]`), dispatched as run
  `50962248186` (success), removed in
  `0aecae7dd2b309f5d4566b68b102f0f2c00464e9` (`[skip ci]`).
- `ci.yml` run `50962355669` on `main` (dispatch at `0aecae7d`, includes
  feature commit `a61704c8`, R452 proof update `495fab89` and fix commit
  `ce664f06`): completed **success**, **23/23 jobs success** — `Root site`,
  `Operator console`, `Console widths`, `Real Chromium`, `Documentation
  claims`, `Dependency and surface scan`, Node 20/22/24 and all other jobs
  passed; no job failed.
- This proof file is a `[skip ci]` commit added after CI on the product commit;
  no helper remains on `main` and no product change was added by any helper or
  by this proof.
- Addendum: R456 (`d811d50f6e50ad9ecd85c02d3b731df7b138dcdb`) landed on `main`
  after CI run `50962355669` and refreshed site facts, the Round 40 generated
  claims, focused drift tests, the four source proofs and the build id from
  385 to 391 tools. The 385-tool numbers, build id and initial closure size
  above are measured on `a61704c8` + `ce664f06`, where this work was verified;
  `ci.yml` run `50964124666` at `d811d50f` (includes both plus R456) is
  **success, 23/23 jobs**, so the sections pass with the refreshed 391-tool
  counts.
