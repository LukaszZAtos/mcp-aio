# Redesign

## Step 3: diagrams, charts and images

Screenshots: `step3-after-1440.png`, `step3-after-375.png`, and the figures
`step3-loop-1440.png`, `step3-fan-1440.png`, `step3-consent-1440.png`,
`step3-chart-manifest-1440.png`, `step3-chart-keys-1440.png`,
`step3-matrix-1440.png`, `step3-loop-375.png`.

### Three diagrams, drawn in code

| Diagram | Section | Shape | Source |
| --- | --- | --- | --- |
| How the agent works | Knowledge | vertical loop: model → MCP tools → environment → result → back | `src/facts.ts` |
| One connection, 47 groups | Catalogue | seven profiles fan into one server, with the tool count | `src/profile-data.ts`, `src/facts.ts` |
| Consent and trail | Control | request → policy → allow or block → receipt | consent gate and receipts |

Every diagram is an inline SVG with `role="img"`, its own `<title>` and
`<desc>`, and all text as `<text>`, not a picture of text. Paths draw
themselves once (760–820 ms, 90 ms per step) the first time the figure reaches
the viewport; under `prefers-reduced-motion: reduce` nothing moves. Minimum
label size after scaling at 375 px: 12.0 px (measured).

### Charts, from the repository

| Chart | Values | Source |
| --- | --- | --- |
| Schema weight per profile (log scale) | 86 403 / 7 908 / 840 tokens | `src/facts.ts`, `tools/list` at 852fd7f |
| Groups by tools per group | 8 / 27 / 9 / 2 / 1 groups, 47 in all | `src/chart-data.ts` |
| Keys in each catalogue | 3 022 pl, 3 022 en | `console/src/i18n/pl.ts`, `en.ts` |
| Suites, one dot each | 83 | console suite count |

Each chart has its values in a table under it and names its source. No charting
library was added: the bars are about 120 lines of SVG.

### Images

`scripts/responsive-images.mjs` writes WebP steps at 640, 1280 and 1920 px from
the capture the repository already carries (the hero PNG is 2880 px). Every
figure uses `srcset` + `sizes`; the hero keeps `fetchpriority="high"`, the rest
are `loading="lazy"` and `decoding="async"`. On a phone the page loads the
640 px file (29 kB) instead of the 2880 px PNG (222 kB).

| Measure | Step 2 | Step 3 |
| --- | --- | --- |
| Page height at 1440 px | 23 732 px | 26 857 px |
| Page height at 768 px | 28 712 px | 32 445 px |
| Page height at 375 px | 38 966 px | 41 781 px |
| Diagrams | 0 | 3 |
| Charts with a values table | 0 | 4 |
| Image formats | PNG only | WebP at three widths, PNG fallback |

### Gates

| Check | Result |
| --- | --- |
| `bun run typecheck` | 0 |
| `bun run check:facts` | 0 — 0.1.43, 357 tools, 47 groups, 83 suites, 7 profiles |
| `bun install --frozen-lockfile` in a clean clone | 0 |
| `bun run build` | 0 |
| `bun run check:images` | 3 references, all present |
| Live 375 / 768 / 1440 / 2560 | no horizontal scroll |
| Console errors | 0 |
| axe (WCAG 2.1 A/AA + best practice) | 0 violations |
| Diagram labels at 375 px | 12 px or more |
| Lighthouse CI | Performance 95+, Accessibility 100, Best practices 100, SEO 100 |

## Step 2: narrative and section layouts

| Measure | Step 1 | Step 2 |
| --- | --- | --- |
| Sections | 20 | 14 |
| Page height at 1440 px | 38 342 px | 23 732 px |
| Page height at 375 px | 71 810 px | 38 966 px |

Fourteen sections: Hero, Cost (savings + budget), Catalogue (charts + tools +
profiles), Knowledge, AI, Hosting, Control (security + agents), Console, Inside
(themes + languages), Proof, Releases, Install (distribution + quickstart),
Faq, Cta. The order and the layout of each one live in `src/sections/layouts.ts`.

## Step 1: the foundation

| Measure | Before | After |
| --- | --- | --- |
| Page height at 1440 px | 28 595 px | 38 342 px |
| Unique H2 font sizes | 3 | 1 per width: 56, 44, 32 px |
| Colour values in the stylesheet | 45 | 18 |
| Neighbouring sections with the same rhythm step | 19 of 19 | 0 of 19 |
| Motion | 15 looping animations | one 400 ms entrance, no loops |
